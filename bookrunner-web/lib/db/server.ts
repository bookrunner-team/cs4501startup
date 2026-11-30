// The Db an API route uses for a signed-in user.
//
// TODO(sign-in): the Supabase Db is ready (createSupabaseDb in ./supabase-tables), but it
// needs the signed-in user's session token, which arrives with Google sign-in. Until
// then each user gets the memory db, seeded with the sample people. When sign-in lands:
//   createSupabaseDb({ url: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, accessToken, userId })

import type { Db } from "../contracts";
import { createMemoryDb, createMemoryStore } from "../fakes/memory-db";

const store = createMemoryStore();

export function dbFor(userId: string): Db {
  return createMemoryDb({ store, userId });
}
