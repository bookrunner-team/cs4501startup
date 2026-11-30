// STAND-IN until Ausdin's Db lands (lib/db, or lib/fakes/memory-db.ts in the contracts PR).
// Kept in memory and seeded with the 7 sample people. It implements only the part of the shared
// Db interface the page calls so far, with the same signatures. Delete this file when the real
// Db is available and switch app/actions/db.ts over to it.

import type { DbPreview, Firm, ISODate, IntroLink, Note, Person, Task, UserId } from "@/lib/ui/contract-preview";
import { quickLogTasks } from "@/lib/ui/quick-log";
import { buildSeed } from "./seed";

export interface StandInDb extends DbPreview {
  readonly ownerId: UserId;
}

let counter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function createStandInDb(ownerId: UserId, today: ISODate): StandInDb {
  const seed = buildSeed(ownerId, today);
  const people: Person[] = seed.people;
  const tasks: Task[] = seed.tasks;
  const links: IntroLink[] = seed.introLinks;
  const notes: Note[] = seed.notes;
  const firms: Firm[] = [];

  const withIntroducers = (p: Person): Person => ({
    ...p,
    introducedBy: links
      .filter((l) => l.toPersonId === p.id)
      .map((l) => people.find((x) => x.id === l.fromPersonId))
      .filter((x): x is Person => Boolean(x))
      .map((x) => ({ personId: x.id, name: x.removedAt ? "Removed person" : x.name, removed: x.removedAt !== null })),
  });

  return {
    ownerId,
    async listPeople() {
      return people.map(withIntroducers);
    },
    async listTasks(filter) {
      return tasks.filter((t) => !filter?.status || t.status === filter.status).map((t) => ({ ...t }));
    },
    async listIntroLinks() {
      return links.map((l) => ({ ...l }));
    },
    async listFirms() {
      return firms.map((f) => ({ ...f }));
    },
    async saveDraftNote(input) {
      const note: Note = {
        id: newId("note"),
        ownerId,
        personId: input.personId,
        text: input.text,
        source: input.source,
        quickLog: input.quickLog,
        writtenOn: input.writtenOn,
        // A quick log is finished as soon as it's tapped; anything typed still needs review.
        status: input.source === "quick_log" ? "saved" : "draft",
        createdAt: new Date().toISOString(),
      };
      notes.push(note);

      // OPEN QUESTION for the contract (see the hand-off notes): the stand-in assumes
      // saveDraftNote creates the tasks a quick log implies, since Db has no other way to add them.
      const person = people.find((p) => p.id === input.personId);
      if (input.source === "quick_log" && input.quickLog && person) {
        for (const draft of quickLogTasks(input.quickLog.actions, person, input.writtenOn)) {
          tasks.push({ ...draft, id: newId("task"), ownerId, personId: person.id, status: "open", doneAt: null, doneByNoteId: null, sourceNoteId: note.id });
        }
        person.lastTouch = input.writtenOn;
        person.updatedAt = note.createdAt;
      }
      return { ...note };
    },
  };
}
