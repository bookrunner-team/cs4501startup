"use client";

import { useState } from "react";
import type { Firm, Id, ISODate, Person, PersonField } from "@/lib/contracts";
import { chattedWhen, firmOptions, withLastName, type LeftoverQuestion } from "@/lib/ui/questions";

interface Props {
  questions: LeftoverQuestion[];
  nudges: Person[];
  firms: Firm[];
  people: Person[];
  today: ISODate;
  onAnswer: (person: Person, field: PersonField, value: string | null) => Promise<string | null>;
  onDismiss: (questionId: string) => void;
  onNudge: (person: Person) => void;
}

// The right column: questions left over from earlier notes, each answered in one tap, and an amber
// card for any chat with no note. No streaks, no progress meters.
export function QuickQuestions({ questions, nudges, firms, people, today, onAnswer, onDismiss, onNudge }: Props) {
  const byId = new Map(people.map((p) => [p.id, p]));
  return (
    <aside className="op-side" aria-label="Quick questions">
      {questions.length > 0 ? (
        <section className="op-card op-side-card">
          <h2 className="op-section-title op-side-title">Quick questions</h2>
          <div className="op-questions">
            {questions.map((q) => {
              const person = byId.get(q.personId);
              return person ? <QuestionCard key={q.id} q={q} person={person} firms={firms} onAnswer={onAnswer} onDismiss={onDismiss} /> : null;
            })}
          </div>
        </section>
      ) : null}
      {nudges.map((p) => (
        <button key={p.id} type="button" className="op-nudge" onClick={() => onNudge(p)}>
          <strong>{p.name}</strong> · {chattedWhen(p.lastTouch, today)}, no notes. <span className="op-nudge-cta">Tell us in 30 sec</span>
        </button>
      ))}
    </aside>
  );
}

function QuestionCard({ q, person, firms, onAnswer, onDismiss }: { q: LeftoverQuestion; person: Person; firms: Firm[]; onAnswer: Props["onAnswer"]; onDismiss: Props["onDismiss"] }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const promptId = `q-${q.id}`;

  async function answer(raw: string) {
    if (!raw) return onDismiss(q.id);
    const saved = q.input === "last_name" ? withLastName(person, raw) : raw;
    if (!saved) return;
    setBusy(true);
    setError(null);
    const problem = await onAnswer(person, q.field, saved);
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <div className="op-question" role="group" aria-labelledby={promptId}>
      <p id={promptId} className="op-question-prompt">
        {q.prompt}
      </p>
      {q.input === "options" ? (
        <div className="op-chips">
          {q.options.map((o) => (
            <button key={o.label} type="button" className="op-chip op-chip-small" disabled={busy} onClick={() => answer(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="op-question-form"
          onSubmit={(e) => {
            e.preventDefault();
            void answer(value);
          }}
        >
          {q.input === "last_name" ? (
            <input className="op-input" aria-label="Last name" value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} placeholder="Last name" />
          ) : (
            <select className="op-select" aria-label="Firm" value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">Pick a firm…</option>
              {firmOptions(firms).map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
          <button type="submit" className="op-btn op-btn-primary op-btn-small" disabled={busy || !value.trim()}>
            Save
          </button>
          <button type="button" className="op-link-btn" onClick={() => onDismiss(q.id)}>
            Not now
          </button>
        </form>
      )}
      {error ? (
        <p className="op-cell-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
