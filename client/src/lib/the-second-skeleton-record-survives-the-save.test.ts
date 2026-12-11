import { describe, expect, it } from "vitest";
import { trackingDiagnosticsSchema } from "@shared/schema";
import type { SecondSkeletonReport } from "./second-skeleton";

/**
 * zod strips what the schema does not declare, silently. Every field of the MediaPipe record a
 * phone sends has to come back out of the save, nested ones included.
 */
const CHOSEN_AMONG_SEVERAL = 4;
const report: SecondSkeletonReport = {
  samplesWithBody: 40,
  agreement: {
    framesCompared: 30,
    jointsCompared: 200,
    medianErrorTorso: 0.05,
    transform: "same",
    timeOffsetSeconds: 0.03,
    usable: true,
    notUsedBecause: null,
  },
  framesFilled: 3,
  jointsFilled: { leftWrist: 2 },
  jointsReplacedAsJumped: 1,
  disputesKept: 0,
  otherPersonSkipped: 0,
  lifterChosenAmongSeveral: CHOSEN_AMONG_SEVERAL,
  usedAlone: false,
  teaching: {
    confidenceAtLeast: 0.9,
    frames: 12,
    joints: { leftWrist: { n: 12, dx: 0.01, dy: -0.02 } },
    errorMedianTorso: 0.04,
    errorP90Torso: 0.09,
  },
  learnedVersion: null,
  effect: {
    framesBefore: 100,
    framesAfter: 103,
    longestUnseenSeconds: { leftWrist: { before: 0.6, after: 0.1 }, rightWrist: { before: null, after: 0.2 } },
    spans: [
      { what: "frame", from: 1.2, to: 1.3, n: 3 },
      { what: "joint", joint: "leftWrist", from: 2.0, to: 2.03, n: 2 },
    ],
    spansDropped: 0,
  },
};

describe("the MediaPipe record through the save", () => {
  it("comes back whole, nested fields included", () => {
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const saved = recording.partial().parse({ secondSkeleton: report });
    expect(saved.secondSkeleton).toEqual(report);
  });

  it("keeps the count of why reads found nobody (2026-12-11)", () => {
    const reads = { reads: 344, seekFailed: 0, noPose: 300, notPlausible: 44, onePersonAsked: 344, onePersonFound: 120, slowestReadMs: 61 };
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const saved = recording.partial().parse({ secondSkeleton: { ...report, reads } });
    expect((saved.secondSkeleton as { reads?: unknown }).reads).toEqual(reads);
  });
});
