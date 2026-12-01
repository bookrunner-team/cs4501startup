import { afterEach, describe, expect, it, vi } from "vitest";
import type { Suggestion } from "@/lib/contracts";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { getDbFor } from "./db";
import { logQuickChat } from "./quick-log";
import { saveReview, undoChange } from "./review";

const signedIn = (id: string) => mocks.getCurrentUser.mockResolvedValue({ id, email: null, name: null, avatarUrl: null });

const samPark: Suggestion = {
  id: "s1", confidence: 0.9, check: { quotes: { name: true }, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready",
  kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" }, firm: { value: "Evercore", quote: "Evercore" }, firmId: "evr",
};
const input = { noteText: "coffee w/ Sam Park, Evercore", source: "typed" as const, writtenOn: "2026-10-21", accepted: [samPark], answers: {} };
const names = async (userId: string) => (await getDbFor(userId).listPeople()).map((p) => p.name);

afterEach(() => vi.clearAllMocks());

describe("review actions", () => {
  it("[manual] adding a firm that already exists reuses it", async () => {
    signedIn("review-user-manual-firm");

    const owen: Suggestion = {
      ...samPark,
      id: "s9",
      name: { value: "Owen Hart", quote: "Owen Hart" },
      firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" },
      firmId: null
    };

    const ava: Suggestion = {
      ...samPark,
      id: "s10",
      name: { value: "Ava Reed", quote: "Ava Reed" },
      firm: { value: "ridgeline capital", quote: "ridgeline capital" },
      firmId: null
    };

    const first = await saveReview({
      ...input,
      noteText: "coffee w/ Owen Hart, Ridgeline Capital",
      accepted: [owen],
      newFirms: [{ suggestionId: "s9", name: "Ridgeline Capital" }]
    });

    const second = await saveReview({
      ...input,
      noteText: "coffee w/ Ava Reed, ridgeline capital",
      accepted: [ava],
      newFirms: [{ suggestionId: "s10", name: "ridgeline capital" }]
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    const db = getDbFor("review-user-manual-firm");
    const firms = (await db.listFirms()).filter(
      (f) => f.name.toLowerCase() === "ridgeline capital"
    );

    expect(firms).toHaveLength(1);

    const people = await db.listPeople();
    expect(people.find((p) => p.name === "Owen Hart")?.firmId).toBe(firms[0].id);
    expect(people.find((p) => p.name === "Ava Reed")?.firmId).toBe(firms[0].id);
  });
  it("[ai] a signed-out caller can't save or undo, and nothing is written", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect(await saveReview(input)).toEqual({ ok: false, message: "You're signed out. Sign in again to save this." });
    expect(await undoChange("anything")).toEqual({ ok: false, message: "You're signed out. Sign in again to undo." });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("[ai] saves the accepted items into the signed-in user's own data, with an undoable change", async () => {
    signedIn("review-user-a");
    const before = await names("review-user-b");

    const result = await saveReview(input);

    expect(result).toMatchObject({ ok: true, change: { undoable: true } });
    expect(await names("review-user-a")).toContain("Sam Park");
    expect(await names("review-user-b")).toEqual(before);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
  });

  it("[ai] Undo takes the saved items back out", async () => {
    signedIn("review-user-c");
    const saved = await saveReview(input);
    if (!saved.ok) throw new Error(saved.message);

    expect(await undoChange(saved.change.id)).toEqual({ ok: true });
    expect(await names("review-user-c")).not.toContain("Sam Park");
  });

  it("[ai] one user can't undo another user's change", async () => {
    signedIn("review-user-d");
    const saved = await saveReview(input);
    if (!saved.ok) throw new Error(saved.message);

    signedIn("review-user-e");
    expect(await undoChange(saved.change.id)).toEqual({ ok: false, message: "Only your latest change can be undone." });
    expect(await names("review-user-d")).toContain("Sam Park");
  });

  it("[ai] refuses a tampered request without writing anything", async () => {
    signedIn("review-user-f");
    const bad = [
      { ...input, noteText: "   " },
      { ...input, noteText: "x".repeat(5001) },
      { ...input, writtenOn: "tomorrow" },
      { ...input, source: "quick_log" },
      { ...input, accepted: "everything" },
      { ...input, accepted: [{ kind: "delete_everyone" }] },
      { ...input, answers: { q1: 5 } },
    ];
    for (const body of bad) {
      expect((await saveReview(body as any)).ok).toBe(false);
    }
    expect(await names("review-user-f")).not.toContain("Sam Park");
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("[ai] a database error becomes a friendly message, not a crash", async () => {
    signedIn("review-user-g");
    const ghost = { ...samPark, kind: "timeline", person: { existingId: "someone-else", quote: "Sam" }, text: { value: "coffee", quote: "coffee" } } as Suggestion;
    expect(await saveReview({ ...input, accepted: [ghost] })).toEqual({ ok: false, message: "Couldn't save that. Try again." });
  });

  it("[ai] a firm the student chose to add is created and used for the person", async () => {
    signedIn("review-user-h");
    const owen: Suggestion = { ...samPark, id: "s9", name: { value: "Owen Hart", quote: "Owen Hart" }, firm: { value: "Ridgeline Capital", quote: "Ridgeline Capital" }, firmId: null };
    const result = await saveReview({ ...input, noteText: "coffee w/ Owen Hart, Ridgeline Capital", accepted: [owen], newFirms: [{ suggestionId: "s9", name: "Ridgeline Capital" }] });
    expect(result.ok).toBe(true);

    const db = getDbFor("review-user-h");
    const firm = (await db.listFirms()).find((f) => f.name === "Ridgeline Capital");
    expect(firm).toMatchObject({ ownerId: "review-user-h" });
    expect((await db.listPeople()).find((p) => p.name === "Owen Hart")!.firmId).toBe(firm!.id);
  });

  it("[ai] only the most recent change can be undone, so an old Undo can't wipe newer work", async () => {
    signedIn("review-user-i");
    const first = await saveReview(input);
    if (!first.ok) throw new Error(first.message);
    const db = getDbFor("review-user-i");
    const sam = (await db.listPeople()).find((p) => p.name === "Sam Park")!;
    const logged = await logQuickChat({ personId: sam.id, rating: "great", actions: ["thank_you"], writtenOn: "2026-10-22" });
    expect(logged.ok).toBe(true);

    expect(await undoChange(first.change.id)).toEqual({ ok: false, message: "Only your latest change can be undone." });
    expect(await names("review-user-i")).toContain("Sam Park");
  });

  it("[ai] a request naming a person or task that isn't the user's writes nothing at all", async () => {
    signedIn("review-user-j");
    const ghostTask = { ...samPark, id: "s2", kind: "close_task", taskId: "not-a-task", person: { newName: { value: "Sam Park", quote: "Sam Park" } }, evidence: { value: "talked", quote: "talked" } } as Suggestion;
    expect((await saveReview({ ...input, accepted: [samPark, ghostTask] })).ok).toBe(false);
    expect(await names("review-user-j")).not.toContain("Sam Park");
  });

  it("[ai] refuses suggestions whose values are the wrong shape", async () => {
    signedIn("review-user-k");
    const newTask = (over: Record<string, unknown>) => ({
      ...samPark, id: "t1", kind: "new_task", person: { newName: { value: "Sam Park", quote: "Sam Park" } }, taskKind: "follow_up",
      label: "Follow up with Sam Park", duePhrase: null, due: null, ...over,
    }) as unknown as Suggestion;
    expect((await saveReview({ ...input, accepted: [newTask({})] })).ok).toBe(true);
    for (const bad of [{ due: "not-a-date" }, { label: { evil: 1 } }, { taskKind: "nonsense" }, { person: { newName: { value: "" } } }, { duePhrase: "soon" }]) {
      expect((await saveReview({ ...input, accepted: [newTask(bad)] })).ok).toBe(false);
    }
  });
});
