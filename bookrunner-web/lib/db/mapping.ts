// Database rows (snake_case) ⇄ the shapes in lib/contracts.ts (camelCase).

import type { Firm, IntroLink, Note, Person, Task } from "../contracts";

export type StoredPerson = Omit<Person, "introducedBy">;

export interface ChangeRow {
  id: string;
  owner_id: string;
  summary: string;
  before: { table: TableName; id: string; row: unknown | null }[];
  created_at?: string;
}

export type TableName = "people" | "notes" | "tasks" | "links" | "firms";
export const SQL_TABLE: Record<TableName, string> = { people: "people", notes: "notes", tasks: "tasks", links: "intro_links", firms: "firms" };

type Row = Record<string, unknown>;
const day = (v: unknown) => (v === null || v === undefined ? null : String(v).slice(0, 10));
const time = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());

export const toRow = {
  people: (p: StoredPerson): Row => ({
    id: p.id, owner_id: p.ownerId, name: p.name, first_name_only: p.firstNameOnly, nicknames: p.nicknames, title: p.title,
    firm_id: p.firmId, group_name: p.group, city: p.city, stage: p.stage, came_through: p.cameThrough, field_sources: p.fieldSources,
    last_touch: p.lastTouch, created_at: p.createdAt, updated_at: p.updatedAt, removed_at: p.removedAt, archived_at: p.archivedAt ?? null,
  }),
  notes: (n: Note): Row => ({
    id: n.id, owner_id: n.ownerId, person_id: n.personId, text: n.text, source: n.source, quick_log: n.quickLog,
    written_on: n.writtenOn, status: n.status, created_at: n.createdAt,
  }),
  tasks: (t: Task): Row => ({
    id: t.id, owner_id: t.ownerId, person_id: t.personId, kind: t.kind, label: t.label, due: t.due, due_phrase: t.duePhrase,
    status: t.status, done_at: t.doneAt, done_by_note_id: t.doneByNoteId, source_note_id: t.sourceNoteId, set_by: t.setBy,
  }),
  links: (l: IntroLink): Row => ({
    id: l.id, owner_id: l.ownerId, from_person_id: l.fromPersonId, to_person_id: l.toPersonId, source_note_id: l.sourceNoteId, created_at: l.createdAt,
  }),
  firms: (f: Firm): Row => ({ id: f.id, owner_id: f.ownerId, name: f.name, kind: f.kind, aliases: f.aliases, groups: f.groups }),
};

export const fromRow = {
  people: (r: Row): StoredPerson => ({
    id: r.id as string, ownerId: r.owner_id as string, name: r.name as string, firstNameOnly: r.first_name_only as boolean,
    nicknames: (r.nicknames as string[]) ?? [], title: (r.title as string) ?? null, firmId: (r.firm_id as string) ?? null,
    group: (r.group_name as string) ?? null, city: (r.city as string) ?? null, stage: r.stage as Person["stage"],
    cameThrough: (r.came_through as string) ?? null, fieldSources: (r.field_sources as Person["fieldSources"]) ?? {},
    lastTouch: day(r.last_touch), createdAt: time(r.created_at)!, updatedAt: time(r.updated_at)!, removedAt: time(r.removed_at), archivedAt: time(r.archived_at),
  }),
  notes: (r: Row): Note => ({
    id: r.id as string, ownerId: r.owner_id as string, personId: (r.person_id as string) ?? null, text: r.text as string,
    source: r.source as Note["source"], quickLog: (r.quick_log as Note["quickLog"]) ?? null, writtenOn: day(r.written_on)!,
    status: r.status as Note["status"], createdAt: time(r.created_at)!,
  }),
  tasks: (r: Row): Task => ({
    id: r.id as string, ownerId: r.owner_id as string, personId: r.person_id as string, kind: r.kind as Task["kind"], label: r.label as string,
    due: day(r.due), duePhrase: (r.due_phrase as string) ?? null, status: r.status as Task["status"], doneAt: time(r.done_at),
    doneByNoteId: (r.done_by_note_id as string) ?? null, sourceNoteId: (r.source_note_id as string) ?? null, setBy: r.set_by as Task["setBy"],
  }),
  links: (r: Row): IntroLink => ({
    id: r.id as string, ownerId: r.owner_id as string, fromPersonId: r.from_person_id as string, toPersonId: r.to_person_id as string,
    sourceNoteId: (r.source_note_id as string) ?? null, createdAt: time(r.created_at)!,
  }),
  firms: (r: Row): Firm => ({
    id: r.id as string, ownerId: r.owner_id as string, name: r.name as string, kind: r.kind as Firm["kind"],
    aliases: (r.aliases as string[]) ?? [], groups: (r.groups as string[]) ?? [],
  }),
};
