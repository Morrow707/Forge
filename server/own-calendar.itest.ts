/**
 * MOVING A DAY AND REMOVING A PROGRAM ON YOUR OWN CALENDAR, THROUGH THE REAL ROUTES (2026-12-10).
 *
 * Claimed, each against real Postgres:
 *   - a day moved to a new date shows on that date and no longer on the old one;
 *   - the second visit of a repeated program moves without moving the first;
 *   - a day with something recorded on it is not moved; a day that was only opened is;
 *   - removing a program with nothing logged deletes it;
 *   - removing a program with a logged day keeps that day and its log, and nothing after it shows;
 *   - a program a coach assigned to an athlete is not the athlete's to move or remove, and
 *     another account's program is not found.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { assignments, coachAthletes, coachStaff, notifications, programDays, programWeeks, programs, workoutLogs } from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestClient, type TestServer } from "./test-support/http-app";

const ISO_DATE_LENGTH = 10;
const OK = 200;
const CREATED = 201;
const NOT_FOUND = 404;
const CONFLICT = 409;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
/** The notification is written without being awaited, so the test waits for it. */
const NOTIFY_WAIT_MS = 50;
const NOTIFY_TRIES = 40;
/** The program's two training days sit on day 1 and day 3 of its week. */
const DAY_B_NUMBER = 3;
const DAY_B = DAY_B_NUMBER - 1;
const WEEK = 7;
const TWO_VISITS = 2;
const SECOND_VISIT = 2;
/** Offsets from today that days are moved to, and the window the calendar is read over. */
const MOVED_B = 5;
const MOVED_SECOND_A = 8;
const ELSEWHERE = 4;
const LOOK_BACK = -7;
const LOOK_AHEAD = 60;
const MS_PER_DAY = 86_400_000;
const TODAY = new Date().toISOString().slice(0, ISO_DATE_LENGTH);
const daysFromToday = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * MS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);

type ListedDay = { programDayId: number; calendarWeekNumber: number; date: string; logged: boolean };
type ListedProgram = { kind: string; assignmentId: number; programName: string; loggedDays: number; upcoming: ListedDay[] };

let server: TestServer;
let soloClient: TestClient;
let otherClient: TestClient;
let coachedClient: TestClient;
let coachClient: TestClient;
let outsideCoachClient: TestClient;
let trainerClient: TestClient;
let ids: { solo: number; coach: number; coached: number; programId: number; dayIds: number[] };

/** One week, two training days (day 1 and day 3). */
async function makeProgram(ownerId: number, name: string) {
  const [p] = await db.insert(programs).values({ coachId: ownerId, name }).returning();
  const [week] = await db.insert(programWeeks).values({ programId: p.id, weekNumber: 1 }).returning();
  const days = await db
    .insert(programDays)
    .values([
      { weekId: week.id, dayNumber: 1, title: "Day A" },
      { weekId: week.id, dayNumber: DAY_B_NUMBER, title: "Day B" },
    ])
    .returning();
  return { programId: p.id, dayIds: days.sort((a, b) => a.dayNumber - b.dayNumber).map((d) => d.id) };
}

async function selfAssign(client: TestClient, programId: number, durationWeeks = 1): Promise<number> {
  const before = await db.select({ id: assignments.id }).from(assignments);
  const res = await client.post("/api/athlete/my/assignments", { programId, startDate: TODAY, durationWeeks });
  expect(res.status).toBe(CREATED);
  const after = await db.select({ id: assignments.id }).from(assignments);
  const known = new Set(before.map((r) => r.id));
  return after.find((r) => !known.has(r.id))!.id;
}

async function listed(client: TestClient): Promise<ListedProgram[]> {
  const res = await client.get(`/api/my/calendar/programs?today=${TODAY}`);
  expect(res.status).toBe(OK);
  return res.body;
}

async function calendarDates(client: TestClient, assignmentId: number): Promise<string[]> {
  const res = await client.get(`/api/athlete/calendar?start=${daysFromToday(LOOK_BACK)}&end=${daysFromToday(LOOK_AHEAD)}`);
  expect(res.status).toBe(OK);
  return res.body.filter((e: { assignmentId: number }) => e.assignmentId === assignmentId).map((e: { date: string }) => e.date).sort();
}

