import { analysisFailedDiagnostics } from "@/lib/tracking-diagnostics";
import type { MovementProfile } from "@shared/schema";
import { declareObjectSystem } from "@shared/capture-object-system";
import { logDebug } from "@/lib/debug-console";
import { type TrackingDiagnostics } from "@/lib/tracking-diagnostics";
import { measureTraceSampling } from "@/lib/trace-sampling";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/queryClient";
import {
  uploadOrQueueVideo,
  hasWarnedAboutQueueing,
  markWarnedAboutQueueing,
  type VideoRecordContext,
} from "@/lib/video-offline-store";
import { POSE_LANDMARKS, type PoseFrame } from "@/lib/pose-tracking";
import { type PoseFrame as NativePoseFrame, type CaptureDeviceInfo } from "@/lib/native-av-preview";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import {
  detectSprintCrossings,
  deriveSprintReferencePoint,
  MAX_PLAUSIBLE_SPRINT_SPEED_YARDS_PER_SEC,
  type SprintPoint,
  type SprintResult,
  type SprintCheckpoint,
} from "@/lib/sprint-tracking";
import { crossingTrustScore, asSingleRepTrust } from "@/lib/capture-trust";
import type { RepTrustScore } from "@/lib/bar-tracking";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { toast } from "sonner";
import { AlertTriangle, Play, Square, RotateCcw, Check, X, Flag, XCircle } from "lucide-react";
import { videoFilenameForBlob } from "@/lib/video-recording";

import { useT } from "@/i18n";
import { lidarFloorWitness, type LidarFloorCapture } from "@/lib/lidar-floor-witness";
import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { overwatchForRecord, recordDiagnostics } from "@/lib/take-record";
import { HEAD_HEIGHT_ERROR_M } from "@/lib/lidar-floor-ruler";
/** AVFoundation + Vision horizontal-load tracking (sled push/pull, loaded carry) -- the
 * "horizontal-linear" trajectory pattern's first built mode. Genuinely new; no ARKit
 * equivalent was ever built. See trackingLevelEnum's own comment in shared/schema.ts for why
 * this needs different math from bar_path/full's continuous vertical-position model: a sled
 * push or loaded carry is "cover a known distance," the exact problem sprint-tracking.ts
 * already solves for Skills, not an up-down rep to segment.
 *
 * Reuses sprint-tracking.ts's own checkpoint-crossing model completely unmodified --
 * deriveSprintReferencePoint (hip midpoint, screen-space) and detectSprintCrossings -- just
 * simplified to the single "two checkpoints, coach enters the real distance" mode (no
 * shuttle/3-cone presets, no camera-angle fault detection, since a straight-line loaded
 * traverse doesn't need either), and saved to workoutSetEntries's own horizontalLoad* fields
 * instead of skillSessionLogs. Record-first, analyze-later, same as every other AV dialog. */

type Step = "calibrate" | "capture" | "analyzing" | "manual" | "review";

export type HorizontalLoadSetMetrics = {
  elapsedSeconds: number;
  distanceYards: number;
  avgSpeedYardsPerSec: number;
  likelyGlitch: boolean;
  // ARC-1: horizontal_load recorded nothing about its own confidence until
  // now. A single-entry RepTrustScore[] rather than a mode-specific column
  // -- a carry is one effort, and workoutSetEntries.trustScores is the
  // confidence field the server's resolveTrustScorePct already normalizes
  // into trust_score_pct. See capture-trust.ts's asSingleRepTrust.
  trustScores?: RepTrustScore[] | null;
  captureDeviceInfo?: CaptureDeviceInfo | null;
  // A sled or a carry wrote NO trackingDiagnostics at all until 2026-10-07 -- no sampling, and
  // no statement of what its object system was. See shared/capture-object-system.ts: this mode
  // has none, and saying so is the whole point (Rule #5).
  trackingDiagnostics?: TrackingDiagnostics | null;
};

const CHECKPOINT_COLOR = "#facc15";
const MAX_RECORDING_MS = 30000;

