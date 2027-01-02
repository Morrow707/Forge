/**
 * "BRING YOUR HISTORY": an athlete's lifts from another app, read from its export file or from
 * screenshots of its history and PR screens, reviewed, then kept in `imported_lift_records` and
 * shown everywhere as "Imported from <app>". See shared/lift-history-import.ts for the reading
 * rules and shared/schema.ts for why the table stands apart from Forge's logged sets.
 *
 * The routes:
 *   POST   /api/athlete/history-import/read     files in, a draft out. Writes nothing.
 *   POST   /api/athlete/history-import/save     the reviewed rows. The only write.
 *   GET    /api/athlete/imported-history        the imports, the best set per lift, volume by month.
 *   GET    /api/athlete/imported-history/exercise/:exerciseId   one lift's imported sets, for its trend.
 *   DELETE /api/athlete/imported-history/:importId              takes one whole import back out.
 *
 * Any athlete may bring their own history, coached or not: it is a record of what they did, not
 * coaching. Screenshots are read by the model, under the daily ceiling every model call has; an
 * export file with headings Forge recognises is read here with no model at all.
 */
import type { Express, Request, RequestHandler } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { requireRole } from "./auth";
import { storage } from "./storage";
import { aiEnabled, askClaudeFileStructured, askClaudeStructured } from "./ai";
import { ImportFileError, MAX_IMPORT_BYTES, identifyUpload, type ImportSource } from "./program-import";
import { SpreadsheetReadError, parseCsv, readXlsx } from "./spreadsheet-reader";
import { exercises, importedLiftRecords, users } from "@shared/schema";
import { MAX_SUGGESTIONS, matchImportedExercise, type ImportMatch, type LibraryExercise } from "@shared/program-import";
import {
  KNOWN_HISTORY_APPS,
  MAX_ROWS_PER_SAVE,
  MAX_SCREENSHOTS,
  OTHER_APP,
  estimatedOneRm,
  findHistoryColumns,
  keepAndCollapse,
  readHistoryDate,
  readHistoryGrid,
  readHistoryNumber,
  readHistoryUnit,
  incompleteSentence,
  weightInLbs,
  type HistoryRow,
  type IncompleteHistoryRow,
  type ReadRows,
} from "@shared/lift-history-import";
import type { WeightUnit } from "@shared/weight-units";

const MAX_LIBRARY_NAMES = 2500;
const INSERT_CHUNK = 1000;
const MODEL_MAX_TOKENS = 12000;
const MAX_APP_NAME = 60;
const MAX_NAME = 200;
const MAX_LABEL = 120;
/** A user id no account has, for an empty "uploaded by one of these" list. */
const NOBODY = -1;
const FORBIDDEN = 403;
const YEAR_MONTH = "YYYY-MM".length;
const CENTS = 100;
const HTTP = { badRequest: 400, notFound: 404, unprocessable: 422 } as const;
/** The four bytes every .xlsx (a ZIP) starts with: "PK\x03\x04". */
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

export type HistoryDraft = {
  sourceKind: "file" | "screenshot";
  /** The app the model or the file's shape suggests, when it can tell. */
  suggestedApp: string | null;
  rows: HistoryRow[];
  /** Lines the source showed that still need a number: listed in the review with empty boxes. */
  incomplete: IncompleteHistoryRow[];
  exercises: Array<{ nameAsWritten: string; setCount: number; match: ImportMatch }>;
  /** Rows that need a date before they can be saved. */
  missingDates: number;
  notices: string[];
  library: LibraryExercise[];
};

// ---------------------------------------------------------------------------------------------
// The model, for screenshots and for a file whose headings were not recognised
// ---------------------------------------------------------------------------------------------

const HISTORY_TOOL = {
  name: "report_lift_history",
  description: "Reports every weight-and-reps set or personal record shown, exactly as written.",
  input_schema: {
    type: "object",
    properties: {
      appName: { type: "string", description: "The training app these screens or this file come from, if it is plain (its name or logo is shown)." },
      note: { type: "string", description: "Only if something was unreadable: one plain sentence saying what." },
      rows: {
        type: "array",
        items: {
          type: "object",
          properties: {
            exercise: { type: "string", description: "The exercise name exactly as shown." },
            date: { type: "string", description: "YYYY-MM-DD, only if a date is shown for this set or record." },
            weight: { type: "number", description: "The load lifted, as a number." },
            unit: { type: "string", enum: ["lbs", "kg"], description: "Only if the screen shows the unit." },
            reps: { type: "integer" },
            sets: { type: "integer", description: "How many sets at this weight and reps, when one line stands for several (3x5 is 3)." },
            isPersonalRecord: { type: "boolean", description: "True when the screen marks it as a PR, record or best." },
          },
          required: ["exercise"],
        },
      },
    },
    required: ["rows"],
  },
} as const;

