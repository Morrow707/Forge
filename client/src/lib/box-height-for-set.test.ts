/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import { boxHeightInchesFromSets } from "./box-height-for-set";

/** 2026-12-21: set 2 of the box jumps had no box typed on its own row and was read with no box. */
const set = (setNumber: number, boxHeight: string | null, boxHeightUnit: "in" | "m" | null = "in") => ({ setNumber, boxHeight, boxHeightUnit });

describe("the box a jump is filmed onto", () => {
  it("is the one typed on the set being filmed", () => {
    expect(boxHeightInchesFromSets([set(1, "24"), set(2, "30")], 2)).toBe(30);
  });

  it("is the earlier set's when this set's own box is blank (the 12-21 set 2)", () => {
    expect(boxHeightInchesFromSets([set(1, "24"), set(2, null), set(3, "30")], 2)).toBe(24);
    expect(boxHeightInchesFromSets([set(1, "24"), set(2, ""), set(3, null)], 3)).toBe(24);
  });

  it("is a later set's when no earlier set has one, and the first typed one when no set is being filmed", () => {
    expect(boxHeightInchesFromSets([set(1, null), set(2, "24")], 1)).toBe(24);
    expect(boxHeightInchesFromSets([set(1, "24"), set(2, "30")], null)).toBe(24);
  });

  it("reads metres, and is nothing when no set has a box", () => {
    expect(boxHeightInchesFromSets([set(1, "0.61", "m")], 1)).toBeCloseTo(24.02, 1);
    expect(boxHeightInchesFromSets([set(1, null), set(2, "0")], 1)).toBeNull();
  });
});
