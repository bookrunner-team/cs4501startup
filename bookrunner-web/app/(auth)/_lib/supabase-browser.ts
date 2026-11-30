"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./config";

let client: SupabaseClient | null = null;

// One browser client per tab. It keeps the session in cookies, so the server sees the same user.
export function getBrowserSupabase(): SupabaseClient | null {
  if (client) return client;
  const config = readSupabaseConfig();
  if (!config) return null;
  client = createBrowserClient(config.url, config.anonKey);
  return client;
}
