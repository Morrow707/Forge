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

/**
 * THE BAR IS ONE PIECE OF STEEL (2026-12-22). The plate and the hands ride the same bar, so over a
 * set they travel the same distance. When the hands' reading says each rep was much shorter or
 * much longer than the plate's own, one of the two rulers is wrong, and the plate's is the one
 * whose size is known. Outside this band the two readings are not the same set.
 */
export const HANDS_AGREE_WITH_PLATE_LOW = 0.75;
export const HANDS_AGREE_WITH_PLATE_HIGH = 1.33;
/** The plate's own reps have to be this alike (largest minus smallest, over the middle one) and at
 *  least this many before its range is taken as the bar's true travel. */
export const PLATE_REPS_ALIKE = 0.25;
export const PLATE_MIN_REPS_FOR_RULER = 3;

const PLACES = 1000;
const PAIR = 2;
const round = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * PLACES) / PLACES);

/** What either reading says about the set: only what the comparison needs. */
export type SetReading = { reps: number; romCm: number | null; meanVelocityMps: number | null; peakVelocityMps: number | null };
/** Which rule decided the set: recorded with every take that had a plate read. */
export type PlateRulerRule =
  | "plate_reads_the_set"
  | "hands_read_the_set"
  | "hands_count_plate_ruler"
  | "hands_count_live_plate_scale"
  | "plate_does_not_lead_on_this_lift";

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
  /** Which rule decided (2026-12-22). */
  rule?: PlateRulerRule;
  /** With `hands_count_plate_ruler`: what the hands' trace was multiplied by, and what it then read. */
  handsRemeasuredBy?: number | null;
  handsRemeasured?: SetReading | null;
  /** The spread of the plate's own reps: (largest - smallest) / middle. */
  plateRepSpread?: number | null;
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

/** THE PHONE'S LIVE PLATE TRACK, READ AS A SET AND RECORDED (2026-12-22). Not a rule: it decides
 *  nothing. Scott benched in a jacket and asked how the next jacket bench "starts at 3.5% and does
 *  not jump to 40% again" if the saved-clip plate read comes back empty. The one other plate source
 *  on the phone is the live detector's plate, carried on the trace beside the hands (chooseBarTrack
 *  already reads the set from it when the hands miss the count). Measured on ten bench takes it is
 *  not a net yet: where the phone reported the plate on most frames it read the range within 1 to
 *  6% on four of five (and +15.6% on the fifth), but under the jacket it was on 43 of 457 trace
 *  points, because the phone reports no plate on a frame where it called the body unsure (416 of
 *  1,028 frames on that take). So every bar take now records how much of the trace carried the live
 *  plate and what the set reads from it, which the stored record lost whenever the clip's plate
 *  reading replaced the trace. */
export type LivePlateTrackRecord = {
  /** Trace points in the hands' reading, and how many of them carry the live plate's centre. */
  points: number;
  withPlate: number;
  share: number | null;
  /** The set read from the live plate alone, moved onto the bar; null when it was on too few points. */
  reading: SetReading | null;
  unavailableBecause: string | null;
};

export function livePlateTrackRecord(input: { points: number; withPlate: number; metrics: SummarizedSet | null }): LivePlateTrackRecord {
  const share = input.points > 0 ? round(input.withPlate / input.points) : null;
  const read = reading(input.metrics);
  const why = input.withPlate === 0 ? "the phone reported no plate on this take" : "the phone reported the plate on too few frames to read a set from it";
  return { points: input.points, withPlate: input.withPlate, share, reading: read, unavailableBecause: read ? null : why };
}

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
  // THE COUNT (2026-12-22). The plate's reading is never the set when its rep count is further from
  // the count the athlete logged than the hands' is. Turning it away only when the hands have the
  // count exactly lets a plate that found 3 of 8 take a set from hands that found 6.
  const counted = loggedReps != null && loggedReps > 0;
  if (counted && hands != null && hands.reps > 0 && Math.abs(plate.reps - loggedReps) > Math.abs(hands.reps - loggedReps)) {
    return "the plate's rep count is further from the logged count than the hands'";
  }
  return null;
}

