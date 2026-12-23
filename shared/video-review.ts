/**
 * The vocabulary of a saved review: what a drawing is, and which drawings are on screen at a
 * given moment.
 *
 * Shared because three places have to agree about it exactly -- the coach's editor writing
 * events, the athlete's read-only player rendering them, and the zod schema on the route in
 * between. A fourth copy of "which kinds exist" is how a tool ships that the player cannot
 * draw.
 *
 * THE ZOD LESSON APPLIES HERE. A payload field the client sends and the schema does not declare
 * is stripped silently, with no error anywhere -- it has already cost this codebase three
 * deliberately-filmed takes and a bench set reported as 0 reps (see CLAUDE.md, capture
 * diagnostics). Every payload shape below is declared, and `video-review-events.test.ts`
 * derives the kind list from this file rather than restating it.
 */
import { z } from "zod";

export const REVIEW_EVENT_KINDS = [
  "stroke",
  "arrow",
  "line",
  "circle",
  "box",
  "text",
  "angle",
  "ruler",
  "guide",
  "barPath",
  "trackedAngle",
  "pause",
  "scrub",
  "speed",
  "flag",
  "cue",
  // Added 2026-12-22 with the single editor toolbar (see "THE 2026-12-22 TOOLS" below).
  "measure",
  "calibration",
  "stopwatch",
  "view",
] as const;
export type ReviewEventKind = (typeof REVIEW_EVENT_KINDS)[number];

/** Kinds that DRAW something. The rest are transport events -- they record what the coach did
 * to the video, and they end the hold of whatever was on screen (see visibleAt). */
export const DRAWING_KINDS = [
  "stroke",
  "arrow",
  "line",
  "circle",
  "box",
  "text",
  "angle",
  "ruler",
  "guide",
  "barPath",
  "trackedAngle",
  // A cue DRAWS: it puts the coach's words on screen at that moment, and an audio cue plays
  // alongside. Classing it as transport would make it clear the held drawing under it.
  "cue",
  "measure",
  "calibration",
  "stopwatch",
] as const;

/** A boundary event: reaching one clears any drawing that was being held indefinitely.
 *
 * This is what makes "draw while you talk" work without the coach having to erase. They circle
 * a knee, keep talking, scrub to the next rep -- and the circle goes, because the thing it was
 * pointing at is no longer on screen. A drawing that outlived a scrub would sit over unrelated
 * footage, which is worse than no drawing. */
export const BOUNDARY_KINDS = ["scrub", "pause"] as const;

export type ReviewSide = "left" | "right" | "both";
export type ReviewMode = "split" | "overlay";

const point = z.object({ x: z.number(), y: z.number() });

/**
 * WHICH CLOCK AN EVENT'S `t` IS ON (2026-12-22, format 2). Until now a mark drawn while a
 * voice-over was recording was stamped with the seconds into the SPEECH, a mark drawn at any
 * other time with the seconds into the VIDEO, and nothing recorded which was which; the player
 * showed every mark by video time, so a mark made twenty seconds into a narration over a clip
 * slowed to quarter speed appeared fifteen seconds late. An event written by the 2026-12-22
 * editor says which clock it is on, and an audio-clock mark also carries the video time it was
 * made at (`videoT`), so it can still be shown if the recording is lost. An event with no `clock`
 * is a format-1 event and is replayed exactly as it always was (see replayMode). Stored reviews
 * are never rewritten.
 */
const onClock = {
  clock: z.enum(["audio", "video"]).optional(),
  videoT: z.number().optional(),
};

/** Every payload shape, by kind. Coordinates are NORMALISED to the video's own box (0..1), never
 * pixels: a review drawn on a phone is replayed on a laptop, and a pixel would land somewhere
 * else entirely. */
