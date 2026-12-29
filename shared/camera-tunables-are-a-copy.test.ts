// THE COPY IS A COPY, AND IT IS SEPARATE. Both halves of Scott's instruction, pinned.
//
// Scott, 2026-10-06: "Don't change the numbers that are already there, just make sure they are
// their own separate individual numbers" / "So copy and paste."
//
// So there are two things to prove, and they fail for different reasons:
//
// 1. SAME NUMBERS. Every value in the registry equals the constant it was copied from. A value
//    edited in bar-tracking.ts or pose-tracking.ts without the registry following fails here
//    rather than drifting -- the "change one, change both" rule the Swift arbiter port already
//    follows. This is what makes "don't change the numbers" enforceable instead of asserted.
// 2. SEPARATE RECORDS. Two identities resolve to two objects, and writing a fitted number onto
//    one is invisible to the other. This is the whole point: a 40-yard dash calibration must not
//    reach the bench press.
import { MAX_PLAUSIBLE_SPRINT_SPEED_YARDS_PER_SEC } from "../client/src/lib/sprint-tracking";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  MAX_PLAUSIBLE_LIFT_VELOCITY_MPS,
  SPEED_LINE_FIT_OFF,
  MAX_PLAUSIBLE_VELOCITY_CHANGE_PCT,
  MIN_TRACKING_CONFIDENCE,
  DEFAULT_MAX_DEVIATION_FRACTION,
  DEFAULT_MAX_ROM_FRACTION,
  DEFAULT_MIN_ROM_FRACTION,
  DRIVE_ONSET_FRACTION,
  MAX_DEVIATION_FRACTION_OF_HEIGHT,
  MAX_PEAK_TO_MEAN_RATIO,
  MAX_ROM_FRACTION_OF_HEIGHT,
  MIN_ROM_FRACTION_OF_HEIGHT,
  TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M,
  TRAVEL_ONSET_MARGIN_M,
  VELOCITY_SMOOTHING_MS,
  EDGE_OVERSIZED_AMPLITUDE_RATIO,
  MAX_PLAUSIBLE_ACCEL_G,
  OCCLUSION_MIN_GAP_MS,
  OCCLUSION_MAX_GAP_MS,
} from "../client/src/lib/bar-tracking";
import { ANKLE_3D_RULER_UNCERTAINTY } from "../client/src/lib/ankle-3d-ruler";
import { ARM_LENGTH_RECORD_ONLY } from "../client/src/lib/arm-length-watch";
import { PLATE_DISPUTE_RECORD_ONLY } from "../client/src/lib/equipment-bar-point";
import {
  DEPTH_RULER_BIAS,
  DEPTH_RULER_UNCERTAINTY,
  BODY_3D_CORRECTED_UNCERTAINTY,
} from "../client/src/lib/body-3d-ruler";
import { HEIGHT_RULER_UNCERTAINTY, LOW_VISIBILITY_WRIST_FLOOR,
  MAX_SHOULDER_SPAN_SPREAD,
  BIACROMIAL_TOLERANCE_FRACTION,
  MAX_SCALE_AGREEMENT_TOLERANCE,
} from "../client/src/lib/pose-tracking";
import {
  MAX_LOCK_DISTANCE_IN_YARDSTICKS,
  MAX_PLATE_ASPECT_RATIO,
  MAX_PLATE_SIZE_IN_YARDSTICKS,
  MAX_YARDSTICK_DEVIATION_RATIO,
} from "./tracker-arbiter";
import type { CameraTunables } from "./camera-tunables-by-lift";
import {
  FITTED_OVERRIDES,
  FITTED_OVERRIDE_EVIDENCE,
  VELOCITY_OVERRIDES_REMOVED_2026_11_05,
  SHARED_CAMERA_TUNABLES,
  cameraTunablesFor,
} from "./camera-tunables-by-lift";

const ROM_BUCKETS = [
  "horizontal_press_or_row",
  "squat",
  "deadlift",
  "overhead_press",
  "olympic",
  "vertical_pull",
  "elbow_flexion_extension",
  "ankle_or_shrug",
  "lunge_or_step",
  "dip_or_pushup",
];

