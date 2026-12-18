/**
 * RTMPOSE, A THIRD SKELETON BESIDE APPLE'S AND MEDIAPIPE'S (2026-12-18). RECORD ONLY.
 *
 * Why: on two Romanian Deadlift sets filmed at 0.5x, MediaPipe saw both wrists on 16-25% of the
 * frames of the saved copy and lost the lifter on 18-22%; RTMPose, read on the same frames with a
 * box around the lifter, saw both wrists on 73-76% and never lost him. A leg ruler (hip-knee plus
 * knee-ankle, median over the take) learned once from one RDL set's sensor value then read the
 * next RDL set and a squat at -4.0% and -4.3% of the sensor, where the shipped scale read +14.8%
 * and +1.2%. That is two takes of evidence, so this build only RECORDS (Rule #6): nothing here is
 * read by the scale blend, a rep count, or any number the app shows. A later round decides on the
 * accuracy ledger whether the leg ruler earns a vote.
 *
 * Top-down, like the model was trained: each read crops the saved copy around Apple's (Vision's)
 * own joints for that moment, padded 1.25x to the model's 192x256 shape, and RTMPose reads the 17
 * COCO keypoints in the crop. No person detector ships: Apple already knows where the lifter is.
 *
 * Model: RTMPose-m, body7, 256x192, SimCC head (OpenMMLab MMPose, Apache-2.0; see
 * client/public/models/README-rtmpose.md). Its weights are stored as float16 and cast to float32
 * when the model loads, which halves the file and measured identical on 1,228 frames.
 *
 * Everything in this file is pure (no model, no video), so `npm test` runs it with no browser.
 */
import type { PoseFrame as NativePoseFrame, PoseJoint } from "./native-av-preview";
import type { SkeletonTransform } from "./second-skeleton";
import { TRANSFORMS } from "./second-skeleton";
import { athleteSkeleton, type StoredBodyModel } from "@shared/athlete-body-model";

export const THIRD_SKELETON_MODEL = "rtmpose-m_simcc-body7_256x192_fp16-weights";
export const THIRD_SKELETON_MODEL_URL = "/models/rtmpose-m-body7.onnx";
/** The model's input, width by height. */
export const RTMPOSE_INPUT_WIDTH = 192;
export const RTMPOSE_INPUT_HEIGHT = 256;
/** SimCC bins per input pixel. */
export const SIMCC_SPLIT_RATIO = 2;
/** RGB order, as the model's own pipeline.json states (to_rgb: true). */
const MEAN_R = 123.675;
const MEAN_G = 116.28;
const MEAN_B = 103.53;
const STD_R = 58.395;
const STD_G = 57.12;
const STD_B = 57.375;
export const RTMPOSE_MEAN = [MEAN_R, MEAN_G, MEAN_B] as const;
export const RTMPOSE_STD = [STD_R, STD_G, STD_B] as const;
/** The box around the body is widened by this much before the crop, as in training. */
export const BOX_PADDING = 1.25;
/** A keypoint is "seen" at this score or above. Uncalibrated. */
export const SEEN_SCORE = 0.3;
const CHANNELS = 3;
const RGBA = 4;
const HALF = 0.5;
const MEDIAN = 0.5;
const EVEN = 2;
const PERCENT = 100;

/** COCO's 17 keypoints, by Apple's joint name. */
export const COCO_KEYPOINTS = [
  "nose", "leftEye", "rightEye", "leftEar", "rightEar",
  "leftShoulder", "rightShoulder", "leftElbow", "rightElbow", "leftWrist", "rightWrist",
  "leftHip", "rightHip", "leftKnee", "rightKnee", "leftAnkle", "rightAnkle",
] as const;

export const THIRD_SKELETON_KEY_JOINTS = [
  "leftWrist", "rightWrist", "leftShoulder", "rightShoulder", "leftHip", "rightHip", "leftKnee", "rightKnee", "leftAnkle", "rightAnkle",
];

