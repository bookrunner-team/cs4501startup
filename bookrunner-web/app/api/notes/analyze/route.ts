import Anthropic from "@anthropic-ai/sdk";
import type { AnalyzeInput, LlmClient } from "@/lib/contracts";
import { makeAnalyzeNote } from "@/lib/ai/analyze";
import { agreeingSecondOpinion, DEFAULT_SECOND_OPINION_MODEL, openAiSecondOpinion, type SecondOpinionClient } from "@/lib/ai/second-opinion";
import { makeRecordedClient } from "@/lib/ai/recorded-client";
import { sharedUsage } from "@/lib/ai/usage";
import { ClaudeClient, LlmError } from "@/lib/llm/client";
import { CLAUDE_MODEL } from "@/lib/llm/model";
import { getSessionUser } from "../../session";
import { makeAnalyzeHandler } from "./handler";


function llmFor(input: AnalyzeInput): LlmClient {
  if (process.env.LLM_FAKE === "1") return makeRecordedClient(input);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { completeJson: async () => { throw new LlmError("ANTHROPIC_API_KEY is not configured"); } };
  // analyzeNote owns the 20 s limit and the retry, so the SDK doesn't retry on its own.
  return new ClaudeClient(new Anthropic({ apiKey, maxRetries: 0 }), { model: CLAUDE_MODEL });
}

// Fake mode: always agrees. Live: OpenAI. No key: items are flagged "not double-checked".
function secondOpinion(): SecondOpinionClient | undefined {
  if (process.env.LLM_FAKE === "1") return agreeingSecondOpinion;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return undefined;
  return openAiSecondOpinion({ apiKey, model: process.env.SECOND_OPINION_MODEL || DEFAULT_SECOND_OPINION_MODEL });
}

export const POST = makeAnalyzeHandler({ getUser: getSessionUser, usage: sharedUsage, analyzeFor: (input) => makeAnalyzeNote({ llm: llmFor(input), secondOpinion: secondOpinion() }) });
