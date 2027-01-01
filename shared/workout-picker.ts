/**
 * THE WORKOUT PICKER (2026-12-31).
 *
 * Scott: "we add a button that's called the workout picker, you click a few tabs like how long,
 * what equipment do you have, experience level, and have it sort the exercises for them so they
 * can pick, have it generate a basic outline workout that they can drag and drop or pick others".
 *
 * This file is the rules and nothing else: given the exercise library and a person's choices it
 * builds one session (warm-up, main lifts, accessory work, a finisher), and offers what may be
 * swapped in or added. It uses no AI and it never invents an exercise: every pick is a row of the
 * library the person can already see. The page, the AI coach's chat and Hardy all call these same
 * functions, so a workout asked for in a sentence is the workout the page would have built.
 *
 * Every number in here is a starting point chosen by reading the workouts it produced. None is a
 * measurement and none is fitted to anybody.
 */

import RULES from "./workout-picker-rules.json";

export const PICKER_CATEGORIES = ["strength", "accessory", "conditioning", "plyometric", "olympic", "mobility"] as const;
export type PickerCategory = (typeof PICKER_CATEGORIES)[number];

/** One library exercise as the picker needs it. */
export type PickerExercise = {
  id: number;
  name: string;
  cat: PickerCategory;
  /** Main muscle group. */
  m: string;
  /** Equipment, as the library names it. */
  eq: string;
  /** Movement type, as the library names it. */
  mv: string | null;
  uni: boolean;
  /** Forge's original library, as opposed to the wider sheet added later. */
  core: boolean;
  video: string | null;
  /** One of the person's own favorites: picked a little more often. */
  fav?: boolean;
  /** The sports the library tags the exercise with. */
  sp?: string[];
};

export type PickerLevel = 1 | 2 | 3;
export type PreparedExercise = PickerExercise & {
  level: PickerLevel;
  /** Equipment chips the exercise needs. */
  needs: PickerEquipId[];
  /** Needs gear no chip covers (a sled, cones, a trap bar). */
  other: boolean;
  /** The name without its bracketed variation, lower case: one of these per workout. */
  base: string;
  warm: boolean;
  weighted: boolean;
};

export const PICKER_AREAS = [
  { id: "full", label: "Full body" },
  { id: "upper", label: "Upper" },
  { id: "lower", label: "Lower" },
  { id: "legs", label: "Legs" },
  { id: "chest", label: "Chest" },
  { id: "back", label: "Back" },
  { id: "shoulders", label: "Shoulders" },
  { id: "arms", label: "Arms" },
  { id: "core", label: "Core" },
  { id: "glutes", label: "Glutes" },
  { id: "push", label: "Push" },
  { id: "pull", label: "Pull" },
  { id: "oly", label: "Olympic lifting" },
  { id: "conditioning", label: "Conditioning" },
  { id: "mobility", label: "Mobility" },
] as const;
export type PickerAreaId = (typeof PICKER_AREAS)[number]["id"];

export type PickerMinutes = 10 | 20 | 30 | 45 | 60;
export const PICKER_MINUTES = RULES.minutes as PickerMinutes[];

const LEVEL = RULES.level as { beginner: PickerLevel; intermediate: PickerLevel; advanced: PickerLevel };
export const PICKER_LEVELS: { id: PickerLevel; label: string }[] = [
  { id: LEVEL.beginner, label: "Beginner" },
  { id: LEVEL.intermediate, label: "Intermediate" },
  { id: LEVEL.advanced, label: "Advanced" },
];
export const PICKER_LEVEL_NAME = Object.fromEntries(PICKER_LEVELS.map((l) => [l.id, l.label])) as Record<PickerLevel, string>;

/** Each chip and the library equipment values it covers. */
export const PICKER_EQUIPMENT = [
  { id: "barbell", label: "Barbell", covers: ["Barbell", "EZ-Bar", "Plate", "Landmine", "Safety Squat Bar", "Trap Bar"] },
  { id: "dumbbell", label: "Dumbbell", covers: ["Dumbbell"] },
  { id: "kettlebell", label: "Kettlebell", covers: ["Kettlebell"] },
  { id: "bodyweight", label: "Bodyweight", covers: ["Bodyweight"] },
  { id: "bands", label: "Bands", covers: ["Band"] },
  { id: "machines", label: "Machines / cables", covers: ["Machine", "Cable", "Smith Machine", "GHD", "Flywheel", "Ski Erg"] },
  { id: "bench", label: "Bench", covers: ["Bench"] },
  { id: "pullup", label: "Pull-up bar", covers: ["Pull-Up Bar", "Rings", "TRX"] },
  { id: "medball", label: "Medicine ball", covers: ["Medicine Ball", "Stability Ball"] },
  { id: "box", label: "Box", covers: ["Box", "Hurdle"] },
  { id: "sled", label: "Sled", covers: ["Sled"] },
] as const;
export type PickerEquipId = (typeof PICKER_EQUIPMENT)[number]["id"];
export const ALL_PICKER_EQUIPMENT: PickerEquipId[] = PICKER_EQUIPMENT.map((e) => e.id);

export const PICKER_PRESETS: { id: string; label: string; equip: PickerEquipId[] }[] = [
  { id: "gym", label: "Full gym", equip: ALL_PICKER_EQUIPMENT },
  { id: "home", label: "Home dumbbells", equip: ["dumbbell", "bodyweight", "bench"] },
  { id: "none", label: "Nothing", equip: ["bodyweight"] },
  { id: "hotel", label: "Hotel room", equip: ["bodyweight", "bands"] },
  { id: "outdoors", label: "Outdoors", equip: ["bodyweight", "pullup", "box"] },
  { id: "busy", label: "Crowded gym (no barbell)", equip: ALL_PICKER_EQUIPMENT.filter((e) => e !== "barbell") },
];

/** How the lifts are run: one after another, in pairs, or as a circuit. */
export const PICKER_STYLES = [
  { id: "sets", label: "Straight sets" },
  { id: "supersets", label: "Supersets" },
  { id: "circuit", label: "Circuit" },
] as const;
export type PickerStyleId = (typeof PICKER_STYLES)[number]["id"];

/** The whole session, or only its warm-up, or only finishers. */
export const PICKER_PARTS = [
  { id: "all", label: "Whole session" },
  { id: "warm", label: "Warm-up only" },
  { id: "fin", label: "Finisher only" },
] as const;
export type PickerPartId = (typeof PICKER_PARTS)[number]["id"];

export const PICKER_GOALS = [
  { id: "balanced", label: "Balanced" },
  { id: "strength", label: "Strength" },
  { id: "muscle", label: "Muscle" },
  { id: "conditioning", label: "Conditioning" },
] as const;
export type PickerGoalId = (typeof PICKER_GOALS)[number]["id"];

/** Movements a person asks to leave out. The label says what is left out, never that what
 * remains is safe for anything: this is a filter on exercise names, not advice. */
export const PICKER_SKIPS = [
  { id: "knees", label: "No squats, lunges or jumps" },
  { id: "overhead", label: "Nothing overhead" },
  { id: "lowback", label: "No deadlifts or bending over" },
  { id: "jumping", label: "No jumping" },
] as const;
export type PickerSkipId = (typeof PICKER_SKIPS)[number]["id"];

export type PickerChoices = {
  area: PickerAreaId;
  minutes: PickerMinutes;
  equip: PickerEquipId[];
  level: PickerLevel;
  goal: PickerGoalId;
  skip: PickerSkipId[];
  /** Words from exercise names to leave out ("lunge"), from a sentence like "swap the lunges". */
  avoid: string[];
  /** Changes the picks; the same seed and choices give the same workout. */
  seed: number;
  /** One set fewer and no finisher: set from a low morning check-in, or by the person. */
  lighter: boolean;
  /** A lift to build the session around ("squat"): the first main lift whose name has the word. */
  focus?: string;
  /** The person's sport: exercises the library tags with it are picked a little more often. */
  sport?: string;
  style?: PickerStyleId;
  part?: PickerPartId;
  /** Exercises the person never wants picked, by base name. Kept between visits. */
  never?: string[];
};

