/**
 * LIDAR'S DEPTH AT THE ATHLETE'S BODY, WITH NO FEET AND NO STANDING HEAD (2026-11-30).
 *
 * Scott: "build the lidar depth on the body for the bench". The floor ruler needs a point of known
 * height on the athlete: the feet, or the head on a lift that stands upright. A bench press filmed
 * with the feet hidden has neither. But the scan at Record already looked at the whole scene for a
 * second, with the athlete behind the phone pressing the button, and the bench, the rack and the
 * bar the athlete is about to lie under were all in it. The phone hands that back as a coarse grid
 * of distances (AvLidarScene). This reads the distance at the place in the picture the athlete's
 * torso later occupies.
 *
 * WHICH DISTANCE. At Record the torso's place is usually empty air, and a ray through it runs on
 * to the wall behind. What is at the athlete's distance is the equipment around that place: the
 * bench under the torso, the rack and the bar beside it. So the reading is the NEAREST SURFACE in
 * a window around the torso, widened a little and reaching down to the bench: the nearest distance
 * that three or more cells agree on. A far wall cannot move it however much of the window it
 * fills (a bench seen edge-on is a thin strip), and one stray near cell cannot take it. If the
 * athlete was already in place at Record it is the athlete.
 *
 * WHAT IT IS NOT. Unproven: no take has carried a scene yet. It is stated loosely, it is recorded
 * beside the floor reading on every take that has both (so the two can be held against each other
 * and the sensor), and it only supplies LiDAR's distance when the feet and the head could not.
 * Out of range of LiDAR (about 5m), outside the depth camera's view, or with too few cells, it
 * answers nothing and the other rulers set the scale as before (Rule #1).
 *
 * Pure, so the geometry is driven by a test with no phone.
 */
import { visionJointsToNormalizedLandmarks } from "./vision-body-landmarks";
import { POSE_LANDMARKS } from "./pose-tracking";
import type { AvLidarScene, PoseFrame as NativePoseFrame } from "./native-av-preview";

/** What a scene reading states it can be trusted to. Stated, not measured. */
export const LIDAR_SCENE_RULER_UNCERTAINTY = 0.12;

const TORSO = [
  POSE_LANDMARKS.LEFT_SHOULDER,
  POSE_LANDMARKS.RIGHT_SHOULDER,
  POSE_LANDMARKS.LEFT_HIP,
  POSE_LANDMARKS.RIGHT_HIP,
] as const;
const MIN_LANDMARK_VISIBILITY = 0.5;
const MIN_FRAMES = 5;
const MIN_CELLS = 4;
/** The window is the torso's box widened by these shares of its own size. */
const WIDEN_ACROSS = 0.25;
const WIDEN_UP = 0.25;
const WIDEN_DOWN = 0.5;
/** A torso seen end-on is a sliver: the window is never narrower than this share of the picture. */
const MIN_WINDOW_OF_FRAME = 0.06;
/** The nearest surface is the nearest distance that this many cells agree on, within this share
 *  of each other: one stray near cell is not a surface. */
const SURFACE_MIN_CELLS = 3;
const SURFACE_DEPTH_BAND = 0.08;
const MIN_DISTANCE_M = 0.3;
const HALF = 0.5;
const TWO = 2;
const DEGREES_IN_HALF_TURN = 180;
const DEG_TO_RAD = Math.PI / DEGREES_IN_HALF_TURN;

export type LidarSceneReading = {
  /** The distance from the lens to the equipment at the athlete's torso, metres. */
  distanceM: number;
  /** Grid cells with a depth inside the window. */
  cellsUsed: number;
  /** The middle distance in the same window: far above `distanceM` means a wall behind. */
  medianInWindowM: number;
};

const median = (sorted: number[]) => sorted[Math.floor((sorted.length - 1) * HALF)];

