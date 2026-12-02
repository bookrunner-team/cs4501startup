// Shared data formats (01-shared-data-formats.md), as TypeScript.
//
// Types and function signatures only, no logic. Nobody changes this file alone:
// additions (a new optional field) need all three of us to agree on the pull request;
// renames and removals need all three too. Coding agents must stop and ask first.
//
// Sections 1–11 below are what the rest of the app sees. The "AI step internals"
// section at the bottom is the pipeline already on `main`; it stays here only until
// the AI step moves to lib/ai, and nothing outside the AI step should import it.

import type { Firm as LegacyFirm, Contact as LegacyContact, Draft as LegacyDraft } from "./types";

// ─── 1. Values used everywhere ────────────────────────────────────────────────

export type ISODate = string; // "2026-11-30" (a calendar day, no time)
export type ISOTime = string; // "2026-11-29T19:25:00Z"
export type UserId = string; // Supabase auth user id
export type Id = string; // uuid

export type Stage = "to_reach" | "emailed" | "chat_booked" | "chatted" | "introduced_you";

// Who last set a field. "you" is shown as "set by you" and the AI may never overwrite it.
export type FieldSource = "you" | "ai" | "import";

export type FirmKind = "bank" | "private_equity" | "other";
export interface Firm {
  id: string;
  name: string;
  kind: FirmKind;
  aliases: string[];
  groups: string[];
  ownerId: UserId | null; // null = built-in list (lib/firms/data.ts); set = a firm this user added
}

// ─── 2. Person ────────────────────────────────────────────────────────────────

export type PersonField = "name" | "title" | "firmId" | "group" | "city" | "stage";

export interface Person {
  id: Id;
  ownerId: UserId; // every row belongs to exactly one user (F14)
  name: string; // "Sarah Chen", or "Dana" when only a first name is known
  firstNameOnly: boolean; // true shows an "add last name" hint
  nicknames: string[]; // ["Benji"] — learned from "same person?" answers
  title: string | null; // "Analyst", "Associate", "VP", "MD"...
  firmId: string | null; // null until the firm is known or answered
  group: string | null; // "M&A", "RX", "TMT"...
  city: string | null;
  stage: Stage;
  // Who introduced you is NOT stored here. IntroLink (section 5) is the only source of truth.
  // listPeople() fills this read-only field from IntroLink so the page can show "via" tags.
  readonly introducedBy: { personId: Id; name: string; removed: boolean }[]; // usually 0 or 1, can be 2+
  cameThrough: string | null; // free text when not a person: "Info session", "Cold email"
  fieldSources: Partial<Record<PersonField, FieldSource>>;
  lastTouch: ISODate | null;
  createdAt: ISOTime;
  updatedAt: ISOTime;
  archivedAt?: ISOTime | null; // hidden from active views while retaining the contact and history
  removedAt: ISOTime | null; // soft delete, so chains through this person don't break
}

// ─── 3. Note ──────────────────────────────────────────────────────────────────

export type NoteSource = "typed" | "voice" | "quick_log" | "import";
export type QuickRating = "great" | "ok" | "not_useful";
export type QuickAction = "thank_you" | "follow_up_2_weeks" | "will_intro";

export interface Note {
  id: Id;
  ownerId: UserId;
  personId: Id | null; // set for quick logs and after review
  text: string; // exactly what the user typed or said (max 5,000 chars)
  source: NoteSource;
  quickLog: { rating: QuickRating; actions: QuickAction[] } | null;
  writtenOn: ISODate; // the day the note was written; all relative dates count from here
  status: "draft" | "in_review" | "saved" | "ai_failed"; // "ai_failed" keeps the note as a draft
  createdAt: ISOTime;
}

// ─── 4. Task ──────────────────────────────────────────────────────────────────

export type TaskKind = "thank_you" | "follow_up" | "reach_out" | "chat" | "add_notes";

export interface Task {
  id: Id;
  ownerId: UserId;
  personId: Id;
  kind: TaskKind;
  label: string; // "Follow up with Ben Kim"
  due: ISODate | null; // null = no date yet (never invented)
  duePhrase: string | null; // the words the date came from: "after Thanksgiving"
  status: "open" | "done";
  doneAt: ISOTime | null;
  doneByNoteId: Id | null; // set when a later note finished it (F3)
  sourceNoteId: Id | null;
  setBy: FieldSource;
}

