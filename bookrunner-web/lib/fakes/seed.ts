// The demo seed from edge-cases.md, as plain data. Fake names only (team rule 3).
//
// Sarah Chen (Evercore M&A, via Jordan), Jordan Lee (Lazard RX), Priya Shah (Goldman
// Sachs TMT, via Jordan), Ben Kim (Centerview M&A), Marcus Webb (Moelis TMT), Alex Rivera
// (PJT M&A, via Sarah), Dana Ortiz (Houlihan Lokey RX). Priya has an open task "Reach out
// to Jordan"; Ben has an open follow-up due Nov 4 (E33).

import type { ISODate, Stage, TaskKind } from "../contracts";

export const SEED_WRITTEN_ON: ISODate = "2026-10-21";

export interface SeedPerson {
  key: string;
  name: string;
  title: string | null;
  firmId: string;
  group: string;
  city: string | null;
  stage: Stage;
  lastTouch: ISODate | null;
}

export const SEED_PEOPLE: SeedPerson[] = [
  { key: "sarah", name: "Sarah Chen", title: "Analyst", firmId: "evr", group: "M&A", city: "New York", stage: "chatted", lastTouch: "2026-10-14" },
  { key: "jordan", name: "Jordan Lee", title: "Associate", firmId: "laz", group: "RX", city: "New York", stage: "introduced_you", lastTouch: "2026-10-02" },
  { key: "priya", name: "Priya Shah", title: "Analyst", firmId: "gs", group: "TMT", city: "San Francisco", stage: "emailed", lastTouch: "2026-10-16" },
  { key: "ben", name: "Ben Kim", title: "Analyst", firmId: "cvp", group: "M&A", city: "New York", stage: "chatted", lastTouch: "2026-10-21" },
  { key: "marcus", name: "Marcus Webb", title: "VP", firmId: "moelis", group: "TMT", city: "Los Angeles", stage: "chat_booked", lastTouch: "2026-10-19" },
  { key: "alex", name: "Alex Rivera", title: "Analyst", firmId: "pjt", group: "M&A", city: "New York", stage: "to_reach", lastTouch: null },
  { key: "dana", name: "Dana Ortiz", title: "Associate", firmId: "hl", group: "RX", city: "Chicago", stage: "to_reach", lastTouch: null },
];

// from introduced to
export const SEED_INTROS: { from: string; to: string }[] = [
  { from: "jordan", to: "sarah" },
  { from: "jordan", to: "priya" },
  { from: "sarah", to: "alex" },
];

export const SEED_TASKS: { person: string; kind: TaskKind; label: string; due: ISODate | null; duePhrase: string | null }[] = [
  { person: "priya", kind: "reach_out", label: "Reach out to Jordan", due: "2026-10-23", duePhrase: "this week" },
  { person: "ben", kind: "follow_up", label: "Follow up with Ben Kim", due: "2026-11-04", duePhrase: "in 2 wks" },
];

// Saved notes, so drafts and briefs have evidence to point at. Dana has none (E74).
export const SEED_NOTES: { person: string; writtenOn: ISODate; text: string }[] = [
  { person: "ben", writtenOn: "2026-10-21", text: "coffee w/ Ben Kim, Centerview M&A. talked about the healthcare deal he staffed and his move from Chicago. follow up in 2 wks" },
  { person: "sarah", writtenOn: "2026-10-14", text: "call w/ Sarah Chen at Evercore M&A via Jordan. she said the group is hiring two analysts and to send my resume by Friday" },
  { person: "sarah", writtenOn: "2026-10-15", text: "Sarah intro'd me to Alex Rivera at PJT M&A" },
  { person: "priya", writtenOn: "2026-10-16", text: "emailed Priya Shah, GS TMT, via Jordan. she likes semis coverage. reach out to Jordan this week to thank him" },
  { person: "jordan", writtenOn: "2026-10-02", text: "Jordan Lee, Lazard RX, met at the info session. offered to intro me to Sarah and Priya" },
];
