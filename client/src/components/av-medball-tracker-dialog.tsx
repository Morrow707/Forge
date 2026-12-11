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
  visionRefineGripSeed,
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
  percentile,
  wristConfidence,
  blendSpeedEstimates,
  detectThrowReps,
  type SetTrustScore,
  type BlendedSpeedResult,
  type PoseFrame,
  reconcileScaleEstimates,
} from "@/lib/pose-tracking";
import { analyzeMechanics, type MechanicsFrame } from "@/lib/mechanics-tracking";
import { MIN_TRACKING_CONFIDENCE } from "@/lib/bar-tracking";
import { videoFilenameForBlob } from "@/lib/video-recording";
import { analysisFailedDiagnostics, buildTrackingDiagnostics, type TrackingDiagnostics } from "@/lib/tracking-diagnostics";

import { translate, useT } from "@/i18n";
import { lidarFloorWitness, type LidarFloorCapture } from "@/lib/lidar-floor-witness";
import { postureAllowsHeightCalibration, postureForExercise } from "@/lib/exercise-camera-profile";
/** AVFoundation + Vision med ball throw tracking -- genuinely new, no ARKit equivalent was ever
 * built for this mode (unlike every other tracker this AV pipeline replaced). It exists at all
 * because AvBodyTrackingPlugin.swift's implement tracker's motion-diff object tracking (built for bar_path/full --
 * see av-bar-tracker-dialog.tsx) generalizes to any held object, not just a barbell: "a caller
 * tracking a single implement (a thrown medicine ball, not a two-handed bar) uses the left
 * instance alone" is that class's own file comment, describing exactly this mode.
 *
 * Two independent signals, confidence-weighted BLENDED rather than a plain either/or fallback
 * (see pose-tracking.ts's blendSpeedEstimates for why, and how):
 * 1. The ball's own tracked speed -- AvImplementTracker follows the ball itself (not just the
 *    wrist), so consecutive confident frames give a real frame-to-frame speed, same 95th-
 *    percentile-over-a-physical-ceiling robustness pattern already established in
 *    bar-tracking.ts's robustPeakSpeed and mechanics-tracking.ts's own peakWristSpeedMps.
 * 2. mechanics-tracking.ts's existing "throw" mode (reused completely unmodified) -- a
 *    body-joint-only analysis (peak wrist speed as a release-velocity proxy, release height,
 *    arm slot) built for Skills' baseball/softball throwing mechanics, but the underlying
 *    physics (a throwing motion's kinetic chain) doesn't care whether the context is a skill
 *    drill or a strength set.
 * When both signals exist, blendSpeedEstimates weighs them by their own confidence into one
 * number and reports how well they agreed as medBallTrustScore -- two independent reads agreeing
 * is stronger evidence than either one's own raw confidence, since a tracker can report high
 * confidence while still locked onto the wrong feature. When only one signal exists (the ball
 * wasn't confidently tracked for enough of the capture, or no wrist data), that one is used alone
 * at reduced confidence rather than reporting nothing.
 *
 * Only two headline numbers are saved (medBallPeakSpeedMps, medBallReleaseHeightCm), best-of-set
 * rather than a per-rep breakdown -- same "no rep segmentation exists yet" simplicity
 * jumpHeightCm/jumpDistanceCm already accept for jump mode. Fault detection
 * (detectMechanicsFaults) isn't wired in yet -- it needs a camera-angle selection step
 * (face_on/down_the_line) this mode doesn't have, the same missing piece Sprint's own
 * cameraAngle warning step exists to fill for its mode.
 *
 * Calibration is required (see AvJumpTrackerDialog's own comment on why Vision's
 * worldLandmarks-slot pixel values need it, unlike ARKit/MediaPipe) -- no number is better than
 * a wrong one. Camera/recording/analysis plumbing comes from useAvBodyTracking, shared with
 * every other AV tracker dialog. */

