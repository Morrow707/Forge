import { describe, it, expect } from "vitest";
import type { Landmark, NormalizedLandmark } from "@mediapipe/tasks-vision";
import { POSE_LANDMARKS, type PoseFrame } from "./pose-tracking";
import {
  readFeet,
  filmingViewOf,
  ANKLE_ROLL_FAULT_DEG,
  FEET_TURNED_OUT_FAULT_DEG,
  HEEL_LIFT_FAULT_DEG,
} from "./movement-screen-feet";
import { assessOverheadSquat } from "./movement-screen-vision";

// A synthetic athlete in MediaPipe world metres, y pointing down, built in the body's own frame
// (x across the body toward the athlete's left, z backward) and turned to face the camera or
// stand side on.
const LANDMARK_COUNT = 33;
const SHOULDER_HALF_WIDTH = 0.2;
const HIP_HALF_WIDTH = 0.1;
const SHOULDER_HEIGHT = -0.5;
const KNEE_DOWN = 0.45;
const ANKLE_DOWN = 0.9;
const HEEL_DOWN = 0.06;
const HEEL_BACK = 0.05;
const TOE_DOWN = 0.08;
const TOE_FORWARD = 0.18;
const KNEE_FORWARD_AT_BOTTOM = 0.25;
const HIP_DROP_AT_BOTTOM = 0.35;
const FRAMES = 30;
const STANDING_FRAMES = 8;
const ROLL_SHIFT_M = 0.03;
const TURN_OUT_DEG = 40;
const HEEL_RAISE_M = 0.08;
const HALF_TURN_DEG = 180;
const RADIANS_PER_DEGREE = Math.PI / HALF_TURN_DEG;
const NO_FAULT_DEG = 3;
const MIN_FRAMES = 6;

type Pose = { rollShift: number; turnOutDeg: number; heelRaise: number; squat: number };
type View = "front" | "side";

function body(pose: Pose, view: View): Landmark[] {
  const lm: Landmark[] = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const put = (i: number, x: number, y: number, z: number) => {
    // A side view turns the body a quarter turn, so the across-body axis runs along the lens.
    lm[i] = view === "front" ? { x, y, z, visibility: 1 } : { x: z, y, z: -x, visibility: 1 };
  };
  const hipY = pose.squat * HIP_DROP_AT_BOTTOM;
  const kneeZ = -pose.squat * KNEE_FORWARD_AT_BOTTOM;
  const sides = [
    [1, "LEFT"],
    [-1, "RIGHT"],
  ] as const;
  sides.forEach(([sign, s]) => {
    put(POSE_LANDMARKS[`${s}_SHOULDER`], sign * SHOULDER_HALF_WIDTH, SHOULDER_HEIGHT + hipY, 0);
    put(POSE_LANDMARKS[`${s}_HIP`], sign * HIP_HALF_WIDTH, hipY, 0);
    put(POSE_LANDMARKS[`${s}_KNEE`], sign * HIP_HALF_WIDTH, KNEE_DOWN, kneeZ);
    const ax = sign * HIP_HALF_WIDTH;
    put(POSE_LANDMARKS[`${s}_ANKLE`], ax, ANKLE_DOWN, 0);
    // The whole foot turns about the ankle: the heel swings in as the toes swing out.
    const turn = pose.turnOutDeg * RADIANS_PER_DEGREE;
    const outX = sign * Math.sin(turn);
    const fwdZ = -Math.cos(turn);
    put(
      POSE_LANDMARKS[`${s}_HEEL`],
      ax + sign * pose.rollShift - outX * HEEL_BACK,
      ANKLE_DOWN + HEEL_DOWN - pose.heelRaise,
      -fwdZ * HEEL_BACK,
    );
    put(POSE_LANDMARKS[`${s}_FOOT_INDEX`], ax + outX * TOE_FORWARD, ANKLE_DOWN + TOE_DOWN, fwdZ * TOE_FORWARD);
  });
  return lm;
}

/** A take: standing still, then the rep with the given fault growing in. */
function take(fault: Partial<Pose>, view: View): PoseFrame[] {
  return Array.from({ length: FRAMES }, (_, i) => {
    const into = i < STANDING_FRAMES ? 0 : (i - STANDING_FRAMES) / (FRAMES - STANDING_FRAMES);
    const pose: Pose = {
      rollShift: (fault.rollShift ?? 0) * into,
      turnOutDeg: fault.turnOutDeg ?? 0,
      heelRaise: (fault.heelRaise ?? 0) * into,
      squat: into,
    };
    const world = body(pose, view);
    const landmarks = world.map((p) => ({ ...p })) as NormalizedLandmark[];
    return { t: i, landmarks, worldLandmarks: world };
  });
}

const statusOf = (frames: PoseFrame[], code: string, footFrames?: PoseFrame[]) =>
  assessOverheadSquat(frames, footFrames ?? frames)?.checks.find((c) => c.code === code)?.status;

