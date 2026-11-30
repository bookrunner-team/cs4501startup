import { describe, expect, it } from "vitest";
import type { ModelSuggestion } from "../contracts";
import { checkSuggestions, type CheckContext } from "./check";

const people = [
  { id: "p-ben", name: "Ben Kim", nicknames: [], firmId: "cvp", group: "M&A", fieldSources: {}, removedAt: null },
  { id: "p-jordan", name: "Jordan Lee", nicknames: [], firmId: "laz", group: "RX", fieldSources: {}, removedAt: null },
];

function ctx(noteText: string, writtenOn = "2026-10-21"): CheckContext {
  return { noteText, writtenOn, people, userFirms: [] };
}

const ben = { existingId: "p-ben", quote: "Ben Kim" };

describe("source-word check", () => {
  it("check › item with no source words is suggested_not_added", () => {
    // E31: a follow-up the note never asked for.
    const [s] = checkSuggestions(
      [{ kind: "new_task", person: { existingId: "p-ben", quote: "" }, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "in 1 week", quote: null } }],
      ctx("had coffee"),
    );
    expect(s.state).toBe("suggested_not_added");
  });

  it("check › a dated task with a quoted name but no quoted date phrase is suggested_not_added", () => {
    // E31b: "Ben Kim" is in the note, "in 2 weeks" is not.
    const [s] = checkSuggestions(
      [{ kind: "new_task", person: ben, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "in 2 weeks", quote: "in 2 weeks" } }],
      ctx("great chat with Ben Kim"),
    );
    expect(s.check.quotes).toMatchObject({ person: true, duePhrase: false });
    expect(s.state).toBe("suggested_not_added");
    expect(s.kind === "new_task" && s.due).toBeNull();
  });

  it("check › a missing optional quote drops only that field", () => {
    const [s] = checkSuggestions(
      [{ kind: "new_person", name: { value: "Sarah Kim", quote: "Sarah Kim" }, title: { value: "VP", quote: "VP" }, group: { value: "DCM", quote: "DCM" }, firm: { value: "JPM", quote: "JPM" } }],
      ctx("coffee w/ Sarah Kim, JPM DCM"),
    );
    expect(s.state).toBe("ready");
    expect(s.kind === "new_person" && s.title).toBeUndefined();
    expect(s.kind === "new_person" && s.group?.value).toBe("DCM");
    expect(s.kind === "new_person" && s.firmId).toBe("jpm");
  });

  it("check › close_task without evidence words is suggested_not_added", () => {
    const [s] = checkSuggestions(
      [{ kind: "close_task", taskId: "t-1", person: { existingId: "p-jordan", quote: "Jordan" }, evidence: { value: "talked to Jordan", quote: null } }],
      ctx("Jordan is at Lazard"),
    );
    expect(s.state).toBe("suggested_not_added");
  });

  it("check › source words not found in the note fail the check", () => {
    const [s] = checkSuggestions(
      [{ kind: "timeline", person: ben, text: { value: "talked about Denver", quote: "talked about Denver" } }],
      ctx("coffee with Ben Kim, talked about the healthcare deal"),
    );
    expect(s.check.quotes.text).toBe(false);
    expect(s.state).toBe("suggested_not_added");
  });

  it("check › case and spacing differences still match", () => {
    const [s] = checkSuggestions(
      [{ kind: "timeline", person: { existingId: "p-ben", quote: "ben   KIM" }, text: { value: "great chat", quote: "Great\nchat" } }],
      ctx("great   chat with Ben Kim"),
    );
    expect(s.check.quotes).toEqual({ person: true, text: true });
    expect(s.state).toBe("ready");
  });

  it("dates › every due date comes from resolveDate, never the model", () => {
    const [clear, holiday, vague] = checkSuggestions(
      [
        { kind: "new_task", person: ben, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "in 2 wks", quote: "in 2 wks" } },
        { kind: "new_task", person: ben, taskKind: "follow_up", label: "Ping Ben Kim", duePhrase: { value: "after Thanksgiving", quote: "after Thanksgiving" } },
        { kind: "new_task", person: ben, taskKind: "follow_up", label: "Follow up with Ben Kim", duePhrase: { value: "soon", quote: "soon" } },
      ],
      ctx("Ben Kim: follow up in 2 wks, ping after Thanksgiving, or soon", "2026-11-23"),
    );
    expect(clear).toMatchObject({ due: "2026-12-07", state: "ready", check: { dateFromCode: true } });
    expect(holiday).toMatchObject({ due: "2026-11-30", state: "needs_answer" });
    expect(vague).toMatchObject({ due: null, state: "needs_answer" });
  });

  it("a task with no date phrase has no due date and still passes", () => {
    const [s] = checkSuggestions(
      [{ kind: "new_task", person: ben, taskKind: "thank_you", label: "Thank Ben Kim", duePhrase: null }],
      ctx("great chat with Ben Kim"),
    );
    expect(s).toMatchObject({ state: "ready", due: null, check: { dateFromCode: false } });
  });

  it("an ambiguous firm needs an answer instead of a guess", () => {
    const [s] = checkSuggestions(
      [{ kind: "new_person", name: { value: "Tyler Brooks", quote: "Tyler Brooks" }, firm: { value: "GS", quote: "GS" }, group: { value: "M&A", quote: "M&A" } }],
      ctx("coffee w/ Tyler Brooks, 2nd yr analyst at GS M&A"),
    );
    expect(s).toMatchObject({ state: "needs_answer", firmId: null });
  });

  it("a person matched to someone not in the app fails the check", () => {
    const [s] = checkSuggestions(
      [{ kind: "timeline", person: { existingId: "p-nobody", quote: "Ben Kim" }, text: { value: "great chat", quote: "great chat" } }],
      ctx("great chat with Ben Kim"),
    );
    expect(s.state).toBe("suggested_not_added");
  });

  it("gives every suggestion an id and a confidence between 0 and 1", () => {
    const out = checkSuggestions(
      [
        { kind: "timeline", person: ben, text: { value: "great chat", quote: "great chat" } },
        { kind: "timeline", person: ben, text: { value: "Denver", quote: "Denver" } },
      ] satisfies ModelSuggestion[],
      ctx("great chat with Ben Kim"),
    );
    expect(new Set(out.map((s) => s.id)).size).toBe(2);
    for (const s of out) expect(s.confidence).toBeGreaterThanOrEqual(0);
    expect(out[0].confidence).toBeGreaterThan(out[1].confidence);
  });
});
