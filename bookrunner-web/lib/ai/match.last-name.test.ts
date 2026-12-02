// A one-word last name ("connected through Gerson") asks "same person?" instead of making
// someone new (stress L15), and growth equity is a group (stress R10).
import { describe, expect, it } from "vitest";
import { matchPerson } from "./match";
import { canonicalGroup } from "@/lib/firms/catalog";

const person = (id: string, name: string) => ({ id, name, nicknames: [], firmId: null, group: null, fieldSources: {}, removedAt: null });
const gerson = person("c-gerson", "Michael Gerson");

describe("a last name on its own", () => {
  it("asks whether it's the one person with that last name", () => {
    expect(matchPerson("Gerson", [gerson, person("c-riley", "Riley Kerr")])).toEqual({ kind: "ask_same", personId: "c-gerson", reason: "last_name_only" });
  });
  it("asks which one when two people share the last name", () => {
    expect(matchPerson("Gerson", [gerson, person("c-amy", "Amy Gerson")])).toEqual({ kind: "ask_which", personIds: ["c-gerson", "c-amy"] });
  });
  it("a first name still beats a last name", () => {
    expect(matchPerson("Riley", [gerson, person("c-riley", "Riley Kerr"), person("c-x", "Sam Riley")])).toEqual({ kind: "ask_same", personId: "c-riley", reason: "first_name_only" });
  });
  it("a word that is nobody's name is someone new", () => {
    expect(matchPerson("Hollis", [gerson])).toEqual({ kind: "new" });
  });
});

describe("growth equity", () => {
  it("is a group", () => {
    expect(canonicalGroup("growth equity")).toBe("Growth Equity");
    expect(canonicalGroup("Growth Equity")).toBe("Growth Equity");
  });
});
