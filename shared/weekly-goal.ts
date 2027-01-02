/**
 * THE WEEKLY GOAL (2027-01-01): how many workouts a week a person means to do, and how the week is
 * going. A week runs Monday to Sunday on the person's own calendar. A day counts once, however
 * many workouts were logged on it. The streak is how many full weeks in a row, ending with last
 * week, met the goal; this week joins it once it has met the goal too.
 */
export const FEWEST_WORKOUTS_A_WEEK = 1;
export const MOST_WORKOUTS_A_WEEK = 7;
/** How far back the streak is read. */
export const WEEKS_OF_HISTORY = 12;
const DAYS_IN_A_WEEK = 7;
const MS_IN_A_DAY = 86_400_000;
const MONDAY = 1;
const ISO_DATE_LENGTH = 10;

const atNoonUtc = (iso: string): Date => new Date(`${iso}T12:00:00Z`);
const isoOf = (d: Date): string => d.toISOString().slice(0, ISO_DATE_LENGTH);
export const addDays = (iso: string, days: number): string => isoOf(new Date(atNoonUtc(iso).getTime() + days * MS_IN_A_DAY));

/** The Monday of the week a date falls in. */
export function weekStartOf(iso: string): string {
  const day = atNoonUtc(iso).getUTCDay();
  const sinceMonday = (day + DAYS_IN_A_WEEK - MONDAY) % DAYS_IN_A_WEEK;
  return addDays(iso, -sinceMonday);
}

export type WeeklyGoalProgress = {
  goal: number | null;
  weekStart: string;
  /** Days this week with a workout logged. */
  thisWeek: number;
  met: boolean;
  /** Full weeks in a row that met the goal, this week included once it has. */
  weeksInARow: number;
};

/** How the week is going against the goal, from the dates a workout was logged on. */
export function weeklyGoalProgress(goal: number | null, today: string, loggedDates: readonly string[]): WeeklyGoalProgress {
  const weekStart = weekStartOf(today);
  const days = new Set(loggedDates.filter((d) => d <= today));
  const inWeek = (start: string): number => [...days].filter((d) => d >= start && d < addDays(start, DAYS_IN_A_WEEK)).length;
  const thisWeek = inWeek(weekStart);
  if (goal === null) return { goal, weekStart, thisWeek, met: false, weeksInARow: 0 };
  const met = thisWeek >= goal;
  const earlier = Array.from({ length: WEEKS_OF_HISTORY }, (_, at) => addDays(weekStart, -(at + 1) * DAYS_IN_A_WEEK));
  const firstMiss = earlier.findIndex((start) => inWeek(start) < goal);
  const before = firstMiss === -1 ? earlier.length : firstMiss;
  return { goal, weekStart, thisWeek, met, weeksInARow: before + (met ? 1 : 0) };
}
