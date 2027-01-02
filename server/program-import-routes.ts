/* eslint-disable ts-patterns/no-magic-numbers -- written in this repo's own style; gating is pinned by program-import.itest.ts */
/**
 * The routes for "Import a program" (see server/program-import.ts for what an import does).
 *
 * One route per builder: the coach's, the admin's and a Free Agent's. Each reads the reader's own
 * exercise library, hands the file to draftProgramFromUpload and returns the draft. Nothing is
 * written. The gates are the ones every AI route of that role already carries, passed in from
 * routes.ts so there is one definition of each.
 */
import type { Express, Request, RequestHandler, Response } from "express";
import multer from "multer";
import { requireRole } from "./auth";
import { storage } from "./storage";
import { MAX_IMPORT_BYTES, MAX_IMPORT_FILES, draftProgramFromUpload, draftProgramsFromUploads } from "./program-import";
import { roomForActor } from "./equipment-room";
import { roomAllows } from "@shared/exercise-needs";
import type { EquipmentRoom } from "@shared/equipment-profile";
import type { ImportMatch, LibraryExercise } from "@shared/program-import";
import { fillMissingWarmups, resolveWarmupBlocks, warmupCandidatesFor } from "./program-day-warmup";
import type { WarmupBlock, WarmupCandidate } from "@shared/program-day-warmup";

function currentUser(req: Request) {
  return req.user as { id: number; role: "coach" | "athlete" | "admin" | "guardian"; email: string };
}

// ---------------------------------------------------------------------------------------------

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMPORT_BYTES, files: MAX_IMPORT_FILES },
});

/** Every file of one import is held in memory while it is read, so the whole upload has a ceiling
 * of its own on top of the per-file one. */
const MAX_IMPORT_TOTAL_BYTES = 60 * 1024 * 1024;

const RECEIVE_REFUSALS: Record<string, string> = {
  LIMIT_FILE_SIZE: "One of those files is over 15 MB. For a photo, a normal phone picture is plenty; for a workbook, save just the program's sheet.",
  LIMIT_FILE_COUNT: `That is more than ${MAX_IMPORT_FILES} files. Import them in smaller groups.`,
  LIMIT_UNEXPECTED_FILE: `That is more than ${MAX_IMPORT_FILES} files. Import them in smaller groups.`,
};

/**
 * Takes the upload in either shape: `file` (one file, what every build before 2027-01-02 sends)
 * or `files` (several). Multer's own errors become a sentence rather than the generic 500.
 */
const receiveFile: RequestHandler = (req, res, next) => {
  if (Number(req.headers["content-length"] ?? 0) > MAX_IMPORT_TOTAL_BYTES) {
    res.status(400).json({ message: "Those files are over 60 MB together. Import them in smaller groups." });
    return;
  }
  upload.fields([
    { name: "file", maxCount: 1 },
    { name: "files", maxCount: MAX_IMPORT_FILES },
  ])(req, res, (err: unknown) => {
    if (!err) return next();
    const code = (err as { code?: string }).code ?? "";
    res.status(400).json({ message: RECEIVE_REFUSALS[code] ?? "Forge couldn't receive that upload. Choose the files again and retry." });
  });
};

type ReceivedFiles = { file?: Express.Multer.File[]; files?: Express.Multer.File[] };

function toLibrary(rows: Array<{ id: number; name: string; category?: string | null; muscleGroup?: string | null; equipment?: string | null; videoEligible?: boolean | null }>): LibraryExercise[] {
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category ?? null,
    muscleGroup: r.muscleGroup ?? null,
    equipment: r.equipment ?? null,
    videoEligible: r.videoEligible ?? null,
  }));
}

type FullLibraryRow = Parameters<typeof toLibrary>[0][number] & WarmupCandidate;

