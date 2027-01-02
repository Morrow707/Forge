/**
 * THE AI COACH'S CHAT ANSWERS FOUR THINGS WITH NO AI, AND ITS REPLIES CARRY BUTTONS (2027-01-01).
 *
 * The rules and the sentences are shared/coach-chat-actions.ts. This file reads the person's own
 * calendar and exercise library for them, saves the two chat messages, and puts an "Open" button
 * under an AI reply for each posted Forge program the reply names.
 *
 * The chat is open to Free Agents only (the route), so every address here is an athlete's.
 * Nothing here changes the calendar: a "Move to tomorrow" button is a request the person's own
 * tap sends to the calendar's own route, which applies its own rules (a logged day never moves).
 */
import { and, eq } from "drizzle-orm";
import { addDays, formatISO, parseISO } from "date-fns";
import { assignments, athleteChatMessages, exercises, programExercises, programs, users } from "@shared/schema";
import { COACH_CUE_LENGTH, coachAskFrom, percentSentence, platesSentence, programsNamedIn, type ChatAction, type CoachAsk } from "@shared/coach-chat-actions";
import { searchExercises } from "@shared/exercise-search";
import { OWN_TRAINING_ROUTES, ownTrainingDayRoute } from "@shared/own-training-routes";
import { db } from "./db";
import { listOwnCalendarPrograms, missedOwnCalendarDays, ownScope } from "./own-calendar";
import { storage } from "./storage";

const ROLE = "athlete";
const MOVE_API = "/api/my/calendar/move-day";
const SKIP_WEEK_API = "/api/my/calendar/skip-week";
const DAYS_IN_A_WEEK = 7;
const MOST_DAYS = 3;
const PICKER_BUTTON: ChatAction = { kind: "link", label: "Open the Workout Picker", href: OWN_TRAINING_ROUTES.athlete.picker };

type Answer = { reply: string; actions: ChatAction[] };
type TodayDay = { assignmentId: number; programName: string; programDayId: number; calendarWeekNumber: number; title: string; logged: boolean };

/** The strength days the person's calendar shows today, in the calendar's own order. */
async function daysToday(athleteId: number, today: string): Promise<TodayDay[]> {
  const onCalendar = await listOwnCalendarPrograms(ownScope(athleteId), today);
  return onCalendar
    .filter((p) => p.kind === "exercise")
    .flatMap((p) =>
      p.upcoming
        .filter((d) => d.date === today && !d.isRestDay && d.hiddenBy === null)
        .map((d) => ({ assignmentId: p.assignmentId, programName: p.programName, programDayId: d.programDayId, calendarWeekNumber: d.calendarWeekNumber, title: d.title, logged: d.logged })),
    )
    .slice(0, MOST_DAYS);
}

async function todayAnswer(athleteId: number, today: string): Promise<Answer> {
  const days = await daysToday(athleteId, today);
  if (days.length === 0) {
    return { reply: "Nothing you added yourself is planned for today. The Workout Picker can build a session from the time and equipment you have.", actions: [PICKER_BUTTON] };
  }
  // A one-day program's day has the program's own name: say it once.
  const named = days.map((d) => (d.title === d.programName ? d.title : `${d.title} (${d.programName})`)).join("; ");
  const actions = days.map((d): ChatAction => ({ kind: "link", label: `Open ${d.title}`, href: ownTrainingDayRoute(ROLE, d.assignmentId, d.programDayId, today) }));
  return { reply: `Today: ${named}.`, actions };
}

async function moveAnswer(athleteId: number, today: string): Promise<Answer> {
  const movable = (await daysToday(athleteId, today)).filter((d) => !d.logged);
  if (movable.length === 0) {
    return { reply: "Nothing unlogged that you added yourself is planned for today, so there is nothing to move.", actions: [] };
  }
  const tomorrow = formatISO(addDays(parseISO(today), 1), { representation: "date" });
  const actions = movable.map((d): ChatAction => ({
    kind: "post",
    label: `Move ${d.title} to tomorrow`,
    api: MOVE_API,
    body: { kind: "exercise", assignmentId: d.assignmentId, programDayId: d.programDayId, calendarWeekNumber: d.calendarWeekNumber, toDate: tomorrow },
    done: "Moved to tomorrow.",
  }));
  return { reply: "Tap to move it. Nothing changes until you do, and the rest of the program stays where it is.", actions };
}

/** "I missed a week": a button per program of the person's own that has workouts not logged in the
 * last seven days. The tap sends the calendar's own skip-a-week request from seven days ago, so
 * those workouts and every one after them move a week later; a logged workout stays on its day. */
async function missedWeekAnswer(athleteId: number, today: string): Promise<Answer> {
  const weekAgo = formatISO(addDays(parseISO(today), -DAYS_IN_A_WEEK), { representation: "date" });
  const missed = (await missedOwnCalendarDays(ownScope(athleteId), weekAgo, today)).slice(0, MOST_DAYS);
  if (missed.length === 0) {
    return { reply: "No workout of a program you added yourself went unlogged in the last 7 days, so there is nothing to move.", actions: [] };
  }
  const actions = missed.map((p): ChatAction => ({
    kind: "post",
    label: `Move ${p.programName} a week later`,
    api: SKIP_WEEK_API,
    body: { kind: p.kind, assignmentId: p.assignmentId, weekStart: weekAgo },
    done: "Moved a week later.",
  }));
  const counted = missed.map((p) => `${p.missed} in ${p.programName}`).join(", ");
  return {
    reply: `Workouts not logged in the last 7 days: ${counted}. Tap to move them, and every workout after them, a week later. Workouts you logged stay on the day you did them. Nothing changes until you tap.`,
    actions,
  };
}

