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

  it("each lift has its own line: squat and RDL 0.1, bench and dumbbell press 0.2, the row none", () => {
    // Costed per lift on every set on record AND under the bad-LiDAR stress test (lidar-stress.ts,
    // 2026-12-29). Bench 0.2: all-sets average 6.26% -> 6.29%, LiDAR pushed 30%: 7.2 / 15.1% ->
    // 4.8 / 4.7%. Dumbbell press 0.2: average unchanged at 8.30%, pushed: 23.1 / 18.2% -> 13.7 /
    // 10.5%. The row has no line that does not cost it: its body rulers read about 25% short, so
    // they cannot check LiDAR (0.3 costs 0.1 point and the pushed takes still read 21.7 / 26.5%).
    const line = (name: string) => cameraTunablesFor(name, romBucketForExercise(name)).values.lidarOutvotedBeyond;
    expect(line("Back Squat")).toBe(0.1);
    expect(line("Romanian Deadlift")).toBe(0.1);
    expect(line("Bench Press")).toBe(0.2);
    expect(line("Dumbbell Shoulder Press")).toBe(0.2);
    for (const name of ["Single-Arm Dumbbell Row", "Box Jump", "Barbell Shoulder Press"]) {
      expect(line(name)).toBe(0);
    }
  });
});

describe("the ledger's replay applies each lift's own line", () => {
  // 2026-12-29: the replay took its blend from a call that did not pass the line, so the ledger
  // certified a scale the phone does not produce on a squat take where the line lets LiDAR go.
  it("a squat take whose LiDAR is pushed 30% long replays to within 4 points of where it was", async () => {
    const { ACCURACY_LEDGER } = await import("@shared/accuracy-ledger");
    const { errorPctFor } = await import("./ledger-replay");
    const { rowWithLidarPushed } = await import("./lidar-stress");
    const row = ACCURACY_LEDGER.find((r) => r.id === "2026-12-17-back-squat-set-2")!;
    expect(row.candidates.some((c) => c.source === "lidar")).toBe(true);
    const moved = Math.abs(errorPctFor(rowWithLidarPushed(row, 1.3)) - errorPctFor(rowWithLidarPushed(row, 1)));
    expect(moved).toBeLessThan(4);
    // With the line off the same push carries the take with it.
    const off = Math.abs(errorPctFor(rowWithLidarPushed(row, 1.3), { lidarOutvotedBeyond: 0 }) - errorPctFor(rowWithLidarPushed(row, 1), { lidarOutvotedBeyond: 0 }));
    expect(off).toBeGreaterThan(8);
  });
});
