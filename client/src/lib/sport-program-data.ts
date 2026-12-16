/** LOADS ONE SPORT PAGE'S PROGRAMS, AND ONLY THAT ONE (2026-12-16).
 *
 * Every sport's season programs, every session in full, are about 1.7 MB of JSON across twenty
 * files (shared/public-library/sports/<slug>.json). A visitor reading the baseball page needs the
 * baseball file, so each file is its own chunk and is fetched when its page is drawn.
 *
 * The page asks with `readSportData(slug)`. Not loaded yet: it throws the load's promise, which
 * React's Suspense treats as "not ready" and answers with the route's fallback
 * (PrerenderedOrSpinner in App.tsx), so the prerendered page stays on screen until the file
 * lands. The prerender build has no time to wait: entry-prerender.tsx hands every file in up
 * front with `provideSportData`, and the page renders synchronously there.
 */
import type { PublicSport } from "@shared/public-library";

const loaders = import.meta.glob<PublicSport>("@shared/public-library/sports/*.json", { import: "default" });
const loaded = new Map<string, PublicSport>();
const inFlight = new Map<string, Promise<void>>();
const failed = new Map<string, unknown>();

const fileFor = (slug: string) => Object.keys(loaders).find((k) => k.endsWith(`/sports/${slug}.json`));

/** The prerender build hands every sport in before it renders (no Suspense on the server). */
export function provideSportData(sports: PublicSport[]): void {
  sports.forEach((s) => loaded.set(s.slug, s));
}

/** The sport's data, or a thrown promise while it loads (Suspense), or a thrown error if the file
 * could not be fetched (the app's error screen, which offers a reload). */
export function readSportData(slug: string): PublicSport {
  const hit = loaded.get(slug);
  if (hit) return hit;
  if (failed.has(slug)) throw failed.get(slug);
  const key = fileFor(slug);
  if (!key) throw new Error(`No program data for the sport "${slug}"`);
  const pending =
    inFlight.get(slug) ??
    loaders[key]().then(
      (data) => {
        loaded.set(slug, data);
      },
      (err: unknown) => {
        failed.set(slug, err);
      },
    );
  inFlight.set(slug, pending);
  throw pending;
}

/** Starts fetching a sport's file before its page is opened (a link the pointer is on). */
export function prefetchSportData(slug: string): void {
  if (loaded.has(slug) || inFlight.has(slug)) return;
  try {
    readSportData(slug);
  } catch {
    // The load is under way; the page reads it from the cache.
  }
}
