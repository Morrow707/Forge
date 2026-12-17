import { isNotNull, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { users } from "@shared/schema";
import { repairRepeatedBoneReadings, type BodyModelWithHistory } from "./body-model-learning";

/** The 2026-12-17 repair of every stored skeleton (see takeTeachingKey in body-model-learning.ts):
 *  one take was taught on every save of its day, so the histories hold the same reading many times.
 *  Each history keeps one copy of each reading and its bone is refolded from what is left. Once,
 *  behind an applied_backfills marker. Returns how many accounts changed, or null when already run. */
export const REPEATED_BONE_READINGS_MARKER = "repeated_bone_readings_2026_12_17";

export async function repairRepeatedBoneReadingsOnce(): Promise<number | null> {
  const done = await db.execute(sql`SELECT 1 FROM applied_backfills WHERE key = ${REPEATED_BONE_READINGS_MARKER}`);
  if (done.rows.length > 0) return null;
  const rows = await db.select({ id: users.id, bodyModel: users.bodyModel }).from(users).where(isNotNull(users.bodyModel));
  let changed = 0;
  for (const row of rows) {
    const before = row.bodyModel as BodyModelWithHistory;
    const after = repairRepeatedBoneReadings(before);
    if (JSON.stringify(after) === JSON.stringify(before)) continue;
    await db.update(users).set({ bodyModel: after }).where(eq(users.id, row.id));
    changed += 1;
  }
  await db.execute(sql`INSERT INTO applied_backfills (key) VALUES (${REPEATED_BONE_READINGS_MARKER}) ON CONFLICT DO NOTHING`);
  return changed;
}
