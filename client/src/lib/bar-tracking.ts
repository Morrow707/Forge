// RULE #1: THE CAMERA NEVER REJECTS A TAKE. A set that was filmed gets a row, a number and an
// explanation, however little this code trusts it -- a wrong number can be calibrated against a
// bar sensor, a refusal cannot. The filming angle is never a reason to withhold anything. If a
// check here would drop a number the pipeline already computed, make it a flag and a caveat
// instead. See RULE #1 at the top of CLAUDE.md.

// Pure signal-processing helpers for the camera-based bar tracker --
// no DOM/camera access here, so this is easy to reason about and test in
// isolation from the getUserMedia/canvas plumbing in bar-tracker-dialog.tsx.

// Type-only -- erased at compile time, so this doesn't actually pull native-av-preview.ts's
// real Capacitor bridge code (or its runtime dependency on a native platform) into this module.
import type { CaptureDeviceInfo } from "./native-av-preview";
import { turningPointT } from "./turning-point";
import type { TrackingDiagnostics } from "./tracking-diagnostics";

import { cameraTunablesFor, type ResolvedCameraTunables } from "@shared/camera-tunables-by-lift";

import { repConsistency } from "@shared/rep-consistency";

// x/y/z are real-world meters from MediaPipe's worldLandmarks (hip-centered
// origin), not pixels -- no pixelsPerMeter calibration needed to interpret
// them. y follows pose-tracking.ts's worldVerticalSign convention (smaller y
// = higher), applied by the caller before points ever reach this module.
// confidence (0-1) is optional -- only the primary trace's caller currently
// sets it (the same wristConfidence+barConfidence fusion weight that already
// decided this point's x/y), so movingAverage can weight the smoothing pass
// by it; a point with no confidence set (an interpolated occlusion-gap
// filler, a trace built before this field existed) is treated as neutral
// rather than untrustworthy -- see movingAverage's own comment.
/** Which witness built a bar point -- see BAR_POINT_SOURCES. Carried into the stored trace as
 *  `s` so the replay harness can tell a measured midpoint from an inferred one per rep. */
export type BarPointSource = "b" | "l" | "f" | "h" | "e" | "s" | "i" | "w";
/** b: both hands, measured. l: lone hand carried to the middle by the half-span. f: lone hand
 *  carried, with the side settled by continuity against Vision's label. h: bare lone hand, no
 *  half-span yet (the END of the bar). e: the equipment box filled the frame. s: the shoulders
 *  (bar on back). i: interpolated across an occlusion gap. w: the WORKING hand of a unilateral
 *  lift, measured (see workingHandForUnilateral). */
export const BAR_POINT_SOURCES: Record<BarPointSource, string> = {
  b: "both hands",
  l: "lone hand, carried",
  f: "lone hand, carried, side flipped",
  h: "bare lone hand",
  e: "equipment",
  s: "shoulders",
  i: "interpolated",
  w: "working hand (unilateral)",
};

/** WHICH HAND DOES THE WORK ON A UNILATERAL LIFT, read off the whole take.
 *
 * THE MIDPOINT OF TWO HANDS IS THE MIDDLE OF A BAR, AND A UNILATERAL LIFT HAS NO BAR. On a
 * single-arm dumbbell row the braced hand sits on the bench and the working hand travels; the
 * midpoint of the two travels HALF as far as the dumbbell, and a lone working hand "carried
 * back to the middle" by a half-span measured between a still hand and a moving one lands
 * nowhere in particular. The 2026-11-06 Single-Arm Dumbbell Row (70lb x8 beside the OVR) was
 * built that way: 522 of its points were lone-hand carries and 84 were midpoints with the braced
 * hand, and it reported 21.9cm of range against the sensor's 44.2 -- the halving, exactly.
 *
 * So on a unilateral lift the tracked point is the working hand itself, and the working hand is
 * the wrist whose vertical travel over the take is the larger. Decided ONCE for the take rather
 * than per frame: the hands do not swap roles inside a set, and a per-frame choice would jump
 * between them whenever the braced hand jittered more than the moving one paused. The travel is
 * the 5th-to-95th percentile span of each wrist's y, so one jumped landmark cannot pick the hand.
 *
 * A bilateral lift never reaches this (the caller gates on `laterality === "unilateral"`), so
 * every barbell take is bit-identical. Null when neither wrist has enough samples to say, and the
 * caller then falls back to the midpoint rule it always had, which is still the best available
 * answer and is recorded as such.
 */
export function workingHandForUnilateral(
  wristYs: { left: number | null; right: number | null }[],
  minSamples = 8,
): "left" | "right" | null {
  const span = (side: "left" | "right"): number | null => {
    const ys = wristYs.map((w) => w[side]).filter((y): y is number => y != null && Number.isFinite(y));
    if (ys.length < minSamples) return null;
    ys.sort((a, b) => a - b);
    const q = (f: number) => ys[Math.min(ys.length - 1, Math.max(0, Math.floor(f * (ys.length - 1))))];
    return q(0.95) - q(0.05);
  };
  const l = span("left");
  const r = span("right");
  if (l == null && r == null) return null;
  if (l == null) return "right";
  if (r == null) return "left";
  return l >= r ? "left" : "right";
}
/** `repaired`: this point was drawn by a repair step, not read by a camera -- "s" the
 *  acceleration-spike repair, "x" an excursion that came back (2026-12-08). The 12-08 bench trace
 *  was 43% straight lines and nothing in the export said which step drew them. */
export type TrackedPoint = { t: number; x: number; y: number; z: number; confidence?: number; source?: BarPointSource; equipmentY?: number; equipmentRawY?: number; equipmentEdge?: number; leftY?: number; rightY?: number; repaired?: "s" | "x" };

// One entry per rep that had enough clean per-side pose data to trust a
// left/right comparison -- see pose-tracking.ts's computeLegDriveAsymmetry.
// A rep without a valid comparison is simply absent, not included as a null
// placeholder, since the flagging logic downstream only cares about the
// reps that actually say something.
export type LegDriveAsymmetryEntry = {
  repNumber: number;
  leftDriveDegPerSec: number;
  rightDriveDegPerSec: number;
  asymmetryPercent: number;
  dominantSide: "left" | "right";
};

// Same idea as LegDriveAsymmetryEntry above, but for a press/pull's two
// arms instead of a squat's two legs -- see computeArmDriveAsymmetry
// further down for how this gets built from the same left/right
// implement-tracker data bar tilt and grip width already use.
export type ArmDriveAsymmetryEntry = {
  repNumber: number;
  leftVelocityMps: number;
  rightVelocityMps: number;
  asymmetryPercent: number;
  dominantSide: "left" | "right";
};

// See computeRepTrustScores further down -- one entry per rep, folding
// several separate accuracy signals into a single number/label instead of
// leaving the athlete to weigh a handful of indicator pills against each
// other themselves.
export type RepTrustScore = {
  repNumber: number;
  score: number;
  label: "high" | "medium" | "low";
  notes: string[];
};

const LBS_PER_KG = 2.20462;

// Converts a set's entered weight to kg for summarizeTrackedSet's loadKg --
// the athlete's weight input is unitless text in whatever unit they prefer,
// so callers need this rather than assuming kg directly.
export function toKg(weight: number, unit: "lbs" | "kg"): number {
  return unit === "kg" ? weight : weight / LBS_PER_KG;
}

// Inverse of toKg -- for summing weights entered in different units (e.g. a
// superset with one exercise logged in lbs and another in kg) into a single
// display unit: normalize each to kg with toKg, sum, then convert the total
// back with this.
export function fromKg(weightKg: number, unit: "lbs" | "kg"): number {
  return unit === "kg" ? weightKg : weightKg * LBS_PER_KG;
}

// One "rep" = one concentric (lifting) phase plus whatever phase precedes
// it -- matches how the live rep counter already counts reps (on the start
// of each upward movement). depthDeg and velocityCurve are left undefined
// here and filled in by the caller from pose-tracking.ts, same pattern as
// formFaults below: this module has no landmark data to compute depth from.
export type RepBreakdown = {
  repNumber: number;
  peakVelocityMps: number;
  meanVelocityMps: number;
  concentricSeconds: number;
  // How long into the concentric phase peak velocity was reached -- a
  // standard VBT metric distinct from concentricSeconds (the whole phase's
  // duration): a rep that reaches its peak early and decelerates for the
  // rest of the lift reads very differently from one that's still
  // accelerating right up to lockout, even at the same total duration.
  /** Null when the trace was too coarse to locate the peak -- see MIN_SAMPLES_TO_PEAK. Not the
   * same as zero, which used to be reported for exactly this case and read as "peaked
   * instantly". A consumer must render the absence, not substitute a zero. */
  timeToPeakVelocitySeconds: number | null;
  // OVR (the matched commercial VBT device referenced throughout this file's own calibration
  // work) shows a per-rep "EAI" column alongside Peak/TPV with no formula documented anywhere
  // public -- reverse-engineered here by cross-checking OVR's own displayed EAI against its own
  // displayed Peak/TPV across two real sets (20 reps total): peakVelocityMps / timeToPeak-
  // VelocitySeconds reproduces every one of OVR's own EAI values to within its own 2-decimal
  // display rounding, consistently (never a random miss on some reps and a match on others),
  // which is what confirms the formula rather than a coincidence. Functionally an average
  // acceleration to peak -- how fast the bar got up to its fastest point, not just how fast it
  // ultimately got there. Named to match OVR's own label since that's what a coach comparing
  // the two devices side by side is looking for; the literal acronym expansion isn't publicly
  // documented anywhere this could be sourced from, so it isn't guessed at here.
  /** Null whenever timeToPeakVelocitySeconds is -- it is that value's divisor, so it cannot be
   * better-founded than the number it divides by. */
  eai: number | null;
  startT: number;
  endT: number;
  depthDeg?: number | null;
  velocityCurve?: { positionCm: number; velocityMps: number }[];
  // Vertical range of motion for this rep's concentric phase, in cm.
  romCm: number;
  // Peak and mean concentric power for this rep -- null whenever the
  // caller didn't supply a load (summarizeTrackedSet's loadKg), same as
  // the whole-set power fields below being null in that case.
  peakPowerWatts: number | null;
  meanPowerWatts: number | null;
  // The eccentric (lowering) phase immediately before this rep's lift --
  // null for rep 1 when the set starts from a dead stop, since there's
  // nothing to lower first.
  eccentricSeconds: number | null;
  eccentricVelocityMps: number | null;
  /** THE THREE WINDOWS THIS REP WAS MEASURED OVER. Diagnostics only; nothing reads these to
   *  compute a number. The phase is the whole segmented movement, the travel window is what the
   *  rep filters were fitted on, the drive window is what the reported concentric is. A drive far
   *  shorter than its travel, or a drive distance far short of the phase distance, is the shape
   *  of the 2026-10-06 mean bug returning. Also the fastest way to tell a rep with a long LEAD-IN
   *  (phase 9.4s, travel 0.5s -- the bar held still before the press) from two reps merged into
   *  one, which the rep count cannot distinguish and which look identical in every other field. */
  windows?: {
    phaseSeconds: number;
    travelSeconds: number;
    driveSeconds: number;
    phaseRomCm: number;
    driveRomCm: number;
    driveSamples: number;
    driveFellBackToTravel: boolean;
    phaseSamples?: number;
    sampleIntervalSeconds?: number;
    /** The largest sample-to-sample gap INSIDE this rep's phase (seconds), and whether it crossed
     *  the starvation line. gapBefore/gapAfter are the dead time beside a phase; this is the hole
     *  in it -- the 2026-11-05 Romanian deadlift's rep 1 had a 0.239s hole with the bar 30cm
     *  further on when the trace resumed, reported 45.6cm against the sensor's 61.2, and nothing
     *  in the export said so because both neighbouring gaps read 0. */
    largestGapSeconds?: number;
    /** How much of the phase's own distance fell inside that gap, 0-1. */
    distanceInLargestGapShare?: number;
    sampleStarved?: boolean;
    /** The rep was cut out of an oversized lead-in by trimOversizedLeadIn (the first rep glued to
     *  a pickup or a clean). It is counted and keeps its row; its window starts where the trim
     *  put it, which on a lift with no pause is mid-drive, so it leaves the set's aggregates the
     *  way a sample-starved rep does. */
    leadInTrimmed?: boolean;
    /** Seconds the segmenter's phase ran on past the rep's rest at the top (restArrivalAfterPeak).
     *  0 on every rep that reversed out of its top. The 2026-11-05 Romanian deadlift set 2's eighth
     *  rep held 2.1s at lockout with the recording running and was deleted as a re-rack for it. */
    heldAtTopSeconds?: number;
    /** Seconds inside the phase before the bar last left the bottom (lastDepartureFromBottom). */
    heldAtBottomSeconds?: number;
  };
};

/** `c` is the point's tracking confidence, two decimals. Added 2026-09-28 because the replay
 *  harness read every stored point at confidence 1 and so could not reproduce the device's
 *  numbers from the device's own trace (set 3: device peak 1.66, replay 1.93). A trace that
 *  cannot be replayed cannot be calibrated offline. Optional: older traces have none. */
/** `s`: which witness built the point (BarPointSource), since 2026-09-29. Older traces have
 *  none. The per-rep spread on the 09-29 benches (device reps up to a third off the sensor
 *  either way, set average within a twentieth) is suspected to be the lone-hand carry, and
 *  nothing in the export could say which points were carried -- this is that number. */
/** `ey`: where the earned equipment put the bar on a frame the hands also answered (round
 *  twenty-three, 2026-11-20). Recorded, never used; see barPathPointSchema. */
export type PathTracePoint = { t: number; x: number; y: number; c?: number; s?: BarPointSource; ey?: number; py?: number; pe?: number; ly?: number; ry?: number; r?: "s" | "x" };

export type RepMetrics = {
  // Nullable because a lift can have a rep whose peak velocity is genuinely not measurable
  // rather than zero. On an Olympic lift the bar deliberately does not travel a straight line,
  // so both this and barPathDeviationCm are read off an assumption that does not hold -- see
  // barPathAssumptionInvalid. Zero would be a different lie: charts plot it, coaches read it.
  peakVelocityMps: number | null;
  /** How many reps had their instantaneous peak floored to the rep's mean or capped at
   *  MAX_PEAK_TO_MEAN_RATIO times it -- see the phaseStats peak bound. Diagnostics only. */
  repPeaksFlooredToMean?: number;
  repPeaksCappedToMeanRatio?: number;
  /** How many reps were SAMPLE-STARVED -- a gap inside the rep's own phase past
   *  SAMPLE_STARVED_GAP_MULTIPLE times the take's median interval -- and so kept their row in
   *  repBreakdown but left the set's aggregates. See sampleStarvedRepNumbers on the provenance. */
  repsSampleStarved?: number;
  /** Excursions that left and came back faster than a body can move, and the frames replaced
   *  -- see repairExcursionsThatComeBack. */
  excursionsRepaired?: number;
  excursionFramesRepaired?: number;
  /** Points the acceleration-spike repair redrew as a straight line between clean neighbours. */
  spikeFramesRepaired?: number;
  // True when this lift's bar deliberately does not travel a straight vertical line, so the two
  // numbers derived from that assumption -- barPathDeviationCm and peakVelocityMps -- are
  // withheld at the set level and the per-rep equivalents must not be charted either. The
  // per-rep fields stay non-null so every internal computation and every existing consumer keeps
  // its types; this flag is how a renderer knows not to trust them. See barPathAssumptionInvalid
  // in exercise-camera-profile.ts for why a straight-line assumption inverts on these lifts.
  barPathAssumptionInvalid?: boolean;
  meanVelocityMps: number | null;
  concentricSeconds: number;
  eccentricSeconds: number;
  barPathDeviationCm: number | null;
  barPathTrace: PathTracePoint[];
  // Per-rep numbers for the velocity-decay / depth-consistency breakdown --
  // the whole-set numbers above stay as they were (best/average across the
  // set) so nothing downstream that reads them needs to change.
  repBreakdown: RepBreakdown[];
  // Populated by the caller (bar-tracker-dialog.tsx tracks each wrist
  // separately alongside the averaged bar point) rather than computed here,
  // same reasoning as formFaults below -- null when one side was out of
  // frame for too much of the set to build a meaningful trace.
  armPathTrace?: { left: PathTracePoint[]; right: PathTracePoint[] } | null;
  // Populated by the caller from pose-tracking.ts's computeLegDriveAsymmetry
  // -- only for bilateral lower-body lifts (see bar-tracker-dialog.tsx's
  // gate on movementType/laterality), same "caller fills it in" pattern as
  // armPathTrace above. Null when the movement doesn't apply or no rep had
  // enough clean data.
  legDriveAsymmetry?: LegDriveAsymmetryEntry[] | null;
  // Average of repBreakdown's own eai across the set -- same "whole-set number is the average
  // of the per-rep ones" pattern as romCm above, matching the average row OVR's own per-set
  // table shows under this same column.
  /** Null when no rep in the set had a resolvable time-to-peak. */
  meanEai: number | null;
  // Populated by the caller from this module's own computeArmDriveAsymmetry
  // -- only for a shared-bar press/pull (see bar-tracker-dialog.tsx's gate),
  // same "caller fills it in" pattern as legDriveAsymmetry above. Null when
  // the equipment doesn't apply or no rep had enough clean left/right data.
  armDriveAsymmetry?: ArmDriveAsymmetryEntry[] | null;
  // Populated by the caller from this module's own computeRepTrustScores --
  // one entry per rep in repBreakdown, folding position-fusion confidence,
  // tracker-disagreement rejections, and the whole set's movement-mismatch/
  // camera-alignment status into a single trust indicator. Null when there
  // weren't enough reps/samples to say anything (mirrors the other optional
  // caller-populated fields above).
  trustScores?: RepTrustScore[] | null;
  // Populated by the caller from pose-tracking.ts's detectFormFaults --
  // kept as a plain field here (rather than computed inside
  // summarizeTrackedSet) since fault detection needs the full per-frame
  // landmark history, not just the derived (t,x,y) trace this module works
  // with.
  formFaults: { code: string; label: string }[];
  // Estimated output power (mass * g * concentric velocity) -- null unless
  // summarizeTrackedSet was given a load, since bodyweight-only sets have
  // no well-defined external load to base this on.
  peakPowerWatts: number | null;
  meanPowerWatts: number | null;
  // Mean velocity of the eccentric (lowering) phase, averaged across the
  // set -- the concentric numbers above are the "lift"; this is the other
  // half, reported separately the way VBT tools like Perch do rather than
  // folded into a single figure.
  eccentricMeanVelocityMps: number;
  // Average per-rep vertical range of motion, in cm. Null when no real-world scale could be
  // established, which is a different thing from zero -- see peakVelocityMps above.
  romCm: number | null;
  // How much mean concentric velocity dropped from the first rep to the
  // last, as a percentage -- the standard within-set fatigue signal in
  // velocity-based training. Mean, not peak: peak is one noisy single-frame
  // sample, so a tracking spike on any one rep would corrupt a peak-based
  // loss figure; mean is far more stable rep to rep. Null for single-rep
  // sets (nothing to compare).
  velocityLossPercent: number | null;
  // Session-level camera/AI context (device, lens, format, AF/AE stability) for this
  // recording -- populated by the caller from use-av-body-tracking.ts's
  // stopRecordingAndAnalyze, same "caller fills it in" pattern as trustScores above.
  captureDeviceInfo?: CaptureDeviceInfo | null;
  // Pipeline-stage diagnostics (calibration, body-pose/object-detection frame stats) --
  // populated by the caller from tracking-diagnostics.ts's buildTrackingDiagnostics, same
  // "caller fills it in" pattern as captureDeviceInfo above.
  trackingDiagnostics?: TrackingDiagnostics | null;
};

// How many points a stored trace may hold before it gets decimated on the way in.
//
// Was 200, which was chosen for a trace whose only job was drawing a path on screen. It has a
// second job now: capture-replay.ts re-runs segmentation, rep counting and velocity over these
// stored points, and that is where every threshold in this file gets calibrated. At 200 the two
// jobs disagree badly. The pose stage runs near 30Hz (60fps recording, halved by
// use-av-body-tracking.ts's ANALYSIS_SAMPLE_STRIDE), so a 20s set arrives with about 600 points
// and a 28s set with 840 -- and the old cap threw away two thirds of them. Measured across the
// stored corpus, replays were seeing 7-15Hz, with the rate set by CLIP LENGTH rather than by
// anything about the capture: the longer the set, the coarser its own record of itself.
//
// That made every threshold calibrated against a replay a threshold calibrated against a signal
// three times coarser than the one that ships. 1000 keeps a full-rate record of any set up to
// about 33 seconds, which covers the working range, and anything longer still degrades the same
// graceful way it always did.
//
// The cost is real but small next to what sits beside it. A full-rate 20s trace is about 20KB
// against 13KB today, and a bar set stores three of them (the averaged bar path plus a left and
// right arm path). That is tens of kilobytes per set, in a row that can also carry a couple of
// MEGABYTES of skeletonFrames -- and it is the skeleton frames, not these, that the offline
// queue drops first when a phone runs out of room.
const TRACE_MAX_POINTS = 1000;

// Decimates a raw world-space (meters) trace toward TRACE_MAX_POINTS points and
// converts it to cm relative to `origin`. The stride is a floor division, so the
// real ceiling is just under twice the target -- 3600 raw points take stride 3 and
// come back as 1200. That has always been true of this function; only the target
// changed. -- shared by the averaged bar-path
// trace and the independent left/right arm-path traces so all three use the
// same coordinate convention.
/**
 * WITHIN-SET FATIGUE, OR NOTHING -- never an impossible percentage.
 *
 * Loss is (first - last) / first, the VBT convention. Two things make that explode, and a real
 * set on 2026-09-21 hit both: a back squat reported **-220% velocity loss** on the athlete's own
 * screen, which reads as a broken app rather than as a number.
 *
 *  - The reference rep is not a rep. The first "rep" of a trace is often the un-rack or the
 *    settle: a short, slow fragment whose mean velocity is a fraction of a real rep's. Divide by
 *    that and any honest later rep looks like a hundreds-of-percent change. That set logged 5
 *    reps and the trace found 6, so its first entry was exactly this.
 *  - Velocity ROSE. On a warm-up weight an athlete speeds up through the set. That is a real
 *    observation, and "negative fatigue" is not the way to say it.
 *
 * A drop cannot exceed 100% (that would be a dead stop), and a rise past 100% means the first
 * rep was never a valid reference. Outside that band the honest answer is that this set has no
 * fatigue signal to report -- null, the same withholding this file already applies to a ROM it
 * cannot scale, rather than a figure whose only use is to be disbelieved.
 */
export const MAX_PLAUSIBLE_VELOCITY_CHANGE_PCT = 100;

export function velocityLossAcross(reps: { meanVelocityMps: number }[]): number | null {
  if (reps.length <= 1) return null;
  const first = reps[0].meanVelocityMps;
  const last = reps[reps.length - 1].meanVelocityMps;
  if (!(first > 0)) return null;
  const pct = Math.round(((first - last) / first) * 1000) / 10;
  if (!Number.isFinite(pct)) return null;
  return Math.abs(pct) > MAX_PLAUSIBLE_VELOCITY_CHANGE_PCT ? null : pct;
}

export function buildPathTrace(
  rawPoints: TrackedPoint[],
  origin: { x: number; y: number },
): PathTracePoint[] {
  if (rawPoints.length === 0) return [];
  const stride = Math.max(1, Math.floor(rawPoints.length / TRACE_MAX_POINTS));
  return rawPoints
    .filter((_, i) => i % stride === 0)
    .map((p) => ({
      // Whole milliseconds. These arrive as frame presentation times and land on values like
      // 2233.3333333333335 -- seventeen characters to place a sample inside a 33ms window, which
      // is most of a point's storage spent on precision nothing downstream can use. Rounding here
      // pays for a third of the extra points this file now keeps.
      t: Math.round(p.t),
      x: Math.round((p.x - origin.x) * 1000) / 10,
      y: Math.round((p.y - origin.y) * 1000) / 10,
      c: Math.round((p.confidence ?? 1) * 100) / 100,
      ...(p.source ? { s: p.source } : {}),
      ...(p.equipmentY != null ? { ey: Math.round((p.equipmentY - origin.y) * 1000) / 10 } : {}),
      // The equipment's own centre along the lift, earned or not (`ey` is only what an EARNED
      // box implies for the bar). Same origin and unit as y.
      ...(p.equipmentRawY != null ? { py: Math.round((p.equipmentRawY - origin.y) * 1000) / 10 } : {}),
      // The equipment box's long edge on this frame, same unit as y (2026-12-20): a plate read at
      // well under its real size was partly hidden, and its centre is not the plate's centre.
      ...(p.equipmentEdge != null ? { pe: Math.round(p.equipmentEdge * 1000) / 10 } : {}),
      // Each wrist on its own, same origin and unit as y (2026-12-18): when one side is hidden the
      // set can be read from the side the camera saw clearly (chooseBarTrack).
      ...(p.leftY != null ? { ly: Math.round((p.leftY - origin.y) * 1000) / 10 } : {}),
      ...(p.rightY != null ? { ry: Math.round((p.rightY - origin.y) * 1000) / 10 } : {}),
      ...(p.repaired ? { r: p.repaired } : {}),
    }));
}

// A brief camera dropout (an arm crossing in front of the bar, a chalk
// cloud, a lighting flicker) shouldn't corrupt what comes out the other
// end: with no interpolation, the next confident point after a gap looks
// like the bar teleported there in a single frame, and peak velocity gets
// computed from that one oversized step -- a fake spike with nothing to do
// with how the athlete actually moved. Below OCCLUSION_MIN_GAP_MS this
// never fires (that's just ordinary frame-to-frame spacing); above
// OCCLUSION_MAX_GAP_MS the dropout is long enough that guessing what
// happened in between would fabricate more than it recovers, so the caller
// sees the real gap untouched, same as before this existed.
export const OCCLUSION_MIN_GAP_MS = 70;
export const OCCLUSION_MAX_GAP_MS = 200;
const OCCLUSION_STEP_MS = 33;

// How much to discount an interpolated point's confidence relative to a
// straight blend of its two real neighbors' own confidence. These points
// are a straight-line GUESS bridging a real dropout, not a measurement --
// even when both real neighbors were highly confident, the guess itself
// shouldn't come back reporting as trustworthy as an actual reading would.
// Before this existed, these points left `confidence` unset, and every
// downstream consumer fell back to its OWN default for that -- `?? 1` in
// summarizeTrackedSet's outlier filters, Kalman-smoothing weights, and
// phantom-phase detection, but `?? 0.6` in computeRepTrustScores. Neither
// default reflected anything real about the gap being bridged, and the `?? 1`
// case meant a fabricated stretch of a rep could outrank most of the set's
// actual measurements (a real fused point's confidence tops out at 1 only
// when both the wrist and the implement read perfectly, see fuseSide) --
// exactly backwards for data nobody actually measured. Setting a real,
// blended-and-discounted value here instead means every consumer reads the
// same honest number.
const OCCLUSION_CONFIDENCE_DISCOUNT = 0.7;

// Linearly-interpolated points to splice in between `prev` and `curr` when
// the gap between them looks like a brief dropout rather than real motion
// -- empty array (nothing to insert) otherwise. Caller pushes these before
// pushing `curr` itself; `prev`/`curr` are never duplicated or altered.
export function interpolateOcclusionGap(
  prev: TrackedPoint,
  curr: TrackedPoint,
  maxGapMs = OCCLUSION_MAX_GAP_MS,
): TrackedPoint[] {
  const gap = curr.t - prev.t;
  if (gap < OCCLUSION_MIN_GAP_MS || gap > maxGapMs) return [];
  const steps = Math.floor(gap / OCCLUSION_STEP_MS);
  if (steps < 2) return [];
  // Missing confidence on a real neighbor shouldn't happen in practice
  // (every fused trace point carries one, see fuseSide) but falls back to 0
  // rather than 1 here -- an unmeasured neighbor is exactly the case where
  // trusting the gap between them is least justified.
  const prevConfidence = prev.confidence ?? 0;
  const currConfidence = curr.confidence ?? 0;
  const points: TrackedPoint[] = [];
  for (let i = 1; i < steps; i++) {
    const frac = i / steps;
    points.push({
      t: prev.t + gap * frac,
      x: prev.x + (curr.x - prev.x) * frac,
      y: prev.y + (curr.y - prev.y) * frac,
      z: prev.z + (curr.z - prev.z) * frac,
      confidence: (prevConfidence + (currConfidence - prevConfidence) * frac) * OCCLUSION_CONFIDENCE_DISCOUNT,
    });
  }
  return points;
}

// 5 samples was tuned back when every device was assumed to feed ~30fps --
// at 30fps that's ~165ms of averaging, enough to steady position jitter
// without smearing a fast rep. Left as a flat frame count, the same "5
// frames" describes half as much real-world smoothing once a device
// actually grants the 60fps bar-tracker-dialog.tsx now requests (see its
// getUserMedia constraints) -- framesForDuration below converts a fixed
// TIME target into however many frames that takes on THIS trace's own
// measured sample rate, so smoothing strength stays consistent in
// wall-clock terms regardless of what frame rate a given device actually
// negotiated.
const TARGET_SMOOTHING_MS = 165;

// Below this many samples between the bar starting to move and peak velocity, time-to-peak (and
// the EAI computed from it) stop being measurements and become a read-off of the sample grid.
//
// Measured, not guessed. Replaying the 13 stored bench captures -- 186 reps -- against a bar
// sensor's 0.26s reference: those traces sit at 6.9-14.1Hz, which puts a MEDIAN OF 5 velocity
// samples in a concentric phase and a minimum of 2. Every time-to-peak they produce is a
// multiple of the sample interval (0, 0.1, 0.2, 0.3...), 0.26 is not on that grid at all, and
// 31 of the 186 reps report exactly 0 -- which does not mean the bar peaked instantly, it means
// peak velocity landed on the first sample of the phase. A phase boundary reported as a
// measurement.
//
// 4 is the floor because it is the fewest samples that can place a peak with a sample either
// side of it AND resolve the interval to better than a third of the phase. It is not a claim
// that 4 is GOOD -- a 260ms time-to-peak wants 15Hz or better to carry two significant figures,
// which the 1000-point TRACE_MAX_POINTS cap now allows and the old 200-point cap did not. It is
// the point below which the number is certainly meaningless rather than merely coarse.
//
// EAI goes with it rather than being computed separately: it is peak velocity DIVIDED by
// time-to-peak, so a one-sample denominator inflates it by whatever the quantisation error
// happens to be. Withholding the numerator's partner and keeping the quotient would publish the
// same error with the evidence removed.
const MIN_SAMPLES_TO_PEAK = 4;

// Exported for jump-tracking.ts, which needs the same fps-independent
// window sizing for its own smoothing pass and landing-settle detection.
export function framesForDuration(points: { t: number }[], durationMs: number): number {
  if (points.length < 2) return 1;
  const avgIntervalMs = (points[points.length - 1].t - points[0].t) / (points.length - 1);
  if (avgIntervalMs <= 0) return 1;
  return Math.max(1, Math.round(durationMs / avgIntervalMs));
}

// Exported for jump-tracking.ts, which reuses this same smoothing +
// phase-segmentation pipeline on an ankle trace instead of a wrist/bar
// trace -- the zigzag logic below has no idea what it's tracking, so
// there's no reason to duplicate it for a second signal source.
//
// weights, when given, must be the same length as values -- one confidence
// (0-1) per sample -- and turns the plain average within each window into a
// confidence-weighted one: a frame the position fusion barely trusted (a
// misdetected wrist, a rejected tracker lock) contributes less to the
// smoothed value than a frame it trusted fully, rather than every frame in
// the window counting equally regardless of how good a reading it actually
// was. Omitting weights (every other caller -- jump-tracking.ts's ankle
// trace has no per-frame confidence to weight by) keeps the exact plain
// average this function always computed.
export function movingAverage(values: number[], window: number, weights?: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - Math.floor(window / 2));
    const end = Math.min(values.length, i + Math.ceil(window / 2));
    if (!weights) {
      const slice = values.slice(start, end);
      out.push(slice.reduce((a, b) => a + b, 0) / slice.length);
      continue;
    }
    let weightedSum = 0;
    let weightTotal = 0;
    for (let j = start; j < end; j++) {
      weightedSum += values[j] * weights[j];
      weightTotal += weights[j];
    }
    // Every weight in the window happened to be 0 (every sample fully
    // distrusted) -- fall back to this frame's own raw value rather than
    // dividing by zero or silently reporting 0.
    out.push(weightTotal > 0 ? weightedSum / weightTotal : values[i]);
  }
  return out;
}

// Kalman-filtered alternative to movingAverage for the primary saved-trace
// position signal. A moving average has no model of the bar's own motion --
// every sample in its window is just averaged together, blind to how much
// time actually separates them (a real problem across an occlusion gap,
// where framesForDuration's fixed frame-count window spans a much longer,
// unevenly-spaced stretch of wall-clock time than it does through a clean
// run of frames). A constant-velocity Kalman filter instead predicts
// forward from the bar's last known position+velocity using each frame's
// actual dt, then blends that prediction against the new measurement --
// weighted by how much this exact frame is trusted (same confidence input
// movingAverage's weights arg takes), rather than every frame in a window
// counting equally regardless of how good a reading it actually was.
// Forward-pass only (not a two-pass RTS smoother) -- still applied as a
// full post-hoc pass over the whole captured trace, same as
// movingAverage, just processed in time order.
export function kalmanSmooth(
  values: number[],
  times: number[],
  weights?: number[],
  /** The athlete's size over the calibration athlete's (statureRatioToCalibrationAthlete).
   *  Every variance below is a squared distance, so scaling them all by its square leaves the
   *  filter's gains -- and so its output, in proportion -- the same for a body of any size.
   *  1 (the default, and every take on file) is the filter exactly as it was. */
  distanceScale = 1,
): number[] {
  if (values.length === 0) return [];
  const variance = distanceScale * distanceScale;
  const out: number[] = new Array(values.length);
  let pos = values[0];
  let vel = 0;
  // Covariance for state [pos, vel] -- starts wide (the first sample is a
  // guess with no velocity information yet) and converges within a few
  // frames once real measurements start arriving.
  let pPos = variance;
  let pPosVel = 0;
  let pVel = variance;
  out[0] = pos;

  // How much the bar's velocity is allowed to drift per second ((m/s)^2 per
  // second) -- loose enough that a rep's real direction change (the top/
  // bottom of a rep) isn't lagged out by the model insisting on constant
  // velocity, tight enough that frame-to-frame position jitter still gets
  // smoothed away. Same qualitative trade-off TARGET_SMOOTHING_MS's window
  // duration makes for movingAverage, just expressed as an acceleration
  // variance instead of a window size.
  const processNoise = 4 * variance;
  // Position measurement noise (m^2) at full confidence -- roughly a 2cm
  // standard deviation, in line with typical pose-landmark position noise
  // in world-space meters. Scaled up (never down) as confidence drops, so a
  // barely-trusted frame pulls the filtered position only a little rather
  // than snapping to a misdetection the way an unweighted measurement
  // update would.
  const baseMeasurementNoise = 0.0004 * variance;

  for (let i = 1; i < values.length; i++) {
    const dt = Math.max((times[i] - times[i - 1]) / 1000, 1e-3);

    // Predict: F = [[1, dt], [0, 1]], process noise from a discretized
    // white-noise-acceleration model.
    pos += vel * dt;
    const q = processNoise;
    const predPPos = pPos + 2 * dt * pPosVel + dt * dt * pVel + (q * dt ** 3) / 3;
    const predPPosVel = pPosVel + dt * pVel + (q * dt * dt) / 2;
    const predPVel = pVel + q * dt;

    // Update: measurement is position only (H = [1, 0]).
    const confidence = weights ? Math.max(weights[i], 0.001) : 1;
    const measurementNoise = baseMeasurementNoise / confidence;
    const innovation = values[i] - pos;
    const s = predPPos + measurementNoise;
    const k0 = predPPos / s;
    const k1 = predPPosVel / s;
    pos += k0 * innovation;
    vel += k1 * innovation;
    pPos = (1 - k0) * predPPos;
    pPosVel = (1 - k0) * predPPosVel;
    pVel = predPVel - k1 * predPPosVel;

    out[i] = pos;
  }
  return out;
}

// A window's least-squares quadratic fit, evaluated at offset 0 (the
// window's center) -- computed fresh from the actual points every call
// (via the 3x3 normal-equations system, solved by Cramer's rule) rather
// than a hardcoded coefficient table, so it's correct by construction and
// naturally handles a truncated/asymmetric window (savitzkyGolay's own
// boundary handling below) with no special case. Falls back to a plain
// mean when there aren't enough points to fit a quadratic (never happens
// at window >= 3, only possible right at the very ends of a short trace).
function quadraticFitAtZero(offsets: number[], values: number[]): number {
  const n = offsets.length;
  let s0 = n,
    s1 = 0,
    s2 = 0,
    s3 = 0,
    s4 = 0;
  let t0 = 0,
    t1 = 0,
    t2 = 0;
  for (let k = 0; k < n; k++) {
    const x = offsets[k];
    const y = values[k];
    const x2 = x * x;
    s1 += x;
    s2 += x2;
    s3 += x2 * x;
    s4 += x2 * x2;
    t0 += y;
    t1 += x * y;
    t2 += x2 * y;
  }
  const det3 = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const M = [
    [s0, s1, s2],
    [s1, s2, s3],
    [s2, s3, s4],
  ];
  const D = det3(M);
  if (Math.abs(D) < 1e-9) return t0 / n;
  // Cramer's rule: the intercept `a` of y = a + b*x + c*x^2 is what we
  // want, since the fit's value at x=0 is just `a`.
  const Ma = [
    [t0, s1, s2],
    [t1, s2, s3],
    [t2, s3, s4],
  ];
  return det3(Ma) / D;
}

