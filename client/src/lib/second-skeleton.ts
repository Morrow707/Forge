/**
 * THE SECOND SKELETON: MEDIAPIPE BESIDE APPLE'S BODY TRACKER, WITH OVERWATCH DECIDING (2026-12-06).
 *
 * Scott: "nothing rejects so if media pipe doesn't know ai overwatch should be searching for
 * something that's accurate, if media pipe does know then we can use it. All camera systems work
 * separately but together, the main goal is accuracy and cohesiveness."
 *
 * Apple's body tracker reads every frame during the take. MediaPipe reads the saved clip after
 * it. This module is the overwatch rule that puts the two together, joint by joint. Neither
 * leads (Rule #3): a joint is taken from whichever skeleton the evidence supports.
 *
 *   1. AGREEMENT FIRST. On frames where both are confident, the two skeletons are compared. If
 *      they do not line up (another person, a rotated or mirrored clip), MediaPipe is not used on
 *      this take and the reason is recorded. Apple's frames are left exactly as they were.
 *   2. APPLE DOES NOT KNOW, MEDIAPIPE DOES: the joint (or the whole frame, where Apple lost the
 *      body) is taken from MediaPipe, if MediaPipe's body is the same person (its hips and
 *      shoulders sit where Apple's lifter is).
 *   3. BOTH KNOW AND DISAGREE: the joint that jumped away from its own neighbours is the wrong
 *      one. If Apple's joint jumped and MediaPipe's sits where the neighbours say it should,
 *      MediaPipe's is used; otherwise Apple's stays. Recorded either way.
 *   4. NEITHER KNOWS: nothing is invented. The frame keeps what it had (Rule #1: nothing is
 *      refused, nothing is made up), and the count is recorded.
 *
 * Every threshold is an uncalibrated guess, named here so it can be tuned from recorded takes.
 */
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { PoseFrame as NativePoseFrame, PoseJoint } from "./native-av-preview";
import { measureEffect, type FillEvent, type SecondSkeletonEffect } from "./second-skeleton-effect";

/** A MediaPipe read of the clip at time `t` (seconds from the start of the recording). */
export type SecondSkeletonSample = {
  t: number;
  landmarks: NormalizedLandmark[];
  /** The other people MediaPipe found in the same picture, when it was asked for several. */
  others?: NormalizedLandmark[][];
};

/** How MediaPipe's picture maps onto Apple's: the clip may be decoded rotated or mirrored. */
export type SkeletonTransform = "same" | "mirrored" | "upside_down" | "turned_left" | "turned_right";

export type SecondSkeletonReport = {
  /** MediaPipe reads that found a body. */
  samplesWithBody: number;
  agreement: {
    framesCompared: number;
    jointsCompared: number;
    /** Median joint-to-joint distance between the skeletons, in torso lengths. */
    medianErrorTorso: number | null;
    transform: SkeletonTransform | null;
    /** Seconds added to MediaPipe's clock to land on Apple's. */
    timeOffsetSeconds: number | null;
    usable: boolean;
    /** Why MediaPipe was not used, when it was not. */
    notUsedBecause: "too_few_frames_to_compare" | "skeletons_disagree" | null;
  };
  /** Frames Apple had no body on, filled with MediaPipe's body. */
  framesFilled: number;
  /** Joints Apple did not see (or saw too faintly) that MediaPipe did. Keyed by joint name. */
  jointsFilled: Record<string, number>;
  /** Joints where Apple's reading jumped away from its neighbours and MediaPipe's did not. */
  jointsReplacedAsJumped: number;
  /** Both confident, disagreeing, and nothing to say which is right: Apple's was kept. */
  disputesKept: number;
  /** MediaPipe found a body that was not the lifter (or not anchored to the lifter): not used. */
  otherPersonSkipped: number;
  /** Samples where MediaPipe's first person was not the lifter and another person in the same
   *  picture was: that one was read (round thirty-six, 2026-12-08). */
  lifterChosenAmongSeveral: number;
  /** Apple saw too little of the body to compare against, so MediaPipe's read stands alone. */
  usedAlone: boolean;
  /** WHAT THIS TAKE TEACHES (Scott, 2026-12-06: "When any camera system is like 90% confident
   *  maybe we mark those frames and say this is what we're looking for"). Joints where Apple and
   *  MediaPipe were BOTH at least 90% sure, agreed, and Apple's joint sat where its neighbours put
   *  it: the habitual gap between the two skeletons on those joints, in torso lengths (Apple minus
   *  MediaPipe, x right, y up). shared/second-skeleton-learning.ts learns each lift's settings from
   *  these between takes. Measured on MediaPipe's RAW read, so a learned setting never teaches itself. */
  teaching: SecondSkeletonTeaching;
  /** The learned version this take ran on, or null for the starting guesses. */
  learnedVersion: string | null;
  /** When in the take MediaPipe stepped in and what it did to each joint's blind time. See
   *  second-skeleton-effect.ts. Absent when MediaPipe added nothing. */
  effect?: SecondSkeletonEffect;
};

