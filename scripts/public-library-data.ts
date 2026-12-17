/** BUILDS THE DATA BEHIND THE PUBLIC EXERCISE AND SPORT PAGES (2026-12-16, the SEO pass).
 * scripts/generate-public-library.ts writes it; shared/public-library.test.ts compares it.
 *
 *   npx tsx scripts/generate-public-library.ts
 *
 * Output (committed, never hand-edited):
 *   shared/public-library/exercises.json  one entry per visible Forge library exercise
 *   shared/public-library/sports.json     one line per sport with a page (the index and the heads)
 *   shared/public-library/sports/<slug>.json  that sport's season programs, every session in full
 *   shared/public-library/sport-faqs.json the questions each sport page answers (the FAQPage markup)
 *
 * NOTHING HERE IS WRITTEN FOR THE WEB. Every field is copied from the library the app already
 * serves (server/seed.ts's three exercise arrays plus the 32 the 2026-11-22 review added, minus the
 * ones that review hid) and the season programs (server/seed-data/season-programs/*.json). The one transformation is
 * punctuation: the seed writes " -- " where the site writes a comma.
 *
 * Re-run after editing the library or the season programs; public-library.test.ts fails while
 * the committed JSON and a fresh run disagree.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { HIDDEN_EXERCISE_NAMES } from "../shared/library-review-2026-11-22";
import { EXISTING_EXERCISE_TAGS, LIBRARY_REVIEW_EXERCISES } from "../server/seed-data/library-review-2026-11-22";
import { EXLIB_VIDEOS_FOR_EXISTING } from "../server/seed-data/exlib-2026-11-23";
import { MOVEMENTS } from "../shared/movement-library";
import { PUBLIC_SPORT_DEFS } from "../shared/public-sport-defs";
import {
  PUBLIC_SPORTS,
  slugForExercise,
  type PublicExercise,
  type PublicExerciseDetail,
  type PublicExerciseSwap,
  type PublicExerciseUse,
  type PublicFaqItem,
  type PublicProgramDay,
  type PublicProgramItem,
  type PublicResearchSource,
  type PublicSport,
  type PublicSportProgram,
  type PublicSportSummary,
  type CameraMode,
} from "../shared/public-library";
import { sportFaq } from "../shared/sport-faq";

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
  /** The return-to-training sentence the app shows under the exercise (2026-11-22 review). */
  cautionNote?: string;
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

/** One item of a season program, in any of its lists (warm-up, main work, care). */
type SeasonItem = {
  exercise: string;
  sets?: number | null;
  reps?: string | number | null;
  seconds?: number | null;
  load?: string | null;
  rest?: string | null;
  note?: string | null;
};
type SeasonDay = { title: string; focus: string; warmup?: SeasonItem[]; exercises?: SeasonItem[]; care?: SeasonItem[]; skillNotes?: string | null };
type SeasonProgram = {
  name: string;
  sport: string | null;
  seasonPhase: string | null;
  weeks: number;
  daysPerWeek: number | null;
  audience: string;
  note: string;
  positions?: string[];
  blocks: { name: string; weeks?: number[]; lighterWeek?: number | null; lighterWeekNote?: string | null; days: SeasonDay[] }[];
  positionLayers?: Record<string, { swaps?: { replace: string; with: string; reason: string }[]; addCare?: SeasonItem[] }>;
  girlsTeam?: { note: string; addWarmup?: SeasonItem[] } | null;
  postSeason?: { guidance?: string[]; optionalSessions?: SeasonDay[] } | null;
  evidence?: string[];
};

const PROGRAM_DIR = join(ROOT, "server", "seed-data", "season-programs");

/** Three position names the app stores as a group's short tag read as a sentence fragment on a
 * page ("pitcher, catcher, position"); the page says who they are. */
const POSITION_LABEL: Record<string, string> = {
  position: "position players",
  field: "field players",
  skill: "skill players",
};
const positionLabel = (name: string) => POSITION_LABEL[name] ?? name;
const RESEARCH_DIR = join(ROOT, "server", "seed-data", "research-review");
const PUBMED = "https://pubmed.ncbi.nlm.nih.gov";

/** Every paper the research review fetched, by its "PMID:<n>" id. */
function researchSources(): Map<string, PublicResearchSource> {
  type Source = { id: string; firstAuthor: string; year: number; journal: string; title: string };
  const all: Source[] = readdirSync(RESEARCH_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(join(RESEARCH_DIR, f), "utf8")).sources ?? []);
  return new Map(
    all
      .filter((s) => s.id.startsWith("PMID:"))
      .map((s) => [
        s.id,
        { id: s.id, firstAuthor: s.firstAuthor, year: s.year, journal: s.journal, title: s.title, url: `${PUBMED}/${s.id.slice("PMID:".length)}/` },
      ]),
  );
}

