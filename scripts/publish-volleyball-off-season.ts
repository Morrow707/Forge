/* One-off: put Scott's 3-day volleyball off-season program into ONE coach's own library.
 *
 *   npx tsx scripts/publish-volleyball-off-season.ts <coach email>
 *
 * The email is an argument on purpose: this repository is public and no account's address is
 * written into it. The program (scripts/programs/volleyball-off-season.json, exercises by name)
 * is saved through storage.createProgramWithStructure, the same call POST /api/coach/programs
 * makes, under that coach's id, so programIsVisibleTo keeps it to that coach's staff, exactly
 * like a program the coach built by hand. Nothing else is touched.
 *
 * Safe to run twice: a coach who already has a program of this name gets nothing new, and each
 * move the library lacks is created as the coach's own exercise only once. Exercises are found
 * by EXACT name among the visible Forge library; a missing name stops the run before anything
 * is written.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, isNull, or, inArray } from "drizzle-orm";
import { db } from "../server/db";
import { exercises, programs } from "@shared/schema";
import { storage } from "../server/storage";

type OwnExercise = { name: string; muscleGroup: string; equipment: string; usesBodyweight: boolean; usesBand: boolean };
type DayExercise = { name: string; sets: number; reps: string; group: string; notes: string | null; restSeconds: number | null };
type WarmupItem = { name: string; sets?: number; reps?: string; durationSeconds?: number; note?: string };
type Day = { dayNumber: number; title: string; warmup?: { note: string; items: WarmupItem[] }; exercises: DayExercise[] };
type ProgramFile = { name: string; description: string; sport: string; seasonPhase: string; ownExercises: OwnExercise[]; days: Day[] };

const PROGRAM: ProgramFile = JSON.parse(
  readFileSync(join(process.cwd(), "scripts/programs/volleyball-off-season.json"), "utf8"),
);

const namesUsed = (days: Day[]): string[] => [
  ...new Set(days.flatMap((d) => [...d.exercises.map((e) => e.name), ...(d.warmup?.items ?? []).map((w) => w.name)])),
];

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Usage: npx tsx scripts/publish-volleyball-off-season.ts <coach email>");
  const coach = await storage.getUserByEmail(email);
  if (!coach) throw new Error("No account with that email.");
  if (coach.role !== "coach") throw new Error(`That account is a ${coach.role}, not a coach.`);

  const existing = await db.query.programs.findFirst({
    where: and(eq(programs.coachId, coach.id), eq(programs.name, PROGRAM.name)),
  });
  if (existing) {
    console.log(`Coach ${coach.id} already has "${PROGRAM.name}" (program ${existing.id}); nothing written.`);
    return;
  }

  const names = namesUsed(PROGRAM.days);
  const own = new Set(PROGRAM.ownExercises.map((o) => o.name));
  const rows = await db
    .select({ id: exercises.id, name: exercises.name, coachId: exercises.coachId })
    .from(exercises)
    .where(
      and(
        inArray(exercises.name, names),
        isNull(exercises.retiredAt),
        or(eq(exercises.isForgeOfficial, true), eq(exercises.coachId, coach.id)),
      ),
    );
  // Lowest id first, and the coach's own row of a name wins over the library's.
  const idByName = rows
    .sort((a, b) => a.id - b.id)
    .reduce((m, r) => (r.coachId === coach.id || !m.has(r.name) ? m.set(r.name, r.id) : m), new Map<string, number>());
  const missing = names.filter((n) => !own.has(n) && !idByName.has(n));
  if (missing.length) throw new Error(`Not in the Forge library: ${missing.join(", ")}`);

  await PROGRAM.ownExercises
    .filter((o) => !idByName.has(o.name))
    .reduce(async (prev, o) => {
      await prev;
      const row = await storage.createExercise(coach.id, {
        name: o.name,
        category: "accessory",
        muscleGroup: o.muscleGroup,
        equipment: o.equipment,
        instructions: null,
        usesWeight: false,
        usesBodyweight: o.usesBodyweight,
        usesBand: o.usesBand,
        videoEligible: false,
      });
      idByName.set(o.name, row.id);
      console.log(`Created the coach's own exercise "${o.name}" (${row.id}).`);
    }, Promise.resolve());

  const id = (n: string) => idByName.get(n)!;
  const program = await storage.createProgramWithStructure(coach.id, {
    name: PROGRAM.name,
    description: PROGRAM.description,
    sport: PROGRAM.sport,
    seasonPhase: PROGRAM.seasonPhase,
    blocks: [],
    weeks: [
      {
        weekNumber: 1,
        name: null,
        blockIndex: null,
        days: PROGRAM.days.map((d) => ({
          dayNumber: d.dayNumber,
          title: d.title,
          isRestDay: false,
          warmup: d.warmup
            ? { note: d.warmup.note, items: d.warmup.items.map(({ name, ...o }) => ({ exerciseId: id(name), ...o })) }
            : undefined,
          exercises: d.exercises.map((e, i) => ({
            exerciseId: id(e.name),
            orderIndex: i,
            sets: e.sets,
            reps: e.reps,
            supersetGroup: e.group,
            notes: e.notes,
            restSeconds: e.restSeconds,
            weight: null,
            restAfterGroupOnly: true,
          })),
        })),
      },
    ],
  } as never);
  console.log(`Created "${PROGRAM.name}" (program ${program.id}) in coach ${coach.id}'s own library.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