describe("the filming angle is read off the frames", () => {
  it("tells a front or back view from a side view", () => {
    expect(filmingViewOf(take({}, "front"))).toBe("front_or_back");
    expect(filmingViewOf(take({}, "side"))).toBe("side");
    expect(filmingViewOf([])).toBe("unknown");
  });
});

describe("the feet", () => {
  it("reads still, straight feet as no roll, no turn-out and no heel lift", () => {
    const feet = readFeet(take({}, "front"));
    [feet.left, feet.right].forEach((side) => {
      expect(side.rolledInDeg).toBeLessThan(NO_FAULT_DEG);
      expect(side.rolledOutDeg).toBeLessThan(NO_FAULT_DEG);
      expect(Math.abs(side.turnedOutDeg ?? Infinity)).toBeLessThan(NO_FAULT_DEG);
      expect(side.heelLiftDeg).toBeLessThan(NO_FAULT_DEG);
    });
  });

  it("reads the heel swinging out from the shin as the ankle rolling in, on both sides", () => {
    const feet = readFeet(take({ rollShift: ROLL_SHIFT_M }, "front"));
    expect(feet.left.rolledInDeg).toBeGreaterThan(ANKLE_ROLL_FAULT_DEG);
    expect(feet.right.rolledInDeg).toBeGreaterThan(ANKLE_ROLL_FAULT_DEG);
    expect(feet.left.rolledOutDeg).toBeLessThan(NO_FAULT_DEG);
  });

  it("reads the heel swinging in as the ankle rolling out", () => {
    const feet = readFeet(take({ rollShift: -ROLL_SHIFT_M }, "front"));
    expect(feet.left.rolledOutDeg).toBeGreaterThan(ANKLE_ROLL_FAULT_DEG);
    expect(feet.left.rolledInDeg).toBeLessThan(NO_FAULT_DEG);
  });

  it("reads toes pointing out", () => {
    const feet = readFeet(take({ turnOutDeg: TURN_OUT_DEG }, "front"));
    expect(feet.left.turnedOutDeg).toBeCloseTo(TURN_OUT_DEG, 0);
    expect(feet.right.turnedOutDeg).toBeCloseTo(TURN_OUT_DEG, 0);
  });

  it("reads the heel rising", () => {
    const feet = readFeet(take({ heelRaise: HEEL_RAISE_M }, "side"));
    expect(feet.left.heelLiftDeg).toBeGreaterThan(HEEL_LIFT_FAULT_DEG);
  });

  it("frames with no foot points read as feet not seen, never as fine", () => {
    const noFeet = take({}, "front").map((f) => ({
      ...f,
      worldLandmarks: f.worldLandmarks.map((p, i) => (i >= POSE_LANDMARKS.LEFT_HEEL ? { ...p, visibility: 0 } : p)),
    }));
    expect(readFeet(noFeet).left.rolledInDeg).toBeNull();
  });
});

describe("the overhead squat marks each check by the angle it was filmed from", () => {
  it("from the front: a rolled-in ankle is flagged and the heels are not visible", () => {
    const frames = take({ rollShift: ROLL_SHIFT_M }, "front");
    expect(statusOf(frames, "ankle_rolled_in")).toBe("faulty");
    expect(statusOf(frames, "heels_lifted")).toBe("not_visible");
    expect(statusOf(frames, "knee_valgus")).toBe("fine");
  });

  it("from the side: the heels are read and the knees and ankle roll are not visible", () => {
    const frames = take({ heelRaise: HEEL_RAISE_M }, "side");
    expect(statusOf(frames, "heels_lifted")).toBe("faulty");
    expect(statusOf(frames, "knee_valgus")).toBe("not_visible");
    expect(statusOf(frames, "ankle_rolled_in")).toBe("not_visible");
  });

  it("feet turned out past the line is flagged from the front", () => {
    expect(statusOf(take({ turnOutDeg: TURN_OUT_DEG }, "front"), "feet_turned_out")).toBe("faulty");
    expect(TURN_OUT_DEG).toBeGreaterThan(FEET_TURNED_OUT_FAULT_DEG);
  });

  it("Apple's frames with no foot pass leave the feet not seen, and every foot fault counts toward the grade", () => {
    const frames = take({ rollShift: ROLL_SHIFT_M }, "front");
    const bodyOnly = assessOverheadSquat(frames, []);
    expect(bodyOnly?.checks.find((c) => c.code === "ankle_rolled_in")?.status).toBe("not_read");
    const withFeet = assessOverheadSquat(frames, frames);
    expect((withFeet?.suggestedGrade ?? 0) < (bodyOnly?.suggestedGrade ?? 0)).toBe(true);
  });

  it("a take with no body in it has no suggested grade rather than a refusal", () => {
    expect(assessOverheadSquat(take({}, "front").slice(0, MIN_FRAMES - 1))).toBeNull();
  });
});
