import { saveSkillSession } from "@/lib/skill-session-sync";
import { analysisFailedDiagnostics } from "@/lib/tracking-diagnostics";
import { measureTraceSampling } from "@/lib/trace-sampling";
import { declareObjectSystem } from "@shared/capture-object-system";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { apiRequest, getJson } from "@/lib/queryClient";
import { POSE_LANDMARKS, type PoseFrame, type SetTrustScore } from "@/lib/pose-tracking";
import { crossingTrustScore } from "@/lib/capture-trust";
import { type PoseFrame as NativePoseFrame } from "@/lib/native-av-preview";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import { visionJointsToWorldLandmarks, visionBody3DToWorldLandmarks, visionJointsToNormalizedLandmarks } from "@/lib/vision-body-landmarks";
import { timeSprintFromFinishView, type FinishLine, type FinishViewResult } from "@/lib/sprint-finish-view";
import {
  detectSprintCrossings,
  detectSprintFaults,
  deriveSprintReferencePoint,
  checkpointsForShuttleTaps,
  checkpointsForThreeConeTap,
  SPRINT_PRESETS,
  MAX_PLAUSIBLE_SPRINT_SPEED_YARDS_PER_SEC,
  buildManualSprintResult,
  type SprintCameraAngle,
  type SprintPoint,
  type SprintResult,
  type SprintSplit,
  type SprintFault,
  type SprintCheckpoint,
  type SprintPreset,
} from "@/lib/sprint-tracking";
import { RadioChipGroup } from "@/components/filter-chip-group";
import { DEFAULT_SKILL_FAULT_THRESHOLDS, type SkillFaultThresholds } from "@shared/skill-fault-thresholds";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { toast } from "sonner";
import { sprintDefaultsFor } from "@shared/skill-camera-profile";
import { AlertTriangle, Play, Square, RotateCcw, Check, Timer, Trophy, X, Flag, XCircle } from "lucide-react";
import { SuggestedCorrective } from "@/components/suggested-corrective";
import { videoFilenameForBlob } from "@/lib/video-recording";
import { uploadOrQueueVideo } from "@/lib/video-offline-store";
import { burnTrackingOverlay, type OverlayRepMarker } from "@/lib/video-overlay";

import { useT } from "@/i18n";
import { lidarFloorWitness, type LidarFloorCapture } from "@/lib/lidar-floor-witness";
import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { overwatchForRecord, recordDiagnostics } from "@/lib/take-record";
import { HEAD_HEIGHT_ERROR_M } from "@/lib/lidar-floor-ruler";
type Step = "warning" | "calibrate" | "capture" | "analyzing" | "manual" | "review";

const CHECKPOINT_COLOR = "#facc15";
const HIP_INDICES = [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.RIGHT_HIP];
// Generous ceiling on how long a single take is allowed to record -- every
// preset's actual run takes a few seconds at most, so this only ever fires
// as a safety net against a forgotten Stop tap, not a normal drill. Keeps a
// missed tap from silently recording (and needing to analyze) an
// arbitrarily long, storage-bloating clip.
const MAX_RECORDING_MS = 15000;

/** The finish line as the athlete tapped its two ends, for the finish-line view. */
function drawFinishLine(ctx: CanvasRenderingContext2D, ends: { x: number; y: number }[], width: number, height: number) {
  ctx.strokeStyle = CHECKPOINT_COLOR;
  ctx.fillStyle = CHECKPOINT_COLOR;
  ctx.lineWidth = 3;
  ends.forEach((p) => {
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, 6, 0, Math.PI * 2);
    ctx.fill();
  });
  if (ends.length === 2) {
    ctx.beginPath();
    ctx.moveTo(ends[0].x * width, ends[0].y * height);
    ctx.lineTo(ends[1].x * width, ends[1].y * height);
    ctx.stroke();
  }
}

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

// Vision only reports individual joints, no ready-made screen-space
// reference point -- sprint-tracking.ts's checkpoint-crossing model and
// burnTrackingOverlay's saved-clip trail both need one, the same way
// ar-sprint-tracker-dialog.tsx's sparseHipLandmarks fills that gap for
// ARKit's hipScreenX/Y. Vision's raw joint x/y are already normalized
// screen-space (unlike vision-body-landmarks.ts's aspect-corrected
// pixel-space output, which is the wrong scale for this) -- just the Y-flip
// (Vision's bottom-left origin -> the top-left-origin-down convention this
// app's `landmarks` slot and checkpoint taps both assume) is needed.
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

// Mirrors detectSprintCrossings' own split/glitch math, but driven by two
// coach-marked timestamps (the recorded clip's own <video> currentTime, in
// seconds) instead of auto-detected checkpoint crossings -- the Phase 4
// manual-override path: if Vision's auto-detection comes back empty or
// unreliable, the coach still walks away with a real number, scrubbing the
// clip by hand instead of losing the take. Distance is the sum of every
// checkpoint's own segment distance (correct for a straight sprint AND a
// multi-leg shuttle alike), not tied to a single manually-re-entered figure.

