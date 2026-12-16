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
  camera: CameraMode;
  /** Set when this lift is one of the four with a sensor-checked filming guide. */
  validatedMovementSlug: string | null;
};

export type PublicSportProgram = {
  name: string;
  /** Null for a program that is not tied to a part of the season (the game-day warm-ups). */
  seasonPhase: string | null;
  weeks: number;
  daysPerWeek: number;
  audience: string;
  note: string;
  positions: string[];
  blocks: string[];
  sampleDay: {
    title: string;
    focus: string;
    exercises: { name: string; sets: number | null; reps: string | null; slug: string | null }[];
  } | null;
};

export type PublicSportDef = {
  slug: string;
  name: string;
  /** The `sport` values on the season programs that belong to this page. */
  seasonProgramSports: string[];
};

export type PublicSport = PublicSportDef & { programs: PublicSportProgram[] };

/** The sports with a page, in the order Scott listed them. A sport is added here only once Forge
 * has season programs for it (the generator refuses a sport with none). */
export const PUBLIC_SPORTS: PublicSportDef[] = [
  { slug: "baseball", name: "Baseball", seasonProgramSports: ["Baseball"] },
  { slug: "softball", name: "Softball", seasonProgramSports: ["Softball"] },
  { slug: "football", name: "Football", seasonProgramSports: ["American Football", "Football"] },
  { slug: "basketball", name: "Basketball", seasonProgramSports: ["Basketball"] },
  { slug: "volleyball", name: "Volleyball", seasonProgramSports: ["Volleyball"] },
  { slug: "wrestling", name: "Wrestling", seasonProgramSports: ["Wrestling"] },
  { slug: "soccer", name: "Soccer", seasonProgramSports: ["Soccer"] },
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

/** The page addresses. The sport page path carries the search phrase coaches type. */
export const EXERCISE_INDEX_PATH = "/exercises";
export const exercisePath = (slug: string) => `${EXERCISE_INDEX_PATH}/${slug}`;
export const SPORT_INDEX_PATH = "/sports";
export const sportPath = (slug: string) => `${SPORT_INDEX_PATH}/${slug}-strength-and-conditioning`;
export const CARA_PATH = "/ncaa-cara-hour-tracking";
export const ABOUT_PATH = "/about";
