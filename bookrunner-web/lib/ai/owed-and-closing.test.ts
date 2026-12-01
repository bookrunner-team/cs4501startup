// A thank-you is owed after a chat unless the note says it was sent (scale Q1); closing a task
// needs evidence of the right thing (stress S18, S30); "Teddy" can be Theodore (stress S03);
// "on the 20th" is a date (scale C10).
import { describe, expect, it } from "vitest";
import type { ModelSuggestion } from "../contracts";
import { resolveDate } from "../dates";
import { makeAnalyzeNote } from "./analyze";
import { matchPerson } from "./match";
import { modelSays, sampleNote } from "./testing";

const q = (value: string, quote = value) => ({ value, quote });
type Sample = Awaited<ReturnType<typeof sampleNote>>;
const run = async (note: string, said: ModelSuggestion[] | ((ctx: Sample) => ModelSuggestion[]), writtenOn?: string) => {
  const ctx = await sampleNote(note, writtenOn);
  const r = await makeAnalyzeNote({ llm: modelSays(typeof said === "function" ? said(ctx) : said) })(ctx.input);
  if (r.kind !== "review") throw new Error(JSON.stringify(r));
  return { r, ctx };
};
const thankYous = (r: Awaited<ReturnType<typeof run>>["r"]) => r.suggestions.filter((s) => s.kind === "new_task" && s.taskKind === "thank_you");

describe("a thank-you is owed after a chat", () => {
  it("for the note's main person, with no invented date", async () => {
    const { r } = await run("call w/ Sam Park from PWP restructuring, talked energy rx", [{ kind: "new_person", name: q("Sam Park") }]);
    expect(thankYous(r)).toEqual([expect.objectContaining({ state: "ready", label: "Send Sam a thank-you", due: null, person: { newName: { value: "Sam Park", quote: "Sam Park" } } })]);
  });

  it("not when the note says it was sent", async () => {
    const { r } = await run("coffee w/ Sam Park, sent thank you that night", [{ kind: "new_person", name: q("Sam Park") }]);
    expect(thankYous(r)).toEqual([]);
  });

  it("only for the person named first, not someone mentioned", async () => {
    const { r } = await run("call w/ Sam Park, her analyst Nina Patel runs the list", [
      { kind: "new_person", name: q("Sam Park") },
      { kind: "new_person", name: q("Nina Patel") },
    ]);
    expect(thankYous(r).map((s) => (s as { label: string }).label)).toEqual(["Send Sam a thank-you"]);
  });

  it("not twice: the model's own thank-you, or one already open, is enough", async () => {
    const { r } = await run("coffee w/ Sam Park, send him a thank you", [
      { kind: "new_person", name: q("Sam Park") },
      { kind: "new_task", person: { newName: q("Sam Park") }, taskKind: "thank_you", label: "Thank Sam", duePhrase: null },
    ]);
    expect(thankYous(r)).toHaveLength(1);
  });

  it("not for a reminder about someone you already know", async () => {
    const { r } = await run("ping Ben Kim after Thanksgiving", ({ personId }) => [
      { kind: "new_task", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, taskKind: "follow_up", label: "Ping Ben", duePhrase: q("after Thanksgiving") },
    ], "2026-11-23");
    expect(thankYous(r)).toEqual([]);
  });

  it("never adds a question of its own", async () => {
    const { r } = await run("chatted with someone about Ben", ({ personId }) => [{ kind: "timeline", person: { existingId: personId("Ben Kim"), quote: "Ben" }, text: q("chatted") }]);
    expect(r.questions.filter((x) => x.kind === "same_person")).toHaveLength(1); // the timeline's own question, not a second
  });
});

describe("closing a task needs the right evidence", () => {
  it("contact in the note closes a reach-out task", async () => {
    const { r } = await run("emailed Ben Kim that I talked to Priya Shah", ({ personId, input }) => {
      const priya = personId("Priya Shah");
      const open = input.openTasks.find((t) => t.personId === priya)!;
      return [{ kind: "close_task", taskId: open.id, person: { existingId: priya, quote: "Priya Shah" }, evidence: q("talked to Priya Shah") }];
    });
    expect(r.suggestions.find((s) => s.kind === "close_task")!.state).not.toBe("suggested_not_added");
  });

  it("a remark about an intro is not contact", async () => {
    const { r } = await run("Priya Shah said she already intro'd me to Jordan Lee", ({ personId, openTask }) => [
      { kind: "close_task", taskId: openTask("Reach out to Jordan"), person: { existingId: personId("Jordan Lee"), quote: "Jordan Lee" }, evidence: q("she already intro'd me to Jordan Lee") },
    ]);
    expect(r.suggestions.find((s) => s.kind === "close_task")!.state).toBe("suggested_not_added");
  });
});

describe("names and dates", () => {
  it("Teddy can be short for Theodore or Edward", () => {
    const people = [{ id: "t", name: "Teddy Brandt", nicknames: [], firmId: null, group: null, fieldSources: {}, removedAt: null }];
    expect(matchPerson("Theodore Brandt", people)).toEqual({ kind: "ask_same", personId: "t", reason: "nickname" });
    expect(matchPerson("Edward Brandt", people)).toEqual({ kind: "ask_same", personId: "t", reason: "nickname" });
  });

  it("'on the 20th' is the 20th this month, or next month once it has passed", () => {
    expect(resolveDate("follow up on the 20th", "2026-11-09")).toMatchObject({ date: "2026-11-20", rule: "day_of_month", ask: false });
    expect(resolveDate("the 5th", "2026-12-20")).toMatchObject({ date: "2027-01-05" });
    expect(resolveDate("the 31st", "2026-11-09")).toMatchObject({ date: "2026-12-31" }); // no Nov 31
  });
});
