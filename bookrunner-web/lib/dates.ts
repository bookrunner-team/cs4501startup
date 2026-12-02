import type { ResolvedDate } from "./contracts";

// The demo runs on a fixed "today" so the mock data always lines up.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const TODAY = "2026-10-21";
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Stryker restore all

function parse(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

export function formatShort(date: string): string {
  const d = parse(date);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatLong(date: string): string {
  const d = parse(date);
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// ─── Today in the user's time zone ────────────────────────────────────────────
// TODAY above stays for the demo, tests and the benchmark, which need a fixed day.
// The live app uses todayIn(the user's time zone) instead.
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// ─── resolveDate: phrase → date, worked out in code, never by the model ───────
// Returns the date, the rule used and whether to ask the student to confirm.
// Vague, past or impossible phrases give no date and ask. Nothing is silently fixed.


// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const VAGUE = [
  "soon", "down the line", "closer to apps", "closer to recruiting", "sometime", "some time",
  "eventually", "at some point", "in a bit", "in a while", "when things calm down", "keep in touch",
];
// Stryker restore all

function weekday(date: string): number {
  return parse(date).getUTCDay();
}

function isoOf(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return toIso(d);
}

// The first `dow` (0 = Sunday) on or after `date`.
function onOrAfter(date: string, dow: number): string {
  return addDays(date, (dow - weekday(date) + 7) % 7);
}

function firstMondayOf(year: number, month: number): string {
  return onOrAfter(isoOf(year, month, 1)!, 1);
}

// The first Monday of the next time `month` comes round, counting from writtenOn.
function nextFirstMonday(month: number, writtenOn: string): string {
  const year = parse(writtenOn).getUTCFullYear();
  const thisYear = firstMondayOf(year, month);
  return thisYear >= writtenOn ? thisYear : firstMondayOf(year + 1, month);
}

// Thanksgiving is the fourth Thursday of November.
function thanksgiving(year: number): string {
  return addDays(onOrAfter(isoOf(year, 11, 1)!, 4), 21);
}

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w.length < 3) return -1;
  return MONTH_NAMES.findIndex((m) => m.startsWith(w));
}

function weekdayIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w.length < 3) return -1;
  return WEEKDAY_NAMES.findIndex((d) => d.startsWith(w));
}

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, "a couple": 2, "a couple of": 2, few: 3, "a few": 3 };
// Stryker restore all

function amount(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text);
  return NUMBER_WORDS[text] ?? null;
}

// An explicit day: "Nov 30", "on November 31st", "11/30", "10/4".
function explicitDate(phrase: string, writtenOn: string): ResolvedDate | null {
  const year = parse(writtenOn).getUTCFullYear();
  let month = -1;
  let day = -1;
  const named = phrase.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  const slashed = phrase.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (named && monthIndex(named[1]) >= 0) {
    month = monthIndex(named[1]) + 1;
    day = Number(named[2]);
  } else if (slashed) {
    month = Number(slashed[1]);
    day = Number(slashed[2]);
  } else {
    return null;
  }
  const date = isoOf(year, month, day);
  if (!date) return { date: null, rule: "impossible_date", ask: true };
  if (date < writtenOn) return { date: null, rule: "past_date", ask: true };
  return { date, rule: "explicit_date", ask: false };
}

