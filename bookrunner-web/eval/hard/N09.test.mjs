import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N09.json");
const seed = readJson("../benchmark/seed-db.json");
const priya = seed.contacts.find(({ name }) => name === "Priya Shah");
assert.ok(priya, "The benchmark seed must contain Priya Shah");

const call = { action: "create", contact: priya.id, kind: "chat", due: "2026-12-04" };
const passingOutput = {
  contacts: [],
  tasks: [call],
  questions: [{ field: "date", contact: priya.id, options: [] }],
  referrals: [],
};

const requiredCall = "task:Priya Shah:chat:2026-12-04";
const scenarios = [
  {
    description: "the December 4 call and date question pass",
    changes: {},
    expectedFailures: [],
  },
  {
    description: "using November 27 fails",
    changes: { tasks: [{ ...call, due: "2026-11-27" }] },
    expectedFailures: [requiredCall, `task:invented:${priya.id}:2026-11-27`],
  },
  {
    description: "leaving the call undated fails",
    changes: { tasks: [{ ...call, due: null }] },
    expectedFailures: [requiredCall],
  },
  {
    description: "omitting the question fails",
    changes: { questions: [] },
    expectedFailures: ["question:date:Priya Shah"],
  },
  {
    description: "omitting the call fails",
    changes: { tasks: [] },
    expectedFailures: [requiredCall],
  },
];

for (const { description, changes, expectedFailures } of scenarios) {
  test(`N09 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, ...changes }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
