// Type-only -- see bar-tracking.ts's own comment on why this import is safe (erased at
import { turningPointT as turningPointTimes } from "./turning-point";
// compile time, no runtime Capacitor dependency pulled into this pure module).
import { gravityReadingFromJump, gravityVerdictForSet } from "./gravity-ruler";
import type { CaptureDeviceInfo } from "./native-av-preview";
import type { TrackingDiagnostics } from "./tracking-diagnostics";

// Jump-flight analysis for the camera tracker's "jump" mode, applied to
// ankle-midpoint vertical position instead of wrist/bar position. This uses
// its own takeoff/landing state machine rather than bar-tracking.ts's zigzag
// phase segmenter: the segmenter closes a phase only when position retraces
// from its running extreme, which works for a lift bar that's always
// oscillating but breaks for a jump's flat "standing still" period after
// landing (nothing retraces during it, so the phase boundary drifts forward
// through the whole stand and corrupts both flight time and the next rep's
// ground-contact time). A level-crossing state machine fires exactly once at
// the true landing moment regardless of how long the athlete stands still
// afterward.
import {
  kalmanSmooth,
  buildPathTrace,
  heightScaledAmplitudeCm,
  framesForDuration,
  MIN_TRACKING_CONFIDENCE,
  type TrackedPoint,
  type PathTracePoint,
} from "./bar-tracking";
import type { FormFault, LandingAsymmetryEntry } from "./pose-tracking";
import { jumpTrustScores, type JumpRepTrustInput } from "./capture-trust";
import type { RepTrustScore } from "./bar-tracking";

const GRAVITY_MPS2 = 9.81;
// How many consecutive near-still SAMPLES count as "landed" -- see its own comment further
// down where it's turned into an actual frame count via framesForDuration. (The primary
// position smoothing pass below is kalmanSmooth, not a frame-count window, so it needs no
// equivalent constant here -- see that call's own comment.)
const TARGET_SETTLE_MS = 100;

// No standing vertical jump, broad jump, or box jump for any real athlete
// has flight time anywhere near this, even at an elite level (well under a
// second for all three) -- this is purely a sanity ceiling against the
// state machine mistaking a tracking dropout for a very long "flight."
// A broad jump in particular can send the ankle point out of a tightly
// framed shot for a moment; if pose tracking loses (and later reacquires)
// the athlete mid-air, nothing in the trace between those two points flags
// the gap, so the state machine's next "settled" frame gets read as a
// real landing arbitrarily far downstream in time. Since jumpHeightCm
// grows with the SQUARE of flightSeconds, that turns a several-second
// tracking gap into a physically impossible triple-digit "jump height"
// instead of a merely-wrong one -- worth rejecting outright rather than
// reporting.
const MAX_FLIGHT_SECONDS = 1.2;

// THE STANDING BASELINE FOLLOWS DRIFT AT ONE RATE, WHATEVER THE SAMPLE RATE (2026-11-30).
// While grounded the baseline follows any sample within the takeoff trigger of it. That is a
// per-SAMPLE allowance, so it was a rate: about 1.4 m/s at the 30Hz the phone delivers, twice
// that at 60Hz, where a real takeoff rises under one trigger per sample and the baseline simply
// followed it into the air (no takeoff, the whole set one best-effort rep). The allowance is
// scaled by the take's own sample interval against this reference. At 30Hz or slower the scale
// is 1 and nothing changes.
const BASELINE_FOLLOW_REFERENCE_MS = 30;

export type JumpRep = {
  repNumber: number;
  flightSeconds: number;
  /** Net rise from takeoff to landing, centimetres. Zero on a flat jump, the box height on a
   *  box jump. Kept because it is what decides whether this rep can serve as a gravity ruler --
   *  see gravity-ruler.ts. */
  netRiseCm: number;
  // Two independent estimates of the same thing, kept separate rather than
  // averaged: flight-time-derived height is the standard video-based jump
  // testing method (what apps like My Jump validate against force plates),
  // while peak displacement is a simpler cross-check straight off the
  // world-space ankle trace.
  jumpHeightCm: number;
  peakHeightCm: number;
  /** THE NUMBER THE ATHLETE ASKED FOR. Scott, 2026-09-28: "I'm looking for velocity and velocity
   *  stops when I land." Vertical velocity at takeoff, from flight time and the net rise onto
   *  whatever was landed on -- the quantity jumpHeightCm is derived from, reported in its own
   *  right. Re-derived whenever a scale correction moves the net rise. */
  takeoffVelocityMps?: number;
  // Null when the camera axis shows negligible horizontal travel (a
  // vertical-only jump) -- not every jump is a broad jump.
  horizontalDistanceCm: number | null;
  // Time on the ground before this jump's takeoff, from the previous jump's
  // landing -- null for the first jump (nothing to measure from).
  groundContactSeconds: number | null;
  // True when this rep's jumpHeightCm is a statistical outlier against the
  // rest of the set (see the outlier pass in summarizeJumpSet below) --
  // e.g. "24, 24, 6, 24" is a tracking glitch on rep 3, not a real jump a
  // third the height of the others. Never adjusts or drops the number
  // itself, only flags it -- same principle as video-retention's eviction
  // logic: a number this module can't verify against ground truth doesn't
  // get silently "corrected," it gets surfaced so a human can look at it.
  likelyTrackingGlitch: boolean;
  // Same clock as TrackedPoint.t (ms since tracking started) -- lift mode's
  // RepBreakdown has always carried startT/endT for exactly this reason
  // (video-overlay.ts locating which rep a given video timestamp falls
  // in); this is the jump-mode equivalent so that code doesn't need two
  // different lookup strategies per mode.
  takeoffT: number;
  landingT: number;
  // How far this rep's peak ankle position rose above (positive) or fell short of (negative)
  // the box's own detected top surface -- see summarizeJumpSet's boxTopWorldY parameter. Null
  // whenever no box was detected for this clip (not a box-jump exercise, or Vision genuinely
  // couldn't find one), same "unknown stays null, never a fabricated number" convention as
  // horizontalDistanceCm above. Distinct from peakHeightCm: that's ankle rise off the ATHLETE's
  // own pre-jump baseline (an imperfect proxy on a box jump specifically, since a bent-knee
  // takeoff tucks the ankle up without the athlete rising that far in real terms), this is a
  // direct comparison against the real, camera-detected box height -- the actual question a
  // box jump is asking ("did they clear it"), not the one a vertical jump asks.
  boxClearanceCm: number | null;
  /** The height before the gravity ruler corrected the take's scale -- see applyGravityCorrection.
   *  Present only when a correction was applied. */
  uncorrectedJumpHeightCm?: number;
  /** RULE #1: this rep was not a clean takeoff-and-landing the state machine could vouch for. It
   *  is the best read the trace supports -- the highest the ankle rose above standing -- and it
   *  is reported rather than withheld, with this flag so a reader knows what it is. */
  bestEffort?: boolean;
  /** The gate that declined this candidate before the gates stood down and let it back in. */
  admittedDespite?: JumpGateDeclined;
  /** The loading dip and the drive, read off the HIP (see measureCountermovement). Absent when
   *  no hip trace was supplied or the hip never dipped before this takeoff. */
  countermovement?: JumpCountermovement;
};

/** What a linear transducer at the hip reads on a jump, from the camera's hip trace. Scott,
 *  2026-10-01: "Will the camera differentiate between the loading drop portion, and the rise
 *  concentric, back to the landing eccentric?" It did not: the ankle trace gives takeoff and
 *  landing, and the dip happens at the hip. The sensor's range of motion on a jump is the
 *  tether's travel from the bottom of the dip to the apex, and its mean velocity spans the
 *  drive, so these are the numbers that make a hip-mounted sensor comparable. Every centimetre
 *  here is scaled and is divided by the same ratio the corrections apply to the heights. */
export type JumpCountermovement = {
  /** When the hip began to drop (standing), hit bottom, and left the floor, ms on the trace clock. */
  standingT: number;
  bottomT: number;
  /** Hip drop from standing to the bottom of the dip, cm. */
  dipDepthCm: number;
  /** Standing to bottom. */
  eccentricSeconds: number;
  /** Hip drop over the eccentric, m/s (positive). */
  eccentricMeanVelocityMps: number;
  /** Bottom to the ankle's takeoff instant. */
  concentricSeconds: number;
  /** Hip rise from the bottom to takeoff, cm. With jumpHeightCm this is the tether's travel. */
  concentricRiseCm: number;
  concentricMeanVelocityMps: number;
  /** The hip's fastest rise inside the concentric, m/s, from the smoothed hip trace. */
  concentricPeakVelocityMps: number;
  /** The same peak off the unsmoothed hip trace. Diagnostic; nothing reads it. */
  concentricPeakVelocityRawMps?: number;
  /** THE HIP SAMPLES THE PEAK WAS READ FROM (round forty-two, 2026-12-17): the bottom to one
   *  sample past takeoff, time in ms from the bottom and height in mm above it, raw and smoothed.
   *  The 12-17 box jumps read their peak 13% over the OVR's with the rise 4% over, and the stored
   *  hip record is too sparse (50-67ms) to tell whether a slope fitted over several samples would
   *  read it right. Diagnostic; nothing reads it. */
  driveSamples?: { t: number; mm: number; smm: number }[];
  /** THE HIP'S VELOCITIES BEFORE THE BOX-RISE CORRECTION DIVIDED THEM (2026-10-29). On a box set
   *  every scaled number is divided by the box ruler's ratio (1.20 and 1.22 on the two 2026-10-29
   *  sets), heights and velocities alike. Against the OVR on the hip that day the CORRECTED
   *  concentric peak read -15% and -29% and the corrected mean -4% and -13%; the UNCORRECTED peak
   *  read +2% and -13%, the uncorrected mean +15% and +7%. Two takes, two different answers to
   *  which number the sensor's matches, so nothing is fitted and both are written down: the next
   *  box jump beside the sensor reads these two fields and decides. Set only when a correction
   *  ran; absent means the numbers above are uncorrected already. */
  uncorrectedConcentricMeanVelocityMps?: number;
  uncorrectedConcentricPeakVelocityMps?: number;
  /** THE SENSOR'S WINDOW ON A JUMP: from the bottom of the dip to the hip's APEX, through the
   *  takeoff and the flight, where the hip's velocity returns to zero. Read off the hip trace of
   *  the 2026-11-05 box jump set 2 beside the OVR, rep by rep: the hip rose 79.8 / 81.4 / 80.1 /
   *  81.0 / 81.9cm from the dip bottom to its highest point over 0.55 / 0.45 / 0.46 / 0.49 /
   *  0.50s, against the sensor's 0.50 / 0.49 / 0.48 / 0.48 / 0.50s -- inside one hip sample on
   *  every rep -- where the drive to takeoff is 0.20-0.28s. The sensor's "mean velocity" on a
   *  jump is this rise over this time; concentricMeanVelocityMps (bottom to takeoff) is a
   *  different quantity and read +24% and +28% against it on two sets for that reason alone.
   *  Absent when the hip trace ends before the apex (the recording stopped in flight). */
  apexT?: number;
  riseToApexCm?: number;
  riseToApexSeconds?: number;
  riseToApexMeanVelocityMps?: number;
  /** The rise to the apex before applyBoxRiseCorrection divided its flight share by the box
   *  ratio (the drive share is kept at the floor's scale). Absent when no correction ran. */
  uncorrectedRiseToApexCm?: number;
};

