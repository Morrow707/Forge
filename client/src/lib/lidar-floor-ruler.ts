/**
 * THE FOURTH CAMERA SYSTEM: LiDAR, READ AS THE FLOOR.
 *
 * Scott, 2026-11-24: "lets add the 4th camera system, let ai overwatch make sure its not 'taking
 * control' and not blocking anything, rule one ... just confidence boost." And the constraint that
 * shaped it: the camera opens on 0.5x, and LiDAR pairs with the 1x camera only.
 *
 * So LiDAR does not measure the athlete during the set. It measures ONE number before it: how high
 * the phone sits above the floor (AvLidarFloorScan in AvBodyTrackingPlugin.swift, a second or so
 * of depth frames taken the moment Record is pressed, with the phone already on its tripod). The
 * floor does not move, the tripod does not move, and gravity (CoreMotion, already recorded as
 * cameraPitchDeg / cameraRollDeg) says which way is down. From those three, any pixel where the
 * athlete's feet touch the floor maps to an exact distance from the lens -- on the 0.5x camera, the
 * 1x, any lens whose field of view is known -- and a distance is a ruler: metres per pixel at the
 * athlete's own depth, the same pinhole formula the depth ruler uses (depthRulerScale), with a
 * measured distance in place of Vision's estimated one.
 *
 * It needs no body proportion, no plate, nothing typed and nothing placed in the scene. A 5'1" and a
 * 6'6" athlete read on the same footing. It is a PEER in reconcileScaleEstimates like every other
 * ruler (Rule #3): it never leads, and a take with no scan, no floor in view or no feet in frame
 * simply has no LiDAR vote and reads exactly as before (Rule #1).
 */
import { visionJointsToNormalizedLandmarks } from "./vision-body-landmarks";
import { POSE_LANDMARKS } from "./pose-tracking";
import type { AvLidarScene, PoseFrame as NativePoseFrame } from "./native-av-preview";
import {
  LIDAR_SCENE_RULER_UNCERTAINTY,
  lidarFloorDepthAtFeet,
  lidarSceneDistance,
  type LidarFeetSpotReading,
  type LidarSceneReading,
} from "./lidar-scene-ruler";

/** What the native floor scan reports. */
export type LidarFloorScan = {
  /** How far the camera sits above the floor, along gravity, in metres. */
  cameraHeightM: number;
  /** The share of the depth points that fell on the floor plane: low means little floor in view. */
  floorShare: number;
  /** The spread of the floor points' heights (interquartile range, metres): a flat floor is ~0.01. */
  spreadM: number;
  /** Depth frames that produced a reading. */
  frames: number;
};

/** How wrong the LiDAR floor ruler can be when it is working. NOT YET MEASURED against the OVR:
 *  LiDAR depth is ~1% at 2-3 m and the floor height ~1 cm on ~1 m, but the bar can sit a few
 *  centimetres nearer or farther than the midpoint of the two ankles, which at 2.5 m is a few
 *  percent. Stated beside the plate's 0.083 until sensor-paired takes say otherwise. */
export const LIDAR_FLOOR_RULER_UNCERTAINTY = 0.06;

/** The lateral malleolus sits about 3.9% of stature above the floor (standard anthropometric
 *  tables); with no height on file a typical adult's 7 cm is used. The ankle landmark is the
 *  joint, not the sole, so the ray is intersected with a plane that high above the floor. */
const ANKLE_HEIGHT_FRACTION_OF_STATURE = 0.039;
const DEFAULT_ANKLE_HEIGHT_M = 0.07;
const METRES_PER_INCH = 0.0254;
/** Below this, the ray to the ankle runs almost parallel to the floor and a pixel of error is a
 *  metre of distance: such frames are skipped rather than trusted. */
const MIN_RAY_DOWNWARD_COMPONENT = 0.05;
/** The floor scan has to see some floor and see it flat before its height is used. */
export const MIN_FLOOR_SHARE = 0.05;
export const MAX_FLOOR_SPREAD_M = 0.05;
// A PHONE PROPPED ON THE FLOOR IS A REAL SET-UP (Scott, 2026-11-30: no tripod, the phone on the
// floor against a bag). Its lens sits 3-15cm up, which the old 0.1m floor threw out on both sides
// of the bridge. From there the ray to the feet runs along the floor and is skipped by its own
// test, and the head, far above the lens, gives the distance. Mirrored in AvLidarFloorScan.
const MIN_CAMERA_HEIGHT_M = 0.02;
const MAX_CAMERA_HEIGHT_M = 3;
/** A distance outside LiDAR's useful range is a geometry fault, not a reading. */
const MIN_DISTANCE_M = 0.3;
const MAX_DISTANCE_M = 15;
const MIN_ANKLE_VISIBILITY = 0.5;
const MIN_FRAMES = 5;
const FLOOR_BAND_OF_FRAME = 0.02;
const HALF = 0.5;
const DEGREES_IN_HALF_TURN = 180;
const DEG_TO_RAD = Math.PI / DEGREES_IN_HALF_TURN;
const TWO = 2;

export type LidarFloorReading = {
  /** Metres per pixel at the athlete's distance. */
  scale: number;
  /** The median distance from the lens to the athlete (camera-space depth), metres. */
  distanceM: number;
  framesUsed: number;
  ankleHeightM: number;
  /** How steeply the ray to the feet points at the floor (1 straight down, near 0 grazing). */
  rayDownwardComponent: number;
  /** How much farther from the lens the measured point is than the feet (1 = same distance).
   *  Null when the ruler is read at the feet or the 3D pose could not say: see depthRatioToFeet. */
  depthRatioToFeet: number | null;
  /** Where the scale was read: at the anchor (feet or head), or carried out to the hands. */
  measuredAt: "feet" | "wrists" | "head" | "scene";
  /** How the feet's distance was carried to the hands, and what the 3D pose's ratio read beside it. */
  handsDistanceFrom?: "over_the_feet" | "pose_depth" | null;
  poseDepthRatioToFeet?: number | null;
  /** WHICH WRIST THE HANDS' DISTANCE WAS READ AT: the working one on a one-arm lift, both on a
   *  two-hand lift. Since 2026-12-01; absent on older takes, which read both. */
  handsMeasuredAt?: "left" | "right" | "both";
  /** What gave the distance: a point of known height above the floor (feet, head), or LiDAR's
   *  own depth of the scene at the athlete's torso (lidar-scene-ruler.ts). */
  anchoredOn: "feet" | "head" | "scene";
  /** What this take's own geometry says the ruler can be trusted to: see geometryUncertainty. */
  uncertaintyFraction: number;
  /** WHICH LENS HEIGHT GAVE THE DISTANCE: the floor scan's, or the one the athlete's own standing
   *  height gives when a thin scan disagrees with it. See lensHeightFromStanding. */
  lensHeightFrom?: "scan" | "standing_height" | "feet_depth";
  /** The lens height the athlete's standing height gives, on every take that can say (recorded
   *  whether or not it was used), and the scan's height over it. */
  lensHeightFromStandingM?: number | null;
  scanOverStandingRatio?: number | null;
};

