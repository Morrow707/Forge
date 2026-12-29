/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-28-export.json";
import truth from "./__fixtures__/ovr-2026-12-28-truth.json";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { romBucketForExercise } from "./exercise-camera-profile";
import { emptyPlateReaderReport, type PlateReaderReport } from "./plate-reader-runner";
import { decideByPlateRuler, plateSetsScaleShortfall, type SummarizedSet } from "./plate-ruler-read";

/* THE PLATE'S OWN HEIGHT SETS THE SIZE OF A SQUAT AND AN RDL (2026-12-29).
 *
 * On 2026-12-28 LiDAR led the scale from a distance 30 to 45% wrong and the squat saved -24.9% to
 * +16.1% of the OVR's range, the RDL up to +23.2%. On the same eight takes the phone's own read of
 * the saved clip had followed the plate and measured it by its 45cm height: 71.7 / 73.5 / 72.3 /
 * 72.7cm against the OVR's 73.3 / 73.1 / 74.3 / 73.4, and 49.7 / 50.0 / 49.3cm against 48.8 / 48.4
 * / 48.1. It was recorded and not used, for two reasons: these lifts did not let the plate lead,
 * and the read had not reached the end of the clip on any of the eight (the plate reader has six
 * seconds on a lift where it only records).
 *
 * The rule (`plateRulerSetsScale`, per lift): the hands keep the count and the timing; the
 * distance is the plate's whenever its read gave three or more alike reps and followed the plate
 * on six reads in ten, whether or not it reached the end of the clip. Nothing is refused: with no
 * such read the hands' reading stands at the blended scale, exactly as before. */
type Reading = Omit<SummarizedSet, "repBreakdown"> & { repBreakdown: { romCm: number }[] };
const set = (reps: number[], extra: Partial<Omit<SummarizedSet, "repBreakdown">> = {}): Reading => ({
  repBreakdown: reps.map((romCm) => ({ romCm })),
  romCm: reps.reduce((a, b) => a + b, 0) / Math.max(1, reps.length),
  meanVelocityMps: 0.7,
  peakVelocityMps: 1,
  ...extra,
});
const report = (over: Partial<PlateReaderReport> = {}, ruler: Partial<NonNullable<PlateReaderReport["ruler"]>> = {}): PlateReaderReport =>
  ({
    ...emptyPlateReaderReport("test", 0),
    ran: true,
    unavailableBecause: null,
    coversWholeTake: false,
    cutShortByBudget: true,
    builtFrom: "seed",
    ruler: { reads: 180, followed: 160, travelHeights: 1.45, heightPx: 136 } as NonNullable<PlateReaderReport["ruler"]>,
    ...over,
    ...(Object.keys(ruler).length ? { ruler: { reads: 180, followed: 160, travelHeights: 1.45, heightPx: 136, ...ruler } as NonNullable<PlateReaderReport["ruler"]> } : {}),
  }) as PlateReaderReport;
const scaled = (hands: Reading) => (factor: number) => set(hands.repBreakdown.map((r) => r.romCm * factor));
const decide = (o: { setsScale?: boolean; hands?: Reading; plate?: Reading | null; report?: PlateReaderReport | null; remeasure?: (f: number) => Reading | null }) => {
  const hands = o.hands ?? set([64, 65, 64, 66, 64]);
  return decideByPlateRuler({
    leads: false,
    setsScale: o.setsScale ?? true,
    loggedReps: hands.repBreakdown.length,
    hands,
    plate: o.plate === undefined ? set([71, 72, 73, 71]) : o.plate,
    report: o.report === undefined ? report() : o.report,
    plateDiameterM: 0.45,
    remeasureHands: o.remeasure ?? scaled(hands),
  });
};

