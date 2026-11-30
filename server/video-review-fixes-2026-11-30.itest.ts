import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { coachAthletes, videoReviewRequests, videoReviews, workoutLogs } from "@shared/schema";
import { resetDatabase, makeExercise, makeAssignedProgram, makeLoggedSetWithVideo } from "./test-support/fixtures";
import { submitLogAtCurrentRevision } from "./test-support/save-at-current-revision";
import { startTestServer, makeLoginableUser, addToRoster, loginAs, type TestServer, type TestClient } from "./test-support/http-app";

/**
 * THE VIDEO REVIEW AUDIT OF 2026-11-30, driven through the real routes on real Postgres.
 *
 *  - An ask to the coach survives the athlete saving that day again (it was deleted with the
 *    set rows every save re-creates).
 *  - Sharing a review closes the ask and tells the athlete, as the one screen that makes
 *    reviews really sends it (no set id on the clip).
 *  - A coach who can no longer reach the athlete can no longer open, edit or list the review.
 *  - "Send to coach" goes to the coach the athlete has now; with no coach it says so.
 *  - A coach or admin saves a review of their own lift; an athlete's coach-review list holds
 *    no review they wrote themselves.
 */
describe("video review fixes, 2026-11-30", () => {
  let server: TestServer;
  let coachId: number;
  let athleteId: number;
  let coach: TestClient;
  let newCoach: TestClient;
  let newCoachId: number;
  let athlete: TestClient;
  let selfCoach: TestClient;
  let admin: TestClient;
  let assignmentId: number;
  let programDayId: number;
  let exerciseId: number;
  let programExerciseId: number;
  let selfCoachId: number;

  beforeAll(async () => {
    server = await startTestServer();
    await resetDatabase();
    const coachUser = await makeLoginableUser({ role: "coach" });
    const newCoachUser = await makeLoginableUser({ role: "coach" });
    const athleteUser = await makeLoginableUser({ role: "athlete" });
    const selfCoachUser = await makeLoginableUser({ role: "coach" });
    const adminUser = await makeLoginableUser({ role: "admin" });
    coachId = coachUser.id;
    newCoachId = newCoachUser.id;
    athleteId = athleteUser.id;
    selfCoachId = selfCoachUser.id;
    const exercise = await makeExercise(coachUser.id, { name: "Back Squat" });
    exerciseId = exercise.id;
    await addToRoster(coachId, athleteId);
    const assigned = await makeAssignedProgram({ coachId, athleteId, exerciseIds: [exercise.id] });
    assignmentId = assigned.assignment.id;
    programDayId = assigned.day.id;
    programExerciseId = assigned.programExercises[0].id;
    coach = await loginAs(server.baseUrl, coachUser);
    newCoach = await loginAs(server.baseUrl, newCoachUser);
    athlete = await loginAs(server.baseUrl, athleteUser);
    selfCoach = await loginAs(server.baseUrl, selfCoachUser);
    admin = await loginAs(server.baseUrl, adminUser);
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(async () => {
    await db.delete(videoReviewRequests);
    await db.delete(videoReviews);
    await db.delete(workoutLogs);
    await db.delete(coachAthletes);
    await addToRoster(coachId, athleteId);
  });

  const DATE = "2026-11-20";
  async function filmedSet() {
    // A path outside the gated upload directories, as the other review itests use.
    const videoUrl = `/uploads/fix-${Math.random()}.mp4`;
    const made = await makeLoggedSetWithVideo({ athleteId, assignmentId, programDayId, exerciseId, programExerciseId, date: DATE, videoUrl });
    return { ...made, videoUrl };
  }
  const reviewOf = (videoUrl: string) => ({ athleteId, title: "Squat check", leftClip: { videoUrl, source: "set", label: "Back Squat" } });

  it("keeps the athlete's ask when they save that day again", async () => {
    const made = await filmedSet();
    expect((await athlete.post("/api/athlete/video-review-requests", { setId: made.set.id, note: "Depth?" })).status).toBe(201);

    await submitLogAtCurrentRevision(athleteId, {
      assignmentId,
      programDayId,
      date: DATE,
      completed: false,
      entries: [
        {
          programExerciseId,
          weightMode: "numeric",
          weightUnit: "lbs",
          sets: [
            { setNumber: 1, reps: "10", weight: "100" },
            { setNumber: 2, reps: "8", weight: "110" },
          ],
        },
      ],
    } as never);

    const queue = await coach.get("/api/coach/video-review-requests");
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0]).toMatchObject({ athleteId, note: "Depth?" });
    // The set row was re-created, so the ask points at the new row.
    expect(queue.body[0].setId).not.toBe(made.set.id);
    const mine = await athlete.get("/api/athlete/video-review-requests");
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].resolvedAt).toBeNull();
  });

  it("closes the ask and tells the athlete when a review of that clip is shared, with no set id sent", async () => {
    const made = await filmedSet();
    await athlete.post("/api/athlete/video-review-requests", { setId: made.set.id });
    const review = await coach.post("/api/coach/video-reviews", reviewOf(made.videoUrl));
    expect(review.status).toBe(201);
    await coach.patch(`/api/coach/video-reviews/${review.body.id}`, { shared: true });

    expect((await coach.get("/api/coach/video-review-requests")).body).toHaveLength(0);
    const mine = await athlete.get("/api/athlete/video-review-requests");
    expect(mine.body[0].reviewId).toBe(review.body.id);
    const notes = (await athlete.get("/api/notifications")).body as { type: string; link: string | null }[];
    expect(notes.filter((n) => n.type === "video_review" && n.link === `/athlete/video-reviews/${review.body.id}`)).toHaveLength(1);
  });

  it("tells the athlete about a shared review they never asked for, once", async () => {
    const made = await filmedSet();
    const review = await coach.post("/api/coach/video-reviews", reviewOf(made.videoUrl));
    await coach.patch(`/api/coach/video-reviews/${review.body.id}`, { shared: true });
    await coach.patch(`/api/coach/video-reviews/${review.body.id}`, { title: "Squat check v2" });
    const notes = (await athlete.get("/api/notifications")).body as { type: string; link: string | null }[];
    expect(notes.filter((n) => n.type === "video_review" && n.link === `/athlete/video-reviews/${review.body.id}`)).toHaveLength(1);
  });

  it("stops a coach opening, listing or editing a review once the athlete has left their roster", async () => {
    const made = await filmedSet();
    const review = await coach.post("/api/coach/video-reviews", reviewOf(made.videoUrl));
    const id = review.body.id as number;
    expect((await coach.get(`/api/coach/video-reviews/${id}`)).status).toBe(200);

    await db.delete(coachAthletes).where(and(eq(coachAthletes.coachId, coachId), eq(coachAthletes.athleteId, athleteId)));

    expect((await coach.get(`/api/coach/video-reviews/${id}`)).status).toBe(404);
    expect((await coach.get("/api/coach/video-reviews")).body).toHaveLength(0);
    expect((await coach.patch(`/api/coach/video-reviews/${id}`, { shared: true })).status).toBe(404);
    expect((await coach.put(`/api/coach/video-reviews/${id}/events`, { events: [] })).status).toBe(404);
  });

  it("still lets the coach read a review of a parked athlete", async () => {
    const made = await filmedSet();
    const review = await coach.post("/api/coach/video-reviews", reviewOf(made.videoUrl));
    await db.update(coachAthletes).set({ heldAt: new Date(), heldByCoachId: coachId }).where(eq(coachAthletes.athleteId, athleteId));
    expect((await coach.get(`/api/coach/video-reviews/${review.body.id}`)).status).toBe(200);
  });

  it("sends a self-review to the coach the athlete has now, and says so when they have none", async () => {
    const made = await filmedSet();
    const mineReview = await athlete.post("/api/athlete/self-reviews", { title: "My squat", leftClip: { videoUrl: made.videoUrl, source: "set", label: "Back Squat" } });
    expect(mineReview.status).toBe(201);
    const id = mineReview.body.id as number;

    // The athlete moves to a new coach, then sends.
    await db.delete(coachAthletes);
    await addToRoster(newCoachId, athleteId);
    expect((await athlete.patch(`/api/athlete/self-reviews/${id}`, { sentToCoach: true })).status).toBe(200);
    expect((await newCoach.get(`/api/coach/video-reviews/${id}`)).status).toBe(200);
    expect((await coach.get(`/api/coach/video-reviews/${id}`)).status).toBe(404);

    // With no coach at all it is refused in words, not reported as sent.
    await athlete.patch(`/api/athlete/self-reviews/${id}`, { sentToCoach: false });
    await db.delete(coachAthletes);
    const refused = await athlete.patch(`/api/athlete/self-reviews/${id}`, { sentToCoach: true });
    expect(refused.status).toBe(409);
    expect(String(refused.body.message)).toContain("coach");
  });

  it("keeps the athlete's own reviews out of their list of coach reviews", async () => {
    const made = await filmedSet();
    await athlete.post("/api/athlete/self-reviews", { title: "My squat", leftClip: { videoUrl: made.videoUrl, source: "set", label: "Back Squat" } });
    expect((await athlete.get("/api/athlete/video-reviews")).body).toHaveLength(0);
    expect((await athlete.get("/api/athlete/self-reviews")).body).toHaveLength(1);
  });

  it("lets a coach and an admin save, list and reopen a review of their own lift", async () => {
    for (const [client, userId] of [[selfCoach, selfCoachId]] as const) {
      const videoUrl = `/uploads/own-${userId}-${Math.random()}.mp4`;
      const saved = await client.post("/api/athlete/self-reviews", { title: "My press", leftClip: { videoUrl, source: "set", label: "Press" } });
      expect(saved.status).toBe(201);
      expect((await client.get("/api/athlete/self-reviews")).body).toHaveLength(1);
      expect((await client.get(`/api/athlete/self-reviews/${saved.body.id}`)).status).toBe(200);
      expect((await client.put(`/api/athlete/self-reviews/${saved.body.id}/events`, { events: [] })).status).toBe(200);
    }
    expect((await admin.get("/api/athlete/self-reviews")).status).toBe(200);
  });

  it("answers 400, not a crash, for an athlete id that is not a number", async () => {
    expect((await coach.get("/api/coach/video-reviews?athleteId=abc")).status).toBe(400);
  });
});