export const DEFAULT_PICKER_CHOICES: PickerChoices = {
  area: "full",
  minutes: RULES.defaults.minutes as PickerMinutes,
  equip: ALL_PICKER_EQUIPMENT,
  level: 1,
  goal: "balanced",
  skip: [],
  avoid: [],
  seed: 1,
  lighter: false,
};

export type PickerRole = "warm" | "main" | "oly" | "acc" | "fin";
export type PickerSection = "warm" | "main" | "acc" | "fin";
export const PICKER_SECTIONS: { id: PickerSection; label: string }[] = [
  { id: "warm", label: "Warm-up" },
  { id: "main", label: "Main lifts" },
  { id: "acc", label: "Accessory work" },
  { id: "fin", label: "Finisher" },
];
export const sectionOf = (role: PickerRole): PickerSection => (role === "oly" ? "main" : role);

/** A sentence for the reader with its numbers apart, so the page can show it in their language. */
export type PickerNotice = { text: string; vars?: Record<string, string | number> };

export type PickerItem = {
  key: number;
  e: PreparedExercise;
  role: PickerRole;
  /** What the slot is for: "Squat", "Upper pull", "Warm-up". */
  slot: string;
  sets: number;
  reps: string;
  /** Seconds between sets. */
  rest: number;
  notes: string[];
  locked: boolean;
};
export type PickerWorkout = { items: PickerItem[]; notices: PickerNotice[] };

/** What the person did lately, so a pick is not yesterday's lift again. */
export type PickerContext = { recentBases?: ReadonlySet<string> };

type Slot = { label: string; m: readonly string[] | null; mv: readonly string[] | null; iso: boolean; act: boolean };
const slot = (label: string, m: readonly string[] | null, mv: readonly string[] | null = null, opts: { iso?: boolean; act?: boolean } = {}): Slot => ({
  label,
  m,
  mv,
  iso: opts.iso === true,
  act: opts.act === true,
});

const UPPER_MUSCLES = ["Chest", "Shoulders", "Back", "Lats", "Traps", "Biceps", "Triceps", "Forearms"];
const LOWER_MUSCLES = ["Quads", "Hamstrings", "Glutes", "Calves", "Adductors", "Hips", "Hip Flexors"];
const CORE_MUSCLES = ["Core", "Abs", "Obliques", "Lower Back"];
const HOLD = { iso: true };

/** Each body area: its main-lift slots, its accessory slots in order, and what its warm-up prepares. */
const PLAN: Record<PickerAreaId, { main: Slot[]; acc: Slot[]; warm: string[] }> = {
  full: {
    main: [slot("Squat", ["Quads", "Glutes"], ["Squat"]), slot("Upper push", ["Chest", "Shoulders"], ["Push", "Press"])],
    acc: [slot("Upper pull", ["Back", "Lats"], ["Pull"]), slot("Hinge", ["Hamstrings", "Glutes"], ["Hinge"]), slot("Single-leg", ["Quads", "Glutes"], ["Lunge"]), slot("Core", CORE_MUSCLES, null, HOLD), slot("Shoulders", ["Shoulders"], ["Press", "Push", "Pull"]), slot("Arms", ["Biceps", "Triceps"])],
    warm: ["Hip Flexors", "Glutes", "Shoulders", "Ankle", "Hamstrings", "Full Body"],
  },
  upper: {
    main: [slot("Push", ["Chest"], ["Push", "Press"]), slot("Pull", ["Back", "Lats"], ["Pull"])],
    acc: [slot("Shoulder press", ["Shoulders"], ["Press", "Push"]), slot("Pull", ["Lats", "Back"], ["Pull"]), slot("Triceps", ["Triceps"]), slot("Biceps", ["Biceps"]), slot("Rear shoulder", ["Shoulders", "Traps"], ["Pull", "Rotation"]), slot("Core", CORE_MUSCLES, null, HOLD)],
    warm: ["Shoulders", "Back", "Chest", "Lats"],
  },
  lower: {
    main: [slot("Squat", ["Quads"], ["Squat"]), slot("Hinge", ["Hamstrings", "Glutes"], ["Hinge"])],
    acc: [slot("Single-leg", ["Quads", "Glutes"], ["Lunge"]), slot("Glutes", ["Glutes", "Hips"], ["Hinge", "Push", "Lunge"]), slot("Hamstrings", ["Hamstrings"], ["Pull", "Hinge"]), slot("Calves", ["Calves"]), slot("Inner thigh", ["Adductors"], null, HOLD), slot("Core", CORE_MUSCLES, null, HOLD)],
    warm: ["Hip Flexors", "Glutes", "Ankle", "Adductors", "Hamstrings", "Quads"],
  },
  legs: {
    main: [slot("Squat", ["Quads"], ["Squat"]), slot("Hinge", ["Hamstrings"], ["Hinge"])],
    acc: [slot("Single-leg", ["Quads"], ["Lunge"]), slot("Hamstrings", ["Hamstrings"], ["Pull", "Hinge"]), slot("Quads", ["Quads"], ["Push", "Press", "Squat"]), slot("Calves", ["Calves"]), slot("Inner thigh", ["Adductors"], null, HOLD)],
    warm: ["Hip Flexors", "Ankle", "Quads", "Hamstrings", "Adductors", "Glutes"],
  },
  chest: {
    main: [slot("Press", ["Chest"], ["Push", "Press"]), slot("Second press", ["Chest"], ["Push", "Press"])],
    acc: [slot("Chest", ["Chest"]), slot("Triceps", ["Triceps"]), slot("Chest", ["Chest"]), slot("Shoulders", ["Shoulders"], ["Press", "Push"]), slot("Triceps", ["Triceps"])],
    warm: ["Shoulders", "Chest", "Back"],
  },
  back: {
    main: [slot("Row or pull", ["Back", "Lats"], ["Pull"]), slot("Second pull", ["Lats", "Back"], ["Pull", "Hinge"])],
    acc: [slot("Lats", ["Lats", "Back"], ["Pull"]), slot("Row", ["Back"], ["Pull"]), slot("Biceps", ["Biceps"]), slot("Upper back", ["Traps", "Shoulders"], ["Pull", "Rotation"]), slot("Lower back", ["Lower Back"], null, HOLD), slot("Grip", ["Forearms"], null, HOLD)],
    warm: ["Back", "Shoulders", "Lats", "Lower Back"],
  },
  shoulders: {
    main: [slot("Overhead press", ["Shoulders"], ["Press"]), slot("Second press", ["Shoulders"], ["Press", "Push"])],
    acc: [slot("Shoulders", ["Shoulders"], ["Pull", "Push", "Rotation"]), slot("Shoulders", ["Shoulders"]), slot("Upper back", ["Traps", "Back"], ["Pull"]), slot("Triceps", ["Triceps"]), slot("Shoulders", ["Shoulders"], null, HOLD)],
    warm: ["Shoulders", "Back", "Traps"],
  },
  arms: {
    main: [slot("Triceps", ["Triceps"], ["Push", "Press"]), slot("Biceps", ["Biceps"], ["Pull"])],
    acc: [slot("Triceps", ["Triceps"]), slot("Biceps", ["Biceps"]), slot("Forearms", ["Forearms"], null, HOLD), slot("Triceps", ["Triceps"]), slot("Biceps", ["Biceps"])],
    warm: ["Shoulders", "Forearms", "Back"],
  },
  core: {
    main: [slot("Trunk", ["Core", "Abs"], null, HOLD), slot("Rotation", ["Obliques"], null, HOLD)],
    acc: [slot("Abs", ["Abs"], null, HOLD), slot("Brace", ["Core"], null, HOLD), slot("Side", ["Obliques"], null, HOLD), slot("Lower back", ["Lower Back"], null, HOLD), slot("Carry", ["Core", "Forearms"], ["Carry"])],
    warm: ["Hip Flexors", "Lower Back", "Core", "Glutes"],
  },
  glutes: {
    main: [slot("Hinge or thrust", ["Glutes"], ["Hinge"]), slot("Squat or lunge", ["Glutes", "Quads"], ["Lunge", "Squat"])],
    acc: [slot("Glutes", ["Glutes", "Hips"], null, { act: true }), slot("Hamstrings", ["Hamstrings"], ["Hinge", "Pull"]), slot("Single-leg", ["Glutes"], ["Lunge"]), slot("Inner thigh", ["Adductors"], null, HOLD), slot("Glutes", ["Glutes"], null, { iso: true, act: true })],
    warm: ["Glutes", "Hip Flexors", "Adductors", "Hamstrings"],
  },
  push: {
    main: [slot("Chest press", ["Chest"], ["Push", "Press"]), slot("Overhead press", ["Shoulders"], ["Press"])],
    acc: [slot("Chest", ["Chest"]), slot("Triceps", ["Triceps"]), slot("Shoulders", ["Shoulders"], ["Push", "Press"]), slot("Triceps", ["Triceps"]), slot("Chest", ["Chest"])],
    warm: ["Shoulders", "Chest", "Back"],
  },
  pull: {
    main: [slot("Row", ["Back"], ["Pull"]), slot("Pull-down or pull-up", ["Lats"], ["Pull"])],
    acc: [slot("Back", ["Back", "Lats"], ["Pull"]), slot("Biceps", ["Biceps"]), slot("Rear shoulder", ["Shoulders", "Traps"], ["Pull", "Rotation"]), slot("Grip", ["Forearms"], null, HOLD), slot("Biceps", ["Biceps"])],
    warm: ["Back", "Shoulders", "Lats"],
  },
  oly: {
    main: [slot("Olympic lift", null), slot("Second Olympic lift", null)],
    acc: [slot("Squat", ["Quads"], ["Squat"]), slot("Pull strength", ["Hamstrings", "Back"], ["Hinge", "Pull"]), slot("Overhead", ["Shoulders"], ["Press"]), slot("Core", CORE_MUSCLES, null, HOLD), slot("Upper back", ["Back", "Lats"], ["Pull"])],
    warm: ["Hip Flexors", "Shoulders", "Ankle", "Glutes", "Back"],
  },
  // No lifts: a conditioning session is finishers in a row and a mobility session is warm-up drills.
  conditioning: { main: [], acc: [], warm: ["Full Body", "Hip Flexors", "Ankle"] },
  mobility: { main: [], acc: [], warm: ["Hip Flexors", "Shoulders", "Hamstrings", "Ankle", "Glutes", "Upper Back", "Hips", "Adductors", "Chest", "Calves", "Full Body", "Lats", "Quads", "Lower Back", "Neck", "Wrists"] },
};

