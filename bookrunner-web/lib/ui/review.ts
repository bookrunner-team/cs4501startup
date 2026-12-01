// The review step's logic, kept out of the component so it can be read and tested on its own.
//
// What the student sees after Save: each suggestion as one line, its quotes highlighted in the
// note, at most 3 questions with the best guess pre-selected, and "Suggested, not added" items
// that are saved only if the student taps Add. Answers are applied with applyAnswers (code,
// no AI call). Only questions with blocksSaving need a tap before Save works.

import type { Change, Firm, Id, ISODate, Person, PersonRef, QuickQuestion, Stage, Suggestion, Task } from "@/lib/contracts";
import { MAX_QUESTIONS_PER_NOTE } from "@/lib/contracts";
import { applyAnswers } from "@/lib/ai/questions";
import { formatDay } from "@/lib/clock";
import type { ReviewResult } from "./analyze-client";

// ── what the page sends to the server when the review is saved ──────────────

export interface SaveReviewInput {
  noteText: string;
  source: "typed" | "voice";
  writtenOn: ISODate;
  accepted: Suggestion[];
  answers: Record<Id, string>;
  newFirms?: NewFirm[]; // firms the student said "Yes, add it" to; created on save
}
export interface NewFirm {
  suggestionId: Id;
  name: string;
}
export type SaveReviewResult = { ok: true; change: Change } | { ok: false; message: string };
export type UndoResult = { ok: true } | { ok: false; message: string };

// ── quotes and highlights ───────────────────────────────────────────────────

// Every quote a suggestion carries: each Quoted value and each PersonRef ("Ben", "after Thanksgiving").
export function quotesOf(s: Suggestion): string[] {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const obj = value as Record<string, unknown>;
    if ("quote" in obj && ("value" in obj || "existingId" in obj)) {
      if (typeof obj.quote === "string" && obj.quote.trim()) out.push(obj.quote);
      return;
    }
    for (const [key, child] of Object.entries(obj)) if (key !== "check") walk(child);
  };
  walk(s);
  return [...new Set(out)];
}

// Where a quote sits in the note, ignoring case and spacing (the same rule the code check uses).
// A whole-word match wins, so "Al" finds "Al" and not the start of "Also"; otherwise the first match.
export function locateQuote(note: string, quote: string): { start: number; end: number } | null {
  const wanted = quote.toLowerCase().replace(/\s+/g, " ").trim();
  if (!wanted) return null;
  let flat = "";
  const at: number[] = []; // flat index -> note index
  const width: number[] = []; // flat index -> length of the note character it came from
  for (let i = 0; i < note.length; ) {
    const ch = String.fromCodePoint(note.codePointAt(i)!);
    if (/\s/.test(ch)) {
      if (!flat.endsWith(" ")) {
        flat += " ";
        at.push(i);
        width.push(ch.length);
      }
    } else {
      // Some letters get longer in lowercase ("İ" → "i̇"); every piece maps back to the same character.
      for (const unit of ch.toLowerCase()) {
        for (let k = 0; k < unit.length; k++) {
          at.push(i);
          width.push(ch.length);
        }
        flat += unit;
      }
    }
    i += ch.length;
  }
  const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  let first = -1;
  for (let from = flat.indexOf(wanted); from >= 0; from = flat.indexOf(wanted, from + 1)) {
    if (first < 0) first = from;
    const before = flat[from - 1];
    const after = flat[from + wanted.length];
    const startsWord = !isWordChar(wanted[0]) || !isWordChar(before);
    const endsWord = !isWordChar(wanted[wanted.length - 1]) || !isWordChar(after);
    if (startsWord && endsWord) {
      first = from;
      break;
    }
  }
  if (first < 0) return null;
  const last = first + wanted.length - 1;
  return { start: at[first], end: at[last] + width[last] };
}

export interface Segment {
  text: string;
  ids: Id[]; // the suggestions whose quotes cover this piece of the note
}

