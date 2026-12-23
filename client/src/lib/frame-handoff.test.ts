/* eslint-disable ts-patterns/no-magic-numbers -- a test's own figures */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import capturesFixture from "./__fixtures__/ovr-2026-12-18-export.json";
import truthFixture from "./__fixtures__/ovr-2026-12-18-truth.json";
import benchReads from "./__fixtures__/plate-reads-2026-12-18-bench.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import { EARNED_MIN_AGREEMENT, HANDOFF_DEFAULTS, handOffFrames, type HandoffSample, type HandoffSource } from "./frame-handoff";
import {
  SOURCE_BODY,
  SOURCE_CLIP_OBJECT,
  SOURCE_LEFT,
  SOURCE_OBJECT,
  SOURCE_RIGHT,
  decideByHandoff,
  framesFromLog,
  unpackHandoffLog,
  handoffFrameLog,
  handoffSources,
  readTakeByHandoff,
  traceSourceOf,
  type HandoffFrame,
} from "./frame-handoff-read";
import { handoffRecordFromNative } from "./frame-handoff-native";
import type { PoseFrame } from "./native-av-preview";
import { plateRulerTrack, type PlateBox, type PlateRead } from "./plate-ruler";
import { SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { trackingDiagnosticsSchema } from "@shared/schema";

/**
 * OVERWATCH GIVES EACH FRAME TO THE SOURCE IT TRUSTS MOST (Scott, 2026-12-21): "the one with the
 * most confidence wins the frame as long as it's correct, it could be a false confidence claim, so
 * ai overwatch can help. If they are even confidence they both win."
 */
const STEP_MS = 33;
const FRAMES = 240;
const times = Array.from({ length: FRAMES }, (_, i) => i * STEP_MS);
/** A load going up and down 40cm, a rep every 1.6 seconds. */
const lift = (t: number) => 0.2 * Math.sin((2 * Math.PI * t) / 1600);
const series = (y: (t: number) => number, confidence: (t: number) => number, keep: (t: number) => boolean = () => true): HandoffSample[] =>
  times.filter(keep).map((t) => ({ t, y: y(t), x: 0, confidence: confidence(t) }));
const travel = (points: { y: number }[]) => Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y));
const hand = (id: string, samples: HandoffSample[], more: Partial<HandoffSource> = {}): HandoffSource => ({ id, kind: "hand", samples, ...more });
const object = (id: string, samples: HandoffSample[], more: Partial<HandoffSource> = {}): HandoffSource => ({ id, kind: "object", samples, ...more });

describe("the frame goes to the source overwatch trusts most", () => {
  it("gives a frame to the surer source", () => {
    const out = handOffFrames([hand("left", series(lift, () => 0.6)), object("object", series((t) => lift(t) + 0.2, () => 0.9))]);
    expect(out.report.wonAlone.object).toBeGreaterThan(FRAMES * 0.9);
    expect(out.report.wonAlone.left ?? 0).toBe(0);
  });

  it("lets both win a frame they are even on", () => {
    const out = handOffFrames([hand("left", series(lift, () => 0.9)), hand("right", series(lift, () => 0.85))]);
    expect(out.report.wonTogether.left).toBeGreaterThan(FRAMES * 0.9);
    expect(out.report.wonTogether.right).toBe(out.report.wonTogether.left);
  });

  it("hands the frame over when the surer source changes, with no step in the path", () => {
    // The hands are sure on the first half and faint on the second; the plate sits 20cm above them.
    const hands = hand("left", series(lift, (t) => (t < 4000 ? 0.9 : 0.2)));
    const plate = object("object", series((t) => lift(t) - 0.2, () => 0.6));
    const out = handOffFrames([hands, plate]);
    expect(out.report.handoffs).toBeGreaterThanOrEqual(1);
    expect(out.report.wonAlone.left).toBeGreaterThan(100);
    expect(out.report.wonAlone.object).toBeGreaterThan(100);
    const biggestStep = Math.max(...out.points.slice(1).map((p, i) => Math.abs(p.y - out.points[i].y)));
    expect(biggestStep).toBeLessThan(0.04);
    expect(travel(out.points)).toBeCloseTo(0.4, 1);
  });

  it("reads the same path as a lone source would by itself", () => {
    const out = handOffFrames([hand("left", series(lift, () => 0.8))]);
    out.points.forEach((p, i) => expect(p.y).toBeCloseTo(lift(times[i]) - lift(0), 6));
  });
});