export type SecondSkeletonTeaching = {
  confidenceAtLeast: number;
  frames: number;
  joints: Record<string, { n: number; dx: number; dy: number }>;
  errorMedianTorso: number | null;
  errorP90Torso: number | null;
};

/** A lift's learned settings for combining the two skeletons (shared/second-skeleton-versions-on-record.json). */
export type LearnedSecondSkeleton = {
  version: string;
  /** Apple minus MediaPipe, torso lengths, per joint: added to MediaPipe's read before it is used. */
  jointOffsets: Record<string, { dx: number; dy: number }>;
  agreementMaxErrorTorso: number;
};

/** "90% confident" -- both skeletons this sure of a joint before it may teach. */
export const TEACHING_CONFIDENCE = 0.9;
const P90 = 0.9;

// Apple Vision's joint names and MediaPipe's BlazePose landmark numbers for the same joint. Written
// out here rather than read from pose-tracking.ts, which loads MediaPipe itself: the eight native
// trackers import this module and MediaPipe is loaded only when the clip is read. The test holds
// these equal to POSE_LANDMARKS.
// BlazePose's landmark order, by Apple's joint name; null where Apple has no joint (the inner and
// outer eye corners, the mouth, the fingers, the heels and toes past the ankles).
const BLAZEPOSE_ORDER: (string | null)[] = [
  "nose", null, "leftEye", null, null, "rightEye", null, "leftEar", "rightEar", null, null,
  "leftShoulder", "rightShoulder", "leftElbow", "rightElbow", "leftWrist", "rightWrist",
  null, null, null, null, null, null,
  "leftHip", "rightHip", "leftKnee", "rightKnee", "leftAnkle", "rightAnkle",
];
export const JOINTS: { name: string; index: number }[] = BLAZEPOSE_ORDER.flatMap((name, index) =>
  name ? [{ name, index }] : [],
);

/** A joint is "known" at this confidence or above: pose-tracking's own visibility floor. */
export const KNOWN_CONFIDENCE = 0.5;
/** The skeletons agree when their joints sit this close, in torso lengths. Uncalibrated. */
export const AGREEMENT_MAX_ERROR_TORSO = 0.2;
const MIN_FRAMES_TO_COMPARE = 5;
const MIN_JOINTS_TO_COMPARE = 20;
/** MediaPipe's body is the lifter when its hips and shoulders sit this close to Apple's. */
export const SAME_PERSON_MAX_TORSO = 0.35;
/** Two readings of one joint disagree past this, in torso lengths. */
export const DISPUTE_TORSO = 0.35;
/** ...and the one that sits within this of its neighbours' prediction is believed. */
const NEIGHBOUR_AGREE_TORSO = 0.15;
/** A MediaPipe read matches an Apple frame within this many seconds (or 0.6 of a frame gap). */
const MIN_MATCH_SECONDS = 0.02;
const MATCH_FRACTION_OF_FRAME_GAP = 0.6;
/** An inserted frame must have an Apple frame of the lifter within this many seconds. */
const MAX_ANCHOR_SECONDS = 1.5;
/** A jumped-joint prediction uses neighbours within this many seconds. */
const MAX_NEIGHBOUR_SECONDS = 0.2;
/** The saved copy's clock is searched this far either side of Apple's, in these steps. */
const MAX_CLOCK_OFFSET_SECONDS = 0.2;
const STEPS_PER_SECOND = 60;
const BOTH_SIDES = 2;
const CLOCK_OFFSET_STEP_SECONDS = 1 / STEPS_PER_SECOND;
const MEDIAN = 0.5;
const HALF = 0.5;

