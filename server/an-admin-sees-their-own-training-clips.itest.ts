import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  makeAssignedProgram,
  makeExercise,
  makeLoggedSetWithVideo,
  makeUploadedFile,
  resetDatabase,
} from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";

/**
 * THE DETECTOR TRAINING PAGE LISTS THE VIEWER'S OWN FILMED SETS (2026-12-17).
 *
 * Research consent is athlete-only, so an admin who films their own training could never list their
 * own clips there. The viewer is the person in the clip; this lists nobody else's, and it gives no
 * research consent (the research mirror is untouched). Its own file because the security-audit
 * file had spent its login limiter's budget.
 */

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.close();
});
beforeEach(resetDatabase);

describe("detector training clips", () => {
  it("an admin sees their own filmed clips there, and no other admin does", async () => {
    // Research consent is athlete-only, so an admin who films their own training could never list
    // their own sets. The viewer is the person in the clip; nobody else's clip is let through.
    const coach = await makeLoginableUser({ role: "coach" });
    const exercise = await makeExercise(coach.id);
    const filmer = await makeLoginableUser({ role: "admin", researchDataConsent: false, dateOfBirth: null });
    const other = await makeLoginableUser({ role: "admin" });
    const { assignment, day, programExercises } = await makeAssignedProgram({ coachId: coach.id, athleteId: filmer.id, exerciseIds: [exercise.id] });
    const clip = await makeUploadedFile(`own-clip-${filmer.id}.mp4`);
    await makeLoggedSetWithVideo({
      athleteId: filmer.id,
      assignmentId: assignment.id,
      programDayId: day.id,
      exerciseId: exercise.id,
      programExerciseId: programExercises[0].id,
      date: "2026-01-06",
      videoUrl: clip,
    });
    const urlsFor = async (viewer: typeof filmer) => {
      const res = await (await loginAs(server.baseUrl, viewer)).get("/api/admin/detector-training-clips");
      expect(res.status).toBe(200);
      return (res.body.clips as { videoUrl: string }[]).map((c) => c.videoUrl.split("?")[0]);
    };
    expect(await urlsFor(filmer)).toContain(clip);
    expect(await urlsFor(other)).not.toContain(clip);
  });
});
