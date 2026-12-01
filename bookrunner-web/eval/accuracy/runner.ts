// Feeds notes through the real app path, the way a hurried student would: analyze the
// note, accept every default answer, keep everything except "suggested, not added", and
// save. One note at a time, so each note sees what the earlier ones saved (F4).

import type { AnalyzeInput, AnalyzeNote, AnalyzeResult, Db, Id, Suggestion, TaskKind } from "../../lib/contracts";
import { applyAnswers } from "../../lib/ai/questions";
import { createMemoryDb, createMemoryStore } from "../../lib/fakes/memory-db";
import type { BenchmarkSeed } from "../benchmark/score.mjs";
import { toBenchmarkOutput, type BenchmarkOutput, type IdMap } from "./adapter";

export interface NoteRun {
  id: string;
  note: string;
  writtenOn: string;
  result: AnalyzeResult;
  answers: Record<Id, string>;
  saved: Suggestion[]; // what went to saveReviewedNote
  output: BenchmarkOutput;
  error?: string;
}

export async function inputFor(db: Db, noteText: string, writtenOn: string): Promise<AnalyzeInput> {
  const firms = await db.listFirms();
  return {
    noteText,
    writtenOn,
    people: (await db.listPeople()).map(({ id, name, nicknames, firmId, group, fieldSources, removedAt }) => ({ id, name, nicknames, firmId, group, fieldSources, removedAt })),
    openTasks: (await db.listTasks({ status: "open" })).map(({ id, personId, kind, due, label }) => ({ id, personId, kind, due, label })),
    introLinks: (await db.listIntroLinks()).map(({ fromPersonId, toPersonId }) => ({ fromPersonId, toPersonId })),
    userFirms: firms.filter((f) => f.ownerId !== null),
  };
}

/** The answer a student gives by tapping nothing: the pre-selected one, else the first option. */
export function defaultAnswers(result: AnalyzeResult & { kind: "review" }): Record<Id, string> {
  const answers: Record<Id, string> = {};
  for (const q of result.questions) {
    const value = q.defaultValue ?? q.options[0]?.value;
    if (value !== undefined) answers[q.id] = value;
  }
  return answers;
}

/** Analyze one note against `db`, accept the defaults, save, and report what happened. */
export async function runNote(db: Db, analyze: AnalyzeNote, id: string, note: string, writtenOn: string, ids: IdMap = {}): Promise<NoteRun> {
  const input = await inputFor(db, note, writtenOn);
  let result: AnalyzeResult;
  try {
    result = await analyze(input);
  } catch (error) {
    result = { kind: "failed", message: error instanceof Error ? error.message : String(error) };
  }
  if (result.kind !== "review") {
    return { id, note, writtenOn, result, answers: {}, saved: [], output: toBenchmarkOutput(result, input, ids, []), error: result.kind === "failed" ? result.message : undefined };
  }
  const answers = defaultAnswers(result);
  const answered = applyAnswers(result, answers);
  const saved = answered.kind === "review" ? answered.suggestions.filter((s) => s.state !== "suggested_not_added") : [];
  const draft = await db.saveDraftNote({ text: note, source: "typed", quickLog: null, writtenOn, personId: null });
  let error: string | undefined;
  try {
    await db.saveReviewedNote(draft.id, saved, answers);
  } catch (e) {
    error = `save failed: ${e instanceof Error ? e.message : String(e)}`;
  }
  return { id, note, writtenOn, result, answers, saved, output: toBenchmarkOutput(result, input, ids, saved), error };
}

/** Notes in order, one at a time, all into the same db. */
export async function runSequence(db: Db, analyze: AnalyzeNote, notes: { id: string; note: string; writtenOn: string }[]): Promise<NoteRun[]> {
  const runs: NoteRun[] = [];
  for (const n of notes) runs.push(await runNote(db, analyze, n.id, n.note, n.writtenOn));
  return runs;
}

const ready = { confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" as const }, state: "ready" as const };

/**
 * A fresh db holding the benchmark's starting state (eval/benchmark/seed-db.json), and
 * the map from app ids back to the benchmark's ids.
 */
export async function seededBenchmarkDb(seed: BenchmarkSeed, userId = "eval-user"): Promise<{ db: Db; ids: IdMap }> {
  const db = createMemoryDb({ store: createMemoryStore(), userId, seed: false });
  const firmName = (id: string | null | undefined) => seed.firms?.find((f) => f.id === id)?.name ?? id ?? null;
  const nameOf = (id: string | undefined) => seed.contacts.find((c) => c.id === id)?.name ?? null;
  await db.saveImport(
    seed.contacts.map((c, i) => ({
      name: c.name, title: c.title ?? null, firmText: firmName(c.firmId), group: c.group ?? null, city: c.city ?? null,
      introducedByName: nameOf(c.referredBy), lastTouch: null, notes: null, sourceRow: i + 2,
    })),
  );
  const people = await db.listPeople();
  const appId = new Map(people.map((p) => [p.name, p.id]));
  const ids: IdMap = { people: {}, tasks: {} };
  for (const c of seed.contacts) {
    const id = appId.get(c.name);
    if (id) ids.people![id] = c.id;
  }
  if (seed.tasks?.length) {
    const draft = await db.saveDraftNote({ text: "benchmark starting tasks", source: "typed", quickLog: null, writtenOn: seed.refDate ?? "2026-10-21", personId: null });
    await db.saveReviewedNote(
      draft.id,
      seed.tasks.map((t): Suggestion => ({
        ...ready, id: t.id, kind: "new_task", person: { existingId: appId.get(nameOf(t.contactId) ?? "")!, quote: "" },
        taskKind: t.kind as TaskKind, label: t.label, duePhrase: null, due: t.due,
      })),
      {},
    );
    for (const task of await db.listTasks({ status: "open" })) {
      const t = seed.tasks.find((x) => x.label === task.label);
      if (t) ids.tasks![task.id] = t.id;
    }
  }
  return { db, ids };
}

// Benchmark ids for the demo seed's open tasks, as the hard cases (eval/hard) name them.
export const DEMO_TASK_IDS: Record<string, string> = {
  "Reach out to Jordan": "t-priya-jordan",
  "Follow up with Ben Kim": "t-ben-fu",
};

/** A fresh db with the demo seed (lib/fakes/seed.ts), for the hard cases. */
export async function seededDemoDb(userId = "eval-user"): Promise<{ db: Db; ids: IdMap; seed: BenchmarkSeed }> {
  const db = createMemoryDb({ store: createMemoryStore(), userId });
  const people = await db.listPeople();
  const tasks = await db.listTasks({ status: "open" });
  const ids: IdMap = { people: {}, tasks: {} };
  for (const t of tasks) if (DEMO_TASK_IDS[t.label]) ids.tasks![t.id] = DEMO_TASK_IDS[t.label];
  const seed: BenchmarkSeed = { contacts: people.map((p) => ({ id: p.id, name: p.name, firmId: p.firmId, group: p.group })) };
  return { db, ids, seed };
}