/** HOW WRONG THIS TAKE'S OWN GEOMETRY LETS THE RULER BE (2026-11-29).
 *
 *  The distance is lens height over the ray's downward component, so an error in the ray's angle
 *  becomes an error in distance of (angle error / downward component). A high tripod close in
 *  looks steeply down at the feet and barely notices a pixel; a low tripod far away looks along
 *  the floor and a pixel moves the answer a long way. The angle error used is the ankle jitter
 *  this file already states (about 1% of the frame), turned into an angle by the lens.
 *
 *  FLOORED at LIDAR_FLOOR_RULER_UNCERTAINTY, so it can only ever LOOSEN the ruler -- the shoulder
 *  ruler's rule of 2026-10-09. Derived from geometry, not fitted on any take. */
const ANKLE_JITTER_OF_FRAME = 0.01;
export function geometryUncertainty(fovDeg: number, rayDownwardComponent: number): number {
  const angleError = ANKLE_JITTER_OF_FRAME * TWO * Math.tan(fovDeg * DEG_TO_RAD * HALF);
  return Math.max(LIDAR_FLOOR_RULER_UNCERTAINTY, angleError / rayDownwardComponent);
}

export type LidarFloorRefusal =
  | "no_scan"
  | "scan_saw_no_floor"
  | "camera_height_out_of_range"
  | "no_gravity"
  | "no_field_of_view"
  | "no_feet_on_the_floor"
  | "scene_read_before_the_athlete_stood_there";

/** Gravity as a unit vector in the UPRIGHT image frame (x right, y down, z out of the lens),
 *  rebuilt from the recorded pitch and roll (stopGravitySampling: pitch = -asin(g.z),
 *  roll = atan2(g.x, -g.y), device axes). Portrait frames map device x to image x and device y to
 *  image -y; landscape (home button right) maps image x to -device y and image y to device x. */
export function gravityInImage(pitchDeg: number, rollDeg: number, landscape: boolean): [number, number, number] {
  const pitch = pitchDeg * DEG_TO_RAD;
  const roll = rollDeg * DEG_TO_RAD;
  const gz = -Math.sin(pitch);
  const r = Math.cos(pitch);
  const gx = r * Math.sin(roll);
  const gy = -r * Math.cos(roll);
  // The lens looks out of the BACK of the phone, along device -z.
  return landscape ? [-gy, gx, -gz] : [gx, -gy, -gz];
}

/** Camera-space depth (metres along the lens axis) of the floor-level point under one image
 *  pixel, or null when the ray never comes down to that plane. */
export function depthOfFloorPixel(
  px: number,
  py: number,
  frameWidth: number,
  frameHeight: number,
  fovDeg: number,
  gravity: [number, number, number],
  heightAboveThatPlaneM: number,
): number | null {
  const longAxis = Math.max(frameWidth, frameHeight);
  const focal = (longAxis * HALF) / Math.tan(fovDeg * DEG_TO_RAD * HALF);
  const ray: [number, number, number] = [(px - frameWidth * HALF) / focal, (py - frameHeight * HALF) / focal, 1];
  const down = ray[0] * gravity[0] + ray[1] * gravity[1] + ray[2] * gravity[2];
  // A plane ABOVE the lens (a negative height: the athlete's head over a low tripod) is reached
  // by a ray that points up. For a plane below the lens this is the test it always was.
  const toward = heightAboveThatPlaneM >= 0 ? down : -down;
  if (!(toward > MIN_RAY_DOWNWARD_COMPONENT)) return null;
  // ray has z = 1, so the multiple that reaches the plane IS the camera-space depth.
  return Math.abs(heightAboveThatPlaneM) / toward;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / TWO);
  return s.length % TWO ? s[mid] : (s[mid - 1] + s[mid]) * HALF;
}

/** WHERE THE MOVEMENT IS, COMPARED WITH THE FEET (2026-11-29).
 *
 *  The floor ruler gives the distance to the athlete's FEET. A bar is where the hands are, and on
 *  a take filmed at an angle those are not the same distance from the lens: a bench filmed from
 *  the foot of the bench has the bar a metre behind the feet, and a scale read at the feet is then
 *  wrong by that share (30% at 3m). The 3D pose is already running and carries every joint's depth
 *  in the camera's frame. Its ABSOLUTE depth is unreliable (it is one overall guess at how far the
 *  body is), but that error multiplies every joint alike, so the RATIO of the hands' depth to the
 *  ankles' depth does not carry it. Feet distance from LiDAR times that ratio is the hands'
 *  distance.
 *
 *  The median over the take's 3D frames, with its own spread returned as a sigma (1.4826 x the
 *  relative MAD: a MAD is not a sigma) so the ruler can state it. A ratio outside
 *  MIN/MAX_DEPTH_RATIO is a broken 3D frame set, not a body, and gives null: the ruler is then
 *  read at the feet exactly as before. */
const MIN_RATIO_FRAMES = 3;
const MIN_DEPTH_RATIO = 0.5;
const MAX_DEPTH_RATIO = 2;
const MAD_TO_SIGMA = 1.4826;
const ANKLES = ["leftAnkle", "rightAnkle"] as const;
const HEAD = ["centerHead", "topHead"] as const;
const TORSO_3D = ["root", "spine", "centerShoulder"] as const;
const WRISTS = ["leftWrist", "rightWrist"] as const;

