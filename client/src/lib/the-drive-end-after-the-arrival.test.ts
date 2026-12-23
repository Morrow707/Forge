/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, it, expect } from "vitest";
import { FITTED_OVERRIDES, SHARED_CAMERA_TUNABLES } from "@shared/camera-tunables-by-lift";
import { driveEndAfterArrival } from "./bar-tracking";

/* WHERE THE DRIVE ENDED AFTER THE BAR CAME WITHIN REACH OF ITS REST (2026-12-21). The rule exists
 * and no lift uses it: on the squat it helped the day it was written for (12-21: 7.6% -> 6.6% on
 * mean speed) and cost the day before it (12-17: 0.8% -> 1.4%). */
describe("the drive's end after the arrival", () => {
  const speeds = [0.1, 0.5, 1.0, 0.8, 0.4, 0.3, 0.2, 0.05, 0.0];

  it("walks on while the bar still moves at the lift's share of its peak, and stops at the first slower sample", () => {
    expect(driveEndAfterArrival(speeds, 3, 8, 1.0, 0.25)).toBe(5);
    expect(driveEndAfterArrival(speeds, 3, 8, 1.0, 0.1)).toBe(6);
  });

  it("never passes the phase's end, and ends at the arrival when the bar is already slower", () => {
    expect(driveEndAfterArrival(speeds, 3, 4, 1.0, 0.1)).toBe(4);
    expect(driveEndAfterArrival(speeds, 6, 8, 1.0, 0.5)).toBe(6);
  });

  it("is off with no share or no peak", () => {
    expect(driveEndAfterArrival(speeds, 3, 8, 1.0, 0)).toBe(3);
    expect(driveEndAfterArrival(speeds, 3, 8, 0, 0.1)).toBe(3);
  });

  it("is on for no lift: it did not hold on the sets it was not written on", () => {
    expect(SHARED_CAMERA_TUNABLES.restDriveEndFraction).toBe(0);
    Object.entries(FITTED_OVERRIDES).forEach(([lift, own]) => expect((own as Record<string, number>).restDriveEndFraction, lift).toBeUndefined());
  });
});
