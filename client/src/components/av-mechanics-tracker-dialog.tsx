import { saveSkillSession } from "@/lib/skill-session-sync";
import { analysisFailedDiagnostics } from "@/lib/tracking-diagnostics";
import { measureTraceSampling, type TraceSampling } from "@/lib/trace-sampling";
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
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { apiRequest, ApiError, getJson } from "@/lib/queryClient";
import { isAvPreviewPlatform, type PoseFrame as NativePoseFrame } from "@/lib/native-av-preview";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import { visionJointsToWorldLandmarks } from "@/lib/vision-body-landmarks";
import { calibrateFromFrames, reconcileScaleEstimates, scaleWorldLandmarks } from "@/lib/pose-tracking";
import { bodyScaleFallbacks } from "@/lib/body-scale-fallback";
import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { objectClassForSkillType } from "@shared/drill-object-class";
import { overwatchForRecord, recordDiagnostics } from "@/lib/take-record";
import type { AvAnalysisResult } from "@/lib/native-av-preview";
import {
  analyzeMechanics,
  detectMechanicsFaults,
  type MechanicsCameraAngle,
  type MechanicsFrame,
  type MechanicsMode,
  type MechanicsResult,
  type MechanicsFault,
} from "@/lib/mechanics-tracking";
import type { Landmark } from "@mediapipe/tasks-vision";
import {
  DEFAULT_SKILL_FAULT_THRESHOLDS,
  type SkillFaultThresholds,
} from "@shared/skill-fault-thresholds";
import { toast } from "sonner";
import { skillCameraProfile } from "@shared/skill-camera-profile";
import { AlertTriangle, Play, Square, RotateCcw, Check, Activity, XCircle } from "lucide-react";
import { SuggestedCorrective } from "@/components/suggested-corrective";
import { videoFilenameForBlob } from "@/lib/video-recording";
import { uploadOrQueueVideo } from "@/lib/video-offline-store";

import { useT } from "@/i18n";
import { lidarFloorWitness, type LidarFloorCapture } from "@/lib/lidar-floor-witness";
type Step = "warning" | "capture" | "analyzing" | "review";

const MIN_TRACKED_FRAMES = 6;

/** AVFoundation + Vision twin of ar-mechanics-tracker-dialog.tsx (which stays completely
 * untouched, per the plan's staged-rollout scope) -- the third real tracker on the new
 * pipeline, for throw mode specifically (baseball/football pitching/throwing mechanics). No
 * implement to follow -- arm-slot/release-point/wrist-speed are all bare-arm measurements --
 * so this needed no new native object-tracking work, same low-risk pattern as Jump.
 *
 * One real difference from the ARKit version, which this dialog's own analysis can't just
 * inherit: the ARKit dialog applies NO height calibration at all -- it accepts ARKit/
 * MediaPipe's population-average real-meters approximation as good enough for every metric,
 * calibrated or not. That's a legitimate choice for ARKit (an uncorrected worldLandmarks
 * reading is still roughly real-world scale), but Vision's pixel-space worldLandmarks (see
 * vision-body-landmarks.ts) have no metric meaning at all without calibration -- see
 * computePixelToMeterScale's own comment. mechanics-tracking.ts's metrics split cleanly here:
 * angle/percentage/timing-based ones (hip-shoulder separation, hip rotation, arm slot,
 * sequencing, weight transfer %, set-point pause, knee-bend depth) are scale-invariant and
 * stay valid regardless -- only peakWristSpeedMps/strideLengthM/releaseHeightM are genuinely
 * scale-dependent, and those three specifically get nulled out (not silently reported as
 * meaningless pixel-derived numbers) whenever this take couldn't calibrate, rather than
 * discarding the whole capture the way av-jump-tracker-dialog.tsx has to (jump's entire value
 * is a scale-dependent height number; mechanics has a much richer scale-invariant core).
 *
 * Camera/recording/analysis plumbing comes from useAvBodyTracking (shared with every other AV
 * tracker dialog) -- what's left here is purely mechanics-specific: the camera-angle warning
 * step, the too-short-capture gate, calibration application, analyzeMechanics, and the
 * review/save flow. */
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
const MECHANICS_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 24 } as const;

