"use client";

import { useEffect, useMemo, useState } from "react";
import type { Id, ISODate, Person, Task } from "@/lib/contracts";
import { formatDay, todayISO } from "@/lib/clock";
import { requestBrief, requestDraft } from "@/lib/ui/ai-client";
import { viaTag } from "@/lib/ui/people";
import { actionFor, clockTime, dueLine, RANGES, tasksInRange, type Range, type TaskStatusResult } from "@/lib/ui/today";
import { MonthCalendar } from "./MonthCalendar";
import { Avatar } from "@/components/one-page/Avatar";
import { WritingPanel, type Writing } from "@/components/panel/WritingViews";

export interface TodayProps {
  people: Person[];
  tasks: Task[];
  setTaskStatus: (taskId: Id, status: Task["status"]) => Promise<TaskStatusResult>;
  today?: () => ISODate;
  fixedToday?: ISODate | null;
  draft?: typeof requestDraft;
  brief?: typeof requestBrief;
  // On the full page the shared panel shows drafts and people. Alone, Today opens its own panel.
  onOpenWriting?: (writing: Writing) => void;
  onOpenPerson?: (personId: Id) => void;
}

type Override = Pick<Task, "status" | "doneAt">;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Today: open tasks due today or overdue, oldest first, with tabs to look ahead (Tomorrow, Next
// week, This month) and a month calendar. Each row has one action, and the circle marks it done
// (with Undo). No streaks, no progress meters.
export function Today(props: TodayProps) {
  const { people, tasks, setTaskStatus } = props;
  const today = (props.today ?? (() => props.fixedToday ?? todayISO()))();
  const draftFor = props.draft ?? requestDraft;
  const briefFor = props.brief ?? requestBrief;

  // Ticks and Undos show at once; the page's fresh data replaces them when it arrives.
  const [overrides, setOverrides] = useState<Map<Id, Override>>(new Map());
  useEffect(() => setOverrides(new Map()), [tasks]);
  // Tasks ticked on this visit stay in the list (struck through, with Undo) even if the day rolls over.
  const [ticked, setTicked] = useState<Set<Id>>(new Set());
  const [busy, setBusy] = useState<Set<Id>>(new Set());
  const [errors, setErrors] = useState<Record<Id, string>>({});
  const [ownWriting, setOwnWriting] = useState<Writing | null>(null);
  const setWriting = props.onOpenWriting ?? setOwnWriting;

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const merged = useMemo(() => tasks.map((t) => ({ ...t, ...overrides.get(t.id) })), [tasks, overrides]);
  const [view, setView] = useState<Range | "calendar">("today");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState<ISODate>(today);
  const known = merged.filter((t) => byId.has(t.personId));
  const openIn = (range: Range) => tasksInRange(known, range, today).filter((t) => t.status === "open").length;
  const range = view === "calendar" ? null : RANGES.find((r) => r.id === view)!;
  const rows = range ? tasksInRange(known, range.id, today, ticked) : known.filter((t) => t.due === selectedDay);
  const doneCount = rows.filter((t) => t.status === "done").length;

  const setBusyFor = (id: Id, on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const setError = (id: Id, message: string | null) =>
    setErrors((prev) => {
      const next = { ...prev };
      if (message) next[id] = message;
      else delete next[id];
      return next;
    });

  async function changeStatus(task: Task, status: Task["status"]) {
    const before = overrides.get(task.id);
    setError(task.id, null);
    setTicked((prev) => new Set(prev).add(task.id));
    setOverrides((prev) => new Map(prev).set(task.id, { status, doneAt: status === "done" ? new Date().toISOString() : null }));
    let result: TaskStatusResult;
    try {
      result = await setTaskStatus(task.id, status);
    } catch {
      result = { ok: false, message: "Couldn't update that task. Try again." };
    }
    if (!result.ok) {
      const message = result.message;
      setOverrides((prev) => {
        const next = new Map(prev);
        if (before) next.set(task.id, before);
        else next.delete(task.id);
        return next;
      });
      setError(task.id, message);
    }
  }

  async function runAction(task: Task, person: Person) {
    const action = actionFor(task.kind);
    if (!action || busy.has(task.id)) return;
    setBusyFor(task.id, true);
    setError(task.id, null);
    try {
      if (action.kind === "draft") {
        const res = await draftFor(person.id, action.draftKind);
        if (res.kind === "ok") setWriting({ person, view: { kind: "draft", draft: res.draft } });
        else setError(task.id, res.message);
      } else {
        const res = await briefFor(person.id);
        if (res.kind === "ok") setWriting({ person, view: { kind: "brief", brief: res.brief } });
        else setError(task.id, res.message);
      }
    } finally {
      setBusyFor(task.id, false);
    }
  }

  function renderRow(task: Task) {
    const person = byId.get(task.personId)!;
    const done = task.status === "done";
    const via = viaTag(person.introducedBy);
    const action = actionFor(task.kind);
    const label = <span data-testid="task-label">{task.label}</span>;
    return (
      <li key={task.id} className={`op-task${done ? " is-done" : ""}`}>
        <button
          type="button"
          className="op-tick"
          aria-label={done ? `Done: ${task.label}` : `Mark done: ${task.label}`}
          aria-pressed={done}
          disabled={done}
          onClick={() => changeStatus(task, "done")}
        >
          {done ? "✓" : ""}
        </button>
        <Avatar name={person.name} />
        <div className="op-task-main">
          <div className="op-task-who">
            {props.onOpenPerson ? (
              <button type="button" className="op-task-name op-name-btn" onClick={() => props.onOpenPerson!(person.id)}>
                {person.name}
              </button>
            ) : (
              <span className="op-task-name">{person.name}</span>
            )}
            {via ? <span className="op-via">{via.text}</span> : null}
          </div>
          <div className="op-task-reason">
            {done ? <s>{label}</s> : label}
            {!done ? <span className={task.due! < today ? "op-overdue" : "op-due"}> · {dueLine(task.due!, today)}</span> : null}
          </div>
          {errors[task.id] ? (
            <p className="op-task-error" role="alert">
              {errors[task.id]}
            </p>
          ) : null}
        </div>
        <div className="op-task-side">
          {done ? (
            <>
              <span className="op-small op-muted">{task.doneAt ? `Done at ${clockTime(task.doneAt)}` : "Done"}</span>
              <button type="button" className="op-link-btn" onClick={() => changeStatus(task, "open")}>
                Undo
              </button>
            </>
          ) : action ? (
            <button type="button" className="op-btn op-btn-quiet op-btn-small" disabled={busy.has(task.id)} onClick={() => runAction(task, person)}>
              {busy.has(task.id) ? (action.kind === "brief" ? "Opening…" : "Writing…") : action.label}
            </button>
          ) : null}
        </div>
      </li>
    );
  }

  const title = range ? range.label : "Calendar";
  const empty = range ? range.empty : `Nothing due on ${formatDay(selectedDay)}.`;

  return (
    <section className="op-card op-today" aria-labelledby="op-today-title">
      <div className="op-section-head">
        <h2 id="op-today-title" className="op-section-title">{title}</h2>
        <p className="op-section-count">
          {plural(rows.length, "thing")} · {doneCount} done
        </p>
      </div>

      <div className="op-chips op-today-tabs" role="tablist" aria-label="When">
        {RANGES.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={view === r.id} className="op-chip op-chip-small" onClick={() => setView(r.id)}>
            {r.label}
            <span className="op-chip-count">{openIn(r.id)}</span>
          </button>
        ))}
        <button type="button" role="tab" aria-selected={view === "calendar"} className="op-chip op-chip-small" onClick={() => setView("calendar")}>
          Calendar
        </button>
      </div>

      {view === "calendar" ? (
        <MonthCalendar
          month={month}
          today={today}
          selected={selectedDay}
          tasks={known}
          onMonth={setMonth}
          onSelect={setSelectedDay}
        />
      ) : null}
      {view === "calendar" ? <h3 className="op-calendar-day-title">{formatDay(selectedDay)}</h3> : null}

      {rows.length === 0 ? <p className="op-empty">{empty}</p> : <ul className="op-task-list">{rows.map(renderRow)}</ul>}

      {ownWriting ? <WritingPanel writing={ownWriting} onClose={() => setOwnWriting(null)} /> : null}
    </section>
  );
}
