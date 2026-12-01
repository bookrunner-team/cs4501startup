// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUser, getServerSupabase } = vi.hoisted(() => ({ getCurrentUser: vi.fn(), getServerSupabase: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser, getServerSupabase }));

const withSupabase = () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
};

// A tiny stand-in for the session's Supabase client, enough for the usage cap.
function fakeClient(usageRows: number) {
  const inserted: unknown[] = [];
  const client = {
    from: (table: string) => ({
      select: () => ({ gt: async () => ({ count: usageRows, data: null, error: null }) }),
      insert: async (row: unknown) => {
        inserted.push({ table, row });
        return { data: null, error: null };
      },
    }),
  };
  return { client, inserted };
}

beforeEach(() => {
  vi.resetModules();
  getCurrentUser.mockReset();
  getServerSupabase.mockReset();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("DEMO_USER_EMAIL", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("who is calling (app/api/session.ts)", () => {
  it("api › data routes return 401 when signed out", async () => {
    withSupabase();
    getCurrentUser.mockResolvedValue(null);
    const { getSessionUser } = await import("@/app/api/session");
    expect(await getSessionUser(new Request("http://x"))).toBeNull();

    // And the real analyze route answers 401.
    const { POST } = await import("@/app/api/notes/analyze/route");
    const res = await POST(new Request("http://x/api/notes/analyze", { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
  });

  it("a signed-in user is themselves, not the demo visitor", async () => {
    withSupabase();
    getCurrentUser.mockResolvedValue({ id: "user-1", email: "student@example.com", name: null, avatarUrl: null });
    const { getSessionUser } = await import("@/app/api/session");
    expect(await getSessionUser(new Request("http://x"))).toEqual({ id: "user-1", demo: false });
  });

  it("the demo account is recognised by DEMO_USER_EMAIL and gets the demo cap", async () => {
    withSupabase();
    vi.stubEnv("DEMO_USER_EMAIL", "demo@example.com");
    getCurrentUser.mockResolvedValue({ id: "demo-1", email: "Demo@Example.com", name: null, avatarUrl: null });
    const { getSessionUser } = await import("@/app/api/session");
    expect(await getSessionUser(new Request("http://x"))).toEqual({ id: "demo-1", demo: true });
  });

  it("with no Supabase keys (local fake mode), everyone is the demo visitor", async () => {
    const { getSessionUser } = await import("@/app/api/session");
    expect(await getSessionUser(new Request("http://x"))).toEqual({ id: "demo-visitor", demo: true });
    expect(getCurrentUser).not.toHaveBeenCalled();
  });
});

describe("the Db a route gets (lib/db/server.ts)", () => {
  it("with no Supabase keys, the seeded memory db", async () => {
    const { dbFor } = await import("./server");
    expect((await dbFor("u1").listPeople()).length).toBe(7);
  });

  it("with Supabase keys, the database Db over the session's client (row-level security applies)", async () => {
    withSupabase();
    const selected: string[] = [];
    getServerSupabase.mockResolvedValue({
      from: (table: string) => {
        selected.push(table);
        const empty = { data: [], error: null };
        const chain = { order: () => ({ limit: async () => empty }), then: (ok: (v: typeof empty) => unknown) => Promise.resolve(empty).then(ok) };
        return { select: () => chain };
      },
    });
    const { dbFor } = await import("./server");
    expect(await dbFor("u1").listPeople()).toEqual([]); // a new real user starts empty, not seeded
    expect(selected).toEqual(expect.arrayContaining(["people", "notes", "tasks", "intro_links", "firms", "changes"]));
  });

  it("a request with no session can't reach the database", async () => {
    withSupabase();
    getServerSupabase.mockResolvedValue(null);
    const { dbFor } = await import("./server");
    await expect(dbFor("u1").listPeople()).rejects.toThrow(/signed in/i);
  });
});

describe("the usage cap (lib/db/server.ts)", () => {
  it("counts in the usage_events table when Supabase is set up", async () => {
    withSupabase();
    const under = fakeClient(4);
    getServerSupabase.mockResolvedValue(under.client);
    const { usage } = await import("./server");
    expect(await usage.take("u1", 5)).toBe(true);
    expect(under.inserted).toEqual([{ table: "usage_events", row: {} }]);

    const over = fakeClient(5);
    getServerSupabase.mockResolvedValue(over.client);
    expect(await usage.take("u1", 5)).toBe(false);
    expect(over.inserted).toEqual([]); // nothing recorded over the cap
  });

  it("counts in memory without Supabase", async () => {
    const { usage } = await import("./server");
    for (let i = 0; i < 5; i++) expect(await usage.take("u1", 5)).toBe(true);
    expect(await usage.take("u1", 5)).toBe(false);
  });
});