export function AvMechanicsTrackerDialog({
  open,
  onOpenChange,
  drillName,
  skillType,
  mode,
  actionLabel: actionLabelProp,
  heightIn,
  skillAssignmentId,
  skillProgramDayId,
  skillProgramExerciseId,
  date,
  setNumber,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  drillName: string;
  /** Drives the per-drill camera guidance shown on the angle picker. Optional so an existing
   * caller without it keeps working on the generic text. */
  skillType?: string | null;
  mode: MechanicsMode;
  actionLabel?: string;
  heightIn?: number | null;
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
  const qc = useQueryClient();
  const samplingRef = useRef<TraceSampling | null>(null);
  // THE FOURTH CAMERA SYSTEM (2026-11-29): what the LiDAR floor scan read on this take, held for
  // the save, which happens later. See lidar-floor-witness.ts.
  const lidarFloorRef = useRef<ReturnType<ReturnType<typeof lidarFloorWitness>["record"]> | null>(null);
  const scaleSourceRef = useRef<"height" | "lidar" | "both" | "shoulder_width" | "body_3d" | "depth" | null>(null);
  const scaleFactorRef = useRef<number | null>(null);
  // What the rulers said and how the blend weighed them, and the object lock's record, held for
  // the save, which happens later.
  const scaleRecordRef = useRef<Record<string, unknown> | null>(null);
  const objectLockRef = useRef<{ objectLock: AvAnalysisResult["objectLock"] | null; objectLockSecondary: AvAnalysisResult["objectLockSecondary"] | null } | null>(null);
  // THIS DRILL'S OWN NUMBERS (2026-12-11), resolved by the drill's exact name: the wrist-speed
  // ceiling, the ruler uncertainties, overwatch's settings. Every record holds the shared values
  // today. See shared/camera-tunables-by-lift.ts.
  const drillRecord = cameraTunablesFor(drillName, null, TRACKER_FOR_TRACKING_LEVEL.mechanics ?? "mechanics");
  const { arbiterTunables } = overwatchForRecord(drillRecord);
  // THE OBJECT THIS DRILL HAS, WHEN THE DETECTOR KNOWS IT (shared/drill-object-class.ts). A
  // witness for overwatch and a record in the export; no mechanics number is read from it.
  const objectClass = objectClassForSkillType(skillType);
  const objectSystem = declareObjectSystem("av_mechanics", { coreMlClass: objectClass });
  const recordedBlobRef = useRef<Blob | null>(null);

  const stepRef = useRef<Step>("warning");
  const [step, setStepState] = useState<Step>("warning");
  function changeStep(next: Step) {
    stepRef.current = next;
    setStepState(next);
  }
  const profile = skillCameraProfile(skillType, drillName);
  const [cameraAngle, setCameraAngle] = useState<MechanicsCameraAngle | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [result, setResult] = useState<MechanicsResult | null>(null);
  const [uncalibrated, setUncalibrated] = useState(false);
  const [faults, setFaults] = useState<MechanicsFault[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveClipForCoach, setSaveClipForCoach] = useState(false);
  const [favoriteClip, setFavoriteClip] = useState(false);

  const {
    containerRef,
    supported,
    supportError,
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
  } = useAvBodyTracking(open && step === "capture");

  const { data: thresholds } = useQuery<SkillFaultThresholds>({
    queryKey: ["/api/athlete/skill-fault-thresholds", skillAssignmentId],
    queryFn: () => getJson(`/api/athlete/skill-fault-thresholds?skillAssignmentId=${skillAssignmentId}`),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    changeStep("warning");
    setCameraAngle(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setResult(null);
    setUncalibrated(false);
    setFaults([]);
    setSaveClipForCoach(false);
    setFavoriteClip(false);
    recordedBlobRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleStop() {
    changeStep("analyzing");
    const result = await stopRecordingAndAnalyze({ liftName: drillName, arbiterTunables, trackingMode: objectClass ?? undefined });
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
        trackingLevel: "mechanics",
        trackingDiagnostics: analysisFailedDiagnostics(failure, objectSystem),
      }).catch(() => {
        // The retry below is the athlete's next move either way; the row is best-effort.
      });
      toast.error(t("Couldn't finish analyzing this take. It was saved without numbers."));
      // Error/cancellation already reported by the hook -- back to capture so the coach can
      // just try again rather than getting stuck on a dead-end step.
      changeStep("capture");
      return;
    }
    finishCapture(
      result.blob,
      result.rawFrames.map((f) => ({ t: f.timestamp * 1000, worldLandmarks: visionJointsToWorldLandmarks(f) })),
      result.rawFrames,
      result.recordingStats,
      result.captureDeviceInfo.activeFormat,
    );
  }

  function finishCapture(
    blob: Blob,
    rawFrames: { t: number; worldLandmarks: Landmark[] }[],
    nativeRawFrames: NativePoseFrame[],
    recording: LidarFloorCapture & Pick<AvAnalysisResult, "objectLock" | "objectLockSecondary">,
    activeFormat: string | null | undefined,
  ) {
    objectLockRef.current = { objectLock: recording.objectLock ?? null, objectLockSecondary: recording.objectLockSecondary ?? null };
    // A SHORT CAPTURE IS STILL A CAPTURE. This used to toast and send the athlete back to the
    // camera with nothing saved -- a refusal (Rule #1). The analysis runs on whatever frames
    // there are; every number it cannot compute comes back null, which the review already
    // draws as "not measured". The athlete is told it was short, not what to do about it.
    if (rawFrames.length < MIN_TRACKED_FRAMES) {
      toast.info(t("That capture was short, so most numbers will be blank. What was tracked is kept."));
    }

    const heightScale = calibrateFromFrames(rawFrames, heightIn);
    // EVERY RULER, HELD AGAINST THE OTHERS (2026-12-11). This tracker used LiDAR alone when it had
    // a reading and the height ruler alone otherwise, so nothing ever checked either. It now runs
    // the same blend the bar, jump, kettlebell, med ball and swing trackers run
    // (reconcileScaleEstimates): height, the 3D skeleton and shoulder breadth beside LiDAR. LiDAR
    // still leads when it has a reading; the rulers that agree with it are averaged in, and
    // overwatch lets it go only when nothing agrees with it and two other rulers agree with each
    // other. With no LiDAR the body rulers are weighed against each other. Each ruler's
    // uncertainty is this drill's own (drillRecord). With no ruler at all the three numbers that
    // need a scale come back blank and the take still saves, as before.
    // THIS MOVES THE THREE SCALED NUMBERS (wrist speed, stride length, release height) on takes
    // where a second ruler exists; none of them has been held against a sensor either way.
    const tune = drillRecord.values;
    const bodyFallbacks = bodyScaleFallbacks(nativeRawFrames, rawFrames, heightIn, "standing", {
      maxShoulderSpanSpread: tune.maxShoulderSpanSpread,
      biacromialToleranceFraction: tune.biacromialToleranceFraction,
      body3DCorrectedUncertainty: tune.body3DCorrectedUncertainty,
    });
    // A throw or a stride stands tall at some point: the head gives the distance with no feet seen.
    const lidar = lidarFloorWitness({ recording, activeFormat, frames: nativeRawFrames, heightIn, standsUpright: true, exercise: drillName });
    const scaleVerdict = reconcileScaleEstimates(
      [
        ...(heightScale != null ? [{ source: "height" as const, scale: heightScale, uncertaintyFraction: tune.heightRulerUncertainty }] : []),
        ...bodyFallbacks.candidates,
        ...(lidar.estimate ? [lidar.estimate] : []),
      ],
      tune.maxScaleAgreementTolerance,
    );
    const scaleFactor = scaleVerdict.scale ?? lidar.estimate?.scale ?? heightScale ?? null;
    scaleFactorRef.current = scaleFactor;
    scaleSourceRef.current = (scaleVerdict.agreedSources.length > 1 ? "both" : (scaleVerdict.agreedSources[0] ?? null)) as typeof scaleSourceRef.current;
    lidarFloorRef.current = lidar.record([
      ...(heightScale != null ? [{ source: "height", scale: heightScale }] : []),
      ...bodyFallbacks.candidates,
    ]);
    scaleRecordRef.current = {
      scaleCandidates: [
        ...(heightScale != null ? [{ source: "height", scale: heightScale, measured: null, samples: null }] : []),
        ...bodyFallbacks.diagnostics,
        ...(lidar.estimate ? [{ source: "lidar", scale: lidar.estimate.scale, measured: null, samples: null }] : []),
      ].map((c) => ({ ...c, weightPct: scaleVerdict.weights.find((w) => c.source === w.source || c.source.startsWith(`${w.source}:`))?.weightPct ?? 0 })),
      scaleOutliers: scaleVerdict.outliers.map((o) => ({ source: o.source, ratioToChosen: o.ratioToChosen })),
      scaleCorroborated: scaleVerdict.corroborated,
      body3DRuler: bodyFallbacks.body3DRuler,
      shoulderRuler: bodyFallbacks.shoulderRuler,
      ...(scaleVerdict.blendTrace ? { scaleBlend: scaleVerdict.blendTrace } : {}),
    };
    // Phase B: real depth when a frame has it -- see av-bar-tracker-dialog.tsx's own identical
    // comment for the full reasoning. rawFrames/nativeRawFrames are positionally aligned (both
    // derived from the same result.rawFrames via a plain, non-filtering .map()).
    const frames: MechanicsFrame[] = rawFrames.map((f, i) => {
      return {
        t: f.t,
      // Deliberately NOT `body3DLm ?? ...` any more. The 3D bridge returns metres relative to the
      // hip, the 2D one returns absolute image space, and the native plugin only produces 3D on
      // every third frame -- so mixing them per frame put a sawtooth into the trace at a third of
      // the frame rate. See visionBody3DToWorldLandmarks' own comment for the full reasoning and
      // for what recovering the depth properly would take.
        worldLandmarks: scaleFactor != null ? scaleWorldLandmarks(f.worldLandmarks, scaleFactor) : f.worldLandmarks,
      };
    });

    const effectiveThresholds = thresholds ?? DEFAULT_SKILL_FAULT_THRESHOLDS;
    // Measured off the frames the analysis actually ran on, and held for save() -- `frames` is
    // local to this function and the POST happens later. See trace-sampling.ts.
    samplingRef.current = measureTraceSampling(frames);
    const mechanicsResult = analyzeMechanics(frames, mode, effectiveThresholds, tune.maxPlausibleSpeedMps);
    if (scaleFactor == null) {
      // Only the genuinely scale-dependent metrics get nulled -- see this
      // file's own comment on why the rest (angles, percentages, timing)
      // stay valid uncalibrated.
      mechanicsResult.peakWristSpeedMps = null;
      mechanicsResult.strideLengthM = null;
      mechanicsResult.releaseHeightM = null;
    }
    setUncalibrated(scaleFactor == null);
    setResult(mechanicsResult);
    setFaults(cameraAngle ? detectMechanicsFaults(mechanicsResult, cameraAngle, effectiveThresholds) : []);
    recordedBlobRef.current = blob;
    setVideoUrl(URL.createObjectURL(blob));
    changeStep("review");
  }

  function retry() {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setResult(null);
    setUncalibrated(false);
    setFaults([]);
    setSaveClipForCoach(false);
    setFavoriteClip(false);
    setError(null);
    recordedBlobRef.current = null;
    changeStep("capture");
  }

  async function save() {
    if (!result) return;
    setSaving(true);
    try {
      let uploadedVideoUrl: string | null = null;
      let queuedForWifi = false;
      if (saveClipForCoach && recordedBlobRef.current) {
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
            recordedBlobRef.current,
            videoFilenameForBlob(recordedBlobRef.current, "skill-clip"),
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
        trackingLevel: "mechanics",
        // EVERY SKILL CAPTURE NOW SAYS HOW WELL IT WAS SAMPLED. Until 2026-10-07 a skill
        // drill wrote no diagnostics at all -- skill_session_logs had no column for them --
        // so a sprint or mechanics take that went wrong left no account of itself, which is
        // exactly what CLAUDE.md's capture-diagnostics rules exist to prevent. Measured;
        // gates nothing, and an older server that ignores the key still logs the capture.
        trackingDiagnostics: { outcome: "tracked", sampling: samplingRef.current,
          objectSystem,
          objectLock: objectLockRef.current?.objectLock ?? null,
          objectLockSecondary: objectLockRef.current?.objectLockSecondary ?? null,
          calibration: {
            scaleFactor: scaleFactorRef.current, scaleSource: scaleSourceRef.current, lidarFloor: lidarFloorRef.current,
            ...(scaleRecordRef.current ?? {}),
            ...recordDiagnostics(drillRecord),
          },
        },
        // ARC-1 -- the normalized confidence column both capture tracks now
        // share (see skillSessionLogs.trustScorePct's own schema comment).
        trustScorePct: result.trust?.score ?? null,
        cameraAngle,
        faults,
        hipShoulderSeparationDeg: result.hipShoulderSeparationDeg,
        weightTransferPct: result.weightTransferPct,
        hipRotationDeg: result.hipRotationDeg,
        armSlotDeg: result.armSlot?.angleDeg ?? null,
        armSlotLabel: result.armSlot?.label ?? null,
        wellSequenced: result.sequencing.wellSequenced,
        peakWristSpeedMps: result.peakWristSpeedMps,
        strideLengthM: result.strideLengthM,
        elbowExtensionDeg: result.elbowExtensionDeg,
        releaseHeightM: result.releaseHeightM,
        setPointPauseSeconds: result.setPointPauseSeconds,
        kneeBendDepthDeg: result.kneeBendDepthDeg,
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
        toast.success(t("{actionLabel} saved", { actionLabel: t(actionLabel) }));
      }
      // Said out loud, because a queued clip is otherwise indistinguishable from a lost one --
      // the numbers saved either way, and the athlete has no other sign the video is coming.
      if (queuedForWifi) {
        toast.info(t("No Wi-Fi, the clip is saved on your device and uploads once you reconnect."));
      }
      qc.invalidateQueries({ queryKey: ["/api/athlete/skill-day", skillAssignmentId, skillProgramDayId] });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("Could not save this session"));
    } finally {
      setSaving(false);
    }
  }

  const actionLabel = actionLabelProp ?? (mode === "throw" ? "Throw" : "Swing");
  const showsCamera = step === "capture";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-teal-400" />
            {drillName}
          </DialogTitle>
        </DialogHeader>

        {step === "warning" && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{t("Camera angle changes what this can measure. Pick the angle you're actually filming from.")}</p>
            </div>
            {/* "Down the line" is meaningless without saying which line -- the target line in
                golf, the plate-to-pitcher line when hitting, the service box in tennis, the
                throwing direction in shot put. The picker used to name neither angle's position,
                so an athlete guessing wrong did not get a worse number, they got a number
                measuring the axis the analysis is blind to. */}
            <div className="rounded-md border border-border p-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("In frame")}
              </p>
              <p className="mt-0.5">{profile.inFrame}</p>
              <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("One rep")}
              </p>
              <p className="mt-0.5">{profile.oneRep}</p>
            </div>
            <button
              type="button"
              onClick={() => setCameraAngle("face_on")}
              className={cn(
                "w-full rounded-md border p-3 text-left text-sm",
                cameraAngle === "face_on" ? "border-teal-500 bg-teal-950/30" : "border-border",
              )}
            >
              <p className="font-semibold">
                {t("Filming face-on")}
                {profile.preferredAngle === "face_on" && (
                  <span className="ml-2 text-xs font-normal text-teal-600 dark:text-teal-400">
                    {t("Best for this drill")}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{profile.faceOn}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Checks weight transfer and hip rotation. Won't catch separation or sequencing.")}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setCameraAngle("down_the_line")}
              className={cn(
                "w-full rounded-md border p-3 text-left text-sm",
                cameraAngle === "down_the_line" ? "border-teal-500 bg-teal-950/30" : "border-border",
              )}
            >
              <p className="font-semibold">
                {t("Filming down the line")}
                {profile.preferredAngle === "down_the_line" && (
                  <span className="ml-2 text-xs font-normal text-teal-600 dark:text-teal-400">
                    {t("Best for this drill")}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{profile.downTheLine}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {mode === "throw"
                  ? t("Checks hip-shoulder separation and sequencing, plus arm slot. Won't catch weight transfer or hip rotation.")
                  : t("Checks hip-shoulder separation and sequencing. Won't catch weight transfer or hip rotation.")}
              </p>
            </button>
            <DialogFooter>
              <Button disabled={!cameraAngle} onClick={() => changeStep("capture")}>
                {t("Continue")}
              </Button>
            </DialogFooter>
          </div>
        )}

        {(step === "capture" || step === "analyzing") && (
          <div className="space-y-3">
            {error && <p className="text-sm text-destructive">{error}</p>}
            {supported === false && (
              <p className="text-sm text-destructive">
                {t("Camera tracking isn't supported on this device.")}{" "}
                {supportError && <span className="opacity-80">{supportError}</span>}
              </p>
            )}
            {!heightIn && (
              <p className="text-sm text-amber-500">
                {t("Add your height in your profile to get speed/distance numbers from this camera.")}
              </p>
            )}
            <div className="relative aspect-[9/16] overflow-hidden rounded-md bg-black">
              {showsCamera && isAvPreviewPlatform() && (
                <div ref={containerRef} className="absolute inset-0" style={{ background: "transparent" }}>
                  <AvCameraChrome containerRef={containerRef} active={showsCamera} />
                </div>
              )}
              {showsCamera && (
                <div className="absolute left-2 top-2 z-10 select-text space-y-0.5 rounded-md bg-black/60 px-2 py-1 font-mono text-[9px] leading-tight text-white/80">
                  {diagLog.slice(-3).map((line, i) => (
                    <div key={i} className="text-white/60">
                      {line}
                    </div>
                  ))}
                </div>
              )}
              {step === "analyzing" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
                  <p className="text-sm text-white">{t("Analyzing, {analyzedFrames} frames processed…", { analyzedFrames })}</p>
                  <Button variant="outline" size="sm" onClick={cancelAnalysis}>
                    <XCircle className="h-4 w-4" />
                    {t("Cancel")}
                  </Button>
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {recording
                ? t("Recording")
                : step === "analyzing"
                  ? t("Hold on while the recording is analyzed…")
                  : t("Get in frame, then start recording your {value}.", { value: t(actionLabel).toLowerCase() })}
            </p>
            <DialogFooter>
              {step === "capture" && !recording && (
                <Button onClick={() => startRecording({ lidarFloorScan: true, arbiterTunables, trackingMode: objectClass ?? undefined, ...MECHANICS_SENSOR_STRIDES })} disabled={supported === false}>
                  <Play className="h-4 w-4" />
                  {t("Start Recording")}
                </Button>
              )}
              {step === "capture" && recording && (
                <Button variant="secondary" onClick={handleStop}>
                  <Square className="h-4 w-4" />
                  {t("Stop")}
                </Button>
              )}
            </DialogFooter>
          </div>
        )}

        {step === "review" && result && videoUrl && (
          <div className="space-y-4">
            <div className="relative overflow-hidden rounded-md bg-black">
              <video src={videoUrl} playsInline controls className="w-full" />
            </div>

            {uncalibrated && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t("Couldn't calibrate real-world scale this take, speed and distance numbers aren't shown, but angles, sequencing, and timing below are still good.")}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-4 text-center text-sm">
              {result.hipShoulderSeparationDeg != null && (
                <div>
                  <p className="text-xl font-bold text-teal-400">{result.hipShoulderSeparationDeg}°</p>
                  <p className="text-xs text-muted-foreground">{t("Hip-shoulder separation")}</p>
                </div>
              )}
              {result.hipRotationDeg != null && (
                <div>
                  <p className="text-xl font-bold">{result.hipRotationDeg}°</p>
                  <p className="text-xs text-muted-foreground">{t("Hip rotation")}</p>
                </div>
              )}
              {result.weightTransferPct != null && (
                <div>
                  <p className="text-xl font-bold">{result.weightTransferPct}%</p>
                  <p className="text-xs text-muted-foreground">{t("Weight transfer")}</p>
                </div>
              )}
              {result.armSlot && (
                <div>
                  <p className="text-xl font-bold capitalize">{result.armSlot.label}</p>
                  <p className="text-xs text-muted-foreground">{t("Arm slot ({angleDeg}°)", { angleDeg: result.armSlot.angleDeg })}</p>
                </div>
              )}
              {result.peakWristSpeedMps != null && (
                <div>
                  <p className="text-xl font-bold">{result.peakWristSpeedMps} m/s</p>
                  <p className="text-xs text-muted-foreground">
                    {t("Peak wrist speed")}
                    <span className="block text-[10px] normal-case">{t("(proxy for release velocity)")}</span>
                  </p>
                </div>
              )}
              {result.strideLengthM != null && (
                <div>
                  <p className="text-xl font-bold">{result.strideLengthM} m</p>
                  <p className="text-xs text-muted-foreground">{t("Stride length")}</p>
                </div>
              )}
              {result.elbowExtensionDeg != null && (
                <div>
                  <p className="text-xl font-bold">{result.elbowExtensionDeg}°</p>
                  <p className="text-xs text-muted-foreground">{t("Elbow extension at release")}</p>
                </div>
              )}
              {result.releaseHeightM != null && (
                <div>
                  <p className="text-xl font-bold">{result.releaseHeightM} m</p>
                  <p className="text-xs text-muted-foreground">{t("Release height above hips")}</p>
                </div>
              )}
              {result.setPointPauseSeconds != null && (
                <div>
                  <p className="text-xl font-bold">{result.setPointPauseSeconds}s</p>
                  <p className="text-xs text-muted-foreground">{t("Set-point pause")}</p>
                </div>
              )}
              {result.kneeBendDepthDeg != null && (
                <div>
                  <p className="text-xl font-bold">{result.kneeBendDepthDeg}°</p>
                  <p className="text-xs text-muted-foreground">{t("Knee-bend load depth")}</p>
                </div>
              )}
              <div>
                <p className="text-xl font-bold">{result.sequencing.wellSequenced ? t("Good") : t("Out of sync")}</p>
                <p className="text-xs text-muted-foreground">{t("Sequencing")}</p>
              </div>
            </div>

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
            {saveClipForCoach && (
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
              <Button onClick={save} disabled={saving}>
                {saving ? t("Saving…") : t("Save {actionLabel}", { actionLabel: t(actionLabel) })}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
