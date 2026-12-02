// The built-in firm list in the shared Firm shape (banks + private equity), and the
// resolver the AI step uses to turn what the student wrote ("GS", "Evr", "Carlyle")
// into a firm.
//
//   match      one firm (or the group settles it: "GS natural resources" → Goldman)
//   ambiguous  shorthand two firms share and the group doesn't settle ("GS M&A")
//   typo       close to a known name or shorthand ("JPN") → ask, never auto-fix
//   unknown    not a firm we know → ask to add it; never invent a bank
//
// lib/firms/data.ts and resolve.ts stay as they are for the current Capture page and
// the old pipeline; this file builds on data.ts.

import type { Firm, FirmKind } from "../contracts";
import { FIRMS } from "./data";

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// Stryker restore all

// Group names as students write them → one canonical key.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const GROUP_ALIASES: Record<string, string[]> = {
  "M&A": ["ma", "manda", "mergers", "mergersandacquisitions"],
  Restructuring: ["rx", "restructuring", "rsg", "restructuringandspecialsituations"],
  TMT: ["tmt", "tech", "technology", "techmediatelecom"],
  Healthcare: ["healthcare", "hc", "health"],
  FIG: ["fig", "financialinstitutions", "financials"],
  Industrials: ["industrials", "industrial", "ind", "industrialsgroup"],
  "Consumer & Retail": ["consumerretail", "consumer", "cr", "cnr", "retail"],
  Energy: ["energy", "power", "powerutilities", "energypower"],
  "Natural Resources": ["naturalresources", "nr", "natres"],
  "Real Estate": ["realestate", "re", "reits", "reit", "relodging"],
  "Financial Sponsors": ["financialsponsors", "sponsors", "fsg"],
  "Leveraged Finance": ["levfin", "leveragedfinance", "lf"],
  ECM: ["ecm", "equitycapitalmarkets"],
  DCM: ["dcm", "debtcapitalmarkets"],
  "Growth Equity": ["growthequity", "growthinvesting"],
};
// Stryker restore all
const groupKey = new Map<string, string>();
for (const [name, aliases] of Object.entries(GROUP_ALIASES)) {
  groupKey.set(key(name), name);
  for (const a of aliases) groupKey.set(a, name);
}
export function canonicalGroup(text: string): string | null {
  return groupKey.get(key(text)) ?? null;
}

export const GROUP_NAMES: string[] = Object.keys(GROUP_ALIASES);

/** Groups a misspelled group name could be ("industrails" -> Industrials, "TNT" -> TMT). */
export function groupGuesses(text: string): string[] {
  const k = key(text);
  if (k.length < 3) return [];
  const limit = k.length <= 4 ? 1 : 2;
  return GROUP_NAMES.filter((name) => [key(name), ...GROUP_ALIASES[name]].some((a) => a.length >= 3 && a[0] === k[0] && editDistance(a, k) <= limit));
}