// ─── 5. Introduction link ─────────────────────────────────────────────────────

// The ONLY place introductions are stored. A person can have more than one introducer.
// The "via" tag shows the first one, with "+1" if there are more.
export interface IntroLink {
  id: Id;
  ownerId: UserId;
  fromPersonId: Id; // the introducer ("via Jordan")
  toPersonId: Id;
  sourceNoteId: Id | null;
  createdAt: ISOTime;
}
// The chain at the top of the panel: You › Jordan Lee › Sarah Chen
export interface IntroChain {
  chain: { personId: Id; name: string; removed: boolean }[]; // root first, the person last
  branch: { personId: Id; name: string }[]; // people this person introduced
}

// ─── 6. AI suggestion ─────────────────────────────────────────────────────────
// Every note goes model → suggestions → code check → review step → database.
// 1. Each kind of suggestion has its own exact shape.
// 2. Every value the model fills in carries its own quote from the note.

// A value the model filled in, with the exact words from the note that back it.
export interface Quoted<T> {
  value: T;
  quote: string | null; // null = the model admits it's not in the note
}

// Who a suggestion is about.
export type PersonRef =
  | { existingId: Id; quote: string } // "Ben" matched to Ben Kim
  | { newName: Quoted<string> }; // someone not in the app yet

// What code adds after the model answers. The model never fills these in.
interface Checked {
  id: Id;
  confidence: number; // 0..1, from the checks below, not from the model's say-so
  check: {
    quotes: Record<string, boolean>; // field path -> quote found in the note (case and spacing ignored)
    dateFromCode: boolean; // code worked out `due` from duePhrase with resolveDate
    secondOpinion: "agree" | "disagree" | "unavailable" | "not_needed";
  };
  state: "ready" | "needs_answer" | "suggested_not_added";
}

type PersonFields = {
  title?: Quoted<string>;
  firm?: Quoted<string>; // the firm as written: "GS", "Evr"
  group?: Quoted<string>;
  city?: Quoted<string>;
  stage?: Quoted<Stage>;
};

export type Suggestion = Checked &
  (
    | ({ kind: "new_person"; name: Quoted<string>; firmId: string | null /* code, via resolveFirm */ } & PersonFields)
    | { kind: "update_person"; person: PersonRef; set: PersonFields; firmId?: string | null }
    | {
        kind: "new_task";
        person: PersonRef;
        taskKind: TaskKind;
        label: string;
        duePhrase: Quoted<string> | null; // "ping him after Thanksgiving" -> value "after Thanksgiving"
        due: ISODate | null; // code, via resolveDate(duePhrase.value, writtenOn)
      }
    | { kind: "update_task"; taskId: Id; person: PersonRef; duePhrase: Quoted<string>; due: ISODate | null }
    | { kind: "close_task"; taskId: Id; person: PersonRef; evidence: Quoted<string> } // "talked to Jordan"
    | { kind: "new_intro"; from: PersonRef; to: PersonRef; evidence: Quoted<string> } // "Jordan intro'd me to Sarah"
    | { kind: "timeline"; person: PersonRef; text: Quoted<string> }
  );

// What the model is asked to return: the same union minus everything code fills in.
// lib/ai builds the model's JSON schema from this type, so the model can't return a
// shape the app doesn't understand.
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type ModelSuggestion = DistributiveOmit<Suggestion, "id" | "confidence" | "check" | "state" | "due" | "firmId">;

// ─── 7. Quick question ────────────────────────────────────────────────────────

export type QuestionKind =
  | "which_firm"
  | "same_person"
  | "which_person"
  | "date"
  | "group"
  | "name"
  | "overwrite_yours"
  | "other";

export interface QuickQuestion {
  id: Id;
  kind: QuestionKind;
  suggestionId: Id | null;
  prompt: string; // 'Did "GS" mean Goldman Sachs?'
  quote: string | null; // the words from the note, shown in bold
  options: { label: string; value: string }[];
  defaultValue: string | null; // best guess, pre-selected
  blocksSaving: boolean; // true only for which_firm, same_person, which_person, name
}
// At most 3 questions per note. If more would be needed, the lowest-confidence items become "suggested_not_added".
export const MAX_QUESTIONS_PER_NOTE = 3;

// ─── 8. Drafts and prep briefs ────────────────────────────────────────────────

