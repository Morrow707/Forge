import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LENS_HEIGHT_DISAGREEMENT,
  THIN_FLOOR_SHARE,
  gravityInImage,
  lensHeightFromStanding,
  lidarFloorScale,
} from "./lidar-floor-ruler";
import { reconcileScaleEstimates, type ScaleEstimate } from "./pose-tracking";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

/** Round thirty-four, 2026-12-07, build 920 beside the OVR. The Romanian Deadlift read +25%.
 *  LiDAR led the scale, and its floor scan had put the lens at 1.786m with 7% of its points on the
 *  floor. The same tripod read 1.64-1.68m on six takes on 2026-11-30 (16-70% floor). A lens read
 *  too high is an athlete read too far away, by the same share. The athlete's own standing height
 *  in the picture gives the lens height with no scan, and a thin scan is now held against it. */
const W = 720;
const H = 1280;
const FOV = 106.2;
const HALF = 0.5;
const HALF_TURN_DEG = 180;
const RAD = Math.PI / HALF_TURN_DEG;
const FOCAL = (H * HALF) / Math.tan(FOV * RAD * HALF);
const CENTRE: [number, number] = [W * HALF, H * HALF];
const STATURE_IN = 75;
const METRES_PER_INCH = 0.0254;
const ANKLE_SHARE_OF_STATURE = 0.039;
const SHOULDER_SHARE_OF_STATURE = 0.818;
const ANKLE_M = STATURE_IN * METRES_PER_INCH * ANKLE_SHARE_OF_STATURE;
const SHOULDER_M = STATURE_IN * METRES_PER_INCH * SHOULDER_SHARE_OF_STATURE;
const WRIST_M = 0.8;
const HINGED_SHOULDER_M = 1.1;
const JOINT_CONFIDENCE = 0.9;
const FRAMES_A_SECOND = 30;
const TAKE_FRAMES = 40;
const STILL_FRAMES = 20;
const HINGED_FRAMES = 80;
const LOCKOUT_FRAMES = 12;
/** Scans as the phone reports them: the 12-07 RDL's (high, thin) and variations on it. */
const HIGH_LENS_M = 1.79;
const LOW_LENS_M = 1.2;
const THIN_SHARE = 0.07;
const WIDE_SHARE = 0.3;
const SCAN_SPREAD_M = 0.03;
const SCAN_FRAMES = 8;
const JUST_INSIDE = 0.01;
const MM = 3;
const CM = 2;
const FLOOR_BAND = 0.02;
const LOWEST_FEET = 0.9;
const PCT = 100;
const STANDING_UNCERTAINTY = 0.04;
/** The 12-07 Romanian Deadlift, as recorded and as the OVR read it. */
const RDL_SCAN_LENS_M = 1.786;
const RDL_SENSOR_ROM_CM = 58.13; // OVR 23.4, 22.1, 23.7, 22.4, 23.6, 23.1, 23.0, 21.8 in
const RDL_STANDING_LENS_AT_LEAST_M = 1.6;
const RDL_STANDING_LENS_AT_MOST_M = 1.7;
const RDL_AS_FILMED_OVER_PCT = 24;
const RDL_CORRECTED_UNDER_PCT = 11;
const EARLIER_TAKES_AT_LEAST = 5;

type Point = { an: number | null; sh: number | null };
type Take = {
  date: string;
  exerciseName: string;
  heightIn: number;
  reported: { romCm: number };
  bodyWitnessTrace?: { points: Point[] };
  trackingDiagnostics: {
    recording: { cameraPitchDeg: number; cameraRollDeg: number };
    calibration: {
      scaleFactor: number;
      scaleBlend: { inputs: ScaleEstimate[] };
      lidarFloor: { ankleHeightM: number; scan: { cameraHeightM: number; floorShare: number } | null };
    };
  };
};

function load(name: string): Take[] {
  return JSON.parse(readFileSync(join(__dirname, "__fixtures__", name), "utf8")) as Take[];
}

/** Where a point `heightM` above the floor and `aheadM` along it lands in the picture, for a lens
 *  `lensM` above the floor tilted down by `pitchDeg`. Image pixels, y down. */
