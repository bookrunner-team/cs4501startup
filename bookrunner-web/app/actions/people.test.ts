import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { getDbFor } from "./db";
import { loadPerson, mergePeople, setPersonIntroducers, updatePersonField } from "./people";
import { undoChange } from "./review";

const signedIn = (id: string) => mocks.getCurrentUser.mockResolvedValue({ id, email: null, name: null, avatarUrl: null });
const find = async (userId: string, name: string) => (await getDbFor(userId).listPeople()).find((p) => p.name === name)!;

afterEach(() => vi.clearAllMocks());

describe("people actions", () => {
  it("[ai] an edit saves as \"set by you\" and its Undo puts the old value back", async () => {
    signedIn("people-user-1");
    const ben = await find("people-user-1", "Ben Kim");

    const result = await updatePersonField(ben.id, "city", "  Boston ");
    expect(result.ok).toBe(true);
    const saved = await find("people-user-1", "Ben Kim");
    expect(saved.city).toBe("Boston");
    expect(saved.fieldSources.city).toBe("you");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");

    expect(await undoChange((result as { change: { id: string } }).change.id)).toEqual({ ok: true });
    const undone = await find("people-user-1", "Ben Kim");
    expect(undone.city).toBe("New York");
    expect(undone.fieldSources.city).toBeUndefined();
  });

  it("[ai] refuses an empty name, an unknown stage or firm, and a signed-out visitor", async () => {
    signedIn("people-user-2");
    const sarah = await find("people-user-2", "Sarah Chen");

    expect(await updatePersonField(sarah.id, "name", "   ")).toEqual({ ok: false, message: "A name is needed" });
    expect((await updatePersonField(sarah.id, "stage", "hired")).ok).toBe(false);
    expect((await updatePersonField(sarah.id, "firmId", "not-a-firm")).ok).toBe(false);
    expect((await updatePersonField(sarah.id, "ownerId" as never, "x")).ok).toBe(false);
    expect((await updatePersonField(sarah.id, "firmId", "laz")).ok).toBe(true);

    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await updatePersonField(sarah.id, "city", "Boston")).ok).toBe(false);
    expect((await loadPerson(sarah.id)).ok).toBe(false);
  });

  it("[ai] another user's person can't be edited, merged or opened", async () => {
    signedIn("people-user-3");
    const theirs = await find("people-user-3", "Ben Kim");
    const theirJordan = await find("people-user-3", "Jordan Lee");

    signedIn("people-user-4");
    const mine = await find("people-user-4", "Ben Kim");
    expect((await updatePersonField(theirs.id, "city", "Boston")).ok).toBe(false);
    expect((await mergePeople(mine.id, theirs.id)).ok).toBe(false);
    expect((await setPersonIntroducers(mine.id, [theirJordan.id])).ok).toBe(false);
    expect((await loadPerson(theirs.id)).ok).toBe(false);
    expect((await find("people-user-3", "Ben Kim")).city).toBe("New York");
  });

  it("[ai] sets introducers and loads the chain", async () => {
    signedIn("people-user-5");
    const [priya, sarah] = [await find("people-user-5", "Priya Shah"), await find("people-user-5", "Sarah Chen")];
    const jordan = await find("people-user-5", "Jordan Lee");

    expect((await setPersonIntroducers(priya.id, [jordan.id, sarah.id])).ok).toBe(true);
    expect((await find("people-user-5", "Priya Shah")).introducedBy.map((i) => i.name)).toEqual(["Jordan Lee", "Sarah Chen"]);

    const loaded = await loadPerson(priya.id);
    expect(loaded.ok && loaded.chain.chain.map((c) => c.name)).toEqual(["Jordan Lee", "Priya Shah"]);
    expect(loaded.ok && loaded.history.notes.length).toBe(1);
  });
});
