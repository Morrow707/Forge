/**
 * THE LEVEL CHECK: LiDAR's OWN FLOOR AGAINST THE PHONE'S LEVEL READING.
 *
 * Scott, 2027-01-02: "can lidar not tell depth because lidar can't tell if we're level?"
 *
 * The floor ruler turns the lens's height and the phone's tilt into a distance, and the tilt comes
 * from the phone's motion sensor (cameraPitchDeg), never from LiDAR. The depth picture saved with
 * each take (lidarFloor.sceneGrid) holds a second answer that owes nothing to that sensor: the
 * floor is the largest flat surface under the lens, and a flat surface fitted to the depth cells
 * gives both which way is down and how high the lens sits.
 *
 * Measured on the 52 takes that carry a depth picture: on 2026-12-22 the two agree within 0.3 to
 * 2.2 degrees on all twenty; on 2026-12-28 and 2026-12-29 the sensor reads 15 to 32 degrees away
 * from the floor on all thirty-two (28 to 30 on most), and a frame of the 12-28 squat clip shows
 * the floor is the one that is right. The floor scan's lens height on those days (0.49 to 0.81 m
 * where the floor says 1.35 to 1.57) is that wrong tilt carried through.
 *
 * This RECORDS ONLY (calibration.lidarFloor.levelCheck). It moves no number and refuses nothing.
 *
 * How the fit works: for a flat surface, one over the depth is a straight-line function of where
 * the cell sits in the picture (1/z = a*u + b*v + c), so the fit is linear. Candidates come from
 * three cells at a time; the one most cells agree with is refitted on its own cells.
 */
import type { AvLidarScene } from "./native-av-preview";

const HALF = 0.5;
const TWO = 2;
const THREE = 3;
const DEGREES_IN_HALF_TURN = 180;
const RAD_TO_DEG = DEGREES_IN_HALF_TURN / Math.PI;
/** Depth cells nearer or farther than this are not read (LiDAR's useful range). */
const MIN_DEPTH_M = 0.3;
const MAX_DEPTH_M = 8;
const MIN_CELLS = 12;
/** The floor lies under the lens: its down direction is within this of the picture's own down. */
const MAX_FLOOR_FROM_PICTURE_DOWN_DEG = 50;
const MIN_LENS_HEIGHT_M = 0.02;
const MAX_LENS_HEIGHT_M = 3;
/** A cell is on the surface when its depth is within this share of the surface's. */
const ON_SURFACE_BAND = 0.03;
const CANDIDATES = 600;
const REFITS = 3;
const MIN_CELLS_ON_FLOOR = 8;
/** The fit is a floor worth comparing when it holds this share of the picture and fits this well. */
export const LEVEL_CHECK_MIN_CELL_SHARE = 0.15;
export const LEVEL_CHECK_MAX_RESIDUAL = 0.01;
/** Past this the sensor and the floor are telling different stories about the phone's tilt. On
 *  2026-12-22 the largest gap was 2.2 degrees; on 12-28 and 12-29 the smallest was 15. */
export const LEVEL_AGREES_WITHIN_DEG = 5;
// A fixed sequence, so one depth picture always gives one answer (Numerical Recipes' constants).
const LCG_MULTIPLIER = 1664525;
const LCG_INCREMENT = 1013904223;
const LCG_MODULUS = 4294967296;
const LCG_SEED = 7;
const ROUND_TO = 1000;

type Cell = { u: number; v: number; inv: number };
type Line = { a: number; b: number; c: number };

export type LidarFloorLevel = {
  /** The lens's tilt by the floor: positive looks down, the phone's own convention. */
  pitchDeg: number;
  rollDeg: number;
  lensHeightM: number;
  cellsOnFloor: number;
  /** The share of the whole depth picture that lies on the fitted floor. */
  cellShare: number;
  /** The middle miss of the floor's cells, as a share of their depth: a flat floor is ~0.003. */
  residual: number;
};

export type LidarLevelCheck = LidarFloorLevel & {
  sensorPitchDeg: number | null;
  sensorRollDeg: number | null;
  /** Floor minus sensor. */
  pitchDifferenceDeg: number | null;
  rollDifferenceDeg: number | null;
  /** The fit holds enough of the picture, flat enough, to be compared. */
  floorIsClear: boolean;
  /** Null when there is nothing to compare; false when a clear floor sits past the line. */
  agrees: boolean | null;
  /**
   * The extra pull, in g, the phone's motion sensor would need along its screen axis (out of
   * the screen) for its reading to come from the floor's tilt. About 0 on a sound reading.
   * 2026-12-28 and 12-29: 0.49 to 0.53 on 25 of 31 takes at two different camera angles, which
   * is one fixed offset in the phone's sensor and not a tilt of the phone. Null when the floor
   * is not clear or the sensor gave no reading.
   */
  sensorOffsetAlongScreenAxisG: number | null;
};

