// Fake-AI mode (LLM_FAKE=1): the real AI step runs, but the model's answers come from
// lib/ai/recorded/*.json instead of the API. No key needed.
//
// Recordings are keyed by a hash of the note and the day it was written, not the whole
// prompt: the prompt holds database ids, which differ for every account and every fresh
// demo seed. When replaying, ids in the recorded answer are swapped for this account's
// ids by matching names (people) and labels (open tasks).

import { createHash } from "node:crypto";
import type { AnalyzeInput, LlmClient } from "../contracts";
import { RECORDINGS, type Recording } from "./recorded";

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const NO_RECORDING_MESSAGE = "No recording for this note. In fake mode only recorded notes work; run npm run record to add more.";
// Stryker restore all

export class NoRecordingError extends Error {
  readonly userMessage = NO_RECORDING_MESSAGE;
}

export function recordingKey(noteText: string, writtenOn: string): string {
  return createHash("sha256").update(`${writtenOn}\n${noteText}`).digest("hex").slice(0, 16);
}

// Recorded ids → this account's ids, by name and by task label.
function remap(recording: Recording, input: AnalyzeInput): (id: string) => string {
  const personByName = new Map(input.people.map((p) => [p.name, p.id]));
  const taskByLabel = new Map(input.openTasks.map((t) => [t.label, t.id]));
  const map = new Map<string, string>();
  for (const [oldId, name] of Object.entries(recording.people)) {
    const id = personByName.get(name);
    if (id) map.set(oldId, id);
  }
  for (const [oldId, label] of Object.entries(recording.openTasks)) {
    const id = taskByLabel.get(label);
    if (id) map.set(oldId, id);
  }
  return (id) => map.get(id) ?? id;
}

function swapIds(value: unknown, swap: (id: string) => string): unknown {
  if (Array.isArray(value)) return value.map((v) => swapIds(v, swap));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, (k === "existingId" || k === "taskId") && typeof v === "string" ? swap(v) : swapIds(v, swap)]),
    );
  }
  return value;
}

export function makeRecordedClient(input: AnalyzeInput, recordings: Recording[] = RECORDINGS): LlmClient {
  const key = recordingKey(input.noteText, input.writtenOn);
  return {
    async completeJson() {
      const recording = recordings.find((r) => r.key === key);
      if (!recording) throw new NoRecordingError(`No recording for key ${key}`);
      return swapIds(recording.response, remap(recording, input));
    },
  };
}

// Drafts and briefs: their prompts hold no database ids (notes are labelled N1, N2...),
// so the recording is keyed by the prompt itself.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const PROMPT_KEY_DATE = "prompt";
// Stryker restore all

export function promptKey(user: string): string {
  const promptOnly = user.replace(/\n\nYour previous answer[^\n]*\n/, "\n"); // a retry note doesn't change the answer
  return recordingKey(promptOnly, PROMPT_KEY_DATE);
}

export function makePromptRecordedClient(recordings: Recording[] = RECORDINGS): LlmClient {
  return {
    async completeJson(_system, user) {
      const key = promptKey(user);
      const recording = recordings.find((r) => r.key === key);
      if (!recording) throw new NoRecordingError(`No recording for key ${key}`);
      return recording.response;
    },
  };
}
