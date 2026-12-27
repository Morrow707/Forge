/**
 * A PROGRAM WRITTEN FOR ONE NAMED ACCOUNT (2026-12-27).
 *
 * Scott, with the AI program builder out of credit: "generate a five-day a week workout program
 * under this email ... Wednesdays are accessory days, make it for a beginner."
 *
 * Each entry becomes a program OWNED BY THAT ACCOUNT, exactly as if the person had built it in the
 * builder (`programs.coachId` is the owner for every role). The account is named by the SHA-256 of
 * its lower-cased email, never the address: this repository is public. CREATED ONCE BY EXACT NAME
 * per owner, so anything the person changes in the builder survives every deploy. An account that
 * does not exist is skipped and tried again on the next deploy. Nothing is put on a calendar: the
 * person adds it themselves and picks the dates.
 *
 * Exercises are named from the visible Forge library; a name that is not there is left out and
 * reported, the same rule as server/seed-admin-camera-programs.ts.
 */
import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { exercises, programs, users, type ProgramStructureInput } from "@shared/schema";
import { storage } from "./storage";

type AccountProgramExercise = { name: string; sets: number; reps: string; notes?: string };
type AccountProgramDay = { title: string; exercises: AccountProgramExercise[] };
export type AccountProgram = {
  ownerEmailSha256: string;
  name: string;
  /** An earlier name this program was created under. A program the account still has under that
   * name is renamed to `name` once; nothing happens when the person has already renamed it. */
  renamedFrom?: string;
  description: string;
  /** How many weeks; every week holds the same days. */
  weeks: number;
  days: AccountProgramDay[];
};

const EASY = "Pick a weight you could do 3 more reps with. Add a little next week if every set felt easy.";

const BEGINNER_FIVE_DAY: AccountProgramDay[] = [
  {
    title: "Monday: Upper Body A",
    exercises: [
      { name: "Dumbbell Bench Press", sets: 3, reps: "10", notes: EASY },
      { name: "Lat Pulldown", sets: 3, reps: "10", notes: "Pull the bar to the top of the chest." },
      { name: "Dumbbell Shoulder Press", sets: 3, reps: "10" },
      { name: "Seated Cable Row", sets: 3, reps: "12", notes: "Sit tall, pull to the lower ribs." },
      { name: "Push-Up", sets: 2, reps: "8-12", notes: "Hands on a bench if the floor is too hard." },
    ],
  },
  {
    title: "Tuesday: Lower Body A",
    exercises: [
      { name: "Goblet Squat", sets: 3, reps: "10", notes: EASY },
      { name: "Romanian Deadlift", sets: 3, reps: "10", notes: "Light. Soft knees, push the hips back, flat back." },
      { name: "Leg Press", sets: 3, reps: "12" },
      { name: "Seated Leg Curl", sets: 3, reps: "12" },
      { name: "Standing Calf Raise", sets: 3, reps: "15" },
    ],
  },
  {
    title: "Wednesday: Accessory Day",
    exercises: [
      { name: "Face Pull", sets: 3, reps: "15" },
      { name: "Lateral Raise", sets: 3, reps: "12", notes: "Light. Stop at shoulder height." },
      { name: "Dumbbell Curl", sets: 3, reps: "12" },
      { name: "Tricep Rope Pushdown", sets: 3, reps: "12" },
      { name: "Plank", sets: 3, reps: "30 sec" },
      { name: "Dead Bug", sets: 3, reps: "8 each side" },
      { name: "Farmer's Carry", sets: 3, reps: "40 yd" },
    ],
  },
  {
    title: "Thursday: Upper Body B",
    exercises: [
      { name: "Incline Dumbbell Press", sets: 3, reps: "10", notes: EASY },
      { name: "Single-Arm Dumbbell Row", sets: 3, reps: "10 each side" },
      { name: "Push-Up", sets: 3, reps: "8-12", notes: "Hands on a bench if the floor is too hard." },
      { name: "Lat Pulldown", sets: 3, reps: "12" },
      { name: "Band Pull-Apart", sets: 2, reps: "15" },
    ],
  },
  {
    title: "Friday: Lower Body B",
    exercises: [
      { name: "Leg Press", sets: 3, reps: "10", notes: EASY },
      { name: "Glute Bridge", sets: 3, reps: "12", notes: "Pause one second at the top." },
      { name: "Reverse Lunge", sets: 3, reps: "8 each side", notes: "Body weight first. Hold dumbbells once it is steady." },
      { name: "Leg Extension", sets: 2, reps: "12" },
      { name: "Side Plank", sets: 2, reps: "20 sec each side" },
    ],
  },
];

