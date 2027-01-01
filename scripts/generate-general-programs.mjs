/**
 * THE GENERAL WORKOUTS AND PROGRAMS (2026-12-31), WRITTEN FROM RULES INTO THE PROGRAM FILES.
 *
 * Scott: "single days, multi days, chest days, leg days, full body days, accessory days, dumbbell
 * only workouts, barbell only workouts, kb only workouts, beginner intermediate and advanced for
 * all of them ... upper body (20 minutes) upper body 45 minutes, upper body 60 minutes ... I want
 * Olympic lifts in there too."
 *
 *   node scripts/generate-general-programs.mjs
 *
 * writes server/seed-data/season-programs/group-k-single-days.json, group-l-equipment-days.json and
 * group-m-programs.json, which the seed reads like every other file in that folder (create once by
 * name, unposted). Every exercise is picked from a hand-written pool per movement and level, so a
 * workout reads the way a coach would write it; the script refuses to write a name that is not in
 * the library files (server/seed.ts, the library review, the ExLib sheet).
 *
 * To change a workout, change the pool or the template here and run it again. A program already
 * created in a database keeps its old contents (the seed never re-syncs); an admin edits those in
 * the builder.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "server", "seed-data", "season-programs");

/* ------------------------------------------------------------------ the library's names */

function libraryNames() {
  const names = new Map();
  const add = (src, re) => {
    for (const m of src.matchAll(re)) names.set(m[1], /"?laterality"?:\s*"unilateral"/.test(m[2] ?? "") ? "unilateral" : "bilateral");
  };
  // One entry: from `name: "X"` (or `"name": "X"`, as the ExLib file writes it) to the next one,
  // so its laterality is read with it.
  const ENTRY = /"?\bname"?:\s*"([^"]+)"([\s\S]*?)(?="?\bname"?:\s*"|$)/g;
  add(readFileSync(join(ROOT, "server", "seed.ts"), "utf8"), ENTRY);
  add(readFileSync(join(ROOT, "server", "seed-data", "library-review-2026-11-22.ts"), "utf8"), ENTRY);
  add(readFileSync(join(ROOT, "server", "seed-data", "exlib-2026-11-23.ts"), "utf8"), ENTRY);
  return names;
}
const LIBRARY = libraryNames();
const used = new Set();
const missing = new Set();
const known = (name) => {
  used.add(name);
  if (!LIBRARY.has(name)) missing.add(name);
  return name;
};
const unilateral = (name) => LIBRARY.get(name) === "unilateral" || /Single-Arm|Single-Leg|One Arm|Split Squat|Lunge|Step-Up|Side Plank|Suitcase/.test(name);

/* ------------------------------------------------------------------ levels and time */

const LEVELS = ["Beginner", "Intermediate", "Advanced"];
const MINUTES = [20, 45, 60];
/** How many exercises a session of each length holds, per level. */
const COUNT = { 20: [4, 4, 4], 45: [5, 6, 5], 60: [7, 8, 7] };

const HOLD = /\bHold\b|Plank|Wall Sit|Hang\b|L-Sit|Stir the Pot|Isometric/;
/** Exercises whose dose is not "sets of 8 to 12": [pattern, [beginner, intermediate, advanced] reps]. */
const SPECIAL_REPS = [
  [/^(Dead Bug|Bird Dog)/, ["6 each side", "8 each side", "10 each side"]],
  [/Mountain Climber|Jump Rope|Bear Crawl|Battle Ropes/, ["20 s", "30 s", "40 s"]],
  [/Burpee/, ["6", "8", "10"]],
  [/Turkish Get-Up/, ["2 each side", "3 each side", "3 each side"]],
  [/Band Walk|X-Walk/, ["8 steps each way", "10 steps each way", "12 steps each way"]],
  [/Pull-Apart|Face Pull/, ["15", "15", "15-20"]],
  [/Eccentric/, ["3-5, lowering for 5 seconds", "4-6, lowering for 5 seconds", "5-6, lowering for 5 seconds"]],
  [/^(Pull-Up|Chin-Up|Dip|Inverted Row|Nordic Hamstring Curl|Pistol Squat|Ab Wheel Rollout|Hanging Leg Raise)/, ["5-8", "6-10", "8-12"]],
];
/** The big movements. Used second or third in a session they are trained harder than a small lift. */
const COMPOUND = new Set(["squat", "hinge", "hinge2", "lunge", "hpush", "hpush2", "vpush", "vpush2", "hpull", "hpull2", "vpull", "glute"]);
const CARRY = /Carry/;
const PER_SIDE_TIME = /Side Plank|Copenhagen|Single-Arm Hang|Suitcase/;

/** Sets, reps, load and rest for one exercise, by its role in the session. */
function dose(name, role, level, minutes, kit = {}) {
  const short = minutes === 20;
  const extra = kit.extraSet && !short ? 1 : 0;
  if (CARRY.test(name)) {
    return { sets: 3, reps: `${[20, 30, 40][level]} m${/Suitcase|Single|Bottoms-Up/.test(name) ? " each side" : ""}`, load: ["Light to moderate", "Moderate", "Heavy"][level], rest: "60 s" };
  }
  if (HOLD.test(name)) {
    const sec = [20, 30, 45][level];
    return { sets: 3, reps: `${sec} s${PER_SIDE_TIME.test(name) || unilateral(name) ? " each side" : ""}`, load: "Bodyweight", rest: "45 s" };
  }
  const special = SPECIAL_REPS.find(([re]) => re.test(name));
  if (special) {
    const each = unilateral(name) && !/each|s$/.test(special[1][level]) ? " each side" : "";
    return { sets: short ? 3 : 3 + extra, reps: special[1][level] + each, load: kit.load ?? (/Carry|Kettlebell|Ab Wheel/.test(name) ? "Moderate" : "Bodyweight"), rest: short ? "45 s" : "75 s" };
  }
  const each = unilateral(name) ? " each side" : "";
  if (role === "main") {
    const sets = short ? 3 : [3, 4, 4][level];
    const reps = ["8-10", "5-8", "3-6"][level];
    const load = [
      "Light to moderate: finish every set with 3 good reps left",
      "Moderate to heavy: finish with 2 reps left",
      "Heavy: finish with 1-2 reps left",
    ][level];
    const rest = short ? "75 s" : ["90 s", "2 min", "3 min"][level];
    return { sets, reps: reps + each, load, rest };
  }
  if (role === "secondary") {
    return { sets: 3, reps: ["8-10", "6-10", "6-8"][level] + each, load: kit.load ?? ["Light to moderate: 3 reps left at the end", "Moderate: 2 reps left at the end", "Moderate to heavy: 2 reps left at the end"][level], rest: short ? "60 s" : "90 s" };
  }
  if (role === "power") {
    return { sets: short ? 3 : [3, 4, 5][level], reps: ["5", "3-5", "2-3"][level] + each, load: ["Light: every rep fast and clean", "Moderate: every rep fast", "Moderate to heavy: stop when the bar slows"][level], rest: short ? "75 s" : "2 min" };
  }
  // accessory
  const sets = short ? 3 : 3 + extra;
  const reps = ["10-12", "8-12", "8-12"][level];
  const load = kit.load ?? ["Light: smooth reps, 3 left at the end", "Moderate: 2 reps left at the end", "Moderate: 1-2 reps left; slow on the way down"][level];
  return { sets, reps: reps + each, load, rest: short ? "45 s" : "60 s" };
}

/* ------------------------------------------------------------------ warm-ups */

const W = (exercise, sets, reps, seconds = null, note = null) => ({ exercise: known(exercise), sets, reps, seconds, note });
const WARMUPS = {
  upper: () => [
    W("Shoulder CARs", 1, "5 each side", null, "Slow, big circles."),
    W("Scapular Wall Slide", 1, "10"),
    W("Inchworm", 1, "5"),
    W("Push-Up (Incline)", 1, "8", null, "Easy reps to get the shoulders and elbows warm."),
    W("Cat-Cow", 1, "8"),
  ],
  lower: () => [
    W("Leg Swings (Front-Back and Side)", 1, "10 each"),
    W("World's Greatest Stretch", 1, "3 each", null, "Move through it; no long holds."),
    W("Glute Bridge", 1, "12"),
    W("Bodyweight Squat", 1, "10", null, "Slow down, stand up tall."),
    W("Walking Knee Hug to Lunge", 1, "5 each"),
  ],
  full: () => [
    W("Inchworm", 1, "5"),
    W("World's Greatest Stretch", 1, "3 each", null, "Move through it; no long holds."),
    W("Bodyweight Squat", 1, "10"),
    W("Scapular Wall Slide", 1, "10"),
    W("Glute Bridge", 1, "12"),
  ],
  core: () => [W("Cat-Cow", 1, "8"), W("Bird Dog", 1, "6 each side"), W("Dead Bug", 1, "6 each side"), W("Glute Bridge", 1, "10")],
  band: () => [
    W("Band Pull-Apart", 2, "15"),
    W("Lateral Band Walk", 1, "8 each"),
    W("World's Greatest Stretch", 1, "3 each"),
    W("Bodyweight Squat", 1, "10"),
    W("Inchworm", 1, "5"),
  ],
  barbell: () => [
    W("Inchworm", 1, "5"),
    W("World's Greatest Stretch", 1, "3 each"),
    W("Deep Squat Hold", 1, null, 30),
    W("Scapular Wall Slide", 1, "10"),
    W("Glute Bridge", 1, "12"),
  ],
};
const warmup = (kind, minutes) => WARMUPS[kind]().slice(0, minutes === 20 ? 3 : 5);
const BUILD_UP = "Before the first lift, do 1-2 lighter build-up sets of it.";

/* ------------------------------------------------------------------ pools: [beginner, intermediate, advanced] */

const GYM = {
  squat: [["Goblet Squat", "Leg Press"], ["Back Squat", "Front Squat"], ["Back Squat", "Front Squat", "Pause Back Squat"]],
  hinge: [["Dumbbell Romanian Deadlift", "Hex Bar Deadlift"], ["Romanian Deadlift", "Deadlift"], ["Deadlift", "Romanian Deadlift", "Deficit Deadlift"]],
  lunge: [["Reverse Lunge", "Dumbbell Box Step-Up"], ["Bulgarian Split Squat", "Walking Lunge"], ["Barbell Bulgarian Split Squat", "Barbell Walking Lunge"]],
  quadAcc: [["Leg Extension", "Leg Press"], ["Leg Extension", "Machine Hack Squat"], ["Machine Hack Squat", "Reverse Nordic"]],
  hamAcc: [["Lying Leg Curl", "Seated Leg Curl"], ["Seated Leg Curl", "Glute Ham Raise"], ["Nordic Hamstring Curl", "Glute Ham Raise"]],
  glute: [["Glute Bridge", "Machine Hip Thrust"], ["Hip Thrust", "Cable Pull-Through"], ["Hip Thrust", "Single-Leg Hip Thrust"]],
  gluteAcc: [["Hip Abduction Machine", "Lateral Band Walk"], ["Cable Kickback", "Banded Hip Abduction"], ["Cable Hip Abduction", "Curtsy Lunge"]],
  calf: [["Standing Calf Raise", "Seated Calf Raise"], ["Seated Calf Raise", "Standing Calf Raise"], ["Single-Leg Calf Raise", "Seated Calf Raise"]],
  hpush: [["Machine Chest Press", "Dumbbell Bench Press"], ["Bench Press", "Dumbbell Bench Press"], ["Bench Press", "Paused Bench Press"]],
  hpush2: [["Push-Up (Incline)", "Incline Dumbbell Press"], ["Incline Dumbbell Press", "Push-Up"], ["Incline Barbell Bench Press", "Incline Dumbbell Press"]],
  chestAcc: [["Machine Chest Fly", "Cable Fly"], ["Cable Fly", "Incline Dumbbell Fly"], ["Dip", "Cable Fly"]],
  vpush: [["Machine Shoulder Press", "Dumbbell Shoulder Press"], ["Barbell Shoulder Press", "Arnold Press"], ["Push Press", "Barbell Shoulder Press"]],
  vpush2: [["Dumbbell Shoulder Press", "Machine Shoulder Press"], ["Arnold Press", "Dumbbell Shoulder Press"], ["Z Press", "Arnold Press"]],
  delt: [["Lateral Raise", "Full Can Scaption Raise"], ["Lateral Raise", "Full Can Scaption Raise"], ["Lateral Raise", "Cuban Press"]],
  rearDelt: [["Face Pull", "Band Pull-Apart"], ["Rear Delt Fly", "Face Pull"], ["Face Pull", "Prone Y-Raise"]],
  hpull: [["Seated Cable Row", "Chest-Supported Row"], ["Bent-Over Row", "Single-Arm Dumbbell Row"], ["Pendlay Row", "T-Bar Row"]],
  hpull2: [["Chest-Supported Row", "Seated Cable Row"], ["Single-Arm Dumbbell Row", "Seated Cable Row"], ["Single-Arm Dumbbell Row", "Inverted Row"]],
  vpull: [["Lat Pulldown", "Assisted Pull-Up"], ["Pull-Up", "Lat Pulldown"], ["Pull-Up", "Chin-Up"]],
  latAcc: [["Straight-Arm Pulldown", "Dumbbell Pullover"], ["Dumbbell Pullover", "Straight-Arm Pulldown"], ["Straight-Arm Pulldown", "Dumbbell Pullover"]],
  biceps: [["Dumbbell Curl", "Cable Curl"], ["Barbell Curl", "Hammer Curl"], ["Incline Dumbbell Curl", "Barbell Curl"]],
  biceps2: [["Hammer Curl", "Dumbbell Curl"], ["Incline Dumbbell Curl", "Cable Curl"], ["Zottman Curl", "Hammer Curl"]],
  triceps: [["Tricep Rope Pushdown", "Overhead Tricep Extension"], ["Skull Crusher", "Tricep Rope Pushdown"], ["Close-Grip Bench Press", "Skull Crusher"]],
  triceps2: [["Overhead Tricep Extension", "Bench Dip"], ["Overhead Tricep Extension", "Dip"], ["Dip", "Overhead Tricep Extension"]],
  biceps3: [["Cable Curl"], ["Cable Curl", "Preacher Curl"], ["Preacher Curl", "Cable Curl"]],
  triceps3: [["Dumbbell Kickback"], ["Tricep Rope Pushdown", "Dumbbell Kickback"], ["Tricep Rope Pushdown", "JM Press"]],
  forearm: [["Farmer's Carry", "Dead Hang"], ["Reverse Barbell Curl", "Farmer's Carry"], ["Wrist Roller", "Plate Pinch Hold"]],
  trap: [["Farmer's Carry", "Barbell Shrug"], ["Barbell Shrug", "Farmer's Carry"], ["Barbell Shrug", "Rack Pull"]],
  lowback: [["Back Extension", "Superman Hold"], ["Back Extension", "Barbell Good Morning"], ["Barbell Good Morning", "Reverse Hyper"]],
  coreAnti: [["Plank", "Dead Bug"], ["Pallof Press", "RKC Plank"], ["Ab Wheel Rollout", "Stir the Pot"]],
  coreAnti2: [["Dead Bug", "Bird Dog"], ["RKC Plank", "Cable Pallof Press"], ["Stir the Pot", "Hollow Body Hold"]],
  coreFlex: [["Reverse Crunch", "McGill Curl-Up"], ["Hanging Knee Tuck", "Cable Crunch"], ["Hanging Leg Raise", "V-Up"]],
  coreFlex2: [["McGill Curl-Up", "Lying Leg Raise"], ["Lying Leg Raise", "V-Up"], ["V-Up", "Cable Crunch"]],
  coreRot: [["Side Plank", "Bird Dog"], ["Cable Woodchop", "Side Plank"], ["Cable Rotation", "Russian Twist"]],
  coreRot2: [["Bicycle Crunch", "Side Plank"], ["Russian Twist", "Bicycle Crunch"], ["Hanging Windshield Wiper", "Cable Woodchop"]],
  carry: [["Farmer's Carry", "Suitcase Carry"], ["Suitcase Carry", "Farmer's Carry"], ["Overhead Carry", "Suitcase Carry"]],
};

