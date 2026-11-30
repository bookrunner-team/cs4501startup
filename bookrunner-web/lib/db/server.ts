// The Db an API route uses for a signed-in user.
//
// TODO(database): until the Supabase Db exists (Feature 11), each user gets the memory
// db, seeded with the sample people, kept for the life of the server instance.

import type { Db } from "../contracts";
import { createMemoryDb, createMemoryStore } from "../fakes/memory-db";

const store = createMemoryStore();

export function dbFor(userId: string): Db {
  return createMemoryDb({ store, userId });
}
