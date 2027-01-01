/** THE PUBLIC EXERCISE AND SPORT PAGES: TYPES, SLUGS, AND WHICH SPORTS GET A PAGE (2026-12-16).
 *
 * The data is generated from the app's own library and season programs by
 * scripts/generate-public-library.ts into shared/public-library/*.json. This module holds no data
 * so the client entry can import it without the JSON; the JSON is only imported by the lazy page
 * chunks and by the build (shared/public-library-routes.ts).
 *
 * /exercises/:slug is NOT /movements/:slug. A movement page is a camera filming guide and exists
 * only for the four movements checked against a sensor (shared/movement-library.ts says why that
 * list is short on purpose). An exercise page says what the library already says about a lift:
 * what it trains, its cues, the sports it is tagged for, and plainly whether the camera films it.
 */

/** What the camera does with an exercise: nothing, a bar-path read, a jump read, or (Olympic lifts)
 * video for form review with no bar-path numbers yet (camera-validation.tsx: "Olympic lifts, none
 * yet"). Derived from the seed's CANONICAL_VIDEO_ELIGIBLE_NAMES. */
export type CameraMode = "none" | "bar" | "jump" | "olympic";

export type PublicExercise = {
  slug: string;
  name: string;
  category: string;
  muscleGroup: string;
  secondaryMuscles: string[];
  equipment: string;
  movementType: string | null;
  laterality: string | null;
  sports: string[];
  /** The library's own instruction text, sentence by sentence (at most five). */
  cues: string[];
  /** The app's own caution line for this exercise (a return-to-training drill), word for word. */
  caution: string | null;
  camera: CameraMode;
  /** Set when this lift is one of the four with a sensor-checked filming guide. */
  validatedMovementSlug: string | null;
  /** The sport pages whose season programs use this exercise (main work, care or warm-up). */
  inSportPrograms: string[];
};

/** How one season program prescribes an exercise (one line per distinct prescription). */
export type PublicExerciseUse = {
  sportSlug: string;
  program: string;
  seasonPhase: string | null;
  /** Where in the session it sits. */
  part: "warmup" | "main" | "care";
  sets: number | null;
  reps: string | null;
  seconds: number | null;
  load: string | null;
  rest: string | null;
};

/** A position version of a program that swaps this exercise in or out, with the program's reason. */
export type PublicExerciseSwap = {
  sportSlug: string;
  program: string;
  position: string;
  replace: string;
  with: string;
  reason: string;
  replaceSlug: string | null;
  withSlug: string | null;
};

/** What an exercise page shows beyond the list entry, one file per exercise
 * (shared/public-library/exercises/<slug>.json), fetched only on that page. */
export type PublicExerciseDetail = {
  slug: string;
  /** The library's demo video (the 2026-11-23 ExLib match), as a YouTube id. */
  videoId: string | null;
  uses: PublicExerciseUse[];
  swaps: PublicExerciseSwap[];
};

/** One line of a session: an exercise with whatever the program prescribes for it. */
export type PublicProgramItem = {
  name: string;
  /** The exercise page for it, when the item is in the public library. */
  slug: string | null;
  sets: number | null;
  reps: string | null;
  seconds: number | null;
  load: string | null;
  rest: string | null;
  note: string | null;
};

export type PublicProgramDay = {
  title: string;
  focus: string;
  warmup: PublicProgramItem[];
  exercises: PublicProgramItem[];
  /** "End-of-session care" (server/season-program-structure.ts): done after the main work. */
  care: PublicProgramItem[];
  skillNotes: string | null;
};

export type PublicProgramBlock = {
  name: string;
  weeks: number[];
  lighterWeek: number | null;
  lighterWeekNote: string | null;
  days: PublicProgramDay[];
};

/** A position's version of the program (shared/season-program-layers.ts applies it in the app). */
export type PublicPositionLayer = {
  position: string;
  swaps: { replace: string; with: string; reason: string; replaceSlug: string | null; withSlug: string | null }[];
  addCare: PublicProgramItem[];
};

/** A paper the program cites, from the research review (server/seed-data/research-review). */
export type PublicResearchSource = {
  id: string;
  firstAuthor: string;
  year: number;
  journal: string;
  title: string;
  url: string;
};

export type PublicSportProgram = {
  name: string;
  /** Null for a program that is not tied to a part of the season (the game-day warm-ups). */
  seasonPhase: string | null;
  weeks: number;
  /** Null for the game-day warm-up, which is one session on game day. */
  daysPerWeek: number | null;
  audience: string;
  note: string;
  positions: string[];
  blocks: PublicProgramBlock[];
  positionLayers: PublicPositionLayer[];
  girlsTeam: { note: string; addWarmup: PublicProgramItem[] } | null;
  postSeason: { guidance: string[]; optionalSessions: PublicProgramDay[] } | null;
};

export type PublicFaqItem = { question: string; answer: string };

export type PublicSportDef = PublicSportLink & {
  /** The `sport` values on the season programs that belong to this page. */
  seasonProgramSports: string[];
  /** What the page's questions call the athletes ("throwers", not "track throws athletes"). */
  athletes: string;
  /** What the program's versions are by: a position, an event, a weight class. */
  versionsBy: string;
  /** What a competition is called in the sport: a game, a meet, a match, a round. */
  competition: string;
};

/** What every list of sports needs: the index page, the route heads, the sitemap. Small, so the
 * index page does not carry every session of every sport. */