function meanDepth(joints: NonNullable<NativePoseFrame["body3DJoints"]>, names: readonly string[]): number | null {
  const depths = joints
    .filter((j) => names.includes(j.name) && typeof j.cz === "number" && Number.isFinite(j.cz) && Math.abs(j.cz) > 0)
    .map((j) => Math.abs(j.cz as number));
  return depths.length > 0 ? depths.reduce((sum, v) => sum + v, 0) / depths.length : null;
}

/** The 3D joint names of the hands the ruler is carried to: the working wrist alone on a one-arm
 *  lift, both wrists otherwise. */
export function wristsToMeasure(workingHand: "left" | "right" | null | undefined): readonly string[] {
  if (workingHand === "left") return ["leftWrist"];
  if (workingHand === "right") return ["rightWrist"];
  return WRISTS;
}

/** The 2D landmark indices of the same hands, for the geometric carry. */
function wristLandmarkIndices(workingHand: "left" | "right" | null | undefined): number[] {
  if (workingHand === "left") return [POSE_LANDMARKS.LEFT_WRIST];
  if (workingHand === "right") return [POSE_LANDMARKS.RIGHT_WRIST];
  return [POSE_LANDMARKS.LEFT_WRIST, POSE_LANDMARKS.RIGHT_WRIST];
}

export function depthRatioToFeet(
  frames: NativePoseFrame[],
  anchor: readonly string[] = ANKLES,
  hands: readonly string[] = WRISTS,
): { ratio: number; sigmaFraction: number; framesUsed: number } | null {
  const ratios = frames
    .map((f) => {
      const joints = f.body3DJoints;
      if (!joints || joints.length === 0) return null;
      const feet = meanDepth(joints, anchor);
      const handDepth = meanDepth(joints, hands);
      return feet != null && handDepth != null ? handDepth / feet : null;
    })
    .filter((r): r is number => r != null);
  if (ratios.length < MIN_RATIO_FRAMES) return null;
  const ratio = median(ratios);
  if (!(ratio >= MIN_DEPTH_RATIO && ratio <= MAX_DEPTH_RATIO)) return null;
  const mad = median(ratios.map((r) => Math.abs(r - ratio)));
  return { ratio, sigmaFraction: (MAD_TO_SIGMA * mad) / ratio, framesUsed: ratios.length };
}

/** The nose's height as a share of stature (standing), and how far off that can be for one person. */
const NOSE_HEIGHT_FRACTION_OF_STATURE = 0.93;
const NOSE_HEIGHT_ERROR_M = 0.03;
/** How far the nose can sit from its standing height, by how the athlete holds themselves on the
 *  take. Stated, not measured: it only widens what the head anchor claims to know. */
export const HEAD_HEIGHT_ERROR_M = {
  /** Stands tall at some point: a squat's lockout, the top of a swing, a throw's set-up. */
  upright: NOSE_HEIGHT_ERROR_M,
  /** Never fully tall: a golf or batting stance, a runner. */
  athleticStance: 0.12,
  /** Leaning hard for the whole take: a sled push. */
  leaning: 0.3,
} as const;
const MIN_NOSE_VISIBILITY = 0.5;
/** Standing tall is the HIGHEST the head got: its 10th percentile from the top of the frame. */
const HIGHEST_HEAD_QUANTILE = 0.1;
const STANDING_BAND_OF_FRAME = 0.02;

/** The distance to the athlete from the nose at its standing height, for a take with no feet. */
function headAnchor(
  frames: NativePoseFrame[],
  heightIn: number,
  cameraHeightM: number,
  pitchDeg: number,
  rollDeg: number,
  fovDeg: number,
): { distanceM: number; planeFromCameraM: number; metresPerPixelPerMetre: number; framesUsed: number } | null {
  const planeFromCameraM = cameraHeightM - heightIn * METRES_PER_INCH * NOSE_HEIGHT_FRACTION_OF_STATURE;
  const seen = frames
    .filter((f) => f.tracked && f.frameWidth > 0 && f.frameHeight > 0)
    .map((f) => {
      const nose = visionJointsToNormalizedLandmarks(f)[POSE_LANDMARKS.NOSE];
      if (nose == null || (nose.visibility ?? 0) < MIN_NOSE_VISIBILITY) return null;
      return { f, x: nose.x, y: nose.y };
    })
    .filter((r): r is { f: NativePoseFrame; x: number; y: number } => r != null);
  if (seen.length < MIN_FRAMES) return null;
  const ys = seen.map((r) => r.y).sort((a, b) => a - b);
  const standingY = ys[Math.floor((ys.length - 1) * HIGHEST_HEAD_QUANTILE)];
  const depths = seen
    .filter((r) => r.y <= standingY + STANDING_BAND_OF_FRAME)
    .map(({ f, x, y }) =>
      depthOfFloorPixel(x * f.frameWidth, y * f.frameHeight, f.frameWidth, f.frameHeight, fovDeg, gravityInImage(pitchDeg, rollDeg, f.frameWidth > f.frameHeight), planeFromCameraM),
    )
    .filter((z): z is number => z != null && z >= MIN_DISTANCE_M && z <= MAX_DISTANCE_M);
  if (depths.length < MIN_FRAMES) return null;
  const first = seen[0].f;
  return {
    distanceM: median(depths),
    planeFromCameraM,
    metresPerPixelPerMetre: (TWO * Math.tan(fovDeg * DEG_TO_RAD * HALF)) / Math.max(first.frameWidth, first.frameHeight),
    framesUsed: depths.length,
  };
}

/** THE LENS HEIGHT THE ATHLETE'S OWN STANDING HEIGHT GIVES (2026-12-07).
 *
 *  Round thirty-four, a Romanian Deadlift on build 920 beside the OVR read +25%. The floor scan had
 *  put the lens at 1.786m with 7% of its points on the floor; the same tripod read 1.64-1.68m on
 *  six takes a week earlier (16-70% floor), and the athlete's own standing height in the picture
 *  put it near 1.63m. A lens read too high is an athlete read too far away, by the same share.
 *
 *  The ankle sits a known height above the floor and so does the shoulder of an athlete standing
 *  tall (acromial height, 0.818 of stature in the standard anthropometric tables). Standing, the
 *  two are over each other, so the two rays meet one upright line: that fixes the distance and the
 *  lens height together, with no scan. It needs the athlete's height on file and a moment standing
 *  tall with the feet on the floor, read on the frames whose shoulder-to-ankle span is longest.
 *
 *  It is a CHECK on the scan, not a second scan: see floorAnchoredScale for when it is used. */