describe("a false confidence does not win", () => {
  it("refuses a source that jumps, however sure it says it is", () => {
    const jumpy = series((t) => (t === 1650 ? lift(t) + 1.5 : lift(t)), () => 0.95);
    const out = handOffFrames([hand("left", series(lift, () => 0.5)), object("object", jumpy)]);
    expect(out.report.overruled.object?.jumped ?? 0).toBeGreaterThanOrEqual(1);
    expect(travel(out.points)).toBeLessThan(0.5);
  });

  it("a plate on the rack never wins a frame: it has not moved with the lift", () => {
    const rack = object("object", series(() => 0.3, () => 0.97));
    const out = handOffFrames([hand("left", series(lift, () => 0.6)), hand("right", series(lift, () => 0.6)), rack]);
    expect(out.report.earned.object.earned).toBe(false);
    expect(out.report.wonAlone.object ?? 0).toBe(0);
    expect(out.report.wonTogether.object ?? 0).toBe(0);
    expect(travel(out.points)).toBeCloseTo(0.4, 1);
  });

  it("another lifter's dumbbell never wins a frame: it moves, but not with this lift", () => {
    const theirs = (t: number) => 0.15 * lift(t) + 0.2 * Math.sin((2 * Math.PI * t) / 1130);
    const out = handOffFrames([hand("left", series(lift, () => 0.6)), object("object", series(theirs, () => 0.97), { sameUnits: true })]);
    expect(out.report.unmeasured).toEqual([]);
    expect(out.report.earned.object.earned).toBe(false);
    expect(out.report.wonAlone.object ?? 0).toBe(0);
    expect(travel(out.points)).toBeCloseTo(0.4, 1);
  });

  it("outvotes one source that two others disagree with", () => {
    // The left wrist is misread on the way up (it reads half the travel) and says it is the surest.
    const wrong = series((t) => lift(t) * 0.3, () => 0.95);
    const out = handOffFrames([hand("left", wrong), hand("right", series(lift, () => 0.7)), object("object", series(lift, () => 0.7), { sameUnits: true })]);
    expect(out.report.overruled.left?.outvoted ?? 0).toBeGreaterThan(20);
    expect(travel(out.points)).toBeGreaterThan(0.33);
  });

  it("does not call a resting plate wrong because faintly seen wrists wander", () => {
    const still = (t: number) => (t > 3000 && t < 5000 ? 0.2 : lift(t));
    const wander = (t: number) => still(t) + (t > 3000 && t < 5000 ? 0.05 * Math.sin(t / 90) : 0);
    const out = handOffFrames([object("object", series(still, () => 0.8), { ruler: true }), hand("left", series(wander, () => 0.2), { ruler: false })]);
    expect(out.report.overruled.object?.frozen ?? 0).toBe(0);
  });

  it("states the line a source has to earn", () => {
    expect(EARNED_MIN_AGREEMENT).toBe(0.6);
    expect(HANDOFF_DEFAULTS.evenMargin).toBe(0.1);
  });
});

describe("nothing is dropped", () => {
  it("recovers what a source moved while nobody could see the load", () => {
    const gap = (t: number) => t < 2000 || t > 2400;
    const out = handOffFrames([hand("left", series(lift, () => 0.8, gap))], {}, times);
    expect(out.report.unplaced).toBeGreaterThan(5);
    const after = out.points.find((p) => p.t > 2400 && p.placed)!;
    expect(after.y).toBeCloseTo(lift(after.t) - lift(0), 3);
  });

  it("marks a frame nobody could place and keeps it", () => {
    const out = handOffFrames([hand("left", series(lift, () => 0.8, (t) => t < 2000 || t > 2400))], {}, times);
    expect(out.points).toHaveLength(FRAMES);
    expect(out.points.filter((p) => !p.placed).length).toBe(out.report.unplaced);
  });

  it("with no source at all returns an empty path and no error", () => {
    expect(handOffFrames([]).points).toEqual([]);
    expect(readTakeByHandoff({ frames: [], workingHand: null, bodyCarries: false, clipObject: null, clipObjectIsRuler: false, settings: {} })).toBeNull();
  });
});

