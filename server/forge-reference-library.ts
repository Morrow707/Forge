/* THE FORGE REFERENCE LIBRARY (2026-12-23). Model clips an admin uploads once for everybody:
 * every coach sees them beside the staff's own reference clips, and anybody who can use the
 * compare tool (a Free Agent, a coach or admin comparing their own lift) can put one on the
 * second side. Scott uploads them himself as admin; they are for instructional use only.
 *
 * A library clip is a `reference_clips` row with `isForgeLibrary` true. The file lives in the
 * gated `reference-clips` directory like every other reference clip, so it is served only by a
 * signed address a signed-in response handed out.
 *
 *   - Only an admin adds, edits or removes one (the four /api/admin routes below).
 *   - A coach reads them through GET /api/coach/reference-clips (storage.listReferenceClips) and
 *     cannot delete one: storage.deleteReferenceClip refuses a library row, so the coach's
 *     DELETE answers 404.
 *   - GET /api/athlete/reference-library lists library clips ONLY, never a staff's own.
 *   - A saved review may hold one whoever saves it (storage.assertReviewClipsReferenceable).
 */
import type { Express, RequestHandler } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { requireRole } from "./auth";
import { storage } from "./storage";
import { deleteUploadedFile } from "./uploaded-files";
import { createReferenceClipSchema, referenceClips, type User } from "@shared/schema";

const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CREATED = 201;
// The same limits the coach's own reference clips carry (createReferenceClipSchema).
const MAX_TITLE_LENGTH = 200;
const MAX_MOVEMENT_LENGTH = 120;
const MAX_NOTES_LENGTH = 2000;

export type ForgeReferenceLibraryDeps = {
  /** The multer middleware the coach's reference upload uses (`video` field, the same size
   *  limit and formats, the same `reference-clips` directory). */
  uploadReferenceClip: RequestHandler;
  requireDiskSpace: RequestHandler;
};

/** What a library clip looks like to anybody who is not its admin: no uploader id. */
const publicColumns = {
  id: referenceClips.id,
  title: referenceClips.title,
  movement: referenceClips.movement,
  notes: referenceClips.notes,
  videoUrl: referenceClips.videoUrl,
  isForgeLibrary: referenceClips.isForgeLibrary,
  createdAt: referenceClips.createdAt,
};

const updateForgeReferenceClipSchema = z
  .object({
    title: z.string().trim().min(1, "Give the clip a title.").max(MAX_TITLE_LENGTH),
    movement: z.string().trim().max(MAX_MOVEMENT_LENGTH).nullable(),
    notes: z.string().trim().max(MAX_NOTES_LENGTH).nullable(),
  })
  .partial();

/** An empty box from a form is "nothing", not an empty string. */
function blankToNull(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

export async function listForgeReferenceLibrary() {
  return db
    .select(publicColumns)
    .from(referenceClips)
    .where(eq(referenceClips.isForgeLibrary, true))
    .orderBy(desc(referenceClips.createdAt));
}

export function registerForgeReferenceLibraryRoutes(app: Express, deps: ForgeReferenceLibraryDeps): void {
  app.get("/api/admin/reference-library", requireRole("admin"), async (_req, res) => {
    res.json(await listForgeReferenceLibrary());
  });

  app.post(
    "/api/admin/reference-library",
    requireRole("admin"),
    deps.requireDiskSpace,
    deps.uploadReferenceClip,
    async (req, res) => {
      const user = req.user as User;
      if (!req.file) return res.status(BAD_REQUEST).json({ message: "No video uploaded" });
      const url = `/uploads/reference-clips/${req.file.filename}`;
      const parsed = createReferenceClipSchema.safeParse(req.body);
      if (!parsed.success || !parsed.data.title.trim()) {
        await deleteUploadedFile(url).catch(() => {});
        return res
          .status(BAD_REQUEST)
          .json({ message: parsed.success ? "Give the clip a title." : parsed.error.issues[0]?.message });
      }
      // In the upload ledger, so removing it later is on record and a saved review that held it
      // is marked "clip expired" (storage.stampReviewsWhoseClipIsGone reads the ledger).
      await storage.recordUploadedFile(url, user.id);
      const [row] = await db
        .insert(referenceClips)
        .values({
          coachId: user.id,
          title: parsed.data.title.trim(),
          movement: blankToNull(parsed.data.movement),
          notes: blankToNull(parsed.data.notes),
          videoUrl: url,
          source: "uploaded",
          isForgeLibrary: true,
        })
        .returning(publicColumns);
      res.status(CREATED).json(row);
    },
  );

  app.patch("/api/admin/reference-library/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(NOT_FOUND).json({ message: "Clip not found" });
    const parsed = updateForgeReferenceClipSchema.safeParse(req.body);
    if (!parsed.success) return res.status(BAD_REQUEST).json({ message: parsed.error.issues[0]?.message });
    const patch: { title?: string; movement?: string | null; notes?: string | null } = {};
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.movement !== undefined) patch.movement = blankToNull(parsed.data.movement);
    if (parsed.data.notes !== undefined) patch.notes = blankToNull(parsed.data.notes);
    const libraryClip = and(eq(referenceClips.id, id), eq(referenceClips.isForgeLibrary, true));
    // Nothing to change is a read, never an empty UPDATE (which drizzle refuses).
    const [row] =
      Object.keys(patch).length > 0
        ? await db.update(referenceClips).set(patch).where(libraryClip).returning(publicColumns)
        : await db.select(publicColumns).from(referenceClips).where(libraryClip);
    if (!row) return res.status(NOT_FOUND).json({ message: "Clip not found" });
    res.json(row);
  });

  app.delete("/api/admin/reference-library/:id", requireRole("admin"), async (req, res) => {
    const id = Number(req.params.id);
    const libraryClip = and(eq(referenceClips.id, id), eq(referenceClips.isForgeLibrary, true));
    const [row] = Number.isInteger(id)
      ? await db.select({ videoUrl: referenceClips.videoUrl }).from(referenceClips).where(libraryClip)
      : [];
    if (!row) return res.status(NOT_FOUND).json({ message: "Clip not found" });
    // The file first, then the row: a row with no file is a clip that plays nothing, and a file
    // with no row is one no screen can remove.
    await deleteUploadedFile(row.videoUrl).catch(() => {});
    await db.delete(referenceClips).where(libraryClip);
    // A saved review that used the clip keeps its notes and drawings and says the clip is gone.
    await storage.stampReviewsWhoseClipIsGone();
    res.json({ ok: true });
  });

  // Library clips only, for anybody who can open the compare tool on their own lift. Never a
  // staff's own reference clips: those stay the staff's.
  app.get("/api/athlete/reference-library", requireRole(["athlete", "coach", "admin"]), async (_req, res) => {
    res.json(await listForgeReferenceLibrary());
  });
}
