import type { DetectorTeaching } from "./detector-teaching";
import type { DepthThroughTakeRecord } from "./depth-through-take";
import type { SecondSkeletonRunReport } from "./second-skeleton-runner";
import type { ThirdSkeletonReport } from "./third-skeleton";
import { measureFrameSampling, measureTraceSampling, type TraceSampling } from "./trace-sampling";
import type { PoseFrame as NativePoseFrame, AvMultiCamReport } from "@/lib/native-av-preview";
import { estimateImplementDiameterM, isPlausibleMedBallSize } from "@/lib/pose-tracking";
import type { CaptureObjectSystem } from "@shared/capture-object-system";
import { isPackedOverwatchFrameLog, packOverwatchFrameLog, type StoredOverwatchFrameLog } from "@shared/overwatch-learning";

// Client-side mirror of trackingDiagnosticsSchema in shared/schema.ts -- kept in sync by hand,
// same pattern CaptureDeviceInfo (native-av-preview.ts) already uses rather than importing the
// zod schema's inferred type into every tracker dialog.
export type TrackingOutcome =
  | "tracked"
  | "empty_calibration_failed"
  | "empty_no_clean_read"
  // Calibration reported success but produced a physically impossible result -- see
  // implausibleRangeOfMotion in bar-tracking.ts. Distinct from empty_calibration_failed:
  // there, nothing calibrated; here, something did and was wrong, which is the more
  // dangerous case because it is the one that used to publish confident nonsense.
  | "empty_implausible_scale"
  // Not empty at all: no real-world scale could be established, so the metres, the metres per
  // second and the watts are withheld, but the times and ratios that never needed a scale are
  // saved. Distinct from empty_calibration_failed, which is the same cause with nothing kept.
  | "scale_free_only"
  // Fully scaled metrics, saved, with a warning attached. Calibration succeeded but a
  // plausibility check on the result is unhappy (see implausibleBarPathDeviation). THE CAMERA
  // NEVER REJECTS A TAKE -- this outcome is what "accept it wrong and say what it is" looks
  // like: the numbers are written, the caveat says not to trust them, and they can be
  // calibrated later against a bar sensor. A refusal leaves nothing to calibrate.
  | "scale_suspect";

export type ScaleFreeSummary = {
  repCount: number;
  concentricSeconds: number;
  eccentricSeconds: number | null;
  velocityLossPercent: number | null;
  barPathDriftPercentOfRom: number | null;
  reps: {
    repNumber: number;
    concentricSeconds: number;
    eccentricSeconds: number | null;
    timeToPeakVelocitySeconds: number | null;
    relativePeakVelocity: number;
    depthDeg?: number | null;
  }[];
};

export type ReferenceObjectRead = {
  label: string;
  medianWidthPx: number;
  medianHeightPx: number;
  /** Wider over taller. A bumper plate should sit near 1; a long thin box is a bar or a rail. */
  aspectRatio: number;
  medianCenterXNorm: number;
  medianCenterYNorm: number;
  minConfidence: number;
  maxConfidence: number;
  samples: number;
  /** The mean confidence of the detector's implement boxes across the WHOLE take, unfiltered --
   *  what `coreMlBoxUncertaintyForConfidence` was given, and the same quantity
   *  `objectDetection.avgCoreMlConfidence` reports. minConfidence/maxConfidence describe only the
   *  frames the median kept and cannot answer this: every take in the corpus but one reports a
   *  maxConfidence of 1.0. */
  meanCoreMlConfidence?: number | null;
  /** The box-size uncertainty this take's plate actually stated, after the confidence floor. The
   *  blend weights by 1/sigma^2, so this is the number that decides how much of a take's scale
   *  the plate carries -- it was the pooled constant for everyone before 2026-10-31 and is now a
   *  fact about the take. */
  boxUncertaintyFraction?: number;
};

export type TraceDiagnostics = {
  points: number;
  repsFound: number | null;
  /** Frames that produced a usable bar point, and the two ways a frame produces none: neither
   *  hand was seen at all, or a hand WAS seen and was thrown out for moving impossibly fast.
   *  Those two look identical in an empty trace and mean opposite things -- one is framing, the
   *  other is the filter. */
  framesUsable?: number;
  framesNoWristOrImplement?: number;
  /** Hand readings taken from a wrist under MIN_VISIBILITY (see lowVisibilityWristConfidence). */
  wristsBelowVisibilityFloor?: number;
  framesVelocityRejected?: number;
  velocityRejections: number;
  /** Reps whose instantaneous peak was unusable and bounded by the rep's own mean -- see
   *  MAX_PEAK_TO_MEAN_RATIO in bar-tracking.ts. */
  repPeaksFlooredToMean?: number;
  repPeaksCappedToMeanRatio?: number;
  /** Reps kept in the breakdown and left out of the set's aggregates for a hole in their own
   *  trace -- see bar-tracking.ts SAMPLE_STARVED_GAP_MULTIPLE. */
  repsSampleStarved?: number;
  /** Trace excursions that came back faster than a body can move, repaired before the reps
   *  were read -- see bar-tracking.ts repairExcursionsThatComeBack. */
  excursionsRepaired?: number;
  excursionFramesRepaired?: number;
  spikeFramesRepaired?: number;
  /** The gate on the COMBINED bar point, separate from the per-side one above. */
  combinedVelocityRejections?: number;
  /** Which branch of barPointFromSides built each point -- see its call site. */
  barPointFromBothHands?: number;
  barPointFromLoneHandCarried?: number;
  barPointFromBareLoneHand?: number;
  /** Frames the detector's bar or plate box filled after the hands produced nothing usable,
   *  and the ones it offered that the speed gate refused -- see equipment-bar-point.ts. */
  barPointFromEquipment?: number;
  barPointFromEquipmentRejected?: number;
  /** Frames where an earned plate or bar placed the point in place of wrists seen under the
   *  shared visibility floor -- equipment-bar-point.ts chooseBarPoint. */
  barPointFromEquipmentOverWeakHands?: number;
  /** Frames where an earned plate that was riding the bar placed the point over strongly seen
   *  hands that disagreed with it by more than this lift's line (2026-12-14). */
  barPointFromEquipmentOverDisputedHands?: number;
  /** Which track overwatch read the set from (chooseBarTrack in bar-tracking.ts). */
  barTrack?: import("./bar-tracking").BarTrackChoice;
  /** The two checks on the hands of a two-handed bar lift, counted on every take whether or not
   *  this lift acts on them (a line of 0 = counted only). arm-length-watch.ts and PlateRiding. */
  handChecks?: {
    armLengthLine: number;
    armLengthUsualRatio: number | null;
    wristsSuspectByArmLength: { left: number; right: number };
    wristsRefusedByArmLength: number;
    plateDisputeLineGrips: number;
    framesHandsDisputedByRidingPlate: number;
  };
  /** Bar-on-back lifts take their position from the shoulder midpoint -- see bar-on-back.ts. */
  barPointFromShoulders?: number;
  barWitness?: "shoulders" | "hands";
  /** A UNILATERAL lift's point is the working hand alone -- see workingHandForUnilateral. Which
   *  hand that was (null: the take could not say, and the midpoint rule ran), and how many
   *  points it built. Absent on a bilateral lift. */
  unilateralWorkingHand?: "left" | "right" | null;
  barPointFromWorkingHand?: number;
  /** One-arm lifts: frames the motion tracker filled through its learned offset, the frames that
   *  taught it, and the offset's wander as a share of shoulder breadth (working-hand-point.ts). */
  barPointFromImplementOffset?: number;
  implementOffsetFrames?: number;
  implementOffsetSpread?: number | null;
  /** The side the athlete filmed, as the set row declares it (shared/unilateral-sides.ts), and
   *  whether the hand the take MEASURED as working disagrees with it. The measurement wins the
   *  point; the disagreement is recorded, because a Vision left/right swap and a mis-tapped side
   *  both exist and neither is a reason to refuse the take. */
  declaredSide?: "left" | "right" | null;
  workingHandDisagreesWithDeclaredSide?: boolean;
  /** Which class earned the vote, how many frames it agreed with the hands on, and how far
   *  that agreement wandered (median absolute deviation, in grip widths). The spread is what
   *  decides whether the equipment may vote at all, so the threshold can be revised from it. */
  equipmentVoteLabel?: "barbell" | "plate" | null;
  equipmentAgreementFrames?: number;
  equipmentOffsetSpreadGrips?: number | null;
  /** Lone-hand frames where continuity overruled Vision's left/right label. */
  barPointSideFlipped?: number;
  /** Whether this take's torso held still, and so whether its stillness was usable as a
   *  reference at all -- see torsoWasAtRest. */
  torsoStillThisTake?: boolean;
  torsoJumpRejections?: number;
  /** The measured spread that decided it, so the threshold can be revised from takes. */
  torsoSpreadGrips?: number | null;
  /** The longest run of frames the torso spent half a grip from its usual spot -- the number
   *  that says a squat is a squat. See torsoLongestExcursionFrames. */
  torsoLongestExcursionFrames?: number | null;
  largestGapSeconds: number | null;
};

/** Mirror of AvObjectLockTelemetry from the native bridge -- see native-av-preview.ts and
 * AvBodyTrackingPlugin.swift. Restated here rather than re-exported because this is the shape
 * that goes into the database, and shared/schema.ts's trackingDiagnosticsSchema has to declare
 * every field of it or zod strips it silently on insert (this has happened twice; see
 * shared/tracking-diagnostics-roundtrip.test.ts). */
