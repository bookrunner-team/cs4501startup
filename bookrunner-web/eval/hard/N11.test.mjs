import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreCase } from "../benchmark/score.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const fixture = readJson("./N11.json");
const seed = readJson("../benchmark/seed-db.json");
// Contacts and introduction from lib/fakes/seed.ts, mapped to benchmark fields.
const jordanLee = {
  id: "c-n11-jordan-lee",
  name: "Jordan Lee",
  title: "Associate",
  firmId: "laz",
  group: "RX",
  city: "New York",
  stage: "introduced_you",
};
const sarahChen = {
  id: "c-n11-sarah-chen",
  name: "Sarah Chen",
  title: "Analyst",
  firmId: "evr",
  group: "M&A",
  city: "New York",
  stage: "chatted",
  referredBy: jordanLee.id,
};
seed.contacts.push(jordanLee, sarahChen);

test("N11 starts with Jordan Lee as Sarah's sole introducer and preserves benchmark Jordan", () => {
  const contactsById = new Map(seed.contacts.map((contact) => [contact.id, contact]));
  assert.equal(contactsById.size, seed.contacts.length);
  assert.equal(contactsById.get(sarahChen.id).referredBy, jordanLee.id);
  assert.equal(contactsById.get(jordanLee.id).referredBy, undefined);
  assert.equal(contactsById.get("c-jordan").name, "Jordan");
  assert.equal(contactsById.get("c-jordan").referredBy, "c-priya");
});

const question = {
  field: "other",
  contact: jordanLee.id,
  options: ["Jordan introduced Sarah", "Sarah introduced Jordan"],
};
const passingOutput = { contacts: [], tasks: [], questions: [question], referrals: [] };

const scenarios = [
  ["asking about both directions with no writes passes", {}, []],
  ["omitting the question fails", { questions: [] }, ["question:other:"]],
  ["dropping one required option fails", {
    questions: [{ ...question, options: ["Jordan introduced Sarah"] }],
  }, ["question:other:", "questions:no-extra"]],
  ["adding the reverse referral fails", {
    referrals: [{ from: sarahChen.id, to: jordanLee.id }],
  }, ["referrals:no-extra"]],
  ["setting Sarah as Jordan Lee's referrer fails", {
    contacts: [{ action: "update", match: jordanLee.id, referredBy: sarahChen.id }],
  }, [`contact:extra:${jordanLee.id}`]],
];

for (const [description, changes, expectedFailures] of scenarios) {
  test(`N11 ${description}`, () => {
    const result = scoreCase(fixture, { ...passingOutput, ...changes }, seed);
    assert.equal(result.pass, expectedFailures.length === 0);
    const failures = result.checks.filter(({ ok }) => !ok).map(({ id }) => id);
    assert.deepEqual(failures.sort(), expectedFailures.toSorted());
  });
}
