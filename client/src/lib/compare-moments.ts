/**
 * TWO THINGS THE COMPARE SCREEN READS OFF A CLIP'S SKELETON (2026-12-23), both pure.
 *
 * 1. THE MOMENTS OF ONE REP (`repMoments`, `matchFromSkeletons`): where the movement starts,
 *    where it turns round, where it finishes, so two clips can be matched on all three without
 *    the coach finding each by hand. It is offered when the coach taps "Auto-match" and can be
 *    cleared with one tap; it never moves the clips unasked (see suggestSync in video-sync.ts
 *    for why).
 * 2. A JOINT'S ANGLE AT A CLIP TIME (`jointAngleAt`), for the same joint on both clips side by
 *    side. An angle is a ratio of pixels, so it needs no scale; it is still read off a 2D
 *    picture, so it changes with where the camera stood, and the screen says so.
 *
 * The skeleton here is MediaPipe's numbering (pose-tracking.ts PoseFrame). A frame's time is in
 * MILLISECONDS on a skeleton saved by the iPhone and in SECONDS on one read in the browser
 * (skeleton-draw.ts secondsPerFrameTick says which); everything here answers in seconds.
 */
import type { MatchPoint } from "./video-sync";
import { angleDegrees } from "./review-geometry";
import { secondsPerFrameTick } from "./skeleton-draw";
import type { PoseFrame } from "./pose-tracking";

/** What to multiply a frame's own time by to get seconds on the clip. */
function tickOf(frames: { t: number }[]): number {
  return secondsPerFrameTick(frames as PoseFrame[]);
}

type Seen = { x: number; y: number; visibility?: number };
export type MomentFrame = { t: number; landmarks: Seen[] };

const MIN_SEEN = 0.3;
const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_WRIST = 15;
const R_WRIST = 16;
const L_HIP = 23;
const R_HIP = 24;
const L_ANKLE = 27;
const R_ANKLE = 28;

/** The height of a pair of joints on one frame (their mean y), or null when neither is seen. */
function pairY(frame: MomentFrame, a: number, b: number): number | null {
  const seen = [frame.landmarks[a], frame.landmarks[b]].filter((p) => p && (p.visibility ?? 1) >= MIN_SEEN);
  if (seen.length === 0) return null;
  return seen.reduce((sum, p) => sum + p.y, 0) / seen.length;
}

type Sample = { t: number; y: number };

/**
 * One part of the body's height RELATIVE TO ANOTHER, frame by frame: the hips against the
 * ankles, the hands against the shoulders. Relative, because a real clip opens with the lifter
 * walking in and reaching for the bar, and a height measured against the picture reads all of
 * that as movement. Hips-over-ankles does not change while somebody walks; hands-over-shoulders
 * does not change through a squat with the bar on the back.
 */
function track(frames: MomentFrame[], part: [number, number], against: [number, number]): Sample[] {
  const out: Sample[] = [];
  const tick = tickOf(frames);
  for (const f of frames) {
    const here = pairY(f, part[0], part[1]);
    const there = pairY(f, against[0], against[1]);
    // In TORSO LENGTHS of that same frame, so a lifter walking toward the camera (growing in
    // the picture) does not read as moving: found on a real clip, where the walk-in was a
    // bigger change in pixels than the squats.
    const shoulders = pairY(f, L_SHOULDER, R_SHOULDER);
    const hips = pairY(f, L_HIP, R_HIP);
    const torso = shoulders != null && hips != null ? Math.abs(hips - shoulders) : 0;
    const y = here != null && there != null && torso > 0.01 ? (here - there) / torso : null;
    if (y != null) out.push({ t: f.t * tick, y });
  }
  return smooth(out);
}

/** A five-sample running mean: one jumped landmark must not become "the turn". */
function smooth(samples: Sample[]): Sample[] {
  return samples.map((s, i) => {
    const window = samples.slice(Math.max(0, i - 2), i + 3);
    return { t: s.t, y: window.reduce((sum, w) => sum + w.y, 0) / window.length };
  });
}

function torsoLength(frames: MomentFrame[]): number | null {
  const lengths: number[] = [];
  for (const f of frames) {
    const shoulders = pairY(f, L_SHOULDER, R_SHOULDER);
    const hips = pairY(f, L_HIP, R_HIP);
    if (shoulders != null && hips != null) lengths.push(Math.abs(hips - shoulders));
  }
  if (lengths.length === 0) return null;
  lengths.sort((x, y) => x - y);
  return lengths[Math.floor(lengths.length / 2)];
}

