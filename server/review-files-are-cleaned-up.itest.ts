import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "./db";
import {
  coachAthletes,
  coachCues,
  referenceClips,
  uploadedFiles,
  videoReviewExports,
  videoReviewRequests,
  videoReviews,
} from "@shared/schema";
import { storage } from "./storage";
import { UPLOADS_ROOT, deleteUploadedFile } from "./uploaded-files";
import { resetDatabase, makeExercise, makeAssignedProgram, makeLoggedSetWithVideo } from "./test-support/fixtures";
import { startTestServer, makeLoginableUser, addToRoster, loginAs, type TestServer } from "./test-support/http-app";

/**
 * WHAT A REVIEW LEAVES BEHIND, 2026-11-30, on real Postgres and a real disk.
 *  - A review whose clip Forge removed is marked (`purgedAt` had no writer at all).
 *  - A withdrawn share link keeps no file.
 *  - Deleting an account removes the review files that cascade away with it.
 *  - An ask left with a coach the athlete no longer has moves to the coach they have now.
 */
const DAY_MS = 86_400_000;

async function makeFile(by: number): Promise<string> {
  const name = `${randomBytes(8).toString("hex")}.bin`;
  await fs.mkdir(path.join(UPLOADS_ROOT, "reviews"), { recursive: true });
  await fs.writeFile(path.join(UPLOADS_ROOT, "reviews", name), "x");
  const url = `/uploads/reviews/${name}`;
  await db.insert(uploadedFiles).values({ path: url, uploadedBy: by });
  return url;
}
const onDisk = (url: string) =>
  fs.access(path.join(UPLOADS_ROOT, url.slice("/uploads/".length))).then(
    () => true,
    () => false,
  );

describe("review files are cleaned up", () => {
  let server: TestServer;
  let coachId: number;
  let athleteId: number;
  let coachUser: Awaited<ReturnType<typeof makeLoginableUser>>;
  let athleteUser: Awaited<ReturnType<typeof makeLoginableUser>>;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
    coachUser = await makeLoginableUser({ role: "coach" });
    athleteUser = await makeLoginableUser({ role: "athlete" });
    coachId = coachUser.id;
    athleteId = athleteUser.id;
    await addToRoster(coachId, athleteId);
  });

  async function reviewOf(leftUrl: string, source = "set", voiceOverUrl: string | null = null) {
    const [row] = await db
      .insert(videoReviews)
      .values({
        coachId,
        athleteId,
        authorId: coachId,
        title: "Squat check",
        leftClip: { videoUrl: leftUrl, source, label: "Back Squat" },
        voiceOverUrl,
      })
      .returning();
    return row;
  }

  it("marks a review whose clip was removed, signed address or not, and leaves the others", async () => {
    const gone = await makeFile(athleteId);
    const kept = await makeFile(athleteId);
    const dead = await reviewOf(`${gone}?exp=1&sig=abc`);
    const live = await reviewOf(kept);
    expect(await storage.stampReviewsWhoseClipIsGone()).toBe(0);
    await deleteUploadedFile(gone);
    expect(await storage.stampReviewsWhoseClipIsGone()).toBe(1);
    const rows = await db.select().from(videoReviews);
    expect(rows.find((r) => r.id === dead.id)?.purgedAt).not.toBeNull();
    expect(rows.find((r) => r.id === live.id)?.purgedAt).toBeNull();
    // The notes' row is kept, and a second run marks nothing new.
    expect(await storage.stampReviewsWhoseClipIsGone()).toBe(0);
  });

  it("a withdrawn share link keeps no file, and the row stays as the record", async () => {
    const review = await reviewOf(await makeFile(athleteId));
    const exported = await makeFile(coachId);
    const [row] = await db
      .insert(videoReviewExports)
      .values({
        reviewId: review.id,
        exportedBy: coachId,
        athleteId,
        videoUrl: exported,
        tokenHash: randomBytes(8).toString("hex"),
        expiresAt: new Date(Date.now() + DAY_MS),
      })
      .returning();
    const coach = await loginAs(server.baseUrl, coachUser);
    expect((await coach.post(`/api/coach/review-exports/${row.id}/revoke`)).status).toBe(200);
    expect(await onDisk(exported)).toBe(false);
    const [after] = await db.select().from(videoReviewExports).where(eq(videoReviewExports.id, row.id));
    expect(after.revokedAt).not.toBeNull();
  });

  it("deleting a coach removes their voice-overs, saved audio cues, uploaded clips, reference clips and exports", async () => {
    const setClip = await makeFile(athleteId);
    const voice = await makeFile(coachId);
    const uploadedClip = await makeFile(coachId);
    const cue = await makeFile(coachId);
    const reference = await makeFile(coachId);
    const exported = await makeFile(coachId);
    const review = await reviewOf(setClip, "set", voice);
    await reviewOf(`${uploadedClip}?exp=1&sig=abc`, "upload");
    await db.insert(coachCues).values({ coachId, kind: "audio", label: "Knees", body: "Knees out", audioUrl: cue });
    await db.insert(referenceClips).values({ coachId, title: "Model squat", videoUrl: reference });
    await db.insert(videoReviewExports).values({
      reviewId: review.id,
      exportedBy: coachId,
      athleteId,
      videoUrl: exported,
      tokenHash: randomBytes(8).toString("hex"),
      expiresAt: new Date(Date.now() + DAY_MS),
    });

    await storage.deleteUserRecord(coachId);

    for (const url of [voice, uploadedClip, cue, reference, exported]) expect(await onDisk(url), url).toBe(false);
    // The athlete's own set clip is their training record and is not the coach's to take.
    expect(await onDisk(setClip)).toBe(true);
  });

  it("an ask left with a former coach moves to the coach the athlete has now", async () => {
    const exercise = await makeExercise(coachId, { name: "Back Squat" });
    const assigned = await makeAssignedProgram({ coachId, athleteId, exerciseIds: [exercise.id] });
    const made = await makeLoggedSetWithVideo({
      athleteId,
      assignmentId: assigned.assignment.id,
      programDayId: assigned.day.id,
      exerciseId: exercise.id,
      programExerciseId: assigned.programExercises[0].id,
      date: "2026-11-20",
      videoUrl: `/uploads/ask-${randomBytes(4).toString("hex")}.mp4`,
    });
    const athlete = await loginAs(server.baseUrl, athleteUser);
    expect((await athlete.post("/api/athlete/video-review-requests", { setId: made.set.id })).status).toBe(201);

    const newCoachUser = await makeLoginableUser({ role: "coach" });
    await db.delete(coachAthletes).where(eq(coachAthletes.athleteId, athleteId));
    await addToRoster(newCoachUser.id, athleteId);

    await athlete.post("/api/athlete/video-review-requests", { setId: made.set.id });
    const asks = await db.select().from(videoReviewRequests);
    expect(asks).toHaveLength(1);
    expect(asks[0].coachId).toBe(newCoachUser.id);
    const newCoach = await loginAs(server.baseUrl, newCoachUser);
    expect((await newCoach.get("/api/coach/video-review-requests")).body).toHaveLength(1);
  });
});
