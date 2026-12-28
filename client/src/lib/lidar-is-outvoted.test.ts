import { describe, expect, it } from "vitest";
import { reconcileScaleEstimates, type ScaleEstimate } from "./pose-tracking";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { romBucketForExercise } from "./exercise-camera-profile";

/**
 * 2026-12-28. LiDAR led every squat and RDL while reading 20 to 30% from five rulers that agreed
 * with each other, because the old unlock needed NO ruler inside LiDAR's 40% window. The numbers
 * below are squat set 3's own candidates from that day's export (x1000).
 */
const e = (source: ScaleEstimate["source"], x1000: number, u = 0.2): ScaleEstimate => ({ source, scale: x1000 / 1000, uncertaintyFraction: u });
const SQUAT_SET_3 = [e("lidar", 2.68, 0.06), e("body_3d", 4.08), e("depth", 4.0), e("height", 3.61, 0.18), e("shoulder_width", 4.35, 0.21)];

describe("LiDAR is let go when the other rulers outvote it", () => {
  it("leads as before with the rule off, which is every lift that has not earned it", () => {
    const v = reconcileScaleEstimates(SQUAT_SET_3);
    expect(v.blendTrace?.lidarLed).toBe(true);
    expect(v.scale! * 1000).toBeLessThan(3.2);
  });

  it("steps out when two or more rulers agree with each other and sit past the lift's line from it", () => {
    const v = reconcileScaleEstimates(SQUAT_SET_3, undefined, 0.1);
    expect(v.blendTrace?.lidarSteppedOut).toBe(true);
    expect(v.blendTrace?.lidarOutvoted).toBe(true);
    expect(v.blendTrace?.scaleIfLidarLed).toBeCloseTo(0.00268, 6);
    expect(v.scale! * 1000).toBeGreaterThan(3.6);
    expect(v.outliers.some((o) => o.source === "lidar")).toBe(true);
  });

  it("keeps LiDAR as the leader when it sits inside the line", () => {
    const near = [e("lidar", 3.9, 0.06), e("body_3d", 4.08), e("depth", 4.0), e("height", 3.61, 0.18)];
    const v = reconcileScaleEstimates(near, undefined, 0.1);
    expect(v.blendTrace?.lidarLed).toBe(true);
    expect(v.blendTrace?.lidarOutvoted).toBeUndefined();
  });

  it("does not let one lone ruler outvote it", () => {
    const v = reconcileScaleEstimates([e("lidar", 2.68, 0.06), e("height", 3.61, 0.18)], undefined, 0.1);
    expect(v.blendTrace?.lidarLed).toBe(true);
  });

  it("is on for the back squat and the RDL and off for every other lift on record", () => {
    const line = (name: string) => cameraTunablesFor(name, romBucketForExercise(name)).values.lidarOutvotedBeyond;
    expect(line("Back Squat")).toBe(0.1);
    expect(line("Romanian Deadlift")).toBe(0.1);
    for (const name of ["Bench Press", "Dumbbell Shoulder Press", "Single-Arm Dumbbell Row", "Box Jump", "Barbell Shoulder Press"]) {
      expect(line(name)).toBe(0);
    }
  });
});
