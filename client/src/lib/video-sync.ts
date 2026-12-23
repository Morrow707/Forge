/**
 * The arithmetic behind the two-clip compare tool (components/video-compare.tsx), kept pure so
 * it can be tested without a <video> element.
 *
 * THE TIME MODEL, which Phase 2 (saved reviews) builds on:
 *
 * - Each side has its own clip time, `tLeft` and `tRight`, in seconds from that clip's start.
 * - Each side has a SYNC MARK, `syncL` and `syncR`: the clip time the coach said "this moment
 *   matches that moment" at. Default 0 on both, which means "start of clip lines up with start
 *   of clip".
 * - The two sides are related by one offset: `tRight = tLeft - syncL + syncR`. That is the
 *   whole link. A review timeline (Phase 2) is the LEFT clip's time; the right clip's position
 *   is derived from it through this formula, so a saved review only needs `syncL`, `syncR` and
 *   the review time to reproduce both positions.
 * - Rep alignment is not a third mechanism: "Align to rep N" just SETS both marks to that rep's
 *   `startT` on its own side (from the set's repBreakdown). After that it is the same offset.
 * - Speed scales both clips equally and never enters the offset: the offset is in clip seconds,
 *   and playbackRate stretches wall-clock time, not clip time.
 * - A derived time past either end is clamped to that clip's range; the link is not broken by
 *   one clip being shorter, the shorter one simply sits at its last frame.
 */

export type Side = "left" | "right";
export type TransportTarget = Side | "both";

/** One moment the coach said is the same on both clips: `l` on the left clip, `r` on the right. */
export type MatchPoint = { l: number; r: number };

/**
 * `points` (2026-12-23) are EXTRA matched moments. With two or more, the link is no longer one
 * offset: between two matched moments the follower's time is stretched so both clips reach each
 * moment together (a fast lifter beside a slow one). With none or one it is the single offset
 * this file has always described, so every older caller and every saved review reads as before.
 */
export type SyncMarks = { syncL: number; syncR: number; points?: MatchPoint[] };

/** More matched moments than this stops being something a person lines up by hand. */
export const MAX_MATCH_POINTS = 6;
/** Two matched moments closer than this on either clip are the same moment. */
export const MIN_MATCH_GAP_SECONDS = 0.05;

export type RepSpan = { repNumber: number; startT: number; endT: number };

/** The speeds the transport offers, slowest first. 0.1 is for reading a single frame's motion. */
export const COMPARE_SPEEDS = [0.1, 0.25, 0.5, 1, 2] as const;

/** Assumed when a clip does not report its real frame rate (see estimateFps). */
export const DEFAULT_FPS = 30;

/** Clamp a clip time into [0, duration]. A duration that is not yet known (NaN, 0, Infinity
 * before metadata loads) clamps only at zero, so a seek is never thrown away for arriving before
 * `loadedmetadata`. */
export function clampTime(t: number, duration: number | null | undefined): number {
  if (!Number.isFinite(t)) return 0;
  const lo = Math.max(0, t);
  if (duration == null || !Number.isFinite(duration) || duration <= 0) return lo;
  return Math.min(lo, duration);
}

/**
 * The matched moments the link really runs on, in order. The extra points when they are usable
 * (each later on BOTH clips than the one before), otherwise the one sync mark.
 */
export function matchPoints(marks: SyncMarks): MatchPoint[] {
  const usable = orderedPoints(marks.points ?? []);
  return usable.length > 0 ? usable : [{ l: marks.syncL, r: marks.syncR }];
}

/** Sorted by the left clip, keeping only points that also move forward on the right clip. */
function orderedPoints(points: MatchPoint[]): MatchPoint[] {
  const sorted = points
    .filter((p) => Number.isFinite(p.l) && Number.isFinite(p.r) && p.l >= 0 && p.r >= 0)
    .slice()
    .sort((a, b) => a.l - b.l);
  const kept: MatchPoint[] = [];
  for (const p of sorted) {
    const prev = kept[kept.length - 1];
    if (!prev || (p.l - prev.l >= MIN_MATCH_GAP_SECONDS && p.r - prev.r >= MIN_MATCH_GAP_SECONDS)) kept.push(p);
  }
  return kept.slice(0, MAX_MATCH_POINTS);
}

