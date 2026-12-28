import { describe, it, expect } from "vitest";
import { lidarFloorDepthAtFeet, lidarSceneDistance, LIDAR_SCENE_RULER_UNCERTAINTY } from "./lidar-scene-ruler";
import { FEET_DEPTH_DISAGREEMENT, FEET_DEPTH_UNCERTAINTY, lidarFloorScale } from "./lidar-floor-ruler";
import { applyLearnedLidar, lidarReadAtOf } from "@shared/lidar-learning";
import type { AvLidarScene, PoseFrame } from "./native-av-preview";
import { lidarRecheckOf, sceneRecord } from "./lidar-floor-witness";
import { readFileSync } from "node:fs";
import { trackingDiagnosticsSchema } from "@shared/schema";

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

/**
 * THE FLOOR WHERE THE FEET STAND (2026-12-22). A level lens at a known height over a flat floor:
 * the floor's depth in each cell is the lens height over the ray's slope, and anything at or above
 * the horizon is the far wall. Ankles at a known distance must be read at that distance.
 */
const LENS_M = 1.1;
const ANKLE_M = 0.08;
const FAR_WALL_M = 8;
const ONE_PERCENT = 0.01;
const RACK_FOOT_M = 1.5;
const SCAN_FRAMES = 8;
const LEFT_ANKLE_X = 0.45;
const RIGHT_ANKLE_X = 0.55;
const LENS_HEIGHT_OFF_BY = 1.05;

function floorScene(lensM = LENS_M): AvLidarScene {
  const depthsM = Array.from({ length: COLS * ROWS }, (_, i) => {
    const tanDown = ((Math.floor(i / COLS) + HALF) / ROWS - HALF) * TWO * DEPTH_TAN_HALF_DOWN;
    return tanDown > 0 ? Math.min(FAR_WALL_M, lensM / tanDown) : FAR_WALL_M;
  });
  return { cols: COLS, rows: ROWS, depthsM, tanHalfAcross: DEPTH_TAN_HALF_ACROSS, tanHalfDown: DEPTH_TAN_HALF_DOWN, frames: SCAN_FRAMES };
}

/** Ankles standing `distanceM` from the lens, a little either side of the middle of the picture. */
function ankleFrames(distanceM: number, fovDeg: number, tracked = FRAMES): PoseFrame[] {
  const focal = (FRAME_H * HALF) / Math.tan(fovDeg * DEG * HALF);
  const y = HALF + (((LENS_M - ANKLE_M) / distanceM) * focal) / FRAME_H;
  const joint = (name: string, x: number) => ({ name, x, y: 1 - y, confidence: CONFIDENCE });
  return Array.from({ length: tracked }, (_, i) => ({
    frameIndex: i,
    timestamp: i,
    tracked: true,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    joints: [joint("leftAnkle", LEFT_ANKLE_X), joint("rightAnkle", RIGHT_ANKLE_X)],
  })) as unknown as PoseFrame[];
}