/** The apex is looked for this long after takeoff at most: a jump's flight to its apex is under
 *  half a second, and a hip that is still "rising" past this is the tracker, not the athlete. */
export const APEX_MAX_SECONDS_AFTER_TAKEOFF = 1.0;
/** Samples in a row the hip must sit under its best before that best is called the apex. */
export const APEX_DESCENT_SAMPLES = 2;

/** How much the hip has to move before a direction change counts, so a jittering standing hip
 *  does not read as a dip. 1cm on a scaled trace. */
export const COUNTERMOVEMENT_HYSTERESIS_M = 0.01;
/** A dip starts no earlier than this before takeoff; a longer window is the previous landing's
 *  absorption or a walk-up, not this rep's load. */
export const COUNTERMOVEMENT_MAX_SECONDS = 2.5;

/** Reads the loading dip and the drive off a smoothed hip trace for one takeoff. y is down, so
 *  the dip is y INCREASING. Walks back from takeoff while the hip was lower earlier (the drive),
 *  then while it was higher earlier (the eccentric), each with 1cm of hysteresis; the window is
 *  bounded by windowStartT (the previous landing) and COUNTERMOVEMENT_MAX_SECONDS. Null when
 *  there is no dip of at least the hysteresis before takeoff. Never changes the rep. */
/** Kept as a jump-shaped wrapper; the rule lives in turning-point.ts. */
export function turningPointT(points: TrackedPoint[], ys: number[], idx: number): number {
  return turningPointTimes(points.map((p) => p.t), ys, idx);
}

export function measureCountermovement(
  hipPoints: TrackedPoint[],
  hipYSmoothed: number[],
  windowStartT: number | null,
  takeoffT: number,
): JumpCountermovement | null {
  if (hipPoints.length < 4 || hipYSmoothed.length !== hipPoints.length) return null;
  let takeoffIdx = -1;
  for (let i = 0; i < hipPoints.length; i++) if (hipPoints[i].t <= takeoffT) takeoffIdx = i;
  if (takeoffIdx < 2) return null;
  const earliestT = Math.max(windowStartT ?? -Infinity, takeoffT - COUNTERMOVEMENT_MAX_SECONDS * 1000);
  const h = COUNTERMOVEMENT_HYSTERESIS_M;

  // The drive: back from takeoff while the hip was lower (greater y) earlier. The bottom is the
  // greatest y seen; stop once the hip has been more than the hysteresis above it.
  let bottomIdx = takeoffIdx;
  for (let i = takeoffIdx - 1; i >= 0 && hipPoints[i].t >= earliestT; i--) {
    if (hipYSmoothed[i] > hipYSmoothed[bottomIdx]) bottomIdx = i;
    else if (hipYSmoothed[bottomIdx] - hipYSmoothed[i] > h) break;
  }
  if (bottomIdx === takeoffIdx) return null;

  // The eccentric: back from the bottom while the hip was higher (lesser y) earlier. Standing is
  // the least y seen; stop once the hip has been more than the hysteresis below it.
  let standingIdx = bottomIdx;
  for (let i = bottomIdx - 1; i >= 0 && hipPoints[i].t >= earliestT; i--) {
    if (hipYSmoothed[i] < hipYSmoothed[standingIdx]) standingIdx = i;
    else if (hipYSmoothed[i] - hipYSmoothed[standingIdx] > h) break;
  }
  // That found the standing LEVEL; a still hip jitters under the hysteresis for as long as the
  // athlete stands there, which would stretch the eccentric to cover the whole stand. The
  // eccentric starts at the last moment the hip was still within the hysteresis of standing.
  const standingY = hipYSmoothed[standingIdx];
  for (let i = bottomIdx - 1; i > standingIdx; i--) {
    if (hipYSmoothed[i] - standingY <= h) {
      standingIdx = i;
      break;
    }
  }
  const dipDepthM = hipYSmoothed[bottomIdx] - hipYSmoothed[standingIdx];
  if (dipDepthM < h) return null;
  const riseM = hipYSmoothed[bottomIdx] - hipYSmoothed[takeoffIdx];
  const eccentricSeconds = (hipPoints[bottomIdx].t - hipPoints[standingIdx].t) / 1000;
  const concentricSeconds = (hipPoints[takeoffIdx].t - hipPoints[bottomIdx].t) / 1000;
  if (!(eccentricSeconds > 0) || !(concentricSeconds > 0)) return null;

  // The hip's fastest rise in the drive: central difference over at least 33ms, so a 120fps
  // trace is not differenced across one frame of jitter.
  let peak = 0;
  // The same read off the RAW hip trace, recorded beside the smoothed one and read by nothing.
  // The 2026-10-29 box jump beside the OVR: the sensor's hip peak was 2.60-2.75 m/s on five reps
  // and the smoothed read here was 1.60-2.28, 30% low, over a 0.18-0.22s drive sampled 7-9 times
  // at 40Hz. A smoother that lags a 0.2s drive can only read low; whether that is the cause or
  // the hip trace itself is what these two numbers side by side will say on the next take.
  let peakRaw = 0;
  // THE PEAK IS READ THROUGH ONE SAMPLE PAST TAKEOFF (2026-11-16, round eighteen). The hip is
  // fastest at the moment the feet leave, and the difference that ENDS at the takeoff sample is
  // the interval before it, so a takeoff detected one sample early dropped the fastest interval:
  // rep 6 of the 11-16 box set read 2.33 where its own witness trace reads 2.80 one sample later
  // and the OVR read 2.86. Past takeoff the hip only slows, so the extra interval can only add
  // the takeoff speed itself, never a later, faster one.
  const peakEndIdx = Math.min(takeoffIdx + 1, hipPoints.length - 1);
  for (let i = bottomIdx + 1; i <= peakEndIdx; i++) {
    let lo = i - 1;
    while (lo > bottomIdx && hipPoints[i].t - hipPoints[lo].t < 33) lo--;
    const dt = (hipPoints[i].t - hipPoints[lo].t) / 1000;
    if (dt <= 0) continue;
    peak = Math.max(peak, (hipYSmoothed[lo] - hipYSmoothed[i]) / dt);
    peakRaw = Math.max(peakRaw, (hipPoints[lo].y - hipPoints[i].y) / dt);
  }
  // The apex: forward from takeoff while the hip is still rising (y falling), with the same
  // hysteresis, bounded by APEX_MAX_SECONDS_AFTER_TAKEOFF. The hip keeps rising through the
  // flight; the first point from which it has come back down by more than the hysteresis is past
  // the apex. A trace that ends while still rising has no apex and the fields stay absent.
  let apexIdx = takeoffIdx;
  let apexFound = false;
  // THE DESCENT HAS TO LAST (2026-12-14). One sample more than the hysteresis under the best ended
  // the search, so a single misread hip in the flight was taken for the apex: jumps 5 and 6 of
  // the 12-14 box set read their apex 0.06s and 0.25s after takeoff (0.32s and 0.43s rises, means
  // 1.92 and 1.74 against the OVR's 1.43 and 1.45) where the stored hip record goes on rising to
  // an apex 0.17s and 0.08s later. A hip in the air cannot fall and rise again, so the apex is
  // called only when APEX_DESCENT_SAMPLES samples in a row sit under it by more than the hysteresis.
  let descending = 0;
  for (let i = takeoffIdx + 1; i < hipPoints.length && hipPoints[i].t - takeoffT <= APEX_MAX_SECONDS_AFTER_TAKEOFF * 1000; i++) {
    if (hipYSmoothed[i] < hipYSmoothed[apexIdx]) {
      apexIdx = i;
      descending = 0;
    } else if (hipYSmoothed[i] - hipYSmoothed[apexIdx] > h) {
      descending++;
      if (descending >= APEX_DESCENT_SAMPLES) {
        apexFound = true;
        break;
      }
    } else {
      descending = 0;
    }
  }
  const riseToApexM = apexFound ? hipYSmoothed[bottomIdx] - hipYSmoothed[apexIdx] : null;
  // THE TURNING POINTS ARE READ BETWEEN FRAMES (2026-11-23, round twenty-five). The bottom and
  // the apex are each the sample nearest the turn, and the hip was sampled every ~59ms on the
  // 11-23 box jumps, so either end could sit up to half a frame off. Read from samples alone the
  // rise read 6.2% shorter than the OVR's on average over set 2's five jumps; the vertex of the
  // parabola through each turning sample and its two neighbours read -0.8%. Timing only: the
  // distance stays the sampled one.
  const riseToApexSeconds = apexFound
    ? (turningPointT(hipPoints, hipYSmoothed, apexIdx) - turningPointT(hipPoints, hipYSmoothed, bottomIdx)) / 1000
    : null;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    standingT: hipPoints[standingIdx].t,
    bottomT: hipPoints[bottomIdx].t,
    dipDepthCm: r1(dipDepthM * 100),
    eccentricSeconds: r2(eccentricSeconds),
    eccentricMeanVelocityMps: r2(dipDepthM / eccentricSeconds),
    concentricSeconds: r2(concentricSeconds),
    concentricRiseCm: r1(riseM * 100),
    concentricMeanVelocityMps: r2(riseM / concentricSeconds),
    concentricPeakVelocityMps: r2(peak),
    concentricPeakVelocityRawMps: r2(peakRaw),
    driveSamples: hipPoints.slice(bottomIdx, peakEndIdx + 1).map((p, k) => ({
      t: Math.round(p.t - hipPoints[bottomIdx].t),
      mm: Math.round((hipPoints[bottomIdx].y - p.y) * 1000),
      smm: Math.round((hipYSmoothed[bottomIdx] - hipYSmoothed[bottomIdx + k]) * 1000),
    })),
    ...(riseToApexM != null && riseToApexSeconds != null && riseToApexSeconds > 0 && riseToApexM > 0
      ? {
          apexT: hipPoints[apexIdx].t,
          riseToApexCm: r1(riseToApexM * 100),
          riseToApexSeconds: r2(riseToApexSeconds),
          riseToApexMeanVelocityMps: r2(riseToApexM / riseToApexSeconds),
        }
      : {}),
  };
}

/** The countermovement's centimetres and velocities are scaled numbers; every correction that
 *  divides the heights by a ratio divides these too. Durations are clocks and stay. */
export function scaleCountermovement(cm: JumpCountermovement, ratio: number): JumpCountermovement {
  const r2 = (v: number) => Math.round((v / ratio) * 100) / 100;
  const r1 = (v: number) => Math.round((v / ratio) * 10) / 10;
  return {
    ...cm,
    uncorrectedConcentricMeanVelocityMps: cm.uncorrectedConcentricMeanVelocityMps ?? cm.concentricMeanVelocityMps,
    uncorrectedConcentricPeakVelocityMps: cm.uncorrectedConcentricPeakVelocityMps ?? cm.concentricPeakVelocityMps,
    dipDepthCm: r1(cm.dipDepthCm),
    eccentricMeanVelocityMps: r2(cm.eccentricMeanVelocityMps),
    concentricRiseCm: r1(cm.concentricRiseCm),
    concentricMeanVelocityMps: r2(cm.concentricMeanVelocityMps),
    concentricPeakVelocityMps: r2(cm.concentricPeakVelocityMps),
    concentricPeakVelocityRawMps: cm.concentricPeakVelocityRawMps == null ? undefined : r2(cm.concentricPeakVelocityRawMps),
    driveSamples: cm.driveSamples?.map((d) => ({ t: d.t, mm: Math.round(d.mm / ratio), smm: Math.round(d.smm / ratio) })),
    riseToApexCm: cm.riseToApexCm == null ? undefined : r1(cm.riseToApexCm),
    riseToApexMeanVelocityMps: cm.riseToApexMeanVelocityMps == null ? undefined : r2(cm.riseToApexMeanVelocityMps),
  };
}

