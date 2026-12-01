import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/contracts";
import { addMonths, dueLine, monthGrid, monthTitle, rangeBounds, tasksByDay, tasksInRange } from "./today";

const TODAY = "2026-12-01"; // a Tuesday
const t = (id: string, due: string | null, over: Partial<Task> = {}): Task => ({
  id, ownerId: "u1", personId: "p1", kind: "follow_up", label: id, due, duePhrase: null, status: "open",
  doneAt: null, doneByNoteId: null, sourceNoteId: null, setBy: "ai", ...over,
});
const ids = (list: Task[]) => list.map((x) => x.id);

describe("today ranges", () => {
  const tasks = [
    t("overdue", "2026-11-20"), t("today", TODAY), t("tomorrow", "2026-12-02"), t("day7", "2026-12-08"),
    t("day8", "2026-12-09"), t("dec31", "2026-12-31"), t("jan", "2027-01-02"), t("undated", null),
    t("doneTomorrow", "2026-12-02", { status: "done", doneAt: "2026-12-01T15:00:00.000Z" }),
  ];

  it("[ai] each tab picks its own window", () => {
    expect(ids(tasksInRange(tasks, "today", TODAY))).toEqual(["overdue", "today"]);
    expect(ids(tasksInRange(tasks, "tomorrow", TODAY))).toEqual(["tomorrow"]);
    expect(ids(tasksInRange(tasks, "week", TODAY))).toEqual(["tomorrow", "day7"]);
    expect(ids(tasksInRange(tasks, "month", TODAY))).toEqual(["tomorrow", "day7", "day8", "dec31"]);
  });

  it("[ai] a task ticked on this visit stays in a future tab, with no date never shows", () => {
    expect(ids(tasksInRange(tasks, "tomorrow", TODAY, new Set(["doneTomorrow"])))).toEqual(["doneTomorrow", "tomorrow"]);
    for (const r of ["today", "tomorrow", "week", "month"] as const) expect(ids(tasksInRange(tasks, r, TODAY))).not.toContain("undated");
  });

  it("[ai] This month is empty on the last day of the month", () => {
    expect(rangeBounds("month", "2026-12-31")).toEqual({ from: "2027-01-01", to: "2026-12-31" });
    expect(tasksInRange(tasks, "month", "2026-12-31")).toEqual([]);
  });

  it("[ai] due line reads for past, today, tomorrow and later", () => {
    expect(dueLine("2026-11-20", TODAY)).toBe("Overdue since Fri, Nov 20");
    expect(dueLine(TODAY, TODAY)).toBe("Due today");
    expect(dueLine("2026-12-02", TODAY)).toBe("Due tomorrow");
    expect(dueLine("2026-12-04", TODAY)).toBe("Due Fri, Dec 4");
  });
});

describe("calendar helpers", () => {
  it("[ai] month grid starts on Sunday and covers whole weeks", () => {
    const dec = monthGrid("2026-12");
    expect(dec).toHaveLength(5);
    expect(dec[0][0]).toBe("2026-11-29");
    expect(dec[4][6]).toBe("2027-01-02");
    expect(dec.every((w) => w.length === 7)).toBe(true);
    const feb = monthGrid("2026-02"); // starts on a Sunday and has exactly 4 weeks
    expect([feb.length, feb[0][0], feb[3][6]]).toEqual([4, "2026-02-01", "2026-02-28"]);
  });

  it("[ai] months step across years and read as words", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthTitle("2026-12")).toBe("December 2026");
  });

  it("[ai] tasks group by due day, open first, undated left out", () => {
    const byDay = tasksByDay([t("b", TODAY, { status: "done" }), t("a", TODAY), t("x", null)]);
    expect(ids(byDay.get(TODAY)!)).toEqual(["a", "b"]);
    expect([...byDay.keys()]).toEqual([TODAY]);
  });
});
