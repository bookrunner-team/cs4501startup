import type { SignInWithOAuthCredentials } from "@supabase/supabase-js";

// Sign-in only: who you are and your email. No Gmail, Calendar, Drive or Contacts scopes, ever.
export const GOOGLE_SCOPES = ["openid", "email", "profile"] as const;

export function googleSignInOptions(origin: string, next: string): SignInWithOAuthCredentials {
  return {
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      scopes: GOOGLE_SCOPES.join(" "),
    },
  };
}
