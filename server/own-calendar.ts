/* CHANGING YOUR OWN CALENDAR (2026-12-10). Scott: "we have the option to add things to our
 * calendar, but no option to once something is on our calendar, to remove it or change days."
 *
 * Two acts, both on a program the reader put on their OWN calendar (athlete, coach or admin;
 * the assignment's athlete and its assigner are the same account). A program a coach assigned
 * to an athlete is the coach's and is not changed here.
 *
 *   MOVE A DAY     one occurrence of a program day gets a new date. Stored in the assignment's
 *                  dateOverrides under "<program_day_id>@<calendar week>", so the second time
 *                  through a repeated program can be moved without moving the first.
 *                  A day that already has a log stays where it was done.
 *   REMOVE         nothing logged: the assignment row is deleted. Something logged: the row is
 *                  kept with endedOn, so the logged days and their numbers stay and every later
 *                  day stops being scheduled (resolveAssignmentDate returns null past it).
 *
 * A COACH DOES THE SAME FOR A ROSTER ATHLETE (same day, Scott: "build the coach one too, move or
 * remove an athlete's program"): the programs the coach's staff assigned to that athlete, for an
 * athlete in the coach's ordinary scope. A program the athlete added themselves stays the
 * athlete's. A parked (held) athlete's days are not moved (the hold refusal names the hold); the
 * program can still be removed. The athlete gets one notification saying what changed.
 *
 * Nothing here is a camera number and nothing a set recorded is ever deleted. */
import type { Express, Request } from "express";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { formatISO } from "date-fns";
import { db } from "./db";
import { notifyUser } from "./notify";
import { requireAuth, requireRole } from "./auth";
import { assignmentWeekOccurrences, occurrenceOverrideKey, reconcileOverlappingAssignments, resolveAssignmentDate, storage } from "./storage";
import {
  CAMERA_DERIVED_SET_COLUMNS,
  assignments,
  exercises,
  skillAssignments,
  skillDayLogs,
  skillSessionLogs,
  workoutLogEntries,
  workoutLogWarmups,
  workoutLogs,
  workoutSetEntries,
} from "@shared/schema";
import { ROLES_THAT_FILM_THEIR_OWN_TRAINING } from "@shared/roles-that-film-their-own-training";
import { FEWEST_WORKOUTS_TO_SUM_UP, SUMMARY_SHOWN_FOR_DAYS, summarizeProgram } from "@shared/program-summary";
import {
  SKIPPED_OCCURRENCE,
  ScheduleError,
  addDaysIso,
  layOutOnWeekdays,
  occurrenceKey,
  occurrencesInOrder,
  withNamedWeekdays,
  type ScheduleWeek,
} from "@shared/weekday-schedule";

const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
// A calendar date as the app sends it. Accepts "2026-12-10"; rejects "12/10/2026" and "2026-12-10T08:00".
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_LENGTH = 10;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
/** How many upcoming days of one program the list carries. A 12-week, 6-day program is 72. */
const MAX_DAYS_LISTED = 120;

export type OwnCalendarKind = "exercise" | "skill";

export type OwnCalendarDay = {
  programDayId: number;
  calendarWeekNumber: number;
  date: string;
  title: string;
  isRestDay: boolean;
  logged: boolean;
  /** Another program shown on this date in place of this day: a rest day is not shown when
   * another program trains that date (every training day shows). Null when this day is showing. */
  hiddenBy: string | null;
};

export type OwnCalendarProgram = {
  kind: OwnCalendarKind;
  assignmentId: number;
  programName: string;
  /** Days already logged anywhere in the program. More than zero means Remove keeps them. */
  loggedDays: number;
  /** Today and later, in date order. */
  upcoming: OwnCalendarDay[];
};

/** Whose calendar, and whose assignments on it may be changed: the reader's own (they assigned
 * it to themselves), or a roster athlete's as assigned by anyone on the coach's staff. */
export type CalendarScope = { athleteId: number; assignerIds: number[] };

export const ownScope = (userId: number): CalendarScope => ({ athleteId: userId, assignerIds: [userId] });

type Occurrence = Omit<OwnCalendarDay, "hiddenBy">;

type LoadedAssignment = {
  kind: OwnCalendarKind;
  id: number;
  /** The program (exercise) or skill program the assignment runs. */
  programId: number;
  programName: string;
  startDate: string;
  /** The program's own week pattern, for laying it out again. */
  weeks: ScheduleWeek[];
  /** Exercise programs only: carried onto a copy. */
  correctivesEnabled: boolean;
  dateOverrides: Record<string, string> | null;
  occurrences: Occurrence[];
  /** Days with something recorded on them: a set, a warm-up tick, or marked complete. */
  loggedKeys: Set<string>;
  /** Log rows with nothing on them (opening a day creates one), by day and date. They move with
   * the day and never stop a program being deleted. */
  emptyLogIds: Map<string, number>;
  /** True when a skill session was recorded against the assignment with no day log beside it. */
  hasLooseSessions: boolean;
  /** Already removed from the calendar (endedOn set): its logged days still show, nothing is left to change. */
  ended: boolean;
};

class OwnCalendarError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const isoOf = (date: Date) => formatISO(date, { representation: "date" });
const logKey = (programDayId: number, date: string) => `${programDayId}|${date}`;
const utcToday = () => new Date().toISOString().slice(0, ISO_DATE_LENGTH);

function dayBefore(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) - MS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);
}

