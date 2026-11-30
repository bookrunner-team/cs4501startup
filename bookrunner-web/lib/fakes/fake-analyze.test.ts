import { describe, expect, it } from "vitest";
import type { AnalyzeInput, AnalyzeResult, Db, PersonRef, Suggestion } from "../contracts";
import { MAX_QUESTIONS_PER_NOTE } from "../contracts";
import { createFakeDrafts, FAKE_CASES, fakeAnalyze, LONG_NOTE, quoteFound } from "./fake-analyze";
import { BUILT_IN_FIRMS, createMemoryDb, createMemoryStore } from "./memory-db";

async function inputFor(db: Db, noteText: string, writtenOn: string, extraPeople: string[] = []): Promise<AnalyzeInput> {
  for (const name of extraPeople) {
    const note = await db.saveDraftNote({ text: name, source: "typed", quickLog: null, writtenOn, personId: null });
    await db.saveReviewedNote(note.id, [{ id: "seed", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "new_person", name: { value: name, quote: name }, firmId: null }], {});
  }
  const people = await db.listPeople();
  const allFirms = await db.listFirms();
  return {
    noteText,
    writtenOn,
    people: people.map(({ id, name, nicknames, firmId, group, fieldSources, removedAt }) => ({ id, name, nicknames, firmId, group, fieldSources, removedAt })),
    openTasks: (await db.listTasks({ status: "open" })).map(({ id, personId, kind, due, label }) => ({ id, personId, kind, due, label })),
    introLinks: (await db.listIntroLinks()).map(({ fromPersonId, toPersonId }) => ({ fromPersonId, toPersonId })),
    userFirms: allFirms.filter((f) => f.ownerId !== null),
  };
}

const BLOCKING = new Set(["which_firm", "same_person", "which_person", "name"]);

function requiredQuote(s: Suggestion): { path: string; quote: string | null } | null {
  switch (s.kind) {
    case "new_person": return { path: "name", quote: s.name.quote };
    case "new_task": return s.due !== null || s.duePhrase ? { path: "duePhrase", quote: s.duePhrase?.quote ?? null } : null;
    case "close_task":
    case "new_intro": return { path: "evidence", quote: s.evidence.quote };
    case "timeline": return { path: "text", quote: s.text.quote };
    case "update_task": return { path: "duePhrase", quote: s.duePhrase.quote };
    default: return null;
  }
}

function refs(s: Suggestion): PersonRef[] {
  if (s.kind === "new_person") return [];
  if (s.kind === "new_intro") return [s.from, s.to];
  return [s.person];
}

