/** HOW A SEASON PROGRAM'S PRESCRIPTION IS WRITTEN ON A PUBLIC PAGE (2026-12-16).
 * One place, so the sport pages and the exercise pages write "3 × 5 · 75-80% 1RM · rest 2 min"
 * the same way. Only what the program prescribes, never more. */

const SECONDS_PER_MINUTE = 60;

/** "20 s", "2 min", "2 min 30 s". */
export function duration(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) return `${seconds} s`;
  const min = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = seconds % SECONDS_PER_MINUTE;
  return rest ? `${min} min ${rest} s` : `${min} min`;
}

type Amount = { sets: number | null; reps: string | null; seconds: number | null };

/** "3 × 5", "2 × 20 s", "1 × 10 each way". */
export function prescription(x: Amount): string {
  const amount = x.reps ?? (x.seconds != null ? duration(x.seconds) : null);
  if (x.sets != null && amount) return `${x.sets} × ${amount}`;
  if (amount) return amount;
  return x.sets != null ? `${x.sets} ×` : "";
}
