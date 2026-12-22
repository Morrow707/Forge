/**
 * HOW BIG THE HELD OBJECT WAS BOXED ON A TAKE.
 *
 * 2026-12-21. A dumbbell is not a plate: nobody knows its size ahead of time, so it has never
 * voted in a take's scale. But it is the same dumbbell on every set, and it sits in the hands,
 * at the hands' own distance from the lens. On the five dumbbell presses of 2026-12-18 the
 * detector's box around the dumbbell (read off the saved clips), turned into centimetres at the
 * scale the OVR requires, came to 14.2 / 15.7 / 15.8 / 15.7 / 14.9cm: the same object within 4%,
 * on takes whose range read 8.4 / 7.0 / -5.8 / 3.1 / 10.6% off. Used as a ruler with its size
 * taken from the other four sets, those five read 9.3 / -3.5 / -4.3 / -3.5 / 3.0% (4.7% on
 * average against 7.0%).
 *
 * That was the detector run on the clips. This records the PHONE'S own box on every take, so the
 * same sum can be done with the instrument that would vote: the box's long and short edge in
 * picture pixels and, at the take's scale, in metres. It records and votes in nothing.
 */
import type { HeldObjectLearnedReading } from "@shared/held-object-memory";

export type BoxOnFrame = { width: number; height: number; confidence: number; frameWidth: number; frameHeight: number; held?: boolean };

export type HeldObjectSize = {
  /** The detector class the tracker asked for on this take. */
  label: string | null;
  /** Frames with a box the detector was at least this sure of. */
  confidenceAtLeast: number;
  frames: number;
  /** Median long and short edge of the box, picture pixels. */
  longEdgePx: number;
  shortEdgePx: number;
  /** How much the long edge wandered across the take: median absolute deviation over the median. */
  longEdgeSpread: number;
  /** The long edge at this take's scale, metres. Null when the take had no scale. */
  longEdgeAtTakeScaleM: number | null;
  /** The weight on the object this take, so the server can file the reading under the right object. */
  loadKg?: number | null;
  /** What the camera's memory of this object says (shared/held-object-memory.ts). Recorded; votes in nothing. */
  learned?: HeldObjectLearnedReading | null;
};

/** A box the detector was this sure of counts. */
export const HELD_OBJECT_MIN_CONFIDENCE = 0.5;
/** Fewer frames than this and there is no size to speak of. */
export const HELD_OBJECT_MIN_FRAMES = 10;

const HALF = 0.5;
const PX_PLACES = 10;
const PLACES = 1000;
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length * HALF)];
};

export function heldObjectSize(boxes: BoxOnFrame[], label: string | null, scaleMetresPerPixel: number | null): HeldObjectSize | null {
  const sure = boxes.filter((b) => !b.held && b.confidence >= HELD_OBJECT_MIN_CONFIDENCE && b.frameWidth > 0 && b.frameHeight > 0);
  if (sure.length < HELD_OBJECT_MIN_FRAMES) return null;
  const edges = sure.map((b) => {
    const w = b.width * b.frameWidth;
    const h = b.height * b.frameHeight;
    return { long: Math.max(w, h), short: Math.min(w, h) };
  });
  const long = median(edges.map((e) => e.long));
  const spread = long > 0 ? median(edges.map((e) => Math.abs(e.long - long))) / long : 0;
  const usable = scaleMetresPerPixel != null && scaleMetresPerPixel > 0;
  return {
    label,
    confidenceAtLeast: HELD_OBJECT_MIN_CONFIDENCE,
    frames: sure.length,
    longEdgePx: Math.round(long * PX_PLACES) / PX_PLACES,
    shortEdgePx: Math.round(median(edges.map((e) => e.short)) * PX_PLACES) / PX_PLACES,
    longEdgeSpread: Math.round(spread * PLACES) / PLACES,
    longEdgeAtTakeScaleM: usable ? Math.round(long * (scaleMetresPerPixel as number) * PLACES * PX_PLACES) / (PLACES * PX_PLACES) : null,
  };
}
