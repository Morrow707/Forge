import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { db } from "./db";
import { users, workoutSetEntries } from "@shared/schema";
import { storage } from "./storage";
import { submitWorkoutLogSchema } from "@shared/schema";
import { makeAssignedProgram, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { startTestServer, type TestServer } from "./test-support/http-app";
import { UPLOADS_ROOT } from "./uploaded-files";
import { OWN_CLIP_READER_HEADER, diskPathForUpload } from "./own-clip-reader";

/* THE OWN-CLIP READER (server/own-clip-reader.ts): the calibration account's own set videos, by a
 * key, and nobody else's. Driven through the real Express stack. */
const KEY = "k".repeat(40);
const VIDEO_BYTES = "not-really-an-mp4";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => server.close());
beforeEach(resetDatabase);
afterEach(() => {
  delete process.env.OWN_CLIP_READER_KEY;
  delete process.env.OWN_CLIP_READER_USER_ID;
});

async function filmedSet(athleteId: number, coachId: number, name: string, date: string) {
  const ex = await makeExercise(coachId, { name });
  const a = await makeAssignedProgram({ coachId, athleteId, exerciseIds: [ex.id] });
  const parsed = submitWorkoutLogSchema.parse({
    assignmentId: a.assignment.id,
    programDayId: a.day.id,
    date,
    completed: true,
    entries: [{ programExerciseId: a.programExercises[0].id, weightMode: "numeric", weightUnit: "lbs", sets: [{ setNumber: 1, reps: "5", weight: "135" }] }],
  });
  await storage.submitWorkoutLog(athleteId, parsed as never);
  const [set] = await db.select().from(workoutSetEntries).orderBy(desc(workoutSetEntries.id)).limit(1);
  const fileName = `own-clip-test-${set.id}.mp4`;
  const url = `/uploads/form-videos/${fileName}`;
  fs.mkdirSync(path.join(UPLOADS_ROOT, "form-videos"), { recursive: true });
  fs.writeFileSync(path.join(UPLOADS_ROOT, "form-videos", fileName), VIDEO_BYTES);
  await db.update(workoutSetEntries).set({ formCheckVideoUrl: url }).where(eq(workoutSetEntries.id, set.id));
  return set.id;
}

async function get(p: string, key: string | null = KEY) {
  const res = await fetch(`${server.baseUrl}${p}`, { headers: key ? { [OWN_CLIP_READER_HEADER]: key } : {} });
  return { status: res.status, text: await res.text() };
}

describe("the own-clip reader sees one account's own set videos and nothing else", () => {
  async function setup() {
    const admin = await makeCoach();
    await db.update(users).set({ role: "admin" }).where(eq(users.id, admin.id));
    const other = await makeAthlete();
    const mine = await filmedSet(admin.id, admin.id, "Bench Press", "2026-12-15");
    const theirs = await filmedSet(other.id, admin.id, "Back Squat", "2026-12-17");
    process.env.OWN_CLIP_READER_KEY = KEY;
    process.env.OWN_CLIP_READER_USER_ID = String(admin.id);
    return { admin, mine, theirs };
  }

  it("lists and serves the account's own clip", async () => {
    const { mine } = await setup();
    const list = await get("/api/own-clip-reader/clips?from=2026-12-01&to=2026-12-31");
    expect(list.status).toBe(200);
    expect(JSON.parse(list.text).clips).toEqual([{ entryId: mine, date: "2026-12-15", exerciseName: "Bench Press", setNumber: 1, side: null }]);
    const video = await get(`/api/own-clip-reader/clips/${mine}/video`);
    expect(video.status).toBe(200);
    expect(video.text).toBe(VIDEO_BYTES);
  });

  it("never serves another person's clip, even by its set id", async () => {
    const { theirs } = await setup();
    expect((await get(`/api/own-clip-reader/clips/${theirs}/video`)).status).toBe(404);
  });

  it("refuses a wrong or missing key", async () => {
    const { mine } = await setup();
    expect((await get(`/api/own-clip-reader/clips/${mine}/video`, "x".repeat(40))).status).toBe(401);
    expect((await get(`/api/own-clip-reader/clips/${mine}/video`, null)).status).toBe(401);
  });

  it("is off unless the key and the account are both set", async () => {
    const { mine } = await setup();
    delete process.env.OWN_CLIP_READER_KEY;
    expect((await get(`/api/own-clip-reader/clips/${mine}/video`)).status).toBe(404);
  });

  it("stops when the configured account is not an admin", async () => {
    const { admin, mine } = await setup();
    await db.update(users).set({ role: "coach" }).where(eq(users.id, admin.id));
    expect((await get(`/api/own-clip-reader/clips/${mine}/video`)).status).toBe(404);
  });
});

describe("a stored upload URL maps inside the uploads folder only", () => {
  it("refuses a path that climbs out", () => {
    expect(diskPathForUpload("/uploads/form-videos/a.mp4")).toBe(path.join(path.resolve(UPLOADS_ROOT), "form-videos", "a.mp4"));
    expect(diskPathForUpload("/uploads/../../etc/passwd")).toBeNull();
    expect(diskPathForUpload("/uploads/%2e%2e/%2e%2e/etc/passwd")).toBeNull();
    expect(diskPathForUpload("/elsewhere/a.mp4")).toBeNull();
  });
});
