/* THE WEIGHT ROOM STATION, MANY TABLETS: the rules both sides share (2026-12-10).
 *
 * Scott's decisions are in docs/weight-room-station/README.md. This file is the pure part: the
 * practice code, the plate pad's arithmetic, what kind of lift a station is looking at, how a
 * day's lifts become blocks, warm-up sets, and the shapes the server sends. Nothing here reads a
 * clock or a database, and nothing here is a camera number. */

export type StationUnit = "lbs" | "kg";

/* ---------------------------------------------------------------- the practice code */

export const CODE_PREFIX_LENGTH = 3;
export const CODE_DIGITS_LENGTH = 4;
const CODE_DIGITS_FLOOR = 1000;
const CODE_DIGITS_SPAN = 9000;

// Three letters. Accepts "CAL" and "fsu"; rejects "C4L" and "CALS".
// https://regex101.com/?regex=%5E%5BA-Za-z%5D%7B3%7D%24&flags=&testString=CAL
const PREFIX_RE = /^[A-Za-z]{3}$/;
// A whole code with or without the dash. Accepts "CAL-5786" and "cal5786"; rejects "CAL-578" and "5786".
// https://regex101.com/?regex=%5E%28%5BA-Za-z%5D%7B3%7D%29%5B%5Cs-%5D%3F%28%5Cd%7B4%7D%29%24&flags=&testString=CAL-5786
const CODE_RE = /^([A-Za-z]{3})[\s-]?(\d{4})$/;
// Anything that is not a letter. Matches the "4" and the space in "C4 L"; leaves "CAL" alone.
// https://regex101.com/?regex=%5B%5EA-Za-z%5D&flags=g&testString=4
const NOT_A_LETTER = /[^A-Za-z]/g;
const FILLER = "X";

export function cleanPrefix(text: string | null | undefined): string | null {
  const trimmed = String(text ?? "").trim();
  return PREFIX_RE.test(trimmed) ? trimmed.toUpperCase() : null;
}

/** The letters a team gets before the coach types their own: the first three of its name. */
export function prefixFromName(name: string): string {
  return name.replace(NOT_A_LETTER, "").toUpperCase().padEnd(CODE_PREFIX_LENGTH, FILLER).slice(0, CODE_PREFIX_LENGTH);
}

export function parseCode(text: string | null | undefined): { prefix: string; digits: string } | null {
  const match = CODE_RE.exec(String(text ?? "").trim());
  return match ? { prefix: match[1].toUpperCase(), digits: match[2] } : null;
}

export const formatCode = (prefix: string, digits: string) => `${prefix}-${digits}`;

/** Four digits from a 0..1 random number, never starting with 0. */
export function digitsFrom(random: number): string {
  return String(CODE_DIGITS_FLOOR + Math.floor(random * CODE_DIGITS_SPAN));
}

/* ---------------------------------------------------------------- bars and plates */

export const LBS_PER_KG = 2.20462;

export type BarChoice = { id: string; label: string; weight: number };

export const BARS: Record<StationUnit, BarChoice[]> = {
  lbs: [
    { id: "45", label: "45", weight: 45 }, // eslint-disable-line ts-patterns/no-magic-numbers -- the standard pound bar
    { id: "35", label: "35", weight: 35 }, // eslint-disable-line ts-patterns/no-magic-numbers -- the lighter pound bar
    { id: "15", label: "15", weight: 15 }, // eslint-disable-line ts-patterns/no-magic-numbers -- the technique bar
    { id: "trap", label: "Trap 55", weight: 55 }, // eslint-disable-line ts-patterns/no-magic-numbers -- a trap bar
  ],
  kg: [
    { id: "20", label: "20", weight: 20 }, // eslint-disable-line ts-patterns/no-magic-numbers -- the standard kilo bar
    { id: "15", label: "15", weight: 15 }, // eslint-disable-line ts-patterns/no-magic-numbers -- the lighter kilo bar
    { id: "10", label: "10", weight: 10 }, // eslint-disable-line ts-patterns/no-magic-numbers -- the kilo technique bar
  ],
};

