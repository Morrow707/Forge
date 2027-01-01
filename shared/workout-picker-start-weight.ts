/**
 * A suggested starting weight for a lift in the Workout Picker, from the person's OWN last logged
 * set of that exercise (Scott, 2027-01-01: "Starting weights in the Workout Picker").
 *
 * It is the last set carried to today's reps: an Epley estimate of what that set was worth,
 * brought back down to the top of today's rep range. It says nothing for a lift with no logged
 * weight, for a last set whose reps are not a plain number, or for work past the rep count the
 * estimate holds to. It never suggests more than a small rise over the last weight, because a set
 * of twelve does not prove a heavy set of three. Hand-logged weight only: no camera number is read.
 *
 * Every number is data, in workout-picker-rules.json under "startWeight".
 */
import RULES from "./workout-picker-rules.json";

const RULE = RULES.startWeight;
const KILOGRAM_UNITS: ReadonlySet<string> = new Set(["kg", "kgs"]);
const RANGE_MARKS = ["–", "—", " to "];
const NO_REPS = 0;

export type LastLoggedLift = { weight: number; unit: string | null; reps: string | null };
export type StartWeight = { weight: number; unit: string };

/** "8" is 8, "8-10" is 10 (the top of the range); "30 sec" or "AMRAP" is not a rep count. */
export function topOfReps(reps: string | null | undefined): number | null {
  const plain = RANGE_MARKS.reduce((text, mark) => text.split(mark).join("-"), (reps ?? "").trim());
  const parts = plain.split("-").map((part) => part.trim());
  const counts = parts.map((part) => Number(part));
  const whole = parts.every((part) => part.length > 0) && counts.every((count) => Number.isInteger(count) && count > NO_REPS);
  return whole ? Math.max(...counts) : null;
}

function plateStep(unit: string | null): number {
  return KILOGRAM_UNITS.has((unit ?? "").trim().toLowerCase()) ? RULE.stepKg : RULE.stepLb;
}

/** Today's suggested starting weight, or null when the person's log does not support one. */
export function startingWeightFor(last: LastLoggedLift | undefined, todayReps: string, lighter: boolean): StartWeight | null {
  if (!last || !Number.isFinite(last.weight) || last.weight <= NO_REPS) return null;
  const lastReps = topOfReps(last.reps);
  const todayTop = topOfReps(todayReps);
  if (lastReps === null || todayTop === null || lastReps > RULE.maxReps || todayTop > RULE.maxReps) return null;
  const worth = last.weight * (1 + lastReps / RULE.epleyDivisor);
  const carried = worth / (1 + todayTop / RULE.epleyDivisor);
  const ceiling = last.weight * (1 + RULE.maxRise);
  const eased = Math.min(carried, ceiling) * (lighter ? RULE.lighterShare : 1);
  const step = plateStep(last.unit);
  const rounded = Math.floor(eased / step) * step;
  return rounded > NO_REPS ? { weight: rounded, unit: last.unit ?? "" } : null;
}