describe("sources on another ruler and another clock", () => {
  const PIXELS_PER_METRE = 400;
  it("brings an object measured in pixels to the hands' ruler", () => {
    const inPixels = object("object", series((t) => lift(t) * PIXELS_PER_METRE, () => 0.9));
    const out = handOffFrames([hand("left", series(lift, () => 0.6)), inPixels]);
    expect(out.report.rulerRatio.object).toBeCloseTo(PIXELS_PER_METRE, -1);
    expect(out.report.earned.object.earned).toBe(true);
    expect(travel(out.points)).toBeCloseTo(0.4, 1);
  });

  it("lines up a read of the saved clip that runs 100ms behind", () => {
    const late = object("clip", series((t) => lift(t - 100), () => 0.9), { otherClock: true });
    const out = handOffFrames([hand("left", series(lift, () => 0.6)), late]);
    expect(out.report.clock.clip.applied).toBe(true);
    // The shift is what is added to the clip's clock: a read 100ms late is moved 100ms earlier.
    expect(Math.abs(out.report.clock.clip.shiftMs + 100)).toBeLessThanOrEqual(20);
  });

  it("a source that cannot be measured against the path's ruler places nothing", () => {
    // Too few frames where both were sure: nothing says how many of its units make a metre.
    const out = handOffFrames([hand("left", series(lift, () => 0.2)), object("object", series((t) => lift(t) * 400, () => 0.9))]);
    expect(out.report.unmeasured).toEqual(["object"]);
    expect(out.report.wonAlone.object ?? 0).toBe(0);
  });
});

describe("a take's frames handed to the rule", () => {
  const frames: HandoffFrame[] = times.map((t) => ({
    t,
    left: { x: 0, y: lift(t), confidence: 0.8 },
    right: { x: 0.5, y: lift(t), confidence: 0.75 },
    body: { x: 0.25, y: lift(t) * 0.1, confidence: 0.9 },
    object: { x: 0.25, y: lift(t) - 0.1, confidence: 0.6 },
  }));
  const base = { frames, clipObject: null, clipObjectIsRuler: false, settings: {} };

  it("judges each wrist alone on a two-handed lift", () => {
    expect(handoffSources({ ...base, workingHand: null, bodyCarries: false }).map((s) => s.id)).toEqual([SOURCE_LEFT, SOURCE_RIGHT, SOURCE_OBJECT]);
  });

  it("drops the braced hand on a one-arm lift and the wrists under a bar on the back", () => {
    expect(handoffSources({ ...base, workingHand: "right", bodyCarries: false }).map((s) => s.id)).toEqual([SOURCE_RIGHT, SOURCE_OBJECT]);
    expect(handoffSources({ ...base, workingHand: null, bodyCarries: true }).map((s) => s.id)).toEqual([SOURCE_BODY, SOURCE_OBJECT]);
  });

  it("measures the path by a plate read off the saved clip only where that lift lets the plate lead", () => {
    const clip = times.map((t) => ({ t, x: 0, y: lift(t), confidence: 0.9 }));
    const leading = readTakeByHandoff({ ...base, workingHand: null, bodyCarries: false, clipObject: clip, clipObjectIsRuler: true });
    const recorded = readTakeByHandoff({ ...base, workingHand: null, bodyCarries: false, clipObject: clip, clipObjectIsRuler: false });
    expect(leading?.ruler).toBe("clip_object");
    expect(recorded?.ruler).toBe("take");
    expect(leading?.sources).toContain(SOURCE_CLIP_OBJECT);
  });

  it("names the stored trace's source from who won the frame", () => {
    expect(traceSourceOf([SOURCE_OBJECT])).toBe("e");
    expect(traceSourceOf([SOURCE_CLIP_OBJECT, SOURCE_OBJECT])).toBe("e");
    expect(traceSourceOf([SOURCE_LEFT])).toBe("w");
    expect(traceSourceOf([SOURCE_LEFT, SOURCE_RIGHT])).toBe("b");
    expect(traceSourceOf([SOURCE_LEFT, SOURCE_OBJECT])).toBe("b");
    expect(traceSourceOf([SOURCE_BODY])).toBe("s");
  });

  it("logs what every source saw on every frame, and the log replays to the same winners", () => {
    const read = readTakeByHandoff({ ...base, workingHand: null, bodyCarries: false });
    const log = handoffFrameLog(frames, read);
    expect(log.t).toHaveLength(FRAMES);
    expect(log.won.filter((w) => w.length > 0).length).toBeGreaterThan(FRAMES * 0.9);
    const again = readTakeByHandoff({ ...base, frames: framesFromLog(log), workingHand: null, bodyCarries: false });
    expect(again?.report.wonAlone).toEqual(read?.report.wonAlone);
    expect(again?.report.wonTogether).toEqual(read?.report.wonTogether);
  });
});

