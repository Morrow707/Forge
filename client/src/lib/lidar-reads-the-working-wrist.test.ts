/**
 * A ONE-ARM LIFT CARRIES THE LIDAR RULER TO THE WORKING WRIST, NOT THE AVERAGE OF BOTH
 * (round thirty-one, 2026-12-01).
 *
 * The single-arm row's LiDAR reading was carried from the feet to the AVERAGE depth of both
 * wrists, so the hand braced on the bench pulled the hands' distance toward the bench: the 3D
 * ratio read 0.80 and 0.68 where the sensor needs the working hand at 1.28 and 1.17 times the
 * feet's distance, and with LiDAR leading both sides read 33-40% low. Round eleven fixed the same
 * midpoint in the trace (workingHandForUnilateral); this pins it in the ruler.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lidarFloorScale, wristsToMeasure, type LidarFloorScan } from "./lidar-floor-ruler";
import type { PoseFrame } from "./native-av-preview";

const FRAME_W = 720;
const FRAME_H = 1280;
const FOV_DEG = 106;
const CAMERA_HEIGHT_M = 1.0;
const FEET_M = 2.0;
/** The braced hand on the bench, nearer the lens; the working hand on the far side of the body. */
const BRACED_M = 1.6;
const WORKING_M = 2.5;
const HEIGHT_IN = 75;
const METRES_PER_INCH = 0.0254;
const ANKLE_FRACTION_OF_STATURE = 0.039;
const ANKLE_M = HEIGHT_IN * METRES_PER_INCH * ANKLE_FRACTION_OF_STATURE;
const HALF = 0.5;
const DEGREES_IN_HALF_TURN = 180;
const DEG = Math.PI / DEGREES_IN_HALF_TURN;
const FRAMES = 12;
const FLOOR_SHARE = 0.3;
const FLOOR_SPREAD_M = 0.01;
const SCAN_FRAMES = 8;
const SCAN: LidarFloorScan = { cameraHeightM: CAMERA_HEIGHT_M, floorShare: FLOOR_SHARE, spreadM: FLOOR_SPREAD_M, frames: SCAN_FRAMES };
const FOUR_DECIMALS = 4;
const CENTRE_X = 0.5;
const ANKLE_CONFIDENCE = 0.9;
const BOTH_HANDS = 2;
/** A block comment. Matches "/* note *\/", not "// note". https://regex101.com/?regex=%5C%2F%5C*%5B%5Cs%5CS%5D*%3F%5C*%5C%2F */
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
/** A whole-line // comment. Matches "  // note", not "x = 1; // note". https://regex101.com/?regex=%5E%5Cs*%5C%2F%5C%2F.*%24&flags=gm */
const LINE_COMMENT = /^\s*\/\/.*$/gm;
/** The ruler is handed the trace's working hand. Matches "workingHand: unilateralWorkingHand", not
 *  "workingHand: null". https://regex101.com/?regex=workingHand%3A%5Cs*unilateralWorkingHand */
const PASSES_WORKING_HAND = /workingHand:\s*unilateralWorkingHand/;

/** Feet on the floor at FEET_M, camera level; the LEFT hand braced near, the RIGHT hand working far. */
function oneArmTake(): PoseFrame[] {
  const focal = (Math.max(FRAME_W, FRAME_H) * HALF) / Math.tan(FOV_DEG * DEG * HALF);
  const y = FRAME_H * HALF + (focal * (CAMERA_HEIGHT_M - ANKLE_M)) / FEET_M;
  return Array.from({ length: FRAMES }, (_, i) => ({
    frameIndex: i,
    timestamp: i,
    tracked: true,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    joints: [
      { name: "leftAnkle", x: CENTRE_X, y: 1 - y / FRAME_H, confidence: ANKLE_CONFIDENCE },
      { name: "rightAnkle", x: CENTRE_X, y: 1 - y / FRAME_H, confidence: ANKLE_CONFIDENCE },
    ],
    body3DJoints: [
      { name: "leftAnkle", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: FEET_M },
      { name: "rightAnkle", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: FEET_M },
      { name: "leftWrist", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: BRACED_M },
      { name: "rightWrist", x: 0, y: 0, z: 0, confidence: 1, cx: 0, cy: 0, cz: WORKING_M },
    ],
  })) as unknown as PoseFrame[];
}

const read = (workingHand?: "left" | "right" | null) =>
  lidarFloorScale({
    scan: SCAN,
    pitchDeg: 0,
    rollDeg: 0,
    fovDeg: FOV_DEG,
    frames: oneArmTake(),
    heightIn: HEIGHT_IN,
    measureAt: "wrists",
    workingHand,
  }).reading;

describe("a one-arm lift's LiDAR ruler is carried to the working wrist", () => {
  it("reads the working hand's depth, not the midpoint with the braced hand", () => {
    const working = read("right");
    expect(working?.depthRatioToFeet).toBeCloseTo(WORKING_M / FEET_M, FOUR_DECIMALS);
    expect(working?.handsMeasuredAt).toBe("right");
    // The other side reads the other wrist.
    expect(read("left")?.depthRatioToFeet).toBeCloseTo(BRACED_M / FEET_M, FOUR_DECIMALS);
  });

  it("a two-hand lift still reads both wrists, exactly as before", () => {
    const both = read(null);
    expect(both?.depthRatioToFeet).toBeCloseTo((BRACED_M + WORKING_M) / BOTH_HANDS / FEET_M, FOUR_DECIMALS);
    expect(both?.handsMeasuredAt).toBe("both");
    expect(read(undefined)?.depthRatioToFeet).toBeCloseTo(both?.depthRatioToFeet ?? 0, FOUR_DECIMALS);
  });

  it("names exactly one wrist for a one-arm lift and both otherwise", () => {
    expect(wristsToMeasure("left")).toEqual(["leftWrist"]);
    expect(wristsToMeasure("right")).toEqual(["rightWrist"]);
    expect(wristsToMeasure(null)).toEqual(["leftWrist", "rightWrist"]);
  });

  it("the bar dialog hands LiDAR the trace's own working hand", () => {
    // Comments stripped first: the fix's own comments name the field.
    const raw = readFileSync(join(__dirname, "..", "components", "av-bar-tracker-dialog.tsx"), "utf8");
    const code = raw.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "");
    const call = code.indexOf("lidarFloorScale({");
    const decided = code.indexOf("const unilateralWorkingHand");
    expect(call).toBeGreaterThan(0);
    expect(decided).toBeGreaterThan(0);
    // Decided BEFORE the ruler is read, so the ruler can use it.
    expect(decided).toBeLessThan(call);
    const end = code.indexOf("});", call);
    expect(code.slice(call, end)).toMatch(PASSES_WORKING_HAND);
  });
});
