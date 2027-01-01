/**
 * LIFT HISTORY FROM ANOTHER APP (2026-12-07). Scott: "pr uploads will be incorporated too, but make
 * sure they are labeled, it's more for history ... how would they import from another app? Some
 * apps don't offer export, screenshots?"
 *
 * Two ways in, one review:
 *   - an EXPORT FILE (CSV or Excel). Most apps that export write one row per set with a date, an
 *     exercise, a weight and reps. `findHistoryColumns` finds those columns by their headings, so a
 *     two-year export of thousands of sets is read here, with no model and no row limit to speak of.
 *     A file whose headings it cannot find goes to the model like a screenshot does.
 *   - SCREENSHOTS of the app's history or PR screens, for an app with no export. The model reads
 *     them (server/lift-history-import.ts) into the same rows.
 *
 * Nothing is saved until the athlete reviews the rows and taps Save. What is saved lives in
 * `imported_lift_records`, apart from Forge's logged sets (see its schema comment), and every
 * surface that shows it says which app it came from.
 *
 * Weight and reps only: another app holds no camera data, and none is ever invented for these rows.
 */
import { LBS_PER_KG, type WeightUnit } from "./weight-units";

/** The apps offered in the picker. The athlete can also type another name. */
export const KNOWN_HISTORY_APPS = [
  "Hevy",
  "Strong",
  "TrainHeroic",
  "TeamBuildr",
  "JEFIT",
  "Fitbod",
  "Bridge",
  "Volt",
  "A notebook or spreadsheet",
] as const;
export const OTHER_APP = "Another app";

/** The most rows one save may carry; a bigger export is saved in parts. */
export const MAX_ROWS_PER_SAVE = 20000;
/** The most screenshots read in one go. */
export const MAX_SCREENSHOTS = 10;
/** A weight past this is a typo, not a lift. */
const MAX_WEIGHT_LBS = 2000;
const MAX_REPS = 100;
const MAX_SETS = 50;
/** How many rows down a heading row may sit (some exports start with a title line or two). */
const HEADING_SEARCH_ROWS = 20;
/** The earliest date a row may carry. */
const EARLIEST_YEAR = 1990;

export type HistoryRow = {
  exerciseNameAsWritten: string;
  /** YYYY-MM-DD, or null when the source gave none the reader could understand. */
  date: string | null;
  weight: number;
  unit: WeightUnit;
  reps: number;
  sets: number;
  /** The other app marked it as a personal record. */
  markedPr: boolean;
};

export type HistoryColumns = {
  headingRow: number;
  date: number;
  exercise: number;
  weight: number;
  reps: number;
  /** A column naming the unit, when the export has one. */
  unit: number | null;
  /** A sets count, when a row is several sets rather than one. */
  sets: number | null;
  /** The unit the weight column's own heading names ("weight_kg"), when it does. */
  unitFromHeading: WeightUnit | null;
};

// Runs of anything but letters and digits, to one space: "Weight (kg)" -> "weight kg"; "135" is untouched.
// https://regex101.com/?regex=%5B%5Ea-z0-9%5D%2B&flags=g&testString=weight%20(kg)
const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Each column's possible headings, simplified. First match wins, left to right. */
const HEADINGS: Record<"date" | "exercise" | "weight" | "reps" | "unit" | "sets", readonly string[]> = {
  date: ["date", "start time", "workout date", "day", "start", "completed", "performed", "date performed", "session date"],
  exercise: ["exercise", "exercise name", "exercise title", "movement", "lift", "exercise title name"],
  weight: ["weight", "weight lbs", "weight kg", "load", "lbs", "kg", "weight lb", "load lbs", "load kg"],
  reps: ["reps", "repetitions", "rep", "reps completed"],
  unit: ["unit", "units", "weight unit", "weight units"],
  sets: ["sets", "set count", "number of sets"],
};

function unitInHeading(heading: string): WeightUnit | null {
  const words = simplify(heading).split(" ");
  if (words.includes("kg") || words.includes("kgs")) return "kg";
  if (words.includes("lbs") || words.includes("lb")) return "lbs";
  return null;
}

