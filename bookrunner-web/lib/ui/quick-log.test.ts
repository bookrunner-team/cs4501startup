import { describe, expect, it, vi } from "vitest";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import type { Db } from "@/lib/contracts";
import { quickLogTasks, quickLogText, saveQuickLog } from "./quick-log";

const TODAY = "2026-11-29";
const ben = { id: "ben-id", name: "Ben Kim" };

async function sampleDb(): Promise<{ db: Db; benId: string }> {
  const db = createMemoryDb({ userId: "u1" });
  const benId = (await db.listPeople()).find((p) => p.name === "Ben Kim")!.id;
  return { db, benId };
}

describe("quick log", () => {
  it("[ai] turns each tap into the task it implies, with dates worked out in code", () => {
    const tasks = quickLogTasks(["thank_you", "follow_up_2_weeks", "will_intro"], ben, TODAY);
    expect(tasks).toEqual([
      expect.objectContaining({ kind: "thank_you", label: "Send Ben Kim a thank-you", due: "2026-11-30", duePhrase: "tomorrow", setBy: "you" }),
      expect.objectContaining({ kind: "follow_up", label: "Follow up with Ben Kim", due: "2026-12-13", duePhrase: "in 2 weeks", setBy: "you" }),
      // "They'll intro someone" has no date in it, so none is invented.
      expect.objectContaining({ kind: "follow_up", label: "Check whether Ben Kim made the intro", due: null, duePhrase: null }),
    ]);
  });

  it("[ai] a rating with no actions implies no tasks", () => {
    expect(quickLogTasks([], ben, TODAY)).toEqual([]);
  });

  it("[ai] writes the taps out as the note text", () => {
    expect(quickLogText("great", ["thank_you", "will_intro"])).toBe("Quick log: Great chat · Thank-you · They'll intro someone");
    expect(quickLogText("not_useful", [])).toBe("Quick log: Not useful");
  });

  it("[ai] saves through saveDraftNote as a quick_log note and returns its tasks", async () => {
    const { db, benId } = await sampleDb();
    const spy = vi.spyOn(db, "saveDraftNote");

    const result = await saveQuickLog(db, { personId: benId, rating: "great", actions: ["thank_you"], writtenOn: TODAY });

    expect(spy).toHaveBeenCalledWith({
      text: "Quick log: Great chat · Thank-you",
      source: "quick_log",
      quickLog: { rating: "great", actions: ["thank_you"] },
      writtenOn: TODAY,
      personId: benId,
    });
    expect(result).toMatchObject({ ok: true, tasks: [{ kind: "thank_you", due: "2026-11-30", personId: benId }] });
    if (result.ok) expect(result.message).toBe("Logged a great chat with Ben Kim. Added: Send Ben Kim a thank-you (Mon, Nov 30).");
  });

  it("[ai] the shared Db gets the implied tasks through saveReviewedNote, so the log is saved and can be undone", async () => {
    const { db, benId } = await sampleDb();
    const result = await saveQuickLog(db, { personId: benId, rating: "ok", actions: ["follow_up_2_weeks", "will_intro"], writtenOn: TODAY });
    if (!result.ok) throw new Error(result.message);

    const mine = (await db.listTasks({ status: "open" })).filter((t) => t.sourceNoteId === result.note.id);
    expect(mine.map((t) => [t.label, t.due])).toEqual([
      ["Follow up with Ben Kim", "2026-12-13"],
      ["Check whether Ben Kim made the intro", null],
    ]);
    const history = await db.getHistory(benId);
    expect(history.notes.find((n) => n.id === result.note.id)?.status).toBe("saved");
    expect((await db.listPeople()).find((p) => p.id === benId)!.lastTouch).toBe(TODAY);

    expect(result.change?.undoable).toBe(true);
    await db.undo(result.change!.id);
    expect((await db.listTasks()).some((t) => t.sourceNoteId === result.note.id)).toBe(false);
  });

  it("[ai] refuses a person who isn't in the list or was removed", async () => {
    const { db } = await sampleDb();
    expect(await saveQuickLog(db, { personId: "nobody", rating: "ok", actions: [], writtenOn: TODAY })).toEqual({
      ok: false,
      message: "Pick who the chat was with.",
    });
  });

  it("[ai] refuses made-up ratings, actions or dates from a tampered request", async () => {
    const { db } = await sampleDb();
    const spy = vi.spyOn(db, "saveDraftNote");
    const bad = [
      { personId: ben.id, rating: "amazing", actions: [], writtenOn: TODAY },
      { personId: ben.id, rating: "ok", actions: ["delete_everything"], writtenOn: TODAY },
      { personId: ben.id, rating: "ok", actions: [], writtenOn: "tomorrow" },
      { personId: ben.id, rating: "ok", actions: ["thank_you", "thank_you"], writtenOn: TODAY },
    ];
    for (const input of bad) {
      expect((await saveQuickLog(db, input as any)).ok).toBe(false);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("[ai] reports a database failure without throwing", async () => {
    const { db, benId } = await sampleDb();
    vi.spyOn(db, "saveDraftNote").mockRejectedValue(new Error("db down"));
    expect(await saveQuickLog(db, { personId: benId, rating: "ok", actions: [], writtenOn: TODAY })).toEqual({
      ok: false,
      message: "Couldn't log that. Try again.",
    });
  });
});
