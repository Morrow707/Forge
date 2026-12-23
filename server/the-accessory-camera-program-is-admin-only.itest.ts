/**
 * THE "ACCESSORY CAMERA" PROGRAM (2026-12-23) ON REAL POSTGRES.
 *
 * Seeded under the library owner the way server/seed.ts runs it: created once, unposted, every
 * exercise with the camera on, the med ball throw on the med ball tracker. A coach and an athlete
 * do not see it; the owner does. A second seed, or a seed after the owner edited it, changes nothing.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { programExercises, programs, programDays, programWeeks, exercises } from "@shared/schema";
import { db, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { ADMIN_CAMERA_PROGRAMS, seedAdminCameraPrograms } from "./seed-admin-camera-programs";
import { storage } from "./storage";

const NAME = "Accessory Camera";
const WANTED = ADMIN_CAMERA_PROGRAMS[0].exercises;

describe("the Accessory Camera program", () => {
  let ownerId = 0;
  beforeAll(async () => {
    await resetDatabase();
    const owner = await makeCoach({ role: "admin" });
    ownerId = owner.id;
    await Promise.all(WANTED.map((ex) => makeExercise(ownerId, { name: ex.name, videoEligible: true })));
  });

  async function rows() {
    return db
      .select({ name: exercises.name, level: programExercises.trackingLevel, video: programExercises.videoCheckEnabled, sets: programExercises.sets, reps: programExercises.reps, published: programs.isPublished })
      .from(programExercises)
      .innerJoin(programDays, eq(programExercises.dayId, programDays.id))
      .innerJoin(programWeeks, eq(programDays.weekId, programWeeks.id))
      .innerJoin(programs, eq(programWeeks.programId, programs.id))
      .innerJoin(exercises, eq(programExercises.exerciseId, exercises.id))
      .where(eq(programs.name, NAME))
      .orderBy(programExercises.orderIndex);
  }

  it("is created unposted with the camera on for every exercise", async () => {
    const result = await seedAdminCameraPrograms(ownerId);
    expect(result).toEqual({ created: [NAME], skippedExisting: 0, missingExercises: [] });
    const got = await rows();
    expect(got.map((r) => r.name)).toEqual(["Push Jerk", "Med Ball Chest Pass", "Medicine Ball Rotational Throw"]);
    expect(got.map((r) => r.level)).toEqual(["full", "med_ball", "med_ball"]);
    expect(got.every((r) => r.video === true && r.published === false && r.sets === 5)).toBe(true);
    expect(got.map((r) => r.reps)).toEqual(["3", "5", "5"]);
  });

  it("is seen by the owner and by nobody else", async () => {
    const coach = await makeCoach();
    const athlete = await makeAthlete();
    const names = async (id: number) => (await storage.getVisibleProgramsForCoach(id)).map((p) => p.name);
    expect(await names(ownerId)).toContain(NAME);
    expect(await names(coach.id)).not.toContain(NAME);
    expect(await names(athlete.id)).not.toContain(NAME);
  });

  it("is never created twice or re-written", async () => {
    await db.update(programs).set({ description: "edited by the owner" }).where(eq(programs.name, NAME));
    const again = await seedAdminCameraPrograms(ownerId);
    expect(again.created).toEqual([]);
    expect(again.skippedExisting).toBe(1);
    const all = await db.select({ d: programs.description }).from(programs).where(eq(programs.name, NAME));
    expect(all).toEqual([{ d: "edited by the owner" }]);
  });
});
