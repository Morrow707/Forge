/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-22-export.json";
import truthFixture from "./__fixtures__/ovr-2026-12-22-truth.json";
import { asFilmedX1000, errorPctFor } from "./ledger-replay";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { FITTED_OVERRIDES, FITTED_OVERRIDE_EVIDENCE } from "@shared/camera-tunables-by-lift";
import steps from "@shared/setting-steps-on-record.json";
import standing from "@shared/lift-standing-on-record.json";

/* ROUND FORTY-FIVE, 2026-12-22: five sets of Bench Press 135x8, five of Dumbbell Shoulder Press 30x8
 * and five pairs of the Single-Arm Dumbbell Row 70x8 (right arm first), build 1000 at 1x, beside the
 * OVR. Sets 1-2 in a jacket, 3-4 in shirt and shorts, set 5 with a second person in the picture.
 *
 * The OVR's rules (Scott): the bench counts all 8 reps; the press is the last 8 OVR reps of each
 * set; the row drops every OVR rep under 0.8 m/s average, the first 8 kept are the right arm and
 * the rest the left, and set 3's left arm is OVR reps 10-16.
 *
 * What this file holds: the twenty captures and their truth, the seventeen ledger rows (bench sets
 * 1, 2 and 5 have none, because their ranges were not made by the blended scale), each row a
 * record of the scale the phone shipped, and the one step each lift took through the step gate. */
type Capture = { setId: string; exerciseName: string; side?: string | null; setNumber: number };
const captures = Object.values(fixture as unknown as Record<string, Capture>);
const truth = (truthFixture as unknown as { sets: Record<string, { romCm: number; condition: string; reps: unknown[] }> }).sets;
const rows = ACCURACY_LEDGER.filter((r) => r.id.startsWith("2026-12-22-"));
const BENCH = "Bench Press";
const PRESS = "Dumbbell Shoulder Press";
const ROW = "Single-Arm Dumbbell Row";

describe("round forty-five: the day on record", () => {
  it("holds twenty captures, each with its OVR truth and the condition it was filmed in", () => {
    expect(captures).toHaveLength(20);
    expect(captures.map((c) => c.setId).sort()).toEqual(Object.keys(truth).sort());
    const conditions = Object.values(truth).map((t) => t.condition);
    expect(conditions.filter((c) => c === "in a jacket")).toHaveLength(8);
    expect(conditions.filter((c) => c === "shirt and shorts")).toHaveLength(8);
    expect(conditions.filter((c) => c === "a second person in the picture")).toHaveLength(4);
  });

  it("the row's takes come in pairs, the even take the right arm and the odd the left", () => {
    const row = captures.filter((c) => c.exerciseName === ROW);
    expect(row).toHaveLength(10);
    row.forEach((c) => expect(c.side, c.setId).toBe(c.setNumber % 2 === 0 ? "right" : "left"));
  });

  it("carries no athlete and no email", () => {
    const text = JSON.stringify(fixture);
    expect(text).not.toContain('"athlete"');
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  });
});

describe("round forty-five: the ledger", () => {
  it("has seventeen rows: two bench, five press, ten row", () => {
    expect(rows).toHaveLength(17);
    expect(rows.filter((r) => r.exercise === BENCH).map((r) => r.id)).toEqual(["2026-12-22-bench-press-set-3", "2026-12-22-bench-press-set-4"]);
    expect(rows.filter((r) => r.exercise === PRESS)).toHaveLength(5);
    expect(rows.filter((r) => r.exercise === ROW)).toHaveLength(10);
  });

  // Bench set 1 saved the hands at about half range under the jacket, set 2 a three-rep plate
  // reading, and set 5 was read from the plate. None of those ranges is the blended scale's, and a
  // ledger row scores the scale.
  it("bench sets 1, 2 and 5 are not rows: their ranges were not made by the blended scale", () => {
    [1, 2, 5].forEach((n) => expect(ACCURACY_LEDGER.some((r) => r.id === `2026-12-22-bench-press-set-${n}`), `set ${n}`).toBe(false));
  });

  it("every row replays, as filmed, to the scale the phone shipped", () => {
    rows.forEach((r) => expect(Math.abs(asFilmedX1000(r) / r.shippedScaleX1000 - 1), r.id).toBeLessThan(0.0005));
  });

  it("every row was filmed at 1x and records what the live pipeline reads for it", () => {
    rows.forEach((r) => {
      expect(r.lidarLens, r.id).toBe("wide");
      expect(errorPctFor(r), r.id).toBeCloseTo(r.liveErrorPct, 1);
    });
  });

  it("the press with a second person in the picture is the day's worst scale, and it is on record", () => {
    const worst = [...rows].sort((a, b) => Math.abs(b.liveErrorPct) - Math.abs(a.liveErrorPct))[0];
    expect(worst.id).toBe("2026-12-22-dumbbell-shoulder-press-set-5");
    expect(worst.liveErrorPct).toBeGreaterThan(15);
  });
});

describe("round forty-five: one step per lift, each through the step gate", () => {
  const today = (steps as { steps: { date: string; lift: string; field: string; from: number; to: number; why: string }[] }).steps.filter((s) => s.date === "2026-12-22");

  it("records three steps, one for each lift", () => {
    expect(today.map((s) => [s.lift, s.field, s.from, s.to])).toEqual(
      expect.arrayContaining([
        [PRESS, "body3DCorrectedUncertainty", 0.07, 0.08],
        [BENCH, "depthRulerUncertainty", 0.11, 0.105],
        [ROW, "depthRulerUncertainty", 0.85, 0.9],
      ]),
    );
    expect(today).toHaveLength(3);
  });

  it("each step is in its own lift's record, with the round written at the head of its evidence", () => {
    expect(FITTED_OVERRIDES[PRESS]?.body3DCorrectedUncertainty).toBe(0.08);
    expect(FITTED_OVERRIDES[BENCH]?.depthRulerUncertainty).toBe(0.105);
    expect(FITTED_OVERRIDES[ROW]?.depthRulerUncertainty).toBe(0.95); // 0.9 from this round; 0.95 since round forty-seven (2026-12-29)
    // The round is in each lift's evidence; later entries (2026-12-29) sit above it on all three.
    [BENCH, PRESS, ROW].forEach((lift) => expect(FITTED_OVERRIDE_EVIDENCE[lift], lift).toMatch(/2026-12-22, round forty-five/));
  });

  it("no leg lift's record moved", () => {
    expect(FITTED_OVERRIDES["Back Squat"]?.depthRulerUncertainty).not.toBe(0.105);
    expect(today.some((s) => s.lift === "Back Squat" || s.lift === "Romanian Deadlift")).toBe(false);
  });

  it("the standings on record count today's sets", () => {
    const byLift = Object.fromEntries(Object.entries(standing as Record<string, { sets: number }>).map(([lift, s]) => [lift, s.sets]));
    expect(byLift[BENCH]).toBe(16);
    expect(byLift[PRESS]).toBe(32); // 27 at this round; five more on 2026-12-29
    expect(byLift[ROW]).toBe(61); // 51 at this round; ten more on 2026-12-29
  });
});
