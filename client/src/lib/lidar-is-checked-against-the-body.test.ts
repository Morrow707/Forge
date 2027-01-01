/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, it, expect } from "vitest";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { romBucketForExercise } from "./exercise-camera-profile";
import { errorPctFor } from "./ledger-replay";
import { rowWithLidarPushed } from "./lidar-stress";
import { reconcileScaleEstimates, type ScaleEstimate } from "./pose-tracking";

/* LIDAR IS CHECKED AGAINST THE BODY ON THE SINGLE-ARM ROW (2026-12-29).
 *
 * The bad-LiDAR stress test showed the row with no guard at all: with LiDAR pushed 30% its 33
 * LiDAR takes read 36.5 / 26.5%. An outvote line cannot help, because the row's body rulers read
 * short by a steady amount and so never agree with a correct LiDAR. The check uses that steadiness:
 * LiDAR over the other rulers' blend has been 1.184 at the middle on this lift, and a take whose
 * ratio sits more than 25% from that reads at the others' blend times 1.184. Judged held out it
 * takes the lift's 51 sets from 8.30% to 7.87% and the pushed takes to 18.4 / 11.1%. */
const e = (source: string, scale: number, u = 0.2): ScaleEstimate => ({ source: source as ScaleEstimate["source"], scale: scale / 1000, uncertaintyFraction: u });
const BODY = [e("body_3d", 3.0), e("depth", 3.1, 0.9), e("shoulder_width", 2.9, 0.25)];
const check = { expectedOverBody: 1.184, beyond: 0.25 };
const X1000 = 1000;

describe("the check", () => {
  it("leaves LiDAR leading when its ratio to the body is the lift's usual one", () => {
    const v = reconcileScaleEstimates([e("lidar", 3.55, 0.06), ...BODY], undefined, 0, check);
    expect(v.blendTrace?.lidarLed).toBe(true);
    expect(v.blendTrace?.lidarFailedBodyCheck).toBeUndefined();
  });

  it.each([
    ["30% long", 3.55 * 1.3],
    ["30% short", 3.55 * 0.7],
  ])("lets LiDAR go when it reads %s, and the take reads at the body's blend times the usual ratio", (_label, lidar) => {
    const withoutLidar = reconcileScaleEstimates(BODY).scale!;
    const v = reconcileScaleEstimates([e("lidar", lidar, 0.06), ...BODY], undefined, 0, check);
    expect(v.blendTrace?.lidarSteppedOut).toBe(true);
    expect(v.blendTrace?.lidarFailedBodyCheck).toBe(true);
    expect(v.scale! * X1000).toBeCloseTo(withoutLidar * 1.184 * X1000, 6);
    expect(v.blendTrace?.scaleIfLidarLed! * X1000).toBeCloseTo(lidar, 6);
    expect(v.outliers.map((o) => o.source)).toContain("lidar");
  });

  it("is off without the lift's own numbers, and needs two other rulers", () => {
    const off = reconcileScaleEstimates([e("lidar", 3.55 * 1.3, 0.06), ...BODY]);
    expect(off.blendTrace?.lidarFailedBodyCheck).toBeUndefined();
    const lone = reconcileScaleEstimates([e("lidar", 3.55 * 1.3, 0.06), BODY[0]], undefined, 0, check);
    expect(lone.blendTrace?.lidarFailedBodyCheck).toBeUndefined();
  });
});

describe("each lift's own setting", () => {
  const of = (name: string) => cameraTunablesFor(name, romBucketForExercise(name)).values;
  it("is on for the single-arm row only", () => {
    expect(of("Single-Arm Dumbbell Row").lidarBodyCheckBeyond).toBe(0.25);
    expect(of("Single-Arm Dumbbell Row").lidarOverBodyExpected).toBe(1.184);
    // The press was costed and left off: 0.25 moves no take and the pushed takes read 15.8 / 8.9%
    // against 13.7 / 10.5% from its outvote line alone; 0.2 costs the lift (8.74%).
    for (const name of ["Dumbbell Shoulder Press", "Bench Press", "Back Squat", "Romanian Deadlift", "Box Jump"]) expect(of(name).lidarBodyCheckBeyond, name).toBe(0);
  });
});

describe("on the row's takes on record", () => {
  const rows = ACCURACY_LEDGER.filter((r) => r.exercise === "Single-Arm Dumbbell Row");
  const lidar = rows.filter((r) => r.candidates.some((c) => c.source === "lidar"));
  const meanAbs = (xs: number[]) => xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length;

  // Figures re-recorded 2026-12-29 (round forty-seven): ten more row takes and the row's depth step.
  it("the lift's average over every set falls from 8.17% to 7.77%", () => {
    expect(meanAbs(rows.map((r) => errorPctFor(r, { lidarBodyCheckBeyond: 0 })))).toBeCloseTo(8.17, 1);
    expect(meanAbs(rows.map((r) => errorPctFor(r)))).toBeCloseTo(7.77, 1);
  });

  it("acts on seven takes: two far better, two better, three worse, all recorded as they are", () => {
    const off = { lidarBodyCheckBeyond: 0 };
    const moved = rows.filter((r) => Math.abs(errorPctFor(r) - errorPctFor(r, off)) > 0.05).map((r) => r.id).sort();
    expect(moved).toEqual([
      "2026-12-04-single-arm-dumbbell-row-left",
      "2026-12-04-single-arm-dumbbell-row-right",
      "2026-12-08-single-arm-dumbbell-row-left-set-3",
      "2026-12-29-single-arm-dumbbell-row-left-set-1",
      "2026-12-29-single-arm-dumbbell-row-left-set-2",
      "2026-12-29-single-arm-dumbbell-row-left-set-4",
      "2026-12-29-single-arm-dumbbell-row-left-set-5",
    ]);
    const gain = (id: string) => {
      const r = rows.find((x) => x.id === id)!;
      return Math.abs(errorPctFor(r, off)) - Math.abs(errorPctFor(r));
    };
    expect(gain("2026-12-04-single-arm-dumbbell-row-left")).toBeGreaterThan(30);
    expect(gain("2026-12-08-single-arm-dumbbell-row-left-set-3")).toBeGreaterThan(20);
    expect(gain("2026-12-29-single-arm-dumbbell-row-left-set-1")).toBeGreaterThan(10);
    expect(gain("2026-12-29-single-arm-dumbbell-row-left-set-2")).toBeGreaterThan(5);
    // Worse, and written down: 12-04 right, and the two 12-29 left takes whose other rulers
    // already read high (the stored skeleton and the shoulder span well over the 3D bone).
    expect(gain("2026-12-04-single-arm-dumbbell-row-right")).toBeLessThan(0);
    expect(gain("2026-12-29-single-arm-dumbbell-row-left-set-4")).toBeLessThan(-15);
    expect(gain("2026-12-29-single-arm-dumbbell-row-left-set-5")).toBeLessThan(-15);
  });

  it("with LiDAR pushed 30% the lift reads under 19% and 13% where it read 32.6% and 24.5%", () => {
    const pushed = (f: number, off: boolean) => meanAbs(lidar.map((r) => errorPctFor(rowWithLidarPushed(r, f), off ? { lidarBodyCheckBeyond: 0 } : {})));
    expect(pushed(1.3, true)).toBeGreaterThan(32);
    expect(pushed(0.7, true)).toBeGreaterThan(24);
    expect(pushed(1.3, false)).toBeLessThan(19);
    expect(pushed(0.7, false)).toBeLessThan(13);
  });
});
