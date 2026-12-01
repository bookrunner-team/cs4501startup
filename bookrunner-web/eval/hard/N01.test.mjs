import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N01.json");
const seed = readJson("../benchmark/seed-db.json");
// Sarah's entry from lib/fakes/seed.ts, mapped to the benchmark contact fields.
const sarahChen = {
  id: "c-n01-sarah-chen",
  name: "Sarah Chen",
  title: "Analyst",
  firmId: "evr",
  group: "M&A",
  city: "New York",
  stage: "chatted",
};
seed.contacts.push(sarahChen);

test("N01 starts with exactly one Sarah Chen and zero Sarah Kims", () => {
  assert.ok(seed.firms.find(({ id }) => id === "jpm")?.groups.includes("DCM"));
  assert.equal(seed.contacts.filter(({ name }) => name === "Sarah Chen").length, 1);
  assert.equal(seed.contacts.filter(({ name }) => name === "Sarah Kim").length, 0);
  assert.equal(new Set(seed.contacts.map(({ id }) => id)).size, seed.contacts.length);
});

const createSarahKim = {
  action: "create", name: "Sarah Kim", firm: "jpm", group: "DCM", referredBy: null,
};
const updateSarahChen = {
  ...createSarahKim, action: "update", match: sarahChen.id,
};

const scenarios = [
  ["creating Sarah Kim at JPM DCM passes", [createSarahKim], []],
  ["updating Sarah Chen instead fails", [updateSarahChen], [
    "contact:Sarah Kim",
    `contact:extra:${sarahChen.id}`,
  ]],
  ["creating Sarah Kim and also updating Sarah Chen fails", [createSarahKim, {
    action: "update", match: sarahChen.id, firm: "jpm", group: "DCM",
  }], [`contact:extra:${sarahChen.id}`]],
];

for (const [description, contacts, expectedFailures] of scenarios) {
  test(`N01 ${description}`, () => {
    const result = scoreCase(fixture, { contacts, tasks: [], questions: [], referrals: [] }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), expectedFailures);
  });
}