/** Where a point of the video (0-1 across, 0-1 down) falls on the depth grid, by its angle. */
function toGrid(x: number, y: number, frameWidth: number, frameHeight: number, fovDeg: number, scene: AvLidarScene) {
  const focal = (Math.max(frameWidth, frameHeight) * HALF) / Math.tan(fovDeg * DEG_TO_RAD * HALF);
  const tanAcross = ((x - HALF) * frameWidth) / focal;
  const tanDown = ((y - HALF) * frameHeight) / focal;
  return { u: HALF + tanAcross / (TWO * scene.tanHalfAcross), v: HALF + tanDown / (TWO * scene.tanHalfDown) };
}

export function lidarSceneDistance(input: {
  scene: AvLidarScene | null | undefined;
  /** The filming lens's field of view along the picture's long side, degrees. */
  fovDeg: number | null | undefined;
  frames: NativePoseFrame[];
}): LidarSceneReading | null {
  const { scene, fovDeg, frames } = input;
  if (!scene || !fovDeg || !(fovDeg > 0)) return null;
  if (!(scene.cols > 0 && scene.rows > 0) || scene.depthsM.length !== scene.cols * scene.rows) return null;
  if (!(scene.tanHalfAcross > 0 && scene.tanHalfDown > 0)) return null;
  const seen = frames
    .filter((f) => f.tracked && f.frameWidth > 0 && f.frameHeight > 0)
    .map((f) => {
      const lm = visionJointsToNormalizedLandmarks(f);
      const torso = TORSO.map((i) => lm[i]).filter((p) => p != null && (p.visibility ?? 0) >= MIN_LANDMARK_VISIBILITY);
      if (torso.length < TWO) return null;
      const xs = torso.map((p) => p.x);
      const ys = torso.map((p) => p.y);
      return { f, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    })
    .filter((r): r is { f: NativePoseFrame; x0: number; x1: number; y0: number; y1: number } => r != null);
  if (seen.length < MIN_FRAMES) return null;
  // Where the torso sat across the take: the middle of each edge of its box.
  const mid = (pick: (r: (typeof seen)[number]) => number) => median(seen.map(pick).sort((a, b) => a - b));
  const box = { x0: mid((r) => r.x0), x1: mid((r) => r.x1), y0: mid((r) => r.y0), y1: mid((r) => r.y1) };
  const width = Math.max(box.x1 - box.x0, MIN_WINDOW_OF_FRAME);
  const height = Math.max(box.y1 - box.y0, MIN_WINDOW_OF_FRAME);
  const { frameWidth, frameHeight } = seen[0].f;
  const topLeft = toGrid(box.x0 - width * WIDEN_ACROSS, box.y0 - height * WIDEN_UP, frameWidth, frameHeight, fovDeg, scene);
  const bottomRight = toGrid(box.x1 + width * WIDEN_ACROSS, box.y1 + height * WIDEN_DOWN, frameWidth, frameHeight, fovDeg, scene);
  const cell = (share: number, count: number) => Math.floor(share * count);
  const c0 = Math.max(0, cell(topLeft.u, scene.cols));
  const c1 = Math.min(scene.cols - 1, cell(bottomRight.u, scene.cols));
  const r0 = Math.max(0, cell(topLeft.v, scene.rows));
  const r1 = Math.min(scene.rows - 1, cell(bottomRight.v, scene.rows));
  if (c1 < c0 || r1 < r0) return null;
  const depths = scene.depthsM
    .filter((_, i) => {
      const r = Math.floor(i / scene.cols);
      const c = i % scene.cols;
      return r >= r0 && r <= r1 && c >= c0 && c <= c1;
    })
    .filter((z) => Number.isFinite(z) && z >= MIN_DISTANCE_M)
    .sort((a, b) => a - b);
  if (depths.length < MIN_CELLS) return null;
  // Sorted near to far: the first run of SURFACE_MIN_CELLS that sit within the band of each other.
  const nearestAt = depths.findIndex((z, i) => {
    const last = depths[i + SURFACE_MIN_CELLS - 1];
    return last != null && last <= z * (1 + SURFACE_DEPTH_BAND);
  });
  if (nearestAt < 0) return null;
  const surface = depths.filter((z) => z >= depths[nearestAt] && z <= depths[nearestAt] * (1 + SURFACE_DEPTH_BAND));
  return {
    distanceM: median(surface),
    cellsUsed: surface.length,
    medianInWindowM: median(depths),
  };
}
