/* eslint-disable ts-patterns/no-magic-numbers -- lens heights and times from the 2026-12-22 takes */
import { beforeEach, describe, expect, it } from "vitest";
import { FIRST_SCAN_OF_THIS_CAMERA, floorScanAgainstPreviousTake, forgetFloorScansForTest } from "./lidar-take-to-take";
import { sceneRecord } from "./lidar-floor-witness";
import { trackingDiagnosticsSchema } from "@shared/schema";

// 2026-12-22, build 1000: the second floor look fired on none of 20 takes, because every set opens
// its own camera and so every take is the first scan of its camera. The record now says so, and
// each take's own scan is held beside the take before it (1.184m to 1.274m across that day).
describe("each take's floor scan is held beside the take before it", () => {
  beforeEach(forgetFloorScansForTest);

  it("says nothing on the first take, then states the previous height, the time between and the ratio", () => {
    expect(floorScanAgainstPreviousTake(1.224, 1_000_000)).toBeNull();
    expect(floorScanAgainstPreviousTake(1.186, 1_180_000)).toEqual({ cameraHeightM: 1.224, secondsAgo: 180, lensHeightOverPrevious: 0.969 });
    // Asked again for the same take (the record is built more than once): the same answer.
    expect(floorScanAgainstPreviousTake(1.186, 1_190_000)).toEqual({ cameraHeightM: 1.224, secondsAgo: 180, lensHeightOverPrevious: 0.969 });
    expect(floorScanAgainstPreviousTake(1.259, 1_400_000)?.cameraHeightM).toBe(1.186);
  });

  it("a take with no scan leaves the memory alone", () => {
    floorScanAgainstPreviousTake(1.224, 0);
    expect(floorScanAgainstPreviousTake(null, 5_000)).toBeNull();
    expect(floorScanAgainstPreviousTake(0, 6_000)).toBeNull();
    expect(floorScanAgainstPreviousTake(1.2, 60_000)?.cameraHeightM).toBe(1.224);
  });

  it("the record says why no second look ran instead of being absent, and the save keeps both fields", () => {
    floorScanAgainstPreviousTake(1.224, Date.now() - 60_000);
    const record = sceneRecord({}, { cameraHeightM: 1.186 });
    expect(record.recheck).toMatchObject({ scan: null, unavailableBecause: FIRST_SCAN_OF_THIS_CAMERA });
    expect(record.previousTake?.cameraHeightM).toBe(1.224);
    expect(record.previousTake?.lensHeightOverPrevious).toBe(0.969);
    // With no scan at all (no LiDAR on the phone) nothing is claimed.
    expect(sceneRecord({}).recheck).toBeNull();
    expect(sceneRecord({}).previousTake).toBeNull();
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    const lidarFloor = { scan: null, unavailableBecause: null, scale: null, distanceM: null, framesUsed: null, ankleHeightM: null, refusedBecause: null, fovDeg: null, ratioTo: {}, recheck: record.recheck, previousTake: record.previousTake };
    const kept = calibration.partial().parse({ lidarFloor }).lidarFloor as { recheck: unknown; previousTake: unknown };
    expect(kept.recheck).toEqual(record.recheck);
    expect(kept.previousTake).toEqual(record.previousTake);
  });

  it("a second look the phone did make is recorded as before", () => {
    const again = { scan: { cameraHeightM: 1.2, floorShare: 0.5, spreadM: 0.02, frames: 8 }, unavailableBecause: null, lensHeightOverFirst: 0.98, distanceM: 2.4, distanceOverFirst: 0.99, feetSpot: null, sceneGrid: null };
    expect(sceneRecord({ recheck: again }, { cameraHeightM: 1.224 }).recheck?.lensHeightOverFirst).toBe(0.98);
  });
});
