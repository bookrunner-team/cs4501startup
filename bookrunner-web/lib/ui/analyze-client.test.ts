import { describe, expect, it, vi } from "vitest";
import { createStandInDb } from "@/lib/demo/standin-db";
import { analyzeNote, buildAnalyzeInput } from "./analyze-client";

const input = { noteText: "coffee w/ Ben Kim", writtenOn: "2026-11-29", people: [], openTasks: [], introLinks: [], userFirms: [] };

function respond(status: number, body: unknown) {
  return vi.fn().mockResolvedValue(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
}

describe("analyze client", () => {
  it("[ai] posts the input as JSON to /api/notes/analyze", async () => {
    const fetchImpl = respond(200, { kind: "review", suggestions: [], questions: [], secondOpinion: "done" });
    const outcome = await analyzeNote(input, { fetchImpl });
    expect(outcome.kind).toBe("review");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/notes/analyze");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(input);
  });

  it("[ai] maps every way the AI step can go wrong to a kept-draft outcome", async () => {
    const cases: [ReturnType<typeof vi.fn>, string][] = [
      [respond(200, { kind: "failed", message: "timeout" }), "failed"],
      [respond(500, { error: "boom" }), "failed"],
      [respond(502, "<html>bad gateway</html>"), "failed"],
      [respond(404, "Not found"), "failed"],
      [respond(200, "not json"), "failed"],
      [respond(200, { kind: "review" }), "failed"],
      [respond(200, { kind: "something_else" }), "failed"],
      [vi.fn().mockRejectedValue(new TypeError("Failed to fetch")), "failed"],
      [respond(429, { error: "slow down" }), "limit"],
      [respond(401, { error: "sign in" }), "signed_out"],
      [respond(200, { kind: "rejected", code: "UNSAFE_INSTRUCTION", message: "That reads like an instruction." }), "rejected"],
      [respond(400, { error: "Those notes are too long." }), "rejected"],
    ];
    for (const [fetchImpl, kind] of cases) {
      expect((await analyzeNote(input, { fetchImpl })).kind).toBe(kind);
    }
  });

  it("[ai] uses the server's words for a rejected note, with a fallback", async () => {
    expect(await analyzeNote(input, { fetchImpl: respond(200, { kind: "rejected", code: "NOT_NETWORKING_NOTE", message: "That doesn't look like a networking note." }) }))
      .toEqual({ kind: "rejected", message: "That doesn't look like a networking note." });
    expect(await analyzeNote(input, { fetchImpl: respond(400, {}) }))
      .toEqual({ kind: "rejected", message: "We couldn't read that note. Check it and try again." });
  });

  it("[ai] gives up after the time limit even if the request never answers", async () => {
    const fetchImpl = vi.fn(() => new Promise<Response>(() => {}));
    const started = Date.now();
    expect(await analyzeNote(input, { fetchImpl, timeoutMs: 20 })).toEqual({ kind: "failed" });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("[ai] sends only the person fields the AI step needs", async () => {
    const db = createStandInDb("u1", "2026-11-29");
    const built = buildAnalyzeInput("note", "2026-11-29", {
      people: await db.listPeople(),
      tasks: await db.listTasks(),
      introLinks: await db.listIntroLinks(),
      firms: await db.listFirms(),
    });
    expect(Object.keys(built.people[0]).sort()).toEqual(["fieldSources", "firmId", "group", "id", "name", "nicknames", "removedAt"]);
    expect(Object.keys(built.openTasks[0]).sort()).toEqual(["due", "id", "kind", "label", "personId"]);
    const open = await db.listTasks({ status: "open" });
    expect(built.openTasks.map((t) => t.id).sort()).toEqual(open.map((t) => t.id).sort());
    expect(Object.keys(built.introLinks[0]).sort()).toEqual(["fromPersonId", "toPersonId"]);
    expect(built.userFirms.every((f) => f.ownerId !== null)).toBe(true);
  });
});