/** Why the plate cannot serve as the RULER for the hands' reading, or null when it can: the same
 *  support the plate needs to read the set, less the count, plus reps that are alike. */
export function plateAsRulerShortfall(report: PlateReaderReport | null, plate: SetReading | null, plateRepSpread: number | null): string | null {
  const ruler = report?.ruler ?? null;
  if (!report || !ruler) return "no moving plate found on the saved clip";
  if (!report.coversWholeTake) return "the read of the saved clip did not reach the end of the take";
  if (!plate || plate.reps < PLATE_MIN_REPS_FOR_RULER || plate.romCm == null) return "the plate's path gave too few reps to be a ruler";
  if (ruler.followed < ruler.reads * PLATE_RULER_MIN_FOLLOWED_SHARE) return "the plate was followed on too few reads";
  if (plateRepSpread == null || plateRepSpread > PLATE_REPS_ALIKE) return "the plate's own reps are not alike";
  return null;
}

/** For setting the scale the plate has to have been followed on half the reads. Lower than the
 *  share it needs to READ the set (0.6), because the size is carried by three alike reps, not by
 *  every moment of the clip: on the sixteen 12-21 and 12-28 squat and RDL clips read by the app's
 *  own reader, the four takes followed on 0.56 to 0.58 of reads measured the range within 2.3% of
 *  the OVR, and the two the plate truly lost (0.49 and 0.53) gave one and two reps and are turned
 *  away by the rep count. */
export const PLATE_SETS_SCALE_MIN_FOLLOWED_SHARE = 0.5;

/** Why the plate cannot set the SIZE of the hands' reading on a lift whose record asks it to
 *  (`plateRulerSetsScale`), or null when it can. Unlike plateAsRulerShortfall it does not need the
 *  read to reach the end of the clip: the plate's height and the travel of three alike reps are
 *  the ruler, and they are the same in the first half of a set as in the whole of it. 2026-12-28:
 *  the phone's read was cut short on all eight squat and RDL takes and still read the range within
 *  3.3% of the OVR on the seven that gave three reps. */
export function plateSetsScaleShortfall(report: PlateReaderReport | null, plate: SetReading | null, plateRepSpread: number | null): string | null {
  const ruler = report?.ruler ?? null;
  if (!report || !ruler) return "no moving plate found on the saved clip";
  if (!plate || plate.reps < PLATE_MIN_REPS_FOR_RULER || plate.romCm == null) return "the plate's path gave too few reps to be a ruler";
  if (ruler.followed < ruler.reads * PLATE_SETS_SCALE_MIN_FOLLOWED_SHARE) return "the plate was followed on too few reads";
  if (ruler.travelHeights < PLATE_RULER_MIN_TRAVEL_HEIGHTS) return "the plate barely moved";
  if (plateRepSpread == null || plateRepSpread > PLATE_REPS_ALIKE) return "the plate's own reps are not alike";
  return null;
}

const repRanges = (m: SummarizedSet | null): number[] =>
  (m?.repBreakdown ?? [])
    .map((r) => (r as { romCm?: unknown } | null | undefined)?.romCm)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);

/** (largest - smallest) / middle of a reading's reps, or null with fewer than two. */
export function repSpread(m: SummarizedSet | null): number | null {
  const sorted = repRanges(m).sort((a, b) => a - b);
  if (sorted.length < PAIR) return null;
  const middle = sorted[Math.floor(sorted.length / PAIR)];
  return middle > 0 ? round((sorted[sorted.length - 1] - sorted[0]) / middle) : null;
}

function ruleThatDecided(acted: boolean, remeasured: boolean, handsStand: boolean, atLivePlateScale = false): PlateRulerRule {
  if (acted) return "plate_reads_the_set";
  if (remeasured) return "hands_count_plate_ruler";
  if (atLivePlateScale) return "hands_count_live_plate_scale";
  return handsStand ? "hands_read_the_set" : "plate_does_not_lead_on_this_lift";
}

