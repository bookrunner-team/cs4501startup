import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import type { Db, Person, Suggestion } from "@/lib/contracts";
import { renderOnePage } from "@/components/one-page/testing";

let db: Db;
const person = async (name: string): Promise<Person> => (await db.listPeople()).find((p) => p.name === name)!;

async function openPanel(name: string) {
  fireEvent.click(screen.getByRole("button", { name: `Open ${name}` }));
  const panel = await screen.findByRole("dialog", { name });
  await within(panel).findByRole("navigation", { name: "How you met" });
  return panel;
}
const chain = (panel: HTMLElement) => within(panel).getByRole("navigation", { name: "How you met" });
const chainText = (panel: HTMLElement) => within(chain(panel)).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  db = createMemoryDb({ userId: "u1" });
});
afterEach(cleanup);

describe("panel", () => {
  it("[ai] shows the chain from You to this person", async () => {
    const sarah = await person("Sarah Chen");
    const alex = await person("Alex Rivera");
    await renderOnePage(db);

    const panel = await openPanel("Alex Rivera");
    expect(chainText(panel)).toEqual(["You", "Jordan Lee", "Sarah Chen", "Alex Rivera"]);
    expect(chain(panel).textContent).toBe("You›Jordan Lee›Sarah Chen›Alex Rivera");
    expect(sarah.id).not.toBe(alex.id);

    // Someone nobody introduced: just You › them.
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(chainText(await openPanel("Ben Kim"))).toEqual(["You", "Ben Kim"]);
  });

  it("[ai] chain names open that person", async () => {
    await renderOnePage(db);
    const panel = await openPanel("Alex Rivera");

    // The person themself is not a link; the people above them are.
    expect(within(chain(panel)).queryByRole("button", { name: "Alex Rivera" })).toBeNull();
    fireEvent.click(within(chain(panel)).getByRole("button", { name: "Jordan Lee" }));

    const jordan = await screen.findByRole("dialog", { name: "Jordan Lee" });
    await waitFor(() => expect(chainText(jordan)).toEqual(["You", "Jordan Lee"]));
  });

  it("[ai] shows the branch of people this person introduced", async () => {
    await renderOnePage(db);
    const panel = await openPanel("Jordan Lee");

    const branch = within(panel).getByRole("group", { name: "Introduced you to" });
    expect(within(branch).getAllByRole("button").map((b) => b.textContent).sort()).toEqual(["Priya Shah", "Sarah Chen"]);

    fireEvent.click(within(branch).getByRole("button", { name: "Sarah Chen" }));
    expect(await screen.findByRole("dialog", { name: "Sarah Chen" })).toBeTruthy();
  });

  it("[ai] chain shows a removed introducer without a link", async () => {
    await db.removePerson((await person("Jordan Lee")).id);
    await renderOnePage(db);

    const panel = await openPanel("Sarah Chen");
    expect(chainText(panel)).toEqual(["You", "Removed person", "Sarah Chen"]);
    expect(within(chain(panel)).queryAllByRole("button")).toHaveLength(0);
    // The row's via tag says the same, and isn't clickable either.
    const row = screen.getAllByRole("row").find((r) => within(r).queryByRole("button", { name: "Open Sarah Chen" }))!;
    expect(within(row).getByText("via Removed person")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: /^via / })).toBeNull();
  });

  it("[ai] chain stops after 10 steps even if data loops", async () => {
    // Real data with a loop: Jordan introduced Sarah, and now Sarah "introduced" Jordan.
    const [jordan, sarah] = [await person("Jordan Lee"), await person("Sarah Chen")];
    await db.setIntroducers(jordan.id, [sarah.id]);
    const { actions } = await renderOnePage(db);
    const looped = await openPanel("Sarah Chen");
    expect(chainText(looped).filter((t) => t === "Sarah Chen")).toHaveLength(1);
    fireEvent.click(within(looped).getByRole("button", { name: "Close" }));

    // A Db that returns a runaway chain: the panel still shows at most 10 steps above the person.
    const steps = Array.from({ length: 40 }, (_, i) => ({ personId: i % 2 ? jordan.id : `ghost-${i}`, name: i % 2 ? "Jordan Lee" : `Step ${i}`, removed: false }));
    actions.loadPerson.mockResolvedValueOnce({
      ok: true,
      chain: { chain: [...steps, { personId: sarah.id, name: "Sarah Chen", removed: false }], branch: [] },
      history: await db.getHistory(sarah.id),
    });
    const panel = await openPanel("Sarah Chen");
    const items = chainText(panel);
    expect(items[0]).toBe("You");
    expect(items).toContain("…");
    expect(items.filter((t) => t !== "You" && t !== "…" && t !== "Sarah Chen").length).toBeLessThanOrEqual(10);
    expect(items[items.length - 1]).toBe("Sarah Chen");
  });

  it("[ai] merge keeps everything from both", async () => {
    // A duplicate "Benjamin Kim" with his own note, task and introducer.
    const jordan = await person("Jordan Lee");
    const draft = await db.saveDraftNote({ text: "coffee w/ Benjamin Kim. send him my resume next week", source: "typed", quickLog: null, writtenOn: "2026-11-25", personId: null });
    const check = { quotes: {}, dateFromCode: true, secondOpinion: "not_needed" as const };
    const accepted: Suggestion[] = [
      { id: "s1", confidence: 1, check, state: "ready", kind: "new_person", name: { value: "Benjamin Kim", quote: "Benjamin Kim" }, firmId: null },
      { id: "s2", confidence: 1, check, state: "ready", kind: "new_task", person: { newName: { value: "Benjamin Kim", quote: "Benjamin Kim" } }, taskKind: "follow_up", label: "Send Benjamin Kim my resume", duePhrase: { value: "next week", quote: "next week" }, due: "2026-12-02" },
    ];
    await db.saveReviewedNote(draft.id, accepted, {});
    const benjamin = await person("Benjamin Kim");
    await db.setIntroducers(benjamin.id, [jordan.id]);
    const ben = await person("Ben Kim");
    const { actions } = await renderOnePage(db);

    const panel = await openPanel("Ben Kim");
    fireEvent.click(within(panel).getByRole("button", { name: "Same person as…?" }));
    fireEvent.change(within(panel).getByRole("combobox", { name: "Same person as" }), { target: { value: benjamin.id } });
    fireEvent.click(within(panel).getByRole("button", { name: "Merge" }));

    await waitFor(() => expect(actions.mergePeople).toHaveBeenCalledWith(ben.id, benjamin.id));
    const people = await db.listPeople();
    expect(people.some((p) => p.name === "Benjamin Kim")).toBe(false);
    const history = await db.getHistory(ben.id);
    expect(history.notes.map((n) => n.text)).toEqual(expect.arrayContaining([expect.stringContaining("coffee w/ Ben Kim"), expect.stringContaining("Benjamin Kim")]));
    expect(history.tasks.map((t) => t.label).sort()).toEqual(["Follow up with Ben Kim", "Send Benjamin Kim my resume"]);
    expect(people.find((p) => p.id === ben.id)!.introducedBy.map((i) => i.name)).toEqual(["Jordan Lee"]);
    expect(people.find((p) => p.id === ben.id)!.nicknames).toContain("Benjamin");

    // The panel shows the merged history, and the change can be undone.
    await waitFor(() => expect(within(screen.getByRole("dialog", { name: "Ben Kim" })).getByText(/send him my resume/)).toBeTruthy());
    expect(within(await screen.findByRole("status", { name: "Last change" })).getByRole("button", { name: "Undo" })).toBeTruthy();
  });
});