const SHOULDER_HEIGHT_FRACTION_OF_STATURE = 0.818;
const STANDING_TALL_QUANTILE = 0.9;
const MIN_SHOULDER_VISIBILITY = 0.5;
const MIN_RAY_SEPARATION = 0.05;
/** A scan that put less than this share of its points on the floor is a thin read of the floor. */
export const THIN_FLOOR_SHARE = 0.15;
/** How far a thin scan's lens height may sit from the standing height's before the standing
 *  height's is used. The six well-floored scans of 2026-11-30 sat within 5% of it but one. */
export const LENS_HEIGHT_DISAGREEMENT = 0.05;
/** What the standing-height lens height can be off by: shoulder height as a share of stature
 *  varies a few percent between people. Stated, not measured. */
export const LENS_FROM_STANDING_UNCERTAINTY = 0.04;
/* A THIN SCAN'S DISTANCE IS HELD AGAINST LIDAR'S OWN DEPTH AT THE FEET (round forty-six,
 * 2026-12-28). Four squats, four RDLs and four box jumps from one spot: the floor scan saw 5-8%
 * floor on every take that had one, its lens height read 0.50 to 0.76m between takes, the
 * standing-height check put it at 0.27 to 0.64m, and the feet's distance came out 1.55 to 2.24m.
 * The depth picture read at the place the feet stand (lidarFloorDepthAtFeet) said 2.60 to 2.89m
 * on the same six takes, and the OVR's range of motion needs 2.55 / 2.90 / 2.84m on the three bar
 * lifts among them. With LiDAR leading, the squat shipped -11.9% and -24.9%. A measured depth
 * beats a distance worked out from a lens height the scan could not fix, so on a thin scan whose
 * distance sits this far from the depth at the feet, the depth at the feet is the distance. A
 * well-floored scan is left alone: nothing on record says its geometry is wrong. */
export const FEET_DEPTH_DISAGREEMENT = 0.1;
/** How far the depth at the feet sat from the distance the OVR needs on the three takes that can
 *  say (+10.5%, -0.6%, -4.2%), stated as one number. Three takes; re-measure as more arrive. */
export const FEET_DEPTH_UNCERTAINTY = 0.1;
const MIN_FEET_DEPTH_CELLS = 4;

type StandingFrame = {
  ankle: [number, number];
  shoulder: [number, number] | null;
  focal: number;
  centre: [number, number];
  gravity: [number, number, number];
};

export function lensHeightFromStanding(frames: StandingFrame[], heightIn: number | null | undefined, ankleHeightM: number): number | null {
  if (!(heightIn && heightIn > 0)) return null;
  const shoulderHeightM = heightIn * METRES_PER_INCH * SHOULDER_HEIGHT_FRACTION_OF_STATURE;
  const seen = frames.filter((f): f is StandingFrame & { shoulder: [number, number] } => f.shoulder != null);
  if (seen.length < MIN_FRAMES) return null;
  const spans = seen.map((f) => f.ankle[1] - f.shoulder[1]).sort((a, b) => a - b);
  const tall = spans[Math.floor((spans.length - 1) * STANDING_TALL_QUANTILE)];
  const heights = seen
    .filter((f) => f.ankle[1] - f.shoulder[1] >= tall)
    .map((f) => {
      const g = f.gravity;
      // The lens axis with its vertical part removed, as a unit vector: straight ahead along the floor.
      const flat = Math.sqrt(Math.max(0, 1 - g[2] * g[2]));
      if (!(flat > MIN_RAY_SEPARATION)) return null;
      const n = [(-g[2] * g[0]) / flat, (-g[2] * g[1]) / flat, (1 - g[2] * g[2]) / flat];
      const slope = (p: [number, number]) => {
        const ray = [(p[0] - f.centre[0]) / f.focal, (p[1] - f.centre[1]) / f.focal, 1];
        const ahead = ray[0] * n[0] + ray[1] * n[1] + ray[2] * n[2];
        return ahead > MIN_RAY_SEPARATION ? (ray[0] * g[0] + ray[1] * g[1] + ray[2] * g[2]) / ahead : null;
      };
      const toAnkle = slope(f.ankle);
      const toShoulder = slope(f.shoulder);
      if (toAnkle == null || toShoulder == null || !(toAnkle - toShoulder > MIN_RAY_SEPARATION)) return null;
      const distanceAlongFloor = (shoulderHeightM - ankleHeightM) / (toAnkle - toShoulder);
      return ankleHeightM + distanceAlongFloor * toAnkle;
    })
    .filter((h): h is number => h != null && Number.isFinite(h) && h >= MIN_CAMERA_HEIGHT_M && h <= MAX_CAMERA_HEIGHT_M);
  return heights.length >= MIN_RATIO_FRAMES ? median(heights) : null;
}

const LOWEST_FEET_QUANTILE = 0.9;

/** THE FEET THE DISTANCE IS READ FROM, ON A JUMP: THE LOWEST FEET IN THE IMAGE (2026-11-25).
 *  A box jump stands on a 61cm box for seconds, and a foot on the box is not on the plane the ray
 *  is cut against. Feet on the floor are the lowest feet in the image, so only frames whose ankles
 *  sit within a band of the lowest they went (the 90th percentile, so one stray landmark cannot
 *  set it) are read. */
export function feetLowestInTheImage<T extends { py: number }>(perFrame: T[]): T[] {
  if (perFrame.length === 0) return [];
  const ys = perFrame.map((r) => r.py).sort((a, b) => a - b);
  const lowestFeet = ys[Math.floor((ys.length - 1) * LOWEST_FEET_QUANTILE)];
  return perFrame.filter((r) => r.py >= lowestFeet - FLOOR_BAND_OF_FRAME);
}

