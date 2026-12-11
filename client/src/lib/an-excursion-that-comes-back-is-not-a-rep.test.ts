import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-08-export.json";
import { TELEPORT_MAX_SECONDS, repairExcursionsThatComeBack, type TrackedPoint } from "./bar-tracking";
import { replayCapture, type StoredCapture } from "./capture-replay";

/** 2026-12-08, build 927, Dumbbell Shoulder Press 30lb x 8 beside the OVR. After the last press the
 *  hands read 3 to 4 metres away for 15 frames and came back. That excursion became one 450cm
 *  "rep" at 2.59 m/s and the eight real presses were gated out. Scott: "Why did the press reject?
 *  I have no numbers." Nothing was refused, and what was saved was no use to him. */
const FRAME_MS = 33;
const BAR_TOP_SPEED_MPS = 3;
const STATURE_IN = 75;
const REST_Y = 0.6;
const FAR_Y = 4.5;
const FRAMES_BEFORE = 20;
const FRAMES_AWAY = 15;
const FRAMES_AFTER = 20;
const OVR_ROM_CM = 54.36;
const OVR_MEAN_MPS = 0.866;
const OVR_PEAK_MPS = 1.384;
const LOGGED_REPS = 8;
const WITHIN_PCT = 5;
const PHONE_ROM_CM = 450.4;

const point = (i: number, y: number): TrackedPoint => ({ t: i * FRAME_MS, x: 0, y, z: 0, confidence: 0.6 });
const flat = (from: number, count: number, y: number) => Array.from({ length: count }, (_, k) => point(from + k, y));
const pctOff = (got: number, want: number) => Math.abs(got / want - 1) * 100;

describe("a trace that leaves and comes back faster than a body can move", () => {
  const away = [...flat(0, FRAMES_BEFORE, REST_Y), ...flat(FRAMES_BEFORE, FRAMES_AWAY, FAR_Y), ...flat(FRAMES_BEFORE + FRAMES_AWAY, FRAMES_AFTER, REST_Y)];

  it("is put back on the line between where it left and where it returned", () => {
    const repaired = repairExcursionsThatComeBack(away, BAR_TOP_SPEED_MPS, STATURE_IN);
    expect(repaired.excursions).toBe(1);
    expect(repaired.framesRepaired).toBe(FRAMES_AWAY);
    expect(Math.max(...repaired.points.map((p) => p.y))).toBeCloseTo(REST_Y, 6);
    expect(repaired.points).toHaveLength(away.length);
  });

  it("a hand that moves away and stays there is left alone: it did not come back", () => {
    const moved = [...flat(0, FRAMES_BEFORE, REST_Y), ...flat(FRAMES_BEFORE, FRAMES_AFTER, FAR_Y)];
    expect(repairExcursionsThatComeBack(moved, BAR_TOP_SPEED_MPS).excursions).toBe(0);
  });

  it("one under a body length that stays away longer than the limit is left alone", () => {
    const UNDER_A_BODY_Y = REST_Y + 1.7;
    const longAway = Math.ceil((TELEPORT_MAX_SECONDS * 1000) / FRAME_MS) + FRAMES_AWAY;
    const slow = [...flat(0, FRAMES_BEFORE, REST_Y), ...flat(FRAMES_BEFORE, longAway, UNDER_A_BODY_Y), ...flat(FRAMES_BEFORE + longAway, FRAMES_AFTER, REST_Y)];
    expect(repairExcursionsThatComeBack(slow, BAR_TOP_SPEED_MPS, STATURE_IN).excursions).toBe(0);
  });

  it("one further than the athlete is tall is repaired however long it stays away (the 12-11 right row, 2.4s)", () => {
    const longAway = Math.ceil((TELEPORT_MAX_SECONDS * 1000) / FRAME_MS) + FRAMES_AWAY;
    const slow = [...flat(0, FRAMES_BEFORE, REST_Y), ...flat(FRAMES_BEFORE, longAway, FAR_Y), ...flat(FRAMES_BEFORE + longAway, FRAMES_AFTER, REST_Y)];
    const repaired = repairExcursionsThatComeBack(slow, BAR_TOP_SPEED_MPS, STATURE_IN);
    expect(repaired.excursions).toBe(1);
    expect(repaired.framesRepaired).toBe(longAway);
  });

  it("a jump drawn as a ramp of fast steps is measured whole, not a step at a time", () => {
    const RAMP_STEPS = 3;
    const step = (FAR_Y - REST_Y) / RAMP_STEPS;
    const up = Array.from({ length: RAMP_STEPS - 1 }, (_, k) => point(FRAMES_BEFORE + k, REST_Y + step * (k + 1)));
    const top = flat(FRAMES_BEFORE + RAMP_STEPS - 1, FRAMES_AWAY, FAR_Y);
    const downFrom = FRAMES_BEFORE + RAMP_STEPS - 1 + FRAMES_AWAY;
    const down = Array.from({ length: RAMP_STEPS - 1 }, (_, k) => point(downFrom + k, FAR_Y - step * (k + 1)));
    const ramped = [...flat(0, FRAMES_BEFORE, REST_Y), ...up, ...top, ...down, ...flat(downFrom + RAMP_STEPS - 1, FRAMES_AFTER, REST_Y)];
    const repaired = repairExcursionsThatComeBack(ramped, BAR_TOP_SPEED_MPS, STATURE_IN);
    expect(repaired.excursions).toBe(1);
    expect(Math.max(...repaired.points.map((p) => p.y))).toBeLessThan(REST_Y + step);
  });

  it("a jump the athlete could reach is left alone, however fast: a rough trace reads real presses that way", () => {
    const REACHABLE_Y = REST_Y + 0.45;
    const rough = [...flat(0, FRAMES_BEFORE, REST_Y), ...flat(FRAMES_BEFORE, FRAMES_AWAY, REACHABLE_Y), ...flat(FRAMES_BEFORE + FRAMES_AWAY, FRAMES_AFTER, REST_Y)];
    expect(repairExcursionsThatComeBack(rough, BAR_TOP_SPEED_MPS, STATURE_IN).excursions).toBe(0);
  });

  it("a real rep is untouched, and so is the array itself", () => {
    const rep = Array.from({ length: FRAMES_BEFORE + FRAMES_AFTER }, (_, i) => point(i, REST_Y + 0.25 * Math.sin(i / 6)));
    expect(repairExcursionsThatComeBack(rep, BAR_TOP_SPEED_MPS).points).toBe(rep);
  });
});

