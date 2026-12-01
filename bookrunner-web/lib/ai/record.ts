// npm run record: run every note in FAKE_CASES, and every note in the accuracy eval
// (eval/benchmark, eval/hard, eval/stress, eval/scale; D1-D5), through the real model and
// save each answer to lib/ai/recorded/, so fake mode (LLM_FAKE=1) and
// `npm run eval:accuracy` can replay them with no key. The eval notes are recorded by
// running the eval itself, so replay sees exactly the inputs the eval builds.
//
//   npm run record                  uses ANTHROPIC_API_KEY (Ausdin only; never commit the key)
//   npm run record -- --from-fakes  writes starter answers from lib/fakes/fake-analyze
//                                   (marked "hand-written"), for when there's no key
//
// Notes the code rejects before the model (empty, instructions, off-topic, name only)
// are skipped: there's nothing to record.

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { AnalyzeInput, AnalyzeNote, DraftKind, LlmClient, Suggestion } from "../contracts";
import { createMemoryDb, createMemoryStore } from "../fakes/memory-db";
import { createFakeDrafts, FAKE_CASES, fakeAnalyze, type FakeCase } from "../fakes/fake-analyze";
import { ClaudeClient } from "../llm/client";
import { CLAUDE_MODEL } from "../llm/model";
import { makeAnalyzeNote } from "./analyze";
import { makeDraftMessage, makePrepBriefFor } from "./drafts";
import { PROMPT_KEY_DATE, promptKey, recordingKey } from "./recorded-client";
import type { Recording } from "./recorded/types";
import { inputFrom } from "./testing";
import { runAll } from "../../eval/accuracy/suite";

const DIR = join(__dirname, "recorded");
const fromFakes = process.argv.includes("--from-fakes");

async function caseInput(c: FakeCase): Promise<AnalyzeInput> {
  const db = createMemoryDb({ store: createMemoryStore(), userId: "recorder" });
  for (const name of c.extraPeople ?? []) {
    const note = await db.saveDraftNote({ text: name, source: "typed", quickLog: null, writtenOn: c.writtenOn, personId: null });
    await db.saveReviewedNote(note.id, [{ id: "x", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "new_person", name: { value: name, quote: name }, firmId: null }], {});
  }
  return inputFrom(db, c.noteText, c.writtenOn);
}

// The model's answer the stand-in implies: its suggestions minus what code fills in.
async function answerFromFakes(input: AnalyzeInput): Promise<unknown> {
  const result = await fakeAnalyze(input);
  if (result.kind !== "review") return null;
  const strip = ({ id: _i, confidence: _c, check: _k, state: _s, due: _d, firmId: _f, ...rest }: Suggestion & { due?: unknown; firmId?: unknown }) => rest;
  return { verdict: "networking_note", suggestions: result.suggestions.map((s) => strip(s)) };
}

