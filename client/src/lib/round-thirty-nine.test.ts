import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-14-set-2-export.json";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { LIFTS_WHERE_THE_SKELETON_VOTES, SKELETON_UNEARNED_UNCERTAINTY } from "@shared/athlete-body-model";
import { FITTED_OVERRIDE_EVIDENCE, SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { errorPctFor } from "./ledger-replay";

/** ROUND THIRTY-NINE, 2026-12-14, the second round of the day: set 2 of back squat 135x5, Romanian
 *  deadlift 135x8 and box jump x5 (OVR reps 2-6), filmed on build 951, the first take with round
 *  thirty-eight on the phone. Scott, on the RDL reading 22% short with LiDAR, the plate and the
 *  athlete's own bones all available: "What is overwatch doing?" The athlete's stored skeleton was
 *  voting on every bar lift and reading low on every paired take; it no longer votes. */
const SQUAT = "Back Squat";
const RDL = "Romanian Deadlift";
const JUMP = "Box Jump";
const ROUND_HEAD = "2026-12-14, round thirty-nine";
const SQUAT_ROW = "2026-12-14-back-squat-set-2";
const RDL_ROW = "2026-12-14-romanian-deadlift-set-2";
const PHONE_RDL_ROM_CM = 44.2;
const OVR_RDL_ROM_CM = 56.52;
const PHONE_SQUAT_PEAK = 1.07;
const OVR_SQUAT_PEAK = 1.082;
const SQUAT_PEAK_WITHIN_PCT = 2;
const PERCENT = 100;
const RDL_WRISTS_REFUSED = 40;
const SQUAT_DEPTH_STEP = 0.8; // 0.8 from the step gate (2026-12-15); round thirty-nine stepped it to 0.21
const RDL_SHOULDER_STEP = 0.15; // 0.15 from the step gate (round forty-six, 2026-12-28); round thirty-nine stepped it to 0.16
const JUMP_3D_STEP = 0.2;
const FILMED_ON_BUILD = 951;
const SKELETON_GRAIN_OF_SALT = 0.3;
const SKELETON_WAS_VOTING_ON = ["2026-12-11-single-arm-dumbbell-row-left-set-1", "2026-12-11-dumbbell-shoulder-press-set-1", "2026-12-14-back-squat", SQUAT_ROW, RDL_ROW];
const LINE_COMMENT = "//";
const BLOCK_LINE_STARTS = ["/*", "*"];

type Capture = {
  setId: string;
  exerciseName: string;
  reported: { romCm: number | null; peakVelocityMps: number | null };
  trackingDiagnostics: {
    trace?: { handChecks?: { wristsRefusedByArmLength?: number } };
    calibration?: { liftRecord?: { values?: Record<string, number> } };
  };
};
const captures = fixture as unknown as Capture[];
const capture = (lift: string) => {
  const found = captures.find((c) => c.exerciseName === lift);
  if (!found) throw new Error(`no ${lift} in the set-2 fixture`);
  return found;
};
const row = (id: string) => {
  const found = ACCURACY_LEDGER.find((r) => r.id === id);
  if (!found) throw new Error(`no ledger row ${id}`);
  return found;
};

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

describe("set 2 was filmed with round thirty-eight on the phone, which is the premise", () => {
  it("the RDL's arm check acted and the range still read 44.2cm against the OVR's 56.52", () => {
    const rdl = capture(RDL);
    expect(rdl.trackingDiagnostics.trace?.handChecks?.wristsRefusedByArmLength).toBe(RDL_WRISTS_REFUSED);
    expect(rdl.reported.romCm).toBe(PHONE_RDL_ROM_CM);
    expect(row(RDL_ROW).sensorRomCm).toBe(OVR_RDL_ROM_CM);
  });

  it("the squat's fitted-slope speed held on the phone: peak within 2% of the OVR with no cap", () => {
    const squat = capture(SQUAT);
    expect(squat.trackingDiagnostics.calibration?.liftRecord?.values?.speedLineFit).toBe(1);
    expect(squat.reported.peakVelocityMps).toBe(PHONE_SQUAT_PEAK);
    expect(Math.abs(PHONE_SQUAT_PEAK / OVR_SQUAT_PEAK - 1) * PERCENT).toBeLessThan(SQUAT_PEAK_WITHIN_PCT);
  });
});

describe("the athlete's stored skeleton votes as a grain of salt until it earns its place", () => {
  it("no lift has earned its full vote yet, and off the list it is heard at no tighter than 0.3", () => {
    expect(LIFTS_WHERE_THE_SKELETON_VOTES).toEqual([]);
    expect(SKELETON_UNEARNED_UNCERTAINTY).toBe(SKELETON_GRAIN_OF_SALT);
  });

  it("the bar tracker loosens an unearned vote and lets earned bones go first", () => {
    const dialog = codeOf("client/src/components/av-bar-tracker-dialog.tsx");
    expect(dialog).toContain("(skeletonEarned || !(bodyModelReading && bodyModelVotes))");
    expect(dialog).toContain("Math.max(skeletonReading.uncertaintyFraction, SKELETON_UNEARNED_UNCERTAINTY)");
  });

  it("the ledger replays the phone the same way", () => {
    const replay = codeOf("client/src/lib/ledger-replay.ts");
    expect(replay).toContain("Math.max(row.uncertaintiesAsFilmed.body_model, SKELETON_UNEARNED_UNCERTAINTY)");
    expect(replay).toContain("const skeletonYields = bonesEarned && !LIFTS_WHERE_THE_SKELETON_VOTES.includes(row.exercise);");
  });

  it("every paired take the skeleton voted on reads its recorded live error under the rule", () => {
    SKELETON_WAS_VOTING_ON.forEach((id) => {
      const r = row(id);
      expect(r.candidates.some((c) => c.source === "body_model"), id).toBe(true);
      expect(errorPctFor(r), id).toBeCloseTo(r.liveErrorPct, 1);
    });
  });
});

describe("each lift's step is its own", () => {
  it("the squat's depth ruler, the RDL's shoulder floor and the box jump's 3D ruler moved, and nobody else's", () => {
    expect(cameraTunablesFor(SQUAT, "squat").values.depthRulerUncertainty).toBe(SQUAT_DEPTH_STEP);
    expect(cameraTunablesFor(RDL, "deadlift").values.biacromialToleranceFraction).toBe(RDL_SHOULDER_STEP);
    expect(cameraTunablesFor(JUMP).values.body3DCorrectedUncertainty).toBe(JUMP_3D_STEP);
    expect(cameraTunablesFor("Front Squat", "squat").values.depthRulerUncertainty).toBe(SHARED_CAMERA_TUNABLES.depthRulerUncertainty);
    expect(cameraTunablesFor("Conventional Deadlift", "deadlift").values.biacromialToleranceFraction).toBe(SHARED_CAMERA_TUNABLES.biacromialToleranceFraction);
  });

  it("every lift filmed today has this round written in its evidence", () => {
    [SQUAT, RDL, JUMP].forEach((lift) => expect(FITTED_OVERRIDE_EVIDENCE[lift].includes(ROUND_HEAD), lift).toBe(true));
  });

  it("both bar takes are ledger rows filmed on 951", () => {
    [SQUAT_ROW, RDL_ROW].forEach((id) => expect(row(id).build).toBe(FILMED_ON_BUILD));
  });
});