// Savitzky-Golay smoothing: at every point, fits a quadratic to the local
// window and takes the fit's value at the center, instead of movingAverage's
// flat mean. The two differ in exactly the case that matters for peak
// velocity: a flat mean can't represent curvature, so it systematically
// blunts a real peak (verified: smoothing a pure quadratic test signal with
// movingAverage introduces a real, nonzero bias; savitzkyGolay reproduces it
// exactly, since fitting a quadratic to quadratic data has zero residual by
// construction). Not a movingAverage replacement everywhere -- jump-tracking.ts
// still uses movingAverage for its own signal, unchanged -- this is specifically
// for summarizeTrackedSet's velocity curve, where peak-velocity fidelity is
// the point.
export function savitzkyGolay(values: number[], window: number): number[] {
  const out: number[] = [];
  const half = Math.floor(window / 2);
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - half);
    const end = Math.min(values.length, i + half + 1);
    if (end - start < 3) {
      const slice = values.slice(start, end);
      out.push(slice.reduce((a, b) => a + b, 0) / slice.length);
      continue;
    }
    const offsets: number[] = [];
    const slice: number[] = [];
    for (let k = start; k < end; k++) {
      offsets.push(k - i);
      slice.push(values[k]);
    }
    out.push(quadraticFitAtZero(offsets, slice));
  }
  return out;
}

// A barbell (or any tracked point) can't actually accelerate arbitrarily
// fast between two frames -- a tracking glitch (a wrist briefly "jumping" to
// a wrong position, e.g. passing in front of the chest on a bench press, per
// the comment on barPathDeviationCm below) produces an instantaneous position
// jump that implies an acceleration far beyond anything a real lift produces.
// This repairs that raw point (linear interpolation between its neighbors --
// same spirit as interpolateOcclusionGap above, just for an implausible jump
// instead of a time gap) before it ever reaches smoothing or a computed
// metric, rather than leaving a glitch for downstream code to somehow
// discount. MAX_PLAUSIBLE_ACCEL_G is deliberately generous (well above even
// an aggressive Olympic-lift pull's turnaround) so this only ever catches a
// genuine glitch, never a real explosive rep -- untuned against real footage
// (this sandbox has no camera to test against).
export const MAX_PLAUSIBLE_ACCEL_G = 6;

export function rejectImplausibleAccelerationSpikes(
  points: TrackedPoint[],
  maxAccelG = MAX_PLAUSIBLE_ACCEL_G,
): TrackedPoint[] {
  if (points.length < 3) return points;
  const maxAccelMps2 = maxAccelG * GRAVITY_MPS2;

  // Pass 1: flag every interior point whose local (3-point) acceleration
  // implies something physically impossible. A single one-frame glitch
  // shows up at THREE consecutive indices here, not just the glitched one
  // -- the jump into it (centered on the point before) and the jump back
  // out (centered on the point after) both look "impossible" too. Pass 2
  // below accounts for that instead of repairing each flagged point
  // in place, which would reach into a still-corrupt neighbor.
  const flagged = new Array(points.length).fill(false);
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const dt1 = (curr.t - prev.t) / 1000;
    const dt2 = (next.t - curr.t) / 1000;
    if (dt1 <= 0 || dt2 <= 0) continue;
    const v1 = (curr.y - prev.y) / dt1;
    const v2 = (next.y - curr.y) / dt2;
    const accel = Math.abs(v2 - v1) / ((dt1 + dt2) / 2);
    if (accel > maxAccelMps2) flagged[i] = true;
  }

  // Pass 2: repair each contiguous run of flagged points by linearly
  // interpolating between the nearest CONFIRMED-CLEAN point before and
  // after the run -- never from another flagged point, which is what made
  // a single-pass, repair-as-you-go version corrupt the glitch's own
  // clean neighbors too (their "impossible acceleration" was only ever an
  // artifact of being next to the real glitch, not a problem of their own).
  // The detection loop above only checks indices 1..length-2, so index 0
  // and the last index are never flagged -- every run is guaranteed a
  // clean point on both sides.
  const cleaned = points.map((p) => ({ ...p }));
  let i = 0;
  while (i < points.length) {
    if (!flagged[i]) {
      i++;
      continue;
    }
    let runEnd = i;
    while (runEnd < points.length && flagged[runEnd]) runEnd++;
    const before = points[i - 1];
    const after = points[runEnd];
    const span = after.t - before.t;
    for (let k = i; k < runEnd; k++) {
      const frac = span > 0 ? (points[k].t - before.t) / span : 0;
      cleaned[k] = {
        ...points[k],
        x: before.x + (after.x - before.x) * frac,
        y: before.y + (after.y - before.y) * frac,
        z: before.z + (after.z - before.z) * frac,
        repaired: points[k].repaired ?? "s",
      };
    }
    i = runEnd;
  }
  return cleaned;
}

// A TRACE THAT LEAVES AND COMES BACK FASTER THAN A BODY CAN MOVE (2026-12-08).
//
// The spike repair above fixes a jump of a frame or two: only the frames at the EDGES of a jump
// are flagged, so a wrong read that lasts half a second keeps its middle. On the 12-08 dumbbell
// press the hands read 3 to 4 metres away for 15 frames (0.5s) after the last rep and then came
// back. That one excursion became a 450cm "rep", the eight real 54cm presses fell under the
// relative amplitude gate, and the set reported one rep at 2.59 m/s.
//
// The rule: the trace jumps further than the athlete can reach (TELEPORT_MIN_JUMP_OF_STATURE of
// their height) at more than TELEPORT_SPEED_MULTIPLE times this tracker's top plausible speed,
// comes back the same way within TELEPORT_MAX_SECONDS, and lands within TELEPORT_RETURN_FRACTION
// of the jump from where it left. The size test is what keeps it off a real rep on a rough trace:
// without it the 09-29 bench set 7, whose presses are read in one or two frames, lost six of its
// nine reps to this rule (measured the day it was written). Those frames are replaced by a
// straight line between the last frame before and the first frame after, exactly as the spike
// repair does. A hand that really moved does not come back; a jump that does not come back is
// left alone. This filters samples, never a take (Rule #1). Shared: it is a rule about what a
// body can do, not a number fitted on a lift.
export const TELEPORT_SPEED_MULTIPLE = 2;
export const TELEPORT_MAX_SECONDS = 1.5;
export const TELEPORT_RETURN_FRACTION = 0.25;
export const TELEPORT_MIN_JUMP_OF_STATURE = 0.75;
// A JUMP LONGER THAN THE WHOLE BODY HAS NO TIME LIMIT (2026-12-11, round thirty-seven). The right
// single-arm row read the working hand 4.4 metres from where it was for 2.4 seconds while the
// athlete set up, then came back. 2.4s is past TELEPORT_MAX_SECONDS, so it was left in, became one
// 538cm "rep", and the eight real pulls fell under the relative amplitude gate: the set saved 2
// reps of 273cm. A hand cannot be further from itself than the athlete is tall, however long the
// wrong read lasts, so a jump of at least this share of the athlete's height that comes back the
// same way is repaired whatever its length. Under it the 1.5s limit stands, because a real move
// of under a body length can be held.
export const TELEPORT_NO_TIME_LIMIT_OF_STATURE = 1;
/** The jump floor when no height is on file: three quarters of a 2m body. */
export const TELEPORT_MIN_JUMP_FALLBACK_M = 1.5;
const TELEPORT_METRES_PER_INCH = 0.0254;

export function repairExcursionsThatComeBack(
  points: TrackedPoint[],
  maxPlausibleSpeedMps: number,
  heightIn?: number | null,
): { points: TrackedPoint[]; excursions: number; framesRepaired: number } {
  const untouched = { points, excursions: 0, framesRepaired: 0 };
  if (points.length < 3 || !(maxPlausibleSpeedMps > 0)) return untouched;
  const limit = maxPlausibleSpeedMps * TELEPORT_SPEED_MULTIPLE;
  const minJumpM =
    heightIn != null && heightIn > 0
      ? heightIn * TELEPORT_METRES_PER_INCH * TELEPORT_MIN_JUMP_OF_STATURE
      : TELEPORT_MIN_JUMP_FALLBACK_M;
  const beyondTheBodyM = minJumpM * (TELEPORT_NO_TIME_LIMIT_OF_STATURE / TELEPORT_MIN_JUMP_OF_STATURE);
  const stepSpeed = (a: TrackedPoint, b: TrackedPoint) => {
    const dt = (b.t - a.t) / 1000;
    return dt > 0 ? Math.abs(b.y - a.y) / dt : 0;
  };
  const cleaned = points.map((p) => ({ ...p }));
  let excursions = 0;
  let framesRepaired = 0;
  let i = 1;
  while (i < points.length) {
    const before = points[i - 1];
    if (stepSpeed(before, points[i]) <= limit) {
      i++;
      continue;
    }
    // THE JUMP IS THE WHOLE RUN OF TOO-FAST STEPS THE SAME WAY, not its first step. A stored trace
    // has already been through the spike repair, which redraws a one-frame jump as a ramp of two
    // or three frames; measured a step at a time, the 12-11 right row's 4.4m jump was three steps
    // of 1.45m. On the phone's raw points the run is one step and this is what it always was.
    const direction = Math.sign(points[i].y - before.y);
    let landed = i;
    while (
      landed + 1 < points.length &&
      stepSpeed(points[landed], points[landed + 1]) > limit &&
      Math.sign(points[landed + 1].y - points[landed].y) === direction
    ) {
      landed++;
    }
    const jump = points[landed].y - before.y;
    if (Math.abs(jump) < minJumpM) {
      i++;
      continue;
    }
    let back = -1;
    for (let k = landed + 1; k < points.length; k++) {
      if (Math.abs(jump) < beyondTheBodyM && (points[k].t - before.t) / 1000 > TELEPORT_MAX_SECONDS) break;
      const returned = Math.abs(points[k].y - before.y) <= Math.abs(jump) * TELEPORT_RETURN_FRACTION;
      if (returned && stepSpeed(points[k - 1], points[k]) > limit) {
        back = k;
        break;
      }
    }
    if (back < 0) {
      i++;
      continue;
    }
    const after = points[back];
    const span = after.t - before.t;
    for (let k = i; k < back; k++) {
      const frac = span > 0 ? (points[k].t - before.t) / span : 0;
      cleaned[k] = {
        ...points[k],
        x: before.x + (after.x - before.x) * frac,
        y: before.y + (after.y - before.y) * frac,
        z: before.z + (after.z - before.z) * frac,
        repaired: "x",
      };
    }
    excursions++;
    framesRepaired += back - i;
    i = back + 1;
  }
  return excursions > 0 ? { points: cleaned, excursions, framesRepaired } : untouched;
}

// A VELOCITY NEEDS A LONG ENOUGH BASELINE, AND 120fps DOES NOT GIVE IT ONE.
//
// Velocity is a rate, so the noise in it is the position noise DIVIDED BY dt. At 60fps the
// central difference spans 33ms and a pixel of landmark jitter is a small number; at 120fps it
// spans 16ms and the same jitter reads twice as fast. The capture moved to 120fps for the
// tracker's benefit and this function was left measuring frame-to-frame, so the plausibility
// gates downstream -- which were tuned against 60fps traces -- started rejecting real frames as
// impossibly fast.
//
// Measured on a real bench take, 2026-09-22: 352 of 460 frames "thrown out by the speed filter",
// 518 side-reads dropped, and the whole set came out as TWO tracked points with reps not
// segmented. The athlete's own bar sensor read a steady 0.78 m/s mean over the same ten reps.
//
// So the baseline is a DURATION, not a frame count: walk outward from each sample until at least
// MIN_VELOCITY_BASELINE_MS have passed, and divide by the time actually spanned. At 30fps that
// is the neighbouring frames and nothing changes; at 60fps it is still the immediate neighbours;
// at 120fps it widens to four frames, which is the same 33ms window the 60fps fixtures were
// tuned against. One rule, correct at every capture rate, with no per-rate constant to keep in
// step -- the same reasoning the arbiter's grip-width threshold follows.
const MIN_VELOCITY_BASELINE_MS = 33;

// A VELOCITY IS A DISTANCE OVER A TIME, AND THE DISTANCE HAS TO BE THE BAR'S.
//
// Position is measured end to end; speed is measured step to step. That difference is invisible
// until the tracked point WANDERS, and then it is the whole story: wandering inflates the path
// length the speed is summed from and leaves the end-to-end displacement alone.
//
// Scott's bench, 2026-09-23, against his bar sensor. Range of motion came back 6% low -- fine.
// Mean velocity came back 54% high and peak came back 103% high, on the same trace. The take
// contradicted itself without any sensor being needed to see it: 0.70 m/s over a 0.79s
// concentric is 55cm of travel, on a rep the same take measured at 36cm. The tracked point
// walked 1616cm over the set; the bar does about 720.
//
// So the fix is not a better threshold -- no cutoff separates wander from motion when a quarter
// of the samples are wander. It is to difference a SMOOTHED position, so a path that doubles
// back on itself between samples cannot be counted as travel. On that trace it takes the walked
// path from 1616cm to 841cm, converging on the 720cm the bar really covers, while the trace's
// own vertical range barely moves (147cm to 132cm). It removes wander, not motion, and that
// difference is the test -- any window that starts pulling the range down is erasing the lift.
//
// SMOOTHED FOR SPEED ONLY. The positions passed in are already Kalman-smoothed and are what
// range of motion, rep segmentation and bar path are measured from, and all three are close to
// the sensor today. This pass is local to the speed estimate so the things that work keep
// working. Untuned against more than one paired set -- the next one moves it.
export const VELOCITY_SMOOTHING_MS = 165;

function smoothForSpeed(
  points: TrackedPoint[],
  positions: number[],
  // THIS LIFT'S OWN WINDOW (2026-10-20), defaulted so every existing caller is unchanged. The
  // 165 default was fitted on ONE bench take (2026-09-23) and the comment above says so; the
  // registry lets a squat or a hinge carry its own once one has been filmed against the sensor.
  windowMs: number = VELOCITY_SMOOTHING_MS,
): number[] {
  const half = windowMs / 2;
  const out = new Array(positions.length);
  for (let i = 0; i < positions.length; i++) {
    let sum = 0;
    let n = 0;
    // By TIME, not by neighbour count, for the same reason the baseline below is a duration:
    // one rule that is correct at 30, 60 and 120fps with no per-rate constant to keep in step.
    for (let j = i; j >= 0 && points[i].t - points[j].t <= half; j--) {
      sum += positions[j];
      n += 1;
    }
    for (let j = i + 1; j < positions.length && points[j].t - points[i].t <= half; j++) {
      sum += positions[j];
      n += 1;
    }
    out[i] = n > 0 ? sum / n : positions[i];
  }
  return out;
}

/** The shared record's value for `speedLineFit`: the reported speed is the moving-average
 *  difference it has always been. */
export const SPEED_LINE_FIT_OFF = 0;

/**
 * THE REPORTED SPEED AS A FITTED SLOPE (2026-12-14, the squat's peak).
 *
 * The reported series averaged positions over a time window and differenced the result. On a
 * file read the samples are 33ms apart and that is sound. On the live path they arrive 25-50ms
 * apart, the average weighs whichever side has more samples, and the difference of two such
 * averages swings: the 12-14 squat (live) peaked 1.37/1.47/1.25 on three reps where the OVR read
 * 1.14/1.17/1.02, with the same 0.6-1.0cm of position noise the file-read squats carry, and its
 * peak went 1.25, 1.18, 1.22, 1.16 as the window went 130, 165, 200, 240ms.
 *
 * The slope of the least-squares line through every position within half the window either side
 * of a sample, against the samples' OWN times, does not care how they are spaced. That take
 * reads 1.15/1.14/1.24/0.95/1.05 against 1.14/1.13/1.17/0.92/1.02, and every file-read squat on
 * record reads within 0.02 of what it read before.
 */
function slopeSpeeds(points: TrackedPoint[], positions: number[], windowMs: number): number[] {
  const half = (windowMs + MIN_VELOCITY_BASELINE_MS) / 2;
  const speeds: number[] = new Array(points.length).fill(0);
  for (let i = 1; i < points.length - 1; i++) {
    let lo = i;
    let hi = i;
    while (lo > 0 && points[i].t - points[lo - 1].t <= half) lo--;
    while (hi < points.length - 1 && points[hi + 1].t - points[i].t <= half) hi++;
    if (hi - lo < 2) { lo = Math.max(0, i - 1); hi = Math.min(points.length - 1, i + 1); }
    let st = 0, sy = 0;
    const n = hi - lo + 1;
    for (let j = lo; j <= hi; j++) { st += points[j].t; sy += positions[j]; }
    const mt = st / n, my = sy / n;
    let num = 0, den = 0;
    for (let j = lo; j <= hi; j++) { const dt = (points[j].t - mt) / 1000; num += dt * (positions[j] - my); den += dt * dt; }
    speeds[i] = den > 0 ? Math.abs(num / den) : 0;
  }
  return speeds;
}

function computeSpeeds(
  points: TrackedPoint[],
  rawPositions: number[],
  // SMOOTHED FOR THE NUMBERS, RAW FOR THE DECISIONS, and the split is not cosmetic.
  //
  // The first cut of this smoothed unconditionally, and a stored capture's rep count moved from
  // 5 to 6 -- because trimPhaseToMovement reads this same series to decide where a phase starts
  // and stops, so a gentler speed curve moved the boundaries, which moved the durations, which
  // let a phantom rep through the duration-ratio filter. The fixture says 5 and the fixture is
  // a real take.
  //
  // So: anything that DECIDES something structural (where a phase begins, whether a rep is
  // real) keeps the series it was tuned against, and only the velocities Forge reports are
  // smoothed. A change that improves a number must not silently move a rep count.
  smoothed = false,
  // The smoothing window, when `smoothed` is true. Defaulted, and note what this can and cannot
  // reach: smoothForSpeed runs ONLY on the reported series, never the one trimPhaseToMovement
  // reads, so this moves the peak and the mean and can never move a rep count.
  windowMs: number = VELOCITY_SMOOTHING_MS,
  // This lift reads its reported speed as a fitted slope -- see slopeSpeeds. Reported series only.
  lineFit = false,
): number[] {
  if (smoothed && lineFit) return slopeSpeeds(points, rawPositions, windowMs);
  const positions = smoothed ? smoothForSpeed(points, rawPositions, windowMs) : rawPositions;
  const speeds: number[] = new Array(points.length).fill(0);
  for (let i = 1; i < points.length - 1; i++) {
    let lo = i - 1;
    let hi = i + 1;
    // Widen symmetrically where there is room, so the sample stays centred and the estimate
    // does not lag the motion; at the ends of the trace it widens whichever way it can.
    while (points[hi].t - points[lo].t < MIN_VELOCITY_BASELINE_MS) {
      const canLo = lo > 0;
      const canHi = hi < points.length - 1;
      if (!canLo && !canHi) break;
      if (canLo && (!canHi || i - lo <= hi - i)) lo--;
      else hi++;
    }
    const dt = (points[hi].t - points[lo].t) / 1000;
    if (dt <= 0) continue;
    speeds[i] = Math.abs(positions[hi] - positions[lo]) / dt;
  }
  return speeds;
}

// Same failure mode barPathDeviationCm's own comment describes below for
// position -- a wrist/bar briefly misdetected for one frame (occlusion
// recovery, the implement tracker latching onto the wrong point) -- hits
// velocity even harder: velocity is a rate, so one bad position reading
// turns into one absurd single-frame speed spike, and a raw Math.max
// reports that spike as if it were the athlete's real peak effort. The 95th
// percentile of a phase's speed samples is unmoved by the one or two worst
// frames in an otherwise clean phase (a concentric phase is comfortably
// more than 20 frames at 30fps), while still tracking genuine peak effort
// -- true peak velocity is reached over several consecutive frames, not a
// single isolated one, so trimming just the extreme tail costs nothing on a
// clean rep. peakIdx (for "time to peak velocity") lands on the first frame
// that actually reaches this robust peak, not necessarily the single
// highest raw sample -- that sample may be exactly the outlier the trim
// excluded.
//
// No loaded barbell squat/deadlift/press/row/curl in this feature's target
// population reaches anywhere near this in real concentric bar speed --
// published VBT data tops out around 1.5-2.2 m/s even for deliberately fast
// empty-bar/speed work. A reading above this is categorically a tracking
// artifact (a smoothing-window edge effect at the very start of a trace, a
// misdetected wrist for one frame), not a real rep -- excluded from both the
// peak and mean calculations below the same way an implausible single-frame
// POSITION jump is already rejected in bar-tracker-dialog.tsx, rather than
// being averaged in or reported as the set's peak effort.
export const MAX_PLAUSIBLE_LIFT_VELOCITY_MPS = 3;

// Below this, a frame's implement-tracker lock was too fresh/shaky to trust
// its position (and therefore the speed computed from it) at all -- same
// threshold computeArmDriveAsymmetry uses (as its own local constant,
// before this was hoisted) for the identical judgment call on a
// side-camera source, so robustPeakSpeed/plausibleMean's within-trace
// filtering and that cross-source gate agree on what "too unconfident to
// use" means. This is
// the "cold" half of the hot/cold problem the physical-ceiling filter next
// to it can't catch: MAX_PLAUSIBLE_LIFT_VELOCITY_MPS only rejects a frame
// reading IMPOSSIBLY FAST (a spike); a brief lock-loss-and-recover instead
// typically reads as an implausibly SLOW or FROZEN stretch, well under that
// ceiling, that the old filter let straight through into the mean/peak.
// 0.5, not the originally-hoisted 0.3 -- matches pose-tracking.ts's own
// MIN_VISIBILITY, the same "trust this frame's position" bar already
// established there for the identical landmark-confidence judgment call.
// 0.3 let too much marginal-confidence tracking (the implement barely
// re-acquired, not genuinely locked) still count as "confident enough,"
// which is exactly what let a low-quality stretch of frames dominate a
// rep's reported bar-path drift or velocity instead of being excluded.
export const MIN_TRACKING_CONFIDENCE = 0.5;

/** The most a rep's peak velocity may exceed its mean -- see the phaseStats peak bound. The
 *  bar sensor's ratio on a bench is 1.35-1.5; a squat's is higher; two is a spike. */
export const MAX_PEAK_TO_MEAN_RATIO = 2.0;

function robustPeakSpeed(
  speedsMps: number[],
  startIdx: number,
  endIdx: number,
  confidences?: number[],
  // THIS MOVEMENT'S GATES, not the pipeline's. Scott, 2026-10-06: "if we change the gate on med
  // ball throws it might change the gate on a golf swing and yes they are similar but very
  // different." Defaulted to the bar's own constants, so a caller that passes nothing behaves
  // exactly as it did -- see shared/camera-tunables-by-lift.ts.
  maxSpeedMps = MAX_PLAUSIBLE_LIFT_VELOCITY_MPS,
  minConfidence = MIN_TRACKING_CONFIDENCE,
): { peak: number; peakIdx: number; samplesInWindow: number; samplesBelowConfidence: number; usedRawFallback: boolean } {
  const samples: { v: number; idx: number }[] = [];
  let belowConfidence = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    if (confidences && confidences[i] < minConfidence) {
      belowConfidence++;
      continue;
    }
    samples.push({ v: speedsMps[i], idx: i });
  }
  const samplesInWindow = Math.max(0, endIdx - startIdx + 1);
  // Confidence filtering emptied the window (a genuinely bad stretch, not
  // just a couple of low frames) -- fall back to every raw sample rather
  // than reporting zero, same "never silently zero out a whole rep" stance
  // as the ceiling filter below.
  const pool0 =
    samples.length > 0
      ? samples
      : (() => {
          const raw: { v: number; idx: number }[] = [];
          for (let i = startIdx; i <= endIdx; i++) raw.push({ v: speedsMps[i], idx: i });
          return raw;
        })();
  const poolStats = { samplesInWindow, samplesBelowConfidence: belowConfidence, usedRawFallback: samples.length === 0 };
  if (pool0.length === 0) return { peak: 0, peakIdx: startIdx, ...poolStats };
  // Filtered out BEFORE the percentile trim runs -- the 95th-percentile trim
  // alone assumes only a handful of frames are bad, which doesn't hold when a
  // contiguous smoothing-window edge effect corrupts several consecutive
  // frames near the start of a trace (worst exactly where robustPeakSpeed's
  // own moving-average edge-effect note above applies hardest).
  const plausible = pool0.filter((s) => s.v <= maxSpeedMps);
  // Every remaining sample is above the physical ceiling -- the whole phase
  // was corrupted (a real rep never does this). The old behavior fell back
  // to the raw, over-ceiling pool here, which defeated the ceiling entirely
  // and reported the tracking glitch itself as the athlete's peak (e.g. a
  // reported "24 m/s" bar speed). Clamping to the ceiling keeps this
  // function's "never just report zero" stance -- still a non-zero,
  // physically-real number -- without ever surfacing an impossible one.
  if (plausible.length === 0) return { peak: maxSpeedMps, peakIdx: pool0[0].idx, ...poolStats };
  const sorted = [...plausible].sort((a, b) => a.v - b.v);
  const peak = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].v;
  const peakIdx = plausible.find((s) => s.v >= peak)?.idx ?? startIdx;
  return { peak, peakIdx, ...poolStats };
}

// Same outlier-exclusion reasoning as robustPeakSpeed's own comment -- a
// single physically-impossible OR untrustworthy-confidence frame shouldn't
// get to drag a phase's MEAN speed off just because it wasn't extreme
// enough to be the reported peak. Shared by summarizeTrackedSet's
// phaseStats and velocityForWindow below so both mean calculations get the
// same protection robustPeakSpeed already gives peak.
function plausibleMean(
  speeds: number[],
  confidences?: number[],
  maxSpeedMps = MAX_PLAUSIBLE_LIFT_VELOCITY_MPS,
  minConfidence = MIN_TRACKING_CONFIDENCE,
): number {
  if (speeds.length === 0) return 0;
  const confident = confidences
    ? speeds.filter((_, i) => confidences[i] >= minConfidence)
    : speeds;
  const pool0 = confident.length > 0 ? confident : speeds;
  const plausible = pool0.filter((v) => v <= maxSpeedMps);
  // Same clamp-instead-of-raw-fallback fix as robustPeakSpeed above -- see
  // its comment. A window entirely above the physical ceiling shouldn't get
  // to report its own impossible average as the rep's mean speed either.
  if (plausible.length === 0) return maxSpeedMps;
  return plausible.reduce((a, b) => a + b, 0) / plausible.length;
}

// Peak speed (m/s) over a short live segment -- e.g. the trace since the
// previous rep boundary -- for bar-tracker-dialog.tsx's live spoken
// velocity cue (see its own comment on why this exists alongside the
// precise batch pipeline: same "cheap live estimate now, precise pass at
// Stop" split the live rep counter above it already uses). Deliberately
// simpler than robustPeakSpeed's percentile trim: a live segment is only
// ~10-40 samples (one rep's worth at typical frame rates), too few for a
// stable 95th-percentile cut to mean anything, so this instead just
// excludes anything past the same physically-implausible ceiling
// robustPeakSpeed uses and reports the max of what's left -- a single bad
// frame skews a max more than a percentile would, but a live cue calling
// out an occasional slightly-high number is a much smaller cost than the
// latency a steadier estimator would add before it could speak at all.
// Null when there's too little data in the segment to say anything.
export function estimateLiveRepVelocityMps(segment: { t: number; y: number }[]): number | null {
  if (segment.length < 4) return null;
  let peak = 0;
  for (let i = 1; i < segment.length - 1; i++) {
    const dt = (segment[i + 1].t - segment[i - 1].t) / 1000;
    if (dt <= 0) continue;
    const speed = Math.abs(segment[i + 1].y - segment[i - 1].y) / dt;
    if (speed <= MAX_PLAUSIBLE_LIFT_VELOCITY_MPS && speed > peak) peak = speed;
  }
  return peak > 0 ? Math.round(peak * 100) / 100 : null;
}

// Splits a continuous vertical-position trace into alternating up/down
// phases using a running-extreme zigzag: a phase only ends once the
// position has retraced by minAmplitude from its peak/trough so far, not
// simply "moved the other way from the phase start". A rep returns close
// to its own starting height, so comparing against a fixed start point
// (rather than the most recent extreme) would miss the reversal almost
// entirely -- it wouldn't register until the *next* phase re-passed the
// previous phase's starting value.
export function segmentPhases(
  positions: number[],
  minAmplitude: number,
): { startIdx: number; endIdx: number }[] {
  const phases: { startIdx: number; endIdx: number }[] = [];
  if (positions.length < 2) return phases;

  let phaseStart = 0;
  let direction: 1 | -1 | 0 = 0;
  let extremeIdx = 0;

  for (let i = 1; i < positions.length; i++) {
    if (direction === 0) {
      if (positions[i] > positions[extremeIdx]) {
        direction = 1;
        extremeIdx = i;
      } else if (positions[i] < positions[extremeIdx]) {
        direction = -1;
        extremeIdx = i;
      }
      continue;
    }

    if (direction === 1) {
      if (positions[i] >= positions[extremeIdx]) {
        extremeIdx = i;
      } else if (positions[extremeIdx] - positions[i] >= minAmplitude) {
        phases.push({ startIdx: phaseStart, endIdx: extremeIdx });
        phaseStart = extremeIdx;
        direction = -1;
        extremeIdx = i;
      }
    } else {
      if (positions[i] <= positions[extremeIdx]) {
        extremeIdx = i;
      } else if (positions[i] - positions[extremeIdx] >= minAmplitude) {
        phases.push({ startIdx: phaseStart, endIdx: extremeIdx });
        phaseStart = extremeIdx;
        direction = 1;
        extremeIdx = i;
      }
    }
  }
  if (extremeIdx > phaseStart) {
    phases.push({ startIdx: phaseStart, endIdx: extremeIdx });
  }
  return phases;
}

/** How slow a sample has to be, as a share of its own phase's peak speed, before it counts as the
 *  bar not really moving yet. A tenth is the usual movement-onset convention in velocity-based
 *  training and is deliberately generous: it trims standing and pausing, not the slow start of a
 *  grind. */
const PHASE_MOVEMENT_ONSET_FRACTION = 0.1;

/**
 * THE PHASE IS EXTREME-TO-EXTREME. THE REP IS ONLY THE MOVING PART OF IT.
 *
 * segmentPhases splits the trace at turning points, so a phase runs from one extreme to the
 * next. Between reps of a squat the athlete stands at the top, and that standing time sits
 * INSIDE the phase -- the running extreme keeps creeping forward through the hold, because each
 * new sample of a noisy plateau is still the highest seen so far. So the phase's endpoints are
 * right for displacement and wrong for time.
 *
 * Measured against a calibrated reference on a 135lb five-rep squat: range of motion came back
 * at 73.6cm against 74.2cm, within a centimetre, while the concentric read 2.97s against a real
 * ~0.9s. Both numbers are computed from the same two indices. Distance was right and time was
 * 3.3x too long, which is exactly the signature of a pause being counted as part of the lift --
 * and it dragged mean velocity to 0.45x and mean power to 0.46x of the reference, since both
 * are distance over that time.
 *
 * So the timing window is trimmed to where the bar was actually moving, and the displacement
 * window is left alone. The threshold is a share of the phase's OWN peak, not an absolute speed:
 * a warm-up single and a near-limit grind have very different peaks, and any fixed m/s gate that
 * suits one misreads the other.
 *
 * Returns the original range when there is nothing to trim or the phase is too short to judge --
 * a trimmed window is never allowed to be empty.
 */
export function trimPhaseToMovement(
  speeds: number[],
  startIdx: number,
  endIdx: number,
): { startIdx: number; endIdx: number } {
  if (endIdx - startIdx < 2) return { startIdx, endIdx };
  let peak = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const v = Math.abs(speeds[i] ?? 0);
    if (Number.isFinite(v) && v > peak) peak = v;
  }
  if (!(peak > 0)) return { startIdx, endIdx };
  const onset = peak * PHASE_MOVEMENT_ONSET_FRACTION;

  let from = startIdx;
  while (from < endIdx && Math.abs(speeds[from] ?? 0) < onset) from++;
  let to = endIdx;
  while (to > from && Math.abs(speeds[to] ?? 0) < onset) to--;

  // Never collapse the window. A phase whose every sample reads below its own peak/10 is one
  // where the peak is a single spike in noise, and the untrimmed range is the honest answer.
  if (to - from < 2) return { startIdx, endIdx };
  return { startIdx: from, endIdx: to };
}

/**
 * THE CONCENTRIC IS MEASURED THE WAY A BAR SENSOR MEASURES IT: FROM THE BOTTOM TO THE TOP.
 *
 * trimPhaseToMovement trims on SPEED -- the window starts at the first sample above a tenth
 * of the phase's peak. Against a bar sensor (OVR, 135lb back squat, 2026-09-28) that read
 * 0.34 m/s mean concentric against the sensor's 0.79, and the rep-by-rep curves say why: at
 * the bottom of every rep the bar wobbled to 0.13-0.16 m/s for a few frames, dropped back to
 * near zero for half a second, and THEN drove. The speed trim started the clock on the wobble,
 * so the pause was counted as lifting. Anchoring on the peak instead and walking back to the
 * last sample where the bar was still AT the bottom (within a couple of centimetres of the
 * phase's own start height) puts the onset where the sensor puts it: the moment the bar left
 * the bottom for good. The end is the mirror: the first sample after the peak where the bar
 * has arrived within the same margin of the top.
 *
 * A sensor's "average velocity" is range of motion over that window. The caller computes it
 * that way too (see phaseStats), so the same two numbers the sensor reports are the two this
 * reports, and a scale error shows up in both the same way instead of hiding in one.
 *
 * The margin is ONE CENTIMETRE, fixed, and that number was fitted to two sensor sets at once.
 * On the squat above the bar wobbled 1.7cm off the bottom, sank back to 1.0cm and then drove;
 * the sensor's 0.9s window starts at that 1.0cm sample, and a margin of 1cm lands there while
 * a share of range (1.8cm) lands at the drive and reads 0.7s. On a paused-nowhere bench (the
 * fixture in overlong-phantom-rep.test.ts, sensor mean 0.75 m/s) the same centimetre trims one
 * sample off each end of the phase and comes out at the sensor's number. Never collapses the
 * window; a phase with no usable travel comes back untrimmed, as before.
 */
export const TRAVEL_ONSET_MARGIN_M = 0.01;

/**
 * AND THE MARGIN KNOWS WHICH LIFT IT IS TRIMMING. Scott, 2026-09-29: "Squat and bench are
 * technically different no? The camera knows that it's filming before so we could
 * differentiate." It does, and they are: a squat's bottom has the wobble and the sit the
 * centimetre above was fitted to skip; a touch-and-go bench has neither, and its lockout is
 * tight. Against the sensor's own per-rep windows (its range over its mean) on the three
 * bench sets of 2026-09-29, a centimetre trimmed the window 6%, 0% and 9% short, half a
 * centimetre ran 4%, 12% and 2% long, and three quarters sits between; on the squat, three
 * quarters of a centimetre moved the onset two samples into the sit. Same table shape as
 * MIN_ROM_FRACTION_OF_HEIGHT: keyed by the movement the exercise already declares, the
 * centimetre for anything not listed.
 */
export const TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M: Record<string, number> = {
  horizontal_press_or_row: 0.0075,
};
export function travelOnsetMarginFor(romKind: string | null | undefined): number {
  return (romKind && TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M[romKind]) || TRAVEL_ONSET_MARGIN_M;
}

