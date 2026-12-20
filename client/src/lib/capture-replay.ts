// Re-running the metrics stage over a capture that already happened.
//
// Every threshold in this pipeline is a number somebody picked. The rep-amplitude floor, the
// phantom-phase ratio, the trust deductions, the range-of-motion bounds -- all of them were
// reasoned about and none of them were measured, because measuring one means re-running the
// analysis over real captures and seeing what changes. There was no way to do that: analysis
// only ever ran once, live, on a phone, against footage that was then discarded.
//
// Sets already store their own bar-path trace. That trace is the input to everything downstream
// of tracking -- segmentation, rep counting, velocity, range of motion, trust -- so replaying it
// exercises the half of the pipeline where the thresholds actually live, with no device, no
// camera and no video.
//
// Deliberately NOT a replay of the tracking stage. Turning frames into a trace involves the
// implement trackers, the CoreML detector and Vision itself, none of which run outside the app,
// and pretending otherwise would produce a harness that tests a reimplementation rather than the
// thing that shipped.
import {
  chooseBarTrack,
  summarizeTrackedSet,
  toScaleFreeMetrics,
  type BarTrackChoice,
  normalizeTraceScale,
  type FirstPhaseHint,
  type PathTracePoint,
  type RepMetrics,
  type TrackedPoint,
} from "./bar-tracking";
import { firstMoveForExercise, romBucketForExercise } from "./exercise-camera-profile";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { summarizeJumpSet, type JumpSetMetrics } from "./jump-tracking";
import { chooseJointPairTrack, type JointPairChoice } from "./one-clear-side";
import {
  implausibleRangeOfMotion,
  implausibleBarPathDeviation,
  traceSpanAlongLift,
} from "./bar-tracking";

/** One stored set, as much of it as a replay needs. Shaped to match what the set row already
 * holds so an export needs no transformation. */
export type StoredCapture = {
  /** For the report only, so a surprising row can be found again. */
  setId?: number | string;
  exerciseName: string;
  heightIn?: number | null;
  loadKg?: number | null;
  /** What the athlete said they did, for comparison against what the analysis found. */
  loggedReps?: number | null;
  /** Which pipeline produced this trace, and the reason a replay cannot guess.
   *
   * Jump mode stores its ankle-height trace in `barPathTrace` rather than adding a second trace
   * column, so a jump capture and a barbell capture are the same shape and nothing in the points
   * themselves distinguishes them. Without this the barbell model runs over both, and a box jump
   * comes back reporting a peak BAR velocity for a movement with no bar, a range of motion that
   * is really an ankle excursion, and a velocity loss computed across jumps.
   *
   * Optional, because exports written before it existed do not carry it. Absent means "assume
   * barbell", which is what the harness did for its whole life -- wrong for jumps, and no more
   * wrong than it already was. */
  trackingLevel?: string | null;
  barPathTrace: PathTracePoint[];
  /** The export carries the take's diagnostics; the replay reads the two calibration inputs
   *  the device used (movement axis, position scale correction) so it runs the same maths. */
  trackingDiagnostics?: {
    calibration?: {
      movementAxis?: { x: number; y: number } | null;
      positionScaleCorrection?: number | null;
    } | null;
  } | null;
};

/** Jump mode is its own pipeline end to end -- see jump-tracking.ts. Nothing it produces is
 * comparable to a barbell metric, so the two are never mixed in one result. */
export function isJumpCapture(capture: StoredCapture): boolean {
  return capture.trackingLevel === "jump";
}

