"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatDay, todayISO } from "@/lib/clock";
import { MAX_NOTE_CHARS } from "@/lib/limits";
import { analyzeNote, buildAnalyzeInput, MESSAGES, type ReviewResult } from "@/lib/ui/analyze-client";
import type { Change, Firm, Id, ISODate, IntroLink, Person, QuickAction, QuickRating, Suggestion, Task } from "@/lib/contracts";
import { loadDraft, saveDraft } from "@/lib/ui/draft-storage";
import type { NewFirm, SaveReviewInput, SaveReviewResult, UndoResult } from "@/lib/ui/review";
import { ACTIONS, RATINGS, type QuickLogInput, type QuickLogResult } from "@/lib/ui/quick-log";
import { useHoldToTalk, type SpeechProblem } from "@/lib/ui/speech";
import { ReviewStep } from "./ReviewStep";

const PROMPTS = [
  { label: "Who did you meet?", phrase: "I met " },
  { label: "What did they offer?", phrase: "They offered to " },
  { label: "What did you promise?", phrase: "I promised to " },
];

const SPEECH_HINTS: Record<SpeechProblem, string> = {
  no_speech: "Didn't catch that. Try again or type.",
  blocked: "Your microphone is blocked. Allow it in the browser, or type instead.",
  failed: "Voice isn't working right now. You can type instead.",
};

const SHORT_LIST = 5;

export interface CaptureBoxProps {
  people: Person[];
  tasks: Task[];
  introLinks: IntroLink[];
  firms: Firm[];
  draftKey: string;
  saveQuickLog: (input: QuickLogInput) => Promise<QuickLogResult>;
  saveReview: (input: SaveReviewInput) => Promise<SaveReviewResult>;
  undoChange: (changeId: Id) => Promise<UndoResult>;
  today?: () => ISODate;
  // A pinned demo day from BOOKRUNNER_TODAY (development only), so fake-mode recordings line up.
  fixedToday?: ISODate | null;
  analyzeTimeoutMs?: number;
  // The missing-notes nudge: focus the box and pick this person. `nonce` changes on every tap.
  pick?: { personId: Id; name: string; nonce: number } | null;
}

type Alert = { kind: "failed" | "limit" | "signed_out" | "rejected"; text: string };
type Review = { result: ReviewResult; noteText: string; source: "typed" | "voice"; writtenOn: ISODate };
type Toast = { change: Change; noteText: string; source: "typed" | "voice" } | { message: string };

const SAVE_FAILED = "Couldn't save that. Try again.";

const fmt = (n: number) => n.toLocaleString("en-US");

