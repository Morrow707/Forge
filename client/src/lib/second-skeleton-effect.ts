/**
 * WHAT MEDIAPIPE CHANGED ON THIS TAKE, AND WHEN (2026-12-07).
 *
 * The second skeleton's report counted what it filled; it did not say WHERE in the take, or how
 * much of each joint's blind time it closed. Both are needed to hold a take against the OVR: a
 * bench whose wrists vanish at the chest on every press is fixed only if the fills sit at the
 * bottom of each rep and the wrist's longest unseen stretch got shorter.
 *
 * Times are seconds on Apple's frame clock, the same clock as the bar trace (whose `t` is this
 * times 1000). Records and gates nothing (Rule #1); pure, and the caller ignores a throw.
 */
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

export type FillEvent = { t: number; what: "frame" | "joint" | "jumped"; joint?: string };

export type SecondSkeletonEffect = {
  framesBefore: number;
  framesAfter: number;
  /** Per key joint: the longest stretch of the take it was not seen, with Apple alone and after
   *  MediaPipe joined. Null when the joint was never seen. */
  longestUnseenSeconds: Record<string, { before: number | null; after: number | null }>;
  /** Runs of consecutive fills: a whole frame Apple lost, a joint Apple did not see, or a joint
   *  Apple had jumped on. In time order. */
  spans: { what: FillEvent["what"]; joint?: string; from: number; to: number; n: number }[];
  /** Spans left out because the take had more than the cap (the shortest go first). */
  spansDropped: number;
};

export const EFFECT_KEY_JOINTS = [
  "leftWrist", "rightWrist", "leftShoulder", "rightShoulder", "leftHip", "rightHip", "leftAnkle", "rightAnkle",
];
export const MAX_EFFECT_SPANS = 150;
const MIN_SPAN_JOIN_SECONDS = 0.2;
const SPAN_JOIN_FRAME_GAPS = 3;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The longest stretch, first frame to last, in which `joint` is not seen at `minConfidence`. */
export function longestUnseen(frames: NativePoseFrame[], joint: string, minConfidence: number): number | null {
  const sorted = [...frames].sort((a, b) => a.timestamp - b.timestamp);
  if (sorted.length === 0) return null;
  const seen = sorted
    .filter((f) => f.joints.some((j) => j.name === joint && j.confidence >= minConfidence))
    .map((f) => f.timestamp);
  if (seen.length === 0) return null;
  const edges = [sorted[0].timestamp, ...seen, sorted[sorted.length - 1].timestamp];
  return round2(Math.max(...edges.slice(1).map((t, i) => t - edges[i])));
}

export function measureEffect(
  before: NativePoseFrame[],
  after: NativePoseFrame[],
  events: FillEvent[],
  minConfidence: number,
  frameGapSeconds: number,
): SecondSkeletonEffect {
  const joinWithin = Math.max(MIN_SPAN_JOIN_SECONDS, frameGapSeconds * SPAN_JOIN_FRAME_GAPS);
  const open = new Map<string, SecondSkeletonEffect["spans"][number]>();
  const spans: SecondSkeletonEffect["spans"] = [];
  [...events].sort((a, b) => a.t - b.t).forEach((e) => {
    const key = `${e.what}|${e.joint ?? ""}`;
    const run = open.get(key);
    if (run && e.t - run.to <= joinWithin) {
      run.to = e.t;
      run.n += 1;
      return;
    }
    const made = { what: e.what, ...(e.joint ? { joint: e.joint } : {}), from: e.t, to: e.t, n: 1 };
    open.set(key, made);
    spans.push(made);
  });
  const kept =
    spans.length <= MAX_EFFECT_SPANS
      ? spans
      : [...spans].sort((a, b) => b.n - a.n).slice(0, MAX_EFFECT_SPANS).sort((a, b) => a.from - b.from);
  return {
    framesBefore: before.length,
    framesAfter: after.length,
    longestUnseenSeconds: Object.fromEntries(
      EFFECT_KEY_JOINTS.map((joint) => [
        joint,
        { before: longestUnseen(before, joint, minConfidence), after: longestUnseen(after, joint, minConfidence) },
      ]),
    ),
    spans: kept.map((s) => ({ ...s, from: round2(s.from), to: round2(s.to) })),
    spansDropped: spans.length - kept.length,
  };
}
