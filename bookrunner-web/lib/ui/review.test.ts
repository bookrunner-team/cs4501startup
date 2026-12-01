import { describe, expect, it } from "vitest";
import { highlightSegments, locateQuote } from "./review";

describe("review", () => {
  it("[ai] finds a quote ignoring case and spacing", () => {
    const note = "Coffee with  BEN kim\nafter Thanksgiving";
    const at = locateQuote(note, "ben Kim after thanksgiving")!;
    expect(note.slice(at.start, at.end)).toBe("BEN kim\nafter Thanksgiving");
  });

  it("[ai] prefers a whole word, so \"Al\" doesn't light up inside \"Also\"", () => {
    const note = "Also met Al from Lazard";
    const at = locateQuote(note, "Al")!;
    expect(note.slice(at.start, at.end)).toBe("Al");
    expect(at.start).toBe(9);
    // With no whole-word match, the first match is still used.
    expect(locateQuote("Alsoo", "Also")).toEqual({ start: 0, end: 4 });
  });

  it("[ai] handles letters whose lowercase is longer", () => {
    const note = "Moved to İstanbul office";
    const at = locateQuote(note, "İstanbul")!;
    expect(note.slice(at.start, at.end)).toBe("İstanbul");
  });

  it("[ai] a quote that isn't in the note is simply not highlighted", () => {
    expect(locateQuote("coffee with Ben", "Denver")).toBeNull();
    expect(highlightSegments("coffee", [])).toEqual([{ text: "coffee", ids: [] }]);
  });
});