/** The four columns a history needs, found by their headings, or null when they are not all there. */
export function findHistoryColumns(rows: readonly string[][]): HistoryColumns | null {
  const found = rows.slice(0, HEADING_SEARCH_ROWS).flatMap((row, headingRow) => {
    const names = row.map(simplify);
    const at = (kind: keyof typeof HEADINGS) => {
      const i = names.findIndex((n) => HEADINGS[kind].includes(n));
      return i >= 0 ? i : null;
    };
    const date = at("date");
    const exercise = at("exercise");
    const weight = at("weight");
    const reps = at("reps");
    if (date == null || exercise == null || weight == null || reps == null) return [];
    return [{
      headingRow,
      date,
      exercise,
      weight,
      reps,
      unit: at("unit"),
      sets: at("sets"),
      unitFromHeading: unitInHeading(row[weight] ?? ""),
    }];
  });
  return found[0] ?? null;
}

/** Month names by their first three letters, numbered by their place in the year. */
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;
const MONTH_PREFIX = 3;
const monthNumber = (name: string) => MONTH_NAMES.indexOf(name.toLowerCase().slice(0, MONTH_PREFIX) as (typeof MONTH_NAMES)[number]) + 1;
const MONTHS_IN_YEAR = MONTH_NAMES.length;
const MAX_DAY = 31;
const TWO_DIGITS = 2;
const TWO_DIGIT_YEAR_LIMIT = 100;
const CENTURY = 2000;

const pad2 = (n: number) => String(n).padStart(TWO_DIGITS, "0");

function validDate(y: number, m: number, d: number, today: string): string | null {
  if (y < EARLIEST_YEAR || m < 1 || m > MONTHS_IN_YEAR || d < 1 || d > MAX_DAY) return null;
  const iso = `${y}-${pad2(m)}-${pad2(d)}`;
  const asDate = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(asDate.getTime()) || asDate.getUTCDate() !== d) return null;
  return iso <= today ? iso : null;
}

const fullYear = (y: number) => (y < TWO_DIGIT_YEAR_LIMIT ? CENTURY + y : y);

/** Each date shape seen in exports, tried in order. US order for slashes, as US apps write them. */
const DATE_SHAPES: Array<{ pattern: RegExp; read: (m: RegExpMatchArray) => [number, number, number] }> = [
  // ISO, with or without a time: matches "2024-03-02" and "2024-03-02 10:15:00", rejects "03/02/2024".
  // https://regex101.com/?regex=%5E(%5Cd%7B4%7D)-(%5Cd%7B1%2C2%7D)-(%5Cd%7B1%2C2%7D)&testString=2024-03-02%2010%3A15%3A00
  { pattern: /^(\d{4})-(\d{1,2})-(\d{1,2})/, read: (m) => [Number(m[1]), Number(m[2]), Number(m[3])] },
  // Month/day/year: matches "3/2/2024" and "03/02/24", rejects "2024-03-02".
  // https://regex101.com/?regex=%5E(%5Cd%7B1%2C2%7D)%5B%2F.%5D(%5Cd%7B1%2C2%7D)%5B%2F.%5D(%5Cd%7B2%2C4%7D)&testString=3%2F2%2F2024
  { pattern: /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/, read: (m) => [fullYear(Number(m[3])), Number(m[1]), Number(m[2])] },
  {
    // Day, month name, year: matches "2 Mar 2024, 10:15" and "02 March 2024", rejects "Mar 2 2024".
    // https://regex101.com/?regex=%5E(%5Cd%7B1%2C2%7D)%5Cs%2B(%5Ba-z%5D%7B3%2C9%7D)%5C.%3F%2C%3F%5Cs%2B(%5Cd%7B4%7D)&testString=2%20Mar%202024%2C%2010%3A15
    pattern: /^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})/i,
    read: (m) => [Number(m[3]), monthNumber(m[2]), Number(m[1])],
  },
  {
    // Month name, day, year: matches "Mar 2, 2024" and "March 02 2024", rejects "2 Mar 2024".
    // https://regex101.com/?regex=%5E(%5Ba-z%5D%7B3%2C9%7D)%5C.%3F%5Cs%2B(%5Cd%7B1%2C2%7D)%2C%3F%5Cs%2B(%5Cd%7B4%7D)&testString=Mar%202%2C%202024
    pattern: /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/i,
    read: (m) => [Number(m[3]), monthNumber(m[1]), Number(m[2])],
  },
];