/** AVFoundation + Vision sprint/agility timing -- the first real tracker built on the new
 * pipeline (see AvBodyTrackingPlugin.swift's file comment for why this pipeline exists), and
 * directly parallel to ar-sprint-tracker-dialog.tsx, which stays completely untouched as a
 * fallback (see the plan's own Context section). Sprint was the first mode converted for the
 * same reason it was first off MediaPipe originally: a checkpoint-crossing sprint needs a
 * single tracked reference point and no implement -- the least that could possibly prove the
 * new pipeline out end-to-end.
 *
 * The real structural difference from the ARKit version, not just a swapped bridge: this
 * pipeline is record-first, analyze-later (see AvBodyTrackingPlugin.swift's own comment on
 * why -- live 60fps Vision inference against a 4K feed risks the same thermal throttling this
 * app already has direct proof of). That means there is no live per-frame crossing detection
 * DURING capture the way the ARKit version has -- the athlete's whole run gets recorded first,
 * then Vision runs against the finished clip afterward, and checkpoint crossings get detected
 * once against the complete set of frames. If that auto-detection comes back low-confidence or
 * empty (occlusion, a bad angle, Vision losing the hip mid-run), the "manual" step lets the
 * coach scrub the recorded clip and drop Start/Finish pins by hand instead -- a real combine
 * test can't walk away with no number just because tracking glitched once.
 *
 * Camera/recording/analysis plumbing comes from useAvBodyTracking (shared with every other AV
 * tracker dialog) -- what's left here is purely sprint-specific: the checkpoint-tap
 * calibration UI, the MAX_RECORDING_MS safety timeout, checkpoint-crossing detection, the
 * manual scrub-and-pin fallback, and the review/save flow. */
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
const SPRINT_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 24 } as const;

