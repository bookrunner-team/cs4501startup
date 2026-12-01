import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ createSupabaseDb: vi.fn(() => ({ kind: "supabase" })) }));
vi.mock("@/lib/db/supabase-tables", () => ({ createSupabaseDb: mocks.createSupabaseDb }));

import { getDbFor } from "./db";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("page db", () => {
  it("[ai] a new user starts with the 7 sample people and their 'via' tags from the links", async () => {
    const people = await getDbFor("page-db-user-1").listPeople();
    expect(people.map((p) => p.name).sort()).toEqual([
      "Alex Rivera", "Ben Kim", "Dana Ortiz", "Jordan Lee", "Marcus Webb", "Priya Shah", "Sarah Chen",
    ]);
    const via = (name: string) => people.find((p) => p.name === name)!.introducedBy.map((i) => i.name);
    expect(via("Sarah Chen")).toEqual(["Jordan Lee"]);
    expect(via("Alex Rivera")).toEqual(["Sarah Chen"]);
    expect(via("Ben Kim")).toEqual([]);
  });

  it("[ai] the same user gets the same data on every call, and never another user's", async () => {
    const a = getDbFor("page-db-user-2");
    const ben = (await a.listPeople()).find((p) => p.name === "Ben Kim")!;
    await a.updateField(ben.id, "city", "Boston");

    expect((await getDbFor("page-db-user-2").listPeople()).find((p) => p.id === ben.id)!.city).toBe("Boston");
    const other = await getDbFor("page-db-user-3").listPeople();
    expect(other.some((p) => p.id === ben.id)).toBe(false);
    expect(other.find((p) => p.name === "Ben Kim")!.city).toBe("New York");
  });

  it("[ai] a signed-in user gets the Supabase Db with their own session token", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");

    expect(getDbFor({ id: "u1", email: "student@example.com", accessToken: "user-token" })).toEqual({ kind: "supabase" });
    expect(mocks.createSupabaseDb).toHaveBeenCalledWith({ url: "https://example.supabase.co", anonKey: "test-anon-key", accessToken: "user-token", userId: "u1", seed: false, demo: false });
    // With the keys set there is no quiet fallback to the memory Db.
    expect(() => getDbFor({ id: "u1", email: null, accessToken: null })).toThrow();
    expect(() => getDbFor("u1")).toThrow();
  });

  it("[ai] the shared demo account seeds itself with the sample people", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("DEMO_USER_EMAIL", "Demo@Bookrunner.test");
    getDbFor({ id: "d1", email: "demo@bookrunner.test", accessToken: "t" });
    expect(mocks.createSupabaseDb).toHaveBeenLastCalledWith(expect.objectContaining({ userId: "d1", seed: true, demo: true }));
    // The older name still works.
    vi.stubEnv("DEMO_USER_EMAIL", "");
    vi.stubEnv("DEMO_EMAIL", "demo@bookrunner.test");
    getDbFor({ id: "d1", email: "demo@bookrunner.test", accessToken: "t" });
    expect(mocks.createSupabaseDb).toHaveBeenLastCalledWith(expect.objectContaining({ seed: true, demo: true }));
  });

  it("[ai] without the Supabase keys (tests, or a fresh checkout) the memory Db is used", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const db = getDbFor({ id: "page-db-user-4", email: null, accessToken: "ignored" });
    expect((await db.listPeople()).length).toBe(7);
    expect(mocks.createSupabaseDb).not.toHaveBeenCalled();
  });
});
