// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalyzeInput } from "@/lib/contracts";
import { RECORDINGS, type Recording } from "@/lib/ai/recorded";
import { makeRecordedClient, recordingKey } from "@/lib/ai/recorded-client";
import { makeAnalyzeNote } from "@/lib/ai/analyze";
import { MemoryUsageLimiter } from "@/lib/ai/usage";
import { inputFrom, sampleNote } from "@/lib/ai/testing";
import { FAKE_CASES } from "@/lib/fakes/fake-analyze";
import { makeAnalyzeHandler, type AnalyzeHandlerDeps } from "./handler";

const signedIn = async () => ({ id: "user-a", demo: false });

function post(handler: (r: Request) => Promise<Response>, body: unknown) {
  return handler(new Request("http://localhost/api/notes/analyze", { method: "POST", body: JSON.stringify(body) }));
}

function deps(over: Partial<AnalyzeHandlerDeps> = {}): AnalyzeHandlerDeps & { analyzeCalls: number } {
  const d = {
    analyzeCalls: 0,
    getUser: signedIn,
    usage: new MemoryUsageLimiter(),
    analyzeFor: () => async () => {
      d.analyzeCalls++;
      return { kind: "review" as const, suggestions: [], questions: [], secondOpinion: "unavailable" as const };
    },
    ...over,
  };
  return d;
}

async function caseInput(edgeCase: string): Promise<AnalyzeInput> {
  const c = FAKE_CASES.find((x) => x.edgeCase === edgeCase)!;
  const { db } = await sampleNote(c.noteText, c.writtenOn);
  for (const name of c.extraPeople ?? []) {
    const note = await db.saveDraftNote({ text: name, source: "typed", quickLog: null, writtenOn: c.writtenOn, personId: null });
    await db.saveReviewedNote(note.id, [{ id: "x", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "new_person", name: { value: name, quote: name }, firmId: null }], {});
  }
  return inputFrom(db, c.noteText, c.writtenOn);
}

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/notes/analyze", () => {
  it("api › data routes return 401 when signed out", async () => {
    const d = deps({ getUser: async () => null });
    const { input } = await sampleNote("coffee w/ Ben Kim");
    const res = await post(makeAnalyzeHandler(d), input);
    expect(res.status).toBe(401);
    expect(d.analyzeCalls).toBe(0);
  });

  it("api › rejects notes over 5,000 characters", async () => {
    const d = deps();
    const { input } = await sampleNote("x".repeat(5001));
    const res = await post(makeAnalyzeHandler(d), input);
    expect(res.status).toBe(400);
    expect(d.analyzeCalls).toBe(0);
  });

  it("rejects a body that isn't an AnalyzeInput", async () => {
    const res = await post(makeAnalyzeHandler(deps()), { note: "coffee w/ Ben Kim" });
    expect(res.status).toBe(400);
  });

  it("api › usage cap returns 429 without calling the AI", async () => {
    const d = deps();
    const handler = makeAnalyzeHandler(d);
    const { input } = await sampleNote("coffee w/ Ben Kim");
    for (let i = 0; i < 30; i++) expect((await post(handler, input)).status).toBe(200);
    const res = await post(handler, input);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("You've hit the hourly limit. Try again later.");
    expect(d.analyzeCalls).toBe(30);
  });

  it("a demo visitor gets 5 an hour, and each user has their own count", async () => {
    const usage = new MemoryUsageLimiter();
    const { input } = await sampleNote("coffee w/ Ben Kim");
    const demo = makeAnalyzeHandler(deps({ usage, getUser: async () => ({ id: "demo-1", demo: true }) }));
    for (let i = 0; i < 5; i++) expect((await post(demo, input)).status).toBe(200);
    expect((await post(demo, input)).status).toBe(429);
    const other = makeAnalyzeHandler(deps({ usage, getUser: async () => ({ id: "user-b", demo: false }) }));
    expect((await post(other, input)).status).toBe(200);
  });

  it("the limit resets after an hour", () => {
    let now = 0;
    const usage = new MemoryUsageLimiter(() => now);
    for (let i = 0; i < 5; i++) expect(usage.take("u", 5)).toBe(true);
    expect(usage.take("u", 5)).toBe(false);
    now += 60 * 60 * 1000 + 1;
    expect(usage.take("u", 5)).toBe(true);
  });
});

describe("fake mode", () => {
  it("ai › fake mode answers every recorded note without a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    // The app's own sample notes. The accuracy eval's recordings are checked by
    // npm run eval:accuracy, which builds their inputs ("AI step failed on 0 notes").
    const caseFor = (r: Recording) => FAKE_CASES.find((c) => c.noteText === r.note && c.writtenOn === r.writtenOn)?.edgeCase;
    const notes = RECORDINGS.filter((r) => (r.kind ?? "analyze") === "analyze" && caseFor(r));
    expect(notes.length).toBeGreaterThanOrEqual(20);
    for (const rec of notes) {
      const edgeCase = caseFor(rec);
      const input = await caseInput(edgeCase!);
      const result = await makeAnalyzeNote({ llm: makeRecordedClient(input) })(input);
      // Replay works if the AI step doesn't fail. Whether the model's answer is right is
      // what npm run eval:accuracy measures, not this test.
      expect(result.kind, `${edgeCase}: ${JSON.stringify(result)}`).not.toBe("failed");
    }
  });

  it("replays with this account's ids, not the ones from recording time", async () => {
    const input = await caseInput("E32"); // a fresh seed: new ids
    // Its own recording, with ids from some other account, so this tests the id swap.
    const recording: Recording = {
      key: recordingKey(input.noteText, input.writtenOn), kind: "analyze", note: input.noteText, writtenOn: input.writtenOn,
      source: "hand-written", model: null, recordedAt: "2026-12-01T00:00:00Z",
      people: { "old-jordan": "Jordan Lee" }, openTasks: { "old-task": "Reach out to Jordan" },
      response: {
        verdict: "networking_note",
        suggestions: [{ kind: "close_task", taskId: "old-task", person: { existingId: "old-jordan", quote: "Jordan Lee" }, evidence: { value: "talked to Jordan Lee", quote: "talked to Jordan Lee" } }],
      },
    };
    const result = await makeAnalyzeNote({ llm: makeRecordedClient(input, [recording]) })(input);
    expect(result.kind === "review" && result.suggestions.find((s) => s.kind === "close_task")).toMatchObject({
      state: "ready",
      taskId: input.openTasks.find((t) => t.label === "Reach out to Jordan")!.id,
    });
  });

  it("a note with no recording fails clearly", async () => {
    const { input } = await sampleNote("lunch with someone we never recorded");
    const result = await makeAnalyzeNote({ llm: makeRecordedClient(input) })(input);
    expect(result).toEqual({ kind: "failed", message: "No recording for this note. In fake mode only recorded notes work; run npm run record to add more." });
  });

  it("the route uses recordings when LLM_FAKE=1", async () => {
    vi.stubEnv("LLM_FAKE", "1");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const { POST } = await import("./route");
    const input = await caseInput("E10");
    const res = await POST(new Request("http://localhost/api/notes/analyze", { method: "POST", body: JSON.stringify(input) }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.kind).toBe("review");
    expect(body.suggestions[0]).toMatchObject({ kind: "new_person", state: "ready" });
  });
});