beforeAll(async () => {
  server = await startTestServer();
  await resetDatabase();
  const solo = await makeLoginableUser({ role: "athlete", name: "Solo Lifter" });
  const other = await makeLoginableUser({ role: "athlete", name: "Other Lifter" });
  const coach = await makeLoginableUser({ role: "coach", name: "Head Coach" });
  const coached = await makeLoginableUser({ role: "athlete", name: "Coached Athlete" });
  await db.insert(coachAthletes).values({ coachId: coach.id, athleteId: coached.id });
  const program = await makeProgram(solo.id, "Two Day Split");
  ids = { solo: solo.id, coach: coach.id, coached: coached.id, ...program };
  soloClient = await loginAs(server.baseUrl, solo);
  otherClient = await loginAs(server.baseUrl, other);
  coachedClient = await loginAs(server.baseUrl, coached);
  coachClient = await loginAs(server.baseUrl, coach);
  const outsideCoach = await makeLoginableUser({ role: "coach", name: "Other Program" });
  outsideCoachClient = await loginAs(server.baseUrl, outsideCoach);
  const trainer = await makeLoginableUser({ role: "coach", name: "Athletic Trainer" });
  await db.insert(coachStaff).values({ primaryCoachId: coach.id, staffCoachId: trainer.id, staffKind: "athletic_trainer" });
  trainerClient = await loginAs(server.baseUrl, trainer);
});

afterAll(async () => {
  await server.close();
});

