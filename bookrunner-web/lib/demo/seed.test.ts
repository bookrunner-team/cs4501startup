import { describe, expect, it } from "vitest";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import { SEED_PEOPLE } from "./seed";

describe("demo seed", () => {
  it("[ai] has the 7 sample people and no one else", async () => {
    expect(SEED_PEOPLE.map((p) => p.name).sort()).toEqual([
      "Alex Rivera", "Ben Kim", "Dana Ortiz", "Jordan Lee", "Marcus Webb", "Priya Shah", "Sarah Chen",
    ]);
    const people = await createMemoryDb({ userId: "demo" }).listPeople();
    expect(people.map((p) => p.name).sort()).toEqual(SEED_PEOPLE.map((p) => p.name).sort());
    expect(people.every((p) => p.ownerId === "demo")).toBe(true);
  });

  it("[ai] records introductions only as links: Jordan to Sarah and Priya, Sarah to Alex", async () => {
    const db = createMemoryDb({ userId: "demo" });
    const people = await db.listPeople();
    const name = (id: string) => people.find((p) => p.id === id)!.name;
    expect((await db.listIntroLinks()).map((l) => `${name(l.fromPersonId)} > ${name(l.toPersonId)}`).sort()).toEqual([
      "Jordan Lee > Priya Shah", "Jordan Lee > Sarah Chen", "Sarah Chen > Alex Rivera",
    ]);
  });

  it("[ai] gives Priya the open reach-out task", async () => {
    const db = createMemoryDb({ userId: "demo" });
    const priya = (await db.listPeople()).find((p) => p.name === "Priya Shah")!;
    expect(await db.listTasks({ status: "open" })).toContainEqual(
      expect.objectContaining({ personId: priya.id, label: "Reach out to Jordan", status: "open" }),
    );
  });
});