describe("the decision between the handed-off path and the reading before it", () => {
  const set = (reps: number, romCm: number) => ({ repBreakdown: Array.from({ length: reps }), romCm, meanVelocityMps: 0.8, peakVelocityMps: 1.2 });
  const read = readTakeByHandoff({
    frames: times.map((t) => ({ t, left: { x: 0, y: lift(t), confidence: 0.8 } })),
    workingHand: "left",
    bodyCarries: false,
    clipObject: null,
    clipObjectIsRuler: false,
    settings: {},
  });

  it("records both and keeps the earlier reading on a lift whose record does not let it lead", () => {
    const out = decideByHandoff({ leads: false, loggedReps: 8, before: set(8, 36), handoff: set(8, 37), read });
    expect(out.decision.acted).toBe(false);
    expect(out.metrics?.romCm).toBe(36);
    expect(out.decision.handoff?.romCm).toBe(37);
  });

  it("reads the set from the handed-off path where the lift lets it lead and it earned the take", () => {
    const out = decideByHandoff({ leads: true, loggedReps: 8, before: set(7, 30), handoff: set(8, 37), read });
    expect(out.decision.acted).toBe(true);
    expect(out.metrics?.romCm).toBe(37);
  });

  it("keeps the earlier reading, with the reason, when it met the logged count and the path did not", () => {
    const out = decideByHandoff({ leads: true, loggedReps: 8, before: set(8, 36), handoff: set(7, 37), read });
    expect(out.decision.acted).toBe(false);
    expect(out.decision.because).toContain("logged count");
    expect(out.metrics?.romCm).toBe(36);
  });

  it("never returns nothing when there was a reading before (Rule #1)", () => {
    expect(decideByHandoff({ leads: true, loggedReps: 8, before: set(8, 36), handoff: null, read: null }).metrics?.romCm).toBe(36);
  });

  it("leads on no lift yet, and every lift carries its own trust in each source", () => {
    expect(SHARED_CAMERA_TUNABLES.frameHandoffLeads).toBe(0);
    ["Bench Press", "Dumbbell Shoulder Press", "Single-Arm Dumbbell Row", "Back Squat", "Romanian Deadlift"].forEach((name) => {
      const values = cameraTunablesFor(name).values;
      expect(values.frameHandoffLeads, name).toBe(0);
      expect(values.handoffHandTrust, name).toBe(1);
      expect(values.handoffObjectTrust, name).toBe(1);
    });
  });
});

