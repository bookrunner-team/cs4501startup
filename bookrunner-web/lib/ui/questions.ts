// The right column: quick questions and the missing-notes nudge.
//
// The contract has no stored questions yet (no Db.listQuestions), so these come from gaps already in
// the saved data. Each one is answered through Db.updateField, and the card goes away because the gap
// is gone. They use the QuickQuestion shape, so stored questions can be added here later.

import type { Firm, Id, ISODate, Note, Person, PersonField, QuickQuestion, Task } from "@/lib/contracts";

export const MAX_QUESTION_CARDS = 3;
// A booked chat with no news for this long gets "Did it happen?".
export const CHAT_CHECK_DAYS = 7;

export type LeftoverQuestion = QuickQuestion & {
  personId: Id;
  field: PersonField;
  input: "options" | "last_name" | "firm";
};

function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const firstName = (name: string) => name.trim().split(/\s+/)[0];

export function leftoverQuestions(people: Person[], today: ISODate, dismissed: ReadonlySet<string> = new Set()): LeftoverQuestion[] {
  const live = people.filter((p) => p.removedAt === null);
  const base = { suggestionId: null, quote: null, blocksSaving: false } as const;
  const chats: LeftoverQuestion[] = live
    .filter((p) => p.stage === "chat_booked" && p.lastTouch !== null && daysBetween(p.lastTouch, today) >= CHAT_CHECK_DAYS)
    .map((p) => ({
      ...base,
      id: `chat:${p.id}`,
      kind: "other",
      prompt: `Did your chat with ${p.name} happen?`,
      options: [
        { label: "Yes, we talked", value: "chatted" },
        { label: "Not yet", value: "" },
      ],
      defaultValue: null,
      personId: p.id,
      field: "stage",
      input: "options",
    }));
  const names: LeftoverQuestion[] = live
    .filter((p) => p.firstNameOnly)
    .map((p) => ({ ...base, id: `name:${p.id}`, kind: "name", prompt: `What's ${firstName(p.name)}'s last name?`, options: [], defaultValue: null, personId: p.id, field: "name", input: "last_name" }));
  const firms: LeftoverQuestion[] = live
    .filter((p) => p.firmId === null && !p.firstNameOnly)
    .map((p) => ({ ...base, id: `firm:${p.id}`, kind: "which_firm", prompt: `Which firm is ${p.name} at?`, options: [], defaultValue: null, personId: p.id, field: "firmId", input: "firm" }));
  return [...chats, ...names, ...firms].filter((q) => !dismissed.has(q.id)).slice(0, MAX_QUESTION_CARDS);
}

// "Ortiz" -> "Dana Ortiz"; a full name typed in is kept as it is.
export function withLastName(person: Pick<Person, "name">, answer: string): string {
  const typed = answer.replace(/\s+/g, " ").trim();
  if (!typed) return "";
  const first = firstName(person.name);
  return typed.toLowerCase().startsWith(`${first.toLowerCase()} `) ? typed : `${first} ${typed}`;
}

export function firmOptions(firms: Pick<Firm, "id" | "name">[]): { value: string; label: string }[] {
  return [...firms].sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ value: f.id, label: f.name }));
}

// People at stage "chatted" with no saved note. Works on any Db through getHistory, so the server
// page and the tests share it.
export async function peopleMissingNotes(people: Person[], getHistory: (personId: Id) => Promise<{ notes: Note[]; tasks: Task[] }>): Promise<Id[]> {
  const chatted = people.filter((p) => p.stage === "chatted" && p.removedAt === null);
  const histories = await Promise.all(chatted.map((p) => getHistory(p.id).catch(() => null)));
  return chatted.filter((_, i) => histories[i] !== null && !histories[i]!.notes.some((n) => n.status === "saved")).map((p) => p.id);
}

// "chatted 2 days ago" / "chatted today" / "chatted" when the day isn't known.
export function chattedWhen(lastTouch: ISODate | null, today: ISODate): string {
  if (!lastTouch) return "chatted";
  const days = daysBetween(lastTouch, today);
  if (days <= 0) return "chatted today";
  if (days === 1) return "chatted yesterday";
  return `chatted ${days} days ago`;
}