/** One clip's time for the other's, through the matched moments. Before the first and after
 *  the last moment the clips run at the same speed, as they do with one sync mark. */
function throughPoints(t: number, points: MatchPoint[], from: "l" | "r"): number {
  const to = from === "l" ? "r" : "l";
  const first = points[0];
  const last = points[points.length - 1];
  if (t <= first[from]) return t - first[from] + first[to];
  if (t >= last[from]) return t - last[from] + last[to];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (t <= b[from]) return a[to] + ((t - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
  }
  return t - last[from] + last[to];
}

/** The right clip's time for a left-clip time, through the sync marks. */
export function leftToRight(tLeft: number, marks: SyncMarks, rightDuration?: number | null): number {
  return clampTime(throughPoints(tLeft, matchPoints(marks), "l"), rightDuration);
}

/** The left clip's time for a right-clip time -- the same link, inverted. */
export function rightToLeft(tRight: number, marks: SyncMarks, leftDuration?: number | null): number {
  return clampTime(throughPoints(tRight, matchPoints(marks), "r"), leftDuration);
}

/** The slowest and fastest a browser will play a clip; a stretch past either is held at it and
 *  the drift correction carries the rest. */
export const MIN_PLAYBACK_RATE = 0.0625;
export const MAX_PLAYBACK_RATE = 8;

/**
 * How many seconds the FOLLOWER moves for each second the master moves, where the master is
 * now. 1 with one sync mark and outside the matched moments; between two of them it is the
 * stretch that makes both clips arrive at the next moment together.
 */
export function linkRate(master: Side, tMaster: number, marks: SyncMarks): number {
  const points = matchPoints(marks);
  if (points.length < 2) return 1;
  const from = master === "left" ? "l" : "r";
  const to = master === "left" ? "r" : "l";
  if (tMaster < points[0][from] || tMaster >= points[points.length - 1][from]) return 1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (tMaster < b[from]) return (b[to] - a[to]) / (b[from] - a[from]);
  }
  return 1;
}

/**
 * FOR A SAVED REVIEW (the left clip is always the master there). With fewer than two matched
 * moments this is the plain offset, unclamped, exactly as the editor and the player computed it
 * before matched moments existed, so an older review replays as it did.
 */
export function savedRightTime(leftT: number, marks: SyncMarks): number {
  const points = matchPoints(marks);
  return points.length < 2 ? leftT - marks.syncL + marks.syncR : throughPoints(leftT, points, "l");
}

/** The right clip's playbackRate in a saved review, or null to leave it alone (no stretch). */
export function savedRightRate(leftT: number, leftRate: number, marks: SyncMarks): number | null {
  if (matchPoints(marks).length < 2) return null;
  return followerPlaybackRate(leftRate, linkRate("left", leftT, marks));
}

/** The follower's playbackRate for a chosen speed, held inside what a browser will play. */
export function followerPlaybackRate(speed: number, rate: number): number {
  const want = speed * rate;
  if (!Number.isFinite(want) || want <= 0) return speed;
  return Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, want));
}

/**
 * Add a matched moment. A point that lands on an existing one (either clip) replaces it; points
 * the new one makes impossible (later on one clip, earlier on the other) are dropped, because
 * the newest tap is the one the coach just looked at. The one sync mark follows the first
 * moment, so anything that only knows the single offset still lines up there.
 */
export function addMatchPoint(marks: SyncMarks, point: MatchPoint): SyncMarks {
  const others = (marks.points ?? []).filter(
    (p) =>
      Math.abs(p.l - point.l) >= MIN_MATCH_GAP_SECONDS &&
      Math.abs(p.r - point.r) >= MIN_MATCH_GAP_SECONDS &&
      Math.sign(p.l - point.l) === Math.sign(p.r - point.r),
  );
  return withPoints(marks, [...others, point]);
}

/** Remove the matched moment at this position in `matchPoints` order. */
export function removeMatchPoint(marks: SyncMarks, index: number): SyncMarks {
  const points = orderedPoints(marks.points ?? []);
  return withPoints(marks, points.filter((_, i) => i !== index));
}