function project(lensM: number, pitchDeg: number, aheadM: number, heightM: number): [number, number] {
  const p = pitchDeg * RAD;
  const down = (lensM - heightM) * Math.cos(p) - aheadM * Math.sin(p);
  const depth = aheadM * Math.cos(p) + (lensM - heightM) * Math.sin(p);
  return [CENTRE[0], CENTRE[1] + (FOCAL * down) / depth];
}

/** A take of an athlete standing tall, as the phone sends it (Vision's y runs up from the bottom). */
function standingTake(lensM: number, pitchDeg: number, aheadM: number, frames = TAKE_FRAMES): NativePoseFrame[] {
  const joint = (name: string, at: [number, number]) => ({ name, x: at[0] / W, y: 1 - at[1] / H, confidence: JOINT_CONFIDENCE });
  const ankle = project(lensM, pitchDeg, aheadM, ANKLE_M);
  const shoulder = project(lensM, pitchDeg, aheadM, SHOULDER_M);
  const wrist = project(lensM, pitchDeg, aheadM, WRIST_M);
  return Array.from({ length: frames }, (_, i) => ({
    frameIndex: i,
    timestamp: i / FRAMES_A_SECOND,
    tracked: true,
    frameWidth: W,
    frameHeight: H,
    joints: [
      joint("leftAnkle", ankle),
      joint("rightAnkle", ankle),
      joint("leftShoulder", shoulder),
      joint("rightShoulder", shoulder),
      joint("leftWrist", wrist),
      joint("rightWrist", wrist),
    ],
  })) as unknown as NativePoseFrame[];
}

const scanOf = (cameraHeightM: number, floorShare: number) => ({ cameraHeightM, floorShare, spreadM: SCAN_SPREAD_M, frames: SCAN_FRAMES });
const TRUE_LENS_M = 1.6;
const PITCH = 6;
const AHEAD_M = 2.3;
const trueFeetDepth = AHEAD_M * Math.cos(PITCH * RAD) + (TRUE_LENS_M - ANKLE_M) * Math.sin(PITCH * RAD);

function read(scan: ReturnType<typeof scanOf>, extra: Record<string, unknown> = {}) {
  return lidarFloorScale({
    scan,
    pitchDeg: PITCH,
    rollDeg: 0,
    fovDeg: FOV,
    frames: standingTake(TRUE_LENS_M, PITCH, AHEAD_M),
    heightIn: STATURE_IN,
    feetStayOnTheFloor: true,
    standsTall: true,
    ...extra,
  }).reading!;
}

describe("the lens height the athlete's own standing height gives", () => {
  it("recovers the lens height from the ankle and the shoulder of an athlete standing tall", () => {
    const gravity = gravityInImage(PITCH, 0, false);
    const frames = Array.from({ length: STILL_FRAMES }, () => ({
      ankle: project(TRUE_LENS_M, PITCH, AHEAD_M, ANKLE_M),
      shoulder: project(TRUE_LENS_M, PITCH, AHEAD_M, SHOULDER_M),
      focal: FOCAL,
      centre: CENTRE,
      gravity,
    }));
    expect(lensHeightFromStanding(frames, STATURE_IN, ANKLE_M)).toBeCloseTo(TRUE_LENS_M, MM);
  });

  it("reads the frames where the athlete stands tallest, not the hinged ones", () => {
    const gravity = gravityInImage(PITCH, 0, false);
    const at = (shoulderHeightM: number) => ({
      ankle: project(TRUE_LENS_M, PITCH, AHEAD_M, ANKLE_M),
      shoulder: project(TRUE_LENS_M, PITCH, AHEAD_M, shoulderHeightM),
      focal: FOCAL,
      centre: CENTRE,
      gravity,
    });
    // Most of a deadlift is spent hinged, with the shoulders well under their standing height.
    const frames = [...Array.from({ length: HINGED_FRAMES }, () => at(HINGED_SHOULDER_M)), ...Array.from({ length: LOCKOUT_FRAMES }, () => at(SHOULDER_M))];
    expect(lensHeightFromStanding(frames, STATURE_IN, ANKLE_M)).toBeCloseTo(TRUE_LENS_M, MM);
  });

  it("says nothing with no height on file or no shoulders seen", () => {
    const gravity = gravityInImage(PITCH, 0, false);
    const frame = {
      ankle: project(TRUE_LENS_M, PITCH, AHEAD_M, ANKLE_M),
      shoulder: project(TRUE_LENS_M, PITCH, AHEAD_M, SHOULDER_M),
      focal: FOCAL,
      centre: CENTRE,
      gravity,
    };
    expect(lensHeightFromStanding(Array(STILL_FRAMES).fill(frame), null, ANKLE_M)).toBeNull();
    expect(lensHeightFromStanding(Array(STILL_FRAMES).fill({ ...frame, shoulder: null }), STATURE_IN, ANKLE_M)).toBeNull();
  });
});

