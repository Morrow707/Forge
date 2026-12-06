/* Scores a learned LiDAR version against the OVR, per lift, through the ledger's own replay of the
 * scale blend. See shared/lidar-learning.ts for what is learned and why. Read by a test and
 * scripts/teach-the-cameras.ts, never by a page. */
import { ACCURACY_LEDGER, sensorScaleX1000, type LedgerRow } from "@shared/accuracy-ledger";
import { learnedLidarFor, type LidarVersion } from "@shared/lidar-learning";
import { errorPctFor, learnedLidarRow } from "./ledger-replay";
import { LIDAR_FLOOR_RULER_UNCERTAINTY } from "./lidar-floor-ruler";

const MIN_TAKES = 3;
const DECIMALS = 100;
const round2 = (n: number) => Math.round(n * DECIMALS) / DECIMALS;
const BIAS_DECIMALS = 10000;
const round4 = (n: number) => Math.round(n * BIAS_DECIMALS) / BIAS_DECIMALS;
const HALF = 0.5;

export type LidarLearning = {
  exercise: string;
  takes: number;
  status: "recording" | "hold" | "adopt";
  why: string;
  proposed: Pick<LidarVersion, "biasFraction" | "uncertaintyFloor"> | null;
  evidence: LidarVersion["evidence"] | null;
};

const lidarOf = (row: LedgerRow) => row.candidates.find((c) => c.source === "lidar");

/** The ledger rows that carry a LiDAR reading. */
export function lidarRows(rows: readonly LedgerRow[] = ACCURACY_LEDGER): LedgerRow[] {
  return rows.filter((r) => lidarOf(r) != null && r.uncertaintiesAsFilmed.lidar != null);
}

/** LiDAR's own error against the scale the OVR requires, as a fraction (+0.1 = 10% high). */
export function lidarErrorFraction(row: LedgerRow): number {
  const lidar = lidarOf(row);
  if (!lidar) throw new Error(`${row.id}: no LiDAR candidate`);
  return lidar.scaleX1000 / sensorScaleX1000(row) - 1;
}

/** The row as the blend would have seen it with a learned LiDAR correction applied. */
export const withLearnedLidar = learnedLidarRow;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * HALF)];
}

/** LiDAR's correction learned from these rows: its median error, and the spread left after it. */
export function learnLidar(rows: LedgerRow[]): Pick<LidarVersion, "biasFraction" | "uncertaintyFloor"> {
  const errors = rows.map(lidarErrorFraction);
  const bias = median(errors);
  const residual = errors.map((e) => (1 + e) / (1 + bias) - 1);
  const rms = Math.sqrt(residual.reduce((s, r) => s + r * r, 0) / residual.length);
  return { biasFraction: round4(bias), uncertaintyFloor: round4(Math.max(LIDAR_FLOOR_RULER_UNCERTAINTY, rms)) };
}

const meanAbs = (xs: number[]) => xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length;

const OWN_CORRECTION = { applyLearnedLidar: false } as const;
/** The error with a given correction (or none) and NOT the version on record, so nothing doubles. */
const errorWith = (row: LedgerRow, v: Pick<LidarVersion, "biasFraction" | "uncertaintyFloor"> | null) =>
  errorPctFor(v ? withLearnedLidar(row, v) : row, {}, OWN_CORRECTION);

/** The live pipeline's error on a row, with the lift's current learned version applied if any. */
function currentErrorPct(row: LedgerRow, versions?: readonly LidarVersion[]): number {
  return errorWith(row, learnedLidarFor(row.exercise, versions));
}

export function lidarLearnings(rows: readonly LedgerRow[] = ACCURACY_LEDGER, versions?: readonly LidarVersion[]): LidarLearning[] {
  const withLidar = lidarRows(rows);
  const exercises = [...new Set(withLidar.map((r) => r.exercise))].sort();
  return exercises.map((exercise) => {
    const mine = withLidar.filter((r) => r.exercise === exercise);
    if (mine.length < MIN_TAKES) {
      return {
        exercise,
        takes: mine.length,
        status: "recording" as const,
        why: `${mine.length} take(s) with a LiDAR reading beside the OVR; ${MIN_TAKES} needed`,
        proposed: null,
        evidence: null,
      };
    }
    const before = meanAbs(mine.map((r) => currentErrorPct(r, versions)));
    const heldOut = meanAbs(mine.map((r) => errorWith(r, learnLidar(mine.filter((o) => o !== r)))));
    const proposed = learnLidar(mine);
    const allIn = meanAbs(mine.map((r) => errorWith(r, proposed)));
    const evidence = {
      takes: mine.length,
      meanAbsErrorPctBefore: round2(before),
      heldOutMeanAbsErrorPct: round2(heldOut),
      allInMeanAbsErrorPct: round2(allIn),
    };
    const earns = heldOut < before && allIn < before;
    return {
      exercise,
      takes: mine.length,
      status: earns ? ("adopt" as const) : ("hold" as const),
      why: earns
        ? `against the OVR: ${evidence.meanAbsErrorPctBefore}% now, ${evidence.heldOutMeanAbsErrorPct}% held out, ${evidence.allInMeanAbsErrorPct}% across all`
        : `does not earn it: ${evidence.meanAbsErrorPctBefore}% now, ${evidence.heldOutMeanAbsErrorPct}% held out, ${evidence.allInMeanAbsErrorPct}% across all`,
      proposed,
      evidence,
    };
  });
}

const SLUG_SEPARATOR = "-";
export function nextLidarVersion(l: LidarLearning, date: string, versions: readonly LidarVersion[]): LidarVersion | null {
  if (l.status !== "adopt" || !l.proposed || !l.evidence) return null;
  const current = learnedLidarFor(l.exercise, versions);
  if (current && current.biasFraction === l.proposed.biasFraction && current.uncertaintyFloor === l.proposed.uncertaintyFloor) return null;
  const n = versions.filter((v) => v.exercise === l.exercise).length + 1;
  const slug = l.exercise.toLowerCase().split(" ").filter(Boolean).join(SLUG_SEPARATOR);
  return { id: `lidar-${slug}-v${n}`, exercise: l.exercise, date, ...l.proposed, evidence: l.evidence };
}
