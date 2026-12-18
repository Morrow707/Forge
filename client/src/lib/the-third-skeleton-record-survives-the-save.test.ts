import { describe, expect, it } from "vitest";
import { trackingDiagnosticsSchema } from "@shared/schema";
import type { ThirdSkeletonReport } from "./third-skeleton";

/**
 * zod strips what the schema does not declare, silently. Every field of the RTMPose record a phone
 * sends has to come back out of the save, nested ones included (the leg ruler and the wrist
 * agreement are the whole point of recording it).
 */
const report: ThirdSkeletonReport = {
  model: "rtmpose-m_simcc-body7_256x192_fp16-weights",
  ran: true,
  unavailableBecause: null,
  durationMs: 14000,
  readMs: 7900,
  modelLoadMs: 2100,
  readsPlanned: 300,
  framesRead: 41,
  framesWithBox: 41,
  cutShortByBudget: true,
  transform: "same",
  clockOffsetSeconds: 0.033,
  readIntervalSeconds: 0.2,
  bothWristsSeenShare: 0.73,
  longestUnseenSeconds: { leftWrist: 0.6, rightWrist: null, leftAnkle: 0.2 },
  legRuler: { leftUnits: 301.5, rightUnits: 298.2, bothUnits: 299.9, frames: 38 },
  rememberedLegMetres: 0.92,
  legRulerScale: 0.00306769,
  wristAgreement: { withApple: { medianTorso: 0.08, pairs: 60 }, withMediapipe: { medianTorso: null, pairs: 0 } },
};

describe("the RTMPose record through the save", () => {
  it("comes back whole, nested fields included", () => {
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const saved = recording.partial().parse({ thirdSkeleton: report });
    expect(saved.thirdSkeleton).toEqual(report);
  });

  it("keeps a take where it did not run, with why", () => {
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const failed = { ...report, ran: false, unavailableBecause: "RTMPose model or clip not ready within its budget", legRulerScale: null };
    expect(recording.partial().parse({ thirdSkeleton: failed }).thirdSkeleton).toEqual(failed);
  });
});