describe("the per-lift numbers are a copy of today's numbers", () => {
  it("HAS A PIN FOR EVERY FIELD, so a new one cannot arrive unchecked", () => {
    /* The case above is a hand-written list, and a hand-written list is what let the id and the
     * rate table drift apart in ai-usage.ts, and what this repo's scans exist to avoid.
     *
     * Proved by it on 2026-10-08: maxShoulderSpanSpread was added to the registry and this file
     * stayed green, because nothing required the new key to be mentioned. A registry field with
     * no pin is a number that can quietly stop equalling the constant it is a copy of -- which
     * is the ONE property this whole file exists to hold.
     *
     * So the list may stay hand-written (each pin names the constant it checks, which a
     * generated loop could not), and this makes the list complete. */
    const src = readFileSync(join(process.cwd(), "shared/camera-tunables-are-a-copy.test.ts"), "utf8");
    /* THE TWO FIELDS WITH NOTHING TO PIN AGAINST, named rather than silently skipped.
     *
     * The count-trim's two numbers no longer HAVE a module constant: bar-tracking.ts reads them
     * straight off the record (`const MAX_COUNT_TRIM_PER_EDGE = tune.maxCountTrimPerEdge`), so
     * the registry is their source and a pin would be circular. That is the end state this file
     * is driving everything towards, so it is a graduation and not an exemption -- but it has to
     * be written down, because "no pin" and "no pin yet" look identical in a filter. */
    const REGISTRY_IS_THE_SOURCE = new Set(["maxCountTrimPerEdge", "minCountTrimOddness", "browserFrameSpeedGateMps"]);
    for (const k of REGISTRY_IS_THE_SOURCE) {
      expect(
        Object.keys(SHARED_CAMERA_TUNABLES),
        `${k} is listed as registry-sourced but is not in the registry`,
      ).toContain(k);
    }
    const unpinned = Object.keys(SHARED_CAMERA_TUNABLES).filter(
      (k) => !REGISTRY_IS_THE_SOURCE.has(k) && !src.includes(`SHARED_CAMERA_TUNABLES.${k}`),
    );
    expect(
      unpinned,
      `these registry fields have no pin against the constant they were copied from: ${unpinned.join(", ")}`,
    ).toEqual([]);
  });

  it("copies every shared constant exactly", () => {
    expect(SHARED_CAMERA_TUNABLES.minRomFractionOfHeight).toBe(DEFAULT_MIN_ROM_FRACTION);
    expect(SHARED_CAMERA_TUNABLES.maxRomFractionOfHeight).toBe(DEFAULT_MAX_ROM_FRACTION);
    expect(SHARED_CAMERA_TUNABLES.maxDeviationFractionOfHeight).toBe(DEFAULT_MAX_DEVIATION_FRACTION);
    expect(SHARED_CAMERA_TUNABLES.travelOnsetMarginM).toBe(TRAVEL_ONSET_MARGIN_M);
    expect(SHARED_CAMERA_TUNABLES.maxPeakToMeanRatio).toBe(MAX_PEAK_TO_MEAN_RATIO);
    expect(SHARED_CAMERA_TUNABLES.driveOnsetFraction).toBe(DRIVE_ONSET_FRACTION);
    expect(SHARED_CAMERA_TUNABLES.heightRulerUncertainty).toBe(HEIGHT_RULER_UNCERTAINTY);
    expect(SHARED_CAMERA_TUNABLES.depthRulerBias).toBe(DEPTH_RULER_BIAS);
    expect(SHARED_CAMERA_TUNABLES.depthRulerUncertainty).toBe(DEPTH_RULER_UNCERTAINTY);
    expect(SHARED_CAMERA_TUNABLES.ankle3DRulerUncertainty).toBe(ANKLE_3D_RULER_UNCERTAINTY);
    expect(SHARED_CAMERA_TUNABLES.maxShoulderSpanSpread).toBe(MAX_SHOULDER_SPAN_SPREAD);
    // THE FIVE MOVED IN 2026-10-20 (the provenance audit; see the registry's own comment). Each
    // is a FITTED number whose evidence was a lift nobody was filming -- six of the seven the
    // audit confirmed are a bench press -- and each must keep the value it was copied from.
    expect(SHARED_CAMERA_TUNABLES.biacromialToleranceFraction).toBe(BIACROMIAL_TOLERANCE_FRACTION);
    expect(SHARED_CAMERA_TUNABLES.maxScaleAgreementTolerance).toBe(MAX_SCALE_AGREEMENT_TOLERANCE);
    // Off for every lift that has not earned it (2026-12-28): reconcileScaleEstimates' own default.
    expect(SHARED_CAMERA_TUNABLES.lidarOutvotedBeyond).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.body3DCorrectedUncertainty).toBe(BODY_3D_CORRECTED_UNCERTAINTY);
    expect(SHARED_CAMERA_TUNABLES.velocitySmoothingMs).toBe(VELOCITY_SMOOTHING_MS);
    expect(SHARED_CAMERA_TUNABLES.edgeOversizedAmplitudeRatio).toBe(EDGE_OVERSIZED_AMPLITUDE_RATIO);
    // THE SEVEN REP-RULE CUTOFFS MOVED IN 2026-12-17. They were function-local constants in
    // summarizeTrackedSet, so there is no exported constant left to compare with: these are the
    // values the code held that day. Every lift reads them from its own record now.
    expect(SHARED_CAMERA_TUNABLES.phantomDurationRatio).toBe(0.4);
    expect(SHARED_CAMERA_TUNABLES.edgePhantomAmplitudeRatio).toBe(0.5);
    expect(SHARED_CAMERA_TUNABLES.edgePhantomVelocityRatio).toBe(0.4);
    expect(SHARED_CAMERA_TUNABLES.edgePhantomDurationRatio).toBe(2.5);
    expect(SHARED_CAMERA_TUNABLES.midSetOverlongDurationRatio).toBe(2.5);
    expect(SHARED_CAMERA_TUNABLES.phantomOvershootRatio).toBe(2);
    expect(SHARED_CAMERA_TUNABLES.isolatedRunMaxFraction).toBe(0.25);
    // AND THE DERIVED ONE STAYS DERIVED. maxScaleAgreementTolerance is the floor times the
    // agreement multiple, and pose-tracking.ts writes it as a hardcoded `0.2 * MULTIPLE` whose
    // comment claims it tracks the floor. That sentence is not a link, so this is: the day
    // somebody fits the floor on one lift, this fails rather than silently drifting apart.
    expect(SHARED_CAMERA_TUNABLES.maxScaleAgreementTolerance).toBe(
      SHARED_CAMERA_TUNABLES.biacromialToleranceFraction * 2,
    );
    expect(SHARED_CAMERA_TUNABLES.maxPlausibleAccelG).toBe(MAX_PLAUSIBLE_ACCEL_G);
    expect(SHARED_CAMERA_TUNABLES.maxPlausibleSprintSpeedYps).toBe(MAX_PLAUSIBLE_SPRINT_SPEED_YARDS_PER_SEC);
    expect(SHARED_CAMERA_TUNABLES.occlusionMinGapMs).toBe(OCCLUSION_MIN_GAP_MS);
    expect(SHARED_CAMERA_TUNABLES.occlusionMaxGapMs).toBe(OCCLUSION_MAX_GAP_MS);
    // The gates, split per tracker on Scott's second instruction.
    expect(SHARED_CAMERA_TUNABLES.maxPlausibleSpeedMps).toBe(MAX_PLAUSIBLE_LIFT_VELOCITY_MPS);
    expect(SHARED_CAMERA_TUNABLES.maxPlausibleVelocityChangePct).toBe(MAX_PLAUSIBLE_VELOCITY_CHANGE_PCT);
    expect(SHARED_CAMERA_TUNABLES.minTrackingConfidence).toBe(MIN_TRACKING_CONFIDENCE);
    expect(SHARED_CAMERA_TUNABLES.lowVisibilityWristFloor).toBe(LOW_VISIBILITY_WRIST_FLOOR);
    expect(SHARED_CAMERA_TUNABLES.maxLockDistanceInYardsticks).toBe(MAX_LOCK_DISTANCE_IN_YARDSTICKS);
    expect(SHARED_CAMERA_TUNABLES.maxPlateAspectRatio).toBe(MAX_PLATE_ASPECT_RATIO);
    expect(SHARED_CAMERA_TUNABLES.maxPlateSizeInYardsticks).toBe(MAX_PLATE_SIZE_IN_YARDSTICKS);
    expect(SHARED_CAMERA_TUNABLES.maxYardstickDeviationRatio).toBe(MAX_YARDSTICK_DEVIATION_RATIO);
    // The two checks on the hands (2026-12-14): recorded only on the shared record.
    expect(SHARED_CAMERA_TUNABLES.maxArmLengthMismatch).toBe(ARM_LENGTH_RECORD_ONLY);
    expect(SHARED_CAMERA_TUNABLES.plateOverHandsDisputeGrips).toBe(PLATE_DISPUTE_RECORD_ONLY);
    expect(SHARED_CAMERA_TUNABLES.speedLineFit).toBe(SPEED_LINE_FIT_OFF);
    expect(SHARED_CAMERA_TUNABLES.earnedPlateJoins).toBe(0);
    // The plate's own reading is recorded and does not lead on any lift without its own switch (2026-12-21).
    expect(SHARED_CAMERA_TUNABLES.plateRulerLeads).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.plateRulerSetsScale).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.lidarBodyCheckBeyond).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.lidarOverBodyExpected).toBe(1);
    // The plate's own reading as measured, and overwatch's frame-by-frame path recorded and not
    // leading, with each source's confidence as reported, on any lift without its own numbers (2026-12-21).
    expect(SHARED_CAMERA_TUNABLES.plateRulerBias).toBe(1);
    // The plate reader's first look is the size of its locked look on every lift without its own (2026-12-22).
    expect(SHARED_CAMERA_TUNABLES.plateFirstLookInput).toBe(320);
    // Every lift reads its saved clip with the shared detector until its own clips earn another (2026-12-29).
    expect(SHARED_CAMERA_TUNABLES.plateReaderModel).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.frameHandoffLeads).toBe(0);
    expect(SHARED_CAMERA_TUNABLES.handoffHandTrust).toBe(1);
    expect(SHARED_CAMERA_TUNABLES.handoffObjectTrust).toBe(1);
    // The mean's distance is the smoothed travel on any lift without its own switch (2026-12-21).
    expect(SHARED_CAMERA_TUNABLES.driveDistanceFromRaw).toBe(0);
    // A rest-cut rep ends at the arrival on every lift without its own share of the peak (2026-12-21).
    expect(SHARED_CAMERA_TUNABLES.restDriveEndFraction).toBe(0);
    // The plate's reading as measured on every lift without a fit of its own (round forty, 2026-12-15).
    expect(SHARED_CAMERA_TUNABLES.plateScaleBias).toBe(1);
  });

  it("copies the box ruler's uncertainty from the literal av-jump-tracker-dialog used to carry", () => {
    // Read off the dialog itself, not a constant, because until 2026-10-20 there WAS no constant
    // -- this was a bare `uncertaintyFraction: 0.05` in the box-scale candidate with no name and
    // no comment. The scan is the only thing that can keep the registry honest about where the
    // value came from, so it reads the source rather than trusting the number typed here.
    expect(SHARED_CAMERA_TUNABLES.boxRulerUncertainty).toBe(0.05);
    const jump = readFileSync(
      join(__dirname, "..", "client", "src", "components", "av-jump-tracker-dialog.tsx"),
      "utf8",
    );
    // The literal is gone and the field is what is read.
    expect(jump).toMatch(/uncertaintyFraction: t\.boxRulerUncertainty/);
    expect(jump).not.toMatch(/scale: boxScale, uncertaintyFraction: 0\.05/);
  });

  it("KEEPS THE MED BALL AND KETTLEBELL HEIGHT RULER AT 0.05, WHICH IS NOT THE SHARED 0.1", () => {
    // NOT A PREFERENCE -- A REFIT THAT NEVER REACHED TWO FILES. `HEIGHT_RULER_UNCERTAINTY` went
    // 0.05 -> 0.1 on 2026-10-05 (`812becb7`); these two dialogs had hardcoded 0.05 since
    // `2436110b` (2026-09-29), when the shared constant was also 0.05, and a refit cannot reach a
    // literal. So for six weeks they stated the height ruler as twice as confident as the
    // pipeline believed -- four times the weight in an inverse-variance blend.
    //
    // This test pins the value AS IT IS, not as it should be. Correcting it is a number moving on
    // two trackers and needs a paired take behind it; 0.1 was fitted on a bench and a squat, so
    // applying it to a thrown ball is the same leak pointing the other way. The day somebody
    // films a med ball throw beside the sensor, this assertion is what they come and change.
    expect(cameraTunablesFor("Med Ball Chest Pass", null, "med_ball").values.heightRulerUncertainty).toBe(0.05);
    expect(cameraTunablesFor("Kettlebell Swing", null, "kb_swing").values.heightRulerUncertainty).toBe(0.05);
    // A bar lift WITHOUT an entry in FITTED_OVERRIDES; the Back Squat carried this line until it
    // got its own heightRulerUncertainty on 2026-10-29.
    expect(cameraTunablesFor("Bench Press", "press", "bar").values.heightRulerUncertainty).toBe(
      HEIGHT_RULER_UNCERTAINTY,
    );
    // And the two dialogs read the FIELD now, so the next refit reaches them.
    for (const f of ["av-medball", "av-kb-swing"]) {
      const src = readFileSync(
        join(__dirname, "..", "client", "src", "components", `${f}-tracker-dialog.tsx`),
        "utf8",
      );
      expect(src).toMatch(/uncertaintyFraction: t\.heightRulerUncertainty/);
      expect(src).not.toMatch(/scale: heightScale, uncertaintyFraction: 0\.05/);
    }
  });

  it("copies each tracker's own speed gate, from that tracker's own file", () => {
    // Read off the trackers themselves: MAX_PLAUSIBLE_BALL_SPEED_MPS (av-medball-tracker-dialog),
    // MAX_PLAUSIBLE_KB_SWING_SPEED_MPS (kb-swing-tracking), MAX_PLAUSIBLE_GRIP_SPEED_MPS
    // (swing-tracking), MAX_PLAUSIBLE_WRIST_SPEED_MPS (mechanics-tracking).
    expect(cameraTunablesFor("Med Ball Chest Pass", null, "med_ball").values.maxPlausibleSpeedMps).toBe(25);
    expect(cameraTunablesFor("Kettlebell Swing", null, "kb_swing").values.maxPlausibleSpeedMps).toBe(8);
    expect(cameraTunablesFor("Golf Swing", null, "golf_swing").values.maxPlausibleSpeedMps).toBe(15);
    expect(cameraTunablesFor("Pitching Drill", null, "mechanics").values.maxPlausibleSpeedMps).toBe(20);
    expect(cameraTunablesFor("Back Squat", "squat", "bar").values.maxPlausibleSpeedMps).toBe(
      MAX_PLAUSIBLE_LIFT_VELOCITY_MPS,
    );
  });

  it("A MED BALL GATE AND A GOLF SWING GATE ARE THE SAME KIND OF THING AND NOT THE SAME NUMBER", () => {
    // Scott, 2026-10-06: "if we change the gate on med ball throws it might change the gate on a
    // golf swing and yes they are similar but very different."
    const ball = cameraTunablesFor("Medicine Ball Rotational Throw", null, "med_ball");
    const swing = cameraTunablesFor("Golf Swing", null, "golf_swing");
    expect(ball.values.maxPlausibleSpeedMps).not.toBe(swing.values.maxPlausibleSpeedMps);
    const swingBefore = { ...swing.values };
    ball.values.maxPlausibleSpeedMps = 99;
    ball.values.minTrackingConfidence = 0.99;
    expect(swing.values).toEqual(swingBefore);
    expect(ball.sources.maxPlausibleSpeedMps).toBe("tracker");
  });

  it.each(ROM_BUCKETS)("copies the %s bucket's rep gate exactly", (bucket) => {
    const { values } = cameraTunablesFor("any lift", bucket);
    expect(values.minRomFractionOfHeight).toBe(
      MIN_ROM_FRACTION_OF_HEIGHT[bucket] ?? DEFAULT_MIN_ROM_FRACTION,
    );
    expect(values.maxRomFractionOfHeight).toBe(
      MAX_ROM_FRACTION_OF_HEIGHT[bucket] ?? DEFAULT_MAX_ROM_FRACTION,
    );
    expect(values.maxDeviationFractionOfHeight).toBe(
      MAX_DEVIATION_FRACTION_OF_HEIGHT[bucket] ?? DEFAULT_MAX_DEVIATION_FRACTION,
    );
    expect(values.travelOnsetMarginM).toBe(
      TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M[bucket] ?? TRAVEL_ONSET_MARGIN_M,
    );
  });

  it("knows a bucket it has never heard of, and falls back rather than inventing", () => {
    const { values, sources } = cameraTunablesFor("Something New", "a_bucket_nobody_wrote");
    expect(values.minRomFractionOfHeight).toBe(DEFAULT_MIN_ROM_FRACTION);
    expect(sources.minRomFractionOfHeight).toBe("shared");
  });

  it("every lift carrying a fitted number of its own says what it was fitted on", () => {
    // Until 2026-10-29 this asserted the list was EMPTY: no constant had been fitted on one lift
    // in isolation, every calibration win was a label or a rule. The first entry is the Romanian
    // Deadlift's peak-to-mean cap, fitted on sixteen sensor reps of that lift, and the rule now is
    // the one the empty list was standing in for: an override is a number somebody guessed unless
    // the evidence beside it names the date, the sensor and the takes. Held EQUAL in both
    // directions so evidence cannot outlive its override or an override arrive without any.
    expect(Object.keys(FITTED_OVERRIDE_EVIDENCE).sort()).toEqual(Object.keys(FITTED_OVERRIDES).sort());
    for (const [identity, why] of Object.entries(FITTED_OVERRIDE_EVIDENCE)) {
      expect(why.length, identity).toBeGreaterThan(200);
      expect(why, identity).toMatch(/\b2026-\d{2}-\d{2}\b/);
      expect(why, identity).toMatch(/OVR|sensor/);
      // The override names fields that exist on the record, and nothing else.
      for (const key of Object.keys(FITTED_OVERRIDES[identity])) {
        expect(key in cameraTunablesFor(identity).values, `${identity}.${key}`).toBe(true);
      }
    }
  });
  it("an override reaches its own lift and no other", () => {
    // STATED AS THE RULE, NOT AS A LIST OF LIFTS THAT DO NOT HAVE ONE. The first version named
    // the Bench Press among the lifts that read the shared peak cap, and went red the day the
    // bench earned a cap of its own (2026-10-31, round seven) -- a correct change failing a
    // scan that enumerated the accepted state, which is the mistake CLAUDE.md records three
    // times. The property is per-field and discovered from FITTED_OVERRIDES: an identity named
    // in it reads its own value and says "fitted"; every other identity reads the shared
    // constant and never says "fitted". So a new override passes the day it is written and a
    // leak into a lift that was not fitted reds here.
    const SHARED: { [K in keyof CameraTunables]?: number } = {
      maxPeakToMeanRatio: MAX_PEAK_TO_MEAN_RATIO,
      driveOnsetFraction: DRIVE_ONSET_FRACTION,
      velocitySmoothingMs: VELOCITY_SMOOTHING_MS,
    };
    const PROBES: [string, string][] = [
      ["Back Squat", "squat"], ["Bench Press", "horizontal_press_or_row"],
      ["Conventional Deadlift", "deadlift"], ["Pendlay Row", "horizontal_press_or_row"],
      ["Romanian Deadlift", "deadlift"], ["Barbell Shoulder Press", "overhead_press"],
      ["Incline Barbell Bench Press", "horizontal_press_or_row"],
    ];
    let fittedSeen = 0;
    const fields = Object.keys(SHARED) as (keyof CameraTunables)[];
    for (const field of fields) {
      const shared = SHARED[field]!;
      for (const [name, bucket] of PROBES) {
        const r = cameraTunablesFor(name, bucket);
        const own = (FITTED_OVERRIDES[name] ?? {})[field] as number | undefined;
        if (own != null) {
          expect(r.values[field], `${name}.${String(field)}`).toBe(own);
          expect(r.sources[field], `${name}.${String(field)}`).toBe("fitted");
          fittedSeen++;
        } else {
          expect(r.values[field], `${name}.${String(field)}`).toBe(shared);
          expect(r.sources[field], `${name}.${String(field)}`).not.toBe("fitted");
        }
      }
    }
    // The probes have to actually EXERCISE the fitted branch, or the whole case is the shared
    // half asserted seven times over -- the "a gate that never fires collides with nothing"
    // failure that let expensive-sensors-never-collide pass through build 618.
    // One since 2026-11-05: the squat's drive window. The other velocity overrides were fitted on
    // the lowering (the direction rule was inverted) and are gone -- see
    // VELOCITY_OVERRIDES_REMOVED_2026_11_05, whose entries this case also holds to NOT being fitted.
    expect(fittedSeen).toBeGreaterThanOrEqual(1);
    // A removed field may come back only as a NEW fit on the corrected labels: its evidence must be
    // dated after the 2026-11-05 direction fix (the bench's window came back that way in round
    // fourteen, 2026-11-10). Anything else is the descent-fitted number returning.
    for (const [name, removed] of Object.entries(VELOCITY_OVERRIDES_REMOVED_2026_11_05)) {
      for (const field of removed) {
        if ((FITTED_OVERRIDES[name] ?? {})[field as keyof CameraTunables] === undefined) continue;
        const dated = /^(\d{4}-\d{2}-\d{2})/.exec(FITTED_OVERRIDE_EVIDENCE[name] ?? "")?.[1] ?? "";
        expect(dated > "2026-11-05", `${name}.${field} is back without evidence dated after the direction fix`).toBe(true);
      }
    }
  });
});

