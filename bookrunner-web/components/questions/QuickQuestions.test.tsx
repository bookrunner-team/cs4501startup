import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import type { Db, Person } from "@/lib/contracts";
import { renderOnePage } from "@/components/one-page/testing";

let db: Db;
const person = async (name: string): Promise<Person> => (await db.listPeople()).find((p) => p.name === name)!;
const column = () => screen.getByRole("complementary", { name: "Quick questions" });

beforeEach(() => {
  db = createMemoryDb({ userId: "u1" });
  try {
    localStorage.clear();
  } catch {
    // no storage in this environment
  }
});
afterEach(cleanup);

describe("questions", () => {
  it("[ai] answering a question saves the answer and removes the card", async () => {
    // Marcus Webb's chat was booked on Oct 19 and nothing has been logged since.
    const marcus = await person("Marcus Webb");
    const { actions } = await renderOnePage(db);

    const card = within(column()).getByRole("group", { name: "Did your chat with Marcus Webb happen?" });
    fireEvent.click(within(card).getByRole("button", { name: "Yes, we talked" }));

    await waitFor(() => expect(within(column()).queryByRole("group", { name: "Did your chat with Marcus Webb happen?" })).toBeNull());
    expect(actions.updateField).toHaveBeenCalledWith(marcus.id, "stage", "chatted");
    const saved = await person("Marcus Webb");
    expect(saved.stage).toBe("chatted");
    expect(saved.fieldSources.stage).toBe("you");
    // No streaks, no progress meters.
    expect(screen.queryByText(/streak/i)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("[ai] a first-name-only person gets an \"add last name\" question that saves the full name", async () => {
    const dana = await person("Dana Ortiz");
    await db.updateField(dana.id, "name", "Dana");
    await renderOnePage(db);

    const card = within(column()).getByRole("group", { name: "What's Dana's last name?" });
    fireEvent.change(within(card).getByRole("textbox", { name: "Last name" }), { target: { value: "Ortiz" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(within(column()).queryByRole("group", { name: "What's Dana's last name?" })).toBeNull());
    expect((await db.listPeople()).find((p) => p.id === dana.id)!.name).toBe("Dana Ortiz");
  });
});

describe("nudge", () => {
  it("[ai] shows missing-notes card for a chat with no note", async () => {
    // Marcus is marked chatted but has no note; Ben and Sarah are chatted and do have notes.
    await db.updateField((await person("Marcus Webb")).id, "stage", "chatted");
    await renderOnePage(db, { today: "2026-10-21" });

    const nudges = within(column()).getAllByRole("button", { name: /no notes/ });
    expect(nudges.map((n) => n.textContent)).toEqual(["Marcus Webb · chatted 2 days ago, no notes. Tell us in 30 sec"]);
  });

  it("[ai] tapping it opens the capture box with the person picked", async () => {
    await db.updateField((await person("Marcus Webb")).id, "stage", "chatted");
    await renderOnePage(db, { today: "2026-10-21" });

    fireEvent.click(within(column()).getByRole("button", { name: /Marcus Webb · chatted/ }));

    const box = screen.getByLabelText("Your note") as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.value).toBe("Chat with Marcus Webb: ");
    const who = screen.getByRole("group", { name: "Who was it with?" });
    expect(within(who).getByRole("button", { name: "Marcus Webb" }).getAttribute("aria-pressed")).toBe("true");
  });
});
