import { describe, expect, it } from "vitest";
import { getDbFor } from "./db";

describe("page db", () => {
  it("[ai] a new user starts with the 7 sample people and their 'via' tags from the links", async () => {
    const people = await getDbFor("page-db-user-1").listPeople();
    expect(people.map((p) => p.name).sort()).toEqual([
      "Alex Rivera", "Ben Kim", "Dana Ortiz", "Jordan Lee", "Marcus Webb", "Priya Shah", "Sarah Chen",
    ]);
    const via = (name: string) => people.find((p) => p.name === name)!.introducedBy.map((i) => i.name);
    expect(via("Sarah Chen")).toEqual(["Jordan Lee"]);
    expect(via("Alex Rivera")).toEqual(["Sarah Chen"]);
    expect(via("Ben Kim")).toEqual([]);
  });

  it("[ai] the same user gets the same data on every call, and never another user's", async () => {
    const a = getDbFor("page-db-user-2");
    const ben = (await a.listPeople()).find((p) => p.name === "Ben Kim")!;
    await a.updateField(ben.id, "city", "Boston");

    expect((await getDbFor("page-db-user-2").listPeople()).find((p) => p.id === ben.id)!.city).toBe("Boston");
    const other = await getDbFor("page-db-user-3").listPeople();
    expect(other.some((p) => p.id === ben.id)).toBe(false);
    expect(other.find((p) => p.name === "Ben Kim")!.city).toBe("New York");
  });
});