/** One RTMPose read: keypoints normalized to the saved copy's picture, top-left origin. */
export type ThirdSkeletonRead = {
  /** Seconds on Apple's clock (the bar trace's clock). */
  t: number;
  keypoints: { name: string; x: number; y: number; score: number }[];
};

export type ThirdSkeletonReport = {
  model: string;
  ran: boolean;
  unavailableBecause: string | null;
  /** From the saved copy being ready to the end, and the reading itself, in milliseconds. */
  durationMs: number;
  readMs: number;
  modelLoadMs: number | null;
  /** The reads it planned, the reads it made, and the reads that had a box (Apple saw the lifter near then). */
  readsPlanned: number;
  framesRead: number;
  framesWithBox: number;
  /** The time budget stopped it before every planned read was made. */
  cutShortByBudget: boolean;
  /** How MediaPipe's agreement put the saved copy on Apple's picture and clock (same/0 when it could not say). */
  transform: SkeletonTransform;
  clockOffsetSeconds: number;
  /** Median seconds between consecutive reads that were made. */
  readIntervalSeconds: number | null;
  /** Share of reads with both wrists at SEEN_SCORE or above. */
  bothWristsSeenShare: number | null;
  /** Per key joint, the longest stretch of the reads it was not seen, in seconds. Null when never seen. */
  longestUnseenSeconds: Record<string, number | null>;
  /** HIP-KNEE + KNEE-ANKLE, median over the take, in Apple's frame pixels: the bar trace's own units. */
  legRuler: {
    leftUnits: number | null;
    rightUnits: number | null;
    bothUnits: number | null;
    frames: number;
  };
  /** The athlete's remembered (settled) thigh plus shin, metres, and that over bothUnits: metres per
   *  trace unit, recorded beside the take's shipped scale. Never voted. */
  rememberedLegMetres: number | null;
  legRulerScale: number | null;
  /** Median wrist distance in torso lengths, RTMPose against Apple and against MediaPipe. */
  wristAgreement: {
    withApple: { medianTorso: number | null; pairs: number };
    withMediapipe: { medianTorso: number | null; pairs: number };
  };
};

/** A crop of the clip, in clip pixels (may run past the picture's edge). */
export type Crop = { x: number; y: number; width: number; height: number };

const DECIMAL_BASE = 10;
const round = (n: number, places: number) => {
  const f = DECIMAL_BASE ** places;
  return Math.round(n * f) / f;
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length * MEDIAN);
  return sorted.length % EVEN === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * HALF;
}

/** Apple's normalized point (bottom-left origin) in the clip's normalized picture (top-left). The
 *  five transforms are their own inverses, so the same table maps the clip back onto Apple's. */
export const appleToClip = (transform: SkeletonTransform, p: { x: number; y: number }) => TRANSFORMS[transform](p);
export const clipToApple = appleToClip;

/**
 * The crop for one read: the box around Apple's joints on the clip's picture, centred, widened by
 * BOX_PADDING, and stretched on its short side to the model's 3:4 shape (TopDownGetBboxCenterScale
 * then TopDownAffine with no rotation, as MMPose prepares a training crop). Null with no joints.
 */
export function cropAroundJoints(
  joints: { x: number; y: number }[],
  clipWidth: number,
  clipHeight: number,
): Crop | null {
  if (joints.length === 0 || clipWidth <= 0 || clipHeight <= 0) return null;
  const xs = joints.map((j) => j.x * clipWidth);
  const ys = joints.map((j) => j.y * clipHeight);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const cx = (x0 + x1) * HALF;
  const cy = (y0 + y1) * HALF;
  let w = (x1 - x0) * BOX_PADDING;
  let h = (y1 - y0) * BOX_PADDING;
  const aspect = RTMPOSE_INPUT_WIDTH / RTMPOSE_INPUT_HEIGHT;
  if (w > h * aspect) h = w / aspect;
  else w = h * aspect;
  if (!(w > 0) || !(h > 0)) return null;
  return { x: cx - w * HALF, y: cy - h * HALF, width: w, height: h };
}