const SYSTEM_PROMPT = [
  "You read an athlete's lifting history from another training app: screenshots of its history, workout or personal-record screens, or an exported file. Report it through the tool exactly as shown.",
  "Rules:",
  "1. Transcribe; never estimate. Leave a field out when it is not shown or you cannot read it; never guess a date, a unit or a number.",
  "2. Report EVERY set and record line you can see, so nothing on the screen is lost: one row per distinct line, with sets for a line that stands for several. A line whose weight or reps is missing or unreadable is still reported, with that field left out.",
  "3. A screen that shows a workout's date at the top applies that date to every set under it.",
  "4. A row marked PR, record, best, or with a trophy or star beside it is isPersonalRecord true.",
  "5. A bodyweight, timed or distance set is still reported, with weight left out.",
].join("\n");

type RawHistory = { appName?: string | null; note?: string | null; rows: Array<Record<string, unknown>> };
export type HistoryModel = (source: ImportSource) => Promise<RawHistory | null>;

const defaultHistoryModel: HistoryModel = async (source) => {
  const options = { feature: "lift-history-import", maxTokens: MODEL_MAX_TOKENS };
  if (source.kind === "text") {
    return askClaudeStructured<RawHistory>(SYSTEM_PROMPT, `The athlete's exported file:\n${source.text}`, HISTORY_TOOL, options);
  }
  const file = source.kind === "pdf"
    ? { kind: "pdf" as const, data: source.data }
    : { kind: "image" as const, mediaType: source.mediaType, data: source.data };
  return askClaudeFileStructured<RawHistory>(SYSTEM_PROMPT, "Read the lifting history shown above.", file, HISTORY_TOOL, options);
};

let historyModel: HistoryModel = defaultHistoryModel;
let modelAvailable = () => aiEnabled;

/** Tests have no AI key: they hand in a fake reader. */
export function setHistoryModelForTests(model: HistoryModel | null): void {
  historyModel = model ?? defaultHistoryModel;
  modelAvailable = model ? () => true : () => aiEnabled;
}

const rawRowSchema = z.object({
  exercise: z.union([z.string(), z.number()]).transform(String),
  date: z.string().nullish(),
  weight: z.union([z.number(), z.string()]).nullish(),
  unit: z.string().nullish(),
  reps: z.union([z.number(), z.string()]).nullish(),
  sets: z.union([z.number(), z.string()]).nullish(),
  isPersonalRecord: z.boolean().nullish(),
});

function rowsFromModel(raw: RawHistory, defaultUnit: WeightUnit, today: string): ReadRows {
  const read = raw.rows.flatMap((r) => {
    const parsed = rawRowSchema.safeParse(r);
    if (!parsed.success) return [];
    const p = parsed.data;
    return [{
      exerciseNameAsWritten: p.exercise.trim(),
      date: p.date ? readHistoryDate(p.date, today) : null,
      weight: readHistoryNumber(p.weight == null ? null : String(p.weight)),
      unit: readHistoryUnit(p.unit) ?? defaultUnit,
      reps: readHistoryNumber(p.reps == null ? null : String(p.reps)),
      sets: readHistoryNumber(p.sets == null ? null : String(p.sets)) ?? 1,
      markedPr: p.isPersonalRecord === true,
    }];
  });
  return keepAndCollapse(read);
}

// ---------------------------------------------------------------------------------------------
// Reading the upload
// ---------------------------------------------------------------------------------------------

export type Upload = { buffer: Buffer; originalname?: string };
type OneRead = { kind: "file" | "screenshot"; read: ReadRows; app: string | null; notice: string | null };

const isZip = (buf: Buffer) => ZIP_MAGIC.every((b, i) => buf[i] === b);

/** A spreadsheet's grid when the bytes are one, else null (a photo, a PDF, something else). */
export function gridOf(file: Upload): string[][] | null {
  if (isZip(file.buffer) && !(file.originalname ?? "").toLowerCase().endsWith(".numbers")) {
    try {
      return readXlsx(file.buffer).flatMap((sheet) => sheet.rows);
    } catch (err) {
      if (err instanceof SpreadsheetReadError) throw new ImportFileError(err.sentence);
      throw err;
    }
  }
  try {
    const source = identifyUpload(file.buffer, file.originalname ?? "");
    return source.kind === "text" && source.format === "csv" ? parseCsv(file.buffer.toString("utf8")) : null;
  } catch {
    return null;
  }
}

