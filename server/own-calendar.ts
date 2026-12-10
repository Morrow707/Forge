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
import { assignmentWeekOccurrences, occurrenceOverrideKey, resolveAssignmentDate, storage } from "./storage";
import {
  CAMERA_DERIVED_SET_COLUMNS,
  assignments,
  skillAssignments,
  skillDayLogs,
  skillSessionLogs,
  workoutLogEntries,
  workoutLogWarmups,
  workoutLogs,
  workoutSetEntries,
} from "@shared/schema";
import { ROLES_THAT_FILM_THEIR_OWN_TRAINING } from "@shared/roles-that-film-their-own-training";

const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
// A calendar date as the app sends it. Accepts "2026-12-10"; rejects "12/10/2026" and "2026-12-10T08:00".
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_LENGTH = 10;
const MS_PER_DAY = 86_400_000;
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
  /** Another program shown on this date in place of this day (the newest program on a date is
   * the one the calendar shows). Null when this day is the one showing. */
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
  programName: string;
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
        programName: a.program.name,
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
        programName: a.program.name,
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

/** Which strength program the calendar shows on each date: the most recently added one, the rule
 * the calendar itself applies (reconcileOverlappingAssignments in storage.ts). Every program on
 * the reader's calendar counts, a coach's included. */
async function programShownOnEachDate(userId: number): Promise<Map<string, { assignmentId: number; programName: string }>> {
  const rows = await db.query.assignments.findMany({
    where: eq(assignments.athleteId, userId),
    with: { program: programWith },
  });
  const none = new Set<string>();
  return [...rows]
    .sort((x, y) => new Date(x.createdAt).getTime() - new Date(y.createdAt).getTime())
    .reduce((shown, a) => {
      // Later rows overwrite earlier ones, so the newest program on a date is the one kept.
      occurrencesOf(a, a.program, none).forEach((o) => shown.set(o.date, { assignmentId: a.id, programName: a.program.name }));
      return shown;
    }, new Map<string, { assignmentId: number; programName: string }>());
}

export async function listOwnCalendarPrograms(scope: CalendarScope, today: string): Promise<OwnCalendarProgram[]> {
  const [loaded, shown] = await Promise.all([loadOwn(scope), programShownOnEachDate(scope.athleteId)]);
  const hiddenBy = (a: LoadedAssignment, date: string): string | null => {
    if (a.kind !== "exercise") return null;
    const winner = shown.get(date);
    return winner && winner.assignmentId !== a.id ? winner.programName : null;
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
}