describe("the floor's depth where the feet stand, read off the depth picture", () => {
  const read = (distanceM: number, fovDeg: number, scn = floorScene(), lens: number | null = LENS_M) =>
    lidarFloorDepthAtFeet({ scene: scn, fovDeg, frames: ankleFrames(distanceM, fovDeg), cameraHeightM: lens, ankleHeightM: ANKLE_M });

  it.each([
    [TWO, WIDE_FOV_DEG],
    [BENCH_M, WIDE_FOV_DEG],
    [BENCH_M + 1, WIDE_FOV_DEG],
    [TWO, ULTRA_WIDE_FOV_DEG],
    [BENCH_M + 1, ULTRA_WIDE_FOV_DEG],
  ])("reads ankles %f m away within one percent, at a %i degree lens", (distanceM, fov) => {
    const reading = read(distanceM, fov);
    expect(Math.abs(reading!.ankleDepthM / distanceM - 1)).toBeLessThan(ONE_PERCENT);
    // The ray through the ankle meets the floor behind the foot.
    expect(reading!.floorDepthM).toBeGreaterThan(reading!.ankleDepthM);
  });

  it("barely moves when the lens height it is handed is off: 5% out moves it under half a percent", () => {
    const right = read(BENCH_M, WIDE_FOV_DEG)!.ankleDepthM;
    const off = read(BENCH_M, WIDE_FOV_DEG, floorScene(), LENS_M * LENS_HEIGHT_OFF_BY)!.ankleDepthM;
    expect(Math.abs(off / right - 1)).toBeLessThan(ONE_PERCENT * HALF);
  });

  it("answers nothing when a rack foot stands in one of the cells, the feet are unseen, or there is no lens height", () => {
    const blocked = floorScene();
    const clear = read(BENCH_M, WIDE_FOV_DEG)!;
    // Put something near in every left-hand cell of the picture's middle columns.
    blocked.depthsM = blocked.depthsM.map((z, i) => (i % COLS === COLS / TWO - 1 ? RACK_FOOT_M : z));
    expect(clear.cellsUsed).toBeGreaterThan(TWO);
    expect(read(BENCH_M, WIDE_FOV_DEG, blocked)).toBeNull();
    expect(read(BENCH_M, WIDE_FOV_DEG, floorScene(), null)).toBeNull();
    expect(
      lidarFloorDepthAtFeet({ scene: floorScene(), fovDeg: WIDE_FOV_DEG, frames: ankleFrames(BENCH_M, WIDE_FOV_DEG, TWO), cameraHeightM: LENS_M, ankleHeightM: ANKLE_M }),
    ).toBeNull();
  });

  it("is recorded by the floor ruler beside its own distance, with the depth picture, and votes in nothing", () => {
    const frames = ankleFrames(BENCH_M, WIDE_FOV_DEG);
    const input = { scan: null, pitchDeg: 0, rollDeg: 0, fovDeg: WIDE_FOV_DEG, frames, heightIn: null };
    const without = lidarFloorScale({ ...input, scene: null });
    const withScene = lidarFloorScale({ ...input, scene: floorScene() });
    expect(withScene.sceneGrid?.depthsM).toHaveLength(COLS * ROWS);
    // No scan, so no lens height: the spot is not read, and the reading is what it was without it.
    expect(withScene.feetSpot).toBeNull();
    expect(withScene.reading).toEqual(without.reading);
  });

  it("survives the save: the reading and the depth picture are declared in the diagnostics schema", () => {
    const feetSpot = lidarFloorDepthAtFeet({ scene: floorScene(), fovDeg: WIDE_FOV_DEG, frames: ankleFrames(BENCH_M, WIDE_FOV_DEG), cameraHeightM: LENS_M, ankleHeightM: ANKLE_M });
    const record = sceneRecord({ scene: null, feetSpot, sceneGrid: floorScene() });
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    const kept = calibration.partial().parse({
      lidarFloor: { scan: null, unavailableBecause: null, scale: null, distanceM: null, framesUsed: null, ankleHeightM: null, refusedBecause: null, fovDeg: null, ratioTo: {}, ...record },
    }).lidarFloor as Record<string, unknown>;
    expect(kept.feetSpotAnkleDepthM).toBe(record.feetSpotAnkleDepthM);
    expect(kept.feetSpotFloorDepthM).toBe(record.feetSpotFloorDepthM);
    expect(kept.feetSpotCellsUsed).toBe(record.feetSpotCellsUsed);
    expect((kept.sceneGrid as { depthsM: number[] }).depthsM).toHaveLength(COLS * ROWS);
    // A picture that is not the size it says it is is not stored.
    expect(sceneRecord({ sceneGrid: { ...floorScene(), cols: COLS + 1 } }).sceneGrid).toBeNull();
  });
});

/**
 * THE SECOND LOOK AT THE FLOOR (2026-12-22). On a later take of one open camera the phone scans
 * the floor again at Record. The first look still gives the take its distance; the second is read
 * by the same methods and recorded beside it.
 */
