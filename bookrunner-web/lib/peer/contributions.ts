// What a student who opted in shares about each contact: the firm, the group, whether
// they came through an introduction, and days from first contact to a chat. Nothing
// else: no names, no notes, nothing about the person. Firms the student added themselves
// are never shared (their names could say too much).

import type { IntroLink, Person } from "../contracts";
import { daysBetween } from "../dates";
import { BUILT_IN_FIRMS, canonicalGroup } from "../firms/catalog";

export interface ContributionRow {
  firm_id: string;
  group_name: string | null;
  came_through_intro: boolean;
  days_to_reply: number | null;
}

const BUILT_IN = new Set(BUILT_IN_FIRMS.map((f) => f.id));
const REACHED = new Set(["chat_booked", "chatted", "introduced_you"]);
const GROUP_SHORT: Record<string, string> = { Restructuring: "RX" };

type PersonFacts = Pick<Person, "id" | "firmId" | "group" | "stage" | "createdAt" | "lastTouch" | "removedAt">;

export function contributionsFrom(people: PersonFacts[], links: Pick<IntroLink, "fromPersonId" | "toPersonId">[]): ContributionRow[] {
  const introduced = new Set(links.map((l) => l.toPersonId));
  return people
    .filter((p) => p.removedAt === null && p.firmId !== null && BUILT_IN.has(p.firmId))
    .map((p) => {
      const group = p.group ? canonicalGroup(p.group) ?? p.group : null;
      const days = REACHED.has(p.stage) && p.lastTouch ? daysBetween(p.createdAt.slice(0, 10), p.lastTouch) : null;
      return {
        firm_id: p.firmId!,
        group_name: group ? GROUP_SHORT[group] ?? group : null,
        came_through_intro: introduced.has(p.id),
        days_to_reply: days !== null && days >= 0 ? days : null,
      };
    });
}
