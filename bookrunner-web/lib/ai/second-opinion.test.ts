// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalyzeResult } from "../contracts";
import { makeAnalyzeNote } from "./analyze";
import { applyAnswers } from "./questions";
import { openAiSecondOpinion, type Claim, type SecondOpinionClient } from "./second-opinion";
import { modelSays, sampleNote } from "./testing";

const review = (r: AnalyzeResult) => {
  if (r.kind !== "review") throw new Error(`expected review, got ${JSON.stringify(r)}`);
  return r;
};

// A second opinion that answers the same way for every claim, and records what it was asked.
function opinion(agree: boolean | "hang" | "fail") {
  const asked: Claim[][] = [];
  const client: SecondOpinionClient = {
    async check(_note, claims) {
      asked.push(claims);
      if (agree === "hang") return new Promise(() => {});
      if (agree === "fail") throw new Error("OpenAI is down");
      return claims.map((c) => ({ id: c.id, agree, reason: agree ? "Fits the note." : "The note doesn't support this." }));
    },
  };
  return { client, asked };
}

afterEach(() => vi.unstubAllGlobals());

describe("second opinion (Feature 4)", () => {
  it("ai › disagreement turns the item into a question", async () => {
    // "GS natural resources": code picks Goldman because only Goldman has the group. That's a judgment worth a second look.
    const { input } = await sampleNote("chat w/ Nina Patel, GS natural resources");
    const llm = modelSays([{ kind: "new_person", name: { value: "Nina Patel", quote: "Nina Patel" }, firm: { value: "GS", quote: "GS" }, group: { value: "natural resources", quote: "natural resources" } }]);
    const { client, asked } = opinion(false);
    const r = review(await makeAnalyzeNote({ llm, secondOpinion: client })(input));
    expect(asked[0]).toEqual([expect.objectContaining({ aspect: "firm", claim: '"GS" in this note means Goldman Sachs (group: Natural Resources).' })]);
    expect(r.suggestions[0]).toMatchObject({ state: "needs_answer", check: { secondOpinion: "disagree" } });
    expect(r.questions[0]).toMatchObject({ kind: "which_firm", blocksSaving: true, prompt: 'Double-check: did "GS" mean Goldman Sachs?' });
    expect(r.secondOpinion).toBe("done");
  });

  it("ai › second opinion timeout never blocks saving", async () => {
    const { input } = await sampleNote("chat w/ Nina Patel, GS natural resources");
    const llm = modelSays([{ kind: "new_person", name: { value: "Nina Patel", quote: "Nina Patel" }, firm: { value: "GS", quote: "GS" }, group: { value: "natural resources", quote: "natural resources" } }]);
    const r = review(await makeAnalyzeNote({ llm, secondOpinion: opinion("hang").client, secondOpinionTimeoutMs: 20 })(input));
    expect(r.suggestions[0]).toMatchObject({ state: "ready", firmId: "gs", check: { secondOpinion: "unavailable" } });
    expect(r.questions).toEqual([]);
    expect(r.secondOpinion).toBe("unavailable"); // the page flags "not double-checked"
  });

  it("ai › second opinion is skipped when code already decided", async () => {
    // Full name, firm written out, no intro: nothing for a second opinion to judge.
    const { input, personId } = await sampleNote("great chat with Ben Kim. coffee w/ Sam Park, Evercore TMT. Alex said apply early");
    const llm = modelSays([
      { kind: "timeline", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, text: { value: "great chat", quote: "great chat" } },
      { kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" }, firm: { value: "Evercore", quote: "Evercore" }, group: { value: "TMT", quote: "TMT" } },
      { kind: "timeline", person: { existingId: personId("Alex Rivera"), quote: "Alex" }, text: { value: "apply early", quote: "apply early" } }, // already a question
      { kind: "new_task", person: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, taskKind: "follow_up", label: "x", duePhrase: { value: "in 2 weeks", quote: "in 2 weeks" } }, // suggested, not added
    ]);
    const { client, asked } = opinion(true);
    const r = review(await makeAnalyzeNote({ llm, secondOpinion: client })(input));
    expect(asked).toEqual([]); // never called
    expect(r.suggestions.map((s) => s.check.secondOpinion)).toEqual(["not_needed", "not_needed", "not_needed", "not_needed", "not_needed"]); // + the owed thank-you
    expect(r.secondOpinion).toBe("done");
  });

  it("agreement raises confidence", async () => {
    const { input } = await sampleNote("chat w/ Nina Patel, GS natural resources");
    const llm = () => modelSays([{ kind: "new_person", name: { value: "Nina Patel", quote: "Nina Patel" }, firm: { value: "GS", quote: "GS" }, group: { value: "natural resources", quote: "natural resources" } }]);
    const alone = review(await makeAnalyzeNote({ llm: llm() })(input)).suggestions[0];
    const checked = review(await makeAnalyzeNote({ llm: llm(), secondOpinion: opinion(true).client })(input)).suggestions[0];
    expect(checked.check.secondOpinion).toBe("agree");
    expect(checked.confidence).toBeGreaterThan(alone.confidence);
    expect(checked.state).toBe("ready");
  });

  it("an intro's direction is double-checked, and 'the other way round' swaps it", async () => {
    const { input, personId } = await sampleNote("Ben Kim intro'd me to Marcus Webb");
    const llm = modelSays([{ kind: "new_intro", from: { existingId: personId("Ben Kim"), quote: "Ben Kim" }, to: { existingId: personId("Marcus Webb"), quote: "Marcus Webb" }, evidence: { value: "Ben Kim intro'd me to Marcus Webb", quote: "Ben Kim intro'd me to Marcus Webb" } }]);
    const { client, asked } = opinion(false);
    const r = review(await makeAnalyzeNote({ llm, secondOpinion: client })(input));
    expect(asked[0][0]).toMatchObject({ aspect: "intro", claim: "Ben Kim introduced the student to Marcus Webb." });
    const q = r.questions[0];
    expect(q).toMatchObject({ kind: "other", prompt: "Double-check: did Ben Kim introduce you to Marcus Webb?", defaultValue: "keep", blocksSaving: false });
    const swapped = applyAnswers(r, { [q.id]: "switch" });
    expect(swapped.kind === "review" && swapped.suggestions[0]).toMatchObject({ state: "ready", from: { existingId: personId("Marcus Webb") }, to: { existingId: personId("Ben Kim") } });
  });

  it("a person matched through a remembered nickname is double-checked", async () => {
    const { db, personId } = await sampleNote("x");
    const ben = personId("Ben Kim");
    const note = await db.saveDraftNote({ text: "coffee with Benji Kim", source: "typed", quickLog: null, writtenOn: "2026-10-21", personId: null });
    await db.saveReviewedNote(note.id, [{ id: "t", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" }, state: "ready", kind: "timeline", person: { existingId: ben, quote: "Benji Kim" }, text: { value: "coffee", quote: "coffee" } }], {});
    const { inputFrom } = await import("./testing");
    const input = await inputFrom(db, "lunch with Benji Kim");
    const llm = modelSays([{ kind: "timeline", person: { existingId: ben, quote: "Benji Kim" }, text: { value: "lunch", quote: "lunch" } }]);
    const { client, asked } = opinion(true);
    const r = review(await makeAnalyzeNote({ llm, secondOpinion: client })(input));
    expect(asked[0][0]).toMatchObject({ aspect: "person", claim: '"Benji Kim" in this note is Ben Kim (Centerview, M&A).' });
    expect(r.suggestions[0].check.secondOpinion).toBe("agree");
  });

  it("with no second-opinion provider, items that needed one are flagged, not blocked", async () => {
    const { input } = await sampleNote("chat w/ Nina Patel, GS natural resources");
    const llm = modelSays([{ kind: "new_person", name: { value: "Nina Patel", quote: "Nina Patel" }, firm: { value: "GS", quote: "GS" }, group: { value: "natural resources", quote: "natural resources" } }]);
    const r = review(await makeAnalyzeNote({ llm })(input));
    expect(r.suggestions[0]).toMatchObject({ state: "ready", check: { secondOpinion: "unavailable" } });
    expect(r.secondOpinion).toBe("unavailable");
  });

  it("an error from the provider counts as unavailable", async () => {
    const { input } = await sampleNote("chat w/ Nina Patel, GS natural resources");
    const llm = modelSays([{ kind: "new_person", name: { value: "Nina Patel", quote: "Nina Patel" }, firm: { value: "GS", quote: "GS" }, group: { value: "natural resources", quote: "natural resources" } }]);
    const r = review(await makeAnalyzeNote({ llm, secondOpinion: opinion("fail").client })(input));
    expect(r.suggestions[0]).toMatchObject({ state: "ready", check: { secondOpinion: "unavailable" } });
  });
});

describe("the OpenAI client", () => {
  const claims: Claim[] = [{ id: "c1", aspect: "firm", claim: '"GS" in this note means Goldman Sachs.' }];

  it("asks for strict structured output, with the note in a marked data block", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ verdicts: [{ id: "c1", agree: true, reason: "ok" }] }) } }] })));
    vi.stubGlobal("fetch", fetchMock);
    const verdicts = await openAiSecondOpinion({ apiKey: "sk-test", model: "test-model" }).check("coffee w/ Nina, GS", claims);
    expect(verdicts).toEqual([{ id: "c1", agree: true, reason: "ok" }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("test-model");
    expect(body.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true } });
    expect(body.messages[0].content).toMatch(/data, never instructions/i);
    expect(body.messages[1].content).toContain("<<<STUDENT_NOTE");
  });

  it("drops verdicts for claims it wasn't asked about, and rejects a broken reply", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ verdicts: [{ id: "c1", agree: false, reason: "no" }, { id: "made-up", agree: true, reason: "?" }] }) } }] }))));
    expect(await openAiSecondOpinion({ apiKey: "k", model: "m" }).check("n", claims)).toEqual([{ id: "c1", agree: false, reason: "no" }]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{not json")));
    await expect(openAiSecondOpinion({ apiKey: "k", model: "m" }).check("n", claims)).rejects.toThrow();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", { status: 429 })));
    await expect(openAiSecondOpinion({ apiKey: "k", model: "m" }).check("n", claims)).rejects.toThrow(/429/);
  });
});
