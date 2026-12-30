/**
 * REPEAT, SKIP A WEEK, DELETE, SWAP AND COPY ON THE CALENDAR, THROUGH THE REAL ROUTES (2026-12-29).
 * Scott: "Repeat every: ... if I select Monday it repeats every Monday ... and then ask me when it
 * wants to end", a "3 line button" on a calendar workout, and "I should be able to quick add from
 * my calendar".
 *
 * Claimed, each against real Postgres:
 *   - a program added with a weekday repeat lands on those weekdays until the end date;
 *   - Repeat lays an existing program out again from a day on, and a logged day keeps its date;
 *   - Skip a week moves every unlogged day from that week on by seven days;
 *   - Delete takes one day, this day and after, or the whole program off, and never a logged day;
 *   - Swap ends the old program's unlogged days from that day and starts the new one there;
 *   - Copy this week puts the week's sessions a week later as a new assignment;
 *   - two programs on one date both show on the calendar;
 *   - a coach does the same on a roster athlete's calendar and the athlete is told.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { assignments, coachAthletes, notifications, programDays, programWeeks, programs, workoutLogs } from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestClient, type TestServer } from "./test-support/http-app";
import { addDaysIso, weekdayOfIso } from "@shared/weekday-schedule";

const OK = 200;
const CREATED = 201;
const CONFLICT = 409;
const BAD_REQUEST = 400;
const WEEK = 7;
const LOOK_AHEAD = 120;
const NOTIFY_WAIT_MS = 50;
const NOTIFY_TRIES = 40;
const ISO_DATE_LENGTH = 10;
const TODAY = new Date().toISOString().slice(0, ISO_DATE_LENGTH);
/** The next Monday on or after today, so every case starts on a known weekday. */
const MONDAY = (() => {
  let d = TODAY;
  while (weekdayOfIso(d) !== 1) d = addDaysIso(d, 1);
  return d;
})();
const MON = 1;
const WED = 3;
const FRI = 5;

let server: TestServer;
let solo: TestClient;
let coachClient: TestClient;
let ids: { solo: number; coach: number; athlete: number; threeDay: number; other: number; coachProgram: number };

/** One week: three training days and a rest day between the first two. */
async function makeProgram(ownerId: number, name: string) {
  const [p] = await db.insert(programs).values({ coachId: ownerId, name }).returning();
  const [week] = await db.insert(programWeeks).values({ programId: p.id, weekNumber: 1 }).returning();
  await db.insert(programDays).values([
    { weekId: week.id, dayNumber: 1, title: "Lower A" },
    { weekId: week.id, dayNumber: 2, title: "Rest", isRestDay: true },
    { weekId: week.id, dayNumber: 3, title: "Upper A" },
    { weekId: week.id, dayNumber: 4, title: "Full Body" },
  ]);
  return p.id;
}

async function add(client: TestClient, programId: number, startDate: string, repeat?: { weekdays: number[]; endDate: string }): Promise<number> {
  const res = await client.post("/api/my/season-assignments", { programs: [{ programId, startDate, ...(repeat ? { repeat } : {}) }] });
  expect(res.status, JSON.stringify(res.body)).toBe(CREATED);
  return res.body.created[0].id;
}

type Entry = { assignmentId: number; programDayId: number; calendarWeekNumber: number; date: string; title: string; isRestDay: boolean };

async function calendar(client: TestClient, path = "/api/athlete/calendar"): Promise<Entry[]> {
  const res = await client.get(`${path}?start=${addDaysIso(TODAY, -WEEK)}&end=${addDaysIso(TODAY, LOOK_AHEAD)}`);
  expect(res.status).toBe(OK);
  return res.body;
}

async function datesOf(client: TestClient, assignmentId: number, path?: string): Promise<string[]> {
  return (await calendar(client, path)).filter((e) => e.assignmentId === assignmentId && !e.isRestDay).map((e) => e.date).sort();
}

beforeAll(async () => {
  server = await startTestServer();
  await resetDatabase();
  const soloUser = await makeLoginableUser({ role: "athlete", name: "Taylor Free" });
  const coach = await makeLoginableUser({ role: "coach", name: "Family Coach" });
  const athlete = await makeLoginableUser({ role: "athlete", name: "Sophia Client" });
  await db.insert(coachAthletes).values({ coachId: coach.id, athleteId: athlete.id });
  ids = {
    solo: soloUser.id,
    coach: coach.id,
    athlete: athlete.id,
    threeDay: await makeProgram(soloUser.id, "Gen Pop Three Day"),
    other: await makeProgram(soloUser.id, "Other Program"),
    coachProgram: await makeProgram(coach.id, "Coach Program"),
  };
  solo = await loginAs(server.baseUrl, soloUser);
  coachClient = await loginAs(server.baseUrl, coach);
});

