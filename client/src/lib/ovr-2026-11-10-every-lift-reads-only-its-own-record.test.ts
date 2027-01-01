import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { summarizeTrackedSet } from "./bar-tracking";
import { firstMoveForExercise, romBucketForExercise } from "./exercise-camera-profile";
import { cameraTunablesFor, FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import { ledgerRow } from "@shared/accuracy-ledger";
import {
  OVR_BENCH_PRESS_2026_11_10,
  OVR_DUMBBELL_SHOULDER_PRESS_2026_11_10,
} from "./tracker-ground-truth";

/* ROUND FOURTEEN, 2026-11-10, build 728: Bench Press, Dumbbell Shoulder Press, and the Single-Arm
 * Dumbbell Row filmed one side at a time (Set 1 · Left, Set 1 · Right). Scott: "For calibration I
 * want every lift to at least be touched ... We are trying to get to 0% deviation from the OVR
 * data. Consistent 0%." Every fix is in that lift's own FITTED_OVERRIDES record; this file pins
 * that each reaches its own trace and no other, and what each moved on today's takes.
 *
 * Fixture: __fixtures__/ovr-2026-11-10-export.json, trimmed from the admin export. */
type TracePoint = { t: number; x: number; y: number; c?: number };
type WitnessPoint = { sh: number | null; hp: number | null; an: number | null };
type Fixture = {
  id: string; exerciseName: string; side: string | null; heightIn: number | null; loadKg: number | null; loggedReps: number | null;
  trackingDiagnostics: {
    trace: { declaredSide: string | null; unilateralWorkingHand: string | null };
    calibration: { positionScaleCorrection: number | null };
  };
  barPathTrace: TracePoint[];
  bodyWitnessTrace: { points: WitnessPoint[] } | null;
};
const fixtures: Fixture[] = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "ovr-2026-11-10-export.json"), "utf8"));
const byId = (id: string): Fixture => {
  const f = fixtures.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};