type Point = { x: number; y: number };
type Read = Map<string, { x: number; y: number; confidence: number }>;

// Vision's normalized picture has y pointing UP from the bottom; MediaPipe's points DOWN from the top.
export const TRANSFORMS: Record<SkeletonTransform, (p: Point) => Point> = {
  same: (p) => ({ x: p.x, y: 1 - p.y }),
  mirrored: (p) => ({ x: 1 - p.x, y: 1 - p.y }),
  upside_down: (p) => ({ x: 1 - p.x, y: p.y }),
  turned_left: (p) => ({ x: p.y, y: p.x }),
  turned_right: (p) => ({ x: 1 - p.y, y: 1 - p.x }),
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * MEDIAN)];
}

function percentile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * q)];
}

/** MediaPipe's read moved by a lift's learned habitual gap, scaled by this frame's torso. */
function withOffsets(
  read: Read,
  offsets: LearnedSecondSkeleton["jointOffsets"] | undefined,
  torsoPx: number,
  frame: { frameWidth: number; frameHeight: number },
): Read {
  if (!offsets) return read;
  return new Map(
    [...read.entries()].map(([name, j]) => {
      const o = offsets[name];
      if (!o) return [name, j];
      return [name, { ...j, x: j.x + (o.dx * torsoPx) / frame.frameWidth, y: j.y + (o.dy * torsoPx) / frame.frameHeight }];
    }),
  );
}

function readOfSample(sample: SecondSkeletonSample, transform: SkeletonTransform): Read {
  const read: Read = new Map();
  JOINTS.forEach(({ name, index }) => {
    const lm = sample.landmarks[index];
    if (!lm) return;
    const p = TRANSFORMS[transform]({ x: lm.x, y: lm.y });
    read.set(name, { x: p.x, y: p.y, confidence: lm.visibility ?? 0 });
  });
  return read;
}

function readOfFrame(frame: NativePoseFrame): Read {
  return new Map(frame.joints.map((j) => [j.name, { x: j.x, y: j.y, confidence: j.confidence }]));
}

const known = (read: Read, name: string) => {
  const j = read.get(name);
  return j && j.confidence >= KNOWN_CONFIDENCE ? j : null;
};

/** Distance between two normalized points in the frame's pixels. */
function pixelDistance(a: Point, b: Point, frame: NativePoseFrame): number {
  return Math.hypot((a.x - b.x) * frame.frameWidth, (a.y - b.y) * frame.frameHeight);
}

function midpoint(read: Read, a: string, b: string): Point | null {
  const pa = known(read, a);
  const pb = known(read, b);
  if (!pa || !pb) return null;
  return { x: (pa.x + pb.x) * HALF, y: (pa.y + pb.y) * HALF };
}

/** Shoulder-centre to hip-centre in pixels, or null when the torso was not seen. */
function torsoPixels(read: Read, frame: NativePoseFrame): number | null {
  const s = midpoint(read, "leftShoulder", "rightShoulder");
  const h = midpoint(read, "leftHip", "rightHip");
  if (!s || !h) return null;
  const d = pixelDistance(s, h, frame);
  return d > 0 ? d : null;
}

