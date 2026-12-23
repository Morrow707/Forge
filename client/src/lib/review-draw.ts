import type { ReviewEvent, ReviewEventPayload } from "@shared/video-review";
import type { PoseFrame } from "@/lib/pose-tracking";
import { angleDegrees, clipToDisplay, formatLength, NO_TURN, type Orientation } from "@/lib/review-geometry";

/**
 * Painting a review's drawings onto a canvas.
 *
 * Separate from the components for the same reason `visibleAt` is: the coach's editor and the
 * athlete's read-only player must produce identical pictures, and two copies of "how an arrow is
 * drawn" drift the moment one of them is touched. The editor decides WHAT is on screen (through
 * visibleAt) and this decides how it looks; neither knows anything about React.
 *
 * COORDINATES ARE NORMALISED (0..1) against the video's own box, never pixels. A review drawn on
 * a phone in portrait is replayed on a laptop in a 16:9 panel, and a pixel would land somewhere
 * else entirely -- usually somewhere plausible, which is worse than somewhere obviously wrong.
 * Every function here takes the canvas box and converts on the way out.
 */

/**
 * The canvas a review is painted on. `width`/`height` are the SHOWN picture's box. The optional
 * fields are the 2026-12-22 view: `flip`/`rotate` say how the clip is turned on screen (marks are
 * stored in the clip's own coordinates and mapped here, so writing stays the right way round on a
 * flipped or turned clip), and `unit` is the reader's unit for a measured length.
 */
export type Box = { width: number; height: number; flip?: boolean; rotate?: 0 | 90 | 180 | 270; unit?: "in" | "cm" };

const turnOf = (box: Box): Orientation => (box.flip || box.rotate ? { flip: !!box.flip, rotate: box.rotate ?? 0 } : NO_TURN);

const px = (p: { x: number; y: number }, box: Box) => {
  const d = box.flip || box.rotate ? clipToDisplay(p, turnOf(box)) : p;
  return { x: d.x * box.width, y: d.y * box.height };
};

/** The clip's own width over height, from the shown box and how it is turned. */
function clipAspect(box: Box): number {
  const shown = box.height > 0 ? box.width / box.height : 1;
  return box.rotate === 90 || box.rotate === 270 ? 1 / shown : shown;
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, box: Box, color: string) {
  const size = Math.max(11, Math.min(box.width, box.height) * 0.04);
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = "top";
  const metrics = ctx.measureText(text);
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x - 3, y - 2, metrics.width + 6, size + 4);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** Line width that looks the same on a phone and a desktop: a fraction of the smaller edge
 * rather than a constant, so a 2px stroke does not become a hairline on a big canvas. */
function strokeWidth(box: Box, scale = 1): number {
  return Math.max(1.5, Math.min(box.width, box.height) * 0.005 * scale);
}

