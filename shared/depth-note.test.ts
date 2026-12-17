import { describe, expect, it } from "vitest";
import { averageRomCm, depthNoteFor } from "./depth-note";

const SQUAT_LAST_WEEK = { date: "2026-12-17", romCm: 74 };
const SIX_INCHES_SHALLOWER = 74 - 6 * 2.54;

describe("the depth note", () => {
  it("says Scott's six inches on a back squat, in inches", () => {
    expect(depthNoteFor(SIX_INCHES_SHALLOWER, SQUAT_LAST_WEEK, "in")).toMatchObject({ direction: "less", amount: 6, unit: "in" });
  });

  it("says a deeper session too, in cm for a kg lifter", () => {
    expect(depthNoteFor(90, SQUAT_LAST_WEEK, "cm")).toMatchObject({ direction: "more", amount: 16, unit: "cm" });
  });

  it("stays quiet inside the camera's own scatter", () => {
    expect(depthNoteFor(70, SQUAT_LAST_WEEK, "in")).toBeNull();
    // A bench reads 26% apart between sessions with nothing changed; 12% is not a note.
    expect(depthNoteFor(30.8, { date: "2026-12-15", romCm: 35 }, "in")).toBeNull();
  });

  it("needs a real change in centimetres, not just a share of a small range", () => {
    expect(depthNoteFor(16, { date: "2026-12-10", romCm: 20 }, "in")).toBeNull();
  });

  it("draws nothing with no filmed set today or no earlier session", () => {
    expect(depthNoteFor(null, SQUAT_LAST_WEEK, "in")).toBeNull();
    expect(depthNoteFor(60, null, "in")).toBeNull();
  });

  it("averages only the sets the camera measured", () => {
    expect(averageRomCm([{ romCm: 70 }, { romCm: null }, { romCm: 74 }, {}])).toBe(72);
    expect(averageRomCm([{ romCm: null }])).toBeNull();
  });
});
