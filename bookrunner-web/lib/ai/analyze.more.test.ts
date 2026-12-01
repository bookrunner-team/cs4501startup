// analyzeNote: the exact rules around the model call, pinned (mutation testing found these unchecked).
import { describe, expect, it } from "vitest";
import type { AnalyzeResult } from "../contracts";
import { LlmError } from "../llm/client";
import { makeAnalyzeNote } from "./analyze";
import { inputFrom, modelSays, sampleNote } from "./testing";

const review = (r: AnalyzeResult) => {
  if (r.kind !== "review") throw new Error(JSON.stringify(r));
  return r;
};

describe("a note that is only a name", () => {
  it("asks exactly one blocking question and calls no model", async () => {
    const { input, personId } = await sampleNote("Sarah.");
    const llm = modelSays([]);
    expect(await makeAnalyzeNote({ llm })(input)).toEqual({
      kind: "review",
      suggestions: [],
      questions: [{
        id: "name-only", kind: "which_person", suggestionId: null, prompt: "Is this Sarah Chen?", quote: "Sarah",
        options: [{ label: "Sarah Chen", value: personId("Sarah Chen") }, { label: "Someone new", value: "new" }],
        defaultValue: personId("Sarah Chen"), blocksSaving: true,
      }],
      secondOpinion: "unavailable",
    });
    expect(llm.calls).toHaveLength(0);
  });

  it("with two people of that name, asks which, with no default", async () => {
    const { db } = await sampleNote("x");
    const note = await db.saveDraftNote({ text: "Alex Shah", source: "typed", quickLog: null, writtenOn: "2026-10-21", personId: null });
    await db.saveReviewedNote(note.id, [{ id: "a", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "new_person", name: { value: "Alex Shah", quote: "Alex Shah" }, firmId: null }], {});
    const input = await inputFrom(db, "Alex");
    const q = review(await makeAnalyzeNote({ llm: modelSays([]) })(input)).questions[0];
    expect(q).toMatchObject({ prompt: "Which Alex?", defaultValue: null });
    expect(q.options.map((o) => o.label)).toEqual(["Alex Rivera", "Alex Shah", "Someone new"]);
  });

  it("more than three words, digits, or a name nobody has go to the model", async () => {
    for (const note of ["Sarah Chen from Evercore", "Sarah 2", "Tyler"]) {
      const { input } = await sampleNote(note);
      const llm = modelSays([]);
      await makeAnalyzeNote({ llm })(input);
      expect(llm.calls, note).toHaveLength(1);
    }
    const { input } = await sampleNote("Sarah Chen Evercore"); // three words that aren't one person
    const llm = modelSays([]);
    await makeAnalyzeNote({ llm })(input);
    expect(llm.calls).toHaveLength(1);
  });
});

describe("what the model is sent", () => {
  it("the date, the people (never removed ones), the open tasks, then the note, one per line", async () => {
    const { db, personId } = await sampleNote("x");
    await db.removePerson(personId("Dana Ortiz"));
    const input = await inputFrom(db, "great chat with Ben Kim", "2026-10-22");
    input.people.push({ ...input.people[0], id: "gone", name: "Removed Person", removedAt: "2026-10-01T00:00:00Z" });
    const llm = modelSays([]);
    await makeAnalyzeNote({ llm })(input);
    const lines = llm.calls[0].user.split("\n");
    expect(lines[0]).toBe("WRITTEN_ON: 2026-10-22");
    expect(lines[1].startsWith("PEOPLE: ")).toBe(true);
    const people = JSON.parse(lines[1].slice("PEOPLE: ".length));
    expect(people[0]).toEqual({ id: personId("Sarah Chen"), name: "Sarah Chen", nicknames: [], firm: "evr", group: "M&A" });
    expect(people.map((p: { name: string }) => p.name)).not.toContain("Removed Person");
    expect(lines[2]).toBe(`OPEN_TASKS: ${JSON.stringify(input.openTasks)}`);
    expect(lines.slice(-3)).toEqual(["<<<STUDENT_NOTE", "great chat with Ben Kim", "STUDENT_NOTE>>>"]);
  });

  it("a fake start marker inside the note is removed too", async () => {
    const { input } = await sampleNote("great chat <<<STUDENT_NOTE with Ben Kim");
    const llm = modelSays([]);
    await makeAnalyzeNote({ llm })(input);
    expect(llm.calls[0].user.split("<<<STUDENT_NOTE")).toHaveLength(2);
  });

  it("broken output twice says so, differently from a timeout", async () => {
    const { input } = await sampleNote("coffee w/ Ben Kim");
    const llm = modelSays(new LlmError("bad"), new LlmError("bad"));
    expect(await makeAnalyzeNote({ llm })(input)).toEqual({ kind: "failed", message: "Couldn't read that note right now. We kept it, so try again in a minute." });
  });
});

