// Tables over Supabase's API, as the signed-in user (anon key + their session token).
// Row-level security limits every read and write to their own rows.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Db, UserId } from "../contracts";
import type { ChangeRow } from "./mapping";
import { fromRow, SQL_TABLE, toRow } from "./mapping";
import { createPersistedDb, type Diff, type PersistedDbOptions, type Snapshot, type Tables } from "./persisted-db";
import { RECENT_CHANGES } from "./sql-tables";
import type { StatRow } from "../peer/tips";

async function check<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data as T;
}

export function supabaseTables(client: SupabaseClient, userId: string): Tables {
  const all = (t: string) => check<Record<string, unknown>[]>(client.from(t).select("*"));
  return {
    async load(): Promise<Snapshot> {
      const [people, notes, tasks, links, firms, changes] = await Promise.all([
        all("people"), all("notes"), all("tasks"), all("intro_links"), all("firms"),
        check<ChangeRow[]>(client.from("changes").select("*").order("created_at", { ascending: false }).limit(RECENT_CHANGES)),
      ]);
      return {
        people: people.map(fromRow.people),
        notes: notes.map(fromRow.notes),
        tasks: tasks.map(fromRow.tasks),
        links: links.map(fromRow.links),
        firms: firms.map(fromRow.firms),
        changes,
      };
    },
    async apply(diff: Diff) {
      for (const { table, rows } of diff.upsert) {
        await check(client.from(SQL_TABLE[table]).upsert(rows.map((r) => (toRow[table] as (x: never) => Record<string, unknown>)(r as never))));
      }
      for (const { table, ids } of diff.remove) await check(client.from(SQL_TABLE[table]).delete().in("id", ids));
      if (diff.addChanges.length) await check(client.from("changes").insert(diff.addChanges));
      if (diff.removeChanges.length) await check(client.from("changes").delete().in("id", diff.removeChanges));
    },
    peer: {
      async getSharing() {
        const rows = await check<{ sharing: boolean }[]>(client.from("peer_settings").select("sharing"));
        return Boolean(rows[0]?.sharing);
      },
      async setSharing(on) {
        await check(client.from("peer_settings").upsert({ owner_id: userId, sharing: on }));
      },
      async replaceContributions(rows) {
        await check(client.from("peer_contributions").delete().eq("owner_id", userId));
        if (rows.length) await check(client.from("peer_contributions").insert(rows));
      },
      loadStats: () => check<StatRow[]>(client.from("peer_stats").select("*")),
    },
  };
}

// The Db for one signed-in user. The page's server actions call this with the user's
// session token (from Supabase Auth), never with the service key.
export function createSupabaseDb(opts: { url: string; anonKey: string; accessToken: string; userId: UserId } & PersistedDbOptions): Db {
  const client = createClient(opts.url, opts.anonKey, {
    global: { headers: { Authorization: `Bearer ${opts.accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return createPersistedDb(supabaseTables(client, opts.userId), opts.userId, opts);
}
