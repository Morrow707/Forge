/**
 * THE 2027-01-01 (LATER) ADDITIONS, ON REAL POSTGRES: a missed week in the AI coach's chat, the
 * end-of-program summary, the Workout Picker for a team, the page of history uploads and the
 * weekly goal. One file, because a file may only sign in so many times (the login limiter).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, formatISO, parseISO } from "date-fns";
import { eq } from "drizzle-orm";
import { assignments, importedLiftRecords, programDays, programWeeks, workoutLogEntries, workoutLogs, workoutSetEntries } from "@shared/schema";
import { db, makeExercise, resetDatabase } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";

const OK = 200;
const CREATED = 201;
const TODAY = "2027-01-06";
const HALF_HOUR = 30;
const THREE_DAYS = 3;
const A_WEEK = 7;
const FOUR_WORKOUTS = 4;
const FIRST_WEIGHT = 40;
const WEIGHT_STEP = 5;
const REPS = 8;
const DAYS_BACK = [-12, -9, -5, -2];
const SETS_A_DAY = 2;
const NOT_FOUND = 404;
const SQUAT_SETS = 2;
const TEAM_SETS = 4;
const FORBIDDEN = 403;
const BAD_REQUEST = 400;
const GOAL = 2;
const TOO_MANY = 8;
const iso = (date: string, days: number) => formatISO(addDays(parseISO(date), days), { representation: "date" });

let server: TestServer;

async function libraryFor(userId: number) {
  const warm = await makeExercise(userId, { name: "Hip Circles", category: "mobility", muscleGroup: "Hip Flexors", equipment: "Bodyweight", movementType: "Mobility" });
  const squat = await makeExercise(userId, { name: "Goblet Squat", category: "strength", muscleGroup: "Quads", equipment: "Dumbbell", movementType: "Squat" });
  const curl = await makeExercise(userId, { name: "Leg Curl", category: "accessory", muscleGroup: "Hamstrings", equipment: "Machine", movementType: "Pull" });
  return { warm, squat, curl };
}
const outline = (lib: Awaited<ReturnType<typeof libraryFor>>) => [
  { exerciseId: lib.warm.id, role: "warm", sets: 1, reps: "8-10", rest: 0 },
  { exerciseId: lib.squat.id, role: "main", sets: 3, reps: "8-10", rest: 75 },
  { exerciseId: lib.curl.id, role: "fin", sets: 3, reps: "10-12", rest: 45 },
];

describe("the January additions", () => {
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
  });

  it("answers a missed week with a button that moves the unlogged workouts a week later", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);

    const none = await client.post("/api/athlete/chat", { content: "I missed a week", today: TODAY });
    expect(none.status).toBe(CREATED);
    expect(none.body.assistantMessage.content).toContain("nothing to move");
    expect(none.body.assistantMessage.actions ?? []).toHaveLength(0);

    const missedOn = iso(TODAY, -THREE_DAYS);
    const saved = await client.post("/api/athlete/workout-picker/workouts", { name: "Legs, 30 min", choices: { area: "legs", minutes: HALF_HOUR }, items: outline(lib), date: missedOn });
    expect(saved.status).toBe(CREATED);

    const offer = await client.post("/api/athlete/chat", { content: "I missed a week", today: TODAY });
    expect(offer.body.assistantMessage.content).toContain("1 in Legs, 30 min");
    const [button] = offer.body.assistantMessage.actions;
    expect(button).toMatchObject({ kind: "post", api: "/api/my/calendar/skip-week", body: { weekStart: iso(TODAY, -A_WEEK) } });

    // Nothing moved until the tap: the workout is not on the calendar from today on.
    const before = await client.get(`/api/my/calendar/programs?today=${TODAY}`);
    expect(before.body).toHaveLength(0);

    const tapped = await client.post(button.api, button.body);
    expect(tapped.status).toBe(OK);
    const after = await client.get(`/api/my/calendar/programs?today=${TODAY}`);
    expect(after.body[0].upcoming[0].date).toBe(iso(missedOn, A_WEEK));

    // Asked again, there is nothing left in the last seven days.
    const again = await client.post("/api/athlete/chat", { content: "I missed a week", today: TODAY });
    expect(again.body.assistantMessage.content).toContain("nothing to move");
  });
  it("sums up a finished program of the person's own: workouts, sets and the lift that grew", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);
    const days = DAYS_BACK.map((back, at) => ({ name: `Day ${at + 1}`, items: outline(lib), date: iso(TODAY, back) }));
    const saved = await client.post("/api/athlete/workout-picker/weeks", { name: "Four days", choices: { minutes: HALF_HOUR }, days });
    expect(saved.status).toBe(CREATED);

    // Nothing logged yet: four workouts are behind the person and none is logged, so no summary.
    const unlogged = await client.get(`/api/my/calendar/finished-programs?today=${TODAY}`);
    expect(unlogged.body).toEqual([]);

    const [assignment] = await db.select().from(assignments).where(eq(assignments.programId, saved.body.programId));
    const planned = await db
      .select({ id: programDays.id, dayNumber: programDays.dayNumber })
      .from(programDays)
      .innerJoin(programWeeks, eq(programDays.weekId, programWeeks.id))
      .where(eq(programWeeks.programId, saved.body.programId))
      .orderBy(programDays.dayNumber);
    expect(planned).toHaveLength(FOUR_WORKOUTS);
    // Three of the four are logged, the squat a little heavier each time.
    const loggedDays = planned.slice(0, FOUR_WORKOUTS - 1);
    await Promise.all(
      loggedDays.map(async (day, at) => {
        const [log] = await db.insert(workoutLogs).values({ assignmentId: assignment.id, programDayId: day.id, athleteId: freeAgent.id, date: days[at].date, completed: true }).returning();
        const [entry] = await db.insert(workoutLogEntries).values({ workoutLogId: log.id, exerciseId: lib.squat.id, weightMode: "numeric" }).returning();
        const weight = String(FIRST_WEIGHT + at * WEIGHT_STEP);
        await db.insert(workoutSetEntries).values([
          { logEntryId: entry.id, setNumber: 1, weight, reps: String(REPS), weightUnit: "lbs" },
          { logEntryId: entry.id, setNumber: 2, weight, reps: String(REPS), weightUnit: "lbs" },
        ]);
      }),
    );

    const summary = await client.get(`/api/my/calendar/finished-programs?today=${TODAY}`);
    expect(summary.status).toBe(OK);
    expect(summary.body).toHaveLength(1);
    expect(summary.body[0]).toMatchObject({ programName: "Four days", workoutsPlanned: FOUR_WORKOUTS, workoutsLogged: loggedDays.length, setsLogged: loggedDays.length * SETS_A_DAY });
    expect(summary.body[0].lifts).toEqual([
      { exerciseName: "Goblet Squat", unit: "lbs", first: { weight: FIRST_WEIGHT, reps: REPS }, last: { weight: FIRST_WEIGHT + WEIGHT_STEP * 2, reps: REPS }, gainPct: 25 },
    ]);

    // Two weeks and a day after its last workout the summary is gone.
    const later = await client.get(`/api/my/calendar/finished-programs?today=${iso(TODAY, 13)}`);
    expect(later.body).toEqual([]);

    // Another person reads none of it.
    const other = await loginAs(server.baseUrl, await makeLoginableUser({ role: "athlete" }));
    expect((await other.get(`/api/my/calendar/finished-programs?today=${TODAY}`)).body).toEqual([]);
  });
  it("lists every history upload the staff brought in on one page, and removes one from everyone at once", async () => {
    const coachUser = await makeLoginableUser({ role: "coach" });
    const jordan = await makeLoginableUser({ role: "athlete", name: "Jordan Reyes" });
    const sam = await makeLoginableUser({ role: "athlete", name: "Sam Lee" });
    await addToRoster(coachUser.id, jordan.id);
    await addToRoster(coachUser.id, sam.id);
    const squat = await makeExercise(coachUser.id, { name: "Back Squat" });
    const coach = await loginAs(server.baseUrl, coachUser);
    const row = (athleteId: number, over: Record<string, unknown> = {}) => ({
      athleteId,
      exerciseNameAsWritten: "Back Squat",
      exerciseId: squat.id,
      date: "2024-09-02",
      weight: 225,
      unit: "lbs",
      reps: 5,
      sets: SQUAT_SETS,
      markedPr: false,
      workoutLabel: "Week 1 Day 1",
      position: 0,
      ...over,
    });
    const saved = await coach.post("/api/coach/history-import/save", {
      sourceApp: "A notebook or spreadsheet",
      sourceKind: "file",
      programName: "Fall 2024",
      rows: [row(jordan.id), row(jordan.id, { date: "2024-09-09", sets: 1 }), row(sam.id, { weight: 315, sets: 1 })],
    });
    expect(saved.status).toBe(OK);
    // What Jordan brought in himself is his, and is not on the coach's page.
    const own = await loginAs(server.baseUrl, jordan);
    await own.post("/api/athlete/history-import/save", {
      sourceApp: "Hevy",
      sourceKind: "file",
      rows: [{ exerciseNameAsWritten: "Deadlift", exerciseId: null, date: "2023-01-04", weight: 315, unit: "lbs", reps: 1, sets: 1, markedPr: false }],
    });

    const listed = await coach.get("/api/coach/history-import/uploads");
    expect(listed.status).toBe(OK);
    expect(listed.body).toHaveLength(1);
    const [upload] = listed.body;
    expect(upload).toMatchObject({ sourceApp: "A notebook or spreadsheet", programNames: ["Fall 2024"], sets: TEAM_SETS, firstDate: "2024-09-02", lastDate: "2024-09-09" });
    expect(upload.athletes.map((a: { name: string; sets: number }) => [a.name, a.sets])).toEqual([
      ["Jordan Reyes", SQUAT_SETS + 1],
      ["Sam Lee", 1],
    ]);

    // Another program's coach sees none of it and cannot remove it.
    const other = await loginAs(server.baseUrl, await makeLoginableUser({ role: "coach" }));
    expect((await other.get("/api/coach/history-import/uploads")).body).toEqual([]);
    expect((await other.delete(`/api/coach/history-import/uploads/${upload.importId}`)).status).toBe(NOT_FOUND);

    const removed = await coach.delete(`/api/coach/history-import/uploads/${upload.importId}`);
    expect(removed.status).toBe(OK);
    expect((await coach.get("/api/coach/history-import/uploads")).body).toEqual([]);
    // Jordan's own import is untouched.
    const left = await db.select().from(importedLiftRecords).where(eq(importedLiftRecords.athleteId, jordan.id));
    expect(left.map((r) => r.sourceApp)).toEqual(["Hevy"]);
  });
  it("keeps a weekly goal and counts the days a workout was logged, not a day that was only opened", async () => {
    const person = await makeLoginableUser({ role: "coach" });
    const lib = await libraryFor(person.id);
    const client = await loginAs(server.baseUrl, person);
    const monday = "2027-01-04";

    const none = await client.get(`/api/my/weekly-goal?today=${TODAY}`);
    expect(none.body).toMatchObject({ goal: null, weekStart: monday, thisWeek: 0, weeksInARow: 0 });
    expect((await client.put("/api/my/weekly-goal", { workoutsPerWeek: TOO_MANY })).status).toBe(BAD_REQUEST);

    const set = await client.put("/api/my/weekly-goal", { workoutsPerWeek: GOAL, today: TODAY });
    expect(set.body).toMatchObject({ goal: GOAL, thisWeek: 0, met: false });

    // Two days this week and two last week, each with a set typed; one more day only opened.
    const saved = await client.post("/api/coach/my/workout-picker/workouts", { name: "Legs", choices: { area: "legs", minutes: HALF_HOUR }, items: outline(lib), date: monday });
    expect(saved.status).toBe(CREATED);
    const [assignment] = await db.select().from(assignments).where(eq(assignments.programId, saved.body.programId));
    const [day] = await db
      .select({ id: programDays.id })
      .from(programDays)
      .innerJoin(programWeeks, eq(programDays.weekId, programWeeks.id))
      .where(eq(programWeeks.programId, saved.body.programId));
    const logOn = async (date: string, typed: boolean) => {
      const [log] = await db.insert(workoutLogs).values({ assignmentId: assignment.id, programDayId: day.id, athleteId: person.id, date, completed: false }).returning();
      const [entry] = await db.insert(workoutLogEntries).values({ workoutLogId: log.id, exerciseId: lib.squat.id, weightMode: "numeric" }).returning();
      await db.insert(workoutSetEntries).values({ logEntryId: entry.id, setNumber: 1, weight: typed ? "40" : null, reps: typed ? "8" : null, weightUnit: "lbs" });
    };
    await logOn(monday, true);
    await logOn(iso(monday, 1), true);
    await logOn(iso(monday, 2), false);
    await logOn(iso(monday, -A_WEEK), true);
    await logOn(iso(monday, -A_WEEK + 2), true);

    const now = await client.get(`/api/my/weekly-goal?today=${TODAY}`);
    expect(now.body).toMatchObject({ goal: GOAL, thisWeek: 2, met: true, weeksInARow: 2 });

    const cleared = await client.put("/api/my/weekly-goal", { workoutsPerWeek: null, today: TODAY });
    expect(cleared.body).toMatchObject({ goal: null, thisWeek: 2 });

    // A guardian has no training of their own.
    const guardian = await loginAs(server.baseUrl, await makeLoginableUser({ role: "guardian" }));
    expect((await guardian.get("/api/my/weekly-goal")).status).toBe(FORBIDDEN);
  });
});
