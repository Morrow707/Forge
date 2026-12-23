/**
 * CAMERA TEST PROGRAMS FOR THE CALIBRATION ACCOUNT (2026-12-23).
 *
 * Scott: "Generate me a program that only me the admin can see, call it accessory camera, I want
 * jerks but just from the shoulder no clean and jerk, I want medball throws up against the wall,
 * and then one other thing. Something we haven't filmed yet." Then: "Let's do medball chest pass
 * and med ball lateral throw and the push jerk." The lateral throw is the library's filmable
 * "Medicine Ball Rotational Throw".
 *
 * Each entry becomes a program owned by the library owner and UNPOSTED (`is_published` false), so
 * only an admin sees it (`programIsVisibleTo` in storage.ts). CREATED ONCE BY EXACT NAME: a
 * program of that name the owner already has is never touched again, so an edit Scott makes in the
 * builder survives every deploy. Same pattern as server/seed-season-programs.ts, kept out of that
 * folder on purpose: those files also feed the public sport pages.
 *
 * Every exercise has the camera on. The level is the one the builder's own toggle would save
 * (`resolveTrackingMode` decides the tracker from the name at filming time): "full" for a bar
 * lift, "med_ball" for a throw.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { exercises, programs, type ProgramStructureInput } from "@shared/schema";
import { storage } from "./storage";

type CameraProgramExercise = {
  name: string;
  sets: number;
  reps: string;
  trackingLevel: "full" | "med_ball" | "jump";
  notes?: string;
};

export type CameraProgram = { name: string; description: string; dayTitle: string; exercises: CameraProgramExercise[] };

export const ADMIN_CAMERA_PROGRAMS: CameraProgram[] = [
  {
    name: "Accessory Camera",
    description: "Camera test lifts filmed beside the bar sensor. Unposted: admins only.",
    dayTitle: "Accessory Camera",
    exercises: [
      { name: "Push Jerk", sets: 5, reps: "3", trackingLevel: "full", notes: "From the rack at the shoulders. No clean." },
      { name: "Med Ball Chest Pass", sets: 5, reps: "5", trackingLevel: "med_ball", notes: "Into the wall." },
      { name: "Medicine Ball Rotational Throw", sets: 5, reps: "5", trackingLevel: "med_ball", notes: "Side-on, into the wall. Both sides." },
    ],
  },
];

export type AdminCameraProgramSeedResult = { created: string[]; skippedExisting: number; missingExercises: string[] };

export async function seedAdminCameraPrograms(
  libraryOwnerId: number,
  list: CameraProgram[] = ADMIN_CAMERA_PROGRAMS,
): Promise<AdminCameraProgramSeedResult> {
  const visible = await db
    .select({ id: exercises.id, name: exercises.name })
    .from(exercises)
    .where(and(eq(exercises.coachId, libraryOwnerId), isNull(exercises.retiredAt)));
  const idByName = new Map(visible.map((e) => [e.name, e.id]));
  const owned = await db.select({ name: programs.name }).from(programs).where(eq(programs.coachId, libraryOwnerId));
  const existing = new Set(owned.map((p) => p.name));

  const result: AdminCameraProgramSeedResult = { created: [], skippedExisting: 0, missingExercises: [] };
  for (const program of list) {
    if (existing.has(program.name)) {
      result.skippedExisting += 1;
      continue;
    }
    const found = program.exercises.filter((ex) => idByName.has(ex.name));
    result.missingExercises.push(...program.exercises.filter((ex) => !idByName.has(ex.name)).map((ex) => ex.name));
    if (found.length === 0) continue;
    const structure: ProgramStructureInput = {
      name: program.name,
      description: program.description,
      blocks: [],
      weeks: [
        {
          weekNumber: 1,
          name: "Week 1",
          days: [
            {
              dayNumber: 1,
              title: program.dayTitle,
              isRestDay: false,
              exercises: found.map((ex, orderIndex) => ({
                exerciseId: idByName.get(ex.name)!,
                orderIndex,
                sets: ex.sets,
                reps: ex.reps,
                notes: ex.notes ?? null,
                trackingLevel: ex.trackingLevel,
                videoCheckEnabled: true,
              })),
            },
          ],
        },
      ],
    };
    await storage.createProgramWithStructure(libraryOwnerId, structure, { isPublished: false });
    existing.add(program.name);
    result.created.push(program.name);
  }
  return result;
}
