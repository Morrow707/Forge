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
