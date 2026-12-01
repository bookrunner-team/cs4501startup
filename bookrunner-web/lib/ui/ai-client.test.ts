import { describe, expect, it, vi } from "vitest";
import { AI_MESSAGES, requestBrief, requestDraft } from "./ai-client";

function respond(status: number, body: unknown) {
  return vi.fn().mockResolvedValue(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
}

const draft = { personId: "p1", kind: "bump", subject: "Following up", greetingName: "Ben", paragraphs: ["Hi again."], signoff: "Best,", claims: [], removed: [] };
const brief = { personId: "p1", summary: "Analyst at Centerview.", points: [], askAbout: [], openTasks: [] };

describe("drafts and briefs client", () => {
  it("[ai] posts { personId, kind } to /api/drafts and { personId } to /api/briefs", async () => {
    const d = respond(200, { kind: "ok", draft });
    expect(await requestDraft("p1", "bump", { fetchImpl: d })).toEqual({ kind: "ok", draft });
    expect(d.mock.calls[0][0]).toBe("/api/drafts");
    expect(JSON.parse(d.mock.calls[0][1].body)).toEqual({ personId: "p1", kind: "bump" });

    const b = respond(200, { kind: "ok", brief });
    expect(await requestBrief("p1", { fetchImpl: b })).toEqual({ kind: "ok", brief });
    expect(b.mock.calls[0][0]).toBe("/api/briefs");
    expect(JSON.parse(b.mock.calls[0][1].body)).toEqual({ personId: "p1" });
  });

  it("[ai] turns every failure into a friendly message and never throws", async () => {
    const cases: [ReturnType<typeof vi.fn>, string][] = [
      [respond(200, { kind: "failed", message: "Couldn't write that right now." }), AI_MESSAGES.draftFailed],
      [respond(500, { error: "boom" }), AI_MESSAGES.draftFailed],
      [respond(200, "not json"), AI_MESSAGES.draftFailed],
      [respond(200, { kind: "ok", draft: { personId: "p1" } }), AI_MESSAGES.draftFailed],
      [vi.fn().mockRejectedValue(new TypeError("Failed to fetch")), AI_MESSAGES.draftFailed],
      [respond(429, { error: "limit" }), AI_MESSAGES.limit],
      [respond(401, { error: "sign in" }), AI_MESSAGES.signedOut],
    ];
    for (const [fetchImpl, message] of cases) {
      expect(await requestDraft("p1", "thank_you", { fetchImpl })).toEqual({ kind: "failed", message });
    }
    expect(await requestBrief("p1", { fetchImpl: respond(200, { kind: "failed", message: "x" }) })).toEqual({ kind: "failed", message: AI_MESSAGES.briefFailed });
  });

  it("[ai] gives up after the time limit", async () => {
    const fetchImpl = vi.fn(() => new Promise<Response>(() => {}));
    expect(await requestDraft("p1", "bump", { fetchImpl, timeoutMs: 20 })).toEqual({ kind: "failed", message: AI_MESSAGES.draftFailed });
  });
});
