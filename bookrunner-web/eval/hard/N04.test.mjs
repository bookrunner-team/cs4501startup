import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N04.json");
const seed = readJson("../benchmark/seed-db.json");

const closeJordan = { action: "close", id: "t-priya-jordan" };
const closeLauren = { action: "close", id: "t-lauren-fu" };
const passingOutput = {
  contacts: [],
  tasks: [closeJordan],
  questions: [],
  referrals: [],
};

const scenarios = [
  {
    description: "closing only the existing Jordan reach-out passes",
    tasks: passingOutput.tasks,
    expectedFailures: [],
  },
  {
    description: "omitting the closure fails",
    tasks: [],
    expectedFailures: ["tasks:closed"],
  },
  {
    description: "closing only Lauren's task fails",
    tasks: [closeLauren],
    expectedFailures: ["tasks:closed"],
  },
  {
    description: "closing both tasks fails",
    tasks: [closeJordan, closeLauren],
    expectedFailures: ["tasks:closed"],
  },
  {
    description: "creating a dated reach-out instead of closing the original fails",
    tasks: [{ action: "create", contact: "c-jordan", kind: "reach_out", due: "2026-10-23" }],
    expectedFailures: ["task:invented:c-jordan:2026-10-23", "tasks:closed"],
  },
];

for (const { description, tasks, expectedFailures } of scenarios) {
  test(`N04 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, tasks }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
