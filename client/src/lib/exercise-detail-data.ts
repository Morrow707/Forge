/** LOADS ONE EXERCISE PAGE'S DETAIL, AND ONLY THAT ONE (2026-12-16).
 *
 * How the season programs prescribe the exercise, the position versions that swap it, and its demo
 * video: about 1.8 MB across 308 files (shared/public-library/exercises/<slug>.json), each its own
 * small chunk. How the loading works: client/src/lib/page-data-loader.ts.
 */
import type { PublicExerciseDetail } from "@shared/public-library";
import { createPageDataLoader } from "./page-data-loader";

const exerciseDetail = createPageDataLoader<PublicExerciseDetail>(
  import.meta.glob<PublicExerciseDetail>("@shared/public-library/exercises/*.json", { import: "default" }),
  "exercises",
);

export const provideExerciseDetails = exerciseDetail.provide;
export const readExerciseDetail = exerciseDetail.read;
export const prefetchExerciseDetail = exerciseDetail.prefetch;
