/* eslint-disable ts-patterns/no-magic-numbers -- a test: the numbers are the takes' own */
/* THE MEAN'S DISTANCE AND THE RANGE COME OFF THE SAME SERIES (driveDistanceFromRaw, 2026-12-21).
 *
 * A rep's reported range is read off the raw points. Its mean speed divided the SMOOTHED travel
 * over the drive window by that window's time, and the smoother overshoots each turning point: on
 * every one of the twenty takes of 2026-12-18 the mean's distance ran 3.2-6.7% longer than the
 * range, so the mean read that much high against a sensor whose mean is its range over its time.
 * A switch in each upper-body lift's own record; the legs keep the smoothed travel. */
import { describe, expect, it } from "vitest";
import { FITTED_OVERRIDES, SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import captures18 from "./__fixtures__/ovr-2026-12-18-export.json";
import truth18 from "./__fixtures__/ovr-2026-12-18-truth.json";
import { replayCapture, type StoredCapture } from "./capture-replay";

const CAPTURES = captures18 as unknown as (StoredCapture & { setId: string })[];
const TRUTH = (truth18 as unknown as { sets: Record<string, { meanVelocityMps: number; romCm: number }> }).sets;
const UPPER = ["Bench Press", "Dumbbell Shoulder Press", "Single-Arm Dumbbell Row"] as const;
const overrides = FITTED_OVERRIDES as unknown as Record<string, Record<string, number>>;

/** The take replayed with the switch forced to `value` on its own lift, and the record put back. */
function replayWith(capture: StoredCapture, value: number) {
  const before = overrides[capture.exerciseName];
  overrides[capture.exerciseName] = { ...before, driveDistanceFromRaw: value };
  try {
    return replayCapture(capture).metrics!;
  } finally {
    overrides[capture.exerciseName] = before;
  }
}
const setsOf = (lift: string) => CAPTURES.filter((c) => c.exerciseName === lift);
const meanAbs = (xs: number[]) => xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length;
const meanErr = (c: StoredCapture & { setId: string }, value: number) =>
  (replayWith(c, value).meanVelocityMps! / TRUTH[c.setId].meanVelocityMps - 1) * 100;
/** How much longer the mean's distance is than the range, summed over a set's reps. */
const driveOverRange = (c: StoredCapture, value: number) => {
  const reps = replayWith(c, value).repBreakdown;
  return reps.reduce((s, r) => s + (r.windows?.driveRomCm ?? 0), 0) / reps.reduce((s, r) => s + (r.romCm ?? 0), 0);
};

describe("which lifts read the mean off the raw travel", () => {
  it("the three upper-body lifts and the squat do; the shared record and the other lifts do not", () => {
    expect(SHARED_CAMERA_TUNABLES.driveDistanceFromRaw).toBe(0);
    UPPER.forEach((lift) => expect(cameraTunablesFor(lift).values.driveDistanceFromRaw, lift).toBe(1));
    // The squat joined on 2026-12-21 (its four clean sets that day and the five of 12-17).
    expect(cameraTunablesFor("Back Squat").values.driveDistanceFromRaw).toBe(1);
    ["Romanian Deadlift", "Pendlay Row", "Barbell Shoulder Press"].forEach((lift) =>
      expect(cameraTunablesFor(lift).values.driveDistanceFromRaw, lift).toBe(0),
    );
  });
});

describe("the press and the row of 2026-12-18, replayed both ways", () => {
  it("on the smoothed travel the mean's distance ran more than 3% longer than the range on every set", () => {
    const ratios = [...setsOf("Dumbbell Shoulder Press"), ...setsOf("Single-Arm Dumbbell Row")].map((c) => driveOverRange(c, 0));
    expect(ratios).toHaveLength(15);
    expect(Math.min(...ratios)).toBeGreaterThan(1.03);
  });

  it("on the raw travel it is the range's own distance, or shorter where the window was trimmed", () => {
    const ratios = [...setsOf("Dumbbell Shoulder Press"), ...setsOf("Single-Arm Dumbbell Row")].map((c) => driveOverRange(c, 1));
    expect(Math.max(...ratios)).toBeLessThanOrEqual(1.001);
    expect(Math.min(...ratios)).toBeGreaterThan(0.9);
  });

  it("no rep is gained or lost, and no range moves", () => {
    [...setsOf("Dumbbell Shoulder Press"), ...setsOf("Single-Arm Dumbbell Row")].forEach((c) => {
      const off = replayWith(c, 0), on = replayWith(c, 1);
      expect(on.repBreakdown.length, c.setId).toBe(off.repBreakdown.length);
      expect(on.romCm, c.setId).toBe(off.romCm);
    });
  });

  it("the press's mean reads closer to the OVR on all five sets", () => {
    setsOf("Dumbbell Shoulder Press").forEach((c) =>
      expect(Math.abs(meanErr(c, 1)), c.setId).toBeLessThan(Math.abs(meanErr(c, 0))),
    );
  });

  it("the row's mean reads closer on average and stops leaning high (6.9% -> 5.6%, lean +4.9% -> +0.5%)", () => {
    const rows = setsOf("Single-Arm Dumbbell Row");
    const off = rows.map((c) => meanErr(c, 0)), on = rows.map((c) => meanErr(c, 1));
    expect(meanAbs(on)).toBeLessThan(meanAbs(off) - 1);
    const lean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(lean(off)).toBeGreaterThan(4);
    expect(Math.abs(lean(on))).toBeLessThan(1.5);
  });
});
