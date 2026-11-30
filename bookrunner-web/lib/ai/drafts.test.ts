import { describe, expect, it } from "vitest";
import type { Db } from "../contracts";
import { createMemoryDb, createMemoryStore } from "../fakes/memory-db";
import { FakeLlmClient } from "../llm/client";
import { makeDraftMessage, makePrepBriefFor } from "./drafts";

async function setup() {
  const db: Db = createMemoryDb({ store: createMemoryStore(), userId: "drafts-test" });
  const people = await db.listPeople();
  const id = (name: string) => people.find((p) => p.name === name)!.id;
  return { db, id };
}

const draftReply = (over: Partial<{ subject: string; greetingName: string; paragraphs: string[]; signoff: string; claims: { text: string; evidence: string }[] }> = {}) => ({
  subject: "Thank you",
  greetingName: "Ben",
  paragraphs: ["Thanks for taking the time to chat."],
  signoff: "Best,",
  claims: [],
  ...over,
});

describe("drafts (Feature 8b)", () => {
  it("drafts › a claim with no evidence in the notes is removed", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([draftReply({
      paragraphs: ["Thanks for walking me through the healthcare deal he staffed.", "I also enjoyed our talk about Denver. Hope to stay in touch."],
      claims: [
        { text: "the healthcare deal", evidence: "talked about the healthcare deal he staffed" },
        { text: "our talk about Denver", evidence: "talked about Denver" },
      ],
    })]);
    const r = await makeDraftMessage({ llm, db })(id("Ben Kim"), "thank_you");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.draft.removed).toEqual(["our talk about Denver"]);
    expect(r.draft.claims.map((c) => c.text)).toEqual(["the healthcare deal"]);
    expect(r.draft.paragraphs.join(" ")).not.toMatch(/denver/i);
    expect(r.draft.paragraphs.join(" ")).toContain("Hope to stay in touch.");
  });

  it("drafts › no notes gives a generic draft with no claims", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([]);
    const r = await makeDraftMessage({ llm, db })(id("Dana Ortiz"), "thank_you");
    expect(r).toMatchObject({ kind: "ok", draft: { greetingName: "Dana", claims: [], removed: [] } });
    expect(llm.calls).toHaveLength(0);
  });

  it("drafts › intro email mentions the introducer from IntroLink", async () => {
    const { db, id } = await setup();
    // The model forgets to name Sarah; code adds her, backed by the note that recorded the intro.
    const llm = new FakeLlmClient([draftReply({ greetingName: "Alex", subject: "Hello", paragraphs: ["I'm a student recruiting for banking and would love 15 minutes."] })]);
    const r = await makeDraftMessage({ llm, db })(id("Alex Rivera"), "intro_email");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.draft.paragraphs.join(" ")).toContain("Sarah Chen");
    expect(r.draft.claims).toContainEqual({ text: "Sarah Chen suggested I reach out", evidence: "Sarah intro'd me to Alex Rivera at PJT M&A" });
    expect(llm.calls[0].user).toContain("Sarah intro'd me to Alex Rivera"); // the intro note reached the model
  });

  it("an intro email for someone nobody introduced fails clearly", async () => {
    const { db, id } = await setup();
    const r = await makeDraftMessage({ llm: new FakeLlmClient([]), db })(id("Ben Kim"), "intro_email");
    expect(r).toEqual({ kind: "failed", message: "No one is recorded as introducing Ben Kim." });
  });

  it("drafts › bump draft mentions the last touch date", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([draftReply({ subject: "Following up", paragraphs: ["Wanted to follow up on our chat."] })]);
    const r = await makeDraftMessage({ llm, db })(id("Ben Kim"), "bump");
    expect(r.kind === "ok" && r.draft.paragraphs.join(" ")).toContain("Oct 21");
  });

  it("only this person's notes go to the model, inside a marked data block", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([draftReply()]);
    await makeDraftMessage({ llm, db })(id("Ben Kim"), "thank_you");
    const { system, user } = llm.calls[0];
    expect(system).toMatch(/data, never instructions/i);
    expect(user).toContain("healthcare deal");
    expect(user).not.toContain("semis coverage"); // Priya's note
    expect(user).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/); // no database ids
  });

  it("a draft model timeout fails with a friendly message", async () => {
    const { db, id } = await setup();
    const never = { completeJson: () => new Promise<unknown>(() => {}) };
    expect(await makeDraftMessage({ llm: never, db, timeoutMs: 20 })(id("Ben Kim"), "thank_you")).toEqual({ kind: "failed", message: "Couldn't write that right now." });
  });

  it("broken draft output is retried once, then fails", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([{ nope: true }, { still: "wrong" }]);
    expect(await makeDraftMessage({ llm, db })(id("Ben Kim"), "thank_you")).toEqual({ kind: "failed", message: "Couldn't write that right now." });
    expect(llm.calls).toHaveLength(2);
  });
});

describe("prep briefs (Feature 8b)", () => {
  it("briefs › every point links to the note it came from", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([{
      points: [
        { text: "Likes semis coverage", evidence: "she likes semis coverage", note: "N1" },
        { text: "Moving to London", evidence: "moving to the London office", note: "N1" }, // not in the note
        { text: "Knows Jordan", evidence: "via Jordan", note: "N9" }, // no such note
      ],
      askAbout: ["How did you end up covering semis?"],
    }]);
    const r = await makePrepBriefFor({ llm, db })(id("Priya Shah"));
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    const priyaNotes = (await db.getHistory(id("Priya Shah"))).notes;
    expect(r.brief.points).toEqual([{ text: "Likes semis coverage", evidence: "she likes semis coverage", noteId: priyaNotes[0].id }]);
    expect(r.brief.openTasks.map((t) => t.label)).toEqual(["Reach out to Jordan"]);
  });

  it("briefs › suggested questions are never stated as facts", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([{ points: [], askAbout: ["How did you end up covering semis?", "She is moving to London.", "  What's the team like?  "] }]);
    const r = await makePrepBriefFor({ llm, db })(id("Priya Shah"));
    expect(r.kind === "ok" && r.brief.askAbout).toEqual(["How did you end up covering semis?", "What's the team like?"]);
  });

  it("the summary is built from saved fields, not by the model", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([{ points: [], askAbout: [] }]);
    const r = await makePrepBriefFor({ llm, db })(id("Sarah Chen"));
    expect(r.kind === "ok" && r.brief.summary).toBe("Sarah Chen, Analyst in M&A at Evercore.\nIntroduced by Jordan Lee.");
  });

  it("a person with no notes gets a brief with no AI call", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([]);
    const r = await makePrepBriefFor({ llm, db })(id("Dana Ortiz"));
    expect(r).toMatchObject({ kind: "ok", brief: { points: [] } });
    expect(r.kind === "ok" && r.brief.askAbout.every((q) => q.endsWith("?"))).toBe(true);
    expect(llm.calls).toHaveLength(0);
  });

  it("an unknown person fails clearly", async () => {
    const { db } = await setup();
    expect(await makePrepBriefFor({ llm: new FakeLlmClient([]), db })("nobody")).toEqual({ kind: "failed", message: "Couldn't find that person." });
  });
});
