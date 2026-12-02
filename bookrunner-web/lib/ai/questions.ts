// Questions: turn every "needs an answer" from the check into a one-tap QuickQuestion
// with a pre-filled best guess, keep it to 3 per note, and re-check in code once the
// student answers (applyAnswers: no AI call).
//
//   person unsure   → same_person "Same person as Ben Kim?" (default Yes)   blocks saving
//                     which_person "Which Alex?" (no default)              blocks saving
//   firm unclear    → which_firm  "Did "GS" mean Goldman Sachs or ...?"    blocks saving
//   date says ask   → date        "Mon, Nov 30?" or "When should you ...?" doesn't block
//   set by you      → overwrite_yours "Your record says ... Change to ...?" doesn't block, default Keep
//
// More than 3 needed: the least confident items become "Suggested, not added".
//
// Answer values: a person id or "new"; a firm id, "blank" or "other" (for "add", the
// page calls db.addFirm and passes the new firm's id); an ISO date or "none"; "keep" or
// "change". A blocking question needs a real answer; the others fall back to their default.

import type { ApplyAnswers, Id, PersonField, PersonRef, QuestionKind, QuickQuestion, Suggestion } from "../contracts";
import { MAX_QUESTIONS_PER_NOTE } from "../contracts";
import { addDays, formatLong } from "../dates";
import { BUILT_IN_FIRMS } from "../firms/catalog";
import { nameSpans, type CheckContext, type Checked, type Reason } from "./check";

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const BLOCKING: QuestionKind[] = ["which_firm", "same_person", "which_person", "name"];
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const SEP = "|";
// Stryker restore all

// The question id says what it applies to: "<suggestionId>|<kind>|<path or field>".
const qid = (suggestionId: Id, kind: string, detail = "") => [suggestionId, kind, detail].join(SEP);
const parseQid = (id: string) => {
  const [suggestionId, kind, detail] = id.split(SEP);
  return { suggestionId, kind, detail };
};

// Pre-selected when code can't tell: the student's tap decides, and tapping nothing saves no guess.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const NOT_SURE = "Not sure yet";
// Stryker restore all

function question(id: string, kind: QuestionKind, suggestionId: Id, prompt: string, quote: string | null, options: [string, string][], defaultValue: string | null): QuickQuestion {
  return { id, kind, suggestionId, prompt, quote, options: options.map(([label, value]) => ({ label, value })), defaultValue, blocksSaving: BLOCKING.includes(kind) };
}

