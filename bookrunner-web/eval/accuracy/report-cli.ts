// npm run eval:report  ->  eval/report.md
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildReport, type ChatGptResults } from "./report";
import type { RunResult } from "./suite";

const EVAL = join(__dirname, "..");
const dir = join(EVAL, "results");
const results = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as RunResult);
const chatgpt = JSON.parse(readFileSync(join(EVAL, "chatgpt.json"), "utf8")) as ChatGptResults;
writeFileSync(join(EVAL, "report.md"), buildReport(results, chatgpt));
console.log(`eval/report.md written from ${results.length} result file(s).`);