async function readOne(file: Upload, defaultUnit: WeightUnit, today: string): Promise<OneRead> {
  const grid = gridOf(file);
  const columns = grid ? findHistoryColumns(grid) : null;
  if (grid && columns) return { kind: "file", read: readHistoryGrid(grid, columns, defaultUnit, today), app: null, notice: null };

  const source = identifyUpload(file.buffer, file.originalname ?? "");
  if (!modelAvailable()) {
    throw new ImportFileError(source.kind === "image"
      ? "Reading screenshots needs Forge's AI, which isn't set up on this server."
      : "Forge couldn't find the date, exercise, weight and reps columns in that file.");
  }
  const raw = await historyModel(source);
  if (!raw || !Array.isArray(raw.rows)) {
    throw new ImportFileError("Forge couldn't read any lifts from that. For a screenshot, make sure the weights and reps are on screen.");
  }
  return {
    kind: source.kind === "text" ? "file" : "screenshot",
    read: rowsFromModel(raw, defaultUnit, today),
    app: raw.appName?.trim() || null,
    notice: raw.note?.trim() || null,
  };
}

/**
 * An app's lift name to Forge's library. Apps write the equipment in brackets ("Bench Press
 * (Barbell)", "Squat (Barbell)"), so the name is also tried without the bracket and with the
 * equipment in front ("Barbell Squat"). The first candidate that matches exactly one exercise wins;
 * otherwise the row is flagged with suggestions from all of them, best first.
 */
export function matchHistoryName(nameAsWritten: string, library: readonly LibraryExercise[]): ImportMatch {
  // A trailing bracket: "Squat (Barbell)" -> "Squat" and "Barbell"; "Squat" alone does not match.
  // https://regex101.com/?regex=%5E(.*%3F)%5Cs*%5C((%5B%5E)%5D%2B)%5C)%5Cs*%24&testString=Squat%20(Barbell)
  const bracket = nameAsWritten.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const candidates = bracket
    ? [nameAsWritten, bracket[1], `${bracket[2]} ${bracket[1]}`]
    : [nameAsWritten];
  const tries = candidates.map((c) => matchImportedExercise(c, null, library));
  const matched = tries.find((m) => m.status === "matched");
  if (matched) return matched;
  // Suggestions from the plain name first: the search puts the plain lift on top of its own
  // variations ("squat" -> Back Squat), where "squat barbell" ranks a Barbell Squat Jump first.
  const byPlainNameFirst = bracket ? [tries[1], tries[2], tries[0]] : tries;
  const suggestions = byPlainNameFirst.flatMap((m) => (m.status === "flagged" ? m.suggestions : []));
  const unique = suggestions.filter((ex, i) => suggestions.findIndex((s) => s.id === ex.id) === i);
  return { status: "flagged", suggestions: unique.slice(0, MAX_SUGGESTIONS) };
}

export function toLibrary(rows: Array<{ id: number; name: string; category?: string | null; muscleGroup?: string | null; equipment?: string | null }>): LibraryExercise[] {
  return rows.map((r) => ({ id: r.id, name: r.name, category: r.category ?? null, muscleGroup: r.muscleGroup ?? null, equipment: r.equipment ?? null }));
}

/** Every file in, one draft out. Throws ImportFileError with the sentence the athlete sees. */
export async function draftHistoryFromUploads(files: Upload[], defaultUnit: WeightUnit, today: string, library: LibraryExercise[]): Promise<HistoryDraft> {
  const reads = await files.reduce<Promise<OneRead[]>>(async (acc, f) => [...(await acc), await readOne(f, defaultUnit, today)], Promise.resolve([]));
  const merged = keepAndCollapse(reads.flatMap((r) => r.read.rows));
  const rows = merged.rows;
  // NOTHING IS DROPPED (2026-12-31): a line whose weight or reps could not be read is carried to
  // the review with its boxes empty. A line with no lift name and no number is an empty row.
  const incomplete = reads.flatMap((r) => r.read.incomplete)
    .filter((l) => l.exerciseNameAsWritten.trim() || l.weight != null || l.reps != null);
  if (rows.length === 0 && incomplete.length === 0) {
    throw new ImportFileError("Forge didn't find any lifts in that. Check it is your lifting history.");
  }
  const everyLine = [...rows, ...incomplete.map((l) => ({ ...l, sets: l.sets ?? 1 }))];
  const counts = everyLine
    .filter((r) => r.exerciseNameAsWritten.trim())
    .reduce((m, r) => m.set(r.exerciseNameAsWritten, (m.get(r.exerciseNameAsWritten) ?? 0) + r.sets), new Map<string, number>());
  const exercisesFound = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([nameAsWritten, setCount]) => ({ nameAsWritten, setCount, match: matchHistoryName(nameAsWritten, library) }));
  const notices = [incompleteSentence(incomplete.length), ...reads.map((r) => r.notice)].filter((n): n is string => !!n);
  return {
    sourceKind: reads.some((r) => r.kind === "screenshot") ? "screenshot" : "file",
    suggestedApp: reads.map((r) => r.app).find((a) => a) ?? null,
    rows,
    incomplete,
    exercises: exercisesFound,
    missingDates: everyLine.filter((r) => r.date == null).length,
    notices,
    library,
  };
}

