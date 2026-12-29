import { chooseTheLifter } from "@/lib/the-lifter-among-several-people";
import type { AvAnalysisFailure } from "./tracking-diagnostics";
import { useEffect, useRef, useState } from "react";
import * as Sentry from "@sentry/react";
import { logDebug } from "@/lib/debug-console";
import {
  isAvBodyTrackingSupported,
  startAvPreview,
  stopAvPreview,
  updateAvPreviewRect,
  startAvRecording,
  stopAvRecordingToPath,
  type AvCameraTilt,
  readAvRecordingForUpload,
  deleteAvRecording,
  analyzeAvRecording,
  cancelAvAnalysis,
  onAvPoseFrame,
  onAvSessionError,
  pollAvDiagnosticLog,
  setAvCameraActive,
  extractCaptureDeviceInfo,
  type PoseFrame as NativePoseFrame,
  type CaptureDeviceInfo,
  type AvAnalysisResult,
} from "@/lib/native-av-preview";
import { buildSkeletonReplayFrames } from "@/lib/vision-body-landmarks";
import type { PoseFrame } from "@/lib/pose-tracking";
import { salvageFailedAnalysis } from "@/lib/stalled-analysis-salvage";
import { describeSecondSkeleton, startSecondSkeleton } from "@/lib/second-skeleton-runner";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { startThirdSkeleton } from "@/lib/third-skeleton-runner";
import { PLATE_READER_BUDGET_MS, PLATE_READER_LEAD_MAX_MS, PLATE_READER_RECORD_ONLY_BUDGET_MS, PLATE_READER_TRACKING_MODES, describePlateReader, startPlateReader, type PlateReaderResult } from "@/lib/plate-reader-runner";
import { describeThirdSkeleton, rememberedLegMetresFrom } from "@/lib/third-skeleton";
import type { StoredBodyModel } from "@shared/athlete-body-model";
import { readInTurn, takeBeingRead, takesAwaitingTheirRead } from "@/lib/take-read-queue";
import { learnedSecondSkeletonFor } from "@shared/second-skeleton-learning";
import { detectorTeachingFrames } from "@/lib/detector-teaching";
import { handoffRecordFromNative } from "@/lib/frame-handoff-native";

const MS_PER_SECOND = 1000;