// A rough starting list. Groups only matter when shorthand is shared (GS = Goldman or
// Guggenheim), so they don't need to be complete; Katie's benchmark checks the cases.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const BULGE = ["M&A", "TMT", "Healthcare", "FIG", "Industrials", "Consumer & Retail", "Energy", "Real Estate", "Financial Sponsors", "Leveraged Finance", "ECM", "DCM"];
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const MIDDLE = ["M&A", "TMT", "Healthcare", "FIG", "Industrials", "Consumer & Retail", "Energy", "Financial Sponsors", "Leveraged Finance", "ECM", "DCM"];
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const BOUTIQUE = ["M&A", "TMT", "Healthcare", "FIG", "Industrials", "Consumer & Retail", "Energy"];
// Stryker restore all
const TIER_GROUPS = { "Bulge bracket": BULGE, "Middle market": MIDDLE, "Elite boutique": BOUTIQUE } as const;

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const EXTRA_GROUPS: Record<string, string[]> = {
  gs: ["Natural Resources"], // no Restructuring: "GS RX" means Guggenheim (benchmark B02)
  ms: ["Restructuring"],
  jpm: ["Restructuring"],
  gugg: ["Restructuring", "Real Estate"],
  laz: ["Restructuring"],
  pjt: ["Restructuring"],
  hl: ["Restructuring"],
  moelis: ["Restructuring"],
  evr: ["Restructuring"],
  pwp: ["Restructuring"],
  roth: ["Restructuring"],
  ducera: ["Restructuring"],
  citi: ["Natural Resources"],
};
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const EXTRA_ALIASES: Record<string, string[]> = {
  laz: ["Laz"],
  evr: ["Evr", "Evercore Partners", "Evercore ISI"],
  cvp: ["Cview"],
  moelis: ["Moe"],
  pjt: ["PJT Partners"],
};
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const PRIVATE_EQUITY: { id: string; name: string; aliases: string[] }[] = [
  { id: "blackstone", name: "Blackstone", aliases: ["BX", "Blackstone Group"] },
  { id: "kkr", name: "KKR", aliases: ["Kohlberg Kravis Roberts"] },
  { id: "apollo", name: "Apollo Global Management", aliases: ["Apollo"] },
  { id: "carlyle", name: "The Carlyle Group", aliases: ["Carlyle"] },
  { id: "tpg", name: "TPG", aliases: ["TPG Capital"] },
  { id: "baincap", name: "Bain Capital", aliases: ["Bain Cap"] },
  { id: "warburg", name: "Warburg Pincus", aliases: ["Warburg"] },
  { id: "thoma", name: "Thoma Bravo", aliases: ["Thoma"] },
  { id: "vista", name: "Vista Equity Partners", aliases: ["Vista Equity"] },
  { id: "silverlake", name: "Silver Lake", aliases: ["Silverlake", "SLP"] },
  { id: "hf", name: "Hellman & Friedman", aliases: ["H&F", "Hellman"] },
  { id: "advent", name: "Advent International", aliases: ["Advent"] },
  { id: "ga", name: "General Atlantic", aliases: ["GA"] },
  { id: "ares", name: "Ares Management", aliases: ["Ares"] },
  { id: "lgp", name: "Leonard Green & Partners", aliases: ["Leonard Green", "LGP"] },
  { id: "cdr", name: "Clayton, Dubilier & Rice", aliases: ["CD&R", "CDR"] },
  { id: "eqt", name: "EQT", aliases: ["EQT Partners"] },
  { id: "permira", name: "Permira", aliases: [] },
  { id: "arsenal", name: "Arsenal Capital Partners", aliases: ["Arsenal", "Arsenal Capital"] },
];
// Stryker restore all

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const BUILT_IN_FIRMS: Firm[] = [
  ...FIRMS.map((f): Firm => ({
    id: f.id,
    name: f.name,
    kind: "bank" as FirmKind,
    aliases: [...f.aliases, ...(EXTRA_ALIASES[f.id] ?? [])],
    groups: [...TIER_GROUPS[f.tier], ...(EXTRA_GROUPS[f.id] ?? [])],
    ownerId: null,
  })),
  ...PRIVATE_EQUITY.map((f): Firm => ({ ...f, kind: "private_equity", groups: [], ownerId: null })),
];
// Stryker restore all

export type FirmResolution =
  | { kind: "match"; firm: Firm }
  | { kind: "ambiguous"; options: Firm[] }
  | { kind: "typo"; text: string; guesses: Firm[] }
  | { kind: "unknown"; text: string };

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return row[b.length];
}

export function resolveFirmText(text: string, group: string | null, userFirms: Firm[] = []): FirmResolution {
  const t = key(text);
  if (!t) return { kind: "unknown", text };
  const all = [...BUILT_IN_FIRMS, ...userFirms];

  const hits = all.filter((f) => [f.name, ...f.aliases].some((n) => key(n) === t));
  if (hits.length === 1) return { kind: "match", firm: hits[0] };

  if (hits.length > 1) {
    // The group settles it only if exactly one firm could have it. A firm with no
    // groups listed (a user's own firm) might have any group, so it stays in.
    const g = group ? canonicalGroup(group) : null;
    if (g) {
      const fits = hits.filter((f) => f.groups.length === 0 || f.groups.includes(g));
      if (fits.length === 1) return { kind: "match", firm: fits[0] };
    }
    return { kind: "ambiguous", options: hits };
  }

  // Close to a known name or shorthand: ask, never fix it silently.
  if (t.length >= 2) {
    const guesses = all.filter((f) =>
      [f.name, ...f.aliases].some((n) => {
        const k = key(n);
        if (k[0] !== t[0]) return false;
        const limit = t.length <= 4 ? 1 : 2;
        return Math.abs(k.length - t.length) <= limit && editDistance(k, t) <= limit;
      }),
    );
    if (guesses.length) return { kind: "typo", text, guesses };
  }

  return { kind: "unknown", text };
}
