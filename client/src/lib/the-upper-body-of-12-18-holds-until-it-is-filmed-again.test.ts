/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import capturesFixture from "./__fixtures__/ovr-2026-12-18-export.json";
import truthFixture from "./__fixtures__/ovr-2026-12-18-truth.json";
import benchReads from "./__fixtures__/plate-reads-2026-12-18-bench.json";
import upper from "./__fixtures__/upper-body-on-record-2026-12-18.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { plateRulerTrack, type PlateBox, type PlateRead } from "./plate-ruler";
import { FITTED_OVERRIDES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";

/* THE UPPER BODY OF 2026-12-18 HOLDS UNTIL IT IS FILMED AGAIN.
 *
 * Scott, 2026-12-21: "locking those numbers in so when I test tomorrow for upper body ... we are
 * starting at" where the tuning stopped. All twenty upper-body takes of 2026-12-18 are pinned at
 * what today's pipeline reads for them: the five bench sets from the plate's own reading of the
 * stored reads (what the phone reads a bench from, with the bench's plateRulerBias), the five
 * dumbbell presses and the ten single-arm rows from their stored traces. The three lifts' own
 * settings are pinned beside them. A change that moves one goes red here: if it is right,
 * re-record the number and name the take and the amount in the commit. Never re-record only to
 * get green. The legs are pinned in the-legs-hold-until-they-are-filmed-again.test.ts. */
type FixtureSet = { region: { x: number; y: number; side: number }; reads: (number | number[])[][] };
const READS = benchReads as unknown as Record<string, FixtureSet>;
const TAKES = upper.takes as Record<string, { reps: number; romCm: number; mean: number; peak: number }>;
const SETTINGS = upper.settings as Record<string, Record<string, number>>;
const TRUTH = (truthFixture as unknown as { sets: Record<string, { romCm: number; meanVelocityMps: number }> }).sets;
const captures = Object.values(capturesFixture as unknown as Record<string, StoredCapture & { setId: string }>);

function benchTrace(setId: string, exerciseName: string) {
  const set = READS[setId];
  const reads: PlateRead[] = set.reads.map((r) => ({
    t: r[0] as number,
    boxes: (r.slice(1) as number[][]).map((b): PlateBox => ({ x1: b[0], y1: b[1], x2: b[2], y2: b[3], c: b[4] })),
  }));
  const track = plateRulerTrack(reads, { x: set.region.x, y: set.region.y, width: set.region.side, height: set.region.side });
  const bias = cameraTunablesFor(exerciseName).values.plateRulerBias;
  return (track?.points ?? []).map((p) => ({
    t: p.t,
    x: Math.round(p.x * bias * 10000) / 100,
    y: Math.round(p.y * bias * 10000) / 100,
    c: Math.round(p.confidence * 100) / 100,
    s: "e" as const,
  }));
}

function readToday(capture: StoredCapture & { setId: string }) {
  const fromPlate = READS[capture.setId] != null;
  const replay = fromPlate
    ? replayCapture({
        ...capture,
        barPathTrace: benchTrace(capture.setId, capture.exerciseName),
        trackingDiagnostics: { calibration: { movementAxis: { x: 0, y: 1 }, positionScaleCorrection: 1 } },
      } as StoredCapture)
    : replayCapture(capture);
  const m = replay.metrics!;
  return { reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps };
}

describe("the upper-body takes of 2026-12-18 read the same until they are filmed again", () => {
  it("pins all twenty", () => {
    expect(Object.keys(TAKES)).toHaveLength(20);
    expect(captures.map((c) => c.setId).sort()).toEqual(Object.keys(TAKES).sort());
  });

  it.each(Object.entries(TAKES))("%s reads the reps, range and speeds on record", (id, was) => {
    const capture = captures.find((c) => c.setId === id)!;
    expect(readToday(capture), id).toEqual(was);
  });

  it.each(Object.entries(SETTINGS))("%s keeps its own settings", (lift, settings) => {
    expect(FITTED_OVERRIDES[lift as keyof typeof FITTED_OVERRIDES]).toEqual(settings);
  });

  it("starts the bench within 2% of the OVR's range on every one of the five sets, 8 of 8", () => {
    const bench = Object.keys(READS);
    expect(bench).toHaveLength(5);
    bench.forEach((id) => {
      expect(TAKES[id].reps, id).toBe(8);
      expect(Math.abs(TAKES[id].romCm / TRUTH[id].romCm - 1) * 100, id).toBeLessThan(2);
      expect(Math.abs(TAKES[id].mean / TRUTH[id].meanVelocityMps - 1) * 100, id).toBeLessThan(5);
    });
  });
});
