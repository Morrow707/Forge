/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- test fixtures: pixel boxes, measured error bounds, reason sentences */
import { describe, expect, it } from "vitest";
import { trackingDiagnosticsSchema } from "@shared/schema";
import { FITTED_OVERRIDES, SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import benchReads from "./__fixtures__/plate-reads-2026-12-18-bench.json";
import capturesFixture from "./__fixtures__/ovr-2026-12-18-export.json";
import truthFixture from "./__fixtures__/ovr-2026-12-18-truth.json";
import { replayCapture, type StoredCapture } from "./capture-replay";
import {
  PLATE_DIAMETER_M,
  decodePlateBoxes,
  plateReadRegion,
  plateRulerTraceCm,
  plateRulerTrack,
  type PlateBox,
  type PlateRead,
} from "./plate-ruler";
import {
  PLATE_READER_BUDGET_MS,
  PLATE_READER_RECORD_ONLY_BUDGET_MS,
  emptyPlateReaderReport,
  regionFromSeed,
  regionReadOrder,
  startPlateReader,
  wholePictureRegion,
  type PlateClipReader,
  type PlateReaderReport,
} from "./plate-reader-runner";
import { decideByPlateRuler, plateRulerShortfall } from "./plate-ruler-read";

/**
 * THE PLATE AS ITS OWN RULER, on the five bench sets of 2026-12-18.
 *
 * The fixture holds the detector's plate boxes on each read of the five saved clips (numbers only:
 * a time and boxes in clip pixels; no picture). They were read off the clips on 2026-12-20 with the
 * model in client/public/models/plate-reader.onnx, a square around the plate at 320 input.
 * As filmed those five sets read -19.6 / +1.4 / +36.9 / -21.5 / +9.4% of the OVR's range, and set 4
 * counted seven reps.
 */
type FixtureSet = { clip: { width: number; height: number }; region: { x: number; y: number; side: number }; reads: (number | number[])[][] };
const FIXTURE = benchReads as unknown as Record<string, FixtureSet>;
const TRUTH = (truthFixture as unknown as { sets: Record<string, { romCm: number; meanVelocityMps: number }> }).sets;
const CAPTURES = capturesFixture as unknown as (StoredCapture & { setId: string })[];
const BENCH_SETS = Object.keys(FIXTURE);
const LOGGED_REPS = 8;

const toReads = (set: FixtureSet): PlateRead[] =>
  set.reads.map((r) => ({
    t: r[0] as number,
    boxes: (r.slice(1) as number[][]).map((b): PlateBox => ({ x1: b[0], y1: b[1], x2: b[2], y2: b[3], c: b[4] })),
  }));
const boundsOf = (set: FixtureSet) => ({ x: set.region.x, y: set.region.y, width: set.region.side, height: set.region.side });

function replayFromPlate(setId: string, reads: PlateRead[]) {
  const set = FIXTURE[setId];
  const track = plateRulerTrack(reads, boundsOf(set));
  if (!track) return null;
  const capture = CAPTURES.find((c) => c.setId === setId) as StoredCapture;
  const replay = replayCapture({
    ...capture,
    barPathTrace: plateRulerTraceCm(track),
    trackingDiagnostics: { calibration: { movementAxis: { x: 0, y: 1 }, positionScaleCorrection: 1 } },
  } as StoredCapture);
  return { track, replay };
}
const errorPct = (got: number, truth: number) => (got / truth - 1) * 100;

describe("the plate measures the bench by its own height", () => {
  it("has the five bench sets of 2026-12-18 in the fixture", () => {
    expect(BENCH_SETS).toHaveLength(5);
    BENCH_SETS.forEach((id) => expect(TRUTH[id].romCm, id).toBeGreaterThan(30));
  });

  it.each(BENCH_SETS)("%s: eight reps, range within 6%% of the OVR", (setId) => {
    const out = replayFromPlate(setId, toReads(FIXTURE[setId]));
    expect(out).not.toBeNull();
    expect(out?.replay.repCount).toBe(LOGGED_REPS);
    const rom = out?.replay.metrics?.romCm ?? 0;
    // Measured 2026-12-21: +3.0, +3.3, +4.4, +2.3, +3.4.
    expect(Math.abs(errorPct(rom, TRUTH[setId].romCm))).toBeLessThan(6);
    expect(errorPct(rom, TRUTH[setId].romCm)).toBeGreaterThan(0);
  });

  it.each(BENCH_SETS)("%s: mean speed within 14%% of the OVR, and above it", (setId) => {
    const mean = replayFromPlate(setId, toReads(FIXTURE[setId]))?.replay.metrics?.meanVelocityMps ?? 0;
    // Measured +6.0 to +12.3: the rep's time window reads short. Recorded, not fitted away here.
    const err = errorPct(mean, TRUTH[setId].meanVelocityMps);
    expect(err).toBeGreaterThan(0);
    expect(err).toBeLessThan(14);
  });

  it("is steadier across the five sets than the reading as filmed", () => {
    const errors = BENCH_SETS.map((id) => errorPct(replayFromPlate(id, toReads(FIXTURE[id]))?.replay.metrics?.romCm ?? 0, TRUTH[id].romCm));
    expect(Math.max(...errors) - Math.min(...errors)).toBeLessThan(3);
  });

  it("is not moved by a plate on a rack that never moves, however sure the detector is of it", () => {
    const setId = BENCH_SETS[0];
    const set = FIXTURE[setId];
    const plain = replayFromPlate(setId, toReads(set));
    const rackPlate: PlateBox = { x1: set.region.x + 20, y1: set.region.y + 40, x2: set.region.x + 110, y2: set.region.y + 180, c: 0.99 };
    const withRack = replayFromPlate(setId, toReads(set).map((r) => ({ ...r, boxes: [rackPlate, ...r.boxes] })));
    expect(withRack?.track.report.rest.top).toBeCloseTo(plain?.track.report.rest.top ?? 0, 0);
    expect(withRack?.replay.metrics?.romCm).toBeCloseTo(plain?.replay.metrics?.romCm ?? 0, 1);
    expect(withRack?.replay.repCount).toBe(LOGGED_REPS);
  });

  it("returns no track, never a made-up one, when no plate moved", () => {
    const still: PlateRead[] = Array.from({ length: 200 }, (_, k) => ({ t: k / 30, boxes: [{ x1: 100, y1: 300, x2: 190, y2: 440, c: 0.9 }] }));
    expect(plateRulerTrack(still)).toBeNull();
    expect(plateRulerTrack([])).toBeNull();
  });

  it("still reads the range from every other read (a pass cut short by its budget)", () => {
    BENCH_SETS.forEach((setId) => {
      const half = toReads(FIXTURE[setId]).filter((_, k) => k % 2 === 0);
      const rom = replayFromPlate(setId, half)?.replay.metrics?.romCm ?? 0;
      expect(Math.abs(errorPct(rom, TRUTH[setId].romCm)), setId).toBeLessThan(9);
    });
  });
});

describe("decoding the detector's output", () => {
  const ANCHORS = 3;
  const CLASSES = 8;
  const PLATE = 6;
  const output = () => {
    const out = new Float32Array((4 + CLASSES) * ANCHORS);
    const set = (row: number, a: number, v: number) => {
      out[row * ANCHORS + a] = v;
    };
    // anchor 0: a plate at the input's centre, 40x80. anchor 1: the same plate again, less sure.
    // anchor 2: something the model is surer is a barbell.
    [[160, 160, 40, 80], [162, 161, 42, 80], [60, 60, 30, 30]].forEach((b, a) => b.forEach((v, row) => set(row, a, v)));
    set(4 + PLATE, 0, 0.9);
    set(4 + PLATE, 1, 0.6);
    set(4 + PLATE, 2, 0.3);
    set(4, 2, 0.8);
    return out;
  };

  it("keeps one box per plate, in clip pixels, and drops a box surer of another class", () => {
    const boxes = decodePlateBoxes(output(), ANCHORS, CLASSES, PLATE, 320, { x: 100, y: 200, side: 640 });
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ x1: 380, y1: 440, x2: 460, y2: 600 });
    expect(boxes[0].c).toBeCloseTo(0.9, 5);
  });

  it("puts the square around the plate inside the picture", () => {
    const region = plateReadRegion({ centreX: 700, top: 10, height: 140 }, 720, 1280);
    expect(region.x + region.side).toBeLessThanOrEqual(720);
    expect(region.y).toBeGreaterThanOrEqual(0);
    expect(region.side).toBeLessThanOrEqual(720);
  });
});

