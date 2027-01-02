/* eslint-disable ts-patterns/no-magic-numbers -- a test's own dates and counts */
import { describe, expect, it } from "vitest";
import { weekStartOf, weeklyGoalProgress } from "./weekly-goal";

describe("the weekly goal", () => {
  it("starts a week on Monday, on a Monday, a Wednesday and a Sunday", () => {
    expect(weekStartOf("2027-01-04")).toBe("2027-01-04");
    expect(weekStartOf("2027-01-06")).toBe("2027-01-04");
    expect(weekStartOf("2027-01-10")).toBe("2027-01-04");
    expect(weekStartOf("2027-01-03")).toBe("2026-12-28");
  });

  it("counts a day once, and only days up to today in this week", () => {
    const p = weeklyGoalProgress(3, "2027-01-06", ["2027-01-04", "2027-01-04", "2027-01-05", "2027-01-08", "2027-01-03"]);
    expect(p).toMatchObject({ goal: 3, weekStart: "2027-01-04", thisWeek: 2, met: false });
  });

  it("counts the weeks in a row that met the goal, and adds this week once it has", () => {
    const lastWeek = ["2026-12-28", "2026-12-30"];
    const weekBefore = ["2026-12-21", "2026-12-23"];
    const missed = ["2026-12-14"];
    const notYet = weeklyGoalProgress(2, "2027-01-05", [...lastWeek, ...weekBefore, ...missed, "2027-01-04"]);
    expect(notYet).toMatchObject({ thisWeek: 1, met: false, weeksInARow: 2 });
    const now = weeklyGoalProgress(2, "2027-01-06", [...lastWeek, ...weekBefore, ...missed, "2027-01-04", "2027-01-06"]);
    expect(now).toMatchObject({ thisWeek: 2, met: true, weeksInARow: 3 });
  });

  it("has no streak when last week missed, and says how the week is going with no goal set", () => {
    expect(weeklyGoalProgress(3, "2027-01-06", ["2026-12-28", "2027-01-04"]).weeksInARow).toBe(0);
    expect(weeklyGoalProgress(null, "2027-01-06", ["2027-01-04"])).toMatchObject({ goal: null, thisWeek: 1, met: false, weeksInARow: 0 });
  });
});
