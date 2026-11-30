import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import type { ModelSuggestion } from "../contracts";
import { modelJsonSchema, modelOutputSchema, modelSuggestionSchema } from "./schema";

describe("model schema", () => {
  it("schema › model JSON schema is generated from ModelSuggestion", () => {
    // The zod schema and the contract type must be the same shape, both ways round.
    expectTypeOf<z.infer<typeof modelSuggestionSchema>>().toEqualTypeOf<ModelSuggestion>();

    const json = JSON.stringify(modelJsonSchema);
    for (const kind of ["new_person", "update_person", "new_task", "update_task", "close_task", "new_intro", "timeline"]) {
      expect(json).toContain(`"${kind}"`);
    }
    expect(json).not.toContain('"due"');
    expect(json).not.toContain('"firmId"');
    expect(json).not.toContain('"confidence"');
  });

  it("schema › model output with due or firmId filled in is rejected", () => {
    const task = { kind: "new_task", person: { existingId: "p-ben", quote: "Ben" }, taskKind: "follow_up", label: "Follow up", duePhrase: { value: "in 2 wks", quote: "in 2 wks" } };
    const person = { kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" } };
    expect(modelOutputSchema.safeParse({ verdict: "networking_note", suggestions: [task, person] }).success).toBe(true);
    expect(modelOutputSchema.safeParse({ verdict: "networking_note", suggestions: [{ ...task, due: "2026-11-04" }] }).success).toBe(false);
    expect(modelOutputSchema.safeParse({ verdict: "networking_note", suggestions: [{ ...person, firmId: "gs" }] }).success).toBe(false);
    expect(modelOutputSchema.safeParse({ verdict: "networking_note", suggestions: [{ ...task, state: "ready" }] }).success).toBe(false);
  });

  it("uses only JSON Schema features Anthropic's structured outputs accept", () => {
    const json = JSON.stringify(modelJsonSchema);
    expect(json).not.toContain('"oneOf"');
    expect(json).not.toContain('"$schema"');
    expect(json).toContain('"anyOf"');
  });

  it("rejects a task carrying person fields", () => {
    const task = { kind: "new_task", person: { existingId: "p-ben", quote: "Ben" }, taskKind: "follow_up", label: "x", duePhrase: null, title: { value: "VP", quote: "VP" } };
    expect(modelOutputSchema.safeParse({ verdict: "networking_note", suggestions: [task] }).success).toBe(false);
  });
});
