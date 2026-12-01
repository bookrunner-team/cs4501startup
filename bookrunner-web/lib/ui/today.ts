// Today's list logic, kept out of the component so it reads and tests on its own.

import type { Change, ISODate, Task, TaskKind } from "@/lib/contracts";
import { addDaysISO, formatDay, todayISO } from "@/lib/clock";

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

// The tabs at the top of the Today card. Today includes anything overdue; the others look ahead
// from tomorrow, so "Next week" is the next 7 days and "This month" runs to the end of the month.
export type Range = "today" | "tomorrow" | "week" | "month";
export const RANGES: { id: Range; label: string; empty: string }[] = [
  { id: "today", label: "Today", empty: "Nothing due today." },
  { id: "tomorrow", label: "Tomorrow", empty: "Nothing due tomorrow." },
  { id: "week", label: "Next week", empty: "Nothing due in the next 7 days." },
  { id: "month", label: "This month", empty: "Nothing else due this month." },
];

export function lastDayOfMonth(date: ISODate): ISODate {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// First and last due date a tab shows (inclusive). `from: null` means no lower limit (overdue).
export function rangeBounds(range: Range, today: ISODate): { from: ISODate | null; to: ISODate } {
  const tomorrow = addDaysISO(today, 1);
  switch (range) {
    case "today":
      return { from: null, to: today };
    case "tomorrow":
      return { from: tomorrow, to: tomorrow };
    case "week":
      return { from: tomorrow, to: addDaysISO(today, 7) };
    case "month":
      return { from: tomorrow, to: lastDayOfMonth(today) };
  }
}

// Open tasks due in the tab's window, plus ones ticked on this visit (`keep`) so a tick stays
// visible with Undo, and, on Today, ones finished today. A task with no date is never due, so it
// never shows as overdue. Oldest due date first.
export function tasksInRange(tasks: Task[], range: Range, today: ISODate, keep: ReadonlySet<string> = new Set()): Task[] {
  const { from, to } = rangeBounds(range, today);
  return tasks
    .filter((t) => t.due !== null && (from === null || t.due >= from) && t.due <= to)
    .filter((t) => t.status === "open" || keep.has(t.id) || (range === "today" && doneDay(t) === today))
    .sort((a, b) => a.due!.localeCompare(b.due!) || a.label.localeCompare(b.label));
}

// Open tasks due today or earlier, plus the ones finished today or ticked on this visit.
export function todaysTasks(tasks: Task[], today: ISODate, keep: ReadonlySet<string> = new Set()): Task[] {
  return tasksInRange(tasks, "today", today, keep);
}

export function dueLine(due: ISODate, today: ISODate): string {
  if (due === today) return "Due today";
  if (due < today) return `Overdue since ${formatDay(due)}`;
  if (due === addDaysISO(today, 1)) return "Due tomorrow";
  return `Due ${formatDay(due)}`;
}

// ── Calendar ──────────────────────────────────────────────────────────────
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// "2026-12" -> "December 2026"
export function monthTitle(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// "2026-12" + 1 -> "2027-01"
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

// The weeks shown for a month, Sunday first, padded with the days before and after it.
export function monthGrid(month: string): ISODate[][] {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const start = addDaysISO(first, -new Date(Date.UTC(y, m - 1, 1)).getUTCDay());
  const last = lastDayOfMonth(first);
  const weeks: ISODate[][] = [];
  for (let day = start; day <= last; ) {
    const week: ISODate[] = [];
    for (let i = 0; i < 7; i++, day = addDaysISO(day, 1)) week.push(day);
    weeks.push(week);
  }
  return weeks;
}

// Dated tasks by due day, open ones first, for the calendar. Open, done on any day, all shown.
export function tasksByDay(tasks: Task[]): Map<ISODate, Task[]> {
  const byDay = new Map<ISODate, Task[]>();
  for (const t of tasks) {
    if (t.due === null) continue;
    byDay.set(t.due, [...(byDay.get(t.due) ?? []), t]);
  }
  for (const list of byDay.values()) list.sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.label.localeCompare(b.label));
  return byDay;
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
