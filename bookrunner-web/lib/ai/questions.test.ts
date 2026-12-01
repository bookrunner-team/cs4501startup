import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalyzeInput, AnalyzeResult, ModelSuggestion, Suggestion } from "../contracts";
import { MAX_QUESTIONS_PER_NOTE } from "../contracts";
import { checkDetailed } from "./check";
import { applyAnswers, buildQuestions } from "./questions";

type P = AnalyzeInput["people"][number];
const person = (id: string, name: string, extra: Partial<P> = {}): P => ({ id, name, nicknames: [], firmId: null, group: null, fieldSources: {}, removedAt: null, ...extra });
const SEED: P[] = [
  person("sarah", "Sarah Chen", { firmId: "evr", group: "M&A" }),
  person("jordan", "Jordan Lee", { firmId: "laz", group: "RX" }),
  person("ben", "Ben Kim", { firmId: "cvp", group: "M&A" }),
  person("marcus", "Marcus Webb", { firmId: "moelis", group: "TMT" }),
  person("alex", "Alex Rivera", { firmId: "pjt", group: "M&A" }),
  person("alex-shah", "Alex Shah"),
];

function analyze(model: ModelSuggestion[], noteText: string, opts: { writtenOn?: string; people?: P[] } = {}) {
  const ctx = { noteText, writtenOn: opts.writtenOn ?? "2026-10-21", people: opts.people ?? SEED, userFirms: [] };
  return buildQuestions(checkDetailed(model, ctx), ctx);
}
const byKind = (r: { questions: { kind: string }[] }) => r.questions.map((q) => q.kind);

afterEach(() => vi.restoreAllMocks());

describe("questions (Feature 5)", () => {
  it("questions › never more than 3 per note", () => {
    const note = "coffee w/ Tyler Brooks at GS M&A, Benjamin Kim, call w/ Sarah, Marcus Web replied, Alex said apply early";
    const r = analyze([
      { kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firm: { value: "GS", quote: "GS" }, group: { value: "M&A", quote: "M&A" } },
      { kind: "timeline", person: { existingId: "ben", quote: "Benjamin Kim" }, text: { value: "coffee", quote: "coffee" } },
      { kind: "timeline", person: { existingId: "sarah", quote: "Sarah" }, text: { value: "call", quote: "call" } },
      { kind: "timeline", person: { existingId: "marcus", quote: "Marcus Web" }, text: { value: "replied", quote: "replied" } },
      { kind: "timeline", person: { existingId: "alex", quote: "Alex" }, text: { value: "apply early", quote: "apply early" } },
    ], note);
    expect(r.questions.length).toBe(MAX_QUESTIONS_PER_NOTE);
    // The two that didn't get a question are "Suggested, not added", and they're the least confident.
    const dropped = r.suggestions.filter((s) => s.state === "suggested_not_added");
    expect(dropped.length).toBe(2);
    const kept = r.suggestions.filter((s) => s.state === "needs_answer");
    expect(Math.max(...dropped.map((s) => s.confidence))).toBeLessThanOrEqual(Math.min(...kept.map((s) => s.confidence)));
    for (const s of kept) expect(r.questions.some((q) => q.suggestionId === s.id)).toBe(true);
  });

  it("questions › only who and which firm block saving", () => {
    const r = analyze([
      { kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firm: { value: "GS", quote: "GS" }, group: { value: "M&A", quote: "M&A" } },
      { kind: "timeline", person: { existingId: "sarah", quote: "Sarah" }, text: { value: "call", quote: "call" } },
      { kind: "new_task", person: { existingId: "ben", quote: "Ben Kim" }, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "after Thanksgiving", quote: "after Thanksgiving" } },
    ], "coffee w/ Tyler Brooks at GS M&A. call w/ Sarah. ping Ben Kim after Thanksgiving", { writtenOn: "2026-11-23" });
    const blocking = Object.fromEntries(r.questions.map((q) => [q.kind, q.blocksSaving]));
    expect(blocking).toEqual({ which_firm: true, same_person: true, date: false });
  });

  it("questions › applyAnswers makes no AI call", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const r = analyze([
      { kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firm: { value: "GS", quote: "GS" }, group: { value: "M&A", quote: "M&A" } },
    ], "coffee w/ Tyler Brooks at GS M&A");
    const result: AnalyzeResult & { kind: "review" } = { kind: "review", ...r, secondOpinion: "done" };
    const after = applyAnswers(result, { [r.questions[0].id]: "gugg" });
    expect(after).not.toBeInstanceOf(Promise);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ state: "ready", firmId: "gugg" });
    expect(after.kind === "review" && after.questions).toEqual([]);
  });

  it("check › never overwrites a field set by you", () => {
    // E67: Sarah's firm is Evercore, set by you; a new note says Lazard.
    const people = SEED.map((p) => (p.id === "sarah" ? { ...p, fieldSources: { firmId: "you" as const } } : p));
    const r = analyze([{ kind: "update_person", person: { existingId: "sarah", quote: "Sarah Chen" }, set: { firm: { value: "Lazard", quote: "Lazard" } } }], "Sarah Chen is at Lazard now", { people });
    expect(r.suggestions[0].state).toBe("needs_answer");
    expect(r.questions[0]).toMatchObject({ kind: "overwrite_yours", defaultValue: "keep", blocksSaving: false });
    expect(r.questions[0].prompt).toContain("Evercore");
    expect(r.questions[0].prompt).toContain("set by you");

    // Keep (the default): the suggestion no longer changes the firm.
    const result = { kind: "review" as const, ...r, secondOpinion: "done" as const };
    const kept = applyAnswers(result, {});
    expect(kept.kind === "review" && kept.suggestions[0].state).toBe("suggested_not_added");
    const changed = applyAnswers(result, { [r.questions[0].id]: "change" });
    expect(changed.kind === "review" && changed.suggestions[0]).toMatchObject({ state: "ready", firmId: "laz" });

    // Not set by you: no question.
    const plain = analyze([{ kind: "update_person", person: { existingId: "sarah", quote: "Sarah Chen" }, set: { firm: { value: "Lazard", quote: "Lazard" } } }], "Sarah Chen is at Lazard now");
    expect(plain.questions).toEqual([]);
  });
});

