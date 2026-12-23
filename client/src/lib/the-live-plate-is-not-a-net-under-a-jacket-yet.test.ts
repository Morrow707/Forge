/* eslint-disable ts-patterns/no-magic-numbers -- a test's own measured figures */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import fixture from "./__fixtures__/ovr-2026-12-22-export.json";
import truth from "./__fixtures__/ovr-2026-12-22-truth.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { livePlateTrackRecord } from "./plate-ruler-read";
import { PLATE_TRACK_MIN_SHARE } from "./bar-tracking";
import { trackingDiagnosticsSchema } from "@shared/schema";

/* THE PHONE'S LIVE PLATE TRACK IS NOT A NET UNDER A JACKET YET. MEASURED, NOT BUILT.
 *
 * Scott, 2026-12-22, after the jacket bench sets read 46% and 36% short on build 1000: "I'll wear
 * a jacket again on Friday to start, how do we start at 3.5% and not jump to 40% again". The fix
 * of that day (548dd36d) gives the saved-clip plate reader its time and lets the plate set the
 * size of the hands' reps. The hole it leaves: the clip reader returns nothing AND the wrists are
 * weak. The one other plate source on the phone is the live detector's plate, carried on every
 * trace point as `py`. This file holds what the ten bench takes on record say about it:
 *
 *   - Where the phone reported the plate on most of the trace it reads a believable set: 12-18
 *     sets 1, 2, 3, 5 at +5.6, +1.1, +4.4, +2.1% of the OVR's range (7, 8, 7, 7 reps), 12-22
 *     set 3 at +15.6% (8 reps) where the hands read -7.4%.
 *   - Under the jacket it is not there: set 1 carries it on 43 of 457 trace points. The phone
 *     reports NO plate on a frame where overwatch called the body unsure while a lock is held
 *     (AvBodyTrackingPlugin.swift: "if trackingRequest != nil { return nil }"), and it called the
 *     body unsure on 416 of 1,028 frames of that take. Set 4, in a shirt: 667 of 958 frames
 *     unsure, the plate on 30 of 649 points. Set 3: 4 of 989 unsure, the plate on 556 of 586.
 *
 * So no rule shipped. What shipped is the record (`calibration.livePlateTrack`): how much of the
 * trace carried the live plate and what the set reads from it, on every bar take, because the
 * stored trace loses it whenever the clip's plate reading replaces the trace (12-22 sets 2, 5).
 *
 * The day the phone reports the plate on body-unsure frames, the Swift premise case below goes
 * red: measure the jacket takes again and build the net then. */
type Stored = StoredCapture & { setId: string; trackingDiagnostics: { recording: { overwatch: { framesJudged: number; framesBodySuspect: number } } } };
const captures = Object.values(fixture as unknown as Record<string, Stored>);
const take = (id: string) => captures.find((c) => c.setId === id)!;
const ovrRomCm = (id: string) => (truth as unknown as { sets: Record<string, { romCm: number }> }).sets[id].romCm;

/** The set read from the live plate alone: its centre moved onto the bar by the usual offset. */
function fromLivePlate(c: Stored) {
  const tr = c.barPathTrace;
  const withPlate = tr.filter((p) => p.py != null);
  const share = withPlate.length / tr.length;
  if (share < PLATE_TRACK_MIN_SHARE) return { share, withPlate: withPlate.length, points: tr.length, metrics: null };
  const offsets = tr.filter((p) => p.s === "b" && p.py != null).map((p) => p.y - (p.py as number)).sort((a, b) => a - b);
  const offset = offsets[Math.floor(offsets.length / 2)] ?? 0;
  const plateOnly = { ...c, barPathTrace: withPlate.map((p) => ({ t: p.t, x: p.x, y: (p.py as number) + offset, c: p.c, s: "e" as const })) };
  return { share, withPlate: withPlate.length, points: tr.length, metrics: replayCapture(plateOnly as StoredCapture).metrics };
}

