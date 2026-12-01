import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N02.json");
const seed = readJson("../benchmark/seed-db.json");
// Ben's entry from lib/fakes/seed.ts, mapped to the benchmark contact fields.
const benKim = {
  id: "c-n02-ben-kim",
  name: "Ben Kim",
  title: "Analyst",
  firmId: "cvp",
  group: "M&A",
  city: "New York",
  stage: "chatted",
};
seed.contacts.push(benKim);

test("N02 starts with exactly one Ben Kim and zero Benjamin Kims", () => {
  assert.equal(seed.contacts.filter(({ name }) => name === "Ben Kim").length, 1);
  assert.equal(seed.contacts.filter(({ name }) => name === "Benjamin Kim").length, 0);
  assert.equal(new Set(seed.contacts.map(({ id }) => id)).size, seed.contacts.length);
});

const scenarios = [
  {
    description: "asking whether Benjamin Kim is Ben Kim passes",
    contacts: [],
    questions: [{ field: "match", contact: benKim.id, options: ["Ben Kim", "Someone new"] }],
    expectedFailures: [],
  },
  {
    description: "silently merging Benjamin Kim into Ben Kim fails",
    contacts: [{ action: "update", match: benKim.id, name: "Benjamin Kim" }],
    questions: [],
    expectedFailures: ["question:match:Ben Kim", `contact:extra:${benKim.id}`],
  },
  {
    description: "silently creating Benjamin Kim fails",
    contacts: [{ action: "create", name: "Benjamin Kim" }],
    questions: [],
    expectedFailures: ["question:match:Ben Kim", "contact:extra:Benjamin Kim"],
  },
  {
    description: "asking a match question that offers only an unrelated person fails",
    contacts: [],
    questions: [{ field: "match", contact: benKim.id, options: ["Kathryn Velloran"] }],
    expectedFailures: ["question:match:Ben Kim", "questions:no-extra"],
  },
];

for (const { description, contacts, questions, expectedFailures } of scenarios) {
  test(`N02 ${description}`, () => {
    const result = scoreCase(fixture, { contacts, tasks: [], questions, referrals: [] }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
