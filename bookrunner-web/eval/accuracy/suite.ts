// One accuracy run: every data set through the app, scored. See test-data-plan.md.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { AnalyzeNote } from "../../lib/contracts";
import { createMemoryDb, createMemoryStore } from "../../lib/fakes/memory-db";
import { expand, loadCases, scoreCase, type BenchmarkCase, type BenchmarkSeed, type ScoreResult } from "../benchmark/score.mjs";
import { inventedItems, unflagged, type InventedField } from "./invented";
import { falseOverdue, scoreKey, snapshot, type AnswerKey, type KeyScore } from "./keys";
import { runNote, runSequence, seededBenchmarkDb, seededDemoDb, type NoteRun } from "./runner";

const EVAL = join(__dirname, "..");
const readJson = <T>(...path: string[]): T => JSON.parse(readFileSync(join(EVAL, ...path), "utf8")) as T;

export interface CaseOutcome {
  id: string;
  pass: boolean;
  failures: string[]; // scorer check ids that failed
  messages: string[];
  error?: string;
}

export interface RunResult {
  mode: string;
  run: number;
  startedAt: string;
  benchmark: { passed: number; total: number; cases: CaseOutcome[] };
  hard: { passed: number; total: number; cases: CaseOutcome[] };
  stress: KeyScore & { falseOverdue: string[]; errors: string[] };
  scale: KeyScore & { falseOverdue: string[]; errors: string[] };
  invented: { total: number; unflagged: number; byField: Record<InventedField, number>; unflaggedItems: { set: string; noteId: string; path: string; kind: string }[] };
  counts: { wrongDates: number; inventedDates: number; missedDuplicates: number; guessedShorthand: number };
  notesFailed: number; // the AI step failed (in fake mode: no recording for that note)
}

export function categorize(failures: string[]) {
  return {
    wrongDates: failures.filter((f) => (/^task:[^:]+:[a-z_]+:\d{4}-\d\d-\d\d$/.test(f) || f.startsWith("task:forbid:"))).length,
    inventedDates: failures.filter((f) => f.startsWith("task:invented:")).length,
    missedDuplicates: failures.filter((f) => f.startsWith("question:match:")).length,
    guessedShorthand: failures.filter((f) => f.startsWith("question:firm:") || /^contact:.+:firm$/.test(f)).length,
  };
}

const outcome = (results: ScoreResult[], error?: string): CaseOutcome => {
  const failed = results.flatMap((r) => r.checks.filter((c) => !c.ok).map((c) => ({ id: `${r.id} ${c.id}`, raw: c.id, msg: c.msg })));
  return { id: results[0]?.id.replace(/[a-z]$/, "") ?? "?", pass: results.every((r) => r.pass), failures: failed.map((f) => f.raw), messages: failed.map((f) => `${f.id}: ${f.msg}`), error };
};

export async function runBenchmarkSet(analyze: AnalyzeNote, cases: BenchmarkCase[], seed: BenchmarkSeed, all: NoteRun[]) {
  const out: CaseOutcome[] = [];
  for (const c of cases) {
    const results: ScoreResult[] = [];
    let error: string | undefined;
    for (const sub of expand(c)) {
      const { db, ids } = await seededBenchmarkDb(seed);
      const run = await runNote(db, analyze, sub.id, sub.note, sub.refDate, ids);
      all.push(run);
      error ??= run.error;
      results.push(scoreCase(sub, run.output, seed));
    }
    out.push(outcome(results, error));
  }
  return { passed: out.filter((c) => c.pass).length, total: out.length, cases: out };
}

export async function runHardSet(analyze: AnalyzeNote, cases: BenchmarkCase[], all: NoteRun[]) {
  const out: CaseOutcome[] = [];
  for (const c of cases) {
    const results: ScoreResult[] = [];
    let error: string | undefined;
    for (const sub of expand(c)) {
      const { db, ids, seed } = await seededDemoDb();
      const run = await runNote(db, analyze, sub.id, sub.note, sub.refDate, ids);
      all.push(run);
      error ??= run.error;
      results.push(scoreCase(sub, run.output, seed));
    }
    out.push(outcome(results, error));
  }
  return { passed: out.filter((c) => c.pass).length, total: out.length, cases: out };
}

export async function runKeyedSet(analyze: AnalyzeNote, notes: { id: string; note: string; writtenOn: string }[], key: AnswerKey) {
  const db = createMemoryDb({ store: createMemoryStore(), userId: "eval-user", seed: false });
  const runs = await runSequence(db, analyze, notes);
  const state = await snapshot(db);
  const firmResponses = runs.flatMap(({ result, output, answers, error }) => {
    if (error || result.kind !== "review") return [];
    // The adapter emits one output question per review question, in review order.
    return result.questions.flatMap((question, index) => {
      const contact = output.questions[index]?.contact;
      if (!contact || question.kind !== "which_firm" || question.quote?.trim().toLowerCase() !== "gs") return [];
      return [{ contact, firms: question.options.map(({ value }) => value), answer: answers[question.id] }];
    });
  });
  return { runs, score: { ...scoreKey(key, state, firmResponses), falseOverdue: falseOverdue(key, state), errors: runs.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`) } };
}

export async function runAll(analyze: AnalyzeNote, mode: string, run: number): Promise<RunResult> {
  const startedAt = new Date().toISOString();
  const all: { set: string; runs: NoteRun[] }[] = [];

  const benchRuns: NoteRun[] = [];
  const benchmark = await runBenchmarkSet(analyze, loadCases(join(EVAL, "benchmark", "cases")), readJson("benchmark", "seed-db.json"), benchRuns);
  all.push({ set: "benchmark", runs: benchRuns });

  const hardRuns: NoteRun[] = [];
  const hardCases = readdirSync(join(EVAL, "hard")).filter((f) => /^N\d+\.json$/.test(f)).sort().map((f) => readJson<BenchmarkCase>("hard", f));
  const hard = await runHardSet(analyze, hardCases, hardRuns);
  all.push({ set: "hard", runs: hardRuns });

  const stressSet = readJson<{ notes: { id: string; note: string; writtenOn: string }[] }>("stress", "notes.json");
  const stress = await runKeyedSet(analyze, stressSet.notes, readJson("stress", "key.json"));
  all.push({ set: "stress", runs: stress.runs });

  const scaleSet = readJson<{ notes: { id: string; note: string; writtenOn: string }[] }>("scale", "notes.json");
  const scale = await runKeyedSet(analyze, scaleSet.notes, readJson("scale", "key.json"));
  all.push({ set: "scale", runs: scale.runs });

  const items = all.flatMap(({ set, runs }) => inventedItems(runs).map((i) => ({ ...i, set })));
  const byField = { date: 0, firm: 0, person: 0, intro: 0, other: 0 } as Record<InventedField, number>;
  for (const i of items) byField[i.field]++;
  // Cases where the AI step itself failed (fake mode: no recording) say nothing about accuracy.
  const counts = categorize([...benchmark.cases, ...hard.cases].filter((c) => !c.error).flatMap((c) => c.failures));

  return {
    mode,
    run,
    startedAt,
    benchmark,
    hard,
    stress: stress.score,
    scale: scale.score,
    invented: {
      total: items.length,
      unflagged: unflagged(items).length,
      byField,
      unflaggedItems: items.filter((i) => !i.flagged).map(({ set, noteId, path, kind }) => ({ set, noteId, path, kind })),
    },
    counts,
    notesFailed: all.flatMap((a) => a.runs).filter((r) => r.result.kind === "failed").length,
  };
}
