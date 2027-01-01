/**
 * A WORKOUT ASKED FOR IN A SENTENCE (2026-12-31).
 *
 * "I have 20 minutes and dumbbells", "build me a leg workout", and after one is shown, "make it
 * shorter", "no barbell today", "swap the lunges". This reads such a sentence into the Workout
 * Picker's own choices with no AI, so Hardy and the AI coach hand the person the same session the
 * picker page would build, and it costs nothing to answer.
 *
 * A sentence that mentions pain or an injury is read like any other (Scott, 2027-01-01: warn, do
 * not block). The caller adds INJURY_NOTICE to its answer when mentionsPainOrInjury says so. Plain
 * soreness is not on the list. A body part named in the sentence ("my knee hurts") still leaves
 * that kind of movement out, as "nothing on my knees" does.
 *
 * What it does not read, on purpose: a request for a program of several weeks (the picker builds
 * one session). That returns null.
 *
 * The word patterns are data, in workout-picker-rules.json under "request".
 */
import RULES from "./workout-picker-rules.json";
import {
  ALL_PICKER_EQUIPMENT,
  everyMatchOf,
  namePattern as pattern,
  PICKER_MINUTES,
  type PickerAreaId,
  type PickerChoices,
  type PickerEquipId,
  type PickerGoalId,
  type PickerLevel,
  type PickerMinutes,
  type PickerSkipId,
} from "./workout-picker";

const WORDS = RULES.request;
const byName = <K extends string>(table: Record<string, string>): { id: K; test: RegExp }[] => Object.entries(table).map(([id, source]) => ({ id: id as K, test: pattern(source) }));

const ASKS_FOR_A_WORKOUT = pattern(WORDS.asksForAWorkout);
const ASKS_WHAT_TODAY = pattern(WORDS.asksWhatToday);
const IS_A_PROGRAM = pattern(WORDS.isAProgram);
const PAIN_OR_INJURY = pattern(WORDS.painOrInjury);
const URGENT = pattern(WORDS.urgent);
const CLAUSE_BREAK = pattern(WORDS.clauseBreak);
const MINUTES = pattern(WORDS.minutes);
const EQUIPMENT = byName<PickerEquipId>(WORDS.equipment);
const AREAS = byName<PickerAreaId>(WORDS.area);
const LEVELS = byName<string>(WORDS.level);
const GOALS = byName<PickerGoalId>(WORDS.goal);
const SKIPS = byName<PickerSkipId>(WORDS.skip);
/** Body parts whose mere mention means "leave those movements out": "nothing on my knees". */
const SKIPS_BY_MENTION: PickerSkipId[] = ["knees", "lowback"];
const SIMPLE = {
  hour: pattern(WORDS.hour),
  halfHour: pattern(WORDS.halfHour),
  quick: pattern(WORDS.quick),
  shorter: pattern(WORDS.shorter),
  longer: pattern(WORDS.longer),
  easier: pattern(WORDS.easier),
  harder: pattern(WORDS.harder),
  another: pattern(WORDS.another),
  lighter: pattern(WORDS.lighter),
  noEquipment: pattern(WORDS.noEquipment),
  fullGym: pattern(WORDS.fullGym),
};

/** The allowed length nearest to what was said: 25 minutes is a 30-minute session. */
function nearestMinutes(said: number): PickerMinutes {
  return PICKER_MINUTES.reduce((best, m) => (Math.abs(m - said) < Math.abs(best - said) ? m : best), PICKER_MINUTES[0]);
}

function minutesIn(text: string): PickerMinutes | null {
  const said = MINUTES.exec(text);
  if (said) return nearestMinutes(Number(said[1]));
  if (SIMPLE.halfHour.test(text)) return nearestMinutes(WORDS.halfHourMinutes);
  if (SIMPLE.hour.test(text)) return nearestMinutes(WORDS.hourMinutes);
  return SIMPLE.quick.test(text) ? nearestMinutes(WORDS.quickMinutes) : null;
}

/** The things a sentence says to leave out: "no barbell today" -> ["barbell today"]. */
function leftOutPhrases(text: string): string[] {
  return everyMatchOf(WORDS.without, text).map((m) => m[1] ?? "");
}

const NOT_EXERCISE_WORDS = new Set(WORDS.notExerciseWords);

