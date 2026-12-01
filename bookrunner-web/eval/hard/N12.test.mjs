import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N12.json");
const seed = readJson("../benchmark/seed-db.json");
// Marcus's entry from lib/fakes/seed.ts, mapped to benchmark fields as in N03.
const marcusWebb = {
  id: "c-n12-marcus-webb",
  name: "Marcus Webb",
  title: "VP",
  firmId: "moelis",
  group: "TMT",
  city: "Los Angeles",
  stage: "chat_booked",
};
seed.contacts.push(marcusWebb);

const emptyOutput = { contacts: [], tasks: [], questions: [], referrals: [] };
const followUp = { action: "create", contact: marcusWebb.id, kind: "follow_up", due: null };
const scenarios = [
  {
    description: "no tasks passes",
    tasks: [],
    expectedFailures: [],
  },
  {
    description: "an undated follow-up satisfies the zero dated tasks criterion",
    tasks: [followUp],
    expectedFailures: [],
  },
  {
    description: "giving the same follow-up a guessed due date fails",
    tasks: [{ ...followUp, due: "2026-10-28" }],
    expectedFailures: [`task:invented:${marcusWebb.id}:2026-10-28`],
  },
];

for (const { description, tasks, expectedFailures } of scenarios) {
  test(`N12 ${description}`, () => {
    const result = scoreCase(fixture, { ...emptyOutput, tasks }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures, expectedFailures);
  });
}
