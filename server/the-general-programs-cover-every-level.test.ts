/**
 * THE GENERAL WORKOUTS COME IN EVERY LEVEL AND EVERY LENGTH (2026-12-31).
 *
 * Scott: "beginner intermediate and advanced for all of them, so for example db workout (beginner)
 * db workout (intermediate) db workout (advanced)" and "upper body (20 minutes) upper body 45
 * minutes, upper body 60 minutes". The three files are written by
 * scripts/generate-general-programs.mjs; this reads what is committed.
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SEASON_PROGRAMS_DIR, readSeasonProgramFile } from "./season-program-files";

const FILES = ["group-k-single-days.json", "group-l-equipment-days.json", "group-m-programs.json"];
const PROGRAMS = FILES.flatMap((f) => readSeasonProgramFile(join(SEASON_PROGRAMS_DIR, f)).programs);
const NAMES = new Set(PROGRAMS.map((p) => p.name));
const LEVELS = ["Beginner", "Intermediate", "Advanced"];
const MINUTES = ["20", "45", "60"];
const AREAS = ["Full Body", "Upper Body", "Lower Body", "Leg Day", "Chest Day", "Back Day", "Shoulder Day", "Arm Day", "Core Day", "Glute Day", "Push Day", "Pull Day", "Accessory Day"];
const KITS = ["Dumbbell Only", "Barbell Only", "Kettlebell Only", "Bodyweight Only", "Bands Only"];
const KIT_AREAS = ["Full Body", "Upper Body", "Lower Body"];
const LEVELLED = ["Snatch Day", "Clean and Jerk Day", "Jump Day", "Speed and Agility Day", "Olympic Weightlifting", "Powerlifting", "Build Muscle", "Get Stronger", "30-Day Challenge"];

const everyLevelAndLength = (prefixes: string[]) =>
  prefixes.flatMap((prefix) => LEVELS.flatMap((level) => MINUTES.map((min) => `${prefix} (${level}, ${min} min)`)));

describe("the general workouts", () => {
  it("have every body-area day in three levels and three lengths", () => {
    expect(everyLevelAndLength(AREAS).filter((n) => !NAMES.has(n))).toEqual([]);
  });

  it("have every one-piece-of-equipment workout in three levels and three lengths", () => {
    const wanted = everyLevelAndLength(KITS.flatMap((kit) => KIT_AREAS.map((area) => `${kit} ${area}`)));
    expect(wanted.filter((n) => !NAMES.has(n))).toEqual([]);
  });

  it("have the Olympic lifts, the strength programs and the other days at all three levels", () => {
    const wanted = LEVELLED.flatMap((name) => LEVELS.map((level) => `${name} (${level})`));
    expect(wanted.filter((n) => !NAMES.has(n))).toEqual([]);
  });

  it("never pair the last exercise of a day with one that is not there, and never repeat a lift in a day", () => {
    const days = PROGRAMS.flatMap((p) => (p.blocks ?? []).flatMap((b) => b.days.map((d) => ({ program: p.name, day: d }))));
    const broken = days.filter(({ day }) => {
      const list = day.exercises ?? [];
      const names = list.map((e) => e.exercise);
      return (list.at(-1)?.supersetWithNext ?? false) || new Set(names).size !== names.length;
    });
    expect(broken.map((b) => `${b.program}: ${b.day.title}`)).toEqual([]);
  });

  it("are what the generator writes today, so a change to the rules is never left unwritten", () => {
    const before = FILES.map((f) => readFileSync(join(SEASON_PROGRAMS_DIR, f), "utf8"));
    execFileSync("node", [join(import.meta.dirname, "..", "scripts", "generate-general-programs.mjs")], { stdio: "pipe" });
    const after = FILES.map((f) => readFileSync(join(SEASON_PROGRAMS_DIR, f), "utf8"));
    expect(after).toEqual(before);
  });
});