/**
 * How to draw a crop that may run past the picture's edge: the part inside the picture, and where it
 * lands on the model's input (the rest stays black, as MMPose's affine warp pads). Drawing a source
 * rectangle that leaves the image is not reliable across browsers, so it is clipped here.
 */
export function drawRectangles(
  crop: Crop,
  clipWidth: number,
  clipHeight: number,
): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } | null {
  const sx = Math.max(0, crop.x);
  const sy = Math.max(0, crop.y);
  const ex = Math.min(clipWidth, crop.x + crop.width);
  const ey = Math.min(clipHeight, crop.y + crop.height);
  if (ex <= sx || ey <= sy) return null;
  const kx = RTMPOSE_INPUT_WIDTH / crop.width;
  const ky = RTMPOSE_INPUT_HEIGHT / crop.height;
  return {
    sx, sy, sw: ex - sx, sh: ey - sy,
    dx: (sx - crop.x) * kx, dy: (sy - crop.y) * ky, dw: (ex - sx) * kx, dh: (ey - sy) * ky,
  };
}

/** The model's input tensor data from the crop's RGBA pixels: RGB, normalized, channels first. */
export function rgbaToInput(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const plane = width * height;
  const out = new Float32Array(CHANNELS * plane);
  // A plain loop on purpose: 49,152 pixels a read, on a phone, inside the take's time budget.
  for (let p = 0; p < plane; p += 1) {
    for (let c = 0; c < CHANNELS; c += 1) {
      out[c * plane + p] = (rgba[p * RGBA + c] - RTMPOSE_MEAN[c]) / RTMPOSE_STD[c];
    }
  }
  return out;
}

/**
 * SimCC decoding: per keypoint, the bin with the largest response on each axis, divided by the
 * split ratio, is the location in model-input pixels; the score is the mean of the two maxima (as
 * rtmlib's get_simcc_maximum). A score at or below zero marks the keypoint unseen (location -1).
 */
export function decodeSimcc(
  simccX: ArrayLike<number>,
  simccY: ArrayLike<number>,
  keypoints: number,
): { x: number; y: number; score: number }[] {
  const wx = simccX.length / keypoints;
  const wy = simccY.length / keypoints;
  const argmax = (a: ArrayLike<number>, from: number, n: number) => {
    let best = from;
    for (let i = from + 1; i < from + n; i += 1) if (a[i] > a[best]) best = i;
    return { at: best - from, value: a[best] };
  };
  return Array.from({ length: keypoints }, (_, k) => {
    const mx = argmax(simccX, k * wx, wx);
    const my = argmax(simccY, k * wy, wy);
    const score = (mx.value + my.value) * HALF;
    if (score <= 0) return { x: -1, y: -1, score };
    return { x: mx.at / SIMCC_SPLIT_RATIO, y: my.at / SIMCC_SPLIT_RATIO, score };
  });
}

/** A decoded keypoint (model-input pixels) back on the clip's normalized picture. */
export function inputToClip(p: { x: number; y: number }, crop: Crop, clipWidth: number, clipHeight: number) {
  return {
    x: (crop.x + (p.x / RTMPOSE_INPUT_WIDTH) * crop.width) / clipWidth,
    y: (crop.y + (p.y / RTMPOSE_INPUT_HEIGHT) * crop.height) / clipHeight,
  };
}

/** Times to read, on Apple's clock, across the span Apple saw the lifter, in an order that covers the
 *  whole take first and fills in after (so a read cut short by the budget is spread, not truncated). */
