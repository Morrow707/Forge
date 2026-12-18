/**
 * Runs RTMPose over the saved copy of a take, after Apple's body tracker and MediaPipe have read
 * it, for every native tracker (use-av-body-tracking.ts). RECORD ONLY: the take's frames, its reps
 * and its scale never see what this reads. See third-skeleton.ts for why it exists.
 *
 * The model and the clip are opened the moment the saved copy exists, so loading overlaps Apple's
 * own file read (Rule #3: speed up, never cut). The reads start once Apple's frames are in, because
 * each read is cropped around Apple's joints, and they run inside a fixed budget: the take waits at
 * most THIRD_SKELETON_BUDGET_MS (plus a grace for the read in progress), and what was read by then
 * is what is recorded. The reads are visited coarse to fine, so a read cut short still spans the
 * take. Nothing here can refuse a take (Rule #1): any failure records why, and the take saves
 * exactly as it would have without it.
 */
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";
import type { SkeletonTransform } from "./second-skeleton";
import {
  THIRD_SKELETON_MODEL,
  boxJointsOnClip,
  cropAroundJoints,
  nearestAppleFrame,
  readTimes,
  summarizeThirdSkeleton,
  type Crop,
  type MediapipeRead,
  type ThirdSkeletonRead,
  type ThirdSkeletonReport,
} from "./third-skeleton";

/** How long the take waits for RTMPose once Apple and MediaPipe are done. Uncalibrated: the first
 *  phone takes' `readMs` and `framesRead` say what a phone manages in it. */
export const THIRD_SKELETON_BUDGET_MS = 8000;
/** Once the budget is spent, the read in progress gets this long before the take moves on. */
const STOP_GRACE_MS = 2000;
/** Reads per second across the take, and the most it plans on a long one. */
const READ_HZ = 15;
const MAX_READS = 300;
/** A read is cropped around Apple's frame nearest it, within this many seconds. */
const BOX_MAX_SECONDS = 0.25;

type Keypoint = { name: string; x: number; y: number; score: number };
export type ThirdSkeletonReader = {
  clipWidth: number;
  clipHeight: number;
  duration: number;
  readAt: (t: number, crop: Crop) => Promise<Keypoint[] | null>;
  close: () => void;
};

export type ThirdSkeletonFinishInput = {
  appleFrames: NativePoseFrame[];
  frameSize: { width: number; height: number } | null;
  /** From MediaPipe's agreement with Apple when it had one; "same" and 0 otherwise. */
  transform: SkeletonTransform;
  clockOffsetSeconds: number;
  mediapipeFrames: MediapipeRead[];
  rememberedLegMetres: number | null;
};

