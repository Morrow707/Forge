/** ONE GENERATED PAGE'S DATA, FETCHED ONLY FOR THAT PAGE (2026-12-16).
 *
 * The sport pages (shared/public-library/sports/<slug>.json) and the exercise pages
 * (shared/public-library/exercises/<slug>.json) each keep their page's data in its own file, so a
 * visitor fetches one small chunk instead of every page's data. A page asks with `read(slug)`.
 * Not loaded yet: it throws the load's promise, which React's Suspense answers with the route's
 * fallback (PrerenderedOrSpinner in App.tsx), so the prerendered page stays on screen until the
 * file lands. The prerender build has no time to wait: entry-prerender.tsx hands every file in
 * up front with `provide`, and the page renders synchronously there.
 */
export type PageDataLoader<T> = {
  /** The prerender build hands every file in before it renders (no Suspense on the server). */
  provide: (items: T[]) => void;
  /** The data, or a thrown promise while it loads (Suspense), or a thrown error if the file could
   * not be fetched (the app's error screen, which offers a reload). */
  read: (slug: string) => T;
  /** Starts fetching before the page is opened (a link the pointer is on). */
  prefetch: (slug: string) => void;
};

export function createPageDataLoader<T extends { slug: string }>(
  loaders: Record<string, () => Promise<T>>,
  dir: string,
): PageDataLoader<T> {
  const loaded = new Map<string, T>();
  const inFlight = new Map<string, Promise<void>>();
  const failed = new Map<string, unknown>();
  const fileFor = (slug: string) => Object.keys(loaders).find((k) => k.endsWith(`/${dir}/${slug}.json`));

  const read = (slug: string): T => {
    const hit = loaded.get(slug);
    if (hit) return hit;
    if (failed.has(slug)) throw failed.get(slug);
    const key = fileFor(slug);
    if (!key) throw new Error(`No ${dir} data for "${slug}"`);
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
  };

  return {
    provide: (items) => items.forEach((x) => loaded.set(x.slug, x)),
    read,
    prefetch: (slug) => {
      if (loaded.has(slug) || inFlight.has(slug)) return;
      try {
        read(slug);
      } catch {
        // The load is under way; the page reads it from the cache.
      }
    },
  };
}
