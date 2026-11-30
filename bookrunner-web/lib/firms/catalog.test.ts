import { describe, expect, it } from "vitest";
import type { Firm } from "../contracts";
import { checkSuggestions } from "../ai/check";
import { BUILT_IN_FIRMS, resolveFirmText } from "./catalog";

const ridgeline: Firm = { id: "u-ridgeline", name: "Ridgeline Capital", kind: "private_equity", aliases: ["Ridgeline"], groups: [], ownerId: "user-a" };
const ids = (r: ReturnType<typeof resolveFirmText>) => (r.kind === "ambiguous" ? r.options.map((f) => f.id) : r.kind === "typo" ? r.guesses.map((f) => f.id) : []);

describe("firm shorthand (E16–E21)", () => {
  it("firms › GS M&A asks Goldman or Guggenheim", () => {
    const r = resolveFirmText("GS", "M&A");
    expect(r.kind).toBe("ambiguous");
    expect(ids(r)).toEqual(["gs", "gugg"]);
  });

  it("firms › GS natural resources resolves to Goldman", () => {
    expect(resolveFirmText("GS", "natural resources")).toMatchObject({ kind: "match", firm: { id: "gs" } });
    expect(resolveFirmText("GS", "NR")).toMatchObject({ kind: "match", firm: { id: "gs" } });
  });

  it("firms › resolves each shorthand in the alias list", () => {
    const expected: Record<string, string> = {
      Evr: "Evercore", HL: "Houlihan Lokey", Gugg: "Guggenheim Securities", Jeff: "Jefferies", MS: "Morgan Stanley",
      CGF: "Canaccord Genuity", PJT: "PJT Partners", PWP: "Perella Weinberg Partners", Laz: "Lazard", BX: "Blackstone",
    };
    for (const [short, name] of Object.entries(expected)) {
      const r = resolveFirmText(short, null);
      expect(r.kind === "match" && r.firm.name, short).toBe(name);
    }
  });

  it("firms › Carlyle is private equity", () => {
    const r = resolveFirmText("Carlyle", null);
    expect(r).toMatchObject({ kind: "match", firm: { name: "The Carlyle Group", kind: "private_equity" } });
  });

  it("firms › unknown firm asks to add it", () => {
    expect(resolveFirmText("Ridgeline Capital", null)).toEqual({ kind: "unknown", text: "Ridgeline Capital" });
    const [s] = checkSuggestions(
      [{ kind: "new_person", name: { value: "Owen Hart", quote: "Owen Hart" }, firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" } }],
      { noteText: "coffee w/ Owen Hart, Ridgeline Capital (PE)", writtenOn: "2026-10-21", people: [], userFirms: [] },
    );
    expect(s).toMatchObject({ state: "needs_answer", firmId: null }); // never invents a bank
  });

  it("firms › typo in shorthand asks instead of guessing", () => {
    const r = resolveFirmText("JPN", "TNT");
    expect(r.kind).toBe("typo");
    expect(ids(r)).toContain("jpm");
  });

  it("firms › a firm the user added resolves next time", () => {
    expect(resolveFirmText("Ridgeline", null, [ridgeline])).toMatchObject({ kind: "match", firm: { id: "u-ridgeline" } });
    const [s] = checkSuggestions(
      [{ kind: "new_person", name: { value: "Owen Hart", quote: "Owen Hart" }, firm: { value: "Ridgeline", quote: "Ridgeline" } }],
      { noteText: "coffee w/ Owen Hart at Ridgeline", writtenOn: "2026-10-21", people: [], userFirms: [ridgeline] },
    );
    expect(s).toMatchObject({ state: "ready", firmId: "u-ridgeline" });
  });
});

describe("resolveFirmText", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(resolveFirmText("  j.p.  morgan ", null)).toMatchObject({ kind: "match", firm: { id: "jpm" } });
    expect(resolveFirmText("goldman sachs", null)).toMatchObject({ kind: "match", firm: { id: "gs" } });
  });

  it("an ambiguous group that neither bank has stays a question", () => {
    expect(resolveFirmText("GS", "space lasers").kind).toBe("ambiguous");
  });

  it("does not call a short unrelated word a typo", () => {
    expect(resolveFirmText("Acme", null).kind).toBe("unknown");
    expect(resolveFirmText("X", null).kind).toBe("unknown");
  });

  it("a user's firm with the same shorthand as a built-in one asks", () => {
    const mine: Firm = { ...ridgeline, id: "u-gsc", name: "Granite Street Capital", aliases: ["GS"] };
    expect(resolveFirmText("GS", "natural resources", [mine]).kind).toBe("ambiguous");
  });

  it("every built-in firm has a kind, no owner and unique id", () => {
    expect(new Set(BUILT_IN_FIRMS.map((f) => f.id)).size).toBe(BUILT_IN_FIRMS.length);
    for (const f of BUILT_IN_FIRMS) {
      expect(["bank", "private_equity", "other"]).toContain(f.kind);
      expect(f.ownerId).toBeNull();
    }
    expect(BUILT_IN_FIRMS.filter((f) => f.kind === "private_equity").length).toBeGreaterThanOrEqual(10);
  });
});