const DUMBBELL = {
  squat: [["Goblet Squat", "Goblet Box Squat"], ["Heel-Elevated Goblet Squat", "Goblet Squat"], ["Bulgarian Split Squat", "Single-Leg Box Squat"]],
  hinge: [["Dumbbell Romanian Deadlift", "Dumbbell Deadlift"], ["Dumbbell Romanian Deadlift", "Single-Leg Romanian Deadlift"], ["Single-Leg Romanian Deadlift", "Dumbbell Good Morning"]],
  lunge: [["Reverse Lunge", "Dumbbell Box Step-Up"], ["Walking Lunge", "Bulgarian Split Squat"], ["Step-Through Lunge", "Walking Lunge"]],
  glute: [["Curtsy Lunge", "Lateral Step-Up"], ["Curtsy Lunge", "Lateral Step-Up"], ["Lateral Step-Up", "Curtsy Lunge"]],
  calf: [["Single-Leg Calf Raise"], ["Single-Leg Calf Raise"], ["Single-Leg Calf Raise"]],
  hpush: [["Dumbbell Bench Press", "Single-Arm Dumbbell Floor Press"], ["Dumbbell Bench Press", "Incline Dumbbell Press"], ["Single-Arm Dumbbell Bench Press", "Dumbbell Bench Press (Alternating)"]],
  hpush2: [["Incline Dumbbell Press", "Dumbbell Bench Press"], ["Incline Dumbbell Press", "Incline Dumbbell Fly"], ["Incline Dumbbell Press (Alternating)", "Incline Dumbbell Fly"]],
  vpush: [["Dumbbell Shoulder Press"], ["Arnold Press", "Dumbbell Shoulder Press"], ["Single-Arm Overhead Press", "Arnold Press"]],
  hpull: [["Chest-Supported Row", "Single-Arm Dumbbell Row"], ["Single-Arm Dumbbell Row", "Chest-Supported Row"], ["Renegade Row", "Single-Arm Dumbbell Row"]],
  vpull: [["Dumbbell Pullover"], ["Dumbbell Pullover"], ["Dumbbell Pullover"]],
  delt: [["Lateral Raise"], ["Lateral Raise"], ["Cuban Press", "Lateral Raise"]],
  rearDelt: [["Rear Delt Fly", "Prone Y-Raise"], ["Rear Delt Fly", "Prone T-Raise"], ["Prone Y-Raise", "Rear Delt Fly"]],
  biceps: [["Dumbbell Curl", "Hammer Curl"], ["Hammer Curl", "Incline Dumbbell Curl"], ["Incline Dumbbell Curl", "Zottman Curl"]],
  triceps: [["Overhead Tricep Extension", "Dumbbell Kickback"], ["Overhead Tricep Extension", "Dumbbell Kickback"], ["Overhead Tricep Extension (One Arm)", "Dumbbell Kickback"]],
  core: [["Dead Bug", "Plank"], ["Suitcase Carry", "Dumbbell Side Bend"], ["Renegade Row", "Suitcase Carry"]],
  carry: [["Farmer's Carry"], ["Farmer's Carry", "Suitcase Carry"], ["Overhead Carry", "Farmer's Carry"]],
  combo: [["Reverse Lunge to Overhead Press", "Step-Up to Shoulder Press"], ["Dumbbell Thruster", "Reverse Lunge to Overhead Press"], ["Man Maker", "Devil Press"]],
};

const BARBELL = {
  squat: [["Back Squat", "Box Squat"], ["Back Squat", "Front Squat"], ["Pause Back Squat", "Front Squat"]],
  hinge: [["Romanian Deadlift", "Deadlift"], ["Deadlift", "Romanian Deadlift"], ["Deficit Deadlift", "Snatch-Grip Deadlift"]],
  lunge: [["Barbell Reverse Lunge", "Barbell Step-Up (Low Box)"], ["Barbell Walking Lunge", "Split Squat"], ["Barbell Bulgarian Split Squat", "Barbell Forward Lunge"]],
  glute: [["Hip Thrust"], ["Hip Thrust"], ["Hip Thrust"]],
  hamAcc: [["Barbell Good Morning"], ["Barbell Good Morning"], ["Snatch-Grip Romanian Deadlift", "Barbell Good Morning"]],
  hpush: [["Bench Press", "Floor Press"], ["Bench Press", "Incline Barbell Bench Press"], ["Paused Bench Press", "Incline Barbell Bench Press"]],
  hpush2: [["Floor Press", "Bench Press"], ["Incline Barbell Bench Press", "Floor Press"], ["Close-Grip Bench Press", "Larsen Press"]],
  vpush: [["Barbell Shoulder Press"], ["Barbell Shoulder Press", "Push Press"], ["Push Press", "Z Press"]],
  hpull: [["Bent-Over Row"], ["Bent-Over Row", "Pendlay Row"], ["Pendlay Row", "T-Bar Row"]],
  hpull2: [["Barbell Shrug"], ["Pendlay Row", "Barbell Shrug"], ["T-Bar Row", "Rack Pull"]],
  biceps: [["Barbell Curl"], ["Barbell Curl", "Reverse Barbell Curl"], ["Barbell Curl", "Reverse Barbell Curl"]],
  triceps: [["Close-Grip Bench Press"], ["Close-Grip Bench Press", "JM Press"], ["JM Press", "Close-Grip Bench Press"]],
  trap: [["Barbell Shrug"], ["Barbell Shrug"], ["Barbell Shrug"]],
  core: [["Plank", "Dead Bug"], ["Landmine Rotation", "RKC Plank"], ["Barbell Hollow Body Press", "Landmine Rotation"]],
  combo: [["Deadlift to Bent-Over Row"], ["Barbell Thruster", "Deadlift to Bent-Over Row"], ["Barbell Thruster", "Hang Power Clean"]],
};

const KETTLEBELL = {
  squat: [["Goblet Squat", "Goblet Box Squat"], ["Goblet Squat", "Heel-Elevated Goblet Squat"], ["Bulgarian Split Squat", "Heel-Elevated Goblet Squat"]],
  hinge: [["Kettlebell Deadlift", "Kettlebell Romanian Deadlift"], ["Kettlebell Swing", "Kettlebell Romanian Deadlift"], ["Alternating Single-Arm Kettlebell Swing", "Single-Leg Kettlebell Swing"]],
  power: [["Sumo Deadlift High Pull"], ["Kettlebell Clean", "Kettlebell Clean to Press"], ["Kettlebell Snatch", "Kettlebell Clean to Press"]],
  lunge: [["Reverse Lunge", "Lateral Step-Up"], ["Walking Lunge", "Reverse Lunge"], ["Step-Through Lunge", "Curtsy Lunge"]],
  hinge2: [["Kettlebell Romanian Deadlift"], ["Single-Leg Romanian Deadlift"], ["Single-Leg Romanian Deadlift"]],
  hpush: [["Push-Up (Incline)", "Kettlebell Floor Press (One Arm Holding)"], ["Kettlebell Floor Press (One Arm Holding)", "Push-Up"], ["Kettlebell Floor Press (One Arm Holding)", "Push-Up (Decline)"]],
  vpush: [["Single-Arm Overhead Press"], ["Single-Arm Overhead Press", "Kettlebell Clean to Press"], ["Kettlebell Clean to Press", "Single-Arm Overhead Press"]],
  hpull: [["Sumo Deadlift High Pull"], ["Renegade Row"], ["Renegade Row"]],
  vpull: [["Single-Arm Kettlebell Pullover"], ["Single-Arm Kettlebell Pullover"], ["Single-Arm Kettlebell Pullover"]],
  core: [["Dead Bug", "Plank"], ["Turkish Get-Up", "Suitcase Carry"], ["Turkish Get-Up", "Kettlebell Bottoms-Up Carry"]],
  carry: [["Farmer's Carry", "Kettlebell Bear Hug Carry"], ["Suitcase Carry", "Farmer's Carry"], ["Kettlebell Bottoms-Up Carry", "Overhead Carry"]],
  calf: [["Single-Leg Calf Raise"], ["Single-Leg Calf Raise"], ["Single-Leg Calf Raise"]],
};

const BODYWEIGHT = {
  squat: [["Bodyweight Squat", "Wall Sit"], ["Skater Squat (Assisted)", "Cossack Squat"], ["Pistol Squat", "Skater Squat"]],
  hinge: [["Glute Bridge", "Glute Bridge Walkout"], ["Single-Leg Glute Bridge", "Glute Bridge Walkout"], ["Nordic Hamstring Curl", "Single-Leg Hip Thrust"]],
  lunge: [["Lateral Lunge", "Step-Down"], ["Reverse Lunge to Step-Up", "Cossack Squat"], ["Cossack Squat", "Reverse Lunge to Step-Up"]],
  glute: [["Side-Lying Hip Abduction", "Glute Bridge (Feet Elevated)"], ["Single-Leg Hip Thrust", "Glute Bridge (Feet Elevated)"], ["Single-Leg Hip Thrust (Elevated)", "Single-Leg Glute Bridge (Elevated)"]],
  calf: [["Single-Leg Calf Raise"], ["Single-Leg Calf Raise"], ["Single-Leg Calf Raise (Elevated)"]],
  quadAcc: [["Wall Sit"], ["Step-Down", "Wall Sit"], ["Reverse Nordic", "Single-Leg Wall Sit"]],
  hpush: [["Push-Up (Incline)", "Push-Up (Eccentric Only)"], ["Push-Up", "Diamond Push-Up"], ["Push-Up (Decline)", "Spiderman Push-Up"]],
  vpush: [["Yoga Push-Up"], ["Pike Push-Up", "Yoga Push-Up"], ["Pike Push-Up", "Wall Handstand Hold"]],
  hpull: [["Inverted Row", "Superman Hold"], ["Inverted Row"], ["Inverted Row"]],
  vpull: [["Pull-Up (Assisted Eccentric)", "Dead Hang"], ["Chin-Up", "Pull-Up (Eccentric Tempo)"], ["Pull-Up", "Chin-Up"]],
  triceps: [["Bench Dip"], ["Diamond Push-Up", "Bench Dip"], ["Dip", "Diamond Push-Up"]],
  back: [["Superman Hold"], ["Parachuter", "Superman Hold"], ["Parachuter"]],
  core: [["Plank", "Dead Bug"], ["Hollow Body Hold", "Side Plank"], ["V-Up", "Hollow Body Hold"]],
  core2: [["Bird Dog", "Reverse Crunch"], ["Bicycle Crunch", "Lying Leg Raise"], ["Hanging Leg Raise", "Lying Leg Raise"]],
  cond: [["Mountain Climber"], ["Mountain Climber", "Bear Crawl"], ["Burpee with Broad Jump", "Mountain Climber"]],
};

