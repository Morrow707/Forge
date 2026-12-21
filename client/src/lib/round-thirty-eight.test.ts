import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-14-export.json";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { FITTED_OVERRIDES, FITTED_OVERRIDE_EVIDENCE, SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { LIDAR_VERSIONS } from "@shared/lidar-learning";
import { trackingDiagnosticsSchema } from "@shared/schema";
import { ARM_LENGTH_RECORD_LINE, ArmLengthWatch, MIN_ARM_RATIO_FRAMES } from "./arm-length-watch";
import { CREEP_MIN_SECONDS, creepStartBeforeRest } from "./bar-tracking";
import { replayCapture, type StoredCapture } from "./capture-replay";
import {
  EquipmentOffsetLearner,
  MIN_EQUIPMENT_AGREEMENT_FRAMES,
  PLATE_DISPUTE_MAX_MS,
  PlateRiding,
  chooseBarPoint,
  type EquipmentPoint,
} from "./equipment-bar-point";
import { APEX_DESCENT_SAMPLES, measureCountermovement } from "./jump-tracking";

/** ROUND THIRTY-EIGHT, 2026-12-14, build 947, at 0.5x beside the OVR: back squat 135x5, Romanian
 *  deadlift 135x8, box jump x5 (OVR rep 1 is a set-up jump, Scott). The RDL saved 44.2cm against
 *  the OVR's 51.7: the right wrist was misread at the bottom of the pulls and the bar point is
 *  the middle of the two wrists. Scott: "We know the length of my wrists ... why didn't overwatch
 *  catch this and tell it it was incorrect and to use the correct barbell movement?" */
const RDL = "Romanian Deadlift";
const SQUAT = "Back Squat";
const RDL_SET = "2026-12-14-rdl-set-1";
const SQUAT_SET = "2026-12-14-back-squat-set-1";
const JUMP_SET = "2026-12-14-box-jump-set-1";
const RDL_ROW = "2026-12-14-romanian-deadlift";
const SQUAT_ROW = "2026-12-14-back-squat";
const ROUND_HEAD = "2026-12-14, round thirty-eight";
const RDL_ARM_LINE = 0.15;
const RDL_PLATE_LINE = 0.08;
const SQUAT_PEAK_WITHIN_PCT = 5;
const OVR_SQUAT_MEAN = 0.73;
const SQUAT_MEAN_SINCE_12_21 = 0.72;
/** The five squat peaks replayed with the fitted slope (OVR 1.14, 1.13, 1.17, 0.92, 1.02). */
const SQUAT_REP_PEAKS = Object.freeze([1.15, 1.14, 1.24, 0.95, 1.05]);
const OVR_SQUAT_PEAK = 1.07;
const PHONE_SQUAT_PEAK = 1.25;
const PHONE_RDL_ROM_CM = 44.2;
const OVR_RDL_ROM_CM = 51.72;
const WEAK_WRIST = 0.35;
const STRONG_WRIST = 0.7;
const SHORT_ARM_RATIO = 0.85;
const NEAR_EQUAL_LOW = 0.9;
const NEAR_EQUAL_HIGH = 1.1;
const MIN_WEAK_FRAMES = 20;
const HALF = 2;
const ARM = 0.64;
const SHORT_ARM = 0.45;
const ALMOST_ARM = 0.6;
const FRAMES = MIN_ARM_RATIO_FRAMES + 1;
const GRIP = 0.7;
const OFFSET = 0.04;
const STEP = 0.01;
const FAR = 0.2;
const FRAME_MS = 33;
const PLATE_CONFIDENCE = 0.9;
const HAND_CONFIDENCE = 0.6;
const PEAK_SPEED = 1;
const CREEP_SPEED = 0.07;
const DRIVE_SPEED = 0.8;
const DRIVE_SAMPLES = 10;
const LONG_CREEP_SAMPLES = 20;
const SHORT_CREEP_SAMPLES = 5;
const WITHIN_PCT = 3;
const PERCENT = 100;
const LINE_COMMENT = "//";
const BLOCK_LINE_STARTS = ["/*", "*"];
const MS_PER_SECOND = 1000;
/** A hip trace, y down: stand, dip, drive, then a flight with ONE misread sample before the apex. */
const HIP_WITH_ONE_MISREAD = Object.freeze([1, 1, 1, 1.1, 1.2, 1.25, 1.2, 1.1, 0.95, 0.8, 0.7, 0.74, 0.6, 0.55, 0.52, 0.5, 0.52, 0.56, 0.6]);
/** Rise-to-apex seconds the phone saved per jump on 12-14 (jump 1 has none). */
const PHONE_RISE_SECONDS = Object.freeze([null, 0.52, 0.54, 0.52, 0.32, 0.43]);
const always = () => true;

