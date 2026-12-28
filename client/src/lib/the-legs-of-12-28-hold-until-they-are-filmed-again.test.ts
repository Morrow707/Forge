/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, it, expect } from "vitest";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import fixture from "./__fixtures__/ovr-2026-12-28-export.json";
import legs from "./__fixtures__/legs-on-record-2026-12-28.json";
import truth from "./__fixtures__/ovr-2026-12-28-truth.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { asFilmedX1000, errorPctFor } from "./ledger-replay";

/* THE LEG TAKES OF 2026-12-28 READ THE SAME UNTIL LEGS ARE FILMED AGAIN (round forty-six, build
 * 1016, 1x; four sets each of Back Squat 135x5 and Romanian Deadlift 135x8).
 *
 * Two things are held. The TRACE: each take replays to the reps, range and speeds it saved, at
 * the scale it shipped with (which was wrong: LiDAR led from a distance that read 1.9 to 4.2m
 * where the athlete stood about 2.8m away). And the SCALE through today's rules: each take's
 * accuracy-ledger row, where a scene read before the athlete stood there no longer votes and a
 * thin floor scan gives way to LiDAR's own depth at the feet. A shared rule that moves either
 * reds here: keep the change off the legs, or re-record with the take and the amount named. */
type Pin = { reps: number; romCm: number; mean: number; peak: number };
const TAKES = legs.takes as Record<string, Pin>;
const SETTINGS = legs.settings as Record<string, Record<string, number> | undefined>;
const captures = fixture as unknown as (StoredCapture & { setId: string })[];
const sets = truth.sets as Record<string, { romCm: number; meanVelocityMps: number; peakVelocityMps: number }>;
const rows = ACCURACY_LEDGER.filter((r) => r.date === "2026-12-28");
const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;

describe("the leg takes of 2026-12-28 read the same until legs are filmed again", () => {
  it.each(Object.entries(TAKES))("%s replays to the reps, range and speeds it saved", (id, was) => {
    const m = replayCapture(captures.find((c) => c.setId === id)!).metrics!;
    expect({ reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps }, id).toEqual(was);
  });

  it.each(Object.entries(SETTINGS))("%s keeps its own settings", (lift, settings) => {
    expect(FITTED_OVERRIDES[lift as keyof typeof FITTED_OVERRIDES]).toEqual(settings);
  });

  it("every squat and RDL take counted every rep", () => {
    for (const [id, was] of Object.entries(TAKES)) expect(was.reps, id).toBe(id.includes("back-squat") ? 5 : 8);
  });

  it("each of the eight has a ledger row that replays to the scale the phone shipped", () => {
    expect(rows.map((r) => r.id).sort()).toEqual(Object.keys(TAKES).sort());
    for (const r of rows) {
      expect(asFilmedX1000(r) / r.shippedScaleX1000, r.id).toBeCloseTo(1, 4);
      expect(r.reportedRomCm, r.id).toBe(TAKES[r.id].romCm);
      expect(r.sensorRomCm, r.id).toBe(sets[r.id].romCm);
    }
  });

  it("as filmed the squat's range sat 16.4% from the OVR on average; through today's LiDAR rules, inside 5% on every set and 3% on average", () => {
    const squats = rows.filter((r) => r.exercise === "Back Squat");
    expect(squats).toHaveLength(4);
    expect(mean(squats.map((r) => Math.abs(r.reportedRomCm / r.sensorRomCm - 1) * 100))).toBeGreaterThan(16);
    for (const r of squats) expect(Math.abs(errorPctFor(r)), r.id).toBeLessThan(5);
    expect(mean(squats.map((r) => Math.abs(errorPctFor(r))))).toBeLessThan(3);
  });

  it("the RDL's range moves from 12.8% to 10.4% on average: its scatter is in the trace, not only the scale", () => {
    const rdls = rows.filter((r) => r.exercise === "Romanian Deadlift");
    expect(rdls).toHaveLength(4);
    const asFilmed = mean(rdls.map((r) => Math.abs(r.reportedRomCm / r.sensorRomCm - 1) * 100));
    const today = mean(rdls.map((r) => Math.abs(errorPctFor(r))));
    expect(asFilmed).toBeGreaterThan(12.5);
    expect(today).toBeLessThan(10.5);
    // The same bar travelled 109 to 139 picture units a rep between sets filmed from one spot,
    // against an OVR range that moved by 2%: no scale closes that.
    const travel = rdls.map((r) => r.reportedRomCm / r.shippedScaleX1000);
    expect(Math.max(...travel) / Math.min(...travel)).toBeGreaterThan(1.2);
  });

  it("the rows record which LiDAR reading each take had: five scenes, three thin scans moved to the depth at the feet", () => {
    expect(rows.filter((r) => r.lidarSceneReadOnTheFeet).map((r) => r.id).sort()).toEqual([
      "2026-12-28-back-squat-set-2",
      "2026-12-28-back-squat-set-4",
      "2026-12-28-romanian-deadlift-set-1",
      "2026-12-28-romanian-deadlift-set-2",
      "2026-12-28-romanian-deadlift-set-3",
    ].sort());
    expect(rows.filter((r) => r.lidarFeetDepthOverDistance != null).map((r) => r.id).sort()).toEqual([
      "2026-12-28-back-squat-set-1",
      "2026-12-28-back-squat-set-3",
      "2026-12-28-romanian-deadlift-set-4",
    ]);
  });
});
