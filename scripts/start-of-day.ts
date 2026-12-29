/* WHERE EACH LIFT SHOULD START TODAY, AND WHAT HAPPENS IF LIDAR IS WRONG.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/start-of-day.ts
 *
 * Scott, 2026-12-28, after a leg day that started 20% off: "we should have started at 5% and below,
 * why didn't we". Run before a filming day. For every lift with sensor-paired takes it prints:
 *  - the last session's takes through TODAY'S rules (what the day should start at if the phone
 *    reads the same things it read last time),
 *  - the lift's average over every set on record,
 *  - the bad-LiDAR stress test (lidar-stress.ts): the same takes with LiDAR pushed 30% long and
 *    30% short. A lift that moves far there has no guard, and its day can start anywhere.
 * It reads the ledger only. With --write it re-records the stress numbers
 * (shared/lidar-stress-on-record.json), which lidar-stress.test.ts holds. */
import { readFileSync, writeFileSync } from "node:fs";
import { ACCURACY_LEDGER } from "../shared/accuracy-ledger";
import { errorPctFor } from "../client/src/lib/ledger-replay";
import { lidarStressByLift } from "../client/src/lib/lidar-stress";

const GUARDED_WITHIN_POINTS = 3;
const RECORD = new URL("../shared/lidar-stress-on-record.json", import.meta.url);
const meanAbs = (xs: number[]) => xs.reduce((sum, x) => sum + Math.abs(x), 0) / xs.length;
const stress = lidarStressByLift(ACCURACY_LEDGER);
const lifts = [...new Set(ACCURACY_LEDGER.map((r) => r.exercise))].sort();
console.log("lift | sets | all-sets average | last session (date, sets, average, worst) | LiDAR +30% / -30% | guard");
for (const lift of lifts) {
  const rows = ACCURACY_LEDGER.filter((r) => r.exercise === lift);
  const lastDate = rows.map((r) => r.date).sort().at(-1) as string;
  const last = rows.filter((r) => r.date === lastDate).map((r) => errorPctFor(r));
  const s = stress[lift];
  const guard = !s
    ? "no LiDAR takes on record"
    : Math.max(s.pushedLong, s.pushedShort) - s.today <= GUARDED_WITHIN_POINTS
      ? "holds"
      : "NO GUARD: a bad floor scan moves this lift";
  console.log(
    `${lift.padEnd(26)} ${String(rows.length).padStart(3)}  ${meanAbs(rows.map((r) => errorPctFor(r))).toFixed(2).padStart(6)}%  | ${lastDate} ${last.length} sets ${meanAbs(last).toFixed(2)}% worst ${Math.max(...last.map(Math.abs)).toFixed(1)}% | ${s ? `${s.pushedLong.toFixed(1)}% / ${s.pushedShort.toFixed(1)}%` : "-"} | ${guard}`,
  );
}

if (process.argv.includes("--write")) {
  const before = JSON.parse(readFileSync(RECORD, "utf8")) as { unguarded: Record<string, string> };
  writeFileSync(RECORD, `${JSON.stringify({ lifts: stress, unguarded: before.unguarded }, null, 2)}\n`);
  console.log("wrote shared/lidar-stress-on-record.json");
}