// The note cut into pieces, each tagged with the suggestions that quote it. Pieces next to each
// other with the same suggestions are joined, so "via Jordan" is one highlight, not two.
export function highlightSegments(note: string, suggestions: Suggestion[]): Segment[] {
  const ranges = suggestions.flatMap((s) =>
    quotesOf(s)
      .map((q) => locateQuote(note, q))
      .filter((r): r is { start: number; end: number } => r !== null)
      .map((r) => ({ ...r, id: s.id })),
  );
  const cuts = [...new Set([0, note.length, ...ranges.flatMap((r) => [r.start, r.end])])].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    if (from === to) continue;
    const ids = [...new Set(ranges.filter((r) => r.start <= from && r.end >= to).map((r) => r.id))];
    const last = out[out.length - 1];
    if (last && last.ids.join(" ") === ids.join(" ")) last.text += note.slice(from, to);
    else out.push({ text: note.slice(from, to), ids });
  }
  return out;
}

// ── one line per suggestion ─────────────────────────────────────────────────

const STAGE_LABEL: Record<Stage, string> = {
  to_reach: "To reach",
  emailed: "Emailed",
  chat_booked: "Chat booked",
  chatted: "Chatted",
  introduced_you: "Introduced you",
};

export interface LineContext {
  people: Pick<Person, "id" | "name">[];
  tasks: Pick<Task, "id" | "label">[];
  firms: Pick<Firm, "id" | "name">[];
}

export function describeSuggestion(s: Suggestion, ctx: LineContext): string {
  const who = (ref: PersonRef) =>
    "existingId" in ref ? ctx.people.find((p) => p.id === ref.existingId)?.name ?? ref.quote : ref.newName.value;
  const firm = (id: string | null | undefined, written?: { value: string }) =>
    (id ? ctx.firms.find((f) => f.id === id)?.name : undefined) ?? written?.value;
  const task = (id: Id) => ctx.tasks.find((t) => t.id === id)?.label ?? "a task";
  const day = (d: ISODate | null) => (d ? formatDay(d) : "no date");

  switch (s.kind) {
    case "new_person":
      return `New person: ${[s.name.value, s.title?.value, firm(s.firmId, s.firm), s.group?.value, s.city?.value].filter(Boolean).join(", ")}`;
    case "update_person": {
      const parts = [
        s.set.title && `title ${s.set.title.value}`,
        s.set.firm && `firm ${firm(s.firmId, s.set.firm)}`,
        s.set.group && `group ${s.set.group.value}`,
        s.set.city && `city ${s.set.city.value}`,
        s.set.stage && `stage ${STAGE_LABEL[s.set.stage.value] ?? s.set.stage.value}`,
      ].filter(Boolean);
      return `Update ${who(s.person)}: ${parts.join(", ") || "no change"}`;
    }
    case "new_task":
      return `To do: ${s.label}, ${day(s.due)}`;
    case "update_task":
      return `Move "${task(s.taskId)}" to ${day(s.due)}`;
    case "close_task":
      return `Done: ${task(s.taskId)}`;
    case "new_intro":
      return `Introduction: ${who(s.from)} introduced you to ${who(s.to)}`;
    case "timeline":
      return `Note for ${who(s.person)}: “${s.text.value}”`;
  }
}

// ── questions, answers and what gets saved ──────────────────────────────────

export interface ReviewChoices {
  answers: Record<Id, string>; // what is selected in each question (defaults start selected)
  confirmed: Set<Id>; // blocking questions the student has tapped
  added: Set<Id>; // "Suggested, not added" items the student tapped Add on
  removed: Set<Id>; // items the student took out
}

export const shownQuestions = (result: ReviewResult): QuickQuestion[] => result.questions.slice(0, MAX_QUESTIONS_PER_NOTE);

export function initialChoices(result: ReviewResult): ReviewChoices {
  const answers: Record<Id, string> = {};
  for (const q of shownQuestions(result)) if (q.defaultValue !== null) answers[q.id] = q.defaultValue;
  return { answers, confirmed: new Set(), added: new Set(), removed: new Set() };
}

export interface ReviewView {
  newFirms: NewFirm[]; // firms to create on save, for accepted items only
  questions: QuickQuestion[];
  listed: Suggestion[]; // the main list
  suggested: Suggestion[]; // "Suggested, not added"
  accepted: Suggestion[]; // what Save sends
  answers: Record<Id, string>; // the answers that count (blocking ones only once tapped)
  waiting: QuickQuestion[]; // blocking questions still to tap
  canSave: boolean;
}

