"use client";

import { useState } from "react";
import type { Id, Person } from "@/lib/contracts";

interface Props {
  person: Person;
  people: Person[];
  onSave: (introducerIds: Id[]) => Promise<string | null>;
  onClose: () => void;
}

// Editing "Came through": pick one or more people. Introductions live only in IntroLink, so this
// saves through Db.setIntroducers. The current introducers stay first, so the "via" tag doesn't jump.
export function IntroducerPicker({ person, people, onSave, onClose }: Props) {
  const current = person.introducedBy.filter((i) => !i.removed).map((i) => i.personId);
  const [picked, setPicked] = useState<Id[]>(current);
  const [error, setError] = useState<string | null>(null);
  const others = people.filter((p) => p.id !== person.id && p.removedAt === null);

  const toggle = (id: Id) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  async function save() {
    const same = picked.length === current.length && picked.every((id, i) => id === current[i]);
    if (same) return onClose();
    const problem = await onSave(picked);
    if (problem) setError(problem);
    else onClose();
  }

  return (
    <div className="op-picker" role="group" aria-label={`Who introduced ${person.name}`}>
      <p className="op-picker-title">Who introduced {person.name}?</p>
      <ul className="op-picker-list">
        {others.map((p) => (
          <li key={p.id}>
            <label className="op-radio">
              <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
              {p.name}
            </label>
          </li>
        ))}
      </ul>
      {error ? (
        <p className="op-cell-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="op-picker-actions">
        <button type="button" className="op-link-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="op-btn op-btn-primary op-btn-small" onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}