/** How many of each a session of that length starts with, before it is trimmed or grown to time. */
const SHAPE = RULES.shape as Record<string, { warm: number; main: number; acc: number; fin: number }>;

/* ------------------------------------------------------------------ reading the library */

/* The name patterns live in workout-picker-rules.json beside the numbers, each under the name it
 * has here. They are read without regard to capitals. */
const IGNORE_CASE = "i";
const EVERY_MATCH = "gi";
// Compiles one of the rules file's word patterns, ignoring capitals. With the source
// "pull-up|chin-up" it matches "Weighted Pull-Up" and rejects "Push-Up".
// https://regex101.com/?regex=pull-up%7Cchin-up&flags=i&testString=Weighted%20Pull-Up%0APush-Up
export const namePattern = (source: string) => new RegExp(source, IGNORE_CASE);
const pattern = namePattern;
// Every place a rules-file pattern matches in a sentence, ignoring capitals. With the source
// "no ([a-z]+)" and "no barbell, no bench" it finds "no barbell" and "no bench"; "barbell only"
// has no match.
// https://regex101.com/?regex=no%20(%5Ba-z%5D%2B)&flags=gi&testString=no%20barbell%2C%20no%20bench%0Abarbell%20only
export const everyMatchOf = (source: string, text: string): RegExpMatchArray[] => Array.from(text.matchAll(new RegExp(source, EVERY_MATCH)));
const PATTERNS = RULES.patterns;
/** Names that mark a lift as advanced whatever its equipment: Olympic lifts, depth and shock jumps, overload methods, gymnastics strength. */
const ADVANCED_NAME = pattern(PATTERNS.advancedName);
/** Names a first-timer is not started on, though the equipment is simple. */
const NOT_FOR_A_BEGINNER = pattern(PATTERNS.notForABeginner);
/** Olympic technique work a beginner may do with a light bar. */
const OLYMPIC_TECHNIQUE = pattern(PATTERNS.olympicTechnique);
/** Dumbbell lifts a kettlebell can stand in for, and the other way round. */
const KETTLEBELL_CAN_STAND_IN = pattern(PATTERNS.kettlebellCanStandIn);
const DUMBBELL_CAN_STAND_IN = pattern(PATTERNS.dumbbellCanStandIn);
/** A bracketed variation in a name: "Squat (Pause)" is a "Squat". */
const BRACKETED_SOURCE = PATTERNS.bracketed;
const BEGINNER_EQUIPMENT = new Set(RULES.beginnerEquipment);
const UNWEIGHTED_EQUIPMENT = new Set(RULES.unweightedEquipment);
const ADVANCED_EQUIPMENT = new Set(RULES.advancedEquipment);
const NAME_NEEDS = RULES.nameNeeds.map((n) => ({ chip: n.chip as PickerEquipId, name: pattern(n.name), unlessEq: new Set(n.unlessEq) }));

function levelOf(e: PickerExercise): PickerLevel {
  const jumpOnOneLeg = e.cat === "plyometric" && e.uni;
  if (e.cat === "olympic" || ADVANCED_NAME.test(e.name) || ADVANCED_EQUIPMENT.has(e.eq) || jumpOnOneLeg) return LEVEL.advanced;
  if (e.cat === "mobility" || e.mv === "Mobility") return LEVEL.beginner;
  const plain = !e.name.includes("(");
  if (BEGINNER_EQUIPMENT.has(e.eq) && e.cat !== "plyometric" && plain && !NOT_FOR_A_BEGINNER.test(e.name)) return LEVEL.beginner;
  return LEVEL.intermediate;
}

function needsOf(e: PickerExercise): PickerEquipId[] {
  const fromEquipment = PICKER_EQUIPMENT.filter((q) => (q.covers as readonly string[]).includes(e.eq)).map((q) => q.id);
  const fromName = NAME_NEEDS.filter((n) => n.name.test(e.name) && !n.unlessEq.has(e.eq)).map((n) => n.chip);
  return Array.from(new Set([...fromEquipment, ...fromName]));
}

/** The kind of exercise a name ends on: "Diamond Push-Up" and "Push-Up" are both a "push-up". */
const kindOf = (e: PreparedExercise): string => e.base.split(" ").pop() ?? e.base;

export const pickerBaseName = (name: string): string =>
  everyMatchOf(BRACKETED_SOURCE, name)
    .reduce((n, m) => n.replace(m[0], " "), name)
    .trim()
    .toLowerCase();

function isWarmUp(e: PickerExercise): boolean {
  if (e.cat === "mobility" || e.mv === "Mobility") return true;
  const lightKit = e.eq === "Bodyweight" || e.eq === "Band";
  return e.mv === "Activation" && lightKit && e.cat !== "strength";
}

export function prepareLibrary(rows: readonly PickerExercise[]): PreparedExercise[] {
  return rows.map((e) => {
    const needs = needsOf(e);
    return { ...e, level: levelOf(e), needs, other: needs.length === 0, base: pickerBaseName(e.name), warm: isWarmUp(e), weighted: !UNWEIGHTED_EQUIPMENT.has(e.eq) };
  });
}

