/* eslint-disable ts-patterns/no-magic-numbers -- a test of measured lengths: the numbers are the readings */
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { storage } from "./storage";
import { db } from "./db";
import { programExercises, submitWorkoutLogSchema, users } from "@shared/schema";
import { makeAssignedProgram, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { submitLogAtCurrentRevision } from "./test-support/save-at-current-revision";
import { athleteSkeleton, bonesAcrossLifts, storedBonesForLift, type StoredBodyModel } from "@shared/athlete-body-model";
import type { HeldObjectMemory } from "@shared/held-object-memory";

/* THE CAMERA LEARNS THE ATHLETE'S DUMBBELLS (2026-12-22). A take that boxed the object in the hand
 * adds one reading of its length to the memory for that object at that weight, once per take, and
 * the bones stored beside it still read as before. */
describe("a filmed dumbbell take teaches the camera the dumbbell's size", () => {
  beforeEach(resetDatabase);

  async function setup() {
    const coach = await makeCoach();
    const athlete = await makeAthlete({ heightIn: 75 });
    const press = await makeExercise(coach.id, { name: "Dumbbell Shoulder Press" });
    const a = await makeAssignedProgram({ coachId: coach.id, athleteId: athlete.id, exerciseIds: [press.id] });
    await db.update(programExercises).set({ trackingLevel: "bar_path" }).where(eq(programExercises.id, a.programExercises[0].id));
    return { athlete, a };
  }

  const payload = (ctx: Awaited<ReturnType<typeof setup>>, sets: object[]) =>
    submitWorkoutLogSchema.parse({
      assignmentId: ctx.a.assignment.id,
      programDayId: ctx.a.day.id,
      date: "2026-12-22",
      completed: false,
      entries: [{ programExerciseId: ctx.a.programExercises[0].id, weightMode: "numeric", weightUnit: "lbs", sets }],
    });

  const filmedSet = (setNumber: number, metres: number | null, loadKg = 15.876, withBones = false) => ({
    setNumber,
    reps: "8",
    weight: "35",
    trackingDiagnostics: {
      outcome: "tracked",
      message: null,
      calibration: {
        noseToAnkleFrames: 0,
        shoulderToAnkleFrames: 0,
        unresolvedFrames: 0,
        heldObject: { label: "dumbbell", confidenceAtLeast: 0.5, frames: 200, longEdgePx: 120, shortEdgePx: 60, longEdgeSpread: 0.02, longEdgeAtTakeScaleM: metres, loadKg },
        ...(withBones
          ? { bodySkeleton: { scale: null, uncertaintyFraction: null, limbsVoting: 0, limbs: {}, taughtBy: {}, known: {}, taught: { metres: { femur: 0.47 }, source: "lidar", lift: "Dumbbell Shoulder Press" } } }
          : {}),
      },
    },
  });

  async function stored(athleteId: number) {
    const [row] = await db.select({ bodyModel: users.bodyModel }).from(users).where(eq(users.id, athleteId));
    return row.bodyModel as (StoredBodyModel & { heldObjects?: HeldObjectMemory }) | null;
  }

  it("five saves of one day teach its one filmed set once; a second set and a retake each teach", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(ctx.athlete.id, payload(ctx, [filmedSet(1, 0.157)]) as never);
    for (let i = 0; i < 4; i++) await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [filmedSet(1, 0.157)]) as never);
    expect((await stored(ctx.athlete.id))!.heldObjects!["dumbbell@15.9kg"].readingsM).toEqual([0.157]);
    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [filmedSet(1, 0.157), filmedSet(2, 0.149)]) as never);
    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [filmedSet(1, 0.158), filmedSet(2, 0.149)]) as never);
    expect((await stored(ctx.athlete.id))!.heldObjects!["dumbbell@15.9kg"]).toMatchObject({ readingsM: [0.157, 0.149, 0.158], sizeM: 0.157, takes: 3 });
  });

  it("files each weight under its own object, and a take with no scale teaches nothing", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(ctx.athlete.id, payload(ctx, [filmedSet(1, 0.157), filmedSet(2, 0.19, 31.751), filmedSet(3, null)]) as never);
    const memory = (await stored(ctx.athlete.id))!.heldObjects!;
    expect(Object.keys(memory).sort()).toEqual(["dumbbell@15.9kg", "dumbbell@31.8kg"]);
    expect(memory["dumbbell@31.8kg"].readingsM).toEqual([0.19]);
  });

  it("sits beside the bones without disturbing anything that reads them (a model the server built)", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(ctx.athlete.id, payload(ctx, [filmedSet(1, 0.157, 15.876, true)]) as never);
    const model = (await stored(ctx.athlete.id))!;
    expect(model.heldObjects!["dumbbell@15.9kg"].takes).toBe(1);
    expect(model.skeleton!.byLift!["Dumbbell Shoulder Press"].femur!.metres).toBe(0.47);
    // The three readers of the stored model, on a model that now carries the new key.
    expect(() => storedBonesForLift(model, "Dumbbell Shoulder Press")).not.toThrow();
    expect(() => bonesAcrossLifts(model, "Back Squat")).not.toThrow();
    expect(() => athleteSkeleton(model)).not.toThrow();
  });
});
