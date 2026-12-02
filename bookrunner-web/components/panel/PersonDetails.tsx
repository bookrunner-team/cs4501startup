"use client";

import { Fragment, useEffect, useState } from "react";
import type { Firm, Id, Person, PersonField } from "@/lib/contracts";
import { requestBrief, requestDraft } from "@/lib/ui/ai-client";
import {
  chainToShow,
  historyItems,
  NAME_NEEDED,
  REMOVED_PERSON,
  shortDay,
  STAGES,
  type PersonDetailsResult,
} from "@/lib/ui/people";
import { EditableSelect, EditableText, YouMark } from "@/components/one-page/Editable";
import { IntroducerPicker } from "@/components/one-page/IntroducerPicker";
import type { Writing } from "./WritingViews";

export interface PersonDetailsProps {
  person: Person;
  people: Person[];
  firms: Firm[];
  load: (personId: Id) => Promise<PersonDetailsResult>;
  onOpenPerson: (personId: Id) => void;
  onOpenWriting: (writing: Writing) => void;
  onEdit: (person: Person, field: PersonField, value: string | null) => Promise<string | null>;
  onEditIntroducers: (person: Person, introducerIds: Id[]) => Promise<string | null>;
  onToggleArchived?: (person: Person) => Promise<void>;
  onMerge: (keepId: Id, dropId: Id) => Promise<string | null>;
}

