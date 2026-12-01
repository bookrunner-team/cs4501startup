import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
}));

vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import Home from "./page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("page", () => {
  it("[ai] a signed-out visitor is sent to sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(Home()).rejects.toThrow("NEXT_REDIRECT:/sign-in");
  });

  it("[ai] a signed-in visitor sees the capture box first, with their own name and a way out", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "page-user", email: "sarah@example.com", name: "Sarah Chen", avatarUrl: null });
    render(await Home());

    const headings = screen.getAllByRole("heading");
    expect(headings[0].textContent).toBe("Hi there. How did your last chat go?");
    expect(screen.getByText("Sarah Chen")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")!.getAttribute("action")).toBe("/auth/sign-out");
    // The quick log can pick from this user's people.
    expect(screen.getByRole("group", { name: "How did it go?" })).toBeTruthy();
  });
});