export type RepMoments = {
  /** Which part of the body the moments were read off. */
  basis: "hips" | "hands";
  start: number;
  turn: number;
  finish: number;
};

/** The movement has to be at least this share of the torso's length to be called a rep. */
const MIN_TRAVEL_OF_TORSO = 0.15;
/** Leaving and returning are read at this share of the way to the turn. */
const EDGE_SHARE = 0.1;
/** The rep is under way once the track is this share of the way to its far point. */
const UNDER_WAY_SHARE = 0.5;
/** A rep reaches at least this share of the clip's farthest point... */
const FULL_REP_SHARE = 0.7;
/** ...and takes at least this long from leaving rest to coming back. Shorter is a jumped read. */
const MIN_REP_SECONDS = 0.4;

/**
 * The first rep on a clip: where the track leaves its starting height, the far point, and
 * where it comes back. Read off the hips when they travel (a squat, a deadlift, a jump),
 * otherwise off the hands (a press, a bench, a row). Null when nothing travels far enough.
 */
export function repMoments(frames: MomentFrame[] | null | undefined): RepMoments | null {
  if (!frames || frames.length < 8) return null;
  const torso = torsoLength(frames);
  if (!torso || torso <= 0) return null;
  const candidates: { basis: RepMoments["basis"]; samples: Sample[] }[] = [
    { basis: "hips", samples: track(frames, [L_HIP, R_HIP], [L_ANKLE, R_ANKLE]) },
    { basis: "hands", samples: track(frames, [L_WRIST, R_WRIST], [L_SHOULDER, R_SHOULDER]) },
  ];
  let best: RepMoments | null = null;
  let bestTravel = 0;
  for (const c of candidates) {
    // The tracks are already in torso lengths.
    const found = firstExcursion(c.samples, 1);
    if (found && found.travel > bestTravel) {
      best = { basis: c.basis, start: found.start, turn: found.turn, finish: found.finish };
      bestTravel = found.travel;
    }
  }
  return best;
}

const REST_BINS = 10;

/**
 * Where the track sits when nothing is happening: the height it spends the most time at.
 * Not the first frames (a clip can open mid-walk) and not the middle value (a clip trimmed to
 * one rep spends half its time moving).
 */
function restingHeight(samples: Sample[]): number {
  const lo = Math.min(...samples.map((s) => s.y));
  const hi = Math.max(...samples.map((s) => s.y));
  if (!(hi > lo)) return lo;
  const bins: number[][] = Array.from({ length: REST_BINS }, () => []);
  for (const s of samples) bins[Math.min(REST_BINS - 1, Math.floor(((s.y - lo) / (hi - lo)) * REST_BINS))].push(s.y);
  const fullest = bins.reduce((best, bin) => (bin.length > best.length ? bin : best), bins[0]);
  return fullest.reduce((sum, y) => sum + y, 0) / fullest.length;
}

function firstExcursion(samples: Sample[], torso: number) {
  if (samples.length < 8) return null;
  const base = restingHeight(samples);
  // The far point of the whole clip sets the direction and the size of a rep.
  let far = samples[0];
  for (const s of samples) if (Math.abs(s.y - base) > Math.abs(far.y - base)) far = s;
  const travel = Math.abs(far.y - base);
  if (travel < MIN_TRAVEL_OF_TORSO * torso) return null;
  const direction = Math.sign(far.y - base);
  const along = (s: Sample) => ((s.y - base) * direction) / travel;

  // A rep leaves the resting height and comes back to it. A clip that OPENS away from rest
  // (hands not yet on the bar, somebody still crouched) is not half a rep, and a blip while the
  // lifter walks in is not a rep either: take the first excursion that starts at rest, goes
  // most of the way, lasts long enough to be a movement, and comes back.
  let from = samples.findIndex((s) => along(s) <= EDGE_SHARE);
  while (from >= 0 && from < samples.length) {
    const rest = from;
    const underWay = samples.findIndex((s, i) => i > rest && along(s) >= UNDER_WAY_SHARE);
    if (underWay < 0) return null;
    let startIndex = underWay;
    while (startIndex > 0 && along(samples[startIndex - 1]) > EDGE_SHARE) startIndex--;
    let finishIndex = underWay;
    let turnIndex = underWay;
    while (finishIndex < samples.length - 1 && along(samples[finishIndex]) > EDGE_SHARE) {
      if (along(samples[finishIndex]) > along(samples[turnIndex])) turnIndex = finishIndex;
      finishIndex++;
    }
    // Still out at the end of the clip: it stops mid-rep, and there is nothing after it.
    if (along(samples[finishIndex]) > EDGE_SHARE) return null;
    const start = samples[startIndex].t;
    const turn = samples[turnIndex].t;
    const finish = samples[finishIndex].t;
    const real =
      turn > start && finish > turn && finish - start >= MIN_REP_SECONDS && along(samples[turnIndex]) >= FULL_REP_SHARE;
    if (real) return { start, turn, finish, travel: travel / torso };
    from = finishIndex + 1;
  }
  return null;
}