describe("a second look at the floor, on a later take of one open camera", () => {
  const SCAN = { cameraHeightM: LENS_M, floorShare: 0.4, spreadM: 0.01, frames: SCAN_FRAMES };
  const AGAIN = { ...SCAN, cameraHeightM: LENS_M * LENS_HEIGHT_OFF_BY };
  const THREE_DECIMALS = 3;
  const base = () => ({
    scan: SCAN,
    scene: floorScene(),
    pitchDeg: 0,
    rollDeg: 0,
    fovDeg: WIDE_FOV_DEG,
    frames: ankleFrames(BENCH_M, WIDE_FOV_DEG),
    heightIn: null,
  });

  it("is read by the same methods and moves no number of the take", () => {
    const alone = lidarFloorScale(base());
    const both = lidarFloorScale({ ...base(), recheck: { scan: AGAIN, scene: floorScene(AGAIN.cameraHeightM) } });
    expect(alone.reading).not.toBeNull();
    expect(both.reading).toEqual(alone.reading);
    expect(alone.recheck).toBeNull();
    expect(both.recheck!.lensHeightOverFirst).toBeCloseTo(LENS_HEIGHT_OFF_BY, THREE_DECIMALS);
    // A lens read 5% higher puts the same feet about 5% farther away by the floor ruler ...
    expect(both.recheck!.distanceOverFirst).toBeGreaterThan(1 + ONE_PERCENT);
    // ... and the picture's own floor at the feet says how far that second scan really saw them.
    expect(both.recheck!.feetSpot!.ankleDepthM / both.recheck!.distanceM!).toBeCloseTo(1, TWO_DECIMALS);
  });

  it("says why when the second look found no floor, and is absent on a take that had its own first look", () => {
    const none = lidarFloorScale({ ...base(), recheck: lidarRecheckOf({ lidarRecheckUnavailableBecause: "saw no floor" }) });
    expect(none.recheck).toMatchObject({ scan: null, unavailableBecause: "saw no floor", distanceM: null, lensHeightOverFirst: null });
    expect(lidarRecheckOf({})).toBeNull();
    expect(lidarRecheckOf(null)).toBeNull();
  });

  it("survives the save", () => {
    const ruler = lidarFloorScale({ ...base(), recheck: lidarRecheckOf({ lidarRecheck: AGAIN, lidarRecheckScene: floorScene(AGAIN.cameraHeightM) }) });
    const record = sceneRecord(ruler);
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    const kept = calibration.partial().parse({
      lidarFloor: { scan: null, unavailableBecause: null, scale: null, distanceM: null, framesUsed: null, ankleHeightM: null, refusedBecause: null, fovDeg: null, ratioTo: {}, ...record },
    }).lidarFloor as { recheck: Record<string, unknown> };
    expect(kept.recheck).toEqual(record.recheck);
    expect(kept.recheck.distanceOverFirst).toBeGreaterThan(1);
  });

  it("on the phone, the second look never replaces the first reading (the Swift source, comments stripped)", () => {
    const swift = readFileSync("ios/App/App/AvBodyTrackingPlugin.swift", "utf8")
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");
    const branch = swift.indexOf("if isRecheck {");
    const firstWrite = swift.indexOf("self.lastLidarScan = (r, note)");
    expect(branch).toBeGreaterThan(0);
    // The second look's branch comes before the code that stores a first reading, and leaves by itself.
    expect(branch).toBeLessThan(firstWrite);
    const body = swift.slice(branch, firstWrite);
    expect(body).toContain("self.lastLidarRecheck = (result, note, scan.scene)");
    expect(body).toContain("self.beginRecording(call)\n                            return");
    expect(body).not.toContain("cachedLidarScan =");
  });
});

/**
 * ROUND FORTY-SIX, 2026-12-28. Four squats, four RDLs and four box jumps from one spot. LiDAR led
 * the scale and its distance read 1.55 to 2.24m on the takes whose scan saw 5-8% floor and 3.66
 * to 4.16m on the takes whose scan saw none (the scene, read before the athlete stood there); the
 * athlete stood about 2.8m away, and the squat shipped -11.9, +12.7, -24.9 and +16.1%.
 */
