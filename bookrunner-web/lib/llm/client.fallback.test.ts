// When Anthropic won't enforce a schema (too big or too many unions), the client asks
// again with the schema in the instructions, and stops trying strict mode for it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeClient, LlmError, SCHEMA_TOO_COMPLEX, withSchemaInstructions, type ClaudeRequest, type ClaudeResponse } from "./client";

// A fresh schema object per test: the "too complex" memory is shared per process.
let SCHEMA: object;
beforeEach(() => {
  SCHEMA = { type: "object", properties: { name: { type: "string" } } };
});
const text = (t: string): ClaudeResponse => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const GRAMMAR = new Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"The compiled grammar is too large, which would cause performance issues."}}');
const UNIONS = new Error("400 Schemas contains too many parameters with union types (31 parameters with type arrays or anyOf).");

function sdk(...replies: (ClaudeResponse | Error)[]) {
  const create = vi.fn(async (_params: ClaudeRequest): Promise<ClaudeResponse> => {
    const next = replies.shift();
    if (!next) throw new Error("no replies left");
    if (next instanceof Error) throw next;
    return next;
  });
  return { create, client: new ClaudeClient({ messages: { create } }, { model: "m" }) };
}

describe("schema too complex for strict mode", () => {
  it("asks again without strict mode, with the schema in the instructions", async () => {
    const { create, client } = sdk(GRAMMAR, text('{"name":"Sam Park"}'));
    await expect(client.completeJson("be careful", "the note", SCHEMA)).resolves.toEqual({ name: "Sam Park" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].output_config).toBeDefined();
    const second = create.mock.calls[1][0];
    expect(second.output_config).toBeUndefined();
    expect(second.system).toBe(withSchemaInstructions("be careful", SCHEMA));
    expect(second.system).toContain(JSON.stringify(SCHEMA));
    expect(second.messages).toEqual([{ role: "user", content: "the note" }]);
  });

  it("the union-count refusal counts too", async () => {
    const { create, client } = sdk(UNIONS, text("{}"));
    await client.completeJson("s", "u", SCHEMA);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("remembers: later calls with that schema skip strict mode", async () => {
    const { create, client } = sdk(GRAMMAR, text("{}"), text("{}"));
    await client.completeJson("s", "u", SCHEMA);
    await client.completeJson("s", "u2", SCHEMA);
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls[2][0].output_config).toBeUndefined();
  });

  it("a new client remembers too", async () => {
    const first = sdk(GRAMMAR, text("{}"));
    await first.client.completeJson("s", "u", SCHEMA);
    const second = sdk(text("{}"));
    await second.client.completeJson("s", "u", SCHEMA);
    expect(second.create.mock.calls[0][0].output_config).toBeUndefined();
  });

  it("other schemas still use strict mode", async () => {
    const { create, client } = sdk(GRAMMAR, text("{}"), text("{}"));
    await client.completeJson("s", "u", SCHEMA);
    await client.completeJson("s", "u", { type: "object" });
    expect(create.mock.calls[2][0].output_config).toEqual({ format: { type: "json_schema", schema: { type: "object" } } });
  });

  it("other errors aren't retried", async () => {
    const { create, client } = sdk(new Error("529 overloaded"));
    await expect(client.completeJson("s", "u", SCHEMA)).rejects.toThrow(LlmError);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("only one fallback try: if that fails too, the error comes back", async () => {
    const { create, client } = sdk(GRAMMAR, GRAMMAR);
    await expect(client.completeJson("s", "u", SCHEMA)).rejects.toThrow(/compiled grammar/);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("reads JSON wrapped in a code fence", async () => {
    const { client } = sdk(GRAMMAR, text('```json\n{"name":"Dana Ortiz"}\n```'));
    await expect(client.completeJson("s", "u", SCHEMA)).resolves.toEqual({ name: "Dana Ortiz" });
  });

  it("matches the refusals Anthropic sends, and nothing else", () => {
    expect(SCHEMA_TOO_COMPLEX.test(GRAMMAR.message)).toBe(true);
    expect(SCHEMA_TOO_COMPLEX.test(UNIONS.message)).toBe(true);
    expect(SCHEMA_TOO_COMPLEX.test("400 max_tokens must be positive")).toBe(false);
  });
});

describe("JSON with extra words around it", () => {
  it("takes the object out of a sentence", async () => {
    const { client } = sdk(GRAMMAR, text('Here is the JSON you asked for:\n{"name":"Sam Park"}\nLet me know if you need more.'));
    await expect(client.completeJson("s", "u", SCHEMA)).resolves.toEqual({ name: "Sam Park" });
  });

  it("text with no object is still invalid JSON", async () => {
    const { client } = sdk(GRAMMAR, text("Sorry, I can't help with that."));
    await expect(client.completeJson("s", "u", SCHEMA)).rejects.toThrow(/invalid JSON/);
  });
});
