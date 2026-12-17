import { beforeEach, describe, expect, it } from "vitest";
import { storage } from "./storage";
import { submitWorkoutLogSchema } from "@shared/schema";
import { makeAssignedProgram, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";

/* THE DEPTH NOTE'S SERVER HALF (shared/depth-note.ts): the last session's average range of motion
 * on ONE exercise, the caller's own filmed sets only, from a day before the one on screen. */
describe("the depth note reads the last session of the same exercise", () => {
  beforeEach(resetDatabase);

  async function logDay(
    ctx: { athleteId: number; assignmentId: number; dayId: number; peId: number },
    date: string,
    roms: (number | null)[],
  ) {
    const parsed = submitWorkoutLogSchema.parse({
      assignmentId: ctx.assignmentId,
      programDayId: ctx.dayId,
      date,
      completed: true,
      entries: [
        {
          programExerciseId: ctx.peId,
          weightMode: "numeric",
          weightUnit: "lbs",
          sets: roms.map((romCm, i) => ({ setNumber: i + 1, reps: "5", weight: "135", romCm })),
        },
      ],
    });
    await storage.submitWorkoutLog(ctx.athleteId, parsed as never);
  }

  async function setup(name: string) {
    const coach = await makeCoach();
    const athlete = await makeAthlete();
    const ex = await makeExercise(coach.id, { name });
    const a = await makeAssignedProgram({ coachId: coach.id, athleteId: athlete.id, exerciseIds: [ex.id] });
    return {
      exerciseId: ex.id,
      ctx: { athleteId: athlete.id, assignmentId: a.assignment.id, dayId: a.day.id, peId: a.programExercises[0].id },
    };
  }

  it("averages the filmed sets of the most recent earlier day, skipping unfilmed sets", async () => {
    const { exerciseId, ctx } = await setup("Back Squat");
    await logDay(ctx, "2026-12-10", [60, 62]);
    await logDay(ctx, "2026-12-17", [74, null, 72]);
    await logDay(ctx, "2026-12-21", [58]);
    expect(await storage.getPreviousRangeOfMotion(ctx.athleteId, exerciseId, "2026-12-21")).toEqual({ date: "2026-12-17", romCm: 73 });
    expect(await storage.getPreviousRangeOfMotion(ctx.athleteId, exerciseId, "2026-12-17")).toEqual({ date: "2026-12-10", romCm: 61 });
    expect(await storage.getPreviousRangeOfMotion(ctx.athleteId, exerciseId, "2026-12-10")).toBeNull();
  });

  it("never reads another person's sets or another exercise's", async () => {
    const squat = await setup("Back Squat");
    const boxSquat = await setup("Box Squat");
    await logDay(squat.ctx, "2026-12-17", [74]);
    await logDay(boxSquat.ctx, "2026-12-17", [50]);
    expect(await storage.getPreviousRangeOfMotion(boxSquat.ctx.athleteId, squat.exerciseId, "2026-12-21")).toBeNull();
    expect(await storage.getPreviousRangeOfMotion(squat.ctx.athleteId, boxSquat.exerciseId, "2026-12-21")).toBeNull();
    expect(await storage.getPreviousRangeOfMotion(boxSquat.ctx.athleteId, boxSquat.exerciseId, "2026-12-21")).toEqual({ date: "2026-12-17", romCm: 50 });
  });
});