function drawCheckpoints(ctx: CanvasRenderingContext2D, checkpointXs: number[], width: number, height: number) {
  ctx.strokeStyle = CHECKPOINT_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  for (const x of checkpointXs) {
    ctx.beginPath();
    ctx.moveTo(x * width, 0);
    ctx.lineTo(x * width, height);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

// Same normalized-screen-space hip landmarks adapter every AV dialog needing
// deriveSprintReferencePoint builds locally (see av-sprint-tracker-dialog.tsx's own
// sparseHipLandmarksFromVisionFrame) -- Vision's raw joint x/y are already normalized
// screen-space, just needing the bottom-left-to-top-left Y-flip this app's `landmarks` slot
// assumes.
function sparseHipLandmarksFromVisionFrame(frame: NativePoseFrame): NormalizedLandmark[] {
  const landmarks: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const leftHip = frame.joints.find((j) => j.name === "leftHip");
  const rightHip = frame.joints.find((j) => j.name === "rightHip");
  if (leftHip) {
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: leftHip.x, y: 1 - leftHip.y, z: 0, visibility: leftHip.confidence };
  }
  if (rightHip) {
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: rightHip.x, y: 1 - rightHip.y, z: 0, visibility: rightHip.confidence };
  }
  return landmarks;
}

function buildManualResult(
  startTime: number,
  finishTime: number,
  distanceYards: number,
  coverage: { totalFrames: number; framesWithReferencePoint: number },
  maxPlausibleSpeedYardsPerSec = MAX_PLAUSIBLE_SPRINT_SPEED_YARDS_PER_SEC,
): HorizontalLoadSetMetrics | null {
  const elapsedSeconds = Math.round((finishTime - startTime) * 1000) / 1000;
  if (elapsedSeconds <= 0 || distanceYards <= 0) return null;
  const avgSpeedYardsPerSec = Math.round((distanceYards / elapsedSeconds) * 100) / 100;
  const likelyGlitch = avgSpeedYardsPerSec > maxPlausibleSpeedYardsPerSec;
  return {
    elapsedSeconds,
    distanceYards,
    avgSpeedYardsPerSec,
    likelyGlitch,
    trustScores: asSingleRepTrust(
      crossingTrustScore({
        likelyGlitch,
        totalFrames: coverage.totalFrames,
        framesWithReferencePoint: coverage.framesWithReferencePoint,
        // Marked by eye on the clip, not interpolated between two frames --
        // no frame-gap bound to report, see crossingTrustScore's own comment.
        crossingFrameGapsMs: [],
        totalElapsedSeconds: elapsedSeconds,
        manuallyTimed: true,
      }),
    ),
  };
}

function fromSprintResult(
  result: SprintResult,
  coverage: { totalFrames: number; framesWithReferencePoint: number },
): HorizontalLoadSetMetrics {
  return {
    elapsedSeconds: result.totalElapsedSeconds,
    distanceYards: result.totalDistanceYards,
    avgSpeedYardsPerSec: result.avgSpeedYardsPerSec,
    likelyGlitch: result.likelyGlitch,
    trustScores: asSingleRepTrust(
      crossingTrustScore({
        likelyGlitch: result.likelyGlitch,
        totalFrames: coverage.totalFrames,
        framesWithReferencePoint: coverage.framesWithReferencePoint,
        crossingFrameGapsMs: result.crossingFrameGapsMs,
        totalElapsedSeconds: result.totalElapsedSeconds,
      }),
    ),
  };
}

/* THE SENSOR STRIDES, SET ON PURPOSE RATHER THAN INHERITED.
 *
 * Audit 2026-10-05 against Rule #5 (Scott: "every camera we have in this app should follow our
 * rule, and have 3d"). This tracker passed no strides, so the native defaults applied -- the 3D
 * pose every 9th frame and HAND POSE ON EVERY FRAME. That is the most expensive setting the
 * plugin offers, arrived at by omission, on a tracker that reads neither sensor densely.
 *
 * Rule #3: these THIN, they switch nothing off. The 3D pose stays on at about once a second
 * (120 raw frames at 120fps) so the mode has a metre-measured witness at all, and
 * body3DPhaseOffset keeps it off the same frame as the hand pose. Hand pose is thinner here than
 * on the barbell trackers (24, not 12) because no number in this mode is read off the fingers;
 * it is kept because a sensor that is present can be read later and one that is absent cannot. */
const HORIZONTAL_LOAD_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 24 } as const;

