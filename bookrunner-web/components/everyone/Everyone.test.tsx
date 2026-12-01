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
      "All 7", "To reach 2", "Emailed 1", "Chat booked 1", "Chatted 2", "Introduced you 1",
    ]);
    expect(names()).toHaveLength(7);

    fireEvent.click(within(chips).getByRole("button", { name: "To reach 2" }));
    expect(names().sort()).toEqual(["Alex Rivera", "Dana Ortiz"]);
    expect(within(chips).getByRole("button", { name: "To reach 2" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(chips).getByRole("button", { name: "All 7" }));
    expect(names()).toHaveLength(7);
  });

  it("[ai] editing a cell saves through Db.updateField and shows Undo", async () => {
    const { actions } = await renderOnePage(db);
    const ben = await person("Ben Kim");

    fireEvent.click(within(rowFor("Ben Kim")).getByRole("button", { name: "Edit group for Ben Kim" }));
    const input = within(rowFor("Ben Kim")).getByRole("textbox", { name: "Group for Ben Kim" });
    fireEvent.change(input, { target: { value: "RX" } });
    fireEvent.blur(input);

    await waitFor(() => expect(actions.updateField).toHaveBeenCalledWith(ben.id, "group", "RX"));
    expect(within(await screen.findByRole("status", { name: "Last change" })).getByText("Changed Ben Kim's group")).toBeTruthy();
    expect((await person("Ben Kim")).group).toBe("RX");
    expect(within(toast()).getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(within(rowFor("Ben Kim")).getByText(/RX/)).toBeTruthy();

    // Blurring without a change saves nothing.
    fireEvent.click(within(rowFor("Ben Kim")).getByRole("button", { name: "Edit group for Ben Kim" }));
    fireEvent.blur(within(rowFor("Ben Kim")).getByRole("textbox", { name: "Group for Ben Kim" }));
    expect(actions.updateField).toHaveBeenCalledTimes(1);
  });

  it("[ai] shows \"set by you\" on an edited cell", async () => {
    await renderOnePage(db);
    const stageCell = () => within(rowFor("Marcus Webb")).getByTestId("cell-stage");
    expect(within(stageCell()).queryByLabelText("set by you")).toBeNull();

    fireEvent.change(within(rowFor("Marcus Webb")).getByRole("combobox", { name: "Stage for Marcus Webb" }), { target: { value: "chatted" } });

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

    fireEvent.change(within(rowFor("Ben Kim")).getByRole("combobox", { name: "Stage for Ben Kim" }), { target: { value: "emailed" } });
    await waitFor(() => expect(within(toast()).getByRole("button", { name: "Undo" })).toBeTruthy());
    expect((await person("Ben Kim")).stage).toBe("emailed");

    fireEvent.click(within(toast()).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(within(rowFor("Ben Kim")).getByTestId("cell-stage").querySelector("[aria-label='set by you']")).toBeNull());

    const after = await person("Ben Kim");
    expect(after.stage).toBe("chatted");
    expect(after.fieldSources.stage).toBeUndefined();
    expect((within(rowFor("Ben Kim")).getByRole("combobox", { name: "Stage for Ben Kim" }) as HTMLSelectElement).value).toBe("chatted");
  });

  it("[ai] refuses an empty name", async () => {
    const { actions } = await renderOnePage(db);

    fireEvent.click(within(rowFor("Sarah Chen")).getByRole("button", { name: "Edit name for Sarah Chen" }));
    const input = within(rowFor("Sarah Chen")).getByRole("textbox", { name: "Name for Sarah Chen" });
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
    fireEvent.click(within(rowFor("Ben Kim")).getByRole("button", { name: "Open Ben Kim" }));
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
