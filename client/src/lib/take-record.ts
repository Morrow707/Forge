import type { ResolvedCameraTunables } from "@shared/camera-tunables-by-lift";
import { overwatchSettingsFor } from "@shared/overwatch-learning";

/** WHAT ONE TAKE WAS HANDED, FOR EVERY TRACKER (2026-12-11).
 *
 *  Scott: "Make every camera system work on every lift ... separate but equal ... changing
 *  something on a 40 yard dash doesn't accidentally change something on a 60 yard dash."
 *
 *  Each tracker dialog resolves its own record with `cameraTunablesFor(name, bucket, tracker)`
 *  (the ratchet in shared/every-tracker-reads-its-own-numbers.test.ts wants that call in the
 *  dialog itself). This turns that record into the two things every dialog then needs, the same
 *  way on all of them:
 *    - overwatch's three settings for THIS lift or drill: the newest learned version for its
 *      exact name when one exists, the record's own values otherwise. Sent to the phone at
 *      Record and at Stop. Only the bar dialog did this before; every other tracker ran on the
 *      phone's built-in defaults, which are the same numbers today, so no take changes.
 *    - the record itself for the export, so a capture says whose numbers it read.
 *  It decides nothing and gates nothing (Rule #1). */
export function overwatchForRecord(record: ResolvedCameraTunables): {
  arbiterTunables: { maxLockDistanceInYardsticks: number; maxPlateSizeInYardsticks: number; maxYardstickDeviationRatio: number };
  overwatchVersion: string;
} {
  const { settings, version } = overwatchSettingsFor(record.identity, record.values);
  return { arbiterTunables: settings, overwatchVersion: version };
}

/** The `calibration.liftRecord` and `calibration.overwatch` entries of a capture's diagnostics. */
export function recordDiagnostics(record: ResolvedCameraTunables, romBucket: string | null = null) {
  const { arbiterTunables, overwatchVersion } = overwatchForRecord(record);
  return {
    liftRecord: {
      identity: record.identity,
      tracker: record.tracker,
      romBucket,
      values: { ...record.values },
      sources: { ...record.sources },
    },
    overwatch: { version: overwatchVersion, settings: { ...arbiterTunables } },
  };
}
