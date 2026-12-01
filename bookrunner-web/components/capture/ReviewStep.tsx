"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Firm, Id, Person, QuickQuestion, Suggestion, Task } from "@/lib/contracts";
import { formatDay, isISODate } from "@/lib/clock";
import type { ReviewResult } from "@/lib/ui/analyze-client";
import { describeSuggestion, highlightSegments, initialChoices, reviewView, type NewFirm, type ReviewChoices } from "@/lib/ui/review";

export interface ReviewStepProps {
  result: ReviewResult;
  noteText: string;
  people: Person[];
  tasks: Task[];
  firms: Firm[];
  onSave: (accepted: Suggestion[], answers: Record<Id, string>, newFirms: NewFirm[]) => void | Promise<void>;
  onEdit: () => void;
  saving?: boolean;
  error?: string | null;
}

const NOT_CHECKED_TITLE = "The second check wasn't available, so only the code check looked at this.";

export function ReviewStep({ result, noteText, people, tasks, firms, onSave, onEdit, saving = false, error = null }: ReviewStepProps) {
  const [choices, setChoices] = useState<ReviewChoices>(() => initialChoices(result));
  const [active, setActive] = useState<Id | null>(null);
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  // Land keyboard and screen-reader users on the review as soon as it opens.
  useEffect(() => heading.current?.focus(), []);

  const view = useMemo(() => reviewView(result, choices, noteText), [result, choices, noteText]);
  const listedIds = useMemo(() => new Set(view.listed.map((s) => s.id)), [view.listed]);
  const segments = useMemo(() => highlightSegments(noteText, [...view.listed, ...view.suggested]), [noteText, view.listed, view.suggested]);
  const line = (s: Suggestion) => describeSuggestion(s, { people, tasks, firms });

  const choose = (q: QuickQuestion, value: string) =>
    setChoices((c) => ({
      ...c,
      answers: { ...c.answers, [q.id]: value },
      confirmed: q.blocksSaving && value.trim() ? new Set(c.confirmed).add(q.id) : c.confirmed,
    }));
  const toggle = (id: Id, into: "added" | "removed") =>
    setChoices((c) => {
      const added = new Set(c.added);
      const removed = new Set(c.removed);
      if (into === "added") {
        added.add(id);
        removed.delete(id);
      } else {
        removed.add(id);
        added.delete(id);
      }
      return { ...c, added, removed };
    });

  const hover = (id: Id) => ({
    onMouseEnter: () => setActive(id),
    onMouseLeave: () => setActive((cur) => (cur === id ? null : cur)),
    onFocus: () => setActive(id),
    onBlur: () => setActive((cur) => (cur === id ? null : cur)),
  });

  return (
    <section className="op-review" aria-labelledby={titleId}>
      <h2 id={titleId} ref={heading} tabIndex={-1} className="op-review-title">
        Check before saving
      </h2>

      <p className="op-review-note" data-note-text="">
        {segments.map((seg, i) =>
          seg.ids.length === 0 ? (
            <Fragment key={i}>{seg.text}</Fragment>
          ) : (
            <mark
              key={i}
              className={`op-mark${seg.ids.some((id) => listedIds.has(id)) ? "" : " is-faint"}`}
              data-suggestions={seg.ids.join(" ")}
              data-lit={active !== null && seg.ids.includes(active) ? "true" : "false"}
              data-dim={active !== null && !seg.ids.includes(active) ? "true" : "false"}
            >
              {seg.text}
            </mark>
          ),
        )}
      </p>

      {view.listed.length > 0 ? (
        <ul className="op-review-list" aria-label="What we'll save">
          {view.listed.map((s) => (
            <li key={s.id} className="op-review-item" data-suggestion-id={s.id} data-state={s.state} tabIndex={0} {...hover(s.id)}>
              <span className="op-review-text">{line(s)}</span>
              {s.state === "needs_answer" && <span className="op-flag op-flag-wait">needs an answer</span>}
              {s.check.secondOpinion === "unavailable" && (
                <span className="op-flag" title={NOT_CHECKED_TITLE}>
                  not double-checked
                </span>
              )}
              <button type="button" className="op-link-btn" aria-label={`Remove: ${line(s)}`} onClick={() => toggle(s.id, "removed")}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="op-note op-muted">Nothing to add from this note. Save keeps the note itself.</p>
      )}

      {view.questions.length > 0 && (
        <div className="op-questions">
          {view.questions.map((q) => (
            <Question key={q.id} q={q} value={choices.answers[q.id]} waiting={view.waiting.includes(q)} onChoose={(v) => choose(q, v)} />
          ))}
        </div>
      )}

      {view.suggested.length > 0 && (
        <section className="op-suggested" aria-labelledby={`${titleId}-suggested`}>
          <h3 id={`${titleId}-suggested`} className="op-suggested-title">Suggested, not added</h3>
          <ul className="op-review-list">
            {view.suggested.map((s) => (
              <li key={s.id} className="op-review-item is-suggested" data-suggestion-id={s.id} tabIndex={0} {...hover(s.id)}>
                <span className="op-review-text">{line(s)}</span>
                {s.check.secondOpinion === "unavailable" && (
                  <span className="op-flag" title={NOT_CHECKED_TITLE}>
                    not double-checked
                  </span>
                )}
                <button type="button" className="op-chip op-chip-small" aria-label={`Add: ${line(s)}`} onClick={() => toggle(s.id, "added")}>
                  Add
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && (
        <p className="op-note op-note-warn" role="alert">
          {error}
        </p>
      )}
      {!view.canSave && (
        <p id={`${titleId}-hint`} className="op-small op-muted op-review-hint">
          Answer the question{view.waiting.length > 1 ? "s" : ""} above to save.
        </p>
      )}

      <div className="op-review-actions">
        <button type="button" className="op-btn op-btn-quiet" onClick={onEdit} disabled={saving}>
          Edit note
        </button>
        <button
          type="button"
          className="op-btn op-btn-primary"
          disabled={!view.canSave || saving}
          aria-busy={saving}
          aria-describedby={view.canSave ? undefined : `${titleId}-hint`}
          onClick={() => void onSave(view.accepted, view.answers, view.newFirms)}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </section>
  );
}

interface QuestionProps {
  q: QuickQuestion;
  value: string | undefined;
  waiting: boolean;
  onChoose: (value: string) => void;
}

function Question({ q, value, waiting, onChoose }: QuestionProps) {
  const promptId = useId();
  const [picking, setPicking] = useState(false);
  const isDate = q.kind === "date";
  const dated = isDate && q.defaultValue !== null && isISODate(q.defaultValue);
  const noDate = dated && q.options.some((o) => o.value === "none");

  return (
    <div
      role="group"
      aria-labelledby={promptId}
      aria-describedby={waiting ? `${promptId}-hint` : undefined}
      className={`op-question${waiting ? " is-waiting" : ""}`}
    >
      <p id={promptId} className="op-question-prompt">
        {q.prompt}
      </p>
      {q.quote && (
        <p className="op-question-quote">
          You wrote <strong>{q.quote}</strong>
        </p>
      )}

      <div className="op-chips">
        {dated ? (
          <button
            type="button"
            className="op-chip"
            aria-pressed={!picking && value === q.defaultValue}
            onClick={() => {
              setPicking(false);
              onChoose(q.defaultValue!);
            }}
          >
            Sounds right
          </button>
        ) : q.options.length > 0 ? (
          q.options.map((o) => (
            <label key={o.value} className={`op-chip op-radio${value === o.value && !picking ? " is-on" : ""}`}>
              <input
                type="radio"
                name={q.id}
                value={o.value}
                checked={value === o.value && !picking}
                onChange={() => {
                  setPicking(false);
                  onChoose(o.value);
                }}
                onClick={() => {
                  setPicking(false);
                  onChoose(o.value);
                }}
              />
              {o.label}
            </label>
          ))
        ) : (
          <input
            type="text"
            className="op-input"
            aria-label="Your answer"
            value={value ?? ""}
            onChange={(e) => onChoose(e.target.value)}
          />
        )}

        {isDate && (
          <button type="button" className="op-chip" aria-pressed={picking} onClick={() => setPicking(true)}>
            Pick a day
          </button>
        )}
        {noDate && (
          <button
            type="button"
            className="op-chip"
            aria-pressed={!picking && value === "none"}
            onClick={() => {
              setPicking(false);
              onChoose("none");
            }}
          >
            No date
          </button>
        )}
      </div>

      {isDate && picking && (
        <input
          type="date"
          className="op-input op-date"
          aria-label="Pick a day"
          value={value && isISODate(value) ? value : ""}
          onChange={(e) => {
            if (isISODate(e.target.value)) onChoose(e.target.value);
          }}
        />
      )}
      {isDate && picking && value && isISODate(value) && <p className="op-small op-muted">{formatDay(value)}</p>}
      {waiting && (
        <p id={`${promptId}-hint`} className="op-small op-question-hint">
          {q.options.length > 0 ? "Tap an answer to confirm." : "Type an answer to save."}
        </p>
      )}
    </div>
  );
}
