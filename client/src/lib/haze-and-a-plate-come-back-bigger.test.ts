import { describe, expect, it } from "vitest";
import { FITTED_OVERRIDES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { trackingDiagnosticsSchema } from "@shared/schema";
import fs from "fs";
import path from "path";
import { hazeLevel } from "./haze";
import { followPlate, plateRulerTrack, type PlateBox, type PlateRead, type RestingPlate } from "./plate-ruler";

/**
 * 2026-12-29: five bench sets filmed into low sun through an open door. Two pure rules came out
 * of them: a picture's haze is measured and recorded, and a plate that comes off the rack toward
 * the phone and is boxed half again as wide is still the plate when it stays that size.
 */
const SIDE = 64;
const RGBA = 4;
const OPAQUE = 255;
const picture = (pixel: (x: number, y: number) => number[]) =>
  new Uint8ClampedArray(SIDE * SIDE * RGBA).map((_, i) => {
    const p = Math.floor(i / RGBA);
    const channel = i % RGBA;
    return channel === RGBA - 1 ? OPAQUE : pixel(p % SIDE, Math.floor(p / SIDE))[channel];
  });
// A dark disc on a saturated panel beside a dark wall: a clear gym picture in miniature.
const clear = picture((x, y) => (Math.hypot(x - 20, y - 32) < 10 ? [12, 12, 14] : x > 40 ? [230, 160, 20] : [20, 30, 45]));
// The same scene under an even grey veil.
const VEIL = 110;
const KEPT = 0.5;
const hazy = picture((x, y) => [0, 1, 2].map((c) => clear[(y * SIDE + x) * RGBA + c] * KEPT + VEIL));

describe("haze is measured", () => {
  it("reads a veiled picture as much hazier than the clear one", () => {
    expect(hazeLevel(clear, SIDE, SIDE)).toBeLessThan(0.15);
    expect(hazeLevel(hazy, SIDE, SIDE)).toBeGreaterThan(0.35);
  });

  it("reads a black picture as no haze, never a division by nothing", () => {
    expect(hazeLevel(picture(() => [0, 0, 0]), SIDE, SIDE)).toBe(0);
  });

  it("is kept by the take's record through the save", () => {
    const shape = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap().shape.plateReader.unwrap();
    expect(shape.parse({ hazeLevel: 0.329 }).hazeLevel).toBe(0.329);
  });
});

const READ_HZ = 30;
const REST = { x: 400, top: 300, w: 69, h: 119 };
const PRESSED = { w: 110, h: 135 };
const TRAVEL = 96;
const CM_PER_PLATE = 45;
const SURE = 0.85;
const box = (x: number, top: number, w: number, h: number, c: number): PlateBox => ({ x1: x, y1: top, x2: x + w, y2: top + h, c });
const atRest = (seconds: number, from: number): PlateRead[] =>
  Array.from({ length: READ_HZ * seconds }, (_, k) => ({ t: from + k / READ_HZ, boxes: [box(REST.x, REST.top, REST.w, REST.h, SURE)] }));
/** A second on the rack, half a second unseen while it is lifted off, then three presses boxed
 *  at `size`, then back on the rack. */
function benchReads(size: { w: number; h: number }, extra: (k: number) => PlateBox[] = () => []): PlateRead[] {
  const unseen = Array.from({ length: READ_HZ / 2 }, (_, k) => ({ t: 1 + k / READ_HZ, boxes: [] as PlateBox[] }));
  const lift = Array.from({ length: READ_HZ * 3 }, (_, k) => {
    // Down and up at a steady speed, so the plate never sits still long enough to look racked.
    const phase = (k % READ_HZ) / READ_HZ;
    const top = REST.top + 20 + TRAVEL * (phase < 0.5 ? phase * 2 : 2 - phase * 2);
    return { t: 1.5 + k / READ_HZ, boxes: [box(REST.x - 15, top, size.w, size.h, SURE), ...extra(k)] };
  });
  return [...atRest(1, 0), ...unseen, ...lift, ...atRest(1, 4.5)];
}
const reading = (reads: PlateRead[]) => {
  const track = plateRulerTrack(reads);
  if (!track) return null;
  const ys = track.points.map((p) => p.y * 100);
  return { cm: Math.max(...ys) - Math.min(...ys), followedShare: track.report.followed / track.report.reads };
};

// The plate as it sat on the rack for the first second, handed to the follower directly so each
// case is about the follower and not about which boxes happen to look racked.
const RACKED: RestingPlate = { reads: READ_HZ, readIndexes: Array.from({ length: READ_HZ }, (_, k) => k), cx: REST.x + REST.w / 2, top: REST.top, w: REST.w, h: REST.h };
const LIFT_FROM = 1.5;
const LIFT_TO = 4.5;
const followedInLift = (reads: PlateRead[]) => {
  const f = followPlate(reads, RACKED);
  return reads.filter((r, i) => r.t >= LIFT_FROM && r.t < LIFT_TO && f.top[i] != null).length;
};
const LIFT_READS = READ_HZ * 3;

describe("a plate that comes back bigger and stays that size is still the plate", () => {
  it("follows the plate through the lift when it is pressed at half again its resting width", () => {
    expect(followedInLift(benchReads(PRESSED))).toBeGreaterThan(LIFT_READS * 0.9);
    const out = reading(benchReads(PRESSED));
    expect(out!.cm).toBeGreaterThan((TRAVEL / PRESSED.h) * CM_PER_PLATE * 0.95);
    expect(out!.cm).toBeLessThan((TRAVEL / PRESSED.h) * CM_PER_PLATE * 1.25);
  });

  it("does not take a box whose size keeps changing", () => {
    // Somebody passing: each read's box a different size from every other.
    const passing = benchReads(PRESSED).map((r, k) => ({ t: r.t, boxes: r.boxes.map((b) => (b.x2 - b.x1 > REST.w + 1 ? { ...b, x2: b.x1 + PRESSED.w * (0.7 + ((k * 7) % 10) * 0.06), y2: b.y1 + PRESSED.h * (0.9 + ((k * 3) % 10) * 0.04) } : b)) }));
    expect(followedInLift(passing)).toBeLessThan(LIFT_READS * 0.2);
  });

  it("does not take a big sure box seen on only a few reads", () => {
    const passerBy = [...atRest(1, 0), ...Array.from({ length: 4 }, (_, k) => ({ t: 1.5 + k / READ_HZ, boxes: [box(REST.x - 15, REST.top + 60, PRESSED.w, PRESSED.h, SURE)] })), ...atRest(2, 2)];
    const f = followPlate(passerBy, RACKED);
    expect(passerBy.filter((r, i) => r.boxes[0].x2 - r.boxes[0].x1 > REST.w + 1 && f.top[i] != null)).toHaveLength(0);
  });

  it("does not take a box far larger than a plate could have become", () => {
    expect(followedInLift(benchReads({ w: REST.w * 2.2, h: REST.h * 1.6 }))).toBe(0);
  });

  it("does not take an unsure box at the new size", () => {
    const unsure = benchReads(PRESSED).map((r) => ({ t: r.t, boxes: r.boxes.map((b) => (b.x2 - b.x1 > REST.w + 1 ? { ...b, c: 0.3 } : b)) }));
    expect(followedInLift(unsure)).toBe(0);
  });

  it("follows a plate that keeps its size exactly as before", () => {
    expect(followedInLift(benchReads({ w: REST.w, h: REST.h }))).toBeGreaterThan(LIFT_READS * 0.9);
  });
});

describe("the bench reads its saved clip with its own detector", () => {
  const reader = fs.readFileSync(path.resolve(__dirname, "plate-reader.ts"), "utf8");
  const hook = fs.readFileSync(path.resolve(__dirname, "use-av-body-tracking.ts"), "utf8");
  const models = Array.from(reader.matchAll(/url: "(\/models\/[a-z-]+\.onnx)"|url: (PLATE_READER_MODEL_URL)/g)).map((m) => m[1] ?? "/models/plate-reader.onnx");

  it("is the bench's own setting and no other lift's", () => {
    expect(cameraTunablesFor("Bench Press").values.plateReaderModel).toBe(1);
    const others = Object.entries(FITTED_OVERRIDES).filter(([lift, own]) => lift !== "Bench Press" && (own as Record<string, number>).plateReaderModel != null);
    expect(others).toEqual([]);
    ["Back Squat", "Romanian Deadlift", "Barbell Shoulder Press", "Pendlay Row"].forEach((lift) => expect(cameraTunablesFor(lift).values.plateReaderModel, lift).toBe(0));
  });

  it("names a detector file that is in the app for every model a lift can ask for", () => {
    expect(models).toHaveLength(2);
    models.forEach((url) => expect(fs.existsSync(path.resolve(__dirname, "../../public", url.slice(1))), url).toBe(true));
    const asked = Object.values(FITTED_OVERRIDES).map((own) => (own as Record<string, number>).plateReaderModel ?? 0);
    asked.forEach((index) => expect(index).toBeLessThan(models.length));
  });

  it("is handed to the reader from the lift's own record", () => {
    expect(hook).toMatch(/openPlateReader\(url, options\?\.liftName != null \? cameraTunablesFor\(options\.liftName\)\.values\.plateReaderModel : 0\)/);
  });

  it("starts the plate reader only once the phone's own read of the take has settled", () => {
    const code = hook.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).toMatch(/const plateBlob = Promise\.all\(\[blobPromise, phoneReadSettled\]\)/);
    expect(code).toMatch(/startPlateReader\(\s*plateBlob,/);
    expect(code).not.toMatch(/startPlateReader\(\s*blobPromise,/);
    expect(code).toMatch(/\.finally\(\(\) => \{[^}]*phoneRead\.settled\(\);/);
  });
});
