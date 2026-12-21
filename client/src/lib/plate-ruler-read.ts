/**
 * OVERWATCH'S DECISION between the hands' reading of a set and the plate's own (plate-ruler.ts).
 *
 * Both are always summarized and both are always recorded, on every lift that has plates on a bar.
 * The set's numbers come from the plate's reading only on a lift whose own record says the plate
 * leads (`plateRulerLeads`, per lift, shared/camera-tunables-by-lift.ts) AND only when the plate's
 * read earned it on this take. Otherwise the hands' reading stands, exactly as before. Nothing is
 * refused either way (Rule #1).
 *
 * WHY THE PLATE CAN LEAD ON A BENCH (2026-12-21): the five 12-18 bench sets read -21.5% to +36.9%
 * of the OVR's range from the hands and the body rulers, and +3.9% to +5.8% from the plate's own
 * height, eight of eight reps on all five. The wrists sit hidden at the chest on a bench; the
 * plate is a known size and is in clear view the whole set.
 */
import type { PlateReaderReport } from "./plate-reader-runner";

/** The plate has to have been followed on at least this share of the reads handed in. */
export const PLATE_RULER_MIN_FOLLOWED_SHARE = 0.6;
/** And travelled at least this many of its own heights: a plate that never moved is a rack's. */
export const PLATE_RULER_MIN_TRAVEL_HEIGHTS = 0.3;

const PLACES = 1000;
const round = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * PLACES) / PLACES);

/** What either reading says about the set: only what the comparison needs. */
export type SetReading = { reps: number; romCm: number | null; meanVelocityMps: number | null; peakVelocityMps: number | null };

/** Loose on purpose: RepMetrics satisfies it without this module importing bar-tracking. */
export type SummarizedSet = {
  repBreakdown: unknown[];
  romCm?: number | null;
  meanVelocityMps?: number | null;
  peakVelocityMps?: number | null;
};

export type PlateRulerDecision = {
  /** This lift's own setting: may the plate's reading be the set's numbers. */
  leads: boolean;
  /** Whether the set's numbers came from the plate's reading on this take. */
  acted: boolean;
  /** Why it acted, or the first reason it did not. */
  because: string;
  loggedReps: number | null;
  plate: SetReading | null;
  hands: SetReading | null;
  followedShare: number | null;
  travelHeights: number | null;
  /** The plate's metres per clip pixel at its rest, for comparing with the take's scale. */
  plateMetresPerPixel: number | null;
};

const reading = (m: SummarizedSet | null): SetReading | null =>
  m ? { reps: m.repBreakdown.length, romCm: round(m.romCm), meanVelocityMps: round(m.meanVelocityMps), peakVelocityMps: round(m.peakVelocityMps) } : null;

/** The first reason the plate's reading has not earned the set, or null when it has. */
export function plateRulerShortfall(
  report: PlateReaderReport | null,
  plate: SetReading | null,
  hands: SetReading | null,
  loggedReps: number | null,
): string | null {
  const ruler = report?.ruler ?? null;
  if (!report || !ruler) return report?.unavailableBecause ?? "no moving plate found on the saved clip";
  if (!report.coversWholeTake) return "the read of the saved clip did not reach the end of the take";
  if (!plate || plate.reps === 0) return "the plate's path did not break into reps";
  if (ruler.followed < ruler.reads * PLATE_RULER_MIN_FOLLOWED_SHARE) return "the plate was followed on too few reads";
  if (ruler.travelHeights < PLATE_RULER_MIN_TRAVEL_HEIGHTS) return "the plate barely moved";
  const counted = loggedReps != null && loggedReps > 0;
  if (counted && plate.reps !== loggedReps && hands != null && hands.reps === loggedReps) {
    return "the plate's reps differ from the logged count and the hands' met it";
  }
  return null;
}

export function decideByPlateRuler<M extends SummarizedSet>(input: {
  leads: boolean;
  loggedReps: number | null | undefined;
  hands: M | null;
  plate: M | null;
  report: PlateReaderReport | null;
  plateDiameterM: number;
}): { metrics: M | null; decision: PlateRulerDecision } {
  const loggedReps = input.loggedReps ?? null;
  const plate = reading(input.plate);
  const hands = reading(input.hands);
  const ruler = input.report?.ruler ?? null;
  const shortfall = plateRulerShortfall(input.report, plate, hands, loggedReps);
  const acted = input.leads && shortfall == null && input.plate != null;
  const earned = input.leads ? "the plate's own reading earned the set" : "earned, and this lift's record does not let the plate lead yet";
  const decision: PlateRulerDecision = {
    leads: input.leads,
    acted,
    because: shortfall ?? earned,
    loggedReps,
    plate,
    hands,
    followedShare: ruler && ruler.reads > 0 ? round(ruler.followed / ruler.reads) : null,
    travelHeights: ruler ? ruler.travelHeights : null,
    plateMetresPerPixel: ruler && ruler.heightPx > 0 ? Math.round((input.plateDiameterM / ruler.heightPx) * PLACES * PLACES) / (PLACES * PLACES) : null,
  };
  return { metrics: acted ? input.plate : input.hands, decision };
}

/** A sentence for the debug console. */
export function describePlateRulerDecision(d: PlateRulerDecision): string {
  const show = (r: SetReading | null) => (r ? `${r.reps} reps, ${r.romCm ?? "-"}cm, ${r.meanVelocityMps ?? "-"} m/s` : "nothing");
  return `plate ruler: ${d.acted ? "the set is read from the plate" : "the set is read from the hands"} (${d.because}); plate ${show(d.plate)}; hands ${show(d.hands)}`;
}