type ProgramShape = {
  name: string;
  weeks: { weekNumber: number; days: { id: number; dayNumber: number; title: string; isRestDay: boolean }[] }[];
};

function occurrencesOf(
  assignment: { startDate: string; durationWeeks: number; dateOverrides: Record<string, string> | null; endedOn: string | null },
  program: ProgramShape,
  loggedKeys: Set<string>,
): Occurrence[] {
  const weeks = [...program.weeks].sort((x, y) => x.weekNumber - y.weekNumber);
  return Array.from(assignmentWeekOccurrences(weeks, assignment.durationWeeks))
    .flatMap(({ week, calendarWeekNumber, isFirstCycle }) =>
      week.days.flatMap((day): Occurrence[] => {
        const date = resolveAssignmentDate(assignment, calendarWeekNumber, day.dayNumber, day.id, isFirstCycle);
        if (!date) return [];
        const iso = isoOf(date);
        return [
          {
            programDayId: day.id,
            calendarWeekNumber,
            date: iso,
            title: day.title,
            isRestDay: day.isRestDay,
            logged: loggedKeys.has(logKey(day.id, iso)),
          },
        ];
      }),
    )
    .sort((x, y) => x.date.localeCompare(y.date) || x.calendarWeekNumber - y.calendarWeekNumber);
}

const programWith = { with: { weeks: { with: { days: true } } } } as const;

/** Which of these workout logs hold anything: a set with reps, weight, a clip or a camera number,
 * or a warm-up tick. Opening a day saves an empty log, which is not a workout. */
async function logsWithSomethingRecorded(logIds: number[]): Promise<Set<number>> {
  if (logIds.length === 0) return new Set();
  const sets = await db
    .select({ logId: workoutLogEntries.workoutLogId, set: workoutSetEntries })
    .from(workoutSetEntries)
    .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
    .where(inArray(workoutLogEntries.workoutLogId, logIds));
  const warmups = await db
    .select({ logId: workoutLogWarmups.workoutLogId })
    .from(workoutLogWarmups)
    .where(inArray(workoutLogWarmups.workoutLogId, logIds));
  const recorded = (set: typeof workoutSetEntries.$inferSelect) =>
    Boolean(set.reps) ||
    Boolean(set.weight) ||
    Boolean(set.formCheckVideoUrl) ||
    CAMERA_DERIVED_SET_COLUMNS.some((column) => set[column] != null);
  return new Set([...sets.filter((r) => recorded(r.set)).map((r) => r.logId), ...warmups.map((w) => w.logId)]);
}

async function loadOwnExercise(scope: CalendarScope, assignmentId?: number): Promise<LoadedAssignment[]> {
  const rows = await db.query.assignments.findMany({
    where: and(
      eq(assignments.athleteId, scope.athleteId),
      inArray(assignments.coachId, scope.assignerIds),
      assignmentId == null ? undefined : eq(assignments.id, assignmentId),
    ),
    with: { program: programWith },
  });
  return Promise.all(
    rows.map(async (a): Promise<LoadedAssignment> => {
      const logs = await db
        .select({ id: workoutLogs.id, programDayId: workoutLogs.programDayId, date: workoutLogs.date, completed: workoutLogs.completed })
        .from(workoutLogs)
        .where(eq(workoutLogs.assignmentId, a.id));
      const withContent = await logsWithSomethingRecorded(logs.map((l) => l.id));
      const real = logs.filter((l) => l.completed || withContent.has(l.id));
      const loggedKeys = new Set(real.map((l) => logKey(l.programDayId, l.date)));
      const emptyLogIds = new Map(
        logs.filter((l) => !l.completed && !withContent.has(l.id)).map((l) => [logKey(l.programDayId, l.date), l.id]),
      );
      return {
        kind: "exercise",
        id: a.id,
        programId: a.programId,
        programName: a.program.name,
        startDate: a.startDate,
        weeks: withNamedWeekdays(a.program.weeks),
        correctivesEnabled: a.correctivesEnabled,
        dateOverrides: a.dateOverrides ?? null,
        occurrences: occurrencesOf(a, a.program, loggedKeys),
        loggedKeys,
        emptyLogIds,
        hasLooseSessions: false,
        ended: a.endedOn != null,
      };
    }),
  );
}

async function loadOwnSkill(scope: CalendarScope, assignmentId?: number): Promise<LoadedAssignment[]> {
  const rows = await db.query.skillAssignments.findMany({
    where: and(
      eq(skillAssignments.athleteId, scope.athleteId),
      inArray(skillAssignments.coachId, scope.assignerIds),
      assignmentId == null ? undefined : eq(skillAssignments.id, assignmentId),
    ),
    with: { program: programWith },
  });
  return Promise.all(
    rows.map(async (a): Promise<LoadedAssignment> => {
      const logs = await db
        .select({ id: skillDayLogs.id, programDayId: skillDayLogs.skillProgramDayId, date: skillDayLogs.date, completed: skillDayLogs.completed })
        .from(skillDayLogs)
        .where(eq(skillDayLogs.skillAssignmentId, a.id));
      const sessions = await db
        .select({ skillDayLogId: skillSessionLogs.skillDayLogId })
        .from(skillSessionLogs)
        .where(eq(skillSessionLogs.skillAssignmentId, a.id));
      const withSession = new Set(sessions.map((x) => x.skillDayLogId));
      const real = logs.filter((l) => l.completed || withSession.has(l.id));
      const loggedKeys = new Set(real.map((l) => logKey(l.programDayId, l.date)));
      const emptyLogIds = new Map(
        logs.filter((l) => !l.completed && !withSession.has(l.id)).map((l) => [logKey(l.programDayId, l.date), l.id]),
      );
      return {
        kind: "skill",
        id: a.id,
        programId: a.skillProgramId,
        programName: a.program.name,
        startDate: a.startDate,
        weeks: withNamedWeekdays(a.program.weeks),
        correctivesEnabled: false,
        dateOverrides: a.dateOverrides ?? null,
        occurrences: occurrencesOf(a, a.program, loggedKeys),
        loggedKeys,
        emptyLogIds,
        // A recorded drill with no day beside it still counts as something logged.
        hasLooseSessions: sessions.some((x) => x.skillDayLogId == null),
        ended: a.endedOn != null,
      };
    }),
  );
}

