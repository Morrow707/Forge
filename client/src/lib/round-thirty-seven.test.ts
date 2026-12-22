import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-11-export.json";
import { ACCURACY_LEDGER, type LedgerRow } from "@shared/accuracy-ledger";
import { FITTED_OVERRIDES, FITTED_OVERRIDE_EVIDENCE, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { LIDAR_VERSIONS } from "@shared/lidar-learning";
import { LEAD_IN_MORE_ALIKE, repDistanceSpread } from "./bar-tracking";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { asFilmedX1000, errorPctFor, liveX1000 } from "./ledger-replay";
import { workingHandDepth } from "./working-hand-depth";

/** ROUND THIRTY-SEVEN, 2026-12-11, at 0.5x beside the OVR: bench 135x8, dumbbell press 30lb, the
 *  single-arm row 70lb right then left. The phone saved the right row as 2 reps of 272.7cm.
 *  OVR rules (Scott): the press skips its first 3 reps; the row's two reps near 0.5 m/s are
 *  set-ups, right is reps 2-9 and left 11-18. */
const ROW = "Single-Arm Dumbbell Row";
const PRESS = "Dumbbell Shoulder Press";
const BENCH = "Bench Press";
const ROW_RIGHT_SET = "2026-12-11-row-right-set-2";
const ROW_LEFT_SET = "2026-12-11-row-left-set-1";
const BENCH_SET = "2026-12-11-bench-set-1";
const ROW_RIGHT_ROW = "2026-12-11-single-arm-dumbbell-row-right-set-2";
const ROW_LEFT_ROW = "2026-12-11-single-arm-dumbbell-row-left-set-1";
const PRESS_ROW = "2026-12-11-dumbbell-shoulder-press-set-1";
const BENCH_ROW = "2026-12-11-bench-press-set-1";
const LOGGED_REPS = 8;
const PHONE_RIGHT_ROM_CM = 272.7;
const PHONE_RIGHT_REPS = 2;
const OVR_RIGHT_ROM_CM = 45.7;
const OVR_RIGHT_MEAN = 0.9275;
const OVR_RIGHT_PEAK = 1.445;
const OVR_LEFT_ROM_CM = 41.53;
const OVR_LEFT_MEAN = 0.8375;
const OVR_RIGHT = { romCm: OVR_RIGHT_ROM_CM, mean: OVR_RIGHT_MEAN, peak: OVR_RIGHT_PEAK };
const OVR_LEFT = { romCm: OVR_LEFT_ROM_CM, mean: OVR_LEFT_MEAN };
const SHORT_REP_CM = 40;
const MIDDLE_REP_CM = 50;
const LONG_REP_CM = 60;
const SPREAD_OF_THOSE = 0.4;
const LANDMARK_COUNT = 33;
const NOSE = 0;
const HIPS = [23, 24];
const SCALE_DIGITS = 6;
const THREE_DIGITS = 3;
const ROUND_HEAD = "2026-12-11, round thirty-seven";
const OVR_BENCH_PEAK = 0.99;
const RIGHT_HAND_RATIO = 0.8874;
const LEFT_HAND_RATIO = 0.8877;
const WITHIN_RANGE_PCT = 4;
const WITHIN_VELOCITY_PCT = 5;
const STAND_UP_CM = 70;
const PRESS_3D = 0.08; // 0.08 after round forty-five (2026-12-22, press 3D 0.08); 0.07 before
const BENCH_PEAK_CAP = 1.45;
const SHARED_PEAK_CAP = 2;
const ONE_DECIMAL = 1;
const PERCENT = 100;
const NEAR_AT_TWO_METRES = 2;
const STATURE_IN = 75;
const A_SCALE = 0.004;
const FRAMES = 12;
const NOSE_AHEAD = 0.6;
const LINE_COMMENT = "//";
const BLOCK_LINE_STARTS = ["/*", "*"];

const captures = fixture as unknown as (StoredCapture & { reported: { romCm: number; peakVelocityMps: number; repBreakdown: unknown[] } })[];
const capture = (setId: string) => {
  const found = captures.find((c) => c.setId === setId);
  if (!found) throw new Error(`no capture ${setId} in the 12-11 fixture`);
  return found;
};
const row = (id: string): LedgerRow => {
  const found = ACCURACY_LEDGER.find((r) => r.id === id);
  if (!found) throw new Error(`no ledger row ${id}`);
  return found;
};
const pctOff = (got: number, want: number) => Math.abs(got / want - 1) * PERCENT;

/** Source with whole-line comments removed, so prose about a rule cannot stand in for the rule. */
function codeOf(file: string): string {
  return readFileSync(path.resolve(process.cwd(), file), "utf8")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !trimmed.startsWith(LINE_COMMENT) && !BLOCK_LINE_STARTS.some((start) => trimmed.startsWith(start));
    })
    .join("\n");
}

