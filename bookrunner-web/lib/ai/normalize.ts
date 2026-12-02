// Code tidies the values the model copied from the note into the names the app uses:
// "2nd yr analyst" -> Analyst, "NY" -> New York, "new yrok" -> New York. The quote stays
// as written, so the source-word check still points at the student's own words.

import { editDistance } from "./match";

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// Rank words, most specific first ("vice president" before "president", "md" etc.).
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const TITLES: [string, string[]][] = [
  ["MD", ["managing director", "md"]],
  ["ED", ["executive director", "ed"]],
  ["Director", ["director"]],
  ["VP", ["vice president", "vp", "svp", "avp"]],
  ["Associate", ["associate", "asso", "assoc"]],
  ["Analyst", ["analyst", "summer analyst", "sa"]],
  ["Intern", ["intern", "summer intern"]],
];
// Stryker restore all

/** The rank in a title as written, or null if there's none: "2nd yr analyst" -> "Analyst". */
export function canonicalTitle(text: string): string | null {
  const words = key(text).split(" ");
  const phrase = ` ${words.join(" ")} `;
  for (const [name, aliases] of TITLES) {
    if (aliases.some((a) => phrase.includes(` ${a} `))) return name;
  }
  // A misspelled rank: "anaylst", "asociate". Only words of 6+ letters, one or two edits.
  for (const w of words) {
    if (w.length < 6) continue;
    for (const [name, aliases] of TITLES) {
      if (aliases.some((a) => a.length >= 6 && !a.includes(" ") && a[0] === w[0] && editDistance(a, w) <= 2)) return name;
    }
  }
  return null;
}

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const CITIES: [string, string[]][] = [
  ["New York", ["new york", "ny", "nyc", "new york city", "manhattan"]],
  ["San Francisco", ["san francisco", "sf", "san fran", "bay area"]],
  ["Los Angeles", ["los angeles", "la"]],
  ["Chicago", ["chicago", "chi"]],
  ["Houston", ["houston"]],
  ["Boston", ["boston"]],
  ["Charlotte", ["charlotte", "clt"]],
  ["Washington, D.C.", ["washington dc", "dc", "washington d c"]],
  ["Dallas", ["dallas"]],
  ["Atlanta", ["atlanta", "atl"]],
  ["Miami", ["miami"]],
  ["Menlo Park", ["menlo park"]],
  ["London", ["london"]],
];
// Stryker restore all

/** A known city as the app writes it: "NY" -> New York, "new yrok" -> New York; else the text, tidied. */
export function canonicalCity(text: string): string {
  const k = key(text);
  for (const [name, aliases] of CITIES) if (aliases.includes(k)) return name;
  if (k.length >= 5) {
    const close = CITIES.filter(([, aliases]) => aliases.some((a) => a.length >= 5 && a[0] === k[0] && editDistance(a, k) <= 2));
    if (close.length === 1) return close[0][0];
  }
  return text.trim();
}