const BAND = {
  squat: [["Banded Reverse Lunge", "Bodyweight Squat"], ["Spanish Squat (Isometric)", "Banded Forward Lunge"], ["Banded Step-Up (A Position)", "Spanish Squat (Isometric)"]],
  hinge: [["Band Good Morning"], ["Band Good Morning"], ["Band Good Morning"]],
  lunge: [["Banded Lateral Lunge"], ["Banded Forward Lunge", "Banded Lateral Lunge"], ["Banded Forward Lunge", "Banded Lateral Lunge"]],
  glute: [["Lateral Band Walk", "Banded Hip Abduction"], ["Banded X-Walk", "Banded Hip Abduction"], ["Banded X-Walk", "Lateral Band Walk"]],
  quadAcc: [["Terminal Knee Extension"], ["Terminal Knee Extension"], ["Terminal Knee Extension"]],
  hamAcc: [["Glute Bridge"], ["Single-Leg Glute Bridge"], ["Nordic Hamstring Curl (Banded)"]],
  hpush: [["Band Chest Press"], ["Band Single-Arm Chest Press", "Band Chest Press"], ["Band Single-Arm Chest Press", "Push-Up"]],
  chestAcc: [["Band Fly"], ["Band Fly"], ["Band Fly"]],
  vpush: [["Band Shoulder Flexion (V Raise)"], ["Band External Rotation Press", "Band Shoulder Flexion (V Raise)"], ["Band External Rotation Press", "Pike Push-Up"]],
  hpull: [["Band Row"], ["Band Single-Arm Row", "Band Row"], ["Band Single-Arm Row", "Band High Row"]],
  vpull: [["Band Pulldown"], ["Band Kneeling Pulldown", "Band Pulldown"], ["Band-Assisted Pull-Up", "Band Kneeling Pulldown"]],
  rearDelt: [["Band Pull-Apart", "Band Face Pull"], ["Band Face Pull", "Band Overhead Pull-Apart"], ["Band Overhead Pull-Apart", "Band Face Pull"]],
  triceps: [["Band Tricep Extension"], ["Band Overhead Tricep Extension", "Band Tricep Extension"], ["Band Overhead Tricep Extension", "Band Tricep Extension"]],
  core: [["Pallof Press", "Dead Bug (Banded)"], ["Pallof Press", "Band Rotation"], ["Band Rotation", "Bird Dog (Banded)"]],
};

const MACHINE = {
  squat: [["Leg Press", "Machine Hack Squat"], ["Machine Hack Squat", "Leg Press"], ["Belt Squat", "Machine Hack Squat"]],
  hinge: [["Back Extension", "Cable Pull-Through"], ["Cable Pull-Through", "Back Extension"], ["Glute Ham Raise", "Reverse Hyper"]],
  lunge: [["Single-Leg Leg Press"], ["Single-Leg Leg Press"], ["Single-Leg Belt Squat", "Single-Leg Leg Press"]],
  glute: [["Hip Abduction Machine", "Machine Hip Thrust"], ["Machine Hip Thrust", "Cable Kickback"], ["Machine Single-Leg Hip Thrust", "Machine Hip Thrust"]],
  quadAcc: [["Leg Extension"], ["Leg Extension", "Single-Leg Leg Extension"], ["Single-Leg Leg Extension", "Leg Extension"]],
  hamAcc: [["Seated Leg Curl", "Lying Leg Curl"], ["Lying Leg Curl", "Seated Leg Curl"], ["Single-Leg Lying Leg Curl", "Single-Leg Seated Leg Curl"]],
  calf: [["Seated Calf Raise", "Standing Calf Raise"], ["Standing Calf Raise", "Seated Calf Raise"], ["Leg Press Single-Leg Calf Raise", "Standing Calf Raise"]],
  hpush: [["Machine Chest Press"], ["Machine Chest Press", "Cable Single-Arm Chest Press"], ["Machine Single-Arm Chest Press", "Machine Chest Press"]],
  chestAcc: [["Machine Chest Fly", "Cable Fly"], ["Cable Fly", "Machine Chest Fly"], ["Cable Fly", "Machine Chest Fly"]],
  vpush: [["Machine Shoulder Press"], ["Machine Shoulder Press"], ["Machine Single-Arm Shoulder Press", "Machine Shoulder Press"]],
  hpull: [["Seated Cable Row"], ["Seated Cable Row", "Cable Single-Arm Row"], ["Cable Single-Arm Row", "Seated Cable Row"]],
  vpull: [["Lat Pulldown", "Assisted Pull-Up"], ["Lat Pulldown", "Assisted Pull-Up"], ["Lat Pulldown", "Straight-Arm Pulldown"]],
  rearDelt: [["Face Pull"], ["Face Pull"], ["Face Pull"]],
  biceps: [["Cable Curl"], ["Cable Curl"], ["Cable Curl"]],
  triceps: [["Tricep Rope Pushdown"], ["Tricep Rope Pushdown"], ["Tricep Rope Pushdown"]],
  core: [["Cable Pallof Press", "Cable Crunch"], ["Cable Woodchop", "Cable Pallof Press"], ["Cable Half-Kneeling Lift", "Cable Woodchop"]],
};

/* ------------------------------------------------------------------ building one day */

/**
 * One day from a template: an ordered list of slots, most important first. `mains` slots at the
 * front are the heavy lifts. `variant` picks the other option in each pool, so day B of a program
 * differs from day A. No exercise is used twice in a day.
 */
function buildDay({ pools, slots, mains, level, minutes, variant = 0, title, focus, warm, count, kit = {} }) {
  const n = count ?? COUNT[minutes][level];
  const seen = new Set();
  const picked = [];
  for (const [i, slot] of slots.entries()) {
    if (picked.length >= n) break;
    const options = pools[slot]?.[level];
    if (!options) throw new Error(`No pool "${slot}"`);
    const order = options.map((_, k) => options[(variant + k) % options.length]);
    const name = order.find((o) => !seen.has(o));
    if (!name) continue;
    seen.add(name);
    const role = i < mains ? "main" : slot === "power" || slot === "combo" ? "power" : COMPOUND.has(slot) && !kit.extraSet ? "secondary" : "accessory";
    picked.push({ name: known(name), role });
  }
  const short = minutes === 20;
  const exercises = picked.map((p, i) => {
    const d = dose(p.name, p.role, level, minutes, kit);
    // A short session pairs its exercises so four fit in the time.
    const pairStart = short && i % 2 === 0 && i + 1 < picked.length;
    return { exercise: p.name, sets: d.sets, reps: d.reps, load: d.load, rest: pairStart ? "0 s" : d.rest, note: i === 0 ? BUILD_UP : pairStart ? "Pair with the next exercise: one set of each, then rest." : null, supersetWithNext: pairStart };
  });
  return { title, focus, warmup: warmup(warm, minutes), exercises, care: [], skillNotes: null };
}

const AUDIENCE = "For anyone training on their own or filling a day. Load a lift once you can hold the weight and do the lift correctly and safely.";
const LEVEL_LINE = [
  "Beginner: simple exercises, lighter loads, and every set stopped well before the last possible rep.",
  "Intermediate: the main barbell and dumbbell lifts, with harder sets.",
  "Advanced: heavier main lifts, harder variations and more sets.",
];
/** The same three levels in words that fit any equipment. */
const KIT_LEVEL_LINE = [
  "Beginner: the simplest version of each movement, and every set stopped well before the last possible rep.",
  "Intermediate: harder versions and harder sets.",
  "Advanced: the hardest versions, with more work in each session.",
];
const TIME_LINE = {
  20: "About 20 minutes: a short warm-up, then four exercises done in pairs.",
  45: "About 45 minutes: warm-up, the main work, then accessory work.",
  60: "About 60 minutes: warm-up, the main work, then a full block of accessory work.",
};

function entry(name, note, weeks, daysPerWeek, blocks, extra = {}) {
  return {
    name,
    sport: null,
    seasonPhase: null,
    purposes: [],
    positions: [],
    joints: [],
    weeks,
    daysPerWeek,
    audience: AUDIENCE,
    note,
    blocks,
    positionLayers: {},
    girlsTeam: null,
    postSeason: null,
    evidence: [],
    ...extra,
  };
}
const single = (name, note, day) => entry(name, note, 1, 1, [{ name: "Workout", weeks: [1], lighterWeek: null, days: [day] }]);

/* ------------------------------------------------------------------ 1. body-area days (any gym) */

const AREAS = [
  { name: "Full Body", focus: "One lift for each big movement.", warm: "full", mains: 2, slots: ["squat", "hpush", "hpull", "hinge", "vpush", "vpull", "coreAnti", "carry"] },
  { name: "Upper Body", focus: "Pressing and pulling, balanced.", warm: "upper", mains: 2, slots: ["hpush", "hpull", "vpush", "vpull", "delt", "biceps", "triceps", "rearDelt"] },
  { name: "Lower Body", focus: "Squat, hinge and single-leg work.", warm: "lower", mains: 2, slots: ["squat", "hinge", "lunge", "hamAcc", "quadAcc", "calf", "glute", "coreAnti"] },
  { name: "Leg Day", focus: "Quads, hamstrings, glutes and calves.", warm: "lower", mains: 2, slots: ["squat", "hinge", "lunge", "quadAcc", "hamAcc", "glute", "calf", "gluteAcc"] },
  { name: "Chest Day", focus: "Chest first, triceps after.", warm: "upper", mains: 2, slots: ["hpush", "hpush2", "chestAcc", "triceps", "delt", "triceps2", "coreAnti", "rearDelt"] },
  { name: "Back Day", focus: "Pull-downs and rows, then the small back muscles.", warm: "upper", mains: 2, slots: ["vpull", "hpull", "hpull2", "latAcc", "rearDelt", "biceps", "lowback", "trap"] },
  { name: "Shoulder Day", focus: "Overhead pressing, then the sides and back of the shoulder.", warm: "upper", mains: 1, slots: ["vpush", "delt", "rearDelt", "vpush2", "trap", "triceps", "coreAnti", "hpull2"] },
  { name: "Arm Day", focus: "Biceps, triceps and forearms.", warm: "upper", mains: 0, slots: ["biceps", "triceps", "biceps2", "triceps2", "forearm", "biceps3", "triceps3", "rearDelt"] },
  { name: "Core Day", focus: "Bracing, bending and turning, then a carry.", warm: "core", mains: 0, slots: ["coreAnti", "coreFlex", "coreRot", "carry", "coreAnti2", "coreFlex2", "lowback", "coreRot2"] },
  { name: "Glute Day", focus: "Hip thrusts, hinges and single-leg work.", warm: "lower", mains: 2, slots: ["glute", "hinge", "lunge", "gluteAcc", "hamAcc", "lowback", "calf", "coreAnti"] },
  { name: "Push Day", focus: "Chest, shoulders and triceps.", warm: "upper", mains: 2, slots: ["hpush", "vpush", "hpush2", "delt", "triceps", "chestAcc", "triceps2", "coreAnti"] },
  { name: "Pull Day", focus: "Back, rear shoulders and biceps.", warm: "upper", mains: 2, slots: ["vpull", "hpull", "hpull2", "rearDelt", "biceps", "latAcc", "biceps2", "forearm"] },
  { name: "Accessory Day", focus: "The small muscles the big lifts leave out.", warm: "full", mains: 0, slots: ["delt", "biceps", "triceps", "rearDelt", "calf", "coreFlex", "forearm", "gluteAcc"] },
];

const singleDays = [];
for (const area of AREAS) {
  for (const [level, levelName] of LEVELS.entries()) {
    for (const minutes of MINUTES) {
      const day = buildDay({ pools: GYM, slots: area.slots, mains: area.mains, level, minutes, title: area.name, focus: area.focus, warm: area.warm });
      singleDays.push(single(`${area.name} (${levelName}, ${minutes} min)`, `${area.focus} ${TIME_LINE[minutes]} ${LEVEL_LINE[level]} One session: repeat it any week, and add a little weight or a rep when every set is finished cleanly.`, day));
    }
  }
}

/* ------------------------------------------------------------------ 2. one-piece-of-equipment days */

