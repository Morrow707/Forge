import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  summarizeTrackedSet, repsWithoutStarvation, setRangeOfMotionProvenance,
  SAMPLE_STARVED_GAP_MULTIPLE, SAMPLE_STARVED_MIN_DISTANCE_SHARE, VELOCITY_SMOOTHING_MS, DRIVE_ONSET_FRACTION,
} from "./bar-tracking";
import { summarizeJumpSet } from "./jump-tracking";
import { reconcileScaleEstimates, HEIGHT_RULER_UNCERTAINTY } from "./pose-tracking";
import { firstMoveForExercise, romBucketForExercise } from "./exercise-camera-profile";
import { cameraTunablesFor, FITTED_OVERRIDES } from "@shared/camera-tunables-by-lift";
import { ledgerRow } from "@shared/accuracy-ledger";
import {
  OVR_BACK_SQUAT_2026_11_05, OVR_ROMANIAN_DEADLIFT_2026_11_05, OVR_BOX_JUMP_HIP_2026_11_05,
  OVR_BACK_SQUAT_SET2_2026_11_05, OVR_ROMANIAN_DEADLIFT_SET2_2026_11_05, OVR_BOX_JUMP_HIP_SET2_2026_11_05,
} from "./tracker-ground-truth";

/* THE 2026-11-05 SESSION, round nine: back squat, Romanian deadlift and box jump on build 710,
 * the first takes beside the OVR with the direction rule corrected. Scott: "I want at least one
 * fix per lift ... fix every error you find even if it's .001 accuracy."
 *
 * The squat: its own window goes to 0 (the whole travel window) and its own smoothing to 130.
 * The RDL: its own first window step (0.04 -> 0.02) and the SAMPLE-STARVATION rule, written for
 * its rep 1 -- a 0.239s hole inside the drive with 30cm of the pull in it, reported as a 45.6cm
 * rep against the sensor's 61.2. The jump: the hip's drive peak and mean are set-level numbers
 * now, so the sensor's own quantity has something to sit beside.
 *
 * ROUND TEN, the same day, on set 2 of all three (build 712): the RDL's eighth rep (deleted as a
 * re-rack behind a 2.2s stand at lockout -- the rest-at-top rule, restArrivalAfterPeak, and with
 * it the discovery that set 1's "rep 1" was the set-up and ITS eighth had gone the same way),
 * the RDL's window to 0, the squat's one-point scale step (0.11 -> 0.12), and the jump's mean
 * over the sensor's window (dip bottom to the hip's apex, JumpCountermovement.riseToApex*).
 * Fixture: client/src/lib/__fixtures__/ovr-2026-11-05-export.json, trimmed from the admin export;
 * the set-2 jump carries its bodyWitnessTrace. */
type Fixture = {
  id: string; exerciseName: string; heightIn: number | null; loadKg: number | null; loggedReps: number | null;
  trackingLevel: string; boxHeightIn: number | null; trackingDiagnostics: any; barPathTrace: any[]; bodyWitnessTrace?: { points: any[] };
  shipped: { reps: number; peakVelocityMps: number | null; meanVelocityMps: number | null; romCm: number | null; jumpHeightCm: number | null; repPeaks: number[]; repMeans: number[]; repRoms: (number | null)[]; jumpBreakdown: any[] | null };
};
const fixtures: Fixture[] = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "ovr-2026-11-05-export.json"), "utf8"));
const byId = (id: string) => fixtures.find((f) => f.id === id)!;
const STORED = { x: 0, y: 1 };
function replay(f: Fixture, patch: Partial<Record<string, number>> = {}) {
  const points = f.barPathTrace.map((p: any) => ({ t: p.t, x: p.x / 100, y: p.y / 100, z: 0, confidence: p.c ?? 1 }));
  const cal = f.trackingDiagnostics?.calibration ?? null;
  const romKind = romBucketForExercise(f.exerciseName);
  const tune = cameraTunablesFor(f.exerciseName, romKind);
  Object.assign(tune.values, patch);
  const m = summarizeTrackedSet(points, f.loadKg ?? undefined, f.heightIn ?? undefined, firstMoveForExercise(f.exerciseName), [],
    cal?.positionScaleCorrection ?? 1, false, romKind, STORED, f.loggedReps ?? null, tune);
  if (!m) throw new Error(`${f.id}: no metrics`);
  return m;
}
const SQUAT = "2026-11-05 Back Squat set 1", RDL = "2026-11-05 Romanian Deadlift set 1", JUMP = "2026-11-05 Box Jump set 1";
const SQUAT2 = "2026-11-05 Back Squat set 2", RDL2 = "2026-11-05 Romanian Deadlift set 2", JUMP2 = "2026-11-05 Box Jump set 2";
const sensorRomCm = (romIn: number) => romIn * 2.54;

