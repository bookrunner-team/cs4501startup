import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readDemoSetup, signInAndReset } from "../_lib/run-reset";

export const dynamic = "force-dynamic";

// The daily Vercel cron (vercel.json; Hobby plans allow one run a day). Each "Try with sample
// data" also resets the demo, so this is only a backstop. Vercel sends "Authorization: Bearer $CRON_SECRET";
// anything else is refused before signing in, so no one else can wipe the demo.
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const setup = readDemoSetup();
  if (!setup) return NextResponse.json({ ok: false, error: "The demo account isn't set up." }, { status: 503 });

  const client = createClient(setup.supabase.url, setup.supabase.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { people } = await signInAndReset(client, setup);
    return NextResponse.json({ ok: true, people });
  } catch (error) {
    console.error("Demo reset failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