/** THE CONCENTRIC WINDOW IS WHERE THE BAR WAS MOVING: bounded by a fraction of the rep's own
 *  peak speed, the way a bar sensor defines it.
 *
 *  The travel margin (trimPhaseToTravel, a centimetre or three quarters of one) was fitted to
 *  two takes and held on the benches, then failed on the back squat beside OVR, 2026-10-01:
 *  a dead-flat 0.6s sit in the hole within a centimetre of the bottom, and the centimetre
 *  margin counted the sit as lifting. Windows of 1.0-1.2s against the sensor's 0.68-0.84, mean
 *  velocity 0.65 against 1.00 with the range of motion within 4%. A margin in centimetres
 *  cannot know a 70cm squat from a 36cm press, and a share of range lands on the drive.
 *
 *  A speed threshold knows neither and needs neither: the window opens at the last sample
 *  before the peak where the bar was still under DRIVE_ONSET_FRACTION of that rep's peak speed
 *  and closes at the first sample after it that drops under the same line. Replayed through
 *  this on the squat: 0.73, 0.67, 0.60, 0.67, 0.63 against the sensor's 0.71, 0.68, 0.70,
 *  0.73, 0.84 at a tenth of the peak. Swept through the real pipeline on six sensor-paired
 *  sets, the set windows against the sensor's: at 0.10 every take read about 7% short (squat
 *  0.67/0.73, bench 7 0.44/0.475, bench 10 0.45/0.48); at 0.07 the three clean benches land
 *  within 4% (0.46/0.475, 0.49/0.48, 0.50/0.47) and the squat 11% long (0.81/0.73) on a slow
 *  first drive. Seven hundredths it is; the next sensor-paired squat says whether the long
 *  side is the fraction or that take. Decided on speedsMps (the decision array), never the
 *  reported one. Falls back to the travel margin when the window would collapse, so a rep is
 *  never left without one.
 *
 *  REFITTED TO 0.04 ON 2026-10-07, OFF THIRTEEN SENSOR-PAIRED SETS AND NO NEW FILMING. Seven
 *  hundredths was fitted on six sets against three clean benches. There are thirteen now -- five
 *  bench sets from 09-29/09-30, the oblique bench, the 10-02 bench, row and push press, two back
 *  squats, and the shoulder press, row and bench of 10-07 -- and every one of them stores its own
 *  trace, so the fit is a replay, not a lift. Scott, 2026-10-07: "calibrate the numbers so we can
 *  get more accurate without lifts."
 *
 *  THE QUANTITY FITTED IS THE SENSOR'S OWN CONCENTRIC TIME, which it reports with none of Forge's
 *  scale in it: its range of motion over its mean velocity. That matters, because the scale error
 *  and the timing error were read as one thing for three sessions (docs/camera-tracking-notes.md,
 *  "Three lifts beside OVR, build 634"). Scored on the window itself across all thirteen, median
 *  |error| is 11.4% at 0.07 and 7.4% at 0.04, and leave-one-out picks 0.03 or 0.04 with every
 *  single set withheld in turn -- never 0.07.
 *
 *  Scored on the number the athlete actually reads, the set's mean velocity, excluding the four
 *  sets whose REP COUNT is wrong (a miscounted set has a different fault and may not be allowed
 *  to choose a timing constant -- at 0.07 those four read +113%, +114%, +20% and +2%):
 *
 *      fraction   median |err|    rms     bias
 *      0.07           17.2%      21.4%    +0.9%
 *      0.05           15.6%      19.6%    -3.1%
 *      0.04           10.4%      19.0%    -4.4%    <- rms minimum
 *      0.03            8.7%      19.2%    -8.7%
 *      0.02            7.2%      20.1%   -12.0%
 *
 *  0.03 and below buy a little median by paying in BIAS, which is the worse error of the two: a
 *  bias moves every athlete's number the same way, a spread does not. 0.04 is the rms minimum on
 *  the window AND on the mean, with the smallest bias of the candidates that improve on 0.07.
 *  Across all thirteen it takes the mean's median error from 20.0% to 10.4% and its rms from
 *  48.2% to 36.2%.
 *
 *  IT CANNOT CHANGE WHICH REPS EXIST, checked rather than assumed: the drive window is REPORTED,
 *  while the travel window is what every phantom and rack-move filter was fitted on (see the
 *  two-windows comment in phaseStats). Every fraction swept from 0.10 to 0.01 returned exactly
 *  the same rep count on all thirteen sets.
 *
 *  SHARED, NOT PER-LIFT. This is the default all 269 filmable things are handed and it moves for
 *  them together -- right, because it was fitted across five movements (bench, row, push press,
 *  back squat, shoulder press) and is a property of how a bar sensor defines a concentric, not of
 *  any one lift. FITTED_OVERRIDES stays empty. See CLAUDE.md, "What 'its own numbers' means." */
export const DRIVE_ONSET_FRACTION = 0.04;

/** A HOLE IN A REP PAST THIS MANY MEDIAN SAMPLE INTERVALS STARVES IT. The same line
 *  trace-sampling.ts draws for a take's dropouts (3x the median), applied inside one phase: a
 *  rep that lost a quarter of a second of its own drive is measured on what came back, and what
 *  came back on the 2026-11-05 Romanian deadlift's rep 1 was 45.6cm of a 61.2cm pull with a
 *  30cm jump between two consecutive samples. Its row stays, with the gap written on it; the
 *  set's range of motion, mean and peak are taken over the reps that were whole. A RULE, shared
 *  by every lift, the way the set-mean window and the direction rule are. */
export const SAMPLE_STARVED_GAP_MULTIPLE = 3;
/** AND THE HOLE HAS TO HOLD THE REP. A gap alone is not starvation: measured across every stored
 *  take (2026-11-05), gaps past 3x the cadence sit inside 20 reps of nine takes, and on the two
 *  of those with a sensor beside them leaving the rep out moved the set AWAY from it -- a gap
 *  the bar sat still through (the press's set-2 rep 4, 0.208s and 0.0cm) loses nothing. What
 *  starves a rep is distance that was never sampled: today's rep 1 had 29.8cm of its 48.6cm
 *  phase inside its one hole. The line is half the phase's distance; it catches that rep and a
 *  09-29 bench rep (0.1s, 32.2 of 57.2cm) and no rep on a sensor-paired take. */
export const SAMPLE_STARVED_MIN_DISTANCE_SHARE = 0.5;
/** AND A LONG HOLE STARVES A REP ON LESS (2026-11-23). The RDL set 2 of round twenty-five had
 *  somebody walk between the camera and the bar twice, on purpose; rep 4 lost 0.634s (19 of its
 *  own frames) holding 42% of its distance, read 119cm against the sensor's 25.7in, and stayed
 *  "whole" because 42% is under half. A hole that long is not a blink: past this many median
 *  intervals, a quarter of the phase's distance inside it is enough. */
export const SAMPLE_STARVED_LONG_GAP_MULTIPLE = 10;
export const SAMPLE_STARVED_LONG_GAP_MIN_DISTANCE_SHARE = 0.25;

export function trimPhaseToDrive(
  speeds: number[],
  startIdx: number,
  endIdx: number,
  peakIdx: number,
  fraction: number = DRIVE_ONSET_FRACTION,
): { startIdx: number; endIdx: number } | null {
  if (endIdx - startIdx < 2) return null;
  if (!(peakIdx > startIdx && peakIdx < endIdx)) return null;
  const peak = speeds[peakIdx];
  if (!(peak > 0)) return null;
  const threshold = peak * fraction;
  let from = peakIdx;
  while (from > startIdx && speeds[from - 1] >= threshold) from--;
  let to = peakIdx;
  while (to < endIdx && speeds[to + 1] >= threshold) to++;
  if (to - from < 2) return null;
  return { startIdx: from, endIdx: to };
}

export function trimPhaseToTravel(
  positions: number[],
  startIdx: number,
  endIdx: number,
  peakIdx: number,
  margin: number = TRAVEL_ONSET_MARGIN_M,
): { startIdx: number; endIdx: number } {
  if (endIdx - startIdx < 2) return { startIdx, endIdx };
  if (!(peakIdx > startIdx && peakIdx < endIdx)) return { startIdx, endIdx };
  const startY = positions[startIdx];
  const endY = positions[endIdx];
  const rom = Math.abs(endY - startY);
  if (!(rom > 0)) return { startIdx, endIdx };
  // Walk back from the peak to the last sample still at the bottom.
  let from = startIdx;
  for (let i = peakIdx - 1; i >= startIdx; i--) {
    if (Math.abs(positions[i] - startY) <= margin) {
      from = i;
      break;
    }
  }
  // Walk forward from the peak to the first sample that has reached the top.
  let to = endIdx;
  for (let i = peakIdx + 1; i <= endIdx; i++) {
    if (Math.abs(positions[i] - endY) <= margin) {
      to = i;
      break;
    }
  }
  if (to - from < 2) return { startIdx, endIdx };
  return { startIdx: from, endIdx: to };
}

/**
 * A REP ENDS WHEN THE BAR COMES TO REST. WHAT HAPPENS AFTER A REST IS NOT THE REP.
 *
 * Romanian deadlift set 2 beside the OVR, 2026-11-05 (135x8, build 712): the sensor counted
 * eight, Forge seven. The eighth drive is in the trace -- 59cm up in 0.75s, the same shape as the
 * seven before it -- and then the athlete stood at lockout with the bar for two seconds while the
 * recording ran on, the bar drifting 2cm up and then 8cm up again as they shrugged and stepped.
 * segmentPhases ends a phase only on a REVERSAL of at least the gate, so the drive, the hold and
 * the drift were one 2.8-second "concentric" whose travel window ran to the drift's end, and the
 * overlong rack-move test (2.5x the median duration) deleted the whole thing as a re-rack. A
 * filmed rep got no row, which is the failure Rule #1 exists to refuse.
 *
 * The rule: walking forward from the phase's peak, the first sample from which the bar stays
 * within the travel margin for REST_AT_TOP_SECONDS is where the bar came to rest, and if the
 * phase then goes on to a point further than the margin from that rest, the rep ended AT the
 * rest and the rest of the phase is a hold with something after it. Everything measured on the
 * rep (its travel and drive windows, its distance, its gaps) reads to the rest; the phase itself
 * keeps its segmenter endpoints, so alternation is untouched and no count changes by this.
 *
 * A full second motionless is a hold, not a sticking point: a grinding stall at a sticking point
 * is slower than that and still moving, and a rep that genuinely stopped dead for a second
 * mid-lift is reported to the stop (Rule #1: it keeps its row and its distance to there).
 *
 * AND A REST THE PHASE ENDS INSIDE IS STILL A REST -- 2026-11-09, round twelve, and this is the
 * half the rule shipped without.
 *
 * The first version said it was "inert by construction on every rep that reverses out of its top:
 * there the phase ENDS within the margin of the rest, so no cut is made and every number reads as
 * before -- a paused lockout followed by the lowering is unchanged, because its rest is where the
 * phase already ends." Every clause of that is true about the phase's ENDPOINT and wrong about
 * its DURATION. The pause sits INSIDE the phase, the concentric window runs to the phase's end,
 * and so the standing time is counted as lifting. "Every number reads as before" was the defect,
 * said out loud and mistaken for a guarantee.
 *
 * What it cost, measured: the 2026-11-09 back squat stood 0.20-0.37s at lockout between reps and
 * Forge read the set at 0.43 m/s against the sensor's 0.72, **-40.3%**, with a 54% "velocity
 * loss" across a set the sensor says was flat (0.78 / 0.71 / 0.70 / 0.71 / 0.74) -- the decay was
 * each successive rep absorbing a slightly longer pause. Its range of motion was -8.3%, so the
 * distance was nearly right and the CLOCK was the whole of it.
 *
 * THE RULE AS SHIPPED COULD ONLY EVER FIRE ON THE LAST REP OF A SET, which is why nothing caught
 * it: a full second of stillness is something an athlete gives you after the last rep (the
 * 2026-11-05 RDL's 2.1s lockout, the take it was fitted on) and never between two reps. On the
 * 11-09 squat it fired exactly once, on rep 5, where he stood 3.1s before racking.
 *
 * So the second's worth of stillness is a CONFIRMATION window, not the definition of a rest, and
 * when the phase ends before it elapses there is still something to cut: the standing time from
 * the arrival to the phase's end. That case needs its own floor, REST_AT_TOP_MIN_SECONDS, because
 * the alternative reading -- cut wherever the bar is briefly within the extent -- would eat the
 * deceleration dwell at the top of a rep that reverses straight out of it.
 *
 * NOT FIXED WITH THE SQUAT'S OWN `driveOnsetFraction`, and that was measured before this was
 * written: swept over the five sensor-paired squat takes, 0 (the shipped value, round nine) gives
 * a median |error| of 1.4% on the four takes with no pause and -39.6% on this one; 0.04 drags
 * this one only to -14.8% and pushes the other four from about +1.5% to +3-7%. A per-lift knob
 * cannot separate "he paused" from "he lifted slowly", because it is a speed threshold and a
 * standing bar and a slow bar differ in DURATION, not in speed. The rest rule can, and it is
 * inert on a take with no pause -- which is what makes it shareable (see "what 'its own numbers'
 * means" in CLAUDE.md: a NUMBER somebody could fit from one take is per-lift, a RULE is shared).
 */
export const REST_AT_TOP_SECONDS = 1.0;
/** THE FLOOR FOR THE CASE ABOVE: how long the bar must have been standing, when the phase ends
 *  before REST_AT_TOP_SECONDS can elapse, before that counts as the rep being over.
 *
 *  It is a different question from REST_AT_TOP_SECONDS and needs its own number. That one asks
 *  "is this a hold rather than a sticking point", with the whole rest of the phase available to
 *  answer it. This one asks "did the bar ARRIVE, or is this the last few centimetres of
 *  deceleration", with only the tail of the phase to answer it, and the thing it must not do is
 *  cut into a rep that reverses straight out of its top.
 *
 *  Fitted on the corpus, never on the one take that prompted it -- see the sweep in
 *  docs/camera-tracking-notes.md, "Round twelve". */
export const REST_AT_TOP_MIN_SECONDS = 0.4;
/** A tail slower than this share of the rep's own peak speed is a creep, not the lift. An
 *  admitted guess (the 2026-12-14 RDL crept at 5-9% of its peak, with bursts to 18%; a rep that
 *  reverses out of its top spends about 0.1s under this share). */
export const CREEP_FRACTION_OF_PEAK = 0.2;
/** A creep shorter than this is the ordinary deceleration into the top and is left alone. */
export const CREEP_MIN_SECONDS = 0.4;

/**
 * WHERE THE PULL ENDED WHEN THE BAR CREPT INTO ITS HOLD (2026-12-14).
 *
 * restArrivalAfterPeak finds the hold as the first second in which the bar moves under four
 * margins. A bar that arrives and then creeps a few centimetres a second (the athlete standing
 * taller before the hold) is not at rest by that test, so the rep's clock ran through the creep.
 * Called only for a rep whose end a rest already cut: walking back from that end, a run of
 * samples all slower than CREEP_FRACTION_OF_PEAK of the rep's peak, lasting CREEP_MIN_SECONDS or
 * more, is the creep, and the rep is reported to where it began. A rep with no rest is not
 * touched, so a slow grind in the middle of a rep cannot be cut here.
 */
export function creepStartBeforeRest(
  speeds: number[],
  times: number[],
  peakIdx: number,
  endIdx: number,
  peakSpeed: number,
): number {
  if (!(peakSpeed > 0) || !(endIdx > peakIdx)) return endIdx;
  let start = endIdx;
  while (start - 1 > peakIdx && Math.abs(speeds[start - 1]) < CREEP_FRACTION_OF_PEAK * peakSpeed) start--;
  if (start === endIdx) return endIdx;
  return (times[endIdx] - times[start]) / 1000 >= CREEP_MIN_SECONDS ? start : endIdx;
}

/**
 * WHERE THE DRIVE ENDED AFTER THE BAR CAME WITHIN REACH OF ITS REST (2026-12-21). Walking forward
 * from the arrival, the lift goes on for as long as the bar is still moving at this lift's own share
 * of the rep's peak or more (`restDriveEndFraction`); the first slower sample is where it ended. A
 * bar that arrives slower than that ends at the arrival, as before.
 */
export function driveEndAfterArrival(speeds: number[], arrivalIdx: number, phaseEndIdx: number, peakSpeed: number, fractionOfPeak: number): number {
  if (!(peakSpeed > 0) || !(fractionOfPeak > 0)) return arrivalIdx;
  const stillDriving = (i: number) => Math.abs(speeds[i]) >= fractionOfPeak * peakSpeed;
  let end = arrivalIdx;
  while (end + 1 <= phaseEndIdx && stillDriving(end + 1)) end++;
  return end;
}

/**
 * A REP STARTS THE LAST TIME THE BAR LEAVES THE BOTTOM (round forty, 2026-12-15).
 *
 * Bench rep 1 read 0.29 m/s against the OVR's 0.61: the bar reached the chest at 10.17s, the hands
 * were lost for a third of a second (a lone-hand point then a 10cm jump), and the bar was back at
 * the chest at 10.87s before the press. The phase began at the first bottom, so the press's clock
 * ran 1.15s. The single-arm row's left rep 1 read 0.49 against 0.99 the same way: the dumbbell sat
 * at the hang for half a second inside its phase before the pull.
 *
 * Mirror of the rest-at-top rule, with its numbers: "the bottom" is within REST_AT_TOP_EXTENT_MARGINS
 * travel margins of where the phase starts, and the drive starts at the last sample there before
 * the peak only when that is REST_AT_TOP_MIN_SECONDS or more after the phase began. On a rep that
 * leaves the bottom straight away the bar is past those few centimetres in about a tenth of a
 * second, so nothing moves. Reporting only: which reps exist is decided before this is read.
 */
export function lastDepartureFromBottom(
  positions: number[],
  times: number[],
  startIdx: number,
  peakIdx: number,
  margin: number,
  minSeconds: number = REST_AT_TOP_MIN_SECONDS,
): number {
  if (!(margin > 0) || !(peakIdx > startIdx)) return startIdx;
  const bottom = positions[startIdx];
  for (let i = peakIdx - 1; i > startIdx; i--) {
    if (Math.abs(positions[i] - bottom) <= REST_AT_TOP_EXTENT_MARGINS * margin) {
      return (times[i] - times[startIdx]) / 1000 >= minSeconds ? i : startIdx;
    }
  }
  return startIdx;
}

/** How far the bar may creep inside that second and still be at rest, in travel margins: four
 *  (4cm on a 1cm margin, 3cm on the bench's 0.75). The 2026-11-05 hold crept 2cm in its second,
 *  the 2026-10-19 hold 3cm; a bar moving 4cm in a second is at a tenth of the slowest rep mean
 *  in the corpus, and a grinding sticking point moves faster than that. */
export const REST_AT_TOP_EXTENT_MARGINS = 4;

export function restArrivalAfterPeak(
  positions: number[],
  times: number[],
  peakIdx: number,
  endIdx: number,
  margin: number,
  restSeconds: number = REST_AT_TOP_SECONDS,
  minRestSeconds: number = REST_AT_TOP_MIN_SECONDS,
  /** Cut a whole-second stand that the phase ENDS in, at its arrival (the reporting end). */
  cutStandThePhaseEndsIn = false,
): number | null {
  if (!(peakIdx >= 0 && peakIdx < endIdx) || !(margin > 0) || !(restSeconds > 0)) return null;
  // "At rest" is the bar moving less than two margins in a whole second -- an EXTENT over the
  // window, not a distance from its first sample, because a held bar creeps (the 2026-11-05 hold
  // drifted 2cm over its two seconds, never a centimetre inside any one second) and a creep is
  // not a lift.
  const towardTop = Math.sign(positions[endIdx] - positions[peakIdx]) || 1;
  for (let r = peakIdx + 1; r < endIdx; r++) {
    let lo = positions[r];
    let hi = positions[r];
    let still = true;
    let reachedRest = false;
    for (let j = r + 1; j <= endIdx; j++) {
      lo = Math.min(lo, positions[j]);
      hi = Math.max(hi, positions[j]);
      if (hi - lo > REST_AT_TOP_EXTENT_MARGINS * margin) {
        still = false;
        break;
      }
      if (times[j] - times[r] >= restSeconds * 1000) {
        reachedRest = true;
        break;
      }
    }
    if (!still) continue;
    if (!reachedRest) {
      // THE PHASE ENDS INSIDE THE REST. The first version returned null here, on the reasoning
      // that there was "nothing after it to cut" -- true of the bar's POSITION and false of the
      // rep's CLOCK, which runs to the phase's end whether or not the bar is still moving. What
      // is cut is the standing time itself, and the only thing in question is whether there is
      // enough of it to call an arrival rather than the last of the deceleration. See the
      // docblock above for the 2026-11-09 squat this cost 40% of its mean velocity on.
      if (times[endIdx] - times[r] < minRestSeconds * 1000) return null;
      // AND IT IS CUT AT THE ARRIVAL, NOT AT `r`. `r` is where the bar stopped moving MORE than
      // the extent allowance -- up to four margins, so up to 4cm, short of where it finally got.
      // Returning it throws those last centimetres of real travel away with the standing time and
      // reads the mean HIGH: measured across the corpus, cutting at `r` moved three takes that
      // have no pause in them at all 1.0-2.6 points further from their sensors (the 09-29 bench
      // set 7, the 10-30 press set 1, the 11-06 bench). Walking forward to where the bar first
      // comes within ONE margin of the furthest it reached keeps the travel and drops only the
      // stand. This is the "the arrival sits a few centimetres of deceleration before the top"
      // caveat the first version of this rule raised, paid for properly rather than avoided by
      // not cutting at all.
      const top = towardTop > 0 ? hi : lo;
      for (let j = r; j <= endIdx; j++) {
        if (Math.abs(positions[j] - top) <= margin) return j;
      }
      return r;
    }
    // The bar came to rest at r. Only a phase that goes on PAST the rest is cut there -- past the
    // furthest the rest itself reached, not past r: the arrival sits a few centimetres of
    // deceleration before the top, and a rep that reverses out of a paused lockout must read to
    // its top and stay whole.
    const restTop = towardTop > 0 ? hi : lo;
    if ((positions[endIdx] - restTop) * towardTop > margin) return r;
    // THE PHASE ENDS IN A WHOLE-SECOND STAND (2026-11-23, the squat's rep 5: at lockout 0.27s after
    // its peak, then standing still 1.0s until the phase closed, so its mean read 0.43-0.51 against
    // the OVR's 0.73). A stand shorter than a second is cut by the branch above; a longer one fell
    // through to "no cut", so the longer the athlete stood the slower the rep read. For the
    // REPORTING end it is cut the same way, at the arrival; the rep-DECIDING call leaves this off,
    // so which reps exist does not move.
    if (!cutStandThePhaseEndsIn) return null;
    for (let j = r; j <= endIdx; j++) {
      if (Math.abs(positions[j] - restTop) <= margin) return j;
    }
    return r;
  }
  return null;
}

/**
 * A PHASE WITH HALF A REP'S REVERSAL INSIDE IT IS TWO PHASES, NOT ONE LONG ONE.
 *
 * Set 5 on build 571 (bench, OVR beside it, 270 of 629 bar points carried from a lone hand):
 * the athlete's count chose a 28cm gate, and three pairs of real presses had a dip between them
 * of 24-27cm -- under the gate, so each pair became one "concentric" 1.4-2.2 seconds long, and
 * the overlong test deleted them as rack moves. Ten reps became eight (then 1.11 m/s against
 * the sensor's 0.77, because what survived at the front was the un-rack). The finer gate on
 * the ladder split them correctly but over-counted elsewhere, so the count picked the coarse
 * one.
 *
 * The fix is not a finer gate everywhere (that is the over-count) and not a looser overlong
 * test (a rack move really is long). It is to look INSIDE a long phase: if the bar went most
 * of the way back down and then up again -- a reversal of at least MERGED_PHASE_MIN_DIP of the
 * set's median amplitude -- that is a rep boundary the gate happened to be too coarse for, and
 * the phase is three: up, the dip, up again. Only a phase at least MERGED_PHASE_MIN_SPAN_RATIO
 * times the median span is examined, because a normal rep's lockout jitter is a few
 * centimetres and never half a rep. Alternation is preserved by construction. A dip under the
 * threshold is left alone and the phase keeps its fate under the tests below.
 */
export const MERGED_PHASE_MIN_DIP = 0.5;
export const MERGED_PHASE_MIN_SPAN_RATIO = 1.5;

/** How much larger than the set's own median a first or last concentric may be before it reads
 *  as a rack move rather than a rep. Lifted out of `summarizeTrackedSet` 2026-10-20 so it could
 *  take its place in the per-lift registry (`edgeOversizedAmplitudeRatio`) -- it is two-sided and
 *  only its UPPER bound is a Pendlay Row (that take's pickup, 1.79x its median); the lower bound
 *  is the deepest genuine edge rep across fourteen sensor-paired sets spanning movements, 1.3x.
 *  The default is what every caller got before the registry existed. */
export const EDGE_OVERSIZED_AMPLITUDE_RATIO = 1.6;

/**
 * THE FIRST REP CAN ARRIVE GLUED TO WHAT BROUGHT THE IMPLEMENT TO THE START.
 *
 * Round nineteen, 2026-11-17, build 772: a Single-Arm Dumbbell Row filmed one side at a time, 8
 * pulls a side, and a Dumbbell Shoulder Press of 8 -- all three counted 7. On the row the first
 * pull starts from a dead hang with the dumbbell lower than every later bottom, so its upward
 * phase runs 2.0-2.2x the set's median; on the press the clean to the shoulders runs straight into
 * press 1 and the one upward phase is 3.5x. The oversized-edge test in `isEdgeRackArtifact` then
 * deletes the whole phase -- correct for the 2026-10-02 Pendlay pickup, which was NOT a rep, and
 * wrong here, where the last part of the phase is the first rep.
 *
 * The athlete's own count is what tells the two apart, so this runs only when the count says a
 * rep is missing (the caller's choice, never by default): an oversized LEADING phase keeps its
 * last median-amplitude of travel -- from the last sample still a whole rep's distance from where
 * the phase ends -- and drops the lead-in before it. The rep that remains measures about the
 * set's median, which is a known bias on rep 1's range and better than no rep 1 at all (Rule #1).
 * Only a phase among the first few, directly before the run of rep-sized phases, is looked at: a
 * lead-in can only be at the start.
 */
export function trimOversizedLeadIn(
  phases: { startIdx: number; endIdx: number }[],
  positions: number[],
  ratio: number,
  // GLUED IN TIME, NOT ONLY IN DISTANCE (round thirty-six, 2026-12-08). Single-arm row, right arm,
  // build 929, 8 pulls logged and 7 found: the dumbbell was picked up, held about a second and a
  // half a hand's width above the hang, then pulled. The pickup and pull 1 were one upward phase
  // 1.45x the set's median -- under the 1.6 oversized-edge ratio, so the rule above never looked
  // at it -- lasting 2.1s against pulls of 0.45s, and the overlong test deleted the whole phase,
  // pull 1 included. With the samples' times a leading phase that is at least a rep's travel and
  // overlong by the rack-move ratio is treated the same way: its last rep of travel is kept.
  times?: number[],
): { startIdx: number; endIdx: number }[] {
  if (phases.length < 4) return phases;
  const amplitude = (p: { startIdx: number; endIdx: number }) => Math.abs(positions[p.endIdx] - positions[p.startIdx]);
  const sorted = phases.map(amplitude).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (!(median > 0)) return phases;
  const duration = (p: { startIdx: number; endIdx: number }) => (times ? times[p.endIdx] - times[p.startIdx] : 0);
  const sortedDurations = phases.map(duration).sort((a, b) => a - b);
  const medianDuration = sortedDurations[Math.floor(sortedDurations.length / 2)];
  const gluedInTime = (p: { startIdx: number; endIdx: number }) =>
    times != null && medianDuration > 0 && amplitude(p) >= median && duration(p) > medianDuration * LEAD_IN_OVERLONG_RATIO;
  // The glued phase is an oversized one among the first few that is followed directly by a run of
  // rep-sized phases -- the set itself. Everything before it is the lead-in (the pickup's own
  // wobbles, the walk to the bench, the clean's first pull) and is dropped.
  const repSized = (p: { startIdx: number; endIdx: number }) => {
    const a = amplitude(p);
    return a >= median * EDGE_LEAD_IN_REP_SIZED_LOW && a <= median * ratio && !gluedInTime(p);
  };
  const runAfter = (k: number) => {
    let n = 0;
    while (k + 1 + n < phases.length && repSized(phases[k + 1 + n])) n++;
    return n;
  };
  let k = -1;
  for (let i = 0; i <= Math.min(MAX_LEAD_IN_PHASES, phases.length - 1); i++) {
    if ((amplitude(phases[i]) > median * ratio || gluedInTime(phases[i])) && runAfter(i) >= MIN_SET_RUN_AFTER_LEAD_IN) k = i;
  }
  if (k < 0) return phases;
  const p = phases[k];
  // The rep starts where the implement was SLOWEST between one rep's distance and the deepest
  // genuine edge rep's distance (DEEPEST_EDGE_REP_RATIO) from where the phase ends: the clean's stop at the shoulders on the press, the
  // bottom of the hang on the row. A start chosen at exactly one rep's distance would sit mid-drive
  // and hand rep 1 a velocity no rep had.
  const endY = positions[p.endIdx];
  let start = p.startIdx;
  let slowest = Infinity;
  for (let i = p.endIdx - 1; i > p.startIdx; i--) {
    const remaining = Math.abs(positions[i] - endY);
    if (remaining < median) continue;
    if (remaining > median * DEEPEST_EDGE_REP_RATIO) break;
    const speed = Math.abs(positions[i + 1] - positions[i - 1]);
    if (speed < slowest) {
      slowest = speed;
      start = i;
    }
  }
  if (start === p.startIdx) return phases;
  // Whatever came before the trimmed rep (the lead-in) is dropped, not left as phases of its own:
  // it is neither a rep nor the descent of one.
  return [{ startIdx: start, endIdx: p.endIdx, leadInTrimmed: true } as { startIdx: number; endIdx: number }, ...phases.slice(k + 1)];
}

/**
 * A LAST PHASE THAT STARTS SOMEWHERE ELSE IS NOT A REP (round forty, 2026-12-15).
 *
 * Dumbbell press, 8 logged, 8 found: the eighth was the dumbbells lowered from lockout to the
 * hips and lifted a third of the way back (36cm at 0.43 m/s), while the first press, glued to the
 * set-up before it, was not counted. The count was met, so the lead-in rescue never ran.
 *
 * Every rep of a set starts where the others start (the shoulders, the chest, the hang). A trailing
 * phase whose start is more than DISPLACED_START_RATIO median rep distances from the median start of the phases
 * moving its way is the implement somewhere else, and it goes, with the phase before it when that
 * one is oversized (the trip there). Only the last few phases are looked at, and only after a run
 * of at least four phases of the set.
 */
export function trimDisplacedTrailingPhases(
  phases: { startIdx: number; endIdx: number }[],
  positions: number[],
  ratio: number,
): { startIdx: number; endIdx: number }[] {
  if (phases.length < 6) return phases;
  const amplitude = (p: { startIdx: number; endIdx: number }) => Math.abs(positions[p.endIdx] - positions[p.startIdx]);
  const dir = (p: { startIdx: number; endIdx: number }) => Math.sign(positions[p.endIdx] - positions[p.startIdx]);
  const sortedAmps = phases.map(amplitude).sort((a, b) => a - b);
  const median = sortedAmps[Math.floor(sortedAmps.length / 2)];
  if (!(median > 0)) return phases;
  const medianStartOf = (d: number) => {
    const starts = phases.filter((p) => dir(p) === d).map((p) => positions[p.startIdx]).sort((a, b) => a - b);
    return starts.length ? starts[Math.floor(starts.length / 2)] : NaN;
  };
  const displaced = (p: { startIdx: number; endIdx: number }) =>
    Math.abs(positions[p.startIdx] - medianStartOf(dir(p))) > median * DISPLACED_START_RATIO;
  let cut = phases.length;
  for (let i = phases.length - 1; i >= Math.max(4, phases.length - MAX_TRAILING_PHASES); i--) {
    if (displaced(phases[i])) cut = i;
  }
  if (cut === phases.length) return phases;
  if (cut > 4 && amplitude(phases[cut - 1]) > median * ratio) cut--;
  return phases.slice(0, cut);
}

/** How far, in median rep distances, a trailing phase must start from where the set's reps start
 *  to be the implement somewhere else. The 2026-12-15 press's set-down started 1.85 away; the
 *  2026-10-02 bench, whose wrists were lost for half the take, has trailing reps 1.02 away that
 *  are reps of the set (its mean 0.71 against the sensor's 0.76 with them, 0.59 without). */
export const DISPLACED_START_RATIO = 1.5;

/** How many phases at the end of a take may be looked at for trimDisplacedTrailingPhases. */
const MAX_TRAILING_PHASES = 4;

/** A set cut from the lead-in replaces one that met the count only when its reps' distances are
 *  spread under this share of the other set's spread: "clearly more alike", not a coin toss. */
export const LEAD_IN_MORE_ALIKE = 0.6;

/** Largest rep distance minus smallest, over the median, across every rep the set returned. */
export function repDistanceSpread(metrics: { repBreakdown: { romCm: number }[] }): number {
  const roms = metrics.repBreakdown.map((r) => r.romCm).sort((a, b) => a - b);
  const median = roms[Math.floor(roms.length / 2)];
  return roms.length > 1 && median > 0 ? (roms[roms.length - 1] - roms[0]) / median : 0;
}

/** THE PLATE'S OWN TRACK, WHEN THE HANDS' TRACK MISSED THE COUNT (2026-12-15, round forty-one).
 *
 *  Every bar-lift trace point carries the plate's centre (`equipmentRawY`) beside the bar point the
 *  hands built. On the 12-15 bench set 2 the wrists were lost or misread at the chest on every
 *  press, the hands' track read 7 reps of 17-36cm (21.7cm, -41% of the OVR's 36.8) and the plate's
 *  own track read all 8 at 33.3cm and a mean of 0.75 against the OVR's 0.776. Overwatch reads the
 *  set from both and keeps the hands unless they missed the athlete's logged count AND the plate's
 *  track met it with reps more alike (repDistanceSpread). Neither leads by rule (Rule #3): the plate
 *  wins only by agreeing better, and on every stored take where the hands met the count nothing
 *  changes. The plate's track is moved onto the bar by the median offset between the two on frames
 *  where both hands were seen. Records which track was used (Rule #1: nothing is refused). */
export const PLATE_TRACK_MIN_SHARE = 0.5;
export const PLATE_TRACK_MIN_OFFSET_FRAMES = 15;

/** ONE CLEAR SIDE IS ENOUGH (Scott, 2026-12-18: "You shouldn't need both wrists ... It should be
 *  done for every body part for every lift"). Filmed from the foot of the bench at an angle, one
 *  wrist went behind the knees at the bottom of every press and the camera guessed it; averaged
 *  with the seen wrist, the two-hand point read reps of 26-68cm on a 35cm press (12-18 set 3). Read
 *  from the seen wrist alone the same take read 23-28cm a rep. So when the two-hand reps are this
 *  uneven, overwatch also reads the set from each wrist alone, moved onto the bar by the median
 *  offset where both were seen, and keeps the track that meets the logged count with reps more
 *  alike. Nothing is refused (Rule #1); a take whose hands read steadily is unchanged. */
export const HANDS_UNEVEN_REP_SPREAD = 0.5;

export function sideTrackPoints(points: TrackedPoint[], side: "left" | "right"): { points: TrackedPoint[]; offsetFrames: number } | null {
  const own = (p: TrackedPoint) => (side === "left" ? p.leftY : p.rightY);
  const offsets = points
    .filter((p) => p.source === "b" && p.leftY != null && p.rightY != null)
    .map((p) => p.y - (own(p) as number))
    .sort((a, b) => a - b);
  const withSide = points.filter((p) => own(p) != null);
  if (offsets.length < PLATE_TRACK_MIN_OFFSET_FRAMES || withSide.length < points.length * PLATE_TRACK_MIN_SHARE) return null;
  const offset = offsets[Math.floor(offsets.length / 2)];
  return {
    points: withSide.map((p) => ({ ...p, y: (own(p) as number) + offset, source: "w" as BarPointSource })),
    offsetFrames: offsets.length,
  };
}

export type BarTrackChoice = {
  chosen: "hands" | "plate" | "left_wrist" | "right_wrist";
  /** Each wrist read alone (2026-12-18); absent when the trace carried no per-wrist record. */
  sideReps?: { left: number | null; right: number | null };
  sideRepSpread?: { left: number | null; right: number | null };
  handsReps: number;
  plateReps: number | null;
  handsRepSpread: number | null;
  plateRepSpread: number | null;
  plateOffsetFrames: number;
};

export function plateTrackPoints(points: TrackedPoint[]): { points: TrackedPoint[]; offsetFrames: number } | null {
  const offsets = points
    .filter((p) => p.source === "b" && p.equipmentRawY != null)
    .map((p) => p.y - (p.equipmentRawY as number))
    .sort((a, b) => a - b);
  const withPlate = points.filter((p) => p.equipmentRawY != null);
  if (offsets.length < PLATE_TRACK_MIN_OFFSET_FRAMES || withPlate.length < points.length * PLATE_TRACK_MIN_SHARE) return null;
  const offset = offsets[Math.floor(offsets.length / 2)];
  return {
    points: withPlate.map((p) => ({ ...p, y: (p.equipmentRawY as number) + offset, source: "e" as BarPointSource })),
    offsetFrames: offsets.length,
  };
}