export type ReplayResult = {
  setId?: number | string;
  exerciseName: string;
  /** Null when the trace was too short or held no detectable rep -- and ALSO null for a jump
   * capture, which has no barbell metrics to report. Read `jumpMetrics` for those. */
  metrics: RepMetrics | null;
  /** Set only for a jump capture, from the same summarizeJumpSet the app itself runs. */
  jumpMetrics: JumpSetMetrics | null;
  repCount: number;
  loggedReps: number | null;
  /** Positive when the analysis found more reps than the athlete logged. */
  repCountError: number | null;
  romProblem: string | null;
  /** Per rep, the fraction of its trace points NOT measured from both hands (carried lone hand,
   *  bare hand, equipment, interpolation), and how many were side-flipped -- from the `s` tag
   *  the device writes on every point since 2026-09-29. Null for an older trace with no tags.
   *  This is the number the per-rep spread against the sensor is to be read beside. */
  repSources: { repNumber: number; inferredFraction: number; sideFlips: number; points: number }[] | null;
  /** Which track overwatch read the set from (chooseBarTrack). Absent on a jump. */
  barTrack?: BarTrackChoice;
  /** Which ankle a jump was read from (chooseJointPairTrack); absent without a per-ankle record. */
  jointPairTrack?: JointPairChoice;
};

function repSourcesFor(trace: PathTracePoint[], reps: { repNumber: number; startT: number; endT: number }[]) {
  if (!trace.some((p) => p.s != null)) return null;
  return reps.map((r) => {
    const inRep = trace.filter((p) => p.t >= r.startT && p.t <= r.endT);
    const inferred = inRep.filter((p) => p.s != null && p.s !== "b" && p.s !== "s").length;
    const sideFlips = inRep.filter((p) => p.s === "f").length;
    return {
      repNumber: r.repNumber,
      inferredFraction: inRep.length > 0 ? Math.round((inferred / inRep.length) * 100) / 100 : 0,
      sideFlips,
      points: inRep.length,
    };
  });
}

/** A stored trace carries no confidence per point (it is the smoothed output, not the raw
 * reading), so replay assumes full confidence. That makes the replay slightly more permissive
 * than the live run, which is the safe direction: it will not invent a rejection the live
 * pipeline did not make.
 *
 * The units matter and are easy to get wrong. `buildPathTrace` stores the trace in CENTIMETRES
 * relative to the first point, because that is what the on-screen path drawing wants.
 * Everything downstream of tracking -- `summarizeTrackedSet` and every threshold it reads --
 * works in METRES, because that is what Vision hands over. Feeding the stored numbers back in
 * unconverted multiplies every distance by 100, which clears the rep-amplitude floor on noise
 * and reports a squat with several metres of range of motion. Divide on the way back in. */
const TRACE_CM_PER_METRE = 100;

/** A stored trace is already in world coordinates, so its y is the vertical. The live path
 * measures this axis from the two ends of the bar; a replay has only the averaged point, so it
 * supplies the vertical, which is the honest answer for every lift this harness replays.
 *
 * THE IDENTITY, SINCE 2026-11-05. worldLandmarks are y-DOWN: vision-body-landmarks.ts flips
 * Vision's own bottom-up normalized y on the way in, so a larger y is LOWER and the concentric of
 * a squat or a press makes y decrease. Until 2026-11-05 this was { x: 0, y: -1 }, which flipped an
 * axis-less trace so that y grew UPWARD before summarizeTrackedSet read it -- and that flip was
 * compensating for the direction rule in summarizeTrackedSet reading the polarity backwards (it
 * called a RISE in y the bar going up). The two wrongs made the harness right on an axis-less
 * trace and the phone wrong on every take: the device projects on IMAGE_VERTICAL_AXIS, the
 * identity, and so reported the lowering as the lift from 2026-09-30 to 2026-11-05. The rule is
 * fixed at its source (see the "A LARGER y IS LOWER" comment in bar-tracking.ts), so the harness
 * hands the summariser the trace exactly as the phone does: no rotation, no flip, one convention.
 * Getting this backwards does not fail loudly -- it silently swaps every concentric with its
 * eccentric, so mean velocity, velocity loss, EAI and power all come back as the other half of
 * the rep -- which is why the-concentric-is-the-way-up.test.ts drives a synthetic trace through
 * the real pipeline with the phone's own axis and pins which half comes back. */
