/**
 * THE ORDER OF THE PROGRAM LIBRARY (2026-12-28).
 *
 * Scott: "I want favorites to show up at the top when they go to the library, so if they only have
 * one favorite it will be number one, then have it be alphabetical after that."
 *
 * Favorites first, then everything else; each group A to Z by name when nothing is typed in the
 * search. With a search typed, each group keeps the search's own best-first order, so the best
 * match among the favorites is still on top. Before this the list was newest first.
 */
export function orderProgramsForLibrary<T extends { id: number; name: string }>(
  programs: readonly T[],
  favoriteIds: ReadonlySet<number>,
  searching: boolean,
): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }) || a.id - b.id;
  const favorites = programs.filter((p) => favoriteIds.has(p.id));
  const others = programs.filter((p) => !favoriteIds.has(p.id));
  if (!searching) {
    favorites.sort(byName);
    others.sort(byName);
  }
  return [...favorites, ...others];
}
