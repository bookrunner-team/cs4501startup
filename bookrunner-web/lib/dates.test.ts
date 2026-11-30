import { describe, expect, it } from "vitest";
import { addDays, resolveDate } from "./dates";

describe("dates", () => {
  // Example pattern (not one of yours): delete or keep it
  it("addDays adds 3 days", () => {
    expect(addDays("2026-11-01", 3)).toBe("2026-11-04");
  });

  // Your three tests go here
  it("[manual] dates › after Thanksgiving 2026 is Mon Nov 30", () => {
    const result = resolveDate("after Thanksgiving", "2026-11-23");
    expect(result.date).toBe("2026-11-30");
    expect(result.ask).toBe(true); 
  });
  it("[manual] dates › in 2 wks from Dec 28 is Jan 11 2027", () => {
    const result = resolveDate("in 2 wks", "2026-12-28");
    expect(result.date).toBe("2027-01-11");
    expect(result.ask).toBe(false); 
  });
  it("[manual] dates › next Friday written on a Friday is 7 days later and asks", () => {
    const result = resolveDate("next Friday", "2026-11-27");
    expect(result.date).toBe("2026-12-04");
    expect(result.ask).toBe(true); 
  });


});