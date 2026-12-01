import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { FakeLlmClient, LlmError } from "../llm/client";
import { askJson } from "./ask";

const shape = z.strictObject({ a: z.number(), b: z.string() });
const run = (llm: { completeJson: (s: string, u: string, j: object) => Promise<unknown> }, timeoutMs = 1000) =>
  askJson({ llm, system: "sys", user: (note) => `USER${note ? `\n${note}` : ""}`, jsonSchema: {}, shape, timeoutMs });

afterEach(() => vi.useRealTimers());

describe("askJson: one model call with the AI step's rules", () => {
  it("returns the answer when it has the right shape", async () => {
    expect(await run(new FakeLlmClient([{ a: 1, b: "x" }]))).toEqual({ ok: true, value: { a: 1, b: "x" } });
  });

  it("after broken JSON, the retry says so", async () => {
    const llm = new FakeLlmClient([new LlmError("Claude returned invalid JSON"), { a: 1, b: "x" }]);
    expect(await run(llm)).toEqual({ ok: true, value: { a: 1, b: "x" } });
    expect(llm.calls[1].user).toBe("USER\nYour previous answer was not valid JSON. Answer again with valid JSON only.");
  });

  it("after the wrong shape, the retry names each problem by its path", async () => {
    const llm = new FakeLlmClient([{ a: "one" }, { a: 1, b: "x" }]);
    await run(llm);
    expect(llm.calls[1].user).toContain("Your previous answer did not match the required shape (");
    expect(llm.calls[1].user).toContain("a: ");
    expect(llm.calls[1].user).toContain("b: ");
    expect(llm.calls[1].user).toContain("Answer again using only the fields in the schema.");
  });

  it("a problem with the whole answer is named '(top)', and at most 5 are listed", async () => {
    const llm = new FakeLlmClient(["just a string", { a: 1, b: "x" }]);
    await run(llm);
    expect(llm.calls[1].user).toContain("(top): ");
    const many = z.strictObject(Object.fromEntries("cdefghij".split("").map((k) => [k, z.number()])));
    const llm2 = new FakeLlmClient([{}, {}]);
    await askJson({ llm: llm2, system: "s", user: (n) => n ?? "", jsonSchema: {}, shape: many, timeoutMs: 1000 });
    const listed = llm2.calls[1].user.match(/[c-j]: /g) ?? [];
    expect(listed).toHaveLength(5);
  });

  it("two bad answers in a row is 'broken'", async () => {
    expect(await run(new FakeLlmClient([{ a: "x" }, { b: 2 }]))).toEqual({ ok: false, reason: "broken" });
  });

  it("an error meant for the student is passed on, with no retry", async () => {
    const err = Object.assign(new Error("no recording"), { userMessage: "No recording for this note." });
    const llm = { calls: 0, completeJson: async () => { llm.calls++; throw err; } };
    expect(await run(llm)).toEqual({ ok: false, reason: "user", message: "No recording for this note." });
    expect(llm.calls).toBe(1);
  });

  it("an error with a non-text userMessage, or any other unexpected error, is thrown", async () => {
    const odd = Object.assign(new Error("odd"), { userMessage: 42 });
    await expect(run({ completeJson: async () => { throw odd; } })).rejects.toThrow("odd");
    await expect(run({ completeJson: async () => { throw new TypeError("bug"); } })).rejects.toThrow("bug");
  });

  it("a timeout is reported once, with no retry, and leaves no timer running", async () => {
    vi.useFakeTimers();
    const llm = { calls: 0, completeJson: () => { llm.calls++; return new Promise<unknown>(() => {}); } };
    const pending = run(llm, 50);
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toEqual({ ok: false, reason: "timeout" });
    expect(llm.calls).toBe(1);

    await run(new FakeLlmClient([{ a: 1, b: "x" }]), 50);
    expect(vi.getTimerCount()).toBe(0); // the time limit is cleared once the model answers
  });
});
