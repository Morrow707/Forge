import { describe, expect, it } from "vitest";
import { athleteChoiceEvidence, MIN_FRAMES_TO_PROPOSE } from "./athlete-choice-evidence";

const frame = (followed: number, other: number, decidedBy = 0) => [1, 2, followed, other, decidedBy];

describe("what overwatch learns about choosing the athlete", () => {
  it("with no recorded take it says it is recording, and proposes nothing", () => {
    const e = athleteChoiceEvidence([[], []]);
    expect(e.takes).toBe(0);
    expect(e.proposedHoldsWithin).toBeNull();
    expect(e.why).toContain("recording, not deciding yet");
  });

  it("one take is never enough, however clean", () => {
    const take = Array.from({ length: MIN_FRAMES_TO_PROPOSE * 2 }, () => frame(0.2, 3));
    expect(athleteChoiceEvidence([take]).proposedHoldsWithin).toBeNull();
  });

  it("three separable takes propose the middle of the gap", () => {
    const take = Array.from({ length: 100 }, (_, i) => frame(0.1 + (i % 5) * 0.05, 2.5 + (i % 4) * 0.2));
    const e = athleteChoiceEvidence([take, take, take]);
    expect(e.followedWasNearerShare).toBe(1);
    expect(e.followedP90).toBeCloseTo(0.3, 5);
    expect(e.otherP10).toBeCloseTo(2.5, 5);
    expect(e.proposedHoldsWithin).toBeCloseTo(1.4, 5);
  });

  it("a spotter whose hands overlap the athlete's proposes nothing and says why", () => {
    const take = Array.from({ length: 100 }, (_, i) => frame(0.2 + (i % 10) * 0.1, 0.3 + (i % 10) * 0.1));
    const e = athleteChoiceEvidence([take, take, take]);
    expect(e.proposedHoldsWithin).toBeNull();
    expect(e.why).toContain("overlap");
  });

  it("frames where a distance is unknown are counted and left out of the measure", () => {
    const e = athleteChoiceEvidence([[frame(-1, 2), frame(0.2, -1), frame(0.2, 2, 1), frame(0.2, 2, 2)]]);
    expect(e.framesWithSeveralPeople).toBe(4);
    expect(e.framesBothMeasured).toBe(2);
    expect(e.handoversByObject).toBe(1);
    expect(e.handoversByCentre).toBe(1);
  });
});
