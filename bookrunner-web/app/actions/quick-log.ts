"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import { saveQuickLog, type QuickLogInput, type QuickLogResult } from "@/lib/ui/quick-log";
import { getDbFor, rememberChange } from "./db";

// The one-tap log. The user comes from the session, never from the page.
export async function logQuickChat(input: QuickLogInput): Promise<QuickLogResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "You're signed out. Sign in again to log this." };
  const result = await saveQuickLog(getDbFor(user), input);
  // Re-render the page so its people and tasks include what was just saved.
  if (result.ok) {
    if (result.change) await rememberChange(user.id, result.change.id);
    revalidatePath("/");
  }
  return result;
}
