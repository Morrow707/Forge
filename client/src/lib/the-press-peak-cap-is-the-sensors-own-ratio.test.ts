/* eslint-disable ts-patterns/no-magic-numbers -- the OVR's own figures */
import { describe, expect, it } from "vitest";
import capturesFixture from "./__fixtures__/ovr-2026-12-22-export.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";

/* THE DUMBBELL PRESS'S PEAK IS ITS CAP, SO THE CAP IS THE OVR'S OWN PEAK OVER MEAN, ON EVERY TAKE.
 *
 * 2026-12-22. Replayed with the cap lifted, the press's raw peak reads +36% on average over the 22
 * takes that have a stored trace and an OVR peak, so every rep's peak is the cap times the rep's
 * mean. The cap had been stepped 1.5 -> 1.52 -> 1.55 -> 1.58 after single takes. It is 1.52 now,
 * chosen on all 22 by the peak-over-mean RATIO (which carries no scale), not by the peak itself:
 * choosing on the peak asks for a cap as low as it can go, because it would pay for the +13% scale
 * miss with a peak read too low. Below: the OVR's set mean and peak for each of the 22 (the reps
 * Scott's rules count), from the ledger rows and the ground-truth constants. */
const OVR: [string, number, number][] = [
  ["2026-11-06-dumbbell-shoulder-press-set-1", 0.834, 1.359],
  ["2026-11-10-dumbbell-shoulder-press-set-1", 0.902, 1.53],
  ["2026-11-10-dumbbell-shoulder-press-set-2", 0.971, 1.564],
  ["2026-11-10-dumbbell-shoulder-press-set-3", 1.0325, 1.59],
  ["2026-11-17-dumbbell-shoulder-press", 1.02, 1.59],
  ["2026-12-01-dumbbell-shoulder-press-set-1", 0.91, 1.46],
  ["2026-12-01-dumbbell-shoulder-press-set-2", 0.89, 1.35],
  ["2026-12-04-dumbbell-shoulder-press", 0.871, 1.4],
  ["2026-12-08-dumbbell-shoulder-press-set-2", 0.962, 1.428],
  ["2026-12-11-dumbbell-shoulder-press-set-1", 0.9025, 1.4275],
  ["2026-12-15-dumbbell-shoulder-press-set-1", 0.869, 1.341],
  ["2026-12-15-dumbbell-shoulder-press-set-2", 0.925, 1.441],
  ["2026-12-18-dumbbell-shoulder-press-set-1", 1.002, 1.475],
  ["2026-12-18-dumbbell-shoulder-press-set-2", 1.012, 1.49],
  ["2026-12-18-dumbbell-shoulder-press-set-3", 1.07, 1.589],
  ["2026-12-18-dumbbell-shoulder-press-set-4", 1.089, 1.586],
  ["2026-12-18-dumbbell-shoulder-press-set-5", 1.05, 1.565],
  ["2026-12-22-dumbbell-shoulder-press-set-1", 0.914, 1.317],
  ["2026-12-22-dumbbell-shoulder-press-set-2", 0.939, 1.394],
  ["2026-12-22-dumbbell-shoulder-press-set-3", 0.97, 1.446],
  ["2026-12-22-dumbbell-shoulder-press-set-4", 0.89, 1.333],
  ["2026-12-22-dumbbell-shoulder-press-set-5", 0.984, 1.481],
];
const PRESS = "Dumbbell Shoulder Press";
const ratios = OVR.map(([, mean, peak]) => peak / mean).sort((a, b) => a - b);
const median = (ratios[10] + ratios[11]) / 2;
const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;

describe("the dumbbell press's peak cap is the sensor's own peak over mean", () => {
  it("twenty-two takes are on record, and the OVR's ratio over them is about 1.51 to 1.53", () => {
    expect(OVR).toHaveLength(22);
    expect(median).toBeCloseTo(1.511, 2);
    expect(mean).toBeCloseTo(1.533, 2);
  });

  it("the cap sits between the OVR's median and mean ratio, not above every take's", () => {
    const cap = FITTED_OVERRIDES[PRESS]!.maxPeakToMeanRatio!;
    expect(cap).toBeGreaterThanOrEqual(Math.floor(median * 100) / 100);
    expect(cap).toBeLessThanOrEqual(Math.ceil(mean * 100) / 100);
  });

  it("with the cap lifted the raw peak reads far over the OVR, which is why the cap is the peak", () => {
    const press = FITTED_OVERRIDES[PRESS] as Record<string, number>;
    const kept = press.maxPeakToMeanRatio;
    const set3 = Object.values(capturesFixture as unknown as Record<string, StoredCapture & { setId: string }>).find((c) => c.setId === "2026-12-22-dumbbell-press-set-3")!;
    try {
      press.maxPeakToMeanRatio = 3;
      const raw = replayCapture(set3).metrics!.peakVelocityMps!;
      expect(raw / 1.446).toBeGreaterThan(1.3);
    } finally {
      press.maxPeakToMeanRatio = kept;
    }
    const capped = replayCapture(set3).metrics!;
    expect(capped.repBreakdown).toHaveLength(8);
    expect(Math.abs(capped.peakVelocityMps! / 1.446 - 1)).toBeLessThan(0.05);
  });
});
