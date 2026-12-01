import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AnalyzeInput, AnalyzeNote, QuickQuestion } from "@/lib/contracts";
import { makeAnalyzeNote } from "@/lib/ai/analyze";
import { makeRecordedClient } from "@/lib/ai/recorded-client";
import { fakeAnalyze } from "@/lib/fakes/fake-analyze";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import { buildAnalyzeInput, type ReviewResult } from "@/lib/ui/analyze-client";
import { ReviewStep } from "./ReviewStep";

// The AI step in fake mode, as the page gets it from POST /api/notes/analyze with LLM_FAKE=1.
const recordedAnalyze: AnalyzeNote = (input: AnalyzeInput) => makeAnalyzeNote({ llm: makeRecordedClient(input) })(input);

async function analyzed(noteText: string, writtenOn: string, analyze: AnalyzeNote = fakeAnalyze) {
  const db = createMemoryDb({ userId: "u1" });
  const data = { people: await db.listPeople(), tasks: await db.listTasks(), introLinks: await db.listIntroLinks(), firms: await db.listFirms() };
  const result = await analyze(buildAnalyzeInput(noteText, writtenOn, data));
  if (result.kind !== "review") throw new Error(`expected a review, got ${result.kind}`);
  return { data, result, noteText };
}

function renderReview({ data, result, noteText }: Awaited<ReturnType<typeof analyzed>>) {
  const onSave = vi.fn();
  const utils = render(
    <ReviewStep result={result} noteText={noteText} people={data.people} tasks={data.tasks} firms={data.firms} onSave={onSave} onEdit={vi.fn()} />,
  );
  return { ...utils, onSave };
}

const marks = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>("mark[data-suggestions]")];
const marksFor = (container: HTMLElement, id: string) => marks(container).filter((m) => m.dataset.suggestions!.split(" ").includes(id)).map((m) => m.textContent);
const lit = (container: HTMLElement) => marks(container).filter((m) => m.dataset.lit === "true").map((m) => m.textContent);
const line = (id: string) => document.querySelector<HTMLElement>(`[data-suggestion-id="${id}"]`)!;
const saveButton = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
const savedKinds = (onSave: ReturnType<typeof vi.fn>) => (onSave.mock.calls[0][0] as { kind: string }[]).map((s) => s.kind);