describe("the right row: a hand read 4.4m away for 2.4s is repaired, and pull 1 comes back from the pickup", () => {
  const right = capture(ROW_RIGHT_SET);
  const replay = replayCapture(right);
  const reps = replay.metrics?.repBreakdown ?? [];

  it("the phone saved 2 reps of 272.7cm, which is the premise", () => {
    expect(right.reported.romCm).toBe(PHONE_RIGHT_ROM_CM);
    expect(right.reported.repBreakdown).toHaveLength(PHONE_RIGHT_REPS);
  });

  it("counts the eight pulls and repairs one excursion", () => {
    expect(replay.repCount).toBe(LOGGED_REPS);
    expect(replay.metrics?.excursionsRepaired).toBe(1);
  });

  it("the first rep is cut from the pickup and no rep is the stand-up after the set", () => {
    expect(reps[0]?.windows?.leadInTrimmed).toBe(true);
    expect(Math.max(...reps.map((r) => r.romCm ?? 0))).toBeLessThan(STAND_UP_CM);
  });

  it("at the working hand's scale the set lands on the sensor", () => {
    const m = replay.metrics;
    expect(pctOff((m?.romCm ?? 0) * RIGHT_HAND_RATIO, OVR_RIGHT.romCm)).toBeLessThan(WITHIN_RANGE_PCT);
    expect(pctOff((m?.meanVelocityMps ?? 0) * RIGHT_HAND_RATIO, OVR_RIGHT.mean)).toBeLessThan(WITHIN_VELOCITY_PCT);
    expect(pctOff((m?.peakVelocityMps ?? 0) * RIGHT_HAND_RATIO, OVR_RIGHT.peak)).toBeLessThan(WITHIN_VELOCITY_PCT);
  });

  it("the lead-in is taken over a set that met the count only when its reps are clearly more alike", () => {
    expect(LEAD_IN_MORE_ALIKE).toBeLessThan(1);
    const three = [{ romCm: SHORT_REP_CM }, { romCm: MIDDLE_REP_CM }, { romCm: LONG_REP_CM }];
    expect(repDistanceSpread({ repBreakdown: three })).toBeCloseTo(SPREAD_OF_THOSE, ONE_DECIMAL);
    expect(repDistanceSpread({ repBreakdown: [{ romCm: MIDDLE_REP_CM }] })).toBe(0);
  });
});

describe("the left row keeps its count and reads within the band at the hand", () => {
  const replay = replayCapture(capture(ROW_LEFT_SET));

  it("eight of eight, as the phone found", () => {
    expect(replay.repCount).toBe(LOGGED_REPS);
  });

  it("range and mean at the working hand's scale", () => {
    expect(pctOff((replay.metrics?.romCm ?? 0) * LEFT_HAND_RATIO, OVR_LEFT.romCm)).toBeLessThan(WITHIN_RANGE_PCT);
    expect(pctOff((replay.metrics?.meanVelocityMps ?? 0) * LEFT_HAND_RATIO, OVR_LEFT.mean)).toBeLessThan(WITHIN_VELOCITY_PCT);
  });
});

