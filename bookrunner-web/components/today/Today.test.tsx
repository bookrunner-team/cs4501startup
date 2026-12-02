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

  it("[ai] tabs look ahead: Tomorrow, Next week, This month", async () => {
    const ben = await person("Ben Kim");
    await renderToday([
      task(ben.id, { label: "Send Ben the deck", due: "2026-12-01" }), // tomorrow
      task(ben.id, { label: "Coffee with Ben", kind: "chat", due: "2026-12-06" }), // within 7 days
      task(ben.id, { label: "Ask Ben about January", due: "2026-12-20" }), // later (next month)
    ]);
    const tab = (name: RegExp) => screen.getByRole("tab", { name });
    expect(tab(/^Tomorrow/).textContent).toBe("Tomorrow1");

    fireEvent.click(tab(/^Tomorrow/));
    expect(screen.getByRole("heading", { name: "Tomorrow" })).toBeTruthy();
    expect(rows().map((r) => within(r).getByTestId("task-label").textContent)).toEqual(["Send Ben the deck"]);
    expect(within(rowFor("Send Ben the deck")).getByText(/Due tomorrow/)).toBeTruthy();

    fireEvent.click(tab(/^Next week/));
    expect(rows().map((r) => within(r).getByTestId("task-label").textContent)).toEqual(["Send Ben the deck", "Coffee with Ben"]);

    // Nov 30 is the last day of the month, so nothing else is due this month.
    fireEvent.click(tab(/^This month/));
    expect(screen.getByText("Nothing else due this month.")).toBeTruthy();
  });

  it("[ai] calendar shows tasks on their day and lists a clicked day", async () => {
    const ben = await person("Ben Kim");
    await renderToday([task(ben.id, { label: "Send Ben the deck", due: "2026-11-12" })]);
    fireEvent.click(screen.getByRole("tab", { name: "Calendar" }));
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy();
    // Today is selected first.
    expect(screen.getByRole("gridcell", { name: /Mon, Nov 30 \(today\)/ }).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("gridcell", { name: "Thu, Nov 12: 1 task" }));
    expect(rows().map((r) => within(r).getByTestId("task-label").textContent)).toEqual(["Send Ben the deck"]);
    expect(within(rowFor("Send Ben the deck")).getByText(/Overdue since/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeTruthy();
    expect(screen.getByText("Nothing due on Tue, Dec 1.")).toBeTruthy();
  });

  it("[manual] completing a task on Tomorrow strikes it through and Undo reopens it", async () => {
    const ben = await person("Ben Kim");
    const label = "Send Ben the deck";
    const note = await db.saveDraftNote({
      text: "Send Ben Kim the deck tomorrow", source: "typed", quickLog: null, writtenOn: TODAY, personId: ben.id,
    });
    await db.saveReviewedNote(note.id, [{
      id: "tomorrow-deck", kind: "new_task", person: { existingId: ben.id, quote: "Ben Kim" },
      taskKind: "follow_up", label, due: "2026-12-01", duePhrase: { value: "tomorrow", quote: "tomorrow" },
      confidence: 1, state: "ready", check: { quotes: {}, dateFromCode: true, secondOpinion: "not_needed" },
    }], {});
    const tomorrowTask = (await db.listTasks()).find((entry) => entry.label === label)!;
    const { setTaskStatus } = await renderToday();

    expect(screen.queryByText(label)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Tomorrow/ }));
    const markDone = () => within(rowFor(label)).getByRole("button", { name: `Mark done: ${label}` });
    fireEvent.click(markDone());

    const undo = await within(rowFor(label)).findByRole("button", { name: "Undo" });
    expect(within(rowFor(label)).getByTestId("task-label").closest("s")).toBeTruthy();
    expect(setTaskStatus).toHaveBeenNthCalledWith(1, tomorrowTask.id, "done");
    expect((await db.listTasks()).find(({ id }) => id === tomorrowTask.id)?.status).toBe("done");

    fireEvent.click(undo);
    await waitFor(() => expect(markDone()).toBeTruthy());
    expect(within(rowFor(label)).getByTestId("task-label").closest("s")).toBeNull();
    expect(within(rowFor(label)).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(setTaskStatus).toHaveBeenNthCalledWith(2, tomorrowTask.id, "open");
    expect((await db.listTasks()).find(({ id }) => id === tomorrowTask.id)?.status).toBe("open");
  });

  it("[manual] Next week includes the seventh day and excludes the eighth", async () => {
    const ben = await person("Ben Kim");
    await renderToday([
      task(ben.id, { label: "Send Ben the deck", due: "2026-12-07" }),
      task(ben.id, { label: "Ask Ben for feedback", due: "2026-12-08" }),
      task(ben.id, { label: "Unscheduled follow-up", due: null }),
    ]);

    fireEvent.click(screen.getByRole("tab", { name: /^Next week/ }));

    expect(rows().map((row) => within(row).getByTestId("task-label").textContent)).toEqual(["Send Ben the deck"]);
  });

  it("[manual] selecting a busy calendar day reveals tasks hidden by the preview limit", async () => {
    const ben = await person("Ben Kim");
    const labels = ["Send Ben the deck", "Ask Ben for feedback", "Confirm Ben’s meeting"];
    await renderToday(labels.map((label) => task(ben.id, { label, due: "2026-11-12" })));
    fireEvent.click(screen.getByRole("tab", { name: "Calendar" }));

    const day = screen.getByRole("gridcell", { name: "Thu, Nov 12: 3 tasks" });
    expect(within(day).getByText("+1 more")).toBeTruthy();
    expect(labels.filter((label) => within(day).queryByText(label))).toHaveLength(2);
    fireEvent.click(day);

    expect(day.getAttribute("aria-selected")).toBe("true");
    expect(rows().map((row) => within(row).getByTestId("task-label").textContent).sort()).toEqual([...labels].sort());
  });

  it("[manual] the calendar crosses into January and returns to today", async () => {
    const ben = await person("Ben Kim");
    await renderToday([task(ben.id, { label: "Wish Ben a happy new year", due: "2027-01-01" })]);
    fireEvent.click(screen.getByRole("tab", { name: "Calendar" }));

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));

    const january = screen.getByRole("grid", { name: "January 2027" });
    expect(within(january).getByRole("gridcell", { name: "Fri, Jan 1: 1 task" }).getAttribute("aria-selected")).toBe("true");
    expect(within(rowFor("Wish Ben a happy new year")).getByTestId("task-label")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "This month" }));

    const november = screen.getByRole("grid", { name: "November 2026" });
    expect(within(november).getByRole("gridcell", { name: "Mon, Nov 30 (today): nothing due" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Nothing due on Mon, Nov 30.")).toBeTruthy();
  });
});