export const PLATES: Record<StationUnit, number[]> = {
  lbs: [45, 35, 25, 10, 5, 2.5], // eslint-disable-line ts-patterns/no-magic-numbers -- the standard pound plate set
  kg: [25, 20, 15, 10, 5, 2.5, 1.25], // eslint-disable-line ts-patterns/no-magic-numbers -- the standard kilo plate set
};

const SIDES = 2;
const HALF = 0.5;
const ROUND_TO = 100;

const tidy = (value: number) => Math.round(value * ROUND_TO) / ROUND_TO;

export const sum = (values: readonly number[]) => values.reduce((total, v) => total + v, 0);

/** The weight on the bar: the bar plus the same plates on both sides. */
export const loadedWeight = (bar: number, perSide: readonly number[]) => tidy(bar + SIDES * sum(perSide));

/** Load mode adds a plate to each side; deload takes one of that size off each side (the last one
 * put on), and does nothing when none is on. */
export function tapPlate(perSide: readonly number[], plate: number, mode: "load" | "deload"): number[] {
  if (mode === "load") return [...perSide, plate].sort((a, b) => b - a);
  const at = perSide.lastIndexOf(plate);
  return at < 0 ? [...perSide] : perSide.filter((_, i) => i !== at);
}

/** The plates per side that reach `total` or sit just under it, heaviest first. */
export function platesFor(total: number, bar: number, plates: readonly number[]): number[] {
  const perSide = Math.max(0, (total - bar) * HALF);
  return [...plates]
    .sort((a, b) => b - a)
    .reduce<{ left: number; on: number[] }>(
      (acc, plate) => {
        const count = Math.floor((acc.left + Number.EPSILON * ROUND_TO) / plate);
        return { left: acc.left - count * plate, on: [...acc.on, ...Array.from({ length: count }, () => plate)] };
      },
      { left: perSide, on: [] },
    ).on;
}

export function convertWeight(value: number, from: StationUnit, to: StationUnit): number {
  if (from === to) return value;
  return from === "lbs" ? value / LBS_PER_KG : value * LBS_PER_KG;
}

const STEP: Record<StationUnit, number> = { lbs: 5, kg: 2.5 }; // eslint-disable-line ts-patterns/no-magic-numbers -- the smallest jump a bar can be loaded by, per unit

export function roundToLoadable(value: number, unit: StationUnit): number {
  return tidy(Math.round(value / STEP[unit]) * STEP[unit]);
}

export const formatWeight = (value: number) => String(tidy(value));

/* ---------------------------------------------------------------- kinds of lift */

/** bar: plates on a barbell. db: the weight in each hand. bw: reps, weight only if worn.
 * time: seconds instead of reps. */
export type LiftKind = "bar" | "db" | "bw" | "time";

// Dumbbells and kettlebells are held, not loaded. Accepts "Dumbbell" and "Kettlebells"; rejects "Barbell".
// https://regex101.com/?regex=dumbbell%7Ckettlebell&flags=i&testString=Dumbbell
const HELD_RE = /dumbbell|kettlebell/i;
// Nothing to load. Accepts "Bodyweight" and "None"; rejects "Barbell".
// https://regex101.com/?regex=bodyweight%7Cbody%20weight%7Cnone%7Cpull-%3Fup%20bar&flags=i&testString=Bodyweight
const BODYWEIGHT_RE = /bodyweight|body weight|none|pull-?up bar/i;
// A hold measured on the clock. Accepts "30s" and "45 sec"; rejects "5" and "8-10".
// https://regex101.com/?regex=%5E%5Cs%2A%5Cd%2B%5Cs%2A%28s%7Csec%7Csecs%7Cseconds%29%5Cs%2A%24&flags=i&testString=30s
const TIMED_RE = /^\s*\d+\s*(s|sec|secs|seconds)\s*$/i;
// The leading number of a prescription. Accepts "5", "8-10" (reads 8) and "30s" (reads 30); rejects "AMRAP".
// https://regex101.com/?regex=%5E%5Cs%2A%28%5Cd%2B%29&flags=&testString=5
const LEADING_NUMBER_RE = /^\s*(\d+)/;
// A percent of max. Accepts "75%" and "82.5 %"; rejects "185".
// https://regex101.com/?regex=%28%5Cd%2B%28%3F%3A%5C.%5Cd%2B%29%3F%29%5Cs%2A%25&flags=&testString=75%25
const PERCENT_RE = /(\d+(?:\.\d+)?)\s*%/;
// A plain load. Accepts "185" and "42.5"; rejects "75%" and "RPE 8".
// https://regex101.com/?regex=%5E%5Cs%2A%28%5Cd%2B%28%3F%3A%5C.%5Cd%2B%29%3F%29%5Cs%2A%28lb%7Clbs%7Ckg%29%3F%5Cs%2A%24&flags=i&testString=185
const PLAIN_LOAD_RE = /^\s*(\d+(?:\.\d+)?)\s*(lb|lbs|kg)?\s*$/i;
const PERCENT_SCALE = 100;

