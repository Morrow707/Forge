import { decideByPlateRuler, describePlateRulerDecision, livePlateTrackRecord, type LivePlateTrackRecord, type PlateRulerDecision } from "@/lib/plate-ruler-read";
import { heldObjectSize, type BoxOnFrame, type HeldObjectSize } from "@/lib/held-object-size";
import { heldObjectKey, readHeldObject, type HeldObjectMemory } from "@shared/held-object-memory";
import { decideByHandoff, describeHandoffDecision, handoffFrameLog, packHandoffLog, readTakeByHandoff, traceSourceOf, type HandoffDecision, type HandoffFrame } from "@/lib/frame-handoff-read";
import { PLATE_DIAMETER_M } from "@/lib/plate-ruler";
import { IMAGE_VERTICAL_AXIS } from "@/lib/bar-tracking";
import type { PlateReaderResult } from "@/lib/plate-reader-runner";
import { runMetricsStep, useCountedCapture } from "@/lib/metrics-step-salvage";
import { applyLearnedLidar, lidarLensOf, lidarReadAtOf } from "@shared/lidar-learning";
import { useEffect, useMemo, useRef, useState } from "react";
import { declareObjectSystem } from "@shared/capture-object-system";
import { logDebug } from "@/lib/debug-console";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/queryClient";
import {
  uploadOrQueueVideo,
  attachUploadedVideoInBackground,
  hasWarnedAboutQueueing,
  markWarnedAboutQueueing,
  type VideoRecordContext,
} from "@/lib/video-offline-store";
import { repConsistency } from "@shared/rep-consistency";
import {
  LIFTS_WHERE_THE_BODY_MODEL_VOTES,
  RULERS_THAT_MAY_TEACH_A_LIMB,
  readBodyModel,
  bonesAcrossLifts,
  storedBonesForLift,
  athleteSkeleton,
  sortSkeletonReadings,
  SKELETON_MIN_BONES_TO_VOTE,
  SKELETON_TEACHERS,
  type SkeletonCandidate,
  type StoredBodyModel,
  type AthleteBodyModel,
  type LimbKey,
  LIFTS_WHERE_THE_SKELETON_VOTES,
  SKELETON_UNEARNED_UNCERTAINTY,
} from "@shared/athlete-body-model";
import { framesAtTheLift, measureLegVisibility, measureLimbsInMetres, measureLimbSpansInUnits, type LegVisibility } from "@/lib/measure-limbs";
import { measureBodyLoss } from "@/lib/body-loss";
import { lidarFloorScale, type LidarFloorScan } from "@/lib/lidar-floor-ruler";
import { lensRecord, lidarRecheckOf, sceneRecord } from "@/lib/lidar-floor-witness";
import { DEPTH_RULER_BIAS, DEPTH_RULER_UNCERTAINTY, body3DScaleFromFrames, depthRulerScale, fovDegFromActiveFormat } from "@/lib/body-3d-ruler";
import { measureAxisForeshortening } from "@/lib/axis-foreshortening";
import { ASSUMED_STATURE_IN, body3DCandidate } from "@/lib/body-scale-fallback";
import { toast } from "sonner";
import { Circle, Square, X, XCircle, AlertTriangle } from "lucide-react";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import {
  visionJointsToWorldLandmarks,
  visionImplementToPoint,
  visionCoreMlBoxToPoint,
  visionRefineGripSeed,
  type ImplementPoint,
} from "@/lib/vision-body-landmarks";
import {
  extractCaptureDeviceInfo,
  type PoseFrame as NativePoseFrame,
  type CaptureDeviceInfo,
  type AvObjectLockTelemetry,
} from "@/lib/native-av-preview";
import { referenceObjectVerdict, MIN_YARDSTICK_PX } from "@shared/tracker-arbiter";
import { bodyDistanceForHand, workingHandDepth, type WorkingHandDepth } from "@/lib/working-hand-depth";
import { EquipmentOffsetLearner, PLATE_DISPUTE_RECORD_LINE_GRIPS, PlateRiding, chooseBarPoint, equipmentBoxForBarPath } from "@/lib/equipment-bar-point";
import { ARM_LENGTH_RECORD_LINE, ArmLengthWatch } from "@/lib/arm-length-watch";
import { joinEarnedPlate, measurePlateRiding } from "@/lib/plate-earns-its-vote";
import { ImplementOffsetLearner, oneArmYardstickMetres, workingHandPoint } from "@/lib/working-hand-point";
import { barRidesOnShoulders } from "@/lib/bar-on-back";
import {
  POSE_LANDMARKS,
  detectFormFaults,
  worldVerticalSign,
  shoulderWidthScaleFromFrames,
  reconcileScaleEstimates,
  HEIGHT_RULER_UNCERTAINTY,
  rejectImplausibleScales,
  plateReadIsPlausibleAgainstGrip,
  PLATE_TO_GRIP_RATIO_LOW,
  impliedBodyLengthUnits,
  tiltDegreesFromPoints,
  usesSharedBarEquipment,
  alignmentReasonWithoutDepth,
  trustAlignmentReason,
  assessSubjectFacing,
  cameraViewMismatch,
  type SubjectFacing,
  guessMovementPattern,
  computeLegDriveAsymmetry,
  chainConsistencyPenalty,
  LOWER_BODY_MOVEMENT_TYPES,
  wristConfidence,
  lowVisibilityWristConfidence,
  LOW_VISIBILITY_WRIST_FLOOR,
  calibrateFromFrames,
  calibrationMethodBreakdown,
  scaleWorldLandmarks,
  COREML_BOX_LONG_EDGE_UNCERTAINTY,
  coreMlBoxUncertaintyForConfidence,
  computeReferenceObjectScale,
  CALIBRATION_REFERENCES,
  MIN_CALIBRATION_SAMPLES,
  type PoseFrame,
  type FormFaultThresholds,
  type ScaleEstimate,
  measurePostureFromFrames,
  gripAcrossBodyFractionFromFrames,
} from "@/lib/pose-tracking";
import {
  buildTrackingDiagnostics,
  type TrackingDiagnostics,
  type ReferenceObjectRead,
  analysisFailedDiagnostics,
} from "@/lib/tracking-diagnostics";
import {
  summarizeTrackedSet,
  chooseBarTrack,
  plateTrackPoints as livePlateTrackPoints,
  type BarTrackChoice,
  interpolateOcclusionGap,
  barPointFromSides,
  medianHalfSpan,
  torsoAnchorFrom,
  torsoAnchorIsStable,
  torsoWasAtRest,
  torsoLongestExcursionFrames,
  torsoRestSpreadGrips,
  TORSO_ANCHOR_HISTORY,
  TORSO_JUMP_MAX_RUN_FRAMES,
  torsoJumpTimesToDrop,
  computeArmDriveAsymmetry,
  computeRepTrustScores,
  implausibleRangeOfMotion,
  implausibleBarPathDeviation,
  traceSpanAlongLift,
  movementAxisFromGrip,
  reconcileMovementAxis,
  type MovementAxisSource,
  dropAcrossAxisOutliers,
  toScaleFreeMetrics,
  normalizeTraceScale,
  type ScaleFreeMetrics,
  MIN_TRACKING_CONFIDENCE,
  type RepMetrics,
  type TrackedPoint,
  type VelocitySample,
  carryHalfSpan,
  type BarPointSource,
  workingHandForUnilateral,
} from "@/lib/bar-tracking";
import { expectedPatternFromName } from "@/components/bar-tracker-dialog";
import {
  postureForExercise,
  heightCalibrationUnreliable,
  postureAllowsHeightCalibration,
  inferMovementType,
  barPathAssumptionInvalid,
  expectedCameraView,
  calibrationRefusalReasonForScale,
  firstMoveForExercise,
  romBucketForExercise,
} from "@/lib/exercise-camera-profile";
import { videoFilenameForBlob } from "@/lib/video-recording";
import type { Landmark } from "@mediapipe/tasks-vision";

import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { overwatchSettingsFor } from "@shared/overwatch-learning";

import { setRangeOfMotionProvenance } from "@/lib/bar-tracking";
import type { FormFaultEvidence } from "@/lib/pose-tracking";

import { useT } from "@/i18n";
/** AVFoundation + Vision bar-path/full mode tracking -- the last tracker mode converted off
 * ARKit (see ArBarTrackerDialog for the fallback this replaces, kept completely untouched per
 * the plan's own Context section). Same "needs a held implement, not just a body joint" problem
 * ArBarTrackerDialog solved for ARKit, now solved for this pipeline by AvBodyTrackingPlugin.swift's implement tracker
 * -- see that class's own file comment for the algorithm (motion-diff, ported from
 * implement-tracking.ts) and for why it reports a raw Vision-convention point rather than a
 * meters/world position the way both trackers it's descended from do.
 *
 * Left/right fusion mirrors bar-tracker-dialog.tsx's own ORIGINAL MediaPipe formula (a real
 * confidence-weighted average of wrist vs. implement), not ArBarTrackerDialog's simplified
 * workaround (wrist confidence hardcoded to 1). That workaround existed only because ARKit's
 * body skeleton has no continuous per-joint confidence -- Vision's VNRecognizedPoint.confidence
 * is a real, graduated 0-1 score (already threaded through as worldLandmarks[...].visibility by
 * vision-body-landmarks.ts), so this pipeline is actually closer to the MediaPipe case than the
 * ARKit one here, and reusing pose-tracking.ts's own wristConfidence() unmodified is more
 * correct than reproducing ArBarTrackerDialog's constant-1 gap-filler.
 *
 * The real structural difference from ArBarTrackerDialog, same as every other AV dialog: this
 * pipeline is record-first, analyze-later (see AvBodyTrackingPlugin.swift's own comment on why).
 * There's no live per-frame fusion DURING capture -- the whole set gets recorded first, then
 * every frame Vision + AvImplementTracker already produced gets replayed ONCE, in order, through
 * the exact same fusion/tilt/trace-building math ArBarTrackerDialog runs live. That replay needs
 * no refs (unlike the live version) -- it's one synchronous pass inside finishWithRecording, so
 * plain closed-over locals do the same job refs did there.
 *
 * Calibration is NOT optional here, same reasoning as AvJumpTrackerDialog: Vision's
 * worldLandmarks-slot values are pixel-space with no real-world meaning until calibrated (see
 * calibrateFromFrames's own comment), unlike ARKit/MediaPipe's already-approximately-real-meters
 * estimate. Without a successful calibration this mode reports no read at all -- "no number is
 * better than a wrong one" -- rather than a velocity/tilt/power number computed from
 * meaningless pixel units. Two independent calibration sources can feed the one scaleFactor
 * finishWithRecording actually uses: calibrateFromFrames' athlete-height read (needs both
 * ankles visible at some point -- see its own comment, including its shoulder-fallback, which
 * still needs ankles -- so frame the camera wide enough to keep feet in shot for a lying-flat
 * set like bench press), and plateScaleFromFrames' reference-object read off the CoreML "plate"
 * detector (needs a bumper plate visible instead). Either alone is enough; both together get
 * averaged -- though in practice only the height read fires today, since nothing currently sets
 * coreMlTrackingMode to "plate" (see its own comment on why an earlier attempt at forcing that
 * trade for bench press cost more in bar-path corroboration than it gained in calibration
 * coverage).
 *
 * Ported: occlusion-gap interpolation, left/right leg- and arm-drive asymmetry, per-rep trust
 * scores -- all bar-tracking.ts/pose-tracking.ts functions reused unmodified, same gating rules
 * as both dialogs this is descended from (bilateral Squat only for leg drive, bilateral
 * Push/Pull on a shared bar for arm drive).
 *
 * Deliberately NOT ported, matching ArBarTrackerDialog's own accepted scope rather than
 * bar-tracker-dialog.tsx's fuller original: Hands-model grip-point refinement (no MediaPipe
 * Hands here either), and the single-frame implement-vs-wrist grip-offset plausibility check
 * (MAX_PLAUSIBLE_GRIP_OFFSET_M) -- present as an unused constant in ArBarTrackerDialog too. The
 * frame-to-frame isPlausibleVelocity check below, which IS ported, already catches a fused point
 * that jumped somewhere implausible between frames.
 *
 * A third signal, additive to the wrist+motion-diff fusion above rather than a replacement for
 * it (same "additive, never a replacement" stance AvCoreMlImplementDetector's own Swift comment
 * states): when `equipment` names a class the bundled object detector actually knows (see
 * COREML_TRACKING_MODE_BY_EQUIPMENT below -- currently barbell/dumbbell/kettlebell), this dialog
 * asks AvBodyTrackingPlugin to also run that detector during analysis, the same mechanism
 * AvMedBallTrackerDialog already uses for "med_ball". Its per-frame box (native-av-preview.ts's
 * PoseCoreMlImplement) gets checked against THIS frame's own wrist+motion-diff fused point in
 * applyCoreMlCorroboration below: close agreement nudges that frame's confidence up a little,
 * a confident-but-far-apart reading nudges it down a little -- the same modest, capped,
 * never-overriding-position idiom this file's own appearanceMatch/gripConfirmed nudges already
 * use, and the same "two independent reads agreeing is stronger evidence" reasoning
 * av-medball-tracker-dialog.tsx's medBallTrustScore documents for its own two signals. For any
 * other equipment (Bodyweight, Machine, Trap Bar, anything not in the map), trackingMode is
 * omitted and analysis behaves exactly as it did before this existed -- no object detector, no
 * cross-check, unchanged confidence math. */

// Equipment this dialog can ask the bundled object detector to also look for, mapped to that
// detector's own class name (scripts/med-ball-detector/prepare_dataset.py's CLASS_NAMES is the
// source of truth). Only equipment with a real trained class is listed -- "Trap Bar"/"EZ-Bar"
// share usesSharedBarEquipment's bar-tilt treatment but look visually different enough from a
// straight barbell that mapping them to "barbell" would just seed the detector against the
// wrong shape, so they (and everything else) fall through to undefined, same as today.
// A LOADED BARBELL IS TRACKED BY ITS PLATES.
//
// This asked the detector for the "barbell" class, which had two consequences and both were bad.
// The bar is a thin dark line against a gym full of thin dark lines, so it is the hardest thing
// in the frame to find; and plateScaleFromFrames, the one calibration in this app that measures
// an object of KNOWN SIZE rather than the athlete, only runs when the detector was asked for
// plates. So every barbell lift was tracked off the least visible object present and then had to
// derive real-world scale from the lifter's body -- which is what forced the whole posture
// question, refused a bench press outright for being done lying down, and left an athlete
// filming from a normal angle with no numbers.
//
// The plate is the obvious reference and it was there the whole time: a 45cm disc, the largest
// high-contrast object on the bar, and unlike a body it does not foreshorten in a way that
// matters. A circle viewed from any angle is an ellipse whose LONG axis is still its true
// diameter, which is exactly why it works from the side, the front, the foot of a bench or 45
// degrees off it. Scale from the equipment does not care where the camera is standing. Scale
// from a body does, and that is the entire source of the angle problem.
// THINNED, NEVER OFF (CLAUDE.md Rule #3). Both sensors were switched off for this tracker on
// 2026-09-28 to save 17 of 39 seconds of analysis, then the 3D pose was proposed as a scale
// ruler the same evening. Strides in raw frames at 120fps: the 3D pose once a second (about
// thirty reads per take, plenty for a scale estimate), hand pose every third processed frame
// (a grip nudge, not a position). The time is recovered by scaling the live frame and by the
// detector's re-search cadence instead.
const BAR_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 12 } as const;

const COREML_TRACKING_MODE_BY_EQUIPMENT: Record<string, string> = {
  Barbell: "plate",
  Dumbbell: "dumbbell",
  Kettlebell: "kettlebell",
};

// How far apart (meters) the CoreML box's center and this frame's own wrist+motion-diff fused
// point can be before they count as "looking at the same object" -- same distance
// bar-tracker-dialog.tsx's own MAX_PLAUSIBLE_IMPLEMENT_OFFSET_M already uses for the identical
// judgment call between the wrist and the motion-diff implement tracker, reused here rather than
// picking a new number, since it's the same question (two independent reads of where the
// equipment is) asked of a third source instead of a second one.
const COREML_AGREEMENT_MAX_OFFSET_M = 0.5;

// Below this, a CoreML detection is too marginal to treat a large disagreement with the fused
// point as meaningful -- same MIN_TRACKING_CONFIDENCE bar-tracking.ts already uses everywhere
// else for "trust this frame's position at all." A weak detection simply gets no say either way
// (neither boosts nor penalizes), rather than a barely-there reading dragging down an otherwise
// solid wrist+motion-diff fix.
const COREML_MIN_CONFIDENCE_TO_PENALIZE = 0.5;

// Modest, capped nudge -- same +-15% magnitude as this file's own appearanceMatch adjustment,
// deliberately small so a third corroborating (or conflicting) signal shifts confidence without
// ever being able to single-handedly promote a bad fix to "trusted" or demote a good one to
// "reject."
function applyCoreMlCorroboration(
  fused: { x: number; y: number; confidence: number },
  coreMlPoint: ImplementPoint | null,
): { x: number; y: number; confidence: number } {
  if (!coreMlPoint) return fused;
  const offsetM = Math.hypot(coreMlPoint.x - fused.x, coreMlPoint.y - fused.y);
  if (offsetM <= COREML_AGREEMENT_MAX_OFFSET_M) {
    return { ...fused, confidence: Math.min(1, fused.confidence * (1 + 0.15 * coreMlPoint.confidence)) };
  }
  if (coreMlPoint.confidence >= COREML_MIN_CONFIDENCE_TO_PENALIZE) {
    return { ...fused, confidence: fused.confidence * 0.85 };
  }
  return fused;
}

// Second calibration mechanism, alongside calibrateFromFrames' athlete-height one -- see this
// file's header comment and the coreMlTrackingMode assignment above for why bench press
// specifically needs this: a lying-flat set framed on the bar path routinely never shows the
// athlete's ankles, which calibrateFromFrames requires no matter what (even its own
// shoulder-to-ankle fallback still needs ankles -- see pose-tracking.ts's
// impliedStandingHeightPixels). Only ever has anything to find when coreMlTrackingMode was set
// to "plate" for this clip (see above), which is why this reads frame.coreMlImplement directly
// rather than taking a fusion result -- the box is a real, separate reference-object reading,
// not the corroboration nudge applyCoreMlCorroboration applies to the wrist/motion-diff trace.
//
// Assumes this gym's own bumper plate (bumper_plate_perform_better in pose-tracking.ts) --
// sourced from an actual tape measurement of the same plate this dataset's own "plate" class
// was trained on (see CALIBRATION_REFERENCES' own comment), not a guess. Takes the box's LARGER
// normalized-to-pixel axis as the measured diameter: a plate viewed at even a slight angle
// foreshortens one axis but not the other, so the larger axis stays closer to the true diameter
// than either the smaller axis or an average would.
//
// The trackingMode parameter is NOT decoration, and its absence was a real bug. The paragraph
// above asserts this "only ever has anything to find when coreMlTrackingMode was set to
// 'plate'" -- but that was an assumption about the caller, never a check, and the caller does
// not honour it. A barbell bench press runs with coreMlTrackingMode "barbell"
// (COREML_TRACKING_MODE_BY_EQUIPMENT), the native detector then populates coreMlImplement with
// a BARBELL box, and the payload carries no class label to tell them apart. So this function
// measured a barbell -- metres of it, across the frame -- and divided the 0.45m bumper-plate
// constant by it, then handed that to the caller to be AVERAGED into the real scale factor.
// It escaped notice only because the currently bundled model has a known barbell regression
// (confidences around 0.02, far under the 0.4 detection floor), so no box is produced in
// practice today. That is a model-quality accident, not a guard: the moment barbell detection
// improves, every barbell set's scale would be silently corrupted. Gated properly now.
// HOW WIDE THE HANDS WERE, IN RAW FRAME PIXELS, WITH NO CALIBRATION INVOLVED.
//
// Measured straight off the wrist joints, in the same raw pixel units the CoreML box is measured
// in, so the two can be divided. Deliberately independent of every scale: this exists to CHECK a
// scale, so it cannot depend on one.
//
// Median over the take, and only frames where both wrists were seen. A bench press holds a fixed
// grip for the whole set, so the median is a solid read even when individual frames are noisy.
function gripWidthPxFromFrames(frames: NativePoseFrame[]): number | null {
  const widths: number[] = [];
  for (const f of frames) {
    const left = f.joints.find((j) => j.name === "leftWrist");
    const right = f.joints.find((j) => j.name === "rightWrist");
    if (!left || !right) continue;
    if (left.confidence < MIN_JOINT_CONFIDENCE_FOR_GRIP || right.confidence < MIN_JOINT_CONFIDENCE_FOR_GRIP) continue;
    const width = Math.hypot((right.x - left.x) * f.frameWidth, (right.y - left.y) * f.frameHeight);
    if (width > 0) widths.push(width);
  }
  if (widths.length < MIN_CALIBRATION_SAMPLES) return null;
  widths.sort((a, b) => a - b);
  return widths[Math.floor(widths.length / 2)];
}

const MIN_JOINT_CONFIDENCE_FOR_GRIP = 0.3;

/**
 * WHERE THE ATHLETE WAS, FOR THE TAKE, SO A REFERENCE OBJECT CAN BE HELD AGAINST IT.
 *
 * The per-frame version of this lives in Swift, where it gates the lock in real time (see
 * AvTrackerArbiter). This is its once-per-take twin: medians over the whole clip, because a
 * reference-object scale is itself a median over the whole clip and the two have to be measured
 * the same way to be compared. A handful of frames where the athlete was occluded should no more
 * veto the scale than they should move it.
 *
 * Uses only the frames where BOTH wrists cleared the confidence floor, matching
 * gripWidthPxFromFrames exactly -- so the anchor and the yardstick describe the same set of
 * frames, rather than an anchor drawn from moments the yardstick knows nothing about.
 */
function takeBodyReference(frames: NativePoseFrame[]): {
  anchor: { x: number; y: number } | null;
  yardstick: { px: number; source: "grip" } | null;
  frameWidth: number;
  frameHeight: number;
} {
  const xs: number[] = [];
  const ys: number[] = [];
  let frameWidth = 0;
  let frameHeight = 0;
  for (const f of frames) {
    if (f.frameWidth > 0 && f.frameHeight > 0) {
      frameWidth = f.frameWidth;
      frameHeight = f.frameHeight;
    }
    const left = f.joints.find((j) => j.name === "leftWrist");
    const right = f.joints.find((j) => j.name === "rightWrist");
    if (!left || !right) continue;
    if (left.confidence < MIN_JOINT_CONFIDENCE_FOR_GRIP || right.confidence < MIN_JOINT_CONFIDENCE_FOR_GRIP) continue;
    xs.push((left.x + right.x) / 2);
    ys.push((left.y + right.y) / 2);
  }
  const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const gripPx = gripWidthPxFromFrames(frames);
  return {
    anchor: xs.length > 0 ? { x: med(xs), y: med(ys) } : null,
    yardstick: gripPx != null && gripPx >= MIN_YARDSTICK_PX ? { px: gripPx, source: "grip" } : null,
    frameWidth,
    frameHeight,
  };
}


// How square a box has to be before it can only be a disc seen face-on. A 450mm plate viewed
// square is 1.0; the tolerance covers the detector's own box slop and a few degrees of tilt.
// Wider than this and the ellipse is telling you the camera is off-axis, so the long edge is no
// longer a diameter and the grip cross-check earns its place again.
const PLATE_DISC_ASPECT_LOW = 0.8;
const PLATE_DISC_ASPECT_HIGH = 1.25;

// AND A DISC STILL HAS TO BE PLATE-SIZED. This is the bound the shape check had no business
// going without.
//
// From Scott's bench, 2026-09-22, set 2: the detector boxed something 582.8 x 567.4px -- aspect
// 1.03, as square as a read gets, 42 samples at 0.7-1.0 confidence, sitting dead centre in the
// frame. Shape alone says disc, so the shape bypass would have handed its long edge over as a
// 450mm diameter. His grip in that same take measured 129.5px. A 450mm plate 4.51x the width of
// a man's bench grip is a plate two metres across; the object is a rack upright, a bench pad or
// a mirror, and the scale it implies is out by about five.
//
// The bypass exists because an off-square GRIP cannot referee a plate (that is the foreshortened
// ruler this whole angle problem is about). It does not follow that NOTHING can. A ratio this
// gross is not a question about camera angle -- no angle makes a plate five times a grip -- so
// the grip keeps its veto at the extremes and loses it only in the band where foreshortening is
// a plausible explanation for the disagreement.
//
// This is not the camera rejecting a take. Nothing is withheld either way: it decides WHICH of
// two rulers the take is measured with, and the other one (shoulder breadth) is still there. See
// RULE #1 at the top of CLAUDE.md -- that rule is about never refusing to write a number, not
// about accepting a ruler the geometry has already ruled out.
const PLATE_DISC_MAX_GRIP_RATIO = 2.6;

/** The plate this pipeline measures against, as one value both readers share.
 *
 *  Derived from CALIBRATION_REFERENCES rather than typed as 0.45, because the ruler below and
 *  the box-size diagnostic that scores it have to divide by the SAME number or the diagnostic
 *  quietly grades the ruler against a different plate. Same rule as the Swift arbiter's
 *  constants and `camera-tunables-are-a-copy.test.ts`: change one, change both -- except here
 *  there is only one, which is better. */
const PLATE_REFERENCE = CALIBRATION_REFERENCES.find(
  (r) => r.id === "bumper_plate_perform_better",
)!;
export const PLATE_NOMINAL_SIZE_M = PLATE_REFERENCE.nominalSizeM;

