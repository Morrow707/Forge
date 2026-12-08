/**
 * THE LIDAR RULER IS CARRIED FROM THE FEET OUT TO THE HANDS (2026-11-29).
 *
 * LiDAR gives the distance to the feet. On a take filmed at an angle the bar is not at that
 * distance: here the feet are 2.5m from the lens and the hands 3.25m, the foot-of-the-bench case.
 * A ruler read at the feet is 23% short for the bar; carried out by the 3D pose's depth RATIO it
 * is right, and stays right when the 3D pose's absolute depth is off by any factor.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { depthRatioToFeet, lidarFloorScale, type LidarFloorScan } from "./lidar-floor-ruler";
import { lidarFloorWitness } from "./lidar-floor-witness";
import type { PoseFrame } from "./native-av-preview";

const FRAME_W = 720;
const FRAME_H = 1280;
const FOV_DEG = 106;
const CAMERA_HEIGHT_M = 1.0;
const FEET_M = 2.5;
const HANDS_M = 3.25;
const TRUE_RATIO = HANDS_M / FEET_M;
const HEIGHT_IN = 75;
const ANKLE_M = HEIGHT_IN * 0.0254 * 0.039;
const HALF = 0.5;
const DEG = Math.PI / 180;
const FRAMES = 12;
const SCAN: LidarFloorScan = { cameraHeightM: CAMERA_HEIGHT_M, floorShare: 0.3, spreadM: 0.01, frames: 8 };
const FOUR_DECIMALS = 4;

/** Feet on the floor at FEET_M, camera level. `depthError` multiplies every 3D depth alike, the
 *  way a wrong overall guess at the body's distance does; `jitter` wobbles the hands frame to frame. */
function take(options: { depthError?: number; handsM?: number | null; jitter?: number; with3D?: boolean } = {}): PoseFrame[] {
  const { depthError = 1, handsM = HANDS_M, jitter = 0, with3D = true } = options;
  const focal = (Math.max(FRAME_W, FRAME_H) * HALF) / Math.tan(FOV_DEG * DEG * HALF);
  const y = FRAME_H * HALF + (focal * (CAMERA_HEIGHT_M - ANKLE_M)) / FEET_M;
  return Array.from({ length: FRAMES }, (_, i) => {
    const wobble = 1 + jitter * (i % 2 === 0 ? 1 : -1);
    return {
      frameIndex: i,
      timestamp: i,
      tracked: true,
      frameWidth: FRAME_W,
      frameHeight: FRAME_H,
      joints: [
        { name: "leftAnkle", x: 0.5, y: 1 - y / FRAME_H, confidence: 0.9 },
        { name: "rightAnkle", x: 0.5, y: 1 - y / FRAME_H, confidence: 0.9 },
      ],
      ...(with3D
        ? {
            body3DJoints: [
              { name: "leftAnkle", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: FEET_M * depthError },
              { name: "rightAnkle", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: FEET_M * depthError },
              ...(handsM != null
                ? [
                    { name: "leftWrist", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: handsM * depthError * wobble },
                    { name: "rightWrist", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: handsM * depthError * wobble },
                  ]
                : []),
            ],
          }
        : {}),
    };
  }) as unknown as PoseFrame[];
}

const ruler = (frames: PoseFrame[], measureAt?: "feet" | "wrists") =>
  lidarFloorScale({ scan: SCAN, pitchDeg: 0, rollDeg: 0, fovDeg: FOV_DEG, frames, heightIn: HEIGHT_IN, measureAt }).reading;

