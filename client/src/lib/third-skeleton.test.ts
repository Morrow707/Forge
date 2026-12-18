import { describe, it, expect } from "vitest";
import {
  BOX_PADDING,
  COCO_KEYPOINTS,
  RTMPOSE_INPUT_HEIGHT,
  RTMPOSE_INPUT_WIDTH,
  RTMPOSE_MEAN,
  RTMPOSE_STD,
  SIMCC_SPLIT_RATIO,
  appleToClip,
  clipToApple,
  coarseToFine,
  cropAroundJoints,
  decodeSimcc,
  drawRectangles,
  inputToClip,
  legUnits,
  longestUnseenInReads,
  readTimes,
  rememberedLegMetresFrom,
  rgbaToInput,
  summarizeThirdSkeleton,
  type ThirdSkeletonRead,
} from "./third-skeleton";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";
import type { SkeletonTransform } from "./second-skeleton";

const KEYPOINTS = 17;
const BINS_X = RTMPOSE_INPUT_WIDTH * SIMCC_SPLIT_RATIO;
const BINS_Y = RTMPOSE_INPUT_HEIGHT * SIMCC_SPLIT_RATIO;
const CLOSE = 6;

function simcc(peaks: { x: number; y: number; value: number }[]) {
  const sx = new Float32Array(KEYPOINTS * BINS_X);
  const sy = new Float32Array(KEYPOINTS * BINS_Y);
  peaks.forEach((p, k) => {
    sx[k * BINS_X + p.x] = p.value;
    sy[k * BINS_Y + p.y] = p.value;
  });
  return { sx, sy };
}

describe("SimCC decoding", () => {
  it("is the argmax bin over the split ratio, scored by the mean of the two maxima", () => {
    const X_BIN = 101;
    const Y_BIN = 300;
    const PEAK = 0.8;
    const peaks = Array.from({ length: KEYPOINTS }, (_, k) => ({ x: X_BIN + k, y: Y_BIN - k, value: PEAK }));
    const { sx, sy } = simcc(peaks);
    // A smaller peak on the y axis of the first keypoint, so the score is the mean of two different maxima.
    const Y_PEAK = 0.4;
    sy[Y_BIN] = Y_PEAK;
    const out = decodeSimcc(sx, sy, KEYPOINTS);
    expect(out).toHaveLength(KEYPOINTS);
    expect(out[0]).toEqual({ x: X_BIN / SIMCC_SPLIT_RATIO, y: Y_BIN / SIMCC_SPLIT_RATIO, score: expect.closeTo((PEAK + Y_PEAK) / 2, CLOSE) });
    expect(out[KEYPOINTS - 1].x).toBe((X_BIN + KEYPOINTS - 1) / SIMCC_SPLIT_RATIO);
    expect(out[KEYPOINTS - 1].y).toBe((Y_BIN - KEYPOINTS + 1) / SIMCC_SPLIT_RATIO);
  });

  it("marks a keypoint with no positive response unseen", () => {
    const sx = new Float32Array(KEYPOINTS * BINS_X).fill(-1);
    const sy = new Float32Array(KEYPOINTS * BINS_Y).fill(-1);
    expect(decodeSimcc(sx, sy, KEYPOINTS).every((k) => k.x === -1 && k.y === -1 && k.score <= 0)).toBe(true);
  });

  it("names the 17 COCO keypoints in COCO's order", () => {
    expect(COCO_KEYPOINTS).toHaveLength(KEYPOINTS);
    expect(COCO_KEYPOINTS[9]).toBe("leftWrist");
    expect(COCO_KEYPOINTS[16]).toBe("rightAnkle");
  });
});

describe("the crop, as MMPose prepares a training crop", () => {
  // A box measured on a public image with rtmlib's own bbox_xyxy2cs + top_down_affine (2026-12-18):
  // centre 242.625, 187.125 and scale 190.3125 x 253.75 for the box below on a 480x318 picture.
  const W = 480;
  const H = 318;
  const BOX = { x0: 166.5, y0: 120, x1: 318.75, y1: 254.25 };
  const RTMLIB_CENTRE = { x: 242.625, y: 187.125 };
  const RTMLIB_SCALE = { w: 190.3125, h: 253.75 };

  it("matches rtmlib's centre and scale for the same box", () => {
    const crop = cropAroundJoints([{ x: BOX.x0 / W, y: BOX.y0 / H }, { x: BOX.x1 / W, y: BOX.y1 / H }], W, H)!;
    expect(crop.x + crop.width / 2).toBeCloseTo(RTMLIB_CENTRE.x, 3);
    expect(crop.y + crop.height / 2).toBeCloseTo(RTMLIB_CENTRE.y, 3);
    expect(crop.width).toBeCloseTo(RTMLIB_SCALE.w, 3);
    expect(crop.height).toBeCloseTo(RTMLIB_SCALE.h, 3);
  });

  it("widens a wide box to the model's 3:4 shape from its own width", () => {
    const crop = cropAroundJoints([{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.6 }], W, H)!;
    expect(crop.width).toBeCloseTo((0.9 - 0.1) * W * BOX_PADDING, 6);
    expect(crop.width / crop.height).toBeCloseTo(RTMPOSE_INPUT_WIDTH / RTMPOSE_INPUT_HEIGHT, 6);
  });

  it("is nothing with no joints", () => {
    expect(cropAroundJoints([], W, H)).toBeNull();
  });

  it("draws only the part of a crop inside the picture, at the right place on the input", () => {
    const crop = { x: -48, y: -64, width: 192, height: 256 };
    const r = drawRectangles(crop, W, H)!;
    expect(r).toMatchObject({ sx: 0, sy: 0, sw: 144, sh: 192, dx: 48, dy: 64, dw: 144, dh: 192 });
    expect(drawRectangles({ x: W + 1, y: 0, width: 10, height: 10 }, W, H)).toBeNull();
  });

  it("maps an input pixel back onto the clip", () => {
    const crop = { x: 100, y: 50, width: 96, height: 128 };
    const p = inputToClip({ x: RTMPOSE_INPUT_WIDTH, y: RTMPOSE_INPUT_HEIGHT / 2 }, crop, W, H);
    expect(p.x).toBeCloseTo((100 + 96) / W, 9);
    expect(p.y).toBeCloseTo((50 + 64) / H, 9);
  });
});

