import { describe, expect, it } from "vitest";
import { resolveDate, todayIn } from "./dates";

// E22–E29 from edge-cases.md. The [manual] ones (E23, E25, E27) are in dates.test.ts.
describe("resolveDate", () => {
  it("dates › in 2 wks from Oct 21 is Nov 4", () => {
    expect(resolveDate("follow up in 2 wks", "2026-10-21")).toEqual({ date: "2026-11-04", rule: "relative_weeks", ask: false });
  });

  it("dates › in 10 days crosses into December", () => {
    expect(resolveDate("in 10 days", "2026-11-25")).toMatchObject({ date: "2026-12-05", ask: false });
  });

  it("dates › in jan means Mon Jan 4 of next year", () => {
    expect(resolveDate("reach out in jan", "2026-11-20")).toMatchObject({ date: "2027-01-04", ask: false });
    expect(resolveDate("pre-app", "2026-11-20")).toMatchObject({ date: "2027-01-04", ask: false });
  });

  it("dates › vague phrase gives no date and asks", () => {
    for (const phrase of ["soon", "down the line", "closer to apps", "later"]) {
      expect(resolveDate(phrase, "2026-10-21"), phrase).toEqual({ date: null, rule: "vague", ask: true });
    }
  });

  it("dates › impossible or past date asks", () => {
    expect(resolveDate("call on Nov 31", "2026-10-06")).toEqual({ date: null, rule: "impossible_date", ask: true });
    expect(resolveDate("call 10/4", "2026-10-06")).toEqual({ date: null, rule: "past_date", ask: true });
  });

  it("matches the examples in the data formats doc", () => {
    expect(resolveDate("after Thanksgiving", "2026-11-23")).toEqual({ date: "2026-11-30", rule: "monday_after_holiday", ask: true });
    expect(resolveDate("soon", "2026-11-23")).toEqual({ date: null, rule: "vague", ask: true });
  });

  it("this week means Friday", () => {
    expect(resolveDate("this week", "2026-10-21")).toMatchObject({ date: "2026-10-23", ask: false }); // Wed → Fri
    expect(resolveDate("this week", "2026-10-23")).toMatchObject({ date: "2026-10-23", ask: false }); // Fri → same day
    expect(resolveDate("this week", "2026-10-24")).toMatchObject({ ask: true }); // Sat: the week is over
    expect(resolveDate("later this week", "2026-10-21")).toMatchObject({ date: "2026-10-23" });
  });

  it("next week means the Monday after", () => {
    expect(resolveDate("next week", "2026-10-28")).toMatchObject({ date: "2026-11-02", ask: false });
    expect(resolveDate("next week", "2026-11-02")).toMatchObject({ date: "2026-11-09" }); // written on a Monday
  });

  it("next Friday on any other day is the coming Friday, without asking", () => {
    expect(resolveDate("next Friday", "2026-11-25")).toEqual({ date: "2026-11-27", rule: "next_weekday", ask: false });
  });

  it("a plain weekday is the next one after today", () => {
    expect(resolveDate("on friday", "2026-11-27")).toMatchObject({ date: "2026-12-04" });
    expect(resolveDate("tues", "2026-11-27")).toMatchObject({ date: "2026-12-01" });
  });

  it("handles word amounts, months and tomorrow", () => {
    expect(resolveDate("in a couple weeks", "2026-10-21")).toMatchObject({ date: "2026-11-04" });
    expect(resolveDate("in a week", "2026-10-21")).toMatchObject({ date: "2026-10-28" });
    expect(resolveDate("in 1 month", "2027-01-31")).toMatchObject({ date: "2027-02-28" });
    expect(resolveDate("tomorrow", "2026-12-31")).toMatchObject({ date: "2027-01-01" });
  });

  it("an explicit future date is used as written", () => {
    expect(resolveDate("call Nov 30", "2026-11-23")).toEqual({ date: "2026-11-30", rule: "explicit_date", ask: false });
    expect(resolveDate("12/4", "2026-11-23")).toMatchObject({ date: "2026-12-04" });
  });

  it("a month name passed this year means next year", () => {
    expect(resolveDate("early march", "2026-10-21")).toMatchObject({ date: "2027-03-01" });
    expect(resolveDate("in december", "2026-10-21")).toMatchObject({ date: "2026-12-07" });
  });

  it("does not read a name like Marcus or the word may as a month", () => {
    expect(resolveDate("whenever marcus is free", "2026-10-21")).toMatchObject({ date: null, ask: true });
    expect(resolveDate("we may chat again", "2026-10-21")).toMatchObject({ date: null, ask: true });
  });

  it("an unknown phrase gives no date and asks", () => {
    expect(resolveDate("when the deal closes", "2026-10-21")).toEqual({ date: null, rule: "unknown", ask: true });
    expect(resolveDate("", "2026-10-21")).toMatchObject({ date: null, ask: true });
  });
});

describe("todayIn", () => {
  it("gives the calendar day in the user's time zone, not UTC", () => {
    const lateEvening = new Date("2026-11-30T03:30:00Z"); // 10:30 pm Nov 29 in New York
    expect(todayIn("America/New_York", lateEvening)).toBe("2026-11-29");
    expect(todayIn("UTC", lateEvening)).toBe("2026-11-30");
  });
});
