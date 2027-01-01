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

/** How a take's LiDAR reading got from the floor to the hands. A version is a correction for ONE
 *  of these and is never applied to another. */
export type LidarReadAt = "feet" | "over_the_feet" | "pose_depth" | "feet_depth" | "scene";

/** The kind of a reading, from the fields lidar-floor-ruler.ts puts on it. */
export function lidarReadAtOf(reading: { handsDistanceFrom?: "over_the_feet" | "pose_depth" | null; lensHeightFrom?: string | null; anchoredOn?: string | null }): LidarReadAt {
  // A reading taken from the scene's depth, with no floor under it (round forty-seven, 2026-12-29:
  // four left-arm rows read the scene at 0.46 to 0.71m), is not a reading at the feet. It was
  // named "feet" until then, so a version learned from feet readings would have been applied to
  // it and it would have taught that version. No version on record was learned from either kind.
  if (reading.anchoredOn === "scene") return "scene";
  // A reading whose distance is LiDAR's own depth at the feet (round forty-six, 2026-12-28) is a
  // different instrument from the lens-height geometry every version on record was learned from,
  // so none of them is applied to it.
  if (reading.lensHeightFrom === "feet_depth") return "feet_depth";
  return reading.handsDistanceFrom ?? "feet";
}

/* THE LENS A READING WAS TAKEN THROUGH (2026-12-21). The camera opened on 0.5x from 2026-11-24 to
 * 2026-12-17 and on 1x since, and LiDAR's habitual error is not the same through both: on the
 * dumbbell press it read 22-32% under the OVR's scale on the four 0.5x takes and 9-21% under on
 * the five 1x takes of 2026-12-18, so the correction learned at 0.5x over-corrected every 1x take
 * (range +13.1, +13.0, -0.5, +8.5, +15.8%). A version says which lens it was learned through. A
 * reading takes the version learned through its own lens when the lift has one, and the lift's
 * other version when it has none (the bench's 0.5x version still brings its 1x readings closer
 * to the plate's own scale on four of the five 12-18 sets, so it is not withheld). */
export type LidarLens = "wide" | "ultraWide";

/** The wide lens reads 73.3 degrees across and the ultra-wide 106.2 on the calibration phone. */
const ULTRA_WIDE_FROM_FOV_DEG = 90;

export function lidarLensOf(fovDeg: number | null | undefined): LidarLens | null {
  if (fovDeg == null || !(fovDeg > 0)) return null;
  return fovDeg >= ULTRA_WIDE_FROM_FOV_DEG ? "ultraWide" : "wide";
}

export type LidarVersion = {
  id: string;
  exercise: string;
  date: string;
  /** The lens its takes were filmed through. Absent on nothing on record. */
  lens?: LidarLens;
  /* THE KIND OF READING THIS WAS LEARNED FROM (round thirty-six, 2026-12-08). The single-arm row's
   * first version was learned on readings carried to the hand by the 3D pose, which read 32-50%
   * low, so it multiplies LiDAR by 1.72. On 12-08 the pose gave no carry on either row take, the
   * reading stayed at the feet, the version was applied anyway, and both takes shipped a scale
   * about 1.8x too big (the right arm read 94cm a rep against the OVR's 49). A version with a
   * kind applies only to a reading of that kind. Absent on nothing on record. */
  readAt?: LidarReadAt;
  biasFraction: number;
  uncertaintyFloor: number;
  evidence: { takes: number; meanAbsErrorPctBefore: number; heldOutMeanAbsErrorPct: number; allInMeanAbsErrorPct: number };
};

export const LIDAR_VERSIONS: readonly LidarVersion[] = (versionsOnRecord as { versions: LidarVersion[] }).versions;

export function learnedLidarFor(
  exercise: string | null | undefined,
  versions: readonly LidarVersion[] = LIDAR_VERSIONS,
  readAt?: LidarReadAt | null,
  lens?: LidarLens | null,
): LidarVersion | null {
  if (!exercise) return null;
  // With no kind given (a ledger row sealed before kinds were recorded) the lift's newest version
  // answers, as it always did. With one, only a version learned from that kind of reading.
  const mine = versions.filter((v) => v.exercise === exercise && (readAt == null || v.readAt == null || v.readAt === readAt));
  // The version learned through this reading's lens first; the lift's newest otherwise.
  const throughThisLens = lens == null ? [] : mine.filter((v) => v.lens === lens);
  const pool = throughThisLens.length > 0 ? throughThisLens : mine;
  return pool[pool.length - 1] ?? null;
}

/** LiDAR's reading with the lift's learned version applied, and what it was before. */
export function applyLearnedLidar(
  reading: { scale: number; uncertaintyFraction: number },
  exercise: string | null | undefined,
  versions: readonly LidarVersion[] = LIDAR_VERSIONS,
  readAt?: LidarReadAt | null,
  lens?: LidarLens | null,
): { scale: number; uncertaintyFraction: number; learnedVersion: string | null; scaleBeforeLearning: number | null } {
  const v = learnedLidarFor(exercise, versions, readAt, lens);
  if (!v) return { ...reading, learnedVersion: null, scaleBeforeLearning: null };
  return {
    scale: reading.scale / (1 + v.biasFraction),
    uncertaintyFraction: Math.max(reading.uncertaintyFraction, v.uncertaintyFloor),
    learnedVersion: v.id,
    scaleBeforeLearning: reading.scale,
  };
}
