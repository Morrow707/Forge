/** STORED SPORTS TAKE THE LIST'S SPELLING (2026-12-23).
 *
 * A sport is text on the account. Until today the profile screens took it from a box anybody
 * could type in, so one sport could be stored several ways ("soccer", "Soccer ", "XC"), and the
 * admin's exports, the query screen and the comparisons group by that text. This rewrites a
 * stored sport to the list's own spelling where `canonicalSport` knows it, on the tables an
 * export reads. A sport the list does not hold is left exactly as it is. It runs on every seed
 * and reports only what it changed, so a later run is silent. */
import { sql } from "drizzle-orm";
import { db } from "./db";
import { canonicalSport } from "@shared/exercise-taxonomy";

const TABLES = ["users", "research_subjects", "provisional_athletes", "archived_athletes"] as const;

export async function alignStoredSportSpellings(): Promise<number> {
  let changed = 0;
  for (const table of TABLES) {
    const exists = await db.execute<{ ok: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_name = ${table} AND column_name = 'sport') AS ok`);
    if (!exists.rows[0]?.ok) continue;
    const rows = await db.execute<{ sport: string }>(
      sql`SELECT DISTINCT sport FROM ${sql.identifier(table)} WHERE sport IS NOT NULL`,
    );
    for (const { sport } of rows.rows) {
      const wanted = canonicalSport(sport);
      if (wanted === sport) continue;
      const done = await db.execute(
        sql`UPDATE ${sql.identifier(table)} SET sport = ${wanted} WHERE sport = ${sport}`,
      );
      changed += done.rowCount ?? 0;
    }
  }
  return changed;
}