export const reviewEventPayloadSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stroke"), ...onClock, points: z.array(point).max(2000), color: z.string(), width: z.number().optional() }),
  z.object({ kind: z.literal("arrow"), ...onClock, from: point, to: point, color: z.string() }),
  z.object({ kind: z.literal("line"), ...onClock, from: point, to: point, color: z.string() }),
  z.object({ kind: z.literal("circle"), ...onClock, center: point, radius: z.number(), color: z.string() }),
  z.object({ kind: z.literal("box"), ...onClock, from: point, to: point, color: z.string() }),
  z.object({ kind: z.literal("text"), ...onClock, at: point, text: z.string().max(280), color: z.string() }),
  z.object({ kind: z.literal("angle"), ...onClock, vertex: point, a: point, b: point, degrees: z.number(), color: z.string() }),
  z.object({ kind: z.literal("ruler"), ...onClock, from: point, to: point, label: z.string().optional(), color: z.string() }),
  // A guide that SNAPS TO A JOINT follows the skeleton frame to frame -- a plumb line from the
  // bar, a floor line, a hip-height line. `joint` is the landmark index it tracks; when null the
  // guide is static at `at`. The one lifters reach for most, per the plan.
  z.object({
    kind: z.literal("guide"), ...onClock,
    orientation: z.enum(["vertical", "horizontal"]),
    at: z.number(),
    joint: z.number().nullable().optional(),
    color: z.string(),
  }),
  // Drawn from the set's stored bar_path_trace. Data Forge already has; carries the caveat.
  z.object({ kind: z.literal("barPath"), ...onClock, setId: z.number(), color: z.string() }),
  // Stays on screen through playback, updating each frame, with a small graph.
  z.object({ kind: z.literal("trackedAngle"), ...onClock, joints: z.tuple([z.number(), z.number(), z.number()]), color: z.string() }),
  z.object({ kind: z.literal("pause"), ...onClock }),
  z.object({ kind: z.literal("scrub"), ...onClock, to: z.number() }),
  z.object({ kind: z.literal("speed"), ...onClock, rate: z.number() }),
  z.object({ kind: z.literal("flag"), ...onClock, note: z.string().max(280).optional() }),
  /** A saved cue from the coach's library, dropped onto the timeline (Phase 4b).
   *
   * The TEXT is copied in rather than referenced by id. A cue the coach later edits or deletes
   * must not silently change or blank what they already said in a review somebody has watched;
   * the library is a source of new events, never the storage for old ones. `cueId` is kept as
   * provenance so "which cues do I actually use" stays answerable.
   *
   * An audio cue carries the url the same way, for the same reason. */
  z.object({
    kind: z.literal("cue"), ...onClock,
    text: z.string().max(280),
    audioUrl: z.string().max(500).nullable().optional(),
    cueId: z.number().int().positive().nullable().optional(),
    color: z.string(),
  }),
  // THE 2026-12-22 TOOLS. Each is saved and replayed; none is a camera measurement.
  //
  // `calibration`: the coach drew a line over something whose real length they know and typed
  // that length. `measure`: a distance read against the newest calibration on the same clip.
  // BOTH ARE THE COACH'S OWN MEASUREMENT, not Forge's: the number is only as good as the line
  // they drew and the length they typed, and it assumes the thing measured is the same distance
  // from the lens as the thing calibrated on. `cm` is stored; the reader's unit decides the label.
  z.object({ kind: z.literal("calibration"), ...onClock, from: point, to: point, cm: z.number().positive(), color: z.string() }),
  z.object({ kind: z.literal("measure"), ...onClock, from: point, to: point, cm: z.number().nonnegative(), color: z.string() }),
  // A stopwatch span: the event's `t` is the IN mark and `holdSeconds` the span, so it is on
  // screen exactly while the span runs. `seconds` is the span again, kept in the payload so the
  // label does not depend on the hold being present.
  z.object({ kind: z.literal("stopwatch"), ...onClock, seconds: z.number().nonnegative(), label: z.string().max(80).optional(), color: z.string() }),
  // HOW A CLIP IS LOOKED AT: zoom, pan, flip, quarter turns and the grid. Not a drawing. It is
  // in force from its `t` until the next view event on the same side (viewAt), and every mark is
  // stored in the CLIP's own coordinates, so a mark stays on the thing it was drawn on whatever
  // the view is.
  z.object({
    kind: z.literal("view"),
    ...onClock,
    zoom: z.number().min(1).max(8),
    panX: z.number(),
    panY: z.number(),
    flip: z.boolean(),
    rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    grid: z.enum(["off", "thirds", "fine"]),
    /** Whether the skeleton is drawn over this clip. */
    skeleton: z.boolean().optional(),
    /** THE LOOP (2026-12-23): the section the maker left repeating, in seconds of the FIRST
     * clip's time (the review's own clock), so it is kept on the first clip's view entry. Absent
     * on every review saved before that day, which therefore plays straight through as before. */
    loopFrom: z.number().nonnegative().nullable().optional(),
    loopTo: z.number().nonnegative().nullable().optional(),
  }),
]);

