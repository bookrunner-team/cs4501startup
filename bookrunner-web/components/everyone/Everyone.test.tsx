import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import type { Db, Person } from "@/lib/contracts";
import { renderOnePage } from "@/components/one-page/testing";

let db: Db;
const person = async (name: string): Promise<Person> => (await db.listPeople()).find((p) => p.name === name)!;

const table = () => screen.getByRole("table", { name: "Everyone" });
const bodyRows = () => within(table()).getAllByRole("row").slice(1); // skip the header row
const rowFor = (name: string) => bodyRows().find((r) => within(r).queryByRole("button", { name: `Open ${name}` }))!;
const names = () => bodyRows().map((r) => within(r).getByTestId("person-name").textContent);
async function openProfile(name: string) {
  fireEvent.click(within(rowFor(name)).getByRole("button", { name: `Open ${name}` }));
  return within(await screen.findByRole("dialog", { name }));
}
const toast = () => screen.getByRole("status", { name: "Last change" });

beforeEach(() => {
  db = createMemoryDb({ userId: "u1" });
});
afterEach(cleanup);

describe("everyone", () => {
  it("[ai] stage chip filters rows and shows counts", async () => {
    await renderOnePage(db);
    const chips = screen.getByRole("group", { name: "Filter by stage" });

    expect(within(chips).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "All 7", "To reach 2", "Emailed 1", "Chat booked 1", "Chatted 2", "Introduced you 1", "Archived 0",
    ]);
    expect(names()).toHaveLength(7);

    fireEvent.click(within(chips).getByRole("button", { name: "To reach 2" }));
    expect(names().sort()).toEqual(["Alex Rivera", "Dana Ortiz"]);
    expect(within(chips).getByRole("button", { name: "To reach 2" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(chips).getByRole("button", { name: "All 7" }));
    expect(names()).toHaveLength(7);
  });

  it("keeps edited casing and updates the linked reminder while preserving the note", async () => {
    await renderOnePage(db);
    const ben = await person("Ben Kim");
    const history = await db.getHistory(ben.id);
    const row = within(rowFor(ben.name));
    expect(row.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(row.queryByRole("combobox")).toBeNull();
    const profile = await openProfile(ben.name);

    fireEvent.click(await profile.findByRole("button", { name: "Edit name for Ben Kim" }));
    const input = profile.getByRole("textbox", { name: "Name for Ben Kim" });
    fireEvent.change(input, { target: { value: "Barney fan" } });
    fireEvent.blur(input);

    await waitFor(() => expect(within(rowFor("Barney fan")).getByText("Follow up with Barney fan")).toBeTruthy());
    expect((await db.getHistory(ben.id)).notes).toEqual(history.notes);

    fireEvent.click(within(await screen.findByRole("status", { name: "Last change" })).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(rowFor(ben.name)).getByText("Follow up with Ben Kim")).toBeTruthy());
  });

  it("keeps an archived contact's history and restores their reminder to Today", async () => {
    await renderOnePage(db);
    const reminder = () => screen.queryAllByTestId("task-label").find((label) => label.textContent === "Follow up with Ben Kim");
    expect(reminder()).toBeTruthy();

    fireEvent.click(within(rowFor("Ben Kim")).getByRole("button", { name: "Open Ben Kim" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive contact" }));
    await screen.findByRole("button", { name: "Restore contact" });
    expect(names()).not.toContain("Ben Kim");
    expect(reminder()).toBeUndefined();
    expect(screen.getByText(/coffee w\/ Ben Kim/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Archived 1" }));
    expect(names()).toEqual(["Ben Kim"]);
    const restore = screen.getByRole<HTMLButtonElement>("button", { name: "Restore contact" });
    await waitFor(() => expect(restore.disabled).toBe(false));
    fireEvent.click(restore);
    await screen.findByRole("button", { name: "Archive contact" });
    expect(reminder()).toBeTruthy();
    expect(screen.getByText("No archived contacts.")).toBeTruthy();
  });

  it("[ai] editing in the profile saves through Db.updateField and shows Undo", async () => {
    const { actions } = await renderOnePage(db);
    const ben = await person("Ben Kim");
    const profile = await openProfile(ben.name);

    fireEvent.click(await profile.findByRole("button", { name: "Edit group for Ben Kim" }));
    const input = profile.getByRole("textbox", { name: "Group for Ben Kim" });
    fireEvent.change(input, { target: { value: "RX" } });
    fireEvent.blur(input);

    await waitFor(() => expect(actions.updateField).toHaveBeenCalledWith(ben.id, "group", "RX"));
    expect(within(await screen.findByRole("status", { name: "Last change" })).getByText("Changed Ben Kim's group")).toBeTruthy();
    expect((await person("Ben Kim")).group).toBe("RX");
    expect(within(toast()).getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(within(rowFor("Ben Kim")).getByText(/RX/)).toBeTruthy();

    // Blurring without a change saves nothing.
    fireEvent.click(await profile.findByRole("button", { name: "Edit group for Ben Kim" }));
    fireEvent.blur(profile.getByRole("textbox", { name: "Group for Ben Kim" }));
    expect(actions.updateField).toHaveBeenCalledTimes(1);
  });

  it("[ai] shows \"set by you\" on an edited cell", async () => {
    await renderOnePage(db);
    const stageCell = () => within(rowFor("Marcus Webb")).getByTestId("cell-stage");
    expect(within(stageCell()).queryByLabelText("set by you")).toBeNull();

    const profile = await openProfile("Marcus Webb");
    fireEvent.change(await profile.findByRole("combobox", { name: "Stage for Marcus Webb" }), { target: { value: "chatted" } });

    await waitFor(() => expect(within(stageCell()).getByLabelText("set by you")).toBeTruthy());
    expect((await person("Marcus Webb")).fieldSources.stage).toBe("you");
    // Cells the student never touched have no mark.
    expect(within(within(rowFor("Marcus Webb")).getByTestId("cell-person")).queryByLabelText("set by you")).toBeNull();
  });

  it("[ai] Undo restores the value and its source", async () => {
    await renderOnePage(db);
    const before = await person("Ben Kim");
    expect(before.stage).toBe("chatted");
    expect(before.fieldSources.stage).toBeUndefined();

    const profile = await openProfile("Ben Kim");
    fireEvent.change(await profile.findByRole("combobox", { name: "Stage for Ben Kim" }), { target: { value: "emailed" } });
    await waitFor(() => expect(within(toast()).getByRole("button", { name: "Undo" })).toBeTruthy());
    expect((await person("Ben Kim")).stage).toBe("emailed");

    fireEvent.click(within(toast()).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(rowFor("Ben Kim")).getByTestId("cell-stage").querySelector("[aria-label='set by you']")).toBeNull());

    const after = await person("Ben Kim");
    expect(after.stage).toBe("chatted");
    expect(after.fieldSources.stage).toBeUndefined();
    expect(profile.getByRole<HTMLSelectElement>("combobox", { name: "Stage for Ben Kim" }).value).toBe("chatted");
  });

  it("[ai] refuses an empty name", async () => {
    const { actions } = await renderOnePage(db);

    const profile = await openProfile("Sarah Chen");
    fireEvent.click(await profile.findByRole("button", { name: "Edit name for Sarah Chen" }));
    const input = profile.getByRole("textbox", { name: "Name for Sarah Chen" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.blur(input);

    expect(await screen.findByText("A name is needed")).toBeTruthy();
    expect(actions.updateField).not.toHaveBeenCalled();
    expect((await db.listPeople()).some((p) => p.name === "Sarah Chen")).toBe(true);
  });

  it("[ai] via tag opens the introducer's panel", async () => {
    await renderOnePage(db);

    fireEvent.click(within(rowFor("Sarah Chen")).getByRole("button", { name: "via Jordan" }));
    expect(await screen.findByRole("dialog", { name: "Jordan Lee" })).toBeTruthy();

    // Clicking the row itself opens that person.
    fireEvent.click(within(rowFor("Ben Kim")).getByTestId("person-name"));
    expect(await screen.findByRole("dialog", { name: "Ben Kim" })).toBeTruthy();
  });

  it("[ai] two introducers show \"via Jordan +1\"", async () => {
    const [priya, jordan, sarah] = [await person("Priya Shah"), await person("Jordan Lee"), await person("Sarah Chen")];
    await db.setIntroducers(priya.id, [jordan.id, sarah.id]);
    await renderOnePage(db);

    const via = within(rowFor("Priya Shah")).getByRole("button", { name: "via Jordan +1" });
    // A person who came through no one shows the plain "came through" text instead, or nothing.
    expect(within(rowFor("Ben Kim")).queryByRole("button", { name: /^via / })).toBeNull();

    fireEvent.click(via);
    expect(await screen.findByRole("dialog", { name: "Jordan Lee" })).toBeTruthy();
  });
});
