// STAND-IN, not the real contract.
//
// These are the shapes from 01-shared-data-formats.md (sections 1-7, 10, 11) that the page needs
// today. lib/contracts.ts on main still only holds the old pipeline types, and the shared-contract
// PR hasn't landed yet. Nothing here changes lib/contracts.ts.
//
// When the contracts PR merges: delete this file and import the same names from "@/lib/contracts".
// Keep this file a straight copy of the doc. Don't add or rename fields here.

export type ISODate = string;
export type ISOTime = string;
export type UserId = string;
export type Id = string;

export type Stage = "to_reach" | "emailed" | "chat_booked" | "chatted" | "introduced_you";
export type FieldSource = "you" | "ai" | "import";

export type FirmKind = "bank" | "private_equity" | "other";
export interface Firm {
  id: string;
  name: string;
  kind: FirmKind;
  aliases: string[];
  groups: string[];
  ownerId: UserId | null;
}

export type PersonField = "name" | "title" | "firmId" | "group" | "city" | "stage";

export interface Person {
  id: Id;
  ownerId: UserId;
  name: string;
  firstNameOnly: boolean;
  nicknames: string[];
  title: string | null;
  firmId: string | null;
  group: string | null;
  city: string | null;
  stage: Stage;
  readonly introducedBy: { personId: Id; name: string; removed: boolean }[];
  cameThrough: string | null;
  fieldSources: Partial<Record<PersonField, FieldSource>>;
  lastTouch: ISODate | null;
  createdAt: ISOTime;
  updatedAt: ISOTime;
  removedAt: ISOTime | null;
}

export type NoteSource = "typed" | "voice" | "quick_log" | "import";
export type QuickRating = "great" | "ok" | "not_useful";
export type QuickAction = "thank_you" | "follow_up_2_weeks" | "will_intro";

export interface Note {
  id: Id;
  ownerId: UserId;
  personId: Id | null;
  text: string;
  source: NoteSource;
  quickLog: { rating: QuickRating; actions: QuickAction[] } | null;
  writtenOn: ISODate;
  status: "draft" | "in_review" | "saved" | "ai_failed";
  createdAt: ISOTime;
}

export type TaskKind = "thank_you" | "follow_up" | "reach_out" | "chat" | "add_notes";

export interface Task {
  id: Id;
  ownerId: UserId;
  personId: Id;
  kind: TaskKind;
  label: string;
  due: ISODate | null;
  duePhrase: string | null;
  status: "open" | "done";
  doneAt: ISOTime | null;
  doneByNoteId: Id | null;
  sourceNoteId: Id | null;
  setBy: FieldSource;
}

export interface IntroLink {
  id: Id;
  ownerId: UserId;
  fromPersonId: Id;
  toPersonId: Id;
  sourceNoteId: Id | null;
  createdAt: ISOTime;
}

export interface Quoted<T> { value: T; quote: string | null }

export type PersonRef =
  | { existingId: Id; quote: string }
  | { newName: Quoted<string> };

interface Checked {
  id: Id;
  confidence: number;
  check: {
    quotes: Record<string, boolean>;
    dateFromCode: boolean;
    secondOpinion: "agree" | "disagree" | "unavailable" | "not_needed";
  };
  state: "ready" | "needs_answer" | "suggested_not_added";
}

type PersonFields = {
  title?: Quoted<string>;
  firm?: Quoted<string>;
  group?: Quoted<string>;
  city?: Quoted<string>;
  stage?: Quoted<Stage>;
};

export type Suggestion = Checked & (
  | ({ kind: "new_person"; name: Quoted<string>; firmId: string | null } & PersonFields)
  | { kind: "update_person"; person: PersonRef; set: PersonFields; firmId?: string | null }
  | { kind: "new_task"; person: PersonRef; taskKind: TaskKind; label: string;
      duePhrase: Quoted<string> | null; due: ISODate | null }
  | { kind: "update_task"; taskId: Id; person: PersonRef; duePhrase: Quoted<string>; due: ISODate | null }
  | { kind: "close_task"; taskId: Id; person: PersonRef; evidence: Quoted<string> }
  | { kind: "new_intro"; from: PersonRef; to: PersonRef; evidence: Quoted<string> }
  | { kind: "timeline"; person: PersonRef; text: Quoted<string> }
);

export type QuestionKind = "which_firm" | "same_person" | "which_person" | "date" | "group" | "name" | "overwrite_yours" | "other";

export interface QuickQuestion {
  id: Id;
  kind: QuestionKind;
  suggestionId: Id | null;
  prompt: string;
  quote: string | null;
  options: { label: string; value: string }[];
  defaultValue: string | null;
  blocksSaving: boolean;
}

export interface AnalyzeInput {
  noteText: string;
  writtenOn: ISODate;
  people: Pick<Person, "id" | "name" | "nicknames" | "firmId" | "group" | "fieldSources" | "removedAt">[];
  openTasks: Pick<Task, "id" | "personId" | "kind" | "due" | "label">[];
  introLinks: Pick<IntroLink, "fromPersonId" | "toPersonId">[];
  userFirms: Firm[];
}

export type AnalyzeResult =
  | { kind: "review"; suggestions: Suggestion[]; questions: QuickQuestion[]; secondOpinion: "done" | "unavailable" }
  | { kind: "rejected"; code: "EMPTY_NOTE" | "NOT_NETWORKING_NOTE" | "UNSAFE_INSTRUCTION"; message: string }
  | { kind: "failed"; message: string };

export interface Change { id: Id; summary: string; undoable: boolean }

// The subset of the shared Db interface the page uses so far. Same signatures as the doc.
export interface DbPreview {
  listPeople(): Promise<Person[]>;
  listTasks(filter?: { status?: Task["status"] }): Promise<Task[]>;
  listIntroLinks(): Promise<IntroLink[]>;
  listFirms(): Promise<Firm[]>;
  saveDraftNote(note: Pick<Note, "text" | "source" | "quickLog" | "writtenOn" | "personId">): Promise<Note>;
}
