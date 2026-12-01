// @vitest-environment node
// F14: one student's data never reaches another. Runs against a real Postgres with our
// Supabase migrations and row-level security (PGlite, lib/db/test-db.ts), loaded with the
// two-user fixture (supabase/seed.test.sql): users A and B both have a "Sarah Chen".
import { beforeAll, describe, expect, it } from "vitest";
import { createPersistedDb } from "../db/persisted-db";
import { sqlTables } from "../db/sql-tables";
import { startTestDatabase } from "../db/test-db";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const B_SARAH = "b0000000-0000-4000-8000-000000000001";
const B_BEN = "b0000000-0000-4000-8000-000000000002";
const B_NOTE = "b1000000-0000-4000-8000-000000000001";
const TABLES = ["people", "notes", "tasks", "intro_links", "changes"];

let tdb: Awaited<ReturnType<typeof startTestDatabase>>;
beforeAll(async () => {
  tdb = await startTestDatabase();
  await tdb.loadSeedFile();
}, 60_000);

const dbFor = (userId: string) => createPersistedDb(sqlTables(tdb.runner, userId), userId, { seed: false });

// What B has, read as B, so every check below can prove nothing of B's changed.
async function bRows() {
  return tdb.asUser(B, async (q) => {
    const out: Record<string, unknown[]> = {};
    for (const t of TABLES) out[t] = (await q(`select to_jsonb(x) as r from public.${t} x order by id`)).rows.map((r) => r.r);
    return out;
  });
}

describe("privacy", () => {
  it("privacy › user A cannot read, change or delete user B's rows", async () => {
    const before = await bRows();
    expect(before.people).toHaveLength(2);
    expect(before.tasks).toHaveLength(1);

    // 1. Through the app's own Db functions, signed in as A.
    const a = dbFor(A);
    const people = await a.listPeople();
    expect(people.map((p) => p.name).sort()).toEqual(["Jordan Lee", "Sarah Chen"]);
    expect(people.find((p) => p.name === "Sarah Chen")?.title).toBe("Analyst"); // A's Sarah, not B's VP
    expect(people.some((p) => p.id === B_SARAH || p.id === B_BEN)).toBe(false);
    expect((await a.listTasks()).every((t) => t.ownerId === A)).toBe(true);
    expect(await a.listIntroLinks()).toHaveLength(1);
    await expect(a.getHistory(B_SARAH)).rejects.toThrow(); // as if B's Sarah doesn't exist
    await expect(a.getChain(B_SARAH)).rejects.toThrow();

    await expect(a.updateField(B_SARAH, "title", "Hacked")).rejects.toThrow();
    await expect(a.removePerson(B_BEN)).rejects.toThrow();
    await expect(a.mergePeople(people[0].id, B_SARAH)).rejects.toThrow();
    await expect(a.setIntroducers(B_SARAH, [people[0].id])).rejects.toThrow();
    const bTaskId = (before.tasks[0] as { id: string }).id;
    await expect(a.setTaskStatus(bTaskId, "done")).rejects.toThrow();
    await expect(a.saveReviewedNote(B_NOTE, [], {})).rejects.toThrow();
    await a.deleteMyData(); // only A's rows go
    expect(await a.listPeople()).toEqual([]);

    // 2. Straight at the database with A's session, the way a hand-made Supabase request would.
    await tdb.asUser(A, async (q) => {
      for (const t of TABLES) {
        expect((await q(`select count(*)::int as n from public.${t} where owner_id = $1`, [B])).rows[0].n, `A reads B's ${t}`).toBe(0);
        expect((await q(`update public.${t} set owner_id = $1 where owner_id = $2`, [A, B])).affectedRows ?? 0, `A takes B's ${t}`).toBe(0);
        expect((await q(`delete from public.${t} where owner_id = $1`, [B])).affectedRows ?? 0, `A deletes B's ${t}`).toBe(0);
      }
      expect((await q("update public.people set name = 'Hacked' where id = $1", [B_SARAH])).affectedRows ?? 0).toBe(0);
    });
    await expect(tdb.asUser(A, (q) => q("insert into public.notes (owner_id, text, source, written_on, status) values ($1, 'planted', 'typed', '2026-10-21', 'saved')", [B]))).rejects.toThrow(/row-level security/);

    // 3. B's data is exactly as it was.
    expect(await bRows()).toEqual(before);
    expect((await dbFor(B).listPeople()).find((p) => p.name === "Sarah Chen")?.title).toBe("VP");
  });
});