describe("question wording and defaults", () => {
  it("same person: default Yes, and No makes them a new person", () => {
    const r = analyze([{ kind: "timeline", person: { existingId: "ben", quote: "Benjamin Kim" }, text: { value: "coffee", quote: "coffee" } }], "coffee with Benjamin Kim");
    const q = r.questions[0];
    expect(q).toMatchObject({ kind: "same_person", prompt: "Same person as Ben Kim?", quote: "Benjamin Kim", defaultValue: "ben" });
    const result = { kind: "review" as const, ...r, secondOpinion: "done" as const };
    const yes = applyAnswers(result, { [q.id]: "ben" });
    expect(yes.kind === "review" && yes.suggestions[0]).toMatchObject({ state: "ready", person: { existingId: "ben" } });
    const no = applyAnswers(result, { [q.id]: "new" });
    expect(no.kind === "review" && no.suggestions[0]).toMatchObject({ state: "ready", person: { newName: { value: "Benjamin Kim" } } });
  });

  it("a new person who may already exist becomes an update when the answer is Yes", () => {
    const r = analyze([{ kind: "new_person", name: { value: "Benjamin Kim", quote: "Benjamin Kim" }, title: { value: "VP", quote: "VP" } }], "coffee with Benjamin Kim, VP now");
    const result = { kind: "review" as const, ...r, secondOpinion: "done" as const };
    const yes = applyAnswers(result, { [r.questions[0].id]: "ben" });
    expect(yes.kind === "review" && yes.suggestions[0]).toMatchObject({ kind: "update_person", state: "ready", person: { existingId: "ben", quote: "Benjamin Kim" }, set: { title: { value: "VP" } } });
  });

  it("which person lists everyone it could be plus Someone new, with no default", () => {
    const r = analyze([{ kind: "timeline", person: { existingId: "alex", quote: "Alex" }, text: { value: "apply early", quote: "apply early" } }], "Alex said apply early");
    expect(r.questions[0]).toMatchObject({ kind: "which_person", prompt: "Which Alex?", defaultValue: null });
    expect(r.questions[0].options.map((o) => o.label)).toEqual(["Alex Rivera", "Alex Shah", "Someone new"]);
  });

  it("an unanswered blocking question keeps the item waiting", () => {
    const r = analyze([{ kind: "timeline", person: { existingId: "alex", quote: "Alex" }, text: { value: "apply early", quote: "apply early" } }], "Alex said apply early");
    const after = applyAnswers({ kind: "review", ...r, secondOpinion: "done" }, {});
    expect(after.kind === "review" && after.suggestions[0].state).toBe("needs_answer");
    expect(after.kind === "review" && after.questions.length).toBe(1);
  });

  it("which firm: GS lists Goldman first, but nothing is picked until the student does (B01)", () => {
    const r = analyze([{ kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firm: { value: "GS", quote: "GS" }, group: { value: "M&A", quote: "M&A" } }], "coffee w/ Tyler Brooks at GS M&A");
    expect(r.questions[0]).toMatchObject({ kind: "which_firm", quote: "GS", defaultValue: "unsure" });
    expect(r.questions[0].options.map((o) => o.value)).toEqual(["gs", "gugg", "unsure"]);
  });

  it("unknown firm asks to add it; leaving it blank drops the firm", () => {
    const r = analyze([{ kind: "new_person", name: { value: "Owen Hart", quote: "Owen Hart" }, firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" } }], "coffee w/ Owen Hart, Ridgeline Capital");
    expect(r.questions[0]).toMatchObject({ kind: "which_firm", prompt: "Add Ridgeline Capital as a new firm?", defaultValue: "add" });
    const blank = applyAnswers({ kind: "review", ...r, secondOpinion: "done" }, { [r.questions[0].id]: "blank" });
    expect(blank.kind === "review" && blank.suggestions[0]).toMatchObject({ state: "ready", firmId: null });
    expect(blank.kind === "review" && (blank.suggestions[0] as Suggestion & { firm?: unknown }).firm).toBeUndefined();
    // The page calls db.addFirm on "add" and passes the new firm's id as the answer.
    const added = applyAnswers({ kind: "review", ...r, secondOpinion: "done" }, { [r.questions[0].id]: "u-ridgeline" });
    expect(added.kind === "review" && added.suggestions[0]).toMatchObject({ state: "ready", firmId: "u-ridgeline" });
  });

  it("date: a pre-filled best guess that doesn't block, and the answer sets due", () => {
    const r = analyze([{ kind: "new_task", person: { existingId: "ben", quote: "Ben Kim" }, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "after Thanksgiving", quote: "after Thanksgiving" } }], "ping Ben Kim after Thanksgiving", { writtenOn: "2026-11-23" });
    expect(r.questions[0]).toMatchObject({ kind: "date", prompt: "Mon, Nov 30?", defaultValue: "2026-11-30", blocksSaving: false });
    const accepted = applyAnswers({ kind: "review", ...r, secondOpinion: "done" }, {});
    expect(accepted.kind === "review" && accepted.suggestions[0]).toMatchObject({ state: "ready", due: "2026-11-30" });
    const moved = applyAnswers({ kind: "review", ...r, secondOpinion: "done" }, { [r.questions[0].id]: "2026-12-01" });
    expect(moved.kind === "review" && moved.suggestions[0]).toMatchObject({ due: "2026-12-01" });
  });

  it("date: a vague phrase offers real dates and No date", () => {
    const r = analyze([{ kind: "new_task", person: { existingId: "ben", quote: "Ben Kim" }, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "soon", quote: "soon" } }], "follow up w/ Ben Kim soon");
    expect(r.questions[0]).toMatchObject({ kind: "date", prompt: "When should you follow up?", defaultValue: "none" }); // no invented date (B06)
    expect(r.questions[0].options.map((o) => o.value)).toEqual(["2026-10-28", "2026-11-04", "none"]);
    const none = applyAnswers({ kind: "review", ...r, secondOpinion: "done" }, {});
    expect(none.kind === "review" && none.suggestions[0]).toMatchObject({ state: "ready", due: null });
  });

  it("ready items get no question", () => {
    const r = analyze([{ kind: "timeline", person: { existingId: "ben", quote: "Ben Kim" }, text: { value: "great chat", quote: "great chat" } }], "great chat with Ben Kim");
    expect(byKind(r)).toEqual([]);
    expect(r.suggestions[0].state).toBe("ready");
  });
});
