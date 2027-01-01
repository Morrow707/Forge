/* eslint-disable ts-patterns/no-magic-numbers -- a test's own measured figures */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { decideByPlateRuler, HANDS_AGREE_WITH_PLATE_HIGH, HANDS_AGREE_WITH_PLATE_LOW } from "./plate-ruler-read";
import type { PlateReaderReport } from "./plate-reader-runner";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";

/* THE BENCH FALLS BACK TO THE LIVE PLATE'S SCALE WHEN THE SAVED CLIP GIVES NO PLATE (round
 * forty-seven, 2026-12-29).
 *
 * Five bench sets were filmed into low sun. The saved-clip plate read found nothing, the blend was
 * led by a LiDAR distance at the feet, and the hands' reps were saved at a third to two thirds of
 * the sensor's range. The phone's live detector had boxed the plate all the while, at a size that
 * said the blended scale was 1.6 to 2.3 times too small. Rule 3 of decideByPlateRuler reads the
 * hands again at the live plate's scale when (a) the clip gave no usable plate, (b) the hands met
 * the logged count and (c) the live plate sits outside the band the hands and the plate must
 * agree within. Measured here on every bench take of 12-18, 12-22 and 12-29, with the clip read
 * taken away from all fifteen so the rule is asked on each. */
type Take = StoredCapture & { setId: string; exerciseName: string; loggedReps: number };
type Truth = { romCm: number; meanVelocityMps: number; peakVelocityMps: number };
const dir = join(process.cwd(), "client/src/lib/__fixtures__");
const load = (day: string) => {
  const raw = JSON.parse(readFileSync(join(dir, `ovr-2026-${day}-export.json`), "utf8")) as Take[] | Record<string, Take>;
  const truth = (JSON.parse(readFileSync(join(dir, `ovr-2026-${day}-truth.json`), "utf8")) as { sets: Record<string, Truth> }).sets;
  return (Array.isArray(raw) ? raw : Object.values(raw)).filter((c) => c.exerciseName === "Bench Press").map((c) => ({ c, truth: truth[c.setId] }));
};
const takes = ["12-18", "12-22", "12-29"].flatMap(load);
const BIAS = FITTED_OVERRIDES["Bench Press"]?.plateScaleBias ?? 1;
const NO_PLATE = { ruler: null, unavailableBecause: "no plate seen in the take" } as unknown as PlateReaderReport;

function ask(c: Take) {
  const cal = (c as unknown as { trackingDiagnostics: { calibration: { scaleFactor: number; positionScaleCorrection?: number | null; objectGate?: { plateScaleIfAdmitted?: number | null } } } }).trackingDiagnostics.calibration;
  const at = (factor: number) =>
    replayCapture({
      ...c,
      trackingDiagnostics: { ...(c as unknown as { trackingDiagnostics: object }).trackingDiagnostics, calibration: { ...cal, positionScaleCorrection: (cal.positionScaleCorrection ?? 1) * factor } },
    } as unknown as StoredCapture).metrics;
  const livePlate = cal.objectGate?.plateScaleIfAdmitted ?? null;
  const live = livePlate != null ? (livePlate * BIAS) / cal.scaleFactor : null;
  const hands = at(1);
  const read = decideByPlateRuler({ leads: true, loggedReps: c.loggedReps, hands, plate: null, report: NO_PLATE, plateDiameterM: 0.45, remeasureHands: at, livePlateOverTakeScale: live });
  return { live, hands, read };
}
const off = (value: number | null | undefined, truth: number) => Math.abs(((value ?? 0) / truth - 1) * 100);

describe("the bench falls back to the live plate's scale", () => {
  it("is asked on fifteen takes", () => expect(takes).toHaveLength(15));

  it("acts on sets 3, 4 and 5 of 2026-12-29 and on no other take", () => {
    const acted = takes.filter(({ c }) => ask(c).read.decision.rule === "hands_count_live_plate_scale").map(({ c }) => c.setId);
    expect(acted).toEqual(["2026-12-29-bench-set-3", "2026-12-29-bench-set-4", "2026-12-29-bench-set-5"]);
  });

  it.each(["2026-12-29-bench-set-3", "2026-12-29-bench-set-4", "2026-12-29-bench-set-5"])("%s reads closer to the sensor on range, mean and peak, at the same count", (id) => {
    const { c, truth } = takes.find((t) => t.c.setId === id)!;
    const { hands, read } = ask(c);
    const now = read.metrics!;
    expect(now.repBreakdown).toHaveLength(8);
    expect(off(now.romCm, truth.romCm)).toBeLessThan(off(hands?.romCm, truth.romCm) - 30);
    expect(off(now.romCm, truth.romCm)).toBeLessThan(23);
    expect(off(now.meanVelocityMps, truth.meanVelocityMps)).toBeLessThan(off(hands?.meanVelocityMps, truth.meanVelocityMps));
    expect(off(now.peakVelocityMps, truth.peakVelocityMps)).toBeLessThan(off(hands?.peakVelocityMps, truth.peakVelocityMps));
    expect(read.decision.handsRemeasuredBy).toBeGreaterThan(HANDS_AGREE_WITH_PLATE_HIGH);
  });

  it("leaves a take alone when the hands missed the count, however far off the live plate says the scale is", () => {
    const short = takes.filter(({ c }) => (ask(c).hands?.repBreakdown.length ?? 0) !== c.loggedReps);
    expect(short.map(({ c }) => c.setId)).toContain("2026-12-29-bench-set-1");
    short.forEach(({ c }) => {
      const { hands, read } = ask(c);
      expect(read.decision.rule, c.setId).toBe("hands_read_the_set");
      expect(read.metrics, c.setId).toBe(hands);
    });
  });

  it("leaves a take alone when the live plate is inside the band", () => {
    const inside = takes.filter(({ c }) => {
      const live = ask(c).live;
      return live != null && live >= HANDS_AGREE_WITH_PLATE_LOW && live <= HANDS_AGREE_WITH_PLATE_HIGH;
    });
    expect(inside.length).toBeGreaterThanOrEqual(9);
    inside.forEach(({ c }) => expect(ask(c).read.decision.rule, c.setId).toBe("hands_read_the_set"));
  });

  it("is never asked when the saved clip's plate read earned the set, and never on a lift that does not let the plate lead", () => {
    const { c } = takes.find((t) => t.c.setId === "2026-12-29-bench-set-5")!;
    const { hands } = ask(c);
    const notLeading = decideByPlateRuler({ leads: false, loggedReps: 8, hands, plate: null, report: NO_PLATE, plateDiameterM: 0.45, remeasureHands: () => null, livePlateOverTakeScale: 1.8 });
    expect(notLeading.metrics).toBe(hands);
    const noClipRead = decideByPlateRuler({ leads: true, loggedReps: 8, hands, plate: null, report: null, plateDiameterM: 0.45, remeasureHands: () => null, livePlateOverTakeScale: 1.8 });
    expect(noClipRead.metrics).toBe(hands);
  });
});