// One entry per detected throw within the recording (see detectThrowReps in pose-tracking.ts) --
// "if i do 10 reps, it only shows one average m/s not 10 averages, which is wrong." Each entry's
// own trust reflects how well that ONE throw's ball-tracked and wrist-proxy signals agreed, same
// blendSpeedEstimates reasoning as the set-level trust below, just per rep instead of once.
export type MedballRepBreakdownEntry = {
  repNumber: number;
  peakSpeedMps: number;
  trust: SetTrustScore;
  // The sensor's axis and the two witnesses before the blend -- see medBallRepBreakdownEntrySchema.
  peakHorizontalSpeedMps?: number | null;
  ballSpeedMps?: number | null;
  wristSpeedMps?: number | null;
};

export type MedballSetMetrics = {
  // Hardest throw of the set -- max(repBreakdown[].peakSpeedMps), kept for whatever still reads
  // this as the one headline number (PRs, the exercise history chart).
  peakSpeedMps: number | null;
  releaseHeightCm: number | null;
  trust: SetTrustScore | null;
  repBreakdown: MedballRepBreakdownEntry[];
  captureDeviceInfo: CaptureDeviceInfo | null;
  trackingDiagnostics?: TrackingDiagnostics | null;
};

const EMPTY_MEDBALL_METRICS: MedballSetMetrics = {
  peakSpeedMps: null,
  releaseHeightCm: null,
  trust: null,
  repBreakdown: [],
  captureDeviceInfo: null,
};

// Elite med ball release velocities run well below a thrown baseball's (med balls are heavy --
// typically 2-10kg -- unlike a 0.14kg baseball), so this ceiling sits generously above even a
// hard rotational throw or overhead slam: same "well above even an elite real effort" margin
// mechanics-tracking.ts's own MAX_PLAUSIBLE_WRIST_SPEED_MPS uses, just for the ball's own
// tracked speed (which can genuinely run a bit above wrist speed, unlike that constant) rather
// than the wrist. Untuned against real footage (this sandbox has no camera to test against).
const MAX_PLAUSIBLE_BALL_SPEED_MPS = 25;
// Below this many confident implement samples, there isn't enough of a tracked trace to trust a
// frame-to-frame speed reading from it at all -- falls back to the wrist-speed proxy instead of
// reporting a number computed from two or three lucky frames.
const MIN_BALL_SPEED_SAMPLES = 4;


type OnCaptureFn = (metrics: MedballSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null) => void;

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
const MEDBALL_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 12 } as const;

