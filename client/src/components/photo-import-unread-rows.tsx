import type { QueryClient } from "@tanstack/react-query";
import { useT } from "@/i18n";

const ROSTER_PREFIX = "/api/coach/roster";

/**
 * Everything under the coach's roster is stale after a sheet is applied: the list itself and every
 * per-athlete panel (`/api/coach/roster/21/testing-data-import`, body metrics, injuries). A query
 * key is matched element by element, so invalidating ["/api/coach/roster"] alone left each
 * athlete's panel showing the old rows until its own timer ran out.
 */
export function invalidateRosterData(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (query) => {
      const first = query.queryKey[0];
      return typeof first === "string" && first.startsWith(ROSTER_PREFIX);
    },
  });
}

/** Lines of the sheet the reader could not make a row out of, named, so a shorter list is never silent. */
export function PhotoImportUnreadRows({ names }: { names: string[] | undefined }) {
  const t = useT();
  if (!names || names.length === 0) return null;
  return (
    <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs" data-testid="photo-import-unread">
      {t.plural(
        names.length,
        "{count} line on the sheet could not be read and is not below: {names}. Add it by hand.",
        "{count} lines on the sheet could not be read and are not below: {names}. Add them by hand.",
        { names: names.join(", ") },
      )}
    </p>
  );
}
