/** Whether this page load was handed prerendered content before React mounted.
 *
 * The public pages arrive with their body already in the HTML (client/src/entry-prerender.tsx),
 * so a visitor is reading the page before the bundle runs. main.tsx records that fact here
 * BEFORE createRoot, because React's first commit replaces whatever was in the root. Two
 * things read it: the router's page transition, which skips its fade-in on the first mount so
 * the content that was already on screen does not blink out and fade back in, and nothing
 * else yet. It is a fact about one page load and never changes after boot. */
let booted = false;
let bootHtml: string | null = null;
let bootPath: string | null = null;

export function markBootFromPrerender(root: Element | null): void {
  booted = !!root && root.querySelector("[data-prerendered]") !== null;
  // Kept for a LAZY public page (the exercise library, the sport pages, 2026-12-16): its chunk
  // arrives after React's first commit, and without this the Suspense fallback would replace the
  // page a visitor is already reading with a spinner. PrerenderedOrSpinner in App.tsx draws this
  // markup again until the chunk lands, and only on the path it was served for.
  if (booted && root) {
    bootHtml = root.innerHTML;
    bootPath = window.location.pathname;
  }
}

/** The server's prerendered markup for this page load, if the current path is the one it was
 * served for; null otherwise (a later navigation, the native app, a page with no body). */
export function prerenderedHtmlFor(path: string): string | null {
  return bootPath === path ? bootHtml : null;
}

export function bootedFromPrerender(): boolean {
  return booted;
}