// The rules in sections 6 and 7 of the data formats, checked on any AnalyzeResult.
function expectValidAnalyzeResult(result: AnalyzeResult, input: AnalyzeInput) {
  if (result.kind === "rejected") {
    expect(["EMPTY_NOTE", "NOT_NETWORKING_NOTE", "UNSAFE_INSTRUCTION"]).toContain(result.code);
    expect(result.message.length).toBeGreaterThan(0);
    return;
  }
  if (result.kind === "failed") {
    expect(result.message.length).toBeGreaterThan(0);
    return;
  }
  const { suggestions, questions } = result;
  const ids = new Set(suggestions.map((s) => s.id));
  expect(ids.size).toBe(suggestions.length);
  expect(questions.length).toBeLessThanOrEqual(MAX_QUESTIONS_PER_NOTE);
  const people = new Set(input.people.map((p) => p.id));
  const firms = new Set([...BUILT_IN_FIRMS, ...input.userFirms].map((f) => f.id));

  for (const s of suggestions) {
    expect(s.confidence).toBeGreaterThanOrEqual(0);
    expect(s.confidence).toBeLessThanOrEqual(1);
    for (const [, found] of Object.entries(s.check.quotes)) expect(typeof found).toBe("boolean");

    const req = requiredQuote(s);
    if (req && !quoteFound(input.noteText, req.quote)) expect(s.state, `${s.kind} with no ${req.path} quote`).not.toBe("ready");
    if (s.state === "ready") expect(Object.values(s.check.quotes).every(Boolean), `${s.kind} is ready with an unfound quote`).toBe(true);
    if (s.state === "needs_answer") expect(questions.some((q) => q.suggestionId === s.id), `${s.kind} needs an answer but has no question`).toBe(true);

    if ((s.kind === "new_task" || s.kind === "update_task") && s.due !== null) {
      expect(s.duePhrase, "a due date must come from a phrase").not.toBeNull();
      expect(s.check.dateFromCode).toBe(true);
    }
    if ((s.kind === "new_person" || s.kind === "update_person") && s.firmId) expect(firms.has(s.firmId)).toBe(true);
    for (const r of refs(s)) if ("existingId" in r) expect(people.has(r.existingId)).toBe(true);
    if (s.kind === "close_task" || s.kind === "update_task") expect(input.openTasks.some((t) => t.id === s.taskId)).toBe(true);
  }

  for (const q of questions) {
    expect(q.blocksSaving).toBe(BLOCKING.has(q.kind));
    if (q.suggestionId !== null) expect(ids.has(q.suggestionId)).toBe(true);
    if (q.defaultValue !== null && q.options.length) expect(q.options.map((o) => o.value)).toContain(q.defaultValue);
  }
}

function freshDb() {
  return createMemoryDb({ store: createMemoryStore(), userId: "fake-test" });
}

describe("fakes › fake analyze returns a valid AnalyzeResult for every note in edge-cases.md", () => {
  for (const c of FAKE_CASES) {
    it(`${c.edgeCase}: ${c.noteText.slice(0, 50)}`, async () => {
      const input = await inputFor(freshDb(), c.noteText, c.writtenOn, c.extraPeople);
      const result = await fakeAnalyze(input);
      expectValidAnalyzeResult(result, input);
      expect(result.kind === "failed", "every edge-case note has an answer").toBe(false);
    });
  }
});