describe("the records are separate", () => {
  it("hands two lifts two different objects", () => {
    const bench = cameraTunablesFor("Bench Press", "horizontal_press_or_row");
    const squat = cameraTunablesFor("Back Squat", "squat");
    expect(bench.values).not.toBe(squat.values);
    expect(bench.sources).not.toBe(squat.sources);
  });

  it("hands the SAME lift a new object each time, so one take cannot poison the next", () => {
    const first = cameraTunablesFor("Bench Press", "horizontal_press_or_row");
    const second = cameraTunablesFor("Bench Press", "horizontal_press_or_row");
    expect(first.values).not.toBe(second.values);
    expect(first.values).toEqual(second.values);
  });

  it("A 40-YARD DASH CALIBRATION DOES NOT REACH THE BENCH PRESS", () => {
    // Scott's own example, as an assertion: "if we're testing let's say a 40 yard dash, it
    // shouldn't change any bench press numbers."
    const dash = cameraTunablesFor("40-Yard Dash", null);
    const bench = cameraTunablesFor("Bench Press", "horizontal_press_or_row");
    const benchBefore = { ...bench.values };

    dash.values.driveOnsetFraction = 0.42;
    dash.values.maxPeakToMeanRatio = 9;
    dash.values.minRomFractionOfHeight = 0.99;

    expect(bench.values).toEqual(benchBefore);
    expect(cameraTunablesFor("Bench Press", "horizontal_press_or_row").values).toEqual(benchBefore);
    // And the shared record it was copied from is frozen, so nothing can write through it.
    expect(() => {
      (SHARED_CAMERA_TUNABLES as { driveOnsetFraction: number }).driveOnsetFraction = 0.42;
    }).toThrow();
  });

  it("says where each number came from", () => {
    const squat = cameraTunablesFor("Back Squat", "squat");
    expect(squat.sources.minRomFractionOfHeight).toBe("rom_bucket");
    expect(squat.sources.maxPeakToMeanRatio).toBe("shared");
    // The squat reads its speed as a fitted slope since round thirty-eight (2026-12-14).
    expect(squat.sources.speedLineFit).toBe("fitted");
    expect(squat.identity).toBe("Back Squat");
  });
});
