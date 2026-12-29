import type { Landmark } from "@mediapipe/tasks-vision";
import { POSE_LANDMARKS, visible } from "./pose-tracking";

/**
 * HOW FAR THE WORKING HAND IS FROM THE PHONE, AGAINST THE BODY THE RULERS MEASURED (2026-12-08).
 *
 * A one-arm row has read its two arms far apart on most rounds: 31 points on 12-08 (right
 * +18.9%, left -12.3%), and across the eleven left/right pairs on the ledger the gap is either
 * small (3 to 9 points) or large (15 to 25). The body rulers measure the body. On a lift filmed
 * from the side the working hand hangs under its own shoulder, half a shoulder breadth nearer the
 * phone than the middle of the body or half a breadth farther, and a thing nearer the lens is
 * bigger in the picture. At 2m, 0.22m either way is 11% each side, 22 between the arms.
 *
 * This works out which arm is the near one from the picture alone (an athlete facing the left of
 * the picture shows the phone their left side) and what the scale would be at the working hand.
 * Recorded as `calibration.workingHandDepth` from 12-08. APPLIED FROM 2026-12-11 (round
 * thirty-seven) on a bent-over one-arm lift: the two row takes filmed that day on the
 * wrist-placed point read +11.8% and +9.3% of the sensor at the body's scale and -0.8% and -3.0%
 * at the hand's. The bar dialog sets `applied`; this function only measures.
 */
export const HALF_SHOULDER_BREADTH_OF_STATURE = 0.115;
const METRES_PER_INCH = 0.0254;
/** The nose has to sit this share of a torso length to one side of the hips to call a facing. */
export const MIN_FACING_OF_TORSO = 0.25;
const MIN_FRAMES = 10;

export type WorkingHandDepth = {
  facing: "image_left" | "image_right" | "unclear";
  /** Median of (nose x - hips x) over torso length; negative faces the left of the picture. */
  facingOfTorso: number | null;
  nearSide: "left" | "right" | null;
  workingHand: "left" | "right";
  workingIsNear: boolean | null;
  bodyDistanceM: number | null;
  halfShoulderM: number | null;
  /** Scale at the working hand over scale at the body: under 1 when the hand is nearer. */
  ratio: number | null;
  scaleAtBody: number | null;
  scaleAtHand: number | null;
  framesUsed: number;
  /** Whether the take's scale was taken at the hand. Set by the caller. */
  applied: boolean;
  /** Where the body's distance came from. Set by the caller. */
  bodyDistanceFrom?: "lidar" | "agreed_scale" | null;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function middle(a: Landmark | undefined, b: Landmark | undefined): { x: number; y: number } | null {
  const seen = [a, b].filter(visible);
  if (seen.length === 0) return null;
  return { x: seen.reduce((s, p) => s + p.x, 0) / seen.length, y: seen.reduce((s, p) => s + p.y, 0) / seen.length };
}

export function workingHandDepth(input: {
  frames: { worldLandmarks: Landmark[] }[];
  workingHand: "left" | "right" | null | undefined;
  heightIn: number | null | undefined;
  bodyDistanceM: number | null | undefined;
  scaleAtBody: number | null | undefined;
}): WorkingHandDepth | null {
  if (!input.workingHand) return null;
  const leans = input.frames
    .map((f) => {
      const lm = f.worldLandmarks;
      const nose = lm[POSE_LANDMARKS.NOSE];
      const hips = middle(lm[POSE_LANDMARKS.LEFT_HIP], lm[POSE_LANDMARKS.RIGHT_HIP]);
      const shoulders = middle(lm[POSE_LANDMARKS.LEFT_SHOULDER], lm[POSE_LANDMARKS.RIGHT_SHOULDER]);
      if (!visible(nose) || !hips || !shoulders) return null;
      const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
      return torso > 0 ? (nose.x - hips.x) / torso : null;
    })
    .filter((v): v is number => v != null);
  const facingOfTorso = leans.length >= MIN_FRAMES ? median(leans) : null;
  const facing: WorkingHandDepth["facing"] =
    facingOfTorso == null || Math.abs(facingOfTorso) < MIN_FACING_OF_TORSO ? "unclear" : facingOfTorso < 0 ? "image_left" : "image_right";
  const nearSide = facing === "image_left" ? "left" : facing === "image_right" ? "right" : null;
  const workingIsNear = nearSide ? nearSide === input.workingHand : null;
  const halfShoulderM = input.heightIn && input.heightIn > 0 ? input.heightIn * METRES_PER_INCH * HALF_SHOULDER_BREADTH_OF_STATURE : null;
  const distance = input.bodyDistanceM != null && input.bodyDistanceM > 0 ? input.bodyDistanceM : null;
  const ratio =
    workingIsNear != null && halfShoulderM != null && distance != null && distance > halfShoulderM
      ? (distance + (workingIsNear ? -halfShoulderM : halfShoulderM)) / distance
      : null;
  const scaleAtBody = input.scaleAtBody != null && input.scaleAtBody > 0 ? input.scaleAtBody : null;
  return {
    facing,
    facingOfTorso: facingOfTorso != null ? Math.round(facingOfTorso * 1000) / 1000 : null,
    nearSide,
    workingHand: input.workingHand,
    workingIsNear,
    bodyDistanceM: distance != null ? Math.round(distance * 1000) / 1000 : null,
    halfShoulderM: halfShoulderM != null ? Math.round(halfShoulderM * 1000) / 1000 : null,
    ratio: ratio != null ? Math.round(ratio * 10000) / 10000 : null,
    scaleAtBody,
    scaleAtHand: ratio != null && scaleAtBody != null ? scaleAtBody * ratio : null,
    framesUsed: leans.length,
    applied: false,
  };
}

/**
 * THE BODY'S DISTANCE FOR THE HAND'S SCALE, WHEN OVERWATCH LET LIDAR GO (2026-12-29).
 *
 * Five single-arm rows were filmed left arm working that day. On four of them LiDAR read the
 * athlete 0.46 to 0.71m from the phone (the right-arm takes read 2.2 to 3.0m), overwatch let it
 * go and the other rulers set the scale. The hand's scale was still worked out from LiDAR's
 * distance: at half a metre, half a shoulder breadth is 31 to 48% of the distance, so the scale
 * was cut by that much and the four takes saved 15 to 50% short of the sensor.
 *
 * A distance overwatch let go of feeds nothing. The distance used is then the one the agreed scale
 * itself implies: LiDAR's scale is its distance over the lens's focal length, so the same lens puts
 * a body at `scaleAtBody` this far away. With no LiDAR reading at all there is no lens figure and
 * no distance, and the body's scale stands, as before.
 */
export function bodyDistanceForHand(input: {
  lidarDistanceM: number | null | undefined;
  lidarScale: number | null | undefined;
  lidarLetGo: boolean;
  scaleAtBody: number | null | undefined;
}): { distanceM: number | null; from: "lidar" | "agreed_scale" | null } {
  const d = input.lidarDistanceM;
  if (d == null || !(d > 0)) return { distanceM: null, from: null };
  if (!input.lidarLetGo) return { distanceM: d, from: "lidar" };
  const s = input.lidarScale;
  const body = input.scaleAtBody;
  if (s == null || !(s > 0) || body == null || !(body > 0)) return { distanceM: null, from: null };
  return { distanceM: (body * d) / s, from: "agreed_scale" };
}
