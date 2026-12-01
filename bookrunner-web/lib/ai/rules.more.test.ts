// Dates, the source-word check, name matching and firm shorthand: exact results at the
// edges, pinned (mutation testing found these unchecked).
import { describe, expect, it } from "vitest";
import type { AnalyzeInput, ModelSuggestion } from "../contracts";
import { resolveDate } from "../dates";
import { resolveFirmText } from "../firms/catalog";
import { checkDetailed, checkSuggestions } from "./check";
import { editDistance, matchPerson, nicknameToRemember } from "./match";

describe("resolveDate: every rule, by name", () => {
  const cases: [string, string, { date: string | null; rule: string; ask: boolean }][] = [
    ["in 3 days", "2026-10-21", { date: "2026-10-24", rule: "relative_days", ask: false }],
    ["in 2 wks", "2026-10-21", { date: "2026-11-04", rule: "relative_weeks", ask: false }],
    ["in 2 months", "2027-01-31", { date: "2027-03-31", rule: "relative_months", ask: false }],
    ["tomorrow", "2026-10-21", { date: "2026-10-22", rule: "tomorrow", ask: false }],
    ["today", "2026-10-21", { date: "2026-10-21", rule: "today", ask: false }],
    ["tonight", "2026-10-21", { date: "2026-10-21", rule: "today", ask: false }],
    ["this week", "2026-10-21", { date: "2026-10-23", rule: "this_week_friday", ask: false }],
    ["this week", "2026-10-25", { date: "2026-10-30", rule: "this_week_friday", ask: true }], // a Sunday
    ["next week", "2026-10-21", { date: "2026-10-26", rule: "next_week_monday", ask: false }],
    ["preapp", "2026-11-20", { date: "2027-01-04", rule: "first_monday_of_month", ask: false }],
    ["pre-apps", "2026-11-20", { date: "2027-01-04", rule: "first_monday_of_month", ask: false }],
    ["in march", "2026-10-21", { date: "2027-03-01", rule: "first_monday_of_month", ask: false }],
    ["next sunday", "2026-10-21", { date: "2026-10-25", rule: "next_weekday", ask: false }],
    ["sunday", "2026-10-21", { date: "2026-10-25", rule: "weekday", ask: false }],
    ["Nov 30th", "2026-10-21", { date: "2026-11-30", rule: "explicit_date", ask: false }],
    ["Jan 15", "2026-10-21", { date: null, rule: "past_date", ask: true }],
    ["12/14", "2026-10-21", { date: "2026-12-14", rule: "explicit_date", ask: false }],
    ["10/6", "2026-10-06", { date: "2026-10-06", rule: "explicit_date", ask: false }], // the same day isn't past
    ["2/30", "2026-01-10", { date: null, rule: "impossible_date", ask: true }],
    ["13/1", "2026-01-10", { date: null, rule: "impossible_date", ask: true }],
    ["   ", "2026-10-21", { date: null, rule: "empty", ask: true }],
  ];
  for (const [phrase, writtenOn, expected] of cases) {
    it(`"${phrase}" written ${writtenOn}`, () => expect(resolveDate(phrase, writtenOn)).toEqual(expected));
  }

  it("ignores case, extra spaces and a trailing full stop on month and day names", () => {
    expect(resolveDate("IN   2   WKS", "2026-10-21")).toMatchObject({ date: "2026-11-04" });
    expect(resolveDate("reach out in jan.", "2026-11-20")).toMatchObject({ date: "2027-01-04" });
    expect(resolveDate("on Fri.", "2026-10-21")).toMatchObject({ date: "2026-10-23", rule: "weekday" });
    expect(resolveDate("mon", "2026-10-21")).toMatchObject({ date: "2026-10-26", rule: "weekday" });
  });

  it("two-letter words aren't months or days", () => {
    expect(resolveDate("ja", "2026-10-21")).toMatchObject({ date: null, rule: "unknown" });
    expect(resolveDate("mo", "2026-10-21")).toMatchObject({ date: null, rule: "unknown" });
    expect(resolveDate("whenever works", "2026-10-21")).toMatchObject({ date: null, rule: "unknown" });
  });

  it("Thanksgiving: on the day, after it has passed, and the next year", () => {
    expect(resolveDate("after Thanksgiving", "2026-11-26")).toMatchObject({ date: "2026-11-30" }); // written on Thanksgiving
    expect(resolveDate("Thanksgiving", "2026-11-26")).toMatchObject({ date: "2026-11-30" });
    expect(resolveDate("after Thanksgiving", "2026-11-28")).toMatchObject({ date: "2026-11-30" }); // the Monday is still ahead
    expect(resolveDate("after Thanksgiving", "2026-12-05")).toMatchObject({ date: "2027-11-29" }); // this year's is past
    expect(resolveDate("thanksgiving", "2026-12-01")).toMatchObject({ date: "2027-11-29" });
  });

  it("a month named on its first Monday means that day; the day after, next year", () => {
    expect(resolveDate("in jan", "2027-01-04")).toMatchObject({ date: "2027-01-04" });
    expect(resolveDate("in jan", "2027-01-05")).toMatchObject({ date: "2028-01-03" });
  });
});

