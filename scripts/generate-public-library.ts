/** Writes the public library's data from scripts/public-library-data.ts:
 *   shared/public-library/exercises.json, sports.json, sport-faqs.json and sports/<slug>.json.
 *
 *   npx tsx scripts/generate-public-library.ts
 *
 * Re-run after editing the library or the season programs; shared/public-library.test.ts fails
 * while the committed JSON and a fresh build disagree. */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPublicLibrary } from "./public-library-data";

const OUT = join(import.meta.dirname, "..", "shared", "public-library");
const SPORTS_OUT = join(OUT, "sports");
const json = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;

const { exercises, sportSummaries, sports, faqs } = buildPublicLibrary();
mkdirSync(SPORTS_OUT, { recursive: true });
// A sport taken off the list must not leave its page's data behind.
readdirSync(SPORTS_OUT).forEach((f) => rmSync(join(SPORTS_OUT, f)));
writeFileSync(join(OUT, "exercises.json"), json(exercises));
writeFileSync(join(OUT, "sports.json"), json(sportSummaries));
writeFileSync(join(OUT, "sport-faqs.json"), json(faqs));
sports.forEach((s) => writeFileSync(join(SPORTS_OUT, `${s.slug}.json`), json(s)));
console.log(
  `Wrote ${exercises.length} exercises (${exercises.filter((e) => e.camera !== "none").length} filmable) and ${sports.length} sports (${sports.reduce((n, s) => n + s.faq.length, 0)} questions, ${new Set(sports.flatMap((s) => s.research.map((r) => r.id))).size} papers).`,
);
