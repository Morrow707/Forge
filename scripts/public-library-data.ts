/** BUILDS THE DATA BEHIND THE PUBLIC EXERCISE AND SPORT PAGES (2026-12-16, the SEO pass).
 * scripts/generate-public-library.ts writes it; shared/public-library.test.ts compares it.
 *
 *   npx tsx scripts/generate-public-library.ts
 *
 * Output (committed, never hand-edited):
 *   shared/public-library/exercises.json  one entry per visible Forge library exercise
 *   shared/public-library/sports.json     the Forge season programs for the sports with a page
 *
 * NOTHING HERE IS WRITTEN FOR THE WEB. Every field is copied from the library the app already
 * serves (server/seed.ts's three exercise arrays, minus the ones the 2026-11-22 review hid) and
 * the season programs (server/seed-data/season-programs/*.json). The one transformation is
 * punctuation: the seed writes " -- " where the site writes a comma.
 *
 * Re-run after editing the library or the season programs; public-library.test.ts fails while
 * the committed JSON and a fresh run disagree.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { HIDDEN_EXERCISE_NAMES } from "../shared/library-review-2026-11-22";
import { MOVEMENTS } from "../shared/movement-library";
import {
  PUBLIC_SPORTS,
  slugForExercise,
  type PublicExercise,
  type PublicSport,
  type CameraMode,
} from "../shared/public-library";

const ROOT = join(import.meta.dirname, "..");
const SEED = readFileSync(join(ROOT, "server", "seed.ts"), "utf8");

const BRACKET_STEP: Record<string, number> = { "[": 1, "]": -1 };

/** An array literal in seed.ts, bounded by its own brackets, evaluated as data. */
function seedArray<T>(constName: string): T[] {
  const start = SEED.indexOf(`const ${constName}`);
  if (start < 0) throw new Error(`seed.ts has no ${constName}`);
  const open = SEED.indexOf("[", SEED.indexOf("= [", start));
  const close = Array.from(SEED.slice(open)).reduce<{ depth: number; at: number | null }>(
    (acc, ch, i) => {
      if (acc.at != null) return acc;
      const depth = acc.depth + (BRACKET_STEP[ch] ?? 0);
      return { depth, at: depth === 0 ? open + i : null };
    },
    { depth: 0, at: null },
  ).at;
  if (close == null) throw new Error(`${constName} never closes`);
  const literal = SEED.slice(open, close + 1).replaceAll(" as const", "");
  // Evaluating this repo's own seed file at build time. It is source code we write and review,
  // never input from a user or the network.
  return new Function(`return ${literal}`)() as T[];
}

type SeedExercise = {
  name: string;
  category: string;
  muscleGroup: string;
  secondaryMuscles?: string[];
  equipment: string;
  movementType?: string;
  laterality?: string;
  sports?: string[];
  instructions?: string;
};

/** The seed's " -- " aside, as the site writes it. */
const tidy = (text: string) => text.replaceAll(" -- ", ", ").replaceAll("--", ", ").trim();

/** Cues are the instruction text, sentence by sentence, at most five. Never added to. */
const MAX_CUES = 5;
const cuesFrom = (text: string) =>
  tidy(text)
    // A sentence break: end punctuation, spaces, then a capital. Splits "Chest up. Drive." after
    // "up."; does not split "3.5 kg" (no space) or "e.g. hold" (no capital).
    // https://regex101.com/?regex=(%3F%3C%3D%5B.!%3F%5D)%5Cs%2B(%3F%3D%5BA-Z%5D)&testString=Chest%20up.%20Drive.
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_CUES);

