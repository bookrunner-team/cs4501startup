// The Db contract tests. Every Db (the in-memory fake now, Supabase later) runs this
// same suite, so the page and Katie's import behave the same against either one.
//
//   describeDbContract(async () => ({ db, otherUserDb }))
//
// `db` must be seeded with the 7 sample people (lib/fakes/seed.ts). `otherUserDb` is a
// second signed-in user on the same backing store, seeded the same way.

import { describe, expect, it } from "vitest";
import type { Db, Person, Suggestion } from "../contracts";

export interface DbUnderTest {
  db: Db;
  otherUserDb: Db;
}

const checked = { confidence: 0.9, check: { quotes: {}, dateFromCode: true, secondOpinion: "not_needed" as const }, state: "ready" as const };

async function byName(db: Db, name: string): Promise<Person> {
  const p = (await db.listPeople()).find((x) => x.name === name);
  if (!p) throw new Error(`${name} not found`);
  return p;
}

export function describeDbContract(make: () => Promise<DbUnderTest>) {
  describe("seed and reads", () => {
    it("lists the 7 sample people", async () => {
      const { db } = await make();
      const names = (await db.listPeople()).map((p) => p.name).sort();
      expect(names).toEqual(["Alex Rivera", "Ben Kim", "Dana Ortiz", "Jordan Lee", "Marcus Webb", "Priya Shah", "Sarah Chen"]);
    });

    it("fills introducedBy from intro links", async () => {
      const { db } = await make();
      expect((await byName(db, "Sarah Chen")).introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
      expect((await byName(db, "Priya Shah")).introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
      expect((await byName(db, "Alex Rivera")).introducedBy.map((i) => i.name)).toEqual(["Sarah Chen"]);
      expect((await byName(db, "Ben Kim")).introducedBy).toEqual([]);
    });

    it("has Priya's open reach-out task", async () => {
      const { db } = await make();
      const priya = await byName(db, "Priya Shah");
      const open = await db.listTasks({ status: "open" });
      expect(open.some((t) => t.personId === priya.id && t.label === "Reach out to Jordan")).toBe(true);
    });

    it("builds the chain root first and lists who the person introduced", async () => {
      const { db } = await make();
      const alex = await byName(db, "Alex Rivera");
      const jordan = await byName(db, "Jordan Lee");
      expect((await db.getChain(alex.id)).chain.map((c) => c.name)).toEqual(["Jordan Lee", "Sarah Chen", "Alex Rivera"]);
      expect((await db.getChain(jordan.id)).branch.map((b) => b.name).sort()).toEqual(["Priya Shah", "Sarah Chen"]);
    });

    it("lists built-in firms with no owner", async () => {
      const { db } = await make();
      const firms = await db.listFirms();
      expect(firms.find((f) => f.name === "Goldman Sachs")?.ownerId).toBeNull();
    });
  });

  describe("writes and undo", () => {
    it("updateField marks the field set by you, and undo restores value and source", async () => {
      const { db } = await make();
      const sarah = await byName(db, "Sarah Chen");
      const change = await db.updateField(sarah.id, "firmId", "laz");
      const edited = await byName(db, "Sarah Chen");
      expect(edited.firmId).toBe("laz");
      expect(edited.fieldSources.firmId).toBe("you");
      await db.undo(change.id);
      const back = await byName(db, "Sarah Chen");
      expect(back.firmId).toBe(sarah.firmId);
      expect(back.fieldSources.firmId).toBe(sarah.fieldSources.firmId);
    });

    it("refuses an empty name", async () => {
      const { db } = await make();
      const sarah = await byName(db, "Sarah Chen");
      await expect(db.updateField(sarah.id, "name", "  ")).rejects.toThrow();
    });

    it("setTaskStatus done then undo reopens with the old due date", async () => {
      const { db } = await make();
      const [task] = (await db.listTasks({ status: "open" })).filter((t) => t.label === "Reach out to Jordan");
      const change = await db.setTaskStatus(task.id, "done");
      const done = (await db.listTasks()).find((t) => t.id === task.id)!;
      expect(done.status).toBe("done");
      expect(done.doneAt).not.toBeNull();
      await db.undo(change.id);
      const reopened = (await db.listTasks()).find((t) => t.id === task.id)!;
      expect(reopened.status).toBe("open");
      expect(reopened.due).toBe(task.due);
    });

    it("removePerson is a soft delete that keeps chains and via tags", async () => {
      const { db } = await make();
      const jordan = await byName(db, "Jordan Lee");
      await db.removePerson(jordan.id);
      expect((await db.listPeople()).some((p) => p.name === "Jordan Lee")).toBe(false);
      const sarah = await byName(db, "Sarah Chen");
      expect(sarah.introducedBy).toEqual([{ personId: jordan.id, name: "Jordan Lee", removed: true }]);
      expect((await db.getChain(sarah.id)).chain[0]).toMatchObject({ name: "Jordan Lee", removed: true });
    });

    it("db › merge then undo restores both people", async () => {
      const { db } = await make();
      const ben = await byName(db, "Ben Kim");
      const note = await db.saveDraftNote({ text: "coffee with Benjamin Kim", source: "typed", quickLog: null, writtenOn: "2026-11-02", personId: null });
      await db.saveReviewedNote(note.id, [{ ...checked, id: "s1", kind: "new_person", name: { value: "Benjamin Kim", quote: "Benjamin Kim" }, firmId: "cvp" }], {});
      const benjamin = await byName(db, "Benjamin Kim");
      const before = { ben: await db.getHistory(ben.id), benjamin: await db.getHistory(benjamin.id) };

      const change = await db.mergePeople(ben.id, benjamin.id);
      expect((await db.listPeople()).some((p) => p.name === "Benjamin Kim")).toBe(false);
      const merged = await db.getHistory(ben.id);
      expect(merged.notes.length).toBe(before.ben.notes.length + before.benjamin.notes.length);
      expect((await byName(db, "Ben Kim")).nicknames).toContain("Benjamin");

      await db.undo(change.id);
      expect((await db.getHistory(ben.id)).notes.length).toBe(before.ben.notes.length);
      expect((await db.getHistory(benjamin.id)).notes.length).toBe(before.benjamin.notes.length);
      expect((await db.listPeople()).map((p) => p.name)).toEqual(expect.arrayContaining(["Ben Kim", "Benjamin Kim"]));
    });

    it("setIntroducers allows two introducers and keeps their order", async () => {
      const { db } = await make();
      const alex = await byName(db, "Alex Rivera");
      const jordan = await byName(db, "Jordan Lee");
      const sarah = await byName(db, "Sarah Chen");
      await db.setIntroducers(alex.id, [sarah.id, jordan.id]);
      expect((await byName(db, "Alex Rivera")).introducedBy.map((i) => i.name)).toEqual(["Sarah Chen", "Jordan Lee"]);
    });

    it("addFirm makes a firm only this user can see", async () => {
      const { db, otherUserDb } = await make();
      const firm = await db.addFirm({ name: "Ridgeline Capital", kind: "private_equity", aliases: ["Ridgeline"], groups: [] });
      expect(firm.ownerId).not.toBeNull();
      expect((await db.listFirms()).some((f) => f.id === firm.id)).toBe(true);
      expect((await otherUserDb.listFirms()).some((f) => f.id === firm.id)).toBe(false);
    });
  });

  describe("saving a reviewed note", () => {
    it("saves a new person, a dated task and an intro, and undo removes them", async () => {
      const { db } = await make();
      const jordan = await byName(db, "Jordan Lee");
      const note = await db.saveDraftNote({ text: "coffee w/ Sam Park, Evercore TMT, via Jordan. follow up in 2 wks", source: "typed", quickLog: null, writtenOn: "2026-10-21", personId: null });
      expect(note.status).toBe("draft");
      const sam = { newName: { value: "Sam Park", quote: "Sam Park" } };
      const accepted: Suggestion[] = [
        { ...checked, id: "a", kind: "new_person", name: sam.newName, firmId: "evr", group: { value: "TMT", quote: "TMT" } },
        { ...checked, id: "b", kind: "new_task", person: sam, taskKind: "follow_up", label: "Follow up with Sam Park", duePhrase: { value: "in 2 wks", quote: "in 2 wks" }, due: "2026-11-04" },
        { ...checked, id: "c", kind: "new_intro", from: { existingId: jordan.id, quote: "Jordan" }, to: sam, evidence: { value: "via Jordan", quote: "via Jordan" } },
      ];
      const change = await db.saveReviewedNote(note.id, accepted, {});
      const saved = await byName(db, "Sam Park");
      expect(saved).toMatchObject({ firmId: "evr", group: "TMT", lastTouch: "2026-10-21" });
      expect(saved.introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
      expect((await db.listTasks()).find((t) => t.personId === saved.id)).toMatchObject({ due: "2026-11-04", duePhrase: "in 2 wks", sourceNoteId: note.id });
      expect((await db.listPeople()).filter((p) => p.name === "Sam Park")).toHaveLength(1);

      await db.undo(change.id);
      expect((await db.listPeople()).some((p) => p.name === "Sam Park")).toBe(false);
    });

    it("close_task sets doneByNoteId (Jordan note closes Priya's task)", async () => {
      const { db } = await make();
      const jordan = await byName(db, "Jordan Lee");
      const [task] = (await db.listTasks({ status: "open" })).filter((t) => t.label === "Reach out to Jordan");
      const note = await db.saveDraftNote({ text: "talked to Jordan Lee, added me to the UVA list", source: "typed", quickLog: null, writtenOn: "2026-10-28", personId: null });
      await db.saveReviewedNote(note.id, [{ ...checked, id: "x", kind: "close_task", taskId: task.id, person: { existingId: jordan.id, quote: "Jordan Lee" }, evidence: { value: "talked to Jordan Lee", quote: "talked to Jordan Lee" } }], {});
      expect((await db.listTasks()).find((t) => t.id === task.id)).toMatchObject({ status: "done", doneByNoteId: note.id });
    });

    it("the same introduction twice makes one link", async () => {
      const { db } = await make();
      const jordan = await byName(db, "Jordan Lee");
      const sarah = await byName(db, "Sarah Chen");
      const before = (await db.listIntroLinks()).length;
      const note = await db.saveDraftNote({ text: "Jordan intro'd me to Sarah", source: "typed", quickLog: null, writtenOn: "2026-10-28", personId: null });
      const intro = (id: string): Suggestion => ({ ...checked, id, kind: "new_intro", from: { existingId: jordan.id, quote: "Jordan" }, to: { existingId: sarah.id, quote: "Sarah" }, evidence: { value: "Jordan intro'd me to Sarah", quote: "Jordan intro'd me to Sarah" } });
      await db.saveReviewedNote(note.id, [intro("1"), intro("2")], {});
      expect((await db.listIntroLinks()).length).toBe(before);
    });

    it("a confirmed nickname is saved as the first name (E13)", async () => {
      const { db } = await make();
      const ben = await byName(db, "Ben Kim");
      const note = await db.saveDraftNote({ text: "coffee with Benjamin Kim", source: "typed", quickLog: null, writtenOn: "2026-10-28", personId: null });
      await db.saveReviewedNote(note.id, [{ ...checked, id: "t", kind: "timeline", person: { existingId: ben.id, quote: "Benjamin Kim" }, text: { value: "coffee", quote: "coffee" } }], {});
      expect((await byName(db, "Ben Kim")).nicknames).toEqual(["Benjamin"]);
    });

    it("remembers how the student wrote a matched name", async () => {
      const { db } = await make();
      const marcus = await byName(db, "Marcus Webb");
      const note = await db.saveDraftNote({ text: "Marcus Web from Moelis replied", source: "typed", quickLog: null, writtenOn: "2026-10-28", personId: null });
      await db.saveReviewedNote(note.id, [{ ...checked, id: "t", kind: "timeline", person: { existingId: marcus.id, quote: "Marcus Web" }, text: { value: "replied", quote: "replied" } }], {});
      expect((await byName(db, "Marcus Webb")).nicknames).toContain("Marcus Web");
    });
  });

  describe("import, delete and tips", () => {
    it("re-importing the same rows adds no one", async () => {
      const { db } = await make();
      const rows = [
        { name: "Sam Park", title: "Analyst", firmText: "Evercore", group: "TMT", city: null, introducedByName: "Jordan", lastTouch: "2026-10-21", notes: null, sourceRow: 2 },
        { name: "Ben Kim", title: null, firmText: "Centerview", group: null, city: null, introducedByName: null, lastTouch: null, notes: null, sourceRow: 3 },
      ];
      await db.saveImport(rows);
      const count = (await db.listPeople()).length;
      expect(count).toBe(8);
      expect((await byName(db, "Sam Park")).introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
      await db.saveImport(rows);
      expect((await db.listPeople()).length).toBe(count);
    });

    it("deleteMyData removes only my rows", async () => {
      const { db, otherUserDb } = await make();
      await db.deleteMyData();
      expect(await db.listPeople()).toEqual([]);
      expect(await db.listTasks()).toEqual([]);
      expect(await db.listIntroLinks()).toEqual([]);
      expect((await otherUserDb.listPeople()).length).toBe(7);
    });

    it("never shows a non-sample tip with fewer than 5 contributors", async () => {
      const { db } = await make();
      for (const tip of await db.getPeerTips()) {
        if (!tip.sample) expect(tip.contributors).toBeGreaterThanOrEqual(5);
      }
    });
  });

  describe("two users", () => {
    it("user A cannot read, change or delete user B's rows", async () => {
      const { db, otherUserDb } = await make();
      const bSarah = (await otherUserDb.listPeople()).find((p) => p.name === "Sarah Chen")!;
      const aIds = new Set((await db.listPeople()).map((p) => p.id));
      expect(aIds.has(bSarah.id)).toBe(false);
      await expect(db.updateField(bSarah.id, "city", "Boston")).rejects.toThrow();
      await expect(db.removePerson(bSarah.id)).rejects.toThrow();
      await expect(db.getHistory(bSarah.id)).rejects.toThrow();
      const bChange = await otherUserDb.updateField(bSarah.id, "city", "Boston");
      await expect(db.undo(bChange.id)).rejects.toThrow();
      expect((await otherUserDb.listPeople()).find((p) => p.id === bSarah.id)?.city).toBe("Boston");
    });
  });
}