// ---------------------------------------------------------------------------------------------
// Saving and reading back
// ---------------------------------------------------------------------------------------------

export const today = () => new Date().toISOString().slice(0, "YYYY-MM-DD".length);

export const saveSchema = z.object({
  sourceApp: z.string().trim().min(1).max(MAX_APP_NAME),
  sourceKind: z.enum(["file", "screenshot"]),
  rows: z.array(z.object({
    exerciseNameAsWritten: z.string().trim().min(1).max(MAX_NAME),
    exerciseId: z.number().int().positive().nullable(),
    // A calendar date: matches "2024-03-02", rejects "3/2/2024".
    // https://regex101.com/?regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24&testString=2024-03-02
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    weight: z.number().positive(),
    unit: z.enum(["lbs", "kg"]),
    reps: z.number().int().positive(),
    sets: z.number().int().positive().default(1),
    markedPr: z.boolean().default(false),
    // Only a coach's import carries these (shared/coach-history-import.ts).
    workoutLabel: z.string().trim().max(MAX_LABEL).nullish(),
    position: z.number().int().min(0).nullish(),
  })).min(1).max(MAX_ROWS_PER_SAVE),
});

/** What a coach's import adds to every row it saves. Absent for an athlete's own import. */
export type ImportProvenance = {
  /** One id for the whole upload, shared by every athlete on it. */
  importId: string;
  importedByUserId: number;
  programName: string | null;
};

const sameSetKey = (r: { date: string | null; exerciseNameAsWritten: string; weight: number; unit: string; reps: number }) =>
  [r.date ?? "", r.exerciseNameAsWritten.toLowerCase(), r.weight, r.unit, r.reps].join("|");

/** `saved` and `alreadyThere` are sets; `refused` is rows the checks turned away. */
export type SaveResult = { importId: string; saved: number; alreadyThere: number; refused: number };

/** The reviewed rows, kept. A row that fails the same checks as the reader, names an exercise the
 *  athlete cannot see, or carries a future date is refused and counted, never stored. */
export async function saveImportedHistory(
  athleteId: number,
  input: z.infer<typeof saveSchema>,
  visibleIds: ReadonlySet<number>,
  provenance: ImportProvenance | null = null,
): Promise<SaveResult> {
  const now = today();
  const checked = keepAndCollapse(input.rows.map((r) => ({ ...r, date: readHistoryDate(r.date, now) })));
  const byName = new Map(input.rows.map((r) => [r.exerciseNameAsWritten, r.exerciseId]));
  // The workout and place of the first line that makes up each kept set.
  const placeOf = input.rows.reduce((m, r) => {
    const key = sameSetKey({ ...r, date: readHistoryDate(r.date, now) });
    return m.has(key) ? m : m.set(key, { workoutLabel: r.workoutLabel?.trim() || null, position: r.position ?? null });
  }, new Map<string, { workoutLabel: string | null; position: number | null }>());
  const usable = checked.rows.filter((r) => r.date != null);
  const refused = input.rows.length - input.rows.filter((r) => readHistoryDate(r.date, now)).length
    + Object.values(checked.skipped).reduce((a, b) => a + b, 0);
  const importId = provenance?.importId ?? randomUUID();
  const values = usable.map((r) => {
    const chosen = byName.get(r.exerciseNameAsWritten) ?? null;
    const place = placeOf.get(sameSetKey(r));
    return {
      athleteId,
      importId,
      importedByUserId: provenance?.importedByUserId ?? null,
      programName: provenance?.programName ?? null,
      workoutLabel: place?.workoutLabel ?? null,
      position: place?.position ?? null,
      sourceApp: input.sourceApp,
      sourceKind: input.sourceKind,
      exerciseId: chosen != null && visibleIds.has(chosen) ? chosen : null,
      exerciseNameAsWritten: r.exerciseNameAsWritten,
      date: r.date as string,
      weight: r.weight,
      weightUnit: r.unit,
      weightLbs: Math.round(weightInLbs(r.weight, r.unit) * CENTS) / CENTS,
      reps: r.reps,
      sets: r.sets,
      markedPr: r.markedPr,
    };
  });
  const chunks = Array.from({ length: Math.ceil(values.length / INSERT_CHUNK) }, (_, i) => values.slice(i * INSERT_CHUNK, (i + 1) * INSERT_CHUNK));
  // Counted in SETS, the unit the athlete reads ("Saved 8 sets"), not rows.
  const saved = await chunks.reduce<Promise<number>>(async (acc, chunk) => {
    const inserted = await db.insert(importedLiftRecords).values(chunk).onConflictDoNothing().returning({ sets: importedLiftRecords.sets });
    return (await acc) + inserted.reduce((n, r) => n + r.sets, 0);
  }, Promise.resolve(0));
  const offered = values.reduce((n, v) => n + v.sets, 0);
  return { importId, saved, alreadyThere: offered - saved, refused };
}

