/**
 * THE WORKOUT PICKER, SERVER SIDE (2026-12-31).
 *
 * Scott: "we add a button that's called the workout picker ... have it generate a basic outline
 * workout that they can drag and drop or pick others", then for the AI coach and Hardy: "They
 * should already have it in."
 *
 * The rules that build a workout are shared/workout-picker.ts and use no AI. This file gives the
 * page what those rules need (the person's own exercise library, what they lifted lately, their
 * saved choices, today's check-in), turns a finished outline into a program of one day on the
 * person's own calendar, and answers a sentence that asks for a workout for Hardy and the AI
 * coach.
 *
 * WHO: a Free Agent, a coach and an admin, for their own training. A coached athlete is refused:
 * their coach decides their training. An athletic trainer's writes are refused by the trainer
 * gate, which covers every write under /api/coach/.
 *
 * Nothing here is a camera number.
 */
import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, like, notLike } from "drizzle-orm";
import { z } from "zod";
import { formatISO, subDays } from "date-fns";
import {
  athleteChatMessages,
  exercises,
  favoriteExercises,
  programs,
  workoutLogEntries,
  workoutLogs,
  workoutPickerPreferences,
  workoutSetEntries,
} from "@shared/schema";
import { MAX_WARMUP_ITEMS } from "@shared/program-day-warmup";
import { OWN_TRAINING_ROUTES, ownTrainingDayRoute } from "@shared/own-training-routes";
import { computeReadiness } from "@shared/wellness";
import {
  DEFAULT_PICKER_CHOICES,
  PICKER_CATEGORIES,
  PICKER_MOST_REST,
  choicesFrom,
  choicesInWords,
  choicesToQuery,
  clampSets,
  pickerBaseName,
  type PickerCategory,
  type PickerChoices,
  type PickerExercise,
} from "@shared/workout-picker";
import { PICKER_WEEK_DAYS } from "@shared/workout-picker-week";
import { INJURY_NOTICE, mentionsPainOrInjury, workoutAskFrom, workoutFollowUpFrom } from "@shared/workout-picker-request";
import { db } from "./db";
import { requireRole } from "./auth";
import { storage } from "./storage";
import { EXLIB_EXERCISES } from "./seed-data/exlib-2026-11-23";

type Actor = { id: number; role: string; isAthleticTrainer?: boolean };
const currentUser = (req: Request) => req.user as Actor;

const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CREATED = 201;
const DAYS_OF_HISTORY = 120;
const DAYS_THAT_ARE_RECENT = 2;
const LONGEST_NAME = 80;
const LONGEST_REPS = 40;
const LONGEST_NOTE = 200;
const MOST_ITEMS = 40;
const ISO_DAY_LENGTH = 10;
const STARTER_PROGRAM = "First 8 Weeks (Beginner)";
const PICKER_TITLE = "Workout Picker";
const PICKER_WHAT = "Choose a body area, how long you have, your equipment and your level, and get a workout you can change, start or save.";

const WIDER_SHEET = new Set(EXLIB_EXERCISES.map((e) => e.name));
const isCategory = (c: string): c is PickerCategory => (PICKER_CATEGORIES as readonly string[]).includes(c);
const isoDay = (d: Date) => formatISO(d, { representation: "date" });

/** Where the picker lives for each role that trains. */
export function pickerPathFor(role: string): string | null {
  return OWN_TRAINING_ROUTES[role]?.picker ?? null;
}

/** May this person use the picker? A coached athlete may not: their coach sets their training. */
export async function mayUsePicker(user: Actor): Promise<boolean> {
  if (user.role === "admin") return true;
  if (user.role === "coach") return !(await storage.isAthleticTrainer(user.id));
  if (user.role !== "athlete") return false;
  return (await storage.getCoachesForAthlete(user.id)).length === 0;
}