/** THE FEET THE DISTANCE IS READ FROM, ON A LIFT WHOSE FEET STAY ON THE FLOOR: WHERE THEY DWELL.
 *
 *  The athlete walks from the phone to the bar. Those feet are on the floor but NEARER, and sit
 *  LOWER in the image, so the lowest-feet rule above reads the walk and not the lift. Round
 *  thirty, 2026-11-30, Back Squat set 2 on build 886 beside the OVR: it read 106 walk-in frames of
 *  823, put the feet at 1.95m, and LiDAR's scale came out 17% under what the sensor requires
 *  (and under what the athlete's own shoulder-to-ankle length in the frame requires). Replayed on
 *  that take's stored ankles this rule reads 2.77m. The RDL the same day (bar at the feet, a short
 *  walk) reads 2.13m by either rule.
 *
 *  Each frame's dwell is how many frames have their ankles within one band of it. The frame with
 *  the most is where the athlete stood for the lift, and the frames within a band of it are read.
 *  A lift whose feet never move keeps every frame. */
export function feetWhereTheyDwell<T extends { py: number }>(perFrame: T[]): T[] {
  if (perFrame.length === 0) return [];
  const sorted = [...perFrame].sort((a, b) => a.py - b.py);
  let lo = 0;
  let hi = 0;
  const dwell = sorted.map((r) => {
    while (sorted[lo].py < r.py - FLOOR_BAND_OF_FRAME) lo += 1;
    while (hi < sorted.length && sorted[hi].py <= r.py + FLOOR_BAND_OF_FRAME) hi += 1;
    return hi - lo;
  });
  const busiest = sorted[dwell.indexOf(Math.max(...dwell))].py;
  return perFrame.filter((r) => Math.abs(r.py - busiest) <= FLOOR_BAND_OF_FRAME);
}

const MIN_WRIST_VISIBILITY = 0.2;
const MIN_RAY_TOWARD_PLANE = 0.05;

/** THE HANDS' DISTANCE WHEN THE BAR IS OVER THE FEET: BY GEOMETRY, NOT BY THE 3D POSE'S DEPTH.
 *
 *  On a standing or hinged barbell lift the bar travels over the feet. So the hands sit in the
 *  upright plane through the ankles that faces the lens, and where the wrist's ray meets that
 *  plane is their depth: nothing but the floor scan, gravity and two pixels. The 3D pose's own
 *  wrist-to-ankle depth ratio (depthRatioToFeet) said the bar on a back squat was 14.5% FARTHER
 *  than the feet on 2026-11-30 (the sensor requires 0.97; this reads 0.95), and on the RDL the
 *  same 3D depths read the wrists 58% too far. Returns hands depth over feet depth. */
export function handsOverFeetRatio(
  frames: { ankle: [number, number]; wrist: [number, number] | null; z: number; focal: number; centre: [number, number] }[],
  gravity: [number, number, number],
): { ratio: number; sigmaFraction: number; framesUsed: number } | null {
  // The lens axis with its vertical part removed: the direction the upright plane faces.
  const n: [number, number, number] = [-gravity[2] * gravity[0], -gravity[2] * gravity[1], 1 - gravity[2] * gravity[2]];
  const ratios = frames
    .map((f) => {
      if (!f.wrist) return null;
      const ra = [(f.ankle[0] - f.centre[0]) / f.focal, (f.ankle[1] - f.centre[1]) / f.focal, 1];
      const rh = [(f.wrist[0] - f.centre[0]) / f.focal, (f.wrist[1] - f.centre[1]) / f.focal, 1];
      const towardAnkle = ra[0] * n[0] + ra[1] * n[1] + ra[2] * n[2];
      const towardHand = rh[0] * n[0] + rh[1] * n[1] + rh[2] * n[2];
      if (!(towardHand > MIN_RAY_TOWARD_PLANE) || !(towardAnkle > MIN_RAY_TOWARD_PLANE)) return null;
      return towardAnkle / towardHand;
    })
    .filter((r): r is number => r != null && Number.isFinite(r));
  if (ratios.length < MIN_RATIO_FRAMES) return null;
  const ratio = median(ratios);
  if (!(ratio >= MIN_DEPTH_RATIO && ratio <= MAX_DEPTH_RATIO)) return null;
  const mad = median(ratios.map((r) => Math.abs(r - ratio)));
  return { ratio, sigmaFraction: (MAD_TO_SIGMA * mad) / ratio, framesUsed: ratios.length };
}

type LidarFloorInput = {
  scan: LidarFloorScan | null | undefined;
  pitchDeg: number | null | undefined;
  rollDeg: number | null | undefined;
  fovDeg: number | null | undefined;
  frames: NativePoseFrame[];
  heightIn: number | null | undefined;
  /** Where the movement being measured is. "wrists" carries the feet's distance out to the hands
   *  (a bar, a bell, a ball, a club); "feet" leaves the ruler where LiDAR read it (a jump). */
  measureAt?: "feet" | "wrists";
  /** The feet stay on the floor for the whole lift (every bar lift): read them where they dwell,
   *  not at their lowest in the image, which is the walk to the bar. A jump leaves this off. */
  feetStayOnTheFloor?: boolean;
  /** The bar travels over the feet (a standing or hinged barbell lift): carry the feet's distance
   *  to the hands by geometry. Otherwise the 3D pose's depth ratio carries it, as before. */
  handsOverFeet?: boolean;
  /** The athlete stands upright at some point in the take (not seated, lying or hinged
   *  throughout). Lets the head stand in for feet the camera cannot see. */
  standsUpright?: boolean;
  /** How far the nose can be from its standing height on this take (HEAD_HEIGHT_ERROR_M). */
  headHeightErrorM?: number;
  /** The athlete stands tall with the feet on the floor at some point: a standing lift, a jump,
   *  the lockout of a deadlift. Lets the standing height check a thin floor scan
   *  (lensHeightFromStanding). Left off for a seated, lying or bent-over-throughout lift. */
  standsTall?: boolean;
  /** LiDAR's depth picture of the scene from the same scan, when the phone sent one. */
  scene?: AvLidarScene | null;
  /** A SECOND LOOK AT THE FLOOR, taken at this take's Record when the scan above came from an
   *  earlier take of the same open camera. It gives the take nothing: the distance it would have
   *  given is worked out and recorded beside the first, so the two can be held against each other. */
  recheck?: { scan: LidarFloorInput["scan"]; scene?: AvLidarScene | null; unavailableBecause?: string | null } | null;
  /** THE WORKING HAND OF A ONE-ARM LIFT (the trace's own `unilateralWorkingHand`). The ruler is
   *  carried to that wrist alone. Round thirty-one, 2026-12-01: the single-arm row's ruler was read
   *  at the AVERAGE of both wrists, so the hand braced on the bench pulled the hands' distance
   *  toward the bench (3D ratio 0.80 and 0.68 where the sensor needs the working hand 1.28 and
   *  1.17 times the feet's distance), and with LiDAR leading both sides read 33-40% low. Round
   *  eleven fixed the same midpoint in the TRACE; this is the same fix in the ruler. Null or
   *  absent on a two-hand lift: both wrists, as before. */
  workingHand?: "left" | "right" | null;
};