export function CaptureBox(props: CaptureBoxProps) {
  const { people, tasks, introLinks, firms, draftKey, saveQuickLog, saveReview, undoChange, analyzeTimeoutMs, fixedToday, pick } = props;
  const today = props.today ?? (() => fixedToday ?? todayISO());

  const [text, setText] = useState("");
  const [source, setSource] = useState<"typed" | "voice">("typed");
  const [kept, setKept] = useState(false);
  const [restoredKept, setRestoredKept] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [speechHint, setSpeechHint] = useState<string | null>(null);
  // Tasks a quick log just saved. The page also re-renders with them, but this makes the very next
  // Save include them even before that refresh arrives.
  const [loggedTasks, setLoggedTasks] = useState<Task[]>([]);
  const allTasks = useMemo(() => [...tasks, ...loggedTasks.filter((t) => !tasks.some((x) => x.id === t.id))], [tasks, loggedTasks]);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);
  const section = useRef<HTMLElement>(null);

  // Restore the unsaved note for this account after mount (storage isn't there on the server).
  useEffect(() => {
    const draft = loadDraft(draftKey);
    if (draft) {
      setText(draft.text);
      setSource(draft.source);
      setKept(draft.kept);
      setRestoredKept(draft.kept);
    }
    setHydrated(true);
  }, [draftKey]);

  useEffect(() => {
    if (hydrated) saveDraft(draftKey, { text, source, kept });
  }, [hydrated, draftKey, text, source, kept]);

  // "Tell us in 30 sec": bring the box into view, start the note with the person's name (only if the
  // box is empty, so nothing typed is lost) and put the cursor at the end.
  useEffect(() => {
    if (!pick || review) return;
    const el = textarea.current;
    const current = el?.value ?? "";
    const next = current.trim() ? current : `Chat with ${pick.name}: `;
    if (next !== current) {
      setText(next);
      setAlert(null);
      setRetry(false);
    }
    section.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.length, next.length);
    });
    el?.focus();
    // Only a new tap (nonce) should do this, not every re-render.
  }, [pick?.nonce]);

  const edit = (next: string, how: "typed" | "voice" = "typed") => {
    setText(next);
    if (how === "voice") setSource("voice");
    if (!next.trim()) {
      setKept(false);
      setSource("typed");
    }
    setAlert(null);
    setRetry(false);
    setRestoredKept(false);
  };

  const append = (piece: string, how: "typed" | "voice", separator: string) => {
    const current = textarea.current?.value ?? text;
    const joined = !current ? piece : /\s$/.test(current) && separator === " " ? current + piece : current + separator + piece;
    edit(joined, how);
    return joined;
  };

  const speech = useHoldToTalk({
    onText: (words) => {
      setSpeechHint(null);
      append(words, "voice", " ");
    },
    onProblem: (problem) => setSpeechHint(SPEECH_HINTS[problem]),
  });

  const insertPrompt = (phrase: string) => {
    const joined = append(phrase, "typed", "\n");
    requestAnimationFrame(() => {
      const el = textarea.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(joined.length, joined.length);
    });
    textarea.current?.focus();
  };

  const length = text.length;
  const over = length > MAX_NOTE_CHARS;
  const blank = !text.trim();
  const canSave = !blank && !over && !busy;

  async function save() {
    if (!canSave || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setAlert(null);
    const noteText = text;
    const writtenOn = today();
    const outcome = await analyzeNote(buildAnalyzeInput(noteText, writtenOn, { people, tasks: allTasks, introLinks, firms }), {
      timeoutMs: analyzeTimeoutMs,
    });
    inFlight.current = false;
    setBusy(false);
    setRestoredKept(false);

    switch (outcome.kind) {
      case "review":
        // The note stays in the box (and in the saved draft) until the review is saved.
        setKept(false);
        setReviewError(null);
        setReview({ result: outcome.result, noteText, source, writtenOn });
        return;
      case "rejected":
        setKept(true);
        setAlert({ kind: "rejected", text: outcome.message });
        return;
      case "limit":
        setKept(true);
        setRetry(true);
        setAlert({ kind: "limit", text: MESSAGES.limit });
        return;
      case "signed_out":
        setKept(true);
        setRetry(true);
        setAlert({ kind: "signed_out", text: MESSAGES.signedOut });
        return;
      case "failed":
        setKept(true);
        setRetry(true);
        setAlert({ kind: "failed", text: MESSAGES.failed });
        return;
    }
  }

  async function saveReviewed(accepted: Suggestion[], answers: Record<Id, string>, newFirms: NewFirm[]) {
    if (!review || reviewSaving) return;
    setReviewSaving(true);
    setReviewError(null);
    let outcome: SaveReviewResult;
    try {
      outcome = await saveReview({ noteText: review.noteText, source: review.source, writtenOn: review.writtenOn, accepted, answers, newFirms });
    } catch {
      outcome = { ok: false, message: SAVE_FAILED };
    }
    setReviewSaving(false);
    if (!outcome.ok) {
      setReviewError(outcome.message || SAVE_FAILED);
      return;
    }
    setToast({ change: outcome.change, noteText: review.noteText, source: review.source });
    setReview(null);
    setText("");
    setSource("typed");
    setKept(false);
    setRetry(false);
    requestAnimationFrame(() => textarea.current?.focus());
  }

  async function undo() {
    if (!toast || !("change" in toast)) return;
    const saved = toast;
    let outcome: UndoResult;
    try {
      outcome = await undoChange(saved.change.id);
    } catch {
      outcome = { ok: false, message: "Couldn't undo that. Try again." };
    }
    if (!outcome.ok) {
      setToast({ message: outcome.message });
      return;
    }
    // Put the note back so nothing is lost, unless a new note has been started since.
    const current = textarea.current?.value ?? text;
    if (!current.trim()) {
      setText(saved.noteText);
      setSource(saved.source);
      setKept(true);
      setToast({ message: "Undone. Your note is back in the box." });
    } else {
      setToast({ message: "Undone." });
    }
  }

  const editNote = () => {
    setReview(null);
    setReviewError(null);
    requestAnimationFrame(() => textarea.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void save();
    }
  };

  const micDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Not every browser (or test DOM) supports pointer capture.
    }
    setSpeechHint(null);
    speech.start();
  };
  const micKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
      e.preventDefault();
      setSpeechHint(null);
      speech.start();
    }
  };
  const micKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      speech.stop();
    }
  };

  return (
    <section ref={section} className="op-card op-capture" aria-labelledby="capture-title">
      <h1 id="capture-title" className="op-capture-title">Hi there. How did your last chat go?</h1>

      {fixedToday && (
        <p className="op-small op-muted op-pinned">
          Dates are pinned to {formatDay(fixedToday)} for fake-AI testing (BOOKRUNNER_TODAY).
        </p>
      )}

      {review ? (
        <ReviewStep
          result={review.result}
          noteText={review.noteText}
          people={people}
          tasks={allTasks}
          firms={firms}
          onSave={saveReviewed}
          onEdit={editNote}
          saving={reviewSaving}
          error={reviewError}
        />
      ) : (
      <>
      <div className={`op-capture-field${speech.listening ? " is-listening" : ""}`}>
        <textarea
          ref={textarea}
          className="op-textarea"
          aria-label="Your note"
          aria-describedby={over ? "capture-count capture-over" : "capture-count"}
          aria-invalid={over || undefined}
          placeholder="Coffee with Ben Kim, Centerview M&A. Said to ping him after Thanksgiving."
          rows={4}
          value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={onKeyDown}
          // While the AI reads the note it can't change, so nothing typed in the meantime is lost.
          readOnly={busy}
          aria-busy={busy || undefined}
        />
        {speech.listening && <p className="op-interim" aria-live="polite">{speech.interim || "Listening…"}</p>}
      </div>

      <div className="op-capture-bar">
        <div className="op-chips" role="group" aria-label="Need a start?">
          {PROMPTS.map((p) => (
            <button key={p.label} type="button" className="op-chip" onClick={() => insertPrompt(p.phrase)} disabled={busy}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="op-capture-actions">
          {kept && <span className="op-badge op-badge-draft">Draft</span>}
          <span id="capture-count" className="op-count" data-over={over ? "true" : "false"}>
            {fmt(length)} / {fmt(MAX_NOTE_CHARS)}
          </span>
          {speech.supported && (
            <button
              type="button"
              className={`op-mic${speech.listening ? " is-on" : ""}`}
              aria-label={speech.listening ? "Listening… release to stop" : "Hold to talk"}
              aria-pressed={speech.listening}
              disabled={busy}
              title="Hold to talk"
              onPointerDown={micDown}
              onPointerUp={speech.stop}
              onPointerCancel={speech.stop}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={micKeyDown}
              onKeyUp={micKeyUp}
            >
              <MicIcon />
            </button>
          )}
          <button type="button" className="op-btn op-btn-primary" onClick={save} disabled={!canSave} aria-busy={busy}>
            {busy ? "Reading your note…" : retry ? "Try again" : "Save"}
          </button>
        </div>
      </div>
      </>
      )}

      {over && (
        <p id="capture-over" className="op-note op-note-warn" role="alert">
          That&apos;s over {fmt(MAX_NOTE_CHARS)} characters. Trim it a little to save.
        </p>
      )}
      {/* Always in the page, so screen readers announce the hint when its text changes. */}
      <p className={speechHint ? "op-note" : "op-sr-only"} aria-live="polite">{speechHint ?? ""}</p>
      {alert && (
        <p className={`op-note ${alert.kind === "rejected" ? "op-note-warn" : "op-note-amber"}`} role="alert">
          {alert.text}
          {alert.kind === "signed_out" && (
            <>
              {" "}
              <a href="/sign-in">Sign in again</a>
            </>
          )}
        </p>
      )}
      {restoredKept && !alert && !review && <p className="op-note op-muted">This note hasn&apos;t been saved yet.</p>}
      {/* Always in the page, so screen readers announce the toast when it appears. */}
      <div aria-live="polite" aria-atomic="true">
      {toast && (
        <div className="op-toast" role="status">
          <span>{"change" in toast ? toast.change.summary : toast.message}</span>
          {"change" in toast && toast.change.undoable && (
            <button type="button" className="op-link-btn" onClick={() => void undo()}>
              Undo
            </button>
          )}
          <button type="button" className="op-link-btn op-toast-close" aria-label="Dismiss" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}
      </div>

      <QuickLog people={people} today={today} saveQuickLog={saveQuickLog} picked={pick ?? null} onLogged={(added) => {
          setLoggedTasks((cur) => [...cur, ...added]);
          // A newer change exists now, so the old Undo would undo the wrong thing.
          setToast(null);
        }} />
    </section>
  );
}

type QuickLogProps = Pick<CaptureBoxProps, "people" | "saveQuickLog"> & {
  today: () => ISODate;
  onLogged: (tasks: Task[]) => void;
  picked: { personId: Id; nonce: number } | null;
};

function QuickLog({ people, today, saveQuickLog, onLogged, picked }: QuickLogProps) {
  const [rating, setRating] = useState<QuickRating | null>(null);
  const [actions, setActions] = useState<QuickAction[]>([]);
  const [personId, setPersonId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const { shortList, others } = useMemo(() => {
    const active = people
      .filter((p) => p.removedAt === null && !p.archivedAt)
      .sort((a, b) => (b.lastTouch ?? "").localeCompare(a.lastTouch ?? "") || a.name.localeCompare(b.name));
    return { shortList: active.slice(0, SHORT_LIST), others: active.slice(SHORT_LIST) };
  }, [people]);

  // The nudge picks someone for the student; the "With" row then shows who.
  useEffect(() => {
    if (picked) setPersonId(picked.personId);
  }, [picked]);

  const started = rating !== null || actions.length > 0 || personId !== null;
  const canLog = rating !== null && personId !== null && !saving;

  const toggleAction = (a: QuickAction) => {
    setResult(null);
    setActions((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));
  };

  async function log() {
    if (!canLog || rating === null || personId === null) return;
    setSaving(true);
    let outcome: QuickLogResult;
    try {
      outcome = await saveQuickLog({ personId, rating, actions, writtenOn: today() });
    } catch {
      outcome = { ok: false, message: "Couldn't log that. Try again." };
    }
    setSaving(false);
    setResult({ ok: outcome.ok, text: outcome.message });
    if (outcome.ok) {
      onLogged(outcome.tasks);
      setRating(null);
      setActions([]);
      setPersonId(null);
    }
  }

  return (
    <div className="op-quicklog">
      <div className="op-quicklog-row">
        <span className="op-quicklog-label">Quick log</span>
        <div className="op-chips" role="group" aria-label="How did it go?">
          {RATINGS.map((r) => (
            <button
              key={r.value}
              type="button"
              className="op-chip"
              aria-pressed={rating === r.value}
              onClick={() => {
                setResult(null);
                setRating(rating === r.value ? null : r.value);
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="op-divider" aria-hidden="true" />
        <div className="op-chips" role="group" aria-label="What's next?">
          {ACTIONS.map((a) => (
            <button key={a.value} type="button" className="op-chip" aria-pressed={actions.includes(a.value)} onClick={() => toggleAction(a.value)}>
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {started && (
        <div className="op-quicklog-row op-quicklog-who">
          <span className="op-quicklog-label">With</span>
          <div className="op-chips" role="group" aria-label="Who was it with?">
            {shortList.map((p) => (
              <button key={p.id} type="button" className="op-chip op-chip-person" aria-pressed={personId === p.id} onClick={() => setPersonId(personId === p.id ? null : p.id)}>
                {p.name}
              </button>
            ))}
            {others.length > 0 && (
              <select
                className="op-select"
                aria-label="Someone else"
                value={others.some((p) => p.id === personId) ? personId! : ""}
                onChange={(e) => setPersonId(e.target.value || null)}
              >
                <option value="">Someone else…</option>
                {others.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {people.length === 0 && <span className="op-small op-muted">Add someone with a note first.</span>}
          </div>
          <button type="button" className="op-btn op-btn-primary op-btn-small" disabled={!canLog} onClick={log} aria-busy={saving}>
            Log it
          </button>
        </div>
      )}

      {result && (
        <p className={`op-note ${result.ok ? "op-note-ok" : "op-note-warn"}`} role={result.ok ? "status" : "alert"}>
          {result.text}
        </p>
      )}
    </div>
  );
}

function MicIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}
