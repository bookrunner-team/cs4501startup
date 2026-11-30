// One recorded model answer. `people` and `openTasks` are the ids the prompt had at
// recording time, so replay can swap them for the current account's ids.
export interface Recording {
  key: string; // recordingKey(note, writtenOn); drafts and briefs: recordingKey(prompt, "prompt")
  kind?: "analyze" | "draft" | "brief";
  note: string;
  writtenOn: string;
  source: "recorded" | "hand-written"; // hand-written = starter answers until `npm run record` runs
  model: string | null;
  recordedAt: string;
  people: Record<string, string>; // id -> name
  openTasks: Record<string, string>; // id -> label
  response: unknown; // exactly what the model returned
}
