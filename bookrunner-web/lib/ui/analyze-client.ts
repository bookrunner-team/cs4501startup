import type { AnalyzeInput, AnalyzeResult, Firm, ISODate, IntroLink, Person, Task } from "./contract-preview";

export const ANALYZE_URL = "/api/notes/analyze";
// The server gives the main model 20 s. The page waits a little longer, then gives up, so it never hangs.
export const ANALYZE_TIMEOUT_MS = 25_000;

export type ReviewResult = Extract<AnalyzeResult, { kind: "review" }>;

export type AnalyzeOutcome =
  | { kind: "review"; result: ReviewResult }
  | { kind: "rejected"; message: string }
  | { kind: "failed" }
  | { kind: "limit" }
  | { kind: "signed_out" };

export const MESSAGES = {
  failed: "We kept your note. Try again in a minute.",
  limit: "You've hit the hourly limit. Your note is kept here, so try again a bit later.",
  signedOut: "You're signed out. Your note is kept here.",
  rejectedFallback: "We couldn't read that note. Check it and try again.",
} as const;

// Only the fields the AI step needs, nothing more (contract section 10).
export function buildAnalyzeInput(
  noteText: string,
  writtenOn: ISODate,
  data: { people: Person[]; tasks: Task[]; introLinks: IntroLink[]; firms: Firm[] },
): AnalyzeInput {
  return {
    noteText,
    writtenOn,
    people: data.people.map(({ id, name, nicknames, firmId, group, fieldSources, removedAt }) => ({ id, name, nicknames, firmId, group, fieldSources, removedAt })),
    openTasks: data.tasks.filter((t) => t.status === "open").map(({ id, personId, kind, due, label }) => ({ id, personId, kind, due, label })),
    introLinks: data.introLinks.map(({ fromPersonId, toPersonId }) => ({ fromPersonId, toPersonId })),
    userFirms: data.firms.filter((f) => f.ownerId !== null),
  };
}

function isReview(body: Record<string, unknown>): body is ReviewResult {
  return body.kind === "review" && Array.isArray(body.suggestions) && Array.isArray(body.questions);
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

class Timeout extends Error {}

// Calls the AI step. Never throws: every failure becomes an outcome the page can show
// while keeping the note.
export async function analyzeNote(
  input: AnalyzeInput,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<AnalyzeOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Timeout());
    }, opts.timeoutMs ?? ANALYZE_TIMEOUT_MS);
  });

  try {
    const response = await Promise.race([
      fetchImpl(ANALYZE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
      }),
      timeout,
    ]);

    if (response.status === 429) return { kind: "limit" };
    if (response.status === 401) return { kind: "signed_out" };

    const body = await Promise.race([readJson(response), timeout]);
    if (response.status === 400) return { kind: "rejected", message: text(body?.error) ?? MESSAGES.rejectedFallback };
    if (!response.ok || !body) return { kind: "failed" };
    if (isReview(body)) return { kind: "review", result: body };
    if (body.kind === "rejected") return { kind: "rejected", message: text(body.message) ?? MESSAGES.rejectedFallback };
    return { kind: "failed" };
  } catch {
    return { kind: "failed" };
  } finally {
    clearTimeout(timer);
  }
}
