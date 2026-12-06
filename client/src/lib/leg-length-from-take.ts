// Leg length for the Y-Balance screen, read off a short standing take (2026-12-06).
//
// Scott: "No ARKit, it doesn't work well with other systems." The leg-length button used ARKit's
// tap-two-points tool. This reads it instead from the two camera systems the trackers already run:
// Apple's body tracker finds the hip and the ankle on every frame, and the LiDAR floor ruler
// (lidar-floor-witness.ts) says how many metres one pixel is at the athlete's distance. Hip to
// ankle in pixels, times metres per pixel, is the leg.
//
// What it measures is the HIP JOINT to the ANKLE JOINT. The Y-Balance protocol's tape runs from
// the front of the hip bone (ASIS) to the inner ankle bone, which sits a little higher and lower
// than the joint centres, so this reads somewhat short of the tape. It fills the box as a starting
// number the coach can change; it never replaces typing. No correction is applied: nobody has
// measured the gap on a real athlete yet.
//
// Rule #1: a take with no hip or ankle seen, or no LiDAR reading, gives no number and says why.
import { POSE_LANDMARKS, visible } from "./pose-tracking";
import { visionJointsToWorldLandmarks } from "./vision-body-landmarks";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

const MIN_FRAMES = 5;
const METRES_PER_INCH = 0.0254;
const MEDIAN = 0.5;
/** A leg outside this range is a misread joint, not a leg. */
const MIN_LEG_M = 0.4;
const MAX_LEG_M = 1.4;

export type LegLengthSide = "left" | "right";

export type LegLengthReading = {
  /** Inches, the average of the sides that were read. Null when nothing could be read. */
  inches: number | null;
  left: number | null;
  right: number | null;
  /** Frames each side's hip and ankle were both seen on. */
  framesSeen: Record<LegLengthSide, number>;
  /** Why there is no number, when there is none. */
  unreadBecause: "no_lidar" | "legs_not_seen" | null;
};

const SIDE_POINTS = {
  left: { hip: POSE_LANDMARKS.LEFT_HIP, ankle: POSE_LANDMARKS.LEFT_ANKLE },
  right: { hip: POSE_LANDMARKS.RIGHT_HIP, ankle: POSE_LANDMARKS.RIGHT_ANKLE },
} as const;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round((sorted.length - 1) * MEDIAN)];
}

function sideLengthPx(frames: NativePoseFrame[], side: LegLengthSide): number[] {
  const p = SIDE_POINTS[side];
  return frames
    .map((frame) => {
      const lm = visionJointsToWorldLandmarks(frame);
      const hip = lm[p.hip];
      const ankle = lm[p.ankle];
      return visible(hip) && visible(ankle) ? Math.hypot(hip.x - ankle.x, hip.y - ankle.y) : null;
    })
    .filter((d): d is number => d !== null && d > 0);
}

/** Hip-to-ankle on each side, in inches, from Apple's body frames and LiDAR's metres per pixel. */
export function legLengthFromTake(frames: NativePoseFrame[], metresPerPixel: number | null): LegLengthReading {
  const lengths = { left: sideLengthPx(frames, "left"), right: sideLengthPx(frames, "right") };
  const framesSeen = { left: lengths.left.length, right: lengths.right.length };
  const empty = { inches: null, left: null, right: null, framesSeen };
  if (metresPerPixel == null || !(metresPerPixel > 0)) return { ...empty, unreadBecause: "no_lidar" };
  const inchesOf = (side: LegLengthSide): number | null => {
    if (lengths[side].length < MIN_FRAMES) return null;
    const metres = median(lengths[side]) * metresPerPixel;
    return metres >= MIN_LEG_M && metres <= MAX_LEG_M ? metres / METRES_PER_INCH : null;
  };
  const left = inchesOf("left");
  const right = inchesOf("right");
  const read = [left, right].filter((v): v is number => v !== null);
  if (read.length === 0) return { ...empty, unreadBecause: "legs_not_seen" };
  return {
    inches: read.reduce((a, b) => a + b, 0) / read.length,
    left,
    right,
    framesSeen,
    unreadBecause: null,
  };
}
