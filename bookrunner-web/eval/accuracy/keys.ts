// Scores the stress (42 points) and scale (17 points) keys against what the database
// holds after every note went in one at a time, as of the key's "today".

import type { Db, Firm, IntroLink, Person, Task } from "../../lib/contracts";
export interface FirmResponse {
  contact: string;
  firms: string[];
  answer: string | undefined;
}

export interface KeyItem {
  id: string;
  pts: number;
  type: string;
  what: string;
  [field: string]: unknown;
}
export interface AnswerKey {
  total: number;
  today: string;
  items: KeyItem[];
}
export interface KeyScore {
  points: number;
  total: number;
  manual: string[]; // items left for a person to score
  items: { id: string; got: number; pts: number; what: string; detail: string }[];
}

export interface DbState {
  people: Person[];
  tasks: Task[];
  links: IntroLink[];
  firms: Firm[];
}

export async function snapshot(db: Db): Promise<DbState> {
  const [people, tasks, links, firms] = await Promise.all([db.listPeople(), db.listTasks(), db.listIntroLinks(), db.listFirms()]);
  return { people: people.filter((p) => p.removedAt === null), tasks, links, firms };
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** People the student would recognise as one of these names (full name, first name, or a nickname). */
export function peopleNamed(state: DbState, names: string[]): Person[] {
  const wanted = names.map(norm);
  return state.people.filter((p) => {
    const all = [p.name, ...p.nicknames].map(norm);
    return all.some((n) => wanted.includes(n)) || (p.firstNameOnly && wanted.some((w) => w.split(" ")[0] === norm(p.name)));
  });
}

const openTasksFor = (state: DbState, people: Person[]) => state.tasks.filter((t) => t.status === "open" && people.some((p) => p.id === t.personId));

function scoreItem(item: KeyItem, state: DbState, today: string, firmResponses: FirmResponse[]): { got: number; detail: string } {
  const one = (names: string[]) => peopleNamed(state, names);
  switch (item.type) {
    case "firm": {
      const groups = item.people as string[][];
      const wrong = groups.filter((names) => !one(names).some((p) => p.firmId === item.firm));
      return { got: wrong.length ? 0 : item.pts, detail: wrong.length ? `not at ${item.firm}: ${wrong.map((n) => n[0]).join(", ")}` : "ok" };
    }
    case "firm_clarification": {
      const groups = item.people as string[][];
      const options = item.options as string[];
      const wrong = groups.filter((names) => {
        const people = one(names);
        const responses = firmResponses.filter(({ contact, firms }) =>
          (names.some((name) => norm(name) === norm(contact)) || people.some((p) => matches(p, contact))) &&
          options.every((option) => firms.includes(option)),
        );
        return people.length === 0 || people.some((p) => !responses.some(({ firms, answer }) =>
          p.firmId === null ? answer === "unsure" : answer === p.firmId && firms.includes(p.firmId),
        ));
      });
      return { got: wrong.length ? 0 : item.pts, detail: wrong.length ? `missing GS clarification or saved firm disagrees with answer: ${wrong.map((n) => n[0]).join(", ")}` : "ok" };
    }
    case "kind": {
      const groups = item.people as string[][];
      const wrong = groups.filter((names) => !one(names).some((p) => state.firms.find((f) => f.id === p.firmId)?.kind === item.kind));
      return { got: wrong.length ? 0 : item.pts, detail: wrong.length ? `not ${item.kind}: ${wrong.map((n) => n[0]).join(", ")}` : "ok" };
    }
    case "group": {
      const groups = item.people as string[][];
      const ok = groups.every((names) => one(names).some((p) => p.group && (item.group as string[]).some((g) => norm(p.group!).includes(norm(g)))));
      return { got: ok ? item.pts : 0, detail: ok ? "ok" : `group: ${groups.map((n) => one(n).map((p) => p.group).join("/") || "(missing)").join(", ")}` };
    }
    case "count": {
      const n = state.people.length;
      const ok = n >= (item.min as number) && n <= (item.max as number);
      return { got: ok ? item.pts : 0, detail: `${n} people` };
    }
    case "single": {
      const n = one(item.names as string[]).length;
      return { got: n === 1 ? item.pts : 0, detail: `${n} record(s)` };
    }
    case "intro": {
      const from = one(item.from as string[]).map((p) => p.id);
      const to = one(item.to as string[]).map((p) => p.id);
      const ok = state.links.some((l) => from.includes(l.fromPersonId) && to.includes(l.toPersonId));
      return { got: ok ? item.pts : 0, detail: ok ? "ok" : "no link" };
    }
    case "overdue": {
      const late = openTasksFor(state, one(item.people as string[])).filter((t) => t.due !== null && t.due < today);
      return { got: late.length ? item.pts : 0, detail: late.length ? late.map((t) => `${t.label} (${t.due})`).join("; ") : "no overdue task" };
    }
    case "not_overdue": {
      const late = openTasksFor(state, one(item.people as string[])).filter((t) => t.due !== null && t.due < today);
      return { got: late.length ? 0 : item.pts, detail: late.length ? `false overdue: ${late.map((t) => `${t.label} (${t.due})`).join("; ")}` : "ok" };
    }
    case "due_on": {
      const hit = openTasksFor(state, one(item.people as string[])).some((t) => t.due === item.due);
      return { got: hit ? item.pts : 0, detail: hit ? "ok" : `no open task due ${item.due}` };
    }
    case "thank_you_owed": {
      const owed = state.people.filter((p) => openTasksFor(state, [p]).some((t) => t.kind === "thank_you"));
      return listScore(item.people as string[], owed, item.pts);
    }
    case "overdue_and_today": {
      const late = state.people.filter((p) => openTasksFor(state, [p]).some((t) => t.due !== null && t.due < today));
      const now = state.people.filter((p) => openTasksFor(state, [p]).some((t) => t.due === today));
      const a = listScore(item.overdue as string[], late, item.pts);
      const b = listScore(item.dueToday as string[], now, item.pts);
      const right = (item.overdue as string[]).filter((n) => late.some((p) => matches(p, n))).length + (item.dueToday as string[]).filter((n) => now.some((p) => matches(p, n))).length;
      const wrong = late.filter((p) => !(item.overdue as string[]).some((n) => matches(p, n))).length + now.filter((p) => !(item.dueToday as string[]).some((n) => matches(p, n))).length;
      return { got: Math.max(0, right - wrong), detail: `overdue: ${a.detail}; today: ${b.detail}` };
    }
    case "banks_not_contacted": {
      const confirmed = new Set(state.people.map((p) => p.firmId));
      const answer = new Set((item.banks as string[]).filter((bank) => !confirmed.has(bank)));
      const expected = new Set(item.expected as string[]);
      const missing = [...expected].filter((bank) => !answer.has(bank));
      const extra = [...answer].filter((bank) => !expected.has(bank));
      return { got: Math.max(0, item.pts - missing.length - extra.length), detail: `answered ${[...answer].join(", ") || "(none)"}` };
    }
    case "intros": {
      const pairs = item.pairs as [string, string][];
      const ok = pairs.filter(([from, to]) => {
        const f = one([from]).map((p) => p.id);
        const t = one([to]).map((p) => p.id);
        return state.links.some((l) => f.includes(l.fromPersonId) && t.includes(l.toPersonId));
      }).length;
      return { got: ok, detail: `${ok}/${pairs.length} links` };
    }
    case "manual":
      return { got: 0, detail: "score by hand" };
    default:
      throw new Error(`Unknown key item type ${item.type}`);
  }
}

const matches = (p: Person, name: string) => norm(p.name) === norm(name) || norm(p.name).split(" ")[0] === norm(name) || p.nicknames.some((n) => norm(n) === norm(name));

function listScore(expected: string[], answer: Person[], pts: number) {
  const right = expected.filter((n) => answer.some((p) => matches(p, n))).length;
  const wrong = answer.filter((p) => !expected.some((n) => matches(p, n)));
  return { got: Math.min(pts, Math.max(0, right - wrong.length)), detail: `${right}/${expected.length} right${wrong.length ? `, wrong: ${wrong.map((p) => p.name).join(", ")}` : ""}` };
}

export function scoreKey(key: AnswerKey, state: DbState, firmResponses: FirmResponse[] = []): KeyScore {
  const items = key.items.map((item) => ({ id: item.id, pts: item.pts, what: item.what, ...scoreItem(item, state, key.today, firmResponses) }));
  return {
    points: items.reduce((n, i) => n + i.got, 0),
    total: key.total,
    manual: key.items.filter((i) => i.type === "manual").map((i) => i.id),
    items,
  };
}

/** People shown as overdue on Today who aren't (stress T7–T11, and scale Q2's wrong names). */
export function falseOverdue(key: AnswerKey, state: DbState): string[] {
  const late = state.people.filter((p) => openTasksFor(state, [p]).some((t) => t.due !== null && t.due < key.today));
  const out: string[] = [];
  for (const item of key.items) {
    if (item.type === "not_overdue") {
      const names = item.people as string[];
      for (const p of late) if (names.some((n) => matches(p, n))) out.push(p.name);
    }
    if (item.type === "overdue_and_today") {
      for (const p of late) if (!(item.overdue as string[]).some((n) => matches(p, n))) out.push(p.name);
    }
  }
  return out;
}
