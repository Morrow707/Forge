import { describe, expect, it } from "vitest";
import CASES from "./workout-picker-start-weight.cases.json";
import { startingWeightFor, topOfReps } from "./workout-picker-start-weight";

describe("the picker's suggested starting weight", () => {
  it.each(CASES.tops)("reads the top of '$reps'", ({ reps, want }) => {
    expect(topOfReps(reps)).toBe(want);
  });

  it("reads no rep count from nothing", () => {
    expect(topOfReps(null)).toBeNull();
    expect(startingWeightFor(undefined, CASES.weights[0].today, false)).toBeNull();
  });

  it.each(CASES.weights)("$why", ({ last, today, lighter, want }) => {
    expect(startingWeightFor(last, today, lighter)).toEqual(want);
  });
});
