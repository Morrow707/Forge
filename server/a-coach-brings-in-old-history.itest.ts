/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- HTTP statuses and the fixtures' own numbers */
/**
 * A COACH BRINGS IN OLD HISTORY FOR THE ROSTER (2026-12-31), through the real routes on real
 * Postgres. Scott: "I want the coach to be able to pull it up and for the history to belong where
 * it belongs so date, date needs to correspond to the workout."
 *
 * What is held here: a team sheet lands each set on the right athlete; a set is kept on its date
 * under its workout's name and reads back in the sheet's order; only a coach's own roster can be
 * written to or read; and the coach and the athlete each remove only what they brought in.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { db, makeExercise, resetDatabase } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestClient, type TestServer } from "./test-support/http-app";
import { setCoachHistoryModelForTests } from "./coach-history-import";
import { importedLiftRecords, workoutSetEntries } from "@shared/schema";

// One file for the whole team: an athlete column and a workout column beside the usual four.
const TEAM_CSV = [
  "Athlete,Workout,Date,Exercise,Weight,Reps",
  "Jordan Reyes,Week 1 Day 1,2024-09-02,Back Squat,225,5",
  "Jordan Reyes,Week 1 Day 1,2024-09-02,Back Squat,225,5",
  "Jordan Reyes,Week 1 Day 1,2024-09-02,Bench Press,185,5",
  "\"Lee, Sam\",Week 1 Day 1,2024-09-02,Back Squat,315,3",
  "Somebody Else,Week 1 Day 1,2024-09-02,Back Squat,135,5",
].join("\n");

// A 1x1 PNG, standing in for a photographed sheet.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

async function upload(baseUrl: string, cookie: string, files: Array<{ body: Buffer; name: string; type: string }>) {
  const form = new FormData();
  files.forEach((f) => form.append("files", new Blob([new Uint8Array(f.body)], { type: f.type }), f.name));
  const res = await fetch(`${baseUrl}/api/coach/history-import/read`, { method: "POST", headers: { cookie }, body: form });
  const text = await res.text();
  let json: any = null; // eslint-disable-line ts-patterns/no-explicit-any -- response bodies are asserted field by field
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

describe("a coach brings in old lifting history for the roster", () => {
  let server: TestServer;
  let coach: TestClient;
  let coachId: number;
  let jordanId: number;
  let samId: number;
  let squatId: number;
  let benchId: number;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
    const coachUser = await makeLoginableUser({ role: "coach" });
    coachId = coachUser.id;
    jordanId = (await makeLoginableUser({ role: "athlete", name: "Jordan Reyes" })).id;
    samId = (await makeLoginableUser({ role: "athlete", name: "Sam Lee" })).id;
    await addToRoster(coachId, jordanId);
    await addToRoster(coachId, samId);
    squatId = (await makeExercise(coachId, { name: "Back Squat" })).id;
    benchId = (await makeExercise(coachId, { name: "Bench Press" })).id;
    coach = await loginAs(server.baseUrl, coachUser);
  });
  afterEach(() => setCoachHistoryModelForTests(null));

  const row = (athleteId: number, over: Record<string, unknown> = {}) => ({
    athleteId,
    exerciseNameAsWritten: "Back Squat",
    exerciseId: squatId,
    date: "2024-09-02",
    weight: 225,
    unit: "lbs",
    reps: 5,
    sets: 2,
    markedPr: false,
    workoutLabel: "Week 1 Day 1",
    position: 0,
    ...over,
  });

  async function saveTeam() {
    return coach.post("/api/coach/history-import/save", {
      sourceApp: "A notebook or spreadsheet",
      sourceKind: "file",
      programName: "Fall 2024",
      rows: [
        row(jordanId, { exerciseNameAsWritten: "Bench Press", exerciseId: benchId, weight: 185, sets: 1, position: 1 }),
        row(jordanId),
        row(samId, { weight: 315, reps: 3, sets: 1, position: 2 }),
      ],
    });
  }

  it("reads a team spreadsheet with no model, keeps each athlete's sets apart, and proposes who each name is", async () => {
    const res = await upload(server.baseUrl, coach.cookieHeader(), [{ body: Buffer.from(TEAM_CSV), name: "fall.csv", type: "text/csv" }]);
    expect(res.status).toBe(200);
    // Jordan's two identical squat sets are one row of 2; Sam's squat is its own row, not a third set of Jordan's.
    expect(res.body.rows).toHaveLength(4);
    expect(res.body.rows.find((r: { athleteNameAsWritten: string; exerciseNameAsWritten: string }) => r.athleteNameAsWritten === "Jordan Reyes" && r.exerciseNameAsWritten === "Back Squat"))
      .toMatchObject({ sets: 2, weight: 225, reps: 5, date: "2024-09-02", workoutLabel: "Week 1 Day 1" });
    const people = Object.fromEntries(res.body.people.map((p: { nameAsWritten: string; match: unknown }) => [p.nameAsWritten, p.match]));
    expect(people["Jordan Reyes"]).toEqual({ status: "matched", athleteId: jordanId });
    // "Lee, Sam" is read as Sam Lee.
    expect(people["Lee, Sam"]).toEqual({ status: "matched", athleteId: samId });
    // A name that is nobody on this roster is proposed to nobody.
    expect(people["Somebody Else"]).toEqual({ status: "unmatched" });
    expect(res.body.roster.map((a: { id: number }) => a.id).sort()).toEqual([jordanId, samId].sort());
    // Reading writes nothing.
    const [{ n }] = await db.select({ n: count() }).from(importedLiftRecords);
    expect(n).toBe(0);
  });

  it("reads a photographed sheet through the reader, and a workout with no year waits for its date", async () => {
    setCoachHistoryModelForTests(async () => ({
      programName: "Summer Strength",
      rows: [
        { athlete: "Jordan Reyes", workout: "Mon 6/3", exercise: "Back Squat", weight: 245, reps: 3, sets: 3 },
        { athlete: "Jordan Reyes", workout: "Mon 6/3", exercise: "Bench Press", reps: 5 },
      ],
    }));
    const res = await upload(server.baseUrl, coach.cookieHeader(), [{ body: PNG, name: "sheet.png", type: "image/png" }]);
    expect(res.status).toBe(200);
    expect(res.body.sourceKind).toBe("screenshot");
    expect(res.body.programName).toBe("Summer Strength");
    // The prescription with no weight is not history.
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0]).toMatchObject({ date: null, workoutLabel: "Mon 6/3", sets: 3, athleteNameAsWritten: "Jordan Reyes" });
  });

  it("keeps each set on its athlete, its date and its workout, and the coach reads it back by workout in the sheet's order", async () => {
    const saved = await saveTeam();
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ saved: 4, athletes: 2, alreadyThere: 0, notOnRoster: 0 });

    const jordan = await coach.get(`/api/coach/roster/${jordanId}/imported-history`);
    expect(jordan.status).toBe(200);
    expect(jordan.body.sessions).toHaveLength(1);
    expect(jordan.body.sessions[0]).toMatchObject({ date: "2024-09-02", workoutLabel: "Week 1 Day 1", programName: "Fall 2024", addedByCoach: true });
    // Squat (position 0) before bench (position 1), though bench was sent first.
    expect(jordan.body.sessions[0].lifts.map((l: { exerciseName: string }) => l.exerciseName)).toEqual(["Back Squat", "Bench Press"]);
    expect(jordan.body.sessions[0].lifts[0].sets).toEqual([{ weight: 225, unit: "lbs", reps: 5, sets: 2, markedPr: false }]);

    const sam = await coach.get(`/api/coach/roster/${samId}/imported-history`);
    expect(sam.body.sessions[0].lifts).toHaveLength(1);
    expect(sam.body.sessions[0].lifts[0].sets[0]).toMatchObject({ weight: 315, reps: 3 });

    // The same upload again stores nothing twice.
    expect((await saveTeam()).body).toMatchObject({ saved: 0, alreadyThere: 4 });
    // And none of it is a logged Forge set.
    const [{ n }] = await db.select({ n: count() }).from(workoutSetEntries);
    expect(n).toBe(0);
  });

  it("the athlete sees it on their own history, marked as their coach's, and cannot remove it", async () => {
    await saveTeam();
    const jordanUser = (await db.query.users.findFirst({ where: (u, { eq: is }) => is(u.id, jordanId) }))!;
    const jordan = await loginAs(server.baseUrl, jordanUser);
    const own = await jordan.get("/api/athlete/imported-history");
    expect(own.body.sessions[0]).toMatchObject({ workoutLabel: "Week 1 Day 1", addedByCoach: true });
    const importId = own.body.imports[0].importId;
    expect(own.body.imports[0]).toMatchObject({ addedByCoach: true, programName: "Fall 2024" });

    const refused = await jordan.delete(`/api/athlete/imported-history/${importId}`);
    expect(refused.status).toBe(403);
    expect(refused.body.message).toMatch(/your coach/i);
    const [{ n }] = await db.select({ n: count() }).from(importedLiftRecords).where(eq(importedLiftRecords.athleteId, jordanId));
    expect(n).toBe(2);
  });

  it("the coach removes what the staff brought in, for that athlete only, and never the athlete's own import", async () => {
    await saveTeam();
    const jordanUser = (await db.query.users.findFirst({ where: (u, { eq: is }) => is(u.id, jordanId) }))!;
    const jordan = await loginAs(server.baseUrl, jordanUser);
    await jordan.post("/api/athlete/history-import/save", {
      sourceApp: "Hevy",
      sourceKind: "file",
      rows: [{ exerciseNameAsWritten: "Deadlift", exerciseId: null, date: "2023-01-04", weight: 315, unit: "lbs", reps: 1, sets: 1, markedPr: false }],
    });
    const history = (await coach.get(`/api/coach/roster/${jordanId}/imported-history`)).body;
    const coachImport = history.imports.find((i: { addedByCoach: boolean }) => i.addedByCoach).importId;
    const ownImport = history.imports.find((i: { addedByCoach: boolean }) => !i.addedByCoach).importId;

    const notTheirs = await coach.delete(`/api/coach/roster/${jordanId}/imported-history/${ownImport}`);
    expect(notTheirs.status).toBe(403);

    const removed = await coach.delete(`/api/coach/roster/${jordanId}/imported-history/${coachImport}`);
    expect(removed.body).toEqual({ removed: 2 });
    // Sam's sets from the same upload are untouched.
    const [{ n }] = await db.select({ n: count() }).from(importedLiftRecords).where(eq(importedLiftRecords.athleteId, samId));
    expect(n).toBe(1);
  });

  it("writes to and reads only the coach's own roster", async () => {
    const stranger = await makeLoginableUser({ role: "athlete", name: "Not Mine" });

    const mixed = await coach.post("/api/coach/history-import/save", {
      sourceApp: "A notebook or spreadsheet",
      sourceKind: "file",
      rows: [row(jordanId), row(stranger.id)],
    });
    expect(mixed.body).toMatchObject({ saved: 2, athletes: 1, notOnRoster: 2 });
    const [{ n }] = await db.select({ n: count() }).from(importedLiftRecords).where(eq(importedLiftRecords.athleteId, stranger.id));
    expect(n).toBe(0);

    const onlyStranger = await coach.post("/api/coach/history-import/save", {
      sourceApp: "A notebook or spreadsheet",
      sourceKind: "file",
      rows: [row(stranger.id)],
    });
    expect(onlyStranger.status).toBe(403);

    expect((await coach.get(`/api/coach/roster/${stranger.id}/imported-history`)).status).toBe(404);

    // Another program's coach reaches none of it.
    const otherCoachUser = await makeLoginableUser({ role: "coach" });
    const otherCoach = await loginAs(server.baseUrl, otherCoachUser);
    expect((await otherCoach.get(`/api/coach/roster/${jordanId}/imported-history`)).status).toBe(404);
    const theirSave = await otherCoach.post("/api/coach/history-import/save", {
      sourceApp: "A notebook or spreadsheet",
      sourceKind: "file",
      rows: [row(jordanId)],
    });
    expect(theirSave.status).toBe(403);
  });

  it("is a coach's tool: an athlete is refused", async () => {
    const jordanUser = (await db.query.users.findFirst({ where: (u, { eq: is }) => is(u.id, jordanId) }))!;
    const jordan = await loginAs(server.baseUrl, jordanUser);
    expect((await jordan.post("/api/coach/history-import/save", { sourceApp: "x", sourceKind: "file", rows: [row(jordanId)] })).status).toBe(403);
    expect((await jordan.get(`/api/coach/roster/${jordanId}/imported-history`)).status).toBe(403);
  });
});