function arrowHead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  size: number,
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(angle - Math.PI / 6), to.y - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(to.x - size * Math.cos(angle + Math.PI / 6), to.y - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

/**
 * One event, painted.
 *
 * `frame` is the skeleton at the current moment, and it is what makes a guide FOLLOW a joint
 * rather than sit where it was dropped. That is the tool lifters reach for most: a plumb line
 * from the bar, a floor line, a hip-height line -- useful precisely because it tracks the body
 * through the rep instead of marking one instant of it. With no frame (a clip with no saved
 * skeleton) a joint-snapped guide falls back to its static position rather than disappearing.
 */
export function drawEvent(
  ctx: CanvasRenderingContext2D,
  event: ReviewEvent,
  box: Box,
  frame?: PoseFrame | null,
): void {
  const p = event.payload;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "color" in p ? p.color : "#ffffff";
  ctx.fillStyle = "color" in p ? p.color : "#ffffff";
  ctx.lineWidth = strokeWidth(box);

  switch (p.kind) {
    case "stroke": {
      if (p.points.length < 2) break;
      ctx.lineWidth = strokeWidth(box, p.width ?? 1);
      ctx.beginPath();
      const first = px(p.points[0], box);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < p.points.length; i++) {
        const q = px(p.points[i], box);
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      break;
    }
    case "line": {
      const a = px(p.from, box);
      const b = px(p.to, box);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      break;
    }
    case "arrow": {
      const a = px(p.from, box);
      const b = px(p.to, box);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      arrowHead(ctx, a, b, strokeWidth(box) * 5);
      break;
    }
    case "circle": {
      const c = px(p.center, box);
      // Radius is normalised against the SMALLER edge so a circle stays a circle rather than
      // becoming an ellipse when the panel is not square.
      const r = p.radius * Math.min(box.width, box.height);
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "box": {
      const a = px(p.from, box);
      const b = px(p.to, box);
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      break;
    }
    case "text": {
      const at = px(p.at, box);
      const size = Math.max(12, Math.min(box.width, box.height) * 0.045);
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.textBaseline = "top";
      // Drawn over footage that may be any colour, so the label carries its own backing rather
      // than relying on the frame behind it being dark.
      const metrics = ctx.measureText(p.text);
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(at.x - 4, at.y - 3, metrics.width + 8, size + 6);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, at.x, at.y);
      break;
    }
    case "cue": {
      // A cue is the coach's own words, so it is anchored rather than placed: bottom-centre,
      // full width, the way a caption sits. A tapped cue has no pointer position to place it
      // at, and asking the coach to aim one would defeat the point of a one-tap library.
      const size = Math.max(13, Math.min(box.width, box.height) * 0.05);
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.textBaseline = "bottom";
      ctx.textAlign = "center";
      const metrics = ctx.measureText(p.text);
      const cx = box.width / 2;
      const baseline = box.height - size * 0.9;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(cx - metrics.width / 2 - 8, baseline - size - 4, metrics.width + 16, size + 10);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, cx, baseline);
      // Restored: every other case draws left-aligned and this one runs in the same context.
      ctx.textAlign = "left";
      break;
    }
    case "angle": {
      const v = px(p.vertex, box);
      const a = px(p.a, box);
      const b = px(p.b, box);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(v.x, v.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const size = Math.max(11, Math.min(box.width, box.height) * 0.04);
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(`${Math.round(p.degrees)}°`, v.x + 6, v.y + 6);
      break;
    }
    case "ruler": {
      const a = px(p.from, box);
      const b = px(p.to, box);
      ctx.setLineDash([strokeWidth(box) * 3, strokeWidth(box) * 2]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (p.label) {
        const size = Math.max(11, Math.min(box.width, box.height) * 0.04);
        ctx.font = `600 ${size}px system-ui, sans-serif`;
        ctx.textBaseline = "bottom";
        ctx.fillText(p.label, (a.x + b.x) / 2 + 6, (a.y + b.y) / 2 - 4);
      }
      break;
    }
    case "guide": {
      // The joint the guide is pinned to, if any -- this is what makes it follow the lift.
      let at = p.at;
      if (p.joint != null && frame) {
        const lm = frame.landmarks?.[p.joint];
        if (lm) at = p.orientation === "vertical" ? lm.x : lm.y;
      }
      ctx.setLineDash([strokeWidth(box) * 4, strokeWidth(box) * 3]);
      ctx.beginPath();
      // Two clip points mapped to the screen, so a plumb line on a clip turned a quarter turn is
      // still a line through the same part of the picture.
      const g0 = px(p.orientation === "vertical" ? { x: at, y: 0 } : { x: 0, y: at }, box);
      const g1 = px(p.orientation === "vertical" ? { x: at, y: 1 } : { x: 1, y: at }, box);
      ctx.moveTo(g0.x, g0.y);
      ctx.lineTo(g1.x, g1.y);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case "measure":
    case "calibration": {
      const a = px(p.from, box);
      const b = px(p.to, box);
      if (p.kind === "calibration") ctx.setLineDash([strokeWidth(box) * 3, strokeWidth(box) * 2]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      // End ticks, so the two points measured between are plain.
      for (const end of [a, b]) {
        ctx.beginPath();
        ctx.arc(end.x, end.y, strokeWidth(box) * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      label(ctx, formatLength(p.cm, box.unit ?? "in"), (a.x + b.x) / 2 + 6, (a.y + b.y) / 2 + 4, box, p.color);
      break;
    }
    case "stopwatch": {
      const text = `${p.label ? `${p.label} ` : ""}${p.seconds.toFixed(2)} s`;
      label(ctx, text, 8, box.height * 0.12, box, p.color);
      break;
    }
    case "trackedAngle": {
      // Follows three joints of the skeleton at this moment. With no skeleton frame there is
      // nothing to follow, and nothing is drawn.
      const lm = frame?.landmarks;
      const [ia, iv, ib] = p.joints;
      const A = lm?.[ia];
      const V = lm?.[iv];
      const B = lm?.[ib];
      if (!A || !V || !B) break;
      const a = px(A, box);
      const v = px(V, box);
      const b = px(B, box);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(v.x, v.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      label(ctx, `${Math.round(angleDegrees(V, A, B, clipAspect(box)))}°`, v.x + 8, v.y + 8, box, p.color);
      break;
    }
    case "barPath":
      // Painted by the component, which owns the stored bar-path trace it needs. Listed
      // explicitly so a new kind cannot fall through this switch unnoticed.
      break;
    default:
      break;
  }
  ctx.restore();
}

/** Paints a whole frame's worth of drawings, in event order so later marks sit on top. */
export function drawEvents(
  ctx: CanvasRenderingContext2D,
  events: ReviewEvent[],
  box: Box,
  frame?: PoseFrame | null,
): void {
  for (const e of events) drawEvent(ctx, e, box, frame);
}

/** Which kinds this module actually paints. Exported so a test can hold it against the shared
 * kind list and fail when a tool ships that the renderer cannot draw -- the failure otherwise is
 * a drawing that saves correctly, replays as nothing, and looks like a data bug. */
export const PAINTED_KINDS: ReviewEventPayload["kind"][] = [
  "stroke",
  "line",
  "arrow",
  "circle",
  "box",
  "text",
  "angle",
  "ruler",
  "guide",
  "cue",
  "measure",
  "calibration",
  "stopwatch",
  "trackedAngle",
];

/** The grid, drawn under the marks. Thirds, or a fine grid of twelfths with the thirds heavier.
 * It is drawn on the SHOWN picture, so its lines are level and plumb on screen whatever way the
 * clip is turned. */
export function drawGrid(ctx: CanvasRenderingContext2D, box: Box, grid: "off" | "thirds" | "fine"): void {
  if (grid === "off") return;
  const steps = grid === "fine" ? 12 : 3;
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  for (let i = 1; i < steps; i++) {
    const heavy = grid === "thirds" || i % 4 === 0;
    ctx.lineWidth = heavy ? 1.25 : 0.6;
    ctx.globalAlpha = heavy ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo((box.width * i) / steps, 0);
    ctx.lineTo((box.width * i) / steps, box.height);
    ctx.moveTo(0, (box.height * i) / steps);
    ctx.lineTo(box.width, (box.height * i) / steps);
    ctx.stroke();
  }
  ctx.restore();
}

/** A dashed white outline of one mark, drawn over it, so the coach can see which one is picked. */
export function drawSelection(ctx: CanvasRenderingContext2D, event: ReviewEvent, box: Box, frame?: PoseFrame | null): void {
  ctx.save();
  ctx.globalAlpha = 0.9;
  const halo: ReviewEvent = { ...event, payload: { ...event.payload, ...("color" in event.payload ? { color: "#ffffff" } : {}) } as ReviewEventPayload };
  ctx.shadowColor = "#000000";
  ctx.shadowBlur = 6;
  drawEvent(ctx, halo, box, frame);
  ctx.restore();
}
