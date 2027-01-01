/**
 * A COACH BRINGS IN OLD HISTORY FOR THE ROSTER (2026-12-31). Scott: "if they scan old programs, or
 * screenshots from an excel on a computer or whatever, that needs to be collected ... I want the
 * coach to be able to pull it up and for the history to belong where it belongs so date, date needs
 * to correspond to the workout."
 *
 * The athlete's own import (shared/lift-history-import.ts) reads one person's sets. A coach's old
 * sheet can hold a whole team, and it is laid out by WORKOUT, so every row read here also carries:
 *   - the athlete's name as the sheet wrote it, when it names one;
 *   - the workout it belonged to, as written ("Week 3 Day 2", "Mon 3/4 Lower").
 * The coach then says who each name is (Forge proposes, from that coach's own roster only) and
 * gives a date to each workout the sheet did not date. Nothing is saved before that.
 *
 * Where it is kept: the same `imported_lift_records` table as an athlete's own import, one row per
 * distinct set, on the athlete it belongs to and the date it was done, with the workout's name and
 * the set's place in it. So it stays out of percentiles, leaderboards and PR notices exactly as an
 * athlete's own import does, and both the coach and the athlete read it back by date.
 */
import { matchAthleteName } from "./weight-room-sheet";
import {
  checkHistoryNumbers,
  keepAndCollapse,
  readHistoryDate,
  readHistoryNumber,
  readHistoryUnit,
  type HistoryColumns,
  type HistoryRow,
  type IncompleteHistoryRow,
  type RowProblem,
} from "./lift-history-import";
import type { WeightUnit } from "./weight-units";

export type CoachHistoryRow = HistoryRow & {
  /** The athlete as the sheet named them; null when the sheet named nobody for this set. */
  athleteNameAsWritten: string | null;
  /** The workout as the sheet named it; null when it named none. */
  workoutLabel: string | null;
  /** The set's place in the upload, so a workout reads back in the order it was written. */
  position: number;
};

/** What Forge proposes for one name on the sheet. The coach decides every one. */
export type AthleteMatch =
  | { status: "matched"; athleteId: number }
  | { status: "ambiguous"; candidateIds: number[] }
  | { status: "unmatched" };

/** A line as it was read, before the number checks. */
export type CoachRawRow = {
  exerciseNameAsWritten: string;
  date: string | null;
  weight: number | null;
  unit: WeightUnit;
  reps: number | null;
  sets: number | null;
  markedPr: boolean;
  athleteNameAsWritten: string | null;
  workoutLabel: string | null;
};

/** A line the sheet showed that still needs a number, with the athlete and workout it sat under. */
export type CoachIncompleteRow = IncompleteHistoryRow & { athleteNameAsWritten: string | null; workoutLabel: string | null };

export type CoachReadRows = { rows: CoachHistoryRow[]; skipped: Record<RowProblem, number>; incomplete: CoachIncompleteRow[] };

const MAX_LABEL = 120;
const clean = (s: string | null | undefined) => {
  const text = (s ?? "").trim().slice(0, MAX_LABEL);
  return text ? text : null;
};

const groupKey = (r: { athleteNameAsWritten: string | null; workoutLabel: string | null }) =>
  `${(r.athleteNameAsWritten ?? "").toLowerCase()}\u0000${(r.workoutLabel ?? "").toLowerCase()}`;

/**
 * The lines that pass the same number checks as an athlete's own import, with identical lines
 * collapsed into one row with a sets count -- but only INSIDE one athlete's one workout, so two
 * athletes who both benched 185 for 5 stay two rows, and so do the same lift in two workouts.
 */
