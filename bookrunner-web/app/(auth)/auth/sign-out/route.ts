import { NextResponse } from "next/server";
import { getServerSupabase } from "../../_lib/supabase-server";

// POST only, so a link or image on another page can't sign someone out.
// scope "local" removes this browser's session cookies before it calls Supabase, so a network
// error can't leave someone signed in on a shared laptop. (The default "global" scope returns
// early on a network error without clearing anything.)
export async function POST(request: Request): Promise<Response> {
  const supabase = await getServerSupabase();
  try {
    await supabase?.auth.signOut({ scope: "local" });
  } catch {
    // Already handled by the local scope above; nothing else to clean up.
  }
  return NextResponse.redirect(new URL("/sign-in", new URL(request.url).origin), { status: 303 });
}
