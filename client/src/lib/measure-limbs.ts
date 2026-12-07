import { POSE_LANDMARKS } from "./pose-tracking";
import type { Landmark } from "@mediapipe/tasks-vision";
import type { LimbKey } from "@shared/athlete-body-model";
import { LIMB_SPAN_PERCENTILE, MIN_LIMB_SAMPLES } from "@shared/athlete-body-model";

/**
 * MEASURING THE ATHLETE'S OWN BONES OFF A TAKE THAT HAD A REAL RULER.
 *
 * This is the half that turns users.bodyModel from a column into a ruler. When a take's scale
 * came from something the body had no hand in -- a plate measured in frame, the gravity ruler off
 * a flat jump, a tape-measured grip -- every limb in that take is measurable in real metres. And
 * a bone does not change, so those numbers stay true for every later take at any angle, including
 * the ones where the plate is out of shot and the athlete's feet are off the bottom of the frame.
 *
 * THE MAXIMUM, NOT THE MEAN OR THE MEDIAN.
 *
 * A limb seen at an angle projects SHORT. It can never project long. So across several hundred
 * frames, the largest reading is the one closest to square-on and it is the true length -- the
 * same argument the grip ruler and movementAxisFromGrip already run on. A mean or a median sits
 * among the foreshortened readings and reports a bone shorter than the athlete's, which inflates
 * metres-per-pixel and every distance downstream. Getting this backwards would make the body
 * model a machine for manufacturing the exact error it exists to remove.
 *
 * A high percentile rather than the literal maximum, because one landmark that flew off the
 * athlete would otherwise define a bone forever.
 *
 * MEASURED IN THE IMAGE PLANE, NOT IN 3D. Vision's z is the least trustworthy axis it produces
 * (CLAUDE.md says so, and rejectImplausibleScales was written around it). Including it would add
 * depth noise to a measurement whose whole virtue is the maximum defeating foreshortening --
 * and a noisy z inflates a span, which is the one direction the maximum cannot protect against.
 */

/** Both sides of the paired limbs are measured and the LONGER taken. An athlete is roughly
 *  symmetric, so the side that reads longer is simply the one the camera saw more squarely --
 *  the same logic as the percentile, applied across the body rather than across time. */
const LIMB_SEGMENTS: { key: LimbKey; pairs: [number, number][] }[] = [
  {
    key: "upperArm",
    pairs: [
      [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW],
      [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW],
    ],
  },
  {
    key: "forearm",
    pairs: [
      [POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
      [POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
    ],
  },
  {
    key: "femur",
    pairs: [
      [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE],
      [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE],
    ],
  },
  {
    key: "shin",
    pairs: [
      [POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.LEFT_ANKLE],
      [POSE_LANDMARKS.RIGHT_KNEE, POSE_LANDMARKS.RIGHT_ANKLE],
    ],
  },
  {
    key: "torso",
    pairs: [
      [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP],
      [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP],
    ],
  },
  {
    key: "shoulderWidth",
    pairs: [[POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.RIGHT_SHOULDER]],
  },
  {
    key: "gripWidth",
    pairs: [[POSE_LANDMARKS.LEFT_WRIST, POSE_LANDMARKS.RIGHT_WRIST]],
  },
];

const visible = (p: Landmark | undefined): p is Landmark =>
  p != null && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 1) > 0.5;

/**
 * Limb lengths in METRES, for a take whose scale is trustworthy.
 *
 * `scaleMetresPerUnit` must come from a ruler the body had no part in -- the caller gates that,
 * and server/body-model-learning.ts refuses anything else again on the way in. Two gates on
 * purpose: this is the one path that can write a wrong number into an athlete's permanent record
 * and have every future take inherit it wearing the authority of a measurement.
 */
/* MEASURED WHERE THE ATHLETE STANDS FOR THE LIFT, NOT ON THE WALK TO IT (2026-12-07).
 *
 * The maximum-over-frames rule above rests on "a limb can never project long". That holds at one
 * distance from the lens. An athlete who walks from the phone to the bar is NEARER on those frames,
 * so every bone is longer in the picture there, and a high percentile over the whole take picks
 * exactly those frames. On the 2026-12-07 Romanian Deadlift the take taught an upper arm of 0.58m
 * (its 3D pose read 0.32m on the same take): 1.45x from the walk-in, the rest from the scale. And
 * how close the athlete walks changes every take, so a bone taught this way never settles and the
 * memory never reads it (it wants a bone steady to 8% across takes).
 *
 * These are the frames whose feet sit where the feet DWELL: the same rule LiDAR's floor ruler
 * reads the feet by (feetWhereTheyDwell), so the bones are measured at the distance the take's
 * scale describes. A take with no feet in view, or too few such frames, keeps every frame.
 *
 * Used by the athlete's shared skeleton (shared/athlete-body-model.ts, athleteSkeleton), for
 * teaching AND for reading. The per-lift memory keeps the older whole-take measurement, so no
 * number it produces moves. */
const AT_THE_LIFT_BAND_OF_FRAME = 0.02;

export function framesAtTheLift<T extends { worldLandmarks: Landmark[] }>(frames: T[], frameHeightUnits: number | null | undefined): T[] {
  if (!frameHeightUnits || !(frameHeightUnits > 0)) return frames;
  const band = AT_THE_LIFT_BAND_OF_FRAME * frameHeightUnits;
  const feet = frames.map((f) => {
    const ankles = [f.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE], f.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE]].filter(visible);
    return ankles.length > 0 ? ankles.reduce((sum, a) => sum + a.y, 0) / ankles.length : null;
  });
  const seen = feet.filter((y): y is number => y != null).sort((a, b) => a - b);
  if (seen.length < MIN_LIMB_SAMPLES) return frames;
  // The feet height with the most frames within one band of it: where the athlete stood.
  const dwellAt = seen.reduce(
    (best, y, i) => {
      const lo = seen.findIndex((v) => v >= y - band);
      const after = seen.findIndex((v) => v > y + band);
      const count = (after === -1 ? seen.length : after) - lo;
      return count > best.count ? { y: seen[i], count } : best;
    },
    { y: seen[0], count: 0 },
  );
  const kept = frames.filter((_, i) => feet[i] != null && Math.abs((feet[i] as number) - dwellAt.y) <= band);
  return kept.length >= MIN_LIMB_SAMPLES ? kept : frames;
}

