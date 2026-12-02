// The source-word check: model suggestions in, checked suggestions out. Pure code.
//
// Every quote the model gives is looked for in the note on its own (case and spacing
// ignored). Code, never the model, fills in `due` (resolveDate) and `firmId` (the firm
// list), and sets `state` by the table in section 6 of the data formats:
//   - a required quote missing or not found            → suggested_not_added
//   - an optional quote missing or not found           → that field is dropped
//   - person unsure, firm unclear, date rule says ask,  → needs_answer
//     or it would overwrite a field set by you
//   - otherwise                                         → ready
// checkDetailed also returns *why* each suggestion needs an answer; questions.ts turns
// those reasons into QuickQuestions.

import type { AnalyzeInput, Firm, ISODate, ModelSuggestion, PersonField, PersonRef, Quoted, ResolvedDate, Suggestion } from "../contracts";
import { resolveDate } from "../dates";
import { BUILT_IN_FIRMS, canonicalGroup, groupGuesses, resolveFirmText, type FirmResolution } from "../firms/catalog";
import { canonicalCity, canonicalTitle } from "./normalize";
import { matchPerson, type MatchResult } from "./match";

export interface CheckContext {
  noteText: string;
  writtenOn: ISODate;
  people: AnalyzeInput["people"];
  userFirms: Firm[];
}

// Why a suggestion needs an answer. `path` is where in the suggestion it applies.
export type Reason =
  | { kind: "person"; path: string; written: string; match: Exclude<MatchResult, { kind: "new" }> }
  | { kind: "firm"; written: string; resolution: Exclude<FirmResolution, { kind: "match" }> }
  | { kind: "group"; written: string; options: string[]; firmName: string | null } // a misspelled group, or one the firm doesn't have
  | { kind: "date"; phrase: string; resolved: ResolvedDate }
  | { kind: "overwrite"; field: PersonField; personId: string; proposed: string }
  | { kind: "loop"; fromId: string; toId: string; direct: boolean }
  | { kind: "second_opinion"; aspect: "firm"; written: string; firmId: string; firmName: string; reason: string }
  | { kind: "second_opinion"; aspect: "person"; path: string; written: string; personId: string; personName: string; reason: string }
  | { kind: "second_opinion"; aspect: "intro"; fromName: string; toName: string; reason: string };

export interface Checked {
  suggestion: Suggestion;
  reasons: Reason[];
}

type State = Suggestion["state"];
type Fields = { title?: Quoted<string>; firm?: Quoted<string>; group?: Quoted<string>; city?: Quoted<string>; stage?: Quoted<string> };
const OPTIONAL_FIELDS = ["title", "firm", "group", "city", "stage"] as const;
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const FIELD_FOR: Record<(typeof OPTIONAL_FIELDS)[number], PersonField> = { title: "title", firm: "firmId", group: "group", city: "city", stage: "stage" };
// Stryker restore all

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function quoteFound(note: string, quote: string | null | undefined): boolean {
  if (!quote || !norm(quote)) return false;
  return norm(note).includes(norm(quote));
}