/** The person's own visible library, as the picker's rules read it. */
export async function pickerLibraryFor(userId: number): Promise<PickerExercise[]> {
  const [rows, hearts] = await Promise.all([
    storage.getVisibleExercisesForCoach(userId),
    db.select({ exerciseId: favoriteExercises.exerciseId }).from(favoriteExercises).where(eq(favoriteExercises.coachId, userId)),
  ]);
  const liked = new Set(hearts.map((h) => h.exerciseId));
  return rows.map((e) => ({
    id: e.id,
    name: e.name,
    cat: isCategory(e.category) ? e.category : "strength",
    m: e.muscleGroup,
    eq: e.equipment,
    mv: e.movementType ?? null,
    uni: e.laterality === "unilateral",
    core: !WIDER_SHEET.has(e.name),
    video: e.videoUrl ?? null,
    ...(liked.has(e.id) ? { fav: true } : {}),
    ...(e.sports && e.sports.length > 0 ? { sp: e.sports } : {}),
  }));
}

async function savedChoicesFor(userId: number): Promise<{ choices: PickerChoices; firstVisit: boolean }> {
  const [row] = await db.select().from(workoutPickerPreferences).where(eq(workoutPickerPreferences.userId, userId));
  return { choices: choicesFrom(row?.choices ?? null, DEFAULT_PICKER_CHOICES), firstVisit: !row };
}

export async function pickerChoicesFor(userId: number): Promise<PickerChoices> {
  return (await savedChoicesFor(userId)).choices;
}

/** Keeps what carries over to the next visit: level, equipment, goal and what to leave out. The
 * body area, the time, the shuffle and "lighter today" are about one session and start fresh. */
export async function savePickerChoices(userId: number, c: PickerChoices): Promise<void> {
  const kept = { level: c.level, equip: c.equip, goal: c.goal, skip: c.skip, area: c.area, minutes: c.minutes, never: c.never ?? [], sport: c.sport ?? "", style: c.style ?? "sets" };
  await db
    .insert(workoutPickerPreferences)
    .values({ userId, choices: kept })
    .onConflictDoUpdate({ target: workoutPickerPreferences.userId, set: { choices: kept, updatedAt: new Date() } });
}

type LastLift = { weight: number; unit: string | null; reps: string | null; date: string };

/** What the person lifted lately: the heaviest set of each exercise's most recent day, and the
 * exercises of the last two days so today's picks are not the same lifts again. */
export async function pickerHistoryFor(userId: number, today: string): Promise<{ recentBases: string[]; last: Record<number, LastLift> }> {
  const since = isoDay(subDays(new Date(`${today}T00:00:00`), DAYS_OF_HISTORY));
  const recentFrom = isoDay(subDays(new Date(`${today}T00:00:00`), DAYS_THAT_ARE_RECENT));
  const rows = await db
    .select({ exerciseId: workoutLogEntries.exerciseId, name: exercises.name, date: workoutLogs.date, weight: workoutSetEntries.weight, unit: workoutSetEntries.weightUnit, reps: workoutSetEntries.reps })
    .from(workoutSetEntries)
    .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
    .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
    .innerJoin(exercises, eq(workoutLogEntries.exerciseId, exercises.id))
    .where(and(eq(workoutLogs.athleteId, userId), gte(workoutLogs.date, since)))
    .orderBy(desc(workoutLogs.date));
  const done = rows.filter((r) => (r.reps ?? "").trim().length > 0 || (r.weight ?? "").trim().length > 0);
  const recentBases = Array.from(new Set(done.filter((r) => r.date >= recentFrom).map((r) => pickerBaseName(r.name))));
  const last = done.reduce<Record<number, LastLift>>((byExercise, r) => {
    const weight = Number(r.weight);
    const id = r.exerciseId;
    if (id === null || !Number.isFinite(weight) || weight <= 0) return byExercise;
    const have = byExercise[id];
    // Rows come newest first: keep the newest day, and on that day the heaviest set.
    if (have && (have.date !== r.date || have.weight >= weight)) return byExercise;
    return { ...byExercise, [id]: { weight, unit: r.unit ?? null, reps: r.reps ?? null, date: r.date } };
  }, {});
  return { recentBases, last };
}

