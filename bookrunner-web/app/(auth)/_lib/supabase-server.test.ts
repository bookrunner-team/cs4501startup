// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  createServerClient: vi.fn(),
  cookieSet: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [{ name: "sb", value: "1" }], set: mocks.cookieSet }),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));

import { getCurrentUser, getServerSupabase, toSignedInUser } from "./supabase-server";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  mocks.createServerClient.mockImplementation(() => ({ auth: { getUser: mocks.getUser } }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const user = (meta: Record<string, unknown>) => ({ id: "u1", email: "sarah@example.com", user_metadata: meta }) as never;

describe("auth server", () => {
  it("[ai] reads the Google name and picture from the profile", () => {
    expect(toSignedInUser(user({ full_name: "Sarah Chen", avatar_url: "https://lh3.example/a.png" }))).toEqual({
      id: "u1", email: "sarah@example.com", name: "Sarah Chen", avatarUrl: "https://lh3.example/a.png",
    });
    expect(toSignedInUser(user({ name: "Jordan Lee", picture: "https://lh3.example/b.png" }))).toMatchObject({ name: "Jordan Lee", avatarUrl: "https://lh3.example/b.png" });
    expect(toSignedInUser(user({ full_name: "  " }))).toMatchObject({ name: null, avatarUrl: null });
  });

  it("[ai] the signed-in user comes from a verified getUser call", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: user({ full_name: "Sarah Chen" }) }, error: null });
    expect(await getCurrentUser()).toMatchObject({ id: "u1", name: "Sarah Chen" });
  });

  it("[ai] carries the session's access token, so the Db can act as this user", async () => {
    const getSession = vi.fn().mockResolvedValue({ data: { session: { access_token: "user-token" } }, error: null });
    mocks.createServerClient.mockImplementation(() => ({ auth: { getUser: mocks.getUser, getSession } }));
    mocks.getUser.mockResolvedValue({ data: { user: user({}) }, error: null });
    expect(await getCurrentUser()).toMatchObject({ id: "u1", accessToken: "user-token" });

    // No session to read: still signed in (getUser said so), just with no token.
    getSession.mockRejectedValueOnce(new Error("no cookie"));
    expect(await getCurrentUser()).toMatchObject({ id: "u1", accessToken: null });
  });

  it("[ai] any auth error or exception counts as signed out", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: new Error("expired") });
    expect(await getCurrentUser()).toBeNull();
    mocks.getUser.mockRejectedValueOnce(new Error("network"));
    expect(await getCurrentUser()).toBeNull();
  });

  it("[ai] with no Supabase keys there is no client and no user", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(await getServerSupabase()).toBeNull();
    expect(await getCurrentUser()).toBeNull();
    expect(mocks.createServerClient).not.toHaveBeenCalled();
  });

  it("[ai] passes this request's cookies through and survives read-only cookie stores", async () => {
    await getServerSupabase();
    const [, , opts] = mocks.createServerClient.mock.calls[0];
    expect(opts.cookies.getAll()).toEqual([{ name: "sb", value: "1" }]);
    opts.cookies.setAll([{ name: "sb", value: "2", options: { path: "/" } }]);
    expect(mocks.cookieSet).toHaveBeenCalledWith("sb", "2", { path: "/" });
    mocks.cookieSet.mockImplementation(() => { throw new Error("Cookies can only be modified in a Server Action"); });
    expect(() => opts.cookies.setAll([{ name: "sb", value: "3", options: {} }])).not.toThrow();
  });
});