const VERTICAL_AXIS = { x: 0, y: 1 };
/** Identity for a trace the device already rotated -- see the call site. The same vector as
 * VERTICAL_AXIS since 2026-11-05, kept as its own name because the two answer different questions
 * (a trace that carries its axis was rotated on the device; one that does not was not). */
const STORED_TRACE_ALONG_AXIS = { x: 0, y: 1 };

function toTrackedPoints(trace: PathTracePoint[]): TrackedPoint[] {
  return trace.map((p) => ({
    t: p.t,
    x: p.x / TRACE_CM_PER_METRE,
    y: p.y / TRACE_CM_PER_METRE,
    z: 0,
    // The device's own per-point confidence when the trace carries it (2026-09-28 on); 1 for
    // older traces, which is what the harness always assumed and why it could not match the
    // device on a take whose low-confidence samples the device had filtered.
    confidence: p.c ?? 1,
    // Which branch built the point and the plate's own centre, so the replay can read the set
    // from the plate's track exactly as the phone does (chooseBarTrack). summarizeTrackedSet
    // reads neither.
    ...(p.s ? { source: p.s } : {}),
    ...(p.py != null ? { equipmentRawY: p.py / TRACE_CM_PER_METRE } : {}),
    ...(p.pe != null ? { equipmentEdge: p.pe / TRACE_CM_PER_METRE } : {}),
    // Each wrist on its own (2026-12-18), so the replay can read a one-clear-side set as the phone does.
    ...(p.ly != null ? { leftY: p.ly / TRACE_CM_PER_METRE } : {}),
    ...(p.ry != null ? { rightY: p.ry / TRACE_CM_PER_METRE } : {}),
  }));
}

