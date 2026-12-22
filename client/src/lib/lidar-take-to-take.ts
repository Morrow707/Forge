/**
 * THE FLOOR SCAN, HELD AGAINST THE TAKE BEFORE IT (2026-12-22).
 *
 * Build 1000 added a second look at the floor on "a later take of one open camera". On the first
 * day it was filmed on, it fired on none of 20 takes, and the reason is in how a set is filmed:
 * every set opens its own camera, so every take is the FIRST take of its camera and already gets a
 * fresh floor scan. There is never a cached scan to look again beside. The second look is
 * redundant by construction, and the record now says so in words instead of being absent.
 *
 * What that leaves is the check the second look was built for, for free: two takes filmed minutes
 * apart each scanned the floor on their own. This remembers the last scan for as long as the app
 * stays open and records, on the next take, how far its lens height sits from the one before
 * (on the 20 takes of 2026-12-22 it read 1.184m to 1.274m). It cannot know whether the phone was
 * moved between takes, so it states the two heights and the time between them and judges nothing.
 * Recorded only: no take's number reads it.
 */
export type PreviousTakeFloor = {
  cameraHeightM: number;
  secondsAgo: number;
  /** This take's lens height over the previous take's: 1 when the two scans agree. */
  lensHeightOverPrevious: number;
};

type Scan = { cameraHeightM: number; atMs: number };

let latest: Scan | null = null;
let beforeLatest: Scan | null = null;

const MS_PER_SECOND = 1000;
const THOUSANDTHS = 1000;

/** Call once a take with its own scan; asking again with the same scan gives the same answer. */
export function floorScanAgainstPreviousTake(cameraHeightM: number | null | undefined, nowMs: number = Date.now()): PreviousTakeFloor | null {
  if (cameraHeightM == null || !(cameraHeightM > 0)) return null;
  if (!latest || latest.cameraHeightM !== cameraHeightM) {
    beforeLatest = latest;
    latest = { cameraHeightM, atMs: nowMs };
  }
  const previous = beforeLatest;
  if (!previous) return null;
  return {
    cameraHeightM: previous.cameraHeightM,
    secondsAgo: Math.round((latest.atMs - previous.atMs) / MS_PER_SECOND),
    lensHeightOverPrevious: Math.round((cameraHeightM / previous.cameraHeightM) * THOUSANDTHS) / THOUSANDTHS,
  };
}

/** What the record says when this take was the first scan of its camera, so no second look ran. */
export const FIRST_SCAN_OF_THIS_CAMERA = "first_scan_of_this_camera";

export function forgetFloorScansForTest(): void {
  latest = null;
  beforeLatest = null;
}
