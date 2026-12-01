// Exact wording, options and answers for every kind of question, so a change to any of
// them is noticed (mutation testing found these unpinned).
import { describe, expect, it } from "vitest";
import type { AnalyzeInput, AnalyzeResult, ModelSuggestion } from "../contracts";
import { BUILT_IN_FIRMS } from "../firms/catalog";
import { checkDetailed } from "./check";
import { makeAnalyzeNote } from "./analyze";
import { applyAnswers, buildQuestions } from "./questions";
import { modelSays, sampleNote } from "./testing";

type P = AnalyzeInput["people"][number];
const person = (id: string, name: string, extra: Partial<P> = {}): P => ({ id, name, nicknames: [], firmId: null, group: null, fieldSources: {}, removedAt: null, ...extra });
const SEED: P[] = [
  person("sarah", "Sarah Chen", { firmId: "evr", group: "M&A" }),
  person("ben", "Ben Kim", { firmId: "cvp", group: "M&A" }),
  person("marcus", "Marcus Webb", { firmId: "moelis", group: "TMT" }),
];
const firmName = (id: string) => BUILT_IN_FIRMS.find((f) => f.id === id)!.name;

function ask(model: ModelSuggestion[], noteText: string, opts: { writtenOn?: string; people?: P[] } = {}) {
  const ctx = { noteText, writtenOn: opts.writtenOn ?? "2026-10-21", people: opts.people ?? SEED, userFirms: [] };
  const r = buildQuestions(checkDetailed(model, ctx), ctx);
  return { ...r, result: { kind: "review" as const, ...r, secondOpinion: "done" as const } };
}
const ben = { existingId: "ben", quote: "Ben Kim" };
const task = (phrase: string, taskKind: "follow_up" | "chat" = "follow_up"): ModelSuggestion => ({ kind: "new_task", person: ben, taskKind, label: "x", duePhrase: { value: phrase, quote: phrase } });
const reviewOf = (r: AnalyzeResult) => {
  if (r.kind !== "review") throw new Error(JSON.stringify(r));
  return r;
};

