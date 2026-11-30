// The model client for the drafts and briefs routes: recorded answers in fake mode,
// otherwise Claude. (Server only; the key never reaches the browser.)
import Anthropic from "@anthropic-ai/sdk";
import type { LlmClient } from "@/lib/contracts";
import { makePromptRecordedClient } from "@/lib/ai/recorded-client";
import { ClaudeClient, LlmError } from "@/lib/llm/client";
import { CLAUDE_MODEL } from "@/lib/llm/model";

export function draftsLlm(): LlmClient {
  if (process.env.LLM_FAKE === "1") return makePromptRecordedClient();
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { completeJson: async () => { throw new LlmError("ANTHROPIC_API_KEY is not configured"); } };
  return new ClaudeClient(new Anthropic({ apiKey, maxRetries: 0 }), { model: CLAUDE_MODEL });
}
