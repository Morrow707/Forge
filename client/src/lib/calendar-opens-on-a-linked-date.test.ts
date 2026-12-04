import { describe, expect, it } from "vitest";
import { linkedCalendarDate } from "./calendar-linked-date";

/* Hardy's "bring me to the calendar" after naming a day links `?date=YYYY-MM-DD` (2026-12-04). */
describe("a calendar link with a date", () => {
  it("reads the date as that local day, not UTC midnight", () => {
    const d = linkedCalendarDate("?date=2026-12-01");
    expect(d && [d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 1]);
  });
  it("ignores anything that is not a plain date", () => {
    expect(linkedCalendarDate("")).toBeNull();
    expect(linkedCalendarDate("?date=Dec%201")).toBeNull();
    expect(linkedCalendarDate("?assignmentId=3")).toBeNull();
  });
});