export function liftKind(equipment: string | null | undefined, reps: string | null | undefined): LiftKind {
  if (TIMED_RE.test(String(reps ?? ""))) return "time";
  const gear = String(equipment ?? "");
  if (HELD_RE.test(gear)) return "db";
  if (BODYWEIGHT_RE.test(gear)) return "bw";
  return "bar";
}

/** The count the reps box opens at: what the coach programmed. */
export function programmedCount(reps: string | null | undefined): number {
  const match = LEADING_NUMBER_RE.exec(String(reps ?? ""));
  return match ? Number(match[1]) : 0;
}

export function percentOf(prescribed: string | null | undefined): number | null {
  const match = PERCENT_RE.exec(String(prescribed ?? ""));
  return match ? Number(match[1]) / PERCENT_SCALE : null;
}

export function plainLoadOf(prescribed: string | null | undefined): number | null {
  const match = PLAIN_LOAD_RE.exec(String(prescribed ?? ""));
  return match ? Number(match[1]) : null;
}

/** Where the weight opens: the coach's plain load, or the percent of the athlete's best, or
 * (no max yet) nothing, which the screen shows as the empty bar. */
export function targetWeight(prescribed: string | null | undefined, max: number | null, unit: StationUnit): number | null {
  const plain = plainLoadOf(prescribed);
  if (plain != null) return plain;
  const percent = percentOf(prescribed);
  if (percent == null || max == null) return null;
  return roundToLoadable(max * percent, unit);
}

/** Epley, at most twelve reps, the same rule the strength profile uses. */
const EPLEY_DIVISOR = 30;
const EPLEY_MAX_REPS = 12;
export function estimatedMax(weight: number, reps: number): number | null {
  if (!(weight > 0) || !(reps > 0) || reps > EPLEY_MAX_REPS) return null;
  return reps === 1 ? weight : weight * (1 + reps / EPLEY_DIVISOR);
}

/* ---------------------------------------------------------------- warm-ups */

const WARMUP_STEPS: { share: number; reps: number }[] = [
  { share: 0.4, reps: 5 }, // eslint-disable-line ts-patterns/no-magic-numbers -- first warm-up set
  { share: 0.6, reps: 3 }, // eslint-disable-line ts-patterns/no-magic-numbers -- second warm-up set
  { share: 0.8, reps: 2 }, // eslint-disable-line ts-patterns/no-magic-numbers -- last warm-up set
];

/** Three sets up to the working weight, rounded to what can be loaded. A guide, never saved. */
export function warmupSets(working: number, bar: number, unit: StationUnit): { weight: number; reps: number }[] {
  if (!(working > bar)) return [];
  return WARMUP_STEPS.map((step) => ({ weight: Math.max(bar, roundToLoadable(working * step.share, unit)), reps: step.reps })).filter(
    (set, i, all) => set.weight < working && (i === 0 || set.weight > all[i - 1].weight),
  );
}

/* ---------------------------------------------------------------- blocks */