describe("the plate reader's two passes", () => {
  it("visits every planned moment exactly once around the plate, coarse first", () => {
    const order = regionReadOrder(41);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 41 }, (_, k) => k));
    expect(order.slice(0, 3)).toEqual([2, 6, 10]);
  });

  it("hands the detector the whole picture as one centred square", () => {
    expect(wholePictureRegion(720, 1280)).toEqual({ x: -280, y: 0, side: 1280 });
    expect(wholePictureRegion(1280, 720)).toEqual({ x: 0, y: -280, side: 1280 });
  });

  it("looks around the plate that MOVED, not the one seen most", () => {
    const set = FIXTURE[BENCH_SETS[0]];
    const everyFourth = toReads(set).filter((_, k) => k % 4 === 0);
    const rackPlate: PlateBox = { x1: 30, y1: 900, x2: 120, y2: 1040, c: 0.99 };
    const region = regionFromSeed(everyFourth.map((r) => ({ ...r, boxes: [rackPlate, ...r.boxes] })), set.clip.width, set.clip.height);
    expect(region).not.toBeNull();
    // The rack plate sits at y 900-1040; the bar's plate rests near y 430.
    expect((region?.y ?? 0) + (region?.side ?? 0)).toBeLessThan(1000);
  });

  it("with no plate seen anywhere, has nowhere to look", () => {
    expect(regionFromSeed([{ t: 0, boxes: [] }], 720, 1280)).toBeNull();
  });

  const fakeReader = (set: FixtureSet, perReadMs = 0): PlateClipReader => {
    const reads = toReads(set);
    const duration = reads[reads.length - 1].t;
    return {
      clipWidth: set.clip.width,
      clipHeight: set.clip.height,
      duration,
      readAt: async (t) => {
        if (perReadMs) await new Promise((r) => setTimeout(r, perReadMs));
        const nearest = reads.reduce((best, r) => (Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), reads[0]);
        return nearest.boxes;
      },
      close: () => {},
    };
  };

  it("reads a whole take and builds the bar path from the pass around the plate", async () => {
    const set = FIXTURE[BENCH_SETS[1]];
    const run = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => fakeReader(set));
    const out = await run.finish();
    expect(out.report.ran).toBe(true);
    expect(out.report.cutShortByBudget).toBe(false);
    expect(out.report.coversWholeTake).toBe(true);
    expect(out.report.builtFrom).toBe("region");
    expect(out.report.regionReads).toBe(out.report.readsPlanned);
    expect(out.report.ruler?.travelHeights).toBeGreaterThan(0.5);
    expect(out.traceCm?.length).toBeGreaterThan(300);
  });

  it("never throws: a model that cannot load is a report with the reason", async () => {
    const run = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => {
      throw new Error("model did not load");
    });
    const out = await run.finish();
    expect(out.report.ran).toBe(false);
    expect(out.report.unavailableBecause).toBe("model did not load");
    expect(out.track).toBeNull();
    expect(out.traceCm).toBeNull();
  });

  it("never throws: a clip that never arrives is a report with the reason", async () => {
    const run = startPlateReader(Promise.reject(new Error("no saved copy")), async () => fakeReader(FIXTURE[BENCH_SETS[0]]));
    const out = await run.finish();
    expect(out.report.ran).toBe(false);
    expect(out.report.unavailableBecause).toBe("no saved copy");
  });

  it("waits 20 seconds at most where the plate leads and 6 where it only records", () => {
    expect(PLATE_READER_BUDGET_MS).toBeLessThanOrEqual(20000);
    expect(PLATE_READER_RECORD_ONLY_BUDGET_MS).toBeLessThanOrEqual(6000);
  });

  it("stops at its budget and says the read was cut short", async () => {
    const set = FIXTURE[BENCH_SETS[1]];
    const run = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => fakeReader(set, 5));
    const out = await run.finish(300);
    expect(out.report.cutShortByBudget).toBe(true);
    expect(out.report.coversWholeTake).toBe(false);
    expect(out.report.durationMs).toBeLessThan(4000);
  });
});