describe("a thin floor scan is held against LiDAR's own depth at the feet, and a scene read before the athlete stood there does not vote", () => {
  const FEET_M = 3;
  const THIN = 0.06;
  const WELL_FLOORED = 0.4;
  const LENS_READ_LOW_M = 0.75;
  const WITHIN = 0.05;
  const scanOf = (cameraHeightM: number, floorShare: number) => ({ cameraHeightM, floorShare, spreadM: 0.02, frames: SCAN_FRAMES });
  const read = (scan: ReturnType<typeof scanOf>, extra: Record<string, unknown> = {}) =>
    lidarFloorScale({
      scan,
      scene: floorScene(),
      pitchDeg: 0,
      rollDeg: 0,
      fovDeg: WIDE_FOV_DEG,
      frames: ankleFrames(FEET_M, WIDE_FOV_DEG),
      heightIn: null,
      feetStayOnTheFloor: true,
      standsTall: true,
      ...extra,
    });

  it("a thin scan that reads the lens low puts the feet a third too near; the depth at the feet puts them back", () => {
    const asScanned = read(scanOf(LENS_READ_LOW_M, WELL_FLOORED)).reading!;
    // The geometry alone, as it shipped: the feet read well short of where they stand.
    expect(asScanned.distanceM / FEET_M).toBeLessThan(1 - FEET_DEPTH_DISAGREEMENT * TWO);
    const reading = read(scanOf(LENS_READ_LOW_M, THIN)).reading!;
    expect(reading.lensHeightFrom).toBe("feet_depth");
    expect(Math.abs(reading.distanceM / FEET_M - 1)).toBeLessThan(WITHIN);
    // The scale moves by exactly the share the distance did, and the reading is stated looser.
    expect(reading.scale / asScanned.scale).toBeCloseTo(reading.distanceM / asScanned.distanceM, FOUR_DECIMALS);
    expect(reading.uncertaintyFraction).toBeCloseTo(Math.hypot(asScanned.uncertaintyFraction, FEET_DEPTH_UNCERTAINTY), FOUR_DECIMALS);
  });

  it("leaves a well-floored scan alone, and a thin one that already agrees with the depth at the feet", () => {
    expect(read(scanOf(LENS_READ_LOW_M, WELL_FLOORED)).reading!.lensHeightFrom).toBe("scan");
    const agrees = read(scanOf(LENS_M, THIN)).reading!;
    expect(agrees.lensHeightFrom).toBe("scan");
    expect(Math.abs(agrees.distanceM / FEET_M - 1)).toBeLessThan(WITHIN);
  });

  it("no version learned from the lens-height geometry is applied to a reading taken at the feet's own depth", () => {
    const reading = read(scanOf(LENS_READ_LOW_M, THIN)).reading!;
    expect(lidarReadAtOf(reading)).toBe("feet_depth");
    const learned = applyLearnedLidar(reading, "Back Squat", undefined, lidarReadAtOf(reading), "wide");
    expect(learned.learnedVersion).toBeNull();
    expect(learned.scale).toBe(reading.scale);
    // The same lift's geometry reading still takes its version.
    const geometry = { ...reading, lensHeightFrom: "scan" as const, handsDistanceFrom: "over_the_feet" as const };
    expect(applyLearnedLidar(geometry, "Back Squat", undefined, lidarReadAtOf(geometry), "wide").learnedVersion).toMatch(/^lidar-back-squat-v\d+$/);
  });

  it("with no floor scan, a lift done on the feet records the scene's reading and does not vote with it; a lying lift still does", () => {
    const base = { scan: null, scene: scene(), pitchDeg: 0, rollDeg: 0, fovDeg: ULTRA_WIDE_FOV_DEG, frames: torsoFrames(ULTRA_WIDE_FOV_DEG), heightIn: null };
    for (const onTheFeet of [{ standsTall: true }, { standsUpright: true }]) {
      const out = lidarFloorScale({ ...base, ...onTheFeet });
      expect(out.reading).toBeNull();
      expect(out.refusedBecause).toBe("scene_read_before_the_athlete_stood_there");
      expect(out.readingIfAdmitted?.anchoredOn).toBe("scene");
      expect(out.readingIfAdmitted?.distanceM).toBe(BENCH_M);
      expect(out.floorRefusedBecause).toBe("no_scan");
    }
    const lying = lidarFloorScale(base);
    expect(lying.reading?.anchoredOn).toBe("scene");
    expect(lying.refusedBecause).toBeNull();
  });

  it("the three bar takes of the day that can say: the depth at the feet sits within 11% of what the OVR needs, the geometry 21 to 35% short", () => {
    // [geometry's distance, depth at the feet, the distance the OVR's range of motion needs]
    const takes = [
      [1.976, 2.816, 2.55], // Back Squat set 1
      [1.875, 2.885, 2.9], // Back Squat set 3
      [2.243, 2.717, 2.84], // Romanian Deadlift set 4
    ];
    for (const [geometryM, feetDepthM, neededM] of takes) {
      expect(Math.abs(feetDepthM / neededM - 1)).toBeLessThan(0.11);
      expect(geometryM / neededM).toBeLessThan(0.8);
    }
  });
});
