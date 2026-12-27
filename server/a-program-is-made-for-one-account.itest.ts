/**
 * A program written for one named account lands on that account and nobody else's, once.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { programDays, programExercises, programs, programWeeks } from "@shared/schema";
import { db, makeAthlete, makeCoach, makeExercise, resetDatabase } from "./test-support/fixtures";
import { ACCOUNT_PROGRAMS, seedAccountPrograms, type AccountProgram } from "./seed-account-programs";

const hash = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

describe("a program written for one named account", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  async function libraryWith(names: string[]) {
    const owner = await makeCoach({ role: "admin" });
    for (const name of names) await makeExercise(owner.id, { name });
    return owner;
  }

  const entryFor = (email: string): AccountProgram => ({ ...ACCOUNT_PROGRAMS[0]!, ownerEmailSha256: hash(email) });

  it("is created on that account with five days in each of two weeks, and only once", async () => {
    const names = Array.from(new Set(ACCOUNT_PROGRAMS[0]!.days.flatMap((d) => d.exercises.map((e) => e.name))));
    const owner = await libraryWith(names);
    const person = await makeAthlete();
    const other = await makeAthlete();

    const first = await seedAccountPrograms(owner.id, [entryFor(person.email.toUpperCase())]);
    expect(first.created).toEqual([{ ownerId: person.id, name: "Taylor's Workout" }]);
    expect(first.missingExercises).toEqual([]);

    const mine = await db.select().from(programs).where(eq(programs.coachId, person.id));
    expect(mine).toHaveLength(1);
    expect(await db.select().from(programs).where(eq(programs.coachId, other.id))).toHaveLength(0);

    const weeks = await db.select().from(programWeeks).where(eq(programWeeks.programId, mine[0]!.id));
    expect(weeks).toHaveLength(2);
    for (const week of weeks) {
      const days = await db.select().from(programDays).where(eq(programDays.weekId, week.id)).orderBy(programDays.dayNumber);
      expect(days).toHaveLength(5);
      expect(days[2]!.title).toContain("Accessory");
      for (const day of days) {
        const rows = await db.select().from(programExercises).where(eq(programExercises.dayId, day.id));
        expect(rows.length).toBeGreaterThanOrEqual(5);
      }
    }

    const second = await seedAccountPrograms(owner.id, [entryFor(person.email)]);
    expect(second.created).toEqual([]);
    expect(second.skippedExisting).toBe(1);
    expect(await db.select().from(programs).where(eq(programs.coachId, person.id))).toHaveLength(1);
  });

  it("skips an account that does not exist and reports a name the library lacks", async () => {
    const owner = await libraryWith(["Goblet Squat"]);
    const none = await seedAccountPrograms(owner.id, [entryFor("nobody@example.com")]);
    expect(none.accountsNotFound).toBe(1);
    expect(none.created).toEqual([]);

    const person = await makeAthlete();
    const partial = await seedAccountPrograms(owner.id, [entryFor(person.email)]);
    expect(partial.created).toHaveLength(1);
    expect(partial.missingExercises).toContain("Leg Press");
  });

  it("renames the program made under the earlier name, once, and never makes a second one", async () => {
    const names = Array.from(new Set(ACCOUNT_PROGRAMS[0]!.days.flatMap((d) => d.exercises.map((e) => e.name))));
    const owner = await libraryWith(names);
    const person = await makeAthlete();
    const earlier: AccountProgram = { ...entryFor(person.email), name: "Beginner 5-Day", renamedFrom: undefined };
    await seedAccountPrograms(owner.id, [earlier]);

    const renamed = await seedAccountPrograms(owner.id, [entryFor(person.email)]);
    expect(renamed.renamed).toEqual([{ ownerId: person.id, from: "Beginner 5-Day", to: "Taylor's Workout" }]);
    expect(renamed.created).toEqual([]);
    const mine = await db.select().from(programs).where(eq(programs.coachId, person.id));
    expect(mine.map((p) => p.name)).toEqual(["Taylor's Workout"]);

    // She renames it herself; the next deploy leaves it alone and makes nothing new... unless
    // neither name is there any more, in which case it is hers to have deleted or renamed.
    const again = await seedAccountPrograms(owner.id, [entryFor(person.email)]);
    expect(again.renamed).toEqual([]);
    expect(again.skippedExisting).toBe(1);
  });

  it("names every exercise from the seeded library and no address", async () => {
    const fs = await import("node:fs");
    const seed = fs.readFileSync("server/seed.ts", "utf8");
    const hidden = fs.readFileSync("shared/library-review-2026-11-22.ts", "utf8");
    for (const day of ACCOUNT_PROGRAMS[0]!.days) {
      for (const ex of day.exercises) {
        expect(seed, ex.name).toContain(`name: "${ex.name}"`);
        expect(hidden, ex.name).not.toContain(`{ name: "${ex.name}"`);
      }
    }
    expect(fs.readFileSync("server/seed-account-programs.ts", "utf8")).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
  });
});
