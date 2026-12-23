/**
 * THE ATHLETE'S OWN DUMBBELLS, LEARNED BY THE CAMERA (2026-12-22).
 *
 * A plate is a ruler because its size is known ahead of time. A dumbbell's is not, so it has never
 * measured a take. But a 35lb dumbbell is the same object on every set, and it sits in the hand, at
 * the hand's own distance from the lens: exactly where the bar path is measured. On the five
 * dumbbell presses of 2026-12-18 its boxed length, at the scale the OVR requires, came to 14.2 /
 * 15.7 / 15.8 / 15.7 / 14.9cm.
 *
 * So the camera learns it. Every take that boxed the object and had a scale adds one reading of
 * its length to the memory for that object at that weight; the middle of the readings is its size.
 * Nothing is typed (the camera measures; the athlete never types a measurement for it). Once three
 * takes agree, a later take reads its own scale off the object: the learned length over the box's
 * length in the picture.
 *
 * IT VOTES IN NOTHING YET. One take's reading carries that take's scale error, and the middle of
 * several is only as good as the rulers that taught it. The reading is recorded on every take
 * (`calibration.heldObject.learned`) so it can be scored against the OVR before it is given a vote.
 */
export type HeldObjectEstimate = {
  /** The readings of the object's boxed length, metres, newest last. */
  readingsM: number[];
  /** Their middle: the object's learned length. */
  sizeM: number;
  takes: number;
  /** How far the readings sit from the middle: median absolute deviation over the median. */
  spread: number;
};
export type HeldObjectMemory = Record<string, HeldObjectEstimate>;

export const MAX_HELD_OBJECT_READINGS = 25;
/** Fewer takes than this and the size is not read back. */
export const HELD_OBJECT_MIN_TAKES_TO_READ = 3;
/** Readings that disagree by more than this have not settled on one object. */
export const HELD_OBJECT_SETTLED_MAX_SPREAD = 0.08;
/** A box whose length wandered more than this across its own take is not a reading. */
export const HELD_OBJECT_MAX_TAKE_SPREAD = 0.1;
/** A dumbbell or kettlebell is between these lengths; anything else was not the object. */
export const HELD_OBJECT_PLAUSIBLE_M = { min: 0.08, max: 0.7 } as const;
/** The classes whose size is the athlete's own equipment, not a standard. A plate is not here: its size is known. */
export const HELD_OBJECT_CLASSES_LEARNED: readonly string[] = ["dumbbell", "kettlebell", "med_ball"];

const HALF = 0.5;
const KG_PLACES = 10;
const PLACES = 10000;
const round = (n: number) => Math.round(n * PLACES) / PLACES;
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) * HALF)];
};

/** The memory's name for one object: its class and its weight, e.g. "dumbbell@15.9kg". Null when
 *  the class is not one the camera learns or the weight is unknown. */
export function heldObjectKey(label: string | null | undefined, loadKg: number | null | undefined): string | null {
  if (!label || !HELD_OBJECT_CLASSES_LEARNED.includes(label)) return null;
  if (loadKg == null || !Number.isFinite(loadKg) || loadKg <= 0) return null;
  return `${label}@${Math.round(loadKg * KG_PLACES) / KG_PLACES}kg`;
}

export function heldObjectLengthIsPlausible(metres: number): boolean {
  return Number.isFinite(metres) && metres >= HELD_OBJECT_PLAUSIBLE_M.min && metres <= HELD_OBJECT_PLAUSIBLE_M.max;
}

/** One take's reading folded into the memory. Returns null when the reading teaches nothing. */
export function learnHeldObject(
  existing: HeldObjectMemory | null | undefined,
  key: string | null,
  reading: { longEdgeAtTakeScaleM?: number | null; longEdgeSpread?: number | null } | null | undefined,
): HeldObjectMemory | null {
  const metres = reading?.longEdgeAtTakeScaleM;
  if (!key || metres == null || !heldObjectLengthIsPlausible(metres)) return null;
  if (reading?.longEdgeSpread != null && reading.longEdgeSpread > HELD_OBJECT_MAX_TAKE_SPREAD) return null;
  const prior = (existing?.[key]?.readingsM ?? []).filter(heldObjectLengthIsPlausible);
  const readingsM = [...prior, round(metres)].slice(-MAX_HELD_OBJECT_READINGS);
  const sizeM = median(readingsM);
  const spread = sizeM > 0 ? median(readingsM.map((r) => Math.abs(r - sizeM))) / sizeM : 0;
  return { ...(existing ?? {}), [key]: { readingsM, sizeM: round(sizeM), takes: readingsM.length, spread: round(spread) } };
}

export type HeldObjectLearnedReading = {
  key: string;
  sizeM: number;
  takes: number;
  spread: number;
  /** Enough takes, close enough together, for the size to be read back as a ruler. */
  settled: boolean;
  /** Metres per picture pixel by the learned size, when settled and the take boxed the object. */
  scale: number | null;
  /** That scale over the take's own: 1 when the object and the take's rulers agree. */
  overTakeScale: number | null;
};

/** What the memory says about the object on this take. Null when it has never seen it. */
export function readHeldObject(
  memory: HeldObjectMemory | null | undefined,
  key: string | null,
  longEdgePx: number | null | undefined,
  takeScale: number | null | undefined,
): HeldObjectLearnedReading | null {
  const known = key ? memory?.[key] : null;
  if (!key || !known || !(known.sizeM > 0)) return null;
  const settled = known.takes >= HELD_OBJECT_MIN_TAKES_TO_READ && known.spread <= HELD_OBJECT_SETTLED_MAX_SPREAD;
  const scale = settled && longEdgePx != null && longEdgePx > 0 ? known.sizeM / longEdgePx : null;
  return {
    key,
    sizeM: known.sizeM,
    takes: known.takes,
    spread: known.spread,
    settled,
    scale,
    overTakeScale: scale != null && takeScale != null && takeScale > 0 ? Math.round((scale / takeScale) * 1000) / 1000 : null,
  };
}
