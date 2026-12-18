import { runMetricsStep, useCountedCapture } from "@/lib/metrics-step-salvage";
import type { MovementProfile } from "@shared/schema";
import { declareObjectSystem } from "@shared/capture-object-system";
import { logDebug } from "@/lib/debug-console";
import { useEffect, useRef, useState } from "react";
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
import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { overwatchForRecord, recordDiagnostics } from "@/lib/take-record";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import {
  visionJointsToWorldLandmarks,
  visionImplementToPoint,
  type ImplementPoint,
} from "@/lib/vision-body-landmarks";
import { bodyScaleFallbacks, lastResortScale } from "@/lib/body-scale-fallback";
import type {
  PoseFrame as NativePoseFrame,
  CaptureDeviceInfo,
  AvObjectLockTelemetry,
} from "@/lib/native-av-preview";
import {
  calibrateFromFrames,
  calibrationMethodBreakdown,
  scaleWorldLandmarks,
  POSE_LANDMARKS,
  visible,
  percentile,
  blendSpeedEstimates,
  type PoseFrame,
  reconcileScaleEstimates,
} from "@/lib/pose-tracking";
import { summarizeKbSwingSet, MAX_PLAUSIBLE_KB_SWING_SPEED_MPS, type KbSwingSetMetrics } from "@/lib/kb-swing-tracking";
import { MIN_TRACKING_CONFIDENCE, type TrackedPoint } from "@/lib/bar-tracking";
import { chooseJointPairTrack } from "@/lib/one-clear-side";
import { videoFilenameForBlob } from "@/lib/video-recording";
import { analysisFailedDiagnostics, buildTrackingDiagnostics, type TrackingDiagnostics } from "@/lib/tracking-diagnostics";

import { translate, useT } from "@/i18n";
import { lidarFloorWitness, type LidarFloorCapture } from "@/lib/lidar-floor-witness";
/** AVFoundation + Vision kettlebell swing tracking -- the "arc" trajectory pattern's first
 * built mode (see kb-swing-tracking.ts's own file comment for the full reasoning: a swing's
 * forward-back arc needs full-3D peak speed, not the vertical-only formula bar_path/full/jump
 * use). Genuinely new, no ARKit equivalent was ever built for this, same category as
 * av-medball-tracker-dialog.tsx.
 *
 * Tracks the wrist MIDPOINT as the PRIMARY signal rather than a separate implement -- a
 * two-handed swing's grip sits right on the bell, so the wrist position is already a faithful
 * proxy for the bell's own position (unlike a barbell held away from the body, which genuinely
 * needs AvImplementTracker for its primary trace). This keeps the dialog structurally close to
 * AvJumpTrackerDialog: record, calibrate from the athlete's own height, build a trace from body
 * joints, hand it to kb-swing-tracking.ts's own summarizeKbSwingSet.
 *
 * AvImplementTracker's own bell-tracked speed (f.leftImplement/rightImplement -- already
 * computed every frame for any AV recording, the same data av-medball-tracker-dialog.tsx reads)
 * is used as a SECOND, independent cross-check on the headline peak speed, via
 * pose-tracking.ts's blendSpeedEstimates -- the bell never leaves the hand mid-swing (unlike a
 * thrown med-ball), so this is exactly the "wrist and implement should agree" reasoning this
 * session settled on, generalized from bar_path/full to a mode that doesn't otherwise use the
 * implement tracker at all.
 *
 * Calibration is required, same reasoning as every other AV dialog needing real-world scale --
 * Vision's worldLandmarks-slot values are pixel-space until calibrateFromFrames scales them. */

const EMPTY_KB_SWING_METRICS: KbSwingSetMetrics = {
  peakSpeedMps: 0,
  meanSpeedMps: 0,
  peakHeightCm: 0,
  repBreakdown: [],
  trust: null,
  captureDeviceInfo: null,
};

// Minimum confident bell-tracked samples before trusting a frame-to-frame speed off
// AvImplementTracker's own trace -- same reasoning as av-medball-tracker-dialog.tsx's identical
// constant: a couple of lucky frames isn't a real trace.
const MIN_BELL_SPEED_SAMPLES = 4;