export function chooseBarTrack(
  points: TrackedPoint[],
  loggedReps: number | null | undefined,
  summarize: (pts: TrackedPoint[]) => RepMetrics | null,
): { metrics: RepMetrics | null; points: TrackedPoint[]; choice: BarTrackChoice } {
  const hands = summarize(points);
  const handsReps = hands?.repBreakdown.length ?? 0;
  const base: BarTrackChoice = {
    chosen: "hands",
    handsReps,
    plateReps: null,
    handsRepSpread: hands ? repDistanceSpread(hands) : null,
    plateRepSpread: null,
    plateOffsetFrames: 0,
  };
  const handsUneven = base.handsRepSpread != null && base.handsRepSpread > HANDS_UNEVEN_REP_SPREAD;
  if (loggedReps == null || loggedReps <= 0 || (handsReps === loggedReps && !handsUneven)) return { metrics: hands, points, choice: base };
  let choice: BarTrackChoice = base;
  let best: { metrics: RepMetrics; points: TrackedPoint[]; chosen: BarTrackChoice["chosen"]; spread: number } | null = null;
  const consider = (metrics: RepMetrics | null, pts: TrackedPoint[], chosen: BarTrackChoice["chosen"], spread: number | null) => {
    if (!metrics || spread == null || metrics.repBreakdown.length !== loggedReps) return;
    if (best == null || spread < best.spread) best = { metrics, points: pts, chosen, spread };
  };
  if (handsReps !== loggedReps) {
    const plate = plateTrackPoints(points);
    if (plate) {
      const plateMetrics = summarize(plate.points);
      const plateReps = plateMetrics?.repBreakdown.length ?? 0;
      const plateRepSpread = plateMetrics ? repDistanceSpread(plateMetrics) : null;
      choice = { ...choice, plateReps, plateRepSpread, plateOffsetFrames: plate.offsetFrames };
      consider(plateMetrics, plate.points, "plate", plateRepSpread);
    }
  }
  const sideReps: { left: number | null; right: number | null } = { left: null, right: null };
  const sideRepSpread: { left: number | null; right: number | null } = { left: null, right: null };
  let anySide = false;
  for (const side of ["left", "right"] as const) {
    const track = sideTrackPoints(points, side);
    if (!track) continue;
    anySide = true;
    const m = summarize(track.points);
    sideReps[side] = m?.repBreakdown.length ?? 0;
    sideRepSpread[side] = m ? repDistanceSpread(m) : null;
    consider(m, track.points, side === "left" ? "left_wrist" : "right_wrist", sideRepSpread[side]);
  }
  if (anySide) choice = { ...choice, sideReps, sideRepSpread };
  const chosen = best as { metrics: RepMetrics; points: TrackedPoint[]; chosen: BarTrackChoice["chosen"]; spread: number } | null;
  const wins = chosen != null && (hands == null || (base.handsRepSpread != null && chosen.spread < base.handsRepSpread));
  return wins && chosen
    ? { metrics: chosen.metrics, points: chosen.points, choice: { ...choice, chosen: chosen.chosen } }
    : { metrics: hands, points, choice };
}

/** How many times the set's median phase duration a leading phase must run to be glued in time:
 *  the rack-move test's own 2.5 (EDGE_PHANTOM_DURATION_RATIO inside summarizeTrackedSet), since it
 *  is that test whose deletion this rescues the first rep from. */
const LEAD_IN_OVERLONG_RATIO = 2.5;
/** A phase counts as rep-sized for the lead-in search above from half the median up to the
 *  oversized-edge ratio -- the same half the edge-phantom test uses. */
const EDGE_LEAD_IN_REP_SIZED_LOW = 0.5;
/** How many phases of lead-in may precede the glued first rep. The 2026-11-17 row had two before
 *  it and the press five (the dumbbells lifted, held, brought to the hips). */
const MAX_LEAD_IN_PHASES = 6;
/** The deepest genuine edge rep across fourteen sensor-paired sets read 1.3x its set's median (see
 *  EDGE_OVERSIZED_AMPLITUDE_RATIO); a trimmed first rep is given no more room than that. */
const DEEPEST_EDGE_REP_RATIO = 1.3;
/** The run of rep-sized phases that has to follow it: the set, as phases (two per rep). */
const MIN_SET_RUN_AFTER_LEAD_IN = 4;

export function splitMergedPhases(
  phases: { startIdx: number; endIdx: number }[],
  positions: number[],
  times: number[],
): { startIdx: number; endIdx: number }[] {
  if (phases.length < 3) return phases;
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const spans = phases.map((p) => times[p.endIdx] - times[p.startIdx]);
  const amps = phases.map((p) => Math.abs(positions[p.endIdx] - positions[p.startIdx]));
  const medSpan = median(spans);
  const medAmp = median(amps);
  if (!(medSpan > 0) || !(medAmp > 0)) return phases;
  const out: { startIdx: number; endIdx: number }[] = [];
  for (const phase of phases) {
    const span = times[phase.endIdx] - times[phase.startIdx];
    if (span <= medSpan * MERGED_PHASE_MIN_SPAN_RATIO) {
      out.push(phase);
      continue;
    }
    const dir = Math.sign(positions[phase.endIdx] - positions[phase.startIdx]) || 1;
    let extremeIdx = phase.startIdx;
    let extreme = dir * positions[phase.startIdx];
    let dip = 0;
    let dipTop = phase.startIdx;
    let dipBottom = phase.startIdx;
    for (let i = phase.startIdx + 1; i <= phase.endIdx; i++) {
      const v = dir * positions[i];
      if (v > extreme) {
        extreme = v;
        extremeIdx = i;
      } else if (extreme - v > dip) {
        dip = extreme - v;
        dipTop = extremeIdx;
        dipBottom = i;
      }
    }
    if (dip >= medAmp * MERGED_PHASE_MIN_DIP && dipTop > phase.startIdx && dipBottom > dipTop && dipBottom < phase.endIdx) {
      out.push({ startIdx: phase.startIdx, endIdx: dipTop });
      out.push({ startIdx: dipTop, endIdx: dipBottom });
      out.push({ startIdx: dipBottom, endIdx: phase.endIdx });
    } else {
      out.push(phase);
    }
  }
  return out;
}

const GRAVITY_MPS2 = 9.81;

// Reference height (5'9", a common adult-average baseline) the flat
// per-movement minimum amplitudes below are calibrated around -- a
// meaningfully shorter or taller athlete moves proportionally less or
// more through the same exercise (a 5'6" squat's absolute depth isn't a
// 6'3" squat's), so a single flat cm threshold either lets a tall
// athlete's genuine partial rep through as "big enough motion," or risks
// reading a short athlete's full-depth rep as barely-there movement by
// comparison. This is a coarse linear nudge, not a real biomechanical
// model of how limb length actually maps to range of motion (which varies
// by exercise and by individual proportions, not just height) -- clamped
// to +/-25% so an unusually short or tall entry doesn't overcorrect into
// a threshold that's worse than the flat one it's replacing.
const REFERENCE_HEIGHT_IN = 69;
const MIN_HEIGHT_SCALE = 0.75;
const MAX_HEIGHT_SCALE = 1.25;

// Exported for jump-tracking.ts, which applies the same height nudge to
// its own flight-amplitude floor. Returns baseCm unscaled when heightIn
// isn't on file -- an athlete who hasn't filled in their profile gets
// exactly today's flat behavior, not a guess.
export function heightScaledAmplitudeCm(baseCm: number, heightIn?: number | null): number {
  if (!heightIn || heightIn <= 0) return baseCm;
  const scale = Math.min(MAX_HEIGHT_SCALE, Math.max(MIN_HEIGHT_SCALE, heightIn / REFERENCE_HEIGHT_IN));
  return baseCm * scale;
}

const BASE_MIN_REP_AMPLITUDE_CM = 20;

/** The athlete every distance in this file was fitted on (Scott, 75in). A fixed-metre threshold
 *  fitted on him is scaled by stature over this, so his own takes are untouched and a shorter
 *  or taller athlete's threshold covers the same share of their lift. */
export const CALIBRATION_ATHLETE_HEIGHT_IN = 75;

export function statureRatioToCalibrationAthlete(heightIn?: number | null): number {
  if (!heightIn || heightIn <= 0) return 1;
  return Math.min(MAX_HEIGHT_SCALE, Math.max(MIN_HEIGHT_SCALE, heightIn / CALIBRATION_ATHLETE_HEIGHT_IN));
}

// Never let a movement-derived gate fall so low that ordinary tracking wobble reads as a rep.
// The fractions below are "physically impossible under this" floors, and for the smallest
// movements (a calf raise at 0.01 of height) that is under 2cm, which is noise.
const MIN_REP_AMPLITUDE_FLOOR_CM = 8;

/**
 * Does the tracked point travel UP on this lift's concentric?
 *
 * True for almost everything, because the concentric is the half worked against gravity: a
 * squat, a deadlift, a bench, an overhead press, a bent-over row, a curl all drive the bar up.
 * A vertical pull is the exception that matters -- on a lat pulldown the concentric drags the
 * bar DOWN, and on a pull-up the tracked hands stay put while the athlete rises, which reads the
 * same way round.
 *
 * Keyed off the movement buckets that already exist rather than a new table, so there is one
 * statement of what each lift is and not two to fall out of step.
 */
export function concentricIsUpward(romKind: string | null): boolean {
  return romKind !== "vertical_pull";
}

/**
 * The smallest reversal that counts as a rep, for THIS movement on THIS athlete.
 *
 * One flat 20cm was a compromise that fits nothing. A squat moves 50-70cm and a bench press
 * moves 36-48cm one way for an average adult -- but grip width, arm length, chest depth and a
 * powerlifting arch all cut into that, and an arched wide-grip bench can legitimately travel
 * as little as 15-25cm. A 20cm gate sits inside that range, so it can reject real reps outright,
 * and it sits close enough to the bottom of an ordinary bench that any under-read of scale
 * pushes real reps under it. That is the shape of the failure seen on real sets: ten reps
 * pressed, two counted, the rest merged into their neighbours.
 *
 * MIN_ROM_FRACTION_OF_HEIGHT already answers this question per movement -- it is the
 * anthropometric floor below which a reading is not a small rep but a broken scale. Reusing it
 * keeps one table as the single statement of how far each lift moves, instead of a second set of
 * numbers to drift out of step with it. For a 5'10" athlete this puts the bench gate near 14cm,
 * under even an extreme arch, while still discarding anything that could only be wobble.
 */
export function repAmplitudeGateCm(romKind: string | null, heightIn?: number | null): number {
  if (!romKind || !heightIn || heightIn <= 0) {
    return heightScaledAmplitudeCm(BASE_MIN_REP_AMPLITUDE_CM, heightIn);
  }
  const fraction = MIN_ROM_FRACTION_OF_HEIGHT[romKind] ?? DEFAULT_MIN_ROM_FRACTION;
  const heightCm = heightIn * 2.54;
  return Math.max(MIN_REP_AMPLITUDE_FLOOR_CM, heightCm * fraction);
}

// Turns a raw pixel-space trace for one set into real-world metrics. Returns
// null when there isn't enough signal to say anything meaningful (marker
// lost for most of the take, or the athlete stopped before moving).
// loadKg, when given, is the external load for this set (the athlete's
// entered weight, converted to kg by the caller) -- power is mass * g *
// velocity, so it's left null throughout whenever there's no load to use
// as mass (bodyweight-only sets have no well-defined external load here).
//
// heightIn (the athlete's stored height, when on file) scales
// BASE_MIN_REP_AMPLITUDE_CM via heightScaledAmplitudeCm above -- the
// smallest vertical reversal segmentPhases will treat as a real rep
// boundary rather than noise. 5cm (the original flat default before this
// existed) was well within pose-jitter and incidental-motion range
// (settling under the bar, a grip adjustment, unracking/reracking at the
// start and end of the set), so a set tracked start-to-finish could
// segment several extra "reps" out of motion that was never a rep at all.
// Every exercise this tracks -- squat, deadlift, press, row, curl --
// moves the bar/wrist well over 15cm through a genuine rep for an
// average-height athlete, so 20cm (~8in) comfortably clears real reps of
// any of them while sitting well above ordinary rack noise; the height
// scaling shifts that floor proportionally for anyone far from average.
// The exercise's known starting posture, when the caller can say so safely
// (see bar-tracker-dialog.tsx's inferFirstPhaseHint) -- "concentric" means
// the very first phase of the trace is known to be the lift itself (a
// conventional deadlift dead-stops on the floor each rep, a row's handle
// starts at arm's length), "eccentric" means it's known to be a controlled
// descent first (a squat/lunge starts standing or racked). Deliberately
// only ever used as a TIE-BREAKER (see FIRST_PHASE_AMBIGUITY_THRESHOLD
// below), never a hard override of what the trace's own speed actually
// shows -- the caller's knowledge of the exercise is a helpful prior on an
// otherwise-close call, not a substitute for what was actually measured.
export type FirstPhaseHint = "concentric" | "eccentric" | null;

/** Which reps the set's range of motion was computed from, and which were left out.
 *
 *  A set statistic that silently drops reps is one nobody can audit -- the number on the card
 *  stops being reproducible from the rep rows beside it. Diagnostics only. */
export type SetRangeOfMotionProvenance = {
  usedRepNumbers: number[];
  droppedRepNumbers: number[];
  /** True when nothing agreed and the fallback took every rep (Rule #1). */
  fellBackToAllReps: boolean;
  medianRomCm: number | null;
  valueCm: number;
  /** Reps left out of the set's number for a hole in their own trace (windows.sampleStarved) --
   *  before the outlier test, and only while at least one rep is whole. */
  sampleStarvedRepNumbers?: number[];
};

/** A REP WITH A HOLE IN IT IS NOT THE SET'S NUMBER. The reps a set is summarised over: the ones
 *  whose phase had no sample gap past the starvation line, falling back to every rep when none is
 *  whole (Rule #1: the set always has a number; every rep always keeps its row). */
export function repsWithoutStarvation<T extends { windows?: { sampleStarved?: boolean; leadInTrimmed?: boolean } | null }>(reps: T[]): T[] {
  const whole = reps.filter((r) => !r.windows?.sampleStarved && !r.windows?.leadInTrimmed);
  return whole.length > 0 ? whole : reps;
}

export function setRangeOfMotionProvenance(
  reps: { repNumber: number; romCm: number; windows?: { sampleStarved?: boolean; leadInTrimmed?: boolean } | null }[],
): SetRangeOfMotionProvenance {
  const forSet = repsWithoutStarvation(reps);
  const starved = reps.filter((r) => !forSet.includes(r)).map((r) => r.repNumber);
  const consistency = repConsistency(forSet);
  const outliers = new Set(consistency?.outlierReps ?? []);
  const usable = forSet.filter((r) => Number.isFinite(r.romCm) && r.romCm > 0);
  const kept = consistency ? usable.filter((r) => !outliers.has(r.repNumber)) : [];
  const fellBack = kept.length === 0;
  return {
    usedRepNumbers: (fellBack ? usable : kept).map((r) => r.repNumber),
    droppedRepNumbers: fellBack ? [] : usable.filter((r) => outliers.has(r.repNumber)).map((r) => r.repNumber),
    fellBackToAllReps: fellBack,
    medianRomCm: consistency?.medianRomCm ?? null,
    valueCm: setRangeOfMotionCm(forSet),
    sampleStarvedRepNumbers: starved,
  };
}

/** The set's range of motion: the median of the reps that agree with each other, falling back to
 *  every rep when too few do. See the call site for the Pendlay row that prompted it. */
export function setRangeOfMotionCm(reps: { repNumber: number; romCm: number }[]): number {
  if (reps.length === 0) return 0;
  const mid = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const all = reps.map((r) => r.romCm).filter((v) => Number.isFinite(v) && v > 0);
  if (all.length === 0) return 0;
  const consistency = repConsistency(reps);
  const agreeing = consistency
    ? reps
        .filter((r) => !consistency.outlierReps.includes(r.repNumber))
        .map((r) => r.romCm)
        .filter((v) => Number.isFinite(v) && v > 0)
    : [];
  const pool = agreeing.length > 0 ? agreeing : all;
  // MEAN of the survivors, not the median of them. Dropping the fragments is the whole of the
  // fix; swapping the estimator as well is a second change, and set 8 beside the OVR says it is
  // the wrong one -- a median took that set from within 1% of the sensor's range of motion to
  // 10.5% under it, because an honest set's reps are not symmetric about their middle and the
  // mean of the real ones is what the sensor's own number matches. Smallest change that fixes
  // the row and leaves every sensor-paired bench where it was.
  return Math.round((pool.reduce((a, v) => a + v, 0) / pool.length) * 10) / 10;
}

