/**
 * WHAT THE PERSON HAS TRAINED LEAST LATELY (2027-01-01), for the Workout Picker's one-line hint:
 * "You last trained legs 9 days ago." It reads the date of the last logged set of each exercise
 * (the picker already has it) and the muscle each exercise trains. A person with no logged sets
 * gets no hint. The body areas and the number of days that counts as a while are data in
 * workout-picker-rules.json under "balance".
 */
import RULES from "./workout-picker-rules.json";
import type { PickerAreaId, PreparedExercise } from "./workout-picker";

const BALANCE = RULES.balance;
const MS_PER_DAY = 86_400_000;

export type StaleArea = { area: PickerAreaId; days: number | null };

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);

/** The body area trained longest ago (or never, in the days the history covers), when that is
 * at least a week; null when every area was trained lately or nothing is logged at all. */
export function stalestArea(lib: readonly PreparedExercise[], last: Readonly<Record<string, { date: string }>>, today: string): StaleArea | null {
  if (Object.keys(last).length === 0) return null;
  const muscleOf = new Map(lib.map((e) => [String(e.id), e.m]));
  const lastByMuscle = Object.entries(last).reduce((seen, [id, lift]) => {
    const muscle = muscleOf.get(id);
    if (!muscle || (seen.get(muscle) ?? "") >= lift.date) return seen;
    return new Map(seen).set(muscle, lift.date);
  }, new Map<string, string>());
  const areas = Object.entries(BALANCE.areas).map(([area, muscles]): StaleArea => {
    const latest = muscles.map((m) => lastByMuscle.get(m) ?? "").sort().at(-1) ?? "";
    return { area: area as PickerAreaId, days: latest ? daysBetween(latest, today) : null };
  });
  const since = (a: StaleArea) => a.days ?? Number.POSITIVE_INFINITY;
  const stalest = areas.reduce((worst, a) => (since(a) > since(worst) ? a : worst));
  return since(stalest) >= BALANCE.staleDays ? stalest : null;
}