function medianFrameGap(frames: NativePoseFrame[]): number {
  const gaps = frames.slice(1).map((f, i) => f.timestamp - frames[i].timestamp).filter((g) => g > 0);
  return median(gaps) ?? 0;
}

function nearestFrameIndex(frames: NativePoseFrame[], t: number): number {
  if (frames.length === 0) return -1;
  return frames.reduce(
    (best, f, i) => (Math.abs(f.timestamp - t) < Math.abs(frames[best].timestamp - t) ? i : best),
    0,
  );
}

/** Each MediaPipe read moved by `offset` seconds onto Apple's clock. */
const shifted = (samples: SecondSkeletonSample[], offset: number) =>
  offset === 0 ? samples : samples.map((s) => ({ ...s, t: s.t + offset }));

function scoreAlignment(
  appleFrames: NativePoseFrame[],
  samples: SecondSkeletonSample[],
  transform: SkeletonTransform,
  offset: number,
  tolerance: number,
  offsets?: LearnedSecondSkeleton["jointOffsets"],
) {
  const errors: number[] = [];
  const framesWithError = new Set<number>();
  shifted(samples, offset).forEach((s) => {
    const i = nearestFrameIndex(appleFrames, s.t);
    if (i < 0 || Math.abs(appleFrames[i].timestamp - s.t) > tolerance) return;
    const frame = appleFrames[i];
    const apple = readOfFrame(frame);
    const torso = torsoPixels(apple, frame);
    if (!torso) return;
    const mp = withOffsets(readOfSample(s, transform), offsets, torso, frame);
    JOINTS.forEach(({ name }) => {
      const a = known(apple, name);
      const m = known(mp, name);
      if (!a || !m) return;
      errors.push(pixelDistance(a, m, frame) / torso);
      framesWithError.add(i);
    });
  });
  return { transform, offset, error: median(errors), joints: errors.length, frames: framesWithError.size };
}

/**
 * Compares the two skeletons on frames both saw and finds how MediaPipe's picture lines up with
 * Apple's: which way the clip was decoded, and how far its clock sits from Apple's (the saved copy
 * may start a frame or two apart). The pairing with the smallest median joint error wins.
 */
export function compareSkeletons(
  appleFrames: NativePoseFrame[],
  samples: SecondSkeletonSample[],
  learned?: LearnedSecondSkeleton | null,
): SecondSkeletonReport["agreement"] {
  const tolerance = Math.max(MIN_MATCH_SECONDS, medianFrameGap(appleFrames) * MATCH_FRACTION_OF_FRAME_GAP);
  const offsets = Array.from(
    { length: Math.round((BOTH_SIDES * MAX_CLOCK_OFFSET_SECONDS) / CLOCK_OFFSET_STEP_SECONDS) + 1 },
    (_, k) => -MAX_CLOCK_OFFSET_SECONDS + k * CLOCK_OFFSET_STEP_SECONDS,
  );
  const scored = (Object.keys(TRANSFORMS) as SkeletonTransform[]).flatMap((transform) =>
    offsets.map((offset) => scoreAlignment(appleFrames, samples, transform, offset, tolerance, learned?.jointOffsets)),
  );
  const enough = scored.filter(
    (c) => c.error != null && c.frames >= MIN_FRAMES_TO_COMPARE && c.joints >= MIN_JOINTS_TO_COMPARE,
  );
  // Smallest error first; on a tie (a lifter standing still reads the same at every offset) the
  // smallest clock shift wins.
  const best = enough.sort(
    (a, b) => (a.error as number) - (b.error as number) || Math.abs(a.offset) - Math.abs(b.offset),
  )[0];
  if (!best) {
    const most = [...scored].sort((a, b) => b.joints - a.joints)[0];
    return {
      framesCompared: most?.frames ?? 0,
      jointsCompared: most?.joints ?? 0,
      medianErrorTorso: most?.error ?? null,
      transform: null,
      timeOffsetSeconds: null,
      usable: false,
      notUsedBecause: "too_few_frames_to_compare",
    };
  }
  const usable = (best.error as number) <= (learned?.agreementMaxErrorTorso ?? AGREEMENT_MAX_ERROR_TORSO);
  return {
    framesCompared: best.frames,
    jointsCompared: best.joints,
    medianErrorTorso: best.error,
    transform: best.transform,
    timeOffsetSeconds: best.offset,
    usable,
    notUsedBecause: usable ? null : "skeletons_disagree",
  };
}

