import { NextResponse } from "next/server";
import { getServerSupabase } from "@/app/(auth)/_lib/supabase-server";
import { readDemoSetup, signInAndReset } from "../_lib/run-reset";

// "Try with sample data": sign this browser into the shared demo account, reset it to the sample
// data so every visitor starts clean, and go to the page. POST only, from the sign-in form.
export async function POST(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  const failed = NextResponse.redirect(new URL("/sign-in?error=demo", origin), { status: 303 });

  const setup = readDemoSetup();
  if (!setup) return failed;
  const supabase = await getServerSupabase();
  if (!supabase) return failed;

  try {
    await signInAndReset(supabase, setup);
  } catch (error) {
    // Never reset a non-demo account: if the sign-in landed anywhere else, sign that session out.
    console.error("Demo start failed:", error instanceof Error ? error.message : "unknown");
    try {
      await supabase.auth.signOut?.({ scope: "local" });
    } catch {
      // Nothing more to clean up.
    }
    return failed;
  }
  return NextResponse.redirect(new URL("/", origin), { status: 303 });
}
