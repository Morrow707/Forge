/**
 * THE SHEETS A COACH'S HISTORY IMPORT WAS READ FROM (2026-12-31). Scott asked for the scan to be
 * kept and shown beside the numbers, so a coach checking a weight later has the sheet it came from.
 *
 * Files are written under `UPLOADS_ROOT/history-import-files/`, a GATED upload directory
 * (media-url-signing.ts): a team sheet names athletes beside what they lifted, so the bare path is
 * refused and only a signed URL in the uploading staff's own response opens one. A file belongs to
 * the UPLOAD, which many athletes' rows share, so it is never shown to an athlete: their
 * teammates' names and numbers are on it.
 *
 * `purgeHistoryImportFilesWithNoRows` removes a file once no imported row carries its upload id
 * any more: the coach removed the import, or the last athlete on it had their account deleted.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "./db";
import { liftHistoryImportFiles, uploadedFiles } from "@shared/schema";
import { UPLOADS_ROOT, deleteUploadedFile } from "./uploaded-files";
import { importIdsStillOnFile } from "./lift-history-import";

export const HISTORY_IMPORT_FILES_DIR = "history-import-files";

/** What a kept sheet may be stored as. Anything else (an SVG, an HTML page) is never written. */
const KEPT_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".csv", ".xlsx"] as const;
const IMAGE_EXTENSIONS: readonly string[] = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const MAX_NAME = 200;

export type KeptSheet = { id: number; name: string; url: string; isImage: boolean };

const extensionOf = (name: string) => path.extname(name).toLowerCase();

/** Writes each sheet and records it against the upload. A file of a kind that is not kept is
 *  skipped and counted, never stored under another name. */
export async function keepHistoryImportFiles(
  importId: string,
  uploadedBy: number,
  files: ReadonlyArray<{ buffer: Buffer; originalname?: string }>,
): Promise<{ kept: number; skipped: number }> {
  const dir = path.join(UPLOADS_ROOT, HISTORY_IMPORT_FILES_DIR);
  await fs.mkdir(dir, { recursive: true });
  const usable = files.filter((f) => (KEPT_EXTENSIONS as readonly string[]).includes(extensionOf(f.originalname ?? "")));
  await Promise.all(usable.map(async (file) => {
    const url = `/uploads/${HISTORY_IMPORT_FILES_DIR}/${randomUUID()}${extensionOf(file.originalname ?? "")}`;
    await fs.writeFile(path.join(UPLOADS_ROOT, url.slice("/uploads/".length)), file.buffer);
    await db.insert(uploadedFiles).values({ path: url, uploadedBy }).onConflictDoNothing({ target: uploadedFiles.path });
    await db.insert(liftHistoryImportFiles).values({
      importId,
      uploadedByUserId: uploadedBy,
      path: url,
      originalName: (file.originalname ?? "").slice(0, MAX_NAME) || null,
    });
  }));
  return { kept: usable.length, skipped: files.length - usable.length };
}

/** The kept sheets of these uploads, by upload id, oldest first. */
export async function keptSheetsFor(importIds: readonly string[]): Promise<Map<string, KeptSheet[]>> {
  if (importIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(liftHistoryImportFiles)
    .where(inArray(liftHistoryImportFiles.importId, [...importIds]))
    .orderBy(liftHistoryImportFiles.id);
  return rows.reduce((m, r, i) => {
    const sheet = { id: r.id, name: r.originalName ?? `Sheet ${i + 1}`, url: r.path, isImage: IMAGE_EXTENSIONS.includes(extensionOf(r.path)) };
    return m.set(r.importId, [...(m.get(r.importId) ?? []), sheet]);
  }, new Map<string, KeptSheet[]>());
}

/** Removes every kept sheet whose upload has no row left on anybody, file first. A file that
 *  cannot be removed keeps its row, so the next pass retries it rather than leaving an orphan. */
export async function purgeHistoryImportFilesWithNoRows(): Promise<number> {
  const files = await db.select().from(liftHistoryImportFiles);
  const alive = await importIdsStillOnFile([...new Set(files.map((f) => f.importId))]);
  const gone = files.filter((f) => !alive.has(f.importId));
  const done = await Promise.all(gone.map(async (file) => {
    if (!(await deleteUploadedFile(file.path))) return false;
    await db.delete(liftHistoryImportFiles).where(eq(liftHistoryImportFiles.id, file.id));
    return true;
  }));
  return done.filter(Boolean).length;
}
