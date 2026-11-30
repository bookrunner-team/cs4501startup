// Helpers for testing the AI step: an AnalyzeInput built from the 7 sample people, and
// a scripted model. Test-only; nothing in the app imports this.

import type { AnalyzeInput, Db, ModelSuggestion } from "../contracts";
import { createMemoryDb, createMemoryStore } from "../fakes/memory-db";
import { FakeLlmClient } from "../llm/client";

export async function inputFrom(db: Db, noteText: string, writtenOn = "2026-10-21"): Promise<AnalyzeInput> {
  const firms = await db.listFirms();
  return {
    noteText,
    writtenOn,
    people: (await db.listPeople()).map(({ id, name, nicknames, firmId, group, fieldSources, removedAt }) => ({ id, name, nicknames, firmId, group, fieldSources, removedAt })),
    openTasks: (await db.listTasks({ status: "open" })).map(({ id, personId, kind, due, label }) => ({ id, personId, kind, due, label })),
    introLinks: (await db.listIntroLinks()).map(({ fromPersonId, toPersonId }) => ({ fromPersonId, toPersonId })),
    userFirms: firms.filter((f) => f.ownerId !== null),
  };
}

// A fresh seeded db, an input for this note, and a way to look people and tasks up by name.
export async function sampleNote(noteText: string, writtenOn = "2026-10-21") {
  const db = createMemoryDb({ store: createMemoryStore(), userId: "test-user" });
  const input = await inputFrom(db, noteText, writtenOn);
  const personId = (name: string) => {
    const p = input.people.find((x) => x.name === name);
    if (!p) throw new Error(`${name} is not a sample person`);
    return p.id;
  };
  const openTask = (label: string) => {
    const t = input.openTasks.find((x) => x.label === label);
    if (!t) throw new Error(`No open task "${label}"`);
    return t.id;
  };
  return { db, input, personId, openTask };
}

// A model that answers with these suggestions (once per entry; pass several for retries).
export function modelSays(...answers: (ModelSuggestion[] | unknown)[]): FakeLlmClient {
  return new FakeLlmClient(answers.map((a) => (Array.isArray(a) ? { verdict: "networking_note", suggestions: a } : a)));
}