const BENCH = "2026-11-10 Bench Press set 1";
const PRESS = "2026-11-10 Dumbbell Shoulder Press set 1";
const ROW_L = "2026-11-10 Single-Arm Dumbbell Row set 1";
const ROW_R = "2026-11-10 Single-Arm Dumbbell Row set 2";
const ALL = [BENCH, PRESS, ROW_L, ROW_R];
/** The OVR's means over the reps Forge was asked to read (press reps 5-12; row 1-10 left, 11-20 right). */
const BENCH_SENSOR_MEAN = 0.72;
const PRESS_SENSOR_MEAN = 0.902;
const ROW_LEFT_SENSOR_MEAN = 0.954;
const ROW_RIGHT_SENSOR_MEAN = 0.894;
const SENSOR_MEAN: Record<string, number> = {
  [BENCH]: BENCH_SENSOR_MEAN, [PRESS]: PRESS_SENSOR_MEAN, [ROW_L]: ROW_LEFT_SENSOR_MEAN, [ROW_R]: ROW_RIGHT_SENSOR_MEAN,
};
/** The stored trace is in hundredths of a unit. */
const TRACE_UNITS_PER_UNIT = 100;
const SHARED_DRIVE_ONSET = 0.04;
const BENCH_3D_POSE_UNCERTAINTY = 0.25;
const BENCH_DRIVE_ONSET = 0.01; // 0.03 until round thirty-five (2026-12-08)
const ROW_DEPTH_UNCERTAINTY = 0.4;
const ROW_DRIVE_ONSET = 0.02;
const PRESS_SHOULDER_TOLERANCE = 0.8; // 0.8 from the step gate (2026-12-15); 0.4 round fourteen
const PRESS_HEIGHT_UNCERTAINTY = 0.44; // 0.44 after round forty-seven (2026-12-29, press height 0.44); 0.42 before; 0.42 round forty-three (2026-12-18); 0.4 before
const PRESS_DEPTH_UNCERTAINTY = 0.8; // 0.8 from round forty-one (2026-12-15)
const PRESS_DRIVE_ONSET = 0.02;
// Round nineteen (2026-11-17) moved the bench's 3D-pose uncertainty 0.25 -> 0.35; only its window stands.
const BENCH_OWN = { driveOnsetFraction: BENCH_DRIVE_ONSET };
/** Round fourteen's drive onsets for the two lifts round fifteen moved on, kept as the history. */
const ROUND_FOURTEEN_DRIVE_ONSETS = { press: PRESS_DRIVE_ONSET, row: ROW_DRIVE_ONSET };
// Round fifteen (same day, set 2 on build 730) moved the row's and the press's drive onset and added the
// press's 3D-bone uncertainty; this file pins only what round fourteen fitted that still stands.
// ovr-2026-11-10-set-two-reads-only-its-own-record.test.ts pins round fifteen.
// Round sixteen moved the row's depth 0.4 -> 0.6, so only the history constant remains of it.
const ROW_OWN = {};
const PRESS_OWN = {
  biacromialToleranceFraction: PRESS_SHOULDER_TOLERANCE, heightRulerUncertainty: PRESS_HEIGHT_UNCERTAINTY,
  depthRulerUncertainty: PRESS_DEPTH_UNCERTAINTY,
};
/** liveErrorPct on each ledger row at the lift's own record (as filmed in the comment). */
const BENCH_11_10_LIVE = 0.15; // 0.15 after round forty-five (2026-12-22, bench depth 0.105); -0.41 before; -0.41 after round forty (bench shoulder floor 0.18); 0.27 after round thirty-six (bench depth 0.11); 1.35 before
const PRESS_11_10_LIVE = 21.25; // 21.25 after round forty-seven (2026-12-29, press height 0.44); 21.33 before; 21.33 after round forty-five (2026-12-22, press 3D 0.08); 20.98 before; 21.05 before round forty-three's press height 0.42; 21.05 after the step gate (press shoulder floor 0.8); 21.61 after round forty-one (press depth 0.8); 21.79 after round thirty-seven (press 3D 0.07); 21.27 after round thirty-six (press 3D 0.06); 20.63 before
const PRESS_11_06_LIVE = 15.22; // 15.22 after round forty-seven (2026-12-29, press height 0.44); 15.31 before; 15.31 after round forty-five (2026-12-22, press 3D 0.08); 14.89 before; 14.97 before round forty-three's press height 0.42; 14.97 after the step gate (press shoulder floor 0.8); 16.45 after round forty-one (press depth 0.8); 16.53 after round thirty-seven (press 3D 0.07); 15.74 after round thirty-six (press 3D 0.06); 14.76 before
const ROW_LEFT_11_10_LIVE = -9.93; // -9.93 after round forty-seven (2026-12-29, row depth 0.95); -10.03 before; -10.03 after round forty-five (2026-12-22, row depth 0.9); -10.15 before; -10.29 before round forty-three's row depth 0.85; -10.29 after the step gate (row depth 0.8); -10.89 after round forty-one's 3D 0.196; -10.58 after round thirty-three; -10.87 after thirty-two's depth 0.6; -11.23 after thirty-one's 3D 0.198; -10.93 after twenty-nine's shoulder floor 0.25; -9.5 after twenty-eight's shoulder floor 0.24; -10.93 after twenty-seven's depth 0.55; -10.57 after twenty-six's 0.25; -9.0; -4.38 after round fourteen, -2.65 after sixteen, -6.08 after nineteen's shoulder floor 0.22, -7.66 after twenty's 0.23, -9.15 after twenty-one's 0.24
const ROW_RIGHT_11_10_LIVE = 3.73; // 3.73 after round forty-five (2026-12-22, row depth 0.9); 3.67 before; 3.67 after the step gate (row depth 0.8); 3.51 after round forty-one's 3D 0.196; 3.81 after round thirty-three; +3.73 after thirty-two's depth 0.6; +3.64 after thirty-one's 3D 0.198; +3.93 after twenty-nine; +5.18 after twenty-eight; +3.93 after twenty-seven; +4.02 after twenty-six; +9.2; +10.53 after round fourteen, +11.0 after sixteen, +7.98 after nineteen, +6.59 after twenty, +5.27 after twenty-one
const LIVE_ERROR_PCT: Record<string, number> = {
  "2026-11-10-bench-press-set-1": BENCH_11_10_LIVE,
  "2026-11-10-dumbbell-shoulder-press-set-1": PRESS_11_10_LIVE,
  "2026-11-06-dumbbell-shoulder-press-set-1": PRESS_11_06_LIVE,
  "2026-11-10-single-arm-dumbbell-row-left": ROW_LEFT_11_10_LIVE,
  "2026-11-10-single-arm-dumbbell-row-right": ROW_RIGHT_11_10_LIVE,
};
/** Hip-to-ankle over shoulder-to-hip: every take but the press reads above this; the press below. */
const STATURE_RATIO_FLOOR = 1.2;
const HALF = 2;

