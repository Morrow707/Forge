import { afterEach, describe, expect, it } from "vitest";
import legsFixture from "./__fixtures__/ovr-2026-12-17-export.json";
import upperFixture from "./__fixtures__/ovr-2026-12-15-export.json";
import legs from "./__fixtures__/legs-on-record-2026-12-17.json";
import upper from "./__fixtures__/upper-body-on-record-2026-12-15.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";

/* NOT THEORY (Scott, 2026-12-17: "can you test it so it's not theory? ... when I bench tomorrow,
 * we're not starting like 15% high on Monday for squats"). This makes a large bench-only change --
 * every rep cutoff and the scale and speed settings of the Bench Press record, all at once -- and
 * replays every locked take. The bench takes must move (or the change reached nothing and the test
 * proves nothing); every squat, RDL, press and row take must read exactly what it reads today. */
type Pin = { reps: number; romCm: number | null; mean: number | null; peak: number | null };
const LEG_PINS = legs.takes as Record<string, Pin>;
const UPPER_PINS = upper.takes as Record<string, Pin>;
const captures = [...legsFixture, ...upperFixture] as unknown as (StoredCapture & { setId: string })[];

const overrides = FITTED_OVERRIDES as Record<string, Record<string, number>>;
const benchBefore = { ...overrides["Bench Press"] };
const A_BIG_BENCH_ONLY_CHANGE = {
  phantomDurationRatio: 0.7,
  edgePhantomAmplitudeRatio: 0.8,
  phantomOvershootRatio: 1.2,
  isolatedRunMaxFraction: 0.6,
  driveOnsetFraction: 0.2,
  velocitySmoothingMs: 400,
  maxPeakToMeanRatio: 1.1,
  depthRulerUncertainty: 0.02,
};

function replay(id: string): Pin {
  const m = replayCapture(captures.find((c) => c.setId === id)!).metrics!;
  return { reps: m.repBreakdown.length, romCm: m.romCm, mean: m.meanVelocityMps, peak: m.peakVelocityMps };
}

describe("a bench-only change never moves another lift", () => {
  afterEach(() => {
    overrides["Bench Press"] = { ...benchBefore };
  });

  it("moves the bench and leaves every leg, press and row take exactly where it was", () => {
    overrides["Bench Press"] = { ...benchBefore, ...A_BIG_BENCH_ONLY_CHANGE };
    const benchIds = Object.keys(UPPER_PINS).filter((id) => id.includes("bench"));
    const benchMoved = benchIds.filter((id) => JSON.stringify(replay(id)) !== JSON.stringify(UPPER_PINS[id]));
    expect(benchMoved.length, "the change reached the bench").toBeGreaterThan(0);

    for (const [id, was] of Object.entries(LEG_PINS)) expect(replay(id), id).toEqual(was);
    for (const [id, was] of Object.entries(UPPER_PINS)) {
      if (!id.includes("bench")) expect(replay(id), id).toEqual(was);
    }
  });
});