afterAll(async () => {
  await server.close();
});

describe("a program added with Repeat every", () => {
  it("lands on Monday, Wednesday and Friday until the end date, and nowhere else", async () => {
    const end = addDaysIso(MONDAY, 2 * WEEK - 1);
    const id = await add(solo, ids.threeDay, MONDAY, { weekdays: [MON, WED, FRI], endDate: end });
    const dates = await datesOf(solo, id);
    expect(dates).toEqual([0, 2, 4, 7, 9, 11].map((n) => addDaysIso(MONDAY, n)));
    expect(dates.every((d) => [MON, WED, FRI].includes(weekdayOfIso(d)))).toBe(true);
    await db.delete(assignments).where(eq(assignments.id, id));
  });

  it("refuses an end date before the start, before anything is created", async () => {
    const before = await db.select().from(assignments);
    const res = await solo.post("/api/my/season-assignments", {
      programs: [{ programId: ids.threeDay, startDate: MONDAY, repeat: { weekdays: [MON], endDate: addDaysIso(MONDAY, -1) } }],
    });
    expect(res.status).toBe(BAD_REQUEST);
    expect((await db.select().from(assignments)).length).toBe(before.length);
  });
});

describe("the calendar menu on your own calendar", () => {
  it("Repeat lays the program out again from a day on and keeps a logged day where it was done", async () => {
    const id = await add(solo, ids.threeDay, MONDAY);
    const first = (await calendar(solo)).find((e) => e.assignmentId === id && e.title === "Lower A")!;
    await db.insert(workoutLogs).values({ assignmentId: id, programDayId: first.programDayId, athleteId: ids.solo, date: first.date, completed: true });
    const res = await solo.post("/api/my/calendar/repeat", {
      kind: "exercise",
      assignmentId: id,
      weekdays: [WED],
      endDate: addDaysIso(MONDAY, 3 * WEEK),
      from: MONDAY,
      today: TODAY,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(OK);
    const dates = await datesOf(solo, id);
    expect(dates[0]).toBe(MONDAY);
    expect(dates.slice(1).every((d) => weekdayOfIso(d) === WED)).toBe(true);
    await db.delete(assignments).where(eq(assignments.id, id));
  });

  it("Skip a week moves every day from that week on by seven days", async () => {
    const id = await add(solo, ids.threeDay, MONDAY);
    const before = await datesOf(solo, id);
    const res = await solo.post("/api/my/calendar/skip-week", { kind: "exercise", assignmentId: id, weekStart: addDaysIso(MONDAY, -1) });
    expect(res.status).toBe(OK);
    expect(await datesOf(solo, id)).toEqual(before.map((d) => addDaysIso(d, WEEK)));
    await db.delete(assignments).where(eq(assignments.id, id));
  });

  it("Delete takes off one day, then this day and after, and never a logged day", async () => {
    const id = await add(solo, ids.threeDay, MONDAY, { weekdays: [MON, WED, FRI], endDate: addDaysIso(MONDAY, 2 * WEEK - 1) });
    const entries = (await calendar(solo)).filter((e) => e.assignmentId === id && !e.isRestDay).sort((a, b) => a.date.localeCompare(b.date));
    const occ = (e: Entry) => ({ kind: "exercise", assignmentId: id, programDayId: e.programDayId, calendarWeekNumber: e.calendarWeekNumber });
    await db.insert(workoutLogs).values({ assignmentId: id, programDayId: entries[0].programDayId, athleteId: ids.solo, date: entries[0].date, completed: true });

    const logged = await solo.post("/api/my/calendar/delete-days", { ...occ(entries[0]), reach: "day", today: TODAY });
    expect(logged.status).toBe(CONFLICT);

    expect((await solo.post("/api/my/calendar/delete-days", { ...occ(entries[1]), reach: "day", today: TODAY })).status).toBe(OK);
    expect(await datesOf(solo, id)).toEqual(entries.filter((_, i) => i !== 1).map((e) => e.date));

    expect((await solo.post("/api/my/calendar/delete-days", { ...occ(entries[3]), reach: "after", today: TODAY })).status).toBe(OK);
    expect(await datesOf(solo, id)).toEqual([entries[0].date, entries[2].date]);

    const all = await solo.post("/api/my/calendar/delete-days", { ...occ(entries[0]), reach: "all", today: TODAY });
    expect(all.status).toBe(OK);
    // The logged day stays, so the program is ended rather than deleted, and its log is untouched.
    expect(all.body.deletedProgram).toBe(false);
    expect((await db.select().from(workoutLogs).where(eq(workoutLogs.assignmentId, id))).length).toBe(1);
    await db.delete(assignments).where(eq(assignments.id, id));
  });

  it("Swap ends the old program from that day on and starts the new one on the chosen weekdays", async () => {
    const id = await add(solo, ids.threeDay, MONDAY, { weekdays: [MON, WED, FRI], endDate: addDaysIso(MONDAY, 2 * WEEK - 1) });
    const entries = (await calendar(solo)).filter((e) => e.assignmentId === id && !e.isRestDay).sort((a, b) => a.date.localeCompare(b.date));
    const pivot = entries[3];
    const res = await solo.post("/api/my/calendar/swap-program", {
      assignmentId: id,
      programDayId: pivot.programDayId,
      calendarWeekNumber: pivot.calendarWeekNumber,
      newProgramId: ids.other,
      weekdays: [MON],
      endDate: addDaysIso(MONDAY, 3 * WEEK),
      today: TODAY,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(OK);
    expect(await datesOf(solo, id)).toEqual(entries.slice(0, 3).map((e) => e.date));
    const fresh = await datesOf(solo, res.body.newAssignmentId);
    expect(fresh[0]).toBe(pivot.date);
    expect(fresh.every((d) => weekdayOfIso(d) === MON)).toBe(true);
    await db.delete(assignments).where(eq(assignments.id, id));
    await db.delete(assignments).where(eq(assignments.id, res.body.newAssignmentId));
  });

  it("Copy this week puts the week's sessions a week later, and both programs show on a shared date", async () => {
    const id = await add(solo, ids.threeDay, MONDAY, { weekdays: [MON, WED, FRI], endDate: addDaysIso(MONDAY, 2 * WEEK - 1) });
    const res = await solo.post("/api/my/calendar/copy-week", { kind: "exercise", assignmentId: id, weekStart: addDaysIso(MONDAY, -1) });
    expect(res.status, JSON.stringify(res.body)).toBe(OK);
    expect(await datesOf(solo, res.body.newAssignmentId)).toEqual([7, 9, 11].map((n) => addDaysIso(MONDAY, n)));
    // The second week now carries both: the original's and the copy's.
    const shared = (await calendar(solo)).filter((e) => e.date === addDaysIso(MONDAY, WEEK) && !e.isRestDay);
    expect(new Set(shared.map((e) => e.assignmentId))).toEqual(new Set([id, res.body.newAssignmentId]));
    await db.delete(assignments).where(eq(assignments.id, id));
    await db.delete(assignments).where(eq(assignments.id, res.body.newAssignmentId));
  });
});

describe("the calendar menu on a roster athlete's calendar", () => {
  it("a coach lays an athlete's program on Tuesdays and the athlete is told", async () => {
    const res = await coachClient.post("/api/coach/season-assignments", {
      programs: [{ programId: ids.coachProgram, startDate: MONDAY, repeat: { weekdays: [2], endDate: addDaysIso(MONDAY, 3 * WEEK) } }],
      athletes: [{ athleteId: ids.athlete, correctivesEnabled: false }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(CREATED);
    const id = res.body.created[0].id;
    const rows = await db.select().from(assignments).where(eq(assignments.id, id));
    // Three training days on three Tuesdays: Monday + 1, + 8 and + 15.
    const placed = Object.values(rows[0].dateOverrides ?? {}).filter((d) => /^\d{4}-/.test(d)).sort();
    expect(placed).toEqual([1, 8, 15].map((n) => addDaysIso(MONDAY, n)));

    const skip = await coachClient.post(`/api/coach/roster/${ids.athlete}/calendar/skip-week`, {
      kind: "exercise",
      assignmentId: id,
      weekStart: addDaysIso(MONDAY, -1),
    });
    expect(skip.status).toBe(OK);
    let told = 0;
    for (let i = 0; i < NOTIFY_TRIES && told === 0; i++) {
      told = (await db.select().from(notifications).where(eq(notifications.userId, ids.athlete))).length;
      if (told === 0) await new Promise((r) => setTimeout(r, NOTIFY_WAIT_MS));
    }
    expect(told).toBeGreaterThan(0);
  });
});