export type ObjectLockDiagnostics = {
  framesTracked: number;
  framesLockHeld: number;
  freshDetections: number;
  /** Aimed by the object's own last box rather than by this frame's wrist. */
  freshDetectionsSeededOnLastBox?: number;
  breaksLowConfidence: number;
  /** Why the lock broke the frame after it was found: Vision's tracker threw, returned nothing,
   *  or returned this mean confidence (2026-12-07). All three are counted in breaksLowConfidence. */
  breaksTrackerError?: number;
  breaksNoObservation?: number;
  /** Locks started this take, and what Vision said the first time a tracker threw. */
  trackersStarted?: number;
  firstTrackerError?: string | null;
  meanConfidenceAtBreak?: number | null;
  breaksImplausibleJump: number;
  breaksTrajectoryDisagreement: number;
  breaksWristGate: number;
  reclassifyConfirmations: number;
  reclassifyCorrections: number;
  candidatesRejectedByWristGate: number;
  framesBodySuspect: number;
  /** Of framesBodySuspect, frames where the held lock's box was still reported, unjudged (2026-12-22). */
  framesReportedUnjudged?: number;
  // Added 2026-09-20 with the overwatch fixes: a lock that stopped moving while the hands moved
  // (or vice versa), candidates thrown out for being too small or clipped by the frame edge, and
  // frames the camera repeated verbatim. Required so zero and "never reported" stay different.
  breaksMotionDisagreement: number;
  candidatesRejectedBySize: number;
  // See freshDetection in AvBodyTrackingPlugin.swift. What the model offered, what the class
  // filter and the confidence floor threw away, and how often nothing cleared the bar so the
  // best weak candidate was taken instead. Added 2026-09-23 after a take where the only thing
  // the telemetry could say was "1 candidate refused" across 673 frames.
  candidatesSeenOfClass?: number;
  candidatesOtherClass?: number;
  candidatesRejectedByConfidence?: number;
  bestCandidateConfidence?: number;
  lowConfidenceAccepts?: number;

  searchesSkippedForCadence?: number;
  fullFrameSearches?: number;
  framesFrozen: number;
  maxAcceptedDistanceInYardsticks?: number;
  yardstickSource?: string;
  /** What overwatch measured per box this take (AvOverwatchFrameLog), learned from between takes.
   *  The phone hands over plain lists; the saved record holds them packed (lockForTheRecord). */
  frames?: StoredOverwatchFrameLog;
};

/** The object lock's record as it is saved: the same counts, with the per-box log packed. Every
 *  box is kept (shared/overwatch-learning.ts says how); only the spelling is shorter. */
export function lockForTheRecord(lock: ObjectLockDiagnostics | null | undefined): ObjectLockDiagnostics | null {
  if (!lock) return null;
  if (!lock.frames || isPackedOverwatchFrameLog(lock.frames)) return lock;
  return { ...lock, frames: packOverwatchFrameLog(lock.frames) };
}

