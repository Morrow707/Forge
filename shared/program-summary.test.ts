/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import { MOST_LIFTS_NAMED, summarizeProgram, type LoggedSet } from "./program-summary";

const set = (exerciseName: string, date: string, weight: number, reps: number, unit = "lbs"): LoggedSet => ({ exerciseName, date, weight, reps, unit });

describe("a finished program's summary", () => {
  it("counts the sets typed and names the lift whose best set grew, first session to last", () => {
    const summary = summarizeProgram(12, 11, [
      set("Back Squat", "2026-11-02", 185, 5),
      set("Back Squat", "2026-11-02", 175, 5),
      set("Back Squat", "2026-12-14", 205, 5),
      set("Bench Press", "2026-11-03", 135, 8),
      set("Bench Press", "2026-12-15", 135, 8),
    ]);
    expect(summary).toMatchObject({ workoutsPlanned: 12, workoutsLogged: 11, setsLogged: 5 });
    expect(summary.lifts).toEqual([{ exerciseName: "Back Squat", unit: "lbs", first: { weight: 185, reps: 5 }, last: { weight: 205, reps: 5 }, gainPct: 10.8 }]);
  });

  it("does not name a lift logged on one day only, one that did not grow, or one whose unit changed", () => {
    const summary = summarizeProgram(8, 8, [
      set("Curl", "2026-11-02", 30, 10),
      set("Row", "2026-11-02", 100, 8),
      set("Row", "2026-12-01", 95, 8),
      set("Press", "2026-11-02", 100, 5, "lbs"),
      set("Press", "2026-12-01", 60, 5, "kg"),
    ]);
    expect(summary.lifts).toEqual([]);
  });

  it("leaves out a set with no weight or no reps, and names at most three lifts, the biggest gain first", () => {
    const grown = ["A", "B", "C", "D"].flatMap((name, at) => [set(name, "2026-11-02", 100, 5), set(name, "2026-12-01", 110 + at * 10, 5)]);
    const summary = summarizeProgram(8, 8, [...grown, set("E", "2026-11-02", 0, 5), set("E", "2026-12-01", 50, 0)]);
    expect(summary.setsLogged).toBe(8);
    expect(summary.lifts).toHaveLength(MOST_LIFTS_NAMED);
    expect(summary.lifts.map((l) => l.exerciseName)).toEqual(["D", "C", "B"]);
  });

  it("compares by weight where the reps are too many for an estimate", () => {
    const summary = summarizeProgram(6, 6, [set("Calf Raise", "2026-11-02", 90, 20), set("Calf Raise", "2026-12-01", 100, 20)]);
    expect(summary.lifts[0]).toMatchObject({ exerciseName: "Calf Raise", gainPct: 11.1 });
  });
});
