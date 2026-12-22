import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { storage } from "./storage";
import { db } from "./db";
import { programExercises, submitWorkoutLogSchema, users, workoutLogEntries, workoutLogs, workoutSetEntries } from "@shared/schema";
import { makeAssignedProgram, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { submitLogAtCurrentRevision } from "./test-support/save-at-current-revision";

/* A SAVE THAT DOES NOT SEND A TAKE'S CAMERA RECORD KEEPS THE ONE THE SERVER HAS.
 *
 * Scott's debug console, 2026-12-22: "log POST sending 2818KB (traces 0KB)". Every save of a
 * filmed day carried every take's trackingDiagnostics again, 80 to 200KB each, to change a rep
 * count. The screen now leaves the key out once the server has confirmed the take, the way it has
 * left the traces out since build 620, and this is the server's half: an ABSENT key keeps what is
 * stored, an explicit null clears it, and a new take replaces it. A save that re-sends nothing
 * must also teach the athlete's stored bones nothing new. */
describe("a save keeps the camera record it was not sent", () => {
  beforeEach(resetDatabase);

  async function setup() {
    const coach = await makeCoach();
    const athlete = await makeAthlete();
    const lift = await makeExercise(coach.id, { name: "Bench Press", equipment: "Barbell" });
    const assigned = await makeAssignedProgram({ coachId: coach.id, athleteId: athlete.id, exerciseIds: [lift.id] });
    const [pe] = await db
      .update(programExercises)
      .set({ trackingLevel: "bar_path" })
      .where(eq(programExercises.id, assigned.programExercises[0].id))
      .returning();
    return { athlete, assigned, pe };
  }

  const record = (reps: number, note: string) => ({
    outcome: "tracked" as const,
    message: note,
    recording: { frameCount: 600, trackedFrameCount: 590, elapsedSeconds: 20 },
    bodyPose: { framesTotal: 600, framesWithBody: 590, avgWristConfidence: 0.8 },
    objectDetection: { framesWithLeftImplement: 0, framesWithRightImplement: 300, avgImplementConfidence: 0.6 },
    trace: { points: 580, repsFound: reps, velocityRejections: 0 },
  });

  const payload = (ctx: Awaited<ReturnType<typeof setup>>, sets: object[]) => ({
    assignmentId: ctx.assigned.assignment.id,
    programDayId: ctx.assigned.day.id,
    date: "2026-12-22",
    completed: false,
    entries: [{ programExerciseId: ctx.pe.id, weightMode: "numeric" as const, weightUnit: "lbs" as const, sets }],
  });

  async function stored(athleteId: number) {
    const [log] = await db.select().from(workoutLogs).where(eq(workoutLogs.athleteId, athleteId));
    const [entry] = await db.select().from(workoutLogEntries).where(eq(workoutLogEntries.workoutLogId, log.id));
    return db.select().from(workoutSetEntries).where(eq(workoutSetEntries.logEntryId, entry.id)).orderBy(workoutSetEntries.setNumber);
  }

  it("an absent key keeps the stored record byte for byte, beside a set that sends a new one", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(
      ctx.athlete.id,
      submitWorkoutLogSchema.parse(
        payload(ctx, [
          { setNumber: 1, reps: "8", weight: "135", trackingDiagnostics: record(8, "take one of set one") },
          { setNumber: 2, reps: "8", weight: "135", trackingDiagnostics: record(8, "take one of set two") },
        ]),
      ) as never,
    );
    const before = await stored(ctx.athlete.id);
    const first = JSON.stringify(before[0].trackingDiagnostics);
    expect(first).toContain("take one of set one");

    // The next save of the day: set 1 was confirmed, so its record is left out; set 2 changed reps.
    const next = payload(ctx, [
      { setNumber: 1, reps: "8", weight: "135" },
      { setNumber: 2, reps: "7", weight: "135" },
    ]);
    expect("trackingDiagnostics" in submitWorkoutLogSchema.parse(next).entries[0].sets[0]).toBe(false);
    await submitLogAtCurrentRevision(ctx.athlete.id, next as never);

    const after = await stored(ctx.athlete.id);
    expect(JSON.stringify(after[0].trackingDiagnostics)).toBe(first);
    expect(JSON.stringify(after[1].trackingDiagnostics)).toBe(JSON.stringify(before[1].trackingDiagnostics));
    expect(after[1].reps).toBe("7");
  });

  it("a new take replaces the record, and an explicit null clears it", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(
      ctx.athlete.id,
      submitWorkoutLogSchema.parse(payload(ctx, [{ setNumber: 1, reps: "8", weight: "135", trackingDiagnostics: record(3, "the first take") }])) as never,
    );
    await submitLogAtCurrentRevision(
      ctx.athlete.id,
      payload(ctx, [{ setNumber: 1, reps: "8", weight: "135", trackingDiagnostics: record(8, "the retake") }]) as never,
    );
    let now = await stored(ctx.athlete.id);
    expect((now[0].trackingDiagnostics as { message: string }).message).toBe("the retake");

    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [{ setNumber: 1, reps: "8", weight: "135", trackingDiagnostics: null }]) as never);
    now = await stored(ctx.athlete.id);
    expect(now[0].trackingDiagnostics).toBeNull();
  });

  it("a save that leaves the record out does not teach the athlete's stored bones again", async () => {
    const ctx = await setup();
    await db.update(users).set({ heightIn: 75 }).where(eq(users.id, ctx.athlete.id));
    const taught = {
      ...record(8, "a take that taught"),
      calibration: { scaleSource: "plate", bodySkeleton: { taught: { metres: { femur: 0.46, forearm: 0.27 }, source: "plate", lift: "Bench Press" } } },
    };
    await storage.submitWorkoutLog(
      ctx.athlete.id,
      submitWorkoutLogSchema.parse(payload(ctx, [{ setNumber: 1, reps: "8", weight: "135", trackingDiagnostics: taught }])) as never,
    );
    const [one] = await db.select({ bodyModel: users.bodyModel }).from(users).where(eq(users.id, ctx.athlete.id));
    for (let i = 0; i < 3; i++) {
      await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [{ setNumber: 1, reps: String(8 - i), weight: "135" }]) as never);
    }
    const [two] = await db.select({ bodyModel: users.bodyModel }).from(users).where(eq(users.id, ctx.athlete.id));
    expect(JSON.stringify(two.bodyModel)).toBe(JSON.stringify(one.bodyModel));
    const sets = await stored(ctx.athlete.id);
    expect((sets[0].trackingDiagnostics as { message: string }).message).toBe("a take that taught");
  });
});