/**
 * Gravity as the phone's motion sensor reports it, in the phone's own frame, from a pitch and a
 * roll: x right, y up the screen, z out of the screen. The phone's pitch is -asin(z) and its
 * roll atan2(x, -y), so this is those two undone.
 */
function gravityInPhoneFrame(pitchDeg: number, rollDeg: number): [number, number, number] {
  const pitch = (pitchDeg * Math.PI) / 180;
  const roll = (rollDeg * Math.PI) / 180;
  return [Math.sin(roll) * Math.cos(pitch), -Math.cos(roll) * Math.cos(pitch), -Math.sin(pitch)];
}

/**
 * What has to be added along the screen axis to the floor's gravity to get the sensor's
 * direction. The sensor's reading is a direction only, so its length is taken from the two axes
 * an offset along the screen axis leaves alone.
 */
export function sensorOffsetAlongScreenAxis(
  floor: { pitchDeg: number; rollDeg: number },
  sensor: { pitchDeg: number; rollDeg: number },
): number | null {
  const truth = gravityInPhoneFrame(floor.pitchDeg, floor.rollDeg);
  const read = gravityInPhoneFrame(sensor.pitchDeg, sensor.rollDeg);
  const inScreenPlane = read[0] * read[0] + read[1] * read[1];
  if (inScreenPlane < 1e-6) return null;
  const length = (truth[0] * read[0] + truth[1] * read[1]) / inScreenPlane;
  if (!Number.isFinite(length) || length <= 0) return null;
  return Math.round((length * read[2] - truth[2]) * 1000) / 1000;
}

function round(value: number): number {
  return Math.round(value * ROUND_TO) / ROUND_TO;
}

function cellsOf(scene: AvLidarScene): Cell[] {
  return scene.depthsM
    .map((z, i) => {
      if (!Number.isFinite(z) || z < MIN_DEPTH_M || z > MAX_DEPTH_M) return null;
      const col = i % scene.cols;
      const row = Math.floor(i / scene.cols);
      return {
        u: (((col + HALF) / scene.cols) * TWO - 1) * scene.tanHalfAcross,
        v: (((row + HALF) / scene.rows) * TWO - 1) * scene.tanHalfDown,
        inv: 1 / z,
      };
    })
    .filter((cell): cell is Cell => cell != null);
}

function det3(m: number[][]): number {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

/** Solves the three-by-three system by Cramer's rule; null when the three rows do not pin it. */
function solve3(m: number[][], y: number[]): Line | null {
  const d = det3(m);
  if (!Number.isFinite(d) || Math.abs(d) < Number.EPSILON) return null;
  const swapped = (col: number) => m.map((row, r) => row.map((value, c) => (c === col ? y[r] : value)));
  return { a: det3(swapped(0)) / d, b: det3(swapped(1)) / d, c: det3(swapped(TWO)) / d };
}

function through(cells: Cell[]): Line | null {
  return solve3(
    cells.map((k) => [k.u, k.v, 1]),
    cells.map((k) => k.inv),
  );
}

/** The least-squares line through many cells (the normal equations, three unknowns). */
function bestLine(cells: Cell[]): Line | null {
  const sums = cells.reduce(
    (s, k) => ({
      uu: s.uu + k.u * k.u,
      uv: s.uv + k.u * k.v,
      u: s.u + k.u,
      vv: s.vv + k.v * k.v,
      v: s.v + k.v,
      n: s.n + 1,
      ui: s.ui + k.u * k.inv,
      vi: s.vi + k.v * k.inv,
      i: s.i + k.inv,
    }),
    { uu: 0, uv: 0, u: 0, vv: 0, v: 0, n: 0, ui: 0, vi: 0, i: 0 },
  );
  return solve3(
    [
      [sums.uu, sums.uv, sums.u],
      [sums.uv, sums.vv, sums.v],
      [sums.u, sums.v, sums.n],
    ],
    [sums.ui, sums.vi, sums.i],
  );
}

function miss(line: Line, cell: Cell): number {
  return Math.abs(line.a * cell.u + line.b * cell.v + line.c - cell.inv) / cell.inv;
}

function onSurface(line: Line, cells: Cell[]): Cell[] {
  return cells.filter((cell) => miss(line, cell) < ON_SURFACE_BAND);
}

/** A surface that could be the floor: under the lens, and at a height a lens can sit at. */
function couldBeFloor(line: Line): boolean {
  const length = Math.hypot(line.a, line.b, line.c);
  if (!(length > 0)) return false;
  const height = 1 / length;
  const downness = line.b / length;
  return downness >= Math.cos(MAX_FLOOR_FROM_PICTURE_DOWN_DEG / RAD_TO_DEG) && height >= MIN_LENS_HEIGHT_M && height <= MAX_LENS_HEIGHT_M;
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / TWO);
  return sorted.length % TWO === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * HALF;
}