/** Back to the one sync mark. */
export function clearMatchPoints(marks: SyncMarks): SyncMarks {
  return { syncL: marks.syncL, syncR: marks.syncR };
}

function withPoints(marks: SyncMarks, points: MatchPoint[]): SyncMarks {
  const ordered = orderedPoints(points);
  if (ordered.length === 0) return { syncL: marks.syncL, syncR: marks.syncR };
  return { syncL: ordered[0].l, syncR: ordered[0].r, points: ordered };
}

/** The follower's time for a master time, whichever side is driving. */
export function linkedTime(
  master: Side,
  tMaster: number,
  marks: SyncMarks,
  followerDuration?: number | null,
): number {
  return master === "left"
    ? leftToRight(tMaster, marks, followerDuration)
    : rightToLeft(tMaster, marks, followerDuration);
}

/** The other side. */
export function otherSide(side: Side): Side {
  return side === "left" ? "right" : "left";
}

/**
 * Which sides a transport control drives. THE ONE PLACE THIS IS DECIDED.
 *
 * "both" always drives both. A single side drives only itself unless the link is on, in which
 * case the other side follows. A control aimed at one side while unlinked must never touch the
 * other -- that is what "unlinked" means -- and video-compare.tsx routes every play()/pause() through
 * this so the rule cannot be broken one call site at a time (transport-respects-unlink.test.ts
 * scans for that).
 */
export function sidesToDrive(target: TransportTarget, linked: boolean): Side[] {
  if (target === "both") return ["left", "right"];
  return linked ? [target, otherSide(target)] : [target];
}

/** The marks that put rep N's start on both sides at the same instant. Null when either side
 * has no such rep, so the caller can leave the marks alone rather than half-align. */
export function marksForRep(
  leftReps: RepSpan[] | null | undefined,
  rightReps: RepSpan[] | null | undefined,
  repNumber: number,
): SyncMarks | null {
  const l = leftReps?.find((r) => r.repNumber === repNumber);
  const r = rightReps?.find((x) => x.repNumber === repNumber);
  if (!l || !r) return null;
  return { syncL: l.startT, syncR: r.startT };
}

/** Rep numbers both sides have, in order -- the options for "Align to rep N". */
export function alignableReps(
  leftReps: RepSpan[] | null | undefined,
  rightReps: RepSpan[] | null | undefined,
): number[] {
  if (!leftReps?.length || !rightReps?.length) return [];
  const rightNumbers = new Set(rightReps.map((r) => r.repNumber));
  return leftReps
    .map((r) => r.repNumber)
    .filter((n) => rightNumbers.has(n))
    .sort((a, b) => a - b);
}

/** One frame's worth of clip time at the given frame rate. */
export function frameStepSeconds(fps: number | null | undefined): number {
  const rate = fps != null && Number.isFinite(fps) && fps > 0 ? fps : DEFAULT_FPS;
  return 1 / rate;
}

/** The clip time one frame forward (+1) or back (-1), clamped to the clip. Lands on a frame
 * boundary rather than adding a step to an arbitrary position, so repeated steps never drift off
 * the frame grid; the tiny epsilon stops floating-point rounding from re-landing on the same
 * frame. */
export function stepFrame(
  t: number,
  direction: 1 | -1,
  fps: number | null | undefined,
  duration?: number | null,
): number {
  const step = frameStepSeconds(fps);
  const frame = Math.round(t / step);
  return clampTime((frame + direction) * step + direction * 1e-6, duration);
}

/**
 * Estimate a clip's frame rate from two `requestVideoFrameCallback` metadata samples. The
 * browser reports `presentedFrames` (a running count) and `mediaTime` (the clip time of that
 * frame), so frames-per-media-second between two samples is the rate. Null until the samples
 * are far enough apart to mean anything; the caller keeps the default until then.
 */
