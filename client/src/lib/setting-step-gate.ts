/* A SETTINGS STEP SHIPS ONLY IF IT MAKES THE LIFT MORE ACCURATE ACROSS EVERY SET ON RECORD.
 *
 * Scott, 2026-12-15: "yes to number 7 but only if it makes it more accurate, we're not just
 * changing random shit, it has to make it more accurate." Measured the same day: two of round
 * forty-one's three steps (bench plateScaleBias 1.05 -> 1.06, row body3D 0.198 -> 0.196) were
 * chosen on that day's takes and made the lift's average over all its sets WORSE. That is the
 * "start high, get close, start over" circle: a step fitted to one take's wobble.
 *
 * Three conditions, all measured through the ledger replay (the same blend the phone runs):
 *  1. the average error over every set of the lift goes DOWN;
 *  2. the take-to-take wobble does not go UP (consistency is the point, Scott: "we lose integrity,
 *     accuracy, and consistency if the camera keeps resetting");
 *  3. held out: choosing between the old and new value on every set but one, then scoring the
 *     one left out, still beats the old value. A step that only wins because it was fitted to the
 *     sets it is scored on fails here.
 *
 * Rule #7 still holds (a step every take); this decides WHICH step: one that earns all three.
 * Range of motion only, which is what the ledger pins. */
import type { LedgerRow } from "@shared/accuracy-ledger";
import { standingOf } from "@shared/lift-standing";
import { errorPctFor, type LedgerSettingsPatch } from "./ledger-replay";

export const STEP_FIELDS = [
  "heightRulerUncertainty",
  "biacromialToleranceFraction",
  "depthRulerUncertainty",
  "body3DCorrectedUncertainty",
  "plateScaleBias",
] as const;
export type StepField = (typeof STEP_FIELDS)[number];

export type StepEarns = {
  readonly earns: boolean;
  readonly sets: number;
  readonly averageBefore: number;
  readonly averageAfter: number;
  readonly wobbleBefore: number;
  readonly wobbleAfter: number;
  readonly heldOut: number;
  readonly why: string;
};

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Two decimals: the precision the ledger pins `liveErrorPct` to. */
const DECIMALS = 2;
const round2 = (n: number): number => Number(n.toFixed(DECIMALS));

export function stepEarns(rows: readonly LedgerRow[], field: StepField, from: number, to: number): StepEarns {
  if (rows.length === 0) throw new Error("a step needs sets on record to be judged");
  const at = (v: number): number[] => rows.map((r) => errorPctFor(r, { [field]: v } as LedgerSettingsPatch));
  const before = at(from);
  const after = at(to);
  const sb = standingOf(before);
  const sa = standingOf(after);
  const absB = before.map(Math.abs);
  const absA = after.map(Math.abs);
  // Held out: for each set, pick old or new on the OTHER sets, score it on this one.
  const heldOut = mean(
    rows.map((_, i) => {
      const others = (xs: number[]): number => xs.reduce((a, e, j) => (j === i ? a : a + e), 0);
      return others(absA) < others(absB) ? absA[i] : absB[i];
    }),
  );
  const failures: string[] = [];
  if (!(sa.meanAbsPct < sb.meanAbsPct)) failures.push(`average ${sb.meanAbsPct}% -> ${sa.meanAbsPct}% is not lower`);
  if (sa.spreadPct > sb.spreadPct) failures.push(`wobble ${sb.spreadPct}% -> ${sa.spreadPct}% went up`);
  if (!(round2(heldOut) < sb.meanAbsPct)) failures.push(`held out ${round2(heldOut)}% does not beat ${sb.meanAbsPct}%`);
  return {
    earns: failures.length === 0,
    sets: rows.length,
    averageBefore: sb.meanAbsPct,
    averageAfter: sa.meanAbsPct,
    wobbleBefore: sb.spreadPct,
    wobbleAfter: sa.spreadPct,
    heldOut: round2(heldOut),
    why: failures.length === 0
      ? `average ${sb.meanAbsPct}% -> ${sa.meanAbsPct}%, wobble ${sb.spreadPct}% -> ${sa.spreadPct}%, held out ${round2(heldOut)}% over ${rows.length} sets`
      : failures.join("; "),
  };
}
