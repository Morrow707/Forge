// WHERE A POINT IS, FOR THE REVIEW EDITOR AND PLAYER (2026-12-22). Pure: no DOM, no React.
//
// A mark is stored in the CLIP's own coordinates (0..1 across the picture as it was filmed), so
// it stays on the thing it was drawn on when the clip is flipped, turned or zoomed. The picture
// on screen is the clip flipped (if asked), then turned by quarter turns. Zoom and pan move the
// whole stage on screen and are handled by the stage's own box, so the two functions here only
// ever deal with flip and turn.
import type { ReviewEvent, ReviewEventPayload, ReviewView } from "@shared/video-review";

export type Pt = { x: number; y: number };
export type Orientation = Pick<ReviewView, "flip" | "rotate">;

export const NO_TURN: Orientation = { flip: false, rotate: 0 };

/** A clip point as it appears in the shown picture (both 0..1). */
export function clipToDisplay(p: Pt, o: Orientation = NO_TURN): Pt {
  const x = o.flip ? 1 - p.x : p.x;
  const y = p.y;
  switch (o.rotate) {
    case 90:
      return { x: 1 - y, y: x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: y, y: 1 - x };
    default:
      return { x, y };
  }
}

/** The exact inverse of clipToDisplay. */
export function displayToClip(p: Pt, o: Orientation = NO_TURN): Pt {
  let x: number;
  let y: number;
  switch (o.rotate) {
    case 90:
      x = p.y;
      y = 1 - p.x;
      break;
    case 180:
      x = 1 - p.x;
      y = 1 - p.y;
      break;
    case 270:
      x = 1 - p.y;
      y = p.x;
      break;
    default:
      x = p.x;
      y = p.y;
  }
  return { x: o.flip ? 1 - x : x, y };
}

/** Width over height of the SHOWN picture, from the clip's own. A quarter turn swaps them. */
export function displayAspect(clipAspect: number, o: Orientation = NO_TURN): number {
  return o.rotate === 90 || o.rotate === 270 ? 1 / clipAspect : clipAspect;
}

/**
 * Pan that keeps the picture covering its frame. `pan` is in shares of the frame; at zoom z the
 * picture is z frames wide, so it can slide (z - 1) / 2 either way before an edge shows.
 */
export function clampPan(pan: number, zoom: number): number {
  const limit = Math.max(0, (zoom - 1) / 2);
  const held = Math.min(limit, Math.max(-limit, pan));
  return held === 0 ? 0 : held;
}

/** Zooming about a point on screen (shares of the frame, 0..1): the point under the pointer stays put. */
export function zoomAbout(view: { zoom: number; panX: number; panY: number }, nextZoom: number, at: Pt) {
  const z = Math.min(8, Math.max(1, nextZoom));
  // A frame point f shows content point c where f = 0.5 + pan + (c - 0.5) * zoom.
  const cx = 0.5 + (at.x - 0.5 - view.panX) / view.zoom;
  const cy = 0.5 + (at.y - 0.5 - view.panY) / view.zoom;
  return {
    zoom: z,
    panX: clampPan(at.x - 0.5 - (cx - 0.5) * z, z),
    panY: clampPan(at.y - 0.5 - (cy - 0.5) * z, z),
  };
}

// --- distances and angles ---------------------------------------------------------------
//
// Normalised coordinates are stretched: on a portrait clip one unit of x is far fewer pixels
// than one unit of y. Every length and angle here is taken in the clip's real proportions
// (`aspect` = the clip's width over its height), with the clip's HEIGHT as the unit of length.