describe("the 12-08 dumbbell press, replayed", () => {
  const press = (fixture as unknown as StoredCapture[]).find((c) => c.exerciseName === "Dumbbell Shoulder Press")!;
  const replay = replayCapture(press);

  it("the phone reported one rep of 450cm, which is the premise", () => {
    expect((press as unknown as { reported: { romCm: number; repBreakdown: unknown[] } }).reported.romCm).toBe(PHONE_ROM_CM);
    expect((press as unknown as { reported: { repBreakdown: unknown[] } }).reported.repBreakdown).toHaveLength(1);
  });

  it("counts the eight presses", () => {
    expect(replay.repCount).toBe(LOGGED_REPS);
    expect(replay.metrics?.excursionsRepaired).toBe(1);
  });

  it("every point the repair drew says so in the saved trace", () => {
    const drawn = (replay.metrics?.barPathTrace ?? []).filter((p) => p.r === "x");
    expect(drawn).toHaveLength(replay.metrics!.excursionFramesRepaired!);
    expect(drawn.length).toBeGreaterThan(0);
  });

  it("reads range, mean and peak within 5% of the sensor", () => {
    expect(pctOff(replay.metrics!.romCm ?? 0, OVR_ROM_CM)).toBeLessThan(WITHIN_PCT);
    expect(pctOff(replay.metrics!.meanVelocityMps ?? 0, OVR_MEAN_MPS)).toBeLessThan(WITHIN_PCT);
    expect(pctOff(replay.metrics!.peakVelocityMps!, OVR_PEAK_MPS)).toBeLessThan(WITHIN_PCT);
  });

  it("no other take filmed that day has an excursion to repair", () => {
    const others = (fixture as unknown as StoredCapture[]).filter((c) => c !== press).map((c) => replayCapture(c).metrics?.excursionsRepaired);
    expect(others).toEqual([0, 0, 0]);
  });
});
