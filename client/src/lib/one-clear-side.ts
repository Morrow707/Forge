import {
  HANDS_UNEVEN_REP_SPREAD,
  PLATE_TRACK_MIN_OFFSET_FRAMES,
  PLATE_TRACK_MIN_SHARE,
  type TrackedPoint,
} from "./bar-tracking";

/** ONE CLEAR SIDE IS ENOUGH, FOR EVERY JOINT PAIR (Scott, 2026-12-18: "It should be done for every
 *  body part for every lift, one wrist, elbow, shoulder, hip, knee, ankle, foot, everything. Kids
 *  might be walking around the athlete or the athlete might be moving").
 *
 *  The bar's wrists got this first (chooseBarTrack / sideTrackPoints in bar-tracking.ts). This is
 *  the same overwatch choice for any tracker that reads its reps off the midpoint of a left/right
 *  pair (the jump's ankles, the kettlebell's wrists): each trace point carries each side's own
 *  height (`leftY` / `rightY`, same units and origin as `y`), and when the combined reps are uneven
 *  the set is also read from each side alone, moved onto the midpoint by the median offset where
 *  both were seen. A side track is kept only when it finds the athlete's logged count, its own reps
 *  are steady, and they are more alike than the combined reps. Nothing is refused (Rule #1): the
 *  combined read always stands unless a side read is strictly steadier, and a trace without the
 *  per-side record is read exactly as before.
 *
 *  WITH NO LOGGED COUNT THIS RECORDS ONLY. The combined track's own count is not a safe target: on
 *  a replayed 12-17 box jump with one ankle misread, the misread added phantom jumps to the
 *  combined read, so the clear ankle (5 steady jumps) missed that count and the misread ankle,
 *  which matched it, would have been chosen. The count has to come from the athlete. */
export const JOINT_PAIR_UNEVEN_REP_SPREAD = HANDS_UNEVEN_REP_SPREAD;

export type PairSide = "left" | "right";

/** The set read from one side alone, or null when the trace does not carry enough of that side
 *  (or not enough frames with both, to know the offset onto the midpoint). */
export function pairSideTrack(points: TrackedPoint[], side: PairSide): { points: TrackedPoint[]; offsetFrames: number } | null {
  const own = (p: TrackedPoint) => (side === "left" ? p.leftY : p.rightY);
  const offsets = points
    .filter((p) => p.leftY != null && p.rightY != null)
    .map((p) => p.y - (own(p) as number))
    .sort((a, b) => a - b);
  const withSide = points.filter((p) => own(p) != null);
  if (offsets.length < PLATE_TRACK_MIN_OFFSET_FRAMES || withSide.length < points.length * PLATE_TRACK_MIN_SHARE) return null;
  const offset = offsets[Math.floor(offsets.length / 2)];
  return { points: withSide.map((p) => ({ ...p, y: (own(p) as number) + offset })), offsetFrames: offsets.length };
}

/** (largest - smallest) / median, the same spread chooseBarTrack reads with repDistanceSpread. */
export function repValueSpread(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return sorted.length > 1 && median > 0 ? (sorted[sorted.length - 1] - sorted[0]) / median : 0;
}

export type JointPairChoice = {
  /** Which joint pair this was read from, e.g. "ankles", "wrists". */
  joint: string;
  chosen: "both" | "left" | "right";
  bothReps: number;
  bothRepSpread: number | null;
  sideReps: { left: number | null; right: number | null };
  sideRepSpread: { left: number | null; right: number | null };
  /** Frames carrying each side's own record, and both at once. */
  framesWithSide: { left: number; right: number; both: number };
};

/** Read the set from the side the camera saw clearly when the two-sided reps are uneven.
 *  `combined` is the read the tracker already made from the midpoint trace; it is never
 *  recomputed, so a trace without the per-side record returns it untouched. `choice` is null when
 *  the trace carried no per-side record at all. */
export function chooseJointPairTrack<M>(
  points: TrackedPoint[],
  combined: M | null,
  summarize: (points: TrackedPoint[]) => M | null,
  repValues: (metrics: M) => number[],
  joint: string,
  loggedReps?: number | null,
): { metrics: M | null; points: TrackedPoint[]; choice: JointPairChoice | null } {
  const framesWithSide = {
    left: points.filter((p) => p.leftY != null).length,
    right: points.filter((p) => p.rightY != null).length,
    both: points.filter((p) => p.leftY != null && p.rightY != null).length,
  };
  if (framesWithSide.left === 0 && framesWithSide.right === 0) return { metrics: combined, points, choice: null };
  const bothValues = combined ? repValues(combined) : [];
  const base: JointPairChoice = {
    joint,
    chosen: "both",
    bothReps: bothValues.length,
    bothRepSpread: combined ? repValueSpread(bothValues) : null,
    sideReps: { left: null, right: null },
    sideRepSpread: { left: null, right: null },
    framesWithSide,
  };
  if (loggedReps == null || loggedReps <= 0) return { metrics: combined, points, choice: base };
  const uneven = base.bothRepSpread != null && base.bothRepSpread > JOINT_PAIR_UNEVEN_REP_SPREAD;
  if (bothValues.length === loggedReps && !uneven) return { metrics: combined, points, choice: base };
  let best: { metrics: M; points: TrackedPoint[]; side: PairSide; spread: number } | null = null;
  const choice: JointPairChoice = { ...base, sideReps: { left: null, right: null }, sideRepSpread: { left: null, right: null } };
  for (const side of ["left", "right"] as const) {
    const track = pairSideTrack(points, side);
    if (!track) continue;
    const m = summarize(track.points);
    const values = m ? repValues(m) : [];
    const spread = m ? repValueSpread(values) : null;
    choice.sideReps[side] = values.length;
    choice.sideRepSpread[side] = spread;
    // A side that is itself uneven is not the clear side (it may be the misread one).
    if (!m || spread == null || values.length !== loggedReps || spread > JOINT_PAIR_UNEVEN_REP_SPREAD) continue;
    if (best == null || spread < best.spread) best = { metrics: m, points: track.points, side, spread };
  }
  const chosen = best as { metrics: M; points: TrackedPoint[]; side: PairSide; spread: number } | null;
  const wins = chosen != null && (combined == null || (base.bothRepSpread != null && chosen.spread < base.bothRepSpread));
  return wins && chosen
    ? { metrics: chosen.metrics, points: chosen.points, choice: { ...choice, chosen: chosen.side } }
    : { metrics: combined, points, choice };
}