/** A record that fails to build is a missing record, never a lost take (Rule #1). */
function safely<T>(build: () => T): T | null {
  try {
    return build();
  } catch (err) {
    logDebug("CAM", `a diagnostics record could not be built: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

// Every frame (analyzeAvRecording's own sampleEveryNthFrame default) was never actually
// necessary -- interpolateOcclusionGap/kalmanSmooth (bar-tracking.ts) work off each frame's
// REAL timestamp, not a frame count, specifically so a sparser trace degrades gracefully
// instead of breaking (that's the whole reason jump mode was already switched to
// kalmanSmooth this same work session). Every 2nd frame still gives a 30fps-equivalent
// trace on a 60fps recording -- well above what any published video-based jump/bar-velocity
// methodology needs -- for roughly half the Vision (VNDetectHumanBodyPoseRequest) work the
// "Analyzing recording" step has to do per clip. Reported as the single biggest source of
// wait between a set finishing and it actually being saved.
const ANALYSIS_SAMPLE_STRIDE = 2;

/** The AVFoundation + Vision camera/recording/analysis lifecycle shared by every tracker
 * dialog on the new pipeline (Sprint/Jump/Mechanics/Swing today, more to come) -- mirrors
 * use-ar-body-tracking.ts's own shape and reasoning almost exactly (capability check, the
 * container-ready wait/retry dance, session-error/diagnostic-log plumbing, teardown), but
 * extended to also own the record-first-analyze-later pipeline this architecture needs that
 * ARKit's live tracking never did: starting/stopping a recording, running Vision against it,
 * streaming per-frame progress back out, and a real Cancel path (native support wired through
 * AvBodyTrackingPlugin.swift's own cancelAnalysis -- not a client-side-only "stop showing the
 * spinner" that leaves the native loop running to completion regardless).
 *
 * `active` (not `open`) drives the camera preview -- unlike ARKit's one-session-per-dialog-
 * open model, every AV dialog only wants the live preview during specific steps
 * (calibrate/capture), not for as long as the dialog is merely mounted, so the caller passes
 * whatever boolean expression captures that (e.g. `open && (step === "calibrate" || step ===
 * "capture")`).
 *
 * Unlike use-ar-body-tracking.ts, there's no live `frame` here at all -- Vision only ever
 * runs against a finished recording, never a live feed (see AvBodyTrackingPlugin.swift's own
 * comment on why). What's tracker-specific -- checkpoint math, calibration, rep/angle math --
 * stays in the calling dialog; this hook only owns getting the camera live, a recording
 * captured, and raw analyzed frames flowing back out, same division of responsibility as its
 * ARKit counterpart. */
// orientation defaults to portrait, which is every tracker except the sprint one. See
// AvBodyTrackingPlugin.swift's captureOrientation for why a sprint wants landscape and why
// only a sprint is worth the sideways UI a portrait-locked app gives in exchange.
// Filming the next take while the last one is still being read: see take-read-queue.ts.
type LiveTake = { frames: NativePoseFrame[]; unsubscribe: () => void; startedAt: number };

export function useAvBodyTracking(active: boolean, orientation?: "portrait" | "landscape") {
  const containerRef = useRef<HTMLDivElement>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [supportError, setSupportError] = useState<string | undefined>(undefined);
  // isAvBodyTrackingSupported already returns this -- it was being discarded here, so no
  // dialog could ever tell "device unsupported" apart from "camera permission denied," the two
  // most common reasons this whole pipeline goes dark for a real user.
  const [cameraPermission, setCameraPermission] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [diagLog, setDiagLog] = useState<string[]>([]);
  /** Lines already mirrored to the debug console -- the native log is polled whole and
   * re-delivered every tick, so without this each line would repeat forever. */
  const mirroredDiagRef = useRef<Set<string>>(new Set());
  const [recording, setRecording] = useState(false);
  const [analyzing, setAnalyzingFlag] = useState(false);
  // How many of THIS dialog's takes are still being read; `analyzing` is "at least one".
  const analysesInFlightRef = useRef(0);
  const setAnalyzing = (on: boolean) => {
    analysesInFlightRef.current = Math.max(0, analysesInFlightRef.current + (on ? 1 : -1));
    setAnalyzingFlag(analysesInFlightRef.current > 0);
  };
  // The take being recorded now: its own live frames and its own listener (rule 3 above).
  const liveTakeRef = useRef<LiveTake | null>(null);
  const [analyzedFrames, setAnalyzedFrames] = useState(0);

  // Every recording of this dialog's that is still being read (more than one when takes are filmed back to back).
  const recordingPathsRef = useRef<Set<string>>(new Set());
  // Wall-clock length of the take, captured at stop. ANALYSIS PROGRESS IS MEASURED AGAINST IT.
  //
  // The native side reports no progress of its own, but every sampled frame already arrives as
  // a poseFrame carrying its own timestamp in seconds from the start of the clip -- so how far
  // into the take the analysis has reached is on the wire already, and dividing it by how long
  // the athlete actually filmed turns it into a real percentage instead of a spinner. Nothing
  // native has to change for this, which is why it lives here.
  // The length is the take's own now (a local in doStopRecordingAndAnalyze, from LiveTake.startedAt):
  // a ref here was overwritten by the next Record while the last take was still being read.
  // Distinguishes an analysis that failed for a real reason from one that stopped because
  // cancelAnalysis() was called -- analyzeAvRecording's promise rejects either way (see its
  // own comment), and only the former should surface as an `error` state.
  // The flag is the take's own ({ cancelled } in doStopRecordingAndAnalyze); this points at this
  // dialog's take whose read is running or waiting, for the Cancel button.
  const takesInFlightRef = useRef<{ cancelled: boolean }[]>([]);
  // See stopRecordingAndAnalyze's own comment -- true for the whole duration of one
  // stop-and-analyze call, so a second call arriving while the first is still in flight is a
  // safe no-op instead of racing the native plugin's own single-in-flight-recording state.
  const stoppingRef = useRef(false);
  // WHY THE LAST STOP CAME BACK WITH NOTHING. A null result used to carry no reason, so the row a
  // dialog saves for it had no diagnostics and never reached the tracking report (Rule #1).
  const lastFailureRef = useRef<AvAnalysisFailure | null>(null);

  useEffect(() => {
    setError(null);
    setDiagLog([]);
    isAvBodyTrackingSupported().then(({ supported: isSupported, error: supportErr, cameraPermission: perm }) => {
      setSupported(isSupported);
      setSupportError(supportErr);
      setCameraPermission(perm);
    });
    // Runs once per mount, not keyed to `active` -- device support doesn't change mid-dialog,
    // and checking it doesn't need the camera live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!active) {
      setAvCameraActive(false);
      void stopAvPreview();
      return;
    }
    let cancelled = false;
    let rafId: number | null = null;
    let started = false;
    let observer: ResizeObserver | null = null;
    let settleTimers: ReturnType<typeof setTimeout>[] = [];
    let waitFrames = 0;
    const MAX_WAIT_FRAMES = 180;

    function onResize() {
      const r = containerRef.current?.getBoundingClientRect();
      if (r) void updateAvPreviewRect(r);
    }
    // The preview layer is a NATIVE view positioned behind the web view at a rect measured in
    // CSS pixels, so it does not move with the layout on its own -- every change of the
    // container's box has to be pushed down explicitly. A rotation is the largest such change
    // there is (the sprint tracker now rotates the interface, see AppDelegate's
    // supportedInterfaceOrientationsFor), and it is also the one WKWebView is least reliable
    // about reporting: "resize" may fire before the new geometry has settled, or land on the
    // pre-rotation size. Re-measuring on the next frame after the event, in addition to
    // handling the event itself, costs one extra rect read and removes a preview stuck at the
    // old portrait box over a landscape camera.
    function onOrientationChange() {
      onResize();
      requestAnimationFrame(onResize);
    }

    function tryStart() {
      if (cancelled) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        // This effect only ever runs once per `active` transition, so a one-shot ref check
        // that loses the race with the dialog's own open-transition/portal mount would mean
        // the camera silently never starts for the rest of that step -- wait and retry
        // instead of giving up after one failed read (same reasoning as the ARKit hook).
        waitFrames++;
        if (waitFrames > MAX_WAIT_FRAMES) return;
        rafId = requestAnimationFrame(tryStart);
        return;
      }
      started = true;
      setAvCameraActive(true);
      startAvPreview(rect, undefined, orientation)
        .then(() => {
          // start() is what actually requests camera access natively (see
          // AvBodyTrackingPlugin.swift's continueStart) -- the mount-time isAvBodyTrackingSupported
          // check above necessarily ran before that, so cameraPermission was always going to read
          // "notDetermined" up to this point regardless of what the athlete actually granted.
          // Re-checking now is what makes the diagnostic overlay's permission line reflect reality
          // instead of a stale first-render snapshot.
          if (!cancelled) {
            isAvBodyTrackingSupported().then(({ supported: isSupported, error: supportErr, cameraPermission: perm }) => {
              if (cancelled) return;
              setSupported(isSupported);
              setSupportError(supportErr);
              setCameraPermission(perm);
            });
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : "Could not start camera");
        });
      window.addEventListener("resize", onResize);
      window.addEventListener("orientationchange", onOrientationChange);

      // AND PUSH THE RECT AGAIN ANYWAY, ON A TIMER, WHETHER ANYTHING RESIZED OR NOT.
      //
      // The observer below is the right mechanism and it is not enough on its own: it can only
      // fire for a box change that happens AFTER it is attached, and attaching it happens after
      // startAvPreview is called. When the dialog's open animation finishes inside that gap --
      // faster device, warmer cache, a build where this code path is a few milliseconds quicker
      // -- the box stops changing before anything is watching it, and the native layer keeps the
      // mid-animation rect for the life of the dialog. The letterboxed viewfinder came back for
      // exactly that reason, months after the observer supposedly fixed it.
      //
      // Re-measuring on a short schedule closes the gap without depending on the timing at all.
      // updateRect is idempotent and costs a rect read, so doing it a handful of times across the
      // first second is cheap insurance against a race that has now been lost twice.
      settleTimers = [0, 120, 300, 600, 1000].map((ms) => setTimeout(onResize, ms));
      requestAnimationFrame(onResize);

      // The rect above is whatever the container measured the instant it first had a non-zero
      // box, and the dialog this lives in animates open with a scale transform --
      // getBoundingClientRect reports the TRANSFORMED box, so the first honest-looking
      // measurement is routinely smaller than the final one. Nothing corrected it afterwards:
      // "resize" does not fire when an element finishes its own animation, so the native preview
      // layer kept the mid-animation frame for the life of the dialog and sat letterboxed inside
      // a full-screen viewfinder with black around it.
      //
      // A ResizeObserver is the mechanism that actually matches the problem: it fires on the
      // container's own box changing for any reason, animation included, so the preview settles
      // onto the final rect however long the transition takes.
      if (typeof ResizeObserver !== "undefined" && containerRef.current) {
        observer = new ResizeObserver(onResize);
        observer.observe(containerRef.current);
      }
    }

    tryStart();
    return () => {
      cancelled = true;
      if (rafId != null) cancelAnimationFrame(rafId);
      for (const timer of settleTimers) clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onOrientationChange);
      if (started) {
        setAvCameraActive(false);
        void stopAvPreview();
      }
    };
  }, [active, orientation]);

  useEffect(() => onAvSessionError(setError), []);

  useEffect(() => {
    if (!active) return;
    return pollAvDiagnosticLog((lines) => {
      setDiagLog(lines);
      // THE ONE LINE THAT ANSWERS "WHY IS OURS MORE ZOOMED IN THAN THE CAMERA APP".
      //
      // The native log already carries the chosen capture format, its field of view, and the
      // widest field of view the lens offers at any frame rate -- the three numbers that decide
      // whether pinning 60fps is costing frame. Reaching them meant recording a set, saving it,
      // and finding it in an admin report served off a different deploy, which is three ways for
      // the answer to go missing before anyone reads it.
      //
      // Mirrored into the debug console instead, where it is one tap on the camera screen.
      // Deliberately narrow: this is the capture geometry and the white-balance/focus modes
      // beside it, not the per-frame telemetry, which would bury the console in seconds.
      for (const line of lines) {
        // And the Record-time camera events (2026-12-18, build 982's black take): the LiDAR
        // pause, the camera coming back, an interruption, a session error. Each happens once a take.
        if (!/^(activeFormat set:|focus\/exposure mode set:|lidar:|capture session interrupted|AVCaptureSessionRuntimeError|multicam test)/.test(line)) continue;
        if (mirroredDiagRef.current.has(line)) continue;
        mirroredDiagRef.current.add(line);
        logDebug("CAM", line);
      }
    });
  }, [active]);

  // Defense-in-depth against a lingering native temp file -- see
  // AvBodyTrackingPlugin.swift's own comment on the storage-bloat edge case this guards.
  // stopRecordingAndAnalyze already deletes the file itself on every normal path; this only
  // matters if the component unmounts mid-analysis (e.g. the dialog closes while a
  // recording's still being processed).
  useEffect(() => {
    return () => {
      recordingPathsRef.current.forEach((path) => void deleteAvRecording(path));
      liveTakeRef.current?.unsubscribe();
    };
  }, []);

  // PHASE 5B: A CALLER THAT SAYS WHAT IT IS FILMING GETS ITS ANALYSIS DONE BY THE TIME IT
  // STOPS. One that does not behaves exactly as before -- the native side will not build a
  // live trace it cannot build properly. The stride is this hook's own constant, the same one
  // stopRecordingAndAnalyze passes to analyzeAvRecording, because the native side refuses a
  // live trace measured to a different one.
  function startRecording(options?: {
    detectBox?: boolean;
    trackingMode?: string;
    body3DStride?: number;
    handPoseStride?: number;
    /** A one-arm lift; forwarded so the live gate reads the working wrist. */
    unilateralLift?: boolean;
    /** The fourth camera system's floor reading (LiDAR phones only). */
    lidarFloorScan?: boolean;
    // Overwatch's thresholds for this lift, forwarded to the native arbiter. See
    // shared/camera-tunables-by-lift.ts and AvTrackerArbiter.reset.
    arbiterTunables?: {
      maxLockDistanceInYardsticks: number;
      maxPlateSizeInYardsticks: number;
      maxYardstickDeviationRatio: number;
    };
  }) {
    setError(null);
    setRecording(true);

    // LISTEN FROM THE FIRST FRAME, NOT FROM STOP. The live path emits its frames while the
    // athlete lifts. This hook used to subscribe only in stopRecordingAndAnalyze, which meant
    // every live frame was emitted into nothing -- so even a take the native side judged
    // complete would have produced no trace on this side. Kept in a ref, chosen or discarded
    // once analyzeAvRecording says which path produced the take.
    liveTakeRef.current?.unsubscribe();
    const frames: NativePoseFrame[] = [];
    liveTakeRef.current = {
      frames,
      startedAt: Date.now(),
      unsubscribe: onAvPoseFrame((frame) => {
        if (frame.source === "live") frames.push(frame);
      }),
    };
    // Rule 2 above: no live analysis while another take is waiting for or in its file read.
    const anotherTakeIsBeingRead = takesAwaitingTheirRead() > 0;
    if (anotherTakeIsBeingRead && options != null) {
      logDebug("CAM", `recording while ${takesAwaitingTheirRead()} earlier take(s) are still being read: this take is read from its file when its turn comes`);
    }
    startAvRecording({
      liveAnalysis: options != null && !anotherTakeIsBeingRead,
      sampleEveryNthFrame: ANALYSIS_SAMPLE_STRIDE,
      detectBox: options?.detectBox,
      trackingMode: options?.trackingMode,
      body3DStride: options?.body3DStride,
      handPoseStride: options?.handPoseStride,
      // Both were typed on this hook and dropped here until 2026-11-11, so the arbiter numbers
      // sent at Record never reached the native reset (harmless while every lift holds the
      // defaults; the Stop call carried them). The wrist gate needs the second.
      arbiterTunables: options?.arbiterTunables,
      unilateralLift: options?.unilateralLift,
      lidarFloorScan: options?.lidarFloorScan,
    }).catch((err) => {
      setError(err instanceof Error ? err.message : "Could not start recording");
      setRecording(false);
    });
  }

  // Discards the current recording without analyzing it -- for a dialog's own "Cancel" path
  // during capture (not to be confused with cancelAnalysis below, which interrupts an
  // already-started analysis).
  async function cancelRecording() {
    setRecording(false);
    liveTakeRef.current?.unsubscribe();
    liveTakeRef.current = null;
    try {
      // ToPath, not the blob form: this recording is about to be deleted, and reading it meant
      // a full 720p re-encode of a clip nobody will ever watch.
      const { path, uploadPath } = await stopAvRecordingToPath();
      await deleteAvRecording(path);
      if (uploadPath) await deleteAvRecording(uploadPath);
    } catch {
      // Nothing to clean up if stopping itself failed.
    }
  }

  // Stops recording, runs Vision against the finished clip, and returns every tracked frame
  // -- null on any failure or cancellation (this hook's own `error` state is already set by
  // the time this resolves, for a real failure; a cancellation sets no error, since the
  // caller asked for it). Cleans up the native temp file itself once analysis finishes
  // either way, so callers never have to think about it.
  //
  // Guarded against a second concurrent call (stoppingRef) -- a real double-tap on the
  // dialog's own Stop button, or a slow render leaving it tappable a moment longer than
  // intended, was reaching AvBodyTrackingPlugin.swift's stopRecording() twice: the first
  // call's native stopRecording() flips movieOutput.isRecording to false immediately (before
  // the file's even finished writing), so a second call in flight at the same time hits that
  // plugin's own "Not recording" guard and surfaces as a spurious error on what the athlete
  // experienced as a single, ordinary tap.
  async function stopRecordingAndAnalyze(options?: {
    detectBox?: boolean;
    body3DStride?: number;
    handPoseStride?: number;
    // "med_ball" turns on the additive CoreML implement detector (see
    // native-av-preview.ts's PoseCoreMlImplement) -- every other caller
    // omits this and analysis behaves exactly as before.
    trackingMode?: string;
    /** Overwatch's own thresholds for this lift, passed through to AvTrackerArbiter.reset on the
     *    native side. Absent means the native defaults, which is what every take used before
     *    per-lift numbers existed. See shared/camera-tunables-by-lift.ts. */
    arbiterTunables?: {
        maxLockDistanceInYardsticks: number;
        maxPlateSizeInYardsticks: number;
        maxYardstickDeviationRatio: number;
    };
    // Fired the instant the recorded blob exists -- right after native stopRecording()
    // resolves, BEFORE Vision analysis (the "Analyzing recording" step) even starts, let
    // alone finishes. The upload doesn't depend on anything Vision produces (metrics get
    // attached to the set separately), so a caller can start uploadOrQueueVideo here and run
    // it concurrently with analysis instead of waiting for analysis to finish first -- see
    // each dialog's own stopTracking for how this cuts the athlete's total wait to roughly
    // the LONGER of the two steps instead of both stacked in series. Never awaited by this
    // hook; a caller that doesn't pass it loses nothing (nothing changes from before this
    // existed).
    onBlobReady?: (blob: Blob) => void;
    // FIRED THE INSTANT THE RECORDER STOPS, BEFORE ANY OF THE SLOW WORK. This is where a dialog
    // closes the camera.
    //
    // onBlobReady used to be that point and it was far too late: turning the recording into an
    // uploadable Blob means a 720p re-encode of a 28-second 120fps movie plus reading the bytes
    // across the bridge, tens of seconds, all of it while the athlete watched a live camera
    // preview under "Analyzing recording -- 0 frames processed...". Scott, 2026-09-22: "Why am
    // I still getting that weird screen after I hit stop ... the camera should instantly close
    // and go back to the workout screen."
    onRecordingStopped?: () => void;
    // ANALYSIS PROGRESS, 0-99, AND IT IS NOT THE UPLOAD'S. Derived from each poseFrame's own
    // timestamp against the length of the take. Separate from onUploadProgress on purpose:
    // they are two different waits, and one bar wearing both labels was reported twice as
    // "still only shows the processing bar".
    onAnalysisProgress?: (percent: number) => void;
    /** The exercise or drill filmed: picks the lift's learned settings for the second skeleton. */
    liftName?: string;
    /** The athlete's remembered bones (users.bodyModel), for the third skeleton's leg ruler. Recorded only. */
    bodyModel?: StoredBodyModel | null;
  }): Promise<
    | {
        blob: Blob;
        rawFrames: NativePoseFrame[];
        skeletonFrames: PoseFrame[];
        captureDeviceInfo: CaptureDeviceInfo;
        recordingStats: AvAnalysisResult;
        /** MediaPipe's own read of the saved copy, in its own picture (see second-skeleton-runner.ts). */
        secondSkeletonFrames: PoseFrame[];
        plateRead: PlateReaderResult | null;
      }
    | null
  > {
    // The guard covers the STOP only (a double tap on Stop reaching the recorder twice). It used
    // to be held through the whole read, which made a second take stopped during the first one's
    // read come back with nothing.
    if (stoppingRef.current) return null;
    stoppingRef.current = true;
    return doStopRecordingAndAnalyze(options);
  }

  async function doStopRecordingAndAnalyze(options?: {
    detectBox?: boolean;
    body3DStride?: number;
    handPoseStride?: number;
    trackingMode?: string;
    /** Overwatch's own thresholds for this lift, passed through to AvTrackerArbiter.reset on the
     *    native side. Absent means the native defaults, which is what every take used before
     *    per-lift numbers existed. See shared/camera-tunables-by-lift.ts. */
    arbiterTunables?: {
        maxLockDistanceInYardsticks: number;
        maxPlateSizeInYardsticks: number;
        maxYardstickDeviationRatio: number;
    };
    onBlobReady?: (blob: Blob) => void;
    onRecordingStopped?: () => void;
    onAnalysisProgress?: (percent: number) => void;
    /** The exercise or drill filmed: picks the lift's learned settings for the second skeleton. */
    liftName?: string;
    /** The athlete's remembered bones (users.bodyModel), for the third skeleton's leg ruler. Recorded only. */
    bodyModel?: StoredBodyModel | null;
  }): Promise<
    | {
        blob: Blob;
        rawFrames: NativePoseFrame[];
        skeletonFrames: PoseFrame[];
        captureDeviceInfo: CaptureDeviceInfo;
        recordingStats: AvAnalysisResult;
        /** MediaPipe's own read of the saved copy, in its own picture (see second-skeleton-runner.ts). */
        secondSkeletonFrames: PoseFrame[];
        plateRead: PlateReaderResult | null;
      }
    | null
  > {
    setRecording(false);
    setAnalyzing(true);
    setAnalyzedFrames(0);
    lastFailureRef.current = null;
    // THIS TAKE'S OWN: its live frames and listener, its cancel flag, its length (rule 3).
    const liveTake = liveTakeRef.current;
    liveTakeRef.current = null;
    const take = { cancelled: false };
    // Snapshot now, not at the very end -- diagLog is this render's closed-over value and
    // won't pick up anything the native side logs after this point anyway (the session's still
    // running, but the recording that snapshot describes has already stopped).
    const captureDeviceInfo = extractCaptureDeviceInfo(diagLog);

    let path: string;
    let uploadPath: string | undefined;
    let tilt: AvCameraTilt = {};
    try {
      // FAST. Only finalises the movie file the recorder has been writing all along, and the
      // 720p upload copy it has been encoding beside it.
      ({ path, uploadPath, tilt } = await stopAvRecordingToPath());
    } catch (err) {
      stoppingRef.current = false;
      liveTake?.unsubscribe();
      setError(err instanceof Error ? err.message : "Couldn't save the recording");
      setAnalyzing(false);
      lastFailureRef.current = { stage: "stop_recording", detail: err instanceof Error ? err.message : String(err), framesRead: 0 };
      return null;
    }
    stoppingRef.current = false;
    recordingPathsRef.current.add(path);
    const recordedSeconds = liveTake ? (Date.now() - liveTake.startedAt) / 1000 : null;
    takesInFlightRef.current.push(take);
    // THE CAMERA CLOSES HERE, before anything slow. Everything below runs behind a dismissed
    // dialog -- tracker dialogs stay mounted after close (lazyDialog, see CLAUDE.md) precisely
    // so a save path can finish afterwards.
    options?.onRecordingStopped?.();

    // Started, NOT awaited. The re-encode and the Vision pass are two independent jobs over the
    // same file -- one produces what a coach watches, the other what the metrics are made of --
    // and running them in series stacked two long waits that have no reason to be ordered. The
    // upload begins the moment its bytes exist, while analysis is still going.
    const blobPromise = readAvRecordingForUpload(path, uploadPath).then((ready) => {
      options?.onBlobReady?.(ready);
      return ready;
    });
    // A rejection here is handled where the promise is awaited, at the end of this function. This
    // second handler only stops the browser reporting it as unhandled in the window between the
    // two, which is now long enough to matter.
    blobPromise.catch(() => {});
    // THE PLATE READER (2026-12-21) starts here too, on a lift that asked the detector for a plate:
    // the detector on the saved copy, every frame it can reach in its budget, so the plate's own
    // height can be the ruler (plate-ruler.ts). Never refuses a take.
    // AFTER THE PHONE'S OWN READ OF THE TAKE, NOT BESIDE IT (2026-12-29). Four bench takes that the
    // phone re-read from the file had the plate reader running at the same time: 39 and 20 seeks
    // never answered on two of them (two seconds lost on each, 58 and 60 reads in 85 and 110
    // seconds), 188 pictures from before the seek on a third. The one take of that day the phone
    // did not re-read made 245 reads in 16 seconds with no seek unanswered. The reader's budget is
    // counted from the end of the phone's read already, so starting it then costs a take nothing
    // it was getting; a take the phone does not re-read starts it at once, as before.
    const phoneRead: { settled: () => void } = { settled: () => {} };
    const phoneReadSettled = new Promise<void>((resolve) => {
      phoneRead.settled = resolve;
    });
    const plateBlob = Promise.all([blobPromise, phoneReadSettled]).then(([ready]) => ready);
    plateBlob.catch(() => {});
    const plateReader = PLATE_READER_TRACKING_MODES.includes(options?.trackingMode ?? "")
      ? startPlateReader(
          plateBlob,
          async (url) => (await import("./plate-reader")).openPlateReader(url, options?.liftName != null ? cameraTunablesFor(options.liftName).values.plateReaderModel : 0),
          options?.liftName != null ? cameraTunablesFor(options.liftName).values.plateFirstLookInput : undefined,
        )
      : null;
    // ONE CLIP READER AT A TIME WHERE THE PLATE LEADS (2026-12-22). On the first bench filmed with
    // the plate reader, it shared the phone's video decoder with MediaPipe's and RTMPose's own
    // reads of the same clip: it was cut short on all five sets, one set got 11 reads in a minute,
    // and its pictures were often the one from before the seek. On a lift whose set may be read
    // from the plate, the two skeleton readers open the clip only once the plate reader has
    // stopped reading it. They still run, inside their own budgets (Rule #3: nothing is switched
    // off); on every other lift all three start together exactly as before.
    const plateLeadsHere = plateReader != null && options?.liftName != null && cameraTunablesFor(options.liftName).values.plateRulerLeads > 0;
    // THE SAME FIRST TURN WHERE THE PLATE SETS THE SIZE (2026-12-29: the squat and the RDL). On
    // 2026-12-28 the plate reader shared the decoder with both skeleton readers on those lifts and
    // had six seconds: 130 to 186 of about 280 first-look reads on eight takes, none of the pass
    // around the plate, and one take with 60 reads and 20 seeks unanswered. There the take waits
    // for the whole-picture first look to reach the end of the clip, not for the full even read.
    const plateSetsScaleHere = !plateLeadsHere && plateReader != null && options?.liftName != null && cameraTunablesFor(options.liftName).values.plateRulerSetsScale > 0;
    const plateReadsFirst = plateLeadsHere || plateSetsScaleHere;
    const skeletonBlob = plateReadsFirst && plateReader ? Promise.all([blobPromise, plateReader.idle]).then(([ready]) => ready) : blobPromise;
    skeletonBlob.catch(() => {});
    // THE SECOND SKELETON STARTS HERE, beside Apple's file read: MediaPipe reads the saved copy as
    // soon as it exists. Loaded on demand, so MediaPipe never enters the app's first download.
    const secondSkeleton = startSecondSkeleton(skeletonBlob, async (url) =>
      (await import("./video-pose-analysis")).openPoseVideoSession(url, { severalPeople: true }),
    );
    // THE THIRD SKELETON (RTMPose, 2026-12-18) opens its model and the saved copy here too, so loading
    // overlaps Apple's read; it reads once Apple's frames are in. RECORD ONLY: see third-skeleton.ts.
    const thirdSkeleton = startThirdSkeleton(skeletonBlob, async (url) =>
      (await import("./rtmpose-reader")).openRtmposeReader(url),
    );
    // The picture's size, from any frame Apple sends, for frames MediaPipe fills where Apple saw nobody.
    let frameSize: { width: number; height: number } | null = null;

    // The file read's frames, if there is a file read. Live frames have been collecting in
    // liveFramesRef since Record was tapped; which set is the take is decided below from what
    // analyzeAvRecording says, never from timing.
    const fileFrames: NativePoseFrame[] = [];
    const unsubscribe = onAvPoseFrame((frame) => {
      if (frame.source === "live") return;
      if (!frameSize && frame.frameWidth > 0) frameSize = { width: frame.frameWidth, height: frame.frameHeight };
      // BEFORE the tracked check, deliberately. Progress means "how far through the clip has
      // the analysis got", and a frame Vision found no body in is just as analyzed as one it
      // did -- gating this on `tracked` would make the bar crawl on exactly the takes that are
      // hardest to read, which is when the athlete most needs to see something happening.
      const totalSeconds = recordedSeconds;
      if (options?.onAnalysisProgress && totalSeconds != null && totalSeconds > 0) {
        // Never 100 from here: the last sampled frame is not the end of the work (the summary,
        // the metrics and the diagnostics all follow it), and a bar sitting full while the
        // athlete still waits is worse than one that stops at 99.
        const percent = Math.max(0, Math.min(99, Math.round((frame.timestamp / totalSeconds) * 100)));
        options.onAnalysisProgress(percent);
      }
      if (!frame.tracked) return;
      fileFrames.push(frame);
      setAnalyzedFrames((n) => n + 1);
    });
    let recordingStats: AvAnalysisResult;
    // Set when the analysis failed and the frames it had already read are the take.
    let salvagedFrames: NativePoseFrame[] | null = null;
    const analysisStartedAt = Date.now();
    // One read at a time, in the order the takes were stopped; from this call until its read
    // settles the take counts as awaiting, so a recording started meanwhile is not analysed live.
    const read = readInTurn(take, () =>
      analyzeAvRecording(
        path, ANALYSIS_SAMPLE_STRIDE, options?.detectBox, options?.trackingMode, options?.body3DStride, options?.handPoseStride
      ),
    ).finally(() => {
      takesInFlightRef.current = takesInFlightRef.current.filter((t) => t !== take);
      phoneRead.settled();
    });
    try {
      recordingStats = await read;
    } catch (err) {
      unsubscribe();
      liveTake?.unsubscribe();
      const detail = err instanceof Error ? err.message : String(err);
      if (!take.cancelled) {
        // Reported whether or not the take is salvaged below: a recurring native hang (most
        // commonly AvBodyTrackingPlugin's own stall watchdog) needs a signal either way.
        Sentry.captureException(err instanceof Error ? err : new Error(String(err)), {
          tags: { avAnalysisFailure: true, trackingMode: options?.trackingMode ?? "none" },
          extra: {
            framesProcessedBeforeFailure: fileFrames.length,
            deviceModel: captureDeviceInfo.deviceModel,
            systemVersion: captureDeviceInfo.systemVersion,
            activeFormat: captureDeviceInfo.activeFormat,
          },
        });
      }
      // RULE #1: a read that failed partway keeps what it read. Only the athlete's own cancel,
      // or a failure with no frame on either trace, comes back with nothing.
      const salvaged = take.cancelled
        ? null
        : salvageFailedAnalysis({
            fileFrames,
            liveFrames: liveTake?.frames ?? [],
            detail,
            recordedSeconds,
            elapsedSeconds: (Date.now() - analysisStartedAt) / MS_PER_SECOND,
          });
      if (!salvaged) {
        secondSkeleton.abandon();
        thirdSkeleton.abandon();
        plateReader?.abandon();
        // AFTER the blob read, never before: deleting the original out from under an in-flight
        // re-encode is how a failed analysis would also cost the video.
        void blobPromise.catch(() => {}).then(() => deleteAvRecording(path));
        recordingPathsRef.current.delete(path);
        setAnalyzing(false);
        lastFailureRef.current = { stage: take.cancelled ? "cancelled" : "analysis", detail, framesRead: fileFrames.length };
        if (!take.cancelled) setError(detail || "Analysis failed");
        return null;
      }
      logDebug(
        "CAM",
        `analysis failed (${detail}); keeping the ${salvaged.rawFrames.length} frames already read (${salvaged.recordingStats.analysisPath} trace)`,
      );
      recordingStats = salvaged.recordingStats;
      salvagedFrames = salvaged.rawFrames;
    }
    // The recorder's own facts about the take, carried beside the analysis pass's.
    if (tilt.cameraTiltSamples || tilt.lidarFloor || tilt.lidarFloorUnavailableBecause || tilt.lidarScene || tilt.lidarRecheck || tilt.lidarRecheckUnavailableBecause || tilt.depthThroughTake || tilt.lidarFloorScanCounts || tilt.multiCam) recordingStats = { ...recordingStats, ...tilt };
    unsubscribe();
    liveTake?.unsubscribe();
    // THE TAKE IS WHICHEVER FEEDER THE NATIVE SIDE SAYS PRODUCED IT. A live trace the gate
    // accepted is complete by construction; a file read that ran means the live one was not,
    // and its frames are dropped rather than mixed in.
    const liveFrames = liveTake?.frames ?? [];
    const framesAsThePhoneChose =
      salvagedFrames ?? (recordingStats.analysisPath === "live" ? liveFrames.filter((f) => f.tracked) : fileFrames);
    // WITH SEVERAL PEOPLE IN THE PICTURE, THE LIFTER IS PICKED AGAIN NOW THAT THE TAKE IS WHOLE.
    // See the-lifter-among-several-people.ts. A take with one person in it comes back untouched.
    const lifter = chooseTheLifter(framesAsThePhoneChose);
    const lifterFrames = lifter.choice ? lifter.frames.filter((f) => f.tracked) : framesAsThePhoneChose;
    if (lifter.choice) {
      recordingStats = { ...recordingStats, bodiesInView: { ...recordingStats.bodiesInView, afterTheTake: lifter.choice } };
      logDebug(
        "CAM",
        `several people in view: ${lifter.choice.people} followed across the take; the lifter is the one whose hands travelled ` +
          `${lifter.choice.scores[0]?.handTravel} body heights (next ${lifter.choice.scores[1]?.handTravel ?? 0}); ` +
          `${lifter.choice.framesSwapped} frames moved to them, ${lifter.choice.framesLifterMissing} left empty`,
      );
    }
    // THE SECOND SKELETON JOINS HERE: overwatch puts MediaPipe's read beside Apple's, joint by joint,
    // and searches the moments Apple lost the lifter. See second-skeleton.ts. Never refuses: on any
    // failure Apple's frames come back exactly as they were, with the reason recorded.
    const liveSize = liveFrames.find((f) => f.frameWidth > 0);
    const appleFrameSize = frameSize ?? (liveSize ? { width: liveSize.frameWidth, height: liveSize.frameHeight } : null);
    // WHERE THE PLATE LEADS, ITS READ IS COLLECTED FIRST: inside its budget, and past it (up to
    // PLATE_READER_LEAD_MAX_MS) until the pass around the plate has covered the whole clip evenly.
    // Only then do the skeleton readers get the clip. Never refuses: at the limit it reports what
    // it has.
    const plateReadEarly: PlateReaderResult | null =
      plateReader && plateReadsFirst
        ? await plateReader.finish(PLATE_READER_BUDGET_MS, PLATE_READER_LEAD_MAX_MS, plateSetsScaleHere ? "first_look" : "even_read")
        : null;
    const second = await secondSkeleton.finish(lifterFrames, appleFrameSize, learnedSecondSkeletonFor(options?.liftName));
    const rawFrames = second.frames;
    // THE OBJECT DETECTOR'S SURE FRAMES, marked for training (detector-teaching.ts): read off
    // Apple's own frames, where the detector ran, on the saved clip's clock.
    const clipOffset = second.report.agreement.usable ? (second.report.agreement.timeOffsetSeconds ?? 0) : 0;
    recordingStats = {
      ...recordingStats,
      secondSkeleton: second.report,
      detectorTeaching: detectorTeachingFrames(lifterFrames, options?.trackingMode, clipOffset),
      // OVERWATCH'S FRAME-BY-FRAME RULE, ON EVERY TRACKER (frame-handoff-native.ts): each wrist and
      // the object, who would have won each frame. Recorded; a failure here costs the record only.
      frameHandoff: safely(() => handoffRecordFromNative(second.frames)),
    };
    logDebug("CAM", describeSecondSkeleton(second.report));
    // THE THIRD SKELETON READS NOW, inside its own budget, on Apple's own frames (never the joined
    // ones) and on MediaPipe's picture and clock. Its report goes into the diagnostics and nowhere
    // else: the take's frames, reps and scale are exactly what they would be without it.
    const third = await thirdSkeleton.finish({
      appleFrames: lifterFrames,
      frameSize: appleFrameSize,
      transform: second.report.agreement.usable ? (second.report.agreement.transform ?? "same") : "same",
      clockOffsetSeconds: clipOffset,
      mediapipeFrames: second.mediapipeFrames,
      rememberedLegMetres: rememberedLegMetresFrom(options?.bodyModel),
    });
    recordingStats = { ...recordingStats, thirdSkeleton: third };
    logDebug("CAM", describeThirdSkeleton(third));
    // THE PLATE READER REPORTS NOW, inside its own budget. Its bar path is handed to the tracker
    // beside the hands'; which one the set is read from is the tracker's decision, per lift.
    const plateRead: PlateReaderResult | null =
      plateReadEarly ?? (plateReader ? await plateReader.finish(PLATE_READER_RECORD_ONLY_BUDGET_MS) : null);
    if (plateRead) {
      recordingStats = { ...recordingStats, plateReader: plateRead.report };
      logDebug("CAM", describePlateReader(plateRead.report));
    }
    if (salvagedFrames) {
      setAnalyzedFrames(rawFrames.length);
    } else if (recordingStats.analysisPath === "live") {
      setAnalyzedFrames(rawFrames.length);
      options?.onAnalysisProgress?.(99);
      logDebug("CAM", `analysis came from the live trace: ${rawFrames.length} frames, no file read`);
    } else if (recordingStats.liveFallbackReason) {
      logDebug("CAM", `live trace not used (${recordingStats.liveFallbackReason}); file read: ${rawFrames.length} frames`);
    }
    recordingPathsRef.current.delete(path);
    setAnalyzing(false);
    // Built here, once, for every caller -- see buildSkeletonReplayFrames' own comment for why
    // this is the only way iOS's skeleton replay can work at all (unlike Android/MediaPipe,
    // there's no "re-run the model against a stored clip" path). A caller that doesn't attach
    // this to its own capture payload loses nothing beyond skeleton replay -- it's dead weight,
    // not a dependency of anything else this hook returns.
    const skeletonFrames = buildSkeletonReplayFrames(rawFrames);
    // Usually already resolved -- the re-encode has had the whole analysis to run in.
    let blob: Blob;
    try {
      blob = await blobPromise;
    } catch (err) {
      void deleteAvRecording(path);
      setError(err instanceof Error ? err.message : "Couldn't save the recording");
      lastFailureRef.current = { stage: "video_file", detail: err instanceof Error ? err.message : String(err), framesRead: rawFrames.length };
      return null;
    }
    void deleteAvRecording(path);
    return { blob, rawFrames, skeletonFrames, captureDeviceInfo, recordingStats, secondSkeletonFrames: second.mediapipeFrames, plateRead };
  }

  // Cancels THIS dialog's takes: the one being read is interrupted, one still waiting its turn
  // never starts. Another dialog's read is left alone.
  function cancelAnalysis() {
    const mine = takesInFlightRef.current;
    mine.forEach((t) => {
      t.cancelled = true;
    });
    const running = takeBeingRead();
    if (running && mine.includes(running)) void cancelAvAnalysis();
  }

  return {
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
    lastAnalysisFailure: () => lastFailureRef.current,
    cancelAnalysis,
  };
}