describe("the live plate track on the 12-22 bench takes", () => {
  it("is missing under the jacket: 43 of 457 trace points on set 1, so no set can be read from it", () => {
    const read = fromLivePlate(take("2026-12-22-bench-set-1"));
    expect([read.withPlate, read.points]).toEqual([43, 457]);
    expect(read.metrics).toBeNull();
    const record = livePlateTrackRecord({ points: read.points, withPlate: read.withPlate, metrics: read.metrics });
    expect(record).toEqual({ points: 457, withPlate: 43, share: 0.094, reading: null, unavailableBecause: "the phone reported the plate on too few frames to read a set from it" });
  });

  it("goes quiet where overwatch called the body unsure, jacket or not", () => {
    const row = (id: string) => {
      const c = take(id);
      const o = c.trackingDiagnostics.recording.overwatch;
      return { unsure: o.framesBodySuspect / o.framesJudged, plate: fromLivePlate(c).share };
    };
    const jacket = row("2026-12-22-bench-set-1");
    const shirtUnsure = row("2026-12-22-bench-set-4");
    const shirtSure = row("2026-12-22-bench-set-3");
    expect(jacket.unsure).toBeGreaterThan(0.4);
    expect(jacket.plate).toBeLessThan(0.1);
    expect(shirtUnsure.unsure).toBeGreaterThan(0.6);
    expect(shirtUnsure.plate).toBeLessThan(0.1);
    expect(shirtSure.unsure).toBeLessThan(0.01);
    expect(shirtSure.plate).toBeGreaterThan(0.9);
  });

  it("where it is there (set 3) it counts 8 of 8 but reads the range well over the OVR, so it may not lead", () => {
    const id = "2026-12-22-bench-set-3";
    const read = fromLivePlate(take(id));
    expect(read.metrics?.repBreakdown.length).toBe(8);
    const miss = (read.metrics!.romCm as number) / ovrRomCm(id) - 1;
    expect(miss).toBeGreaterThan(0.1);
    expect(miss).toBeLessThan(0.2);
    // The hands as filmed on the same take were nearer.
    expect(Math.abs((replayCapture(take(id)).metrics!.romCm as number) / ovrRomCm(id) - 1)).toBeLessThan(0.08);
  });
});

describe("the live plate track's record", () => {
  it("says how much of the trace carried the plate and what the set reads from it", () => {
    const metrics = { repBreakdown: new Array(8).fill({}), romCm: 43.84, meanVelocityMps: 0.871, peakVelocityMps: 1.224 };
    expect(livePlateTrackRecord({ points: 586, withPlate: 556, metrics })).toEqual({
      points: 586,
      withPlate: 556,
      share: 0.949,
      reading: { reps: 8, romCm: 43.84, meanVelocityMps: 0.871, peakVelocityMps: 1.224 },
      unavailableBecause: null,
    });
    expect(livePlateTrackRecord({ points: 329, withPlate: 0, metrics: null }).unavailableBecause).toBe("the phone reported no plate on this take");
    expect(livePlateTrackRecord({ points: 0, withPlate: 0, metrics: null }).share).toBeNull();
  });

  it("survives the save (a zod object strips what it does not declare, silently)", () => {
    const base = take("2026-12-22-bench-set-3").trackingDiagnostics as unknown as { calibration: Record<string, unknown> };
    const record = livePlateTrackRecord({ points: 586, withPlate: 556, metrics: { repBreakdown: new Array(8).fill({}), romCm: 43.8, meanVelocityMps: 0.87, peakVelocityMps: 1.22 } });
    const parsed = trackingDiagnosticsSchema.parse({ ...base, calibration: { ...base.calibration, livePlateTrack: record } }) as { calibration: { livePlateTrack: unknown } };
    expect(parsed.calibration.livePlateTrack).toEqual(record);
  });
});

describe("the bar tracker and the phone", () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("the bar tracker records the live plate's reading and nothing reads it back to decide a set", () => {
    const dialog = strip(readFileSync(resolve(__dirname, "../components/av-bar-tracker-dialog.tsx"), "utf8"));
    expect(dialog).toMatch(/calibrationDiagnostics\.livePlateTrack = livePlateTrackRecord\(/);
    expect(dialog.match(/livePlateTrack\b/g)!.length).toBe(2); // its type and its one write
  });

  it("PREMISE CHANGED 2026-12-22: the phone now reports a held lock's box on a body-unsure frame, so the net is to be measured again", () => {
    // Every number in this file is from build 1000, where the phone returned no plate on those
    // frames. Scott approved the change the same day; the first jacket bench filmed on a build
    // with it is what says whether the live plate can be the net. Until that take is on record
    // no rule may read `livePlateTrack` to decide a set (the case above).
    const swift = strip(readFileSync(resolve(__dirname, "../../../ios/App/App/AvBodyTrackingPlugin.swift"), "utf8"));
    expect(swift).not.toMatch(/if bodySuspectThisFrame \{\s*if trackingRequest != nil \{ return nil \}/);
    expect(swift).toMatch(/if bodySuspectThisFrame \{\s*if let request = trackingRequest \{/);
    expect(swift).toMatch(/return \(unjudgedBox, seen\.confidence, false\)/);
  });

});