const KIT = [
  {
    name: "Dumbbell Only", pools: DUMBBELL, warm: { full: "full", upper: "upper", lower: "lower" },
    note: "Dumbbells only. A bench helps for the presses and rows; the floor works for a press if there is none.",
    full: { mains: 2, slots: ["squat", "hpush", "hpull", "hinge", "vpush", "lunge", "core", "carry"] },
    upper: { mains: 2, slots: ["hpush", "hpull", "vpush", "vpull", "delt", "biceps", "triceps", "rearDelt"] },
    lower: { mains: 2, slots: ["squat", "hinge", "lunge", "glute", "calf", "core", "carry", "combo"] },
  },
  {
    name: "Barbell Only", pools: BARBELL, warm: { full: "barbell", upper: "upper", lower: "barbell" },
    note: "A barbell, plates and a rack. A bench is used for the bench press; the floor press is the swap when there is none.",
    full: { mains: 3, slots: ["squat", "hpush", "hpull", "hinge", "vpush", "glute", "core", "biceps"] },
    upper: { mains: 2, slots: ["hpush", "hpull", "vpush", "hpull2", "hpush2", "biceps", "triceps", "core"] },
    lower: { mains: 2, slots: ["squat", "hinge", "lunge", "glute", "hamAcc", "core", "trap", "combo"] },
  },
  {
    name: "Kettlebell Only", pools: KETTLEBELL, warm: { full: "full", upper: "upper", lower: "lower" },
    note: "One or two kettlebells. Every lift here is done with the kettlebell, including the ones the library names for a dumbbell: hold it goblet style, at your side or overhead as the lift asks.",
    full: { mains: 2, slots: ["squat", "hinge", "vpush", "hpull", "power", "lunge", "core", "carry"] },
    upper: { mains: 1, slots: ["vpush", "hpull", "hpush", "vpull", "power", "core", "carry"] },
    lower: { mains: 2, slots: ["squat", "hinge", "lunge", "hinge2", "power", "calf", "carry", "core"] },
  },
  {
    name: "Bodyweight Only", pools: BODYWEIGHT, dose: { extraSet: true, load: "Bodyweight" }, warm: { full: "full", upper: "upper", lower: "lower" },
    note: "No weights. The pulling exercises use a pull-up bar or a sturdy table edge; leave them out if you have neither.",
    full: { mains: 0, slots: ["squat", "hpush", "hpull", "hinge", "vpush", "lunge", "core", "cond"] },
    upper: { mains: 0, slots: ["hpush", "vpull", "vpush", "hpull", "triceps", "core", "back", "core2"] },
    lower: { mains: 0, slots: ["squat", "hinge", "lunge", "glute", "quadAcc", "calf", "core", "cond"] },
  },
  {
    name: "Bands Only", pools: BAND, dose: { extraSet: true, load: "A band that leaves 2-3 good reps at the end" }, warm: { full: "band", upper: "band", lower: "band" },
    note: "Resistance bands and a solid anchor point. Make a set harder by stepping further from the anchor or using a thicker band.",
    full: { mains: 0, slots: ["squat", "hpush", "hpull", "hinge", "vpush", "vpull", "core", "glute"] },
    upper: { mains: 0, slots: ["hpush", "hpull", "vpush", "vpull", "rearDelt", "triceps", "chestAcc", "core"] },
    lower: { mains: 0, slots: ["squat", "hinge", "lunge", "glute", "quadAcc", "hamAcc", "core"] },
  },
  {
    name: "Machines and Cables Only", pools: MACHINE, warm: { full: "full", upper: "upper", lower: "lower" },
    note: "Machines and a cable stack only, for a gym where the free weights are taken or a day you want the weight guided.",
    full: { mains: 2, slots: ["squat", "hpush", "hpull", "hinge", "vpush", "vpull", "core", "glute"] },
    upper: { mains: 2, slots: ["hpush", "hpull", "vpush", "vpull", "rearDelt", "triceps", "chestAcc", "biceps"] },
    lower: { mains: 2, slots: ["squat", "hinge", "lunge", "glute", "quadAcc", "hamAcc", "calf", "core"] },
  },
];
const KIT_AREAS = [
  ["full", "Full Body", "One lift for each big movement."],
  ["upper", "Upper Body", "Pressing and pulling, balanced."],
  ["lower", "Lower Body", "Squat, hinge and single-leg work."],
];

const equipmentDays = [];
for (const kit of KIT) {
  for (const [key, areaName, focus] of KIT_AREAS) {
    for (const [level, levelName] of LEVELS.entries()) {
      for (const minutes of MINUTES) {
        const t = kit[key];
        const day = buildDay({ pools: kit.pools, slots: t.slots, mains: t.mains, level, minutes, title: `${kit.name}: ${areaName}`, focus, warm: kit.warm[key], kit: kit.dose });
        equipmentDays.push(single(`${kit.name} ${areaName} (${levelName}, ${minutes} min)`, `${kit.note} ${TIME_LINE[minutes]} ${KIT_LEVEL_LINE[level]}`, day));
      }
    }
  }
}

/* ------------------------------------------------------------------ 3. hand-written single days */

const X = (exercise, sets, reps, load, rest, note = null, supersetWithNext = false) => ({ exercise: known(exercise), sets, reps, load, rest, note, supersetWithNext });
const handDay = (title, focus, warm, exercises) => ({ title, focus, warmup: warm, exercises, care: [], skillNotes: null });
const lv = (level, b, i, a) => [b, i, a][level];

const otherDays = [];
for (const [level, levelName] of LEVELS.entries()) {
  // Olympic lifting
  otherDays.push(single(`Snatch Day (${levelName})`, lv(level,
    "Learn the snatch in pieces with an empty bar or a light one. Nothing here is heavy: every rep is practice of a position. About 45 minutes.",
    "The snatch from the hang and from the floor, then pulls and squats. About 60 minutes.",
    "Build to a heavy double in the snatch, then a hang or block variation, pulls and squats. About 75 minutes."),
    handDay("Snatch", lv(level, "Positions first; the bar stays light.", "Speed under the bar.", "Heavy doubles, crisp misses stop the set."), warmup("barbell", 45), lv(level, [
      X("Overhead Squat", 3, "5", "Empty bar or very light", "90 s", "Arms locked, bar over the middle of the foot."),
      X("Muscle Snatch", 3, "5", "Empty bar or very light", "90 s", "No dip under the bar; pull it high and press it out."),
      X("Hang Power Snatch", 5, "3", "Light: every rep fast and clean", "2 min", "Start at mid thigh."),
      X("Snatch Pull", 3, "5", "Light to moderate", "2 min", "Same start as the snatch; finish tall."),
      X("Back Squat", 3, "5", "Moderate: 3 reps left at the end", "2 min"),
      X("Plank", 3, "30 s", "Bodyweight", "45 s"),
    ], [
      X("Muscle Snatch", 2, "5", "Light", "60 s", "Part of the warm-up for the bar path."),
      X("Hang Snatch", 4, "3", "Moderate: every rep fast", "2 min"),
      X("Snatch", 5, "2", "Moderate to heavy: add weight while the reps stay clean", "2-3 min"),
      X("Snatch Pull", 4, "3", "A little heavier than the best snatch of the day", "2 min"),
      X("Overhead Squat", 3, "3", "Moderate", "2 min"),
      X("Front Squat", 4, "4", "Moderate to heavy: 2 reps left", "2-3 min"),
      X("Hanging Knee Tuck", 3, "10", "Bodyweight", "60 s"),
    ], [
      X("Snatch Balance", 3, "2", "Light to moderate", "90 s", "Fast feet, locked arms."),
      X("Snatch", 6, "2", "Build to a heavy double for the day", "3 min", "Stop adding weight after two misses."),
      X("Hang Snatch", 4, "2", "About four fifths of the day's best snatch", "2-3 min"),
      X("Snatch Pull", 4, "3", "Heavier than the best snatch of the day", "2-3 min"),
      X("Back Squat", 4, "3", "Heavy: 1-2 reps left", "3 min"),
      X("Snatch-Grip Romanian Deadlift", 3, "6", "Moderate", "2 min"),
      X("Hanging Leg Raise", 3, "10", "Bodyweight", "60 s"),
    ]))));

  otherDays.push(single(`Clean and Jerk Day (${levelName})`, lv(level,
    "Learn the clean and the jerk in pieces with an empty bar or a light one. Every rep is practice of a position. About 45 minutes.",
    "Cleans from the hang, the full clean and jerk, then pulls and squats. About 60 minutes.",
    "Build to a heavy clean and jerk, then pause cleans, jerks, pulls and squats. About 75 minutes."),
    handDay("Clean and jerk", lv(level, "Positions first; the bar stays light.", "A strong rack and a fast drive.", "Heavy singles, crisp misses stop the set."), warmup("barbell", 45), lv(level, [
      X("Muscle Clean", 3, "5", "Empty bar or very light", "90 s", "Elbows through fast."),
      X("Hang Power Clean", 5, "3", "Light: every rep fast and clean", "2 min", "Start at mid thigh."),
      X("Front Squat", 3, "5", "Light to moderate", "2 min", "Elbows high the whole way."),
      X("Push Press", 3, "5", "Light", "2 min", "Dip straight down, drive straight up."),
      X("Clean Pull", 3, "5", "Light to moderate", "2 min"),
      X("Plank", 3, "30 s", "Bodyweight", "45 s"),
    ], [
      X("Muscle Clean", 2, "5", "Light", "60 s"),
      X("Hang Clean", 4, "3", "Moderate: every rep fast", "2 min"),
      X("Clean & Jerk", 5, "1 clean and 1 jerk", "Moderate to heavy: add weight while the reps stay clean", "2-3 min"),
      X("Push Jerk", 3, "3", "Moderate", "2 min"),
      X("Clean Pull", 4, "3", "A little heavier than the best clean of the day", "2 min"),
      X("Front Squat", 4, "4", "Moderate to heavy: 2 reps left", "2-3 min"),
      X("Hanging Knee Tuck", 3, "10", "Bodyweight", "60 s"),
    ], [
      X("Jerk Balance", 3, "3", "Light to moderate", "90 s"),
      X("Clean & Jerk", 6, "1 clean and 1 jerk", "Build to a heavy single for the day", "3 min", "Stop adding weight after two misses."),
      X("Pause Clean", 4, "2", "About four fifths of the day's best clean", "2-3 min", "Two-second pause at the knee."),
      X("Split Jerk", 4, "2", "Heavy, from the rack", "2-3 min"),
      X("Clean Pull", 4, "3", "Heavier than the best clean of the day", "2-3 min"),
      X("Front Squat", 5, "2", "Heavy: 1 rep left", "3 min"),
      X("Hanging Leg Raise", 3, "10", "Bodyweight", "60 s"),
    ]))));

  // Conditioning
  otherDays.push(single(`Conditioning Day (${levelName}, 30 min)`, lv(level,
    "Easy-to-learn moves in short rounds with plenty of rest. You should be able to talk between rounds.",
    "Intervals on a machine, then a circuit. Hard breathing, steady form.",
    "Hard intervals and a loaded circuit. Keep every rep clean when tired; stop a round when form slips."),
    handDay("Conditioning", "Work, rest, repeat.", warmup("full", 20), lv(level, [
      X("Easy Stationary Bike (Return to Activity)", 1, "5 min easy", "Easy pace", "60 s"),
      X("Jump Rope", 5, "30 s", "Bodyweight", "60 s", "Step over an imaginary rope if you trip."),
      X("Bodyweight Squat", 4, "12", "Bodyweight", "0 s", "Pair with the next exercise.", true),
      X("Mountain Climber", 4, "20 s", "Bodyweight", "60 s"),
      X("Farmer's Carry", 4, "20 m", "Light to moderate", "60 s"),
    ], [
      X("Rowing Machine Intervals", 6, "45 s hard, 75 s easy", "Hard but repeatable", "Built in"),
      X("Kettlebell Swing", 4, "15", "Moderate", "0 s", "Pair with the next exercise.", true),
      X("Push-Up to Shoulder Tap", 4, "8", "Bodyweight", "0 s", "Then straight to the next exercise.", true),
      X("Mountain Climber", 4, "30 s", "Bodyweight", "75 s"),
      X("Sled Push", 4, "20 m", "Moderate", "75 s"),
    ], [
      X("Assault Bike Intervals", 8, "20 s all out, 100 s easy", "All out on the work", "Built in"),
      X("Dumbbell Thruster", 5, "10", "Moderate", "0 s", "Pair with the next exercise.", true),
      X("Burpee with Broad Jump", 5, "6", "Bodyweight", "0 s", "Then straight to the next exercise.", true),
      X("Kettlebell Swing", 5, "15", "Heavy", "90 s"),
      X("Sled Push", 5, "20 m", "Heavy", "90 s"),
    ]))));

  // Speed and agility
  otherDays.push(single(`Speed and Agility Day (${levelName})`, lv(level,
    "Running drills and short, easy changes of direction. Full rest between reps: this is about moving well, not getting tired. About 30 minutes.",
    "Sprint drills, short sprints and planned cuts. Full rest between reps. About 40 minutes.",
    "Sprint drills, timed shuttles and hard cuts. Full rest between reps, and stop when the reps slow down. About 45 minutes."),
    handDay("Speed and agility", "Fast and fresh: walk back and rest fully between reps.", [
      W("Warm-Up Jog with Direction Changes", 1, null, 180), W("High Knees", 2, "15 m"), W("Butt Kicks", 2, "15 m"), W("Leg Swings (Front-Back and Side)", 1, "10 each"), W("Carioca", 2, "15 m each way"),
    ], lv(level, [
      X("A-Skip", 3, "15 m", "Bodyweight", "45 s"),
      X("Wall Sprint Drill", 3, "5 each side", "Bodyweight", "60 s", "Tall body, lean from the ankles."),
      X("Ladder Drill", 4, "1 pass", "Bodyweight", "45 s"),
      X("Lateral Shuffle", 4, "10 m each way", "Bodyweight", "60 s"),
      X("Sprint-to-Stop Deceleration Drill", 4, "3", "About three quarters speed", "90 s", "Short braking steps, hips low."),
    ], [
      X("A-Skip", 3, "15 m", "Bodyweight", "45 s"),
      X("B-Skip", 3, "15 m", "Bodyweight", "45 s"),
      X("Wall Sprint Drill", 3, "6 each side", "Bodyweight", "60 s"),
      X("Shuttle Run", 5, "1", "Fast", "90 s"),
      X("Planned 45-Degree Cut", 4, "3 each side", "Fast", "90 s", "Plant foot under the hip, knee over the toes."),
      X("Cone Shuttle Drill", 4, "1", "Fast", "90 s"),
    ], [
      X("A-Skip", 3, "15 m", "Bodyweight", "45 s"),
      X("B-Skip", 3, "15 m", "Bodyweight", "45 s"),
      X("Sled Sprint", 4, "15 m", "Light sled: stay fast", "2 min"),
      X("Pro Agility Shuttle", 6, "1", "All out", "2 min"),
      X("Planned 45-Degree Cut", 5, "3 each side", "All out", "90 s"),
      X("Shuttle Run", 5, "1", "All out", "2 min"),
    ]))));

  // Jumps
  otherDays.push(single(`Jump Day (${levelName})`, lv(level,
    "Learn to land first, then jump. Every landing is quiet and held for two seconds. About 25 minutes.",
    "Jumps up, out and sideways, with full rest between sets. About 35 minutes.",
    "Depth jumps, repeated jumps and bounds. Few reps, full effort, full rest. About 40 minutes."),
    handDay("Jumps", "Quality over tiredness: rest fully and stop when the jumps get lower.", warmup("lower", 45), lv(level, [
      X("Drop Landing and Stick (Two-Foot)", 3, "5", "Bodyweight", "60 s", "Step off a low box; land quietly, knees over toes."),
      X("Squat Jump to Stick", 3, "5", "Bodyweight", "90 s"),
      X("Box Jump", 4, "4", "Low box", "90 s", "Step down, do not jump down."),
      X("Lateral Hop and Stick", 3, "4 each side", "Bodyweight", "90 s"),
      X("Single-Leg Calf Raise", 2, "10 each side", "Bodyweight", "45 s"),
    ], [
      X("Countermovement Jump", 4, "5", "Bodyweight", "90 s"),
      X("Box Jump", 4, "4", "Medium box", "2 min", "Step down, do not jump down."),
      X("Broad Jump", 4, "4", "Bodyweight", "2 min", "Stick each landing."),
      X("Lateral Bound", 3, "5 each side", "Bodyweight", "2 min"),
      X("Single-Leg Forward Hop and Stick", 3, "4 each side", "Bodyweight", "90 s"),
    ], [
      X("Depth Jump", 4, "4", "Low to medium box", "2-3 min", "Off the ground as fast as you can."),
      X("Approach Jump", 4, "3", "Bodyweight", "2 min"),
      X("Repeated Broad Jump", 4, "3 jumps", "Bodyweight", "2-3 min"),
      X("Bounding", 4, "20 m", "Bodyweight", "2-3 min"),
      X("Single-Leg Hop", 3, "5 each side", "Bodyweight", "2 min"),
      X("Hex Bar Jump", 3, "4", "Light", "2 min"),
    ]))));

  // Circuit
  for (const minutes of [20, 45]) {
    const rounds = minutes === 20 ? lv(level, 3, 4, 4) : lv(level, 4, 5, 6);
    const C = (exercise, reps, load, last = false) => X(exercise, rounds, reps, load, last ? lv(level, "90 s", "75 s", "60 s") : "0 s", last ? "That is one round. Rest, then start the next." : "Straight to the next exercise.", !last);
    const moves = lv(level, [
      C("Goblet Squat", "12", "Light"), C("Push-Up (Incline)", "10", "Bodyweight"), C("Seated Cable Row", "12", "Light"), C("Glute Bridge", "15", "Bodyweight"), C("Dead Bug", "8 each side", "Bodyweight", true),
    ], [
      C("Goblet Squat", "12", "Moderate"), C("Push-Up", "12", "Bodyweight"), C("Single-Arm Dumbbell Row", "10 each side", "Moderate"), C("Kettlebell Swing", "15", "Moderate"), C("Reverse Lunge", "8 each side", "Light"), C("Mountain Climber", "30 s", "Bodyweight", true),
    ], [
      C("Front Squat", "8", "Moderate"), C("Pull-Up", "6-8", "Bodyweight"), C("Dumbbell Thruster", "10", "Moderate"), C("Kettlebell Swing", "15", "Heavy"), C("Push-Up (Decline)", "12", "Bodyweight"), C("Hanging Knee Tuck", "12", "Bodyweight", true),
    ]);
    otherDays.push(single(`Full Body Circuit (${levelName}, ${minutes} min)`, `${rounds} rounds of one circuit: each exercise once, straight into the next, then rest. Lighter loads than a normal lifting day, less standing around. ${LEVEL_LINE[level]}`, handDay("Circuit", `${rounds} rounds. Rest only at the end of a round.`, warmup("full", 20), moves)));
  }

  // Finishers
  otherDays.push(single(`Core Finisher (${levelName}, 10 min)`, "A short block for the end of any workout. Three exercises, back to back.", handDay("Core finisher", "Add it after any workout.", [], lv(level, [
    X("Plank", 3, "20 s", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Dead Bug", 3, "6 each side", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Reverse Crunch", 3, "10", "Bodyweight", "60 s"),
  ], [
    X("Hollow Body Hold", 3, "30 s", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Side Plank", 3, "30 s each side", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Lying Leg Raise", 3, "12", "Bodyweight", "60 s"),
  ], [
    X("Ab Wheel Rollout", 3, "10", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Hanging Leg Raise", 3, "10", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Side Plank", 3, "45 s each side", "Bodyweight", "60 s"),
  ]))));
  otherDays.push(single(`Arm Finisher (${levelName}, 10 min)`, "A short block for the end of any workout. Biceps and triceps, paired.", handDay("Arm finisher", "Add it after any workout.", [], lv(level, [
    X("Dumbbell Curl", 3, "12", "Light", "0 s", "Pair with the next exercise.", true), X("Tricep Rope Pushdown", 3, "12", "Light", "60 s"),
  ], [
    X("Hammer Curl", 3, "12", "Moderate", "0 s", "Pair with the next exercise.", true), X("Overhead Tricep Extension", 3, "12", "Moderate", "60 s"), X("Barbell Curl", 2, "15", "Light", "0 s", "Pair with the next exercise.", true), X("Bench Dip", 2, "15", "Bodyweight", "60 s"),
  ], [
    X("Barbell Curl", 4, "10", "Moderate to heavy", "0 s", "Pair with the next exercise.", true), X("Skull Crusher", 4, "10", "Moderate to heavy", "60 s"), X("Incline Dumbbell Curl", 3, "12", "Moderate", "0 s", "Pair with the next exercise.", true), X("Dip", 3, "As many good reps as you can", "Bodyweight", "60 s"),
  ]))));
  otherDays.push(single(`Conditioning Finisher (${levelName}, 10 min)`, "A short, hard block for the end of any workout.", handDay("Conditioning finisher", "Add it after any workout.", [], lv(level, [
    X("Jump Rope", 5, "30 s", "Bodyweight", "60 s", "Step over an imaginary rope if you trip."),
  ], [
    X("Kettlebell Swing", 5, "15", "Moderate", "0 s", "Pair with the next exercise.", true), X("Mountain Climber", 5, "30 s", "Bodyweight", "60 s"),
  ], [
    X("Assault Bike Intervals", 6, "20 s all out, 70 s easy", "All out on the work", "Built in"),
  ]))));
}

