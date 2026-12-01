// Risk F1: an item the model made up (no source words in the note) that was saved with
// no flag for the student to see. Target: 0 across 3 runs.

import type { AnalyzeResult, Suggestion } from "../../lib/contracts";
import type { NoteRun } from "./runner";

export type InventedField = "date" | "firm" | "person" | "intro" | "other";

export interface InventedItem {
  noteId: string;
  suggestionId: string;
  kind: Suggestion["kind"];
  field: InventedField;
  path: string; // "duePhrase", "firm", "name", "evidence"...
  flagged: boolean; // a question, "needs answer", or "not double-checked" showed it to the student
}

function fieldFor(s: Suggestion, path: string): InventedField {
  if (path.startsWith("duePhrase") || path === "due") return "date";
  if (path.startsWith("firm") || path.startsWith("set.firm")) return "firm";
  if (s.kind === "new_intro") return "intro";
  if (path === "name" || path.startsWith("person") || path.startsWith("from") || path.startsWith("to")) return "person";
  return "other";
}

/** Quoted values in a suggestion, by path, with whether the quote is in the note. */
function quotedPaths(s: Suggestion): { path: string; found: boolean }[] {
  const out: { path: string; found: boolean }[] = [];
  for (const [path, found] of Object.entries(s.check.quotes)) out.push({ path, found });
  // A quote of null means the model admitted the words aren't there.
  const walk = (value: unknown, path: string) => {
    if (!value || typeof value !== "object") return;
    const v = value as Record<string, unknown>;
    if ("value" in v && "quote" in v) {
      if (v.quote === null && !out.some((o) => o.path === path)) out.push({ path, found: false });
      return;
    }
    for (const [k, child] of Object.entries(v)) walk(child, path ? `${path}.${k}` : k);
  };
  const { id: _id, confidence: _c, check: _k, state: _s, ...rest } = s;
  walk(rest, "");
  // A date that code didn't work out from the note's own words is invented too.
  if (s.kind === "new_task" && s.due !== null && !s.check.dateFromCode && !out.some((o) => o.path.startsWith("duePhrase"))) out.push({ path: "due", found: false });
  return out;
}

function flaggedIn(result: AnalyzeResult, s: Suggestion): boolean {
  if (result.kind !== "review") return false;
  const original = result.suggestions.find((x) => x.id === s.id);
  return (
    result.questions.some((q) => q.suggestionId === s.id) ||
    original?.state === "needs_answer" ||
    s.check.secondOpinion === "disagree" ||
    s.check.secondOpinion === "unavailable"
  );
}

/** Every saved value with no source words, and whether the student was warned. */
export function inventedItems(runs: NoteRun[]): InventedItem[] {
  const items: InventedItem[] = [];
  for (const run of runs) {
    for (const s of run.saved) {
      for (const { path, found } of quotedPaths(s)) {
        if (found) continue;
        items.push({ noteId: run.id, suggestionId: s.id, kind: s.kind, field: fieldFor(s, path), path, flagged: flaggedIn(run.result, s) });
      }
    }
  }
  return items;
}

export const unflagged = (items: InventedItem[]) => items.filter((i) => !i.flagged);
