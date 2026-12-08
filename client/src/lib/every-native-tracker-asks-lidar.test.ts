/**
 * EVERY NATIVE TRACKER ASKS FOR THE LIDAR FLOOR SCAN AND RECORDS WHAT IT READ.
 *
 * LiDAR shipped on 2026-11-25 wired into two of the eight iPhone trackers (bar and jump). Scott,
 * 2026-11-29: "wire lidar into the other 6." Rule #5 is the reason this is a scan of the DIRECTORY
 * and never a list: a tracker that simply does not ask for a system looks identical, in every
 * export, to a phone that has no LiDAR. A ninth native tracker is covered the day it is written.
 *
 * What is held:
 *   1. every native (av-) tracker dialog passes `lidarFloorScan: true` when it starts recording;
 *   2. every one of them builds the ruler (the shared witness, or the ruler function the bar and
 *      jump dialogs call directly) and writes a `lidarFloor` block;
 *   3. the shared witness returns no vote and a stated reason with no scan, and a vote plus the
 *      ratio to every other ruler with one. It never throws and never withholds (Rule #1).
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { lidarFloorWitness } from "./lidar-floor-witness";
import { LIDAR_FLOOR_RULER_UNCERTAINTY } from "./lidar-floor-ruler";
import type { PoseFrame } from "./native-av-preview";

const COMPONENTS = join(__dirname, "..", "components");
const NATIVE_TRACKERS_AT_LEAST = 8;
const FRAME_W = 720;
const FRAME_H = 1280;
const FRAMES = 12;
const ANKLE_CONFIDENCE = 0.9;
const ANKLE_X = 0.5;
/** Vision's y runs bottom-up: 0.2 is low in the picture, where feet on a floor are. */
const ANKLE_Y_VISION = 0.2;
const HEIGHT_IN = 75;
const HEIGHT_RULER_SCALE = 0.004;
const THREE_DECIMALS = 3;
const SCAN = { cameraHeightM: 1.0, floorShare: 0.3, spreadM: 0.01, frames: 8 };
const ULTRA_WIDE = "720x1280 fov 106deg";

/** Block comments that start their own line, then `//` to end of line where the slashes are not
 *  inside a string. A non-greedy block match across a whole file pairs an opener inside a string
 *  with a closer thousands of lines away, so the strip is line-aware. */
function stripComments(src: string): string {
  const out: string[] = [];
  let inBlock = false;
  for (const line of src.split("\n")) {
    const trimmed = line.trimStart();
    if (inBlock) {
      if (trimmed.includes("*/")) inBlock = false;
      continue;
    }
    if (trimmed.startsWith("/*") || trimmed.startsWith("{/*")) {
      if (!trimmed.includes("*/")) inBlock = true;
      continue;
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
    const at = line.indexOf(" //");
    out.push(at >= 0 && (line.slice(0, at).split('"').length - 1) % 2 === 0 ? line.slice(0, at) : line);
  }
  return out.join("\n");
}

const nativeTrackers = readdirSync(COMPONENTS)
  .filter((f) => /^av-.*tracker-dialog\.tsx$/.test(f))
  .map((file) => ({ file, code: stripComments(readFileSync(join(COMPONENTS, file), "utf8")) }));

function standingFrames(): PoseFrame[] {
  return Array.from({ length: FRAMES }, (_, i) => ({
    frameIndex: i,
    timestamp: i,
    tracked: true,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    joints: [
      { name: "leftAnkle", x: ANKLE_X, y: ANKLE_Y_VISION, confidence: ANKLE_CONFIDENCE },
      { name: "rightAnkle", x: ANKLE_X, y: ANKLE_Y_VISION, confidence: ANKLE_CONFIDENCE },
    ],
  })) as unknown as PoseFrame[];
}

describe("every native tracker carries the LiDAR floor ruler", () => {
  it("finds the native trackers from the directory", () => {
    expect(nativeTrackers.length).toBeGreaterThanOrEqual(NATIVE_TRACKERS_AT_LEAST);
  });

  it.each(nativeTrackers)("$file asks for the floor scan when it starts recording", ({ code }) => {
    const starts = code.match(/startRecording\(\{[^}]*\}\)/g) ?? [];
    expect(starts.length).toBeGreaterThan(0);
    starts.forEach((call) => expect(call).toContain("lidarFloorScan: true"));
  });

  it.each(nativeTrackers)("$file builds the ruler and writes a lidarFloor block", ({ code }) => {
    expect(/lidarFloorWitness\(|lidarFloorScale\(/.test(code)).toBe(true);
    expect(/lidarFloor\b\s*([:,}]|=\s*\{)/.test(code)).toBe(true);
  });

  it("the comment strip is what makes the scan honest", () => {
    const commented = stripComments('// startRecording({ lidarFloorScan: true })\nstartRecording({ a: 1 });');
    expect(commented).not.toContain("lidarFloorScan");
  });
});

describe("the shared LiDAR witness", () => {
  it("has no vote and says why when there was no scan", () => {
    const w = lidarFloorWitness({ recording: {}, activeFormat: ULTRA_WIDE, frames: standingFrames(), heightIn: HEIGHT_IN });
    expect(w.estimate).toBeNull();
    const rec = w.record([{ source: "height", scale: HEIGHT_RULER_SCALE }]);
    expect(rec.refusedBecause).toBe("no_scan");
    expect(rec.scale).toBeNull();
    expect(rec.ratioTo).toEqual({});
  });

  it("carries the phone's own reason for having no scan", () => {
    const w = lidarFloorWitness({
      recording: { lidarFloorUnavailableBecause: "no LiDAR on this phone" },
      activeFormat: ULTRA_WIDE,
      frames: standingFrames(),
      heightIn: HEIGHT_IN,
    });
    expect(w.record().unavailableBecause).toBe("no LiDAR on this phone");
  });

  it("votes at the LiDAR uncertainty and reports every other ruler over its own scale", () => {
    const w = lidarFloorWitness({
      recording: { lidarFloor: SCAN, cameraPitchDeg: 0, cameraRollDeg: 0 },
      activeFormat: ULTRA_WIDE,
      frames: standingFrames(),
      heightIn: HEIGHT_IN,
    });
    expect(w.estimate).not.toBeNull();
    expect(w.estimate?.source).toBe("lidar");
    expect(w.estimate?.uncertaintyFraction).toBe(LIDAR_FLOOR_RULER_UNCERTAINTY);
    const rec = w.record([
      { source: "height", scale: HEIGHT_RULER_SCALE },
      { source: "lidar", scale: 1 },
      { source: "shoulder_width", scale: null },
    ]);
    expect(rec.refusedBecause).toBeNull();
    expect(rec.scan).toEqual(SCAN);
    expect(Object.keys(rec.ratioTo)).toEqual(["height"]);
    expect(rec.ratioTo.height).toBeCloseTo(HEIGHT_RULER_SCALE / (w.estimate?.scale ?? 1), THREE_DECIMALS);
  });

  it("refuses with a reason, never a number, when the lens angle is unknown", () => {
    const w = lidarFloorWitness({
      recording: { lidarFloor: SCAN, cameraPitchDeg: 0, cameraRollDeg: 0 },
      activeFormat: null,
      frames: standingFrames(),
      heightIn: HEIGHT_IN,
    });
    expect(w.estimate).toBeNull();
    expect(w.record().refusedBecause).toBe("no_field_of_view");
  });
});
