// Everyone and the person panel: the logic behind them, kept out of the components so it reads and
// tests on its own. Shared by the server actions in app/actions/people.ts (input checks) and the page.

import type { Change, Firm, Id, IntroChain, Note, Person, PersonField, Stage, Task } from "@/lib/contracts";
import { formatDay } from "@/lib/clock";

export type ChangeResult = { ok: true; change: Change } | { ok: false; message: string };
export type PersonHistory = { notes: Note[]; tasks: Task[] };
export type PersonDetailsResult = { ok: true; chain: IntroChain; history: PersonHistory } | { ok: false; message: string };

export const NAME_NEEDED = "A name is needed";
export const COULDNT_SAVE = "Couldn't save that. Try again.";
export const REMOVED_PERSON = "Removed person";
export const MAX_CHAIN_STEPS = 10;
export const MAX_FIELD_CHARS = 100;

export const STAGES: { id: Stage; label: string }[] = [
  { id: "to_reach", label: "To reach" },
  { id: "emailed", label: "Emailed" },
  { id: "chat_booked", label: "Chat booked" },
  { id: "chatted", label: "Chatted" },
  { id: "introduced_you", label: "Introduced you" },
];
export const stageLabel = (s: Stage) => STAGES.find((x) => x.id === s)?.label ?? s;
export const isStage = (v: unknown): v is Stage => STAGES.some((s) => s.id === v);

export const FIELD_LABELS: Record<PersonField, string> = { name: "name", title: "title", firmId: "firm", group: "group", city: "city", stage: "stage" };
export const PERSON_FIELDS = Object.keys(FIELD_LABELS) as PersonField[];

// Checks and tidies a value from an edited cell. Returns the value to save, or the reason it's refused.
// Text fields save a blank as null; the name can never be blank.
export function checkFieldValue(
  field: PersonField,
  value: unknown,
  firms: Pick<Firm, "id">[],
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (!PERSON_FIELDS.includes(field)) return { ok: false, message: COULDNT_SAVE };
  if (field === "stage") return isStage(value) ? { ok: true, value } : { ok: false, message: COULDNT_SAVE };
  if (field === "firmId") {
    if (value === null || value === "") return { ok: true, value: null };
    return typeof value === "string" && firms.some((f) => f.id === value) ? { ok: true, value } : { ok: false, message: COULDNT_SAVE };
  }
  if (value !== null && typeof value !== "string") return { ok: false, message: COULDNT_SAVE };
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (text.length > MAX_FIELD_CHARS) return { ok: false, message: `Keep it under ${MAX_FIELD_CHARS} characters.` };
  if (field === "name") return text ? { ok: true, value: text } : { ok: false, message: NAME_NEEDED };
  return { ok: true, value: text || null };
}

// The "via" tag: the first introducer's first name, with "+1" (or more) when there are others.
// A removed introducer shows as "Removed person" and isn't a link.
export function viaTag(introducedBy: Person["introducedBy"]): { text: string; personId: Id | null } | null {
  if (introducedBy.length === 0) return null;
  const first = introducedBy[0];
  const name = first.removed ? REMOVED_PERSON : first.name.trim().split(/\s+/)[0];
  const more = introducedBy.length > 1 ? ` +${introducedBy.length - 1}` : "";
  return { text: `via ${name}${more}`, personId: first.removed ? null : first.personId };
}

// The person's next open task: earliest due date first, undated last.
export function nextStep(tasks: Task[], personId: Id): Task | null {
  const open = tasks.filter((t) => t.personId === personId && t.status === "open");
  open.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.label.localeCompare(b.label));
  return open[0] ?? null;
}

export function shortDay(date: string | null): string {
  return date ? formatDay(date).replace(/^\w+, /, "") : "—";
}

export function firmName(firms: Pick<Firm, "id" | "name">[], id: string | null): string | null {
  return id ? (firms.find((f) => f.id === id)?.name ?? null) : null;
}

// "Centerview · M&A", skipping blanks.
export function firmLine(person: Pick<Person, "firmId" | "group">, firms: Pick<Firm, "id" | "name">[]): string {
  return [firmName(firms, person.firmId), person.group].filter(Boolean).join(" · ");
}

// The steps above a person in the chain, nearest last. Walks up from the person, stops at a repeat
// (bad data can loop) and after MAX_CHAIN_STEPS. `cut` says something above was left out.
export function chainToShow(chain: IntroChain["chain"], personId: Id): { steps: IntroChain["chain"]; cut: boolean } {
  const above = chain[chain.length - 1]?.personId === personId ? chain.slice(0, -1) : chain;
  const steps: IntroChain["chain"] = [];
  const seen = new Set([personId]);
  for (let i = above.length - 1; i >= 0; i--) {
    if (steps.length === MAX_CHAIN_STEPS || seen.has(above[i].personId)) return { steps, cut: true };
    seen.add(above[i].personId);
    steps.unshift(above[i]);
  }
  return { steps, cut: false };
}

export type HistoryItem = { key: string; date: string; kind: "note" | "done"; text: string };

// Notes and finished tasks, newest first.
export function historyItems(history: PersonHistory): HistoryItem[] {
  const items: HistoryItem[] = [
    ...history.notes.filter((n) => n.status === "saved" || n.source === "quick_log").map((n) => ({ key: `n:${n.id}`, date: n.writtenOn, kind: "note" as const, text: n.text })),
    ...history.tasks.filter((t) => t.status === "done").map((t) => ({ key: `t:${t.id}`, date: (t.doneAt ?? "").slice(0, 10), kind: "done" as const, text: t.label })),
  ];
  return items.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

export function stageCounts(people: Pick<Person, "stage">[]): Record<Stage | "all", number> {
  const counts = { all: people.length } as Record<Stage | "all", number>;
  for (const s of STAGES) counts[s.id] = people.filter((p) => p.stage === s.id).length;
  return counts;
}
