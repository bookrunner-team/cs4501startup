import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Db, Suggestion } from "@/lib/contracts";
import { createMemoryDb } from "@/lib/fakes/memory-db";

const mocks = vi.hoisted(() => ({
  emptyDb: null as Db | null,
  getCurrentUser: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
}));

vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// The real page Db, unless a test swaps in an empty account.
vi.mock("./actions/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("./actions/db")>();
  return { ...real, getDbFor: (user: Parameters<typeof real.getDbFor>[0]) => mocks.emptyDb ?? real.getDbFor(user) };
});

import Home from "./page";

afterEach(() => {
  cleanup();
  mocks.emptyDb = null;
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
    expect(within(screen.getByRole("banner")).getByText("Sarah Chen")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")!.getAttribute("action")).toBe("/auth/sign-out");
    // The quick log can pick from this user's people.
    expect(screen.getByRole("group", { name: "How did it go?" })).toBeTruthy();
  });

  it("[ai] empty account shows getting-started states", async () => {
    mocks.emptyDb = { ...createMemoryDb({ userId: "brand-new", seed: false }), getPeerTips: async () => [] };
    mocks.getCurrentUser.mockResolvedValue({ id: "brand-new", email: "new@example.com", name: null, avatarUrl: null });
    render(await Home());

    // The capture box first, then the getting-started card with the Excel import.
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings.slice(0, 2)).toEqual(["Hi there. How did your last chat go?", "Getting started"]);
    const start = screen.getByRole("region", { name: "Getting started" });
    expect(within(start).getByRole("region", { name: "Excel import" })).toBeTruthy();
    expect(within(start).getByText(/Import contacts from Excel/)).toBeTruthy();
    // Short, friendly empty states below, and nothing to nag about.
    expect(screen.getByText("Nothing due today.")).toBeTruthy();
    expect(screen.getByText("No one yet. Add a note above and they'll show up here.")).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Quick questions" })).toBeNull();
    const tips = screen.getByRole("region", { name: "Sample Bookrunner Tips" });
    expect(within(tips).getAllByRole("listitem")).toHaveLength(4);
    expect(within(tips).getAllByText("Sample tip")).toHaveLength(4);
    expect(within(tips).queryByText(/From \d+ students/)).toBeNull();
    // Delete my data lives in the account menu.
    const menu = screen.getByRole("group", { name: "Account" });
    expect(within(menu).getByRole("button", { name: "Delete my data" })).toBeTruthy();
    expect(within(menu).getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("[ai] Today and Everyone read from the database, not mock-data", async () => {
    // An account whose only person and task exist nowhere but in its Db.
    const db = createMemoryDb({ userId: "db-only", seed: false });
    const draft = await db.saveDraftNote({ text: "coffee w/ Owen Hart, Evercore. send him my resume", source: "typed", quickLog: null, writtenOn: "2026-01-02", personId: null });
    const check = { quotes: {}, dateFromCode: true, secondOpinion: "not_needed" as const };
    const owen = { newName: { value: "Owen Hart", quote: "Owen Hart" } };
    const accepted: Suggestion[] = [
      { id: "s1", confidence: 1, check, state: "ready", kind: "new_person", name: owen.newName, firmId: "evr" },
      { id: "s2", confidence: 1, check, state: "ready", kind: "new_task", person: owen, taskKind: "follow_up", label: "Send Owen Hart my resume", duePhrase: null, due: "2026-01-05" },
    ];
    await db.saveReviewedNote(draft.id, accepted, {});
    mocks.emptyDb = db;
    mocks.getCurrentUser.mockResolvedValue({ id: "db-only", email: null, name: null, avatarUrl: null });
    render(await Home());

    const everyone = screen.getByRole("table", { name: "Everyone" });
    expect(within(everyone).getAllByRole("row").slice(1).map((r) => within(r).getByTestId("person-name").textContent)).toEqual(["Owen Hart"]);
    const today = screen.getByRole("heading", { name: "Today" }).closest("section")!;
    expect(within(today).getByText("Send Owen Hart my resume")).toBeTruthy();
    expect(screen.queryByText("Sarah Chen")).toBeNull();

    // And nothing on the page can reach the old mock data.
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    const offenders = ["app", "components"].flatMap(files).filter((f) => /\.(ts|tsx)$/.test(f) && readFileSync(f, "utf8").includes("mock-data"));
    expect(offenders.filter((f) => f !== join("app", "page.test.tsx"))).toEqual([]);
  });

  it("[ai] saved data and the draft note survive a reload", async () => {
    localStorage.clear();
    mocks.getCurrentUser.mockResolvedValue({ id: "reload-user", email: null, name: "Sarah Chen", avatarUrl: null });
    render(await Home());

    // An unsaved note, and an edit saved through the server action.
    fireEvent.change(screen.getByLabelText("Your note"), { target: { value: "coffee w/ Owen Hart, Evercore" } });
    const ben = () => screen.getAllByRole("row").find((r) => within(r).queryByRole("button", { name: "Open Ben Kim" }))!;
    fireEvent.click(within(ben()).getByRole("button", { name: "Open Ben Kim" }));
    const profile = within(await screen.findByRole("dialog", { name: "Ben Kim" }));
    fireEvent.click(await profile.findByRole("button", { name: "Edit group for Ben Kim" }));
    const group = profile.getByRole("textbox", { name: "Group for Ben Kim" });
    fireEvent.change(group, { target: { value: "RX" } });
    fireEvent.blur(group);
    expect(await screen.findByText("Changed Ben Kim's group")).toBeTruthy();

    // Reload: a fresh render from the server, with the same browser storage.
    cleanup();
    render(await Home());
    await act(async () => {});
    await waitFor(() => expect((screen.getByLabelText("Your note") as HTMLTextAreaElement).value).toBe("coffee w/ Owen Hart, Evercore"));
    expect(within(ben()).getByText("RX")).toBeTruthy();
  });
});
