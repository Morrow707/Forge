import type { AthleteBodyModel, LimbKey } from "@shared/athlete-body-model";
import {
  foldLimbMeasurement,
  limbLengthIsPlausible,
  RULERS_THAT_MAY_TEACH_A_LIMB,
  REFUSALS_THAT_REOPEN_A_BONE,
  SKELETON_TEACHERS,
  athleteSkeleton,
  sortSkeletonReadings,
  type BoneVerdict,
  type StoredBodyModel,
} from "@shared/athlete-body-model";

/**
 * FOLDING ONE TAKE'S MEASUREMENTS INTO WHAT THIS ATHLETE'S SKELETON IS KNOWN TO BE.
 *
 * Runs on save, server side, and only for a take whose scale came from a ruler the BODY had no
 * hand in producing: a plate measured in frame, the gravity ruler off a flat jump, or a grip the
 * athlete measured with a tape. A limb learned from a scale that was itself derived from a limb
 * is circular, and it would then propagate to every future take wearing the authority of a
 * measurement. That is the single way this feature can make the pipeline worse than not having
 * it, so the gate is strict and refusing is the default.
 *
 * The history is kept alongside each estimate rather than only the summary, because the fold is
 * a MEDIAN: a running mean lets one take with a ruler that slipped through permanently shift a
 * bone, where a median lets later takes outvote it. That only works if the earlier readings are
 * still there to vote.
 */

export type BodyModelWithHistory = AthleteBodyModel & {
  /** Every accepted reading per limb, in metres. The median is computed from these. */
  history?: Partial<Record<LimbKey, number[]>>;
};

/** Enough readings kept to let later takes outvote an early bad one without the column growing
 *  without bound. Oldest dropped first: a skeleton does not change, so recency is not a virtue
 *  here, but an athlete who was thirteen when they joined is a real exception and the window
 *  handles it by simply forgetting far enough back. */
export const MAX_LIMB_HISTORY = 25;

export function learnFromTake(
  existing: BodyModelWithHistory | null | undefined,
  measurements: Partial<Record<LimbKey, number>>,
  scaleSource: string | null | undefined,
): BodyModelWithHistory | null {
  if (!scaleSource) return null;
  if (!(RULERS_THAT_MAY_TEACH_A_LIMB as readonly string[]).includes(scaleSource)) return null;

  const next: BodyModelWithHistory = { ...(existing ?? {}) };
  const history: Partial<Record<LimbKey, number[]>> = { ...(existing?.history ?? {}) };
  let learnedAnything = false;

  for (const [key, metres] of Object.entries(measurements) as [LimbKey, number][]) {
    if (!limbLengthIsPlausible(metres)) continue;
    // A reading already stored outside the plausible band is a unit error (2026-11-16), not a
    // bone: it leaves the history here rather than outvoting the first real take.
    const prior = (history[key] ?? []).filter(limbLengthIsPlausible);
    next[key] = foldLimbMeasurement(existing?.[key], metres, scaleSource, prior);
    history[key] = [...prior, metres].slice(-MAX_LIMB_HISTORY);
    learnedAnything = true;
  }

  if (!learnedAnything) return null;
  next.history = history;
  return next;
}

/** The same fold, into the athlete's model FOR ONE LIFT (bodyModel.byLift[lift]) -- see
 *  shared/athlete-body-model.ts for why a bone is remembered per lift. The flat model beside it
 *  is left exactly as it was. */
export function learnFromTakeForLift(
  existing: (BodyModelWithHistory & { byLift?: Record<string, BodyModelWithHistory> }) | null | undefined,
  lift: string,
  measurements: Partial<Record<LimbKey, number>>,
  source: string | null | undefined,
): (BodyModelWithHistory & { byLift?: Record<string, BodyModelWithHistory> }) | null {
  const forLift = learnFromTake(existing?.byLift?.[lift] ?? null, measurements, source);
  if (!forLift) return null;
  return { ...(existing ?? {}), byLift: { ...(existing?.byLift ?? {}), [lift]: forLift } };
}

