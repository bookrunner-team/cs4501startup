import { strFromU8, unzipSync } from "fflate";
import type { FinishImport, ImportPreview, ParseWorkbook } from "../contracts";
import { addDays } from "../dates";
import { resolveFirm } from "../firms/resolve";
import { readCsv } from "./csv";

function cellText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function correctedFirmName(text: string): string {
  const spelling = text.toLowerCase();
  if (spelling !== "cannacord" && spelling !== "evercor") return text;
  const match = resolveFirm(spelling === "evercor" ? "Evercore" : text);
  return match.kind === "match" ? match.firm.name : text;
}

function lastTouchDate(value: unknown, uses1904Dates: boolean): string | null {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return null;

  const day = Math.floor(value);
  // Excel's 1900 system counts a fictitious February 29 as serial 60.
  if (uses1904Dates) return day >= 0 && day <= 2_957_003 ? addDays("1904-01-01", day) : null;
  if (day < 1 || day === 60 || day > 2_958_465) return null;
  return addDays("1899-12-31", day < 60 ? day : day - 1);
}

function readFirmMerges(file: ArrayBuffer, firmColumn: number, workbook: string) {
  // readSheet returns cell values only. Look up the same sheet's merge metadata in the workbook archive.
  const relationshipsPath = "xl/_rels/workbook.xml.rels";
  const archive = new Uint8Array(file);
  const manifest = unzipSync(archive, {
    filter: ({ name }) => name === relationshipsPath,
  });
  const relationships = strFromU8(manifest[relationshipsPath]);
  const sheetTag = workbook.match(/<(?:[\w.-]+:)?sheet\b[^>]*>/)?.[0];
  const sheetId = sheetTag?.match(/\s[\w.-]+:id\s*=\s*(["'])(.*?)\1/)?.[2];
  if (!sheetId) return [];

  for (const [relationship] of relationships.matchAll(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g)) {
    const id = relationship.match(/\sId\s*=\s*(["'])(.*?)\1/)?.[2];
    if (id !== sheetId) continue;
    const target = relationship.match(/\sTarget\s*=\s*(["'])(.*?)\1/)?.[2];
    if (!target) return [];
    const path = new URL(target, "https://workbook.invalid/xl/workbook.xml").pathname.slice(1);
    const sheet = unzipSync(archive, { filter: ({ name }) => name === path })[path];
    if (!sheet) return [];

    const ranges = [];
    for (const [, , column, first, last] of strFromU8(sheet).matchAll(
      /<(?:[\w.-]+:)?mergeCell\b[^>]*\sref\s*=\s*(["'])([A-Z]+)(\d+):\2(\d+)\1/g,
    )) {
      const columnIndex = [...column].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      if (columnIndex === firmColumn && Number(first) >= 2 && Number(last) > Number(first)) {
        ranges.push({ first: Number(first), last: Number(last) });
      }
    }
    return ranges;
  }
  return [];
}

export const parseWorkbook: ParseWorkbook = async (file) => {
  const { readSheet } = await import("read-excel-file/universal");
  return previewSheet(await readSheet(file, 1), file);
};

export function parseCsv(text: string): ImportPreview {
  return previewSheet(readCsv(text));
}

function previewSheet([header = [], ...data]: unknown[][], file?: ArrayBuffer): ImportPreview {
  const headers = header.map(cellText);
  const normalizedHeaders = headers.map((label) => label.toLowerCase());
  const nameColumn = normalizedHeaders.indexOf("name");
  const firmColumn = normalizedHeaders.indexOf("firm");
  const groupColumn = normalizedHeaders.indexOf("group");
  const cityColumn = normalizedHeaders.indexOf("city");
  const titleColumn = normalizedHeaders.indexOf("title");
  const contactNameColumn = nameColumn === -1 ? normalizedHeaders.indexOf("contact name") : nameColumn;
  const companyColumn = firmColumn === -1 ? normalizedHeaders.indexOf("co.") : firmColumn;
  const teamColumn = groupColumn === -1 ? normalizedHeaders.indexOf("team") : groupColumn;
  const positionColumn = titleColumn === -1 ? normalizedHeaders.indexOf("position") : titleColumn;
  const introducerColumn = normalizedHeaders.indexOf("introducer");
  const lastTouchColumn = normalizedHeaders.indexOf("last touch");

  if (contactNameColumn === -1) {
    throw new Error('The first row needs a "Name" or "Contact Name" column.');
  }

  const workbookPath = "xl/workbook.xml";
  const workbook = file && (companyColumn !== -1 || lastTouchColumn !== -1)
    ? strFromU8(unzipSync(new Uint8Array(file), { filter: ({ name }) => name === workbookPath })[workbookPath])
    : "";
  const uses1904Dates = /<(?:[\w.-]+:)?workbookPr\b[^>]*\sdate1904\s*=\s*(["'])(?:1|true)\1/.test(workbook);
  const preview: ImportPreview = { columns: [], rows: [], questions: [], skipped: [] };
  const mappedColumns = new Map<number, ImportPreview["columns"][number]["mapsTo"]>([
    [contactNameColumn, "name"],
    [companyColumn, "firmText"],
    [teamColumn, "group"],
    [cityColumn, "city"],
    [positionColumn, "title"],
    [introducerColumn, "introducedByName"],
    [lastTouchColumn, "lastTouch"],
  ]);
  const inferredHeaders = new Set(["contact name", "co.", "team"]);

  headers.forEach((label, index) => {
    if (label) {
      preview.columns.push({
        sheetColumn: label,
        mapsTo: mappedColumns.get(index) ?? "ignore",
        sure: !mappedColumns.has(index) || !inferredHeaders.has(normalizedHeaders[index]),
      });
    }
  });

  const seen = new Set<string>();
  const contactsByFirstName = new Map<string, ImportPreview["rows"]>();
  const contactsByFirmAndSurname = new Map<string, { name: string; firstName: string; sourceRow: number }[]>();
  data.forEach((cells, index) => {
    const sourceRow = index + 2;
    const name = cellText(cells[contactNameColumn]);
    if (!name) {
      const blank = cells.every((cell) => cell == null || cell === "");
      preview.skipped.push({ row: sourceRow, reason: blank ? "Blank row" : "Missing name" });
      return;
    }

    const originalFirm = cellText(cells[companyColumn]);
    const firmText = correctedFirmName(originalFirm) || null;
    const key = JSON.stringify([name.toLowerCase(), firmText?.toLowerCase() ?? null]);
    if (seen.has(key)) {
      preview.skipped.push({ row: sourceRow, reason: "Duplicate name and firm" });
      return;
    }
    seen.add(key);

    if (firmText && originalFirm !== firmText) {
      preview.questions.push({
        id: `import-firm-correction-${sourceRow}`,
        kind: "which_firm",
        suggestionId: null,
        prompt: `${name}’s firm spelling was corrected: ${originalFirm} → ${firmText}.`,
        quote: originalFirm,
        options: [],
        defaultValue: null,
        blocksSaving: false,
      });
    }

    const [firstName, ...surname] = name.toLowerCase().split(/\s+/);
    if (firmText && surname.length > 0) {
      const groupKey = JSON.stringify([firmText.toLowerCase(), surname.join(" ")]);
      const contacts = contactsByFirmAndSurname.get(groupKey) ?? [];

      for (const contact of contacts) {
        const shorter = Math.min(firstName.length, contact.firstName.length);
        const isPrefix = firstName.startsWith(contact.firstName) || contact.firstName.startsWith(firstName);
        if (shorter >= 3 && firstName !== contact.firstName && isPrefix) {
          preview.questions.push({
            id: `import-same-person-${contact.sourceRow}-${sourceRow}`,
            kind: "same_person",
            suggestionId: null,
            prompt: `Are ${contact.name} and ${name} at ${firmText} the same person?`,
            quote: name,
            options: [
              { label: "Yes, same person", value: "yes" },
              { label: "No, different people", value: "no" },
            ],
            defaultValue: null,
            blocksSaving: true,
          });
        }
      }

      contacts.push({ name, firstName, sourceRow });
      contactsByFirmAndSurname.set(groupKey, contacts);
    }

    const lastTouchCell = cells[lastTouchColumn];
    const lastTouch = lastTouchDate(lastTouchCell, uses1904Dates);
    const unresolvedDateText = lastTouch ? "" : cellText(lastTouchCell);
    if (unresolvedDateText) {
      preview.questions.push({
        id: `import-last-touch-${sourceRow}`,
        kind: "date",
        suggestionId: null,
        prompt: `${name}’s last touch “${unresolvedDateText}” is unresolved. The date will be left blank.`,
        quote: unresolvedDateText,
        options: [],
        defaultValue: null,
        blocksSaving: false,
      });
    }

    const row = {
      name,
      firmText,
      title: cellText(cells[positionColumn]) || null,
      group: cellText(cells[teamColumn]) || null,
      city: cellText(cells[cityColumn]) || null,
      introducedByName: cellText(cells[introducerColumn]) || null,
      lastTouch,
      notes: null,
      sourceRow,
    };
    preview.rows.push(row);
    const firstNameMatches = contactsByFirstName.get(firstName) ?? [];
    firstNameMatches.push(row);
    contactsByFirstName.set(firstName, firstNameMatches);
  });

  for (const row of preview.rows) {
    if (!row.introducedByName) continue;
    const matches = contactsByFirstName.get(row.introducedByName.toLowerCase());
    if (matches?.length === 1 && matches[0] !== row && /\s/.test(matches[0].name)) {
      row.introducedByName = matches[0].name;
    } else if (!/\s/.test(row.introducedByName)) {
      preview.questions.push({
        id: `import-introducer-${row.sourceRow}`,
        kind: "which_person",
        suggestionId: null,
        prompt: `${row.name}’s introducer “${row.introducedByName}” is unresolved. No introduction will be linked.`,
        quote: row.introducedByName,
        options: [],
        defaultValue: null,
        blocksSaving: false,
      });
    }
  }

  if (file && companyColumn !== -1) {
    for (const { first, last } of readFirmMerges(file, companyColumn, workbook)) {
      const anchor = cellText(data[first - 2]?.[companyColumn]);
      if (!anchor) continue;
      const match = resolveFirm(correctedFirmName(anchor));
      const firm = match.kind === "match" ? match.firm.name : anchor;
      const filledRows = [];
      for (const row of preview.rows) {
        if (row.sourceRow === first) {
          row.firmText = firm;
        } else if (row.sourceRow > first && row.sourceRow <= last && row.firmText === null) {
          row.firmText = firm;
          filledRows.push(row.sourceRow);
        }
      }
      if (filledRows.length === 0) continue;
      preview.questions.push({
        id: `import-merged-firm-${filledRows.join("-")}`,
        kind: "other",
        suggestionId: null,
        prompt: `Use ${firm} for the blank firm cells in merged rows ${first}–${last}?`,
        quote: anchor,
        options: [
          { label: "Confirm fill", value: "yes" },
          { label: "Leave firms blank", value: "no" },
        ],
        defaultValue: null,
        blocksSaving: true,
      });
    }
  }

  for (const { name, title, firmText, sourceRow } of preview.rows) {
    if (firmText || !title) continue;
    // The shared bank directory excludes private equity firms such as Carlyle.
    if (resolveFirm(title).kind !== "match" && !/^(the )?carlyle( group)?$/i.test(title)) continue;
    preview.questions.push({
      id: `import-move-firm-${sourceRow}`,
      kind: "which_firm",
      suggestionId: null,
      prompt: `For ${name}, move “${title}” from Position to Firm?`,
      quote: title,
      options: [
        { label: "Move to Firm", value: "yes" },
        { label: "Keep in Position", value: "no" },
      ],
      defaultValue: null,
      blocksSaving: true,
    });
  }

  return preview;
}

export const finishImport: FinishImport = (preview, answers) => {
  const duplicateRows = new Set<number>();
  const declinedFirmRows = new Set<number>();
  const moveFirmRows = new Set<number>();

  for (const question of preview.questions) {
    const answer = answers[question.id];
    if (question.blocksSaving && !question.options.some(({ value }) => value === answer)) {
      throw new Error(`Answer this question before importing: ${question.prompt}`);
    }

    if (question.kind === "same_person" && answer === "yes") {
      const match = /^import-same-person-\d+-(\d+)$/.exec(question.id);
      if (match) duplicateRows.add(Number(match[1]));
    }
    const fill = /^import-merged-firm-(\d+(?:-\d+)*)$/.exec(question.id);
    if (fill && answer === "no") {
      for (const row of fill[1].split("-")) declinedFirmRows.add(Number(row));
    }
    const move = /^import-move-firm-(\d+)$/.exec(question.id);
    if (move && answer === "yes") moveFirmRows.add(Number(move[1]));
  }

  return preview.rows
    .filter(({ sourceRow }) => !duplicateRows.has(sourceRow))
    .map((row) => {
      // Keep unresolved first names in the preview only so the save step cannot guess a link.
      const unresolvedIntroducer = row.introducedByName && !/\s/.test(row.introducedByName);
      const declinedFirm = declinedFirmRows.has(row.sourceRow);
      const moveFirm = moveFirmRows.has(row.sourceRow);
      if (!unresolvedIntroducer && !declinedFirm && !moveFirm) return row;
      return {
        ...row,
        introducedByName: unresolvedIntroducer ? null : row.introducedByName,
        firmText: moveFirm ? row.title : declinedFirm ? null : row.firmText,
        title: moveFirm ? null : row.title,
      };
    });
};
