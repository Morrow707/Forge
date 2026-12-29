/* A PROGRAM LAID ON CHOSEN WEEKDAYS UNTIL AN END DATE (2026-12-29). Scott: "Repeat every: then gives
 * me boxes for each day so if I select Monday it repeats every Monday, but if it's a super basic
 * program for gen pop I could click Monday Wednesday and Friday ... and then ask me when it wants to
 * end".
 *
 * Nothing new is stored. A layout is written as the assignment's own `durationWeeks` (how many times
 * the program's week pattern runs) and one `dateOverrides` entry per occurrence
 * ("<programDayId>@<calendarWeekNumber>"), so every calendar reader that already resolves an
 * occurrence through resolveAssignmentDate keeps working with no change. An occurrence that has no
 * place on the calendar (a rest day in weekday mode, a session past the end date, a day deleted on
 * its own) carries SKIPPED_OCCURRENCE, which resolveAssignmentDate reads as "not on the calendar".
 *
 * Pure: no database, no clock. Dates are ISO "YYYY-MM-DD" and weekdays are 0 = Sunday ... 6 = Saturday
 * (Date.getUTCDay). */

/** The dateOverrides value that takes one occurrence off the calendar. Never a date, so a reader
 * that sorts override values as dates must filter it out (throwing-workload.ts does). */
export const SKIPPED_OCCURRENCE = "skip";

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
/** The furthest a layout may run, so a typo in the end date cannot write thousands of rows. */
export const MAX_SCHEDULE_DAYS = 730;
/** The most times a program's week pattern may run in one layout (a one-day program, every day,
 * for two years). */
const MAX_CYCLES = MAX_SCHEDULE_DAYS + 1;

