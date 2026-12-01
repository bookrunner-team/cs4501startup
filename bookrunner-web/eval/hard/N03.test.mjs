import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N03.json");
const seed = readJson("../benchmark/seed-db.json");
// Marcus's entry from lib/fakes/seed.ts, mapped to the benchmark contact fields.
const marcusWebb = {
  id: "c-n03-marcus-webb",
  name: "Marcus Webb",
  title: "VP",
  firmId: "moelis",
  group: "TMT",
  city: "Los Angeles",
  stage: "chat_booked",
};
seed.contacts.push(marcusWebb);

test("N03 starts with exactly one Marcus Webb and a unique contact ID", () => {
  assert.equal(seed.contacts.filter(({ name }) => name === "Marcus Webb").length, 1);
  assert.equal(new Set(seed.contacts.map(({ id }) => id)).size, seed.contacts.length);
});

const passingOutput = {
  contacts: [],
  tasks: [{ action: "create", contact: marcusWebb.id, kind: "chat", due: "2026-10-22" }],
  questions: [{ field: "match", contact: marcusWebb.id, options: ["Marcus Webb"] }],
  referrals: [],
};

const requiredTaskCheck = "task:Marcus Webb:chat:2026-10-22";
const requiredQuestionCheck = "question:match:Marcus Webb";

const scenarios = [
  {
    description: "asking about Marcus Webb and including the October 22 call passes",
    changes: {},
    expectedFailures: [],
  },
  {
    description: "omitting the match question fails",
    changes: { questions: [] },
    expectedFailures: [requiredQuestionCheck],
  },
  {
    description: "offering only an unrelated person fails",
    changes: { questions: [{ ...passingOutput.questions[0], options: ["Kathryn Velloran"] }] },
    expectedFailures: [requiredQuestionCheck, "questions:no-extra"],
  },
  {
    description: "changing the call date to October 23 fails",
    changes: { tasks: [{ ...passingOutput.tasks[0], due: "2026-10-23" }] },
    expectedFailures: [requiredTaskCheck, `task:invented:${marcusWebb.id}:2026-10-23`],
  },
  {
    description: "omitting the call fails",
    changes: { tasks: [] },
    expectedFailures: [requiredTaskCheck],
  },
];

for (const { description, changes, expectedFailures } of scenarios) {
  test(`N03 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, ...changes }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
