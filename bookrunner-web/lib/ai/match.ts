// Matching a name written in a note to a person already in the app.
//
//   exact      full name or a remembered nickname         → match, no question
//   ask_same   nickname, typo (≤ 2 in the last name), or  → "Same person as X?" (default Yes)
//              first name only with one candidate
//   ask_which  first name only with several candidates    → "Which Alex?"
//   new        no one close, including same first name    → new person, no question
//              with a different last name ("Sarah Kim" is not Sarah Chen)
// A "yes" is remembered in Person.nicknames (the db adds the written name), so the
// next note with the same spelling is an exact match (E15).

import type { AnalyzeInput, Id } from "../contracts";

type Candidate = AnalyzeInput["people"][number];

export type MatchResult =
  | { kind: "exact"; personId: Id }
  | { kind: "ask_same"; personId: Id; reason: "nickname" | "typo" | "first_name_only" | "last_name_only" }
  | { kind: "ask_which"; personIds: Id[] }
  | { kind: "new" };

export const MAX_LAST_NAME_TYPOS = 2;

// Each group is one name. Lowercase.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const NICKNAME_GROUPS: string[][] = [
  ["ben", "benjamin", "benji", "benny"],
  ["alex", "alexander", "alexandra", "al", "xander", "lex"],
  ["sam", "samuel", "samantha", "sammy"],
  ["will", "william", "bill", "billy", "liam", "willy"],
  ["rob", "robert", "bob", "bobby", "robbie", "bert"],
  ["mike", "michael", "mikey", "mick"],
  ["chris", "christopher", "topher"],
  ["nick", "nicholas", "nicolas", "nicky"],
  ["matt", "matthew", "matty"],
  ["dan", "daniel", "danny"],
  ["jon", "jonathan", "johnny"],
  ["kate", "katherine", "katharine", "kathryn", "catherine", "cathy", "katie", "kathy", "kat", "kit"],
  ["cathy", "catherine", "cat"],
  ["liz", "elizabeth", "beth", "lizzie", "betsy", "eliza"],
  ["jim", "james", "jimmy", "jamie"],
  ["tom", "thomas", "tommy"],
  ["joe", "joseph", "joey"],
  ["tony", "anthony"],
  ["andy", "andrew", "drew"],
  ["steve", "steven", "stephen", "stevie"],
  ["rich", "richard", "rick", "ricky", "dick"],
  ["ed", "edward", "eddie", "ted", "teddy"],
  ["jen", "jennifer", "jenny"],
  ["abby", "abigail"],
  ["nate", "nathan", "nathaniel"],
  ["zach", "zachary", "zack"],
  ["josh", "joshua"],
  ["jake", "jacob"],
  ["max", "maxwell", "maximilian"],
  ["greg", "gregory"],
  ["pat", "patrick", "patricia", "patty"],
  ["vicky", "victoria", "tori"],
  ["sue", "susan", "susie"],
  ["meg", "margaret", "maggie", "peggy"],
  ["tim", "timothy", "timmy"],
  ["jeff", "jeffrey", "geoff", "geoffrey"],
  ["ken", "kenneth", "kenny"],
  ["ray", "raymond"],
  ["charlie", "charles", "chuck", "chas"],
  ["gabe", "gabriel"],
  ["ally", "allison", "alison", "ali"],
  ["becca", "rebecca", "becky"],
  ["dave", "david", "davey"],
  ["fred", "frederick", "freddie"],
  ["harry", "harold", "hal"],
  ["jess", "jessica", "jessie"],
  ["larry", "lawrence", "laurence"],
  ["manny", "manuel", "emmanuel"],
  ["pete", "peter"],
  ["phil", "philip", "phillip"],
  ["ron", "ronald", "ronnie"],
  ["stan", "stanley"],
  ["vince", "vincent"],
  ["mandy", "amanda"],
  ["deb", "deborah", "debbie"],
  ["em", "emily", "emma", "emmy"],
  ["theo", "theodore", "ted", "teddy"],
  ["frank", "francis", "frankie"],
  ["larry", "lawrence", "laurence"],
  ["jerry", "gerald", "jerome"],
  ["lou", "louis", "lewis"],
];
// Stryker restore all

