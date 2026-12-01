import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/app/(auth)/_lib/supabase-server", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { getDbFor } from "./db";
import { setTaskStatus } from "./tasks";

const signedIn = (id: string) => mocks.getCurrentUser.mockResolvedValue({ id, email: null, name: null, avatarUrl: null });
const benTask = async (userId: string) => (await getDbFor(userId).listTasks()).find((t) => t.label === "Follow up with Ben Kim")!;

afterEach(() => vi.clearAllMocks());

describe("task actions", () => {
  it("[ai] marks a task done and reopens it through Db.setTaskStatus", async () => {
    signedIn("tasks-user-1");
    const t = await benTask("tasks-user-1");

    const done = await setTaskStatus(t.id, "done");
    expect(done.ok).toBe(true);
    const saved = await benTask("tasks-user-1");
    expect(saved.status).toBe("done");
    expect(saved.doneAt).not.toBeNull();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");

    expect((await setTaskStatus(t.id, "open")).ok).toBe(true);
    expect((await benTask("tasks-user-1")).status).toBe("open");
  });

  it("[ai] refuses a signed-out visitor, a bad status, and another user's task", async () => {
    signedIn("tasks-user-2");
    const theirs = await benTask("tasks-user-2");

    mocks.getCurrentUser.mockResolvedValue(null);
    expect(await setTaskStatus(theirs.id, "done")).toEqual({ ok: false, message: "You're signed out. Sign in again to do that." });

    signedIn("tasks-user-3");
    expect((await setTaskStatus(theirs.id, "done")).ok).toBe(false);
    expect((await setTaskStatus(theirs.id, "finished" as never)).ok).toBe(false);
    expect((await benTask("tasks-user-2")).status).toBe("open");
  });
});
