/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import capturesFixture from "./__fixtures__/ovr-2026-12-29-export.json";
import upper from "./__fixtures__/upper-body-on-record-2026-12-29.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";

/* THE UPPER BODY OF 2026-12-29 HOLDS UNTIL IT IS FILMED AGAIN.
 *
 * Round forty-seven: five sets of Bench Press, five of Dumbbell Shoulder Press and five pairs of the
 * Single-Arm Dumbbell Row (right arm filmed first), build 1020 at 1x, beside the OVR, filmed into
 * low sun through an open door on purpose (Scott: "we should still be able to get a picture").
 * Sets 1-2 of each lift in a jacket. Nothing is left out.
 *
 * All twenty takes are pinned at what today's pipeline reads from their stored traces, as filmed,
 * and the three lifts' own settings are pinned beside them. The five bench takes are pinned at
 * what their traces read (the hands, short of the travel; two at 3 reps of 8), not at what would
 * be right: what the bench reads from its saved clip with its own detector is not in a stored
 * trace. A change that moves one goes red here: if it is right, re-record the number and name the
 * take and the amount in the commit. Never re-record only to get green. The 12-22, 12-18 and
 * 12-15 upper-body pins and the leg pins stay beside this one. */
const TAKES = upper.takes as Record<string, { reps: number; romCm: number; mean: number; peak: number }>;
const SETTINGS = upper.settings as Record<string, Record<string, number>>;
const captures = Object.values(capturesFixture as unknown as Record<string, StoredCapture & { setId: string }>);

function readToday(capture: StoredCapture) {
  const m = replayCapture(capture).metrics!;
  return { reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps };
}

describe("the upper-body takes of 2026-12-29 read the same until they are filmed again", () => {
  it("pins all twenty", () => {
    expect(Object.keys(TAKES)).toHaveLength(20);
    expect(captures.map((c) => c.setId).sort()).toEqual(Object.keys(TAKES).sort());
  });

  it.each(Object.entries(TAKES))("%s reads the reps, range and speeds on record", (id, was) => {
    expect(readToday(captures.find((c) => c.setId === id)!), id).toEqual(was);
  });

  it.each(Object.entries(SETTINGS))("%s keeps its own settings", (lift, settings) => {
    expect(FITTED_OVERRIDES[lift as keyof typeof FITTED_OVERRIDES]).toEqual(settings);
  });

  it("every press and every row take counts 8 of 8, except the row take with a second person across it", () => {
    Object.entries(TAKES)
      .filter(([id]) => !id.includes("bench") && id !== "2026-12-29-single-arm-row-set-7-right")
      .forEach(([id, take]) => expect(take.reps, id).toBe(8));
    expect(TAKES["2026-12-29-single-arm-row-set-7-right"].reps).toBe(4);
  });
});
