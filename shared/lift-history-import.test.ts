/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- the numbers are the fixtures' own data, read off the rows above them */
import { describe, it, expect } from "vitest";
import {
  findHistoryColumns,
  readHistoryDate,
  readHistoryGrid,
  readHistoryNumber,
  skippedSentence,
  keepAndCollapse,
} from "./lift-history-import";

// Lift history from another app (2026-12-07): the export file's columns found by their headings,
// every set read, nothing invented.

const TODAY = "2026-12-07";

// The shape a set-per-row export takes: a workout title, a start time written "4 Jan 2023, 16:30",
// the weight's unit in its column heading, and rows that are not weight-and-reps sets.
const SET_PER_ROW = [
  ["title", "start_time", "exercise_title", "set_index", "set_type", "weight_lbs", "reps", "distance_miles", "duration_seconds"],
  ["Push", "4 Jan 2023, 16:30", "Bench Press (Barbell)", "0", "warmup", "95", "10", "", ""],
  ["Push", "4 Jan 2023, 16:30", "Bench Press (Barbell)", "1", "normal", "185", "5", "", ""],
  ["Push", "4 Jan 2023, 16:30", "Bench Press (Barbell)", "2", "normal", "185", "5", "", ""],
  ["Push", "4 Jan 2023, 16:30", "Bench Press (Barbell)", "3", "normal", "185", "5", "", ""],
  ["Push", "4 Jan 2023, 16:30", "Push Up", "0", "normal", "", "20", "", ""],
  ["Push", "4 Jan 2023, 16:30", "Plank", "0", "normal", "", "", "", "60"],
];

// A file with a weight column that names no unit and an ISO date-time.
const NO_UNIT = [
  ["Date", "Workout Name", "Exercise Name", "Set Order", "Weight", "Reps", "Notes"],
  ["2023-01-04 16:30:00", "Legs", "Squat (Barbell)", "1", "100", "5", ""],
  ["2023-01-06 16:30:00", "Legs", "Squat (Barbell)", "1", "105", "5", ""],
];

describe("an export file", () => {
  it("finds the date, exercise, weight and reps columns by their headings, and the unit in the weight heading", () => {
    const columns = findHistoryColumns(SET_PER_ROW);
    expect(columns).toMatchObject({ headingRow: 0, date: 1, exercise: 2, weight: 5, reps: 6, unitFromHeading: "lbs" });
  });

  it("finds a heading row a couple of lines down", () => {
    const withTitle = [["My training log"], [""], ...NO_UNIT];
    expect(findHistoryColumns(withTitle)?.headingRow).toBe(2);
  });

  it("reads every weight-and-reps set, collapses identical sets on a day, and counts what it left out", () => {
    const columns = findHistoryColumns(SET_PER_ROW)!;
    const { rows, skipped } = readHistoryGrid(SET_PER_ROW, columns, "kg", TODAY);
    expect(rows).toEqual([
      { exerciseNameAsWritten: "Bench Press (Barbell)", date: "2023-01-04", weight: 95, unit: "lbs", reps: 10, sets: 1, markedPr: false },
      { exerciseNameAsWritten: "Bench Press (Barbell)", date: "2023-01-04", weight: 185, unit: "lbs", reps: 5, sets: 3, markedPr: false },
    ]);
    expect(skipped.no_weight).toBe(2);
    expect(skippedSentence(skipped)).toMatch(/^2 rows left out: 2 with no weight/);
  });

  it("uses the athlete's own unit when the file names none", () => {
    const columns = findHistoryColumns(NO_UNIT)!;
    const { rows } = readHistoryGrid(NO_UNIT, columns, "kg", TODAY);
    expect(rows.map((r) => [r.date, r.weight, r.unit])).toEqual([["2023-01-04", 100, "kg"], ["2023-01-06", 105, "kg"]]);
  });

  it("reads a unit written per row, or beside the number", () => {
    const grid = [
      ["date", "exercise", "weight", "unit", "reps"],
      ["2024-03-02", "Deadlift", "140", "kg", "3"],
      ["2024-03-03", "Deadlift", "315 lbs", "", "3"],
    ];
    const { rows } = readHistoryGrid(grid, findHistoryColumns(grid)!, "kg", TODAY);
    expect(rows.map((r) => r.unit)).toEqual(["kg", "lbs"]);
    expect(rows[1].weight).toBe(315);
  });

  it("returns null for a file without all four columns, so it goes to the reader instead", () => {
    expect(findHistoryColumns([["Day 1", "Squat 3x5"], ["Day 2", "Bench 3x5"]])).toBeNull();
  });

  it("keeps a row whose date it cannot read, with no date, for the athlete to fill in", () => {
    const grid = [["date", "exercise", "weight", "reps"], ["last tuesday", "Bench Press", "135", "8"]];
    const { rows } = readHistoryGrid(grid, findHistoryColumns(grid)!, "lbs", TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0].date).toBeNull();
  });
});

describe("dates and numbers as exports write them", () => {
  it.each([
    ["2024-03-02", "2024-03-02"],
    ["2024-03-02 10:15:00", "2024-03-02"],
    ["3/2/2024", "2024-03-02"],
    ["03/02/24", "2024-03-02"],
    ["2 Mar 2024, 10:15", "2024-03-02"],
    ["Mar 2, 2024", "2024-03-02"],
    ["March 02 2024", "2024-03-02"],
  ])("reads %s", (raw, iso) => expect(readHistoryDate(raw, TODAY)).toBe(iso));

  it.each([["2024-02-30"], ["2027-01-01"], ["13/40/2024"], ["1889-01-01"], ["yesterday"]])(
    "refuses %s (impossible, future, or unreadable)",
    (raw) => expect(readHistoryDate(raw, TODAY)).toBeNull(),
  );

  it("reads a number with a comma or a unit beside it, and nothing from a word", () => {
    expect(readHistoryNumber("1,000")).toBe(1000);
    expect(readHistoryNumber("61.5 kg")).toBe(61.5);
    expect(readHistoryNumber("BW")).toBeNull();
  });
});

describe("what is never kept", () => {
  it("leaves out a weight past 2000 lb, reps past 100, and a row with no exercise", () => {
    const { rows, skipped } = keepAndCollapse([
      { exerciseNameAsWritten: "Squat", date: "2024-01-01", weight: 1000, unit: "kg", reps: 1, sets: 1, markedPr: false },
      { exerciseNameAsWritten: "Squat", date: "2024-01-01", weight: 100, unit: "lbs", reps: 500, sets: 1, markedPr: false },
      { exerciseNameAsWritten: " ", date: "2024-01-01", weight: 100, unit: "lbs", reps: 5, sets: 1, markedPr: false },
    ]);
    expect(rows).toHaveLength(0);
    expect(skipped).toEqual({ no_weight: 0, no_reps: 0, out_of_range: 2, no_exercise: 1 });
  });

  it("says nothing when nothing was left out", () => {
    expect(skippedSentence({ no_weight: 0, no_reps: 0, out_of_range: 0, no_exercise: 0 })).toBeNull();
  });
});
