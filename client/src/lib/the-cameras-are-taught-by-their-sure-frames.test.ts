import { describe, it, expect } from "vitest";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { detectorTeachingFrames, yoloLine, DETECTOR_CLASS_ORDER, DETECTOR_TEACHING_CONFIDENCE } from "./detector-teaching";
import { combineSkeletons, JOINTS, TEACHING_CONFIDENCE, type SecondSkeletonSample } from "./second-skeleton";
import {
  learnSecondSkeleton,
  learnedSecondSkeletonFor,
  nextSecondSkeletonVersion,
  type SecondSkeletonVersion,
  type TeachingTake,
} from "@shared/second-skeleton-learning";
import { LIDAR_VERSIONS, applyLearnedLidar } from "@shared/lidar-learning";
import { lidarLearnings, lidarRows, withLearnedLidar } from "./lidar-learning-score";
import { errorPctFor } from "./ledger-replay";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// THE CAMERAS ARE TAUGHT BY THE FRAMES THEY WERE SURE OF (Scott, 2026-12-06: "When any camera
// system is like 90% confident maybe we mark those frames and say this is what we're looking for").

const PX = 1000;
const FPS = 30;
const SURE = 0.95;
const UNSURE = 0.6;
const MID = 0.5;
const WRIST_Y = 0.5;
const WRIST_HALF = 0.1;
const NEAR_HAND = 0.05;
const FAR = 0.45;
const BOX = 0.1;
const TAKE_FRAMES = 60;
const MANY_FRAMES = 300;
const MAX_TEACHING_FRAMES = 12;
const MIN_APART = 0.5;
const CLIP_OFFSET = 0.1;
const DIGITS = 4;
const LOOSE_DIGITS = 2;
const EXACT_DIGITS = 10;
const EPSILON = 1e-9;
const EVEN = 2;
const ENOUGH_TAKES = 3;
const TOO_FEW_TAKES = 2;
const A_SCALE = 0.004;
const A_TIGHT_UNCERTAINTY = 0.01;

const wrists = [
  { name: "leftWrist", x: MID - WRIST_HALF, y: WRIST_Y, confidence: SURE },
  { name: "rightWrist", x: MID + WRIST_HALF, y: WRIST_Y, confidence: SURE },
];

function barFrame(i: number, box: { x: number; confidence: number; held?: true } | null): NativePoseFrame {
  return {
    frameIndex: i,
    timestamp: i / FPS,
    tracked: true,
    joints: wrists,
    frameWidth: PX,
    frameHeight: PX,
    ...(box ? { coreMlImplement: { x: box.x, y: WRIST_Y, width: BOX, height: BOX, confidence: box.confidence, ...(box.held ? { held: true as const } : {}) } } : {}),
  };
}

describe("the object detector's sure frames", () => {
  const atTheHand = MID + WRIST_HALF + NEAR_HAND;

  it("marks frames the detector was 90% sure of with the box at a hand, as YOLO labels", () => {
    const frames = Array.from({ length: TAKE_FRAMES }, (_, i) => barFrame(i, { x: atTheHand, confidence: SURE }));
    const teaching = detectorTeachingFrames(frames, "plate", CLIP_OFFSET);
    expect(teaching.confidenceAtLeast).toBe(DETECTOR_TEACHING_CONFIDENCE);
    expect(teaching.frames.length).toBeGreaterThan(0);
    const f = teaching.frames[0];
    expect(f.classIndex).toBe(DETECTOR_CLASS_ORDER.indexOf("plate"));
    expect(f.cy).toBeCloseTo(1 - WRIST_Y, DIGITS);
    expect(f.clipT).toBeCloseTo(Math.max(0, f.t - CLIP_OFFSET), DIGITS);
    expect(yoloLine(f)).toBe(`${f.classIndex} ${f.cx} ${f.cy} ${f.w} ${f.h}`);
  });

  it("never marks a frame on confidence alone: an unsure box, a held box, or a box away from the hands", () => {
    const unsure = Array.from({ length: TAKE_FRAMES }, (_, i) => barFrame(i, { x: atTheHand, confidence: UNSURE }));
    const held = Array.from({ length: TAKE_FRAMES }, (_, i) => barFrame(i, { x: atTheHand, confidence: SURE, held: true }));
    const away = Array.from({ length: TAKE_FRAMES }, (_, i) => barFrame(i, { x: MID + FAR, confidence: SURE }));
    [unsure, held, away].forEach((frames) => expect(detectorTeachingFrames(frames, "plate", 0).frames).toHaveLength(0));
  });

  it("spreads its frames out and keeps to a dozen", () => {
    const frames = Array.from({ length: MANY_FRAMES }, (_, i) => barFrame(i, { x: atTheHand, confidence: SURE }));
    const marked = detectorTeachingFrames(frames, "plate", 0).frames;
    expect(marked).toHaveLength(MAX_TEACHING_FRAMES);
    marked.slice(1).forEach((f, i) => expect(f.t - marked[i].t).toBeGreaterThanOrEqual(MIN_APART - EPSILON));
  });

  it("numbers its classes in the model's own order", () => {
    const src = readFileSync(join(process.cwd(), "client/src/lib/implement-detection.ts"), "utf8");
    DETECTOR_CLASS_ORDER.forEach((label, i) => {
      const at = src.indexOf(`"${label}"`);
      expect(at).toBeGreaterThan(0);
      if (i > 0) expect(at).toBeGreaterThan(src.indexOf(`"${DETECTOR_CLASS_ORDER[i - 1]}"`));
    });
  });
});

