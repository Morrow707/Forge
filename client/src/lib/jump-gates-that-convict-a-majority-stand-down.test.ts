import { describe, it, expect } from "vitest";
import { summarizeJumpSet, type JumpSegmentationEvent } from "./jump-tracking";
import type { TrackedPoint } from "./bar-tracking";

/**
 * RULE #1 ON THE JUMP GATES (2026-11-29). A box set whose rises read under half the typed box
 * (a scale reading half its size, or a box height typed wrong) has every real jump land "short
 * of the box", and the take used to come back as one best-effort rep.
 * When a measurement gate declines more candidates than it passes, the gate stands down: the
 * candidates come back, each flagged. One declined candidate among good reps is still filtered.
 * Every decline records what the trace read for it.
 */
const FPS = 60;
const MS_PER_SECOND = 1000;
const DT_MS = MS_PER_SECOND / FPS;
const G = 9.81;
const HALF = 0.5;
const TWO = 2;
const GROUND_HOLD_FRAMES = 30;
const BOX_HOLD_FRAMES = 20;
const STEP_DOWN_FRAMES = 30;
const BOX_CM = 61;
const BOX_M = 0.61;
/** The ankle's rise above the floor at the top of each jump, metres. */
const PEAK_RISE_M = 0.65;
/** A box height typed at more than twice what the athlete jumped onto. */
const MISTYPED_BOX_CM = 130;
const ATHLETE_HEIGHT_IN = 70;
/** A candidate that settles this far up: not a jump onto a 61cm box. */
const SPIKE_LANDING_M = 0.2;
const REAL_REPS = 3;
const MIN_SPIKE_RISE_CM = 15;
const MAX_SPIKE_RISE_CM = 25;

type Jump = { landingM: number; peakM: number };

function arc(landingM: number, peakM: number): number[] {
  const v0 = Math.sqrt(TWO * G * peakM);
  const seconds = (v0 + Math.sqrt(v0 * v0 - TWO * G * landingM)) / G;
  const frames = Math.round(seconds * FPS);
  const heights = Array.from({ length: frames }, (_, i) => (v0 * i) / FPS - (HALF * G * i * i) / (FPS * FPS));
  return [...heights, landingM];
}

const hold = (h: number, frames: number): number[] => Array.from({ length: frames }, () => h);

/** A controlled step back down to the floor: no flight. */
const stepDown = (from: number): number[] =>
  Array.from({ length: STEP_DOWN_FRAMES }, (_, i) => from - (from * (i + 1)) / STEP_DOWN_FRAMES);

function boxSet(jumps: Jump[]): TrackedPoint[] {
  const heights = [
    ...hold(0, GROUND_HOLD_FRAMES),
    ...jumps.flatMap(({ landingM, peakM }) => [
      ...arc(landingM, peakM),
      ...hold(landingM, BOX_HOLD_FRAMES),
      ...stepDown(landingM),
      ...hold(0, GROUND_HOLD_FRAMES),
    ]),
  ];
  return heights.map((h, i) => ({ t: i * DT_MS, x: 0, y: -h, z: 0, confidence: 1 }));
}

const REAL: Jump = { landingM: BOX_M, peakM: PEAK_RISE_M };
const SPIKE: Jump = { landingM: SPIKE_LANDING_M, peakM: PEAK_RISE_M };

function run(points: TrackedPoint[], boxHeightCm = BOX_CM) {
  const events: JumpSegmentationEvent[] = [];
  const set = summarizeJumpSet(points, ATHLETE_HEIGHT_IN, undefined, null, undefined, events, { usesBox: true, boxHeightCm });
  return { set, events };
}

