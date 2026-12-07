import { describe, expect, it } from "vitest";
import {
  BONE_SHARE_OF_STATURE,
  LIMB_CONVERGED_MAX_SPREAD,
  REFUSALS_THAT_REOPEN_A_BONE,
  SETTLED_BONE_BAND,
  athleteSkeleton,
  readBodyModel,
  skeletonBoneVerdict,
  sortSkeletonReadings,
  type LimbEstimate,
  type StoredBodyModel,
} from "@shared/athlete-body-model";
import { learnSkeletonFromTake } from "./body-model-learning";

/** Scott, 2026-12-07: "Is there a way for the other lifts to teach other lifts? Not necessarily take
 *  over, but teach? ... my limb measurements shouldn't move from lift to lift, only get better" and
 *  "if it's way off it should flag it, and know that a bone can't be that long for someone who's
 *  6'3 ... Don't reject the case, just look for something else". */
const STATURE_IN = 75;
const METRES_PER_INCH = 0.0254;
const UPPER_ARM_M = 0.3247;
/** What the 12-07 Romanian Deadlift taught the old memory: a walk-in and a high scale together. */
const IMPOSSIBLE_UPPER_ARM_M = 0.5779;
const SHIN_M = 0.48;
const STEADY = 0.02;
const LESS_STEADY = 0.06;
const UNSETTLED = 0.2;
const SETTLED_TAKES = 4;
const TOO_FEW_TAKES = 2;
const MARGIN = 0.005;
const JUST_OVER = 1 + SETTLED_BONE_BAND + MARGIN;
const JUST_UNDER = 1 - SETTLED_BONE_BAND - MARGIN;
const INSIDE = 1 + SETTLED_BONE_BAND - MARGIN;
const A_LITTLE_LONGER_M = 0.02;
const SCALE_DECIMALS = 9;
const TENTH_OF_A_MM = 4;
const TWO_LIFTS = 2;
const A_GRIP_M = 0.6;
const FAR_APART = 1.25;
const CORRECTED = 1.06;
const SPAN_UNITS = 66;
const TAKES_TO_SETTLE = 3;

const bone = (metres: number, spreadFraction: number, takes = SETTLED_TAKES, sources = ["lidar"]): LimbEstimate => ({ metres, takes, spreadFraction, sources });
const stored = (byLift: Record<string, Record<string, LimbEstimate>>): StoredBodyModel => ({ skeleton: { byLift } }) as StoredBodyModel;

describe("one skeleton per athlete, taught by every lift", () => {
  it("takes each bone from the lifts that have settled it: one lift alone, or the middle of several", () => {
    const skeleton = athleteSkeleton(
      stored({
        "Back Squat": { shin: bone(SHIN_M, STEADY), upperArm: bone(UPPER_ARM_M + A_LITTLE_LONGER_M, LESS_STEADY) },
        "Single-Arm Dumbbell Row": { upperArm: bone(UPPER_ARM_M, STEADY) },
      }),
    );
    expect(skeleton.taughtBy).toEqual({ shin: "Back Squat", upperArm: "Back Squat, Single-Arm Dumbbell Row" });
    expect(skeleton.model.shin?.metres).toBe(SHIN_M);
    expect(skeleton.model.upperArm?.metres).toBeCloseTo(UPPER_ARM_M + A_LITTLE_LONGER_M / TWO_LIFTS, TENTH_OF_A_MM);
  });

  it("lifts that disagree about a bone loosen it, and past the limit it is not read until they agree", () => {
    const apart = athleteSkeleton(
      stored({ "Back Squat": { shin: bone(SHIN_M, STEADY) }, "Romanian Deadlift": { shin: bone(SHIN_M * FAR_APART, STEADY) } }),
    );
    expect(apart.model.shin?.spreadFraction).toBeGreaterThan(LIMB_CONVERGED_MAX_SPREAD);
    expect(readBodyModel(apart.model, { shin: SPAN_UNITS })).toBeNull();
  });

  it("a lift that never measured a bone still reads it: the squat's shin gives an RDL its scale", () => {
    const skeleton = athleteSkeleton(stored({ "Back Squat": { shin: bone(SHIN_M, STEADY) } }));
    const reading = readBodyModel(skeleton.model, { shin: SPAN_UNITS });
    expect(reading?.scale).toBeCloseTo(SHIN_M / SPAN_UNITS, SCALE_DECIMALS);
  });

  it("does not read a bone no lift has settled, and still lists what each lift holds", () => {
    const skeleton = athleteSkeleton(
      stored({ "Back Squat": { shin: bone(SHIN_M, UNSETTLED) }, "Romanian Deadlift": { shin: bone(SHIN_M, STEADY, TOO_FEW_TAKES) } }),
    );
    expect(skeleton.model.shin).toBeUndefined();
    expect(skeleton.known.shin).toHaveLength(TWO_LIFTS);
    expect(readBodyModel(skeleton.model, { shin: SPAN_UNITS })).toBeNull();
  });

  it("is not taught by the rulers' own consensus, only by a ruler the body had no hand in", () => {
    const skeleton = athleteSkeleton(stored({ "Back Squat": { shin: bone(SHIN_M, STEADY, SETTLED_TAKES, ["consensus"]) } }));
    expect(skeleton.model.shin).toBeUndefined();
    expect(learnSkeletonFromTake(null, "Back Squat", { shin: SHIN_M }, "consensus", STATURE_IN)).toBeNull();
  });

  it("does not read the older per-lift memory, whose bones were measured over the whole take", () => {
    const old = { byLift: { "Romanian Deadlift": { upperArm: bone(IMPOSSIBLE_UPPER_ARM_M, STEADY) } } } as StoredBodyModel;
    expect(athleteSkeleton(old).model).toEqual({});
  });
});