export type DraftKind = "thank_you" | "bump" | "intro_email";

export interface Claim {
  text: string;
  evidence: string; // exact words from this person's notes
}

export interface Draft {
  personId: Id;
  kind: DraftKind;
  subject: string;
  greetingName: string;
  paragraphs: string[];
  signoff: string;
  claims: Claim[]; // every personal detail in the draft, with its evidence
  removed: string[]; // claims the check dropped because no note backed them
}

export interface PrepBrief {
  personId: Id;
  summary: string; // two lines: who they are, how you met
  points: { text: string; evidence: string; noteId: Id }[]; // what you know, each tied to a note
  askAbout: string[]; // suggested questions (labelled as suggestions, not facts)
  openTasks: Pick<Task, "id" | "label" | "due">[];
}

export type DraftResult = { kind: "ok"; draft: Draft } | { kind: "failed"; message: string };
export type BriefResult = { kind: "ok"; brief: PrepBrief } | { kind: "failed"; message: string };

// ─── 9. Peer tip ──────────────────────────────────────────────────────────────

export interface PeerTip {
  id: Id;
  topic: string; // "Lazard RX", "Timing"
  text: string; // "Most students got in through an introduction, not a cold email."
  contributors: number; // shown only when >= 5
  sample: boolean; // true for the labelled demo tips
}
export const MIN_PEER_CONTRIBUTORS = 5;

// ─── 10. Functions between the parts ──────────────────────────────────────────

// Page → AI step (Ausdin implements, Sean calls)
// HTTP: POST /api/notes/analyze  (signed in; 401 otherwise; 429 over the usage cap)
export interface AnalyzeInput {
  noteText: string;
  writtenOn: ISODate;
  people: Pick<Person, "id" | "name" | "nicknames" | "firmId" | "group" | "fieldSources" | "removedAt">[];
  openTasks: Pick<Task, "id" | "personId" | "kind" | "due" | "label">[];
  introLinks: Pick<IntroLink, "fromPersonId" | "toPersonId">[]; // so the AI step can spot loops and repeats
  userFirms: Firm[]; // firms this user added, on top of the built-in list
}
export type AnalyzeResult =
  | { kind: "review"; suggestions: Suggestion[]; questions: QuickQuestion[]; secondOpinion: "done" | "unavailable" }
  | { kind: "rejected"; code: "EMPTY_NOTE" | "NOT_NETWORKING_NOTE" | "UNSAFE_INSTRUCTION"; message: string }
  | { kind: "failed"; message: string }; // the page keeps the note as a draft
export type AnalyzeNote = (input: AnalyzeInput) => Promise<AnalyzeResult>;

// Re-check after the user answers. Pure code, no AI call.
export type ApplyAnswers = (result: AnalyzeResult & { kind: "review" }, answers: Record<Id, string>) => AnalyzeResult;

// Drafts and briefs. HTTP: POST /api/drafts { personId, kind } and POST /api/briefs { personId }
// Same sign-in, usage cap and fake-AI rules as /api/notes/analyze.
export type DraftMessage = (personId: Id, kind: DraftKind) => Promise<DraftResult>;
export type PrepBriefFor = (personId: Id) => Promise<BriefResult>;

// Dates are always worked out here, never by the model.
export interface ResolvedDate {
  date: ISODate | null;
  rule: string;
  ask: boolean;
}
export type ResolveDate = (phrase: string, writtenOn: ISODate) => ResolvedDate;
// resolveDate("after Thanksgiving", "2026-11-23") -> { date: "2026-11-30", rule: "monday_after_holiday", ask: true }
// resolveDate("soon", "2026-11-23")              -> { date: null, rule: "vague", ask: true }

// Page → database (Ausdin implements in lib/db, Sean calls through server actions).
// Every function reads the user from the session. None takes an ownerId from the page.
export interface Db {
  listPeople(): Promise<Person[]>;
  listTasks(filter?: { status?: Task["status"] }): Promise<Task[]>;
  listIntroLinks(): Promise<IntroLink[]>;
  getChain(personId: Id): Promise<IntroChain>;
  getHistory(personId: Id): Promise<{ notes: Note[]; tasks: Task[] }>;

