/* THE SECOND SKELETON LEARNS BETWEEN TAKES, TAUGHT BY THE FRAMES BOTH SKELETONS WERE SURE OF.
 *
 * Scott, 2026-12-06: "Can we have media pipe and lidar learn? Ai overwatch is there can we have ai
 * overwatch teach it? When any camera system is like 90% confident maybe we mark those frames and
 * say this is what we're looking for." Then: "Great let's build that".
 *
 * MediaPipe's model is Google's file and does not change on the phone. What learns is how Forge
 * READS it beside Apple's skeleton, per lift: the habitual gap between the two on each joint (a
 * MediaPipe hip that always sits a little below Apple's on a squat), and how close the two must be
 * to count as agreeing. Every take records its TEACHING joints (client/src/lib/second-skeleton.ts,
 * `teaching`): both skeletons at least 90% sure, agreeing, and Apple's joint where its own
 * neighbours put it. One skeleton's confidence alone never teaches -- a system confidently wrong
 * would only learn its own mistake.
 *
 * EARNS ITS WAY IN. A lift's learned gap is adopted only when, with each take held out in turn
 * and the gap learned from the others, it shrinks the held-out take's gap on average, and shrinks
 * it across all takes too. Fewer than three recorded takes: "recording, not deciding yet".
 * Adopted settings are a new numbered version in second-skeleton-versions-on-record.json; the
 * camera hook hands a lift's newest version to the combine and every take records which ran.
 *
 * NEVER BLOCKS (Rule #1): a version can only change how MediaPipe's read lines up with Apple's;
 * nothing is refused for it. Run by scripts/teach-the-cameras.ts. Pure: no client imports. */

import versionsOnRecord from "./second-skeleton-versions-on-record.json";

export type TeachingRecord = {
  frames: number;
  joints: Record<string, { n: number; dx: number; dy: number }>;
  errorMedianTorso: number | null;
  errorP90Torso: number | null;
};

export type TeachingTake = { id: string; exercise: string; teaching: TeachingRecord };

export type SecondSkeletonVersion = {
  id: string;
  exercise: string;
  date: string;
  jointOffsets: Record<string, { dx: number; dy: number }>;
  agreementMaxErrorTorso: number;
  evidence: { takes: number; heldOutGapBefore: number; heldOutGapAfter: number };
};

export type SecondSkeletonLearning = {
  exercise: string;
  takes: number;
  status: "recording" | "hold" | "adopt";
  why: string;
  proposed: Pick<SecondSkeletonVersion, "jointOffsets" | "agreementMaxErrorTorso"> | null;
  evidence: SecondSkeletonVersion["evidence"] | null;
};

// Through unknown: JSON infers each version's joints as its own object type, and versions with
// different joints (the first two, 2026-12-14) make a union the record type cannot be cast from.
export const SECOND_SKELETON_VERSIONS: readonly SecondSkeletonVersion[] = (
  versionsOnRecord as unknown as { versions: SecondSkeletonVersion[] }
).versions;

const MIN_TAKES = 3;
/** A joint teaches a take only from this many sure, agreeing frames. */
const MIN_LESSONS_PER_JOINT = 5;
/** The agreement line sits this far past the skeletons' usual worst (90th percentile) gap. */
const AGREEMENT_MARGIN = 1.25;
const MIN_AGREEMENT_TORSO = 0.1;
const MAX_AGREEMENT_TORSO = 0.4;
const DECIMALS = 10000;
const round4 = (n: number) => Math.round(n * DECIMALS) / DECIMALS;
const HALF = 0.5;

function weightedMedian(values: { v: number; w: number }[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a.v - b.v);
  const total = sorted.reduce((s, x) => s + x.w, 0);
  const at = sorted.reduce<{ acc: number; found: number | null }>(
    (state, x) => {
      if (state.found != null) return state;
      const acc = state.acc + x.w;
      return { acc, found: acc >= total * HALF ? x.v : null };
    },
    { acc: 0, found: null },
  );
  return at.found;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * HALF)];
}

/** Each joint's gap, learned from these takes: the median of their per-take gaps, weighted by how
 *  many sure frames each take had on that joint. */
export function learnedOffsets(takes: TeachingTake[]): Record<string, { dx: number; dy: number }> {
  const names = [...new Set(takes.flatMap((t) => Object.keys(t.teaching.joints)))];
  const entries = names
    .map((name) => {
      const rows = takes
        .map((t) => t.teaching.joints[name])
        .filter((j): j is { n: number; dx: number; dy: number } => j != null && j.n >= MIN_LESSONS_PER_JOINT);
      const dx = weightedMedian(rows.map((j) => ({ v: j.dx, w: j.n })));
      const dy = weightedMedian(rows.map((j) => ({ v: j.dy, w: j.n })));
      return dx == null || dy == null ? null : ([name, { dx: round4(dx), dy: round4(dy) }] as const);
    })
    .filter((e): e is readonly [string, { dx: number; dy: number }] => e != null);
  return Object.fromEntries(entries);
}