// One-level days
otherDays.push(single("Recovery and Mobility Day (20 min)", "An easy day for between hard sessions or when you are sore. Nothing here should hurt or leave you tired. Move slowly and breathe.",
  handDay("Recovery and mobility", "Slow and easy. Hold each stretch only as long as it feels good.", [
    W("Cat-Cow", 1, "10"), W("World's Greatest Stretch", 1, "4 each"), W("90/90 Hip Switch", 1, "6 each side"), W("Open Book Stretch", 1, "8 each side"),
    W("Couch Stretch", 1, null, 45, "Each side."), W("Pigeon Stretch", 1, null, 45, "Each side."), W("Downward Dog", 1, null, 40), W("Child's Pose", 1, null, 60),
    W("Foam Roll Thoracic Spine", 1, null, 60), W("Foam Roll Quads", 1, null, 60), W("Deep Squat Hold", 1, null, 45),
  ], [])));
otherDays.push(single("Light Day (30 min)", "For a tired day, or the day before something hard. Every set stops a long way short of hard: you should finish feeling better than when you started.",
  handDay("Light full body", "Half effort on everything.", warmup("full", 45), [
    X("Goblet Squat", 2, "10", "Light: about half of what you would normally use", "60 s"), X("Push-Up (Incline)", 2, "10", "Bodyweight", "60 s"), X("Seated Cable Row", 2, "12", "Light", "60 s"),
    X("Glute Bridge", 2, "15", "Bodyweight", "45 s"), X("Band Pull-Apart", 2, "15", "Light band", "45 s"), X("Plank", 2, "20 s", "Bodyweight", "45 s"),
  ])));
