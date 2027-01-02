/**
 * THE LIDAR FLOOR RULER, ASKED THE SAME WAY BY EVERY TRACKER (2026-11-29).
 *
 * The bar and jump trackers each built the LiDAR ruler and its export block inline. Scott asked
 * for the other six native trackers to carry it too, and six more copies of twenty lines is how a
 * correction reaches some trackers and not others. This is the one place: it turns what the
 * recording brought back (the floor scan, the tilt, the lens) and the body tracker's frames into
 *   - `estimate`: the LiDAR vote for reconcileScaleEstimates, or null when there is none, and
 *   - `record(others)`: the `calibration.lidarFloor` block, with every other ruler's scale over
 *     LiDAR's, which is the cross-check a reader uses to see whether LiDAR agreed.
 *
 * It decides nothing. reconcileScaleEstimates makes LiDAR the main ruler when there is a reading
 * (2026-11-30), with overwatch able to unlock it on a take. No scan, no floor, no feet or no
 * LiDAR on the phone gives a null estimate and a record that says why, and the take reads from
 * the other rulers as it did before (Rule #1).
 */
import { lidarLevelCheck } from "./lidar-level-check";
import { FIRST_SCAN_OF_THIS_CAMERA, floorScanAgainstPreviousTake } from "./lidar-take-to-take";
import { applyLearnedLidar, lidarLensOf, lidarReadAtOf } from "@shared/lidar-learning";
import { fovDegFromActiveFormat } from "./body-3d-ruler";
import { lidarFloorScale, type LidarFloorScan } from "./lidar-floor-ruler";
import type { AvLidarScene, PoseFrame as NativePoseFrame } from "./native-av-preview";

/** The fields of a finished recording the LiDAR ruler reads. Every one is optional: a phone with
 *  no LiDAR, or a take analysed without tilt, simply has none. */
export type LidarFloorCapture = {
  lidarFloor?: LidarFloorScan;
  lidarFloorUnavailableBecause?: string;
  lidarScene?: AvLidarScene;
  lidarRecheck?: LidarFloorScan;
  lidarRecheckUnavailableBecause?: string;
  lidarRecheckScene?: AvLidarScene;
  cameraPitchDeg?: number;
  cameraRollDeg?: number;
};

const RATIO_DECIMALS = 1000;
const round3 = (n: number) => Math.round(n * RATIO_DECIMALS) / RATIO_DECIMALS;

