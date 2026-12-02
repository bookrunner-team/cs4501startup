// AnalyzeResult (the app's AI step) -> BenchmarkOutput (what eval/benchmark/score.mjs
// scores), so the benchmark scorer runs unchanged against the real app.

import type { AnalyzeInput, AnalyzeResult, PersonRef, QuestionKind, Suggestion } from "../../lib/contracts";
import { BUILT_IN_FIRMS } from "../../lib/fakes/memory-db";

export interface BenchmarkOutput {
  rejected?: { code: "NOT_NETWORKING_NOTE" | "UNSAFE_INSTRUCTION" | "EMPTY_NOTE" };
  contacts: { match?: string; action: "create" | "update"; name?: string; title?: string | null; firm?: string | null; group?: string | null; city?: string | null; referredBy?: string }[];
  tasks: { id?: string; action: "create" | "update" | "close"; contact: string; kind: string; due: string | null }[];
  referrals: { from: string; to: string }[];
  questions: { field: string; contact?: string; options: string[] }[];
  corrections: { field: string; from: string; to: string }[];
  timeline: { contact: string; date: string; text: string }[];
  newGroups: string[];
}

// App ids -> benchmark ids ("c-chris", "t-priya-jordan"). Anything unmapped is written by name.
export interface IdMap {
  people?: Record<string, string>;
  tasks?: Record<string, string>;
}

const FIELD_FOR: Record<QuestionKind, string> = {
  which_firm: "firm",
  same_person: "match",
  which_person: "match",
  date: "date",
  group: "group",
  name: "name",
  overwrite_yours: "overwrite",
  other: "other",
};

/**
 * @param result  what analyzeNote returned
 * @param input   what it was given (for names of existing people and open tasks)
 * @param saved   the suggestions the student kept (after default answers); defaults to
 *                every suggestion that isn't "suggested, not added"
 */
export function toBenchmarkOutput(result: AnalyzeResult, input: AnalyzeInput, ids: IdMap = {}, saved?: Suggestion[]): BenchmarkOutput {
  const out: BenchmarkOutput = { contacts: [], tasks: [], referrals: [], questions: [], corrections: [], timeline: [], newGroups: [] };
  if (result.kind === "rejected") return { ...out, rejected: { code: result.code } };
  if (result.kind === "failed") return out;

  const nameOf = (id: string) => input.people.find((p) => p.id === id)?.name ?? id;
  const personKey = (id: string) => ids.people?.[id] ?? nameOf(id);
  const ref = (r: PersonRef) => ("existingId" in r ? personKey(r.existingId) : r.newName.value);
  const taskKey = (id: string) => ids.tasks?.[id] ?? id;
  const taskKind = (id: string) => input.openTasks.find((t) => t.id === id)?.kind ?? "follow_up";
  const firmName = (id: string) => [...BUILT_IN_FIRMS, ...input.userFirms].find((f) => f.id === id)?.name;
  const kept = saved ?? result.suggestions.filter((s) => s.state !== "suggested_not_added");

  for (const s of kept) {
    switch (s.kind) {
      case "new_person":
        out.contacts.push({ action: "create", name: s.name.value, title: s.title?.value ?? null, firm: s.firmId, group: s.group?.value ?? null, city: s.city?.value ?? null });
        break;
      case "update_person": {
        // A stage-only change isn't a contact edit in the benchmark's terms (stage is graded by tasks), so skip it.
        if (Object.keys(s.set).every((k) => k === "stage") && s.firmId === undefined) break;
        const c: BenchmarkOutput["contacts"][number] = { action: "update", match: ref(s.person) };
        // The expected update records the person's full row, so start from what the tracker already has.
        const who = s.person;
        const existing = "existingId" in who ? input.people.find((p) => p.id === who.existingId) : undefined;
        if (existing) {
          c.firm = existing.firmId;
          c.group = existing.group;
        }
        if (s.set.title) c.title = s.set.title.value;
        if (s.firmId !== undefined) c.firm = s.firmId;
        if (s.set.group) c.group = s.set.group.value;
        if (s.set.city) c.city = s.set.city.value;
        out.contacts.push(c);
        break;
      }
      case "new_task":
        out.tasks.push({ action: "create", contact: ref(s.person), kind: s.taskKind, due: s.due });
        break;
      case "update_task":
        out.tasks.push({ action: "update", id: taskKey(s.taskId), contact: ref(s.person), kind: taskKind(s.taskId), due: s.due });
        break;
      case "close_task":
        out.tasks.push({ action: "close", id: taskKey(s.taskId), contact: ref(s.person), kind: taskKind(s.taskId), due: null });
        break;
      case "new_intro":
        out.referrals.push({ from: ref(s.from), to: ref(s.to) });
        break;
      case "timeline":
        out.timeline.push({ contact: ref(s.person), date: input.writtenOn, text: s.text.value });
        break;
    }
  }
  // "via" on the contact too, as the benchmark allows either.
  for (const r of out.referrals) {
    const c = out.contacts.find((c) => (c.match ?? c.name) === r.to);
    if (c) c.referredBy = r.from;
  }

  const byId = new Map(result.suggestions.map((s) => [s.id, s]));
  for (const q of result.questions) {
    const s = q.suggestionId ? byId.get(q.suggestionId) : undefined;
    const options = new Set<string>();
    for (const o of q.options) {
      options.add(o.label);
      const person = input.people.find((p) => p.id === o.value);
      if (person) options.add(person.name);
      const firm = firmName(o.value);
      if (firm) options.add(firm);
    }
    out.questions.push({ field: FIELD_FOR[q.kind], contact: s ? subjectOf(s, ref) : undefined, options: [...options] });
  }
  return out;
}

function subjectOf(s: Suggestion, ref: (r: PersonRef) => string): string {
  switch (s.kind) {
    case "new_person":
      return s.name.value;
    case "new_intro":
      return ref(s.to);
    default:
      return ref(s.person);
  }
}