describe("the input tensor", () => {
  it("is RGB, normalized, channels first", () => {
    const rgba = new Uint8Array([10, 20, 30, 255, 200, 100, 50, 255]);
    const out = rgbaToInput(rgba, 2, 1);
    expect(out).toHaveLength(6);
    expect(out[0]).toBeCloseTo((10 - RTMPOSE_MEAN[0]) / RTMPOSE_STD[0], 6);
    expect(out[1]).toBeCloseTo((200 - RTMPOSE_MEAN[0]) / RTMPOSE_STD[0], 6);
    expect(out[2]).toBeCloseTo((20 - RTMPOSE_MEAN[1]) / RTMPOSE_STD[1], 6);
    expect(out[5]).toBeCloseTo((50 - RTMPOSE_MEAN[2]) / RTMPOSE_STD[2], 6);
  });
});

describe("the read order", () => {
  it("visits every index once, the whole span first", () => {
    const N = 13;
    const order = coarseToFine(N);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: N }, (_, i) => i));
    // The first few reads already reach both ends and the middle.
    expect(order.slice(0, 2)).toEqual([0, 8]);
    expect(coarseToFine(0)).toEqual([]);
    expect(coarseToFine(1)).toEqual([0]);
  });

  it("reads across the span Apple saw the lifter, capped", () => {
    const frames = [0.5, 1, 2.5].map((t, i) => frame(i, t, []));
    const times = readTimes(frames.map((f) => ({ ...f, joints: [{ name: "nose", x: 0.5, y: 0.5, confidence: 1 }] })), 10, 100);
    expect(Math.min(...times)).toBeCloseTo(0.5, 9);
    expect(Math.max(...times)).toBeCloseTo(2.5, 9);
    expect(times).toHaveLength(21);
    expect(readTimes([], 10, 100)).toEqual([]);
  });
});

describe("the five transforms", () => {
  it("each takes Apple's point to the clip and back", () => {
    (["same", "mirrored", "upside_down", "turned_left", "turned_right"] as SkeletonTransform[]).forEach((tr) => {
      const p = { x: 0.2, y: 0.7 };
      const back = clipToApple(tr, appleToClip(tr, p));
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    });
    expect(appleToClip("same", { x: 0.2, y: 0.7 })).toEqual({ x: 0.2, y: expect.closeTo(0.3, 9) });
  });
});

function frame(i: number, t: number, joints: NativePoseFrame["joints"], size = 1000): NativePoseFrame {
  return { frameIndex: i, timestamp: t, tracked: true, joints, frameWidth: size, frameHeight: size };
}
const kp = (name: string, x: number, y: number, score = 0.9) => ({ name, x, y, score });

/** A standing body on the clip's picture (top-left origin): hip at 0.5, knee 0.1 lower, ankle 0.1 lower. */
function standingRead(t: number, wristScore = 0.9): ThirdSkeletonRead {
  return {
    t,
    keypoints: [
      kp("leftShoulder", 0.45, 0.2), kp("rightShoulder", 0.55, 0.2),
      kp("leftHip", 0.45, 0.5), kp("rightHip", 0.55, 0.5),
      kp("leftKnee", 0.45, 0.6), kp("rightKnee", 0.55, 0.6),
      kp("leftAnkle", 0.45, 0.7), kp("rightAnkle", 0.55, 0.7),
      kp("leftWrist", 0.4, 0.45, wristScore), kp("rightWrist", 0.6, 0.45, wristScore),
    ],
  };
}

