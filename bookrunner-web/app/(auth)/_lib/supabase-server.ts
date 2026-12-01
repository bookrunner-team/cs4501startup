import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { readSupabaseConfig } from "./config";

export interface SignedInUser {
  id: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  // The session's access token, so the Db can read and write as this user (row-level security).
  // Only getCurrentUser() fills it in; it never goes to the browser.
  accessToken?: string | null;
}

// A Supabase client for server components, server actions and route handlers, reading the
// session from this request's cookies. Null when the keys aren't set.
export async function getServerSupabase(): Promise<SupabaseClient | null> {
  const config = readSupabaseConfig();
  if (!config) return null;
  const cookieStore = await cookies();
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options);
        } catch {
          // Server components can't set cookies. The middleware refreshes the session instead.
        }
      },
    },
  });
}

export function toSignedInUser(user: User): SignedInUser {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  return {
    id: user.id,
    email: user.email ?? null,
    name: text(meta.full_name) ?? text(meta.name),
    avatarUrl: text(meta.avatar_url) ?? text(meta.picture),
  };
}

// getUser() checks the token with Supabase Auth, unlike getSession(), so it can't be faked by
// editing a cookie. Any failure counts as signed out. Only after that check is the session's
// access token read, for the Db; Supabase checks that token again on every database call.
export async function getCurrentUser(): Promise<SignedInUser | null> {
  const supabase = await getServerSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return { ...toSignedInUser(data.user), accessToken: await accessTokenFrom(supabase) };
  } catch {
    return null;
  }
}

async function accessTokenFrom(supabase: SupabaseClient): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}