export type TrackingDiagnostics = {
  outcome: TrackingOutcome;
  /** HOW WELL THE CAMERA SAMPLED THIS TAKE, measured identically for every capture mode from the
   *  timestamps the trace already carries -- see trace-sampling.ts. Null for a trace too short to
   *  have a cadence. Measured; gates nothing (Rule #1). */
  sampling?: TraceSampling | null;
  /** WHAT THE OBJECT SYSTEM WAS, declared by the tracker rather than inferred from an absent
   *  key -- see shared/capture-object-system.ts. Rule #5 asks every mode to name the object it
   *  expects or record explicitly that it has none; four modes have answered by silence since
   *  they were written, and silence and a broken detector look identical in an export.
   *  Declared; gates nothing (Rule #1). */
  objectSystem?: CaptureObjectSystem | null;
  /** A SPRINT FILMED FROM THE FINISH LINE (sprint-finish-view.ts): how sure the start was, how
   *  wide it could be, how big the athlete was to read, how long they held the set, and any part
   *  it could not find. Recorded beside the time; gates nothing (Rule #1). */
  sprintFinishView?: {
    startConfidence: number;
    startUncertaintySeconds: number | null;
    startTorsoPx: number | null;
    setHoldSeconds: number;
    notes: string[];
  } | null;
  // Present only on a "scale_free_only" capture. Lives here rather than in repBreakdown because
  // that type's velocity fields are non-null and read by every chart downstream; widening them
  // to carry a null for this one case would push the question onto all of them.
  scaleFree?: ScaleFreeSummary | null;
  message: string | null;
  recording: {
    frameCount: number;
    trackedFrameCount: number;
    elapsedSeconds: number;
    // What the recorded asset's own metadata says its total length is, and what the native
    // AVAssetReader's read loop actually stopped on -- see AvBodyTrackingPlugin.swift's own
    // comment on this same pair. Optional (not every recordingStats a caller has lying around
    // predates this existing, e.g. anything computed before this field shipped) -- a report
    // rendering this just omits the comparison rather than showing "undefined."
    assetDurationSeconds?: number;
    readerStatus?: string;
    readerErrorMessage?: string;
    /** The file read was interrupted (the app left the screen) and picked up again this many times. */
    readerResumes?: number;
    readerSecondsWaitingForForeground?: number;
    /** The 0.5x-with-LiDAR test (AvMultiCamProbe). Records only. */
    multiCam?: AvMultiCamReport;
    /** What became of each depth frame in the floor scan at Record (the phone's own counts). */
    lidarFloorScanCounts?: Record<string, number>;
    /** Depth read through the whole take (depth-through-take.ts). Records only. */
    depthThroughTake?: DepthThroughTakeRecord;
    // See shared/schema.ts's trackingDiagnosticsSchema comment on this pair -- which of the
    // two feeders produced the trace, and what the live one dropped to stay out of the
    // recording's way.
    analysisPath?: string;
    liveDroppedFrames?: number;
    // Why the take is on the file path, and the numbers the live gate saw -- see
    // native-av-preview.ts's AvAnalysisResult.
    liveAttempted?: boolean;
    liveFallbackReason?: string;
    liveCoverage?: number;
    liveDropRate?: number;
    liveMissRate?: number;
    /** OVERWATCH'S OWN VERDICT, on every capture mode -- see shared/schema.ts. It judges every
     *  frame of every mode and always did; its numbers only ever rode inside `objectLock`, which
     *  is gated on the CoreML detector, so four modes ran it and discarded the answer. Measured;
     *  gates nothing. */
    overwatch?: {
      framesJudged?: number;
      framesFrozen?: number;
      framesFrozenByImage?: number;
      framesFrozenByLandmarks?: number;
      longestFrozenRun?: number;
      framesBodySuspect?: number;
      framesWithYardstick?: number;
      frozenLandmarkFrames?: number;
    };
    // WHAT THE COACH'S COPY ACTUALLY WROTE, as opposed to what it meant to.
    //
    // The 720p upload copy is encoded from the data-output feed while the athlete lifts, and
    // until 2026-10-07 it kept one DELIVERED frame in four -- a divisor fitted to the camera's
    // nominal 120fps, applied to a feed the capture had already thinned to about 30 by dropping
    // frames as late (which is what liveDropRate near 3.0 says). The stride landed twice and the
    // saved clip ran at 6.0fps, measured off a screen recording of the real player. Nothing in
    // any export described the saved FILE, only the analysis, so the question could not be asked
    // of a diagnostics download at all. These are that answer, and they gate nothing (Rule #1).
    videoAsset?: {
      framesDelivered?: number;
      framesAppended?: number;
      skippedForCadence?: number;
      // The encoder refusing a frame, which is the OTHER way the copy loses one.
      skippedNotReady?: number;
      targetFrameRate?: number;
      // What the file really runs at: appended frames over the span they cover. This is the
      // number to read against targetFrameRate.
      measuredFrameRate?: number;
      largestGapSeconds?: number;
      spanSeconds?: number;
    };
    // HOW THE PHONE WAS HELD. Median gravity read from CoreMotion over the recording: pitch is
    // positive when the lens tilts down toward the floor, roll is a sideways lean, both in
    // degrees from a phone held upright in portrait. Recorded, not yet corrected for -- the
    // 2026-09-28 squat's 19% scale error came with "camera was angled" on every rep and no
    // number for how angled. See docs/camera-tracking-notes.md.
    cameraPitchDeg?: number;
    cameraRollDeg?: number;
    cameraTiltSamples?: number;
    /** The level reading in full (AvBodyTrackingPlugin.swift, 2027-01-02): see native-av-preview.ts. */
    cameraTiltDetail?: Record<string, number>;
    visionFailureCount?: number;
    thermalState?: string;
    lowPowerModeEnabled?: boolean;
    freeDiskSpaceBytes?: number;
    maxInterFrameGapSeconds?: number;
    /** The largest hole in the TRACE (frames that produced a body), beside the sampler's own
     *  gap above -- the number the live gate protects the reps with. */
    maxTracedGapSeconds?: number;
    /** Per-wrist unseen time; see AvAnalysisResult.wristGaps in native-av-preview.ts. */
    wristGaps?: { left?: number; right?: number; either?: number; working?: number; workingSide?: string };
    bodiesInView?: { mostInOneFrame?: number; framesWithSeveral?: number; framesObjectNamedAthlete?: number; handoversByObject?: number; handoversByCentre?: number; body3DOfAnotherPerson?: number; handsOfAnotherPerson?: number; choices?: number[][]; afterTheTake?: { people?: number; framesWithSeveralPeople?: number; scores?: { handTravel?: number; atTheObjectShare?: number | null; frames?: number; followedByPhoneShare?: number; followsTheObject?: number | null; shouldersOverHands?: number | null }[]; framesSwapped?: number; framesLifterMissing?: number; changedThePerson?: boolean; handsAtTheBar?: number; decidedBy?: "hand_travel" | "under_the_bar"; paths?: number[][][] } | null };
    /** MediaPipe beside Apple's body tracker, 2026-12-06. See second-skeleton-runner.ts. */
    secondSkeleton?: SecondSkeletonRunReport;
    /** RTMPose, a third skeleton, 2026-12-18. Recorded only. See third-skeleton.ts. */
    thirdSkeleton?: ThirdSkeletonReport;
    plateReader?: import("./plate-reader-runner").PlateReaderReport;
    /** The detector's sure frames, marked for training, 2026-12-06. See detector-teaching.ts. */
    detectorTeaching?: DetectorTeaching;
    /** Overwatch's frame-by-frame rule on every native tracker (frame-handoff-native.ts). */
    frameHandoff?: import("./frame-handoff-read").HandoffDecision | null;
    // Box-jump-only -- see shared/schema.ts's trackingDiagnosticsSchema comment on this same
    // field for the full explanation of why it's separate from objectDetection below.
    // See shared/schema.ts's trackingDiagnosticsSchema for why each of these is here. All six
    // are produced natively on every take and were stripped on every insert until the schema
    // named them.
    handPoseElapsedSeconds?: number;
    body3DElapsedSeconds?: number;
    body3DFrameCount?: number;
    body3DAvailable?: boolean;
    captureFrameRate?: number;
    sampleStride?: number;
    boxTopNormalizedY?: number;
    /** Frames the box detector saw a box on, and what they read when too few to use. */
    boxTopCandidateFrames?: number;
    boxTopIfAdmitted?: number;
    /** True when an object class was asked for and the detector's model did not load. */
    objectDetectorUnavailable?: boolean;
  } | null;
  bodyPose: { framesTotal: number; framesWithBody: number; avgWristConfidence: number | null };
  objectDetection: {
    framesWithLeftImplement: number;
    framesWithRightImplement: number;
    avgImplementConfidence: number | null;
    // Med-ball-only (see AvCoreMlImplementDetector.swift/PoseCoreMlImplement) -- the model's own
    // reported confidence, averaged across every sampled frame that had a detection at all.
    // Independent of scaleFactor (unlike coreMlSizeCheck below) -- this is the model's own
    // opinion, not a real-world cross-check, so it's available even when calibration failed.
    framesWithCoreMlImplement: number;
    avgCoreMlConfidence: number | null;
    // How many of those detections had an estimated real-world size implausible for an actual
    // medicine ball (see pose-tracking.ts's isPlausibleMedBallSize). Only ever populated when
    // trackingMode was "med_ball" -- MED_BALL_PLAUSIBLE_DIAMETER_RANGE_M is a med-ball-specific
    // bound, and running it against a barbell/plate/dumbbell/kettlebell detection would flag
    // essentially every reading as "implausible" (those are all bigger than a med ball), a false
    // alarm that looked like a real failure on a live Bench Press clip -- there's no equivalent
    // plausibility range for the other classes yet, so this stays null rather than reporting a
    // check that isn't actually measuring anything meaningful for them. Also null whenever
    // calibration failed for this clip (no scale factor to convert pixels to meters with), not
    // just when no CoreML model is bundled -- all three cases mean "nothing to report," but for
    // different reasons.
    coreMlSizeCheck: { framesChecked: number; implausibleCount: number } | null;
    // DO THE TWO SYSTEMS ACTUALLY AGREE, FRAME BY FRAME.
    //
    // Body pose and the implement tracker both run on every frame and their readings are fused
    // per side, weighted by each one's confidence. Nothing recorded whether they were agreeing
    // while they did it. "763/763 frames had a body" and "left hand 691/763" sit next to each
    // other on the report and say nothing about whether those two were pointing at the same
    // place -- so a take where the tracker had quietly wandered onto the rack behind the lifter
    // reads identically to one where both were locked on the same hand all set.
    //
    // The gap is measured in the same pixel-space units the fusion itself works in, so it can be
    // held against a shoulder span from the scale candidates on the line above. A gap a
    // reasonable fraction of shoulder width is two systems watching one hand; a gap several times
    // that is two systems watching different objects and averaging them.
    sourceAgreement: {
      framesWithBoth: number;
      framesPoseOnly: number;
      framesImplementOnly: number;
      medianGapPx: number | null;
      maxGapPx: number | null;
    } | null;
  };

  // WHAT THE OBJECT TRACKER'S LOCK DID, AND WHY THIS IS NOT OPTIONAL POLISH.
  //
  // The object tracker breaks its own lock four ways and, until this field existed, reported
  // none of them. A take where the lock broke forty times and a take where it held all set
  // produced byte-identical diagnostics. So the one part of this pipeline whose every threshold
  // is documented as an untuned guess was also the only part with no way to find out whether any
  // of them were right, which is precisely why it has been audited three times and is still
  // being fixed.
  //
  // Same standing as every other invariant in CLAUDE.md's capture-diagnostics section: a failure
  // that leaves no record is indistinguishable from no failure, and the record is worth more
  // than the take it describes.
  //
  // Null when no object tracking ran on this clip -- a different statement from "it ran and
  // broke nothing", which reads as all-zero counters.
  objectLock: ObjectLockDiagnostics | null;
  // The secondary class's lock. On a barbell lift that is the PLATE, which is the detector that
  // sets real-world scale, so its corrections are the ones that move every number in the take.
  objectLockSecondary: ObjectLockDiagnostics | null;

  calibration: {
    scaleFactor: number | null;
    // Where the real-world scale actually came from. "height" is the athlete's own stature, the
    // long-standing path; "plate" is a reference object measured in frame; "both" means the two
    // resolved independently and were averaged.
    //
    // Recorded because plate-derived scale is new and unvalidated. Its supporting training data
    // is a handful of instances from three photos, so the first numbers it produces need to be
    // attributable to it rather than blended anonymously into everything else -- that is exactly
    // what the replay harness needs to tell a good plate read from a bad one.
    scaleSource?: "height" | "plate" | "box" | "lidar" | "both" | "shoulder_width" | "grip_width" | "body_model" | "body_3d" | "depth" | null;
    // WHAT EACH SOURCE ACTUALLY MEASURED, REPORTED WHETHER IT WON OR NOT.
    //
    // Three takes in a row came back with a range of motion several times too short, and every
    // round of diagnosis worked backwards from that one number to guess which source had gone
    // wrong and how. That is inference, not measurement, and it was wrong more often than it was
    // right. Recorded here instead: the size the plate was measured at and how many frames
    // agreed, the span the shoulders were measured at, the scale each source derived, and what
    // the reconciliation made of the set. A take that comes out wrong now says WHY in its own
    // report rather than leaving it to be reconstructed.
    scaleCandidates?: {
      source: string;
      scale: number;
      // The raw measurement behind it, in whatever unit that source works in -- a plate's
      // diameter in pixels, a shoulder span in pixel-space units. This is the number that goes
      // wrong when a detector locks onto the wrong object, and it was never visible.
      measured?: number | null;
      samples?: number | null;
      /** The ruler's own stated uncertainty fraction. */
      uncertainty?: number | null;
      /** Its share of the blend's total weight, as a percentage. 0 means it did not vote. */
      weightPct?: number | null;
    }[];
    // Named outliers from the reconciliation, with how far each sat from the chosen scale.
    scaleOutliers?: { source: string; ratioToChosen: number }[];
    // True only when two independent sources agreed. A lone source can be right, but nothing
    // corroborated it, and the difference matters when a number looks wrong later.
    scaleCorroborated?: boolean;
    /** Set when no real ruler existed and the scale is an assumed average stature. */
    assumedStatureIn?: number | null;
    // THE 3D SKELETON RULER, BONE BY BONE -- see body-3d-ruler.ts. Its first real take scaled
    // a set 1.8x too small off one bone whose 2D read was wrong, and nothing said which bone.
    /** The athlete's remembered bones for this lift, read on this take -- see
     *  shared/athlete-body-model.ts. `voted` says whether it joined the blend. */
    bodyModel?: { scale: number; uncertaintyFraction: number; limbsVoting: number; limbs: Record<string, number>; voted: boolean } | null;
    /** The athlete's one skeleton (athleteSkeleton, shared/athlete-body-model.ts): what it read on
     *  this take, which lift taught each bone, every lift's reading of each bone, how many frames
     *  stood at the lift, and what this take teaches it. Recorded, never voting. */
    bodySkeleton?: {
      scale: number | null;
      uncertaintyFraction: number | null;
      limbsVoting: number;
      limbs: Record<string, number>;
      taughtBy: Record<string, string>;
      known: Record<string, { lift: string; metres: number; takes: number; spreadFraction: number }[]>;
      framesAtTheLift?: number;
      framesInTake?: number;
      /** Whether the skeleton voted in this take's scale, and the scale without it. */
      voted?: boolean;
      scaleWithout?: number | null;
      taught?: { metres: Record<string, number>; source: string; lift: string } | null;
      /** Readings left out of the skeleton, and why: outside_stature, outside_settled_band. */
      flagged?: Record<string, { metres: number; because: string }>;
    } | null;
    /** What the body memory holds for this lift, per bone, whether or not it could be read: a bone
     *  with fewer than 3 takes or a spread past 8% is stored and not used. Null: nothing stored. */
    bodyModelStored?: Record<string, { metres: number; takes: number; spreadFraction: number }> | null;
    /** The athlete's LiDAR-measured bones from their OTHER lifts, read on this take. Recorded, never voting. */
    bodyModelAcrossLifts?: { scale: number; uncertaintyFraction: number; limbsVoting: number; limbs: Record<string, number>; fromLifts: string[] } | null;
    body3DRuler?: {
      limbs: { limb: string; metres: number; spanUnits: number; scale: number; samples?: number }[];
      heightSource: string | null;
      referenceHeightM: number | null;
      framesUsed: number;
      rejectedBecause: string | null;
      // Which method produced the reading -- "in_plane" (camera-space joints, the one built after
      // the longest-projection method read two OVR-paired benches 1.8-1.9x too small) or
      // "longest_projection" (the fallback for frames without camera-space joints, demoted).
      method?: string | null;
      // Median wrist depth from the lens, metres, for the depth ruler the next comparison can fit.
      medianWristDepthM?: number | null;
      // The wrists' distance with the hands above and below the shoulders (body-3d-ruler.ts).
      wristDepthAboveShouldersM?: number | null;
      wristDepthBelowShouldersM?: number | null;
      wristDepthFramesAbove?: number;
      wristDepthFramesBelow?: number;
      // The pose frame's upright dimensions in the tracker's units, so the depth ruler can be
      // computed from the export (depthRulerScale in body-3d-ruler.ts).
      frameWidth?: number | null;
      frameHeight?: number | null;
      // The depth ruler's own reading, metres per unit, recorded and not yet a candidate.
      depthRulerScale?: number | null;
    } | null;
    // WHICH DIRECTION THE LIFT WAS MEASURED ALONG, AND HOW FAR THE TRACE ACTUALLY MOVED.
    //
    // A scale can be perfect and the take still come back with a range of motion several times
    // too short, because range of motion is the scale MULTIPLIED BY the distance the tracked
    // point travelled along the movement axis. Only the scale half was ever reported, so a
    // short reading could not be told apart from a scale error -- and every round of diagnosis
    // so far has assumed the scale.
    //
    // These are the other half, in raw pixels before any scale touches them. A trace that
    // travelled 80px when the plate beside it measures 510px did not move the length of a bench
    // press, whatever the scale says; a trace that travelled 420px did, and the scale is the
    // problem. One number separates the two, and it was never on the page.
    // "vertical_over_grip": the grip's axis was further than MAX_GRIP_AXIS_FROM_VERTICAL_DEG from
    // the image vertical and the vertical was used instead -- see reconcileMovementAxis.
    // "gravity": the image vertical, because CoreMotion put the phone's roll under
    // MAX_ROLL_FOR_IMAGE_VERTICAL_DEG -- the normal case since build 576. See reconcileMovementAxis.
    axisSource?: "gravity" | "grip" | "trace_covariance" | "vertical_over_grip";
    // How far the grip's own answer sat from the image vertical, whichever won. Degrees, 0..90.
    gripAxisFromVerticalDeg?: number | null;
    /** What the device handed summarizeTrackedSet, so capture-replay.ts can hand it the same. */
    movementAxis?: { x: number; y: number } | null;
    positionScaleCorrection?: number | null;
    gripPairsUsed?: number;
    traceTravelAlongPx?: number;
    traceTravelAcrossPx?: number;
    // HOW FAR THE TRACKED POINT WALKED, against how far it actually went.
    //
    // The pair that makes a wandering point visible without a bar sensor. Path is summed step to
    // step, displacement is measured end to end, and only wandering separates them: on Scott's
    // 2026-09-23 bench the point walked 1616cm on a set where the bar covers about 720. Velocity
    // is summed from the path, range of motion from the displacement, which is exactly why that
    // take's ROM was 6% low and its peak velocity 103% high.
    tracePathCm?: number;
    traceDisplacementCm?: number;
    // The window the reported velocities were differenced over, so a take can be read back
    // knowing which setting produced it. 0 means the smoothing was off.
    velocitySmoothingMs?: number;
    // The whole per-lift record this take was handed (shared/camera-tunables-by-lift.ts) and
    // the source of each number -- shared, tracker, rom_bucket or fitted. The build question,
    // answered from the export.
    liftRecord?: {
      identity: string;
      tracker: string;
      romBucket: string | null;
      values: Record<string, number>;
      sources: Record<string, string>;
    } | null;
    // Which overwatch the take ran on (shared/overwatch-learning.ts): a learned version id or
    // "registry", and the three settings the phone was handed.
    overwatch?: {
      version: string;
      settings: {
        maxLockDistanceInYardsticks: number;
        maxPlateSizeInYardsticks: number;
        maxYardstickDeviationRatio: number;
      };
    } | null;
    traceTravelAlongCm?: number;
    traceTravelAcrossCm?: number;
    // Frames thrown out for sitting too far off the bar's own line -- see dropAcrossAxisOutliers.
    tracePointsDroppedOffAxis?: number;
    // Candidates thrown out for implying an impossible athlete, with the height each implied and,
    // on a barbell take, the grip width each implied (the check that works on a lying athlete).
    scalesRejectedAsImplausible?: { source: string; impliedHeightIn: number; impliedGripIn?: number }[];
    noseToAnkleFrames: number;
    shoulderToAnkleFrames: number;
    supineFullLengthFrames?: number;
    /** Box jump: the two box-top reads (metres above the floor) and whether they agreed. See
     *  av-jump-tracker-dialog's boxTopCorroborated. */
    boxTopFromHeightM?: number | null;
    boxTopFromDetectorM?: number | null;
    boxTopCorroborated?: boolean | null;
    unresolvedFrames: number;
    // WHAT THE REFERENCE-OBJECT DETECTOR ACTUALLY BOXED.
    //
    // The plate read is reported as one number -- the diameter it measured -- and that number
    // has been wrong on every take so far: 594px for something that should read about 94 on a
    // bench press, off by a similar factor on a squat. Rejected correctly each time, and each
    // time the only way to ask WHY was to reason backwards from the implied athlete height.
    //
    // A plate is a disc. Boxed properly it comes out close to square, sitting on the bar near
    // the hands. Its shape and where it sat are what say whether the detector found a plate at
    // all or something else entirely -- a rack upright, a bench end, the whole loaded bar -- and
    // neither was recorded. The confidence spread is here for the same reason: an average hides
    // a detector that was certain on four frames and guessing on fifty.
    referenceObject?: ReferenceObjectRead | null;
    /** Hand span in raw frame pixels, measured off the wrists with no calibration involved --
     *  the yardstick the plate read is checked against. See plateReadIsPlausibleAgainstGrip. */
    gripWidthPx?: number | null;
    /** True when a plate read was thrown out for being an impossible size next to that hand
     *  span. Recorded because the read still appears under referenceObject above, and a number
     *  shown without saying it was discarded is how a bad scale looked like a good one. */
    plateRejectedAgainstGrip?: boolean;
    /** The plate's measured pixel size, and its ratio to the grip span above, RECORDED EVEN WHEN
     *  THE READ WAS REJECTED.
     *
     *  plateReadIsPlausibleAgainstGrip's window (0.45 to 2.0) is derived from geometry rather
     *  than from footage, and its own comment says the next revision has to come from takes.
     *  That was impossible: a rejected read was discarded without its number, so every rejection
     *  recorded the fact and destroyed the evidence. The one take shape that needs it most is a
     *  side-on bench, where the grip line points down the camera's axis and the denominator is
     *  foreshortened -- measured 2026-09-22 at 148px against 216-253px for the same athlete's
     *  squats, when a real bench grip is the WIDER of the two. */
    plateMeasuredPx?: number | null;
    plateToGripRatio?: number | null;
    /** AN EARNED PLATE IS NOT OUTVOTED (plate-earns-its-vote.ts, round thirty-nine): how steadily the
     *  plate rode with the hands before the scale was set, its box against the size the other rulers
     *  expect, and whether it joined the agreeing group and moved the scale. */
    plateEarnedVote?: {
      ridingFrames: number;
      ridingSpreadGrips: number | null;
      rodeWithHands: boolean;
      boxRatio: number | null;
      earned: boolean;
      joined: boolean;
      scaleBefore: number | null;
      scaleAfter: number | null;
    } | null;
    /** THE PLATE'S OWN READING BESIDE THE HANDS' (plate-ruler-read.ts, 2026-12-21): both sets of
     *  numbers, which one the set was read from, and why. */
    plateRuler?: import("./plate-ruler-read").PlateRulerDecision | null;
    /** The phone's live plate track read as a set, recorded beside the hands (2026-12-22). Decides nothing. */
    livePlateTrack?: import("./plate-ruler-read").LivePlateTrackRecord | null;
    /** Overwatch's frame-by-frame path: which source won each frame, what it overruled, the set
     *  it read, and what each source saw on every frame (frame-handoff-read.ts, 2026-12-21). */
    frameHandoff?: import("./frame-handoff-read").HandoffDecision | null;
    /** How big the detector boxed the held object on this take (held-object-size.ts, 2026-12-21). */
    heldObject?: import("./held-object-size").HeldObjectSize | null;
    // EVERY reason the reference-object scale was refused, not just whether it was.
    //
    // "size_vs_grip" is the old size-ratio check. "aspect_ratio" is a box that is not a disc --
    // the rack upright, the bench end. "too_far_from_athlete" is a real plate that belongs to
    // somebody else's bar. The three call for completely different responses (retune a
    // threshold, retrain the model, move the camera), and a single boolean collapsed them into
    // one indistinguishable "rejected".
    plateRejectedReasons?: string[];
    /** THE SHOULDER RULER, REFUSED OR NOT. A refused ruler used to contribute nothing at all --
     *  not even a reason -- and three takes across 2026-10-05/06 were decided by body_3d alone
     *  because of it, every one of them 34-43% low. See body-scale-fallback.ts's shoulderRuler. */
    shoulderRuler?: {
      scale: number | null;
      uncertaintyFraction: number;
      medianSpanUnits: number | null;
      framesUsed: number;
      framesRejectedForAngle: number;
      rejectedBecause: string | null;
      spanSpreadFraction: number | null;
      /** THE GRIP SPAN BESIDE THE SHOULDER SPAN, FROM THE SAME FRAMES. Added 2026-10-09.
       *
       *  This ruler is `BIACROMIAL_HEIGHT_FRACTION x height / measuredSpan` and nothing else --
       *  confirmed on three sensor-paired takes, where scale x span came to 0.438 m every time
       *  for a 75in athlete. So it is wholly at the mercy of one measured span, and that span
       *  shrinks when the athlete turns away from square while the metres it is divided into do
       *  not. The scale then comes out proportionally too large.
       *
       *  On 2026-10-09 the ordering was exact on all three takes: bench grip/shoulder 1.47 and
       *  the ruler +1.4% against the OVR; push press 2.06 and +49.1%; Pendlay row 2.91 and
       *  +62.0%. A bench grip really is about 1.5x biacromial breadth, so 2.9 is not anatomy, it
       *  is a shoulder span read at roughly half size. `subjectFacing` read "oblique" on all
       *  three and so separated none of them; this does.
       *
       *  IT RECORDS AND NOTHING READS IT. Three takes is not a fit, and there is a confound in
       *  them that three takes cannot settle: each was a different lift, so each had a genuinely
       *  different grip. What would settle it is the same lift filmed square and oblique, or
       *  enough takes for the ratio to be tested against error within one exercise. Until then
       *  this is the number that makes that test possible without re-deriving it from two fields
       *  by hand, which is how 2026-10-09 found it.
       *
       *  NOT a replacement for `spanSpreadFraction`, which measures something else and was shown
       *  the same day not to predict this error at all -- the press had the TIGHTEST spread
       *  (0.042) and the second-worst error. */
      gripToShoulderSpanRatio?: number | null;
    };
    /** HOW MUCH OF THE MOVEMENT THE IMAGE PLANE COULD NOT SEE, off the 3D pose. Measured,
     *  recorded, applied to NOTHING -- see axis-foreshortening.ts. The bench press of build 632
     *  read 39.3% low with every ruler too low to explain it and cameraPitchDeg at 7.5 degrees;
     *  it was filmed from the head end, and this is the number that says whether that is why. */
    axisForeshortening?: {
      ratio: number | null;
      displacement3DM: number | null;
      displacementInImageM: number | null;
      displacementAlongLensM: number | null;
      framesUsed: number;
      appliedCorrection: boolean;
      rejectedBecause: string | null;
    };
    /** WHAT THE OBJECT GATE THREW AWAY, AND WHETHER THE RULER THAT THREW IT AWAY WAS INTACT.
     *  See objectGateDiagnostics in av-bar-tracker-dialog.tsx. Measured, gates nothing. */
    objectGate?: {
      gripAcrossBodyFraction: number | null;
      plateScaleIfAdmitted: number | null;
      rejectedReasons: string[];
      appliedCorrection: boolean;
      /** IS THE DETECTOR'S BOX THE SIZE A PLATE WOULD BE? Added 2026-10-09.
       *
       *  `plateScaleIfAdmitted` (build 633) can only be scored against a sensor: it is a scale,
       *  and knowing whether it is wrong needs a truth to divide by. Three sessions of it have
       *  therefore only ever been readable on the days Scott filmed beside the OVR.
       *
       *  This is the same question asked against the take's OWN scale, so it needs no sensor and
       *  lands on every take forever: a bumper plate is 0.45m, this take blended its own metres
       *  per pixel, so a plate HERE would box `0.45 / scaleFactor` pixels on its long edge. The
       *  ratio of what the detector actually boxed to that number is the whole bug report.
       *
       *  On 2026-10-09, against the OVR, it read 2.09 / 2.81 / 6.73 on press / row / bench --
       *  the detector boxing something two to seven times a plate's size, which is why the scale
       *  it implied came out two to seven times too small and all three were refused. That is
       *  exactly what CLAUDE.md predicted on 2026-10-07 from the training data ("a detector
       *  trained on close-ups predicts boxes TOO LARGE, which a scale pipeline reads as a scale
       *  too small"), and it is the number that says whether a retrained model fixed it.
       *
       *  Near 1.0 is a box the right size. It RECORDS and gates nothing (Rule #1) -- the plate
       *  gates are unchanged and still decide on aspect and size-vs-grip as they did.
       *
       *  THE YARDSTICK IS THE BLEND WITH THE PLATE TAKEN OUT, not the take's final scale. The
       *  first version divided by the final scale and the Pendlay Row of 2026-10-09 broke it the
       *  same day: that plate WON the vote at 100%, so dividing 0.45 by the scale it set returns
       *  its own box and the ratio read 1.000 -- a perfect score on the take whose plate was 60%
       *  wrong. A diagnostic that scores a ruler against itself is worth nothing precisely when
       *  the ruler is the problem. */
      plateBoxLongEdgePx: number | null;
      expectedPlateLongEdgePx: number | null;
      plateBoxToExpectedRatio: number | null;
    };
    /** EVERY STEP THE SCALE BLEND TOOK, and whose numbers it was handed.
     *
     *  Added 2026-10-07 because a weight nobody could explain is a weight nobody can fix: the
     *  build-634 bench recorded body_3d 100% / shoulder_width 0% and the same function replayed
     *  on the same commit returns 50/50, with nothing in between visible. Carries the inputs
     *  exactly as passed, so a take replays offline with no phone. Records; gates nothing. */
    scaleBlend?: {
      inputs: { source: string; scale: number; uncertaintyFraction: number; demoted?: boolean }[];
      toleranceMultiple: number;
      collapsedPose3d: {
        from: string[];
        scale: number;
        uncertaintyFraction: number;
        /** How far apart the two readings were, high over low. The RDL of 2026-10-19 read
         *  0.285 here while its blended answer looked like one confident witness. */
        disagreement: number;
        /** Which of the pair read high -- `depth` on all four takes of 2026-10-19. */
        higher: string;
      } | null;
      voters: { source: string; scale: number; uncertaintyFraction: number }[];
      clusterAnchor: string | null;
      cluster: string[];
      pairwise: { anchor: string; other: string; ratio: number; tolerance: number; agrees: boolean }[];
      blended: boolean;
      plateSteppedOut: boolean;
      lidarSteppedOut?: boolean;
      lidarOutvoted?: boolean;
      lidarFailedBodyCheck?: boolean;
      lidarOverBody?: number;
      lidarOverBodyExpected?: number;
      /** LiDAR was the main ruler; what the others read without it; who joined it. */
      lidarLed?: boolean;
      scaleIfLidarLed?: number;
      scaleWithoutLidar?: number | null;
      joinedLidar?: string[];
      /** Which of the 54 filmable identities this capture is, and the numbers it was handed. */
      identity: string;
      romBucket: string | null;
      rulerUncertainties: Record<string, number>;
    };
    /** How many rulers actually carried weight. One is the state every badly-wrong take of the
     *  2026-10-06 session was in, so it is a number here rather than something counted by hand. */
    scaleWitnesses?: { votingCount: number; sources: string[] };
    /** THE FOURTH CAMERA SYSTEM: the LiDAR floor scan taken before the take, the ruler it made
     *  (or why none), and each other ruler's scale over it -- the cross-check overwatch reads. */
    /** Where the body went on frames it was lost, and how -- see body-loss.ts. */
    bodyLoss?: import("./body-loss").BodyLoss | null;
    /** One-arm lifts: which arm is nearer the phone, and the scale at that hand. Recorded only. */
    workingHandDepth?: import("./working-hand-depth").WorkingHandDepth | null;
    lidarFloor?: {
      scan: { cameraHeightM: number; floorShare: number; spreadM: number; frames: number } | null;
      unavailableBecause: string | null;
      scale: number | null;
      distanceM: number | null;
      framesUsed: number | null;
      ankleHeightM: number | null;
      rayDownwardComponent?: number | null;
      depthRatioToFeet?: number | null;
      scaleIfAdmitted?: number | null;
      distanceIfAdmittedM?: number | null;
      measuredAt?: string | null;
      handsDistanceFrom?: string | null;
      poseDepthRatioToFeet?: number | null;
      /** Which wrist the hands' distance was read at: the working one on a one-arm lift, else both. */
      handsMeasuredAt?: string | null;
      /** The point of known height that gave the distance: feet, or head when no feet were seen. */
      anchoredOn?: string | null;
      /** Which lens height gave the distance (the floor scan's, or the athlete's standing height's
       *  when a thin scan disagreed), what the standing height says, and the scan's over it. */
      lensHeightFrom?: string | null;
      lensHeightFromStandingM?: number | null;
      scanOverStandingRatio?: number | null;
      /** LiDAR's own depth of the scene at the torso, and what the floor said on a take the scene answered. */
      sceneDistanceM?: number | null;
      sceneMedianInWindowM?: number | null;
      sceneCellsUsed?: number | null;
      /** The floor's depth at the place the feet stand, read off the depth picture; and the picture. */
      feetSpotFloorDepthM?: number | null;
      feetSpotAnkleDepthM?: number | null;
      feetSpotCellsUsed?: number | null;
      sceneGrid?: { cols: number; rows: number; depthsM: number[]; tanHalfAcross: number; tanHalfDown: number; frames: number } | null;
      /** LiDAR's own floor beside the phone's level reading (lidar-level-check.ts). Recorded only. */
      levelCheck?: import("./lidar-level-check").LidarLevelCheck | null;
      /** This take's floor scan beside the take before it (lidar-take-to-take.ts). Recorded only. */
      previousTake?: { cameraHeightM: number; secondsAgo: number; lensHeightOverPrevious: number } | null;
      /** A second look at the floor at this take's Record, beside the first: recorded, never voting. */
      recheck?: {
        scan?: { cameraHeightM: number; floorShare: number; spreadM: number; frames: number } | null;
        unavailableBecause?: string | null;
        lensHeightOverFirst?: number | null;
        distanceM?: number | null;
        distanceOverFirst?: number | null;
        feetSpotAnkleDepthM?: number | null;
        sceneGrid?: { cols: number; rows: number; depthsM: number[]; tanHalfAcross: number; tanHalfDown: number; frames: number } | null;
      } | null;
      floorRefusedBecause?: string | null;
      uncertaintyFraction?: number | null;
      /** The lift's learned LiDAR version applied, and the scale before it (shared/lidar-learning.ts). */
      learnedVersion?: string | null;
      scaleBeforeLearning?: number | null;
      refusedBecause: string | null;
      fovDeg: number | null;
      ratioTo: Record<string, number>;
    } | null;
  } | null;
  // WHAT THE TRACE ITSELF CAME OUT AS, AND WHAT THE SEGMENTER MADE OF IT.
  //
  // A refused take said "couldn't get a clean read" and nothing else. Whether that meant six
  // tracked points or seven hundred, and whether the reps failed to separate or were never
  // there, had to be inferred backwards from the rest of the page -- which is guessing, and on a
  // real bench press it guessed wrong and told the athlete to keep the bar in frame when the bar
  // had never left it.
  //
  // These are the two numbers that separate those cases outright, plus what got thrown away on
  // the way: frames rejected for moving impossibly fast between samples, and the longest stretch
  // with no usable reading at all.
  trace?: TraceDiagnostics | null;
  /** THE GRAVITY RULER -- see gravity-ruler.ts. How wrong this take's real-world scale is,
   *  measured from nothing but frames and 9.81. Only a flat jump can produce one. */
  gravity?: {
    scaleErrorRatio: number;
    uncertaintyFraction: number;
    repsUsed: number;
    applied?: boolean;
  } | null;
  /** THE BOX RULER: median net rise on box reps over the typed box height. See
   *  applyBoxRiseCorrection in jump-tracking.ts. */
  // Never a bare null since 2026-10-05 -- `outcome` names which of the four situations produced
  // it and the rises it saw travel with it. See BoxRiseVerdict in jump-tracking.ts.
  /** THE 3D ANKLE RULER -- see client/src/lib/ankle-3d-ruler.ts.
   *
   *  Added 2026-10-05 on Scott's question: "We have apples 3d built in, is it detecting the
   *  difference between the floor and box? The change in height?" It was not. The step between
   *  standing on the floor and standing on the box, in metres from Apple's camera-space 3D
   *  joints, needs no pixel scale -- and its ratio to the 2D trace's own rise is the scale error
   *  on the take, which is the number the 2026-10-04 box jump could not produce. A PEER: this is
   *  recorded and offered, it decides nothing. `outcome` says why when there is no step. */
  ankle3D?: {
    outcome: string;
    stepM?: number | null;
    floorLevelM?: number | null;
    boxLevelM?: number | null;
    framesAtFloor?: number;
    framesAtBox?: number;
    framesUsed?: number;
    heightSource?: string | null;
    correction?: number;
    uncertaintyFraction?: number;
    /** (2D median net rise in cm) / (the 3D step in cm). 1.0 is agreement; the 10-04 take would
     *  have read about 0.72. Null when either witness is missing -- never a fabricated 1.0. */
    scaleErrorRatio?: number | null;
    twoDRiseCm?: number | null;
    typedBoxHeightCm?: number | null;
  } | null;
  /** HIP-SHOULDER SEPARATION FROM REAL DEPTH -- see client/src/lib/rotation-3d.ts.
   *
   *  Added 2026-10-05. The native 2D landmarks carry z: 0 for every joint, so the 2D separation
   *  is exactly 0 or 180 degrees on every frame and the swing tracker's headline number has not
   *  been measuring rotation on iPhone at all. `twoDWasDegenerate` records that fact per take, so
   *  the claim is evidence rather than an assertion in a comment, and reads false on the web path
   *  whose pose does carry depth. A PEER: recorded beside the 2D number, substituted for nothing,
   *  until a sensor-paired swing says it is the better measurement. */
  rotation3D?: {
    outcome: string;
    peakSeparationDeg?: number | null;
    separationsDeg?: number[];
    framesUsed?: number;
    framesWithoutExtent?: number;
    twoDWasDegenerate?: boolean;
    twoDPeakSeparationDeg?: number | null;
  } | null;
  boxRise?: {
    scaleErrorRatio: number | null;
    repsUsed: number;
    applied: boolean;
    outcome?: string;
    boxHeightCm?: number | null;
    netRisesCm?: number[];
    minRiseCm?: number | null;
    repsRejected?: number;
  } | null;
  /** THE ATHLETE'S OWN BONES, IN METRES, from a take whose ruler the body had no hand in.
   *
   *  Travels in the diagnostics blob rather than as its own column because it is EVIDENCE about
   *  this take, not a fact about the athlete -- the fact is what the server folds into
   *  users.bodyModel after weighing it against every earlier reading. Present only when the
   *  scale came from a plate, the gravity ruler or a measured grip; a limb learned from a
   *  body-derived scale is circular and would then propagate wearing the authority of a
   *  measurement. See client/src/lib/measure-limbs.ts. */
  limbMeasurementsM?: Record<string, number> | null;
  /** Which teacher measured them -- see RULERS_THAT_MAY_TEACH_A_LIMB. */
  limbMeasurementSource?: string | null;
  limbMeasurementLift?: string | null;
  /** HOW MUCH THE SET DISAGREED WITH ITSELF -- see rep-consistency.ts. An athlete's range of
   *  motion does not change mid-set, so the spread is a measurement of the tracker's own noise
   *  and an outlier rep is a segmentation error rather than a short rep. */
  /** WHAT THE JUMP STATE MACHINE DECIDED, in take order -- see jump-tracking.ts's
   *  JumpSegmentationEvent. Five logged box jumps came back as two with nothing to say why. */
  jumpEvents?: { t: number; kind: string; value?: number }[] | null;
  /** WHICH SIDE OF A JOINT PAIR THE SET WAS READ FROM (2026-12-18) -- see one-clear-side.ts. The
   *  jump's ankles and the kettlebell's wrists; null when the trace carried no per-side record. */
  jointPairTrack?: import("./one-clear-side").JointPairChoice | null;
  /** WHY EACH FAULT RULE DECIDED WHAT IT DID -- see FormFaultEvidence in pose-tracking.ts. The
   *  ones that fired carry what they measured and what they were judged against; the ones that
   *  were held back carry why. Diagnostics only; nothing here reaches an athlete. */
  faultEvidence?: {
    code: string;
    fired: boolean;
    measured: number | null;
    threshold: number | null;
    suppressedBecause?: string;
    inputs?: Record<string, number | string | null>;
  }[];
  /** Which reps the set's range of motion was computed from, and which it left out. */
  setRangeOfMotion?: {
    usedRepNumbers: number[];
    sampleStarvedRepNumbers?: number[];
    droppedRepNumbers: number[];
    fellBackToAllReps: boolean;
    medianRomCm: number | null;
    valueCm: number;
  };
  repConsistency?: {
    repsMeasured: number;
    medianRomCm: number;
    spreadFraction: number;
    outlierReps: number[];
  } | null;
  /** WHERE THE PHONE WAS, STATED AS A FACT FOR THE REPORT AND NEVER SHOWN TO THE ATHLETE.
   *
   *  Rule #1's 2026-09-29 clause: no take raises a banner about its angle. Until build 574 the
   *  bar tracker toasted "Filmed head-on or from behind ..." after every squat Scott filmed
   *  from behind -- informational in wording, still a sentence about where the phone was, on
   *  the athlete's screen, after the take. It lives here now: which way the athlete faced, which
   *  view the profile describes for the lift, and the axis that framing costs, for the harness
   *  and the admin report. `note` is null when the framing matches or nothing is known. */
  cameraView?: {
    subjectFacing: "side_on" | "facing_camera" | "oblique" | "unknown";
    expectedView: "side" | "front" | "either" | null;
    note: string | null;
  } | null;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// "The AI" -- summarizes Vision's own per-frame body-pose output (already sitting in every AV
// tracker dialog's `rawFrames`, the same array each dialog already builds worldLandmarks from)
// into how much of the clip actually had a body in it, and how confident Vision was in the
// wrist specifically -- the one joint every fusion pipeline here actually leans on.
function summarizeBodyPose(rawFrames: NativePoseFrame[]): TrackingDiagnostics["bodyPose"] {
  let framesWithBody = 0;
  let wristConfSum = 0;
  let wristConfCount = 0;
  for (const f of rawFrames) {
    if (f.tracked) framesWithBody++;
    for (const j of f.joints) {
      if (j.name === "leftWrist" || j.name === "rightWrist") {
        wristConfSum += j.confidence;
        wristConfCount++;
      }
    }
  }
  return {
    framesTotal: rawFrames.length,
    framesWithBody,
    avgWristConfidence: wristConfCount > 0 ? round2(wristConfSum / wristConfCount) : null,
  };
}

// Object detection -- AvBodyTrackingPlugin.swift's implement tracker's own per-frame lock, summarized the same way.
// All-zero on a bar/implement exercise is the single most useful "why did this fail" signal on
// its own: it means the implement tracker never locked onto anything for the whole clip,
// independent of how well the body itself tracked.
// scaleFactor is the same pixels-per-meter... meters-per-pixel scale calibrateFromFrames
// already computes for this clip -- null whenever calibration itself failed, in which case
// coreMlSizeCheck comes back null too (nothing to convert CoreML boxes' pixel sizes into real
// meters with).
function summarizeObjectDetection(
  rawFrames: NativePoseFrame[],
  scaleFactor: number | null,
  trackingMode: string | null,
): TrackingDiagnostics["objectDetection"] {
  let framesWithLeftImplement = 0;
  let framesWithRightImplement = 0;
  let implConfSum = 0;
  let implConfCount = 0;
  let framesWithCoreMlImplement = 0;
  let coreMlConfSum = 0;
  let coreMlFramesChecked = 0;
  let coreMlImplausibleCount = 0;
  // See sourceAgreement's own comment. Pose and implement readings are compared in the raw
  // normalized space both arrive in, then expressed in that frame's own pixels -- the units the
  // fusion and every scale candidate already work in.
  let framesWithBoth = 0;
  let framesPoseOnly = 0;
  let framesImplementOnly = 0;
  const gapsPx: number[] = [];
  const checkSize = trackingMode === "med_ball";
  for (const f of rawFrames) {
    for (const side of ["left", "right"] as const) {
      const implement = side === "left" ? f.leftImplement : f.rightImplement;
      const wrist = f.joints.find((j) => j.name === (side === "left" ? "leftWrist" : "rightWrist"));
      if (implement && wrist) {
        framesWithBoth++;
        gapsPx.push(
          Math.hypot(
            (implement.x - wrist.x) * f.frameWidth,
            (implement.y - wrist.y) * f.frameHeight,
          ),
        );
      } else if (wrist) {
        framesPoseOnly++;
      } else if (implement) {
        framesImplementOnly++;
      }
    }
    if (f.leftImplement) {
      framesWithLeftImplement++;
      implConfSum += f.leftImplement.confidence;
      implConfCount++;
    }
    if (f.rightImplement) {
      framesWithRightImplement++;
      implConfSum += f.rightImplement.confidence;
      implConfCount++;
    }
    if (f.coreMlImplement) {
      framesWithCoreMlImplement++;
      coreMlConfSum += f.coreMlImplement.confidence;
      if (checkSize && scaleFactor != null) {
        coreMlFramesChecked++;
        const diameterM = estimateImplementDiameterM(
          f.coreMlImplement, f.frameWidth, f.frameHeight, scaleFactor,
        );
        if (!isPlausibleMedBallSize(diameterM)) coreMlImplausibleCount++;
      }
    }
  }
  return {
    framesWithLeftImplement,
    framesWithRightImplement,
    avgImplementConfidence: implConfCount > 0 ? round2(implConfSum / implConfCount) : null,
    framesWithCoreMlImplement,
    avgCoreMlConfidence: framesWithCoreMlImplement > 0 ? round2(coreMlConfSum / framesWithCoreMlImplement) : null,
    coreMlSizeCheck:
      checkSize && scaleFactor != null
        ? { framesChecked: coreMlFramesChecked, implausibleCount: coreMlImplausibleCount }
        : null,
    sourceAgreement:
      framesWithBoth + framesPoseOnly + framesImplementOnly > 0
        ? {
            framesWithBoth,
            framesPoseOnly,
            framesImplementOnly,
            medianGapPx: gapsPx.length > 0 ? round2(median(gapsPx)) : null,
            maxGapPx: gapsPx.length > 0 ? round2(Math.max(...gapsPx)) : null,
          }
        : null,
  };
}

// Median, not mean: the whole point of these is to survive a handful of frames where a tracker
// jumped somewhere it had no business being, which is exactly what a mean would follow.
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Assembled once per finished recording (success or a saveEmptyAndWarn-style failure) by every
// AV tracker dialog, from data each one already has in hand -- nothing new captured natively,
// just packaged and persisted instead of thrown away the moment the dialog closes. See this
// file's own TrackingDiagnostics comment, and trackingDiagnosticsSchema in shared/schema.ts.
/** A diagnostics blob for a capture mode that has a TRACE but none of the native-AV machinery.
 *
 *  The web and Android trackers (swing, sprint, mechanics) have no AVAssetReader, no CoreML
 *  detector and no object lock, so most of this blob genuinely has nothing to say for them and
 *  was left null for years -- reasonably. What was NOT reasonable is that the sampling measure
 *  went with it: it is derived from the timestamps the trace already carries, so every mode can
 *  report it, and until 2026-10-07 no mode but the native ones did. Scott: "make sure every skill
 *  and exercise video capture export gives the same diagnostic as well."
 *
 *  Everything it cannot honestly fill is null rather than zeroed -- a frameCount of 0 on a take
 *  that recorded frames would be a lie, where a null reads as "this mode does not measure it".
 *  Measured; gates nothing (Rule #1). */
export function samplingOnlyDiagnostics(
  points: { t: number }[] | null | undefined,
  outcome: TrackingOutcome = "tracked",
  objectSystem: CaptureObjectSystem | null = null,
  /** What little a browser take can say about its calibration: the per-lift record it read
   *  (recordDiagnostics in take-record.ts). Null keeps the old shape. */
  calibration: Record<string, unknown> | null = null,
): TrackingDiagnostics {
  return {
    outcome,
    sampling: measureTraceSampling(points),
    objectSystem,
    message: null,
    recording: null,
    bodyPose: null,
    objectDetection: null,
    trace: null,
    gravity: null,
    boxRise: null,
    ankle3D: null,
    rotation3D: null,
    limbMeasurementsM: null,
    limbMeasurementSource: null,
    limbMeasurementLift: null,
    faultEvidence: null,
    setRangeOfMotion: null,
    repConsistency: null,
    objectLock: null,
    objectLockSecondary: null,
    calibration,
    // Cast through unknown on purpose, and this is the honest shape rather than a shortcut. The
    // TS type describes what the NATIVE path produces, where bodyPose, objectDetection and
    // recording are always filled; this mode has no AVAssetReader, no CoreML detector and no
    // object lock, so there is nothing true to put in them and a zeroed frameCount on a take that
    // really recorded frames would be a lie. The zod schema -- which is what actually validates
    // this at the boundary and what decides what reaches the database -- has only `outcome`
    // required and always has, so a null here round-trips exactly as the schema intends.
  } as unknown as TrackingDiagnostics;
}

export function buildTrackingDiagnostics(args: {
  outcome: TrackingOutcome;
  /** HOW WELL THE CAMERA SAMPLED THIS TAKE, measured identically for every capture mode from the
   *  timestamps the trace already carries -- see trace-sampling.ts. Null for a trace too short to
   *  have a cadence. Measured; gates nothing (Rule #1). */
  sampling?: TraceSampling | null;
  /** WHAT THE OBJECT SYSTEM WAS, declared by the tracker rather than inferred from an absent
   *  key -- see shared/capture-object-system.ts. Rule #5 asks every mode to name the object it
   *  expects or record explicitly that it has none; four modes have answered by silence since
   *  they were written, and silence and a broken detector look identical in an export.
   *  Declared; gates nothing (Rule #1). */
  objectSystem?: CaptureObjectSystem | null;
  message?: string | null;
  /** Only ever set alongside outcome "scale_free_only". */
  scaleFree?: ScaleFreeSummary | null;
  rawFrames: NativePoseFrame[];
  // Which CoreML class (if any) was actually requested for this clip -- see
  // summarizeObjectDetection's own checkSize for why coreMlSizeCheck only means something for
  // "med_ball". Omitted callers (any tracker dialog that hasn't been updated to pass this yet)
  // get the same safe "don't report a check that isn't real" behavior as an explicit null.
  trackingMode?: string | null;
  recording?: {
    frameCount: number;
    trackedFrameCount: number;
    elapsedSeconds: number;
    assetDurationSeconds?: number;
    readerStatus?: string;
    readerErrorMessage?: string;
    /** The file read was interrupted (the app left the screen) and picked up again this many times. */
    readerResumes?: number;
    readerSecondsWaitingForForeground?: number;
    /** The 0.5x-with-LiDAR test (AvMultiCamProbe). Records only. */
    multiCam?: AvMultiCamReport;
    /** What became of each depth frame in the floor scan at Record (the phone's own counts). */
    lidarFloorScanCounts?: Record<string, number>;
    /** Depth read through the whole take (depth-through-take.ts). Records only. */
    depthThroughTake?: DepthThroughTakeRecord;
    // See shared/schema.ts's trackingDiagnosticsSchema comment on this pair -- which of the
    // two feeders produced the trace, and what the live one dropped to stay out of the
    // recording's way.
    analysisPath?: string;
    liveDroppedFrames?: number;
    // Why the take is on the file path, and the numbers the live gate saw -- see
    // native-av-preview.ts's AvAnalysisResult.
    liveAttempted?: boolean;
    liveFallbackReason?: string;
    liveCoverage?: number;
    liveDropRate?: number;
    liveMissRate?: number;
    /** OVERWATCH'S OWN VERDICT, on every capture mode -- see shared/schema.ts. It judges every
     *  frame of every mode and always did; its numbers only ever rode inside `objectLock`, which
     *  is gated on the CoreML detector, so four modes ran it and discarded the answer. Measured;
     *  gates nothing. */
    overwatch?: {
      framesJudged?: number;
      framesFrozen?: number;
      framesFrozenByImage?: number;
      framesFrozenByLandmarks?: number;
      longestFrozenRun?: number;
      framesBodySuspect?: number;
      framesWithYardstick?: number;
      frozenLandmarkFrames?: number;
    };
    // WHAT THE COACH'S COPY ACTUALLY WROTE, as opposed to what it meant to.
    //
    // The 720p upload copy is encoded from the data-output feed while the athlete lifts, and
    // until 2026-10-07 it kept one DELIVERED frame in four -- a divisor fitted to the camera's
    // nominal 120fps, applied to a feed the capture had already thinned to about 30 by dropping
    // frames as late (which is what liveDropRate near 3.0 says). The stride landed twice and the
    // saved clip ran at 6.0fps, measured off a screen recording of the real player. Nothing in
    // any export described the saved FILE, only the analysis, so the question could not be asked
    // of a diagnostics download at all. These are that answer, and they gate nothing (Rule #1).
    videoAsset?: {
      framesDelivered?: number;
      framesAppended?: number;
      skippedForCadence?: number;
      // The encoder refusing a frame, which is the OTHER way the copy loses one.
      skippedNotReady?: number;
      targetFrameRate?: number;
      // What the file really runs at: appended frames over the span they cover. This is the
      // number to read against targetFrameRate.
      measuredFrameRate?: number;
      largestGapSeconds?: number;
      spanSeconds?: number;
    };
    // HOW THE PHONE WAS HELD. Median gravity read from CoreMotion over the recording: pitch is
    // positive when the lens tilts down toward the floor, roll is a sideways lean, both in
    // degrees from a phone held upright in portrait. Recorded, not yet corrected for -- the
    // 2026-09-28 squat's 19% scale error came with "camera was angled" on every rep and no
    // number for how angled. See docs/camera-tracking-notes.md.
    cameraPitchDeg?: number;
    cameraRollDeg?: number;
    cameraTiltSamples?: number;
    /** The level reading in full (AvBodyTrackingPlugin.swift, 2027-01-02): see native-av-preview.ts. */
    cameraTiltDetail?: Record<string, number>;
    visionFailureCount?: number;
    thermalState?: string;
    lowPowerModeEnabled?: boolean;
    freeDiskSpaceBytes?: number;
    maxInterFrameGapSeconds?: number;
    /** The largest hole in the TRACE (frames that produced a body), beside the sampler's own
     *  gap above -- the number the live gate protects the reps with. */
    maxTracedGapSeconds?: number;
    /** Per-wrist unseen time; see AvAnalysisResult.wristGaps in native-av-preview.ts. */
    wristGaps?: { left?: number; right?: number; either?: number; working?: number; workingSide?: string };
    bodiesInView?: { mostInOneFrame?: number; framesWithSeveral?: number; framesObjectNamedAthlete?: number; handoversByObject?: number; handoversByCentre?: number; body3DOfAnotherPerson?: number; handsOfAnotherPerson?: number; choices?: number[][]; afterTheTake?: { people?: number; framesWithSeveralPeople?: number; scores?: { handTravel?: number; atTheObjectShare?: number | null; frames?: number; followedByPhoneShare?: number; followsTheObject?: number | null; shouldersOverHands?: number | null }[]; framesSwapped?: number; framesLifterMissing?: number; changedThePerson?: boolean; handsAtTheBar?: number; decidedBy?: "hand_travel" | "under_the_bar"; paths?: number[][][] } | null };
    /** MediaPipe beside Apple's body tracker, 2026-12-06. See second-skeleton-runner.ts. */
    secondSkeleton?: SecondSkeletonRunReport;
    /** RTMPose, a third skeleton, 2026-12-18. Recorded only. See third-skeleton.ts. */
    thirdSkeleton?: ThirdSkeletonReport;
    plateReader?: import("./plate-reader-runner").PlateReaderReport;
    /** The detector's sure frames, marked for training, 2026-12-06. See detector-teaching.ts. */
    detectorTeaching?: DetectorTeaching;
    /** Overwatch's frame-by-frame rule on every native tracker (frame-handoff-native.ts). */
    frameHandoff?: import("./frame-handoff-read").HandoffDecision | null;
    // See shared/schema.ts's trackingDiagnosticsSchema for why each of these is here. All six
    // are produced natively on every take and were stripped on every insert until the schema
    // named them.
    handPoseElapsedSeconds?: number;
    body3DElapsedSeconds?: number;
    body3DFrameCount?: number;
    body3DAvailable?: boolean;
    captureFrameRate?: number;
    sampleStride?: number;
    boxTopNormalizedY?: number;
    /** Frames the box detector saw a box on, and what they read when too few to use. */
    boxTopCandidateFrames?: number;
    boxTopIfAdmitted?: number;
    /** True when an object class was asked for and the detector's model did not load. */
    objectDetectorUnavailable?: boolean;
  } | null;
  calibration?: TrackingDiagnostics["calibration"];
  // See TrackingDiagnostics["trace"]. Passed in rather than derived here because only the caller
  // has the finished trace and whatever the segmenter made of it.
  trace?: TrackingDiagnostics["trace"];
  gravity?: TrackingDiagnostics["gravity"];
  boxRise?: TrackingDiagnostics["boxRise"];
  ankle3D?: TrackingDiagnostics["ankle3D"];
  rotation3D?: TrackingDiagnostics["rotation3D"];
  limbMeasurementsM?: TrackingDiagnostics["limbMeasurementsM"];
  limbMeasurementSource?: string | null;
  limbMeasurementLift?: string | null;
  faultEvidence?: TrackingDiagnostics["faultEvidence"];
  setRangeOfMotion?: TrackingDiagnostics["setRangeOfMotion"];
  repConsistency?: TrackingDiagnostics["repConsistency"];
  cameraView?: TrackingDiagnostics["cameraView"];
  jumpEvents?: TrackingDiagnostics["jumpEvents"];
  jointPairTrack?: TrackingDiagnostics["jointPairTrack"];
  // Straight off AvAnalysisResult -- see the objectLock field's own comment above.
  objectLock?: ObjectLockDiagnostics | null;
  objectLockSecondary?: ObjectLockDiagnostics | null;
}): TrackingDiagnostics {
  return {
    outcome: args.outcome,
    // HOW WELL THE CAMERA SAMPLED, on every take that reaches this builder. Derived from the
    // frames the caller already passes, so no dialog had to be changed to get it, and computed
    // the same way for every capture mode -- see trace-sampling.ts for the row whose rep 8 held
    // five samples across 0.55 seconds with nothing in any export saying so.
    // An explicit measure wins: the web bar tracker has a trace and no native frames, and used to
    // report the sampling of an empty list.
    sampling: args.sampling ?? measureFrameSampling(args.rawFrames),
    objectSystem: args.objectSystem ?? null,
    trace: args.trace ?? null,
    gravity: args.gravity ?? null,
    boxRise: args.boxRise ?? null,
    ankle3D: args.ankle3D ?? null,
    rotation3D: args.rotation3D ?? null,
    limbMeasurementsM: args.limbMeasurementsM ?? null,
    limbMeasurementSource: args.limbMeasurementSource ?? null,
    limbMeasurementLift: args.limbMeasurementLift ?? null,
    faultEvidence: args.faultEvidence,
    setRangeOfMotion: args.setRangeOfMotion,
    repConsistency: args.repConsistency ?? null,
    cameraView: args.cameraView ?? null,
    jumpEvents: args.jumpEvents ?? null,
    ...(args.jointPairTrack ? { jointPairTrack: args.jointPairTrack } : {}),
    scaleFree: args.scaleFree ?? null,
    message: args.message ?? null,
    recording: recordingWithoutASecondHandoffLog(args.recording ?? null, args.calibration ?? null),
    bodyPose: summarizeBodyPose(args.rawFrames),
    objectDetection: summarizeObjectDetection(
      args.rawFrames, args.calibration?.scaleFactor ?? null, args.trackingMode ?? null,
    ),
    objectLock: lockForTheRecord(args.objectLock),
    objectLockSecondary: lockForTheRecord(args.objectLockSecondary),
    calibration: args.calibration ?? null,
  };
}

/**
 * ONE FRAME-BY-FRAME HANDOFF LOG PER TAKE (2026-12-22). The camera hook logs every tracker's
 * frames in picture units; the bar tracker logs the same frames again in centimetres, and that
 * second log is the one a bar take is replayed and scored from. Saving both was about half of a
 * take's record. Where the calibration log exists the recording one is dropped; its decision,
 * shares and report stay. A tracker with no calibration log keeps its recording log.
 */
export function recordingWithoutASecondHandoffLog<R extends { frameHandoff?: { frames?: unknown } | null }>(
  recording: R | null,
  calibration: { frameHandoff?: { frames?: unknown } | null } | null,
): R | null {
  if (!recording?.frameHandoff?.frames || !calibration?.frameHandoff?.frames) return recording;
  return { ...recording, frameHandoff: { ...recording.frameHandoff, frames: null } };
}

/** Why a stop came back with no analysis at all -- see use-av-body-tracking.ts. */
export type AvAnalysisFailure = {
  stage: "stop_recording" | "analysis" | "video_file" | "cancelled" | "metrics";
  detail: string;
  framesRead: number;
};

/** THE DIAGNOSTICS FOR A TAKE WHOSE ANALYSIS NEVER FINISHED.
 *
 *  The salvage path saved the row with empty metrics and NO diagnostics. Every column the
 *  tracking report and the capture export test for membership was then null, zero or an empty
 *  list, so the take was saved and invisible: nobody reading the report could tell it from a set
 *  no camera was pointed at. A capture that fails is the one whose record matters most (Rule #1),
 *  so it carries the stage it died at, the error, and how many frames had been read.
 *  Records; gates nothing. */
export function analysisFailedDiagnostics(
  failure: AvAnalysisFailure | null,
  objectSystem: CaptureObjectSystem | null,
): TrackingDiagnostics {
  const MAX_DETAIL = 300;
  const message = failure
    ? `Analysis did not finish (${failure.stage}, ${failure.framesRead} frames read): ${failure.detail.slice(0, MAX_DETAIL)}`
    : "Analysis did not finish and gave no reason.";
  return { ...samplingOnlyDiagnostics(null, "empty_no_clean_read", objectSystem), message };
}

/** THE DIAGNOSTICS FOR A WEB TAKE THAT CAME BACK WITH NO NUMBERS: the sentence the athlete was
 *  shown, on the row, so the report has it. Same reason as analysisFailedDiagnostics. */
export function emptyTakeDiagnostics(
  message: string,
  objectSystem: CaptureObjectSystem | null,
  points: { t: number }[] | null = null,
): TrackingDiagnostics {
  return { ...samplingOnlyDiagnostics(points, "empty_no_clean_read", objectSystem), message };
}
