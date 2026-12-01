// Checks that a suggestion sent back from the browser has the exact shape in lib/contracts.ts
// (section 6) before it reaches the Db. The review step sends suggestions it got from the AI step,
// but anything from the browser can be edited, so every field is checked here.

import type { Suggestion } from "@/lib/contracts";
import { isISODate } from "@/lib/clock";
import { MAX_NOTE_CHARS } from "@/lib/limits";

const TASK_KINDS = new Set(["thank_you", "follow_up", "reach_out", "chat", "add_notes"]);
const STAGES = new Set(["to_reach", "emailed", "chat_booked", "chatted", "introduced_you"]);
const STATES = new Set(["ready", "needs_answer", "suggested_not_added"]);
const SHORT = 200;

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = SHORT): v is string => typeof v === "string" && v.length <= max;
const filled = (v: unknown, max = SHORT): v is string => str(v, max) && v.trim().length > 0;
const quoted = (v: unknown, max = SHORT, values?: Set<string>): boolean =>
  isObject(v) && filled(v.value, max) && (!values || values.has(v.value)) && (v.quote === null || str(v.quote, MAX_NOTE_CHARS));
const optionalQuoted = (v: unknown, values?: Set<string>) => v === undefined || quoted(v, SHORT, values);
const ref = (v: unknown): boolean =>
  isObject(v) && (("existingId" in v && filled(v.existingId) && str(v.quote, MAX_NOTE_CHARS)) || ("newName" in v && quoted(v.newName)));
const personFields = (v: unknown): boolean =>
  isObject(v) && optionalQuoted(v.title) && optionalQuoted(v.firm) && optionalQuoted(v.group) && optionalQuoted(v.city) && optionalQuoted(v.stage, STAGES);
const firmId = (v: unknown) => v === null || filled(v);
const due = (v: unknown) => v === null || isISODate(v);

export function isSuggestionShape(v: unknown): v is Suggestion {
  if (!isObject(v) || !filled(v.id) || !STATES.has(v.state as string)) return false;
  switch (v.kind) {
    case "new_person":
      return quoted(v.name) && personFields(v) && firmId(v.firmId);
    case "update_person":
      return ref(v.person) && personFields(v.set) && (v.firmId === undefined || firmId(v.firmId));
    case "new_task":
      return ref(v.person) && TASK_KINDS.has(v.taskKind as string) && filled(v.label) && (v.duePhrase === null || quoted(v.duePhrase)) && due(v.due);
    case "update_task":
      return filled(v.taskId) && ref(v.person) && quoted(v.duePhrase) && due(v.due);
    case "close_task":
      return filled(v.taskId) && ref(v.person) && quoted(v.evidence, MAX_NOTE_CHARS);
    case "new_intro":
      return ref(v.from) && ref(v.to) && quoted(v.evidence, MAX_NOTE_CHARS);
    case "timeline":
      return ref(v.person) && quoted(v.text, MAX_NOTE_CHARS);
    default:
      return false;
  }
}

// Every person id, task id and firm id a suggestion points at.
export function idsIn(s: Suggestion): { people: string[]; tasks: string[]; firms: string[] } {
  const refs = s.kind === "new_person" ? [] : s.kind === "new_intro" ? [s.from, s.to] : [s.person];
  return {
    people: refs.flatMap((r) => ("existingId" in r ? [r.existingId] : [])),
    tasks: s.kind === "update_task" || s.kind === "close_task" ? [s.taskId] : [],
    firms: (s.kind === "new_person" || s.kind === "update_person") && s.firmId ? [s.firmId] : [],
  };
}