/** Every program the reader put on their own calendar, or the one named. */
async function loadOwn(scope: CalendarScope, only?: { kind: OwnCalendarKind; assignmentId: number }): Promise<LoadedAssignment[]> {
  if (only) return only.kind === "exercise" ? loadOwnExercise(scope, only.assignmentId) : loadOwnSkill(scope, only.assignmentId);
  const [exercise, skill] = await Promise.all([loadOwnExercise(scope), loadOwnSkill(scope)]);
  return [...exercise, ...skill];
}

/** Which strength programs the calendar shows on each date, by the rule the calendar itself applies
 * (reconcileOverlappingAssignments in storage.ts): every training day shows; a rest day shows only
 * when nothing else trains that date. Every program on the reader's calendar counts, a coach's
 * included. */
async function programsShownOnEachDate(userId: number): Promise<Map<string, { assignmentId: number; programName: string }[]>> {
  const rows = await db.query.assignments.findMany({
    where: eq(assignments.athleteId, userId),
    with: { program: programWith },
  });
  const none = new Set<string>();
  const entries = rows.flatMap((a) =>
    occurrencesOf(a, a.program, none).map((o) => ({ ...o, assignmentId: a.id, programName: a.program.name })),
  );
  const createdAt = new Map(rows.map((a) => [a.id, new Date(a.createdAt)]));
  return reconcileOverlappingAssignments(entries, (e) => e.date, createdAt).reduce((shown, e) => {
    shown.set(e.date, [...(shown.get(e.date) ?? []), { assignmentId: e.assignmentId, programName: e.programName }]);
    return shown;
  }, new Map<string, { assignmentId: number; programName: string }[]>());
}

export async function listOwnCalendarPrograms(scope: CalendarScope, today: string): Promise<OwnCalendarProgram[]> {
  const [loaded, shown] = await Promise.all([loadOwn(scope), programsShownOnEachDate(scope.athleteId)]);
  const hiddenBy = (a: LoadedAssignment, date: string): string | null => {
    if (a.kind !== "exercise") return null;
    const onDate = shown.get(date) ?? [];
    return onDate.length > 0 && !onDate.some((p) => p.assignmentId === a.id) ? onDate[0]!.programName : null;
  };
  return loaded
    .filter((a) => !a.ended)
    .map((a) => ({
      kind: a.kind,
      assignmentId: a.id,
      programName: a.programName,
      loggedDays: a.loggedKeys.size + (a.hasLooseSessions ? 1 : 0),
      upcoming: a.occurrences
        .filter((o) => o.date >= today)
        .slice(0, MAX_DAYS_LISTED)
        .map((o) => ({ ...o, hiddenBy: hiddenBy(a, o.date) })),
    }))
    // A program with nothing left on the calendar from today has nothing to move or remove.
    .filter((p) => p.upcoming.length > 0)
    .sort((a, b) => a.upcoming[0]!.date.localeCompare(b.upcoming[0]!.date));
}

async function saveOverrides(kind: OwnCalendarKind, id: number, dateOverrides: Record<string, string>) {
  if (kind === "exercise") await db.update(assignments).set({ dateOverrides }).where(eq(assignments.id, id));
  else await db.update(skillAssignments).set({ dateOverrides }).where(eq(skillAssignments.id, id));
}

async function carryEmptyLog(kind: OwnCalendarKind, logId: number, toDate: string) {
  try {
    if (kind === "exercise") await db.update(workoutLogs).set({ date: toDate }).where(eq(workoutLogs.id, logId));
    else await db.update(skillDayLogs).set({ date: toDate }).where(eq(skillDayLogs.id, logId));
  } catch {
    // The new date already has a log for this day: the empty one has nothing to keep.
    if (kind === "exercise") await db.delete(workoutLogs).where(eq(workoutLogs.id, logId));
    else await db.delete(skillDayLogs).where(eq(skillDayLogs.id, logId));
  }
}