type Witness = { t: number; sh: number | null; lw: number | null; rw: number | null; lwv: number | null; rwv: number | null };
type Capture = StoredCapture & {
  reported: { romCm: number | null; peakVelocityMps: number | null; jumpBreakdown?: { countermovement?: { riseToApexSeconds?: number } | null }[] | null };
  bodyWitnessTrace: { points: Witness[] };
  trackingDiagnostics: Record<string, unknown>;
};
const captures = fixture as unknown as Capture[];
const capture = (setId: string) => {
  const found = captures.find((c) => c.setId === setId);
  if (!found) throw new Error(`no capture ${setId} in the 12-14 fixture`);
  return found;
};
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / HALF)];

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

describe("the RDL's right wrist was read up the arm, which is the premise", () => {
  const armRatios = (keep: (p: Witness) => boolean) =>
    capture(RDL_SET)
      .bodyWitnessTrace.points.filter((p) => p.sh != null && p.lw != null && p.rw != null && p.lwv != null && p.rwv != null && keep(p))
      .map((p) => ((p.rw as number) - (p.sh as number)) / ((p.lw as number) - (p.sh as number)));

  it("the phone saved 44.2cm where the OVR read 51.72", () => {
    expect(capture(RDL_SET).reported.romCm).toBe(PHONE_RDL_ROM_CM);
  });

  it("with both wrists seen well the two arms read the same length", () => {
    const ratio = median(armRatios((p) => (p.rwv as number) >= STRONG_WRIST && (p.lwv as number) >= STRONG_WRIST));
    expect(ratio).toBeGreaterThan(NEAR_EQUAL_LOW);
    expect(ratio).toBeLessThan(NEAR_EQUAL_HIGH);
  });

  it("with the right wrist seen faintly its arm reads short while the left is seen well", () => {
    const weak = armRatios((p) => (p.rwv as number) < WEAK_WRIST && (p.lwv as number) >= STRONG_WRIST);
    expect(weak.length).toBeGreaterThan(MIN_WEAK_FRAMES);
    expect(median(weak)).toBeLessThan(SHORT_ARM_RATIO);
  });
});

describe("an arm does not change length", () => {
  const taught = () => {
    const watch = new ArmLengthWatch();
    Array.from({ length: FRAMES }).forEach(() => watch.judge(ARM, ARM, RDL_ARM_LINE));
    return watch;
  };

  it("says nothing until the take has its own ratio", () => {
    const watch = new ArmLengthWatch();
    expect(watch.judge(ARM, SHORT_ARM, RDL_ARM_LINE).suspect).toBeNull();
    expect(watch.usualRatio).toBeNull();
  });

  it("blames the wrist whose own arm changed, on either side", () => {
    expect(taught().judge(ARM, SHORT_ARM, RDL_ARM_LINE).suspect).toBe("right");
    expect(taught().judge(SHORT_ARM, ARM, RDL_ARM_LINE).suspect).toBe("left");
  });

  it("leaves arms that bend or foreshorten together alone", () => {
    expect(taught().judge(SHORT_ARM, SHORT_ARM, RDL_ARM_LINE).suspect).toBeNull();
    expect(taught().judge(ARM, ALMOST_ARM, RDL_ARM_LINE).suspect).toBeNull();
  });

  it("a refused frame never joins the history it was judged against", () => {
    const watch = taught();
    const before = watch.framesLearned;
    Array.from({ length: FRAMES * HALF }).forEach(() => watch.judge(ARM, SHORT_ARM, RDL_ARM_LINE));
    expect(watch.framesLearned).toBe(before);
    expect(watch.judge(ARM, SHORT_ARM, RDL_ARM_LINE).suspect).toBe("right");
  });
});

