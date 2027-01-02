/* eslint-disable ts-patterns/no-magic-numbers -- row counts of the fixtures below */
import { describe, expect, it } from "vitest";
import { programNameFromFile, programPayloadFromImport } from "./imported-program-payload";
import type { BuilderDay, BuilderExercise } from "./program-import-to-builder";
import { programStructureSchema } from "@shared/schema";

const exercise = (id: number, linkedToNext = false): BuilderExercise => ({
  key: `e${id}`,
  exerciseId: id,
  exerciseName: `Lift ${id}`,
  sets: 3,
  reps: "5",
  weight: "",
  restSeconds: "90",
  notes: "",
  linkedToNext,
  restAfterGroupOnly: false,
  trackingLevel: "none",
  videoCheckEnabled: false,
  category: null,
  videoEligible: null,
});

const day = (title: string, exercises: BuilderExercise[]): BuilderDay => ({ key: title, title, isRestDay: exercises.length === 0, exercises, warmup: null });

describe("a reviewed import saved as a new program", () => {
  it("is a payload the program route's own schema accepts, in weeks of seven days", () => {
    const days = Array.from({ length: 9 }, (_, i) => day(`Day ${i + 1}`, [exercise(i + 1)]));
    const payload = programPayloadFromImport("  Fall Block ", days);
    const parsed = programStructureSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    expect(payload.name).toBe("Fall Block");
    expect(payload.weeks.map((w) => w.days.length)).toEqual([7, 2]);
    expect(payload.weeks[1].days[0]).toMatchObject({ dayNumber: 1, title: "Day 8" });
  });

  it("keeps a superset: linked rows share a group and the next row does not", () => {
    const payload = programPayloadFromImport("Supersets", [day("Day 1", [exercise(1, true), exercise(2), exercise(3)])]);
    const [a, b, c] = payload.weeks[0].days[0].exercises;
    expect(a.supersetGroup).not.toBeNull();
    expect(a.supersetGroup).toBe(b.supersetGroup);
    expect(c.supersetGroup).not.toBe(a.supersetGroup);
    expect(a.restSeconds).toBe(90);
  });

  it("names a program after its file when the file named none", () => {
    expect(programNameFromFile("squat block.xlsx")).toBe("squat block");
    expect(programNameFromFile("Week 1.final.pdf")).toBe("Week 1.final");
    expect(programNameFromFile("notes")).toBe("notes");
  });
});
