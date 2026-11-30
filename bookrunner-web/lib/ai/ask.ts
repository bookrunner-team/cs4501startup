// One model call with the AI step's rules: a time limit, one retry on broken JSON or a
// wrong shape (telling the model what was wrong), and no retry after a timeout.
// analyzeNote, drafts and briefs all use it.

import type { z } from "zod";
import type { LlmClient } from "../contracts";
import { LlmError } from "../llm/client";

export class Timeout extends Error {}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Timeout()), ms); }),
  ]).finally(() => clearTimeout(timer));
}

export type AskResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "timeout" | "broken" }
  | { ok: false; reason: "user"; message: string }; // an error meant for the student, e.g. "no recording"

export async function askJson<T>(opts: {
  llm: LlmClient;
  system: string;
  user: (retryNote: string | null) => string;
  jsonSchema: object;
  shape: z.ZodType<T>;
  timeoutMs: number;
}): Promise<AskResult<T>> {
  let retryNote: string | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let raw: unknown;
    try {
      raw = await withTimeout(opts.llm.completeJson(opts.system, opts.user(retryNote), opts.jsonSchema), opts.timeoutMs);
    } catch (error) {
      if (error instanceof Timeout) return { ok: false, reason: "timeout" }; // no retry: it would double the wait
      if (error instanceof Error && "userMessage" in error && typeof error.userMessage === "string") return { ok: false, reason: "user", message: error.userMessage };
      if (!(error instanceof LlmError)) throw error;
      retryNote = "Your previous answer was not valid JSON. Answer again with valid JSON only.";
      continue;
    }
    const parsed = opts.shape.safeParse(raw);
    if (parsed.success) return { ok: true, value: parsed.data };
    const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(top)"}: ${i.message}`).join("; ");
    retryNote = `Your previous answer did not match the required shape (${issues}). Answer again using only the fields in the schema.`;
  }
  return { ok: false, reason: "broken" };
}
