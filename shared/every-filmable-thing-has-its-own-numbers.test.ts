// ALL 267 FILMABLE THINGS RESOLVE THEIR OWN RECORD: 67 exercises and 200 skill drills.
//
// It was 269 (54 + 215) until 2026-11-22, when the library review hid Standing Long Jump (merged into
// Broad Jump) and 24 filmable skill drills (merged or retired), and added 9 filmable drills (sprint
// starts, sprint mechanics, landing and cutting). Hidden drills free their records.
//
// It was 216 drills until 2026-10-07, when a scan of the library found "Overload/Underload Bat
// Drill" and "Bat Speed Overload/Underload Rounds" were one drill written twice -- and BOTH were
// filmable (skillType Hitting is Mechanics-eligible), so one movement held two of these records.
// That is the exact failure this file exists to prevent, arriving from the other direction:
// calibrate the bat swing on one identity and the other silently keeps the old numbers, and an
// athlete who logs both has their history split across two names for the same swing. Scott:
// "Call it overload/underload". See server/merge-duplicate-exercises.ts.
//
// THIS COUNT GOING DOWN IS NOT ALWAYS GOOD NEWS. It should only ever move when somebody meant it
// to -- a merge like that one, or a lift added to CANONICAL_VIDEO_ELIGIBLE_NAMES. A silent drop
// is a filmable thing that lost its record and is now falling back to shared numbers.
//
// Scott, 2026-10-06: "give each 54 exercises, and while you're at it all of the speed/agility,
// and skills that can be filmed too, I don't know that number, but every single thing that can
// be filmed needs its own system."
//
// The number he did not know is 216, and it is not a hand-written list either: skill drills are
// eligible by skillType (plus twelve named footwork drills), which is how server/seed.ts decides
// it, so this test reads the eligibility rule out of the seed rather than restating it. A drill
// added to an eligible skillType is filmable the day it is seeded and is covered here the same
// day, with nothing to remember.
//
// What this asserts is coverage and separateness, never a value: every filmable identity gets a
// record of its own, no two share one, and nothing resolves to the frozen shared template.
import fs from "node:fs";
import path from "path";

import { describe, expect, it } from "vitest";

import { romBucketForExercise } from "../client/src/lib/exercise-camera-profile";
import {
  SHARED_CAMERA_TUNABLES,
  cameraTunablesFor,
  type FilmingTracker,
} from "./camera-tunables-by-lift";
import { HIDDEN_SKILL_DRILL_NAMES } from "./library-review-2026-11-22";
import { LIBRARY_REVIEW_SKILL_DRILLS } from "../server/seed-data/library-review-2026-11-22";

const SEED = path.resolve(__dirname, "../server/seed.ts");
const src = fs.readFileSync(SEED, "utf8");

function namesInSet(marker: string): string[] {
  const start = src.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  return Array.from(src.slice(start, src.indexOf("])", start)).matchAll(/"([^"]+)"/g), (m) => m[1]);
}

function filmableExercises(): string[] {
  return namesInSet("CANONICAL_VIDEO_ELIGIBLE_NAMES = new Set([");
}

function filmableDrills(): { name: string; skillType: string }[] {
  const mechanics = new Set(namesInSet("MECHANICS_ELIGIBLE_SKILL_TYPES = new Set(["));
  const sprint = new Set(namesInSet("SPRINT_TIMING_ELIGIBLE_SKILL_TYPES = new Set(["));
  const footwork = new Set(namesInSet("SPRINT_TIMING_ELIGIBLE_FOOTWORK_NAMES = new Set(["));
  const isEligible = (name: string, type: string) =>
    mechanics.has(type) || sprint.has(type) || (type === "Footwork" && footwork.has(name));
  const out: { name: string; skillType: string }[] = [];
  for (const m of src.matchAll(/name:\s*"([^"]+)"/g)) {
    const window = src.slice(m.index! + m[0].length, m.index! + m[0].length + 500);
    const type = /skillType:\s*"([^"]+)"/.exec(window)?.[1];
    if (!type) continue;
    // A drill the 2026-11-22 library review hid is no longer filmed; its record is freed.
    if (HIDDEN_SKILL_DRILL_NAMES.has(m[1])) continue;
    if (isEligible(m[1], type)) out.push({ name: m[1], skillType: type });
  }
  // The review's additions live in their own seed-data module, read by the same rule.
  for (const d of LIBRARY_REVIEW_SKILL_DRILLS) {
    if (isEligible(d.name, d.skillType)) out.push({ name: d.name, skillType: d.skillType });
  }
  return out;
}

