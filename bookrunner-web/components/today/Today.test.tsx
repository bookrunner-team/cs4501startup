import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import type { Db, Draft, Person, Task } from "@/lib/contracts";
import { Today } from "./Today";

const TODAY = "2026-11-30";

let db: Db;
let fetchMock: ReturnType<typeof vi.fn>;

const person = async (name: string): Promise<Person> => (await db.listPeople()).find((p) => p.name === name)!;

// A task the test adds by hand, next to the two seed tasks (Priya due Oct 23, Ben due Nov 4).
function task(personId: string, over: Partial<Task>): Task {
  return {
    id: `t-${Math.random().toString(36).slice(2)}`, ownerId: "u1", personId, kind: "follow_up", label: "Extra task",
    due: TODAY, duePhrase: null, status: "open", doneAt: null, doneByNoteId: null, sourceNoteId: null, setBy: "ai", ...over,
  };
}

async function renderToday(extra: Task[] = []) {
  const setTaskStatus = vi.fn(async (taskId: string, status: Task["status"]) => ({ ok: true as const, change: await db.setTaskStatus(taskId, status) }));
  const props = { people: await db.listPeople(), tasks: [...(await db.listTasks()), ...extra], setTaskStatus, today: () => TODAY };
  const utils = render(<Today {...props} />);
  await act(async () => {});
  return { ...utils, setTaskStatus };
}

const rows = () => screen.getAllByRole("listitem");
const rowFor = (text: string) => rows().find((r) => r.textContent?.includes(text))!;

function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

const benDraft = (personId: string, over: Partial<Draft> = {}): Draft => ({
  personId, kind: "thank_you", subject: "Thank you", greetingName: "Ben",
  paragraphs: ["Thanks for walking me through the healthcare deal you staffed.", "I'd love to stay in touch."],
  signoff: "Best,", claims: [{ text: "the healthcare deal you staffed", evidence: "the healthcare deal he staffed" }], removed: [], ...over,
});

beforeEach(() => {
  db = createMemoryDb({ userId: "u1" });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("today", () => {
  it("[ai] lists open tasks due today or overdue, oldest first", async () => {
    const ben = await person("Ben Kim");
    const marcus = await person("Marcus Webb");
    await renderToday([
      task(marcus.id, { label: "Prep for Marcus Webb chat", kind: "chat", due: TODAY }),
      task(ben.id, { label: "Send Ben the deck", due: "2026-12-04" }), // not due yet
      task(ben.id, { label: "Old closed task", due: "2026-11-01", status: "done", doneAt: "2026-11-02T15:00:00.000Z" }),
    ]);

    expect(rows().map((r) => within(r).getByTestId("task-label").textContent)).toEqual([
      "Reach out to Jordan", // Oct 23
      "Follow up with Ben Kim", // Nov 4
      "Prep for Marcus Webb chat", // today
    ]);
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.getByText("3 things · 0 done")).toBeTruthy();
    // Priya came through Jordan, so her row has the via tag. Ben has no introducer.
    expect(within(rowFor("Reach out to Jordan")).getByText("via Jordan")).toBeTruthy();
    expect(within(rowFor("Follow up with Ben Kim")).queryByText(/^via /)).toBeNull();
    // One action per row, by task kind.
    expect(within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Draft bump" })).toBeTruthy();
    expect(within(rowFor("Reach out to Jordan")).getByRole("button", { name: "Draft bump" })).toBeTruthy();
    expect(within(rowFor("Prep for Marcus Webb chat")).getByRole("button", { name: "Open brief" })).toBeTruthy();
  });

  it("[ai] done task shows strike-through and Undo reopens it", async () => {
    const { setTaskStatus } = await renderToday();
    const benTask = (await db.listTasks()).find((t) => t.label === "Follow up with Ben Kim")!;

    fireEvent.click(within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Mark done: Follow up with Ben Kim" }));
    await waitFor(() => expect(within(rowFor("Follow up with Ben Kim")).getByText(/^Done at \d{1,2}:\d{2} (AM|PM)$/)).toBeTruthy());

    expect(setTaskStatus).toHaveBeenCalledWith(benTask.id, "done");
    expect((await db.listTasks()).find((t) => t.id === benTask.id)!.status).toBe("done");
    // The label is struck through and the row stays in the list.
    expect(within(rowFor("Follow up with Ben Kim")).getByTestId("task-label").closest("s")).toBeTruthy();
    expect(screen.getByText("2 things · 1 done")).toBeTruthy();

    fireEvent.click(within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(rowFor("Follow up with Ben Kim")).queryByText(/^Done at/)).toBeNull());

    expect(setTaskStatus).toHaveBeenLastCalledWith(benTask.id, "open");
    expect((await db.listTasks()).find((t) => t.id === benTask.id)!.status).toBe("open");
    expect(within(rowFor("Follow up with Ben Kim")).getByTestId("task-label").closest("s")).toBeNull();
    expect(screen.getByText("2 things · 0 done")).toBeTruthy();
  });

  it("[ai] Write it for me opens the thank-you draft", async () => {
    const ben = await person("Ben Kim");
    respond(200, { kind: "ok", draft: benDraft(ben.id) });
    await renderToday([task(ben.id, { kind: "thank_you", label: "Thank Ben Kim" })]);

    fireEvent.click(within(rowFor("Thank Ben Kim")).getByRole("button", { name: "Write it for me" }));
    const panel = await screen.findByRole("dialog");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/drafts");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ personId: ben.id, kind: "thank_you" });

    expect(within(panel).getByText("Ben Kim")).toBeTruthy();
    expect(within(panel).getByText("Hi Ben,")).toBeTruthy();
    expect(within(panel).getByText("Thanks for walking me through the healthcare deal you staffed.")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(within(panel).queryByText(/Left out/)).toBeNull();
  });

  it("[ai] draft shows the \"Left out\" line when claims were removed", async () => {
    const ben = await person("Ben Kim");
    respond(200, { kind: "ok", draft: benDraft(ben.id, { kind: "bump", subject: "Following up", removed: ["our talk about Denver"] }) });
    await renderToday();

    fireEvent.click(within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Draft bump" }));
    const panel = await screen.findByRole("dialog");

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ personId: ben.id, kind: "bump" });
    expect(within(panel).getByText("Left out: not in your notes")).toBeTruthy();
    expect(within(panel).getByText("our talk about Denver")).toBeTruthy();
  });

  it("[ai] draft failure shows a friendly message and keeps the button", async () => {
    respond(200, { kind: "failed", message: "Couldn't write that right now." });
    await renderToday();

    fireEvent.click(within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Draft bump" }));
    expect(await within(rowFor("Follow up with Ben Kim")).findByText("Couldn't write that right now. Try again in a minute.")).toBeTruthy();

    expect(screen.queryByRole("dialog")).toBeNull();
    const button = within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Draft bump" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    // A network error is just as friendly, and the button still works afterwards.
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await within(rowFor("Follow up with Ben Kim")).findByText("Couldn't write that right now. Try again in a minute.")).toBeTruthy();
    expect((within(rowFor("Follow up with Ben Kim")).getByRole("button", { name: "Draft bump" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("[ai] no task without a date appears as overdue", async () => {
    const dana = await person("Dana Ortiz");
    await renderToday([task(dana.id, { kind: "reach_out", label: "Reach out to Dana Ortiz", due: null, duePhrase: "soon" })]);

    expect(screen.queryByText(/Reach out to Dana Ortiz/)).toBeNull();
    expect(rows()).toHaveLength(2);
    // Only the two dated seed tasks say overdue.
    expect(screen.getAllByText(/overdue/i)).toHaveLength(2);
  });
});