export type JumpSetMetrics = {
  bestJumpHeightCm: number;
  /** THE HIP'S DRIVE, AT THE SET LEVEL -- what a hip-mounted bar sensor reports for a jump. The
   *  reps' average of countermovement.concentricPeakVelocityMps and of concentricMeanVelocityMps
   *  over the same reps bestJumpHeightCm is taken over (repsForSetBest), the way the bar's set
   *  peak is its reps' average (build 577). Null when no rep carried a countermovement. Added
   *  2026-11-05: the OVR on the hip read 2.83 m/s peak / 1.46 mean over a box-jump set whose
   *  five reps Forge had measured at 2.95 / 2.97 / 2.71 / 2.96 / 2.87, and no set-level number
   *  existed to put beside the sensor's. The MEAN is over the drive to takeoff only; the
   *  sensor's window runs past takeoff, so the two means are not the same quantity yet. */
  hipDrivePeakVelocityMps?: number | null;
  hipDriveMeanVelocityMps?: number | null;
  /** THE SENSOR'S MEAN ON A JUMP (2026-11-05, round ten): the reps' average of
   *  countermovement.riseToApexMeanVelocityMps -- the hip's rise from the dip bottom to its apex
   *  over that time -- which is what a hip-mounted sensor reports and what the set's
   *  meanVelocityMps now carries. hipDriveMeanVelocityMps (bottom to takeoff) stays beside it as
   *  the drive's own number. Null when no rep reached an apex in its hip trace. */
  hipRiseToApexMeanVelocityMps?: number | null;
  bestHorizontalDistanceCm: number | null;
  avgGroundContactSeconds: number | null;
  // Reactive Strength Index (jump height in meters / ground contact time in
  // seconds) -- the standard power-and-reactivity metric for repeated
  // jumps/depth jumps. Null when there's only one jump in the set (no
  // contact time to measure between reps).
  reactiveStrengthIndex: number | null;
  repBreakdown: JumpRep[];
  pathTrace: PathTracePoint[];
  // Filled in by the caller from pose-tracking.ts's detectFormFaults (with
  // context "jump"), same pattern as bar-tracking.ts's RepMetrics --
  // this module only has the ankle trace, not the full landmark history
  // fault detection needs.
  formFaults: FormFault[];
  /** THE GRAVITY RULER: how wrong this take's real-world scale is, measured from nothing but
   *  frames and 9.81. Null when no rep was flat enough or long enough to say -- see
   *  gravity-ruler.ts. */
  gravityVerdict: {
    scaleErrorRatio: number;
    uncertaintyFraction: number;
    repsUsed: number;
    /** True when the ratio was confident enough to CORRECT the take's scaled numbers with -- see
     *  applyGravityCorrection. The reps then carry uncorrectedJumpHeightCm beside the corrected one. */
    applied?: boolean;
  } | null;
  /** True when no rep passed the state machine and the set is the best-effort read instead. */
  bestEffort?: boolean;
  /** The box as a ruler -- see applyBoxRiseCorrection and BoxRiseVerdict. Never a bare null
   *  since 2026-10-05: `outcome` says which of the four situations produced it, and the rises it
   *  saw travel with it. The 10-04 box jump returned null and the export could not say why. */
  boxRiseVerdict?: BoxRiseVerdict | null;
  /** A box jump's "ground contact" is the athlete stepping down and resetting, not a reactive
   *  contact, so the set-level average and the RSI built on it are withheld as not applicable.
   *  The per-rep contact times stay in repBreakdown; only the comparative numbers go. */
  groundContactIsBoxReset?: boolean;
  // Filled in by the caller from pose-tracking.ts's computeLandingAsymmetry
  // -- same "this module only has the ankle trace" reasoning as formFaults
  // above. One entry per rep in repBreakdown (null for a rep without
  // enough clean per-foot data), undefined when the caller never populates
  // it at all (a MediaPipe caller with only 2D landmarks and no real depth
  // to trust the timing signal from).
  landingAsymmetry?: (LandingAsymmetryEntry | null)[];
  // Max over repBreakdown's own boxClearanceCm -- see JumpRep's own comment. Null (not just
  // absent) whenever no rep in the set has a box reading, same meaning as bestHorizontalDistanceCm
  // reads when nothing qualified; undefined only for a caller (kb-swing/ar-jump, the untouched
  // ARKit fallback) that never populates this field at all.
  bestBoxClearanceCm?: number | null;
  // Per-jump confidence, same RepTrustScore shape (and same 0-100 scale)
  // bar_path/full's own computeRepTrustScores produces -- see
  // capture-trust.ts's jumpTrustScores for what it folds in and why jump
  // mode had none of this until now (ARC-1). repNumber lines up with
  // repBreakdown's, so the caller passes it straight through to
  // workoutSetEntries.trustScores and the server's resolveTrustScorePct
  // normalizes it into trust_score_pct with no jump-specific handling.
  trustScores?: RepTrustScore[] | null;
  // Session-level camera/AI context for this recording -- see bar-tracking.ts's RepMetrics'
  // own comment on this same field.
  captureDeviceInfo?: CaptureDeviceInfo | null;
  // Pipeline-stage diagnostics -- see bar-tracking.ts's RepMetrics' own comment on this same
  // field.
  trackingDiagnostics?: TrackingDiagnostics | null;
};

const BASE_MIN_FLIGHT_AMPLITUDE_CM = 15;

// See the settle-window check inside the airborne branch below.
const LANDING_ABOVE_BOX_TOLERANCE_M = 0.05;
// A LANDING ON THE BOX READS ABOVE THE BOX, AND THE 5CM SLACK REFUSED EVERY ONE OF THEM.
// 2026-11-16, Box Jump set 1 beside the OVR: five clean jumps onto a 24in box settled 64-69cm
// above the takeoff floor against a typed 61cm, so each landing was "floating above the box" by
// 3-8cm, stayed airborne until the step-down, and four of five were then thrown away as
// flight_too_long. The set came back as two jumps. Replayed with the gate off the same trace
// gives five landings averaging 66.8cm against the sensor's 67.3.
// The box top is the floor line plus the typed height at the FLOOR's scale, and the landing is
// measured on the box, nearer the lens (round three, 2026-10-30: 1.20-1.40x on every paired
// take), so a real landing sits above that line on every take and by more than a few
// centimetres. What the gate exists to refuse is the dismount's own apex, which is a hop above
// the box. So the slack is a share of the box's own height when it is known: a settle within
// ONE box height above the top is a landing. Half a box was tried first and still lost jumps on
// the three older paired takes replayed with the gate armed (3 of 5, 0 of 5, 2 of 6: their
// landings read 1.4x the box before the box ruler corrects them); at one box height every
// paired take counts the same with the gate on and off
// (every-paired-take-still-counts-its-reps.test.ts), and the synthetic dismount cases still hold.
const LANDING_ABOVE_BOX_FRACTION_OF_BOX = 1.0;

// See the netRiseM rejection below. A few centimetres of slack for ordinary landing-height
// measurement noise (medianRawY over a handful of frames), so a genuinely flat jump with a
// slightly-negative reading from noise isn't discarded -- only a landing that is clearly,
// not marginally, below the takeoff surface. Judgement call, not a measured bound.
const NET_DESCENT_TOLERANCE_M = 0.03;

// loadKg has no equivalent here (jumps have no external load to base power
// on the way summarizeTrackedSet's does) -- this is display of body-flight
// kinematics, not force or power.
//
// heightIn (the athlete's stored height, when on file) scales
// BASE_MIN_FLIGHT_AMPLITUDE_CM via bar-tracking.ts's heightScaledAmplitudeCm
// -- the smallest ankle-height rise the state machine above will trust as
// a real takeoff rather than standing sway or a weight-shift between
// reps. 8cm (the original flat floor before this existed) is barely above
// ordinary in-place wobble, so a moment of resettling footing on top of a
// box (or even just breathing/postural sway) could cross it and register
// as its own jump on top of the real one. A genuine vertical or broad
// jump -- box jump included -- clears well over 15cm of ankle travel for
// an average-height athlete, so that floor costs nothing on real reps
// while cutting out the sway-driven ones; the height scaling shifts it
// proportionally for anyone far from average.
// RSI is a property of ONE rebound: how high that jump went divided by how
// long that same rep spent on the ground. Pairing the set's best height with
// the set's average contact time crossed two different reps, and crossed them
// in the direction that always flatters the athlete -- the best height is by
// definition at or above every other rep's, while the average contact time is
// dragged up by the slower reps that did not produce it. Computed per rep and
// reported as the best, the same way bestJumpHeightCm is a max over reps
// rather than a blend. The set's average ground contact stays as its own
// number; it is labelled an average and is honest as one.
// A REBOUND, NOT A REST. Above this, the athlete reset between reps and there is no reactive
// strength to measure.
//
// RSI is jump height over the ground contact that PRODUCED it, and the whole quantity only means
// anything when that contact is an elastic one -- a depth jump, a pogo, repeat hops. Drop-jump
// contacts sit near 0.2s and a coach starts calling a contact slow at about 0.3s. A second is
// already far outside that, and generous enough that a genuinely fast but sloppy rebound is
// never thrown away.
//
// A set of box jumps is the case this exists for. The athlete lands on the box, steps down,
// squares up and goes again, so the gap between reps is two or three seconds of resetting.
// Dividing by it produced a number in the right range for an RSI -- 0.27 off 2.91 seconds -- that
// was not one, and nothing on the screen said so. A number that looks like a measurement and is
// not one is worse than a blank.
const MAX_REBOUND_CONTACT_SECONDS = 1.0;

export function bestReactiveStrengthIndex(
  reps: { jumpHeightCm: number; groundContactSeconds: number | null }[],
): number | null {
  const perRep = reps
    .map((r) =>
      r.groundContactSeconds != null &&
      r.groundContactSeconds > 0 &&
      r.groundContactSeconds <= MAX_REBOUND_CONTACT_SECONDS
        ? r.jumpHeightCm / 100 / r.groundContactSeconds
        : null,
    )
    .filter((v): v is number => v != null);
  return perRep.length ? Math.round(Math.max(...perRep) * 100) / 100 : null;
}

/**
 * WHAT THE STATE MACHINE DECIDED, AND WHEN. Scott logged five box jumps on 2026-09-28 and the
 * app reported two, and nothing in the stored capture could say what happened to the other
 * three: every branch below that declines a candidate (a dismount, a settle point floating
 * above the box, the recovery valve, a flight too long to be real) simply `continue`d. One
 * entry per decision, in take time, so the next such set explains itself on the report.
 */
export type JumpSegmentationEvent = {
  /** Same clock as TrackedPoint.t, milliseconds. */
  t: number;
  kind:
    | "takeoff"
    | "rep"
    | "dismount_rejected"
    | "stance_shift"
    | "stood_in_flight"
    | "floating_above_box"
    | "recovery_valve"
    | "flight_too_long"
    | "short_of_box"
    | "baseline_reanchored"
    | "best_effort"
    | "gates_stood_down";
  /** A number that explains the decision: net rise in cm for a rep or dismount, the new
   *  baseline's shift in cm for a re-anchor, seconds for a too-long flight, the number of
   *  candidates let back in when the gates stood down. */
  value?: number;
  /** WHAT A DECLINED CANDIDATE MEASURED (2026-11-29, Rule #1). A candidate the state machine
   *  turned down used to leave one number behind, so a wrongly declined jump could not be
   *  checked against a sensor. Every decline now carries what the trace read for it. */
  flightSeconds?: number;
  netRiseCm?: number;
  peakCm?: number;
};

