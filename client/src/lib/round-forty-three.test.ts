import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-18-export.json";
import { barPathPointSchema } from "@shared/schema";
import { HANDS_UNEVEN_REP_SPREAD, buildPathTrace, chooseBarTrack, sideTrackPoints, type RepMetrics, type TrackedPoint } from "./bar-tracking";
import { replayCapture, type StoredCapture } from "./capture-replay";

/** ROUND FORTY-THREE, 2026-12-18: bench 135x8 filmed from the foot of the bench at an angle, on purpose
 *  (Scott: "I film from an angle so at least one wrist is in view. You shouldn't need both wrists").
 *  One wrist went behind the knees at the bottom of every press and the two-hand point averaged in the
 *  guess. Overwatch now also reads the set from each wrist alone and keeps the steadier track that
 *  meets the count (chooseBarTrack). The 12-18 traces carry no per-wrist record (ly/ry starts with
 *  this build), so set 3 is rebuilt here from its bodyWitnessTrace, which holds each wrist's own y. */
const OVR_SET3_ROM = 35.05;
const LOGGED = 8;
const STEADY_SPREAD = 0.3;
const PAIR_FRAME_MS = 20;
const INTERP_GAP_MS = 150;
const NEAREST_MS = 40;
const CLEAR_VISIBILITY = 0.7;
const MIN_PAIRS = 10;
const PERCENT = 100;

type Witness = { t: number; lw: number | null; rw: number | null; lwv: number | null; rwv: number | null };
type Cap = StoredCapture & { setId: string; barPathTrace: { t: number; y: number; s?: string; r?: string }[]; bodyWitnessTrace: { points: Witness[] } };
const captures = fixture as unknown as Cap[];
const capture = (id: string) => {
  const c = captures.find((x) => x.setId === id);
  if (!c) throw new Error(`no capture ${id}`);
  return c;
};
const off = (got: number, want: number) => Math.abs((got / want - 1) * PERCENT);

function at(w: Witness[], key: "lw" | "rw", t: number): number | null {
  let before: Witness | null = null;
  let after: Witness | null = null;
  for (const p of w) {
    if (p[key] == null) continue;
    if (p.t <= t) before = p;
    else {
      after = p;
      break;
    }
  }
  if (before && after && after.t - before.t <= INTERP_GAP_MS) {
    const a = before[key] as number;
    return a + (((after[key] as number) - a) * (t - before.t)) / (after.t - before.t);
  }
  return before && Math.abs(before.t - t) <= NEAREST_MS ? (before[key] as number) : null;
}

/** The trace as this build records it: each wrist's own y beside the bar point, in the trace's units. */
function withPerWrist(c: Cap) {
  const w = c.bodyWitnessTrace.points;
  const pairs = c.barPathTrace.flatMap((p) => {
    if (p.s !== "b" || p.r) return [];
    const f = w.find((x) => Math.abs(x.t - p.t) < PAIR_FRAME_MS && x.lw != null && x.rw != null && (x.lwv ?? 0) >= CLEAR_VISIBILITY && (x.rwv ?? 0) >= CLEAR_VISIBILITY);
    return f ? [[((f.lw as number) + (f.rw as number)) / 2, p.y] as const] : [];
  });
  if (pairs.length < MIN_PAIRS) throw new Error("too few clear frames to place the wrists");
  const mx = pairs.reduce((s, q) => s + q[0], 0) / pairs.length;
  const my = pairs.reduce((s, q) => s + q[1], 0) / pairs.length;
  const slope = pairs.reduce((s, q) => s + (q[0] - mx) * (q[1] - my), 0) / pairs.reduce((s, q) => s + (q[0] - mx) ** 2, 0);
  const place = (v: number) => slope * v + (my - slope * mx);
  return {
    ...c,
    barPathTrace: c.barPathTrace.map((p) => {
      const l = at(w, "lw", p.t);
      const r = at(w, "rw", p.t);
      return { ...p, ...(l != null ? { ly: place(l) } : {}), ...(r != null ? { ry: place(r) } : {}) };
    }),
  } as StoredCapture;
}

