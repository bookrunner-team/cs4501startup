// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { describeDbContract } from "./db-contract";
import { createPersistedDb } from "./persisted-db";
import { sqlTables, takeUsage } from "./sql-tables";
import { startTestDatabase } from "./test-db";

let tdb: Awaited<ReturnType<typeof startTestDatabase>>;
beforeAll(async () => {
  tdb = await startTestDatabase();
}, 60_000);

const dbFor = (userId: string, seed = true) => createPersistedDb(sqlTables(tdb.runner, userId), userId, { seed });

describe("db › passes the Db contract tests against local Supabase", () => {
  // Same Postgres engine, our migrations and real row-level security (PGlite). On a Mac
  // with Docker, `npx supabase start` runs the same migrations in local Supabase.
  describeDbContract(async () => {
    const a = await tdb.addUser();
    const b = await tdb.addUser();
    return { db: dbFor(a), otherUserDb: dbFor(b) };
  });
});

const TABLES = ["people", "notes", "tasks", "intro_links", "firms", "changes", "peer_settings", "peer_contributions", "usage_events"];

describe("row-level security", () => {
  it("rls › a user can't read, change or delete another user's rows in any table", async () => {
    const a = await tdb.addUser();
    const b = await tdb.addUser();
    await dbFor(b).updateField((await dbFor(b).listPeople())[0].id, "city", "Boston"); // gives B a change row too
    await takeUsage(tdb.runner, b, 30);
    await tdb.asUser(b, async (q) => {
      await q("insert into public.peer_settings (sharing) values (true)");
      await q("insert into public.peer_contributions (firm_id, group_name, came_through_intro) values ('laz', 'RX', true)");
    });
    // B really has rows in every table.
    for (const t of TABLES.filter((t) => t !== "firms")) {
      const n = await tdb.asUser(b, async (q) => (await q(`select count(*)::int as n from public.${t}`)).rows[0].n as number);
      expect(n, `B's ${t}`).toBeGreaterThan(0);
    }
    await dbFor(b).addFirm({ name: "Ridgeline Capital", kind: "private_equity", aliases: [], groups: [] });

    await tdb.asUser(a, async (q) => {
      for (const t of TABLES) {
        expect((await q(`select count(*)::int as n from public.${t}`)).rows[0].n, `A reads B's ${t}`).toBe(0);
        expect((await q(`delete from public.${t}`)).affectedRows ?? 0, `A deletes B's ${t}`).toBe(0);
      }
      expect((await q("update public.people set name = 'Hacked'")).affectedRows ?? 0).toBe(0);
    });
    // A can't create rows that belong to B.
    await expect(tdb.asUser(a, (q) => q("insert into public.people (owner_id, name) values ($1, 'Sneaky')", [b]))).rejects.toThrow(/row-level security/);
    // And B's data is untouched.
    expect((await dbFor(b, false).listPeople()).length).toBe(7);
  });

  it("a signed-out visitor can't read anything", async () => {
    const b = await tdb.addUser();
    await dbFor(b).listPeople(); // seeds B
    await expect(
      tdb.pg.transaction(async (tx) => {
        await tx.query("set local role anon");
        return tx.query("select * from public.people");
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it("the two-user fixture gives each user only their own Sarah Chen", async () => {
    await tdb.loadSeedFile();
    const sarahFor = (id: string) => tdb.asUser(id, async (q) => (await q("select id, title from public.people where name = 'Sarah Chen'")).rows);
    const a = await sarahFor("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const b = await sarahFor("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(a).toEqual([{ id: "a0000000-0000-4000-8000-000000000001", title: "Analyst" }]);
    expect(b).toEqual([{ id: "b0000000-0000-4000-8000-000000000001", title: "VP" }]);
    // The fixture loads through the same Db code too.
    const viaDb = await dbFor("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", false).listPeople();
    expect(viaDb.find((p) => p.name === "Sarah Chen")?.introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
  });
});

describe("the database Db", () => {
  it("Undo works across requests (a new Db, same user)", async () => {
    const a = await tdb.addUser();
    const sarah = (await dbFor(a).listPeople()).find((p) => p.name === "Sarah Chen")!;
    const change = await dbFor(a, false).updateField(sarah.id, "firmId", "laz");
    await dbFor(a, false).undo(change.id); // another request
    expect((await dbFor(a, false).listPeople()).find((p) => p.id === sarah.id)?.firmId).toBe("evr");
  });

  it("a call that fails part-way writes nothing", async () => {
    const a = await tdb.addUser();
    const db = dbFor(a);
    const before = (await db.listPeople()).length;
    const note = await db.saveDraftNote({ text: "coffee w/ Sam Park", source: "typed", quickLog: null, writtenOn: "2026-10-21", personId: null });
    const ok = { id: "s", confidence: 1, check: { quotes: {}, dateFromCode: false, secondOpinion: "not_needed" as const }, state: "ready" as const };
    await expect(db.saveReviewedNote(note.id, [
      { ...ok, kind: "new_person", name: { value: "Sam Park", quote: "Sam Park" }, firmId: null },
      { ...ok, id: "t", kind: "close_task", taskId: "00000000-0000-4000-8000-000000000000", person: { newName: { value: "Sam Park", quote: "Sam Park" } }, evidence: { value: "x", quote: "x" } },
    ], {})).rejects.toThrow();
    expect((await db.listPeople()).length).toBe(before); // Sam Park was not half-saved
  });

  it("a user who deleted their data isn't seeded again", async () => {
    const a = await tdb.addUser();
    const db = dbFor(a);
    await db.deleteMyData();
    expect(await db.listPeople()).toEqual([]);
  });

  it("the usage cap counts in the database, per user", async () => {
    const a = await tdb.addUser();
    const b = await tdb.addUser();
    for (let i = 0; i < 5; i++) expect(await takeUsage(tdb.runner, a, 5)).toBe(true);
    expect(await takeUsage(tdb.runner, a, 5)).toBe(false);
    expect(await takeUsage(tdb.runner, b, 5)).toBe(true);
  });
});