  saveDraftNote(note: Pick<Note, "text" | "source" | "quickLog" | "writtenOn" | "personId">): Promise<Note>;
  saveReviewedNote(noteId: Id, accepted: Suggestion[], answers: Record<Id, string>): Promise<Change>;
  setPersonArchived(personId: Id, archived: boolean): Promise<Change>;
  updateField(personId: Id, field: PersonField, value: unknown): Promise<Change>; // marks the field "you"
  setTaskStatus(taskId: Id, status: Task["status"]): Promise<Change>;
  mergePeople(keepId: Id, dropId: Id): Promise<Change>;
  removePerson(personId: Id): Promise<Change>; // soft delete
  setIntroducers(personId: Id, introducerIds: Id[]): Promise<Change>; // editing the "Came through" cell

  listFirms(): Promise<Firm[]>; // built-in plus this user's own
  addFirm(firm: Pick<Firm, "name" | "kind" | "aliases" | "groups">): Promise<Firm>;
  undo(changeId: Id): Promise<void>;

  saveImport(rows: ImportedPerson[]): Promise<Change>; // used by Katie's import
  deleteMyData(): Promise<void>; // used by Katie's button
  getPeerTips(): Promise<PeerTip[]>;
}
export interface Change {
  id: Id;
  summary: string;
  undoable: boolean;
} // drives the Undo toast

// Excel (Katie implements in lib/excel, Sean places it on the page)
export interface ImportedPerson {
  name: string;
  title: string | null;
  firmText: string | null;
  group: string | null;
  city: string | null;
  introducedByName: string | null;
  lastTouch: ISODate | null;
  notes: string | null;
  sourceRow: number;
}
export interface ImportPreview {
  columns: { sheetColumn: string; mapsTo: keyof ImportedPerson | "ignore"; sure: boolean }[];
  rows: ImportedPerson[];
  questions: QuickQuestion[]; // duplicates, first-name-only introducers, unknown firms, filled-down cells
  skipped: { row: number; reason: string }[];
}
export type ParseWorkbook = (file: ArrayBuffer, existing: Person[]) => Promise<ImportPreview>;
export type FinishImport = (preview: ImportPreview, answers: Record<Id, string>) => ImportedPerson[];
export type ExportWorkbook = (people: Person[], tasks: Task[], links: IntroLink[]) => Promise<Blob>;

// ─── AI step internals (already on main; moving to lib/ai) ────────────────────
// Only lib/llm, lib/pipeline, lib/firms, lib/validation, app/api/extract and the eval
// scripts use these. They change without the three-way rule because they are Ausdin's.

export interface ExtractedContact {
  name: string;
  title: string | null;
  firmText: string;
  group: string | null;
  city: string | null;
}

export interface Extraction {
  contact: ExtractedContact;
  chatDate: string;
  referrals: ExtractedContact[];
  followUp: { afterDays: number; reason: string } | null;
  evidence: Record<string, string>;
}

export type FirmMatch =
  | { kind: "match"; firm: LegacyFirm }
  | { kind: "ambiguous"; options: LegacyFirm[] }
  | { kind: "unknown"; text: string };

export interface ValidationError {
  code:
    | "schema"
    | "firm_unknown"
    | "firm_ambiguous"
    | "group_unknown"
    | "title_invalid"
    | "ungrounded"
    | "recipient_mismatch"
    | "date_past"
    | "placeholder";
  field: string;
  message: string;
}

export interface LlmClient {
  completeJson(system: string, user: string, schema: object): Promise<unknown>;
}

export type Extractor = (note: string, today: string, previousErrors: ValidationError[]) => Promise<Extraction>;
export type DraftWriter = (
  contact: LegacyContact,
  note: string,
  previousErrors: ValidationError[],
) => Promise<LegacyDraft>;

export type FirmResolver = (text: string) => FirmMatch;
export type ExtractionValidator = (x: Extraction, note: string, today: string) => ValidationError[];
export type DraftValidator = (d: LegacyDraft, note: string, contact: LegacyContact) => ValidationError[];

export type PipelineResult =
  | { kind: "ok"; extraction: Extraction; draft: LegacyDraft; attempts: number; trace: ValidationError[][] }
  | { kind: "question"; prompt: string; options: string[]; attempts: number; trace: ValidationError[][] }
  | { kind: "failed"; errors: ValidationError[]; attempts: number; trace: ValidationError[][] };

// One retry on a bad answer, then failed (Feature 9, B25).
export const MAX_ATTEMPTS = 2;
