/** Writes shared/public-library/exercises.json and sports.json from scripts/public-library-data.ts.
 *
 *   npx tsx scripts/generate-public-library.ts
 *
 * Re-run after editing the library or the season programs; shared/public-library.test.ts fails
 * while the committed JSON and a fresh build disagree. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPublicLibrary } from "./public-library-data";

const OUT = join(import.meta.dirname, "..", "shared", "public-library");
const { exercises, sports } = buildPublicLibrary();
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "exercises.json"), `${JSON.stringify(exercises, null, 1)}\n`);
writeFileSync(join(OUT, "sports.json"), `${JSON.stringify(sports, null, 1)}\n`);
console.log(`Wrote ${exercises.length} exercises (${exercises.filter((e) => e.camera !== "none").length} filmable) and ${sports.length} sports.`);