function toJoints(read: Read): PoseJoint[] {
  return [...read.entries()].map(([name, j]) => ({ name, x: j.x, y: j.y, confidence: j.confidence }));
}

/** Where the lifter's shoulders and hips were around time t, from Apple's own frames. */
function lifterAround(frames: NativePoseFrame[], t: number) {
  const before = [...frames].reverse().find((f) => f.timestamp <= t && t - f.timestamp <= MAX_ANCHOR_SECONDS);
  const after = frames.find((f) => f.timestamp >= t && f.timestamp - t <= MAX_ANCHOR_SECONDS);
  const anchors = [before, after].filter((f): f is NativePoseFrame => f != null);
  const reads = anchors
    .map((f) => ({ f, read: readOfFrame(f) }))
    .map(({ f, read }) => ({
      f,
      shoulders: midpoint(read, "leftShoulder", "rightShoulder"),
      hips: midpoint(read, "leftHip", "rightHip"),
      torso: torsoPixels(read, f),
    }))
    .filter((a) => a.shoulders && a.hips && a.torso);
  if (reads.length === 0) return null;
  const avg = (pick: (a: (typeof reads)[number]) => Point) => ({
    x: reads.reduce((s, a) => s + pick(a).x, 0) / reads.length,
    y: reads.reduce((s, a) => s + pick(a).y, 0) / reads.length,
  });
  return {
    shoulders: avg((a) => a.shoulders as Point),
    hips: avg((a) => a.hips as Point),
    torso: reads.reduce((s, a) => s + (a.torso as number), 0) / reads.length,
    frame: reads[0].f,
  };
}

/** How far this read's shoulders and hips sit from the lifter's, in the lifter's torso lengths;
 *  null when the read has no shoulders or hips to compare. */
function personOffsetTorso(mp: Read, lifter: NonNullable<ReturnType<typeof lifterAround>>): number | null {
  const s = midpoint(mp, "leftShoulder", "rightShoulder");
  const h = midpoint(mp, "leftHip", "rightHip");
  if (!s || !h) return null;
  return Math.max(pixelDistance(s, lifter.shoulders, lifter.frame), pixelDistance(h, lifter.hips, lifter.frame)) / lifter.torso;
}

/** Where a joint should be at frame i, from Apple's confident neighbours either side. */
function predictedFromNeighbours(frames: NativePoseFrame[], i: number, name: string): Point | null {
  const t = frames[i].timestamp;
  const prev = frames[i - 1];
  const next = frames[i + 1];
  if (!prev || !next || t - prev.timestamp > MAX_NEIGHBOUR_SECONDS || next.timestamp - t > MAX_NEIGHBOUR_SECONDS) {
    return null;
  }
  const a = known(readOfFrame(prev), name);
  const b = known(readOfFrame(next), name);
  if (!a || !b) return null;
  return { x: (a.x + b.x) * HALF, y: (a.y + b.y) * HALF };
}

/**
 * Puts the two skeletons together. Apple's frames come back as they were wherever MediaPipe adds
 * nothing; filled frames carry `filledBy: "mediapipe"`. Never throws, never drops an Apple frame.
 */