/** The 53 filmable names, read from the same Set the seed backfills `videoEligible` from. */
function filmableNames(): Set<string> {
  const at = SEED.indexOf("const CANONICAL_VIDEO_ELIGIBLE_NAMES = new Set([");
  const end = SEED.indexOf("]);", at);
  // One double-quoted name: matches "Back Squat", rejects an unquoted Back Squat.
  // https://regex101.com/?regex=%22(%5B%5E%22%5D%2B)%22&testString=%22Back%20Squat%22
  return new Set(Array.from(SEED.slice(at, end).matchAll(/"([^"]+)"/g), (m) => m[1]));
}

function cameraModeFor(e: SeedExercise, filmable: Set<string>): CameraMode {
  if (!filmable.has(e.name)) return "none";
  if (e.category === "olympic") return "olympic";
  if (e.category === "plyometric") return "jump";
  return "bar";
}

type SeasonExercise = { exercise: string; sets: number | null; reps: string | number | null };
type SeasonProgram = {
  name: string;
  sport: string | null;
  seasonPhase: string | null;
  weeks: number;
  daysPerWeek: number;
  audience: string;
  note: string;
  positions?: string[];
  blocks: { name: string; days: { title: string; focus: string; exercises: SeasonExercise[] }[] }[];
};

/** The whole public library, built from the seed and the season programs. Pure apart from reading
 * the repo's own files, so the test can run it and compare with the committed JSON. */
export function buildPublicLibrary(): { exercises: PublicExercise[]; sports: PublicSport[] } {
  const hidden = new Set<string>(HIDDEN_EXERCISE_NAMES);
  const filmable = filmableNames();
  const validatedByName = new Map(MOVEMENTS.map((m) => [m.name.toLowerCase(), m.slug]));

  const seen = new Set<string>();
  const exercises: PublicExercise[] = ["seedExercises", "combinationExercises", "expansionExercises"]
    .flatMap((n) => seedArray<SeedExercise>(n))
    .filter((e) => !hidden.has(e.name) && (e.instructions ?? "").trim().length > 0)
    .filter((e) => (seen.has(e.name) ? false : (seen.add(e.name), true)))
    .map((e) => ({
      slug: slugForExercise(e.name),
      name: e.name,
      category: e.category,
      muscleGroup: e.muscleGroup,
      secondaryMuscles: e.secondaryMuscles ?? [],
      equipment: e.equipment,
      movementType: e.movementType ?? null,
      laterality: e.laterality ?? null,
      sports: e.sports ?? [],
      cues: cuesFrom(e.instructions ?? ""),
      camera: cameraModeFor(e, filmable),
      validatedMovementSlug: validatedByName.get(e.name.toLowerCase()) ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const slugs = new Set(exercises.map((e) => e.slug));
  if (slugs.size !== exercises.length) throw new Error("Two exercises slug to the same page");

  const programs: SeasonProgram[] = readdirSync(join(ROOT, "server", "seed-data", "season-programs"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(join(ROOT, "server", "seed-data", "season-programs", f), "utf8")).programs);

  const sports: PublicSport[] = PUBLIC_SPORTS.map((s) => ({
    ...s,
    programs: programs
      .filter((p) => p.sport != null && s.seasonProgramSports.includes(p.sport))
      .map((p) => ({
        name: p.name,
        seasonPhase: p.seasonPhase,
        weeks: p.weeks,
        daysPerWeek: p.daysPerWeek,
        audience: tidy(p.audience),
        note: tidy(p.note),
        positions: p.positions ?? [],
        blocks: p.blocks.map((b) => b.name),
        // The first block's first day, as the example session on the page.
        sampleDay: p.blocks[0]?.days[0]
          ? {
              title: p.blocks[0].days[0].title,
              focus: p.blocks[0].days[0].focus,
              exercises: p.blocks[0].days[0].exercises.map((x) => ({
                name: x.exercise,
                sets: x.sets,
                reps: x.reps == null ? null : String(x.reps),
                slug: slugs.has(slugForExercise(x.exercise)) ? slugForExercise(x.exercise) : null,
              })),
            }
          : null,
      })),
  }));

  const sportWithoutPrograms = sports.find((s) => s.programs.length === 0);
  if (sportWithoutPrograms) throw new Error(`No season programs found for ${sportWithoutPrograms.name}`);
  return { exercises, sports };
}