describe("a bone reading that cannot be this athlete's is flagged and left out", () => {
  it("an upper arm of 0.58m is not a 6'3\" athlete's", () => {
    expect(skeletonBoneVerdict("upperArm", IMPOSSIBLE_UPPER_ARM_M, STATURE_IN, undefined)).toBe("outside_stature");
    expect(skeletonBoneVerdict("upperArm", UPPER_ARM_M, STATURE_IN, undefined)).toBe("taught");
  });

  it("every bone at its table share of the athlete's height is taught", () => {
    (Object.entries(BONE_SHARE_OF_STATURE) as [keyof typeof BONE_SHARE_OF_STATURE, number][]).forEach(([limb, share]) => {
      expect(skeletonBoneVerdict(limb, STATURE_IN * METRES_PER_INCH * share, STATURE_IN, undefined)).toBe("taught");
    });
  });

  it("once a bone has settled it only takes readings within the band of it", () => {
    const settled = bone(UPPER_ARM_M, STEADY);
    expect(skeletonBoneVerdict("upperArm", UPPER_ARM_M * JUST_OVER, STATURE_IN, settled)).toBe("outside_settled_band");
    expect(skeletonBoneVerdict("upperArm", UPPER_ARM_M * JUST_UNDER, STATURE_IN, settled)).toBe("outside_settled_band");
    expect(skeletonBoneVerdict("upperArm", UPPER_ARM_M * INSIDE, STATURE_IN, settled)).toBe("taught");
  });

  it("a bone that has not settled is held to the height only", () => {
    expect(skeletonBoneVerdict("upperArm", UPPER_ARM_M * JUST_OVER, STATURE_IN, bone(UPPER_ARM_M, UNSETTLED))).toBe("taught");
  });

  it("with no height on file only the settled band applies", () => {
    expect(skeletonBoneVerdict("upperArm", IMPOSSIBLE_UPPER_ARM_M, null, undefined)).toBe("taught");
    expect(skeletonBoneVerdict("upperArm", IMPOSSIBLE_UPPER_ARM_M, null, bone(UPPER_ARM_M, STEADY))).toBe("outside_settled_band");
  });

  it("grip width is a choice, not a bone, and is never taught", () => {
    expect(skeletonBoneVerdict("gripWidth", A_GRIP_M, STATURE_IN, undefined)).toBe("not_a_skeleton_bone");
  });

  it("flags one bone and teaches the rest of the take (Rule #1: the take is never refused)", () => {
    const sorted = sortSkeletonReadings({ upperArm: IMPOSSIBLE_UPPER_ARM_M, shin: SHIN_M }, STATURE_IN, null);
    expect(sorted.taught).toEqual({ shin: SHIN_M });
    expect(sorted.refused.upperArm).toEqual({ metres: IMPOSSIBLE_UPPER_ARM_M, because: "outside_stature" });
  });
});