export function combineSkeletons(
  appleFrames: NativePoseFrame[],
  samples: SecondSkeletonSample[],
  options: { frameSize?: { width: number; height: number }; learned?: LearnedSecondSkeleton | null } = {},
): { frames: NativePoseFrame[]; report: SecondSkeletonReport } {
  const learned = options.learned ?? null;
  const agreement = compareSkeletons(appleFrames, samples, learned);
  const report: SecondSkeletonReport = {
    samplesWithBody: samples.length,
    agreement,
    framesFilled: 0,
    jointsFilled: {},
    jointsReplacedAsJumped: 0,
    disputesKept: 0,
    otherPersonSkipped: 0,
    lifterChosenAmongSeveral: 0,
    usedAlone: false,
    teaching: { confidenceAtLeast: TEACHING_CONFIDENCE, frames: 0, joints: {}, errorMedianTorso: null, errorP90Torso: null },
    learnedVersion: learned?.version ?? null,
  };
  const appleSawTooLittle = appleFrames.length < MIN_FRAMES_TO_COMPARE && samples.length >= MIN_FRAMES_TO_COMPARE;
  if (appleSawTooLittle && options.frameSize) {
    return mediapipeAlone(appleFrames, samples, options.frameSize, report);
  }
  if (!agreement.usable || !agreement.transform) return { frames: appleFrames, report };
  const transform = agreement.transform;
  const onAppleClock = shifted(samples, agreement.timeOffsetSeconds ?? 0);
  const tolerance = Math.max(MIN_MATCH_SECONDS, medianFrameGap(appleFrames) * MATCH_FRACTION_OF_FRAME_GAP);

  const merged = appleFrames.map((f) => ({ ...f, joints: [...f.joints] }));
  const inserted: NativePoseFrame[] = [];
  const lessons: { name: string; dx: number; dy: number; error: number }[] = [];
  const teachingFrames = new Set<number>();
  const events: FillEvent[] = [];

  onAppleClock.forEach((sample) => {
    const i = nearestFrameIndex(appleFrames, sample.t);
    const matched = i >= 0 && Math.abs(appleFrames[i].timestamp - sample.t) <= tolerance;
    const lifter = lifterAround(appleFrames, sample.t);
    // EVERY PERSON MEDIAPIPE SAW IN THIS PICTURE IS HELD AGAINST WHERE APPLE HAS THE LIFTER, and
    // the nearest one within the same-person distance is read. With one person returned this is
    // the old test; with several, somebody else standing in front no longer costs the sample.
    const people = [sample.landmarks, ...(sample.others ?? [])].map((landmarks, k) => {
      const read = readOfSample({ t: sample.t, landmarks }, transform);
      const placed = lifter ? withOffsets(read, learned?.jointOffsets, lifter.torso, lifter.frame) : read;
      return { raw: read, mp: placed, off: lifter ? personOffsetTorso(placed, lifter) : null, first: k === 0 };
    });
    const chosen = people
      .filter((p): p is typeof p & { off: number } => p.off != null && p.off <= SAME_PERSON_MAX_TORSO)
      .sort((a, b) => a.off - b.off)[0];
    if (!lifter || !chosen) {
      report.otherPersonSkipped += 1;
      return;
    }
    if (!chosen.first) report.lifterChosenAmongSeveral += 1;
    const raw = chosen.raw;
    const mp = chosen.mp;
    if (!matched) {
      // Apple lost the body here; MediaPipe saw the lifter.
      inserted.push({
        frameIndex: -1,
        timestamp: sample.t,
        tracked: true,
        joints: toJoints(mp).filter((j) => j.confidence >= KNOWN_CONFIDENCE),
        frameWidth: lifter.frame.frameWidth,
        frameHeight: lifter.frame.frameHeight,
        filledBy: "mediapipe",
      });
      report.framesFilled += 1;
      events.push({ t: sample.t, what: "frame" });
      return;
    }
    const frame = merged[i];
    const apple = readOfFrame(frame);
    const torso = torsoPixels(apple, frame) ?? lifter.torso;
    JOINTS.forEach(({ name }) => {
      const lesson = teachingLesson(appleFrames, i, name, apple, raw, frame, torso);
      if (lesson) {
        lessons.push(lesson);
        teachingFrames.add(i);
      }
      const m = known(mp, name);
      if (!m) return;
      const a = known(apple, name);
      if (!a) {
        frame.joints = [...frame.joints.filter((j) => j.name !== name), { name, x: m.x, y: m.y, confidence: m.confidence }];
        report.jointsFilled[name] = (report.jointsFilled[name] ?? 0) + 1;
        events.push({ t: frame.timestamp, what: "joint", joint: name });
        return;
      }
      if (pixelDistance(a, m, frame) / torso <= DISPUTE_TORSO) return;
      const predicted = predictedFromNeighbours(appleFrames, i, name);
      const appleJumped = predicted != null && pixelDistance(a, predicted, frame) / torso > DISPUTE_TORSO;
      const mediapipeFits = predicted != null && pixelDistance(m, predicted, frame) / torso <= NEIGHBOUR_AGREE_TORSO;
      if (appleJumped && mediapipeFits) {
        frame.joints = frame.joints.map((j) => (j.name === name ? { name, x: m.x, y: m.y, confidence: m.confidence } : j));
        report.jointsReplacedAsJumped += 1;
        events.push({ t: frame.timestamp, what: "jumped", joint: name });
        return;
      }
      report.disputesKept += 1;
    });
  });

  report.teaching = summarizeLessons(lessons, teachingFrames.size);
  const frames = [...merged, ...inserted].sort((a, b) => a.timestamp - b.timestamp);
  report.effect = effectOrNothing(appleFrames, frames, events);
  return { frames, report };
}

