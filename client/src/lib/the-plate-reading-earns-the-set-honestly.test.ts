/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example, ts-patterns/prefer-await-to-then -- rep counts, centimetres and milliseconds in a test; the patterns quote source lines */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isStalePicture, pictureFingerprint } from "./plate-reader";
import {
  EVEN_READ_STRIDE,
  PLATE_READER_LEAD_MAX_MS,
  emptyPlateReaderReport,
  evenReadCount,
  regionReadOrder,
  startPlateReader,
  type PlateClipReader,
  type PlateReaderReport,
} from "./plate-reader-runner";
import { decideByPlateRuler, repSpread } from "./plate-ruler-read";
import type { PlateBox } from "./plate-ruler";

/**
 * THE FIRST BENCH FILMED WITH THE PLATE READER (2026-12-22, build 1000) MISSED BY 20% ON AVERAGE.
 *
 * The same five clips, read in a desktop browser by the same code, give eight of eight reps within
 * a few percent on every set. What went wrong was on the phone:
 *  - the read was cut short on all five sets, and a read cut short was dense over the start of the
 *    clip and thin over the reps;
 *  - the reader shared the phone's video decoder with two other readers of the same clip, and its
 *    pictures were often the one from before the seek (the plate was seen away from its rest on 40
 *    of 512 reads where the desktop sees 141 of 470 on that clip);
 *  - set 2 took a 3-rep plate reading over hands that had found 6 of 8;
 *  - set 1 shipped eight hand "reps" of 11 to 15cm while the plate beside them travelled 35cm.
 * Each rule below is one of those, and each case fails with its rule taken out (the mutations run
 * are named in the commit).
 */
describe("a read cut short has still read the whole take evenly", () => {
  it("covers the clip at every second moment before it adds detail anywhere", () => {
    const planned = 1000;
    const order = regionReadOrder(planned);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: planned }, (_, k) => k));
    const even = new Set(order.slice(0, evenReadCount(planned)));
    expect(Array.from({ length: planned }, (_, k) => k).filter((k) => k % EVEN_READ_STRIDE === 0).every((k) => even.has(k))).toBe(true);
  });

  it("at any cut, no part of the clip is more than a few moments from a read", () => {
    const planned = 1000;
    const order = regionReadOrder(planned);
    // The phone's first bench set stopped after 527 reads around the plate; every cut from the
    // first group on must leave no hole wider than that group's own spacing.
    [250, 400, 527, 640, 800].forEach((cut) => {
      const seen = order.slice(0, cut).sort((a, b) => a - b);
      const widest = seen.reduce((gap, k, i) => (i === 0 ? gap : Math.max(gap, k - seen[i - 1])), 0);
      expect(widest, `cut at ${cut}`).toBeLessThanOrEqual(4);
      expect(seen[seen.length - 1], `cut at ${cut}`).toBeGreaterThan(planned - 5);
    });
  });
});

