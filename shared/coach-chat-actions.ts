/**
 * THINGS THE AI COACH ANSWERS OR DOES WITH NO AI (2027-01-01).
 *
 * Scott asked for the chat to act, not only advise. Seven kinds of sentence are answered here from
 * Forge's own data, at no cost: what is on the calendar today, moving today's workout, a missed week
 * (every workout not yet logged moves a week later), swapping a lift in today's workout, the week in review, a percent of a weight with the plates to load, and how to do
 * an exercise in the library. The reply can
 * carry buttons (ChatAction); a button that changes something is pressed by the person, so the
 * change is theirs.
 *
 * A sentence about pain or an emergency is never read here: it goes to the assistant's own rules.
 * The word patterns are data, in workout-picker-rules.json under "coach".
 */
import RULES from "./workout-picker-rules.json";
import { namePattern as pattern } from "./workout-picker";
import { mentionsPainOrInjury, workoutAskFrom } from "./workout-picker-request";
import { DEFAULT_PICKER_CHOICES } from "./workout-picker";
import { BARS, PLATES, formatWeight, loadedWeight, platesFor, roundToLoadable, type StationUnit } from "./weight-room-station";

const WORDS = RULES.coach;
const MOVE_TODAY = pattern(WORDS.moveToday);
const PERCENT = pattern(WORDS.percent);
const PLATES_FOR = pattern(WORDS.plates);
const HOW_TO = pattern(WORDS.howTo);
const KILOS = pattern(WORDS.kilos);
const SWAP_TODAY = pattern(WORDS.swapToday);
const WEEK = pattern(WORDS.week);
const MISSED_WEEK = pattern(WORDS.missedWeek);
const WHOLE = 100;

/** A button under an assistant message. "link" opens a page; "post" makes one change when tapped. */
export type ChatAction =
  | { kind: "link"; label: string; href: string }
  | { kind: "post"; label: string; api: string; body: Record<string, unknown>; done: string };

export type CoachAsk =
  | { kind: "today" }
  | { kind: "moveToday" }
  | { kind: "swapToday"; word: string }
  | { kind: "week" }
  | { kind: "missedWeek" }
  | { kind: "percent"; percent: number; of: number; unit: StationUnit }
  | { kind: "plates"; weight: number; unit: StationUnit }
  | { kind: "howTo"; name: string };

/** The unit as it is said of one bar: "the 45 lb bar", "the 20 kg bar". */
const BAR_UNIT: Record<StationUnit, string> = { lbs: "lb", kg: "kg" };
const unitOf = (text: string): StationUnit => (KILOS.test(text) ? "kg" : "lbs");
const firstNumber = (found: RegExpExecArray): number => Number(found.slice(1).find((g) => g !== undefined));

/** "lunges" names the lunge: the word without its plural. */
const singular = (word: string): string => (word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/** What a sentence asks for, when it is one of the four kinds answered with no AI; else null. */
export function coachAskFrom(text: string): CoachAsk | null {
  const said = text.trim();
  if (said.length === 0 || said.length > WORDS.longestAsk || mentionsPainOrInjury(said)) return null;
  if (MISSED_WEEK.test(said)) return { kind: "missedWeek" };
  if (MOVE_TODAY.test(said)) return { kind: "moveToday" };
  const swap = SWAP_TODAY.exec(said);
  if (swap) return { kind: "swapToday", word: singular(String(swap[1]).trim().toLowerCase()) };
  if (WEEK.test(said)) return { kind: "week" };
  if (workoutAskFrom(said, DEFAULT_PICKER_CHOICES)?.kind === "today") return { kind: "today" };
  const percent = PERCENT.exec(said);
  if (percent && Number(percent[1]) <= WORDS.mostPercent) return { kind: "percent", percent: Number(percent[1]), of: Number(percent[percent.length - 1]), unit: unitOf(said) };
  const plates = PLATES_FOR.exec(said);
  if (plates) return { kind: "plates", weight: firstNumber(plates), unit: unitOf(said) };
  // "How do I do a 20 minute workout" asks for a workout, which the picker answers.
  if (workoutAskFrom(said, DEFAULT_PICKER_CHOICES)?.kind === "build") return null;
  const how = HOW_TO.exec(said);
  return how ? { kind: "howTo", name: String(how.slice(1).find((g) => g !== undefined)).trim() } : null;
}

/** "45, 25, 2.5 a side on the 45 lb bar", or what to do when the weight is under the bar. */
export function platesSentence(weight: number, unit: StationUnit): string {
  const bar = BARS[unit][0].weight;
  if (weight < bar) return `${formatWeight(weight)} ${unit} is under the ${bar} ${BAR_UNIT[unit]} bar, so use a lighter bar or dumbbells.`;
  const perSide = platesFor(weight, bar, PLATES[unit]);
  const reached = loadedWeight(bar, perSide);
  const load = perSide.length > 0 ? `${perSide.map(formatWeight).join(", ")} a side on the ${bar} ${BAR_UNIT[unit]} bar` : `the empty ${bar} ${BAR_UNIT[unit]} bar`;
  return reached === weight ? `Load ${load}.` : `Load ${load}, which makes ${formatWeight(reached)} ${unit}, the closest under it.`;
}

/** "80% of 225 lbs is 180 lbs. Load 45, 22.5 a side ..." with the weight rounded to what loads. */
export function percentSentence(ask: Extract<CoachAsk, { kind: "percent" }>): string {
  const exact = (ask.of * ask.percent) / WHOLE;
  const loadable = roundToLoadable(exact, ask.unit);
  const rounded = loadable === exact ? "" : ` The nearest weight that loads is ${formatWeight(loadable)} ${ask.unit}.`;
  return `${formatWeight(ask.percent)}% of ${formatWeight(ask.of)} ${ask.unit} is ${formatWeight(exact)} ${ask.unit}.${rounded} ${platesSentence(loadable, ask.unit)}`;
}

/** The posted Forge programs a reply names, longest name first so "Build Muscle (Beginner)" is
 * not also counted as a shorter name inside it. */
export function programsNamedIn<P extends { name: string }>(reply: string, programs: readonly P[]): P[] {
  // The name as it is written, capitals included: a program called "Strength" is not named by
  // a reply that only talks about strength.
  return [...programs]
    .sort((a, b) => b.name.length - a.name.length)
    .filter((p) => reply.includes(p.name))
    .slice(0, WORDS.mostProgramButtons);
}

export const COACH_CUE_LENGTH = WORDS.cueLength;