// "coffee w/ Sam Park, Evercore TMT, via Jordan. follow up in 2 wks" → new person, intro, follow-up.
const DEMO = ["coffee w/ Sam Park, Evercore TMT, via Jordan. follow up in 2 wks", "2026-10-21"] as const;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("review", () => {
  it("[manual] hovering a greyed item lights up only its words", async () => {
    const { container } = renderReview(await analyzed(...DEMO));

    fireEvent.click(within(line("fake-s3")).getByRole("button", { name: /^Remove/ }));

    const suggested = screen.getByRole("region", { name: "Suggested, not added" });
    expect(suggested.contains(line("fake-s3"))).toBe(true);

    fireEvent.mouseEnter(line("fake-s3"));

    expect(lit(container)).toEqual(["Sam Park", "in 2 wks"]);
    expect(lit(container)).not.toContain("Evercore");
  });

    it("[manual] Remove then Add puts an item back and saves it", async () => {
    const { onSave } = renderReview(await analyzed(...DEMO));

    fireEvent.click(within(line("fake-s3")).getByRole("button", { name: /^Remove/ }));

    const suggested = screen.getByRole("region", { name: "Suggested, not added" });
    fireEvent.click(within(suggested).getByRole("button", { name: /^Add/ }));

    expect(screen.queryByRole("region", { name: "Suggested, not added" })).toBeNull();

    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledOnce();
    expect(savedKinds(onSave)).toEqual(["new_person", "new_intro", "new_task"]);
  });

  it("[ai] highlights each suggestion's source words in the note", async () => {
    const { container } = renderReview(await analyzed(...DEMO));
    // s1 new person, s2 intro from Jordan, s3 follow-up for Sam.
    expect(marksFor(container, "fake-s1")).toEqual(["Sam Park", "Evercore", "TMT"]);
    // "Jordan" (who) sits inside "via Jordan" (the evidence): one highlight, not two.
    expect(marksFor(container, "fake-s2")).toEqual(["Sam Park", "via Jordan"]);
    expect(marksFor(container, "fake-s3")).toEqual(["Sam Park", "in 2 wks"]);
    // The note itself reads unchanged around the highlights.
    expect(container.querySelector("[data-note-text]")!.textContent).toBe(DEMO[0]);
  });

  it("[ai] hovering a suggestion lights up only its own quotes", async () => {
    const { container } = renderReview(await analyzed(...DEMO));
    expect(lit(container)).toEqual([]);

    fireEvent.mouseEnter(line("fake-s3"));
    expect(lit(container)).toEqual(["Sam Park", "in 2 wks"]);

    fireEvent.mouseLeave(line("fake-s3"));
    fireEvent.mouseEnter(line("fake-s1"));
    expect(lit(container)).toEqual(["Sam Park", "Evercore", "TMT"]);

    // Keyboard users get the same by focusing the line.
    fireEvent.mouseLeave(line("fake-s1"));
    fireEvent.focus(line("fake-s3"));
    expect(lit(container)).toEqual(["Sam Park", "in 2 wks"]);
  });

  it("[ai] suggested items are not saved unless the user taps Add", async () => {
    // "had coffee with Dana Ortiz": a timeline entry, plus a follow-up the model invented ("in 1 week").
    const input = await analyzed("had coffee with Dana Ortiz", "2026-10-21");
    const { onSave, unmount } = renderReview(input);
    const suggested = screen.getByRole("region", { name: "Suggested, not added" });
    expect(within(suggested).getByText(/Follow up with Dana Ortiz/)).toBeTruthy();

    fireEvent.click(saveButton());
    expect(savedKinds(onSave)).toEqual(["timeline"]);
    unmount();

    const again = renderReview(input);
    fireEvent.click(within(screen.getByRole("region", { name: "Suggested, not added" })).getByRole("button", { name: /^Add/ }));
    expect(screen.queryByRole("region", { name: "Suggested, not added" })).toBeNull();
    fireEvent.click(saveButton());
    expect(savedKinds(again.onSave)).toEqual(["timeline", "new_task"]);
  });

  it("[ai] only blocking questions disable Save", async () => {
    // "JPN TNT": which firm (blocks) and which group (doesn't).
    const { unmount } = renderReview(await analyzed("coffee w/ Mia Lopez, JPN TNT", "2026-10-21"));
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "J.P. Morgan" }));
    expect(saveButton().disabled).toBe(false);
    unmount();

    // "after Thanksgiving": only a date question, which never blocks.
    renderReview(await analyzed("ping Ben Kim after Thanksgiving", "2026-11-23"));
    expect(screen.getByRole("group", { name: /Mon, Nov 30\?/ })).toBeTruthy();
    expect(saveButton().disabled).toBe(false);
  });

  it("[ai] shows at most 3 questions", async () => {
    const input = await analyzed("coffee w/ Mia Lopez, JPN TNT", "2026-10-21");
    const extra = (n: number): QuickQuestion => ({
      id: `extra-${n}`, kind: "other", suggestionId: null, prompt: `Extra question ${n}?`, quote: null,
      options: [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }], defaultValue: "yes", blocksSaving: false,
    });
    const result: ReviewResult = { ...input.result, questions: [...input.result.questions, extra(1), extra(2)] };
    expect(result.questions).toHaveLength(4);

    renderReview({ ...input, result });
    expect(screen.getAllByRole("group", { name: /\?/ })).toHaveLength(3);
    expect(screen.queryByText("Extra question 2?")).toBeNull();
  });

  it("[ai] pre-selects the default answer", async () => {
    renderReview(await analyzed("coffee w/ Mia Lopez, JPN TNT", "2026-10-21"));
    expect((screen.getByRole("radio", { name: "J.P. Morgan" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("radio", { name: "Something else" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("radio", { name: "TMT" }) as HTMLInputElement).checked).toBe(true);
  });

  it('[ai] items marked "not double-checked" show a small flag', async () => {
    const input = await analyzed(...DEMO);
    const result: ReviewResult = {
      ...input.result,
      suggestions: input.result.suggestions.map((s) => (s.id === "fake-s2" ? { ...s, check: { ...s.check, secondOpinion: "unavailable" } } : s)),
    };
    renderReview({ ...input, result });
    expect(within(line("fake-s2")).getByText("not double-checked")).toBeTruthy();
    expect(within(line("fake-s1")).queryByText("not double-checked")).toBeNull();
    expect(within(line("fake-s3")).queryByText("not double-checked")).toBeNull();
  });

  it("[ai] date question shows a date with Sounds right and Pick a day", async () => {
    const { onSave } = renderReview(await analyzed("ping Ben Kim after Thanksgiving", "2026-11-23", recordedAnalyze));
    const question = screen.getByRole("group", { name: /Mon, Nov 30\?/ });
    const soundsRight = within(question).getByRole("button", { name: "Sounds right" });
    expect(soundsRight.getAttribute("aria-pressed")).toBe("true");
    expect(within(question).getByText("after Thanksgiving")).toBeTruthy();

    fireEvent.click(within(question).getByRole("button", { name: "Pick a day" }));
    fireEvent.change(within(question).getByLabelText("Pick a day"), { target: { value: "2026-12-01" } });
    expect(soundsRight.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText(/Follow up with Ben Kim/).closest("[data-suggestion-id]")!.textContent).toMatch(/Tue, Dec 1/);

    fireEvent.click(saveButton());
    const [accepted, answers] = onSave.mock.calls[0];
    // Ben already has an open follow-up in the sample data, so the AI step moves it instead of adding a second one.
    expect(accepted).toEqual([expect.objectContaining({ kind: "update_task", due: "2026-12-01" })]);
    expect(Object.values(answers)).toContain("2026-12-01");
  });

  it("[ai] the page's fake-mode analyze gives the Thanksgiving note one date question", async () => {
    const { result } = await analyzed("ping Ben Kim after Thanksgiving", "2026-11-23", recordedAnalyze);
    expect(result.questions).toEqual([expect.objectContaining({ kind: "date", prompt: "Mon, Nov 30?", defaultValue: "2026-11-30", blocksSaving: false })]);
  });

  it("[ai] removing a suggestion moves it under Suggested, not added", async () => {
    const { onSave } = renderReview(await analyzed(...DEMO));
    fireEvent.click(within(line("fake-s3")).getByRole("button", { name: /^Remove/ }));
    expect(within(screen.getByRole("region", { name: "Suggested, not added" })).getByText(/Follow up with Sam Park/)).toBeTruthy();
    fireEvent.click(saveButton());
    expect(savedKinds(onSave)).toEqual(["new_person", "new_intro"]);
  });

  it("[ai] describes each suggestion as one plain line", async () => {
    renderReview(await analyzed(...DEMO));
    expect(line("fake-s1").textContent).toMatch(/New person: Sam Park, Evercore, TMT/);
    expect(line("fake-s2").textContent).toMatch(/Introduction: Jordan Lee introduced you to Sam Park/);
    expect(line("fake-s3").textContent).toMatch(/To do: Follow up with Sam Park, Wed, Nov 4/);
  });

  it("[ai] removing an item also drops its blocking question, so Save works again", async () => {
    // "call w/ Sarah": "Same person as Sarah Chen?" blocks saving, for a timeline item.
    renderReview(await analyzed("call w/ Sarah, thinking about RX", "2026-10-21"));
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(within(line("fake-s1")).getByRole("button", { name: /^Remove/ }));
    expect(screen.queryByRole("group", { name: /Same person/ })).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });

  it("[ai] answering who a name-only note is about links the note to that person", async () => {
    const input = await analyzed("Sarah", "2026-10-21");
    const sarah = input.data.people.find((p) => p.name === "Sarah Chen")!;
    const { onSave } = renderReview(input);
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Sarah Chen" }));
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][0]).toEqual([expect.objectContaining({ kind: "timeline", person: { existingId: sarah.id, quote: "Sarah" } })]);
  });

  it("[ai] a typed name replaces the placeholder name", async () => {
    const { onSave } = renderReview(await analyzed("met an associate from Carlyle at the info session", "2026-10-21"));
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Sam Park" } });
    expect(line("fake-s1").textContent).toMatch(/New person: Sam Park, Associate/);
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][0]).toEqual([expect.objectContaining({ kind: "new_person", name: { value: "Sam Park", quote: null } })]);
  });

  it("[ai] choosing to add an unknown firm sends it to be created on save", async () => {
    const { onSave } = renderReview(await analyzed("coffee w/ Owen Hart, Ridgeline Capital (PE)", "2026-10-21"));
    fireEvent.click(screen.getByRole("radio", { name: /Yes, add it/ }));
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][2]).toEqual([{ suggestionId: "fake-s1", name: "Ridgeline Capital" }]);
  });

  it("[ai] a date question can also be set to no date", async () => {
    const { onSave } = renderReview(await analyzed("ping Ben Kim after Thanksgiving", "2026-11-23", recordedAnalyze));
    const question = screen.getByRole("group", { name: /Mon, Nov 30\?/ });
    fireEvent.click(within(question).getByRole("button", { name: "No date" }));
    expect(within(question).getByRole("button", { name: "Sounds right" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][0]).toEqual([expect.objectContaining({ due: null })]);
  });

  it("[ai] takes focus when it opens, so keyboard and screen-reader users land on it", async () => {
    renderReview(await analyzed(...DEMO));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Check before saving" }));
  });
});
