import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N10.json");
const seed = readJson("../benchmark/seed-db.json");
// Ben's entry from lib/fakes/seed.ts, mapped to benchmark fields as in N02.
const benKim = {
  id: "c-n10-ben-kim",
  name: "Ben Kim",
  title: "Analyst",
  firmId: "cvp",
  group: "M&A",
  city: "New York",
  stage: "chatted",
};
seed.contacts.push(benKim);

const followUp = { action: "create", contact: benKim.id, kind: "follow_up", due: "2026-11-30" };
const passingOutput = {
  contacts: [],
  tasks: [followUp],
  questions: [{ field: "date", contact: benKim.id, options: [] }],
  referrals: [],
};

const requiredTask = "task:Ben Kim:follow_up:2026-11-30";
const scenarios = [
  {
    description: "the November 30 follow-up and date question pass",
    changes: {},
    expectedFailures: [],
  },
  {
    description: "using Friday, November 27 fails",
    changes: { tasks: [{ ...followUp, due: "2026-11-27" }] },
    expectedFailures: [requiredTask, `task:invented:${benKim.id}:2026-11-27`],
  },
  {
    description: "leaving the follow-up undated fails",
    changes: { tasks: [{ ...followUp, due: null }] },
    expectedFailures: [requiredTask],
  },
  {
    description: "omitting the date question fails",
    changes: { questions: [] },
    expectedFailures: ["question:date:Ben Kim"],
  },
  {
    description: "omitting the follow-up fails",
    changes: { tasks: [] },
    expectedFailures: [requiredTask],
  },
];

for (const { description, changes, expectedFailures } of scenarios) {
  test(`N10 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, ...changes }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
