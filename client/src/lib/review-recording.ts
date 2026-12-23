// WHAT THE COACH DID TO THE CLIP WHILE TALKING (2026-12-22). Pure.
//
// A voice-over replays with the speech as the clock, and the picture is put wherever the coach
// had it at that point in the speech (shared/video-review.ts, videoTimeForAudioTime). That only
// works if every pause, restart, speed change and jump made during the recording is in the log.
// Until now the editor logged none of them, so a coach who paused to draw for ten seconds had
// the clip run on for those ten seconds on replay.
//
// A PAUSE IS A SPEED OF ZERO: the replay's arithmetic already integrates speed over the speech,
// so zero holds the picture still with no new rule. A `pause` event rides with it because a pause
// is also what ends the hold of a mark that "stays on".
import type { ReviewEvent } from "@shared/video-review";

export type RecordedAction =
  | { action: "pause" }
  | { action: "play"; rate: number }
  | { action: "speed"; rate: number; playing: boolean }
  | { action: "seek"; to: number };

/** The log entries for one thing the coach did, `audioT` seconds into the recording. */
export function transportEvents(did: RecordedAction, audioT: number, videoT: number): ReviewEvent[] {
  const at = (payload: ReviewEvent["payload"]): ReviewEvent => ({
    t: audioT,
    side: "both",
    payload: { ...payload, clock: "audio", videoT },
  });
  switch (did.action) {
    case "pause":
      return [at({ kind: "speed", rate: 0 }), at({ kind: "pause" })];
    case "play":
      return [at({ kind: "speed", rate: did.rate })];
    case "speed":
      // A speed chosen while paused takes effect when play is pressed, which logs it then.
      return did.playing ? [at({ kind: "speed", rate: did.rate })] : [];
    case "seek":
      return [at({ kind: "scrub", to: did.to })];
  }
}

/** A mark's clock fields: on the speech's clock while recording, on the video's otherwise. */
export function stampFor(recording: boolean, audioT: number, videoT: number): { t: number; clock: "audio" | "video"; videoT?: number } {
  return recording ? { t: audioT, clock: "audio", videoT } : { t: videoT, clock: "video" };
}

/**
 * The log a NEW recording starts from. A voice-over replaces the one before it, so the marks and
 * moves that belonged to the old speech go with it; everything on the video's clock stays. Marks
 * from a review saved before clocks were stated are kept and stated as video time, which is how
 * the player has always shown them.
 */
export function logForNewRecording(events: ReviewEvent[]): ReviewEvent[] {
  return events
    .filter((e) => e.payload.clock !== "audio")
    .map((e) => (e.payload.clock ? e : { ...e, payload: { ...e.payload, clock: "video" as const } }));
}

/** Kept in time order; the sort is stable, so two entries at one instant stay in the order made. */
export function inTimeOrder(events: ReviewEvent[]): ReviewEvent[] {
  return [...events].sort((a, b) => a.t - b.t);
}

/**
 * A stopwatch span between two moments of the clip, on the clip the maker named (2026-12-23:
 * either clip of a two-clip review; before that it could only be the first). The span is in the
 * review's own time, which both clips run on at the same rate, so it reads the same on either.
 * Null for a span too short to be meant.
 */
export function stopwatchMark(
  inT: number,
  outT: number,
  side: "left" | "right",
  color: string,
  stateClock = true,
): ReviewEvent | null {
  const seconds = Math.abs(outT - inT);
  if (seconds < 0.01) return null;
  return {
    t: Math.min(inT, outT),
    side,
    holdSeconds: seconds,
    payload: { kind: "stopwatch", seconds, color, ...(stateClock ? { clock: "video" as const } : {}) },
  };
}
