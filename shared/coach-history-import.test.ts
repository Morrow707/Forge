import { describe, expect, it } from "vitest";
import { findHistoryColumns } from "./lift-history-import";
import {
  applyRowEdits,
  incompleteAsRow,
  weightsWorthChecking,
  type RowEdit,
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

describe("the look-over before saving", () => {
  const set = (weight: number, reps: number, sets: number) => ({ exerciseNameAsWritten: "Bench Press", unit: "lbs" as const, weight, reps, sets });
  const rows = [set(185, 5, 3), set(225, 3, 1), set(135, 8, 2)];

  it("keeps a row as read when nothing was typed over it", () => {
    expect(applyRowEdits(rows, new Map(), new Set())).toEqual([
      { index: 0, row: rows[0], edited: false, valid: true },
      { index: 1, row: rows[1], edited: false, valid: true },
      { index: 2, row: rows[2], edited: false, valid: true },
    ]);
  });

  it("saves what was typed over, and only that field", () => {
    const out = applyRowEdits(rows, new Map([[0, { weight: 195 }]]), new Set());
    expect(out[0]).toEqual({ index: 0, row: set(195, 5, 3), edited: true, valid: true });
  });

  it("leaves out a row taken off, and keeps the others' places", () => {
    expect(applyRowEdits(rows, new Map(), new Set([1])).map((r) => r.index)).toEqual([0, 2]);
  });

  it("marks a row with an emptied, zero or fractional-reps box, and never invents a number for it", () => {
    const out = applyRowEdits(rows, new Map<number, RowEdit>([[0, { weight: null }], [1, { reps: 0 }], [2, { sets: 1.5 }]]), new Set());
    expect(out.map((r) => r.valid)).toEqual([false, false, false]);
    expect(out[0].row).toEqual(rows[0]);
  });

  it("marks a number the reader itself would not keep as a lift, and a line with no lift name", () => {
    const out = applyRowEdits(rows, new Map<number, RowEdit>([[0, { weight: 2350 }], [1, { exerciseNameAsWritten: "  " }]]), new Set());
    expect(out.map((r) => r.valid)).toEqual([false, false, true]);
  });

  it("takes a lift name typed over a line", () => {
    const out = applyRowEdits(rows, new Map<number, RowEdit>([[2, { exerciseNameAsWritten: "Incline Bench" }]]), new Set());
    expect(out[2]).toMatchObject({ valid: true, edited: true, row: { exerciseNameAsWritten: "Incline Bench", weight: 135 } });
  });

  it("lists a line the sheet showed without a weight, with that box empty and the rest as read", () => {
    const { rows: kept, incomplete } = keepAndCollapseByWorkout([line(), line({ exerciseNameAsWritten: "Bench Press", weight: null, reps: 8 })]);
    expect(kept).toHaveLength(1);
    expect(incomplete).toEqual([expect.objectContaining({ exerciseNameAsWritten: "Bench Press", weight: null, reps: 8, problem: "no_weight", athleteNameAsWritten: "Jordan Reyes", workoutLabel: "Week 1 Day 1" })]);
    const { row, edit } = incompleteAsRow(incomplete[0]);
    expect(edit).toEqual({ weight: null, reps: 8, sets: 1 });
    // Listed and not savable until the box is filled; filled, it is an ordinary row.
    expect(applyRowEdits([row], new Map([[0, edit]]), new Set())[0].valid).toBe(false);
    expect(applyRowEdits([row], new Map([[0, { ...edit, weight: 155 }]]), new Set())[0]).toMatchObject({ valid: true, row: { weight: 155, reps: 8 } });
  });

  it("points out a weight far above or far below the same lifter's other sets of that lift", () => {
    const set = (index: number, weight: number, who = "jordan", lift = "Bench Press") => ({ index, who, exerciseNameAsWritten: lift, weight, unit: "lbs" as const });
    const flagged = weightsWorthChecking([
      set(0, 185), set(1, 185), set(2, 195), set(3, 1850), set(4, 18),
      // A warm-up is light on purpose and is not pointed out.
      set(5, 95),
      // Another lifter's heavier bench is their own usual.
      set(6, 315, "sam"), set(7, 315, "sam"), set(8, 325, "sam"),
      // Two sets of a lift are too few to have a usual.
      set(9, 100, "jordan", "Curl"), set(10, 900, "jordan", "Curl"),
    ]);
    expect([...flagged].sort((a, b) => a - b)).toEqual([3, 4]);
  });
});