function questionsFor(s: Suggestion, reasons: Reason[], ctx: CheckContext): QuickQuestion[] {
  const name = (id: Id) => ctx.people.find((p) => p.id === id)?.name ?? "someone";
  const firmName = (id: string | null) => [...BUILT_IN_FIRMS, ...ctx.userFirms].find((f) => f.id === id)?.name ?? null;

  return reasons.map((r): QuickQuestion => {
    switch (r.kind) {
      case "person": {
        if (r.match.kind === "ask_which") {
          const options = r.match.personIds.map((id): [string, string] => [name(id), id]);
          return question(qid(s.id, "person", r.path), "which_person", s.id, `Which ${r.written}?`, r.written, [...options, ["Someone new", "new"]], null);
        }
        const id = r.match.personId;
        return question(qid(s.id, "person", r.path), "same_person", s.id, `Same person as ${name(id)}?`, r.written, [["Yes", id], ["No, someone new", "new"]], id);
      }
      case "firm": {
        const res = r.resolution;
        if (res.kind === "ambiguous") {
          const names = res.options.map((f) => f.name);
          // No default: shared shorthand stays blank until the student picks (B01).
          return question(qid(s.id, "firm"), "which_firm", s.id, `Did "${r.written}" mean ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}?`, r.written, [...res.options.map((f): [string, string] => [f.name, f.id]), [NOT_SURE, "unsure"]], "unsure");
        }
        if (res.kind === "typo") {
          // A guess, not a correction: no default (B13).
          return question(qid(s.id, "firm"), "which_firm", s.id, `Did "${r.written}" mean ${res.guesses[0].name}?`, r.written, [...res.guesses.map((f): [string, string] => [f.name, f.id]), ["Something else", "other"], [NOT_SURE, "unsure"]], "unsure");
        }
        return question(qid(s.id, "firm"), "which_firm", s.id, `Add ${r.written} as a new firm?`, r.written, [["Yes, add it", "add"], ["No, leave the firm blank", "blank"]], "add");
      }
      case "group": {
        const list = r.options.length === 1 ? r.options[0] : `${r.options.slice(0, -1).join(", ")} or ${r.options[r.options.length - 1]}`;
        const prompt = r.firmName ? `${r.firmName} doesn't have a ${r.written} group. Which group?` : `Did "${r.written}" mean ${list}?`;
        return question(qid(s.id, "group"), "group", s.id, prompt, r.written, [...r.options.map((g): [string, string] => [g, g]), ["Leave blank", "blank"]], "blank");
      }
      case "date": {
        const { date, rule } = r.resolved;
        if (date) {
          return question(qid(s.id, "date"), "date", s.id, `${formatLong(date)}?`, r.phrase, [[formatLong(date), date], ["No date", "none"]], date);
        }
        const what = s.kind === "new_task" && s.taskKind !== "follow_up" ? "should this happen" : "should you follow up";
        const prompt = rule === "impossible_date" ? "That date doesn't exist. When did you mean?" : rule === "past_date" ? "That date has passed. When should it be?" : `When ${what}?`;
        // Tapping nothing means no date, never an invented one (B06, B12, B24).
        return question(qid(s.id, "date"), "date", s.id, prompt, r.phrase, [["In 1 week", addDays(ctx.writtenOn, 7)], ["In 2 weeks", addDays(ctx.writtenOn, 14)], ["No date", "none"]], "none");
      }
      case "overwrite": {
        const current = ctx.people.find((p) => p.id === r.personId);
        const now = r.field === "firmId" ? firmName(current?.firmId ?? null) : r.field === "group" ? current?.group : null;
        const prompt = now ? `Your record says ${now} (set by you). Change to ${r.proposed}?` : `You set this person's ${r.field} yourself. Change it to ${r.proposed}?`;
        return question(qid(s.id, "overwrite", r.field), "overwrite_yours", s.id, prompt, r.proposed, [["Keep", "keep"], [`Change to ${r.proposed}`, "change"]], "keep");
      }
      case "second_opinion": {
        // The outside AI disagreed with code: ask, with code's answer as the best guess.
        if (r.aspect === "firm") {
          return question(qid(s.id, "firm"), "which_firm", s.id, `Double-check: did "${r.written}" mean ${r.firmName}?`, r.written, [[r.firmName, r.firmId], ["Something else", "other"]], r.firmId);
        }
        if (r.aspect === "person") {
          return question(qid(s.id, "person", r.path), "same_person", s.id, `Double-check: is "${r.written}" ${r.personName}?`, r.written, [["Yes", r.personId], ["No, someone new", "new"]], r.personId);
        }
        return question(qid(s.id, "intro"), "other", s.id, `Double-check: did ${r.fromName} introduce you to ${r.toName}?`, null, [["Yes", "keep"], ["No, the other way round", "switch"], ["Don't save it", "drop"]], "keep");
      }
      case "loop": {
        // Saving this would make an introduction loop. The default keeps what's saved.
        const from = name(r.fromId);
        const to = name(r.toId);
        if (r.direct) {
          // The prompt names both in full; the options use the note's own words ("Jordan introduced Sarah").
          const written = (ref: PersonRef | undefined, fallback: string) => (!ref ? fallback : "existingId" in ref ? ref.quote || fallback : ref.newName.value);
          const fromW = written(s.kind === "new_intro" ? s.from : undefined, from);
          const toW = written(s.kind === "new_intro" ? s.to : undefined, to);
          return question(qid(s.id, "loop"), "other", s.id, `${to} already introduced you to ${from}. Which is right?`, null, [[`${toW} introduced ${fromW}`, "keep"], [`${fromW} introduced ${toW}`, "switch"]], "keep");
        }
        return question(qid(s.id, "loop"), "other", s.id, `${from} is already in ${to}'s introduction chain. Save this anyway?`, null, [["Don't save it", "keep"], ["Save it", "switch"]], "keep");
      }
    }
  });
}