type OnCaptureFn = (metrics: KbSwingSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null) => void;

/* THE SENSOR STRIDES THIS TRACKER NEVER SET, AND THE OBJECT CLASS ITS LIVE PATH NEVER ASKED FOR.
 *
 * Audit 2026-10-05 against Rule #5 (all three camera systems, every lift). Two silent gaps:
 *
 *   - startRecording() was called with no trackingMode, so AvCoreMlImplementDetector.targetLabel
 *     returned nil and the LIVE path ran no object detection at all -- the class was named only
 *     on analyzeRecording, which is the fallback path. A take that stayed live therefore had one
 *     witness and nothing for overwatch to arbitrate, the same hole the 2026-10-04 box jump fell
 *     into.
 *   - no strides were passed, so the native defaults applied: the 3D pose every 9th frame and
 *     HAND POSE ON EVERY FRAME. The most expensive possible setting, chosen by omission rather
 *     than on purpose.
 *
 * 120 and 12 are the bar tracker's numbers (BAR_SENSOR_STRIDES), in raw frames: the 3D pose about
 * once a second at 120fps, hand pose ten times a second for the grip. Rule #3 -- these THIN the
 * sensors, they switch nothing off, and body3DPhaseOffset keeps the two off the same frame. */
const KB_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 12 } as const;

