import { describe, expect, it } from "vitest";
import type { AnalyzeInput } from "../contracts";
import { checkSuggestions } from "./check";
import { matchPerson, nicknameToRemember } from "./match";

type P = AnalyzeInput["people"][number];
const person = (id: string, name: string, nicknames: string[] = []): P => ({ id, name, nicknames, firmId: null, group: null, fieldSources: {}, removedAt: null });

const SEED: P[] = [
  person("sarah", "Sarah Chen"),
  person("jordan", "Jordan Lee"),
  person("priya", "Priya Shah"),
  person("ben", "Ben Kim"),
  person("marcus", "Marcus Webb"),
  person("alex", "Alex Rivera"),
  person("dana", "Dana Ortiz"),
];

describe("name matching (E10–E15)", () => {
  it("match › Sarah Kim is not merged into Sarah Chen", () => {
    expect(matchPerson("Sarah Kim", SEED)).toEqual({ kind: "new" });
    const [s] = checkSuggestions([{ kind: "new_person", name: { value: "Sarah Kim", quote: "Sarah Kim" }, firm: { value: "JPM", quote: "JPM" } }], { noteText: "coffee w/ Sarah Kim, JPM DCM", writtenOn: "2026-10-21", people: SEED, userFirms: [] });
    expect(s.state).toBe("ready");
  });

  it("match › first name only with one candidate asks same person", () => {
    expect(matchPerson("Sarah", SEED)).toEqual({ kind: "ask_same", personId: "sarah", reason: "first_name_only" });
    const [s] = checkSuggestions([{ kind: "timeline", person: { existingId: "sarah", quote: "Sarah" }, text: { value: "thinking about RX", quote: "thinking about RX" } }], { noteText: "call w/ Sarah, thinking about RX", writtenOn: "2026-10-21", people: SEED, userFirms: [] });
    expect(s.state).toBe("needs_answer");
  });

  it("match › first name with two candidates asks which person", () => {
    const people = [...SEED, person("alex-shah", "Alex Shah")];
    expect(matchPerson("Alex", people)).toEqual({ kind: "ask_which", personIds: ["alex", "alex-shah"] });
  });

  it("match › Benjamin Kim asks same person as Ben Kim", () => {
    expect(matchPerson("Benjamin Kim", SEED)).toEqual({ kind: "ask_same", personId: "ben", reason: "nickname" });
    expect(matchPerson("Benji Kim", SEED)).toMatchObject({ kind: "ask_same", personId: "ben" });
  });

  it("match › Marcus Web asks same person as Marcus Webb", () => {
    expect(matchPerson("Marcus Web", SEED)).toEqual({ kind: "ask_same", personId: "marcus", reason: "typo" });
  });

  it("match › a confirmed misspelling is remembered", () => {
    const people = SEED.map((p) => (p.id === "marcus" ? { ...p, nicknames: ["Marcus Web"] } : p));
    expect(matchPerson("Marcus Web", people)).toEqual({ kind: "exact", personId: "marcus" });
    const [s] = checkSuggestions([{ kind: "timeline", person: { existingId: "marcus", quote: "Marcus Web" }, text: { value: "replied", quote: "replied" } }], { noteText: "Marcus Web from Moelis replied", writtenOn: "2026-10-21", people, userFirms: [] });
    expect(s.state).toBe("ready");
  });
});

describe("remembering a confirmed name (E13, E15)", () => {
  it("a confirmed nickname is remembered as the first name: Benjamin", () => {
    expect(nicknameToRemember("Benjamin Kim", "Ben Kim")).toBe("Benjamin");
    const people = SEED.map((p) => (p.id === "ben" ? { ...p, nicknames: ["Benjamin"] } : p));
    expect(matchPerson("Benjamin Kim", people)).toEqual({ kind: "exact", personId: "ben" });
  });

  it("a confirmed last-name typo is remembered as written: Marcus Web", () => {
    expect(nicknameToRemember("Marcus Web", "Marcus Webb")).toBe("Marcus Web");
  });

  it("nothing to remember when the note used the name or the first name", () => {
    expect(nicknameToRemember("Ben Kim", "Ben Kim")).toBeNull();
    expect(nicknameToRemember("ben", "Ben Kim")).toBeNull();
  });

  it("a first-name nickname only counts with the right last name", () => {
    const people = SEED.map((p) => (p.id === "ben" ? { ...p, nicknames: ["Benjamin"] } : p));
    expect(matchPerson("Benjamin Lee", people)).toEqual({ kind: "new" });
  });
});

describe("matchPerson", () => {
  it("matches a full name exactly, ignoring case and spacing", () => {
    expect(matchPerson("  ben   KIM ", SEED)).toEqual({ kind: "exact", personId: "ben" });
  });

  it("asks when a stored first-name-only person gets a last name", () => {
    const people = [person("dana-first", "Dana")];
    expect(matchPerson("Dana Ortiz", people)).toEqual({ kind: "ask_same", personId: "dana-first", reason: "first_name_only" });
  });

  it("treats a nickname as a first name too", () => {
    expect(matchPerson("Alexander", SEED)).toEqual({ kind: "ask_same", personId: "alex", reason: "first_name_only" });
    expect(matchPerson("Alexander Rivera", SEED)).toEqual({ kind: "ask_same", personId: "alex", reason: "nickname" });
  });

  it("allows up to 2 typos in the last name, not 3", () => {
    expect(matchPerson("Priya Sah", SEED)).toMatchObject({ kind: "ask_same", personId: "priya", reason: "typo" });
    expect(matchPerson("Jordan Leeds", SEED)).toMatchObject({ kind: "ask_same", personId: "jordan", reason: "typo" });
    expect(matchPerson("Jordan Lambert", SEED)).toEqual({ kind: "new" });
  });

  it("never matches a removed person", () => {
    const people = SEED.map((p) => (p.id === "ben" ? { ...p, removedAt: "2026-10-30T00:00:00Z" } : p));
    expect(matchPerson("Ben Kim", people)).toEqual({ kind: "new" });
  });

  it("a stranger is new", () => {
    expect(matchPerson("Tyler Brooks", SEED)).toEqual({ kind: "new" });
    expect(matchPerson("Tyler", SEED)).toEqual({ kind: "new" });
  });
});

describe("the check uses name matching", () => {
  const ctx = (noteText: string) => ({ noteText, writtenOn: "2026-10-21", people: SEED, userFirms: [] });

  it("a new person who looks like someone already in the app needs an answer", () => {
    const [s] = checkSuggestions([{ kind: "new_person", name: { value: "Benjamin Kim", quote: "Benjamin Kim" } }], ctx("coffee with Benjamin Kim"));
    expect(s.state).toBe("needs_answer");
  });

  it("a model match the quote doesn't support needs an answer", () => {
    // The model says "Ben Kim" but quotes "Benjamin Kim".
    const [s] = checkSuggestions([{ kind: "timeline", person: { existingId: "ben", quote: "Benjamin Kim" }, text: { value: "coffee", quote: "coffee" } }], ctx("coffee with Benjamin Kim"));
    expect(s.state).toBe("needs_answer");
  });

  it("a model match to the wrong person fails the check", () => {
    // The quote clearly names Ben Kim, but the model pointed at Marcus.
    const [s] = checkSuggestions([{ kind: "timeline", person: { existingId: "marcus", quote: "Ben Kim" }, text: { value: "coffee", quote: "coffee" } }], ctx("coffee with Ben Kim"));
    expect(s.state).toBe("suggested_not_added");
  });
});
