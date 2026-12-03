// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { createMemoryDb } from "../fakes/memory-db";
import { SAMPLE_PEER_TIPS } from "./sample-tips";
import { createPersistedDb } from "../db/persisted-db";
import { sqlTables } from "../db/sql-tables";
import { startTestDatabase } from "../db/test-db";
import { contributionsFrom } from "./contributions";
import { MIN_PEER_CONTRIBUTORS } from "../contracts";
import { tipsFromStats } from "./tips";
import { peerSharing } from "./sharing";

let tdb: Awaited<ReturnType<typeof startTestDatabase>>;
beforeAll(async () => {
  tdb = await startTestDatabase();
}, 60_000);

const dbFor = (userId: string) => createPersistedDb(sqlTables(tdb.runner, userId), userId, { seed: true });
const refresh = () => tdb.pg.query("select public.refresh_peer_stats()");

// A student whose data has a Lazard RX contact who came through an introduction.
async function student(opts: { sharing: boolean }) {
  const id = await tdb.addUser();
  const db = dbFor(id);
  await db.listPeople(); // seeds the 7 sample people: Jordan Lee is Lazard RX
  if (opts.sharing) await peerSharing(sqlTables(tdb.runner, id)).set(true);
  return { id, db };
}

async function lazardRxTip() {
  const db = dbFor(await tdb.addUser()); // any signed-in student sees the same totals
  await db.listPeople();
  return (await db.getPeerTips()).find((t) => t.topic === "Lazard RX");
}

describe("peer tips (Feature 12)", () => {
  it("sharing is off by default and writes no counts", async () => {
    const { id, db } = await student({ sharing: false });
    expect(await peerSharing(sqlTables(tdb.runner, id)).get()).toBe(false);
    await db.updateField((await db.listPeople())[0].id, "city", "Boston");
    const n = await tdb.asUser(id, async (q) => (await q("select count(*)::int as n from public.peer_contributions")).rows[0].n);
    expect(n).toBe(0);
  });

  it("peer › tips with fewer than 5 contributors are hidden", async () => {
    await tdb.pg.query("delete from public.peer_contributions");
    for (let i = 0; i < MIN_PEER_CONTRIBUTORS - 1; i++) await student({ sharing: true });
    await refresh();
    expect(await lazardRxTip()).toBeUndefined();

    await student({ sharing: true }); // the 5th
    await refresh();
    expect(await lazardRxTip()).toMatchObject({ topic: "Lazard RX", contributors: 5, sample: false });
  });

  it("peer › tips contain no names or note text", async () => {
    const { db } = await student({ sharing: true });
    const people = await db.listPeople();
    const notes = (await Promise.all(people.map((p) => db.getHistory(p.id)))).flatMap((h) => h.notes.map((n) => n.text));
    await refresh();
    const tips = JSON.stringify(await db.getPeerTips());
    expect(tips.length).toBeGreaterThan(2);
    for (const p of people) {
      for (const part of p.name.split(" ")) expect(tips, p.name).not.toContain(part);
    }
    for (const text of notes) expect(tips).not.toContain(text.slice(0, 20));
    // What's shared holds no names at all: only firm, group, intro yes/no, days.
    const columns = (await tdb.pg.query("select column_name from information_schema.columns where table_name = 'peer_contributions'")).rows.map((r) => (r as { column_name: string }).column_name).sort();
    expect(columns).toEqual(["came_through_intro", "created_at", "days_to_reply", "firm_id", "group_name", "id", "owner_id"]);
  });

  it("peer › opting out removes my counts", async () => {
    await tdb.pg.query("delete from public.peer_contributions");
    const students = [];
    for (let i = 0; i < MIN_PEER_CONTRIBUTORS; i++) students.push(await student({ sharing: true }));
    await refresh();
    expect(await lazardRxTip()).toMatchObject({ contributors: 5 });

    await peerSharing(sqlTables(tdb.runner, students[0].id)).set(false);
    const mine = await tdb.asUser(students[0].id, async (q) => (await q("select count(*)::int as n from public.peer_contributions")).rows[0].n);
    expect(mine).toBe(0); // gone right away
    await refresh();
    expect(await lazardRxTip()).toBeUndefined(); // and out of the totals at the next refresh
  });

  it("counts from students who didn't opt in are never used, even if rows exist", async () => {
    await tdb.pg.query("delete from public.peer_contributions");
    for (let i = 0; i < MIN_PEER_CONTRIBUTORS; i++) {
      const id = await tdb.addUser();
      // A leftover row with sharing off (or never set): the nightly job must skip it.
      await tdb.asUser(id, (q) => q("insert into public.peer_contributions (firm_id, group_name, came_through_intro) values ('laz', 'RX', true)"));
      if (i % 2) await tdb.asUser(id, (q) => q("insert into public.peer_settings (sharing) values (false)"));
    }
    await refresh();
    expect(await lazardRxTip()).toBeUndefined();
  });

  it("peer › sample tips are marked as samples and carry no contributor count", async () => {
    const tips = await createMemoryDb().getPeerTips();
    expect(tips.length).toBe(4);
    for (const t of tips) {
      expect(t.sample).toBe(true);
      expect(t.contributors).toBe(0);
    }
    expect(SAMPLE_PEER_TIPS.every((t) => t.sample)).toBe(true);
  });

  it("students can read the totals but not each other's counts, and can't run the nightly job", async () => {
    const a = await student({ sharing: true });
    const b = await student({ sharing: true });
    const seenByB = await tdb.asUser(b.id, async (q) => (await q("select count(*)::int as n from public.peer_contributions")).rows[0].n as number);
    const bOwn = await tdb.asUser(b.id, async (q) => (await q("select count(*)::int as n from public.peer_contributions where owner_id = $1", [b.id])).rows[0].n as number);
    expect(seenByB).toBe(bOwn); // only B's own rows
    expect(bOwn).toBeGreaterThan(0);
    void a;
    await expect(tdb.asUser(b.id, (q) => q("select public.refresh_peer_stats()"))).rejects.toThrow(/permission denied/);
    await expect(tdb.asUser(b.id, (q) => q("select * from public.peer_stats"))).resolves.toBeDefined();
  });
});

