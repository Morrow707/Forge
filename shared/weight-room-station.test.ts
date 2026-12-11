/** The weight room station's shared rules (2026-12-10): the practice code, the plate pad, the
 * kinds of lift, blocks and names. Every expectation is a case Scott described or the mock shows. */
import { describe, expect, it } from "vitest";
import {
  BARS,
  PLATES,
  blocksOf,
  clampBlock,
  cleanPrefix,
  digitsFrom,
  estimatedMax,
  formatCode,
  liftKind,
  loadedWeight,
  parseCode,
  platesFor,
  prefixFromName,
  programmedCount,
  stationNames,
  tapPlate,
  targetWeight,
  warmupSets,
  withDayChanges,
  type StationLift,
} from "./weight-room-station";

const BAR = BARS.lbs[0].weight;
const LB = PLATES.lbs;
const lift = (exerciseId: number, supersetGroup: string | null, extra: Partial<StationLift> = {}) => ({
  exerciseId,
  name: `Lift ${exerciseId}`,
  kind: "bar" as const,
  sets: 4, // eslint-disable-line ts-patterns/no-magic-numbers -- a four-set prescription
  reps: "5",
  prescribed: "75%",
  supersetGroup,
  ...extra,
});

describe("the practice code", () => {
  it("is three letters and four numbers, typed with or without the dash", () => {
    expect(parseCode("CAL-5786")).toEqual({ prefix: "CAL", digits: "5786" });
    expect(parseCode(" cal5786 ")).toEqual({ prefix: "CAL", digits: "5786" });
    expect(parseCode("CAL-578")).toBeNull();
    expect(parseCode("5786")).toBeNull();
    expect(formatCode("FSU", "3561")).toBe("FSU-3561");
  });

  it("takes the coach's letters, or the first three of the team's name", () => {
    expect(cleanPrefix("fsu")).toBe("FSU");
    expect(cleanPrefix("F5U")).toBeNull();
    expect(cleanPrefix("CALS")).toBeNull();
    expect(prefixFromName("Cal Football")).toBe("CAL");
    expect(prefixFromName("A1")).toBe("AXX");
  });

  it("makes four digits that never start with zero", () => {
    expect(digitsFrom(0)).toBe("1000");
    expect(digitsFrom(0.999999)).toBe("9999"); // eslint-disable-line ts-patterns/no-magic-numbers -- the top of the random range
  });
});

describe("the plate pad", () => {
  it("adds a plate to each side on Load and takes one off on Deload", () => {
    const loaded = tapPlate(tapPlate([], LB[0], "load"), LB[2], "load");
    expect(loaded).toEqual([LB[0], LB[2]]);
    expect(loadedWeight(BAR, loaded)).toBe(BAR + 2 * (LB[0] + LB[2])); // eslint-disable-line ts-patterns/no-magic-numbers -- both sides
    expect(tapPlate(loaded, LB[2], "deload")).toEqual([LB[0]]);
    // Taking off a plate that is not on the bar changes nothing.
    expect(tapPlate(loaded, LB[1], "deload")).toEqual(loaded);
  });

  it("shows what to load for a typed weight: the nearest load at or under it", () => {
    expect(platesFor(210, BAR, LB)).toEqual([45, 35, 2.5]); // eslint-disable-line ts-patterns/no-magic-numbers -- the mock's 210 on a 45 bar
    expect(platesFor(BAR, BAR, LB)).toEqual([]);
    expect(platesFor(212, BAR, LB)).toEqual([45, 35, 2.5]); // eslint-disable-line ts-patterns/no-magic-numbers -- 212 cannot be loaded; 210 can
  });

  it("builds warm-ups under the working weight, each heavier than the last", () => {
    const sets = warmupSets(210, BAR, "lbs"); // eslint-disable-line ts-patterns/no-magic-numbers -- the mock's working weight
    expect(sets.map((s) => s.weight)).toEqual([85, 125, 170]); // eslint-disable-line ts-patterns/no-magic-numbers -- the mock's warm-up panel
    expect(warmupSets(BAR, BAR, "lbs")).toEqual([]);
  });
});

