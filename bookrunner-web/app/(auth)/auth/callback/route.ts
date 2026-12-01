import { NextResponse } from "next/server";
import { getServerSupabase } from "../../_lib/supabase-server";
import { safeNext } from "../../_lib/safe-next";

// Google sends the visitor back here (through Supabase) with a one-time code.
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const failed = NextResponse.redirect(new URL("/sign-in?error=auth", url.origin));

  if (!code || url.searchParams.has("error")) return failed;

  const supabase = await getServerSupabase();
  if (!supabase) return failed;

  try {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return failed;
  } catch {
    return failed;
  }
  return NextResponse.redirect(new URL(safeNext(url.searchParams.get("next")), url.origin));
}