describe("what is shared", () => {
  it("one row per contact at a built-in firm: firm, group, intro yes or no, days to a chat", () => {
    const rows = contributionsFrom(
      [
        { id: "p1", firmId: "laz", group: "Restructuring", stage: "chatted", createdAt: "2026-10-01T00:00:00Z", lastTouch: "2026-10-08", removedAt: null },
        { id: "p2", firmId: "gs", group: "TMT", stage: "emailed", createdAt: "2026-10-01T00:00:00Z", lastTouch: null, removedAt: null },
        { id: "p3", firmId: "u-ridgeline-uuid", group: null, stage: "chatted", createdAt: "2026-10-01T00:00:00Z", lastTouch: "2026-10-02", removedAt: null }, // a user's own firm: never shared
        { id: "p4", firmId: "evr", group: "M&A", stage: "chatted", createdAt: "2026-10-01T00:00:00Z", lastTouch: "2026-10-03", removedAt: "2026-10-05T00:00:00Z" }, // removed
      ],
      [{ fromPersonId: "p9", toPersonId: "p1" }],
    );
    expect(rows).toEqual([
      { firm_id: "laz", group_name: "RX", came_through_intro: true, days_to_reply: 7 },
      { firm_id: "gs", group_name: "TMT", came_through_intro: false, days_to_reply: null },
    ]);
  });

  it("tip wording comes from the counts, with the firm's name", () => {
    expect(tipsFromStats([{ firm_id: "laz", group_name: "RX", contributors: 12, via_intro: 9, cold: 3, median_days: 6 }])).toEqual([
      { id: "peer-laz-RX", topic: "Lazard RX", text: "Most students got in through an introduction, not a cold email. Typical time from first contact to a chat: 6 days.", contributors: 12, sample: false },
    ]);
    expect(tipsFromStats([{ firm_id: "gs", group_name: "TMT", contributors: 4, via_intro: 4, cold: 0, median_days: null }])).toEqual([]); // under 5, even if the data says otherwise
  });
});