describe("a picture left over from before the seek is not a read", () => {
  const bytes = (seed: number) => Uint8ClampedArray.from({ length: 4000 }, (_, i) => (i * 31 + seed) % 256);

  it("tells two different pictures apart and knows the same one", () => {
    expect(pictureFingerprint(bytes(1))).toBe(pictureFingerprint(bytes(1)));
    expect(pictureFingerprint(bytes(1))).not.toBe(pictureFingerprint(bytes(2)));
  });

  it("is stale only when the same picture comes back for a different moment of the same square", () => {
    const last = { fingerprint: 7, t: 1.0, key: "0,0,720,320" };
    expect(isStalePicture(last, { fingerprint: 7, t: 1.133, key: "0,0,720,320" })).toBe(true);
    expect(isStalePicture(last, { fingerprint: 8, t: 1.133, key: "0,0,720,320" })).toBe(false);
    expect(isStalePicture(last, { fingerprint: 7, t: 1.0, key: "0,0,720,320" })).toBe(false);
    expect(isStalePicture(last, { fingerprint: 7, t: 1.133, key: "90,150,620,320" })).toBe(false);
    expect(isStalePicture(null, { fingerprint: 7, t: 1.133, key: "0,0,720,320" })).toBe(false);
  });

  it("the reader asks again and then leaves the moment unread, and counts both", () => {
    const src = readFileSync(join(process.cwd(), "client/src/lib/plate-reader.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).toMatch(/if \(!isStalePicture\(lastPicture, picture\) \|\| waits\.length === 0\) return \{ pixels, picture \};\s*stats\.staleRetries \+= 1;/);
    expect(src).toMatch(/if \(isStalePicture\(lastPicture, picture\)\) \{\s*stats\.staleDropped \+= 1;\s*return null;/);
  });
});

describe("where the plate leads, the take waits for the even read and no longer", () => {
  const box: PlateBox = { x1: 300, y1: 400, x2: 380, y2: 540, c: 0.9 };
  // A plate that rests, then moves down and back every two seconds, read at `perReadMs` a read.
  const slowReader = (perReadMs: number, seconds = 4): PlateClipReader => ({
    clipWidth: 720,
    clipHeight: 1280,
    duration: seconds,
    readAt: async (t) => {
      await new Promise((r) => setTimeout(r, perReadMs));
      const dy = 110 * Math.abs(Math.sin((Math.PI * t) / 2));
      return [{ ...box, y1: box.y1 + dy, y2: box.y2 + dy }];
    },
    stats: () => ({ staleRetries: 2, staleDropped: 1, seekTimeouts: 0 }),
    close: () => {},
  });

  it("stops at its budget when it may not lead, cut short", async () => {
    const run = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => slowReader(4));
    const out = await run.finish(150);
    expect(out.report.cutShortByBudget).toBe(true);
    expect(out.report.evenReadDone).toBe(false);
    expect(out.report.waitedPastBudgetMs).toBe(0);
  });

  it("waits past its budget for the even read when it may lead, and stops there, not at the limit", async () => {
    const run = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => slowReader(4));
    const started = Date.now();
    const out = await run.finish(150, 20000);
    expect(out.report.evenReadDone).toBe(true);
    expect(out.report.waitedPastBudgetMs).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(6000);
    // 4 seconds at 30 a second: 30 whole-picture reads, then the even read around the plate.
    expect(out.report.regionReads).toBeGreaterThanOrEqual(evenReadCount(out.report.readsPlanned));
    expect(out.report.builtFrom).toBe("region");
    expect(out.report.staleDropped).toBe(1);
    expect(out.report.staleRetries).toBe(2);
  });

  it("never waits past the lead limit (Rule #1: the take is not held forever)", async () => {
    const run = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => slowReader(40));
    const started = Date.now();
    const out = await run.finish(100, 600);
    expect(Date.now() - started).toBeLessThan(4000);
    expect(out.report.cutShortByBudget).toBe(true);
    expect(out.report.evenReadDone).toBe(false);
    expect(PLATE_READER_LEAD_MAX_MS).toBeLessThanOrEqual(45000);
  });

  it("tells the other clip readers when it has stopped reading, however it stopped", async () => {
    const done = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => slowReader(0, 1));
    await done.idle;
    const cut = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => slowReader(30));
    const state = { idle: false };
    void cut.idle.then(() => {
      state.idle = true;
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(state.idle).toBe(false);
    await cut.finish(50);
    await cut.idle;
    expect(state.idle).toBe(true);
    const failed = startPlateReader(Promise.reject(new Error("no saved copy")), async () => slowReader(0));
    await failed.idle;
    const abandoned = startPlateReader(new Promise<Blob>(() => {}), async () => slowReader(0));
    abandoned.abandon();
    await abandoned.idle;
  });

  it("the hook gives the plate reader the clip first only on a lift where the plate leads or sets the size", () => {
    const hook = readFileSync(join(process.cwd(), "client/src/lib/use-av-body-tracking.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(hook).toMatch(/const plateLeadsHere = plateReader != null && options\?\.liftName != null && cameraTunablesFor\(options\.liftName\)\.values\.plateRulerLeads > 0;/);
    // 2026-12-29: the squat and the RDL, where the plate sets the size, get the same first turn and
    // wait only for the whole-picture first look to reach the end of the clip.
    expect(hook).toMatch(/const plateSetsScaleHere = !plateLeadsHere && plateReader != null && options\?\.liftName != null && cameraTunablesFor\(options\.liftName\)\.values\.plateRulerSetsScale > 0;/);
    expect(hook).toMatch(/const plateReadsFirst = plateLeadsHere \|\| plateSetsScaleHere;/);
    expect(hook).toMatch(/plateReader && plateReadsFirst\s*\? await plateReader\.finish\(PLATE_READER_BUDGET_MS, PLATE_READER_LEAD_MAX_MS, plateSetsScaleHere \? "first_look" : "even_read"\)\s*: null/);
    expect(hook).toMatch(/const skeletonBlob = plateReadsFirst && plateReader \?/);
    // And it is collected before the skeleton readers are.
    expect(hook.indexOf("plateReader.finish(PLATE_READER_BUDGET_MS, PLATE_READER_LEAD_MAX_MS")).toBeLessThan(hook.indexOf("secondSkeleton.finish("));
  });

  it("a lift where the plate sets the size waits past the budget only until the first look has reached the end of the clip", async () => {
    const planned = 300; // a 10 second clip
    const asked: { k: number; side: number }[] = [];
    const slow: PlateClipReader = {
      clipWidth: 720,
      clipHeight: 1280,
      duration: planned / 30,
      readAt: async (t, region) => {
        asked.push({ k: Math.round(t * 30), side: region.side });
        await new Promise((r) => setTimeout(r, 6));
        return [{ x1: 100, y1: 400, x2: 160, y2: 540, c: 0.9 }];
      },
      close: () => {},
    };
    const run = startPlateReader(Promise.resolve(new Blob()), async () => slow, 480);
    const out = await run.finish(1, 8000, "first_look");
    expect(out.report.coversWholeTake).toBe(true);
    // The whole-picture pass ran in clip order at every fourth moment, to the end of the clip...
    const firstLook = asked.slice(0, planned / 4).map((a) => a.k);
    expect(firstLook).toEqual(Array.from({ length: planned / 4 }, (_, i) => i * 4));
    // ...and the take did not then wait for the even read around the plate (150 more reads): it
    // stopped at the next look at the clock (a quarter of a second, about 40 reads here).
    expect(asked.length).toBeLessThan(planned / 4 + 120);
    expect(out.report.evenReadDone).toBe(false);
  });
});

describe("the plate's reading never takes a set on a worse count, and the hands' never on a wrong size", () => {
  const ruler = { reads: 500, followed: 480, travelHeights: 0.8, heightPx: 148 };
  const report = { ...emptyPlateReaderReport(null, 1000), ran: true, coversWholeTake: true, ruler } as unknown as PlateReaderReport;
  const set = (roms: number[], mean = 0.7) => ({
    repBreakdown: roms.map((romCm) => ({ romCm })),
    romCm: roms.reduce((a, b) => a + b, 0) / roms.length,
    meanVelocityMps: mean,
    peakVelocityMps: mean * 1.4,
  });
  const eight = (cm: number) => Array.from({ length: 8 }, () => cm);

  it("bench set 2: a plate that found 3 of 8 does not take the set from hands that found 6", () => {
    const out = decideByPlateRuler({ leads: true, loggedReps: 8, hands: set([16, 15, 16, 17, 15, 16]), plate: set([24, 25, 25]), report, plateDiameterM: 0.45 });
    expect(out.decision.acted).toBe(false);
    expect(out.decision.because).toMatch(/further from the logged count than the hands'/);
    expect(out.metrics?.repBreakdown).toHaveLength(6);
  });

  it("a plate as close to the count as the hands, or closer, still reads the set", () => {
    expect(decideByPlateRuler({ leads: true, loggedReps: 8, hands: set(eight(30)), plate: set(eight(37)), report, plateDiameterM: 0.45 }).decision.rule).toBe("plate_reads_the_set");
    expect(decideByPlateRuler({ leads: true, loggedReps: 8, hands: set([30, 30, 30, 30, 30, 30]), plate: set([37, 37, 37, 37, 37, 37, 37]), report, plateDiameterM: 0.45 }).decision.acted).toBe(true);
    expect(decideByPlateRuler({ leads: true, loggedReps: 8, hands: set([30, 30, 30, 30, 30, 30]), plate: set([37, 37, 37, 37, 37, 37]), report, plateDiameterM: 0.45 }).decision.acted).toBe(true);
  });

  it("bench set 1: eight hand reps of 20cm beside a plate that travelled 35cm are measured with the plate's ruler", () => {
    const asked: number[] = [];
    const out = decideByPlateRuler({
      leads: true,
      loggedReps: 8,
      hands: set(eight(20.2), 0.48),
      plate: set([34, 35, 35.4], 0.74),
      report,
      plateDiameterM: 0.45,
      remeasureHands: (factor) => {
        asked.push(factor);
        return set(eight(20.2 * factor), 0.48 * factor);
      },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toBeCloseTo(34.8 / 20.2, 2);
    expect(out.decision.acted).toBe(false);
    expect(out.decision.rule).toBe("hands_count_plate_ruler");
    expect(out.metrics?.repBreakdown).toHaveLength(8);
    expect(out.metrics?.romCm).toBeCloseTo(34.8, 0);
    expect(out.decision.handsRemeasuredBy).toBeCloseTo(1.723, 2);
    expect(out.decision.handsRemeasured?.reps).toBe(8);
    // The hands' own reading stays on the record beside it.
    expect(out.decision.hands?.romCm).toBeCloseTo(20.2, 1);
  });

  it("leaves the hands alone when they agree with the plate, when the plate's reps are not alike, when it has too few, or when the re-read loses the count", () => {
    const remeasureHands = (factor: number) => set(eight(20.2 * factor));
    const base = { leads: true, loggedReps: 8, report, plateDiameterM: 0.45, remeasureHands };
    // Within the band: the same bar, the same travel.
    expect(decideByPlateRuler({ ...base, hands: set(eight(31)), plate: set([34, 35, 35]) }).decision.rule).toBe("hands_read_the_set");
    // The plate's own reps scattered: not a ruler.
    expect(repSpread(set([20, 35, 48]))).toBeGreaterThan(0.25);
    expect(decideByPlateRuler({ ...base, hands: set(eight(20.2)), plate: set([20, 35, 48]) }).decision.rule).toBe("hands_read_the_set");
    // Two reps are not enough.
    expect(decideByPlateRuler({ ...base, hands: set(eight(20.2)), plate: set([35, 35]) }).decision.rule).toBe("hands_read_the_set");
    // A re-read that drops reps is not kept.
    const lost = decideByPlateRuler({ ...base, hands: set(eight(20.2)), plate: set([34, 35, 35]), remeasureHands: () => set([35, 35, 35, 35, 35]) });
    expect(lost.decision.rule).toBe("hands_read_the_set");
    expect(lost.metrics?.romCm).toBeCloseTo(20.2, 1);
    // And never on a lift whose record does not let the plate lead.
    expect(decideByPlateRuler({ ...base, leads: false, hands: set(eight(20.2)), plate: set([34, 35, 35]) }).metrics?.romCm).toBeCloseTo(20.2, 1);
  });

  it("never returns nothing when the hands had a reading (Rule #1)", () => {
    const out = decideByPlateRuler({ leads: true, loggedReps: 8, hands: set(eight(20)), plate: null, report: null, plateDiameterM: 0.45, remeasureHands: () => null });
    expect(out.metrics).not.toBeNull();
    expect(out.decision.rule).toBe("hands_read_the_set");
  });
});