export async function moveOwnCalendarDay(
  scope: CalendarScope,
  input: { kind: OwnCalendarKind; assignmentId: number; programDayId: number; calendarWeekNumber: number; toDate: string },
): Promise<{ date: string; title: string; programName: string; moved: boolean }> {
  const [a] = await loadOwn(scope, input);
  if (!a || a.ended) throw new OwnCalendarError(NOT_FOUND, "That program is not on your calendar.");
  const day = a.occurrences.find(
    (o) => o.programDayId === input.programDayId && o.calendarWeekNumber === input.calendarWeekNumber,
  );
  if (!day) throw new OwnCalendarError(NOT_FOUND, "That day is not on your calendar.");
  if (day.logged) {
    throw new OwnCalendarError(CONFLICT, "That day already has a workout logged, so it stays on the day you did it.");
  }
  const told = { title: day.title, programName: a.programName };
  if (day.date === input.toDate) return { date: day.date, ...told, moved: false };
  // The day's address is program day + date, so two visits of the same day cannot share a date.
  const clash = a.occurrences.some(
    (o) => o.programDayId === input.programDayId && o.calendarWeekNumber !== input.calendarWeekNumber && o.date === input.toDate,
  );
  if (clash || a.loggedKeys.has(logKey(input.programDayId, input.toDate))) {
    throw new OwnCalendarError(CONFLICT, "This same session is already on that date. Pick another day.");
  }
  await saveOverrides(a.kind, a.id, {
    ...(a.dateOverrides ?? {}),
    [occurrenceOverrideKey(input.programDayId, input.calendarWeekNumber)]: input.toDate,
  });
  // A day that was only opened has an empty log on its old date; it goes with the day.
  const emptyLogId = a.emptyLogIds.get(logKey(input.programDayId, day.date));
  if (emptyLogId != null) await carryEmptyLog(a.kind, emptyLogId, input.toDate);
  return { date: input.toDate, ...told, moved: true };
}

export async function removeOwnCalendarProgram(
  scope: CalendarScope,
  input: { kind: OwnCalendarKind; assignmentId: number },
  today: string,
): Promise<({ outcome: "deleted" } | { outcome: "ended"; endedOn: string; keptLoggedDays: number }) & { programName: string }> {
  const [a] = await loadOwn(scope, input);
  if (!a || a.ended) throw new OwnCalendarError(NOT_FOUND, "That program is not on your calendar.");
  const loggedDates = Array.from(a.loggedKeys, (k) => k.split("|")[1]!).sort();
  if (loggedDates.length === 0 && !a.hasLooseSessions) {
    if (a.kind === "exercise") await db.delete(assignments).where(eq(assignments.id, a.id));
    else await db.delete(skillAssignments).where(eq(skillAssignments.id, a.id));
    return { outcome: "deleted", programName: a.programName };
  }
  // Keep everything through the last logged day; nothing from today on unless it was logged.
  const yesterday = dayBefore(today);
  const lastLogged = loggedDates[loggedDates.length - 1];
  const endedOn = lastLogged && lastLogged > yesterday ? lastLogged : yesterday;
  if (a.kind === "exercise") await db.update(assignments).set({ endedOn }).where(eq(assignments.id, a.id));
  else await db.update(skillAssignments).set({ endedOn }).where(eq(skillAssignments.id, a.id));
  return { outcome: "ended", endedOn, keptLoggedDays: loggedDates.length, programName: a.programName };
}

// ---------- Repeat, skip a week, delete, swap, copy (2026-12-29) ----------
// Scott, on the calendar's three-line menu: "Change day, repeat ... then gives me boxes for each
// day ... then ask me when it wants to end ... then give me another button to delete". Every act
// below writes only `durationWeeks` and `dateOverrides` (or creates an assignment the same way an
// add does), so the calendar readers need no change. A day with a workout logged never moves and
// is never taken off the calendar.

async function saveLayout(kind: OwnCalendarKind, id: number, patch: { dateOverrides: Record<string, string>; durationWeeks?: number }) {
  if (kind === "exercise") await db.update(assignments).set(patch).where(eq(assignments.id, id));
  else await db.update(skillAssignments).set(patch).where(eq(skillAssignments.id, id));
}

async function loadOne(scope: CalendarScope, kind: OwnCalendarKind, assignmentId: number): Promise<LoadedAssignment> {
  const [a] = await loadOwn(scope, { kind, assignmentId });
  if (!a || a.ended) throw new OwnCalendarError(NOT_FOUND, "That program is not on your calendar.");
  return a;
}

function findOccurrence(a: LoadedAssignment, programDayId: number, calendarWeekNumber: number): Occurrence {
  const day = a.occurrences.find((o) => o.programDayId === programDayId && o.calendarWeekNumber === calendarWeekNumber);
  if (!day) throw new OwnCalendarError(NOT_FOUND, "That day is not on your calendar.");
  return day;
}

/** Lay an assignment out on chosen weekdays from `from` to `endDate`. Logged days and days before
 * `from` keep their dates. Exported for the add path (season-setup.ts), which lays a program out
 * the moment it is created. */
export async function layOutAssignmentOnWeekdays(
  scope: CalendarScope,
  input: { kind: OwnCalendarKind; assignmentId: number; weekdays: number[]; endDate: string; from?: string },
  today: string,
): Promise<{ programName: string; placed: number; lastDate: string | null }> {
  const a = await loadOne(scope, input.kind, input.assignmentId);
  const from = input.from ?? (a.startDate > today ? a.startDate : today);
  const fixed = new Map(
    a.occurrences.filter((o) => o.logged || o.date < from).map((o) => [occurrenceKey(o.programDayId, o.calendarWeekNumber), o.date]),
  );
  let layout;
  try {
    layout = layOutOnWeekdays({ weeks: a.weeks, weekdays: input.weekdays, from, endDate: input.endDate, fixed });
  } catch (err) {
    if (err instanceof ScheduleError) throw new OwnCalendarError(BAD_REQUEST, err.message);
    throw err;
  }
  await saveLayout(a.kind, a.id, { dateOverrides: layout.dateOverrides, durationWeeks: layout.durationWeeks });
  return { programName: a.programName, placed: layout.placed, lastDate: layout.lastDate };
}

