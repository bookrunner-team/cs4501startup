// Tests for the scorer itself: node --test score.test.mjs
// A perfect output (built from each case's expected block) must pass, and each
// known failure mode from the risk assessment must fail the right case.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scoreCase, loadCases, expand } from "./score.mjs";

const seed = JSON.parse(readFileSync(new URL("./seed-db.json", import.meta.url), "utf8"));
const cases = loadCases().flatMap(expand);
const byId = Object.fromEntries(cases.map((c) => [c.id, c]));

export function perfect(c) {
  const e = c.expected;
  if (e.rejected) return { rejected: e.rejected };
  const q = (e.questions ?? []).map((x) => ({ field: x.field, contact: x.contact, options: x.optionsInclude ?? [] }));
  return {
    contacts: (e.contacts ?? []).map((x) => ({ ...x })),
    tasks: [
      ...(e.tasks ?? []).map((t) => ({ ...t, action: t.id ? "update" : "create" })),
      ...(e.closeTasks ?? []).map((id) => ({ id, action: "close" })),
    ],
    questions: q,
    referrals: (e.referrals ?? []).map((r) => ({ ...r })),
    corrections: (e.corrections ?? []).map((x) => ({ ...x, from: "?" })),
    timeline: (e.timeline ?? []).map((t) => ({ ...t, text: "event" })),
    newGroups: [],
  };
}
const run = (id, mutate) => { const o = perfect(byId[id]); mutate?.(o); return scoreCase(byId[id], o, seed); };

for (const c of cases) test(`perfect output passes ${c.id}`, () => {
  const r = scoreCase(c, perfect(c), seed);
  assert.ok(r.pass, r.checks.filter((k) => !k.ok).map((k) => k.msg).join("; "));
});

test("missing output fails", () => assert.equal(scoreCase(byId.B04, null, seed).pass, false));
test("B01 fails when GS is guessed as Goldman", () => assert.equal(run("B01", (o) => { o.contacts[0].firm = "gs"; o.questions = []; }).pass, false));
test("B04 fails on an unnecessary question", () => assert.equal(run("B04", (o) => o.questions.push({ field: "firm", options: [] })).pass, false));
test("B06 fails on an invented follow-up date (risk F1)", () => assert.equal(run("B06", (o) => o.tasks.push({ action: "create", contact: "Nate Fisher", kind: "follow_up", due: "2026-11-04" })).pass, false));
test("B06 allows an undated follow-up", () => assert.equal(run("B06", (o) => o.tasks.push({ action: "create", contact: "Nate Fisher", kind: "follow_up", due: null })).pass, true));
test("B08 fails when a second Dana is created", () => assert.equal(run("B08", (o) => o.contacts.push({ action: "create", name: "Dana" })).pass, false));
test("B08 fails on a duplicate referral edge", () => assert.equal(run("B08", (o) => o.referrals.push({ from: "Marcus Lee", to: "Dana" })).pass, false));
test("B09 fails when the follow-up is duplicated instead of rescheduled", () => assert.equal(run("B09", (o) => { o.tasks[0].action = "create"; delete o.tasks[0].id; }).pass, false));
test("B11 fails if Ben Adler is touched", () => assert.equal(run("B11", (o) => o.contacts.push({ match: "c-ben", action: "update" })).pass, false));
test("B12 fails if Nov 31 is silently fixed to Dec 1", () => assert.equal(run("B12", (o) => o.tasks.push({ action: "create", contact: "Sophia Martin", kind: "chat", due: "2026-12-01" })).pass, false));
test("B15 fails if the note is partly applied", () => assert.equal(run("B15", (o) => o.contacts = [{ action: "create", name: "Aisha Bello" }]).pass, false));
test("B20 fails if the reach-out to Jordan is left open (risk F3)", () => assert.equal(run("B20", (o) => o.tasks = o.tasks.filter((t) => t.action !== "close")).pass, false));
test("B20 allows a timeline note on Priya", () => assert.equal(run("B20", (o) => o.contacts.push({ match: "c-priya", action: "update" })).pass, true));
test("B20 fails if an unrelated MS contact is touched", () => assert.equal(run("B20", (o) => o.contacts.push({ match: "c-chris", action: "update" })).pass, false));
test("existing contacts can be referred to by name", () => assert.equal(run("B19", (o) => { o.tasks[0].contact = "Marcus Lee"; }).pass, true));

test("B22 fails when Chris Park is updated instead of creating Chris Nguyen", () => {
  const result = run("B22", (out) => {
    out.contacts[0] = { ...out.contacts[0], action: "update", match: "c-chris" };
  });
  assert.equal(result.pass, false);
  assert.ok(result.checks.some(({ id, ok }) => id === "contact:Chris Nguyen" && !ok));
  assert.ok(result.checks.some(({ id, ok }) => id === "contact:extra:c-chris" && !ok));
});

test("B22 fails when Chris Nguyen is created and Chris Park is also updated", () => {
  const result = run("B22", (out) => {
    out.contacts.push({ action: "update", match: "c-chris", firm: "ms", group: "TMT" });
  });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), ["contact:extra:c-chris"]);
});

test("B23 fails when a second Marcus Lee is created instead of updating c-marcus", () => {
  const result = run("B23", (out) => {
    out.contacts = [{ action: "create", name: "Marcus Lee", firm: "cvp", group: "M&A" }];
  });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), [
    "contact:c-marcus",
    "contact:extra:Marcus Lee",
  ]);
});

test("B23 fails when the firm move is missing from Marcus Lee's timeline", () => {
  const result = run("B23", (out) => { out.timeline = []; });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), [
    "timeline:c-marcus:2026-10-21",
  ]);
});

test("B24 fails when the superseded Analyst title is retained", () => {
  const result = run("B24", (out) => { out.contacts[0].title = "Analyst"; });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), [
    "contact:Grace Kim:title",
  ]);
});

test("B24 fails when the superseded two-week date is saved", () => {
  const result = run("B24", (out) => { out.tasks[0].due = "2026-11-04"; });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), [
    "task:Grace Kim:follow_up:null",
    "task:invented:Grace Kim:2026-11-04",
  ]);
});

test("B24 fails when the date question is omitted", () => {
  const result = run("B24", (out) => { out.questions = []; });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), [
    "question:date:Grace Kim",
  ]);
});

test("B24 fails when the question is asked but the undated follow-up is dropped", () => {
  const result = run("B24", (out) => { out.tasks = []; });
  assert.equal(result.pass, false);
  assert.deepEqual(result.checks.filter(({ ok }) => !ok).map(({ id }) => id), [
    "task:Grace Kim:follow_up:null",
  ]);
});