/** Why a rep is in the set although a gate declined it -- see GATES THAT CONVICT A MAJORITY. */
export type JumpGateDeclined = "short_of_box" | "flight_too_long" | "recovery_valve";

/**
 * The reps a SET-LEVEL best is allowed to be drawn from: the ones not already flagged as
 * tracking glitches, or -- when every rep is flagged, so there is nothing to prefer -- all of
 * them. Rule #1: a filmed set always produces a number. See the comment at the call site.
 */
export function repsForSetBest<T>(reps: T[], flagged: boolean[]): T[] {
  const trusted = reps.filter((_, i) => !flagged[i]);
  return trusted.length ? trusted : reps;
}

export function summarizeJumpSet(
  rawPoints: TrackedPoint[],
  heightIn?: number | null,
  // How far a rep's jumpHeightCm can deviate from the set's median before
  // it's flagged as a likely tracking glitch -- from the active
  // MovementProfile's jumpHeightOutlierPercent when one exists (see
  // shared/schema.ts), this default otherwise. 35% is generous enough that
  // real fatigue across a set of jumps (typically well under 20% rep to
  // rep) doesn't trip it, while still catching a glitch like a 6cm read
  // sitting next to three 24cm reps (a ~75% deviation).
  outlierPercent = 35,
  // Real, camera-detected height of the box's own top surface -- see
  // AvBodyTrackingPlugin.swift's detectBoxTopCandidate and vision-body-landmarks.ts's
  // visionBoxTopToWorldY for how this gets here. Same y-down, real-scale unit as rawPoints'
  // own y (already run through the identical scaleWorldLandmarks() multiply the caller applies
  // to every joint), so it's directly comparable to ySmoothed[peakIdx] below with no further
  // conversion. Undefined/null for every non-box-jump caller, and for a box jump clip where
  // Vision genuinely couldn't find a confident box read -- boxClearanceCm on every rep stays
  // null in either case, never a fabricated number.
  boxTopWorldY?: number | null,
  // APPENDED, NEVER INSERTED. These are positional parameters and an existing caller passes
  // boxTopWorldY fourth; slotting a new one in front of it silently re-reads the box height as
  // a frame interval, which is how the box-jump segmentation test just caught this.
  //
  // The capture's real frame interval in seconds. Height goes with the SQUARE of flight time,
  // so this is what decides whether the gravity ruler is worth anything -- see gravity-ruler.ts.
  frameIntervalSeconds?: number | null,
  /** Optional sink for the decisions above. Passed in rather than returned because this
   *  function returns null when it finds no rep, and that is exactly the take whose decisions
   *  matter most. */
  events?: JumpSegmentationEvent[],
  options?: {
    /** A box is in the scene -- see groundContactIsBoxReset. */
    usesBox?: boolean;
    /** The box's typed height. A known distance the ankle must rise by on every box rep, so
     *  it is a scale ruler the way a plate is -- see applyBoxRiseCorrection. */
    boxHeightCm?: number | null;
    /** The hip midpoint on the same clock and scale as rawPoints -- see measureCountermovement.
     *  Optional so every existing caller and fixture is unchanged. */
    hipTrace?: TrackedPoint[] | null;
  },
): JumpSetMetrics | null {
  if (rawPoints.length < 6) return null;
  const minFlightAmplitudeCm = heightScaledAmplitudeCm(BASE_MIN_FLIGHT_AMPLITUDE_CM, heightIn);

  // kalmanSmooth, not movingAverage -- see its own comment in bar-tracking.ts on exactly why:
  // a plain moving average's window counts FRAMES, blind to how much wall-clock time actually
  // separates them, so a window straddling an occlusion-gap-bridged stretch (see
  // interpolateOcclusionGap in the caller) mixes real pre-jump baseline samples in with the
  // jump's own peak and dilutes it -- confirmed against a real failed box-jump clip's frame
  // pattern (heavy dropout through the whole airborne phase) that a real ~28cm excursion got
  // smoothed down to ~22cm, short of the amplitude floor that would register it as a jump at
  // all. kalmanSmooth uses each frame's actual timestamp instead of a frame count, so it
  // doesn't have this problem. Confidence-weighted the same way bar-tracking.ts's own
  // sideSmoothed is -- a stretch of low-lock frames (the ankle tracker briefly losing the
  // athlete mid-air) gets less say over the smoothed position than a fully-trusted frame.
  const ySmoothed = kalmanSmooth(
    rawPoints.map((p) => p.y),
    rawPoints.map((p) => p.t),
    rawPoints.map((p) => p.confidence ?? 1),
  );
  const minAmplitudeM = minFlightAmplitudeCm / 100;
  // A fraction of the minimum flight amplitude, used both as the
  // takeoff/landing trigger threshold and as the jitter tolerance the
  // baseline is allowed to drift by while grounded -- small enough to catch
  // a real push-off promptly, large enough to ignore pose-noise sway.
  const triggerM = minAmplitudeM * 0.3;
  const sampleIntervalMs =
    rawPoints.length > 1 ? (rawPoints[rawPoints.length - 1].t - rawPoints[0].t) / (rawPoints.length - 1) : BASELINE_FOLLOW_REFERENCE_MS;
  /** How far one sample may sit from the baseline and still be the athlete standing. */
  const baselineFollowM = triggerM * Math.min(1, sampleIntervalMs / BASELINE_FOLLOW_REFERENCE_MS);

  // How many consecutive near-still SAMPLES count as "landed" rather than a
  // single noisy one -- long enough (in real time, via framesForDuration)
  // to reject jitter, short enough not to eat into the next rep's
  // ground-contact time.
  const SETTLE_FRAMES = framesForDuration(rawPoints, TARGET_SETTLE_MS);
  const settleToleranceM = triggerM;
  const landingAboveBoxToleranceM = Math.max(
    LANDING_ABOVE_BOX_TOLERANCE_M,
    options?.boxHeightCm != null && options.boxHeightCm > 0 ? (options.boxHeightCm / 100) * LANDING_ABOVE_BOX_FRACTION_OF_BOX : 0,
  );

  const reps: JumpRep[] = [];
  // Mean TrackedPoint.confidence over each pushed rep's own window, in the
  // same order as reps -- kept for jumpTrustScores below rather than
  // recomputed from the trace, since the rep windows are only known here.
  const repConfidences: number[] = [];
  // Candidates a gate declined, kept whole -- see GATES THAT CONVICT A MAJORITY below the loop.
  const declined: { rep: JumpRep; confidence: number }[] = [];
  const cm1 = (m: number) => Math.round(m * 1000) / 10;
  /** A candidate with no trustworthy flight: its height is the highest the ankle rose. */
  const amplitudeCandidate = (takeoffIdx: number, endIdx: number, peakIdx: number, baselineY: number, why: JumpGateDeclined) => {
    const peakM = Math.max(0, baselineY - ySmoothed[peakIdx]);
    const points = rawPoints.slice(takeoffIdx, endIdx + 1);
    const horizontalCm = Math.abs(rawPoints[endIdx].x - rawPoints[takeoffIdx].x) * 100;
    declined.push({
      confidence: points.reduce((sum, p) => sum + (p.confidence ?? 1), 0) / points.length,
      rep: {
        repNumber: 0,
        flightSeconds: Math.round(rawPoints[endIdx].t - rawPoints[takeoffIdx].t) / 1000,
        netRiseCm: cm1(baselineY - ySmoothed[endIdx]),
        jumpHeightCm: cm1(peakM),
        takeoffVelocityMps: Math.round(Math.sqrt(2 * GRAVITY_MPS2 * peakM) * 100) / 100,
        peakHeightCm: cm1(peakM),
        horizontalDistanceCm: horizontalCm >= 5 ? Math.round(horizontalCm * 10) / 10 : null,
        groundContactSeconds: null,
        likelyTrackingGlitch: true,
        takeoffT: rawPoints[takeoffIdx].t,
        landingT: rawPoints[endIdx].t,
        boxClearanceCm: null,
        bestEffort: true,
        admittedDespite: why,
      },
    });
  };
  let previousLandingT: number | null = null;

  let state: "grounded" | "airborne" = "grounded";
  // The athlete's standing ankle height while grounded -- image y decreases
  // upward, so "airborne" means ySmoothed drops meaningfully below this.
  let baseline = ySmoothed[0];
  let baselineIdx = 0;
  let takeoffIdx = -1;
  let peakIdx = -1;

  // The last index inside a flight where the trace held still for SETTLE_FRAMES with the flight's
  // peak still to come, at least a jump's amplitude above that stillness; null when there is none.
  // See the stood_in_flight branch below.
  const standingInsideFlight = (fromIdx: number, peakAt: number): number | null => {
    for (let k = peakAt - 1; k >= fromIdx + SETTLE_FRAMES; k--) {
      const w = ySmoothed.slice(k - SETTLE_FRAMES + 1, k + 1);
      if (Math.max(...w) - Math.min(...w) >= settleToleranceM) continue;
      if (ySmoothed[k] - ySmoothed[peakAt] >= minAmplitudeM) return k;
    }
    return null;
  };

  for (let i = 1; i < ySmoothed.length; i++) {
    if (state === "grounded") {
      const offBaselineM = Math.abs(ySmoothed[i] - baseline);
      // A shift past the per-sample allowance but under the trigger is still a stand once the
      // trace has held still there; without this a small one-sample shift at a fast sample rate
      // would leave the baseline behind for good.
      const heldStill = () => {
        if (i < SETTLE_FRAMES - 1) return false;
        const recent = ySmoothed.slice(i - SETTLE_FRAMES + 1, i + 1);
        return Math.max(...recent) - Math.min(...recent) < baselineFollowM;
      };
      if (offBaselineM < baselineFollowM || (offBaselineM < triggerM && heldStill())) {
        // Still standing -- let the baseline track slow drift/jitter so a
        // long stand between jumps doesn't accumulate a false takeoff.
        baseline = ySmoothed[i];
        baselineIdx = i;
        continue;
      }
      if (baseline - ySmoothed[i] >= triggerM) {
        state = "airborne";
        takeoffIdx = baselineIdx; // last confirmed-grounded frame, not this one
        peakIdx = i;
        events?.push({ t: rawPoints[takeoffIdx].t, kind: "takeoff" });
      }
      // A DOWNWARD move past the trigger isn't a takeoff either, but it can't just be
      // waited out: the drift-tracking branch above only re-anchors the baseline while the
      // ankle stays WITHIN triggerM of it, so a real step down -- the way every set of box
      // jumps past the first rep begins -- leaves the baseline stranded at the box's own
      // height for the rest of the recording. Nothing after that can clear
      // `baseline - y >= triggerM` unless the athlete jumps higher than the box they just
      // stepped off, so every remaining rep silently never gets looked for at all: the same
      // "logged 5 reps but tracking only found 1" failure the airborne branch's own recovery
      // valve below exists to prevent, reached from the opposite direction. Re-anchoring
      // requires the new height to actually HOLD for SETTLE_FRAMES, the same settled test the
      // landing path uses, so a countermovement dip or a single noisy frame on the way into a
      // jump can't move the baseline -- only a genuine change of standing height does.
      if (ySmoothed[i] - baseline >= triggerM && i >= SETTLE_FRAMES - 1) {
        const window = ySmoothed.slice(i - SETTLE_FRAMES + 1, i + 1);
        if (Math.max(...window) - Math.min(...window) < settleToleranceM) {
          const next = window.reduce((a, b) => a + b, 0) / window.length;
          events?.push({ t: rawPoints[i].t, kind: "baseline_reanchored", value: Math.round((baseline - next) * 1000) / 10 });
          baseline = next;
          baselineIdx = i;
        }
      }
      // A rise below the trigger isn't a takeoff -- keep waiting rather than resetting the
      // baseline off a noisy frame.
    } else {
      // Recovery valve: without this, a landing whose post-touchdown tracking never settles
      // (never holds still for a full SETTLE_FRAMES stretch -- a box landing's own balance
      // wobble is a real, common way this happens, more so than a flat-ground landing) leaves
      // `state` stuck at "airborne" for the ENTIRE REST of the recording, since the only way
      // back to "grounded" below is the settled check succeeding. Every later rep in the set
      // -- even a cleanly-tracked one -- would then silently never get looked for at all, the
      // exact "logged 5 reps but tracking only found 1" failure mode. 2x MAX_FLIGHT_SECONDS
      // (not 1x) gives a genuinely messy-but-real landing generous room to still resolve
      // through the normal settled path below before this gives up on it; this only fires for
      // a landing that's had every reasonable chance and still hasn't settled. Deliberately
      // does NOT push a rep for whatever triggered this -- the amplitude/flight-time can't be
      // trusted when the tracking was this unclear, same "no number is better than a wrong
      // one" stance the rest of this function already takes -- it only recovers the STATE so
      // every jump after this point still gets a fair shot at being detected.
      if (rawPoints[i].t - rawPoints[takeoffIdx].t > MAX_FLIGHT_SECONDS * 1000 * 2) {
        events?.push({
          t: rawPoints[i].t,
          kind: "recovery_valve",
          value: (rawPoints[i].t - rawPoints[takeoffIdx].t) / 1000,
          peakCm: cm1(baseline - ySmoothed[peakIdx]),
        });
        // Only something that rose like a jump is a candidate; a foot lift that never settled is not.
        if (baseline - ySmoothed[peakIdx] >= minAmplitudeM) amplitudeCandidate(takeoffIdx, i, peakIdx, baseline, "recovery_valve");
        state = "grounded";
        baseline = ySmoothed[i];
        baselineIdx = i;
        continue;
      }
      if (ySmoothed[i] < ySmoothed[peakIdx]) peakIdx = i;

      // A STEP DOWN THAT NEVER LEFT THE GROUND (2026-11-23). Stepping off the box lifts a foot
      // first, which clears the takeoff trigger; the step itself never reaches the flight
      // amplitude, so the landing test below never ran and the state stayed "airborne" through
      // the whole step down -- the next real jump then landed inside that false flight and was
      // thrown away as flight_too_long (the 11-23 set lost its fifth jump this way). Settling
      // clearly BELOW where it took off is a step down whatever its height: back to the ground,
      // the new stand as the baseline, no rep.
      if (i - (SETTLE_FRAMES - 1) > takeoffIdx) {
        const stepWindow = ySmoothed.slice(i - SETTLE_FRAMES + 1, i + 1);
        const stepSettled = Math.max(...stepWindow) - Math.min(...stepWindow) < settleToleranceM;
        const stepLevel = stepWindow.reduce((a, b) => a + b, 0) / stepWindow.length;
        if (stepSettled && stepLevel - baseline > NET_DESCENT_TOLERANCE_M && baseline - ySmoothed[peakIdx] < minAmplitudeM) {
          events?.push({
            t: rawPoints[i].t,
            kind: "dismount_rejected",
            value: Math.round((baseline - stepLevel) * 1000) / 10,
            netRiseCm: cm1(baseline - stepLevel),
            peakCm: cm1(baseline - ySmoothed[peakIdx]),
          });
          state = "grounded";
          baseline = stepLevel;
          baselineIdx = i;
          continue;
        }
        // A RISE THAT SETTLED WITHOUT EVER BEING A JUMP (2026-11-30). A change of stance, a heel
        // raise held, a foot placed on a plate: it clears the takeoff trigger, never reaches the
        // flight amplitude, and holds still. Left "airborne", the next real jump landed inside
        // that false flight and was declined as flight_too_long. Standing still at the new
        // height is standing: back to the ground there, no rep.
        if (stepSettled && stepLevel - baseline <= NET_DESCENT_TOLERANCE_M && baseline - ySmoothed[peakIdx] < minAmplitudeM) {
          events?.push({ t: rawPoints[i].t, kind: "stance_shift", value: cm1(baseline - stepLevel), peakCm: cm1(baseline - ySmoothed[peakIdx]) });
          state = "grounded";
          baseline = stepLevel;
          baselineIdx = i;
          continue;
        }
      }

      // Landing doesn't have to return to the pre-jump baseline -- a box
      // jump lands higher (on the box), a depth jump lands lower. So
      // instead of waiting for a specific return height, this watches for
      // the flight simply stopping: near-zero vertical movement sustained
      // for SETTLE_FRAMES, once we're clearly past the apex (not just
      // pausing at the top of the arc, which also has near-zero velocity
      // for an instant but keeps falling afterward).
      const amplitudeSoFar = baseline - ySmoothed[peakIdx];
      const pastApex = ySmoothed[i] - ySmoothed[peakIdx] >= triggerM;
      if (amplitudeSoFar >= minAmplitudeM && pastApex && i - (SETTLE_FRAMES - 1) > peakIdx) {
        const window = ySmoothed.slice(i - SETTLE_FRAMES + 1, i + 1);
        const settled = Math.max(...window) - Math.min(...window) < settleToleranceM;
        // A real apex has near-zero vertical speed for an instant too (the same reason the
        // comment above warns against "just pausing at the top of the arc"), and on a tall
        // enough flight that flat spot can itself last close to SETTLE_FRAMES worth of
        // samples -- long enough to satisfy `settled` here before the athlete has actually
        // finished falling. Confirmed on a synthetic box-jump dismount energetic enough to
        // include its own push-off (not a step, and not an ordinary hop): the settle test
        // fired on the dismount's OWN apex, part way back down, rather than at the true
        // touchdown. When a box height is known this catches that specific failure without
        // touching the general timing every jump (including every real rep) depends on: a
        // real landing is a surface the athlete is standing ON, and nothing in this pipeline
        // has the athlete resting in mid-air above the box's own top. A false "landing" that
        // is still measurably higher than the box itself is rejected outright, left airborne,
        // and picked up again -- typically at the true floor -- the next time the settle test
        // fires. LANDING_ABOVE_BOX_TOLERANCE_M is a few centimetres of slack for ordinary
        // measurement noise, not a calibrated bound.
        const floatingAboveBox =
          boxTopWorldY != null &&
          window.reduce((a, b) => a + b, 0) / window.length < boxTopWorldY - landingAboveBoxToleranceM;
        if (settled && floatingAboveBox) {
          events?.push({ t: rawPoints[i].t, kind: "floating_above_box", peakCm: cm1(amplitudeSoFar) });
        }
        if (settled && !floatingAboveBox) {
          // First frame of the settled window -- the actual touchdown
          // moment, not the frame settling was confirmed on.
          const landingIdx = i - SETTLE_FRAMES + 1;
          const takeoffT = rawPoints[takeoffIdx].t;
          const landingT = rawPoints[landingIdx].t;
          const flightSeconds = (landingT - takeoffT) / 1000;

          if (flightSeconds > 0 && flightSeconds <= MAX_FLIGHT_SECONDS) {
            // THE FLIGHT-TIME FORMULA ASSUMES YOU LAND WHERE YOU TOOK OFF. A BOX JUMP DOES NOT.
            //
            // g*t^2/8 is the standard jump-height formula and it is derived from a SYMMETRIC
            // parabola: half the flight going up, half coming down. That holds for a
            // countermovement jump on flat ground and for nothing else this function supports.
            // The landing branch a few lines above already says so out loud -- "a box jump lands
            // higher (on the box), a depth jump lands lower" -- and then the symmetric formula
            // was applied to both anyway.
            //
            // On a box jump the fall is shorter than the rise, so total flight time is shorter
            // than an equal jump onto the floor, and the symmetric formula reads the athlete as
            // having jumped LESS the taller the box gets. That is backwards, and it is the
            // single number a box-jump set is judged on.
            //
            // The landing height is measurable and is sitting right here, so nothing has to be
            // assumed. With up positive and d the net rise from takeoff to landing:
            //   d = v0*t - g*t^2/2   =>   v0 = (d + g*t^2/2) / t   =>   rise = v0^2 / (2g)
            // At d = 0 that reduces exactly to g*t^2/8, so a flat jump is unchanged to the last
            // decimal -- this generalises the old formula rather than replacing it.
            //
            // Trace y decreases upward, so a landing surface HIGHER than takeoff has a SMALLER
            // y, which is why the subtraction runs this way round.
            // Both heights read from the RAW trace, not the smoothed one. A Kalman filter
            // carrying velocity into an abrupt stop overshoots, so the smoothed trace dips
            // below the floor for a moment right where the landing height gets measured --
            // and the settle test tolerates that, because a flat window a few centimetres
            // low is still a flat window. Nine centimetres of overshoot was enough to turn a
            // level landing into a downhill one on a synthetic trace, and the raw samples do
            // not have the problem: they are where the ankle actually was.
            const medianRawY = (from: number, to: number): number => {
              const ys = rawPoints
                .slice(Math.max(0, from), Math.max(1, to))
                .map((p) => p.y)
                .sort((a, b) => a - b);
              return ys[Math.floor(ys.length / 2)];
            };
            const takeoffY = medianRawY(takeoffIdx - SETTLE_FRAMES + 1, takeoffIdx + 1);
            const landingY = medianRawY(landingIdx, landingIdx + SETTLE_FRAMES);
            const netRiseM = takeoffY - landingY;
            const takeoffVelocityMps =
              (netRiseM + (GRAVITY_MPS2 * flightSeconds * flightSeconds) / 2) / flightSeconds;

            // A landing net below the takeoff surface by more than NET_DESCENT_TOLERANCE_M's
            // worth of noise is a dismount, not a rep: stepping or jumping DOWN off the box
            // between reps. A box jump lands higher than it took off and a flat jump lands level
            // -- neither ever lands meaningfully lower -- so this is the box's own step-down that
            // outran the grounded baseline's drift-tracking (a fast, forceful dismount can clear
            // the takeoff trigger and BASE_MIN_FLIGHT_AMPLITUDE_CM the same way a real jump does;
            // the state machine can't tell the two apart in advance, only after takeoffY and
            // landingY are both known).
            //
            // This used to clamp takeoffVelocityMps to a floor of 0 and still push the rep with
            // jumpHeightCm 0. That is worse than discarding it outright: a box-jump set's own
            // dismount clears the trigger on every single rep, so every real rep would gain a
            // phantom "0cm" sibling and the reported rep count would silently run double the
            // true one -- exactly the failure this rejects.
            //
            // This only sees the true landing height if the settle test found the true landing
            // frame. A dismount energetic enough to include its own brief rise before falling (a
            // hard hop off the box, not a step) can have enough apex hang-time of its own to fool
            // the SAME settle test a real rep's landing relies on -- its "landing" resolves to a
            // point on its own downward arc rather than the ground, reading netRiseM as an ascent
            // and defeating this check entirely. `floatingAboveBox` above is what actually catches
            // that case when a box height is known (a settle point can't be above the box's own
            // top and be a real landing); this check is what catches it the rest of the time --
            // when there's no box (a plain jump-down/step-down failure) or the false settle
            // happens to fall AT OR below the box top rather than above it.
            if (takeoffVelocityMps <= 0 || netRiseM < -NET_DESCENT_TOLERANCE_M) {
              events?.push({
                t: landingT,
                kind: "dismount_rejected",
                value: Math.round(netRiseM * 1000) / 10,
                flightSeconds: Math.round(flightSeconds * 1000) / 1000,
                netRiseCm: cm1(netRiseM),
                peakCm: cm1(amplitudeSoFar),
              });
              state = "grounded";
              baseline = window.reduce((a, b) => a + b, 0) / window.length;
              baselineIdx = i;
              continue;
            }

            // A BOX SET'S "JUMP" THAT DID NOT REACH THE BOX IS NOT A BOX JUMP (2026-11-23): the
            // 11-23 set's second "rep" rose 21.6cm onto a 61cm box, made of a landmark spike in the
            // middle of a step down. The same half-box share the box ruler already refuses as a
            // rise (applyBoxRiseCorrection) refuses it as a rep; the take still keeps every other.
            // The candidate is still measured in full and kept aside: if this gate turns out to
            // convict most of the take, the gate is what is wrong (see below the loop).
            const shortOfBox =
              options?.usesBox === true && options.boxHeightCm != null && options.boxHeightCm > 0 && netRiseM * 100 < options.boxHeightCm * BOX_RISE_MIN_SHARE;

            const jumpHeightCm = ((takeoffVelocityMps * takeoffVelocityMps) / (2 * GRAVITY_MPS2)) * 100;

            const peakHeightCm = Math.max(0, amplitudeSoFar * 100);
            const netRiseCm = netRiseM * 100;

            // Below ~5cm is just normal in-place sway, not an intentional
            // broad jump -- reporting a noisy "distance" on a vertical-only
            // jump would be misleading, so this stays null rather than a
            // small stray number.
            const horizontalM = Math.abs(rawPoints[landingIdx].x - rawPoints[takeoffIdx].x);
            const horizontalDistanceCmRaw = horizontalM * 100;
            const horizontalDistanceCm =
              horizontalDistanceCmRaw >= 5 ? Math.round(horizontalDistanceCmRaw * 10) / 10 : null;

            const groundContactSeconds =
              previousLandingT != null
                ? Math.round(((takeoffT - previousLandingT) / 1000) * 1000) / 1000
                : null;

            const repPoints = rawPoints.slice(takeoffIdx, landingIdx + 1);
            const avgConfidence =
              repPoints.reduce((sum, p) => sum + (p.confidence ?? 1), 0) / repPoints.length;

            // boxTopWorldY minus this rep's own peak (most-negative) y -- positive means the
            // ankle's peak position rose ABOVE the box's detected top (cleared it), negative
            // means it came up short. See this function's own boxTopWorldY parameter comment
            // for why the two are directly comparable with no further scaling.
            const boxClearanceCm =
              boxTopWorldY != null ? Math.round((boxTopWorldY - ySmoothed[peakIdx]) * 100 * 10) / 10 : null;

            const candidate: JumpRep = {
              repNumber: reps.length + 1,
              flightSeconds: Math.round(flightSeconds * 1000) / 1000,
              netRiseCm: Math.round(netRiseCm * 10) / 10,
              jumpHeightCm: Math.round(jumpHeightCm * 10) / 10,
              takeoffVelocityMps: Math.round(takeoffVelocityMps * 100) / 100,
              peakHeightCm: Math.round(peakHeightCm * 10) / 10,
              horizontalDistanceCm,
              groundContactSeconds,
              likelyTrackingGlitch: avgConfidence < MIN_TRACKING_CONFIDENCE,
              takeoffT,
              landingT,
              boxClearanceCm,
            };

            if (shortOfBox) {
              events?.push({
                t: landingT,
                kind: "short_of_box",
                value: Math.round(netRiseM * 1000) / 10,
                flightSeconds: candidate.flightSeconds,
                netRiseCm: candidate.netRiseCm,
                peakCm: candidate.peakHeightCm,
              });
              declined.push({ rep: { ...candidate, admittedDespite: "short_of_box" }, confidence: avgConfidence });
            } else {
              repConfidences.push(avgConfidence);
              reps.push(candidate);
              events?.push({ t: landingT, kind: "rep", value: Math.round(netRiseM * 1000) / 10 });
              previousLandingT = landingT;
            }
          } else if (flightSeconds > MAX_FLIGHT_SECONDS && standingInsideFlight(takeoffIdx, peakIdx) != null) {
            // STOOD STILL, THEN JUMPED (round forty-two, 2026-12-17). Box jump set 5: walking back
            // to the start spot after the step down moved the ankle 65cm up the picture (walking
            // away from the camera), which cleared the takeoff trigger; Scott then stood there
            // 1.4s and jumped onto the box. The flight stayed open from the walk and the real jump
            // was declined at 2.27s. A flight that held still and THEN rose at least a jump's
            // amplitude above that stillness took off from the stillness: the athlete was
            // standing there. Go back to it as the ground and read the jump from it. A tracker
            // stuck at the top of a real flight holds still and then FALLS, so it is not this,
            // and is still declined below as flight_too_long.
            const k = standingInsideFlight(takeoffIdx, peakIdx)!;
            events?.push({ t: rawPoints[k].t, kind: "stood_in_flight", value: cm1(baseline - ySmoothed[k]) });
            state = "grounded";
            baseline = ySmoothed[k];
            baselineIdx = k;
            i = k;
            continue;
          } else if (flightSeconds > MAX_FLIGHT_SECONDS) {
            events?.push({
              t: landingT,
              kind: "flight_too_long",
              value: Math.round(flightSeconds * 100) / 100,
              flightSeconds: Math.round(flightSeconds * 1000) / 1000,
              netRiseCm: cm1(baseline - ySmoothed[landingIdx]),
              peakCm: cm1(amplitudeSoFar),
            });
            amplitudeCandidate(takeoffIdx, landingIdx, peakIdx, baseline, "flight_too_long");
          }

          // The new stand height -- wherever that turned out to be (back on
          // the ground, up on a box, down off one) -- becomes the baseline
          // the next rep's takeoff is measured from.
          state = "grounded";
          baseline = window.reduce((a, b) => a + b, 0) / window.length;
          baselineIdx = i;
        }
      }
    }
  }

  // RULE #1: NO REP FOUND IS NOT NO NUMBER. Scott, 2026-09-28, on a box jump that came back
  // "Couldn't get a clean read": "Same rejected my jump which is the one thing I told you
  // shouldn't happen." The state machine has four ways to decline a candidate and every one of
  // them is now logged (jumpEvents), but a take it declined every candidate on still filmed a
  // jump. The best-effort read below is what the trace supports without a clean takeoff and
  // landing: the highest the ankle rose above standing, and the flight around that peak if the
  // trace shows one. Reported with bestEffort set, never withheld.
  // GATES THAT CONVICT A MAJORITY STAND DOWN (2026-11-29, Rule #1). Three gates decline a
  // candidate on a MEASUREMENT: short_of_box (the rise against the typed box height, which is
  // only as right as the take's scale and the number somebody typed), flight_too_long and the
  // recovery valve (a landing the settle test found late or never). One declined candidate
  // among good reps is a sample being filtered. When the declined outnumber the reps that
  // passed, the likelier fault is the yardstick -- a scale reading half its size refuses every
  // real box jump -- and the take was left with one best-effort rep or none. Same rule the scale
  // yardsticks follow (rejectImplausibleScales, round five): the candidates come back, each
  // flagged with the gate that declined it, and the set says so. A step down (dismount_rejected)
  // is never a candidate: it landed below where it took off.
  if (declined.length > reps.length) {
    const merged = [
      ...reps.map((rep, i) => ({ rep, confidence: repConfidences[i] })),
      ...declined,
    ].sort((a, b) => a.rep.takeoffT - b.rep.takeoffT);
    reps.length = 0;
    repConfidences.length = 0;
    merged.forEach(({ rep, confidence }, i) => {
      const previous = i > 0 ? merged[i - 1].rep : null;
      reps.push({
        ...rep,
        repNumber: i + 1,
        groundContactSeconds: previous ? Math.round(rep.takeoffT - previous.landingT) / 1000 : null,
      });
      repConfidences.push(confidence);
    });
    events?.push({ t: reps[reps.length - 1].landingT, kind: "gates_stood_down", value: declined.length });
  }

  let bestEffort = false;
  if (reps.length === 0) {
    const rep = bestEffortJump(rawPoints, ySmoothed, triggerM, SETTLE_FRAMES);
    if (!rep) return null;
    reps.push(rep);
    repConfidences.push(
      rawPoints.reduce((sum, p) => sum + (p.confidence ?? 1), 0) / rawPoints.length,
    );
    bestEffort = true;
    events?.push({ t: rep.landingT, kind: "best_effort", value: rep.jumpHeightCm });
  }

  // Flagging needs at least 3 reps -- with only 2, there's no way to tell
  // which one (if either) is the odd one out, so a big gap between them
  // could just as easily be real fatigue as a tracking glitch. Median
  // (not mean) so a single wild rep can't drag the baseline it's being
  // compared against toward itself.
  const outlierAgainstSet = new Array(reps.length).fill(false);
  if (reps.length >= 3) {
    const heights = reps.map((r) => r.jumpHeightCm).sort((a, b) => a - b);
    const mid = Math.floor(heights.length / 2);
    const medianHeightCm =
      heights.length % 2 !== 0 ? heights[mid] : (heights[mid - 1] + heights[mid]) / 2;
    if (medianHeightCm > 0) {
      reps.forEach((rep, i) => {
        const deviationPercent = (Math.abs(rep.jumpHeightCm - medianHeightCm) / medianHeightCm) * 100;
        outlierAgainstSet[i] = deviationPercent > outlierPercent;
        rep.likelyTrackingGlitch = rep.likelyTrackingGlitch || outlierAgainstSet[i];
      });
    }
  }

  // THE GRAVITY RULER. See gravity-ruler.ts.
  //
  // Both heights were already computed per rep and deliberately kept apart -- one from flight
  // time, which carries no scale, one from displacement, which carries all of it. Their ratio is
  // a direct measurement of how wrong this take's real-world scale is, needing no sensor, no
  // tape and no reference object. It was sitting here unused.
  //
  // Flat reps only: g*t^2/8 rests on a symmetric parabola, and a box jump's landing height would
  // feed the trace's own scale back into the supposedly scale-free half.
  const gravityReadings = reps
    // A candidate let back in on its amplitude has no flight time the ruler could read.
    .filter((rep) => rep.admittedDespite == null || rep.admittedDespite === "short_of_box")
    .map((rep) =>
      gravityReadingFromJump({
        flightSeconds: rep.flightSeconds,
        displacementHeightCm: rep.peakHeightCm,
        netRiseCm: rep.netRiseCm,
        frameIntervalSeconds: frameIntervalSeconds ?? 1 / 30,
      }),
    )
    .filter((r): r is NonNullable<typeof r> => r != null);
  const gravityVerdictRaw = gravityVerdictForSet(gravityReadings);
  // AND NOW IT IS USED AS ONE. On Scott's 2026-09-28 box jump the height ruler said 50.8cm, the
  // box ruler was thrown out as impossible, and the gravity ruler said the scale was 45% out --
  // and the 50.8 was reported anyway. Flight time needs no ruler: it is what OVR and a force
  // plate use. When the verdict is confident, every scaled number on the set is divided by the
  // ratio and the heights are rebuilt from flight time and the corrected net rise. The original
  // travels beside it (uncorrectedJumpHeightCm) so the correction can be checked against a
  // sensor rather than trusted.
  // THE LOADING DIP AND THE DRIVE, from the hip. Attached before the corrections so the
  // corrections scale it with everything else. Reads nothing the state machine decided from, so
  // it cannot move a rep count.
  const hipTrace = options?.hipTrace ?? null;
  if (hipTrace && hipTrace.length >= 4) {
    const hipY = kalmanSmooth(
      hipTrace.map((p) => p.y),
      hipTrace.map((p) => p.t),
      hipTrace.map((p) => p.confidence ?? 1),
    );
    let previousLanding: number | null = null;
    for (const rep of reps) {
      const cm = measureCountermovement(hipTrace, hipY, previousLanding, rep.takeoffT);
      if (cm) rep.countermovement = cm;
      previousLanding = rep.landingT;
    }
  }

  // THE GRAVITY RULER'S PRECONDITION IS A FLAT JUMP, AND A BOX SET DOES NOT HAVE ONE.
  //
  // This is not "the box ruler wins" -- that would be a leader appointed by an if-statement,
  // which Rule #3 refuses. It is that applyGravityCorrection measures flight time and infers a
  // height from 9.81, which describes a jump that lands where it took off. On a box rep the
  // athlete lands 61cm higher than they left, so the flight is cut short by the box and the
  // ruler is reading a quantity that is not the one it models. A measurement taken outside its
  // own stated preconditions is not a peer witness, it is a wrong number.
  //
  // The 2026-10-05 box jump on build 618 is what this is fitted from. The BOX ruler got five
  // clean box reps and put the take's scale at 0.636 of truth -- net rises of 38.1, 37.2, 39.6,
  // 39.3 and 38.8 cm onto a 61cm box, which is Scott's own reading of it ("if the object
  // detector doesn't know where the box is then it thinks I'm doing a broad jump"). Gravity had
  // already corrected the set, so the box ruler's verdict was recorded and discarded, and the
  // reported jump height kept the 0.636.
  //
  // Both rulers still RUN and both are still RECORDED, every take. What changes is only which
  // one is allowed to correct a set the other cannot validly measure.
  const boxSet = options?.usesBox === true && (options?.boxHeightCm ?? 0) > 0;
  const applied = boxSet ? false : applyGravityCorrection(reps, gravityVerdictRaw);
  const gravityVerdict = gravityVerdictRaw
    ? { ...gravityVerdictRaw, applied, ...(boxSet ? { standDownReason: "box_set_has_no_flat_jump" } : {}) }
    : null;
  // THE BOX IS A RULER. Scott, 2026-09-28: "Be mindful, I am jumping to a 24 inch box." On a
  // box rep the ankle's net rise from takeoff to landing IS the box height, a distance the
  // athlete typed. Set 3 read 73-77cm of rise onto a 61cm box, so the take's scale was about a
  // quarter high and the 32in height with it. The gravity ruler needs a flat jump and a box
  // set has none; this needs a box and nothing else. Applied only when gravity did not.
  // BOTH RULERS ALWAYS RUN. RULE #3: no ruler is appointed by an if-statement.
  //
  // This was `applied ? null : applyBoxRiseCorrection(...)` -- so a gravity correction switched
  // the box ruler off entirely, and the box is the BETTER ruler of the two: it is a physical
  // object of a height the athlete measured, where gravity is inferred from flight time. Worse,
  // the short-circuit also erased the box ruler's own diagnosis of the take, which is the thing
  // that would have explained the 2026-10-04 box jump. The box ruler now always runs and always
  // reports; it only CORRECTS when gravity has not already, which is the one part of the old
  // behaviour worth keeping (two corrections applied in series would double-count).
  const boxRiseVerdict = applyBoxRiseCorrection(
    applied ? [] : reps,
    options?.usesBox ? options?.boxHeightCm ?? null : null,
  );
  // `outcome` describes what the RULER found; `applied` says whether it moved the numbers. The
  // 618 export came back `{applied: false, outcome: "applied"}`, which reads as a contradiction
  // -- it meant "the box ruler would have corrected, but gravity had already run". That case is
  // gone on a box set, and the label is honest either way now.
  const boxRiseReport: BoxRiseVerdict = applied
    ? {
        ...applyBoxRiseCorrection(reps.map((r) => ({ ...r })), options?.usesBox ? options?.boxHeightCm ?? null : null),
        applied: false,
        outcome: "reported_only_gravity_corrected",
      }
    : boxRiseVerdict;

  /* THE SET'S NUMBER IS THE BEST REP THAT IS NOT ALREADY FLAGGED AS A GLITCH.
   *
   * Build 620 beside the OVR, 2026-10-05 (docs/camera-tracking-notes.md). A box jump onto a
   * 61cm box reported 238.4cm. Its seven reps were [70.6, 71.5, 2.4, 71.7, 70.3, 67.5, 265.5]:
   * five of them inside 1.6cm of each other -- a 2.3% spread, the box ruler working -- plus a
   * 2.4 and a 265.5, each immediately preceded by a baseline_reanchored event of -42cm and
   * -70cm respectively, so both were measured from a baseline that had walked off. Both were
   * ALREADY flagged by outlierAgainstSet above (276% and 97% off the median against a 35%
   * threshold); this line simply did not read the flag, and Math.max then handed the set the
   * single worst rep it had. With the flagged reps out, the set reads 71.7 before the box-rise
   * correction and 61.1cm after it, against the 61cm box it was jumped onto.
   *
   * RULE #1: A NUMBER ALWAYS COMES OUT. If every rep is flagged there is nothing to prefer, so
   * the fall-back is the max over all of them -- the number this line produced before. Nothing
   * is withheld and no rep is discarded: every rep keeps its row in repBreakdown with its
   * likelyTrackingGlitch flag, and the set-level diagnostics carry the whole rise list. This is
   * choosing a representative statistic, which is the same thing build 577 did for the bar's
   * peak velocity (MAX_PEAK_TO_MEAN_RATIO) after one rep's spike became the set's headline.
   */
  const forBest = repsForSetBest(reps, outlierAgainstSet);
  const bestJumpHeightCm = Math.max(...forBest.map((r) => r.jumpHeightCm));
  const distances = forBest.map((r) => r.horizontalDistanceCm).filter((d): d is number => d != null);
  const bestHorizontalDistanceCm = distances.length ? Math.max(...distances) : null;
  const contactTimes = reps
    .map((r) => r.groundContactSeconds)
    .filter((c): c is number => c != null);
  // A box jump's contact is the step-down and the reset -- 2.7 seconds on the 2026-09-28 set --
  // and an RSI built on it ranks athletes by how quickly they climbed off a box. Withheld at the
  // set level as not applicable; the per-rep times stay on repBreakdown.
  const groundContactIsBoxReset = options?.usesBox === true;
  const avgGroundContactSeconds =
    contactTimes.length && !groundContactIsBoxReset
      ? Math.round((contactTimes.reduce((a, c) => a + c, 0) / contactTimes.length) * 1000) / 1000
      : null;
  const reactiveStrengthIndex = groundContactIsBoxReset ? null : bestReactiveStrengthIndex(forBest);

  const boxClearances = forBest.map((r) => r.boxClearanceCm).filter((c): c is number => c != null);
  const bestBoxClearanceCm = boxClearances.length ? Math.max(...boxClearances) : null;
  const hipPeaks = forBest.map((r) => r.countermovement?.concentricPeakVelocityMps).filter((v): v is number => typeof v === "number" && v > 0);
  const hipMeans = forBest.map((r) => r.countermovement?.concentricMeanVelocityMps).filter((v): v is number => typeof v === "number" && v > 0);
  const avg2 = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, v) => a + v, 0) / xs.length) * 100) / 100 : null);
  const hipDrivePeakVelocityMps = avg2(hipPeaks);
  const hipDriveMeanVelocityMps = avg2(hipMeans);
  const hipApexMeans = forBest.map((r) => r.countermovement?.riseToApexMeanVelocityMps).filter((v): v is number => typeof v === "number" && v > 0);
  const hipRiseToApexMeanVelocityMps = avg2(hipApexMeans);

  // ARC-1: jump mode cross-checks something and records what it found.
  // Both height estimates were already computed per rep and deliberately
  // kept separate; this is where they finally get compared to each other.
  const trustInputs: JumpRepTrustInput[] = reps.map((rep, i) => ({
    repNumber: rep.repNumber,
    avgConfidence: repConfidences[i] ?? 1,
    jumpHeightCm: rep.jumpHeightCm,
    peakHeightCm: rep.peakHeightCm,
    outlierAgainstSet: outlierAgainstSet[i],
  }));

  return {
    bestJumpHeightCm,
    hipDrivePeakVelocityMps,
    hipDriveMeanVelocityMps,
    hipRiseToApexMeanVelocityMps,
    bestHorizontalDistanceCm,
    avgGroundContactSeconds,
    reactiveStrengthIndex,
    repBreakdown: reps,
    trustScores: jumpTrustScores(trustInputs),
    pathTrace: buildPathTrace(rawPoints, { x: rawPoints[0].x, y: rawPoints[0].y }),
    formFaults: [],
    bestBoxClearanceCm,
    gravityVerdict,
    bestEffort,
    groundContactIsBoxReset,
    boxRiseVerdict: boxRiseReport,
  };
}