type LidarFloorResult = {
  reading: LidarFloorReading | null;
  refusedBecause: LidarFloorRefusal | null;
  readingIfAdmitted?: LidarFloorReading | null;
  /** The scene's own distance at the torso, on every take that has one: recorded beside the
   *  floor-anchored distance so the two can be compared, whichever gave the reading. */
  scene?: LidarSceneReading | null;
  /** Why the floor could not give the reading, on a take the scene answered instead. */
  floorRefusedBecause?: LidarFloorRefusal | null;
  /** The floor's depth read straight off the depth picture at the place the feet stand
   *  (lidarFloorDepthAtFeet): a second reading of the feet's distance. Recorded, never voting. */
  feetSpot?: LidarFeetSpotReading | null;
  /** The depth picture itself, so the take can be read again later by a better method. */
  sceneGrid?: AvLidarScene | null;
  /** What the second look found, and the distance it would have given. Recorded, never voting. */
  recheck?: LidarRecheck | null;
};

export type LidarRecheck = {
  scan: LidarFloorInput["scan"];
  unavailableBecause: string | null;
  /** The second look's lens height over the first's: 1 when the two scans agree. */
  lensHeightOverFirst: number | null;
  /** The feet's distance the floor ruler works out from the second look, and over the first's. */
  distanceM: number | null;
  distanceOverFirst: number | null;
  feetSpot: LidarFeetSpotReading | null;
  sceneGrid: AvLidarScene | null;
};

/** The second look, read by the same two methods as the first. */
function readRecheck(input: LidarFloorInput, first: { reading: LidarFloorReading | null; readingIfAdmitted?: LidarFloorReading | null }, ankleHeightM: number): LidarRecheck | null {
  const again = input.recheck;
  if (!again) return null;
  const floor = again.scan ? floorAnchoredScale({ ...input, scan: again.scan, scene: again.scene ?? null, recheck: null }) : null;
  const distanceM = (floor?.reading ?? floor?.readingIfAdmitted)?.distanceM ?? null;
  const firstDistanceM = (first.reading ?? first.readingIfAdmitted)?.distanceM ?? null;
  return {
    scan: again.scan ?? null,
    unavailableBecause: again.unavailableBecause ?? null,
    lensHeightOverFirst: again.scan && input.scan && input.scan.cameraHeightM > 0 ? again.scan.cameraHeightM / input.scan.cameraHeightM : null,
    distanceM,
    distanceOverFirst: distanceM != null && firstDistanceM != null && firstDistanceM > 0 ? distanceM / firstDistanceM : null,
    feetSpot: lidarFloorDepthAtFeet({
      scene: again.scene,
      fovDeg: input.fovDeg,
      frames: input.frames,
      cameraHeightM: again.scan?.cameraHeightM,
      ankleHeightM,
    }),
    sceneGrid: again.scene ?? null,
  };
}

/** THE LIDAR RULER. The floor anchors it wherever it can (feet, then the head on an upright lift).
 *  Where it cannot -- a bench with the feet hidden, a scan that saw no floor -- LiDAR's own depth
 *  of the scene at the athlete's torso gives the distance instead, stated looser. */
export function lidarFloorScale(input: LidarFloorInput): LidarFloorResult {
  const floor = floorAnchoredScale(input);
  const scene = lidarSceneDistance({ scene: input.scene, fovDeg: input.fovDeg, frames: input.frames });
  const ankleHeightM =
    input.heightIn && input.heightIn > 0 ? input.heightIn * METRES_PER_INCH * ANKLE_HEIGHT_FRACTION_OF_STATURE : DEFAULT_ANKLE_HEIGHT_M;
  const feetSpot = lidarFloorDepthAtFeet({
    scene: input.scene,
    fovDeg: input.fovDeg,
    frames: input.frames,
    cameraHeightM: input.scan?.cameraHeightM,
    ankleHeightM,
  });
  const recorded = { scene, feetSpot, sceneGrid: input.scene ?? null, recheck: readRecheck(input, floor, ankleHeightM) };
  const atFeetDepth = readAtTheFeetsOwnDepth(floor.reading, input.scan, feetSpot);
  if (atFeetDepth) return { ...floor, reading: atFeetDepth, ...recorded };
  if (floor.reading || !scene || !input.fovDeg) return { ...floor, ...recorded };
  const first = input.frames.find((f) => f.tracked && f.frameWidth > 0 && f.frameHeight > 0);
  if (!first) return { ...floor, ...recorded };
  const toHands = input.measureAt === "wrists" ? depthRatioToFeet(input.frames, TORSO_3D, wristsToMeasure(input.workingHand)) : null;
  const metresPerPixelPerMetre = (TWO * Math.tan(input.fovDeg * DEG_TO_RAD * HALF)) / Math.max(first.frameWidth, first.frameHeight);
  const sceneReading: LidarFloorReading = {
      scale: scene.distanceM * (toHands?.ratio ?? 1) * metresPerPixelPerMetre,
      distanceM: scene.distanceM,
      framesUsed: scene.cellsUsed,
      ankleHeightM: 0,
      rayDownwardComponent: 1,
      depthRatioToFeet: toHands?.ratio ?? null,
      handsMeasuredAt: toHands ? (input.workingHand ?? "both") : undefined,
      measuredAt: toHands ? "wrists" : "scene",
      anchoredOn: "scene",
      uncertaintyFraction: toHands ? Math.hypot(LIDAR_SCENE_RULER_UNCERTAINTY, toHands.sigmaFraction) : LIDAR_SCENE_RULER_UNCERTAINTY,
  };
  // THE SCENE'S DEPTH IS TAKEN AT RECORD, BEFORE A STANDING ATHLETE HAS WALKED INTO PLACE (round
  // forty-six, 2026-12-28). It was built for the bench, where the lifter is already lying under
  // the bar when Record is tapped. On a lift done on the feet it reads the room behind where the
  // athlete will stand: the floor scan found no floor on six of that day's twelve takes, the
  // scene answered 3.66 to 4.16m where the athlete stood about 2.8m away, and with LiDAR leading
  // the squat shipped +12.7% and +16.1% and the RDL +18.7%, +23.2% and +8.8%. On such a lift the
  // scene's reading is recorded (readingIfAdmitted, so it can still be scored) and does not vote;
  // the take runs on its other rulers, which read those two squats -2.5% and +1.6%.
  if (input.standsTall || input.standsUpright) {
    return {
      reading: null,
      refusedBecause: "scene_read_before_the_athlete_stood_there",
      readingIfAdmitted: sceneReading,
      ...recorded,
      floorRefusedBecause: floor.refusedBecause,
    };
  }
  return {
    reading: sceneReading,
    refusedBecause: null,
    readingIfAdmitted: floor.readingIfAdmitted,
    ...recorded,
    floorRefusedBecause: floor.refusedBecause,
  };
}

