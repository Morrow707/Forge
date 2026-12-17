/** TITLES AND DESCRIPTIONS FOR THE GENERATED PUBLIC PAGES (2026-12-16).
 *
 * One function per page kind, read by the page (usePageMeta) AND by the build
 * (shared/public-library-routes.ts), so the head a crawler reads in the raw HTML and the head the
 * live page writes are the same strings. Titles keep the page part to 35 characters or fewer so
 * " | Forge Performance Systems" fits in a search result (shared/seo-head.test.ts); descriptions
 * are 51-160 characters and unique per page.
 */
import { SEASON_PHASE_LABEL, type PublicExercise, type PublicSportPosition, type PublicSportSummary } from "./public-library";

export type PageHead = { title: string; description: string };

/** The page part of a title, which shared/seo-head.test.ts holds to this many characters. */
export const TITLE_PAGE_PART_MAX = 35;
/** A whole title that carries the short brand itself ("... | Forge"): the home page and the sport
 * pages, where the search phrase is longer than 35 characters ("baseball strength and conditioning
 * program"). Inside Google's roughly 60 visible characters. */
export const SHORT_BRAND_TITLE_MAX = 60;
export const SHORT_BRAND = " | Forge";
const DESCRIPTION_MAX = 160;
/** How many secondary muscles a description names after the main one. */
const SECONDARY_IN_DESCRIPTION = 2;

const lower = (s: string) => s.toLowerCase();

function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The first candidate that fits a search snippet, whole: a description is never cut mid-sentence. */
function firstThatFits(candidates: string[]): string {
  return candidates.find((c) => c.length <= DESCRIPTION_MAX) ?? candidates[candidates.length - 1];
}

/** The longest title that fits, falling back to the bare name. */
export function exerciseTitle(name: string): string {
  // A name too long to leave room for the full site name (three 2026-11-22 drills, such as
  // "Single-Leg Balance on Foam or Wobble Board") carries the short brand itself.
  return [`${name}: Cues & Muscles Worked`, `${name} Exercise Guide`, name].find(
    (t) => t.length <= TITLE_PAGE_PART_MAX,
  ) ?? `${name}${SHORT_BRAND}`;
}

export function exerciseMeta(e: PublicExercise): PageHead {
  const all = listWords([lower(e.muscleGroup), ...e.secondaryMuscles.slice(0, SECONDARY_IN_DESCRIPTION).map(lower)]);
  const main = lower(e.muscleGroup);
  const camera = e.camera === "none" ? "" : " Can be filmed in Forge.";
  const body = (trains: string) => `${e.name}: what it trains (${trains}), its coaching cues and the sports that use it.`;
  return {
    title: exerciseTitle(e.name),
    description: firstThatFits([`${body(all)}${camera}`, body(all), body(main)]),
  };
}

export const EXERCISE_INDEX_META: PageHead = {
  title: "Exercise Library: Cues & Muscles",
  description:
    "Every exercise in Forge's strength and conditioning library: what each one trains, its coaching cues, and which ones the phone camera can film.",
};

/** "Baseball Strength & Conditioning Program | Forge": the phrase coaches search, then the short
 * brand. A long sport name drops "& Conditioning" rather than the sport. */
export function sportTitle(name: string): string {
  return [`${name} Strength & Conditioning Program${SHORT_BRAND}`, `${name} Strength Program${SHORT_BRAND}`].find(
    (t) => t.length <= SHORT_BRAND_TITLE_MAX,
  ) ?? `${name}${SHORT_BRAND}`;
}

export function sportMeta(s: PublicSportSummary): PageHead {
  const phases = listWords(
    [...new Set(s.programs.flatMap((p) => (p.seasonPhase ? [lower(SEASON_PHASE_LABEL[p.seasonPhase] ?? p.seasonPhase)] : [])))],
  );
  const sport = lower(s.name);
  return {
    title: sportTitle(s.name),
    description: firstThatFits([
      `Free ${sport} strength and conditioning program: ${phases} plans with every set and rep, plus a game-day warm-up.`,
      `Free ${sport} strength and conditioning program for every part of the year, with every session, set and rep.`,
      `A ${sport} strength and conditioning program for every part of the year, from Forge's season programs.`,
    ]),
  };
}

export const SPORT_INDEX_META: PageHead = {
  title: "Strength Programs by Sport",
  description:
    "Forge's strength and conditioning programs by sport: off-season, pre-season, in-season and post-season plans written for a team.",
};

export const CARA_META: PageHead = {
  title: "NCAA CARA Hour Tracking",
  description:
    "How Forge tracks NCAA countable athletically related activity (CARA) hours: timed training sessions, coach-logged meetings, and a weekly report against the cap.",
};

export const ABOUT_META: PageHead = {
  title: "About Forge and Its Founder",
  description:
    "Who builds Forge Performance Systems, where the company is, and how the app is built for coaches and for athletes under 18.",
};

/** Title words for a position name as the programs write it ("position players" -> "Position
 * Players", "Middle Distance (800-1600 m)" unchanged). */
const SMALL_WORDS = new Set(["and", "of"]);
/** A word this short is a unit ("m", "m)") and stays as written. */
const UNIT_MAX_LENGTH = 2;
const titleWords = (name: string) =>
  name
    .split(" ")
    .map((w) => (SMALL_WORDS.has(w) || w.length <= UNIT_MAX_LENGTH ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");

/** A position version's page. A track event already names its sport ("High Jump"), so its title
 * leaves the sport out; a position or a swimming event keeps it ("Baseball Pitcher", "Swimming
 * Distance"). */
const TRACK_SPORT_PREFIX = "track-";
export function positionMeta(s: PublicSportSummary, position: PublicSportPosition): PageHead {
  const pos = titleWords(position.name);
  const named = s.slug.startsWith(TRACK_SPORT_PREFIX) ? pos : `${s.name} ${pos}`;
  const sport = lower(s.name);
  const phases = listWords(
    [...new Set(s.programs.flatMap((p) => (p.seasonPhase ? [lower(SEASON_PHASE_LABEL[p.seasonPhase] ?? p.seasonPhase)] : [])))],
  );
  return {
    title:
      [`${named} Strength Program${SHORT_BRAND}`, `${pos} Strength Program${SHORT_BRAND}`].find(
        (t) => t.length <= SHORT_BRAND_TITLE_MAX,
      ) ?? `${pos}${SHORT_BRAND}`,
    description: firstThatFits([
      `The ${position.name} version of Forge's free ${sport} strength program: ${phases} sessions with every set and rep, and the exercises it swaps.`,
      `The ${position.name} version of Forge's free ${sport} strength program: every session, set and rep, and the exercises it swaps.`,
      `The ${position.name} version of Forge's ${sport} strength program, with every session, set and rep.`,
    ]),
  };
}