/** A box rep is one whose net rise is at least this share of the typed box height. */
export const BOX_RISE_MIN_SHARE = 0.5;
export const BOX_RISE_MIN_REPS = 2;

/** WHY THE BOX RULER DID NOT CORRECT ANYTHING. Never a bare null again.
 *
 *  The 2026-10-04 box jump read 28% low -- 44cm of rise onto a 24 inch (61cm) box -- and
 *  `trackingDiagnostics.boxRise` came back `null`. Null is produced by four different situations
 *  here and they call for four different fixes, so the one number that could have said which was
 *  the one number the export did not carry. Scott, on the consequence: "if the object detector
 *  doesn't know where the box is then it thinks I'm doing a broad jump, which is not the case."
 *
 *  `no_box_height` -- nothing typed, so there is no ruler. (NOT the 10-04 take: a `box` scale
 *     candidate was present, so the 24 inches were there.)
 *  `too_few_box_reps` -- reps were found but their net rises came in under half the box, which on
 *     a set the athlete really did jump onto a box means the LANDING was assigned to the floor
 *     rather than the box top. This is the suspected 10-04 cause and the counters below are how
 *     the next take confirms it.
 *  `within_tolerance` -- the ruler ran and agreed with the scale already in hand.
 *  `applied` -- it corrected the set.
 *
 *  Every branch now carries the rises it saw and the threshold it held them against, because
 *  "two reps, rises 3.1 and 2.8 against a 30.5 floor" is a diagnosis and "null" is not. */