describe("the rule", () => {
  it("measures the hands' reps with the plate's ruler though the read was cut short", () => {
    const out = decide({});
    expect(out.decision.rule).toBe("hands_count_plate_ruler");
    expect(out.decision.handsRemeasuredBy).toBeCloseTo(71.75 / 64.6, 2);
    expect(out.metrics?.repBreakdown).toHaveLength(5);
    expect(out.metrics?.romCm).toBeCloseTo(71.75, 1);
    expect(out.decision.because).toMatch(/plate's own height sets the size/);
  });

  it("acts however close the two readings already are: the plate is the ruler, not a tiebreak", () => {
    const hands = set([70, 71, 70, 72, 70]);
    expect(decide({ hands }).decision.rule).toBe("hands_count_plate_ruler");
  });

  it("does nothing on a lift whose record does not ask for it", () => {
    const out = decide({ setsScale: false });
    expect(out.decision.rule).toBe("hands_read_the_set");
    expect(out.metrics?.romCm).toBeCloseTo(64.6, 1);
  });

  it.each([
    ["no plate read at all", { report: null }],
    ["no moving plate", { report: report({ ruler: null }) }],
    ["fewer than three plate reps", { plate: set([71, 72]) }],
    ["plate reps that are not alike", { plate: set([71, 50, 73, 95]) }],
    ["a plate followed on under half the reads", { report: report({}, { followed: 85 }) }],
    ["a plate that barely moved", { report: report({}, { travelHeights: 0.2 }) }],
  ])("the hands' reading stands with %s", (_label, o) => {
    const out = decide(o as Parameters<typeof decide>[0]);
    expect(out.decision.rule).not.toBe("hands_count_plate_ruler");
    expect(out.metrics?.romCm).toBeCloseTo(64.6, 1);
    expect(out.decision.acted).toBe(false);
  });

  it("keeps the hands' own reading when the re-read would lose the count", () => {
    const out = decide({ remeasure: () => set([70, 71, 72]) });
    expect(out.decision.rule).not.toBe("hands_count_plate_ruler");
    expect(out.metrics?.repBreakdown).toHaveLength(5);
  });

  it("the shortfall names its reason, and a cut-short read is not one of them", () => {
    expect(plateSetsScaleShortfall(report(), { reps: 4, romCm: 72, meanVelocityMps: 0.7, peakVelocityMps: 1 }, 0.05)).toBeNull();
    expect(plateSetsScaleShortfall(report(), { reps: 2, romCm: 72, meanVelocityMps: 0.7, peakVelocityMps: 1 }, 0.05)).toMatch(/too few reps/);
    expect(plateSetsScaleShortfall(report(), { reps: 4, romCm: 72, meanVelocityMps: 0.7, peakVelocityMps: 1 }, 0.4)).toMatch(/not alike/);
  });
});

describe("each lift's own setting", () => {
  const on = (name: string) => cameraTunablesFor(name, romBucketForExercise(name)).values.plateRulerSetsScale;
  it("is on for the back squat and the RDL and off for every other lift", () => {
    expect(on("Back Squat")).toBe(1);
    expect(on("Romanian Deadlift")).toBe(1);
    for (const name of ["Bench Press", "Dumbbell Shoulder Press", "Single-Arm Dumbbell Row", "Barbell Shoulder Press", "Pendlay Row", "Box Jump"]) expect(on(name), name).toBe(0);
  });
});

describe("the eight takes of 2026-12-28, replayed with the phone's own plate read", () => {
  const captures = fixture as unknown as (StoredCapture & { setId: string })[];
  const sets = truth.sets as Record<string, { romCm: number; meanVelocityMps: number; peakVelocityMps: number }>;
  const through = (id: string) => {
    const c = captures.find((x) => x.setId === id)!;
    const cal = c.trackingDiagnostics!.calibration as unknown as Record<string, unknown> & { positionScaleCorrection?: number | null; plateRuler: { loggedReps: number; plateRepSpread: number | null; plate: { reps: number; romCm: number; meanVelocityMps: number; peakVelocityMps: number } } };
    const rec = (c.trackingDiagnostics as unknown as { recording: { plateReader: PlateReaderReport } }).recording.plateReader;
    const p = cal.plateRuler.plate;
    const s = cal.plateRuler.plateRepSpread ?? 0;
    const plate = p.reps > 0 ? set(Array.from({ length: p.reps }, (_, i) => p.romCm * (i === 0 ? 1 - s / 2 : i === 1 ? 1 + s / 2 : 1)), { romCm: p.romCm }) : null;
    const hands = replayCapture(c).metrics!;
    const out = decideByPlateRuler({
      leads: false,
      setsScale: true,
      loggedReps: cal.plateRuler.loggedReps,
      hands,
      plate: plate as unknown as typeof hands | null,
      report: rec,
      plateDiameterM: 0.45,
      remeasureHands: (f) =>
        replayCapture({ ...c, trackingDiagnostics: { ...c.trackingDiagnostics, calibration: { ...cal, positionScaleCorrection: (cal.positionScaleCorrection ?? 1) * f } } } as unknown as StoredCapture).metrics,
    });
    const w = sets[id];
    const pct = (a: number | null | undefined, b: number) => ((a as number) / b - 1) * 100;
    return { rule: out.decision.rule, reps: out.metrics!.repBreakdown.length, before: pct(hands.romCm, w.romCm), rom: pct(out.metrics!.romCm, w.romCm), mean: pct(out.metrics!.meanVelocityMps, w.meanVelocityMps), peak: pct(out.metrics!.peakVelocityMps, w.peakVelocityMps) };
  };

  it.each([1, 2, 3, 4])("back squat set %i: 5 of 5, range inside 2.5%, mean and peak inside 3.5% of the OVR", (n) => {
    const r = through(`2026-12-28-back-squat-set-${n}`);
    expect(r.rule).toBe("hands_count_plate_ruler");
    expect(r.reps).toBe(5);
    expect(Math.abs(r.before)).toBeGreaterThan(11);
    expect(Math.abs(r.rom)).toBeLessThan(2.5);
    expect(Math.abs(r.mean)).toBeLessThan(3.5);
    expect(Math.abs(r.peak)).toBeLessThan(3.5);
  });

  it.each([1, 2, 3])("RDL set %i: 8 of 8, range inside 3.5% of the OVR (it saved 8.8 to 23.2% out)", (n) => {
    const r = through(`2026-12-28-romanian-deadlift-set-${n}`);
    expect(r.rule).toBe("hands_count_plate_ruler");
    expect(r.reps).toBe(8);
    expect(Math.abs(r.before)).toBeGreaterThan(8.5);
    expect(Math.abs(r.rom)).toBeLessThan(3.5);
  });

  it("RDL set 4, where the plate's path gave no reps, reads exactly as it did", () => {
    const r = through("2026-12-28-romanian-deadlift-set-4");
    expect(r.rule).not.toBe("hands_count_plate_ruler");
    expect(r.rom).toBeCloseTo(r.before, 6);
  });
});