export function clipDistance(a: Pt, b: Pt, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/** The angle at `vertex` between the lines to `a` and `b`, in degrees, 0 to 180. */
export function angleDegrees(vertex: Pt, a: Pt, b: Pt, aspect: number): number {
  const ax = (a.x - vertex.x) * aspect;
  const ay = a.y - vertex.y;
  const bx = (b.x - vertex.x) * aspect;
  const by = b.y - vertex.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la === 0 || lb === 0) return 0;
  const cos = Math.min(1, Math.max(-1, (ax * bx + ay * by) / (la * lb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Centimetres per unit of clip height, from a line the coach drew over a known length. */
export function cmPerUnit(calibration: { from: Pt; to: Pt; cm: number }, aspect: number): number | null {
  const d = clipDistance(calibration.from, calibration.to, aspect);
  return d > 1e-6 ? calibration.cm / d : null;
}

export function measuredCm(from: Pt, to: Pt, scale: number, aspect: number): number {
  return clipDistance(from, to, aspect) * scale;
}

/** The newest calibration on `side`, the one a new measurement reads. */
export function latestCalibration(events: ReviewEvent[], side: "left" | "right") {
  let found: { from: Pt; to: Pt; cm: number } | null = null;
  for (const e of events) {
    if (e.payload.kind === "calibration" && (e.side === side || e.side === "both")) found = e.payload;
  }
  return found;
}

export const CM_PER_INCH = 2.54;

/** A stored length in the reader's unit. One decimal; inches for a pounds lifter. */
export function formatLength(cm: number, unit: "in" | "cm"): string {
  const value = unit === "in" ? cm / CM_PER_INCH : cm;
  return `${(Math.round(value * 10) / 10).toFixed(1)} ${unit}`;
}

/** What the coach typed, as centimetres. Null when it is not a positive number. */
export function typedLengthToCm(text: string, unit: "in" | "cm"): number | null {
  const value = Number(text.trim().replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return null;
  return unit === "in" ? value * CM_PER_INCH : value;
}

// --- picking and moving a mark ----------------------------------------------------------

function distanceToSegment(p: Pt, a: Pt, b: Pt, aspect: number): number {
  const px = (p.x - a.x) * aspect;
  const py = p.y - a.y;
  const bx = (b.x - a.x) * aspect;
  const by = b.y - a.y;
  const len2 = bx * bx + by * by;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (px * bx + py * by) / len2));
  return Math.hypot(px - bx * t, py - by * t);
}

/** How far a clip point is from a mark, in clip heights. Infinity for a mark that cannot be picked. */
export function distanceToMark(payload: ReviewEventPayload, p: Pt, aspect: number): number {
  switch (payload.kind) {
    case "stroke": {
      let best = Infinity;
      for (let i = 1; i < payload.points.length; i++) {
        best = Math.min(best, distanceToSegment(p, payload.points[i - 1], payload.points[i], aspect));
      }
      return best;
    }
    case "arrow":
    case "line":
    case "ruler":
    case "measure":
    case "calibration":
      return distanceToSegment(p, payload.from, payload.to, aspect);
    case "box": {
      const a = payload.from;
      const b = payload.to;
      const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
      let best = Infinity;
      for (let i = 0; i < 4; i++) best = Math.min(best, distanceToSegment(p, corners[i], corners[(i + 1) % 4], aspect));
      return best;
    }
    case "circle": {
      // The radius is a share of the clip's smaller edge (review-draw.ts), in clip heights here.
      const r = payload.radius * Math.min(aspect, 1);
      const d = clipDistance(p, payload.center, aspect);
      // Inside counts as on it: a circle round a knee is picked by tapping the knee.
      return d <= r ? 0 : d - r;
    }
    case "text":
      // A label is drawn down and to the right of its anchor.
      return p.x >= payload.at.x - 0.01 && p.y >= payload.at.y - 0.01 && p.y <= payload.at.y + 0.07 && p.x <= payload.at.x + 0.4
        ? 0
        : clipDistance(p, payload.at, aspect);
    case "angle":
      return Math.min(
        distanceToSegment(p, payload.vertex, payload.a, aspect),
        distanceToSegment(p, payload.vertex, payload.b, aspect),
      );
    case "guide":
      if (payload.joint != null) return Infinity;
      return payload.orientation === "vertical" ? Math.abs(p.x - payload.at) * aspect : Math.abs(p.y - payload.at);
    default:
      return Infinity;
  }
}

/** How close a click has to be, in clip heights. A finger is less exact than a mouse. */
export const PICK_RADIUS_MOUSE = 0.02;
export const PICK_RADIUS_TOUCH = 0.045;

/**
 * The mark under a point: the nearest of `candidates` within reach, the LATEST one on a tie, since
 * later marks are painted on top. Returns its index in `candidates`, or -1.
 */
export function pickMark(candidates: ReviewEvent[], p: Pt, aspect: number, reach = PICK_RADIUS_MOUSE): number {
  let best = -1;
  let bestDistance = Infinity;
  candidates.forEach((e, i) => {
    const d = distanceToMark(e.payload, p, aspect);
    if (d <= reach && d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

const shift = (p: Pt, dx: number, dy: number): Pt => ({ x: p.x + dx, y: p.y + dy });

/** A mark moved by (dx, dy) in clip coordinates. A mark with no place of its own comes back as it was. */
export function movedPayload(payload: ReviewEventPayload, dx: number, dy: number): ReviewEventPayload {
  switch (payload.kind) {
    case "stroke":
      return { ...payload, points: payload.points.map((q) => shift(q, dx, dy)) };
    case "arrow":
    case "line":
    case "ruler":
    case "box":
    case "measure":
    case "calibration":
      return { ...payload, from: shift(payload.from, dx, dy), to: shift(payload.to, dx, dy) };
    case "circle":
      return { ...payload, center: shift(payload.center, dx, dy) };
    case "text":
      return { ...payload, at: shift(payload.at, dx, dy) };
    case "angle":
      return { ...payload, vertex: shift(payload.vertex, dx, dy), a: shift(payload.a, dx, dy), b: shift(payload.b, dx, dy) };
    case "guide":
      if (payload.joint != null) return payload;
      return { ...payload, at: payload.at + (payload.orientation === "vertical" ? dx : dy) };
    default:
      return payload;
  }
}

// --- joints -----------------------------------------------------------------------------

/** The joints an angle can follow, as MediaPipe numbers them: [far end, joint, far end]. */
export const JOINT_ANGLES: { name: string; joints: [number, number, number] }[] = [
  { name: "left elbow", joints: [11, 13, 15] },
  { name: "right elbow", joints: [12, 14, 16] },
  { name: "left shoulder", joints: [13, 11, 23] },
  { name: "right shoulder", joints: [14, 12, 24] },
  { name: "left hip", joints: [11, 23, 25] },
  { name: "right hip", joints: [12, 24, 26] },
  { name: "left knee", joints: [23, 25, 27] },
  { name: "right knee", joints: [24, 26, 28] },
  { name: "left ankle", joints: [25, 27, 31] },
  { name: "right ankle", joints: [26, 28, 32] },
];

type Seen = { x: number; y: number; visibility?: number };

/** The joint angle whose middle joint is nearest a point, within reach. Null when none is. */
export function nearestJointAngle(landmarks: Seen[] | null | undefined, p: Pt, aspect: number, reach = 0.08) {
  if (!landmarks) return null;
  let best: (typeof JOINT_ANGLES)[number] | null = null;
  let bestDistance = reach;
  for (const candidate of JOINT_ANGLES) {
    const lm = landmarks[candidate.joints[1]];
    if (!lm || (lm.visibility ?? 1) < 0.3) continue;
    const d = clipDistance(p, lm, aspect);
    if (d <= bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/** Any landmark nearest a point, for a guide that follows a joint. -1 when none is within reach. */
export function nearestLandmark(landmarks: Seen[] | null | undefined, p: Pt, aspect: number, reach = 0.06): number {
  if (!landmarks) return -1;
  let best = -1;
  let bestDistance = reach;
  landmarks.forEach((lm, i) => {
    if (!lm || (lm.visibility ?? 1) < 0.3) return;
    const d = clipDistance(p, lm, aspect);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}