/** A thin scan's feet-anchored reading, moved to LiDAR's own depth at the feet when the two
 *  disagree (FEET_DEPTH_DISAGREEMENT). Null when the reading stands as it is. */
function readAtTheFeetsOwnDepth(
  reading: LidarFloorReading | null,
  scan: LidarFloorInput["scan"],
  feetSpot: LidarFeetSpotReading | null,
): LidarFloorReading | null {
  if (!reading || reading.anchoredOn !== "feet" || !scan || !(scan.floorShare < THIN_FLOOR_SHARE)) return null;
  if (!feetSpot || !(feetSpot.cellsUsed >= MIN_FEET_DEPTH_CELLS) || !(feetSpot.ankleDepthM > 0) || !(reading.distanceM > 0)) return null;
  const over = feetSpot.ankleDepthM / reading.distanceM;
  if (!(Math.abs(over - 1) > FEET_DEPTH_DISAGREEMENT)) return null;
  return {
    ...reading,
    scale: reading.scale * over,
    distanceM: feetSpot.ankleDepthM,
    uncertaintyFraction: Math.hypot(reading.uncertaintyFraction, FEET_DEPTH_UNCERTAINTY),
    lensHeightFrom: "feet_depth",
  };
}

function floorAnchoredScale(input: LidarFloorInput): LidarFloorResult {
  const { scan, pitchDeg, rollDeg, fovDeg, frames, heightIn } = input;
  if (!scan) return { reading: null, refusedBecause: "no_scan" };
  // THE TWO QUALITY CHECKS KEEP THE RULER OUT OF THE VOTE, NOT OUT OF THE RECORD (Rule #1,
  // 2026-11-29). A scan that saw little floor, or a lens height outside the expected range, used
  // to return here with no number at all, so a ruler that refused itself on every take could never
  // be scored: there was nothing to hold against the sensor. The number is now worked out anyway
  // and returned as `readingIfAdmitted` (the plate's plateScaleIfAdmitted, for LiDAR). It still
  // does not vote.
  const doubted: LidarFloorRefusal | null =
    !(scan.floorShare >= MIN_FLOOR_SHARE) || !(scan.spreadM <= MAX_FLOOR_SPREAD_M)
      ? "scan_saw_no_floor"
      : !(scan.cameraHeightM >= MIN_CAMERA_HEIGHT_M && scan.cameraHeightM <= MAX_CAMERA_HEIGHT_M)
        ? "camera_height_out_of_range"
        : null;
  if (pitchDeg == null || rollDeg == null || !Number.isFinite(pitchDeg) || !Number.isFinite(rollDeg)) {
    return { reading: null, refusedBecause: "no_gravity" };
  }
  if (!fovDeg || !(fovDeg > 0)) return { reading: null, refusedBecause: "no_field_of_view" };
  const ankleHeightM = heightIn && heightIn > 0 ? heightIn * METRES_PER_INCH * ANKLE_HEIGHT_FRACTION_OF_STATURE : DEFAULT_ANKLE_HEIGHT_M;
  const planeBelowCamera = scan.cameraHeightM - ankleHeightM;
  const perFrame = frames
    .filter((f) => f.tracked && f.frameWidth > 0 && f.frameHeight > 0)
    .map((f) => {
      const lm = visionJointsToNormalizedLandmarks(f);
      const ankles = [lm[POSE_LANDMARKS.LEFT_ANKLE], lm[POSE_LANDMARKS.RIGHT_ANKLE]].filter(
        (a) => a != null && (a.visibility ?? 0) >= MIN_ANKLE_VISIBILITY,
      );
      if (ankles.length === 0) return null;
      const px = (ankles.reduce((sum, a) => sum + a.x, 0) / ankles.length) * f.frameWidth;
      const py = (ankles.reduce((sum, a) => sum + a.y, 0) / ankles.length) * f.frameHeight;
      const g = gravityInImage(pitchDeg, rollDeg, f.frameWidth > f.frameHeight);
      const z = depthOfFloorPixel(px, py, f.frameWidth, f.frameHeight, fovDeg, g, planeBelowCamera);
      if (z == null || z < MIN_DISTANCE_M || z > MAX_DISTANCE_M) return null;
      const wrists = wristLandmarkIndices(input.workingHand).map((i) => lm[i]).filter(
        (w) => w != null && (w.visibility ?? 0) >= MIN_WRIST_VISIBILITY,
      );
      const wrist: [number, number] | null =
        wrists.length > 0
          ? [(wrists.reduce((sum, w) => sum + w.x, 0) / wrists.length) * f.frameWidth, (wrists.reduce((sum, w) => sum + w.y, 0) / wrists.length) * f.frameHeight]
          : null;
      const focal = (Math.max(f.frameWidth, f.frameHeight) * HALF) / Math.tan(fovDeg * DEG_TO_RAD * HALF);
      const shoulders = [lm[POSE_LANDMARKS.LEFT_SHOULDER], lm[POSE_LANDMARKS.RIGHT_SHOULDER]].filter(
        (sh) => sh != null && (sh.visibility ?? 0) >= MIN_SHOULDER_VISIBILITY,
      );
      const shoulder: [number, number] | null =
        shoulders.length > 0
          ? [(shoulders.reduce((sum, sh) => sum + sh.x, 0) / shoulders.length) * f.frameWidth, (shoulders.reduce((sum, sh) => sum + sh.y, 0) / shoulders.length) * f.frameHeight]
          : null;
      return {
        z,
        shoulder,
        py: py / f.frameHeight,
        metresPerPixelPerMetre: (TWO * Math.tan(fovDeg * DEG_TO_RAD * HALF)) / Math.max(f.frameWidth, f.frameHeight),
        ankle: [px, py] as [number, number],
        wrist,
        focal,
        centre: [f.frameWidth * HALF, f.frameHeight * HALF] as [number, number],
        gravity: g,
      };
    })
    .filter(<T,>(r: T | null): r is T => r != null);
  const onFloor = input.feetStayOnTheFloor ? feetWhereTheyDwell(perFrame) : feetLowestInTheImage(perFrame);
  const depths = onFloor.map((r) => r.z);
  const scale = perFrame.length > 0 ? perFrame[0].metresPerPixelPerMetre : null;
  // NO FEET IN THE PICTURE IS NOT NO READING (Scott, 2026-11-30: "why wouldn't lidar have take
  // just because feet aren't in scene ... we know how tall the athlete is"). The scan gives the
  // floor; any point whose height above the floor is known gives the distance. With the feet
  // cropped or hidden and the athlete's height on file, the NOSE at its standing height is that
  // point, read on the frames where the head is highest (standing tall), for a lift that stands
  // upright at some point. Looser than the feet by what a nose height can be off.
  const feetSeen = depths.length >= MIN_FRAMES && scale != null;
  const head = feetSeen || !input.standsUpright || !(heightIn && heightIn > 0) ? null : headAnchor(frames, heightIn, scan.cameraHeightM, pitchDeg, rollDeg, fovDeg);
  if (!feetSeen && !head) return { reading: null, refusedBecause: "no_feet_on_the_floor" };
  const anchoredOn = feetSeen ? ("feet" as const) : ("head" as const);
  // A THIN SCAN IS HELD AGAINST THE ATHLETE'S OWN STANDING HEIGHT (overwatch's check on the fourth
  // system, 2026-12-07; see lensHeightFromStanding). Recorded on every take that can say. USED
  // only on a positive finding: the scan saw little floor AND its lens height sits more than
  // LENS_HEIGHT_DISAGREEMENT from the standing height's. The distance to a floor point is the
  // lens height over the ray's slope, so it moves by the same share. Stated looser, never refused.
  const standingLensM = feetSeen && input.standsTall ? lensHeightFromStanding(onFloor, heightIn, ankleHeightM) : null;
  const scanOverStanding = standingLensM != null ? scan.cameraHeightM / standingLensM : null;
  const useStanding =
    standingLensM != null && scanOverStanding != null && scan.floorShare < THIN_FLOOR_SHARE && Math.abs(scanOverStanding - 1) > LENS_HEIGHT_DISAGREEMENT;
  const lensShare = useStanding ? (standingLensM - ankleHeightM) / planeBelowCamera : 1;
  const distanceM = feetSeen ? median(depths) * lensShare : head!.distanceM;
  const planeFromCamera = feetSeen ? planeBelowCamera * lensShare : head!.planeFromCameraM;
  const metresPerPixelPerMetre = feetSeen ? (scale as number) : head!.metresPerPixelPerMetre;
  // The ray's component toward the plane at the median distance: depth = plane / toward.
  const rayDownwardComponent = Math.abs(planeFromCamera) / distanceM;
  // CARRIED OUT TO THE HANDS when the tracker asks and the 3D pose can say how much farther they
  // are. Otherwise the ruler is read at the feet, as it always was. The ratio's own spread joins
  // the stated uncertainty in quadrature, so carrying the ruler can only loosen it.
  const poseRatio =
    input.measureAt === "wrists" ? depthRatioToFeet(frames, feetSeen ? ANKLES : HEAD, wristsToMeasure(input.workingHand)) : null;
  const overFeet =
    input.measureAt === "wrists" && input.handsOverFeet && feetSeen ? handsOverFeetRatio(onFloor, onFloor[0].gravity) : null;
  const toHands = overFeet ?? poseRatio;
  const atAnchor = geometryUncertainty(fovDeg, rayDownwardComponent);
  const atFeet = !feetSeen
    ? Math.hypot(atAnchor, (input.headHeightErrorM ?? NOSE_HEIGHT_ERROR_M) / Math.abs(planeFromCamera))
    : useStanding
      ? Math.hypot(atAnchor, LENS_FROM_STANDING_UNCERTAINTY)
      : atAnchor;
  const reading: LidarFloorReading = {
    scale: distanceM * (toHands?.ratio ?? 1) * metresPerPixelPerMetre,
    distanceM,
    framesUsed: feetSeen ? depths.length : head!.framesUsed,
    ankleHeightM,
    rayDownwardComponent,
    depthRatioToFeet: toHands?.ratio ?? null,
    handsDistanceFrom: overFeet ? "over_the_feet" : poseRatio ? "pose_depth" : null,
    poseDepthRatioToFeet: poseRatio?.ratio ?? null,
    handsMeasuredAt: toHands ? (input.workingHand ?? "both") : undefined,
    measuredAt: toHands ? "wrists" : anchoredOn,
    anchoredOn,
    uncertaintyFraction: toHands ? Math.hypot(atFeet, toHands.sigmaFraction) : atFeet,
    lensHeightFrom: useStanding ? "standing_height" : "scan",
    lensHeightFromStandingM: standingLensM,
    scanOverStandingRatio: scanOverStanding,
  };
  return doubted ? { reading: null, refusedBecause: doubted, readingIfAdmitted: reading } : { reading, refusedBecause: null };
}
