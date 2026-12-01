import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { getDbFor } from "./db";
import { deleteMyData, importPeople, loadExportData } from "./account";

const signedIn = (id: string) => mocks.getCurrentUser.mockResolvedValue({ id, email: null, name: null, avatarUrl: null });
const row = { name: "Sam Park", title: "Analyst", firmText: "Evercore", group: "M&A", city: null, introducedByName: "Jordan", lastTouch: "2026-11-02", notes: null, sourceRow: 2 };

afterEach(() => vi.clearAllMocks());

describe("account actions", () => {
  it("[ai] imports rows for the signed-in user only", async () => {
    signedIn("account-user-1");
    const result = await importPeople([row]);
    expect(result.ok).toBe(true);
    const sam = (await getDbFor("account-user-1").listPeople()).find((p) => p.name === "Sam Park")!;
    expect(sam.introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
    expect((await getDbFor("account-user-2").listPeople()).some((p) => p.name === "Sam Park")).toBe(false);

    expect((await importPeople([{ ...row, name: 42 } as never])).ok).toBe(false);
    expect((await importPeople([])).ok).toBe(false);
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await importPeople([row])).ok).toBe(false);
  });

  it("[ai] delete my data removes only my rows, and refuses a signed-out visitor", async () => {
    signedIn("account-user-3");
    await getDbFor("account-user-4").listPeople(); // someone else, seeded
    await deleteMyData();
    expect(await getDbFor("account-user-3").listPeople()).toEqual([]);
    expect((await getDbFor("account-user-4").listPeople()).length).toBe(7);

    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(deleteMyData()).rejects.toThrow();
  });

  it("[ai] the Excel export loads only the signed-in user's data", async () => {
    signedIn("account-user-5");
    const ben = (await getDbFor("account-user-5").listPeople()).find((p) => p.name === "Ben Kim")!;
    await getDbFor("account-user-5").updateField(ben.id, "city", "Boston");

    const data = await loadExportData();
    expect(data.people.map((p) => p.name).sort()).toEqual(["Alex Rivera", "Ben Kim", "Dana Ortiz", "Jordan Lee", "Marcus Webb", "Priya Shah", "Sarah Chen"]);
    expect(data.people.find((p) => p.name === "Ben Kim")!.city).toBe("Boston");
    expect(data.people.every((p) => p.ownerId === "account-user-5")).toBe(true);

    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(loadExportData()).rejects.toThrow();
  });
});
