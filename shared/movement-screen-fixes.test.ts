import { describe, it, expect } from "vitest";
import {
  asymmetryRuleFor,
  sidesAreAsymmetric,
  sideGap,
  yBalanceByLegLength,
  changeFromPrevious,
  Y_BALANCE_ANTERIOR_GAP_IN,
  MOVEMENT_SCREEN_ASYMMETRY_FLAG_PCT,
} from "./movement-screen";

const OWN_PCT = 8;
const SOME_GAP = 3;
const NO_GAP = 0;
// 30 vs 28 in: 2 in apart, past 1.6 in.
const LONG_REACH = 30;
const SHORT_REACH = 28;
const TWO_INCHES = 2;
// 100 vs 90: exactly 10% apart, which is not MORE than 10%.
const BIG = 100;
const TEN_PCT_LESS = 90;
const TEN_PCT = 10;
const IN_RULE = { unit: "in", threshold: Y_BALANCE_ANTERIOR_GAP_IN } as const;
const PCT_RULE = { unit: "pct", threshold: MOVEMENT_SCREEN_ASYMMETRY_FLAG_PCT } as const;

// A 32 in leg: 24 is 75%, 32 is 100%, 34 is 106.25%, composite 93.75.
const LEG = 32;
const REACH_ANTERIOR = 24;
const REACH_POSTEROMEDIAL = 32;
const REACH_POSTEROLATERAL = 34;
const PCT_ANTERIOR = 75;
const PCT_POSTEROMEDIAL = 100;
const PCT_POSTEROLATERAL = 106.3;
const COMPOSITE = 93.8;

const GRADE_LOW = 2;
const GRADE_HIGH = 3;
const REACH_BEFORE = 22;
const REACH_AFTER = 20;
const GAP_BEFORE = 12;
const GAP_AFTER = 5;
const GAP_CHANGE = GAP_AFTER - GAP_BEFORE;
const TIME_BEFORE = 30;
const TIME_AFTER = 40;

describe("side-to-side rule per test", () => {
  it("Y-Balance anterior uses an absolute gap, everything else 10% unless the test says otherwise", () => {
    expect(asymmetryRuleFor("y_balance_anterior")).toEqual(IN_RULE);
    expect(asymmetryRuleFor("single_leg_squat")).toEqual(PCT_RULE);
    expect(asymmetryRuleFor("y_balance_anterior", "pct", OWN_PCT)).toEqual({ unit: "pct", threshold: OWN_PCT });
  });
  it("an incomplete or invalid own rule falls back to the standard one", () => {
    expect(asymmetryRuleFor("hop", "in", null)).toEqual(PCT_RULE);
    expect(asymmetryRuleFor("hop", "feet", SOME_GAP)).toEqual(PCT_RULE);
    expect(asymmetryRuleFor("hop", "in", NO_GAP)).toEqual(PCT_RULE);
  });
  it("measures the gap in the rule's own unit", () => {
    expect(sideGap(IN_RULE, LONG_REACH, SHORT_REACH)).toBe(TWO_INCHES);
    expect(sideGap(PCT_RULE, BIG, TEN_PCT_LESS)).toBe(TEN_PCT);
    expect(sidesAreAsymmetric(PCT_RULE, BIG, TEN_PCT_LESS)).toBe(false);
    expect(sidesAreAsymmetric(IN_RULE, LONG_REACH, SHORT_REACH)).toBe(true);
    expect(sideGap(PCT_RULE, NO_GAP, NO_GAP)).toBe(NO_GAP);
  });
});

describe("Y-Balance by leg length", () => {
  const results = [
    { testKey: "y_balance_anterior", side: "right", scoreValue: REACH_ANTERIOR },
    { testKey: "y_balance_posteromedial", side: "right", scoreValue: REACH_POSTEROMEDIAL },
    { testKey: "y_balance_posterolateral", side: "right", scoreValue: REACH_POSTEROLATERAL },
  ];
  it("divides each reach by leg length and averages the three into the composite", () => {
    const [right] = yBalanceByLegLength(results, LEG);
    expect(right.side).toBe("right");
    expect(right.reachPct.map((r) => r.pct)).toEqual([PCT_ANTERIOR, PCT_POSTEROMEDIAL, PCT_POSTEROLATERAL]);
    expect(right.compositePct).toBe(COMPOSITE);
  });
  it("gives nothing without a leg length", () => {
    expect(yBalanceByLegLength(results, null)).toEqual([]);
    expect(yBalanceByLegLength(results, NO_GAP)).toEqual([]);
  });
});

describe("this screen against the last one", () => {
  it("a higher grade or a longer reach is better, a smaller gap is better, a time has no verdict", () => {
    expect(changeFromPrevious("grade_0_3", { scoreValue: GRADE_HIGH }, { scoreValue: GRADE_LOW, flagged: false }).direction).toBe("better");
    expect(changeFromPrevious("distance_in", { scoreValue: REACH_AFTER }, { scoreValue: REACH_BEFORE, flagged: false }).direction).toBe("worse");
    expect(changeFromPrevious("asymmetry_pct", { scoreValue: GAP_AFTER }, { scoreValue: GAP_BEFORE, flagged: true })).toMatchObject({
      direction: "better",
      change: GAP_CHANGE,
      wasFlagged: true,
    });
    expect(changeFromPrevious("time_sec", { scoreValue: TIME_AFTER }, { scoreValue: TIME_BEFORE, flagged: false }).direction).toBe("unknown");
    expect(changeFromPrevious("grade_0_3", { scoreValue: GRADE_LOW }, { scoreValue: GRADE_LOW, flagged: false }).direction).toBe("same");
  });
});
