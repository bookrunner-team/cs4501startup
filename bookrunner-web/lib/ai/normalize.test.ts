// Code tidies what the model copied, asks about groups it can't place, and never saves a
// guess when the student taps nothing (benchmark B01-B03, B06, B10-B13, B18, B21, B22, B24).
import { describe, expect, it } from "vitest";
import type { AnalyzeInput, ModelSuggestion } from "../contracts";
import { resolveDate } from "../dates";
import { groupGuesses } from "../firms/catalog";
import { checkDetailed } from "./check";
import { canonicalCity, canonicalTitle } from "./normalize";
import { applyAnswers, buildQuestions } from "./questions";

describe("titles and cities", () => {
  it.each([
    ["2nd yr analyst", "Analyst"],
    ["healthcare analyst", "Analyst"],
    ["anaylst", "Analyst"],
    ["asociate", "Associate"],
    ["Senior Vice President", "VP"],
    ["managing director", "MD"],
    ["VP", "VP"],
  ])("title %s -> %s", (written, title) => expect(canonicalTitle(written)).toBe(title));

  it("a title with no rank in it is left as written", () => {
    expect(canonicalTitle("partner")).toBeNull();
    expect(canonicalTitle("ops")).toBeNull(); // short words aren't treated as typos
  });

  it.each([
    ["NY", "New York"],
    ["nyc", "New York"],
    ["new yrok", "New York"],
    ["SF", "San Francisco"],
    ["houston", "Houston"],
    ["Chicgo", "Chicago"],
    ["Denver", "Denver"],
    [" Raleigh ", "Raleigh"],
  ])("city %s -> %s", (written, city) => expect(canonicalCity(written)).toBe(city));
});

describe("group typos", () => {
  it("guesses close groups, never from a different first letter", () => {
    expect(groupGuesses("industrails")).toEqual(["Industrials"]);
    expect(groupGuesses("TNT")).toEqual(["TMT"]);
    expect(groupGuesses("basket weaving")).toEqual([]);
    expect(groupGuesses("ab")).toEqual([]);
  });
});

describe("dates", () => {
  it("a number of days or weeks needs no 'in'; 'ago' is not a due date; ASAP is today", () => {
    expect(resolveDate("follow up 2 wks", "2026-10-21")).toMatchObject({ date: "2026-11-04", ask: false });
    expect(resolveDate("within 10 days", "2026-10-21")).toMatchObject({ date: "2026-10-31", ask: false });
    expect(resolveDate("met 2 weeks ago", "2026-10-21")).toMatchObject({ date: null, ask: true });
    expect(resolveDate("follow up ASAP", "2026-10-30")).toMatchObject({ date: "2026-10-30", rule: "today" });
  });
});

const ctx = (noteText: string): { noteText: string; writtenOn: string; people: AnalyzeInput["people"]; userFirms: [] } => ({ noteText, writtenOn: "2026-10-21", people: [], userFirms: [] });
const q = <T,>(value: T, quote: string) => ({ value, quote });
const person = (note: string, fields: Partial<Extract<ModelSuggestion, { kind: "new_person" }>>) => {
  const c = ctx(note);
  const checked = checkDetailed([{ kind: "new_person", name: q("Leo Grant", "Leo Grant"), ...fields } as ModelSuggestion], c);
  const built = buildQuestions(checked, c);
  const tapNothing = applyAnswers({ kind: "review", ...built, secondOpinion: "done" }, Object.fromEntries(built.questions.map((x) => [x.id, x.defaultValue!])));
  return { built, saved: tapNothing.kind === "review" ? (tapNothing.suggestions[0] as unknown as Record<string, unknown>) : null };
};

describe("what gets saved when the student taps nothing", () => {
  it("tidies title, city and group, keeping the note's words as the quote", () => {
    const { built, saved } = person("Leo Grant, 2nd yr analyst at HL rx in NY", { title: q("2nd yr analyst", "2nd yr analyst"), firm: q("HL", "HL"), group: q("rx", "rx"), city: q("NY", "NY") });
    expect(built.questions).toEqual([]);
    expect(saved).toMatchObject({ title: { value: "Analyst", quote: "2nd yr analyst" }, group: { value: "Restructuring", quote: "rx" }, city: { value: "New York", quote: "NY" }, firmId: "hl" });
  });

  it("a misspelled group asks and saves no group (B18)", () => {
    const { built, saved } = person("Leo Grant, HL industrails analyst", { firm: q("HL", "HL"), group: q("industrails", "industrails") });
    expect(built.questions[0]).toMatchObject({ kind: "group", prompt: 'Did "industrails" mean Industrials?', defaultValue: "blank" });
    expect(saved!.group).toBeUndefined();
  });

  it("answering the group question saves that group", () => {
    const c = ctx("Leo Grant, HL industrails analyst");
    const built = buildQuestions(checkDetailed([{ kind: "new_person", name: q("Leo Grant", "Leo Grant"), firm: q("HL", "HL"), group: q("industrails", "industrails") }], c), c);
    const answered = applyAnswers({ kind: "review", ...built, secondOpinion: "done" }, { [built.questions[0].id]: "Industrials" });
    expect(answered.kind === "review" && answered.suggestions[0]).toMatchObject({ state: "ready", group: { value: "Industrials", quote: "industrails" } });
  });

  it("a group the firm doesn't have asks, offering its groups (B03)", () => {
    const { built, saved } = person("Leo Grant, analyst at Centerview DCM", { firm: q("Centerview", "Centerview"), group: q("DCM", "DCM") });
    expect(built.questions[0]).toMatchObject({ kind: "group", prompt: "Centerview doesn't have a DCM group. Which group?" });
    expect(built.questions[0].options.map((o) => o.value)).toContain("M&A");
    expect(saved!.group).toBeUndefined();
  });

  it("shared shorthand keeps no firm until the student picks (B01)", () => {
    const { built, saved } = person("Leo Grant at GS M&A", { firm: q("GS", "GS"), group: q("M&A", "M&A") });
    expect(built.questions[0]).toMatchObject({ kind: "which_firm", defaultValue: "unsure" });
    expect(saved).toMatchObject({ firmId: null, firm: { value: "GS" } });
  });

  it("GS with a group only one bank has is settled without a question (B02)", () => {
    expect(person("Leo Grant does GS rx", { firm: q("GS", "GS"), group: q("rx", "rx") }).saved).toMatchObject({ firmId: "gugg", group: { value: "Restructuring" } });
    expect(person("Leo Grant, GS natural resources", { firm: q("GS", "GS"), group: q("natural resources", "natural resources") }).saved).toMatchObject({ firmId: "gs" });
  });

  it("a group written with extra words uses the known part", () => {
    expect(person("Leo Grant, Lazard TMT / digital + telecom", { firm: q("Lazard", "Lazard"), group: q("TMT / digital + telecom", "TMT / digital + telecom") }).saved).toMatchObject({ group: { value: "TMT" } });
  });
});
