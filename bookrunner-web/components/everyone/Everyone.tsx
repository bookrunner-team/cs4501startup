"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import type { Firm, Id, Person, PersonField, Stage, Task } from "@/lib/contracts";
import { firmName, nextStep, NAME_NEEDED, shortDay, stageCounts, STAGES, viaTag } from "@/lib/ui/people";
import { Avatar } from "@/components/one-page/Avatar";
import { EditableSelect, EditableText, YouMark } from "@/components/one-page/Editable";
import { IntroducerPicker } from "@/components/one-page/IntroducerPicker";

export interface EveryoneProps {
  people: Person[];
  tasks: Task[];
  firms: Firm[];
  onOpenPerson: (personId: Id) => void;
  onEdit: (person: Person, field: PersonField, value: string | null) => Promise<string | null>;
  onEditIntroducers: (person: Person, introducerIds: Id[]) => Promise<string | null>;
  tools?: ReactNode; // e.g. Katie's "Download everything as Excel"
}

const isFromYou = (p: Person, field: PersonField) => p.fieldSources[field] === "you";

// Clicking a row opens the person, unless the click was on something that does its own job.
const onInteractive = (e: MouseEvent) => !!(e.target as HTMLElement).closest("button, select, input, label, a, .op-picker");

// Everyone: one row per person. Every cell edits in place and saves on blur, with an Undo toast.
export function Everyone({ people, tasks, firms, onOpenPerson, onEdit, onEditIntroducers, tools }: EveryoneProps) {
  const [stage, setStage] = useState<Stage | "all">("all");
  const [picking, setPicking] = useState<Id | null>(null);
  const counts = stageCounts(people);
  const shown = stage === "all" ? people : people.filter((p) => p.stage === stage);
  const firmOptions = [{ value: "", label: "No firm" }, ...[...firms].sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ value: f.id, label: f.name }))];

  return (
    <section className="op-card op-everyone" aria-labelledby="op-everyone-title">
      <div className="op-section-head">
        <h2 id="op-everyone-title" className="op-section-title">Everyone</h2>
        <div className="op-chips" role="group" aria-label="Filter by stage">
          {[{ id: "all" as const, label: "All" }, ...STAGES].map((s) => (
            <button key={s.id} type="button" className="op-chip op-chip-small" aria-pressed={stage === s.id} onClick={() => setStage(s.id)}>
              {s.label} <span className="op-chip-count">{counts[s.id]}</span>
            </button>
          ))}
        </div>
      </div>
      {tools ? <div className="op-everyone-tools">{tools}</div> : null}

      {shown.length === 0 ? (
        <p className="op-empty">{people.length === 0 ? "No one yet. Add a note above and they'll show up here." : "No one at this stage."}</p>
      ) : (
        <div className="op-table-wrap">
          <table className="op-table" aria-label="Everyone">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Stage</th>
                <th scope="col">Came through</th>
                <th scope="col">Next step</th>
                <th scope="col">Last touch</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const via = viaTag(p.introducedBy);
                const next = nextStep(tasks, p.id);
                return (
                  <tr key={p.id} className="op-row" onClick={(e) => !onInteractive(e) && onOpenPerson(p.id)}>
                    <td data-testid="cell-person" data-label="Person">
                      <div className="op-person-cell">
                        <button type="button" className="op-avatar-btn" aria-label={`Open ${p.name}`} onClick={() => onOpenPerson(p.id)}>
                          <Avatar name={p.name} />
                        </button>
                        <div className="op-person-text">
                          <div className="op-person-name-line">
                            <EditableText value={p.name} label={`Name for ${p.name}`} editLabel={`Edit name for ${p.name}`} required={NAME_NEEDED} className="op-person-name" onSave={(v) => onEdit(p, "name", v)}>
                              <span data-testid="person-name">{p.name}</span>
                            </EditableText>
                            <YouMark show={isFromYou(p, "name")} />
                          </div>
                          <div className="op-person-sub">
                            <FirmCell person={p} firms={firms} options={firmOptions} onEdit={onEdit} />
                            <span aria-hidden="true">·</span>
                            <EditableText value={p.group} label={`Group for ${p.name}`} editLabel={`Edit group for ${p.name}`} placeholder="Add group" onSave={(v) => onEdit(p, "group", v || null)} />
                            <YouMark show={isFromYou(p, "group")} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td data-testid="cell-stage" data-label="Stage">
                      <EditableSelect
                        value={p.stage}
                        label={`Stage for ${p.name}`}
                        className={`op-stage op-stage-${p.stage}`}
                        options={STAGES.map((s) => ({ value: s.id, label: s.label }))}
                        onSave={(v) => onEdit(p, "stage", v)}
                      />
                      <YouMark show={isFromYou(p, "stage")} />
                    </td>
                    <td data-testid="cell-came" data-label="Came through">
                      <div className="op-came">
                        {via ? (
                          via.personId ? (
                            <button type="button" className="op-via" onClick={() => onOpenPerson(via.personId!)}>
                              {via.text}
                            </button>
                          ) : (
                            <span className="op-via op-via-removed">{via.text}</span>
                          )
                        ) : p.cameThrough ? (
                          <span>{p.cameThrough}</span>
                        ) : null}
                        <button type="button" className="op-link-btn op-cell-edit" aria-label={`Edit came through for ${p.name}`} onClick={() => setPicking(picking === p.id ? null : p.id)}>
                          {via || p.cameThrough ? "Edit" : "Add"}
                        </button>
                      </div>
                      {picking === p.id ? (
                        <IntroducerPicker person={p} people={people} onSave={(ids) => onEditIntroducers(p, ids)} onClose={() => setPicking(null)} />
                      ) : null}
                    </td>
                    <td data-label="Next step" className="op-next">
                      {next ? (
                        <>
                          {next.label}
                          {next.due ? <span className="op-muted"> · {shortDay(next.due)}</span> : null}
                        </>
                      ) : (
                        <span className="op-muted">—</span>
                      )}
                    </td>
                    <td data-label="Last touch" className="op-muted op-nowrap">
                      {shortDay(p.lastTouch)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function FirmCell({ person, firms, options, onEdit }: { person: Person; firms: Firm[]; options: { value: string; label: string }[]; onEdit: EveryoneProps["onEdit"] }) {
  const [editing, setEditing] = useState(false);
  const name = firmName(firms, person.firmId);
  if (editing) {
    return (
      <span onBlur={() => setEditing(false)}>
        <EditableSelect
          value={person.firmId ?? ""}
          label={`Firm for ${person.name}`}
          options={options}
          autoFocus
          onSave={async (v) => {
            setEditing(false);
            return onEdit(person, "firmId", v || null);
          }}
        />
      </span>
    );
  }
  return (
    <>
      <button type="button" className="op-cell-btn" aria-label={`Edit firm for ${person.name}`} onClick={() => setEditing(true)}>
        {name ?? <span className="op-placeholder">Add firm</span>}
      </button>
      <YouMark show={isFromYou(person, "firmId")} />
    </>
  );
}
