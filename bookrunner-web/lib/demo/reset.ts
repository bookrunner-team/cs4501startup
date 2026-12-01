// The shared demo account behind "Try with sample data".
//
// It is an ordinary Supabase user (email + password, set in DEMO_USER_EMAIL and DEMO_PASSWORD on
// the server only), so the page reads and writes it like any other account, with row-level
// security. DEMO_USER_EMAIL is the name app/api/session.ts reads too (demo usage cap, sample tips);
// the older DEMO_EMAIL still works here.
// Resetting wipes it and seeds the 7 sample people again (lib/demo/seed.ts).

import type { Db, UserId } from "@/lib/contracts";

export interface DemoConfig {
  email: string;
  password: string;
}

export function demoEmailFrom(env: Record<string, string | undefined> = process.env): string | null {
  return env.DEMO_USER_EMAIL?.trim() || env.DEMO_EMAIL?.trim() || null;
}

export function readDemoConfig(env: Record<string, string | undefined> = process.env): DemoConfig | null {
  const email = demoEmailFrom(env);
  const password = env.DEMO_PASSWORD;
  return email && password ? { email, password } : null;
}

export function isDemoEmail(email: string | null | undefined, demoEmail: string | null | undefined): boolean {
  return !!email && !!demoEmail?.trim() && email.trim().toLowerCase() === demoEmail.trim().toLowerCase();
}

export class NotDemoUser extends Error {
  constructor() {
    super("Refusing to reset an account that isn't the demo account.");
  }
}

// Wipe the demo account and seed the sample data again. Checks it really is the demo account
// before touching anything: a real student's data is never reset.
export async function resetDemoData(opts: {
  user: { id: UserId; email: string | null };
  demoEmail: string;
  wipe: Db; // the demo user's Db
  reseed: () => Promise<Db>; // a fresh Db for the same user that seeds the sample people when empty
}): Promise<{ people: number }> {
  if (!isDemoEmail(opts.user.email, opts.demoEmail)) throw new NotDemoUser();
  await opts.wipe.deleteMyData();
  const fresh = await opts.reseed();
  return { people: (await fresh.listPeople()).length };
}
