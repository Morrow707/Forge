import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { EquipmentOffsetLearner, MIN_EQUIPMENT_AGREEMENT_FRAMES, chooseBarPoint, type EquipmentPoint } from "./equipment-bar-point";

/** 2026-12-08 bench beside the OVR: range -2.0%, mean +37%. From the side the plate hides the
 *  hands, the wrists were seen at 0.1-0.2 visibility and jittered about 15cm, and the plate never
 *  stood in: weak wrists taught its offset (spread 0.36 grips against the 0.25 limit on 12-04,
 *  with the plate locked 391 frames) and a weak wrist always beat it. Rule #2: fix the finding. */
const GRIP_UNITS = 0.8;
const OFFSET_Y = 0.1;
const JITTER_M = 0.25;
const PLATE_CONFIDENCE = 0.9;
const HAND_CONFIDENCE = 0.6;
const WEAK_CONFIDENCE = 0.15;
const FRAMES = MIN_EQUIPMENT_AGREEMENT_FRAMES * 2;
const always = () => true;
const never = () => false;

const plateAt = (y: number): EquipmentPoint => ({ x: 0, y, confidence: PLATE_CONFIDENCE });
const handsAt = (y: number, confidence = HAND_CONFIDENCE) => ({ x: 0, y: y + OFFSET_Y, confidence });
const jitter = (i: number) => (i % 2 === 0 ? JITTER_M : -JITTER_M);

function taught(weakToo: boolean): EquipmentOffsetLearner {
  const learner = new EquipmentOffsetLearner();
  Array.from({ length: FRAMES }).forEach((_, i) => {
    const y = i * 0.01;
    chooseBarPoint({ hands: handsAt(y), handsWeak: false, equipment: plateAt(y), label: "plate", learner, gripWidthUnits: GRIP_UNITS, plausible: always });
    const weak = { ...handsAt(y, WEAK_CONFIDENCE), y: y + OFFSET_Y + jitter(i) };
    if (weakToo) learner.observe(plateAt(y), weak, "plate");
    else chooseBarPoint({ hands: weak, handsWeak: true, equipment: plateAt(y), label: "plate", learner, gripWidthUnits: GRIP_UNITS, plausible: never });
  });
  return learner;
}

describe("who places the bar when the wrists are weakly seen", () => {
  it("weak wrists that teach the offset stop the plate earning the vote, which is the premise", () => {
    expect(taught(true).ready(GRIP_UNITS)).toBe(false);
  });

  it("weak wrists teach nothing, so the plate earns the vote from the frames seen well", () => {
    const learner = taught(false);
    expect(learner.ready(GRIP_UNITS)).toBe(true);
    expect(learner.agreementFrames).toBe(FRAMES);
  });

  it("an earned plate places the bar on a weak-wrist frame, at the learned offset", () => {
    const learner = taught(false);
    const y = 0.5;
    const choice = chooseBarPoint({ hands: { ...handsAt(y, WEAK_CONFIDENCE), y: y + OFFSET_Y + JITTER_M }, handsWeak: true, equipment: plateAt(y), label: "plate", learner, gripWidthUnits: GRIP_UNITS, plausible: always });
    expect(choice.from).toBe("equipment_over_weak_hands");
    expect(choice.point?.y).toBeCloseTo(y + OFFSET_Y, 6);
  });

  it("hands seen well keep their own frame, and the plate's reading is recorded beside it", () => {
    const learner = taught(false);
    const choice = chooseBarPoint({ hands: handsAt(0.5), handsWeak: false, equipment: plateAt(0.5), label: "plate", learner, gripWidthUnits: GRIP_UNITS, plausible: always });
    expect(choice.from).toBe("hands");
    expect(choice.impliedByEquipment?.y).toBeCloseTo(0.5 + OFFSET_Y, 6);
  });

  it("a plate that has not earned the vote leaves a weak wrist in place: a weak hand is still a hand", () => {
    const weak = handsAt(0.5, WEAK_CONFIDENCE);
    const choice = chooseBarPoint({ hands: weak, handsWeak: true, equipment: plateAt(0.5), label: "plate", learner: new EquipmentOffsetLearner(), gripWidthUnits: GRIP_UNITS, plausible: always });
    expect(choice.from).toBe("hands");
    expect(choice.point).toBe(weak);
  });

  it("a plate point the speed gate refuses leaves the weak wrist and is counted", () => {
    const weak = handsAt(0.5, WEAK_CONFIDENCE);
    const choice = chooseBarPoint({ hands: weak, handsWeak: true, equipment: plateAt(0.5), label: "plate", learner: taught(false), gripWidthUnits: GRIP_UNITS, plausible: never });
    expect(choice.from).toBe("hands");
    expect(choice.equipmentRefused).toBe(true);
  });

  it("with no hands at all the earned plate fills the frame, as before", () => {
    const choice = chooseBarPoint({ hands: null, handsWeak: false, equipment: plateAt(0.5), label: "plate", learner: taught(false), gripWidthUnits: GRIP_UNITS, plausible: always });
    expect(choice.from).toBe("equipment");
  });

  it("with no equipment on the frame the hands are returned untouched", () => {
    const hands = handsAt(0.5);
    const choice = chooseBarPoint({ hands, handsWeak: true, equipment: null, label: null, learner: taught(false), gripWidthUnits: GRIP_UNITS, plausible: always });
    expect(choice.point).toBe(hands);
  });

  it("the tracker asks this rule and no longer decides it inline", () => {
    const src = readFileSync(`${__dirname}/../components/av-bar-tracker-dialog.tsx`, "utf8");
    expect(src).toMatch(/const choice = chooseBarPoint\(\{/);
    expect(src).not.toMatch(/equipmentOffsets\.(observe|substitute)\(/);
  });
});
