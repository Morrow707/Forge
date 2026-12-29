/**
 * HOW HAZY A PICTURE IS, MEASURED AND RECORDED (2026-12-29).
 *
 * Five bench sets were filmed into low sun through an open door. Stray light inside the lens lays
 * an even grey over the whole picture. The detector of that day lost the plate in it; the one
 * retrained on those clips does not (client/public/models/README-plate-reader.md), so nothing is
 * done to the picture. What stays is the measure, written into every take's record
 * (`recording.plateReader.hazeLevel`), so a take filmed into the light can be told from a clear
 * one in the export without watching it.
 *
 * Haze has a signature a clear picture does not: in a clear picture almost every small patch
 * holds something dark in at least one colour (a shadow, a saturated colour), so the smallest
 * colour value in the patch is near zero. Haze lifts that floor everywhere (the dark channel of
 * He, Sun and Tang, 2009). `hazeLevel` is the middle patch's floor as a share of the brightest
 * light in the picture. As the plate reader measures it (the whole picture at 180 wide, the
 * middle of three moments): 0.22 to 0.28 on the ten clear bench clips of 12-18 and 12-22, 0.32 to
 * 0.35 on the five of 12-29.
 *
 * TRIED AND TAKEN OUT THE SAME DAY: subtracting the haze from the copy the detector reads. With
 * the detector of that day it found the plate on two of the five clips and not on the other three;
 * with the retrained detector it made the one clip it was scored on worse (5 reps of 8 against 7).
 *
 * Pure: pixels in, a number out.
 */

const RGBA = 4;
const CHANNELS = 3;
const BYTE_MAX = 255;
const LEVELS = 256;
const HALF = 2;
/** The patch a floor is taken over, as a share of the picture's shorter side (15px of 720). */
const PATCH_SHARE = 0.021;
/** The brightest light in the picture: this percentile of every colour value. */
const AIRLIGHT_PERCENTILE = 0.995;
const MEDIAN = 0.5;
const MIN_RADIUS = 1;

const radiusFor = (share: number, width: number, height: number) => Math.max(MIN_RADIUS, Math.round((share * Math.min(width, height)) / HALF));
const offsets = (radius: number) => Array.from({ length: radius * HALF + 1 }, (_, k) => k - radius);
const clampIndex = (v: number, size: number) => Math.min(size - 1, Math.max(0, v));

/** One pass along rows then one along columns, each pixel folding its window with `fold` from
 *  `start`. No array is made per pixel. */
function separable(values: Float32Array, width: number, height: number, radius: number, fold: (acc: number, v: number) => number, start: number, finish: (acc: number, count: number) => number): Float32Array {
  const window = offsets(radius);
  const count = window.length;
  const rows = values.map((_, i) => {
    const x = i % width;
    const row = i - x;
    return finish(window.reduce((acc, d) => fold(acc, values[row + clampIndex(x + d, width)]), start), count);
  });
  return rows.map((_, i) => {
    const x = i % width;
    const y = (i - x) / width;
    return finish(window.reduce((acc, d) => fold(acc, rows[clampIndex(y + d, height) * width + x]), start), count);
  });
}

const lower = (a: number, b: number) => (b < a ? b : a);
const asIs = (acc: number) => acc;
const smallestOver = (values: Float32Array, width: number, height: number, radius: number) => separable(values, width, height, radius, lower, Number.POSITIVE_INFINITY, asIs);

/** The value below which `share` of the counted values fall, from a 256-bin count. */
function percentileOf(counts: number[], share: number): number {
  const total = counts.reduce((a, b) => a + b, 0);
  const running = counts.reduce<number[]>((sums, n) => [...sums, (sums[sums.length - 1] ?? 0) + n], []);
  const level = running.findIndex((sum) => sum >= share * total);
  return (level < 0 ? BYTE_MAX : level) / BYTE_MAX;
}

function countLevels(values: ArrayLike<number>, stride: number, channels: number, scale: number): number[] {
  const counts = new Array<number>(LEVELS).fill(0);
  Array.prototype.forEach.call(values, (v: number, i: number) => {
    if (i % stride < channels) counts[Math.min(BYTE_MAX, Math.max(0, Math.round(v * scale)))] += 1;
  });
  return counts;
}

/** Each pixel's smallest colour value over its patch, 0 to 1. */
export function darkChannel(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const lowest = new Float32Array(width * height).map((_, i) => Math.min(rgba[i * RGBA], rgba[i * RGBA + 1], rgba[i * RGBA + HALF]) / BYTE_MAX);
  return smallestOver(lowest, width, height, radiusFor(PATCH_SHARE, width, height));
}

/** The brightest light in the picture, 0 to 1. */
export function airlight(rgba: Uint8ClampedArray | Uint8Array): number {
  return percentileOf(countLevels(rgba, RGBA, CHANNELS, 1), AIRLIGHT_PERCENTILE);
}

/** How hazy a picture is: the middle patch's floor over the brightest light. 0 is none. */
export function hazeLevel(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): number {
  const light = airlight(rgba);
  if (!(light > 0)) return 0;
  const dark = darkChannel(rgba, width, height);
  return percentileOf(countLevels(dark, 1, 1, BYTE_MAX), MEDIAN) / light;
}
