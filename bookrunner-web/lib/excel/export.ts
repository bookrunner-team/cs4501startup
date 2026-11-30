import type { Db, ExportWorkbook, Firm, IntroLink, Person, Task } from "../contracts";

type FirmName = Pick<Firm, "id" | "name">;
type PersonName = Pick<Person, "id" | "name">;

export interface ExcelExportData {
  people: Person[];
  tasks: Task[];
  links: IntroLink[];
  firms: FirmName[];
  relatedPeople?: PersonName[];
}

type ExcelExportDb = Pick<Db, "listPeople" | "listTasks" | "listIntroLinks" | "listFirms" | "getChain">;

function personNames(people: Person[], relatedPeople: readonly PersonName[] = []) {
  const names = new Map(relatedPeople.map(({ id, name }) => [id, name]));
  for (const person of people) {
    for (const { personId, name } of person.introducedBy) names.set(personId, name);
  }
  for (const { id, name } of people) names.set(id, name);
  return names;
}

export async function loadExcelExportData(db: ExcelExportDb): Promise<ExcelExportData> {
  const [people, tasks, links, firms] = await Promise.all([
    db.listPeople(), db.listTasks(), db.listIntroLinks(), db.listFirms(),
  ]);
  const knownNames = personNames(people);
  const referencedIds = new Set([
    ...tasks.map(({ personId }) => personId),
    ...links.flatMap(({ fromPersonId, toPersonId }) => [fromPersonId, toPersonId]),
  ]);
  // listPeople can omit removed contacts whose history still contains introduction links.
  const relatedPeople = await Promise.all([...referencedIds].filter((id) => !knownNames.has(id)).map(async (id) => {
    const { chain } = await db.getChain(id);
    const person = chain.find(({ personId }) => personId === id);
    if (!person) throw new Error("A person referenced by the export could not be found.");
    return { id, name: person.name };
  }));
  return { people, tasks, links, firms, relatedPeople };
}

const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const dateFormat = "yyyy-mm-dd";
const timestampFormat = "yyyy-mm-dd hh:mm:ss";

function excelDate(value: string | null): Date | null {
  return value ? new Date(`${value.slice(0, 10)}T00:00:00Z`) : null;
}

function excelTimestamp(value: string | null): Date | null {
  return value ? new Date(value) : null;
}

export function createExportWorkbook(
  firms: readonly FirmName[],
  relatedPeople: readonly PersonName[] = [],
): ExportWorkbook {
  const firmNames = new Map(firms.map(({ id, name }) => [id, name]));

  return async (people, tasks, links) => {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const names = personNames(people, relatedPeople);
    const personName = (id: string) => {
      const name = names.get(id);
      if (!name) throw new Error("A person referenced by the export could not be found.");
      return name;
    };
    const firstIntroducers = new Map<string, string>();
    for (const { fromPersonId, toPersonId } of links) {
      if (!firstIntroducers.has(toPersonId)) firstIntroducers.set(toPersonId, fromPersonId);
    }

    const peopleSheet = workbook.addWorksheet("People");
    peopleSheet.columns = [
      { header: "Name", width: 24 },
      { header: "Firm", width: 30 },
      { header: "Title", width: 22 },
      { header: "Group", width: 20 },
      { header: "City", width: 20 },
      { header: "Introducer", width: 24 },
      { header: "Last touch", width: 14, style: { numFmt: dateFormat } },
      { header: "Stage", width: 20 },
      { header: "Came through", width: 24 },
      { header: "Nicknames", width: 24 },
      { header: "Created at (UTC)", width: 23, style: { numFmt: timestampFormat } },
      { header: "Updated at (UTC)", width: 23, style: { numFmt: timestampFormat } },
      { header: "Removed at (UTC)", width: 23, style: { numFmt: timestampFormat } },
    ];
    for (const person of people) {
      const firm = person.firmId === null ? null : firmNames.get(person.firmId);
      if (firm === undefined) throw new Error(`The firm for ${person.name} is missing from the export's firm list.`);
      const introducer = firstIntroducers.get(person.id);
      peopleSheet.addRow([
        person.name, firm, person.title, person.group, person.city,
        introducer ? personName(introducer) : null, excelDate(person.lastTouch), person.stage,
        person.cameThrough, person.nicknames.join(", ") || null, excelTimestamp(person.createdAt),
        excelTimestamp(person.updatedAt), excelTimestamp(person.removedAt),
      ]);
    }

    const tasksSheet = workbook.addWorksheet("Tasks");
    tasksSheet.columns = [
      { header: "Person", width: 24 },
      { header: "Task", width: 36 },
      { header: "Kind", width: 18 },
      { header: "Status", width: 12 },
      { header: "Due", width: 14, style: { numFmt: dateFormat } },
      { header: "Due phrase", width: 24 },
      { header: "Completed at (UTC)", width: 23, style: { numFmt: timestampFormat } },
      { header: "Set by", width: 14 },
    ];
    for (const task of tasks) {
      tasksSheet.addRow([
        personName(task.personId), task.label, task.kind, task.status, excelDate(task.due),
        task.duePhrase, excelTimestamp(task.doneAt), task.setBy,
      ]);
    }

    const introductionsSheet = workbook.addWorksheet("Introductions");
    introductionsSheet.columns = [
      { header: "Introducer", width: 24 },
      { header: "Person introduced", width: 24 },
      { header: "Introduced on", width: 16, style: { numFmt: dateFormat } },
    ];
    for (const link of links) {
      introductionsSheet.addRow([
        personName(link.fromPersonId), personName(link.toPersonId), excelDate(link.createdAt),
      ]);
    }

    const bytes = await workbook.xlsx.writeBuffer();
    return new Blob([new Uint8Array(bytes)], { type: mimeType });
  };
}