export const ACCOUNT_PROGRAMS: AccountProgram[] = [
  {
    ownerEmailSha256: "0ba3b2e4b586669eaa691dabd496bed606e6da96916cd3688fa9e2bcb3163f01",
    name: "Taylor's Workout",
    renamedFrom: "Beginner 5-Day",
    description:
      "Five days a week for two weeks. Monday and Thursday upper body, Tuesday and Friday lower body, Wednesday accessories. Rest 60 to 90 seconds between sets. In week 2, add a little weight wherever every set of week 1 felt easy.",
    weeks: 2,
    days: BEGINNER_FIVE_DAY,
  },
];

export type AccountProgramSeedResult = {
  created: { ownerId: number; name: string }[];
  renamed: { ownerId: number; from: string; to: string }[];
  skippedExisting: number;
  accountsNotFound: number;
  missingExercises: string[];
  /** A create the server refused. Reported, never thrown: a seed that throws fails the deploy. */
  failed: string[];
};

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export async function seedAccountPrograms(
  libraryOwnerId: number,
  list: AccountProgram[] = ACCOUNT_PROGRAMS,
): Promise<AccountProgramSeedResult> {
  const result: AccountProgramSeedResult = { created: [], renamed: [], skippedExisting: 0, accountsNotFound: 0, missingExercises: [], failed: [] };
  if (list.length === 0) return result;
  const visible = await db
    .select({ id: exercises.id, name: exercises.name })
    .from(exercises)
    .where(and(eq(exercises.coachId, libraryOwnerId), isNull(exercises.retiredAt)));
  const idByName = new Map(visible.map((e) => [e.name, e.id]));
  const accounts = await db.select({ id: users.id, email: users.email }).from(users);
  const idByEmailHash = new Map(accounts.map((a) => [sha256(a.email.trim().toLowerCase()), a.id]));

  for (const program of list) {
    const ownerId = idByEmailHash.get(program.ownerEmailSha256);
    if (ownerId === undefined) {
      result.accountsNotFound += 1;
      continue;
    }
    const owned = await db
      .select({ id: programs.id })
      .from(programs)
      .where(and(eq(programs.coachId, ownerId), eq(programs.name, program.name)));
    if (owned.length > 0) {
      result.skippedExisting += 1;
      continue;
    }
    if (program.renamedFrom) {
      const earlier = await db
        .update(programs)
        .set({ name: program.name })
        .where(and(eq(programs.coachId, ownerId), eq(programs.name, program.renamedFrom)))
        .returning({ id: programs.id });
      if (earlier.length > 0) {
        result.renamed.push({ ownerId, from: program.renamedFrom, to: program.name });
        continue;
      }
    }
    const days = program.days.map((day, dayIndex) => {
      const found = day.exercises.filter((ex) => idByName.has(ex.name));
      result.missingExercises.push(...day.exercises.filter((ex) => !idByName.has(ex.name)).map((ex) => ex.name));
      return {
        dayNumber: dayIndex + 1,
        title: day.title,
        isRestDay: false,
        exercises: found.map((ex, orderIndex) => ({
          exerciseId: idByName.get(ex.name)!,
          orderIndex,
          sets: ex.sets,
          reps: ex.reps,
          notes: ex.notes ?? null,
        })),
      };
    });
    const structure: ProgramStructureInput = {
      name: program.name,
      description: program.description,
      blocks: [],
      weeks: Array.from({ length: program.weeks }, (_, weekIndex) => ({
        weekNumber: weekIndex + 1,
        name: `Week ${weekIndex + 1}`,
        days,
      })),
    };
    try {
      await storage.createProgramWithStructure(ownerId, structure);
      result.created.push({ ownerId, name: program.name });
    } catch (err) {
      result.failed.push(`${program.name} for user ${ownerId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  result.missingExercises = Array.from(new Set(result.missingExercises));
  return result;
}
