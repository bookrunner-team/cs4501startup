import type { ISODate } from "@/lib/contracts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function partsIn(now: Date, timeZone: string | undefined) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = Object.fromEntries(format.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// The calendar day it is for the user right now. A note written at 11pm in Virginia counts as that
// day, not tomorrow in UTC. Pass `now` and `timeZone` in tests; leave them out in the browser.
export function todayISO(now: Date = new Date(), timeZone?: string): ISODate {
  try {
    return partsIn(now, timeZone);
  } catch {
    return partsIn(now, undefined);
  }
}

function parse(date: ISODate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return parse(value).toISOString().slice(0, 10) === value;
}

export function addDaysISO(date: ISODate, days: number): ISODate {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// "Mon, Nov 30"
export function formatDay(date: ISODate): string {
  const d = parse(date);
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// Fake-AI mode replays recorded answers keyed by the note and the day it was written, so a demo
// note only works on its recorded day ("ping Ben Kim after Thanksgiving" was recorded on Mon, Nov 23).
// Set BOOKRUNNER_TODAY=2026-11-23 in .env.local to pin "today" while developing. Production
// builds always ignore it.
export function pinnedToday(env: Record<string, string | undefined> = process.env): ISODate | null {
  if (env.NODE_ENV === "production") return null;
  const value = env.BOOKRUNNER_TODAY?.trim();
  return value && isISODate(value) ? value : null;
}