export type ReviewEventPayload = z.infer<typeof reviewEventPayloadSchema>;

export type ReviewEvent = {
  id?: number;
  t: number;
  side: ReviewSide;
  /** Seconds to hold past `t`. Null/undefined = hold until the next boundary event. */
  holdSeconds?: number | null;
  payload: ReviewEventPayload;
};

export function isDrawing(kind: string): boolean {
  return (DRAWING_KINDS as readonly string[]).includes(kind);
}

export function isBoundary(kind: string): boolean {
  return (BOUNDARY_KINDS as readonly string[]).includes(kind);
}

/**
 * Which drawings are on screen at time `t`.
 *
 * The rule, and every part of it earns its place:
 *
 * - A drawing appears at its own `t` and never before. Scrubbing backwards past it takes it off
 *   again, which is what makes a review scrubbable rather than a one-way recording.
 * - `holdSeconds` pins it for a fixed window -- "keep this on screen for 3 seconds" -- and it
 *   disappears on time even if nothing else happens.
 * - Without `holdSeconds` it holds until the next BOUNDARY event (a scrub or a pause) at or
 *   after its own time. That is the default because it matches what a coach means: the mark
 *   belongs to the moment they are talking about, and the moment ends when they move.
 * - Events exactly AT `t` are included. A coach drawing at 4.0s and a reader seeking to 4.0s
 *   should see it; excluding the boundary makes the first frame of every drawing blank.
 *
 * Pure and O(n) over the event list. A review is a few hundred events at most, and playback
 * calls this every animation frame -- so no allocation beyond the result, and no sorting: the
 * caller passes events already in time order (the route returns them ordered, and the index on
 * (review_id, t) is what makes that free).
 */
export function visibleAt(events: ReviewEvent[], t: number, side?: ReviewSide): ReviewEvent[] {
  const out: ReviewEvent[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!isDrawing(e.payload.kind)) continue;
    if (e.t > t) continue;
    if (side && e.side !== "both" && e.side !== side) continue;

    if (e.holdSeconds != null) {
      if (t <= e.t + e.holdSeconds) out.push(e);
      continue;
    }

    // Held until the next boundary at or after this drawing's time. Scanning forward from i is
    // what keeps this linear overall rather than quadratic: the list is ordered, so the first
    // boundary found is the right one.
    let endsAt = Infinity;
    for (let j = i + 1; j < events.length; j++) {
      if (isBoundary(events[j].payload.kind)) {
        endsAt = events[j].t;
        break;
      }
    }
    // Strictly before the boundary: a scrub at 10s ends a mark held from 6s, and at exactly 10s
    // the coach is already somewhere else.
    if (t < endsAt) out.push(e);
  }
  return out;
}

/** The playback rate in force at time `t`, from the speed events. 1 when none has happened yet. */
export function speedAt(events: ReviewEvent[], t: number): number {
  let rate = 1;
  for (const e of events) {
    if (e.t > t) break;
    if (e.payload.kind === "speed") rate = e.payload.rate;
  }
  return rate;
}

/** How long the review runs: the last event's time, plus any hold it carries. */
export function reviewDuration(events: ReviewEvent[]): number {
  let end = 0;
  for (const e of events) {
    end = Math.max(end, e.t + (e.holdSeconds ?? 0));
  }
  return end;
}

// ---------------------------------------------------------------------------
// Voice-over: the clock model (Phase 3 of docs/video-review-plan.md)
// ---------------------------------------------------------------------------

/**
 * WHEN THERE IS A VOICE-OVER, THE AUDIO IS THE MASTER CLOCK.
 *
 * That inversion is the whole of Phase 3. Without narration the review timeline IS the left
 * clip's time and a scrub moves the video directly. With narration the coach's voice is the
 * thing that must not stutter -- an audio track that jumps is unlistenable, where a video that
 * lags by a frame is not noticed -- so the audio plays straight through and everything else is
 * derived from where it has got to.
 *
 * The derivation is not the identity, and that is the part worth being careful about: while
 * recording, the coach changes the playback SPEED. Ten seconds of narration over a clip playing
 * at 0.25x has advanced the video two and a half seconds, not ten. So video time is the integral
 * of the speed events over the audio timeline, and a review that ignored speed would drift
 * further out of sync the longer the coach talked -- worst exactly where they slowed down to
 * point something out, which is the moment they most wanted synchronised.
 */

