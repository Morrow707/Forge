/**
 * THE BAD-LIDAR STRESS TEST (2026-12-29).
 *
 * On 2026-12-28 LiDAR read the athlete 1.55 to 4.16m away where he stood about 2.8m away, it led
 * the scale, and the squat saved -25% to +16% on a day that should have started near 2%. Nothing
 * had ever asked "what does each lift read when LiDAR is wrong?" before a filming day.
 *
 * This asks it. Every sensor-paired take that carries a LiDAR reading is replayed through today's
 * rules with that reading pushed 30% long and 30% short, with its own depth-at-the-feet check
 * taken away (the worst case: a take where that check was not recorded). A lift whose takes move
 * far under the push has no working guard against a bad floor scan. Pure: rows in, numbers out.
 */
import type { LedgerRow } from "@shared/accuracy-ledger";
import { errorPctFor } from "./ledger-replay";

export const LIDAR_STRESS_PUSH = 0.3;
const HUNDREDTHS = 100;
const round2 = (v: number) => Math.round(v * HUNDREDTHS) / HUNDREDTHS;
const meanAbs = (xs: number[]) => (xs.length ? xs.reduce((sum, x) => sum + Math.abs(x), 0) / xs.length : 0);

/** The row with its LiDAR reading multiplied by `factor` and no depth-at-the-feet check. */
export function rowWithLidarPushed(row: LedgerRow, factor: number): LedgerRow {
  return {
    ...row,
    candidates: row.candidates.map((c) => (c.source === "lidar" ? { ...c, scaleX1000: c.scaleX1000 * factor } : c)),
    lidarFeetDepthOverDistance: undefined,
  } as LedgerRow;
}

export type LidarStress = {
  sets: number;
  /** Average distance from the sensor today, and with LiDAR pushed long and short (per cent). */
  today: number;
  pushedLong: number;
  pushedShort: number;
  /** The furthest any one take moved under either push (percentage points). */
  worstMove: number;
};

/** Per lift, over the takes that carry a LiDAR reading which votes today. */
export function lidarStressByLift(rows: readonly LedgerRow[], push = LIDAR_STRESS_PUSH): Record<string, LidarStress> {
  const withLidar = rows.filter((r) => r.candidates.some((c) => c.source === "lidar") && !r.lidarSceneReadOnTheFeet);
  const lifts = [...new Set(withLidar.map((r) => r.exercise))].sort();
  return Object.fromEntries(
    lifts.map((lift) => {
      const mine = withLidar.filter((r) => r.exercise === lift);
      const today = mine.map((r) => errorPctFor(r));
      const long = mine.map((r) => errorPctFor(rowWithLidarPushed(r, 1 + push)));
      const short = mine.map((r) => errorPctFor(rowWithLidarPushed(r, 1 - push)));
      const base = mine.map((r) => errorPctFor(rowWithLidarPushed(r, 1)));
      const worstMove = Math.max(...mine.map((_, i) => Math.max(Math.abs(long[i] - base[i]), Math.abs(short[i] - base[i]))));
      return [lift, { sets: mine.length, today: round2(meanAbs(today)), pushedLong: round2(meanAbs(long)), pushedShort: round2(meanAbs(short)), worstMove: round2(worstMove) }];
    }),
  );
}
