// Drafts and briefs: the exact rules, pinned (mutation testing found these unchecked).
import { describe, expect, it } from "vitest";
import type { Db } from "../contracts";
import { createMemoryDb, createMemoryStore } from "../fakes/memory-db";
import { FakeLlmClient } from "../llm/client";
import { makeDraftMessage, makePrepBriefFor } from "./drafts";
import { NoRecordingError } from "./recorded-client";

async function setup() {
  const db: Db = createMemoryDb({ store: createMemoryStore(), userId: "drafts-more" });
  const people = await db.listPeople();
  const id = (name: string) => people.find((p) => p.name === name)!.id;
  return { db, id };
}
const reply = (over: Record<string, unknown> = {}) => ({ subject: "Thank you", greetingName: "Ben", paragraphs: ["Thanks for your time."], signoff: "Best,", claims: [], ...over });
const ok = <T extends { kind: string }>(r: T) => {
  if (r.kind !== "ok") throw new Error(JSON.stringify(r));
  return r as Extract<T, { kind: "ok" }>;
};
const ok2 = (r: Awaited<ReturnType<ReturnType<typeof makeDraftMessage>>>) => ok(r).draft;
const brief = (r: Awaited<ReturnType<ReturnType<typeof makePrepBriefFor>>>) => ok(r).brief;

async function addNote(db: Db, personId: string, text: string, writtenOn: string) {
  const note = await db.saveDraftNote({ text, source: "typed", quickLog: null, writtenOn, personId });
  await db.saveReviewedNote(note.id, [], {});
  return note.id;
}

describe("generic drafts (no notes, no AI call)", () => {
  it("a thank-you and a bump have fixed wording", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([]);
    expect(ok2(await makeDraftMessage({ llm, db })(id("Dana Ortiz"), "thank_you"))).toEqual({
      personId: id("Dana Ortiz"), kind: "thank_you", subject: "Thank you", greetingName: "Dana",
      paragraphs: ["Thank you again for your time. I really appreciated it."], signoff: "Best,", claims: [], removed: [],
    });
    expect(ok2(await makeDraftMessage({ llm, db })(id("Dana Ortiz"), "bump"))).toMatchObject({
      subject: "Following up", paragraphs: ["I wanted to follow up and see if you might have time for a quick call."],
    });
  });

  it("an unknown person fails clearly", async () => {
    const { db } = await setup();
    expect(await makeDraftMessage({ llm: new FakeLlmClient([]), db })("nobody", "thank_you")).toEqual({ kind: "failed", message: "Couldn't find that person." });
  });
});

