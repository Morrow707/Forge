/**
 * THE WEEKLY GOAL (2027-01-01): a person who trains sets how many workouts a week they mean to do
 * and sees how the week is going. The rule is shared/weekly-goal.ts; this file keeps the number
 * and reads the days a workout was logged on.
 *
 *   GET /api/my/weekly-goal?today=YYYY-MM-DD   the goal and this week's progress
 *   PUT /api/my/weekly-goal                    { workoutsPerWeek: 1-7 } sets it; null clears it
 *
 * A day counts when a strength workout on it was marked complete or has a set with a weight or
 * reps typed, or a skill day was marked complete. Opening a day saves an empty log, which is why
 * a log alone does not count.
 */
import type { Express, Request } from "express";
import { z } from "zod";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { skillDayLogs, weeklyGoals, workoutLogEntries, workoutLogs, workoutSetEntries } from "@shared/schema";
import { ROLES_THAT_FILM_THEIR_OWN_TRAINING } from "@shared/roles-that-film-their-own-training";
import { FEWEST_WORKOUTS_A_WEEK, MOST_WORKOUTS_A_WEEK, WEEKS_OF_HISTORY, addDays, weekStartOf, weeklyGoalProgress } from "@shared/weekly-goal";
import { db } from "./db";
import { requireAuth } from "./auth";

const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const DAYS_IN_A_WEEK = 7;
const ISO_DATE_LENGTH = 10;
// A calendar date as the app sends it. Accepts "2027-01-06"; rejects "1/6/2027".
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const reader = (req: Request) => req.user as { id: number; role: string };
const utcToday = () => new Date().toISOString().slice(0, ISO_DATE_LENGTH);

/** The dates from `from` to `to` on which the person logged a workout. */
export async function loggedWorkoutDates(userId: number, from: string, to: string): Promise<string[]> {
  const hasATypedSet = sql`exists (
    select 1 from ${workoutLogEntries}
    join ${workoutSetEntries} on ${workoutSetEntries.logEntryId} = ${workoutLogEntries.id}
    where ${workoutLogEntries.workoutLogId} = ${workoutLogs.id}
      and (nullif(${workoutSetEntries.reps}, '') is not null or nullif(${workoutSetEntries.weight}, '') is not null)
  )`;
  const [strength, skill] = await Promise.all([
    db
      .selectDistinct({ date: workoutLogs.date })
      .from(workoutLogs)
      .where(and(eq(workoutLogs.athleteId, userId), gte(workoutLogs.date, from), lte(workoutLogs.date, to), sql`(${workoutLogs.completed} or ${hasATypedSet})`)),
    db
      .selectDistinct({ date: skillDayLogs.date })
      .from(skillDayLogs)
      .where(and(eq(skillDayLogs.athleteId, userId), gte(skillDayLogs.date, from), lte(skillDayLogs.date, to), eq(skillDayLogs.completed, true))),
  ]);
  return [...new Set([...strength, ...skill].map((r) => r.date))];
}

export async function weeklyGoalFor(userId: number, today: string) {
  const [row] = await db.select().from(weeklyGoals).where(eq(weeklyGoals.userId, userId));
  const from = addDays(weekStartOf(today), -WEEKS_OF_HISTORY * DAYS_IN_A_WEEK);
  return weeklyGoalProgress(row?.workoutsPerWeek ?? null, today, await loggedWorkoutDates(userId, from, today));
}

export function registerWeeklyGoalRoutes(app: Express): void {
  const trains: import("express").RequestHandler = (req, res, next) => {
    if (!ROLES_THAT_FILM_THEIR_OWN_TRAINING.has(reader(req).role)) {
      return res.status(FORBIDDEN).json({ message: "This account has no training of its own." });
    }
    next();
  };
  const todayOf = (value: unknown): string => (typeof value === "string" && ISO_DATE.test(value) ? value : utcToday());

  app.get("/api/my/weekly-goal", requireAuth, trains, async (req, res) => {
    res.json(await weeklyGoalFor(reader(req).id, todayOf(req.query.today)));
  });

  app.put("/api/my/weekly-goal", requireAuth, trains, async (req, res) => {
    const parsed = z
      .object({ workoutsPerWeek: z.number().int().min(FEWEST_WORKOUTS_A_WEEK).max(MOST_WORKOUTS_A_WEEK).nullable(), today: z.string().regex(ISO_DATE).optional() })
      .safeParse(req.body);
    if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "Pick a number of workouts a week from 1 to 7." });
    const userId = reader(req).id;
    const { workoutsPerWeek } = parsed.data;
    if (workoutsPerWeek === null) await db.delete(weeklyGoals).where(eq(weeklyGoals.userId, userId));
    else {
      await db
        .insert(weeklyGoals)
        .values({ userId, workoutsPerWeek })
        .onConflictDoUpdate({ target: weeklyGoals.userId, set: { workoutsPerWeek, updatedAt: new Date() } });
    }
    res.json(await weeklyGoalFor(userId, parsed.data.today ?? utcToday()));
  });
}
