/** The day a `?date=YYYY-MM-DD` link asks the calendar to open on, read as a local date (a bare
 * ISO date handed to `new Date` is UTC midnight, which is the day before west of Greenwich). */
export function linkedCalendarDate(search: string): Date | null {
  const raw = new URLSearchParams(search).get("date");
  const m = raw ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
