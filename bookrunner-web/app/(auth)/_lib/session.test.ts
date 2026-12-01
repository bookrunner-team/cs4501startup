// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ getUser: vi.fn() }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: mocks.getUser } }),
}));

import { routeAccess, updateSession } from "./session";
import { safeNext } from "./safe-next";

function req(path: string) {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("auth session", () => {
  it("[ai] sends a signed-out visitor on the page to sign-in, keeping where they were going", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await updateSession(req("/?from=qr"));
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname).toBe("/sign-in");
    expect(to.searchParams.get("next")).toBe("/?from=qr");
  });

  it("[ai] lets a signed-in visitor through", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    const res = await updateSession(req("/"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("[ai] never redirects API calls, so routes can answer 401 themselves", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await updateSession(req("/api/notes/analyze"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("[ai] treats a failed session check as signed out instead of crashing", async () => {
    mocks.getUser.mockRejectedValue(new Error("network down"));
    const res = await updateSession(req("/"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/sign-in");
  });

  it("[ai] does nothing when the Supabase keys are missing, so the page can explain", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const res = await updateSession(req("/"));
    expect(res.headers.get("location")).toBeNull();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("[ai] a sign-in code that lands on the home page is passed on to the callback", async () => {
    // Supabase falls back to the Site URL when the callback isn't on its redirect allowlist.
    const res = await updateSession(req("/?code=abc123"));
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname).toBe("/auth/callback");
    expect(to.searchParams.get("code")).toBe("abc123");
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("[ai] decides access per route", () => {
    expect(routeAccess("/sign-in", false)).toBe("allow");
    expect(routeAccess("/auth/callback", false)).toBe("allow");
    expect(routeAccess("/api/extract", false)).toBe("allow");
    expect(routeAccess("/", false)).toBe("to_sign_in");
    expect(routeAccess("/today", false)).toBe("to_sign_in");
    expect(routeAccess("/sign-in", true)).toBe("to_app");
    expect(routeAccess("/", true)).toBe("allow");
  });

  it("[ai] the demo routes are open to signed-out visitors (they sign in, or check the cron secret)", () => {
    expect(routeAccess("/demo/start", false)).toBe("allow");
    expect(routeAccess("/demo/reset", false)).toBe("allow");
    expect(routeAccess("/demo", false)).toBe("to_sign_in");
    expect(routeAccess("/demonstration", false)).toBe("to_sign_in");
  });

  it("[ai] only follows next links that stay on this site", () => {
    expect(safeNext("/")).toBe("/");
    expect(safeNext("/?a=1")).toBe("/?a=1");
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext("")).toBe("/");
    expect(safeNext("https://evil.example.com")).toBe("/");
    expect(safeNext("//evil.example.com")).toBe("/");
    expect(safeNext("/\\evil.example.com")).toBe("/");
    expect(safeNext("/sign-in")).toBe("/");
    // Browsers and the URL parser drop tabs and newlines, which would turn these into "//evil...".
    expect(safeNext("/\t/evil.example.com")).toBe("/");
    expect(safeNext("/\n/evil.example.com")).toBe("/");
    expect(safeNext("/\r/evil.example.com")).toBe("/");
    expect(safeNext("\t//evil.example.com")).toBe("/");
    expect(safeNext("/today#notes")).toBe("/today#notes");
  });

  it("[ai] whatever safeNext returns always resolves to this site", () => {
    const tricky = ["/\t/a.example", "/\\\\a.example", "/%2F/a.example", "/.//a.example", "/x/../../a.example", "/\u0000/a.example", "javascript:alert(1)"];
    for (const raw of tricky) {
      expect(new URL(safeNext(raw), "http://localhost:3000").origin).toBe("http://localhost:3000");
    }
  });

  it("[ai] redirects carry no-store headers so a CDN never caches someone's session cookie", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await updateSession(req("/"));
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
  });
});
