// The Db and usage cap an API route uses for the signed-in user.
//
// With Supabase set up (NEXT_PUBLIC_SUPABASE_URL and _ANON_KEY): the database Db, talking to
// Supabase as the signed-in user through their session cookies, so row-level security
// limits every read and write to their own rows. A new user starts with an empty account.
// Without those keys (local fake-mode development, CI): the memory db, seeded with the
// sample people, shared with the page's server actions.

import { readSupabaseConfig } from "@/app/(auth)/_lib/config";
import { getServerSupabase } from "@/app/(auth)/_lib/supabase-server";
import type { Db, UserId } from "../contracts";
import { MemoryUsageLimiter, type UsageLimiter } from "../ai/usage";
import { createMemoryDb, createMemoryStore, type MemoryStore } from "../fakes/memory-db";
import { createPersistedDb, type Tables } from "./persisted-db";
import { supabaseTables } from "./supabase-tables";

// The same store app/actions/db.ts keeps on globalThis, so routes and the page agree locally.
const holder = globalThis as typeof globalThis & { __bookrunnerMemoryStore?: MemoryStore };
const memoryStore = (holder.__bookrunnerMemoryStore ??= createMemoryStore());
const memoryUsage = new MemoryUsageLimiter();

async function sessionClient() {
  const client = await getServerSupabase();
  if (!client) throw new Error("Not signed in: this request has no Supabase session.");
  return client;
}

// Tables that open the session's client when first used (Db methods are async anyway).
function sessionTables(userId: UserId): Tables {
  const tables = async () => supabaseTables(await sessionClient(), userId);
  return {
    load: async () => (await tables()).load(),
    apply: async (diff) => (await tables()).apply(diff),
    peer: {
      getSharing: async () => (await tables()).peer!.getSharing(),
      setSharing: async (on) => (await tables()).peer!.setSharing(on),
      replaceContributions: async (rows) => (await tables()).peer!.replaceContributions(rows),
      loadStats: async () => (await tables()).peer!.loadStats(),
    },
  };
}

export function dbFor(userId: UserId, opts: { demo?: boolean } = {}): Db {
  if (!readSupabaseConfig()) return createMemoryDb({ store: memoryStore, userId });
  return createPersistedDb(sessionTables(userId), userId, { demo: opts.demo });
}

// The usage cap: one count per user across analyze, drafts and briefs, kept in the
// usage_events table so every server instance sees the same count.
const HOUR_MS = 60 * 60 * 1000;
export const usage: UsageLimiter = {
  async take(userId, limit) {
    if (!readSupabaseConfig()) return memoryUsage.take(userId, limit);
    const client = await sessionClient();
    const since = new Date(Date.now() - HOUR_MS).toISOString();
    const counted = await client.from("usage_events").select("id", { count: "exact", head: true }).gt("at", since);
    if (counted.error) throw new Error(`Supabase: ${counted.error.message}`);
    if ((counted.count ?? 0) >= limit) return false;
    const inserted = await client.from("usage_events").insert({});
    if (inserted.error) throw new Error(`Supabase: ${inserted.error.message}`);
    return true;
  },
};