describe("drafts written by the model", () => {
  it("empty greeting or sign-off fall back to the first name and 'Best,'", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ greetingName: "", signoff: "" })]), db })(id("Ben Kim"), "thank_you"));
    expect(d).toMatchObject({ greetingName: "Ben", signoff: "Best," });
  });

  it("keeps the model's subject, greeting and sign-off when it gives them", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ subject: "Great chat", greetingName: "Benjamin", signoff: "Thanks," })]), db })(id("Ben Kim"), "thank_you"));
    expect(d).toMatchObject({ subject: "Great chat", greetingName: "Benjamin", signoff: "Thanks," });
  });

  it("blank paragraphs are dropped and the rest trimmed", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["  ", "  Thanks again.  ", ""] })]), db })(id("Ben Kim"), "thank_you"));
    expect(d.paragraphs).toEqual(["Thanks again."]);
  });

  it("evidence shorter than 3 characters doesn't count, even if it appears in a note", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["Thanks for the M&A chat.", "Talk soon."], claims: [{ text: "M&A chat", evidence: "M&" }] })]), db })(id("Ben Kim"), "thank_you"));
    expect(d.removed).toEqual(["M&A chat"]);
    expect(d.paragraphs).toEqual(["Talk soon."]);
  });

  it("evidence matches the notes ignoring case and spacing", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ claims: [{ text: "the deal", evidence: "THE   HEALTHCARE deal" }] })]), db })(id("Ben Kim"), "thank_you"));
    expect(d.claims).toEqual([{ text: "the deal", evidence: "THE   HEALTHCARE deal" }]);
    expect(d.removed).toEqual([]);
  });

  it("if every sentence carried an unbacked claim, the generic draft is used", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["Loved our talk about Denver."], claims: [{ text: "Denver", evidence: "Denver" }] })]), db })(id("Ben Kim"), "thank_you"));
    expect(d.paragraphs).toEqual(["Thank you again for your time. I really appreciated it."]);
  });

  it("a removed claim takes out only its own sentence, matching case-insensitively", async () => {
    const { db, id } = await setup();
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["Thanks a lot! Our DENVER chat was fun. See you soon"], claims: [{ text: "denver chat", evidence: "denver" }] })]), db })(id("Ben Kim"), "thank_you"));
    expect(d.paragraphs).toEqual(["Thanks a lot! See you soon"]);
  });

  it("a bump doesn't repeat the date if the model already said it, and a thank-you never adds it", async () => {
    const { db, id } = await setup();
    const bump = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["Since our Oct 21 chat, I've been thinking."] })]), db })(id("Ben Kim"), "bump"));
    expect(bump.paragraphs).toEqual(["Since our Oct 21 chat, I've been thinking."]);
    const thanks = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply()]), db })(id("Ben Kim"), "thank_you"));
    expect(thanks.paragraphs.join(" ")).not.toContain("since we spoke");
  });

  it("a bump for someone never touched adds no date line", async () => {
    const { db, id } = await setup(); // Alex Rivera: no last touch, but the intro note mentions him
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["Following up."] })]), db })(id("Alex Rivera"), "bump"));
    expect(d.paragraphs).toEqual(["Following up."]);
  });

  it("an intro email that already names and backs the introducer is left alone", async () => {
    const { db, id } = await setup();
    const claim = { text: "sarah suggested I write", evidence: "Sarah intro'd me to Alex Rivera" };
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ paragraphs: ["SARAH suggested I write."], claims: [claim] })]), db })(id("Alex Rivera"), "intro_email"));
    expect(d.paragraphs).toEqual(["SARAH suggested I write."]);
    expect(d.claims).toEqual([claim]);
  });

  it("the intro claim quotes just the sentence about the introducer, without its full stop", async () => {
    const { db, id } = await setup();
    const priya = id("Priya Shah");
    const jordan = id("Jordan Lee");
    await addNote(db, jordan, "Met at the fair. Jordan Lee said to email Priya Shah.", "2026-10-20");
    // Priya's own note also names Jordan, so make the intro note the only match by link.
    const links = await db.listIntroLinks();
    expect(links.some((l) => l.fromPersonId === jordan && l.toPersonId === priya)).toBe(true);
    const d = ok2(await makeDraftMessage({ llm: new FakeLlmClient([reply({ greetingName: "Priya", paragraphs: ["Hello."] })]), db })(priya, "intro_email"));
    expect(d.claims[0].evidence).not.toMatch(/[.!?]$/);
    expect(d.claims[0].evidence).toContain("Jordan");
  });

  it("the intro note is found through the intro link even when it doesn't name both people", async () => {
    const { db, id } = await setup();
    const ben = id("Ben Kim");
    const marcus = id("Marcus Webb");
    const note = await db.saveDraftNote({ text: "Ben connected us at the alumni dinner", source: "typed", quickLog: null, writtenOn: "2026-10-25", personId: null });
    await db.saveReviewedNote(note.id, [{ id: "i", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "new_intro", from: { existingId: ben, quote: "Ben" }, to: { existingId: marcus, quote: "Marcus" }, evidence: { value: "Ben connected us", quote: "Ben connected us" } }], {});
    const llm = new FakeLlmClient([reply({ greetingName: "Marcus", paragraphs: ["Hello."] })]);
    const d = ok2(await makeDraftMessage({ llm, db })(marcus, "intro_email"));
    expect(d.claims).toEqual([{ text: "Ben Kim suggested I reach out", evidence: "Ben connected us at the alumni dinner" }]);
    expect(llm.calls[0].user).toContain("Ben connected us at the alumni dinner");
  });

  it("notes go to the model oldest first, numbered, with their dates", async () => {
    const { db, id } = await setup();
    const ben = id("Ben Kim");
    await addNote(db, ben, "first met Ben at the career fair", "2026-09-30");
    const llm = new FakeLlmClient([reply()]);
    await makeDraftMessage({ llm, db })(ben, "thank_you");
    const user = llm.calls[0].user;
    expect(user).toContain("[N1 2026-09-30] first met Ben at the career fair");
    expect(user).toMatch(/\[N2 2026-10-21\] coffee w\/ Ben Kim/);
    expect(user).toContain("TO: Ben Kim (Analyst, M&A, Centerview)");
    expect(user).toContain("KIND: thank_you");
  });

  it("the model's failures become friendly messages, and fake mode's 'no recording' is passed on", async () => {
    const { db, id } = await setup();
    const broken = new FakeLlmClient([{ nope: 1 }, { nope: 2 }]);
    expect(await makeDraftMessage({ llm: broken, db })(id("Ben Kim"), "thank_you")).toEqual({ kind: "failed", message: "Couldn't write that right now." });
    const noRec = { completeJson: async () => { throw new NoRecordingError("x"); } };
    expect(await makeDraftMessage({ llm: noRec, db })(id("Ben Kim"), "thank_you")).toEqual({ kind: "failed", message: new NoRecordingError("x").userMessage });
    expect(await makePrepBriefFor({ llm: noRec, db })(id("Ben Kim"))).toEqual({ kind: "failed", message: new NoRecordingError("x").userMessage });
    expect(await makePrepBriefFor({ llm: new FakeLlmClient([{ x: 1 }, { y: 2 }]), db })(id("Ben Kim"))).toEqual({ kind: "failed", message: "Couldn't open that brief right now." });
  });
});