export function keepAndCollapseByWorkout(read: readonly CoachRawRow[]): CoachReadRows {
  const groups = read.reduce((map, r) => {
    const key = groupKey(r);
    return map.set(key, [...(map.get(key) ?? []), r]);
  }, new Map<string, CoachRawRow[]>());
  const done = [...groups.values()].map((lines) => {
    const kept = keepAndCollapse(lines);
    const first = lines[0];
    return {
      skipped: kept.skipped,
      incomplete: kept.incomplete.map((row) => ({
        ...row,
        athleteNameAsWritten: clean(first.athleteNameAsWritten),
        workoutLabel: clean(first.workoutLabel),
      })),
      rows: kept.rows.map((row) => ({
        ...row,
        athleteNameAsWritten: clean(first.athleteNameAsWritten),
        workoutLabel: clean(first.workoutLabel),
      })),
    };
  });
  const skipped = done.reduce<Record<RowProblem, number>>((sum, d) => ({
    no_weight: sum.no_weight + d.skipped.no_weight,
    no_reps: sum.no_reps + d.skipped.no_reps,
    out_of_range: sum.out_of_range + d.skipped.out_of_range,
    no_exercise: sum.no_exercise + d.skipped.no_exercise,
  }), { no_weight: 0, no_reps: 0, out_of_range: 0, no_exercise: 0 });
  return {
    rows: done.flatMap((d) => d.rows).map((row, position) => ({ ...row, position })),
    skipped,
    incomplete: done.flatMap((d) => d.incomplete),
  };
}

// Runs of anything but letters and digits, to one space: "Athlete Name" -> "athlete name".
// https://regex101.com/?regex=%5B%5Ea-z0-9%5D%2B&flags=g&testString=Athlete%20Name
const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const ATHLETE_HEADINGS = ["athlete", "athlete name", "name", "player", "player name", "lifter", "student", "student name"];
const WORKOUT_HEADINGS = ["workout", "workout name", "session", "session name", "day name", "training day", "week day", "workout title"];

export type PeopleColumns = { athlete: number | null; workout: number | null };

/** The athlete and workout columns of a spreadsheet, by their headings, when it has them. */
export function findPeopleColumns(headingRow: readonly string[]): PeopleColumns {
  const names = headingRow.map(simplify);
  const at = (headings: readonly string[]) => {
    const i = names.findIndex((n) => headings.includes(n));
    return i >= 0 ? i : null;
  };
  return { athlete: at(ATHLETE_HEADINGS), workout: at(WORKOUT_HEADINGS) };
}

/** Every set in a spreadsheet whose columns were found, each with its athlete and workout. */
export function readCoachHistoryGrid(
  rows: readonly string[][],
  columns: HistoryColumns,
  people: PeopleColumns,
  defaultUnit: WeightUnit,
  today: string,
): CoachReadRows {
  const read = rows.slice(columns.headingRow + 1).map((cells): CoachRawRow => {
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
      athleteNameAsWritten: people.athlete != null ? clean(cells[people.athlete]) : null,
      workoutLabel: people.workout != null ? clean(cells[people.workout]) : null,
    };
  }).filter((r) => r.exerciseNameAsWritten || r.weight != null || r.reps != null);
  return keepAndCollapseByWorkout(read);
}

/**
 * Who a name on the sheet is, from the coach's own roster. "Smith, John" is also tried as "John
 * Smith". A proposal only: the review shows every name and the coach confirms or changes it.
 */
export function matchSheetAthlete(nameAsWritten: string, roster: readonly { id: number; name: string }[]): AthleteMatch {
  const asWritten = matchAthleteName(nameAsWritten, roster);
  if (asWritten.status === "matched" || !nameAsWritten.includes(",")) return asWritten;
  const [last, ...first] = nameAsWritten.split(",");
  const turned = matchAthleteName(`${first.join(" ")} ${last}`, roster);
  return turned.status === "unmatched" ? asWritten : turned;
}

/** The key the review uses for "the sets of this workout that have no date". */
export const undatedWorkoutKey = (workoutLabel: string | null) => workoutLabel ?? "";

/** The key the review uses for "the sets under this name". */
export const personKey = (athleteNameAsWritten: string | null) => athleteNameAsWritten ?? "";

/** The source offered first to a coach: most old programs are paper or a spreadsheet. */
export const COACH_DEFAULT_SOURCE = "A notebook or spreadsheet";

// ---------------------------------------------------------------------------------------------
// The look-over before saving (2026-12-31)
// ---------------------------------------------------------------------------------------------
// Scott: "they double check the weights also, but make it easy one look over, not 785 buttons
// they have to press, have it look like our log they can go over and easily change and easily
// accept." Every set is shown once, laid out like the workout log, with its numbers typed over in
// place. Nothing has to be pressed per set: one Save accepts everything as it reads on screen.

/** What was typed over a row. A null is a box left empty, which keeps the row out until filled. */
export type RowEdit = { weight?: number | null; reps?: number | null; sets?: number | null; exerciseNameAsWritten?: string };

