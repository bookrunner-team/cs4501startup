"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import type { Suggestion } from "@/lib/contracts";
import { isISODate } from "@/lib/clock";
import { MAX_NOTE_CHARS } from "@/lib/limits";
import type { NewFirm, SaveReviewInput, SaveReviewResult, UndoResult } from "@/lib/ui/review";
import { forgetChange, getDbFor, isLatestChange, rememberChange } from "./db";
import { idsIn, isSuggestionShape } from "./suggestion-shape";

const MAX_ITEMS = 50;
const MAX_NEW_FIRMS = 10;
const COULDNT_SAVE = "Couldn't save that. Try again.";
const COULDNT_UNDO = "Couldn't undo that. It may already be undone.";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// The request comes from the browser, so its whole shape is checked before anything reaches the Db.
function valid(input: unknown): input is SaveReviewInput {
  if (!isObject(input)) return false;
  const { noteText, source, writtenOn, accepted, answers, newFirms } = input;
  return (
    typeof noteText === "string" &&
    noteText.trim().length > 0 &&
    noteText.length <= MAX_NOTE_CHARS &&
    (source === "typed" || source === "voice") &&
    isISODate(writtenOn) &&
    Array.isArray(accepted) &&
    accepted.length <= MAX_ITEMS &&
    accepted.every(isSuggestionShape) &&
    new Set(accepted.map((s) => s.id)).size === accepted.length &&
    isObject(answers) &&
    Object.keys(answers).length <= MAX_ITEMS &&
    Object.values(answers).every((a) => typeof a === "string" && a.length <= 200) &&
    (newFirms === undefined ||
      (Array.isArray(newFirms) &&
        newFirms.length <= MAX_NEW_FIRMS &&
        newFirms.every((f) => isObject(f) && typeof f.suggestionId === "string" && typeof f.name === "string" && f.name.trim().length > 0 && f.name.length <= 100)))
  );
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// Save from the review step: the note, then only the suggestions the student kept, as one
// undoable change. The user always comes from the session, never from the page.
export async function saveReview(input: SaveReviewInput): Promise<SaveReviewResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "You're signed out. Sign in again to save this." };
  if (!valid(input)) return { ok: false, message: COULDNT_SAVE };

  try {
    const db = getDbFor(user);
    const [people, tasks, firms] = await Promise.all([db.listPeople(), db.listTasks(), db.listFirms()]);

    // Every person, task and firm must already be this user's. Checked before writing anything,
    // because a Db that fails halfway can leave part of a save behind.
    const known = { people: new Set(people.map((p) => p.id)), tasks: new Set(tasks.map((t) => t.id)), firms: new Set(firms.map((f) => f.id)) };
    const newFirms: NewFirm[] = input.newFirms ?? [];
    const byId = new Map(input.accepted.map((s) => [s.id, s]));
    for (const s of input.accepted) {
      const ids = idsIn(s);
      if (!ids.people.every((id) => known.people.has(id)) || !ids.tasks.every((id) => known.tasks.has(id)) || !ids.firms.every((id) => known.firms.has(id))) {
        return { ok: false, message: COULDNT_SAVE };
      }
    }
    if (!newFirms.every((f) => ["new_person", "update_person"].includes(byId.get(f.suggestionId)?.kind ?? ""))) return { ok: false, message: COULDNT_SAVE };

    // "Yes, add it": create the firm (or reuse one this user already has by that name) and point
    // the item at it. lib/ai/questions.ts leaves this to the page.
    const accepted: Suggestion[] = [...input.accepted];
    for (const f of newFirms) {
      const firm = firms.find((x) => norm(x.name) === norm(f.name)) ?? (await db.addFirm({ name: f.name.trim(), kind: "other", aliases: [], groups: [] }));
      firms.push(firm);
      const i = accepted.findIndex((s) => s.id === f.suggestionId);
      accepted[i] = { ...accepted[i], firmId: firm.id } as Suggestion;
    }

    const note = await db.saveDraftNote({ text: input.noteText, source: input.source, quickLog: null, writtenOn: input.writtenOn, personId: null });
    const change = await db.saveReviewedNote(note.id, accepted, input.answers);
    await rememberChange(user.id, change.id);
    revalidatePath("/");
    return { ok: true, change };
  } catch {
    // The note text never goes to the log.
    return { ok: false, message: COULDNT_SAVE };
  }
}

export async function undoChange(changeId: string): Promise<UndoResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "You're signed out. Sign in again to undo." };
  if (typeof changeId !== "string" || !changeId) return { ok: false, message: COULDNT_UNDO };
  if (!(await isLatestChange(user.id, changeId))) {
    return { ok: false, message: "Only your latest change can be undone." };
  }
  try {
    await getDbFor(user).undo(changeId);
    await forgetChange(user.id);
    revalidatePath("/");
    return { ok: true };
  } catch {
    return { ok: false, message: COULDNT_UNDO };
  }
}
