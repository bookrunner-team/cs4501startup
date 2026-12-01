// Anthropic rejects a structured-output schema with more than 16 union-typed fields
// ("Schemas contains too many parameters with union types"), which fails every call.
import { describe, expect, it } from "vitest";
import { briefJsonSchema, draftJsonSchema } from "./drafts";
import { blankQuotesToNull, MAX_UNION_FIELDS, modelAnswerShape, modelJsonSchema } from "./schema";

function unionFields(node: unknown): number {
  if (Array.isArray(node)) return node.reduce((n: number, x) => n + unionFields(x), 0);
  if (!node || typeof node !== "object") return 0;
  const o = node as Record<string, unknown>;
  const here = o.anyOf || Array.isArray(o.type) ? 1 : 0;
  return here + Object.values(o).reduce((n: number, v) => n + unionFields(v), 0);
}

describe("schemas sent to Anthropic stay under its union limit", () => {
  it.each([
    ["analyze", modelJsonSchema],
    ["draft", draftJsonSchema],
    ["brief", briefJsonSchema],
  ])("%s", (_name, schema) => {
    expect(unionFields(schema)).toBeLessThanOrEqual(MAX_UNION_FIELDS);
  });

  it("quotes go to the model as plain strings", () => {
    expect(JSON.stringify(modelJsonSchema)).not.toMatch(/"quote":\{"type":\[/);
    expect(JSON.stringify(modelJsonSchema)).toContain('"quote":{"type":"string","description"');
  });
});

describe("blank quotes come back as null", () => {
  it("only on value/quote pairs", () => {
    expect(blankQuotesToNull({ person: { existingId: "a", quote: "" }, title: { value: "VP", quote: "" }, list: [{ value: 1, quote: "x" }] })).toEqual({
      person: { existingId: "a", quote: "" },
      title: { value: "VP", quote: null },
      list: [{ value: 1, quote: "x" }],
    });
  });

  it("the answer shape accepts the model's blanks and old null quotes alike", () => {
    const answer = (quote: string | null) => ({ verdict: "networking_note", suggestions: [{ kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" }, city: { value: "NYC", quote } }] });
    const blank = modelAnswerShape.parse(answer(""));
    expect(blank.suggestions[0]).toMatchObject({ city: { value: "NYC", quote: null } });
    expect(modelAnswerShape.parse(answer(null))).toEqual(blank);
  });
});