export function resolveDate(phrase: string, writtenOn: string): ResolvedDate {
  const p = phrase.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
  if (!p) return { date: null, rule: "empty", ask: true };

  if (p === "later" || VAGUE.some((v) => p.includes(v))) return { date: null, rule: "vague", ask: true };

  // "in 2 wks", "in 10 days", "in a couple weeks", "in 3 months"
  // Also "follow up 2 wks" / "within 10 days" with a number and no "in" (B21), but not "2 weeks ago".
  const relative =
    p.match(/\b(?:in|within) (\d+|a couple of|a couple|a few|couple|few|an|a|one|two|three|four|five|six) ?(days?|d|weeks?|wks?|w|months?|mos?)\b/) ??
    p.match(/(?:^|\s)(\d+) ?(days?|weeks?|wks?|months?|mos?)\b(?!\s*(?:ago|before|earlier))/);
  if (relative) {
    const n = amount(relative[1]);
    const unit = relative[2];
    if (n !== null) {
      if (unit.startsWith("d")) return { date: addDays(writtenOn, n), rule: "relative_days", ask: false };
      if (unit.startsWith("w")) return { date: addDays(writtenOn, n * 7), rule: "relative_weeks", ask: false };
      const d = parse(writtenOn);
      const target = isoOf(d.getUTCFullYear(), d.getUTCMonth() + 1 + n, d.getUTCDate())
        ?? toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1 + n, 0))); // Jan 31 + 1 month = Feb 28
      return { date: target, rule: "relative_months", ask: false };
    }
  }

  if (/\btomorrow\b/.test(p)) return { date: addDays(writtenOn, 1), rule: "tomorrow", ask: false };
  if (/\btoday\b|\btonight\b|\basap\b|\bas soon as possible\b|\bright away\b|\bimmediately\b/.test(p)) return { date: writtenOn, rule: "today", ask: false };

  // "after Thanksgiving" = the Monday after (Nov 30 in 2026). Holidays are worth a check.
  if (/\bthanksgiving\b/.test(p)) {
    const year = parse(writtenOn).getUTCFullYear();
    let tg = thanksgiving(year);
    if (tg < writtenOn && !/\bafter\b/.test(p)) tg = thanksgiving(year + 1);
    const monday = addDays(tg, 4);
    const date = monday >= writtenOn ? monday : addDays(thanksgiving(year + 1), 4);
    return { date, rule: "monday_after_holiday", ask: true };
  }

  // "this week" = Friday of this week. Written on a weekend, the week is over: ask.
  if (/\bthis week\b|\bby end of week\b|\bby the end of the week\b|\beow\b/.test(p)) {
    const dow = weekday(writtenOn);
    if (dow === 0 || dow === 6) return { date: onOrAfter(writtenOn, 5), rule: "this_week_friday", ask: true };
    return { date: onOrAfter(writtenOn, 5), rule: "this_week_friday", ask: false };
  }

  // "next week" = Monday of next week.
  if (/\bnext week\b/.test(p)) return { date: onOrAfter(addDays(writtenOn, 1), 1), rule: "next_week_monday", ask: false };

  // "pre-app" = the first Monday of January (benchmark rule).
  if (/\bpre-?apps?\b/.test(p)) return { date: nextFirstMonday(1, writtenOn), rule: "first_monday_of_month", ask: false };

  // "next Friday": the first Friday after today. Written on a Friday it means a week out, which is worth a check.
  const nextDay = p.match(/\bnext ([a-z]+)\b/);
  if (nextDay && weekdayIndex(nextDay[1]) >= 0) {
    const dow = weekdayIndex(nextDay[1]);
    const sameDay = weekday(writtenOn) === dow;
    return { date: sameDay ? addDays(writtenOn, 7) : onOrAfter(addDays(writtenOn, 1), dow), rule: "next_weekday", ask: sameDay };
  }

  // An explicit day comes before a bare month name, so "Nov 31" is a date, not "in November".
  const explicit = explicitDate(p, writtenOn);
  if (explicit) return explicit;

  // "in jan", "january", "early march" = the first Monday of that month, next time it comes round.
  for (const word of p.split(/[^a-z]+/)) {
    const m = monthIndex(word);
    if (m >= 0 && (word.length >= 3) && !(word === "may" && !/\bin may\b|\bearly may\b|\bmay \d/.test(p))) {
      return { date: nextFirstMonday(m + 1, writtenOn), rule: "first_monday_of_month", ask: false };
    }
  }

  // "Friday", "on friday" = the next one after today.
  for (const word of p.split(/[^a-z]+/)) {
    const dow = weekdayIndex(word);
    if (dow >= 0 && word.length >= 3) return { date: onOrAfter(addDays(writtenOn, 1), dow), rule: "weekday", ask: false };
  }

  // "on the 20th", "the 3rd": that day this month, or next month if it has passed (scale C10).
  const ordinal = p.match(/\bthe (\d{1,2})(?:st|nd|rd|th)\b/);
  if (ordinal) {
    const day = Number(ordinal[1]);
    const [y, m] = writtenOn.split("-").map(Number);
    const thisMonth = isoOf(y, m, day);
    const next = m === 12 ? isoOf(y + 1, 1, day) : isoOf(y, m + 1, day);
    const date = thisMonth && thisMonth >= writtenOn ? thisMonth : next;
    if (date) return { date, rule: "day_of_month", ask: false };
  }

  return { date: null, rule: "unknown", ask: true };
}
