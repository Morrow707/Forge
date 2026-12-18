import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-17-export.json";
import { barPathPointSchema, trackingDiagnosticsSchema } from "@shared/schema";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { JOINT_PAIR_UNEVEN_REP_SPREAD, chooseJointPairTrack, pairSideTrack, type JointPairChoice } from "./one-clear-side";
import type { TrackedPoint } from "./bar-tracking";

/** ONE CLEAR SIDE, EVERY JOINT PAIR (Scott, 2026-12-18: "It should be done for every body part for
 *  every lift ... Kids might be walking around the athlete or the athlete might be moving"). The bar's
 *  wrists got it first (round-forty-three.test.ts); this holds the jump's ankles and the kettlebell's
 *  wrists to the same rule through one-clear-side.ts. A real 12-17 box jump is replayed with one ankle
 *  misread (a person walking past the athlete's feet reads as the ankle jumping up), the way the phone
 *  now records it: each ankle's own height (ly/ry) beside the two-ankle point. */
type Cap = StoredCapture & { setId: string; barPathTrace: { t: number; y: number }[] };
const BOX_SET = "2026-12-17-box-jump-set-1";
const MISREAD_CM = 20;
const MISREAD_EVERY = 3;
const MISREAD_ON = 0.7;
const box = (fixture as unknown as Cap[]).find((c) => c.setId === BOX_SET) as Cap;

/** The left ankle reads the trace as stored; the right is misread on a third of the frames, and the
 *  two-ankle point is their average, as the phone builds it. */
function oneAnkleMisread(c: Cap): StoredCapture {
  return {
    ...c,
    barPathTrace: c.barPathTrace.map((p, i) => {
      const ry = p.y + (Math.sin(i / MISREAD_EVERY) > MISREAD_ON ? MISREAD_CM : 0);
      return { ...p, ly: p.y, ry, y: (p.y + ry) / 2 };
    }),
  } as StoredCapture;
}
const heights = (c: StoredCapture) => replayCapture(c).jumpMetrics?.repBreakdown.map((r) => r.peakHeightCm);

describe("one clear ankle is enough: the box jump", () => {
  const asFilmed = replayCapture(box);

  it("the stored take, with no per-ankle record, reads exactly as before and records no choice", () => {
    expect(asFilmed.jointPairTrack).toBeUndefined();
    expect(asFilmed.repCount).toBe(box.loggedReps);
  });

  it("a misread ankle makes the two-ankle jumps uneven, and the set is read from the clear ankle", () => {
    const r = replayCapture(oneAnkleMisread(box));
    const choice = r.jointPairTrack as JointPairChoice;
    expect(choice.joint).toBe("ankles");
    expect(choice.bothRepSpread ?? 0).toBeGreaterThan(JOINT_PAIR_UNEVEN_REP_SPREAD);
    expect(choice.chosen).toBe("left");
    expect(r.repCount).toBe(box.loggedReps);
    expect(heights(oneAnkleMisread(box))).toEqual(heights(box));
  });

  it("two ankles that agree are read as both, numbers unchanged", () => {
    const steady = { ...box, barPathTrace: box.barPathTrace.map((p) => ({ ...p, ly: p.y, ry: p.y })) } as StoredCapture;
    const r = replayCapture(steady);
    expect(r.jointPairTrack?.chosen).toBe("both");
    // The stored pathTrace now carries ly/ry; every number is the same.
    const { pathTrace: _a, ...numbers } = r.jumpMetrics as NonNullable<typeof r.jumpMetrics>;
    const { pathTrace: _b, ...before } = asFilmed.jumpMetrics as NonNullable<typeof r.jumpMetrics>;
    expect(numbers).toEqual(before);
  });

  it("with no logged count the choice is recorded only: the combined read stands", () => {
    const noCount = { ...oneAnkleMisread(box), loggedReps: null } as StoredCapture;
    const misread = replayCapture(noCount);
    expect(misread.jointPairTrack?.chosen).toBe("both");
    expect(misread.jointPairTrack?.sideReps.left).toBeNull();
    expect(misread.repCount).not.toBe(box.loggedReps);
  });
});