/* ------------------------------------------------------------------ what is left out */

const SKIP_NAME = {
  knees: pattern(PATTERNS.skip.knees),
  overhead: pattern(PATTERNS.skip.overhead),
  lowback: pattern(PATTERNS.skip.lowback),
  jumping: pattern(PATTERNS.skip.jumping),
};
const SKIP_TESTS: Record<PickerSkipId, (e: PreparedExercise) => boolean> = {
  knees: (e) => e.mv === "Squat" || e.mv === "Lunge" || e.cat === "plyometric" || SKIP_NAME.knees.test(e.name),
  overhead: (e) => (e.mv === "Press" && e.m === "Shoulders") || SKIP_NAME.overhead.test(e.name),
  lowback: (e) => e.mv === "Hinge" || e.m === "Lower Back" || SKIP_NAME.lowback.test(e.name),
  jumping: (e) => e.cat === "plyometric" || SKIP_NAME.jumping.test(e.name),
};

function leftOut(e: PreparedExercise, c: PickerChoices): boolean {
  if (c.skip.some((id) => SKIP_TESTS[id](e))) return true;
  if (c.never?.includes(e.base)) return true;
  const name = e.name.toLowerCase();
  return c.avoid.some((w) => w.length > 0 && name.includes(w.toLowerCase()));
}

/* ------------------------------------------------------------------ equipment */

const FITS = "ok";
const USE_A_KETTLEBELL = "Use a kettlebell";
const USE_A_DUMBBELL = "Use a dumbbell";

const isFullGym = (c: PickerChoices) => ALL_PICKER_EQUIPMENT.every((id) => c.equip.includes(id));

/** "" when the equipment does not allow it, "ok", or a note when one weight stands in for another. */
function equipmentFit(e: PreparedExercise, c: PickerChoices, role?: PickerRole): string {
  if (role === "warm" && e.eq === "Bodyweight" && e.needs.length === 1) return FITS;
  if (e.other) return isFullGym(c) || e.eq === "Bodyweight" ? FITS : "";
  const missing = e.needs.filter((n) => !c.equip.includes(n));
  if (missing.length === 0) return FITS;
  if (missing.length > 1) return "";
  if (missing[0] === "dumbbell" && c.equip.includes("kettlebell") && KETTLEBELL_CAN_STAND_IN.test(e.name)) return USE_A_KETTLEBELL;
  if (missing[0] === "kettlebell" && c.equip.includes("dumbbell") && DUMBBELL_CAN_STAND_IN.test(e.name)) return USE_A_DUMBBELL;
  return "";
}

/* ------------------------------------------------------------------ choosing */

const SEED = RULES.seed;

/** A seeded random number source: Shuffle changes the picks and a reload does not. */
function seededRandom(seed: number): () => number {
  let s = (seed * SEED.multiplier) >>> 0;
  return () => {
    s ^= s << SEED.shiftA;
    s >>>= 0;
    s ^= s >>> SEED.shiftB;
    s ^= s << SEED.shiftC;
    s >>>= 0;
    return s / SEED.range;
  };
}

const EQUIPMENT_RANK: Record<string, number> = RULES.equipmentRank;
/** A finisher is something to repeat hard in one spot, not a running or agility drill. */
const NOT_A_FINISHER = pattern(PATTERNS.notAFinisher);
/** What the scoring weighs. */
const WEIGH = RULES.weigh;

/** Work that needs a second person is never picked for somebody training alone. */
const NEEDS_A_PARTNER = pattern(PATTERNS.needsAPartner);

function roleAllows(role: PickerRole, s: Slot | null): (e: PreparedExercise) => boolean {
  return (e) => {
    if (NEEDS_A_PARTNER.test(e.name)) return false;
    if (role === "warm") return e.warm && e.level === 1 && e.cat !== "conditioning";
    if (role === "fin") return e.cat === "conditioning" && e.mv !== "Mobility" && !NOT_A_FINISHER.test(e.name);
    if (role === "oly") return e.cat === "olympic";
    if (e.cat === "mobility" || e.cat === "conditioning" || e.cat === "olympic" || e.cat === "plyometric") return false;
    if (e.mv === "Mobility") return false;
    if (e.mv === "Activation" && s?.act !== true) return false;
    if (e.mv === "Isometric" && s?.iso !== true) return false;
    return true;
  };
}

function slotMatches(s: Slot, strictMove: boolean): (e: PreparedExercise) => boolean {
  return (e) => {
    if (s.m && !s.m.includes(e.m)) return false;
    if (!s.mv) return true;
    if (strictMove) return e.mv !== null && s.mv.includes(e.mv);
    // Loosened, but a pull slot never takes a press and a press slot never takes a pull.
    const pushy = s.mv.includes("Push") || s.mv.includes("Press");
    const pully = s.mv.includes("Pull");
    if (!pushy && (e.mv === "Push" || e.mv === "Press")) return false;
    return !(pushy && !pully && e.mv === "Pull");
  };
}

function scoreOf(e: PreparedExercise, role: PickerRole, c: PickerChoices, rand: () => number): number {
  const rank = EQUIPMENT_RANK[e.eq] ?? 1;
  const ownLevel = e.level === c.level;
  const byRole: Record<PickerRole, number> = {
    warm: 0,
    fin: 0,
    oly: e.eq === "Barbell" ? WEIGH.olyBarbell : 0,
    main: (e.cat === "strength" ? WEIGH.mainIsStrength : 0) + (e.uni ? 0 : WEIGH.mainBothSides) + rank * WEIGH.mainEquipment + (ownLevel ? WEIGH.mainOwnLevel : 0),
    acc: (e.cat === "accessory" ? WEIGH.accIsAccessory : 0) + rank * WEIGH.accEquipment + (ownLevel ? WEIGH.accOwnLevel : 0),
  };
  const liked = e.fav ? WEIGH.favorite : 0;
  const forSport = c.sport && e.sp?.includes(c.sport) ? WEIGH.sport : 0;
  const focus = (c.focus ?? "").trim().toLowerCase();
  const builtAround = focus.length > 0 && (role === "main" || role === "oly") && e.name.toLowerCase().includes(focus) ? WEIGH.focus : 0;
  return rand() * WEIGH.chance + (e.core ? WEIGH.coreLibrary : 0) + (e.name.includes("(") ? 0 : WEIGH.plainName) + byRole[role] + liked + forSport + builtAround;
}

type Candidate = { e: PreparedExercise; fit: string; note: string };
const ONE_LEVEL_UP = "One level up: use a light weight";
const ONE_LEVEL_UP_EASY = "One level up: go easy";
const LIGHT_BAR = "Light bar, learn the positions";
const MAX_LEVEL = LEVEL.advanced;

type Step = { list: { e: PreparedExercise; fit: string }[]; note: string };

function areaMuscles(area: PickerAreaId): string[] {
  const plan = PLAN[area];
  return Array.from(new Set([...plan.main, ...plan.acc].flatMap((s) => s.m ?? [])));
}

