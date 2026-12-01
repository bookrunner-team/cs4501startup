// Engineering metrics for the scorecard. Run from bookrunner-web/:
//   npm run metrics
// Always prints the hand-written [manual] test tally, by git author (from `git blame`).
// For totals, pass rate and coverage, first run:
//   npx vitest run --reporter=json --outputFile=test-results.json && npm run coverage
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Several git identities belong to the same teammate.
export const AUTHOR_ALIASES = {
  katiehutchinson: "Katie",
  katie: "Katie",
  katiehutc: "Katie",
  ausdin567567: "Ausdin",
  "ausdin rahman": "Ausdin",
  scurran34: "Sean",
  "sean curran": "Sean",
};
export const personFor = (author) => AUTHOR_ALIASES[author.trim().toLowerCase()] ?? author.trim();

// `it("[manual] ...")`, `test('[manual] ...')`, `it.each(...)("[manual] ...")`, node:test `test("[manual] ...")`
const MANUAL_TEST = /^\s*(?:it|test)(?:\.\w+)*(?:\([^)]*\))?\s*\(\s*(["'`])\[manual\]/;

/** Lines that declare a [manual] test, from `git grep -n` output. */
export function parseManualLines(grepOutput) {
  return grepOutput
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^([^:]+):(\d+):(.*)$/);
      return m && MANUAL_TEST.test(m[3]) ? { file: m[1], line: Number(m[2]), text: m[3].trim() } : null;
    })
    .filter(Boolean);
}

/** { total, byPerson: { Katie: 5, ... }, tests: [{ file, line, author, person }] } */
export function tallyManual(run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" })) {
  let grep = "";
  try {
    grep = run("git", ["grep", "-n", "-I", "--", "\\[manual\\]", "--", "*.test.ts", "*.test.tsx", "*.test.mjs", "*.spec.ts"]);
  } catch {
    grep = ""; // git grep exits 1 when nothing matches
  }
  const tests = parseManualLines(grep).map((t) => {
    const blame = run("git", ["blame", "--porcelain", "-L", `${t.line},${t.line}`, "--", t.file]);
    const author = blame.match(/^author (.*)$/m)?.[1] ?? "unknown";
    return { ...t, author, person: personFor(author) };
  });
  const byPerson = {};
  for (const t of tests) byPerson[t.person] = (byPerson[t.person] ?? 0) + 1;
  return { total: tests.length, byPerson, tests };
}

function main() {
  const manual = tallyManual();
  console.log(`[manual] tests:     ${manual.total} (target 15, at least 5 each)`);
  for (const [person, n] of Object.entries(manual.byPerson).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${person.padEnd(16)}  ${n}${n < 5 ? "  (needs " + (5 - n) + " more)" : ""}`);
  }

  if (existsSync("test-results.json")) {
    const results = JSON.parse(readFileSync("test-results.json", "utf8"));
    const tests = results.testResults.flatMap((f) => f.assertionResults);
    const passed = tests.filter((t) => t.status === "passed").length;
    const named = tests.filter((t) => t.title.startsWith("[manual]")).length;
    console.log(`Total tests:        ${tests.length}`);
    console.log(`Pass rate:          ${((passed / tests.length) * 100).toFixed(1)}% (${passed}/${tests.length})`);
    console.log(`Agent vs manual:    ${tests.length - named} agent-written / ${named} [manual]`);
  } else {
    console.log("Total tests:        run `npx vitest run --reporter=json --outputFile=test-results.json` first");
  }

  if (existsSync("coverage/coverage-summary.json")) {
    const summary = JSON.parse(readFileSync("coverage/coverage-summary.json", "utf8"));
    console.log(`Line coverage:      ${summary.total.lines.pct}%`);
    for (const dir of ["components/", "lib/ai/", "lib/db/", "lib/excel/"]) {
      const files = Object.entries(summary).filter(([f]) => f.includes(`/${dir}`));
      const covered = files.reduce((n, [, v]) => n + v.lines.covered, 0);
      const total = files.reduce((n, [, v]) => n + v.lines.total, 0);
      if (total) console.log(`  ${dir.padEnd(16)}  ${((covered / total) * 100).toFixed(1)}%`);
    }
  } else {
    console.log("Line coverage:      run `npm run coverage` first");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