/** How far a take's sure joints sit apart, on average, before and after a learned gap is taken out. */
export function takeGap(take: TeachingTake, offsets: Record<string, { dx: number; dy: number }>): number | null {
  const joints = Object.entries(take.teaching.joints).filter(([, j]) => j.n >= MIN_LESSONS_PER_JOINT);
  if (joints.length === 0) return null;
  const gaps = joints.map(([name, j]) => {
    const o = offsets[name] ?? { dx: 0, dy: 0 };
    return Math.hypot(j.dx - o.dx, j.dy - o.dy);
  });
  return gaps.reduce((a, b) => a + b, 0) / gaps.length;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function learnSecondSkeleton(allTakes: TeachingTake[]): SecondSkeletonLearning[] {
  const exercises = [...new Set(allTakes.map((t) => t.exercise))].sort();
  return exercises.map((exercise) => {
    const takes = allTakes.filter((t) => t.exercise === exercise && takeGap(t, {}) != null);
    if (takes.length < MIN_TAKES) {
      return {
        exercise,
        takes: takes.length,
        status: "recording" as const,
        why: `${takes.length} take(s) with sure joints; ${MIN_TAKES} needed before anything is learned`,
        proposed: null,
        evidence: null,
      };
    }
    const heldOut = takes.map((t) => {
      const others = learnedOffsets(takes.filter((o) => o !== t));
      return { before: takeGap(t, {}) as number, after: takeGap(t, others) as number };
    });
    const offsets = learnedOffsets(takes);
    const before = mean(heldOut.map((h) => h.before));
    const after = mean(heldOut.map((h) => h.after));
    const allIn = mean(takes.map((t) => takeGap(t, offsets) as number));
    const allBefore = mean(takes.map((t) => takeGap(t, {}) as number));
    const p90 = median(takes.map((t) => t.teaching.errorP90Torso).filter((v): v is number => v != null));
    const agreementMaxErrorTorso = round4(
      Math.min(MAX_AGREEMENT_TORSO, Math.max(MIN_AGREEMENT_TORSO, (p90 ?? MAX_AGREEMENT_TORSO / AGREEMENT_MARGIN) * AGREEMENT_MARGIN)),
    );
    const evidence = { takes: takes.length, heldOutGapBefore: round4(before), heldOutGapAfter: round4(after) };
    const earns = after < before && allIn < allBefore;
    return {
      exercise,
      takes: takes.length,
      status: earns ? ("adopt" as const) : ("hold" as const),
      why: earns
        ? `held out, the gap goes ${evidence.heldOutGapBefore} -> ${evidence.heldOutGapAfter} torso lengths`
        : `held out, the learned gap does not shrink the gap (${evidence.heldOutGapBefore} -> ${evidence.heldOutGapAfter})`,
      proposed: { jointOffsets: offsets, agreementMaxErrorTorso },
      evidence,
    };
  });
}

/** The newest version on record for a lift, as the combine takes it, or null. */
export function learnedSecondSkeletonFor(
  exercise: string | null | undefined,
  versions: readonly SecondSkeletonVersion[] = SECOND_SKELETON_VERSIONS,
): { version: string; jointOffsets: Record<string, { dx: number; dy: number }>; agreementMaxErrorTorso: number } | null {
  if (!exercise) return null;
  const mine = versions.filter((v) => v.exercise === exercise);
  const newest = mine[mine.length - 1];
  return newest ? { version: newest.id, jointOffsets: newest.jointOffsets, agreementMaxErrorTorso: newest.agreementMaxErrorTorso } : null;
}

// Runs of anything but a letter or digit become one hyphen: "Back Squat (High Bar)" -> "back-squat-high-bar-";
// "backsquat" has none to replace.
// https://regex101.com/?regex=%5B%5Ea-z0-9%5D%2B&flags=g&testString=back%20squat%20(high%20bar)
const NOT_LETTER_OR_DIGIT = /[^a-z0-9]+/g;
// A hyphen at either end: matches the trailing "-" of "back-squat-", nothing in "back-squat".
// https://regex101.com/?regex=%5E-%7C-%24&flags=g&testString=back-squat-
const EDGE_HYPHEN = /^-|-$/g;
const slug = (s: string) => s.toLowerCase().replace(NOT_LETTER_OR_DIGIT, "-").replace(EDGE_HYPHEN, "");

/** A new numbered version when a lift earned one and it differs from the one it runs on. */
export function nextSecondSkeletonVersion(
  l: SecondSkeletonLearning,
  date: string,
  versions: readonly SecondSkeletonVersion[] = SECOND_SKELETON_VERSIONS,
): SecondSkeletonVersion | null {
  if (l.status !== "adopt" || !l.proposed || !l.evidence) return null;
  const current = learnedSecondSkeletonFor(l.exercise, versions);
  if (current && JSON.stringify(current.jointOffsets) === JSON.stringify(l.proposed.jointOffsets) && current.agreementMaxErrorTorso === l.proposed.agreementMaxErrorTorso) {
    return null;
  }
  const n = versions.filter((v) => v.exercise === l.exercise).length + 1;
  return { id: `ss-${slug(l.exercise)}-v${n}`, exercise: l.exercise, date, ...l.proposed, evidence: l.evidence };
}