describe("a thin floor scan is held against it", () => {
  it("a scan that saw little floor and reads the lens 12% high gives way to the standing height", () => {
    const reading = read(scanOf(HIGH_LENS_M, THIN_SHARE));
    expect(reading.lensHeightFrom).toBe("standing_height");
    expect(reading.lensHeightFromStandingM).toBeCloseTo(TRUE_LENS_M, CM);
    expect(reading.scanOverStandingRatio).toBeCloseTo(HIGH_LENS_M / TRUE_LENS_M, CM);
    expect(reading.distanceM).toBeCloseTo(trueFeetDepth, CM);
  });

  it("is stated looser when it does, never tighter", () => {
    const kept = read(scanOf(TRUE_LENS_M, THIN_SHARE));
    const replaced = read(scanOf(HIGH_LENS_M, THIN_SHARE));
    expect(kept.lensHeightFrom).toBe("scan");
    expect(replaced.uncertaintyFraction).toBeGreaterThan(kept.uncertaintyFraction);
  });

  it("a scan that saw plenty of floor is kept, whatever the standing height says", () => {
    const reading = read(scanOf(HIGH_LENS_M, WIDE_SHARE));
    expect(reading.lensHeightFrom).toBe("scan");
    expect(reading.distanceM).toBeCloseTo((trueFeetDepth * (HIGH_LENS_M - ANKLE_M)) / (TRUE_LENS_M - ANKLE_M), CM);
    // Still recorded, so the next export can be read against it.
    expect(reading.scanOverStandingRatio).toBeCloseTo(HIGH_LENS_M / TRUE_LENS_M, CM);
  });

  it("a thin scan that agrees with the standing height is kept", () => {
    expect(read(scanOf(TRUE_LENS_M * (1 + LENS_HEIGHT_DISAGREEMENT - JUST_INSIDE), THIN_FLOOR_SHARE - JUST_INSIDE)).lensHeightFrom).toBe("scan");
  });

  it("is not consulted on a lift that never stands tall, or with no height on file", () => {
    expect(read(scanOf(HIGH_LENS_M, THIN_SHARE), { standsTall: false }).lensHeightFrom).toBe("scan");
    expect(read(scanOf(HIGH_LENS_M, THIN_SHARE), { standsTall: false }).lensHeightFromStandingM).toBeNull();
    expect(read(scanOf(HIGH_LENS_M, THIN_SHARE), { heightIn: null }).lensHeightFrom).toBe("scan");
  });

  it("never refuses the reading (Rule #1)", () => {
    [scanOf(HIGH_LENS_M, THIN_SHARE), scanOf(LOW_LENS_M, THIN_SHARE), scanOf(HIGH_LENS_M, WIDE_SHARE)].forEach((scan) => {
      expect(read(scan).scale).toBeGreaterThan(0);
    });
  });
});

/** The same check replayed on the stored shoulders and ankles of real takes. The export's body
 *  trace holds one y per joint per stored frame, so x is taken at the middle of the picture. */