export function AvKbSwingTrackerDialog({
  open,
  onOpenChange,
  exerciseName,
  heightIn,
  recordVideo,
  movementProfile,
  onCapture: onCaptureProp,
  setNumber,
  onAnalysisStarted,
  onProcessingSettled,
  videoContext,
  targetReps,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** WHICH FILMABLE THING THIS IS, so the take can resolve its own numbers
   *  (shared/camera-tunables-by-lift.ts). Optional, and the fallback is honest rather than
   *  convenient: an unnamed take resolves this tracker's shared record, which is what this
   *  dialog read for its whole life before 2026-10-20, so a caller that forgets the prop loses
   *  the separation and nothing else. */
  exerciseName?: string | null;
  /** The swings prescribed for this set, so overwatch can read the set from the wrist it saw
   *  clearly when the two-wrist read is uneven (chooseJointPairTrack). Optional: without it the
   *  per-wrist choice is recorded only. */
  targetReps?: number;
  heightIn?: number | null;
  recordVideo?: boolean;
  /** The active MovementProfile for this capture mode, when an admin has applied one --
   * see shared/schema.ts's movementProfiles. Null/undefined, and every null field on it,
   * mean "use this file's own default", so a profile can tune one threshold without
   * restating the rest. */
  movementProfile?: MovementProfile | null;
  onCapture: (metrics: KbSwingSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null, forSetNumber?: number) => void;
  // THE SET THIS TAKE BELONGS TO, AND THE TWO CALLBACKS THAT LET THE CAMERA CLOSE EARLY.
  //
  // All three are optional so a caller that does not supply them gets exactly the old behaviour:
  // the dialog stays open through the analysis. Supplying onAnalysisStarted is what turns the
  // early close on, and it has to come with setNumber -- the parent's capture handler used to
  // read the set being filmed off its own state, and that state is cleared by the close, so
  // closing first without threading the number through would have dropped the capture on the
  // floor silently. See the fourth argument on onCapture above.
  setNumber?: number;
  onAnalysisStarted?: (setNumber: number) => void;
  onProcessingSettled?: (setNumber: number) => void;
  videoContext?: VideoRecordContext;
}) {
  const t = useT();
  // OVERWATCH'S SETTINGS FOR THIS EXERCISE (2026-12-11): the newest learned version for its exact
  // name when one exists, its own record's values otherwise. Sent to the phone at Record and at
  // Stop, as the bar tracker has always done. The values equal the phone's defaults today.
  const { arbiterTunables } = overwatchForRecord(
    cameraTunablesFor(exerciseName, null, TRACKER_FOR_TRACKING_LEVEL.kb_swing ?? "kb_swing"),
  );

  // WHICH SET THIS TAKE IS FOR, PINNED AT STOP. Every onCapture below goes through here, so no
  // exit has to remember to carry it and none of them can forget.
  //
  // The parent's capture handler reads the set off its own state and returns early when that
  // state is null. Closing the camera when the recorder stops clears it, so without this the
  // capture would arrive after the close and be dropped without a word -- the exact shape of
  // failure the capture-diagnostics invariants exist to prevent.
  const capturedSetRef = useRef<number | null>(null);
  // A crash in the numbers step still saves the set -- see metrics-step-salvage.ts.
  const counted = useCountedCapture(onCaptureProp, 3);
  const onCapture: OnCaptureFn = (metrics, videoUrl, skeletonFrames) => {
    const forSetNumber = capturedSetRef.current ?? undefined;
    counted.onCapture(metrics, videoUrl, skeletonFrames, forSetNumber);
    // The processing chip comes down with the capture rather than in a finally, because every
    // exit from this dialog's save path goes through onCapture -- that is the invariant
    // refused-capture-survives.test.ts already enforces, so hanging the chip off it cannot
    // leave one stuck on screen.
    if (forSetNumber != null) onProcessingSettled?.(forSetNumber);
  };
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

  async function saveEmptyAndWarn(
    blob: Blob,
    message: string,
    captureDeviceInfo: CaptureDeviceInfo,
    trackingDiagnostics: TrackingDiagnostics,
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
  ) {
    const emptyMetrics: KbSwingSetMetrics = { ...EMPTY_KB_SWING_METRICS, captureDeviceInfo, trackingDiagnostics };
    if (recordVideo && uploadPromise) {
      try {
        const result = await uploadPromise;
        toast.error(
          result.status === "queued"
            ? t("{message} (No Wi-Fi, video saved on your device, will upload for your coach once connected.)", { message: t(message) })
            : t("{message} (Video saved for your coach.)", { message: t(message) }),
        );
        if (result.status === "queued") {
          if (!hasWarnedAboutQueueing()) {
            markWarnedAboutQueueing();
            toast.info(
              t("You can also upload a queued video manually anytime, even over cellular, from the Video Bank."),
              { duration: 10000 },
            );
          }
          onCapture(emptyMetrics);
        } else {
          onCapture(emptyMetrics, result.url);
        }
        closeAfterTake();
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
        onCapture(emptyMetrics);
        closeAfterTake();
      } finally {
        setSaving(false);
      }
    } else {
      toast.error(t(message));
      // Same reasoning as the catch above, for the no-video case: a refused take with no clip
      // to upload still produced a diagnostics record, and dropping it here left the set looking
      // as though the camera had never run. This branch only ever toasted.
      onCapture(emptyMetrics);
      closeAfterTake();
    }
  }

  async function stopTracking() {
    cameraOpenedAtLastStopRef.current = cameraOpenedCountRef.current;
    // Starts the upload the instant the recording exists rather than after analysis also
    // finishes, so the two run concurrently -- see use-av-body-tracking.ts's own onBlobReady
    // comment. saveEmptyAndWarn and finishWithRecording's own success path both just await
    // this same in-flight upload instead of starting a fresh one once they're ready for it.
    let uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null = null;
    // Pinned before anything can close the dialog -- see capturedSetRef.
    capturedSetRef.current = setNumber ?? null;
    const result = await stopRecordingAndAnalyze({
      // The lift's learned way of reading MediaPipe beside Apple's skeleton (second-skeleton-learning.ts).
      liftName: exerciseName ?? undefined,
      arbiterTunables,
      // THE CAMERA CLOSES WHEN THE RECORDER STOPS, not when the analysis ends -- same
      // change the bar and jump dialogs got, and the reason this one needed a set number
      // threading through it first. Only when the parent gave us somewhere to hand the
      // progress to; without that the athlete would be left with no sign anything is
      // still running, which is worse than the wait.
      onRecordingStopped:
        onAnalysisStarted && setNumber != null
          ? () => {
              onAnalysisStarted(setNumber);
              onOpenChange(false);
            }
          : undefined,
      // THE OBJECT TRACKER, WHICH THIS DIALOG HAS NEVER ONCE ASKED FOR.
      //
      // A kettlebell is an implement and "kettlebell" is one of the model's eight classes, and
      // this dialog never passed a trackingMode -- so the detector was inert for every swing
      // ever filmed, the body tracker carried the whole take alone, and overwatch had nothing
      // to hold it against. Audited across every AV dialog on 2026-09-22: only the bar and med
      // ball dialogs asked for a class at all. Scott: "every camera system needs to run the
      // same as squat and box jump, in unison."
      trackingMode: "kettlebell",
      onBlobReady: recordVideo
        ? (blob) => {
            setSaving(true);
            setUploadProgress(0);
            const filename = videoFilenameForBlob(blob, "form-check");
            uploadPromise = uploadOrQueueVideo(blob, filename, videoContext ?? { label: "Kettlebell Swing" }, setUploadProgress);
          }
        : undefined,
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
        { ...EMPTY_KB_SWING_METRICS, trackingDiagnostics: analysisFailedDiagnostics(lastAnalysisFailure(), declareObjectSystem("av_kb_swing")) },
        salvagedVideoUrl,
      );
      setSaving(false);
      closeAfterTake();
      return;
    }
    await runMetricsStep({
      run: () =>
        finishWithRecording(
          result.blob, result.rawFrames, result.skeletonFrames, result.captureDeviceInfo, result.recordingStats, uploadPromise,
        ),
      handedUp: () => counted.handedUpFor(capturedSetRef.current ?? undefined),
      framesRead: result.rawFrames.length,
      uploadPromise,
      log: (line) => logDebug("CAM", line),
      salvage: (failure, videoUrl) => {
        toast.error(t("Couldn't finish analyzing this take. The set was saved without numbers."));
        onCapture({ ...EMPTY_KB_SWING_METRICS, trackingDiagnostics: analysisFailedDiagnostics(failure, declareObjectSystem("av_kb_swing")) }, videoUrl, result.skeletonFrames);
        setSaving(false);
      },
    });
  }

  async function finishWithRecording(
    blob: Blob,
    rawFrames: NativePoseFrame[],
    skeletonFrames: PoseFrame[],
    captureDeviceInfo: CaptureDeviceInfo,
    // THIS DIALOG NOW RUNS THE IMPLEMENT DETECTOR, SO IT HAS LOCK TELEMETRY TO REPORT.
    //
    // Typing this as three counters is what silently dropped objectLock on the med ball dialog
    // for every take: the caller passes the whole AvAnalysisResult and the narrower type threw
    // the rest away, with no error anywhere because the schema fields are optional. Every
    // unlock and every abstention has to be visible or the thresholds behind them can never be
    // tuned -- see CLAUDE.md, "Every unlock and every abstention is recorded."
    recordingStats: {
      frameCount: number;
      trackedFrameCount: number;
      elapsedSeconds: number;
      objectLock?: AvObjectLockTelemetry;
      objectLockSecondary?: AvObjectLockTelemetry;
    } & LidarFloorCapture,
    uploadPromise: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null,
  ) {
    const calibrationInput = rawFrames.map((f) => ({ worldLandmarks: visionJointsToWorldLandmarks(f) }));
    // ONE RULER WAS A REFUSAL WAITING TO HAPPEN. This dialog calibrated from standing height
    // alone and saved an empty set when that read failed. The 3D skeleton and the shoulder
    // breadth (body-scale-fallback.ts) are candidates now, reconciled with height the same
    // way the bar tracker does it; the empty path below is reached only when no body was seen
    // at all.
    const heightScale = calibrateFromFrames(calibrationInput, heightIn);
    // THIS MOVEMENT'S OWN NUMBERS. Wired 2026-10-20; before that this dialog read every ruler
    // uncertainty straight off the shared module constants. Scott: "I want everything separate,
    // everything needs its own place." The tracker goes through TRACKER_FOR_TRACKING_LEVEL rather
    // than a literal because `cameraTunablesFor` DEFAULTS to "bar", and a jump or a throw handed
    // the bar's 3 m/s frame ceiling is Scott's own example of what must never happen.
    //
    // It moves no number: every field resolves to the constant this file read before, and the two
    // that already differed per tracker are copied into GATES_BY_TRACKER at their current value
    // rather than unified (see `heightRulerUncertainty` there).
    const liftTunables = cameraTunablesFor(exerciseName, null, TRACKER_FOR_TRACKING_LEVEL.kb_swing ?? "kb_swing");
    const t = liftTunables.values;
    const bodyFallbacks = bodyScaleFallbacks(rawFrames, calibrationInput, heightIn, "standing", {
      maxShoulderSpanSpread: t.maxShoulderSpanSpread,
      biacromialToleranceFraction: t.biacromialToleranceFraction,
      body3DCorrectedUncertainty: t.body3DCorrectedUncertainty,
    });
    // THE FOURTH CAMERA SYSTEM (2026-11-29): the LiDAR floor ruler votes here as it does on the
    // bar and the jump (lidar-floor-witness.ts).
    // Since 2026-11-30 LiDAR is the main ruler when it has a reading (reconcileScaleEstimates).
    const lidar = lidarFloorWitness({
      exercise: exerciseName,
      // The feet stay on the floor: read them where they stand, not on the walk in.
      feetStayOnTheFloor: true,
      recording: recordingStats,
      activeFormat: captureDeviceInfo.activeFormat,
      frames: rawFrames,
      heightIn,
      measureAt: "wrists",
      // The top of every swing is the athlete standing tall: the head gives the distance when
      // the feet are out of the picture.
      standsUpright: true,
    });
    const scaleVerdict = reconcileScaleEstimates(
      [
        ...(heightScale != null
          ? [{ source: "height" as const, scale: heightScale, uncertaintyFraction: t.heightRulerUncertainty }]
          : []),
        ...bodyFallbacks.candidates,
        ...(lidar.estimate ? [lidar.estimate] : []),
      ],
      t.maxScaleAgreementTolerance,
    );
    // No ruler at all still gets a number: see lastResortScale (Rule #1).
    const lastResort = lastResortScale(scaleVerdict.scale ?? heightScale ?? bodyFallbacks.candidates[0]?.scale ?? null, calibrationInput);
    const scaleFactor = lastResort.scale;
    const scaleDiagnostics = {
      scaleSource: (scaleVerdict.agreedSources.length > 1 ? "both" : (scaleVerdict.agreedSources[0] ?? null)) as
        | "height" | "both" | "shoulder_width" | "body_3d" | "lidar" | null,
      scaleCandidates: [
        ...(heightScale != null ? [{ source: "height", scale: heightScale, measured: null, samples: null }] : []),
        ...bodyFallbacks.diagnostics,
        ...(lidar.estimate ? [{ source: "lidar", scale: lidar.estimate.scale, measured: null, samples: null }] : []),
      ],
      scaleCorroborated: scaleVerdict.corroborated,
      // The record this exercise read and the overwatch settings it was handed.
      ...recordDiagnostics(liftTunables),
      assumedStatureIn: lastResort.assumedStatureIn,
      body3DRuler: bodyFallbacks.body3DRuler,
      lidarFloor: lidar.record([
        ...(heightScale != null ? [{ source: "height", scale: heightScale }] : []),
        ...bodyFallbacks.candidates,
      ]),
    };
    const calibrationFrames = calibrationMethodBreakdown(calibrationInput);
    if (scaleFactor == null) {
      const message =
        "Couldn't set real-world scale on this take, so distances aren't shown. The clip and everything measured are saved.";
      await saveEmptyAndWarn(
        blob,
        message,
        captureDeviceInfo,
        buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_kb_swing"),
          outcome: "empty_calibration_failed",
          message,
          rawFrames,
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor: null, ...scaleDiagnostics, ...calibrationFrames },
        }),
        uploadPromise,
      );
      return;
    }

    const trace: TrackedPoint[] = [];
    // AvImplementTracker's own bell-tracked point (pixel-space, scaled the same way as the
    // implement in av-medball-tracker-dialog.tsx) -- kept as a fully separate signal from the
    // wrist-midpoint trace above, not blended frame-by-frame, so a bad bell-tracking frame can
    // never corrupt the primary wrist trace the way it would if the two were averaged together
    // up front.
    const bellPoints: { t: number; x: number; y: number; confidence: number }[] = [];
    for (const f of rawFrames) {
      // Phase B: real depth when this frame has it -- see av-bar-tracker-dialog.tsx's own
      // identical comment for the full reasoning (already real-world meters, checked per frame
      // since availability can vary frame to frame even on iOS 17+).
      // Deliberately NOT `body3DLm ?? ...` any more. The 3D bridge returns metres relative to the
      // hip, the 2D one returns absolute image space, and the native plugin only produces 3D on
      // every third frame -- so mixing them per frame put a sawtooth into the trace at a third of
      // the frame rate. See visionBody3DToWorldLandmarks' own comment for the full reasoning and
      // for what recovering the depth properly would take.
      const worldLm = scaleWorldLandmarks(visionJointsToWorldLandmarks(f), scaleFactor);
      const leftWrist = worldLm[POSE_LANDMARKS.LEFT_WRIST];
      const rightWrist = worldLm[POSE_LANDMARKS.RIGHT_WRIST];
      // Midpoint when both hands are visible (a standard two-handed swing); falls back to
      // whichever single wrist is visible for a one-arm swing variant, same "degrade gracefully
      // to a single confident point" pattern bar-tracking.ts's own combined-point fallback uses.
      const leftOk = visible(leftWrist);
      const rightOk = visible(rightWrist);
      if (leftOk || rightOk) {
        const x = leftOk && rightOk ? (leftWrist.x + rightWrist.x) / 2 : leftOk ? leftWrist.x : rightWrist.x;
        const y = leftOk && rightOk ? (leftWrist.y + rightWrist.y) / 2 : leftOk ? leftWrist.y : rightWrist.y;
        const z = leftOk && rightOk ? (leftWrist.z + rightWrist.z) / 2 : leftOk ? leftWrist.z : rightWrist.z;
        const confidence = leftOk && rightOk ? Math.min(leftWrist.visibility, rightWrist.visibility) : leftOk ? leftWrist.visibility : rightWrist.visibility;
        // Each wrist on its own, so overwatch can read the set from the wrist it saw clearly when
        // the other was hidden or misread (chooseJointPairTrack, 2026-12-18).
        trace.push({
          t: f.timestamp * 1000, x, y, z, confidence,
          ...(leftOk ? { leftY: leftWrist.y } : {}),
          ...(rightOk ? { rightY: rightWrist.y } : {}),
        });
      }

      const t = f.timestamp * 1000;
      const scalePoint = (raw: ImplementPoint | null) =>
        raw ? { t, x: raw.x * scaleFactor, y: raw.y * scaleFactor, confidence: raw.confidence } : null;
      const leftBell = scalePoint(visionImplementToPoint(f.leftImplement, f));
      const rightBell = scalePoint(visionImplementToPoint(f.rightImplement, f));
      // Both hands grip the SAME bell (unlike a barbell's independent left/right ends), so
      // whichever side tracked more confidently this frame is the better read of the one bell,
      // not something to average together.
      if (leftBell && rightBell) bellPoints.push(leftBell.confidence >= rightBell.confidence ? leftBell : rightBell);
      else if (leftBell) bellPoints.push(leftBell);
      else if (rightBell) bellPoints.push(rightBell);
    }

    // ONE CLEAR WRIST IS ENOUGH (2026-12-18). When the two-wrist swings are uneven, overwatch also
    // reads the set from each wrist alone and keeps one only when it finds the same swings with
    // heights more alike. A take whose wrists read steadily is unchanged.
    const wristTrack = chooseJointPairTrack(
      trace,
      summarizeKbSwingSet(trace, heightIn, movementProfile),
      (pts) => summarizeKbSwingSet(pts, heightIn, movementProfile),
      (m) => m.repBreakdown.map((r) => r.heightCm),
      "wrists", targetReps ?? null,
    );
    const wristMetrics = wristTrack.metrics;
    const jointPairTrack = wristTrack.choice;
    if (!wristMetrics) {
      const message = "Couldn't get a clean read on this take. The clip is saved.";
      await saveEmptyAndWarn(
        blob,
        message,
        captureDeviceInfo,
        buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_kb_swing"),
          outcome: "empty_no_clean_read",
          message,
          rawFrames,
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor, ...scaleDiagnostics, ...calibrationFrames },
          jointPairTrack,
        }),
        uploadPromise,
      );
      return;
    }

    // Cross-check the wrist-derived peak speed against the bell's own tracked speed -- see this
    // file's header comment. Same robust-percentile-over-a-physical-ceiling shape as
    // av-medball-tracker-dialog.tsx's peakImplementSpeed.
    const confidentBellPoints = bellPoints.filter((p) => p.confidence >= MIN_TRACKING_CONFIDENCE);
    let bellSignal: { speedMps: number; confidence: number } | null = null;
    if (confidentBellPoints.length >= MIN_BELL_SPEED_SAMPLES) {
      const speeds: number[] = [];
      for (let i = 1; i < confidentBellPoints.length; i++) {
        const a = confidentBellPoints[i - 1];
        const b = confidentBellPoints[i];
        const dtSeconds = (b.t - a.t) / 1000;
        if (dtSeconds <= 0) continue;
        speeds.push(Math.hypot(b.x - a.x, b.y - a.y) / dtSeconds);
      }
      if (speeds.length >= MIN_BELL_SPEED_SAMPLES) {
        const plausible = speeds.filter(
          (v) => v <= (movementProfile?.maxPlausibleSpeedMps ?? MAX_PLAUSIBLE_KB_SWING_SPEED_MPS),
        );
        const pool = plausible.length > 0 ? plausible : speeds;
        const confidence = confidentBellPoints.reduce((a, p) => a + p.confidence, 0) / confidentBellPoints.length;
        bellSignal = { speedMps: Math.round(percentile(pool, 0.95) * 100) / 100, confidence };
      }
    }
    const wristConfidentSamples = trace.filter((p) => (p.confidence ?? 0) >= MIN_TRACKING_CONFIDENCE);
    const wristSignal =
      wristConfidentSamples.length > 0
        ? {
            speedMps: wristMetrics.peakSpeedMps,
            confidence: wristConfidentSamples.reduce((a, p) => a + (p.confidence ?? 0), 0) / wristConfidentSamples.length,
          }
        : null;

    const blended = blendSpeedEstimates(
      bellSignal,
      wristSignal,
      "Bell wasn't confidently tracked for enough of this set, speed from wrist motion alone",
      "No wrist motion signal to cross-check against, speed from bell tracking alone",
    );
    const metrics: KbSwingSetMetrics = {
      ...wristMetrics,
      peakSpeedMps: blended?.speedMps ?? wristMetrics.peakSpeedMps,
      trust: blended?.trust ?? null,
      captureDeviceInfo,
      trackingDiagnostics: buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_kb_swing"),
        outcome: "tracked",
        rawFrames,
        recording: recordingStats,
        objectLock: recordingStats.objectLock ?? null,
        objectLockSecondary: recordingStats.objectLockSecondary ?? null,
        calibration: { scaleFactor, ...scaleDiagnostics, ...calibrationFrames },
        jointPairTrack,
      }),
    };

    if (!recordVideo) {
      onCapture(metrics, undefined, null);
      closeAfterTake();
      return;
    }

    // uploadPromise is always set here -- onBlobReady (stopTracking above) unconditionally
    // starts it whenever recordVideo is true, and the early return above already covers
    // !recordVideo. Falls back to a fresh upload rather than silently dropping the video if
    // that invariant is ever wrong.
    const inFlightUpload =
      uploadPromise ??
      uploadOrQueueVideo(blob, videoFilenameForBlob(blob, "form-check"), videoContext ?? { label: "Kettlebell Swing" }, setUploadProgress);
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
        onCapture(metrics, undefined, skeletonFrames);
      } else {
        onCapture(metrics, result.url, skeletonFrames);
      }
      closeAfterTake();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : translate("Saved the set, but the clip failed to upload"));
      onCapture(metrics, undefined, skeletonFrames);
      closeAfterTake();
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
                  startRecording({ trackingMode: "kettlebell", lidarFloorScan: true, arbiterTunables, ...KB_SENSOR_STRIDES });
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