export function addDaysIso(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function weekdayOfIso(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

export function daysBetweenIso(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

export type ScheduleDay = {
  id: number;
  dayNumber: number;
  isRestDay: boolean;
  /** The one weekday the day's own title names ("Day 1, WK 1, Monday: Lower Body A"), if any. When
   * that weekday is ticked the day lands on it, not merely on the next ticked day: Scott's report
   * was a "Monday" day put on a Saturday. */
  namedWeekday?: number | null;
};
export type ScheduleWeek = { weekNumber: number; days: ScheduleDay[] };

export function occurrenceKey(programDayId: number, calendarWeekNumber: number): string {
  return `${programDayId}@${calendarWeekNumber}`;
}

/** Every occurrence of the program, in calendar order, for `cycles` runs of its week pattern: the
 * same order assignmentWeekOccurrences in storage.ts walks. */
export function occurrencesInOrder(
  weeks: ScheduleWeek[],
  cycles: number,
): { day: ScheduleDay; weekNumber: number; calendarWeekNumber: number; cycle: number }[] {
  const sorted = [...weeks].sort((a, b) => a.weekNumber - b.weekNumber);
  if (sorted.length === 0) return [];
  return Array.from({ length: cycles }, (_, cycle) =>
    sorted.flatMap((week) =>
      [...week.days]
        .sort((a, b) => a.dayNumber - b.dayNumber)
        .map((day) => ({ day, weekNumber: week.weekNumber, calendarWeekNumber: cycle * sorted.length + week.weekNumber, cycle })),
    ),
  ).flat();
}

export type LayOutInput = {
  weeks: ScheduleWeek[];
  /** The weekdays a session may land on; at least one. */
  weekdays: number[];
  /** The first date a session may land on. */
  from: string;
  /** The last date a session may land on. */
  endDate: string;
  /** Occurrences that keep the date they have: a logged workout, or a day before `from`.
   * Keyed by occurrenceKey. They take no slot. */
  fixed?: ReadonlyMap<string, string>;
};

export type LayOut = {
  durationWeeks: number;
  dateOverrides: Record<string, string>;
  /** How many sessions landed on a chosen weekday (fixed ones not counted). */
  placed: number;
  /** The last date a session landed on, or null when none did. */
  lastDate: string | null;
};

export class ScheduleError extends Error {}

/** Lay the program's sessions, in order, on the chosen weekdays from `from` through `endDate`. Rest
 * days take no slot (a "Monday, Wednesday, Friday" plan is three training days a week). The week
 * pattern repeats until the end date is reached, and at least as long as any fixed occurrence
 * needs, so a logged workout is never dropped by a shorter layout. */
export function layOutOnWeekdays(input: LayOutInput): LayOut {
  const weekdays = new Set(input.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d < DAYS_PER_WEEK));
  if (weekdays.size === 0) throw new ScheduleError("Pick at least one day of the week.");
  if (!ISO_DATE.test(input.from) || !ISO_DATE.test(input.endDate)) throw new ScheduleError("Pick an end date.");
  if (input.endDate < input.from) throw new ScheduleError("The end date is before the first day.");
  if (daysBetweenIso(input.from, input.endDate) > MAX_SCHEDULE_DAYS) {
    throw new ScheduleError("Pick an end date within two years.");
  }
  const sorted = [...input.weeks].sort((a, b) => a.weekNumber - b.weekNumber);
  const trainingDaysPerCycle = sorted.reduce((n, w) => n + w.days.filter((d) => !d.isRestDay).length, 0);
  if (trainingDaysPerCycle === 0) throw new ScheduleError("This program has no training days to place.");

  const fixed = input.fixed ?? new Map<string, string>();
  const weeksPerCycle = Math.max(1, sorted.length);
  const lastFixedCycle = Array.from(fixed.keys()).reduce((max, key) => {
    const calWeek = Number(key.split("@")[1]);
    return Number.isFinite(calWeek) ? Math.max(max, Math.ceil(calWeek / weeksPerCycle) - 1) : max;
  }, -1);

  const dateOverrides: Record<string, string> = {};
  let cursor = input.from;
  let placed = 0;
  let lastDate: string | null = null;
  let full = false;
  let cycles = 0;
  while (cycles < MAX_CYCLES && (!full || cycles <= lastFixedCycle)) {
    for (const { day, calendarWeekNumber } of occurrencesInOrder(sorted, cycles + 1).filter((o) => o.cycle === cycles)) {
      const key = occurrenceKey(day.id, calendarWeekNumber);
      const kept = fixed.get(key);
      if (kept) {
        dateOverrides[key] = kept;
        continue;
      }
      if (day.isRestDay || full) {
        dateOverrides[key] = SKIPPED_OCCURRENCE;
        continue;
      }
      const own = day.namedWeekday;
      const slot = nextWeekdayOnOrAfter(cursor, own != null && weekdays.has(own) ? new Set([own]) : weekdays);
      if (slot > input.endDate) {
        full = true;
        dateOverrides[key] = SKIPPED_OCCURRENCE;
        continue;
      }
      dateOverrides[key] = slot;
      placed++;
      lastDate = slot;
      cursor = addDaysIso(slot, 1);
    }
    cycles++;
    if (nextWeekdayOnOrAfter(cursor, weekdays) > input.endDate) full = true;
  }
  if (placed === 0 && fixed.size === 0) {
    throw new ScheduleError("None of those days falls before the end date.");
  }
  return { durationWeeks: cycles, dateOverrides, placed, lastDate };
}

function nextWeekdayOnOrAfter(iso: string, weekdays: ReadonlySet<number>): string {
  let date = iso;
  for (let i = 0; i < DAYS_PER_WEEK; i++) {
    if (weekdays.has(weekdayOfIso(date))) return date;
    date = addDaysIso(date, 1);
  }
  return date;
}

/** The weekday names a set of day titles carries ("Day 6, WK 1, Monday: Upper Body A"), so the
 * Repeat chips can start ticked on the days the program's author named. Whole words only, so
 * "Sunrise run" is not Sunday. */
export function weekdaysNamedIn(titles: readonly string[]): number[] {
  const names: [RegExp, number][] = [
    [/\bsun(day)?\b/i, 0],
    [/\bmon(day)?\b/i, 1],
    [/\btue(s|sday)?\b/i, 2],
    [/\bwed(nesday)?\b/i, 3],
    [/\bthu(r|rs|rsday)?\b/i, 4],
    [/\bfri(day)?\b/i, 5],
    [/\bsat(urday)?\b/i, 6],
  ];
  const found = new Set<number>();
  titles.forEach((title) => names.forEach(([re, day]) => re.test(title) && found.add(day)));
  return Array.from(found).sort((a, b) => a - b);
}

/** The one weekday a title names, or null when it names none or several. */
export function weekdayNamedIn(title: string): number | null {
  const named = weekdaysNamedIn([title]);
  return named.length === 1 ? named[0]! : null;
}

/** A program's weeks with each day's named weekday filled in from its title. */
export function withNamedWeekdays<D extends { id: number; dayNumber: number; isRestDay: boolean; title: string }>(
  weeks: { weekNumber: number; days: D[] }[],
): ScheduleWeek[] {
  return weeks.map((w) => ({
    weekNumber: w.weekNumber,
    days: w.days.map((d) => ({ id: d.id, dayNumber: d.dayNumber, isRestDay: d.isRestDay, namedWeekday: weekdayNamedIn(d.title) })),
  }));
}