export function lidarFloorWitness(input: {
  recording: LidarFloorCapture | null | undefined;
  activeFormat: string | null | undefined;
  frames: NativePoseFrame[];
  heightIn: number | null | undefined;
  /** See lidarFloorScale: "wrists" for a tracker that measures what the hands hold. */
  measureAt?: "feet" | "wrists";
  /** See lidarFloorScale: lets the head stand in for feet the camera cannot see. */
  standsUpright?: boolean;
  /** See lidarFloorScale: how loosely the head's height is known on this take. */
  headHeightErrorM?: number;
  /** See lidarFloorScale: the feet stay on the floor for the lift (kettlebell, med ball, swing). */
  feetStayOnTheFloor?: boolean;
  /** See lidarFloorScale: the athlete stands tall at some point, so a thin floor scan can be
   *  checked against their standing height. Defaults to `standsUpright`. */
  standsTall?: boolean;
  /** The exercise or drill: picks the lift's learned LiDAR version (shared/lidar-learning.ts). */
  exercise?: string | null;
}) {
  const fovDeg = fovDegFromActiveFormat(input.activeFormat);
  const ruler = lidarFloorScale({
    scan: input.recording?.lidarFloor ?? null,
    pitchDeg: input.recording?.cameraPitchDeg ?? null,
    rollDeg: input.recording?.cameraRollDeg ?? null,
    fovDeg,
    frames: input.frames,
    heightIn: input.heightIn,
    measureAt: input.measureAt,
    standsUpright: input.standsUpright,
    headHeightErrorM: input.headHeightErrorM,
    feetStayOnTheFloor: input.feetStayOnTheFloor,
    standsTall: input.standsTall ?? input.standsUpright,
    scene: input.recording?.lidarScene ?? null,
    recheck: lidarRecheckOf(input.recording),
  });
  const reading = ruler.reading;
  const learned = reading ? applyLearnedLidar(reading, input.exercise, undefined, lidarReadAtOf(reading), lidarLensOf(fovDeg)) : null;
  const estimate = learned
    ? { source: "lidar" as const, scale: learned.scale, uncertaintyFraction: learned.uncertaintyFraction }
    : null;
  const record = (others: { source: string; scale: number | null | undefined }[] = []) => ({
    scan: input.recording?.lidarFloor ?? null,
    unavailableBecause: input.recording?.lidarFloorUnavailableBecause ?? null,
    scale: reading?.scale ?? null,
    distanceM: reading ? round3(reading.distanceM) : null,
    framesUsed: reading?.framesUsed ?? null,
    ankleHeightM: reading ? round3(reading.ankleHeightM) : null,
    rayDownwardComponent: reading ? round3(reading.rayDownwardComponent) : null,
    depthRatioToFeet: reading?.depthRatioToFeet != null ? round3(reading.depthRatioToFeet) : null,
    handsDistanceFrom: reading?.handsDistanceFrom ?? null,
    poseDepthRatioToFeet: reading?.poseDepthRatioToFeet != null ? round3(reading.poseDepthRatioToFeet) : null,
    handsMeasuredAt: reading?.handsMeasuredAt ?? null,
    measuredAt: reading?.measuredAt ?? null,
    anchoredOn: reading?.anchoredOn ?? null,
    ...sceneRecord(ruler, input.recording?.lidarFloor ?? null, input.recording),
    ...lensRecord(reading),
    uncertaintyFraction: reading ? round3(reading.uncertaintyFraction) : null,
    learnedVersion: learned?.learnedVersion ?? null,
    scaleBeforeLearning: learned?.scaleBeforeLearning ?? null,
    refusedBecause: ruler.refusedBecause,
    // What it WOULD have read when its own checks kept it out of the vote: recorded, never voting.
    scaleIfAdmitted: ruler.readingIfAdmitted?.scale ?? null,
    distanceIfAdmittedM: ruler.readingIfAdmitted ? round3(ruler.readingIfAdmitted.distanceM) : null,
    fovDeg: fovDeg ?? null,
    ratioTo: reading
      ? Object.fromEntries(
          others
            .filter((o) => o.source !== "lidar" && o.scale != null && o.scale > 0)
            .map((o) => [o.source, round3((o.scale as number) / reading.scale)]),
        )
      : {},
  });
  return { estimate, record };
}