export type ReviewedRow<T> = { index: number; row: T; edited: boolean; valid: boolean };

type Reviewable = { exerciseNameAsWritten: string; weight: number; unit: WeightUnit; reps: number; sets: number };

/** Each row as it reads on screen after the changes typed over it, with the ones taken off left
 *  out. A row whose box is empty, or holds a number the reader itself would not keep as a lift
 *  (`checkHistoryNumbers`), stays listed and is marked invalid: it is shown, never saved as it is. */
export function applyRowEdits<T extends Reviewable>(
  rows: readonly T[],
  edits: ReadonlyMap<number, RowEdit>,
  removed: ReadonlySet<number>,
): Array<ReviewedRow<T>> {
  return rows.flatMap((row, index) => {
    if (removed.has(index)) return [];
    const edit = edits.get(index);
    if (!edit) return [{ index, row, edited: false, valid: true }];
    const weight = "weight" in edit ? edit.weight ?? null : row.weight;
    const reps = "reps" in edit ? edit.reps ?? null : row.reps;
    const sets = "sets" in edit ? edit.sets ?? null : row.sets;
    const exerciseNameAsWritten = (edit.exerciseNameAsWritten ?? row.exerciseNameAsWritten).trim();
    const whole = (n: number | null) => n == null || Number.isInteger(n);
    const valid = sets != null && whole(reps) && whole(sets)
      && checkHistoryNumbers({ exerciseNameAsWritten, weight, unit: row.unit, reps, sets }) == null;
    const changed = weight !== row.weight || reps !== row.reps || sets !== row.sets || exerciseNameAsWritten !== row.exerciseNameAsWritten;
    const shown = valid
      ? { ...row, exerciseNameAsWritten, weight: weight as number, reps: reps as number, sets: sets as number }
      : { ...row, exerciseNameAsWritten };
    return [{ index, row: shown, edited: changed, valid }];
  });
}

/** An incomplete line as a row the review can list: its missing numbers become empty boxes. The
 *  zeros are placeholders the review never shows or saves, because the edit beside it says what
 *  each box holds. */
export function incompleteAsRow<T extends IncompleteHistoryRow>(line: T): { row: Omit<T, "problem" | "weight" | "reps" | "sets"> & { weight: number; reps: number; sets: number }; edit: RowEdit } {
  const { problem: _problem, weight, reps, sets, ...rest } = line;
  return {
    row: { ...rest, weight: 0, reps: 0, sets: 1 },
    edit: { weight, reps: reps == null ? null : Math.round(reps), sets: sets == null ? 1 : Math.round(sets) },
  };
}

/** How far above a lifter's usual weight on a lift a set must sit to be pointed out. */
const FAR_ABOVE = 1.6;
/** How far below. Warm-up sets are light on purpose, so only a set a small fraction of the usual
 *  weight (185 read as 18) is pointed out. */
const FAR_BELOW = 0.25;
/** A lift needs this many sets in the upload before there is a "usual" to compare with. */
const MIN_SETS_TO_COMPARE = 3;
const KG_TO_LBS = 2.20462;

/**
 * The rows worth a second look: a weight far from what the same person lifted on the same lift
 * elsewhere in this upload (185 read as 1850, or as 18). It points; it never changes or drops a
 * row. `who` is whatever tells two people apart (the name as written).
 */
export function weightsWorthChecking(
  rows: ReadonlyArray<{ index: number; who: string; exerciseNameAsWritten: string; weight: number; unit: "lbs" | "kg" }>,
): Set<number> {
  const lbs = (r: { weight: number; unit: "lbs" | "kg" }) => (r.unit === "kg" ? r.weight * KG_TO_LBS : r.weight);
  const groups = rows.reduce((m, r) => {
    const key = `${r.who.toLowerCase()}\u0000${r.exerciseNameAsWritten.toLowerCase()}`;
    return m.set(key, [...(m.get(key) ?? []), r]);
  }, new Map<string, Array<(typeof rows)[number]>>());
  const flagged = [...groups.values()].flatMap((group) => {
    if (group.length < MIN_SETS_TO_COMPARE) return [];
    const sorted = group.map(lbs).sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const usual = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    return group.filter((r) => lbs(r) > usual * FAR_ABOVE || lbs(r) < usual * FAR_BELOW).map((r) => r.index);
  });
  return new Set(flagged);
}