export function estimateFps(
  first: { presentedFrames: number; mediaTime: number },
  last: { presentedFrames: number; mediaTime: number },
): number | null {
  const frames = last.presentedFrames - first.presentedFrames;
  const seconds = last.mediaTime - first.mediaTime;
  if (frames < 10 || seconds <= 0.2) return null;
  const fps = frames / seconds;
  if (!Number.isFinite(fps) || fps < 5 || fps > 240) return null;
  return fps;
}

/**
 * How far a follower may drift from where the link says it should be before it is re-seeked.
 * Scaled with speed because a seek is costly (a keyframe decode) and at 2x the follower overshoots
 * further between corrections; scaled no lower than a frame at 0.1x, where a frame is the only
 * meaningful unit.
 */
export function driftToleranceSeconds(speed: number, fps?: number | null): number {
  const oneFrame = frameStepSeconds(fps);
  return Math.max(oneFrame, 0.08 * Math.max(1, speed));
}

/** Both clips' marks after the sides are swapped -- the offset inverts with them. */
export function swapMarks(marks: SyncMarks): SyncMarks {
  const swapped: SyncMarks = { syncL: marks.syncR, syncR: marks.syncL };
  if (marks.points?.length) swapped.points = marks.points.map((p) => ({ l: p.r, r: p.l }));
  return swapped;
}

// ---------------------------------------------------------------------------
// The speed slider and the frame wheel (2026-12-23)
// ---------------------------------------------------------------------------

/** The slider's ends. 0.07x is about two frames a second of a 30fps clip. A browser refuses
 *  (and throws on) anything under 0.0625x, which is why the slow end stops here; the frame
 *  wheel is the tool below that. */
export const SLOWEST_SPEED = 0.07;
export const FASTEST_SPEED = 2;
/** What "hold to slow" plays at while it is held. */
export const HOLD_SLOW_SPEED = 0.1;
const SLIDER_STEPS = 100;

/**
 * The slider is even in RATIO, not in speed: half its travel is the slow end (0.05x to about
 * 0.3x), where a small move of the thumb matters most. Position runs 0 to 100.
 */
export function speedForSlider(position: number): number {
  const share = Math.min(1, Math.max(0, position / SLIDER_STEPS));
  const speed = SLOWEST_SPEED * Math.pow(FASTEST_SPEED / SLOWEST_SPEED, share);
  // Normal speed is easy to land on: anything within 4% of it IS it.
  if (Math.abs(speed - 1) < 0.04) return 1;
  return Math.round(speed * 100) / 100;
}

/** The slider position for a speed (the inverse of speedForSlider). */
export function sliderForSpeed(speed: number): number {
  const held = Math.min(FASTEST_SPEED, Math.max(SLOWEST_SPEED, speed));
  return Math.round((Math.log(held / SLOWEST_SPEED) / Math.log(FASTEST_SPEED / SLOWEST_SPEED)) * SLIDER_STEPS);
}

/** "0.05x", "0.5x", "1x". */
export function speedLabel(speed: number): string {
  return `${Number(speed.toFixed(2))}x`;
}

/** How far the frame wheel is dragged for one frame, in CSS pixels. */
export const WHEEL_PIXELS_PER_FRAME = 12;

/**
 * Whole frames for a drag of the wheel, and the pixels left over for the next move, so a slow
 * drag adds up to frames and never skips or loses one. Right is forward.
 */
export function wheelFrames(carriedPx: number, movedPx: number): { frames: number; carriedPx: number } {
  const total = carriedPx + movedPx;
  const frames = Math.trunc(total / WHEEL_PIXELS_PER_FRAME);
  return { frames, carriedPx: total - frames * WHEEL_PIXELS_PER_FRAME };
}

/** The clip time `frames` whole frames from `t` (negative is back), on the frame grid. */
export function stepFrames(t: number, frames: number, fps: number | null | undefined, duration?: number | null): number {
  if (frames === 0) return t;
  const step = frameStepSeconds(fps);
  const direction = frames > 0 ? 1 : -1;
  return clampTime((Math.round(t / step) + frames) * step + direction * 1e-6, duration);
}

// ---------------------------------------------------------------------------
// Auto-sync suggestion (Phase 4 of docs/video-review-plan.md)
// ---------------------------------------------------------------------------

