/** LOADS ONE SPORT PAGE'S PROGRAMS, AND ONLY THAT ONE (2026-12-16).
 *
 * Every sport's season programs, every session in full, are about 1.7 MB of JSON across twenty
 * files (shared/public-library/sports/<slug>.json); each is its own chunk, fetched when its page
 * is drawn. How the loading works: client/src/lib/page-data-loader.ts.
 */
import type { PublicSport } from "@shared/public-library";
import { createPageDataLoader } from "./page-data-loader";

const sportData = createPageDataLoader<PublicSport>(
  import.meta.glob<PublicSport>("@shared/public-library/sports/*.json", { import: "default" }),
  "sports",
);

export const provideSportData = sportData.provide;
export const readSportData = sportData.read;
export const prefetchSportData = sportData.prefetch;