export function readTimes(appleFrames: NativePoseFrame[], hz: number, maxReads: number): number[] {
  const tracked = appleFrames.filter((f) => f.tracked && f.joints.length > 0);
  if (tracked.length === 0) return [];
  const from = Math.min(...tracked.map((f) => f.timestamp));
  const to = Math.max(...tracked.map((f) => f.timestamp));
  const count = Math.max(1, Math.min(maxReads, Math.floor((to - from) * hz) + 1));
  const times = Array.from({ length: count }, (_, k) => (count > 1 ? from + (k * (to - from)) / (count - 1) : from));
  return coarseToFine(count).map((i) => times[i]);
}

/** 0..n-1 visited halving the step each pass: 0, n/2, n/4, 3n/4, ... every index once. */
export function coarseToFine(n: number): number[] {
  if (n <= 0) return [];
  const passes = Math.ceil(Math.log2(n)) + 1;
  const steps = Array.from({ length: passes }, (_, k) => EVEN ** (passes - 1 - k));
  const order = steps.flatMap((step) => Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step));
  return [...new Set(order)];
}

/** Apple's tracked frame nearest `t`, within `maxSeconds`. */
export function nearestAppleFrame(appleFrames: NativePoseFrame[], t: number, maxSeconds: number): NativePoseFrame | null {
  let best: NativePoseFrame | null = null;
  appleFrames.forEach((f) => {
    if (!f.tracked || f.joints.length === 0) return;
    if (Math.abs(f.timestamp - t) > maxSeconds) return;
    if (!best || Math.abs(f.timestamp - t) < Math.abs(best.timestamp - t)) best = f;
  });
  return best;
}

/** Apple's joints for the crop: any it reported with a little confidence. */
export const BOX_JOINT_CONFIDENCE = 0.1;
export const boxJointsOnClip = (frame: NativePoseFrame, transform: SkeletonTransform) =>
  frame.joints.filter((j) => j.confidence >= BOX_JOINT_CONFIDENCE).map((j) => appleToClip(transform, j));

type Point = { x: number; y: number };
const seenPoint = (read: ThirdSkeletonRead, name: string): (Point & { score: number }) | null => {
  const k = read.keypoints.find((p) => p.name === name);
  return k && k.score >= SEEN_SCORE ? k : null;
};

/** Hip-knee plus knee-ankle on one side, in Apple's frame pixels, or null when any of the three is unseen. */
export function legUnits(
  read: ThirdSkeletonRead,
  side: "left" | "right",
  transform: SkeletonTransform,
  frameSize: { width: number; height: number },
): number | null {
  const chain = [`${side}Hip`, `${side}Knee`, `${side}Ankle`].map((n) => seenPoint(read, n));
  if (chain.some((p) => p == null)) return null;
  const onApple = (chain as Point[]).map((p) => clipToApple(transform, p));
  const seg = (a: Point, b: Point) => Math.hypot((a.x - b.x) * frameSize.width, (a.y - b.y) * frameSize.height);
  return seg(onApple[0], onApple[1]) + seg(onApple[1], onApple[2]);
}

/** The longest stretch of `reads` (time-sorted) in which `name` is unseen, from the first read to the last. */
export function longestUnseenInReads(reads: ThirdSkeletonRead[], name: string): number | null {
  if (reads.length === 0) return null;
  const seenAt = reads.filter((r) => seenPoint(r, name)).map((r) => r.t);
  if (seenAt.length === 0) return null;
  const edges = [reads[0].t, ...seenAt, reads[reads.length - 1].t];
  return edges.slice(1).reduce((longest, t, i) => Math.max(longest, t - edges[i]), 0);
}

const appleKnown = (frame: NativePoseFrame, name: string): PoseJoint | null => {
  const j = frame.joints.find((x) => x.name === name);
  return j && j.confidence >= HALF ? j : null;
};

const midpoint = (a: Point | null, b: Point | null): Point | null => (a && b ? { x: (a.x + b.x) * HALF, y: (a.y + b.y) * HALF } : null);