describe("the leg ruler", () => {
  const SIZE = { width: 1000, height: 1000 };
  it("is hip-knee plus knee-ankle in Apple's frame pixels, the bar trace's units", () => {
    expect(legUnits(standingRead(0), "left", "same", SIZE)).toBeCloseTo(200, 6);
    // A turned picture swaps the axes; on a square frame the length is the same.
    expect(legUnits(standingRead(0), "right", "turned_left", SIZE)).toBeCloseTo(200, 6);
  });

  it("is nothing when any of the three joints is unseen", () => {
    const read = standingRead(0);
    read.keypoints = read.keypoints.map((k) => (k.name === "leftKnee" ? { ...k, score: 0.1 } : k));
    expect(legUnits(read, "left", "same", SIZE)).toBeNull();
    expect(legUnits(read, "right", "same", SIZE)).toBeCloseTo(200, 6);
  });

  it("over the take gives a scale from the athlete's remembered thigh and shin, and records it", () => {
    const reads = [0, 0.1, 0.2].map((t) => standingRead(t));
    const out = summarizeThirdSkeleton({
      reads, appleFrames: [], mediapipeFrames: [], transform: "same", clockOffsetSeconds: 0,
      frameSize: SIZE, clipSize: SIZE, rememberedLegMetres: 0.9,
    });
    expect(out.legRuler).toEqual({ leftUnits: 200, rightUnits: 200, bothUnits: 200, frames: 3 });
    expect(out.legRulerScale).toBeCloseTo(0.9 / 200, 9);
    const none = summarizeThirdSkeleton({
      reads, appleFrames: [], mediapipeFrames: [], transform: "same", clockOffsetSeconds: 0,
      frameSize: SIZE, clipSize: SIZE, rememberedLegMetres: null,
    });
    expect(none.legRulerScale).toBeNull();
  });
});

describe("what the reads saw", () => {
  it("counts both wrists seen and the longest unseen stretch", () => {
    const reads = [0, 0.1, 0.2, 0.3, 0.4].map((t) => standingRead(t, t === 0.1 || t === 0.2 ? 0.1 : 0.9));
    const out = summarizeThirdSkeleton({
      reads, appleFrames: [], mediapipeFrames: [], transform: "same", clockOffsetSeconds: 0,
      frameSize: null, clipSize: null, rememberedLegMetres: null,
    });
    expect(out.bothWristsSeenShare).toBeCloseTo(0.6, 9);
    expect(out.longestUnseenSeconds.leftWrist).toBeCloseTo(0.3, 9);
    expect(out.longestUnseenSeconds.leftHip).toBeCloseTo(0.1, 9);
    expect(out.readIntervalSeconds).toBeCloseTo(0.1, 9);
    expect(longestUnseenInReads([], "leftWrist")).toBeNull();
  });

  it("measures its wrists against Apple's and MediaPipe's in torso lengths", () => {
    const SIZE = { width: 1000, height: 1000 };
    const read = standingRead(1);
    // Apple's joints are bottom-left origin: the clip's y is 1 - Apple's.
    const apple = frame(0, 1.02, [
      { name: "leftShoulder", x: 0.45, y: 0.8, confidence: 1 }, { name: "rightShoulder", x: 0.55, y: 0.8, confidence: 1 },
      { name: "leftHip", x: 0.45, y: 0.5, confidence: 1 }, { name: "rightHip", x: 0.55, y: 0.5, confidence: 1 },
      { name: "leftWrist", x: 0.43, y: 0.55, confidence: 1 }, { name: "rightWrist", x: 0.6, y: 0.55, confidence: 1 },
    ]);
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    landmarks[15] = { x: 0.4, y: 0.45, visibility: 0.9 };
    landmarks[16] = { x: 0.6, y: 0.48, visibility: 0.9 };
    const out = summarizeThirdSkeleton({
      reads: [read], appleFrames: [apple], mediapipeFrames: [{ t: 0.98, landmarks }], transform: "same",
      clockOffsetSeconds: 0.03, frameSize: SIZE, clipSize: SIZE, rememberedLegMetres: null,
    });
    // Torso 300px; Apple's left wrist 30px off and right 0, so the median of [0.1, 0] is 0.05.
    expect(out.wristAgreement.withApple).toEqual({ medianTorso: 0.05, pairs: 2 });
    // MediaPipe's left wrist on it and right 30px off: median 0.05 again.
    expect(out.wristAgreement.withMediapipe).toEqual({ medianTorso: 0.05, pairs: 2 });
  });
});

describe("the remembered leg", () => {
  const settled = (metres: number) => ({ metres, takes: 4, spreadFraction: 0.01, sources: ["lidar"] });
  it("is thigh plus shin once both have settled in the one skeleton", () => {
    const stored = { skeleton: { byLift: { "Back Squat": { femur: settled(0.47), shin: settled(0.45) } } } };
    expect(rememberedLegMetresFrom(stored)).toBeCloseTo(0.92, 9);
  });
  it("is nothing while either is unsettled or absent", () => {
    expect(rememberedLegMetresFrom({ skeleton: { byLift: { "Back Squat": { femur: settled(0.47) } } } })).toBeNull();
    expect(rememberedLegMetresFrom(null)).toBeNull();
  });
});
