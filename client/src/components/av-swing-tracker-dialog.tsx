import { runMetricsStep, useCountedCapture } from "@/lib/metrics-step-salvage";
import type { MovementProfile } from "@shared/schema";
import { declareObjectSystem } from "@shared/capture-object-system";
import { logDebug } from "@/lib/debug-console";
import { bodyScaleFallbacks } from "@/lib/body-scale-fallback";
import { separationFrom3D, twoDSeparationIsDegenerate } from "@/lib/rotation-3d";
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
import { Circle, Square, AlertTriangle, X, XCircle } from "lucide-react";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { cameraTunablesFor, TRACKER_FOR_TRACKING_LEVEL } from "@shared/camera-tunables-by-lift";
import { overwatchForRecord, recordDiagnostics } from "@/lib/take-record";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import { visionJointsToWorldLandmarks } from "@/lib/vision-body-landmarks";
import {
  calibrateFromFrames,
  reconcileScaleEstimates,
  calibrationMethodBreakdown,
  scaleWorldLandmarks,
  type PoseFrame,
  type SetTrustScore,
} from "@/lib/pose-tracking";
import { summarizeRotation, type RotationSample } from "@/lib/rotation-tracking";
import { summarizeSwing } from "@/lib/swing-tracking";
import type { Landmark } from "@mediapipe/tasks-vision";
import { videoFilenameForBlob } from "@/lib/video-recording";
import type {
  CaptureDeviceInfo,
  PoseFrame as NativePoseFrame,
  AvObjectLockTelemetry,
} from "@/lib/native-av-preview";
import { analysisFailedDiagnostics, buildTrackingDiagnostics, type TrackingDiagnostics } from "@/lib/tracking-diagnostics";

import { translate, useT } from "@/i18n";
import { lidarFloorWitness, type LidarFloorCapture } from "@/lib/lidar-floor-witness";
import { HEAD_HEIGHT_ERROR_M } from "@/lib/lidar-floor-ruler";
// Was defined in ar-swing-tracker-dialog.tsx (the now-deleted ARKit dialog this one replaced)
// and imported from there -- moved here, its one remaining consumer, now that the ARKit path
// is gone.
export type SwingSetMetrics = {
  peakSeparationDeg: number | null;


  tempoRatio: number | null;
  backswingMs: number | null;
  downswingMs: number | null;
  headSwayCm: number | null;
  rotationTrace: RotationSample[];
};

/* THE SENSOR STRIDES THIS TRACKER NEVER SET, AND THE OBJECT CLASS ITS LIVE PATH NEVER ASKED FOR.
 *
 * Audit 2026-10-05 against Rule #5 (all three camera systems, every lift). Two gaps, both of
 * them silent:
 *
 *   - startRecording() was called with no trackingMode, so AvCoreMlImplementDetector.targetLabel
 *     returned nil and the LIVE path ran no object detection at all -- the class was named only
 *     on analyzeRecording, which is the fallback path. A take that stayed live therefore had one
 *     witness and nothing for overwatch to arbitrate, which is the same hole the 2026-10-04 box
 *     jump fell into.
 *   - no strides were passed, so the native defaults applied: the 3D pose every 9th frame and
 *     HAND POSE ON EVERY FRAME. That is the most expensive possible setting, chosen by omission
 *     rather than on purpose, on a tracker whose output reads neither sensor densely.
 *
 * 120 and 12 are the bar tracker's numbers (BAR_SENSOR_STRIDES), in raw frames: the 3D pose
 * about once a second at 120fps, hand pose ten times a second for the grip. Rule #3 -- these
 * THIN the sensors, they do not switch anything off, and body3DPhaseOffset keeps the two off the
 * same frame. */
const SWING_SENSOR_STRIDES = { body3DStride: 120, handPoseStride: 12 } as const;

export type AvSwingSetMetrics = SwingSetMetrics & {
  trust: SetTrustScore | null;
  captureDeviceInfo: CaptureDeviceInfo | null;
  trackingDiagnostics?: TrackingDiagnostics | null;
};

const EMPTY_SWING_METRICS: AvSwingSetMetrics = {
  peakSeparationDeg: null,
  tempoRatio: null,
  backswingMs: null,
  downswingMs: null,
  headSwayCm: null,
  rotationTrace: [],
  trust: null,
  captureDeviceInfo: null,
  trackingDiagnostics: null,
};