describe("a jump gate that convicts most of the take stands down", () => {
  it("keeps every jump of a box set whose rises all read short of the typed box, each flagged", () => {
    const { set, events } = run(boxSet([REAL, REAL, REAL]), MISTYPED_BOX_CM);
    expect(set).not.toBeNull();
    expect(set!.repBreakdown).toHaveLength(REAL_REPS);
    expect(set!.repBreakdown.every((rep) => rep.admittedDespite === "short_of_box")).toBe(true);
    expect(set!.repBreakdown.map((rep) => rep.repNumber)).toEqual(Array.from({ length: REAL_REPS }, (_, i) => i + 1));
    expect(set!.bestEffort).toBeFalsy();
    expect(events.filter((e) => e.kind === "short_of_box")).toHaveLength(REAL_REPS);
    expect(events.find((e) => e.kind === "gates_stood_down")?.value).toBe(REAL_REPS);
  });

  it("still filters one short candidate among good reps", () => {
    const { set, events } = run(boxSet([REAL, REAL, SPIKE, REAL]));
    expect(set!.repBreakdown).toHaveLength(REAL_REPS);
    expect(set!.repBreakdown.some((rep) => rep.admittedDespite != null)).toBe(false);
    expect(events.some((e) => e.kind === "gates_stood_down")).toBe(false);
  });

  it("records what a declined candidate measured", () => {
    const { events } = run(boxSet([REAL, REAL, SPIKE, REAL]));
    const declined = events.find((e) => e.kind === "short_of_box");
    expect(declined).toBeDefined();
    expect(declined!.flightSeconds).toBeGreaterThan(0);
    expect(declined!.netRiseCm).toBeGreaterThan(MIN_SPIKE_RISE_CM);
    expect(declined!.netRiseCm).toBeLessThan(MAX_SPIKE_RISE_CM);
    expect(declined!.peakCm).toBeGreaterThan(declined!.netRiseCm!);
  });

  it.each(STUCK_CASES)("keeps every jump when $gate declines all of them, each flagged", ({ gate, stuckSeconds }) => {
    const stuck = stuckJump(stuckSeconds);
    const { set, events } = runFlat([stuck, stuck, stuck]);
    expect(set!.repBreakdown).toHaveLength(REAL_REPS);
    expect(set!.repBreakdown.every((rep) => rep.admittedDespite === gate && rep.bestEffort === true)).toBe(true);
    expect(set!.repBreakdown.every((rep) => rep.jumpHeightCm > MIN_STUCK_HEIGHT_CM)).toBe(true);
    expect(events.filter((e) => e.kind === gate)).toHaveLength(REAL_REPS);
    expect(events.find((e) => e.kind === "gates_stood_down")?.value).toBe(REAL_REPS);
  });

  it.each(STUCK_CASES)("still filters one $gate candidate among good reps", ({ gate, stuckSeconds }) => {
    const { set, events } = runFlat([FLAT_JUMP, FLAT_JUMP, stuckJump(stuckSeconds), FLAT_JUMP]);
    expect(set!.repBreakdown).toHaveLength(REAL_REPS);
    expect(set!.repBreakdown.some((rep) => rep.admittedDespite != null)).toBe(false);
    expect(events.filter((e) => e.kind === gate)).toHaveLength(1);
    expect(events.find((e) => e.kind === gate)!.peakCm).toBeGreaterThan(MIN_STUCK_HEIGHT_CM);
    expect(events.some((e) => e.kind === "gates_stood_down")).toBe(false);
  });
});

/**
 * THE OTHER TWO GATES. A flat jump whose trace sticks in the air (the tracker jittering at height
 * instead of following the fall) reads as a flight too long to be a jump, or, held longer, as a
 * landing that never settles. Sampled at the cadence the phone delivers.
 */
const FLAT_FPS = 30;
const FLAT_DT_MS = MS_PER_SECOND / FLAT_FPS;
const FLAT_GROUND_FRAMES = 30;
const FLAT_PEAK_M = 0.4;
const STUCK_PEAK_M = 0.5;
/** Where the stuck trace sits, and how far it jumps about: more than the settle tolerance. */
const STUCK_BELOW_PEAK_M = 0.1;
const STUCK_JITTER_M = 0.12;
const JITTER_PERIOD_FRAMES = 2;
const MIN_STUCK_HEIGHT_CM = 30;
/** Past the 1.2s flight ceiling; past twice it, where the recovery valve fires. */
const STUCK_CASES = [
  { gate: "flight_too_long" as const, stuckSeconds: 0.9 },
  { gate: "recovery_valve" as const, stuckSeconds: 2.2 },
];

function flatArc(peakM: number): number[] {
  const v0 = Math.sqrt(TWO * G * peakM);
  const frames = Math.round(((TWO * v0) / G) * FLAT_FPS);
  return Array.from({ length: frames }, (_, i) => (v0 * i) / FLAT_FPS - (HALF * G * i * i) / (FLAT_FPS * FLAT_FPS));
}

const FLAT_JUMP = flatArc(FLAT_PEAK_M);

function stuckJump(stuckSeconds: number): number[] {
  const flight = flatArc(STUCK_PEAK_M);
  const half = Math.floor(flight.length / TWO);
  const stuck = Array.from({ length: Math.round(stuckSeconds * FLAT_FPS) }, (_, k) => {
    const up = Math.floor(k / JITTER_PERIOD_FRAMES) % TWO === 0;
    return STUCK_PEAK_M - STUCK_BELOW_PEAK_M + (up ? STUCK_JITTER_M : -STUCK_JITTER_M);
  });
  return [...flight.slice(0, half), ...stuck, ...flight.slice(half)];
}

function runFlat(jumps: number[][]) {
  const heights = [...hold(0, FLAT_GROUND_FRAMES), ...jumps.flatMap((jump) => [...jump, ...hold(0, FLAT_GROUND_FRAMES)])];
  const points: TrackedPoint[] = heights.map((h, i) => ({ t: i * FLAT_DT_MS, x: 0, y: -h, z: 0, confidence: 1 }));
  const events: JumpSegmentationEvent[] = [];
  const set = summarizeJumpSet(points, ATHLETE_HEIGHT_IN, undefined, null, undefined, events, {});
  return { set, events };
}