/** The reader's own programs with days not yet logged between `from` and the day before `today`:
 * what "I missed a week" is about. A program whose every day in that stretch is logged is left out. */
export async function missedOwnCalendarDays(
  scope: CalendarScope,
  from: string,
  today: string,
): Promise<{ kind: OwnCalendarKind; assignmentId: number; programName: string; missed: number }[]> {
  const loaded = await loadOwn(scope);
  return loaded
    .filter((a) => !a.ended)
    .map((a) => ({
      kind: a.kind,
      assignmentId: a.id,
      programName: a.programName,
      missed: a.occurrences.filter((o) => !o.logged && !o.isRestDay && o.date >= from && o.date < today).length,
    }))
    .filter((p) => p.missed > 0);
}

/** The reader's own strength programs that are finished: four or more workouts planned, at least
 * one logged, none left from today on, and the last one no more than two weeks back. Each comes
 * with what the person did (shared/program-summary.ts), from the weights and reps they typed. */
export async function finishedOwnPrograms(scope: CalendarScope, today: string) {
  const shownFrom = addDaysIso(today, -SUMMARY_SHOWN_FOR_DAYS);
  const finished = (await loadOwnExercise(scope))
    .filter((a) => !a.ended)
    .map((a) => {
      const workouts = a.occurrences.filter((o) => !o.isRestDay);
      const lastDate = workouts.reduce((last, o) => (o.date > last ? o.date : last), "");
      return {
        assignmentId: a.id,
        programId: a.programId,
        programName: a.programName,
        lastDate,
        planned: workouts.length,
        logged: workouts.filter((o) => o.logged).length,
        left: workouts.filter((o) => !o.logged && o.date >= today).length,
      };
    })
    .filter((p) => p.planned >= FEWEST_WORKOUTS_TO_SUM_UP && p.logged > 0 && p.left === 0 && p.lastDate >= shownFrom)
    .sort((a, b) => b.lastDate.localeCompare(a.lastDate));
  return Promise.all(
    finished.map(async (p) => {
      const typed = await db
        .select({ exerciseName: exercises.name, date: workoutLogs.date, weight: workoutSetEntries.weight, reps: workoutSetEntries.reps, unit: workoutSetEntries.weightUnit })
        .from(workoutSetEntries)
        .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
        .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
        .innerJoin(exercises, eq(workoutLogEntries.exerciseId, exercises.id))
        .where(eq(workoutLogs.assignmentId, p.assignmentId));
      const sets = typed.map((s) => ({ exerciseName: s.exerciseName, date: s.date, weight: Number(s.weight), reps: Number(s.reps), unit: s.unit ?? "lbs" }));
      return { assignmentId: p.assignmentId, programId: p.programId, programName: p.programName, lastDate: p.lastDate, ...summarizeProgram(p.planned, p.logged, sets) };
    }),
  );
}

/** Every day of the program not yet logged, from `weekStart` on, moves a week later. The days
 * after it move with it, so the program ends a week later. */
export async function skipOwnCalendarWeek(
  scope: CalendarScope,
  input: { kind: OwnCalendarKind; assignmentId: number; weekStart: string },
): Promise<{ programName: string; moved: number }> {
  const a = await loadOne(scope, input.kind, input.assignmentId);
  const moving = a.occurrences.filter((o) => !o.logged && o.date >= input.weekStart);
  if (moving.length === 0) throw new OwnCalendarError(CONFLICT, "Nothing from that week on is left to move.");
  const overrides = { ...(a.dateOverrides ?? {}) };
  moving.forEach((o) => {
    overrides[occurrenceOverrideKey(o.programDayId, o.calendarWeekNumber)] = addDaysIso(o.date, DAYS_PER_WEEK);
  });
  await saveOverrides(a.kind, a.id, overrides);
  await Promise.all(
    moving.flatMap((o) => {
      const emptyLogId = a.emptyLogIds.get(logKey(o.programDayId, o.date));
      return emptyLogId == null ? [] : [carryEmptyLog(a.kind, emptyLogId, addDaysIso(o.date, DAYS_PER_WEEK))];
    }),
  );
  return { programName: a.programName, moved: moving.length };
}

export type DeleteReach = "day" | "after" | "all";

/** Take days off the calendar: this one day, this day and every later one, or the whole program.
 * Logged days are always kept. */
export async function deleteOwnCalendarDays(
  scope: CalendarScope,
  input: { kind: OwnCalendarKind; assignmentId: number; programDayId: number; calendarWeekNumber: number; reach: DeleteReach },
  today: string,
): Promise<{ programName: string; removed: number; keptLogged: number; deletedProgram: boolean }> {
  if (input.reach === "all") {
    const result = await removeOwnCalendarProgram(scope, input, today);
    return {
      programName: result.programName,
      removed: 0,
      keptLogged: result.outcome === "ended" ? result.keptLoggedDays : 0,
      deletedProgram: result.outcome === "deleted",
    };
  }
  const a = await loadOne(scope, input.kind, input.assignmentId);
  const day = findOccurrence(a, input.programDayId, input.calendarWeekNumber);
  if (input.reach === "day" && day.logged) {
    throw new OwnCalendarError(CONFLICT, "That day already has a workout logged, so it stays on the calendar.");
  }
  const going = input.reach === "day" ? [day] : a.occurrences.filter((o) => o.date >= day.date && !o.logged);
  const keptLogged = input.reach === "day" ? 0 : a.occurrences.filter((o) => o.date >= day.date && o.logged).length;
  const left = a.occurrences.filter((o) => !going.includes(o));
  if (left.length === 0 && a.loggedKeys.size === 0 && !a.hasLooseSessions) {
    if (a.kind === "exercise") await db.delete(assignments).where(eq(assignments.id, a.id));
    else await db.delete(skillAssignments).where(eq(skillAssignments.id, a.id));
    return { programName: a.programName, removed: going.length, keptLogged: 0, deletedProgram: true };
  }
  const overrides = { ...(a.dateOverrides ?? {}) };
  going.forEach((o) => {
    overrides[occurrenceOverrideKey(o.programDayId, o.calendarWeekNumber)] = SKIPPED_OCCURRENCE;
  });
  await saveOverrides(a.kind, a.id, overrides);
  return { programName: a.programName, removed: going.length, keptLogged, deletedProgram: false };
}

