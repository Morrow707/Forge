import { describe, expect, it } from "vitest";
import { storedBonesForLift, type StoredBodyModel } from "@shared/athlete-body-model";
import { trackingDiagnosticsSchema } from "@shared/schema";
import filmed from "../client/src/lib/__fixtures__/ovr-2026-12-07-export.json";
import { learnFromTakeForLift } from "./body-model-learning";

/** Build 927 wrote a stored lift's `history` key into the export as a bone, and the server threw
 *  away the diagnostics of four sensor-paired takes (2026-12-08). The rule from the build 883
 *  crash applies: anything that reads the stored body model is tested on a model the server
 *  really built, never one typed by hand. */
const LIFT = "Bench Press";
const UPPER_ARM_M = 0.33;
const SHIN_M = 0.47;
const TAKES = 3;

function modelTheServerBuilt(): StoredBodyModel {
  let model: StoredBodyModel | null = null;
  Array.from({ length: TAKES }).forEach(() => {
    model = learnFromTakeForLift(model, LIFT, { upperArm: UPPER_ARM_M, shin: SHIN_M }, "consensus") as StoredBodyModel;
  });
  return model as unknown as StoredBodyModel;
}

type Filmed = { exerciseName: string; trackingDiagnostics: Record<string, unknown> & { calibration: Record<string, unknown> } };

describe("what the memory holds for a lift, as the export records it", () => {
  it("the stored lift really does hold a key that is not a bone, which is the premise", () => {
    expect(Object.keys(modelTheServerBuilt().byLift?.[LIFT] ?? {})).toContain("history");
  });

  it("lists the bones and nothing else", () => {
    const record = storedBonesForLift(modelTheServerBuilt(), LIFT);
    expect(Object.keys(record ?? {}).sort()).toEqual(["shin", "upperArm"]);
    expect(record?.upperArm.metres).toBeCloseTo(UPPER_ARM_M, 6);
    expect(record?.upperArm.takes).toBe(TAKES);
  });

  it("a lift with nothing stored is null, and an account with no model is null", () => {
    expect(storedBonesForLift(modelTheServerBuilt(), "Back Squat")).toBeNull();
    expect(storedBonesForLift(null, LIFT)).toBeNull();
  });

  it("the record passes the server's own check inside a real diagnostics blob", () => {
    const real = (filmed as unknown as Filmed[])[0].trackingDiagnostics;
    const blob = { ...real, calibration: { ...real.calibration, bodyModelStored: storedBonesForLift(modelTheServerBuilt(), LIFT) } };
    const parsed = trackingDiagnosticsSchema.safeParse(blob);
    expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
  });

  it("the tracker builds the record through this helper and not by walking the keys itself", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const src = readFileSync(`${__dirname}/../client/src/components/av-bar-tracker-dialog.tsx`, "utf8");
    expect(src).toMatch(/calibrationDiagnostics\.bodyModelStored = storedBonesForLift\(/);
  });
});
