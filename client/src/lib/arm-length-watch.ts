/**
 * AN ARM DOES NOT CHANGE LENGTH: THE WRIST THAT SAYS IT DID IS THE ONE THAT IS WRONG (2026-12-14).
 *
 * Scott, on a Romanian deadlift that read 14% short of the OVR: "We know the length of my wrists,
 * we have been measuring every take or so, so if it's too short, something is obviously wrong and
 * can't be trusted, why didn't overwatch catch this".
 *
 * On that take the bar point was the middle of the two wrists. At the bottom of each pull the
 * right wrist was seen at 0.14-0.3 visibility and read 15-20cm up the arm: its shoulder-to-wrist
 * length was 42-50cm while the left arm, seen at 0.8-0.9, kept its 62-68cm. Nothing compared the
 * two, so the middle of a right wrist and a wrong wrist was traced, and five of eight reps lost
 * a tenth to a third of their travel.
 *
 * The check is the body's own constancy, the same kind overwatch already makes on the grip span:
 *
 *   - Both hands hold one bar, so the two arms bend and foreshorten TOGETHER. The ratio of the
 *     right arm's length to the left's is therefore steady through a rep, whatever the lift,
 *     and it is a ratio: no scale, no pixels, the same at any distance or zoom.
 *   - The take teaches its own normal ratio from the frames it has seen. A frame whose ratio
 *     sits further from that than the allowed mismatch has one wrist in the wrong place.
 *   - The wrist blamed is the one whose arm is further from ITS OWN usual length.
 *   - A refused frame never joins the history it was judged against.
 *
 * It refuses a WRIST on a FRAME, never a take: the caller builds the bar point from the other
 * hand, carried to the middle of the bar the way a hidden hand already is.
 */

/** The shared record's value: the check runs, is counted, and refuses nothing. */
export const ARM_LENGTH_RECORD_ONLY = 0;

/** The mismatch a lift that has not earned the check is COUNTED against, so its takes say what
 *  the check would have done. The Romanian deadlift's own line, from its 2026-12-14 take. */
export const ARM_LENGTH_RECORD_LINE = 0.15;

/** Frames with both arms seen before the take's own ratio is trusted. Half a second. */
export const MIN_ARM_RATIO_FRAMES = 15;

/** How many recent frames the take's normal is read from. About ten seconds at the stride. */
const HISTORY_FRAMES = 300;
const HALF = 2;

export type ArmSide = "left" | "right";

export type ArmLengthVerdict = {
  /** The wrist that cannot be where it was read, or null when the arms agree. */
  suspect: ArmSide | null;
  /** How far this frame's right/left ratio sat from the take's own, as a fraction. */
  mismatch: number | null;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / HALF)];
}

export class ArmLengthWatch {
  private readonly ratios: number[] = [];
  private readonly left: number[] = [];
  private readonly right: number[] = [];

  /** Frames judged so far that taught the take's normal. */
  get framesLearned(): number {
    return this.ratios.length;
  }

  /** The take's own right-over-left arm ratio, once it has one. */
  get usualRatio(): number | null {
    return this.ratios.length >= MIN_ARM_RATIO_FRAMES ? median(this.ratios) : null;
  }

  /**
   * One frame's two shoulder-to-wrist lengths, in any one unit. `maxMismatch` is the fraction the
   * ratio may sit from the take's own before a wrist is suspect.
   */
  judge(leftArm: number, rightArm: number, maxMismatch: number): ArmLengthVerdict {
    if (!(leftArm > 0) || !(rightArm > 0) || !(maxMismatch > 0)) return { suspect: null, mismatch: null };
    const ratio = rightArm / leftArm;
    const usual = this.usualRatio;
    if (usual == null) {
      this.learn(ratio, leftArm, rightArm);
      return { suspect: null, mismatch: null };
    }
    const mismatch = Math.abs(ratio / usual - 1);
    if (mismatch <= maxMismatch) {
      this.learn(ratio, leftArm, rightArm);
      return { suspect: null, mismatch };
    }
    const leftOff = Math.abs(leftArm / median(this.left) - 1);
    const rightOff = Math.abs(rightArm / median(this.right) - 1);
    return { suspect: rightOff >= leftOff ? "right" : "left", mismatch };
  }

  private learn(ratio: number, leftArm: number, rightArm: number): void {
    this.ratios.push(ratio);
    this.left.push(leftArm);
    this.right.push(rightArm);
    if (this.ratios.length > HISTORY_FRAMES) {
      this.ratios.shift();
      this.left.shift();
      this.right.shift();
    }
  }
}