describe("the five bench sets of 2026-12-18, frame by frame", () => {
  type FixtureSet = { region: { x: number; y: number; side: number }; reads: (number | number[])[][] };
  const READS = benchReads as unknown as Record<string, FixtureSet>;
  const TRUTH = (truthFixture as unknown as { sets: Record<string, { romCm: number; meanVelocityMps: number }> }).sets;
  type Stored = StoredCapture & { setId: string; barPathTrace: { t: number; x: number; y: number; c?: number; s?: string; r?: string }[] };
  const captures = Object.values(capturesFixture as unknown as Record<string, Stored>);
  const bias = cameraTunablesFor("Bench Press").values.plateRulerBias;

  function frameByFrame(setId: string) {
    const set = READS[setId];
    const reads: PlateRead[] = set.reads.map((r) => ({
      t: r[0] as number,
      boxes: (r.slice(1) as number[][]).map((b): PlateBox => ({ x1: b[0], y1: b[1], x2: b[2], y2: b[3], c: b[4] })),
    }));
    const track = plateRulerTrack(reads, { x: set.region.x, y: set.region.y, width: set.region.side, height: set.region.side })!;
    const capture = captures.find((c) => c.setId === setId)!;
    // The hands as the phone stored them: measured points only, never a filled or repaired one.
    const hands = capture.barPathTrace
      .filter((p) => p.s !== "e" && p.s !== "i" && p.s !== "f" && !p.r)
      .map((p) => ({ t: p.t, x: p.x / 100, y: p.y / 100, confidence: p.c ?? 1 }));
    const out = handOffFrames([
      { id: "plate", kind: "object", ruler: true, otherClock: true, samples: track.points.map((p) => ({ t: p.t, x: p.x * bias, y: p.y * bias, confidence: p.confidence })) },
      { id: "hands", kind: "hand", ruler: false, samples: hands },
    ]);
    const replay = replayCapture({
      ...capture,
      barPathTrace: out.points.filter((p) => p.placed).map((p) => ({ t: Math.round(p.t), x: Math.round(p.x * 10000) / 100, y: Math.round(p.y * 10000) / 100, c: Math.round(p.confidence * 100) / 100, s: "e" as const })),
      trackingDiagnostics: { calibration: { movementAxis: { x: 0, y: 1 }, positionScaleCorrection: 1 } },
    } as StoredCapture);
    return { out, replay };
  }

  it.each(Object.keys(READS))("%s counts 8 of 8 and reads the range within 3%% of the OVR", (setId) => {
    const { out, replay } = frameByFrame(setId);
    expect(replay.repCount).toBe(8);
    expect(Math.abs((replay.metrics?.romCm ?? 0) / TRUTH[setId].romCm - 1) * 100).toBeLessThan(3);
    expect(out.report.wonAlone.plate).toBeGreaterThan(300);
  });

  it("never lets the hands place a frame on a set where they could not be measured against the plate", () => {
    const unmeasured = Object.keys(READS).map((id) => frameByFrame(id).out.report).filter((r) => r.unmeasured.includes("hands"));
    expect(unmeasured.length).toBeGreaterThan(0);
    unmeasured.forEach((r) => expect(r.wonAlone.hands ?? 0).toBe(0));
  });
});

describe("every native tracker records the rule", () => {
  const nativeFrames: PoseFrame[] = times.map((t) => {
    const y = 0.5 + lift(t) * 0.5;
    const joint = (name: string, x: number, jy: number, confidence: number) => ({ name, x, y: jy, confidence });
    return {
      timestamp: t / 1000,
      frameWidth: 1080,
      frameHeight: 1920,
      joints: [
        joint("leftWrist", 0.4, y, 0.8),
        joint("rightWrist", 0.6, y, 0.3),
        joint("leftShoulder", 0.42, 0.6, 0.9),
        joint("rightShoulder", 0.58, 0.6, 0.9),
        joint("leftHip", 0.44, 0.4, 0.9),
        joint("rightHip", 0.56, 0.4, 0.9),
      ],
      coreMlImplement: { x: 0.5, y: y + 0.03, width: 0.1, height: 0.1, confidence: 0.6 },
    } as unknown as PoseFrame;
  });

  it("builds the record from the phone's own frames, in picture units, and changes no number", () => {
    const record = handoffRecordFromNative(nativeFrames);
    expect(record?.acted).toBe(false);
    expect(record?.leads).toBe(false);
    expect(record?.report?.frames).toBe(FRAMES);
    expect(record?.report?.wonAlone.left).toBeGreaterThan(FRAMES * 0.8);
    expect(record?.frames ? unpackHandoffLog(record.frames).t : []).toHaveLength(FRAMES);
    expect(record?.report?.settings.unitsPerMetre).toBeCloseTo(0.4, 1);
  });

  it("with no frames has no record and no error", () => {
    expect(handoffRecordFromNative([])).toBeNull();
  });

  it("keeps both records through the server's schema", () => {
    const record = handoffRecordFromNative(nativeFrames);
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    expect(recording.partial().parse({ frameHandoff: record }).frameHandoff).toEqual(record);
    expect(calibration.partial().parse({ frameHandoff: record }).frameHandoff).toEqual(record);
  });
});

