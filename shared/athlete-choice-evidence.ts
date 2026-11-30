/** WHAT OVERWATCH LEARNS ABOUT CHOOSING THE ATHLETE, FROM THE TAKES THAT RECORD IT.
 *
 *  With several people in view the phone decides each frame which one is the athlete: the person
 *  with a hand at the object, else the same person as last frame (AvBodyTrackingPlugin.athlete).
 *  Every such frame is recorded in `recording.bodiesInView.choices` as
 *  [seconds, people, followed person's hand-to-object distance, nearest other person's, decided by],
 *  distances in the person's own shoulder widths, -1 when unknown.
 *
 *  This reads those rows and says how well the one number in the rule separates the two people:
 *  the distance inside which a hand counts as holding the object (1.0 shoulder widths, a stated
 *  guess). It proposes a value only when the recorded frames are separable and there are enough
 *  of them; it changes nothing by itself. Same shape as shared/overwatch-learning.ts: record,
 *  replay, adopt only on evidence. */

export const HOLDS_WITHIN_SHOULDER_WIDTHS = 1;
export const MIN_FRAMES_TO_PROPOSE = 200;
export const MIN_TAKES_TO_PROPOSE = 3;

export type ChoiceRow = readonly number[];

export type AthleteChoiceEvidence = {
  takes: number;
  framesWithSeveralPeople: number;
  /** Frames where both the followed person and another had a measured distance to the object. */
  framesBothMeasured: number;
  /** Of those, the share where the followed person was the nearer one. */
  followedWasNearerShare: number | null;
  /** The 90th percentile of the followed person's distance: where the athlete's hands really sit. */
  followedP90: number | null;
  /** The 10th percentile of the other person's distance: how close a bystander really comes. */
  otherP10: number | null;
  handoversByObject: number;
  handoversByCentre: number;
  /** A threshold between the two, when they are apart and the evidence is enough; else null. */
  proposedHoldsWithin: number | null;
  why: string;
};

const FOLLOWED = 2;
const OTHER = 3;
const DECIDED_BY = 4;
const BY_OBJECT = 1;
const BY_CENTRE = 2;

function quantile(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)))];
}

export function athleteChoiceEvidence(takes: readonly (readonly ChoiceRow[])[]): AthleteChoiceEvidence {
  const withRows = takes.filter((t) => t.length > 0);
  const rows = withRows.flat();
  const both = rows.filter((r) => r[FOLLOWED] >= 0 && r[OTHER] >= 0);
  const followed = both.map((r) => r[FOLLOWED]).sort((a, b) => a - b);
  const other = both.map((r) => r[OTHER]).sort((a, b) => a - b);
  const followedP90 = followed.length > 0 ? quantile(followed, 0.9) : null;
  const otherP10 = other.length > 0 ? quantile(other, 0.1) : null;
  const enough = withRows.length >= MIN_TAKES_TO_PROPOSE && both.length >= MIN_FRAMES_TO_PROPOSE;
  const separable = followedP90 != null && otherP10 != null && otherP10 > followedP90;
  const proposed = enough && separable ? Math.round(((followedP90 as number) + (otherP10 as number)) * 50) / 100 : null;
  return {
    takes: withRows.length,
    framesWithSeveralPeople: rows.length,
    framesBothMeasured: both.length,
    followedWasNearerShare: both.length > 0 ? both.filter((r) => r[FOLLOWED] <= r[OTHER]).length / both.length : null,
    followedP90,
    otherP10,
    handoversByObject: rows.filter((r) => r[DECIDED_BY] === BY_OBJECT).length,
    handoversByCentre: rows.filter((r) => r[DECIDED_BY] === BY_CENTRE).length,
    proposedHoldsWithin: proposed,
    why: !enough
      ? `recording, not deciding yet: ${withRows.length} take(s) and ${both.length} measured frame(s); needs ${MIN_TAKES_TO_PROPOSE} takes and ${MIN_FRAMES_TO_PROPOSE} frames`
      : !separable
        ? "the athlete's hands and the other person's overlap at the object on these takes; no distance separates them"
        : `the athlete's hands sit within ${followedP90} and the other person's stay beyond ${otherP10}`,
  };
}