export function AvSprintTrackerDialog({
  open,
  onOpenChange,
  drillName,
  skillAssignmentId,
  skillProgramDayId,
  skillProgramExerciseId,
  date,
  setNumber,
  heightIn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  drillName: string;
  skillAssignmentId: number;
  skillProgramDayId: number;
  skillProgramExerciseId: number;
  // Both optional, both new -- when the skill sheet is open to a specific
  // set, passing these slots the capture into that exact Set N instead of
  // just appending a row (see createSkillSessionLog's own comment).
  date?: string;
  setNumber?: number;
  /** The athlete's height, for the LiDAR record's head anchor. Recorded only: a sprint computes no scale. */
  heightIn?: number | null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const reviewVideoRef = useRef<HTMLVideoElement>(null);
  const manualVideoRef = useRef<HTMLVideoElement>(null);
  const checkpointsRef = useRef<number[]>([]);
  // WHERE THE PHONE STANDS (2026-11-24). "side": the existing view, off the side of the lane, with
  // a tapped column per checkpoint. "finish": on the finish line, off to the side, pointed back up
  // the lane -- the athlete taps the two ends of the finish line and sprint-finish-view.ts times
  // the start from the first movement and the finish from the chest crossing. Straight sprints only.
  const [phoneAt, setPhoneAt] = useState<"side" | "finish">("side");
  const finishEndsRef = useRef<{ x: number; y: number }[]>([]);
  const finishViewRef = useRef<FinishViewResult | null>(null);
  const pointsRef = useRef<SprintPoint[]>([]);
  const framesRef = useRef<PoseFrame[]>([]);
  // THE FOURTH CAMERA SYSTEM (2026-11-29): what the LiDAR floor scan read on this take, held for
  // the save, which happens later. See lidar-floor-witness.ts.
  const lidarFloorRef = useRef<ReturnType<ReturnType<typeof lidarFloorWitness>["record"]> | null>(null);
  const stepRef = useRef<Step>("warning");
  const recordedBlobRef = useRef<Blob | null>(null);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualStartRef = useRef<number | null>(null);

  const [step, setStepState] = useState<Step>("warning");
  /* A FAILED READ RETURNS TO THE SETUP STEP, AND THE SETUP STEP PRESCRIBES A VIEW.
   *
   * stopCaptureAndAnalyze sends the athlete back to "calibrate" when the analysis comes back
   * empty, "so the coach can just try again rather than getting stuck on a dead-end step" --
   * which is right. But the calibrate banner reads "Make sure your whole body will be in frame
   * during the run", and arriving there straight off a failed take turns a setup note into a
   * verdict that names the athlete's framing as the fault. That is the sentence shape Rule #1's
   * 2026-09-29 clause bans, reached by a route no scan was looking at.
   *
   * So the banner stays exactly what it is for SETUP, and a take that could not be read gets a
   * sentence that states the fact and prescribes nothing. */
  const [readFailed, setReadFailed] = useState(false);
  function changeStep(next: Step) {
    stepRef.current = next;
    setStepState(next);
  }
  const [cameraAngle, setCameraAngle] = useState<SprintCameraAngle | null>(null);
  const [checkpointCount, setCheckpointCount] = useState(0);
  // Opened on whatever this named drill actually is, rather than on the 40-yard dash for
  // everything. Distance is what turns two timing taps into a speed, so a 20-yard dash left on
  // the 40 default reports every speed at double -- and a 5-10-5 shuttle covers 20 yards over
  // three legs, which no reading of its name gives you. See sprintDefaultsFor.
  const drillDefaults = sprintDefaultsFor(drillName);
  // THIS DRILL'S OWN NUMBERS (2026-12-11). Resolved by the drill's exact name, so the 40-Yard Dash
  // and the 60-Yard Dash each read their own record: the speed gate, and overwatch's settings.
  // Every record holds the shared values today, so no time and no flag changes.
  const drillRecord = cameraTunablesFor(drillName, null, TRACKER_FOR_TRACKING_LEVEL.sprint ?? "sprint");
  const { arbiterTunables } = overwatchForRecord(drillRecord);
  const [presetId, setPresetId] = useState(drillDefaults?.presetId ?? "40yd");
  const preset: SprintPreset = SPRINT_PRESETS.find((p) => p.id === presetId) ?? SPRINT_PRESETS[2];
  // The finish-line view times a straight sprint only; a shuttle or the 3-cone doubles back.
  const finishView = phoneAt === "finish" && preset.tapCount === 2;
  const [distanceYards, setDistanceYards] = useState(
    drillDefaults?.distanceYards != null ? String(drillDefaults.distanceYards) : "40",
  );
  const [result, setResult] = useState<SprintResult | null>(null);
  // ARC-1: sprint computed no confidence at all, which is why
  // skillSessionLogs.trust_score_pct is null for every row. See
  // capture-trust.ts's crossingTrustScore for what this folds in.
  const [trust, setTrust] = useState<SetTrustScore | null>(null);
  // How many analyzed frames the clip produced, against how many yielded a usable hip
  // midpoint -- a run tracked in a third of its frames still crosses every checkpoint, just
  // far less precisely.
  const frameCoverageRef = useRef({ totalFrames: 0, framesWithReferencePoint: 0 });
  // Whether the times on screen came from the coach scrubbing the clip rather than from
  // detected crossings -- a real measurement, but not a camera cross-check, and the score
  // should not claim it is.
  const manuallyTimedRef = useRef(false);
  const [faults, setFaults] = useState<SprintFault[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingToProfile, setSavingToProfile] = useState(false);
  const [savedToProfile, setSavedToProfile] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [saveClipForCoach, setSaveClipForCoach] = useState(false);
  const [favoriteClip, setFavoriteClip] = useState(false);
  const [manualStartTime, setManualStartTime] = useState<number | null>(null);

  const {
    containerRef,
    supported,
    supportError,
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
  } = useAvBodyTracking(
    open && (step === "calibrate" || step === "capture"),
    // The one tracker that records landscape. A sprint is the only capture here where the
    // subject travels tens of metres ACROSS the frame, and a portrait 16:9 readout puts the
    // narrow axis on exactly that travel -- roughly 237ft of standoff for a 60-yard run on the
    // main lens, against roughly 89ft landscape and 68ft landscape on the ultra-wide. The app
    // is portrait-locked so the UI reads sideways while framing, which is tolerable precisely
    // here and nowhere else: a sprint phone is propped on the ground and walked away from.
    "landscape",
  );

  const { data: thresholds } = useQuery<SkillFaultThresholds>({
    queryKey: ["/api/athlete/skill-fault-thresholds", skillAssignmentId],
    queryFn: () => getJson(`/api/athlete/skill-fault-thresholds?skillAssignmentId=${skillAssignmentId}`),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    changeStep("warning");
    setCameraAngle(null);
    setError(null);
    setResult(null);
    setTrust(null);
    setFaults([]);
    setSavedToProfile(false);
    checkpointsRef.current = [];
    finishEndsRef.current = [];
    finishViewRef.current = null;
    setPhoneAt("side");
    setCheckpointCount(0);
    // Back to THIS drill's own defaults, not to the 40-yard dash. The dialog resets every time
    // it opens, so resetting to a flat 40 here would undo the per-drill default on the first
    // render the athlete actually sees.
    setPresetId(drillDefaults?.presetId ?? "40yd");
    setDistanceYards(drillDefaults?.distanceYards != null ? String(drillDefaults.distanceYards) : "40");
    pointsRef.current = [];
    framesRef.current = [];
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setSaveClipForCoach(false);
    recordedBlobRef.current = null;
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
      if (finishView) drawFinishLine(ctx, finishEndsRef.current, canvas.width, canvas.height);
      else drawCheckpoints(ctx, checkpointsRef.current, canvas.width, canvas.height);
    }
  }

  function handleOverlayClick(e: React.MouseEvent<HTMLCanvasElement>) {
    if (step !== "calibrate") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (finishView) {
      if (finishEndsRef.current.length >= 2) return;
      finishEndsRef.current = [
        ...finishEndsRef.current,
        { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height },
      ];
      setCheckpointCount(finishEndsRef.current.length);
      return;
    }
    if (checkpointsRef.current.length >= preset.tapCount) return;
    const normalizedX = (e.clientX - rect.left) / rect.width;
    checkpointsRef.current = [...checkpointsRef.current, normalizedX];
    setCheckpointCount(checkpointsRef.current.length);
  }

  function resetCheckpoints() {
    checkpointsRef.current = [];
    finishEndsRef.current = [];
    setCheckpointCount(0);
  }

  function selectPreset(next: SprintPreset) {
    setPresetId(next.id);
    if (next.distanceYards != null) setDistanceYards(String(next.distanceYards));
    resetCheckpoints();
  }

  function buildCheckpoints(): SprintCheckpoint[] | null {
    // The finish-line view has no columns to cross; its two checkpoints carry only the distance,
    // which is what the manual fallback and the saved result read.
    if (finishView) {
      const distanceNum = Number(distanceYards) || 0;
      return finishEndsRef.current.length === 2 && distanceNum > 0
        ? [{ x: 0 }, { x: 1, segmentDistanceYards: distanceNum }]
        : null;
    }
    const taps = checkpointsRef.current;
    if (taps.length < preset.tapCount) return null;
    if (preset.tapCount === 3) {
      return checkpointsForShuttleTaps([taps[0], taps[1], taps[2]]);
    }
    if (preset.tapCount === 1) {
      return checkpointsForThreeConeTap(taps[0]);
    }
    const distanceNum = Number(distanceYards) || 0;
    if (distanceNum <= 0) return null;
    return [{ x: taps[0] }, { x: taps[1], segmentDistanceYards: distanceNum }];
  }

  function startCapture() {
    changeStep("capture");
    startRecording({ lidarFloorScan: true, arbiterTunables, ...SPRINT_SENSOR_STRIDES });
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
    // A new attempt clears the last one's verdict, so the setup guidance comes back for setup.
    setReadFailed(false);
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    changeStep("analyzing");
    const result = await stopRecordingAndAnalyze({ liftName: drillName, arbiterTunables });
    if (!result) {
      // THE TAKE WAS FILMED, SO IT GETS A ROW (Rule #1, 2026-11-29). This used to go straight back
      // to the camera with nothing written: no row, no reason, no trace that a camera ran.
      // Sent WITHOUT a set number on purpose: with one, the server writes over that set's existing
      // row and deletes its clip, and a failed read must never cost an earlier good take. Written
      // when the analysis was cancelled too: the take was still filmed, and the row says so.
      const failure = lastAnalysisFailure();
      void saveSkillSession({
        skillAssignmentId,
        skillProgramDayId,
        skillProgramExerciseId,
        trackingLevel: "sprint",
        trackingDiagnostics: analysisFailedDiagnostics(failure, declareObjectSystem("av_sprint")),
      }).catch(() => {
        // The retry below is the athlete's next move either way; the row is best-effort.
      });
      toast.error(t("Couldn't finish analyzing this take. It was saved without numbers."));
      // Error/cancellation already reported by the hook -- back to calibrate so the coach can
      // just try again rather than getting stuck on a dead-end step.
      setReadFailed(true);
      changeStep("calibrate");
      return;
    }
    finishCapture(result.blob, result.rawFrames, { recording: result.recordingStats, activeFormat: result.captureDeviceInfo.activeFormat });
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
      ? lidarFloorWitness({ recording: capture.recording, activeFormat: capture.activeFormat, frames: rawFrames, heightIn, standsUpright: true, headHeightErrorM: HEAD_HEIGHT_ERROR_M.athleticStance }).record()
      : null;
    recordedBlobRef.current = blob;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(URL.createObjectURL(blob));

    pointsRef.current = [];
    framesRef.current = [];
    for (const frame of rawFrames) {
      const elapsedMs = frame.timestamp * 1000;
      const hipLandmarks = sparseHipLandmarksFromVisionFrame(frame);
      const ref = deriveSprintReferencePoint(hipLandmarks);
      if (ref) pointsRef.current.push({ t: elapsedMs, x: ref.x });
      // Phase B: real depth when a frame has it -- see av-bar-tracker-dialog.tsx's own identical
      // comment. Sprint's own crossing detection (below) reads pointsRef, not this array's
      // worldLandmarks, so this mainly benefits the review-step skeleton overlay's own angle
      // tool, kept consistent with every other AV dialog rather than skipped as not worth it.
      framesRef.current.push({
        t: elapsedMs,
        landmarks: hipLandmarks,
        worldLandmarks: visionBody3DToWorldLandmarks(frame) ?? visionJointsToWorldLandmarks(frame),
      });
    }

    frameCoverageRef.current = {
      totalFrames: rawFrames.length,
      framesWithReferencePoint: pointsRef.current.length,
    };

    const checkpoints = buildCheckpoints();
    const crossing = finishView
      ? finishViewResult(rawFrames, checkpoints)
      : checkpoints
        ? detectSprintCrossings(pointsRef.current, { checkpoints }, drillRecord.values.maxPlausibleSprintSpeedYps)
        : null;
    if (crossing) {
      manuallyTimedRef.current = false;
      finishWithResult(crossing);
    } else {
      manualStartRef.current = null;
      setManualStartTime(null);
      changeStep("manual");
    }
  }

  /** Times the run from the finish-line view and shapes it as the side view's result, so the
   *  review, the trust score and the save read it the same way. Null sends the athlete to the
   *  manual scrub-and-pin step, exactly as a side-on read that found no crossings does. */
  function finishViewResult(rawFrames: NativePoseFrame[], checkpoints: SprintCheckpoint[] | null): SprintResult | null {
    const ends = finishEndsRef.current;
    const distance = checkpoints?.[1]?.segmentDistanceYards ?? 0;
    if (ends.length !== 2 || !(distance > 0)) return null;
    const line: FinishLine = { a: ends[0], b: ends[1] };
    const r = timeSprintFromFinishView(
      rawFrames.map((f) => ({
        t: f.timestamp * 1000,
        landmarks: visionJointsToNormalizedLandmarks(f),
        frameWidth: f.frameWidth,
        frameHeight: f.frameHeight,
      })),
      line,
    );
    finishViewRef.current = r;
    if (r.totalElapsedSeconds == null || r.startT == null) return null;
    const avg = Math.round((distance / r.totalElapsedSeconds) * 100) / 100;
    return {
      totalElapsedSeconds: r.totalElapsedSeconds,
      totalDistanceYards: distance,
      splits: [{ fromCheckpoint: 0, toCheckpoint: 1, elapsedSeconds: r.totalElapsedSeconds, distanceYards: distance }],
      avgSpeedYardsPerSec: avg,
      likelyGlitch: avg > drillRecord.values.maxPlausibleSprintSpeedYps,
      incompleteDrill: false,
      crossingsFound: 2,
      crossingsExpected: 2,
      startCrossingT: r.startT,
      crossingFrameGapsMs: [r.startGapMs ?? 0, r.finishGapMs ?? 0],
    };
  }

  function finishWithResult(sprintResult: SprintResult) {
    changeStep("review");
    setResult(sprintResult);
    setTrust(
      crossingTrustScore({
        likelyGlitch: sprintResult.likelyGlitch,
        ...frameCoverageRef.current,
        crossingFrameGapsMs: sprintResult.crossingFrameGapsMs,
        totalElapsedSeconds: sprintResult.totalElapsedSeconds,
        manuallyTimed: manuallyTimedRef.current,
      }),
    );
    setFaults(
      cameraAngle
        ? detectSprintFaults(framesRef.current, cameraAngle, undefined, thresholds ?? DEFAULT_SKILL_FAULT_THRESHOLDS)
        : [],
    );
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
    const checkpoints = buildCheckpoints();
    if (!checkpoints) return;
    manuallyTimedRef.current = true;
    const manualResult = buildManualSprintResult(startTime, finishTime, checkpoints, drillRecord.values.maxPlausibleSprintSpeedYps);
    if (!manualResult) {
      toast.error(t("Finish must be after start, scrub back and try again"));
      return;
    }
    finishWithResult(manualResult);
  }

  function retry() {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    recordedBlobRef.current = null;
    setSaveClipForCoach(false);
    setFavoriteClip(false);
    resetCheckpoints();
    setResult(null);
    setTrust(null);
    setFaults([]);
    setSavedToProfile(false);
    setError(null);
    manualStartRef.current = null;
    setManualStartTime(null);
    changeStep("calibrate");
  }

  const saveMutation = async () => {
    if (!result) return;
    setSaving(true);
    try {
      let uploadedVideoUrl: string | null = null;
      let queuedForWifi = false;
      if (saveClipForCoach && recordedBlobRef.current) {
        let videoToUpload: Blob = recordedBlobRef.current;
        if (framesRef.current.length > 0) {
          try {
            // Split times run from the START LINE; the overlay places badges on the video's own
            // clock. Without the offset every badge was drawn early by however long the athlete
            // took to reach the line after Record (the web dialog has added it since it was
            // written; this one never did).
            const startCrossingMs = result.startCrossingT ?? 0;
            let elapsedMs = 0;
            const checkpointMarkers: OverlayRepMarker[] = result.splits.map((split) => {
              elapsedMs += split.elapsedSeconds * 1000;
              const isFinish = split === result.splits[result.splits.length - 1];
              return {
                startMs: startCrossingMs + elapsedMs,
                label: `${isFinish ? "FINISH" : `CP ${split.toCheckpoint}`} · ${(elapsedMs / 1000).toFixed(2)}s`,
              };
            });
            videoToUpload = await burnTrackingOverlay(
              recordedBlobRef.current,
              framesRef.current,
              HIP_INDICES,
              checkpointMarkers,
            );
          } catch {
            videoToUpload = recordedBlobRef.current;
          }
        }
        /* THE VIDEO IS A SEPARATE CONCERN AND MUST NEVER TAKE THE NUMBERS WITH IT.
         *
         * This upload used to sit bare inside the same try as the session log below, so an
         * upload that threw -- no signal, a server cold start, a cellular timeout -- ran the
         * catch, toasted, and the capture was never written at all. Every measured number for
         * that drill, lost because a different concern failed. CLAUDE.md's capture-diagnostics
         * rule is exactly this: every exit from a save path hands the metrics up, and the
         * failure IS the thing to salvage.
         *
         * refused-capture-survives.test.ts did not catch it because it scans for onCapture, and
         * these four skill dialogs save through a direct apiRequest instead -- the same reason a
         * hand-written list missed six dialogs before it was rerun as a scan.
         *
         * uploadOrQueueVideo also brings the Wi-Fi gate these four never had: filming a sprint
         * off Wi-Fi used to burn the athlete's cellular data, which is the whole thing the
         * Video Bank exists to prevent. */
        try {
          const outcome = await uploadOrQueueVideo(
            videoToUpload,
            videoFilenameForBlob(videoToUpload, "skill-clip"),
            { label: drillName },
            undefined,
            "/api/athlete/skill-video",
          );
          if (outcome.status === "uploaded") uploadedVideoUrl = outcome.url;
          else queuedForWifi = true;
        } catch {
          // Swallowed on purpose. The clip is already on disk if it could be queued, and a
          // video that failed is worth less than the drill's numbers, which are about to save.
          uploadedVideoUrl = null;
        }
      }
      const saved = await saveSkillSession({
        skillAssignmentId,
        skillProgramDayId,
        skillProgramExerciseId,
        trackingLevel: "sprint",
        // EVERY SKILL CAPTURE NOW SAYS HOW WELL IT WAS SAMPLED. Until 2026-10-07 a skill
        // drill wrote no diagnostics at all -- skill_session_logs had no column for them --
        // so a sprint or mechanics take that went wrong left no account of itself, which is
        // exactly what CLAUDE.md's capture-diagnostics rules exist to prevent. Measured;
        // gates nothing, and an older server that ignores the key still logs the capture.
        trackingDiagnostics: { outcome: "tracked", sampling: measureTraceSampling(framesRef.current),
          objectSystem: declareObjectSystem("av_sprint"),
          // The record this drill read and the overwatch settings it was handed, on every take.
          calibration: { scaleFactor: null, ...(lidarFloorRef.current ? { lidarFloor: lidarFloorRef.current } : {}), ...recordDiagnostics(drillRecord) },
          sprintFinishView: finishView && finishViewRef.current
            ? {
                startConfidence: finishViewRef.current.startConfidence,
                startUncertaintySeconds: finishViewRef.current.startUncertaintySeconds,
                startTorsoPx: finishViewRef.current.startTorsoPx,
                setHoldSeconds: finishViewRef.current.setHoldSeconds,
                notes: finishViewRef.current.notes,
              }
            : null,
        },
        // ARC-1 -- the normalized confidence column both capture tracks now
        // share (see skillSessionLogs.trustScorePct's own schema comment).
        // Null rather than a made-up number when the score couldn't be
        // computed, same "no number beats a fake-confident one" convention
        // the rest of this pipeline follows.
        trustScorePct: trust?.score ?? null,
        elapsedSeconds: result.totalElapsedSeconds,
        distanceYards: result.totalDistanceYards || null,
        presetId,
        cameraAngle,
        faults,
        videoUrl: uploadedVideoUrl,
        videoFavorited: uploadedVideoUrl ? favoriteClip : false,
        date,
        setNumber,
      });
      if (saved.status === "queued") {
        toast.info(t("Saved on this device. It will send when you're back online."));
      } else if (saved.status === "held") {
        toast.warning(t("Saved on this device. The server did not take it yet: {reason}", { reason: saved.reason }));
      } else {
        toast.success(t("Sprint saved"));
      }
      // Said out loud, because a queued clip is otherwise indistinguishable from a lost one --
      // the numbers saved either way, and the athlete has no other sign the video is coming.
      if (queuedForWifi) {
        toast.info(t("No Wi-Fi, the clip is saved on your device and uploads once you reconnect."));
      }
      qc.invalidateQueries({ queryKey: ["/api/athlete/skill-day", skillAssignmentId, skillProgramDayId] });
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || t("Could not save sprint session"));
    } finally {
      setSaving(false);
    }
  };

  const looksLikeFortyYard = (result?.totalDistanceYards ?? 0) >= 35 && (result?.totalDistanceYards ?? 0) <= 45;

  async function saveToTestingProfile() {
    if (!result) return;
    setSavingToProfile(true);
    try {
      await apiRequest("PATCH", "/api/athlete/profile", { fortyYardDash: result.totalElapsedSeconds });
      setSavedToProfile(true);
      toast.success(t("Saved to your 40-yard dash"));
    } catch (err: any) {
      toast.error(err.message || t("Could not save to testing profile"));
    } finally {
      setSavingToProfile(false);
    }
  }

  const showsCamera = step === "calibrate" || step === "capture";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName={showsCamera ? "bg-transparent backdrop-blur-none" : undefined}
        className={cn(
          showsCamera
            ? "inset-0 top-0 left-0 h-screen w-screen max-w-none max-h-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 bg-transparent backdrop-blur-none p-0 overflow-hidden [&>button]:hidden"
            : "max-w-lg",
        )}
      >
        {!showsCamera && (
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Timer className="h-5 w-5 text-teal-400" />
              {drillName}
            </DialogTitle>
          </DialogHeader>
        )}

        {step === "warning" && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{t("Camera angle changes what this can measure. Pick the angle you're actually filming from.")}</p>
            </div>
            <button
              type="button"
              onClick={() => setCameraAngle("side")}
              className={cn(
                "w-full rounded-md border p-3 text-left text-sm",
                cameraAngle === "side" ? "border-teal-500 bg-teal-950/30" : "border-border",
              )}
            >
              <p className="font-semibold">{t("Filming from the side")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("Checks forward lean during acceleration. Won't catch hip drop.")}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setCameraAngle("front_behind")}
              className={cn(
                "w-full rounded-md border p-3 text-left text-sm",
                cameraAngle === "front_behind" ? "border-teal-500 bg-teal-950/30" : "border-border",
              )}
            >
              <p className="font-semibold">{t("Filming from the front or behind")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("Checks hip drop during stance. Won't catch forward lean.")}
              </p>
            </button>
            {/* The screen genuinely rotates for this tracker (AppDelegate's
                supportedInterfaceOrientationsFor, flipped by AvBodyTrackingPlugin while a
                landscape capture is open), so this explains WHY rather than apologising for a
                sideways layout. Said on the last screen before the camera opens rather than
                over the live preview, where it would compete with the framing guides. */}
            <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">{t("This one records sideways.")}</span>{" "}
              {t("The screen turns with it. A sprint runs across the frame, so landscape roughly halves how far back the phone has to sit, about 90ft instead of 240ft for a 60-yard run, or about 70ft on the 0.5x lens.")}
            </p>
            <DialogFooter>
              <Button disabled={!cameraAngle} onClick={() => changeStep("calibrate")}>
                {t("Continue")}
              </Button>
            </DialogFooter>
          </div>
        )}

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
                className={cn("absolute inset-0 h-full w-full", step === "calibrate" && "cursor-crosshair")}
              />

              {recording && (
                <div className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-sm font-bold text-teal-400 backdrop-blur-sm">
                  {t("Recording")}
                </div>
              )}

              {/* framing-exempt: SETUP guidance, shown on the calibrate step before any
                  recording exists. Rule #1 bans prescribing a view AFTER a take, and explicitly
                  allows describing one before -- which is what exercise-camera-profile.ts does
                  for every lift. The `!readFailed` half is what keeps it that way: a failed
                  analysis returns to this very step, so without it this sentence becomes a
                  post-take verdict blaming the athlete's framing for a read the pipeline could
                  not get. See the readFailed state. */}
              {step === "calibrate" && !readFailed && (
                <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-md bg-black/60 px-3 py-2 text-center text-sm text-white backdrop-blur-sm">
                  {finishView
                    ? t("Stand the phone on the finish line, off to the side, pointed back up the lane.")
                    : t("Make sure your whole body will be in frame during the run.")}
                </div>
              )}

              {step === "calibrate" && readFailed && (
                <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-md bg-black/60 px-3 py-2 text-center text-sm text-white backdrop-blur-sm">
                  {t("Couldn't get a clean read on that run. Record it again whenever you're ready.")}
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
                  <RadioChipGroup
                    label={t("Drill")}
                    options={SPRINT_PRESETS.map((p) => p.label)}
                    value={preset.label}
                    onChange={(label) => {
                      const next = SPRINT_PRESETS.find((p) => p.label === label);
                      if (next) selectPreset(next);
                    }}
                    className="text-white"
                  />
                  {preset.tapCount === 2 && (
                    <RadioChipGroup
                      label={t("Phone at")}
                      options={[t("Side of the lane"), t("The finish line")]}
                      value={phoneAt === "finish" ? t("The finish line") : t("Side of the lane")}
                      onChange={(label) => {
                        setPhoneAt(label === t("The finish line") ? "finish" : "side");
                        resetCheckpoints();
                      }}
                      className="text-white"
                    />
                  )}
                  <p className="text-center text-sm text-white">
                    {finishView ? (
                      <>
                        {t("Tap both ends of the")} <strong>{t("finish line")}</strong> {t("({checkpointCount}/2 marked).", { checkpointCount })}</>
                    ) : preset.tapCount === 3 ? (
                      <>
                        {t("Tap the screen at")} <strong>{t("center")}</strong>{t(", then each")} <strong>{t("cone")}</strong> {t("in run order ( {checkpointCount}/3 marked).", { checkpointCount })}</>
                    ) : preset.tapCount === 1 ? (
                      <>
                        {t("Tap the screen at the")} <strong>{t("start/finish line")}</strong> {t("({checkpointCount}/1 marked).", { checkpointCount })}</>
                    ) : (
                      <>
                        {t("Tap the screen where the")} <strong>{t("start line")}</strong> {t("is, then where the")}{" "}
                        <strong>{t("finish line")}</strong> {t("is ({checkpointCount}/2 marked).", { checkpointCount })}</>
                    )}
                  </p>
                  <div className="flex items-end gap-2">
                    {preset.id === "custom" && (
                      <div className="flex-1 space-y-1.5">
                        <Label className="text-white">{t("Distance (yards)")}</Label>
                        <Input type="number" value={distanceYards} onChange={(e) => setDistanceYards(e.target.value)} />
                      </div>
                    )}
                    <Button variant="outline" onClick={resetCheckpoints} disabled={checkpointCount === 0}>
                      <RotateCcw className="h-4 w-4" />
                      {t("Reset")}
                    </Button>
                  </div>
                  <Button
                    size="lg"
                    disabled={
                      checkpointCount < preset.tapCount ||
                      (preset.tapCount === 2 && (Number(distanceYards) || 0) <= 0) ||
                      !supported
                    }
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
              {(step === "calibrate" || step === "capture") && diagLog.length > 0 && (
                <p className="truncate text-center text-[10px] text-white/40">{diagLog[diagLog.length - 1]}</p>
              )}
            </div>
          </div>
        )}

        {step === "analyzing" && (
          <div className="space-y-4 py-6 text-center">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
            <p className="text-sm text-muted-foreground">
              {t("Analyzing recording, {analyzedFrames} frames processed so far…", { analyzedFrames })}</p>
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
                <video ref={reviewVideoRef} src={videoUrl} playsInline controls className="w-full" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-4 text-center">
              <div>
                <p className="text-2xl font-bold text-teal-400">{result.totalElapsedSeconds.toFixed(2)}s</p>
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
                {t("This time looks faster than any human has ever run, almost certainly a tracking glitch, not a real split. Recommend retaking before saving.")}
              </div>
            )}

            {result.incompleteDrill && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t("Only {crossingsFound} of this drill's {crossingsExpected} checkpoints were crossed, so this time covers part of the run, not all of it. The speed is right for the ground actually measured, it just isn't the whole drill.", { crossingsFound: result.crossingsFound, crossingsExpected: result.crossingsExpected })}</div>
            )}

            {faults.length > 0 ? (
              <div className="space-y-2">
                {faults.map((f) => (
                  <div key={f.code} className="space-y-1">
                    <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {f.label}
                    </div>
                    <SuggestedCorrective faultCode={f.code} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Check className="h-4 w-4 text-teal-400" />
                {t("No mechanics faults flagged from this angle.")}
              </p>
            )}

            {looksLikeFortyYard && (
              <Button
                variant="secondary"
                className="w-full"
                onClick={saveToTestingProfile}
                disabled={savingToProfile || savedToProfile}
              >
                <Trophy className="h-4 w-4" />
                {savedToProfile ? t("Saved to testing profile") : t("Save as my 40-yard dash")}
              </Button>
            )}

            {videoUrl && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={saveClipForCoach} onCheckedChange={(c) => setSaveClipForCoach(c === true)} />
                <span>
                  {t("Save this clip so my coach can review it")}
                  <span className="block text-xs text-muted-foreground">
                    {t("Off by default, only the numbers above are saved unless you turn this on.")}
                  </span>
                </span>
              </label>
            )}
            {videoUrl && saveClipForCoach && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={favoriteClip} onCheckedChange={(c) => setFavoriteClip(c === true)} />
                <span>
                  {t("Never auto-delete this clip")}
                  <span className="block text-xs text-muted-foreground">
                    {t("Your plan only keeps a limited number of saved clips per drill, favoriting this one keeps it forever, even once older clips start rolling off.")}
                  </span>
                </span>
              </label>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={retry}>
                <RotateCcw className="h-4 w-4" />
                {t("Retry")}
              </Button>
              <Button onClick={saveMutation} disabled={saving}>
                {saving ? t("Saving…") : t("Save Sprint")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
