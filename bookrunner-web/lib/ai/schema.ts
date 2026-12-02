// The shape the model must return, built from ModelSuggestion (lib/contracts.ts).
//
// Every object is strict: a field the contract doesn't have (due, firmId, state,
// confidence, a person field on a task) makes the whole output invalid, so the model
// can't fill in what code is meant to work out. schema.test.ts checks at compile time
// that this schema and ModelSuggestion are exactly the same type.

import { z } from "zod";
import type { ModelSuggestion } from "../contracts";

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const quoted = <T extends z.ZodType>(value: T) => z.strictObject({ value, quote: z.string().nullable() });
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const stage = z.enum(["to_reach", "emailed", "chat_booked", "chatted", "introduced_you"]);
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const taskKind = z.enum(["thank_you", "follow_up", "reach_out", "chat", "add_notes"]);
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const personRef = z.union([
  z.strictObject({ existingId: z.string(), quote: z.string() }),
  z.strictObject({ newName: quoted(z.string()) }),
]);
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const personFields = {
  title: quoted(z.string()).optional(),
  firm: quoted(z.string()).optional(),
  group: quoted(z.string()).optional(),
  city: quoted(z.string()).optional(),
  stage: quoted(stage).optional(),
};
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const modelSuggestionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("new_person"), name: quoted(z.string()), ...personFields }),
  z.strictObject({ kind: z.literal("update_person"), person: personRef, set: z.strictObject(personFields) }),
  z.strictObject({ kind: z.literal("new_task"), person: personRef, taskKind, label: z.string(), duePhrase: quoted(z.string()).nullable() }),
  z.strictObject({ kind: z.literal("update_task"), taskId: z.string(), person: personRef, duePhrase: quoted(z.string()) }),
  z.strictObject({ kind: z.literal("close_task"), taskId: z.string(), person: personRef, evidence: quoted(z.string()) }),
  z.strictObject({ kind: z.literal("new_intro"), from: personRef, to: personRef, evidence: quoted(z.string()) }),
  z.strictObject({ kind: z.literal("timeline"), person: personRef, text: quoted(z.string()) }),
]);
// Stryker restore all

// verdict lets the model flag a note that isn't about networking, or that tries to
// give the app instructions; code checks for instructions on its own first.
export const VERDICTS = ["networking_note", "off_topic", "contains_instructions"] as const;
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const modelOutputSchema = z.strictObject({ verdict: z.enum(VERDICTS), suggestions: z.array(modelSuggestionSchema) });
// Stryker restore all
export type ModelOutput = { verdict: (typeof VERDICTS)[number]; suggestions: ModelSuggestion[] };

// Sent to the model as structured output. Anthropic's structured outputs support anyOf
// but not oneOf (which zod uses for discriminated unions), and don't need $schema.
//
// Anthropic also allows at most 16 fields with a union type (anyOf, or a type list like
// ["string", "null"]). Every quote is nullable, which alone is 21, so the model is sent
// quotes as plain strings, "" meaning "not in the note", and blankQuotesToNull turns ""
// back into null before the answer is checked. ModelSuggestion doesn't change.
export const MAX_UNION_FIELDS = 16;
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const NO_QUOTE_HINT = 'Exact words from the note, or "" if the note doesn\'t say it.';
// Stryker restore all

export function forAnthropic(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(forAnthropic);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([k]) => k !== "$schema")
      .map(([k, v]) => [k === "oneOf" ? "anyOf" : k, k === "properties" ? plainQuotes(forAnthropic(v)) : forAnthropic(v)]),
  );
}

// { quote: { type: ["string", "null"] } } -> { quote: { type: "string", description } }
function plainQuotes(properties: unknown): unknown {
  if (!properties || typeof properties !== "object") return properties;
  const quote = (properties as Record<string, unknown>).quote as { type?: unknown } | undefined;
  if (!quote || !Array.isArray(quote.type) || !quote.type.includes("null")) return properties;
  return { ...properties, quote: { type: "string", description: NO_QUOTE_HINT } };
}

/** The model's "" quotes back to null, for value/quote pairs only. */
export function blankQuotesToNull(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(blankQuotesToNull);
  if (!node || typeof node !== "object") return node;
  const entries = Object.entries(node).map(([k, v]) => [k, blankQuotesToNull(v)] as const);
  const obj = Object.fromEntries(entries) as Record<string, unknown>;
  if ("value" in obj && obj.quote === "") obj.quote = null;
  return obj;
}

export const modelJsonSchema = forAnthropic(z.toJSONSchema(modelOutputSchema)) as Record<string, unknown>;
/** What analyze checks the model's answer against: "" quotes become null first. */
export const modelAnswerShape = z.preprocess(blankQuotesToNull, modelOutputSchema);
