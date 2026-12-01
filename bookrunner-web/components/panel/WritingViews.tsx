"use client";

import { useState } from "react";
import type { Draft, Person, PrepBrief } from "@/lib/contracts";
import { briefText, draftText } from "@/lib/ui/ai-client";
import { PersonPanel } from "./PersonPanel";

export type Writing = { person: Pick<Person, "id" | "name">; view: { kind: "draft"; draft: Draft } | { kind: "brief"; brief: PrepBrief } };

const DRAFT_TITLES: Record<Draft["kind"], string> = { thank_you: "Thank-you draft", bump: "Follow-up draft", intro_email: "Intro email draft" };

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="op-copy">
      <button type="button" className="op-btn op-btn-primary op-btn-small" onClick={copy}>
        Copy
      </button>
      <span className="op-small op-muted" aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy. Select the text instead." : ""}
      </span>
    </div>
  );
}

// A draft email, ready to copy. Anything the check dropped is listed so the student knows why.
export function DraftView({ draft }: { draft: Draft }) {
  return (
    <div className="op-writing">
      <p className="op-writing-subject">
        <span className="op-muted">Subject:</span> {draft.subject}
      </p>
      <div className="op-writing-body">
        <p>Hi {draft.greetingName},</p>
        {draft.paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        <p>{draft.signoff}</p>
      </div>
      {draft.removed.length > 0 ? (
        <div className="op-note op-note-amber op-left-out">
          <p className="op-left-out-title">Left out: not in your notes</p>
          <ul>
            {draft.removed.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <CopyButton text={draftText(draft)} />
    </div>
  );
}

// A prep brief before a chat: what you know (each tied to a note), and questions labelled as suggestions.
export function BriefView({ brief }: { brief: PrepBrief }) {
  return (
    <div className="op-writing">
      <p className="op-writing-summary">{brief.summary}</p>
      {brief.points.length > 0 ? (
        <section>
          <h3 className="op-panel-section">What you know</h3>
          <ul className="op-brief-list">
            {brief.points.map((p, i) => (
              <li key={i}>
                {p.text}
                <span className="op-small op-muted"> · “{p.evidence}”</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {brief.askAbout.length > 0 ? (
        <section>
          <h3 className="op-panel-section">Ask about (suggestions)</h3>
          <ul className="op-brief-list">
            {brief.askAbout.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {brief.openTasks.length > 0 ? (
        <section>
          <h3 className="op-panel-section">Open tasks</h3>
          <ul className="op-brief-list">
            {brief.openTasks.map((t) => (
              <li key={t.id}>{t.label}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <CopyButton text={briefText(brief)} />
    </div>
  );
}

// A draft or brief in the side panel. `onBack` (when set) returns to the person it was written for.
export function WritingPanel({ writing, onClose, onBack, phone }: { writing: Writing; onClose: () => void; onBack?: () => void; phone?: boolean }) {
  return (
    <PersonPanel
      title={writing.person.name}
      subtitle={writing.view.kind === "draft" ? DRAFT_TITLES[writing.view.draft.kind] : "Prep brief"}
      onClose={onClose}
      phone={phone}
    >
      {onBack ? (
        <button type="button" className="op-link-btn op-back-link" onClick={onBack}>
          ‹ Back to {writing.person.name}
        </button>
      ) : null}
      {writing.view.kind === "draft" ? <DraftView draft={writing.view.draft} /> : <BriefView brief={writing.view.brief} />}
    </PersonPanel>
  );
}
