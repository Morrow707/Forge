import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HEAD_HEIGHT_ERROR_M, lidarFloorScale, type LidarFloorScan } from "./lidar-floor-ruler";
import type { PoseFrame } from "./native-av-preview";

/**
 * NO FEET IN THE PICTURE, ANY TRACKER (2026-11-30). The head anchor was wired into the bar and the
 * jump; Scott asked for the other six. Every native tracker that asks LiDAR now says the athlete
 * stands upright (or names the posture that decides it), so the head can give the distance when
 * the feet are out of frame. Discovered from the dialog directory, never a list.
 */
const DIALOGS = join(__dirname, "../components");
const COMMENT_STARTS = ["//", "*", "/*"];
const code = (file: string) =>
  readFileSync(join(DIALOGS, file), "utf8")
    .split("\n")
    .filter((line) => !COMMENT_STARTS.some((start) => line.trimStart().startsWith(start)))
    .join("\n");

/** The text of each call's own argument list, bounded by its matching parenthesis. */
function callsOf(src: string, name: string): string[] {
  const starts = src.split(`${name}(`).slice(1);
  return starts.map((rest) => {
    const closeAt = [...rest].reduce(
      (state, ch, i) => (state.end >= 0 ? state : ch === "(" ? { ...state, depth: state.depth + 1 } : ch === ")" ? (state.depth === 0 ? { ...state, end: i } : { ...state, depth: state.depth - 1 }) : state),
      { depth: 0, end: -1 },
    ).end;
    return rest.slice(0, closeAt);
  });
}

const askers = readdirSync(DIALOGS)
  .filter((f) => f.startsWith("av-") && f.endsWith("tracker-dialog.tsx"))
  .map((file) => ({ file, calls: [...callsOf(code(file), "lidarFloorWitness"), ...callsOf(code(file), "lidarFloorScale")] }))
  .filter((d) => d.calls.length > 0);

const NATIVE_TRACKERS = 8;

describe("every native tracker lets the head stand in for feet it cannot see", () => {
  it("finds all eight trackers that ask LiDAR", () => {
    expect(askers).toHaveLength(NATIVE_TRACKERS);
  });

  it.each(askers)("$file passes standsUpright and the athlete's height on every LiDAR call", ({ calls }) => {
    calls.forEach((call) => {
      expect(call).toContain("standsUpright");
      expect(call).toContain("heightIn");
      expect(call).not.toContain("heightIn: null");
    });
  });
});

describe("a looser stance widens what the head anchor claims", () => {
  const FRAME_W = 1080;
  const FRAME_H = 1920;
  const FRAMES = 12;
  const NOSE_UP_OF_CENTRE_PX = 300;
  const scan: LidarFloorScan = { cameraHeightM: 1, floorShare: 0.4, spreadM: 0.01, frames: 8 };
  const HEIGHT_IN = 70;
  const FOV_DEG = 70;
  const nose: PoseFrame[] = Array.from({ length: FRAMES }, (_, i) => ({
    frameIndex: i,
    timestamp: i,
    tracked: true,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    joints: [{ name: "nose", x: 0.5, y: 0.5 + NOSE_UP_OF_CENTRE_PX / FRAME_H, confidence: 0.9 }],
  })) as unknown as PoseFrame[];
  const read = (headHeightErrorM: number) =>
    lidarFloorScale({ scan, pitchDeg: 0, rollDeg: 0, fovDeg: FOV_DEG, frames: nose, heightIn: HEIGHT_IN, standsUpright: true, headHeightErrorM }).reading!;

  it("upright is tighter than an athletic stance, which is tighter than a hard lean, at one distance", () => {
    const [upright, stance, lean] = [HEAD_HEIGHT_ERROR_M.upright, HEAD_HEIGHT_ERROR_M.athleticStance, HEAD_HEIGHT_ERROR_M.leaning].map(read);
    expect(upright.anchoredOn).toBe("head");
    expect(stance.distanceM).toBe(upright.distanceM);
    expect(stance.uncertaintyFraction).toBeGreaterThan(upright.uncertaintyFraction);
    expect(lean.uncertaintyFraction).toBeGreaterThan(stance.uncertaintyFraction);
  });
});
