/** THE PHOTO A PRINTOUT IMPORT WAS READ FROM (2026-12-05). Scott: "keep the original photo and
 * where it came from (device, date, who uploaded), so the numbers can be checked professionally
 * later."
 *
 * The pictures are written under `UPLOADS_ROOT/testing-data-photos/`, which is a GATED upload
 * directory (media-url-signing.ts): a device printout names athletes and carries their numbers, so
 * the bare path is refused and only a signed URL in a coach's response opens it.
 *
 * A picture can hold several athletes' rows, so it belongs to the import, not to one athlete.
 * `purgeUnreferencedTestingDataPhotos` removes a photo row and its files once no row points at it
 * any more -- which is what happens when the last athlete on it has their account deleted. */
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { eq, notExists, sql } from "drizzle-orm";
import { db } from "./db";
import { importedTestingData, testingDataPhotos, uploadedFiles } from "@shared/schema";
import { UPLOADS_ROOT, deleteUploadedFile } from "./uploaded-files";

export const TESTING_DATA_PHOTOS_DIR = "testing-data-photos";

const EXTENSION: Record<"image/jpeg" | "image/png", string> = { "image/jpeg": ".jpg", "image/png": ".png" };

export type PhotoImage = { mediaType: "image/jpeg" | "image/png"; data: string };

/** Writes each picture to the gated directory and records it in the uploads ledger. Returns the
 *  `/uploads/...` paths in the order given. A picture that cannot be written throws: the import
 *  promised to keep its photo, so saving the rows without it would be a silent broken promise. */
export async function saveTestingDataPhotoFiles(images: PhotoImage[], uploadedBy: number): Promise<string[]> {
  const dir = path.join(UPLOADS_ROOT, TESTING_DATA_PHOTOS_DIR);
  await fs.mkdir(dir, { recursive: true });
  return Promise.all(
    images.map(async (image) => {
      const name = `${randomUUID()}${EXTENSION[image.mediaType]}`;
      await fs.writeFile(path.join(dir, name), Buffer.from(image.data, "base64"));
      const url = `/uploads/${TESTING_DATA_PHOTOS_DIR}/${name}`;
      await db.insert(uploadedFiles).values({ path: url, uploadedBy }).onConflictDoNothing({ target: uploadedFiles.path });
      return url;
    }),
  );
}

/** One photo row for an import. */
export async function createTestingDataPhoto(input: {
  uploadedByUserId: number;
  deviceName: string | null;
  photoPaths: string[];
}): Promise<number> {
  const [row] = await db
    .insert(testingDataPhotos)
    .values({ uploadedByUserId: input.uploadedByUserId, deviceName: input.deviceName, photoPaths: input.photoPaths })
    .returning({ id: testingDataPhotos.id });
  return row.id;
}

/** Removes every photo no imported row points at any more, files first. A file that cannot be
 *  removed keeps its row, so the next pass retries it rather than leaving an orphan on disk. */
export async function purgeUnreferencedTestingDataPhotos(): Promise<number> {
  const orphans = await db
    .select({ id: testingDataPhotos.id, photoPaths: testingDataPhotos.photoPaths })
    .from(testingDataPhotos)
    .where(
      notExists(
        db
          .select({ one: sql`1` })
          .from(importedTestingData)
          .where(eq(importedTestingData.photoId, testingDataPhotos.id)),
      ),
    );
  const done = await Promise.all(
    orphans.map(async (photo) => {
      const results = await Promise.all((photo.photoPaths ?? []).map((p) => deleteUploadedFile(p)));
      if (!results.every(Boolean)) return false;
      await db.delete(testingDataPhotos).where(eq(testingDataPhotos.id, photo.id));
      return true;
    }),
  );
  return done.filter(Boolean).length;
}
