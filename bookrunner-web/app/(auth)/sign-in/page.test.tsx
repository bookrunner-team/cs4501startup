import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
}));

vi.mock("../_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("../_lib/supabase-browser", () => ({ getBrowserSupabase: () => null }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import SignInPage from "./page";

async function renderPage(params: Record<string, string> = {}) {
  render(await SignInPage({ searchParams: Promise.resolve(params) }));
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("auth", () => {
  it("[ai] signed-out visitor sees Google sign-in and no sample-data button", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await renderPage();

    expect(screen.getByRole("button", { name: "Sign in with Google" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /sample data/i })).toBeNull();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("[ai] a signed-in visitor on the sign-in page goes straight to the app", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "u1", email: "sarah@example.com", name: "Sarah Chen", avatarUrl: null });
    await expect(renderPage({ next: "/?x=1" })).rejects.toThrow("NEXT_REDIRECT:/?x=1");
  });

  it("[ai] an unsafe next link sends a signed-in visitor home, not off-site", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "u1", email: null, name: null, avatarUrl: null });
    await expect(renderPage({ next: "//evil.example.com" })).rejects.toThrow("NEXT_REDIRECT:/");
  });

  it("[ai] says how to set up sign-in when the Supabase keys are missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    mocks.getCurrentUser.mockResolvedValue(null);
    await renderPage();

    expect(screen.getByText(/\.env\.local/)).toBeTruthy();
    const google = screen.getByRole("button", { name: "Sign in with Google" }) as HTMLButtonElement;
    expect(google.disabled).toBe(true);
  });

  it("[ai] shows a friendly message after a failed or cancelled Google sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await renderPage({ error: "auth" });
    expect(screen.getByRole("alert").textContent).toMatch(/didn't finish/i);
  });
});
