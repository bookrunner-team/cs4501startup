// @vitest-environment node
import { readFile } from "node:fs/promises";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { finishImport, parseCsv, parseWorkbook } from "./import";

function readFixtureBytes(filename: string) {
  return readFile(new URL(`../../fixtures/excel/${filename}`, import.meta.url));
}

async function readFixture(filename: string) {
  return parseWorkbook(Uint8Array.from(await readFixtureBytes(filename)).buffer, []);
}

describe("parseWorkbook", () => {
  it("parses CSV quoting, line endings, and skipped rows through the same review flow", () => {
    const preview = parseCsv('\uFEFFContact Name,Co.,Team,Position\r\n"Rivera, Alex",,M&A,"Senior ""Research""\r\nAnalyst"\r\n,,,\r\n,Evercore,,Analyst\r\n');

    expect(preview.columns).toContainEqual({ sheetColumn: "Contact Name", mapsTo: "name", sure: false });
    expect(finishImport(preview, {})).toEqual([expect.objectContaining({
      name: "Rivera, Alex", firmText: null, group: "M&A", title: 'Senior "Research"\r\nAnalyst', sourceRow: 2,
    })]);
    expect(preview.skipped).toEqual([
      { row: 3, reason: "Blank row" },
      { row: 4, reason: "Missing name" },
    ]);
  });

  describe("X06 wrong columns", () => {
    async function readX06() {
      const preview = await readFixture("X06-wrong-columns.xlsx");
      const expected = JSON.parse((await readFixtureBytes("X06.expected.json")).toString("utf8"));
      return { preview, expected };
    }

    it("marks inferred contact, firm, and group column mappings as uncertain", async () => {
      const { preview, expected } = await readX06();
      for (const [sheetColumn, mapsTo] of Object.entries(expected.uncertainMappings)) {
        expect(preview.columns).toContainEqual({ sheetColumn, mapsTo, sure: false });
      }
    });

    it("asks whether to move the firm from Sarah Chen’s title and honors either answer", async () => {
      const { preview, expected } = await readX06();
      const firm = expected.asksToMoveFirmFromTitle;
      const move = preview.questions.find(({ quote }) => quote === firm);
      expect(move).toMatchObject({
        prompt: expect.stringMatching(/Sarah Chen.*Carlyle.*Firm/),
        blocksSaving: true,
      });
      if (!move) throw new Error("Missing firm move question");
      const sarah = (rows: typeof preview.rows) => rows.find(({ name }) => name === "Sarah Chen");
      expect(sarah(preview.rows)).toMatchObject({ title: firm, firmText: null });
      expect(sarah(finishImport(preview, { [move.id]: "yes" }))).toMatchObject({ title: null, firmText: firm });
      expect(sarah(finishImport(preview, { [move.id]: "no" }))).toMatchObject({ title: firm, firmText: null });
    });

    it("shows both spellings for corrected firms and preserves the other contact fields", async () => {
      const { preview, expected } = await readX06();
      for (const [original, corrected] of Object.entries(expected.firmCorrections)) {
        expect(preview.questions).toContainEqual(expect.objectContaining({
          quote: original,
          prompt: expect.stringContaining(`${original} → ${corrected}`),
          blocksSaving: false,
        }));
      }
      expect(preview.rows).toEqual(expect.arrayContaining([
        expect.objectContaining({
          name: "Ben Kim", firmText: expected.firmCorrections.Cannacord, group: "M&A", title: "Analyst",
        }),
        expect.objectContaining({
          name: "Jordan Lee", firmText: expected.firmCorrections.Evercor, group: "Industrials", title: "Associate",
        }),
      ]));
    });
  });

  it("imports numeric last-touch dates and keeps unresolved date text in review", async () => {
    const preview = await readFixture("X05-number-dates.xlsx");
    const expected = JSON.parse((await readFixtureBytes("X05.expected.json")).toString("utf8"));
    const datesByName = (rows: typeof preview.rows) =>
      Object.fromEntries(rows.map(({ name, lastTouch }) => [name, lastTouch]));

    expect(preview.columns).toContainEqual({
      sheetColumn: "Last touch", mapsTo: "lastTouch", sure: true,
    });
    expect(datesByName(preview.rows)).toEqual(expected.lastTouch);
    expect(preview.questions).toContainEqual(expect.objectContaining({
      kind: "date",
      quote: expected.unresolvedDateText,
      prompt: expect.stringContaining(`Dana Ortiz’s last touch “${expected.unresolvedDateText}” is unresolved`),
      blocksSaving: false,
    }));
    expect(datesByName(finishImport(preview, {}))).toEqual(expected.lastTouch);
  });

  it("resolves unique first-name introducers across the sheet and keeps unresolved text in review", async () => {
    const preview = await readFixture("X02-first-name-introducers.xlsx");
    const expected = JSON.parse(
      await readFile(new URL("../../fixtures/excel/X02.expected.json", import.meta.url), "utf8"),
    );

    expect(preview.columns).toContainEqual({
      sheetColumn: "Introducer",
      mapsTo: "introducedByName",
      sure: true,
    });
    expect(preview.rows.map(({ name, introducedByName }) => ({ name, introducedByName }))).toEqual(expected);
    const confirmed = finishImport(preview, {});
    expect(confirmed.find(({ name }) => name === "Alex Rivera")).toMatchObject({
      name: "Alex Rivera",
      introducedByName: null,
    });
    expect(confirmed.map(({ introducedByName }) => introducedByName)).toEqual(["Jordan Lee", "Sarah Chen", null, null]);
  });

  it("preserves Excel row numbers and reports why rows were skipped", async () => {
    const preview = await readFixture("X03-blank-rows.xlsx");

    expect(preview.columns).toEqual([
      { sheetColumn: "Name", mapsTo: "name", sure: true },
      { sheetColumn: "Firm", mapsTo: "firmText", sure: true },
      { sheetColumn: "Notes", mapsTo: "ignore", sure: true },
    ]);
    expect(preview.rows.map(({ name, firmText, sourceRow }) => ({ name, firmText, sourceRow }))).toEqual([
      { name: "Marcus Webb", firmText: "Moelis", sourceRow: 2 },
      { name: "Dana Ortiz", firmText: "Lazard", sourceRow: 6 },
    ]);
    expect(preview.skipped).toEqual([
      { row: 3, reason: "Blank row" },
      { row: 4, reason: "Blank row" },
      { row: 5, reason: "Blank row" },
      { row: 7, reason: "Missing name" },
    ]);
  });

  it("previews the merged firm and applies the review answer without removing contacts", async () => {
    const preview = await readFixture("X04-merged-cells.xlsx");
    const expected = JSON.parse(await readFixtureBytes("X04.expected.json").then((bytes) => bytes.toString("utf8")));

    expect(preview.rows.map(({ sourceRow }) => sourceRow)).toEqual(expected.filledRows);
    expect(preview.rows.map(({ firmText }) => firmText)).toEqual(expected.firmText);
    expect(preview.questions).toHaveLength(1);
    const [fill] = preview.questions;
    expect(fill).toMatchObject({
      prompt: expect.stringContaining("Goldman Sachs"),
      blocksSaving: expected.asksToConfirmFill,
      options: [
        { label: "Confirm fill", value: "yes" },
        { label: "Leave firms blank", value: "no" },
      ],
    });
    expect(() => finishImport(preview, {})).toThrow("Answer this question before importing");
    expect(finishImport(preview, { [fill.id]: "yes" })).toEqual(preview.rows);
    expect(finishImport(preview, { [fill.id]: "no" }).map(({ name, firmText, sourceRow }) => ({
      name, firmText, sourceRow,
    }))).toEqual([
      { name: "Sarah Chen", firmText: "Goldman Sachs", sourceRow: 2 },
      { name: "Jordan Lee", firmText: null, sourceRow: 3 },
      { name: "Priya Shah", firmText: null, sourceRow: 4 },
    ]);
  });

  it("leaves an ordinary blank firm cell below the merged range empty", async () => {
    const archive = unzipSync(await readFixtureBytes("X04-merged-cells.xlsx"));
    const sheetPath = "xl/worksheets/sheet1.xml";
    const row = '<row r="5"><c r="A5" t="inlineStr"><is><t>Alex Rivera</t></is></c></row>';
    archive[sheetPath] = strToU8(strFromU8(archive[sheetPath])
      .replace('ref="A1:C4"', 'ref="A1:C5"')
      .replace("</sheetData>", `${row}</sheetData>`));
    const preview = await parseWorkbook(Uint8Array.from(zipSync(archive)).buffer, []);
    const [fill] = preview.questions;

    expect(preview.rows.find(({ sourceRow }) => sourceRow === 5)).toMatchObject({
      name: "Alex Rivera", firmText: null,
    });
    expect(finishImport(preview, { [fill.id]: "yes" }).map(({ firmText }) => firmText)).toEqual([
      "Goldman Sachs", "Goldman Sachs", "Goldman Sachs", null,
    ]);
  });

  it("skips repeated name and firm pairs while keeping similar names", async () => {
    const preview = await readFixture("X01-duplicates.xlsx");

    expect(preview.rows.map(({ name, firmText, sourceRow }) => ({ name, firmText, sourceRow }))).toEqual([
      { name: "Ben Kim", firmText: "Centerview", sourceRow: 2 },
      { name: "Benjamin Kim", firmText: "Centerview", sourceRow: 3 },
    ]);
    expect(preview.skipped).toEqual([{ row: 4, reason: "Duplicate name and firm" }]);
    expect(preview.questions).toEqual([
      expect.objectContaining({
        kind: "same_person",
        prompt: "Are Ben Kim and Benjamin Kim at Centerview the same person?",
        defaultValue: null,
      }),
    ]);
  });

  it("requires a duplicate review answer and keeps the earlier row on yes", async () => {
    const preview = await readFixture("X01-duplicates.xlsx");
    const [question] = preview.questions;

    expect(() => finishImport(preview, {})).toThrow("Answer this question before importing");
    expect(finishImport(preview, { [question.id]: "yes" }).map(({ name }) => name)).toEqual(["Ben Kim"]);
    expect(finishImport(preview, { [question.id]: "no" }).map(({ name }) => name)).toEqual([
      "Ben Kim",
      "Benjamin Kim",
    ]);
  });

  it("[manual] keeps contacts with the same name at different firms", async () => {
    const csv = [
      "Name,Firm",
      "Alex Rivera,Evercore",
      "Alex Rivera,Moelis",
    ].join("\n");

    const preview = parseCsv(csv);
    expect(preview.skipped).toEqual([]);
    expect(preview.questions.some((questions) => questions.kind === "same_person")).toBe(false);

    const contacts = finishImport(preview, {}).map(({ name, firmText }) => ({ name, firmText }));

    expect(contacts).toEqual([
      { name: "Alex Rivera", firmText: "Evercore" },
      { name: "Alex Rivera", firmText: "Moelis" },
    ]);

  });

  it.todo("Untitled test");
});
