// Signs in as the demo user and resets its data. Shared by "Try with sample data" (/demo/start)
// and the hourly cron (/demo/reset). Uses only the public anon key and the demo user's own
// session, never a service key, so row-level security still applies.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseDb } from "@/lib/db/supabase-tables";
import { readDemoConfig, resetDemoData, type DemoConfig } from "@/lib/demo/reset";
import { readSupabaseConfig, type SupabaseConfig } from "@/app/(auth)/_lib/config";

export type DemoSetup = { demo: DemoConfig; supabase: SupabaseConfig };

export function readDemoSetup(): DemoSetup | null {
  const demo = readDemoConfig();
  const supabase = readSupabaseConfig();
  return demo && supabase ? { demo, supabase } : null;
}

// `client` is a cookie client (the visitor stays signed in as the demo user) or a plain one (cron).
export async function signInAndReset(client: Pick<SupabaseClient, "auth">, setup: DemoSetup): Promise<{ people: number }> {
  const { data, error } = await client.auth.signInWithPassword({ email: setup.demo.email, password: setup.demo.password });
  if (error || !data.user || !data.session) throw new Error("Couldn't sign in to the demo account.");
  const user = { id: data.user.id, email: data.user.email ?? null };
  const accessToken = data.session.access_token;
  const dbFor = (seed: boolean) => createSupabaseDb({ ...setup.supabase, accessToken, userId: user.id, seed, demo: true });
  return resetDemoData({ user, demoEmail: setup.demo.email, wipe: dbFor(false), reseed: async () => dbFor(true) });
}
