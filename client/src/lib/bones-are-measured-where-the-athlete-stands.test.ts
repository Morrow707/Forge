import { describe, expect, it } from "vitest";
import type { Landmark } from "@mediapipe/tasks-vision";
import { POSE_LANDMARKS } from "./pose-tracking";
import { framesAtTheLift, measureLimbSpansInUnits } from "./measure-limbs";

/** 2026-12-07: a take taught an upper arm of 0.58m to an athlete whose 3D pose read 0.32m. Bones
 *  were measured as the longest they looked over the whole take, and an athlete walking in from
 *  the phone is nearer, so every bone looks longer on those frames. The skeleton's bones are
 *  measured where the feet dwell instead. */
const FRAME_HEIGHT = 1280;
const LIFT_FEET_Y = -380;
const WALK_FEET_Y = -150;
const LIFT_FRAMES = 300;
const WALK_FRAMES = 40;
const ARM_AT_THE_LIFT = 64;
const NEARER = 1.45;
const LANDMARKS = 33;
const SHOULDER_Y = -900;
const VISIBLE = 0.9;
const WHOLE_UNITS = 0;

function frame(feetY: number, arm: number): { worldLandmarks: Landmark[] } {
  const worldLandmarks = Array.from({ length: LANDMARKS }, () => ({ x: 0, y: 0, z: 0, visibility: 0 })) as Landmark[];
  const put = (index: number, x: number, y: number) => {
    worldLandmarks[index] = { x, y, z: 0, visibility: VISIBLE };
  };
  put(POSE_LANDMARKS.LEFT_ANKLE, 0, feetY);
  put(POSE_LANDMARKS.RIGHT_ANKLE, 0, feetY);
  put(POSE_LANDMARKS.LEFT_SHOULDER, 0, SHOULDER_Y);
  put(POSE_LANDMARKS.LEFT_ELBOW, 0, SHOULDER_Y + arm);
  return { worldLandmarks };
}
const walkIn = Array.from({ length: WALK_FRAMES }, () => frame(WALK_FEET_Y, ARM_AT_THE_LIFT * NEARER));
const lift = Array.from({ length: LIFT_FRAMES }, () => frame(LIFT_FEET_Y, ARM_AT_THE_LIFT));
const take = [...walkIn, ...lift];

describe("the skeleton's bones are measured where the athlete stands for the lift", () => {
  it("over the whole take the walk-in sets the bone: 1.45x too long", () => {
    expect(measureLimbSpansInUnits(take).upperArm).toBeCloseTo(ARM_AT_THE_LIFT * NEARER, WHOLE_UNITS);
  });

  it("where the feet dwell the bone is its length at the lift", () => {
    const standing = framesAtTheLift(take, FRAME_HEIGHT);
    expect(standing).toHaveLength(LIFT_FRAMES);
    expect(measureLimbSpansInUnits(standing).upperArm).toBeCloseTo(ARM_AT_THE_LIFT, WHOLE_UNITS);
  });

  it("keeps every frame when no feet are in view or the frame size is unknown (Rule #1)", () => {
    const noFeet = take.map((f) => ({ worldLandmarks: f.worldLandmarks.map((p, i) => (i === POSE_LANDMARKS.LEFT_ANKLE || i === POSE_LANDMARKS.RIGHT_ANKLE ? { ...p, visibility: 0 } : p)) }));
    expect(framesAtTheLift(noFeet, FRAME_HEIGHT)).toHaveLength(take.length);
    expect(framesAtTheLift(take, null)).toHaveLength(take.length);
  });
});
