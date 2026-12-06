// Foot readings for the movement screen: ankle rolling in or out, feet turning out, heels lifting.
//
// Scott, 2026-12-06: "Seeing an ankle roll is easy it's tibia angle to foot, it's a joint." Apple's
// body pose has an ankle and no foot, so these read MediaPipe's heel and toe points, which the app
// already ships (the browser trackers run it live and video-pose-analysis.ts runs it on a saved
// clip). It is a second witness beside Apple's skeleton, never a replacement. Nothing is refused
// (Rule #1): a take whose feet were not seen gets "not seen", never a refusal.
//
// Every angle is read in MediaPipe's WORLD landmarks (metres, y pointing down), so the camera's
// aspect ratio cannot bend it. Which checks count depends on the filming angle, because a single
// camera only sees some planes well:
//   - rolling in or out and turning out need the body seen from the front or back (or an angle);
//   - heels lifting needs the side (or an angle).
// A check outside its angle is "not visible from this angle", never "fine".
//
// Every threshold here is an uncalibrated guess, named so it can be tuned once coaches use it.
import { msg } from "@/i18n";
import { POSE_LANDMARKS, visible, type PoseFrame } from "./pose-tracking";
import type { Landmark } from "@mediapipe/tasks-vision";

export type FilmingView = "front_or_back" | "side" | "angle" | "unknown";

export type FootSide = "left" | "right";

export type FootSideReading = {
  side: FootSide;
  /** Frames this side's knee, ankle, heel and toe were all seen on. */
  framesSeen: number;
  /** Most the ankle rolled IN (eversion) past where it started, degrees. Null when not read. */
  rolledInDeg: number | null;
  /** Most the ankle rolled OUT (inversion) past where it started, degrees. Null when not read. */
  rolledOutDeg: number | null;
  /** How far the foot points out from straight ahead, degrees (typical over the take). */
  turnedOutDeg: number | null;
  /** How far the heel rose off the floor during the take, as a foot angle in degrees. */
  heelLiftDeg: number | null;
};

export type FootReading = {
  left: FootSideReading;
  right: FootSideReading;
  /** Frames with both feet read. */
  framesWithFeet: number;
};

// A rep is many frames; a fault has to show on about a tenth of them, the rule the overhead
// squat grader already uses, so one jumped landmark cannot raise it.
const TAIL_FRACTION = 0.1;
// The first part of the take is the athlete standing before the rep; their own standing
// angle is the zero, so a foot that simply sits a little rolled is not called rolling.
const STANDING_FRACTION = 0.2;
const MIN_FOOT_FRAMES = 6;
const HALF_TURN_DEG = 180;
const DEGREES_PER_RADIAN = HALF_TURN_DEG / Math.PI;
const MEDIAN = 0.5;
const HALF = 0.5;
const MIN_SEGMENT_M = 0.01;

/** Ankle rolling in or out past where it started that counts as a fault. Uncalibrated. */
export const ANKLE_ROLL_FAULT_DEG = 8;
/** Feet pointing out more than this counts as turned out. Uncalibrated. */
export const FEET_TURNED_OUT_FAULT_DEG = 30;
/** The foot tipping up this far at the heel counts as the heel lifting. Uncalibrated. */
export const HEEL_LIFT_FAULT_DEG = 10;

type Vec3 = { x: number; y: number; z: number };

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const unit = (a: Vec3): Vec3 | null => {
  const l = len(a);
  return l > MIN_SEGMENT_M ? scale(a, 1 / l) : null;
};

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

const median = (values: number[]) => percentile(values, MEDIAN);

const SIDE_POINTS = {
  left: {
    knee: POSE_LANDMARKS.LEFT_KNEE,
    ankle: POSE_LANDMARKS.LEFT_ANKLE,
    heel: POSE_LANDMARKS.LEFT_HEEL,
    toe: POSE_LANDMARKS.LEFT_FOOT_INDEX,
  },
  right: {
    knee: POSE_LANDMARKS.RIGHT_KNEE,
    ankle: POSE_LANDMARKS.RIGHT_ANKLE,
    heel: POSE_LANDMARKS.RIGHT_HEEL,
    toe: POSE_LANDMARKS.RIGHT_FOOT_INDEX,
  },
} as const;

/** The body's own axes on one frame: down, and outward for each side. Built from the hips so
 * the angles do not depend on where the camera was. */
function bodyAxes(world: Landmark[]): { down: Vec3; outward: Record<FootSide, Vec3> } | null {
  const lHip = world[POSE_LANDMARKS.LEFT_HIP];
  const rHip = world[POSE_LANDMARKS.RIGHT_HIP];
  if (!visible(lHip) || !visible(rHip)) return null;
  // MediaPipe world landmarks have y pointing down.
  const down: Vec3 = { x: 0, y: 1, z: 0 };
  const hipLine = sub(lHip, rHip);
  // Horizontal part of the hip line: the left-right axis.
  const level = unit(sub(hipLine, scale(down, dot(hipLine, down))));
  if (!level) return null;
  return { down, outward: { left: level, right: scale(level, -1) } };
}

type FrameFoot = { roll: number; turnOut: number; footPitch: number };

