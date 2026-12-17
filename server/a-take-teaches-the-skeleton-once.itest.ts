import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { storage } from "./storage";
import { db } from "./db";
import { programExercises, submitWorkoutLogSchema, users } from "@shared/schema";
import { makeAssignedProgram, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { submitLogAtCurrentRevision } from "./test-support/save-at-current-revision";
import { repairRepeatedBoneReadings, type BodyModelWithHistory } from "./body-model-learning";
import { repairRepeatedBoneReadingsOnce } from "./repair-repeated-bone-readings";

/* A TAKE TEACHES THE SKELETON ONCE (2026-12-17). Every save of a day re-sends every set, and the
 * workout screen saves after every set and edit, so before this one take taught its bones on every
 * save: the 12-17 export showed each lift's femur at "26 takes, spread 0". */
type Stored = { skeleton?: { byLift?: Record<string, BodyModelWithHistory>; taughtTakes?: string[] } };

describe("a take teaches the skeleton once", () => {
  beforeEach(resetDatabase);

  const BONES = { femur: 0.47, shin: 0.48 };

  async function setup() {
    const coach = await makeCoach();
    const athlete = await makeAthlete({ heightIn: 75 });
    const squat = await makeExercise(coach.id, { name: "Back Squat" });
    const a = await makeAssignedProgram({ coachId: coach.id, athleteId: athlete.id, exerciseIds: [squat.id] });
    await db.update(programExercises).set({ trackingLevel: "bar_path" }).where(eq(programExercises.id, a.programExercises[0].id));
    return { athlete, a };
  }

  const payload = (ctx: Awaited<ReturnType<typeof setup>>, sets: object[]) =>
    submitWorkoutLogSchema.parse({
      assignmentId: ctx.a.assignment.id,
      programDayId: ctx.a.day.id,
      date: "2026-12-17",
      completed: false,
      entries: [{ programExerciseId: ctx.a.programExercises[0].id, weightMode: "numeric", weightUnit: "lbs", sets }],
    });

  const filmedSet = (setNumber: number, bones: Record<string, number>) => ({
    setNumber,
    reps: "5",
    weight: "135",
    trackingDiagnostics: {
      outcome: "tracked",
      message: null,
      calibration: {
        noseToAnkleFrames: 0,
        shoulderToAnkleFrames: 0,
        unresolvedFrames: 0,
        bodySkeleton: { scale: null, uncertaintyFraction: null, limbsVoting: 0, limbs: {}, taughtBy: {}, known: {}, taught: { metres: bones, source: "lidar", lift: "Back Squat" } },
      },
    },
  });

  async function skeletonHistory(athleteId: number) {
    const [row] = await db.select({ bodyModel: users.bodyModel }).from(users).where(eq(users.id, athleteId));
    return (row.bodyModel as Stored).skeleton?.byLift?.["Back Squat"]?.history?.femur ?? [];
  }

  it("five saves of one day teach its one filmed set once", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(ctx.athlete.id, payload(ctx, [filmedSet(1, BONES)]) as never);
    for (let i = 0; i < 4; i++) {
      await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [filmedSet(1, BONES)]) as never);
    }
    expect(await skeletonHistory(ctx.athlete.id)).toEqual([0.47]);
  });

  it("a second set, and a retake that measured different bones, each teach", async () => {
    const ctx = await setup();
    await storage.submitWorkoutLog(ctx.athlete.id, payload(ctx, [filmedSet(1, BONES)]) as never);
    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [filmedSet(1, BONES), filmedSet(2, { femur: 0.471, shin: 0.479 })]) as never);
    await submitLogAtCurrentRevision(ctx.athlete.id, payload(ctx, [filmedSet(1, { femur: 0.468, shin: 0.482 }), filmedSet(2, { femur: 0.471, shin: 0.479 })]) as never);
    expect(await skeletonHistory(ctx.athlete.id)).toEqual([0.47, 0.471, 0.468]);
  });
});

describe("the repair takes the repeated readings out of a stored skeleton", () => {
  it("26 copies of one reading become one take, which no longer counts as settled", () => {
    const one: BodyModelWithHistory = {
      femur: { metres: 0.4544, takes: 26, spreadFraction: 0, sources: ["lidar"] },
      history: { femur: Array(25).fill(0.4544) },
    };
    const two: BodyModelWithHistory = {
      femur: { metres: 0.47, takes: 26, spreadFraction: 0, sources: ["lidar"] },
      history: { femur: [...Array(12).fill(0.47), ...Array(13).fill(0.48), 0.46] },
    };
    const repaired = repairRepeatedBoneReadings({ skeleton: { byLift: { "Back Squat": one, "Romanian Deadlift": two } } } as never) as Stored;
    const squat = repaired.skeleton!.byLift!["Back Squat"];
    expect(squat.history!.femur).toEqual([0.4544]);
    expect(squat.femur).toMatchObject({ metres: 0.4544, takes: 1 });
    const rdl = repaired.skeleton!.byLift!["Romanian Deadlift"];
    expect(rdl.history!.femur).toEqual([0.47, 0.48, 0.46]);
    expect(rdl.femur).toMatchObject({ metres: 0.47, takes: 3, sources: ["lidar"] });
  });
});

describe("the one-time repair runs on a real database", () => {
  beforeEach(resetDatabase);

  it("rewrites a polluted skeleton once and reports it, then does nothing", async () => {
    const athlete = await makeAthlete();
    const polluted = { skeleton: { byLift: { "Back Squat": { femur: { metres: 0.4544, takes: 26, spreadFraction: 0, sources: ["lidar"] }, history: { femur: Array(25).fill(0.4544) } } } } };
    await db.update(users).set({ bodyModel: polluted as never }).where(eq(users.id, athlete.id));
    expect(await repairRepeatedBoneReadingsOnce()).toBe(1);
    const [row] = await db.select({ bodyModel: users.bodyModel }).from(users).where(eq(users.id, athlete.id));
    expect((row.bodyModel as Stored).skeleton!.byLift!["Back Squat"].history!.femur).toEqual([0.4544]);
    expect(await repairRepeatedBoneReadingsOnce()).toBeNull();
  });
});
