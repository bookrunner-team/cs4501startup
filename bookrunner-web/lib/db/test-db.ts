// A real Postgres for tests (PGlite, in Node, no Docker), with Supabase's auth pieces
// stubbed and our migrations applied, so row-level security is enforced exactly as on
// Supabase. Katie's privacy tests can use it too. Test-only.

import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { SqlRunner } from "./sql-tables";

const SUPABASE_DIR = join(__dirname, "..", "..", "supabase");

// The parts of a Supabase database our migrations rely on.
const SUPABASE_STUB = `
create schema auth;
create table auth.users (
  instance_id uuid, id uuid primary key, aud text, role text, email text, encrypted_password text,
  email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create role anon nologin;
create role authenticated nologin;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
create schema extensions;
create function extensions.gen_salt(text) returns text language sql as $$ select 'salt' $$;
create function extensions.crypt(text, text) returns text language sql as $$ select md5($1 || $2) $$;
`;

export async function startTestDatabase() {
  const pg = new PGlite();
  await pg.exec(SUPABASE_STUB);
  // *_cron.sql needs Supabase's pg_cron, which the test database doesn't have.
  for (const file of readdirSync(join(SUPABASE_DIR, "migrations")).sort().filter((f) => !f.endsWith("_cron.sql"))) {
    await pg.exec(readFileSync(join(SUPABASE_DIR, "migrations", file), "utf8"));
  }
  const runner: SqlRunner = {
    transaction: (fn) => pg.transaction((tx) => fn((sql, params) => tx.query(sql, params) as Promise<{ rows: Record<string, unknown>[] }>)),
  };
  return {
    pg,
    runner,
    // A new signed-up user.
    async addUser(id: string = randomUUID()): Promise<string> {
      await pg.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.com`]);
      return id;
    },
    // Run SQL as a signed-in user (role authenticated, auth.uid() = id), like a Supabase request.
    async asUser<T>(id: string, fn: (q: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; affectedRows?: number }>) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => {
        await tx.query("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
        return fn((sql, params) => tx.query(sql, params) as Promise<{ rows: Record<string, unknown>[]; affectedRows?: number }>);
      });
    },
    loadSeedFile: () => pg.exec(readFileSync(join(SUPABASE_DIR, "seed.test.sql"), "utf8")),
  };
}