/** The floor LiDAR's own depth picture shows, with no help from the phone's level reading. */
export function lidarFloorLevel(scene: AvLidarScene | null | undefined): LidarFloorLevel | null {
  if (!scene || !(scene.cols > 0 && scene.rows > 0) || scene.depthsM.length !== scene.cols * scene.rows) return null;
  if (!(scene.tanHalfAcross > 0 && scene.tanHalfDown > 0)) return null;
  const cells = cellsOf(scene);
  if (cells.length < MIN_CELLS) return null;
  // Three cells at a time, from a fixed sequence.
  const picks = Array.from({ length: CANDIDATES * THREE }).reduce<{ state: number; at: number[] }>(
    (run) => {
      const state = (run.state * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
      return { state, at: [...run.at, Math.floor((state / LCG_MODULUS) * cells.length)] };
    },
    { state: LCG_SEED, at: [] },
  ).at;
  const best = Array.from({ length: CANDIDATES }).reduce<{ count: number; line: Line | null }>(
    (top, _unused, i) => {
      const three = [picks[i * THREE], picks[i * THREE + 1], picks[i * THREE + TWO]];
      if (new Set(three).size < THREE) return top;
      const line = through(three.map((at) => cells[at]));
      if (!line || !couldBeFloor(line)) return top;
      const count = onSurface(line, cells).length;
      return count > top.count ? { count, line } : top;
    },
    { count: 0, line: null },
  );
  if (!best.line || best.count < MIN_CELLS_ON_FLOOR) return null;
  const line = Array.from({ length: REFITS }).reduce<Line>((current) => bestLine(onSurface(current, cells)) ?? current, best.line);
  const floor = onSurface(line, cells);
  const length = Math.hypot(line.a, line.b, line.c);
  if (floor.length < MIN_CELLS_ON_FLOOR || !(length > 0) || !couldBeFloor(line)) return null;
  return {
    pitchDeg: round(Math.asin(Math.max(-1, Math.min(1, line.c / length))) * RAD_TO_DEG),
    rollDeg: round(Math.atan2(line.a, line.b) * RAD_TO_DEG),
    lensHeightM: round(1 / length),
    cellsOnFloor: floor.length,
    cellShare: round(floor.length / scene.depthsM.length),
    residual: round(median(floor.map((cell) => miss(line, cell)).sort((x, y) => x - y))),
  };
}

/** The floor's answer beside the sensor's. Records only. */
export function lidarLevelCheck(input: {
  scene: AvLidarScene | null | undefined;
  cameraPitchDeg: number | null | undefined;
  cameraRollDeg: number | null | undefined;
}): LidarLevelCheck | null {
  const floor = lidarFloorLevel(input.scene);
  if (!floor) return null;
  const sensorPitchDeg = typeof input.cameraPitchDeg === "number" && Number.isFinite(input.cameraPitchDeg) ? input.cameraPitchDeg : null;
  const sensorRollDeg = typeof input.cameraRollDeg === "number" && Number.isFinite(input.cameraRollDeg) ? input.cameraRollDeg : null;
  const pitchDifferenceDeg = sensorPitchDeg == null ? null : round(floor.pitchDeg - sensorPitchDeg);
  const rollDifferenceDeg = sensorRollDeg == null ? null : round(floor.rollDeg - sensorRollDeg);
  const floorIsClear = floor.cellShare >= LEVEL_CHECK_MIN_CELL_SHARE && floor.residual <= LEVEL_CHECK_MAX_RESIDUAL;
  const comparable = floorIsClear && pitchDifferenceDeg != null;
  return {
    ...floor,
    sensorPitchDeg,
    sensorRollDeg,
    pitchDifferenceDeg,
    rollDifferenceDeg,
    floorIsClear,
    agrees: comparable ? Math.abs(pitchDifferenceDeg) <= LEVEL_AGREES_WITHIN_DEG : null,
    sensorOffsetAlongScreenAxisG:
      floorIsClear && sensorPitchDeg != null
        ? sensorOffsetAlongScreenAxis(floor, { pitchDeg: sensorPitchDeg, rollDeg: sensorRollDeg ?? 0 })
        : null,
  };
}
