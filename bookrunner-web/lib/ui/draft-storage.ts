// The unsaved note in the capture box, kept in this browser so a reload doesn't lose it.
// Storage can be missing or throw (private windows, blocked site data), so every call is guarded
// and the box works without it.

export interface CaptureDraft {
  text: string;
  source: "typed" | "voice";
  kept: boolean; // true once the AI step failed and the note was kept as a draft
}

export const draftKeyFor = (userId: string) => `bookrunner.captureDraft.v1:${userId}`;

export function loadDraft(key: string): CaptureDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value.text !== "string" || !value.text.trim()) return null;
    return {
      text: value.text,
      source: value.source === "voice" ? "voice" : "typed",
      kept: value.kept === true,
    };
  } catch {
    return null;
  }
}

export function saveDraft(key: string, draft: CaptureDraft): void {
  try {
    if (!draft.text.trim()) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Full or blocked storage: the note is still in the box.
  }
}

export function clearDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to do.
  }
}