/** AVFoundation + Vision twin of ar-swing-tracker-dialog.tsx (which stays completely
 * untouched, per the plan's staged-rollout scope) -- the fourth real tracker on the new
 * pipeline. Same "no implement to follow" reasoning as Jump/Mechanics: rotation (shoulder/hip
 * separation), tempo, and head sway are all body-joint measurements, deliberately not
 * tracking the club/bat itself (see ar-swing-tracker-dialog.tsx's own comment on why that's
 * separate, harder, unvalidated work) -- so this needed no new native object-tracking risk.
 *
 * Only headSwayCm is genuinely scale-dependent (a real centimeter distance); peakSeparationDeg
 * is an angle and tempoRatio/backswingMs/downswingMs are timing -- all scale-invariant, same
 * split reasoning as av-mechanics-tracker-dialog.tsx. headSwayCm alone gets nulled out when
 * this take couldn't calibrate; everything else stays valid regardless.
 *
 * Also matches the ARKit original's own shape in one more way worth calling out: neither
 * dialog has a review step -- stopTracking computes metrics and calls onCapture directly,
 * closing the dialog immediately, same as here (SwingSetMetrics displays wherever the caller
 * puts it after the fact, not inside this dialog).
 *
 * Camera/recording/analysis plumbing comes from useAvBodyTracking (shared with every other AV
 * tracker dialog) -- what's left here is purely swing-specific: calibration application,
 * summarizeRotation/summarizeSwing, and the save/upload flow. */

type OnCaptureFn = (metrics: AvSwingSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null) => void;

