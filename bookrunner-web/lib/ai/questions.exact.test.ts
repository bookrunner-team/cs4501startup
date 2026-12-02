// Every question kind, pinned whole: id, prompt, quote, options in order, default and whether
// it blocks saving. Mutation testing showed that earlier tests checked only parts of these.
import { describe, expect, it } from "vitest";
import type { QuickQuestion, Suggestion } from "../contracts";
import { BUILT_IN_FIRMS } from "../firms/catalog";
import type { CheckContext, Checked, Reason } from "./check";
import { formatLong } from "../dates";
import { applyAnswers, buildQuestions } from "./questions";

const firm = (id: string) => BUILT_IN_FIRMS.find((f) => f.id === id)!;
const person = (id: string, name: string, extra: Partial<CheckContext["people"][number]> = {}) => ({ id, name, nicknames: [], firmId: null, group: null, fieldSources: {}, removedAt: null, ...extra });
const ctx: CheckContext = {
  noteText: "note",
  writtenOn: "2026-10-21",
  people: [person("ben", "Ben Kim", { firmId: "cvp", group: "M&A" }), person("ben2", "Ben Adler"), person("sarah", "Sarah Chen", { firmId: "evr", group: "M&A" })],
  userFirms: [{ id: "u-ridge", name: "Ridgeline Capital", kind: "other", aliases: [], groups: [], ownerId: "me" }],
};
const base = { confidence: 0.5, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" as const }, state: "needs_answer" as const };
const newPerson = (id = "s1"): Suggestion => ({ ...base, id, kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firmId: null });
const update = (id = "s1"): Suggestion => ({ ...base, id, kind: "update_person", person: { existingId: "ben", quote: "Ben" }, set: { firm: { value: "GS", quote: "GS" } } });
const task = (taskKind: "follow_up" | "chat" = "follow_up", id = "s1"): Suggestion => ({ ...base, id, kind: "new_task", person: { existingId: "ben", quote: "Ben" }, taskKind, label: "x", duePhrase: { value: "soon", quote: "soon" }, due: null });
const intro = (id = "s1"): Suggestion => ({ ...base, id, kind: "new_intro", from: { existingId: "ben", quote: "Ben" }, to: { existingId: "sarah", quote: "Sarah" }, evidence: { value: "intro", quote: "intro" } });

function only(s: Suggestion, r: Reason, c: CheckContext = ctx): QuickQuestion {
  const { questions } = buildQuestions([{ suggestion: s, reasons: [r] }], c);
  expect(questions).toHaveLength(1);
  return questions[0];
}
const opts = (...pairs: [string, string][]) => pairs.map(([label, value]) => ({ label, value }));

describe("person questions", () => {
  it("same person: Yes / No, someone new, defaulting to Yes, and it blocks saving", () => {
    expect(only(task(), { kind: "person", path: "person", written: "Benjamin", match: { kind: "ask_same", personId: "ben", reason: "nickname" } })).toEqual({
      id: "s1|person|person", kind: "same_person", suggestionId: "s1", prompt: "Same person as Ben Kim?", quote: "Benjamin",
      options: opts(["Yes", "ben"], ["No, someone new", "new"]), defaultValue: "ben", blocksSaving: true,
    });
  });
  it("which person: each name, then Someone new, with no default", () => {
    expect(only(task(), { kind: "person", path: "person", written: "Ben", match: { kind: "ask_which", personIds: ["ben", "ben2"] } })).toEqual({
      id: "s1|person|person", kind: "which_person", suggestionId: "s1", prompt: "Which Ben?", quote: "Ben",
      options: opts(["Ben Kim", "ben"], ["Ben Adler", "ben2"], ["Someone new", "new"]), defaultValue: null, blocksSaving: true,
    });
  });
  it("someone not in the app is called 'someone'", () => {
    expect(only(task(), { kind: "person", path: "person", written: "Zed", match: { kind: "ask_same", personId: "gone", reason: "typo" } }).prompt).toBe("Same person as someone?");
  });
});

describe("firm questions", () => {
  it("three shared options are joined with commas and 'or'", () => {
    const options = [firm("gs"), firm("gugg"), firm("ms")];
    expect(only(newPerson(), { kind: "firm", written: "G", resolution: { kind: "ambiguous", options } })).toEqual({
      id: "s1|firm|", kind: "which_firm", suggestionId: "s1", prompt: `Did "G" mean ${options[0].name}, ${options[1].name} or ${options[2].name}?`, quote: "G",
      options: opts([options[0].name, "gs"], [options[1].name, "gugg"], [options[2].name, "ms"], ["Not sure yet", "unsure"]), defaultValue: "unsure", blocksSaving: true,
    });
  });
  it("a typo names the first guess and lists every guess", () => {
    expect(only(newPerson(), { kind: "firm", written: "JPN", resolution: { kind: "typo", text: "JPN", guesses: [firm("jpm"), firm("jeff")] } })).toEqual({
      id: "s1|firm|", kind: "which_firm", suggestionId: "s1", prompt: `Did "JPN" mean ${firm("jpm").name}?`, quote: "JPN",
      options: opts([firm("jpm").name, "jpm"], [firm("jeff").name, "jeff"], ["Something else", "other"], ["Not sure yet", "unsure"]), defaultValue: "unsure", blocksSaving: true,
    });
  });
  it("an unknown firm offers to add it, defaulting to add", () => {
    expect(only(newPerson(), { kind: "firm", written: "Ridge", resolution: { kind: "unknown", text: "Ridge" } })).toEqual({
      id: "s1|firm|", kind: "which_firm", suggestionId: "s1", prompt: "Add Ridge as a new firm?", quote: "Ridge",
      options: opts(["Yes, add it", "add"], ["No, leave the firm blank", "blank"]), defaultValue: "add", blocksSaving: true,
    });
  });
});

describe("group questions", () => {
  it("a group the firm doesn't have names the firm and lists its groups", () => {
    expect(only(newPerson(), { kind: "group", written: "DCM", options: ["M&A", "Restructuring"], firmName: "Centerview" })).toEqual({
      id: "s1|group|", kind: "group", suggestionId: "s1", prompt: "Centerview doesn't have a DCM group. Which group?", quote: "DCM",
      options: opts(["M&A", "M&A"], ["Restructuring", "Restructuring"], ["Leave blank", "blank"]), defaultValue: "blank", blocksSaving: false,
    });
  });
  it("a misspelled group with one guess asks about that one", () => {
    expect(only(newPerson(), { kind: "group", written: "industrails", options: ["Industrials"], firmName: null }).prompt).toBe('Did "industrails" mean Industrials?');
  });
  it("several guesses are joined with commas and 'or'", () => {
    expect(only(newPerson(), { kind: "group", written: "f", options: ["FIG", "Financial Sponsors", "ECM"], firmName: null }).prompt).toBe('Did "f" mean FIG, Financial Sponsors or ECM?');
  });
});

describe("date questions", () => {
  it("a worked-out date offers that day or No date, defaulting to the day", () => {
    expect(only(task(), { kind: "date", phrase: "after Thanksgiving", resolved: { date: "2026-11-30", rule: "after_thanksgiving", ask: true } } as Reason)).toEqual({
      id: "s1|date|", kind: "date", suggestionId: "s1", prompt: `${formatLong("2026-11-30")}?`, quote: "after Thanksgiving",
      options: opts([formatLong("2026-11-30"), "2026-11-30"], ["No date", "none"]), defaultValue: "2026-11-30", blocksSaving: false,
    });
  });
  it("no date: 1 week, 2 weeks or No date, defaulting to No date", () => {
    expect(only(task(), { kind: "date", phrase: "soon", resolved: { date: null, rule: "vague", ask: true } } as Reason)).toEqual({
      id: "s1|date|", kind: "date", suggestionId: "s1", prompt: "When should you follow up?", quote: "soon",
      options: opts(["In 1 week", "2026-10-28"], ["In 2 weeks", "2026-11-04"], ["No date", "none"]), defaultValue: "none", blocksSaving: false,
    });
  });
  it("a chat task asks when it should happen; other suggestions ask about following up", () => {
    const vague = { kind: "date", phrase: "soon", resolved: { date: null, rule: "vague", ask: true } } as Reason;
    expect(only(task("chat"), vague).prompt).toBe("When should this happen?");
    expect(only(task("follow_up"), vague).prompt).toBe("When should you follow up?");
    expect(only(update(), vague).prompt).toBe("When should you follow up?");
  });
  it("impossible and past dates say what's wrong", () => {
    expect(only(task(), { kind: "date", phrase: "Nov 31", resolved: { date: null, rule: "impossible_date", ask: true } } as Reason).prompt).toBe("That date doesn't exist. When did you mean?");
    expect(only(task(), { kind: "date", phrase: "Oct 10", resolved: { date: null, rule: "past_date", ask: true } } as Reason).prompt).toBe("That date has passed. When should it be?");
  });
});

describe("overwrite questions", () => {
  it("a firm set by you shows the firm's name", () => {
    expect(only(update(), { kind: "overwrite", field: "firmId", personId: "ben", proposed: "Goldman Sachs" })).toEqual({
      id: "s1|overwrite|firmId", kind: "overwrite_yours", suggestionId: "s1", prompt: `Your record says ${firm("cvp").name} (set by you). Change to Goldman Sachs?`, quote: "Goldman Sachs",
      options: opts(["Keep", "keep"], ["Change to Goldman Sachs", "change"]), defaultValue: "keep", blocksSaving: false,
    });
  });
  it("a group set by you shows the group", () => {
    expect(only(update(), { kind: "overwrite", field: "group", personId: "ben", proposed: "TMT" }).prompt).toBe("Your record says M&A (set by you). Change to TMT?");
  });
  it("a user-added firm is found by name too", () => {
    const c = { ...ctx, people: [person("ben", "Ben Kim", { firmId: "u-ridge" })] };
    expect(only(update(), { kind: "overwrite", field: "firmId", personId: "ben", proposed: "Lazard" }, c).prompt).toBe("Your record says Ridgeline Capital (set by you). Change to Lazard?");
  });
  it("other fields, or nothing on record, name the field instead", () => {
    expect(only(update(), { kind: "overwrite", field: "title", personId: "ben", proposed: "VP" }).prompt).toBe("You set this person's title yourself. Change it to VP?");
    expect(only(update(), { kind: "overwrite", field: "group", personId: "nobody", proposed: "TMT" }).prompt).toBe("You set this person's group yourself. Change it to TMT?");
    const c = { ...ctx, people: [person("ben", "Ben Kim")] };
    expect(only(update(), { kind: "overwrite", field: "firmId", personId: "ben", proposed: "Lazard" }, c).prompt).toBe("You set this person's firmId yourself. Change it to Lazard?");
  });
});

describe("second-opinion questions", () => {
  it("firm: code's answer or Something else, defaulting to code's answer", () => {
    expect(only(newPerson(), { kind: "second_opinion", aspect: "firm", written: "Evr", firmId: "evr", firmName: "Evercore", reason: "r" })).toEqual({
      id: "s1|firm|", kind: "which_firm", suggestionId: "s1", prompt: 'Double-check: did "Evr" mean Evercore?', quote: "Evr",
      options: opts(["Evercore", "evr"], ["Something else", "other"]), defaultValue: "evr", blocksSaving: true,
    });
  });
  it("person: Yes or someone new", () => {
    expect(only(task(), { kind: "second_opinion", aspect: "person", path: "person", written: "Ben", personId: "ben", personName: "Ben Kim", reason: "r" })).toEqual({
      id: "s1|person|person", kind: "same_person", suggestionId: "s1", prompt: 'Double-check: is "Ben" Ben Kim?', quote: "Ben",
      options: opts(["Yes", "ben"], ["No, someone new", "new"]), defaultValue: "ben", blocksSaving: true,
    });
  });
  it("intro: keep, switch or drop", () => {
    expect(only(intro(), { kind: "second_opinion", aspect: "intro", fromName: "Ben Kim", toName: "Sarah Chen", reason: "r" })).toEqual({
      id: "s1|intro|", kind: "other", suggestionId: "s1", prompt: "Double-check: did Ben Kim introduce you to Sarah Chen?", quote: null,
      options: opts(["Yes", "keep"], ["No, the other way round", "switch"], ["Don't save it", "drop"]), defaultValue: "keep", blocksSaving: false,
    });
  });
});

describe("loop questions", () => {
  it("a direct loop uses the note's own words in the options", () => {
    expect(only(intro(), { kind: "loop", fromId: "ben", toId: "sarah", direct: true })).toEqual({
      id: "s1|loop|", kind: "other", suggestionId: "s1", prompt: "Sarah Chen already introduced you to Ben Kim. Which is right?", quote: null,
      options: opts(["Sarah introduced Ben", "keep"], ["Ben introduced Sarah", "switch"]), defaultValue: "keep", blocksSaving: false,
    });
  });
  it("a new name in the intro is used as written; a quote-less ref falls back to the full name", () => {
    const s = { ...intro(), from: { newName: { value: "Benny", quote: "Benny" } }, to: { existingId: "sarah", quote: "" } } as Suggestion;
    expect(only(s, { kind: "loop", fromId: "ben", toId: "sarah", direct: true }).options).toEqual(opts(["Sarah Chen introduced Benny", "keep"], ["Benny introduced Sarah Chen", "switch"]));
  });
  it("a loop on something other than an intro uses full names", () => {
    expect(only(task(), { kind: "loop", fromId: "ben", toId: "sarah", direct: true }).options).toEqual(opts(["Sarah Chen introduced Ben Kim", "keep"], ["Ben Kim introduced Sarah Chen", "switch"]));
  });
  it("a longer chain asks whether to save it anyway", () => {
    expect(only(intro(), { kind: "loop", fromId: "ben", toId: "sarah", direct: false })).toEqual({
      id: "s1|loop|", kind: "other", suggestionId: "s1", prompt: "Ben Kim is already in Sarah Chen's introduction chain. Save this anyway?", quote: null,
      options: opts(["Don't save it", "keep"], ["Save it", "switch"]), defaultValue: "keep", blocksSaving: false,
    });
  });
});

describe("one question per person per note", () => {
  const same = { kind: "person", path: "person", written: "Benjamin", match: { kind: "ask_same", personId: "ben", reason: "nickname" } } as Reason;
  it("the same name asked twice becomes one question, case ignored", () => {
    const checked: Checked[] = [
      { suggestion: task("follow_up", "a"), reasons: [same] },
      { suggestion: task("chat", "b"), reasons: [{ ...same, written: "BENJAMIN" } as Reason] },
    ];
    expect(buildQuestions(checked, ctx).questions.map((q) => q.id)).toEqual(["a|person|person"]);
  });
  it("different names, or other question kinds, are each kept", () => {
    const date = { kind: "date", phrase: "soon", resolved: { date: null, rule: "vague", ask: true } } as Reason;
    const checked: Checked[] = [
      { suggestion: task("follow_up", "a"), reasons: [same, date] },
      { suggestion: task("chat", "b"), reasons: [{ ...same, written: "Benny" } as Reason] },
    ];
    expect(buildQuestions(checked, ctx).questions.map((q) => q.id)).toEqual(["a|person|person", "a|date|", "b|person|person"]);
  });
  it("over 3 questions, the least sure suggestion is set aside whole", () => {
    const date = { kind: "date", phrase: "soon", resolved: { date: null, rule: "vague", ask: true } } as Reason;
    const sure = { ...task("follow_up", "a"), confidence: 0.6 };
    const unsure = { ...task("chat", "b"), confidence: 0.4 };
    const { suggestions, questions } = buildQuestions([{ suggestion: sure, reasons: [same, date] }, { suggestion: unsure, reasons: [{ ...same, written: "Benny" } as Reason, date] }], ctx);
    expect(questions.map((q) => q.id)).toEqual(["a|person|person", "a|date|"]);
    expect(suggestions.map((s) => s.state)).toEqual(["needs_answer", "suggested_not_added"]);
  });
  it("only suggestions that need an answer get questions", () => {
    const ready = { ...task("follow_up", "a"), state: "ready" as const };
    expect(buildQuestions([{ suggestion: ready, reasons: [same] }], ctx).questions).toEqual([]);
  });
});

describe("answers", () => {
  const apply = (r: Parameters<typeof applyAnswers>[0], answers: Record<string, string>) => {
    const out = applyAnswers(r, answers);
    if (out.kind !== "review") throw new Error(JSON.stringify(out));
    return out;
  };
  const result = (s: Suggestion, r: Reason) => ({ kind: "review" as const, secondOpinion: "done" as const, ...buildQuestions([{ suggestion: s, reasons: [r] }], ctx) });
  it("a group answer saves the group with the note's words; Leave blank saves none", () => {
    const r = result(newPerson(), { kind: "group", written: "industrails", options: ["Industrials"], firmName: null });
    const picked = apply(r, { "s1|group|": "Industrials" });
    expect(picked.suggestions[0]).toMatchObject({ group: { value: "Industrials", quote: "industrails" }, state: "ready" });
    expect(apply(r, { "s1|group|": "blank" }).suggestions[0]).not.toHaveProperty("group");
  });
  it("an untouched date question saves no date", () => {
    const r = result(task(), { kind: "date", phrase: "soon", resolved: { date: null, rule: "vague", ask: true } } as Reason);
    expect(apply(r, {}).suggestions[0]).toMatchObject({ due: null, state: "ready" });
    expect(apply(r, { "s1|date|": "2026-10-28" }).suggestions[0]).toMatchObject({ due: "2026-10-28" });
  });
  it("intro answers keep, switch or drop the intro", () => {
    const r = result(intro(), { kind: "second_opinion", aspect: "intro", fromName: "Ben Kim", toName: "Sarah Chen", reason: "r" });
    expect(apply(r, {}).suggestions[0]).toMatchObject({ from: { existingId: "ben" }, to: { existingId: "sarah" }, state: "ready" });
    expect(apply(r, { "s1|intro|": "switch" }).suggestions[0]).toMatchObject({ from: { existingId: "sarah" }, to: { existingId: "ben" }, state: "ready" });
    expect(apply(r, { "s1|intro|": "drop" }).suggestions[0].state).not.toBe("ready");
  });
  it("a blocking question left untouched keeps waiting", () => {
    const r = result(task(), { kind: "person", path: "person", written: "Ben", match: { kind: "ask_which", personIds: ["ben", "ben2"] } });
    const after = apply(r, {});
    expect(after.questions.map((q) => q.id)).toEqual(["s1|person|person"]);
    expect(after.suggestions[0].state).toBe("needs_answer");
  });
});