async function handleImport(req: Request, res: Response, rows: FullLibraryRow[]) {
  const library = toLibrary(rows);
  const received = (req.files ?? {}) as ReceivedFiles;
  const single = received.file?.[0];
  const several = received.files ?? [];
  if (!single && several.length === 0) {
    return res.status(400).json({ message: "Choose a file to import: an Excel file, a CSV, a PDF or a photo of the program." });
  }
  // THE ROOM (2026-11-21): a row the coach wrote is kept as written whatever the room has (the
  // review dialog marks it); for a row that needs a decision, what the room can do is offered first.
  const room = await roomForActor(currentUser(req).id);
  if (single) {
    const result = await draftProgramFromUpload(single.buffer, single.originalname ?? "", library);
    if (!result.ok) return res.status(result.status).json({ message: result.message, importRefused: true });
    return res.json(await withDraftedWarmups(suggestionsRoomFirst(result.draft, room), rows, room));
  }
  // SEVERAL FILES (2027-01-02): pages of one program unless the reader said each is its own.
  const as = req.body?.as === "each" ? "each" : "one";
  const named = several.map((f) => ({ buffer: f.buffer, name: f.originalname ?? "" }));
  const result = await draftProgramsFromUploads(named, library, as);
  if (!result.ok) return res.status(result.status).json({ message: result.message, importRefused: true });
  const drafts = await Promise.all(result.drafts.map((d) => withDraftedWarmups(suggestionsRoomFirst(d, room), rows, room)));
  return res.json({ drafts, unread: result.unread });
}

/**
 * A WARM-UP ON EVERY IMPORTED TRAINING DAY (2026-11-22). The model only transcribes the file, so a
 * warm-up is Forge's proposal, drafted from the reader's tagged warm-up drills this room can do,
 * aimed at the day's matched rows. It arrives in the review dialog and the builder like every other
 * row: nothing is saved until the coach's own Save Program, and the coach can change or clear it.
 */
export async function withDraftedWarmups<D extends { days: Array<{ isRestDay: boolean; exercises: Array<{ match: ImportMatch }> }> }>(
  draft: D,
  rows: readonly FullLibraryRow[],
  room: EquipmentRoom | null,
): Promise<D> {
  const candidates = warmupCandidatesFor(rows, room);
  if (candidates.length === 0) return draft;
  const asDays = draft.days.map((d) => ({
    isRestDay: d.isRestDay,
    warmup: null as WarmupBlock | null,
    exercises: d.exercises.flatMap((r) => (r.match.status === "matched" ? [{ exerciseId: r.match.exercise.id }] : [])),
  }));
  const filled = fillMissingWarmups(asDays, candidates, rows);
  const resolved = await resolveWarmupBlocks(filled.map((d) => d.warmup ?? null));
  return { ...draft, days: draft.days.map((d, i) => ({ ...d, warmup: resolved[i] })) };
}

export function suggestionsRoomFirst<D extends { days: Array<{ exercises: Array<{ match: ImportMatch }> }> }>(draft: D, room: EquipmentRoom | null): D {
  if (!room) return draft;
  return {
    ...draft,
    days: draft.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((row) =>
        row.match.status === "flagged"
          ? { ...row, match: { ...row.match, suggestions: [...row.match.suggestions].sort((a, b) => Number(roomAllows(b, room)) - Number(roomAllows(a, room))) } }
          : row,
      ),
    })),
  };
}

export type ProgramImportGates = {
  requireActiveCoachPlan: RequestHandler;
  requireFreeAgent: RequestHandler;
  requirePaidAiAccess: (entitlement: "strengthAi") => RequestHandler;
};

export function registerProgramImportRoutes(app: Express, gates: ProgramImportGates): void {
  app.post(
    "/api/coach/programs/import-draft",
    requireRole("coach"),
    gates.requireActiveCoachPlan,
    receiveFile,
    async (req, res) => {
      const user = currentUser(req);
      await handleImport(req, res, await storage.getVisibleExercisesForCoach(user.id));
    },
  );

  app.post("/api/admin/programs/import-draft", requireRole("admin"), receiveFile, async (req, res) => {
    const user = currentUser(req);
    await handleImport(req, res, await storage.getExercisesByCoach(user.id, { includeAllAdmins: true }));
  });

  // A coached athlete is refused by requireFreeAgent (their coach builds their program); a Free
  // Agent needs the AI coach on their plan.
  app.post(
    "/api/athlete/programs/import-draft",
    requireRole("athlete"),
    gates.requireFreeAgent,
    gates.requirePaidAiAccess("strengthAi"),
    receiveFile,
    async (req, res) => {
      const user = currentUser(req);
      await handleImport(req, res, await storage.getVisibleExercisesForCoach(user.id));
    },
  );
}