describe("kinds of lift and where the weight opens", () => {
  it("reads the kind from the equipment and the prescription", () => {
    expect(liftKind("Barbell", "5")).toBe("bar");
    expect(liftKind("Dumbbell", "8")).toBe("db");
    expect(liftKind("Bodyweight", "10")).toBe("bw");
    expect(liftKind("Bodyweight", "30s")).toBe("time");
  });

  it("opens reps at what the coach programmed", () => {
    expect(programmedCount("5")).toBe(5); // eslint-disable-line ts-patterns/no-magic-numbers -- five programmed
    expect(programmedCount("8-10")).toBe(8); // eslint-disable-line ts-patterns/no-magic-numbers -- the low end of a range
    expect(programmedCount("AMRAP")).toBe(0);
  });

  it("opens the weight at the plain load, or the percent of the best, or nothing with no max", () => {
    expect(targetWeight("185", null, "lbs")).toBe(185); // eslint-disable-line ts-patterns/no-magic-numbers -- a plain load
    expect(targetWeight("75%", 280, "lbs")).toBe(210); // eslint-disable-line ts-patterns/no-magic-numbers -- the mock's 75 percent of 280
    expect(targetWeight("75%", null, "lbs")).toBeNull();
    expect(targetWeight(null, 280, "lbs")).toBeNull(); // eslint-disable-line ts-patterns/no-magic-numbers -- a max with no prescription
  });

  it("estimates a max only from twelve reps or fewer", () => {
    expect(estimatedMax(200, 1)).toBe(200); // eslint-disable-line ts-patterns/no-magic-numbers -- a single is its own max
    expect(estimatedMax(200, 13)).toBeNull(); // eslint-disable-line ts-patterns/no-magic-numbers -- past the cap
  });
});

describe("blocks", () => {
  it("makes one block per lift and one block for a superset", () => {
    const blocks = blocksOf([lift(1, null), lift(2, "A"), lift(3, "A"), lift(4, null)]); // eslint-disable-line ts-patterns/no-magic-numbers -- four lifts, two of them a superset
    expect(blocks.map((b) => b.lifts.map((l) => l.exerciseId))).toEqual([[1], [2, 3], [4]]); // eslint-disable-line ts-patterns/no-magic-numbers -- the same four lifts
    expect(blocks[0].lifts[0]).not.toHaveProperty("supersetGroup");
  });

  it("lays the coach's change for today over the program", () => {
    const changed = withDayChanges(blocksOf([lift(1, null)]), { "1": { sets: 3, reps: "3" } }); // eslint-disable-line ts-patterns/no-magic-numbers -- three by three today
    expect(changed[0].lifts[0]).toMatchObject({ sets: 3, reps: "3" }); // eslint-disable-line ts-patterns/no-magic-numbers -- three by three today
  });

  it("keeps a rack on a block that exists", () => {
    expect(clampBlock(9, 4)).toBe(3); // eslint-disable-line ts-patterns/no-magic-numbers -- past the last of four blocks
    expect(clampBlock(-1, 4)).toBe(0); // eslint-disable-line ts-patterns/no-magic-numbers -- before the first
  });
});

describe("names on a shared screen", () => {
  it("is a first name and last initial, with more letters only where two would read the same", () => {
    const names = stationNames([
      { id: 1, name: "Caleb Diaz" },
      { id: 2, name: "Caleb Dunn" },
      { id: 3, name: "Cole Hart" }, // eslint-disable-line ts-patterns/no-magic-numbers -- a third athlete's id
    ]);
    expect(names.get(1)).toBe("Caleb Dia.");
    expect(names.get(2)).toBe("Caleb Dun."); // eslint-disable-line ts-patterns/no-magic-numbers -- the second athlete's id
    expect(names.get(3)).toBe("Cole H."); // eslint-disable-line ts-patterns/no-magic-numbers -- the third athlete's id
  });
});