export type ImportedBest = {
  exerciseId: number | null;
  exerciseName: string;
  weight: number;
  unit: WeightUnit;
  reps: number;
  date: string;
  sourceApp: string;
  markedPr: boolean;
};

/** One workout as it was done: every imported set of one day, in the order the sheet wrote them. */
export type ImportedSession = {
  date: string;
  /** The workout's name on the sheet ("Week 3 Day 2"), when it had one. */
  workoutLabel: string | null;
  /** The old program it came from, when the coach named one. */
  programName: string | null;
  sourceApp: string;
  addedByCoach: boolean;
  lifts: Array<{
    exerciseId: number | null;
    exerciseName: string;
    sets: Array<{ weight: number; unit: WeightUnit; reps: number; sets: number; markedPr: boolean }>;
  }>;
};

export type ImportedHistorySummary = {
  imports: Array<{
    importId: string;
    sourceApp: string;
    sourceKind: string;
    savedAt: string;
    sets: number;
    firstDate: string;
    lastDate: string;
    programName: string | null;
    /** A coach uploaded it, so the coach removes it; the athlete's own are the athlete's to remove. */
    addedByCoach: boolean;
  }>;
  /** Every workout, newest first. */
  sessions: ImportedSession[];
  /** The heaviest set per lift (more reps breaks a tie), labelled with its app. */
  bests: ImportedBest[];
  /** Total weight moved per month, in pounds. */
  volumeByMonth: Array<{ month: string; volumeLbs: number; sets: number }>;
};

