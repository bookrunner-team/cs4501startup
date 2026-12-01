// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Db } from "@/lib/contracts";
import { makeDraftMessage, makePrepBriefFor } from "@/lib/ai/drafts";
import { RECORDINGS } from "@/lib/ai/recorded";
import { makePromptRecordedClient, PROMPT_KEY_DATE, promptKey } from "@/lib/ai/recorded-client";
import type { Recording } from "@/lib/ai/recorded";
import { MemoryUsageLimiter } from "@/lib/ai/usage";
import { createMemoryDb, createMemoryStore } from "@/lib/fakes/memory-db";
import { makeAiRoute, type AiRouteDeps } from "../ai-route";

const freshDb = () => createMemoryDb({ store: createMemoryStore(), userId: "route-test" });

function route(over: Partial<AiRouteDeps> = {}) {
  let calls = 0;
  const deps: AiRouteDeps = { getUser: async () => ({ id: "user-a", demo: false }), usage: new MemoryUsageLimiter(), dbFor: () => freshDb(), ...over };
  const post = makeAiRoute(deps, z.object({ personId: z.string() }), async () => { calls++; return { kind: "ok" }; }, "Couldn't write that right now.");
  return { post: (body: unknown) => post(new Request("http://localhost/api/drafts", { method: "POST", body: JSON.stringify(body) })), calls: () => calls };
}

afterEach(() => vi.unstubAllEnvs());

describe("drafts and briefs routes", () => {
  it("return 401 when signed out", async () => {
    const r = route({ getUser: async () => null });
    expect((await r.post({ personId: "x" })).status).toBe(401);
    expect(r.calls()).toBe(0);
  });

  it("return 400 for a body that's missing something", async () => {
    expect((await route().post({ kind: "bump" })).status).toBe(400);
  });

  it("share the usage cap and return 429 without an AI call", async () => {
    const usage = new MemoryUsageLimiter();
    for (let i = 0; i < 30; i++) usage.take("user-a", 30); // analyze calls already used the hour
    const r = route({ usage });
    const res = await r.post({ personId: "x" });
    expect(res.status).toBe(429);
    expect(r.calls()).toBe(0);
  });
});

describe("drafts and briefs in fake mode", () => {
  it("every recorded draft and brief replays without a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const db: Db = freshDb();
    const people = await db.listPeople();
    const drafts = RECORDINGS.filter((r) => r.kind === "draft").length;
    const briefs = RECORDINGS.filter((r) => r.kind === "brief").length;
    expect(drafts).toBeGreaterThanOrEqual(10);
    expect(briefs).toBeGreaterThanOrEqual(4);

    let replayed = 0;
    const llm = makePromptRecordedClient();
    const counting = { completeJson: async (s: string, u: string, j: object) => { replayed++; return llm.completeJson(s, u, j); } };
    for (const p of people) {
      for (const kind of ["thank_you", "bump", "intro_email"] as const) {
        const r = await makeDraftMessage({ llm: counting, db })(p.id, kind);
        const nobodyIntroduced = kind === "intro_email" && p.introducedBy.length === 0;
        expect(r.kind, `${p.name} ${kind}: ${JSON.stringify(r)}`).toBe(nobodyIntroduced ? "failed" : "ok");
      }
      const b = await makePrepBriefFor({ llm: counting, db })(p.id);
      expect(b.kind, `${p.name} brief`).toBe("ok");
    }
    expect(replayed).toBe(drafts + briefs);
  });

  it("a made-up detail in a recording is still removed on replay", async () => {
    // Its own recording, so this tests the check, not what the live model happened to say.
    const db = freshDb();
    const ben = (await db.listPeople()).find((p) => p.name === "Ben Kim")!;
    let prompt = "";
    await makeDraftMessage({ llm: { completeJson: async (_s, u) => ((prompt ||= u), null) }, db })(ben.id, "thank_you");
    const recording: Recording = {
      key: promptKey(prompt), kind: "draft", note: prompt, writtenOn: PROMPT_KEY_DATE, source: "hand-written", model: null,
      recordedAt: "2026-12-01T00:00:00Z", people: {}, openTasks: {},
      response: {
        subject: "Thank you", greetingName: "Ben", signoff: "Best,",
        paragraphs: ["Thanks for taking the time to chat.", "I also enjoyed our talk about Denver."],
        claims: [{ text: "our talk about Denver", evidence: "talked about Denver" }],
      },
    };
    const r = await makeDraftMessage({ llm: makePromptRecordedClient([recording]), db })(ben.id, "thank_you");
    expect(r.kind === "ok" && r.draft.removed).toEqual(["our talk about Denver"]);
    expect(r.kind === "ok" && r.draft.paragraphs.join(" ")).not.toMatch(/denver/i);
  });

  it("the real routes use recordings when LLM_FAKE=1", async () => {
    vi.stubEnv("LLM_FAKE", "1");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const { dbFor } = await import("@/lib/db/server");
    const sarah = (await dbFor("demo-visitor").listPeople()).find((p) => p.name === "Sarah Chen")!;
    const drafts = await import("./route");
    const briefs = await import("../briefs/route");
    const call = (h: (r: Request) => Promise<Response>, body: unknown) => h(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) }));
    expect(await (await call(drafts.POST, { personId: sarah.id, kind: "thank_you" })).json()).toMatchObject({ kind: "ok", draft: { greetingName: "Sarah" } });
    expect(await (await call(briefs.POST, { personId: sarah.id })).json()).toMatchObject({ kind: "ok", brief: { summary: expect.stringContaining("Sarah Chen") } });
  });
});
