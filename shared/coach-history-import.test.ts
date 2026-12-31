import { describe, expect, it } from "vitest";
import { findHistoryColumns } from "./lift-history-import";
import {
  findPeopleColumns,
  keepAndCollapseByWorkout,
  matchSheetAthlete,
  readCoachHistoryGrid,
  type CoachRawRow,
} from "./coach-history-import";

const TODAY = "2026-12-31";
const line = (over: Partial<CoachRawRow> = {}): CoachRawRow => ({
  exerciseNameAsWritten: "Back Squat",
  date: "2024-09-02",
  weight: 225,
  unit: "lbs",
  reps: 5,
  sets: 1,
  markedPr: false,
  athleteNameAsWritten: "Jordan Reyes",
  workoutLabel: "Week 1 Day 1",
  ...over,
});

describe("a coach's old sheet, read by athlete and by workout", () => {
  it("collapses identical lines only inside one athlete's one workout", () => {
    const { rows } = keepAndCollapseByWorkout([
      line(),
      line(),
      line({ athleteNameAsWritten: "Sam Lee" }),
      line({ workoutLabel: "Week 1 Day 2" }),
    ]);
    expect(rows.map((r) => [r.athleteNameAsWritten, r.workoutLabel, r.sets])).toEqual([
      ["Jordan Reyes", "Week 1 Day 1", 2],
      ["Sam Lee", "Week 1 Day 1", 1],
      ["Jordan Reyes", "Week 1 Day 2", 1],
    ]);
  });

  it("numbers every kept row in the order the sheet wrote it", () => {
    const { rows } = keepAndCollapseByWorkout([
      line({ exerciseNameAsWritten: "Back Squat" }),
      line({ exerciseNameAsWritten: "Bench Press", weight: 185 }),
      line({ exerciseNameAsWritten: "Row", weight: 135 }),
    ]);
    expect(rows.map((r) => [r.exerciseNameAsWritten, r.position])).toEqual([["Back Squat", 0], ["Bench Press", 1], ["Row", 2]]);
  });

  it("leaves out a line with no weight and says how many", () => {
    const { rows, skipped } = keepAndCollapseByWorkout([line(), line({ weight: null })]);
    expect(rows).toHaveLength(1);
    expect(skipped.no_weight).toBe(1);
  });

  it("treats names that differ only in capitals as one athlete's group", () => {
    const { rows } = keepAndCollapseByWorkout([line(), line({ athleteNameAsWritten: "JORDAN REYES" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].sets).toBe(2);
  });

  it("finds the athlete and workout columns of a spreadsheet by their headings", () => {
    expect(findPeopleColumns(["Athlete Name", "Session", "Date", "Exercise", "Weight", "Reps"])).toEqual({ athlete: 0, workout: 1 });
    expect(findPeopleColumns(["Date", "Exercise", "Weight", "Reps"])).toEqual({ athlete: null, workout: null });
  });

  it("reads a team grid row by row, each set with its athlete and workout", () => {
    const grid = [
      ["Player", "Workout", "Date", "Exercise", "Weight (kg)", "Reps"],
      ["Jordan Reyes", "Lower", "9/2/2024", "Back Squat", "100", "5"],
      ["Sam Lee", "Lower", "9/2/2024", "Back Squat", "140", "3"],
    ];
    const columns = findHistoryColumns(grid);
    expect(columns).not.toBeNull();
    const { rows } = readCoachHistoryGrid(grid, columns!, findPeopleColumns(grid[0]), "lbs", TODAY);
    expect(rows).toEqual([
      expect.objectContaining({ athleteNameAsWritten: "Jordan Reyes", workoutLabel: "Lower", date: "2024-09-02", weight: 100, unit: "kg", reps: 5 }),
      expect.objectContaining({ athleteNameAsWritten: "Sam Lee", workoutLabel: "Lower", weight: 140, reps: 3 }),
    ]);
  });
});

describe("who a name on the sheet is", () => {
  const roster = [
    { id: 1, name: "Jordan Reyes" },
    { id: 2, name: "Sam Lee" },
    { id: 3, name: "Sam Ortiz" },
  ];

  it("takes a full name, and a last-name-first name", () => {
    expect(matchSheetAthlete("Jordan Reyes", roster)).toEqual({ status: "matched", athleteId: 1 });
    expect(matchSheetAthlete("Lee, Sam", roster)).toEqual({ status: "matched", athleteId: 2 });
  });

  it("never picks between two athletes a name fits", () => {
    expect(matchSheetAthlete("Sam", roster)).toEqual({ status: "ambiguous", candidateIds: [2, 3] });
  });

  it("proposes nobody for a name that is not on the roster", () => {
    expect(matchSheetAthlete("Taylor Kim", roster)).toEqual({ status: "unmatched" });
  });
});
