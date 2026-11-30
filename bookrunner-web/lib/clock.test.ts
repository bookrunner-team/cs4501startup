import { describe, expect, it } from "vitest";
import { addDaysISO, formatDay, todayISO } from "./clock";

describe("clock", () => {
  it("[ai] gives today's date in the user's time zone, not UTC", () => {
    // 03:30 UTC on Nov 30 is still the evening of Nov 29 in Virginia.
    const now = new Date("2026-11-30T03:30:00Z");
    expect(todayISO(now, "America/New_York")).toBe("2026-11-29");
    expect(todayISO(now, "UTC")).toBe("2026-11-30");
  });

  it("[ai] falls back to the device zone when the zone name is bad", () => {
    expect(todayISO(new Date("2026-06-15T12:00:00Z"), "Not/AZone")).toMatch(/^2026-06-1[45]$/);
  });

  it("[ai] adds days across months and years", () => {
    expect(addDaysISO("2026-11-29", 1)).toBe("2026-11-30");
    expect(addDaysISO("2026-11-25", 10)).toBe("2026-12-05");
    expect(addDaysISO("2026-12-28", 14)).toBe("2027-01-11");
    expect(addDaysISO("2026-12-01", -2)).toBe("2026-11-29");
  });

  it("[ai] formats a day the way the page shows it", () => {
    expect(formatDay("2026-11-30")).toBe("Mon, Nov 30");
    expect(formatDay("2027-01-04")).toBe("Mon, Jan 4");
  });
});
