import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { getDbFor } from "./db";
import { logQuickChat } from "./quick-log";

const benOf = async (userId: string) => (await getDbFor(userId).listPeople()).find((p) => p.name === "Ben Kim")!.id;
const inputFor = async (userId: string) => ({ personId: await benOf(userId), rating: "great" as const, actions: ["thank_you" as const], writtenOn: "2026-11-29" });

afterEach(() => vi.clearAllMocks());

describe("quick log action", () => {
  it("[ai] refuses a signed-out caller and writes nothing", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect(await logQuickChat(await inputFor("action-user-c"))).toEqual({ ok: false, message: "You're signed out. Sign in again to log this." });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("[ai] refreshes the page data after a successful log only", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "action-user-c", email: null, name: null, avatarUrl: null });
    const input = await inputFor("action-user-c");
    await logQuickChat({ ...input, personId: "nobody" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    await logQuickChat(input);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
  });

  it("[ai] saves into the signed-in user's own data only", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "action-user-a", email: null, name: null, avatarUrl: null });
    const before = (await getDbFor("action-user-b").listTasks()).length;

    const input = await inputFor("action-user-a");
    const result = await logQuickChat(input);

    expect(result.ok).toBe(true);
    const mine = await getDbFor("action-user-a").listTasks();
    expect(mine.some((t) => t.personId === input.personId && t.kind === "thank_you" && t.due === "2026-11-30")).toBe(true);
    expect((await getDbFor("action-user-b").listTasks()).length).toBe(before);
  });
});