function standingOf(take: Take) {
  const lidar = take.trackingDiagnostics.calibration.lidarFloor;
  const scan = lidar.scan as { cameraHeightM: number; floorShare: number };
  const rec = take.trackingDiagnostics.recording;
  const gravity = gravityInImage(rec.cameraPitchDeg, rec.cameraRollDeg, false);
  const points = (take.bodyWitnessTrace?.points ?? [])
    .filter((p): p is { an: number; sh: number } => p.an != null && p.sh != null)
    .map((p) => ({ ankle: H + p.an, shoulder: H + p.sh }));
  const ankles = points.map((p) => p.ankle);
  const band = FLOOR_BAND * H;
  const dwell = (x: number) => ankles.filter((y) => Math.abs(y - x) <= band).length;
  const sorted = [...ankles].sort((a, b) => a - b);
  // A jump reads the lowest feet in the picture; a bar lift reads the feet where they dwell.
  const jump = take.exerciseName === "Box Jump";
  const anchor = jump ? sorted[Math.floor((sorted.length - 1) * LOWEST_FEET)] : ankles.reduce((best, v) => (dwell(v) > dwell(best) ? v : best), ankles[0]);
  const frames = points
    .filter((p) => (jump ? p.ankle >= anchor - band : Math.abs(p.ankle - anchor) <= band))
    .map((p) => ({
      ankle: [CENTRE[0], p.ankle] as [number, number],
      shoulder: [CENTRE[0], p.shoulder] as [number, number],
      focal: FOCAL,
      centre: CENTRE,
      gravity,
    }));
  const standing = lensHeightFromStanding(frames, take.heightIn, lidar.ankleHeightM) as number;
  return { scan, standing, ratio: scan.cameraHeightM / standing, ankleHeightM: lidar.ankleHeightM };
}
const wouldUse = (s: { scan: { floorShare: number }; ratio: number }) =>
  s.scan.floorShare < THIN_FLOOR_SHARE && Math.abs(s.ratio - 1) > LENS_HEIGHT_DISAGREEMENT;

describe("on the takes filmed beside the OVR", () => {
  const today = load("ovr-2026-12-07-export.json");
  const rdl = today.find((t) => t.exerciseName === "Romanian Deadlift") as Take;
  const squat = today.find((t) => t.exerciseName === "Back Squat") as Take;
  const earlier = [...load("ovr-2026-11-30-export.json"), ...load("ovr-2026-11-30-set-2-export.json"), ...load("ovr-2026-11-30-set-4-export.json")].filter(
    (t) => t.date === "2026-11-30" && t.trackingDiagnostics?.calibration?.lidarFloor?.scan && t.bodyWitnessTrace?.points,
  );

  it("the 12-07 RDL's scan saw 7% floor and read the lens 8% above the standing height: replaced", () => {
    const s = standingOf(rdl);
    expect(s.scan.floorShare).toBe(THIN_SHARE);
    expect(s.scan.cameraHeightM).toBe(RDL_SCAN_LENS_M);
    expect(s.standing).toBeGreaterThan(RDL_STANDING_LENS_AT_LEAST_M);
    expect(s.standing).toBeLessThan(RDL_STANDING_LENS_AT_MOST_M);
    expect(wouldUse(s)).toBe(true);
  });

  it("the 12-07 squat's scan saw 25% floor: kept", () => {
    expect(wouldUse(standingOf(squat))).toBe(false);
  });

  it("every well-floored scan of 2026-11-30 is kept, so no take from that day moves", () => {
    expect(earlier.length).toBeGreaterThanOrEqual(EARLIER_TAKES_AT_LEAST);
    earlier.forEach((take) => {
      const s = standingOf(take);
      expect(s.scan.floorShare).toBeGreaterThanOrEqual(THIN_FLOOR_SHARE);
      expect(wouldUse(s)).toBe(false);
    });
  });

  it("the RDL reads +25% as filmed and under +11% with the scan replaced, through the real blend", () => {
    const cal = rdl.trackingDiagnostics.calibration;
    const s = standingOf(rdl);
    const share = (s.standing - s.ankleHeightM) / (s.scan.cameraHeightM - s.ankleHeightM);
    const errorPct = (estimates: ScaleEstimate[]) => {
      const scale = reconcileScaleEstimates(estimates).scale as number;
      return ((rdl.reported.romCm * scale) / cal.scaleFactor / RDL_SENSOR_ROM_CM - 1) * PCT;
    };
    expect(errorPct(cal.scaleBlend.inputs)).toBeGreaterThan(RDL_AS_FILMED_OVER_PCT);
    const corrected = cal.scaleBlend.inputs.map((e) =>
      e.source === "lidar" ? { ...e, scale: e.scale * share, uncertaintyFraction: Math.hypot(e.uncertaintyFraction ?? 0, STANDING_UNCERTAINTY) } : e,
    );
    expect(errorPct(corrected)).toBeLessThan(RDL_CORRECTED_UNDER_PCT);
    expect(errorPct(corrected)).toBeGreaterThan(0);
  });
});