describe("changing your own calendar", () => {
  it("moves a day: it shows on the new date and not the old one", async () => {
    const assignmentId = await selfAssign(soloClient, ids.programId);
    expect(await calendarDates(soloClient, assignmentId)).toEqual([TODAY, daysFromToday(DAY_B)]);
    const res = await soloClient.post("/api/my/calendar/move-day", {
      kind: "exercise",
      assignmentId,
      programDayId: ids.dayIds[1],
      calendarWeekNumber: 1,
      toDate: daysFromToday(MOVED_B),
    });
    expect(res.status).toBe(OK);
    expect(await calendarDates(soloClient, assignmentId)).toEqual([TODAY, daysFromToday(MOVED_B)]);
    const mine = (await listed(soloClient)).find((p) => p.assignmentId === assignmentId)!;
    expect(mine.upcoming.map((d) => d.date)).toEqual([TODAY, daysFromToday(MOVED_B)]);
    await db.delete(assignments).where(eq(assignments.id, assignmentId));
  });

  it("moves the second visit of a repeated program without moving the first", async () => {
    const assignmentId = await selfAssign(soloClient, ids.programId, TWO_VISITS);
    expect(await calendarDates(soloClient, assignmentId)).toEqual([TODAY, daysFromToday(DAY_B), daysFromToday(WEEK), daysFromToday(WEEK + DAY_B)]);
    const res = await soloClient.post("/api/my/calendar/move-day", {
      kind: "exercise",
      assignmentId,
      programDayId: ids.dayIds[0],
      calendarWeekNumber: SECOND_VISIT,
      toDate: daysFromToday(MOVED_SECOND_A),
    });
    expect(res.status).toBe(OK);
    expect(await calendarDates(soloClient, assignmentId)).toEqual([TODAY, daysFromToday(DAY_B), daysFromToday(MOVED_SECOND_A), daysFromToday(WEEK + DAY_B)]);
    // The same session cannot sit on one date twice.
    const clash = await soloClient.post("/api/my/calendar/move-day", {
      kind: "exercise",
      assignmentId,
      programDayId: ids.dayIds[0],
      calendarWeekNumber: SECOND_VISIT,
      toDate: TODAY,
    });
    expect(clash.status).toBe(CONFLICT);
    await db.delete(assignments).where(eq(assignments.id, assignmentId));
  });

  it("does not move a day that already has a log", async () => {
    const assignmentId = await selfAssign(soloClient, ids.programId);
    await db.insert(workoutLogs).values({ assignmentId, programDayId: ids.dayIds[0], athleteId: ids.solo, date: TODAY, completed: true });
    const res = await soloClient.post("/api/my/calendar/move-day", {
      kind: "exercise",
      assignmentId,
      programDayId: ids.dayIds[0],
      calendarWeekNumber: 1,
      toDate: daysFromToday(ELSEWHERE),
    });
    expect(res.status).toBe(CONFLICT);
    expect(res.body.message).toContain("already has a workout logged");
    expect(await calendarDates(soloClient, assignmentId)).toEqual([TODAY, daysFromToday(DAY_B)]);
    await db.delete(assignments).where(eq(assignments.id, assignmentId));
  });

  it("treats a day that was only opened as not logged: it moves, its empty log goes with it, and the program still deletes", async () => {
    const assignmentId = await selfAssign(soloClient, ids.programId);
    // Opening a day saves a log with nothing on it.
    await db.insert(workoutLogs).values({ assignmentId, programDayId: ids.dayIds[0], athleteId: ids.solo, date: TODAY });
    const mine = (await listed(soloClient)).find((p) => p.assignmentId === assignmentId)!;
    expect(mine.loggedDays).toBe(0);
    expect(mine.upcoming[0]!.logged).toBe(false);
    const res = await soloClient.post("/api/my/calendar/move-day", {
      kind: "exercise",
      assignmentId,
      programDayId: ids.dayIds[0],
      calendarWeekNumber: 1,
      toDate: daysFromToday(ELSEWHERE),
    });
    expect(res.status).toBe(OK);
    const logs = await db.select().from(workoutLogs).where(eq(workoutLogs.assignmentId, assignmentId));
    expect(logs.map((l) => l.date)).toEqual([daysFromToday(ELSEWHERE)]);
    const removed = await soloClient.post("/api/my/calendar/remove-program", { kind: "exercise", assignmentId, today: TODAY });
    expect(removed.body.outcome).toBe("deleted");
  });

  it("removes a program with nothing logged by deleting it", async () => {
    const assignmentId = await selfAssign(soloClient, ids.programId);
    const res = await soloClient.post("/api/my/calendar/remove-program", { kind: "exercise", assignmentId, today: TODAY });
    expect(res.status).toBe(OK);
    expect(res.body.outcome).toBe("deleted");
    expect(await db.select().from(assignments).where(eq(assignments.id, assignmentId))).toHaveLength(0);
    expect(await calendarDates(soloClient, assignmentId)).toEqual([]);
  });

  it("removes a program with a logged day: the day and its log stay, nothing after it shows", async () => {
    const assignmentId = await selfAssign(soloClient, ids.programId, TWO_VISITS);
    await db.insert(workoutLogs).values({ assignmentId, programDayId: ids.dayIds[0], athleteId: ids.solo, date: TODAY, completed: true });
    const res = await soloClient.post("/api/my/calendar/remove-program", { kind: "exercise", assignmentId, today: TODAY });
    expect(res.status).toBe(OK);
    expect(res.body).toEqual({ outcome: "ended", endedOn: TODAY, keptLoggedDays: 1, programName: "Two Day Split" });
    expect(await calendarDates(soloClient, assignmentId)).toEqual([TODAY]);
    expect(await db.select().from(workoutLogs).where(eq(workoutLogs.assignmentId, assignmentId))).toHaveLength(1);
    // Nothing left to change, so it is no longer listed.
    expect((await listed(soloClient)).some((p) => p.assignmentId === assignmentId)).toBe(false);
  });

  it("is only for a program the reader put there themselves", async () => {
    const mine = await selfAssign(soloClient, ids.programId);
    const [fromCoach] = await db
      .insert(assignments)
      .values({ programId: ids.programId, athleteId: ids.coached, coachId: ids.coach, startDate: TODAY })
      .returning();
    expect((await listed(coachedClient)).some((p) => p.assignmentId === fromCoach.id)).toBe(false);
    const coachAssigned = await coachedClient.post("/api/my/calendar/remove-program", { kind: "exercise", assignmentId: fromCoach.id });
    expect(coachAssigned.status).toBe(NOT_FOUND);
    const stranger = await otherClient.post("/api/my/calendar/remove-program", { kind: "exercise", assignmentId: mine });
    expect(stranger.status).toBe(NOT_FOUND);
    const strangerMove = await otherClient.post("/api/my/calendar/move-day", {
      kind: "exercise",
      assignmentId: mine,
      programDayId: ids.dayIds[0],
      calendarWeekNumber: 1,
      toDate: daysFromToday(ELSEWHERE),
    });
    expect(strangerMove.status).toBe(NOT_FOUND);
    expect(await db.select().from(assignments).where(eq(assignments.id, mine))).toHaveLength(1);
    expect(await db.select().from(assignments).where(eq(assignments.id, fromCoach.id))).toHaveLength(1);
  });
});