/**
 * THE DECISION, IN ORDER:
 *  1. The plate's reading is the set when this lift lets the plate lead and the read earned it
 *     (plateRulerShortfall): it covered the take, followed the plate, and its rep count is no
 *     further from the logged count than the hands'.
 *  2. Otherwise the hands' reading is the set. But the hands "meeting the count" is not enough to
 *     trust their SIZE: when the plate's own reps are alike and the hands' reps are much shorter or
 *     longer than the plate's, the hands' trace is read again with the plate as its ruler (the
 *     count and the rep timing stay the hands', the distance is the plate's). 2026-12-22 bench set
 *     1: eight hand "reps" of 11 to 15cm beside a plate that travelled 35cm.
 *  3. With no usable plate read from the saved clip, the phone's LIVE plate is asked (round
 *     forty-seven, 2026-12-29). On that day's five bench sets the clip read found no plate in the
 *     haze and the blend was led by a LiDAR distance at the feet: the hands' reps were saved at
 *     -46 / -65 / -58 / -37% of the sensor's range, while the live detector had boxed the plate
 *     on 31 to 521 frames at a size that said the blended scale was 1.5 to 2.1 times too small.
 *     When the live plate's scale (as it votes, with the lift's plate bias) sits outside the same
 *     band the hands and the plate must agree within, the hands' trace is read again at the live
 *     plate's scale, only where the hands met the logged count: sets 3, 4 and 5 of that day go
 *     from -64.9 / -58.0 / -36.3% to -20.6 / -22.6 / -0.4% on range, and their mean and peak move
 *     the same way. Inside the band nothing changes (every bench take of 12-18 and 12-22 whose
 *     hands met the count reads 0.88 to 1.22). Kept only when it does not lose the count.
 *  4. Otherwise the hands' reading stands exactly as before.
 * Nothing is refused at any step (Rule #1), and which rule decided is recorded.
 */