export async function importedHistoryFor(athleteId: number): Promise<ImportedHistorySummary> {
  const rows = await db
    .select({
      importId: importedLiftRecords.importId,
      sourceApp: importedLiftRecords.sourceApp,
      sourceKind: importedLiftRecords.sourceKind,
      createdAt: importedLiftRecords.createdAt,
      exerciseId: importedLiftRecords.exerciseId,
      exerciseNameAsWritten: importedLiftRecords.exerciseNameAsWritten,
      libraryName: exercises.name,
      date: importedLiftRecords.date,
      weight: importedLiftRecords.weight,
      weightUnit: importedLiftRecords.weightUnit,
      weightLbs: importedLiftRecords.weightLbs,
      reps: importedLiftRecords.reps,
      sets: importedLiftRecords.sets,
      markedPr: importedLiftRecords.markedPr,
      importedByUserId: importedLiftRecords.importedByUserId,
      programName: importedLiftRecords.programName,
      workoutLabel: importedLiftRecords.workoutLabel,
    })
    .from(importedLiftRecords)
    .leftJoin(exercises, eq(importedLiftRecords.exerciseId, exercises.id))
    .where(eq(importedLiftRecords.athleteId, athleteId))
    .orderBy(asc(importedLiftRecords.date), asc(importedLiftRecords.position), asc(importedLiftRecords.id));
  const byCoach = (r: { importedByUserId: number | null }) => r.importedByUserId != null && r.importedByUserId !== athleteId;

  const imports = [...rows.reduce((m, r) => {
    const prior = m.get(r.importId);
    m.set(r.importId, prior
      ? { ...prior, sets: prior.sets + r.sets, lastDate: r.date > prior.lastDate ? r.date : prior.lastDate }
      : {
        importId: r.importId,
        sourceApp: r.sourceApp,
        sourceKind: r.sourceKind,
        savedAt: r.createdAt.toISOString(),
        sets: r.sets,
        firstDate: r.date,
        lastDate: r.date,
        programName: r.programName,
        addedByCoach: byCoach(r),
      });
    return m;
  }, new Map<string, ImportedHistorySummary["imports"][number]>()).values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));

  const bestByLift = rows.reduce((m, r) => {
    const key = r.exerciseId != null ? `id:${r.exerciseId}` : `name:${r.exerciseNameAsWritten.toLowerCase()}`;
    const prior = m.get(key);
    const better = !prior || r.weightLbs > prior.weightLbs || (r.weightLbs === prior.weightLbs && r.reps > prior.reps);
    if (better) m.set(key, r);
    return m;
  }, new Map<string, (typeof rows)[number]>());
  const bests = [...bestByLift.values()]
    .map((r) => ({
      exerciseId: r.exerciseId,
      exerciseName: r.libraryName ?? r.exerciseNameAsWritten,
      weight: r.weight,
      unit: r.weightUnit as WeightUnit,
      reps: r.reps,
      date: r.date,
      sourceApp: r.sourceApp,
      markedPr: r.markedPr,
    }))
    .sort((a, b) => a.exerciseName.localeCompare(b.exerciseName));

  const volumeByMonth = [...rows.reduce((m, r) => {
    const month = r.date.slice(0, YEAR_MONTH);
    const prior = m.get(month) ?? { month, volumeLbs: 0, sets: 0 };
    m.set(month, { month, volumeLbs: prior.volumeLbs + r.weightLbs * r.reps * r.sets, sets: prior.sets + r.sets });
    return m;
  }, new Map<string, { month: string; volumeLbs: number; sets: number }>()).values()]
    .map((v) => ({ ...v, volumeLbs: Math.round(v.volumeLbs) }))
    .sort((a, b) => a.month.localeCompare(b.month));

  // One session per day, per upload, per workout name: two programs on one date stay two workouts.
  const sessions = [...rows.reduce((m, r) => {
    const key = [r.date, r.importId, (r.workoutLabel ?? "").toLowerCase()].join("|");
    const session = m.get(key) ?? {
      date: r.date,
      workoutLabel: r.workoutLabel,
      programName: r.programName,
      sourceApp: r.sourceApp,
      addedByCoach: byCoach(r),
      lifts: [],
    };
    const liftName = r.libraryName ?? r.exerciseNameAsWritten;
    const set = { weight: r.weight, unit: r.weightUnit as WeightUnit, reps: r.reps, sets: r.sets, markedPr: r.markedPr };
    const known = session.lifts.some((l) => l.exerciseName === liftName);
    const lifts = known
      ? session.lifts.map((l) => (l.exerciseName === liftName ? { ...l, sets: [...l.sets, set] } : l))
      : [...session.lifts, { exerciseId: r.exerciseId, exerciseName: liftName, sets: [set] }];
    return m.set(key, { ...session, lifts });
  }, new Map<string, ImportedSession>()).values()].sort((a, b) => b.date.localeCompare(a.date));

  return { imports, sessions, bests, volumeByMonth };
}

export type ImportedPoint = { date: string; weight: number; weightUnit: WeightUnit; reps: number; sets: number; estimatedOneRm: number; sourceApp: string; markedPr: boolean };

/** One lift's imported sets, oldest first: the heaviest set of each day, for the trend chart. */
export async function importedPointsFor(athleteId: number, exerciseId: number): Promise<ImportedPoint[]> {
  const rows = await db
    .select()
    .from(importedLiftRecords)
    .where(and(eq(importedLiftRecords.athleteId, athleteId), eq(importedLiftRecords.exerciseId, exerciseId)))
    .orderBy(asc(importedLiftRecords.date));
  const byDay = rows.reduce((m, r) => {
    const prior = m.get(r.date);
    if (!prior || r.weightLbs > prior.weightLbs) m.set(r.date, r);
    return m;
  }, new Map<string, (typeof rows)[number]>());
  return [...byDay.values()].map((r) => ({
    date: r.date,
    weight: r.weight,
    weightUnit: r.weightUnit as WeightUnit,
    reps: r.reps,
    sets: r.sets,
    estimatedOneRm: estimatedOneRm(r.weight, r.reps),
    sourceApp: r.sourceApp,
    markedPr: r.markedPr,
  }));
}

/** Which of these uploads still have a row on somebody. An upload with none is gone, and the
 *  sheets kept for it go with it (server/history-import-files.ts). */
