"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

// The small mark on a field the student set themself. Always visible (hover doesn't exist on a
// phone); the words are in the tooltip and for screen readers.
export function YouMark({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="op-you" role="img" aria-label="set by you" title="set by you">
      •
    </span>
  );
}

interface TextProps {
  value: string | null;
  label: string; // "Group for Ben Kim": the input's name
  editLabel: string; // "Edit group for Ben Kim": the button's name
  placeholder?: string;
  required?: string; // the message when it's left blank
  className?: string;
  children?: ReactNode; // what to show when not editing (defaults to the value)
  onSave: (value: string) => Promise<string | null>; // resolves to an error message, or null
}

// Click to edit in place. Saves on blur or Enter, Esc cancels. Nothing is saved if nothing changed.
export function EditableText({ value, label, editLabel, placeholder, required, className, children, onSave }: TextProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  function start() {
    setDraft(value ?? "");
    setError(null);
    cancelled.current = false;
    setEditing(true);
  }

  async function finish() {
    if (cancelled.current) return;
    const next = draft.replace(/\s+/g, " ").trim();
    if (required && !next) {
      setError(required);
      return;
    }
    setEditing(false);
    if (next === (value ?? "")) return;
    const problem = await onSave(next);
    setError(problem);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      input.current?.blur();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      cancelled.current = true;
      setError(null);
      setEditing(false);
    }
  }

  return (
    <span className={`op-editable ${className ?? ""}`}>
      {editing ? (
        <input
          ref={input}
          className="op-input op-cell-input"
          aria-label={label}
          aria-invalid={error ? true : undefined}
          value={draft}
          placeholder={placeholder}
          maxLength={100}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          onBlur={finish}
          onKeyDown={onKey}
        />
      ) : (
        <button type="button" className="op-cell-btn" aria-label={editLabel} onClick={start}>
          {children ?? (value || <span className="op-placeholder">{placeholder ?? "Add"}</span>)}
        </button>
      )}
      {error ? (
        <span className="op-cell-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

interface SelectProps {
  value: string;
  label: string;
  options: { value: string; label: string }[];
  className?: string;
  autoFocus?: boolean;
  onSave: (value: string) => Promise<string | null>;
}

// A select that saves as soon as a different option is picked.
export function EditableSelect({ value, label, options, className, autoFocus, onSave }: SelectProps) {
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="op-editable">
      <select
        className={`op-cell-select ${className ?? ""}`}
        aria-label={label}
        autoFocus={autoFocus}
        value={value}
        onChange={async (e) => {
          if (e.target.value === value) return;
          setError(await onSave(e.target.value));
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? (
        <span className="op-cell-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
