// The one place the page gets its Db.
//
// Signed in, with the Supabase keys set: the Supabase Db (lib/db), acting as this user with their
// own session token, so row-level security limits every read and write to their rows. A real
// account starts empty; the shared demo account seeds the sample people when it's empty.
// Without the keys (tests, or a fresh checkout): the in-memory Db from lib/fakes, seeded with the
// 7 sample people per user and lost on restart.

import { cookies } from "next/headers";
import type { Db, Id, UserId } from "@/lib/contracts";
import { createSupabaseDb } from "@/lib/db/supabase-tables";
import { demoEmailFrom, isDemoEmail } from "@/lib/demo/reset";
import { createMemoryDb, createMemoryStore, type MemoryStore } from "@/lib/fakes/memory-db";
import { readSupabaseConfig } from "@/app/(auth)/_lib/config";

export interface DbUser {
  id: UserId;
  email?: string | null;
  accessToken?: string | null;
}

// One memory store for the whole server. Kept on globalThis so a dev hot reload doesn't wipe it.
const holder = globalThis as typeof globalThis & { __bookrunnerMemoryStore?: MemoryStore; __bookrunnerLatestChange?: Map<UserId, Id> };
const store = (holder.__bookrunnerMemoryStore ??= createMemoryStore());
const latest = (holder.__bookrunnerLatestChange ??= new Map());

export function getDbFor(user: UserId | DbUser): Db {
  const { id, email = null, accessToken = null } = typeof user === "string" ? { id: user } : user;
  const config = readSupabaseConfig();
  if (!config) return createMemoryDb({ store, userId: id });
  // With the keys set, never fall back to the memory Db quietly: that would show data that isn't saved.
  if (!accessToken) throw new Error("Signed in without a session token.");
  const demo = isDemoEmail(email, demoEmailFrom());
  return createSupabaseDb({ url: config.url, anonKey: config.anonKey, accessToken, userId: id, seed: demo, demo });
}

// Undo restores rows as they were before a change, so undoing an older change would wipe out
// anything saved after it. The page only ever offers Undo for the latest change; this enforces it.
// The latest change is kept in a cookie, because on Vercel each request can land on a different
// server; the in-memory map covers tests and calls outside a request.
const LATEST_COOKIE = "br_latest_change";

export async function rememberChange(userId: UserId, changeId: Id): Promise<void> {
  latest.set(userId, changeId);
  try {
    (await cookies()).set(LATEST_COOKIE, `${userId}:${changeId}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 });
  } catch {
    // Not inside a request (tests): the map above is enough.
  }
}

async function latestFor(userId: UserId): Promise<Id | undefined> {
  try {
    const value = (await cookies()).get(LATEST_COOKIE)?.value;
    if (value?.startsWith(`${userId}:`)) return value.slice(userId.length + 1);
  } catch {
    // Not inside a request.
  }
  return latest.get(userId);
}

export async function isLatestChange(userId: UserId, changeId: Id): Promise<boolean> {
  return (await latestFor(userId)) === changeId;
}

export async function forgetChange(userId: UserId): Promise<void> {
  latest.delete(userId);
  try {
    (await cookies()).delete(LATEST_COOKIE);
  } catch {
    // Not inside a request.
  }
}
