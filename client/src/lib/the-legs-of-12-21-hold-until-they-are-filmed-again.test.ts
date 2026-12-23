/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, it, expect } from "vitest";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import fixture from "./__fixtures__/ovr-2026-12-21-export.json";
import legs from "./__fixtures__/legs-on-record-2026-12-21.json";
import truth from "./__fixtures__/ovr-2026-12-21-truth.json";
import { replayCapture, type StoredCapture } from "./capture-replay";

/* THE LEG TAKES OF 2026-12-21 READ THE SAME UNTIL LEGS ARE FILMED AGAIN (Scott, 2026-12-17: "make
 * sure the fixes you did today last ... we've been going in circles").
 *
 * The ten squat and RDL takes of the 12-21 session (build 991, 1x) are pinned at the reps, range
 * and speeds they replay to, with the leg lifts' own settings. A shared rule that moves one reds
 * here: keep the change off the legs, or re-record with the take and the amount named in the
 * commit. Never re-record only to get green. */
type Pin = { reps: number; romCm: number; mean: number; peak: number };
const TAKES = legs.takes as Record<string, Pin>;
const SETTINGS = legs.settings as Record<string, Record<string, number>>;
const captures = fixture as unknown as (StoredCapture & { setId: string })[];
const sets = truth.sets as Record<string, { romCm: number; meanVelocityMps: number; peakVelocityMps: number }>;
const PERCENT = 100;
const off = (read: number, sensor: number) => Math.abs(read / sensor - 1) * PERCENT;

describe("the leg takes of 2026-12-21 read the same until legs are filmed again", () => {
  it.each(Object.entries(TAKES))("%s replays to the reps, range and speeds it read on 12-21", (id, was) => {
    const m = replayCapture(captures.find((c) => c.setId === id)!).metrics!;
    expect({ reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps }, id).toEqual(was);
  });

  it.each(Object.entries(SETTINGS))("%s keeps its own settings", (lift, settings) => {
    expect(FITTED_OVERRIDES[lift as keyof typeof FITTED_OVERRIDES]).toEqual(settings);
  });

  it("the four squat sets filmed alone read within 2% on range, 5% on peak and 13% on mean of the OVR", () => {
    const clean = Object.keys(TAKES).filter((id) => id.includes("back-squat") && !id.endsWith("set-2"));
    expect(clean).toHaveLength(4);
    clean.forEach((id) => {
      expect(off(TAKES[id].romCm, sets[id].romCm), `${id} range`).toBeLessThan(2);
      expect(off(TAKES[id].peak, sets[id].peakVelocityMps), `${id} peak`).toBeLessThan(5);
      expect(off(TAKES[id].mean, sets[id].meanVelocityMps), `${id} mean`).toBeLessThan(13);
    });
    const meanOff = clean.reduce((sum, id) => sum + off(TAKES[id].mean, sets[id].meanVelocityMps), 0) / clean.length;
    // 9.2% before the squat read its mean over the raw travel (7.6% with it).
    expect(meanOff).toBeLessThan(8);
  });
});
