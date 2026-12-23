import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { workoutSetEntries } from "@shared/schema";
import { resetDatabase, makeExercise, makeAssignedProgram, makeLoggedSetWithVideo } from "./test-support/fixtures";
import { startTestServer, makeLoginableUser, addToRoster, loginAs, type TestServer } from "./test-support/http-app";

/** THE SAVED SKELETON, ASKED FOR BY THE CLIP'S FILE PATH (2026-12-23), through the real routes on
 * real Postgres. A review started from the Video page holds no set id, so the editor asks with
 * the clip's own address. The permission is the by-id routes' permission: a coach through the
 * roster read, anybody else for their own sets only, and a path that is not one of THAT athlete's
 * set clips is 404 whoever asks. */
describe("the saved skeleton for a set clip is found by the clip's path", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(resetDatabase);

  const frames = (n: number, mark: number) =>
    Array.from({ length: n }, (_, t) => ({ t, landmarks: [{ x: mark, y: t / 100, z: 0, visibility: 0.9 }] }));

  async function scene() {
    const coach = await makeLoginableUser({ role: "coach" });
    const otherCoach = await makeLoginableUser({ role: "coach" });
    const athlete = await makeLoginableUser({ role: "athlete" });
    const teammate = await makeLoginableUser({ role: "athlete" });
    const stranger = await makeLoginableUser({ role: "athlete" });
    await addToRoster(coach.id, athlete.id);
    await addToRoster(coach.id, teammate.id);
    const exercise = await makeExercise(coach.id, { name: "Back Squat" });
    const clipOf = async (who: { id: number }, name: string, mark: number, date = "2026-12-20") => {
      const program = await makeAssignedProgram({ coachId: coach.id, athleteId: who.id, exerciseIds: [exercise.id] });
      const videoUrl = `/uploads/form-videos/${name}`;
      const made = await makeLoggedSetWithVideo({
        athleteId: who.id,
        assignmentId: program.assignment.id,
        programDayId: program.day.id,
        exerciseId: exercise.id,
        programExerciseId: program.programExercises[0].id,
        date,
        videoUrl,
      });
      await db.update(workoutSetEntries).set({ skeletonFrames: frames(3, mark) }).where(eq(workoutSetEntries.id, made.set.id));
      return { videoUrl, setId: made.set.id };
    };
    const mine = await clipOf(athlete, "athlete-clip.mp4", 0.11);
    const theirs = await clipOf(teammate, "teammate-clip.mp4", 0.22);
    const strangers = await clipOf(stranger, "stranger-clip.mp4", 0.33);
    return { coach, otherCoach, athlete, teammate, stranger, mine, theirs, strangers };
  }

  const q = (p: string) => `path=${encodeURIComponent(p)}`;
  const firstX = (body: { skeletonFrames: { landmarks: { x: number }[] }[] }) => body.skeletonFrames[0].landmarks[0].x;

  it("a coach gets a roster athlete's saved skeleton from the signed link the review holds, the same frames the by-id route gives", async () => {
    const s = await scene();
    const coach = await loginAs(server.baseUrl, s.coach);
    const signed = `${s.mine.videoUrl}?exp=9999999999999&sig=abc`;
    const byPath = await coach.get(`/api/coach/roster/${s.athlete.id}/clip-frames-by-path?${q(signed)}`);
    expect(byPath.status).toBe(200);
    expect(byPath.body.skeletonFrames).toHaveLength(3);
    expect(firstX(byPath.body)).toBe(0.11);
    const byId = await coach.get(`/api/coach/roster/${s.athlete.id}/clips/${s.mine.setId}/frames`);
    expect(byPath.body).toEqual(byId.body);
  });

  it("another athlete's clip path under this athlete's address is 404, and says nothing about whose it is", async () => {
    const s = await scene();
    const coach = await loginAs(server.baseUrl, s.coach);
    // The teammate IS on this coach's roster, and the path is still not this athlete's clip.
    const crossed = await coach.get(`/api/coach/roster/${s.athlete.id}/clip-frames-by-path?${q(s.theirs.videoUrl)}`);
    expect(crossed.status).toBe(404);
    expect(JSON.stringify(crossed.body)).not.toContain("skeletonFrames");
    // Asked under the right athlete it answers, which shows the 404 above was the scoping.
    const right = await coach.get(`/api/coach/roster/${s.teammate.id}/clip-frames-by-path?${q(s.theirs.videoUrl)}`);
    expect(right.status).toBe(200);
    expect(firstX(right.body)).toBe(0.22);
  });

  it("a coach cannot reach an athlete who is not on their roster, by their own id or by anybody's", async () => {
    const s = await scene();
    const coach = await loginAs(server.baseUrl, s.coach);
    expect((await coach.get(`/api/coach/roster/${s.stranger.id}/clip-frames-by-path?${q(s.strangers.videoUrl)}`)).status).toBe(404);
    expect((await coach.get(`/api/coach/roster/${s.athlete.id}/clip-frames-by-path?${q(s.strangers.videoUrl)}`)).status).toBe(404);
    const outsider = await loginAs(server.baseUrl, s.otherCoach);
    expect((await outsider.get(`/api/coach/roster/${s.athlete.id}/clip-frames-by-path?${q(s.mine.videoUrl)}`)).status).toBe(404);
    // And the coach's OWN-clips route reads the coach's own sets only, never a roster athlete's.
    expect((await coach.get(`/api/athlete/clip-frames-by-path?${q(s.mine.videoUrl)}`)).status).toBe(404);
  });

  it("an athlete gets their own clip's skeleton and never a teammate's", async () => {
    const s = await scene();
    const athlete = await loginAs(server.baseUrl, s.athlete);
    const own = await athlete.get(`/api/athlete/clip-frames-by-path?${q(s.mine.videoUrl)}`);
    expect(own.status).toBe(200);
    expect(firstX(own.body)).toBe(0.11);
    expect((await athlete.get(`/api/athlete/clip-frames-by-path?${q(s.theirs.videoUrl)}`)).status).toBe(404);
    // The coach route is a coach's.
    expect((await athlete.get(`/api/coach/roster/${s.teammate.id}/clip-frames-by-path?${q(s.theirs.videoUrl)}`)).status).toBe(403);
  });

  it("answers 404 for a path that is no set's clip, a walked path, no path, and a signed-out caller is refused", async () => {
    const s = await scene();
    const coach = await loginAs(server.baseUrl, s.coach);
    const ask = (p: string) => coach.get(`/api/coach/roster/${s.athlete.id}/clip-frames-by-path?${p}`);
    expect((await ask(q("/uploads/own-clips/imported.mp4"))).status).toBe(404);
    expect((await ask(q("/uploads/lesson-videos/../form-videos/athlete-clip.mp4"))).status).toBe(404);
    expect((await ask(q("athlete-clip.mp4"))).status).toBe(404);
    expect((await ask("")).status).toBe(404);
    const nobody = await fetch(`${server.baseUrl}/api/athlete/clip-frames-by-path?${q(s.mine.videoUrl)}`);
    expect(nobody.status).toBe(401);
  });

  it("a set clip with no saved skeleton answers an empty list, which the editor reads as 'read the clip here'", async () => {
    const s = await scene();
    await db.update(workoutSetEntries).set({ skeletonFrames: null }).where(eq(workoutSetEntries.id, s.mine.setId));
    const coach = await loginAs(server.baseUrl, s.coach);
    const res = await coach.get(`/api/coach/roster/${s.athlete.id}/clip-frames-by-path?${q(s.mine.videoUrl)}`);
    expect(res.status).toBe(200);
    expect(res.body.skeletonFrames).toEqual([]);
  });
});
