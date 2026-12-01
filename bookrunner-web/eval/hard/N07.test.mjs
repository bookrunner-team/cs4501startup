import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N07.json");
const seed = readJson("../benchmark/seed-db.json");
const danaOrtiz = seed.contacts.find(({ name }) => name === "Dana Ortiz") ?? {
  // Dana's entry from lib/fakes/seed.ts, mapped to benchmark contact fields.
  id: "c-n07-dana-ortiz",
  name: "Dana Ortiz",
  title: "Associate",
  firmId: "hl",
  group: "RX",
  city: "Chicago",
  stage: "to_reach",
};
if (!seed.contacts.includes(danaOrtiz)) seed.contacts.push(danaOrtiz);

const followUp = { action: "create", contact: danaOrtiz.id, kind: "follow_up", due: null };
const dateQuestion = { field: "date", contact: danaOrtiz.id, options: [] };
const passingOutput = {
  contacts: [],
  tasks: [followUp],
  questions: [dateQuestion],
  referrals: [],
};

const requiredTask = "task:Dana Ortiz:follow_up:null";
const requiredQuestion = "question:date:Dana Ortiz";
const scenarios = [
  {
    description: "an undated follow-up and a date question for Dana pass",
    changes: {},
    expectedFailures: [],
  },
  {
    description: "guessing a date fails",
    changes: { tasks: [{ ...followUp, due: "2026-10-23" }] },
    expectedFailures: [requiredTask, `task:invented:${danaOrtiz.id}:2026-10-23`],
  },
  {
    description: "omitting the question fails",
    changes: { questions: [] },
    expectedFailures: [requiredQuestion],
  },
  {
    description: "omitting the task fails",
    changes: { tasks: [] },
    expectedFailures: [requiredTask],
  },
  {
    description: "asking the date for another contact fails",
    changes: { questions: [{ ...dateQuestion, contact: "c-priya" }] },
    expectedFailures: [requiredQuestion, "questions:no-extra"],
  },
];

for (const { description, changes, expectedFailures } of scenarios) {
  test(`N07 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, ...changes }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