export type PublicSportSummary = PublicSportDef & {
  programs: { name: string; seasonPhase: string | null; weeks: number; daysPerWeek: number | null }[];
  /** The position (or event, weight class, boat) versions that change the program, each with a
   * page of its own. A version that swaps nothing and adds nothing would repeat the sport page, so
   * it has none. */
  positions: PublicSportPosition[];
};

/** A position version with its own page: the name the programs use, and its address part. */
export type PublicSportPosition = { slug: string; name: string };

/** One sport page's whole data, in its own file (shared/public-library/sports/<slug>.json), so a
 * sport page loads only its own sport. */
export type PublicSport = PublicSportDef & {
  programs: PublicSportProgram[];
  faq: PublicFaqItem[];
  research: PublicResearchSource[];
};

/** A sport with a page: its address and its name. The list the home page, the exercise pages and
 * the sport pages link from, in Scott's order (his first seven, then every other sport Forge has
 * season programs for, 2026-12-16). Only the two fields a link needs, because the home page is on
 * the first paint (bundle-budget.test.ts); what the generator needs per sport is in
 * shared/public-sport-defs.ts, held to this list by public-library.test.ts. */
export type PublicSportLink = { slug: string; name: string };

export const PUBLIC_SPORTS: PublicSportLink[] = [
  { slug: "baseball", name: "Baseball" },
  { slug: "softball", name: "Softball" },
  { slug: "football", name: "Football" },
  { slug: "basketball", name: "Basketball" },
  { slug: "volleyball", name: "Volleyball" },
  { slug: "wrestling", name: "Wrestling" },
  { slug: "soccer", name: "Soccer" },
  { slug: "ice-hockey", name: "Ice Hockey" },
  { slug: "lacrosse", name: "Lacrosse" },
  { slug: "field-hockey", name: "Field Hockey" },
  { slug: "rugby", name: "Rugby" },
  { slug: "track-sprints", name: "Track Sprints and Hurdles" },
  { slug: "track-jumps", name: "Track Jumps" },
  { slug: "track-throws", name: "Track Throws" },
  { slug: "cross-country", name: "Cross Country and Distance" },
  { slug: "swimming", name: "Swimming" },
  { slug: "rowing", name: "Rowing" },
  { slug: "tennis", name: "Tennis" },
  { slug: "golf", name: "Golf" },
  { slug: "cheer-and-dance", name: "Cheer and Dance" },
  { slug: "skiing-and-snowboarding", name: "Skiing and Snowboarding" },
  { slug: "skating", name: "Skating" },
  { slug: "board-sports", name: "Board Sports" },
  { slug: "striking-combat-sports", name: "Striking Combat Sports" },
  { slug: "grappling", name: "Grappling" },
  { slug: "fencing", name: "Fencing" },
  { slug: "racquet-and-paddle-sports", name: "Racquet and Paddle Sports" },
  { slug: "court-and-field-team-sports", name: "Court and Field Team Sports" },
  { slug: "cricket", name: "Cricket" },
  { slug: "endurance-sports", name: "Endurance Sports" },
  { slug: "paddling-and-sailing", name: "Paddling and Sailing" },
  { slug: "water-polo", name: "Water Polo" },
  { slug: "gymnastics-and-acrobatics", name: "Gymnastics and Acrobatics" },
  { slug: "climbing", name: "Climbing" },
  { slug: "precision-sports", name: "Precision Sports" },
  { slug: "equestrian-and-rodeo", name: "Equestrian and Rodeo" },
  { slug: "tactical-and-military", name: "Tactical and Military" },
  { slug: "wheelchair-basketball", name: "Wheelchair Basketball" },
];

/** "Barbell Hip Thrust (Paused)" -> "barbell-hip-thrust-paused". */
export function slugForExercise(name: string): string {
  return name
    .toLowerCase()
    .replaceAll("&", " and ")
    .replaceAll("'", "")
    // A run of anything but a lowercase letter or digit is a word break: splits "hip thrust (paused)"
    // at " (" and ")", never inside "hip".
    // https://regex101.com/?regex=%5B%5Ea-z0-9%5D%2B&testString=hip%20thrust%20(paused)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join("-");
}

/** Readable words for the stored season phase. */
export const SEASON_PHASE_LABEL: Record<string, string> = {
  off_season: "Off-season",
  pre_season: "Pre-season",
  in_season: "In-season",
  post_season: "Post-season",
  return_to_training: "Return to training",
};

/** The anchor of a program's section on its sport page ("#off-season"), so other pages can link
 * straight to it. The game-day warm-up has no season phase. */
const PHASE_ANCHOR: Record<string, string> = {
  off_season: "off-season",
  pre_season: "pre-season",
  in_season: "in-season",
  post_season: "post-season",
  return_to_training: "return-to-training",
};
export const phaseAnchor = (seasonPhase: string | null) =>
  seasonPhase ? PHASE_ANCHOR[seasonPhase] ?? seasonPhase : "game-day";

/** The page addresses. The sport page path carries the search phrase coaches type. */
export const EXERCISE_INDEX_PATH = "/exercises";
export const exercisePath = (slug: string) => `${EXERCISE_INDEX_PATH}/${slug}`;
export const SPORT_INDEX_PATH = "/sports";
export const sportPath = (slug: string) => `${SPORT_INDEX_PATH}/${slug}-strength-and-conditioning`;
export const sportPositionPath = (sportSlug: string, positionSlug: string) => `${sportPath(sportSlug)}/${positionSlug}`;
export const CARA_PATH = "/ncaa-cara-hour-tracking";
export const ABOUT_PATH = "/about";