describe("a riding plate settles a dispute with the hands", () => {
  const plateAt = (y: number): EquipmentPoint => ({ x: 0, y, confidence: PLATE_CONFIDENCE });
  const handsAt = (y: number) => ({ x: 0, y: y + OFFSET, confidence: HAND_CONFIDENCE });
  const run = (disputeGrips: number, plateMoves: boolean) => {
    const learner = new EquipmentOffsetLearner();
    const riding = new PlateRiding();
    const frames = MIN_EQUIPMENT_AGREEMENT_FRAMES * HALF + Math.ceil((GRIP * HALF) / STEP);
    const ask = (i: number, handsY: number) =>
      chooseBarPoint({
        hands: handsAt(handsY),
        handsWeak: false,
        equipment: plateAt(plateMoves ? i * STEP : 0),
        label: "plate",
        learner,
        gripWidthUnits: GRIP,
        plausible: always,
        dispute: { riding, disputeGrips, recordLineGrips: RDL_PLATE_LINE, t: i * FRAME_MS },
      });
    Array.from({ length: frames }).forEach((_, i) => ask(i, plateMoves ? i * STEP : 0));
    return { ask, frames, learner };
  };

  it("places the bar where the plate puts it when the hands leave it, on a lift with a line", () => {
    const { ask, frames } = run(RDL_PLATE_LINE, true);
    const choice = ask(frames, frames * STEP - FAR);
    expect(choice.from).toBe("equipment_over_disputed_hands");
    expect(choice.point?.y).toBeCloseTo(frames * STEP + OFFSET, HALF);
  });

  it("at a line of 0 the hands keep the point, the dispute is counted and the frame still teaches", () => {
    const { ask, frames, learner } = run(0, true);
    const before = learner.agreementFrames;
    const choice = ask(frames, frames * STEP - FAR);
    expect(choice.from).toBe("hands");
    expect(choice.disputed).toBe(true);
    expect(learner.agreementFrames).toBe(before + 1);
  });

  it("a plate that never travelled with the hands is not given the point", () => {
    const { ask, frames } = run(RDL_PLATE_LINE, false);
    expect(ask(frames, -FAR).from).toBe("hands");
  });

  it("a dispute that outlasts its limit ends the plate's ride", () => {
    const { ask, frames } = run(RDL_PLATE_LINE, true);
    const late = frames + Math.ceil(PLATE_DISPUTE_MAX_MS / FRAME_MS) + HALF;
    ask(frames, frames * STEP - FAR);
    expect(ask(late, frames * STEP - FAR).from).toBe("hands");
  });
});

describe("a creep into the hold is not part of the pull", () => {
  const series = (creepSamples: number) => {
    const speeds = [...Array.from({ length: DRIVE_SAMPLES }, () => DRIVE_SPEED), ...Array.from({ length: creepSamples }, () => CREEP_SPEED)];
    return { speeds, times: speeds.map((_, i) => i * FRAME_MS), end: speeds.length - 1 };
  };

  it("a slow tail longer than the minimum is cut where it began", () => {
    const { speeds, times, end } = series(LONG_CREEP_SAMPLES);
    expect((LONG_CREEP_SAMPLES * FRAME_MS) / MS_PER_SECOND).toBeGreaterThan(CREEP_MIN_SECONDS);
    expect(creepStartBeforeRest(speeds, times, 0, end, PEAK_SPEED)).toBe(DRIVE_SAMPLES);
  });

  it("the ordinary slowing into the top is left alone", () => {
    const { speeds, times, end } = series(SHORT_CREEP_SAMPLES);
    expect(creepStartBeforeRest(speeds, times, 0, end, PEAK_SPEED)).toBe(end);
  });
});

describe("a jump's apex needs a descent that lasts", () => {
  const ys = [...HIP_WITH_ONE_MISREAD];
  const pts = ys.map((y, i) => ({ t: i * FRAME_MS, x: 0, y, z: 0, confidence: 1 }));
  const TAKEOFF_IDX = 9;
  const APEX_IDX = 15;

  it("one misread sample in the flight does not end the search", () => {
    const cm = measureCountermovement(pts, ys, null, pts[TAKEOFF_IDX].t);
    expect(APEX_DESCENT_SAMPLES).toBe(HALF);
    expect(cm?.apexT).toBe(pts[APEX_IDX].t);
  });

  it("the 12-14 box set read two apexes early, which is the premise", () => {
    const rises = (capture(JUMP_SET).reported.jumpBreakdown ?? []).map((j) => j.countermovement?.riseToApexSeconds ?? null);
    expect(rises).toEqual([...PHONE_RISE_SECONDS]);
  });
});

