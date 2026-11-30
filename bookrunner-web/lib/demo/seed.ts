import { addDaysISO } from "@/lib/clock";
import type { ISODate, IntroLink, Note, Person, Stage, Task, UserId } from "@/lib/ui/contract-preview";

// The 7 sample people from the wireframe and edge-cases.md. Invented names only.
// Dates are relative to `today` so the demo always looks fresh.
interface SeedPerson {
  key: string;
  name: string;
  title: string;
  firmId: string;
  group: string;
  city: string | null;
  stage: Stage;
  lastTouchDaysAgo: number | null;
  cameThrough: string | null;
}

const PEOPLE: SeedPerson[] = [
  { key: "sarah-chen", name: "Sarah Chen", title: "Analyst", firmId: "evr", group: "M&A", city: "New York", stage: "chatted", lastTouchDaysAgo: 5, cameThrough: null },
  { key: "jordan-lee", name: "Jordan Lee", title: "Associate", firmId: "laz", group: "RX", city: "New York", stage: "introduced_you", lastTouchDaysAgo: 12, cameThrough: "Info session" },
  { key: "priya-shah", name: "Priya Shah", title: "Analyst", firmId: "gs", group: "TMT", city: "San Francisco", stage: "emailed", lastTouchDaysAgo: 3, cameThrough: null },
  { key: "ben-kim", name: "Ben Kim", title: "Analyst", firmId: "cvp", group: "M&A", city: "New York", stage: "chatted", lastTouchDaysAgo: 2, cameThrough: "Cold email" },
  { key: "marcus-webb", name: "Marcus Webb", title: "VP", firmId: "moelis", group: "TMT", city: null, stage: "to_reach", lastTouchDaysAgo: null, cameThrough: "Alumni list" },
  { key: "alex-rivera", name: "Alex Rivera", title: "Analyst", firmId: "pjt", group: "M&A", city: "New York", stage: "to_reach", lastTouchDaysAgo: null, cameThrough: null },
  { key: "dana-ortiz", name: "Dana Ortiz", title: "Associate", firmId: "hl", group: "RX", city: "Los Angeles", stage: "chat_booked", lastTouchDaysAgo: 1, cameThrough: "Info session" },
];

// [from, to]: who introduced whom. IntroLink is the only place this lives.
const INTROS: [string, string][] = [
  ["jordan-lee", "sarah-chen"],
  ["jordan-lee", "priya-shah"],
  ["sarah-chen", "alex-rivera"],
];

export const seedId = (key: string) => `seed-${key}`;

export interface Seed {
  people: Person[];
  tasks: Task[];
  introLinks: IntroLink[];
  notes: Note[];
}

export function buildSeed(ownerId: UserId, today: ISODate): Seed {
  const at = (daysAgo: number) => `${addDaysISO(today, -daysAgo)}T15:00:00.000Z`;

  const people: Person[] = PEOPLE.map((p) => ({
    id: seedId(p.key),
    ownerId,
    name: p.name,
    firstNameOnly: false,
    nicknames: [],
    title: p.title,
    firmId: p.firmId,
    group: p.group,
    city: p.city,
    stage: p.stage,
    introducedBy: [],
    cameThrough: INTROS.some(([, to]) => to === p.key) ? null : p.cameThrough,
    fieldSources: {},
    lastTouch: p.lastTouchDaysAgo === null ? null : addDaysISO(today, -p.lastTouchDaysAgo),
    createdAt: at(20),
    updatedAt: at(p.lastTouchDaysAgo ?? 20),
    removedAt: null,
  }));

  const introLinks: IntroLink[] = INTROS.map(([from, to], i) => ({
    id: `seed-link-${i + 1}`,
    ownerId,
    fromPersonId: seedId(from),
    toPersonId: seedId(to),
    sourceNoteId: null,
    createdAt: at(12),
  }));

  const notes: Note[] = [
    {
      id: "seed-note-sarah",
      ownerId,
      personId: seedId("sarah-chen"),
      text: "Coffee with Sarah Chen, Evercore M&A. Jordan put us in touch. She said to apply early and offered to intro me to Alex Rivera at PJT.",
      source: "typed",
      quickLog: null,
      writtenOn: addDaysISO(today, -5),
      status: "saved",
      createdAt: at(5),
    },
  ];

  const task = (id: string, personKey: string, kind: Task["kind"], label: string, dueDaysFromToday: number | null, status: Task["status"] = "open"): Task => ({
    id,
    ownerId,
    personId: seedId(personKey),
    kind,
    label,
    due: dueDaysFromToday === null ? null : addDaysISO(today, dueDaysFromToday),
    duePhrase: null,
    status,
    doneAt: status === "done" ? at(10) : null,
    doneByNoteId: null,
    sourceNoteId: null,
    setBy: "ai",
  });

  const tasks: Task[] = [
    task("seed-task-priya-jordan", "priya-shah", "reach_out", "Reach out to Jordan", -1),
    task("seed-task-sarah-thanks", "sarah-chen", "thank_you", "Send Sarah Chen a thank-you", 0),
    task("seed-task-dana-chat", "dana-ortiz", "chat", "Call with Dana Ortiz", 2),
    task("seed-task-alex-reach", "alex-rivera", "reach_out", "Email Alex Rivera (via Sarah)", null),
    task("seed-task-jordan-thanks", "jordan-lee", "thank_you", "Send Jordan Lee a thank-you", -10, "done"),
  ];

  return { people, tasks, introLinks, notes };
}
