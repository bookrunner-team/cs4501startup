// An in-memory Db, seeded with the 7 sample people. Sean's page and Katie's import and
// delete code use it until the Supabase Db (lib/db) is ready. It must pass the same
// contract tests as the real one (lib/db/db-contract.ts).
//
// Several users can share one store, so the "user A can't see user B" rules can be
// tested here too: createMemoryDb({ store, userId: "a" }) and { store, userId: "b" }.

import type {
  Change,
  Db,
  Firm,
  FieldSource,
  Id,
  ImportedPerson,
  IntroChain,
  IntroLink,
  ISOTime,
  Note,
  PeerTip,
  Person,
  PersonField,
  PersonRef,
  Suggestion,
  Task,
  UserId,
} from "../contracts";
import { BUILT_IN_FIRMS, resolveFirmText } from "../firms/catalog";
import { nicknameToRemember } from "../ai/match";
import { SEED_INTROS, SEED_NOTES, SEED_PEOPLE, SEED_TASKS } from "./seed";

const MAX_CHAIN_STEPS = 10;

export { BUILT_IN_FIRMS };

export const SAMPLE_PEER_TIPS: PeerTip[] = [
  { id: "sample-lazard-rx", topic: "SAMPLE · Lazard RX", text: "Most students got in through an introduction, not a cold email.", contributors: 12, sample: true },
  { id: "sample-timing", topic: "SAMPLE · Timing", text: "Bankers replied fastest to emails sent Tuesday to Thursday morning.", contributors: 9, sample: true },
];

export type Table = "people" | "notes" | "tasks" | "links" | "firms";
export type Row = StoredPerson | Note | Task | IntroLink | Firm;
export type StoredPerson = Omit<Person, "introducedBy">;

export interface ChangeRecord {
  ownerId: UserId;
  summary: string;
  // Each row as it was before the change; null means the change created it.
  before: Map<string, { table: Table; id: Id; row: Row | null }>;
}

export interface MemoryStore {
  people: Map<Id, StoredPerson>;
  notes: Map<Id, Note>;
  tasks: Map<Id, Task>;
  links: Map<Id, IntroLink>;
  firms: Map<Id, Firm>; // user-added only; built-ins come from BUILT_IN_FIRMS
  changes: Map<Id, ChangeRecord>;
  seeded: Set<UserId>;
}

export function createMemoryStore(): MemoryStore {
  return {
    people: new Map(),
    notes: new Map(),
    tasks: new Map(),
    links: new Map(),
    firms: new Map(),
    changes: new Map(),
    seeded: new Set(),
  };
}