describe("the LiDAR ruler reads where the hands are", () => {
  it("read at the feet it is short for a bar that is farther away, by exactly the depth ratio", () => {
    const atFeet = ruler(take(), "feet");
    const atHands = ruler(take(), "wrists");
    expect(atFeet?.measuredAt).toBe("feet");
    expect(atFeet?.depthRatioToFeet).toBeNull();
    expect(atHands?.measuredAt).toBe("wrists");
    expect(atHands?.depthRatioToFeet).toBeCloseTo(TRUE_RATIO, FOUR_DECIMALS);
    expect((atHands?.scale ?? 0) / (atFeet?.scale ?? 1)).toBeCloseTo(TRUE_RATIO, FOUR_DECIMALS);
    // The feet's own distance is still what LiDAR measured, and is still reported as such.
    expect(atHands?.distanceM).toBeCloseTo(FEET_M, 2);
  });

  it("the 3D pose's absolute depth being wrong by any factor does not move the answer", () => {
    for (const depthError of [0.5, 1, 1.9]) {
      expect(ruler(take({ depthError }), "wrists")?.depthRatioToFeet).toBeCloseTo(TRUE_RATIO, FOUR_DECIMALS);
    }
  });

  it("side-on, hands and feet at the same distance, nothing moves", () => {
    const sideOn = take({ handsM: FEET_M });
    expect(ruler(sideOn, "wrists")?.scale).toBeCloseTo(ruler(sideOn, "feet")?.scale ?? 0, 8);
  });

  it("with no 3D frames, or no hands in them, it is read at the feet as before", () => {
    for (const frames of [take({ with3D: false }), take({ handsM: null })]) {
      const r = ruler(frames, "wrists");
      expect(r?.measuredAt).toBe("feet");
      expect(r?.scale).toBeCloseTo(ruler(frames, "feet")?.scale ?? 0, 10);
    }
  });

  it("an impossible ratio is a broken 3D frame set, not a body: read at the feet", () => {
    expect(depthRatioToFeet(take({ handsM: FEET_M * 3 }))).toBeNull();
    expect(ruler(take({ handsM: FEET_M * 3 }), "wrists")?.measuredAt).toBe("feet");
  });

  it("carrying the ruler can only loosen it: a wobbling ratio widens the stated uncertainty", () => {
    const steady = ruler(take(), "wrists");
    const wobbly = ruler(take({ jitter: 0.1 }), "wrists");
    const atFeet = ruler(take(), "feet");
    expect(steady?.uncertaintyFraction).toBeGreaterThanOrEqual(atFeet?.uncertaintyFraction ?? 1);
    expect(wobbly?.uncertaintyFraction).toBeGreaterThan(steady?.uncertaintyFraction ?? 1);
  });

  it("a tracker that does not ask (a jump) is read at the feet", () => {
    expect(ruler(take())?.measuredAt).toBe("feet");
  });

  it("the export says where it was read and by how much", () => {
    const w = lidarFloorWitness({
      recording: { lidarFloor: SCAN, cameraPitchDeg: 0, cameraRollDeg: 0 },
      activeFormat: null,
      frames: take(),
      heightIn: HEIGHT_IN,
      measureAt: "wrists",
    });
    // No lens angle in this call, so there is no reading; the record still names its fields.
    expect(w.record()).toHaveProperty("depthRatioToFeet");
    expect(w.record()).toHaveProperty("measuredAt");
  });

  it("the trackers that measure what the hands hold ask for it; the jump does not", () => {
    const read = (f: string) => readFileSync(join(__dirname, "..", "components", f), "utf8");
    for (const f of ["av-kb-swing", "av-medball", "av-swing"]) {
      expect(read(`${f}-tracker-dialog.tsx`)).toMatch(/measureAt: "wrists"/);
    }
    // The bar tracker asks for the wrists on every lift but a bent-over one-arm lift, which is
    // read at the feet since round thirty-six (2026-12-08; round-thirty-six.test.ts has why).
    expect(read("av-bar-tracker-dialog.tsx")).toContain('? "feet" : "wrists"');
    expect(read("av-jump-tracker-dialog.tsx")).not.toMatch(/measureAt: "wrists"/);
  });

  it("a scan it doubts keeps the ruler out of the vote but still says what it would have read", () => {
    const littleFloor = { ...SCAN, floorShare: 0.01 };
    const r = lidarFloorScale({ scan: littleFloor, pitchDeg: 0, rollDeg: 0, fovDeg: FOV_DEG, frames: take(), heightIn: HEIGHT_IN, measureAt: "wrists" });
    expect(r.reading).toBeNull();
    expect(r.refusedBecause).toBe("scan_saw_no_floor");
    expect(r.readingIfAdmitted?.scale).toBeCloseTo(ruler(take(), "wrists")?.scale ?? 0, 10);
    const tallTripod = { ...SCAN, cameraHeightM: 3.4 };
    const t = lidarFloorScale({ scan: tallTripod, pitchDeg: 0, rollDeg: 0, fovDeg: FOV_DEG, frames: take(), heightIn: HEIGHT_IN });
    expect(t.reading).toBeNull();
    expect(t.refusedBecause).toBe("camera_height_out_of_range");
    expect(t.readingIfAdmitted?.distanceM).toBeGreaterThan(0);
  });
});
