import { describe, expect, it, vi } from "vitest";
import { createStandInDb } from "@/lib/demo/standin-db";
import { quickLogTasks, quickLogText, saveQuickLog } from "./quick-log";

const TODAY = "2026-11-29";
const ben = { id: "seed-ben-kim", name: "Ben Kim" };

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
    const db = createStandInDb("u1", TODAY);
    const spy = vi.spyOn(db, "saveDraftNote");

    const result = await saveQuickLog(db, { personId: ben.id, rating: "great", actions: ["thank_you"], writtenOn: TODAY });

    expect(spy).toHaveBeenCalledWith({
      text: "Quick log: Great chat · Thank-you",
      source: "quick_log",
      quickLog: { rating: "great", actions: ["thank_you"] },
      writtenOn: TODAY,
      personId: ben.id,
    });
    expect(result).toMatchObject({ ok: true, tasks: [{ kind: "thank_you", due: "2026-11-30", personId: ben.id }] });
    if (result.ok) expect(result.message).toBe("Logged a great chat with Ben Kim. Added: Send Ben Kim a thank-you (Mon, Nov 30).");
  });

  it("[ai] refuses a person who isn't in the list or was removed", async () => {
    const db = createStandInDb("u1", TODAY);
    expect(await saveQuickLog(db, { personId: "nobody", rating: "ok", actions: [], writtenOn: TODAY })).toEqual({
      ok: false,
      message: "Pick who the chat was with.",
    });
  });

  it("[ai] refuses made-up ratings, actions or dates from a tampered request", async () => {
    const db = createStandInDb("u1", TODAY);
    const spy = vi.spyOn(db, "saveDraftNote");
    const bad = [
      { personId: ben.id, rating: "amazing", actions: [], writtenOn: TODAY },
      { personId: ben.id, rating: "ok", actions: ["delete_everything"], writtenOn: TODAY },
      { personId: ben.id, rating: "ok", actions: [], writtenOn: "tomorrow" },
      { personId: ben.id, rating: "ok", actions: ["thank_you", "thank_you"], writtenOn: TODAY },
    ];
    for (const input of bad) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((await saveQuickLog(db, input as any)).ok).toBe(false);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("[ai] reports a database failure without throwing", async () => {
    const db = createStandInDb("u1", TODAY);
    vi.spyOn(db, "saveDraftNote").mockRejectedValue(new Error("db down"));
    expect(await saveQuickLog(db, { personId: ben.id, rating: "ok", actions: [], writtenOn: TODAY })).toEqual({
      ok: false,
      message: "Couldn't log that. Try again.",
    });
  });
});
