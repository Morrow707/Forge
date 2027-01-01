import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import {
  coachAthletes,
  skillAssignments,
  skillExercises,
  skillProgramDays,
  skillProgramExercises,
  skillProgramWeeks,
  skillPrograms,
  skillSessionLogs,
} from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.close();
});

// 2027-01-01. A sprint time or a mechanics number was saved and only the coach could see it
// again (GET /api/coach/roster/:id/skill-session-history). The athlete who ran it had no read of
// their own history at all. GET /api/athlete/skill-session-history is that read: every session
// of their own, whoever assigned the drill, and nobody else's.

async function sprintFor(opts: { ownerId: number; assignerId: number; athleteId: number; name: string; seconds: number }) {
  const [drill] = await db.insert(skillExercises).values({ coachId: opts.ownerId, name: opts.name, sports: ["football"], skillType: "Footwork" }).returning();
  const [program] = await db.insert(skillPrograms).values({ coachId: opts.ownerId, name: `${opts.name} program` }).returning();
  const [week] = await db.insert(skillProgramWeeks).values({ programId: program.id, weekNumber: 1 }).returning();
  const [day] = await db.insert(skillProgramDays).values({ weekId: week.id, dayNumber: 1, title: "D1" }).returning();
  const [pe] = await db
    .insert(skillProgramExercises)
    .values({ dayId: day.id, skillExerciseId: drill.id, orderIndex: 0, sets: 1, reps: "1", trackingLevel: "sprint" })
    .returning();
  const [assignment] = await db
    .insert(skillAssignments)
    .values({ skillProgramId: program.id, athleteId: opts.athleteId, coachId: opts.assignerId, startDate: "2026-01-05" })
    .returning();
  await db.insert(skillSessionLogs).values({
    skillAssignmentId: assignment.id,
    skillProgramDayId: day.id,
    skillProgramExerciseId: pe.id,
    skillExerciseId: drill.id,
    athleteId: opts.athleteId,
    trackingLevel: "sprint",
    elapsedSeconds: opts.seconds,
    distanceYards: 40,
  });
}

describe("an athlete sees their own drill history", () => {
  beforeEach(resetDatabase);

  it("returns every session of their own, from a coach and self-assigned, and nobody else's", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const athlete = await makeLoginableUser({ name: "Runner One" });
    const teammate = await makeLoginableUser({ name: "Runner Two" });
    await db.insert(coachAthletes).values([
      { coachId: coach.id, athleteId: athlete.id },
      { coachId: coach.id, athleteId: teammate.id },
    ]);
    await sprintFor({ ownerId: coach.id, assignerId: coach.id, athleteId: athlete.id, name: "Forty", seconds: 5.1 });
    // A drill the athlete put on their own calendar: the coach's read never shows it.
    await sprintFor({ ownerId: coach.id, assignerId: athlete.id, athleteId: athlete.id, name: "Shuttle", seconds: 4.6 });
    await sprintFor({ ownerId: coach.id, assignerId: coach.id, athleteId: teammate.id, name: "Teammate Forty", seconds: 4.4 });

    const agent = await loginAs(server.baseUrl, athlete);
    const res = await agent.get("/api/athlete/skill-session-history");
    expect(res.status).toBe(200);
    const names = (res.body as Array<{ skillExerciseName: string }>).map((r) => r.skillExerciseName).sort();
    expect(names).toEqual(["Forty", "Shuttle"]);
    const seconds = (res.body as Array<{ elapsedSeconds: number }>).map((r) => r.elapsedSeconds).sort();
    expect(seconds).toEqual([4.6, 5.1]);
  });

  it("is the athlete's own read: a coach is refused", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const agent = await loginAs(server.baseUrl, coach);
    const res = await agent.get("/api/athlete/skill-session-history");
    expect(res.status).toBe(403);
  });
});