export function AvSwingTrackerDialog({
  open,
  onOpenChange,
  exerciseName,
  sport,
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
  sport: "golf" | "baseball";
  heightIn?: number | null;
  recordVideo?: boolean;
  /** The active MovementProfile for this capture mode, when an admin has applied one --
   * see shared/schema.ts's movementProfiles. Null/undefined, and every null field on it,
   * mean "use this file's own default", so a profile can tune one threshold without
   * restating the rest. */
  movementProfile?: MovementProfile | null;
  onCapture: (metrics: AvSwingSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null, forSetNumber?: number) => void;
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
    cameraTunablesFor(exerciseName, null, sport === "golf" ? TRACKER_FOR_TRACKING_LEVEL.golf_swing ?? "golf_swing" : TRACKER_FOR_TRACKING_LEVEL.baseball_swing ?? "baseball_swing"),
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
  const label = sport === "golf" ? "Golf Swing" : "Baseball Swing";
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

  async function stopTracking() {
    // Starts the upload the instant the recording exists rather than after analysis also
    // finishes, so the two run concurrently -- see use-av-body-tracking.ts's own onBlobReady
    // comment. finishTracking's own two upload branches below both just await this same
    // in-flight upload instead of starting a fresh one once they're ready for it.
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
      // Same gap as the kettlebell dialog, audited the same day: no trackingMode meant the
      // detector was inert for every golf and baseball swing ever filmed, so the body tracker
      // carried the take alone and overwatch had nothing to hold it against.
      //
      // The BALL rather than the club or the bat, and that is the better half of the trade:
      // "golf_ball" and "baseball" are both classes the model knows, neither is occluded by the
      // athlete's own body at the moment that matters, and both are objects whose real diameter
      // is fixed by the rules of the sport -- which makes them a scale reference as well as a
      // tracking target. A club head is none of those things.
      trackingMode: sport === "golf" ? "golf_ball" : "baseball",
      onBlobReady: recordVideo
        ? (blob) => {
            setSaving(true);
            setUploadProgress(0);
            const filename = videoFilenameForBlob(blob, "form-check");
            uploadPromise = uploadOrQueueVideo(blob, filename, videoContext ?? { label }, setUploadProgress);
          }
        : undefined,
    });
    if (!result) {
      // Analysis failed or was cancelled, but the upload above doesn't know or care -- it never
      // depended on analysis succeeding. Left alone it would still finish in the background with
      // no set to attach it to, so wait for it and hand it over anyway, same "the clip is worth
      // keeping even without numbers" reasoning as finishTracking's own failure branch below.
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
        { ...EMPTY_SWING_METRICS, trackingDiagnostics: analysisFailedDiagnostics(lastAnalysisFailure(), declareObjectSystem("av_swing", { coreMlClass: sport === "golf" ? "golf_ball" : "baseball" })) },
        salvagedVideoUrl,
      );
      setSaving(false);
      onOpenChange(false);
      return;
    }
    await runMetricsStep({
      run: () =>
        finishTracking(
          result.blob,
          result.rawFrames.map((f) => ({ t: f.timestamp * 1000, worldLandmarks: visionJointsToWorldLandmarks(f) })),
          result.skeletonFrames,
          result.captureDeviceInfo,
          result.rawFrames,
          result.recordingStats,
          uploadPromise,
        ),
      handedUp: () => counted.handedUpFor(capturedSetRef.current ?? undefined),
      framesRead: result.rawFrames.length,
      uploadPromise,
      log: (line) => logDebug("CAM", line),
      salvage: (failure, videoUrl) => {
        toast.error(t("Couldn't finish analyzing this take. The set was saved without numbers."));
        onCapture({ ...EMPTY_SWING_METRICS, trackingDiagnostics: analysisFailedDiagnostics(failure, declareObjectSystem("av_swing", { coreMlClass: sport === "golf" ? "golf_ball" : "baseball" })) }, videoUrl, result.skeletonFrames);
        setSaving(false);
      },
    });
  }

  async function finishTracking(
    blob: Blob,
    rawFrames: { t: number; worldLandmarks: Landmark[] }[],
    skeletonFrames: PoseFrame[],
    captureDeviceInfo: CaptureDeviceInfo,
    nativeRawFrames: NativePoseFrame[],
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
    // THE SHARED RULERS THIS DIALOG NEVER HAD. Audit 2026-10-05 against Rule #5: every other AV
    // tracker reconciles several scale candidates and this one had exactly ONE -- the athlete's
    // standing height -- with no reconcile, no 3D ruler and no shoulder ruler. A golf or baseball
    // swing is filmed from the side with the feet often out of frame, which is precisely the
    // framing that single ruler fails on, and when it failed there was nothing behind it.
    // bodyScaleFallbacks is the piece the 2026-09-29 audit already built for exactly this.
    const heightScale = calibrateFromFrames(rawFrames, heightIn);
    // THIS SWING'S OWN NUMBERS. Wired 2026-10-20; before that every ruler uncertainty here came
    // off the shared module constants. Scott: "I want everything separate, everything needs its
    // own place." Golf and baseball are SEPARATE identities in the registry and always were (both
    // in FilmingTracker, both with their own 15 m/s grip ceiling) -- `sport` is what tells them
    // apart, and it decides which record this take reads. Moves no number: every field resolves
    // to the constant this file read before.
    const liftTunables = cameraTunablesFor(
      exerciseName,
      null,
      sport === "golf" ? TRACKER_FOR_TRACKING_LEVEL.golf_swing ?? "golf_swing" : TRACKER_FOR_TRACKING_LEVEL.baseball_swing ?? "baseball_swing",
    );
    const t = liftTunables.values;
    const bodyFallbacks = bodyScaleFallbacks(nativeRawFrames, rawFrames, heightIn, undefined, {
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
      frames: nativeRawFrames,
      heightIn,
      measureAt: "wrists",
      // A golf or batting stance is never fully tall, so the head's height is stated loosely.
      standsUpright: true,
      headHeightErrorM: HEAD_HEIGHT_ERROR_M.athleticStance,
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
    const scaleFactor = scaleVerdict.scale ?? heightScale;
    const lidarFloor = lidar.record([
      ...(heightScale != null ? [{ source: "height", scale: heightScale }] : []),
      ...bodyFallbacks.candidates,
    ]);
    const calibrationFrames = calibrationMethodBreakdown(rawFrames);

    // HIP-SHOULDER SEPARATION FROM REAL DEPTH -- see rotation-3d.ts. This dialog's own comment
    // has warned since it was written that the metric needs genuine z, and on the native path
    // every 2D landmark carries z: 0, so rotation-tracking.ts's atan2(0, dx) is exactly 0 or 180
    // on every frame: the headline number has not been measuring rotation on iPhone at all.
    // RECORDED AS A PEER, not substituted (Rule #3): the next sensor-paired swing decides.
    const rotation3D = separationFrom3D(nativeRawFrames);

    // Phase B: real depth when a frame has it -- see av-bar-tracker-dialog.tsx's own identical
    // comment for the full reasoning. This is the highest-value dialog for this swap: without
    // real z, computeSeparationDeg's atan2(z-difference, x-difference) degenerates to reading
    // almost pure x -- a rotating athlete's shoulder/hip line barely changes its OWN x-span, so
    // peakSeparationDeg's whole premise depends on genuine z variation existing at all.
    const frames: PoseFrame[] = rawFrames.map((f, i) => {
      return {
        t: f.t,
        landmarks: [],
      // Deliberately NOT `body3DLm ?? ...` any more. The 3D bridge returns metres relative to the
      // hip, the 2D one returns absolute image space, and the native plugin only produces 3D on
      // every third frame -- so mixing them per frame put a sawtooth into the trace at a third of
      // the frame rate. See visionBody3DToWorldLandmarks' own comment for the full reasoning and
      // for what recovering the depth properly would take.
        worldLandmarks: scaleFactor != null ? scaleWorldLandmarks(f.worldLandmarks, scaleFactor) : f.worldLandmarks,
      };
    });

    const rotation = summarizeRotation(frames, movementProfile);
    const swing = summarizeSwing(frames, movementProfile);
    const metrics: AvSwingSetMetrics | null =
      rotation || swing.phases
        ? {
            peakSeparationDeg: rotation?.peakSeparationDeg ?? null,
            tempoRatio: swing.phases?.tempoRatio ?? null,
            backswingMs: swing.phases?.backswingMs ?? null,
            downswingMs: swing.phases?.downswingMs ?? null,
            // Only headSwayCm is scale-dependent -- see this file's own comment.
            headSwayCm: scaleFactor != null ? swing.headSwayCm : null,
            rotationTrace: rotation?.trace ?? [],
            trust: rotation?.trust ?? null,
            captureDeviceInfo,
            trackingDiagnostics: buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_swing", { coreMlClass: sport === "golf" ? "golf_ball" : "baseball" }),
              outcome: "tracked",
              rawFrames: nativeRawFrames,
              recording: recordingStats,
              objectLock: recordingStats.objectLock ?? null,
              objectLockSecondary: recordingStats.objectLockSecondary ?? null,
              calibration: {
                scaleFactor,
                ...calibrationFrames,
                scaleSource: scaleVerdict.agreedSources.length > 1 ? "both" : (scaleVerdict.agreedSources[0] ?? null),
                scaleCandidates: bodyFallbacks.diagnostics,
                scaleCorroborated: scaleVerdict.corroborated,
      // The record this swing read and the overwatch settings it was handed.
      ...recordDiagnostics(liftTunables),
                body3DRuler: bodyFallbacks.body3DRuler,
                lidarFloor,
              },
              rotation3D: {
                ...rotation3D,
                twoDWasDegenerate: twoDSeparationIsDegenerate((rotation?.trace ?? []).map((p) => p.separationDeg ?? null)),
                twoDPeakSeparationDeg: rotation?.peakSeparationDeg ?? null,
              },
            }),
          }
        : null;

    if (!metrics) {
      const diagnostics = buildTrackingDiagnostics({
          objectSystem: declareObjectSystem("av_swing", { coreMlClass: sport === "golf" ? "golf_ball" : "baseball" }),
        outcome: "empty_no_clean_read",
        message: "Couldn't get a clean read on this take. The clip is saved.",
        rawFrames: nativeRawFrames,
        recording: recordingStats,
        objectLock: recordingStats.objectLock ?? null,
        objectLockSecondary: recordingStats.objectLockSecondary ?? null,
        calibration: { scaleFactor, ...calibrationFrames, body3DRuler: bodyFallbacks.body3DRuler, lidarFloor },
        // A take with no clean read is the take whose diagnostics matter most (Rule #1).
        rotation3D: { ...rotation3D, twoDWasDegenerate: false, twoDPeakSeparationDeg: null },
      });
      const emptyMetrics: AvSwingSetMetrics = { ...EMPTY_SWING_METRICS, captureDeviceInfo, trackingDiagnostics: diagnostics };
      if (recordVideo && uploadPromise) {
        try {
          const result = await uploadPromise;
          toast.error(
            result.status === "queued"
              ? translate("Couldn't get a clean read on this take. The clip is saved. (No Wi-Fi, video saved on your device, will upload once connected.)")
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
            onCapture(emptyMetrics);
          } else {
            onCapture(emptyMetrics, result.url);
          }
          onOpenChange(false);
        } catch (err) {
          const detail = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
          toast.error(translate("Couldn't get a clean read, and the video didn't save either: {detail}", { detail }));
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
        onCapture(emptyMetrics);
        onOpenChange(false);
        setSaving(false);
      }
      return;
    }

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
      uploadPromise ?? uploadOrQueueVideo(blob, videoFilenameForBlob(blob, "form-check"), videoContext ?? { label }, setUploadProgress);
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
                    ? t("Analyzing swing, {analyzedFrames} frames processed…", { analyzedFrames })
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
                  startRecording({ trackingMode: sport === "golf" ? "golf_ball" : "baseball", lidarFloorScan: true, arbiterTunables, ...SWING_SENSOR_STRIDES });
                }}
                disabled={!supported}
              >
                <Circle className="h-4 w-4 fill-current" />
                {t("Start {label}", { label })}
              </Button>
            )}
            {recording && (
              <Button size="lg" variant="secondary" onClick={stopTracking}>
                <Square className="h-4 w-4" />
                {t("Stop")}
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
