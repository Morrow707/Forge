/** THE MARKETING SCREENSHOTS: THEIR REAL SIZES AND THEIR RESPONSIVE COPIES (2026-12-16).
 *
 * Width and height go on every <img> so the browser reserves the box before the file arrives;
 * without them each screenshot pushed the page down as it loaded, which is most of the 0.126
 * mobile CLS Lighthouse measured. The sizes are the PNGs' own (read from their headers; the test
 * beside this file re-reads them, so a replaced screenshot with new dimensions fails there).
 *
 * The 800w and 1600w WebP copies are written by scripts/make-responsive-marketing-images.py; the
 * full-width WebP is the existing one (scripts/optimize-marketing-images.mjs). */

import data from "./marketing-images.json";

export type MarketingImage = { width: number; height: number };

/** Keyed by the PNG's public path. */
export const MARKETING_IMAGES: Record<string, MarketingImage> = data.images;

/** The responsive widths written beside each screenshot. */
export const RESPONSIVE_WIDTHS: number[] = data.responsiveWidths;

/** The srcset for a screenshot's WebP copies: 800w, 1600w and the full-width file. */
export function webpSrcSet(pngPath: string): string {
  const base = pngPath.endsWith(".png") ? pngPath.slice(0, -".png".length) : pngPath;
  const full = MARKETING_IMAGES[pngPath]?.width;
  return [
    ...RESPONSIVE_WIDTHS.map((w) => `${base}-${w}.webp ${w}w`),
    ...(full ? [`${base}.webp ${full}w`] : []),
  ].join(", ");
}

/** The hero spans the page up to max-w-5xl (64rem); everything else sits in a two-column grid. */
export const HERO_SIZES = "(min-width: 1088px) 1024px, calc(100vw - 32px)";
export const FEATURE_SIZES = "(min-width: 768px) 560px, calc(100vw - 32px)";
