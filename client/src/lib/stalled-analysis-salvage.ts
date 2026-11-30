/**
 * AN ANALYSIS THAT FAILED PARTWAY KEEPS THE FRAMES IT READ (Rule #1, 2026-11-30).
 *
 * The native file read hands each frame to the web side as it is produced. When the read then
 * failed (most often the 15-second stall watchdog, "Analysis timed out"), the hook threw every one
 * of those frames away and the set was saved with no numbers. A take cut short is a take with a
 * number and a flag; an empty row is nothing to calibrate.
 *
 * The take is the LONGER of the two traces the phone already holds: the file read's frames so far,
 * or the live trace collected while the athlete lifted (the live gate turned it down as incomplete,
 * and incomplete still beats empty). Null only when neither has a frame.
 *
 * Pure, so the rule is driven by a test with no phone.
 */
import type { AvAnalysisResult, PoseFrame as NativePoseFrame } from "./native-av-preview";

export type SalvagedAnalysis = { rawFrames: NativePoseFrame[]; recordingStats: AvAnalysisResult };

const spanSeconds = (frames: NativePoseFrame[]): number =>
  frames.length === 0 ? 0 : frames[frames.length - 1].timestamp - frames[0].timestamp;

export function salvageFailedAnalysis(input: {
  fileFrames: NativePoseFrame[];
  liveFrames: NativePoseFrame[];
  /** The failure's own sentence, recorded on the take. */
  detail: string;
  /** How long the recording ran, when the recorder knows. */
  recordedSeconds: number | null;
  /** How long the analysis ran before it failed. */
  elapsedSeconds: number;
}): SalvagedAnalysis | null {
  const file = input.fileFrames.filter((f) => f.tracked);
  const live = input.liveFrames.filter((f) => f.tracked);
  if (file.length === 0 && live.length === 0) return null;
  const useLive = spanSeconds(live) > spanSeconds(file);
  const rawFrames = useLive ? live : file;
  const lastTimestamp = rawFrames[rawFrames.length - 1].timestamp;
  return {
    rawFrames,
    recordingStats: {
      // The count of frames with a body in them: the read's own count died with it.
      frameCount: rawFrames.length,
      trackedFrameCount: rawFrames.length,
      elapsedSeconds: input.elapsedSeconds,
      assetDurationSeconds: input.recordedSeconds ?? lastTimestamp,
      readerStatus: "stalled",
      analysisPath: useLive ? "live" : "file",
      readerErrorMessage: input.detail,
      ...(useLive ? { liveFallbackReason: "file read failed; the live trace is used as it stood" } : {}),
      visionFailureCount: 0,
      thermalState: "unknown",
      lowPowerModeEnabled: false,
      handPoseElapsedSeconds: 0,
      body3DElapsedSeconds: 0,
      body3DFrameCount: 0,
      body3DAvailable: false,
    },
  };
}
