import { describe, it, expect } from "vitest";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import record from "@shared/setting-steps-on-record.json";
import { romBucketForExercise } from "./exercise-camera-profile";
import { STEP_FIELDS, stepEarns, type StepField } from "./setting-step-gate";

/* A SETTINGS STEP SHIPS ONLY IF IT MAKES THE LIFT MORE ACCURATE ACROSS EVERY SET ON RECORD
 * (Scott, 2026-12-15: "only if it makes it more accurate, we're not just changing random shit").
 *
 * shared/setting-steps-on-record.json holds every scale setting the ledger replays, per lift, as
 * of 2026-12-15, and every step since. Two rules:
 *  1. The settings in the registry are exactly the baseline with the recorded steps applied, so no
 *     scale setting can change without a step on record.
 *  2. The latest step on each setting earns its place through stepEarns: average down, wobble not
 *     up, held out still better. A step that stops earning as sets are added reds here, and the
 *     round re-steps it instead of fitting the newest take. */

type Values = Record<string, Record<StepField, number>>;
type Step = { date: string; lift: string; field: StepField; from: number; to: number; why: string };
/** Round forty-one's two steps that were chosen on one day's takes. */
const BENCH_PLATE_BIAS_BEFORE = 1.05;
const BENCH_PLATE_BIAS_ROUND_41 = 1.06;
const ROW_3D_ROUND_41 = 0.196;
const ROW_3D_BEFORE = 0.198;
const baseline = record.baseline as Values;
const steps = record.steps as Step[];

const current = (lift: string): Record<string, number> =>
  cameraTunablesFor(lift, romBucketForExercise(lift)).values as unknown as Record<string, number>;

describe("a settings step must make the lift more accurate", () => {
  const lifts = [...new Set(ACCURACY_LEDGER.map((r) => r.exercise))];

  it("every lift in the ledger has a baseline", () => {
    expect(Object.keys(baseline).sort()).toEqual([...lifts].sort());
  });

  it.each(lifts)("%s: its scale settings are the baseline plus the recorded steps, nothing else", (lift) => {
    const expected: Record<string, number> = { ...baseline[lift] };
    steps.filter((s) => s.lift === lift).forEach((s) => {
      expect(expected[s.field], `${lift} ${s.field}: a step's "from" must be the value before it`).toBe(s.from);
      expected[s.field] = s.to;
    });
    const live = current(lift);
    STEP_FIELDS.forEach((f) => {
      expect(live[f], `${lift} ${f} changed with no step in shared/setting-steps-on-record.json`).toBe(expected[f]);
    });
  });

  const latest = new Map<string, Step>();
  steps.forEach((s) => latest.set(`${s.lift}|${s.field}`, s));
  it.each([...latest.values()].map((s) => [`${s.lift} ${s.field} ${s.from} -> ${s.to}`, s] as const))(
    "%s earns its place across every set on record",
    (_name, s) => {
      const rows = ACCURACY_LEDGER.filter((r) => r.exercise === s.lift);
      const verdict = stepEarns(rows, s.field, s.from, s.to);
      expect(verdict.earns, `${s.lift} ${s.field}: ${verdict.why}`).toBe(true);
    },
  );

  it("refuses round forty-one's bench step, which was chosen on one day's takes", () => {
    const rows = ACCURACY_LEDGER.filter((r) => r.exercise === "Bench Press");
    expect(stepEarns(rows, "plateScaleBias", BENCH_PLATE_BIAS_BEFORE, BENCH_PLATE_BIAS_ROUND_41).earns).toBe(false);
  });

  it("refuses a step that wins on average but adds wobble", () => {
    const rows = ACCURACY_LEDGER.filter((r) => r.exercise === "Single-Arm Dumbbell Row");
    const v = stepEarns(rows, "body3DCorrectedUncertainty", ROW_3D_ROUND_41, ROW_3D_BEFORE);
    expect(v.earns).toBe(false);
  });
});
