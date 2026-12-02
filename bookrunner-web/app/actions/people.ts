"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import type { Change, Db, PersonField } from "@/lib/contracts";
import { checkFieldValue, COULDNT_SAVE, type ChangeResult, type PersonDetailsResult } from "@/lib/ui/people";
import { getDbFor, rememberChange } from "./db";

const SIGNED_OUT = "You're signed out. Sign in again to do that.";
const MAX_INTRODUCERS = 10;
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100;

// Every change here is one undoable Change. The user always comes from the session; the Db refuses
// a person who isn't theirs.
async function change(run: (db: Db) => Promise<Change>): Promise<ChangeResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SIGNED_OUT };
  try {
    const result = await run(getDbFor(user));
    await rememberChange(user.id, result.id);
    revalidatePath("/");
    return { ok: true, change: result };
  } catch {
    return { ok: false, message: COULDNT_SAVE };
  }
}

// An edited cell in Everyone or the panel. Db.updateField marks the field "set by you".
export async function updatePersonField(personId: string, field: PersonField, value: unknown): Promise<ChangeResult> {
  if (!isId(personId)) return { ok: false, message: COULDNT_SAVE };
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SIGNED_OUT };
  let firms: { id: string }[] = [];
  try {
    if (field === "firmId") firms = await getDbFor(user).listFirms();
  } catch {
    return { ok: false, message: COULDNT_SAVE };
  }
  const checked = checkFieldValue(field, value, firms);
  if (!checked.ok) return checked;
  return change((db) => db.updateField(personId, field, checked.value));
}

export async function setPersonArchived(personId: string, archived: boolean): Promise<ChangeResult> {
  if (!isId(personId) || typeof archived !== "boolean") return { ok: false, message: COULDNT_SAVE };
  return change((db) => db.setPersonArchived(personId, archived));
}

// The "Came through" cell: introductions live only in IntroLink.
export async function setPersonIntroducers(personId: string, introducerIds: string[]): Promise<ChangeResult> {
  if (!isId(personId) || !Array.isArray(introducerIds) || introducerIds.length > MAX_INTRODUCERS || !introducerIds.every(isId)) {
    return { ok: false, message: COULDNT_SAVE };
  }
  return change((db) => db.setIntroducers(personId, [...new Set(introducerIds)]));
}

// "Same person as…?": keep one, fold the other into it.
export async function mergePeople(keepId: string, dropId: string): Promise<ChangeResult> {
  if (!isId(keepId) || !isId(dropId) || keepId === dropId) return { ok: false, message: COULDNT_SAVE };
  return change((db) => db.mergePeople(keepId, dropId));
}

// What the panel shows above and below the details: the chain, the branch and the history.
export async function loadPerson(personId: string): Promise<PersonDetailsResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SIGNED_OUT };
  if (!isId(personId)) return { ok: false, message: "Couldn't open that person." };
  try {
    const db = getDbFor(user);
    const [chain, history] = await Promise.all([db.getChain(personId), db.getHistory(personId)]);
    return { ok: true, chain, history };
  } catch {
    return { ok: false, message: "Couldn't open that person." };
  }
}