otherDays.push(single("Hotel Room Workout (20 min)", "No equipment and very little floor. Four rounds of five moves.",
  handDay("Hotel room", "Four rounds. Rest a minute between rounds.", warmup("full", 20), [
    X("Bodyweight Squat", 4, "15", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Push-Up", 4, "10", "Bodyweight", "0 s", "Hands on the bed or a chair to make it easier.", true),
    X("Reverse Lunge to Step-Up", 4, "8 each side", "Bodyweight", "0 s", "Use a sturdy chair or step.", true), X("Plank", 4, "30 s", "Bodyweight", "0 s", "Straight to the next exercise.", true), X("Glute Bridge", 4, "15", "Bodyweight", "60 s"),
  ])));

/* ------------------------------------------------------------------ 4. multi-week programs */

const PROGRESS = [
  "Use the same weight until every set is finished with good reps left, then add the smallest amount you can.",
  "Add a little weight or one rep a week on the main lifts while every set is clean.",
  "Push the main lifts each week; keep one good rep in hand on every set.",
];
const LIGHTER = "Lighter week: one set fewer on every lift and a little less weight. You should leave fresher than you came.";
const block = (name, weeks, days, note = null) => ({ name, weeks, lighterWeek: weeks.length >= 3 ? weeks[weeks.length - 1] : null, lighterWeekNote: weeks.length >= 3 ? LIGHTER : null, note, days });
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const area = (n) => AREAS.find((a) => a.name === n);
const gymDay = (areaName, level, title, variant, minutes = 45) => {
  const a = area(areaName);
  return buildDay({ pools: GYM, slots: a.slots, mains: a.mains, level, minutes, variant, title, focus: a.focus, warm: a.warm });
};

const programs = [];
for (const [level, levelName] of LEVELS.entries()) {
  const splits = [
    { name: "Full Body, 2 Days a Week", days: [["Full Body", "Day 1: Full body A", 0], ["Full Body", "Day 2: Full body B", 1]], why: "Two full-body days, with a day or two of rest between them." },
    { name: "Full Body, 3 Days a Week", days: [["Full Body", "Day 1: Full body A", 0], ["Full Body", "Day 2: Full body B", 1], ["Full Body", "Day 3: Full body C", 2]], why: "Three full-body days on alternate days." },
    { name: "Upper and Lower, 4 Days a Week", days: [["Upper Body", "Day 1: Upper A", 0], ["Lower Body", "Day 2: Lower A", 0], ["Upper Body", "Day 3: Upper B", 1], ["Lower Body", "Day 4: Lower B", 1]], why: "Two upper days and two lower days: upper, lower, rest, upper, lower." },
    { name: "Push, Pull, Legs, 3 Days a Week", days: [["Push Day", "Day 1: Push", 0], ["Pull Day", "Day 2: Pull", 0], ["Leg Day", "Day 3: Legs", 0]], why: "One pushing day, one pulling day and one leg day." },
    { name: "5 Days a Week", days: [["Push Day", "Day 1: Push", 0], ["Pull Day", "Day 2: Pull", 0], ["Leg Day", "Day 3: Legs", 0], ["Upper Body", "Day 4: Upper", 1], ["Lower Body", "Day 5: Lower", 1]], why: "Push, pull, legs, then an upper day and a lower day." },
  ];
  for (const s of splits) {
    const days = () => s.days.map(([a, title, v]) => gymDay(a, level, title, v));
    programs.push(entry(`${s.name} (${levelName})`, `Six weeks. ${s.why} ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 3 and 6 are lighter.`, 6, s.days.length, [
      block("Weeks 1-3", [1, 2, 3], days()),
      block("Weeks 4-6", [4, 5, 6], days(), "Start a little heavier than week 2."),
    ]));
  }

  // Build Muscle: four days, higher reps, 60-minute sessions.
  const muscle = () => [
    gymDay("Chest Day", level, "Day 1: Chest and triceps", 0, 60), gymDay("Back Day", level, "Day 2: Back and biceps", 0, 60),
    gymDay("Leg Day", level, "Day 3: Legs", 0, 60),
    buildDay({ pools: GYM, slots: ["vpush", "delt", "biceps", "triceps", "rearDelt", "biceps2", "triceps2", "forearm"], mains: 1, level, minutes: 60, title: "Day 4: Shoulders and arms", focus: "Overhead pressing, then the shoulders, biceps and triceps.", warm: "upper" }),
  ].map((d) => ({ ...d, exercises: d.exercises.map((e, i) => (i < 2 && /^\d/.test(e.reps) && !/ s|m\b/.test(e.reps) ? { ...e, reps: ["10-12", "8-10", "6-10"][level] + (/each side/.test(e.reps) ? " each side" : "") } : e)) }));
  programs.push(entry(`Build Muscle (${levelName})`, `Eight weeks, four days a week, one muscle area a day. More reps and more sets than a strength program, with shorter rests. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 4 and 8 are lighter.`, 8, 4, [
    block("Block 1: Weeks 1-4", range(1, 4), muscle()),
    block("Block 2: Weeks 5-8", range(5, 8), muscle(), "Start each lift a little heavier than week 3."),
  ]));

  // Get Stronger: three days built around the squat, the bench press and the deadlift.
  const strongDay = (title, focus, warm, main, mainNote, rest) => handDay(title, focus, warmup(warm, 45), [
    X(main, lv(level, 3, 4, 5), lv(level, "5", "5", "3"), lv(level, "Moderate: 3 good reps left on every set", "Heavy: 2 reps left", "Heavy: 1 rep left"), lv(level, "2 min", "3 min", "3-4 min"), `${BUILD_UP} ${mainNote}`),
    ...rest,
  ]);
  const acc = (name, reps = lv(level, "10", "8", "8")) => X(name, 3, reps + (unilateral(name) && !HOLD.test(name) ? " each side" : ""), lv(level, "Light to moderate", "Moderate: 2 reps left", "Moderate to heavy: 2 reps left"), "90 s");
  const strong = () => [
    strongDay("Day 1: Squat", "The squat first, then single-leg and trunk work.", "lower", lv(level, "Goblet Squat", "Back Squat", "Back Squat"), "Same depth on every rep.", [
      acc(lv(level, "Dumbbell Romanian Deadlift", "Romanian Deadlift", "Romanian Deadlift")), acc(lv(level, "Reverse Lunge", "Bulgarian Split Squat", "Barbell Bulgarian Split Squat")), acc(lv(level, "Lying Leg Curl", "Seated Leg Curl", "Glute Ham Raise")), X(lv(level, "Plank", "RKC Plank", "Ab Wheel Rollout"), 3, lv(level, "30 s", "30 s", "10"), "Bodyweight", "60 s"),
    ]),
    strongDay("Day 2: Press", "The bench press first, then rows and shoulders.", "upper", lv(level, "Dumbbell Bench Press", "Bench Press", "Bench Press"), "Shoulder blades back and down, feet planted.", [
      acc(lv(level, "Seated Cable Row", "Bent-Over Row", "Pendlay Row")), acc(lv(level, "Dumbbell Shoulder Press", "Barbell Shoulder Press", "Push Press")), acc(lv(level, "Lat Pulldown", "Pull-Up", "Pull-Up"), lv(level, "10", "6-8", "6-8")), acc(lv(level, "Tricep Rope Pushdown", "Skull Crusher", "Close-Grip Bench Press")), acc("Face Pull", "15"),
    ]),
    strongDay("Day 3: Deadlift", "The deadlift first, then legs and back.", "lower", lv(level, "Hex Bar Deadlift", "Deadlift", "Deadlift"), "Flat back; push the floor away.", [
      acc(lv(level, "Leg Press", "Front Squat", "Front Squat")), acc(lv(level, "Chest-Supported Row", "Single-Arm Dumbbell Row", "T-Bar Row")), acc(lv(level, "Glute Bridge", "Hip Thrust", "Hip Thrust")), acc(lv(level, "Back Extension", "Back Extension", "Barbell Good Morning")), X(lv(level, "Farmer's Carry", "Suitcase Carry", "Farmer's Carry"), 3, lv(level, "20 m", "30 m each side", "40 m"), lv(level, "Light to moderate", "Moderate", "Heavy"), "60 s"),
    ]),
  ];
  programs.push(entry(`Get Stronger (${levelName})`, `Eight weeks, three days a week, each built around one big lift: squat, press, deadlift. Fewer reps, longer rests, heavier weight. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 4 and 8 are lighter.`, 8, 3, [
    block("Block 1: Weeks 1-4", range(1, 4), strong()),
    block("Block 2: Weeks 5-8", range(5, 8), strong(), "Start each main lift a little heavier than week 3."),
  ]));

  // Powerlifting
  const pl = () => [
    strongDay("Day 1: Squat", "Competition squat, then squat support work.", "barbell", "Back Squat", "Walk out, brace, hit depth.", [acc(lv(level, "Box Squat", "Pause Back Squat", "Pause Back Squat"), lv(level, "5", "4", "3")), acc(lv(level, "Leg Press", "Bulgarian Split Squat", "Front Squat")), acc("Seated Leg Curl", "10"), X("Plank", 3, lv(level, "30 s", "40 s", "60 s"), "Bodyweight", "60 s")]),
    strongDay("Day 2: Bench press", "Competition bench press, then pressing and upper-back work.", "upper", "Bench Press", "Pause each rep on the chest for a count of one.", [acc(lv(level, "Floor Press", "Close-Grip Bench Press", "Paused Bench Press"), lv(level, "8", "6", "4")), acc(lv(level, "Seated Cable Row", "Bent-Over Row", "Pendlay Row")), acc(lv(level, "Dumbbell Shoulder Press", "Barbell Shoulder Press", "Barbell Shoulder Press")), acc("Tricep Rope Pushdown", "12"), acc("Face Pull", "15")]),
    strongDay("Day 3: Deadlift", "Competition deadlift, then back and hip work.", "barbell", "Deadlift", "Reset on the floor every rep.", [acc(lv(level, "Romanian Deadlift", "Romanian Deadlift", "Deficit Deadlift"), lv(level, "8", "6", "4")), acc(lv(level, "Lat Pulldown", "Pull-Up", "Pull-Up"), lv(level, "10", "6-8", "6-8")), acc("Hip Thrust", "8"), acc("Back Extension", "12")]),
    strongDay("Day 4: Second bench day", "Lighter bench press for practice, then shoulders and arms.", "upper", lv(level, "Bench Press", "Incline Barbell Bench Press", "Close-Grip Bench Press"), "Lighter than day 2: every rep the same.", [acc(lv(level, "Chest-Supported Row", "Single-Arm Dumbbell Row", "T-Bar Row")), acc("Lateral Raise", "12"), acc(lv(level, "Dumbbell Curl", "Barbell Curl", "Barbell Curl"), "10"), acc(lv(level, "Overhead Tricep Extension", "Skull Crusher", "JM Press"), "10")]),
  ];
  programs.push(entry(`Powerlifting (${levelName})`, `Eight weeks, four days a week, built on the squat, bench press and deadlift as they are done in competition. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 4 and 8 are lighter. Run the Test Week after it to see where you stand.`, 8, 4, [
    block("Block 1: Weeks 1-4", range(1, 4), pl()),
    block("Block 2: Weeks 5-8", range(5, 8), pl(), "Start each main lift a little heavier than week 3 and drop one rep from each main set."),
  ]));

  // Olympic weightlifting
  const byName = (n) => otherDays.find((p) => p.name === n).blocks[0].days[0];
  const mixed = handDay("Day 3: Both lifts and strength", lv(level, "Light practice of both lifts, then squats and pulls.", "Power versions of both lifts, then strength.", "Heavy power versions, then heavy squats."), warmup("barbell", 45), lv(level, [
    X("Hang Power Snatch", 4, "3", "Light: every rep fast and clean", "2 min", BUILD_UP), X("Hang Power Clean", 4, "3", "Light: every rep fast and clean", "2 min"), X("Push Press", 3, "5", "Light to moderate", "2 min"), X("Front Squat", 3, "5", "Light to moderate", "2 min"), X("Romanian Deadlift", 3, "8", "Light to moderate", "90 s"), X("Dead Bug", 3, "8 each side", "Bodyweight", "45 s"),
  ], [
    X("Power Snatch", 5, "2", "Moderate: every rep fast", "2 min", BUILD_UP), X("Power Clean", 5, "2", "Moderate: every rep fast", "2 min"), X("Push Jerk", 4, "3", "Moderate", "2 min"), X("Back Squat", 4, "5", "Moderate to heavy: 2 reps left", "3 min"), X("Romanian Deadlift", 3, "6", "Moderate", "2 min"), X("Hanging Knee Tuck", 3, "10", "Bodyweight", "60 s"),
  ], [
    X("Power Snatch", 5, "2", "Heavy for the power version", "2-3 min", BUILD_UP), X("Power Clean", 5, "2", "Heavy for the power version", "2-3 min"), X("Split Jerk", 4, "2", "Heavy, from the rack", "2-3 min"), X("Back Squat", 5, "3", "Heavy: 1-2 reps left", "3 min"), X("Clean High Pull", 3, "4", "Heavy", "2 min"), X("Hanging Leg Raise", 3, "10", "Bodyweight", "60 s"),
  ]));
  const oly = () => [
    { ...byName(`Snatch Day (${levelName})`), title: "Day 1: Snatch" },
    { ...byName(`Clean and Jerk Day (${levelName})`), title: "Day 2: Clean and jerk" },
    mixed,
  ];
  programs.push(entry(`Olympic Weightlifting (${levelName})`, `Eight weeks, three days a week: a snatch day, a clean and jerk day, and a day with both. ${lv(level, "The whole program is technique with a light bar; weight goes on only when the positions look the same every rep.", "The full lifts from the hang and the floor, with pulls and squats behind them.", "Heavy doubles and singles, variations for weak positions, and heavy squats.")} Weeks 4 and 8 are lighter. A coach's eye on these lifts is worth more than any written plan.`, 8, 3, [
    block("Block 1: Weeks 1-4", range(1, 4), oly()),
    block("Block 2: Weeks 5-8", range(5, 8), oly(), "Same sessions, a little heavier where the positions have held."),
  ]));

  // 30-day challenge
  const challenge = () => [
    gymDay("Full Body", level, "Day 1: Full body", 0), gymDay("Upper Body", level, "Day 2: Upper body", 0), gymDay("Lower Body", level, "Day 3: Lower body", 0),
    { ...gymDay("Core Day", level, "Day 4: Core", 0, 20), title: "Day 4: Core and a walk", focus: "A short core session, then 20-30 minutes of easy walking." },
    gymDay("Full Body", level, "Day 5: Full body again", 1),
  ];
  programs.push(entry(`30-Day Challenge (${levelName})`, `Four weeks, five days a week, then you are done. The sessions repeat each week so the only thing that changes is how well you do them. ${LEVEL_LINE[level]} Take two rest days a week, spaced out.`, 4, 5, [
    { name: "Weeks 1-4", weeks: [1, 2, 3, 4], lighterWeek: null, lighterWeekNote: null, note: "No lighter week: it is only four weeks. Add a rep or a little weight each week.", days: challenge() },
  ]));

  // GOAL PROGRAMS (2027-01-01).
  const anyDay = (n) => [...singleDays, ...otherDays].find((p) => p.name === n).blocks[0].days[0];

  // Lean and Strong: lifting kept heavy, with two conditioning days.
  const lean = () => [
    gymDay("Full Body", level, "Day 1: Full body A", 0),
    { ...anyDay(`Conditioning Day (${levelName}, 30 min)`), title: "Day 2: Conditioning" },
    gymDay("Full Body", level, "Day 3: Full body B", 1),
    { ...anyDay(`Conditioning Day (${levelName}, 30 min)`), title: "Day 4: Conditioning" },
  ];
  programs.push(entry(`Lean and Strong (${levelName})`, `Eight weeks, four days a week: two full-body lifting days and two conditioning days. The lifting stays heavy so strength is kept while you lean out; what you eat decides how much comes off. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 4 and 8 are lighter.`, 8, 4, [
    block("Block 1: Weeks 1-4", range(1, 4), lean()),
    block("Block 2: Weeks 5-8", range(5, 8), lean(), "Start each lift a little heavier than week 3."),
  ]));

  // Three short sessions a week, for a busy stretch.
  const short = () => [0, 1, 2].map((v) => gymDay("Full Body", level, `Day ${v + 1}: Full body ${"ABC"[v]}`, v, 20));
  programs.push(entry(`Three 20-Minute Sessions a Week (${levelName})`, `Six weeks, three days a week, twenty minutes each. One lift for each big movement and nothing else, for a stretch when time is short. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 3 and 6 are lighter.`, 6, 3, [
    block("Weeks 1-3", [1, 2, 3], short()),
    block("Weeks 4-6", [4, 5, 6], short(), "Start a little heavier than week 2."),
  ]));

  // Add-on blocks: two short sessions a week on top of whatever else is being done.
  for (const [areaName, label] of [["Arm Day", "Arms"], ["Glute Day", "Glutes"], ["Core Day", "Core"], ["Shoulder Day", "Shoulders"]]) {
    const addOn = () => [gymDay(areaName, level, `Day 1: ${label} A`, 0, 20), gymDay(areaName, level, `Day 2: ${label} B`, 1, 20)];
    programs.push(entry(`${label} Add-On (${levelName})`, `Four weeks, two twenty-minute sessions a week, to add to whatever else you are doing. Put them after a workout or on a day off. ${LEVEL_LINE[level]}`, 4, 2, [
      { name: "Weeks 1-4", weeks: [1, 2, 3, 4], lighterWeek: null, lighterWeekNote: null, note: "Add a rep or a little weight each week.", days: addOn() },
    ]));
  }

  // One-lift focus: the lift twice a week, the rest of the body once. Not for a first program.
  if (level > 0) {
    const focusOn = [
      {
        name: "Bigger Bench Press", other: ["Lower Body", "Day 2: Lower body"],
        days: () => [
          strongDay("Day 1: Heavy bench press", "The bench press heavy, then pressing and upper-back work.", "upper", "Bench Press", "Shoulder blades back and down, feet planted.", [acc("Close-Grip Bench Press", lv(level, "8", "6", "5")), acc("Seated Cable Row"), acc("Dumbbell Shoulder Press"), acc("Tricep Rope Pushdown", "12")]),
          strongDay("Day 3: Paused bench press", "A lighter bench press with a pause, then rows and triceps.", "upper", "Paused Bench Press", "Lighter than day 1. Pause each rep on the chest for a count of one.", [acc("Dumbbell Bench Press"), acc("Single-Arm Dumbbell Row"), acc("Face Pull", "15"), acc("Dip", "8")]),
        ],
      },
      {
        name: "Bigger Squat", other: ["Upper Body", "Day 2: Upper body"],
        days: () => [
          strongDay("Day 1: Heavy squat", "The squat heavy, then single-leg and hamstring work.", "barbell", "Back Squat", "Same depth on every rep.", [acc("Pause Back Squat", lv(level, "5", "4", "3")), acc("Bulgarian Split Squat"), acc("Seated Leg Curl"), acc("Back Extension", "10")]),
          strongDay("Day 3: Front squat", "A lighter squat day with the bar in front, then hips and legs.", "barbell", "Front Squat", "Lighter than day 1. Elbows high the whole way.", [acc("Romanian Deadlift"), acc("Leg Press", "10"), acc("Hip Thrust")]),
        ],
      },
      {
        name: "Bigger Deadlift", other: ["Upper Body", "Day 2: Upper body"],
        days: () => [
          strongDay("Day 1: Heavy deadlift", "The deadlift heavy, then back and hip work.", "barbell", "Deadlift", "Flat back; push the floor away. Reset on the floor every rep.", [acc("Romanian Deadlift"), acc("Lat Pulldown", "10"), acc("Hip Thrust"), acc("Back Extension", "10")]),
          strongDay("Day 3: Deadlift variation", "A lighter pull that trains the part of the lift that is hardest, then legs and rows.", "barbell", lv(level, "Rack Pull", "Rack Pull", "Deficit Deadlift"), "Lighter than day 1. Every rep the same.", [acc("Front Squat", lv(level, "6", "5", "5")), acc("Single-Arm Dumbbell Row"), acc("Glute Bridge", "12")]),
        ],
      },
    ];
    for (const f of focusOn) {
      const days = () => { const [heavy, light] = f.days(); return [heavy, gymDay(f.other[0], level, f.other[1], 0), light]; };
      programs.push(entry(`${f.name} (${levelName})`, `Six weeks, three days a week. The lift is trained twice a week, once heavy and once lighter, and the rest of the body once. For somebody who already does the lift well. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 3 and 6 are lighter.`, 6, 3, [
        block("Weeks 1-3", [1, 2, 3], days()),
        block("Weeks 4-6", [4, 5, 6], days(), "Start the heavy day a little heavier than week 2."),
      ]));
    }
  }

  // MORE PROGRAMS (2027-01-01): a trip, a season, a general athlete, and running with lifting.
  const noWeights = KIT.find((k) => k.name === "Bodyweight Only");
  const trip = (key, title, variant) => buildDay({ pools: noWeights.pools, slots: noWeights[key].slots, mains: noWeights[key].mains, level, minutes: 20, variant, title, focus: KIT_AREAS.find((k) => k[0] === key)[2], warm: noWeights.warm[key], kit: noWeights.dose });
  programs.push(entry(`Travel Program (${levelName})`, `Two weeks, four days a week, twenty minutes each, with no equipment. For a hotel room, a park or a spare room. ${KIT_LEVEL_LINE[level]} Do it again for as long as the trip lasts.`, 2, 4, [
    { name: "Weeks 1-2", weeks: [1, 2], lighterWeek: null, lighterWeekNote: null, note: "Add a rep to each set in the second week.", days: [trip("full", "Day 1: Full body", 0), trip("upper", "Day 2: Upper body", 0), trip("lower", "Day 3: Lower body", 0), trip("full", "Day 4: Full body again", 1)] },
  ]));

  const keep = () => [gymDay("Full Body", level, "Day 1: Full body A", 0), gymDay("Full Body", level, "Day 2: Full body B", 1)];
  programs.push(entry(`In-Season Maintenance, 2 Days a Week (${levelName})`, `Six weeks, two days a week, for a season when games and practice take most of the week. The weight stays up and the amount of work comes down, so strength is kept without adding soreness. Put a day of rest between a session and a game. ${LEVEL_LINE[level]}`, 6, 2, [
    block("Weeks 1-3", [1, 2, 3], keep(), "Keep the weight where it was at the end of the off-season. Do not chase new numbers in season."),
    block("Weeks 4-6", [4, 5, 6], keep(), "Same weights. If a week has extra games, do one session and skip the other."),
  ]));

  const athlete = () => [
    gymDay("Full Body", level, "Day 1: Full body A", 0),
    { ...anyDay(`Speed and Agility Day (${levelName})`), title: "Day 2: Speed and agility" },
    gymDay("Full Body", level, "Day 3: Full body B", 1),
    { ...anyDay(`Jump Day (${levelName})`), title: "Day 4: Jumps" },
  ];
  programs.push(entry(`General Athlete Off-Season (${levelName})`, `Eight weeks, four days a week, for an athlete who plays more than one sport or is between seasons: two lifting days, a speed and agility day and a jump day. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 4 and 8 are lighter.`, 8, 4, [
    block("Block 1: Weeks 1-4", range(1, 4), athlete()),
    block("Block 2: Weeks 5-8", range(5, 8), athlete(), "Start each lift a little heavier than week 3."),
  ]));

  const runLift = () => [
    gymDay("Upper Body", level, "Day 1: Upper body", 0),
    { ...anyDay(`Conditioning Day (${levelName}, 30 min)`), title: "Day 2: Conditioning" },
    gymDay("Lower Body", level, "Day 3: Lower body", 0),
    gymDay("Full Body", level, "Day 4: Full body", 1),
  ];
  programs.push(entry(`Run and Lift (${levelName})`, `Eight weeks, four days a week, for somebody who runs as well as lifts: three lifting days and a conditioning day. Do your runs on the other days, and keep an easy run, not a hard one, the day before the lower-body day. ${LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 4 and 8 are lighter.`, 8, 4, [
    block("Block 1: Weeks 1-4", range(1, 4), runLift()),
    block("Block 2: Weeks 5-8", range(5, 8), runLift(), "Start each lift a little heavier than week 3."),
  ]));

  // One-piece-of-equipment programs: three days a week.
  for (const kit of KIT) {
    const kd = (key, title, variant) => buildDay({ pools: kit.pools, slots: kit[key].slots, mains: kit[key].mains, level, minutes: 45, variant, title, focus: KIT_AREAS.find((k) => k[0] === key)[2], warm: kit.warm[key], kit: kit.dose });
    const days = () => [kd("full", "Day 1: Full body", 0), kd("upper", "Day 2: Upper body", 1), kd("lower", "Day 3: Lower body", 1)];
    programs.push(entry(`${kit.name} Program (${levelName})`, `Six weeks, three days a week. ${kit.note} ${KIT_LEVEL_LINE[level]} ${PROGRESS[level]} Weeks 3 and 6 are lighter.`, 6, 3, [
      block("Weeks 1-3", [1, 2, 3], days()),
      block("Weeks 4-6", [4, 5, 6], days(), "Start a little harder than week 2: more weight, a thicker band, or a slower lowering."),
    ]));
  }
}

// Single-level programs
const B = 0;
const first8 = (variant, withBar) => [
  buildDay({ pools: withBar ? { ...GYM, squat: [["Back Squat", "Goblet Squat"]], hpush: [["Bench Press", "Dumbbell Bench Press"]], hinge: [["Romanian Deadlift", "Hex Bar Deadlift"]] } : GYM, slots: area("Full Body").slots, mains: 2, level: B, minutes: 45, variant, title: "Day 1: Full body A", focus: "Squat, push, pull.", warm: "full" }),
  buildDay({ pools: GYM, slots: ["hinge", "vpush", "vpull", "lunge", "coreAnti", "carry"], mains: 2, level: B, minutes: 45, variant, title: "Day 2: Full body B", focus: "Hinge, press overhead, pull down.", warm: "full" }),
  buildDay({ pools: GYM, slots: ["squat", "hpull", "hpush2", "glute", "coreFlex", "rearDelt"], mains: 2, level: B, minutes: 45, variant: variant + 1, title: "Day 3: Full body C", focus: "A second look at the same movements.", warm: "full" }),
];
programs.push(entry("First 8 Weeks (Beginner)", "For someone who has never lifted, or not for years. Three days a week on alternate days. The first four weeks use machines, dumbbells and your own body weight to learn the movements; the second four bring in the barbell for the squat, the bench press and the Romanian deadlift. Every set stops with three good reps left. Add weight only when every rep looks the same. Weeks 4 and 8 are lighter.", 8, 3, [
  block("Block 1: Learn the movements", range(1, 4), first8(0, false), "Light weights. The goal is the same good rep every time."),
  block("Block 2: Meet the barbell", range(5, 8), first8(0, true), "The barbell lifts start with the empty bar."),
]));
const testDay = (title, lift, note, after) => handDay(title, "Work up to one heavy set of 3-5 good reps. Not an all-out single.", warmup("barbell", 45), [
  X(lift, 6, "5, 5, 3, 3, then 1-2 sets of 3-5", "Add weight each set. The last set is the heaviest you can do for 3-5 clean reps", "2-3 min", `${note} Write down the weight and reps of your best set: that is your starting number.`),
  ...after,
]);
programs.push(entry("Test Week: Find Your Starting Weights", "One week, three days, with a rest day between each. Each day works up to one heavy set of three to five good reps in one lift, which gives you a number to base later programs on. It is not an all-out one-rep test, and a rep that changes shape does not count. Rest well the day before each session.", 1, 3, [
  { name: "Test week", weeks: [1], lighterWeek: null, days: [
    testDay("Day 1: Squat", "Back Squat", "Same depth every rep.", [X("Seated Leg Curl", 2, "10", "Light", "60 s"), X("Plank", 2, "30 s", "Bodyweight", "45 s")]),
    testDay("Day 2: Bench press", "Bench Press", "Have someone stand behind the bar, or set the safety bars.", [X("Seated Cable Row", 2, "10", "Light", "60 s"), X("Face Pull", 2, "15", "Light", "45 s")]),
    testDay("Day 3: Deadlift", "Deadlift", "Flat back on every rep; stop the day it rounds.", [X("Lat Pulldown", 2, "10", "Light", "60 s"), X("Dead Bug", 2, "8 each side", "Bodyweight", "45 s")]),
  ] },
]));
const back = (variant) => [0, 1, 2].map((d) => buildDay({ pools: GYM, slots: area("Full Body").slots, mains: 0, level: B, minutes: 45, variant: variant + d, title: `Day ${d + 1}: Full body`, focus: "Easy sets. Leave wanting more.", warm: "full", count: 5 }));
programs.push(entry("Back From Time Off", "Two weeks for coming back after a break of a few weeks or more. Three easy full-body days a week. Week 1 uses about half of what you used before the break; week 2 about three quarters. Soreness should be mild. This is for a break from training, not for coming back from an injury: after an injury, a clinician decides when to start and when to move on.", 2, 3, [
  { name: "Week 1: About half", weeks: [1], lighterWeek: null, note: "About half of your old weights. Every set should feel easy.", days: back(0) },
  { name: "Week 2: About three quarters", weeks: [2], lighterWeek: null, note: "About three quarters of your old weights.", days: back(1) },
]));
programs.push(entry("Deload Week", "One easy week to put between hard blocks of training, or to use when everything feels heavy. Three days. Same kinds of lifts as a normal week, about two thirds of the weight, and fewer sets. You should finish the week feeling fresh.", 1, 3, [
  { name: "Easy week", weeks: [1], lighterWeek: null, note: "About two thirds of your normal weights. Stop every set early.", days: back(0).map((d, i) => ({ ...d, title: `Day ${i + 1}: Easy full body` })) },
]));

// First pull-up and first push-up: one level, three days a week.
const easy = "As much help as you need to finish every rep";
const pullDays = () => [
  handDay("Day 1: Hang and pull with help", "Grip and hanging first, then pull-ups with a band.", warmup("upper", 45), [
    X("Dead Hang", 3, "20-30 s", "Body weight", "60 s", "Shoulders down, away from the ears."),
    X("Band-Assisted Pull-Up", 4, "5", easy, "90 s", "Chin over the bar on every rep."),
    X("Inverted Row", 3, "8", "Body weight: walk the feet forward to make it harder", "90 s"),
    X("Lat Pulldown", 3, "10", "Moderate: 2 reps left", "90 s"),
    X("Hollow Body Hold", 3, "20 s", "Body weight", "45 s"),
  ]),
  handDay("Day 2: The way down", "Lowering yourself slowly builds the strength to pull up.", warmup("upper", 45), [
    X("Active Hang", 3, "8", "Body weight", "60 s", "Hang, then pull the shoulders down without bending the arms."),
    X("Pull-Up (Assisted Eccentric)", 4, "3", "Body weight on the way down", "2 min", "Start at the top and lower for a count of five."),
    X("Seated Cable Row", 3, "10", "Moderate: 2 reps left", "90 s"),
    X("Hammer Curl", 3, "12", "Light to moderate", "60 s"),
    X("Plank", 3, "30 s", "Body weight", "45 s"),
  ]),
  handDay("Day 3: Hold the top", "Holding the top position, then more pulling with help.", warmup("upper", 45), [
    X("Pull-Up (Isometric Hold)", 3, "10 s", "Body weight", "90 s", "Chin over the bar. Step or jump up to get there."),
    X("Assisted Pull-Up", 4, "6", easy, "90 s"),
    X("Single-Arm Dumbbell Row", 3, "10 each side", "Moderate: 2 reps left", "60 s"),
    X("Face Pull", 3, "15", "Light", "60 s"),
    X("Hanging Knee Tuck", 3, "8", "Body weight", "60 s"),
  ]),
];
programs.push(entry("First Pull-Up (Beginner)", "Eight weeks, three days a week, for somebody who cannot do a pull-up yet. Hanging, lowering slowly, holding the top and pulling with help. Use less help as the weeks go on. Weeks 4 and 8 are lighter.", 8, 3, [
  block("Block 1: Weeks 1-4", range(1, 4), pullDays()),
  block("Block 2: Weeks 5-8", range(5, 8), pullDays(), "Use a thinner band or less help than in block 1. In week 8, try one pull-up with no help before the session, while you are fresh."),
]));

const pushDays = () => [
  handDay("Day 1: Hands raised", "Push-ups with the hands on a bench, then pressing and trunk work.", warmup("upper", 45), [
    X("Push-Up (Incline)", 4, "6-8", "Body weight: lower the hands as it gets easy", "90 s", "A straight line from head to heels."),
    X("Dumbbell Bench Press", 3, "10", "Moderate: 2 reps left", "90 s"),
    X("Plank", 3, "30 s", "Body weight", "45 s"),
    X("Tricep Rope Pushdown", 3, "12", "Light to moderate", "60 s"),
    X("Band Pull-Apart", 3, "15", "Light band", "45 s"),
  ]),
  handDay("Day 2: The way down", "Lowering yourself slowly to the floor builds the strength to push back up.", warmup("upper", 45), [
    X("Push-Up (Eccentric Only)", 4, "4", "Body weight on the way down", "90 s", "Lower for a count of five, then come up from the knees."),
    X("Dumbbell Shoulder Press", 3, "10", "Moderate: 2 reps left", "90 s"),
    X("High Plank Shoulder Tap", 3, "10 each side", "Body weight", "60 s"),
    X("Seated Cable Row", 3, "10", "Moderate: 2 reps left", "90 s"),
    X("Bench Dip", 3, "8", "Body weight", "60 s"),
  ]),
  handDay("Day 3: Hold and repeat", "Holding the bottom position, then more push-ups with the hands raised.", warmup("upper", 45), [
    X("Push-Up (Isometric Hold)", 3, "10 s", "Body weight", "60 s", "Hold just above the floor."),
    X("Push-Up (Incline)", 3, "8-10", "Body weight: lower the hands as it gets easy", "90 s"),
    X("Dumbbell Bench Press", 3, "8", "Moderate: 2 reps left", "90 s"),
    X("Plank", 3, "40 s", "Body weight", "45 s"),
    X("Face Pull", 3, "15", "Light", "60 s"),
  ]),
];
programs.push(entry("First Push-Up (Beginner)", "Six weeks, three days a week, for somebody who cannot do a push-up from the floor yet. Push-ups with the hands raised, lowering slowly and holding the bottom. Lower the hands a little each week. Weeks 3 and 6 are lighter.", 6, 3, [
  block("Weeks 1-3", [1, 2, 3], pushDays()),
  block("Weeks 4-6", [4, 5, 6], pushDays(), "Lower the hands from where they were in week 2. In week 6, try one push-up from the floor before the session, while you are fresh."),
]));

// Mobility, a desk reset, and preparing for a test day: one level each, written by hand.
const ease = "Easy: move, do not force";
const M = (exercise, reps, note = null) => X(exercise, 2, reps, ease, "15 s", note);
const mobilityDays = () => [
  handDay("Day 1: Hips", "Ten minutes for the hips.", [], [M("Hip CARs", "5 each side", "Slow circles, as big as you can control."), M("90/90 Hip Switch", "8"), M("Frog Stretch", "45 s"), M("Pigeon Stretch", "45 s each side"), M("Couch Stretch", "45 s each side")]),
  handDay("Day 2: Shoulders and upper back", "Ten minutes for the shoulders and the upper back.", [], [M("Shoulder CARs", "5 each side"), M("Foam Roll Thoracic Spine", "60 s"), M("Quadruped Thoracic Rotation", "8 each side"), M("Doorway Chest Stretch", "45 s"), M("Band Pull-Apart", "15")]),
  handDay("Day 3: Whole body", "Ten minutes from head to foot.", [], [M("World's Greatest Stretch", "5 each side"), M("Cat-Cow", "10"), M("Deep Squat Hold", "45 s"), M("Scorpion Stretch", "6 each side"), M("Child's Pose", "60 s")]),
  handDay("Day 4: Legs and ankles", "Ten minutes for the ankles, quads and hamstrings.", [], [M("Ankle CARs", "8 each side"), M("Standing Quad Stretch", "45 s each side"), M("Lying Hamstring Stretch", "45 s each side"), M("Cossack Squat", "6 each side"), M("Deep Squat Hold", "45 s")]),
  handDay("Day 5: Desk reset", "Ten minutes to undo a day of sitting.", [], [M("Chin Tuck", "10"), M("Doorway Chest Stretch", "45 s"), M("Cat-Cow", "10"), M("Couch Stretch", "45 s each side"), M("Band Pull-Apart", "15")]),
];
programs.push(entry("Daily Mobility, 10 Minutes", "Four weeks, five days a week, ten minutes a day, with no weights. A different part of the body each day. Do it on its own, before a workout or at the end of the day. It is general mobility work, not treatment for an injury.", 4, 5, [
  { name: "Weeks 1-4", weeks: [1, 2, 3, 4], lighterWeek: null, lighterWeekNote: null, note: "Same drills each week. Go a little further into each position as it gets easier, never into pain.", days: mobilityDays() },
]));

const deskDays = () => [
  handDay("Day 1: Upper back and shoulders", "Open the chest, then strengthen the upper back.", warmup("upper", 20), [M("Chin Tuck", "10"), M("Doorway Chest Stretch", "45 s"), X("Face Pull", 3, "15", "Light", "60 s"), X("Seated Cable Row", 3, "12", "Light to moderate", "60 s", "Pause with the shoulder blades together."), X("Band Pull-Apart", 3, "15", "Light band", "45 s")]),
  handDay("Day 2: Hips and trunk", "Open the hips, then work the glutes and the trunk.", warmup("lower", 20), [M("Couch Stretch", "45 s each side"), M("90/90 Hip Switch", "8"), X("Glute Bridge", 3, "12", "Body weight", "45 s", "Pause at the top."), X("Dead Bug", 3, "8 each side", "Body weight", "45 s"), X("Bird Dog", 3, "8 each side", "Body weight", "45 s")]),
  handDay("Day 3: Whole body", "A little of everything, then a carry to finish.", warmup("full", 20), [M("Cat-Cow", "10"), M("World's Greatest Stretch", "5 each side"), X("Goblet Squat", 3, "10", "Light to moderate", "60 s"), X("Single-Arm Dumbbell Row", 3, "10 each side", "Light to moderate", "60 s"), X("Farmer's Carry", 3, "40 yd", "Moderate: stand tall", "60 s")]),
];
programs.push(entry("Desk Worker Reset", "Four weeks, three days a week, about twenty minutes each, for somebody who sits most of the day. Each session opens what sitting shortens and strengthens what it leaves out. It is general training, not treatment for pain.", 4, 3, [
  { name: "Weeks 1-4", weeks: [1, 2, 3, 4], lighterWeek: null, lighterWeekNote: null, note: "Add a rep or a little weight each week on the strength exercises.", days: deskDays() },
]));

const combineDays = () => [
  handDay("Day 1: Speed and power", "Shuttle and broad jump practice while fresh, then power and leg strength.", warmup("full", 45), [
    X("Pro Agility Shuttle", 6, "1", "Full speed", "2 min", "Time every one. Stay low through each turn."),
    X("Broad Jump", 5, "3", "Body weight: stick every landing", "90 s"),
    X("Hang Power Clean", 5, "3", "Moderate: every rep fast", "2 min", BUILD_UP),
    X("Back Squat", 4, "5", "Heavy: 2 reps left", "3 min"),
    X("Sled Push", 4, "20 yd", "Heavy enough to lean into", "2 min"),
  ]),
  handDay("Day 2: Upper body strength", "Heavy bench press, then pulling and shoulders.", warmup("upper", 45), [
    X("Bench Press", 5, "5", "Heavy: 2 reps left", "3 min", BUILD_UP),
    X("Pull-Up", 4, "6", "Body weight, or with help to finish the reps", "2 min"),
    X("Dumbbell Shoulder Press", 3, "8", "Moderate: 2 reps left", "90 s"),
    X("Single-Arm Dumbbell Row", 3, "10 each side", "Moderate: 2 reps left", "60 s"),
    X("Face Pull", 3, "15", "Light", "60 s"),
  ]),
  handDay("Day 3: Jumps and agility", "Vertical jump practice and change of direction, then pulling from the floor.", warmup("full", 45), [
    X("Countermovement Jump", 5, "3", "Body weight: jump as high as you can every rep", "90 s"),
    X("Box Jump", 4, "3", "Body weight: land soft", "90 s"),
    X("Lateral Bound", 3, "5 each side", "Body weight: stick the landing", "60 s"),
    X("Pro Agility Shuttle", 4, "1", "Full speed", "2 min"),
    X("Hex Bar Deadlift", 4, "4", "Heavy: 2 reps left", "3 min", BUILD_UP),
    X("Walking Lunge", 3, "8 each side", "Moderate", "90 s"),
  ]),
  handDay("Day 4: Bench reps and trunk", "Bench press for reps, as the test asks, then arms and trunk.", warmup("upper", 45), [
    X("Bench Press", 3, "8-10", "The weight your test uses, or lighter until you can do 8", "3 min", `${BUILD_UP} Every rep touches the chest and locks out, as it is judged on test day.`),
    X("Lat Pulldown", 3, "10", "Moderate: 2 reps left", "90 s"),
    X("Dip", 3, "8", "Body weight", "90 s"),
    X("Hanging Leg Raise", 3, "10", "Body weight", "60 s"),
    X("Farmer's Carry", 3, "40 yd", "Heavy: stand tall", "90 s"),
  ]),
];
programs.push(entry("Combine Prep (Intermediate)", "Six weeks, four days a week, for a testing day with a shuttle, a broad jump, a vertical jump and bench press for reps. The tests are practiced while you are fresh, then the strength behind them is trained. Run your sprints on a track or field on two of the other days. For somebody who already lifts. Weeks 3 and 6 are lighter.", 6, 4, [
  block("Weeks 1-3", [1, 2, 3], combineDays()),
  block("Weeks 4-6", [4, 5, 6], combineDays(), "Start each lift a little heavier than week 2. In week 6 do the tests only, at full effort, with long rests."),
]));

const testDays = () => [
  handDay("Day 1: Push, pull and hold", "The test movements first, then legs and intervals.", warmup("full", 45), [
    X("Push-Up", 4, "Stop 2 short of your most", "Body weight", "90 s", "Chest to the floor, arms straight at the top. Use Push-Up (Incline) if the floor is too hard yet."),
    X("Assisted Pull-Up", 4, "5", "As much help as you need to finish every rep", "90 s"),
    X("Plank", 3, "45 s", "Body weight", "60 s"),
    X("Goblet Squat", 3, "10", "Light to moderate", "90 s"),
    X("Rowing Machine Intervals", 6, "1 min hard", "Hard but repeatable", "60 s"),
  ]),
  handDay("Day 2: Conditioning", "Intervals, then legs and trunk.", warmup("lower", 45), [
    X("Assault Bike Intervals", 8, "30 s hard", "Hard but repeatable", "60 s"),
    X("Mountain Climber", 3, "30 s", "Body weight", "45 s"),
    X("Walking Lunge", 3, "10 each side", "Body weight", "60 s"),
    X("Dead Bug", 3, "10 each side", "Body weight", "45 s"),
    X("Farmer's Carry", 3, "40 yd", "Moderate: stand tall", "60 s"),
  ]),
  handDay("Day 3: More reps", "Easier versions for more reps, then a jump rope finish.", warmup("upper", 45), [
    X("Push-Up (Incline)", 3, "12", "Body weight", "60 s"),
    X("Inverted Row", 4, "8", "Body weight", "90 s"),
    X("Hanging Knee Tuck", 3, "10", "Body weight", "60 s"),
    X("Glute Bridge", 3, "12", "Body weight", "45 s"),
    X("Jump Rope", 5, "1 min", "Steady", "30 s"),
  ]),
];
programs.push(entry("Fitness Test Prep (Beginner)", "Eight weeks, three days a week, for a fitness test with push-ups, pull-ups, a plank and a run. The test movements are practiced every week and the run is trained with intervals. Do one or two easy runs on the other days. Weeks 4 and 8 are lighter.", 8, 3, [
  block("Block 1: Weeks 1-4", range(1, 4), testDays()),
  block("Block 2: Weeks 5-8", range(5, 8), testDays(), "Add a rep to each set from where block 1 ended. In week 8, do the whole test once, at full effort, in place of day 1."),
]));

/* ------------------------------------------------------------------ write */

if (missing.size > 0) {
  console.error(`NOT WRITTEN. ${missing.size} names are not in the library:\n  ${[...missing].join("\n  ")}`);
  process.exit(1);
}
const all = [...singleDays, ...equipmentDays, ...otherDays, ...programs];
const dupes = all.map((p) => p.name).filter((n, i, a) => a.indexOf(n) !== i);
if (dupes.length > 0) {
  console.error(`NOT WRITTEN. Duplicate program names: ${dupes.join(", ")}`);
  process.exit(1);
}
const put = (file, group, list) => writeFileSync(join(OUT, file), `${JSON.stringify({ group, programs: list }, null, 1)}\n`);
put("group-k-single-days.json", "group-k-single-days", [...singleDays, ...otherDays]);
put("group-l-equipment-days.json", "group-l-equipment-days", equipmentDays);
put("group-m-programs.json", "group-m-programs", programs);
console.log(`Wrote ${singleDays.length} body-area days, ${otherDays.length} other single days, ${equipmentDays.length} equipment days and ${programs.length} programs (${all.length} in all), using ${used.size} library exercises.`);