/** The left clip's time at `audioT` seconds into the narration.
 *
 * `startAt` is where the video was when recording began -- a coach who scrubs to the third rep
 * and then starts talking is narrating from there, not from zero.
 */
export function videoTimeForAudioTime(
  events: ReviewEvent[],
  audioT: number,
  startAt = 0,
): number {
  let video = startAt;
  let rate = 1;
  let last = 0;

  for (const e of events) {
    if (e.t > audioT) break;
    // Advance at the rate in force since the previous event.
    video += (e.t - last) * rate;
    last = e.t;
    if (e.payload.kind === "speed") {
      rate = e.payload.rate;
    } else if (e.payload.kind === "scrub") {
      // A scrub during recording moves the video without consuming audio time: the coach
      // jumped, and from here the clip runs on from the new position.
      video = e.payload.to;
    }
  }
  return video + (audioT - last) * rate;
}

/** The right clip's time for a left clip time, through the saved sync marks.
 *
 * Identical to the live compare tool's linkedTime and deliberately restated here rather than
 * imported from client code: shared/ cannot depend on client/, and a review's playback has to
 * agree with the tool that produced it to the frame. */
export function rightTimeForLeftTime(leftT: number, syncL: number, syncR: number): number {
  return leftT - syncL + syncR;
}

/** Where the audio should be to put the LEFT clip at `videoT` -- the inverse, for scrubbing the
 * review timeline while narration exists.
 *
 * Returns null when the video time is never reached (the coach scrubbed past it and never came
 * back), so the caller can refuse the seek rather than guess at an audio position. A silent
 * clamp to the end is the wrong answer: it plays the wrong part of the narration over the frame
 * the reader asked for.
 */
export function audioTimeForVideoTime(
  events: ReviewEvent[],
  videoT: number,
  startAt = 0,
  audioDuration = Infinity,
): number | null {
  let video = startAt;
  let rate = 1;
  let last = 0;

  const reachedIn = (fromVideo: number, toVideo: number, atRate: number, fromAudio: number) => {
    if (atRate <= 0) return null;
    const between = (videoT - fromVideo) / atRate;
    if (between < 0) return null;
    const audioAt = fromAudio + between;
    return toVideo >= videoT && audioAt >= fromAudio ? audioAt : null;
  };

  for (const e of events) {
    const segmentEnd = video + (e.t - last) * rate;
    const hit = reachedIn(video, segmentEnd, rate, last);
    if (hit != null) return hit;
    video = segmentEnd;
    last = e.t;
    if (e.payload.kind === "speed") rate = e.payload.rate;
    else if (e.payload.kind === "scrub") video = e.payload.to;
  }

  const finalEnd = video + (audioDuration - last) * rate;
  return reachedIn(video, finalEnd, rate, last);
}

/**
 * The AUDIO cues crossed between two moments on the review's clock.
 *
 * A cue with a recording plays once, when playback reaches it. That makes "has it played yet"
 * a question about an INTERVAL, not about the current time: a rAF loop samples at ~16ms, and
 * an equality test on `t` misses every cue on a slow frame while a >= test replays one on
 * every frame after it.
 *
 * Scrubbing backwards re-arms whatever is behind the playhead, because the coach's words go
 * with that part of the lift -- a listener who rewinds to hear a cue again should hear it.
 * Passing `to` <= `from` (a seek backwards) therefore fires nothing on that step; the next
 * forward step across the cue fires it.
 */
