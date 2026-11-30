// The one place the page gets its Db. Today it's the in-memory stand-in (one per signed-in user,
// lost on server restart). When Ausdin's Db lands, swap the body of getDbFor() for it; nothing
// else on the page has to change.

import { todayISO } from "@/lib/clock";
import { createStandInDb, type StandInDb } from "@/lib/demo/standin-db";
import type { DbPreview, UserId } from "@/lib/ui/contract-preview";

const standIns = new Map<UserId, StandInDb>();

export function getDbFor(userId: UserId): DbPreview {
  let db = standIns.get(userId);
  if (!db) {
    db = createStandInDb(userId, todayISO());
    standIns.set(userId, db);
  }
  return db;
}