/** Put a different program in from this day on: the old one's unlogged days from this date are
 * taken off, and the new program starts on this date, laid out on the chosen weekdays until the
 * end date. Strength programs only. `assignerId` is who the new assignment is from (the reader on
 * their own calendar, the coach on a roster athlete's). */
export async function swapOwnCalendarProgram(
  scope: CalendarScope,
  assignerId: number,
  input: {
    assignmentId: number;
    programDayId: number;
    calendarWeekNumber: number;
    newProgramId: number;
    weekdays: number[];
    endDate: string;
  },
  today: string,
): Promise<{ fromProgram: string; toProgram: string; placed: number; newAssignmentId: number }> {
  const a = await loadOne(scope, "exercise", input.assignmentId);
  const day = findOccurrence(a, input.programDayId, input.calendarWeekNumber);
  const program = await storage.getProgramIfUsableByCoach(assignerId, input.newProgramId);
  if (!program) throw new OwnCalendarError(NOT_FOUND, "Program not found");
  const start = day.date < today ? today : day.date;
  // Check the layout before touching anything, so a bad end date changes nothing.
  try {
    layOutOnWeekdays({ weeks: [{ weekNumber: 1, days: [{ id: 0, dayNumber: 1, isRestDay: false }] }], weekdays: input.weekdays, from: start, endDate: input.endDate });
  } catch (err) {
    if (err instanceof ScheduleError) throw new OwnCalendarError(BAD_REQUEST, err.message);
    throw err;
  }
  const { created } = await storage.createAssignment(
    assignerId,
    program.id,
    [{ athleteId: scope.athleteId, correctivesEnabled: a.correctivesEnabled }],
    start,
  );
  const row = created[0];
  if (!row) throw new OwnCalendarError(BAD_REQUEST, "That program could not be added.");
  const laid = await layOutAssignmentOnWeekdays(
    { athleteId: scope.athleteId, assignerIds: [assignerId] },
    { kind: "exercise", assignmentId: row.id, weekdays: input.weekdays, endDate: input.endDate, from: start },
    today,
  );
  const old = { ...(a.dateOverrides ?? {}) };
  a.occurrences
    .filter((o) => !o.logged && o.date >= start)
    .forEach((o) => {
      old[occurrenceOverrideKey(o.programDayId, o.calendarWeekNumber)] = SKIPPED_OCCURRENCE;
    });
  await saveOverrides("exercise", a.id, old);
  return { fromProgram: a.programName, toProgram: program.name, placed: laid.placed, newAssignmentId: row.id };
}

/** Copy this week's days of the program to the week after: a new assignment of the same program
 * holding only those sessions, each a week later. */
export async function copyOwnCalendarWeek(
  scope: CalendarScope,
  assignerId: number,
  input: { kind: OwnCalendarKind; assignmentId: number; weekStart: string },
): Promise<{ programName: string; copied: number; newAssignmentId: number }> {
  const a = await loadOne(scope, input.kind, input.assignmentId);
  const weekEnd = addDaysIso(input.weekStart, DAYS_PER_WEEK - 1);
  const thisWeek = a.occurrences.filter((o) => !o.isRestDay && o.date >= input.weekStart && o.date <= weekEnd);
  if (thisWeek.length === 0) throw new OwnCalendarError(CONFLICT, "That week has no training days to copy.");
  const copiesOf = thisWeek.reduce((m, o) => m.set(o.programDayId, [...(m.get(o.programDayId) ?? []), o.date]), new Map<number, string[]>());
  const cycles = Math.max(...Array.from(copiesOf.values(), (dates) => dates.length));
  const dateOverrides = Object.fromEntries(
    occurrencesInOrder(a.weeks, cycles).map(({ day, calendarWeekNumber, cycle }) => {
      const date = copiesOf.get(day.id)?.[cycle];
      return [occurrenceKey(day.id, calendarWeekNumber), date ? addDaysIso(date, DAYS_PER_WEEK) : SKIPPED_OCCURRENCE];
    }),
  );
  const start = addDaysIso(input.weekStart, DAYS_PER_WEEK);
  const athletes = [{ athleteId: scope.athleteId, correctivesEnabled: a.correctivesEnabled }];
  const { created } =
    a.kind === "exercise"
      ? await storage.createAssignment(assignerId, a.programId, athletes, start, dateOverrides, cycles)
      : await storage.createSkillAssignment(assignerId, a.programId, athletes, start, dateOverrides, cycles);
  const row = created[0];
  if (!row) throw new OwnCalendarError(BAD_REQUEST, "That week could not be copied.");
  return { programName: a.programName, copied: thisWeek.length, newAssignmentId: row.id };
}

