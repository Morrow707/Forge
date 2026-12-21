/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { describe, expect, it } from "vitest";
import { MIN_TAKES_TO_LEARN, TRUST_GRID, learnHandoffTrust, type LearnableTake, type TrustSetting } from "./frame-handoff-learning";

/** How overwatch's frame-by-frame rule gets smarter between takes (Scott, 2026-12-21). */
const NOW: TrustSetting = { handTrust: 1, objectTrust: 1 };
/** A take whose range is right when the object is trusted more than the hands, and `off` points out otherwise. */
const take = (id: string, off: number, noise = 0): LearnableTake => ({
  id,
  sensorRomCm: 40,
  romAt: (t) => 40 * (1 + (t.objectTrust > t.handTrust ? noise : off) / 100),
});

describe("a lift's trust in each source is learned from its own takes beside the sensor", () => {
  it("tries each source from half as trusted to half again as trusted", () => {
    expect(TRUST_GRID).toHaveLength(25);
    expect(TRUST_GRID).toContainEqual(NOW);
  });

  it("says it is only recording until a lift has three takes", () => {
    expect(learnHandoffTrust([], NOW).adopt).toBe(false);
    const two = learnHandoffTrust([take("a", 10), take("b", 12)], NOW);
    expect(two.adopt).toBe(false);
    expect(two.because).toContain(`2 of ${MIN_TAKES_TO_LEARN}`);
  });

  it("adopts a trust that reads every take closer, on all of them and held out", () => {
    const learned = learnHandoffTrust([take("a", 10, 1), take("b", 12, 0.5), take("c", 9, 1.5), take("d", 11, 1)], NOW);
    expect(learned.adopt).toBe(true);
    expect(learned.best!.objectTrust).toBeGreaterThan(learned.best!.handTrust);
    expect(learned.heldOutErrorPct!).toBeLessThan(learned.currentErrorPct!);
  });

  it("keeps the trust on record when a change helps one take and not the others", () => {
    const helpsOnlyOne: LearnableTake[] = [
      take("a", 10, 1),
      { id: "b", sensorRomCm: 40, romAt: (t) => 40 * (t.objectTrust > t.handTrust ? 1.12 : 1.0) },
      { id: "c", sensorRomCm: 40, romAt: (t) => 40 * (t.objectTrust > t.handTrust ? 1.12 : 1.0) },
    ];
    expect(learnHandoffTrust(helpsOnlyOne, NOW).adopt).toBe(false);
  });

  it("never adopts a trust at which a take reads nothing", () => {
    const blank: LearnableTake[] = ["a", "b", "c"].map((id) => ({ id, sensorRomCm: 40, romAt: (t) => (t.handTrust === 1 && t.objectTrust === 1 ? 44 : null) }));
    const learned = learnHandoffTrust(blank, NOW);
    expect(learned.adopt).toBe(false);
    expect(learned.best).toEqual(NOW);
  });
});