const JUMPS = new Set([
  "Box Jump",
  "Broad Jump",
  "Depth Jump",
  "Countermovement Jump",
  "Squat Jump",
  "Tuck Jump",
  "Lateral Bound",
]);

// Filmed by the med ball tracker (added 2026-12-22): release speed of a thrown ball, no bar path.
const MED_BALLS = new Set([
  "Med Ball Chest Pass",
  "Med Ball Overhead Throw",
  "Medicine Ball Rotational Throw",
  "Medicine Ball Scoop Toss",
  "Rotational Med Ball Scoop Throw",
  "Med Ball Kneeling Chest Pass",
  "Med Ball Running Chest Pass",
  "Med Ball Kneeling Overhead Throw",
  "Med Ball Kneeling Overhead Mini Throws to Wall",
  "Med Ball Approach Overhead Throw",
  "Med Ball Drop to Overhead Throw",
  "Med Ball High Drop to Overhead Throw",
  "Med Ball Altitude Drop to Overhead Throw",
  "Med Ball Partner High Drop to Overhead Throw",
]);

describe("every filmable thing has its own numbers", () => {
  const exercises = filmableExercises();
  const drills = filmableDrills();

  it("counts 67 exercises and 200 drills", () => {
    // Pinned so a change to either eligibility rule is a decision somebody made on purpose --
    // video storage is the whole reason the lists are short (see videoEligible's own comment).
    expect(exercises.length).toBe(67);
    expect(drills.length).toBe(200);
  });

  it("covers the speed and agility work Scott named", () => {
    // "if we're testing let's say a 40 yard dash" -- the sprint-timed drills are the Agility and
    // Starts skillTypes plus the timed footwork ladder drills.
    const types = new Set(drills.map((d) => d.skillType));
    expect(types).toContain("Agility");
    expect(types).toContain("Starts");
    expect(types).toContain("Sprint Mechanics");
    expect(drills.some((d) => d.name.startsWith("Ladder Drill"))).toBe(true);
  });

  it("gives all 267 of them their own record, and no two the same one", () => {
    const seen = new Set<object>();
    // A drill's tracker is sprint-timed for Agility/Starts/Footwork and mechanics for the rest
    // -- the same split server/seed.ts's eligibility rule makes.
    const SPRINT_TIMED = new Set(["Agility", "Starts", "Footwork"]);
    const identities: { name: string; bucket: string | null; tracker: FilmingTracker }[] = [
      ...exercises.map((name) => ({
        name,
        bucket: romBucketForExercise(name),
        tracker: (JUMPS.has(name) ? "jump" : MED_BALLS.has(name) ? "med_ball" : "bar") as FilmingTracker,
      })),
      ...drills.map((d) => ({
        name: d.name,
        bucket: null,
        tracker: (SPRINT_TIMED.has(d.skillType) ? "sprint" : "mechanics") as FilmingTracker,
      })),
    ];
    expect(identities.length).toBe(267);
    for (const { name, bucket, tracker } of identities) {
      const resolved = cameraTunablesFor(name, bucket, tracker);
      expect(resolved.tracker).toBe(tracker);
      expect(resolved.identity).toBe(name);
      // Not the frozen template: a record that WAS the template would make every lift share one.
      expect(resolved.values).not.toBe(SHARED_CAMERA_TUNABLES);
      expect(seen.has(resolved.values)).toBe(false);
      seen.add(resolved.values);
      // Every field present, so nothing reads undefined and silently becomes NaN downstream.
      for (const key of Object.keys(SHARED_CAMERA_TUNABLES)) {
        expect(Number.isFinite((resolved.values as Record<string, number>)[key])).toBe(true);
      }
    }
    expect(seen.size).toBe(267);
  });

  it("writing on any one of the 267 leaves the other 266 alone", () => {
    const all = [...exercises, ...drills.map((d) => d.name)];
    const before = all.map((name) => ({ ...cameraTunablesFor(name, romBucketForExercise(name)).values }));
    // Scribble on one drill's record the way a fitted calibration eventually will.
    const victim = cameraTunablesFor(all[100], null);
    victim.values.driveOnsetFraction = 0.99;
    victim.values.maxCountTrimPerEdge = 99;
    const after = all.map((name) => ({ ...cameraTunablesFor(name, romBucketForExercise(name)).values }));
    expect(after).toEqual(before);
  });
});
