"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import type { ImportedPerson } from "@/lib/contracts";
import { loadExcelExportData, type ExcelExportData } from "@/lib/excel/export";
import type { ChangeResult } from "@/lib/ui/people";
import { getDbFor, rememberChange } from "./db";

const MAX_IMPORT_ROWS = 2_000;
const text = (v: unknown, max: number) => v === null || (typeof v === "string" && v.length <= max);
const isRow = (r: unknown): r is ImportedPerson => {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  return (
    typeof o.name === "string" && o.name.length <= 100 &&
    text(o.title, 100) && text(o.firmText, 100) && text(o.group, 100) && text(o.city, 100) &&
    text(o.introducedByName, 100) && text(o.lastTouch, 10) && text(o.notes, 5_000) &&
    typeof o.sourceRow === "number"
  );
};

// Katie's Excel import, saved for the signed-in user as one undoable change.
export async function importPeople(rows: ImportedPerson[]): Promise<ChangeResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "You're signed out. Sign in again to import." };
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_IMPORT_ROWS || !rows.every(isRow)) {
    return { ok: false, message: "Couldn't import that file. Try again." };
  }
  try {
    const change = await getDbFor(user).saveImport(rows);
    await rememberChange(user.id, change.id);
    revalidatePath("/");
    return { ok: true, change };
  } catch {
    return { ok: false, message: "Couldn't import that file. Try again." };
  }
}

// Katie's "Delete my data" button. Throws on failure so her button shows its own error.
export async function deleteMyData(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) throw new Error("Signed out");
  await getDbFor(user).deleteMyData();
}

// Katie's "Download everything as Excel": this user's people, tasks, intro links and firm names.
// Throws on failure so her button shows its own message.
export async function loadExportData(): Promise<ExcelExportData> {
  const user = await getCurrentUser();
  if (!user) throw new Error("You're signed out. Sign in again to download.");
  return loadExcelExportData(getDbFor(user));
}
