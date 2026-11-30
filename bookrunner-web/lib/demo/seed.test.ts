import { describe, expect, it } from "vitest";
import { buildSeed } from "./seed";
import { createStandInDb } from "./standin-db";

const TODAY = "2026-11-29";

describe("demo seed", () => {
  it("[ai] has the 7 sample people and no one else", () => {
    const seed = buildSeed("demo", TODAY);
    expect(seed.people.map((p) => p.name).sort()).toEqual([
      "Alex Rivera", "Ben Kim", "Dana Ortiz", "Jordan Lee", "Marcus Webb", "Priya Shah", "Sarah Chen",
    ]);
    expect(seed.people.every((p) => p.ownerId === "demo")).toBe(true);
  });

  it("[ai] records introductions only as links: Jordan to Sarah and Priya, Sarah to Alex", () => {
    const seed = buildSeed("demo", TODAY);
    const name = (id: string) => seed.people.find((p) => p.id === id)!.name;
    expect(seed.introLinks.map((l) => `${name(l.fromPersonId)} > ${name(l.toPersonId)}`).sort()).toEqual([
      "Jordan Lee > Priya Shah", "Jordan Lee > Sarah Chen", "Sarah Chen > Alex Rivera",
    ]);
  });

  it("[ai] gives Priya the open reach-out task and Ben a chat with no note", () => {
    const seed = buildSeed("demo", TODAY);
    const priya = seed.people.find((p) => p.name === "Priya Shah")!;
    const ben = seed.people.find((p) => p.name === "Ben Kim")!;
    expect(seed.tasks).toContainEqual(expect.objectContaining({ personId: priya.id, label: "Reach out to Jordan", status: "open" }));
    expect(ben.stage).toBe("chatted");
    expect(ben.lastTouch).toBe("2026-11-27");
    expect(seed.notes.some((n) => n.personId === ben.id)).toBe(false);
  });

  it("[ai] the stand-in db fills in 'via' tags from the links", async () => {
    const db = createStandInDb("demo", TODAY);
    const people = await db.listPeople();
    expect(people.find((p) => p.name === "Sarah Chen")!.introducedBy).toEqual([
      { personId: "seed-jordan-lee", name: "Jordan Lee", removed: false },
    ]);
    expect(people.find((p) => p.name === "Ben Kim")!.introducedBy).toEqual([]);
  });

  it("[ai] each stand-in db is separate, so one user's quick log never shows for another", async () => {
    const a = createStandInDb("a", TODAY);
    const b = createStandInDb("b", TODAY);
    await a.saveDraftNote({ text: "x", source: "quick_log", quickLog: { rating: "ok", actions: ["thank_you"] }, writtenOn: TODAY, personId: "seed-ben-kim" });
    expect((await a.listTasks()).length).toBe((await b.listTasks()).length + 1);
  });
});