/** The effect record never costs a take its frames: a throw here records nothing. */
function effectOrNothing(before: NativePoseFrame[], after: NativePoseFrame[], events: FillEvent[]): SecondSkeletonEffect | undefined {
  try {
    return measureEffect(before, after, events, KNOWN_CONFIDENCE, medianFrameGap(before));
  } catch {
    return undefined;
  }
}

/** One joint on one frame, IF it may teach: both skeletons at least 90% sure, the two within the
 *  dispute distance, and Apple's joint where its own neighbours put it (a joint that jumped teaches
 *  nothing). Measured on MediaPipe's raw read. */
function teachingLesson(
  appleFrames: NativePoseFrame[],
  i: number,
  name: string,
  apple: Read,
  raw: Read,
  frame: NativePoseFrame,
  torso: number,
): { name: string; dx: number; dy: number; error: number } | null {
  const a = apple.get(name);
  const m = raw.get(name);
  if (!a || !m || a.confidence < TEACHING_CONFIDENCE || m.confidence < TEACHING_CONFIDENCE) return null;
  const error = pixelDistance(a, m, frame) / torso;
  if (error > DISPUTE_TORSO) return null;
  const predicted = predictedFromNeighbours(appleFrames, i, name);
  if (predicted && pixelDistance(a, predicted, frame) / torso > NEIGHBOUR_AGREE_TORSO) return null;
  return {
    name,
    dx: ((a.x - m.x) * frame.frameWidth) / torso,
    dy: ((a.y - m.y) * frame.frameHeight) / torso,
    error,
  };
}

const LESSON_DECIMALS = 10000;
const round4 = (n: number) => Math.round(n * LESSON_DECIMALS) / LESSON_DECIMALS;

function summarizeLessons(lessons: { name: string; dx: number; dy: number; error: number }[], frames: number): SecondSkeletonTeaching {
  const names = [...new Set(lessons.map((l) => l.name))];
  const joints = Object.fromEntries(
    names.map((name) => {
      const mine = lessons.filter((l) => l.name === name);
      return [name, { n: mine.length, dx: round4(median(mine.map((l) => l.dx)) ?? 0), dy: round4(median(mine.map((l) => l.dy)) ?? 0) }];
    }),
  );
  const errors = lessons.map((l) => l.error);
  const p50 = median(errors);
  const p90 = percentile(errors, P90);
  return {
    confidenceAtLeast: TEACHING_CONFIDENCE,
    frames,
    joints,
    errorMedianTorso: p50 == null ? null : round4(p50),
    errorP90Torso: p90 == null ? null : round4(p90),
  };
}

