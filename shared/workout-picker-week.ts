/**
 * THE WORKOUT PICKER BUILDS A WHOLE WEEK (2027-01-01).
 *
 * Pick how many days and it lays out a split: two or three days are full-body days, four is
 * upper and lower twice, five is push, pull, legs, upper, lower. Each day is built by the same
 * rules as one session (shared/workout-picker.ts), and a lift picked for an earlier day counts as
 * done lately for the later ones, so the week does not repeat itself. The splits, and how the
 * days spread across the week, are data in workout-picker-rules.json under "week".
 */
import RULES from "./workout-picker-rules.json";
import { PICKER_AREAS, buildWorkout, workoutName, type PickerAreaId, type PickerChoices, type PickerContext, type PickerWorkout, type PreparedExercise } from "./workout-picker";

const WEEK = RULES.week;
const MS_PER_DAY = 86_400_000;
const ISO_DAY_LENGTH = "2027-01-01".length;

/** The day counts a week can be built for, fewest first. */
export const PICKER_WEEK_DAYS: readonly number[] = WEEK.days;
export const DEFAULT_WEEK_DAYS: number = WEEK.defaultDays;

const AREA_IDS = new Set<string>(PICKER_AREAS.map((a) => a.id));
const table = <T>(rows: Record<string, T[]>, days: number): T[] => rows[String(days)] ?? rows[String(DEFAULT_WEEK_DAYS)] ?? [];

/** The body area of each day of a week with that many days. */
export function weekPlan(days: number): PickerAreaId[] {
  return table(WEEK.splits, days).filter((a): a is PickerAreaId => AREA_IDS.has(a));
}

/** The calendar date of each day, spread through the week from the start date. */
export function weekDates(start: string, days: number): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  return table(WEEK.offsets, days).map((offset) => new Date(first + offset * MS_PER_DAY).toISOString().slice(0, ISO_DAY_LENGTH));
}

export type PickedDay = { name: string; choices: PickerChoices; workout: PickerWorkout };

/** One session per day of the plan. `shuffles` moves one day's own shuffle without the others. */
export function buildWeek(lib: readonly PreparedExercise[], choices: PickerChoices, days: number, ctx: PickerContext = {}, shuffles: readonly number[] = []): PickedDay[] {
  const start: { built: PickedDay[]; done: Set<string> } = { built: [], done: new Set(ctx.recentBases ?? []) };
  return weekPlan(days).reduce((acc, area, at) => {
    const dayChoices: PickerChoices = { ...choices, area, seed: choices.seed + at + (shuffles[at] ?? 0) * days };
    const workout = buildWorkout(lib, dayChoices, { recentBases: acc.done });
    const done = new Set([...acc.done, ...workout.items.map((it) => it.e.base)]);
    return { built: [...acc.built, { name: `Day ${at + 1}: ${workoutName(dayChoices)}`, choices: dayChoices, workout }], done };
  }, start).built;
}

/** The week's name when it is saved: "3 days a week, 45 min". */
export const weekName = (choices: PickerChoices, days: number): string => `${days} days a week, ${choices.minutes} min`;

/** The workout of the day: the person's own level, goal and equipment, with the body area taken
 * from the day's place in a seven-day rotation and the picks from the date, so it is the same
 * all day and different tomorrow. */
export function workoutOfTheDay(choices: PickerChoices, date: string): PickerChoices {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY);
  const rotation = WEEK.rotation.filter((a): a is PickerAreaId => AREA_IDS.has(a));
  return { ...choices, area: rotation[day % rotation.length] ?? choices.area, seed: day, lighter: false, part: "all", focus: "" };
}
