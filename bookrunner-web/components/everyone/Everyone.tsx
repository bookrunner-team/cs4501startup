"use client";

import { useState, type ReactNode } from "react";
import type { Firm, Id, Person, Stage, Task } from "@/lib/contracts";
import { firmName, nextStep, shortDay, stageCounts, stageLabel, STAGES, viaTag } from "@/lib/ui/people";
import { Avatar } from "@/components/one-page/Avatar";
import { YouMark } from "@/components/one-page/Editable";

export interface EveryoneProps {
  people: Person[];
  tasks: Task[];
  firms: Firm[];
  onOpenPerson: (personId: Id) => void;
  tools?: ReactNode; // e.g. Katie's "Download everything as Excel"
}


// Everyone summarizes contacts. Open a profile to edit its details.
export function Everyone({ people, tasks, firms, onOpenPerson, tools }: EveryoneProps) {
  const [stage, setStage] = useState<Stage | "all">("all");
  const [showArchived, setShowArchived] = useState(false);
  const active = people.filter((p) => !p.archivedAt);
  const archived = people.filter((p) => p.archivedAt);
  const counts = stageCounts(active);
  const shown = showArchived ? archived : active.filter((p) => stage === "all" || p.stage === stage);

  return (
    <section className="op-card op-everyone" aria-labelledby="op-everyone-title">
      <div className="op-section-head">
        <h2 id="op-everyone-title" className="op-section-title">Everyone</h2>
        <div className="op-chips" role="group" aria-label="Filter by stage">
          {[{ id: "all" as const, label: "All" }, ...STAGES].map((s) => (
            <button key={s.id} type="button" className="op-chip op-chip-small" aria-pressed={!showArchived && stage === s.id} onClick={() => { setShowArchived(false); setStage(s.id); }}>
              {s.label} <span className="op-chip-count">{counts[s.id]}</span>
            </button>
          ))}
          <button type="button" className="op-chip op-chip-small" aria-pressed={showArchived} onClick={() => setShowArchived(true)}>
            Archived <span className="op-chip-count">{archived.length}</span>
          </button>
        </div>
      </div>
      {tools ? <div className="op-everyone-tools">{tools}</div> : null}

      {shown.length === 0 ? (
        <p className="op-empty">{showArchived ? "No archived contacts." : people.length === 0 ? "No one yet. Add a note above and they'll show up here." : "No one at this stage."}</p>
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
                const firm = firmName(firms, p.firmId);
                const via = viaTag(p.introducedBy);
                const next = nextStep(tasks, p.id);
                return (
                  <tr key={p.id} className="op-row" onClick={() => onOpenPerson(p.id)}>
                    <td data-testid="cell-person" data-label="Person">
                      <div className="op-person-cell">
                        <button type="button" className="op-avatar-btn" aria-label={`Open ${p.name}`}>
                          <Avatar name={p.name} />
                        </button>
                        <div className="op-person-text">
                          <div className="op-person-name-line">
                            <span className="op-person-name" data-testid="person-name">{p.name}</span>
                            <YouMark show={p.fieldSources.name === "you"} />
                          </div>
                          <div className="op-person-sub">
                            {firm ? <span>{firm}</span> : null}
                            <YouMark show={!!firm && p.fieldSources.firmId === "you"} />
                            {firm && p.group ? <span aria-hidden="true">·</span> : null}
                            {p.group ? <span>{p.group}</span> : null}
                            <YouMark show={!!p.group && p.fieldSources.group === "you"} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td data-testid="cell-stage" data-label="Stage">
                      <span className={`op-stage op-stage-label op-stage-${p.stage}`}>{stageLabel(p.stage)}</span>
                      <YouMark show={p.fieldSources.stage === "you"} />
                    </td>
                    <td data-testid="cell-came" data-label="Came through">
                      <div className="op-came">
                        {via ? (
                          via.personId ? (
                            <button type="button" className="op-via" onClick={(event) => { event.stopPropagation(); onOpenPerson(via.personId!); }}>
                              {via.text}
                            </button>
                          ) : (
                            <span className="op-via op-via-removed">{via.text}</span>
                          )
                        ) : p.cameThrough ? (
                          <span>{p.cameThrough}</span>
                        ) : null}
                      </div>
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
