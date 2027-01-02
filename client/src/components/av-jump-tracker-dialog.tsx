import { runMetricsStep, useCountedCapture } from "@/lib/metrics-step-salvage";
import { applyLearnedLidar, lidarLensOf, lidarReadAtOf } from "@shared/lidar-learning";
import { useEffect, useRef, useState } from "react";
import { readBodyModel, type StoredBodyModel, type AthleteBodyModel } from "@shared/athlete-body-model";
import { measureLimbSpansInUnits, measureLimbsInMetres } from "@/lib/measure-limbs";
import { declareObjectSystem } from "@shared/capture-object-system";
import { logDebug } from "@/lib/debug-console";
import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { overwatchForRecord, recordDiagnostics } from "@/lib/take-record";
import { ankleRiseFrom3D, ankle3DScaleErrorRatio } from "@/lib/ankle-3d-ruler";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/queryClient";
import {
  uploadOrQueueVideo,
  hasWarnedAboutQueueing,
  markWarnedAboutQueueing,
  type VideoRecordContext,
} from "@/lib/video-offline-store";
import { toast } from "sonner";
import { Circle, Square, X, XCircle, AlertTriangle } from "lucide-react";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import { visionJointsToWorldLandmarks, visionBoxTopToWorldY } from "@/lib/vision-body-landmarks";
import { bodyScaleFallbacks, lastResortScale } from "@/lib/body-scale-fallback";
import { lidarFloorScale, type LidarFloorScan } from "@/lib/lidar-floor-ruler";
import { lensRecord, lidarRecheckOf, sceneRecord } from "@/lib/lidar-floor-witness";
import { fovDegFromActiveFormat } from "@/lib/body-3d-ruler";
import {
  deriveJumpPoint, deriveHipPoint,
  detectFormFaults,
  computeLandingAsymmetry,
  calibrateFromFrames,
  impliedBodyLengthUnits,
  rejectImplausibleScales,
  reconcileScaleEstimates,
  calibrationMethodBreakdown,
  scaleWorldLandmarks,
  POSE_LANDMARKS,
  visible,
  type PoseFrame,
  type FormFaultThresholds,
} from "@/lib/pose-tracking";
import { summarizeJumpSet, type JumpSetMetrics, type JumpSegmentationEvent } from "@/lib/jump-tracking";
import type { CaptureDeviceInfo, PoseFrame as NativePoseFrame } from "@/lib/native-av-preview";
import { interpolateOcclusionGap, type TrackedPoint } from "@/lib/bar-tracking";
import { chooseJointPairTrack } from "@/lib/one-clear-side";
import { videoFilenameForBlob } from "@/lib/video-recording";
import { analysisFailedDiagnostics, buildTrackingDiagnostics } from "@/lib/tracking-diagnostics";

import { translate, useT } from "@/i18n";
/** AVFoundation + Vision jump tracking (vertical/broad/box) -- the second real tracker built
 * on the new pipeline, directly parallel to ar-jump-tracker-dialog.tsx (which stays completely
 * untouched as a fallback). Jump was next for the same reason it went first off MediaPipe
 * originally: no implement to follow, just body joints -- summarizeJumpSet and
 * deriveJumpPoint run completely unmodified here too, same as the ARKit version, now fed by
 * vision-body-landmarks.ts instead of ar-body-landmarks.ts.
 *
 * The one thing this mode can't inherit from Sprint's Phase 4 conversion: calibration isn't
 * optional here the way it effectively was for ARKit. ARKit/MediaPipe's worldLandmarks are
 * already an approximately-real-meters estimate even with zero correction applied (see
 * computeHeightScaleCorrection's own comment) -- height calibration there is a NUDGE. Vision's
 * worldLandmarks-slot values (see vision-body-landmarks.ts) are pixel-space, with no
 * real-world meaning at all until scaled -- see computePixelToMeterScale's own comment on why
 * that's a genuinely different calibration problem. Without a successful calibration this
 * mode reports no jump height at all (same "couldn't get a clean read" path ArJumpTrackerDialog
 * already has for its own different failure reason), rather than a number computed from
 * meaningless pixel units.
 *
 * Camera/recording/analysis plumbing comes from useAvBodyTracking (shared with every other AV
 * tracker dialog) -- what's left here is purely jump-specific: the calibration application,
 * summarizeJumpSet, and the save/upload flow. */

/** How far apart (as a fraction of the box's typed height) the two box-top reads may sit and
 *  still count as the same box. An admitted guess; both reads are in the diagnostics. */
const BOX_TOP_AGREEMENT_FRACTION = 0.25;

// THINNED, NEVER OFF (CLAUDE.md Rule #3). A jump reads no hand, so hand pose runs once every
// 24 raw frames; the 3D pose once a second, the same as the bar tracker, so its scale reading
// exists on every take.
const JUMP_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 24 } as const;

const EMPTY_JUMP_METRICS: JumpSetMetrics = {
  bestJumpHeightCm: 0,
  bestHorizontalDistanceCm: null,
  avgGroundContactSeconds: null,
  reactiveStrengthIndex: null,
  repBreakdown: [],
  pathTrace: [],
  formFaults: [],
  // A refused take measured nothing, so it has no gravity ruler to offer -- null, never 0,
  // which would read as "the scale is infinitely wrong" rather than "nothing was measured".
  gravityVerdict: null,
};

