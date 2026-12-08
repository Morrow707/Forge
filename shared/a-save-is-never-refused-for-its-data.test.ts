/**
 * NOTHING A TAKE MEASURED CAN GET ITS SAVE REFUSED (Rule #1, 2026-11-29).
 *
 * Scott: "nothing should reject, ever, if data is wrong so be it, we can't calibrate unshipped
 * data because it was rejected." Two server checks could still turn a filmed take away: a measured
 * number outside an expected range, and a diagnostics note that did not validate. Both are held
 * here against the real save schemas.
 */
import { describe, expect, it } from "vitest";
import filmed from "../client/src/lib/__fixtures__/ovr-2026-12-07-export.json";
import { createSkillSessionLogSchema, setLogInputSchema, trackingDiagnosticsSchema } from "./schema";

const skill = (over: Record<string, unknown>) =>
  createSkillSessionLogSchema.safeParse({ skillAssignmentId: 1, skillProgramDayId: 2, skillProgramExerciseId: 3, trackingLevel: "sprint", ...over });
const set = (over: Record<string, unknown>) => setLogInputSchema.safeParse({ setNumber: 1, ...over });

describe("a measured number is stored however implausible", () => {
  const implausible: Record<string, number> = {
    elapsedSeconds: 240,
    hipShoulderSeparationDeg: 260,
    weightTransferPct: 140,
    hipRotationDeg: 500,
    armSlotDeg: 120,
    peakWristSpeedMps: 95,
    strideLengthM: 4.2,
    elbowExtensionDeg: 200,
    releaseHeightM: 3.1,
    setPointPauseSeconds: 14,
    kneeBendDepthDeg: 190,
  };
  for (const [field, value] of Object.entries(implausible)) {
    it(`${field} = ${value} is accepted and kept as measured`, () => {
      const parsed = skill({ [field]: value });
      expect(parsed.success).toBe(true);
      if (parsed.success) expect((parsed.data as Record<string, unknown>)[field]).toBe(value);
    });
  }

  it("a negative reading is kept too (a release below the reference, a clock that ran backwards)", () => {
    expect(skill({ releaseHeightM: -2.5, elapsedSeconds: -0.4 }).success).toBe(true);
  });

  it("something that is not a number at all is still refused: that is a broken client, not a measurement", () => {
    expect(skill({ elapsedSeconds: "fast" }).success).toBe(false);
    expect(skill({ elapsedSeconds: Number.POSITIVE_INFINITY }).success).toBe(false);
  });
});