export function replayCapture(capture: StoredCapture): ReplayResult {
  const points = toTrackedPoints(capture.barPathTrace);

  // A jump goes through its own pipeline, and running the barbell one over it does not produce a
  // worse number -- it produces a number of a different KIND, presented in the same fields. Peak
  // "bar" velocity on a movement with no bar, a range of motion that is really an ankle
  // excursion, a velocity loss computed across jumps. Every one of those reads as a normal
  // metric and none of them is one.
  // AND A JUMP REPLAY IS MUCH WEAKER THAN A BARBELL ONE, which is worth knowing before anyone
  // calibrates a jump threshold against this harness the way the barbell thresholds now are.
  //
  // The reason is the sample rate. Recording is pinned to 60fps, use-av-body-tracking.ts's
  // ANALYSIS_SAMPLE_STRIDE halves it, and the pose stage therefore runs near 30Hz.
  //
  // Traces captured before buildPathTrace's cap was raised are decimated far below that, and the
  // stored corpus that every threshold in this session was calibrated against is all of them:
  // 15Hz on a 20s clip, 10Hz on a 28s one, 7Hz on the longest. The giveaway is that the rate
  // tracks clip LENGTH and nothing about the capture -- two back squats from one session store
  // samples at exactly 67ms and exactly 100ms, and their durations are 20.3s and 27.5s, which is
  // precisely the stride the old floor(n/200) picked for each.
  //
  // A trace stored since the cap was raised keeps its full ~30Hz, so a replay of one is a fair
  // reproduction of what the app did. A replay of an older trace is not, and is the weaker
  // evidence of the two wherever the thresholds here get revisited.
  //
  // Most barbell metrics survive that. Range of motion is a position difference and mean velocity
  // is an average, and neither cares much about the samples in between. Jump height does not
  // survive it: it is v^2/(2g) off the takeoff velocity -- one instantaneous reading, during a
  // takeoff lasting about 0.15s, SQUARED. At 10Hz that takeoff is one or two samples, and
  // whatever error that leaves is doubled by the square.
  //
  // Replaying the corpus shows it: five box jumps by one athlete come back at 63, 64, 77, 87 and
  // 178cm. The last is a seventy-inch vertical. Treat a replayed jump height as evidence the
  // pipeline RAN, not as a measurement.
  if (isJumpCapture(capture)) {
    // One clear ankle (2026-12-18): read as the phone does, from the ankle it saw clearly when
    // the two-ankle jumps are uneven. A trace without the per-ankle record (ly/ry) is unchanged.
    const ankleTrack = chooseJointPairTrack(
      points,
      summarizeJumpSet(points, capture.heightIn),
      (pts) => summarizeJumpSet(pts, capture.heightIn),
      (m) => m.repBreakdown.map((r) => r.peakHeightCm),
      "ankles",
      capture.loggedReps ?? null,
    );
    const jumpMetrics = ankleTrack.metrics;
    const jumpReps = jumpMetrics?.repBreakdown.length ?? 0;
    const jumpLogged = capture.loggedReps ?? null;
    return {
      setId: capture.setId,
      exerciseName: capture.exerciseName,
      metrics: null,
      jumpMetrics,
      repCount: jumpReps,
      loggedReps: jumpLogged,
      repCountError: jumpLogged != null ? jumpReps - jumpLogged : null,
      repSources: null,
      // Both plausibility gates are anthropometric limits on a BAR's travel. A jump has its own
      // outlier check inside summarizeJumpSet, so there is nothing honest to say here.
      romProblem: null,
      ...(ankleTrack.choice ? { jointPairTrack: ankleTrack.choice } : {}),
    };
  }

  const hint: FirstPhaseHint = firstMoveForExercise(capture.exerciseName);
  const calibration = capture.trackingDiagnostics?.calibration ?? null;
  const summarize = (pts: TrackedPoint[]) => summarizeTrackedSet(
    pts,
    capture.loadKg ?? undefined,
    capture.heightIn ?? undefined,
    hint,
    // No rejection events survive into a stored trace; the scale correction does, since
    // 2026-09-28, in the calibration diagnostics.
    [],
    calibration?.positionScaleCorrection ?? 1,
    false,
    // THE LAST TWO ARGUMENTS DECIDE WHICH HALF OF A REP IS THE LIFT, and leaving them off is not
    // a small omission. Without them summarizeTrackedSet cannot know which way is up, so it falls
    // back to "whichever of two adjacent phases is faster is the concentric" -- and measured
    // against this corpus that heuristic is a coin flip: the DESCENT is faster on 10 of 20 real
    // barbell sets, and where the ascent wins it is usually by under 10%, which is noise.
    //
    // The live path does not rely on it. It passes the movement's range-of-motion kind and an
    // axis measured from the bar itself, so direction is known rather than inferred. A replay
    // that omits both is therefore not reproducing the app -- it is exercising a fallback the app
    // only reaches when the bar pair never held -- and every concentric-derived number it
    // produces (mean velocity, velocity loss, EAI, power) is decided by that tiebreak.
    //
    // A stored trace can supply the axis honestly: buildPathTrace writes world coordinates, so
    // its y IS the vertical, and the movement's own kind comes from the exercise name.
    romBucketForExercise(capture.exerciseName),
    // A STORED TRACE IS ALREADY IN THE MOVEMENT FRAME. summarizeTrackedSet rotates the points
    // onto the movement axis before buildPathTrace writes them (y is travel along the axis, x is
    // drift across it), so the axis the device measured has ALREADY been applied to what the
    // export carries. Passing it here again rotated the trace twice; on the near-vertical axes
    // of sets 5-7 that was within rounding, on set 8 (axis 78 degrees from vertical) it happened
    // to undo the device's own wrong rotation and the harness reported ten good reps for a take
    // the phone had scored at 2.03 m/s. A replay has to reproduce the device, so a trace that
    // carries its axis is replayed along its own y. An older export with no axis is from before
    // the rotation existed and keeps the harness's vertical guess.
    calibration?.movementAxis ? STORED_TRACE_ALONG_AXIS : VERTICAL_AXIS,
    // The reps the athlete logged, as the device has them from the set's prescription: the
    // segmenter chooses between its own candidate gates by it (segmentPhasesRelative).
    capture.loggedReps ?? null,
    // THIS LIFT'S OWN NUMBERS, resolved exactly as av-bar-tracker-dialog.tsx resolves them. Until
    // 2026-10-29 the harness passed nothing here and summarizeTrackedSet fell back to the shared
    // record, so a replay could never see a FITTED_OVERRIDES entry -- the first one (the
    // Romanian Deadlift's peak-to-mean cap) replayed as if it did not exist. A harness that
    // reproduces the device has to hand the summariser what the device hands it.
    cameraTunablesFor(capture.exerciseName, romBucketForExercise(capture.exerciseName)),
  );
  // Overwatch reads the set from the plate's own track when the hands' track missed the logged
  // count and the plate's met it with reps more alike -- the phone's own rule (chooseBarTrack).
  const { metrics, choice: barTrack } = chooseBarTrack(points, capture.loggedReps ?? null, summarize);
  const repCount = metrics?.repBreakdown.length ?? 0;
  const loggedReps = capture.loggedReps ?? null;
  return {
    setId: capture.setId,
    exerciseName: capture.exerciseName,
    metrics,
    jumpMetrics: null,
    repCount,
    loggedReps,
    repCountError: loggedReps != null ? repCount - loggedReps : null,
    repSources: metrics ? repSourcesFor(capture.barPathTrace, metrics.repBreakdown) : null,
    barTrack,
    // Either way of showing the same wrong scale. Reported under one field because the caller's
    // question is "can this take's numbers be trusted", not "which check objected".
    romProblem: metrics
      ? (implausibleRangeOfMotion(
          metrics.romCm,
          capture.heightIn,
          romBucketForExercise(capture.exerciseName),
          // Already centimetres -- a stored trace is written in them.
          traceSpanAlongLift(capture.barPathTrace),
        ) ??
        implausibleBarPathDeviation(
          metrics.barPathDeviationCm,
          capture.heightIn,
          romBucketForExercise(capture.exerciseName),
        ))
      : null,
  };
}

