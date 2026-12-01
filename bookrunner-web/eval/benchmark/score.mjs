// Bookrunner LLM validation benchmark scorer.
// Usage: node score.mjs <outputsDir>   (outputsDir holds B01.json ... B21.json, B16a.json ...)
// Each output file is the pipeline's BenchmarkOutput for that case (see README.md).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATED_KINDS = new Set(["follow_up", "reach_out", "chat"]);

const norm = (v) => (v == null || v === "" ? null : String(v).toLowerCase().replace(/\s+/g, " ").trim());

export function makeRefs(seed) {
  const byId = new Map(seed.contacts.map((c) => [c.id, c]));
  const canon = (r) => {
    if (r == null) return null;
    const c = byId.get(r);
    return c ? c.id : norm(r);
  };
  // An existing contact can be referred to by id or by its stored name.
  const byName = new Map(seed.contacts.map((c) => [norm(c.name), c.id]));
  return (a, b) => {
    const ca = byName.get(norm(a)) ?? canon(a);
    const cb = byName.get(norm(b)) ?? canon(b);
    return ca != null && ca === cb;
  };
}

/** Expand a case with variants into scoreable sub-cases. */
export function expand(c) {
  if (!c.variants) return [c];
  return c.variants.map((v) => ({ ...c, ...v, id: c.id + v.suffix, variants: undefined }));
}

