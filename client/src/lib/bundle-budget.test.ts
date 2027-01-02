import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

/** THE FIRST PAINT HAS A BUDGET, AND THE BUDGET IS THE ARTIFACT, NOT THE SOURCE.
 *
 * The entry chunk is everything a phone downloads and parses before the login form can draw --
 * and, because the web bundle is compiled into the native binary, before the app can do anything
 * at all after its icon is tapped. It was 766 kB (219 kB gzipped) on 2026-09-20, three-fifths of
 * it shared/schema.ts plus zod and drizzle, pulled in by ONE literal the signup form imported.
 * Nothing in the source said so; the build did. So the budget is asserted against dist/.
 *
 * Budget: about 10% above what the entry measured after that was fixed (463 kB / 142 kB gzipped).
 * Going over is not automatically wrong -- a genuinely new eager dependency is a reason to raise
 * it, in this file, with a sentence -- but it cannot happen silently.
 *
 * RAISED 2026-10-16, 510 -> 560 kB (156 -> 172 kB gzipped), for the six public pages going eager
 * (pricing, for-high-schools, for-athletes, camera-validation, the movement index and page):
 * measured at +40 kB / +9.4 kB gzipped on the entry. They are eager because their bodies are now
 * prerendered into the HTML (client/src/entry-prerender.tsx), and a lazy page would replace the
 * content a visitor is already reading with a Suspense spinner for a round trip. The native app
 * pays that 9 kB for pages it never shows; that is the known cost and it is why nothing larger
 * goes eager on the same reasoning without a number beside it here.
 *
 * RAISED 2026-11-22, 560 -> 568 kB (gzip unchanged at 172 kB), for the language system
 * (client/src/i18n/README.md): the translator every screen calls, the top-bar flip and its icon,
 * and the t() calls in the eager login, legal and read-failed screens -- measured at +4.6 kB on the
 * entry off its source map (i18n/index.ts 2.4 kB, the flip 0.85 kB, the rest under 0.3 kB each).
 * It has to be eager because the shell and the login screen draw through it. The Spanish catalogs
 * are NOT: es.json and exercise-es.json are their own chunks, fetched only when Spanish is on
 * screen, and an English reader never downloads them.
 *
 * RAISED 2026-11-22, gzip 172 -> 173 kB: after the language system merged with the same day's other
 * changes (the Today card's needs-you lines, the athletic trainer's nav rules, the station queue, the
 * season-setup games line) the eager JS read 177,004 bytes gzipped against 176,128. The raw size stayed
 * inside 568 kB. Which of those put the 876 bytes on the first paint was not isolated; the next raise
 * must name its cause.
 * RAISED again the same day, 568 -> 572 kB (172 -> 174 kB gzipped), for the t() calls in the eager public
 * pages (landing, pricing, for-high-schools, for-athletes, camera-validation, movement, the legal
 * index): +0.7 kB on the entry, +1.1 kB gzipped. The words are the same English; only how they are produced moved.
 * RAISED 2026-12-04, gzip 174 -> 175 kB, for the team line on the landing and pricing pages ("On a coach's
 * team, every athlete gets ... photo food logging included") and the reworded pricing and food sentences,
 * after coached athletes got the meal photo: main read 177,576 bytes gzipped, this change 178,189 (+613).
 * Raw size stays inside 572 kB.
 * RAISED 2026-12-11, raw 572 -> 573 kB, for the weight room station's entrance: the "Weight Room
 * Entrance" link on the sign-in page and the /weight-room route (the station itself is a lazy chunk).
 * Main read 585,772 bytes with a fresh build (44 over, unnoticed because this runs only after a build);
 * this change 586,282 (+510).
 *
 * RAISED 2026-12-16, raw 573 -> 588 kB and gzip 175 -> 179 kB (measured 182,301 bytes gzipped), for the SEO pass's home page:
 * the visible pricing table, the five-question FAQ (shared/home-faq.ts, 1.7 kB), the programs-by-
 * sport and free-template links, the testimonial slot, and the route code for the new lazy pages
 * in App.tsx. Measured off the source map: landing.tsx 22.9 kB in the entry, the shared modules it
 * reads under 1 kB each (public-library 0.8, site-proof 0.4, marketing-images 0.3, site-facts 0.1).
 * Main read 600,633 bytes against 586,752. The landing page is eager because its body is
 * prerendered; the 276-exercise library and the sport pages are NOT (their own lazy chunks).
 *
 * Runs only when dist/public exists (CI builds after `npm test`; a developer who has not built
 * sees it skipped, not failed). scripts/check-first-paint.mjs is the build-time twin that always
 * runs; this one carries the byte budget. */