/** Every word of `quote` appears in `note`, in the same order (gaps allowed). */
export function wordsInOrder(note: string, quote: string | null | undefined): boolean {
  const words = (t: string) => t.toLowerCase().split(/[^a-z0-9'&]+/).filter(Boolean);
  const q = words(quote ?? "");
  if (q.length < 3) return false;
  const n = words(note);
  let i = 0;
  for (const w of n) if (w === q[i] && ++i === q.length) return true;
  return false;
}

/** The quote, then the name part of it: cut at "(", ",", " from ", " at ", " - ", then its first 3, 2 and 1 words. */
export function nameSpans(quote: string): string[] {
  const head = quote.split(/\s*\(|,|\s+(?:from|at|of|with|@)\s+|\s+[-–—]\s+/i)[0].trim();
  const words = head.split(/\s+/).filter(Boolean);
  const spans = [quote.trim(), head, ...[3, 2, 1].filter((n) => n < words.length).map((n) => words.slice(0, n).join(" "))];
  return [...new Set(spans.filter((x) => x.length > 0))];
}

export function checkSuggestions(model: ModelSuggestion[], ctx: CheckContext): Suggestion[] {
  return checkDetailed(model, ctx).map((c) => c.suggestion);
}

export function checkDetailed(model: ModelSuggestion[], ctx: CheckContext): Checked[] {
  const livePeople = new Set(ctx.people.filter((p) => p.removedAt === null).map((p) => p.id));
  return model.map((m) => checkOne(m, ctx, livePeople));
}

function checkOne(m: ModelSuggestion, ctx: CheckContext, livePeople: Set<string>): Checked {
  const quotes: Record<string, boolean> = {};
  const reasons: Reason[] = [];
  let requiredOk = true;
  let dateFromCode = false;

  const required = (path: string, quote: string | null) => {
    const ok = quoteFound(ctx.noteText, quote);
    quotes[path] = ok;
    if (!ok) requiredOk = false;
  };

  // Evidence may join two parts of one sentence ("said I should talk to his old analyst
  // buddy Tom"): its words must all be in the note, in order, with gaps allowed (B07).
  const requiredEvidence = (quote: string | null) => {
    const ok = quoteFound(ctx.noteText, quote) || wordsInOrder(ctx.noteText, quote);
    quotes.evidence = ok;
    if (!ok) requiredOk = false;
  };

  // Who a suggestion is about. The quote must be in the note, and code checks the
  // model's match: a clear match passes, an unsure one (nickname, typo, first name only)
  // needs an answer, and a match the quote doesn't point to fails.
  const requiredPerson = (path: string, ref: PersonRef) => {
    if ("existingId" in ref) {
      required(path, ref.quote);
      if (!livePeople.has(ref.existingId)) {
        requiredOk = false; // matched to someone not in the app
        return;
      }
      // The quote may carry more than the name ("Lauren Wu from JPM TMT", "marcus lee
      // (evercore)"): check the name inside it. A clear match anywhere wins over an unsure one.
      const tries = nameSpans(ref.quote).map((written) => ({ written, match: matchPerson(written, ctx.people) }));
      if (tries.some(({ match }) => match.kind === "exact" && match.personId === ref.existingId)) return;
      // The quote clearly names someone else ("Benjamin Lee" for Ben Kim): fail, don't ask.
      if (tries.some(({ match }) => match.kind === "exact" && match.personId !== ref.existingId)) {
        requiredOk = false;
        return;
      }
      const unsure = tries.find(({ match }) => (match.kind === "ask_same" && match.personId === ref.existingId) || (match.kind === "ask_which" && match.personIds.includes(ref.existingId)));
      if (unsure && unsure.match.kind !== "new" && unsure.match.kind !== "exact") {
        reasons.push({ kind: "person", path, written: unsure.written, match: unsure.match });
      } else {
        requiredOk = false;
      }
    } else {
      required(path, ref.newName.quote);
      newNameCheck(path, ref.newName.value);
    }
  };
  // Someone the model calls new may already be in the app under another spelling.
  const newNameCheck = (path: string, name: string) => {
    const match = matchPerson(name, ctx.people);
    if (match.kind !== "new") reasons.push({ kind: "person", path, written: name, match });
  };

  // Keeps only the optional fields whose quote is in the note, and works out the firm.
  const keepFound = (fields: Fields, prefix: string, knownGroup: string | null = null): { kept: Fields; firmId: string | null } => {
    const kept: Fields = {};
    for (const key of OPTIONAL_FIELDS) {
      const value = fields[key];
      if (!value) continue;
      const ok = quoteFound(ctx.noteText, value.quote);
      quotes[prefix + key] = ok;
      if (ok) (kept as Record<string, unknown>)[key] = value;
    }
    // Tidy what was copied into the app's names; the quote stays as written.
    if (kept.title) {
      const title = canonicalTitle(kept.title.value);
      if (title) kept.title = { ...kept.title, value: title };
    }
    if (kept.city) kept.city = { ...kept.city, value: canonicalCity(kept.city.value) };
    let knownGroupName = false;
    if (kept.group) {
      // Judged by the student's words (the quote): the model may quietly fix "industrails" (B18).
      const written = kept.group.quote || kept.group.value;
      const known = (text: string) => canonicalGroup(text) ?? text.split(/[\/,+&()-]|\s+-\s+/).map((part) => canonicalGroup(part.trim())).find((g) => g) ?? null;
      // "TMT / digital + telecom": the first part that's a known group.
      const group = known(written) ?? (groupGuesses(written).length === 0 ? known(kept.group.value) : null);
      knownGroupName = group !== null;
      if (group) kept.group = { ...kept.group, value: group };
      else {
        // "industrails", "TNT": ask, don't save a new group or merge silently (B13, B18).
        const guesses = groupGuesses(written);
        if (guesses.length > 0) {
          reasons.push({ kind: "group", written, options: guesses, firmName: null });
          delete kept.group;
        }
      }
    }
    let firmId: string | null = null;
    // A group put in the firm field ("CNR"): it's the group, and there's no firm.
    if (kept.firm && !kept.group) {
      const asGroup = canonicalGroup(kept.firm.quote || kept.firm.value);
      const asFirm = resolveFirmText(kept.firm.quote || kept.firm.value, null, ctx.userFirms);
      if (asGroup && asFirm.kind !== "match") {
        kept.group = { value: asGroup, quote: kept.firm.quote };
        knownGroupName = true;
        delete kept.firm;
      }
    }
    if (kept.firm) {
      // Ambiguous shorthand, a typo or an unknown firm all become a question.
      // Also judged by the quote ("GS", not a model's "Goldman Sachs"), unless the quote isn't a firm at all.
      const groupForFirm = kept.group?.value ?? knownGroup;
      const byQuote = kept.firm.quote ? resolveFirmText(kept.firm.quote, groupForFirm, ctx.userFirms) : null;
      const firm = byQuote && byQuote.kind !== "unknown" ? byQuote : resolveFirmText(kept.firm.value, groupForFirm, ctx.userFirms);
      if (firm.kind === "match") {
        firmId = firm.firm.id;
        // A known group the firm doesn't have ("Centerview DCM"): ask, offering its groups (B03).
        const builtIn = BUILT_IN_FIRMS.some((f) => f.id === firm.firm.id);
        if (kept.group && knownGroupName && builtIn && firm.firm.groups.length > 0 && !firm.firm.groups.includes(kept.group.value)) {
          reasons.push({ kind: "group", written: kept.group.value, options: firm.firm.groups.slice(0, 5), firmName: firm.firm.name });
          delete kept.group;
        }
      } else if (firm.kind === "typo" && firm.guesses.length === 1 && kept.firm.value.replace(/[^a-z]/gi, "").length >= 6) {
        firmId = firm.guesses[0].id; // a misspelled full name with one close match is corrected (B05); short shorthand still asks (B13)
      } else reasons.push({ kind: "firm", written: kept.firm.value, resolution: firm });
    }
    return { kept, firmId };
  };

  // The date comes only from resolveDate, and only from a phrase that is in the note.
  const dateFor = (phrase: Quoted<string> | null): ISODate | null => {
    if (!phrase) return null;
    required("duePhrase", phrase.quote);
    if (!quotes.duePhrase) return null;
    const resolved = resolveDate(phrase.value, ctx.writtenOn);
    dateFromCode = true;
    if (resolved.ask) reasons.push({ kind: "date", phrase: phrase.value, resolved });
    return resolved.date;
  };

  let body: Record<string, unknown>;
  switch (m.kind) {
    case "new_person": {
      required("name", m.name.quote);
      newNameCheck("name", m.name.value);
      const { kind, name, ...fields } = m;
      const { kept, firmId } = keepFound(fields as Fields, "");
      body = { kind, name, ...kept, firmId };
      break;
    }
    case "update_person": {
      requiredPerson("person", m.person);
      const current = "existingId" in m.person ? ctx.people.find((p) => p.id === (m.person as { existingId: string }).existingId) : undefined;
      const { kept, firmId } = keepFound(m.set as Fields, "set.", current?.group ?? null);
      // Never overwrite a field the student set: ask instead (default Keep).
      if (current) {
        for (const key of OPTIONAL_FIELDS) {
          const value = kept[key];
          if (value && current.fieldSources[FIELD_FOR[key]] === "you") {
            reasons.push({ kind: "overwrite", field: FIELD_FOR[key], personId: current.id, proposed: value.value });
          }
        }
      }
      if (Object.keys(kept).length === 0) requiredOk = false; // nothing left to change
      body = { kind: m.kind, person: m.person, set: kept, ...(kept.firm ? { firmId } : {}) };
      break;
    }
    case "new_task": {
      requiredPerson("person", m.person);
      const due = dateFor(m.duePhrase); // a dated task needs its date phrase quoted
      body = { ...m, due };
      break;
    }
    case "update_task": {
      requiredPerson("person", m.person);
      const due = dateFor(m.duePhrase);
      body = { ...m, due };
      break;
    }
    case "close_task": {
      requiredPerson("person", m.person);
      requiredEvidence(m.evidence.quote);
      body = { ...m };
      break;
    }
    case "new_intro": {
      requiredPerson("from", m.from);
      requiredPerson("to", m.to);
      requiredEvidence(m.evidence.quote);
      body = { ...m };
      break;
    }
    case "timeline": {
      requiredPerson("person", m.person);
      required("text", m.text.quote);
      body = { ...m };
      break;
    }
  }

  const state: State = !requiredOk ? "suggested_not_added" : reasons.length ? "needs_answer" : "ready";
  const values = Object.values(quotes);
  const share = values.length ? values.filter(Boolean).length / values.length : 0;
  const confidence = Math.round((state === "ready" ? 0.6 + 0.4 * share : state === "needs_answer" ? 0.3 + 0.3 * share - 0.05 * (reasons.length - 1) : 0.3 * share) * 100) / 100;

  return {
    suggestion: {
      ...body,
      id: crypto.randomUUID(),
      confidence: Math.max(0, confidence),
      check: { quotes, dateFromCode, secondOpinion: "not_needed" },
      state,
    } as Suggestion,
    reasons: requiredOk ? reasons : [],
  };
}