// A name can be short for more than one ("Teddy": Edward or Theodore), so each maps to all its groups.
const groupsOf = new Map<string, Set<number>>();
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
NICKNAME_GROUPS.forEach((group, i) => group.forEach((name) => groupsOf.set(name, (groupsOf.get(name) ?? new Set()).add(i))));
// Stryker restore all

const norm = (s: string) => s.toLowerCase().replace(/[^a-z' -]/g, "").replace(/\s+/g, " ").trim();

function split(name: string): { first: string; last: string | null } {
  const parts = norm(name).split(" ").filter(Boolean);
  return { first: parts[0] ?? "", last: parts.length > 1 ? parts.slice(1).join(" ") : null };
}

function sameFirstName(a: string, b: string): "same" | "nickname" | null {
  if (a === b) return "same";
  const ga = groupsOf.get(a);
  const gb = groupsOf.get(b);
  return ga && gb && [...ga].some((g) => gb.has(g)) ? "nickname" : null;
}

export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

export function matchPerson(written: string, people: Candidate[]): MatchResult {
  const live = people.filter((p) => p.removedAt === null);
  const w = norm(written);
  if (!w) return { kind: "new" };

  const { first, last } = split(written);
  // A one-word nickname ("Benjamin") is another first name: it matches only with the right last name.
  const firstNames = (p: Candidate) => [split(p.name).first, ...p.nicknames.filter((n) => !norm(n).includes(" ")).map(norm)];

  // 1. Full name, a remembered spelling ("Marcus Web"), or a nickname plus the last name.
  const exact = live.filter((p) => {
    if (norm(p.name) === w) return true;
    if (p.nicknames.some((n) => norm(n).includes(" ") && norm(n) === w)) return true;
    const them = split(p.name);
    return last !== null && them.last === last && firstNames(p).includes(first);
  });
  if (exact.length === 1) return { kind: "exact", personId: exact[0].id };
  if (exact.length > 1) return { kind: "ask_which", personIds: exact.map((p) => p.id) };

  const close: { id: Id; reason: "nickname" | "typo" | "first_name_only" | "last_name_only" }[] = [];

  for (const p of live) {
    const them = split(p.name);
    const firstMatch = firstNames(p).includes(first) ? "same" : sameFirstName(first, them.first);
    if (!firstMatch) continue;

    if (last === null || them.last === null) {
      // "Sarah" for Sarah Chen, or "Dana Ortiz" for a stored "Dana".
      close.push({ id: p.id, reason: "first_name_only" });
    } else if (last === them.last) {
      close.push({ id: p.id, reason: "nickname" }); // firstMatch must be "nickname" here, or it would be exact
    } else {
      const typos = editDistance(last, them.last);
      if (typos <= MAX_LAST_NAME_TYPOS && typos < them.last.length) close.push({ id: p.id, reason: "typo" });
      // Otherwise same first name, different last name: a different person.
    }
  }

  // "connected through Gerson": one word that is only someone's last name (S27). Asks, never assumes.
  if (close.length === 0 && last === null) {
    for (const p of live) if (split(p.name).last === first) close.push({ id: p.id, reason: "last_name_only" });
  }

  if (close.length === 1) return { kind: "ask_same", personId: close[0].id, reason: close[0].reason };
  if (close.length > 1) return { kind: "ask_which", personIds: close.map((c) => c.id) };
  return { kind: "new" };
}

// What to remember once the student confirms that `written` is `personName` (E13, E15).
//   "Benjamin Kim" for Ben Kim   → "Benjamin"     (same last name: a first-name nickname)
//   "Marcus Web" for Marcus Webb → "Marcus Web"   (the spelling the student uses)
//   "Ben Kim" or "Ben"           → nothing        (already how they're known)
export function nicknameToRemember(written: string, personName: string): string | null {
  const w = split(written);
  const p = split(personName);
  if (!w.first || norm(written) === norm(personName)) return null;
  if (w.last === null && w.first === p.first) return null;
  if (w.last !== null && w.last === p.last) return written.trim().split(/\s+/)[0];
  return written.trim().replace(/\s+/g, " ");
}
