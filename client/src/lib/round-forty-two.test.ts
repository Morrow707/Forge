import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-17-export.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { summarizeJumpSet, type JumpSegmentationEvent } from "./jump-tracking";
import { jumpBreakdownEntrySchema } from "@shared/schema";

/* ROUND FORTY-TWO, 2026-12-17: five sets each of Back Squat 135x5, Romanian Deadlift 135x8 and Box
 * Jump onto a 30in box, build 976, 0.5x, beside the OVR. Two segmenter bugs, both shared rules:
 *
 *  1. RDL set 3 was counted 8 by dropping real pull 1 and keeping a two-sample "rep" after the
 *     set-down, seen at 9% and 18% confidence. The count-trim scores shape alone, and pull 1's
 *     descent began from 1.5s of standing with the bar. A rep the camera did not see goes before
 *     one it saw (bar-tracking.ts, the count-trim's `unseen`).
 *  2. Box jump set 5 found 4 of 5 jumps: walking back to the start spot read as a takeoff, he stood
 *     still 1.4s, and the real jump closed a 2.27s flight that was declined as too long. A flight
 *     that held still and then rose a jump's amplitude restarts from the stillness
 *     (jump-tracking.ts, stood_in_flight). A tracker stuck at the top of a real flight falls after
 *     its stillness, and jump-gates-that-convict-a-majority-stand-down.test.ts keeps that declined.
 */
const captures = fixture as unknown as (StoredCapture & { setId: string; exerciseName: string })[];
const byId = (id: string) => captures.find((c) => c.setId === id)!;

/** RDL set 3: eight pulls on the OVR. */
const RDL_SET_3_PULLS = 8;
/** The phone's own read of set 3's eighth "rep", the rise after the set-down. */
const RDL_SET_3_PHONE_REP_8_MEAN = 2.03;
/** Every real RDL pull of the round reads well under this; the set-down rise read 2.03. */
const NO_REAL_PULL_IS_FASTER_THAN_MPS = 1.4;
/** Where the stored trace sees pull 1 leave the bottom, in ms. */
const PULL_1_BOTTOM_MS = 4902;
const BOX_CM = 76.2;
const CM_PER_M = 100;
const HALF = 0.5;
const JUMPS_PER_SET = 5;
/** Sets 1-4: every box set but the one that lost a jump. */
const OTHER_BOX_SETS = Array.from({ length: JUMPS_PER_SET - 1 }, (_, i) => i + 1);
/** The 90th percentile of the ankle's height is where it stands (the paired box test's floor). */
const FLOOR_PERCENTILE = 0.9;
const ANKLE_MIN_FLIGHT_CM = 35;
/** The frame interval the paired box test replays at (30 frames a second). */
const FRAMES_PER_SECOND = 30;
const FRAME_SECONDS = 1 / FRAMES_PER_SECOND;
/** The lost jump's window on set 5, in ms. */
const LOST_JUMP_FROM_MS = 10_000;
const LOST_JUMP_TO_MS = 12_000;

const toPoints = (f: StoredCapture) =>
  (f.barPathTrace as { t: number; x: number; y: number; c?: number }[]).map((p) => ({
    t: p.t,
    x: p.x / CM_PER_M,
    y: p.y / CM_PER_M,
    z: 0,
    confidence: p.c ?? 1,
  }));

describe("round forty-two: a rep the camera did not see is not a rep it saw", () => {
  it("RDL set 3 keeps pull 1 and drops the rise after the set-down", () => {
    const reps = replayCapture(byId("2026-12-17-romanian-deadlift-set-3")).metrics!.repBreakdown;
    expect(reps).toHaveLength(RDL_SET_3_PULLS);
    expect(reps[0].startT).toBeLessThanOrEqual(PULL_1_BOTTOM_MS);
    expect(Math.max(...reps.map((x) => x.meanVelocityMps))).toBeLessThan(NO_REAL_PULL_IS_FASTER_THAN_MPS);
    expect(reps.some((x) => x.meanVelocityMps === RDL_SET_3_PHONE_REP_8_MEAN)).toBe(false);
  });
});

describe("round forty-two: still for longer than a flight, then a jump, is a jump from the stillness", () => {
  const run = (id: string) => {
    const f = byId(id);
    const points = toPoints(f);
    const ys = points.map((p) => p.y).sort((a, b) => a - b);
    const floor = ys[Math.floor(ys.length * FLOOR_PERCENTILE)];
    const events: JumpSegmentationEvent[] = [];
    summarizeJumpSet(points, f.heightIn ?? undefined, ANKLE_MIN_FLIGHT_CM, floor - BOX_CM / CM_PER_M, FRAME_SECONDS, events, {
      usesBox: true,
      boxHeightCm: BOX_CM,
    });
    return events;
  };
  const ontoTheBox = (events: JumpSegmentationEvent[]) =>
    events.filter((e) => e.kind === "rep" && (e.value ?? 0) >= BOX_CM * HALF);

  it("box jump set 5 finds all five jumps, the second from where he stood", () => {
    const events = run("2026-12-17-box-jump-set-5");
    expect(ontoTheBox(events)).toHaveLength(JUMPS_PER_SET);
    expect(events.some((e) => e.kind === "stood_in_flight")).toBe(true);
    expect(events.some((e) => e.kind === "flight_too_long" && e.t > LOST_JUMP_FROM_MS && e.t < LOST_JUMP_TO_MS)).toBe(false);
  });
  it.each(OTHER_BOX_SETS)("box jump set %i still counts five jumps", (n) => {
    expect(ontoTheBox(run(`2026-12-17-box-jump-set-${n}`))).toHaveLength(JUMPS_PER_SET);
  });
});

/** A countermovement as the phone writes it, with the new drive samples. */
const SAMPLE_JUMP = {
  repNumber: 1,
  flightSeconds: HALF,
  jumpHeightCm: BOX_CM,
  countermovement: {
    standingT: 0,
    bottomT: 0,
    dipDepthCm: ANKLE_MIN_FLIGHT_CM,
    eccentricSeconds: HALF,
    eccentricMeanVelocityMps: HALF,
    concentricSeconds: HALF,
    concentricRiseCm: ANKLE_MIN_FLIGHT_CM,
    concentricMeanVelocityMps: 1,
    concentricPeakVelocityMps: 1,
    driveSamples: [
      { t: 0, mm: 0, smm: 0 },
      { t: 1, mm: 1, smm: 1 },
    ],
  },
  peakHeightCm: BOX_CM,
  horizontalDistanceCm: null,
  groundContactSeconds: null,
};

describe("round forty-two: the export carries the hip samples a jump's peak was read from", () => {
  it("driveSamples survive the save's schema", () => {
    const parsed = jumpBreakdownEntrySchema.parse(SAMPLE_JUMP);
    expect(parsed.countermovement?.driveSamples).toEqual(SAMPLE_JUMP.countermovement.driveSamples);
  });
});
