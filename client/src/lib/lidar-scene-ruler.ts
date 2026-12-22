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

/**
 * THE FLOOR WHERE THE FEET STAND, READ STRAIGHT OFF THE DEPTH PICTURE (2026-12-22).
 *
 * Scott: "Why does it matter where the phone sits? ... lidars first read? It's reading the space".
 * The floor ruler works the feet's distance out: the scan gives the lens's height, the ankle's
 * place in the picture gives a ray, and the ray is met with the floor. A lens height that is off
 * moves that distance, and the reading scatters between takes. But the floor is where it is
 * whether the athlete stands on it yet or not, and the depth picture taken at Record looked at it
 * with the athlete behind the phone. So this reads the floor's depth at the place in the picture
 * the ankles later stand, with no lens height and no ray: a second, direct reading of the same
 * distance.
 *
 * THE ANKLE IS ABOVE THE FLOOR. The ray through the ankle's pixel meets the floor a little behind
 * the foot. Along that ray the ankle sits (lens height - ankle height) / lens height of the way to
 * the floor point, so the ankle's depth is the floor's depth times that share. The lens height
 * enters only through this small correction: a 3% error in it moves the answer about 0.15%.
 *
 * WHAT IT IS NOT. Unproven: no take has saved its depth picture yet, so it has never been held
 * against the sensor. The grid is coarse (24 by 32 cells), so the depth is read between the four
 * cells around the ankles. It is RECORDED beside the floor ruler's distance on every take that has
 * both and votes in nothing (Rule #1, Rule #3). Feet hidden, feet outside the depth camera's view,
 * or cells with no depth: it answers nothing.
 */
const ANKLES = [POSE_LANDMARKS.LEFT_ANKLE, POSE_LANDMARKS.RIGHT_ANKLE] as const;
/** The four cells around the ankles have to agree this closely to be one floor, not a floor and a
 *  rack foot, cell beside cell in one row. */
const FLOOR_CELLS_BAND = 0.25;
const FLOOR_MIN_CELLS = 3;

export type LidarFeetSpotReading = {
  /** The floor's depth at the ankles' place in the picture, metres. */
  floorDepthM: number;
  /** The ankles' own depth: the floor's, brought up the ray to ankle height. */
  ankleDepthM: number;
  /** Cells with a depth among the four around the ankles. */
  cellsUsed: number;
  /** Frames the ankles' place was taken from. */
  framesUsed: number;
};

export function lidarFloorDepthAtFeet(input: {
  scene: AvLidarScene | null | undefined;
  fovDeg: number | null | undefined;
  frames: NativePoseFrame[];
  /** The lens's height above the floor and the ankle joint's, metres, for the ray correction. */
  cameraHeightM: number | null | undefined;
  ankleHeightM: number;
}): LidarFeetSpotReading | null {
  const { scene, fovDeg, frames, cameraHeightM, ankleHeightM } = input;
  if (!scene || !fovDeg || !(fovDeg > 0) || !cameraHeightM || !(cameraHeightM > ankleHeightM)) return null;
  if (!(scene.cols > 0 && scene.rows > 0) || scene.depthsM.length !== scene.cols * scene.rows) return null;
  if (!(scene.tanHalfAcross > 0 && scene.tanHalfDown > 0)) return null;
  const seen = frames
    .filter((f) => f.tracked && f.frameWidth > 0 && f.frameHeight > 0)
    .map((f) => {
      const lm = visionJointsToNormalizedLandmarks(f);
      const ankles = ANKLES.map((i) => lm[i]).filter((p) => p != null && (p.visibility ?? 0) >= MIN_LANDMARK_VISIBILITY);
      if (ankles.length < TWO) return null;
      return { f, x: (ankles[0].x + ankles[1].x) * HALF, y: (ankles[0].y + ankles[1].y) * HALF };
    })
    .filter((r): r is { f: NativePoseFrame; x: number; y: number } => r != null);
  if (seen.length < MIN_FRAMES) return null;
  // Where the feet stand across the take: the middle of the ankles' place, frame by frame.
  const x = median(seen.map((r) => r.x).sort((a, b) => a - b));
  const y = median(seen.map((r) => r.y).sort((a, b) => a - b));
  const { frameWidth, frameHeight } = seen[0].f;
  const at = toGrid(x, y, frameWidth, frameHeight, fovDeg, scene);
  // Cell centres sit at (c + 0.5) / cols: the place between the four centres around the ankles.
  const gx = at.u * scene.cols - HALF;
  const gy = at.v * scene.rows - HALF;
  if (gx < 0 || gy < 0 || gx > scene.cols - 1 || gy > scene.rows - 1) return null;
  const c0 = Math.min(scene.cols - TWO, Math.floor(gx));
  const r0 = Math.min(scene.rows - TWO, Math.floor(gy));
  const corners = [
    { c: c0, r: r0 },
    { c: c0 + 1, r: r0 },
    { c: c0, r: r0 + 1 },
    { c: c0 + 1, r: r0 + 1 },
  ]
    .map((k) => ({ r: k.r, z: scene.depthsM[k.r * scene.cols + k.c], w: (1 - Math.abs(gx - k.c)) * (1 - Math.abs(gy - k.r)) }))
    .filter((k) => Number.isFinite(k.z) && k.z >= MIN_DISTANCE_M && k.w > 0);
  if (corners.length < FLOOR_MIN_CELLS) return null;
  // One floor, not a floor and a rack foot: the cells of one row are the same distance down the
  // room, so they have to agree. Rows are NOT compared: a floor seen at a low angle is far deeper
  // one row up, and that is the floor, not a fault.
  const rowsDisagree = [r0, r0 + 1].some((r) => {
    const inRow = corners.filter((k) => k.r === r).map((k) => k.z);
    return inRow.length === TWO && Math.max(...inRow) > Math.min(...inRow) * (1 + FLOOR_CELLS_BAND);
  });
  if (rowsDisagree) return null;
  // Between cells the depth is read as ONE OVER the depth: on a flat floor that is a straight line
  // down the picture (depth = lens height / the ray's slope), so the reading between two rows is
  // exact, where reading the depth itself runs long.
  const weight = corners.reduce((sum, k) => sum + k.w, 0);
  const floorDepthM = weight / corners.reduce((sum, k) => sum + k.w / k.z, 0);
  return {
    floorDepthM,
    ankleDepthM: (floorDepthM * (cameraHeightM - ankleHeightM)) / cameraHeightM,
    cellsUsed: corners.length,
    framesUsed: seen.length,
  };
}
