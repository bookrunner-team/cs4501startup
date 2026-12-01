// The one place the page gets its Db. Today it's Ausdin's in-memory Db from lib/fakes (seeded
// with the 7 sample people per user, lost on server restart). When the Supabase Db in lib/db
// lands, swap the body of getDbFor() for it; nothing else on the page has to change.

import type { Db, Id, UserId } from "@/lib/contracts";
import { createMemoryDb, createMemoryStore, type MemoryStore } from "@/lib/fakes/memory-db";

// One store for the whole server. Kept on globalThis so a dev hot reload doesn't wipe it.
const holder = globalThis as typeof globalThis & { __bookrunnerMemoryStore?: MemoryStore; __bookrunnerLatestChange?: Map<UserId, Id> };
const store = (holder.__bookrunnerMemoryStore ??= createMemoryStore());
const latest = (holder.__bookrunnerLatestChange ??= new Map());

// Every row in the store is scoped to userId, so each user only ever sees their own data.
export function getDbFor(userId: UserId): Db {
  return createMemoryDb({ store, userId });
}

// Undo restores rows as they were before a change, so undoing an older change would wipe out
// anything saved after it. The page only ever offers Undo for the latest change; this enforces it.
export function rememberChange(userId: UserId, changeId: Id): void {
  latest.set(userId, changeId);
}
export function isLatestChange(userId: UserId, changeId: Id): boolean {
  return latest.get(userId) === changeId;
}
export function forgetChange(userId: UserId): void {
  latest.delete(userId);
}