export function AvJumpTrackerDialog({
  open,
  onOpenChange,
  exerciseName,
  heightIn,
  boxHeightIn,
  movementType,
  equipment,
  usesBox,
  recordVideo,
  setNumber,
  onAnalysisStarted,
  onProcessingSettled,
  onUploadProgress,
  onAnalysisProgress,
  onCapture: onCaptureFromParent,
  videoContext,
  formFaultThresholds,
  jumpHeightOutlierPercent,
  bodyModel,
  targetReps,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** WHICH OF THE 54 FILMABLE LIFTS THIS IS, so the take can resolve its own numbers
   *  (shared/camera-tunables-by-lift.ts). Optional, and the fallback is honest rather than
   *  convenient: an unnamed take resolves the jump tracker's shared record, which is what this
   *  dialog read for its whole life before 2026-10-20, so a caller that forgets the prop loses
   *  the separation and nothing else. */
  exerciseName?: string | null;
  /** The athlete's remembered bones (users.bodyModel). Read back on every take and taught when
   *  the take's rulers agree -- the jump tracker never did either before 2026-11-23, so a jump
   *  could not learn a single limb. */
  bodyModel?: AthleteBodyModel | null;
  /** The jumps prescribed for this set, so overwatch can read the set from the ankle it saw
   *  clearly when the two-ankle read is uneven (chooseJointPairTrack). Optional: without it the
   *  per-ankle choice is recorded only. */
  targetReps?: number;
  heightIn?: number | null;
  movementType?: string | null;
  equipment?: string | null;
  // Drives the box-top object-detection pass (see stopTracking below and
  // AvBodyTrackingPlugin.swift's detectBoxTopCandidate) -- every other jump exercise
  // (vertical, broad, bound) has no physical object to detect, and skips this Vision work
  // entirely rather than pay its cost for nothing. Comes from workout.tsx's
  // item.materials.usesBox, the same flag that already drives the peakHeightCm substitution
  // (see that file's own comment) -- a box jump is identified by its equipment, not a
  // dedicated movementType string.
  usesBox?: boolean;
  // The box's real height in inches, as the athlete entered it. A jump take has no plate and no
  // bar; the box is the one object of known size in frame, and it is the only thing that can
  // contradict a body-derived scale that has gone wrong.
  boxHeightIn?: number | null;
  recordVideo?: boolean;
  // Same "closes before analysis finishes" redesign as AvBarTrackerDialog -- see that
  // component's own comments on setNumber/onAnalysisStarted/onProcessingSettled/
  // onUploadProgress for the full reasoning; identical contract here.
  setNumber: number;
  onAnalysisStarted: (setNumber: number) => void;
  onProcessingSettled: (setNumber: number) => void;
  onUploadProgress?: (setNumber: number, percent: number) => void;
  // THE OTHER HALF OF THE WAIT, REPORTED SEPARATELY. onUploadProgress is the save; this is the
  // analysis, which is the slower of the two and until now showed no number at all. Two
  // callbacks rather than one shared percentage, because the athlete is asking which half they
  // are waiting on, and one bar cannot answer that.
  onAnalysisProgress?: (setNumber: number, percent: number) => void;
  onCapture: (metrics: JumpSetMetrics, videoUrl?: string, setNumber?: number, skeletonFrames?: PoseFrame[] | null) => void;
  videoContext?: VideoRecordContext;
  formFaultThresholds?: Partial<Record<keyof FormFaultThresholds, number | null>> | null;
  jumpHeightOutlierPercent?: number | null;
}) {
  // A crash in the numbers step still saves the set -- see metrics-step-salvage.ts.
  const { onCapture, handedUpFor } = useCountedCapture(onCaptureFromParent, 2);
  const t = useT();
  // OVERWATCH'S SETTINGS FOR THIS EXERCISE (2026-12-11): the newest learned version for its exact
  // name when one exists, its own record's values otherwise. Sent to the phone at Record and at
  // Stop, as the bar tracker has always done. The values equal the phone's defaults today.
  const { arbiterTunables } = overwatchForRecord(
    cameraTunablesFor(exerciseName, null, TRACKER_FOR_TRACKING_LEVEL.jump ?? "jump"),
  );
  const [saving, setSaving] = useState(false);

  // A TAKE THAT FINISHES LATE NEVER CLOSES THE NEXT TAKE'S CAMERA (2026-12-18) -- see
  // AvBarTrackerDialog's closeAfterTake. Every close after Stop closes only when the camera has
  // not been opened again since the last Stop.
  const cameraOpenedCountRef = useRef(0);
  const cameraOpenedAtLastStopRef = useRef(0);
  useEffect(() => {
    if (open) cameraOpenedCountRef.current += 1;
  }, [open]);
  function closeAfterTake() {
    if (cameraOpenedCountRef.current !== cameraOpenedAtLastStopRef.current) return;
    onOpenChange(false);
  }
  const [uploadProgress, setUploadProgress] = useState(0);

  // See AvBarTrackerDialog's own identical helper for why this wraps setUploadProgress
  // rather than replacing it -- this dialog's own uploadProgress state becomes invisible to
  // the athlete once it closes early, so the parent needs its own copy of every tick.
  function reportUploadProgress(forSetNumber: number) {
    return (fraction: number) => {
      // See AvBarTrackerDialog's own identical helper for why this converts fraction->percent
      // only for the onUploadProgress callback, not for setUploadProgress -- this dialog's own
      // render already does that conversion itself for the local uploadProgress state.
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
    stopRecordingAndAnalyze,
    lastAnalysisFailure,
    cancelAnalysis,
  } = useAvBodyTracking(open);

  useEffect(() => {
    if (!open) return;
    setSaving(false);
    setUploadProgress(0);
  }, [open]);

  async function stopTracking() {
    cameraOpenedAtLastStopRef.current = cameraOpenedCountRef.current;
    // Captured once, up front -- see AvBarTrackerDialog's own identical comment on why every
    // callback below uses this value for the whole lifetime of this one Stop, never the
    // `setNumber` prop's possibly-since-changed live value.
    const forSetNumber = setNumber;
    try {
      // Starts the upload the instant the recording exists -- not after analysis (kalmanSmooth,
      // form faults, etc.) also finishes -- so the two run concurrently instead of stacked in
      // series. The upload never depends on anything analysis produces (metrics get attached to
      // the set separately, after the video's own URL comes back), so there's nothing to lose by
      // starting it this early. See finishWithRecording's own use of this promise below for why
      // every path (success, calibration-failed, no-clean-read) still just awaits the SAME
      // in-flight upload rather than starting a fresh one.
      let uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null = null;
      const result = await stopRecordingAndAnalyze({
        // The lift's learned way of reading MediaPipe beside Apple's skeleton (second-skeleton-learning.ts).
        liftName: exerciseName ?? undefined,
        bodyModel: (bodyModel ?? null) as StoredBodyModel | null,
      arbiterTunables,
        onAnalysisProgress: (percent) => onAnalysisProgress?.(forSetNumber, percent),
        detectBox: usesBox === true,
        ...JUMP_SENSOR_STRIDES,
        // Always provided now (not just when recordVideo) -- see AvBarTrackerDialog's own
        // identical comment: recording has stopped and analysis is about to start regardless
        // of whether a video gets uploaded, and closing the dialog here (instead of leaving
        // the athlete staring at "Analyzing recording...") is the whole point of this redesign.
        // The camera closes the instant the recorder stops, not when the re-encoded blob is
        // ready -- see the bar dialog's own note. The set card carries the progress from here.
        onRecordingStopped: () => {
          onAnalysisStarted(forSetNumber);
          onOpenChange(false);
        },
        onBlobReady: (blob) => {
          if (recordVideo) {
            setSaving(true);
            setUploadProgress(0);
            const filename = videoFilenameForBlob(blob, "form-check");
            uploadPromise = uploadOrQueueVideo(
              blob,
              filename,
              videoContext ?? { label: "Jump" },
              reportUploadProgress(forSetNumber),
            );
          }
        },
      });
      if (!result) {
        // Analysis failed or was cancelled (the hook's own error state, or nothing, already
        // reported it) -- but the upload above doesn't know or care about that, since it never
        // depended on analysis succeeding. Left alone, it would still finish uploading in the
        // background with no set to attach it to: a real video on disk, orphaned. Wait for it and
        // hand it to the athlete's set anyway (with no computed metrics -- there aren't any),
        // same "the clip is worth keeping even without numbers" reasoning as the
        // calibration-failed/no-clean-read paths below, just for a third way this can happen.
        // Cast (not just copied to a fresh const) before narrowing -- uploadPromise is a `let`
        // reassigned only inside the onBlobReady closure above, and TypeScript's control-flow
        // analysis doesn't trace into closures: outside one, it treats a closure-only-assigned
        // `let` as having stayed at its initializer (null) forever, no matter the declared type,
        // which narrows the truthy branch below to `never` without this cast overriding it.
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
              { ...EMPTY_JUMP_METRICS, trackingDiagnostics: analysisFailedDiagnostics(lastAnalysisFailure(), declareObjectSystem("av_jump", { boxDetector: usesBox === true })) },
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
            result.blob,
            result.rawFrames.map((f) => ({ t: f.timestamp * 1000, worldLandmarks: visionJointsToWorldLandmarks(f) })),
            result.skeletonFrames,
            result.captureDeviceInfo,
            result.rawFrames,
            result.recordingStats,
            uploadPromise,
            forSetNumber,
          ),
        handedUp: () => handedUpFor(forSetNumber),
        framesRead: result.rawFrames.length,
        uploadPromise,
        log: (line) => logDebug("CAM", line),
        salvage: (failure, videoUrl) => {
          toast.error(t("Couldn't finish analyzing this take. The set was saved without numbers."));
          onCapture({ ...EMPTY_JUMP_METRICS, trackingDiagnostics: analysisFailedDiagnostics(failure, declareObjectSystem("av_jump", { boxDetector: usesBox === true })) }, videoUrl, forSetNumber, result.skeletonFrames);
          setSaving(false);
        },
      });
    } finally {
      // Fires no matter which of the paths above was taken -- see AvBarTrackerDialog's own
      // identical comment on why this is deliberately separate from onCapture.
      onProcessingSettled(forSetNumber);
    }
  }

  async function finishWithRecording(
    blob: Blob,
    rawFrames: { t: number; worldLandmarks: PoseFrame["worldLandmarks"] }[],
    skeletonFrames: PoseFrame[],
    captureDeviceInfo: CaptureDeviceInfo,
    nativeRawFrames: NativePoseFrame[],
    recordingStats: {
      frameCount: number;
      trackedFrameCount: number;
      elapsedSeconds: number;
      boxTopNormalizedY?: number;
      readerStatus?: string;
      // The fourth camera system's floor reading and the phone's tilt (2026-11-25).
      cameraPitchDeg?: number;
      cameraRollDeg?: number;
      lidarFloor?: LidarFloorScan;
      lidarFloorUnavailableBecause?: string;
      lidarScene?: import("@/lib/native-av-preview").AvLidarScene;
      lidarRecheck?: import("@/lib/lidar-floor-ruler").LidarFloorScan;
      lidarRecheckUnavailableBecause?: string;
      lidarRecheckScene?: import("@/lib/native-av-preview").AvLidarScene;
    },
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
    forSetNumber: number,
  ) {
    const bodyScale = calibrateFromFrames(rawFrames, heightIn);
    // THE RULERS THAT DO NOT NEED THE WHOLE BODY IN FRAME -- see body-scale-fallback.ts. A jump
    // used to have one ruler (height) and refused the take when it failed (Rule #1).
    // THIS JUMP'S OWN NUMBERS. Wired 2026-10-20; before that this dialog read every ruler
    // uncertainty and every frame gate straight off the shared module constants, so the Box Jump
    // under test was scaled by numbers fitted on a BENCH PRESS and nothing in the export said so.
    // Scott, 2026-10-20: "I want everything separate, everything needs its own place."
    //
    // The tracking level is "jump" here by construction -- workout.tsx only renders this dialog
    // on it -- but it goes through TRACKER_FOR_TRACKING_LEVEL rather than a literal, because
    // `cameraTunablesFor`'s tracker parameter DEFAULTS to "bar" and a literal is one rename away
    // from silently handing a jump the bar's gates.
    //
    // IT MOVES NO NUMBER TODAY: FITTED_OVERRIDES is empty and the jump tracker overrides no gate,
    // so every field resolves to exactly the constant this file read before
    // (`camera-tunables-are-a-copy.test.ts` asserts each against its source). What changes is
    // that a number fitted on a jump now has somewhere to go that cannot reach the bench.
    const jumpTunables = cameraTunablesFor(
      exerciseName,
      null,
      TRACKER_FOR_TRACKING_LEVEL.jump ?? "jump",
    );
    const t = jumpTunables.values;
    const bodyFallbacks = bodyScaleFallbacks(nativeRawFrames, rawFrames, heightIn, undefined, {
      maxShoulderSpanSpread: t.maxShoulderSpanSpread,
      biacromialToleranceFraction: t.biacromialToleranceFraction,
      body3DCorrectedUncertainty: t.body3DCorrectedUncertainty,
    });
    const calibrationFrames = calibrationMethodBreakdown(rawFrames);

    // THE BOX IS THE ONE THING IN A JUMP TAKE WHOSE SIZE WE ACTUALLY KNOW.
    //
    // Scott typed 24 inches into the set. Vision found the box's top surface. Between those two
    // there is a real length in the frame, measured against the floor the athlete is standing
    // on -- which is exactly the kind of reference a barbell take gets from a plate and a jump
    // take has never had. Every number on a jump has come from the athlete's own body, so when
    // the body read goes wrong there has been nothing to say so, and a take came back reporting
    // a 338cm jump onto a two-foot box.
    //
    // Floor is the athlete's own ankle at its lowest tracked position: they are standing on it
    // for most of a box-jump set, and it is measured in the same space as the box top, so the
    // two subtract cleanly.
    //
    // Absolute difference on purpose. Whether the detector's normalized Y counts up from the
    // bottom of the frame or down from the top decides the SIGN of that gap and not its size,
    // and a scale only needs the size. Getting the sign wrong here would silently invert a
    // calibration; taking the magnitude cannot.
    const boxScale = ((): number | null => {
      if (!boxHeightIn || boxHeightIn <= 0) return null;
      const frameHeight = nativeRawFrames[0]?.frameHeight;
      if (!frameHeight || recordingStats.boxTopNormalizedY == null) return null;
      const boxTopPx = visionBoxTopToWorldY(recordingStats.boxTopNormalizedY, frameHeight);
      const ankleYs: number[] = [];
      for (const f of rawFrames) {
        const l = f.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
        const r = f.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
        if (visible(l) && visible(r)) ankleYs.push((l.y + r.y) / 2);
      }
      if (ankleYs.length < 10) return null;
      ankleYs.sort((a, b) => a - b);
      // The lowest the ankles ever were, taken off the tenth percentile rather than the extreme
      // so one stray landmark on the floor cannot become the floor.
      const floorPx = ankleYs[Math.min(ankleYs.length - 1, Math.floor(ankleYs.length * 0.9))];
      const gapPx = Math.abs(floorPx - boxTopPx);
      if (!(gapPx > 1)) return null;
      return (boxHeightIn * 0.0254) / gapPx;
    })();

    // The body span the pose measured, used to throw out any scale that implies an impossible
    // athlete before either is trusted -- the same check the barbell tracker now applies, and
    // for the same reason: a source is right or wrong because of what it measured, not because
    // of which source it is.
    const jumpBodySpan = impliedBodyLengthUnits(rawFrames);
    // THE FOURTH CAMERA SYSTEM ON A JUMP (2026-11-25): the LiDAR floor ruler, read only from frames
    // whose feet are on the floor (lidar-floor-ruler.ts), so a long stand on the box does not move it.
    // Since 2026-11-30 LiDAR is the main ruler when it has a reading (reconcileScaleEstimates).
    // The box detector reads the box top badly from behind, which a measured floor distance can check.
    const lidarFovDeg = fovDegFromActiveFormat(captureDeviceInfo.activeFormat);
    const lidarRuler = lidarFloorScale({
      scan: recordingStats.lidarFloor ?? null,
      scene: recordingStats.lidarScene ?? null,
      recheck: lidarRecheckOf(recordingStats),
      pitchDeg: recordingStats.cameraPitchDeg ?? null,
      rollDeg: recordingStats.cameraRollDeg ?? null,
      fovDeg: lidarFovDeg,
      frames: nativeRawFrames,
      heightIn,
      // A jump stands upright before it starts: the head gives the distance when no feet are seen.
      standsUpright: true,
      // And stands tall on the floor before it: a thin floor scan is checked against that.
      standsTall: true,
    });
    // LIDAR'S LEARNED READING FOR THIS LIFT (shared/lidar-learning.ts): its habitual error against
    // the OVR taken out, adopted only once it brought this lift's earlier takes closer. No version
    // on record: the reading exactly as measured.
    const lidarLearned = lidarRuler.reading ? applyLearnedLidar(lidarRuler.reading, exerciseName, undefined, lidarReadAtOf(lidarRuler.reading), lidarLensOf(lidarFovDeg)) : null;
    const lidarEstimate = lidarLearned
      ? { source: "lidar" as const, scale: lidarLearned.scale, uncertaintyFraction: lidarLearned.uncertaintyFraction }
      : null;
    const jumpScaleCandidates = [
      ...(boxScale != null
        // The 0.05 was a bare literal here until 2026-10-20 -- no name, no comment, and the
        // tightest uncertainty any ruler in this pipeline states, so it decides a box jump's
        // scale almost by itself. It is `boxRulerUncertainty` in this jump's own record now; see
        // that field's comment for what is and is not known about where 0.05 came from.
        // "box", not "plate" (2026-11-23): it was handed in as a plate, so every export named a
        // plate on a box jump and the replay priced it at the detector's uncertainty.
        ? [{ source: "box" as const, scale: boxScale, uncertaintyFraction: t.boxRulerUncertainty }]
        : []),
      ...(bodyScale != null
        ? [{ source: "height" as const, scale: bodyScale, uncertaintyFraction: t.heightRulerUncertainty }]
        : []),
      ...bodyFallbacks.candidates,
      ...(lidarEstimate ? [lidarEstimate] : []),
    ];
    const { kept: jumpScalesKept, rejected: jumpScalesRejected } = rejectImplausibleScales(
      jumpScaleCandidates,
      jumpBodySpan,
      heightIn,
    );
    const jumpVerdict = reconcileScaleEstimates(jumpScalesKept, t.maxScaleAgreementTolerance);
    // No ruler at all still gets a number: see lastResortScale (Rule #1).
    const lastResort = lastResortScale(jumpVerdict.scale ?? bodyScale ?? bodyFallbacks.candidates[0]?.scale ?? null, rawFrames);
    const scaleFactor = lastResort.scale;

    // THE ATHLETE'S REMEMBERED BONES ON A JUMP (2026-11-23). Scott: the body camera "should be
    // learning limb length". The bar tracker has read and taught the per-lift bones since
    // 2026-11-16; the jump tracker did neither, so every jump worked its scale out cold and taught
    // nothing. Same rules as the bar tracker (shared/athlete-body-model.ts): read on every take
    // and written into the diagnostics, voting only on a lift in LIFTS_WHERE_THE_BODY_MODEL_VOTES
    // (none yet), and taught only when the take's other rulers agreed ("consensus"), from the
    // same raw-unit landmarks the reading uses.
    const limbSpansUnits = measureLimbSpansInUnits(rawFrames);
    const bodyModelReading = exerciseName
      ? readBodyModel((bodyModel as StoredBodyModel | null | undefined)?.byLift?.[exerciseName] ?? null, limbSpansUnits)
      : null;
    const bodyModelDiagnostics = bodyModelReading
      ? {
          scale: bodyModelReading.scale,
          uncertaintyFraction: bodyModelReading.uncertaintyFraction,
          limbsVoting: bodyModelReading.limbsVoting,
          limbs: bodyModelReading.limbs as Record<string, number>,
          voted: false,
        }
      : null;
    // A take LiDAR led teaches too (2026-11-30): it is the main ruler and a measured distance.
    const teachesLimbs =
      exerciseName != null && jumpVerdict.scale != null && (jumpVerdict.corroborated || jumpVerdict.agreedSources.includes("lidar"));
    // A corroborated LiDAR read teaches from its own scale, as on the bar (athlete-body-model.ts).
    const lidarTeaches = teachesLimbs && lidarEstimate != null && jumpVerdict.agreedSources.includes("lidar");
    const limbTeaching = teachesLimbs
      ? {
          limbMeasurementsM: measureLimbsInMetres(rawFrames, lidarTeaches ? lidarEstimate!.scale : jumpVerdict.scale),
          limbMeasurementSource: lidarTeaches ? "lidar" : "consensus",
          limbMeasurementLift: exerciseName,
        }
      : {};

    // What each source said, and what was thrown out. Same two lines the barbell report carries,
    // for the same reason: a jump that comes back wrong should say which half was wrong instead
    // of leaving it to be reconstructed from the one number on the card.
    const jumpCalibrationDiagnostics = {
      assumedStatureIn: lastResort.assumedStatureIn,
      // The box ruler has carried its own name since 2026-11-23. Before that it was handed in as
      // "plate" and renamed here, field by field, for the reader -- which missed scaleBlend, so
      // the export named a plate on every box jump.
      scaleSource: (jumpVerdict.agreedSources.length > 1 ? "both" : (jumpVerdict.agreedSources[0] ?? null)) as
        | "height"
        | "plate"
        | "box"
        | "lidar"
        | "both"
        | "shoulder_width"
        | "body_3d"
        | null,
      scaleCandidates: jumpScaleCandidates.map((c) => ({
        source: c.source,
        scale: c.scale,
        measured: null,
        samples: null,
      })),
      scaleOutliers: jumpVerdict.outliers.map((o) => ({
        source: o.source,
        ratioToChosen: o.ratioToChosen,
      })),
      scaleCorroborated: jumpVerdict.corroborated,
      lidarFloor: {
        scan: recordingStats.lidarFloor ?? null,
        unavailableBecause: recordingStats.lidarFloorUnavailableBecause ?? null,
        scale: lidarRuler.reading?.scale ?? null,
        distanceM: lidarRuler.reading ? Math.round(lidarRuler.reading.distanceM * 1000) / 1000 : null,
        framesUsed: lidarRuler.reading?.framesUsed ?? null,
        ankleHeightM: lidarRuler.reading ? Math.round(lidarRuler.reading.ankleHeightM * 1000) / 1000 : null,
        rayDownwardComponent: lidarRuler.reading ? Math.round(lidarRuler.reading.rayDownwardComponent * 1000) / 1000 : null,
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
              jumpScaleCandidates
                .filter((c) => c.source !== "lidar")
                .map((c) => [c.source, Math.round((c.scale / lidarRuler.reading!.scale) * 1000) / 1000]),
            )
          : {},
      },
      body3DRuler: bodyFallbacks.body3DRuler,
      scalesRejectedAsImplausible: jumpScalesRejected.map((r) => ({
        source: r.source,
        impliedHeightIn: r.impliedHeightIn,
      })),
      // EVERY STEP THIS JUMP'S SCALE BLEND TOOK, AND WHOSE NUMBERS IT WAS HANDED. The bar tracker
      // has carried this since build 635 and the jump never has, which is why the 2026-10-19 Box
      // Jump could not be attributed: every field in that export was consistent with the box
      // jump's own record and equally consistent with the shared constants it was actually
      // reading, because nothing wrote the identity down. Scott, 2026-10-07: "if you can't see,
      // and can't guess, then put it in the export file I download."
      //
      // `boxRuler` is in here and not on the bar's row because the box is the jump's only object
      // of known size -- it is the field to read first on a box jump whose scale is wrong, and
      // `rulerUncertainties` is a free-form record on both sides of the wire (z.record), so a
      // ruler that only one tracker has needs no schema change to be reported.
      //
      // A RECORDING. It gates nothing and withholds nothing (Rule #1): the scale returned is
      // identical with this block deleted.
      ...(jumpVerdict.blendTrace
        ? {
            scaleBlend: {
              ...jumpVerdict.blendTrace,
              identity: exerciseName ?? "(unnamed)",
              romBucket: null,
              rulerUncertainties: {
                height: t.heightRulerUncertainty,
                depth: t.depthRulerUncertainty,
                depthBias: t.depthRulerBias,
                ankle3d: t.ankle3DRulerUncertainty,
                boxRuler: t.boxRulerUncertainty,
                shoulderFloor: t.biacromialToleranceFraction,
                body3dCorrected: t.body3DCorrectedUncertainty,
              },
            },
          }
        : {}),
      // The whole record this jump ran on, with each number's source -- see the bar dialog's
      // liftRecord. Values only.
      // Which overwatch settings the phone was handed for this jump.
      overwatch: recordDiagnostics(jumpTunables).overwatch,
      liftRecord: {
        identity: jumpTunables.identity,
        tracker: jumpTunables.tracker,
        romBucket: null,
        values: { ...jumpTunables.values },
        sources: { ...jumpTunables.sources },
      },
    };

    if (scaleFactor == null) {
      const diagnostics = buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_jump", { boxDetector: usesBox === true }),
        outcome: "empty_calibration_failed",
        message:
          "Couldn't set real-world scale on this take, so distances aren't shown. The clip and everything measured are saved.",
        rawFrames: nativeRawFrames,
        recording: recordingStats,
        calibration: { scaleFactor: null, ...calibrationFrames },
      });
      const emptyMetrics: JumpSetMetrics = { ...EMPTY_JUMP_METRICS, captureDeviceInfo, trackingDiagnostics: diagnostics };
      // Reached only when no body was seen at all: with a body in frame and no ruler, the
      // last-resort scale above has already given the take its numbers (Rule #1).
      if (recordVideo && uploadPromise) {
        try {
          const result = await uploadPromise;
          toast.error(
            result.status === "queued"
              ? translate("Couldn't set real-world scale on this take, so distances aren't shown. The clip and everything measured are saved. (No Wi-Fi, video saved on your device, will upload for your coach once connected.)")
              : translate("Couldn't set real-world scale on this take, so distances aren't shown. The clip and everything measured are saved. (Video saved for your coach.)"),
          );
          if (result.status === "queued") {
            if (!hasWarnedAboutQueueing()) {
              markWarnedAboutQueueing();
              toast.info(
                translate("You can also upload a queued video manually anytime, even over cellular, from the Video Bank."),
                { duration: 10000 },
              );
            }
            onCapture(emptyMetrics, undefined, forSetNumber);
          } else {
            onCapture(emptyMetrics, result.url, forSetNumber);
          }
          closeAfterTake();
        } catch (err) {
          const detail = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
          toast.error(translate("Couldn't calibrate, and the video didn't save either: {detail}", { detail }));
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
        /* AND THE SAME LOSS SAT SIX LINES BELOW THE FIX FOR IT.
         *
         * The comment above describes this exact bug being fixed -- a refused take's
         * trackingDiagnostics blob, the only record of WHY it was refused, dropped on the floor
         * -- and the fix was applied to the `catch` while this `else`, the branch taken whenever
         * there is no upload in flight at all, kept a bare toast. So a refused take with the
         * form-check switch OFF produced no row, no number and no diagnostics: the take is
         * simply gone, which is the one thing Rule #1 forbids outright.
         *
         * It was also stuck and it was lying. No onOpenChange left the dialog open; no
         * setSaving(false) left it spinning; and the message asserted "The clip is saved" when
         * the condition for reaching this branch is that nothing was ever uploaded.
         *
         * refused-capture-survives.test.ts pairs a `try` with its `catch` and so was green on
         * every one of these -- none of them is in a catch.
         */
        toast.error(
          translate("Couldn't set real-world scale on this take, so distances aren't shown. Everything the camera did measure is saved."),
        );
        onCapture(emptyMetrics, undefined, forSetNumber);
        closeAfterTake();
        setSaving(false);
      }
      return;
    }

    // Phase B: real depth when a frame has it -- see av-bar-tracker-dialog.tsx's own identical
    // comment for the full reasoning. rawFrames/nativeRawFrames are positionally aligned (both
    // derived from the same result.rawFrames via a plain, non-filtering .map()), so index i
    // always names the same underlying frame in both arrays.
    const frames: PoseFrame[] = rawFrames.map((f, i) => {
      return {
        t: f.t,
        landmarks: [],
      // Deliberately NOT `body3DLm ?? ...` any more. The 3D bridge returns metres relative to the
      // hip, the 2D one returns absolute image space, and the native plugin only produces 3D on
      // every third frame -- so mixing them per frame put a sawtooth into the trace at a third of
      // the frame rate. See visionBody3DToWorldLandmarks' own comment for the full reasoning and
      // for what recovering the depth properly would take.
        worldLandmarks: scaleWorldLandmarks(f.worldLandmarks, scaleFactor),
      };
    });
    // Same occlusion-gap bridging av-bar-tracker-dialog.tsx's own trace-building loop already
    // does. A jump's fastest, most blurred instant is exactly its mid-air phase -- a brief
    // ankle dropout there is common, and previously just silently dropped that frame from the
    // trace entirely rather than bridging it. On a set with a lot of scattered dropouts, that
    // can leave summarizeJumpSet's takeoff/landing state machine too few real samples to ever
    // register a genuine excursion as a jump at all -- exactly the "feet never left the ground"
    // false negative on a real, completed jump.
    //
    // Real box-jump footage (AR Diagnosis on a failed set) showed the default 200ms cap
    // (bar_path's own tuning -- see interpolateOcclusionGap's default) wasn't nearly enough:
    // only 106/221 frames had a body at all, and the misses run in long stretches through the
    // whole airborne phase, not scattered singles. A box jump's actual flight time is commonly
    // 300-600ms, so this widens the cap to 600ms -- enough to bridge most real flight phases
    // even when Vision loses the athlete for almost all of it. The tradeoff: a rep bridged this
    // way is a straight-line guess between the last grounded point and the first landed one, so
    // its reported jumpHeightCm/peakHeightCm reads as a rough floor on a heavily-occluded rep
    // (a true parabolic arc rises well above the straight-line midpoint), not a precise number
    // -- registering the jump at all beats reporting none, but this isn't a substitute for
    // actually improving detection through the jump itself.
    const JUMP_OCCLUSION_MAX_GAP_MS = 600;
    const trace: TrackedPoint[] = [];
    // The hip beside the ankle, for the countermovement (measureCountermovement). Same frames,
    // same scale, same clock; not bridged across gaps because nothing is segmented on it.
    const hipTrace: TrackedPoint[] = [];
    for (const f of frames) {
      const hip = deriveHipPoint(f.worldLandmarks);
      if (hip) {
        const lHip = f.worldLandmarks[POSE_LANDMARKS.LEFT_HIP];
        const rHip = f.worldLandmarks[POSE_LANDMARKS.RIGHT_HIP];
        const hipConfidence = Math.max(visible(lHip) ? lHip.visibility : 0, visible(rHip) ? rHip.visibility : 0);
        hipTrace.push({ t: f.t, x: hip.x, y: hip.y, z: hip.z, confidence: hipConfidence });
      }
      const point = deriveJumpPoint(f.worldLandmarks);
      if (!point) continue;
      const lAnkle = f.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
      const rAnkle = f.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
      const lOk = visible(lAnkle);
      const rOk = visible(rAnkle);
      const confidence = lOk && rOk ? Math.min(lAnkle.visibility, rAnkle.visibility) : lOk ? lAnkle.visibility : rOk ? rAnkle.visibility : 0;
      // Each ankle on its own, so overwatch can read the set from the ankle it saw clearly when
      // the other was hidden or misread (chooseJointPairTrack, 2026-12-18). Recorded in the
      // pathTrace as ly/ry by buildPathTrace.
      const trackedPoint: TrackedPoint = {
        t: f.t, x: point.x, y: point.y, z: point.z, confidence,
        ...(lOk ? { leftY: lAnkle.y } : {}),
        ...(rOk ? { rightY: rAnkle.y } : {}),
      };
      const prevPoint = trace[trace.length - 1];
      if (prevPoint) {
        for (const gapPoint of interpolateOcclusionGap(prevPoint, trackedPoint, JUMP_OCCLUSION_MAX_GAP_MS))
          trace.push(gapPoint);
      }
      trace.push(trackedPoint);
    }

    // Same pixel-scale multiply scaleWorldLandmarks already applied to every joint above --
    // see vision-body-landmarks.ts's visionBoxTopToWorldY and summarizeJumpSet's own
    // boxTopWorldY parameter comment for why this needs the identical transform to be
    // comparable against the ankle trace. frameWidth/frameHeight are constant for one
    // recording (see native-av-preview.ts's PoseFrame comment), so any tracked frame's own
    // frameHeight is as good as any other's.
    // THE HEIGHT THE ATHLETE TYPED BEATS THE RECTANGLE THE DETECTOR FOUND.
    //
    // "Came up 108cm short of the box" on a set of clean jumps onto a two-foot box, and the
    // diagnostics say why: the detected top surface sat 455px above the floor, which at the
    // body's own scale is 1.67 metres. Whatever passed the aspect-ratio filter, it was not a
    // 24-inch box, and every clearance measured against it was measured against furniture.
    //
    // The athlete typed 24 into the set. That number is not an estimate and does not depend on a
    // detector, so clearance is measured from the floor plus that height whenever it is
    // available. The detected surface stays as the fallback for a box jump logged without one.
    const floorWorldY = ((): number | null => {
      const ys: number[] = [];
      for (const f of frames) {
        const l = f.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
        const r = f.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
        if (visible(l) && visible(r)) ys.push((l.y + r.y) / 2);
      }
      if (ys.length < 10) return null;
      ys.sort((a, b) => a - b);
      return ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.9))];
    })();
    // TWO BOX TOPS, AND THE GATE ONLY RUNS WHEN THEY AGREE. Scott's 2026-09-28 box jump (set
    // 2, build 554): the box the detector found implied a 23-inch athlete, the typed height
    // put the box top 187 pixels above the floor, and every landing settled well above THAT
    // line -- so every landing was refused as "floating above the box" and the set came back
    // as a 3.5cm best-effort read. A gate built on a box top nobody corroborated declines
    // real reps; a frame overwatch cannot judge PASSES (CLAUDE.md). Both candidates are
    // recorded; the gate and the clearance get a box top only when the typed height and the
    // detector agree on where it is.
    // Up is the negative direction in this trace, so a surface above the floor is the floor's
    // y MINUS the box's height.
    const boxTopFromHeight =
      boxHeightIn && boxHeightIn > 0 && floorWorldY != null ? floorWorldY - boxHeightIn * 0.0254 : null;
    const boxTopFromDetector =
      recordingStats.boxTopNormalizedY != null && nativeRawFrames[0]
        ? visionBoxTopToWorldY(recordingStats.boxTopNormalizedY, nativeRawFrames[0].frameHeight) * scaleFactor
        : null;
    const boxTopCorroborated =
      boxTopFromHeight != null && boxTopFromDetector != null && floorWorldY != null
        ? Math.abs(boxTopFromDetector - boxTopFromHeight) <= BOX_TOP_AGREEMENT_FRACTION * Math.abs(floorWorldY - boxTopFromHeight)
        : null;
    const boxTopWorldY = boxTopCorroborated ? boxTopFromHeight : null;
    const boxTopDiagnostics = {
      boxTopFromHeightM: boxTopFromHeight == null || floorWorldY == null ? null : Math.round((floorWorldY - boxTopFromHeight) * 1000) / 1000,
      boxTopFromDetectorM: boxTopFromDetector == null || floorWorldY == null ? null : Math.round((floorWorldY - boxTopFromDetector) * 1000) / 1000,
      boxTopCorroborated,
    };
    // The interval the trace was ACTUALLY sampled at, measured from its own timestamps rather
    // than taken from the negotiated frame rate. Those differ whenever a stride is applied or
    // frames are dropped, and the gravity ruler's uncertainty goes with the SQUARE of flight
    // time -- so an optimistic interval would understate the error on exactly the takes where
    // it matters most. See gravity-ruler.ts.
    const frameIntervalSeconds = (() => {
      const gaps: number[] = [];
      for (let i = 1; i < trace.length; i++) {
        const gap = (trace[i].t - trace[i - 1].t) / 1000;
        if (gap > 0) gaps.push(gap);
      }
      if (gaps.length === 0) return null;
      gaps.sort((a, b) => a - b);
      return gaps[Math.floor(gaps.length / 2)];
    })();
    const jumpEvents: JumpSegmentationEvent[] = [];
    const jumpOptions = { usesBox: usesBox === true, boxHeightCm: boxHeightIn && boxHeightIn > 0 ? boxHeightIn * 2.54 : null, hipTrace };
    const summarizeJumpTrace = (points: TrackedPoint[], events?: JumpSegmentationEvent[]) =>
      summarizeJumpSet(points, heightIn, jumpHeightOutlierPercent ?? undefined, boxTopWorldY, frameIntervalSeconds, events, jumpOptions);
    const bothAnklesMetrics = summarizeJumpTrace(trace, jumpEvents);
    // ONE CLEAR ANKLE IS ENOUGH (2026-12-18). When the two-ankle jumps are uneven, overwatch also
    // reads the set from each ankle alone and keeps one only when it finds the same jumps with
    // heights more alike. A take whose ankles read steadily is unchanged.
    const ankleTrack = chooseJointPairTrack(
      trace, bothAnklesMetrics, (pts) => summarizeJumpTrace(pts), (m) => m.repBreakdown.map((r) => r.peakHeightCm), "ankles", targetReps ?? null,
    );
    if (ankleTrack.choice && ankleTrack.choice.chosen !== "both") {
      jumpEvents.length = 0;
      summarizeJumpTrace(ankleTrack.points, jumpEvents);
    }
    const metrics = ankleTrack.metrics;
    const jointPairTrack = ankleTrack.choice;
    // THE 3D ANKLE RULER, READ FROM THE SAME TAKE. Computed from nativeRawFrames, which carry the
    // camera-space 3D joints the native plugin emits (cx/cy/cz, metres in the lens's frame) --
    // nothing here touches the 2D trace or the numbers summarizeJumpSet just produced. The 2D
    // rise it is held against is the set's median net rise, which is the same quantity the box
    // ruler measures, so the ratio of the two is directly the scale error on this take.
    const ankle3DReading = ankleRiseFrom3D(nativeRawFrames, heightIn);
    const netRises = (metrics?.repBreakdown ?? [])
      .map((r) => r.netRiseCm)
      .filter((v): v is number => typeof v === "number" && v > 0)
      .sort((a, b) => a - b);
    const twoDRiseCm = netRises.length > 0 ? netRises[Math.floor(netRises.length / 2)] : null;
    if (metrics?.bestEffort) {
      // RULE #1. The state machine found no clean rep; the number on screen is the best read the
      // trace supports, and the athlete is told exactly that instead of nothing.
      toast.warning(
        translate("Couldn't find a clean takeoff and landing, showing the best read from the video ({value} cm). Check the clip before trusting it.", { value: Math.round(metrics.bestJumpHeightCm) }),
        { duration: 8000 },
      );
    }
    if (!metrics) {
      const diagnostics = buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_jump", { boxDetector: usesBox === true }),
        outcome: "empty_no_clean_read",
        message: "Couldn't get a clean read on this take. The clip is saved.",
        rawFrames: nativeRawFrames,
        recording: recordingStats,
        calibration: { scaleFactor, ...jumpCalibrationDiagnostics, ...calibrationFrames, ...boxTopDiagnostics, bodyModel: bodyModelDiagnostics },
        ...limbTeaching,
        jumpEvents,
        jointPairTrack,
      });
      const emptyMetrics: JumpSetMetrics = { ...EMPTY_JUMP_METRICS, captureDeviceInfo, trackingDiagnostics: diagnostics };
      if (recordVideo && uploadPromise) {
        try {
          const result = await uploadPromise;
          toast.error(
            result.status === "queued"
              ? translate("Couldn't get a clean read on this take. The clip is saved. (No Wi-Fi, video saved on your device, will upload for your coach once connected.)")
              : translate("Couldn't get a clean read on this take. The clip is saved. (Video saved for your coach.)"),
          );
          if (result.status === "queued") {
            if (!hasWarnedAboutQueueing()) {
              markWarnedAboutQueueing();
              toast.info(
                translate("You can also upload a queued video manually anytime, even over cellular, from the Video Bank."),
                { duration: 10000 },
              );
            }
            onCapture(emptyMetrics, undefined, forSetNumber);
          } else {
            onCapture(emptyMetrics, result.url, forSetNumber);
          }
          closeAfterTake();
        } catch (err) {
          const detail = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
          toast.error(translate("Couldn't get a clean read, and the video didn't save either: {detail}", { detail }));
          onCapture(emptyMetrics, undefined, forSetNumber);
          closeAfterTake();
        } finally {
          setSaving(false);
        }
      } else {
        /* AND THE SAME LOSS SAT SIX LINES BELOW THE FIX FOR IT.
         *
         * The comment above describes this exact bug being fixed -- a refused take's
         * trackingDiagnostics blob, the only record of WHY it was refused, dropped on the floor
         * -- and the fix was applied to the `catch` while this `else`, the branch taken whenever
         * there is no upload in flight at all, kept a bare toast. So a refused take with the
         * form-check switch OFF produced no row, no number and no diagnostics: the take is
         * simply gone, which is the one thing Rule #1 forbids outright.
         *
         * It was also stuck and it was lying. No onOpenChange left the dialog open; no
         * setSaving(false) left it spinning; and the message asserted "The clip is saved" when
         * the condition for reaching this branch is that nothing was ever uploaded.
         *
         * refused-capture-survives.test.ts pairs a `try` with its `catch` and so was green on
         * every one of these -- none of them is in a catch.
         */
        toast.error(translate("Couldn't get a clean read on this take. Everything the camera did measure is saved."));
        onCapture(emptyMetrics, undefined, forSetNumber);
        closeAfterTake();
        setSaving(false);
      }
      return;
    }

    metrics.formFaults = detectFormFaults(
      frames,
      0,
      "jump",
      movementType,
      equipment,
      undefined,
      undefined,
      metrics.repBreakdown.map((r) => ({ startT: r.takeoffT, endT: r.landingT })),
      formFaultThresholds,
    );
    metrics.landingAsymmetry = computeLandingAsymmetry(
      frames,
      metrics.repBreakdown.map((rep) => ({ landingT: rep.landingT })),
    );
    metrics.captureDeviceInfo = captureDeviceInfo;
    metrics.trackingDiagnostics = buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_jump", { boxDetector: usesBox === true }),
      outcome: "tracked",
      rawFrames: nativeRawFrames,
      recording: recordingStats,
      calibration: { scaleFactor, ...jumpCalibrationDiagnostics, ...calibrationFrames, ...boxTopDiagnostics, bodyModel: bodyModelDiagnostics },
      ...limbTeaching,
      // THE GRAVITY RULER, SAVED RATHER THAN DISCARDED. summarizeJumpSet computes it and it was
      // being dropped on the floor -- a measurement nothing records is a measurement nobody has.
      // See gravity-ruler.ts: a flat jump's flight time gives a height that depends on nothing
      // but frames and 9.81, so its ratio to the trace's own height is how wrong this take's
      // scale is, with no sensor anywhere.
      gravity: metrics.gravityVerdict,
      boxRise: metrics.boxRiseVerdict ?? null,
      // THE ANKLE'S OWN HEIGHT IN METRES, FROM APPLE'S 3D POSE. Scott, 2026-10-05: "We have
      // apples 3d built in, is it detecting the difference between the floor and box? The
      // change in height?" It was not -- jump-tracking.ts read the 3D pose nowhere, and the
      // 2026-10-04 box jump read 28% low with no witness that could say so. See
      // ankle-3d-ruler.ts: a once-a-second sensor cannot catch a 400ms flight, but the step
      // between standing on the floor and standing on the box is a static measurement in
      // metres that needs no pixel scale at all, and its ratio to the 2D rise IS the scale
      // error. A PEER (Rule #3/#4): recorded and offered, never in charge of anything.
      ankle3D: {
        ...ankle3DReading,
        scaleErrorRatio: ankle3DScaleErrorRatio(ankle3DReading, twoDRiseCm),
        twoDRiseCm,
        typedBoxHeightCm: boxHeightIn && boxHeightIn > 0 ? Math.round(boxHeightIn * 2.54 * 10) / 10 : null,
      },
      jumpEvents,
      jointPairTrack,
    });

    // See av-bar-tracker-dialog.tsx's own comment on this same check -- readerStatus "failed"
    // with real partial progress means the native reader gave up partway through the
    // recording, so the reps/metrics below only cover whatever fraction it got through, not
    // the whole set. That distinction previously only ever reached the buried diagnostics
    // report.
    if ((recordingStats.readerStatus === "failed" || recordingStats.readerStatus === "stalled") && recordingStats.frameCount > 0) {
      toast.warning(translate("Analysis was cut short partway through this set, numbers below may not cover every rep."));
    }

    // Direct answer to "did I clear it" -- the real payoff of detecting the box at all rather
    // than only ever inferring height off the athlete's own ankle rise (see jump-tracking.ts's
    // own comment on why that alone is an imperfect proxy for a box jump specifically). Silent
    // when usesBox is false (nothing was requested) or Vision genuinely couldn't get a
    // confident box read this take (bestBoxClearanceCm stays null either way) -- same
    // no-number-is-better-than-a-wrong-one restraint as the calibration-failure paths above,
    // not a warning nagging the athlete about a signal that was never available.
    // AND SILENT AGAIN WHEN THE ANSWER IS NOT PHYSICALLY POSSIBLE.
    //
    // A real set came back "Did not clear the box -- feet peaked 105.9 cm below the top" on a
    // 24-inch (61cm) box, from a take whose own jump height was 58.5cm and which ended with the
    // athlete standing on the box. Feet peaking 106cm below the top of a 61cm box puts them
    // 45cm underneath the floor they jumped from, so whatever that number measures, it is not
    // clearance. The neighbouring set on the same box reported clearing it by 17.7cm, so this
    // is not a consistently-wrong constant either -- it is a read that fails on some takes.
    //
    // Both halves of the clearance subtraction come from the same trace, and the floor is a
    // percentile over ankle positions, which stops being the floor on a clip where the ankles
    // spend most of their time up on the box. Until that is understood and fixed, the honest
    // output is no claim: a number this far outside what the athlete's own jump height allows
    // is withheld, the same restraint the box-not-detected and calibration-failure paths above
    // already apply. A wrong "did not clear" on a jump the athlete plainly landed is worse than
    // silence, because it reads as a coaching correction.
    const clearancePlausible =
      metrics.bestBoxClearanceCm == null ||
      // The feet cannot end up below the floor, and they cannot rise further above the box than
      // the jump itself carried them plus a generous tuck. One box height of slack on each side
      // is far looser than any real read needs and still catches a metre of impossibility.
      Math.abs(metrics.bestBoxClearanceCm) <= (boxHeightIn ? boxHeightIn * 2.54 : 100);
    if (usesBox && metrics.bestBoxClearanceCm != null && clearancePlausible) {
      // Says what was measured, not what it sounds like. This is the ANKLE's peak against the
      // box top, and a box jump tucks the knees hard, so the feet come up well past the height
      // the athlete's body actually travelled -- 47.9cm over a 24-inch box on a jump that only
      // cleared it by a few inches. Read as "you jumped 47.9cm higher than you needed to" that
      // is simply false, and it was phrased to be read exactly that way.
      if (metrics.bestBoxClearanceCm >= 0) {
        toast.success(
          translate("Cleared the box, feet peaked {bestBoxClearanceCm} cm above the top", { bestBoxClearanceCm: metrics.bestBoxClearanceCm.toFixed(1) }),
        );
      }
      // AND NOTHING IS SAID WHEN THE READ SAYS HE MISSED IT. RULE #1.
      //
      // 2026-10-04, beside the OVR: a 24-inch box jump Scott plainly landed reported
      // boxClearanceCm of -10.3 and -6.9 and the screen said "Did not clear the box, feet
      // peaked 6.9 cm below the top". The jump height on that same take read 44cm against the
      // 61cm the box required -- 28% low -- so the clearance was negative for the same reason
      // the height was wrong, and the plausibility guard above cannot catch it because 6.9cm
      // IS physically possible. It is just not what happened.
      //
      // "Cleared it by N" is a measurement. "Did not clear it" is a statement about the
      // athlete's performance, and this pipeline is not calibrated well enough to make one.
      // The number is still recorded -- it rides on repBreakdown and reaches the admin
      // tracking report, which is where a finding of this kind belongs and nowhere else.
    }

    if (!recordVideo) {
      onCapture(metrics, undefined, forSetNumber, null);
      closeAfterTake();
      return;
    }

    // THE NUMBERS GO ON THE SET NOW, NOT AFTER THE UPLOAD (2026-11-16) -- the same change as the
    // bar tracker's finishWithRecording, for the same reason: awaiting the clip first left the
    // take in memory alone for the length of an upload, and leaving the app lost it. The clip
    // follows as a second call with the SAME metrics object, which the workout screen attaches
    // only while this take is still the set's latest.
    onCapture(metrics, undefined, forSetNumber, skeletonFrames);
    closeAfterTake();

    // uploadPromise is always set by now -- onBlobReady (stopTracking above) unconditionally
    // starts it whenever recordVideo is true, and recordVideo is true on every path that
    // reaches here (the early return above already covers the other case). The fallback still
    // starts a fresh upload rather than silently dropping the video if that invariant is ever
    // wrong.
    const inFlightUpload =
      uploadPromise ??
      uploadOrQueueVideo(
        blob,
        videoFilenameForBlob(blob, "form-check"),
        videoContext ?? { label: "Jump" },
        reportUploadProgress(forSetNumber),
      );
    try {
      const result = await inFlightUpload;
      if (result.status === "queued") {
        if (!hasWarnedAboutQueueing()) {
          markWarnedAboutQueueing();
          toast.info(
            translate("No Wi-Fi, this video is saved on your device and will upload automatically once you're connected. You can also upload it manually anytime from the Video Bank, even over cellular."),
            { duration: 10000 },
          );
        }
      } else {
        onCapture(metrics, result.url, forSetNumber, skeletonFrames);
      }
    } catch (err) {
      // diagnostics-exempt: the take was already handed up above, before this upload was awaited,
      // so the numbers and the diagnostics are on the set whatever happens to the clip.
      toast.error(err instanceof ApiError ? err.message : translate("Saved the set, but the clip failed to upload"));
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
              onClick={() => onOpenChange(false)}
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
                {t("Add your height in your profile to get calibrated jump numbers from this camera.")}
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
                  startRecording({ detectBox: usesBox === true, lidarFloorScan: true, arbiterTunables, ...JUMP_SENSOR_STRIDES });
                }}
                disabled={!supported || !heightIn}
              >
                <Circle className="h-4 w-4 fill-current" />
                {t("Start Jump Set")}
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
