import { describe, expect, it } from "vitest";
import { chooseTheLifter } from "./the-lifter-among-several-people";
import type { PoseFrame, PoseJoint } from "./native-av-preview";

/** Round thirty set 4, 2026-11-30: an RDL with one person sitting to the left and one standing to
 *  the right. The phone's frame-by-frame choice slid onto the seated person at second 12 and
 *  stayed. These build that take: Vision's coordinates, bottom-left origin, 30 frames a second. */

const FPS = 30;
/** A standing body at x, feet at `feet`, `tall` high, hands at `hands` (0 = at the feet, 1 = shoulders). */
function person(x: number, hands: number, feet = 0.3, tall = 0.3): PoseJoint[] {
  const j = (name: string, dx: number, y: number): PoseJoint => ({ name, x: x + dx, y, confidence: 0.9 });
  const shoulder = feet + tall;
  return [
    j("leftShoulder", -0.04, shoulder), j("rightShoulder", 0.04, shoulder),
    j("leftHip", -0.03, feet + tall * 0.55), j("rightHip", 0.03, feet + tall * 0.55),
    j("leftAnkle", -0.03, feet), j("rightAnkle", 0.03, feet),
    j("leftWrist", -0.05, feet + tall * hands), j("rightWrist", 0.05, feet + tall * hands),
  ];
}
/** Eight reps: the hands go from the hips to the shins and back. */
const lifting = (i: number) => 0.3 + 0.25 * Math.cos((i / FPS) * Math.PI);
function frame(i: number, chosen: PoseJoint[], others: PoseJoint[][], extra: Partial<PoseFrame> = {}): PoseFrame {
  return { frameIndex: i, timestamp: i / FPS, tracked: true, joints: chosen, frameWidth: 720, frameHeight: 1280, otherBodies: others.length > 0 ? others : undefined, ...extra };
}
const SECONDS = 16;
const wristY = (f: PoseFrame) => f.joints.find((j) => j.name === "leftWrist")?.y;

