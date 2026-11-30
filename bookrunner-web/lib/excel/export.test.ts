// @vitest-environment node
import readXlsxFile from "read-excel-file/universal";
import { describe, expect, it } from "vitest";
import type { Firm, IntroLink, Person, Task } from "../contracts";
import { createMemoryDb } from "../fakes/memory-db";
import { createExportWorkbook, loadExcelExportData } from "./export";
import { finishImport, parseWorkbook } from "./import";

const createdAt = "2026-11-01T18:30:00Z";
const basePerson: Omit<Person, "id" | "name"> = {
  ownerId: "test-user", firstNameOnly: false, nicknames: [], title: null, firmId: null,
  group: null, city: null, stage: "to_reach", introducedBy: [], cameThrough: null,
  fieldSources: {}, lastTouch: null, createdAt, updatedAt: createdAt, removedAt: null,
};
const people: Person[] = [
  {
    ...basePerson, id: "person-a", name: "Alex Rivera", title: "Analyst", firmId: "gs",
    group: "TMT", city: "New York", lastTouch: "2026-10-21",
  },
  { ...basePerson, id: "person-b", name: "Dana Ortiz", firmId: "custom-firm" },
];
const firms: Firm[] = [
  { id: "gs", name: "Goldman Sachs", kind: "bank", aliases: ["GS"], groups: [], ownerId: null },
  { id: "custom-firm", name: "Juniper Harbor Capital", kind: "other", aliases: [], groups: [], ownerId: "test-user" },
];
const tasks: Task[] = [
  {
    id: "task-a", ownerId: "test-user", personId: "person-a", kind: "follow_up",
    label: "Follow up", due: "2026-11-10", duePhrase: null, status: "open",
    doneAt: null, doneByNoteId: null, sourceNoteId: null, setBy: "you",
  },
  {
    id: "task-b", ownerId: "test-user", personId: "person-b", kind: "add_notes",
    label: "Add notes", due: null, duePhrase: null, status: "open",
    doneAt: null, doneByNoteId: null, sourceNoteId: null, setBy: "you",
  },
];
const links: IntroLink[] = [
  { id: "link-a", ownerId: "test-user", fromPersonId: "person-b", toPersonId: "person-a", sourceNoteId: null, createdAt },
];

async function exportBytes() {
  return (await createExportWorkbook(firms)(people, tasks, links)).arrayBuffer();
}

describe("excel", () => {
  it("export then import gives the same data", async () => {
    const bytes = await exportBytes();
    const preview = await parseWorkbook(bytes, []);
    const imported = finishImport(preview, {});
    expect(imported.map(({ name, firmText, title, group, city, introducedByName, lastTouch }) => ({
      name, firmText, title, group, city, introducedByName, lastTouch,
    }))).toEqual([
      {
        name: "Alex Rivera", firmText: "Goldman Sachs", title: "Analyst", group: "TMT", city: "New York",
        introducedByName: "Dana Ortiz", lastTouch: "2026-10-21",
      },
      {
        name: "Dana Ortiz", firmText: "Juniper Harbor Capital", title: null, group: null, city: null,
        introducedByName: null, lastTouch: null,
      },
    ]);

    const sheets = await readXlsxFile(bytes);
    expect(sheets.map(({ sheet }) => sheet)).toEqual(["People", "Tasks", "Introductions"]);
    expect(sheets[1].data.slice(1).map((row) => row.slice(0, 3))).toEqual([
      ["Alex Rivera", "Follow up", "follow_up"],
      ["Dana Ortiz", "Add notes", "add_notes"],
    ]);
    expect(sheets[2].data.slice(1).map((row) => row.slice(0, 2))).toEqual([
      ["Dana Ortiz", "Alex Rivera"],
    ]);
  });

  it("export writes dates as Excel dates", async () => {
    const [peopleSheet, tasksSheet, linksSheet] = await readXlsxFile(await exportBytes());
    const lastTouch = peopleSheet.data[0].indexOf("Last touch");
    const due = tasksSheet.data[0].indexOf("Due");
    const introducedOn = linksSheet.data[0].indexOf("Introduced on");
    expect(peopleSheet.data[1][lastTouch]).toBeInstanceOf(Date);
    expect(peopleSheet.data[1][lastTouch]).toEqual(new Date("2026-10-21T00:00:00Z"));
    expect(peopleSheet.data[2][lastTouch]).toBeNull();
    expect(tasksSheet.data[1][due]).toBeInstanceOf(Date);
    expect(tasksSheet.data[1][due]).toEqual(new Date("2026-11-10T00:00:00Z"));
    expect(tasksSheet.data[2][due]).toBeNull();
    expect(linksSheet.data[1][introducedOn]).toEqual(new Date("2026-11-01T00:00:00Z"));
  });

  it("loads custom firms and keeps readable names in links to removed people", async () => {
    const db = createMemoryDb();
    const current = await db.listPeople();
    const sarah = current.find(({ name }) => name === "Sarah Chen")!;
    const dana = current.find(({ name }) => name === "Dana Ortiz")!;
    const customFirm = await db.addFirm(firms[1]);
    await db.updateField(dana.id, "firmId", customFirm.id);
    await db.removePerson(sarah.id);

    const data = await loadExcelExportData(db);
    const workbook = await createExportWorkbook(data.firms, data.relatedPeople)(data.people, data.tasks, data.links);
    const [peopleSheet, , introductionsSheet] = await readXlsxFile(await workbook.arrayBuffer());

    expect(peopleSheet.data.find(([name]) => name === "Dana Ortiz")?.[1]).toBe("Juniper Harbor Capital");
    expect(peopleSheet.data.some(([name]) => name === "Sarah Chen")).toBe(false);
    expect(introductionsSheet.data.slice(1).map((row) => row.slice(0, 2))).toContainEqual(["Jordan Lee", "Sarah Chen"]);
  });
});
