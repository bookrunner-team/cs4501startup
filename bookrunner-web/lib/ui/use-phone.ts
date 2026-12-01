import { useSyncExternalStore } from "react";

// Below 768 px the page is one column and the panel goes full screen. The CSS does the stacking;
// this hook is for what CSS can't do (the panel's Back button). Wide on the server and in any
// browser without matchMedia.
export const PHONE_QUERY = "(max-width: 767px)";

function media(): MediaQueryList | null {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(PHONE_QUERY) : null;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  const m = media();
  if (!m) return () => {};
  if (m.addEventListener) {
    m.addEventListener("change", onChange);
    return () => m.removeEventListener("change", onChange);
  }
  m.addListener?.(onChange);
  return () => m.removeListener?.(onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => media()?.matches ?? false, () => false);
}
