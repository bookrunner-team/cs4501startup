// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/contracts";
import { createPersistedDb } from "@/lib/db/persisted-db";
import { sqlTables } from "@/lib/db/sql-tables";
import { startTestDatabase } from "@/lib/db/test-db";
import { SEED_PEOPLE } from "@/lib/demo/seed";
import { NotDemoUser, resetDemoData } from "@/lib/demo/reset";

// A real Postgres (PGlite) with our migrations and row-level security stands in for Supabase.
let tdb: Awaited<ReturnType<typeof startTestDatabase>>;
const dbFor = (userId: string, seed = false): Db => createPersistedDb(sqlTables(tdb.runner, userId), userId, { seed });

const mocks = vi.hoisted(() => ({ signInWithPassword: vi.fn(), getServerSupabase: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithPassword: mocks.signInWithPassword } }) }));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getServerSupabase: mocks.getServerSupabase }));
// The Supabase Db, as the signed-in user: here the same Db over the test Postgres.
vi.mock("@/lib/db/supabase-tables", () => ({
  createSupabaseDb: (opts: { userId: string; seed?: boolean }) => createPersistedDb(sqlTables(tdb.runner, opts.userId), opts.userId, { seed: opts.seed }),
}));

import { GET as cronReset } from "./reset/route";
import { POST as startDemo } from "./start/route";

const DEMO_EMAIL = "demo@bookrunner.test";
const signsInAs = (id: string, email: string) =>
  mocks.signInWithPassword.mockResolvedValue({ data: { user: { id, email }, session: { access_token: "token" } }, error: null });
const cron = (auth?: string) => new Request("https://bookrunner.test/demo/reset", { headers: auth ? { authorization: auth } : {} });
const names = async (db: Db) => (await db.listPeople()).map((p) => p.name).sort();

beforeAll(async () => {
  tdb = await startTestDatabase();
}, 60_000);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.stubEnv("DEMO_USER_EMAIL", DEMO_EMAIL);
  vi.stubEnv("DEMO_PASSWORD", "demo-password");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  mocks.getServerSupabase.mockResolvedValue({ auth: { signInWithPassword: mocks.signInWithPassword } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

// A visitor's changes to the shared demo account: a new person, an edit, a removal.
async function messUp(db: Db) {
  await db.listPeople();
  await db.saveImport([{ name: "Sam Park", title: "Analyst", firmText: "Evercore", group: "M&A", city: null, introducedByName: null, lastTouch: null, notes: "met at the info session", sourceRow: 2 }]);
  const people = await db.listPeople();
  await db.updateField(people.find((p) => p.name === "Ben Kim")!.id, "city", "Boston");
  await db.removePerson(people.find((p) => p.name === "Dana Ortiz")!.id);
}

describe("demo", () => {
  it("[ai] reset restores the sample data", async () => {
    const demoId = await tdb.addUser();
    await messUp(dbFor(demoId, true));
    expect(await names(dbFor(demoId))).toContain("Sam Park");

    signsInAs(demoId, DEMO_EMAIL);
    const res = await cronReset(cron("Bearer cron-secret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, people: 7 });

    const db = dbFor(demoId);
    expect(await names(db)).toEqual(SEED_PEOPLE.map((p) => p.name).sort());
    const ben = (await db.listPeople()).find((p) => p.name === "Ben Kim")!;
    expect(ben.city).toBe("New York");
    expect(ben.fieldSources.city).toBeUndefined();
    expect((await db.listTasks({ status: "open" })).map((t) => t.label).sort()).toEqual(["Follow up with Ben Kim", "Reach out to Jordan"]);
    expect((await db.listIntroLinks()).length).toBe(3);

    // "Try with sample data" resets it too, then lands on the page.
    await messUp(dbFor(demoId));
    const start = await startDemo(new Request("https://bookrunner.test/demo/start", { method: "POST" }));
    expect(start.status).toBe(303);
    expect(start.headers.get("location")).toBe("https://bookrunner.test/");
    expect(mocks.signInWithPassword).toHaveBeenLastCalledWith({ email: DEMO_EMAIL, password: "demo-password" });
    expect(await names(dbFor(demoId))).toEqual(SEED_PEOPLE.map((p) => p.name).sort());
  });

  it("[ai] reset never touches a non-demo user", async () => {
    const realId = await tdb.addUser();
    await messUp(dbFor(realId, true));
    const before = await names(dbFor(realId));
    expect(before).toContain("Sam Park");

    // The cron route needs the secret: without it, nothing signs in and nothing is reset.
    expect((await cronReset(cron())).status).toBe(401);
    expect((await cronReset(cron("Bearer wrong"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await cronReset(cron("Bearer "))).status).toBe(401);
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    vi.stubEnv("CRON_SECRET", "cron-secret");

    // DEMO_USER_EMAIL/DEMO_PASSWORD pointing at a real account: the signed-in user isn't the demo
    // user, so the reset refuses and their data stays.
    signsInAs(realId, "student@example.com");
    expect((await cronReset(cron("Bearer cron-secret"))).status).toBe(500);
    const start = await startDemo(new Request("https://bookrunner.test/demo/start", { method: "POST" }));
    expect(start.headers.get("location")).toBe("https://bookrunner.test/sign-in?error=demo");
    expect(await names(dbFor(realId))).toEqual(before);

    // The reset itself checks too, before it deletes anything.
    const wipe = { deleteMyData: vi.fn() } as unknown as Db;
    await expect(
      resetDemoData({ user: { id: realId, email: "student@example.com" }, demoEmail: DEMO_EMAIL, wipe, reseed: async () => dbFor(realId, true) }),
    ).rejects.toBeInstanceOf(NotDemoUser);
    expect(wipe.deleteMyData).not.toHaveBeenCalled();

    // No demo account set up: the button explains instead of signing anyone in.
    vi.stubEnv("DEMO_USER_EMAIL", "");
    vi.stubEnv("DEMO_EMAIL", "");
    mocks.signInWithPassword.mockClear();
    const off = await startDemo(new Request("https://bookrunner.test/demo/start", { method: "POST" }));
    expect(off.headers.get("location")).toBe("https://bookrunner.test/sign-in?error=demo");
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });
});