describe("the rule, on any joint pair", () => {
  const FRAME_MS = 33;
  const REPS = 4;
  const FRAMES_PER_REP = 30;
  const REP_HEIGHT = 0.4;
  // A toy tracker: a rep is each rise of the point above half the rep height; its value is its peak.
  const summarize = (pts: TrackedPoint[]) => {
    const reps: number[] = [];
    let peak: number | null = null;
    for (const p of pts) {
      if (p.y > REP_HEIGHT / 2) peak = Math.max(peak ?? 0, p.y);
      else if (peak != null) {
        reps.push(peak);
        peak = null;
      }
    }
    if (peak != null) reps.push(peak);
    return reps.length ? { reps } : null;
  };
  const values = (m: { reps: number[] }) => m.reps;
  const RIGHT_MISREAD = 3;
  const trace = (rightMisread: boolean, leftMisread = 1): TrackedPoint[] =>
    Array.from({ length: REPS * FRAMES_PER_REP }, (_, i) => {
      const phase = (i % FRAMES_PER_REP) / FRAMES_PER_REP;
      const clear = REP_HEIGHT * Math.max(0, Math.sin(phase * Math.PI * 2));
      const ly = i < FRAMES_PER_REP ? clear * leftMisread : clear;
      const ry = rightMisread && i < FRAMES_PER_REP ? clear * RIGHT_MISREAD : clear;
      return { t: i * FRAME_MS, x: 0, y: (ly + ry) / 2, z: 0, leftY: ly, rightY: ry };
    });

  it("never chooses a side that is itself uneven: with both sides misread the combined read stands", () => {
    const LEFT_MISREAD = 5;
    const pts = trace(true, LEFT_MISREAD);
    const combined = summarize(pts);
    const r = chooseJointPairTrack(pts, combined, summarize, values, "wrists", REPS);
    expect(r.choice?.chosen).toBe("both");
    expect(r.metrics).toBe(combined);
  });

  it("keeps the clear side when the combined reps are uneven", () => {
    const pts = trace(true);
    const r = chooseJointPairTrack(pts, summarize(pts), summarize, values, "wrists", REPS);
    expect(r.choice?.chosen).toBe("left");
    expect(r.metrics?.reps.every((v) => Math.abs(v - REP_HEIGHT) < 0.01)).toBe(true);
  });

  it("leaves a steady pair alone and a trace without the record untouched", () => {
    const steady = trace(false);
    const combined = summarize(steady);
    expect(chooseJointPairTrack(steady, combined, summarize, values, "wrists", REPS).metrics).toBe(combined);
    const bare = steady.map(({ leftY: _l, rightY: _r, ...p }) => p);
    const r = chooseJointPairTrack(bare, combined, summarize, values, "wrists", REPS);
    expect(r.choice).toBeNull();
    expect(r.metrics).toBe(combined);
    expect(r.points).toBe(bare);
  });

  it("moves a side onto the midpoint by the median offset where both were seen", () => {
    const OFFSET = 0.05;
    const pts = trace(false).map((p) => ({ ...p, y: p.y + OFFSET }));
    const QUARTER = Math.floor(FRAMES_PER_REP / 4);
    const side = pairSideTrack(pts, "right");
    expect(side?.points[QUARTER].y).toBeCloseTo(pts[QUARTER].y, 6);
  });
});

describe("the per-side record survives the save", () => {
  it("a trace point keeps each side's own height", () => {
    expect(barPathPointSchema.parse({ t: 1, x: 0, y: 2, ly: 3, ry: 4 })).toMatchObject({ ly: 3, ry: 4 });
  });

  it("the diagnostics keep which side the set was read from", () => {
    const jointPairTrack: JointPairChoice = {
      joint: "ankles", chosen: "left", bothReps: 6, bothRepSpread: 0.62,
      sideReps: { left: 5, right: 8 }, sideRepSpread: { left: 0.06, right: 0.86 },
      framesWithSide: { left: 523, right: 523, both: 523 },
    };
    const parsed = trackingDiagnosticsSchema.parse({ outcome: "tracked", jointPairTrack });
    expect(parsed.jointPairTrack).toEqual(jointPairTrack);
  });
});

/** The two dialogs record each side and ask overwatch to choose. Comments stripped first (CLAUDE.md,
 *  Tests): this file's own prose names both. */
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
describe("the jump and kettlebell trackers record each side and choose", () => {
  it.each([
    ["av-jump-tracker-dialog.tsx", "lAnkle.y", "rAnkle.y"],
    ["av-kb-swing-tracker-dialog.tsx", "leftWrist.y", "rightWrist.y"],
  ])("%s", (file, left, right) => {
    const src = strip(readFileSync(`client/src/components/${file}`, "utf8"));
    expect(src).toContain(`leftY: ${left}`);
    expect(src).toContain(`rightY: ${right}`);
    expect(src).toMatch(/chooseJointPairTrack\(/);
    expect(src).toMatch(/jointPairTrack,/);
  });
});