function slug(note: string): string {
  return note.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 5).join("-") || "note";
}

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!fromFakes && !apiKey) throw new Error("Set ANTHROPIC_API_KEY, or run with --from-fakes.");
  const live: LlmClient | null = fromFakes ? null : new ClaudeClient(new Anthropic({ apiKey }), { model: CLAUDE_MODEL });

  mkdirSync(DIR, { recursive: true });
  const results: { file: string; recording: Recording }[] = [];
  for (const c of FAKE_CASES) {
    const input = await caseInput(c);
    let raw: unknown = undefined;
    let failure: unknown = null;
    const capture: LlmClient = {
      async completeJson(system, user, schema) {
        try {
          raw = live ? await live.completeJson(system, user, schema) : await answerFromFakes(input);
          return raw;
        } catch (error) {
          failure = error;
          throw error;
        }
      },
    };
    await makeAnalyzeNote({ llm: capture })(input);
    if (failure && raw === undefined) {
      // Stop before touching the saved recordings, and say why.
      const cause = failure instanceof Error && failure.cause instanceof Error ? ` (${failure.cause.message})` : "";
      throw new Error(`${c.edgeCase} failed: ${failure instanceof Error ? failure.message : String(failure)}${cause}. Nothing was changed in lib/ai/recorded/.`);
    }
    if (raw === undefined || raw === null) {
      console.log(`skip  ${c.edgeCase} (handled before the model)`);
      continue;
    }
    const key = recordingKey(c.noteText, c.writtenOn);
    const recording: Recording = {
      key,
      kind: "analyze",
      note: c.noteText,
      writtenOn: c.writtenOn,
      source: fromFakes ? "hand-written" : "recorded",
      model: fromFakes ? null : CLAUDE_MODEL,
      recordedAt: new Date().toISOString(),
      people: Object.fromEntries(input.people.map((p) => [p.id, p.name])),
      openTasks: Object.fromEntries(input.openTasks.map((t) => [t.id, t.label])),
      response: raw,
    };
    const file = `${slug(c.noteText)}-${key}.json`;
    results.push({ file, recording });
    console.log(`got   ${c.edgeCase} → ${file}`);
  }

  // The accuracy eval's notes, recorded by running the eval with a recording model.
  // A note seen twice (same text and day) keeps its first answer.
  const evalFailures: string[] = [];
  let fatal: string | null = null;
  const recordingAnalyze: AnalyzeNote = async (input) => {
    let raw: unknown = undefined;
    const result = await makeAnalyzeNote({
      llm: {
        async completeJson(system, user, schema) {
          if (fatal) throw new Error(fatal);
          try {
            raw = live ? await live.completeJson(system, user, schema) : await answerFromFakes(input);
            return raw;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (raw === undefined) evalFailures.push(`${input.noteText.slice(0, 40)}: ${message}`);
            // No credits or a bad key: don't send the other notes (see the check after runAll).
            if (/credit balance is too low|invalid x-api-key|authentication_error|permission_error/i.test(message)) fatal ??= message;
            throw error;
          }
        },
      },
    })(input);
    const key = recordingKey(input.noteText, input.writtenOn);
    if (raw !== undefined && raw !== null && !results.some((r) => r.recording.key === key)) {
      results.push({
        file: `eval-${slug(input.noteText)}-${key}.json`,
        recording: {
          key,
          kind: "analyze",
          note: input.noteText,
          writtenOn: input.writtenOn,
          source: fromFakes ? "hand-written" : "recorded",
          model: fromFakes ? null : CLAUDE_MODEL,
          recordedAt: new Date().toISOString(),
          people: Object.fromEntries(input.people.map((p) => [p.id, p.name])),
          openTasks: Object.fromEntries(input.openTasks.map((t) => [t.id, t.label])),
          response: raw,
        },
      });
    }
    return result;
  };
  const before = results.length;
  await runAll(recordingAnalyze, "record", 1);
  if (fatal) throw new Error(`Stopped: ${fatal}\nCheck the key and the account's credits (console.anthropic.com > Billing). Nothing was changed in lib/ai/recorded/.`);
  if (evalFailures.length > 0) {
    throw new Error(`${evalFailures.length} eval note(s) failed:\n  ${evalFailures.join("\n  ")}\nNothing was changed in lib/ai/recorded/.`);
  }
  console.log(`got   ${results.length - before} accuracy-eval notes (D1-D5)`);

  // Drafts and briefs for every sample person, keyed by the prompt.
  const db = createMemoryDb({ store: createMemoryStore(), userId: "recorder-drafts" });
  const fake = createFakeDrafts(db);
  const record = async (label: string, kind: "draft" | "brief", run: (llm: LlmClient) => Promise<unknown>, fromFakes: (user: string) => Promise<unknown>) => {
    let raw: unknown = undefined;
    let prompt = "";
    let failure: unknown = null;
    await run({
      async completeJson(system, user, schema) {
        prompt = user;
        try {
          raw = live ? await live.completeJson(system, user, schema) : await fromFakes(user);
          return raw;
        } catch (error) {
          failure = error;
          throw error;
        }
      },
    });
    if (failure && raw === undefined) throw new Error(`${label} failed: ${failure instanceof Error ? failure.message : String(failure)}. Nothing was changed in lib/ai/recorded/.`);
    if (raw === undefined || raw === null) return console.log(`skip  ${label} (no AI call needed)`);
    const key = promptKey(prompt);
    const file = `${kind}-${slug(label)}-${key}.json`;
    results.push({ file, recording: { key, kind, note: prompt, writtenOn: PROMPT_KEY_DATE, source: fromFakes_ ? "hand-written" : "recorded", model: fromFakes_ ? null : CLAUDE_MODEL, recordedAt: new Date().toISOString(), people: {}, openTasks: {}, response: raw } });
    console.log(`got   ${label} → ${file}`);
  };
  const fromFakes_ = fromFakes;
  for (const person of await db.listPeople()) {
    for (const kind of ["thank_you", "bump", "intro_email"] as DraftKind[]) {
      await record(`${person.name} ${kind}`, "draft", (llm) => makeDraftMessage({ llm, db })(person.id, kind), async () => {
        const r = await fake.draftMessage(person.id, kind);
        if (r.kind !== "ok") return null;
        const { subject, greetingName, paragraphs, signoff, claims, removed } = r.draft;
        // The stand-in's Denver example: the model "says" it, and the check removes it.
        const denver = removed.includes("our talk about Denver");
        return {
          subject, greetingName, signoff,
          paragraphs: denver ? [...paragraphs, "I also enjoyed our talk about Denver."] : paragraphs,
          claims: denver ? [...claims, { text: "our talk about Denver", evidence: "talked about Denver" }] : claims,
        };
      });
    }
    await record(`${person.name} brief`, "brief", (llm) => makePrepBriefFor({ llm, db })(person.id), async (user) => {
      const r = await fake.prepBriefFor(person.id);
      if (r.kind !== "ok") return null;
      const lines = user.split("\n");
      const noteFor = (evidence: string) => {
        const line = lines.find((l) => /^\[N\d+ /.test(l) && l.toLowerCase().includes(evidence.toLowerCase()));
        return line ? line.slice(1, line.indexOf(" ")) : "N1";
      };
      return {
        points: r.brief.points.map((p) => ({ text: p.text, evidence: p.evidence, note: noteFor(p.evidence) })),
        askAbout: r.brief.askAbout.map((q) => q.replace(/^Suggested question:\s*/i, "")).map((q) => q.charAt(0).toUpperCase() + q.slice(1)),
      };
    });
  }

  // Every note worked: now replace the old recordings.
  for (const f of readdirSync(DIR)) if (f.endsWith(".json")) rmSync(join(DIR, f));
  for (const { file, recording } of results) writeFileSync(join(DIR, file), JSON.stringify(recording, null, 2) + "\n");
  const files = results.map((r) => r.file);

  const imports = files.map((f, i) => `import r${i} from "./${f}";`).join("\n");
  writeFileSync(
    join(DIR, "index.ts"),
    `// Generated by \`npm run record\`. Don't edit by hand.\nimport type { Recording } from "./types";\n${imports}\n\nexport type { Recording };\nexport const RECORDINGS: Recording[] = [${files.map((_, i) => `r${i}`).join(", ")}] as Recording[];\n`,
  );
  console.log(`\n${files.length} recordings in lib/ai/recorded/`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
