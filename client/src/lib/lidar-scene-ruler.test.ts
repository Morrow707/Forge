import { describe, it, expect } from "vitest";
import { lidarSceneDistance, LIDAR_SCENE_RULER_UNCERTAINTY } from "./lidar-scene-ruler";
import { lidarFloorScale } from "./lidar-floor-ruler";
import type { AvLidarScene, PoseFrame } from "./native-av-preview";

/**
 * LIDAR'S DEPTH AT THE BODY, FOR A BENCH WITH NO FEET IN VIEW (2026-11-30). The scan's depth
 * picture of the scene is read where the athlete's torso later lies: the near part of the window
 * (the bench and rack), never the wall behind. It gives LiDAR's distance only when the floor
 * could not, and is recorded beside the floor's distance when both exist.
 */
const FRAME_W = 1080;
const FRAME_H = 1920;
const FRAMES = 12;
const CONFIDENCE = 0.9;
const COLS = 24;
const ROWS = 32;
const WALL_M = 5;
const BENCH_M = 3;
/** The depth camera sees about 60 by 75 degrees; the filming lens here is the ultra-wide. */
const DEPTH_TAN_HALF_ACROSS = 0.58;
const DEPTH_TAN_HALF_DOWN = 0.77;
const ULTRA_WIDE_FOV_DEG = 108;
const WIDE_FOV_DEG = 70;
const HALF = 0.5;
const TWO = 2;
const DEG = Math.PI / 180;
/** The bench seen edge-on: one thin row of cells in front of the wall, so most of the window
 *  around the torso is wall. */
const BENCH = { c0: 10, c1: 14, r0: 15, r1: 15 };
const TWO_DECIMALS = 2;
const FOUR_DECIMALS = 4;

function scene(benchM = BENCH_M): AvLidarScene {
  const depthsM = Array.from({ length: COLS * ROWS }, (_, i) => {
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    return c >= BENCH.c0 && c <= BENCH.c1 && r >= BENCH.r0 && r <= BENCH.r1 ? benchM : WALL_M;
  });
  return { cols: COLS, rows: ROWS, depthsM, tanHalfAcross: DEPTH_TAN_HALF_ACROSS, tanHalfDown: DEPTH_TAN_HALF_DOWN, frames: 8 };
}

/** Where a grid cell's centre lands in a video of the given lens, 0-1 across and down. */
function videoPoint(col: number, row: number, fovDeg: number) {
  const focal = (FRAME_H * HALF) / Math.tan(fovDeg * DEG * HALF);
  const tanAcross = ((col + HALF) / COLS - HALF) * TWO * DEPTH_TAN_HALF_ACROSS;
  const tanDown = ((row + HALF) / ROWS - HALF) * TWO * DEPTH_TAN_HALF_DOWN;
  return { x: HALF + (tanAcross * focal) / FRAME_W, y: HALF + (tanDown * focal) / FRAME_H };
}

/** A torso lying along the bench: shoulders at one end of the block, hips at the other. */
function torsoFrames(fovDeg: number, at = BENCH): PoseFrame[] {
  const a = videoPoint(at.c0, at.r0, fovDeg);
  const b = videoPoint(at.c1, at.r0, fovDeg);
  const joint = (name: string, p: { x: number; y: number }) => ({ name, x: p.x, y: 1 - p.y, confidence: CONFIDENCE });
  return Array.from({ length: FRAMES }, (_, i) => ({
    frameIndex: i,
    timestamp: i,
    tracked: true,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    joints: [joint("leftShoulder", a), joint("rightShoulder", a), joint("leftHip", b), joint("rightHip", b)],
  })) as unknown as PoseFrame[];
}