/** The video id of a YouTube link in either form the library holds. */
function youTubeId(url: string): string | null {
  const u = new URL(url);
  if (u.hostname === "youtu.be") return u.pathname.slice(1) || null;
  return u.searchParams.get("v");
}

/** The whole public library, built from the seed and the season programs. Pure apart from reading
 * the repo's own files, so the test can run it and compare with the committed JSON. */
export function buildPublicLibrary(): {
  exercises: PublicExercise[];
  sportSummaries: PublicSportSummary[];
  sports: PublicSport[];
  faqs: Record<string, PublicFaqItem[]>;
  exerciseDetails: PublicExerciseDetail[];
} {
  const hidden = new Set<string>(HIDDEN_EXERCISE_NAMES);
  const filmable = filmableNames();
  const validatedByName = new Map(MOVEMENTS.map((m) => [m.name.toLowerCase(), m.slug]));

  const seen = new Set<string>();
  // The 2026-11-22 review's additions (warm-up, care and return-to-training drills) are created
  // by the seed from their own file, so the sport pages can link every drill they name.
  const reviewAdditions: SeedExercise[] = LIBRARY_REVIEW_EXERCISES.map((e) => ({ ...e, secondaryMuscles: [...(e.secondaryMuscles ?? [])] }));
  const base = ["seedExercises", "combinationExercises", "expansionExercises"]
    .flatMap((n) => seedArray<SeedExercise>(n))
    .concat(reviewAdditions)
    .filter((e) => !hidden.has(e.name) && (e.instructions ?? "").trim().length > 0)
    .filter((e) => (seen.has(e.name) ? false : (seen.add(e.name), true)));
  const slugs = new Set(base.map((e) => slugForExercise(e.name)));
  if (slugs.size !== base.length) throw new Error("Two exercises slug to the same page");
  const slugFor = (name: string) => (slugs.has(slugForExercise(name)) ? slugForExercise(name) : null);

  const item = (x: SeasonItem): PublicProgramItem => ({
    name: x.exercise,
    slug: slugFor(x.exercise),
    sets: x.sets ?? null,
    reps: x.reps == null ? null : String(x.reps),
    seconds: x.seconds ?? null,
    load: x.load ?? null,
    rest: x.rest ?? null,
    note: x.note ? tidy(x.note) : null,
  });
  const day = (d: SeasonDay): PublicProgramDay => ({
    title: d.title,
    focus: tidy(d.focus),
    warmup: (d.warmup ?? []).map(item),
    exercises: (d.exercises ?? []).map(item),
    care: (d.care ?? []).map(item),
    skillNotes: d.skillNotes ? tidy(d.skillNotes) : null,
  });

  const research = researchSources();
  const programs: SeasonProgram[] = readdirSync(PROGRAM_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(join(PROGRAM_DIR, f), "utf8")).programs);

  const usedBy = new Map<string, Set<string>>();
  const usesBySlug = new Map<string, PublicExerciseUse[]>();
  const swapsBySlug = new Map<string, PublicExerciseSwap[]>();
  const sports: PublicSport[] = PUBLIC_SPORT_DEFS.map((s) => {
    const own = programs.filter((p) => p.sport != null && s.seasonProgramSports.includes(p.sport));
    const full: PublicSportProgram[] = own.map((p) => ({
      name: p.name,
      seasonPhase: p.seasonPhase,
      weeks: p.weeks,
      daysPerWeek: p.daysPerWeek ?? null,
      audience: tidy(p.audience),
      note: tidy(p.note),
      positions: (p.positions ?? []).map(positionLabel),
      blocks: p.blocks.map((b) => ({
        name: b.name,
        weeks: b.weeks ?? [],
        lighterWeek: b.lighterWeek ?? null,
        lighterWeekNote: b.lighterWeekNote ? tidy(b.lighterWeekNote) : null,
        days: b.days.map(day),
      })),
      positionLayers: Object.entries(p.positionLayers ?? {}).map(([position, layer]) => ({
        position: positionLabel(position),
        swaps: (layer.swaps ?? []).map((w) => ({
          replace: w.replace,
          with: w.with,
          reason: tidy(w.reason),
          replaceSlug: slugFor(w.replace),
          withSlug: slugFor(w.with),
        })),
        addCare: (layer.addCare ?? []).map(item),
      })),
      girlsTeam: p.girlsTeam ? { note: tidy(p.girlsTeam.note), addWarmup: (p.girlsTeam.addWarmup ?? []).map(item) } : null,
      postSeason: p.postSeason
        ? { guidance: (p.postSeason.guidance ?? []).map(tidy), optionalSessions: (p.postSeason.optionalSessions ?? []).map(day) }
        : null,
    }));
    // How each program prescribes each exercise, for that exercise's page.
    full.forEach((p) => {
      const days = [...p.blocks.flatMap((b) => b.days), ...(p.postSeason?.optionalSessions ?? [])];
      const parts: [PublicExerciseUse["part"], (d: PublicProgramDay) => PublicProgramItem[]][] = [
        ["warmup", (d) => d.warmup],
        ["main", (d) => d.exercises],
        ["care", (d) => d.care],
      ];
      parts.forEach(([part, list]) =>
        days.flatMap(list).forEach((x) => {
          if (!x.slug) return;
          const use: PublicExerciseUse = {
            sportSlug: s.slug, program: p.name, seasonPhase: p.seasonPhase, part,
            sets: x.sets, reps: x.reps, seconds: x.seconds, load: x.load, rest: x.rest,
          };
          const list2 = usesBySlug.get(x.slug) ?? [];
          if (!list2.some((u) => JSON.stringify(u) === JSON.stringify(use))) list2.push(use);
          usesBySlug.set(x.slug, list2);
        }),
      );
      p.positionLayers.forEach((l) =>
        l.swaps.forEach((w) => {
          const swap: PublicExerciseSwap = { sportSlug: s.slug, program: p.name, position: l.position, ...w };
          [w.replaceSlug, w.withSlug].forEach((slug) => {
            if (slug) swapsBySlug.set(slug, [...(swapsBySlug.get(slug) ?? []), swap]);
          });
        }),
      );
    });
    // Which exercise pages this sport's programs use, for the "in Forge's programs" links.
    const items = full.flatMap((p) => [
      ...p.blocks.flatMap((b) => b.days),
      ...(p.postSeason?.optionalSessions ?? []),
    ]).flatMap((d) => [...d.warmup, ...d.exercises, ...d.care]);
    items.forEach((x) => {
      if (x.slug) usedBy.set(x.slug, (usedBy.get(x.slug) ?? new Set()).add(s.slug));
    });
    const cited = [...new Set(own.flatMap((p) => p.evidence ?? []))]
      .map((id) => research.get(id))
      .filter((r): r is PublicResearchSource => r != null)
      .sort((a, b) => b.year - a.year || a.firstAuthor.localeCompare(b.firstAuthor));
    return { ...s, programs: full, faq: sportFaq(s, full), research: cited };
  });

  const sportWithoutPrograms = sports.find((s) => s.programs.length === 0);
  if (sportWithoutPrograms) throw new Error(`No season programs found for ${sportWithoutPrograms.name}`);

  const sportOrder = new Map(PUBLIC_SPORTS.map((s, i) => [s.slug, i]));
  const exercises: PublicExercise[] = base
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
      caution: e.cautionNote ?? EXISTING_EXERCISE_TAGS[e.name]?.cautionNote ?? null,
      camera: cameraModeFor(e, filmable),
      validatedMovementSlug: validatedByName.get(e.name.toLowerCase()) ?? null,
      inSportPrograms: [...(usedBy.get(slugForExercise(e.name)) ?? [])].sort(
        (a, b) => (sportOrder.get(a) ?? 0) - (sportOrder.get(b) ?? 0),
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const sportSummaries: PublicSportSummary[] = sports.map(({ slug, name, seasonProgramSports, athletes, versionsBy, competition, programs: ps }) => ({
    slug,
    name,
    seasonProgramSports,
    athletes,
    versionsBy,
    competition,
    programs: ps.map((p) => ({ name: p.name, seasonPhase: p.seasonPhase, weeks: p.weeks, daysPerWeek: p.daysPerWeek })),
    // In the order the programs first name them; only a version that changes something.
    positions: [...new Set(ps.flatMap((p) => p.positionLayers.map((l) => l.position)))]
      .filter((position) =>
        ps.some((p) => p.positionLayers.some((l) => l.position === position && (l.swaps.length > 0 || l.addCare.length > 0))),
      )
      .map((name) => ({ slug: slugForExercise(name), name })),
  }));
  const faqs = Object.fromEntries(sports.map((s) => [s.slug, s.faq]));
  const videos = new Map(
    EXLIB_VIDEOS_FOR_EXISTING.filter((v) => v.kind === "exercise").map((v) => [v.name, youTubeId(v.url)]),
  );
  const exerciseDetails: PublicExerciseDetail[] = exercises.map((e) => ({
    slug: e.slug,
    videoId: videos.get(e.name) ?? null,
    uses: usesBySlug.get(e.slug) ?? [],
    swaps: swapsBySlug.get(e.slug) ?? [],
  }));
  return { exercises, sportSummaries, sports, faqs, exerciseDetails };
}