/** The same spans, in the tracker's own units, for a take that has NO trustworthy scale.
 *
 *  This is the other direction: rather than learning a bone, it measures the bone the camera can
 *  see right now so a length already known in metres can supply the scale. Sharing the geometry
 *  matters more than it looks -- the maximum-over-frames rule has to be identical in both
 *  directions or a bone learned one way is read back another, and the difference lands silently
 *  in every distance the take reports. */
export function measureLimbSpansInUnits(
  frames: { worldLandmarks: Landmark[] }[],
): Partial<Record<LimbKey, number>> {
  // Scale of 1 leaves the spans in units. Same code path, by construction.
  return measureLimbsInMetres(frames, 1);
}

export function measureLimbsInMetres(
  frames: { worldLandmarks: Landmark[] }[],
  scaleMetresPerUnit: number | null | undefined,
): Partial<Record<LimbKey, number>> {
  const out: Partial<Record<LimbKey, number>> = {};
  if (!scaleMetresPerUnit || !(scaleMetresPerUnit > 0)) return out;

  for (const segment of LIMB_SEGMENTS) {
    const spans: number[] = [];
    for (const f of frames) {
      let longestThisFrame = 0;
      for (const [a, b] of segment.pairs) {
        const pa = f.worldLandmarks[a];
        const pb = f.worldLandmarks[b];
        if (!visible(pa) || !visible(pb)) continue;
        // Image plane only -- see the file comment on why z stays out of this.
        const span = Math.hypot(pa.x - pb.x, pa.y - pb.y);
        if (span > longestThisFrame) longestThisFrame = span;
      }
      if (longestThisFrame > 0) spans.push(longestThisFrame);
    }
    if (spans.length < MIN_LIMB_SAMPLES) continue;
    spans.sort((a, b) => a - b);
    const trueSpanUnits =
      spans[Math.min(spans.length - 1, Math.floor(spans.length * LIMB_SPAN_PERCENTILE))];
    if (trueSpanUnits > 0) {
      out[segment.key] = Math.round(trueSpanUnits * scaleMetresPerUnit * 10000) / 10000;
    }
  }
  return out;
}

/** HOW WELL THE LEGS WERE SEEN ON THIS TAKE (2026-11-20). Scott, filming in sweatpants: "it
 *  couldn't see my legs unless they were bent, and no ankle, make sure it can tell the
 *  difference". Under loose fabric Vision still places a knee and an ankle, but with lower
 *  confidence and on fewer frames, and those joints are what the height ruler (nose to ankle) and
 *  the femur and shin the body model learns are measured from. So every take says, per joint, on
 *  how many frames it cleared the same visibility bar the limb measurement uses and how sure
 *  Vision was on a typical frame. Measures only; nothing reads it back to choose a ruler (Rule #1),
 *  until takes in shorts and in sweatpants can be compared through it. */
export type LegVisibility = {
  framesTotal: number;
  hips: JointVisibility;
  knees: JointVisibility;
  ankles: JointVisibility;
};
export type JointVisibility = { framesSeen: number; medianConfidence: number | null };

const LEG_JOINTS = {
  hips: [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.RIGHT_HIP],
  knees: [POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.RIGHT_KNEE],
  ankles: [POSE_LANDMARKS.LEFT_ANKLE, POSE_LANDMARKS.RIGHT_ANKLE],
} as const;
const HALF = 2;
const PRECISION = 100;

export function measureLegVisibility(frames: { worldLandmarks: Landmark[] }[]): LegVisibility {
  const joint = (indices: readonly number[]): JointVisibility => {
    // The better-seen side on each frame, as the limb measurement takes the longer side.
    const best = frames.map((f) => Math.max(...indices.map((i) => f.worldLandmarks[i]?.visibility ?? 0)));
    const sorted = [...best].sort((a, b) => a - b);
    return {
      framesSeen: frames.filter((f) => indices.some((i) => visible(f.worldLandmarks[i]))).length,
      medianConfidence: sorted.length ? Math.round(sorted[Math.floor(sorted.length / HALF)] * PRECISION) / PRECISION : null,
    };
  };
  return { framesTotal: frames.length, hips: joint(LEG_JOINTS.hips), knees: joint(LEG_JOINTS.knees), ankles: joint(LEG_JOINTS.ankles) };
}