export async function importIdsStillOnFile(importIds: readonly string[]): Promise<Set<string>> {
  if (importIds.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ importId: importedLiftRecords.importId })
    .from(importedLiftRecords)
    .where(inArray(importedLiftRecords.importId, [...importIds]));
  return new Set(rows.map((r) => r.importId));
}

/** Whether this upload was brought in by one of these accounts (a coach's own staff). */
export async function importWasBroughtInBy(importId: string, userIds: readonly number[]): Promise<boolean> {
  if (userIds.length === 0) return false;
  const [row] = await db
    .select({ id: importedLiftRecords.id })
    .from(importedLiftRecords)
    .where(and(eq(importedLiftRecords.importId, importId), inArray(importedLiftRecords.importedByUserId, [...userIds])))
    .limit(1);
  return !!row;
}

/** EVERY UPLOAD A COACH'S STAFF BROUGHT IN, ONE LINE EACH (2027-01-01), for the coach's page of
 *  history uploads: when, from what, for which athletes and how many sets each, and the dates the
 *  workouts span. Only rows this staff uploaded, and only athletes in the list given (the coach's
 *  own roster, team narrowing applied by the caller). Newest upload first. */
export type StaffHistoryUpload = {
  importId: string;
  addedOn: string;
  sourceApp: string;
  sourceKind: string;
  programNames: string[];
  firstDate: string;
  lastDate: string;
  sets: number;
  athletes: { athleteId: number; sets: number }[];
};

const MOST_PROGRAM_NAMES = 3;

export async function staffHistoryUploads(coachIds: readonly number[], athleteIds: readonly number[]): Promise<StaffHistoryUpload[]> {
  if (coachIds.length === 0 || athleteIds.length === 0) return [];
  const rows = await db
    .select({
      importId: importedLiftRecords.importId,
      athleteId: importedLiftRecords.athleteId,
      sourceApp: importedLiftRecords.sourceApp,
      sourceKind: importedLiftRecords.sourceKind,
      programName: importedLiftRecords.programName,
      date: importedLiftRecords.date,
      sets: importedLiftRecords.sets,
      createdAt: importedLiftRecords.createdAt,
    })
    .from(importedLiftRecords)
    .where(and(inArray(importedLiftRecords.importedByUserId, [...coachIds]), inArray(importedLiftRecords.athleteId, [...athleteIds])));
  const byUpload = rows.reduce((m, r) => m.set(r.importId, [...(m.get(r.importId) ?? []), r]), new Map<string, typeof rows>());
  return [...byUpload.entries()]
    .map(([importId, mine]): StaffHistoryUpload => {
      const first = mine[0]!;
      const dates = mine.map((r) => r.date).sort();
      const perAthlete = mine.reduce((m, r) => m.set(r.athleteId, (m.get(r.athleteId) ?? 0) + r.sets), new Map<number, number>());
      return {
        importId,
        addedOn: mine.reduce((earliest, r) => (r.createdAt < earliest ? r.createdAt : earliest), first.createdAt).toISOString(),
        sourceApp: first.sourceApp,
        sourceKind: first.sourceKind,
        programNames: [...new Set(mine.map((r) => r.programName).filter((n): n is string => !!n))].slice(0, MOST_PROGRAM_NAMES),
        firstDate: dates[0]!,
        lastDate: dates[dates.length - 1]!,
        sets: mine.reduce((total, r) => total + r.sets, 0),
        athletes: [...perAthlete.entries()].map(([athleteId, sets]) => ({ athleteId, sets })),
      };
    })
    .sort((a, b) => b.addedOn.localeCompare(a.addedOn));
}

/** Who is taking an import back out: the athlete (their own uploads only) or a coach's staff
 *  (what that staff uploaded only). Neither removes what the other brought in. */
export type ImportRemover = { kind: "athlete" } | { kind: "staff"; coachIds: number[] };

export type DeleteImportResult = { removed: number; belongsToSomeoneElse: boolean };

export async function deleteImport(athleteId: number, importId: string, by: ImportRemover = { kind: "athlete" }): Promise<DeleteImportResult> {
  const thisImport = and(eq(importedLiftRecords.athleteId, athleteId), eq(importedLiftRecords.importId, importId));
  const theirs = by.kind === "athlete"
    ? or(isNull(importedLiftRecords.importedByUserId), eq(importedLiftRecords.importedByUserId, athleteId))
    : inArray(importedLiftRecords.importedByUserId, by.coachIds.length > 0 ? by.coachIds : [NOBODY]);
  const removed = await db
    .delete(importedLiftRecords)
    .where(and(thisImport, theirs))
    .returning({ id: importedLiftRecords.id });
  if (removed.length > 0) return { removed: removed.length, belongsToSomeoneElse: false };
  const [left] = await db.select({ id: importedLiftRecords.id }).from(importedLiftRecords).where(thisImport).limit(1);
  return { removed: 0, belongsToSomeoneElse: !!left };
}

