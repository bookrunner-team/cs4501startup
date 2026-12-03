"use client";

import { useEffect, useMemo, useState } from "react";
import type { Change, Firm, Id, ImportedPerson, IntroLink, ISODate, PeerTip, Person, PersonField, Task } from "@/lib/contracts";
import type { ExcelExportData } from "@/lib/excel/export";
import { todayISO } from "@/lib/clock";
import { firmLine, NAME_NEEDED, type ChangeResult, type PersonDetailsResult } from "@/lib/ui/people";
import { leftoverQuestions } from "@/lib/ui/questions";
import type { QuickLogInput, QuickLogResult } from "@/lib/ui/quick-log";
import type { SaveReviewInput, SaveReviewResult, UndoResult } from "@/lib/ui/review";
import type { TaskStatusResult } from "@/lib/ui/today";
import { useIsPhone } from "@/lib/ui/use-phone";
import { CaptureBox } from "@/components/capture/CaptureBox";
import { ExcelExport } from "@/components/excel/ExcelExport";
import { ExcelImport } from "@/components/excel/ExcelImport";
import { Everyone } from "@/components/everyone/Everyone";
import { QuickQuestions } from "@/components/questions/QuickQuestions";
import { PeerTips } from "@/components/tips/PeerTips";
import { PersonDetails } from "@/components/panel/PersonDetails";
import { PersonPanel } from "@/components/panel/PersonPanel";
import { WritingPanel, type Writing } from "@/components/panel/WritingViews";
import { Today } from "@/components/today/Today";

// The server actions the page passes down (app/actions/*). Tests pass the same functions bound to a memory Db.
export interface OnePageActions {
  setTaskStatus: (taskId: Id, status: Task["status"]) => Promise<TaskStatusResult>;
  setPersonArchived: (personId: Id, archived: boolean) => Promise<ChangeResult>;
  updateField: (personId: Id, field: PersonField, value: unknown) => Promise<ChangeResult>;
  setIntroducers: (personId: Id, introducerIds: Id[]) => Promise<ChangeResult>;
  mergePeople: (keepId: Id, dropId: Id) => Promise<ChangeResult>;
  undoChange: (changeId: Id) => Promise<UndoResult>;
  loadPerson: (personId: Id) => Promise<PersonDetailsResult>;
  saveQuickLog: (input: QuickLogInput) => Promise<QuickLogResult>;
  saveReview: (input: SaveReviewInput) => Promise<SaveReviewResult>;
  importPeople: (rows: ImportedPerson[]) => Promise<ChangeResult>;
  loadExportData: () => Promise<ExcelExportData>;
}

export interface OnePageProps {
  people: Person[];
  tasks: Task[];
  firms: Firm[];
  introLinks: IntroLink[];
  missingNotes: Id[]; // people at stage "chatted" with no saved note
  tips?: PeerTip[]; // anonymous tips from other students (sample ones in the demo)
  draftKey: string; // per-account key for the unsaved note (and dismissed questions)
  actions: OnePageActions;
  today?: () => ISODate;
  fixedToday?: ISODate | null;
}

type Panel = { kind: "person"; personId: Id } | { kind: "writing"; writing: Writing; from: Id | null };
type Toast = { change: Change } | { message: string };