/** The same capture analysed as if no real-world scale had been established.
 *
 * Useful on its own: it answers "what would this set have reported under the scale-free path"
 * for a set that DID calibrate, which is the only way to check that path against a take whose
 * true numbers are known. */
export function replayCaptureScaleFree(capture: StoredCapture) {
  const points = normalizeTraceScale(toTrackedPoints(capture.barPathTrace));
  const metrics = summarizeTrackedSet(
    points,
    undefined,
    undefined,
    firstMoveForExercise(capture.exerciseName),
    [],
    1,
    true,
    null,
    null,
    null,
    cameraTunablesFor(capture.exerciseName, romBucketForExercise(capture.exerciseName)),
  );
  return metrics ? toScaleFreeMetrics(metrics) : null;
}

export type ReplaySummary = {
  captureCount: number;
  analysed: number;
  /** Captures where the analysis found a different number of reps than the athlete logged. */
  repCountMismatches: number;
  /** Captures whose range of motion is physically impossible for the athlete's height. */
  implausibleScale: number;
  /** Mean absolute rep-count error, over the captures that logged a rep count. */
  meanAbsRepError: number | null;
  results: ReplayResult[];
};

/** Replay a batch and summarise it.
 *
 * The counts are the point. A threshold change that fixes one set and breaks four is invisible
 * one set at a time, and obvious here. */
export function replayAll(captures: StoredCapture[]): ReplaySummary {
  const results = captures.map(replayCapture);
  const withLogged = results.filter((r) => r.repCountError != null);
  const meanAbsRepError =
    withLogged.length > 0
      ? Math.round(
          (withLogged.reduce((a, r) => a + Math.abs(r.repCountError!), 0) / withLogged.length) * 100,
        ) / 100
      : null;
  return {
    captureCount: captures.length,
    analysed: results.filter((r) => r.metrics != null).length,
    repCountMismatches: withLogged.filter((r) => r.repCountError !== 0).length,
    implausibleScale: results.filter((r) => r.romProblem != null).length,
    meanAbsRepError,
    results,
  };
}
