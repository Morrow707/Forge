// Camera-assisted scoring for the Overhead Squat screen -- reuses the exact
// knee-angle/valgus/torso-lean math and thresholds detectFormFaults already
// applies to real tracked lifts (see pose-tracking.ts), just without the
// barbell-specific checks (bar path drift, bar tilt) a bodyweight overhead
// squat has no bar to produce. Always a SUGGESTION a coach reviews before
// it's saved as a manual score -- see OverheadSquatCaptureDialog -- never
// auto-committed, same safety net every other camera/AI-assisted feature in
// this app already relies on.
import { msg } from "@/i18n";
import { POSE_LANDMARKS, MIN_VISIBILITY, frameKneeAngles, type PoseFrame } from "./pose-tracking";
import {
  readFeet,
  filmingViewOf,
  ANKLE_ROLL_FAULT_DEG,
  FEET_TURNED_OUT_FAULT_DEG,
  HEEL_LIFT_FAULT_DEG,
  type FilmingView,
  type FootSideReading,
} from "./movement-screen-feet";

// Generic over NormalizedLandmark (2D, MediaPipe) and Landmark (3D world,
// both MediaPipe and the ARKit bridge) -- both shapes carry their own
// .visibility field.
function visible<T extends { visibility: number }>(lm: T | undefined): lm is T {
  return !!lm && lm.visibility >= MIN_VISIBILITY;
}

export type OverheadSquatFault = { code: string; label: string };

/** What one check made of the take. "not_visible" means the filming angle cannot show it (a
 * side view cannot see knees caving in); "not_read" means the angle could, but the frames did
 * not carry the points it needs (Apple's body pose has no foot points). Neither is "fine". */
export type ScreenCheckStatus = "fine" | "faulty" | "not_visible" | "not_read";
export type ScreenCheck = { code: string; label: string; status: ScreenCheckStatus };

export type OverheadSquatAssessment = {
  faults: OverheadSquatFault[];
  suggestedGrade: 1 | 2 | 3;
  view: FilmingView;
  checks: ScreenCheck[];
};

// Needs a real rep's worth of frames to say anything -- same floor
// detectFormFaults uses, below which a knee-angle/torso-angle read is just
// noise from a half-second of standing still.
const MIN_FRAMES = 6;
const SHALLOW_KNEE_ANGLE_DEG = 100;
const VALGUS_KNEE_TO_ANKLE_RATIO = 0.75;
const FORWARD_LEAN_DEG = 45;
const MIN_ANKLE_WIDTH_M = 0.02;
const LOW_TAIL = 0.1;
const HIGH_TAIL = 0.9;
const GRADE_CLEAN = 3;
const GRADE_ONE_FAULT = 2;
const GRADE_SEVERAL_FAULTS = 1;
const HALF = 0.5;
const RADIANS_TO_DEGREES = 180 / Math.PI;

const CHECK_LABELS = {
  shallow_depth: msg("Depth"),
  knee_valgus: msg("Knees over the feet"),
  forward_lean: msg("Torso upright"),
  ankle_rolled_in: msg("Ankles rolling in"),
  ankle_rolled_out: msg("Ankles rolling out"),
  feet_turned_out: msg("Feet pointing forward"),
  heels_lifted: msg("Heels on the floor"),
} as const;
type CheckCode = keyof typeof CHECK_LABELS;

// Which filming angles can show each check. An angle between front and side shows a little of
// both, so every check is read there. A front or back view shows depth and lean only when the
// frames carry real depth (Apple's 3D pose, MediaPipe's world points); flat 2D points cannot.
function checkIsVisible(code: CheckCode, view: FilmingView, framesHaveDepth: boolean): boolean {
  if (view === "angle" || view === "unknown") return true;
  switch (code) {
    case "knee_valgus":
    case "ankle_rolled_in":
    case "ankle_rolled_out":
    case "feet_turned_out":
      return view === "front_or_back";
    case "heels_lifted":
      return view === "side";
    case "shallow_depth":
    case "forward_lean":
      return view === "side" || framesHaveDepth;
  }
}