describe("question wording and options", () => {
  it("shared shorthand lists every firm, joined with 'or'", () => {
    const { questions } = ask([{ kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firm: { value: "GS", quote: "GS" }, group: { value: "M&A", quote: "M&A" } }], "coffee w/ Tyler Brooks at GS M&A");
    expect(questions[0]).toMatchObject({
      prompt: `Did "GS" mean ${firmName("gs")} or ${firmName("gugg")}?`,
      options: [{ label: firmName("gs"), value: "gs" }, { label: firmName("gugg"), value: "gugg" }, { label: "Not sure yet", value: "unsure" }],
      defaultValue: "unsure", // nothing is guessed until the student picks (B01)
    });
  });

  it("a shorthand typo offers the guess and 'Something else'", () => {
    const { questions } = ask([{ kind: "new_person", name: { value: "Mia Lopez", quote: "Mia Lopez" }, firm: { value: "JPN", quote: "JPN" } }], "coffee w/ Mia Lopez, JPN");
    expect(questions[0]).toEqual(expect.objectContaining({
      kind: "which_firm",
      prompt: `Did "JPN" mean ${firmName("jpm")}?`,
      quote: "JPN",
      options: expect.arrayContaining([{ label: firmName("jpm"), value: "jpm" }, { label: "Something else", value: "other" }, { label: "Not sure yet", value: "unsure" }]),
      defaultValue: "unsure", // a guess, not a correction (B13)
    }));
    expect(questions[0].options.slice(-2)).toEqual([{ label: "Something else", value: "other" }, { label: "Not sure yet", value: "unsure" }]);
  });

  it("an unknown firm offers to add it or leave it blank", () => {
    const { questions } = ask([{ kind: "new_person", name: { value: "Owen Hart", quote: "Owen Hart" }, firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" } }], "coffee w/ Owen Hart, Ridgeline Capital");
    expect(questions[0].options).toEqual([{ label: "Yes, add it", value: "add" }, { label: "No, leave the firm blank", value: "blank" }]);
  });

  it("a dated phrase offers that day or No date", () => {
    const { questions } = ask([task("after Thanksgiving")], "ping Ben Kim after Thanksgiving", { writtenOn: "2026-11-23" });
    expect(questions[0]).toMatchObject({ quote: "after Thanksgiving", options: [{ label: "Mon, Nov 30", value: "2026-11-30" }, { label: "No date", value: "none" }] });
  });

  it("an undated phrase offers 1 week, 2 weeks or No date, worded for the kind of task", () => {
    const followUp = ask([task("soon")], "follow up w/ Ben Kim soon").questions[0];
    expect(followUp).toMatchObject({ prompt: "When should you follow up?", options: [{ label: "In 1 week", value: "2026-10-28" }, { label: "In 2 weeks", value: "2026-11-04" }, { label: "No date", value: "none" }] });
    expect(ask([task("soon", "chat")], "call Ben Kim soon").questions[0].prompt).toBe("When should this happen?");
  });

  it("impossible and past dates say what's wrong", () => {
    expect(ask([task("on Nov 31")], "call Ben Kim on Nov 31", { writtenOn: "2026-10-06" }).questions[0].prompt).toBe("That date doesn't exist. When did you mean?");
    expect(ask([task("10/4")], "call Ben Kim 10/4", { writtenOn: "2026-10-06" }).questions[0].prompt).toBe("That date has passed. When should it be?");
  });

  it("overwriting a field set by you shows the current value when it's known", () => {
    const people = SEED.map((p) => (p.id === "sarah" ? { ...p, fieldSources: { firmId: "you" as const, group: "you" as const, title: "you" as const } } : p));
    const sarah = { existingId: "sarah", quote: "Sarah Chen" };
    const firm = ask([{ kind: "update_person", person: sarah, set: { firm: { value: "Lazard", quote: "Lazard" } } }], "Sarah Chen is at Lazard now", { people }).questions[0];
    expect(firm).toMatchObject({ prompt: "Your record says Evercore (set by you). Change to Lazard?", quote: "Lazard", options: [{ label: "Keep", value: "keep" }, { label: "Change to Lazard", value: "change" }] });
    const group = ask([{ kind: "update_person", person: sarah, set: { group: { value: "TMT", quote: "TMT" } } }], "Sarah Chen moved to TMT", { people }).questions[0];
    expect(group.prompt).toBe("Your record says M&A (set by you). Change to TMT?");
    const title = ask([{ kind: "update_person", person: sarah, set: { title: { value: "VP", quote: "VP" } } }], "Sarah Chen is a VP now", { people }).questions[0];
    expect(title.prompt).toBe("You set this person's title yourself. Change it to VP?");
  });

  it("a loop through a longer chain asks whether to save it anyway", async () => {
    // Jordan introduced Sarah, Sarah introduced Alex; "Alex introduced me to Jordan" would close a loop.
    const { input, personId } = await sampleNote("Alex Rivera introduced me to Jordan Lee");
    const llm = modelSays([{ kind: "new_intro", from: { existingId: personId("Alex Rivera"), quote: "Alex Rivera" }, to: { existingId: personId("Jordan Lee"), quote: "Jordan Lee" }, evidence: { value: "Alex Rivera introduced me to Jordan Lee", quote: "Alex Rivera introduced me to Jordan Lee" } }]);
    const r = reviewOf(await makeAnalyzeNote({ llm })(input));
    expect(r.questions[0]).toMatchObject({ prompt: "Alex Rivera is already in Jordan Lee's introduction chain. Save this anyway?", options: [{ label: "Don't save it", value: "keep" }, { label: "Save it", value: "switch" }] });
  });

  it("a direct loop offers both directions", async () => {
    const { input, personId } = await sampleNote("Sarah Chen introduced me to Jordan Lee");
    const llm = modelSays([{ kind: "new_intro", from: { existingId: personId("Sarah Chen"), quote: "Sarah Chen" }, to: { existingId: personId("Jordan Lee"), quote: "Jordan Lee" }, evidence: { value: "Sarah Chen introduced me to Jordan Lee", quote: "Sarah Chen introduced me to Jordan Lee" } }]);
    const r = reviewOf(await makeAnalyzeNote({ llm })(input));
    expect(r.questions[0].options).toEqual([{ label: "Jordan Lee introduced Sarah Chen", value: "keep" }, { label: "Sarah Chen introduced Jordan Lee", value: "switch" }]);
    expect(applyAnswers(r, {}).kind === "review" && (applyAnswers(r, {}) as { suggestions: { state: string }[] }).suggestions[0].state).toBe("suggested_not_added"); // default Keep: not saved
    const switched = applyAnswers(r, { [r.questions[0].id]: "switch" });
    expect(switched.kind === "review" && switched.suggestions[0].state).toBe("ready");
  });
});

describe("applying answers", () => {
  it("leaving an update's only firm blank leaves nothing to save", () => {
    const people = SEED;
    const { result } = ask([{ kind: "update_person", person: { existingId: "ben", quote: "Ben Kim" }, set: { firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" } } }], "Ben Kim joined Ridgeline Capital", { people });
    const after = applyAnswers(result, { [result.questions[0].id]: "blank" });
    expect(after.kind === "review" && after.suggestions[0].state).toBe("suggested_not_added");
    const other = applyAnswers(result, { [result.questions[0].id]: "other" });
    expect(other.kind === "review" && other.suggestions[0].state).toBe("suggested_not_added");
  });

  it("leaving one of several fields blank keeps the rest", () => {
    const { result } = ask([{ kind: "update_person", person: { existingId: "ben", quote: "Ben Kim" }, set: { firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" }, title: { value: "VP", quote: "VP" } } }], "Ben Kim is a VP at Ridgeline Capital");
    const after = applyAnswers(result, { [result.questions[0].id]: "blank" });
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ state: "ready", set: { title: { value: "VP" } } });
    expect(after.kind === "review" && (after.suggestions[0] as { set: Record<string, unknown> }).set.firm).toBeUndefined();
  });

  it("'add' (before the page has added the firm) keeps the firm text and no id", () => {
    const { result } = ask([{ kind: "new_person", name: { value: "Owen Hart", quote: "Owen Hart" }, firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" } }], "coffee w/ Owen Hart, Ridgeline Capital");
    const after = applyAnswers(result, { [result.questions[0].id]: "add" });
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ state: "ready", firmId: null, firm: { value: "Ridgeline Capital" } });
  });

  it("Keep on a group set by you drops only the group", () => {
    const people = SEED.map((p) => (p.id === "sarah" ? { ...p, fieldSources: { group: "you" as const } } : p));
    const { result } = ask([{ kind: "update_person", person: { existingId: "sarah", quote: "Sarah Chen" }, set: { group: { value: "TMT", quote: "TMT" }, title: { value: "VP", quote: "VP" } } }], "Sarah Chen is a VP in TMT", { people });
    const after = applyAnswers(result, {});
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ state: "ready", set: { title: { value: "VP" } } });
    expect(after.kind === "review" && (after.suggestions[0] as { set: Record<string, unknown> }).set.group).toBeUndefined();
  });

  it("Keep on a firm set by you also drops the resolved firm id", () => {
    const people = SEED.map((p) => (p.id === "sarah" ? { ...p, fieldSources: { firmId: "you" as const } } : p));
    const { result } = ask([{ kind: "update_person", person: { existingId: "sarah", quote: "Sarah Chen" }, set: { firm: { value: "Lazard", quote: "Lazard" }, title: { value: "VP", quote: "VP" } } }], "Sarah Chen is a VP at Lazard", { people });
    const after = applyAnswers(result, {});
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ state: "ready" });
    expect(after.kind === "review" && "firmId" in after.suggestions[0]).toBe(false);
  });

  it("'Someone new' on a new name that looked familiar keeps it new, as written", () => {
    const { result } = ask([{ kind: "new_task", person: { newName: { value: "Benjamin Kim", quote: "Benjamin Kim" } }, taskKind: "thank_you", label: "Thank Benjamin", duePhrase: null }], "thank Benjamin Kim");
    const after = applyAnswers(result, { [result.questions[0].id]: "new" });
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ state: "ready", person: { newName: { value: "Benjamin Kim", quote: "Benjamin Kim" } } });
  });

  it("'Someone new' on a new person keeps it a new person", () => {
    const { result } = ask([{ kind: "new_person", name: { value: "Benjamin Kim", quote: "Benjamin Kim" } }], "coffee with Benjamin Kim");
    const after = applyAnswers(result, { [result.questions[0].id]: "new" });
    expect(after.kind === "review" && after.suggestions[0]).toMatchObject({ kind: "new_person", state: "ready" });
  });

  it("a blocking question isn't answered by its default", () => {
    const { result } = ask([{ kind: "timeline", person: { existingId: "ben", quote: "Benjamin Kim" }, text: { value: "coffee", quote: "coffee" } }], "coffee with Benjamin Kim");
    expect(result.questions[0].defaultValue).toBe("ben");
    const after = applyAnswers(result, {});
    expect(after.kind === "review" && after.suggestions[0].state).toBe("needs_answer");
  });

  it("over the cap, the later of two equally unsure items is the one set aside", () => {
    const people = [...SEED, person("alex", "Alex Rivera"), person("alex2", "Alex Shah")];
    const note = "call w/ Sarah. coffee w/ Marcus Web. Alex said hi. lunch w/ Benjamin Kim";
    const { suggestions } = ask([
      { kind: "timeline", person: { existingId: "sarah", quote: "Sarah" }, text: { value: "call", quote: "call" } },
      { kind: "timeline", person: { existingId: "marcus", quote: "Marcus Web" }, text: { value: "coffee", quote: "coffee" } },
      { kind: "timeline", person: { existingId: "alex", quote: "Alex" }, text: { value: "said hi", quote: "said hi" } },
      { kind: "timeline", person: { existingId: "ben", quote: "Benjamin Kim" }, text: { value: "lunch", quote: "lunch" } },
    ], note, { people });
    expect(new Set(suggestions.map((s) => s.confidence)).size).toBe(1); // all equally unsure
    expect(suggestions.map((s) => s.state)).toEqual(["needs_answer", "needs_answer", "needs_answer", "suggested_not_added"]);
  });
});
