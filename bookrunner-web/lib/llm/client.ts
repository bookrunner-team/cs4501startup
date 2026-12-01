import type { LlmClient } from "../contracts";

const MAX_TOKENS = 4096;

export class LlmError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LlmError";
  }
}

export interface FakeLlmCall {
  system: string;
  user: string;
  schema: object;
}

export class FakeLlmClient implements LlmClient {
  readonly calls: FakeLlmCall[] = [];
  private readonly queue: unknown[];

  constructor(responses: unknown[]) {
    this.queue = [...responses];
  }

  async completeJson(system: string, user: string, schema: object): Promise<unknown> {
    this.calls.push({ system, user, schema });
    // An exhausted script is a broken test, and returning undefined would hide it.
    if (this.queue.length === 0) {
      throw new LlmError("FakeLlmClient has no responses left");
    }
    const next = this.queue.shift();
    if (next instanceof Error) {
      throw next;
    }
    return next;
  }
}

export interface ClaudeRequest {
  model: string;
  max_tokens: number;
  system: string;
  messages: { role: "user"; content: string }[];
  output_config?: { format: { type: "json_schema"; schema: Record<string, unknown> } }; // left out when the schema is too complex
}

export interface ClaudeResponse {
  content: readonly { type: string; text?: string }[];
  stop_reason: string | null;
}

// Structural, so only the API route has to create the real SDK client.
export interface ClaudeSdk {
  messages: { create(params: ClaudeRequest): Promise<ClaudeResponse> };
}

export interface ClaudeClientOptions {
  model: string;
}

function describeCause(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

// Without structured outputs the model sometimes wraps JSON in a ```json fence.
// It may also add a sentence before or after the JSON: take the outermost {...}.
function stripFence(text: string): string {
  const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n?```\s*$/.exec(text);
  if (fenced) return fenced[1];
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) return trimmed;
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : text;
}

// Anthropic refuses schemas it finds too big or too complex to enforce ("The compiled
// grammar is too large", "too many parameters with union types"). Then the schema goes in
// the instructions instead; the caller still checks the answer against it and retries.
export const SCHEMA_TOO_COMPLEX = /compiled grammar is too large|too many parameters with union types|schema is too complex/i;

export function withSchemaInstructions(system: string, schema: object): string {
  return `${system}\n\nReply with one JSON object only, no other text, matching this JSON Schema exactly:\n${JSON.stringify(schema)}`;
}

function parseResponse(response: ClaudeResponse): unknown {
  // A refused or truncated reply can still parse, but isn't guaranteed to match the schema.
  if (response.stop_reason === "refusal") {
    throw new LlmError("Claude refused the request");
  }
  if (response.stop_reason === "max_tokens") {
    throw new LlmError("Claude's response was cut off");
  }
  const text = response.content.find((block) => block.type === "text")?.text;
  if (text === undefined) {
    throw new LlmError("Claude's response had no text");
  }
  try {
    return JSON.parse(stripFence(text));
  } catch (cause) {
    throw new LlmError("Claude returned invalid JSON", { cause });
  }
}

// Schemas Anthropic has refused to enforce: sent as instructions from then on, by every
// client in this server process (the app makes a client per request).
const tooComplex = new WeakSet<object>();

export class ClaudeClient implements LlmClient {
  constructor(
    private readonly sdk: ClaudeSdk,
    private readonly options: ClaudeClientOptions,
  ) {}

  async completeJson(system: string, user: string, schema: object): Promise<unknown> {
    const strict = !tooComplex.has(schema);
    try {
      return parseResponse(await this.send(system, user, schema, strict));
    } catch (error) {
      if (!strict || !(error instanceof LlmError) || !SCHEMA_TOO_COMPLEX.test(error.message)) throw error;
      tooComplex.add(schema);
      return parseResponse(await this.send(system, user, schema, false));
    }
  }

  private async send(system: string, user: string, schema: object, strict: boolean): Promise<ClaudeResponse> {
    const request: ClaudeRequest = {
      model: this.options.model,
      max_tokens: MAX_TOKENS,
      system: strict ? system : withSchemaInstructions(system, schema),
      messages: [{ role: "user", content: user }],
    };
    if (strict) request.output_config = { format: { type: "json_schema", schema: schema as Record<string, unknown> } };
    try {
      return await this.sdk.messages.create(request);
    } catch (cause) {
      throw new LlmError(`Claude request failed: ${describeCause(cause)}`, { cause });
    }
  }
}
