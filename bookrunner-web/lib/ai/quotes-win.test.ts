// The student's words decide (B18), evidence may skip words (B07), "sent ty" means no
// thank-you task (B21), the loop question covers who's who (N11), and a group put in the
// firm field is the group (stress R11).
import { describe, expect, it } from "vitest";
import type { ModelSuggestion } from "../contracts";
import { resolveFirmText } from "../firms/catalog";
import { makeAnalyzeNote } from "./analyze";
import { checkDetailed, wordsInOrder } from "./check";
import { modelSays, sampleNote } from "./testing";

const ctx = (noteText: string) => ({ noteText, writtenOn: "2026-10-21", people: [], userFirms: [] });
const q = (value: string, quote: string) => ({ value, quote });

describe("the quote decides, not the model's tidied value", () => {
  it("a misspelled group the model corrected still asks (B18)", () => {
    const [c] = checkDetailed([{ kind: "new_person", name: q("Leo Grant", "Leo Grant"), firm: q("HL", "HL"), group: q("Industrials", "industrails") }], ctx("Leo Grant, HL industrails analyst"));
    expect(c.reasons.map((r) => r.kind)).toEqual(["group"]);
    expect((c.suggestion as { group?: unknown }).group).toBeUndefined();
  });

  it("shorthand the model expanded is still shorthand", () => {
    const [c] = checkDetailed([{ kind: "new_person", name: q("Leo Grant", "Leo Grant"), firm: q("Goldman Sachs", "GS"), group: q("M&A", "M&A") }], ctx("Leo Grant, GS M&A"));
    expect(c.reasons.map((r) => r.kind)).toEqual(["firm"]);
  });

  it("a group in the firm field becomes the group", () => {
    const [c] = checkDetailed([{ kind: "new_person", name: q("Jack Ames", "Jack Ames"), firm: q("CNR", "CNR") }], ctx("Jack Ames, Jeff CNR associate"));
    expect(c.suggestion).toMatchObject({ state: "ready", group: { value: "Consumer & Retail", quote: "CNR" } });
    expect((c.suggestion as { firm?: unknown }).firm).toBeUndefined();
  });

  it("Arsenal is private equity", () => {
    expect(resolveFirmText("Arsenal", null)).toMatchObject({ kind: "match", firm: { id: "arsenal", kind: "private_equity" } });
  });
});

describe("evidence with words left out", () => {
  it("accepts the note's words in order, and nothing else", () => {
    const note = "said I should talk to his VP Melissa Ortega and also his old analyst class buddy Tom at Moelis";
    expect(wordsInOrder(note, "said I should talk to his old analyst class buddy Tom at Moelis")).toBe(true);
    expect(wordsInOrder(note, "said I should talk to Tom at Goldman")).toBe(false);
    expect(wordsInOrder(note, "Tom Moelis")).toBe(false); // too short to count
  });

  it("an intro with such evidence is kept", () => {
    const note = "Ryan Kim said I should talk to his VP Melissa Ortega and also his buddy Tom at Moelis";
    const [c] = checkDetailed([{ kind: "new_intro", from: { newName: q("Ryan Kim", "Ryan Kim") }, to: { newName: q("Tom", "Tom") }, evidence: q("Ryan said talk to Tom", "said I should talk to his buddy Tom at Moelis") } as ModelSuggestion], ctx(note));
    expect(c.suggestion.state).not.toBe("suggested_not_added");
  });
});

describe("note-level rules", () => {
  it("'sent ty' means no thank-you task (B21)", async () => {
    const { input } = await sampleNote("NY. follow up 2 wks. Goldman. VP. Isabella Rossi. sent ty.");
    const result = await makeAnalyzeNote({ llm: modelSays([{ kind: "new_task", person: { newName: q("Isabella Rossi", "Isabella Rossi") }, taskKind: "thank_you", label: "Thank Isabella", duePhrase: null }]) })(input);
    expect(result.kind === "review" && result.suggestions[0].state).toBe("suggested_not_added");
  });

  it("the loop question also settles who Jordan is for his other suggestions (N11)", async () => {
    const { input, personId } = await sampleNote("Sarah introduced me to Jordan");
    const jordan = { existingId: personId("Jordan Lee"), quote: "Jordan" };
    const result = await makeAnalyzeNote({
      llm: modelSays([
        { kind: "new_intro", from: { existingId: personId("Sarah Chen"), quote: "Sarah" }, to: jordan, evidence: q("Sarah introduced me to Jordan", "Sarah introduced me to Jordan") },
        { kind: "new_task", person: jordan, taskKind: "follow_up", label: "Reach out to Jordan", duePhrase: null },
      ]),
    })(input);
    expect(result.kind === "review" && result.questions.map((x) => x.kind)).toEqual(["other"]);
  });
});
