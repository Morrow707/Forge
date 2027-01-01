/* Scores a learned LiDAR version against the OVR, per lift, through the ledger's own replay of the
 * scale blend. See shared/lidar-learning.ts for what is learned and why. Read by a test and
 * scripts/teach-the-cameras.ts, never by a page. */
import { ACCURACY_LEDGER, lidarLensOfRow, sensorScaleX1000, type LedgerRow } from "@shared/accuracy-ledger";
import { learnedLidarFor, type LidarLens, type LidarReadAt, type LidarVersion } from "@shared/lidar-learning";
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
  /** The kind of reading these takes carry; a version written from them is for that kind only. */
  readAt?: LidarReadAt | null;
  /** The lens these takes were filmed through; a version written from them says so. */
  lens?: LidarLens | null;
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
  return errorWith(row, learnedLidarFor(row.exercise, versions, row.lidarReadAt, lidarLensOfRow(row)));
}

/* A VERSION IS LEARNED FROM ONE KIND OF READING (round thirty-six, 2026-12-08). The kind a lift is
 * read by NOW is its newest row's; a row sealed before kinds were recorded takes the kind of the
 * lift's version on record, which was learned from exactly those rows. Rows of another kind are
 * left out, so the row's readings carried to the hand by the 3D pose can never again teach a
 * correction that is then applied to a reading taken at the feet. */
function kindOf(row: LedgerRow, versions: readonly LidarVersion[] | undefined): LidarReadAt | null {
  return row.lidarReadAt ?? learnedLidarFor(row.exercise, versions)?.readAt ?? null;
}
function rowsOfTheCurrentKind(mine: LedgerRow[], versions: readonly LidarVersion[] | undefined): { rows: LedgerRow[]; readAt: LidarReadAt | null; lens: LidarLens | null } {
  // A scene reading is the room's depth, not a habit of the instrument at the athlete (round
  // forty-seven): it teaches nothing and is not the lift's current kind.
  mine = mine.filter((r) => r.lidarReadAt !== "scene");
  const newest = [...mine].sort((a, b) => a.date.localeCompare(b.date))[mine.length - 1];
  const readAt = newest ? kindOf(newest, versions) : null;
  // AND ONE LENS (2026-12-21): the lift is read through its newest row's lens now, and a take
  // filmed through the other lens teaches a different error (shared/lidar-learning.ts, LidarLens).
  const lens = newest ? lidarLensOfRow(newest) : null;
  // A row with no kind recorded and no version to take one from is kept: its kind is unknown, not
  // different (the bench's takes before 2026-12-08).
  const sameKind = (r: LedgerRow) => { const kind = kindOf(r, versions); return readAt == null || kind == null || kind === readAt; };
  return { rows: mine.filter((r) => sameKind(r) && lidarLensOfRow(r) === lens), readAt, lens };
}

export function lidarLearnings(rows: readonly LedgerRow[] = ACCURACY_LEDGER, versions?: readonly LidarVersion[]): LidarLearning[] {
  const withLidar = lidarRows(rows);
  const exercises = [...new Set(withLidar.map((r) => r.exercise))].sort();
  return exercises.map((exercise) => {
    const { rows: mine, readAt, lens } = rowsOfTheCurrentKind(withLidar.filter((r) => r.exercise === exercise), versions);
    if (mine.length < MIN_TAKES) {
      return {
        exercise,
        takes: mine.length,
        status: "recording" as const,
        why: `${mine.length} take(s) with a LiDAR reading${readAt ? ` read ${readAt}` : ""} beside the OVR; ${MIN_TAKES} needed`,
        proposed: null,
        evidence: null,
        readAt,
        lens,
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
      readAt,
      lens,
    };
  });
}

const SLUG_SEPARATOR = "-";
export function nextLidarVersion(l: LidarLearning, date: string, versions: readonly LidarVersion[]): LidarVersion | null {
  if (l.status !== "adopt" || !l.proposed || !l.evidence) return null;
  const current = learnedLidarFor(l.exercise, versions, l.readAt, l.lens);
  if (current && current.biasFraction === l.proposed.biasFraction && current.uncertaintyFloor === l.proposed.uncertaintyFloor) return null;
  const n = versions.filter((v) => v.exercise === l.exercise).length + 1;
  const slug = l.exercise.toLowerCase().split(" ").filter(Boolean).join(SLUG_SEPARATOR);
  return { id: `lidar-${slug}-v${n}`, exercise: l.exercise, date, ...(l.lens ? { lens: l.lens } : {}), ...(l.readAt ? { readAt: l.readAt } : {}), ...l.proposed, evidence: l.evidence };
}