// A standing lifter for the skeleton cases: Apple's picture (y up), MediaPipe a fixed gap off it.
const TORSO_TOP = 0.75;
const TORSO_BOTTOM = 0.5;
const SPREAD = 0.06;
const GAP_Y = 0.02;
const LANDMARKS = 33;

const heightOf = (name: string, k: number) =>
  [
    { when: name.includes("Shoulder"), y: TORSO_TOP },
    { when: name.includes("Hip"), y: TORSO_BOTTOM },
    { when: true, y: TORSO_BOTTOM - (k / JOINTS.length) * TORSO_BOTTOM },
  ].find((c) => c.when)!.y;

function lifterJoints(confidence: number) {
  return JOINTS.map(({ name }, k) => ({
    name,
    x: MID + (k % EVEN === 0 ? -SPREAD : SPREAD),
    y: heightOf(name, k),
    confidence,
  }));
}

function appleFrame(i: number): NativePoseFrame {
  return { frameIndex: i, timestamp: i / FPS, tracked: true, joints: lifterJoints(SURE), frameWidth: PX, frameHeight: PX };
}

function mediapipe(i: number, visibility: number): SecondSkeletonSample {
  const landmarks: NormalizedLandmark[] = Array.from({ length: LANDMARKS }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  lifterJoints(visibility).forEach((j) => {
    const index = JOINTS.find((x) => x.name === j.name)!.index;
    // MediaPipe reads every joint GAP_Y lower than Apple (its y points down from the top).
    landmarks[index] = { x: j.x, y: 1 - (j.y - GAP_Y), z: 0, visibility };
  });
  return { t: i / FPS, landmarks };
}

const take = (n: number) => Array.from({ length: n }, (_, i) => i);
const TORSO = TORSO_TOP - TORSO_BOTTOM;

describe("MediaPipe is taught by the joints both skeletons were sure of", () => {
  it("records the habitual gap, in torso lengths, on joints both were 90% sure of", () => {
    const { report } = combineSkeletons(take(TAKE_FRAMES).map(appleFrame), take(TAKE_FRAMES).map((i) => mediapipe(i, SURE)));
    expect(report.teaching.confidenceAtLeast).toBe(TEACHING_CONFIDENCE);
    expect(report.teaching.frames).toBeGreaterThan(0);
    expect(report.teaching.joints.leftHip.dy).toBeCloseTo(GAP_Y / TORSO, LOOSE_DIGITS);
  });

  it("learns nothing from joints MediaPipe was unsure of", () => {
    const { report } = combineSkeletons(take(TAKE_FRAMES).map(appleFrame), take(TAKE_FRAMES).map((i) => mediapipe(i, UNSURE)));
    expect(report.teaching.frames).toBe(0);
  });

  it("adopts a lift's gap only after three takes, and only when it shrinks the gap held out", () => {
    const teaching = combineSkeletons(take(TAKE_FRAMES).map(appleFrame), take(TAKE_FRAMES).map((i) => mediapipe(i, SURE))).report.teaching;
    const takes: TeachingTake[] = take(ENOUGH_TAKES).map((k) => ({ id: String(k), exercise: "Back Squat", teaching }));
    expect(learnSecondSkeleton(takes.slice(0, TOO_FEW_TAKES))[0].status).toBe("recording");
    const learned = learnSecondSkeleton(takes)[0];
    expect(learned.status).toBe("adopt");
    const version = nextSecondSkeletonVersion(learned, "2026-12-06", []) as SecondSkeletonVersion;
    expect(learnedSecondSkeletonFor("Back Squat", [version])?.jointOffsets.leftHip.dy).toBeCloseTo(GAP_Y / TORSO, LOOSE_DIGITS);
    expect(learnedSecondSkeletonFor("Bench Press", [version])).toBeNull();
  });

  it("a version applied takes the gap out, so the two skeletons line up closer", () => {
    const apple = take(TAKE_FRAMES).map(appleFrame);
    const samples = take(TAKE_FRAMES).map((i) => mediapipe(i, SURE));
    const plain = combineSkeletons(apple, samples).report;
    const takes: TeachingTake[] = take(ENOUGH_TAKES).map((k) => ({ id: String(k), exercise: "Back Squat", teaching: plain.teaching }));
    const version = nextSecondSkeletonVersion(learnSecondSkeleton(takes)[0], "2026-12-06", []) as SecondSkeletonVersion;
    const learned = combineSkeletons(apple, samples, { learned: learnedSecondSkeletonFor("Back Squat", [version]) }).report;
    expect(learned.learnedVersion).toBe(version.id);
    expect(learned.agreement.medianErrorTorso as number).toBeLessThan(plain.agreement.medianErrorTorso as number);
    // What it TEACHES is still measured on MediaPipe's raw read, so a version never teaches itself.
    expect(learned.teaching.joints.leftHip.dy).toBeCloseTo(plain.teaching.joints.leftHip.dy, DIGITS);
  });
});

const BENCH_LIDAR_TAKES = 2; // 2 after round forty-five (2026-12-22, the bench's two scale takes of 2026-12-22 are its first at 1x read by the pose depth, and a lift is taught by the takes of its newest take's lens and kind of reading); 6 before; 4 until the 2026-12-15 bench (round forty), 6 with its set 2 (round forty-one)

describe("LiDAR is taught by the OVR", () => {
  it("every version on record brings its lift's takes closer to the OVR than LiDAR as read", () => {
    LIDAR_VERSIONS.forEach((v) => {
      // A version is a correction for one kind of reading (round thirty-six), so it is scored on
      // the takes read that way; a row from before the kind was recorded is kept.
      const rows = lidarRows().filter((r) => r.exercise === v.exercise && (v.readAt == null || r.lidarReadAt == null || r.lidarReadAt === v.readAt));
      const before = rows.reduce((s, r) => s + Math.abs(errorPctFor(r, {}, { applyLearnedLidar: false })), 0) / rows.length;
      const after = rows.reduce((s, r) => s + Math.abs(errorPctFor(withLearnedLidar(r, v), {}, { applyLearnedLidar: false })), 0) / rows.length;
      expect(after, v.id).toBeLessThan(before);
    });
  });

  // The bench had three LiDAR takes on 2026-12-08 and held: a correction learned from three did
  // not bring them closer. Its fourth (2026-12-11) did, held out and all in, so its first version
  // is on record.
  it("waits for three takes, then adopts only what brings them closer: the bench's fourth take earned its first version", () => {
    const bench = lidarLearnings().find((l) => l.exercise === "Bench Press");
    expect(bench?.takes).toBe(BENCH_LIDAR_TAKES);
    expect(LIDAR_VERSIONS.some((v) => v.id === "lidar-bench-press-v1" && v.exercise === "Bench Press")).toBe(true);
  });

  it("applies a lift's version to the reading and says what it was before; any other lift reads as measured", () => {
    const v = LIDAR_VERSIONS[0];
    const reading = { scale: A_SCALE, uncertaintyFraction: A_TIGHT_UNCERTAINTY };
    const applied = applyLearnedLidar(reading, v.exercise, LIDAR_VERSIONS, v.readAt, v.lens);
    expect(applied.learnedVersion).toBe(v.id);
    expect(applied.scale).toBeCloseTo(reading.scale / (1 + v.biasFraction), EXACT_DIGITS);
    expect(applied.scaleBeforeLearning).toBe(reading.scale);
    expect(applied.uncertaintyFraction).toBe(Math.max(reading.uncertaintyFraction, v.uncertaintyFloor));
    expect(applyLearnedLidar(reading, "Box Jump")).toEqual({ ...reading, learnedVersion: null, scaleBeforeLearning: null });
  });
});