async function waitForNotification(userId: number, type: string): Promise<number> {
  const count = async () =>
    (await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, type)))).length;
  const poll = async (triesLeft: number): Promise<number> => {
    const n = await count();
    if (n > 0 || triesLeft === 0) return n;
    await new Promise((resolve) => setTimeout(resolve, NOTIFY_WAIT_MS));
    return poll(triesLeft - 1);
  };
  return poll(NOTIFY_TRIES);
}

describe("a coach changing a roster athlete's calendar", () => {
  const base = () => `/api/coach/roster/${ids.coached}/calendar`;
  const assignFromCoach = async () => {
    const [row] = await db
      .insert(assignments)
      .values({ programId: ids.programId, athleteId: ids.coached, coachId: ids.coach, startDate: TODAY })
      .returning();
    return row.id;
  };

  it("lists what the staff assigned and not what the athlete added themselves", async () => {
    await db.delete(assignments).where(eq(assignments.athleteId, ids.coached));
    const fromCoach = await assignFromCoach();
    const [selfAdded] = await db
      .insert(assignments)
      .values({ programId: ids.programId, athleteId: ids.coached, coachId: ids.coached, startDate: TODAY })
      .returning();
    const res = await coachClient.get(`${base()}/programs?today=${TODAY}`);
    expect(res.status).toBe(OK);
    expect(res.body.map((p: ListedProgram) => p.assignmentId)).toEqual([fromCoach]);
    const notTheirs = await coachClient.post(`${base()}/remove-program`, { kind: "exercise", assignmentId: selfAdded.id });
    expect(notTheirs.status).toBe(NOT_FOUND);
    await db.delete(assignments).where(eq(assignments.athleteId, ids.coached));
  });

  it("moves a day, the athlete sees it on the new date and is told", async () => {
    const assignmentId = await assignFromCoach();
    const res = await coachClient.post(`${base()}/move-day`, {
      kind: "exercise",
      assignmentId,
      programDayId: ids.dayIds[1],
      calendarWeekNumber: 1,
      toDate: daysFromToday(MOVED_B),
    });
    expect(res.status).toBe(OK);
    expect(await calendarDates(coachedClient, assignmentId)).toEqual([TODAY, daysFromToday(MOVED_B)]);
    expect(await waitForNotification(ids.coached, "calendar_changed")).toBe(1);
  });

  it("removes the program from the athlete's calendar", async () => {
    const [row] = await db.select().from(assignments).where(eq(assignments.athleteId, ids.coached));
    const res = await coachClient.post(`${base()}/remove-program`, { kind: "exercise", assignmentId: row!.id, today: TODAY });
    expect(res.status).toBe(OK);
    expect(res.body.outcome).toBe("deleted");
    expect(await calendarDates(coachedClient, row!.id)).toEqual([]);
  });

  it("refuses a coach from another program, an athletic trainer, and a move for a parked athlete", async () => {
    const assignmentId = await assignFromCoach();
    const move = { kind: "exercise", assignmentId, programDayId: ids.dayIds[0], calendarWeekNumber: 1, toDate: daysFromToday(ELSEWHERE) };
    expect((await outsideCoachClient.get(`${base()}/programs`)).status).toBe(NOT_FOUND);
    expect((await outsideCoachClient.post(`${base()}/move-day`, move)).status).toBe(NOT_FOUND);
    expect((await outsideCoachClient.post(`${base()}/remove-program`, { kind: "exercise", assignmentId })).status).toBe(NOT_FOUND);
    expect((await trainerClient.post(`${base()}/move-day`, move)).status).toBe(FORBIDDEN);
    expect((await trainerClient.post(`${base()}/remove-program`, { kind: "exercise", assignmentId })).status).toBe(FORBIDDEN);
    await db.update(coachAthletes).set({ heldAt: new Date() }).where(eq(coachAthletes.athleteId, ids.coached));
    const parked = await coachClient.post(`${base()}/move-day`, move);
    expect(parked.status).toBe(BAD_REQUEST);
    expect(parked.body.message).toContain("Coached Athlete");
    await db.update(coachAthletes).set({ heldAt: null }).where(eq(coachAthletes.athleteId, ids.coached));
    expect(await db.select().from(assignments).where(eq(assignments.id, assignmentId))).toHaveLength(1);
    expect(await calendarDates(coachedClient, assignmentId)).toEqual([TODAY, daysFromToday(DAY_B)]);
  });
});
