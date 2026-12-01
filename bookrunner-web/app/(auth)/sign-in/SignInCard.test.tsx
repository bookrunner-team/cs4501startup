import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createClient } from "@supabase/supabase-js";

const mocks = vi.hoisted(() => ({ signInWithOAuth: vi.fn() }));

vi.mock("../_lib/supabase-browser", () => ({
  getBrowserSupabase: () => ({ auth: { signInWithOAuth: mocks.signInWithOAuth } }),
}));

import { SignInCard } from "./SignInCard";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("auth", () => {
  it("[ai] Google sign-in requests only openid, email and profile", async () => {
    mocks.signInWithOAuth.mockResolvedValue({ data: { url: "https://example.supabase.co/auth/v1/authorize" }, error: null });
    render(<SignInCard configured next="/" error={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign in with Google" }));
    await waitFor(() => expect(mocks.signInWithOAuth).toHaveBeenCalledOnce());

    const args = mocks.signInWithOAuth.mock.calls[0][0];
    expect(args.provider).toBe("google");
    expect(args.options.scopes.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    // Nothing else that could widen access: no extra query params (access_type, include_granted_scopes...).
    expect(args.options.queryParams).toBeUndefined();
    expect(args.options.redirectTo).toBe(`${window.location.origin}/auth/callback?next=%2F`);

    // And the authorize URL the real Supabase client builds from those options carries the same three scopes.
    const real = createClient("https://example.supabase.co", "test-anon-key", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
    });
    const { data, error } = await real.auth.signInWithOAuth({ ...args, options: { ...args.options, skipBrowserRedirect: true } });
    expect(error).toBeNull();
    const url = new URL(data.url!);
    expect(url.searchParams.get("provider")).toBe("google");
    expect(url.searchParams.get("scopes")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(data.url).not.toMatch(/gmail|calendar|drive|contacts/i);
  });

  it("[ai] keeps the button usable and explains when Google sign-in can't start", async () => {
    mocks.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: new Error("provider is not enabled") });
    render(<SignInCard configured next="/" error={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign in with Google" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't start google sign-in/i);
    expect((screen.getByRole("button", { name: "Sign in with Google" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("[ai] Try with sample data posts to /demo/start", () => {
    render(<SignInCard configured demoAvailable next="/" error={null} />);
    const demo = screen.getByRole("button", { name: "Try with sample data" }) as HTMLButtonElement;
    expect(demo.disabled).toBe(false);
    expect(demo.type).toBe("submit");
    const form = demo.closest("form")!;
    expect(form.getAttribute("action")).toBe("/demo/start");
    expect(form.getAttribute("method")).toBe("post");
  });

  it("[ai] the demo button waits when no demo account is set up, and explains a failed demo", () => {
    render(<SignInCard configured demoAvailable={false} next="/" error="demo" />);
    expect((screen.getByRole("button", { name: "Try with sample data" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("Sample data isn't available right now. Sign in with Google instead.");
  });
});
