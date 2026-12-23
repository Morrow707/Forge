import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { storage } from "./storage";
import { db } from "./db";
import { submitWorkoutLogSchema, workoutLogEntries, workoutLogs, workoutSetEntries } from "@shared/schema";
import { makeAssignedProgram, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { submitLogAtCurrentRevision } from "./test-support/save-at-current-revision";

/* HOW HARD A SET FELT BELONGS TO THAT SET.
 *
 * Scott, 2026-12-22: "when I click the rpe once, it changes it for every set, the rpe should be set
 * specific, set one will be different than set 5". It was one value per exercise
 * (workout_log_entries.rpe) under a label that said "that set". It is stored on each set row now.
 * The exercise's one value is still written, as the hardest set's, because the last-time line, the
 * load suggestion and older builds read it. A build from before this sends no per-set value, and
 * its save must not erase one that is already stored. */
describe("RPE is stored per set", () => {
  beforeEach(resetDatabase);

  async function setup() {
    const coach = await makeCoach();
    const athlete = await makeAthlete();
    const lift = await makeExercise(coach.id, { name: "Dumbbell Shoulder Press", equipment: "Dumbbell" });
    const assigned = await makeAssignedProgram({ coachId: coach.id, athleteId: athlete.id, exerciseIds: [lift.id] });
    return { athlete, assigned, pe: assigned.programExercises[0] };
  }

  const payload = (ctx: Awaited<ReturnType<typeof setup>>, sets: object[], entryRpe?: number | null) => ({
    assignmentId: ctx.assigned.assignment.id,
    programDayId: ctx.assigned.day.id,
    date: "2026-12-22",
    completed: false,
    entries: [{ programExerciseId: ctx.pe.id, weightMode: "numeric" as const, weightUnit: "lbs" as const, rpe: entryRpe, sets }],
  });

  async function stored(athleteId: number) {
    const [log] = await db.select().from(workoutLogs).where(eq(workoutLogs.athleteId, athleteId));
    const [entry] = await db.select().from(workoutLogEntries).where(eq(workoutLogEntries.workoutLogId, log.id));
    const sets = await db.select().from(workoutSetEntries).where(eq(workoutSetEntries.logEntryId, entry.id)).orderBy(workoutSetEntries.setNumber);
    return { entry, sets };
  }

  it("keeps a different answer on each set, and the exercise's value is the hardest set's", async () => {
    const ctx = await setup();
    const parsed = submitWorkoutLogSchema.parse(
      payload(ctx, [
        { setNumber: 1, reps: "8", weight: "30", rpe: 6 },
        { setNumber: 2, reps: "8", weight: "30", rpe: 9 },
        { setNumber: 3, reps: "8", weight: "30", rpe: null },
      ]),
    );
    // The parse keeps the field (a zod object strips what it does not declare, silently).
    expect(parsed.entries[0].sets.map((s) => s.rpe)).toEqual([6, 9, null]);
    await storage.submitWorkoutLog(ctx.athlete.id, parsed as never);

    const { entry, sets } = await stored(ctx.athlete.id);
    expect(sets.map((s) => s.rpe)).toEqual([6, 9, null]);
    expect(entry.rpe).toBe(9);

    const detail = await storage.getWorkoutDayDetail(ctx.athlete.id, ctx.assigned.assignment.id, ctx.assigned.day.id, "2026-12-22");
    const read = (detail as any).log.entries[0].sets as { setNumber: number; rpe: number | null }[];
    expect(read.map((s) => s.rpe)).toEqual([6, 9, null]);
  });

  it("a save from a build that sends no per-set value keeps what is stored; an explicit null clears it", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(
      ctx.athlete.id,
      submitWorkoutLogSchema.parse(payload(ctx, [{ setNumber: 1, reps: "8", weight: "30", rpe: 6 }, { setNumber: 2, reps: "8", weight: "30", rpe: 9 }])) as never,
    );
    // An older build: sets carry no rpe key, the exercise carries one value.
    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [{ setNumber: 1, reps: "8", weight: "30" }, { setNumber: 2, reps: "8", weight: "30" }], 7) as never);
    let now = await stored(ctx.athlete.id);
    expect(now.sets.map((s) => s.rpe)).toEqual([6, 9]);
    expect(now.entry.rpe).toBe(9);

    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [{ setNumber: 1, reps: "8", weight: "30", rpe: null }, { setNumber: 2, reps: "8", weight: "30", rpe: 9 }]) as never);
    now = await stored(ctx.athlete.id);
    expect(now.sets.map((s) => s.rpe)).toEqual([null, 9]);
  });

  it("a day with only the exercise's one value (saved before this existed) keeps it", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(
      ctx.athlete.id,
      submitWorkoutLogSchema.parse(payload(ctx, [{ setNumber: 1, reps: "8", weight: "30" }, { setNumber: 2, reps: "8", weight: "30" }], 7)) as never,
    );
    const { entry, sets } = await stored(ctx.athlete.id);
    expect(sets.map((s) => s.rpe)).toEqual([null, null]);
    expect(entry.rpe).toBe(7);
  });
});