const DIST = join(__dirname, "..", "..", "..", "dist", "public");
const built = existsSync(join(DIST, "index.html"));

// RAISED 2026-12-22, raw 588 -> 590 kB (measured 603,907 bytes; it was 602,110, two bytes under the
// old line): the offline storage fixes. offline-queue.ts and video-offline-store.ts run at start
// (a waiting set or clip is re-sent the moment the app opens), so the code that clears saved
// screens before a set or a clip can lose anything, and says what filled the store, loads with
// them: +1,797 bytes. Scott's phone dropped a set's trace and four videos for want of it.
// RAISED AGAIN 2026-12-22 evening, raw 590 -> 592 kB (measured 605,974 bytes): the debug console,
// which is on the first paint, now keeps the lines that explain a lost save or video across
// relaunches (the 400-line list covered three minutes of a filming day), and carries the on/off
// switch for depth through the take: +2,067 bytes. Gzip is 183,612, inside its line.
// RAISED 2026-12-23, raw 592 -> 593 kB (measured 606,922 bytes, +948): the Video home. Five
// routes (the page for three roles, and the two addresses a review link opens), their two lazy
// imports and three nav entries are in the router and the shell, which are on the first paint by
// construction. The page, the recorder, the picker and the editor are all lazy chunks.
// RAISED 2026-12-30, raw 593 -> 594 kB (measured 607,884 bytes). Main was already at 607,442
// (210 over) from the favorites pages and the speed switch of 12-28, unnoticed because CI runs
// this test before the build. The other 442 bytes are not code on the first paint: the entry's
// list of lazy chunk file names grew with the calendar's repeat picker and workout menu and the
// plate reader's new modules. No string in the entry is new (compared against a build of the old
// main). Gzip is inside its own line.
// RAISED 2026-12-31, raw 594 -> 595 kB (measured 608,259 bytes, 3 over the old line, +375): the
// coach's old-history import. What reached the entry is one more lazy chunk file name
// (coach-history-import-dialog) in its list and the "Before Forge" tab's name in the list of
// tabs What People Use counts; the dialog, the matcher and the history card are lazy chunks.
// RAISED 2027-01-01, raw 595 -> 596 kB (measured 610,128 bytes; main was already at 610,124 and
// nothing had rebuilt to see it). Cause, measured: the three Workout Picker routes in App.tsx
// (about 450 bytes; the page itself is a lazy chunk and none of its rules are in this file) and
// the 18 sport-family entries added to PUBLIC_SPORTS, about 1.1 kB, which the home page links (the sport
// families added the same day). Today's own change adds 4 bytes.
// RAISED 2027-01-02, raw 596 -> 597 kB (measured 610,582 bytes, +454): the /coach/history-uploads
// route in App.tsx and three more lazy chunk file names in the entry's list (history-uploads,
// weekly-goal-card, whole-team-buttons). The pages and cards themselves are lazy chunks; checked by
// searching the built entry for their words.
const EAGER_BUDGET_BYTES = 597 * 1024;
// Gzip 179 -> 180 kB with the same change (measured 183,403 bytes gzipped, 107 over the old line).
// RAISED 2026-12-23 later, gzip 180 -> 181 kB (measured 184,356 bytes gzipped, 36 over the old
// line; raw is inside its own): the Forge reference library's admin page adds one route, one
// lazy import and one nav entry to the router and the shell, on top of the sport list's 76 names,
// which the signup page (eager, a public route) reads. The library page itself, the compare
// screen's new speed slider, frame wheel, matching and angle readout are all in lazy chunks.
// RAISED 2027-01-02, 181 -> 182 kB gzipped (measured 185,378 bytes, 34 over): the same route and three chunk names as above.
const EAGER_BUDGET_GZIP_BYTES = 182 * 1024;