/** Candidates for a slot, widening in steps; each step carries the note that says it was needed. */
function stepsFor(lib: readonly PreparedExercise[], c: PickerChoices, role: PickerRole, s: Slot | null, used: ReadonlySet<string>): Step[] {
  const fitted = lib
    .filter(roleAllows(role, s))
    .filter((e) => !used.has(e.base) && !leftOut(e, c))
    .map((e) => ({ e, fit: equipmentFit(e, c, role) }))
    .filter((x) => x.fit !== "");
  const upTo = (max: number) => (x: { e: PreparedExercise }) => x.e.level <= max;
  if (role === "oly") {
    return c.level === 1 ? [{ list: fitted.filter((x) => OLYMPIC_TECHNIQUE.test(x.e.name)), note: LIGHT_BAR }] : [{ list: fitted.filter(upTo(MAX_LEVEL)), note: "" }];
  }
  if (role === "warm") {
    const wanted = s?.m ?? [];
    return [
      { list: fitted.filter((x) => wanted.includes(x.e.m)), note: "" },
      { list: fitted, note: "" },
    ];
  }
  if (role === "fin") {
    return [
      { list: fitted.filter(upTo(c.level)), note: "" },
      { list: fitted.filter(upTo(c.level + 1)), note: ONE_LEVEL_UP_EASY },
    ];
  }
  const target = s ?? slot("", null);
  const strict = fitted.filter((x) => slotMatches(target, true)(x.e));
  const loose = fitted.filter((x) => slotMatches(target, false)(x.e));
  const muscles = areaMuscles(c.area);
  // No lift for this exact muscle: the same movement anywhere in the body area.
  const sameMove = role === "main" && target.mv ? [{ list: fitted.filter((x) => muscles.includes(x.e.m) && x.e.mv !== null && target.mv!.includes(x.e.mv)).filter(upTo(c.level)), note: "" }] : [];
  const oneUp =
    c.level < MAX_LEVEL
      ? [
          { list: strict.filter(upTo(c.level + 1)), note: ONE_LEVEL_UP },
          { list: loose.filter(upTo(c.level + 1)), note: ONE_LEVEL_UP },
        ]
      : [];
  return [{ list: strict.filter(upTo(c.level)), note: "" }, { list: loose.filter(upTo(c.level)), note: "" }, ...sameMove, ...oneUp];
}

function firstStep(steps: Step[]): Candidate[] {
  const hit = steps.find((st) => st.list.length > 0);
  return hit ? hit.list.map((x) => ({ ...x, note: hit.note })) : [];
}

function everyStep(steps: Step[]): Candidate[] {
  const seen = new Set<number>();
  return steps.flatMap((st) =>
    st.list.flatMap((x) => {
      if (seen.has(x.e.id)) return [];
      seen.add(x.e.id);
      return [{ ...x, note: st.note }];
    }),
  );
}

/* ------------------------------------------------------------------ sets, reps and rest */

type Rx = { sets: number; reps: string; rest: number };
type ByLevel<T> = Record<string, T>;
const RX = RULES.rx;
const MAIN_RX = RX.main as Record<PickerGoalId, ByLevel<Rx>>;
const ACC_RX = RX.acc as Record<PickerGoalId, ByLevel<Rx>>;
const OLY_RX: ByLevel<Rx> = RX.oly;
const FIN_RX: ByLevel<Rx> = RX.fin;
const UNWEIGHTED_MAIN_REPS: ByLevel<string> = RX.unweightedMainReps;
const CORE_REPS: ByLevel<string> = RX.coreReps;
const HOLD_REPS: ByLevel<string> = RX.holdReps;
const CARRY_REPS: ByLevel<string> = RX.carryReps;
const LIMIT = RULES.limit;
const JUMP_REPS = RX.jumpReps;

function warmUpRx(e: PreparedExercise): Rx {
  if (e.mv === "Isometric") return RX.warmHold;
  return e.eq === "Foam Roller" ? RX.warmRoll : RX.warm;
}

function liftRx(e: PreparedExercise, role: "main" | "acc", c: PickerChoices): Rx {
  const start = role === "main" ? MAIN_RX[c.goal][c.level] : ACC_RX[c.goal][c.level];
  const shortMain = role === "main" && c.minutes <= LIMIT.shortSession;
  const longAcc = role === "acc" && c.minutes >= LIMIT.longSession && c.level > 1;
  const sized = { ...start, sets: start.sets + (longAcc ? 1 : 0) - (shortMain ? 1 : 0) };
  const unweighted = role === "main" && !e.weighted ? { ...sized, reps: UNWEIGHTED_MAIN_REPS[c.level], rest: Math.min(sized.rest, LIMIT.unweightedRest) } : sized;
  return CORE_MUSCLES.includes(e.m) ? { sets: Math.min(unweighted.sets, LIMIT.coreSets), reps: CORE_REPS[c.level], rest: Math.min(unweighted.rest, LIMIT.coreRest) } : unweighted;
}

function movementReps(e: PreparedExercise, rx: Rx, c: PickerChoices): Rx {
  if (e.mv === "Isometric") return { ...rx, reps: HOLD_REPS[c.level] };
  if (e.mv === "Carry") return { ...rx, reps: CARRY_REPS[c.level] };
  if (e.cat === "plyometric") return { ...rx, reps: JUMP_REPS, rest: Math.max(rx.rest, LIMIT.jumpRest) };
  return rx;
}

/** Sets, reps and rest for an exercise in a section, before "lighter" is applied. */
export function prescriptionFor(e: PreparedExercise, role: PickerRole, c: PickerChoices): Rx {
  const each = (rx: Rx): Rx => (e.uni && role !== "fin" ? { ...rx, reps: `${rx.reps} each side` } : rx);
  if (role === "warm") return each(warmUpRx(e));
  if (role === "fin") return FIN_RX[c.level];
  const base = role === "oly" ? OLY_RX[c.level] : liftRx(e, role, c);
  const moved = movementReps(e, base, c);
  const lighter = c.lighter ? { ...moved, sets: Math.max(LIMIT.fewestSets + (role === "acc" ? 0 : 1), moved.sets - 1) } : moved;
  return each(lighter);
}

const SECONDS = RULES.seconds;

function secondsFor(it: PickerItem): number {
  if (it.role === "warm") return SECONDS.warmUp * Math.max(1, it.sets);
  const oneSet = it.e.mv === "Isometric" && it.role !== "fin" ? SECONDS.hold : SECONDS.work;
  const work = it.e.uni ? oneSet * SECONDS.eachSide : oneSet;
  return Math.round(it.sets * (work + it.rest) - it.rest + SECONDS.setUp);
}

/** About how many minutes the session takes. */
export function estimateMinutes(items: readonly PickerItem[]): number {
  const total = items.reduce((sum, it) => sum + secondsFor(it), 0);
  const buildUp = items.some((it) => it.role === "main" || it.role === "oly") ? SECONDS.buildUp : 0;
  return Math.round((total + buildUp) / SECONDS.minute);
}

/* ------------------------------------------------------------------ building */

let nextKey = 1;
const newKey = () => {
  nextKey += 1;
  return nextKey;
};

export function makePickerItem(x: Candidate, role: PickerRole, slotLabel: string, c: PickerChoices): PickerItem {
  const rx = prescriptionFor(x.e, role, c);
  const notes = [x.fit !== FITS ? x.fit : "", x.note].filter((n) => n.length > 0);
  return { key: newKey(), e: x.e, role, slot: slotLabel, sets: rx.sets, reps: rx.reps, rest: rx.rest, notes, locked: false };
}

const TIME = RULES.time;
const SESSION = RULES.session;
const PAIR = 2;