function plateScaleFromFrames(
  frames: NativePoseFrame[],
  trackingMode: string | undefined,
): {
  scale: number;
  uncertaintyFraction: number;
  measured: number;
  samples: number;
  // What the detector actually boxed, not just how wide it came out. See the referenceObject
  // field in tracking-diagnostics.ts: a plate is a disc and should box near square, on the bar,
  // near the hands. Shape and position are what separate a real plate read from a rack upright.
  shape: ReferenceObjectRead;
} | null {
  // WHICHEVER DETECTOR SAW THE PLATE, NOT WHICHEVER ONE WAS ASKED FIRST.
  //
  // The clip now carries two classes (see AvCoreMlImplementDetector.secondaryLabel): the class
  // the caller asked for, tracked every frame, and the other half of a loaded barbell, sampled.
  // Which of the two is the plate depends on the tracking mode, and a plate is a plate whichever
  // slot it arrived in -- so this reads the one that IS one rather than the one that happens to
  // be primary. Before, asking for the bar meant no plate was measured all take even though the
  // detector was perfectly capable of finding one, which is the entire reason scale kept falling
  // back onto the athlete's body and dragging camera angle in with it.
  const plateIsPrimary = trackingMode === "plate";
  const plateIsSecondary = trackingMode === "barbell";
  if (!plateIsPrimary && !plateIsSecondary) return null;
  // HOW WELL THE DETECTOR SAW ITS OBJECT ON THIS TAKE, over every frame that carried a CoreML
  // implement box and NOT only the ones the median below kept. The kept frames are filtered on
  // confidence, so their mean reads higher than the detector's real performance by construction,
  // and the confidence bins in COREML_BOX_LONG_EDGE_UNCERTAINTY_UNCONFIDENT were measured against
  // the unfiltered quantity -- the one the export has always carried as
  // `objectDetection.avgCoreMlConfidence`, which is why every take ever filmed can be replayed
  // through this rule rather than only the ones shot after it.
  const takeConfidences: number[] = [];
  for (const f of frames) {
    const any = plateIsPrimary ? f.coreMlImplement : f.coreMlSecondary;
    if (any) takeConfidences.push(any.confidence);
  }
  const meanCoreMlConfidence = takeConfidences.length
    ? takeConfidences.reduce((a, b) => a + b, 0) / takeConfidences.length
    : null;
  const samples: number[] = [];
  const widths: number[] = [];
  const heights: number[] = [];
  const centersX: number[] = [];
  const centersY: number[] = [];
  const confidences: number[] = [];
  for (const f of frames) {
    const box = plateIsPrimary
      ? f.coreMlImplement
      : f.coreMlSecondary?.label === "plate"
        ? f.coreMlSecondary
        : undefined;
    if (!box || box.confidence < COREML_MIN_CONFIDENCE_TO_PENALIZE) continue;
    const widthPx = box.width * f.frameWidth;
    const heightPx = box.height * f.frameHeight;
    const pixelSize = Math.max(widthPx, heightPx);
    if (pixelSize > 0) {
      samples.push(pixelSize);
      widths.push(widthPx);
      heights.push(heightPx);
      centersX.push(box.x);
      centersY.push(box.y);
      confidences.push(box.confidence);
    }
  }
  if (samples.length < MIN_CALIBRATION_SAMPLES) return null;
  samples.sort((a, b) => a - b);
  const medianPixelSize = samples[Math.floor(samples.length / 2)];
  const reference = PLATE_REFERENCE;
  const computed = computeReferenceObjectScale(
    medianPixelSize,
    reference.nominalSizeM,
    reference.toleranceM,
    // The detector's own box noise, measured on held-out data. Without it this ruler stated the
    // plate's 1.3% casting tolerance as the whole of its uncertainty and treated the CoreML box
    // as exact -- see COREML_BOX_LONG_EDGE_UNCERTAINTY. And since 2026-10-31 it is FLOORED by the
    // band this take's own detection confidence earned on those same held-out images, so a plate
    // the detector was barely sure of cannot assert the confidence of one it was certain about
    // (the 10-30 Pendlay row: six frames at 0.44, 86% of the blend, 23% high).
    coreMlBoxUncertaintyForConfidence(meanCoreMlConfidence),
  );
  // The measured diameter travels with the scale. When a plate read goes wrong it is because the
  // detector measured the wrong thing -- a plate on the rack behind the lifter, a bench end, a
  // dark patch -- and that shows up as a pixel size nothing like a plate at that distance. It was
  // invisible before, so a bad read could only be inferred backwards from a wrong range of
  // motion, which is guessing.
  // Median throughout -- a detector that jumped to the wrong object on a handful of frames is
  // exactly what these exist to expose, and a mean would follow it there.
  const med = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const medianWidthPx = med(widths);
  const medianHeightPx = med(heights);
  const shape = {
    label: plateIsPrimary ? "plate (primary)" : "plate (secondary)",
    medianWidthPx: round2(medianWidthPx),
    medianHeightPx: round2(medianHeightPx),
    aspectRatio: medianHeightPx > 0 ? round2(medianWidthPx / medianHeightPx) : 0,
    medianCenterXNorm: round2(med(centersX)),
    medianCenterYNorm: round2(med(centersY)),
    minConfidence: round2(Math.min(...confidences)),
    maxConfidence: round2(Math.max(...confidences)),
    samples: samples.length,
    // WHAT THE FLOOR ABOVE WAS DECIDED ON, recorded so a take's plate weight is attributable
    // without the frames. minConfidence/maxConfidence describe the KEPT frames and could not
    // answer this: every take in the corpus but one reports a max of 1.0.
    meanCoreMlConfidence: meanCoreMlConfidence == null ? null : round2(meanCoreMlConfidence),
    boxUncertaintyFraction: round3(coreMlBoxUncertaintyForConfidence(meanCoreMlConfidence)),
  };
  return computed ? { ...computed, measured: medianPixelSize, samples: samples.length, shape } : null;
}

// Every field the RepMetrics type marks `| null` stays null here, not 0 -- see romCm's and
// peakVelocityMps' own comments in bar-tracking.ts ("zero would be a different lie: charts
// plot it, coaches read it"). This constant is exactly the case those comments warn about: a
// refused take (failed calibration, implausible range of motion, no clean read) with nothing
// to report. The fields the type keeps non-nullable (concentricSeconds/eccentricSeconds/
// eccentricMeanVelocityMps) stay 0, since scale-free timing values are legitimately zero for a
// take with no reps, and the type does not offer null for them. meanEai USED to sit in that
// list for exactly that reason; it is nullable now (a set whose trace was too coarse has no
// EAI to average), so it follows the rule above rather than the exception.
const EMPTY_REP_METRICS: RepMetrics = {
  peakVelocityMps: null,
  meanVelocityMps: null,
  concentricSeconds: 0,
  eccentricSeconds: 0,
  barPathDeviationCm: null,
  barPathTrace: [],
  repBreakdown: [],
  meanEai: null,
  formFaults: [],
  peakPowerWatts: null,
  meanPowerWatts: null,
  eccentricMeanVelocityMps: 0,
  romCm: null,
  velocityLossPercent: null,
};


// THE BASELINE THIS IS MEASURED OVER HAS TO BE A REAL INTERVAL, NOT ONE FRAME.
//
// Same 120fps arithmetic that MIN_VELOCITY_BASELINE_MS fixed in bar-tracking.ts, in the gate
// that runs BEFORE any of that: this compared each point to the one immediately before it, which
// at 120fps is 8.3ms apart. Divide any landmark jitter by 0.0083s and it reads as an enormous
// instantaneous velocity, so the filter threw out real bar points for the crime of being sampled
// quickly. On Scott's side-on bench, 2026-09-22, it dropped 284 of them -- and took a whole rep
// with them (9 found against 10 on the bar sensor, largest trace gap 1.735s).
//
// The threshold itself was never wrong; the denominator was. Comparing against the most recent
// accepted point at least MIN_PLAUSIBILITY_BASELINE_MS old measures how fast the bar is actually
// travelling instead of how noisy one frame was. A take that really does contain an impossible
// jump still fails it, because a jump does not undo itself over 33ms.
//
// This is not the camera rejecting a take (RULE #1): it drops a SAMPLE, which is exactly the
// filtering that rule explicitly preserves. The point is that it was dropping GOOD samples.
const MIN_PLAUSIBILITY_BASELINE_MS = 33;

function isPlausibleVelocity(
  recent: { x: number; y: number; t: number }[],
  next: { x: number; y: number; t: number },
): boolean {
  if (recent.length === 0) return true;
  // The oldest accepted point still inside the window, falling back to the newest when the
  // window has not filled yet (the first frames of a take, or a 30fps device where one frame
  // already spans the baseline).
  let baseline = recent[recent.length - 1];
  for (const p of recent) {
    if (next.t - p.t >= MIN_PLAUSIBILITY_BASELINE_MS) {
      baseline = p;
      break;
    }
  }
  const dt = (next.t - baseline.t) / 1000;
  if (dt <= 0) return false;
  const MAX_PLAUSIBLE_VELOCITY_MPS = 3;
  const dist = Math.hypot(next.x - baseline.x, next.y - baseline.y);
  return dist / dt <= MAX_PLAUSIBLE_VELOCITY_MPS;
}

// Enough accepted points to span the baseline at 120fps with room to spare.
const PLAUSIBILITY_HISTORY = 8;

