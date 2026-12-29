/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, it, expect } from "vitest";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { lidarStressByLift, rowWithLidarPushed } from "./lidar-stress";
import onRecord from "@shared/lidar-stress-on-record.json";

/* THE BAD-LIDAR STRESS TEST (2026-12-29). On 2026-12-28 LiDAR read the distance 30 to 45% wrong,
 * led the scale, and the squat saved -25% to +16%. The stress test replays every LiDAR take on
 * record with its reading pushed 30% long and short. A lift is GUARDED when that push moves its
 * average by no more than the line below; an unguarded lift is named, with why, so it cannot be
 * mistaken for a safe one. Re-record with `scripts/start-of-day.ts --write` when a round adds
 * takes or a rule changes, and say in the commit what moved. */
const GUARDED_WITHIN_POINTS = 3;
const stress = lidarStressByLift(ACCURACY_LEDGER);
const record = onRecord as { lifts: Record<string, { sets: number; today: number; pushedLong: number; pushedShort: number; worstMove: number }>; unguarded: Record<string, string> };

describe("the bad-LiDAR stress test", () => {
  it("is on record for every lift with LiDAR takes, and the record is today's", () => {
    expect(stress).toEqual(record.lifts);
  });

  it("the back squat, the RDL and the bench hold when LiDAR is 30% wrong", () => {
    for (const lift of ["Back Squat", "Romanian Deadlift", "Bench Press"]) {
      const s = stress[lift];
      expect(Math.max(s.pushedLong, s.pushedShort) - s.today, lift).toBeLessThanOrEqual(GUARDED_WITHIN_POINTS);
    }
  });

  it("every other lift is named as unguarded with its reason: none is unguarded by omission", () => {
    const unguarded = Object.entries(stress)
      .filter(([, s]) => Math.max(s.pushedLong, s.pushedShort) - s.today > GUARDED_WITHIN_POINTS)
      .map(([lift]) => lift)
      .sort();
    expect(Object.keys(record.unguarded).sort()).toEqual(unguarded);
    for (const [lift, why] of Object.entries(record.unguarded)) expect(why.length, lift).toBeGreaterThan(80);
  });

  it("pushing a row changes only its LiDAR reading and drops its depth-at-the-feet check", () => {
    const row = ACCURACY_LEDGER.find((r) => r.id === "2026-12-28-back-squat-set-1")!;
    const pushed = rowWithLidarPushed(row, 1.3);
    expect(pushed.lidarFeetDepthOverDistance).toBeUndefined();
    for (const c of row.candidates) {
      const after = pushed.candidates.find((p) => p.source === c.source)!.scaleX1000;
      expect(after / c.scaleX1000).toBeCloseTo(c.source === "lidar" ? 1.3 : 1, 6);
    }
  });
});
