// Types for score.mjs, so the TypeScript accuracy runner can call it unchanged.
export interface ScoreCheck { id: string; ok: boolean; msg: string }
export interface ScoreResult { id: string; pass: boolean; checks: ScoreCheck[] }
export interface BenchmarkCase {
  id: string;
  title: string;
  refDate: string;
  note: string;
  expected: Record<string, unknown>;
  variants?: (Partial<BenchmarkCase> & { suffix: string })[];
  [key: string]: unknown;
}
export interface BenchmarkSeed {
  refDate?: string;
  firms?: { id: string; name: string; aliases?: string[]; groups?: string[] }[];
  contacts: { id: string; name: string; title?: string | null; firmId?: string | null; group?: string | null; city?: string | null; stage?: string; referredBy?: string }[];
  tasks?: { id: string; contactId: string; kind: string; due: string | null; label: string }[];
}
export function makeRefs(seed: BenchmarkSeed): (a: unknown, b: unknown) => boolean;
export function expand(c: BenchmarkCase): BenchmarkCase[];
export function scoreCase(c: BenchmarkCase, out: unknown, seed: BenchmarkSeed): ScoreResult;
export function loadCases(dir?: string): BenchmarkCase[];