/** Today's check-in as a colour, for an athlete who did one. Nobody else has a check-in. */
async function readinessToday(user: Actor, today: string): Promise<"green" | "yellow" | "red" | null> {
  if (user.role !== "athlete") return null;
  const checkin = await storage.getWellnessCheckin(user.id, today);
  return checkin ? computeReadiness(checkin).level : null;
}

const PICKED_DESCRIPTION = "Built with the Workout Picker:";

/** The last one-day workout the person saved from the picker, to do again. */
async function lastPickedWorkout(userId: number): Promise<{ id: number; name: string } | null> {
  const [row] = await db
    .select({ id: programs.id, name: programs.name })
    .from(programs)
    .where(and(eq(programs.coachId, userId), like(programs.description, `${PICKED_DESCRIPTION}%`), notLike(programs.name, "%days a week%")))
    .orderBy(desc(programs.id))
    .limit(1);
  return row ?? null;
}

/** Puts a workout the person already saved on a date again, and says where it opens. */
async function repeatPickedWorkout(user: Actor, programId: number, date: string): Promise<{ dayPath: string | null } | null> {
  const [own] = await db.select({ id: programs.id }).from(programs).where(and(eq(programs.id, programId), eq(programs.coachId, user.id)));
  if (!own) return null;
  const [day] = await storage.getProgramSchedule(programId, date);
  if (!day) return { dayPath: null };
  const { created } = await storage.createAssignment(user.id, programId, [{ athleteId: user.id, correctivesEnabled: true }], date, { [String(day.programDayId)]: date }, 1);
  const assignmentId = created[0]?.id;
  return { dayPath: assignmentId ? ownTrainingDayRoute(user.role, assignmentId, day.programDayId, date) : null };
}

/** The beginner program to point a first-timer at, when it is posted. */
async function starterProgram(): Promise<{ id: number; name: string } | null> {
  const [row] = await db
    .select({ id: programs.id, name: programs.name })
    .from(programs)
    .where(and(eq(programs.name, STARTER_PROGRAM), eq(programs.isPublished, true)));
  return row ?? null;
}

const itemSchema = z.object({
  exerciseId: z.number().int().positive(),
  role: z.enum(["warm", "main", "oly", "acc", "fin"]),
  sets: z.number().int(),
  reps: z.string().trim().min(1).max(LONGEST_REPS),
  rest: z.number().int().min(0).max(PICKER_MOST_REST),
  note: z.string().max(LONGEST_NOTE).optional(),
});
const saveSchema = z.object({
  name: z.string().trim().min(1).max(LONGEST_NAME),
  choices: z.record(z.string(), z.unknown()),
  items: z.array(itemSchema).min(1).max(MOST_ITEMS),
  /** The day it goes on the person's calendar; left out, it is saved as a program only. */
  date: z.string().length(ISO_DAY_LENGTH).optional(),
});
const choicesSchema = z.object({ choices: z.record(z.string(), z.unknown()) });
type SavedItem = z.infer<typeof itemSchema>;

const FINISHER_NOTE = "Finisher";
const WARM_UP_NOTE = "Warm-up";

/** One day, in the shape every program day is saved in. */
function dayFor(name: string, items: SavedItem[], dayNumber: number) {
  const warm = items.filter((it) => it.role === "warm");
  const inBlock = warm.slice(0, MAX_WARMUP_ITEMS);
  const overflow = warm.slice(MAX_WARMUP_ITEMS);
  const lifts = [...overflow, ...items.filter((it) => it.role !== "warm")];
  const label = (it: SavedItem): string => {
    if (it.role === "fin") return FINISHER_NOTE;
    return it.role === "warm" ? WARM_UP_NOTE : "";
  };
  return {
    dayNumber,
    title: name,
    isRestDay: false,
    warmup: { items: inBlock.map((it) => ({ exerciseId: it.exerciseId, sets: clampSets(it.sets), reps: it.reps })) },
    exercises: lifts.map((it, i) => ({
      exerciseId: it.exerciseId,
      orderIndex: i,
      sets: clampSets(it.sets),
      reps: it.reps,
      restSeconds: it.rest,
      notes: [label(it), it.note ?? ""].filter((n) => n.length > 0).join(". ") || null,
    })),
  };
}

