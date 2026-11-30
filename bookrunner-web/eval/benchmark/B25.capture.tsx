import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/extract/route";
import CapturePage from "@/app/capture/page";
import type { ClaudeResponse } from "@/lib/llm/client";
import { StoreProvider, useStore } from "@/lib/store";

const { createMessage } = vi.hoisted(() => ({ createMessage: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: createMessage };
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/capture",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function modelReply(text: string): ClaudeResponse {
  return { content: [{ type: "text", text }], stop_reason: "end_turn" };
}

it("B25 retries malformed JSON once, reports the schema failure, and saves nothing", async () => {
  const note = "Coffee chat with Casey Alder, an Analyst in TMT at Morgan Stanley in San Francisco.";
  vi.stubEnv("LLM_FAKE", "0");
  vi.stubEnv("ANTHROPIC_API_KEY", "b25-test-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  createMessage
    .mockResolvedValueOnce(modelReply('{"contact":'))
    .mockResolvedValueOnce(modelReply('{"contact":false,"referrals":"not an array"}'))
    .mockRejectedValue(new Error("B25 received an unexpected third model call"));

  let responseBody: unknown;
  const fetchCapture = vi.fn(async (url: string, init: RequestInit) => {
    const response = await POST(new Request(new URL(url, "http://localhost"), init));
    responseBody = await response.clone().json();
    return response;
  });
  vi.stubGlobal("fetch", fetchCapture);

  let readState!: () => ReturnType<typeof useStore>["state"];
  function ObserveStore() {
    const { state } = useStore();
    readState = () => state;
    return null;
  }

  render(<StoreProvider><CapturePage /><ObserveStore /></StoreProvider>);
  const before = structuredClone(readState());
  expect(before.contacts.length).toBeGreaterThan(0);
  expect(before.tasks.length).toBeGreaterThan(0);
  expect(before.contacts.some(({ referredBy }) => !!referredBy)).toBe(true);

  const editor = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "What happened?" });
  fireEvent.change(editor, { target: { value: note } });
  fireEvent.click(screen.getByRole("button", { name: "Sort it out" }));
  const alert = await screen.findByRole("alert");

  expect(fetchCapture).toHaveBeenCalledTimes(1);
  expect(fetchCapture.mock.calls[0][0]).toBe("/api/extract");
  expect(createMessage.mock.calls[0]?.[0].messages[0].content).toContain(note);
  expect(alert.textContent?.trim()).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(editor.value).toBe(note);
  expect(screen.queryAllByRole<HTMLButtonElement>("button", { name: /^Save \d/ })
    .every(({ disabled }) => disabled)).toBe(true);
  // Introductions are represented by referredBy on contacts. Compare whole records, including notes and drafts.
  expect(readState()).toEqual(before);

  expect.soft(createMessage).toHaveBeenCalledTimes(2);
  expect.soft(responseBody).toMatchObject({
    kind: "failed",
    attempts: 2,
    errors: expect.arrayContaining([expect.objectContaining({ code: "schema" })]),
  });
});
