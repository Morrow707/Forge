import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/ovr-2026-12-17-export.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import legs from "./__fixtures__/legs-on-record-2026-12-17.json";

/* THE LEGS HOLD UNTIL THEY ARE FILMED AGAIN (Scott, 2026-12-17, after round forty-two: "We won't
 * hit legs again until Monday so make sure the fixes you did today last until Monday. They haven't
 * been and we've been going in circles").
 *
 * Why fixes have not lasted: the rep segmenter, the count-trim, the scale blend and the smoothing
 * are SHARED, so an upper-body round that changes one of them moves the squat, the RDL and the box
 * jump too, and nothing said so until the next leg day read differently. The ledger pins each
 * take's SCALE; nothing pinned the reps, the range and the speeds a replay of the leg takes gives.
 *
 * This pins them: every bar take of 12-17 replays to exactly the reps, range, mean and peak it
 * reads today, and the three leg lifts keep their own settings. A change that moves any of them
 * goes red here. That is not a veto (RULE #7): if the change is right, re-record the number below
 * and say in the commit which leg take it moved and by how much, so Monday's comparison starts from
 * a known place. Box jump counts are pinned in round-forty-two.test.ts. */
/** Today's replayed leg numbers and the leg lifts' own settings. Data, so in a file beside the fixtures. */
const TODAY = legs.takes as Record<string, { reps: number; romCm: number; mean: number; peak: number }>;
const LEG_SETTINGS = legs.settings as Record<string, Record<string, number>>;

const captures = fixture as unknown as (StoredCapture & { setId: string })[];

describe("the leg takes of 2026-12-17 read the same until legs are filmed again", () => {
  it.each(Object.entries(TODAY))("%s replays to the reps, range and speeds it read on 12-17", (id, was) => {
    const capture = captures.find((c) => c.setId === id)!;
    const m = replayCapture(capture).metrics!;
    expect({ reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps }, id).toEqual(was);
  });

  it.each(Object.entries(LEG_SETTINGS))("%s keeps its own settings", (lift, settings) => {
    expect(FITTED_OVERRIDES[lift as keyof typeof FITTED_OVERRIDES]).toEqual(settings);
  });
});
