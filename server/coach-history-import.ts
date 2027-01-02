/* eslint-disable ts-patterns/no-magic-numbers -- HTTP statuses are named at the top; behaviour is pinned by a-coach-brings-in-old-history.itest.ts */
/**
 * A COACH BRINGS IN OLD HISTORY FOR THE ROSTER (2026-12-31). The rules and the reasons are in
 * shared/coach-history-import.ts; the storage and every read of it stay in
 * server/lift-history-import.ts, the one module that touches the table.
 *
 * The routes:
 *   POST   /api/coach/history-import/read                       files in, a draft out. Writes nothing.
 *   POST   /api/coach/history-import/save                       the reviewed rows, each on its athlete.
 *   GET    /api/coach/roster/:athleteId/imported-history        one athlete's imported history, by workout.
 *   DELETE /api/coach/roster/:athleteId/imported-history/:importId   takes back what this staff uploaded.
 *
 * Who: a coach, for athletes on their own roster as the roster read scopes it (so a narrowed
 * assistant reaches only their teams, and another program's coach reaches nobody). A parked athlete
 * counts: it is their history. Reading the files needs the program's plan, like every coach AI
 * route; a spreadsheet whose columns Forge recognises is read with no model at all.
 */
import type { Express, Request, RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { requireRole } from "./auth";
import { storage } from "./storage";
import { aiEnabled, askClaudeFileStructured, askClaudeStructured } from "./ai";
import { ImportFileError, identifyUpload, type ImportSource } from "./program-import";
import { keepHistoryImportFiles, keptSheetsFor, purgeHistoryImportFilesWithNoRows } from "./history-import-files";
import {
  deleteImport,
  gridOf,
  importWasBroughtInBy,
  importedHistoryFor,
  matchHistoryName,
  receiveFiles,
  saveImportedHistory,
  saveSchema,
  staffHistoryUploads,
  today,
  toLibrary,
  type Upload,
} from "./lift-history-import";
import { users } from "@shared/schema";
import type { ImportMatch, LibraryExercise } from "@shared/program-import";
import {
  MAX_ROWS_PER_SAVE,
  findHistoryColumns,
  readHistoryDate,
  readHistoryNumber,
  readHistoryUnit,
  incompleteSentence,
} from "@shared/lift-history-import";
import {
  findPeopleColumns,
  keepAndCollapseByWorkout,
  matchSheetAthlete,
  personKey,
  readCoachHistoryGrid,
  type AthleteMatch,
  type CoachHistoryRow,
  type CoachIncompleteRow,
  type CoachRawRow,
  type CoachReadRows,
} from "@shared/coach-history-import";
import type { WeightUnit } from "@shared/weight-units";

const MAX_LIBRARY_NAMES = 2500;
const MODEL_MAX_TOKENS = 16000;
const MAX_APP_NAME = 60;
const MAX_LABEL = 120;
const HTTP = { badRequest: 400, forbidden: 403, notFound: 404, unprocessable: 422 } as const;

export type CoachHistoryDraft = {
  sourceKind: "file" | "screenshot";
  /** The old program's name, when the sheet shows one. */
  programName: string | null;
  rows: CoachHistoryRow[];
  /** Lines the sheet showed that still need a number: listed in the review with empty boxes. */
  incomplete: CoachIncompleteRow[];
  exercises: Array<{ nameAsWritten: string; setCount: number; match: ImportMatch }>;
  /** Each name on the sheet (null: sets under no name) and who Forge proposes it is. */
  people: Array<{ nameAsWritten: string | null; setCount: number; match: AthleteMatch }>;
  roster: Array<{ id: number; name: string }>;
  notices: string[];
  library: LibraryExercise[];
};

// ---------------------------------------------------------------------------------------------
// The model, for scans, screenshots and a spreadsheet whose columns were not recognised
// ---------------------------------------------------------------------------------------------

const COACH_HISTORY_TOOL = {
  name: "report_team_lift_history",
  description: "Reports every weight-and-reps set shown, exactly as written, with the athlete and the workout it belongs to.",
  input_schema: {
    type: "object",
    properties: {
      programName: { type: "string", description: "The program's title, only if the sheet shows one." },
      note: { type: "string", description: "Only if something was unreadable: one plain sentence saying what." },
      rows: {
        type: "array",
        items: {
          type: "object",
          properties: {
            athlete: { type: "string", description: "The athlete this set belongs to, exactly as the sheet names them. Leave out when the sheet names nobody." },
            workout: { type: "string", description: "The workout this set belongs to, as the sheet labels it: 'Week 3 Day 2', 'Monday', 'Mon 3/4'. Include a date written without a year here." },
            exercise: { type: "string", description: "The exercise name exactly as shown." },
            date: { type: "string", description: "YYYY-MM-DD, only if a full date with its year is shown for this set or its workout." },
            weight: { type: "number", description: "The load lifted, as a number." },
            unit: { type: "string", enum: ["lbs", "kg"], description: "Only if the sheet shows the unit." },
            reps: { type: "integer" },
            sets: { type: "integer", description: "How many sets at this weight and reps, when one line stands for several (3x5 is 3)." },
            isPersonalRecord: { type: "boolean", description: "True when the sheet marks it as a PR, record or best." },
          },
          required: ["exercise"],
        },
      },
    },
    required: ["rows"],
  },
} as const;

const SYSTEM_PROMPT = [
  "You read a coach's old training records: scanned or photographed program sheets, screenshots of a spreadsheet, or a spreadsheet's cells. They show what athletes actually lifted. Report it through the tool exactly as shown.",
  "Rules:",
  "1. Transcribe; never estimate. Report EVERY exercise line the sheet shows, so nothing on it is lost. When a line's weight or reps is not written, or you cannot read it, leave that field out and still report the line.",
  "2. One row per distinct weight-and-reps line, with sets for a line that stands for several.",
  "3. When the sheet names athletes (a name per row, per column, per block or at the top of the page), give every set its athlete exactly as written. When it names nobody, leave athlete out.",
  "4. Give every set the workout it sits under, as the sheet labels it. A date at the top of a workout applies to every set under it: put a full date (with its year) in date, and a date with no year in workout.",
  "5. Never guess a date, a year, a unit, a name or a number. Leave a field out when it is not shown.",
  "6. A line with no weight (bodyweight, timed, or a blank box) is still reported, with weight left out.",
].join("\n");

type RawCoachHistory = { programName?: string | null; note?: string | null; rows: Array<Record<string, unknown>> };
export type CoachHistoryModel = (source: ImportSource) => Promise<RawCoachHistory | null>;

const defaultModel: CoachHistoryModel = async (source) => {
  const options = { feature: "coach-history-import", maxTokens: MODEL_MAX_TOKENS };
  if (source.kind === "text") {
    return askClaudeStructured<RawCoachHistory>(SYSTEM_PROMPT, `The coach's file:\n${source.text}`, COACH_HISTORY_TOOL, options);
  }
  const file = source.kind === "pdf"
    ? { kind: "pdf" as const, data: source.data }
    : { kind: "image" as const, mediaType: source.mediaType, data: source.data };
  return askClaudeFileStructured<RawCoachHistory>(SYSTEM_PROMPT, "Read the lifting records shown above.", file, COACH_HISTORY_TOOL, options);
};

let coachModel: CoachHistoryModel = defaultModel;
let modelAvailable = () => aiEnabled;

/** Tests have no AI key: they hand in a fake reader. */
export function setCoachHistoryModelForTests(model: CoachHistoryModel | null): void {
  coachModel = model ?? defaultModel;
  modelAvailable = model ? () => true : () => aiEnabled;
}

const rawRowSchema = z.object({
  athlete: z.union([z.string(), z.number()]).transform(String).nullish(),
  workout: z.union([z.string(), z.number()]).transform(String).nullish(),
  exercise: z.union([z.string(), z.number()]).transform(String),
  date: z.string().nullish(),
  weight: z.union([z.number(), z.string()]).nullish(),
  unit: z.string().nullish(),
  reps: z.union([z.number(), z.string()]).nullish(),
  sets: z.union([z.number(), z.string()]).nullish(),
  isPersonalRecord: z.boolean().nullish(),
});

const textOrNull = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

function rowsFromModel(raw: RawCoachHistory, defaultUnit: WeightUnit, now: string): CoachReadRows {
  const read = raw.rows.flatMap((r): CoachRawRow[] => {
    const parsed = rawRowSchema.safeParse(r);
    if (!parsed.success) return [];
    const p = parsed.data;
    return [{
      exerciseNameAsWritten: p.exercise.trim(),
      date: p.date ? readHistoryDate(p.date, now) : null,
      weight: readHistoryNumber(p.weight == null ? null : String(p.weight)),
      unit: readHistoryUnit(p.unit) ?? defaultUnit,
      reps: readHistoryNumber(p.reps == null ? null : String(p.reps)),
      sets: readHistoryNumber(p.sets == null ? null : String(p.sets)) ?? 1,
      markedPr: p.isPersonalRecord === true,
      athleteNameAsWritten: textOrNull(p.athlete),
      workoutLabel: textOrNull(p.workout),
    }];
  });
  return keepAndCollapseByWorkout(read);
}

// ---------------------------------------------------------------------------------------------
// Reading the upload
// ---------------------------------------------------------------------------------------------

type OneRead = { kind: "file" | "screenshot"; read: CoachReadRows; programName: string | null; notice: string | null };

async function readOne(file: Upload, defaultUnit: WeightUnit, now: string): Promise<OneRead> {
  const grid = gridOf(file);
  const columns = grid ? findHistoryColumns(grid) : null;
  if (grid && columns) {
    const people = findPeopleColumns(grid[columns.headingRow] ?? []);
    return { kind: "file", read: readCoachHistoryGrid(grid, columns, people, defaultUnit, now), programName: null, notice: null };
  }
  const source = identifyUpload(file.buffer, file.originalname ?? "");
  if (!modelAvailable()) {
    throw new ImportFileError(source.kind === "image" || source.kind === "pdf"
      ? "Reading a scan or a screenshot needs Forge's AI, which isn't set up on this server."
      : "Forge couldn't find the date, exercise, weight and reps columns in that file.");
  }
  const raw = await coachModel(source);
  if (!raw || !Array.isArray(raw.rows)) {
    throw new ImportFileError("Forge couldn't read any lifts from that. Make sure the weights and reps are readable in the picture.");
  }
  return {
    kind: source.kind === "text" ? "file" : "screenshot",
    read: rowsFromModel(raw, defaultUnit, now),
    programName: textOrNull(raw.programName),
    notice: textOrNull(raw.note),
  };
}

/** Every file in, one draft out. Throws ImportFileError with the sentence the coach sees. */
export async function draftCoachHistory(
  files: Upload[],
  defaultUnit: WeightUnit,
  now: string,
  library: LibraryExercise[],
  roster: Array<{ id: number; name: string }>,
): Promise<CoachHistoryDraft> {
  const reads = await files.reduce<Promise<OneRead[]>>(async (acc, f) => [...(await acc), await readOne(f, defaultUnit, now)], Promise.resolve([]));
  const merged = keepAndCollapseByWorkout(reads.flatMap((r) => r.read.rows));
  const rows = merged.rows;
  // NOTHING IS DROPPED: a line whose weight or reps could not be read is carried to the review with
  // its boxes empty. A line with no lift name AND no number at all is an empty row of the sheet.
  const incomplete = reads.flatMap((r) => r.read.incomplete)
    .filter((l) => l.exerciseNameAsWritten.trim() || l.weight != null || l.reps != null);
  if (rows.length === 0 && incomplete.length === 0) {
    throw new ImportFileError("Forge didn't find any exercise lines in that. Check it is a training sheet and that the writing is readable.");
  }
  const everyLine = [...rows, ...incomplete.map((l) => ({ ...l, sets: l.sets ?? 1 }))];
  const liftCounts = everyLine
    .filter((r) => r.exerciseNameAsWritten.trim())
    .reduce((m, r) => m.set(r.exerciseNameAsWritten, (m.get(r.exerciseNameAsWritten) ?? 0) + r.sets), new Map<string, number>());
  const exercisesFound = [...liftCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([nameAsWritten, setCount]) => ({ nameAsWritten, setCount, match: matchHistoryName(nameAsWritten, library) }));
  // Names differing only in capitals are one person; the first spelling seen is the one shown.
  const peopleFound = [...everyLine.reduce((m, r) => {
    const key = personKey(r.athleteNameAsWritten).toLowerCase();
    const prior = m.get(key);
    return m.set(key, { nameAsWritten: prior?.nameAsWritten ?? r.athleteNameAsWritten, setCount: (prior?.setCount ?? 0) + r.sets });
  }, new Map<string, { nameAsWritten: string | null; setCount: number }>()).values()]
    .map((p) => ({
      ...p,
      match: p.nameAsWritten ? matchSheetAthlete(p.nameAsWritten, roster) : ({ status: "unmatched" } as AthleteMatch),
    }));
  return {
    sourceKind: reads.some((r) => r.kind === "screenshot") ? "screenshot" : "file",
    programName: reads.map((r) => r.programName).find((n) => n) ?? null,
    rows,
    incomplete,
    exercises: exercisesFound,
    people: peopleFound,
    roster,
    notices: [incompleteSentence(incomplete.length), ...reads.map((r) => r.notice)].filter((n): n is string => !!n),
    library,
  };
}

// ---------------------------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------------------------

export const coachSaveSchema = z.object({
  sourceApp: z.string().trim().min(1).max(MAX_APP_NAME),
  sourceKind: z.enum(["file", "screenshot"]),
  programName: z.string().trim().max(MAX_LABEL).nullish(),
  rows: z.array(saveSchema.shape.rows.element.extend({ athleteId: z.number().int().positive() })).min(1).max(MAX_ROWS_PER_SAVE),
});

export type CoachSaveResult = {
  importId: string;
  saved: number;
  alreadyThere: number;
  refused: number;
  /** How many athletes got at least one set. */
  athletes: number;
  /** Sets aimed at somebody who is not on this coach's roster. Never stored. */
  notOnRoster: number;
};

/** The reviewed rows, each kept on its own athlete under one upload id. */
export async function saveCoachHistory(
  coachId: number,
  input: z.infer<typeof coachSaveSchema>,
  rosterIds: ReadonlySet<number>,
  visibleIds: ReadonlySet<number>,
): Promise<CoachSaveResult> {
  const provenance = { importId: randomUUID(), importedByUserId: coachId, programName: textOrNull(input.programName) };
  const allowed = input.rows.filter((r) => rosterIds.has(r.athleteId));
  const notOnRoster = input.rows.filter((r) => !rosterIds.has(r.athleteId)).reduce((n, r) => n + r.sets, 0);
  const byAthlete = allowed.reduce((m, r) => m.set(r.athleteId, [...(m.get(r.athleteId) ?? []), r]), new Map<number, typeof allowed>());
  const results = await [...byAthlete.entries()].reduce<Promise<Array<{ saved: number; alreadyThere: number; refused: number }>>>(
    async (acc, [athleteId, rows]) => [
      ...(await acc),
      await saveImportedHistory(athleteId, { sourceApp: input.sourceApp, sourceKind: input.sourceKind, rows }, visibleIds, provenance),
    ],
    Promise.resolve([]),
  );
  return {
    importId: provenance.importId,
    saved: results.reduce((n, r) => n + r.saved, 0),
    alreadyThere: results.reduce((n, r) => n + r.alreadyThere, 0),
    refused: results.reduce((n, r) => n + r.refused, 0),
    athletes: results.filter((r) => r.saved > 0).length,
    notOnRoster,
  };
}

// ---------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------

const coachIdOf = (req: Request) => (req.user as { id: number }).id;

async function coachLibrary(coachId: number): Promise<LibraryExercise[]> {
  return toLibrary((await storage.getVisibleExercisesForCoach(coachId)).slice(0, MAX_LIBRARY_NAMES));
}

/** The coach's in-scope athletes, parked ones included: a hold does not make their history someone else's. */
async function rosterOf(coachId: number): Promise<Array<{ id: number; name: string }>> {
  const roster = await storage.getRosterForCoachIncludingHeld(coachId);
  return roster.map((a) => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name));
}

