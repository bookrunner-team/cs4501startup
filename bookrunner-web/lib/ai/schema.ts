// The shape the model must return, built from ModelSuggestion (lib/contracts.ts).
//
// Every object is strict: a field the contract doesn't have (due, firmId, state,
// confidence, a person field on a task) makes the whole output invalid, so the model
// can't fill in what code is meant to work out. schema.test.ts checks at compile time
// that this schema and ModelSuggestion are exactly the same type.

import { z } from "zod";
import type { ModelSuggestion } from "../contracts";

const quoted = <T extends z.ZodType>(value: T) => z.strictObject({ value, quote: z.string().nullable() });

const stage = z.enum(["to_reach", "emailed", "chat_booked", "chatted", "introduced_you"]);
const taskKind = z.enum(["thank_you", "follow_up", "reach_out", "chat", "add_notes"]);

const personRef = z.union([
  z.strictObject({ existingId: z.string(), quote: z.string() }),
  z.strictObject({ newName: quoted(z.string()) }),
]);

const personFields = {
  title: quoted(z.string()).optional(),
  firm: quoted(z.string()).optional(),
  group: quoted(z.string()).optional(),
  city: quoted(z.string()).optional(),
  stage: quoted(stage).optional(),
};

export const modelSuggestionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("new_person"), name: quoted(z.string()), ...personFields }),
  z.strictObject({ kind: z.literal("update_person"), person: personRef, set: z.strictObject(personFields) }),
  z.strictObject({ kind: z.literal("new_task"), person: personRef, taskKind, label: z.string(), duePhrase: quoted(z.string()).nullable() }),
  z.strictObject({ kind: z.literal("update_task"), taskId: z.string(), person: personRef, duePhrase: quoted(z.string()) }),
  z.strictObject({ kind: z.literal("close_task"), taskId: z.string(), person: personRef, evidence: quoted(z.string()) }),
  z.strictObject({ kind: z.literal("new_intro"), from: personRef, to: personRef, evidence: quoted(z.string()) }),
  z.strictObject({ kind: z.literal("timeline"), person: personRef, text: quoted(z.string()) }),
]);

// verdict lets the model flag a note that isn't about networking, or that tries to
// give the app instructions; code checks for instructions on its own first.
export const VERDICTS = ["networking_note", "off_topic", "contains_instructions"] as const;
export const modelOutputSchema = z.strictObject({ verdict: z.enum(VERDICTS), suggestions: z.array(modelSuggestionSchema) });
export type ModelOutput = { verdict: (typeof VERDICTS)[number]; suggestions: ModelSuggestion[] };

// Sent to the model as structured output. Anthropic's structured outputs support anyOf
// but not oneOf (which zod uses for discriminated unions), and don't need $schema.
export function forAnthropic(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(forAnthropic);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([k]) => k !== "$schema")
      .map(([k, v]) => [k === "oneOf" ? "anyOf" : k, forAnthropic(v)]),
  );
}
export const modelJsonSchema = forAnthropic(z.toJSONSchema(modelOutputSchema)) as Record<string, unknown>;