/** A date as an export writes it, to YYYY-MM-DD; null for anything it cannot read or a future day. */
export function readHistoryDate(raw: string, today: string): string | null {
  const text = raw.trim();
  const shape = DATE_SHAPES.map((s) => ({ s, m: text.match(s.pattern) })).find((x) => x.m);
  if (!shape?.m) return null;
  const [y, mo, d] = shape.s.read(shape.m);
  return validDate(y, mo, d, today);
}

/** A number as an export writes it ("135", "61.5", "1,000", "135 lbs"); null when there is none. */
export function readHistoryNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  // The first number in the cell: matches "135" in "135 lbs" and "1000" in "1,000"; rejects "BW".
  // https://regex101.com/?regex=-%3F%5Cd%2B(%3F%3A%5C.%5Cd%2B)%3F&testString=1000%20lbs
  const m = String(raw).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

/** The unit a cell names, if any ("kg", "Kilograms", "lbs"). */
export function readHistoryUnit(raw: string | null | undefined): WeightUnit | null {
  const s = simplify(raw ?? "");
  if (s.startsWith("kg") || s.startsWith("kilo")) return "kg";
  if (s.startsWith("lb") || s.startsWith("pound")) return "lbs";
  return null;
}

export const weightInLbs = (weight: number, unit: WeightUnit) => (unit === "kg" ? weight * LBS_PER_KG : weight);

export type RowProblem = "no_weight" | "no_reps" | "out_of_range" | "no_exercise";

/** One row's numbers checked; a reason when it cannot be kept. */
export function checkHistoryNumbers(row: { exerciseNameAsWritten: string; weight: number | null; unit: WeightUnit; reps: number | null; sets: number | null }): RowProblem | null {
  if (!row.exerciseNameAsWritten.trim()) return "no_exercise";
  if (row.weight == null || row.weight <= 0) return "no_weight";
  if (row.reps == null || row.reps <= 0) return "no_reps";
  const sets = row.sets ?? 1;
  if (weightInLbs(row.weight, row.unit) > MAX_WEIGHT_LBS || row.reps > MAX_REPS || sets < 1 || sets > MAX_SETS) return "out_of_range";
  return null;
}

/** A line the source showed but that cannot be kept as it was read: a number is missing, or is not
 *  a lift. It is never thrown away (Scott, 2026-12-31: "nothing should be dropped ... leave the line
 *  blank that the coach can fill in, but we should know there's at least something there"): the
 *  review lists it with its boxes empty for the reader to fill in. */
export type IncompleteHistoryRow = {
  exerciseNameAsWritten: string;
  date: string | null;
  weight: number | null;
  unit: WeightUnit;
  reps: number | null;
  sets: number | null;
  markedPr: boolean;
  problem: RowProblem;
};

export type ReadRows = { rows: HistoryRow[]; skipped: Record<RowProblem, number>; incomplete: IncompleteHistoryRow[] };

const emptySkipped = (): Record<RowProblem, number> => ({ no_weight: 0, no_reps: 0, out_of_range: 0, no_exercise: 0 });

/** Every set in an export, by its columns. `defaultUnit` is the athlete's own unit, used when the
 *  file names none. Identical sets on one day collapse into one row with a sets count. */
