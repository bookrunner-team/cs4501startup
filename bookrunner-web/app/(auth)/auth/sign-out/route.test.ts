// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), getServerSupabase: vi.fn() }));
vi.mock("../../_lib/supabase-server", () => ({ getServerSupabase: mocks.getServerSupabase }));

import { POST } from "./route";

const call = () => POST(new Request("http://localhost:3000/auth/sign-out", { method: "POST" }));

afterEach(() => vi.clearAllMocks());

describe("auth sign-out", () => {
  it("[ai] signs out and returns to sign-in with a 303, so the browser follows with GET", async () => {
    mocks.getServerSupabase.mockResolvedValue({ auth: { signOut: mocks.signOut } });
    mocks.signOut.mockResolvedValue({ error: null });
    const res = await call();
    // "local" drops this browser's session cookies first, even if Supabase can't be reached.
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("http://localhost:3000/sign-in");
  });

  it("[ai] still lands on sign-in when Supabase is down or not set up", async () => {
    mocks.getServerSupabase.mockResolvedValue({ auth: { signOut: mocks.signOut } });
    mocks.signOut.mockRejectedValue(new Error("network"));
    expect((await call()).headers.get("location")).toBe("http://localhost:3000/sign-in");
    mocks.getServerSupabase.mockResolvedValue(null);
    expect((await call()).headers.get("location")).toBe("http://localhost:3000/sign-in");
  });
});