describe("briefs", () => {
  it("lists only open tasks", async () => {
    const { db, id } = await setup();
    const priya = id("Priya Shah");
    const [task] = (await db.getHistory(priya)).tasks;
    await db.setTaskStatus(task.id, "done");
    expect(brief(await makePrepBriefFor({ llm: new FakeLlmClient([{ points: [], askAbout: [] }]), db })(priya)).openTasks).toEqual([]);
  });

  it("the summary says how you met: introducer, 'came through', or none recorded", async () => {
    const { db, id } = await setup();
    await db.updateField(id("Dana Ortiz"), "title", null);
    expect(brief(await makePrepBriefFor({ llm: new FakeLlmClient([]), db })(id("Dana Ortiz"))).summary).toBe("Dana Ortiz, in RX at Houlihan Lokey.\nNo introducer recorded.");
    // "Came through" is free text on the person, used when there's no introducer.
    const store = createMemoryStore();
    const db2 = createMemoryDb({ store, userId: "came-through" });
    const ben2 = (await db2.listPeople()).find((p) => p.name === "Ben Kim")!;
    store.people.set(ben2.id, { ...store.people.get(ben2.id)!, cameThrough: "Info session" });
    expect(brief(await makePrepBriefFor({ llm: new FakeLlmClient([{ points: [], askAbout: [] }]), db: db2 })(ben2.id)).summary).toBe("Ben Kim, Analyst in M&A at Centerview.\nCame through Info session.");
  });

  it("with no notes, suggests two general questions, with the group when known", async () => {
    const { db, id } = await setup();
    expect(brief(await makePrepBriefFor({ llm: new FakeLlmClient([]), db })(id("Dana Ortiz"))).askAbout).toEqual([
      "What does a typical week look like in RX?",
      "What do you wish you had known before starting?",
    ]);
    await db.updateField(id("Dana Ortiz"), "group", null);
    expect(brief(await makePrepBriefFor({ llm: new FakeLlmClient([]), db })(id("Dana Ortiz"))).askAbout[0]).toBe("What does a typical week look like?");
  });

  it("note labels are read in any case; short evidence is dropped; at most 4 questions", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([{
      points: [{ text: "Semis", evidence: "she likes semis coverage", note: "n1" }, { text: "TMT", evidence: "GS", note: "N1" }],
      askAbout: ["One?", "Two?", "Three?", "Four?", "Five?"],
    }]);
    const b = brief(await makePrepBriefFor({ llm, db })(id("Priya Shah")));
    expect(b.points.map((p) => p.text)).toEqual(["Semis"]);
    expect(b.askAbout).toEqual(["One?", "Two?", "Three?", "Four?"]);
  });

  it("if none of the model's questions are questions, the general ones are used", async () => {
    const { db, id } = await setup();
    const b = brief(await makePrepBriefFor({ llm: new FakeLlmClient([{ points: [], askAbout: ["She likes semis."] }]), db })(id("Priya Shah")));
    expect(b.askAbout).toEqual(["What does a typical week look like in TMT?", "What do you wish you had known before starting?"]);
  });

  it("the brief prompt names the person and holds their notes", async () => {
    const { db, id } = await setup();
    const llm = new FakeLlmClient([{ points: [], askAbout: [] }]);
    await makePrepBriefFor({ llm, db })(id("Priya Shah"));
    expect(llm.calls[0].user).toContain("ABOUT: Priya Shah (Analyst, TMT, Goldman Sachs)");
    expect(llm.calls[0].user).toContain("[N1 ");
  });
});