/** Builds one session. `keep` are items the person locked: they stay, and the rest is picked around them. */
export function buildWorkout(lib: readonly PreparedExercise[], c: PickerChoices, ctx: PickerContext = {}, keep: readonly PickerItem[] = []): PickerWorkout {
  const plan = PLAN[c.area];
  const baseShape = SHAPE[c.minutes];
  const wantsFinisher = !c.lighter && (baseShape.fin > 0 || c.goal === "conditioning");
  const areaIndex = PICKER_AREAS.findIndex((a) => a.id === c.area);
  const rand = seededRandom(c.seed * SEED.spread + c.minutes + c.level * SEED.level + areaIndex * SEED.area);
  const used = new Set<string>(keep.map((it) => it.e.base));
  const items: PickerItem[] = [];
  const notices: PickerNotice[] = [];
  const isOly = c.area === "oly";
  const keptIn = (section: PickerSection) => keep.filter((it) => sectionOf(it.role) === section);
  let last: PreparedExercise | null = null;

  const pick = (role: PickerRole, s: Slot | null, avoidRepeat: PreparedExercise | null, notKinds: ReadonlySet<string> | null = null): Candidate | null => {
    const list = firstStep(stepsFor(lib, c, role, s, used)).filter((x) => !notKinds?.has(kindOf(x.e)));
    const scored = list.map((x) => {
      const again = avoidRepeat !== null && avoidRepeat.mv === x.e.mv && avoidRepeat.m === x.e.m ? WEIGH.sameMoveAgain : 0;
      const lately = ctx.recentBases?.has(x.e.base) ? WEIGH.doneLately : 0;
      return { x, s: scoreOf(x.e, role, c, rand) - again - lately };
    });
    return scored.reduce<{ x: Candidate; s: number } | null>((best, cur) => (best === null || cur.s > best.s ? cur : best), null)?.x ?? null;
  };
  const take = (role: PickerRole, s: Slot | null, label: string): boolean => {
    const x = pick(role, s, last);
    if (!x) return false;
    used.add(x.e.base);
    items.push(makePickerItem(x, role, label, c));
    if (role !== "warm") last = x.e;
    return true;
  };

  // A session with no lifts: warm-up drills only (a mobility session, or "warm-up only"), or
  // finishers only (a conditioning session, or "finisher only"). Filled until the time is met.
  const drillsOnly = c.area === "mobility" || c.part === "warm";
  const finishersOnly = c.area === "conditioning" || c.part === "fin";
  if (drillsOnly || finishersOnly) {
    const whole = c.part === undefined || c.part === "all";
    const mostDrills = whole ? SESSION.mostMobility : SESSION.mostWarmOnly;
    const mostFinishers = whole ? SESSION.mostConditioning : SESSION.mostFinishers;
    const most = drillsOnly ? mostDrills : mostFinishers;
    if (finishersOnly && whole) plan.warm.forEach((m) => take("warm", slot("Warm-up", [m]), "Warm-up"));
    const muscles = drillsOnly ? [...plan.warm, ...PLAN.full.warm] : [];
    // A mobility session goes round its drills two or three times, so it needs fewer of them.
    const rounds = drillsOnly && whole ? ((SESSION.mobilityRounds as Record<string, number>)[String(c.minutes)] ?? 1) : 1;
    const full = () => (drillsOnly ? items.length * rounds : estimateMinutes(items)) >= c.minutes;
    Array.from({ length: most }).reduce<boolean>((more, _, at) => {
      if (!more || (whole && full())) return false;
      return drillsOnly ? take("warm", slot("Mobility", [muscles[at % muscles.length]]), "Mobility") : take("fin", null, "Conditioning");
    }, true);
    if (items.length === 0) notices.push({ text: "Nothing in the library fits this with this equipment. Add equipment, or pick another body area." });
    if (rounds > 1) notices.push({ text: "Go through the drills {rounds} times.", vars: { rounds } });
    return { items: items.map((it) => (it.role === "warm" ? { ...it, sets: rounds } : it)), notices };
  }

  // Warm-up: what the person locked, then the plan's muscles in order.
  items.push(...keptIn("warm"));
  plan.warm.slice(0, Math.max(0, baseShape.warm - keptIn("warm").length)).forEach((m) => take("warm", slot("Warm-up", [m]), "Warm-up"));

  // Main lifts. A slot the person's locked lift already fills is not picked again.
  const keptMain = keptIn("main");
  items.push(...keptMain);
  const keptSlots = new Set(keptMain.map((it) => it.slot));
  const mainSlots = plan.main.filter((s) => !keptSlots.has(s.label));
  const mainWanted = Math.max(0, baseShape.main - keptMain.length);
  mainSlots.slice(0, mainWanted).forEach((s) => {
    const filled = take(isOly ? "oly" : "main", s, s.label);
    if (filled || !isOly) return;
    // No bar, dumbbell or kettlebell: jumps are the closest thing the library has.
    const jumps = lib.filter((e) => e.cat === "plyometric" && e.level <= Math.max(LIMIT.jumpLevel, c.level) && !e.uni && equipmentFit(e, c) !== "" && !used.has(e.base) && !leftOut(e, c));
    const jump = jumps[Math.floor(rand() * Math.min(jumps.length, TIME.jumpPool))];
    if (!jump) return;
    used.add(jump.base);
    items.push(makePickerItem({ e: jump, fit: FITS, note: "" }, "main", "Power", c));
  });
  if (isOly && !items.some((it) => it.role === "oly")) {
    notices.push({ text: "Olympic lifting needs a barbell, a dumbbell or a kettlebell. None is selected, so the main work is jumps for power." });
  }

  // Accessory work: any main slot the time left out comes first.
  const leftOver = isOly ? [] : mainSlots.slice(mainWanted);
  const queue = [...leftOver, ...plan.acc];
  const keptAcc = keptIn("acc");
  items.push(...keptAcc);
  const accWanted = Math.max(0, baseShape.acc - keptAcc.length);
  const missed: string[] = [];
  queue.reduce((got, s) => {
    if (got >= accWanted) return got;
    if (take("acc", s, s.label)) return got + 1;
    missed.push(s.label);
    return got;
  }, 0);

  // Finisher.
  const keptFin = keptIn("fin");
  items.push(...keptFin);
  if (wantsFinisher && keptFin.length === 0) take("fin", null, "Finisher");

  const fitted = fitToTime(items, c, queue, (s, notKinds) => {
    const x = pick("acc", s, null, notKinds);
    if (x) used.add(x.e.base);
    return x;
  });

  const count = (roles: PickerRole[]) => fitted.filter((it) => roles.includes(it.role)).length;
  const about = estimateMinutes(fitted);
  if (count(["main", "oly"]) === 0) notices.push({ text: "No main lift in the library fits this body area with this equipment at this level. Add equipment, or pick from Add exercise." });
  if (count(["acc"]) === 0) notices.push({ text: "No accessory exercise fits this equipment and level for this body area. Add equipment, or pick from Add exercise." });
  else if (missed.length > 0 && count(["acc"]) < baseShape.acc) notices.push({ text: "Nothing fits for: {slots}. Those were left out.", vars: { slots: missed.slice(0, RULES.swap.missedShown).join(", ") } });
  if (wantsFinisher && count(["fin"]) === 0) notices.push({ text: "No finisher fits this equipment, so there is none." });
  if (about < c.minutes - TIME.shortBy) {
    notices.push({ text: "This equipment does not have enough exercises here to fill {minutes} minutes, so this workout is about {about}. Add sets with the + buttons, or add equipment.", vars: { minutes: c.minutes, about } });
  }
  if (fitted.some((it) => it.notes.some((n) => n.startsWith("One level up")))) {
    notices.push({ text: "Some picks are one level above {level} because this equipment has too few exercises at that level. They are marked.", vars: { level: PICKER_LEVEL_NAME[c.level] } });
  }
  if (fitted.some((it) => it.notes.some((n) => n.includes(FILLS_THE_TIME)))) {
    notices.push({ text: "This equipment has few exercises for this body area, so related work was added to fill the time. It is marked." });
  }
  if (c.lighter) notices.push({ text: "Lighter today: one set fewer on each lift and no finisher." });
  const focus = (c.focus ?? "").trim().toLowerCase();
  if (focus.length > 0 && !fitted.some((it) => (it.role === "main" || it.role === "oly") && it.e.name.toLowerCase().includes(focus))) {
    notices.push({ text: "No main lift named \"{focus}\" fits this body area, level and equipment, so the usual lifts were picked.", vars: { focus } });
  }
  const styled = inStyle(fitted, c.style);
  if (c.style === "supersets") notices.push({ text: "Supersets: do the two paired exercises back to back, then rest." });
  if (c.style === "circuit") notices.push({ text: "Circuit: after the main lift, do one set of each exercise in order, then go round again." });
  return { items: styled, notices };
}

const PAIRED = "Superset with the next exercise";
const CIRCUIT = "Part of the circuit";

/** Supersets pair the accessory lifts two by two (no rest inside a pair); a circuit runs every
 * accessory and the finisher with a short rest. The main lifts keep their own rest either way. */