/** A button for each lift in today's own workout whose name has the word. The swap is the
 * program's own swap (the route picks a replacement that fits), made when the person taps. */
async function swapAnswer(athleteId: number, word: string, today: string): Promise<Answer> {
  const days = (await daysToday(athleteId, today)).filter((d) => !d.logged);
  const found = await Promise.all(
    days.map(async (d) => {
      const [own] = await db
        .select({ programId: assignments.programId })
        .from(assignments)
        .innerJoin(programs, eq(assignments.programId, programs.id))
        .where(and(eq(assignments.id, d.assignmentId), eq(programs.coachId, athleteId)));
      if (!own) return [];
      const lifts = await db
        .select({ id: programExercises.id, name: exercises.name })
        .from(programExercises)
        .innerJoin(exercises, eq(programExercises.exerciseId, exercises.id))
        .where(eq(programExercises.dayId, d.programDayId));
      return lifts.filter((l) => l.name.toLowerCase().includes(word)).map((l) => ({ ...l, programId: own.programId }));
    }),
  );
  const lifts = found.flat().slice(0, MOST_DAYS);
  if (lifts.length === 0) {
    return { reply: `Nothing named "${word}" is in a workout of your own planned for today. Open the workout and use Swap on the exercise, or build a new one in the Workout Picker.`, actions: [PICKER_BUTTON] };
  }
  const actions = lifts.map((l): ChatAction => ({
    kind: "post",
    label: `Swap ${l.name}`,
    api: `/api/athlete/programs/${l.programId}/swap-exercise`,
    body: { programExerciseId: l.id, reason: "Asked for in the chat", notes: "" },
    done: "Swapped. Open today's workout to see it.",
  }));
  return { reply: "Tap to swap it for another lift that trains the same thing. Nothing changes until you do.", actions };
}

/** The week in review: the weekly summary the dashboard shows. Null lets the chat answer. */
async function weekAnswer(athleteId: number): Promise<Answer | null> {
  const { digest } = await storage.getOrCreateAthleteDigest(athleteId);
  return digest ? { reply: digest.digest, actions: [{ kind: "link", label: "Open your progress", href: "/athlete/progress" }] } : null;
}

/** The library's own words for an exercise, and its page. Null when the library has no match. */
async function howToAnswer(athleteId: number, name: string): Promise<Answer | null> {
  const library = await storage.getVisibleExercisesForCoach(athleteId);
  const [found] = searchExercises(library, name);
  if (!found || !found.instructions) return null;
  const cue = found.instructions.length > COACH_CUE_LENGTH ? `${found.instructions.slice(0, COACH_CUE_LENGTH).trimEnd()}...` : found.instructions;
  const page = `/athlete/exercises/${found.id}`;
  return { reply: `${found.name}: ${cue}`, actions: [{ kind: "link", label: found.videoUrl ? "Open it and watch the demo" : "Open the exercise", href: page }] };
}

async function answerFor(athleteId: number, ask: CoachAsk, today: string): Promise<Answer | null> {
  if (ask.kind === "today") return todayAnswer(athleteId, today);
  if (ask.kind === "moveToday") return moveAnswer(athleteId, today);
  if (ask.kind === "missedWeek") return missedWeekAnswer(athleteId, today);
  if (ask.kind === "swapToday") return swapAnswer(athleteId, ask.word, today);
  if (ask.kind === "week") return weekAnswer(athleteId);
  if (ask.kind === "percent") return { reply: percentSentence(ask), actions: [] };
  if (ask.kind === "plates") return { reply: platesSentence(ask.weight, ask.unit), actions: [] };
  return howToAnswer(athleteId, ask.name);
}

/** Answers one of the four kinds of sentence with no AI and saves both messages; null lets the
 * chat answer as it always has. */
export async function coachActionReply(athleteId: number, content: string, today: string) {
  const ask = coachAskFrom(content);
  const answer = ask ? await answerFor(athleteId, ask, today) : null;
  if (!answer) return null;
  const [userMessage] = await db.insert(athleteChatMessages).values({ athleteId, role: "athlete", content }).returning();
  const [assistantMessage] = await db
    .insert(athleteChatMessages)
    .values({ athleteId, role: "assistant", content: answer.reply, actions: answer.actions.length > 0 ? answer.actions : null })
    .returning();
  return { userMessage, assistantMessage };
}

/** Puts an "Open" button under an AI reply for each posted Forge program the reply names, and
 * returns the message as saved. A reply that names none is returned unchanged. */
export async function withProgramButtons<M extends { id: number; content: string }>(message: M): Promise<M & { actions?: unknown }> {
  const posted = await db
    .select({ id: programs.id, name: programs.name })
    .from(programs)
    .innerJoin(users, eq(programs.coachId, users.id))
    .where(and(eq(programs.isPublished, true), eq(users.role, "admin")));
  const named = programsNamedIn(message.content, posted);
  if (named.length === 0) return message;
  const actions: ChatAction[] = named.map((p) => ({ kind: "link", label: `Open ${p.name}`, href: `/athlete/programs/${p.id}` }));
  await db.update(athleteChatMessages).set({ actions }).where(eq(athleteChatMessages.id, message.id));
  return { ...message, actions };
}
