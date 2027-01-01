/**
 * A PROGRAM'S LEVEL AND WHERE A PERSON STARTS (2027-01-01). The names are read off the real
 * program files, so a renamed program fails here instead of leaving "Start here" empty.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_PICKER_CHOICES as BASE, PICKER_LEVELS } from "./workout-picker";
import { FIRST_PROGRAM, nextProgramAfter, programLevelOf, startHerePrograms } from "./program-level";

const DIR = join(__dirname, "..", "server", "seed-data", "season-programs");
const NAMES: string[] = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .flatMap((f) => {
    const data = JSON.parse(readFileSync(join(DIR, f), "utf8"));
    const list = Array.isArray(data) ? data : data.programs;
    return list.map((p: { name: string }) => p.name);
  });
const LISTED = NAMES.map((name, at) => ({ id: at + 1, name, isForgeOfficial: true }));
const [BEGINNER, INTERMEDIATE, ADVANCED] = PICKER_LEVELS.map((l) => l.id);
const THREE = PICKER_LEVELS.length;

describe("a program's level and where a person starts", () => {
  it("reads the level a program's name states", () => {
    expect(programLevelOf("Build Muscle (Beginner)")).toBe(BEGINNER);
    expect(programLevelOf("Upper Body (Advanced, 45 min)")).toBe(ADVANCED);
    expect(programLevelOf("Soccer Off-Season")).toBeNull();
    expect(NAMES.filter((n) => programLevelOf(n) !== null).length).toBeGreaterThan(NAMES.length / THREE);
  });

  it("starts a beginner with a barbell on the first program, then their goal", () => {
    const picks = startHerePrograms(LISTED, { ...BASE, level: BEGINNER, goal: "muscle" }).map((p) => p.name);
    expect(picks[0]).toBe(FIRST_PROGRAM);
    expect(picks[1]).toBe("Build Muscle (Beginner)");
    expect(picks).toHaveLength(THREE);
  });

  it("names programs at the person's own level and never another", () => {
    PICKER_LEVELS.forEach((l) => {
      const picks = startHerePrograms(LISTED, { ...BASE, level: l.id });
      expect(picks.length).toBe(THREE);
      picks.forEach((p) => expect(programLevelOf(p.name)).toBe(l.id));
    });
    expect(startHerePrograms(LISTED, { ...BASE, level: INTERMEDIATE, goal: "strength" })[0].name).toBe("Get Stronger (Intermediate)");
  });

  it("starts somebody with no barbell on the program for the equipment they have", () => {
    expect(startHerePrograms(LISTED, { ...BASE, level: BEGINNER, equip: ["dumbbell", "bodyweight"] })[0].name).toBe("Dumbbell Only Program (Beginner)");
    expect(startHerePrograms(LISTED, { ...BASE, level: ADVANCED, equip: ["bodyweight"] })[0].name).toBe("Bodyweight Only Program (Advanced)");
  });

  it("names nothing the list does not hold, and never a program a person wrote", () => {
    expect(startHerePrograms([], BASE)).toEqual([]);
    expect(startHerePrograms([{ id: 1, name: FIRST_PROGRAM, isForgeOfficial: false }], { ...BASE, level: BEGINNER })).toEqual([]);
  });

  it("names what to follow a program with: the next level, or full-body work after the first program", () => {
    expect(nextProgramAfter(FIRST_PROGRAM, LISTED)?.name).toBe("Full Body, 3 Days a Week (Beginner)");
    expect(nextProgramAfter("Build Muscle (Beginner)", LISTED)?.name).toBe("Build Muscle (Intermediate)");
    expect(nextProgramAfter("Build Muscle (Advanced)", LISTED)?.name).toBe("Get Stronger (Advanced)");
    expect(nextProgramAfter("Get Stronger (Advanced)", LISTED)?.name).toBe("Build Muscle (Advanced)");
    expect(nextProgramAfter("Soccer Off-Season", LISTED)).toBeNull();
    expect(nextProgramAfter("Build Muscle (Beginner)", [])).toBeNull();
  });
});

