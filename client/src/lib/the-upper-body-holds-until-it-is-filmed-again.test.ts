import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-15-export.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import upper from "./__fixtures__/upper-body-on-record-2026-12-15.json";

/* THE UPPER BODY HOLDS UNTIL IT IS FILMED AGAIN. The sibling of
 * the-legs-hold-until-they-are-filmed-again.test.ts, for the bench, the dumbbell press and the
 * single-arm row as they were filmed on 2026-12-15 (Scott, 2026-12-17: "how do we make it so we
 * stop going in circles"). Every 12-15 take replays to the reps, range and speeds it reads today,
 * and the three lifts keep their own settings. A change that moves one goes red here: if it is
 * right, re-record the number and name the take and the amount in the commit. Never re-record
 * only to get green. */
const TAKES = upper.takes as Record<string, { reps: number; romCm: number; mean: number; peak: number }>;
const SETTINGS = upper.settings as Record<string, Record<string, number>>;

const captures = fixture as unknown as (StoredCapture & { setId: string })[];

describe("the upper-body takes of 2026-12-15 read the same until they are filmed again", () => {
  it.each(Object.entries(TAKES))("%s replays to the reps, range and speeds it read on 12-15", (id, was) => {
    const capture = captures.find((c) => c.setId === id)!;
    const m = replayCapture(capture).metrics!;
    expect({ reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps }, id).toEqual(was);
  });

  it.each(Object.entries(SETTINGS))("%s keeps its own settings", (lift, settings) => {
    expect(FITTED_OVERRIDES[lift as keyof typeof FITTED_OVERRIDES]).toEqual(settings);
  });
});
