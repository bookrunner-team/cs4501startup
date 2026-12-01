// npm run eval:accuracy                      replays recorded answers (LLM_FAKE mode, free, no key)
// npm run eval:accuracy -- --live --runs 3   the real model, 3 runs (needs ANTHROPIC_API_KEY; Ausdin)
// npm run eval:accuracy -- --stand-in        lib/fakes/fake-analyze, to check the runner itself
//
// Writes eval/results/<date>-<mode>-run<n>.json. Then `npm run eval:report`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { AnalyzeNote } from "../../lib/contracts";
import { makeAnalyzeNote } from "../../lib/ai/analyze";
import { makeRecordedClient } from "../../lib/ai/recorded-client";
import { fakeAnalyze } from "../../lib/fakes/fake-analyze";
import { ClaudeClient } from "../../lib/llm/client";
import { CLAUDE_MODEL } from "../../lib/llm/model";
import { runAll } from "./suite";

function analyzerFor(mode: string): AnalyzeNote {
  if (mode === "stand-in") return fakeAnalyze;
  if (mode === "live") {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("--live needs ANTHROPIC_API_KEY (Ausdin's key; never commit it).");
    const llm = new ClaudeClient(new Anthropic({ apiKey }), { model: CLAUDE_MODEL });
    return makeAnalyzeNote({ llm });
  }
  return (input) => makeAnalyzeNote({ llm: makeRecordedClient(input) })(input);
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--live") ? "live" : args.includes("--stand-in") ? "stand-in" : "recorded";
  const runs = Number(args[args.indexOf("--runs") + 1]) || 1;
  const dir = join(__dirname, "..", "results");
  mkdirSync(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  for (let run = 1; run <= runs; run++) {
    const result = await runAll(analyzerFor(mode), mode, run);
    const file = join(dir, `${day}-${mode}-run${run}.json`);
    writeFileSync(file, JSON.stringify(result, null, 2) + "\n");
    console.log(
      `${mode} run ${run}: benchmark ${result.benchmark.passed}/${result.benchmark.total}, hard ${result.hard.passed}/${result.hard.total}, ` +
        `stress ${result.stress.points}/${result.stress.total}, scale ${result.scale.points}/${result.scale.total}, ` +
        `invented saved without a flag ${result.invented.unflagged}, AI step failed on ${result.notesFailed} note(s) -> ${file}`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