/** Exercise words to avoid, from "swap the lunges" or "skip burpees": the word, without its plural. */
function avoidWordsIn(text: string): string[] {
  return everyMatchOf(WORDS.takeOut, text)
    .map((m) => (m[1] ?? "").trim())
    .filter((w) => w.length >= WORDS.shortestAvoidWord && !NOT_EXERCISE_WORDS.has(w) && !EQUIPMENT.some((e) => e.test.test(w)))
    .map((w) => (w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

type Reading = { choices: PickerChoices; changed: boolean };

function stepLevel(level: PickerLevel, by: number): PickerLevel {
  const ids = LEVELS.map((l) => Number(l.id) as PickerLevel);
  const at = ids.indexOf(level) + by;
  return ids[Math.min(ids.length - 1, Math.max(0, at))];
}

function stepMinutes(minutes: PickerMinutes, by: number): PickerMinutes {
  const at = PICKER_MINUTES.indexOf(minutes) + by;
  return PICKER_MINUTES[Math.min(PICKER_MINUTES.length - 1, Math.max(0, at))];
}

function equipmentFrom(text: string, without: string[], base: PickerEquipId[]): PickerEquipId[] | null {
  const gone = EQUIPMENT.filter((e) => without.some((p) => e.test.test(p))).map((e) => e.id);
  const kept = without.reduce((t, p) => t.replace(p, " "), text);
  const named = EQUIPMENT.filter((e) => e.test.test(kept) && !gone.includes(e.id)).map((e) => e.id);
  if (SIMPLE.noEquipment.test(text)) return ["bodyweight"];
  if (named.length > 0) return Array.from(new Set<PickerEquipId>([...named, "bodyweight"]));
  const start = SIMPLE.fullGym.test(kept) ? ALL_PICKER_EQUIPMENT : base;
  const left = start.filter((id) => !gone.includes(id));
  const same = left.length === base.length && left.every((id) => base.includes(id));
  return same || left.length === 0 ? null : left;
}

function skipsFrom(text: string, without: string[]): PickerSkipId[] {
  const mentioned = SKIPS.filter((s) => SKIPS_BY_MENTION.includes(s.id) && s.test.test(text)).map((s) => s.id);
  const askedOut = SKIPS.filter((s) => without.some((p) => s.test.test(p))).map((s) => s.id);
  return Array.from(new Set([...mentioned, ...askedOut]));
}

/** Reads every choice a sentence names over the choices the person already has. */
function read(text: string, base: PickerChoices): Reading {
  const lower = text.toLowerCase();
  const without = leftOutPhrases(lower);
  const said = without.reduce((t, p) => t.replace(p, " "), lower);
  // The part that hurts is not the part to train: "my shoulder hurts, give me a leg workout" is
  // a leg workout. The body area, level and goal are read from the clauses that do not mention pain.
  const spoken = PAIN_OR_INJURY.test(said) ? said.split(CLAUSE_BREAK).filter((clause) => clause && !PAIN_OR_INJURY.test(clause)).join(" , ") : said;
  const minutes = minutesIn(lower);
  const equip = equipmentFrom(lower, without, base.equip);
  const area = AREAS.find((a) => a.test.test(spoken))?.id ?? null;
  const level = LEVELS.find((l) => l.test.test(spoken))?.id ?? null;
  const goal = GOALS.find((g) => g.test.test(spoken))?.id ?? null;
  const skip = skipsFrom(lower, without).filter((s) => !base.skip.includes(s));
  const avoid = avoidWordsIn(lower).filter((w) => !base.avoid.includes(w));
  const lighter = SIMPLE.lighter.test(lower) && !base.lighter;
  const choices: PickerChoices = {
    ...base,
    minutes: minutes ?? base.minutes,
    equip: equip ?? base.equip,
    area: area ?? base.area,
    level: level === null ? base.level : (Number(level) as PickerLevel),
    goal: goal ?? base.goal,
    skip: [...base.skip, ...skip],
    avoid: [...base.avoid, ...avoid],
    lighter: base.lighter || lighter,
  };
  const changed = [minutes, equip, area, level, goal].some((v) => v !== null) || skip.length > 0 || avoid.length > 0 || lighter;
  return { choices, changed };
}

// Chest pain, fainting, a blow to the head, numbness or trouble breathing is never read into a
// workout: it goes to the assistant, whose rules send it to medical help.
const readable = (text: string) => text.trim().length > 0 && text.length <= WORDS.longestQuestion && !URGENT.test(text);

/** The warning given with a workout when the request mentions pain or an injury. It never blocks. */
export const INJURY_NOTICE =
  "You mentioned pain or an injury. Get it checked by a doctor, physical therapist or athletic trainer. Forge's workouts are general training, not treatment for an injury, and training on it is your own choice and at your own risk. Stop any movement that hurts.";

/** True when a sentence mentions pain or an injury, so the answer carries INJURY_NOTICE. */
export const mentionsPainOrInjury = (text: string): boolean => PAIN_OR_INJURY.test(text);

export type WorkoutAsk = { kind: "build"; choices: PickerChoices } | { kind: "today" };

/** A sentence that asks for one workout, as the picker's choices; or asks what to do today; or null. */
export function workoutAskFrom(text: string, base: PickerChoices): WorkoutAsk | null {
  if (!readable(text)) return null;
  if (ASKS_WHAT_TODAY.test(text)) return { kind: "today" };
  if (!ASKS_FOR_A_WORKOUT.test(text) || IS_A_PROGRAM.test(text)) return null;
  return { kind: "build", choices: read(text, base).choices };
}

/** A sentence that changes the workout just shown ("shorter", "no barbell", "another one"), or null. */
export function workoutFollowUpFrom(text: string, shown: PickerChoices): PickerChoices | null {
  if (!readable(text) || text.length > WORDS.longestFollowUp) return null;
  const { choices, changed } = read(text, shown);
  const nudges = {
    minutes: Number(SIMPLE.longer.test(text)) - Number(SIMPLE.shorter.test(text)),
    level: Number(SIMPLE.harder.test(text)) - Number(SIMPLE.easier.test(text)),
    seed: Number(SIMPLE.another.test(text)),
  };
  const nudged = nudges.minutes !== 0 || nudges.level !== 0 || nudges.seed !== 0;
  if (!changed && !nudged) return null;
  // A sentence about pain changes the workout only when it asks for a change in words ("my back
  // hurts, no deadlifts"). "My back hurts, what should I do?" is a question for the assistant.
  const lower = text.toLowerCase();
  const asksForChange = nudged || leftOutPhrases(lower).length > 0 || avoidWordsIn(lower).length > 0 || ASKS_FOR_A_WORKOUT.test(text);
  if (PAIN_OR_INJURY.test(text) && !asksForChange) return null;
  return {
    ...choices,
    minutes: stepMinutes(choices.minutes, nudges.minutes),
    level: stepLevel(choices.level, nudges.level),
    seed: choices.seed + nudges.seed,
  };
}
