/* eslint-disable ts-patterns/no-magic-numbers -- a test of measured lengths: the numbers are the readings */
import { describe, expect, it } from "vitest";
import {
  HELD_OBJECT_MIN_TAKES_TO_READ,
  MAX_HELD_OBJECT_READINGS,
  heldObjectKey,
  learnHeldObject,
  readHeldObject,
  type HeldObjectMemory,
} from "./held-object-memory";

/**
 * THE ATHLETE'S OWN DUMBBELLS, LEARNED BY THE CAMERA. The five readings are the 2026-12-18 dumbbell
 * presses' boxed length at the scale the OVR requires (held-object-size.ts).
 */
const PRESSES_M = [0.142, 0.157, 0.158, 0.157, 0.149];
const KEY = heldObjectKey("dumbbell", 15.876)!;
const teach = (readings: number[], from: HeldObjectMemory | null = null) =>
  readings.reduce<HeldObjectMemory | null>((m, r) => learnHeldObject(m, KEY, { longEdgeAtTakeScaleM: r, longEdgeSpread: 0.02 }) ?? m, from);

describe("the camera's memory of the object in the athlete's hand", () => {
  it("names an object by its class and weight, and learns only equipment whose size is not a standard", () => {
    expect(KEY).toBe("dumbbell@15.9kg");
    expect(heldObjectKey("kettlebell", 24)).toBe("kettlebell@24kg");
    expect(heldObjectKey("plate", 20)).toBeNull();
    expect(heldObjectKey("dumbbell", null)).toBeNull();
    expect(heldObjectKey("dumbbell", 0)).toBeNull();
    expect(heldObjectKey(null, 20)).toBeNull();
  });

  it("takes the middle of its readings as the size, and one odd take does not move it", () => {
    const memory = teach(PRESSES_M)!;
    expect(memory[KEY]).toMatchObject({ sizeM: 0.157, takes: 5 });
    expect(teach([0.21], memory)![KEY].sizeM).toBe(0.157);
  });

  it("is not read back until three takes agree", () => {
    const two = teach(PRESSES_M.slice(0, HELD_OBJECT_MIN_TAKES_TO_READ - 1))!;
    expect(readHeldObject(two, KEY, 120, 0.0013)).toMatchObject({ settled: false, scale: null, overTakeScale: null });
    const scattered = teach([0.1, 0.15, 0.2, 0.25])!;
    expect(readHeldObject(scattered, KEY, 120, 0.0013)!.settled).toBe(false);
    const settled = readHeldObject(teach(PRESSES_M), KEY, 120, 0.0013)!;
    expect(settled.settled).toBe(true);
    expect(settled.scale).toBeCloseTo(0.157 / 120, 8);
    expect(settled.overTakeScale).toBeCloseTo(0.157 / 120 / 0.0013, 3);
  });

  it("says nothing about an object it has never seen, and keeps each weight its own", () => {
    const memory = teach(PRESSES_M)!;
    const heavier = heldObjectKey("dumbbell", 31.75)!;
    expect(readHeldObject(memory, heavier, 120, 0.0013)).toBeNull();
    expect(readHeldObject(null, KEY, 120, 0.0013)).toBeNull();
    const both = learnHeldObject(memory, heavier, { longEdgeAtTakeScaleM: 0.19, longEdgeSpread: 0.01 })!;
    expect(both[KEY].sizeM).toBe(0.157);
    expect(both[heavier]).toMatchObject({ sizeM: 0.19, takes: 1 });
  });

  it("learns nothing from a take with no scale, a box that wandered, or a length no dumbbell has", () => {
    expect(learnHeldObject(null, KEY, { longEdgeAtTakeScaleM: null, longEdgeSpread: 0.01 })).toBeNull();
    expect(learnHeldObject(null, KEY, { longEdgeAtTakeScaleM: 0.157, longEdgeSpread: 0.3 })).toBeNull();
    expect(learnHeldObject(null, KEY, { longEdgeAtTakeScaleM: 2.4, longEdgeSpread: 0.01 })).toBeNull();
    expect(learnHeldObject(null, null, { longEdgeAtTakeScaleM: 0.157, longEdgeSpread: 0.01 })).toBeNull();
  });

  it("keeps the newest readings only", () => {
    const many = teach(Array.from({ length: MAX_HELD_OBJECT_READINGS + 5 }, (_, i) => 0.15 + i * 0.0001))!;
    expect(many[KEY].readingsM).toHaveLength(MAX_HELD_OBJECT_READINGS);
    expect(many[KEY].readingsM[0]).toBeCloseTo(0.1505, 4);
  });
});
