// Names inside longer quotes, one question per person per note, moving beats closing,
// full-name firm typos (benchmark B05, B08, B09, B19; hard N02, N03, N10), and Kathryn spellings (B17).
import { describe, expect, it } from "vitest";
import { checkDetailed, nameSpans } from "./check";
import { canonicalTitle } from "./normalize";
import { matchPerson } from "./match";
import { makeAnalyzeNote } from "./analyze";
import { applyAnswers, buildQuestions } from "./questions";
import { modelSays, sampleNote } from "./testing";

describe("the name inside a longer quote", () => {
  it("splits off what comes after the name", () => {
    expect(nameSpans("Lauren Wu from JPM TMT")).toEqual(["Lauren Wu from JPM TMT", "Lauren Wu", "Lauren"]);
    expect(nameSpans("marcus lee (evercore)")).toEqual(["marcus lee (evercore)", "marcus lee", "marcus"]);
    expect(nameSpans("Dana at Goldman FIG")).toEqual(["Dana at Goldman FIG", "Dana"]);
    expect(nameSpans("Ben Kim")).toEqual(["Ben Kim", "Ben"]);
  });

  it("a match quoted with extra words is still a clear match", async () => {
    const { input, personId } = await sampleNote("2nd chat w/ Ben Kim from Centerview, great chat");
    const [c] = checkDetailed([{ kind: "timeline", person: { existingId: personId("Ben Kim"), quote: "Ben Kim from Centerview" }, text: { value: "great chat", quote: "great chat" } }], { noteText: input.noteText, writtenOn: input.writtenOn, people: input.people, userFirms: [] });
    expect(c.suggestion.state).toBe("ready");
  });

  it("a quote that names someone else still fails", async () => {
    const { input, personId } = await sampleNote("2nd chat w/ Priya Shah from MS");
    const [c] = checkDetailed([{ kind: "timeline", person: { existingId: personId("Ben Kim"), quote: "Priya Shah from MS" }, text: { value: "2nd chat", quote: "2nd chat" } }], { noteText: input.noteText, writtenOn: input.writtenOn, people: input.people, userFirms: [] });
    expect(c.suggestion.state).toBe("suggested_not_added");
  });
});

describe("one 'same person?' question per person per note", () => {
  const setup = async () => {
    const { input, personId } = await sampleNote("call with Benjamin Kim, talked Centerview culture");
    const ben = { existingId: personId("Ben Kim"), quote: "Benjamin Kim" };
    const ctx = { noteText: input.noteText, writtenOn: input.writtenOn, people: input.people, userFirms: [] };
    const checked = checkDetailed([
      { kind: "timeline", person: ben, text: { value: "talked Centerview culture", quote: "talked Centerview culture" } },
      { kind: "new_task", person: ben, taskKind: "thank_you", label: "Thank Ben", duePhrase: null },
    ], ctx);
    return { built: buildQuestions(checked, ctx), benId: personId("Ben Kim") };
  };

  it("asks once", async () => {
    const { built } = await setup();
    expect(built.questions.filter((q) => q.kind === "same_person")).toHaveLength(1);
  });

  it("the answer covers every suggestion naming them", async () => {
    const { built, benId } = await setup();
    const yes = applyAnswers({ kind: "review", ...built, secondOpinion: "done" }, { [built.questions[0].id]: benId });
    expect(yes.kind === "review" && yes.suggestions.map((s) => s.state)).toEqual(["ready", "ready"]);
    const no = applyAnswers({ kind: "review", ...built, secondOpinion: "done" }, { [built.questions[0].id]: "new" });
    expect(no.kind === "review" && no.suggestions.map((s) => (s as { person?: unknown }).person)).toEqual([
      { newName: { value: "Benjamin Kim", quote: "Benjamin Kim" } },
      { newName: { value: "Benjamin Kim", quote: "Benjamin Kim" } },
    ]);
  });

  it("unanswered, every suggestion naming them waits", async () => {
    const { built } = await setup();
    const none = applyAnswers({ kind: "review", ...built, secondOpinion: "done" }, {});
    expect(none.kind === "review" && none.suggestions.map((s) => s.state)).toEqual(["needs_answer", "needs_answer"]);
  });
});

describe("a task the note both moves and closes is moved (N10)", () => {
  it("keeps the move and drops the close", async () => {
    const { input, personId } = await sampleNote("Ben Kim said ping him after Thanksgiving", "2026-11-23");
    const ben = { existingId: personId("Ben Kim"), quote: "Ben Kim" };
    const task = input.openTasks.find((t) => t.personId === personId("Ben Kim"))!;
    const result = await makeAnalyzeNote({
      llm: modelSays([
        { kind: "close_task", taskId: task.id, person: ben, evidence: { value: "ping him after Thanksgiving", quote: "ping him after Thanksgiving" } },
        { kind: "update_task", taskId: task.id, person: ben, duePhrase: { value: "after Thanksgiving", quote: "after Thanksgiving" } },
      ]),
    })(input);
    expect(result.kind === "review" && result.suggestions.slice(0, 2).map((s) => [s.kind, s.state])).toEqual([
      ["close_task", "suggested_not_added"],
      ["update_task", expect.not.stringMatching("suggested_not_added")],
    ]);
  });
});

describe("titles and firm typos", () => {
  it("ED stays ED", () => {
    expect(canonicalTitle("she's an ED now")).toBe("ED");
    expect(canonicalTitle("executive director")).toBe("ED");
    expect(canonicalTitle("director")).toBe("Director");
  });

  it("a misspelled full firm name with one close match is corrected; shorthand still asks", () => {
    const ctx = (noteText: string) => ({ noteText, writtenOn: "2026-10-21", people: [], userFirms: [] });
    const [evr] = checkDetailed([{ kind: "new_person", name: { value: "Emily Zhao", quote: "Emily Zhao" }, firm: { value: "Evercor", quote: "Evercor" } }], ctx("Emily Zhao at Evercor"));
    expect(evr.suggestion).toMatchObject({ state: "ready", firmId: "evr" });
    const [jpn] = checkDetailed([{ kind: "new_person", name: { value: "Derek Ng", quote: "Derek Ng" }, firm: { value: "JPN", quote: "JPN" } }], ctx("Derek Ng, JPN"));
    expect(jpn.reasons.map((r) => r.kind)).toEqual(["firm"]);
  });
});

describe("Katherine for Kathryn (benchmark B17)", () => {
  const kathryn = { id: "c-kathryn", name: "Kathryn Velloran", nicknames: [], firmId: "lazard", group: null, fieldSources: {}, removedAt: null };
  it("a misspelled first and last name asks 'same person?' instead of making someone new", () => {
    expect(matchPerson("Katherine Velorran", [kathryn])).toEqual({ kind: "ask_same", personId: "c-kathryn", reason: "typo" });
  });
  it("Catherine, Kathy and Kate are the same first name", () => {
    for (const written of ["Catherine Velloran", "Kathy Velloran", "Kate Velloran"]) {
      expect(matchPerson(written, [kathryn])).toEqual({ kind: "ask_same", personId: "c-kathryn", reason: "nickname" });
    }
  });
  it("a different last name is still a different person", () => {
    expect(matchPerson("Katherine Morales", [kathryn])).toEqual({ kind: "new" });
  });
});