/** Chunks that must never be on the first paint, and what each one is. */
const MUST_BE_LAZY: Array<[string, string]> = [
  ["vendor-charts", "recharts -- only the history and analytics pages draw a chart"],
  ["vendor-schema", "shared/schema.ts + drizzle -- the server's table definitions, not client code"],
  ["vendor-zod", "zod -- two shared validators, imported by two pages, neither on the first paint"],
  ["pose-tracking", "MediaPipe's loader -- the camera pipeline loads when a camera opens"],
  ["bar-tracker-dialog", "the camera pipeline"],
  ["food-scanner-dialog", "@zxing barcode decoding, 1.3 MB, opened from the food log"],
];

function firstPaintAssets(): string[] {
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  return [...html.matchAll(/(?:src|href)="\/assets\/([A-Za-z0-9._-]+)"/g)].map((m) => m[1]);
}

describe.skipIf(!built)("first-paint bundle budget (reads dist/public)", () => {
  it("the eager JavaScript stays inside the budget", () => {
    const js = firstPaintAssets().filter((f) => f.endsWith(".js"));
    // The check is only meaningful if it found the entry and React. Matching nothing would
    // pass forever while checking nothing.
    expect(js.length, "index.html should reference at least the entry and vendor-react").toBeGreaterThanOrEqual(2);
    let bytes = 0;
    let gz = 0;
    for (const f of js) {
      const buf = readFileSync(join(DIST, "assets", f));
      bytes += buf.length;
      gz += gzipSync(buf, { level: 6 }).length;
    }
    const kb = (n: number) => `${(n / 1024).toFixed(0)} kB`;
    expect(
      bytes,
      `eager JS is ${kb(bytes)} (${js.join(", ")}); budget ${kb(EAGER_BUDGET_BYTES)}. Something new is on the first paint.`,
    ).toBeLessThanOrEqual(EAGER_BUDGET_BYTES);
    expect(gz, `eager JS gzips to ${kb(gz)}; budget ${kb(EAGER_BUDGET_GZIP_BYTES)}`).toBeLessThanOrEqual(
      EAGER_BUDGET_GZIP_BYTES,
    );
  });

  it("no lazy-only chunk is preloaded", () => {
    const assets = firstPaintAssets();
    for (const [chunk, why] of MUST_BE_LAZY) {
      const hit = assets.find((f) => f.startsWith(`${chunk}-`));
      expect(hit, `${chunk} is on the first paint: ${why}`).toBeUndefined();
    }
  });

  it("the entry does not statically import a chunk that must be lazy", () => {
    // Preload links are what Vite EMITS for static imports; this reads the static imports
    // themselves, so a chunk reached through a second hop is caught too.
    const assets = readdirSync(join(DIST, "assets"));
    const entry = assets.find((f) => /^index-[A-Za-z0-9_-]+\.js$/.test(f) && statSync(join(DIST, "assets", f)).size > 50_000);
    expect(entry, "entry chunk").toBeTruthy();
    const seen = new Set<string>();
    const visit = (f: string) => {
      if (seen.has(f)) return;
      seen.add(f);
      const src = readFileSync(join(DIST, "assets", f), "utf8");
      for (const m of src.matchAll(/import[^;]*?from"\.\/([^"]+)"|import"\.\/([^"]+)"/g)) visit(m[1] ?? m[2]);
    };
    visit(entry!);
    for (const [chunk, why] of MUST_BE_LAZY) {
      const hit = [...seen].find((f) => f.startsWith(`${chunk}-`));
      expect(hit, `the entry reaches ${chunk} through static imports: ${why}`).toBeUndefined();
    }
  });
});
