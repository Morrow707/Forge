/**
 * THE DEPTH NOTE (Scott, 2026-12-17: "Hey we noticed you were 6 inches higher this week on back
 * squat ... technically we already do because we record ROM").
 *
 * One line under a filmed exercise: today's range of motion against the last session of the SAME
 * exercise (a box squat is never compared with a back squat; they are different exercises). It
 * says something only when the change is bigger than the camera's own take-to-take scatter, so a
 * note is a change in the lifting and not noise in the measurement. Every camera number carries
 * the accuracy caveat, and so does this line.
 *
 * The two floors: the change must be at least MIN_CHANGE_FRACTION of last time's range AND at
 * least MIN_CHANGE_CM. The squat reads within about 4% of the sensor, while one bench session has
 * read 26% apart from the next with nothing changed (Rule #6), so 15% keeps the bench quiet on
 * noise and still catches Scott's six inches on a 74cm squat (20%).
 */

export const MIN_CHANGE_FRACTION = 0.15;
export const MIN_CHANGE_CM = 5;
const CM_PER_INCH = 2.54;

export type DepthNote = {
  direction: "less" | "more";
  /** The change, rounded, in the reader's unit. */
  amount: number;
  unit: "in" | "cm";
  todayCm: number;
  previousCm: number;
  previousDate: string;
};

/** The set average of the filmed sets that carry a range, or null when none does. */
export function averageRomCm(sets: { romCm?: number | null }[]): number | null {
  const roms = sets.map((s) => s.romCm).filter((r): r is number => typeof r === "number" && r > 0);
  if (roms.length === 0) return null;
  return roms.reduce((sum, r) => sum + r, 0) / roms.length;
}

export function depthNoteFor(
  todayCm: number | null,
  previous: { date: string; romCm: number } | null,
  unit: "in" | "cm",
): DepthNote | null {
  if (todayCm == null || !previous || !(previous.romCm > 0) || !(todayCm > 0)) return null;
  const changeCm = todayCm - previous.romCm;
  const size = Math.abs(changeCm);
  if (size < MIN_CHANGE_CM || size < previous.romCm * MIN_CHANGE_FRACTION) return null;
  return {
    direction: changeCm < 0 ? "less" : "more",
    amount: Math.round(unit === "in" ? size / CM_PER_INCH : size),
    unit,
    todayCm,
    previousCm: previous.romCm,
    previousDate: previous.date,
  };
}