export function readHistoryGrid(rows: readonly string[][], columns: HistoryColumns, defaultUnit: WeightUnit, today: string): ReadRows {
  const read = rows.slice(columns.headingRow + 1).map((cells) => {
    const unit = (columns.unit != null ? readHistoryUnit(cells[columns.unit]) : null)
      ?? columns.unitFromHeading
      // The weight cell with its digits taken out, for a unit written beside the number: "135 lbs" -> "lbs".
      // https://regex101.com/?regex=%5B%5Cd.%2C%5Cs-%5D&flags=g&testString=135%20lbs
      ?? readHistoryUnit(cells[columns.weight]?.replace(/[\d.,\s-]/g, ""))
      ?? defaultUnit;
    return {
      exerciseNameAsWritten: (cells[columns.exercise] ?? "").trim(),
      date: readHistoryDate(cells[columns.date] ?? "", today),
      weight: readHistoryNumber(cells[columns.weight]),
      unit,
      reps: readHistoryNumber(cells[columns.reps]),
      sets: columns.sets != null ? readHistoryNumber(cells[columns.sets]) : 1,
      markedPr: false,
    };
  }).filter((r) => r.exerciseNameAsWritten || r.weight != null || r.reps != null);
  return keepAndCollapse(read);
}

/** The rows that pass `checkHistoryNumbers`, identical ones on a day collapsed, and a count of the rest. */
export function keepAndCollapse(
  read: Array<{ exerciseNameAsWritten: string; date: string | null; weight: number | null; unit: WeightUnit; reps: number | null; sets: number | null; markedPr: boolean }>,
): ReadRows {
  const skipped = emptySkipped();
  const incomplete: IncompleteHistoryRow[] = [];
  const kept = read.flatMap((r) => {
    const problem = checkHistoryNumbers(r);
    if (problem) {
      skipped[problem] += 1;
      incomplete.push({
        exerciseNameAsWritten: r.exerciseNameAsWritten,
        date: r.date,
        weight: r.weight,
        unit: r.unit,
        reps: r.reps,
        sets: r.sets,
        markedPr: r.markedPr,
        problem,
      });
      return [];
    }
    return [{ ...r, weight: r.weight as number, reps: Math.round(r.reps as number), sets: Math.round(r.sets ?? 1) }];
  });
  const byKey = kept.reduce((map, r) => {
    const key = [r.date ?? "", r.exerciseNameAsWritten.toLowerCase(), r.weight, r.unit, r.reps].join("|");
    const prior = map.get(key);
    map.set(key, prior ? { ...prior, sets: Math.min(MAX_SETS, prior.sets + r.sets), markedPr: prior.markedPr || r.markedPr } : r);
    return map;
  }, new Map<string, HistoryRow>());
  return { rows: [...byKey.values()], skipped, incomplete };
}

/** The sentence for lines that need a number before they can be kept, or null when none do. */
export function incompleteSentence(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? "1 line was on the sheet but its weight or reps could not be read. It is listed with empty boxes: fill them in, or it is left out."
    : `${count} lines were on the sheet but their weight or reps could not be read. They are listed with empty boxes: fill them in, or they are left out.`;
}

/** The sentence for rows left out, or null when none were. */
export function skippedSentence(skipped: Record<RowProblem, number>): string | null {
  const total = Object.values(skipped).reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const parts = [
    skipped.no_weight ? `${skipped.no_weight} with no weight (bodyweight or timed sets)` : null,
    skipped.no_reps ? `${skipped.no_reps} with no reps` : null,
    skipped.out_of_range ? `${skipped.out_of_range} with numbers too large to be a lift` : null,
    skipped.no_exercise ? `${skipped.no_exercise} with no exercise name` : null,
  ].filter(Boolean);
  return `${total} row${total === 1 ? "" : "s"} left out: ${parts.join(", ")}. Only weight-and-reps sets are brought in.`;
}

/** The label every imported number carries. */
export const importedLabel = (sourceApp: string) => `Imported from ${sourceApp}`;

const EPLEY_REPS = 30;
const ONE_DECIMAL = 10;
/** Epley, as the trend chart already uses. */
export const estimatedOneRm = (weight: number, reps: number) => Math.round(weight * (1 + reps / EPLEY_REPS) * ONE_DECIMAL) / ONE_DECIMAL;
