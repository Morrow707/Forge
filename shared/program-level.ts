/**
 * A PROGRAM'S LEVEL, AND WHERE A PERSON STARTS (2027-01-01).
 *
 * Scott: "if someone's a beginner how do they know to do beginner workouts?" A Forge program says
 * its level in its name, "Build Muscle (Beginner)" or "Upper Body (Advanced, 45 min)", so the
 * level is read from the name and needs no column. A person's level, goal and equipment are the
 * ones the Workout Picker already keeps for them.
 *
 * startHerePrograms names up to three multi-week programs for that person, from the programs
 * their own list holds. It never names a program the list does not have.
 */
import { PICKER_LEVELS, PICKER_LEVEL_NAME, type PickerChoices, type PickerEquipId, type PickerGoalId, type PickerLevel } from "./workout-picker";

/** The level a program's name states, or null when it states none. */
export function programLevelOf(name: string): PickerLevel | null {
  const lower = name.toLowerCase();
  return PICKER_LEVELS.find((l) => lower.includes(`(${l.label.toLowerCase()}`))?.id ?? null;
}

/** The program for somebody who has never followed one. It has one level. */
export const FIRST_PROGRAM = "First 8 Weeks (Beginner)";
const FIRST_LEVEL = PICKER_LEVELS[0].id;

/** With no barbell, the first kit on this list the person has decides the program. */
const KIT_PROGRAMS: { kit: PickerEquipId; program: string }[] = [
  { kit: "dumbbell", program: "Dumbbell Only Program" },
  { kit: "kettlebell", program: "Kettlebell Only Program" },
  { kit: "bands", program: "Bands Only Program" },
];
const NO_KIT_PROGRAM = "Bodyweight Only Program";

const GOAL_PROGRAMS: Record<PickerGoalId, string> = {
  balanced: "Full Body, 3 Days a Week",
  strength: "Get Stronger",
  muscle: "Build Muscle",
  conditioning: "30-Day Challenge",
};
const FILLERS = ["Full Body, 3 Days a Week", "Upper and Lower, 4 Days a Week", "Build Muscle", "Get Stronger"];
const MOST_SHOWN = 3;

type Listed = { id: number; name: string; isForgeOfficial?: boolean };

/** Up to three programs to start with, best first, from the programs the person's list holds. */
export function startHerePrograms<P extends Listed>(programs: P[], choices: Pick<PickerChoices, "level" | "goal" | "equip">): P[] {
  const byName = new Map(programs.filter((p) => p.isForgeOfficial !== false).map((p) => [p.name, p]));
  const atLevel = (base: string) => `${base} (${PICKER_LEVEL_NAME[choices.level]})`;
  const hasBarbell = choices.equip.includes("barbell");
  const kit = KIT_PROGRAMS.find((k) => choices.equip.includes(k.kit))?.program ?? NO_KIT_PROGRAM;
  const wanted = [
    ...(choices.level === FIRST_LEVEL && hasBarbell ? [FIRST_PROGRAM] : []),
    ...(hasBarbell ? [] : [atLevel(kit)]),
    ...(hasBarbell ? [atLevel(GOAL_PROGRAMS[choices.goal])] : []),
    ...(hasBarbell ? FILLERS.map(atLevel) : [atLevel(NO_KIT_PROGRAM)]),
  ];
  const found = Array.from(new Set(wanted)).map((name) => byName.get(name)).filter((p): p is P => p !== undefined);
  return found.slice(0, MOST_SHOWN);
}

const AFTER_THE_TOP = ["Get Stronger", "Build Muscle"];

/** What to follow a finished program with: the first program leads to full-body training, a
 * program with a level leads to the same program one level up, and the top level leads to a
 * different program at that level. Null when the list holds none of those. */
export function nextProgramAfter<P extends Listed>(name: string, programs: P[]): P | null {
  const byName = new Map(programs.filter((p) => p.isForgeOfficial !== false).map((p) => [p.name, p]));
  const level = programLevelOf(name);
  if (name === FIRST_PROGRAM) return byName.get(`Full Body, 3 Days a Week (${PICKER_LEVEL_NAME[FIRST_LEVEL]})`) ?? null;
  if (level === null) return null;
  const label = `(${PICKER_LEVEL_NAME[level]}`;
  const base = name.slice(0, name.indexOf(label)).trim();
  const rest = name.slice(name.indexOf(label) + label.length);
  const up = PICKER_LEVELS[PICKER_LEVELS.findIndex((l) => l.id === level) + 1];
  if (up) return byName.get(`${base} (${up.label}${rest}`) ?? null;
  const other = AFTER_THE_TOP.find((b) => b !== base);
  return (other && byName.get(`${other} (${PICKER_LEVEL_NAME[level]})`)) || null;
}