describe("fake analyze shows each path the page must handle", () => {
  const run = async (edgeCase: string, setup?: (db: Db) => Promise<void>) => {
    const c = FAKE_CASES.find((x) => x.edgeCase === edgeCase)!;
    const db = freshDb();
    await setup?.(db);
    return fakeAnalyze(await inputFor(db, c.noteText, c.writtenOn, c.extraPeople));
  };

  it("rejects empty and unsafe notes", async () => {
    expect(await run("E01")).toMatchObject({ kind: "rejected", code: "EMPTY_NOTE" });
    expect(await run("E06")).toMatchObject({ kind: "rejected", code: "UNSAFE_INSTRUCTION" });
  });

  it("asks which firm for GS M&A", async () => {
    const r = await run("E16");
    expect(r.kind === "review" && r.questions.map((q) => q.kind)).toEqual(["which_firm"]);
  });

  it("keeps the follow-up at the end of the long note", async () => {
    expect(LONG_NOTE.length).toBeLessThanOrEqual(5000);
    expect(LONG_NOTE.split(/\s+/).length).toBeGreaterThan(700);
    const r = await run("E03");
    expect(r.kind === "review" && r.suggestions[0]).toMatchObject({ kind: "new_task", due: "2026-11-04" });
  });

  it("marks the invented follow-up as suggested, not added", async () => {
    const r = await run("E31b");
    expect(r.kind === "review" && r.suggestions.find((s) => s.kind === "new_task")?.state).toBe("suggested_not_added");
  });

  it("closes Priya's reach-out task from the Jordan note", async () => {
    const r = await run("E32");
    expect(r.kind === "review" && r.suggestions.some((s) => s.kind === "close_task")).toBe(true);
  });

  it("asks before overwriting a firm set by you, and not otherwise", async () => {
    const plain = await run("E67");
    expect(plain.kind === "review" && plain.questions).toEqual([]);
    const r = await run("E67", async (db) => {
      const sarah = (await db.listPeople()).find((p) => p.name === "Sarah Chen")!;
      await db.updateField(sarah.id, "firmId", "evr");
    });
    expect(r.kind === "review" && r.questions[0]).toMatchObject({ kind: "overwrite_yours", defaultValue: "keep" });
  });

  it("stops asking once a nickname or a firm is remembered", async () => {
    const marcus = await run("E14", async (db) => {
      const m = (await db.listPeople()).find((p) => p.name === "Marcus Webb")!;
      const note = await db.saveDraftNote({ text: "Marcus Web from Moelis replied", source: "typed", quickLog: null, writtenOn: "2026-10-21", personId: null });
      await db.saveReviewedNote(note.id, [{ id: "t", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "timeline", person: { existingId: m.id, quote: "Marcus Web" }, text: { value: "replied", quote: "replied" } }], {});
    });
    expect(marcus.kind === "review" && marcus.questions).toEqual([]);

    const benjamin = await run("E13", async (db) => {
      const b = (await db.listPeople()).find((p) => p.name === "Ben Kim")!;
      const note = await db.saveDraftNote({ text: "coffee with Benjamin Kim", source: "typed", quickLog: null, writtenOn: "2026-10-21", personId: null });
      await db.saveReviewedNote(note.id, [{ id: "t", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "timeline", person: { existingId: b.id, quote: "Benjamin Kim" }, text: { value: "coffee", quote: "coffee" } }], {});
    });
    expect(benjamin.kind === "review" && benjamin.questions).toEqual([]);

    const ridgeline = await run("E20", async (db) => {
      await db.addFirm({ name: "Ridgeline Capital", kind: "private_equity", aliases: ["Ridgeline"], groups: [] });
    });
    expect(ridgeline.kind === "review" && ridgeline.questions).toEqual([]);
  });

  it("fails clearly for a note it has no answer for", async () => {
    const input = await inputFor(freshDb(), "lunch with someone new", "2026-10-21");
    expect(await fakeAnalyze(input)).toMatchObject({ kind: "failed" });
  });
});

describe("fake drafts and briefs", () => {
  const setup = async () => {
    const db = freshDb();
    const people = await db.listPeople();
    const id = (name: string) => people.find((p) => p.name === name)!.id;
    return { ...createFakeDrafts(db), id };
  };

  it("drops the unbacked Denver claim and keeps only claims found in notes", async () => {
    const { draftMessage, id } = await setup();
    const r = await draftMessage(id("Ben Kim"), "thank_you");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.draft.removed).toEqual(["our talk about Denver"]);
    expect(r.draft.paragraphs.join(" ")).not.toContain("Denver");
    expect(r.draft.claims.length).toBeGreaterThan(0);
  });

  it("gives a generic draft with no claims for a person with no notes", async () => {
    const { draftMessage, id } = await setup();
    const r = await draftMessage(id("Dana Ortiz"), "thank_you");
    expect(r.kind === "ok" && r.draft.claims).toEqual([]);
  });

  it("names the introducer in an intro email", async () => {
    const { draftMessage, id } = await setup();
    const r = await draftMessage(id("Alex Rivera"), "intro_email");
    expect(r.kind === "ok" && r.draft.paragraphs.join(" ")).toContain("Sarah Chen");
    expect(r.kind === "ok" && r.draft.claims[0].evidence).toContain("Alex Rivera");
  });

  it("ties every brief point to a note", async () => {
    const { prepBriefFor, id } = await setup();
    const r = await prepBriefFor(id("Priya Shah"));
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.brief.points.length).toBeGreaterThan(0);
    for (const p of r.brief.points) expect(p.noteId).toBeTruthy();
    for (const q of r.brief.askAbout) expect(q.startsWith("Suggested question")).toBe(true);
  });
});