describe("the rule is wired where a take is read", () => {
  // Comments are stripped first: a sentence about the rule must not pass for a call to it.
  const code = (path: string) =>
    readFileSync(resolve(__dirname, path), "utf8")
      .split("\n")
      .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*") && !line.trim().startsWith("/*"))
      .join("\n");

  it("the camera hook every native tracker shares builds the record", () => {
    expect(code("./use-av-body-tracking.ts")).toContain("frameHandoff: safely(() => handoffRecordFromNative(");
  });

  it("the bar tracker runs the rule in metres and decides by this lift's own record", () => {
    const dialog = code("../components/av-bar-tracker-dialog.tsx");
    expect(dialog).toContain("readTakeByHandoff({");
    expect(dialog).toContain("leads: liftTunables.values.frameHandoffLeads > 0");
    expect(dialog).toContain("handoffFrames.push(");
    expect(dialog).toContain("calibrationDiagnostics.frameHandoff =");
  });
});

describe("the held object's boxed size is recorded on every bar take", () => {
  const box = (width: number, confidence = 0.9, held = false) => ({ width, height: width * 0.6, confidence, frameWidth: 1080, frameHeight: 1920, held });

  it("reports the box's edges in pixels and at the take's scale", async () => {
    const { heldObjectSize } = await import("./held-object-size");
    const size = heldObjectSize(Array.from({ length: 40 }, (_, i) => box(0.06 + (i % 3) * 0.001)), "dumbbell", 0.0025)!;
    expect(size.label).toBe("dumbbell");
    expect(size.frames).toBe(40);
    expect(size.longEdgePx).toBeCloseTo(0.061 * 0.6 * 1920, 0);
    expect(size.longEdgeAtTakeScaleM).toBeCloseTo(size.longEdgePx * 0.0025, 3);
    expect(size.longEdgeSpread).toBeLessThan(0.05);
  });

  it("counts only boxes the detector was sure of and never a repeated one, and says nothing on too few", async () => {
    const { heldObjectSize } = await import("./held-object-size");
    expect(heldObjectSize(Array.from({ length: 40 }, () => box(0.06, 0.3)), "dumbbell", 0.0025)).toBeNull();
    expect(heldObjectSize(Array.from({ length: 40 }, () => box(0.06, 0.9, true)), "dumbbell", 0.0025)).toBeNull();
    expect(heldObjectSize(Array.from({ length: 5 }, () => box(0.06)), "dumbbell", 0.0025)).toBeNull();
    expect(heldObjectSize(Array.from({ length: 40 }, () => box(0.06)), "dumbbell", null)?.longEdgeAtTakeScaleM).toBeNull();
  });

  it("is written by the bar tracker and kept by the server's schema", async () => {
    const { heldObjectSize } = await import("./held-object-size");
    const size = heldObjectSize(Array.from({ length: 40 }, () => box(0.06)), "dumbbell", 0.0025);
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    expect(calibration.partial().parse({ heldObject: size }).heldObject).toEqual(size);
    const dialog = readFileSync(resolve(__dirname, "../components/av-bar-tracker-dialog.tsx"), "utf8");
    expect(dialog).toContain("heldObjectSize(objectBoxes,");
    expect(dialog).toContain("calibrationDiagnostics.heldObject = heldSize");
  });
});
