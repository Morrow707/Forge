/* LIDAR LEARNS BETWEEN TAKES, TAUGHT BY THE OVR.
 *
 * Scott, 2026-12-06: "Can we have media pipe and lidar learn? ... Great let's build that".
 *
 * The sensor measures a distance and that does not change. What learns is how Forge READS it on
 * each lift: LiDAR's habitual error there (the single-arm row reads 32-50% low on every take,
 * because the hand's distance is carried from the feet's) and how much weight it deserves. Every
 * sensor-paired take in shared/accuracy-ledger.ts carries LiDAR's own scale beside the scale the
 * OVR requires, so the teacher is the gold standard (RULE #7), never LiDAR's own confidence.
 *
 * A lift's version holds two numbers: `biasFraction` (LiDAR's scale divided by 1 + this) and
 * `uncertaintyFloor` (LiDAR states at least this). It is adopted only when, replayed through the
 * real scale blend, it brings that lift's takes closer to the OVR on average, both held out (each
 * take predicted from the others) and across all of them. Fewer than three takes: recording.
 * client/src/lib/lidar-learning-score.ts scores; scripts/teach-the-cameras.ts writes the version.
 *
 * NEVER BLOCKS (Rule #1) and LiDAR still leads (CLAUDE.md, 2026-11-30): a version corrects the
 * reading LiDAR brings to the blend and is recorded on the take (`learnedVersion`,
 * `scaleBeforeLearning`); it never removes LiDAR, and overwatch can still step it out. Pure. */

import versionsOnRecord from "./lidar-versions-on-record.json";

export type LidarVersion = {
  id: string;
  exercise: string;
  date: string;
  biasFraction: number;
  uncertaintyFloor: number;
  evidence: { takes: number; meanAbsErrorPctBefore: number; heldOutMeanAbsErrorPct: number; allInMeanAbsErrorPct: number };
};

export const LIDAR_VERSIONS: readonly LidarVersion[] = (versionsOnRecord as { versions: LidarVersion[] }).versions;

export function learnedLidarFor(
  exercise: string | null | undefined,
  versions: readonly LidarVersion[] = LIDAR_VERSIONS,
): LidarVersion | null {
  if (!exercise) return null;
  const mine = versions.filter((v) => v.exercise === exercise);
  return mine[mine.length - 1] ?? null;
}

/** LiDAR's reading with the lift's learned version applied, and what it was before. */
export function applyLearnedLidar(
  reading: { scale: number; uncertaintyFraction: number },
  exercise: string | null | undefined,
  versions: readonly LidarVersion[] = LIDAR_VERSIONS,
): { scale: number; uncertaintyFraction: number; learnedVersion: string | null; scaleBeforeLearning: number | null } {
  const v = learnedLidarFor(exercise, versions);
  if (!v) return { ...reading, learnedVersion: null, scaleBeforeLearning: null };
  return {
    scale: reading.scale / (1 + v.biasFraction),
    uncertaintyFraction: Math.max(reading.uncertaintyFraction, v.uncertaintyFloor),
    learnedVersion: v.id,
    scaleBeforeLearning: reading.scale,
  };
}
