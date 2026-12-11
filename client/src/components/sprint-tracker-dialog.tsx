import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { recordDiagnostics } from "@/lib/take-record";
import { saveSkillSession } from "@/lib/skill-session-sync";
import { measureTraceSampling } from "@/lib/trace-sampling";
import { declareObjectSystem } from "@shared/capture-object-system";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioChipGroup } from "@/components/filter-chip-group";
import { cn } from "@/lib/utils";
import { apiRequest, getJson, resolveApiUrl } from "@/lib/queryClient";
import { getPoseLandmarker, SubjectContinuityGate, MIN_VISIBILITY, POSE_LANDMARKS, type PoseFrame, type SetTrustScore } from "@/lib/pose-tracking";
import { lockCameraExposure } from "@/lib/camera-exposure";
import { WebCameraChrome } from "@/components/web-camera-chrome";
import { ensureCameraPermission, onAppForeground, onAppBackground } from "@/lib/native-camera";
import {
  deriveSprintReferencePoint,
  detectSprintCrossings,
  detectSprintFaults,
  checkpointsForShuttleTaps,
  checkpointsForThreeConeTap,
  buildManualSprintResult,
  SPRINT_PRESETS,
  type SprintCameraAngle,
  type SprintPoint,
  type SprintResult,
  type SprintFault,
  type SprintCheckpoint,
  type SprintPreset,
} from "@/lib/sprint-tracking";
import { crossingTrustScore } from "@/lib/capture-trust";
import { DEFAULT_SKILL_FAULT_THRESHOLDS, type SkillFaultThresholds } from "@shared/skill-fault-thresholds";
import { PoseLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { toast } from "sonner";
import { AlertTriangle, Play, Square, RotateCcw, Check, Timer, Trophy, Eye, EyeOff, Flag } from "lucide-react";
import { emptyTakeDiagnostics } from "@/lib/tracking-diagnostics";
import { SuggestedCorrective } from "@/components/suggested-corrective";
import { recordedVideoType, videoFilenameForBlob } from "@/lib/video-recording";
import { burnTrackingOverlay, type OverlayRepMarker } from "@/lib/video-overlay";
import { uploadOrQueueVideo } from "@/lib/video-offline-store";

import { useT } from "@/i18n";
type Step = "warning" | "calibrate" | "capture" | "manual" | "review";

/** A sprint is never left recording forever: past this it goes to the mark-by-hand step. */
const MAX_RECORDING_MS = 30000;

const SKELETON_COLOR = "#2dd4bf";
const CHECKPOINT_COLOR = "#facc15";
// The same hip-midpoint point deriveSprintReferencePoint tracks live -- see
// its own comment for why hips over wrist/ankle.
const HIP_INDICES = [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.RIGHT_HIP];

function drawSkeleton(ctx: CanvasRenderingContext2D, landmarks: NormalizedLandmark[], width: number, height: number) {
  ctx.strokeStyle = SKELETON_COLOR;
  ctx.lineWidth = 3;
  ctx.fillStyle = SKELETON_COLOR;
  for (const { start, end } of PoseLandmarker.POSE_CONNECTIONS) {
    const a = landmarks[start];
    const b = landmarks[end];
    if (!a || !b || a.visibility < MIN_VISIBILITY || b.visibility < MIN_VISIBILITY) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
    ctx.stroke();
  }
  for (const lm of landmarks) {
    if (lm.visibility < MIN_VISIBILITY) continue;
    ctx.beginPath();
    ctx.arc(lm.x * width, lm.y * height, 4, 0, Math.PI * 2);
    ctx.fill();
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

/** Camera-tracked sprint/agility timing for a skill drill -- see
 * client/src/lib/sprint-tracking.ts for the checkpoint-crossing model this
 * is built on. Every capture starts with a mandatory camera-angle warning
 * (per the coach's explicit requirement): side view can only ever measure
 * forward-lean faults, front/behind view can only ever measure hip-drop
 * faults, and there's no "remember my choice" skip -- the warning is shown
 * every single time because the two angles are blind to different faults
 * and picking the wrong one silently produces no fault feedback at all. */
export function SprintTrackerDialog({
  open,
  onOpenChange,
  drillName,
  skillAssignmentId,
  skillProgramDayId,
  skillProgramExerciseId,
  date,
  setNumber,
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
}) {
  const t = useT();
  // THIS DRILL'S OWN NUMBERS (2026-12-11), resolved by its exact name. The browser path has no
  // phone-side overwatch to hand settings to; it reads its own gate and records whose record it read.
  const drillRecord = cameraTunablesFor(drillName, null, TRACKER_FOR_TRACKING_LEVEL.sprint ?? "sprint");
  const qc = useQueryClient();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reviewVideoRef = useRef<HTMLVideoElement>(null);
  const reviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // See bar-tracker-dialog.tsx's own videoTrackRef comment -- kept in sync with streamRef's
  // video track so WebCameraChrome always reads the live track, even across an app-foreground
  // reacquisition.
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const cameraChromeContainerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  // See SubjectContinuityGate's own comment -- rejects a detection that
  // jumped implausibly far to plausibly still be the same athlete (a
  // background lifter walking past mid-sprint would otherwise be able to
  // hijack the tracked reference point).
  const subjectGateRef = useRef(new SubjectContinuityGate());
  const lastVideoTimeRef = useRef(-1);
  const checkpointsRef = useRef<number[]>([]);
  const pointsRef = useRef<SprintPoint[]>([]);
  // ARC-1: sprint computed no confidence at all, which is why
  // skillSessionLogs.trust_score_pct is null for every row. This is half of what
  // crossingTrustScore needs -- every tick spent capturing, against the ticks that produced a
  // usable hip midpoint. Counted here rather than derived from pointsRef because a tick where
  // MediaPipe found no body never reaches pointsRef, and that is exactly the "athlete out of
  // frame" case the coverage signal exists to catch.
  const frameCoverageRef = useRef({ totalFrames: 0, framesWithReferencePoint: 0 });
  const [trust, setTrust] = useState<SetTrustScore | null>(null);
  const framesRef = useRef<PoseFrame[]>([]);
  const captureStartRef = useRef(0);
  const stepRef = useRef<Step>("warning");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordedBlobRef = useRef<Blob | null>(null);
  // Set right before recorder.stop() is called from a Cancel/Retry path so
  // the onstop handler below knows to discard the chunks instead of turning
  // them into a reviewable clip -- distinguishes "capture ended because the
  // athlete crossed the finish" from "capture was abandoned."
  const discardRecordingRef = useRef(false);
  const manualVideoRef = useRef<HTMLVideoElement>(null);
  const manualStartRef = useRef<number | null>(null);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [manualStartTime, setManualStartTime] = useState<number | null>(null);

  const [step, setStepState] = useState<Step>("warning");
  function changeStep(next: Step) {
    stepRef.current = next;
    setStepState(next);
  }
  const [cameraAngle, setCameraAngle] = useState<SprintCameraAngle | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelLoading, setModelLoading] = useState(true);
  const [checkpointCount, setCheckpointCount] = useState(0);
  const [presetId, setPresetId] = useState("40yd");
  const preset: SprintPreset = SPRINT_PRESETS.find((p) => p.id === presetId) ?? SPRINT_PRESETS[2];
  const [distanceYards, setDistanceYards] = useState("40");
  const [result, setResult] = useState<SprintResult | null>(null);
  const [faults, setFaults] = useState<SprintFault[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingToProfile, setSavingToProfile] = useState(false);
  const [savedToProfile, setSavedToProfile] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [saveClipForCoach, setSaveClipForCoach] = useState(false);
  const [favoriteClip, setFavoriteClip] = useState(false);

  // Fetched once per dialog open, resolved via this drill's own coach --
  // see the route comment on /api/athlete/skill-fault-thresholds. Falls
  // back to the built-in defaults below if it hasn't resolved yet by the
  // time a fault check runs (a plain GET well ahead of a multi-second
  // sprint capture), so a slow network never blocks scoring.
  const { data: thresholds } = useQuery<SkillFaultThresholds>({
    queryKey: ["/api/athlete/skill-fault-thresholds", skillAssignmentId],
    queryFn: () => getJson(`/api/athlete/skill-fault-thresholds?skillAssignmentId=${skillAssignmentId}`),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    changeStep("warning");
    setCameraAngle(null);
    setCameraError(null);
    setResult(null);
    setTrust(null);
    setFaults([]);
    setSavedToProfile(false);
    checkpointsRef.current = [];
    setCheckpointCount(0);
    setPresetId("40yd");
    setDistanceYards("40");
    pointsRef.current = [];
    frameCoverageRef.current = { totalFrames: 0, framesWithReferencePoint: 0 };
    framesRef.current = [];
    lastVideoTimeRef.current = -1;
    subjectGateRef.current.reset();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setShowSkeleton(true);
    setSaveClipForCoach(false);
    setFavoriteClip(false);
    chunksRef.current = [];
    recordedBlobRef.current = null;
    discardRecordingRef.current = false;

    setModelLoading(true);
    getPoseLandmarker()
      .then((landmarker) => {
        poseLandmarkerRef.current = landmarker;
        setModelLoading(false);
      })
      .catch(() => {
        setCameraError("Couldn't load the pose-tracking model, check your connection and retry.");
        setModelLoading(false);
      });

    return () => {
      if (recorderRef.current?.state === "recording") {
        discardRecordingRef.current = true;
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      videoTrackRef.current = null;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [open]);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    videoTrackRef.current = null;
  }

  // Camera only needs to actually turn on once the athlete's past the
  // warning step -- no point asking for permission before they've even
  // picked an angle. "calibrate" and "capture" are BOTH camera-active
  // steps here (unlike mechanics-tracker-dialog.tsx's single active
  // step), so a transition between them -- Start Capture, or a Cancel
  // back to calibrate -- still changes `step` and re-runs this effect.
  // Stopping the previous stream first, both in the early-return guard
  // below and in this effect's own cleanup, is what keeps that from
  // silently leaking an extra live camera stream on every one of those
  // transitions -- confirmed empirically: without this, three separate
  // getUserMedia() streams were all still live (none ever had .stop()
  // called) after one calibrate -> capture -> cancel cycle. Same
  // stopCamera() pattern form-video-recorder-dialog.tsx already uses for
  // its own record/retake cycle.
  useEffect(() => {
    if (!open || step === "warning" || step === "review" || step === "manual") {
      stopCamera();
      return;
    }
    // ideal, not exact, and portrait (720x1280) -- see bar-tracker-dialog.tsx's
    // own comment on both (the portrait rear-camera dimension mismatch this
    // avoids is the same one tick()'s own comment below already works
    // around for the overlay). Checkpoint-crossing time is interpolated
    // between frames either way, but a higher frame rate still means less
    // real screen-x distance the reference point can cover between two
    // samples, which tightens that interpolation for a fast sprint.
    let cancelled = false;
    const acquireCamera = () => {
      ensureCameraPermission().then((granted) => {
        if (cancelled) return;
        if (!granted) {
          setCameraError("Camera access denied, enable it for Forge in Settings.");
          return;
        }
        navigator.mediaDevices
          .getUserMedia({
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 720 },
              height: { ideal: 1280 },
              frameRate: { ideal: 60, min: 30 },
            },
          })
          .then((stream) => {
            // The athlete can back out to "warning"/"review" (or close the
            // dialog) before this permission prompt resolves -- without this
            // guard, a late-arriving stream would still get attached and left
            // running, orphaned, with nothing left to ever stop it until the
            // dialog's next step change or close.
            if (cancelled) {
              stream.getTracks().forEach((t) => t.stop());
              return;
            }
            setCameraError(null);
            streamRef.current = stream;
            if (videoRef.current) videoRef.current.srcObject = stream;
            // Best-effort, Chrome/Android-only -- see lockCameraExposure's own
            // comment. A sprint is exactly the fast-motion case a longer
            // auto-exposure shutter blurs hardest.
            const videoTrack = stream.getVideoTracks()[0];
            videoTrackRef.current = videoTrack ?? null;
            if (videoTrack) void lockCameraExposure(videoTrack);
          })
          .catch(() => setCameraError("Camera access denied or unavailable."));
      });
    };
    acquireCamera();
    rafRef.current = requestAnimationFrame(tick);

    // See bar-tracker-dialog.tsx's own comment on onAppForeground -- same
    // reacquire-on-return fix, scoped to whichever camera-active step is
    // live when the app was backgrounded. onAppBackground below always
    // cancels the rAF loop outright, independent of whether iOS actually
    // tore down the stream -- without restarting it here too, the athlete
    // would come back to a live-looking preview that never tracks another
    // crossing again until they close and reopen the dialog.
    const unsubscribeForeground = onAppForeground(() => {
      const stillLive = streamRef.current?.getVideoTracks().some((t) => t.readyState === "live");
      if (!stillLive) {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        videoTrackRef.current = null;
        acquireCamera();
      }
      if (!rafRef.current) rafRef.current = requestAnimationFrame(tick);
    });
    // See bar-tracker-dialog.tsx's own comment on onAppBackground -- release
    // the camera/recorder/rAF loop immediately on backgrounding rather than
    // waiting on the OS. Doesn't touch capture state, so a backgrounded
    // capture just resumes once onAppForeground above reacquires.
    const unsubscribeBackground = onAppBackground(() => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      stopCamera();
    });
    return () => {
      cancelled = true;
      unsubscribeForeground();
      unsubscribeBackground();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  function tick() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const landmarker = poseLandmarkerRef.current;
    if (!video || !canvas || !landmarker || video.videoWidth === 0 || video.clientWidth === 0) {
      rafRef.current = requestAnimationFrame(tick);
      return;
    }
    if (video.currentTime === lastVideoTimeRef.current) {
      rafRef.current = requestAnimationFrame(tick);
      return;
    }
    lastVideoTimeRef.current = video.currentTime;

    // Sized to the video's actual on-screen box (clientWidth/Height), not its
    // encoded videoWidth/videoHeight -- on iOS Safari a portrait rear-camera
    // stream's encoded resolution can be transposed relative to what's
    // actually rendered on screen, which drew the skeleton/checkpoint
    // overlay offset from the athlete's real position in frame.
    canvas.width = video.clientWidth;
    canvas.height = video.clientHeight;
    const ctx = canvas.getContext("2d");
    const now = performance.now();
    const detection = landmarker.detectForVideo(video, now);
    // Rejects a confident-looking detection on something that isn't
    // actually a person (a box, a rack, a shadow), and one that jumped
    // implausibly far to plausibly still be the athlete being sprint-timed
    // -- same SubjectContinuityGate bar-tracker-dialog.tsx's live tick loop
    // uses, applied here since this dialog runs its own independent
    // detectForVideo loop rather than sharing that one.
    const rawLandmarks = detection.landmarks[0] ?? null;
    const landmarks = subjectGateRef.current.admit(rawLandmarks);
    const worldLandmarks = landmarks ? (detection.worldLandmarks[0] ?? null) : null;

    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawCheckpoints(ctx, checkpointsRef.current, canvas.width, canvas.height);
      if (landmarks) drawSkeleton(ctx, landmarks, canvas.width, canvas.height);
    }

    if (stepRef.current === "capture") frameCoverageRef.current.totalFrames++;
    if (stepRef.current === "capture" && landmarks && worldLandmarks) {
      const ref = deriveSprintReferencePoint(landmarks);
      if (ref) {
        frameCoverageRef.current.framesWithReferencePoint++;
        pointsRef.current.push({ t: now - captureStartRef.current, x: ref.x });
        framesRef.current.push({ t: now - captureStartRef.current, landmarks, worldLandmarks });

        const checkpoints = buildCheckpoints();
        const crossing = checkpoints ? detectSprintCrossings(pointsRef.current, { checkpoints }, drillRecord.values.maxPlausibleSprintSpeedYps) : null;
        if (crossing) {
          finishCapture(crossing);
          return;
        }
      }
    }

    rafRef.current = requestAnimationFrame(tick);
  }

  function finishCapture(crossing: SprintResult, manuallyTimed = false) {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setResult(crossing);
    setTrust(
      crossingTrustScore({
        likelyGlitch: crossing.likelyGlitch,
        ...frameCoverageRef.current,
        crossingFrameGapsMs: crossing.crossingFrameGapsMs,
        totalElapsedSeconds: crossing.totalElapsedSeconds,
        manuallyTimed,
      }),
    );
    setFaults(
      cameraAngle
        ? detectSprintFaults(framesRef.current, cameraAngle, undefined, thresholds ?? DEFAULT_SKILL_FAULT_THRESHOLDS)
        : [],
    );
    changeStep("review");
  }

  // Redraws the skeleton on the review canvas at whatever frame is closest
  // to the video's current scrub position -- same pairing as
  // mechanics-tracker-dialog.tsx's own redrawReviewOverlay: frame timestamps
  // and video time both start counting from the same "Start Capture" moment
  // (captureStartRef), so they line up without any extra syncing.
  // THE RUN IS KEPT EVEN WHEN NO CROSSING WAS FOUND (Rule #1, 2026-11-29). The capture step's only
  // button used to be Cancel, which threw the recording away: a sprint whose finish the tracker
  // never saw could not be saved at all. Stop now goes to the same mark-it-by-hand step the
  // iPhone dialog and the web sled have had, and a take with no clip to scrub can still be saved
  // without a time.
  function stopCaptureManually() {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    manualStartRef.current = null;
    setManualStartTime(null);
    changeStep("manual");
  }

  function markManualStart() {
    const at = manualVideoRef.current?.currentTime;
    if (at == null) return;
    manualStartRef.current = at;
    setManualStartTime(at);
  }

  function markManualFinish() {
    const finishTime = manualVideoRef.current?.currentTime;
    const startTime = manualStartRef.current;
    if (finishTime == null || startTime == null) return;
    const distanceNum = Number(distanceYards) || 0;
    const checkpoints = buildCheckpoints() ?? [{ x: 0 }, { x: 1, segmentDistanceYards: distanceNum }];
    const manualResult = buildManualSprintResult(startTime, finishTime, checkpoints, drillRecord.values.maxPlausibleSprintSpeedYps);
    if (!manualResult) {
      toast.error(t("Finish must be after start, scrub back and try again"));
      return;
    }
    finishCapture(manualResult, true);
  }

  // No time could be marked (no clip to scrub, or the athlete does not want to). The take still
  // gets a row saying so. Sent with NO set number: with one, the server writes over that set's
  // existing row and deletes its clip.
  async function saveWithoutATime() {
    setSaving(true);
    try {
      await saveSkillSession({
        skillAssignmentId,
        skillProgramDayId,
        skillProgramExerciseId,
        trackingLevel: "sprint",
        presetId,
        cameraAngle,
        trackingDiagnostics: emptyTakeDiagnostics(
          "No checkpoint crossing was found and no time was marked by hand.",
          declareObjectSystem("sprint"),
          framesRef.current.map((f) => ({ t: f.t })),
        ),
      });
      toast.info(t("Saved this take without a time."));
      qc.invalidateQueries({ queryKey: ["/api/athlete/skill-day", skillAssignmentId, skillProgramDayId] });
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || t("Could not save sprint session"));
    } finally {
      setSaving(false);
    }
  }

  function redrawReviewOverlay() {
    const video = reviewVideoRef.current;
    const canvas = reviewCanvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.clientWidth || canvas.width;
    canvas.height = video.clientHeight || canvas.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!showSkeleton) return;
    const targetMs = video.currentTime * 1000;
    let closest: PoseFrame | null = null;
    let closestDist = Infinity;
    for (const frame of framesRef.current) {
      const dist = Math.abs(frame.t - targetMs);
      if (dist < closestDist) {
        closestDist = dist;
        closest = frame;
      }
    }
    if (closest) drawSkeleton(ctx, closest.landmarks, canvas.width, canvas.height);
  }

  function handleCanvasClick(e: React.MouseEvent<HTMLCanvasElement>) {
    if (step !== "calibrate" || checkpointsRef.current.length >= preset.tapCount) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const normalizedX = (e.clientX - rect.left) / rect.width;
    checkpointsRef.current = [...checkpointsRef.current, normalizedX];
    setCheckpointCount(checkpointsRef.current.length);
  }

  function resetCheckpoints() {
    checkpointsRef.current = [];
    setCheckpointCount(0);
  }

  function selectPreset(next: SprintPreset) {
    setPresetId(next.id);
    if (next.distanceYards != null) setDistanceYards(String(next.distanceYards));
    resetCheckpoints();
  }

  // Builds the checkpoint list detectSprintCrossings needs from whatever
  // the athlete has physically tapped so far -- null until there are
  // enough taps (and, for a 2-tap preset, a real distance) to mean
  // anything. A 3-tap preset (5-10-5 shuttle) expands its 3 taps into the
  // full 4-checkpoint calibration checkpointsForShuttleTaps builds; a
  // 2-tap preset is just the two tapped points with the whole distance on
  // the second.
  function buildCheckpoints(): SprintCheckpoint[] | null {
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
    pointsRef.current = [];
    frameCoverageRef.current = { totalFrames: 0, framesWithReferencePoint: 0 };
    framesRef.current = [];
    captureStartRef.current = performance.now();
    changeStep("capture");

    // Opt-in recording, mirroring mechanics-tracker-dialog.tsx's pattern --
    // captured locally the same way, uploaded only if the athlete checks
    // "save clip for coach" at review, discarded otherwise. Sprint has no
    // separate Start/Stop for this since "Start Capture" already marks the
    // moment the athlete takes off, and finishCapture (triggered by
    // detectSprintCrossings, not a manual Stop) is the natural place to end
    // it.
    const stream = streamRef.current;
    if (stream) {
      chunksRef.current = [];
      discardRecordingRef.current = false;
      const mimeType = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : undefined;
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        if (discardRecordingRef.current) return;
        const blob = new Blob(chunksRef.current, { type: recordedVideoType(recorder, mimeType) });
        recordedBlobRef.current = blob;
        setVideoUrl(URL.createObjectURL(blob));
      };
      recorderRef.current = recorder;
      recorder.start();
    }
    recordingTimeoutRef.current = setTimeout(() => {
      if (stepRef.current === "capture") stopCaptureManually();
    }, MAX_RECORDING_MS);
  }

  function retry() {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    manualStartRef.current = null;
    setManualStartTime(null);
    if (recorderRef.current?.state === "recording") {
      discardRecordingRef.current = true;
      recorderRef.current.stop();
    }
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
    changeStep("calibrate");
  }

  const saveMutation = async () => {
    if (!result) return;
    setSaving(true);
    try {
      // Opt-in only, same as mechanics -- the clip is uploaded here for the
      // first time, right before saving the session, never during capture.
      // If the athlete never checks the box, recordedBlobRef is simply
      // discarded when the dialog closes and no video ever leaves the
      // device.
      let uploadedVideoUrl: string | null = null;
      let queuedForWifi = false;
      if (saveClipForCoach && recordedBlobRef.current) {
        // Same trail-and-badge burn bar-tracker-dialog.tsx's saved clips
        // already get -- see burnTrackingOverlay's own comment on why
        // trailIndices is just whatever point the caller wants traced (the
        // hip midpoint here, matching deriveSprintReferencePoint's live
        // tracking) rather than something this module has to know about
        // sprint mode specifically. Cosmetic only -- any failure falls back
        // to the plain recorded clip, same as bar-tracker-dialog.tsx's own
        // fallback.
        let videoToUpload: Blob = recordedBlobRef.current;
        if (framesRef.current.length > 0) {
          try {
            // Split times run from the START LINE; the overlay places badges
            // on the video's own clock. Without the offset every badge was
            // drawn early by however long the athlete spent walking up to
            // the line after hitting record.
            const startCrossingMs = result.startCrossingT ?? 0;
            let elapsedMs = 0;
            const checkpointMarkers: OverlayRepMarker[] = result.splits.map((split) => {
              elapsedMs += split.elapsedSeconds * 1000;
              // The FINISH is always the last split, regardless of how many
              // checkpoints a preset's calibration expands to (a 3-tap
              // shuttle's 4 checkpoints, or a 2-tap sprint's 2) -- comparing
              // against the raw tap count here would mislabel a shuttle's
              // middle crossing as the finish.
              const isFinish = split === result.splits[result.splits.length - 1];
              return {
                // Where it belongs in the video...
                startMs: startCrossingMs + elapsedMs,
                // ...while the number shown stays the split time the athlete
                // actually ran, measured from the start line.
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
        trackingDiagnostics: { outcome: "tracked", sampling: measureTraceSampling(framesRef.current), objectSystem: declareObjectSystem("sprint"), calibration: { scaleFactor: null, liftRecord: recordDiagnostics(drillRecord).liftRecord } },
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

  // Only offered for a straight-line sprint in the ballpark of the standard
  // 40 -- a 5-10-5 shuttle's total (20yd across 3 legs) never lands in this
  // range, so this naturally never offers to save a shuttle time as a
  // 40-yard dash.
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Timer className="h-5 w-5 text-teal-400" />
            {drillName}
          </DialogTitle>
        </DialogHeader>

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
            <DialogFooter>
              <Button disabled={!cameraAngle} onClick={() => changeStep("calibrate")}>
                {t("Continue")}
              </Button>
            </DialogFooter>
          </div>
        )}

        {(step === "calibrate" || step === "capture") && (
          <div className="space-y-3">
            {cameraError && <p className="text-sm text-destructive">{t(cameraError)}</p>}
            {modelLoading && !cameraError && (
              <p className="text-sm text-muted-foreground">{t("Loading tracking model…")}</p>
            )}
            <div ref={cameraChromeContainerRef} className="relative overflow-hidden rounded-md bg-black">
              <video ref={videoRef} autoPlay playsInline muted className="w-full" />
              <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                className={cn("absolute inset-0 h-full w-full", step === "calibrate" && "cursor-crosshair")}
              />
              {/* "capture" only, not "calibrate" -- that step's own canvas onClick above marks
                  checkpoint taps, and a tap-to-focus ring flashing over the same gesture would
                  read as visual noise on top of an already-meaningful tap. */}
              <WebCameraChrome containerRef={cameraChromeContainerRef} videoTrackRef={videoTrackRef} active={step === "capture"} />
            </div>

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
                />
                <p className="text-sm text-muted-foreground">
                  {preset.tapCount === 3 ? (
                    <>
                      {t("Tap the video at")} <strong>{t("center")}</strong>{t(", then each")} <strong>{t("cone")}</strong> {t("in the order you'll run to them ({checkpointCount}/3 marked).", { checkpointCount })}</>
                  ) : preset.tapCount === 1 ? (
                    <>
                      {t("Tap the video where the")} <strong>{t("start/finish line")}</strong> {t("is, the 3-cone starts and ends at the same spot ({checkpointCount}/1 marked).", { checkpointCount })}</>
                  ) : (
                    <>
                      {t("Tap the video where the")} <strong>{t("start line")}</strong> {t("is, then where the")}{" "}
                      <strong>{t("finish line")}</strong> {t("is ({checkpointCount}/2 marked).", { checkpointCount })}</>
                  )}
                </p>
                <div className="flex items-end gap-2">
                  {preset.id === "custom" && (
                    <div className="flex-1 space-y-1.5">
                      <Label>{t("Distance (yards)")}</Label>
                      <Input
                        type="number"
                        value={distanceYards}
                        onChange={(e) => setDistanceYards(e.target.value)}
                      />
                    </div>
                  )}
                  <Button variant="outline" onClick={resetCheckpoints} disabled={checkpointCount === 0}>
                    <RotateCcw className="h-4 w-4" />
                    {t("Reset marks")}
                  </Button>
                </div>
                <DialogFooter>
                  <Button
                    disabled={checkpointCount < preset.tapCount || (preset.tapCount === 2 && (Number(distanceYards) || 0) <= 0)}
                    onClick={startCapture}
                  >
                    <Play className="h-4 w-4" />
                    {t("Start Capture")}
                  </Button>
                </DialogFooter>
              </>
            )}

            {step === "capture" && (
              <>
                <p className="text-sm text-teal-400">
                  {preset.tapCount === 3
                    ? t("Recording, run through all three markers now.")
                    : preset.tapCount === 1
                      ? t("Recording, run through the full drill, finishing back through the marker now.")
                      : t("Recording, run through both markers now.")}
                </p>
                <DialogFooter>
                  <Button variant="outline" onClick={retry}>
                    <RotateCcw className="h-4 w-4" />
                    {t("Cancel")}
                  </Button>
                  <Button onClick={stopCaptureManually}>
                    <Square className="h-4 w-4" />
                    {t("Stop Recording")}
                  </Button>
                </DialogFooter>
              </>
            )}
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
              <Button variant="outline" className="flex-1" onClick={markManualStart} disabled={!videoUrl}>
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
              <Button variant="secondary" onClick={saveWithoutATime} disabled={saving}>
                {t("Save without a time")}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === "review" && result && (
          <div className="space-y-4">
            {videoUrl && (
              <>
                <div className="relative overflow-hidden rounded-md bg-black">
                  <video
                    ref={reviewVideoRef}
                    src={resolveApiUrl(videoUrl)}
                    playsInline
                    controls
                    className="w-full"
                    onLoadedMetadata={redrawReviewOverlay}
                    onTimeUpdate={redrawReviewOverlay}
                    onSeeked={redrawReviewOverlay}
                  />
                  <canvas ref={reviewCanvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowSkeleton((v) => !v);
                    requestAnimationFrame(redrawReviewOverlay);
                  }}
                >
                  {showSkeleton ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showSkeleton ? t("Hide Skeleton") : t("Show Skeleton")}
                </Button>
              </>
            )}
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-4 text-center">
              <div>
                <p className="text-2xl font-bold text-teal-400">{result.totalElapsedSeconds.toFixed(2)}s</p>
                <p className="text-xs text-muted-foreground">{t("Elapsed time")}</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{result.avgSpeedYardsPerSec.toFixed(1)}</p>
                <p className="text-xs text-muted-foreground">
                  {t("Yards / sec")}
                  {preset.id === "3-cone" && (
                    <span className="block text-[10px] normal-case">{t("(approximate, path isn't a straight line)")}</span>
                  )}
                </p>
              </div>
            </div>

            {result.likelyGlitch && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t("This time looks faster than any human has ever run, almost certainly a tracking glitch, not a real split. Recommend retaking before saving.")}
              </div>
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
                <Checkbox
                  checked={saveClipForCoach}
                  onCheckedChange={(c) => setSaveClipForCoach(c === true)}
                />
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
