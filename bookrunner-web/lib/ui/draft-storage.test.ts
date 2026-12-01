import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDraft, loadDraft, saveDraft } from "./draft-storage";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("draft storage", () => {
  it("[ai] round-trips a draft under its own key", () => {
    saveDraft("k1", { text: "coffee w/ Ben", source: "voice", kept: true });
    expect(loadDraft("k1")).toEqual({ text: "coffee w/ Ben", source: "voice", kept: true });
    expect(loadDraft("k2")).toBeNull();
    clearDraft("k1");
    expect(loadDraft("k1")).toBeNull();
  });

  it("[ai] an empty box removes the saved draft", () => {
    saveDraft("k1", { text: "x", source: "typed", kept: false });
    saveDraft("k1", { text: "  ", source: "typed", kept: false });
    expect(window.localStorage.getItem("k1")).toBeNull();
  });

  it("[ai] ignores junk or tampered values", () => {
    window.localStorage.setItem("k1", "{not json");
    expect(loadDraft("k1")).toBeNull();
    window.localStorage.setItem("k1", JSON.stringify({ text: 42 }));
    expect(loadDraft("k1")).toBeNull();
    window.localStorage.setItem("k1", JSON.stringify({ text: "hi", source: "evil", kept: "yes" }));
    expect(loadDraft("k1")).toEqual({ text: "hi", source: "typed", kept: false });
  });

  it("[ai] never throws when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("QuotaExceeded"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("SecurityError"); });
    expect(loadDraft("k1")).toBeNull();
    expect(() => saveDraft("k1", { text: "x", source: "typed", kept: false })).not.toThrow();
    expect(() => clearDraft("k1")).not.toThrow();
  });
});