export function buildQuestions(checked: Checked[], ctx: CheckContext): { suggestions: Suggestion[]; questions: QuickQuestion[] } {
  const suggestions = checked.map((c) => c.suggestion);
  const perSuggestion = new Map<Id, QuickQuestion[]>();
  for (const c of checked) {
    if (c.suggestion.state === "needs_answer") perSuggestion.set(c.suggestion.id, questionsFor(c.suggestion, c.reasons, ctx));
  }

  // One "same person as Ben Kim?" per note, not one per suggestion that mentions him:
  // the answer applies to every suggestion with that name (see linkedTo in applyAnswers).
  const asked = new Set<string>();
  for (const s of suggestions) {
    const qs = perSuggestion.get(s.id);
    if (!qs) continue;
    perSuggestion.set(s.id, qs.filter((q) => {
      if (q.kind !== "same_person" && q.kind !== "which_person") return true;
      const key = personQuestionKey(q);
      if (asked.has(key)) return false;
      asked.add(key);
      return true;
    }));
  }

  // Over the cap: the least confident item with questions becomes "Suggested, not added".
  const total = () => [...perSuggestion.values()].reduce((n, qs) => n + qs.length, 0);
  while (total() > MAX_QUESTIONS_PER_NOTE) {
    const waiting = suggestions.filter((s) => perSuggestion.has(s.id));
    const weakest = waiting.reduce((a, b) => (b.confidence <= a.confidence ? b : a));
    weakest.state = "suggested_not_added";
    perSuggestion.delete(weakest.id);
  }

  const questions = suggestions.flatMap((s) => perSuggestion.get(s.id) ?? []);
  return { suggestions, questions };
}

const personQuestionKey = (q: QuickQuestion) => `${q.kind}|${(q.quote ?? "").toLowerCase()}|${q.options.map((o) => o.value).sort().join(",")}`;

const PERSON_PATHS = ["person", "from", "to"] as const;

/** Other suggestions that name the same person the same way: one answer covers them. */
function linkedTo(q: QuickQuestion, suggestions: Suggestion[]): { s: Suggestion; path: (typeof PERSON_PATHS)[number] }[] {
  if (q.kind !== "same_person" && q.kind !== "which_person") return [];
  const written = (q.quote ?? "").toLowerCase();
  const ids = new Set(q.options.map((o) => o.value));
  const out: { s: Suggestion; path: (typeof PERSON_PATHS)[number] }[] = [];
  for (const s of suggestions) {
    if (s.id === q.suggestionId || s.state !== "needs_answer") continue;
    for (const path of PERSON_PATHS) {
      const ref = (s as unknown as Record<string, unknown>)[path] as PersonRef | undefined;
      if (!ref || !("existingId" in ref) || !ids.has(ref.existingId)) continue;
      if (nameSpans(ref.quote).some((span) => span.toLowerCase() === written)) out.push({ s, path });
    }
  }
  return out;
}

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const PERSON_FIELD_KEY: Partial<Record<PersonField, string>> = { title: "title", firmId: "firm", group: "group", city: "city", stage: "stage" };
// Stryker restore all