/**
 * Apple's body tracker saw almost nothing; MediaPipe saw a body. Rule #1: a filmed take keeps a
 * reading, so MediaPipe's frames are used as read (the clip's own orientation, no clock shift,
 * nothing to check the person against), tagged and counted as `usedAlone`.
 */
function mediapipeAlone(
  appleFrames: NativePoseFrame[],
  samples: SecondSkeletonSample[],
  frameSize: { width: number; height: number },
  report: SecondSkeletonReport,
): { frames: NativePoseFrame[]; report: SecondSkeletonReport } {
  const filled: NativePoseFrame[] = samples
    .filter((s) => !appleFrames.some((f) => Math.abs(f.timestamp - s.t) < MIN_MATCH_SECONDS))
    .map((s) => ({
      frameIndex: -1,
      timestamp: s.t,
      tracked: true,
      joints: toJoints(readOfSample(s, "same")).filter((j) => j.confidence >= KNOWN_CONFIDENCE),
      frameWidth: frameSize.width,
      frameHeight: frameSize.height,
      filledBy: "mediapipe" as const,
    }))
    .filter((f) => f.joints.length > 0);
  const frames = [...appleFrames, ...filled].sort((a, b) => a.timestamp - b.timestamp);
  const effect = effectOrNothing(appleFrames, frames, filled.map((f) => ({ t: f.timestamp, what: "frame" as const })));
  return { frames, report: { ...report, usedAlone: true, framesFilled: filled.length, effect } };
}

/** The joints a tracker's numbers are mostly made of: a frame where Apple saw one of these faintly
 *  is worth a second look. */
const KEY_JOINTS = ["leftWrist", "rightWrist", "leftShoulder", "rightShoulder", "leftHip", "rightHip", "leftAnkle", "rightAnkle"];
const CAMERA_FPS = 30;
const DEFAULT_FRAME_GAP_SECONDS = 1 / CAMERA_FPS;
/** A gap this many frames long between two of Apple's frames is a hole Apple lost the body in. */
const HOLE_FRAMES = 2;

/**
 * Where overwatch has MediaPipe look again after its first, even pass (Scott: "if media pipe doesn't
 * know ai overwatch should be searching for something that's accurate"): every moment Apple lost
 * the body or saw a key joint faintly that the first pass did not already read, at Apple's own
 * cadence. Capped at `maxSearches`, spread evenly over the take when there are more.
 */
export function timesToSearch(
  appleFrames: NativePoseFrame[],
  samples: SecondSkeletonSample[],
  clipSeconds: number,
  maxSearches: number,
): number[] {
  const cadence = medianFrameGap(appleFrames) || DEFAULT_FRAME_GAP_SECONDS;
  const covered = (t: number) => samples.some((s) => Math.abs(s.t - t) <= cadence * MATCH_FRACTION_OF_FRAME_GAP);
  const edges = [
    { from: 0, to: appleFrames[0]?.timestamp ?? clipSeconds },
    ...appleFrames.slice(1).map((f, i) => ({ from: appleFrames[i].timestamp, to: f.timestamp })),
    { from: appleFrames[appleFrames.length - 1]?.timestamp ?? clipSeconds, to: clipSeconds },
  ];
  const holes = edges
    .filter((e) => e.to - e.from > cadence * HOLE_FRAMES)
    .flatMap((e) =>
      Array.from({ length: Math.floor((e.to - e.from) / cadence) - 1 }, (_, k) => e.from + (k + 1) * cadence),
    );
  const faint = appleFrames
    .filter((f) => {
      const read = readOfFrame(f);
      return KEY_JOINTS.some((name) => !known(read, name));
    })
    .map((f) => f.timestamp);
  const wanted = [...new Set([...holes, ...faint])].filter((t) => !covered(t)).sort((a, b) => a - b);
  if (wanted.length <= maxSearches) return wanted;
  const step = wanted.length / maxSearches;
  return Array.from({ length: maxSearches }, (_, k) => wanted[Math.floor(k * step)]);
}