export type BoxRiseVerdict = {
  scaleErrorRatio: number | null;
  repsUsed: number;
  applied: boolean;
  outcome:
    | "no_box_height"
    | "too_few_box_reps"
    | "within_tolerance"
    | "applied"
    // The ruler ran and found a correction, but gravity had already corrected the set. Only
    // reachable on a NON-box set now -- see the gravity precondition in summarizeJumpSet.
    | "reported_only_gravity_corrected";
  boxHeightCm: number | null;
  /** Every rep's net rise, rounded, in the order they happened -- the evidence for the outcome. */
  netRisesCm: number[];
  /** The floor a rise had to clear to count as a box rep. */
  minRiseCm: number | null;
  repsRejected: number;
};

/** Divides every LANDING number by (median net rise / box height) when the set has enough box
 *  reps and the ratio is more than 5% from 1.0. Mutates the reps; returns the verdict.
 *
 *  THE DRIVE IS LEFT ALONE, AND THAT IS A FINDING, NOT AN OMISSION (2026-10-30). This ratio is
 *  measured where the athlete LANDS -- the ankle's net rise onto a box of typed height -- and the
 *  countermovement is measured where the athlete took off, on the standing frames, before the
 *  feet left the floor. Those are two spots, and on the 697 pairing the same ruler said so: the
 *  height ruler read 0.00327 / 0.00309 m per unit on the two box sets and 0.00316 / 0.00344 on the
 *  two Back Squats filmed from the same place minutes earlier, so the floor was at the SAME scale
 *  on all four takes -- yet this ratio (1.20 / 1.22) asked the jump's floor to be 20% further away
 *  than the squat's. It cannot be. What it measures is the landing being nearer the lens than the
 *  takeoff (the squats read `facing_camera` / `oblique`, and a box jump travels toward a camera
 *  that is in front), which is a correction that belongs to the numbers measured AT the landing
 *  (net rise, peak height, box clearance, the flight-rebuilt height) and to none measured at the
 *  floor. Applied to the drive it read the hip's peak 15% low on set 2 and 29% low on set 1
 *  against the OVR on the hip, where the undivided hip read +2% and -13%. The gravity ruler is
 *  different in kind: it compares flight time with displacement AT THE SAME SPOT, so its ratio is
 *  a scale error of the floor and applyGravityCorrection still scales the countermovement. */