export const applyAnswers: ApplyAnswers = (result, answers) => {
  const suggestions: Suggestion[] = JSON.parse(JSON.stringify(result.suggestions));
  const byId = new Map(suggestions.map((s) => [s.id, s]));
  const remaining: QuickQuestion[] = [];
  const alsoWaiting = new Set<Id>(); // linked to an unanswered person question
  const nothingLeft = new Set<Id>();

  for (const q of result.questions) {
    const s = q.suggestionId ? byId.get(q.suggestionId) : undefined;
    const given = answers[q.id];
    const answer = given ?? (q.blocksSaving ? undefined : q.defaultValue ?? (q.kind === "date" ? "none" : undefined));
    const linked = linkedTo(q, suggestions);
    if (!s || answer === undefined) {
      remaining.push(q);
      for (const l of linked) alsoWaiting.add(l.s.id);
      continue;
    }
    for (const l of linked) {
      const t = l.s as unknown as Record<string, unknown>;
      const ref = t[l.path] as PersonRef & { existingId: string; quote: string };
      const name = q.quote ?? ref.quote;
      t[l.path] = answer === "new" ? { newName: { value: name, quote: name } } : { existingId: answer, quote: ref.quote };
    }
    const { kind, detail } = parseQid(q.id);
    const target = s as unknown as Record<string, unknown>;

    if (kind === "person") {
      if (detail === "name" && s.kind === "new_person") {
        if (answer !== "new") {
          // "Benjamin Kim" is Ben Kim: the new person becomes an update to Ben.
          const { name, firmId, title, firm, group, city, stage } = s;
          const set = Object.fromEntries(Object.entries({ title, firm, group, city, stage }).filter(([, v]) => v));
          const updated = { id: s.id, confidence: s.confidence, check: s.check, state: s.state, kind: "update_person", person: { existingId: answer, quote: name.quote ?? name.value }, set, ...(firm ? { firmId } : {}) } as Suggestion;
          byId.set(s.id, updated);
          suggestions[suggestions.indexOf(s)] = updated;
        }
      } else {
        const ref = target[detail] as PersonRef;
        const written = "existingId" in ref ? ref.quote : ref.newName.quote ?? ref.newName.value;
        target[detail] = answer === "new" ? { newName: { value: written, quote: written } } : { existingId: answer, quote: written };
      }
    } else if (kind === "firm") {
      const fields = (s.kind === "update_person" ? s.set : target) as Record<string, unknown>;
      if (answer === "unsure") {
        target.firmId = null; // keep what they wrote; the firm stays unset until they pick one
      } else if (answer === "blank" || answer === "other") {
        delete fields.firm;
        target.firmId = null;
        if (s.kind === "update_person" && Object.keys(s.set).length === 0) nothingLeft.add(s.id);
      } else if (answer !== "add") {
        target.firmId = answer;
      }
    } else if (kind === "group") {
      if (answer !== "blank" && q.quote) {
        const fields = (s.kind === "update_person" ? s.set : target) as Record<string, unknown>;
        fields.group = { value: answer, quote: q.quote };
      }
    } else if (kind === "date") {
      target.due = answer === "none" ? null : answer;
    } else if (kind === "intro" && s.kind === "new_intro") {
      if (answer === "switch") {
        const { from, to } = s;
        target.from = to;
        target.to = from;
      } else if (answer === "drop") {
        nothingLeft.add(s.id);
      }
    } else if (kind === "loop" && answer === "keep") {
      nothingLeft.add(s.id);
    } else if (kind === "overwrite" && answer === "keep" && s.kind === "update_person") {
      const key = PERSON_FIELD_KEY[detail as PersonField];
      if (key) delete (s.set as Record<string, unknown>)[key];
      if (detail === "firmId") delete target.firmId;
      if (Object.keys(s.set).length === 0) nothingLeft.add(s.id);
    }
  }

  // Re-check in code: answered items are ready; an item still waiting keeps its question.
  const waiting = new Set<Id | null>([...remaining.map((q) => q.suggestionId), ...alsoWaiting]);
  const out = suggestions.map((original) => {
    const s = byId.get(original.id)!;
    if (s.state !== "needs_answer") return s;
    if (nothingLeft.has(s.id)) return { ...s, state: "suggested_not_added" as const };
    return waiting.has(s.id) ? s : { ...s, state: "ready" as const };
  });

  return { kind: "review", suggestions: out, questions: remaining, secondOpinion: result.secondOpinion };
};