/** One week of one or more days, in the shape every program is saved in. */
function structureFor(name: string, c: PickerChoices, days: { name: string; items: SavedItem[] }[]) {
  return {
    name,
    description: `Built with the Workout Picker: ${choicesInWords(c)}.`,
    blocks: [],
    weeks: [{ weekNumber: 1, days: days.map((d, i) => dayFor(d.name, d.items, i + 1)) }],
  };
}

type Saved = { programId: number; dayPath: string | null };

/** Saves the outline as the person's own program, and puts it on their calendar when a date is given. */
async function savePickedWorkout(user: Actor, body: z.infer<typeof saveSchema>): Promise<Saved> {
  const c = choicesFrom(body.choices, DEFAULT_PICKER_CHOICES);
  const program = await storage.createProgramWithStructure(user.id, structureFor(body.name, c, [{ name: body.name, items: body.items }]));
  // An admin's own program is theirs until they post it, like every program an admin makes.
  if (user.role === "admin") await storage.setProgramPublished(program.id, false);
  await savePickerChoices(user.id, c);
  if (!body.date) return { programId: program.id, dayPath: null };
  const [day] = await storage.getProgramSchedule(program.id, body.date);
  if (!day) return { programId: program.id, dayPath: null };
  const { created } = await storage.createAssignment(user.id, program.id, [{ athleteId: user.id, correctivesEnabled: true }], body.date, { [String(day.programDayId)]: body.date }, 1);
  const assignmentId = created[0]?.id;
  return { programId: program.id, dayPath: assignmentId ? ownTrainingDayRoute(user.role, assignmentId, day.programDayId, body.date) : null };
}

const weekSchema = z.object({
  name: z.string().trim().min(1).max(LONGEST_NAME),
  choices: z.record(z.string(), z.unknown()),
  days: z
    .array(z.object({ name: z.string().trim().min(1).max(LONGEST_NAME), items: z.array(itemSchema).min(1).max(MOST_ITEMS), date: z.string().length(ISO_DAY_LENGTH).optional() }))
    .min(PICKER_WEEK_DAYS[0])
    .max(PICKER_WEEK_DAYS[PICKER_WEEK_DAYS.length - 1]),
});

/** Saves a picked week as one program of the person's own, and puts each day on its date when
 * every day has one. */
async function savePickedWeek(user: Actor, body: z.infer<typeof weekSchema>): Promise<{ programId: number; dayPaths: string[] }> {
  const c = choicesFrom(body.choices, DEFAULT_PICKER_CHOICES);
  const program = await storage.createProgramWithStructure(user.id, structureFor(body.name, c, body.days));
  if (user.role === "admin") await storage.setProgramPublished(program.id, false);
  await savePickerChoices(user.id, c);
  const dates = body.days.map((d) => d.date).filter((d): d is string => d !== undefined);
  if (dates.length !== body.days.length) return { programId: program.id, dayPaths: [] };
  const start = [...dates].sort()[0];
  const schedule = await storage.getProgramSchedule(program.id, start);
  const on = schedule.map((day, i) => ({ programDayId: day.programDayId, date: dates[i] ?? start }));
  const overrides = Object.fromEntries(on.map((d) => [String(d.programDayId), d.date]));
  const { created } = await storage.createAssignment(user.id, program.id, [{ athleteId: user.id, correctivesEnabled: true }], start, overrides, 1);
  const assignmentId = created[0]?.id;
  return { programId: program.id, dayPaths: assignmentId ? on.map((d) => ownTrainingDayRoute(user.role, assignmentId, d.programDayId, d.date)) : [] };
}

/* ------------------------------------------------------------------ a sentence, for Hardy and the AI coach */

export type PickerPage = { path: string; title: string; what: string };
export type PickerAnswer = { answer: string; page: PickerPage; choices: PickerChoices | null };

const LOW_CHECK_IN = "red";