type P = AnalyzeInput["people"][number];
const person = (id: string, name: string, extra: Partial<P> = {}): P => ({ id, name, nicknames: [], firmId: null, group: null, fieldSources: {}, removedAt: null, ...extra });
const PEOPLE: P[] = [person("ben", "Ben Kim", { firmId: "cvp", group: "M&A" }), person("nina", "Nina Patel", { firmId: null, group: "Natural Resources" })];
const ctx = (noteText: string, people = PEOPLE) => ({ noteText, writtenOn: "2026-10-21", people, userFirms: [] });
const ben = { existingId: "ben", quote: "Ben Kim" };

describe("the source-word check: exact results", () => {
  it("records each quote under its own field path", () => {
    const [p] = checkSuggestions([{ kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" }, title: { value: "VP", quote: "VP" }, city: { value: "NYC", quote: "Boston" } }], ctx("coffee w/ Sam Park, VP in NYC"));
    expect(p.check.quotes).toEqual({ name: true, title: true, city: false });
    const [u] = checkSuggestions([{ kind: "update_person", person: ben, set: { title: { value: "VP", quote: "VP" } } }], ctx("Ben Kim is a VP now"));
    expect(u.check.quotes).toEqual({ person: true, "set.title": true });
    const [i] = checkSuggestions([{ kind: "new_intro", from: ben, to: { newName: { value: "Sam Park", quote: "Sam Park" } }, evidence: { value: "Ben Kim intro'd me to Sam Park", quote: "Ben Kim intro'd me to Sam Park" } }], ctx("Ben Kim intro'd me to Sam Park"));
    expect(i.check.quotes).toEqual({ from: true, to: true, evidence: true });
    const [c] = checkSuggestions([{ kind: "close_task", taskId: "t", person: ben, evidence: { value: "talked to Ben Kim", quote: "talked to Ben Kim" } }], ctx("talked to Ben Kim"));
    expect(c.check.quotes).toEqual({ person: true, evidence: true });
    const [t] = checkSuggestions([{ kind: "update_task", taskId: "t", person: ben, duePhrase: { value: "next week", quote: "next week" } }], ctx("Ben Kim moved it to next week"));
    expect(t.check.quotes).toEqual({ person: true, duePhrase: true });
  });

  it("confidence comes from the checks: ready, unsure, or not added", () => {
    const conf = (m: ModelSuggestion, note: string) => checkSuggestions([m], ctx(note))[0].confidence;
    expect(conf({ kind: "timeline", person: ben, text: { value: "great chat", quote: "great chat" } }, "great chat with Ben Kim")).toBe(1);
    expect(conf({ kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" }, title: { value: "VP", quote: "VP" }, city: { value: "NYC", quote: "Boston" } }, "Sam Park, VP in NYC")).toBe(0.87);
    expect(conf({ kind: "timeline", person: { existingId: "ben", quote: "Ben" }, text: { value: "great chat", quote: "great chat" } }, "great chat with Ben")).toBe(0.6);
    expect(conf({ kind: "new_task", person: { existingId: "ben", quote: "Ben" }, taskKind: "follow_up", label: "x", duePhrase: { value: "after Thanksgiving", quote: "after Thanksgiving" } }, "ping Ben after Thanksgiving")).toBe(0.55);
    expect(conf({ kind: "timeline", person: ben, text: { value: "Denver", quote: "Denver" } }, "great chat with Ben Kim")).toBe(0.15);
  });

  it("keeps the rest of a task as the model gave it", () => {
    const [t] = checkSuggestions([{ kind: "new_task", person: ben, taskKind: "chat", label: "Call Ben Kim", duePhrase: { value: "in 2 wks", quote: "in 2 wks" } }], ctx("call Ben Kim in 2 wks"));
    expect(t).toMatchObject({ kind: "new_task", person: ben, taskKind: "chat", label: "Call Ben Kim", duePhrase: { value: "in 2 wks" }, due: "2026-11-04" });
  });

  it("a removed person can't be matched, and gets no question", () => {
    const people = PEOPLE.map((p) => (p.id === "ben" ? { ...p, removedAt: "2026-10-01T00:00:00Z" } : p));
    const [c] = checkDetailed([{ kind: "timeline", person: ben, text: { value: "great chat", quote: "great chat" } }], ctx("great chat with Ben Kim", people));
    expect(c.suggestion.state).toBe("suggested_not_added");
    expect(c.reasons).toEqual([]);
  });

  it("an update whose only field isn't in the note has nothing left to save", () => {
    const [u] = checkSuggestions([{ kind: "update_person", person: ben, set: { title: { value: "VP", quote: "VP" } } }], ctx("Ben Kim says hi"));
    expect(u.state).toBe("suggested_not_added");
  });

  it("an update uses the person's saved group to settle shared shorthand", () => {
    const nina = { existingId: "nina", quote: "Nina Patel" };
    const [u] = checkSuggestions([{ kind: "update_person", person: nina, set: { firm: { value: "GS", quote: "GS" } } }], ctx("Nina Patel is at GS now"));
    expect(u).toMatchObject({ state: "ready", firmId: "gs" });
    const [v] = checkSuggestions([{ kind: "update_person", person: ben, set: { firm: { value: "GS", quote: "GS" } } }], ctx("Ben Kim is at GS now"));
    expect(v).toMatchObject({ state: "needs_answer", firmId: null }); // M&A: both GS firms have it
  });

  it("a match to someone the quote names only by a nickname of someone else fails", () => {
    const people = [...PEOPLE, person("benj", "Benjamin Lee")];
    const [c] = checkSuggestions([{ kind: "timeline", person: { existingId: "ben", quote: "Benjamin Lee" }, text: { value: "chat", quote: "chat" } }], ctx("chat with Benjamin Lee", people));
    expect(c.state).toBe("suggested_not_added");
  });
});

describe("name matching: edges", () => {
  it("two people with the same full name: ask which", () => {
    expect(matchPerson("Sarah Chen", [person("a", "Sarah Chen"), person("b", "Sarah Chen")])).toEqual({ kind: "ask_which", personIds: ["a", "b"] });
  });

  it("blank or punctuation-only names are new; punctuation and spacing don't matter", () => {
    expect(matchPerson("  ", PEOPLE)).toEqual({ kind: "new" });
    expect(matchPerson("!!", PEOPLE)).toEqual({ kind: "new" });
    expect(matchPerson("Ben  Kim!", PEOPLE)).toEqual({ kind: "exact", personId: "ben" });
  });

  it("a remembered spelling with a space must match whole", () => {
    const people = [person("m", "Marcus Webb", { nicknames: ["Marcus Web"] })];
    expect(matchPerson("Marcus Web", people)).toEqual({ kind: "exact", personId: "m" });
    expect(matchPerson("Marcus", people)).toEqual({ kind: "ask_same", personId: "m", reason: "first_name_only" });
  });

  it("very short last names: a typo must be shorter than the name", () => {
    const people = [person("amy", "Amy Li")];
    expect(matchPerson("Amy Lu", people)).toEqual({ kind: "ask_same", personId: "amy", reason: "typo" });
    expect(matchPerson("Amy Xo", people)).toEqual({ kind: "new" });
  });

  it("one close match asks 'same person'; two ask 'which'", () => {
    const people = [person("a", "Marcus Webb"), person("b", "Marcus Webber")];
    expect(matchPerson("Marcus Webbe", people).kind).toBe("ask_which");
    expect(matchPerson("Marcus Webbx", [people[0]]).kind).toBe("ask_same");
  });

  it("what to remember, tidied", () => {
    expect(nicknameToRemember("Benji", "Ben Kim")).toBe("Benji");
    expect(nicknameToRemember("  Marcus   Web ", "Marcus Webb")).toBe("Marcus Web");
    expect(nicknameToRemember("Benjamin   Kim", "Ben Kim")).toBe("Benjamin");
  });

  it("edit distance counts every letter", () => {
    expect(editDistance("abc", "abd")).toBe(1);
    expect(editDistance("a", "b")).toBe(1);
    expect(editDistance("abc", "")).toBe(3);
    expect(editDistance("", "ab")).toBe(2);
    expect(editDistance("webb", "web")).toBe(1);
  });
});

describe("firm shorthand: edges", () => {
  it("empty text is unknown", () => {
    expect(resolveFirmText("  ", null)).toEqual({ kind: "unknown", text: "  " });
  });

  it("a single match is a match, group or not", () => {
    expect(resolveFirmText("Evr", "M&A")).toMatchObject({ kind: "match", firm: { id: "evr" } });
    expect(resolveFirmText("Evr", null)).toMatchObject({ kind: "match", firm: { id: "evr" } });
  });

  it("typo limits: 1 letter for short names, 2 for longer ones; the first letter must match", () => {
    expect(resolveFirmText("GX", null)).toMatchObject({ kind: "typo" });
    expect(resolveFirmText("Jefx", null)).toMatchObject({ kind: "typo", guesses: [expect.objectContaining({ id: "jeff" })] });
    expect(resolveFirmText("Lazrd", null)).toMatchObject({ kind: "typo", guesses: [expect.objectContaining({ id: "laz" })] });
    expect(resolveFirmText("Lzrd", null)).toMatchObject({ kind: "unknown" }); // 4 letters: only 1 allowed
    expect(resolveFirmText("Kazard", null)).toMatchObject({ kind: "unknown" }); // first letter differs
  });

  it("an unrecognised group leaves shared shorthand as a question", () => {
    expect(resolveFirmText("GS", "Basket Weaving").kind).toBe("ambiguous");
  });
});