export interface MemoryDbOptions {
  store?: MemoryStore;
  userId?: UserId;
  seed?: boolean; // default true
  now?: () => ISOTime;
  newId?: () => Id;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
function standardTaskLabels(kind: Task["kind"]): ((name: string) => string)[] {
  switch (kind) {
    case "thank_you":
      return [(name) => `Send thank-you to ${name}`, (name) => `Send ${name} a thank-you`];
    case "follow_up":
      return [(name) => `Follow up with ${name}`, (name) => `Check whether ${name} made the intro`];
    default:
      return [];
  }
}

const firstName = (name: string) => norm(name).split(" ")[0];

export function createMemoryDb(options: MemoryDbOptions = {}): Db {
  const store = options.store ?? createMemoryStore();
  const userId = options.userId ?? "demo-user";
  const now = options.now ?? (() => new Date().toISOString());
  const newId = options.newId ?? (() => crypto.randomUUID());

  // ── row helpers, all scoped to this user ──
  const tableOf = (t: Table) => store[t] as Map<Id, Row>;
  const mine = <T extends { ownerId: UserId | null }>(rows: Iterable<T>) =>
    [...rows].filter((r) => r.ownerId === userId);

  function getPerson(id: Id): StoredPerson {
    const p = store.people.get(id);
    if (!p || p.ownerId !== userId) throw new Error(`No person ${id}`);
    return p;
  }
  function getTask(id: Id): Task {
    const t = store.tasks.get(id);
    if (!t || t.ownerId !== userId) throw new Error(`No task ${id}`);
    return t;
  }
  function getNote(id: Id): Note {
    const n = store.notes.get(id);
    if (!n || n.ownerId !== userId) throw new Error(`No note ${id}`);
    return n;
  }

  // Every write goes through a change so undo can put it back.
  function begin(summary: string): ChangeRecord & { id: Id } {
    return { id: newId(), ownerId: userId, summary, before: new Map() };
  }
  function put<T extends Row>(change: ChangeRecord, table: Table, row: T): T {
    const key = `${table}:${row.id}`;
    if (!change.before.has(key)) {
      const old = tableOf(table).get(row.id);
      change.before.set(key, { table, id: row.id, row: old ? clone(old) : null });
    }
    tableOf(table).set(row.id, row);
    return row;
  }
  function drop(change: ChangeRecord, table: Table, id: Id) {
    const key = `${table}:${id}`;
    const old = tableOf(table).get(id);
    if (!change.before.has(key)) change.before.set(key, { table, id, row: old ? clone(old) : null });
    tableOf(table).delete(id);
  }
  function commit(change: ChangeRecord & { id: Id }): Change {
    store.changes.set(change.id, change);
    return { id: change.id, summary: change.summary, undoable: true };
  }

  function peopleView(): Person[] {
    const all = mine(store.people.values());
    const byId = new Map(all.map((p) => [p.id, p]));
    const links = linksSorted();
    return all
      .filter((p) => p.removedAt === null)
      .map((p) => ({
        ...clone(p),
        introducedBy: links
          .filter((l) => l.toPersonId === p.id && byId.has(l.fromPersonId))
          .map((l) => {
            const from = byId.get(l.fromPersonId)!;
            return { personId: from.id, name: from.name, removed: from.removedAt !== null };
          }),
      }));
  }
  function linksSorted(): IntroLink[] {
    return mine(store.links.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  function newPerson(change: ChangeRecord, name: string, fields: Partial<StoredPerson> = {}, source: FieldSource = "ai"): StoredPerson {
    const t = now();
    const trimmed = name.trim();
    const p: StoredPerson = {
      id: newId(),
      ownerId: userId,
      name: trimmed,
      firstNameOnly: !trimmed.includes(" "),
      nicknames: [],
      title: null,
      firmId: null,
      group: null,
      city: null,
      stage: "to_reach",
      cameThrough: null,
      fieldSources: { name: source },
      lastTouch: null,
      createdAt: t,
      updatedAt: t,
      removedAt: null,
      ...fields,
    };
    return put(change, "people", p);
  }

  function addLink(change: ChangeRecord, fromId: Id, toId: Id, sourceNoteId: Id | null): boolean {
    if (fromId === toId) return false;
    const exists = mine(store.links.values()).some((l) => l.fromPersonId === fromId && l.toPersonId === toId);
    if (exists) return false; // the same introduction twice makes one link (E40)
    put(change, "links", { id: newId(), ownerId: userId, fromPersonId: fromId, toPersonId: toId, sourceNoteId, createdAt: now() });
    return true;
  }

  function seed() {
    if (store.seeded.has(userId)) return;
    store.seeded.add(userId);
    const change = begin("seed");
    const ids = new Map<string, Id>();
    for (const s of SEED_PEOPLE) {
      const p = newPerson(change, s.name, {
        title: s.title, firmId: s.firmId, group: s.group, city: s.city, stage: s.stage, lastTouch: s.lastTouch,
        fieldSources: {},
      });
      ids.set(s.key, p.id);
    }
    for (const l of SEED_INTROS) addLink(change, ids.get(l.from)!, ids.get(l.to)!, null);
    for (const t of SEED_TASKS) {
      put(change, "tasks", {
        id: newId(), ownerId: userId, personId: ids.get(t.person)!, kind: t.kind, label: t.label, due: t.due,
        duePhrase: t.duePhrase, status: "open", doneAt: null, doneByNoteId: null, sourceNoteId: null, setBy: "ai",
      });
    }
    for (const n of SEED_NOTES) {
      put(change, "notes", {
        id: newId(), ownerId: userId, personId: ids.get(n.person)!, text: n.text, source: "typed", quickLog: null,
        writtenOn: n.writtenOn, status: "saved", createdAt: `${n.writtenOn}T12:00:00.000Z`,
      });
    }
    // Seeding is not an undoable change.
  }

  if (options.seed !== false) seed();

  // Resolve a PersonRef inside one saveReviewedNote call. New names are created once per call.
  function personFor(change: ChangeRecord, ref: PersonRef, created: Map<string, Id>, stageIfNew: Person["stage"] = "to_reach"): StoredPerson {
    if ("existingId" in ref) {
      const p = getPerson(ref.existingId);
      rememberNickname(change, p, ref.quote);
      return p;
    }
    const key = norm(ref.newName.value);
    const already = created.get(key);
    if (already) return getPerson(already);
    const p = newPerson(change, ref.newName.value, { stage: stageIfNew });
    created.set(key, p.id);
    return p;
  }

  // A matched quote that isn't how the person is known yet is how the student writes
  // them. Remember it (as a first name if only that differs), so the next note matches
  // with no question (E13, E15).
  function rememberNickname(change: ChangeRecord, p: StoredPerson, quote: string) {
    const nickname = nicknameToRemember(quote, p.name);
    if (!nickname || p.nicknames.some((n) => norm(n) === norm(nickname))) return;
    put(change, "people", { ...p, nicknames: [...p.nicknames, nickname], updatedAt: now() });
  }

  function applyPersonFields(change: ChangeRecord, p: StoredPerson, fields: Partial<Record<"title" | "group" | "city" | "stage", { value: unknown }>>, firmId?: string | null): StoredPerson {
    const next: StoredPerson = { ...getPerson(p.id), fieldSources: { ...getPerson(p.id).fieldSources } };
    for (const field of ["title", "group", "city", "stage"] as const) {
      const v = fields[field];
      if (v) {
        (next as unknown as Record<string, unknown>)[field] = v.value;
        next.fieldSources[field] = "ai";
      }
    }
    if (firmId !== undefined && firmId !== null) {
      next.firmId = firmId;
      next.fieldSources.firmId = "ai";
    }
    next.updatedAt = now();
    return put(change, "people", next);
  }

  function touch(change: ChangeRecord, personId: Id, day: string) {
    const p = getPerson(personId);
    if (!p.lastTouch || p.lastTouch < day) put(change, "people", { ...p, lastTouch: day, updatedAt: now() });
  }

  // Older reminders have literal labels. Only reformat exact standard templates
  // for names known to have belonged to the linked contact.
  function taskLabels(tasks: Task[]): Task[] {
    const formerNames = new Map<Id, Set<string>>();
    for (const change of mine(store.changes.values())) {
      for (const entry of change.before.values()) {
        if (entry.table !== "people" || !entry.row) continue;
        const { id, name } = entry.row as StoredPerson;
        if (change.summary !== `Changed ${name}'s name`) continue;
        const names = formerNames.get(id) ?? new Set<string>();
        names.add(name);
        formerNames.set(id, names);
      }
    }
    return tasks.map((task) => {
      const current = getPerson(task.personId).name;
      const templates = standardTaskLabels(task.kind);
      for (const name of [current, ...(formerNames.get(task.personId) ?? [])]) {
        for (const format of templates) {
          if (task.label.toLowerCase() === format(name).toLowerCase()) {
            return { ...task, label: format(current) };
          }
        }
      }
      return task;
    });
  }

  const db: Db = {
    async listPeople() {
      return peopleView();
    },

    async listTasks(filter) {
      const live = new Set(mine(store.people.values()).filter((p) => p.removedAt === null).map((p) => p.id));
      return clone(
        taskLabels(mine(store.tasks.values()).filter((t) => live.has(t.personId) && (!filter?.status || t.status === filter.status))),
      );
    },

    async listIntroLinks() {
      return clone(linksSorted());
    },

    async getChain(personId) {
      const all = new Map(mine(store.people.values()).map((p) => [p.id, p]));
      const start = all.get(personId);
      if (!start) throw new Error(`No person ${personId}`);
      const links = linksSorted();
      const entry = (p: StoredPerson) => ({ personId: p.id, name: p.name, removed: p.removedAt !== null });
      const chain: IntroChain["chain"] = [entry(start)];
      const seen = new Set([start.id]);
      let current = start;
      for (let step = 0; step < MAX_CHAIN_STEPS; step++) {
        const first = links.find((l) => l.toPersonId === current.id);
        if (!first || seen.has(first.fromPersonId)) break; // stop at the root or a loop
        const from = all.get(first.fromPersonId);
        if (!from) break;
        chain.unshift(entry(from));
        seen.add(from.id);
        current = from;
      }
      const branch = links
        .filter((l) => l.fromPersonId === personId)
        .map((l) => all.get(l.toPersonId))
        .filter((p): p is StoredPerson => !!p && p.removedAt === null)
        .map((p) => ({ personId: p.id, name: p.name }));
      return { chain, branch };
    },

    async getHistory(personId) {
      getPerson(personId);
      return clone({
        notes: mine(store.notes.values()).filter((n) => n.personId === personId).sort((a, b) => a.writtenOn.localeCompare(b.writtenOn)),
        tasks: taskLabels(mine(store.tasks.values()).filter((t) => t.personId === personId)),
      });
    },

    async saveDraftNote(input) {
      if (input.personId) getPerson(input.personId);
      const note: Note = {
        id: newId(), ownerId: userId, personId: input.personId, text: input.text, source: input.source,
        quickLog: input.quickLog, writtenOn: input.writtenOn, status: "draft", createdAt: now(),
      };
      store.notes.set(note.id, note); // a draft is not an undoable change
      return clone(note);
    },

    // Saves exactly the suggestions the student accepted on the review step. Which ones
    // that is (including "Suggested, not added" items the student tapped Add on) is the
    // page's decision, so state is not checked here.
    async saveReviewedNote(noteId, accepted, _answers) {
      const note = getNote(noteId);
      const change = begin(`Saved note: ${accepted.length} change${accepted.length === 1 ? "" : "s"}`);
      const created = new Map<string, Id>();
      const touched: Id[] = [];

      for (const s of accepted as Suggestion[]) {
        switch (s.kind) {
          case "new_person": {
            const p = personFor(change, { newName: s.name }, created);
            applyPersonFields(change, p, s, s.firmId);
            touched.push(p.id);
            break;
          }
          case "update_person": {
            const p = personFor(change, s.person, created);
            applyPersonFields(change, p, s.set, s.firmId);
            touched.push(p.id);
            break;
          }
          case "new_task": {
            const p = personFor(change, s.person, created);
            put(change, "tasks", {
              id: newId(), ownerId: userId, personId: p.id, kind: s.taskKind, label: s.label, due: s.due,
              duePhrase: s.duePhrase?.value ?? null, status: "open", doneAt: null, doneByNoteId: null,
              sourceNoteId: note.id, setBy: "ai",
            });
            touched.push(p.id);
            break;
          }
          case "update_task": {
            const t = getTask(s.taskId);
            put(change, "tasks", { ...t, due: s.due, duePhrase: s.duePhrase.value });
            break;
          }
          case "close_task": {
            const t = getTask(s.taskId);
            put(change, "tasks", { ...t, status: "done", doneAt: now(), doneByNoteId: note.id });
            break;
          }
          case "new_intro": {
            const from = personFor(change, s.from, created, "introduced_you");
            const to = personFor(change, s.to, created);
            // The student said the reverse of a saved link is right: it replaces it, so no loop.
            for (const l of mine(store.links.values())) if (l.fromPersonId === to.id && l.toPersonId === from.id) drop(change, "links", l.id);
            addLink(change, from.id, to.id, note.id);
            touched.push(to.id);
            break;
          }
          case "timeline": {
            touched.push(personFor(change, s.person, created).id);
            break;
          }
        }
      }

      for (const id of new Set(touched)) touch(change, id, note.writtenOn);
      put(change, "notes", { ...getNote(noteId), status: "saved", personId: note.personId ?? touched[0] ?? null });
      return commit(change);
    },

    async setPersonArchived(personId, archived) {
      const person = getPerson(personId);
      if (person.removedAt) throw new Error("Contact was removed");
      const change = begin(`${archived ? "Archived" : "Restored"} ${person.name}`);
      const timestamp = now();
      put(change, "people", { ...person, archivedAt: archived ? person.archivedAt ?? timestamp : null, updatedAt: timestamp });
      return commit(change);
    },

    async updateField(personId, field: PersonField, value) {
      const p = getPerson(personId);
      if (field === "name" && (typeof value !== "string" || !value.trim())) throw new Error("A name is needed");
      const change = begin(`Changed ${p.name}'s ${field}`);
      const next: StoredPerson = { ...p, fieldSources: { ...p.fieldSources, [field]: "you" }, updatedAt: now() };
      (next as unknown as Record<string, unknown>)[field] = field === "name" ? (value as string).trim() : value;
      if (field === "name") next.firstNameOnly = !(value as string).trim().includes(" ");
      put(change, "people", next);
      return commit(change);
    },

    async setTaskStatus(taskId, status) {
      const t = getTask(taskId);
      const [{ label }] = taskLabels([t]);
      const change = begin(status === "done" ? `Done: ${label}` : `Reopened: ${label}`);
      put(change, "tasks", status === "done"
        ? { ...t, status, doneAt: now() }
        : { ...t, status, doneAt: null, doneByNoteId: null });
      return commit(change);
    },

    async mergePeople(keepId, dropId) {
      if (keepId === dropId) throw new Error("Can't merge a person into themselves");
      const keep = getPerson(keepId);
      const gone = getPerson(dropId);
      const change = begin(`Merged ${gone.name} into ${keep.name}`);
      for (const n of mine(store.notes.values())) if (n.personId === dropId) put(change, "notes", { ...n, personId: keepId });
      for (const t of mine(store.tasks.values())) if (t.personId === dropId) put(change, "tasks", { ...t, personId: keepId });
      for (const l of mine(store.links.values())) {
        if (l.fromPersonId !== dropId && l.toPersonId !== dropId) continue;
        const from = l.fromPersonId === dropId ? keepId : l.fromPersonId;
        const to = l.toPersonId === dropId ? keepId : l.toPersonId;
        drop(change, "links", l.id);
        const dup = mine(store.links.values()).some((o) => o.fromPersonId === from && o.toPersonId === to);
        if (from !== to && !dup) put(change, "links", { ...l, fromPersonId: from, toPersonId: to });
      }
      const fromGone = nicknameToRemember(gone.name, keep.name);
      const nicknames = [...new Set([...keep.nicknames, ...(fromGone ? [fromGone] : []), ...gone.nicknames])].filter((n) => norm(n) !== norm(keep.name));
      put(change, "people", { ...getPerson(keepId), nicknames, updatedAt: now() });
      put(change, "people", { ...gone, removedAt: now() });
      return commit(change);
    },

    async removePerson(personId) {
      const p = getPerson(personId);
      const change = begin(`Removed ${p.name}`);
      put(change, "people", { ...p, removedAt: now() });
      return commit(change);
    },

    async setIntroducers(personId, introducerIds) {
      const p = getPerson(personId);
      introducerIds.forEach(getPerson);
      const change = begin(`Changed who introduced ${p.name}`);
      const wanted = new Set(introducerIds.filter((id) => id !== personId));
      for (const l of mine(store.links.values())) {
        if (l.toPersonId === personId && !wanted.has(l.fromPersonId)) drop(change, "links", l.id);
      }
      for (const id of wanted) addLink(change, id, personId, null);
      return commit(change);
    },

    async listFirms() {
      return clone([...BUILT_IN_FIRMS, ...mine(store.firms.values())]);
    },

    async addFirm(input) {
      const firm: Firm = { id: newId(), name: input.name.trim(), kind: input.kind, aliases: [...input.aliases], groups: [...input.groups], ownerId: userId };
      store.firms.set(firm.id, firm);
      return clone(firm);
    },

    async undo(changeId) {
      const change = store.changes.get(changeId);
      if (!change || change.ownerId !== userId) throw new Error(`No change ${changeId}`);
      for (const { table, id, row } of change.before.values()) {
        if (row) tableOf(table).set(id, row);
        else tableOf(table).delete(id);
      }
      store.changes.delete(changeId);
    },

    async saveImport(rows: ImportedPerson[]) {
      const change = begin("Import");
      const live = () => mine(store.people.values()).filter((p) => p.removedAt === null);
      const known = (name: string) => live().some((p) => norm(p.name) === norm(name) || p.nicknames.some((n) => norm(n) === norm(name)));
      let added = 0;
      let skipped = 0;
      const createdFor: { personId: Id; introducedByName: string | null }[] = [];

      for (const row of rows) {
        if (!row.name.trim() || known(row.name)) {
          skipped++;
          continue;
        }
        const match = row.firmText ? resolveFirmText(row.firmText, row.group) : null;
        const fieldSources: Person["fieldSources"] = { name: "import" };
        if (row.title) fieldSources.title = "import";
        if (match?.kind === "match") fieldSources.firmId = "import";
        if (row.group) fieldSources.group = "import";
        if (row.city) fieldSources.city = "import";
        const p = newPerson(change, row.name, {
          title: row.title, firmId: match?.kind === "match" ? match.firm.id : null, group: row.group,
          city: row.city, lastTouch: row.lastTouch, fieldSources,
        }, "import");
        if (row.notes) {
          put(change, "notes", {
            id: newId(), ownerId: userId, personId: p.id, text: row.notes, source: "import", quickLog: null,
            writtenOn: row.lastTouch ?? now().slice(0, 10), status: "saved", createdAt: now(),
          });
        }
        createdFor.push({ personId: p.id, introducedByName: row.introducedByName });
        added++;
      }

      // Introducers link only when exactly one person matches (full name, or first name).
      for (const { personId, introducedByName } of createdFor) {
        if (!introducedByName) continue;
        const wanted = norm(introducedByName);
        const full = live().filter((p) => norm(p.name) === wanted);
        const candidates = full.length ? full : live().filter((p) => firstName(p.name) === wanted);
        if (candidates.length === 1) addLink(change, candidates[0].id, personId, null);
      }

      change.summary = `Imported ${added} ${added === 1 ? "person" : "people"}${skipped ? `, ${skipped} already in Bookrunner` : ""}`;
      return commit(change);
    },

    async deleteMyData() {
      for (const t of ["people", "notes", "tasks", "links", "firms"] as const) {
        for (const [id, row] of tableOf(t)) if (row.ownerId === userId) tableOf(t).delete(id);
      }
      for (const [id, c] of store.changes) if (c.ownerId === userId) store.changes.delete(id);
    },

    async getPeerTips() {
      return clone(SAMPLE_PEER_TIPS);
    },
  };

  return db;
}
