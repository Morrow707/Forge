/**
 * WHAT A FINISHED PROGRAM'S SUMMARY SAYS (2027-01-01).
 *
 * When every workout of a program the person added themselves is logged or behind them, the
 * Programs page shows what they did: workouts logged of those planned, sets logged, and the lifts
 * whose best set grew from the first session to the last. Every number is one the person typed
 * (weight and reps); no camera number is read. The settings are named here, not typed in the rule.
 */
import { estimatedOneRepMax } from "./strength-score";

/** A program shorter than this is a single session or two, not something to sum up. */
export const FEWEST_WORKOUTS_TO_SUM_UP = 4;
/** How long after its last day a finished program's summary is shown. */
export const SUMMARY_SHOWN_FOR_DAYS = 14;
/** How many lifts the summary names. */
export const MOST_LIFTS_NAMED = 3;
const WHOLE = 100;
const ONE_PLACE = 10;

export type LoggedSet = { exerciseName: string; date: string; weight: number; reps: number; unit: string };
export type LiftGain = {
  exerciseName: string;
  unit: string;
  first: { weight: number; reps: number };
  last: { weight: number; reps: number };
  /** How much the estimated best grew, in per cent, to one place. */
  gainPct: number;
};
export type ProgramSummary = { workoutsPlanned: number; workoutsLogged: number; setsLogged: number; lifts: LiftGain[] };

/** What a set is worth for comparing two sets of one lift: the estimated max where the reps allow
 * one, the weight itself otherwise. */
const worth = (s: LoggedSet): number => estimatedOneRepMax(s.weight, s.reps) ?? s.weight;
const bestOf = (sets: LoggedSet[]): LoggedSet => sets.reduce((best, s) => (worth(s) > worth(best) ? s : best));

function gainFor(exerciseName: string, sets: LoggedSet[]): LiftGain | null {
  const dates = [...new Set(sets.map((s) => s.date))].sort();
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  if (firstDate === undefined || lastDate === undefined || firstDate === lastDate) return null;
  const first = bestOf(sets.filter((s) => s.date === firstDate));
  // Two units on one lift cannot be compared; the first session's unit is the lift's.
  const lastSets = sets.filter((s) => s.date === lastDate && s.unit === first.unit);
  if (lastSets.length === 0) return null;
  const last = bestOf(lastSets);
  const grew = worth(last) / worth(first) - 1;
  if (!(grew > 0)) return null;
  return {
    exerciseName,
    unit: first.unit,
    first: { weight: first.weight, reps: first.reps },
    last: { weight: last.weight, reps: last.reps },
    gainPct: Math.round(grew * WHOLE * ONE_PLACE) / ONE_PLACE,
  };
}

/** The summary of one program from its planned count, the dates logged and every set typed. */
export function summarizeProgram(workoutsPlanned: number, workoutsLogged: number, sets: readonly LoggedSet[]): ProgramSummary {
  const usable = sets.filter((s) => s.weight > 0 && s.reps > 0);
  const byLift = usable.reduce((map, s) => map.set(s.exerciseName, [...(map.get(s.exerciseName) ?? []), s]), new Map<string, LoggedSet[]>());
  const lifts = [...byLift.entries()]
    .map(([name, mine]) => gainFor(name, mine))
    .filter((g): g is LiftGain => g !== null)
    .sort((a, b) => b.gainPct - a.gainPct)
    .slice(0, MOST_LIFTS_NAMED);
  return { workoutsPlanned, workoutsLogged, setsLogged: usable.length, lifts };
}