export type StationLift = {
  exerciseId: number;
  name: string;
  kind: LiftKind;
  sets: number;
  reps: string;
  /** The coach's prescription text: "75%", "185", or null. */
  prescribed: string | null;
};

export type StationBlock = { index: number; lifts: StationLift[] };

/** A day's lifts in order, grouped into blocks: lifts sharing a superset letter are one block
 * (the A/B switch), every other lift is its own. */
export function blocksOf(lifts: readonly (StationLift & { supersetGroup: string | null })[]): StationBlock[] {
  return lifts
    .reduce<(StationLift & { supersetGroup: string | null })[][]>((groups, lift) => {
      const last = groups[groups.length - 1];
      const joins = last != null && lift.supersetGroup != null && last[0].supersetGroup === lift.supersetGroup;
      return joins ? [...groups.slice(0, -1), [...last, lift]] : [...groups, [lift]];
    }, [])
    .map((group, index) => ({
      index,
      lifts: group.map(({ supersetGroup: _supersetGroup, ...lift }) => lift),
    }));
}

/** The coach's change to today for every rack, laid over the program's sets and reps. */
export function withDayChanges(
  blocks: readonly StationBlock[],
  changes: Record<string, { sets?: number; reps?: string }> | null | undefined,
): StationBlock[] {
  return blocks.map((block) => ({
    ...block,
    lifts: block.lifts.map((lift) => {
      const change = changes?.[String(lift.exerciseId)];
      return change ? { ...lift, sets: change.sets ?? lift.sets, reps: change.reps ?? lift.reps } : lift;
    }),
  }));
}

export const clampBlock = (index: number, blockCount: number) => Math.min(Math.max(0, index), Math.max(0, blockCount - 1));

/* ---------------------------------------------------------------- names */

// A run of spaces between the parts of a name. Matches the gap in "Caleb  Diaz"; nothing in "Caleb".
// https://regex101.com/?regex=%5Cs%2B&flags=&testString=Caleb%20%20Diaz
const SPACES = /\s+/;
// The first character of a word. Matches the "d" of "diaz"; an empty string has none.
// https://regex101.com/?regex=%5E.&flags=&testString=d
const FIRST_CHARACTER = /^./;

/** "Caleb D." for everyone. Where two people on the team would read the same, each shows their
 * jersey number ("Caleb D. #12") when the coach has typed one, and more letters of the last name
 * ("Caleb Dia.") when not. */
export function stationNames(people: readonly { id: number; name: string; jersey?: string | null }[]): Map<number, string> {
  const parts = (name: string) => name.trim().split(SPACES).filter(Boolean);
  const short = (name: string, letters: number) => {
    const p = parts(name);
    if (p.length === 0) return "Athlete";
    if (p.length === 1) return p[0];
    const last = p[p.length - 1];
    return `${p[0]} ${last.slice(0, letters).replace(FIRST_CHARACTER, (c) => c.toUpperCase())}.`;
  };
  const first = new Map(people.map((person) => [person.id, short(person.name, 1)]));
  const counts = [...first.values()].reduce((map, label) => map.set(label, (map.get(label) ?? 0) + 1), new Map<string, number>());
  const LONGER = 3;
  const told = (person: { id: number; name: string; jersey?: string | null }) => {
    const jersey = person.jersey?.trim();
    return jersey ? `${first.get(person.id) ?? "Athlete"} #${jersey}` : short(person.name, LONGER);
  };
  return new Map(people.map((person) => [person.id, (counts.get(first.get(person.id) ?? "") ?? 0) > 1 ? told(person) : (first.get(person.id) ?? "Athlete")]));
}

/* ---------------------------------------------------------------- coach notes and bar speed */

/** The notes a coach can put on an athlete for the day, one tap each. */
export const COACH_NOTES = ["Depth", "Knees in", "Bar speed good", "Go up next week"] as const;
export type CoachNote = (typeof COACH_NOTES)[number];

/** How far the next set moves when the bar was outside the athlete's speed zone. */
const SPEED_STEP_SHARE = 0.05;