export type ThirdSkeletonRun = {
  abandon: () => void;
  /** Reads inside the budget and reports. Never throws. */
  finish: (input: ThirdSkeletonFinishInput) => Promise<ThirdSkeletonReport>;
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** THE BUDGET IS THE PHONE'S CLOCK, NOT ONE TIMER (2026-12-18). A single 10s setTimeout ran late
 *  while the phone was busy (the camera up for the next take): row left sets 7 and 9 waited 83s and
 *  161s for a recorded-only skeleton. Waiting in short steps that each re-read performance.now()
 *  ends within one step of the deadline however late the timers fire. */
export const BUDGET_POLL_MS = 250;
async function untilClock(at: number): Promise<void> {
  while (performance.now() < at) await sleep(Math.min(BUDGET_POLL_MS, Math.max(0, at - performance.now())));
}

/** A report with nothing read, and why. */
export function emptyThirdSkeletonReport(
  unavailableBecause: string | null,
  durationMs: number,
  transform: SkeletonTransform = "same",
  clockOffsetSeconds = 0,
): ThirdSkeletonReport {
  return {
    model: THIRD_SKELETON_MODEL,
    ran: false,
    unavailableBecause,
    durationMs,
    readMs: 0,
    modelLoadMs: null,
    readsPlanned: 0,
    framesRead: 0,
    framesWithBox: 0,
    cutShortByBudget: false,
    transform,
    clockOffsetSeconds,
    readIntervalSeconds: null,
    bothWristsSeenShare: null,
    longestUnseenSeconds: {},
    legRuler: { leftUnits: null, rightUnits: null, bothUnits: null, frames: 0 },
    rememberedLegMetres: null,
    legRulerScale: null,
    wristAgreement: { withApple: { medianTorso: null, pairs: 0 }, withMediapipe: { medianTorso: null, pairs: 0 } },
  };
}

/**
 * Opens the model and the clip as soon as `blobPromise` resolves. `openReader` is
 * openRtmposeReader in the app (loaded on demand) and a fake in the tests.
 */
export function startThirdSkeleton(
  blobPromise: Promise<Blob>,
  openReader: (url: string) => Promise<ThirdSkeletonReader>,
): ThirdSkeletonRun {
  const startedAt = performance.now();
  let reader: ThirdSkeletonReader | null = null;
  let url: string | null = null;
  let abandoned = false;
  let openedAt: number | null = null;
  const cleanUp = () => {
    reader?.close();
    reader = null;
    if (url) URL.revokeObjectURL(url);
    url = null;
  };
  const opening: Promise<string | null> = (async () => {
    try {
      const blob = await blobPromise;
      url = URL.createObjectURL(blob);
      const opened = await openReader(url);
      if (abandoned) {
        opened.close();
        return "abandoned";
      }
      reader = opened;
      openedAt = performance.now();
      return null;
    } catch (err) {
      return message(err);
    }
  })();

  return {
    abandon() {
      abandoned = true;
      cleanUp();
    },
    async finish(input) {
      const finishAt = performance.now();
      const deadline = finishAt + THIRD_SKELETON_BUDGET_MS;
      const elapsed = () => Math.round(performance.now() - startedAt);
      const empty = (why: string) => emptyThirdSkeletonReport(why, elapsed(), input.transform, input.clockOffsetSeconds);
      try {
        const opened = await Promise.race([opening, untilClock(finishAt + THIRD_SKELETON_BUDGET_MS).then(() => "not ready")]);
        if (opened === "not ready") {
          abandoned = true;
          cleanUp();
          return empty("RTMPose model or clip not ready within its budget");
        }
        const active = reader as ThirdSkeletonReader | null;
        if (opened || !active) {
          cleanUp();
          return empty(opened ?? "no clip to read");
        }
        const times = readTimes(input.appleFrames, READ_HZ, MAX_READS);
        const reads: ThirdSkeletonRead[] = [];
        let framesRead = 0;
        let framesWithBox = 0;
        let stopped = false;
        const readsStartedAt = performance.now();
        const reading = times.reduce<Promise<boolean>>(async (prev, t) => {
          if ((await prev) || stopped || performance.now() > deadline) return true;
          const frame = nearestAppleFrame(input.appleFrames, t, BOX_MAX_SECONDS);
          if (!frame) return false;
          const crop = cropAroundJoints(boxJointsOnClip(frame, input.transform), active.clipWidth, active.clipHeight);
          if (!crop) return false;
          framesWithBox += 1;
          const keypoints = await active.readAt(t - input.clockOffsetSeconds, crop);
          if (stopped || performance.now() > deadline + STOP_GRACE_MS) return true;
          framesRead += 1;
          if (keypoints) reads.push({ t, keypoints });
          return false;
        }, Promise.resolve(false));
        const msLeft = Math.max(0, deadline - performance.now());
        const cutShort = await Promise.race([
          reading,
          untilClock(performance.now() + msLeft + STOP_GRACE_MS).then(() => {
            stopped = true;
            return true;
          }),
        ]);
        const readMs = Math.round(performance.now() - readsStartedAt);
        const clipSize = { width: active.clipWidth, height: active.clipHeight };
        cleanUp();
        const summary = summarizeThirdSkeleton({
          reads,
          appleFrames: input.appleFrames,
          mediapipeFrames: input.mediapipeFrames,
          transform: input.transform,
          clockOffsetSeconds: input.clockOffsetSeconds,
          frameSize: input.frameSize,
          clipSize,
          rememberedLegMetres: input.rememberedLegMetres,
        });
        return {
          ...emptyThirdSkeletonReport(null, elapsed(), input.transform, input.clockOffsetSeconds),
          ...summary,
          ran: true,
          readMs,
          modelLoadMs: openedAt != null ? Math.round(openedAt - startedAt) : null,
          readsPlanned: times.length,
          framesRead,
          framesWithBox,
          cutShortByBudget: cutShort,
        };
      } catch (err) {
        cleanUp();
        return empty(message(err));
      }
    },
  };
}