function hasRealDepth(frames: PoseFrame[]): boolean {
  return frames.some((f) => {
    const k = f.worldLandmarks[POSE_LANDMARKS.LEFT_KNEE];
    return !!k && k.z !== 0;
  });
}

/** Scores the take. `footFrames` are frames carrying heel and toe points (MediaPipe's); on the
 * web they are the same frames, on the phone they come from a second pass over the saved clip.
 * Returns null only when no frame had a body at all, so there is nothing to suggest; the coach
 * enters the grade. */
export function assessOverheadSquat(frames: PoseFrame[], footFrames: PoseFrame[] = frames): OverheadSquatAssessment | null {
  if (frames.length < MIN_FRAMES) return null;

  const kneeAngles: number[] = [];
  const valgusRatios: number[] = [];
  const torsoAngles: number[] = [];

  for (const frame of frames) {
    const worldLm = frame.worldLandmarks;
    kneeAngles.push(...frameKneeAngles(worldLm));

    const lKnee = worldLm[POSE_LANDMARKS.LEFT_KNEE];
    const rKnee = worldLm[POSE_LANDMARKS.RIGHT_KNEE];
    const lAnkle = worldLm[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnkle = worldLm[POSE_LANDMARKS.RIGHT_ANKLE];
    // Real-world 3D distance, not image-space x -- same fix already applied
    // to detectFormFaults' own valgus check in pose-tracking.ts.
    if (visible(lKnee) && visible(rKnee) && visible(lAnkle) && visible(rAnkle)) {
      const kneeWidth = Math.hypot(lKnee.x - rKnee.x, lKnee.y - rKnee.y, lKnee.z - rKnee.z);
      const ankleWidth = Math.hypot(lAnkle.x - rAnkle.x, lAnkle.y - rAnkle.y, lAnkle.z - rAnkle.z);
      if (ankleWidth > MIN_ANKLE_WIDTH_M) valgusRatios.push(kneeWidth / ankleWidth);
    }

    const lShoulder = worldLm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder = worldLm[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lHip = worldLm[POSE_LANDMARKS.LEFT_HIP];
    const rHip = worldLm[POSE_LANDMARKS.RIGHT_HIP];
    // Same acos(|dy|/magnitude) world-space torso-lean formula as detectFormFaults.
    if (visible(lShoulder) && visible(rShoulder) && visible(lHip) && visible(rHip)) {
      const dx = (lShoulder.x + rShoulder.x) * HALF - (lHip.x + rHip.x) * HALF;
      const dy = (lShoulder.y + rShoulder.y) * HALF - (lHip.y + rHip.y) * HALF;
      const dz = (lShoulder.z + rShoulder.z) * HALF - (lHip.z + rHip.z) * HALF;
      const magnitude = Math.hypot(dx, dy, dz);
      if (magnitude > 0) {
        torsoAngles.push(Math.acos(Math.min(1, Math.abs(dy) / magnitude)) * RADIANS_TO_DEGREES);
      }
    }
  }

  // Judged on a percentile, not on the single most extreme frame: one jumped landmark must not
  // cost a grade. Same reasoning, and the same p90 shape, bar-tracking.ts applies to drift.
  const percentile = (values: number[], p: number) => {
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
    return sorted[idx];
  };

  const view = filmingViewOf(frames);
  const framesHaveDepth = hasRealDepth(frames);
  const feet = readFeet(footFrames);
  const footSides = [feet.left, feet.right];
  const maxOf = (pick: (s: FootSideReading) => number | null): number | null => {
    const vals = footSides.map(pick).filter((v): v is number => v !== null);
    return vals.length ? Math.max(...vals) : null;
  };

  // Each check: its reading (null when the frames did not carry it) and its fault label.
  const minKneeAngle = kneeAngles.length ? percentile(kneeAngles, LOW_TAIL) : null;
  const valgus = valgusRatios.length ? percentile(valgusRatios, LOW_TAIL) : null;
  const lean = torsoAngles.length ? percentile(torsoAngles, HIGH_TAIL) : null;
  const rolledIn = maxOf((s) => s.rolledInDeg);
  const rolledOut = maxOf((s) => s.rolledOutDeg);
  const turnedOut = maxOf((s) => s.turnedOutDeg);
  const heelLift = maxOf((s) => s.heelLiftDeg);

  const readings: Record<CheckCode, { value: number | null; faulty: (v: number) => boolean; faultLabel: (v: number) => string }> = {
    shallow_depth: {
      value: minKneeAngle,
      faulty: (v) => v > SHALLOW_KNEE_ANGLE_DEG,
      faultLabel: (v) => `Depth: knees only reached ~${Math.round(v)}°, aim to break parallel`,
    },
    knee_valgus: {
      value: valgus,
      faulty: (v) => v < VALGUS_KNEE_TO_ANKLE_RATIO,
      faultLabel: () => msg("Knees caved inward past the ankles"),
    },
    forward_lean: {
      value: lean,
      faulty: (v) => v > FORWARD_LEAN_DEG,
      faultLabel: (v) => `Excessive forward lean (~${Math.round(v)}° from vertical)`,
    },
    ankle_rolled_in: {
      value: rolledIn,
      faulty: (v) => v > ANKLE_ROLL_FAULT_DEG,
      faultLabel: (v) => `Ankle rolled in (~${Math.round(v)}° from standing)`,
    },
    ankle_rolled_out: {
      value: rolledOut,
      faulty: (v) => v > ANKLE_ROLL_FAULT_DEG,
      faultLabel: (v) => `Ankle rolled out (~${Math.round(v)}° from standing)`,
    },
    feet_turned_out: {
      value: turnedOut,
      faulty: (v) => v > FEET_TURNED_OUT_FAULT_DEG,
      faultLabel: (v) => `Feet turned out (~${Math.round(v)}°)`,
    },
    heels_lifted: {
      value: heelLift,
      faulty: (v) => v > HEEL_LIFT_FAULT_DEG,
      faultLabel: () => msg("Heels came off the floor"),
    },
  };

  const checks: ScreenCheck[] = [];
  const faults: OverheadSquatFault[] = [];
  for (const code of Object.keys(CHECK_LABELS) as CheckCode[]) {
    const r = readings[code];
    let status: ScreenCheckStatus;
    if (!checkIsVisible(code, view, framesHaveDepth)) status = "not_visible";
    else if (r.value === null) status = "not_read";
    else if (r.faulty(r.value)) {
      status = "faulty";
      faults.push({ code, label: r.faultLabel(r.value) });
    } else status = "fine";
    checks.push({ code, label: CHECK_LABELS[code], status });
  }

  // 0 faults = clean (3), 1 = one compensation (2), 2+ = several (1).
  // Grade 0 (pain) can never come from a camera read -- that's always a manual override.
  const suggestedGrade: 1 | 2 | 3 =
    faults.length === 0 ? GRADE_CLEAN : faults.length === 1 ? GRADE_ONE_FAULT : GRADE_SEVERAL_FAULTS;
  return { faults, suggestedGrade, view, checks };
}

export const SCREEN_CHECK_STATUS_LABEL: Record<ScreenCheckStatus, string> = {
  fine: msg("Seen, fine"),
  faulty: msg("Seen, flagged"),
  not_visible: msg("Not visible from this angle"),
  not_read: msg("Not seen on this take"),
};

// ---------- Camera-assisted goniometer capture ----------
// Reuses joint-angles.ts's already-shipped MEASURABLE_JOINTS/measureJoint
// (the video-analysis tool's tap-a-joint angle math) rather than inventing a
// second angle calculation. Only movements where a single 2D/3D camera
// angle genuinely corresponds to the clinical measurement are mapped here --
// rotation (internal/external, pronation/supination) and deviation
// (radial/ulnar, inversion/eversion) need a reference plane a single camera
// view can't reliably resolve, so those stay manual-only.
//
// Each conversion turns MEASURABLE_JOINTS' raw "inside angle at the joint"
// (0° = fully folded, 180° = a straight line through the joint) into the
// clinical convention GONIOMETER_JOINTS' normalDegrees are written against
// (0° = anatomical neutral, increasing with the movement). Knee/hip/elbow
// flexion all use the same joint-straight = 180 = 0°-flexion relationship
// (see pose-tracking.ts's frameKneeAngles, which this already matches for
// knee); shoulder is the one joint where the raw inside angle already
// tracks clinical flexion/abduction directly, since the hip-shoulder-elbow
// triangle's "straight" position isn't anywhere near arm-at-side. Ankle
// pivots around 90° (foot roughly perpendicular to shin at neutral) instead
// of a straight line at all.
//
// This is an ESTIMATE, not a clinical-grade reading -- same "2D-camera
// model, less precise than a real instrument" honesty this app already
// gives bar-path/sprint tracking. It always lands in the goniometer form's
// own angle field for the coach to confirm or correct, never saves directly.
export type MeasurableJointKey =
  | "LEFT_SHOULDER"
  | "RIGHT_SHOULDER"
  | "LEFT_ELBOW"
  | "RIGHT_ELBOW"
  | "LEFT_HIP"
  | "RIGHT_HIP"
  | "LEFT_KNEE"
  | "RIGHT_KNEE"
  | "LEFT_ANKLE"
  | "RIGHT_ANKLE";

type CameraGoniometerJoint = {
  measurableJointKey: MeasurableJointKey;
  movements: Record<string, (insideAngleDeg: number) => number>;
};

const flexionFromStraight = (a: number) => Math.max(0, Math.round(180 - a));
const shoulderRaiseFromInside = (a: number) => Math.max(0, Math.round(a));
const dorsiflexionFromRightAngle = (a: number) => Math.max(0, Math.round(90 - a));
const plantarflexionFromRightAngle = (a: number) => Math.max(0, Math.round(a - 90));

export const GONIOMETER_CAMERA_JOINTS: Record<string, CameraGoniometerJoint> = {
  shoulder_left: { measurableJointKey: "LEFT_SHOULDER", movements: { flexion: shoulderRaiseFromInside, abduction: shoulderRaiseFromInside } },
  shoulder_right: { measurableJointKey: "RIGHT_SHOULDER", movements: { flexion: shoulderRaiseFromInside, abduction: shoulderRaiseFromInside } },
  elbow_left: { measurableJointKey: "LEFT_ELBOW", movements: { flexion: flexionFromStraight } },
  elbow_right: { measurableJointKey: "RIGHT_ELBOW", movements: { flexion: flexionFromStraight } },
  hip_left: { measurableJointKey: "LEFT_HIP", movements: { flexion: flexionFromStraight } },
  hip_right: { measurableJointKey: "RIGHT_HIP", movements: { flexion: flexionFromStraight } },
  knee_left: { measurableJointKey: "LEFT_KNEE", movements: { flexion: flexionFromStraight } },
  knee_right: { measurableJointKey: "RIGHT_KNEE", movements: { flexion: flexionFromStraight } },
  ankle_left: { measurableJointKey: "LEFT_ANKLE", movements: { dorsiflexion: dorsiflexionFromRightAngle, plantarflexion: plantarflexionFromRightAngle } },
  ankle_right: { measurableJointKey: "RIGHT_ANKLE", movements: { dorsiflexion: dorsiflexionFromRightAngle, plantarflexion: plantarflexionFromRightAngle } },
};

export function cameraGoniometerJointFor(jointKey: string): MeasurableJointKey | null {
  return GONIOMETER_CAMERA_JOINTS[jointKey]?.measurableJointKey ?? null;
}

export function cameraSupportsGoniometerMovement(jointKey: string, movementKey: string): boolean {
  return !!GONIOMETER_CAMERA_JOINTS[jointKey]?.movements[movementKey];
}

export function convertCameraAngle(jointKey: string, movementKey: string, insideAngleDeg: number): number | null {
  const fn = GONIOMETER_CAMERA_JOINTS[jointKey]?.movements[movementKey];
  return fn ? fn(insideAngleDeg) : null;
}
