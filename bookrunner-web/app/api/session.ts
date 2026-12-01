// Who is calling an API route. Shared by every AI and data route.
//
// With Supabase set up: the signed-in user from Sean's sign-in (getCurrentUser checks the
// token with Supabase Auth, so a cookie can't be faked), or null (the route answers 401).
// The demo account is the user whose email is DEMO_USER_EMAIL; it gets the demo usage cap
// and the sample peer tips.
// Without Supabase keys (local fake-mode development, CI): everyone is the demo visitor.

import { readSupabaseConfig } from "@/app/(auth)/_lib/config";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";

export interface SessionUser {
  id: string;
  demo: boolean;
}

export async function getSessionUser(_request: Request): Promise<SessionUser | null> {
  if (!readSupabaseConfig()) return { id: "demo-visitor", demo: true };
  const user = await getCurrentUser();
  if (!user) return null;
  const demoEmail = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  return { id: user.id, demo: Boolean(demoEmail && user.email?.trim().toLowerCase() === demoEmail) };
}