// What the panel shows for one person: how you met (the chain and their branch), their details
// (each editable), what's happened (newest first), and Merge for duplicates.
export function PersonDetails(props: PersonDetailsProps) {
  const { person, people, firms, load, onOpenPerson } = props;
  const [archiving, setArchiving] = useState(false);
  const [details, setDetails] = useState<PersonDetailsResult | null>(null);

  // Reload whenever the page's data changes (an edit, a merge, a saved note).
  useEffect(() => {
    let live = true;
    load(person.id).then(
      (r) => live && setDetails(r),
      () => live && setDetails({ ok: false, message: "Couldn't open that person." }),
    );
    return () => {
      live = false;
    };
  }, [person.id, people, load]);

  if (!details) return <p className="op-muted">Loading…</p>;
  if (!details.ok) return <p className="op-note op-note-warn">{details.message}</p>;

  const { steps, cut } = chainToShow(details.chain.chain, person.id);
  const branch = details.chain.branch;
  const history = historyItems(details.history);

  return (
    <>
      <nav aria-label="How you met">
        <ol className="op-chain">
          <li>You</li>
          {cut ? (
            <>
              <li role="presentation" aria-hidden="true" className="op-chain-sep">›</li>
              <li className="op-muted">…</li>
            </>
          ) : null}
          {steps.map((s, i) => (
            <Fragment key={`${s.personId}-${i}`}>
              <li role="presentation" aria-hidden="true" className="op-chain-sep">›</li>
              <li>
                {s.removed ? (
                  <span className="op-chain-removed">{REMOVED_PERSON}</span>
                ) : (
                  <button type="button" className="op-name-btn" onClick={() => onOpenPerson(s.personId)}>
                    {s.name}
                  </button>
                )}
              </li>
            </Fragment>
          ))}
          <li role="presentation" aria-hidden="true" className="op-chain-sep">›</li>
          <li>
            <strong>{person.name}</strong>
          </li>
        </ol>
      </nav>

      {branch.length > 0 ? (
        <div className="op-branch" role="group" aria-label="Introduced you to">
          <span className="op-muted">Introduced you to:</span>{" "}
          {branch.map((b, i) => (
            <Fragment key={b.personId}>
              {i > 0 ? ", " : null}
              <button type="button" className="op-name-btn" onClick={() => onOpenPerson(b.personId)}>
                {b.name}
              </button>
            </Fragment>
          ))}
        </div>
      ) : null}

      <WritingButtons person={person} onOpenWriting={props.onOpenWriting} />
      <DetailsList {...props} />

      <section>
        <h3 className="op-panel-section">History</h3>
        {history.length === 0 ? (
          <p className="op-muted op-small">No notes yet. Add one in the box at the top.</p>
        ) : (
          <ul className="op-history">
            {history.map((h) => (
              <li key={h.key}>
                <span className="op-history-date">{shortDay(h.date || null)}</span>
                <span>{h.kind === "done" ? `Done: ${h.text}` : h.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <MergeBox person={person} people={people} onMerge={props.onMerge} />
      {props.onToggleArchived ? (
        <button type="button" className="op-link-btn" disabled={archiving} onClick={async () => {
          setArchiving(true);
          try {
            await props.onToggleArchived?.(person);
          } finally {
            setArchiving(false);
          }
        }}>
          {person.archivedAt ? "Restore contact" : "Archive contact"}
        </button>
      ) : null}
    </>
  );
}

function DetailsList({ person, people, firms, onEdit, onEditIntroducers, onOpenPerson }: PersonDetailsProps) {
  const [picking, setPicking] = useState(false);
  const you = (f: PersonField) => person.fieldSources[f] === "you";
  const text = (field: "title" | "group" | "city", label: string) => (
    <div className="op-detail">
      <dt>{label}</dt>
      <dd>
        <EditableText value={person[field]} label={`${label} for ${person.name}`} editLabel={`Edit ${label.toLowerCase()} for ${person.name}`} placeholder={`Add ${label.toLowerCase()}`} onSave={(v) => onEdit(person, field, v || null)} />
        <YouMark show={you(field)} />
      </dd>
    </div>
  );
  return (
    <section>
      <h3 className="op-panel-section">Details</h3>
      <dl className="op-details">
        <div className="op-detail">
          <dt>Name</dt>
          <dd>
            <EditableText value={person.name} label={`Name for ${person.name}`} editLabel={`Edit name for ${person.name}`} required={NAME_NEEDED} onSave={(v) => onEdit(person, "name", v)} />
            <YouMark show={you("name")} />
            {person.firstNameOnly ? <span className="op-flag">add last name</span> : null}
          </dd>
        </div>
        {text("title", "Title")}
        <div className="op-detail">
          <dt>Firm</dt>
          <dd>
            <EditableSelect
              value={person.firmId ?? ""}
              label={`Firm for ${person.name}`}
              options={[{ value: "", label: "No firm" }, ...[...firms].sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ value: f.id, label: f.name }))]}
              onSave={(v) => onEdit(person, "firmId", v || null)}
            />
            <YouMark show={you("firmId")} />
          </dd>
        </div>
        {text("group", "Group")}
        {text("city", "City")}
        <div className="op-detail">
          <dt>Stage</dt>
          <dd>
            <EditableSelect value={person.stage} label={`Stage for ${person.name}`} className={`op-stage op-stage-${person.stage}`} options={STAGES.map((s) => ({ value: s.id, label: s.label }))} onSave={(v) => onEdit(person, "stage", v)} />
            <YouMark show={you("stage")} />
          </dd>
        </div>
        <div className="op-detail">
          <dt>Came through</dt>
          <dd>
            {person.introducedBy.length > 0
              ? person.introducedBy.map((i, n) => (
                  <Fragment key={i.personId}>
                    {n > 0 ? ", " : null}
                    {i.removed ? (
                      <span className="op-chain-removed">{REMOVED_PERSON}</span>
                    ) : (
                      <button type="button" className="op-name-btn" onClick={() => onOpenPerson(i.personId)}>
                        {i.name}
                      </button>
                    )}
                  </Fragment>
                ))
              : (person.cameThrough ?? <span className="op-muted">—</span>)}{" "}
            <button type="button" className="op-link-btn" aria-label={`Edit came through for ${person.name}`} onClick={() => setPicking((v) => !v)}>
              Edit
            </button>
            {picking ? <IntroducerPicker person={person} people={people} onSave={(ids) => onEditIntroducers(person, ids)} onClose={() => setPicking(false)} /> : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}

// "Open brief" for anyone, and "Draft intro email" when someone introduced them.
function WritingButtons({ person, onOpenWriting }: { person: Person; onOpenWriting: (w: Writing) => void }) {
  const [busy, setBusy] = useState<"brief" | "intro" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasIntroducer = person.introducedBy.some((i) => !i.removed);

  async function run(kind: "brief" | "intro") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "brief") {
        const res = await requestBrief(person.id);
        if (res.kind === "ok") onOpenWriting({ person, view: { kind: "brief", brief: res.brief } });
        else setError(res.message);
      } else {
        const res = await requestDraft(person.id, "intro_email");
        if (res.kind === "ok") onOpenWriting({ person, view: { kind: "draft", draft: res.draft } });
        else setError(res.message);
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="op-panel-actions">
      <button type="button" className="op-btn op-btn-quiet op-btn-small" disabled={busy !== null} onClick={() => run("brief")}>
        {busy === "brief" ? "Opening…" : "Open brief"}
      </button>
      {hasIntroducer ? (
        <button type="button" className="op-btn op-btn-quiet op-btn-small" disabled={busy !== null} onClick={() => run("intro")}>
          {busy === "intro" ? "Writing…" : "Draft intro email"}
        </button>
      ) : null}
      {error ? (
        <p className="op-task-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function MergeBox({ person, people, onMerge }: { person: Person; people: Person[]; onMerge: PersonDetailsProps["onMerge"] }) {
  const [open, setOpen] = useState(false);
  const [dropId, setDropId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const others = people.filter((p) => p.id !== person.id && p.removedAt === null).sort((a, b) => a.name.localeCompare(b.name));
  const drop = others.find((p) => p.id === dropId);

  if (!open) {
    return (
      <button type="button" className="op-link-btn op-merge-open" onClick={() => setOpen(true)}>
        Same person as…?
      </button>
    );
  }
  return (
    <section className="op-merge">
      <h3 className="op-panel-section">Same person as…?</h3>
      <select className="op-select" aria-label="Same person as" value={dropId} onChange={(e) => setDropId(e.target.value)}>
        <option value="">Pick someone</option>
        {others.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {drop ? (
        <p className="op-small op-muted">
          {drop.name}&apos;s notes, tasks and introductions move to {person.name}. You can undo this.
        </p>
      ) : null}
      {error ? (
        <p className="op-cell-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="op-picker-actions">
        <button type="button" className="op-link-btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button
          type="button"
          className="op-btn op-btn-primary op-btn-small"
          disabled={!drop || busy}
          onClick={async () => {
            setBusy(true);
            const problem = await onMerge(person.id, dropId);
            setBusy(false);
            if (problem) setError(problem);
            else setOpen(false);
          }}
        >
          Merge
        </button>
      </div>
    </section>
  );
}
