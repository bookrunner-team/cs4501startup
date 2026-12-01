// The page's client for drafts and prep briefs: POST /api/drafts { personId, kind } and
// POST /api/briefs { personId } (contract section 10). Never throws. Every failure comes back
// as a friendly message the row can show while it keeps its button.

import type { Draft, DraftKind, Id, PrepBrief } from "@/lib/contracts";

export const DRAFTS_URL = "/api/drafts";
export const BRIEFS_URL = "/api/briefs";
export const AI_TIMEOUT_MS = 25_000;

export const AI_MESSAGES = {
  draftFailed: "Couldn't write that right now. Try again in a minute.",
  briefFailed: "Couldn't open that brief right now. Try again in a minute.",
  limit: "You've hit the hourly limit. Try again a bit later.",
  signedOut: "You're signed out. Sign in again to do that.",
} as const;

export type DraftOutcome = { kind: "ok"; draft: Draft } | { kind: "failed"; message: string };
export type BriefOutcome = { kind: "ok"; brief: PrepBrief } | { kind: "failed"; message: string };

interface Options {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string");

function isDraft(v: unknown): v is Draft {
  return (
    isObject(v) &&
    typeof v.subject === "string" &&
    typeof v.greetingName === "string" &&
    strings(v.paragraphs) &&
    typeof v.signoff === "string" &&
    Array.isArray(v.claims) &&
    strings(v.removed)
  );
}

function isBrief(v: unknown): v is PrepBrief {
  return isObject(v) && typeof v.summary === "string" && Array.isArray(v.points) && strings(v.askAbout) && Array.isArray(v.openTasks);
}

type Posted = { kind: "body"; body: Record<string, unknown> } | { kind: "failed"; message: string };

async function post(url: string, payload: unknown, failed: string, opts: Options): Promise<Posted> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, opts.timeoutMs ?? AI_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([
      fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal }),
      timeout,
    ]);
    if (response.status === 429) return { kind: "failed", message: AI_MESSAGES.limit };
    if (response.status === 401) return { kind: "failed", message: AI_MESSAGES.signedOut };
    if (!response.ok) return { kind: "failed", message: failed };
    const body: unknown = await Promise.race([response.json(), timeout]);
    return isObject(body) ? { kind: "body", body } : { kind: "failed", message: failed };
  } catch {
    return { kind: "failed", message: failed };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestDraft(personId: Id, kind: DraftKind, opts: Options = {}): Promise<DraftOutcome> {
  const res = await post(DRAFTS_URL, { personId, kind }, AI_MESSAGES.draftFailed, opts);
  if (res.kind === "failed") return res;
  return res.body.kind === "ok" && isDraft(res.body.draft) ? { kind: "ok", draft: res.body.draft } : { kind: "failed", message: AI_MESSAGES.draftFailed };
}

export async function requestBrief(personId: Id, opts: Options = {}): Promise<BriefOutcome> {
  const res = await post(BRIEFS_URL, { personId }, AI_MESSAGES.briefFailed, opts);
  if (res.kind === "failed") return res;
  return res.body.kind === "ok" && isBrief(res.body.brief) ? { kind: "ok", brief: res.body.brief } : { kind: "failed", message: AI_MESSAGES.briefFailed };
}

// The draft as plain text, for the Copy button.
export function draftText(d: Draft): string {
  return [`Subject: ${d.subject}`, `Hi ${d.greetingName},`, ...d.paragraphs, d.signoff].join("\n\n");
}

export function briefText(b: PrepBrief): string {
  const lines = [b.summary];
  if (b.points.length) lines.push("What you know:", ...b.points.map((p) => `- ${p.text}`));
  if (b.askAbout.length) lines.push("Ask about (suggestions):", ...b.askAbout.map((q) => `- ${q}`));
  if (b.openTasks.length) lines.push("Open tasks:", ...b.openTasks.map((t) => `- ${t.label}`));
  return lines.join("\n");
}