export function audioCuesCrossed(
  events: ReviewEvent[],
  from: number,
  to: number,
): { t: number; audioUrl: string }[] {
  if (!(to > from)) return [];
  const out: { t: number; audioUrl: string }[] = [];
  for (const e of events) {
    if (e.payload.kind !== "cue") continue;
    const url = e.payload.audioUrl;
    if (!url) continue;
    if (e.t > from && e.t <= to) out.push({ t: e.t, audioUrl: url });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Format 2 (2026-12-22): which clock, the view, and replay that follows the coach
// ---------------------------------------------------------------------------

export type ReviewView = {
  zoom: number;
  panX: number;
  panY: number;
  flip: boolean;
  rotate: 0 | 90 | 180 | 270;
  grid: "off" | "thirds" | "fine";
  skeleton?: boolean;
  /** The saved loop, on the first clip's view only. See the `view` payload. */
  loopFrom?: number | null;
  loopTo?: number | null;
};

export const DEFAULT_REVIEW_VIEW: ReviewView = { zoom: 1, panX: 0, panY: 0, flip: false, rotate: 0, grid: "off", skeleton: false };

/** The view in force on `side` at video time `t`: the last view event at or before it. */
export function viewAt(events: ReviewEvent[], t: number, side: ReviewSide): ReviewView {
  let view = DEFAULT_REVIEW_VIEW;
  for (const e of events) {
    if (e.payload.kind !== "view") continue;
    if (e.side !== side && e.side !== "both") continue;
    // A view is always on the video clock: it describes the picture, not the speech.
    if (e.t > t) continue;
    const { zoom, panX, panY, flip, rotate, grid, skeleton, loopFrom, loopTo } = e.payload;
    view = { zoom, panX, panY, flip, rotate, grid, skeleton: !!skeleton };
    // Only carried when set, so a review with no loop reads exactly as it did before loops
    // were saved.
    if (loopFrom != null) view.loopFrom = loopFrom;
    if (loopTo != null) view.loopTo = loopTo;
  }
  return view;
}

export type ReviewLoop = { from: number; to: number };

/**
 * The section a review repeats, or null. It lives on the FIRST clip's view (the review's clock is
 * the first clip's time) and counts only when both ends are set and the end is after the start:
 * one end alone is a loop the maker had not finished setting.
 */
export function reviewLoop(events: ReviewEvent[]): ReviewLoop | null {
  const view = viewAt(events, Infinity, "left");
  const from = view.loopFrom;
  const to = view.loopTo;
  if (from == null || to == null || !(to > from)) return null;
  return { from, to };
}

/**
 * Where playback goes back to, or null to carry on. It jumps only when playback CROSSES the end
 * of the loop going forward from inside it (`prevT` is the clip's time one frame ago), or when the
 * clip ran out inside it. So a reader who scrubs past the loop is left where they scrubbed to: a
 * test on "at or past the end" alone pulled them back every time.
 */
export function loopJump(loop: ReviewLoop | null, prevT: number, nowT: number, ended = false): number | null {
  if (!loop) return null;
  const startedInside = prevT >= loop.from && prevT < loop.to;
  if (startedInside && (nowT >= loop.to || ended)) return loop.from;
  return null;
}

/**
 * Which clip an event is on. A stopwatch or a cue saved before 2026-12-23 could only be on the
 * first clip, and a row with no side named means the first clip too.
 */
export function eventSide(side: string | null | undefined): ReviewSide {
  return side === "right" || side === "both" ? side : "left";
}

/**
 * A clip's stored path from whatever address the reader was handed: the signed link
 * (`/uploads/form-videos/a.mp4?exp=..&sig=..`) or a full address in the iPhone app. Null for
 * anything that is not an upload (a blob, a reference on another host's path, nothing).
 */
export function clipPathOf(url: string | null | undefined): string | null {
  if (!url) return null;
  let rest = url.trim();
  const scheme = rest.indexOf("://");
  if (scheme >= 0) {
    const slash = rest.indexOf("/", scheme + 3);
    if (slash < 0) return null;
    rest = rest.slice(slash);
  }
  const cut = rest.search(/[?#]/);
  const pathname = cut >= 0 ? rest.slice(0, cut) : rest;
  if (!pathname.startsWith("/uploads/") || pathname.includes("..") || pathname.includes("%")) return null;
  return pathname;
}

export function clockOf(e: ReviewEvent): "audio" | "video" | "unstated" {
  return e.payload.clock ?? "unstated";
}

/**
 * "legacy" when no event states its clock: the review was saved before 2026-12-22 and replays
 * exactly as it always did, one list, every mark shown by video time. "clocked" when any event
 * states one.
 */
export function replayMode(events: ReviewEvent[]): "legacy" | "clocked" {
  return events.some((e) => e.payload.clock != null) ? "clocked" : "legacy";
}

/** The events whose `t` is seconds into the speech. Only these drive the video under a
 * voice-over in a clocked review: a mark drawn before the recording began has a video time in
 * its `t`, and reading that as speech time moved the picture to the wrong place. */
export function audioClockEvents(events: ReviewEvent[]): ReviewEvent[] {
  return events.filter((e) => e.payload.clock === "audio");
}

export function videoClockEvents(events: ReviewEvent[]): ReviewEvent[] {
  return events.filter((e) => e.payload.clock !== "audio");
}

/** Whether the clip is held still at `audioT` (the coach paused while talking). */
export function pausedAtAudioTime(events: ReviewEvent[], audioT: number): boolean {
  return speedAt(audioClockEvents(events), audioT) === 0;
}

/**
 * WHAT IS ON SCREEN, FOR ANY SAVED REVIEW.
 *
 * `videoT` is the left clip's time. `audioT` is the seconds into the voice-over, or null when
 * there is none or the speech never reached this part of the clip.
 *
 * - legacy: every mark by video time, as before.
 * - clocked: a video-clock mark by video time; an audio-clock mark by speech time while the
 *   speech is known, and at the video time it was drawn at (`videoT` in its payload) when it is
 *   not, so a lost or unplayable recording never hides the coach's marks.
 */
export function visibleForReplay(
  events: ReviewEvent[],
  now: { videoT: number; audioT: number | null },
  side?: ReviewSide,
): ReviewEvent[] {
  if (replayMode(events) === "legacy") return visibleAt(events, now.videoT, side);
  const out = visibleAt(videoClockEvents(events), now.videoT, side);
  const spoken = audioClockEvents(events);
  if (now.audioT != null) return out.concat(visibleAt(spoken, now.audioT, side));
  const restamped = spoken
    .map((e) => ({ ...e, t: e.payload.videoT ?? e.t }))
    .sort((a, b) => a.t - b.t);
  return out.concat(visibleAt(restamped, now.videoT, side));
}

/** The left clip's time `audioT` seconds into the speech, for any saved review. */
export function replayVideoTime(events: ReviewEvent[], audioT: number, startAt = 0): number {
  return videoTimeForAudioTime(replayMode(events) === "legacy" ? events : audioClockEvents(events), audioT, startAt);
}

/** Where the speech should be to put the left clip at `videoT`, for any saved review. */
export function replayAudioTime(events: ReviewEvent[], videoT: number, startAt = 0, audioDuration = Infinity): number | null {
  return audioTimeForVideoTime(replayMode(events) === "legacy" ? events : audioClockEvents(events), videoT, startAt, audioDuration);
}

/** Seconds a new mark stays on screen unless the coach says otherwise. */
export const DEFAULT_MARK_HOLD_SECONDS = 3;
/** The choices offered for one mark. Null is "stays on": until the next pause or scrub in the
 * log, or the end of the clip when there is none. */
export const MARK_HOLD_CHOICES: (number | null)[] = [1, 2, 3, 5, 10, null];

/** The log with `side`'s view set to `view`: one view entry a side, at the start of the clip. */
export function withView(
  events: ReviewEvent[],
  side: "left" | "right",
  view: ReviewView,
  /** False for a review saved before clocks were stated that still has its old voice-over: one
   * stated entry would change how every unstated one replays. */
  stateClock = true,
): ReviewEvent[] {
  const rest = events.filter((e) => !(e.payload.kind === "view" && e.side === side));
  // The loop is the review's, kept on the first clip; an unset end is left out, not stored as null.
  const { loopFrom, loopTo, ...look } = view;
  const loop = side === "left" ? { ...(loopFrom != null ? { loopFrom } : {}), ...(loopTo != null ? { loopTo } : {}) } : {};
  const entry: ReviewEvent = {
    t: 0,
    side,
    payload: { kind: "view", ...(stateClock ? { clock: "video" as const } : {}), ...look, ...loop, skeleton: !!view.skeleton },
  };
  return [entry, ...rest];
}

/** The video time a mark belongs to, whichever clock its `t` is on. For the marks strip. */
export function markVideoTime(e: ReviewEvent): number {
  return e.payload.clock === "audio" ? (e.payload.videoT ?? 0) : e.t;
}

/** True while the editor saves the whole log at once (PUT .../events replaces the timeline),
 * which is what lets undo, redo, move and delete be plain edits of an in-memory list. */
export const replaceableForTest = true;