/** The same fold again, into the athlete's ONE skeleton (bodyModel.skeleton.byLift[lift]) -- see
 *  athleteSkeleton in shared/athlete-body-model.ts. Taught only by a ruler the body had no hand in
 *  (never "consensus"), from bones measured where the athlete stood for the lift. Each reading is
 *  held against the athlete's height and against the bone once it has settled
 *  (sortSkeletonReadings); one that fails is kept under `refused` with its reason and not folded
 *  in. Everything else in the stored model is left exactly as it was. */
const MAX_REFUSED_KEPT = 20;
type RefusedReading = { limb: string; metres: number; because: BoneVerdict; lift: string };
type WithSkeleton = BodyModelWithHistory & {
  byLift?: Record<string, BodyModelWithHistory>;
  skeleton?: { byLift?: Record<string, BodyModelWithHistory>; refused?: RefusedReading[] };
};
export function learnSkeletonFromTake(
  existing: WithSkeleton | null | undefined,
  lift: string,
  measurements: Partial<Record<LimbKey, number>>,
  source: string | null | undefined,
  heightIn: number | null | undefined,
): WithSkeleton | null {
  if (!source || !(SKELETON_TEACHERS as readonly string[]).includes(source)) return null;
  const sorted = sortSkeletonReadings(measurements, heightIn, existing as StoredBodyModel | null | undefined);
  const settled = athleteSkeleton(existing as StoredBodyModel | null | undefined).model;
  const kept = existing?.skeleton?.refused ?? [];
  const side = (limb: LimbKey, metres: number) => Math.sign(metres - (settled[limb]?.metres ?? metres));
  // OPEN TO CORRECTION. A settled bone refuses a reading outside its band. When this one and the
  // refusals before it make REFUSALS_THAT_REOPEN_A_BONE in a row on the same side, the bone was
  // settled on the wrong length: every one of them is folded into the lift that read it, which
  // moves the bone or loosens it until the lifts agree again.
  const reopened = (Object.entries(sorted.refused) as [LimbKey, { metres: number; because: BoneVerdict }][])
    .filter(([, r]) => r.because === "outside_settled_band")
    .filter(([limb, r]) => {
      const earlier = kept.filter((k) => k.limb === limb && k.because === "outside_settled_band");
      const sameSide = earlier.filter((k) => side(limb, k.metres) === side(limb, r.metres));
      return earlier.length >= REFUSALS_THAT_REOPEN_A_BONE - 1 && sameSide.length === earlier.length;
    })
    .map(([limb]) => limb);
  const readmitted = kept.filter((k) => reopened.includes(k.limb as LimbKey) && k.because === "outside_settled_band");
  const stillRefused = kept.filter((k) => !readmitted.includes(k));
  const taughtNow = { ...sorted.taught, ...Object.fromEntries(reopened.map((limb) => [limb, sorted.refused[limb]!.metres])) };
  const byLift = readmitted.reduce<Record<string, BodyModelWithHistory>>(
    (acc, k) => {
      const next = learnFromTake(acc[k.lift] ?? null, { [k.limb]: k.metres }, source);
      return next ? { ...acc, [k.lift]: next } : acc;
    },
    { ...(existing?.skeleton?.byLift ?? {}) },
  );
  const forLift = learnFromTake(byLift[lift] ?? null, taughtNow, source);
  const newlyRefused = Object.entries(sorted.refused)
    .filter(([limb, r]) => r.because !== "not_a_skeleton_bone" && !reopened.includes(limb as LimbKey))
    .map(([limb, r]) => ({ limb, metres: r.metres, because: r.because, lift }));
  if (!forLift && newlyRefused.length === 0 && readmitted.length === 0) return null;
  return {
    ...(existing ?? {}),
    skeleton: {
      byLift: { ...byLift, ...(forLift ? { [lift]: forLift } : {}) },
      refused: [...stillRefused, ...newlyRefused].slice(-MAX_REFUSED_KEPT),
    },
  };
}
