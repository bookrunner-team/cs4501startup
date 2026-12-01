import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { parseManualLines, personFor, tallyManual } from "./metrics.mjs";

describe("metrics", () => {
  it("metrics › counts [manual] tests by person, merging git identities", () => {
    const grep = [
      'lib/a.test.ts:10:  it("[manual] merged cells fill down", () => {',
      "lib/a.test.ts:20:  it('[manual] number dates', () => {",
      'lib/b.test.tsx:5:  test("[manual] review highlights quotes", async () => {',
      'lib/b.test.tsx:9:  it("not manual, mentions [manual] later", () => {',
      'lib/b.test.tsx:12:  // [manual] in a comment',
    ].join("\n");
    const authors: Record<string, string> = { "lib/a.test.ts:10": "katiehutchinson", "lib/a.test.ts:20": "Katie", "lib/b.test.tsx:5": "Scurran34" };
    const run = (_cmd: string, args: string[]) => {
      if (args[0] === "grep") return grep;
      const line = args[args.indexOf("-L") + 1].split(",")[0];
      return `abc 1 1 1\nauthor ${authors[`${args[args.length - 1]}:${line}`]}\n`;
    };
    const tally = tallyManual(run);
    expect(tally.total).toBe(3);
    expect(tally.byPerson).toEqual({ Katie: 2, Sean: 1 });
  });

  it("metrics › only test declarations count, not comments or other titles", () => {
    expect(parseManualLines('x.test.ts:1:  // [manual] note\nx.test.ts:2:  it("[manual] real", () => {')).toHaveLength(1);
    expect(personFor("ausdin567567")).toBe("Ausdin");
    expect(personFor("Someone New")).toBe("Someone New");
  });

  it("metrics › does not count a [manual] test name that appears inside a string", () => {
    const grep = [
      // A fixture string in a test file, like the ones in this file.
      `scripts/metrics.test.ts:8:      'lib/a.test.ts:10:  it("[manual] merged cells fill down", () => {',`,
      `scripts/metrics.test.ts:26:    expect(parseManualLines('x.test.ts:2:  it("[manual] real", () => {')).toHaveLength(1);`,
      // Real declarations still count, including it.each(...)(...) and test.skip(...).
      'lib/c.test.ts:3:  it("[manual] a real one", () => {',
      'lib/c.test.ts:7:it.each([1, 2])("[manual] each %s", (n) => {',
      "lib/c.test.ts:9:\ttest.skip(`[manual] skipped`, () => {",
    ].join("\n");
    expect(parseManualLines(grep).map((t: { line: number }) => t.line)).toEqual([3, 7, 9]);
  });
});