/** A proposed pair of sync marks, with what it was derived from and how much to trust it.
 *
 * `confidence` is deliberately three words rather than a number. Every threshold in the camera
 * pipeline is uncalibrated (CLAUDE.md), and a percentage would invite a coach to read precision
 * into a guess. "high / medium / low" says the same useful thing and cannot be misread as
 * measurement.
 */
export type SyncSuggestion = {
  marks: SyncMarks;
  basis: "rep" | "trace";
  confidence: "high" | "medium" | "low";
  /** Plain-language, shown next to the button. Never a bare number. */
  because: string;
};

/**
 * Where the two clips probably line up.
 *
 * A SUGGESTION, NEVER AN APPLICATION. It returns marks for the caller to offer; the coach
 * accepts or ignores. That is not politeness -- rep segmentation is the part of this pipeline
 * with a known history of being wrong (ten presses reported as fifteen, see
 * docs/camera-tracking-notes.md), and a tool that silently re-aligned two clips off a bad rep
 * boundary would be moving the thing the coach came to look at without telling them.
 *
 * Rep 1's start is the anchor rather than the deepest point or the bar's first movement: it is
 * the one landmark both takes definitely share, it is what "Align to rep N" already uses, and a
 * coach comparing two lifts is comparing the lifts, not the walk-ups.
 */
export function suggestSync(
  leftReps: RepSpan[] | null | undefined,
  rightReps: RepSpan[] | null | undefined,
): SyncSuggestion | null {
  const shared = alignableReps(leftReps, rightReps);
  if (shared.length === 0) return null;

  const marks = marksForRep(leftReps, rightReps, shared[0]);
  if (!marks) return null;

  // More shared reps means the segmenter found a consistent structure in both takes, which is
  // the only evidence available here that it found the right one. One rep each is a guess.
  const confidence = shared.length >= 3 ? "high" : shared.length === 2 ? "medium" : "low";

  return {
    marks,
    basis: "rep",
    confidence,
    because:
      shared.length === 1
        ? "Lined up on the first rep. Only one rep matched, so check it before you trust it."
        : `Lined up on the first of ${shared.length} reps that matched in both clips.`,
  };
}

/** Whether a suggestion is worth offering at all.
 *
 * A low-confidence suggestion is still offered -- a coach can see in one frame whether two lifts
 * are aligned, and refusing to suggest anything is less useful than suggesting something
 * labelled as weak. What must never happen is applying it without being asked.
 */
export function shouldOfferSuggestion(s: SyncSuggestion | null): s is SyncSuggestion {
  return s != null;
}

// ---------------------------------------------------------------------------
// Trim marks (Phase 4 polish of docs/video-review-plan.md)
// ---------------------------------------------------------------------------

/** An in/out pair on one clip's own timeline. Either end may be unset. */
export type TrimRange = { in: number | null; out: number | null };

export const NO_TRIM: TrimRange = { in: null, out: null };

/**
 * Where playback should actually be, given a trim.
 *
 * TRIMMING NEVER RE-ENCODES ANYTHING. It is two numbers and a loop: the point is to watch the
 * third rep over and over without cutting a file, so the clip on disk is untouched and the
 * marks are free to move. Returning a time rather than calling seek keeps this testable and
 * keeps the one-place-plays rule in the component intact.
 *
 * Returns the same time when there is nothing to do, so a caller can compare and skip the seek
 * -- reassigning currentTime every frame is what makes iOS stutter.
 */
export function trimmedTime(t: number, trim: TrimRange, duration: number): number {
  const start = trim.in ?? 0;
  const end = trim.out ?? duration;
  if (!(end > start)) return t;
  // Past the out point loops back, which is the behaviour somebody setting marks on one rep
  // is asking for. Before the in point is a scrub that landed outside; snap forward.
  if (t >= end || t < start) return start;
  return t;
}

/** Whether a trim actually constrains anything -- an unset pair, or an inverted one somebody
 * made by putting OUT before IN, is not a trim and must not silently swallow the clip. */
export function hasTrim(trim: TrimRange, duration: number): boolean {
  const start = trim.in ?? 0;
  const end = trim.out ?? duration;
  return end > start && (trim.in != null || trim.out != null);
}