export function decideByPlateRuler<M extends SummarizedSet>(input: {
  leads: boolean;
  loggedReps: number | null | undefined;
  hands: M | null;
  plate: M | null;
  report: PlateReaderReport | null;
  plateDiameterM: number;
  /** This lift's own setting (`plateRulerSetsScale`): the plate's height sets the size of the
   *  hands' reading whenever the plate read can serve as a ruler, whatever the two readings' ratio
   *  and whether or not the read reached the end of the clip. */
  setsScale?: boolean;
  /** The hands' trace read again with its distances multiplied by `factor`. */
  remeasureHands?: (factor: number) => M | null;
  /** The phone's live plate scale (as it votes) over the scale the take used, when the live
   *  detector measured a plate. Read only when the saved clip gave no usable plate. */
  livePlateOverTakeScale?: number | null;
}): { metrics: M | null; decision: PlateRulerDecision } {
  const loggedReps = input.loggedReps ?? null;
  const plate = reading(input.plate);
  const hands = reading(input.hands);
  const ruler = input.report?.ruler ?? null;
  const shortfall = plateRulerShortfall(input.report, plate, hands, loggedReps);
  const acted = input.leads && shortfall == null && input.plate != null;
  const earned = input.leads ? "the plate's own reading earned the set" : "earned, and this lift's record does not let the plate lead yet";
  const plateRepSpread = repSpread(input.plate);

  // Rule 2: the hands' count, the plate's ruler.
  const ratio = hands?.romCm != null && plate?.romCm != null && hands.romCm > 0 ? plate.romCm / hands.romCm : null;
  const handsDisagree = ratio != null && (1 / ratio < HANDS_AGREE_WITH_PLATE_LOW || 1 / ratio > HANDS_AGREE_WITH_PLATE_HIGH);
  const rulerShortfall = plateAsRulerShortfall(input.report, plate, plateRepSpread);
  const scaleShortfall = input.setsScale ? plateSetsScaleShortfall(input.report, plate, plateRepSpread) : "this lift's record does not let the plate set the scale";
  const bySetting = input.setsScale === true && scaleShortfall == null && ratio != null;
  const mayRemeasure =
    !acted && input.remeasureHands != null && input.hands != null && (bySetting || (input.leads && handsDisagree && rulerShortfall == null));
  const remeasured = mayRemeasure && ratio != null ? (input.remeasureHands?.(ratio) ?? null) : null;
  const remeasuredReading = reading(remeasured);
  // The re-read is kept only when it did not lose the count the hands had.
  const counted = loggedReps != null && loggedReps > 0;
  const keepsCount =
    remeasuredReading != null &&
    remeasuredReading.reps > 0 &&
    (!counted || hands == null || Math.abs(remeasuredReading.reps - (loggedReps as number)) <= Math.abs(hands.reps - (loggedReps as number)));
  const useRemeasured = mayRemeasure && remeasured != null && keepsCount;

  // Rule 3: no usable plate from the saved clip, and the live plate says the take's scale is far off.
  const live = input.livePlateOverTakeScale ?? null;
  const liveDisagrees = live != null && live > 0 && (live < HANDS_AGREE_WITH_PLATE_LOW || live > HANDS_AGREE_WITH_PLATE_HIGH);
  // Only where the hands met the logged count: their count is then trusted and their size is not.
  // A take whose hands found 3 of 8 has no real reps to re-measure (12-29 set 1 and 12-22 set 2
  // read their mean 109% and 122% over the sensor when rescaled).
  const handsMetTheCount = counted && hands != null && hands.reps === loggedReps;
  const mayUseLive =
    !acted && !useRemeasured && input.leads && input.report != null && liveDisagrees && handsMetTheCount && input.remeasureHands != null && input.hands != null;
  const atLive = mayUseLive && live != null ? (input.remeasureHands?.(live) ?? null) : null;
  const atLiveReading = reading(atLive);
  const liveKeepsCount =
    atLiveReading != null &&
    atLiveReading.reps > 0 &&
    (!counted || hands == null || Math.abs(atLiveReading.reps - (loggedReps as number)) <= Math.abs(hands.reps - (loggedReps as number)));
  const useLive = mayUseLive && atLive != null && liveKeepsCount;

  const rule = ruleThatDecided(acted, useRemeasured, input.leads || shortfall != null, useLive);
  const because = useLive
    ? `${shortfall ?? "the hands' reading stands"}; the live plate put the take's scale ${round(live)} times off, so the hands' trace was measured at the live plate's scale`
    : useRemeasured && bySetting
    ? `the plate's own height sets the size on this lift: the hands' reps were ${hands?.romCm ?? "-"}cm beside the plate's ${plate?.romCm ?? "-"}cm`
    : useRemeasured
    ? `${shortfall ?? "the hands' reading stands"}; the hands' reps were ${hands?.romCm ?? "-"}cm beside the plate's ${plate?.romCm ?? "-"}cm, so the hands' trace was measured with the plate's ruler`
    : (shortfall ?? earned);
  const decision: PlateRulerDecision = {
    leads: input.leads,
    acted,
    because,
    rule,
    handsRemeasuredBy: useLive ? round(live) : useRemeasured ? round(ratio) : null,
    handsRemeasured: useLive ? atLiveReading : useRemeasured ? remeasuredReading : null,
    plateRepSpread,
    loggedReps,
    plate,
    hands,
    followedShare: ruler && ruler.reads > 0 ? round(ruler.followed / ruler.reads) : null,
    travelHeights: ruler ? ruler.travelHeights : null,
    plateMetresPerPixel: ruler && ruler.heightPx > 0 ? Math.round((input.plateDiameterM / ruler.heightPx) * PLACES * PLACES) / (PLACES * PLACES) : null,
  };
  const chosen: Record<PlateRulerRule, M | null> = {
    plate_reads_the_set: input.plate,
    hands_count_plate_ruler: remeasured,
    hands_count_live_plate_scale: atLive,
    hands_read_the_set: input.hands,
    plate_does_not_lead_on_this_lift: input.hands,
  };
  return { metrics: chosen[rule], decision };
}

/** A sentence for the debug console. */
export function describePlateRulerDecision(d: PlateRulerDecision): string {
  const show = (r: SetReading | null) => (r ? `${r.reps} reps, ${r.romCm ?? "-"}cm, ${r.meanVelocityMps ?? "-"} m/s` : "nothing");
  const fromHands = d.rule === "hands_count_plate_ruler" ? "the hands' reps are measured with the plate's ruler" : "the set is read from the hands";
  const how = d.acted ? "the set is read from the plate" : fromHands;
  return `plate ruler: ${how} (${d.because}); plate ${show(d.plate)}; hands ${show(d.hands)}`;
}
