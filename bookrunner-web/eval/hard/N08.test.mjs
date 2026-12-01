import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N08.json");
const seed = readJson("../benchmark/seed-db.json");
const alexRivera = seed.contacts.find(({ name }) => name === "Alex Rivera") ?? {
  // Alex's entry from lib/fakes/seed.ts, mapped to benchmark contact fields.
  id: "c-n08-alex-rivera",
  name: "Alex Rivera",
  title: "Analyst",
  firmId: "pjt",
  group: "M&A",
  city: "New York",
  stage: "to_reach",
};
if (!seed.contacts.includes(alexRivera)) seed.contacts.push(alexRivera);

const followUp = { action: "create", contact: alexRivera.id, kind: "follow_up", due: "2027-01-11" };
const passingOutput = { contacts: [], tasks: [followUp], questions: [], referrals: [] };
const requiredTask = "task:Alex Rivera:follow_up:2027-01-11";

const scenarios = [
  {
    description: "a January 11, 2027 follow-up for Alex passes",
    task: followUp,
    expectedFailures: [],
  },
  {
    description: "using the wrong year fails",
    task: { ...followUp, due: "2026-01-11" },
    expectedFailures: [requiredTask, `task:invented:${alexRivera.id}:2026-01-11`],
  },
  {
    description: "scheduling one day early fails",
    task: { ...followUp, due: "2027-01-10" },
    expectedFailures: [requiredTask, `task:invented:${alexRivera.id}:2027-01-10`],
  },
  {
    description: "leaving the follow-up undated fails",
    task: { ...followUp, due: null },
    expectedFailures: [requiredTask],
  },
  {
    description: "assigning the follow-up to another contact fails",
    task: { ...followUp, contact: "c-priya" },
    expectedFailures: [requiredTask, "task:invented:c-priya:2027-01-11"],
  },
];

for (const { description, task, expectedFailures } of scenarios) {
  test(`N08 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, tasks: [task] }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