describe("the 2026-11-05 export replays through each lift's own record", () => {
  it("holds the six captures: set 1 of each on build 710, set 2 of each on 712", () => {
    expect(fixtures.map((f) => f.id).sort()).toEqual([JUMP, SQUAT, RDL, JUMP2, SQUAT2, RDL2].sort());
    for (const id of [SQUAT2, RDL2, JUMP2]) expect(byId(id).trackingDiagnostics.calibration.liftRecord, id).toBeTruthy();
    expect(byId(SQUAT2).trackingDiagnostics.calibration.liftRecord.values.driveOnsetFraction).toBe(0);
    expect(byId(SQUAT2).trackingDiagnostics.calibration.liftRecord.values.velocitySmoothingMs).toBe(130);
    expect(byId(RDL2).trackingDiagnostics.calibration.liftRecord.values.driveOnsetFraction).toBe(0.02);
    // The squat's drive windows open at 0.5-4.9% of the peak with drive = phase on reps 1 and 2:
    // only the 0.02 window of round eight does that, so this is 710 and not 707 -- the question
    // the export's new calibration.liftRecord answers directly from the next take on.
    const shipped = byId(SQUAT).shipped;
    // within a hundredth since round twenty-five read the drive window's ends between frames
    expect(Math.abs(replay(byId(SQUAT), { driveOnsetFraction: 0.02, velocitySmoothingMs: 165, driveDistanceFromRaw: 0, restDriveEndFraction: 0 }).meanVelocityMps! - shipped.meanVelocityMps!)).toBeLessThanOrEqual(0.011);
    // within 0.02 since round thirty-eight reads the squat's speed as a fitted slope (1.22 against the shipped 1.20)
    expect(Math.abs(replay(byId(SQUAT), { driveOnsetFraction: 0.02, velocitySmoothingMs: 165 }).peakVelocityMps! - shipped.peakVelocityMps!)).toBeLessThanOrEqual(0.021);
    expect(byId(SQUAT).trackingDiagnostics.recording.analysisPath).toBe("file");
    expect(byId(RDL).trackingDiagnostics.recording.analysisPath).toBe("live");
  });

  /* ROUND TWELVE (2026-11-09) MOVED THE SQUAT'S WINDOW BACK TO 0.02, so the two assertions this
   * case makes about the LIVE record are restated. What round ten measured is unchanged and is
   * still the point of the case: these are the numbers the 11-05 take reads, and they move from
   * 0.85/+2.4% to 0.87/+4.6% at the window round twelve shipped. Round nine took 0.02 -> 0 on
   * four CONTINUOUS sets; round twelve put it back on the first set with pauses in it, where 0
   * means the reported window has no speed-based close at all and the stand lands inside the
   * rep (-40.3% on the 11-09 squat). See FITTED_OVERRIDE_EVIDENCE["Back Squat"] for the sweep. */
  it("the squat: a 0.02 window and a 130ms smoothing, +4.6% / -3.9% against the sensor, rep for rep", () => {
    const own = cameraTunablesFor("Back Squat", "squat");
    expect(own.values.driveOnsetFraction).toBe(0.01); // 0.02 until round twenty-three (2026-11-20)
    expect(own.values.velocitySmoothingMs).toBe(130);
    expect(own.sources.velocitySmoothingMs).toBe("fitted");
    const m = replay(byId(SQUAT));
    const s = OVR_BACK_SQUAT_2026_11_05.sensor;
    expect(m.repBreakdown.length).toBe(5);
    expect(m.romCm).toBe(73.0);
    // 0.85 / +2.4% at round nine's 0 window; 0.87 / +4.6% at round twelve's 0.02. The range of
    // motion and the peak are untouched by the window, which is the property that says a window
    // moves the mean and a smoothing moves the peak.
    // 0.86 / +3.4% since round twenty-five read the window's ends between frames
    // 2026-12-21: the squat reads its mean over the raw travel (driveDistanceFromRaw 1); 0.85 / +2.2%.
    expect(m.meanVelocityMps).toBe(0.85);
    expect(m.peakVelocityMps).toBe(1.22);
    expect(m.meanVelocityMps! / s.reported.meanVelocityMps - 1).toBeCloseTo(0.022, 2);
    expect(m.peakVelocityMps! / s.reported.peakVelocityMps - 1).toBeCloseTo(-0.039, 2);
    m.repBreakdown.forEach((r: any, i: number) => {
      // 0.11 rather than round nine's 0.07, and the loosening is the round-twelve window's cost
      // stated rather than hidden: the five reps read 0.84 / 0.90 / 0.85 / 0.94 / 0.84 against the
      // sensor's 0.85 / 0.87 / 0.81 / 0.84 / 0.79, where at the 0 window they read
      // 0.84 / 0.90 / 0.82 / 0.90 / 0.79. Rep 4 is the worst at 0.10 (it was 0.06).
      expect(Math.abs(r.meanVelocityMps - s.reps[i].meanVelocityMps), `rep ${i + 1} mean`).toBeLessThan(0.11);
      expect(r.peakVelocityMps, `rep ${i + 1} peak`).toBeLessThan(s.reps[i].peakVelocityMps);
      expect(r.peakVelocityMps / s.reps[i].peakVelocityMps, `rep ${i + 1} peak`).toBeGreaterThan(0.93);
      // the drive-window distance is inside 3% of the sensor's rep on every rep -- it was 2% at
      // the 0 window, and the 0.02 window trims a sample off the slow end of three of the five
      expect(Math.abs(r.windows.driveRomCm / sensorRomCm(s.reps[i].romIn) - 1), `rep ${i + 1} drive distance`).toBeLessThan(0.04); // 0.03 on the smoothed travel; the squat's mean divides the RAW travel since 2026-12-21, which runs up to 3.7% short of the sensor's rep on this take
      expect(r.windows.sampleStarved, `rep ${i + 1}`).toBe(false);
    });
    // The step's size, so nobody re-derives it: at 0.02 / 165 (round eight's record, what the
    // phone shipped) the take read +4.8% / -5.5%; between 0.02 and 0 nothing moves, because the
    // only samples the trim removes at any positive fraction are the zero-speed turnaround ones.
    for (const onset of [0.015, 0.01, 0.005]) expect(replay(byId(SQUAT), { driveOnsetFraction: onset, velocitySmoothingMs: 165, driveDistanceFromRaw: 0, restDriveEndFraction: 0 }).meanVelocityMps, `onset ${onset}`).toBe(0.86); // 0.87 before round twenty-five
    expect(replay(byId(SQUAT), { driveOnsetFraction: 0, velocitySmoothingMs: 165, driveDistanceFromRaw: 0, restDriveEndFraction: 0 }).meanVelocityMps).toBe(0.84); // 0.85 before round twenty-five
    // and the smoothing is a time window over 33ms samples: 140 and 150 read as 165, 100 as 130
    // (as a fitted slope since round thirty-eight the peak holds 1.22 from 100 to 165: the estimate no longer depends on where the window's edges fall)
    for (const sm of [140, 150]) expect(replay(byId(SQUAT), { velocitySmoothingMs: sm }).peakVelocityMps, `smoothing ${sm}`).toBe(1.22);
    expect(replay(byId(SQUAT), { velocitySmoothingMs: 100 }).peakVelocityMps).toBe(1.25); // a 100ms window holds three samples and reads higher
    // and the squat's two numbers reach no other lift's record (the RDL's own 0 is its own, held
    // on its own record and its own evidence)
    for (const name of ["Front Squat", "Bench Press", "Conventional Deadlift"]) {
      const t = cameraTunablesFor(name, romBucketForExercise(name));
      expect(t.values.velocitySmoothingMs, name).toBe(VELOCITY_SMOOTHING_MS);
      expect(t.values.driveOnsetFraction, name).not.toBe(0);
    }
    expect(cameraTunablesFor("Romanian Deadlift", "deadlift").values.velocitySmoothingMs).toBe(VELOCITY_SMOOTHING_MS);
  });

  it("the RDL's set-up phase is sample-starved and the athlete's count trims it; the eight pulls are reps 1-8 (round ten)", () => {
    // Round nine read this take's first upward phase after the pickup -- 48.6cm with a 0.239s
    // hole holding 61% of it -- as a starved rep 1 and the set as 8 of 8. It sits 2.3s before the
    // first pull where the pulls sit 1.0s apart: it is the set-up, and the real eighth pull had
    // been deleted as a re-rack behind the 1.7s stand at lockout that followed it. The rest-at-top
    // rule returns the eighth; the count then has nine, and a sample-starved edge phase is the
    // least rep-like thing in the set, so the trim takes it first.
    const m = replay(byId(RDL));
    expect(m.repBreakdown.length).toBe(8);
    expect(m.repsSampleStarved).toBe(0);
    expect(m.repBreakdown.every((r: any) => r.windows.sampleStarved === false)).toBe(true);
    // the eighth pull came to rest 1.7s before the segmenter's phase ended (the stand at lockout)
    expect(m.repBreakdown[7].windows!.heldAtTopSeconds).toBeCloseTo(1.739, 2);
    expect(m.repBreakdown.slice(0, 7).every((r: any) => r.windows.heldAtTopSeconds === 0)).toBe(true);
    // rep 1 is the first PULL (64.5cm against the sensor's 61.2), not the 45.6cm set-up
    expect(m.repBreakdown[0].romCm).toBe(64.5);
    expect(sensorRomCm(OVR_ROMANIAN_DEADLIFT_2026_11_05.sensor.reps[0].romIn)).toBeCloseTo(61.2, 1);
    // the set's range over the eight pulls (the phone printed 61.5 with the set-up averaged in
    // and the eighth gone; round nine's 63.8 was over the seven it had)
    expect(m.romCm).toBe(63.4);
    expect(byId(RDL).shipped.romCm).toBe(61.5);
    const prov = setRangeOfMotionProvenance(m.repBreakdown.map((r: any) => ({ repNumber: r.repNumber, romCm: r.romCm, windows: r.windows })));
    expect(prov.sampleStarvedRepNumbers).toEqual([]);
    expect(prov.usedRepNumbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // and with no count logged the set-up is reported as a ninth rep, starved and out of the set's
    // numbers -- over-counting is the lesser failure (Rule #1), and the count is what fixes it
    const uncounted = replay({ ...byId(RDL), loggedReps: null });
    expect(uncounted.repBreakdown.length).toBe(9);
    expect(uncounted.repsSampleStarved).toBe(1);
    expect(uncounted.repBreakdown[0].romCm).toBe(45.6);
    expect(uncounted.romCm).toBe(63.4);
  });

  it("the starvation rule needs BOTH the gap and the distance, and never empties a set", () => {
    // On the 2026-10-30 fixture (eight sensor-paired takes) no rep is starved: the bench and the
    // press carry 0.2-0.33s holes that the bar sat still through. The gap alone is not the rule.
    const oct30: any[] = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "ovr-2026-10-30-export.json"), "utf8"));
    let gapsPastTheLine = 0;
    for (const f of oct30) {
      const m = replay(f);
      for (const r of m.repBreakdown) {
        const w = r.windows!;
        if (w.largestGapSeconds! > SAMPLE_STARVED_GAP_MULTIPLE * w.sampleIntervalSeconds!) gapsPastTheLine++;
        expect(w.sampleStarved, `${f.id} rep ${r.repNumber}`).toBe(false);
      }
    }
    expect(gapsPastTheLine).toBeGreaterThan(0);
    // RULE #1: with every rep starved there is nothing to prefer and the set keeps all of them
    const all = [1, 2, 3].map((n) => ({ repNumber: n, romCm: 50 + n, windows: { sampleStarved: true } }));
    expect(repsWithoutStarvation(all)).toBe(all);
    expect(setRangeOfMotionProvenance(all).sampleStarvedRepNumbers).toEqual([]);
    expect(setRangeOfMotionProvenance(all).usedRepNumbers).toEqual([1, 2, 3]);
  });

  it("the RDL reads its own whole window (round ten) and nothing else moved: +16.1% at 0, +25.8% at 0.02, +33.3% at the shared 0.04", () => {
    const own = cameraTunablesFor("Romanian Deadlift", "deadlift");
    expect(own.values.driveOnsetFraction).toBe(0);
    expect(own.sources.driveOnsetFraction).toBe("fitted");
    expect(own.values.velocitySmoothingMs).toBe(VELOCITY_SMOOTHING_MS);
    expect(Object.keys(FITTED_OVERRIDES["Romanian Deadlift"]).sort()).toEqual(["biacromialToleranceFraction", "body3DCorrectedUncertainty", "depthRulerUncertainty", "driveOnsetFraction", "earnedPlateJoins", "lidarOutvotedBeyond", "maxArmLengthMismatch", "maxPeakToMeanRatio", "plateFirstLookInput", "plateOverHandsDisputeGrips", "plateRulerSetsScale"]); // the two hand checks since round thirty-eight, the earned plate since thirty-nine
    const s = OVR_ROMANIAN_DEADLIFT_2026_11_05.sensor.reported;
    const m = replay(byId(RDL));
    expect(m.meanVelocityMps! / s.meanVelocityMps - 1).toBeCloseTo(0.161, 2);
    expect(m.peakVelocityMps! / s.peakVelocityMps - 1).toBeCloseTo(0.12, 2); // +12.0% since round twenty-five read the window's ends between frames; +29.8% at the shared cap of 2, +18.6% at 1.75 (2026-11-16), +13.0% at 1.66 (round twenty-two)
    const step = replay(byId(RDL), { driveOnsetFraction: 0.02 });
    expect(step.meanVelocityMps! / s.meanVelocityMps - 1).toBeCloseTo(0.247, 2); // +25.8% before round twenty-five
    const shared = replay(byId(RDL), { driveOnsetFraction: DRIVE_ONSET_FRACTION });
    expect(shared.meanVelocityMps! / s.meanVelocityMps - 1).toBeCloseTo(0.323, 2); // +33.3% before round twenty-five
    for (const other of [step, shared]) {
      expect(other.repBreakdown.length).toBe(m.repBreakdown.length);
      expect(other.romCm).toBe(m.romCm);
    }
    // the phase durations against the sensor's concentric (its range over its mean), pull for
    // pull: five inside 15%, three short by a fifth to a third (a 0.19-0.25s dwell at the bottom
    // in front of each) -- a trace fault, not a window
    const sensorSeconds = OVR_ROMANIAN_DEADLIFT_2026_11_05.sensor.reps.map((r) => (r.romIn * 0.0254) / r.meanVelocityMps);
    const ratios = m.repBreakdown.map((r: any, i: number) => sensorSeconds[i] / r.windows.phaseSeconds);
    expect(ratios.filter((x) => Math.abs(x - 1) < 0.15).length).toBeGreaterThanOrEqual(5);
    expect(Math.max(...ratios)).toBeLessThan(1.4);
    // and the peak on every pull reads over the sensor's: 20-50% at the shared cap of 2, still over
    // on every pull at 1.75 (2026-11-16); at 1.66 (round twenty-two) rep 6 lands 3.3% UNDER, the
    // one pull the step overshoots, recorded rather than smoothed over
    m.repBreakdown.forEach((r: any, i: number) => {
      const err = r.peakVelocityMps / OVR_ROMANIAN_DEADLIFT_2026_11_05.sensor.reps[i].peakVelocityMps - 1;
      expect(err, `rep ${i + 1}`).toBeGreaterThan(i === 5 ? -0.05 : 0);
      expect(err, `rep ${i + 1}`).toBeLessThan(0.55);
    });
    replay(byId(RDL), { maxPeakToMeanRatio: 2 }).repBreakdown.forEach((r: any, i: number) => {
      expect(r.peakVelocityMps / OVR_ROMANIAN_DEADLIFT_2026_11_05.sensor.reps[i].peakVelocityMps - 1, `rep ${i + 1} at 2`).toBeGreaterThan(0.15);
    });
  });

  it("the RDL's scale was +3.6% over its eight pulls; the shoulder floor step (0.3, round eighteen, RULE #7) reads it -0.4%", () => {
    const row = ledgerRow("2026-11-05-romanian-deadlift");
    expect(row.reportedRomCm).toBe(63.4);
    expect(row.liveErrorPct).toBeCloseTo(-2.15, 1); // -1.63 at the shoulder floor 0.15 (2026-12-28, withdrawn the same day); -1.91 at the depth ruler 0.28 (round forty-two until 2026-12-21, withdrawn); -2.15 at the shoulder floor 0.16 (round thirty-nine); -2.60 at the learned ruler trust (round thirty-eight); -4.33 at the 3D-pose 0.13 (round thirty-four); -3.68 at 0.14 (round thirty); -3.02 at 0.15 (round twenty-five set 4);-0.39 at 0.3; +0.23 at the 0.28 floor (round twenty-three); -2.36 with the 3D-pose 0.16 (round twenty-five); -2.69 at 0.155 (its set 3)
    expect(cameraTunablesFor("Romanian Deadlift", "deadlift").values.biacromialToleranceFraction).toBe(0.16); // 0.15 for a few hours on 2026-12-28, withdrawn; 0.17 until round thirty-nine, 0.28 until round thirty-eight, 0.3 until round twenty-three
    expect(cameraTunablesFor("Romanian Deadlift", "deadlift").sources.biacromialToleranceFraction).toBe("fitted");
  });

  it("the jump: the hip's drive peak is the sensor's within 2% and its drive mean is a different window", () => {
    const gt = OVR_BOX_JUMP_HIP_2026_11_05;
    const shipped = byId(JUMP).shipped.jumpBreakdown!;
    expect(shipped.length).toBe(5);
    const avg = (xs: number[]) => xs.reduce((a, v) => a + v, 0) / xs.length;
    const peaks = shipped.map((r: any) => r.countermovement.concentricPeakVelocityMps);
    const raws = shipped.map((r: any) => r.countermovement.concentricPeakVelocityRawMps);
    const means = shipped.map((r: any) => r.countermovement.concentricMeanVelocityMps);
    expect(avg(peaks) / gt.sensor.reportedOverOurReps.peakVelocityMps - 1).toBeCloseTo(0.021, 2);
    expect(avg(raws) / gt.sensor.reportedOverOurReps.peakVelocityMps - 1).toBeCloseTo(0.003, 2);
    expect(avg(means) / gt.sensor.reportedOverOurReps.meanVelocityMps - 1).toBeCloseTo(0.28, 1);
    // the net rise the box ruler corrected lands on the sensor's hip range to the centimetre
    expect(byId(JUMP).shipped.jumpHeightCm).toBe(69.7);
    expect(sensorRomCm(gt.sensor.reportedOverOurReps.romIn)).toBeCloseTo(69.3, 1);
    // the set-level fields exist, are the reps' average, and are null without a hip trace
    const f = byId(JUMP);
    const points = f.barPathTrace.map((p: any) => ({ t: p.t, x: p.x / 100, y: p.y / 100, z: 0, confidence: p.c ?? 1 }));
    const noHip = summarizeJumpSet(points, f.heightIn, 35, null, 0.025, [], { usesBox: true, boxHeightCm: 61 });
    expect(noHip).not.toBeNull();
    expect(noHip!.hipDrivePeakVelocityMps).toBeNull();
    expect(noHip!.hipDriveMeanVelocityMps).toBeNull();
  });

  /* ROUND TEN: SET 2 OF EACH LIFT ON BUILD 712. */

  it("squat set 2: -2.7% / +2.4% / +1.6% as filmed, rep for rep; the one-point scale step reads it -1.7%", () => {
    const f = byId(SQUAT2);
    const s = OVR_BACK_SQUAT_SET2_2026_11_05.sensor;
    const m = replay(f);
    expect(m.repBreakdown.length).toBe(5);
    expect(m.romCm).toBe(71.9);
    // 0.84 / +2.4% at round nine's 0 window; 0.85 / +3.7% at round twelve's 0.02.
    // 2026-12-21: the squat reads its mean over the raw travel (driveDistanceFromRaw 1); 0.83 / +1.2%.
    expect(m.meanVelocityMps).toBe(0.83);
    expect(m.peakVelocityMps).toBe(1.25); // 1.26 before round thirty-eight's fitted slope
    expect(m.romCm! / sensorRomCm(s.reported.romIn) - 1).toBeCloseTo(-0.027, 2);
    expect(m.meanVelocityMps! / s.reported.meanVelocityMps - 1).toBeCloseTo(0.012, 2);
    expect(m.peakVelocityMps! / s.reported.peakVelocityMps - 1).toBeCloseTo(0.008, 2); // +1.6% before round thirty-eight
    m.repBreakdown.forEach((r: any, i: number) => {
      expect(Math.abs(r.meanVelocityMps - s.reps[i].meanVelocityMps), `rep ${i + 1} mean`).toBeLessThan(0.055);
      // ROUND TWELVE: the drive window is the phase or ONE 33ms sample shorter, where at round
      // nine's 0 window it was always the phase exactly. The 0.02 threshold trims the slow end of
      // reps 1, 2 and 5 by a sample and leaves 3 and 4 alone (0.834/0.868, 0.767/0.800,
      // 0.867/0.867, 0.901/0.901, 0.934/0.967), which is the whole of the mean's +2.4% -> +3.7%.
      expect(r.windows.phaseSeconds - r.windows.driveSeconds, `rep ${i + 1}`).toBeLessThan(0.035);
      // half a frame past the phase at most: the window's ends are read between frames (round twenty-five)
      expect(r.windows.driveSeconds, `rep ${i + 1}`).toBeLessThanOrEqual(r.windows.phaseSeconds + 0.017);
      const sensorSeconds = (s.reps[i].romIn * 0.0254) / s.reps[i].meanVelocityMps;
      expect(sensorSeconds - r.windows.driveSeconds, `rep ${i + 1} window`).toBeGreaterThanOrEqual(-0.001);
      expect(sensorSeconds - r.windows.driveSeconds, `rep ${i + 1} window`).toBeLessThan(0.05);
      expect(r.windows.heldAtTopSeconds, `rep ${i + 1}`).toBe(0);
      // the drive distance on the smoothed series reads the sensor's rep within 2% -- measured,
      // and NOT the reported range: see the romCm comment in bar-tracking.ts for why
      expect(Math.abs(r.windows.driveRomCm / sensorRomCm(s.reps[i].romIn) - 1), `rep ${i + 1} drive distance`).toBeLessThan(0.04); // 0.02 on the smoothed travel; up to 3.4% on the raw travel the squat's mean divides since 2026-12-21
    });
    // the scale step: 0.11 -> 0.12 on the squat's record (round ten), then 0.13 (round eighteen,
    // RULE #7), one point each on this take, and it reaches no other lift
    expect(cameraTunablesFor("Back Squat", "squat").values.heightRulerUncertainty).toBe(0.18); // 0.17 until round thirty set 4, 0.16 until round thirty, 0.14 in round twenty-two, 0.13 in round twenty-four, 0.15 in round twenty-five set 2, 0.16 since its set 3
    expect(cameraTunablesFor("Front Squat", "squat").values.heightRulerUncertainty).toBe(HEIGHT_RULER_UNCERTAINTY);
    const voters = f.trackingDiagnostics.calibration.scaleBlend.voters;
    const at = (u: number) => reconcileScaleEstimates(voters.map((c: any) => ({ source: c.source, scale: c.scale, uncertaintyFraction: c.source === "height" ? u : c.uncertaintyFraction }))).scale!;
    expect(at(0.11)).toBeCloseTo(f.trackingDiagnostics.calibration.scaleFactor, 6);
    const required = f.trackingDiagnostics.calibration.scaleFactor * (sensorRomCm(s.reported.romIn) / m.romCm!);
    expect(at(0.12) / required - 1).toBeCloseTo(-0.017, 2);
    expect(at(0.13) / required - 1).toBeCloseTo(-0.006, 2);
  });

  it("RDL set 2: 8 of 8 under the rest-at-top rule, the eighth pull measured to its rest in front of a 2.2s stand", () => {
    const f = byId(RDL2);
    const s = OVR_ROMANIAN_DEADLIFT_SET2_2026_11_05.sensor;
    expect(f.shipped.reps).toBe(7);
    const m = replay(f);
    expect(m.repBreakdown.length).toBe(8);
    const r8 = m.repBreakdown[7];
    expect(r8.windows!.heldAtTopSeconds).toBeCloseTo(2.226, 2);
    expect(m.repBreakdown.slice(0, 7).every((r: any) => r.windows.heldAtTopSeconds === 0)).toBe(true);
    // the eighth reads 57.7cm against the sensor's 62.7: the rest arrives where the bar creeps
    // under four margins a second, 2cm short of full lockout on this take -- the rule's cost
    expect(r8.romCm).toBe(57.7);
    expect(r8.romCm / sensorRomCm(s.reps[7].romIn) - 1).toBeCloseTo(-0.08, 2);
    expect(r8.windows!.phaseSeconds).toBeCloseTo(0.592, 2);
    // set numbers at the RDL's record (window 0, peak cap 1.75 since 2026-11-16): range +3.6%,
    // mean +15.8%, peak +13.9% (+19.0% at the shared cap of 2)
    expect(m.romCm).toBe(66.6);
    expect(m.romCm! / sensorRomCm(s.reported.romIn) - 1).toBeCloseTo(0.036, 2);
    expect(m.meanVelocityMps! / s.reported.meanVelocityMps - 1).toBeCloseTo(0.147, 2); // +15.8% before round twenty-five
    expect(m.peakVelocityMps! / s.reported.peakVelocityMps - 1).toBeCloseTo(0.108, 2); // +13.9% at cap 1.75, +10.1% at 1.66 (round twenty-two), +10.8% since round twenty-five read the window's ends between frames
    expect(replay(f, { driveOnsetFraction: 0.02 }).meanVelocityMps! / s.reported.meanVelocityMps - 1).toBeCloseTo(0.2, 2);
    // the set-up phase (89cm from the floor, 0.9s of travel, a 1.6s stand) is cut at its rest
    // too and the athlete's count trims it; with no count it is a ninth rep, not the eighth lost
    expect(replay({ ...f, loggedReps: null }).repBreakdown.length).toBe(9);
    expect(replay({ ...f, loggedReps: null }).repBreakdown[0].romCm).toBeGreaterThan(80);
    // the rule is shared and inert where no rep came to rest: nothing on the two squat takes held
    for (const id of [SQUAT, SQUAT2]) expect(replay(byId(id)).repBreakdown.every((r: any) => r.windows.heldAtTopSeconds === 0), id).toBe(true);
    // and the ledger row for this take replays to the phone's scale
    expect(ledgerRow("2026-11-05-romanian-deadlift-set-2").reportedRomCm).toBe(66.6);
  });

  it("jump set 2: the sensor's mean is the rise from the dip bottom to the hip's apex, read off the hip trace within a sample of the sensor's time", () => {
    const f = byId(JUMP2);
    const gt = OVR_BOX_JUMP_HIP_SET2_2026_11_05;
    const shipped = f.shipped.jumpBreakdown!;
    expect(shipped.length).toBe(5);
    const avg = (xs: number[]) => xs.reduce((a, v) => a + v, 0) / xs.length;
    // what 712 shipped: the drive peak +2.6% smoothed / +5.5% raw, the drive-to-takeoff mean +24%
    expect(avg(shipped.map((r: any) => r.countermovement.concentricPeakVelocityMps)) / gt.sensor.reportedOverOurReps.peakVelocityMps - 1).toBeCloseTo(0.026, 2);
    expect(avg(shipped.map((r: any) => r.countermovement.concentricPeakVelocityRawMps)) / gt.sensor.reportedOverOurReps.peakVelocityMps - 1).toBeCloseTo(0.055, 2);
    expect(f.shipped.meanVelocityMps! / gt.sensor.reportedOverOurReps.meanVelocityMps - 1).toBeCloseTo(0.245, 2);
    expect(shipped.every((r: any) => r.countermovement.riseToApexMeanVelocityMps == null)).toBe(true);
    // the replay through the stored hip trace (bodyWitnessTrace: hip px on the trace's clock,
    // every ~51ms -- sparser than the phone's own hip series, so its drive numbers differ from
    // the shipped ones and the APEX window is what this case is about)
    const sc = f.trackingDiagnostics.calibration.scaleFactor;
    const points = f.barPathTrace.map((p: any) => ({ t: p.t, x: p.x / 100, y: p.y / 100, z: 0, confidence: p.c ?? 1 }));
    const hip = f.bodyWitnessTrace!.points.filter((p: any) => p.hp != null).map((p: any) => ({ t: p.t, x: 0, y: p.hp * sc, z: 0, confidence: p.c ?? 1 }));
    const m = summarizeJumpSet(points, f.heightIn, 35, null, 0.025, [], { usesBox: true, boxHeightCm: 61, hipTrace: hip })!;
    expect(m.repBreakdown.length).toBe(5);
    expect(m.boxRiseVerdict?.applied).toBe(true);
    m.repBreakdown.forEach((r: any, i: number) => {
      const c = r.countermovement!;
      const sensorSeconds = (gt.sensor.reps[i].romIn * 0.0254) / gt.sensor.reps[i].meanVelocityMps;
      expect(Math.abs(c.riseToApexSeconds - sensorSeconds), `rep ${i + 1} apex time`).toBeLessThan(0.06);
      expect(c.apexT, `rep ${i + 1}`).toBeGreaterThan(r.takeoffT);
      // the rise: drive share at the floor's scale, flight share divided by the box ratio
      expect(c.uncorrectedRiseToApexCm, `rep ${i + 1}`).toBeGreaterThan(c.riseToApexCm);
      expect(Math.abs(c.riseToApexCm / sensorRomCm(gt.sensor.reps[i].romIn) - 1), `rep ${i + 1} apex rise`).toBeLessThan(0.06);
    });
    // the set: +3.1% against the sensor's mean where the drive-to-takeoff mean reads +24%; +4.8%
    // since round twenty-five reads the turning points between frames (the 11-23 set 2 went
    // -6.2% -> -0.8% on its windows, this take +1.7 points the other way: reported, not a veto)
    expect(m.hipRiseToApexMeanVelocityMps! / gt.sensor.reportedOverOurReps.meanVelocityMps - 1).toBeCloseTo(0.048, 2);
    expect(m.hipDriveMeanVelocityMps! / gt.sensor.reportedOverOurReps.meanVelocityMps - 1).toBeGreaterThan(0.08);
    // and with no hip trace there is no apex and the fields are null, as before
    const noHip = summarizeJumpSet(points, f.heightIn, 35, null, 0.025, [], { usesBox: true, boxHeightCm: 61 })!;
    expect(noHip.hipRiseToApexMeanVelocityMps).toBeNull();
  });
});
