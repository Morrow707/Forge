import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-08-set-2-export.json";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import { LIDAR_VERSIONS, applyLearnedLidar, learnedLidarFor, lidarReadAtOf, type LidarVersion } from "@shared/lidar-learning";
import { buildPathTrace, trimOversizedLeadIn, type TrackedPoint } from "./bar-tracking";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { asFilmedX1000 } from "./ledger-replay";
import { lidarLearnings } from "./lidar-learning-score";
import {
  IMPLEMENT_FILL_CONFIDENCE_FACTOR,
  ImplementOffsetLearner,
  MIN_IMPLEMENT_OFFSET_FRAMES,
  oneArmYardstickMetres,
  workingHandPoint,
  type HandPoint,
} from "./working-hand-point";

/** ROUND THIRTY-SIX, 2026-12-08, build 929: set 2 of bench and dumbbell press, sets 3 (left) and 4
 *  (right) of the single-arm row, beside the OVR. The right row read 94.4cm a rep against the
 *  sensor's 48.99cm and found 7 of 8; the left read +10.8% by two errors cancelling. */
const ROW = "Single-Arm Dumbbell Row";
const PRESS = "Dumbbell Shoulder Press";
const BENCH = "Bench Press";
const ROW_VERSION_ID = "lidar-single-arm-dumbbell-row-v1";
const ROW_RIGHT_ID = "2026-12-08-row-right-set-4";
const OVR_ROW_RIGHT_ROM_CM = 48.99;
const PHONE_ROW_RIGHT_ROM_CM = 94.4;
const LOGGED_REPS = 8;
const WITHIN_PCT = 3;
const STATURE_IN = 75;
const WRIST_X = 0.2;
const WRIST_Y = 0.5;
const WRIST: { x: number; y: number } = { x: WRIST_X, y: WRIST_Y };
const WRIST_CONFIDENCE = 0.8;
const MOTION_OFFSET_X = 0.12;
const MOTION_OFFSET_Y = 0.25;
const MOTION_OFFSET: { x: number; y: number } = { x: MOTION_OFFSET_X, y: MOTION_OFFSET_Y };
const MOTION_CONFIDENCE = 0.6;
const TRAVEL_M = 0.45;
const FRAMES = 40;
const SWING_FRAMES = 6;
const TWO = 2;
const DIGITS = 9;
const FOUR_DIGITS = 4;
const SIX_DIGITS = 6;
const CM_PER_M = 100;
const RAW_LIDAR_SCALE = 0.003433741414168391;
const RAW_LIDAR_UNCERTAINTY = 0.06;
const ROW_TAKES_OF_ITS_CURRENT_KIND = 5; // 5 after round forty-seven (2026-12-29): the five right-arm takes of that day took their distance from LiDAR's own depth at the feet (a thin floor scan), which is the row's newest kind of reading; the four left-arm scene reads teach nothing; 20 before (the feet readings of 12-18 and 12-22); 20 after round forty-five (2026-12-22, the ten row takes of 2026-12-22 at 1x join the ten of 12-18); 10 before; the ten of 2026-12-18 at 1x; from 2026-12-21 a lift is taught by the takes filmed through its newest take's lens, and the eight earlier ones at the feet were at 0.5x
const OVERSIZED_RATIO = 1.6;
const PICKUP_ABOVE_HANG = 0.2;
const BENCH_DEPTH = 0.105; // 0.105 after round forty-five (2026-12-22, bench depth 0.105); 0.11 before
const PRESS_3D = 0.08; // 0.08 after round forty-five (2026-12-22, press 3D 0.08); 0.07 before; round thirty-seven (2026-12-11) stepped it from this round's 0.06
const ROW_DEPTH = 0.95; // 0.95 after round forty-seven (2026-12-29, row depth 0.95); 0.9 before; 0.9 after round forty-five (2026-12-22, row depth 0.9); 0.85 before; 0.85 round forty-three's step gate (2026-12-18); 0.8 from the step gate (2026-12-15)
const REPLAY_UNDER_SHIPPED = 0.75;
const COMMENT_STARTS = ["//", "/*", "*"];

const captures = fixture as unknown as StoredCapture[];
const captureById = (id: string): StoredCapture => {
  const found = captures.find((c) => String(c.setId) === id);
  if (!found) throw new Error(`no capture ${id} in the fixture`);
  return found;
};
const motionAt = (wrist: { x: number; y: number }): HandPoint => ({ x: wrist.x - MOTION_OFFSET.x, y: wrist.y - MOTION_OFFSET.y, confidence: MOTION_CONFIDENCE });
const wristAt = (i: number): { x: number; y: number } => ({ x: WRIST.x, y: WRIST.y + TRAVEL_M * Math.sin(i / SWING_FRAMES) });
const stripComments = (src: string): string =>
  src
    .split("\n")
    .filter((line) => !COMMENT_STARTS.some((start) => line.trimStart().startsWith(start)))
    .join("\n");
