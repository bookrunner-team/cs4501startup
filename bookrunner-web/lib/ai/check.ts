// The source-word check: model suggestions in, checked suggestions out. Pure code.
//
// Every quote the model gives is looked for in the note on its own (case and spacing
// ignored). Code, never the model, fills in `due` (resolveDate) and `firmId` (the firm
// list), and sets `state` by the table in section 6 of the data formats:
//   - a required quote missing or not found      → suggested_not_added
//   - an optional quote missing or not found     → that field is dropped
//   - firm not clear, or the date rule says ask  → needs_answer
//   - otherwise                                   → ready
// Questions, the 3-question cap, name matching and the second opinion build on this.

import type { AnalyzeInput, Firm, ISODate, ModelSuggestion, PersonRef, Quoted, Suggestion } from "../contracts";
import { resolveDate } from "../dates";
import { resolveFirm } from "../firms/resolve";
import { matchPerson } from "./match";

export interface CheckContext {
  noteText: string;
  writtenOn: ISODate;
  people: AnalyzeInput["people"];
  userFirms: Firm[];
}

type State = Suggestion["state"];
type Fields = { title?: Quoted<string>; firm?: Quoted<string>; group?: Quoted<string>; city?: Quoted<string>; stage?: Quoted<string> };
const OPTIONAL_FIELDS = ["title", "firm", "group", "city", "stage"] as const;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function quoteFound(note: string, quote: string | null | undefined): boolean {
  if (!quote || !norm(quote)) return false;
  return norm(note).includes(norm(quote));
}

type FirmResult = { kind: "match"; id: string } | { kind: "unclear" };

function firmFor(text: string, userFirms: Firm[]): FirmResult {
  const builtIn = resolveFirm(text);
  if (builtIn.kind === "match") return { kind: "match", id: builtIn.firm.id };
  if (builtIn.kind === "ambiguous") return { kind: "unclear" };
  const key = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const mine = userFirms.filter((f) => [f.name, ...f.aliases].some((a) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === key));
  return mine.length === 1 ? { kind: "match", id: mine[0].id } : { kind: "unclear" };
}

export function checkSuggestions(model: ModelSuggestion[], ctx: CheckContext): Suggestion[] {
  const livePeople = new Set(ctx.people.filter((p) => p.removedAt === null).map((p) => p.id));
  return model.map((m) => checkOne(m, ctx, livePeople));
}

function checkOne(m: ModelSuggestion, ctx: CheckContext, livePeople: Set<string>): Suggestion {
  const quotes: Record<string, boolean> = {};
  let requiredOk = true;
  let needsAnswer = false;
  let dateFromCode = false;

  const required = (path: string, quote: string | null) => {
    const ok = quoteFound(ctx.noteText, quote);
    quotes[path] = ok;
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
      const match = matchPerson(ref.quote, ctx.people);
      if (match.kind === "exact" && match.personId === ref.existingId) return;
      if (match.kind === "ask_same" && match.personId === ref.existingId) needsAnswer = true;
      else if (match.kind === "ask_which" && match.personIds.includes(ref.existingId)) needsAnswer = true;
      else requiredOk = false;
    } else {
      required(path, ref.newName.quote);
      newNameCheck(ref.newName.value);
    }
  };
  // Someone the model calls new may already be in the app under another spelling.
  const newNameCheck = (name: string) => {
    if (matchPerson(name, ctx.people).kind !== "new") needsAnswer = true;
  };

  // Keeps only the optional fields whose quote is in the note, and works out the firm.
  const keepFound = (fields: Fields, prefix: string): { kept: Fields; firmId: string | null } => {
    const kept: Fields = {};
    for (const key of OPTIONAL_FIELDS) {
      const value = fields[key];
      if (!value) continue;
      const ok = quoteFound(ctx.noteText, value.quote);
      quotes[prefix + key] = ok;
      if (ok) (kept as Record<string, unknown>)[key] = value;
    }
    let firmId: string | null = null;
    if (kept.firm) {
      const firm = firmFor(kept.firm.value, ctx.userFirms);
      if (firm.kind === "match") firmId = firm.id;
      else needsAnswer = true;
    }
    return { kept, firmId };
  };

  // The date comes only from resolveDate, and only from a phrase that is in the note.
  const dateFor = (phrase: Quoted<string> | null, isRequired: boolean): ISODate | null => {
    if (!phrase) return null;
    if (isRequired) required("duePhrase", phrase.quote);
    else quotes.duePhrase = quoteFound(ctx.noteText, phrase.quote);
    if (!quotes.duePhrase) return null;
    const resolved = resolveDate(phrase.value, ctx.writtenOn);
    dateFromCode = true;
    if (resolved.ask) needsAnswer = true;
    return resolved.date;
  };

  let body: Record<string, unknown>;
  switch (m.kind) {
    case "new_person": {
      required("name", m.name.quote);
      newNameCheck(m.name.value);
      const { kind, name, ...fields } = m;
      const { kept, firmId } = keepFound(fields as Fields, "");
      body = { kind, name, ...kept, firmId };
      break;
    }
    case "update_person": {
      requiredPerson("person", m.person);
      const { kept, firmId } = keepFound(m.set as Fields, "set.");
      if (Object.keys(kept).length === 0) requiredOk = false; // nothing left to change
      body = { kind: m.kind, person: m.person, set: kept, ...(kept.firm ? { firmId } : {}) };
      break;
    }
    case "new_task": {
      requiredPerson("person", m.person);
      const due = dateFor(m.duePhrase, true); // a dated task needs its date phrase quoted
      body = { ...m, due };
      break;
    }
    case "update_task": {
      requiredPerson("person", m.person);
      const due = dateFor(m.duePhrase, true);
      body = { ...m, due };
      break;
    }
    case "close_task": {
      requiredPerson("person", m.person);
      required("evidence", m.evidence.quote);
      body = { ...m };
      break;
    }
    case "new_intro": {
      requiredPerson("from", m.from);
      requiredPerson("to", m.to);
      required("evidence", m.evidence.quote);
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

  const state: State = !requiredOk ? "suggested_not_added" : needsAnswer ? "needs_answer" : "ready";
  const values = Object.values(quotes);
  const share = values.length ? values.filter(Boolean).length / values.length : 0;
  const confidence = Math.round((state === "ready" ? 0.6 + 0.4 * share : state === "needs_answer" ? 0.3 + 0.3 * share : 0.3 * share) * 100) / 100;

  return {
    ...body,
    id: crypto.randomUUID(),
    confidence,
    check: { quotes, dateFromCode, secondOpinion: "not_needed" },
    state,
  } as Suggestion;
}
