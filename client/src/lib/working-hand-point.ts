/**
 * ON A ONE-ARM LIFT THE WORKING WRIST PLACES THE POINT. THE MOTION TRACKER FILLS, IT DOES NOT PULL.
 *
 * Round thirty-six, 2026-12-08. Every hand point was a confidence-weighted AVERAGE of two
 * positions: the wrist joint, and the motion tracker's point beside it (AvImplementTracker), which
 * sat a median 85-130 pixels from the wrist on the six most recent row takes. Averaging two
 * different places, with weights that change every frame, slides the point between them. On the
 * Single-Arm Dumbbell Row that cost about a quarter of the travel: the stored trace moved 0.76-0.85
 * of what the working wrist itself moved on every row take that had the motion point, and 1.04 on
 * the one take that did not (12-08 set 4, right arm, 1 motion frame of 289). Rulers were then
 * judged against a travel that was a quarter short, which is why every ruler on the row read
 * about 25% low for a month with no cause found.
 *
 * The rule, for a lift whose point is one working hand (shared/unilateral-sides.ts):
 *   - the wrist was seen: the point IS the wrist. The motion point teaches its offset from the
 *     wrist and moves nothing.
 *   - the wrist was not seen: the motion point stands in THROUGH that learned offset, once the
 *     offset has held steady (the equipment's own rule, equipment-bar-point.ts). Until then the
 *     frame has no point, which the gap handling already covers.
 *
 * Nothing is switched off (Rule #3): the motion tracker still runs on every frame, is still
 * recorded, still corroborates confidence, and fills the frames the wrist missed. Two-handed lifts
 * are untouched: a squat's trace already moves 0.97-1.02 of its wrists, and a bench's weak wrists
 * are a different problem with a different witness (the plate).
 */

export type HandPoint = { x: number; y: number; confidence: number };

/** Frames with both the wrist and the motion point before the offset may be used. */
export const MIN_IMPLEMENT_OFFSET_FRAMES = 15;
/** How far the offset may wander (median absolute deviation, along the lift) as a share of the
 *  yardstick before the motion point is judged to be on something other than the hand. The
 *  equipment's own quarter, for the same reason. */
export const MAX_IMPLEMENT_OFFSET_SPREAD = 0.25;
/** A filled point is not a measured one. */
export const IMPLEMENT_FILL_CONFIDENCE_FACTOR = 0.8;

const HALF = 0.5;
/** Shoulder breadth as a share of standing height (pose-tracking.ts's biacromial fraction). */
const SHOULDER_BREADTH_OF_STATURE = 0.23;
const METRES_PER_INCH = 0.0254;

/** The yardstick the offset's steadiness is judged by: the athlete's shoulder breadth from their
 *  height, in metres (the points' own unit). Null with no height on file: the motion point then
 *  never fills, and the frame has no point. */
export function oneArmYardstickMetres(heightIn: number | null | undefined): number | null {
  return heightIn != null && heightIn > 0 ? SHOULDER_BREADTH_OF_STATURE * heightIn * METRES_PER_INCH : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * HALF)];
}

export class ImplementOffsetLearner {
  private readonly dx: number[] = [];
  private readonly dy: number[] = [];

  observe(implement: { x: number; y: number }, wrist: { x: number; y: number }): void {
    this.dx.push(wrist.x - implement.x);
    this.dy.push(wrist.y - implement.y);
  }

  get frames(): number {
    return this.dy.length;
  }

  /** The offset's wander along the lift as a share of the yardstick; null with nothing to judge by. */
  spread(yardstickUnits: number | null): number | null {
    if (this.dy.length === 0 || yardstickUnits == null || !(yardstickUnits > 0)) return null;
    const m = median(this.dy);
    return median(this.dy.map((v) => Math.abs(v - m))) / yardstickUnits;
  }

  ready(yardstickUnits: number | null): boolean {
    if (this.dy.length < MIN_IMPLEMENT_OFFSET_FRAMES) return false;
    const s = this.spread(yardstickUnits);
    return s != null && s <= MAX_IMPLEMENT_OFFSET_SPREAD;
  }

  fill(implement: HandPoint, yardstickUnits: number | null): HandPoint | null {
    if (!this.ready(yardstickUnits)) return null;
    return {
      x: implement.x + median(this.dx),
      y: implement.y + median(this.dy),
      confidence: implement.confidence * IMPLEMENT_FILL_CONFIDENCE_FACTOR,
    };
  }
}

export type WorkingHandChoice = { point: HandPoint | null; from: "wrist" | "implement_offset" | "none" };

/**
 * The working hand's point this frame. `wristConfidence` of 0 means the wrist was not seen. The
 * confidence keeps the blend's own arithmetic (the two confidences over two), so every gate that
 * reads a point's confidence sees what it saw before; only the POSITION stops being an average.
 */
export function workingHandPoint(input: {
  wrist: { x: number; y: number };
  wristConfidence: number;
  implement: HandPoint | null;
  learner: ImplementOffsetLearner;
  yardstickUnits: number | null;
}): WorkingHandChoice {
  const { wrist, wristConfidence, implement, learner, yardstickUnits } = input;
  if (wristConfidence > 0) {
    if (implement) learner.observe(implement, wrist);
    return {
      point: { x: wrist.x, y: wrist.y, confidence: (wristConfidence + (implement ? implement.confidence : 0)) * HALF },
      from: "wrist",
    };
  }
  if (!implement) return { point: null, from: "none" };
  const filled = learner.fill(implement, yardstickUnits);
  return filled
    ? { point: { ...filled, confidence: filled.confidence * HALF }, from: "implement_offset" }
    : { point: null, from: "none" };
}
