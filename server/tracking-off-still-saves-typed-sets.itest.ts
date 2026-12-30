import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { users, workoutSetEntries } from "@shared/schema";
import { makeAssignedProgram, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";

// SOPHIA'S LUNGES, 2026-12-29. Every save from the workout screen carries
// `medBallRepBreakdown: []` on every set. The server counted that empty list as camera data, and
// it refuses camera data for an athlete whose tracking is off -- which is every minor whose
// parent has not given the video consent. So EVERY save of her workout was refused with 403 and
// the 15 lb she typed for her first set was never stored. These cases drive the real route.
const isoYearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
};

describe("an athlete with camera tracking off", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
  });

  async function setup() {
    const coach = await makeCoach();
    const athlete = await makeLoginableUser({ role: "athlete", dateOfBirth: isoYearsAgo(25) });
    await db.update(users).set({ trackingOptOut: true }).where(eq(users.id, athlete.id));
    const lunge = await makeExercise(coach.id, { name: "Walking Lunge" });
    const assigned = await makeAssignedProgram({ coachId: coach.id, athleteId: athlete.id, exerciseIds: [lunge.id] });
    const client = await loginAs(server.baseUrl, athlete);
    const body = (set: Record<string, unknown>) => ({
      assignmentId: assigned.assignment.id,
      programDayId: assigned.day.id,
      date: "2026-12-29",
      completed: false,
      entries: [
        {
          programExerciseId: assigned.programExercises[0].id,
          weightMode: "numeric",
          sets: [{ setNumber: 1, reps: "8", weight: "15", ...set }],
        },
      ],
    });
    return { client, body };
  }

  it("saves a typed set that carries the screen's empty throw list", async () => {
    const { client, body } = await setup();
    const res = await client.post("/api/athlete/log", body({ medBallRepBreakdown: [], formFaults: [] }));
    expect(res.status).toBe(200);
    expect(res.body?.cameraDataNotKept).toBeUndefined();
    const rows = await db.select().from(workoutSetEntries);
    expect(rows).toHaveLength(1);
    expect(rows[0].weight).toBe("15");
    expect(rows[0].reps).toBe("8");
  });

  it("keeps the typed numbers and drops only the camera numbers when a camera set arrives", async () => {
    const { client, body } = await setup();
    const res = await client.post("/api/athlete/log", body({ peakVelocityMps: 1.2, romCm: 40 }));
    expect(res.status).toBe(200);
    expect(res.body?.cameraDataNotKept).toBe(true);
    const rows = await db.select().from(workoutSetEntries);
    expect(rows).toHaveLength(1);
    expect(rows[0].weight).toBe("15");
    expect(rows[0].peakVelocityMps).toBeNull();
    expect(rows[0].romCm).toBeNull();
  });
  it("keeps the camera numbers a set already holds, and takes only new ones out", async () => {
    const { client, body } = await setup();
    // Filmed while tracking was on.
    const athlete = (await db.select().from(users).where(eq(users.role, "athlete")))[0];
    await db.update(users).set({ trackingOptOut: false }).where(eq(users.id, athlete.id));
    const first = await client.post("/api/athlete/log", body({ peakVelocityMps: 1.2, romCm: 40 }));
    expect(first.status).toBe(200);
    // Tracking goes off; the old day is opened and saved again as the screen sends it.
    await db.update(users).set({ trackingOptOut: true }).where(eq(users.id, athlete.id));
    const again = await client.post("/api/athlete/log", {
      ...body({ peakVelocityMps: 1.2, romCm: 40, weight: "20" }),
      baseRevision: first.body?.revision,
    });
    expect(again.status).toBe(200);
    expect(again.body?.cameraDataNotKept).toBeUndefined();
    const kept = await db.select().from(workoutSetEntries);
    expect(kept).toHaveLength(1);
    expect(kept[0].weight).toBe("20");
    expect(kept[0].peakVelocityMps).toBe(1.2);
    expect(kept[0].romCm).toBe(40);
    // A new camera number is not kept; the stored one stays.
    const fresh = await client.post("/api/athlete/log", {
      ...body({ peakVelocityMps: 2.5, romCm: 40 }),
      baseRevision: again.body?.revision,
    });
    expect(fresh.status).toBe(200);
    expect(fresh.body?.cameraDataNotKept).toBe(true);
    const after = await db.select().from(workoutSetEntries);
    expect(after[0].peakVelocityMps).toBe(1.2);
    expect(after[0].romCm).toBe(40);
  });
});