// ---------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: MAX_SCREENSHOTS } });

export const receiveFiles: RequestHandler = (req, res, next) => {
  upload.array("files", MAX_SCREENSHOTS)(req, res, (err: unknown) => {
    if (!err) return next();
    const code = (err as { code?: string }).code ?? "";
    const sentences: Record<string, string> = {
      LIMIT_FILE_SIZE: "One of those files is over 15 MB. A normal screenshot or export is far smaller; check it is the right file.",
      LIMIT_FILE_COUNT: `Choose up to ${MAX_SCREENSHOTS} files at a time.`,
      LIMIT_UNEXPECTED_FILE: `Choose up to ${MAX_SCREENSHOTS} files at a time.`,
    };
    res.status(HTTP.badRequest).json({ message: sentences[code] ?? "Forge couldn't receive that. Choose the files again and retry." });
  });
};

const athleteId = (req: Request) => (req.user as { id: number }).id;

/** What an athlete's lifts are matched against: Forge's library and their own exercises, plus every
 *  exercise of a coach they have a seat with (a parked seat included: they trained under that coach),
 *  since a coach's program is where most of their logged lifts come from. */
async function visibleLibrary(id: number): Promise<LibraryExercise[]> {
  const seats = await storage.getCoachSeatsForAthlete(id);
  const lists = await Promise.all([id, ...seats.map((s) => s.coachId)].map((owner) => storage.getVisibleExercisesForCoach(owner)));
  const byId = new Map(lists.flat().map((e) => [e.id, e]));
  return toLibrary([...byId.values()].slice(0, MAX_LIBRARY_NAMES));
}

export function registerLiftHistoryImportRoutes(app: Express): void {
  app.post("/api/athlete/history-import/read", requireRole("athlete"), receiveFiles, async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      return res.status(HTTP.badRequest).json({ message: "Choose your app's export file, or screenshots of its history or PR screens." });
    }
    const [user] = await db.select({ unit: users.preferredWeightUnit }).from(users).where(eq(users.id, athleteId(req)));
    try {
      const draft = await draftHistoryFromUploads(files, (user?.unit ?? "lbs") as WeightUnit, today(), await visibleLibrary(athleteId(req)));
      return res.json(draft);
    } catch (err) {
      if (err instanceof ImportFileError) return res.status(HTTP.unprocessable).json({ message: err.sentence, importRefused: true });
      throw err;
    }
  });

  app.post("/api/athlete/history-import/save", requireRole("athlete"), async (req, res) => {
    const parsed = saveSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(HTTP.badRequest).json({ message: "Every row needs an exercise, a date, a weight and reps before it can be saved." });
    }
    const ids = parsed.data.rows.flatMap((r) => (r.exerciseId != null ? [r.exerciseId] : []));
    const visible = ids.length === 0
      ? new Set<number>()
      : new Set((await visibleLibrary(athleteId(req))).map((e) => e.id).filter((id) => ids.includes(id)));
    return res.json(await saveImportedHistory(athleteId(req), parsed.data, visible));
  });

  app.get("/api/athlete/imported-history", requireRole("athlete"), async (req, res) => {
    res.json(await importedHistoryFor(athleteId(req)));
  });

  app.get("/api/athlete/imported-history/exercise/:exerciseId", requireRole("athlete"), async (req, res) => {
    const exerciseId = Number(req.params.exerciseId);
    if (!Number.isInteger(exerciseId) || exerciseId <= 0) return res.status(HTTP.badRequest).json({ message: "exerciseId must be a number" });
    res.json(await importedPointsFor(athleteId(req), exerciseId));
  });

  app.delete("/api/athlete/imported-history/:importId", requireRole("athlete"), async (req, res) => {
    const result = await deleteImport(athleteId(req), String(req.params.importId));
    if (result.belongsToSomeoneElse) {
      return res.status(FORBIDDEN).json({ message: "Your coach added that history, so it is your coach's to remove. Ask them if it is wrong." });
    }
    if (result.removed === 0) return res.status(HTTP.notFound).json({ message: "That import isn't on your account." });
    res.json({ removed: result.removed });
  });
}

/** For the review dialog's app picker, sent with nothing else. */
export const HISTORY_APP_CHOICES = [...KNOWN_HISTORY_APPS, OTHER_APP];