export function AvMedballTrackerDialog({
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** WHICH FILMABLE THING THIS IS, so the take can resolve its own numbers
   *  (shared/camera-tunables-by-lift.ts). Optional, and the fallback is honest rather than
   *  convenient: an unnamed take resolves this tracker's shared record, which is what this
   *  dialog read for its whole life before 2026-10-20, so a caller that forgets the prop loses
   *  the separation and nothing else. */
  exerciseName?: string | null;
  heightIn?: number | null;
  recordVideo?: boolean;
  /** The active MovementProfile for this capture mode, when an admin has applied one --
   * see shared/schema.ts's movementProfiles. Null/undefined, and every null field on it,
   * mean "use this file's own default", so a profile can tune one threshold without
   * restating the rest. */
  movementProfile?: MovementProfile | null;
  onCapture: (metrics: MedballSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null, forSetNumber?: number) => void;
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
    cameraTunablesFor(exerciseName, null, TRACKER_FOR_TRACKING_LEVEL.med_ball ?? "med_ball"),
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
    const emptyMetrics: MedballSetMetrics = { ...EMPTY_MEDBALL_METRICS, captureDeviceInfo, trackingDiagnostics };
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
        onOpenChange(false);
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
        onOpenChange(false);
      } finally {
        setSaving(false);
      }
    } else {
      toast.error(t(message));
      // Same reasoning as the catch above, for the no-video case: a refused take with no clip
      // to upload still produced a diagnostics record, and dropping it here left the set looking
      // as though the camera had never run. This branch only ever toasted.
      onCapture(emptyMetrics);
      onOpenChange(false);
    }
  }

  async function stopTracking() {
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
      trackingMode: "med_ball",
      onBlobReady: recordVideo
        ? (blob) => {
            setSaving(true);
            setUploadProgress(0);
            const filename = videoFilenameForBlob(blob, "form-check");
            uploadPromise = uploadOrQueueVideo(blob, filename, videoContext ?? { label: "Med Ball" }, setUploadProgress);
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
        { ...EMPTY_MEDBALL_METRICS, trackingDiagnostics: analysisFailedDiagnostics(lastAnalysisFailure(), declareObjectSystem("av_medball")) },
        salvagedVideoUrl,
      );
      setSaving(false);
      onOpenChange(false);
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
        onCapture({ ...EMPTY_MEDBALL_METRICS, trackingDiagnostics: analysisFailedDiagnostics(failure, declareObjectSystem("av_medball")) }, videoUrl, result.skeletonFrames);
        setSaving(false);
      },
    });
  }

  // Frame-to-frame speed across an implement's own confident trace -- same robust-percentile
  // shape as mechanics-tracking.ts's own wristSpeeds computation, just against a tracked ball
  // position instead of a wrist landmark. Also returns the average confidence of the points that
  // actually fed the speed reading, for blendSpeedEstimates to weigh this signal against the
  // wrist-proxy signal by -- not a new measurement, just carrying through what
  // AvImplementTracker already reported per point instead of discarding it once used for the
  // filter above.
  function peakImplementSpeed(
    points: { t: number; x: number; y: number; confidence: number }[],
  ): { speedMps: number; confidence: number } | null {
    const confident = points.filter((p) => p.confidence >= MIN_TRACKING_CONFIDENCE);
    if (confident.length < MIN_BALL_SPEED_SAMPLES) return null;
    const speeds: number[] = [];
    for (let i = 1; i < confident.length; i++) {
      const a = confident[i - 1];
      const b = confident[i];
      const dtSeconds = (b.t - a.t) / 1000;
      if (dtSeconds <= 0) continue;
      speeds.push(Math.hypot(b.x - a.x, b.y - a.y) / dtSeconds);
    }
    if (speeds.length < MIN_BALL_SPEED_SAMPLES) return null;
    const plausible = speeds.filter(
      (v) => v <= (movementProfile?.maxPlausibleSpeedMps ?? MAX_PLAUSIBLE_BALL_SPEED_MPS),
    );
    const pool = plausible.length > 0 ? plausible : speeds;
    const speedMps = Math.round(percentile(pool, 0.95) * 100) / 100;
    const confidence = confident.reduce((a, p) => a + p.confidence, 0) / confident.length;
    return { speedMps, confidence };
  }

  // The ball's speed along the image's horizontal only, same pool and percentile as
  // peakImplementSpeed. This is what a linear transducer on a box with its tether pulled out
  // horizontally measures (the OVR beside a med-ball throw, 2026-10-01), so it is the number that
  // comparison is made against; the in-plane speed above is still the one reported. Image-x is
  // the room's horizontal only to the extent the phone is level, and recording.cameraRollDeg
  // says how level it was.
  function peakImplementHorizontalSpeed(
    points: { t: number; x: number; y: number; confidence: number }[],
  ): number | null {
    const confident = points.filter((p) => p.confidence >= MIN_TRACKING_CONFIDENCE);
    if (confident.length < MIN_BALL_SPEED_SAMPLES) return null;
    const speeds: number[] = [];
    for (let i = 1; i < confident.length; i++) {
      const dtSeconds = (confident[i].t - confident[i - 1].t) / 1000;
      if (dtSeconds <= 0) continue;
      speeds.push(Math.abs(confident[i].x - confident[i - 1].x) / dtSeconds);
    }
    if (speeds.length < MIN_BALL_SPEED_SAMPLES) return null;
    const plausible = speeds.filter(
      (v) => v <= (movementProfile?.maxPlausibleSpeedMps ?? MAX_PLAUSIBLE_BALL_SPEED_MPS),
    );
    return Math.round(percentile(plausible.length > 0 ? plausible : speeds, 0.95) * 100) / 100;
  }

  // Frame-to-frame ball speed across the WHOLE clip, unaggregated -- feeds detectThrowReps
  // (which needs to see where speed rises and falls to find rep boundaries in the first place),
  // distinct from peakImplementSpeed above (which collapses an already-known window into one
  // number). Same confidence gate as peakImplementSpeed, for the same reason: an unconfident
  // point's implied "speed" against its neighbor is often just tracking noise, and letting that
  // noise into the boundary-detection trace risks carving out a phantom rep around it.
  function implementSpeedTrace(
    points: { t: number; x: number; y: number; confidence: number }[],
  ): { t: number; speed: number }[] {
    const confident = points.filter((p) => p.confidence >= MIN_TRACKING_CONFIDENCE);
    const samples: { t: number; speed: number }[] = [];
    for (let i = 1; i < confident.length; i++) {
      const a = confident[i - 1];
      const b = confident[i];
      const dtSeconds = (b.t - a.t) / 1000;
      if (dtSeconds <= 0) continue;
      samples.push({ t: b.t, speed: Math.hypot(b.x - a.x, b.y - a.y) / dtSeconds });
    }
    return samples;
  }

  async function finishWithRecording(
    blob: Blob,
    rawFrames: NativePoseFrame[],
    skeletonFrames: PoseFrame[],
    captureDeviceInfo: CaptureDeviceInfo,
    // THIS DIALOG RUNS THE IMPLEMENT DETECTOR (trackingMode "med_ball"), SO IT HAS LOCK
    // TELEMETRY TO REPORT -- and this parameter used to narrow it away. The caller passes the
    // whole AvAnalysisResult; typing it as three counters meant every med-ball take's
    // objectLock/objectLockSecondary was dropped between the bridge and the insert, silently,
    // because the schema fields are optional. A guard that cannot be shown to have fired is a
    // guard nobody can tune -- and a ball is exactly the class where a re-classify correction
    // mid-clip is likeliest. Same forwarding as av-bar-tracker-dialog.tsx.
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
    // everything needs its own place." The tracker is named through the mapping rather than a
    // literal because `cameraTunablesFor` DEFAULTS to the bar, and a thrown ball handed the bar's
    // 3 m/s frame ceiling is Scott's own example of what must never happen.
    //
    // It moves no number: every field resolves to what this file read before, the stale 0.05
    // height-ruler uncertainty included -- that one is copied into GATES_BY_TRACKER at its
    // current value rather than corrected, because correcting it is a number moving and needs a
    // paired take behind it. See `heightRulerUncertainty` there for what went wrong and when.
    const liftTunables = cameraTunablesFor(exerciseName, null, TRACKER_FOR_TRACKING_LEVEL.med_ball ?? "med_ball");
    const t = liftTunables.values;
    const bodyFallbacks = bodyScaleFallbacks(rawFrames, calibrationInput, heightIn, undefined, {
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
      // A standing throw sets up tall; a seated or kneeling one never does and keeps the feet rule.
      standsUpright: postureAllowsHeightCalibration(postureForExercise(exerciseName)),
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
          objectSystem: declareObjectSystem("av_medball"),
          outcome: "empty_calibration_failed",
          message,
          rawFrames,
          trackingMode: "med_ball",
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor: null, ...scaleDiagnostics, ...calibrationFrames },
        }),
        uploadPromise,
      );
      return;
    }

    const frames: MechanicsFrame[] = [];
    const leftBallPoints: { t: number; x: number; y: number; confidence: number }[] = [];
    const rightBallPoints: { t: number; x: number; y: number; confidence: number }[] = [];
    // Resolves this file's own previously-deferred question (see the header comment on
    // av-bar-tracker-dialog.tsx's fuseSide -- "a one-handed throw needs its own separate review
    // of whether the same nudge applies"): yes, for the identical reason -- a real hand detected
    // right where Pose predicted the wrist is independent corroboration against a ghost-skeleton
    // misread, regardless of what (if anything) that hand happens to be gripping. Computed per
    // side per frame here (throwingSide isn't known until after this whole loop runs), keyed by
    // t so blendedSpeedForWindow below can look up whichever side it ends up needing.
    const gripConfirmedByT = new Map<number, { left: boolean; right: boolean }>();
    for (const f of rawFrames) {
      const t = f.timestamp * 1000;
      // Phase B: real depth when this frame has it -- see av-bar-tracker-dialog.tsx's own
      // identical comment for the full reasoning.
      // Deliberately NOT `body3DLm ?? ...` any more. The 3D bridge returns metres relative to the
      // hip, the 2D one returns absolute image space, and the native plugin only produces 3D on
      // every third frame -- so mixing them per frame put a sawtooth into the trace at a third of
      // the frame rate. See visionBody3DToWorldLandmarks' own comment for the full reasoning and
      // for what recovering the depth properly would take.
      const worldLm = scaleWorldLandmarks(visionJointsToWorldLandmarks(f), scaleFactor);
      frames.push({ t, worldLandmarks: worldLm });

      const scalePoint = (raw: ImplementPoint | null) =>
        raw ? { t, x: raw.x * scaleFactor, y: raw.y * scaleFactor, confidence: raw.confidence } : null;
      const left = scalePoint(visionImplementToPoint(f.leftImplement, f));
      const right = scalePoint(visionImplementToPoint(f.rightImplement, f));
      if (left) leftBallPoints.push(left);
      if (right) rightBallPoints.push(right);

      const leftWristJoint = f.joints.find((j) => j.name === "leftWrist");
      const rightWristJoint = f.joints.find((j) => j.name === "rightWrist");
      gripConfirmedByT.set(t, {
        left: leftWristJoint ? visionRefineGripSeed(f, leftWristJoint.x, leftWristJoint.y) != null : false,
        right: rightWristJoint ? visionRefineGripSeed(f, rightWristJoint.x, rightWristJoint.y) != null : false,
      });
    }

    // Whichever hand the tracker actually followed the ball with, for however this athlete
    // held/released it (one hand, or two until release) -- same "pick whichever side moved
    // more" reasoning mechanics-tracking.ts's own throwingSide detection already uses for the
    // wrist, applied here to the ball trace instead, and reused below as the wrist-confidence
    // side too (the ball and the throwing wrist are the same hand until release).
    const leftConfidentCount = leftBallPoints.filter((p) => p.confidence >= MIN_TRACKING_CONFIDENCE).length;
    const rightConfidentCount = rightBallPoints.filter((p) => p.confidence >= MIN_TRACKING_CONFIDENCE).length;
    const throwingSide: "left" | "right" = rightConfidentCount > leftConfidentCount ? "right" : "left";
    const ballPoints = throwingSide === "right" ? rightBallPoints : leftBallPoints;

    const mechanicsResult = analyzeMechanics(frames, "throw");
    const releaseHeightCm = mechanicsResult.releaseHeightM != null ? Math.round(mechanicsResult.releaseHeightM * 100) : null;

    // Blends the two independent speed signals (ball trace, wrist proxy) over a single time
    // window -- the whole clip when called for the backward-compatible set-level number, one
    // detected throw's own [startT, endT] when called per rep below. Exactly the same signal
    // sources and blendSpeedEstimates call the pre-per-rep version of this dialog always made,
    // just parameterized by window instead of hardcoded to the full clip.
    function blendedSpeedForWindow(
      startT: number,
      endT: number,
    ): (BlendedSpeedResult & { horizontalMps: number | null; ballMps: number | null; wristMps: number | null }) | null {
      const windowBallPoints = ballPoints.filter((p) => p.t >= startT && p.t <= endT);
      const windowFrames = frames.filter((f) => f.t >= startT && f.t <= endT);
      const windowMechanics = startT === -Infinity && endT === Infinity ? mechanicsResult : analyzeMechanics(windowFrames, "throw");
      const ballSignal = peakImplementSpeed(windowBallPoints);
      // Same 1.25x-capped-at-1 grip-corroboration nudge av-bar-tracker-dialog.tsx's own
      // fuseSide applies to its wrist confidence -- see gripConfirmedByT's own comment above for
      // why this was previously left as a deferred question rather than assumed.
      const wristConfidenceSamples = windowFrames
        .map((f) => {
          const raw = wristConfidence(f.worldLandmarks, throwingSide);
          const confirmed = gripConfirmedByT.get(f.t)?.[throwingSide] ?? false;
          return confirmed ? Math.min(1, raw * 1.25) : raw;
        })
        .filter((c) => c > 0);
      const avgWristConfidence =
        wristConfidenceSamples.length > 0
          ? wristConfidenceSamples.reduce((a, c) => a + c, 0) / wristConfidenceSamples.length
          : 0;
      const wristSignal =
        windowMechanics.peakWristSpeedMps != null
          ? { speedMps: windowMechanics.peakWristSpeedMps, confidence: avgWristConfidence }
          : null;
      const blended = blendSpeedEstimates(
        ballSignal,
        wristSignal,
        "Ball wasn't confidently tracked for enough of this throw, speed estimated from wrist motion alone",
        "No wrist motion signal to cross-check against, speed from ball tracking alone",
      );
      if (!blended) return null;
      return {
        ...blended,
        horizontalMps: peakImplementHorizontalSpeed(windowBallPoints),
        ballMps: ballSignal?.speedMps ?? null,
        wristMps: wristSignal?.speedMps ?? null,
      };
    }

    // Each individual throw within this recording, not one blended number for the whole clip --
    // "if i do 10 reps, it only shows one average m/s not 10 averages, which is wrong." Segments
    // on the ball's own speed trace (detectThrowReps), then re-runs the exact same per-signal
    // blend the old single-number version used, once per detected window instead of once for
    // the whole clip. Falls back to treating the whole clip as one rep when detection finds no
    // clean above-floor stretch (a very short take where the throw never fully returns to
    // resting speed before the clip ends) -- same "no number is better than a wrong one" stance,
    // just choosing the widest reasonable window instead of reporting nothing.
    const repWindows = detectThrowReps(implementSpeedTrace(ballPoints));
    const windowsToProcess: { repNumber: number; startT: number; endT: number }[] =
      repWindows.length > 0 ? repWindows : [{ repNumber: 1, startT: -Infinity, endT: Infinity }];
    const repBreakdown: MedballRepBreakdownEntry[] = [];
    for (const w of windowsToProcess) {
      const blended = blendedSpeedForWindow(w.startT, w.endT);
      if (blended) {
        repBreakdown.push({
          repNumber: w.repNumber,
          peakSpeedMps: blended.speedMps,
          trust: blended.trust,
          peakHorizontalSpeedMps: blended.horizontalMps,
          ballSpeedMps: blended.ballMps,
          wristSpeedMps: blended.wristMps,
        });
      }
    }
    // Backward-compatible headline number -- the hardest throw of the set, same "best-of-set"
    // semantic medBallPeakSpeedMps already had before per-rep detection existed, now computed
    // from the max across real detected reps instead of one clip-wide blend.
    const bestRep = repBreakdown.reduce<(typeof repBreakdown)[number] | null>(
      (best, r) => (best == null || r.peakSpeedMps > best.peakSpeedMps ? r : best),
      null,
    );
    const peakSpeedMps = bestRep?.peakSpeedMps ?? null;
    const trust = bestRep?.trust ?? null;

    if (peakSpeedMps == null) {
      const message = "Couldn't get a clean read on this take. The clip is saved.";
      await saveEmptyAndWarn(
        blob,
        message,
        captureDeviceInfo,
        buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_medball"),
          outcome: "empty_no_clean_read",
          message,
          rawFrames,
          trackingMode: "med_ball",
          recording: recordingStats,
          objectLock: recordingStats.objectLock ?? null,
          objectLockSecondary: recordingStats.objectLockSecondary ?? null,
          calibration: { scaleFactor, ...scaleDiagnostics, ...calibrationFrames },
        }),
        uploadPromise,
      );
      return;
    }

    const metrics: MedballSetMetrics = {
      peakSpeedMps,
      releaseHeightCm,
      trust,
      repBreakdown,
      captureDeviceInfo,
      trackingDiagnostics: buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_medball"),
        outcome: "tracked",
        rawFrames,
        trackingMode: "med_ball",
        recording: recordingStats,
        objectLock: recordingStats.objectLock ?? null,
        objectLockSecondary: recordingStats.objectLockSecondary ?? null,
        calibration: { scaleFactor, ...scaleDiagnostics, ...calibrationFrames },
      }),
    };

    // Immediate feedback on what was actually seen -- "it should give the athletes some
    // information, how many reps the just did, average m/s of what they just did, for every
    // single rep." The set card (workout.tsx) shows the same numbers once this dialog closes,
    // but that's easy to miss scrolling past; this puts it in front of the athlete right away.
    toast.success(
      repBreakdown.length === 1
        ? translate("Throw: {peakSpeedMps} m/s", { peakSpeedMps: repBreakdown[0].peakSpeedMps })
        : translate("{length} throws detected: {value} m/s", { length: repBreakdown.length, value: repBreakdown.map((r) => r.peakSpeedMps).join(", ") }),
    );

    if (!recordVideo) {
      onCapture(metrics, undefined, null);
      onOpenChange(false);
      return;
    }

    // uploadPromise is always set here -- onBlobReady (stopTracking above) unconditionally
    // starts it whenever recordVideo is true, and the early return above already covers
    // !recordVideo. Falls back to a fresh upload rather than silently dropping the video if
    // that invariant is ever wrong.
    const inFlightUpload =
      uploadPromise ??
      uploadOrQueueVideo(blob, videoFilenameForBlob(blob, "form-check"), videoContext ?? { label: "Med Ball" }, setUploadProgress);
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
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : translate("Saved the set, but the clip failed to upload"));
      onCapture(metrics, undefined, skeletonFrames);
      onOpenChange(false);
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

            {(analyzing || saving) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
                <p className="text-sm text-white">
                  {analyzing
                    ? t("Analyzing recording, {analyzedFrames} frames processed…", { analyzedFrames })
                    : t("Saving your video… {percent}%", { percent: Math.round(uploadProgress * 100) })}
                </p>
                {analyzing && (
                  <Button variant="outline" size="sm" onClick={cancelAnalysis}>
                    <XCircle className="h-4 w-4" />
                    {t("Cancel")}
                  </Button>
                )}
              </div>
            )}

            {!recording && !analyzing && !saving && !heightIn && (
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
            {!recording && !analyzing && !saving && (
              <Button
                size="lg"
                onClick={() => {
                  setError(null);
                  startRecording({ trackingMode: "med_ball", lidarFloorScan: true, arbiterTunables, ...MEDBALL_SENSOR_STRIDES });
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
            {(analyzing || saving) && (
              <Button size="lg" variant="secondary" disabled>
                {analyzing ? t("Analyzing…") : t("Saving… {percent}%", { percent: Math.round(uploadProgress * 100) })}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
