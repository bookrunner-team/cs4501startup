import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useHoldToTalk } from "./speech";

// A speech engine whose stop() doesn't end the session right away, like Chrome finalizing.
class SlowRecognition {
  static all: SlowRecognition[] = [];
  continuous = false;
  interimResults = false;
  lang = "";
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn(() => SlowRecognition.all.push(this));
  stop = vi.fn();
  abort = vi.fn();
  results(...parts: [string, boolean][]) {
    this.onresult?.({ results: parts.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })) });
  }
}

function setup() {
  (window as unknown as Record<string, unknown>).SpeechRecognition = SlowRecognition;
  SlowRecognition.all = [];
  const onText = vi.fn();
  const onProblem = vi.fn();
  const hook = renderHook(() => useHoldToTalk({ onText, onProblem }));
  return { hook, onText, onProblem };
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
});

describe("speech", () => {
  it("[ai] keeps the last unfinished words when the session ends early", () => {
    const { hook, onText } = setup();
    act(() => hook.result.current.start());
    const r = SlowRecognition.all[0];
    act(() => {
      r.results(["I met Ben Kim", true], [" at Centerview", false]);
      r.onerror?.({ error: "network" });
      r.onend?.();
    });
    expect(onText).toHaveBeenCalledWith("I met Ben Kim at Centerview");
  });

  it("[ai] a quick second press starts a new recording, and both are kept", () => {
    const { hook, onText } = setup();
    act(() => hook.result.current.start());
    const first = SlowRecognition.all[0];
    act(() => first.results(["coffee with Ben", true]));
    act(() => hook.result.current.stop());
    expect(hook.result.current.listening).toBe(false);

    // Pressed again before the first session has finished.
    act(() => hook.result.current.start());
    expect(SlowRecognition.all).toHaveLength(2);
    expect(hook.result.current.listening).toBe(true);
    const second = SlowRecognition.all[1];

    // The first session ends late; it must not switch off the second one.
    act(() => first.onend?.());
    expect(onText).toHaveBeenCalledWith("coffee with Ben");
    expect(hook.result.current.listening).toBe(true);

    act(() => second.results(["at Centerview", true]));
    act(() => hook.result.current.stop());
    act(() => second.onend?.());
    expect(onText).toHaveBeenLastCalledWith("at Centerview");
  });

  it("[ai] stops listening if the page closes mid-recording", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    hook.unmount();
    expect(SlowRecognition.all[0].abort).toHaveBeenCalled();
  });
});
