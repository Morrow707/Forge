import { describe, it, expect } from "vitest";
import { summarizeJumpSet, type JumpSegmentationEvent } from "./jump-tracking";
import type { TrackedPoint } from "./bar-tracking";

/**
 * THE STANDING BASELINE FOLLOWS DRIFT AT ONE RATE, WHATEVER THE SAMPLE RATE (2026-11-30).
 * At 60Hz a takeoff rises under one trigger per sample, so the baseline used to follow the jump
 * into the air: no takeoff, and three jumps came back as one best-effort rep. The same three
 * jumps are counted at every rate, and a slow one-sample shift is still followed.
 */
const MS_PER_SECOND = 1000;
const G = 9.81;
const HALF = 0.5;
const TWO = 2;
const GROUND_SECONDS = 1;
const JUMP_M = 0.4;
const JUMP_CM = 40;
const HEIGHT_TOLERANCE_CM = 6;
const JUMPS = 3;
const ATHLETE_HEIGHT_IN = 70;
const SLOW_RATE = 15;
const PHONE_RATE = 30;
const FAST_RATE = 120;
const FASTEST_RATE = FAST_RATE * TWO;
const SAMPLE_RATES = [SLOW_RATE, PHONE_RATE, PHONE_RATE * TWO, FAST_RATE, FASTEST_RATE];
const FLAT_NET_RISE_TOLERANCE_CM = 1;
const PEAK_TOLERANCE_CM = 1.5;
/** A heel raise or a plate under the feet: past the takeoff trigger, far short of a jump. */
const STANCE_CASES = [
  { fps: PHONE_RATE, standM: 0.07 },
  { fps: FAST_RATE, standM: 0.04 },
];
/** A change of stance: under the takeoff trigger, over the 120Hz per-sample allowance. */
const SHIFT_M = 0.03;

function trace(fps: number, standM = 0): TrackedPoint[] {
  const ground = Array.from({ length: Math.round(GROUND_SECONDS * fps) }, () => standM);
  const v0 = Math.sqrt(TWO * G * JUMP_M);
  const flightFrames = Math.round(((TWO * v0) / G) * fps);
  const flight = Array.from({ length: flightFrames }, (_, i) => standM + (v0 * i) / fps - (HALF * G * i * i) / (fps * fps));
  const heights = [
    ...Array.from({ length: Math.round(GROUND_SECONDS * fps) }, () => 0),
    ...Array.from({ length: JUMPS }, () => [...ground, ...flight]).flat(),
    ...ground,
  ];
  return heights.map((h, i) => ({ t: (i * MS_PER_SECOND) / fps, x: 0, y: -h, z: 0, confidence: 1 }));
}

function run(points: TrackedPoint[]) {
  const events: JumpSegmentationEvent[] = [];
  const set = summarizeJumpSet(points, ATHLETE_HEIGHT_IN, undefined, null, undefined, events, {});
  return { set, events };
}

describe("a takeoff is seen at any sample rate", () => {
  it.each(SAMPLE_RATES)("counts three jumps of 40cm sampled at %iHz", (fps) => {
    const { set, events } = run(trace(fps));
    expect(set).not.toBeNull();
    expect(set!.bestEffort).toBeFalsy();
    expect(set!.repBreakdown).toHaveLength(JUMPS);
    expect(events.filter((e) => e.kind === "takeoff")).toHaveLength(JUMPS);
    expect(set!.repBreakdown.every((rep) => Math.abs(rep.jumpHeightCm - JUMP_CM) < HEIGHT_TOLERANCE_CM)).toBe(true);
  });

  it("still follows a small change of stance at a fast sample rate", () => {
    // The athlete stands, then stands 3cm higher (a shoe, a plate) and jumps from there.
    const { set } = run(trace(FAST_RATE, SHIFT_M));
    expect(set!.repBreakdown).toHaveLength(JUMPS);
    expect(set!.repBreakdown.every((rep) => Math.abs(rep.jumpHeightCm - JUMP_CM) < HEIGHT_TOLERANCE_CM)).toBe(true);
  });

  it("reads a flat jump as landing where it took off at the fastest rate", () => {
    // Without the held-still rule the baseline is left behind after the first landing and every
    // later jump reads a net rise of about 3cm on flat ground.
    const { set } = run(trace(FASTEST_RATE));
    expect(set!.repBreakdown).toHaveLength(JUMPS);
    expect(set!.repBreakdown.every((rep) => Math.abs(rep.netRiseCm) < FLAT_NET_RISE_TOLERANCE_CM)).toBe(true);
    expect(set!.repBreakdown.every((rep) => Math.abs(rep.peakHeightCm - JUMP_CM) < PEAK_TOLERANCE_CM)).toBe(true);
  });

  it.each(STANCE_CASES)("a stance that rises $standM m and holds is not a takeoff at $fps Hz", ({ fps, standM }) => {
    // Left airborne, the first real jump lands inside the false flight and is declined.
    const { set, events } = run(trace(fps, standM));
    expect(events.filter((e) => e.kind === "stance_shift")).toHaveLength(1);
    expect(events.some((e) => e.kind === "flight_too_long")).toBe(false);
    expect(set!.repBreakdown).toHaveLength(JUMPS);
    expect(set!.repBreakdown.every((rep) => rep.admittedDespite == null)).toBe(true);
  });
});
