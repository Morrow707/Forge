import { describe, it, expect } from "vitest";
import { legLengthFromTake } from "./leg-length-from-take";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

const FRAME_PX = 1000;
const HIP_Y = 0.6;
const ANKLE_Y = 0.1;
const LEG_PX = (HIP_Y - ANKLE_Y) * FRAME_PX;
const METRES_PER_PIXEL = 0.0018;
const METRES_PER_INCH = 0.0254;
const EXPECTED_IN = (LEG_PX * METRES_PER_PIXEL) / METRES_PER_INCH;
const FRAMES = 12;
const CONFIDENT = 0.9;
const LEFT_X = 0.45;
const RIGHT_X = 0.55;
const MISREAD_ANKLE_Y = -0.6;

function frame(i: number, opts: { hideRight?: boolean; rightAnkleY?: number } = {}): NativePoseFrame {
  const joint = (name: string, x: number, y: number) => ({ name, x, y, confidence: CONFIDENT });
  const joints = [
    joint("leftHip", LEFT_X, HIP_Y),
    joint("leftAnkle", LEFT_X, ANKLE_Y),
    ...(opts.hideRight ? [] : [joint("rightHip", RIGHT_X, HIP_Y), joint("rightAnkle", RIGHT_X, opts.rightAnkleY ?? ANKLE_Y)]),
  ];
  return { frameIndex: i, timestamp: i, tracked: true, joints, frameWidth: FRAME_PX, frameHeight: FRAME_PX } as NativePoseFrame;
}

const take = (opts?: Parameters<typeof frame>[1]) => Array.from({ length: FRAMES }, (_, i) => frame(i, opts));

describe("leg length from a standing take", () => {
  it("is hip to ankle in pixels times LiDAR's metres per pixel, in inches", () => {
    const reading = legLengthFromTake(take(), METRES_PER_PIXEL);
    expect(reading.inches).toBeCloseTo(EXPECTED_IN, 1);
    expect(reading.left).toBeCloseTo(EXPECTED_IN, 1);
    expect(reading.right).toBeCloseTo(EXPECTED_IN, 1);
    expect(reading.unreadBecause).toBeNull();
  });

  it("reads one side when the other leg is hidden", () => {
    const reading = legLengthFromTake(take({ hideRight: true }), METRES_PER_PIXEL);
    expect(reading.right).toBeNull();
    expect(reading.inches).toBeCloseTo(EXPECTED_IN, 1);
  });

  it("gives no number, and says LiDAR is missing, when there is no LiDAR reading", () => {
    const reading = legLengthFromTake(take(), null);
    expect(reading.inches).toBeNull();
    expect(reading.unreadBecause).toBe("no_lidar");
  });

  it("gives no number when the legs were not seen", () => {
    const reading = legLengthFromTake([], METRES_PER_PIXEL);
    expect(reading.inches).toBeNull();
    expect(reading.unreadBecause).toBe("legs_not_seen");
  });

  it("drops a side whose length is not a leg", () => {
    // The right ankle read far above the hip's line: a 2m "leg".
    const reading = legLengthFromTake(take({ rightAnkleY: MISREAD_ANKLE_Y }), METRES_PER_PIXEL);
    expect(reading.right).toBeNull();
    expect(reading.inches).toBeCloseTo(EXPECTED_IN, 1);
  });
});
