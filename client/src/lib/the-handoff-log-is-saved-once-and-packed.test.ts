/* eslint-disable ts-patterns/no-magic-numbers -- frame counts, byte shares and sample values in a size test */
import { describe, expect, it } from "vitest";
import { framesFromLog, packHandoffLog, unpackHandoffLog, type HandoffFrameLog } from "./frame-handoff-read";
import { recordingWithoutASecondHandoffLog } from "./tracking-diagnostics";
import { trackingDiagnosticsSchema } from "@shared/schema";

// 2026-12-22, build 1000: each take's saved record was 72 to 177KB and the frame-by-frame handoff
// log was in it twice, 36 to 88KB of that. Scott's phone ran out of offline storage mid-session.
// The log is saved once now and packed; every frame is still there.

/** A log shaped like the day's: a 21-second press at 40 reads a second, the object seen part of the time. */
function logLikeTheDays(n = 857): HandoffFrameLog {
  const wave = (i: number, amp: number) => Math.round((amp * Math.sin(i / 14) + amp) * 10) / 10;
  const seen = (i: number) => i > 24;
  return {
    t: Array.from({ length: n }, (_, i) => 1201 + i * 25),
    leftY: Array.from({ length: n }, (_, i) => (seen(i) ? wave(i, 26.3) : null)),
    leftC: Array.from({ length: n }, (_, i) => (seen(i) ? (30 + (i % 7)) / 100 : null)),
    rightY: Array.from({ length: n }, (_, i) => (i > 39 ? wave(i + 3, 24.1) : null)),
    rightC: Array.from({ length: n }, (_, i) => (i > 39 ? (70 + (i % 6)) / 100 : null)),
    bodyY: Array.from({ length: n }, () => null),
    bodyC: Array.from({ length: n }, () => null),
    objectY: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? null : wave(i, 25))),
    objectC: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? null : 0.98)),
    won: Array.from({ length: n }, (_, i) => (!seen(i) ? "" : i < 40 ? "l" : i % 50 < 4 ? "r" : "lr")),
  };
}

describe("the frame-by-frame handoff log is saved once, and packed", () => {
  it("packs to under half the bytes and unpacks to exactly the same frames", () => {
    const log = logLikeTheDays();
    const packed = packHandoffLog(log);
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(log).length * 0.5);
    expect(unpackHandoffLog(packed)).toEqual(log);
    // A log saved before this (the lists) still reads, and both forms replay to the same frames.
    expect(unpackHandoffLog(log)).toBe(log);
    expect(framesFromLog(packed)).toEqual(framesFromLog(log));
  });

  it("an empty log and a one-frame log survive the round trip", () => {
    const empty: HandoffFrameLog = { t: [], leftY: [], leftC: [], rightY: [], rightC: [], bodyY: [], bodyC: [], objectY: [], objectC: [], won: [] };
    expect(unpackHandoffLog(packHandoffLog(empty))).toEqual(empty);
    const one = logLikeTheDays(1);
    expect(unpackHandoffLog(packHandoffLog(one))).toEqual(one);
  });

  it("the save keeps the packed form (a zod object strips what it does not declare, silently)", () => {
    const packed = packHandoffLog(logLikeTheDays(40));
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    const decision = { leads: false, acted: false, because: "recorded", loggedReps: 8, handoff: null, before: null, ruler: null, share: {}, report: null, frames: packed };
    expect((recording.partial().parse({ frameHandoff: decision }).frameHandoff as { frames: unknown }).frames).toEqual(packed);
    expect((calibration.partial().parse({ frameHandoff: decision }).frameHandoff as { frames: unknown }).frames).toEqual(packed);
  });

  it("where the bar tracker logged the frames, the camera hook's copy is dropped and its decision kept", () => {
    const frames = packHandoffLog(logLikeTheDays(40));
    const recording = { frameCount: 40, frameHandoff: { leads: false, because: "hook", frames } };
    const kept = recordingWithoutASecondHandoffLog(recording, { frameHandoff: { frames } });
    expect(kept?.frameHandoff).toEqual({ leads: false, because: "hook", frames: null });
    expect(kept?.frameCount).toBe(40);
    // A tracker with no calibration log (a jump, a sprint) keeps the hook's log.
    expect(recordingWithoutASecondHandoffLog(recording, { frameHandoff: null })).toBe(recording);
    expect(recordingWithoutASecondHandoffLog(recording, null)).toBe(recording);
    expect(recordingWithoutASecondHandoffLog(null, { frameHandoff: { frames } })).toBeNull();
  });
});
