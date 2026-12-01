// Today's list logic, kept out of the component so it reads and tests on its own.

import type { Change, ISODate, Task, TaskKind } from "@/lib/contracts";
import { formatDay, todayISO } from "@/lib/clock";

export type TaskStatusResult = { ok: true; change: Change } | { ok: false; message: string };

export type TaskAction = { label: string; kind: "draft"; draftKind: "thank_you" | "bump" } | { label: string; kind: "brief" } | null;

// One action per row, by task kind. add_notes has none here; the missing-notes card covers it.
export function actionFor(kind: TaskKind): TaskAction {
  switch (kind) {
    case "thank_you":
      return { label: "Write it for me", kind: "draft", draftKind: "thank_you" };
    case "follow_up":
    case "reach_out":
      return { label: "Draft bump", kind: "draft", draftKind: "bump" };
    case "chat":
      return { label: "Open brief", kind: "brief" };
    default:
      return null;
  }
}

// The local calendar day a done task was finished on.
const doneDay = (t: Task) => (t.doneAt ? todayISO(new Date(t.doneAt)) : null);

// Open tasks due today or earlier, plus the ones finished today or ticked on this visit (`keep`),
// so a tick stays visible with Undo. A task with no date is never due, so it never shows as
// overdue. Oldest due date first.
export function todaysTasks(tasks: Task[], today: ISODate, keep: ReadonlySet<string> = new Set()): Task[] {
  return tasks
    .filter((t) => t.due !== null && t.due <= today && (t.status === "open" || keep.has(t.id) || doneDay(t) === today))
    .sort((a, b) => a.due!.localeCompare(b.due!) || a.label.localeCompare(b.label));
}

export function dueLine(due: ISODate, today: ISODate): string {
  return due === today ? "Due today" : `Overdue since ${formatDay(due)}`;
}

// "11:20 AM", built by hand so every browser shows the same thing.
export function clockTime(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