describe("the diagnostics note can never cost the take its save", () => {
  const broken = { outcome: "tracked", bodyPose: "not an object", message: "what the athlete saw" };

  it("the note alone does not validate, which is the premise", () => {
    expect(trackingDiagnosticsSchema.safeParse(broken).success).toBe(false);
  });

  it("a workout set with a broken note is saved, with the broken fields named", () => {
    const parsed = set({ peakVelocityMps: 0.82, trackingDiagnostics: broken });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.peakVelocityMps).toBe(0.82);
    // The one wrong field is cut out and named; the rest of the note is kept (2026-12-08).
    expect(parsed.data.trackingDiagnostics?.outcome).toBe("tracked");
    expect((parsed.data.trackingDiagnostics as Record<string, unknown>).bodyPose).toBeUndefined();
    expect(parsed.data.trackingDiagnostics?.message).toBe("what the athlete saw");
    expect(parsed.data.trackingDiagnostics?.validationIssues?.join(" ")).toContain("bodyPose");
  });

  it("a skill session with a broken note is saved too", () => {
    const parsed = skill({ elapsedSeconds: 4.9, trackingDiagnostics: { outcome: "an outcome this server has never heard of" } });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.trackingDiagnostics?.outcome).toBe("diagnostics_unreadable");
  });

  describe("one wrong field costs only that field (build 927, 2026-12-08)", () => {
    // What build 927 sent on four sensor-paired takes: a stored lift's `history` key written out
    // as a bone. The server kept three lines and threw the rest of the record away.
    // A real record from the day before (it validates), with the bad key added as 927 sent it.
    const real = (filmed as { exerciseName: string; trackingDiagnostics: Record<string, any> }[]).find(
      (c) => c.exerciseName === "Romanian Deadlift",
    )!.trackingDiagnostics;
    const sent = () => {
      const copy = JSON.parse(JSON.stringify(real));
      copy.calibration.bodyModelStored = {
        upperArm: { metres: 0.33, takes: 4, spreadFraction: 0.05 },
        history: { upperArm: [0.33, 0.34] },
      };
      return copy;
    };

    it("the record it is built from validates as filmed", () => {
      expect(trackingDiagnosticsSchema.safeParse(real).success).toBe(true);
    });

    it("the note as sent does not validate, which is the premise", () => {
      const strict = trackingDiagnosticsSchema.safeParse(sent());
      expect(strict.success).toBe(false);
    });

    it("the take keeps its outcome, its trace and its scale, and loses only the bad key", () => {
      const parsed = set({ trackingDiagnostics: sent() });
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      const kept = parsed.data.trackingDiagnostics;
      expect(kept?.outcome).toBe(real.outcome);
      expect(kept?.trace?.points).toBe(real.trace.points);
      expect(kept?.calibration?.scaleFactor).toBe(real.calibration.scaleFactor);
      expect(kept?.calibration?.lidarFloor).toBeTruthy();
      expect(kept?.recording?.secondSkeleton).toBeTruthy();
      expect(kept?.calibration?.bodyModelStored).toEqual({ upperArm: { metres: 0.33, takes: 4, spreadFraction: 0.05 } });
      expect(kept?.validationIssues?.join(" ")).toContain("bodyModelStored.history");
    });

    it("a wrong entry in a list is cut without taking its neighbours", () => {
      const parsed = set({
        trackingDiagnostics: { outcome: "tracked", validationIssues: ["kept", 7, "also kept"] },
      });
      expect(parsed.success && parsed.data.trackingDiagnostics?.outcome).toBe("tracked");
    });

    it("a value that should have been an object is cut, and the rest is kept", () => {
      const copy = sent();
      delete copy.calibration.bodyModelStored.history;
      copy.calibration.lidarFloor = "not an object";
      const parsed = set({ trackingDiagnostics: copy });
      expect(parsed.success && parsed.data.trackingDiagnostics?.calibration?.scaleFactor).toBe(real.calibration.scaleFactor);
    });

    it("a note with no usable outcome still falls back to the small record", () => {
      const parsed = set({ trackingDiagnostics: { outcome: "never heard of it", trace: { points: 3, velocityRejections: 0 } } });
      expect(parsed.success && parsed.data.trackingDiagnostics?.outcome).toBe("diagnostics_unreadable");
    });
  });

  it("a note that is not even an object is still not a reason to refuse", () => {
    for (const junk of ["a string", 42, [1, 2, 3], true]) {
      expect(set({ trackingDiagnostics: junk }).success).toBe(true);
    }
  });

  it("a good note is stored exactly as sent, and absent and null keep their meanings", () => {
    const good = set({ trackingDiagnostics: { outcome: "tracked", message: null } });
    expect(good.success && good.data.trackingDiagnostics?.outcome).toBe("tracked");
    const absent = set({});
    expect(absent.success && "trackingDiagnostics" in absent.data && absent.data.trackingDiagnostics !== undefined).toBe(false);
    const cleared = set({ trackingDiagnostics: null });
    expect(cleared.success && cleared.data.trackingDiagnostics).toBeNull();
  });

  it("both save schemas use the never-refusing form, and neither uses the strict one directly", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const src = readFileSync(`${__dirname}/schema.ts`, "utf8")
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join("\n");
    expect(src.match(/trackingDiagnostics: z\.lazy\(\(\) => diagnosticsThatNeverRefuseASave\)/g)?.length).toBe(2);
    expect(src).not.toMatch(/trackingDiagnostics: (z\.lazy\(\(\) => )?trackingDiagnosticsSchema/);
  });
});