/** A MediaPipe read of the saved copy, as the second skeleton keeps it (clip clock, clip picture). */
export type MediapipeRead = { t: number; landmarks: { x: number; y: number; visibility?: number }[] };
const MEDIAPIPE_LEFT_WRIST = 15;
const MEDIAPIPE_RIGHT_WRIST = 16;
const MEDIAPIPE_WRIST = { leftWrist: MEDIAPIPE_LEFT_WRIST, rightWrist: MEDIAPIPE_RIGHT_WRIST } as const;
const MEDIAPIPE_KNOWN = 0.5;
/** A read is compared with another skeleton's frame within this many seconds. */
export const MATCH_SECONDS = 0.05;
const WRISTS = ["leftWrist", "rightWrist"] as const;

export type ThirdSkeletonSummaryInput = {
  reads: ThirdSkeletonRead[];
  appleFrames: NativePoseFrame[];
  mediapipeFrames: MediapipeRead[];
  transform: SkeletonTransform;
  clockOffsetSeconds: number;
  frameSize: { width: number; height: number } | null;
  /** The saved copy's picture in pixels, for distances on it. */
  clipSize: { width: number; height: number } | null;
  rememberedLegMetres: number | null;
};

const DECIMALS_UNITS = 2;
const DECIMALS_FRACTION = 3;
const DECIMALS_SCALE = 8;

/** The numbers the report carries, from the reads. Pure. */
export function summarizeThirdSkeleton(input: ThirdSkeletonSummaryInput) {
  const reads = [...input.reads].sort((a, b) => a.t - b.t);
  const gaps = reads.slice(1).map((r, i) => r.t - reads[i].t);
  const bothWrists = reads.filter((r) => WRISTS.every((w) => seenPoint(r, w))).length;
  const longestUnseenSeconds = Object.fromEntries(
    THIRD_SKELETON_KEY_JOINTS.map((n) => {
      const v = longestUnseenInReads(reads, n);
      return [n, v == null ? null : round(v, DECIMALS_UNITS)];
    }),
  );

  const left: number[] = [];
  const right: number[] = [];
  const both: number[] = [];
  if (input.frameSize) {
    const size = input.frameSize;
    reads.forEach((r) => {
      const l = legUnits(r, "left", input.transform, size);
      const rr = legUnits(r, "right", input.transform, size);
      if (l != null) left.push(l);
      if (rr != null) right.push(rr);
      const sides = [l, rr].filter((v): v is number => v != null);
      if (sides.length > 0) both.push(sides.reduce((a, b) => a + b, 0) / sides.length);
    });
  }
  const bothUnits = median(both);
  const legRulerScale =
    input.rememberedLegMetres != null && bothUnits != null && bothUnits > 0 ? input.rememberedLegMetres / bothUnits : null;

  // Against Apple, in Apple's pixels and torso.
  const withApple: number[] = [];
  if (input.frameSize) {
    const size = input.frameSize;
    reads.forEach((r) => {
      const frame = nearestAppleFrame(input.appleFrames, r.t, MATCH_SECONDS);
      if (!frame) return;
      const torso = (() => {
        const s = midpoint(appleKnown(frame, "leftShoulder"), appleKnown(frame, "rightShoulder"));
        const h = midpoint(appleKnown(frame, "leftHip"), appleKnown(frame, "rightHip"));
        return s && h ? Math.hypot((s.x - h.x) * size.width, (s.y - h.y) * size.height) : null;
      })();
      if (!torso) return;
      WRISTS.forEach((w) => {
        const a = appleKnown(frame, w);
        const k = seenPoint(r, w);
        if (!a || !k) return;
        const onApple = clipToApple(input.transform, k);
        withApple.push(Math.hypot((a.x - onApple.x) * size.width, (a.y - onApple.y) * size.height) / torso);
      });
    });
  }

  // Against MediaPipe, on the clip's picture, in RTMPose's own torso.
  const withMediapipe: number[] = [];
  if (input.clipSize) {
    const size = input.clipSize;
    const dist = (a: Point, b: Point) => Math.hypot((a.x - b.x) * size.width, (a.y - b.y) * size.height);
    reads.forEach((r) => {
      const clipT = r.t - input.clockOffsetSeconds;
      let mp: MediapipeRead | null = null;
      input.mediapipeFrames.forEach((m) => {
        if (Math.abs(m.t - clipT) > MATCH_SECONDS) return;
        if (!mp || Math.abs(m.t - clipT) < Math.abs(mp.t - clipT)) mp = m;
      });
      if (!mp) return;
      const s = midpoint(seenPoint(r, "leftShoulder"), seenPoint(r, "rightShoulder"));
      const h = midpoint(seenPoint(r, "leftHip"), seenPoint(r, "rightHip"));
      const torso = s && h ? dist(s, h) : null;
      if (!torso) return;
      const found = mp as MediapipeRead;
      WRISTS.forEach((w) => {
        const m = found.landmarks[MEDIAPIPE_WRIST[w]];
        const k = seenPoint(r, w);
        if (!m || (m.visibility ?? 0) < MEDIAPIPE_KNOWN || !k) return;
        withMediapipe.push(dist(m, k) / torso);
      });
    });
  }

  const roundOrNull = (v: number | null, places: number) => (v == null ? null : round(v, places));
  return {
    readIntervalSeconds: roundOrNull(median(gaps), DECIMALS_FRACTION),
    bothWristsSeenShare: reads.length > 0 ? round(bothWrists / reads.length, DECIMALS_FRACTION) : null,
    longestUnseenSeconds,
    legRuler: {
      leftUnits: roundOrNull(median(left), DECIMALS_UNITS),
      rightUnits: roundOrNull(median(right), DECIMALS_UNITS),
      bothUnits: roundOrNull(bothUnits, DECIMALS_UNITS),
      frames: both.length,
    },
    rememberedLegMetres: input.rememberedLegMetres,
    legRulerScale: roundOrNull(legRulerScale, DECIMALS_SCALE),
    wristAgreement: {
      withApple: { medianTorso: roundOrNull(median(withApple), DECIMALS_FRACTION), pairs: withApple.length },
      withMediapipe: { medianTorso: roundOrNull(median(withMediapipe), DECIMALS_FRACTION), pairs: withMediapipe.length },
    },
  };
}