/** Hardy's answer to "I have 20 minutes and dumbbells" or "what should I do today": the picker,
 * opened on those choices. Null when the sentence asks for neither, or the person cannot use it. */
export async function pickerAnswerFor(user: Actor, text: string): Promise<PickerAnswer | null> {
  const path = pickerPathFor(user.role);
  if (!path) return null;
  const ask = workoutAskFrom(text, DEFAULT_PICKER_CHOICES);
  if (!ask || !(await mayUsePicker(user))) return null;
  if (ask.kind === "today") {
    return { answer: "Your calendar shows what is planned for today. If nothing is, the Workout Picker builds a session from the time and equipment you have.", page: { path, title: PICKER_TITLE, what: PICKER_WHAT }, choices: null };
  }
  const choices = workoutAskFrom(text, await pickerChoicesFor(user.id));
  if (!choices || choices.kind !== "build") return null;
  const c = choices.choices;
  // Pain or an injury in the sentence is a warning on the answer, never a refusal.
  const hurt = mentionsPainOrInjury(text);
  const answer = `${hurt ? `${INJURY_NOTICE} ` : ""}Here's the Workout Picker set to ${choicesInWords(c)}. Change anything there, then start it or save it.`;
  return { answer, page: { path: `${path}?${choicesToQuery(c)}`, title: PICKER_TITLE, what: hurt ? INJURY_NOTICE : PICKER_WHAT }, choices: c };
}

/** The AI coach's chat: a sentence that asks for one workout, or changes the one just shown, is
 * answered with the picker and no model. Returns the two saved messages, or null to let the chat
 * answer as it always has. */
export async function pickerChatReply(athleteId: number, content: string, today: string) {
  const [lastShown] = await db
    .select({ role: athleteChatMessages.role, pickerQuery: athleteChatMessages.pickerQuery })
    .from(athleteChatMessages)
    .where(eq(athleteChatMessages.athleteId, athleteId))
    .orderBy(desc(athleteChatMessages.id))
    .limit(1);
  const shown = lastShown?.role === "assistant" && lastShown.pickerQuery ? choicesFrom(new URLSearchParams(lastShown.pickerQuery)) : null;
  const changed = shown ? workoutFollowUpFrom(content, shown) : null;
  const asked = changed ? null : workoutAskFrom(content, await pickerChoicesFor(athleteId));
  const fresh = asked?.kind === "build" ? asked.choices : null;
  const low = fresh ? (await readinessToday({ id: athleteId, role: "athlete" }, today)) === LOW_CHECK_IN : false;
  const c = changed ?? (fresh ? { ...fresh, lighter: fresh.lighter || low } : null);
  if (!c) return null;
  const opening = changed ? "Changed it" : "I set up a workout in the Workout Picker";
  const lighter = low ? " Your check-in today was low, so it is one set lighter with no finisher." : "";
  const notice = mentionsPainOrInjury(content) ? `${INJURY_NOTICE} ` : "";
  const reply = `${notice}${opening}: ${choicesInWords(c)}.${lighter} Open it to swap anything, then start it or add it to your calendar.`;
  const [userMessage] = await db.insert(athleteChatMessages).values({ athleteId, role: "athlete", content }).returning();
  const [assistantMessage] = await db.insert(athleteChatMessages).values({ athleteId, role: "assistant", content: reply, pickerQuery: choicesToQuery(c) }).returning();
  return { userMessage, assistantMessage };
}

/* ------------------------------------------------------------------ routes */

const PREFIX_BY_ROLE = { athlete: "/api/athlete/workout-picker", coach: "/api/coach/my/workout-picker", admin: "/api/admin/my/workout-picker" } as const;
type PickerRoleName = keyof typeof PREFIX_BY_ROLE;
const NOT_FOR_YOU = "The Workout Picker is for training you plan yourself. Your coach sets your training.";

async function refused(user: Actor, res: Response): Promise<boolean> {
  if (await mayUsePicker(user)) return false;
  res.status(FORBIDDEN).json({ message: NOT_FOR_YOU });
  return true;
}