describe("task and intro rules, edge cases", () => {
  it("an item already 'Suggested, not added' is left alone, not turned into an update", async () => {
    const { input, personId } = await sampleNote("great chat with Ben Kim");
    const llm = modelSays([{ kind: "new_task", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, taskKind: "follow_up", label: "x", duePhrase: { value: "in 2 weeks", quote: "in 2 weeks" } }]);
    expect(review(await makeAnalyzeNote({ llm })(input)).suggestions[0]).toMatchObject({ kind: "new_task", state: "suggested_not_added" });
  });

  it("moving a task that isn't open fails the check", async () => {
    const { input, personId } = await sampleNote("Ben Kim moved our call to next week", "2026-10-28");
    const llm = modelSays([{ kind: "update_task", taskId: "no-such-task", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, duePhrase: { value: "next week", quote: "next week" } }]);
    expect(review(await makeAnalyzeNote({ llm })(input)).suggestions[0]).toMatchObject({ state: "suggested_not_added" });
  });

  it("an undated task for someone with an open follow-up stays a new task", async () => {
    const { input, personId } = await sampleNote("thank Ben Kim for his time");
    const llm = modelSays([{ kind: "new_task", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, taskKind: "thank_you", label: "Thank Ben Kim", duePhrase: null }]);
    expect(review(await makeAnalyzeNote({ llm })(input)).suggestions[0]).toMatchObject({ kind: "new_task", state: "ready" });
  });

  it("a dated task for someone new stays a new task", async () => {
    const { input } = await sampleNote("coffee w/ Sam Park, follow up in 2 wks");
    const llm = modelSays([{ kind: "new_task", person: { newName: { value: "Sam Park", quote: "Sam Park" } }, taskKind: "follow_up", label: "Follow up", duePhrase: { value: "in 2 wks", quote: "in 2 wks" } }]);
    expect(review(await makeAnalyzeNote({ llm })(input)).suggestions[0]).toMatchObject({ kind: "new_task" });
  });

  it("a new date for a call moves an open follow-up when there's no open call", async () => {
    const { input, personId, openTask } = await sampleNote("call Ben Kim next week", "2026-10-28");
    const llm = modelSays([{ kind: "new_task", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, taskKind: "chat", label: "Call Ben Kim", duePhrase: { value: "next week", quote: "next week" } }]);
    expect(review(await makeAnalyzeNote({ llm })(input)).suggestions[0]).toMatchObject({ kind: "update_task", taskId: openTask("Follow up with Ben Kim") });
  });

  it("an intro that makes no loop is saved as is", async () => {
    const { input, personId } = await sampleNote("Ben Kim intro'd me to Marcus Webb");
    const llm = modelSays([{ kind: "new_intro", from: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, to: { existingId: personId("Marcus Webb"), quote: "Marcus Webb" }, evidence: { value: "Ben Kim intro'd me to Marcus Webb", quote: "Ben Kim intro'd me to Marcus Webb" } }]);
    const r = review(await makeAnalyzeNote({ llm })(input));
    expect(r.suggestions[0].state).toBe("ready");
    expect(r.questions).toEqual([]);
  });

  it("an intro into a chain from a different branch isn't mistaken for a loop", async () => {
    // Jordan → Sarah → Alex and Jordan → Priya: "Priya introduced me to Alex" joins two branches, no loop.
    const { input, personId } = await sampleNote("Priya Shah introduced me to Alex Rivera");
    const llm = modelSays([{ kind: "new_intro", from: { existingId: personId("Priya Shah"), quote: "Priya Shah" }, to: { existingId: personId("Alex Rivera"), quote: "Alex Rivera" }, evidence: { value: "Priya Shah introduced me to Alex Rivera", quote: "Priya Shah introduced me to Alex Rivera" } }]);
    expect(review(await makeAnalyzeNote({ llm })(input)).suggestions[0].state).toBe("ready");
  });
});
