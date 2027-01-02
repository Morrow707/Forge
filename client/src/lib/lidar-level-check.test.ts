import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LEVEL_AGREES_WITHIN_DEG, lidarFloorLevel, lidarLevelCheck } from "./lidar-level-check";
import { sceneRecord } from "./lidar-floor-witness";
import { trackingDiagnosticsSchema } from "@shared/schema";
import type { AvLidarScene } from "./native-av-preview";

/* THE LEVEL CHECK (2027-01-02). Scott: "can lidar not tell depth because lidar can't tell if we're
 * level?" The floor LiDAR's own depth picture shows, held against the phone's level reading. */

const COLS = 24;
const ROWS = 32;
const TAN_ACROSS = 0.53;
const TAN_DOWN = 0.707;
const DEG = Math.PI / 180;

/** A depth picture of a flat floor under a lens at `heightM` tilted down by `pitchDeg`, with a wall
 *  `wallM` ahead, exactly as the phone reports one: z-depth per cell, row by row from the top. */
function pictureOf(heightM: number, pitchDeg: number, wallM: number): AvLidarScene {
  const down = { x: 0, y: Math.cos(pitchDeg * DEG), z: Math.sin(pitchDeg * DEG) };
  const depthsM = Array.from({ length: COLS * ROWS }, (_unused, i) => {
    const u = (((i % COLS) + 0.5) / COLS) * 2 - 1;
    const v = ((Math.floor(i / COLS) + 0.5) / ROWS) * 2 - 1;
    const alongDown = u * TAN_ACROSS * down.x + v * TAN_DOWN * down.y + down.z;
    const floorZ = alongDown > 0 ? heightM / alongDown : Number.POSITIVE_INFINITY;
    return Math.min(floorZ, wallM);
  });
  return { cols: COLS, rows: ROWS, depthsM, tanHalfAcross: TAN_ACROSS, tanHalfDown: TAN_DOWN, frames: 8 };
}

type Take = { exerciseName: string; setNumber: number; trackingDiagnostics: { calibration: { lidarFloor: { sceneGrid: AvLidarScene } }; recording: { cameraPitchDeg: number; cameraRollDeg: number } } };
function takesOf(day: string): Take[] {
  return JSON.parse(readFileSync(resolve(__dirname, `__fixtures__/ovr-2026-12-${day}-export.json`), "utf8"));
}
function checkOf(take: Take) {
  const { calibration, recording } = take.trackingDiagnostics;
  return lidarLevelCheck({ scene: calibration.lidarFloor.sceneGrid, cameraPitchDeg: recording.cameraPitchDeg, cameraRollDeg: recording.cameraRollDeg });
}

describe("the floor LiDAR's own depth picture shows", () => {
  it("recovers the tilt and the lens height of a made-up floor, looking down and looking up", () => {
    const lookingDown = lidarFloorLevel(pictureOf(1.45, 6, 4));
    expect(lookingDown?.pitchDeg).toBeCloseTo(6, 1);
    expect(lookingDown?.lensHeightM).toBeCloseTo(1.45, 2);
    expect(lookingDown?.rollDeg).toBeCloseTo(0, 1);
    const lookingUp = lidarFloorLevel(pictureOf(0.6, -15, 5));
    expect(lookingUp?.pitchDeg).toBeCloseTo(-15, 1);
    expect(lookingUp?.lensHeightM).toBeCloseTo(0.6, 2);
  });

  it("gives the same answer every time for one picture", () => {
    const picture = pictureOf(1.3, 12, 4);
    expect(lidarFloorLevel(picture)).toEqual(lidarFloorLevel(picture));
  });

  it("answers nothing for a picture with no floor in it, or one that is not the size it says", () => {
    const wallOnly = { ...pictureOf(1.45, 6, 4), depthsM: Array.from({ length: COLS * ROWS }, () => 3) };
    expect(lidarFloorLevel(wallOnly)).toBeNull();
    expect(lidarFloorLevel({ ...pictureOf(1.45, 6, 4), cols: COLS + 1 })).toBeNull();
    expect(lidarFloorLevel(null)).toBeNull();
  });
});