export function registerWorkoutPickerRoutes(app: Express): void {
  (Object.keys(PREFIX_BY_ROLE) as PickerRoleName[]).forEach((role) => {
    const prefix = PREFIX_BY_ROLE[role];

    app.get(prefix, requireRole(role), async (req, res) => {
      const user = currentUser(req);
      if (await refused(user, res)) return;
      const asked = typeof req.query.today === "string" && req.query.today.length === ISO_DAY_LENGTH ? req.query.today : isoDay(new Date());
      const [library, saved, history, readiness, starter, lastPicked] = await Promise.all([
        pickerLibraryFor(user.id),
        savedChoicesFor(user.id),
        pickerHistoryFor(user.id, asked),
        readinessToday(user, asked),
        starterProgram(),
        lastPickedWorkout(user.id),
      ]);
      res.json({ exercises: library, choices: saved.choices, firstVisit: saved.firstVisit, recentBases: history.recentBases, last: history.last, readiness, starter, lastPicked });
    });

    // The person's saved level, goal and equipment alone, for the Programs page's "Start here"
    // card. A coached athlete is answered, not refused: `allowed` false draws no picker there.
    app.get(`${prefix}/choices`, requireRole(role), async (req, res) => {
      const user = currentUser(req);
      if (!(await mayUsePicker(user))) return res.json({ allowed: false, choices: DEFAULT_PICKER_CHOICES, firstVisit: true });
      const saved = await savedChoicesFor(user.id);
      res.json({ allowed: true, choices: saved.choices, firstVisit: saved.firstVisit });
    });

    app.put(`${prefix}/choices`, requireRole(role), async (req, res) => {
      const user = currentUser(req);
      if (await refused(user, res)) return;
      const parsed = choicesSchema.safeParse(req.body);
      if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "Those choices could not be read." });
      await savePickerChoices(user.id, choicesFrom(parsed.data.choices, DEFAULT_PICKER_CHOICES));
      res.json({ ok: true });
    });

    app.post(`${prefix}/repeat`, requireRole(role), async (req, res) => {
      const user = currentUser(req);
      if (await refused(user, res)) return;
      const parsed = z.object({ programId: z.number().int().positive(), date: z.string().length(ISO_DAY_LENGTH) }).safeParse(req.body);
      if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "That workout could not be read." });
      const again = await repeatPickedWorkout(user, parsed.data.programId, parsed.data.date);
      if (!again) return res.status(NOT_FOUND).json({ message: "That workout is not in your programs any more." });
      res.status(CREATED).json(again);
    });

    app.post(`${prefix}/weeks`, requireRole(role), async (req, res) => {
      const user = currentUser(req);
      if (await refused(user, res)) return;
      const parsed = weekSchema.safeParse(req.body);
      if (!parsed.success) return res.status(BAD_REQUEST).json({ message: "That week could not be read." });
      const visible = new Set((await storage.getVisibleExercisesForCoach(user.id)).map((e) => e.id));
      const unknown = parsed.data.days.flatMap((d) => d.items).filter((it) => !visible.has(it.exerciseId));
      if (unknown.length > 0) return res.status(BAD_REQUEST).json({ message: "One of those exercises is not in your library any more. Build the week again." });
      res.status(CREATED).json(await savePickedWeek(user, parsed.data));
    });

    app.post(`${prefix}/workouts`, requireRole(role), async (req, res) => {
      const user = currentUser(req);
      if (await refused(user, res)) return;
      const parsed = saveSchema.safeParse(req.body);
      if (!parsed.success) return res.status(BAD_REQUEST).json({ message: parsed.error.issues[0]?.message ?? "That workout could not be read." });
      const visible = new Set((await storage.getVisibleExercisesForCoach(user.id)).map((e) => e.id));
      const unknown = parsed.data.items.filter((it) => !visible.has(it.exerciseId));
      if (unknown.length > 0) return res.status(BAD_REQUEST).json({ message: "One of those exercises is not in your library any more. Build the workout again." });
      res.status(CREATED).json(await savePickedWorkout(user, parsed.data));
    });
  });
}
