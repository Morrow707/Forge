/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- a test's own figures; the two patterns strip block and line comments from source before a scan */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FITTED_OVERRIDES, SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { trackingDiagnosticsSchema } from "@shared/schema";
import { PLATE_READER_INPUT, startPlateReader, type PlateClipReader } from "./plate-reader-runner";
import type { PlateBox } from "./plate-ruler";

/**
 * THE PLATE READER'S FIRST LOOK IS A PER-LIFT SIZE (2026-12-22).
 *
 * Measured on 34 held-back squat plates from 2026-12-17 (scripts/med-ball-detector/heldout): with
 * the whole picture squeezed to 320 the detectors find 1 to 8 of them, at 480 they find 10 to 28,
 * at 640 14 to 32. Once locked on a plate the 320 square finds 19 to 33. So the first look may be
 * larger on a lift that asks; the locked look stays 320 and a lift that does not ask is unchanged.
 */
const SECONDS = 4;
const plate = (t: number): PlateBox => ({ x1: 300, y1: 400 + 200 * Math.abs(Math.sin(t * 2)), x2: 390, y2: 540 + 200 * Math.abs(Math.sin(t * 2)), c: 0.9 });

function recordingReader(sizes: { whole: number[]; locked: number[] }): PlateClipReader {
  return {
    clipWidth: 720,
    clipHeight: 1280,
    duration: SECONDS,
    readAt: async (t, region, inputSize) => {
      (region.side > 720 ? sizes.whole : sizes.locked).push(inputSize);
      return [plate(t)];
    },
    close: () => {},
  };
}

async function run(firstLook?: number) {
  const sizes = { whole: [] as number[], locked: [] as number[] };
  const reader = startPlateReader(Promise.resolve(new Blob(["clip"])), async () => recordingReader(sizes), firstLook);
  const result = await reader.finish(20000);
  return { sizes, report: result.report };
}

describe("the plate reader's first look", () => {
  it("is the locked look's size unless a lift asks for more", async () => {
    const { sizes, report } = await run();
    expect(new Set(sizes.whole)).toEqual(new Set([PLATE_READER_INPUT]));
    expect(new Set(sizes.locked)).toEqual(new Set([PLATE_READER_INPUT]));
    expect(report.seedInput).toBe(PLATE_READER_INPUT);
  });

  it("reads the whole picture at the size asked for and the locked square at 320 still", async () => {
    const { sizes, report } = await run(480);
    expect(sizes.whole.length).toBeGreaterThan(0);
    expect(sizes.locked.length).toBeGreaterThan(0);
    expect(new Set(sizes.whole)).toEqual(new Set([480]));
    expect(new Set(sizes.locked)).toEqual(new Set([PLATE_READER_INPUT]));
    expect(report.seedInput).toBe(480);
  });

  it("is asked for by the squat and the RDL only, in sizes the detector accepts", () => {
    expect(SHARED_CAMERA_TUNABLES.plateFirstLookInput).toBe(320);
    expect(cameraTunablesFor("Back Squat").values.plateFirstLookInput).toBe(480);
    expect(cameraTunablesFor("Romanian Deadlift").values.plateFirstLookInput).toBe(480);
    const asking = Object.entries(FITTED_OVERRIDES).filter(([, own]) => (own as Record<string, number>).plateFirstLookInput != null).map(([lift]) => lift);
    expect(asking.sort()).toEqual(["Back Squat", "Romanian Deadlift"]);
    asking.forEach((lift) => expect(cameraTunablesFor(lift).values.plateFirstLookInput % 32, lift).toBe(0));
    // Neither lift's numbers come from the plate's reading, so a larger first look moves no number.
    asking.forEach((lift) => expect(cameraTunablesFor(lift).values.plateRulerLeads, lift).toBe(0));
    expect(cameraTunablesFor("Bench Press").values.plateFirstLookInput).toBe(320);
  });

  it("is handed to the reader by the camera hook from the lift's own record", () => {
    const hook = readFileSync(resolve(__dirname, "use-av-body-tracking.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const call = hook.slice(hook.indexOf("startPlateReader("));
    expect(call.slice(0, call.indexOf(": null"))).toContain("cameraTunablesFor(options.liftName).values.plateFirstLookInput");
  });

  it("keeps its size in the saved record", () => {
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const parsed = recording.partial().parse({ plateReader: { seedReads: 30, seedMs: 900, seedInput: 480 } });
    expect(parsed.plateReader?.seedInput).toBe(480);
  });
});