export function AvHorizontalLoadTrackerDialog({
  open,
  onOpenChange,
  recordVideo,
  movementProfile,
  onCapture,
  videoContext,
  heightIn,
  exerciseName,
}: {
  /** The exercise filmed, so this take reads its own record (a Sled Push and a Farmer Carry are
   *  separate). Optional: an older caller resolves the unnamed record, which holds the same values. */
  exerciseName?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recordVideo?: boolean;
  /** The active MovementProfile for this capture mode, when an admin has applied one --
   * see shared/schema.ts's movementProfiles. Null/undefined, and every null field on it,
   * mean "use this file's own default", so a profile can tune one threshold without
   * restating the rest. */
  movementProfile?: MovementProfile | null;
  /** `diagnostics` is set only when `metrics` is null: the reason a filmed take has no numbers. */
  onCapture: (
    metrics: HorizontalLoadSetMetrics | null,
    videoUrl?: string,
    skeletonFrames?: PoseFrame[] | null,
    diagnostics?: TrackingDiagnostics | null,
  ) => void;
  videoContext?: VideoRecordContext;
  /** The athlete's height, for the LiDAR record's head anchor. Recorded only: a sled push computes no scale. */
  heightIn?: number | null;
}) {
  const t = useT();
  // THIS EXERCISE'S OWN NUMBERS (2026-12-11): the speed gate and overwatch's settings, resolved by
  // the exercise's exact name. Every record holds the shared values today, so nothing changes.
  const liftRecord = cameraTunablesFor(exerciseName, null, TRACKER_FOR_TRACKING_LEVEL.horizontal_load ?? "horizontal_load");
  const { arbiterTunables } = overwatchForRecord(liftRecord);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const manualVideoRef = useRef<HTMLVideoElement>(null);
  const checkpointsRef = useRef<number[]>([]);
  const pointsRef = useRef<SprintPoint[]>([]);
  // How many analyzed frames the recording produced in total, against how many of them
  // actually yielded a hip-midpoint reference point -- a run tracked in a third of its frames
  // still crosses every checkpoint, just far less precisely. Feeds crossingTrustScore (ARC-1).
  const frameCoverageRef = useRef({ totalFrames: 0, framesWithReferencePoint: 0 });
  const stepRef = useRef<Step>("calibrate");
  const recordedBlobRef = useRef<Blob | null>(null);
  // Set by stopCaptureAndAnalyze's onBlobReady the instant the recording exists, well before
  // Vision analysis (let alone the review step) finishes -- see use-av-body-tracking.ts's own
  // onBlobReady comment. saveMutation just awaits this same in-flight upload instead of
  // starting a fresh one once the coach taps Save, so the two run concurrently rather than the
  // upload only starting after analysis (and the whole review/manual-marking step) is done.
  const uploadPromiseRef = useRef<Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null>(null);
  // Set once per capture (stopCaptureAndAnalyze), read by finishWithResult -- the manual
  // start/finish fallback re-scrubs the SAME already-recorded clip rather than capturing again,
  // so it has no fresh captureDeviceInfo of its own to attach; both paths funnel through
  // finishWithResult, so stashing it here once covers both.
  const captureDeviceInfoRef = useRef<CaptureDeviceInfo | null>(null);
  // See workoutSetEntries.skeletonFrames' own comment in shared/schema.ts -- carried the same
  // way captureDeviceInfoRef is (set once analysis finishes, read back much later at saveMutation,
  // since this dialog's manual-scrub fallback means onCapture doesn't fire right after analysis
  // the way every other AV dialog's does).
  const skeletonFramesRef = useRef<PoseFrame[] | null>(null);
  // THE FOURTH CAMERA SYSTEM (2026-11-29): what the LiDAR floor scan read on this take, held for
  // the save, which happens later. See lidar-floor-witness.ts.
  const lidarFloorRef = useRef<ReturnType<ReturnType<typeof lidarFloorWitness>["record"]> | null>(null);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualStartRef = useRef<number | null>(null);

  const [step, setStepState] = useState<Step>("calibrate");
  /* A FAILED READ RETURNS TO THE SETUP STEP, AND THE SETUP STEP PRESCRIBES A VIEW. Arriving on
   * "calibrate" straight off a take the pipeline could not read turns "Make sure the whole
   * distance being covered will be in frame" from a setup note into a verdict naming the
   * athlete's framing as the fault -- the shape Rule #1's 2026-09-29 clause bans, reached by a
   * route no scan was looking at. The banner stays what it is for setup; a failed take gets a
   * sentence that states the fact and prescribes nothing. */
  const [readFailed, setReadFailed] = useState(false);
  function changeStep(next: Step) {
    stepRef.current = next;
    setStepState(next);
  }
  const [checkpointCount, setCheckpointCount] = useState(0);
  const [distanceYards, setDistanceYards] = useState("20");
  const [result, setResult] = useState<HorizontalLoadSetMetrics | null>(null);
  const [saving, setSaving] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [manualStartTime, setManualStartTime] = useState<number | null>(null);

  const {
    containerRef,
    supported,
    supportError,
    cameraPermission,
    error,
    setError,
    diagLog,
    recording,
    analyzedFrames,
    startRecording,
    cancelRecording,
    stopRecordingAndAnalyze,
    lastAnalysisFailure,
    cancelAnalysis,
  } = useAvBodyTracking(open && (step === "calibrate" || step === "capture"));

  useEffect(() => {
    if (!open) return;
    changeStep("calibrate");
    setError(null);
    setResult(null);
    checkpointsRef.current = [];
    setCheckpointCount(0);
    setDistanceYards("20");
    pointsRef.current = [];
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    recordedBlobRef.current = null;
    uploadPromiseRef.current = null;
    manualStartRef.current = null;
    setManualStartTime(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    redrawCheckpointOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, checkpointCount]);

  useEffect(() => {
    return () => {
      if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    };
  }, []);

  function redrawCheckpointOverlay() {
    const canvas = overlayCanvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (step === "calibrate" || step === "capture") {
      drawCheckpoints(ctx, checkpointsRef.current, canvas.width, canvas.height);
    }
  }

  function handleOverlayClick(e: React.MouseEvent<HTMLCanvasElement>) {
    if (step !== "calibrate" || checkpointsRef.current.length >= 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const normalizedX = (e.clientX - rect.left) / rect.width;
    checkpointsRef.current = [...checkpointsRef.current, normalizedX];
    setCheckpointCount(checkpointsRef.current.length);
  }

  function resetCheckpoints() {
    checkpointsRef.current = [];
    setCheckpointCount(0);
  }

  function buildCheckpoints(): SprintCheckpoint[] | null {
    const taps = checkpointsRef.current;
    if (taps.length < 2) return null;
    const distanceNum = Number(distanceYards) || 0;
    if (distanceNum <= 0) return null;
    return [{ x: taps[0] }, { x: taps[1], segmentDistanceYards: distanceNum }];
  }

  function startCapture() {
    changeStep("capture");
    startRecording({ lidarFloorScan: true, arbiterTunables, ...HORIZONTAL_LOAD_SENSOR_STRIDES });
    recordingTimeoutRef.current = setTimeout(() => {
      if (stepRef.current === "capture") void stopCaptureAndAnalyze();
    }, MAX_RECORDING_MS);
  }

  function cancelCapture() {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    void cancelRecording();
    changeStep("calibrate");
  }

  async function stopCaptureAndAnalyze() {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    changeStep("analyzing");
    uploadPromiseRef.current = null;
    const captured = await stopRecordingAndAnalyze({
      liftName: exerciseName ?? undefined,
      arbiterTunables,
      onBlobReady: recordVideo
        ? (blob) => {
            setSaving(true);
            setUploadProgress(0);
            const filename = videoFilenameForBlob(blob, "form-check");
            uploadPromiseRef.current = uploadOrQueueVideo(blob, filename, videoContext ?? { label: "Sled/Carry" }, setUploadProgress);
          }
        : undefined,
    });
    if (!captured) {
      // Analysis failed or was cancelled, but the upload above (if it started) doesn't know or
      // care -- it never depended on analysis succeeding. Left alone it would still finish in
      // the background with no set to attach it to, so wait for it and hand it over anyway --
      // same "the clip is worth keeping even without numbers" reasoning as every other
      // onBlobReady dialog's own failure branch.
      //
      // Cast (not just read directly) before narrowing -- uploadPromiseRef.current is only
      // ever reassigned inside the onBlobReady closure above, and TypeScript's control-flow
      // analysis doesn't trace into closures: outside one, it treats a closure-only-assigned
      // ref field as having stayed at its initializer (null) forever, no matter the declared
      // type, which narrows the truthy branch below to `never` without this cast overriding it
      // (see av-jump-tracker-dialog.tsx's own stopTracking for the same quirk on a plain `let`).
      const inFlightUpload = uploadPromiseRef.current as Promise<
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
        null,
        salvagedVideoUrl,
        null,
        analysisFailedDiagnostics(lastAnalysisFailure(), declareObjectSystem("av_horizontal_load")),
      );
      setSaving(false);
      onOpenChange(false);
      setReadFailed(true);
      changeStep("calibrate");
      return;
    }
    captureDeviceInfoRef.current = captured.captureDeviceInfo;
    skeletonFramesRef.current = captured.skeletonFrames;
    finishCapture(captured.blob, captured.rawFrames, { recording: captured.recordingStats, activeFormat: captured.captureDeviceInfo.activeFormat });
  }

  function finishCapture(
    blob: Blob,
    rawFrames: NativePoseFrame[],
    capture?: { recording: LidarFloorCapture; activeFormat: string | null | undefined },
  ) {
    // THE FOURTH CAMERA SYSTEM (2026-11-29). This tracker times a crossing between tapped lines
    // and computes no scale, so LiDAR has no vote to join here. What it read is RECORDED: the
    // lens height above the floor and the athlete's distance from the lens, for the report.
    lidarFloorRef.current = capture
      ? lidarFloorWitness({ recording: capture.recording, activeFormat: capture.activeFormat, frames: rawFrames, heightIn, standsUpright: true, headHeightErrorM: HEAD_HEIGHT_ERROR_M.leaning }).record()
      : null;
    recordedBlobRef.current = blob;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(URL.createObjectURL(blob));

    pointsRef.current = [];
    for (const frame of rawFrames) {
      const elapsedMs = frame.timestamp * 1000;
      const hipLandmarks = sparseHipLandmarksFromVisionFrame(frame);
      const ref = deriveSprintReferencePoint(hipLandmarks);
      if (ref) pointsRef.current.push({ t: elapsedMs, x: ref.x });
    }
    frameCoverageRef.current = {
      totalFrames: rawFrames.length,
      framesWithReferencePoint: pointsRef.current.length,
    };

    const checkpoints = buildCheckpoints();
    const crossing = checkpoints ? detectSprintCrossings(pointsRef.current, { checkpoints }, liftRecord.values.maxPlausibleSprintSpeedYps) : null;
    if (crossing) {
      finishWithResult(fromSprintResult(crossing, frameCoverageRef.current));
    } else {
      manualStartRef.current = null;
      setManualStartTime(null);
      changeStep("manual");
    }
  }

  function finishWithResult(metrics: HorizontalLoadSetMetrics) {
    changeStep("review");
    setResult({
      ...metrics,
      captureDeviceInfo: captureDeviceInfoRef.current,
      trackingDiagnostics: {
        outcome: "tracked",
        sampling: measureTraceSampling(
          (skeletonFramesRef.current ?? []).map((f) => ({ t: f.t })),
        ),
        objectSystem: declareObjectSystem("av_horizontal_load"),
        // The record this exercise read and the overwatch settings it was handed, on every take.
        calibration: { scaleFactor: null, ...(lidarFloorRef.current ? { lidarFloor: lidarFloorRef.current } : {}), ...recordDiagnostics(liftRecord) },
      } as unknown as TrackingDiagnostics,
    });
  }

  function markManualStart() {
    const t = manualVideoRef.current?.currentTime;
    if (t == null) return;
    manualStartRef.current = t;
    setManualStartTime(t);
  }

  function markManualFinish() {
    const finishTime = manualVideoRef.current?.currentTime;
    const startTime = manualStartRef.current;
    if (finishTime == null || startTime == null) return;
    const distanceNum = Number(distanceYards) || 0;
    const manualResult = buildManualResult(
      startTime,
      finishTime,
      distanceNum,
      frameCoverageRef.current,
      movementProfile?.maxPlausibleSprintSpeedYardsPerSec ?? liftRecord.values.maxPlausibleSprintSpeedYps,
    );
    if (!manualResult) {
      toast.error(t("Finish must be after start (and distance must be set), scrub back and try again"));
      return;
    }
    finishWithResult(manualResult);
  }

  function retry() {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    recordedBlobRef.current = null;
    // Deliberately not awaited/cancelled -- the take being discarded may already have an
    // upload in flight from onBlobReady. Letting it finish in the background and just
    // dropping the reference is the same tradeoff already accepted elsewhere in this pipeline
    // (see stopCaptureAndAnalyze's own failure-salvage branch for why that one instead awaits
    // and attaches it -- there's no "set" here to attach an orphaned retry-take's video to).
    uploadPromiseRef.current = null;
    resetCheckpoints();
    setResult(null);
    setError(null);
    manualStartRef.current = null;
    setManualStartTime(null);
    changeStep("calibrate");
  }

  const [uploadProgress, setUploadProgress] = useState(0);

  async function saveMutation() {
    if (!result) return;
    setSaving(true);
    try {
      let uploadedVideoUrl: string | undefined;
      if (recordVideo && recordedBlobRef.current) {
        // uploadPromiseRef.current is always set here -- onBlobReady (stopCaptureAndAnalyze
        // above) unconditionally starts it whenever recordVideo is true. Falls back to a fresh
        // upload rather than silently dropping the video if that invariant is ever wrong.
        const inFlightUpload =
          uploadPromiseRef.current ??
          uploadOrQueueVideo(
            recordedBlobRef.current,
            videoFilenameForBlob(recordedBlobRef.current, "form-check"),
            videoContext ?? { label: "Sled/Carry" },
            setUploadProgress,
          );
        const uploadResult = await inFlightUpload;
        if (uploadResult.status === "queued") {
          if (!hasWarnedAboutQueueing()) {
            markWarnedAboutQueueing();
            toast.info(
              t("No Wi-Fi, this video is saved on your device and will upload automatically once you're connected. You can also upload it manually anytime from the Video Bank, even over cellular."),
              { duration: 10000 },
            );
          }
        } else {
          uploadedVideoUrl = uploadResult.url;
        }
      }
      onCapture(result, uploadedVideoUrl, skeletonFramesRef.current);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("Saved the set, but the clip failed to upload"));
      onCapture(result, undefined, skeletonFramesRef.current);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  const showsCamera = step === "calibrate" || step === "capture";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName={showsCamera ? "bg-transparent backdrop-blur-none" : undefined}
        className={
          showsCamera
            ? "inset-0 top-0 left-0 h-screen w-screen max-w-none max-h-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 bg-transparent backdrop-blur-none p-0 overflow-hidden [&>button]:hidden"
            : "max-w-lg"
        }
      >
        {showsCamera && (
          <div className="relative h-full w-full">
            <div ref={containerRef} className="absolute inset-0" style={{ background: "transparent" }}>
              <AvCameraChrome containerRef={containerRef} active={showsCamera} />
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => onOpenChange(false)}
                className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
              >
                <X className="h-5 w-5" />
              </button>

              <canvas
                ref={overlayCanvasRef}
                onClick={handleOverlayClick}
                className={`absolute inset-0 h-full w-full ${step === "calibrate" ? "cursor-crosshair" : ""}`}
              />

              {recording && (
                <div className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-sm font-bold text-teal-400 backdrop-blur-sm">
                  {t("Recording")}
                </div>
              )}

              {/* framing-exempt: SETUP guidance, shown on the calibrate step before any
                  recording exists. Rule #1 bans prescribing a view AFTER a take and explicitly
                  allows describing one before. The `!readFailed` half is what keeps it that
                  way: a failed analysis returns to this very step, so without it this sentence
                  becomes a post-take verdict blaming the athlete's framing. */}
              {step === "calibrate" && !readFailed && (
                <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-md bg-black/60 px-3 py-2 text-center text-sm text-white backdrop-blur-sm">
                  {t("Make sure the whole distance being covered will be in frame.")}
                </div>
              )}

              {step === "calibrate" && readFailed && (
                <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-md bg-black/60 px-3 py-2 text-center text-sm text-white backdrop-blur-sm">
                  {t("Couldn't get a clean read on that one. Record it again whenever you're ready.")}
                </div>
              )}

              {error && (
                <div className="absolute inset-x-4 bottom-24 flex items-center gap-2 rounded-md bg-destructive/90 px-3 py-2 text-sm text-white">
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

            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
              {step === "calibrate" && (
                <>
                  <p className="text-center text-sm text-white">
                    {t("Tap the screen where the")} <strong>{t("start line")}</strong> {t("is, then where the")}{" "}
                    <strong>{t("finish line")}</strong> {t("is ({checkpointCount}/2 marked).", { checkpointCount })}</p>
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1.5">
                      <Label className="text-white">{t("Distance (yards)")}</Label>
                      <Input type="number" value={distanceYards} onChange={(e) => setDistanceYards(e.target.value)} />
                    </div>
                    <Button variant="outline" onClick={resetCheckpoints} disabled={checkpointCount === 0}>
                      <RotateCcw className="h-4 w-4" />
                      {t("Reset")}
                    </Button>
                  </div>
                  <Button
                    size="lg"
                    disabled={checkpointCount < 2 || (Number(distanceYards) || 0) <= 0 || !supported}
                    onClick={startCapture}
                  >
                    <Play className="h-4 w-4" />
                    {t("Start Recording")}
                  </Button>
                </>
              )}
              {step === "capture" && (
                <div className="flex gap-3">
                  <Button size="lg" variant="secondary" className="flex-1" onClick={cancelCapture}>
                    <X className="h-4 w-4" />
                    {t("Cancel")}
                  </Button>
                  <Button size="lg" className="flex-1" onClick={stopCaptureAndAnalyze} disabled={!recording}>
                    <Square className="h-4 w-4" />
                    {t("Stop Recording")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {step === "analyzing" && (
          <div className="space-y-4 py-6 text-center">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
            <p className="text-sm text-muted-foreground">{t("Analyzing recording…")}</p>
            <Button variant="outline" size="sm" onClick={cancelAnalysis}>
              <XCircle className="h-4 w-4" />
              {t("Cancel")}
            </Button>
          </div>
        )}

        {step === "manual" && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {t("Couldn't auto-detect a clean checkpoint crossing from this take. Scrub the clip below and mark Start and Finish by hand, the time will still count.")}
              </p>
            </div>
            {videoUrl && (
              <div className="overflow-hidden rounded-md bg-black">
                <video ref={manualVideoRef} src={videoUrl} playsInline controls className="w-full" />
              </div>
            )}
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={markManualStart}>
                <Flag className="h-4 w-4" />
                {t("Mark Start")}
              </Button>
              <Button className="flex-1" onClick={markManualFinish} disabled={manualStartTime == null}>
                <Flag className="h-4 w-4" />
                {t("Mark Finish")}
              </Button>
            </div>
            {manualStartTime != null && (
              <p className="text-center text-xs text-muted-foreground">
                {t("Start marked at {manualStartTime}s, scrub to the finish and tap Mark Finish.", { manualStartTime: manualStartTime.toFixed(2) })}</p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={retry}>
                <RotateCcw className="h-4 w-4" />
                {t("Retry Take")}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === "review" && result && (
          <div className="space-y-4">
            {videoUrl && (
              <div className="relative overflow-hidden rounded-md bg-black">
                <video src={videoUrl} playsInline controls className="w-full" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-4 text-center">
              <div>
                <p className="text-2xl font-bold text-teal-400">{result.elapsedSeconds.toFixed(2)}s</p>
                <p className="text-xs text-muted-foreground">{t("Elapsed time")}</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{result.avgSpeedYardsPerSec.toFixed(1)}</p>
                <p className="text-xs text-muted-foreground">{t("Yards / sec")}</p>
              </div>
            </div>

            {result.likelyGlitch && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t("This time looks faster than realistically possible, almost certainly a tracking glitch, not a real split. Recommend retaking before saving.")}
              </div>
            )}
            {!result.likelyGlitch && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Check className="h-4 w-4 text-teal-400" />
                {t("Clean read.")}
              </p>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={retry}>
                <RotateCcw className="h-4 w-4" />
                {t("Retry")}
              </Button>
              <Button onClick={saveMutation} disabled={saving}>
                {saving ? t("Saving… {percent}%", { percent: Math.round(uploadProgress * 100) }) : t("Save Set")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