/** The scene's own numbers for the `calibration.lidarFloor` block, on every take that has them. */
export function sceneRecord(ruler: {
  scene?: { distanceM: number; cellsUsed: number; medianInWindowM: number } | null;
  floorRefusedBecause?: string | null;
  feetSpot?: { floorDepthM: number; ankleDepthM: number; cellsUsed: number; framesUsed: number } | null;
  sceneGrid?: SceneGrid | null;
  recheck?: {
    scan: { cameraHeightM: number; floorShare: number; spreadM: number; frames: number } | null | undefined;
    unavailableBecause: string | null;
    lensHeightOverFirst: number | null;
    distanceM: number | null;
    distanceOverFirst: number | null;
    feetSpot: { floorDepthM: number; ankleDepthM: number; cellsUsed: number; framesUsed: number } | null;
    sceneGrid: SceneGrid | null;
  } | null;
}, firstScan?: { cameraHeightM: number } | null, tilt?: { cameraPitchDeg?: number | null; cameraRollDeg?: number | null } | null) {
  const again = ruler.recheck;
  return {
    // LiDAR's OWN FLOOR AGAINST THE PHONE'S LEVEL READING (lidar-level-check.ts, 2027-01-02).
    // Recorded on every take that has a depth picture; it moves no number.
    levelCheck: lidarLevelCheck({ scene: ruler.sceneGrid, cameraPitchDeg: tilt?.cameraPitchDeg, cameraRollDeg: tilt?.cameraRollDeg }),
    // THIS TAKE'S OWN SCAN BESIDE THE TAKE BEFORE IT (lidar-take-to-take.ts). Every set opens its
    // own camera and scans the floor afresh, so this is the comparison the second look was for.
    previousTake: firstScan ? floorScanAgainstPreviousTake(firstScan.cameraHeightM) : null,
    // THE SECOND LOOK AT THE FLOOR (2026-12-22), on a later take of one open camera: what it found
    // and the distance it would have given, beside the first look's. Recorded, never voting.
    recheck: again
      ? {
          scan: again.scan ?? null,
          unavailableBecause: again.unavailableBecause,
          lensHeightOverFirst: again.lensHeightOverFirst != null ? round3(again.lensHeightOverFirst) : null,
          distanceM: again.distanceM != null ? round3(again.distanceM) : null,
          distanceOverFirst: again.distanceOverFirst != null ? round3(again.distanceOverFirst) : null,
          feetSpotAnkleDepthM: again.feetSpot ? round3(again.feetSpot.ankleDepthM) : null,
          sceneGrid: storedGrid(again.sceneGrid),
        }
      : firstScan
        ? // No second look ran, and the record says why instead of being absent: this take's scan
          // was the first of its camera, so there was nothing earlier in this camera to look beside.
          { scan: null, unavailableBecause: FIRST_SCAN_OF_THIS_CAMERA, lensHeightOverFirst: null, distanceM: null, distanceOverFirst: null, feetSpotAnkleDepthM: null, sceneGrid: null }
        : null,
    sceneDistanceM: ruler.scene ? round3(ruler.scene.distanceM) : null,
    sceneMedianInWindowM: ruler.scene ? round3(ruler.scene.medianInWindowM) : null,
    sceneCellsUsed: ruler.scene?.cellsUsed ?? null,
    floorRefusedBecause: ruler.floorRefusedBecause ?? null,
    // The floor's depth at the place the feet stand, read straight off the depth picture
    // (lidarFloorDepthAtFeet): held beside `distanceM` on every take. Recorded, never voting.
    feetSpotFloorDepthM: ruler.feetSpot ? round3(ruler.feetSpot.floorDepthM) : null,
    feetSpotAnkleDepthM: ruler.feetSpot ? round3(ruler.feetSpot.ankleDepthM) : null,
    feetSpotCellsUsed: ruler.feetSpot?.cellsUsed ?? null,
    // THE DEPTH PICTURE ITSELF, numbers only (2026-12-22). Until now a take kept three numbers
    // read off it and threw the picture away, so no new way of reading it could be tried on a take
    // already filmed. About 770 depths to the centimetre.
    sceneGrid: storedGrid(ruler.sceneGrid),
  };
}
type SceneGrid = { cols: number; rows: number; depthsM: number[]; tanHalfAcross: number; tanHalfDown: number; frames: number };
/** The depth picture as it is stored: depths to the centimetre, and only a picture that is the size it says it is. */
function storedGrid(grid: SceneGrid | null | undefined): SceneGrid | null {
  if (!grid || !(grid.cols > 0 && grid.rows > 0) || grid.depthsM.length !== grid.cols * grid.rows || grid.depthsM.length > MAX_SCENE_CELLS) return null;
  return {
    cols: grid.cols,
    rows: grid.rows,
    depthsM: grid.depthsM.map((z) => (Number.isFinite(z) && z > 0 ? Math.round(z * CENTIMETRES) / CENTIMETRES : 0)),
    tanHalfAcross: grid.tanHalfAcross,
    tanHalfDown: grid.tanHalfDown,
    frames: grid.frames,
  };
}
const CENTIMETRES = 100;
/** Larger than any grid the phone sends (24 by 32); a picture past it is not stored. */
const MAX_SCENE_CELLS = 2000;

/** Which lens height gave the distance, and what the athlete's standing height says it is, for the
 *  `calibration.lidarFloor` block (lensHeightFromStanding in lidar-floor-ruler.ts). */
export function lensRecord(
  reading: { lensHeightFrom?: string; lensHeightFromStandingM?: number | null; scanOverStandingRatio?: number | null } | null | undefined,
) {
  return {
    lensHeightFrom: reading?.lensHeightFrom ?? null,
    lensHeightFromStandingM: reading?.lensHeightFromStandingM != null ? round3(reading.lensHeightFromStandingM) : null,
    scanOverStandingRatio: reading?.scanOverStandingRatio != null ? round3(reading.scanOverStandingRatio) : null,
  };
}

/** The second floor look the phone sent with this take, as the floor ruler takes it; null when the
 *  take's floor reading was its own first look. */
export function lidarRecheckOf(
  recording:
    | {
        lidarRecheck?: { cameraHeightM: number; floorShare: number; spreadM: number; frames: number };
        lidarRecheckUnavailableBecause?: string;
        lidarRecheckScene?: SceneGrid;
      }
    | null
    | undefined,
) {
  if (!recording || (!recording.lidarRecheck && !recording.lidarRecheckUnavailableBecause && !recording.lidarRecheckScene)) return null;
  return {
    scan: recording.lidarRecheck ?? null,
    scene: recording.lidarRecheckScene ?? null,
    unavailableBecause: recording.lidarRecheckUnavailableBecause ?? null,
  };
}
