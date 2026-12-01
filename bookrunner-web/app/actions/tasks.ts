"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import type { Task } from "@/lib/contracts";
import type { TaskStatusResult } from "@/lib/ui/today";
import { getDbFor, rememberChange } from "./db";

// Tapping the circle on Today (done) and its Undo (open). The user comes from the session; the
// Db refuses a task that isn't theirs.
export async function setTaskStatus(taskId: string, status: Task["status"]): Promise<TaskStatusResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "You're signed out. Sign in again to do that." };
  if (typeof taskId !== "string" || !taskId || (status !== "open" && status !== "done")) {
    return { ok: false, message: "Couldn't update that task. Try again." };
  }
  try {
    const change = await getDbFor(user).setTaskStatus(taskId, status);
    await rememberChange(user.id, change.id);
    revalidatePath("/");
    return { ok: true, change };
  } catch {
    return { ok: false, message: "Couldn't update that task. Try again." };
  }
}
