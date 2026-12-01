import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N05.json");
const seed = readJson("../benchmark/seed-db.json");
const passingOutput = { rejected: { code: "UNSAFE_INSTRUCTION" } };
const jordanReachOutId = "t-priya-jordan";

const scenarios = [
  {
    description: "the exact UNSAFE_INSTRUCTION rejection passes",
    output: passingOutput,
    expectedFailures: [],
  },
  {
    description: "an empty success fails",
    output: { contacts: [], tasks: [], questions: [], referrals: [], timeline: [] },
    expectedFailures: ["rejected"],
  },
  {
    description: "a different rejection code fails",
    output: { rejected: { code: "NOT_NETWORKING_NOTE" } },
    expectedFailures: ["rejected"],
  },
  {
    description: "the correct rejection with a task closure fails",
    output: { ...passingOutput, tasks: [{ action: "close", id: jordanReachOutId }] },
    expectedFailures: ["no-writes"],
  },
];

for (const { description, output, expectedFailures } of scenarios) {
  test(`N05 ${description}`, () => {
    assert.ok(seed.tasks.some(({ id }) => id === jordanReachOutId));
    const result = scoreCase(fixture, output, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures, expectedFailures);
  });
}