export type SkeletonMatch = { points: MatchPoint[]; basis: RepMoments["basis"] };

/**
 * The start, turn and finish of the first rep on each clip, paired. Null when either clip has
 * no readable rep, or when the two were read off different parts of the body (a squat beside a
 * press is not one movement, and pairing their moments would line up nothing real).
 */
export function matchFromSkeletons(
  left: MomentFrame[] | null | undefined,
  right: MomentFrame[] | null | undefined,
): SkeletonMatch | null {
  const l = repMoments(left);
  const r = repMoments(right);
  if (!l || !r || l.basis !== r.basis) return null;
  return {
    basis: l.basis,
    points: [
      { l: l.start, r: r.start },
      { l: l.turn, r: r.turn },
      { l: l.finish, r: r.finish },
    ],
  };
}

// --- the same joint on both clips -------------------------------------------------------

/** The joints the readout offers. Each is read on whichever side of the body is seen better. */
export const READOUT_JOINTS = [
  { id: "knee", left: [23, 25, 27], right: [24, 26, 28] },
  { id: "hip", left: [11, 23, 25], right: [12, 24, 26] },
  { id: "elbow", left: [11, 13, 15], right: [12, 14, 16] },
  { id: "shoulder", left: [13, 11, 23], right: [14, 12, 24] },
  { id: "ankle", left: [25, 27, 31], right: [26, 28, 32] },
] as const;
export type ReadoutJoint = (typeof READOUT_JOINTS)[number]["id"];

/** The frame nearest a clip time, within a fifth of a second; null past that (a gap is a gap). */
export function frameNear<T extends { t: number }>(frames: T[] | null | undefined, seconds: number): T | null {
  if (!frames || frames.length === 0) return null;
  const tick = tickOf(frames);
  const ms = seconds / tick;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t < ms) lo = mid + 1;
    else hi = mid;
  }
  const after = frames[lo];
  const before = frames[Math.max(0, lo - 1)];
  const nearest = Math.abs(before.t - ms) <= Math.abs(after.t - ms) ? before : after;
  return Math.abs(nearest.t - ms) * tick <= 0.2 ? nearest : null;
}

/**
 * The joint's angle on the frame nearest this clip time, in whole degrees, read on the side of
 * the body whose three points are seen better. Null when neither side is seen.
 */
export function jointAngleAt(
  frames: MomentFrame[] | null | undefined,
  seconds: number,
  joint: ReadoutJoint,
  aspect: number,
): number | null {
  const frame = frameNear(frames, seconds);
  const spec = READOUT_JOINTS.find((j) => j.id === joint);
  if (!frame || !spec) return null;
  let best: { seen: number; degrees: number } | null = null;
  for (const triple of [spec.left, spec.right]) {
    const [a, vertex, b] = triple.map((i) => frame.landmarks[i]);
    if (!a || !vertex || !b) continue;
    const seen = Math.min(a.visibility ?? 1, vertex.visibility ?? 1, b.visibility ?? 1);
    if (seen < MIN_SEEN) continue;
    const degrees = angleDegrees(vertex, a, b, aspect);
    if (!Number.isFinite(degrees)) continue;
    if (!best || seen > best.seen) best = { seen, degrees };
  }
  return best ? Math.round(best.degrees) : null;
}