export function summarizeTrackedSet(
  rawPoints: TrackedPoint[],
  loadKg?: number,
  heightIn?: number | null,
  firstPhaseHint?: FirstPhaseHint,
  // Timestamps where a frame-to-frame reading got thrown out as physically
  // implausible (see isPlausibleVelocity's callers) -- optional and
  // additive so every existing caller keeps working unchanged with none of
  // this filtering applied. See the phantomPhase comment below for what it
  // actually gates.
  rejectionEvents: number[] = [],
  // From the active MovementProfile's positionScaleCorrection (see
  // shared/schema.ts) -- a multiplier near 1.0 correcting a residual,
  // movement-specific bias the athlete-height auto-calibration doesn't
  // reach (a particular camera distance/angle this movement is typically
  // filmed at). Defaults to 1 (no correction, today's behavior) so every
  // existing caller keeps working unchanged until it's wired to fetch and
  // pass its own movementType's profile. Applied once, here, to every x/y/z
  // in the trace before anything downstream reads it -- ROM (a position
  // difference), velocity (position's own derivative), and power (derived
  // from velocity) all scale by exactly this factor as a result, with no
  // separate correction needed for each.
  positionScaleCorrection = 1,
  // Segment reps by each reversal's size relative to this take's OWN typical rep, instead of
  // against an absolute centimetre floor.
  //
  // Only for a trace with no real-world scale. BASE_MIN_REP_AMPLITUDE_CM is a good gate when a
  // scale exists and meaningless without one -- a threshold in centimetres applied to a trace in
  // arbitrary units is not a threshold at all. Worse, when the scale was merely WRONG it did
  // visible damage: at a 4x-inflated scale an athlete's ordinary settling wobble cleared the
  // 20cm floor and 11 real bench reps segmented into 18.
  //
  // Everything else in this function is left alone deliberately. The concentric-vs-eccentric
  // call, the first-phase hint, and the phantom-phase filter are all ratios and comparisons
  // within the set, so they work identically with or without a scale -- and duplicating them
  // into a parallel function would be how the two copies drift apart.
  relativeSegmentation = false,
  // Which movement this is, in the same vocabulary implausibleRangeOfMotion already uses (see
  // romBucketForExercise). Optional, and null keeps the old flat gate, so every existing caller
  // behaves exactly as before until it passes one.
  romKind: string | null = null,
  // The lift's direction as measured off the bar rather than inferred from the trace -- see
  // movementAxisFromGrip. Null keeps the covariance-derived axis, so every existing caller is
  // unchanged until it passes one.
  movementAxis: { x: number; y: number } | null = null,
  // How many reps the athlete said this set was -- the prescription on the set, or what they
  // logged. Chooses BETWEEN the gates the trace itself proposes (see segmentPhasesRelative); it
  // never invents a rep or removes one on its own. Null keeps the old ladder order.
  expectedReps: number | null = null,
  // THIS LIFT'S OWN NUMBERS (shared/camera-tunables-by-lift.ts). One record per filmable thing,
  // so a number fitted on the 40-yard dash cannot reach the bench press. The default resolves
  // the same values this function used before the registry existed -- the rom-bucket tables were
  // copied into it verbatim and `camera-tunables-are-a-copy.test.ts` asserts each against its
  // original constant, so an existing caller that passes nothing is bit-identical.
  tunables: ResolvedCameraTunables = cameraTunablesFor(null, romKind),
): RepMetrics | null {
  if (rawPoints.length < 6) return null;
  const tune = tunables.values;
  // DISTANCES FITTED ON ONE BODY, SCALED TO THIS ONE (2026-11-24). The travel margin and the 8cm
  // rep floor are written in metres and were fitted on the calibration athlete, 75 inches. A
  // 5'1" athlete's whole lift is 19% shorter, so the same margin cuts a bigger share of every
  // rep; replaying every stored take as a 61in and a 78in athlete (synthetic-body.test.ts) is
  // what showed it. Scaled by stature over 75in, so every take on file is bit-identical.
  const stature = statureRatioToCalibrationAthlete(heightIn);
  const travelOnsetMarginM = tune.travelOnsetMarginM * stature;
  const relativeRepFloorM = (MIN_REP_AMPLITUDE_FLOOR_CM / 100) * stature;
  const minRepAmplitudeCm = repAmplitudeGateCm(romKind, heightIn);

  // Repair single-frame implausible-acceleration glitches before anything
  // downstream (smoothing, phase segmentation, bar-path deviation) ever
  // sees them -- see rejectImplausibleAccelerationSpikes above. `points` is
  // used everywhere below instead of the raw parameter.
  const excursionRepair = repairExcursionsThatComeBack(rawPoints, tune.maxPlausibleSpeedMps, heightIn);
  const repairedPoints = rejectImplausibleAccelerationSpikes(excursionRepair.points, tune.maxPlausibleAccelG);
  const scaledPoints =
    positionScaleCorrection !== 1
      ? repairedPoints.map((p) => ({ ...p, x: p.x * positionScaleCorrection, y: p.y * positionScaleCorrection, z: p.z * positionScaleCorrection }))
      : repairedPoints;

  // The whole trace is rotated into the movement's own frame here, once, before any metric reads
  // it -- see dominantAxisFrame at the foot of this file. y becomes travel along the axis the bar
  // actually moved on and x becomes drift perpendicular to it, so range of motion, velocity,
  // power and bar-path deviation all stop depending on where the phone was standing. On a lift
  // filmed square from the side the axis IS vertical and this is within rounding of the trace it
  // replaces, which is why the validated squat and bench numbers are unchanged by it.
  //
  // z is left alone. It is the lens axis, a single camera cannot resolve it, and rotating an
  // unmeasured quantity would only launder that fact.
  const axisFrame = dominantAxisFrame(scaledPoints, movementAxis);
  const points = scaledPoints.map((p, i) => ({
    ...p,
    x: axisFrame.across[i],
    y: axisFrame.along[i],
  }));

  const ySmoothed = kalmanSmooth(
    points.map((p) => p.y),
    points.map((p) => p.t),
    points.map((p) => p.confidence ?? 1),
    stature,
  );
  const speedsMps = computeSpeeds(points, ySmoothed);
  // The same trace differenced over a smoothed position -- see computeSpeeds. Read ONLY where a
  // velocity is reported, never where one is used to decide something.
  const speedsReportedMps = computeSpeeds(points, ySmoothed, true, tune.velocitySmoothingMs, tune.speedLineFit > 0);
  // Same array robustPeakSpeed/plausibleMean already read for the physical-
  // ceiling filter, indexed identically to speedsMps/points -- lets both
  // also exclude a frame the implement tracker itself barely trusted, not
  // just one that read impossibly fast.
  const confidences = points.map((p) => p.confidence ?? 1);

  const minAmplitudeM = minRepAmplitudeCm / 100;
  // THE SET'S OWN REPS SET THE THRESHOLD, NOT A CONSTANT.
  //
  // A rep is a there-and-back along one path, so its eccentric and its concentric cover the same
  // distance, and reps within a set are close to identical. That makes the set self-calibrating:
  // once a handful of reversals are visible, their typical size says what a rep is on THIS take,
  // for THIS athlete, at whatever scale the camera happened to resolve. No constant can know
  // that -- a 20cm gate is inside the range of a legitimate arched bench press and well under a
  // squat, and it is only as meaningful as the metres it is stated in.
  //
  // segmentPhasesRelative has done exactly this since the scale-free path was built, and was
  // reachable only when calibration failed COMPLETELY. A scale that resolved on a fifth of the
  // frames counted as success and went back to the constant. So the more useful of the two
  // gates was reserved for the takes with the least information in them.
  //
  // It leads now, on every take, and returns null when there are too few reversals to say what
  // typical means -- a single or double rep set, or a trace with nothing in it. The absolute
  // gate is the fallback for exactly that case, which is the one where a constant is all
  // anybody has.
  // The floor is MIN_REP_AMPLITUDE_FLOOR_CM, not the movement's own gate. The movement gate is
  // an estimate of how far this lift travels and is exactly the number the relative gate exists
  // to stop depending on; the floor is the separate, weaker claim that nothing under 8cm is a
  // rep of anything. Passing the movement gate here would put the absolute threshold back in
  // charge and bring its failure -- an arched bench whose real reps sit under it, merged into
  // their neighbours -- back with it.
  const defaultPhases =
    segmentPhasesRelative(ySmoothed, relativeRepFloorM) ??
    segmentPhases(ySmoothed, minAmplitudeM);

  const summarizePhases = (rawPhases: { startIdx: number; endIdx: number }[]): RepMetrics | null => {
  if (rawPhases.length === 0) return null;
  // Two reps the gate glued together are split back apart before anything judges them --
  // see splitMergedPhases.
  const phases = splitMergedPhases(rawPhases, ySmoothed, points.map((p) => p.t));

  // THE PHASE BOUNDARY IS A CEILING ON EVERY WINDOW INSIDE IT, AND NOTHING COULD SEE IT.
  //
  // The 2026-10-07 refit took the reported concentric from a median 17.2% error to 10.4% across
  // thirteen sensor-paired sets, and ONE set would not move at any fraction: the bench's segmented
  // phase was 0.464s against the sensor's 0.504s concentric. The drive and travel windows are
  // strict subsets of the phase, so no trim can reach past it -- the fit had already run out of
  // room before it started. That was only discovered by replaying the corpus offline, because the
  // export carried the three window LENGTHS and nothing about where the phase's own edges landed.
  //
  // These are that. Each one distinguishes a specific cause of a short phase, and none of them is
  // read to compute anything (Rule #1):
  //
  //   - a phase that OPENS LATE has the bar already moving at its first sample, so
  //     openSpeedFraction is well above zero. A phase that opens at the true turnaround is near 0.
  //   - a phase CLIPPED BY ITS NEIGHBOUR shows up as dead time: gapBeforeSeconds / gapAfterSeconds
  //     are the interval between this phase and the adjacent one. The segmenter is entitled to a
  //     pause between reps; it is not entitled to one in the middle of a drive, and a gap of a
  //     sample or two beside a window that reads short says which of those happened.
  //   - a phase at the RESOLUTION LIMIT is not a bug at all. At the ~30Hz these traces run, a
  //     0.5s concentric is fifteen samples and a boundary can only land on one of them, so +/-1
  //     sample is +/-7%. phaseSamples and sampleIntervalSeconds say whether an 8% shortfall is a
  //     measurement or a rounding, which is the question the bench is sitting on right now and
  //     could not be answered from any export.
  const phaseSampleIntervalSeconds = (() => {
    const gaps: number[] = [];
    for (let i = 1; i < points.length; i++) gaps.push((points[i].t - points[i - 1].t) / 1000);
    if (!gaps.length) return 0;
    const sorted = [...gaps].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  })();

  const phaseStats = phases.map((phase, phaseIdx) => {
    // THE REP'S OWN END -- see restArrivalAfterPeak. The segmenter's endpoint stays on the
    // phase (alternation, the velocity curve, the rep's window on the trace); every number
    // measured on the rep reads to where the bar came to rest, which on every rep that reverses
    // out of its top is the same sample.
    const restPeak = robustPeakSpeed(speedsReportedMps, phase.startIdx, phase.endIdx, confidences, tune.maxPlausibleSpeedMps, tune.minTrackingConfidence);
    // On the RAW series, not the smoothed one: the Kalman smoother overshoots the fast arrival at
    // lockout and then settles, which reads as several centimetres of movement inside a hold
    // that the raw points show creeping 3cm (the 2026-10-19 RDL's hold, missed on the smoothed
    // series at every extent tried). A rest is an extent over a whole second, so raw jitter of a
    // centimetre either way cannot invent one.
    const rawY = points.map((p) => p.y);
    const rawT = points.map((p) => p.t);
    // TWO ANSWERS FROM ONE RULE, AND THE SPLIT IS THE POINT.
    //
    // `repEndIdx` is the rep-DECIDING end: it feeds the reported range of motion, the travel
    // window, and through that window's duration every phantom, rack-move and overlong test that
    // decides which phases are reps at all. It keeps the original reading -- a rest confirmed by
    // a WHOLE second of stillness -- because "changing what a number is read over must not change
    // which reps exist" is this file's own rule, three paragraphs down, and the first version of
    // the 2026-11-09 fix broke it: letting a short rest move this index turned a ten-rep bench
    // (bench-settle-2026-09-29) into eleven and moved eight other takes that have no pause in
    // them at all.
    //
    // `reportEndIdx` is the rep-REPORTING end, and only the drive window reads it. That is where
    // the short rest belongs: a lockout the athlete stands in for a third of a second is not part
    // of the lift, and the reported mean is the number that says so.
    const restIdx = restArrivalAfterPeak(rawY, rawT, restPeak.peakIdx, phase.endIdx, travelOnsetMarginM, REST_AT_TOP_SECONDS, REST_AT_TOP_SECONDS);
    const repEndIdx = restIdx ?? phase.endIdx;
    const restReportEndIdx = restArrivalAfterPeak(rawY, rawT, restPeak.peakIdx, phase.endIdx, travelOnsetMarginM, REST_AT_TOP_SECONDS, REST_AT_TOP_MIN_SECONDS, true) ?? repEndIdx;
    // A CREEP INTO THE HOLD IS NOT PART OF THE PULL (2026-12-14, the RDL's eighth rep: at lockout
    // 0.75s after the bottom, then 7cm of creep over 1.2s before the bar was still, so the rep
    // read 1.58s and 0.32 m/s against the OVR's 0.78s and 0.62). Reporting end only.
    const creepEndIdx =
      restReportEndIdx === phase.endIdx
        ? restReportEndIdx
        : creepStartBeforeRest(speedsReportedMps, rawT, restPeak.peakIdx, restReportEndIdx, restPeak.peak);
    // THE LIFT RUNS TO WHERE THE BAR STOPS DRIVING, NOT TO WHERE IT COMES WITHIN FOUR MARGINS OF ITS
    // REST (2026-12-21). The arrival is the first sample inside four travel margins of the hold, so
    // a bar still rising at a third of its peak speed was cut 3-4cm and about 0.12s short: the last
    // squat of all four clean 12-21 sets read 0.77-1.02s against the OVR's 0.90-1.13s. Only where
    // the rest cut the rep and no creep was found.
    // NO LIFT TURNS IT ON (restDriveEndFraction is 0 everywhere): at 0.1 the squat's mean read 6.6%
    // off the OVR on 12-21 against 7.6% without it, and 1.4% against 0.8% on the five 12-17 sets.
    const reportEndIdx =
      tune.restDriveEndFraction > 0 && creepEndIdx === restReportEndIdx && restReportEndIdx !== phase.endIdx
        ? driveEndAfterArrival(speedsReportedMps, restReportEndIdx, phase.endIdx, restPeak.peak, tune.restDriveEndFraction)
        : creepEndIdx;
    // The rep's REPORTED range still reads to the arrival: on the four clean 12-21 squats reading it
    // to the drive's end took the range from 1.1% to 1.5% off the OVR on average.
    const heldAtTopSeconds = restIdx == null ? 0 : (points[phase.endIdx].t - points[restIdx].t) / 1000;
    /** Seconds the REPORTED window would otherwise have spent standing at the top -- the short
     *  rest above, which `heldAtTopSeconds` cannot show because it only ever counts the confirmed
     *  one. 0 on a rep that reverses straight out of its top. */
    const stoodAtTopSeconds = reportEndIdx === repEndIdx ? 0 : (points[repEndIdx].t - points[reportEndIdx].t) / 1000;
    let largestGapInPhaseSeconds = 0;
    let distanceInLargestGapM = 0;
    for (let idx = phase.startIdx + 1; idx <= repEndIdx; idx++) {
      const gap = (points[idx].t - points[idx - 1].t) / 1000;
      if (gap > largestGapInPhaseSeconds) {
        largestGapInPhaseSeconds = gap;
        distanceInLargestGapM = Math.abs(points[idx].y - points[idx - 1].y);
      }
    }
    const phaseDistanceM = Math.abs(points[repEndIdx].y - points[phase.startIdx].y);
    const distanceInLargestGapShare = phaseDistanceM > 0 ? distanceInLargestGapM / phaseDistanceM : 0;
    const sampleStarved =
      phaseSampleIntervalSeconds > 0 &&
      ((largestGapInPhaseSeconds > SAMPLE_STARVED_GAP_MULTIPLE * phaseSampleIntervalSeconds &&
        distanceInLargestGapShare >= SAMPLE_STARVED_MIN_DISTANCE_SHARE) ||
        (largestGapInPhaseSeconds > SAMPLE_STARVED_LONG_GAP_MULTIPLE * phaseSampleIntervalSeconds &&
          distanceInLargestGapShare >= SAMPLE_STARVED_LONG_GAP_MIN_DISTANCE_SHARE));
    // Timing comes from the moving part of the phase; displacement still comes from the phase's
    // own endpoints -- see trimPhaseToMovement for why those are two different windows, and for
    // the calibration run that separated them. startIdx/endIdx below stay untrimmed on purpose:
    // every range-of-motion and direction read downstream indexes off them, and range of motion
    // is the one number already measuring correctly.
    // The peak is found over the whole phase first, because the travel window is anchored on it
    // -- see trimPhaseToTravel. The speed-based trim only ever finds a window this one contains.
    const wholePhasePeak = robustPeakSpeed(speedsReportedMps, phase.startIdx, repEndIdx, confidences, tune.maxPlausibleSpeedMps, tune.minTrackingConfidence);
    // TWO WINDOWS, TWO JOBS. The travel-margin window is what every phantom and rack-move
    // filter below was fitted on (duration ratios, implausibly-fast, overlong), so it keeps
    // deciding which phases are reps. The drive window (trimPhaseToDrive) is what is REPORTED:
    // the sensor's definition of the concentric, fitted to the sensor. Same split as speedsMps
    // against speedsReportedMps, and for the same reason: changing what a number is read over
    // must not change which reps exist.
    const moving = trimPhaseToTravel(ySmoothed, phase.startIdx, repEndIdx, wholePhasePeak.peakIdx, travelOnsetMarginM);
    const duration = (points[moving.endIdx].t - points[moving.startIdx].t) / 1000;
    // THE DRIVE WINDOW IS THE ONE THAT READS THE SHORT REST (reportEndIdx above). Its peak and
    // its travel fallback are re-found over that window rather than reused from the wider one:
    // a peak index outside the window would make trimPhaseToDrive return null and silently hand
    // the reported number back to the untrimmed travel window, which is the bug this is fixing.
    const reportPeak = reportEndIdx === repEndIdx
      ? wholePhasePeak
      : robustPeakSpeed(speedsReportedMps, phase.startIdx, reportEndIdx, confidences, tune.maxPlausibleSpeedMps, tune.minTrackingConfidence);
    const movingReport = reportEndIdx === repEndIdx
      ? moving
      : trimPhaseToTravel(ySmoothed, phase.startIdx, reportEndIdx, reportPeak.peakIdx, travelOnsetMarginM);
    // The drive starts where the bar last left the bottom -- see lastDepartureFromBottom.
    // The concentric only: the lowering is not read against any sensor, and which half is the
    // concentric is known here only where the direction is (the same test isConcentric uses below).
    const liftsTheConcentricWay =
      movementAxis != null && romKind != null && (ySmoothed[phase.endIdx] < ySmoothed[phase.startIdx]) === concentricIsUpward(romKind);
    const departIdx = liftsTheConcentricWay
      ? lastDepartureFromBottom(rawY, rawT, phase.startIdx, reportPeak.peakIdx, travelOnsetMarginM)
      : phase.startIdx;
    const heldAtBottomSeconds = (points[departIdx].t - points[phase.startIdx].t) / 1000;
    const drive =
      trimPhaseToDrive(speedsMps, departIdx, reportEndIdx, reportPeak.peakIdx, tune.driveOnsetFraction) ??
      (departIdx === phase.startIdx ? movingReport : { startIdx: departIdx, endIdx: movingReport.endIdx });
    // Where an edge of the drive window IS a turning point of the bar (the phase's own start, or
    // its own end when no rest cut it), its time is read between frames -- turning-point.ts.
    // Timing only, and only the reported window: which reps exist does not move.
    const driveStartT = drive.startIdx === phase.startIdx ? turningPointT(rawT, rawY, drive.startIdx) : points[drive.startIdx].t;
    const driveEndT = drive.endIdx === phase.endIdx && reportEndIdx === phase.endIdx ? turningPointT(rawT, rawY, drive.endIdx) : points[drive.endIdx].t;
    const driveDuration = (driveEndT - driveStartT) / 1000;
    // RANGE OF MOTION OVER THE TIME THE BAR WAS TRAVELLING -- a bar sensor's definition of mean
    // concentric velocity, and the one this is calibrated against. The sample mean of the
    // smoothed speeds it replaced sat at 0.42x of the sensor on the same reps: a mean of
    // instantaneous speeds over a window that includes the slow start is not distance over time.
    // Capped at the same plausibility ceiling every other reported speed is.
    const romM = Math.abs(ySmoothed[repEndIdx] - ySmoothed[phase.startIdx]);
    // THE DISTANCE AND THE TIME MUST COME FROM THE SAME WINDOW.
    //
    // 2026-10-06, the bench beside the OVR: mean 1.13 against the sensor's 0.65, +73.8%, while
    // the SAME take's range of motion read 44.0cm against 37.8, only +16.3%. A scale error moves
    // both by the same factor, so a velocity error four times the size of the distance error is
    // not scale -- it is the clock. Rep 3 of that set reported 27.0cm in 0.13 SECONDS (2.29 m/s
    // on a 135lb bench whose every sensor rep sat at 0.63-0.73); rep 3 of the row, 51.8cm in
    // 0.13s.
    //
    // The cause is one line: `romM` spans the WHOLE phase (startIdx..endIdx) and `driveDuration`
    // spans the DRIVE window, which is a strict subset of it -- trimPhaseToDrive deliberately
    // cuts the slow start and finish away. So the whole rep's distance was being credited to
    // only the fast part's time. On a clean rep the two windows nearly coincide and the error is
    // small, which is why the 10-06 bench landed +0.9% on range of motion and still +15.7% on the
    // mean; where the trim bites hard -- a single glitch frame lifts the rep's peak, the
    // threshold is a fraction of that peak, and the window collapses -- it is unbounded.
    //
    // The distance over the drive window is what the drive window's duration is the time for.
    // The REPORTED range of motion is untouched and stays the whole phase: that is the rep's
    // actual travel and it is the number already measuring correctly (the comment above says so,
    // and the sensor agrees). Two windows, two jobs -- the same split this function already
    // makes for the travel window; the mean was reading across both.
    // AND THE SAME SERIES AS THE RANGE, on a lift whose record says so (driveDistanceFromRaw,
    // 2026-12-21). The rep's reported range is read off the raw points; this distance was read
    // off the smoothed ones, which overshoot each turning point, so on every one of the twenty
    // takes of 2026-12-18 it ran 3.2-6.7% longer than the range and the mean read that much high
    // against a sensor whose mean is its own range over its own time. Per lift: the squat's
    // smoothed drive distance is the sensor's (round nine), so the legs keep it.
    const driveSeries = tune.driveDistanceFromRaw > 0 ? rawY : ySmoothed;
    const driveRomM = Math.abs(driveSeries[drive.endIdx] - driveSeries[drive.startIdx]);
    const slice = speedsReportedMps.slice(drive.startIdx, drive.endIdx + 1);
    const confidenceSlice = confidences.slice(drive.startIdx, drive.endIdx + 1);
    const mean =
      driveDuration > 0 && driveRomM > 0
        ? Math.min(tune.maxPlausibleSpeedMps, driveRomM / driveDuration)
        : plausibleMean(slice, confidenceSlice, tune.maxPlausibleSpeedMps, tune.minTrackingConfidence);
    // peak/peakIdx (index within the whole trace, used to report how long
    // it took to reach peak velocity, a standard VBT metric) come from
    // robustPeakSpeed rather than a raw max -- see its own comment above.
    // Measured over the moving window too: time-to-peak-velocity counted from a turning point
    // the athlete then stood at for two seconds is not time to peak velocity.
    const { peak: rawPeak, peakIdx, samplesInWindow: peakSamplesInWindow, samplesBelowConfidence: peakSamplesBelowConfidence, usedRawFallback: peakUsedRawFallback } = robustPeakSpeed(speedsReportedMps, drive.startIdx, drive.endIdx, confidences, tune.maxPlausibleSpeedMps, tune.minTrackingConfidence);
    // A REP'S PEAK IS BOUNDED BY ITS OWN MEAN. Set 10 beside OVR (build 576, 2026-09-30): rep 2
    // read a peak of 0.15 m/s against a mean of 0.52 -- impossible, a peak is never below the
    // average of the window it is read over -- because a hand dropout froze the trace mid-rep
    // and the 95th-percentile of near-zero instantaneous speeds was near zero, while the mean
    // (range over time) was unaffected. Rep 10 read the other way, 0.98 against 0.40. The
    // sensor's own peak/mean ratio sits between 1.35 and 1.5 on every bench rep it has
    // reported (sets 5-10, 60 reps); a ratio past MAX_PEAK_TO_MEAN_RATIO is a spike, not a
    // lift. Floored and capped rather than dropped (Rule #1: the rep keeps its number), and
    // both counted so the report can say how often the instantaneous read was unusable.
    const peakFloored = rawPeak < mean;
    const peakCapped = rawPeak > mean * tune.maxPeakToMeanRatio;
    const peak = peakFloored ? mean : peakCapped ? mean * tune.maxPeakToMeanRatio : rawPeak;
    return {
      peak,
      mean,
      duration,
      // What is reported for the rep: the drive window's length and onset.
      driveDuration,
      romM,
      // THE DRIVE WINDOW'S OWN DISTANCE, which the SET-level mean needs and did not have.
      //
      // The rep's mean has divided driveRomM by driveDuration since 2026-10-06 (see the long
      // comment above: "THE DISTANCE AND THE TIME MUST COME FROM THE SAME WINDOW"). The set's
      // mean is a separate aggregation and it was still summing `romM` -- the WHOLE PHASE's
      // distance -- over `driveDuration`, the drive window's time, which is the exact pairing
      // that comment says is the bug. The field simply was not on this record, so the set-level
      // code reached for the one that was. Found 2026-10-31 on the bench's set 3.
      driveRomM,
      startIdx: phase.startIdx,
      endIdx: phase.endIdx,
      repEndIdx,
      heldAtTopSeconds,
      movingStartIdx: drive.startIdx,
      peakIdx,
      peakFloored,
      peakCapped,
      // THE THREE WINDOWS, SIDE BY SIDE. Diagnostics only; nothing reads these to compute a
      // number. Added 2026-10-06 because the bug found that day -- the mean dividing the whole
      // phase's distance by the drive window's time -- was invisible in every export and had to
      // be inferred from a 0.13s concentric. With these three on the rep it reads off the page:
      // a drive window far shorter than its travel window, or a drive distance far short of the
      // phase distance, is the shape of that failure returning.
      windows: {
        phaseSeconds: Math.round(((points[repEndIdx].t - points[phase.startIdx].t) / 1000) * 1000) / 1000,
        /** Time the segmenter's phase ran on past the rep's rest at the top -- see
         *  restArrivalAfterPeak. 0 on every rep that reversed out of its top. */
        heldAtTopSeconds: Math.round(heldAtTopSeconds * 1000) / 1000,
        /** Time inside the phase before the bar last left the bottom -- see lastDepartureFromBottom.
         *  0 on every rep that drove straight out of its bottom. */
        heldAtBottomSeconds: Math.round(heldAtBottomSeconds * 1000) / 1000,
        travelSeconds: Math.round(duration * 1000) / 1000,
        driveSeconds: Math.round(driveDuration * 1000) / 1000,
        phaseRomCm: Math.round(romM * 1000) / 10,
        driveRomCm: Math.round(driveRomM * 1000) / 10,
        /* WHAT THE PEAK WAS BEFORE IT WAS OVERWRITTEN, AND WHAT IT WAS READ FROM.
         *
         * peakFloored is a COUNT in the export (trace.repPeaksFlooredToMean) and nothing says
         * how far the floor moved the number. The 2026-10-08 Romanian deadlift floored all four
         * reps and reported peak = mean = 0.72 against the sensor's 1.70, -57.6%, with a count
         * of 4 as the only evidence -- a mild floor and a catastrophic one read identically.
         *
         * The floor fires when rawPeak < mean, which is physically impossible for one quantity
         * and perfectly possible for two: `mean` is net displacement over elapsed time (immune
         * to confidence and to sampling), while `rawPeak` is the 95th percentile of the
         * CONFIDENCE-FILTERED instantaneous speeds over the same window. The fastest part of a
         * rep is where the hands blur, so the samples the filter removes are biased FAST, and
         * what survives can sit below the window's own average. That take dropped 105 of 451
         * points below the visibility floor and carried 130 more from a lone hand.
         *
         * So these three say which it was, on the next take, without anyone guessing:
         * a rawPeak far below the mean with most of the window filtered out is the biased pool;
         * a rawPeak far below the mean with the window INTACT is the speed series itself.
         * Diagnostics only -- the floor still fires exactly as before, because a peak below its
         * own mean is not a number to publish (Rule #1 keeps the rep, the floor keeps it
         * physical). */
        rawPeakMps: Math.round(rawPeak * 1000) / 1000,
        /** Whether THIS rep's peak was overwritten, and which way. The set carries only counts
         *  (trace.repPeaksFlooredToMean / repPeaksCappedToMeanRatio), so "4 of 5 reps floored"
         *  could not be resolved to WHICH four, and the rounding in the reported numbers is
         *  coarse enough (2dp against this field's 3dp) that inferring it from peak == mean
         *  finds rounding noise instead. Same arrangement as the box jump's per-rep outlier
         *  flag: every rep keeps its row and its flag. */
        peakFloored,
        peakCapped,
        peakSamplesInWindow,
        peakSamplesBelowConfidence,
        /** The confidence filter emptied the window and every raw sample was used instead. A
         *  peak read this way is the whole window including the frames the tracker distrusted. */
        peakUsedRawFallback,
        /** Samples in the drive window. A window of 3 or 4 is a fragment however long it reads. */
        driveSamples: drive.endIdx - drive.startIdx + 1,
        /** True when trimPhaseToDrive gave up and the travel window was used instead. */
        driveFellBackToTravel: drive === moving,
        /** Samples in the whole phase. With sampleIntervalSeconds, the resolution floor on every
         *  window inside it: a boundary can only land on a sample. */
        phaseSamples: phase.endIdx - phase.startIdx + 1,
        sampleIntervalSeconds: Math.round(phaseSampleIntervalSeconds * 10000) / 10000,
        /** Speed at the phase's own edges as a fraction of its peak. Near 0 means the phase opened
         *  (or closed) at the turnaround, which is where a sensor puts it; well above 0 means the
         *  segmenter started the rep after the bar was already moving, and the phase -- and so
         *  every window inside it -- is short at that end. */
        //
        // DIVIDED BY THE DENOMINATOR THE DRIVE TRIM ITSELF USES, which is speedsMps at the peak
        // INDEX, not wholePhasePeak.peak -- that peak is read off speedsReportedMps, a different
        // array. Mixing them made this unreadable on its first run: the row came back with a
        // close fraction of 2.259, a phase edge apparently 2.26x its own peak, which is only a
        // statement about the two arrays disagreeing. Against the same number trimPhaseToDrive
        // thresholds on, these are directly comparable to driveOnsetFraction, which is the point:
        // an edge already above the fraction is an edge the trim was never going to move.
        openSpeedFraction:
          speedsMps[wholePhasePeak.peakIdx] > 0
            ? Math.round((speedsMps[phase.startIdx] / speedsMps[wholePhasePeak.peakIdx]) * 1000) / 1000
            : null,
        closeSpeedFraction:
          speedsMps[wholePhasePeak.peakIdx] > 0
            ? Math.round((speedsMps[phase.endIdx] / speedsMps[wholePhasePeak.peakIdx]) * 1000) / 1000
            : null,
        /** Dead time between this phase and its neighbours. A pause between reps is legitimate;
         *  a gap beside a window reading short says the concentric was clipped, not paused. */
        gapBeforeSeconds:
          phaseIdx > 0
            ? Math.round(((points[phase.startIdx].t - points[phases[phaseIdx - 1].endIdx].t) / 1000) * 1000) / 1000
            : null,
        gapAfterSeconds:
          phaseIdx < phases.length - 1
            ? Math.round(((points[phases[phaseIdx + 1].startIdx].t - points[phase.endIdx].t) / 1000) * 1000) / 1000
            : null,
        /** The hole INSIDE the phase, against the take's own cadence -- see SAMPLE_STARVED_GAP_MULTIPLE. */
        largestGapSeconds: Math.round(largestGapInPhaseSeconds * 1000) / 1000,
        distanceInLargestGapShare: Math.round(distanceInLargestGapShare * 1000) / 1000,
        sampleStarved,
        ...((phase as { leadInTrimmed?: boolean }).leadInTrimmed ? { leadInTrimmed: true } : {}),
      },
    };
  });

  // Heuristic: of each pair of adjacent phases, the one with the higher
  // average speed is concentric (the explosive half of a rep) and the
  // other is eccentric -- there's no way to know "up" vs "down" in image
  // space without knowing the exercise, but concentric-is-faster holds
  // for the compound lifts this feature targets. This is reliable enough on
  // every phase that has two clearly-different-speed neighbors to compare;
  // the one place it can genuinely misfire is the very first phase of the
  // whole trace, which sometimes isn't a real rep at all yet (settling into
  // position, a first partial movement) and can end up close in speed to
  // the phase right after it -- exactly where firstPhaseHint, when the
  // caller could safely infer one, gets a say.
  const FIRST_PHASE_AMBIGUITY_THRESHOLD = 0.15;

  // WHEN THE BAR HAS STATED THE DIRECTION, READ IT INSTEAD OF GUESSING FROM SPEED.
  //
  // The heuristic below assumes the concentric is the faster half. That holds for most lifting
  // and is exactly wrong for the case a coach cares most about: a near-limit grind, or tempo
  // work where the athlete is told to control the way up. There the concentric is the SLOW half,
  // and every one of them has been getting labelled as the eccentric -- so an athlete's hardest
  // rep reports its concentric velocity as its eccentric and vice versa.
  //
  // Nothing about that needed guessing once the axis comes from the bar (see
  // movementAxisFromGrip). The axis has its polarity pinned to y, so the sign of a phase's
  // displacement along it says which way the bar went, and which way is the concentric is a
  // fact about the lift rather than about this take. Every phase is judged on its own
  // displacement, so a spurious leading phase -- settling under the bar before the first rep --
  // is labelled by what it did and cannot propagate an error into the rest of the set the way
  // alternating from the first phase would.
  //
  // Only when the axis came from the bar. The trace's own principal component has no reliable
  // polarity when the motion it was recovered from was small or noisy, and a direction read off
  // that would be a guess wearing a measurement's clothes.
  //
  // A LARGER y IS LOWER. THE FIRST VERSION OF THIS RULE HAD IT BACKWARDS, AND FROM THE DAY IT
  // SHIPPED EVERY NATIVE TAKE REPORTED ITS LOWERING AS ITS LIFT (2026-09-30 to 2026-11-05).
  //
  // The trace is y-DOWN: vision-body-landmarks.ts writes y = -(joint.y * frameHeight) from
  // Vision's bottom-up normalized y, worldVerticalSign pins that same "shoulders read smaller
  // than hips" polarity, and dominantAxisFrame keeps y's polarity when it projects onto the
  // axis. So on the phone -- IMAGE_VERTICAL_AXIS, the identity projection -- the bar going UP
  // makes y DECREASE, and the harness comment on VERTICAL_AXIS in capture-replay.ts has said
  // so since 2026-09-29. The first version read `rose = y[end] > y[start]`, which is the bar
  // going DOWN, and called that the concentric. It did not fail loudly: a controlled lowering
  // and a drive have similar speeds, so the numbers stayed plausible and the sensor pairings from
  // 09-30 through 10-31 compared the descent to the OVR's concentric and fitted windows to it.
  // Proven on the 2026-10-29 Back Squat, rep for rep: the UPWARD phases read 0.88 / 0.80 /
  // 0.85 / 0.76 / 0.72 m/s against the sensor's 0.87 / 0.83 / 0.82 / 0.77 / 0.74, fatigue trend
  // included; the downward ones read 0.52-0.60 over 1.3s, which is what a squat's descent looks
  // like. the-concentric-is-the-way-up.test.ts drives a synthetic fast-up / slow-down trace
  // through this with the phone's own axis and pins which half comes back.
  const directionKnown = movementAxis != null && romKind != null;
  const concentricGoesUp = concentricIsUpward(romKind);
  const isConcentric = phaseStats.map((phase, i) => {
    if (directionKnown) {
      const wentUp = ySmoothed[phase.endIdx] < ySmoothed[phase.startIdx];
      return wentUp === concentricGoesUp;
    }
    const neighbor = phaseStats[i + 1] ?? phaseStats[i - 1];
    if (i === 0 && firstPhaseHint) {
      if (!neighbor) return firstPhaseHint === "concentric";
      const maxMean = Math.max(phase.mean, neighbor.mean);
      const tooCloseToCall = maxMean > 0 && Math.abs(phase.mean - neighbor.mean) / maxMean < FIRST_PHASE_AMBIGUITY_THRESHOLD;
      if (tooCloseToCall) return firstPhaseHint === "concentric";
    }
    return !neighbor || phase.mean >= neighbor.mean;
  });
  const concentric = phaseStats.filter((_, i) => isConcentric[i]);
  const eccentric = phaseStats.filter((_, i) => !isConcentric[i]);

  // segmentPhases counts ANY retrace past minAmplitude as a real rep
  // boundary, with no way to tell "the athlete actually moved the bar back
  // up 20cm+" apart from "tracking briefly lost the bar/wrist, jumped to a
  // wrong position, and recovered" -- both cross the same threshold. The
  // second case is exactly what isPlausibleVelocity's per-frame rejection
  // (rejectionEvents) already exists to flag, but until now nothing fed
  // that back into the count itself -- it only ever showed up afterward as
  // a lower trust score on a rep that was already counted. That's the
  // mechanism behind a set logging more reps than were actually performed:
  // a lock-loss-and-recover blip mid-set can register as one or two extra
  // phantom phases.
  //
  // Deliberately conservative about which phases this excludes -- an
  // athlete's own logged workout history is worse off under-counted (a
  // real rep silently vanishing with no explanation) than over-counted (a
  // spurious one, at least flagged "shaky" today). Only a phase that's
  // BOTH unusually short next to this same set's other reps AND directly
  // overlaps a rejection event (a single-frame implausible-acceleration
  // spike) OR was tracked at low average confidence throughout gets
  // dropped; duration alone isn't enough -- a genuinely fast rep with
  // clean tracking has neither signal near it, and a slower rep that
  // happens to have one incidental rejection (or a brief confidence dip)
  // elsewhere in a long phase isn't anomalously short. The confidence leg
  // catches what a single-frame rejection event can't: a SUSTAINED
  // low-lock stretch (the implement tracker never quite re-acquiring
  // through a whole short phase, e.g. the bar low/occluded near the floor
  // on a Pendlay row) that never trips a single-frame rejection but still
  // isn't a real rep -- exactly the mechanism behind a set logging more
  // reps than were actually performed.
  const concentricDurations = concentric.map((p) => p.duration).sort((a, b) => a - b);
  const medianConcentricDuration =
    concentricDurations.length > 0 ? concentricDurations[Math.floor(concentricDurations.length / 2)] : 0;
  const PHANTOM_DURATION_RATIO = tune.phantomDurationRatio;

  // A WALKOUT AND A RE-RACK ARE NOT REPS, AND THE DURATION TEST CANNOT SEE THEM.
  //
  // Everything above only catches a phase that is anomalously SHORT IN TIME -- a tracking spike,
  // a lock-loss-and-recover blip. The two artifacts that actually bracket every racked lift are
  // the opposite: unracking and stepping back before the first rep, and stepping in and setting
  // the bar down after the last one. Both are slow, so `duration < 0.4x median` never fires, and
  // both were counted. A five-rep back squat came back as six, with the extra rep sitting at one
  // end of the set at about two thirds of every real rep's speed, which then dragged the set's
  // mean velocity and inflated its velocity loss as well.
  //
  // What separates them from a rep is not time, it is TRAVEL. A rep is a there-and-back along
  // the bar's own axis, so every rep in a set covers close to the same distance; an unrack or a
  // re-rack covers a fraction of it. Measured against this set's own median, so it needs no
  // constant and works at whatever scale the camera resolved -- including none at all.
  //
  // Restricted to the FIRST and LAST concentric phase of the set on purpose. Those are the only
  // two positions a rack artifact can occupy, and a genuinely shallow rep in the middle of a set
  // is a real rep an athlete should see rather than one this file quietly deletes. Under-counting
  // is the worse failure here, same stance as the duration test above.
  const concentricAmplitudes = concentric
    .map((p) => Math.abs(ySmoothed[p.endIdx] - ySmoothed[p.startIdx]))
    .sort((a, b) => a - b);
  const medianConcentricAmplitude =
    concentricAmplitudes.length > 0
      ? concentricAmplitudes[Math.floor(concentricAmplitudes.length / 2)]
      : 0;
  const EDGE_PHANTOM_AMPLITUDE_RATIO = tune.edgePhantomAmplitudeRatio;
  // The pickup on the 2026-10-02 row was 1.79x its set's median; the deepest genuine rep at an
  // edge across the fourteen sensor-paired sets to date reached 1.3x. 1.6 sits nearer the real
  // reps, so a deep first rep after a pause survives -- under-counting is the worse failure.
  // THIS LIFT'S OWN VALUE (2026-10-20). Was a function-local 1.6; the registry now hands it over
  // so a rack-move threshold fitted on one movement's pickup cannot decide another's rep count.
  const edgeOversizedAmplitudeRatio = tune.edgeOversizedAmplitudeRatio;
  // AND THE OTHER HALF OF WHAT A RACK ARTIFACT LOOKS LIKE: IT IS SLOW.
  //
  // The amplitude test above catches a rack move that is SHORT. It does not catch one that
  // covers a rep's worth of travel slowly, and that is what a real calibration run produced: a
  // 135lb five-rep squat reported six reps at 1.12, 1.48, 1.47, 1.47, 1.35 and 0.17 m/s. The
  // sixth is the bar going back into the hooks -- a ninth of the set's own median speed -- and
  // it travelled far enough to clear the amplitude gate. Nothing an athlete does inside a set
  // moves a loaded bar at a ninth of the speed of every other rep.
  //
  // It is not a cosmetic miscount. Every set-level mean is built from the rep list, so that one
  // phase dragged mean concentric velocity to 0.53x and mean power to 0.53x of a reference
  // device on the same reps -- while reps 2 through 5 averaged 1.44 m/s against the device's
  // 1.39, meaning the real reps were already measuring correctly. It also made velocity loss
  // read 76.9%, which is first-rep-to-re-rack, not fatigue.
  //
  // 0.4 is deliberately far below anything a set produces. The slowest genuine rep in that run
  // sat at 0.78 of the median, and a grinding last rep of a true near-limit set is the case this
  // must never delete -- under-counting is the worse failure, the same stance the amplitude test
  // and the duration test take. Restricted to the first and last concentric for the same reason
  // they are: those are the only two positions a rack move can occupy.
  const EDGE_PHANTOM_VELOCITY_RATIO = tune.edgePhantomVelocityRatio;

  // The third shape a rack artifact takes, and the one the two tests above are blind to by
  // construction: too BIG. Walking a bar out of the rack, or walking it back in, moves it the
  // height of the rack pins plus the walk itself -- two to three times the range of the reps
  // either side of it, at a speed nothing flags as slow. The amplitude test only catches phases
  // that fall SHORT of the median and the velocity test only catches phases that fall slow, so a
  // walkout sails past both and is reported as rep 1.
  //
  // Replaying real captures shows how clean the separation is. Across six calibration sets (back
  // squat and box jump, five logged reps each), every genuine rep landed within about 1.1x of its
  // set's median amplitude, while the leading walkout phases came in at 2.45x, 2.65x, 2.9x, 3.0x
  // and 3.2x. Nothing sits between 1.3 and 2.4. At 2.0 the gate has roughly a 2x margin on both
  // sides, so a deep first rep after a shallower set cannot trip it -- under-counting is still
  // the worse failure, the same stance the other two tests take, and this stays restricted to the
  // first and last concentric for the same reason they are.
  const EDGE_PHANTOM_OVERSHOOT_RATIO = 2;

  // The same artifact measured on the clock instead of the tape. Racking and un-racking is a
  // deliberate, careful movement -- the athlete is finding the hooks, or stepping down off a box
  // -- so it takes far longer than a rep does, and a walkout that happens to travel less than
  // twice the median still drags out well past one. The general duration filter below only ever
  // catches phases that are anomalously SHORT, so nothing looked at the long side.
  //
  // In the replayed captures the trailing rack phases ran about 4x their set's median concentric
  // duration, while the slowest genuine rep at an edge reached 2x. 2.5 sits in that gap, nearer
  // the real reps than the artifacts so that a grinding final rep of a near-limit set survives --
  // under-counting is the worse failure here too.
  const EDGE_PHANTOM_DURATION_RATIO = tune.edgePhantomDurationRatio;
  const MID_SET_OVERLONG_DURATION_RATIO = tune.midSetOverlongDurationRatio;
  const firstConcentric = concentric[0];
  const lastConcentric = concentric[concentric.length - 1];

  const concentricPeaks = concentric.map((p) => p.peak).sort((a, b) => a - b);
  const medianConcentricPeak =
    concentricPeaks.length > 0 ? concentricPeaks[Math.floor(concentricPeaks.length / 2)] : 0;

  function isEdgeRackArtifact(phase: (typeof phaseStats)[number]): boolean {
    if (concentric.length < 3) return false;
    if (phase !== firstConcentric && phase !== lastConcentric) return false;
    const amplitude = Math.abs(ySmoothed[phase.endIdx] - ySmoothed[phase.startIdx]);
    // THE LIFT KNOWS HOW FAR IT MOVES. Scott, 2026-09-29, on an eleventh "rep" that was the
    // re-rack: "doesn't the camera know a bench press will move a certain amount of inches per
    // rep? So moving 3 wouldn't count as a rep?" It does: MIN_ROM_FRACTION_OF_HEIGHT is the
    // floor below which a reading is not a short rep of this movement but something else, and
    // repAmplitudeGateCm states it for this athlete. The segmenter deliberately does not gate
    // on it (an arched bench can be short, and a wrong scale shrinks every rep together), but
    // an EDGE phase under it is a rack move: the set's own reps sit above the floor and the
    // one at the end that does not is the bar going back into the hooks. Set 2 that day: ten
    // presses at 14 to 24cm and a last "rep" at 12.4cm, 1.9x slower than the median, which
    // the ratio tests above let through. Never applied to a scale-free trace, whose units
    // are nominal.
    if (!relativeSegmentation && amplitude * 100 < minRepAmplitudeCm) return true;
    if (
      medianConcentricAmplitude > 0 &&
      amplitude < medianConcentricAmplitude * EDGE_PHANTOM_AMPLITUDE_RATIO
    ) {
      return true;
    }
    // Or far TOO LONG: the bar coming up off the floor, or off the hooks, before the first rep.
    // Scott's Pendlay row, 2026-10-02 set 2 (build 594): nine rows beside the sensor, ten counted,
    // and the "first" was the pickup -- 96.8cm from the floor to the hang against a 54cm median,
    // 3.7 seconds against 1.5. Every real rep of a lift moves about the same distance; a phase
    // at the edge that moves close to twice that is the bar being brought to the start, not a
    // rep of the movement. Edge-only, like every short test here: an oversized phase in the
    // middle of a set is a deeper rep, and it stays.
    if (
      medianConcentricAmplitude > 0 &&
      amplitude > medianConcentricAmplitude * edgeOversizedAmplitudeRatio
    ) {
      return true;
    }
    // Too slow to be a rep -- see EDGE_PHANTOM_DURATION_RATIO. This is the re-rack.
    if (
      medianConcentricDuration > 0 &&
      phase.duration > medianConcentricDuration * EDGE_PHANTOM_DURATION_RATIO
    ) {
      return true;
    }
    // Short OR slow -- see EDGE_PHANTOM_VELOCITY_RATIO. A rack move can be either, and the
    // amplitude test alone only ever caught the short kind.
    return (
      medianConcentricPeak > 0 && phase.peak < medianConcentricPeak * EDGE_PHANTOM_VELOCITY_RATIO
    );
  }

  // The one phantom test that is NOT restricted to the edges, and the asymmetry is deliberate.
  //
  // Every other test here looks for a phase that falls SHORT -- too small, too slow, too brief --
  // and every one of them is edge-only, because a shallow rep in the middle of a set is a real
  // rep an athlete should see rather than one this file quietly deletes. That reasoning is about
  // the SHORT side and does not carry to the long one. A rep cannot be twice the size of every
  // other rep in its own set, wherever it sits: the athlete's range of motion does not double
  // and halve mid-set. A phase that large is the bar being moved, not lifted -- a walkout at the
  // edges, and in the middle a rerack between clusters, a drop and reset, or the tracker losing
  // the bar and finding it somewhere else.
  //
  // Seventeen stored bench captures are what forced this. They over-count by two to fourteen reps
  // apiece, and rescaling their traces to what a correct calibration would have produced barely
  // moves the count, so the extra phases are not a scale artifact -- they are real excursions in
  // the trace, running up to 2.2x the set's own median with genuine reps clustered near 1.0.
  //
  // Same 2.0 the edge test used, for the same measured reason: across the calibration sets no
  // genuine rep exceeded about 1.1x its set's median while the artifacts started at 2.45x, and
  // nothing at all sits in between.
  const PHANTOM_OVERSHOOT_RATIO = tune.phantomOvershootRatio;

  function isOversizedPhantom(phase: (typeof phaseStats)[number]): boolean {
    if (concentric.length < 3 || medianConcentricAmplitude <= 0) return false;
    const amplitude = Math.abs(ySmoothed[phase.endIdx] - ySmoothed[phase.startIdx]);
    return amplitude > medianConcentricAmplitude * PHANTOM_OVERSHOOT_RATIO;
  }

  // AN ARTIFACT THAT IS NOT AT AN EDGE IS STILL AN ARTIFACT.
  //
  // The long-duration test above only runs on the first and last concentric phase, on the
  // reasoning that a rack artifact can only sit at one end of a set. That is true of a rack
  // artifact and false of the thing it was written to catch. A phase that takes several times
  // as long as every rep around it is not a rep wherever it falls: a paused re-grip, a bar
  // settling in the hooks between reps, a stretch where the lock is lost and slowly recovered.
  //
  // Measured on 2026-09-22 against the 20 stored captures with the OVR bar sensor as ground
  // truth. Today's bench set of 10 came back as 11: the extra phase ran 6.4s against a set
  // median of 1.03s, with every genuine rep between 0.83s and 1.97s. Two back squat sets of 5
  // came back as 6 the same way. Across every calibration set no genuine rep exceeded about
  // 1.3x its set's own median and the artifacts started at 2.4x -- nothing sits in between,
  // which is what makes a ratio test safe here rather than a judgement call.
  //
  // Same 2.5 as the edge test, deliberately: it is the same phenomenon and a second number
  // would be two thresholds to keep in step for no reason. Measured against the set's own
  // median, so it needs no constant, no calibration and no real-world scale.
  //
  // The 3-phase floor is the same one every other relative test here carries -- a median over
  // two phases is not a median, and under-counting is the worse failure.
  function isOverlongPhantom(phase: (typeof phaseStats)[number]): boolean {
    if (concentric.length < 3 || medianConcentricDuration <= 0) return false;
    return phase.duration > medianConcentricDuration * MID_SET_OVERLONG_DURATION_RATIO;
  }

  // NOTHING AN ATHLETE DOES MOVES A LOADED BAR AT THREE AND A HALF METRES A SECOND. Set 5 on
  // build 571: a "rep" at 3.2-8.7s whose concentric was 70cm in 0.2s -- the wrists jumping as
  // the athlete lay down and un-racked -- passed every ratio test (its amplitude sat under 2x
  // the median, its concentric was not short enough to need a rejection event) and was reported
  // as rep 3 at 2.6 m/s. MAX_PLAUSIBLE_LIFT_VELOCITY_MPS already clamps every REPORTED speed;
  // a phase whose travel over its own moving time exceeds it is not a rep at all. A phase, not a
  // take (Rule #1), and never on a scale-free trace, whose units are nominal.
  function isImplausiblyFast(phase: (typeof phaseStats)[number]): boolean {
    if (relativeSegmentation) return false;
    const amplitude = Math.abs(ySmoothed[phase.endIdx] - ySmoothed[phase.startIdx]);
    return phase.duration > 0 && amplitude / phase.duration > MAX_PLAUSIBLE_LIFT_VELOCITY_MPS;
  }

  function isPhantomByShape(phase: (typeof phaseStats)[number]): boolean {
    // A PHASE THAT CAME TO REST AFTER A SMALL MOVEMENT IS A SETTLE, WHEREVER IT SITS. The rest
    // cut (restArrivalAfterPeak) measures a rep to the rest it came to, so a 5-second settle after
    // the un-rack -- 6.5cm of drift, then the bar held over the chest -- reads as a 0.13s, 6.5cm
    // "rep" instead of the 5-second phase the overlong test used to catch (bench-unrack-capture,
    // 2026-11-05). What came to rest is not a rep if it moved less than half the set's rep: the
    // same ratio the edge test uses, applied to the rest cut alone and not edge-only, because a
    // dead stop for a whole second after a few centimetres is a settle in the middle of a set too.
    if (
      phase.heldAtTopSeconds > 0 &&
      medianConcentricAmplitude > 0 &&
      phase.romM < medianConcentricAmplitude * EDGE_PHANTOM_AMPLITUDE_RATIO
    ) {
      return true;
    }
    if (isImplausiblyFast(phase)) return true;
    if (isEdgeRackArtifact(phase)) return true;
    if (isOversizedPhantom(phase)) return true;
    if (isOverlongPhantom(phase)) return true;
    // Fewer than 3 concentric phases isn't enough of a sample to call
    // anything "anomalously short" relative to the rest of the set with
    // any confidence -- skip the filter entirely rather than risk a bad
    // call on a single- or double-rep set.
    if (concentric.length < 3 || medianConcentricDuration <= 0) return false;
    if (phase.duration >= medianConcentricDuration * PHANTOM_DURATION_RATIO) return false;
    const startT = points[phase.startIdx].t;
    const endT = points[phase.endIdx].t;
    if (rejectionEvents.some((t) => t >= startT && t <= endT)) return true;
    const phaseConfidences = confidences.slice(phase.startIdx, phase.endIdx + 1);
    const avgConfidence =
      phaseConfidences.length > 0 ? phaseConfidences.reduce((a, c) => a + c, 0) / phaseConfidences.length : 1;
    return avgConfidence < MIN_TRACKING_CONFIDENCE;
  }

  // A SET IS ONE RUN OF REPS. WHAT STANDS APART FROM IT IS THE RACK.
  //
  // Bench press, 2026-09-29, 135lb x 10 beside an OVR sensor, wrists tracked from the walk-in.
  // At the gate that found the ten presses, three more "reps" survived every shape test above:
  // lying down onto the bench (50cm, fast, 1.0-1.5s), the un-rack (21cm, 3.5-5.4s) and the
  // re-rack (52cm, fast, 25.2-27.2s). Not short, not slow, not twice the median -- a rack move
  // can be any size and any speed. Only the first and last were even eligible for the edge
  // tests, and once the first is gone the un-rack behind it is not an edge.
  //
  // What every one of them has, and no real rep does, is ISOLATION: a phase the shape tests
  // threw out sits between it and the set. Real reps follow each other with nothing but their
  // own eccentric between them, so the surviving concentrics of a set form one run, and a rack
  // move is a run of one or two standing on its own. The largest run is the set. A run that is
  // a quarter of it or smaller is a rack move and goes.
  //
  // A quarter, and not "anything but the largest": a grip adjustment mid-set that clears the
  // gate splits a ten-rep set into two runs of five, and dropping either would throw away half
  // the reps to remove nothing. Two equal runs are both kept. A single-rep set with an un-rack
  // beside it is two runs of one, kept too, and left to the edge tests above.
  const ISOLATED_RUN_MAX_FRACTION = tune.isolatedRunMaxFraction;
  // A HOLE IN THE TRACE IS NOT A RACK MOVE. What the isolation rule reads as "a phase the shape
  // tests threw out" can also be a stretch where the tracker lost the hand: the phase that spans
  // it is malformed because the samples are missing, not because the athlete did something other
  // than a rep. Single-arm row, Set 3 Left, 2026-11-10 (build 732): the working wrist went
  // unseen for 1.36s mid-set, the phase across that hole failed the shape tests, and the one rep
  // before it became "a run of one beside a run of four" and was deleted as a rack move. A
  // phantom that holds a sampling hole of TRACE_HOLE_SECONDS or more does not end the run; it is
  // still not counted as a rep. Measured on the corpus before shipping: see
  // a-hole-in-the-trace-is-not-a-rack-move.test.ts.
  const TRACE_HOLE_SECONDS = 0.5;
  function holdsTraceHole(phase: (typeof phaseStats)[number]): boolean {
    const from = Math.max(1, phase.startIdx);
    const to = Math.min(points.length - 1, phase.endIdx + 1);
    return points.slice(from, to + 1).some((p, k) => p.t - points[from + k - 1].t >= TRACE_HOLE_SECONDS * 1000);
  }
  const phaseIndex = new Map<(typeof phaseStats)[number], number>();
  phaseStats.forEach((phase, i) => phaseIndex.set(phase, i));
  const runs: number[][] = [];
  {
    let run: number[] = [];
    phaseStats.forEach((phase, i) => {
      if (!isConcentric[i]) return;
      if (isPhantomByShape(phase)) {
        if (holdsTraceHole(phase)) return;
        if (run.length > 0) runs.push(run);
        run = [];
        return;
      }
      run.push(i);
    });
    if (run.length > 0) runs.push(run);
  }
  const largestRun = runs.reduce((m, r) => Math.max(m, r.length), 0);
  const isolatedRackMoves = new Set<number>();
  for (const run of runs) {
    if (run.length < largestRun && run.length <= largestRun * ISOLATED_RUN_MAX_FRACTION) {
      for (const i of run) isolatedRackMoves.add(i);
    }
  }
  // AND WHEN THE ATHLETE'S COUNT SAYS THERE ARE TOO MANY, A SMALLER RUN GOES BEFORE ANY REP.
  //
  // The quarter above is a guess at where "a grip adjustment" ends and "a rack move" begins,
  // and set 5 on build 571 sat on the wrong side of it: three "reps" of the athlete lying down
  // and settling (1.1-4.5s), a 3.5 m/s wrist jump (the un-rack, a phantom), then the set --
  // eleven phases. Three is 0.27 of eleven, so the junk stayed, and the count-trim below only
  // ever looks at the set's own run. The athlete's number resolves it: with the total across
  // runs above the count, a run standing apart from the largest is the least rep-like thing
  // in the trace -- a phantom separates it from the set -- and it goes before any rep inside
  // the set is questioned, smallest first, until the count fits or only the set is left. With
  // the total at or under the count nothing changes: two runs of five on a set of ten are
  // still a grip adjustment, kept.
  if (expectedReps != null && expectedReps > 0) {
    const live = () => runs.filter((r) => !r.some((i) => isolatedRackMoves.has(i)));
    let total = live().reduce((sum, r) => sum + r.length, 0);
    while (total > expectedReps) {
      const candidates = live().filter((r) => r.length < largestRun).sort((a, b) => a.length - b.length);
      if (candidates.length === 0) break;
      for (const i of candidates[0]) isolatedRackMoves.add(i);
      total -= candidates[0].length;
    }
  }

  // WHEN EVERY GATE OVER-COUNTS, THE EXTRA REPS ARE AT THE ENDS, AND THE LEAST REP-LIKE GO FIRST.
  //
  // Bench press, 2026-09-29, set 3, 135lb x 10 beside the OVR sensor, build 566. Twelve reps at
  // every candidate gate: the ten presses (12.1s to 23.0s, one a second) and before them two
  // "reps" at 7.5-9.9s and 9.9-12.1s -- the bar settling over the chest after the un-rack. Every
  // shape test above let them through and they are contiguous with the set, so the isolation
  // rule cannot see them: concentrics of 14 and 17cm against a median of 19, 0.77s and 0.23s
  // against 0.47, peaks at 0.6x the median. Their descents are the tell -- 15cm in 1.5s and
  // 12cm in 1.2s, a quarter of the set's descent speed -- but a squat's first descent after a
  // long pause at the top reads the same way on the clock (set 11945 in walkout-captures.json:
  // 59cm over 3.4s, a real rep), so no timing rule separates them on its own.
  //
  // The athlete's own count does. expectedReps already chooses BETWEEN the trace's gates; when
  // every gate lands above it, the surplus is at the ENDS of the set (a rack move can be nowhere
  // else) and the question is only which end. Each edge rep is scored by how far it sits from
  // the set's own medians -- its whole window (descent start to lockout), its amplitude and its
  // descent's speed over the whole phase, as log ratios summed -- and the odder end goes, one at
  // a time, until the count is the athlete's. Set 3's settles score 2.3 and 2.1; its real last
  // rep 0.35; a real first squat rep after a pause about 1.3.
  //
  // Bounded three ways, because this is the one rule here that reads the athlete's number to
  // REMOVE evidence rather than choose among readings. It never goes below the athlete's count,
  // it never removes more than MAX_COUNT_TRIM_PER_EDGE from either end (a set that genuinely ran
  // long keeps its reps), and it never removes a rep that scores under MIN_COUNT_TRIM_ODDNESS --
  // a rep that looks like the others stays, whatever the athlete typed. Under-counting is still
  // the worse failure.
  const MAX_COUNT_TRIM_PER_EDGE = tune.maxCountTrimPerEdge;
  const MIN_COUNT_TRIM_ODDNESS = tune.minCountTrimOddness;
  const countTrimmed = new Set<number>();
  if (expectedReps != null && expectedReps > 0) {
    const setRun = runs.find((r) => r.length === largestRun);
    if (setRun && setRun.length > expectedReps && setRun.length >= 3) {
      const pairedEccentric = (i: number) => (i > 0 && !isConcentric[i - 1] ? phaseStats[i - 1] : null);
      const seconds = (a: number, b: number) => (points[b].t - points[a].t) / 1000;
      const stats = (i: number) => {
        const phase = phaseStats[i];
        const ecc = pairedEccentric(i);
        // To the rep's END (the rest it came to, or the phase's end), never the segmenter's end:
        // the 2026-10-19 RDL's eighth drive sat in front of a 2-second hold, and scored over the
        // whole phase its window read 3x the median, so the trim took the real rep and kept the
        // pickup. See restArrivalAfterPeak.
        const amplitude = Math.abs(ySmoothed[phase.repEndIdx] - ySmoothed[phase.startIdx]);
        const window = seconds(ecc ? ecc.startIdx : phase.startIdx, phase.repEndIdx);
        const eccSeconds = ecc ? seconds(ecc.startIdx, ecc.endIdx) : 0;
        const eccSpeed = ecc && eccSeconds > 0 ? Math.abs(ySmoothed[ecc.endIdx] - ySmoothed[ecc.startIdx]) / eccSeconds : null;
        const concSeconds = seconds(phase.startIdx, phase.repEndIdx);
        const concSpeed = concSeconds > 0 ? amplitude / concSeconds : null;
        return { amplitude, window, eccSpeed, concSpeed };
      };
      const medianOf = (values: number[]) => {
        const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
        return sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;
      };
      const all = setRun.map(stats);
      const medAmp = medianOf(all.map((s) => s.amplitude));
      const medWin = medianOf(all.map((s) => s.window));
      const medEcc = medianOf(all.map((s) => s.eccSpeed ?? 0));
      const medConc = medianOf(all.map((s) => s.concSpeed ?? 0));
      const oddness = (i: number) => {
        const s = stats(i);
        let score = 0;
        if (medAmp > 0 && s.amplitude > 0) score += Math.abs(Math.log(s.amplitude / medAmp));
        if (medWin > 0 && s.window > 0) score += Math.abs(Math.log(s.window / medWin));
        if (medEcc > 0 && s.eccSpeed != null && s.eccSpeed > 0) score += Math.abs(Math.log(s.eccSpeed / medEcc));
        if (medConc > 0 && s.concSpeed != null && s.concSpeed > 0) score += Math.abs(Math.log(s.concSpeed / medConc));
        // A SAMPLE-STARVED EDGE PHASE IS THE LEAST REP-LIKE THING IN THE SET when the count says
        // there is one too many. The 2026-11-05 RDL set 1: its first upward phase after the pickup
        // (48.6cm with 61% of the distance inside a 0.239s hole, 2.3s before the first rep where
        // the reps sit 1.0s apart) scored 0.6 here and stayed, while the eighth drive it displaced
        // -- recovered by the rest-at-top rule -- scored 0.1. Round nine read that phase as a
        // starved rep 1 and the set as 8 of 8; it was the set-up and the set was 7 of 8. A phase
        // whose distance the trace mostly did not see is never odder than a rep the trace saw
        // whole, so it goes first: raised to the trim's floor, never above a phase that scores
        // past it on its own.
        if (phaseStats[i].windows.sampleStarved) score = Math.max(score, MIN_COUNT_TRIM_ODDNESS);
        return score;
      };
      // A REP THE CAMERA DID NOT SEE IS NOT A REP IT SAW (round forty-two, 2026-12-17). RDL set 3:
      // after the set-down, two wrist samples at 9% and 18% confidence -- under the RDL's own
      // low-visibility floor -- made a 66.8cm "rise" in 0.33s, and the count-trim, scoring shape
      // alone, took real pull 1 instead (its descent started from 1.5s of standing with the bar).
      // A phase most of whose samples sit under the lift's lowVisibilityWristFloor goes before a
      // phase the camera saw; between two seen ones the oddness score decides as before.
      const unseen = (i: number) => {
        const phase = phaseStats[i];
        const c = confidences.slice(phase.startIdx, phase.repEndIdx + 1).sort((a, b) => a - b);
        return c.length > 0 && c[Math.floor(c.length / 2)] < tune.lowVisibilityWristFloor;
      };
      let remaining = [...setRun];
      let fromFront = 0;
      let fromBack = 0;
      while (remaining.length > expectedReps && remaining.length > 2) {
        const frontUnseen = fromFront < MAX_COUNT_TRIM_PER_EDGE && unseen(remaining[0]);
        const backUnseen = fromBack < MAX_COUNT_TRIM_PER_EDGE && unseen(remaining[remaining.length - 1]);
        if (frontUnseen !== backUnseen) {
          if (frontUnseen) {
            countTrimmed.add(remaining[0]);
            remaining = remaining.slice(1);
            fromFront++;
          } else {
            countTrimmed.add(remaining[remaining.length - 1]);
            remaining = remaining.slice(0, -1);
            fromBack++;
          }
          continue;
        }
        const front = fromFront < MAX_COUNT_TRIM_PER_EDGE ? oddness(remaining[0]) : -1;
        const back = fromBack < MAX_COUNT_TRIM_PER_EDGE ? oddness(remaining[remaining.length - 1]) : -1;
        const best = Math.max(front, back);
        if (best < MIN_COUNT_TRIM_ODDNESS) break;
        if (front >= back) {
          countTrimmed.add(remaining[0]);
          remaining = remaining.slice(1);
          fromFront++;
        } else {
          countTrimmed.add(remaining[remaining.length - 1]);
          remaining = remaining.slice(0, -1);
          fromBack++;
        }
      }
    }
  }

  function isPhantomPhase(phase: (typeof phaseStats)[number]): boolean {
    if (isPhantomByShape(phase)) return true;
    const i = phaseIndex.get(phase);
    return i != null && (isolatedRackMoves.has(i) || countTrimmed.has(i));
  }

  // One entry per concentric phase, in chronological order -- rep 1, 2, 3...
  // Each rep's window starts at the beginning of the phase before it (the
  // bottom of the preceding eccentric, i.e. the bottom of the rep) so depth
  // and the sticking-point curve cover the whole rep, not just its lockout.
  const repBreakdown: RepBreakdown[] = [];
  phaseStats.forEach((phase, i) => {
    if (!isConcentric[i]) return;
    if (isPhantomPhase(phase)) return;
    const repStartIdx = i > 0 ? phaseStats[i - 1].startIdx : phase.startIdx;
    const curveStride = Math.max(1, Math.floor((phase.endIdx - phase.startIdx) / 20));
    const velocityCurve: { positionCm: number; velocityMps: number }[] = [];
    for (let idx = phase.startIdx; idx <= phase.endIdx; idx += curveStride) {
      // Clamped, not excluded -- the sticking-point chart needs one point
      // per sampled position to stay continuous, so an implausible single
      // frame here is capped at the ceiling rather than dropped, same
      // "never report a physically impossible number" stance as
      // MAX_PLAUSIBLE_LIFT_VELOCITY_MPS's other two call sites above.
      velocityCurve.push({
        positionCm: Math.round((points[idx].y - points[phase.startIdx].y) * -1000) / 10,
        velocityMps: Math.round(Math.min(speedsReportedMps[idx], MAX_PLAUSIBLE_LIFT_VELOCITY_MPS) * 100) / 100,
      });
    }
    // The phase right before this one always alternates direction by
    // construction (segmentPhases flips direction at every split), so
    // whenever this rep isn't the very first phase, phaseStats[i - 1] is
    // guaranteed to be the eccentric that led into it.
    const pairedEccentric = i > 0 ? phaseStats[i - 1] : null;
    // The rep's range is the RAW trace's distance between the phase's start and the rep's end
    // (the rest the bar came to, or the phase's endpoint -- see restArrivalAfterPeak). NOT the
    // smoothed series' distance, and that was measured rather than assumed, 2026-11-05 round
    // ten: on the four sensor-paired squats the smoothed distance reads the sensor within 1%
    // where this reads 2-4% short, and on the fifteen other paired takes (bench, row, press,
    // RDL) the smoothed distance reads 2-12 points HIGH where this reads within a few -- the
    // Kalman smoother overshoots a fast reversal. The raw extreme within one to three samples
    // of each endpoint was measured too and moves nothing on the squats. The squat's 2% is not
    // the endpoint read; the smoothed distance is on windows.phaseRomCm for the next reader.
    const romCm = Math.round(Math.abs(points[phase.repEndIdx].y - points[phase.startIdx].y) * 1000) / 10;

    // From the moment the bar STARTED MOVING, not from the turning point the athlete may have
    // stood at first -- see trimPhaseToMovement. Time-to-peak-velocity and EAI (peak divided by
    // this) are both meaningless when the clock starts during a pause: the same rep reads a
    // longer TPV and a lower EAI purely because the athlete rested longer before it.
    const rawTimeToPeakSeconds =
      (points[phase.peakIdx].t - points[phase.movingStartIdx].t) / 1000;
    // How much of the sample grid this rep's acceleration actually got. Counted from the moment
    // the bar started moving (the same origin the time itself uses), so a rep preceded by a long
    // pause is not credited with samples spent standing still.
    const samplesToPeak = phase.peakIdx - phase.movingStartIdx + 1;
    const resolvable = samplesToPeak >= MIN_SAMPLES_TO_PEAK && rawTimeToPeakSeconds > 0;
    const timeToPeakVelocitySeconds = resolvable ? Math.round(rawTimeToPeakSeconds * 100) / 100 : null;
    // Divides the RAW (unrounded) peak/time, not the already-rounded display fields above --
    // see this rep's own `eai` field comment for why matching OVR meant reverse-engineering
    // against its full-precision internal values, not its 2-decimal display.
    const eai = resolvable ? Math.round((phase.peak / rawTimeToPeakSeconds) * 100) / 100 : null;

    repBreakdown.push({
      repNumber: repBreakdown.length + 1,
      peakVelocityMps: Math.round(phase.peak * 100) / 100,
      meanVelocityMps: Math.round(phase.mean * 100) / 100,
      concentricSeconds: Math.round(phase.driveDuration * 100) / 100,
      timeToPeakVelocitySeconds,
      eai,
      startT: points[repStartIdx].t,
      endT: points[phase.endIdx].t,
      velocityCurve,
      romCm,
      peakPowerWatts:
        loadKg && loadKg > 0 ? Math.round(loadKg * GRAVITY_MPS2 * phase.peak) : null,
      meanPowerWatts:
        loadKg && loadKg > 0 ? Math.round(loadKg * GRAVITY_MPS2 * phase.mean) : null,
      eccentricSeconds: pairedEccentric ? Math.round(pairedEccentric.duration * 100) / 100 : null,
      eccentricVelocityMps: pairedEccentric ? Math.round(pairedEccentric.mean * 100) / 100 : null,
      windows: phase.windows,
    });
  });

  // Robust-statistics approach, not a smoothed max: a wrist briefly
  // "jumping" to a wrong position for one frame -- e.g. passing in front of
  // the chest on a bench press -- can throw a single x/z reading off by a
  // huge margin, and moving-average smoothing doesn't fix that; it just
  // spreads the bad frame's influence into its neighbors too (worse still
  // at the very start/end of the trace, where the averaging window has
  // fewer real neighbors to dilute it with). The median is unmoved by a
  // small number of such outliers (its breakdown point is ~50% of the
  // data), so it anchors "center" reliably even with a few bad frames in
  // the mix, and the 90th percentile of (raw) deviation from that median
  // reports how far a genuinely drifting bar path travels while still
  // excluding the rare single-frame misdetection. Deviation is now measured
  // in the full horizontal plane (x and z, i.e. side-to-side AND
  // forward/backward drift from a straight vertical line) now that real
  // depth is available -- 2D pixel tracking could only ever see x drift.
  // points spans the whole Start Set-to-Stop Set window, not just the
  // reps themselves -- it includes stepping back out of the rack before the
  // first rep and stepping/bending back in to re-rack after the last one.
  // Both are real, correctly-tracked motion, not noise, but neither is bar
  // drift: a 2m step back out of a rack reads as a bigger "deviation from
  // center" than any real rep's bar path ever would, and dominates the
  // median/percentile below if left in.
  //
  // Scoped to the CONCENTRIC portion of each rep specifically, not
  // repBreakdown's full rep window (which also covers the eccentric return
  // and, for a dead-stop lift like a Pendlay row, a real pause sitting on
  // the floor between reps). A bar that isn't moving has no "path" to judge
  // straightness on -- any apparent scatter during a static hold is pure
  // tracking noise, not drift -- and a floor-level dead stop is also
  // exactly where the implement tracker is worst (occluded by legs/floor),
  // so including it let the single worst-tracked, least meaningful stretch
  // of the whole set dominate the reported number. Concentric is also
  // already this function's definition of "the lift" for every other
  // per-rep number (peakVelocityMps/meanVelocityMps below are concentric-
  // only), so scoping drift to match keeps every rep-level metric
  // answering the same question. Falls back to the full trace when there's
  // no concentric data at all (e.g. every phase got filtered as phantom)
  // rather than computing deviation over nothing.
  const concentricPhases = phaseStats.filter((phase, i) => isConcentric[i] && !isPhantomPhase(phase));
  // The set-level numbers below are built from these, not from the raw
  // direction-filtered arrays. repBreakdown and the bar-path drift already
  // dropped phantom phases -- a tracking spike or a partial movement the rep
  // detector rejected -- but peak/mean velocity, concentric and eccentric
  // time and both power figures were still computed over them. A phantom
  // therefore never appeared as a rep yet still set the set's peak velocity
  // and dragged its means, so the summary disagreed with the rep list under
  // it. Falls back to the unfiltered phases when filtering would leave
  // nothing, the same stance every other filter in this file takes.
  const realConcentric = concentric.filter((phase) => !isPhantomPhase(phase));
  const realEccentric = eccentric.filter((phase) => !isPhantomPhase(phase));
  // A rep with a hole in its own trace keeps its row and leaves the set's number -- see
  // SAMPLE_STARVED_GAP_MULTIPLE. Applied after the phantom filter and before any aggregate, so
  // the set's mean, peak, times and power are all taken over the same whole reps.
  const everyRealConcentric = realConcentric.length > 0 ? realConcentric : concentric;
  const setConcentric = repsWithoutStarvation(everyRealConcentric);
  const setEccentric = realEccentric.length > 0 ? realEccentric : eccentric;
  const activePoints: TrackedPoint[] = [];
  for (const phase of concentricPhases) {
    for (let idx = phase.startIdx; idx <= phase.endIdx; idx++) activePoints.push(points[idx]);
  }
  const repScopedPoints = activePoints.length > 0 ? activePoints : points;
  // Same MIN_TRACKING_CONFIDENCE filter robustPeakSpeed/plausibleMean apply
  // to velocity -- this metric had never had it: every point counted
  // equally toward the median/percentile regardless of how much the
  // implement tracker actually trusted it, so a stretch of low-lock frames
  // (the bar low/occluded near the floor on a Pendlay row, same failure
  // mode as the velocity one) could inflate the reported drift even though
  // p90 already trims the most extreme 10%. Falls back to the unfiltered
  // set if confidence filtering would leave nothing, same "never compute
  // over an empty pool" stance as everywhere else this filter is applied.
  const confidentPoints = repScopedPoints.filter((p) => (p.confidence ?? 1) >= MIN_TRACKING_CONFIDENCE);
  const driftPoints = confidentPoints.length > 0 ? confidentPoints : repScopedPoints;

  const medianOf = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const medianX = medianOf(driftPoints.map((p) => p.x));
  const medianZ = medianOf(driftPoints.map((p) => p.z));
  const sortedDeviations = driftPoints
    .map((p) => Math.hypot(p.x - medianX, p.z - medianZ))
    .sort((a, b) => a - b);
  const p90Idx = Math.min(sortedDeviations.length - 1, Math.floor(sortedDeviations.length * 0.9));
  const barPathDeviationCm = sortedDeviations[p90Idx] * 100;

  const barPathTrace = buildPathTrace(points, { x: points[0].x, y: points[0].y });

  return {
    // THE SET'S PEAK IS THE AVERAGE OF THE REPS' PEAKS, which is what the sensor's own per-set
    // row reports (its "Peak" row on set 10 is 1.09 over reps of 1.03-1.17: the average, not
    // the max). It was the max, so one jumpy rep set the whole set's number -- 1.34 against the
    // sensor's 1.09 on a take whose other nine numbers were within 3%. Same convention romCm
    // and meanEai already follow.
    peakVelocityMps:
      Math.round(
        (setConcentric.reduce((a, c) => a + c.peak, 0) / (setConcentric.length || 1)) * 100,
      ) / 100,
    // Counts of REPS, not of the set's aggregate pool: a starved rep keeps its flag and its row.
    repPeaksFlooredToMean: everyRealConcentric.filter((c) => c.peakFloored).length,
    repPeaksCappedToMeanRatio: everyRealConcentric.filter((c) => c.peakCapped).length,
    excursionsRepaired: excursionRepair.excursions,
    excursionFramesRepaired: excursionRepair.framesRepaired,
    spikeFramesRepaired: repairedPoints.filter((p) => p.repaired === "s").length,
    // THE SET'S MEAN IS THE SET'S DISTANCE OVER THE SET'S TIME, not the average of the reps'
    // ratios. A rep whose hands dropped out mid-drive gets a short window and a mean of 1.2 on
    // a set lifted at 0.8; averaging ratios lets that one rep move the set 10%, while summing
    // distance and time weights it by the fraction of the set it actually was. On clean reps
    // the two agree to the second decimal (the sensor averages its rep means, and its reps are
    // clean); on the 2026-09-30 benches the average of ratios ran 12-18% over the sensor and
    // the distance-over-time 2-5%.
    //
    // AND BOTH SUMS COME FROM THE DRIVE WINDOW, which they did not until 2026-10-31. The
    // 2026-10-06 fix made the REP's mean divide the drive window's distance by the drive
    // window's time, and this aggregation kept summing `romM` -- the whole PHASE's distance --
    // over `driveDuration`. That is the pairing `romM`'s own comment names as the bug, left in
    // place one function up because `driveRomM` was not on the record to sum. The bench's set 3
    // beside the OVR is what found it: range of motion +4.2%, mean +10.4%, and a mean error
    // 2.5x the distance error is not scale -- it is the clock, exactly as 10-06 argued. Summing
    // the drive distance instead reads +2.9% on that take. The REPORTED range of motion still
    // spans the whole phase, which is the rep's real travel; two windows, two jobs.
    meanVelocityMps: (() => {
      const dist = setConcentric.reduce((a, c) => a + c.driveRomM, 0);
      const time = setConcentric.reduce((a, c) => a + c.driveDuration, 0);
      const weighted = time > 0 ? Math.min(MAX_PLAUSIBLE_LIFT_VELOCITY_MPS, dist / time) : setConcentric.reduce((a, c) => a + c.mean, 0) / (setConcentric.length || 1);
      return Math.round(weighted * 100) / 100;
    })(),
    concentricSeconds:
      Math.round(
        (setConcentric.reduce((a, c) => a + c.driveDuration, 0) / (setConcentric.length || 1)) * 100,
      ) / 100,
    eccentricSeconds:
      setEccentric.length > 0
        ? Math.round((setEccentric.reduce((a, c) => a + c.duration, 0) / setEccentric.length) * 100) /
          100
        : 0,
    eccentricMeanVelocityMps:
      setEccentric.length > 0
        ? Math.round((setEccentric.reduce((a, c) => a + c.mean, 0) / setEccentric.length) * 100) / 100
        : 0,
    barPathDeviationCm: Math.round(barPathDeviationCm * 10) / 10,
    barPathTrace,
    repBreakdown,
    formFaults: [],
    // Average of the reps' peaks too, for the same reason as peakVelocityMps above.
    peakPowerWatts:
      loadKg && loadKg > 0
        ? Math.round(
            loadKg * GRAVITY_MPS2 * (setConcentric.reduce((a, c) => a + c.peak, 0) / (setConcentric.length || 1)),
          )
        : null,
    // Distance over time, like meanVelocityMps above.
    meanPowerWatts:
      loadKg && loadKg > 0
        ? (() => {
            const dist = setConcentric.reduce((a, c) => a + c.driveRomM, 0);
            const time = setConcentric.reduce((a, c) => a + c.driveDuration, 0);
            const v = time > 0 ? Math.min(MAX_PLAUSIBLE_LIFT_VELOCITY_MPS, dist / time) : setConcentric.reduce((a, c) => a + c.mean, 0) / (setConcentric.length || 1);
            return Math.round(loadKg * GRAVITY_MPS2 * v);
          })()
        : null,
    // THE SET'S RANGE OF MOTION IS THE REPS THAT AGREE WITH EACH OTHER.
    //
    // This was a plain MEAN over every rep, and the Pendlay row beside the OVR on 2026-10-06 is
    // what that costs: per-rep 19, 33, 52, 37, 34, 49, 58, 52, 49 -- five reps between 49 and 58
    // (the sensor said 50 to 60) and four fragments the segmenter split. The mean of all nine is
    // 42.6 and read -22.0% against the sensor; the median of the ones that agree is 49.4 and
    // reads -9.5%. The set's number was dragged below every honest rep in it by reps the
    // pipeline could already tell were broken.
    //
    // Third time this exact shape has been found: build 577 bounded a rep's peak by its own mean,
    // build 621's repsForSetBest stopped the box jump's headline being its worst rep, and this
    // file's own note said to go looking for any other set-level statistic computed over reps
    // already identifiable as wrong. A mean is one.
    //
    // The rule is `repConsistency`'s, not a new one -- the same median and the same
    // REP_ROM_OUTLIER_FRACTION the diagnostics already report the set by, so the number on the
    // card and the flag beside it cannot disagree. MEDIAN rather than mean of the survivors:
    // one fused rep that squeaks inside the fraction should not move the answer.
    //
    // RULE #1: it falls back to every rep when fewer than MIN_REPS_FOR_CONSISTENCY are usable or
    // when none agrees, so a set never loses its number -- exactly as repsForSetBest does.
    romCm: setRangeOfMotionCm(repsWithoutStarvation(repBreakdown)),
    repsSampleStarved: repBreakdown.filter((r) => r.windows?.sampleStarved).length,
    // Averaged over the reps that HAVE an EAI, not over every rep with the withheld ones counted
    // as zero -- that would drag the set's mean down in proportion to how coarse its trace was,
    // which is the same wrong number the withholding exists to prevent, laundered through a
    // divisor. Null when no rep survived, since a mean of nothing is not zero.
    meanEai: (() => {
      const measured = repBreakdown.map((r) => r.eai).filter((v): v is number => v !== null);
      if (measured.length === 0) return null;
      return Math.round((measured.reduce((a, v) => a + v, 0) / measured.length) * 100) / 100;
    })(),
    velocityLossPercent: velocityLossAcross(repBreakdown),
  };
  };

  // THE ATHLETE'S REP COUNT CHOOSES AMONG THE GATES THE TRACE PROPOSED -- see
  // LARGE_REVERSAL_FRACTIONS_WITH_EXPECTED_REPS for the bench take that needs it. Each candidate
  // gate is run through the WHOLE extraction (direction, phantom filters, rack artifacts) and
  // the one whose final rep count lands nearest the athlete's number wins, ties to the
  // strictest. The count is compared after the filters on purpose: a gate's raw phase count is
  // not its rep count once a walk-in and a re-rack have been split off.
  if (expectedReps != null && expectedReps > 0) {
    let best: { metrics: RepMetrics | null; error: number } | null = null;
    for (const gate of relativeGateCandidates(ySmoothed, relativeRepFloorM)) {
      const metrics = summarizePhases(segmentPhases(ySmoothed, gate));
      const error = metrics ? Math.abs(metrics.repBreakdown.length - expectedReps) : Infinity;
      // The replay harness reads this to show which gate the athlete's count chose; nothing in
      // the app sets it.
      (globalThis as { __forgeSegDebug?: (info: unknown) => void }).__forgeSegDebug?.({
        gate,
        reps: metrics?.repBreakdown.length ?? null,
        windows: metrics?.repBreakdown.map((r) => [r.startT, r.endT, r.romCm]) ?? null,
      });
      if (!best || error < best.error) best = { metrics, error };
      if (error === 0) break;
    }
    // EVERY GATE CAME UP SHORT: the first rep may be glued to the lead-in -- see
    // trimOversizedLeadIn. Only when the count is BELOW the athlete's, so the 2026-10-02 pickup
    // (one too many) still goes, and only adopted when it lands strictly nearer the count.
    if (best && best.metrics && best.metrics.repBreakdown.length < expectedReps) {
      for (const gate of relativeGateCandidates(ySmoothed, relativeRepFloorM)) {
        const metrics = summarizePhases(
          trimOversizedLeadIn(segmentPhases(ySmoothed, gate), ySmoothed, tune.edgeOversizedAmplitudeRatio, points.map((p) => p.t)),
        );
        const error = metrics ? Math.abs(metrics.repBreakdown.length - expectedReps) : Infinity;
        if (error < best.error) best = { metrics, error };
        if (error === 0) break;
      }
    }
    // THE COUNT WAS MET BY THE WRONG PHASE (round thirty-seven, 2026-12-11). Both sides of a
    // single-arm row found 8 of 8, and on both the eight were pulls 2-8 plus the athlete standing
    // up with the dumbbell after the set (70-75cm over 0.8s against pulls of 41-55cm over 0.5s),
    // while pull 1 sat glued to the pickup. The rescue above never ran, because the count was not
    // short. So the lead-in is tried here too, and its set is taken only when it lands exactly as
    // near the count and its reps are clearly more alike (the spread of their distances is under
    // LEAD_IN_MORE_ALIKE of the other set's). Rep by rep against the sensor the pulls then line up.
    if (best && best.metrics && best.metrics.repBreakdown.length >= expectedReps) {
      for (const gate of relativeGateCandidates(ySmoothed, relativeRepFloorM)) {
        const phases = segmentPhases(ySmoothed, gate);
        const leadTrimmed = trimOversizedLeadIn(phases, ySmoothed, tune.edgeOversizedAmplitudeRatio, points.map((p) => p.t));
        // ROUND FORTY: a take that ENDS in a phase that starts somewhere else (the implement put
        // down -- see trimDisplacedTrailingPhases) is tried without it too, and there the set is
        // taken when it is simply more alike: the phase it gives up was not a rep of the set, so
        // there is nothing for "clearly" to protect.
        const displacedTail = trimDisplacedTrailingPhases(phases, ySmoothed, tune.edgeOversizedAmplitudeRatio) !== phases;
        const bar = displacedTail ? 1 : LEAD_IN_MORE_ALIKE;
        const candidates = [
          leadTrimmed,
          trimDisplacedTrailingPhases(leadTrimmed, ySmoothed, tune.edgeOversizedAmplitudeRatio),
          trimDisplacedTrailingPhases(phases, ySmoothed, tune.edgeOversizedAmplitudeRatio),
        ].filter((c) => c !== phases);
        let taken = false;
        for (const trimmed of candidates) {
          const metrics = summarizePhases(trimmed);
          const error = metrics ? Math.abs(metrics.repBreakdown.length - expectedReps) : Infinity;
          // NEARER THE COUNT WINS OUTRIGHT (round forty-one, 2026-12-15). Dumbbell press set 2: every
          // gate found 9 (the 7 presses after the first, and the set-down in two pieces), the first
          // press sat glued to the clean, and the lead-in cut with the set-down cut together gave
          // exactly 8 -- refused, because only a candidate exactly as near as the 9 was looked at, so
          // the set-down cut alone (7, as near) was taken and press 1 was lost. A candidate strictly
          // nearer the athlete's count is the rescue's whole purpose, as in the short-count branch.
          const nearer = error < best.error;
          const asNearAndMoreAlike = error === best.error && repDistanceSpread(metrics as RepMetrics) < repDistanceSpread(best.metrics as RepMetrics) * bar;
          if (metrics && (nearer || asNearAndMoreAlike)) {
            best = { metrics, error };
            taken = true;
            break;
          }
        }
        if (taken) break;
      }
    }
    if (best && best.metrics) return best.metrics;
  }
  return summarizePhases(defaultPhases);
}

