// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn(), getServerSupabase: vi.fn() }));

vi.mock("../../_lib/supabase-server", () => ({ getServerSupabase: mocks.getServerSupabase }));

import { GET } from "./route";

function call(query: string) {
  return GET(new Request(`http://localhost:3000/auth/callback${query}`));
}

afterEach(() => vi.clearAllMocks());

describe("auth callback", () => {
  it("[ai] trades the Google code for a session and lands on the app", async () => {
    mocks.getServerSupabase.mockResolvedValue({ auth: { exchangeCodeForSession: mocks.exchangeCodeForSession } });
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });

    const res = await call("?code=abc&next=%2F%3Ffrom%3Dqr");
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(res.headers.get("location")).toBe("http://localhost:3000/?from=qr");
  });

  it("[ai] ignores an off-site next link", async () => {
    mocks.getServerSupabase.mockResolvedValue({ auth: { exchangeCodeForSession: mocks.exchangeCodeForSession } });
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });

    const res = await call("?code=abc&next=https%3A%2F%2Fevil.example.com");
    expect(res.headers.get("location")).toBe("http://localhost:3000/");
  });

  it("[ai] goes back to sign-in with a message when the code is missing, rejected or cancelled", async () => {
    mocks.getServerSupabase.mockResolvedValue({ auth: { exchangeCodeForSession: mocks.exchangeCodeForSession } });
    mocks.exchangeCodeForSession.mockResolvedValue({ error: new Error("bad code") });

    for (const q of ["", "?code=abc", "?error=access_denied&error_description=cancelled"]) {
      const res = await call(q);
      expect(res.headers.get("location")).toBe("http://localhost:3000/sign-in?error=auth");
    }
  });

  it("[ai] goes back to sign-in when Supabase isn't configured", async () => {
    mocks.getServerSupabase.mockResolvedValue(null);
    const res = await call("?code=abc");
    expect(res.headers.get("location")).toBe("http://localhost:3000/sign-in?error=auth");
  });
});
