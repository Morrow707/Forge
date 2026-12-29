/**
 * Local contrast for a washed-out picture.
 *
 * WHY (2026-12-29, five bench sets filmed into a low sun): the picture was grey with glare, the
 * plate on the bar was a faint dark shape, and the plate reader saw no plate on three of the five
 * clips and a few scattered boxes on the other two. Stretching the contrast of each part of the
 * picture by its own brightness range (contrast-limited adaptive histogram equalisation, the
 * standard method) brings the plate back for the detector: on those five clips it was found on
 * 44, 12, 34, 40 and 52 of about 60 sampled frames against 34, 10, 20, 11 and 22 without.
 *
 * The picture is split into TILES x TILES squares. Each square gets its own brightness curve from
 * its own histogram, clipped so a flat area is not blown into noise, and each pixel takes a blend
 * of the four nearest squares' curves so no seams show. Colour is kept: every channel of a pixel
 * is scaled by the same amount its brightness moved.
 *
 * Pure: pixels in, pixels out. It changes what the detector is shown and nothing else.
 */

const RGBA = 4;
const LEVELS = 256;
const BYTE_MAX = 255;
const RED_WEIGHT = 0.299;
const GREEN_WEIGHT = 0.587;
const BLUE_WEIGHT = 0.114;
const HALF = 0.5;

/** Squares per side, and how far above the average a histogram bin may stand before it is clipped. */
export const LOCAL_CONTRAST_TILES = 8;
export const LOCAL_CONTRAST_CLIP = 3;

function tileCurve(luma: Uint8Array, width: number, x0: number, y0: number, x1: number, y1: number, clip: number): Uint8Array {
  const hist = new Float64Array(LEVELS);
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) hist[luma[y * width + x]] += 1;
  const count = Math.max(1, (x1 - x0) * (y1 - y0));
  const limit = Math.max(1, (clip * count) / LEVELS);
  let excess = 0;
  for (let i = 0; i < LEVELS; i += 1) {
    if (hist[i] > limit) {
      excess += hist[i] - limit;
      hist[i] = limit;
    }
  }
  const share = excess / LEVELS;
  const curve = new Uint8Array(LEVELS);
  let running = 0;
  for (let i = 0; i < LEVELS; i += 1) {
    running += hist[i] + share;
    curve[i] = Math.min(BYTE_MAX, Math.round((running / count) * BYTE_MAX));
  }
  return curve;
}

/**
 * The same picture with each part's contrast stretched. `rgba` is width x height canvas pixels.
 * A picture too small to split into squares is returned as it came.
 */
export function equalizeLocalContrast(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  tiles: number = LOCAL_CONTRAST_TILES,
  clip: number = LOCAL_CONTRAST_CLIP,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (width < tiles * 2 || height < tiles * 2) return out;
  const luma = new Uint8Array(width * height);
  for (let i = 0; i < luma.length; i += 1) {
    const p = i * RGBA;
    luma[i] = Math.round(RED_WEIGHT * rgba[p] + GREEN_WEIGHT * rgba[p + 1] + BLUE_WEIGHT * rgba[p + 2]);
  }
  const tileW = width / tiles;
  const tileH = height / tiles;
  const curves: Uint8Array[] = [];
  for (let ty = 0; ty < tiles; ty += 1) {
    for (let tx = 0; tx < tiles; tx += 1) {
      curves.push(tileCurve(luma, width, Math.floor(tx * tileW), Math.floor(ty * tileH), Math.floor((tx + 1) * tileW), Math.floor((ty + 1) * tileH), clip));
    }
  }
  const last = tiles - 1;
  for (let y = 0; y < height; y += 1) {
    const fy = Math.min(last, Math.max(0, (y + HALF) / tileH - HALF));
    const ty0 = Math.floor(fy);
    const ty1 = Math.min(last, ty0 + 1);
    const wy = fy - ty0;
    for (let x = 0; x < width; x += 1) {
      const fx = Math.min(last, Math.max(0, (x + HALF) / tileW - HALF));
      const tx0 = Math.floor(fx);
      const tx1 = Math.min(last, tx0 + 1);
      const wx = fx - tx0;
      const i = y * width + x;
      const l = luma[i];
      const top = curves[ty0 * tiles + tx0][l] * (1 - wx) + curves[ty0 * tiles + tx1][l] * wx;
      const bottom = curves[ty1 * tiles + tx0][l] * (1 - wx) + curves[ty1 * tiles + tx1][l] * wx;
      const target = top * (1 - wy) + bottom * wy;
      const gain = l > 0 ? target / l : 1;
      const p = i * RGBA;
      out[p] = rgba[p] * gain;
      out[p + 1] = rgba[p + 1] * gain;
      out[p + 2] = rgba[p + 2] * gain;
    }
  }
  return out;
}

/**
 * How washed out a picture is: the share of the brightness range its middle 90% of pixels use,
 * 0 (one flat grey) to 1 (black to white). Recorded with a take so a hazy clip can be told from
 * a clear one.
 */
export function brightnessSpread(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): number {
  const hist = new Float64Array(LEVELS);
  const count = width * height;
  for (let i = 0; i < count; i += 1) {
    const p = i * RGBA;
    hist[Math.round(RED_WEIGHT * rgba[p] + GREEN_WEIGHT * rgba[p + 1] + BLUE_WEIGHT * rgba[p + 2])] += 1;
  }
  const LOW = 0.05;
  const HIGH = 0.95;
  let running = 0;
  let lo = 0;
  let hi = BYTE_MAX;
  let loSet = false;
  for (let i = 0; i < LEVELS; i += 1) {
    running += hist[i];
    if (!loSet && running >= LOW * count) {
      lo = i;
      loSet = true;
    }
    if (running >= HIGH * count) {
      hi = i;
      break;
    }
  }
  return (hi - lo) / BYTE_MAX;
}