// One reading of a second, independently-tracked position source --
// bar-tracker-dialog.tsx averages its left and right implement trackers'
// fused grip points into this every frame (see leftImplementTrackerRef's
// own comment for why those are independent of the primary trace this
// whole file otherwise works with). confidence carries that frame's own
// wrist+bar-track blend weight, same scale as everywhere else this
// session's fusion work uses it (0 = no signal at all, 1 = fully trusted).
export type VelocitySample = { t: number; y: number; confidence: number };

// computeArmDriveAsymmetry's own return shape, further down -- repNumber-
// free the same way pose-tracking.ts's LegDriveAsymmetry is (the caller
// zips repNumber back in when building ArmDriveAsymmetryEntry above, same
// pattern bar-tracker-dialog.tsx already uses for legs).
export type ArmDriveAsymmetry = {
  leftVelocityMps: number;
  rightVelocityMps: number;
  asymmetryPercent: number;
  dominantSide: "left" | "right";
};

// Confidence-weighted fusion of the primary trace's per-rep velocity
// (source A -- summarizeTrackedSet's own output, computed above) against
// this second source (source B). Not an override, a blend: source A keeps
// a fixed baseline weight of 1 -- it's the more mature pipeline, with its
// own internal wrist+bar fusion already built in -- while source B is
// computed the same way (moving-average smoothed, 95th-percentile peak)
// over the EXACT SAME rep window source A already identified, weighted by
// how confident that source actually was during that specific window. A
// rep where the side samples barely showed up, or the wrists were barely
// visible, ends up close to 100% source A; a rep with strong left/right
// tracking throughout pulls the reported number meaningfully toward
// source B's own read -- literally "bar speed isn't an average, it's a
// knowledgeable guess between multiple factors."
//
// Mutates nothing; returns a new RepMetrics with updated repBreakdown
// entries and every whole-set number that's derived FROM repBreakdown
// (peak/mean velocity, peak/mean power, velocity loss) recomputed from the
// fused values the same way summarizeTrackedSet itself derives them --
// romCm, eccentric numbers, bar-path deviation, and everything else that
// doesn't come from concentric peak/mean velocity are left untouched.
// Peak/mean speed (and average confidence) for one VelocitySample[] source
// over one rep window, using the same moving-average+robust-percentile
// pipeline the primary trace itself uses (see summarizeTrackedSet above) --
// shared by fuseSideVelocity and computeArmDriveAsymmetry below rather than
// each reimplementing "read a rate off part of a trace." Returns null when
// there aren't enough samples in the window to trust a rate off of, same
// floor computeLegDriveAsymmetry applies to its own per-rep window.
function velocityForWindow(
  speeds: number[],
  points: TrackedPoint[],
  confidences: number[],
  startT: number,
  endT: number,
): { peak: number; mean: number; confidence: number } | null {
  const startIdx = points.findIndex((p) => p.t >= startT);
  let endIdx = -1;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].t <= endT) {
      endIdx = i;
      break;
    }
  }
  if (startIdx === -1 || endIdx === -1 || endIdx - startIdx < 3) return null;
  const { peak } = robustPeakSpeed(speeds, startIdx, endIdx, confidences);
  const windowSpeeds = speeds.slice(startIdx, endIdx + 1);
  const windowConfidences = confidences.slice(startIdx, endIdx + 1);
  const mean = plausibleMean(windowSpeeds, windowConfidences);
  const confidence = windowConfidences.reduce((a, c) => a + c, 0) / windowSpeeds.length;
  return { peak, mean, confidence };
}

