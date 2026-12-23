/**
 * HOW OVERWATCH'S FRAME-BY-FRAME RULE GETS SMARTER BETWEEN TAKES.
 *
 * Scott, 2026-12-21: "and then how are we learning to get smarter". During a take the rule's trust
 * in each source is fixed, so a take always replays the same. Between takes, every take filmed
 * beside the sensor is run through the rule again with a hand's and the object's trust moved up
 * and down (the take's own frame log holds what each source saw), and each version's range is held
 * against the OVR's. A lift's trust changes only when the change reads its takes closer both on
 * all of them and held out (each take scored with trust chosen on the others), from three takes
 * up. The adopted numbers go in that lift's own record (handoffHandTrust, handoffObjectTrust,
 * shared/camera-tunables-by-lift.ts), so one lift's learning never reaches another.
 */
import type { HandoffSettings } from "./frame-handoff";

export type TrustSetting = Pick<HandoffSettings, "handTrust" | "objectTrust">;

/** The trusts tried: each source from half as trusted to half again as trusted. */
const HALF_AS_TRUSTED = 0.5;
const QUARTER_STEP = 0.25;
const STEPS_TRIED = 5;
export const TRUST_STEPS: readonly number[] = Array.from({ length: STEPS_TRIED }, (_, i) => HALF_AS_TRUSTED + i * QUARTER_STEP);
export const TRUST_GRID: TrustSetting[] = TRUST_STEPS.flatMap((handTrust) => TRUST_STEPS.map((objectTrust) => ({ handTrust, objectTrust })));

/** Takes of one lift needed before its trust may change. */
export const MIN_TAKES_TO_LEARN = 3;
/** A change has to read the lift's takes at least this many points of the OVR closer, held out. */
export const MIN_GAIN_POINTS = 0.25;

export type LearnableTake = {
  id: string;
  /** The OVR's range for the reps that count, centimetres. */
  sensorRomCm: number;
  /** The range this take reads through the rule at a given trust, centimetres; null when it reads nothing. */
  romAt: (trust: TrustSetting) => number | null;
};

export type TrustLearning = {
  takes: number;
  current: TrustSetting;
  currentErrorPct: number | null;
  best: TrustSetting | null;
  bestErrorPct: number | null;
  heldOutErrorPct: number | null;
  adopt: boolean;
  because: string;
};

const PERCENT = 100;
const ROUND = 100;
const round = (v: number) => Math.round(v * ROUND) / ROUND;
/** A take that reads nothing at a trust is as wrong as a take can be: it never wins. */
const WORST = 100;

const errorOf = (take: LearnableTake, trust: TrustSetting) => {
  const rom = take.romAt(trust);
  return rom == null || !(take.sensorRomCm > 0) ? WORST : Math.abs(rom / take.sensorRomCm - 1) * PERCENT;
};
const meanError = (takes: LearnableTake[], trust: TrustSetting) => takes.reduce((sum, t) => sum + errorOf(t, trust), 0) / takes.length;
const bestFor = (takes: LearnableTake[], current: TrustSetting) =>
  TRUST_GRID.reduce((best, trust) => (meanError(takes, trust) < meanError(takes, best) ? trust : best), current);

export function learnHandoffTrust(takes: LearnableTake[], current: TrustSetting): TrustLearning {
  const none = { best: null, bestErrorPct: null, heldOutErrorPct: null, adopt: false };
  if (takes.length === 0) return { takes: 0, current, currentErrorPct: null, ...none, because: "no take of this lift carries the frame log and a sensor reading yet" };
  const currentErrorPct = round(meanError(takes, current));
  if (takes.length < MIN_TAKES_TO_LEARN) {
    return { takes: takes.length, current, currentErrorPct, ...none, because: `recording: ${takes.length} of ${MIN_TAKES_TO_LEARN} takes needed before this lift's trust may change` };
  }
  const best = bestFor(takes, current);
  const bestErrorPct = round(meanError(takes, best));
  // Held out: each take is read at the trust that was best on the OTHER takes.
  const heldOutErrorPct = round(
    takes.reduce((sum, take) => sum + errorOf(take, bestFor(takes.filter((t) => t !== take), current)), 0) / takes.length,
  );
  const same = best.handTrust === current.handTrust && best.objectTrust === current.objectTrust;
  const adopt = !same && currentErrorPct - bestErrorPct >= MIN_GAIN_POINTS && currentErrorPct - heldOutErrorPct >= MIN_GAIN_POINTS;
  const verdict = same ? "the trust on record is already the best tried" : "the change does not hold on takes it was not chosen on";
  const because = adopt ? `reads ${takes.length} takes closer on all of them and held out` : verdict;
  return { takes: takes.length, current, currentErrorPct, best, bestErrorPct, heldOutErrorPct, adopt, because };
}