/** The weight to try next, from how fast the last set moved against the athlete's zone: slower
 * than the zone goes down one step of five percent, faster goes up one, inside stays. A first
 * rule, not a fitted one. Null with no zone, no speed or no weight. */
export function nextWeightFromSpeed(weight: number, speedMps: number | null, zone: { lowMps: number; highMps: number } | null, unit: StationUnit): number | null {
  if (zone == null || speedMps == null || !(weight > 0)) return null;
  if (speedMps < zone.lowMps) return roundToLoadable(weight * (1 - SPEED_STEP_SHARE), unit);
  if (speedMps > zone.highMps) return roundToLoadable(weight * (1 + SPEED_STEP_SHARE), unit);
  return roundToLoadable(weight, unit);
}

/* ---------------------------------------------------------------- what the server sends */

export const STATION_STATUSES = ["out", "limited"] as const;
export type StationStatus = (typeof STATION_STATUSES)[number];
export const FEELS = ["easy", "right", "hard"] as const;
export type Feel = (typeof FEELS)[number];
export const MAX_RACKS = 40;
export const DEFAULT_RACKS = 6;
export const STATION_TOKEN_HEADER = "x-station-token";

export type StationPerson = {
  id: number;
  name: string;
  rack: number | null;
  status: StationStatus | null;
  /** Sets with something typed on the rack's current block, and how many that block asks for. */
  setsDone: number;
  setsTotal: number;
  /** Training is locked for this athlete until documents are on file. */
  blocked: boolean;
  /** The coach's note chips for today. */
  notes: string[];
  /** Best estimated max, in pounds, on the day's first barbell lift, from sets logged before today. */
  best: number | null;
  /** The jersey number the coach typed for this team, if any. */
  jersey: string | null;
};

export type StationGuest = { id: number; name: string; rack: number | null; setsDone: number };

export type StationState = {
  practice: { id: number; teamId: number; teamName: string; code: string; date: string; ended: boolean; rackCount: number };
  colours: { main: string; second: string } | null;
  device: { id: number; kind: string; rack: number | null; label: string | null };
  blocks: StationBlock[];
  /** The lift the "best" on each person is for, when the day has one. */
  bestLift: string | null;
  /** Which block each rack is on, by rack number. */
  rackBlocks: Record<string, number>;
  people: StationPerson[];
  guests: StationGuest[];
};

export type StationLoggedSet = {
  setNumber: number;
  reps: string | null;
  weight: string | null;
  unit: StationUnit | null;
  filmed: boolean;
  /** Forge marked this set a new best when it was saved (the same flag the athlete's own app shows). */
  best: boolean;
  missedReps: number;
  felt: Feel | null;
  /** Typed on a phone that joined with the code, not on a rack tablet. */
  fromPhone: boolean;
  /** Mean bar speed from a bar sensor the school owns, when one read this set. Never the camera. */
  speedMps: number | null;
};

export type StationAthleteLift = {
  exerciseId: number;
  /** The lift this athlete does in this slot today: the programmed one, or a limited athlete's swap. */
  doing: { exerciseId: number; name: string };
  /** False when this lift is not on the athlete's own day; nothing can be saved for it. */
  onTheirDay: boolean;
  target: number | null;
  max: number | null;
  last: { weight: number; reps: number } | null;
  unit: StationUnit;
  logged: StationLoggedSet[];
  /** The speed zone the coach set for this athlete on this lift, if any. */
  zone: { lowMps: number; highMps: number } | null;
};

export type StationRackDetail = {
  rack: number;
  block: number;
  athletes: { id: number; lifts: StationAthleteLift[] }[];
  /** Walk-up names at this rack, with the sets saved for each lift of the block. */
  guests: { id: number; lifts: { exerciseId: number; logged: StationLoggedSet[] }[] }[];
};

export type StationSetInput = {
  exerciseId: number;
  setNumber: number;
  reps: string | null;
  weight: string | null;
  unit: StationUnit;
  missedReps?: number;
  felt?: Feel | null;
};
