/**
 * THE BOX A JUMP IS FILMED ONTO: the one typed on the set being filmed, and when that set's own box
 * is blank, the box of another set (2026-12-21). The fallback used to apply only when the set had
 * no row at all. On the 12-21 box jumps set 2's row existed with no box typed on it, so the take
 * was read with no box: no box ruler, and a 61cm jump reported at 82.7cm. The athlete jumps onto
 * the same box all set, so the nearest earlier set with a box typed is used, then any set with one.
 */
export type BoxHeightUnit = "in" | "m";

const INCHES_PER_METRE = 39.3701;

export function boxHeightInchesFromSets(
  sets: { setNumber: number; boxHeight: string | null; boxHeightUnit: BoxHeightUnit | null }[],
  setNumber: number | null,
): number | null {
  const inches = (row: { boxHeight: string | null; boxHeightUnit: BoxHeightUnit | null } | undefined) => {
    const value = row?.boxHeight ? Number.parseFloat(row.boxHeight) : Number.NaN;
    if (!Number.isFinite(value) || value <= 0) return null;
    return row?.boxHeightUnit === "m" ? value * INCHES_PER_METRE : value;
  };
  const own = inches(sets.find((s) => s.setNumber === setNumber));
  if (own != null) return own;
  const typed = sets.filter((s) => inches(s) != null);
  const before = typed.filter((s) => setNumber != null && s.setNumber < setNumber).sort((a, b) => b.setNumber - a.setNumber)[0];
  return inches(before ?? typed[0]);
}