export function fuseSideVelocity(
  metrics: RepMetrics,
  sideSamples: VelocitySample[],
  loadKg?: number,
): RepMetrics {
  if (sideSamples.length < 6 || metrics.repBreakdown.length === 0) return metrics;

  const sidePoints: TrackedPoint[] = sideSamples.map((s) => ({ t: s.t, x: 0, y: s.y, z: 0 }));
  const sideConfidences = sideSamples.map((s) => s.confidence);
  // Confidence-weighted the same way summarizeTrackedSet's own ySmoothed is
  // -- this source's smoothing shouldn't lean on a frame it barely trusted
  // any more than the primary trace's does.
  const sideSmoothed = movingAverage(
    sidePoints.map((p) => p.y),
    framesForDuration(sidePoints, TARGET_SMOOTHING_MS),
    sideConfidences,
  );
  const sideSpeeds = computeSpeeds(sidePoints, sideSmoothed);

  const fusedRepBreakdown = metrics.repBreakdown.map((rep) => {
    const window = velocityForWindow(sideSpeeds, sidePoints, sideConfidences, rep.startT, rep.endT);
    // No side data for this rep (too little of it, or none at all) --
    // keep source A's numbers untouched rather than blending in something
    // built from almost nothing.
    if (!window || window.confidence <= 0) return rep;

    const totalWeight = 1 + window.confidence;
    const peakVelocityMps =
      Math.round(((rep.peakVelocityMps + window.confidence * window.peak) / totalWeight) * 100) / 100;
    const meanVelocityMps =
      Math.round(((rep.meanVelocityMps + window.confidence * window.mean) / totalWeight) * 100) / 100;
    return {
      ...rep,
      peakVelocityMps,
      meanVelocityMps,
      peakPowerWatts: loadKg && loadKg > 0 ? Math.round(loadKg * GRAVITY_MPS2 * peakVelocityMps) : null,
      meanPowerWatts: loadKg && loadKg > 0 ? Math.round(loadKg * GRAVITY_MPS2 * meanVelocityMps) : null,
      // Recomputed against the fused peak so it doesn't go stale against rep's own original
      // (pre-fusion) eai -- see this rep's own `eai` field comment for the formula. This blend
      // has no raw (unrounded) time-to-peak available the way the primary computation does, so
      // this divides by the already-rounded timeToPeakVelocitySeconds -- a small precision loss
      // that's immaterial next to the fusion blend itself being an approximation.
      // Stays null when the rep's time-to-peak was withheld: the fused peak is a better
      // numerator, but there is still no trustworthy denominator to divide it by.
      eai:
        rep.timeToPeakVelocitySeconds !== null && rep.timeToPeakVelocitySeconds > 0
          ? Math.round((peakVelocityMps / rep.timeToPeakVelocitySeconds) * 100) / 100
          : rep.eai,
    };
  });

  const concentricPeaks = fusedRepBreakdown.map((r) => r.peakVelocityMps);
  const concentricMeans = fusedRepBreakdown.map((r) => r.meanVelocityMps);
  const peakVelocityMps = Math.round(Math.max(...concentricPeaks, 0) * 100) / 100;
  const meanVelocityMps =
    Math.round((concentricMeans.reduce((a, b) => a + b, 0) / concentricMeans.length) * 100) / 100;

  return {
    ...metrics,
    repBreakdown: fusedRepBreakdown,
    peakVelocityMps,
    meanVelocityMps,
    peakPowerWatts: loadKg && loadKg > 0 ? Math.round(loadKg * GRAVITY_MPS2 * peakVelocityMps) : null,
    meanPowerWatts: loadKg && loadKg > 0 ? Math.round(loadKg * GRAVITY_MPS2 * meanVelocityMps) : null,
    // Mean, matching velocityLossPercent's own field comment and the
    // primary path in summarizeLift. This fused path recomputed it from
    // PEAK, which is one noisy single-frame sample: a tracking spike on the
    // first or last rep moved the reported fatigue by tens of percent, and
    // the same set analysed through the two paths disagreed.
    velocityLossPercent: velocityLossAcross(fusedRepBreakdown),
  };
}

// How much harder one arm drove than the other during each rep's concentric
// (pressing/pulling) phase -- the same idea as pose-tracking.ts's
// computeLegDriveAsymmetry, but built from the left/right implement
// trackers' own fused traces instead of a joint angle, since a press/pull
// doesn't have a knee to measure drive rate from the way a squat does.
// Reuses velocityForWindow (see its own comment) over the exact same rep
// windows the primary trace already identified, same "borrow the caller's
// segmentation, don't re-derive it" pattern fuseSideVelocity uses.
// Returns null for a rep without enough clean, confident data on BOTH
// sides to trust a comparison -- same "no number beats a fake-confident
// one" stance computeLegDriveAsymmetry already takes.
export function computeArmDriveAsymmetry(
  leftSamples: VelocitySample[],
  rightSamples: VelocitySample[],
  repWindows: { startT: number; endT: number }[],
): (ArmDriveAsymmetry | null)[] {
  if (leftSamples.length < 6 || rightSamples.length < 6) return repWindows.map(() => null);

  const leftPoints: TrackedPoint[] = leftSamples.map((s) => ({ t: s.t, x: 0, y: s.y, z: 0 }));
  const rightPoints: TrackedPoint[] = rightSamples.map((s) => ({ t: s.t, x: 0, y: s.y, z: 0 }));
  const leftConfidences = leftSamples.map((s) => s.confidence);
  const rightConfidences = rightSamples.map((s) => s.confidence);
  // Same confidence-weighted smoothing as fuseSideVelocity's sideSmoothed --
  // see its own comment.
  const leftSmoothed = movingAverage(
    leftPoints.map((p) => p.y),
    framesForDuration(leftPoints, TARGET_SMOOTHING_MS),
    leftConfidences,
  );
  const rightSmoothed = movingAverage(
    rightPoints.map((p) => p.y),
    framesForDuration(rightPoints, TARGET_SMOOTHING_MS),
    rightConfidences,
  );
  const leftSpeeds = computeSpeeds(leftPoints, leftSmoothed);
  const rightSpeeds = computeSpeeds(rightPoints, rightSmoothed);

  // Below this, a side's own data for the window is too sparse or too
  // unconfident to trust as "this arm's real speed" rather than mostly the
  // wrist landmark alone -- same spirit as MIN_DRIVE_DURATION_MS's own
  // floor in computeLegDriveAsymmetry, just expressed as confidence
  // instead of duration since that's what this source actually carries.
  // Same threshold MIN_TRACKING_CONFIDENCE uses above, for the identical
  // judgment call on the primary trace.

  return repWindows.map(({ startT, endT }) => {
    const left = velocityForWindow(leftSpeeds, leftPoints, leftConfidences, startT, endT);
    const right = velocityForWindow(rightSpeeds, rightPoints, rightConfidences, startT, endT);
    if (!left || !right || left.confidence < MIN_TRACKING_CONFIDENCE || right.confidence < MIN_TRACKING_CONFIDENCE) {
      return null;
    }

    const leftVelocityMps = Math.round(left.peak * 100) / 100;
    const rightVelocityMps = Math.round(right.peak * 100) / 100;
    const maxVelocity = Math.max(leftVelocityMps, rightVelocityMps);
    if (maxVelocity <= 0) return null;

    return {
      leftVelocityMps,
      rightVelocityMps,
      asymmetryPercent: Math.round((Math.abs(leftVelocityMps - rightVelocityMps) / maxVelocity) * 1000) / 10,
      dominantSide: leftVelocityMps >= rightVelocityMps ? "left" : "right",
    };
  });
}

// Folds every accuracy signal this module and its caller already track into
// ONE number/label per rep, instead of leaving the athlete to weigh several
// separate indicators (implement-detected pill, tilt warning, mismatch
// warning, camera-alignment hint) against each other themselves. Not a new
// measurement -- purely a summary of ones that already exist:
//   - confidenceSamples: how much the position fusion actually trusted its
//     own sources frame to frame (the same wristConfidence+barConfidence mix
//     that decides the primary trace's position every tick).
//   - rejectionEvents: timestamps where a tracker's own reported position
//     disagreed with the wrist badly enough to be thrown out entirely (see
//     MAX_PLAUSIBLE_IMPLEMENT_OFFSET_M/MAX_PLAUSIBLE_GRIP_OFFSET_M in the
//     caller) -- however briefly, a rejection inside a rep's window is a
//     moment that rep's numbers leaned on a single, unfused source.
//   - patternMismatch/alignmentReason: whole-SET properties (the exercise's
//     motion didn't look like what was selected; the camera wasn't square to
//     the lift) that apply equally to every rep, since neither one changes
//     rep to rep.
export function computeRepTrustScores(
  repBreakdown: { repNumber: number; startT: number; endT: number }[],
  confidenceSamples: { t: number; confidence: number }[],
  rejectionEvents: number[],
  patternMismatch: boolean,
  alignmentReason: "ok" | "angled" | "axial" | "unknown" | null,
  // Per-rep kinetic-chain consistency penalty (see pose-tracking.ts's chainConsistencyPenalty) --
  // a real signal this position-fusion-only score couldn't see on its own: a hip or ankle
  // landmark quietly glitching while the knee kept tracking cleanly still reads as high
  // confidenceSamples here (Vision's own per-point confidence can stay high on a misdetected
  // point), so this folds in as an ADDITIONAL deduction rather than a competing score, the same
  // "cross-check so nothing interferes with each other" reasoning as every other signal this
  // function already blends. Optional and keyed by repNumber so callers that don't have a
  // relevant chain (no Squat/Hinge/Lunge leg chain, no Push/Pull arm chain) can simply omit it.
  chainPenalties?: Map<number, { penalty: number; note: string | null }>,
): RepTrustScore[] {
  return repBreakdown.map((rep) => {
    const windowSamples = confidenceSamples.filter((s) => s.t >= rep.startT && s.t <= rep.endT);
    // No confidence samples for this rep (shouldn't normally happen -- every
    // tracked frame pushes one) reads as neutral, not failing: there's
    // nothing here to be confident OR unconfident about, unlike a low
    // reading that IS present.
    const avgConfidence =
      windowSamples.length > 0 ? windowSamples.reduce((a, s) => a + s.confidence, 0) / windowSamples.length : 0.6;

    const rejectionCount = rejectionEvents.filter((t) => t >= rep.startT && t <= rep.endT).length;

    const notes: string[] = [];
    let score = avgConfidence * 100;

    if (rejectionCount > 0) {
      score -= Math.min(30, rejectionCount * 8);
      notes.push(
        rejectionCount === 1
          ? "Tracking briefly lost and recovered once during this rep"
          : `Tracking briefly lost and recovered ${rejectionCount} times during this rep`,
      );
    }

    if (patternMismatch) {
      score -= 20;
      notes.push("This set's motion didn't clearly match the selected exercise");
    }

    if (alignmentReason === "angled") {
      score -= 15;
      notes.push("Filmed from an angle; measured along the bar's own axis");
    } else if (alignmentReason === "unknown") {
      score -= 10;
      notes.push("Camera framing couldn't be confirmed");
    }
    // "axial" (front/foot-on framing) is a legitimate choice -- see
    // evaluateAutoStartReadiness's own comment in bar-tracker-dialog.tsx --
    // so it earns no penalty here; it degrades bar-path drift specifically,
    // not the position/velocity confidence this score is built from.

    const chainPenalty = chainPenalties?.get(rep.repNumber);
    if (chainPenalty && chainPenalty.penalty > 0) {
      score -= chainPenalty.penalty;
      if (chainPenalty.note) notes.push(chainPenalty.note);
    }

    score = Math.max(5, Math.min(100, Math.round(score)));
    const label: RepTrustScore["label"] = score >= 80 ? "high" : score >= 55 ? "medium" : "low";
    return { repNumber: rep.repNumber, score, label, notes };
  });
}


// The largest bar travel each movement pattern can physically produce, as a fraction of the
// athlete's own standing height. Deliberately generous -- these are not form judgements, they
// are "no human body can do this" ceilings, sized so a legitimate rep by anyone never trips
// them and a broken calibration always does.
//
// Why this exists at all: every check upstream of here asks whether the CAMERA GEOMETRY looks
// trustworthy, and that turned out to be genuinely hard to get right. Two attempts failed on
// real footage. The first required head-to-ankle to be mostly vertical, which a bench filmed
// end-on satisfies perfectly because the body runs up the frame just like a standing one. The
// second compared head-to-ankle against shoulder width, expecting foreshortening to shrink the
// body and leave the shoulders alone -- but under the strong perspective of a wide lens with
// the athlete's feet close to it, the near ankles are magnified and the far shoulders shrink,
// so the ratio moves the WRONG WAY and the check passes the very case it was written to catch.
// Confirmed on a real set: camera at the foot of a bench, 121 of 639 frames still calibrated,
// range of motion reported as 180.5cm against roughly 39cm actually pressed.
//
// This check asks a different question -- not "does the geometry look right" but "is the
// ANSWER possible". It needs no view of the camera at all, so no angle can defeat it. It is a
// backstop, not a cure: it makes a bad calibration fail loudly instead of publishing confident
// nonsense. Getting a right answer for a given angle is a separate problem.
// THESE TABLES ARE NOW THE ORIGINALS THE REGISTRY IS CHECKED AGAINST, and that is the only
// reason they are still here. shared/camera-tunables-by-lift.ts holds a per-lift COPY of every
// value in them (Scott, 2026-10-06: "make sure they are their own separate individual numbers"),
// and `camera-tunables-are-a-copy.test.ts` asserts each copy against the entry below -- so a
// value edited here without the registry following fails rather than drifting silently. Same
// shape as the Swift arbiter port: change one, change both.
export const MAX_ROM_FRACTION_OF_HEIGHT: Record<string, number> = {
  // Bounded by arm length. Upper arm plus forearm is ~0.35 of height, and a press cannot
  // exceed it; 0.5 leaves generous room for a long-armed athlete and a deep arch.
  horizontal_press_or_row: 0.5,
  // Hip travel from lockout to below parallel; ~0.3 of height typically.
  squat: 0.6,
  // Floor to lockout, bounded by the distance from the bar's start height to the hip.
  deadlift: 0.7,
  overhead_press: 0.7,
  // Buckets below come from exercise-camera-profile.ts's romBucketForExercise -- see its own
  // comment for why they are deliberately generous. An Olympic lift is the one movement that
  // legally travels further than the athlete is tall: the bar starts on the floor and finishes
  // locked out overhead.
  olympic: 1.35,
  vertical_pull: 0.55,
  elbow_flexion_extension: 0.45,
  // A calf raise moves ~0.05 of standing height. Under the old 1.3x default a scale several
  // times too large still landed inside the ceiling and reported as an ordinary number.
  ankle_or_shrug: 0.2,
  lunge_or_step: 0.55,
  dip_or_pushup: 0.45,
};

// Anything not named above (jumps, carries, Olympic lifts, unknown exercises) gets this. A
// snatch legitimately moves the bar from the floor to overhead, which for a short athlete can
// exceed their own height, so the catch-all has to sit above 1.0 or it would reject correct
// Olympic lifts -- see this file's note in docs/camera-tracking-notes.md about those needing
// their own model regardless.
export const DEFAULT_MAX_ROM_FRACTION = 1.3;

// The other half, and it was missing. A ceiling alone only catches a scale read too LARGE. A
// simulation over 48 realistic camera positions produced published ranges of motion from 6.1cm
// upward against a true 39.4cm -- so under-reads are just as real as over-reads, and a 6cm
// bench press is exactly as impossible as a 299cm one. Anything at or below these fractions
// is not a rep that was measured badly, it is a scale that was read wrong.
//
// Set well under any real working range: a bench press moves the bar roughly 0.2x of standing
// height even for a very short-armed lifter benching to a high touch point, so 0.08 leaves
// generous room while still catching a scale several times too small.
export const MIN_ROM_FRACTION_OF_HEIGHT: Record<string, number> = {
  horizontal_press_or_row: 0.08,
  squat: 0.10,
  deadlift: 0.12,
  overhead_press: 0.10,
  olympic: 0.15,
  vertical_pull: 0.08,
  elbow_flexion_extension: 0.04,
  ankle_or_shrug: 0.01,
  lunge_or_step: 0.06,
  dip_or_pushup: 0.05,
};

export const DEFAULT_MIN_ROM_FRACTION = 0.05;

/**
 * How far the tracked point travelled along the lift across a whole take, end to end.
 *
 * Exists to tell a scale that is too small apart from reps that could not be separated -- see the
 * floor branch of implausibleRangeOfMotion, which is the only thing that reads it. Works on a
 * stored trace (centimetres) and on a live one (metres) alike, since the caller is comparing it
 * against a threshold in its own units either way.
 */
export function traceSpanAlongLift(points: { y: number }[]): number | null {
  if (points.length === 0) return null;
  let lo = points[0].y;
  let hi = points[0].y;
  for (const p of points) {
    if (p.y < lo) lo = p.y;
    if (p.y > hi) hi = p.y;
  }
  return hi - lo;
}

/**
 * Whether a computed range of motion is physically possible for this athlete and movement.
 * Returns null when it is fine (or when there is not enough information to judge), otherwise a
 * human-readable reason the caller should surface INSTEAD of the metrics.
 *
 * Takes the athlete's height because every ceiling above is anthropometric -- an absolute
 * centimetre limit would be wrong at both ends of the height range.
 */
export function implausibleRangeOfMotion(
  // Nullable: a take with no real-world scale has no range of motion to judge, and "no answer"
  // is the correct response rather than a rejection.
  romCm: number | null,
  heightIn: number | null | undefined,
  movementPattern: string | null | undefined,
  // How far the tracked point travelled across the WHOLE take, end to end. Optional, because a
  // caller that does not have the trace in hand is no worse off than before this existed -- it
  // just gets the old, sometimes-wrong attribution on the floor branch below.
  traceSpanCm?: number | null,
  // This lift's own rep gate. The default resolves the same two fractions the tables above hold
  // (they were copied into the registry verbatim), so a caller that passes nothing is unchanged.
  tunables: ResolvedCameraTunables = cameraTunablesFor(null, movementPattern),
): string | null {
  if (!heightIn || heightIn <= 0) return null;
  if (romCm == null || !Number.isFinite(romCm) || romCm <= 0) return null;
  const heightCm = heightIn * 2.54;
  const ceilingCm = heightCm * tunables.values.maxRomFractionOfHeight;
  const floorCm = heightCm * tunables.values.minRomFractionOfHeight;
  if (romCm < floorCm) {
    // "about 1x SHORTER" (2026-11-24, a press at 18cm against a 19cm floor) says nothing: a
    // factor under 1.5 reads as a percentage instead.
    const ratio = floorCm / romCm;
    const underBy = ratio < 1.5 ? `${Math.round((ratio - 1) * 100)}%` : `${Math.round(ratio * 10) / 10}x`;
    // A range of motion under the floor has two causes that look identical in this number alone,
    // and telling the athlete the wrong one sends them to do the wrong thing about it.
    //
    // If the SCALE is too small, everything shrinks together -- each rep and the whole take with
    // it. If the scale is fine and the segmenter split one rep into several, each rep shrinks
    // while the take's total travel stays exactly where it should be. So the trace's end-to-end
    // span tells them apart, and it needs no new threshold: the same floor this branch already
    // applies, asked of the whole take instead of one rep.
    //
    // Three real bench captures are why. They reported 7 to 9cm of range of motion and were told
    // the scale was misread; their traces span 30, 36 and 53cm, which for a bench press that
    // travels about 40 and returns to the same place each rep is what a CORRECT scale looks
    // like. Segmentation cut roughly one rep's worth of travel into fourteen to nineteen pieces,
    // and the athlete was sent to re-film a camera setup that was fine.
    //
    // THE SPLIT IS SUGGESTIVE, NOT DECISIVE, and the wording below is deliberately hedged to
    // match. A clean set whose scale is moderately wrong shrinks its span along with its reps,
    // but only by the same factor: at the ~2.6x error needed to push a bench press under this
    // floor at all, the span lands near 23cm, which is above the floor and would be read here as
    // a splitting problem. The span-to-rep RATIO was tried instead and separates worse -- honest
    // takes in the corpus run 1.5 to 3.3 and the three bad ones 4.1 to 6.5, which is not a gap
    // to put a threshold in. So this says which cause is more likely and says that re-filming
    // may not help, rather than asserting a cause it cannot actually establish from one number.
    // Three captures from one athlete is not enough to do better, and pretending otherwise is
    // how a confident wrong diagnosis gets shipped a second time.
    if (traceSpanCm != null && Number.isFinite(traceSpanCm) && traceSpanCm >= floorCm) {
      return (
        `Range of motion came out as ${Math.round(romCm)}cm per rep, about ${underBy} SHORTER ` +
        `than this movement can travel for your height, but the bar covered ` +
        `${Math.round(traceSpanCm)}cm across the whole set, which is a plausible distance for ` +
        `it. That points at the reps being split rather than the camera's scale being wrong, so ` +
        `re-filming may not change it. Either way the rep count and every number built on it ` +
        `are wrong for this take.`
      );
    }
    return (
      `Range of motion came out as ${Math.round(romCm)}cm, about ${underBy} SHORTER than this ` +
      `movement can travel for your height. That means the camera's real-world scale was ` +
      `misread, so every number from this take would be wrong by the same factor.`
    );
  }
  if (romCm <= ceilingCm) return null;
  const overBy = Math.round((romCm / ceilingCm) * 10) / 10;
  return (
    `Range of motion came out as ${Math.round(romCm)}cm, about ${overBy}x further than this ` +
    `movement can physically travel for your height. That means the camera's real-world scale ` +
    `was misread, so every number from this take would be wrong by the same factor.`
  );
}

// The same "is this answer possible for a human body" question, asked of bar path deviation.
//
// Range of motion had this check and deviation had nothing, so a take could be rejected for
// travelling too far up and accepted while reporting that the bar wandered a metre sideways.
// The stored corpus has exactly that: bar path deviations of 108cm and 78cm on bench sets, next
// to 24cm as the worst a back squat ever produced.
//
// Deviation is bounded by anatomy in a way that needs no movement-specific reasoning for most
// lifts: the bar is held in two hands attached to one torso, so how far it can wander sideways
// or forward is a fraction of the athlete's own frame, not an open number. The exception is the
// Olympic lifts, where the bar loops around the knees by design and a deviation that would be
// alarming on a squat is the correct shape -- see docs/camera-tracking-notes.md on why those
// need their own path model at all.
//
// Set deliberately loose. This is a last-resort "the scale is wrong" detector, not a coaching
// threshold: a 30cm drift on a squat is bad lifting and the athlete should see it. In the corpus
// the worst genuine take runs 0.12 of standing height, so 0.20 is most of a factor of two clear
// of anything real while still catching the metre-wide readings, which are scale failures
// wearing a form fault's clothing.
export const MAX_DEVIATION_FRACTION_OF_HEIGHT: Record<string, number> = {
  olympic: 0.3,
};

export const DEFAULT_MAX_DEVIATION_FRACTION = 0.2;

/**
 * Whether a computed bar path deviation is physically possible for this athlete and movement.
 * Returns null when it is fine, or when there is not enough information to judge, otherwise a
 * human-readable reason the caller should surface INSTEAD of the metrics -- the same contract
 * implausibleRangeOfMotion has, and for the same reason: a deviation this large does not mean
 * the athlete moved that way, it means the take's scale is wrong and every number on it is
 * wrong by the same factor.
 *
 * There is no floor to match the range-of-motion one. A deviation of zero is what a perfect rep
 * looks like, so a small number here is good news rather than evidence of a bad scale.
 */
export function implausibleBarPathDeviation(
  deviationCm: number | null,
  heightIn: number | null | undefined,
  movementPattern: string | null | undefined,
  tunables: ResolvedCameraTunables = cameraTunablesFor(null, movementPattern),
): string | null {
  if (!heightIn || heightIn <= 0) return null;
  if (deviationCm == null || !Number.isFinite(deviationCm) || deviationCm <= 0) return null;
  const heightCm = heightIn * 2.54;
  const ceilingCm = heightCm * tunables.values.maxDeviationFractionOfHeight;
  if (deviationCm <= ceilingCm) return null;
  const overBy = Math.round((deviationCm / ceilingCm) * 10) / 10;
  // "about 1x further than it can drift" is not a sentence that says anything -- it rounds to 1
  // for anything just over the ceiling, and reads as "no further at all". Say how far over it is
  // in centimetres instead, which is the part an athlete can picture.
  const byHowMuch =
    overBy > 1
      ? `about ${overBy}x further than this movement can drift for your height`
      : `further than the ${Math.round(ceilingCm)}cm this movement can drift for your height`;
  return (
    `Bar path drifted ${Math.round(deviationCm)}cm off line, ${byHowMuch}. That means the ` +
    `camera's real-world scale was misread, so every number from this take would be wrong by ` +
    `the same factor.`
  );
}

// Fraction of a take's own typical rep size that a reversal must clear to count as a rep.
//
// The existing rep gate is BASE_MIN_REP_AMPLITUDE_CM, an absolute 20cm. That is a good gate
// when a real-world scale exists, and it stays in use for every lift that has one. It cannot
// work without one: a threshold in centimetres applied to a trace in pixel-units is meaningless,
// and when the scale was merely WRONG it did visible damage -- at a 4x-inflated scale an
// athlete's ordinary settling wobble cleared 20cm and 11 real bench reps segmented into 18.
//
// So when there is no scale, the take calibrates its own gate. Real reps in a set are all
// roughly the same size and are far larger than the noise between them, so a fraction of the
// take's own typical reversal separates them cleanly without knowing what a centimetre is.
//
// 0.4 sits in the wide gap between those two populations: settling, grip adjustment and pose
// jitter run well under half a real rep, while genuine reps -- including a last rep that
// shortens with fatigue -- stay comfortably above it.
const RELATIVE_REP_AMPLITUDE_FRACTION = 0.4;

// A take needs at least this many candidate reversals before its own typical size means
// anything. Below it there is nothing to take a median of, and one reversal would define
// itself as typical and always pass.
const MIN_REVERSALS_FOR_RELATIVE_GATE = 3;

// WHICH REVERSALS COUNT AS "TYPICAL", AND WHY THE PLAIN MEDIAN WAS THE WRONG ONE.
//
// The exploratory pass is deliberately permissive -- it enumerates every reversal, noise
// included -- and the gate was then a fraction of the MEDIAN of all of them. That is only the
// size of a rep if real reps are the majority of what the pass returned, and they are not: at a
// gate of 2% of span a bench set returns five distinct populations, and the reps are the
// smallest of the five by count.
//
// Measured on a ten-rep bench trace with a sticking-point dip, the exploratory pass returned 52
// phases whose amplitudes clustered at 0.4-0.8cm (pose noise), 4.8-5.9cm (the dip itself),
// 12.0-12.7cm (what is left of the press after the dip splits it), 29.4-30.0cm and 36.7-36.8cm
// (the real thing). The median landed at 12.3cm -- a third of a real rep, and squarely inside a
// noise population -- so the gate came out at 4.9cm and split ten reps into nineteen.
//
// Reps are the LARGE population, so that is what to take the median of -- everything at least
// some fraction of the biggest reversal in the take.
//
// WHY A LADDER AND NOT ONE FRACTION. The two failures pull in opposite directions.
//
// Cut too low and the fragments the dip already created stay in the population and drag the
// median down, which lowers the gate, which keeps them split -- the estimate defends the very
// error it is supposed to fix. A single 0.25 cut still split a 10cm dip on a 38cm press.
//
// Cut too high and one wild pose frame becomes the maximum on its own, nothing else clears the
// bar, and there is no population left to take a median of. Falling straight back to the whole
// list there restores the original bug in full.
//
// So: strictest cut first, and drop to the next only when the current one left fewer than
// MIN_REVERSALS_FOR_RELATIVE_GATE values behind. On a clean set 0.5 holds and the median is a
// real rep. Against a spike four times the height of the lift, 0.5 and 0.35 each select only
// the spike, 0.25 admits the presses, and the median is a real rep again. A set whose last reps
// shorten under fatigue is the case the ladder must NOT exclude, and does not need to: a short
// rep dropping out of the population only moves the estimate, and the gate is 40% of it, so a
// rep at less than half the height of the tallest is still comfortably above the bar.
const LARGE_REVERSAL_FRACTIONS_OF_MAX = [0.5, 0.35, 0.25];

// THE SETUP CAN BE THE LARGEST THING IN THE TAKE, AND THEN THE LADDER PICKS IT.
//
// Bench press, 2026-09-29, 135lb x 10 beside an OVR sensor, filmed at an angle from the foot
// of the bench: the wrists were tracked from the moment the athlete walked in, so the take's
// biggest reversals were lying down (153cm), the un-rack (120, 112, 192cm) and the re-rack (67,
// 80cm). Four of those cleared the 0.5 cut, which is at least MIN_REVERSALS_FOR_RELATIVE_GATE,
// so "typical" came out at 136cm, the gate at 54cm, and every real press -- 26 to 49cm, twenty
// three of them -- fell under it. Three "reps" were reported, with a 116cm range of motion that
// was really the athlete standing up, and the sensor beside it had ten at 37cm.
//
// The ladder cannot tell a set of three large movements from a set of three reps: both are a
// small population of big reversals. The one thing that can is the number the athlete already
// gave -- the reps on the set. So when it is known, every cut on the ladder (plus a looser one,
// so a take whose reps sit far below its setup still has a candidate) is tried and the gate
// whose rep count lands nearest it wins, ties to the stricter gate. The athlete's number only
// ever chooses among gates the trace itself proposed; it cannot make the segmenter find a rep
// that is not there, and the count it produces is still reported against it (see the
// "Tracked N reps on a set prescribed at M" notice in av-bar-tracker-dialog.tsx).
const LARGE_REVERSAL_FRACTIONS_WITH_EXPECTED_REPS = [0.5, 0.35, 0.25, 0.2, 0.15];

/**
 * Segments reps WITHOUT a real-world scale, by deriving the amplitude gate from the trace
 * itself. `positions` may be in any consistent unit, including raw pixel-space.
 *
 * Two passes. The first uses a deliberately permissive gate to enumerate every reversal,
 * including noise. The median of those amplitudes is then the take's own sense of "a normal
 * movement", and the second pass gates at a fraction of it.
 *
 * A median, not a mean or a max: a single tracking spike would drag a mean upward and would
 * BE the max, and either would then raise the gate high enough to discard real reps -- the
 * failure mode that matters most, since a missed rep is worse than an extra one here.
 *
 * Returns null when the take has too few reversals to judge, so the caller can fall back
 * rather than trust a gate derived from nothing.
 */
export function segmentPhasesRelative(
  positions: number[],
  /** A hard minimum for the derived gate, in the same units as `positions`.
   *
   * Only meaningful when those units are real metres. A trace with no scale has no floor to
   * offer -- the caller passes nothing and the gate is purely relative, which is the whole
   * point of that path. With a scale it is what stops a take containing NO reps from having its
   * own noise elected as typical and segmented into hundreds of them: a relative gate cannot
   * tell "small reps" from "no reps", because in both cases the large population is all there
   * is. That question needs a real-world size, and this is it.
   */
  floor?: number,
): { startIdx: number; endIdx: number }[] | null {
  if (positions.length < 2) return null;
  const span = Math.max(...positions) - Math.min(...positions);
  if (!(span > 0)) return null;

  // Permissive enough to catch everything real while still collapsing single-sample jitter.
  const exploratory = segmentPhases(positions, span * 0.02);
  if (exploratory.length < MIN_REVERSALS_FOR_RELATIVE_GATE) return null;

  const amplitudes = exploratory
    .map((p) => Math.abs(positions[p.endIdx] - positions[p.startIdx]))
    .filter((a) => a > 0);
  if (amplitudes.length < MIN_REVERSALS_FOR_RELATIVE_GATE) return null;

  // The median of the LARGE population, not of everything -- see
  // LARGE_REVERSAL_FRACTION_OF_MAX for the measurement that forced this.
  const biggest = Math.max(...amplitudes);
  const gateForPool = (pool: number[]): number | null => {
    const sorted = [...pool].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const typical = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    if (!(typical > 0)) return null;
    const gate = typical * RELATIVE_REP_AMPLITUDE_FRACTION;
    return floor != null && floor > gate ? floor : gate;
  };

  // Strictest first. Falls through to the whole list only when even the loosest cut left too
  // little to take a median of, which means the take had no population worth separating.
  const pool =
    LARGE_REVERSAL_FRACTIONS_OF_MAX.map((f) => amplitudes.filter((a) => a >= biggest * f)).find(
      (c) => c.length >= MIN_REVERSALS_FOR_RELATIVE_GATE,
    ) ?? amplitudes;
  const gate = gateForPool(pool);
  if (gate == null) return null;
  return segmentPhases(positions, gate);
}

/**
 * Every gate the ladder can propose for this trace, strictest first and de-duplicated -- the
 * same cuts segmentPhasesRelative walks, plus the two looser ones in
 * LARGE_REVERSAL_FRACTIONS_WITH_EXPECTED_REPS. summarizeTrackedSet runs the whole rep
 * extraction at each and lets the athlete's own rep count choose (see its expectedReps).
 * Empty when the take has too few reversals to propose anything.
 */
export function relativeGateCandidates(positions: number[], floor?: number): number[] {
  if (positions.length < 2) return [];
  const span = Math.max(...positions) - Math.min(...positions);
  if (!(span > 0)) return [];
  const exploratory = segmentPhases(positions, span * 0.02);
  const amplitudes = exploratory
    .map((p) => Math.abs(positions[p.endIdx] - positions[p.startIdx]))
    .filter((a) => a > 0);
  if (amplitudes.length < MIN_REVERSALS_FOR_RELATIVE_GATE) return [];
  const biggest = Math.max(...amplitudes);
  const gates: number[] = [];
  for (const f of LARGE_REVERSAL_FRACTIONS_WITH_EXPECTED_REPS) {
    const pool = amplitudes.filter((a) => a >= biggest * f).sort((a, b) => a - b);
    if (pool.length < MIN_REVERSALS_FOR_RELATIVE_GATE) continue;
    const mid = Math.floor(pool.length / 2);
    const typical = pool.length % 2 === 0 ? (pool[mid - 1] + pool[mid]) / 2 : pool[mid];
    if (!(typical > 0)) continue;
    const raw = typical * RELATIVE_REP_AMPLITUDE_FRACTION;
    const gate = floor != null && floor > raw ? floor : raw;
    if (!gates.some((g) => Math.abs(g - gate) < 1e-9)) gates.push(gate);
  }
  return gates;
}

// A trace with no real-world scale still has to pass through filters that assume one.
//
// rejectImplausibleAccelerationSpikes caps acceleration at a multiple of gravity, and
// robustPeakSpeed discards any frame reading faster than MAX_PLAUSIBLE_LIFT_VELOCITY_MPS. Both
// are stated in metres. Handed a trace in arbitrary units they do not merely stop helping, they
// actively corrupt: a trace whose numbers happen to be large reads as one continuous
// physically-impossible event, so every frame is rejected and the peak collapses to the ceiling;
// one whose numbers are small sails through unfiltered. The same five reps segmented as four at
// one scale and eight at another, which is how this was found.
//
// So the trace is first rescaled to a nominal, physically ordinary size. The choice of nominal
// value does not matter and is not a claim about the athlete: every number the scale-free path
// reports is either a duration or a ratio, and multiplying every position by a constant changes
// neither. What it buys is that the filters run in the regime they were tuned for and go back to
// removing tracking glitches, which is their real job.
const NOMINAL_SCALE_FREE_ROM_M = 0.5;

export function normalizeTraceScale(points: TrackedPoint[]): TrackedPoint[] {
  if (points.length < 2) return points;
  const ys = points.map((p) => p.y).sort((a, b) => a - b);
  // 5th to 95th percentile rather than min-to-max, so one stray frame cannot set the scale for
  // the whole take.
  const low = ys[Math.floor(ys.length * 0.05)];
  const high = ys[Math.floor(ys.length * 0.95)];
  const span = Math.abs(high - low);
  if (!(span > 0) || !Number.isFinite(span)) return points;
  const factor = NOMINAL_SCALE_FREE_ROM_M / span;
  return points.map((p) => ({ ...p, x: p.x * factor, y: p.y * factor, z: p.z * factor }));
}

// What a set is still worth reporting when no real-world scale could be established.
//
// Until now the answer was "nothing". A bench press, and every seated lift after the posture
// work, saved its video and withheld every number -- including the ones that never needed a
// scale in the first place. How long each rep took, how much the bar slowed across the set, how
// long it took to reach top speed, and how far it drifted as a share of its own travel are all
// times or ratios. Metres cancel out of every one of them.
//
// That matters most on exactly the lift where it was worst. Velocity loss across a set is the
// number a velocity-based-training athlete actually trains against, and it is a percentage. It
// was being thrown away with the metres it does not need.
//
// Nothing here carries a unit that depends on calibration. There is deliberately no "velocity"
// field of any kind, in any disguise: a number in trace units per second would look like a
// speed, sort like a speed, and be compared against last week's speed by an athlete who has no
// way to know the units changed.
export type ScaleFreeRep = {
  repNumber: number;
  concentricSeconds: number;
  eccentricSeconds: number | null;
  /** Null when the trace was too coarse to locate the peak -- see MIN_SAMPLES_TO_PEAK. Not the
   * same as zero, which used to be reported for exactly this case and read as "peaked
   * instantly". A consumer must render the absence, not substitute a zero. */
  timeToPeakVelocitySeconds: number | null;
  /** This rep's peak speed as a share of the set's fastest rep. The fastest rep is 1. */
  relativePeakVelocity: number;
  /** Knee/hip angle at the bottom, in degrees. An angle is a ratio of two lengths, so it needs
   * no scale -- this is the one positional metric that survives. */
  depthDeg?: number | null;
};

export type ScaleFreeMetrics = {
  repCount: number;
  reps: ScaleFreeRep[];
  /** Mean concentric and eccentric duration across the set, in seconds. */
  concentricSeconds: number;
  eccentricSeconds: number | null;
  /** Drop in mean speed from the first rep to the last, as a percentage. Null for a single rep. */
  velocityLossPercent: number | null;
  /** Bar drift, as a percentage of the distance the bar actually travelled. The absolute
   * centimetre version needs a scale; this one is drift divided by travel, so it does not. */
  barPathDriftPercentOfRom: number | null;
};

/** The scale-invariant part of a set's metrics.
 *
 * Takes a RepMetrics computed from an UNSCALED trace (summarizeTrackedSet with
 * relativeSegmentation on). Every unit-bearing field on that input is in arbitrary trace units
 * and is dropped here rather than reported. */
