/**
 * NOTHING A TAKE MEASURED CAN GET ITS SAVE REFUSED (Rule #1, 2026-11-29).
 *
 * Scott: "nothing should reject, ever, if data is wrong so be it, we can't calibrate unshipped
 * data because it was rejected." Two server checks could still turn a filmed take away: a measured
 * number outside an expected range, and a diagnostics note that did not validate. Both are held
 * here against the real save schemas.
 */
import { describe, expect, it } from "vitest";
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
    expect(parsed.data.trackingDiagnostics?.outcome).toBe("diagnostics_unreadable");
    expect(parsed.data.trackingDiagnostics?.message).toBe("what the athlete saw");
    expect(parsed.data.trackingDiagnostics?.validationIssues?.join(" ")).toContain("bodyPose");
  });

  it("a skill session with a broken note is saved too", () => {
    const parsed = skill({ elapsedSeconds: 4.9, trackingDiagnostics: { outcome: "an outcome this server has never heard of" } });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.trackingDiagnostics?.outcome).toBe("diagnostics_unreadable");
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
