/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- HTTP statuses and the fixtures' own numbers */
/**
 * "BRING YOUR HISTORY" (2026-12-07) through the real routes on real Postgres: an athlete's lifts from
 * another app come in from an export file or screenshots, are labelled with the app everywhere they
 * show, and never enter the readers of Forge's own logged sets (the PR list, the progress summary,
 * the trend's Forge line). Scott: "pr uploads will be incorporated too, but make sure they are
 * labeled, it's more for history."
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { db, makeExercise, resetDatabase } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestClient, type TestServer } from "./test-support/http-app";
import { setHistoryModelForTests } from "./lift-history-import";
import { storage } from "./storage";
import { importedLiftRecords, workoutSetEntries } from "@shared/schema";

// A set-per-row export: three working sets of bench collapse into one row of 3 sets.
const EXPORT_CSV = [
  "title,start_time,exercise_title,set_index,weight_lbs,reps",
  "Push,\"4 Jan 2023, 16:30\",Bench Press (Barbell),0,185,5",
  "Push,\"4 Jan 2023, 16:30\",Bench Press (Barbell),1,185,5",
  "Push,\"4 Jan 2023, 16:30\",Bench Press (Barbell),2,185,5",
  "Legs,\"6 Jan 2023, 16:30\",Squat (Barbell),0,275,3",
  "Legs,\"6 Jan 2023, 16:30\",Squat (Barbell),1,315,1",
  "Legs,\"6 Jan 2023, 16:30\",Leg Raise,0,,15",
].join("\n");

// A 1x1 PNG, standing in for a screenshot.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

async function upload(baseUrl: string, cookie: string, files: Array<{ body: Buffer; name: string; type: string }>) {
  const form = new FormData();
  files.forEach((f) => form.append("files", new Blob([new Uint8Array(f.body)], { type: f.type }), f.name));
  const res = await fetch(`${baseUrl}/api/athlete/history-import/read`, { method: "POST", headers: { cookie }, body: form });
  const text = await res.text();
  let json: any = null; // eslint-disable-line ts-patterns/no-explicit-any -- response bodies are asserted field by field
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

const csv = (text: string) => ({ body: Buffer.from(text), name: "workouts.csv", type: "text/csv" });

describe("an athlete brings their lift history from another app", () => {
  let server: TestServer;
  let athlete: TestClient;
  let athleteId: number;
  let cookie: string;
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
    const coach = await makeLoginableUser({ role: "coach" });
    const athleteUser = await makeLoginableUser({ role: "athlete" });
    athleteId = athleteUser.id;
    await addToRoster(coach.id, athleteId);
    squatId = (await makeExercise(coach.id, { name: "Back Squat" })).id;
    benchId = (await makeExercise(coach.id, { name: "Bench Press" })).id;
    athlete = await loginAs(server.baseUrl, athleteUser);
    cookie = athlete.cookieHeader();
  });
  afterEach(() => setHistoryModelForTests(null));

  async function saveExport() {
    return athlete.post("/api/athlete/history-import/save", {
      sourceApp: "Hevy",
      sourceKind: "file",
      rows: [
        { exerciseNameAsWritten: "Bench Press (Barbell)", exerciseId: benchId, date: "2023-01-04", weight: 185, unit: "lbs", reps: 5, sets: 3, markedPr: false },
        { exerciseNameAsWritten: "Squat (Barbell)", exerciseId: squatId, date: "2023-01-06", weight: 275, unit: "lbs", reps: 3, sets: 1, markedPr: false },
        { exerciseNameAsWritten: "Squat (Barbell)", exerciseId: squatId, date: "2023-01-06", weight: 315, unit: "lbs", reps: 1, sets: 1, markedPr: false },
      ],
    });
  }

  it("reads an export file with no model, matches what it can, and writes nothing", async () => {
    const res = await upload(server.baseUrl, cookie, [csv(EXPORT_CSV)]);
    expect(res.status).toBe(200);
    expect(res.body.sourceKind).toBe("file");
    expect(res.body.rows).toHaveLength(3);
    expect(res.body.rows.find((r: { exerciseNameAsWritten: string }) => r.exerciseNameAsWritten === "Bench Press (Barbell)")).toMatchObject({ weight: 185, reps: 5, sets: 3, date: "2023-01-04", unit: "lbs" });
    // NOTHING IS DROPPED: the set with no weight is carried to the review with that box empty.
    expect(res.body.incomplete).toEqual([expect.objectContaining({ exerciseNameAsWritten: "Leg Raise", weight: null, reps: 15, problem: "no_weight" })]);
    expect(res.body.notices[0]).toMatch(/1 line was on the sheet but its weight or reps could not be read/);
    // An app's "Name (Equipment)" is matched to the library's own name.
    expect(res.body.exercises).toEqual([
      expect.objectContaining({ nameAsWritten: "Bench Press (Barbell)", setCount: 3, match: expect.objectContaining({ status: "matched", exercise: expect.objectContaining({ id: benchId }) }) }),
      expect.objectContaining({ nameAsWritten: "Squat (Barbell)", setCount: 2 }),
      expect.objectContaining({ nameAsWritten: "Leg Raise", setCount: 1 }),
    ]);
    const [stored] = await db.select({ n: count() }).from(importedLiftRecords);
    expect(stored.n).toBe(0);
  });

  it("saves the reviewed rows labelled with the app, and the same rows again are already there", async () => {
    const first = await saveExport();
    expect(first.status).toBe(200);
    // Counted in sets: bench 3 + squat 1 + squat 1.
    expect(first.body).toMatchObject({ saved: 5, alreadyThere: 0, refused: 0 });
    const again = await saveExport();
    expect(again.body).toMatchObject({ saved: 0, alreadyThere: 5 });

    const summary = await athlete.get("/api/athlete/imported-history");
    expect(summary.status).toBe(200);
    expect(summary.body.imports).toHaveLength(1);
    expect(summary.body.bests).toEqual(expect.arrayContaining([
      expect.objectContaining({ exerciseId: squatId, exerciseName: "Back Squat", weight: 315, reps: 1, sourceApp: "Hevy" }),
      expect.objectContaining({ exerciseId: benchId, weight: 185, reps: 5, sourceApp: "Hevy" }),
    ]));
    // January 2023: 185x5x3 + 275x3 + 315x1.
    expect(summary.body.volumeByMonth).toEqual([{ month: "2023-01", volumeLbs: 185 * 5 * 3 + 275 * 3 + 315, sets: 5 }]);

    const points = await athlete.get(`/api/athlete/imported-history/exercise/${squatId}`);
    expect(points.body).toEqual([expect.objectContaining({ date: "2023-01-06", weight: 315, reps: 1, sourceApp: "Hevy" })]);
  });

  it("never reaches the readers of Forge's own logged sets", async () => {
    await saveExport();
    const [sets] = await db.select({ n: count() }).from(workoutSetEntries);
    expect(sets.n).toBe(0);
    expect(await storage.getFullPrHistoryForAthlete(athleteId)).toEqual([]);
    expect((await storage.getAthleteProgressSummary(athleteId)).recentPRs).toEqual([]);
    expect(await storage.getExerciseHistoryForAthlete(athleteId, squatId)).toEqual([]);
    const prHistory = await athlete.get("/api/athlete/pr-history");
    expect(prHistory.body).toEqual([]);
  });

  it("refuses rows it cannot keep and keeps an exercise the athlete cannot see by its own name only", async () => {
    const stranger = await makeLoginableUser({ role: "coach" });
    const hidden = await makeExercise(stranger.id, { name: "Secret Lift" });
    const res = await athlete.post("/api/athlete/history-import/save", {
      sourceApp: "Strong",
      sourceKind: "file",
      rows: [
        { exerciseNameAsWritten: "Secret Lift", exerciseId: hidden.id, date: "2024-05-01", weight: 100, unit: "kg", reps: 5, sets: 1, markedPr: false },
        { exerciseNameAsWritten: "Future Squat", exerciseId: null, date: "2999-01-01", weight: 100, unit: "kg", reps: 5, sets: 1, markedPr: false },
        { exerciseNameAsWritten: "Huge Squat", exerciseId: null, date: "2024-05-01", weight: 5000, unit: "lbs", reps: 1, sets: 1, markedPr: false },
      ],
    });
    expect(res.body).toMatchObject({ saved: 1, refused: 2 });
    const [row] = await db.select().from(importedLiftRecords).where(eq(importedLiftRecords.athleteId, athleteId));
    expect(row).toMatchObject({ exerciseId: null, exerciseNameAsWritten: "Secret Lift", weightUnit: "kg" });
    expect(row.weightLbs).toBeCloseTo(220.46, 1);
  });

  it("reads screenshots through the reader and keeps the app's own PR mark", async () => {
    setHistoryModelForTests(async () => ({
      appName: "Strong",
      rows: [{ exercise: "Deadlift (Barbell)", date: "2024-02-10", weight: 405, unit: "lbs", reps: 1, isPersonalRecord: true }],
    }));
    const res = await upload(server.baseUrl, cookie, [{ body: PNG, name: "IMG_1.png", type: "image/png" }]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sourceKind: "screenshot", suggestedApp: "Strong", missingDates: 0 });
    expect(res.body.rows).toEqual([expect.objectContaining({ exerciseNameAsWritten: "Deadlift (Barbell)", weight: 405, markedPr: true })]);
  });

  it("says what to do when a file has nothing to read, and keeps a named line that has no numbers", async () => {
    const empty = await upload(server.baseUrl, cookie, [csv("date,exercise,weight,reps\n")]);
    expect(empty.status).toBe(422);
    expect(empty.body.message).toMatch(/didn't find any lifts/);

    const named = await upload(server.baseUrl, cookie, [csv("date,exercise,weight,reps\n2024-01-01,Plank,,\n")]);
    expect(named.status).toBe(200);
    expect(named.body.rows).toEqual([]);
    expect(named.body.incomplete).toEqual([expect.objectContaining({ exerciseNameAsWritten: "Plank", weight: null, reps: null })]);
  });

  it("removes a whole import, and only the athlete's own", async () => {
    await saveExport();
    const { body } = await athlete.get("/api/athlete/imported-history");
    const importId = body.imports[0].importId;

    const other = await makeLoginableUser({ role: "athlete" });
    const otherClient = await loginAs(server.baseUrl, other);
    expect((await otherClient.delete(`/api/athlete/imported-history/${importId}`)).status).toBe(404);

    const removed = await athlete.delete(`/api/athlete/imported-history/${importId}`);
    expect(removed.body).toEqual({ removed: 3 });
    expect((await athlete.get("/api/athlete/imported-history")).body.bests).toEqual([]);
  });

  it("is an athlete's own, and a coach is refused", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const coachClient = await loginAs(server.baseUrl, coach);
    expect((await coachClient.get("/api/athlete/imported-history")).status).toBe(403);
  });
});