function inStyle(items: PickerItem[], style: PickerStyleId | undefined): PickerItem[] {
  if (style !== "supersets" && style !== "circuit") return items;
  const accKeys = items.filter((it) => it.role === "acc").map((it) => it.key);
  return items.map((it) => {
    const at = accKeys.indexOf(it.key);
    if (style === "circuit") return it.role === "acc" || it.role === "fin" ? { ...it, rest: SESSION.circuitRest, notes: [...it.notes, CIRCUIT] } : it;
    const firstOfPair = at >= 0 && at % PAIR === 0 && at + 1 < accKeys.length;
    return firstOfPair ? { ...it, rest: 0, notes: [...it.notes, PAIRED] } : it;
  });
}

const UPPER_AREAS: PickerAreaId[] = ["upper", "chest", "back", "shoulders", "arms", "push", "pull"];
const LOWER_ONLY_AREAS: PickerAreaId[] = ["lower", "legs", "glutes"];

const FILLS_THE_TIME = "Added to fill the time";

/** When a body area runs out of exercises on this equipment, the work nearest to it: the rest of
 * the upper or lower body one muscle at a time, least-trained first, then the trunk. */
function relatedSlots(area: PickerAreaId, items: readonly PickerItem[]): Slot[] {
  const region = (): string[] => {
    if (UPPER_AREAS.includes(area)) return UPPER_MUSCLES;
    if (LOWER_ONLY_AREAS.includes(area)) return LOWER_MUSCLES;
    return [...UPPER_MUSCLES, ...LOWER_MUSCLES];
  };
  const count = (m: string) => items.filter((it) => it.e.m === m).length;
  const byLeastTrained = [...region()].sort((x, y) => count(x) - count(y));
  return [...byLeastTrained.map((m) => slot(m, [m], null, { iso: true })), slot("Core", CORE_MUSCLES, null, HOLD)];
}

type Fit = { items: PickerItem[]; tries: number; done: boolean };
const notLocked = (items: readonly PickerItem[], roles: PickerRole[]) => items.filter((it) => roles.includes(it.role) && !it.locked);
const withSets = (items: readonly PickerItem[], target: PickerItem, by: number) => items.map((it) => (it === target ? { ...it, sets: it.sets + by } : it));
const lastOf = <T,>(list: readonly T[]): T => list[list.length - 1];

/** One trim toward the time: a set off the last fat accessory, else the last accessory, else a set off a main lift. */
function trimOnce(items: PickerItem[]): PickerItem[] | null {
  const acc = notLocked(items, ["acc"]);
  const fat = acc.filter((it) => it.sets > LIMIT.fatSets);
  const heavyMain = notLocked(items, ["main", "oly"]).filter((it) => it.sets > LIMIT.fatSets);
  if (fat.length > 0) return withSets(items, lastOf(fat), -1);
  if (acc.length > 1) return items.filter((it) => it !== lastOf(acc));
  return heavyMain.length > 0 ? withSets(items, lastOf(heavyMain), -1) : null;
}

/** Trims or grows the accessory work so the estimate lands near the minutes chosen. Locked items are left alone. */
function fitToTime(start: readonly PickerItem[], c: PickerChoices, queue: readonly Slot[], pickAcc: (s: Slot, notKinds: ReadonlySet<string> | null) => Candidate | null): PickerItem[] {
  const trimmed = Array.from({ length: TIME.trimTries }).reduce<Fit>(
    (state) => {
      if (state.done || estimateMinutes(state.items) <= c.minutes + TIME.over) return { ...state, done: true };
      const next = trimOnce(state.items);
      return next ? { ...state, items: next } : { ...state, done: true };
    },
    { items: [...start], tries: 0, done: false },
  ).items;
  const leanLimit = c.level === 1 ? TIME.leanBeginner : TIME.leanOthers;
  const growOnce = (items: PickerItem[], tries: number): PickerItem[] | null => {
    const accCount = items.filter((it) => it.role === "acc").length;
    const s = queue[(accCount + tries) % queue.length];
    const lean = notLocked(items, ["acc"]).filter((it) => it.sets < leanLimit);
    if (accCount >= TIME.mostAccessory) return lean.length > 0 ? withSets(items, lean[0], 1) : null;
    const own = pickAcc(s, null);
    const kinds = new Set(items.map((it) => kindOf(it.e)));
    if (own) return insertBySection(items, makePickerItem(own, "acc", s.label, c));
    const related = relatedSlots(c.area, items).reduce<{ x: Candidate; label: string } | null>((hit, sl) => {
      if (hit) return hit;
      const x = pickAcc(sl, kinds);
      return x ? { x, label: sl.label } : null;
    }, null);
    if (related) return insertBySection(items, makePickerItem({ ...related.x, note: [related.x.note, FILLS_THE_TIME].filter((n) => n.length > 0).join(". ") }, "acc", related.label, c));
    return lean.length > 0 ? withSets(items, lean[0], 1) : null;
  };
  if (queue.length === 0) return trimmed;
  return Array.from({ length: TIME.growTries }).reduce<Fit>(
    (state) => {
      if (state.done || estimateMinutes(state.items) >= c.minutes - TIME.under) return { ...state, done: true };
      const next = growOnce(state.items, state.tries + 1);
      return next ? { items: next, tries: state.tries + 1, done: false } : { ...state, done: true };
    },
    { items: trimmed, tries: 0, done: false },
  ).items;
}

const SECTION_ORDER: PickerSection[] = PICKER_SECTIONS.map((s) => s.id);

/** Puts an item at the end of its section, wherever that section sits in the list. */
export function insertBySection(items: readonly PickerItem[], added: PickerItem): PickerItem[] {
  const section = sectionOf(added.role);
  const mine = SECTION_ORDER.indexOf(section);
  const after = items.reduce((at, it, i) => (SECTION_ORDER.indexOf(sectionOf(it.role)) <= mine ? i : at), -1);
  return [...items.slice(0, after + 1), added, ...items.slice(after + 1)];
}

/* ------------------------------------------------------------------ swap and add */

const SWAP_SHOWN = RULES.swap.shown;
const FEW_EXACT = RULES.swap.fewExact;
const NO_CHANCE = () => RULES.swap.noChance;

function ranked(list: Candidate[], role: PickerRole, c: PickerChoices): Candidate[] {
  return list
    .map((x) => ({ x, s: scoreOf(x.e, role, c, NO_CHANCE) }))
    .sort((a, b) => b.s - a.s)
    .map((y) => y.x);
}

const usedBases = (w: PickerWorkout, except?: PickerItem) => new Set(w.items.filter((it) => it !== except).map((it) => it.e.base));

/** What may replace an item: the same muscle and movement, on whatever equipment the person has. */
export function swapOptions(lib: readonly PreparedExercise[], c: PickerChoices, w: PickerWorkout, item: PickerItem): Candidate[] {
  const used = usedBases(w, item);
  const role = item.role;
  const sameKind = (): Candidate[] => {
    if (role === "warm") return everyStep(stepsFor(lib, c, "warm", slot("", [item.e.m]), used));
    if (role === "fin" || role === "oly") return everyStep(stepsFor(lib, c, role, null, used));
    const all = everyStep(stepsFor(lib, c, role, slot("", [item.e.m], item.e.mv ? [item.e.mv] : null, { iso: true, act: true }), used));
    const exact = all.filter((x) => x.e.mv === item.e.mv);
    return exact.length >= FEW_EXACT ? exact : all;
  };
  return ranked(sameKind().filter((x) => x.e.id !== item.e.id), role, c).slice(0, SWAP_SHOWN);
}

const LOWER_AREAS: PickerAreaId[] = ["full", "lower", "legs", "glutes", "oly"];