const ANSWER_ID = "answer:";
const fromStudent = (id: string, body: Record<string, unknown>) =>
  ({ id, confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", ...body }) as Suggestion;

// A typed answer to a "name" question becomes the person's name (the student wrote it, so no quote).
function withTypedName(s: Suggestion, name: string): Suggestion {
  const rename = (ref: PersonRef): PersonRef => ("newName" in ref ? { newName: { value: name, quote: null } } : ref);
  switch (s.kind) {
    case "new_person":
      return { ...s, name: { value: name, quote: null } };
    case "new_intro":
      return { ...s, from: rename(s.from), to: rename(s.to) };
    case "new_task":
    case "update_person":
    case "update_task":
    case "close_task":
    case "timeline":
      return { ...s, person: rename(s.person) } as Suggestion;
  }
}

export function reviewView(result: ReviewResult, choices: ReviewChoices, noteText = ""): ReviewView {
  // A question about an item the student removed no longer matters, so it's hidden and can't block.
  const questions = shownQuestions(result).filter((q) => !(q.suggestionId && choices.removed.has(q.suggestionId)));
  const answers: Record<Id, string> = {};
  for (const q of questions) {
    const a = choices.answers[q.id];
    if (a === undefined || !a.trim()) continue;
    if (q.blocksSaving && !choices.confirmed.has(q.id)) continue;
    answers[q.id] = a;
  }
  const applied = applyAnswers({ ...result, questions }, answers);
  const base = applied.kind === "review" ? applied.suggestions : result.suggestions;

  // A question past the limit of 3 isn't shown, so its item can't be answered: it waits under
  // "Suggested, not added" like any other item the AI wasn't sure enough about.
  const unasked = new Set(result.questions.slice(MAX_QUESTIONS_PER_NOTE).map((q) => q.suggestionId).filter(Boolean));
  const named = new Map(questions.filter((q) => q.kind === "name" && q.suggestionId && answers[q.id]).map((q) => [q.suggestionId!, answers[q.id].trim()]));
  const suggestions = base
    .map((s) => (named.has(s.id) ? withTypedName(s, named.get(s.id)!) : s))
    .map((s) => (unasked.has(s.id) && s.state !== "suggested_not_added" ? { ...s, state: "suggested_not_added" as const } : s));

  // "Which Sarah?" on a note that is only a name has no item to apply to. The answer becomes one:
  // a timeline entry for that person (so the note is linked and their last touch moves), or a new person.
  for (const q of questions) {
    const a = answers[q.id];
    if (q.suggestionId !== null || a === undefined || (q.kind !== "which_person" && q.kind !== "same_person")) continue;
    const written = q.quote ?? noteText.trim();
    const text = { value: noteText.trim() || written, quote: noteText.trim() || written };
    if (a === "new" || a === "no") suggestions.push(fromStudent(ANSWER_ID + q.id, { kind: "new_person", name: { value: written, quote: written }, firmId: null }));
    else if (a !== "yes") suggestions.push(fromStudent(ANSWER_ID + q.id, { kind: "timeline", person: { existingId: a, quote: written }, text }));
  }

  const inList = (s: Suggestion) => (s.state === "suggested_not_added" ? choices.added.has(s.id) : !choices.removed.has(s.id));
  const listed = suggestions.filter(inList);
  const waiting = questions.filter((q) => q.blocksSaving && answers[q.id] === undefined);

  const accepted = listed.filter((s) => s.state !== "needs_answer");
  const acceptedIds = new Set(accepted.map((s) => s.id));
  const newFirms: NewFirm[] = [];
  for (const q of questions) {
    if (q.kind !== "which_firm" || answers[q.id] !== "add" || !q.suggestionId || !acceptedIds.has(q.suggestionId)) continue;
    const s = accepted.find((x) => x.id === q.suggestionId)!;
    const firm = s.kind === "new_person" ? s.firm : s.kind === "update_person" ? s.set.firm : undefined;
    if (firm?.value.trim()) newFirms.push({ suggestionId: s.id, name: firm.value.trim() });
  }

  return {
    newFirms,
    questions,
    listed,
    suggested: suggestions.filter((s) => !inList(s)),
    accepted,
    answers,
    waiting,
    canSave: waiting.length === 0,
  };
}