const dismissedKey = (draftKey: string) => `${draftKey}:dismissed`;
function loadDismissed(draftKey: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(dismissedKey(draftKey)) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

// The whole page under the header: capture box, Today, quick questions, Everyone, the side panel
// and the Undo toast. One panel at a time; Today, Everyone and the chain all open it. Below 768 px
// it stacks into one column in that order (CSS), and the panel goes full screen with Back.
export function OnePage(props: OnePageProps) {
  const { people: serverPeople, tasks, firms, introLinks, missingNotes, draftKey, actions, fixedToday } = props;
  const todayFn = props.today ?? (() => fixedToday ?? todayISO());
  const phone = useIsPhone();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pick, setPick] = useState<{ personId: Id; name: string; nonce: number } | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  useEffect(() => setDismissed(loadDismissed(draftKey)), [draftKey]);
  const dismiss = (id: string) =>
    setDismissed((prev) => {
      const next = new Set(prev).add(id);
      try {
        localStorage.setItem(dismissedKey(draftKey), JSON.stringify([...next]));
      } catch {
        // Private mode or blocked storage: the card just comes back next visit.
      }
      return next;
    });

  // Edits show at once. The page's fresh data (after revalidatePath) replaces them when it arrives.
  const [edits, setEdits] = useState<Map<Id, Partial<Person>>>(new Map());
  useEffect(() => setEdits(new Map()), [serverPeople]);
  const people = useMemo(() => serverPeople.map((p) => (edits.has(p.id) ? { ...p, ...edits.get(p.id) } : p)), [serverPeople, edits]);
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const openPerson = (personId: Id) => setPanel({ kind: "person", personId });
  const forget = (personId: Id) =>
    setEdits((prev) => {
      const next = new Map(prev);
      next.delete(personId);
      return next;
    });

  function finish(result: ChangeResult): string | null {
    if (result.ok) {
      setToast({ change: result.change });
      return null;
    }
    setToast({ message: result.message });
    return result.message;
  }

  async function editField(person: Person, field: PersonField, value: string | null): Promise<string | null> {
    if (field === "name" && !value?.trim()) return NAME_NEEDED;
    const patch: Partial<Person> = { [field]: value, fieldSources: { ...person.fieldSources, [field]: "you" } };
    if (field === "name") patch.firstNameOnly = !value!.trim().includes(" ");
    setEdits((prev) => new Map(prev).set(person.id, { ...prev.get(person.id), ...patch }));
    let result: ChangeResult;
    try {
      result = await actions.updateField(person.id, field, value);
    } catch {
      result = { ok: false, message: "Couldn't save that. Try again." };
    }
    if (!result.ok) forget(person.id);
    return finish(result);
  }

  async function toggleArchived(person: Person) {
    try {
      finish(await actions.setPersonArchived(person.id, !person.archivedAt));
    } catch {
      finish({ ok: false, message: "Couldn't change the archive status. Try again." });
    }
  }

  async function editIntroducers(person: Person, ids: Id[]): Promise<string | null> {
    try {
      return finish(await actions.setIntroducers(person.id, ids));
    } catch {
      return finish({ ok: false, message: "Couldn't save that. Try again." });
    }
  }

  async function merge(keepId: Id, dropId: Id): Promise<string | null> {
    try {
      return finish(await actions.mergePeople(keepId, dropId));
    } catch {
      return finish({ ok: false, message: "Couldn't merge them. Try again." });
    }
  }

  async function importRows(rows: ImportedPerson[]) {
    try {
      finish(await actions.importPeople(rows));
    } catch {
      finish({ ok: false, message: "Couldn't import that file. Try again." });
    }
  }

  async function undo(change: Change) {
    let result: UndoResult;
    try {
      result = await actions.undoChange(change.id);
    } catch {
      result = { ok: false, message: "Couldn't undo that. Try again." };
    }
    setToast(result.ok ? { message: "Undone." } : { message: result.message });
  }

  // A person can disappear while their panel is open (merged into someone, or removed).
  const panelPerson = panel?.kind === "person" ? byId.get(panel.personId) : undefined;
  useEffect(() => {
    if (panel?.kind === "person" && !panelPerson) setPanel(null);
  }, [panel, panelPerson]);

  const today = todayFn();
  const activePeople = people.filter((person) => !person.archivedAt);
  const questions = leftoverQuestions(activePeople, today, dismissed);
  const nudges = missingNotes.map((id) => byId.get(id)).filter((p): p is Person => !!p && !p.archivedAt);
  const hasSide = questions.length > 0 || nudges.length > 0;
  const empty = serverPeople.length === 0;

  return (
    <div className={`op-layout${hasSide ? "" : " no-side"}`} data-layout={phone ? "phone" : "wide"}>
      <div className="op-area-capture">
        <CaptureBox
          people={people}
          tasks={tasks}
          introLinks={introLinks}
          firms={firms}
          draftKey={draftKey}
          saveQuickLog={actions.saveQuickLog}
          saveReview={actions.saveReview}
          undoChange={actions.undoChange}
          today={props.today}
          fixedToday={fixedToday}
          pick={pick}
        />
        {empty ? (
          <section className="op-card op-start" aria-labelledby="op-start-title">
            <h2 id="op-start-title" className="op-section-title">Getting started</h2>
            <p className="op-muted">
              Tell us about your last chat in the box above, or bring in the spreadsheet you already keep. We&apos;ll match the
              columns and ask about anything unclear.
            </p>
            <ExcelImport onImport={(rows) => void importRows(rows)} />
          </section>
        ) : <ExcelImport onImport={(rows) => void importRows(rows)} />}
      </div>
      <div className="op-area-today">
        <Today
          people={people}
          tasks={tasks.filter((task) => !byId.get(task.personId)?.archivedAt)}
          setTaskStatus={actions.setTaskStatus}
          today={props.today}
          fixedToday={fixedToday}
          onOpenPerson={openPerson}
          onOpenWriting={(writing) => setPanel({ kind: "writing", writing, from: null })}
        />
      </div>
      {hasSide ? (
        <div className="op-area-side">
          <QuickQuestions
            questions={questions}
            nudges={nudges}
            firms={firms}
            people={people}
            today={today}
            onAnswer={editField}
            onDismiss={dismiss}
            onNudge={(p) => setPick({ personId: p.id, name: p.name, nonce: Date.now() })}
          />
        </div>
      ) : null}
      <div className="op-area-everyone">
        <Everyone
          people={people}
          tasks={tasks}
          firms={firms}
          onOpenPerson={openPerson}
          tools={people.length > 0 ? <ExcelExport loadData={actions.loadExportData} /> : null}
        />
      </div>
      {props.tips && props.tips.length > 0 ? (
        <div className="op-area-tips">
          <PeerTips tips={props.tips} />
        </div>
      ) : null}

      {panelPerson ? (
        <PersonPanel title={panelPerson.name} subtitle={[panelPerson.title, firmLine(panelPerson, firms)].filter(Boolean).join(" · ")} onClose={() => setPanel(null)} phone={phone}>
          <PersonDetails
            key={panelPerson.id}
            person={panelPerson}
            people={people}
            firms={firms}
            load={actions.loadPerson}
            onOpenPerson={openPerson}
            onOpenWriting={(writing) => setPanel({ kind: "writing", writing, from: panelPerson.id })}
            onEdit={editField}
            onEditIntroducers={editIntroducers}
            onMerge={merge}
            onToggleArchived={toggleArchived}
          />
        </PersonPanel>
      ) : null}
      {panel?.kind === "writing" ? (
        <WritingPanel
          writing={panel.writing}
          onClose={() => setPanel(null)}
          onBack={panel.from ? () => openPerson(panel.from!) : undefined}
          phone={phone}
        />
      ) : null}

      {toast ? (
        <div className="op-toast op-toast-float" role="status" aria-label="Last change">
          <span>{"change" in toast ? toast.change.summary : toast.message}</span>
          {"change" in toast && toast.change.undoable ? (
            <button type="button" className="op-link-btn" onClick={() => undo(toast.change)}>
              Undo
            </button>
          ) : null}
          <button type="button" className="op-link-btn op-toast-close" aria-label="Dismiss" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}