export function AvBarTrackerDialog({
  open,
  onOpenChange,
  mode,
  exerciseName,
  movementType: movementTypeProp,
  equipment,
  laterality,
  side,
  heightIn,
  bodyModel,
  targetReps,
  loadKg,
  recordVideo,
  setNumber,
  onAnalysisStarted,
  onProcessingSettled,
  onCapture: onCaptureFromParent,
  videoContext,
  formFaultThresholds,
  positionScaleCorrection,
  onUploadProgress,
  onAnalysisProgress,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "bar_path" | "full";
  exerciseName: string;
  movementType?: string | null;
  equipment?: string | null;
  laterality?: string | null;
  /** Which side of a unilateral lift this set row is (shared/unilateral-sides.ts): the hand the
   *  athlete says is working. Recorded as `trace.declaredSide`; the working-hand rule measures the
   *  hand itself and falls back to this where the take cannot say. */
  side?: "left" | "right" | null;
  heightIn?: number | null;
  /** A tape-measured grip, when the athlete has given one. See gripWidthScaleFromFrames. */
  /** What earlier takes with a real ruler learned about this athlete's own bones. See
   *  shared/athlete-body-model.ts -- this is the ruler that needs no particular framing. */
  bodyModel?: AthleteBodyModel | null;
  targetReps?: number;
  loadKg?: number;
  recordVideo?: boolean;
  // Which set this dialog instance is currently tracking -- read directly from this prop at the
  // moment Stop Set is tapped (not from any state the PARENT might change later) and threaded
  // through every callback below, so a background analysis that's still running when the
  // athlete starts tracking a DIFFERENT set always reports back to the set it actually belongs
  // to. See this file's own comment on onAnalysisStarted for why that race is real now that this
  // dialog closes before analysis finishes.
  setNumber: number;
  // Fires once, right when recording stops and the slow on-device analysis is about to begin
  // (native has the file, live camera preview is no longer needed) -- the caller uses this to
  // close the dialog immediately and show an inline "processing" indicator on this set's own row
  // instead, rather than blocking the whole screen on a spinner for however long analysis takes.
  // Safe to close this dialog here: `open` only tears down the camera PREVIEW (see
  // useAvBodyTracking's own effect), never the in-flight recording/analysis/upload this
  // component's own async functions keep running regardless of `open`.
  onAnalysisStarted: (setNumber: number) => void;
  // Fires exactly once when this Stop Set's whole background flow is done, on every exit path
  // (real metrics, empty/failed metrics, or a cancellation) -- the caller uses this to clear the
  // inline "processing" indicator onAnalysisStarted turned on, regardless of how things turned
  // out. Deliberately separate from onCapture, which only fires on paths that actually produce
  // metrics to save.
  onProcessingSettled: (setNumber: number) => void;
  onCapture: (metrics: RepMetrics, videoUrl?: string, setNumber?: number, skeletonFrames?: PoseFrame[] | null) => void;
  videoContext?: VideoRecordContext;
  formFaultThresholds?: Partial<Record<keyof FormFaultThresholds, number | null>> | null;
  // From the active MovementProfile's own positionScaleCorrection (see
  // shared/schema.ts) -- passed separately from formFaultThresholds since
  // it isn't a form-fault threshold, it corrects the raw trace itself
  // before summarizeTrackedSet ever computes ROM/velocity/power from it.
  // Null/undefined means no correction (today's behavior).
  positionScaleCorrection?: number | null;
  // Fired on every upload progress tick, in addition to this dialog's own local uploadProgress
  // state -- the dialog closes as soon as onAnalysisStarted fires (see that prop's own
  // comment), so its own uploadProgress state becomes invisible to the athlete from that point
  // on. The caller uses this to keep showing real percentage on the inline "processing"
  // indicator that replaces this dialog once it's closed, instead of a bare "Processing..."
  // with no further detail for however long analysis+upload takes.
  onUploadProgress?: (setNumber: number, percent: number) => void;
  // THE OTHER HALF OF THE WAIT, REPORTED SEPARATELY. onUploadProgress is the save; this is the
  // analysis, which is the slower of the two and until now showed no number at all. Two
  // callbacks rather than one shared percentage, because the athlete is asking which half they
  // are waiting on, and one bar cannot answer that.
  onAnalysisProgress?: (setNumber: number, percent: number) => void;
}) {
  // A crash in the numbers step still saves the set -- see metrics-step-salvage.ts.
  const { onCapture, handedUpFor } = useCountedCapture(onCaptureFromParent, 2);
  const t = useT();
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // A TAKE THAT FINISHES LATE NEVER CLOSES THE NEXT TAKE'S CAMERA (2026-12-18). Scott filmed a
  // single-arm row's right side, stopped, and reopened the camera for the left while the right was
  // still being read; ~35s later the right's save path closed the dialog, which ended the left
  // take mid-set with no video. Every close after Stop goes through closeAfterTake, which closes
  // only when the camera has not been opened again since the last Stop.
  const cameraOpenedCountRef = useRef(0);
  const cameraOpenedAtLastStopRef = useRef(0);
  useEffect(() => {
    if (open) cameraOpenedCountRef.current += 1;
  }, [open]);
  function closeAfterTake() {
    if (cameraOpenedCountRef.current !== cameraOpenedAtLastStopRef.current) return;
    onOpenChange(false);
  }

  // Wraps setUploadProgress so every progress tick also reaches the parent, keyed to whichever
  // set this specific upload belongs to -- see onUploadProgress's own comment on why the
  // parent needs this once this dialog itself has closed.
  function reportUploadProgress(forSetNumber: number) {
    return (fraction: number) => {
      // uploadOrQueueVideo's own onProgress contract is a 0-1 fraction (see
      // video-offline-store.ts) -- this dialog's own render already knows that and does the
      // *100 conversion itself (Math.round(uploadProgress * 100)), so setUploadProgress keeps
      // getting the raw fraction unchanged. onUploadProgress is a DIFFERENT contract though --
      // its own name and every caller (workout.tsx's inline "Processing… N%" indicator) expect
      // an actual whole-number percent, not a fraction -- so it gets converted here, once, at
      // the source, rather than trusting every future caller to remember to do it themselves.
      setUploadProgress(fraction);
      onUploadProgress?.(forSetNumber, Math.round(fraction * 100));
    };
  }

  const {
    containerRef,
    supported,
    supportError,
    cameraPermission,
    error,
    setError,
    diagLog,
    recording,
    analyzing,
    analyzedFrames,
    startRecording,
    cancelRecording,
    stopRecordingAndAnalyze,
    lastAnalysisFailure,
    cancelAnalysis,
  } = useAvBodyTracking(open);

  const usesSharedBar = usesSharedBarEquipment(equipment);
  // Kill switch (2026-09-02, live incident) lifted: a Bench Press (Barbell) recording hung at
  // "0 frames processed" mid-workout the first time CoreML detection ran in this dialog. Root
  // cause was never pinned to CoreML specifically vs. the separate, pre-existing
  // AVAssetReader/Vision setup hang analyzeRecording's own watchdog comment documents -- but
  // that watchdog is no longer a single 120s timer either; it now fails fast (~15s of zero
  // progress) and reports to Sentry (see use-av-body-tracking.ts), so a repeat of that exact
  // hang no longer strands an athlete for two minutes and, for the first time, actually leaves a
  // trace of which case it was. That's what makes re-enabling this tonight a reasonable bet
  // instead of a repeat of the same blind spot.
  //
  // Every equipment/movement combination uses the same corroboration-only mapping below,
  // including bench press. An earlier version of this line special-cased "horizontal_press_or_row"
  // Barbell sets to "plate" instead, trading bar-path corroboration away for calibration --
  // reasonable in theory (calibrateFromFrames' ankle requirement can't resolve for a lying-flat
  // set with feet out of frame), but live field data the same night showed the real cost: with
  // "barbell" corroboration off, the fused bar-path signal got noisy enough to both invent
  // spurious extra reps (16 rep-velocity readings logged for a real 10-rep set) and get whole
  // real reps rejected by the trust filter (a separate set found only 4 of 10). Framing the
  // camera wide enough to keep the athlete's ankles in shot -- which this same athlete had
  // already done -- gets calibrateFromFrames working via height anyway, without that trade.
  // plateScaleFromFrames below still exists and still runs on whatever coreMlImplement data a
  // clip happens to have (harmless no-op when trackingMode was never "plate"), so nothing stops
  // it being wired back in through a real fix -- tracking both classes in one analysis pass,
  // which the native detector already gets both classes' detections for and just discards one of
  // -- once that's built and verified, rather than forcing the choice per movement pattern.
  // Ask for the PLATE class on any lift whose posture rules out height calibration.
  //
  // plateScaleFromFrames has been fully built this whole time and has never once run, because
  // nothing ever set this to "plate". Everything else is in place: the reference plate's real
  // measured diameter, the larger-axis rule for a foreshortened plate, the averaging against a
  // height-derived scale when both resolve.
  //
  // Three reasons this is the right class to ask for on these lifts specifically. They are the
  // lifts with no scale at all, so a reference object is the only route to real centimetres and
  // watts. A barbell lift performed lying down has loaded plates square in frame. And the
  // equipment classes cost nothing to give up here: the shipped model regressed barbell to about
  // 0.02 and dumbbell to about 0.14 confidence, both far under the gate, while the plate class
  // came through that same retrain intact.
  //
  // Held loosely on purpose. The plate class's supporting data is eleven instances from three
  // photos and the training script rebuilds from scratch each time, so this is worth measuring
  // through the replay harness before anyone treats a plate-derived scale as settled.
  // A program row with no movement type is read by its name (inferMovementType); a row that
  // has one is believed. The bench beside OVR on 2026-10-02 arrived with null.
  const movementType = movementTypeProp ?? inferMovementType(exerciseName);
  // THE EQUIPMENT'S OWN CLASS FIRST; "plate" ONLY WHERE THE EQUIPMENT HAS NO CLASS OF ITS OWN.
  //
  // Until 2026-11-06 the posture branch came first: any lift whose height ruler is unreliable
  // asked for a plate, whatever it was performed with. The reasoning above is about a BARBELL
  // lying lift (loaded plates square in frame), and for a barbell the equipment map says plate
  // anyway, so the order never mattered until the first dumbbell lift was filmed beside the
  // sensor. The Single-Arm Dumbbell Row is bent_over, so it asked for a plate: 14 frames at 0.37
  // confidence, a lock held on 0 of 963 frames, and the object system -- which the retrained
  // detector has a dumbbell class FOR (430 labelled boxes, median box ratio 1.00 held out) --
  // spent the take looking for an object that was not in the scene. Rule #5: a tracker names the
  // object it expects, and a dumbbell row expects a dumbbell. A barbell bench, a barbell row and
  // every unmapped implement resolve exactly as before.
  const coreMlTrackingMode: string | undefined =
    (equipment ? COREML_TRACKING_MODE_BY_EQUIPMENT[equipment] : undefined)
    ?? (heightCalibrationUnreliable(exerciseName, movementType) ? "plate" : undefined);

  // OVERWATCH'S THREE NUMBERS FOR THIS LIFT, handed to the native arbiter with every capture.
  //
  // Scott, 2026-10-06: "Plumb the arbiter, and the overwatch is fine, it can learn to understand
  // the difference, what mattered was calibrating numbers not leaking to other numbers." Before
  // this, these three were per-lift in TypeScript and one shared value on the phone -- which is
  // where overwatch actually runs -- so a fitted number would have read as applied and not been.
  // Overwatch itself is untouched and stays ONE referee across every movement (Rule #3); only
  // the thresholds it compares against are the lift's own. Absent, the native side uses the same
  // defaults it always has (AvTrackerArbiter.reset).
  //
  // AND SINCE 2026-11-23 THEY ARE THE NEWEST LEARNED VERSION FOR THIS LIFT, when one exists
  // (shared/overwatch-learning.ts): overwatch's settings are learned between takes from every
  // recorded take scored against the OVR, and fixed during a take so it replays the same. With no
  // learned version these are the registry's values exactly as before. `overwatchVersion` is
  // written into the take's diagnostics so every capture says which overwatch it ran on.
  const { arbiterTunables, overwatchVersion } = useMemo(() => {
    const { values } = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName));
    const { settings, version } = overwatchSettingsFor(exerciseName, values);
    return { arbiterTunables: settings, overwatchVersion: version };
  }, [exerciseName]);

  useEffect(() => {
    if (!open) return;
    setSaving(false);
    setUploadProgress(0);
  }, [open]);

  // Shared by both failure branches below (calibration failed, or
  // summarizeTrackedSet couldn't produce a trustworthy read) -- the coach
  // still wants a video of every set even with no trustworthy numbers to go
  // with it, same reasoning as ArBarTrackerDialog/AvJumpTrackerDialog's own
  // near-identical branches.
  // THE SET COMES BACK NOW. THE VIDEO CATCHES UP ON ITS OWN.
  //
  // Every path below used to AWAIT the upload before handing the metrics up and closing, so the
  // athlete stood watching a bar for a file that has nothing to do with their numbers -- counted
  // at about 22 seconds on a 1080p/120fps take, 2026-09-22: "22 seconds is far too long."
  //
  // The analysis is finished by the time any of this runs. So the set is handed up and the
  // dialog closes immediately, and the upload continues in the background: when it lands,
  // attachUploadedVideoInBackground links it to the set by row id (tuple fallback) and announces
  // it, which is the same path a Wi-Fi-queued clip already takes. An open workout page patches
  // its own copy from that event -- without it the next autosave would overwrite the day and
  // take the fresh attachment with it.
  //
  // `videoContext.reattach` is what makes the link possible. Without it the clip lands in the
  // Video Bank's unattached list rather than on the set, which is the existing behaviour for a
  // clip whose target is unknown -- worse than attaching, far better than making somebody wait.
  function uploadInBackground(
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }>,
    context: VideoRecordContext,
  ) {
    void uploadPromise
      .then(async (result) => {
        if (result.status === "queued") {
          if (!hasWarnedAboutQueueing()) {
            markWarnedAboutQueueing();
            toast.info(
              t("No Wi-Fi, the video is saved on your device and will upload for your coach once connected. You can also send it manually from the Video Bank."),
              { duration: 10000 },
            );
          }
          return;
        }
        await attachUploadedVideoInBackground(context, result.url);
      })
      .catch((err) => {
        const detail = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
        // The SET is already saved by this point, which is the whole intent -- this toast is
        // about the clip alone, and says so rather than reading as a lost set.
        toast.error(t("Your set saved, but the video didn't: {detail}", { detail }));
      });
  }

  async function saveEmptyAndWarn(
    blob: Blob,
    message: string,
    captureDeviceInfo: CaptureDeviceInfo,
    trackingDiagnostics: TrackingDiagnostics,
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
    forSetNumber: number,
  ) {
    const emptyMetrics: RepMetrics = { ...EMPTY_REP_METRICS, captureDeviceInfo, trackingDiagnostics };
    if (recordVideo && uploadPromise) {
      try {
        toast.error(t("{message} (Video uploading for your coach.)", { message: t(message) }));
        onCapture(emptyMetrics, undefined, forSetNumber);
        closeAfterTake();
        uploadInBackground(uploadPromise, videoContext ?? { label: exerciseName });
      } catch (err) {
        const detail = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
        toast.error(t("{message} And the video didn't save either: {detail}", { message: t(message), detail }));
        // THE TAKE STILL HAPPENED, EVEN IF ITS CLIP DID NOT ARRIVE.
        //
        // This used to toast and stop: no onCapture, no close. The metrics AND the
        // trackingDiagnostics blob -- the only record of WHY this capture was refused -- were
        // dropped on the floor because a separate thing, the video upload, failed. The set
        // kept its typed reps and weight and nothing anywhere said a camera had ever been
        // pointed at it, so the take vanished from the tracking report too.
        //
        // The asymmetry is the tell: finishWithRecording's own catch (the SUCCESS path) has
        // always called onCapture here and closed. So a good capture survived a failed upload
        // and a refused one did not -- exactly backwards, since the refused take is the one
        // whose diagnostics somebody needs to read.
        onCapture(emptyMetrics, undefined, forSetNumber);
        closeAfterTake();
      } finally {
        setSaving(false);
      }
    } else {
      toast.error(t(message));
      // Same reasoning as the catch above, for the no-video case: a refused take with no clip
      // to upload still produced a diagnostics record, and dropping it here left the set looking
      // as though the camera had never run. This branch only ever toasted.
      onCapture(emptyMetrics, undefined, forSetNumber);
      closeAfterTake();
    }
  }

  // A capture that has real numbers, just not the ones that need a scale.
  //
  // The whole-set durations and the velocity-loss percentage go into their own real columns --
  // every one of those is a time or a ratio, so it means the same thing with or without
  // calibration. Everything that would need metres stays at the empty value it already had.
  // The per-rep detail rides in trackingDiagnostics rather than repBreakdown: that type's
  // velocity fields are non-null and read by every chart downstream, so widening them to carry
  // a null for this one case would push the question onto all of them.
  /// A TAKE WHOSE SCALE IS SUSPECT STILL SAVES ITS NUMBERS.
  ///
  /// Same shape as saveScaleFreeAndWarn, and the opposite decision: that one withholds the
  /// metres because there is no ruler at all, this one keeps them because there IS a ruler and
  /// the only thing known about it is that it is probably off by a factor. Under
  /// "THE CAMERA NEVER REJECTS A TAKE" that factor is the most useful thing in the capture --
  /// it is the number a bar sensor can be held against. The accuracy caveat already sits on
  /// every surface that displays one of these, so the reader is warned; withholding tells them
  /// nothing and leaves nobody able to find the fault.
  async function saveTrackedAndWarn(
    blob: Blob,
    metrics: RepMetrics,
    captureDeviceInfo: CaptureDeviceInfo,
    trackingDiagnostics: TrackingDiagnostics,
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
    forSetNumber: number,
    // THE SKELETON GOES UP WITH A SUSPECT TAKE TOO (2026-12-11, round thirty-seven). The right
    // single-arm row was saved as scale_suspect with no skeleton frames, so the one take whose
    // wrist read 4.4m away has no per-frame body record to say where it went. A take the pipeline
    // doubts is the one whose record matters most.
    skeletonFrames: PoseFrame[] | null,
  ) {
    const withDiagnostics: RepMetrics = { ...metrics, captureDeviceInfo, trackingDiagnostics };
    if (recordVideo && uploadPromise) {
      onCapture(withDiagnostics, undefined, forSetNumber, skeletonFrames);
      closeAfterTake();
      uploadInBackground(uploadPromise, videoContext ?? { label: exerciseName });
      return;
    }
    onCapture(withDiagnostics, undefined, forSetNumber, null);
    closeAfterTake();
  }

  async function saveScaleFreeAndWarn(
    blob: Blob,
    scaleFree: ScaleFreeMetrics,
    message: string,
    captureDeviceInfo: CaptureDeviceInfo,
    trackingDiagnostics: TrackingDiagnostics,
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
    forSetNumber: number,
    skeletonFrames: PoseFrame[] | null,
  ) {
    const metrics: RepMetrics = {
      ...EMPTY_REP_METRICS,
      // Explicitly null, not the zeros EMPTY_REP_METRICS carries. A zero is a different lie from
      // a blank: a coach reading a bench set would see 0 m/s and 0cm of range rather than an
      // empty cell, and a chart plots it. These are the fields that genuinely could not be
      // measured without a scale, so they say so.
      peakVelocityMps: null,
      meanVelocityMps: null,
      barPathDeviationCm: null,
      romCm: null,
      concentricSeconds: scaleFree.concentricSeconds,
      eccentricSeconds: scaleFree.eccentricSeconds ?? 0,
      velocityLossPercent: scaleFree.velocityLossPercent,
      captureDeviceInfo,
      trackingDiagnostics: { ...trackingDiagnostics, scaleFree },
    };
    const summary =
      scaleFree.velocityLossPercent != null
        ? t.plural(scaleFree.repCount, "Got {count} rep, tempo and {loss}% velocity loss.", "Got {count} reps, tempo and {loss}% velocity loss.", {
            loss: Math.abs(Math.round(scaleFree.velocityLossPercent)),
          })
        : t.plural(scaleFree.repCount, "Got {count} rep, tempo.", "Got {count} reps, tempo.");
    const full = t("{message} {summary}", { message: t(message), summary });
    if (recordVideo && uploadPromise) {
      try {
        // Same as the refusal path above: the set is handed up and the dialog closes now, and
        // the clip attaches itself when it lands. See uploadInBackground.
        toast.warning(t("{message} (Video uploading for your coach.)", { message: full }));
        onCapture(metrics, undefined, forSetNumber, skeletonFrames);
        closeAfterTake();
        uploadInBackground(uploadPromise, videoContext ?? { label: exerciseName });
      } catch (err) {
        const detail = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
        toast.error(t("{message} And the video didn't save either: {detail}", { message: full, detail }));
        onCapture(metrics, undefined, forSetNumber);
        closeAfterTake();
      } finally {
        setSaving(false);
      }
    } else {
      toast.warning(full);
      onCapture(metrics, undefined, forSetNumber);
      closeAfterTake();
      setSaving(false);
    }
  }

  async function stopTracking() {
    // Captured once, up front -- every callback below (onAnalysisStarted, onCapture,
    // onProcessingSettled) uses this same value for the whole lifetime of this one Stop Set,
    // never the `setNumber` prop's possibly-since-changed live value. See this dialog's own prop
    // comment on why: this dialog now closes and returns control to the athlete before analysis
    // finishes, so they can legitimately be tracking a different set by the time any of this
    // settles.
    const forSetNumber = setNumber;
    cameraOpenedAtLastStopRef.current = cameraOpenedCountRef.current;
    try {
      // Starts the upload the instant the recording exists rather than after analysis also
      // finishes, so the two run concurrently -- see use-av-body-tracking.ts's own onBlobReady
      // comment. saveEmptyAndWarn and finishWithRecording's own success path both just await
      // this same in-flight upload instead of starting a fresh one once they're ready for it.
      let uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null = null;
      const result = await stopRecordingAndAnalyze({
        // The lift's learned way of reading MediaPipe beside Apple's skeleton (second-skeleton-learning.ts).
        liftName: exerciseName ?? undefined,
        bodyModel: (bodyModel ?? null) as StoredBodyModel | null,
        onAnalysisProgress: (percent) => onAnalysisProgress?.(forSetNumber, percent),
        trackingMode: coreMlTrackingMode,
        // Overwatch's three thresholds for THIS lift -- see arbiterTunables above. Sent at Stop
        // as well as at Record, because the file path resets them separately (both entry points
        // call AvTrackerArbiter.reset, or a take analysed from a file would keep whatever the
        // last live capture set).
        arbiterTunables,
        // Same strides at Record and at Stop, so the live feeder and the file feeder stay one
        // measurement. See BAR_SENSOR_STRIDES.
        ...BAR_SENSOR_STRIDES,
        // Always provided now (not just when recordVideo) -- recording has stopped and the slow
        // on-device analysis pass is about to start regardless of whether a video gets uploaded,
        // and closing the dialog here (rather than leaving the athlete staring at "Analyzing
        // recording...") is the whole point of this redesign, not something to skip when there's
        // no video.
        // BACK OUT OF THE CAMERA HERE, THE INSTANT THE RECORDER STOPS.
        //
        // This used to hang off onBlobReady, which sounded early and was not: turning the
        // recording into an uploadable Blob means a 720p re-encode of a 28-second 120fps movie
        // plus reading its bytes across the bridge, and every second of that ran with the camera
        // still on screen under "Analyzing recording -- 0 frames processed...". Scott, 2026-09-22:
        // "Why am I still getting that weird screen after I hit stop, we got rid of that weeks
        // ago, the camera should instantly close and go back to the workout screen."
        //
        // Closing is safe and always was: tracker dialogs are mounted through lazyDialog and STAY
        // mounted after close (see CLAUDE.md), precisely so a save path can finish after this
        // call. The set card takes over from here -- onAnalysisStarted has already put this set
        // into the processing list, and the analysis and upload report onto that card.
        onRecordingStopped: () => {
          onAnalysisStarted(forSetNumber);
          onOpenChange(false);
        },
        // Fires later, when the re-encoded copy is in hand. By now the camera is long gone and
        // the analysis is already running; this only starts the upload alongside it.
        onBlobReady: (blob) => {
          if (recordVideo) {
            setSaving(true);
            setUploadProgress(0);
            const filename = videoFilenameForBlob(blob, "form-check");
            uploadPromise = uploadOrQueueVideo(
              blob,
              filename,
              videoContext ?? { label: exerciseName },
              reportUploadProgress(forSetNumber),
            );
          }
        },
      });
      if (!result) {
        // Analysis failed or was cancelled, but the upload above doesn't know or care -- it never
        // depended on analysis succeeding. Left alone it would still finish in the background with
        // no set to attach it to, so wait for it and hand it over anyway, same "the clip is worth
        // keeping even without numbers" reasoning as saveEmptyAndWarn below.
        const inFlightUpload = uploadPromise as Promise<
          { status: "uploaded"; url: string } | { status: "queued" }
        > | null;
        // THE SALVAGE IS UNCONDITIONAL. It used to sit INSIDE `if (inFlightUpload)`, so a take whose
        // analysis fell over with no upload in flight returned here having done nothing at all -- no
        // onCapture, no row, no diagnostics, not even a debug line. Scott, 2026-11-09, on a back squat
        // he filmed and lost: "Didn't save my back squat ... It didn't show up in the debug or in the
        // diagnostics." A filmed set came out identical to one nobody pointed a camera at, which is the
        // exact failure Rule #1 exists to refuse, and it was reachable two ways: video recording off,
        // or -- the common one -- the analysis throwing BEFORE onBlobReady ever fired, since the
        // re-encode is awaited AFTER the analysis rather than before it.
        let salvagedVideoUrl: string | undefined;
        if (inFlightUpload) {
          try {
            const uploadResult = await inFlightUpload;
            salvagedVideoUrl = uploadResult.status === "uploaded" ? uploadResult.url : undefined;
          } catch {
            // The clip did not make it either. The ROW still does: handing up the empty metrics records
            // that a capture was attempted and came back with nothing, which the tracking report can
            // show somebody, where an absence is invisible by construction.
          }
        }
        logDebug(
          "CAM",
          `analysis produced nothing; saving the set anyway (video ${inFlightUpload ? (salvagedVideoUrl ? "attached" : "queued or failed") : "not recorded"})`,
        );
        toast.error(
          inFlightUpload
            ? t("Couldn't finish analyzing this take, but your video was saved for your coach.")
            : t("Couldn't finish analyzing this take. The set was saved without numbers."),
        );
        onCapture(
          { ...EMPTY_REP_METRICS, trackingDiagnostics: analysisFailedDiagnostics(lastAnalysisFailure(), declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null })) },
          salvagedVideoUrl,
          forSetNumber,
        );
        setSaving(false);
        closeAfterTake();
        return;
      }
      await runMetricsStep({
        run: () =>
          finishWithRecording(
            result.blob, result.rawFrames, result.skeletonFrames, result.captureDeviceInfo, result.recordingStats, uploadPromise, forSetNumber, result.plateRead,
          ),
        handedUp: () => handedUpFor(forSetNumber),
        framesRead: result.rawFrames.length,
        uploadPromise,
        log: (line) => logDebug("CAM", line),
        salvage: (failure, videoUrl) => {
          toast.error(t("Couldn't finish analyzing this take. The set was saved without numbers."));
          onCapture({ ...EMPTY_REP_METRICS, trackingDiagnostics: analysisFailedDiagnostics(failure, declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null })) }, videoUrl, forSetNumber, result.skeletonFrames);
          setSaving(false);
        },
      });
    } finally {
      // Fires no matter which of the paths above was taken -- see this dialog's own prop
      // comment on onProcessingSettled for why this is deliberately separate from onCapture.
      onProcessingSettled(forSetNumber);
    }
  }

  async function finishWithRecording(
    blob: Blob,
    rawFrames: NativePoseFrame[],
    skeletonFrames: PoseFrame[],
    captureDeviceInfo: CaptureDeviceInfo,
    recordingStats: {
      frameCount: number;
      trackedFrameCount: number;
      elapsedSeconds: number;
      readerStatus?: string;
      assetDurationSeconds?: number;
      // See AvObjectLockTelemetry. The caller already passes the whole AvAnalysisResult here;
      // this type only ever narrowed it, and these two were being dropped on the floor at the
      // narrowing rather than anywhere interesting.
      objectLock?: AvObjectLockTelemetry;
      objectLockSecondary?: AvObjectLockTelemetry;
      // The phone's roll over the take, from CoreMotion -- the movement axis is gravity, and
      // this is how the analysis knows the image vertical is gravity. See reconcileMovementAxis.
      cameraRollDeg?: number;
      cameraPitchDeg?: number;
      // The fourth camera system's reading, taken at Record (AvLidarFloorScan).
      lidarFloor?: LidarFloorScan;
      lidarFloorUnavailableBecause?: string;
      lidarScene?: import("@/lib/native-av-preview").AvLidarScene;
      lidarRecheck?: import("@/lib/lidar-floor-ruler").LidarFloorScan;
      lidarRecheckUnavailableBecause?: string;
      lidarRecheckScene?: import("@/lib/native-av-preview").AvLidarScene;
    },
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
    forSetNumber: number,
    // The plate's own reading of the saved clip (plate-reader-runner.ts); null on a lift with no plates.
    plateRead: PlateReaderResult | null = null,
  ) {
    const calibrationInput = rawFrames.map((f) => ({ worldLandmarks: visionJointsToWorldLandmarks(f) }));
    // Athlete-height calibration measures head-to-ankle and calls it standing height. That
    // identity requires an UPRIGHT body, so for a movement performed lying down it is invalid
    // at every camera angle -- there is no prop position that makes it correct.
    //
    // It has to be refused by NAME, not by inspecting the frames. Two shipped attempts to
    // detect the posture geometrically were defeated by real footage, and a simulation over 48
    // realistic prop positions (camera 0.4-2.0m behind the toes, 0.15-0.90m high, 0-20 degrees
    // of pitch) shows why the current state is worse than it looks: 25 of the 48 PUBLISHED a
    // height-derived range of motion, from 6.1cm to 75.4cm against a true 39.4cm, and
    // implausibleRangeOfMotion caught none of them. The athlete's reported 154 / 180.5 / 299cm
    // were the visible tail of a much larger silent band. The flip between refusing and
    // silently publishing sits at a camera height of ~0.47m -- the height of the bench itself,
    // so moving the phone from the floor to an adjacent bench turns a loud refusal into a
    // confident 72cm.
    //
    // Refusing costs a bench set its numbers until an in-plane reference is built (see
    // docs/camera-tracking-notes.md). Publishing a number that is wrong by anywhere from -85%
    // to +91%, with no indication, costs more.
    // Widened from "is this lift done lying down?" to "is the athlete standing at full length?"
    // -- see CameraPosture in exercise-camera-profile.ts. The case that was getting through was
    // seated: a seated athlete passes uprightEnough (which tests DIRECTION, not length) while
    // spanning only ~0.77 of their standing height, so the scale came out ~30% large on every
    // seated press, pulldown, row and leg machine, quietly enough to clear every other check.
    const posture = postureForExercise(exerciseName);
    /* THE RULER UNCERTAINTIES THIS LIFT WAS HANDED, READ BY THE BLEND THAT USES THEM.
     *
     * These four numbers are per-lift in shared/camera-tunables-by-lift.ts, and until now the
     * ONLY four reads of those fields anywhere in the repo were the four that write them into
     * the export. The candidates below were built from the module constants instead, so the
     * download reported "the ruler uncertainties THIS lift was handed" and the blend had used
     * different ones. An entry in FITTED_OVERRIDES would have read as applied and not been --
     * the worst version of this, because it is invisible and it is confirmed by the export.
     *
     * Reading them here costs nothing today (every record still carries the shared value, and
     * FITTED_OVERRIDES is empty), and it is the whole point of the registry: the day one of
     * these IS fitted on a lift, it moves that lift and no other. Rule #3 is untouched --
     * reconcileScaleEstimates stays one blend across every movement, and only the variances it
     * is handed are the lift's own. */
    const scaleTunables = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName)).values;
    // What the FRAMES say about posture, recorded beside what the name claims. Measures only;
    // see measurePostureFromFrames for why it never overrides the profile.
    const measuredPosture = measurePostureFromFrames(calibrationInput);
    // movementType is passed as well as the name: the name patterns are a list of spellings and
    // the library keeps growing, so the taxonomy backstops the floor and hold work whose name
    // gives nothing away (a plank, a bird dog, a stretch).
    const canUseHeight = !heightCalibrationUnreliable(exerciseName, movementType);
    const heightScaleFactor = canUseHeight ? calibrateFromFrames(calibrationInput, heightIn) : null;
    // Plate-based scale (see plateScaleFromFrames' own comment) only ever has something to find
    // when coreMlTrackingMode was "plate" for this clip -- everything else leaves this null and
    // heightScaleFactor decides alone, unchanged from before this existed. When BOTH resolve
    // (a bench-press set where the athlete's feet happened to still be in frame, say), average
    // them -- two independent reads agreeing is stronger evidence than either alone, the same
    // reasoning applyCoreMlCorroboration and medBallTrustScore already apply elsewhere in this
    // codebase to exactly this "two signals, not one" situation.
    const plateScaleRaw = plateScaleFromFrames(rawFrames, coreMlTrackingMode);
    // See plateReadIsPlausibleAgainstGrip. Dropped here rather than left for
    // rejectImplausibleScales, which needs a measured body and therefore cannot help on the one
    // take shape where the plate is the only source.
    const gripWidthPx = gripWidthPxFromFrames(rawFrames);
    // A one-arm lift has no grip: one hand works, the other is braced. Its wrist-to-wrist span
    // judges no ruler (round nineteen, 2026-11-17; see the shoulder ruler's call below).
    const gripForRulers = laterality === "unilateral" ? null : gripWidthPx;
    // A DISC THAT READS AS A DISC NEEDS NO SECOND OPINION FROM THE HANDS.
    //
    // The grip check divides the plate's pixel size by the span between the wrists. That span is
    // only a ruler when the grip line is broadside; the moment the camera moves off square to the
    // bar it foreshortens, the denominator collapses, the ratio shoots up, and a perfectly good
    // plate is thrown out for being "the wrong size next to that grip". Measured on Scott's
    // bench sets, 2026-09-22: ratios of 2.22x and 4.51x against a window of 0.45-2.0, with hands
    // reading 152px apart where a real bench grip is 55-60cm.
    //
    // But the object tracker already reports something the camera angle cannot fake. A plate is
    // a circle, and a circle photographed from any direction projects to an ellipse -- so a box
    // that comes back NEARLY SQUARE can only be a disc seen close to face-on, and a disc seen
    // face-on is a 450mm ruler measured on its true diameter. Nothing about the athlete is
    // needed to know that, which is the point: the two trackers are equal, and the object one
    // does not have to ask the body's permission to be believed when its own evidence is this
    // direct.
    //
    // So the grip check still runs -- it is the thing that catches a rack plate at twice the
    // athlete's distance -- but only on a box whose shape leaves the size in doubt. Scott,
    // shown a photo of his own setup with one plate reading as a clean circle: "I will be
    // benching from this angle, make it work."
    const plateAspect = plateScaleRaw?.shape.aspectRatio ?? 0;
    const plateToGripRatio =
      plateScaleRaw != null && gripWidthPx != null && gripWidthPx > 0
        ? plateScaleRaw.measured / gripWidthPx
        : null;
    const plateReadsAsADisc =
      plateAspect >= PLATE_DISC_ASPECT_LOW
      && plateAspect <= PLATE_DISC_ASPECT_HIGH
      // See PLATE_DISC_MAX_GRIP_RATIO. Unmeasurable grip means nothing to bound against, and the
      // shape is then the only evidence there is, so the bypass stands.
      && (plateToGripRatio == null || plateToGripRatio <= PLATE_DISC_MAX_GRIP_RATIO);
    // A DISC IS EXCUSED FOR READING TOO BIG BESIDE THE HANDS, NEVER TOO SMALL (2026-11-24, round
    // twenty-seven). The bypass above exists because a foreshortened grip line SHRINKS the
    // denominator, which can only push the ratio UP. Nothing about the camera angle makes a
    // plate read smaller than the hands holding its bar: a plate under PLATE_TO_GRIP_RATIO_LOW is
    // boxed small or is a different plate further from the lens. The bench at 0.5x, set 2: a disc
    // (aspect 0.94) at 0.333 grips, boxed at 0.55 of its real size, waved through by the bypass,
    // carried 85% of the scale and read the set +75%.
    const plateTooSmallForItsGrip = plateToGripRatio != null && plateToGripRatio < PLATE_TO_GRIP_RATIO_LOW;
    const plateFailedGripCheck =
      plateScaleRaw != null
      && (!plateReadsAsADisc || plateTooSmallForItsGrip)
      && !plateReadIsPlausibleAgainstGrip(plateScaleRaw.measured, gripWidthPx);

    // IS IT THE RIGHT SHAPE, AND IS IT ANYWHERE NEAR THE ATHLETE.
    //
    // The size ratio above is a real cross-check and it catches the gross case -- the 497px read
    // that took a whole bench set's numbers with it. What it cannot catch is the common one. Its
    // window spans 0.45 to 2.0 (PLATE_TO_GRIP_RATIO_LOW/HIGH), more than a factor of four,
    // because a plate genuinely can appear at very different sizes; a plate on the rack at twice the athlete's distance reads at about half
    // the pixels and sails straight through.
    //
    // Shape and position are what separate those two, and both were ALREADY BEING MEASURED. The
    // aspect ratio and the median box centre have been written into the diagnostics blob since
    // the reference-object work landed, precisely so a human could work out after the fact why a
    // take's numbers had come out wrong. Nothing ever read them back. The measurement was never
    // the missing piece.
    //
    // Same rule as the native per-frame gate, same file, same threshold -- see
    // referenceObjectVerdict and shared/tracker-arbiter.ts. That is what makes this a
    // unification rather than a second opinion: the object tracker is being held to one standard
    // in both places, and the standard is the body.
    const bodyRef = takeBodyReference(rawFrames);
    // The aspect ceiling is THIS lift's (round eleven, 2026-11-06): a bench's plate is seen
    // from the foot of the bench and reads 1.9-2.0 on every take, a press's or a row's "plate"
    // at that aspect is the torso. See referenceObjectVerdict and FITTED_OVERRIDE_EVIDENCE.
    const plateShapeVerdict = plateScaleRaw
      ? referenceObjectVerdict({
          shape: plateScaleRaw.shape,
          anchor: bodyRef.anchor,
          yardstick: bodyRef.yardstick,
          frameWidth: bodyRef.frameWidth,
          frameHeight: bodyRef.frameHeight,
          maxPlateAspectRatio: scaleTunables.maxPlateAspectRatio,
        })
      : null;
    // Every reason, not the first one. A read that is both the wrong shape AND in the wrong place
    // is a different diagnosis from one that is merely oblique, and the report shows both.
    const plateRejectedReasons: string[] = [
      ...(plateFailedGripCheck ? ["size_vs_grip"] : []),
      ...(plateShapeVerdict?.reasons ?? []),
    ];
    const plateScale = plateRejectedReasons.length > 0 ? null : plateScaleRaw;

    // WHAT THE OBJECT GATE THREW AWAY, AND WHETHER THE RULER THAT THREW IT AWAY WAS INTACT.
    //
    // Both plate gates above -- `size_vs_grip` and the shape verdict's `too_large_for_a_plate` --
    // are measured against the BODY, which is the design (Rule #3: the object is judged by a
    // signal the object tracker has no hand in). On the bench press of build 632 that gate threw
    // away a plate detected on 18 frames at 0.88-1.00 confidence with an aspect ratio of 0.80,
    // which is a disc, and the scale then fell to body rulers alone on the one posture where
    // every body ruler is foreshortened. The take read 39.3% low.
    //
    // The gate may still have been right -- that box was 457px, and a 45cm plate at 457px implies
    // 0.98e-3 m/unit, which would have read the set at 5.9cm, far worse. So this does NOT reopen
    // the gate and nothing here changes a number. What it records is the two things nobody could
    // read afterwards:
    //
    //   - `gripAcrossBodyFraction`: how much of the measured grip span lies ACROSS the body
    //     rather than along it. A supine athlete filmed from the side has both wrists stacked
    //     down the lens, so the yardstick EVERY object gate is measured against collapses -- and
    //     a collapsed yardstick makes every plate look too large. Near 1 is an intact yardstick;
    //     small means the gate was judging with a broken ruler, whatever its verdict.
    //   - `plateScaleIfAdmitted`: the scale the refused plate would have produced. Without it a
    //     refusal cannot be scored against the sensor at all, which is why three sessions of
    //     `plateRejectedReasons` have been unactionable.
    //
    // Same rotation-invariance as assessSubjectFacing, fixed the same day, and for the same
    // reason: a span measured along the image means something different once the body turns.
    const objectGateDiagnostics = (() => {
      const grip = gripAcrossBodyFractionFromFrames(calibrationInput);
      return {
        gripAcrossBodyFraction: grip,
        plateScaleIfAdmitted:
          plateScaleRaw?.scale != null ? Math.round(plateScaleRaw.scale * 1e8) / 1e8 : null,
        rejectedReasons: plateRejectedReasons,
        appliedCorrection: false as const,
        // Filled below, where the take's own blended scale is known. Null here rather than
        // absent so the shape of this object never depends on how far the take got.
        plateBoxLongEdgePx: plateScaleRaw?.measured != null
          ? Math.round(plateScaleRaw.measured * 10) / 10
          : null,
        expectedPlateLongEdgePx: null as number | null,
        plateBoxToExpectedRatio: null as number | null,
      };
    })();

    // SHOULDER BREADTH, WHERE THE BODY'S LENGTH IS UNAVAILABLE.
    //
    // A bench press was refused outright, on the exercise's NAME: lying down means height cannot
    // give scale, so no scale, so no numbers, on every bench anyone will ever film. That is a
    // policy rather than a measurement, and no camera angle could satisfy it -- which is exactly
    // what made it indefensible. "This lift is done lying down" is not a fault an athlete can
    // fix, and a bench press is not an exotic case to opt out of.
    //
    // The refusal was right about one thing and wrong about what followed from it. A lying
    // athlete's LENGTH genuinely is unmeasurable from the end of a bench -- it points at the lens.
    // Their shoulder breadth is not: it sits perpendicular to that axis, so it is broadside in
    // precisely the framing that ruins the length, and the tracker holds both shoulders through
    // the whole set. The measurement was there the entire time and the code declined to look at
    // it. See shoulderWidthScaleFromFrames.
    //
    // Only as a fallback, and never averaged with a length read: it is a looser estimate
    // (biacromial-to-height varies by build, so a broad lifter and a narrow one of the same
    // height differ by around a tenth), and blending it with a good read would spread its
    // uncertainty into a number that did not have any.
    // EVERY SOURCE IS COMPUTED, THEN THEY ARE COMPARED.
    //
    // Scale used to be a waterfall: the plate, else the athlete's height, else their shoulders,
    // with the later ones not even evaluated once an earlier one answered. So the pipeline held
    // at most one opinion about how big a pixel is, and no way to tell a good reading from a bad
    // one. That is exactly how a shoulder-derived scale six times too small reached a screen --
    // there was no second opinion to check it against, and the two detectors that could have
    // provided one were never asked.
    //
    // All three run now and reconcileScaleEstimates compares them: agreement between independent
    // sources is the strongest evidence available here, and disagreement is the signal that
    // something is wrong, which is worth far more than a single confident-looking number.
    const shoulderScale = shoulderWidthScaleFromFrames(
      calibrationInput,
      heightIn,
      posture,
      scaleTunables.maxShoulderSpanSpread,
      // The grip from the same frames, so this ruler can state the one noise term it cannot see
      // from its own span -- see the foreshortening floor in shoulderWidthScaleFromFrames. It
      // only ever loosens the ruler, and a take with no grip behaves exactly as before.
      // NOT ON A UNILATERAL LIFT (round nineteen, 2026-11-17): there the wrists are a braced hand
      // and a working one, so their span is not a grip and the floor it implies is noise. It
      // loosened the single-arm row's shoulder ruler to 0.44-0.46 on both sides and the rows
      // shipped -25.8% / -16.9%; at the plain floor they read -2.4% / +4.0%.
      gripForRulers,
      scaleTunables.biacromialToleranceFraction,
    );
    // A measured grip needs no detector, no full body in frame and no population average, so it
    // is computed on every take where the athlete has given one -- the framing that defeats the
    // other rulers does not reach it.
    // NO TYPED GRIP. Scott, 2026-09-30: "Every bench will be different. Different arms,
    // different lengths, different widths, we need to measure regardless." The athlete's
    // profile no longer carries a grip width and nothing here is told one; a grip ruler, when
    // it exists, is one the camera measured (see CLAUDE.md, "The camera measures the athlete").
    // (gripWidthScaleFromFrames stays in pose-tracking.ts for the day a grip is measured by the
    // camera; nothing calls it with a typed number any more.)

    // THE ATHLETE'S OWN BONES, READ BACK AS A RULER. This is the payoff for learning them.
    //
    // A bone learned on an earlier take that had a plate, a gravity reading or a tape-measured
    // grip is a known distance in metres. This take measures the same bone in units, and the two
    // give a scale -- with no plate in shot, no full body in frame and no population average.
    // That is the case a bench filmed from the foot of the bench has always been, and the reason
    // it has had one uncorroborated ruler all week.
    //
    // The longest converged limb wins. A longer bone is a smaller fractional error for the same
    // landmark noise, which is the same argument that makes a full-body height read better than
    // a shoulder span.
    // The bones' longest 2D projections, in the tracker's units -- read once and handed to both
    // rulers that divide a known length by it (the learned limb model and the 3D skeleton), so the
    // two cannot measure the same bone two different ways.
    const limbSpansUnits = measureLimbSpansInUnits(calibrationInput);
    // THE ATHLETE'S OWN REMEMBERED BONES FOR THIS LIFT (2026-11-16) -- see
    // shared/athlete-body-model.ts. Read on every take and written into the diagnostics; it joins
    // the blend only on a lift that has earned it (LIFTS_WHERE_THE_BODY_MODEL_VOTES).
    const bodyModelReading = readBodyModel(
      (bodyModel as StoredBodyModel | null | undefined)?.byLift?.[exerciseName] ?? null,
      limbSpansUnits,
    );
    // The same athlete's LiDAR-measured bones from their OTHER lifts: recorded, never voting.
    const bonesFromOtherLifts = bonesAcrossLifts(bodyModel as StoredBodyModel | null | undefined, exerciseName);
    const acrossLiftsReading = readBodyModel(bonesFromOtherLifts.model, limbSpansUnits);
    // THE ATHLETE'S ONE SKELETON, TAUGHT BY EVERY LIFT (athleteSkeleton, 2026-12-07). Its bones are
    // measured where the athlete stood for the lift, not on the walk to it (framesAtTheLift), for
    // reading here and for teaching below. Recorded on every take. Once two or more of its bones
    // have settled and can be seen, it votes in this take's scale as one more ruler (Scott: "have
    // the camera use those readings"); it never leads, and the take still measures and teaches.
    const liftFrames = framesAtTheLift(calibrationInput, rawFrames.find((f) => f.frameHeight > 0)?.frameHeight ?? null);
    const skeleton = athleteSkeleton(bodyModel as StoredBodyModel | null | undefined);
    const skeletonReading = readBodyModel(skeleton.model, measureLimbSpansInUnits(liftFrames));
    const bodyModelVotes = LIFTS_WHERE_THE_BODY_MODEL_VOTES.includes(exerciseName);
    // It votes at the uncertainty it states only on a lift whose recorded readings beat the blend
    // (LIFTS_WHERE_THE_SKELETON_VOTES); everywhere else it still votes, at no tighter than
    // SKELETON_UNEARNED_UNCERTAINTY, so it is heard and cannot carry the blend (round thirty-nine).
    // A vote that has earned its place comes first: where this lift's own remembered bones vote
    // (LIFTS_WHERE_THE_BODY_MODEL_VOTES) and the skeleton has not earned its, the bones vote instead.
    const skeletonEarned = LIFTS_WHERE_THE_SKELETON_VOTES.includes(exerciseName);
    const skeletonVotes =
      skeletonReading != null &&
      skeletonReading.limbsVoting >= SKELETON_MIN_BONES_TO_VOTE &&
      (skeletonEarned || !(bodyModelReading && bodyModelVotes));
    const bodyModelScale = skeletonVotes
      ? {
          source: "body_model" as const,
          scale: skeletonReading.scale,
          uncertaintyFraction: skeletonEarned
            ? skeletonReading.uncertaintyFraction
            : Math.max(skeletonReading.uncertaintyFraction, SKELETON_UNEARNED_UNCERTAINTY),
        }
      : bodyModelReading && bodyModelVotes
        ? { source: "body_model" as const, scale: bodyModelReading.scale, uncertaintyFraction: bodyModelReading.uncertaintyFraction }
        : null;
    const shoulderScaleValue = shoulderScale.scale;
    // THE 3D SKELETON, IN METRES, ON THIS TAKE -- see body-3d-ruler.ts. A peer under overwatch
    // like every other candidate below; it decides nothing on its own.
    const body3DScale = body3DScaleFromFrames(
      rawFrames,
      heightIn,
      limbSpansUnits,
      scaleTunables.body3DCorrectedUncertainty,
    );
    // HOW MUCH OF THE MOVEMENT POINTED DOWN THE LENS -- see axis-foreshortening.ts. Measured off
    // the 3D pose that is already running, recorded, and applied to NOTHING.
    const axisForeshortening = measureAxisForeshortening(rawFrames);
    const body3DRulerDiagnostics = {
      limbs: body3DScale.limbs,
      heightSource: body3DScale.heightSource,
      referenceHeightM: body3DScale.referenceHeightM,
      framesUsed: body3DScale.framesUsed,
      rejectedBecause: body3DScale.rejectedBecause,
      method: body3DScale.method,
      medianWristDepthM: body3DScale.medianWristDepthM,
      // With the hands above and below the shoulders (round forty-one): perspective on a press.
      wristDepthAboveShouldersM: body3DScale.wristDepthAboveShouldersM ?? null,
      wristDepthBelowShouldersM: body3DScale.wristDepthBelowShouldersM ?? null,
      wristDepthFramesAbove: body3DScale.wristDepthFramesAbove ?? 0,
      wristDepthFramesBelow: body3DScale.wristDepthFramesBelow ?? 0,
      // The depth ruler, recorded beside the bones -- see depthRulerScale. The field of view is
      // the plugin's own "activeFormat set:" line; the long axis is the frame's larger side.
      frameWidth: bodyRef.frameWidth || null,
      frameHeight: bodyRef.frameHeight || null,
      depthRulerScale: depthRulerScale(
        body3DScale.medianWristDepthM,
        fovDegFromActiveFormat(extractCaptureDeviceInfo(diagLog).activeFormat),
        Math.max(bodyRef.frameWidth, bodyRef.frameHeight),
      ),
    };
    const body3DEstimate = body3DCandidate(body3DScale);
    // THE DEPTH RULER AS A CANDIDATE, zeroed by what two sensor-paired takes measured -- see
    // DEPTH_RULER_BIAS. A peer among the body rulers; overwatch picks agreement.
    const depthEstimate: ScaleEstimate | null =
      body3DRulerDiagnostics.depthRulerScale != null
        ? {
            source: "depth",
            scale: body3DRulerDiagnostics.depthRulerScale / scaleTunables.depthRulerBias,
            uncertaintyFraction: scaleTunables.depthRulerUncertainty,
          }
        : null;

    // A UNILATERAL LIFT'S POINT IS THE WORKING HAND, NOT A MIDPOINT -- see workingHandForUnilateral
    // in bar-tracking.ts. Decided once for the take off the raw wrist landmarks before the frame
    // loop, so every frame reads the same hand. A bilateral lift leaves it null and nothing below
    // changes; a unilateral take that cannot say (neither wrist seen on eight frames) runs the
    // midpoint rule as before and records the null, which is a sentence rather than a blank.
    const declaredSide: "left" | "right" | null = laterality === "unilateral" ? (side ?? null) : null;
    const measuredWorkingHand: "left" | "right" | null =
      laterality === "unilateral"
        ? workingHandForUnilateral(
            rawFrames.map((f) => {
              const wl = visionJointsToWorldLandmarks(f);
              const l = wl[POSE_LANDMARKS.LEFT_WRIST];
              const r = wl[POSE_LANDMARKS.RIGHT_WRIST];
              return {
                left: wristConfidence(wl, "left") > 0 && l && Number.isFinite(l.y) ? l.y : null,
                right: wristConfidence(wl, "right") > 0 && r && Number.isFinite(r.y) ? r.y : null,
              };
            }),
          )
        : null;
    // THE DECLARATION WINS, THE MEASUREMENT FILLS IN, THE DISAGREEMENT IS WRITTEN DOWN (round
    // thirty-two, 2026-12-01). The set row says which side the athlete filmed (Film Left / Film
    // Right, shared/unilateral-sides.ts); the take says which wrist travelled. Round eleven let
    // the measurement win, and across every unilateral take on record the two disagreed ONCE --
    // the 12-01 left row, whose rowing arm was on the far side of the body and under Vision's
    // visibility floor on 295 of 398 frames -- and the measurement was wrong: the trace followed
    // the braced hand on the bench and read reps of 2.0 and 0.19 m/s. The athlete's own tap is
    // the stronger witness, so it is the point and the measurement is recorded beside it. Where
    // no side was declared (a row saved before sides existed) the measured hand is used.
    const unilateralWorkingHand: "left" | "right" | null = declaredSide ?? measuredWorkingHand;
    const workingHandDisagreesWithDeclaredSide =
      measuredWorkingHand != null && declaredSide != null && measuredWorkingHand !== declaredSide;
    // The same hand is where LiDAR's ruler is carried to (round thirty-one, 2026-12-01).
    // THE FOURTH CAMERA SYSTEM: LiDAR's floor height before the take, turned into the athlete's
    // distance from the lens at their feet -- see lidar-floor-ruler.ts.
    // Since 2026-11-30 LiDAR is the main ruler when it has a reading (reconcileScaleEstimates),
    // and a take with no scan, no floor or no feet reads exactly as it did before (Rule #1).
    const lidarFovDeg = fovDegFromActiveFormat(extractCaptureDeviceInfo(diagLog).activeFormat);
    const lidarRuler = lidarFloorScale({
      scan: recordingStats.lidarFloor ?? null,
      scene: recordingStats.lidarScene ?? null,
      recheck: lidarRecheckOf(recordingStats),
      pitchDeg: recordingStats.cameraPitchDeg ?? null,
      rollDeg: recordingStats.cameraRollDeg ?? null,
      fovDeg: lidarFovDeg,
      frames: rawFrames,
      heightIn,
      // The bar is where the hands are, which at an angle is not where the feet are.
      // A ONE-ARM LIFT DONE BENT OVER IS READ AT THE FEET (round thirty-six, 2026-12-08). Carrying
      // the distance to the working wrist by the 3D pose put the hand at 0.53-0.80 of the feet's
      // distance on five row takes and read them 6-47% low against the OVR; the same five read at
      // the feet sit +1% to +17% (mean +8%), and the two 12-08 takes with no carry -5% and +27%.
      measureAt: unilateralWorkingHand && !postureAllowsHeightCalibration(posture) ? "feet" : "wrists",
      // With no feet in the picture the head gives the distance, on a lift that stands upright.
      standsUpright: postureAllowsHeightCalibration(posture),
      // A bar lift's feet stay on the floor: read them during the lift, not on the walk to the bar.
      feetStayOnTheFloor: true,
      // Standing, the bar is over the feet: its distance comes from geometry. A hinge keeps the
      // 3D pose ratio (the 11-30 RDL read +2.5% with it and -14% by geometry; one take, Rule #6).
      handsOverFeet: postureAllowsHeightCalibration(posture),
      // A standing lift stands tall, and a deadlift stands tall at its lockout: a floor scan that
      // saw little floor is checked against the athlete's own standing height there.
      standsTall: postureAllowsHeightCalibration(posture) || romBucketForExercise(exerciseName) === "deadlift",
      // A ONE-ARM LIFT IS MEASURED AT THE WORKING WRIST, not the average of both: the braced hand
      // pulled the single-arm row's distance toward the bench (round thirty-one, 2026-12-01).
      workingHand: unilateralWorkingHand,
    });
    // LIDAR'S LEARNED READING FOR THIS LIFT (shared/lidar-learning.ts): its habitual error against
    // the OVR taken out, adopted only once it brought this lift's earlier takes closer. No version
    // on record: the reading exactly as measured.
    const lidarLearned = lidarRuler.reading ? applyLearnedLidar(lidarRuler.reading, exerciseName, undefined, lidarReadAtOf(lidarRuler.reading), lidarLensOf(lidarFovDeg)) : null;
    const lidarEstimate = lidarLearned
      ? { source: "lidar" as const, scale: lidarLearned.scale, uncertaintyFraction: lidarLearned.uncertaintyFraction }
      : null;

    // Every candidate is checked against the athlete's own height before any of them is ranked --
    // see rejectImplausibleScales. A scale that puts a 5'10" lifter at sixteen inches tall is
    // measuring something other than what it thinks it is, and that is knowable from the footage
    // rather than from which source it came out of.
    // A HINGED BODY HAS NO USABLE LENGTH IN FRAME. The Pendlay row beside OVR, 2026-10-02: the
    // shoulder-to-ankle span of a torso held parallel to the floor, with the ankles behind the
    // plates, implied a 142-inch athlete for the shoulder ruler and a 39-inch one for the plate,
    // and the one ruler that survived (height, built on that same span) was 37% low. The grip
    // yardstick still runs; only the stature check stands down, and only for this posture.
    // AND NEITHER HAS A LYING ONE, OR A SEATED ONE. Round eleven, 2026-11-06: the bench beside the
    // OVR (135x8, build 714) read the nose-to-ankle span of a SUPINE athlete filmed from the foot
    // of the bench at 1011 units -- which at the scale the sensor requires is a 139-inch man --
    // and that span convicted the shoulder ruler (implied 163.6in) while keeping the two 3D rulers
    // that happened to sit under the 1.8x ceiling. The shoulder ruler was +17.8% and the pair it
    // left behind was -12.5%; together they bracket the sensor and read +2.5%. The rule the 10-06
    // shoulder fix stated in words -- "the body-length yardstick is consulted only where a body
    // length IS a stature" -- was written as `bent_over` alone, and a lying, seated or supported
    // athlete's span is not a stature either. So the stature yardstick runs exactly where the
    // height RULER may vote (postureAllowsHeightCalibration), because both read the same span as
    // a stature; the grip yardstick still runs on every posture. Costed on every stored take: the
    // only non-standing take in the corpus whose stature yardstick ever convicted anything is this
    // bench, so nothing else moves. Rule #1 in shape: a yardstick standing down only ever ADMITS.
    const bodySpanUnits = postureAllowsHeightCalibration(posture) ? impliedBodyLengthUnits(calibrationInput) : null;
    const scaleCandidatesRaw = [
      ...(plateScale != null
        ? [
            {
              source: "plate" as const,
              // The lift's own plate bias (round forty, plateScaleBias; 1 on every lift without one).
              scale: plateScale.scale * scaleTunables.plateScaleBias,
              uncertaintyFraction: plateScale.uncertaintyFraction,
            },
          ]
        : []),
      ...(lidarEstimate ? [lidarEstimate] : []),
      // THE ONE RULER THE ATHLETE SIMPLY TOLD US. See gripWidthScaleFromFrames.
      ...(body3DEstimate ? [body3DEstimate] : []),
      ...(depthEstimate ? [depthEstimate] : []),
      ...(bodyModelScale != null ? [bodyModelScale] : []),
      ...(heightScaleFactor != null
        ? [{ source: "height" as const, scale: heightScaleFactor, uncertaintyFraction: scaleTunables.heightRulerUncertainty }]
        : []),
      ...(shoulderScaleValue != null
        ? [
            {
              source: "shoulder_width" as const,
              scale: shoulderScaleValue,
              uncertaintyFraction: shoulderScale.uncertaintyFraction,
            },
          ]
        : []),
    ];
    const { kept: plausibleScales, rejected: implausibleScales, abstained: yardsticksAbstained } = rejectImplausibleScales(
      scaleCandidatesRaw,
      bodySpanUnits,
      heightIn,
      // The grip as the second yardstick: the height check has nothing to read on a lying
      // athlete (0 of 914 frames on the 09-29 bench), and the grip is measured on every frame.
      // Not on a unilateral lift, which has no grip (see gripForRulers).
      gripForRulers,
    );
    const scaleVerdict = reconcileScaleEstimates(
      plausibleScales,
      scaleTunables.maxScaleAgreementTolerance,
      scaleTunables.lidarOutvotedBeyond,
      // This lift's check of LiDAR against the body (the single-arm row, 2026-12-29).
      scaleTunables.lidarBodyCheckBeyond > 0
        ? { expectedOverBody: scaleTunables.lidarOverBodyExpected, beyond: scaleTunables.lidarBodyCheckBeyond }
        : null,
    );
    // AN EARNED PLATE IS NOT OUTVOTED (plate-earns-its-vote.ts, round thirty-nine). How steadily the
    // plate rode with the hands is measured here, before the scale, in pixels against the grip
    // span in pixels: scale-free, so nothing below it changes what it reads. A plate that rode
    // with the hands and whose box is a believable size joins the agreeing group at its own
    // uncertainty; it never becomes the only voter, and nothing is refused.
    const plateRidingBeforeScale = measurePlateRiding(
      rawFrames.map((f) => {
        const box = equipmentBoxForBarPath(f, coreMlTrackingMode, COREML_MIN_CONFIDENCE_TO_PENALIZE);
        const platePoint = box?.label === "plate" ? visionCoreMlBoxToPoint(box.box, f) : null;
        const wl = visionJointsToWorldLandmarks(f);
        const l = wl[POSE_LANDMARKS.LEFT_WRIST];
        const r = wl[POSE_LANDMARKS.RIGHT_WRIST];
        const bothSeen = wristConfidence(wl, "left") > 0 && wristConfidence(wl, "right") > 0 && l && r;
        return { handsY: bothSeen ? (l.y + r.y) / 2 : null, plateY: platePoint ? platePoint.y : null };
      }),
      gripForRulers,
    );
    const plateVote = joinEarnedPlate({
      voters: plausibleScales,
      agreedSources: scaleVerdict.agreedSources,
      scale: scaleVerdict.scale,
      plateFreeScale: plausibleScales.some((c) => c.source === "plate")
        ? reconcileScaleEstimates(plausibleScales.filter((c) => c.source !== "plate"), scaleTunables.maxScaleAgreementTolerance).scale
        : null,
      rodeWithHands: plateRidingBeforeScale.rode,
    });
    // Measured and recorded on every bar lift; it moves the scale only where this lift's own takes
    // turned it on (earnedPlateJoins, the Romanian Deadlift from 2026-12-14).
    const plateJoinsHere = scaleTunables.earnedPlateJoins > 0;
    const plateEarnedVoteDiagnostics = {
      ridingFrames: plateRidingBeforeScale.frames,
      ridingSpreadGrips: plateRidingBeforeScale.spreadGrips == null ? null : Math.round(plateRidingBeforeScale.spreadGrips * 1000) / 1000,
      rodeWithHands: plateRidingBeforeScale.rode,
      boxRatio: plateVote.boxRatio == null ? null : Math.round(plateVote.boxRatio * 1000) / 1000,
      earned: plateVote.earned,
      joined: plateVote.joined && plateJoinsHere,
      scaleBefore: plateVote.scaleBefore,
      scaleAfter: plateVote.scaleAfter,
    };

    // NO RULER AT ALL STILL GETS METRES (Rule #1, 2026-11-29). With every real ruler absent the
    // take used to keep its reps and tempo and lose every distance. Now the body is read against
    // an assumed average stature: nose to ankle where a body length is a stature, the shoulder
    // span otherwise (a lying or seated lift). `calibration.assumedStatureIn` says so in the
    // export. It never votes, teaches nothing, and is not reached while any real ruler exists.
    const assumedScale =
      scaleVerdict.scale != null
        ? null
        : ((canUseHeight ? calibrateFromFrames(calibrationInput, ASSUMED_STATURE_IN) : null) ??
          shoulderWidthScaleFromFrames(calibrationInput, ASSUMED_STATURE_IN, posture, scaleTunables.maxShoulderSpanSpread).scale ??
          null);
    const scaleAtBody = (plateJoinsHere ? plateVote.scaleAfter : null) ?? scaleVerdict.scale ?? assumedScale;
    // ON A BENT-OVER ONE-ARM LIFT THE SCALE IS TAKEN AT THE WORKING HAND (2026-12-11, round
    // thirty-seven). Every ruler measures the body: LiDAR at the feet, the shoulder span, the 3D
    // bones. The hand hangs under its own shoulder, half a shoulder breadth nearer the phone or
    // farther, and a nearer thing is bigger in the picture. Both 12-11 row takes read the working
    // arm as the near one and shipped +11.8% and +9.3% of the sensor at the body's scale; at the
    // hand they read -0.8% and -3.0%. Recorded since 12-08 as `workingHandDepth`, applied now.
    // Only where the facing is clear and LiDAR gave a distance; otherwise the body's scale stands.
    // 2026-12-29: a LiDAR distance overwatch let go of is not used here either (four left-arm rows
    // read 0.46 to 0.71m and had their scale cut by a third to a half); the agreed scale's own
    // distance is. See bodyDistanceForHand.
    const handDistance = bodyDistanceForHand({
      lidarDistanceM: lidarRuler.reading?.distanceM ?? null,
      lidarScale: lidarRuler.reading?.scale ?? null,
      lidarLetGo: scaleVerdict.blendTrace?.lidarSteppedOut === true,
      scaleAtBody,
    });
    const handDepth = workingHandDepth({
      frames: liftFrames,
      workingHand: unilateralWorkingHand,
      heightIn,
      bodyDistanceM: handDistance.distanceM,
      scaleAtBody,
    });
    const scaleAtHandApplies =
      handDepth?.scaleAtHand != null && unilateralWorkingHand != null && !postureAllowsHeightCalibration(posture);
    const scaleFactor = scaleAtHandApplies ? (handDepth?.scaleAtHand ?? scaleAtBody) : scaleAtBody;
    // WHAT THE OTHER RULERS SAID WITHOUT THE REMEMBERED BONE, for teaching it: a bone learned
    // from a scale it voted in is its own echo. Null unless two or more of them agreed.
    const consensusWithoutBodyModel = (() => {
      const others = plausibleScales.filter((c) => c.source !== "body_model");
      if (others.length < 2) return null;
      const verdict = reconcileScaleEstimates(others, scaleTunables.maxScaleAgreementTolerance);
      return verdict.corroborated && verdict.scale != null ? verdict.scale : null;
    })();

    const calibrationFrames = calibrationMethodBreakdown(calibrationInput);
    // Which mechanism actually produced the scale, recorded alongside it. Plate-derived scale is
    // new and its training data is thin, so a number built on one has to be identifiable as such
    // rather than indistinguishable from a height-derived one.
    // Names what actually decided the number, including whether anything corroborated it.
    const scaleSource: "height" | "plate" | "box" | "lidar" | "both" | "shoulder_width" | "grip_width" | "body_model" | "body_3d" | "depth" | null =
      scaleVerdict.agreedSources.length > 1
        ? "both"
        : (scaleVerdict.agreedSources[0] ?? null);



    const scaleCandidates = [
      ...(plateScale != null
        ? [
            {
              source: "plate",
              scale: plateScale.scale,
              measured: plateScale.measured,
              samples: plateScale.samples,
            },
          ]
        : []),
      ...(body3DScale.scale != null
        ? [
            {
              // `measured` is the bone length in metres after the height correction, `samples`
              // the 3D frames it came from. The bone and the correction path are in the source
              // name so the report can tell a depth-measured skeleton from a corrected one.
              source: `body_3d:${body3DScale.limb ?? "?"}:${body3DScale.heightSource ?? "?"}:${body3DScale.method ?? "?"}`,
              scale: body3DScale.scale,
              measured: body3DScale.metres,
              samples: body3DScale.framesUsed,
            },
          ]
        : []),
      ...(bodyModelScale != null
        ? [{ source: "body_model", scale: bodyModelScale.scale, measured: null, samples: null }]
        : []),
      ...(depthEstimate != null
        ? [{ source: "depth", scale: depthEstimate.scale, measured: body3DScale.medianWristDepthM, samples: body3DScale.framesUsed }]
        : []),
      ...(heightScaleFactor != null
        ? [{ source: "height", scale: heightScaleFactor, measured: null, samples: null }]
        : []),
      ...(shoulderScaleValue != null
        ? [
            {
              source: "shoulder_width",
              scale: shoulderScaleValue,
              measured: shoulderScale.medianSpanUnits,
              samples: shoulderScale.framesUsed,
            },
          ]
        : []),
    ];
    // WHAT EACH CANDIDATE WAS WORTH, beside what it said. The 2026-10-04 lifts beside the OVR
    // read 8% low on range of motion on both barbell lifts while one candidate on each take sat
    // within a percent of the scale the sensor required -- and the export carried no weights, so
    // "which ruler pulled the blend down" was unanswerable from the evidence. Matched by prefix
    // because the 3D ruler decorates its label with the bone and the correction path, while the
    // estimate it came from is a bare "body_3d". A candidate that was rejected or outvoted gets
    // weightPct 0, which is the true answer for it.
    const scaleCandidatesWithWeights = scaleCandidates.map((c) => {
      const raw = scaleCandidatesRaw.find((r) => c.source === r.source || c.source.startsWith(`${r.source}:`));
      const voted = scaleVerdict.weights.find((w) => c.source === w.source || c.source.startsWith(`${w.source}:`));
      return {
        ...c,
        ...(raw ? { uncertainty: Math.round(raw.uncertaintyFraction * 1000) / 1000 } : {}),
        weightPct: voted?.weightPct ?? 0,
      };
    });
    const calibrationDiagnostics: {
      plateRuler?: PlateRulerDecision | null;
      livePlateTrack?: LivePlateTrackRecord | null;
      frameHandoff?: HandoffDecision | null;
      heldObject?: HeldObjectSize | null;
      scaleSource: typeof scaleSource;
      scaleCandidates: typeof scaleCandidatesWithWeights;
      scaleOutliers: { source: string; ratioToChosen: number }[];
      scaleCorroborated: boolean;
      assumedStatureIn: number | null;
      // The shoulder ruler refused or not, and how many rulers actually voted -- see where these
      // are assigned below for the three takes that made them necessary.
      shoulderRuler?: NonNullable<TrackingDiagnostics["calibration"]>["shoulderRuler"];
      axisForeshortening?: NonNullable<TrackingDiagnostics["calibration"]>["axisForeshortening"];
      objectGate?: NonNullable<TrackingDiagnostics["calibration"]>["objectGate"];
      scaleBlend?: NonNullable<TrackingDiagnostics["calibration"]>["scaleBlend"];
      scaleWitnesses?: NonNullable<TrackingDiagnostics["calibration"]>["scaleWitnesses"];
      lidarFloor?: NonNullable<TrackingDiagnostics["calibration"]>["lidarFloor"];
      workingHandDepth?: WorkingHandDepth | null;
      bodyLoss?: NonNullable<TrackingDiagnostics["calibration"]>["bodyLoss"];
      scalesRejectedAsImplausible?: { source: string; impliedHeightIn: number; impliedGripIn?: number }[];
      // A yardstick that would have convicted most of the rulers stood down instead (the 10-30
      // Pendlay row's grip read 52.7 units against a 70-unit shoulder span). Recorded so an
      // admitted candidate and a candidate nobody questioned are not the same blank.
      scaleYardstickAbstained?: { yardstick: "height" | "grip"; wouldHaveRejected: { source: string; impliedHeightIn: number; impliedGripIn?: number }[] }[];
      axisSource?: MovementAxisSource;
      gripAxisFromVerticalDeg?: number | null;
      movementAxis?: { x: number; y: number } | null;
      positionScaleCorrection?: number | null;
      bodyModel?: { scale: number; uncertaintyFraction: number; limbsVoting: number; limbs: Record<string, number>; voted: boolean } | null;
      bodyModelStored?: Record<string, { metres: number; takes: number; spreadFraction: number }> | null;
      bodySkeleton?: NonNullable<TrackingDiagnostics["calibration"]>["bodySkeleton"];
      bodyModelAcrossLifts?: { scale: number; uncertaintyFraction: number; limbsVoting: number; limbs: Record<string, number>; fromLifts: string[] } | null;
      body3DRuler?: {
        limbs: { limb: string; metres: number; spanUnits: number; scale: number; samples?: number }[];
        heightSource: string | null;
        referenceHeightM: number | null;
        framesUsed: number;
        rejectedBecause: string | null;
        method?: string | null;
        medianWristDepthM?: number | null;
        frameWidth?: number | null;
        frameHeight?: number | null;
        depthRulerScale?: number | null;
      } | null;
      gripPairsUsed?: number;
      traceTravelAlongPx?: number;
      traceTravelAcrossPx?: number;
      traceTravelAlongCm?: number;
      tracePathCm?: number;
      traceDisplacementCm?: number;
      velocitySmoothingMs?: number;
      liftRecord?: NonNullable<TrackingDiagnostics["calibration"]>["liftRecord"];
      overwatch?: NonNullable<TrackingDiagnostics["calibration"]>["overwatch"];
      traceTravelAcrossCm?: number;
      tracePointsDroppedOffAxis?: number;
      posture?: string;
      measuredPosture?: { torsoFromVerticalDeg: number | null; heightToShoulderRatio: number | null; framesUsed: number };
      legVisibility?: LegVisibility;
      referenceObject?: ReferenceObjectRead | null;
      gripWidthPx?: number | null;
      plateRejectedAgainstGrip?: boolean;
      plateMeasuredPx?: number | null;
      plateToGripRatio?: number | null;
      plateRejectedReasons?: string[];
      plateEarnedVote?: NonNullable<TrackingDiagnostics["calibration"]>["plateEarnedVote"];
    } = {
      scaleSource,
      // The posture the exercise's own profile claims, and what the body actually looked like.
      // A take where these disagree is a take whose rulers were chosen on the wrong premise.
      posture,
      measuredPosture,
      // Whether the legs were really seen (sweatpants hide knees and ankles): see measureLegVisibility.
      legVisibility: measureLegVisibility(calibrationInput),
      scaleCandidates: scaleCandidatesWithWeights,
      scaleOutliers: scaleVerdict.outliers.map((o) => ({
        source: o.source,
        ratioToChosen: o.ratioToChosen,
      })),
      scaleCorroborated: scaleVerdict.corroborated,
      assumedStatureIn: assumedScale != null ? ASSUMED_STATURE_IN : null,
      scalesRejectedAsImplausible: implausibleScales,
      scaleYardstickAbstained: yardsticksAbstained,
      // The shape is recorded whether the read was used or thrown out -- a rejected read is the
      // one worth looking at.
      referenceObject: (plateScale ?? plateScaleRaw)?.shape ?? null,
      gripWidthPx: gripWidthPx == null ? null : Math.round(gripWidthPx * 10) / 10,
      plateRejectedAgainstGrip: plateFailedGripCheck,
      plateMeasuredPx: plateScaleRaw?.measured ?? null,
      plateToGripRatio: plateToGripRatio == null ? null : Math.round(plateToGripRatio * 1000) / 1000,
      plateRejectedReasons,
      plateEarnedVote: plateEarnedVoteDiagnostics,
    };

    // No scale used to end the take here, with nothing saved but the video. It no longer does.
    //
    // Plenty of what a set is worth knowing never needed a real-world scale: how long each rep
    // took, how much the bar slowed across the set, how long it took to reach top speed, how far
    // it drifted as a share of its own travel. Those are times and ratios, and metres cancel out
    // of every one. Velocity loss in particular is the number a velocity-based-training athlete
    // trains against, it is a percentage, and it was being discarded along with the metres it
    // does not need.
    //
    // So the trace is still built (at a scale of 1, which is honest: the units are arbitrary),
    // and the scale-free half is computed and saved below. Only the metres, the metres per
    // second and the watts are withheld.
    //
    // No "(Video saved for your coach.)" in any of these -- saveEmptyAndWarn appends that
    // itself, and including it produced the message twice on a real device.
    const scaleRefusalMessage =
      scaleFactor != null
        ? null
        // THE POSTURE-SPECIFIC REFUSAL IS GONE, AND THIS IS THE SECOND PLACE IT LIVED.
        //
        // Restoring the shoulder ruler removed the refusal in pose-tracking.ts and NOT this one,
        // so a lying lift whose scale failed for any other reason still met "Distances and
        // speeds can't be measured on a lying lift yet ... Forge won't guess." Scott, on seeing
        // it again after the revert: "But again it rejected, you turned it off."
        //
        // It was wrong twice over. It told the athlete their exercise was the problem, when the
        // actual failure was a scale source that did not resolve -- and it named a limitation
        // that nothing they could do would fix, on a set where the reps, the durations and the
        // velocity loss were all still perfectly measurable and all still saved below. A lying
        // lift is not a different kind of take; it is a take whose scale failed, which is
        // already what the generic messages below say.
        : (calibrationRefusalReasonForScale(posture) ??
          (!canUseHeight
            ? "This is a hold or a stretch rather than a lift with reps, so there is no range of motion to measure. The clip is saved."
            : coreMlTrackingMode === "plate"
              ? "Couldn't set real-world scale on this take, so distances aren't shown. The clip and everything measured are saved."
              : "Couldn't set real-world scale on this take, so distances aren't shown. The clip and everything measured are saved."));
    // 1 rather than null so the trace-building loop below reads the same either way. Every
    // position it produces is then in arbitrary units, which is exactly what the scale-free path
    // expects and what nothing else is allowed to read.
    const effectiveScale = scaleFactor ?? 1;

    const trace: TrackedPoint[] = [];
    // What each source saw on every frame, for overwatch's frame-by-frame rule (frame-handoff.ts).
    // Every frame is kept, including the ones no bar point was built on.
    const handoffFrames: HandoffFrame[] = [];
    // The detector's box around the object on every frame it had one, for its size (held-object-size.ts).
    const objectBoxes: BoxOnFrame[] = [];
    const frames: PoseFrame[] = [];
    const tiltReadings: number[] = [];
    const leftVelocitySamples: VelocitySample[] = [];
    const rightVelocitySamples: VelocitySample[] = [];
    const rejectionEvents: number[] = [];
    // The gate on the combined bar point, kept apart from the per-side one above so the report
    // can say WHICH filter fired -- a side that read impossibly fast and a bar point that
    // teleported because the sides swapped are different faults with different fixes.
    const combinedRejectionEvents: number[] = [];
    const halfSpanHistory: { x: number; y: number; frame: number }[] = [];
    let frameOrdinal = 0;
    // Per-frame torso anchors, and whether each sat where the torso had been sitting. Both are
    // collected unconditionally; torsoWasAtRest below decides whether this take is one where
    // they mean anything.
    const torsoAnchors: ({ x: number; y: number } | null)[] = [];
    const torsoAnchorStable: boolean[] = [];
    let torsoAnchorHistory: { x: number; y: number }[] = [];
    const torsoJumpFrameTimes = new Set<number>();
    // Every judged frame in order, so a run of jumps can be told from a single jumped read.
    const torsoJumpFrameSequence: { t: number; jumped: boolean }[] = [];
    let barPointSideFlipped = 0;
    let barPointFromBothHands = 0;
    let barPointFromLoneHandCarried = 0;
    let barPointFromBareLoneHand = 0;
    // THE EQUIPMENT'S OWN VOTE -- see equipment-bar-point.ts. Frames where the hands produced
    // nothing usable and the detector's bar or plate box, having agreed with the hands for long
    // enough, filled the gap.
    let barPointFromEquipment = 0;
    let barPointFromEquipmentRejected = 0;
    let barPointFromEquipmentOverWeakHands = 0;
    // THE TWO CHECKS ON THE HANDS OF A TWO-HANDED BAR LIFT (2026-12-14): arm-length-watch.ts and
    // PlateRiding in equipment-bar-point.ts. Each acts only at this lift's own line and is counted
    // on every take either way, so a lift that has not earned one still says what it would have done.
    const handChecks = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName)).values;
    const armWatch = new ArmLengthWatch();
    const plateRiding = new PlateRiding();
    let prevEquipment: { x: number; y: number; t: number }[] = [];
    const wristsSuspectByArmLength = { left: 0, right: 0 };
    let wristsRefusedByArmLength = 0;
    let barPointFromEquipmentOverDisputedHands = 0;
    let framesHandsDisputedByRidingPlate = 0;
    const equipmentOffsets = new EquipmentOffsetLearner();
    // See bar-on-back.ts. On these lifts the shoulder midpoint IS the bar; the hands are
    // behind the head and, filmed from the front, never see it.
    const barOnBack = barRidesOnShoulders(exerciseName, equipment);
    let barPointFromShoulders = 0;
    let barPointFromWorkingHand = 0;
    // One-arm lifts: frames the motion tracker filled through its learned offset, the offset
    // learners per side, and the yardstick their steadiness is judged by (the athlete's shoulder
    // breadth from their height, in the points' own metres). See working-hand-point.ts.
    let barPointFromImplementOffset = 0;
    const implementOffsets = { left: new ImplementOffsetLearner(), right: new ImplementOffsetLearner() };
    const oneArmYardstickUnits = oneArmYardstickMetres(heightIn);
    let prevCombined: { x: number; y: number; t: number }[] = [];
    let verticalSign: 1 | -1 = 1;
    // Half the measured distance from the left grip to the right, carried forward so a frame with
    // only one hand can still be placed at the middle of the bar -- see barPointFromSides.
    // WHY A FRAME PRODUCED NO POINT, COUNTED RATHER THAN INFERRED.
    //
    // A take came back with zero tracked points on a clip where the body was found on all 705
    // frames and both hands were tracked on most of them. Nothing recorded which of the three
    // ways a frame can produce nothing actually happened, so the only route to an answer was
    // reasoning backwards from an empty trace -- which is where the last two of these went wrong.
    let framesNoWristOrImplement = 0;
    // Hand readings (one per side) that came from a wrist under MIN_VISIBILITY.
    let wristsBelowVisibilityFloor = 0;
    // This lift's own floor (camera-tunables-by-lift.ts): a side-on bench reads the hands at the
    // chest at 0.12-0.2, and the shared 0.2 dropped the bottom of every press (round twenty-one).
    const wristFloor = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName)).values.lowVisibilityWristFloor;
    let framesVelocityRejected = 0;
    let framesUsable = 0;
    let lastHalfSpan: { x: number; y: number } | null = null;
    let prevFusedLeft: { x: number; y: number; t: number }[] = [];
    let prevFusedRight: { x: number; y: number; t: number }[] = [];
    // Substitutes for ArBarTrackerDialog's "assessed right when Start Set is
    // tapped" moment -- there's no live frame to snapshot in a record-first
    // pipeline, so this locks in from the first frame the replay itself has
    // available, the closest available proxy to "framing right when the set
    // started."
    const gripPairs: { left: { x: number; y: number }; right: { x: number; y: number } }[] = [];
    // Kept asking until a frame answers -- see subjectFacing's own loop below. Frame 0 of a
    // replay is usually untracked, and the alignment verdict used to be pinned on it: "unknown"
    // set for good on the first frame, and every rep docked 10 trust points for framing that
    // could not be confirmed on a frame with nobody in it.
    let subjectFacing: SubjectFacing | null = null;

    // Weighted fusion of each side's implement reading against that side's
    // real (graduated) wrist confidence -- see this file's header comment
    // for why this reuses the MediaPipe-original formula, not
    // ArBarTrackerDialog's ARKit workaround.
    const weakWristThisFrame: Record<"left" | "right", boolean> = { left: false, right: false };
    function fuseSide(
      worldLm: Landmark[],
      side: "left" | "right",
      implement: ImplementPoint | null,
      // A SHORT HISTORY, not just the last point -- see isPlausibleVelocity. Oldest first.
      prevFused: { x: number; y: number; t: number }[],
      velocitySamples: VelocitySample[],
      t: number,
      coreMlPoint: ImplementPoint | null,
      frame: NativePoseFrame,
    ): { fused: { x: number; y: number; confidence: number } | null; nextPrev: { x: number; y: number; t: number }[] } {
      const wristWorld = worldLm[side === "left" ? POSE_LANDMARKS.LEFT_WRIST : POSE_LANDMARKS.RIGHT_WRIST];
      let rawWristConf = wristConfidence(worldLm, side);
      // See lowVisibilityWristConfidence: a wrist under the visibility floor is used at its own
      // low confidence rather than dropped, and counted so the take says how often it happened.
      let lowVisibilityWrist = false;
      if (rawWristConf === 0) {
        const lowVis = lowVisibilityWristConfidence(worldLm, side, wristFloor);
        if (lowVis > 0) {
          rawWristConf = lowVis;
          lowVisibilityWrist = true;
        }
      }
      // Under the SHARED floor: admitted only by this lift's own lower floor. See chooseBarPoint.
      weakWristThisFrame[side] = lowVisibilityWrist && rawWristConf < LOW_VISIBILITY_WRIST_FLOOR;
      // Corroboration nudge, not a seed replacement -- AvImplementTracker's own motion-diff
      // search already ran natively, seeded off the raw wrist joint, before this function ever
      // sees the frame, so (unlike bar-tracker-dialog.tsx's MediaPipe/Android equivalent) there's
      // no seed left to refine here. A real hand detected right where Pose predicted the wrist is
      // treated as an independent vote against a ghost-skeleton/phantom-landmark misread, the
      // same 1.25x-capped-at-1 nudge bar-tracker-dialog.tsx's own gripConfirmed applies. Matched
      // against the RAW (pre-pixel-scale) wrist joint -- visionRefineGripSeed operates in the
      // same normalized 0-1 space frame.handJoints' own x/y already are, not worldLm's
      // pixel-scaled space.
      const rawWristJoint = frame.joints.find((j) => j.name === (side === "left" ? "leftWrist" : "rightWrist"));
      const gripConfirmed = rawWristJoint ? visionRefineGripSeed(frame, rawWristJoint.x, rawWristJoint.y) != null : false;
      const wristConf = gripConfirmed ? Math.min(1, rawWristConf * 1.25) : rawWristConf;
      const barConf = implement ? implement.confidence : 0;
      const total = wristConf + barConf;
      // ON A ONE-ARM LIFT THE WRIST PLACES THE POINT and the motion tracker only fills a frame the
      // wrist missed, through its learned offset -- see working-hand-point.ts for the row takes
      // whose travel the average below cost a quarter of.
      const oneArm = unilateralWorkingHand
        ? workingHandPoint({
            wrist: wristWorld,
            wristConfidence: wristConf,
            implement,
            learner: implementOffsets[side],
            yardstickUnits: oneArmYardstickUnits,
          })
        : null;
      if (oneArm?.from === "implement_offset" && side === unilateralWorkingHand) barPointFromImplementOffset++;
      const blended =
        total > 0
          ? {
              x: (wristConf * wristWorld.x + barConf * (implement ? implement.x : 0)) / total,
              y: (wristConf * wristWorld.y + barConf * (implement ? implement.y : 0)) / total,
              confidence: total / 2,
            }
          : null;
      const placed = oneArm ? oneArm.point : blended;
      let fused: { x: number; y: number; confidence: number } | null =
        placed
          ? applyCoreMlCorroboration(
              placed,
              // A plate box is a SCALE reference, not a second opinion on where the grip is.
              // Corroboration rewards a detection close to the fused point and penalises a
              // confident one further than half a metre away -- and on a bench press the inner
              // plate legitimately sits about that far from the hands, so feeding it in here
              // would dock confidence on every frame for the plate being exactly where a plate
              // belongs. plateScaleFromFrames reads the same boxes separately for scale.
              coreMlTrackingMode === "plate" ? null : coreMlPoint,
            )
          : null;

      if (fused && !isPlausibleVelocity(prevFused, { ...fused, t })) {
        rejectionEvents.push(t);
        fused = null;
      }
      let nextPrev = prevFused;
      if (fused && lowVisibilityWrist) wristsBelowVisibilityFloor++;
      if (fused) {
        nextPrev = [...prevFused, { x: fused.x, y: fused.y, t }].slice(-PLAUSIBILITY_HISTORY);
        velocitySamples.push({ t, y: verticalSign * fused.y, confidence: fused.confidence });
      }
      return { fused, nextPrev };
    }

    for (const f of rawFrames) {
      const t = f.timestamp * 1000;
      // Phase B: real depth when this frame actually has it (iOS 17+, a confident 3D pose) --
      // already real-world meters, so it bypasses the athlete-height effectiveScale entirely (see
      // visionBody3DToWorldLandmarks's own comment on why double-scaling would be wrong).
      // Falls back to the existing 2D-derived-plus-calibration path frame by frame, not once
      // for the whole clip, since body3D availability can vary frame to frame even on a
      // 17+ device (a low-confidence 3D read on one frame, a good one on the next).
      // Deliberately NOT `body3DLm ?? ...` any more. The 3D bridge returns metres relative to the
      // hip, the 2D one returns absolute image space, and the native plugin only produces 3D on
      // every third frame -- so mixing them per frame put a sawtooth into the trace at a third of
      // the frame rate. See visionBody3DToWorldLandmarks' own comment for the full reasoning and
      // for what recovering the depth properly would take.
      const worldLm = scaleWorldLandmarks(visionJointsToWorldLandmarks(f), effectiveScale);
      frames.push({ t, landmarks: [], worldLandmarks: worldLm });

      const sign = worldVerticalSign(worldLm);
      if (sign != null) verticalSign = sign;

      // THE BODY AT REST, USED AS THE REFERENCE IT IS. See torsoWasAtRest in bar-tracking.ts.
      //
      // On a bench press -- and equally on a standing press, a curl, a shrug, a Pendlay row --
      // the torso does not travel. Every input this lift had came from the body tracker anyway
      // (the tracked point IS the wrist midpoint, scale is shoulder breadth, the object
      // detector's search region is aimed by the wrists, overwatch judges the object with grip
      // width), so nothing independent could catch a jumped wrist. A torso that has moved when
      // the torso does not move is that independent signal, and the wrists cannot influence it.
      //
      // Collected on EVERY take. Whether it is used is decided afterwards, by whether this
      // take's torso actually held still -- a squat's does not, and there rejecting torso
      // movement would reject the lift.
      const lm = (i: number) => {
        const p = worldLm[i];
        return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
      };
      // ON A ONE-ARM LIFT THE WORKING SHOULDER IS PART OF THE LIFT, NOT THE STILL TORSO (round
      // twenty-six, 2026-11-24). A single-arm row pulls that shoulder back on every rep, so an
      // anchor built from it "jumps" at the top of every pull and the check above drops exactly
      // the frames the rep is measured from: the left row lost 126 of 259 hand points that way
      // (hips unseen, so the anchor was the two shoulders alone) and read 44% fast. The braced
      // shoulder and the hips are what holds still, so they are the anchor.
      const torsoAnchor = torsoAnchorFrom(
        unilateralWorkingHand === "left" ? null : lm(POSE_LANDMARKS.LEFT_SHOULDER),
        unilateralWorkingHand === "right" ? null : lm(POSE_LANDMARKS.RIGHT_SHOULDER),
        lm(POSE_LANDMARKS.LEFT_HIP),
        lm(POSE_LANDMARKS.RIGHT_HIP),
      );
      if (torsoAnchor) {
        torsoAnchors.push(torsoAnchor);
        const span = medianHalfSpan(halfSpanHistory);
        const gripWidthUnits = span ? Math.hypot(span.x, span.y) * 2 : null;
        torsoAnchorStable.push(torsoAnchorIsStable(torsoAnchor, torsoAnchorHistory, gripWidthUnits));
        if (!torsoAnchorStable[torsoAnchorStable.length - 1]) torsoJumpFrameTimes.add(t);
        torsoJumpFrameSequence.push({ t, jumped: !torsoAnchorStable[torsoAnchorStable.length - 1] });
        torsoAnchorHistory = [...torsoAnchorHistory, torsoAnchor].slice(-TORSO_ANCHOR_HISTORY);
      } else {
        torsoAnchors.push(null);
        // No anchor is not evidence the body moved. A frame overwatch cannot judge PASSES.
        torsoAnchorStable.push(true);
      }
      // No assessCameraAlignment on this path: worldLm has z pinned to 0 (see
      // visionJointsToWorldLandmarks), so that reader could only ever answer "ok" or
      // "unknown", and it answered "unknown" for every correct side view. The alignment
      // reason is derived from the x/y facing read at Stop -- see alignmentReasonWithoutDepth.
      if (subjectFacing == null || subjectFacing === "unknown") {
        subjectFacing = assessSubjectFacing(worldLm);
      }

      // Implement points come back in the exact same raw, unscaled Vision
      // convention as a joint (see AvImplementTracker's own comment) --
      // visionImplementToPoint applies the identical pixel-scale+Y-flip
      // transform worldLm above already went through, so scaling by the
      // same effectiveScale lands both in the same real-meters space.
      const leftImplementRaw = visionImplementToPoint(f.leftImplement, f);
      const rightImplementRaw = visionImplementToPoint(f.rightImplement, f);
      const leftImplement: ImplementPoint | null = leftImplementRaw
        ? { ...leftImplementRaw, x: leftImplementRaw.x * effectiveScale, y: leftImplementRaw.y * effectiveScale, z: 0 }
        : null;
      const rightImplement: ImplementPoint | null = rightImplementRaw
        ? { ...rightImplementRaw, x: rightImplementRaw.x * effectiveScale, y: rightImplementRaw.y * effectiveScale, z: 0 }
        : null;

      // Same raw-Vision-convention-then-scale treatment as leftImplement/rightImplement above,
      // applied to AvCoreMlImplementDetector's box instead of AvImplementTracker's point (see
      // visionCoreMlBoxToPoint's own comment). Only ever populated when coreMlTrackingMode
      // enabled it (see this file's header comment) -- undefined equipment means f.coreMlImplement
      // is never present on any frame, so this is null every time for anyone not covered by
      // COREML_TRACKING_MODE_BY_EQUIPMENT, same as if this whole feature didn't exist. One point,
      // not per-side -- the detector finds the equipment, not a hand, so both sides check it
      // against the same reading.
      if (f.coreMlImplement) {
        objectBoxes.push({
          width: f.coreMlImplement.width,
          height: f.coreMlImplement.height,
          confidence: f.coreMlImplement.confidence,
          frameWidth: f.frameWidth,
          frameHeight: f.frameHeight,
          held: f.coreMlImplement.held,
        });
      }
      const coreMlPointRaw = visionCoreMlBoxToPoint(f.coreMlImplement, f);
      const coreMlPoint: ImplementPoint | null = coreMlPointRaw
        ? { ...coreMlPointRaw, x: coreMlPointRaw.x * effectiveScale, y: coreMlPointRaw.y * effectiveScale, z: 0 }
        : null;

      // The box that may speak for the bar's POSITION this frame (the bar first, a plate as the
      // fallback), in the same scaled space as the hand points. Distinct from coreMlPoint above,
      // which is the primary slot regardless of class and is only a corroboration nudge.
      const equipmentBox = equipmentBoxForBarPath(f, coreMlTrackingMode, COREML_MIN_CONFIDENCE_TO_PENALIZE);
      const equipmentPointRaw = equipmentBox ? visionCoreMlBoxToPoint(equipmentBox.box, f) : null;
      const equipmentPoint = equipmentPointRaw
        ? { x: equipmentPointRaw.x * effectiveScale, y: equipmentPointRaw.y * effectiveScale, confidence: equipmentPointRaw.confidence }
        : null;
      // The box's long edge at this take's scale, recorded beside its centre (2026-12-20): on the
      // 12-18 foot-end bench the plate's box swung 2x inside one set as the knees hid part of it.
      const equipmentEdge = equipmentBox
        ? Math.max(equipmentBox.box.width * f.frameWidth, equipmentBox.box.height * f.frameHeight) * effectiveScale
        : null;

      const rejectionsBefore = rejectionEvents.length;
      const leftSide = fuseSide(worldLm, "left", leftImplement, prevFusedLeft, leftVelocitySamples, t, coreMlPoint, f);
      prevFusedLeft = leftSide.nextPrev;
      const rightSide = fuseSide(worldLm, "right", rightImplement, prevFusedRight, rightVelocitySamples, t, coreMlPoint, f);
      prevFusedRight = rightSide.nextPrev;
      let fusedLeft = leftSide.fused;
      let fusedRight = rightSide.fused;
      // AN ARM DOES NOT CHANGE LENGTH -- arm-length-watch.ts. Both hands on one bar, both wrists
      // read this frame: the wrist whose shoulder-to-wrist length left the take's own right/left
      // ratio is the misread one. At this lift's line it is dropped for the frame and the other
      // hand is carried to the middle of the bar; at 0 it is only counted.
      if (fusedLeft && fusedRight && !unilateralWorkingHand && !barOnBack) {
        const armOf = (shoulder: Landmark | undefined, wrist: Landmark | undefined) =>
          shoulder && wrist ? Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y) : 0;
        const leftArm = armOf(worldLm[POSE_LANDMARKS.LEFT_SHOULDER], worldLm[POSE_LANDMARKS.LEFT_WRIST]);
        const rightArm = armOf(worldLm[POSE_LANDMARKS.RIGHT_SHOULDER], worldLm[POSE_LANDMARKS.RIGHT_WRIST]);
        const armLine = handChecks.maxArmLengthMismatch > 0 ? handChecks.maxArmLengthMismatch : ARM_LENGTH_RECORD_LINE;
        const verdict = armWatch.judge(leftArm, rightArm, armLine);
        if (verdict.suspect) {
          wristsSuspectByArmLength[verdict.suspect]++;
          if (handChecks.maxArmLengthMismatch > 0) {
            wristsRefusedByArmLength++;
            if (verdict.suspect === "left") fusedLeft = null;
            else fusedRight = null;
          }
        }
      }
      // A side that existed and was thrown out for moving impossibly fast, as opposed to one that
      // was never seen at all -- the two look identical in an empty trace and mean opposite things.
      const rejectedThisFrame = rejectionEvents.length > rejectionsBefore;

      if (
        usesSharedBar &&
        fusedLeft &&
        fusedRight &&
        fusedLeft.confidence >= MIN_TRACKING_CONFIDENCE &&
        fusedRight.confidence >= MIN_TRACKING_CONFIDENCE
      ) {
        const rawTilt = tiltDegreesFromPoints(fusedLeft, fusedRight, verticalSign);
        if (rawTilt != null) tiltReadings.push(rawTilt);
      }

      // Both hands, kept as a pair rather than only as the midpoint the trace uses. The line
      // between them is the bar, and the lift runs perpendicular to it -- see
      // movementAxisFromGrip for why that is a better statement of the movement direction than
      // anything recovered from the trace afterwards.
      // On a unilateral lift the two hands are a braced hand and a working one, not two grips
      // on one bar, so the pair says nothing about the movement axis.
      if (fusedLeft && fusedRight && !unilateralWorkingHand) {
        gripPairs.push({
          left: { x: fusedLeft.x, y: verticalSign * fusedLeft.y },
          right: { x: fusedRight.x, y: verticalSign * fusedRight.y },
        });
      }

      // See barPointFromSides. A lone hand is carried back to the middle of the bar rather than
      // traced where it sits, so the point keeps meaning the same thing from frame to frame.
      // The MEDIAN of every span measured this set, and the last accepted point to settle which
      // side a lone hand is -- see medianHalfSpan and barPointFromSides.
      frameOrdinal++;
      if (fusedLeft && fusedRight) {
        halfSpanHistory.push({ x: (fusedRight.x - fusedLeft.x) / 2, y: (fusedRight.y - fusedLeft.y) / 2, frame: frameOrdinal });
      }
      // Recent when the bar was just seen whole, the set's median otherwise -- see carryHalfSpan.
      const carryBy = carryHalfSpan(halfSpanHistory, frameOrdinal) ?? lastHalfSpan;
      const lastTracePoint = trace.length > 0 ? trace[trace.length - 1] : null;
      let { point: combined, halfSpan, sideFlipped } = barPointFromSides(
        fusedLeft,
        fusedRight,
        carryBy,
        lastTracePoint ? { x: lastTracePoint.x, y: verticalSign * lastTracePoint.y } : null,
      );
      // THE SHOULDERS CARRY THE BAR ON A BACK SQUAT -- see bar-on-back.ts. Same space as the
      // wrist points (worldLm), so the trace, the speed gate and every metric read it unchanged.
      // The hands' point still feeds grip width, tilt and the half-span above; it just stops
      // being the position. Confidence is the hands' when they agreed, else the frame's own.
      if (barOnBack) {
        const ls = lm(POSE_LANDMARKS.LEFT_SHOULDER);
        const rs = lm(POSE_LANDMARKS.RIGHT_SHOULDER);
        if (ls && rs) {
          combined = {
            x: (ls.x + rs.x) / 2,
            y: (ls.y + rs.y) / 2,
            confidence: combined?.confidence ?? MIN_TRACKING_CONFIDENCE,
          };
          barPointFromShoulders++;
        }
      }
      // THE WORKING HAND CARRIES A UNILATERAL LIFT -- see workingHandForUnilateral. The braced
      // hand is never averaged in and never carries: a frame without the working hand is a frame
      // with no point, which the occlusion interpolation already handles, rather than a point
      // half a "grip" from where the dumbbell is. The half-span is left untouched so the
      // bilateral bookkeeping below is inert on this take.
      if (unilateralWorkingHand) {
        const working = unilateralWorkingHand === "left" ? fusedLeft : fusedRight;
        combined = working ? { x: working.x, y: working.y, confidence: working.confidence } : null;
        sideFlipped = false;
      }
      // WHICH BRANCH BUILT THIS POINT, COUNTED.
      //
      // The three branches mean three different things and the trace cannot be read without
      // knowing which one ran. Both hands is the middle of the bar, measured. One hand carried
      // back by the last half-span is the middle of the bar, inferred -- right if the half-span
      // is current, off by up to half a grip if it is stale. One hand with no half-span yet is
      // the END of the bar, and the point has silently changed what it means.
      //
      // The 2026-09-23 bench take is why: the trace sits at one x for a stretch, then ~50cm away
      // for another stretch, then back -- sustained excursions, not single-frame spikes, so no
      // speed gate or median filter reaches them. That shape is the point changing meaning, and
      // there was no counter anywhere that could say so.
      {
        const seenAt = (p: { x: number; y: number; confidence: number } | null) =>
          p ? { x: p.x, y: verticalSign * p.y, confidence: p.confidence } : null;
        const ls = barOnBack ? lm(POSE_LANDMARKS.LEFT_SHOULDER) : null;
        const rs = barOnBack ? lm(POSE_LANDMARKS.RIGHT_SHOULDER) : null;
        const shoulders = ls && rs
          ? {
              x: (ls.x + rs.x) / 2,
              y: (ls.y + rs.y) / 2,
              confidence: Math.min(worldLm[POSE_LANDMARKS.LEFT_SHOULDER]?.visibility ?? 1, worldLm[POSE_LANDMARKS.RIGHT_SHOULDER]?.visibility ?? 1),
            }
          : null;
        handoffFrames.push({ t, left: seenAt(fusedLeft), right: seenAt(fusedRight), body: seenAt(shoulders), object: seenAt(equipmentPoint) });
      }
      if (sideFlipped) barPointSideFlipped++;
      let pointSource: BarPointSource | undefined;
      if (unilateralWorkingHand && combined) pointSource = "w";
      else if (barOnBack && combined) pointSource = "s";
      else if (fusedLeft && fusedRight) pointSource = "b";
      else if (combined && carryBy) pointSource = sideFlipped ? "f" : "l";
      else if (combined) pointSource = "h";
      if (unilateralWorkingHand && combined) barPointFromWorkingHand++;
      else if (unilateralWorkingHand) { /* the working hand was not seen this frame: no point */ }
      else if (fusedLeft && fusedRight) barPointFromBothHands++;
      else if (combined && carryBy) barPointFromLoneHandCarried++;
      else if (combined) barPointFromBareLoneHand++;
      lastHalfSpan = halfSpan;

      // THE COMBINED POINT NEEDS ITS OWN PLAUSIBILITY GATE, NOT JUST THE TWO SIDES.
      //
      // isPlausibleVelocity ran per SIDE, inside fuseSide, and each side on its own is smooth:
      // the left hand moves like a left hand, the right hand moves like a right hand. What
      // teleports is the point BUILT from them, because which sides exist changes frame to
      // frame -- a left-only frame followed by a right-only one moves the bar point by up to a
      // whole grip width even though neither hand went anywhere. barPointFromSides carries a
      // lone hand back to the middle using the last measured half-span, which fixes the common
      // case, but a stale or mismeasured half-span puts the reconstructed point half a grip or
      // a whole grip off, and nothing downstream was checking.
      //
      // Measured on the 2026-09-23 bench take (10 reps logged, 3 found): 27 of 570 steps in the
      // trace moved more than 25cm, most of them at 8-17 m/s on a 33ms frame, and the take
      // reported "0 thrown out by the speed filter" -- because the filter had never seen this
      // series. Those jumps are what the segmenter read as reps: rep 1's curve steps from
      // -3.4cm to -79.6cm in a single sample. Range of motion came back 77.9cm on a bench
      // press whose bar travels about 36.
      //
      // This drops a SAMPLE, never a take (RULE #1) -- the same filtering the rule explicitly
      // preserves, and the counter below is what makes it visible rather than silent.
      if (combined && !isPlausibleVelocity(prevCombined, { x: combined.x, y: combined.y, t })) {
        combinedRejectionEvents.push(t);
        combined = null;
      }

      // THE EQUIPMENT FILLS THE FRAMES THE HANDS MISSED, AND ONLY THOSE. See
      // equipment-bar-point.ts. On a frame the hands answered, the box teaches the offset; on a
      // frame they did not (no wrist, or a wrist the speed gate threw out), a box that has
      // agreed with the hands long enough supplies the point instead -- through the same speed
      // gate, so a jumped detection is dropped the way a jumped wrist is. Both counted.
      let combinedFromEquipment = false;
      let equipmentImpliedY: number | undefined;
      if (equipmentBox && equipmentPoint) {
        const gripSpan = medianHalfSpan(halfSpanHistory);
        const gripWidthUnits = gripSpan ? Math.hypot(gripSpan.x, gripSpan.y) * 2 : null;
        // Every wrist that built this frame's point was under the shared visibility floor.
        const handsWeak =
          combined != null &&
          !unilateralWorkingHand &&
          !barOnBack &&
          (fusedLeft != null || fusedRight != null) &&
          (fusedLeft == null || weakWristThisFrame.left) &&
          (fusedRight == null || weakWristThisFrame.right);
        // The box's own track: a hop (the lock jumping to a plate on the rack) ends its ride.
        if (!isPlausibleVelocity(prevEquipment, { x: equipmentPoint.x, y: equipmentPoint.y, t })) {
          plateRiding.lost();
          prevEquipment = [];
        }
        prevEquipment = [...prevEquipment, { x: equipmentPoint.x, y: equipmentPoint.y, t }].slice(-PLAUSIBILITY_HISTORY);
        const choice = chooseBarPoint({
          hands: combined,
          handsWeak,
          equipment: equipmentPoint,
          label: equipmentBox.label,
          learner: equipmentOffsets,
          gripWidthUnits,
          plausible: (point) => isPlausibleVelocity(prevCombined, { x: point.x, y: point.y, t }),
          ...(unilateralWorkingHand || barOnBack
            ? {}
            : { dispute: { riding: plateRiding, disputeGrips: handChecks.plateOverHandsDisputeGrips, recordLineGrips: PLATE_DISPUTE_RECORD_LINE_GRIPS, t } }),
        });
        if (choice.disputed) framesHandsDisputedByRidingPlate++;
        if (choice.impliedByEquipment) equipmentImpliedY = choice.impliedByEquipment.y;
        if (choice.equipmentRefused) barPointFromEquipmentRejected++;
        if (choice.from === "equipment" || choice.from === "equipment_over_weak_hands" || choice.from === "equipment_over_disputed_hands") {
          combined = choice.point;
          combinedFromEquipment = true;
          if (choice.from === "equipment_over_weak_hands") barPointFromEquipmentOverWeakHands++;
          if (choice.from === "equipment_over_disputed_hands") barPointFromEquipmentOverDisputedHands++;
        }
      } else {
        plateRiding.lost();
        prevEquipment = [];
      }
      if (combined) {
        prevCombined = [...prevCombined, { x: combined.x, y: combined.y, t }].slice(-PLAUSIBILITY_HISTORY);
      }

      if (combinedFromEquipment) {
        barPointFromEquipment++;
        pointSource = "e";
      }
      if (combined) framesUsable++;
      else if (rejectedThisFrame) framesVelocityRejected++;
      else framesNoWristOrImplement++;
      if (combined) {
        const point: TrackedPoint = {
          t,
          x: combined.x,
          y: verticalSign * combined.y,
          z: 0,
          confidence: combined.confidence,
          source: pointSource,
          ...(equipmentImpliedY != null ? { equipmentY: verticalSign * equipmentImpliedY } : {}),
          // The equipment's own centre on this frame, earned or not, so its path can be read
          // against the hands' offline (the 12-08 bench could not say which of the two was wrong).
          ...(equipmentPoint ? { equipmentRawY: verticalSign * equipmentPoint.y } : {}),
          ...(equipmentEdge != null ? { equipmentEdge } : {}),
          // Each wrist on its own, so overwatch can read the set from the side it saw clearly when
          // the other was hidden (chooseBarTrack, 2026-12-18). Not on a one-arm lift (the point is
          // already the working hand) or a bar on the back (the shoulders carry it).
          ...(!unilateralWorkingHand && !barOnBack && fusedLeft ? { leftY: verticalSign * fusedLeft.y } : {}),
          ...(!unilateralWorkingHand && !barOnBack && fusedRight ? { rightY: verticalSign * fusedRight.y } : {}),
        };
        const prevPoint = trace[trace.length - 1];
        if (prevPoint) {
          for (const gapPoint of interpolateOcclusionGap(prevPoint, point, 300)) trace.push({ ...gapPoint, source: "i" });
        }
        trace.push(point);
      }
    }

