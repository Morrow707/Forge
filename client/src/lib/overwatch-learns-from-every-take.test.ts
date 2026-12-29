/**
 * OVERWATCH LEARNS FROM EVERY TAKE, BECAUSE ITS REPLAY NOW REPRODUCES WHAT THE PHONE DID (round twenty-six, 2026-11-24).
 *
 * The replay re-judges overwatch's three checks and puts the plate into the vote. The phone also
 * refuses a plate for reasons the frame log does not carry, so on the 11-23 RDL set 2 the replay
 * read +102% at the very settings the phone ran (the phone read about -6%) and the learner
 * proposed a new RDL version against a take that never happened. Scott: "should it learn why it was
 * wrong and be able to teach the others?" -- so the replay follows the phone's pipeline (the plate only
 * where the phone admitted one, the bones' vote, the ledger's own live replay) and carries its measured
 * plate miss on each take, and the guard below names any take it still cannot reproduce.
 */
import { describe, expect, it } from "vitest";
import { MIN_HELD_OUT_GAIN_PCT } from "@shared/overwatch-learning";
import { learnableTakes, MAX_REPLAY_DISAGREEMENT_PCT, overwatchLearnings, unreproducibleTakes } from "./overwatch-learning-score";

describe("overwatch learns only from takes it can replay", () => {
  it("replays the RDL take whose plate the phone refused as the phone read it, and learns from it", () => {
    expect(unreproducibleTakes().map((u) => u.id)).not.toContain("2026-11-23-romanian-deadlift-set-2");
    expect(learnableTakes().map((t) => t.id)).toContain("2026-11-23-romanian-deadlift-set-2");
  });

  it("learns from every take that carries overwatch's record: a replay's miss is carried, not a reason to drop it", () => {
    expect(unreproducibleTakes()).toEqual([]);
    expect(MAX_REPLAY_DISAGREEMENT_PCT).toBeGreaterThan(0);
  });

  it("leaves every unreproducible take out of what it learns from", () => {
    const left = new Set(unreproducibleTakes().map((u) => u.id));
    for (const t of learnableTakes()) expect(left.has(t.id)).toBe(false);
  });

  // The replay re-runs every recorded take, so its time grows with each round (6s with 12-17's five
  // RDL sets in); the default 5s is a fixed limit on a growing job.
  it("proposes no RDL version from that mismatch", () => {
    const rdl = overwatchLearnings().find((l) => l.exercise === "Romanian Deadlift");
    expect(rdl?.status).not.toBe("adopt");
    // 2026-12-29: with the ledger's replay taking its blend through the lift's own outvote line,
    // the learner finds an RDL setting 0.47 of a point better on all 20 takes and 0.07 held out.
    // That is held, by the least-gain rule, and reported with its numbers.
    expect(rdl?.why).toMatch(/held out/);
    expect((rdl?.currentMeanAbsPct ?? 0) - (rdl?.heldOutMeanAbsPct ?? 0)).toBeLessThan(MIN_HELD_OUT_GAIN_PCT);
  }, 90_000); // 30s timed out in the whole-suite run on 2026-12-28 (it passes alone in seconds)
});

describe("a take is replayed at the settings it was filmed with", () => {
  // 2026-12-29: the replay corrected every take against the lift's CURRENT settings, which is the
  // filmed settings only while a lift has never had a version. The first version ever written (the
  // RDL's, backed out the same hour) made the learner propose the same change again at a tie.
  it("after a version is adopted the learner's baseline is that version's own result, and it does not adopt again", async () => {
    const { learnLift } = await import("@shared/overwatch-learning");
    const { currentOverwatchSettings } = await import("./overwatch-learning-score");
    const lift = "Romanian Deadlift";
    const takes = learnableTakes().filter((t) => t.exercise === lift);
    const first = learnLift(lift, takes, currentOverwatchSettings(lift));
    expect(first.proposed).not.toBeNull();
    const second = learnLift(lift, takes, first.proposed!);
    expect(second.currentMeanAbsPct).toBeCloseTo(first.proposedMeanAbsPct!, 6);
    expect(second.status).not.toBe("adopt");
  }, 90_000);

  it("a setting that changes which boxes are kept moves the take; calling it the filmed setting hides the move", async () => {
    const { takesWithLogs, errorPctWithOverwatch } = await import("./overwatch-learning-score");
    const take = takesWithLogs().find((t) => t.row.id === "2026-12-07-romanian-deadlift")!;
    const proposed = { maxLockDistanceInYardsticks: 1.5, maxPlateSizeInYardsticks: 1.6, maxYardstickDeviationRatio: 1.75 };
    const asFilmed = errorPctWithOverwatch(take.row, take.log, take.filmedAt, take.filmedAt)!;
    expect(asFilmed).toBeCloseTo(take.row.liveErrorPct, 1);
    const moved = errorPctWithOverwatch(take.row, take.log, proposed, take.filmedAt)!;
    expect(Math.abs(moved - asFilmed)).toBeGreaterThan(5);
    // The old replay, once `proposed` was the lift's current setting, corrected against it and
    // read the take exactly where it shipped: the change it had just made was invisible to it.
    expect(errorPctWithOverwatch(take.row, take.log, proposed, proposed)!).toBeCloseTo(asFilmed, 6);
  }, 90_000);
});