describe("overwatch's decision between the plate's reading and the hands'", () => {
  const ruler = { reads: 800, followed: 700, travelHeights: 0.8, heightPx: 140 };
  const report = { ...emptyPlateReaderReport(null, 1000), ran: true, coversWholeTake: true, ruler } as unknown as PlateReaderReport;
  const set = (reps: number, romCm: number) => ({ repBreakdown: Array.from({ length: reps }), romCm, meanVelocityMps: 0.8, peakVelocityMps: 1.1 });
  const decide = (over: Partial<Parameters<typeof decideByPlateRuler>[0]>) =>
    decideByPlateRuler({ leads: true, loggedReps: LOGGED_REPS, hands: set(8, 29), plate: set(8, 37), report, plateDiameterM: PLATE_DIAMETER_M, ...over });

  it("reads the set from the plate where the lift lets it lead and the read earned it", () => {
    const out = decide({});
    expect(out.decision.acted).toBe(true);
    expect(out.metrics?.romCm).toBe(37);
    expect(out.decision.plate?.romCm).toBe(37);
    expect(out.decision.hands?.romCm).toBe(29);
    expect(out.decision.plateMetresPerPixel).toBeCloseTo(0.45 / 140, 5);
  });

  it("records both and keeps the hands' reading on a lift whose record does not let the plate lead", () => {
    const out = decide({ leads: false });
    expect(out.decision.acted).toBe(false);
    expect(out.metrics?.romCm).toBe(29);
    expect(out.decision.plate?.romCm).toBe(37);
  });

  it("keeps the hands' reading, with the reason, when the plate's read did not earn the take", () => {
    expect(decide({ plate: null }).metrics?.romCm).toBe(29);
    expect(decide({ report: null }).decision.because).toMatch(/no moving plate/);
    expect(decide({ report: { ...report, ruler: { ...ruler, followed: 300 } } as unknown as PlateReaderReport }).decision.because).toMatch(/too few reads/);
    expect(decide({ report: { ...report, ruler: { ...ruler, travelHeights: 0.1 } } as unknown as PlateReaderReport }).decision.because).toMatch(/barely moved/);
    expect(decide({ plate: set(7, 37) }).decision.because).toMatch(/further from the logged count than the hands'/);
    expect(decide({ plate: set(7, 37) }).decision.acted).toBe(false);
    // A read that stopped partway through the clip saw only the first reps.
    const partway = decide({ report: { ...report, coversWholeTake: false } as unknown as PlateReaderReport, hands: set(6, 29), plate: set(3, 37) });
    expect(partway.decision.acted).toBe(false);
    expect(partway.decision.because).toMatch(/did not reach the end/);
  });

  it("still reads from the plate when neither reading met the logged count, and when none was logged", () => {
    expect(decide({ plate: set(7, 37), hands: set(6, 29) }).decision.acted).toBe(true);
    expect(decide({ plate: set(7, 37), hands: set(8, 29), loggedReps: null }).decision.acted).toBe(true);
  });

  it("never returns nothing when the hands had a reading (Rule #1)", () => {
    expect(decide({ plate: null, report: null }).metrics).not.toBeNull();
    expect(plateRulerShortfall(null, null, null, null)).toMatch(/no moving plate/);
  });
});

describe("the plate leads on the bench and nowhere else yet", () => {
  it("is the bench's own setting", () => {
    expect(SHARED_CAMERA_TUNABLES.plateRulerLeads).toBe(0);
    expect(FITTED_OVERRIDES["Bench Press"].plateRulerLeads).toBe(1);
    expect(cameraTunablesFor("Bench Press").values.plateRulerLeads).toBe(1);
    ["Back Squat", "Romanian Deadlift", "Barbell Shoulder Press", "Pendlay Row", "Incline Bench Press"].forEach((lift) =>
      expect(cameraTunablesFor(lift).values.plateRulerLeads, lift).toBe(0),
    );
  });
});

describe("the plate reader's records survive the save", () => {
  it("keeps every field of both records through the server's schema", () => {
    const set = FIXTURE[BENCH_SETS[0]];
    const track = plateRulerTrack(toReads(set), boundsOf(set));
    const plateReader: PlateReaderReport = {
      ...emptyPlateReaderReport(null, 1234),
      ran: true,
      coversWholeTake: true,
      modelLoadMs: 400,
      readsPlanned: 800,
      seedReads: 200,
      seedMs: 3000,
      regionReads: 800,
      regionMs: 9000,
      region: set.region,
      builtFrom: "region",
      ruler: track?.report ?? null,
    };
    const plateRuler = decideByPlateRuler({
      leads: true,
      loggedReps: LOGGED_REPS,
      hands: { repBreakdown: Array.from({ length: 8 }), romCm: 29, meanVelocityMps: 0.7, peakVelocityMps: 1 },
      plate: { repBreakdown: Array.from({ length: 8 }), romCm: 37, meanVelocityMps: 0.8, peakVelocityMps: 1.1 },
      report: plateReader,
      plateDiameterM: PLATE_DIAMETER_M,
    }).decision;
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const calibration = trackingDiagnosticsSchema.shape.calibration.unwrap().unwrap();
    expect(recording.partial().parse({ plateReader }).plateReader).toEqual(plateReader);
    expect(calibration.partial().parse({ plateRuler }).plateRuler).toEqual(plateRuler);
  });
});