describe("each lift's step is its own", () => {
  it("the RDL acts on both hand checks; every other lift only counts them", () => {
    const rdl = cameraTunablesFor(RDL, "deadlift").values;
    expect(rdl.maxArmLengthMismatch).toBe(RDL_ARM_LINE);
    expect(rdl.plateOverHandsDisputeGrips).toBe(RDL_PLATE_LINE);
    expect(ARM_LENGTH_RECORD_LINE).toBe(RDL_ARM_LINE);
    expect(SHARED_CAMERA_TUNABLES.maxArmLengthMismatch).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.plateOverHandsDisputeGrips).toBe(0);
    ["Bench Press", "Conventional Deadlift", "Barbell Shoulder Press", "Pendlay Row"].forEach((lift) => {
      expect(cameraTunablesFor(lift).values.maxArmLengthMismatch, lift).toBe(0);
      expect(cameraTunablesFor(lift).values.plateOverHandsDisputeGrips, lift).toBe(0);
    });
  });

  it("the squat reads its speed as a fitted slope: today's peak comes from +17% to within 5% of the OVR, with no cap", () => {
    expect(FITTED_OVERRIDES[SQUAT].speedLineFit).toBe(1);
    expect(FITTED_OVERRIDES[SQUAT].maxPeakToMeanRatio).toBeUndefined();
    expect(SHARED_CAMERA_TUNABLES.speedLineFit).toBe(0);
    ["Front Squat", "Bench Press", RDL].forEach((lift) => expect(cameraTunablesFor(lift).values.speedLineFit, lift).toBe(0));
    const squat = capture(SQUAT_SET);
    expect(squat.reported.peakVelocityMps).toBe(PHONE_SQUAT_PEAK);
    const metrics = replayCapture(squat).metrics;
    expect(Math.abs((metrics?.peakVelocityMps ?? 0) / OVR_SQUAT_PEAK - 1) * PERCENT).toBeLessThan(SQUAT_PEAK_WITHIN_PCT);
    expect(metrics?.repBreakdown.map((r) => r.peakVelocityMps)).toEqual([...SQUAT_REP_PEAKS]);
    // 2026-12-21: the squat reads its mean over the raw travel (driveDistanceFromRaw 1); this take read the OVR's 0.73 exactly and reads 0.72 now.
    expect(metrics?.meanVelocityMps).toBe(SQUAT_MEAN_SINCE_12_21);
  });

  it("every lift filmed today has this round written in its evidence", () => {
    [SQUAT, RDL, "Box Jump"].forEach((lift) => expect(FITTED_OVERRIDE_EVIDENCE[lift].includes(ROUND_HEAD), lift).toBe(true));
  });

  it("both takes are ledger rows, and the RDL has its first learned LiDAR version", () => {
    const rdl = ACCURACY_LEDGER.find((r) => r.id === RDL_ROW);
    const squat = ACCURACY_LEDGER.find((r) => r.id === SQUAT_ROW);
    expect(rdl?.sensorRomCm).toBe(OVR_RDL_ROM_CM);
    expect(Math.abs(rdl?.liveErrorPct ?? PERCENT)).toBeLessThan(WITHIN_PCT);
    expect(Math.abs(squat?.liveErrorPct ?? PERCENT)).toBeLessThan(WITHIN_PCT);
    expect(LIDAR_VERSIONS.some((v) => v.exercise === RDL)).toBe(true);
  });
});

describe("the tracker asks the checks and the record survives the save", () => {
  const dialog = codeOf("client/src/components/av-bar-tracker-dialog.tsx");

  it("the bar tracker judges the arms on a two-handed lift only, and hands the plate its dispute", () => {
    expect(dialog).toContain("armWatch.judge(leftArm, rightArm, armLine)");
    expect(dialog).toContain("if (fusedLeft && fusedRight && !unilateralWorkingHand && !barOnBack) {");
    expect(dialog).toContain("dispute: { riding: plateRiding, disputeGrips: handChecks.plateOverHandsDisputeGrips");
    expect(dialog).toContain("if (handChecks.maxArmLengthMismatch > 0) {");
  });

  it("the server keeps the hand checks' counts", () => {
    const handChecks = {
      armLengthLine: RDL_ARM_LINE,
      armLengthUsualRatio: 1,
      wristsSuspectByArmLength: { left: 0, right: 1 },
      wristsRefusedByArmLength: 1,
      plateDisputeLineGrips: RDL_PLATE_LINE,
      framesHandsDisputedByRidingPlate: 1,
    };
    const stored = capture(RDL_SET).trackingDiagnostics as { trace: Record<string, unknown> };
    const parsed = trackingDiagnosticsSchema.parse({ ...stored, trace: { ...stored.trace, handChecks, barPointFromEquipmentOverDisputedHands: 1 } });
    expect(parsed.trace?.handChecks).toEqual(handChecks);
    expect(parsed.trace?.barPointFromEquipmentOverDisputedHands).toBe(1);
  });
});