/** One line for the debug console. */
export function describeThirdSkeleton(r: ThirdSkeletonReport): string {
  if (!r.ran) return `third skeleton (RTMPose) did not run: ${r.unavailableBecause} after ${r.durationMs}ms`;
  const pct = (v: number | null) => (v == null ? "n/a" : `${Math.round(v * PERCENT)}%`);
  return [
    `third skeleton (RTMPose): ${r.framesRead}/${r.readsPlanned} reads (${r.framesWithBox} with a box) in ${r.readMs}ms`,
    r.cutShortByBudget ? "cut short by its budget" : null,
    `both wrists seen ${pct(r.bothWristsSeenShare)}`,
    `leg ruler ${r.legRuler.bothUnits ?? "n/a"} units over ${r.legRuler.frames} reads`,
    r.legRulerScale != null ? `leg scale ${r.legRulerScale} m/unit (recorded, not voted)` : null,
    `wrists vs Apple ${r.wristAgreement.withApple.medianTorso ?? "n/a"} torso, vs MediaPipe ${r.wristAgreement.withMediapipe.medianTorso ?? "n/a"} torso`,
  ]
    .filter((s): s is string => s != null)
    .join("; ");
}

/** The athlete's remembered thigh plus shin in metres, when both have settled in their one
 *  skeleton (athleteSkeleton); null otherwise. */
export function rememberedLegMetresFrom(stored: StoredBodyModel | null | undefined): number | null {
  const model = athleteSkeleton(stored).model;
  return model.femur && model.shin ? model.femur.metres + model.shin.metres : null;
}
