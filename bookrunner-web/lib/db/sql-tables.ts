// Tables over plain SQL, as a signed-in user: every query runs inside a transaction that
// switches to the `authenticated` role with auth.uid() = this user, exactly like a
// Supabase request with the user's session. Row-level security does the rest.
// Used by the tests (PGlite) and works with any Postgres client.

import type { ChangeRow } from "./mapping";
import { fromRow, SQL_TABLE, toRow } from "./mapping";
import type { Diff, Snapshot, Tables } from "./persisted-db";
import type { StatRow } from "../peer/tips";

export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
export interface SqlRunner {
  transaction<T>(fn: (query: Query) => Promise<T>): Promise<T>;
}

const JSONB = new Set(["field_sources", "quick_log", "before"]);
export const RECENT_CHANGES = 50;

async function asUser<T>(sql: SqlRunner, userId: string, fn: (q: Query) => Promise<T>): Promise<T> {
  return sql.transaction(async (q) => {
    await q("set local role authenticated");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    return fn(q);
  });
}

function upsertSql(table: string, row: Record<string, unknown>): { text: string; params: unknown[] } {
  const cols = Object.keys(row);
  const values = cols.map((c, i) => (JSONB.has(c) ? `$${i + 1}::jsonb` : `$${i + 1}`));
  const params = cols.map((c) => (JSONB.has(c) && row[c] !== null ? JSON.stringify(row[c]) : row[c]));
  const updates = cols.filter((c) => c !== "id").map((c) => `${c} = excluded.${c}`);
  return { text: `insert into public.${table} (${cols.join(", ")}) values (${values.join(", ")}) on conflict (id) do update set ${updates.join(", ")}`, params };
}

export function sqlTables(sql: SqlRunner, userId: string): Tables {
  return {
    load: () =>
      asUser(sql, userId, async (q): Promise<Snapshot> => {
        // to_jsonb gives dates and times as strings, the same as Supabase's API.
        const all = async (t: string) => (await q(`select to_jsonb(t) as r from public.${t} t`)).rows.map((x) => x.r as Record<string, unknown>);
        return {
          people: (await all("people")).map(fromRow.people),
          notes: (await all("notes")).map(fromRow.notes),
          tasks: (await all("tasks")).map(fromRow.tasks),
          links: (await all("intro_links")).map(fromRow.links),
          firms: (await all("firms")).map(fromRow.firms),
          changes: (await q(`select to_jsonb(c) as r from public.changes c order by created_at desc limit ${RECENT_CHANGES}`)).rows.map((x) => x.r) as unknown as ChangeRow[],
        };
      }),
    apply: (diff: Diff) =>
      asUser(sql, userId, async (q) => {
        for (const { table, rows } of diff.upsert) {
          for (const row of rows) {
            const { text, params } = upsertSql(SQL_TABLE[table], (toRow[table] as (r: never) => Record<string, unknown>)(row as never));
            await q(text, params);
          }
        }
        for (const { table, ids } of diff.remove) {
          await q(`delete from public.${SQL_TABLE[table]} where id = any($1::uuid[])`, [ids]);
        }
        for (const c of diff.addChanges) {
          await q("insert into public.changes (id, owner_id, summary, before) values ($1, $2, $3, $4::jsonb)", [c.id, c.owner_id, c.summary, JSON.stringify(c.before)]);
        }
        if (diff.removeChanges.length) await q("delete from public.changes where id = any($1::uuid[])", [diff.removeChanges]);
      }),
    peer: {
      getSharing: () => asUser(sql, userId, async (q) => Boolean((await q("select sharing from public.peer_settings")).rows[0]?.sharing)),
      setSharing: (on) => asUser(sql, userId, async (q) => {
        await q("insert into public.peer_settings (sharing) values ($1) on conflict (owner_id) do update set sharing = excluded.sharing", [on]);
      }),
      replaceContributions: (rows) => asUser(sql, userId, async (q) => {
        await q("delete from public.peer_contributions where true");
        for (const r of rows) {
          await q("insert into public.peer_contributions (firm_id, group_name, came_through_intro, days_to_reply) values ($1, $2, $3, $4)", [r.firm_id, r.group_name, r.came_through_intro, r.days_to_reply]);
        }
      }),
      loadStats: () => asUser(sql, userId, async (q) => (await q("select to_jsonb(s) as r from public.peer_stats s")).rows.map((x) => x.r as StatRow)),
    },
  };
}

// The usage cap on the same tables: one row per AI call, counted over the last hour.
export async function takeUsage(sql: SqlRunner, userId: string, limit: number): Promise<boolean> {
  return asUser(sql, userId, async (q) => {
    const { rows } = await q("select count(*)::int as n from public.usage_events where at > now() - interval '1 hour'");
    if ((rows[0].n as number) >= limit) return false;
    await q("insert into public.usage_events default values");
    return true;
  });
}