function reader(req: Request) {
  return req.user as { id: number; role: string };
}

const kindSchema = z.enum(["exercise", "skill"]);
const isoSchema = z.string().regex(ISO_DATE);

export function registerOwnCalendarRoutes(app: Express): void {
  const trains: import("express").RequestHandler = (req, res, next) => {
    if (!ROLES_THAT_FILM_THEIR_OWN_TRAINING.has(reader(req).role)) {
      return res.status(FORBIDDEN).json({ message: "This account has no training calendar." });
    }
    next();
  };
  const fail = (res: import("express").Response, err: unknown) => {
    if (err instanceof OwnCalendarError) return res.status(err.status).json({ message: err.message });
    throw err;
  };
  const moveBody = z.object({
    kind: kindSchema,
    assignmentId: z.number().int(),
    programDayId: z.number().int(),
    calendarWeekNumber: z.number().int().min(1),
    toDate: isoSchema,
  });
  const removeBody = z.object({ kind: kindSchema, assignmentId: z.number().int(), today: isoSchema.optional() });

  /** The coach's reach over a roster athlete each handler has already resolved against the caller. */
  const scopeFor = async (coachId: number, athleteId: number): Promise<CalendarScope> => ({
    athleteId,
    assignerIds: await storage.getEffectiveCoachIds(coachId),
  });
  const athleteNotFound = (res: import("express").Response) => res.status(NOT_FOUND).json({ message: "Athlete not found" });
  const tellAthlete = (athleteId: number, title: string, body: string) =>
    void notifyUser(athleteId, "calendar_changed", title, body, "/athlete/calendar", { skipEmail: true }).catch(() => undefined);

  app.get("/api/coach/roster/:athleteId/calendar/programs", requireRole("coach"), async (req, res) => {
    // The roster read is the gate: an athlete outside this coach's roster or teams is a 404.
    const user = reader(req);
    const athlete = await storage.getRosterAthleteForCoach(user.id, Number(req.params.athleteId));
    if (!athlete) return athleteNotFound(res);
    const scope = await scopeFor(user.id, athlete.id);
    const today = isoSchema.safeParse(req.query.today);
    res.json(await listOwnCalendarPrograms(scope, today.success ? today.data : utcToday()));
  });

  app.post("/api/coach/roster/:athleteId/calendar/move-day", requireRole("coach"), async (req, res) => {
    // The roster read is the gate: an athlete outside this coach's roster or teams is a 404.
    const user = reader(req);
    const athlete = await storage.getRosterAthleteForCoach(user.id, Number(req.params.athleteId));
    if (!athlete) return athleteNotFound(res);
    const scope = await scopeFor(user.id, athlete.id);
    const parsed = moveBody.safeParse(req.body);
    if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "Pick a date to move this day to." });
    // A parked athlete is not scheduled; the refusal names the hold and how to lift it.
    await storage.assertSeatIsNotHeld(scope.athleteId, user.id);
    try {
      const result = await moveOwnCalendarDay(scope, parsed.data);
      if (result.moved) tellAthlete(scope.athleteId, "Your coach moved a training day", `${result.title} (${result.programName}) is now on ${result.date}.`);
      res.json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  app.post("/api/coach/roster/:athleteId/calendar/remove-program", requireRole("coach"), async (req, res) => {
    // The roster read is the gate: an athlete outside this coach's roster or teams is a 404.
    const user = reader(req);
    const athlete = await storage.getRosterAthleteForCoach(user.id, Number(req.params.athleteId));
    if (!athlete) return athleteNotFound(res);
    const scope = await scopeFor(user.id, athlete.id);
    const parsed = removeBody.safeParse(req.body);
    if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "Choose a program to remove." });
    try {
      const result = await removeOwnCalendarProgram(scope, parsed.data, parsed.data.today ?? utcToday());
      tellAthlete(scope.athleteId, "Your coach removed a program", `${result.programName} is off your calendar. Anything you logged is kept.`);
      res.json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  app.get("/api/my/calendar/programs", requireAuth, trains, async (req, res) => {
    const today = isoSchema.safeParse(req.query.today);
    res.json(await listOwnCalendarPrograms(ownScope(reader(req).id), today.success ? today.data : utcToday()));
  });

  // What the person did in a program of their own that is finished (shared/program-summary.ts).
  app.get("/api/my/calendar/finished-programs", requireAuth, trains, async (req, res) => {
    const today = isoSchema.safeParse(req.query.today);
    res.json(await finishedOwnPrograms(ownScope(reader(req).id), today.success ? today.data : utcToday()));
  });

  app.post("/api/my/calendar/move-day", requireAuth, trains, async (req, res) => {
    const parsed = z
      .object({
        kind: kindSchema,
        assignmentId: z.number().int(),
        programDayId: z.number().int(),
        calendarWeekNumber: z.number().int().min(1),
        toDate: isoSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "Pick a date to move this day to." });
    try {
      res.json(await moveOwnCalendarDay(ownScope(reader(req).id), parsed.data));
    } catch (err) {
      fail(res, err);
    }
  });

  app.post("/api/my/calendar/remove-program", requireAuth, trains, async (req, res) => {
    const parsed = z
      .object({ kind: kindSchema, assignmentId: z.number().int(), today: isoSchema.optional() })
      .safeParse(req.body);
    if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "Choose a program to remove." });
    try {
      res.json(await removeOwnCalendarProgram(ownScope(reader(req).id), parsed.data, parsed.data.today ?? utcToday()));
    } catch (err) {
      fail(res, err);
    }
  });

  // ---------- Repeat, skip a week, delete, swap, copy: own calendar and a roster athlete's ----------
  const weekdaysSchema = z.array(z.number().int().min(0).max(6)).min(1).max(7);
  const occurrenceFields = {
    kind: kindSchema,
    assignmentId: z.number().int(),
    programDayId: z.number().int(),
    calendarWeekNumber: z.number().int().min(1),
  };
  const repeatBody = z.object({
    kind: kindSchema,
    assignmentId: z.number().int(),
    weekdays: weekdaysSchema,
    endDate: isoSchema,
    from: isoSchema.optional(),
    today: isoSchema.optional(),
  });
  const weekBody = z.object({ kind: kindSchema, assignmentId: z.number().int(), weekStart: isoSchema });
  const deleteBody = z.object({ ...occurrenceFields, reach: z.enum(["day", "after", "all"]), today: isoSchema.optional() });
  const swapBody = z.object({
    assignmentId: z.number().int(),
    programDayId: z.number().int(),
    calendarWeekNumber: z.number().int().min(1),
    newProgramId: z.number().int(),
    weekdays: weekdaysSchema,
    endDate: isoSchema,
    today: isoSchema.optional(),
  });

  type Actor = { scope: CalendarScope; assignerId: number; coachActing: boolean };
  type Action = {
    path: string;
    body: z.ZodTypeAny;
    refusal: string;
    /** Creates an assignment, so a coached athlete may not do it on their own calendar. */
    creates?: boolean;
    run: (actor: Actor, body: any) => Promise<unknown>;
    /** What the athlete is told when their coach did it. */
    tell: (result: any) => [string, string];
  };
  const actions: Action[] = [
    {
      path: "repeat",
      body: repeatBody,
      refusal: "Pick the days of the week and an end date.",
      run: ({ scope }, b) => layOutAssignmentOnWeekdays(scope, b, b.today ?? utcToday()),
      tell: (r) => ["Your coach changed when a program repeats", `${r.programName} is on your calendar again with its new days.`],
    },
    {
      path: "skip-week",
      body: weekBody,
      refusal: "Pick the week to skip.",
      run: ({ scope }, b) => skipOwnCalendarWeek(scope, b),
      tell: (r) => ["Your coach skipped a week", `${r.programName} moved a week later from that week on.`],
    },
    {
      path: "delete-days",
      body: deleteBody,
      refusal: "Choose what to delete.",
      run: ({ scope }, b) => deleteOwnCalendarDays(scope, b, b.today ?? utcToday()),
      tell: (r) => ["Your coach removed training days", `Days of ${r.programName} are off your calendar. Anything you logged is kept.`],
    },
    {
      path: "swap-program",
      body: swapBody,
      refusal: "Choose a program, the days of the week and an end date.",
      creates: true,
      run: ({ scope, assignerId }, b) => swapOwnCalendarProgram(scope, assignerId, b, b.today ?? utcToday()),
      tell: (r) => ["Your coach changed your program", `${r.toProgram} replaces ${r.fromProgram} from that day on.`],
    },
    {
      path: "copy-week",
      body: weekBody,
      refusal: "Pick the week to copy.",
      creates: true,
      run: ({ scope, assignerId }, b) => copyOwnCalendarWeek(scope, assignerId, b),
      tell: (r) => ["Your coach copied a week", `A week of ${r.programName} was copied to the week after.`],
    },
  ];

  actions.forEach((action) => {
    app.post(`/api/my/calendar/${action.path}`, requireAuth, trains, async (req, res) => {
      const user = reader(req);
      const parsed = action.body.safeParse(req.body);
      if (!parsed.success) return res.status(BAD_REQUEST).json({ message: action.refusal });
      if (action.creates && user.role === "athlete" && (await storage.getCoachesForAthlete(user.id)).length > 0) {
        return res.status(FORBIDDEN).json({ message: "Your coach sets up your programs." });
      }
      try {
        res.json(await action.run({ scope: ownScope(user.id), assignerId: user.id, coachActing: false }, parsed.data));
      } catch (err) {
        fail(res, err);
      }
    });

    app.post(`/api/coach/roster/:athleteId/calendar/${action.path}`, requireRole("coach"), async (req, res) => {
      // The roster read is the gate: an athlete outside this coach's roster or teams is a 404.
      const user = reader(req);
      const athlete = await storage.getRosterAthleteForCoach(user.id, Number(req.params.athleteId));
      if (!athlete) return athleteNotFound(res);
      const scope = await scopeFor(user.id, athlete.id);
      const parsed = action.body.safeParse(req.body);
      if (!parsed.success) return res.status(BAD_REQUEST).json({ message: action.refusal });
      // A parked athlete is not scheduled; the refusal names the hold and how to lift it.
      if (action.path !== "delete-days") await storage.assertSeatIsNotHeld(scope.athleteId, user.id);
      try {
        const result = await action.run({ scope, assignerId: user.id, coachActing: true }, parsed.data);
        const [title, body] = action.tell(result);
        tellAthlete(scope.athleteId, title, body);
        res.json(result);
      } catch (err) {
        fail(res, err);
      }
    });
  });

}
