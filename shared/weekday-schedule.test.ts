import { describe, expect, it } from "vitest";
import {
  SKIPPED_OCCURRENCE,
  ScheduleError,
  addDaysIso,
  layOutOnWeekdays,
  weekdayOfIso,
  weekdaysNamedIn,
  type ScheduleWeek,
} from "./weekday-schedule";

// Scott, 2026-12-29: "if I select Monday it repeats every Monday, but if it's a super basic program
// for gen pop I could click Monday Wednesday and Friday ... today is the 29, day I didn't want to
// end until the last Tuesday in Feb, it would repeat every Tuesday until that day".
const TUESDAY = 2;
const MONDAY = 1;
const WEDNESDAY = 3;
const FRIDAY = 5;
const START = "2026-12-29"; // a Tuesday
const LAST_TUESDAY_IN_FEB = "2027-02-23";
const TUESDAYS_IN_RANGE = 9;

const oneDay: ScheduleWeek[] = [{ weekNumber: 1, days: [{ id: 10, dayNumber: 1, isRestDay: false }] }];
const threeDayWithRest: ScheduleWeek[] = [
  {
    weekNumber: 1,
    days: [
      { id: 1, dayNumber: 1, isRestDay: false },
      { id: 2, dayNumber: 2, isRestDay: true },
      { id: 3, dayNumber: 3, isRestDay: false },
      { id: 4, dayNumber: 4, isRestDay: false },
    ],
  },
];

const placedDates = (overrides: Record<string, string>) =>
  Object.values(overrides).filter((v) => v !== SKIPPED_OCCURRENCE).sort();

describe("a program laid on chosen weekdays", () => {
  it("puts a one-day program on every Tuesday through the last Tuesday in February", () => {
    const layout = layOutOnWeekdays({ weeks: oneDay, weekdays: [TUESDAY], from: START, endDate: LAST_TUESDAY_IN_FEB });
    const dates = placedDates(layout.dateOverrides);
    expect(dates).toHaveLength(TUESDAYS_IN_RANGE);
    expect(dates.every((d) => weekdayOfIso(d) === TUESDAY)).toBe(true);
    expect(dates[0]).toBe(START);
    expect(layout.lastDate).toBe(LAST_TUESDAY_IN_FEB);
    expect(layout.placed).toBe(TUESDAYS_IN_RANGE);
  });

  it("puts day 1 on Monday, day 2 on Wednesday, day 3 on Friday, and skips the rest day", () => {
    const layout = layOutOnWeekdays({
      weeks: threeDayWithRest,
      weekdays: [MONDAY, WEDNESDAY, FRIDAY],
      from: "2027-01-04",
      endDate: "2027-01-08",
    });
    expect(layout.dateOverrides["1@1"]).toBe("2027-01-04");
    expect(layout.dateOverrides["2@1"]).toBe(SKIPPED_OCCURRENCE);
    expect(layout.dateOverrides["3@1"]).toBe("2027-01-06");
    expect(layout.dateOverrides["4@1"]).toBe("2027-01-08");
    expect(layout.durationWeeks).toBe(1);
  });

  it("keeps cycling the program until the end date and takes nothing past it", () => {
    const layout = layOutOnWeekdays({ weeks: threeDayWithRest, weekdays: [MONDAY, WEDNESDAY, FRIDAY], from: "2027-01-04", endDate: "2027-01-15" });
    const dates = placedDates(layout.dateOverrides);
    expect(dates).toEqual(["2027-01-04", "2027-01-06", "2027-01-08", "2027-01-11", "2027-01-13", "2027-01-15"]);
    expect(layout.durationWeeks).toBe(2);
  });

  it("leaves a logged day where it was done and runs long enough to keep it", () => {
    const fixed = new Map([["10@5", "2026-12-20"]]);
    const layout = layOutOnWeekdays({ weeks: oneDay, weekdays: [TUESDAY], from: START, endDate: "2027-01-05", fixed });
    expect(layout.dateOverrides["10@5"]).toBe("2026-12-20");
    expect(layout.durationWeeks).toBeGreaterThanOrEqual(5);
    // The kept day takes no Tuesday.
    expect(placedDates(layout.dateOverrides)).toEqual(["2026-12-20", START, "2027-01-05"]);
  });

  it("says why it cannot place anything, in a sentence", () => {
    expect(() => layOutOnWeekdays({ weeks: oneDay, weekdays: [], from: START, endDate: LAST_TUESDAY_IN_FEB })).toThrow(ScheduleError);
    expect(() => layOutOnWeekdays({ weeks: oneDay, weekdays: [TUESDAY], from: START, endDate: "2026-12-01" })).toThrow("before the first day");
    expect(() => layOutOnWeekdays({ weeks: oneDay, weekdays: [MONDAY], from: START, endDate: addDaysIso(START, 1) })).toThrow("None of those days");
    expect(() => layOutOnWeekdays({ weeks: oneDay, weekdays: [TUESDAY], from: START, endDate: "2030-01-01" })).toThrow("two years");
  });
});

describe("a day whose title names a weekday", () => {
  it("lands on that weekday, not the next ticked one (Scott: a 'Monday' day put on a Saturday)", () => {
    const named: ScheduleWeek[] = [
      {
        weekNumber: 1,
        days: [
          { id: 1, dayNumber: 1, isRestDay: false, namedWeekday: MONDAY },
          { id: 2, dayNumber: 2, isRestDay: false, namedWeekday: WEDNESDAY },
          { id: 3, dayNumber: 3, isRestDay: false, namedWeekday: FRIDAY },
        ],
      },
    ];
    // Starting on a Tuesday: the Monday day waits for Monday, not Wednesday.
    const layout = layOutOnWeekdays({ weeks: named, weekdays: [MONDAY, WEDNESDAY, FRIDAY], from: START, endDate: "2027-01-08" });
    expect(layout.dateOverrides["1@1"]).toBe("2027-01-04");
    expect(layout.dateOverrides["2@1"]).toBe("2027-01-06");
    expect(layout.dateOverrides["3@1"]).toBe("2027-01-08");
  });
});

describe("the weekdays a program's own day titles name", () => {
  it("reads the day names out of titles like the ones on Taylor's program", () => {
    expect(weekdaysNamedIn(["Day 1, WK 1, Monday: Lower Body A", "Day 6, WK 1, Saturday: Upper Body A", "Tues - Conditioning"])).toEqual([1, 2, 6]);
  });
  it("does not read a weekday into an ordinary word", () => {
    expect(weekdaysNamedIn(["Sunrise run", "Monster sets", "Wednesdays-ish", "Frisbee"])).toEqual([]);
  });
});