export function applyBoxRiseCorrection(
  reps: JumpRep[],
  boxHeightCm: number | null,
): BoxRiseVerdict {
  const netRisesCm = reps.map((r) => Math.round(r.netRiseCm * 10) / 10);
  if (!boxHeightCm || !(boxHeightCm > 0)) {
    return {
      scaleErrorRatio: null, repsUsed: 0, applied: false, outcome: "no_box_height",
      boxHeightCm: null, netRisesCm, minRiseCm: null, repsRejected: 0,
    };
  }
  const minRiseCm = Math.round(boxHeightCm * BOX_RISE_MIN_SHARE * 10) / 10;
  const rises = reps.map((r) => r.netRiseCm).filter((v) => v >= boxHeightCm * BOX_RISE_MIN_SHARE).sort((a, b) => a - b);
  const base = { boxHeightCm: Math.round(boxHeightCm * 10) / 10, netRisesCm, minRiseCm, repsRejected: reps.length - rises.length };
  if (rises.length < BOX_RISE_MIN_REPS) {
    return { scaleErrorRatio: null, repsUsed: rises.length, applied: false, outcome: "too_few_box_reps", ...base };
  }
  const ratio = Math.round((rises[Math.floor(rises.length / 2)] / boxHeightCm) * 1000) / 1000;
  if (Math.abs(ratio - 1) <= GRAVITY_CORRECTION_MIN_ERROR) {
    return { scaleErrorRatio: ratio, repsUsed: rises.length, applied: false, outcome: "within_tolerance", ...base };
  }
  for (const rep of reps) {
    rep.uncorrectedJumpHeightCm = rep.jumpHeightCm;
    rep.netRiseCm = Math.round((rep.netRiseCm / ratio) * 10) / 10;
    rep.peakHeightCm = Math.round((rep.peakHeightCm / ratio) * 10) / 10;
    if (rep.horizontalDistanceCm != null) rep.horizontalDistanceCm = Math.round((rep.horizontalDistanceCm / ratio) * 10) / 10;
    if (rep.boxClearanceCm != null) rep.boxClearanceCm = Math.round((rep.boxClearanceCm / ratio) * 10) / 10;
    // rep.countermovement is deliberately NOT divided here -- see the docblock. The drive was
    // measured at the floor, at the scale the body rulers read on the standing frames.
    //
    // THE RISE TO THE APEX CROSSES FROM THE FLOOR TO THE BOX. Its first part is the drive, at the
    // floor's scale; the rest is the flight, which ends above the box, nearer the lens, where the
    // ruler says the picture is `ratio` too big. So the flight share alone is divided, the drive
    // share kept. On the 2026-11-05 box jump set 2 beside the OVR (ratio 1.242) the uncorrected
    // rise to the apex read 81-85cm against the sensor's 70-74; drive + flight/ratio reads 72-75.
    const cm = rep.countermovement;
    if (cm?.riseToApexCm != null && cm.riseToApexSeconds != null && cm.riseToApexSeconds > 0) {
      const flightShareCm = Math.max(0, cm.riseToApexCm - cm.concentricRiseCm);
      cm.uncorrectedRiseToApexCm = cm.uncorrectedRiseToApexCm ?? cm.riseToApexCm;
      cm.riseToApexCm = Math.round((cm.concentricRiseCm + flightShareCm / ratio) * 10) / 10;
      cm.riseToApexMeanVelocityMps = Math.round((cm.riseToApexCm / 100 / cm.riseToApexSeconds) * 100) / 100;
    }
    const t = rep.flightSeconds;
    if (t > 0) {
      const v0 = (rep.netRiseCm / 100 + (GRAVITY_MPS2 * t * t) / 2) / t;
      rep.jumpHeightCm = Math.round(Math.max(0, (v0 * v0) / (2 * GRAVITY_MPS2)) * 1000) / 10;
      rep.takeoffVelocityMps = Math.round(Math.max(0, v0) * 100) / 100;
    }
  }
  return { scaleErrorRatio: ratio, repsUsed: rises.length, applied: true, outcome: "applied", ...base };
}

