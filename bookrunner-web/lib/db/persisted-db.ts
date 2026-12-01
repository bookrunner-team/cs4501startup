// The real Db: the same logic as the memory db, on rows kept in Postgres (Supabase).
//
// Each call loads the signed-in user's rows (row-level security means only their own),
// runs the memory db's logic on them, and writes back only what changed: rows added,
// changed or removed, plus the Undo record. So both Dbs behave the same, and both pass
// the same contract tests (lib/db/db-contract.ts).
//
// If a call throws, nothing is written. Two calls at the same moment that change the
// same row: the later write wins (fine at one student's scale).

import type { Db, Firm, IntroLink, ISOTime, Note, Task, UserId } from "../contracts";
import { createMemoryDb, createMemoryStore, type ChangeRecord, type MemoryStore, type StoredPerson, type Table } from "../fakes/memory-db";
import type { ChangeRow } from "./mapping";
import { SAMPLE_PEER_TIPS } from "../fakes/memory-db";
import { contributionsFrom, type ContributionRow } from "../peer/contributions";
import { tipsFromStats, type StatRow } from "../peer/tips";

export interface Snapshot {
  people: StoredPerson[];
  notes: Note[];
  tasks: Task[];
  links: IntroLink[];
  firms: Firm[];
  changes: ChangeRow[];
}

// Upserts run parents first (people → notes → tasks → links), deletes children first.
export const UPSERT_ORDER: Table[] = ["people", "notes", "tasks", "links", "firms"];
export const DELETE_ORDER: Table[] = ["links", "tasks", "notes", "people", "firms"];

export interface Diff {
  upsert: { table: Table; rows: unknown[] }[];
  remove: { table: Table; ids: string[] }[];
  addChanges: ChangeRow[];
  removeChanges: string[];
}

export interface PeerTables {
  getSharing(): Promise<boolean>;
  setSharing(on: boolean): Promise<void>;
  replaceContributions(rows: ContributionRow[]): Promise<void>;
  loadStats(): Promise<StatRow[]>;
}

export interface Tables {
  load(): Promise<Snapshot>;
  apply(diff: Diff): Promise<void>;
  peer?: PeerTables;
}

export interface PersistedDbOptions {
  seed?: boolean; // seed the sample people if this user has no rows yet (demo and tests)
  demo?: boolean; // the demo account also shows the two labelled sample tips
  now?: () => ISOTime;
  newId?: () => string;
}

const json = (v: unknown) => JSON.stringify(v);

function hydrate(snapshot: Snapshot): MemoryStore {
  const store = createMemoryStore();
  for (const p of snapshot.people) store.people.set(p.id, p);
  for (const n of snapshot.notes) store.notes.set(n.id, n);
  for (const t of snapshot.tasks) store.tasks.set(t.id, t);
  for (const l of snapshot.links) store.links.set(l.id, l);
  for (const f of snapshot.firms) store.firms.set(f.id, f);
  for (const c of snapshot.changes) {
    const record: ChangeRecord = { ownerId: c.owner_id, summary: c.summary, before: new Map(c.before.map((b) => [`${b.table}:${b.id}`, b as never])) };
    store.changes.set(c.id, record);
  }
  return store;
}

function diff(snapshot: Snapshot, store: MemoryStore): Diff {
  const out: Diff = { upsert: [], remove: [], addChanges: [], removeChanges: [] };
  const before: Record<Table, Map<string, string>> = {
    people: new Map(snapshot.people.map((r) => [r.id, json(r)])),
    notes: new Map(snapshot.notes.map((r) => [r.id, json(r)])),
    tasks: new Map(snapshot.tasks.map((r) => [r.id, json(r)])),
    links: new Map(snapshot.links.map((r) => [r.id, json(r)])),
    firms: new Map(snapshot.firms.map((r) => [r.id, json(r)])),
  };
  for (const table of UPSERT_ORDER) {
    const rows = [...(store[table] as Map<string, unknown>).values()].filter((r) => before[table].get((r as { id: string }).id) !== json(r));
    if (rows.length) out.upsert.push({ table, rows });
  }
  for (const table of DELETE_ORDER) {
    const now = store[table] as Map<string, unknown>;
    const ids = [...before[table].keys()].filter((id) => !now.has(id));
    if (ids.length) out.remove.push({ table, ids });
  }
  const knownChanges = new Set(snapshot.changes.map((c) => c.id));
  for (const [id, c] of store.changes) {
    if (!knownChanges.has(id)) out.addChanges.push({ id, owner_id: c.ownerId, summary: c.summary, before: [...c.before.values()] as ChangeRow["before"] });
  }
  out.removeChanges = [...knownChanges].filter((id) => !store.changes.has(id));
  return out;
}

const isEmpty = (d: Diff) => !d.upsert.length && !d.remove.length && !d.addChanges.length && !d.removeChanges.length;

export function createPersistedDb(tables: Tables, userId: UserId, options: PersistedDbOptions = {}): Db {
  let seedPending = options.seed ?? false;

  async function run<T>(call: (db: Db) => Promise<T>): Promise<T> {
    const snapshot = await tables.load();
    const store = hydrate(snapshot);
    const empty = !snapshot.people.length && !snapshot.notes.length && !snapshot.tasks.length;
    const seed = seedPending && empty;
    seedPending = false; // seed at most once, so deleteMyData stays deleted
    if (!seed) store.seeded.add(userId);
    const db = createMemoryDb({ store, userId, seed, now: options.now, newId: options.newId });
    const result = await call(db); // throws → nothing written
    const changes = diff(snapshot, store);
    if (!isEmpty(changes)) {
      await tables.apply(changes);
      // A student who shares peer counts keeps them up to date as they save.
      if (tables.peer && (changes.upsert.length || changes.remove.length) && (await tables.peer.getSharing())) {
        await tables.peer.replaceContributions(contributionsFrom([...store.people.values()], [...store.links.values()]));
      }
    }
    return result;
  }

  // Real tips come from the nightly totals (5+ students only); the demo adds the samples.
  async function getPeerTips() {
    const real = tables.peer ? tipsFromStats(await tables.peer.loadStats()) : [];
    return options.demo ? [...SAMPLE_PEER_TIPS, ...real] : real;
  }

  // Every Db method, run the same way.
  const shape = createMemoryDb({ seed: false });
  const db = Object.fromEntries(
    Object.keys(shape).map((name) => [name, (...args: unknown[]) => run((db) => (db[name as keyof Db] as (...a: unknown[]) => Promise<unknown>)(...args))]),
  ) as unknown as Db;
  return { ...db, getPeerTips };
}