describe("who did the lift, decided after the take", () => {
  it("a take with one person in it comes back untouched", () => {
    const frames = Array.from({ length: 60 }, (_, i) => frame(i, person(0.5, lifting(i)), []));
    const out = chooseTheLifter(frames);
    expect(out.frames).toBe(frames);
    expect(out.choice).toBeNull();
  });

  it("the phone slid onto a seated bystander for the back half: every frame is the lifter's again", () => {
    const frames = Array.from({ length: SECONDS * FPS }, (_, i) => {
      const athlete = person(0.5, lifting(i));
      const sitter = person(0.25, 0.45, 0.3, 0.18);
      const stander = person(0.78, 0.5);
      return i < 6 * FPS ? frame(i, athlete, [sitter, stander]) : frame(i, sitter, [athlete, stander]);
    });
    const out = chooseTheLifter(frames);
    expect(out.choice?.people).toBe(3);
    expect(out.choice?.changedThePerson).toBe(true);
    expect(out.choice?.framesSwapped).toBe(10 * FPS);
    expect(out.choice?.framesLifterMissing).toBe(0);
    // The lifter's hands travelled; nobody else's did.
    expect(out.choice?.scores[0].handTravel).toBeGreaterThan(5);
    expect(out.choice?.scores[1].handTravel).toBeLessThan(0.2);
    out.frames.forEach((f, i) => expect(wristY(f)).toBeCloseTo(0.3 + 0.3 * lifting(i), 6));
    expect(out.frames.every((f) => f.otherBodies === undefined)).toBe(true);
  });

  it("a coach walking across the picture is not the lifter: walking moves hands and feet together", () => {
    const frames = Array.from({ length: SECONDS * FPS }, (_, i) => {
      const athlete = person(0.5, lifting(i));
      const coach = person(0.05 + (0.9 * i) / (SECONDS * FPS), 0.5, 0.25 + 0.1 * Math.sin(i / 40));
      return frame(i, coach, [athlete]);
    });
    const out = chooseTheLifter(frames);
    expect(out.choice?.changedThePerson).toBe(true);
    out.frames.forEach((f, i) => expect(wristY(f)).toBeCloseTo(0.3 + 0.3 * lifting(i), 6));
  });

  it("two people moving: the one with hands at the object is the lifter", () => {
    const frames = Array.from({ length: SECONDS * FPS }, (_, i) => {
      const athlete = person(0.4, lifting(i));
      // A second person moving their hands a little MORE, nowhere near the bar.
      const other = person(0.8, 0.3 + 0.3 * Math.cos((i / FPS) * Math.PI));
      const bar = { x: 0.4, y: 0.3 + 0.3 * lifting(i), width: 0.3, height: 0.04, confidence: 0.9 };
      return frame(i, other, [athlete], { coreMlImplement: bar });
    });
    const out = chooseTheLifter(frames);
    expect(out.choice?.scores[0].atTheObjectShare).toBe(1);
    expect(out.choice?.scores[1].atTheObjectShare).toBe(0);
    expect(out.frames.every((f) => Math.abs((f.joints.find((j) => j.name === "leftAnkle")?.x ?? 0) - 0.37) < 1e-6)).toBe(true);
  });

  it("the object alone never crowns somebody who did not move", () => {
    const frames = Array.from({ length: SECONDS * FPS }, (_, i) => {
      const athlete = person(0.5, lifting(i));
      const besideTheRack = person(0.2, 0.5);
      const plateOnTheRack = { x: 0.2, y: 0.45, width: 0.08, height: 0.08, confidence: 0.9 };
      return frame(i, besideTheRack, [athlete], { coreMlImplement: plateOnTheRack });
    });
    const out = chooseTheLifter(frames);
    out.frames.forEach((f, i) => expect(wristY(f)).toBeCloseTo(0.3 + 0.3 * lifting(i), 6));
  });

  it("a frame the lifter is not in is left with no body, never filled with somebody else", () => {
    const frames = Array.from({ length: 8 * FPS }, (_, i) => {
      const athlete = person(0.5, lifting(i));
      const stander = person(0.8, 0.5);
      return i % 30 === 7 ? frame(i, stander, []) : frame(i, athlete, [stander]);
    });
    const out = chooseTheLifter(frames);
    expect(out.choice?.framesLifterMissing).toBe(8);
    expect(out.frames.filter((f) => !f.tracked)).toHaveLength(8);
    expect(out.frames.filter((f) => f.tracked).every((f) => Math.abs((f.joints.find((j) => j.name === "leftAnkle")?.x ?? 0) - 0.47) < 1e-6)).toBe(true);
  });

  it("a lifter Vision lost for two seconds is one person, not two", () => {
    const frames = Array.from({ length: SECONDS * FPS }, (_, i) => {
      const athlete = person(0.5, lifting(i));
      const sitter = person(0.25, 0.45, 0.3, 0.18);
      return i >= 5 * FPS && i < 7 * FPS ? frame(i, sitter, []) : frame(i, sitter, [athlete]);
    });
    const out = chooseTheLifter(frames);
    expect(out.choice?.people).toBe(2);
    expect(out.choice?.framesLifterMissing).toBe(2 * FPS);
    expect(out.choice?.framesSwapped).toBe(14 * FPS);
  });

  it("a lifter whose link a second person broke is still one lifter: no frame of theirs is blanked", () => {
    // Round thirty-three, 2026-12-04, the bench: two pieces of the same lifter met on a frame with
    // a second person in view, the old fold (only a piece sharing NO frame) refused the smaller
    // one, and 298 of its frames went blank. 5 reps of 8. Here the phone picks the bystander first
    // on the one frame with two people, the bystander takes the lifter's link, and the lifter goes
    // on as a second piece for the rest of the take.
    const SPLIT = 5 * FPS;
    const frames = Array.from({ length: SECONDS * FPS }, (_, i) => {
      const athlete = person(0.5, lifting(i));
      const bystander = person(0.62, 0.5);
      return i === SPLIT ? frame(i, bystander, [athlete]) : frame(i, athlete, []);
    });
    const out = chooseTheLifter(frames);
    expect(out.choice?.framesLifterMissing).toBe(0);
    expect(out.frames.every((f) => f.tracked)).toBe(true);
    out.frames.forEach((f, i) => expect(wristY(f)).toBeCloseTo(0.3 + 0.3 * lifting(i), 6));
  });

  it("hands and 3D joints read for somebody else do not ride along on a swapped frame", () => {
    const frames = Array.from({ length: 4 * FPS }, (_, i) =>
      frame(i, person(0.2, 0.5), [person(0.5, lifting(i))], {
        handJoints: [{ hand: 0, name: "wrist", x: 0.2, y: 0.4, confidence: 0.9 }],
        body3DJoints: [{ name: "root", x: 0, y: 0, z: 0, confidence: 1 }],
      }),
    );
    const out = chooseTheLifter(frames);
    expect(out.frames.every((f) => f.handJoints === undefined && f.body3DJoints === undefined)).toBe(true);
  });
});
