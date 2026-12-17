/** THE ROUTES FOR THE GENERATED PUBLIC PAGES, for the build and the server only (2026-12-16).
 *
 * Kept out of shared/public-routes.ts on purpose: that file is in the client's first paint
 * (App.tsx reads it for every route's head), and these routes carry every exercise name. The
 * pages set their own head with usePageMeta, so the client never needs this list; the sitemap,
 * the prerenderer and the server's 404 check (server/public-static.ts) do, and they read
 * ALL_SEO_ROUTES, which is PUBLIC_ROUTES plus these.
 */
import { PUBLIC_ROUTES, type PublicRoute } from "./public-routes";
import {
  ABOUT_PATH,
  CARA_PATH,
  EXERCISE_INDEX_PATH,
  SPORT_INDEX_PATH,
  exercisePath,
  sportPath,
  sportPositionPath,
  type PublicExercise,
  type PublicFaqItem,
  type PublicSportSummary,
} from "./public-library";
import exercisesJson from "./public-library/exercises.json";
import sportsJson from "./public-library/sports.json";
import sportFaqsJson from "./public-library/sport-faqs.json";
import { exerciseMeta, positionMeta, sportMeta, EXERCISE_INDEX_META, SPORT_INDEX_META, CARA_META, ABOUT_META } from "./public-library-meta";

export const PUBLIC_EXERCISES = exercisesJson as PublicExercise[];
export const PUBLIC_SPORT_PAGES = sportsJson as PublicSportSummary[];
/** Each sport page's questions, by slug: the same list the page renders (shared/sport-faq.ts). */
export const PUBLIC_SPORT_FAQS = sportFaqsJson as Record<string, PublicFaqItem[]>;

const SHARE_IMAGE = "/marketing/shot-program-builder.png";
/** Sitemap priorities, relative to the hand-written pages (home 1.0, audience pages 0.9). */
const HUB_PRIORITY = 0.8;
const EXERCISE_PRIORITY = 0.6;
const ABOUT_PRIORITY = 0.5;

/** Every generated page, with the same title and description the page sets for itself. */
export const LIBRARY_ROUTES: PublicRoute[] = [
  { path: EXERCISE_INDEX_PATH, ...EXERCISE_INDEX_META, index: true, priority: HUB_PRIORITY, image: SHARE_IMAGE },
  ...PUBLIC_EXERCISES.map((e) => ({ path: exercisePath(e.slug), ...exerciseMeta(e), index: true, priority: EXERCISE_PRIORITY, image: SHARE_IMAGE })),
  { path: SPORT_INDEX_PATH, ...SPORT_INDEX_META, index: true, priority: HUB_PRIORITY, image: SHARE_IMAGE },
  ...PUBLIC_SPORT_PAGES.map((s) => ({ path: sportPath(s.slug), ...sportMeta(s), index: true, priority: HUB_PRIORITY, image: SHARE_IMAGE })),
  ...PUBLIC_SPORT_PAGES.flatMap((s) =>
    s.positions.map((p) => ({ path: sportPositionPath(s.slug, p.slug), ...positionMeta(s, p), index: true, priority: EXERCISE_PRIORITY, image: SHARE_IMAGE })),
  ),
  { path: CARA_PATH, ...CARA_META, index: true, priority: HUB_PRIORITY, image: "/marketing/shot-dashboard.png" },
  { path: ABOUT_PATH, ...ABOUT_META, index: true, priority: ABOUT_PRIORITY },
];

/** Everything a crawler should know about: the hand-written routes and the generated ones. */
export const ALL_SEO_ROUTES: PublicRoute[] = [...PUBLIC_ROUTES, ...LIBRARY_ROUTES];

const LIBRARY_PATHS = new Set(LIBRARY_ROUTES.map((r) => r.path));

/** Whether a path is one of the generated pages (exact, so a typo'd slug is still a 404). */
export function isLibraryPath(path: string): boolean {
  const clean = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return LIBRARY_PATHS.has(clean);
}
