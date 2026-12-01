// @vitest-environment node
// What the AI routes say back in each case, exactly, so the page can rely on it.
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { MemoryUsageLimiter } from "@/lib/ai/usage";
import { sampleNote } from "@/lib/ai/testing";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import { makeAiRoute } from "./ai-route";
import { makeAnalyzeHandler } from "./notes/analyze/handler";

const req = (body: string) => new Request("http://localhost/x", { method: "POST", body });
const signedIn = async () => ({ id: "u", demo: false });

describe("drafts and briefs route messages", () => {
  const route = (over: Partial<Parameters<typeof makeAiRoute>[0]> = {}, run: () => Promise<unknown> = async () => ({ kind: "ok" })) =>
    makeAiRoute({ getUser: signedIn, usage: new MemoryUsageLimiter(), dbFor: () => createMemoryDb(), ...over }, z.object({ personId: z.string() }), run, "Couldn't write that right now.");

  it("each refusal says why", async () => {
    expect(await (await route({ getUser: async () => null })(req("{}"))).json()).toEqual({ error: "Sign in first." });
    const notJson = await route()(req("{not json"));
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toEqual({ error: "Send the request as JSON." });
    expect(await (await route()(req("{}"))).json()).toEqual({ error: "That request is missing something." });
    const usage = new MemoryUsageLimiter();
    usage.take("u", 30);
    const capped = await route({ usage: { take: () => false } })(req('{"personId":"p"}'));
    expect(await capped.json()).toEqual({ error: "You've hit the hourly limit. Try again later." });
  });

  it("a crash becomes a friendly failure, logged on the server only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await route({}, async () => { throw new Error("secret detail"); })(req('{"personId":"p"}'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: "failed", message: "Couldn't write that right now." });
    expect(log).toHaveBeenCalledWith("AI route failed:", expect.any(Error));
    log.mockRestore();
  });
});

describe("analyze route messages", () => {
  const handler = (over: Partial<Parameters<typeof makeAnalyzeHandler>[0]> = {}) =>
    makeAnalyzeHandler({ getUser: signedIn, usage: new MemoryUsageLimiter(), analyzeFor: () => async () => ({ kind: "review", suggestions: [], questions: [], secondOpinion: "done" }), ...over });

  it("each refusal says why", async () => {
    expect(await (await handler({ getUser: async () => null })(req("{}"))).json()).toEqual({ error: "Sign in to analyze notes." });
    const notJson = await handler()(req("{not json"));
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toEqual({ error: "Send the note as JSON." });
    expect(await (await handler()(req('{"note":"x"}'))).json()).toEqual({ error: "That request isn't a note to analyze." });
    const { input } = await sampleNote("x".repeat(5001));
    expect(await (await handler()(req(JSON.stringify(input)))).json()).toEqual({ error: "Notes can be at most 5,000 characters." });
  });

  it("a note of exactly 5,000 characters is accepted", async () => {
    const { input } = await sampleNote("x".repeat(5000));
    expect((await handler()(req(JSON.stringify(input)))).status).toBe(200);
  });

  it("a crash becomes a friendly failure, logged on the server only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { input } = await sampleNote("coffee w/ Ben Kim");
    const res = await handler({ analyzeFor: () => async () => { throw new Error("secret detail"); } })(req(JSON.stringify(input)));
    expect(await res.json()).toEqual({ kind: "failed", message: "Couldn't read that note right now. We kept it, so try again in a minute." });
    expect(log).toHaveBeenCalledWith("Analyze failed:", expect.any(Error));
    log.mockRestore();
  });
});