describe("the scale is taken at the working hand on a bent-over one-arm lift", () => {
  it("the nearer hand reads a smaller scale than the body, by half a shoulder breadth over the distance", () => {
    const facingRight = Array.from({ length: FRAMES }, () => ({
      worldLandmarks: Array.from({ length: LANDMARK_COUNT }, (_, i) => ({
        x: i === NOSE ? NOSE_AHEAD : 0,
        y: HIPS.includes(i) ? 1 : 0,
        z: 0,
        visibility: 1,
      })),
    }));
    const depth = workingHandDepth({
      frames: facingRight as never,
      workingHand: "right",
      heightIn: STATURE_IN,
      bodyDistanceM: NEAR_AT_TWO_METRES,
      scaleAtBody: A_SCALE,
    });
    expect(depth?.workingIsNear).toBe(true);
    expect(depth?.ratio ?? 1).toBeLessThan(1);
    // The recorded ratio is rounded to four places; the scale at the hand is not.
    expect(depth?.scaleAtHand ?? 0).toBeCloseTo(A_SCALE * (depth?.ratio ?? 0), SCALE_DIGITS);
  });

  it("the two row rows replay as filmed at the body's scale and live at the hand's", () => {
    [ROW_RIGHT_ROW, ROW_LEFT_ROW].forEach((id) => {
      const r = row(id);
      expect(asFilmedX1000(r) / r.shippedScaleX1000, id).toBeCloseTo(1, THREE_DIGITS);
      expect(liveX1000(r) / asFilmedX1000(r), id).toBeLessThan(1);
      expect(Math.abs(errorPctFor(r)), id).toBeLessThan(WITHIN_RANGE_PCT);
    });
  });

  it("the bar dialog applies it only on a unilateral lift that is not upright, and teaches the bones at the body's scale", () => {
    const dialog = codeOf("client/src/components/av-bar-tracker-dialog.tsx");
    expect(dialog).toContain("handDepth?.scaleAtHand != null && unilateralWorkingHand != null && !postureAllowsHeightCalibration(posture)");
    expect(dialog).toContain("const scaleFactor = scaleAtHandApplies ? (handDepth?.scaleAtHand ?? scaleAtBody) : scaleAtBody;");
    expect(dialog).toContain("applied: scaleAtHandApplies");
    expect(dialog).toContain("measureLimbsInMetres(calibrationInput, scaleAtBody)");
  });

  it("a take the pipeline doubts sends its skeleton frames up", () => {
    const dialog = codeOf("client/src/components/av-bar-tracker-dialog.tsx");
    expect(dialog).toContain("onCapture(withDiagnostics, undefined, forSetNumber, skeletonFrames);");
  });
});

describe("each lift's step is in its own record", () => {
  it("the press's 3D ruler and the bench's peak cap, and no other lift's", () => {
    expect(FITTED_OVERRIDES[PRESS]?.body3DCorrectedUncertainty).toBe(PRESS_3D);
    expect(FITTED_OVERRIDES[BENCH]?.maxPeakToMeanRatio).toBe(BENCH_PEAK_CAP);
    expect(cameraTunablesFor("Incline Bench Press", "horizontal_press_or_row").values.maxPeakToMeanRatio).toBe(SHARED_PEAK_CAP);
    // The row has its own peak cap since round forty (2026-12-15), the sensor's peak over mean.
    expect(FITTED_OVERRIDES[ROW]?.maxPeakToMeanRatio).toBe(1.6);
  });

  it("the bench's peak moves toward the sensor and its range and count do not move", () => {
    const bench = capture(BENCH_SET);
    const replay = replayCapture(bench);
    expect(replay.repCount).toBe(LOGGED_REPS);
    expect(replay.metrics?.peakVelocityMps ?? 0).toBeLessThan(bench.reported.peakVelocityMps);
    expect(replay.metrics?.peakVelocityMps ?? 0).toBeGreaterThan(OVR_BENCH_PEAK);
  });

  // Since round forty (2026-12-15, the bench's plate bias 1.05) this take alone reads +1.77% with the
  // version and +0.61% without; across the bench's LiDAR takes the version still brings them closer.
  it("the bench's first learned LiDAR version is on record and brings the bench's LiDAR takes closer", () => {
    expect(LIDAR_VERSIONS.some((v) => v.id === "lidar-bench-press-v1")).toBe(true);
    const rows = ACCURACY_LEDGER.filter((r) => r.exercise === BENCH && r.candidates.some((c) => c.source === "lidar"));
    const avg = (xs: number[]) => xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length;
    expect(avg(rows.map((r) => errorPctFor(r)))).toBeLessThan(avg(rows.map((r) => errorPctFor(r, {}, { applyLearnedLidar: false }))));
  });

  it("the four rows record the live pipeline, and every lift's evidence opens with this round", () => {
    [ROW_RIGHT_ROW, ROW_LEFT_ROW, PRESS_ROW, BENCH_ROW].forEach((id) =>
      expect(errorPctFor(row(id)), id).toBeCloseTo(row(id).liveErrorPct, ONE_DECIMAL),
    );
    // Round forty (2026-12-15) added a newer entry to each; this round's follows it.
    [ROW, PRESS, BENCH].forEach((lift) => expect(FITTED_OVERRIDE_EVIDENCE[lift]?.includes(ROUND_HEAD), lift).toBe(true));
  });
});
