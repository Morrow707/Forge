import { describe, expect, it } from "vitest";
import type { Landmark } from "@mediapipe/tasks-vision";
import { POSE_LANDMARKS } from "./pose-tracking";
import { bodyDistanceForHand, workingHandDepth } from "./working-hand-depth";

/** 2026-12-08: the one-arm row read right +18.9% and left -12.3% against the OVR, 31 points
 *  apart, filmed from the side. The body rulers measure the body; the working hand hangs half a
 *  shoulder breadth nearer the phone or farther. Recorded only until takes prove it. */
const STATURE_IN = 75;
const BODY_DISTANCE_M = 2;
const SCALE_AT_BODY = 0.004;
const HALF_SHOULDER_M = 0.219;
const FRAMES = 30;
const HIP_X = 500;
const TORSO = 300;
const SEEN = 0.9;

function frame(noseX: number): { worldLandmarks: Landmark[] } {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const put = (i: number, x: number, y: number) => { lm[i] = { x, y, z: 0, visibility: SEEN }; };
  put(POSE_LANDMARKS.NOSE, noseX, -TORSO);
  put(POSE_LANDMARKS.LEFT_HIP, HIP_X, 0);
  put(POSE_LANDMARKS.RIGHT_HIP, HIP_X, 0);
  put(POSE_LANDMARKS.LEFT_SHOULDER, HIP_X, -TORSO);
  put(POSE_LANDMARKS.RIGHT_SHOULDER, HIP_X, -TORSO);
  return { worldLandmarks: lm };
}
const facingLeft = Array.from({ length: FRAMES }, () => frame(HIP_X - TORSO));
const facingRight = Array.from({ length: FRAMES }, () => frame(HIP_X + TORSO));
const facingPhone = Array.from({ length: FRAMES }, () => frame(HIP_X));
const read = (frames: { worldLandmarks: Landmark[] }[], workingHand: "left" | "right" | null) =>
  workingHandDepth({ frames, workingHand, heightIn: STATURE_IN, bodyDistanceM: BODY_DISTANCE_M, scaleAtBody: SCALE_AT_BODY });

describe("which arm is nearer the phone on a one-arm lift", () => {
  it("an athlete facing the left of the picture shows the phone their left side", () => {
    const left = read(facingLeft, "left")!;
    expect(left.nearSide).toBe("left");
    expect(left.workingIsNear).toBe(true);
    expect(read(facingLeft, "right")!.workingIsNear).toBe(false);
    expect(read(facingRight, "right")!.workingIsNear).toBe(true);
  });

  it("the near hand's scale is smaller and the far hand's larger, by half a shoulder over the distance", () => {
    const near = read(facingLeft, "left")!;
    const far = read(facingLeft, "right")!;
    expect(near.halfShoulderM).toBeCloseTo(HALF_SHOULDER_M, 3);
    expect(near.ratio).toBeCloseTo((BODY_DISTANCE_M - HALF_SHOULDER_M) / BODY_DISTANCE_M, 3);
    expect(far.ratio).toBeCloseTo((BODY_DISTANCE_M + HALF_SHOULDER_M) / BODY_DISTANCE_M, 3);
    expect(far.scaleAtHand! / near.scaleAtHand!).toBeGreaterThan(1.2);
  });

  it("facing the phone it says the facing is unclear and offers no ratio", () => {
    const head = read(facingPhone, "left")!;
    expect(head.facing).toBe("unclear");
    expect(head.ratio).toBeNull();
  });

  it("with no distance on the take it still records the facing", () => {
    const noDistance = workingHandDepth({ frames: facingLeft, workingHand: "left", heightIn: STATURE_IN, bodyDistanceM: null, scaleAtBody: SCALE_AT_BODY })!;
    expect(noDistance.nearSide).toBe("left");
    expect(noDistance.ratio).toBeNull();
  });

  it("a two-handed lift has no working hand and no record", () => {
    expect(read(facingLeft, null)).toBeNull();
  });

  it("it is recorded and not applied", () => {
    expect(read(facingLeft, "left")!.applied).toBe(false);
  });
});

describe("a LiDAR distance overwatch let go of feeds nothing (2026-12-29)", () => {
  it("uses LiDAR's distance while LiDAR is in the scale", () => {
    expect(bodyDistanceForHand({ lidarDistanceM: 2.494, lidarScale: 0.0029, lidarLetGo: false, scaleAtBody: 0.0026 })).toEqual({ distanceM: 2.494, from: "lidar" });
  });
  it("uses the agreed scale's own distance when LiDAR was let go", () => {
    // Row take 2 of 2026-12-29: LiDAR 0.46m at scale 0.0005348; the other rulers agreed on 0.00208.
    const d = bodyDistanceForHand({ lidarDistanceM: 0.46, lidarScale: 0.0005347646658066218, lidarLetGo: true, scaleAtBody: 0.00208 });
    expect(d.from).toBe("agreed_scale");
    expect(d.distanceM).toBeCloseTo(1.789, 2);
  });
  it("gives no distance with no LiDAR reading, or nothing to carry it by", () => {
    expect(bodyDistanceForHand({ lidarDistanceM: null, lidarScale: null, lidarLetGo: false, scaleAtBody: 0.002 }).distanceM).toBeNull();
    expect(bodyDistanceForHand({ lidarDistanceM: 0.46, lidarScale: 0, lidarLetGo: true, scaleAtBody: 0.002 }).distanceM).toBeNull();
    expect(bodyDistanceForHand({ lidarDistanceM: 0.46, lidarScale: 0.0005, lidarLetGo: true, scaleAtBody: null }).distanceM).toBeNull();
  });
});