export function toScaleFreeMetrics(metrics: RepMetrics): ScaleFreeMetrics | null {
  const reps = metrics.repBreakdown;
  if (!reps.length) return null;

  const fastest = Math.max(...reps.map((r) => r.peakVelocityMps), 0);
  const scaleFreeReps: ScaleFreeRep[] = reps.map((r, i) => ({
    repNumber: r.repNumber ?? i + 1,
    concentricSeconds: r.concentricSeconds,
    eccentricSeconds: r.eccentricSeconds ?? null,
    timeToPeakVelocitySeconds: r.timeToPeakVelocitySeconds,
    relativePeakVelocity:
      fastest > 0 ? Math.round((r.peakVelocityMps / fastest) * 1000) / 1000 : 0,
    depthDeg: r.depthDeg ?? null,
  }));

  const meanConcentric =
    Math.round((reps.reduce((a, r) => a + r.concentricSeconds, 0) / reps.length) * 100) / 100;
  const eccentricValues = reps
    .map((r) => r.eccentricSeconds)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const meanEccentric =
    eccentricValues.length > 0
      ? Math.round((eccentricValues.reduce((a, v) => a + v, 0) / eccentricValues.length) * 100) / 100
      : null;

  // Both sides of this ratio come from the same unscaled trace, so whatever the units were, they
  // divide out. Guarded on the mean ROM being positive: a set whose reps registered no travel at
  // all has nothing to express drift as a share of.
  const meanRom = reps.reduce((a, r) => a + (r.romCm ?? 0), 0) / reps.length;
  const deviation = metrics.barPathDeviationCm;
  const barPathDriftPercentOfRom =
    meanRom > 0 && deviation != null && Number.isFinite(deviation)
      ? Math.round((deviation / meanRom) * 1000) / 10
      : null;

  return {
    repCount: reps.length,
    reps: scaleFreeReps,
    concentricSeconds: meanConcentric,
    eccentricSeconds: meanEccentric,
    velocityLossPercent: metrics.velocityLossPercent ?? null,
    barPathDriftPercentOfRom,
  };
}

// FILMING FROM ANYWHERE: SEGMENT ALONG THE AXIS THE BAR ACTUALLY MOVED ON.
//
// Everything above segments reps out of the image-VERTICAL trace alone. That is correct only
// while the lift's real motion is vertical in the frame, which is true for a squat filmed from
// the side and false the moment the camera moves. A bench press filmed from the foot of the
// bench is the extreme case: the press points down the lens, so what survives in image-y is a
// fraction of the real range, most reversals never clear the rep-amplitude gate, and ten reps
// segment as two. The numbers that come out of that are not noisy, they are answers to a
// different question -- two reps of eleven seconds each.
//
// The fix is to stop assuming which direction "up" is on the sensor and measure it. The bar's
// motion in the image plane is overwhelmingly along one line whatever the camera angle, because
// a rep is a there-and-back along a single path; the scatter across that line is grip sway and
// tracking noise. So the first principal component of the (x, y) trace IS the movement axis,
// and projecting onto it recovers the full swing that image-y only saw a component of.
//
// Two properties make this safe to apply everywhere rather than behind a mode:
//
//   - On a correctly filmed lift the principal axis IS near-vertical, so the projection is
//     within a percent or two of today's y and every validated number stays where it was. It
//     degrades into current behaviour rather than replacing it.
//   - The sign is pinned to y, so y keeps its polarity (a larger y is LOWER, as worldVerticalSign pins it). The concentric-vs-eccentric
//     heuristic, the first-phase hint and the phantom-phase filter are all comparisons along
//     this axis and keep their meaning untouched.
//
// What this does NOT do, and no amount of calibration can from one camera: recover motion along
// the lens axis itself. Filmed square from the foot of the bench, the part of the press pointing
// at the phone is not foreshortened, it is absent, and bar-path deviation in that direction
// cannot be measured at all. This recovers the rep structure from an oblique angle. It does not
// make a head-on view equivalent to a side view, and the film guidance still asks for the side.
const AXIS_DOMINANCE_RATIO = 1.2;

export function dominantAxisProjection(points: { x: number; y: number }[]): number[] {
  return dominantAxisFrame(points).along;
}

/** The movement axis worked out from the BAR itself, rather than from the trace it drew.
 *
 * A barbell is rigid and horizontal, and the lift is perpendicular to it. So the line between
 * the two hands states the horizontal directly, every frame, and the direction the bar travels
 * is its perpendicular -- no covariance, no assumption about which way the camera is pointing,
 * and nothing inferred from how far anything happened to move.
 *
 * This is a better answer than the trace's own principal component wherever it is available.
 * The principal component has to be RECOVERED from motion, so it degrades exactly when the
 * motion is small in frame or noisy, which is the case that needs it most. The grip line is
 * measured from a rigid object the tracker is holding lock on regardless of how the set went --
 * on the sets in question the object detector was running at 91% confidence on 566 of 636
 * frames while the reps themselves were being missed.
 *
 * It also survives the case that defeats the body's own sense of up. That comes from comparing
 * shoulder height against hip height, and it gives up when the two are within 5% of each other
 * -- which is precisely what an athlete lying flat on a bench looks like. The bar does not
 * care: filmed from the side or square down the length of the bench, it still reads broadside,
 * and its perpendicular is still the press.
 *
 * Returns null when the pairs are too few or too inconsistent to state a direction, so the
 * caller falls back to the trace. The median is taken over angles rather than vectors so a
 * handful of frames where the tracker briefly lost one hand cannot swing the result.
 */
const MIN_GRIP_PAIRS_FOR_AXIS = 12;
const MIN_GRIP_SEPARATION_FRACTION = 0.02;

/** How far across the movement axis a tracked point may sit from where the bar actually is,
 *  before it is treated as not being on the bar. A barbell drifts sideways by centimetres; a
 *  quarter of a metre is already a generous allowance for a real lift, and nothing legitimate
 *  reaches it on a squat, bench, press or row. */
const MAX_ACROSS_AXIS_DEVIATION_M = 0.25;

/**
 * DROP THE FRAMES WHERE THE TRACKED POINT WAS NOT ON THE BAR.
 *
 * A rear-view squat came back with 186cm of travel ALONG the movement axis and 150cm ACROSS it.
 * The along figure is right -- it is five reps of about 80cm. The across figure is not a bar: a
 * loaded barbell moves sideways by a few centimetres, and a metre and a half of lateral travel
 * is the traced point leaving the bar and coming back, repeatedly.
 *
 * That wandering is what inflates the rep count. The point the trace follows is the midpoint
 * between two fused grip reads, so when one of them jumps -- onto the other hand, onto a plate
 * on the rack behind -- the midpoint swings, and the swing looks like vertical motion to the
 * segmenter as well as horizontal. Six reps on a five-rep set is the visible half of it; the
 * velocity numbers carry the same error invisibly.
 *
 * The bar's real line across the frame is the median of where the point sat, not its mean --
 * the excursions are exactly what a mean would chase. A point a quarter of a metre off that
 * line is dropped rather than smoothed, because smoothing an outlier drags the good samples
 * either side of it toward a place the bar never was.
 *
 * Deliberately never drops more than a third of the trace: if most of the take is that far off
 * the median line, the axis is what is wrong and thinning the trace would replace one bad answer
 * with no answer at all.
 */
export function dropAcrossAxisOutliers(
  trace: TrackedPoint[],
  axis: { x: number; y: number } | null,
): { kept: TrackedPoint[]; dropped: number } {
  // A COPY, NEVER THE CALLER'S OWN ARRAY.
  //
  // Every early return here used to hand back the input array itself, and the caller's way of
  // applying the result is `trace.length = 0; trace.push(...cleanedTrace)`. When kept IS trace,
  // the first statement empties the array the second one is about to read, so the spread copies
  // nothing and the trace is annihilated -- in exactly the three cases these guards exist to
  // protect: no axis, too few points, or too much of the take off-axis to thin safely.
  //
  // That is what a real back squat hit. 787 of 856 frames produced a bar point, more than a
  // third of them sat off the median line, the "never drop more than a third" guard fired as
  // designed -- and the take came back with 0 tracked points and told the athlete to keep the
  // bar in frame, which he had. The set before it, with only 79 points off-axis, took the
  // filtering path below, got a genuinely new array back, and read fine. So the failure
  // appeared only on the takes the guard was meant to save.
  if (!axis || trace.length < 8) return { kept: [...trace], dropped: 0 };
  const across = trace.map((p) => -p.x * axis.y + p.y * axis.x);
  const sorted = [...across].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const kept: TrackedPoint[] = [];
  let dropped = 0;
  for (let i = 0; i < trace.length; i++) {
    if (Math.abs(across[i] - median) > MAX_ACROSS_AXIS_DEVIATION_M) dropped++;
    else kept.push(trace[i]);
  }
  // Same aliasing hazard as the guards at the top -- see their comment.
  if (dropped > trace.length / 3) return { kept: [...trace], dropped: 0 };
  return { kept, dropped };
}

/** One tracked point for the bar, from whichever hands were visible this frame.
 *
 * THE POINT HAS TO KEEP MEANING THE SAME THING.
 *
 * With both hands it is their midpoint -- the middle of the bar. With one hand it used to be
 * THAT HAND, and nothing recorded that the meaning had changed. So on a set where one side
 * tracked intermittently, the traced point jumped between the middle of the bar and the end of
 * it, over and over: half a grip width, roughly 25-30cm on a bench press, appearing and
 * disappearing with the detector rather than with the lift.
 *
 * The segmenter cannot tell that apart from movement. A ten-rep bench press with the right hand
 * seen on 316 of 747 frames came back as 31 reps, which then made each "rep" a third of a real
 * one and put range of motion at 9cm -- read afterwards as a calibration fault, which it was not.
 * The same jumping is the 45.9cm of across-axis travel on a lift whose bar moves sideways by a
 * couple of centimetres.
 *
 * A hand and the midpoint differ by half the grip, and the grip is fixed for the length of a set,
 * so the most recent measured half-span carries the lone hand back to the middle of the bar.
 * Without one -- one side has not yet been seen at all -- the bare hand is still the best
 * available answer and is used as before.
 */
export function barPointFromSides(
  left: { x: number; y: number; confidence: number } | null,
  right: { x: number; y: number; confidence: number } | null,
  lastHalfSpan: { x: number; y: number } | null,
  // The last accepted bar point, used only to settle which side a lone hand is -- see below.
  // Optional so a caller with no trace yet (and the unit tests for the raw geometry) can omit it.
  prevPoint?: { x: number; y: number } | null,
): {
  point: { x: number; y: number; confidence: number } | null;
  halfSpan: { x: number; y: number } | null;
  /** True when continuity overruled Vision's left/right label -- counted, because a guard that
   *  cannot be shown to have fired is a guard nobody can tune. */
  sideFlipped?: boolean;
} {
  if (left && right) {
    return {
      point: {
        x: (left.x + right.x) / 2,
        y: (left.y + right.y) / 2,
        confidence: (left.confidence + right.confidence) / 2,
      },
      // Measured this frame, so it replaces whatever was carried in.
      halfSpan: { x: (right.x - left.x) / 2, y: (right.y - left.y) / 2 },
    };
  }
  const lone = left ?? right;
  if (!lone) return { point: null, halfSpan: lastHalfSpan };
  if (!lastHalfSpan) return { point: lone, halfSpan: lastHalfSpan };
  // Left sits half a span short of the middle; right sits half a span past it.
  let sign = left ? 1 : -1;
  let flipped = false;

  // WHICH SIDE THIS IS, SETTLED BY CONTINUITY RATHER THAN BY THE LABEL.
  //
  // The sign above trusts Vision's left/right labelling, and on a bench press filmed head-on
  // the arms sit either side of the midline at nearly the same depth -- which is exactly the
  // case where that labelling swaps. A swapped label puts the reconstructed point a WHOLE grip
  // width from the truth, in the wrong direction, and nothing downstream can tell that from
  // the bar moving.
  //
  // The bar does not travel a grip width between two frames, so of the two candidate midpoints
  // only one can continue the trace. Picking the nearer one fixes a swapped label and cannot
  // hurt when the label was right, because the correct midpoint is then the near one by a whole
  // span. This is the same reasoning the tracker already uses to prefer a detection near the
  // hands over a better-lit one across the room.
  //
  // Measured on the 2026-09-23 set 3 take (533): the trace's across-axis positions are bimodal,
  // two clouds about 40cm apart where half this athlete's grip is 33.5cm, and 224 of 593 points
  // were built by this branch. Across-axis travel came out at 169cm on a bench press whose bar
  // drifts sideways by a couple.
  if (prevPoint) {
    const near = Math.hypot(
      lone.x + sign * lastHalfSpan.x - prevPoint.x,
      lone.y + sign * lastHalfSpan.y - prevPoint.y,
    );
    const far = Math.hypot(
      lone.x - sign * lastHalfSpan.x - prevPoint.x,
      lone.y - sign * lastHalfSpan.y - prevPoint.y,
    );
    if (far < near) {
      sign = -sign;
      flipped = true;
    }
  }
  return {
    point: {
      x: lone.x + sign * lastHalfSpan.x,
      y: lone.y + sign * lastHalfSpan.y,
      // Inferred rather than measured, so it does not get to claim the confidence of a frame
      // where both sides were actually seen.
      confidence: lone.confidence * SINGLE_SIDE_CONFIDENCE_DISCOUNT,
    },
    halfSpan: lastHalfSpan,
    sideFlipped: flipped,
  };
}

const SINGLE_SIDE_CONFIDENCE_DISCOUNT = 0.8;

/** THE BODY AT REST IS A RULER NOBODY WAS READING.
 *
 * On a bench press the athlete's torso is pinned to the bench. Shoulders and hips do not
 * travel for the whole set -- and yet every input the pipeline had on that lift came from the
 * body tracker: the tracked point IS the wrist midpoint, scale is shoulder breadth, the object
 * detector's search region is aimed by the wrists, and overwatch judges the object with grip
 * width. So the body tracker was being asked for the one thing it is worst at (a fast-moving
 * point, on the least reliable joints in the frame -- 52% average wrist confidence on the
 * 2026-09-23 take) while the one thing it is genuinely excellent at went unused.
 *
 * It is excellent at being a FIXED REFERENCE. If the torso did not move, then a frame where
 * the torso anchor HAS moved is a frame where the whole pose read jumped -- and the wrists on
 * that frame jumped with it. That is a rejection test the wrists cannot influence, which is
 * what the camera architecture requires of a check and what the object tracker on this lift
 * could not provide, being downstream of those same wrists.
 *
 * Measured against a running MEDIAN rather than the previous frame: a jump must not become the
 * reference that makes the next jump look stationary, which is how a run of bad frames teaches
 * a stability check to accept them. Same reasoning as the arbiter's own span history.
 *
 * WHICH LIFTS THIS APPLIES TO IS MEASURED, NOT DECLARED.
 *
 * The first cut gated on posture -- lying, seated, supported -- which was too narrow by a mile.
 * A standing overhead press holds the hips and legs just as still as a bench does; so do curls,
 * lateral raises, shrugs, upright rows, pushdowns and a Pendlay row. Only the arms move. The
 * property that matters is not how the athlete is arranged, it is whether the TORSO TRAVELS,
 * and that splits the library somewhere a posture word cannot reach.
 *
 * So it is measured from the take itself: if the torso anchor barely moved across the set, the
 * body was at rest and its stillness is usable as a reference. If it travelled -- a squat, a
 * deadlift, a clean, a lunge, a jump, a pull-up -- the check switches itself OFF, because there
 * the torso moving IS the lift and rejecting it would reject the movement.
 *
 * Self-configuring beats a list here for the reason CLAUDE.md gives about scans over lists: a
 * list is written from the exercises somebody thought of, and this library has hundreds nobody
 * will revisit. A measurement cannot be wrong about a movement it has never seen.
 *
 * Spread is the MEDIAN ABSOLUTE DEVIATION, not the range. A pose that jumps on a minority of
 * frames is exactly the case this exists to catch, and a range would let those jumps inflate
 * the spread until the take looked like a squat and the check turned itself off precisely when
 * it was needed. The MAD ignores them, being a statement about the typical frame.
 */
export const TORSO_STILL_MAX_SPREAD_GRIPS = 0.25;

/** Enough frames for a median to mean something, and the minimum before this claims a take was
 *  at rest -- a handful of frames all agreeing proves nothing about a set. */
export const TORSO_ANCHOR_HISTORY = 15;

/** How far the anchor may sit from its own running median before the frame is treated as a
 *  jumped pose read. In grip widths, never pixels or frame fractions: grip width is measured
 *  every frame, needs no calibration, and scales with camera distance and zoom exactly as the
 *  scene does, so one number is correct at every framing. The same rule every arbiter threshold
 *  follows, for the same reason -- every earlier attempt used a frame fraction and needed
 *  per-setup tuning it never got. */
export const TORSO_ANCHOR_MAX_DRIFT_GRIPS = 0.35;

/** Shoulders, plus hips when they are visible. Two segments rather than one because a single
 *  shoulder pair rotates slightly as the athlete sets up and drives -- and on a standing press
 *  the shoulders genuinely DO travel a little at lockout, while the hips do not. Averaging the
 *  four points keeps the anchor on the part of the body that is actually still, without needing
 *  to know which lift this is. */
export function torsoAnchorFrom(
  leftShoulder: { x: number; y: number } | null,
  rightShoulder: { x: number; y: number } | null,
  leftHip: { x: number; y: number } | null,
  rightHip: { x: number; y: number } | null,
): { x: number; y: number } | null {
  const points = [leftShoulder, rightShoulder, leftHip, rightHip].filter(
    (p): p is { x: number; y: number } => p != null,
  );
  if (points.length < 2) return null;
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}

/** True when this frame's anchor sits where the torso has been sitting. Measured against a
 *  running MEDIAN, never the previous frame: a jump must not become the reference that makes
 *  the next jump look stationary, which is how a run of bad frames teaches a stability check to
 *  accept them. */
export function torsoAnchorIsStable(
  anchor: { x: number; y: number },
  history: { x: number; y: number }[],
  gripWidthUnits: number | null,
): boolean {
  if (history.length === 0) return true;
  // Nothing to measure the drift against. Passing is the right answer -- a frame overwatch
  // cannot judge PASSES, and the absence of a grip read is not evidence the body moved.
  if (!gripWidthUnits || !(gripWidthUnits > 0)) return true;
  const mid = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const refX = mid(history.map((h) => h.x));
  const refY = mid(history.map((h) => h.y));
  return (
    Math.hypot(anchor.x - refX, anchor.y - refY) <= gripWidthUnits * TORSO_ANCHOR_MAX_DRIFT_GRIPS
  );
}

/** The measured spread, in grip widths, alongside the verdict. TORSO_STILL_MAX_SPREAD_GRIPS is
 *  an admitted guess like every threshold in this pipeline, and a guard whose measurement is
 *  never recorded is one nobody can revise -- so the number that decided travels with the
 *  decision, for a bench and a squat alike. */
export function torsoRestSpreadGrips(
  anchors: { x: number; y: number }[],
  gripWidthUnits: number | null,
): number | null {
  if (anchors.length < TORSO_ANCHOR_HISTORY) return null;
  if (!gripWidthUnits || !(gripWidthUnits > 0)) return null;
  const mid = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const refX = mid(anchors.map((a) => a.x));
  const refY = mid(anchors.map((a) => a.y));
  return mid(anchors.map((a) => Math.hypot(a.x - refX, a.y - refY))) / gripWidthUnits;
}

/** The longest run of consecutive jumped torso reads that is still a jumped landmark rather than
 *  a body that moved. "A jumped landmark lasts a frame or two" (below); five frames is a sixth of
 *  a second at the 30Hz analysis rate. Round thirty-two, 2026-12-01: bench set 2 lost 89 frames
 *  in runs up to 1.6s long to this guard, whole presses among them. */
export const TORSO_JUMP_MAX_RUN_FRAMES = 5;

/** The frame times to drop: jumped reads in runs no longer than `maxRun`. A longer run is kept,
 *  because a glitch does not last half a second. */
export function torsoJumpTimesToDrop(
  frames: { t: number; jumped: boolean }[],
  maxRun: number,
): Set<number> {
  const drop = new Set<number>();
  let run: number[] = [];
  const close = () => {
    if (run.length > 0 && run.length <= maxRun) for (const t of run) drop.add(t);
    run = [];
  };
  for (const f of frames) {
    if (f.jumped) run.push(f.t);
    else close();
  }
  close();
  return drop;
}

/** A SUSTAINED excursion is a lift, not a glitch. The MAD above is a statement about the
 *  typical frame, and on 2026-09-28 it was fooled by a back squat: the athlete stands for most
 *  of the take (walk-out, the pause between reps, the re-rack), so the typical frame IS
 *  standing and the spread read 0.093 grips. The check then threw out 94 frames as "jumped
 *  pose" -- the bottom of every rep, exactly the frames a squat is about. A jumped landmark
 *  lasts a frame or two; a torso that stays half a grip width away for half a second has
 *  travelled there. Counted in consecutive anchors, in grip widths. */
export const TORSO_EXCURSION_GRIPS = 0.5;
export const TORSO_EXCURSION_MIN_FRAMES = 15;

/** The longest run of consecutive anchors more than TORSO_EXCURSION_GRIPS from the take's
 *  median position. Recorded with the verdict so the two thresholds can be revised from takes. */
export function torsoLongestExcursionFrames(
  anchors: { x: number; y: number }[],
  gripWidthUnits: number | null,
): number | null {
  if (anchors.length === 0) return null;
  if (!gripWidthUnits || !(gripWidthUnits > 0)) return null;
  const mid = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const refX = mid(anchors.map((a) => a.x));
  const refY = mid(anchors.map((a) => a.y));
  let longest = 0;
  let run = 0;
  for (const a of anchors) {
    if (Math.hypot(a.x - refX, a.y - refY) > gripWidthUnits * TORSO_EXCURSION_GRIPS) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  return longest;
}

/** Movement types whose torso travels BY DEFINITION. The measurement below is the real rule
 *  (a library of hundreds of exercises cannot be listed); this is the belt to its braces, for
 *  the movements where a wrong "still" verdict deletes the lift. Matches the movementType
 *  taxonomy in shared/schema.ts (case-insensitive, substring). */
export const TORSO_TRAVELS_MOVEMENT_TYPES = ["squat", "hinge", "lunge", "olympic", "jump", "carry"];

export function torsoWasAtRest(
  anchors: { x: number; y: number }[],
  gripWidthUnits: number | null,
  movementType?: string | null,
): boolean {
  if (anchors.length < TORSO_ANCHOR_HISTORY) return false;
  if (!gripWidthUnits || !(gripWidthUnits > 0)) return false;
  const type = (movementType ?? "").toLowerCase();
  if (TORSO_TRAVELS_MOVEMENT_TYPES.some((t) => type.includes(t))) return false;
  const excursion = torsoLongestExcursionFrames(anchors, gripWidthUnits);
  if (excursion != null && excursion >= TORSO_EXCURSION_MIN_FRAMES) return false;
  const mid = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const refX = mid(anchors.map((a) => a.x));
  const refY = mid(anchors.map((a) => a.y));
  const deviations = anchors.map((a) => Math.hypot(a.x - refX, a.y - refY));
  return mid(deviations) <= gripWidthUnits * TORSO_STILL_MAX_SPREAD_GRIPS;
}

/** The half-span to carry a lone hand back by: the component-wise MEDIAN of what has been
 *  measured this set, not the most recent measurement.
 *
 *  A grip is fixed for the length of a set, so every honest measurement of it should agree.
 *  What varies is how much of it the camera can see: the span foreshortens as the athlete
 *  rotates and as the bar tilts, and it collapses entirely on a frame where the two "hands"
 *  are really one hand found twice. The most recent measurement can be any of those. The
 *  median is the one that has to be a real reading, because half the set disagrees with it in
 *  each direction.
 *
 *  Component-wise rather than by magnitude on purpose -- the carry needs a VECTOR, and the
 *  median x and the median y each answer the question their own axis asks. */
export function medianHalfSpan(
  history: { x: number; y: number }[],
): { x: number; y: number } | null {
  if (history.length === 0) return null;
  const mid = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  return { x: mid(history.map((h) => h.x)), y: mid(history.map((h) => h.y)) };
}

/** A both-hands measurement this many frames old or newer still describes the bar as it is
 *  NOW: a bar does not change its tilt in a tenth of a second. Older than this, the set's
 *  median is the safer carry. */
export const RECENT_HALF_SPAN_FRAMES = 12;
/** Fewer recent measurements than this and a single jumped frame could be the "recent" span;
 *  three is the smallest count with a median. */
export const MIN_RECENT_HALF_SPANS = 3;

/** THE HALF-SPAN TO CARRY BY: RECENT WHEN THE BAR WAS JUST SEEN WHOLE, THE SET'S MEDIAN OTHERWISE.
 *
 *  medianHalfSpan (above) is the set's median and it is the right carry for a hand that has been
 *  alone for a while: the last measurement before a long gap can be anything. But the common
 *  case on the 09-29 benches was a hand blinking out for a few frames mid-rep (92 carried
 *  frames in 914, in short runs), and there the set's median is the WRONG vector whenever the
 *  bar's tilt right now differs from its typical tilt -- set 3 was tilted 26 degrees toward one
 *  arm, so half a grip's along-axis component is 17cm true, and a carry by a median that
 *  disagrees with the current tilt steps the trace by the difference at every transition, in
 *  and out. Those steps are velocity, as far as the segmenter can tell.
 *
 *  So: when at least MIN_RECENT_HALF_SPANS measurements fall within RECENT_HALF_SPAN_FRAMES of
 *  this frame, their median is the carry (recent, and still a median so one jumped frame cannot
 *  be it); otherwise the set's. Continuity across the transition is what this buys, and the
 *  set-median rule's own reason (a stale last reading) is untouched, because "recent" here is
 *  a tenth of a second. Recorded per point as source `l`/`f` either way. */
export function carryHalfSpan(
  history: { x: number; y: number; frame: number }[],
  frame: number,
): { x: number; y: number } | null {
  const recent = history.filter((h) => frame - h.frame <= RECENT_HALF_SPAN_FRAMES && h.frame <= frame);
  if (recent.length >= MIN_RECENT_HALF_SPANS) return medianHalfSpan(recent);
  return medianHalfSpan(history);
}

export function movementAxisFromGrip(
  pairs: { left: { x: number; y: number }; right: { x: number; y: number } }[],
): { x: number; y: number } | null {
  const angles: number[] = [];
  let widest = 0;
  for (const { left, right } of pairs) {
    widest = Math.max(widest, Math.hypot(right.x - left.x, right.y - left.y));
  }
  if (!(widest > 0)) return null;
  for (const { left, right } of pairs) {
    const dx = right.x - left.x;
    const dy = right.y - left.y;
    // A collapsed pair is two detections of the same hand, or one hand and a piece of the rack.
    // Its angle is noise, and including it would drag the median toward nothing in particular.
    if (Math.hypot(dx, dy) < widest * MIN_GRIP_SEPARATION_FRACTION) continue;
    // Folded onto a half turn: a bar read left-to-right and the same bar read right-to-left
    // describe the same line, and averaging them raw would cancel to zero.
    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle += Math.PI;
    angles.push(angle);
  }
  if (angles.length < MIN_GRIP_PAIRS_FOR_AXIS) return null;
  angles.sort((a, b) => a - b);
  const barAngle = angles[Math.floor(angles.length / 2)];

  // Perpendicular to the bar, pointed so that its y component is positive -- the same polarity
  // pinning dominantAxisFrame applies, so y keeps its meaning downstream: the trace is y-DOWN,
  // a larger y is LOWER (see worldVerticalSign), and the concentric of every lift but a
  // vertical pull makes it decrease.
  let ax = -Math.sin(barAngle);
  let ay = Math.cos(barAngle);
  if (ay < 0) {
    ax = -ax;
    ay = -ay;
  }
  return { x: ax, y: ay };
}

/** THE BAR TRAVELS ALONG GRAVITY. THE GRIP LINE'S PERPENDICULAR NEVER WAS THE TRAVEL DIRECTION.
 *
 *  movementAxisFromGrip assumes a level bar: perpendicular to the line between the wrists is
 *  "up". Under perspective that assumption fails on every take that is not square-on. Set 9
 *  beside OVR (build 575, 2026-09-30, four frames of the clip in hand): the phone upright, the
 *  bar going straight up and down in the image, and the wrist-to-wrist line tilted 28 degrees
 *  because the near plate sits lower and larger in frame than the far one. The grip axis
 *  rotated the trace 28 degrees off the lift and the set came back 7 reps at 1.04 m/s against
 *  the sensor's 10 at 0.80; along the image vertical the same trace gives 10. Set 8 (build 574)
 *  was the same failure at 78 degrees. On the eight sensor-paired benches the grip axis sat 8 to
 *  78 degrees from vertical while CoreMotion put the phone's roll under 5 degrees on every one.
 *
 *  So the axis is GRAVITY, and the phone measures gravity (CMMotionManager, recorded per take as
 *  cameraRollDeg / cameraPitchDeg). That is a sensor the pose tracker has no hand in, which is
 *  what makes it a witness rather than a leader under Rule #3: the grip's own axis is still
 *  measured and recorded beside it (gripAxisFromVerticalDeg) so the two can be held against each
 *  other on the report, and the grip governs only where gravity cannot be read.
 *
 *  Roll under MAX_ROLL_FOR_IMAGE_VERTICAL_DEG: the image vertical IS gravity to within the
 *  cosine of the roll (under 1% of range of motion at 8 degrees), so it is used as-is and the
 *  sign convention of CoreMotion's roll in the image frame never has to be trusted. Roll beyond
 *  that, or no roll at all (an older export, the web path): the grip witness stands, checked
 *  against the vertical as before (MAX_GRIP_AXIS_FROM_VERTICAL_DEG). No grip either: the
 *  trace's own covariance, through dominantAxisFrame, as it always was.
 *
 *  Every outcome is recorded (`axisSource`, `gripAxisFromVerticalDeg`), so the next sensor-paired
 *  set can say whether either limit is the right line. */
export const MAX_GRIP_AXIS_FROM_VERTICAL_DEG = 45;
export const MAX_ROLL_FOR_IMAGE_VERTICAL_DEG = 15;
export const IMAGE_VERTICAL_AXIS = { x: 0, y: 1 } as const;

export type MovementAxisSource = "gravity" | "grip" | "trace_covariance" | "vertical_over_grip";

export function reconcileMovementAxis(
  gripAxis: { x: number; y: number } | null,
  cameraRollDeg: number | null | undefined = null,
): {
  axis: { x: number; y: number } | null;
  source: MovementAxisSource;
  gripAxisFromVerticalDeg: number | null;
} {
  let gripDeg: number | null = null;
  if (gripAxis) {
    const norm = Math.hypot(gripAxis.x, gripAxis.y);
    if (norm > 0) {
      // The angle between two LINES, so 0..90: an axis pointing down is the same line as one
      // pointing up.
      const deg = (Math.acos(Math.min(1, Math.abs(gripAxis.y) / norm)) * 180) / Math.PI;
      gripDeg = Math.round(deg * 10) / 10;
    }
  }
  if (cameraRollDeg != null && Number.isFinite(cameraRollDeg) && Math.abs(cameraRollDeg) <= MAX_ROLL_FOR_IMAGE_VERTICAL_DEG) {
    return { axis: { ...IMAGE_VERTICAL_AXIS }, source: "gravity", gripAxisFromVerticalDeg: gripDeg };
  }
  if (gripDeg == null || !gripAxis) return { axis: null, source: "trace_covariance", gripAxisFromVerticalDeg: null };
  if (gripDeg > MAX_GRIP_AXIS_FROM_VERTICAL_DEG) {
    return { axis: { ...IMAGE_VERTICAL_AXIS }, source: "vertical_over_grip", gripAxisFromVerticalDeg: gripDeg };
  }
  return { axis: gripAxis, source: "grip", gripAxisFromVerticalDeg: gripDeg };
}

/** The trace re-expressed in the movement's own frame: `along` the axis it travelled, `across`
 *  the perpendicular to it.
 *
 *  `across` matters as much as `along`. Bar-path deviation is drift away from the intended line,
 *  and on a tilted trace the raw image-x carries most of the LIFT, not the drift -- reading
 *  deviation off it would report a perfectly straight press filmed at an angle as wandering tens
 *  of centimetres. Measured perpendicular to the movement axis it stays what it claims to be. */
export function dominantAxisFrame(
  points: { x: number; y: number }[],
  // When the bar's own geometry has already stated the direction, use it and skip the
  // covariance entirely -- see movementAxisFromGrip.
  axisHint?: { x: number; y: number } | null,
): {
  along: number[];
  across: number[];
} {
  const ys = points.map((p) => p.y);
  const xs = points.map((p) => p.x);
  if (points.length < 3) return { along: ys, across: xs };

  const meanX = points.reduce((a, p) => a + p.x, 0) / points.length;
  const meanY = points.reduce((a, p) => a + p.y, 0) / points.length;

  // The bar said which way the lift goes, so nothing below has to guess it from the trace.
  if (axisHint) {
    const norm = Math.hypot(axisHint.x, axisHint.y);
    if (norm > 0) {
      const hx = axisHint.x / norm;
      const hy = axisHint.y / norm;
      return {
        along: points.map((p) => (p.x - meanX) * hx + (p.y - meanY) * hy + meanY),
        across: points.map((p) => -(p.x - meanX) * hy + (p.y - meanY) * hx + meanX),
      };
    }
  }

  // THE AXIS COMES FROM THE REPS, NOT FROM THE WHOLE TRACE.
  //
  // Taking the principal component of the raw trace asks "which way did this trace spread the
  // most", and over half a minute the answer can easily be a slow drift -- the athlete settling
  // on the bench, the tracker easing off the bar and back on -- rather than the reps. Where the
  // reps are small in frame and the drift is not, the axis then locks onto the drift, and
  // projecting onto it does the opposite of what it is for: it amplifies the wander and flattens
  // the very reversals segmentation needs. That is a way to find FEWER reps than plain image-y,
  // which is worse than not trying.
  //
  // Detrending first removes it, by subtracting the straight line each axis is drifting along
  // rather than a moving average. The first attempt at this used a centred moving average, and
  // the window is the whole difficulty with that: any window comparable to a rep subtracts the
  // REP, not the drift. It shipped at about two seconds against three-second bench reps, so it
  // removed most of the signal it was supposed to preserve and left the axis to be chosen from
  // what remained, which was noise -- a set that should have found ten reps still found two.
  //
  // A least-squares line has no window to get wrong. Drift over a set is close to linear, a rep
  // is an oscillation about it that sums to nearly nothing over the take, so the fit follows the
  // drift and leaves the reps in the residual whatever tempo they are lifted at. The projection
  // is still applied to the ORIGINAL points; this copy only picks a direction.
  const n = points.length;
  const meanI = (n - 1) / 2;
  let sii = 0;
  let six = 0;
  let siy = 0;
  for (let i = 0; i < n; i++) {
    const di = i - meanI;
    sii += di * di;
    six += di * (points[i].x - meanX);
    siy += di * (points[i].y - meanY);
  }
  const slopeX = sii > 0 ? six / sii : 0;
  const slopeY = sii > 0 ? siy / sii : 0;
  const detrended = points.map((p, i) => ({
    x: p.x - meanX - slopeX * (i - meanI),
    y: p.y - meanY - slopeY * (i - meanI),
  }));

  // Covariance of the detrended trace. Symmetric, so three numbers describe it.
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of detrended) {
    const dx = p.x;
    const dy = p.y;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= points.length;
  syy /= points.length;
  sxy /= points.length;

  // Eigenvalues of a 2x2 symmetric matrix, closed form -- no iteration, no library.
  const trace = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det));
  const major = trace / 2 + disc;
  const minor = trace / 2 - disc;
  if (!(major > 0)) return { along: ys, across: xs };

  // A trace with no clearly dominant direction has no movement axis to find -- an athlete
  // shifting under the bar between reps, or a take where tracking never locked, scatters roughly
  // evenly and its "principal axis" is whichever way the noise happened to fall. Falling back to
  // y there keeps a bad take behaving exactly as it does today instead of segmenting along a
  // direction chosen by noise.
  if (!(major > minor * AXIS_DOMINANCE_RATIO)) return { along: ys, across: xs };

  // Eigenvector for the major eigenvalue.
  let ax: number;
  let ay: number;
  if (Math.abs(sxy) > 1e-12) {
    ax = major - syy;
    ay = sxy;
  } else {
    // Already axis-aligned: the dominant direction is whichever of x/y carries more variance.
    ax = sxx >= syy ? 1 : 0;
    ay = sxx >= syy ? 0 : 1;
  }
  const norm = Math.hypot(ax, ay);
  if (!(norm > 0)) return { along: ys, across: xs };
  ax /= norm;
  ay /= norm;

  // Pin the sign to y so the projection keeps y's polarity and every downstream comparison of
  // "higher" against "lower" means what it meant before. An axis that came out pointing down is
  // the same line; only its label is backwards.
  if (ay < 0) {
    ax = -ax;
    ay = -ay;
  }

  // Offsets added back so both series stay in the same units and rough range as the x/y they
  // replace: everything downstream reads differences, but a metric that accidentally became a
  // distance-from-origin would change meaning silently.
  return {
    along: points.map((p) => (p.x - meanX) * ax + (p.y - meanY) * ay + meanY),
    across: points.map((p) => -(p.x - meanX) * ay + (p.y - meanY) * ax + meanX),
  };
}
