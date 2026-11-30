import Anthropic from "@anthropic-ai/sdk";
import type { AnalyzeInput, LlmClient } from "@/lib/contracts";
import { makeAnalyzeNote } from "@/lib/ai/analyze";
import { makeRecordedClient } from "@/lib/ai/recorded-client";
import { MemoryUsageLimiter } from "@/lib/ai/usage";
import { ClaudeClient, LlmError } from "@/lib/llm/client";
import { CLAUDE_MODEL } from "@/lib/llm/model";
import { makeAnalyzeHandler, type SessionUser } from "./handler";

const usage = new MemoryUsageLimiter();

function llmFor(input: AnalyzeInput): LlmClient {
  if (process.env.LLM_FAKE === "1") return makeRecordedClient(input);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { completeJson: async () => { throw new LlmError("ANTHROPIC_API_KEY is not configured"); } };
  // analyzeNote owns the 20 s limit and the retry, so the SDK doesn't retry on its own.
  return new ClaudeClient(new Anthropic({ apiKey, maxRetries: 0 }), { model: CLAUDE_MODEL });
}

// TODO(sign-in): until Google sign-in and Supabase sessions exist, everyone is the demo
// visitor (and gets the demo cap). Replace with the Supabase session user.
async function getUser(_request: Request): Promise<SessionUser | null> {
  return { id: "demo-visitor", demo: true };
}

export const POST = makeAnalyzeHandler({ getUser, usage, analyzeFor: (input) => makeAnalyzeNote({ llm: llmFor(input) }) });