const read = (rel: string): string => readFileSync(path.join(process.cwd(), rel), "utf8");

describe("on a one-arm lift the working wrist places the point", () => {
  it("the point is the wrist itself, however far away the motion tracker's point sits", () => {
    const learner = new ImplementOffsetLearner();
    const choice = workingHandPoint({ wrist: WRIST, wristConfidence: WRIST_CONFIDENCE, implement: motionAt(WRIST), learner, yardstickUnits: oneArmYardstickMetres(STATURE_IN) });
    expect(choice.from).toBe("wrist");
    expect(choice.point?.x).toBe(WRIST.x);
    expect(choice.point?.y).toBe(WRIST.y);
    expect(choice.point?.confidence).toBeCloseTo((WRIST_CONFIDENCE + MOTION_CONFIDENCE) / TWO, DIGITS);
    expect(learner.frames).toBe(1);
  });

  it("the trace travels what the wrist travels: the average it replaces lost a share of it", () => {
    const learner = new ImplementOffsetLearner();
    const stillMotionPoint: HandPoint = { x: WRIST.x, y: WRIST.y, confidence: MOTION_CONFIDENCE };
    const ys = Array.from({ length: FRAMES }, (_, i) => {
      const choice = workingHandPoint({ wrist: wristAt(i), wristConfidence: WRIST_CONFIDENCE, implement: stillMotionPoint, learner, yardstickUnits: oneArmYardstickMetres(STATURE_IN) });
      return choice.point?.y ?? NaN;
    });
    const wristYs = Array.from({ length: FRAMES }, (_, i) => wristAt(i).y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(Math.max(...wristYs) - Math.min(...wristYs), DIGITS);
  });

  it("a frame the wrist missed is filled through the learned offset, once it has held steady", () => {
    const learner = new ImplementOffsetLearner();
    const yardstick = oneArmYardstickMetres(STATURE_IN);
    Array.from({ length: MIN_IMPLEMENT_OFFSET_FRAMES }, (_, i) => wristAt(i)).forEach((w) => learner.observe(motionAt(w), w));
    const hidden = wristAt(MIN_IMPLEMENT_OFFSET_FRAMES);
    const choice = workingHandPoint({ wrist: hidden, wristConfidence: 0, implement: motionAt(hidden), learner, yardstickUnits: yardstick });
    expect(choice.from).toBe("implement_offset");
    expect(choice.point?.y).toBeCloseTo(hidden.y, DIGITS);
    expect(choice.point?.x).toBeCloseTo(hidden.x, DIGITS);
    expect(choice.point?.confidence).toBeCloseTo((MOTION_CONFIDENCE * IMPLEMENT_FILL_CONFIDENCE_FACTOR) / TWO, DIGITS);
  });

  it("before the offset has enough frames, a frame the wrist missed has no point", () => {
    const learner = new ImplementOffsetLearner();
    learner.observe(motionAt(WRIST), WRIST);
    expect(workingHandPoint({ wrist: WRIST, wristConfidence: 0, implement: motionAt(WRIST), learner, yardstickUnits: oneArmYardstickMetres(STATURE_IN) }).from).toBe("none");
  });

  it("a motion point that does not move with the hand never fills", () => {
    const learner = new ImplementOffsetLearner();
    const still: HandPoint = { x: WRIST.x, y: WRIST.y, confidence: MOTION_CONFIDENCE };
    Array.from({ length: FRAMES }, (_, i) => wristAt(i)).forEach((w) => learner.observe(still, w));
    expect(learner.ready(oneArmYardstickMetres(STATURE_IN))).toBe(false);
    expect(workingHandPoint({ wrist: WRIST, wristConfidence: 0, implement: still, learner, yardstickUnits: oneArmYardstickMetres(STATURE_IN) }).point).toBeNull();
  });

  it("with no height on file there is no yardstick, so the motion point never fills", () => {
    expect(oneArmYardstickMetres(null)).toBeNull();
    const learner = new ImplementOffsetLearner();
    Array.from({ length: FRAMES }, (_, i) => wristAt(i)).forEach((w) => learner.observe(motionAt(w), w));
    expect(learner.ready(null)).toBe(false);
  });

  it("the bar tracker uses it for a one-arm lift and still records the motion tracker", () => {
    const dialog = stripComments(read("client/src/components/av-bar-tracker-dialog.tsx"));
    expect(dialog).toContain("? workingHandPoint({");
    expect(dialog).toContain("const placed = oneArm ? oneArm.point : blended;");
    expect(dialog).toContain("barPointFromImplementOffset,");
    const schema = read("shared/schema.ts");
    expect(schema).toContain("barPointFromImplementOffset: z.number().optional()");
    expect(schema).toContain("implementOffsetSpread: z.number().nullable().optional()");
  });
});

describe("a learned LiDAR version applies only to the kind of reading it was learned from", () => {
  const reading = { scale: RAW_LIDAR_SCALE, uncertaintyFraction: RAW_LIDAR_UNCERTAINTY };

  it("every version on record says which kind it was learned from", () => {
    LIDAR_VERSIONS.forEach((v: LidarVersion) => expect(v.readAt, v.id).toBeDefined());
    expect(LIDAR_VERSIONS.find((v) => v.id === ROW_VERSION_ID)?.readAt).toBe("pose_depth");
  });

  it("the row's version is not applied to a reading that stayed at the feet (the 12-08 bug)", () => {
    const atFeet = applyLearnedLidar(reading, ROW, LIDAR_VERSIONS, lidarReadAtOf({ handsDistanceFrom: null }));
    expect(atFeet.learnedVersion).toBeNull();
    expect(atFeet.scale).toBe(reading.scale);
  });

  it("it is still applied to a reading carried by the 3D pose, the kind it was learned from", () => {
    const carried = applyLearnedLidar(reading, ROW, LIDAR_VERSIONS, lidarReadAtOf({ handsDistanceFrom: "pose_depth" }));
    expect(carried.learnedVersion).toBe(ROW_VERSION_ID);
    expect(carried.scale).toBeGreaterThan(reading.scale);
  });

  it("the press and the squat keep theirs for the readings they are taken by", () => {
    expect(learnedLidarFor(PRESS, LIDAR_VERSIONS, "over_the_feet", "ultraWide")?.id).toBe("lidar-dumbbell-shoulder-press-v1");
    // 2026-12-21: a version is learned through one lens, and the press has one for each.
    expect(learnedLidarFor(PRESS, LIDAR_VERSIONS, "over_the_feet", "wide")?.id).toBe("lidar-dumbbell-shoulder-press-v2");
    // The squat has one for each lens since its 12-21 sets at 1x taught v2 (v3 since 12-28).
    expect(learnedLidarFor("Back Squat", LIDAR_VERSIONS, "over_the_feet", "wide")?.id).toBe("lidar-back-squat-v3");
    expect(learnedLidarFor("Back Squat", LIDAR_VERSIONS, "over_the_feet", "ultraWide")?.id).toBe("lidar-back-squat-v1");
    // With no lens named the lift's newest answers, as it always did.
    expect(learnedLidarFor("Back Squat", LIDAR_VERSIONS, "over_the_feet")?.id).toBe("lidar-back-squat-v3");
    expect(learnedLidarFor(PRESS, LIDAR_VERSIONS, "pose_depth")).toBeNull();
  });

  // Two takes at the feet this round left the row recording; the two of 2026-12-11 make four, and a
  // correction learned from them does not bring them closer, so it holds.
  it("the row left its pose-depth version behind: takes of its newest kind of reading are scored on their own", () => {
    const row = lidarLearnings().find((l) => l.exercise === ROW);
    expect(row?.status).toBe("hold");
    expect(row?.readAt).toBe("feet_depth");
    expect(row?.takes).toBe(ROW_TAKES_OF_ITS_CURRENT_KIND);
  });

  it("the bar tracker reads a bent-over one-arm lift at the feet and names the reading's kind", () => {
    const dialog = stripComments(read("client/src/components/av-bar-tracker-dialog.tsx"));
    expect(dialog).toContain('measureAt: unilateralWorkingHand && !postureAllowsHeightCalibration(posture) ? "feet" : "wrists"');
    expect(dialog).toContain("applyLearnedLidar(lidarRuler.reading, exerciseName, undefined, lidarReadAtOf(lidarRuler.reading), lidarLensOf(lidarFovDeg))");
  });

  it("the press row replays as filmed with the version the phone applied", () => {
    const press = ACCURACY_LEDGER.find((r) => r.id === "2026-12-08-dumbbell-shoulder-press-set-2");
    if (!press) throw new Error("the press row is gone");
    expect(press.lidarVersionAsFilmed).toBe("lidar-dumbbell-shoulder-press-v1");
    expect(asFilmedX1000(press) / press.shippedScaleX1000).toBeCloseTo(1, FOUR_DIGITS);
  });
});

describe("the first rep glued to a hold after the pickup", () => {
  it("a leading phase that is a rep's travel and several reps long keeps its last rep", () => {
    const REP_M = 0.5;
    const REP_FRAMES = 14;
    const HOLD_FRAMES = 60;
    const REPS = 5;
    const FRAME_MS = 33;
    const pickup = Array.from({ length: REP_FRAMES }, (_, i) => (1 + PICKUP_ABOVE_HANG) * REP_M - (PICKUP_ABOVE_HANG * REP_M * (i + 1)) / REP_FRAMES);
    const hold = Array.from({ length: HOLD_FRAMES }, () => REP_M);
    const up = Array.from({ length: REP_FRAMES }, (_, i) => REP_M - (REP_M * (i + 1)) / REP_FRAMES);
    const down = Array.from({ length: REP_FRAMES }, (_, i) => (REP_M * (i + 1)) / REP_FRAMES);
    const cycles = Array.from({ length: REPS }, () => [...down, ...up]).flat();
    const positions = [(1 + PICKUP_ABOVE_HANG) * REP_M, ...pickup, ...hold, ...up, ...cycles];
    const times = positions.map((_, i) => i * FRAME_MS);
    const firstUpEnd = 1 + pickup.length + hold.length + up.length - 1;
    const phases = [
      { startIdx: 0, endIdx: firstUpEnd },
      ...Array.from({ length: REPS * TWO }, (_, k) => ({ startIdx: firstUpEnd + k * REP_FRAMES, endIdx: firstUpEnd + (k + 1) * REP_FRAMES })),
    ];
    const withoutTimes = trimOversizedLeadIn(phases, positions, OVERSIZED_RATIO);
    expect(withoutTimes).toBe(phases);
    const trimmed = trimOversizedLeadIn(phases, positions, OVERSIZED_RATIO, times);
    expect(trimmed).toHaveLength(phases.length);
    expect(trimmed[0].endIdx).toBe(firstUpEnd);
    expect(trimmed[0].startIdx).toBeGreaterThan(pickup.length);
    expect(times[trimmed[0].endIdx] - times[trimmed[0].startIdx]).toBeLessThan((HOLD_FRAMES * FRAME_MS) / TWO);
  });

  it("the 12-08 right-arm row counts its eight pulls at the sensor's scale, where the phone found seven at 94cm", () => {
    const capture = captureById(ROW_RIGHT_ID);
    expect(capture.loggedReps).toBe(LOGGED_REPS);
    const toSensorScale = OVR_ROW_RIGHT_ROM_CM / PHONE_ROW_RIGHT_ROM_CM;
    const rescaled: StoredCapture = { ...capture, barPathTrace: capture.barPathTrace.map((p) => ({ ...p, x: p.x * toSensorScale, y: p.y * toSensorScale })) };
    const replay = replayCapture(rescaled);
    expect(replay.repCount).toBe(LOGGED_REPS);
    expect(Math.abs((replay.metrics?.romCm ?? 0) / OVR_ROW_RIGHT_ROM_CM - 1) * CM_PER_M).toBeLessThan(WITHIN_PCT);
  });
});

describe("the record this round added", () => {
  it("every trace point can carry the equipment's own centre, earned or not", () => {
    const ORIGIN_Y = 0.2;
    const PLATE_Y = 0.55;
    const points: TrackedPoint[] = [{ t: 0, x: 0, y: ORIGIN_Y, z: 0, confidence: WRIST_CONFIDENCE, equipmentRawY: PLATE_Y }];
    const [stored] = buildPathTrace(points, { x: 0, y: ORIGIN_Y });
    expect(stored.py).toBeCloseTo((PLATE_Y - ORIGIN_Y) * CM_PER_M, SIX_DIGITS);
    expect(read("shared/schema.ts")).toContain("py: z.number().optional()");
    expect(stripComments(read("client/src/components/av-bar-tracker-dialog.tsx"))).toContain("equipmentRawY: verticalSign * equipmentPoint.y");
  });

  it("each lift's step is in its own record", () => {
    expect(FITTED_OVERRIDES[BENCH]?.depthRulerUncertainty).toBe(BENCH_DEPTH);
    expect(FITTED_OVERRIDES[PRESS]?.body3DCorrectedUncertainty).toBe(PRESS_3D);
    expect(FITTED_OVERRIDES[ROW]?.depthRulerUncertainty).toBe(ROW_DEPTH);
  });

  it("the two row rows say they shipped under the learned-version defect and no longer replay to it", () => {
    const rows = ACCURACY_LEDGER.filter((r) => r.date === "2026-12-08" && r.exercise === ROW);
    expect(rows).toHaveLength(TWO);
    rows.forEach((r) => {
      expect(r.shippedUnderDefect, r.id).toContain("learned row version");
      expect(r.lidarReadAt, r.id).toBe("feet");
      expect(asFilmedX1000(r) / r.shippedScaleX1000, r.id).toBeLessThan(REPLAY_UNDER_SHIPPED);
    });
  });
});