describe("one clear wrist is enough: the foot-end bench", () => {
  const set3 = capture("2026-12-18-bench-set-3");

  it("as filmed, the two-hand reps were wildly uneven and read 37% long", () => {
    const r = replayCapture(set3);
    expect(r.barTrack?.chosen).toBe("hands");
    expect(r.barTrack?.handsRepSpread ?? 0).toBeGreaterThan(HANDS_UNEVEN_REP_SPREAD);
  });

  it("read from the wrist the camera saw, the presses come out alike, all 8, and nearer the sensor", () => {
    const asFilmed = replayCapture(set3);
    const r = replayCapture(withPerWrist(set3));
    expect(r.barTrack?.chosen).toBe("left_wrist");
    expect(r.repCount).toBe(LOGGED);
    expect(r.barTrack?.sideRepSpread?.left ?? 1).toBeLessThan(STEADY_SPREAD);
    expect(off(r.metrics?.romCm ?? 0, OVR_SET3_ROM)).toBeLessThan(off(asFilmed.metrics?.romCm ?? 0, OVR_SET3_ROM));
  });

  it("a take whose hands read steadily is unchanged (set 1)", () => {
    expect(replayCapture(withPerWrist(capture("2026-12-18-bench-set-1"))).barTrack?.chosen).toBe("hands");
  });
});

describe("chooseBarTrack's side tracks", () => {
  const metricsWith = (roms: number[]) => ({ repBreakdown: roms.map((romCm) => ({ romCm })) }) as unknown as RepMetrics;
  const pts = (n: number, withSides: boolean): TrackedPoint[] =>
    Array.from({ length: n }, (_, i) => ({ t: i, x: 0, y: i, z: 0, source: "b", ...(withSides ? { leftY: i - 1, rightY: i + 1 } : {}) }));

  it("a trace with no per-wrist record reads exactly as before", () => {
    const summarize = () => metricsWith([10, 30, 50, 20, 40, 60, 25, 45]);
    expect(chooseBarTrack(pts(40, false), LOGGED, summarize).choice.chosen).toBe("hands");
  });

  it("a side track wins only by meeting the count with reps more alike", () => {
    const uneven = metricsWith([10, 30, 50, 20, 40, 60, 25, 45]);
    const steady = metricsWith([35, 36, 34, 35, 36, 35, 34, 36]);
    const short = metricsWith([35, 36, 34, 35, 36, 35]);
    const bySource = (p: TrackedPoint[]) => (p[0]?.source === "w" ? steady : uneven);
    expect(chooseBarTrack(pts(40, true), LOGGED, bySource).choice.chosen).toMatch(/wrist$/);
    const shortSide = (p: TrackedPoint[]) => (p[0]?.source === "w" ? short : uneven);
    expect(chooseBarTrack(pts(40, true), LOGGED, shortSide).choice.chosen).toBe("hands");
  });

  it("each wrist's track is moved onto the bar by the offset where both were seen", () => {
    const track = sideTrackPoints(pts(40, true), "left");
    expect(track?.points[5].y).toBe(5);
  });
});

describe("the per-wrist record survives the save and is written by the phone", () => {
  it("the schema keeps ly and ry", () => {
    expect(barPathPointSchema.parse({ t: 1, x: 0, y: 2, ly: 1.5, ry: 2.5 })).toMatchObject({ ly: 1.5, ry: 2.5 });
  });

  it("the bar dialog records each wrist on the trace point", () => {
    const dialog = readFileSync(new URL("../components/av-bar-tracker-dialog.tsx", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(dialog).toMatch(/leftY: verticalSign \* fusedLeft\.y/);
    expect(dialog).toMatch(/rightY: verticalSign \* fusedRight\.y/);
  });
});

describe("the plate's box size rides on every trace point (2026-12-20)", () => {
  it("the schema keeps pe", () => {
    expect(barPathPointSchema.parse({ t: 1, x: 0, y: 2, py: 3, pe: 44.5 })).toMatchObject({ py: 3, pe: 44.5 });
  });

  it("the trace writes the box edge in the same unit as y, and the replay reads it back", () => {
    const trace = buildPathTrace([
      { t: 0, x: 0, y: 0, z: 0, source: "b", equipmentRawY: 0.1, equipmentEdge: 0.45 },
      { t: 33, x: 0, y: 0.01, z: 0, source: "b", equipmentRawY: 0.11, equipmentEdge: 0.3 },
    ], { x: 0, y: 0 });
    expect(trace.map((p) => p.pe)).toEqual([45, 30]);
  });

  it("the bar dialog records the box's long edge beside its centre", () => {
    const dialog = readFileSync(new URL("../components/av-bar-tracker-dialog.tsx", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(dialog).toMatch(/Math\.max\(equipmentBox\.box\.width \* f\.frameWidth, equipmentBox\.box\.height \* f\.frameHeight\) \* effectiveScale/);
    expect(dialog).toMatch(/equipmentEdge != null \? \{ equipmentEdge \}/);
  });
});