// THE ATHLETE'S BONES, MEASURED ONLY WHEN THE RULER WAS INDEPENDENT OF THEM.
    //
    // A take scaled from a plate, the gravity ruler or a tape-measured grip has every limb in
    // real metres, and a bone does not change -- so those numbers serve every later take, at any
    // angle, with no plate in shot and the feet off the bottom of the frame. A take scaled from
    // shoulder breadth or height teaches nothing: learning a limb from a scale derived from a
    // limb is circular, and the result would propagate wearing the authority of a measurement.
    //
    // Gated here and AGAIN on the server. Two gates on purpose -- this is the one path that can
    // write a wrong number into an athlete's permanent record.
    // AND FROM A TAKE WHOSE OTHER RULERS AGREED ("consensus", 2026-11-16), on the lifts the
    // remembered bone votes on. See RULERS_THAT_MAY_TEACH_A_LIMB for why and for what it measured.
    const independentTeacher = RULERS_THAT_MAY_TEACH_A_LIMB.includes(
      scaleSource as (typeof RULERS_THAT_MAY_TEACH_A_LIMB)[number],
    );
    // LiDAR TEACHES WHEN SOMETHING ELSE AGREED WITH IT (2026-11-25): the floor ruler is independent
    // of the bones, and corroboration keeps a wrong read out of the athlete's record. Its own
    // scale is what the bones are measured with, as a plate's is.
    const lidarTeacherScale =
      !independentTeacher && lidarEstimate != null && scaleVerdict.agreedSources.includes("lidar") && scaleVerdict.agreedSources.length > 1
        ? lidarEstimate.scale
        : null;
    const limbMeasurementSource: string | null = independentTeacher
      ? scaleSource
      : lidarTeacherScale != null
        ? "lidar"
        : consensusWithoutBodyModel != null
          ? "consensus"
          : null;
    // Measured on calibrationInput -- the SAME raw-unit landmarks limbSpansUnits is read from --
    // never on `frames`, whose landmarks are already multiplied by the scale. Teaching from
    // `frames` applied the scale twice and stored every bone about 250x too short (an upper arm
    // of 3mm, 2026-11-16), so the remembered bones could never give back a scale. A bone learned
    // and a bone read have to be the same measurement, or the difference lands in every distance.
    const limbMeasurementsM = independentTeacher
      ? measureLimbsInMetres(calibrationInput, scaleAtBody)
      : lidarTeacherScale != null
        ? measureLimbsInMetres(calibrationInput, lidarTeacherScale)
        : consensusWithoutBodyModel != null
        ? measureLimbsInMetres(calibrationInput, consensusWithoutBodyModel)
        : null;

    // NOW DECIDE WHETHER THIS TAKE'S TORSO STILLNESS MEANS ANYTHING, AND ACT ON IT.
    //
    // Deliberately a second pass. Whether the athlete's torso travelled is a fact about the
    // whole SET, not about a frame -- a squat's first thirty frames look as still as a bench's,
    // and gating inside the loop would have to decide on evidence it does not have yet.
    //
    // A jumped torso means a jumped pose read, and the wrists on that frame jumped with it. So
    // the bar points from those frames are dropped -- a SAMPLE, never the take (RULE #1), and
    // the count is reported so the rejection can be seen rather than inferred.
    const torsoAnchorsSeen = torsoAnchors.filter((a): a is { x: number; y: number } => a != null);
    const torsoGripWidthUnits = (() => {
      const span = medianHalfSpan(halfSpanHistory);
      return span ? Math.hypot(span.x, span.y) * 2 : null;
    })();
    const torsoStillThisTake = torsoWasAtRest(torsoAnchorsSeen, torsoGripWidthUnits, movementType);
    const torsoLongestExcursion = torsoLongestExcursionFrames(torsoAnchorsSeen, torsoGripWidthUnits);
    const torsoSpreadRaw = torsoRestSpreadGrips(torsoAnchorsSeen, torsoGripWidthUnits);
    const torsoSpreadGrips = torsoSpreadRaw == null ? null : Math.round(torsoSpreadRaw * 1000) / 1000;
    let torsoJumpRejections = 0;
    if (torsoStillThisTake && torsoJumpFrameTimes.size > 0) {
      // ONLY A SHORT RUN IS A JUMPED POSE READ (round thirty-two, 2026-12-01). A jumped landmark
      // lasts a frame or two; bench set 2 lost 89 frames in runs up to 1.6s long, whole presses
      // among them, and read 22cm of range against the sensor's 36. A run longer than
      // TORSO_JUMP_MAX_RUN_FRAMES is the body (or the read of it) having moved, not a glitch.
      const droppable = torsoJumpTimesToDrop(torsoJumpFrameSequence, TORSO_JUMP_MAX_RUN_FRAMES);
      const before = trace.length;
      const kept = trace.filter((p) => !droppable.has(p.t));
      // NEVER LET THIS EMPTY A TAKE. If most of the set reads as a jumped torso then the
      // stillness premise is what is wrong, not the frames -- the same reasoning
      // dropAcrossAxisOutliers and rejectImplausibleScales both apply to their own guards.
      if (kept.length >= before / 2) {
        torsoJumpRejections = before - kept.length;
        trace.length = 0;
        trace.push(...kept);
      }
    }

    // See TrackingDiagnostics["trace"]. Reads the trace at call time rather than snapshotting it,
    // so a caller after dropAcrossAxisOutliers (which rewrites the array in place) gets the
    // trimmed count and a caller before it gets the raw one. Every save path below is handed one
    // of these -- the REFUSED paths need it more than the successful one does, and those were
    // the ones reporting nothing at all about why.
    // Which track overwatch read the set from (chooseBarTrack in bar-tracking.ts); set below.
    let barTrackChoice: BarTrackChoice | null = null;
    const traceDiagnostics = (
      repsFound: number | null,
      peakBounds?: {
        repPeaksFlooredToMean?: number;
        repPeaksCappedToMeanRatio?: number;
        repsSampleStarved?: number;
        excursionsRepaired?: number;
        excursionFramesRepaired?: number;
        spikeFramesRepaired?: number;
      },
    ) => {
      let largestGapSeconds: number | null = null;
      for (let i = 1; i < trace.length; i++) {
        const gap = (trace[i].t - trace[i - 1].t) / 1000;
        if (largestGapSeconds == null || gap > largestGapSeconds) largestGapSeconds = gap;
      }
      return {
        points: trace.length,
        repsFound,
        repPeaksFlooredToMean: peakBounds?.repPeaksFlooredToMean,
        repPeaksCappedToMeanRatio: peakBounds?.repPeaksCappedToMeanRatio,
        repsSampleStarved: peakBounds?.repsSampleStarved,
        excursionsRepaired: peakBounds?.excursionsRepaired,
        excursionFramesRepaired: peakBounds?.excursionFramesRepaired,
        spikeFramesRepaired: peakBounds?.spikeFramesRepaired,
        framesUsable,
        framesNoWristOrImplement,
        wristsBelowVisibilityFloor,
        framesVelocityRejected,
        velocityRejections: rejectionEvents.length,
        combinedVelocityRejections: combinedRejectionEvents.length,
        barPointFromBothHands,
        barPointSideFlipped,
        torsoStillThisTake,
        torsoJumpRejections,
        torsoSpreadGrips,
        torsoLongestExcursionFrames: torsoLongestExcursion,
        barPointFromLoneHandCarried,
        barPointFromBareLoneHand,
        barPointFromEquipment,
        barPointFromEquipmentRejected,
        barPointFromEquipmentOverWeakHands,
        barPointFromEquipmentOverDisputedHands,
        handChecks: {
          armLengthLine: handChecks.maxArmLengthMismatch,
          armLengthUsualRatio: armWatch.usualRatio,
          wristsSuspectByArmLength,
          wristsRefusedByArmLength,
          plateDisputeLineGrips: handChecks.plateOverHandsDisputeGrips,
          framesHandsDisputedByRidingPlate,
        },
        barPointFromShoulders,
        barWitness: (barOnBack ? "shoulders" : "hands") as "shoulders" | "hands",
        ...(laterality === "unilateral"
          ? { unilateralWorkingHand, barPointFromWorkingHand, declaredSide, workingHandDisagreesWithDeclaredSide }
          : {}),
        ...(laterality === "unilateral" && unilateralWorkingHand
          ? {
              barPointFromImplementOffset,
              implementOffsetFrames: implementOffsets[unilateralWorkingHand].frames,
              implementOffsetSpread: (() => {
                const spread = implementOffsets[unilateralWorkingHand].spread(oneArmYardstickUnits);
                return spread == null ? null : Math.round(spread * 1000) / 1000;
              })(),
            }
          : {}),
        equipmentVoteLabel: equipmentOffsets.label,
        equipmentAgreementFrames: equipmentOffsets.agreementFrames,
        equipmentOffsetSpreadGrips: (() => {
          const spread = equipmentOffsets.offsetSpreadGrips(torsoGripWidthUnits);
          return spread == null ? null : Math.round(spread * 1000) / 1000;
        })(),
        largestGapSeconds: largestGapSeconds == null ? null : Math.round(largestGapSeconds * 1000) / 1000,
        ...(barTrackChoice ? { barTrack: barTrackChoice } : {}),
      };
    };

    // The scale-free branch. Runs before anything that reads a real-world unit -- form-fault
    // detection, the range-of-motion plausibility check and the power maths all compare against
    // absolute centimetres and would be nonsense here.
    if (scaleRefusalMessage) {
      const unscaled = summarizeTrackedSet(
        normalizeTraceScale(trace),
        // No load: watts are mass times gravity times velocity, and the velocity is in arbitrary
        // units. A power number here would be wrong by whatever the scale turned out to be.
        undefined,
        undefined,
        firstMoveForExercise(exerciseName),
        rejectionEvents,
        1,
        // Rep boundaries relative to this take's own typical rep, since the absolute 20cm floor
        // means nothing without a scale.
        true,
      );
      const scaleFree = unscaled ? toScaleFreeMetrics(unscaled) : null;
      if (scaleFree) {
        await saveScaleFreeAndWarn(
          blob,
          scaleFree,
          scaleRefusalMessage,
          captureDeviceInfo,
          buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null }),
            outcome: "scale_free_only",
            message: scaleRefusalMessage,
            rawFrames,
            trackingMode: coreMlTrackingMode,
            recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
            calibration: { scaleFactor: null, ...calibrationDiagnostics, ...calibrationFrames },
            trace: traceDiagnostics(scaleFree.repCount),
          }),
          uploadPromise,
          forSetNumber,
        skeletonFrames,
      );
        return;
      }
      // Not even a rep boundary could be found, so there is genuinely nothing to report.
      await saveEmptyAndWarn(
        blob,
        scaleRefusalMessage,
        captureDeviceInfo,
        buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null }),
          outcome: "empty_calibration_failed",
          message: scaleRefusalMessage,
          rawFrames,
          trackingMode: coreMlTrackingMode,
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor: null, ...calibrationDiagnostics, ...calibrationFrames },
          trace: traceDiagnostics(null),
        }),
        uploadPromise,
        forSetNumber,
      );
      return;
    }

    // Measured, then reported. The axis decides which direction counts as "up" for this lift,
    // and the travel is how far the tracked point actually went along it -- in raw pixels,
    // before scale. Together they are the other half of every range-of-motion number this
    // pipeline produces, and neither was visible until now.
    // Held against the image vertical before anything is rotated onto it -- see
    // reconcileMovementAxis for the take that made this necessary.
    const axisWitness = reconcileMovementAxis(movementAxisFromGrip(gripPairs), recordingStats.cameraRollDeg ?? null);
    const movementAxis = axisWitness.axis;

    // Frames where the tracked point was not on the bar, thrown out before anything is measured
    // -- see dropAcrossAxisOutliers. The across-axis travel this take reported (150cm on a bar
    // that moves a few centimetres sideways) is what this is for, and the rep count is what it
    // was costing.
    const { kept: cleanedTrace, dropped: acrossOutliersDropped } = dropAcrossAxisOutliers(
      trace,
      movementAxis,
    );
    trace.length = 0;
    trace.push(...cleanedTrace);
    calibrationDiagnostics.tracePointsDroppedOffAxis = acrossOutliersDropped;

    if (trace.length > 0) {
      const ax = movementAxis ?? { x: 0, y: 1 };
      let minAlong = Infinity;
      let maxAlong = -Infinity;
      let minAcross = Infinity;
      let maxAcross = -Infinity;
      for (const p of trace) {
        const along = p.x * ax.x + p.y * ax.y;
        const across = -p.x * ax.y + p.y * ax.x;
        if (along < minAlong) minAlong = along;
        if (along > maxAlong) maxAlong = along;
        if (across < minAcross) minAcross = across;
        if (across > maxAcross) maxAcross = across;
      }
      // METRES, NOT PIXELS. The trace has already been multiplied by the scale by the time it
      // is pushed (see effectiveScale above), so the first version of this reported a real 0.18m
      // squat as "0px" -- rounded away, and reading as though the bar had never moved. Reported
      // in centimetres now, with the pixel equivalent alongside it so it can still be held up
      // against the plate diameter on the line above, which is the comparison that makes it
      // mean something.
      calibrationDiagnostics.axisSource = axisWitness.source;
      calibrationDiagnostics.gripAxisFromVerticalDeg = axisWitness.gripAxisFromVerticalDeg;
      calibrationDiagnostics.movementAxis = movementAxis
        ? { x: Math.round(movementAxis.x * 10000) / 10000, y: Math.round(movementAxis.y * 10000) / 10000 }
        : null;
      calibrationDiagnostics.positionScaleCorrection = positionScaleCorrection ?? null;
      calibrationDiagnostics.body3DRuler = body3DRulerDiagnostics;
      // The LiDAR reading beside every other ruler, as ratios, so overwatch's cross-check (does
      // the body agree with the floor? does the plate?) is in the export on every take.
      calibrationDiagnostics.bodyLoss = measureBodyLoss(rawFrames);
      // One-arm lifts: which arm is nearer the phone, the scale at that hand, and whether the take
      // used it -- see working-hand-depth.ts.
      calibrationDiagnostics.workingHandDepth = handDepth ? { ...handDepth, applied: scaleAtHandApplies, bodyDistanceFrom: handDistance.from } : null;
      calibrationDiagnostics.lidarFloor = {
        scan: recordingStats.lidarFloor ?? null,
        unavailableBecause: recordingStats.lidarFloorUnavailableBecause ?? null,
        scale: lidarRuler.reading?.scale ?? null,
        distanceM: lidarRuler.reading ? Math.round(lidarRuler.reading.distanceM * 1000) / 1000 : null,
        framesUsed: lidarRuler.reading?.framesUsed ?? null,
        ankleHeightM: lidarRuler.reading ? Math.round(lidarRuler.reading.ankleHeightM * 1000) / 1000 : null,
        rayDownwardComponent: lidarRuler.reading ? Math.round(lidarRuler.reading.rayDownwardComponent * 1000) / 1000 : null,
        depthRatioToFeet: lidarRuler.reading?.depthRatioToFeet != null ? Math.round(lidarRuler.reading.depthRatioToFeet * 1000) / 1000 : null,
        measuredAt: lidarRuler.reading?.measuredAt ?? null,
        handsDistanceFrom: lidarRuler.reading?.handsDistanceFrom ?? null,
        poseDepthRatioToFeet: lidarRuler.reading?.poseDepthRatioToFeet != null ? Math.round(lidarRuler.reading.poseDepthRatioToFeet * 1000) / 1000 : null,
        handsMeasuredAt: lidarRuler.reading?.handsMeasuredAt ?? null,
        anchoredOn: lidarRuler.reading?.anchoredOn ?? null,
        ...sceneRecord(lidarRuler, recordingStats.lidarFloor ?? null, recordingStats),
        ...lensRecord(lidarRuler.reading),
        uncertaintyFraction: lidarRuler.reading ? Math.round(lidarRuler.reading.uncertaintyFraction * 1000) / 1000 : null,
        learnedVersion: lidarLearned?.learnedVersion ?? null,
        scaleBeforeLearning: lidarLearned?.scaleBeforeLearning ?? null,
        refusedBecause: lidarRuler.refusedBecause,
        scaleIfAdmitted: lidarRuler.readingIfAdmitted?.scale ?? null,
        distanceIfAdmittedM: lidarRuler.readingIfAdmitted ? Math.round(lidarRuler.readingIfAdmitted.distanceM * 1000) / 1000 : null,
        fovDeg: lidarFovDeg ?? null,
        ratioTo: lidarRuler.reading
          ? Object.fromEntries(
              scaleCandidatesRaw
                .filter((c) => c.source !== "lidar")
                .map((c) => [c.source, Math.round((c.scale / lidarRuler.reading!.scale) * 1000) / 1000]),
            )
          : {},
      };
      // What the athlete's remembered bones read on this take, whether or not they voted, so
      // every take scores the model against the blend (and the sensor, when one is beside it).
      calibrationDiagnostics.bodyModel = bodyModelReading
        ? {
            scale: bodyModelReading.scale,
            uncertaintyFraction: bodyModelReading.uncertaintyFraction,
            limbsVoting: bodyModelReading.limbsVoting,
            limbs: bodyModelReading.limbs as Record<string, number>,
            voted: bodyModelVotes && !skeletonVotes,
          }
        : null;
      // The skeleton is taught only by a ruler the body had no hand in: a corroborated LiDAR read,
      // or a plate, gravity or measured grip that set the scale. Never by the rulers' consensus.
      const skeletonTeacher =
        lidarTeacherScale != null
          ? { scale: lidarTeacherScale, source: "lidar" }
          : independentTeacher && (SKELETON_TEACHERS as readonly string[]).includes(scaleSource)
            ? { scale: scaleAtBody, source: scaleSource as string }
            : null;
      const skeletonMetres = skeletonTeacher ? measureLimbsInMetres(liftFrames, skeletonTeacher.scale) : null;
      calibrationDiagnostics.bodySkeleton = {
        scale: skeletonReading?.scale ?? null,
        uncertaintyFraction: skeletonReading?.uncertaintyFraction ?? null,
        limbsVoting: skeletonReading?.limbsVoting ?? 0,
        limbs: (skeletonReading?.limbs ?? {}) as Record<string, number>,
        taughtBy: skeleton.taughtBy as Record<string, string>,
        known: skeleton.known as Record<string, SkeletonCandidate[]>,
        framesAtTheLift: liftFrames.length,
        framesInTake: calibrationInput.length,
        // Whether it voted in this take's scale, and what the scale reads without it.
        voted: skeletonVotes,
        scaleWithout: skeletonVotes
          ? (reconcileScaleEstimates(plausibleScales.filter((c) => c.source !== "body_model"), scaleTunables.maxScaleAgreementTolerance).scale ?? null)
          : null,
        taught:
          skeletonTeacher && skeletonMetres && Object.keys(skeletonMetres).length > 0
            ? { metres: skeletonMetres as Record<string, number>, source: skeletonTeacher.source, lift: exerciseName }
            : null,
        // Which of those readings cannot be this athlete's bone (their height, or the bone once it
        // has settled) and so will not be folded in. The take is untouched either way (Rule #1).
        flagged: skeletonMetres
          ? (sortSkeletonReadings(skeletonMetres, heightIn, bodyModel as StoredBodyModel | null | undefined).refused as Record<string, { metres: number; because: string }>)
          : {},
      };
      // WHAT THE MEMORY HOLDS FOR THIS LIFT, whether or not it could be read (2026-12-07). The RDL
      // of that day had `bodyModel: null` and nothing said why: no bones stored, or bones whose
      // spread across takes is past LIMB_CONVERGED_MAX_SPREAD. Each bone's length, takes and spread.
      calibrationDiagnostics.bodyModelStored = storedBonesForLift(bodyModel as StoredBodyModel | null | undefined, exerciseName);
      calibrationDiagnostics.bodyModelAcrossLifts = acrossLiftsReading
        ? {
            scale: acrossLiftsReading.scale,
            uncertaintyFraction: acrossLiftsReading.uncertaintyFraction,
            limbsVoting: acrossLiftsReading.limbsVoting,
            limbs: acrossLiftsReading.limbs as Record<string, number>,
            fromLifts: bonesFromOtherLifts.fromLifts,
          }
        : null;
      // THE SHOULDER RULER, REFUSED OR NOT. Three takes across 2026-10-05/06 had this ruler
      // silently absent from scaleCandidates, body_3d alone at 100% of the weight, and all three
      // read 34-43% LOW while every corroborated take landed inside 8%. The export could not say
      // why the second witness was missing. See shoulderRuler in body-scale-fallback.ts.
      calibrationDiagnostics.shoulderRuler = {
        scale: shoulderScale.scale,
        uncertaintyFraction: shoulderScale.uncertaintyFraction,
        medianSpanUnits: shoulderScale.medianSpanUnits,
        framesUsed: shoulderScale.framesUsed,
        framesRejectedForAngle: shoulderScale.framesRejectedForAngle,
        rejectedBecause: shoulderScale.rejectedBecause,
        spanSpreadFraction: shoulderScale.spanSpreadFraction,
        // The grip span beside the shoulder span, from the same frames and the same tracker.
        // Recorded because this ruler is nothing but a constant divided by that shoulder span,
        // and the span foreshortens as the athlete turns while the constant does not. Reads
        // and gates nothing -- see the field's comment in tracking-diagnostics.ts, and the
        // confound in it that three takes could not settle.
        gripToShoulderSpanRatio:
          gripWidthPx != null && gripWidthPx > 0
            && shoulderScale.medianSpanUnits != null && shoulderScale.medianSpanUnits > 0
            ? Math.round((gripWidthPx / shoulderScale.medianSpanUnits) * 1000) / 1000
            : null,
      };
      calibrationDiagnostics.axisForeshortening = axisForeshortening;
      // THE DETECTOR'S BOX AGAINST THE SIZE A PLATE WOULD BE ON THIS TAKE.
      //
      // Needs the blended scale, which is why it is filled here rather than where the rest of
      // the gate's record is built. A bumper plate is 0.45m (PLATE_NOMINAL_SIZE_M, the same
      // constant the plate ruler itself divides by), so at this take's own metres-per-pixel a
      // plate's long edge would be 0.45 / scaleFactor pixels. Dividing what was actually boxed
      // by that turns three sessions of unscoreable `plateRejectedReasons` into one number that
      // needs no sensor: 2.09 / 2.81 / 6.73 on 2026-10-09's press / row / bench.
      //
      // Guarded on a positive scale because a take that never resolved one has nothing to
      // divide by -- and a null here is honest, where a zero would read as a perfect box.
      // JUDGED AGAINST A SCALE THE PLATE DID NOT HELP SET, or the answer is circular.
      //
      // The first version of this divided by `scaleFactor`, and the Pendlay Row of 2026-10-09
      // showed within hours why that is useless exactly when it matters: on that take the plate
      // WON the vote at 100%, so `0.45 / scaleFactor` returns the plate's own box and the ratio
      // came back 1.000 -- a perfect score, on the take whose plate was 60% wrong and had just
      // cost the set two thirds of its range of motion.
      //
      // So the yardstick is the blend with the plate taken out. On a take where the plate lost
      // anyway this changes nothing; on a take where it won it is the difference between a
      // measurement and a tautology.
      const plateFreeScale = reconcileScaleEstimates(
        plausibleScales.filter((e) => e.source !== "plate"),
        // The same ceiling the real blend used, or this yardstick would be judged by a different
        // agreement test than the thing it is scoring.
        scaleTunables.maxScaleAgreementTolerance,
      ).scale;
      if (plateFreeScale != null && plateFreeScale > 0 && plateScaleRaw?.measured != null) {
        const expectedPx = PLATE_NOMINAL_SIZE_M / plateFreeScale;
        objectGateDiagnostics.expectedPlateLongEdgePx = Math.round(expectedPx * 10) / 10;
        objectGateDiagnostics.plateBoxToExpectedRatio =
          expectedPx > 0 ? Math.round((plateScaleRaw.measured / expectedPx) * 1000) / 1000 : null;
      }
      calibrationDiagnostics.objectGate = objectGateDiagnostics;
      // EVERY STEP THE SCALE BLEND TOOK, plus WHICH of the 54 filmable identities' numbers were
      // in play. Scott, 2026-10-07: "if you can't see, and can't guess, then put it in the export
      // file I download, that way we can exactly see what's happening."
      //
      // The identity is here because the record is per capture and each capture belongs to ONE
      // filmable thing: `shared/camera-tunables-by-lift.ts` hands this take its own record, and
      // without the name on the row you cannot tell whose numbers produced the weights. The
      // MECHANISM stays shared -- one blend, one arbiter, read the "its own numbers" section --
      // what is per-lift is the numbers it was handed, so those are what get written down.
      //
      // It is a RECORDING. It gates nothing and withholds nothing (Rule #1): the scale returned
      // is identical with this block deleted, which `the-blend-shows-its-work.test.ts` proves.
      if (scaleVerdict.blendTrace) {
        const t = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName)).values;
        calibrationDiagnostics.scaleBlend = {
          ...scaleVerdict.blendTrace,
          identity: exerciseName,
          romBucket: romBucketForExercise(exerciseName) ?? null,
          rulerUncertainties: {
            height: t.heightRulerUncertainty,
            depth: t.depthRulerUncertainty,
            depthBias: t.depthRulerBias,
            ankle3d: t.ankle3DRulerUncertainty,
          },
        };
      }
      // HOW MANY WITNESSES THE SCALE ACTUALLY HAD. `scaleCorroborated` already says yes or no;
      // this says how thin. One witness is the state every badly-wrong take of this session was
      // in, so it is recorded as a number rather than counted off the candidate list by hand.
      calibrationDiagnostics.scaleWitnesses = {
        votingCount: (calibrationDiagnostics.scaleCandidates ?? []).filter(
          (candidate) => (candidate as { weightPct?: number }).weightPct !== 0,
        ).length,
        sources: (calibrationDiagnostics.scaleCandidates ?? []).map((candidate) => candidate.source),
      };
      calibrationDiagnostics.gripPairsUsed = gripPairs.length;
      calibrationDiagnostics.traceTravelAlongCm = (maxAlong - minAlong) * 100;
      calibrationDiagnostics.traceTravelAcrossCm = (maxAcross - minAcross) * 100;
      // WALKED vs WENT. Path is summed step to step; displacement is the span above. Only a
      // wandering tracked point separates them, and that separation is what inflates velocity
      // while leaving range of motion alone -- see computeSpeeds in bar-tracking.ts. Recorded so
      // the ratio can be read straight off the report instead of derived from a raw trace.
      let walked = 0;
      for (let i = 1; i < trace.length; i++) {
        const a = trace[i - 1];
        const b = trace[i];
        walked += Math.abs((b.x - a.x) * ax.x + (b.y - a.y) * ax.y);
      }
      calibrationDiagnostics.tracePathCm = walked * 100;
      calibrationDiagnostics.traceDisplacementCm = (maxAlong - minAlong) * 100;
      // THIS LIFT'S OWN SMOOTHING, NOT THE SHARED CONSTANT. It wrote VELOCITY_SMOOTHING_MS
      // until 2026-10-31, which was the right value only while every lift shared it. Round
      // four (2026-10-30) gave the Bench Press velocitySmoothingMs 200 in FITTED_OVERRIDES
      // and bar-tracking.ts reads it off the record (`tune.velocitySmoothingMs`, the
      // speedsReportedMps line), so the PIPELINE was already correct and only the record was
      // wrong -- every bench export since has said 165 for a take smoothed at 200. The first
      // export carrying a per-lift override is the first one that needed this field to be
      // true, which is exactly when it stopped being: a correction wired to one of two paths,
      // invisible because the path that IS taken looks like it worked.
      calibrationDiagnostics.velocitySmoothingMs = cameraTunablesFor(
        exerciseName,
        romBucketForExercise(exerciseName),
      ).values.velocitySmoothingMs;
      // THE WHOLE RECORD, NOT ONE FIELD OF IT. Which build a capture ran on -- and so which
      // per-lift numbers -- has been read off the run list every round; the record itself,
      // with each number's source, answers it from the export. Scott, 2026-11-05.
      {
        const record = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName));
        calibrationDiagnostics.liftRecord = {
          identity: record.identity,
          tracker: record.tracker,
          romBucket: romBucketForExercise(exerciseName) ?? null,
          values: { ...record.values },
          sources: { ...record.sources },
        };
        // WHICH OVERWATCH THIS TAKE RAN ON, and the three numbers the phone was handed.
        calibrationDiagnostics.overwatch = { version: overwatchVersion, settings: { ...arbiterTunables } };
      }
      if (scaleFactor && scaleFactor > 0) {
        calibrationDiagnostics.traceTravelAlongPx = (maxAlong - minAlong) / scaleFactor;
        calibrationDiagnostics.traceTravelAcrossPx = (maxAcross - minAcross) / scaleFactor;
      }
    }

    const liftTunables = cameraTunablesFor(exerciseName, romBucketForExercise(exerciseName));
    const faultEvidence: FormFaultEvidence[] = [];
    // The hands' trace read at a given scale correction: the take's own, and (plate-ruler-read.ts)
    // the take's own times the plate's ruler when the plate says the hands' ruler is wrong.
    const summarizeSet = (points: TrackedPoint[]) => summarizeSetAtScale(points, positionScaleCorrection ?? 1);
    const summarizeSetAtScale = (points: TrackedPoint[], scaleCorrection: number) => summarizeTrackedSet(
      points,
      loadKg,
      heightIn,
      // Was undefined: this native path -- the one that actually runs on the phone -- passed no
      // starting direction at all, so every rep's concentric was decided by phase speed alone.
      // The manual has a definitive answer for all 91 bar-path lifts, including every bench and
      // overhead press, which the movementType taxonomy could never supply.
      firstMoveForExercise(exerciseName),
      rejectionEvents,
      scaleCorrection,
      false,
      // The rep gate now comes from this movement's own range of motion rather than one flat
      // 20cm for every lift -- see repAmplitudeGateCm. Same bucket implausibleRangeOfMotion is
      // given below, so the floor a rep has to clear and the floor below which a reading is
      // called impossible are stated once, in one table.
      romBucketForExercise(exerciseName),
      // And the direction of the lift comes from the bar, measured, rather than from the trace,
      // inferred. Null on a one-handed movement or a take where the pair never held, which puts
      // it back on the trace's own principal component.
      movementAxis,
      // The set's prescribed reps choose between the segmenter's own candidate gates -- the
      // bench take whose un-rack and re-rack outweighed its presses (segmentPhasesRelative).
      targetReps ?? null,
      // THIS LIFT'S OWN NUMBERS, not the pipeline's (shared/camera-tunables-by-lift.ts). Resolved
      // once per take from the exercise's name, so a number fitted on one lift is written into
      // that lift's record and cannot reach another -- Scott, 2026-10-06: "if we're testing let's
      // say a 40 yard dash, it shouldn't change any bench press numbers." Identical values to
      // before today, by construction (camera-tunables-are-a-copy.test.ts).
      liftTunables,
    );
    // OVERWATCH READS THE SET FROM THE PLATE'S OWN TRACK when the hands' track missed the logged
    // count and the plate's met it with reps more alike (chooseBarTrack). Nothing is refused.
    const barTrackRead = chooseBarTrack(trace, targetReps ?? null, summarizeSet);
    barTrackChoice = barTrackRead.choice;
    // The phone's live plate, read as a set and RECORDED beside the hands (decides nothing): how
    // much of the trace carried it and what it reads. See livePlateTrackRecord.
    const livePlate = livePlateTrackPoints(trace);
    if (calibrationDiagnostics) {
      calibrationDiagnostics.livePlateTrack = livePlateTrackRecord({
        points: trace.length,
        withPlate: trace.filter((p) => p.equipmentRawY != null).length,
        metrics: livePlate ? summarizeSet(livePlate.points) : null,
      });
    }
    // THE PLATE'S OWN READING OF THE SET (plate-ruler.ts): the detector's boxes on the saved clip,
    // measured by the plate's own height, so it carries its own scale (correction 1) and its own
    // vertical. Summarized and recorded on every lift that has one; the set's numbers come from
    // it only where this lift's own record lets the plate lead and the read earned the take
    // (plate-ruler-read.ts). Nothing is refused: with no plate read the hands' reading stands.
    // This lift's own correction to the plate's reading (plateRulerBias): the box runs a little
    // taller or shorter than the plate on a given view of it.
    const plateRulerBias = liftTunables.values.plateRulerBias;
    const plateTrackPoints = plateRead?.track
      ? plateRead.track.points.map((p) => ({ t: p.t, x: p.x * plateRulerBias, y: p.y * plateRulerBias, confidence: p.confidence }))
      : null;
    const plateRulerMetrics = plateTrackPoints
      ? summarizeTrackedSet(
          plateTrackPoints.map((p) => ({ t: p.t, x: p.x, y: p.y, z: 0, confidence: p.confidence, source: "e" as const })),
          loadKg,
          heightIn,
          firstMoveForExercise(exerciseName),
          [],
          1,
          false,
          romBucketForExercise(exerciseName),
          { ...IMAGE_VERTICAL_AXIS },
          targetReps ?? null,
          liftTunables,
        )
      : null;
    const plateRulerRead = decideByPlateRuler({
      leads: liftTunables.values.plateRulerLeads > 0,
      setsScale: liftTunables.values.plateRulerSetsScale > 0,
      loggedReps: targetReps ?? null,
      hands: barTrackRead.metrics,
      plate: plateRulerMetrics,
      report: plateRead?.report ?? null,
      plateDiameterM: PLATE_DIAMETER_M * plateRulerBias,
      remeasureHands: (factor) =>
        chooseBarTrack(trace, targetReps ?? null, (points) => summarizeSetAtScale(points, (positionScaleCorrection ?? 1) * factor)).metrics,
      // The live plate as it votes (with the lift's plate bias) over the scale the take used: asked
      // only when the saved clip gave no usable plate (plate-ruler-read.ts, rule 3).
      livePlateOverTakeScale:
        plateScaleRaw?.scale != null && scaleFactor != null && scaleFactor > 0
          ? (plateScaleRaw.scale * liftTunables.values.plateScaleBias) / scaleFactor
          : null,
    });
    if (plateRead) {
      calibrationDiagnostics.plateRuler = plateRulerRead.decision;
      logDebug("CAM", describePlateRulerDecision(plateRulerRead.decision));
    }
    // OVERWATCH'S FRAME-BY-FRAME PATH (frame-handoff.ts): each frame goes to the source it trusts
    // most on that frame, each wrist judged alone, the object beside them, a false confidence
    // refused. Built and recorded on every take; the set's numbers come from it only where this
    // lift's own record lets it lead and it earned the take. Nothing is refused (Rule #1).
    const handoffRead = readTakeByHandoff({
      frames: handoffFrames,
      workingHand: unilateralWorkingHand ?? null,
      bodyCarries: barOnBack,
      clipObject: plateTrackPoints,
      clipObjectIsRuler: liftTunables.values.plateRulerLeads > 0,
      settings: { handTrust: liftTunables.values.handoffHandTrust, objectTrust: liftTunables.values.handoffObjectTrust },
    });
    const handoffOnPlateRuler = handoffRead?.ruler === "clip_object";
    const handoffMetrics = handoffRead
      ? summarizeTrackedSet(
          handoffRead.points
            .filter((p) => p.placed)
            .map((p) => ({ t: p.t, x: p.x, y: p.y, z: 0, confidence: p.confidence, source: traceSourceOf(p.winners) })),
          loadKg,
          heightIn,
          firstMoveForExercise(exerciseName),
          [],
          handoffOnPlateRuler ? 1 : positionScaleCorrection ?? 1,
          false,
          romBucketForExercise(exerciseName),
          handoffOnPlateRuler ? { ...IMAGE_VERTICAL_AXIS } : movementAxis,
          targetReps ?? null,
          liftTunables,
        )
      : null;
    const handoffDecided = decideByHandoff({
      leads: liftTunables.values.frameHandoffLeads > 0,
      loggedReps: targetReps ?? null,
      before: plateRulerRead.metrics,
      handoff: handoffMetrics,
      read: handoffRead,
    });
    const metrics = handoffDecided.metrics;
    calibrationDiagnostics.frameHandoff = { ...handoffDecided.decision, frames: packHandoffLog(handoffFrameLog(handoffFrames, handoffRead)) };
    // How big the held object was boxed, in pixels and at this take's scale. Recorded; votes in nothing.
    const heldSize = heldObjectSize(objectBoxes, coreMlTrackingMode ?? null, scaleFactor ?? null);
    // THE ATHLETE'S OWN DUMBBELL, FROM THE CAMERA'S MEMORY (shared/held-object-memory.ts): what its
    // learned length says this take's scale is, beside the scale the take used. Recorded only.
    const heldKey = heldObjectKey(coreMlTrackingMode ?? null, loadKg ?? null);
    calibrationDiagnostics.heldObject = heldSize
      ? {
          ...heldSize,
          loadKg: loadKg ?? null,
          learned: readHeldObject(
            (bodyModel as { heldObjects?: HeldObjectMemory } | null | undefined)?.heldObjects,
            heldKey,
            heldSize.longEdgePx,
            scaleFactor ?? null,
          ),
        }
      : null;
    logDebug("CAM", describeHandoffDecision(handoffDecided.decision));
    if (!metrics) {
      // "MAKE SURE THE BAR STAYS IN FRAME" WAS A GUESS, AND ON A REAL TAKE IT WAS WRONG.
      //
      // This branch fired on a ten-rep bench press where the bar never left the shot: the
      // detector had it on 676 of 763 frames and the left hand on 691. The athlete was told to
      // keep the bar in frame, which he had, and the set was saved with nothing in it.
      //
      // Reaching here does not mean the bar was lost. summarizeTrackedSet returns null for two
      // reasons -- too few tracked points to work with, or points it could not split into reps --
      // and only the first is about framing. The evidence separating them is already sitting in
      // this function, so the message is chosen from it instead of assumed.
      const TOO_FEW_POINTS = 6;
      const message =
        trace.length < TOO_FEW_POINTS
          ? "Couldn't get a clean read on this take. The clip is saved."
          : "Couldn't tell the reps apart in this one. The bar was tracked, but its path didn't " +
            "break into separate reps.";

      // And a take this well tracked should not come back empty. The scale-free summary one
      // branch up already recovers rep count, tempo and velocity loss from a trace with no usable
      // scale -- every one of those is a duration or a ratio, so none of them needs metres. It
      // was only ever reachable when calibration failed outright; a take that HAD a scale and
      // then failed to segment at it got nothing at all, which is strictly less than this same
      // trace would have produced with no calibration whatsoever.
      const unscaled = summarizeTrackedSet(
        normalizeTraceScale(trace),
        undefined,
        undefined,
        firstMoveForExercise(exerciseName),
        rejectionEvents,
        1,
        true,
      );
      const scaleFree = unscaled ? toScaleFreeMetrics(unscaled) : null;
      if (scaleFree) {
        await saveScaleFreeAndWarn(
          blob,
          scaleFree,
          message,
          captureDeviceInfo,
          buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null }),
            outcome: "scale_free_only",
            message,
            rawFrames,
            trackingMode: coreMlTrackingMode,
            recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
            calibration: { scaleFactor, ...calibrationDiagnostics, ...calibrationFrames },
            trace: traceDiagnostics(scaleFree.repCount),
          }),
          uploadPromise,
          forSetNumber,
        skeletonFrames,
      );
        return;
      }

      await saveEmptyAndWarn(
        blob,
        message,
        captureDeviceInfo,
        buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null }),
          outcome: "empty_no_clean_read",
          message,
          rawFrames,
          trackingMode: coreMlTrackingMode,
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor, ...calibrationDiagnostics, ...calibrationFrames },
          trace: traceDiagnostics(null),
        }),
        uploadPromise,
        forSetNumber,
      );
      return;
    }

    // Last line of defence, and the only one no camera angle can defeat: every check before
    // this asks whether the geometry LOOKED trustworthy, and two versions of that got fooled by
    // a real bench set filmed from the foot of the bench. This asks whether the ANSWER is
    // possible for a human body. A calibration off by 4x cannot hide from it, whatever the
    // camera was doing. Routed through the same saveEmptyAndWarn path a failed calibration
    // already uses -- the clip is still saved for the coach, only the numbers are withheld.
    // Not expectedPatternFromName: that one's answers also drive the pattern-mismatch trust
    // penalty, which only means anything across the four patterns guessMovementPattern can
    // return. See romBucketForExercise's own comment.
    const romBucket = romBucketForExercise(exerciseName);
    // Two ways the same wrong scale shows itself, and a take only had to survive one of them.
    // A bar reported as drifting a metre off line is the scale talking, not the athlete.
    const romProblem =
      implausibleRangeOfMotion(
        metrics.romCm,
        heightIn,
        romBucket,
        // The live trace is in metres; every threshold this is compared against is in
        // centimetres, so convert on the way in.
        (traceSpanAlongLift(trace) ?? 0) * 100,
      ) ??
      implausibleBarPathDeviation(metrics.barPathDeviationCm, heightIn, romBucket);
    // A SUSPECT SCALE IS NOT A REASON TO WITHHOLD THE NUMBERS. IT IS A REASON TO SAY SO.
    //
    // This branch used to throw away every scaled metric when the bar-path check said the scale
    // was off by a known factor, and fall back to the scale-free set. The athlete pressed record,
    // did ten reps, and got a red banner. Scott, after it happened to a retake: "it automatically
    // recorded over, so I just tested with nothing to show for it" -- and then, flatly: "The
    // camera should never reject. Ever. If I get one more rejection I'm going to flip out."
    //
    // He is right and it is already written down (CLAUDE.md, "THE CAMERA NEVER REJECTS A TAKE"):
    // a number wrong by a known factor is EVIDENCE -- it can be held against a bar sensor,
    // replayed, and used to find the fault -- and a withheld number is nothing at all. The
    // accuracy caveat is already on every surface that shows one of these, which is how a reader
    // is told not to trust it. Silence is not.
    //
    // So the scaled metrics are kept and the warning is attached, rather than the other way
    // round. What was a refusal is now an annotation. The diagnostics still record the outcome
    // so the tracking report can find these takes.
    // NOTHING ON SCREEN. Scott, 2026-09-29, on the banner this used to raise ("Range of motion
    // came out as 116cm ... Filming square to the side, camera level with the bar, gives the
    // most reliable read"): fix it, and never have it pop up again -- the athlete films from
    // any angle. The take that raised it was not a scale fault at all: the segmenter had gated
    // the real presses out and measured the athlete standing up, so the banner blamed the
    // camera angle for a rep-splitting bug. The finding is kept, in the diagnostics only, where
    // the tracking report reads it; the athlete sees the same accuracy caveat every camera
    // number carries, and no instruction about where to stand. See CLAUDE.md, Rule #1.
    if (romProblem) {
      const message = `${romProblem} Recorded for the tracking report; nothing was withheld.`;
      await saveTrackedAndWarn(
        blob,
        metrics,
        captureDeviceInfo,
        buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null }),
          outcome: "scale_suspect",
          message,
          rawFrames,
          trackingMode: coreMlTrackingMode,
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor, ...calibrationDiagnostics, ...calibrationFrames },
          trace: traceDiagnostics(metrics.repBreakdown.length, metrics),
          // A SET REPEATS ITSELF, AND THAT IS A LABEL -- see rep-consistency.ts. An athlete's
          // range of motion does not change between rep 3 and rep 4, so the spread across reps
          // measures the tracker's own noise, free, on every set. A rep at half the others is a
          // segmentation error (two fused, or one split) rather than a short rep.
          limbMeasurementsM,
          limbMeasurementSource,
          limbMeasurementLift: limbMeasurementsM ? exerciseName : null,
      repConsistency: repConsistency(
            metrics.repBreakdown.map((r) => ({ repNumber: r.repNumber, romCm: r.romCm })),
          ),
        }),
        uploadPromise,
        forSetNumber,
        skeletonFrames,
      );
      return;
    }

    // What this framing costs, stated as a fact about one axis rather than as a verdict on the
    // take -- see cameraViewMismatch. It goes into trackingDiagnostics.cameraView for the report
    // and NOWHERE the athlete can see it: until build 574 this was a toast, and Rule #1's
    // 2026-09-29 clause is that no take raises a banner about its angle, however gently worded.
    const cameraViewDiagnostics = {
      subjectFacing: subjectFacing ?? "unknown",
      expectedView: expectedCameraView(exerciseName),
      note: cameraViewMismatch(subjectFacing ?? "unknown", expectedCameraView(exerciseName)),
    };

    // On an Olympic lift the bar deliberately does not travel a straight vertical line -- it
    // loops back around the knees and in under the athlete. Bar-path deviation measures distance
    // from a straight line and peak velocity is read off that same trace, so on these lifts a
    // technically correct rep scores WORSE than a bad one hauled up in a straight line.
    //
    // THE NUMBERS ARE STILL SAVED. They used to be nulled here, and that was a refusal: a
    // clean filmed on a phone produced no bar path and no peak velocity at all, so there was
    // nothing to compare against a bar sensor and nothing to calibrate the Olympic path model
    // with. Rule #1 -- the camera never rejects a take. `barPathAssumptionInvalid` is the flag
    // that tells a renderer not to chart them and tells a reader not to trust them, which is
    // what "accept it wrong and say what it is" looks like. Range of motion, timing, velocity
    // loss and rep count are unaffected and mean what they usually mean.
    const olympicPath = barPathAssumptionInvalid(exerciseName);
    if (olympicPath) {
      metrics.barPathAssumptionInvalid = true;
    }

    metrics.formFaults = detectFormFaults(
      frames,
      // 0 on an Olympic lift: the deviation is saved above but it is measured against a
      // straight-line assumption this lift breaks on purpose, so feeding it to the fault
      // detector would flag correct technique as a fault. 0 is how this parameter spells
      // "nothing to report". The number itself is still on the row.
      olympicPath ? 0 : (metrics.barPathDeviationCm ?? 0),
      "lift",
      movementType,
      equipment,
      tiltReadings,
      undefined,
      metrics.repBreakdown.map((r) => ({ startT: r.startT, endT: r.endT })),
      formFaultThresholds,
      // The grip separation the tilt angle would be divided by. See MIN_TILT_GRIP_SPAN_PX.
      gripWidthPx ?? null,
      // WHERE DOWN IS. The phone's own roll from CoreMotion, so the bar's tilt is measured
      // against gravity rather than against the image -- the same witness reconcileMovementAxis
      // uses for the movement axis, now reaching the fault that makes a claim about the bar.
      // See detectFormFaults' own comment for what gravity does and does not fix here.
      recordingStats.cameraRollDeg ?? null,
      // And how far perspective had already rotated the grip line, measured by the grip rather
      // than by the tilt, so the two are independent.
      axisWitness.gripAxisFromVerticalDeg,
      // WHY EACH RULE DECIDED WHAT IT DID, including the ones that said nothing. See
      // FormFaultEvidence: a withheld coaching claim and an absent problem are indistinguishable
      // without this, and two rules now withhold on purpose.
      faultEvidence,
    );

    if (movementType === "Squat" && laterality !== "unilateral") {
      const legDrive = computeLegDriveAsymmetry(
        frames,
        metrics.repBreakdown.map((r) => ({ startT: r.startT, endT: r.endT })),
      );
      const validEntries = legDrive
        .map((d, i) => (d ? { repNumber: metrics.repBreakdown[i].repNumber, ...d } : null))
        .filter((d): d is NonNullable<typeof d> => d !== null);
      metrics.legDriveAsymmetry = validEntries.length > 0 ? validEntries : null;
    } else {
      metrics.legDriveAsymmetry = null;
    }

    if (usesSharedBar && laterality !== "unilateral" && (movementType === "Push" || movementType === "Pull")) {
      const armDrive = computeArmDriveAsymmetry(
        leftVelocitySamples,
        rightVelocitySamples,
        metrics.repBreakdown.map((r) => ({ startT: r.startT, endT: r.endT })),
      );
      const validArmEntries = armDrive
        .map((d, i) => (d ? { repNumber: metrics.repBreakdown[i].repNumber, ...d } : null))
        .filter((d): d is NonNullable<typeof d> => d !== null);
      metrics.armDriveAsymmetry = validArmEntries.length > 0 ? validArmEntries : null;
    } else {
      metrics.armDriveAsymmetry = null;
    }

    const guess = guessMovementPattern(frames, movementType);
    const expectedPattern = expectedPatternFromName(exerciseName);
    const patternMismatch = guess.pattern !== "unknown" && !!expectedPattern && guess.pattern !== expectedPattern;

    // Kinetic-chain consistency, folded in as one more trust-score signal (see
    // chainConsistencyPenalty's own comment) -- only for the movement types that actually have a
    // relevant chain: leg (hip-knee-ankle) for a lower-body lift, arm (shoulder-elbow-wrist) for
    // a press/pull. Neither applies to a Hinge/Carry/etc. arm-wise or a Push/Pull leg-wise, so
    // this stays a Map rather than a flat penalty -- reps outside the relevant movement type
    // simply get no entry, and computeRepTrustScores treats a missing entry as no penalty.
    const chainType: "leg" | "arm" | null =
      movementType != null && LOWER_BODY_MOVEMENT_TYPES.has(movementType)
        ? "leg"
        : movementType === "Push" || movementType === "Pull"
          ? "arm"
          : null;
    const chainPenalties = chainType
      ? new Map(
          metrics.repBreakdown.map((r) => [
            r.repNumber,
            chainConsistencyPenalty(frames, r.startT, r.endT, chainType),
          ]),
        )
      : undefined;

    metrics.trustScores = computeRepTrustScores(
      metrics.repBreakdown.map((r) => ({ repNumber: r.repNumber, startT: r.startT, endT: r.endT })),
      trace.map((p) => ({ t: p.t, confidence: p.confidence ?? 0.6 })),
      rejectionEvents,
      patternMismatch,
      // A correct side view is not a framing fault -- see trustAlignmentReason, shared with the
      // web twin. The reason itself comes from the depthless reader (alignmentReasonWithoutDepth)
      // because this path has no z to give assessCameraAlignment.
      trustAlignmentReason(
        alignmentReasonWithoutDepth(subjectFacing ?? "unknown", expectedCameraView(exerciseName)),
        subjectFacing ?? "unknown",
        expectedCameraView(exerciseName),
      ),
      chainPenalties,
    );
    metrics.captureDeviceInfo = captureDeviceInfo;
    metrics.trackingDiagnostics = buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_bar", { coreMlClass: coreMlTrackingMode ?? null }),
      outcome: "tracked",
      rawFrames,
      trackingMode: coreMlTrackingMode,
      recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
      calibration: { scaleFactor, ...calibrationDiagnostics, ...calibrationFrames },
      trace: traceDiagnostics(metrics.repBreakdown.length, metrics),
      limbMeasurementsM,
          limbMeasurementSource,
          limbMeasurementLift: limbMeasurementsM ? exerciseName : null,
      // WHY EVERY FAULT RULE DECIDED WHAT IT DID, the ones that fired and the ones that were
      // held back. See FormFaultEvidence.
      faultEvidence,
      // WHICH REPS THE SET'S RANGE OF MOTION WAS COMPUTED FROM. A set statistic that silently
      // drops reps is one nobody can reproduce from the rep rows beside it.
      setRangeOfMotion: setRangeOfMotionProvenance(
        metrics.repBreakdown.map((r) => ({ repNumber: r.repNumber, romCm: r.romCm, windows: r.windows })),
      ),
      repConsistency: repConsistency(
        metrics.repBreakdown.map((r) => ({ repNumber: r.repNumber, romCm: r.romCm })),
      ),
      cameraView: cameraViewDiagnostics,
    });

    // readerStatus exists specifically to tell "the athlete's take was genuinely short" apart
    // from "the native reader gave up partway through a longer recording" (see
    // AvAnalysisResult's own comment) -- until now that distinction only ever reached the
    // buried diagnostics report, so a truncated read (numbers computed from whatever fraction
    // of the set the reader got through before failing) looked identical to a clean, complete
    // one everywhere the athlete/coach could actually see. Only warns on a real partial-
    // progress failure (frameCount > 0) -- a reader that failed before processing anything
    // already surfaces as the "couldn't get a clean read" empty path above. Deliberately not
    // comparing elapsedSeconds (analysis wall-clock time) against assetDurationSeconds (the
    // clip's own length) to judge how much got covered -- analysis is normally FASTER than the
    // clip's real-time length (frame striding, no real-time playback constraint), so that
    // comparison would false-positive on plenty of ordinary, complete reads.
    if ((recordingStats.readerStatus === "failed" || recordingStats.readerStatus === "stalled") && recordingStats.frameCount > 0) {
      toast.warning(t("Analysis was cut short partway through this set, numbers below may not cover every rep."));
    }

    // THE COUNT IS NOT A POPUP (Scott, 2026-11-24, "two weird popups/errors"). This was a toast,
    // "Tracked N reps on a set prescribed at M", after every take that miscounted. The count the
    // camera found is on
    // screen already, as the rep-by-rep chips under the set, and a toast that fires after every
    // take that miscounts is a plausibility finding raised at the athlete, which Rule #1 keeps in
    // the report. It is recorded there (repConsistency, trace.repsFound against loggedReps).

    if (!recordVideo) {
      // No video saved this set -- skeleton replay has nothing to overlay, so there's nothing
      // worth attaching here (skeletonFrames without a video is orphaned data).
      onCapture(metrics, undefined, forSetNumber, null);
      closeAfterTake();
      return;
    }

    // THE NUMBERS GO ON THE SET NOW, NOT AFTER THE UPLOAD (2026-11-16).
    //
    // This used to await the clip's upload -- ten to thirty seconds of a phone pushing a video --
    // before handing the measured take up at all, so for that whole window the set's numbers
    // existed only in this component's memory. Leave the app or have it killed in that window and
    // the take was gone, numbers and all, though the analysis had already finished. Scott: "we
    // should be saving regardless of phone status. If the athlete exits out ... if it crashes, it
    // should still be there." Handing them up here puts them through the workout screen's
    // immediate save (and its on-device queue) straight away; the clip follows when it lands,
    // as a second call with the SAME metrics object, which the screen attaches only while this
    // take is still the set's latest (a retake in between keeps the retake).
    onCapture(metrics, undefined, forSetNumber, skeletonFrames);
    closeAfterTake();

    // uploadPromise is always set here -- onBlobReady (stopTracking above) unconditionally
    // starts it whenever recordVideo is true, and the early return above already covers
    // !recordVideo. Falls back to a fresh upload rather than silently dropping the video if
    // that invariant is ever wrong.
    const inFlightUpload =
      uploadPromise ??
      uploadOrQueueVideo(
        blob,
        videoFilenameForBlob(blob, "form-check"),
        videoContext ?? { label: exerciseName },
        reportUploadProgress(forSetNumber),
      );
    try {
      const result = await inFlightUpload;
      if (result.status === "queued") {
        if (!hasWarnedAboutQueueing()) {
          markWarnedAboutQueueing();
          toast.info(
            t("No Wi-Fi, this video is saved on your device and will upload automatically once you're connected. You can also upload it manually anytime from the Video Bank, even over cellular."),
            { duration: 10000 },
          );
        }
      } else {
        onCapture(metrics, result.url, forSetNumber, skeletonFrames);
      }
    } catch (err) {
      // diagnostics-exempt: the take was already handed up above, before this upload was awaited,
      // so the numbers and the diagnostics are on the set whatever happens to the clip.
      toast.error(err instanceof ApiError ? err.message : t("Saved the set, but the clip failed to upload"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-transparent backdrop-blur-none"
        className="inset-0 top-0 left-0 h-screen w-screen max-w-none max-h-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 bg-transparent backdrop-blur-none p-0 overflow-hidden [&>button]:hidden"
      >
        <div className="relative h-full w-full">
          <div ref={containerRef} className="absolute inset-0" style={{ background: "transparent" }}>
            <AvCameraChrome containerRef={containerRef} active={open} />
            <button
              type="button"
              aria-label={t("Close")}
              onClick={() => {
                // Live incident, 2026-09-02: tapping this while `analyzing` was true left a
                // stuck overlay behind -- this button called onOpenChange(false) unconditionally
                // and nothing else, so the native analysis (and its recording/upload state) kept
                // running orphaned behind a dialog that was already gone, instead of actually
                // being torn down. Attempting the real cancel first (same interrupt path the
                // in-progress "Cancel" button already uses) at least gives the native side a
                // chance to unwind cleanly. onOpenChange(false) still always fires immediately
                // right after, not gated on that cancel completing -- this button's whole job is
                // being a guaranteed way out even if analysis/recording itself is hung, the same
                // problem that made waiting on it unacceptable in the first place.
                // 2026-12-11: closing the camera no longer cancels a take that is being read in
                // the background (the athlete opens the camera for the next take while the last
                // one is read, and closing it must not cost the last one its numbers). The set
                // card is where a read in progress shows.
                if (recording) void cancelRecording();
                onOpenChange(false);
              }}
              className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
            >
              <X className="h-5 w-5" />
            </button>

            {recording && (
              <div className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-sm font-bold text-white backdrop-blur-sm">
                <Circle className="h-2.5 w-2.5 animate-pulse fill-destructive text-destructive" />
                {t("Recording")}
              </div>
            )}

            {(analyzing || saving) && !recording && (
              <div className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex max-w-[80%] -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-xs text-white">
                <div className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
                {t("Your last take is still being read. You can film the next one now.")}
              </div>
            )}

            {!recording && !heightIn && (
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-md bg-amber-500/80 px-3 py-2 text-center text-sm font-semibold text-black">
                {t("Add your height in your profile to get calibrated numbers from this camera.")}
              </div>
            )}

            {error && (
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 flex items-center gap-2 rounded-md bg-destructive/90 px-3 py-2 text-sm text-white">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
            {supported === false && (
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 flex flex-col items-center gap-2 rounded-md bg-destructive/90 px-3 py-2 text-sm text-white">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {t("Camera tracking isn't supported on this device.")}
                </div>
                {supportError && (
                  <p className="select-text break-all text-center text-xs opacity-90">{supportError}</p>
                )}
              </div>
            )}
          </div>

          <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-center gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
            {!recording && (
              <Button
                size="lg"
                onClick={() => {
                  setError(null);
                  startRecording({
                    trackingMode: coreMlTrackingMode,
                    // The fourth camera system: a second of LiDAR on the floor before recording.
                    lidarFloorScan: true,
                    arbiterTunables,
                    unilateralLift: laterality === "unilateral",
                    ...BAR_SENSOR_STRIDES,
                  });
                }}
                disabled={!supported || !heightIn}
              >
                <Circle className="h-4 w-4 fill-current" />
                {t("Start Set")}
              </Button>
            )}
            {recording && (
              <Button size="lg" variant="secondary" onClick={stopTracking}>
                <Square className="h-4 w-4" />
                {t("Stop Set")}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
