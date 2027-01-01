/**
 * THE WORKOUT PICKER BUILDS A WHOLE WEEK (2027-01-01), on a copy of the library.
 */
import { describe, expect, it } from "vitest";
import FIXTURE from "./workout-picker-library.fixture.json";
import { DEFAULT_PICKER_CHOICES as BASE, PICKER_CATEGORIES, prepareLibrary, type PickerExercise } from "./workout-picker";
import { PICKER_WEEK_DAYS, buildWeek, weekDates, weekPlan, workoutOfTheDay } from "./workout-picker-week";

const ROWS = FIXTURE as unknown as [string, number, string, string, string | null, number, number][];
const LIB = prepareLibrary(ROWS.map(([name, cat, m, eq, mv, uni, core], at): PickerExercise => ({ id: at + 1, name, cat: PICKER_CATEGORIES[cat], m, eq, mv, uni: uni === 1, core: core === 1, video: null })));
const MONDAY = "2027-01-04";
const FOUR = 4;
const MOST_SHARED = 1;

describe("the workout picker builds a whole week", () => {
  it("lays out a split with one day per day asked for", () => {
    PICKER_WEEK_DAYS.forEach((days) => {
      expect(weekPlan(days)).toHaveLength(days);
      expect(buildWeek(LIB, BASE, days)).toHaveLength(days);
    });
    expect(weekPlan(FOUR)).toEqual(["upper", "lower", "upper", "lower"]);
  });

  it("gives every day a session, and does not repeat a main lift across the week", () => {
    PICKER_WEEK_DAYS.forEach((days) => {
      const week = buildWeek(LIB, BASE, days);
      week.forEach((d) => expect(d.workout.items.length).toBeGreaterThan(0));
      const mains = week.flatMap((d) => d.workout.items.filter((it) => it.role === "main").map((it) => it.e.base));
      expect(mains.length - new Set(mains).size).toBeLessThanOrEqual(MOST_SHARED);
    });
  });

  it("spreads the days through the week from the start date, in order", () => {
    expect(weekDates(MONDAY, FOUR)).toEqual(["2027-01-04", "2027-01-05", "2027-01-07", "2027-01-08"]);
    PICKER_WEEK_DAYS.forEach((days) => {
      const dates = weekDates(MONDAY, days);
      expect(dates).toHaveLength(days);
      expect([...dates].sort()).toEqual(dates);
      expect(new Set(dates).size).toBe(days);
    });
  });

  it("shuffles one day and leaves the others as they were", () => {
    const before = buildWeek(LIB, BASE, FOUR);
    const after = buildWeek(LIB, BASE, FOUR, {}, [0, 1, 0, 0]);
    const names = (d: (typeof before)[number]) => d.workout.items.map((it) => it.e.name).join("|");
    expect(names(after[0])).toBe(names(before[0]));
    expect(names(after[1])).not.toBe(names(before[1]));
  });

  it("gives the same workout of the day all day and another body area tomorrow", () => {
    const today = workoutOfTheDay(BASE, "2027-01-04");
    expect(workoutOfTheDay(BASE, "2027-01-04")).toEqual(today);
    const tomorrow = workoutOfTheDay(BASE, "2027-01-05");
    expect(tomorrow.seed).toBe(today.seed + 1);
    expect(tomorrow.area).not.toBe(today.area);
    expect(buildWeek(LIB, today, FOUR).length).toBe(FOUR);
  });
});