describe("the floor against the phone's level reading", () => {
  it("agrees when the sensor says what the floor says, and says so when it does not", () => {
    const picture = pictureOf(1.45, 6, 4);
    expect(lidarLevelCheck({ scene: picture, cameraPitchDeg: 5, cameraRollDeg: 0 })?.agrees).toBe(true);
    const off = lidarLevelCheck({ scene: picture, cameraPitchDeg: -21.4, cameraRollDeg: 0 });
    expect(off?.agrees).toBe(false);
    expect(off?.pitchDifferenceDeg).toBeCloseTo(27.4, 0);
  });

  it("does not judge with no sensor reading, and still reports the floor", () => {
    const check = lidarLevelCheck({ scene: pictureOf(1.45, 6, 4), cameraPitchDeg: undefined, cameraRollDeg: undefined });
    expect(check?.agrees).toBeNull();
    expect(check?.lensHeightM).toBeCloseTo(1.45, 2);
  });

  it("2026-12-22: the sensor and the floor agree on all twenty takes", () => {
    const checks = takesOf("22").map(checkOf);
    expect(checks).toHaveLength(20);
    checks.forEach((check) => {
      expect(check?.floorIsClear).toBe(true);
      expect(check?.agrees).toBe(true);
      expect(Math.abs(check?.pitchDifferenceDeg ?? 99)).toBeLessThan(2.5);
    });
  });

  it("2026-12-28: the sensor reads 15 to 30 degrees off the floor on all twelve takes", () => {
    const checks = takesOf("28").map(checkOf);
    expect(checks).toHaveLength(12);
    checks.forEach((check) => {
      expect(check?.floorIsClear).toBe(true);
      expect(check?.agrees).toBe(false);
      expect(check?.pitchDifferenceDeg ?? 0).toBeGreaterThan(15);
      // The floor puts the lens at tripod height, looking a little down, as the clip shows.
      expect(check?.lensHeightM ?? 0).toBeGreaterThan(1.4);
      expect(check?.pitchDeg ?? 0).toBeGreaterThan(0);
    });
  });

  it("2026-12-29: no take with a clear floor agrees", () => {
    const clear = takesOf("29").map(checkOf).filter((check) => check?.floorIsClear);
    expect(clear.length).toBeGreaterThanOrEqual(19);
    clear.forEach((check) => expect(Math.abs(check?.pitchDifferenceDeg ?? 0)).toBeGreaterThan(LEVEL_AGREES_WITHIN_DEG * 3));
  });
});

describe("the sensor's offset along the screen axis", () => {
  const offsetsOf = (day: string) =>
    takesOf(day)
      .map(checkOf)
      .filter((check) => check?.floorIsClear)
      .map((check) => check?.sensorOffsetAlongScreenAxisG ?? Number.NaN);

  it("is null with no clear floor or no sensor reading", () => {
    const picture = pictureOf(1.45, 6, 4);
    expect(lidarLevelCheck({ scene: picture, cameraPitchDeg: null, cameraRollDeg: null })?.sensorOffsetAlongScreenAxisG).toBeNull();
  });

  it("is about 0 when the sensor says what the floor says", () => {
    const picture = pictureOf(1.45, 6, 4);
    const floor = lidarFloorLevel(picture);
    const check = lidarLevelCheck({ scene: picture, cameraPitchDeg: floor?.pitchDeg, cameraRollDeg: floor?.rollDeg });
    expect(Math.abs(check?.sensorOffsetAlongScreenAxisG ?? 9)).toBeLessThan(0.01);
  });

  it("2026-12-22: under 0.05 g on all twenty takes", () => {
    const offsets = offsetsOf("22");
    expect(offsets).toHaveLength(20);
    offsets.forEach((offset) => expect(Math.abs(offset)).toBeLessThan(0.05));
  });

  it("2026-12-28 and 12-29: one offset of about half a g on 25 of 31 takes, at two camera angles", () => {
    const offsets = [...offsetsOf("28"), ...offsetsOf("29")];
    expect(offsets).toHaveLength(31);
    // Every take is far past a sound reading.
    offsets.forEach((offset) => expect(offset).toBeGreaterThan(0.25));
    const atHalfAG = offsets.filter((offset) => offset >= 0.48 && offset <= 0.54);
    expect(atHalfAG.length).toBe(25);
  });
});

describe("the record", () => {
  it("is on the take's LiDAR block and survives the save", () => {
    const picture = pictureOf(1.45, 6, 4);
    const record = sceneRecord({ sceneGrid: picture }, null, { cameraPitchDeg: -21.4, cameraRollDeg: -0.9 });
    expect(record.levelCheck?.agrees).toBe(false);
    // A whole saved take's record, with the two new fields put on it.
    const saved = takesOf("28")[0].trackingDiagnostics as unknown as { calibration: { lidarFloor: object }; recording: object };
    const parsed = trackingDiagnosticsSchema.parse({
      ...saved,
      calibration: { ...saved.calibration, lidarFloor: { ...saved.calibration.lidarFloor, levelCheck: record.levelCheck } },
      recording: { ...saved.recording, cameraTiltDetail: { gravityZ: 0.36, rawPitchDeg: 5.1 } },
    });
    expect(parsed.calibration?.lidarFloor?.levelCheck).toEqual(record.levelCheck);
    expect(parsed.recording?.cameraTiltDetail).toEqual({ gravityZ: 0.36, rawPitchDeg: 5.1 });
  });

  it("is null on a take with no depth picture", () => {
    expect(sceneRecord({}).levelCheck).toBeNull();
  });
});