describe("what a take teaches is folded into the skeleton's own store", () => {
  const teach = (model: ReturnType<typeof learnSkeletonFromTake>, lift: string, metres: Record<string, number>) =>
    learnSkeletonFromTake(model, lift, metres, "lidar", STATURE_IN);

  it("settles a bone after three steady takes and names the lift that taught it", () => {
    const model = Array.from({ length: TAKES_TO_SETTLE }).reduce<ReturnType<typeof learnSkeletonFromTake>>(
      (m) => teach(m, "Single-Arm Dumbbell Row", { upperArm: UPPER_ARM_M }),
      null,
    );
    const skeleton = athleteSkeleton(model as StoredBodyModel);
    expect(skeleton.model.upperArm?.metres).toBeCloseTo(UPPER_ARM_M, TENTH_OF_A_MM);
    expect(skeleton.taughtBy.upperArm).toBe("Single-Arm Dumbbell Row");
  });

  it("keeps a flagged reading on record with its reason and folds nothing in for it", () => {
    const model = teach(null, "Romanian Deadlift", { upperArm: IMPOSSIBLE_UPPER_ARM_M, shin: SHIN_M });
    expect(model?.skeleton?.byLift?.["Romanian Deadlift"]?.upperArm).toBeUndefined();
    expect(model?.skeleton?.byLift?.["Romanian Deadlift"]?.shin?.metres).toBe(SHIN_M);
    expect(model?.skeleton?.refused).toEqual([{ limb: "upperArm", metres: IMPOSSIBLE_UPPER_ARM_M, because: "outside_stature", lift: "Romanian Deadlift" }]);
  });

  it("a settled bone does not move when another lift reads it long", () => {
    const settledModel = Array.from({ length: TAKES_TO_SETTLE }).reduce<ReturnType<typeof learnSkeletonFromTake>>(
      (m) => teach(m, "Single-Arm Dumbbell Row", { upperArm: UPPER_ARM_M }),
      null,
    );
    const after = teach(settledModel, "Bench Press", { upperArm: UPPER_ARM_M * JUST_OVER });
    expect(athleteSkeleton(after as StoredBodyModel).model.upperArm?.metres).toBeCloseTo(UPPER_ARM_M, TENTH_OF_A_MM);
    expect(after?.skeleton?.byLift?.["Bench Press"]).toBeUndefined();
    expect(after?.skeleton?.refused?.[0]?.because).toBe("outside_settled_band");
  });

  it("is open to correction: three readings in a row on the same side re-open a settled bone", () => {
    const settledModel = Array.from({ length: TAKES_TO_SETTLE }).reduce<ReturnType<typeof learnSkeletonFromTake>>(
      (m) => teach(m, "Single-Arm Dumbbell Row", { upperArm: UPPER_ARM_M }),
      null,
    );
    const longer = UPPER_ARM_M * CORRECTED;
    const refusedTwice = Array.from({ length: REFUSALS_THAT_REOPEN_A_BONE - 1 }).reduce<ReturnType<typeof learnSkeletonFromTake>>(
      (m) => teach(m, "Bench Press", { upperArm: longer }),
      settledModel,
    );
    expect(refusedTwice?.skeleton?.refused).toHaveLength(REFUSALS_THAT_REOPEN_A_BONE - 1);
    expect(refusedTwice?.skeleton?.byLift?.["Bench Press"]).toBeUndefined();
    const reopened = teach(refusedTwice, "Bench Press", { upperArm: longer });
    expect(reopened?.skeleton?.refused).toHaveLength(0);
    expect(reopened?.skeleton?.byLift?.["Bench Press"]?.upperArm?.takes).toBe(REFUSALS_THAT_REOPEN_A_BONE);
    const bone = athleteSkeleton(reopened as StoredBodyModel).model.upperArm;
    expect(bone?.metres).toBeGreaterThan(UPPER_ARM_M);
    expect(bone?.metres).toBeLessThan(longer);
  });

  it("a reading on the other side does not re-open it", () => {
    const settledModel = Array.from({ length: TAKES_TO_SETTLE }).reduce<ReturnType<typeof learnSkeletonFromTake>>(
      (m) => teach(m, "Single-Arm Dumbbell Row", { upperArm: UPPER_ARM_M }),
      null,
    );
    const mixed = [CORRECTED, CORRECTED, 2 - CORRECTED].reduce<ReturnType<typeof learnSkeletonFromTake>>(
      (m, k) => teach(m, "Bench Press", { upperArm: UPPER_ARM_M * k }),
      settledModel,
    );
    expect(mixed?.skeleton?.byLift?.["Bench Press"]).toBeUndefined();
    expect(athleteSkeleton(mixed as StoredBodyModel).model.upperArm?.metres).toBeCloseTo(UPPER_ARM_M, TENTH_OF_A_MM);
  });

  it("leaves the older per-lift memory and the other lifts' readings exactly as they were", () => {
    const before = { byLift: { "Romanian Deadlift": { shin: bone(SHIN_M, STEADY) } }, skeleton: { byLift: { "Back Squat": { shin: bone(SHIN_M, STEADY) } } } };
    const after = learnSkeletonFromTake(before, "Bench Press", { upperArm: UPPER_ARM_M }, "lidar", STATURE_IN);
    expect(after?.byLift).toEqual(before.byLift);
    expect(after?.skeleton?.byLift?.["Back Squat"]).toEqual(before.skeleton.byLift["Back Squat"]);
  });
});