function replay(f: Fixture, asExercise = f.exerciseName, patch: Record<string, number> = {}) {
  const points = f.barPathTrace.map((p) => ({ t: p.t, x: p.x / TRACE_UNITS_PER_UNIT, y: p.y / TRACE_UNITS_PER_UNIT, z: 0, confidence: p.c ?? 1 }));
  const tune = cameraTunablesFor(asExercise, romBucketForExercise(asExercise));
  Object.assign(tune.values, patch);
  const m = summarizeTrackedSet(points, f.loadKg ?? undefined, f.heightIn ?? undefined, firstMoveForExercise(f.exerciseName), [],
    f.trackingDiagnostics.calibration.positionScaleCorrection ?? 1, false, romBucketForExercise(f.exerciseName), { x: 0, y: 1 }, f.loggedReps ?? null, tune);
  if (!m) throw new Error(`${f.id}: no metrics`);
  return m;
}
const meanErr = (f: Fixture, mean: number | null) => (mean ?? Number.NaN) / SENSOR_MEAN[f.id] - 1;
function statureRatio(f: Fixture): number {
  const r = (f.bodyWitnessTrace?.points ?? [])
    .filter((p): p is { sh: number; hp: number; an: number } => p.sh != null && p.hp != null && p.an != null && p.hp !== p.sh)
    .map((p) => (p.an - p.hp) / (p.hp - p.sh))
    .sort((a, b) => a - b);
  return r[Math.floor(r.length / HALF)];
}

describe("round fourteen: every lift touched, each in its own record", () => {
  it("holds the four captures, the row's two sides on their own rows with the side the tracker was told", () => {
    expect(fixtures.map((f) => f.id).sort()).toEqual([...ALL].sort());
    expect(byId(ROW_L).trackingDiagnostics.trace.declaredSide).toBe("left");
    expect(byId(ROW_L).trackingDiagnostics.trace.unilateralWorkingHand).toBe("left");
    expect(byId(ROW_R).trackingDiagnostics.trace.declaredSide).toBe("right");
    expect(byId(ROW_R).trackingDiagnostics.trace.unilateralWorkingHand).toBe("right");
    expect(OVR_BENCH_PRESS_2026_11_10.sensor.reported.meanVelocityMps).toBe(BENCH_SENSOR_MEAN);
    expect(OVR_DUMBBELL_SHOULDER_PRESS_2026_11_10.sensor.reportedOverOurReps.meanVelocityMps).toBe(PRESS_SENSOR_MEAN);
  });

  it("each lift's own record carries its round-fourteen numbers", () => {
    expect(FITTED_OVERRIDES["Bench Press"]).toMatchObject(BENCH_OWN);
    expect(FITTED_OVERRIDES["Single-Arm Dumbbell Row"]).toMatchObject(ROW_OWN);
    expect(FITTED_OVERRIDES["Dumbbell Shoulder Press"]).toMatchObject(PRESS_OWN);
    expect(ROUND_FOURTEEN_DRIVE_ONSETS).toEqual({ press: 0.02, row: 0.02 });
    expect(ROW_DEPTH_UNCERTAINTY).toBe(0.4);
  });

  it("the window moves each take's mean toward the sensor and no rep count, and it reaches only its own lift", () => {
    const rows = ALL.map((id) => {
      const f = byId(id);
      const shared = replay(f, f.exerciseName, { driveOnsetFraction: SHARED_DRIVE_ONSET });
      const own = replay(f);
      const other = replay(f, "Incline Barbell Bench Press");
      const otherShared = replay(f, "Incline Barbell Bench Press", { driveOnsetFraction: SHARED_DRIVE_ONSET });
      return { id, shared, own, f, other, otherShared };
    });
    rows.forEach(({ id, shared, own, f, other, otherShared }) => {
      expect(own.repBreakdown.length, id).toBe(shared.repBreakdown.length);
      expect(Math.abs(meanErr(f, own.meanVelocityMps)), id).toBeLessThan(Math.abs(meanErr(f, shared.meanVelocityMps)));
      // The same trace read through a lift with no record of its own gives the shared answer.
      expect(other.meanVelocityMps, id).toBe(otherShared.meanVelocityMps);
    });
  });

  it("the scale steps, read off the ledger rows the replay test recomputes", () => {
    Object.entries(LIVE_ERROR_PCT).forEach(([id, pct]) => expect(ledgerRow(id).liveErrorPct, id).toBeCloseTo(pct, 1));
  });

  it("the press's height ruler is not a stature: hip-to-ankle over shoulder-to-hip is the lowest in the corpus", () => {
    expect(statureRatio(byId(PRESS))).toBeLessThan(STATURE_RATIO_FLOOR);
    [BENCH, ROW_L, ROW_R].forEach((id) => expect(statureRatio(byId(id)), id).toBeGreaterThan(STATURE_RATIO_FLOOR));
  });
});