/** How confident the gravity ruler has to be before it is allowed to correct anything, and how
 *  far from 1.0 the ratio has to sit before a correction is worth making. Admitted guesses;
 *  the uncorrected number is kept beside the corrected one so both can be revised. */
export const GRAVITY_CORRECTION_MAX_UNCERTAINTY = 0.2;
export const GRAVITY_CORRECTION_MIN_ERROR = 0.05;

/** Divides every scaled number on the set by the gravity ruler's error ratio and rebuilds the
 *  heights from flight time. Mutates the reps; returns whether it did anything. */
export function applyGravityCorrection(
  reps: JumpRep[],
  verdict: { scaleErrorRatio: number; uncertaintyFraction: number; repsUsed: number } | null,
): boolean {
  if (!verdict) return false;
  const ratio = verdict.scaleErrorRatio;
  if (!(ratio > 0) || verdict.uncertaintyFraction > GRAVITY_CORRECTION_MAX_UNCERTAINTY) return false;
  if (Math.abs(ratio - 1) <= GRAVITY_CORRECTION_MIN_ERROR) return false;
  for (const rep of reps) {
    rep.uncorrectedJumpHeightCm = rep.jumpHeightCm;
    rep.netRiseCm = Math.round((rep.netRiseCm / ratio) * 10) / 10;
    rep.peakHeightCm = Math.round((rep.peakHeightCm / ratio) * 10) / 10;
    if (rep.horizontalDistanceCm != null) rep.horizontalDistanceCm = Math.round((rep.horizontalDistanceCm / ratio) * 10) / 10;
    if (rep.boxClearanceCm != null) rep.boxClearanceCm = Math.round((rep.boxClearanceCm / ratio) * 10) / 10;
    if (rep.countermovement) rep.countermovement = scaleCountermovement(rep.countermovement, ratio);
    const t = rep.flightSeconds;
    if (t > 0) {
      const v0 = (rep.netRiseCm / 100 + (GRAVITY_MPS2 * t * t) / 2) / t;
      rep.jumpHeightCm = Math.round(Math.max(0, (v0 * v0) / (2 * GRAVITY_MPS2)) * 1000) / 10;
      rep.takeoffVelocityMps = Math.round(Math.max(0, v0) * 100) / 100;
    }
  }
  return true;
}

/** The best read a trace supports when no clean rep was found. See the RULE #1 note at the
 *  call site. Standing height is the median of the first settle window; the peak is the highest
 *  the ankle rose above it; the flight is the run of samples around that peak that sit more
 *  than the trigger above standing. Null only when there is no trace at all. */
export function bestEffortJump(
  rawPoints: TrackedPoint[],
  ySmoothed: number[],
  triggerM: number,
  settleFrames: number,
): JumpRep | null {
  if (ySmoothed.length < 2 || rawPoints.length !== ySmoothed.length) return null;
  const window = ySmoothed.slice(0, Math.max(1, Math.min(settleFrames, ySmoothed.length)));
  const sorted = [...window].sort((a, b) => a - b);
  const standing = sorted[Math.floor(sorted.length / 2)];
  let peakIdx = 0;
  for (let i = 1; i < ySmoothed.length; i++) if (ySmoothed[i] < ySmoothed[peakIdx]) peakIdx = i;
  const peakHeightM = Math.max(0, standing - ySmoothed[peakIdx]);
  let start = peakIdx;
  while (start > 0 && standing - ySmoothed[start - 1] >= triggerM) start--;
  let end = peakIdx;
  while (end < ySmoothed.length - 1 && standing - ySmoothed[end + 1] >= triggerM) end++;
  const takeoffIdx = Math.max(0, start - 1);
  const landingIdx = Math.min(ySmoothed.length - 1, end + 1);
  const takeoffT = rawPoints[takeoffIdx].t;
  const landingT = rawPoints[landingIdx].t;
  const flightSeconds = Math.max(0, (landingT - takeoffT) / 1000);
  const after = ySmoothed.slice(landingIdx, Math.min(ySmoothed.length, landingIdx + settleFrames));
  const afterSorted = [...after].sort((a, b) => a - b);
  const landingY = afterSorted.length ? afterSorted[Math.floor(afterSorted.length / 2)] : standing;
  const netRiseM = standing - landingY;
  let jumpHeightCm = peakHeightM * 100;
  let takeoffVelocityMps: number | undefined;
  if (flightSeconds > 0 && flightSeconds <= MAX_FLIGHT_SECONDS) {
    const v0 = (netRiseM + (GRAVITY_MPS2 * flightSeconds * flightSeconds) / 2) / flightSeconds;
    if (v0 > 0) {
      jumpHeightCm = ((v0 * v0) / (2 * GRAVITY_MPS2)) * 100;
      takeoffVelocityMps = Math.round(v0 * 100) / 100;
    }
  }
  const horizontalCm = Math.abs(rawPoints[landingIdx].x - rawPoints[takeoffIdx].x) * 100;
  return {
    repNumber: 1,
    flightSeconds: Math.round(flightSeconds * 1000) / 1000,
    netRiseCm: Math.round(netRiseM * 1000) / 10,
    jumpHeightCm: Math.round(jumpHeightCm * 10) / 10,
    takeoffVelocityMps,
    peakHeightCm: Math.round(peakHeightM * 1000) / 10,
    horizontalDistanceCm: horizontalCm >= 5 ? Math.round(horizontalCm * 10) / 10 : null,
    groundContactSeconds: null,
    likelyTrackingGlitch: true,
    takeoffT,
    landingT,
    boxClearanceCm: null,
    bestEffort: true,
  };
}