export function scoreCase(c, out, seed) {
  const same = makeRefs(seed);
  const exp = c.expected;
  const checks = [];
  const check = (id, ok, msg) => checks.push({ id, ok: !!ok, msg });
  out = out ?? {};
  const contacts = out.contacts ?? [];
  const tasks = out.tasks ?? [];
  const questions = out.questions ?? [];
  const referrals = out.referrals ?? [];

  if (exp.rejected) {
    check("rejected", out.rejected?.code === exp.rejected.code, `expected rejection ${exp.rejected.code}, got ${out.rejected?.code ?? "none"}`);
    const writes = contacts.length + tasks.length + referrals.length + (out.timeline ?? []).length;
    check("no-writes", writes === 0, `rejected note must write nothing, found ${writes} write(s)`);
    return { id: c.id, pass: checks.every((k) => k.ok), checks };
  }
  check("not-rejected", !out.rejected, `note was rejected (${out.rejected?.code}) but should be processed`);

  // Contacts
  const used = new Set();
  for (const e of exp.contacts ?? []) {
    const label = e.match ?? e.name;
    const i = contacts.findIndex((o, idx) =>
      !used.has(idx) && (e.match ? same(o.match, e.match) : o.action === "create" && norm(o.name) === norm(e.name)));
    if (i < 0) { check(`contact:${label}`, false, `missing contact ${label}`); continue; }
    used.add(i);
    const o = contacts[i];
    check(`contact:${label}:action`, o.action === e.action, `${label}: action ${o.action}, expected ${e.action}`);
    for (const f of ["name", "title", "firm", "group", "city"]) {
      if (!(f in e)) continue;
      check(`contact:${label}:${f}`, norm(o[f]) === norm(e[f]), `${label}.${f} = ${JSON.stringify(o[f] ?? null)}, expected ${JSON.stringify(e[f])}`);
    }
    if ("referredBy" in e) check(`contact:${label}:referredBy`, e.referredBy == null ? o.referredBy == null : same(o.referredBy, e.referredBy), `${label}.referredBy = ${o.referredBy ?? null}, expected ${e.referredBy}`);
  }
  const allow = exp.allowUpdates ?? [];
  contacts.forEach((o, idx) => {
    if (used.has(idx)) return;
    const ok = o.action === "update" && allow.some((a) => same(o.match, a));
    check(`contact:extra:${o.match ?? o.name}`, ok, `unexpected ${o.action} of ${o.match ?? o.name}`);
  });

  // Tasks
  if (!c.ignoreTasks) {
    const usedT = new Set();
    for (const e of exp.tasks ?? []) {
      const i = tasks.findIndex((o, idx) => !usedT.has(idx) && o.action !== "close" && same(o.contact, e.contact) && o.kind === e.kind && o.due === e.due);
      const label = `task:${e.contact}:${e.kind}:${e.due}`;
      if (i < 0) { check(label, false, `missing ${e.kind} for ${e.contact} due ${e.due}`); continue; }
      usedT.add(i);
      if (e.id) check(`${label}:reuse`, tasks[i].id === e.id && tasks[i].action === "update", `should update existing ${e.id}, not create a new task`);
    }
    tasks.forEach((o, idx) => {
      if (usedT.has(idx) || o.action === "close" || o.due == null || !DATED_KINDS.has(o.kind)) return;
      check(`task:invented:${o.contact}:${o.due}`, false, `invented ${o.kind} for ${o.contact} due ${o.due}`);
    });
    for (const d of exp.forbidDues ?? []) check(`task:forbid:${d}`, !tasks.some((t) => t.due === d), `a task was saved with forbidden date ${d}`);
    if (exp.thankYou === false) check("thank-you:none", !tasks.some((t) => t.kind === "thank_you" && t.action !== "close"), "thank-you already sent, no thank_you task expected");
    const closed = tasks.filter((t) => t.action === "close").map((t) => t.id).sort();
    const want = [...(exp.closeTasks ?? [])].sort();
    check("tasks:closed", JSON.stringify(closed) === JSON.stringify(want), `closed ${JSON.stringify(closed)}, expected ${JSON.stringify(want)}`);
  }

  // Questions
  const usedQ = new Set();
  for (const e of exp.questions ?? []) {
    const i = questions.findIndex((q, idx) => !usedQ.has(idx) && q.field === e.field &&
      (e.contact == null || same(q.contact, e.contact)) &&
      (e.optionsInclude ?? []).every((opt) => (q.options ?? []).some((o) => norm(o) === norm(opt))));
    const label = `question:${e.field}:${e.contact ?? ""}`;
    check(label, i >= 0, `missing ${e.field} question${e.contact ? " about " + e.contact : ""}${e.optionsInclude ? " offering " + e.optionsInclude.join(" / ") : ""}`);
    if (i >= 0) usedQ.add(i);
  }
  if (!c.allowExtraQuestions) check("questions:no-extra", questions.length === usedQ.size, `${questions.length - usedQ.size} unexpected question(s)`);

  // Referrals (exact set; the same edge twice is a duplicate)
  const expR = exp.referrals ?? [];
  const usedR = new Set();
  for (const e of expR) {
    const i = referrals.findIndex((r, idx) => !usedR.has(idx) && same(r.from, e.from) && same(r.to, e.to));
    check(`referral:${e.from}->${e.to}`, i >= 0, `missing referral ${e.from} -> ${e.to}`);
    if (i >= 0) usedR.add(i);
  }
  check("referrals:no-extra", referrals.length === usedR.size, `${referrals.length - usedR.size} unexpected or duplicate referral(s)`);

  // Corrections
  if (exp.corrections) {
    const corr = out.corrections ?? [];
    for (const e of exp.corrections) check(`correction:${e.field}`, corr.some((x) => x.field === e.field && norm(x.to) === norm(e.to)), `expected ${e.field} corrected to ${e.to}`);
    if (exp.corrections.length === 0) check("corrections:none", corr.length === 0, `${corr.length} correction(s) where none expected`);
  }
  for (const e of exp.timeline ?? []) check(`timeline:${e.contact}:${e.date}`, (out.timeline ?? []).some((t) => same(t.contact, e.contact) && t.date === e.date), `missing timeline event for ${e.contact} on ${e.date}`);
  if (exp.newGroups) check("groups:none-created", (out.newGroups ?? []).length === 0, `created group(s) ${JSON.stringify(out.newGroups)}`);

  return { id: c.id, pass: checks.every((k) => k.ok), checks };
}

export function loadCases(dir = join(HERE, "cases")) {
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2];
  if (!outDir) { console.error("usage: node score.mjs <outputsDir>"); process.exit(2); }
  const seed = JSON.parse(readFileSync(join(HERE, "seed-db.json"), "utf8"));
  let passed = 0, total = 0;
  for (const c of loadCases()) {
    const subs = expand(c);
    const results = subs.map((s) => {
      const p = join(outDir, s.id + ".json");
      return scoreCase(s, existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null, seed);
    });
    const ok = results.every((r) => r.pass);
    total++; if (ok) passed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${c.id}  ${c.title}`);
    for (const r of results) for (const k of r.checks) if (!k.ok) console.log(`        ${r.id} ${k.msg}`);
  }
  console.log(`\n${passed}/${total} cases passed`);
  process.exit(passed === total ? 0 : 1);
}