function readFoot(world: Landmark[], side: FootSide): FrameFoot | null {
  const axes = bodyAxes(world);
  if (!axes) return null;
  const p = SIDE_POINTS[side];
  const knee = world[p.knee];
  const ankle = world[p.ankle];
  const heel = world[p.heel];
  const toe = world[p.toe];
  if (!visible(knee) || !visible(ankle) || !visible(heel) || !visible(toe)) return null;
  const { down } = axes;
  const out = axes.outward[side];

  // Rolling in or out, in the plane across the body (down and outward): the shin's direction
  // against the line from the ankle to the heel. The heel swinging outward of the shin is the
  // ankle rolling in (eversion); inward is rolling out (inversion).
  const shin = sub(ankle, knee);
  const heelLine = sub(heel, ankle);
  const shinAcross = { o: dot(shin, out), d: dot(shin, down) };
  const heelAcross = { o: dot(heelLine, out), d: dot(heelLine, down) };
  if (Math.hypot(shinAcross.o, shinAcross.d) < MIN_SEGMENT_M) return null;
  if (Math.hypot(heelAcross.o, heelAcross.d) < MIN_SEGMENT_M) return null;
  const shinAngle = Math.atan2(shinAcross.o, shinAcross.d);
  const heelAngle = Math.atan2(heelAcross.o, heelAcross.d);
  const roll = (heelAngle - shinAngle) * DEGREES_PER_RADIAN;

  // Turned out, on the floor: the heel-to-toe line against straight ahead. Straight ahead is
  // whichever way the toes point along the floor, so only the outward part decides the sign.
  const foot = sub(toe, heel);
  const footOut = dot(foot, out);
  const footFlat = sub(sub(foot, scale(down, dot(foot, down))), scale(out, footOut));
  const turnOut = Math.atan2(footOut, len(footFlat)) * DEGREES_PER_RADIAN;

  // The foot's tip up at the heel: positive when the heel is higher than the toes.
  const footLen = len(foot);
  if (footLen < MIN_SEGMENT_M) return null;
  const footPitch = Math.asin(Math.max(-1, Math.min(1, dot(foot, down) / footLen))) * DEGREES_PER_RADIAN;

  return { roll, turnOut, footPitch };
}

function readSide(frames: PoseFrame[], side: FootSide): FootSideReading {
  const read = frames
    .map((f) => readFoot(f.worldLandmarks, side))
    .filter((r): r is FrameFoot => r !== null);
  if (read.length < MIN_FOOT_FRAMES) {
    return { side, framesSeen: read.length, rolledInDeg: null, rolledOutDeg: null, turnedOutDeg: null, heelLiftDeg: null };
  }
  const standing = read.slice(0, Math.max(1, Math.round(read.length * STANDING_FRACTION)));
  const rollZero = median(standing.map((r) => r.roll));
  const rollChange = read.map((r) => r.roll - rollZero);
  const pitchZero = median(standing.map((r) => r.footPitch));
  const pitchChange = read.map((r) => r.footPitch - pitchZero);
  return {
    side,
    framesSeen: read.length,
    rolledInDeg: Math.max(0, percentile(rollChange, 1 - TAIL_FRACTION)),
    rolledOutDeg: Math.max(0, -percentile(rollChange, TAIL_FRACTION)),
    turnedOutDeg: median(read.map((r) => r.turnOut)),
    heelLiftDeg: Math.max(0, percentile(pitchChange, 1 - TAIL_FRACTION)),
  };
}

/** Reads both feet off frames that carry MediaPipe's heel and toe points. Frames from Apple's
 * body pose have no foot points, so they read as feet not seen. */
export function readFeet(frames: PoseFrame[]): FootReading {
  const left = readSide(frames, "left");
  const right = readSide(frames, "right");
  const framesWithFeet = frames.filter(
    (f) => readFoot(f.worldLandmarks, "left") !== null && readFoot(f.worldLandmarks, "right") !== null,
  ).length;
  return { left, right, framesWithFeet };
}

// assessSubjectFacing's two thresholds, read on the same shoulder-spread-over-torso ratio.
const FACING_CAMERA_SHOULDER_RATIO = 0.7;
const SIDE_ON_SHOULDER_RATIO = 0.35;

function facingRatio(world: Landmark[]): number | null {
  const lS = world[POSE_LANDMARKS.LEFT_SHOULDER];
  const rS = world[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lH = world[POSE_LANDMARKS.LEFT_HIP];
  const rH = world[POSE_LANDMARKS.RIGHT_HIP];
  if (!visible(lS) || !visible(rS) || !visible(lH) || !visible(rH)) return null;
  const sx = (lS.x + rS.x) * HALF;
  const sy = (lS.y + rS.y) * HALF;
  const hx = (lH.x + rH.x) * HALF;
  const hy = (lH.y + rH.y) * HALF;
  const torso = Math.hypot(sx - hx, sy - hy);
  if (!(torso > 0)) return null;
  const ax = (sx - hx) / torso;
  const ay = (sy - hy) / torso;
  const spread = Math.abs((lS.x - rS.x) * -ay + (lS.y - rS.y) * ax);
  return spread / torso;
}

/** The angle the take was filmed from, read off the frames (the same shoulder-spread measure
 * assessSubjectFacing uses, taken as the median over the take). A front view and a back view
 * look the same to this measure, which is fine: every check that needs one also works from the
 * other. This states the angle as a fact; it never tells anyone where to stand. */
export function filmingViewOf(frames: PoseFrame[]): FilmingView {
  const ratios = frames.map((f) => facingRatio(f.worldLandmarks)).filter((r): r is number => r !== null);
  if (ratios.length === 0) return "unknown";
  const r = median(ratios);
  if (r >= FACING_CAMERA_SHOULDER_RATIO) return "front_or_back";
  if (r <= SIDE_ON_SHOULDER_RATIO) return "side";
  return "angle";
}

export const FILMING_VIEW_LABEL: Record<FilmingView, string> = {
  front_or_back: msg("Filmed from the front or back"),
  side: msg("Filmed from the side"),
  angle: msg("Filmed from an angle"),
  unknown: msg("Filming angle not read"),
};