describe("LiDAR's depth of the scene at the athlete's torso", () => {
  it.each([ULTRA_WIDE_FOV_DEG, WIDE_FOV_DEG])("reads the bench, not the wall behind it, filmed at a %i degree lens", (fov) => {
    const reading = lidarSceneDistance({ scene: scene(), fovDeg: fov, frames: torsoFrames(fov) });
    expect(reading?.distanceM).toBe(BENCH_M);
    expect(reading!.medianInWindowM).toBeGreaterThanOrEqual(BENCH_M);
  });

  it("follows the bench when it is nearer or farther", () => {
    [TWO, BENCH_M + 1].forEach((benchM) => {
      expect(lidarSceneDistance({ scene: scene(benchM), fovDeg: ULTRA_WIDE_FOV_DEG, frames: torsoFrames(ULTRA_WIDE_FOV_DEG) })?.distanceM).toBe(benchM);
    });
  });

  it("is not taken by one stray near cell", () => {
    const STRAY_M = 0.6;
    const withStray = scene();
    const stray = { ...withStray, depthsM: withStray.depthsM.map((z, i) => (i === BENCH.r0 * COLS + BENCH.c0 - 1 ? STRAY_M : z)) };
    expect(lidarSceneDistance({ scene: stray, fovDeg: WIDE_FOV_DEG, frames: torsoFrames(WIDE_FOV_DEG) })?.distanceM).toBe(BENCH_M);
  });

  it("answers nothing with no scene, no lens, a torso outside the depth camera's view, or cells LiDAR could not reach", () => {
    const frames = torsoFrames(ULTRA_WIDE_FOV_DEG);
    expect(lidarSceneDistance({ scene: null, fovDeg: ULTRA_WIDE_FOV_DEG, frames })).toBeNull();
    expect(lidarSceneDistance({ scene: scene(), fovDeg: null, frames })).toBeNull();
    expect(lidarSceneDistance({ scene: scene(), fovDeg: ULTRA_WIDE_FOV_DEG, frames: [] })).toBeNull();
    const outside = torsoFrames(ULTRA_WIDE_FOV_DEG, { c0: -30, c1: -28, r0: 15, r1: 18 });
    expect(lidarSceneDistance({ scene: scene(), fovDeg: ULTRA_WIDE_FOV_DEG, frames: outside })).toBeNull();
    const unreached = { ...scene(), depthsM: scene().depthsM.map(() => 0) };
    expect(lidarSceneDistance({ scene: unreached, fovDeg: ULTRA_WIDE_FOV_DEG, frames })).toBeNull();
  });
});

describe("the LiDAR ruler with a scene", () => {
  const frames = torsoFrames(ULTRA_WIDE_FOV_DEG);
  const base = { pitchDeg: 0, rollDeg: 0, fovDeg: ULTRA_WIDE_FOV_DEG, frames, heightIn: 75 };

  it("gives the distance from the scene when there is no floor scan and no feet", () => {
    const out = lidarFloorScale({ ...base, scan: null, scene: scene() });
    expect(out.refusedBecause).toBeNull();
    expect(out.floorRefusedBecause).toBe("no_scan");
    expect(out.reading?.anchoredOn).toBe("scene");
    expect(out.reading?.distanceM).toBe(BENCH_M);
    const expected = (BENCH_M * TWO * Math.tan(ULTRA_WIDE_FOV_DEG * DEG * HALF)) / FRAME_H;
    expect(out.reading?.scale).toBeCloseTo(expected, FOUR_DECIMALS + TWO_DECIMALS);
    expect(out.reading?.uncertaintyFraction).toBe(LIDAR_SCENE_RULER_UNCERTAINTY);
  });

  it("gives the distance from the scene when the floor was scanned but no feet are seen on a lying lift", () => {
    const scan = { cameraHeightM: 1, floorShare: 0.4, spreadM: 0.01, frames: 8 };
    const out = lidarFloorScale({ ...base, scan, scene: scene() });
    expect(out.floorRefusedBecause).toBe("no_feet_on_the_floor");
    expect(out.reading?.anchoredOn).toBe("scene");
  });

  it("keeps the floor as the anchor when feet are seen, and records the scene's distance beside it", () => {
    const scan = { cameraHeightM: 1, floorShare: 0.4, spreadM: 0.01, frames: 8 };
    const FEET_Y = 0.2;
    const withFeet = frames.map((f) => ({
      ...f,
      joints: [
        ...(f.joints as unknown[]),
        { name: "leftAnkle", x: HALF, y: FEET_Y, confidence: CONFIDENCE },
        { name: "rightAnkle", x: HALF, y: FEET_Y, confidence: CONFIDENCE },
      ],
    })) as unknown as PoseFrame[];
    const out = lidarFloorScale({ ...base, frames: withFeet, scan, scene: scene() });
    expect(out.reading?.anchoredOn).toBe("feet");
    expect(out.scene?.distanceM).toBe(BENCH_M);
    expect(out.floorRefusedBecause).toBeUndefined();
  });

  it("answers as before, with its reason, when there is no scene either", () => {
    const out = lidarFloorScale({ ...base, scan: null });
    expect(out.reading).toBeNull();
    expect(out.refusedBecause).toBe("no_scan");
  });
});