/** Everything that may be added to a section, best match first within each muscle group. */
export function addOptions(lib: readonly PreparedExercise[], c: PickerChoices, w: PickerWorkout, section: PickerSection): Candidate[] {
  const plan = PLAN[c.area];
  const used = usedBases(w);
  const forSection = (): Candidate[] => {
    if (section === "warm") return everyStep(stepsFor(lib, c, "warm", slot("", plan.warm), used));
    if (section === "fin") return everyStep(stepsFor(lib, c, "fin", null, used));
    const muscles = c.area === "oly" ? [...LOWER_MUSCLES, ...UPPER_MUSCLES, ...CORE_MUSCLES] : areaMuscles(c.area);
    const lifts = everyStep(stepsFor(lib, c, section, slot("", muscles, null, { iso: true, act: section === "acc" }), used));
    const olympic = c.area === "oly" && section === "main" ? everyStep(stepsFor(lib, c, "oly", null, used)) : [];
    // Jumps belong to nobody's slot, so they are offered here for intermediate and up.
    const jumps =
      c.level > 1 && LOWER_AREAS.includes(c.area)
        ? lib.flatMap((e) => {
            const fit = equipmentFit(e, c);
            return e.cat === "plyometric" && e.level <= c.level && fit !== "" && !used.has(e.base) && !leftOut(e, c) ? [{ e, fit, note: "" }] : [];
          })
        : [];
    return [...olympic, ...lifts, ...jumps];
  };
  const list = ranked(forSection(), section === "main" ? "main" : "acc", c);
  const order = Array.from(new Set(list.map((x) => x.e.m)));
  return [...list].sort((a, b) => order.indexOf(a.e.m) - order.indexOf(b.e.m));
}

/** An item moved to another section takes that section's sets, reps and rest. */
export function moveToSection(item: PickerItem, section: PickerSection, c: PickerChoices): PickerItem {
  const role: PickerRole = section === "main" && item.e.cat === "olympic" ? "oly" : section;
  const rx = prescriptionFor(item.e, role, c);
  return { ...item, role, sets: rx.sets, reps: rx.reps, rest: rx.rest };
}

/** A different exercise in the same place: its own reps, the item's sets and rest kept. */
export function swapInto(item: PickerItem, x: Candidate, c: PickerChoices): PickerItem {
  const rx = prescriptionFor(x.e, item.role, c);
  const notes = [x.fit !== FITS ? x.fit : "", x.note].filter((n) => n.length > 0);
  return { ...item, e: x.e, reps: rx.reps, notes };
}

export const clampSets = (sets: number) => Math.min(LIMIT.mostSets, Math.max(LIMIT.fewestSets, sets));
export const PICKER_REST_STEP = RULES.rest.step;
export const PICKER_MOST_REST = RULES.rest.most;
export const clampRest = (rest: number) => Math.min(PICKER_MOST_REST, Math.max(0, rest));

/* ------------------------------------------------------------------ the choices as an address */

const isOneOf = <T extends string | number>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);
const AREA_IDS = PICKER_AREAS.map((a) => a.id);
const GOAL_IDS = PICKER_GOALS.map((g) => g.id);
const SKIP_IDS = PICKER_SKIPS.map((s) => s.id);
const LEVEL_IDS: PickerLevel[] = PICKER_LEVELS.map((l) => l.id);
const MOST_AVOID_WORDS = RULES.query.mostAvoidWords;
const LONGEST_AVOID_WORD = RULES.query.longestAvoidWord;

const listOf = (v: string | null | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter((s) => s.length > 0);

/** Reads choices from an address's query or a saved record, keeping only values the picker knows. */
export function choicesFrom(raw: Record<string, unknown> | URLSearchParams | null | undefined, base: PickerChoices = DEFAULT_PICKER_CHOICES): PickerChoices {
  if (!raw) return base;
  const get = (k: string): string | null => {
    const v = raw instanceof URLSearchParams ? raw.get(k) : (raw as Record<string, unknown>)[k];
    if (v === null || v === undefined) return null;
    return Array.isArray(v) ? v.join(",") : String(v);
  };
  const minutes = Number(get("minutes"));
  const level = Number(get("level"));
  const seed = Number(get("seed"));
  const equip = listOf(get("equip")).filter((e): e is PickerEquipId => isOneOf(ALL_PICKER_EQUIPMENT, e));
  const light = get("lighter") ?? get("light");
  const area = get("area");
  const goal = get("goal");
  return {
    area: isOneOf(AREA_IDS, area) ? area : base.area,
    minutes: isOneOf(PICKER_MINUTES, minutes) ? minutes : base.minutes,
    equip: equip.length > 0 ? equip : base.equip,
    level: isOneOf(LEVEL_IDS, level) ? level : base.level,
    goal: isOneOf(GOAL_IDS, goal) ? goal : base.goal,
    skip: get("skip") === null ? base.skip : listOf(get("skip")).filter((s): s is PickerSkipId => isOneOf(SKIP_IDS, s)),
    avoid: get("avoid") === null ? base.avoid : listOf(get("avoid")).map((w) => w.slice(0, LONGEST_AVOID_WORD)).slice(0, MOST_AVOID_WORDS),
    seed: Number.isInteger(seed) && seed > 0 ? seed : base.seed,
    lighter: light === null ? base.lighter : light === "1" || light === "true",
    ...extraChoices(get, base),
  };
}

/** The choices as an address query, for a link from Hardy or the AI coach. */
const STYLE_IDS = PICKER_STYLES.map((x) => x.id);
const PART_IDS = PICKER_PARTS.map((x) => x.id);

/** The optional choices: each is left off when it is not set, so an older address still reads. */
function extraChoices(get: (k: string) => string | null, base: PickerChoices): Partial<PickerChoices> {
  const style = get("style");
  const part = get("part");
  const focus = get("focus") ?? base.focus;
  const sport = get("sport") ?? base.sport;
  const keptStyle = isOneOf(STYLE_IDS, style) ? style : base.style;
  const keptPart = isOneOf(PART_IDS, part) ? part : base.part;
  const never = get("never") === null ? base.never : listOf(get("never")).slice(0, MOST_NEVER);
  return {
    ...(focus ? { focus: focus.slice(0, SESSION.longestFocus) } : {}),
    ...(sport ? { sport } : {}),
    ...(keptStyle ? { style: keptStyle } : {}),
    ...(keptPart ? { part: keptPart } : {}),
    ...(never && never.length > 0 ? { never } : {}),
  };
}
const MOST_NEVER = 200;

export function choicesToQuery(c: PickerChoices): string {
  const q = new URLSearchParams({ area: c.area, minutes: String(c.minutes), equip: c.equip.join(","), level: String(c.level), goal: c.goal, seed: String(c.seed) });
  if (c.skip.length > 0) q.set("skip", c.skip.join(","));
  if (c.avoid.length > 0) q.set("avoid", c.avoid.join(","));
  if (c.lighter) q.set("light", "1");
  if (c.focus) q.set("focus", c.focus);
  if (c.sport) q.set("sport", c.sport);
  if (c.style && c.style !== "sets") q.set("style", c.style);
  if (c.part && c.part !== "all") q.set("part", c.part);
  return q.toString();
}

const equipmentLabel = (c: PickerChoices): string => {
  if (isFullGym(c)) return "a full gym";
  const names = PICKER_EQUIPMENT.filter((e) => c.equip.includes(e.id)).map((e) => e.label.toLowerCase());
  return names.join(", ");
};

/** The choices in words: "45 minutes, legs, beginner, with dumbbell, bench". */
export function choicesInWords(c: PickerChoices): string {
  const area = PICKER_AREAS.find((a) => a.id === c.area)?.label.toLowerCase() ?? c.area;
  const goal = c.goal === "balanced" ? "" : `, for ${c.goal}`;
  return `${c.minutes} minutes, ${area}, ${PICKER_LEVEL_NAME[c.level].toLowerCase()}, with ${equipmentLabel(c)}${goal}`;
}

/** The session's name when it is saved: "Legs, 45 min". */
export function workoutName(c: PickerChoices): string {
  const area = PICKER_AREAS.find((a) => a.id === c.area)?.label ?? c.area;
  return `${area}, ${c.minutes} min`;
}