export type CoachHistoryGates = { requireActiveCoachPlan: RequestHandler };

export function registerCoachHistoryImportRoutes(app: Express, gates: CoachHistoryGates): void {
  app.post("/api/coach/history-import/read", requireRole("coach"), gates.requireActiveCoachPlan, receiveFiles, async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      return res.status(HTTP.badRequest).json({ message: "Choose the old program: a spreadsheet, a PDF, or photos or screenshots of the sheets." });
    }
    const coachId = coachIdOf(req);
    const [coach] = await db.select({ unit: users.preferredWeightUnit }).from(users).where(eq(users.id, coachId));
    try {
      const draft = await draftCoachHistory(files, (coach?.unit ?? "lbs") as WeightUnit, today(), await coachLibrary(coachId), await rosterOf(coachId));
      return res.json(draft);
    } catch (err) {
      if (err instanceof ImportFileError) return res.status(HTTP.unprocessable).json({ message: err.sentence, importRefused: true });
      throw err;
    }
  });

  app.post("/api/coach/history-import/save", requireRole("coach"), async (req, res) => {
    const parsed = coachSaveSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(HTTP.badRequest).json({ message: "Every set needs an athlete, an exercise, a date, a weight and reps before it can be saved." });
    }
    const coachId = coachIdOf(req);
    const rosterIds = new Set((await rosterOf(coachId)).map((a) => a.id));
    if (!parsed.data.rows.some((r) => rosterIds.has(r.athleteId))) {
      return res.status(HTTP.forbidden).json({ message: "None of those athletes are on your roster, so nothing was saved." });
    }
    const wanted = new Set(parsed.data.rows.flatMap((r) => (r.exerciseId != null ? [r.exerciseId] : [])));
    const visible = wanted.size === 0
      ? new Set<number>()
      : new Set((await coachLibrary(coachId)).map((e) => e.id).filter((id) => wanted.has(id)));
    return res.json(await saveCoachHistory(coachId, parsed.data, rosterIds, visible));
  });

  // The sheets the upload was read from, sent after the save so a number can be checked later.
  app.post("/api/coach/history-import/:importId/sheets", requireRole("coach"), receiveFiles, async (req, res) => {
    const user = req.user as { id: number };
    const importId = String(req.params.importId);
    const staff = await storage.getEffectiveCoachIds(user.id);
    if (!(await importWasBroughtInBy(importId, staff))) {
      return res.status(HTTP.notFound).json({ message: "That upload isn't one of yours." });
    }
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    res.json(await keepHistoryImportFiles(importId, user.id, files));
  });

  // EVERY UPLOAD THIS STAFF BROUGHT IN, ON ONE PAGE (2027-01-01). Only athletes on the coach's own
  // roster (a narrowed assistant sees their teams' athletes only), each named, with the kept sheets.
  app.get("/api/coach/history-import/uploads", requireRole("coach"), async (req, res) => {
    const user = req.user as { id: number };
    // A parked athlete's history is still the program's to read, so the held seats are listed too.
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const names = new Map(roster.map((a) => [a.id, a.name]));
    const uploads = await staffHistoryUploads(await storage.getEffectiveCoachIds(user.id), [...names.keys()]);
    const sheets = await keptSheetsFor(uploads.map((u) => u.importId));
    res.json(
      uploads.map((u) => ({
        ...u,
        athletes: u.athletes.map((a) => ({ ...a, name: names.get(a.athleteId) ?? "" })).sort((a, b) => a.name.localeCompare(b.name)),
        sheets: sheets.get(u.importId) ?? [],
      })),
    );
  });

  // Takes a whole upload back off every athlete of the coach's roster it is on.
  app.delete("/api/coach/history-import/uploads/:importId", requireRole("coach"), async (req, res) => {
    const user = req.user as { id: number };
    const importId = String(req.params.importId);
    const roster = await storage.getRosterForCoachIncludingHeld(user.id);
    const coachIds = await storage.getEffectiveCoachIds(user.id);
    const [upload] = (await staffHistoryUploads(coachIds, roster.map((a) => a.id))).filter((u) => u.importId === importId);
    if (!upload) return res.status(HTTP.notFound).json({ message: "That upload isn't one of yours." });
    const results = await Promise.all(upload.athletes.map((a) => deleteImport(a.athleteId, importId, { kind: "staff", coachIds })));
    await purgeHistoryImportFilesWithNoRows().catch((err) => console.error("history-import sheet cleanup failed:", err));
    res.json({ removed: results.reduce((total, r) => total + r.removed, 0) });
  });

  app.get("/api/coach/roster/:athleteId/imported-history", requireRole("coach"), async (req, res) => {
    const user = req.user as { id: number };
    const athleteId = Number(req.params.athleteId);
    if (!Number.isInteger(athleteId)) return res.status(HTTP.notFound).json({ message: "Athlete not found on your roster" });
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(HTTP.notFound).json({ message: "Athlete not found on your roster" });
    const history = await importedHistoryFor(athlete.id);
    // The kept sheets of what this staff uploaded. Never sent to the athlete: a team sheet has
    // their teammates on it.
    const sheets = await keptSheetsFor(history.imports.filter((i) => i.addedByCoach).map((i) => i.importId));
    res.json({ ...history, imports: history.imports.map((i) => ({ ...i, sheets: sheets.get(i.importId) ?? [] })) });
  });

  app.delete("/api/coach/roster/:athleteId/imported-history/:importId", requireRole("coach"), async (req, res) => {
    const user = req.user as { id: number };
    const athleteId = Number(req.params.athleteId);
    if (!Number.isInteger(athleteId)) return res.status(HTTP.notFound).json({ message: "Athlete not found on your roster" });
    const athlete = await storage.getRosterAthleteForCoach(user.id, athleteId);
    if (!athlete) return res.status(HTTP.notFound).json({ message: "Athlete not found on your roster" });
    const result = await deleteImport(athlete.id, String(req.params.importId), { kind: "staff", coachIds: await storage.getEffectiveCoachIds(user.id) });
    if (result.belongsToSomeoneElse) {
      return res.status(HTTP.forbidden).json({ message: "The athlete brought that history in themselves, so it is theirs to remove." });
    }
    if (result.removed === 0) return res.status(HTTP.notFound).json({ message: "That import isn't on this athlete." });
    // The sheets go once the upload is off every athlete it was on. Best-effort: the rows are
    // already gone, and a sheet that could not be removed is retried on the next pass.
    await purgeHistoryImportFilesWithNoRows().catch((err) => console.error("history-import sheet cleanup failed:", err));
    res.json({ removed: result.removed });
  });
}
