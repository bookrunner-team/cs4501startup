import { addDaysISO, formatDay, isISODate } from "@/lib/clock";
import type { DbPreview, ISODate, Id, Note, Person, QuickAction, QuickRating, Task } from "./contract-preview";

export const RATINGS: { value: QuickRating; label: string }[] = [
  { value: "great", label: "Great chat" },
  { value: "ok", label: "OK" },
  { value: "not_useful", label: "Not useful" },
];

export const ACTIONS: { value: QuickAction; label: string }[] = [
  { value: "thank_you", label: "Thank-you" },
  { value: "follow_up_2_weeks", label: "Follow up in 2 weeks" },
  { value: "will_intro", label: "They'll intro someone" },
];

const RATING_LABEL = Object.fromEntries(RATINGS.map((r) => [r.value, r.label])) as Record<QuickRating, string>;
const ACTION_LABEL = Object.fromEntries(ACTIONS.map((a) => [a.value, a.label])) as Record<QuickAction, string>;

export type ImpliedTask = Pick<Task, "kind" | "label" | "due" | "duePhrase" | "setBy">;

// What each tap means. Dates come from code, never a guess: "They'll intro someone" has no date,
// so its reminder has none either.
export function quickLogTasks(actions: QuickAction[], person: Pick<Person, "name">, writtenOn: ISODate): ImpliedTask[] {
  return actions.map((action): ImpliedTask => {
    switch (action) {
      case "thank_you":
        return { kind: "thank_you", label: `Send ${person.name} a thank-you`, due: addDaysISO(writtenOn, 1), duePhrase: "tomorrow", setBy: "you" };
      case "follow_up_2_weeks":
        return { kind: "follow_up", label: `Follow up with ${person.name}`, due: addDaysISO(writtenOn, 14), duePhrase: "in 2 weeks", setBy: "you" };
      case "will_intro":
        return { kind: "follow_up", label: `Check whether ${person.name} made the intro`, due: null, duePhrase: null, setBy: "you" };
    }
  });
}

export function quickLogText(rating: QuickRating, actions: QuickAction[]): string {
  return ["Quick log: " + RATING_LABEL[rating], ...actions.map((a) => ACTION_LABEL[a])].join(" · ");
}

export interface QuickLogInput {
  personId: Id;
  rating: QuickRating;
  actions: QuickAction[];
  writtenOn: ISODate;
}

export type QuickLogResult =
  | { ok: true; note: Note; tasks: Task[]; message: string }
  | { ok: false; message: string };

const isRating = (v: unknown): v is QuickRating => RATINGS.some((r) => r.value === v);
const isAction = (v: unknown): v is QuickAction => ACTIONS.some((a) => a.value === v);

function summary(person: Pick<Person, "name">, rating: QuickRating, tasks: Task[]): string {
  const how = rating === "great" ? "a great chat" : rating === "ok" ? "an OK chat" : "a chat";
  const added = tasks.map((t) => (t.due ? `${t.label} (${formatDay(t.due)})` : t.label));
  return `Logged ${how} with ${person.name}.` + (added.length ? ` Added: ${added.join(", ")}.` : "");
}

// The one-tap log: no AI call. Input comes from a server action, so every field is checked here.
export async function saveQuickLog(db: DbPreview, input: QuickLogInput): Promise<QuickLogResult> {
  const actions: unknown = input?.actions;
  if (
    !isRating(input?.rating) ||
    !Array.isArray(actions) ||
    !actions.every(isAction) ||
    new Set(actions).size !== actions.length ||
    !isISODate(input?.writtenOn)
  ) {
    return { ok: false, message: "Couldn't log that. Try again." };
  }

  try {
    const person = (await db.listPeople()).find((p) => p.id === input.personId && p.removedAt === null);
    if (!person) return { ok: false, message: "Pick who the chat was with." };

    const note = await db.saveDraftNote({
      text: quickLogText(input.rating, actions),
      source: "quick_log",
      quickLog: { rating: input.rating, actions },
      writtenOn: input.writtenOn,
      personId: person.id,
    });
    const tasks = (await db.listTasks()).filter((t) => t.sourceNoteId === note.id);
    return { ok: true, note, tasks, message: summary(person, input.rating, tasks) };
  } catch {
    return { ok: false, message: "Couldn't log that. Try again." };
  }
}
