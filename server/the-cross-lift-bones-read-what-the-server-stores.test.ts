import { describe, expect, it } from "vitest";
import { bonesAcrossLifts, CROSS_LIFT_TEACHER } from "@shared/athlete-body-model";
import { learnFromTakeForLift } from "./body-model-learning";

/** 2026-11-30, build 883: a Back Squat and a Romanian Deadlift were filmed and neither was saved.
 *  bonesAcrossLifts walked every key of a stored lift as a bone, and the server stores `history`
 *  beside the bones (body-model-learning.ts). `history` has no `sources`, so the bar tracker threw
 *  after Stop on any account with learned bones. The earlier test built its models by hand,
 *  without `history`, so it could not see this. These build the model the way the server does. */
describe("the cross-lift bones read the model the server really stores", () => {
  const taught = (source: string) => {
    const afterSquat = learnFromTakeForLift(null, "Back Squat", { forearm: 0.27, torso: 0.5 }, source);
    return learnFromTakeForLift(afterSquat, "Bench Press", { forearm: 0.29 }, source);
  };

  it("the stored lift carries a history beside its bones (the premise)", () => {
    const stored = taught(CROSS_LIFT_TEACHER);
    expect(stored?.byLift?.["Back Squat"]).toHaveProperty("history");
  });

  it("does not throw on it, and reads the other lifts' LiDAR-taught bones", () => {
    const stored = taught(CROSS_LIFT_TEACHER);
    const read = bonesAcrossLifts(stored, "Romanian Deadlift");
    expect(read.fromLifts).toEqual(["Back Squat", "Bench Press"]);
    expect(read.model.forearm?.metres).toBeGreaterThan(0.26);
    expect(read.model.torso?.metres).toBe(0.5);
    expect(read.model).not.toHaveProperty("history");
  });

  it("bones taught by another source are left out, still without throwing", () => {
    const read = bonesAcrossLifts(taught("consensus"), "Romanian Deadlift");
    expect(read.fromLifts).toEqual([]);
  });

  it("a lift stored as null, or with a key that is not an estimate, is skipped", () => {
    const stored = { byLift: { "Back Squat": null, Odd: { forearm: 3, torso: { metres: 0.5 } } } };
    expect(() => bonesAcrossLifts(stored as never, null)).not.toThrow();
  });
});
