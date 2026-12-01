"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

interface Props {
  title: string;
  subtitle?: string | null;
  onClose: () => void;
  children: ReactNode;
  // On a phone the panel is full screen, with Back instead of X.
  phone?: boolean;
}

// The side panel: slides in from the right, closes on Esc or X. Focus moves into it on open
// and goes back to whatever opened it on close.
export function PersonPanel({ title, subtitle, onClose, children, phone = false }: Props) {
  const headingId = useId();
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  return (
    <>
      <div className="op-panel-backdrop" onClick={onClose} aria-hidden="true" />
      <aside ref={panel} className={`op-panel${phone ? " is-phone" : ""}`} role="dialog" aria-labelledby={headingId} tabIndex={-1}>
        <div className="op-panel-head">
          {phone ? (
            <button type="button" className="op-back-btn" aria-label="Back" onClick={onClose}>
              <span aria-hidden="true">‹</span> Back
            </button>
          ) : null}
          <div className="op-panel-titles">
            <h2 id={headingId} className="op-panel-title">{title}</h2>
            {subtitle ? <p className="op-panel-sub op-muted op-small">{subtitle}</p> : null}
          </div>
          {phone ? null : (
            <button type="button" className="op-icon-btn" aria-label="Close" onClick={onClose}>
              ×
            </button>
          )}
        </div>
        <div className="op-panel-body">{children}</div>
      </aside>
    </>
  );
}
