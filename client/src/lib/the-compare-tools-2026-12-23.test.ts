import { describe, expect, it } from "vitest";
import {
  addMatchPoint,
  clearMatchPoints,
  followerPlaybackRate,
  leftToRight,
  linkRate,
  matchPoints,
  removeMatchPoint,
  rightToLeft,
  savedRightRate,
  savedRightTime,
  sliderForSpeed,
  speedForSlider,
  stepFrames,
  swapMarks,
  wheelFrames,
  FASTEST_SPEED,
  MIN_PLAYBACK_RATE,
  SLOWEST_SPEED,
  WHEEL_PIXELS_PER_FRAME,
  type SyncMarks,
} from "./video-sync";
import { oneReadAtATime } from "./use-clip-skeleton";
import { frameNear, jointAngleAt, matchFromSkeletons, repMoments, type MomentFrame } from "./compare-moments";

/**
 * THE COMPARE TOOLS OF 2026-12-23. Scott: "Upload an athlete and maybe a pro athlete and look at
 * them side by side with angles and matching the time? Can we slow down time? Maybe an easy
 * slider to make it frame by frame or faster? Fast click to make it return to normal speed".
 */

describe("matching more than one moment", () => {
  const one: SyncMarks = { syncL: 2, syncR: 5 };

  it("one sync mark is the same single offset it always was", () => {
    expect(leftToRight(3, one)).toBe(6);
    expect(rightToLeft(6, one)).toBe(3);
    expect(linkRate("left", 3, one)).toBe(1);
    expect(matchPoints(one)).toEqual([{ l: 2, r: 5 }]);
  });

  it("two moments stretch the follower so both clips reach each one together", () => {
    // The athlete takes 2s between the moments, the model lift 1s.
    const marks = addMatchPoint(addMatchPoint(one, { l: 1, r: 10 }), { l: 3, r: 11 });
    expect(leftToRight(1, marks)).toBe(10);
    expect(leftToRight(3, marks)).toBe(11);
    expect(leftToRight(2, marks)).toBe(10.5);
    expect(linkRate("left", 2, marks)).toBe(0.5);
    expect(linkRate("right", 10.5, marks)).toBe(2);
    // And the way back is the same line.
    expect(rightToLeft(10.5, marks)).toBe(2);
    // Outside the matched stretch the clips run at the same speed.
    expect(leftToRight(4, marks)).toBe(12);
    expect(leftToRight(0.5, marks)).toBe(9.5);
    expect(linkRate("left", 4, marks)).toBe(1);
    // The one sync mark follows the first moment, for anything that only knows the offset.
    expect(marks.syncL).toBe(1);
    expect(marks.syncR).toBe(10);
  });

  it("three moments are two different stretches", () => {
    const marks = [{ l: 0, r: 0 }, { l: 2, r: 1 }, { l: 3, r: 3 }].reduce(addMatchPoint, one);
    expect(linkRate("left", 1, marks)).toBe(0.5);
    expect(linkRate("left", 2.5, marks)).toBe(2);
    expect(leftToRight(2.5, marks)).toBe(2);
  });

  it("a new moment that contradicts an old one replaces it; one on top of another replaces it", () => {
    const marks = addMatchPoint(addMatchPoint(one, { l: 1, r: 10 }), { l: 3, r: 11 });
    // Later on the left clip, earlier on the right: the older point it crosses is dropped.
    const crossed = addMatchPoint(marks, { l: 4, r: 10.5 });
    expect(matchPoints(crossed)).toEqual([{ l: 1, r: 10 }, { l: 4, r: 10.5 }]);
    const moved = addMatchPoint(marks, { l: 3.01, r: 12 });
    expect(matchPoints(moved)).toEqual([{ l: 1, r: 10 }, { l: 3.01, r: 12 }]);
  });

  it("removing and clearing go back to the single offset", () => {
    const marks = addMatchPoint(addMatchPoint(one, { l: 1, r: 10 }), { l: 3, r: 11 });
    const left = removeMatchPoint(marks, 0);
    expect(matchPoints(left)).toEqual([{ l: 3, r: 11 }]);
    expect(linkRate("left", 2, left)).toBe(1);
    expect(clearMatchPoints(marks)).toEqual({ syncL: 1, syncR: 10 });
  });

  it("swapping the sides swaps every moment", () => {
    const marks = addMatchPoint(addMatchPoint(one, { l: 1, r: 10 }), { l: 3, r: 11 });
    const swapped = swapMarks(marks);
    expect(leftToRight(10.5, swapped)).toBe(2);
  });

  it("a stretch no browser can play is held at the limit", () => {
    expect(followerPlaybackRate(1, 0.5)).toBe(0.5);
    expect(followerPlaybackRate(0.07, 0.5)).toBe(0.0625);
    expect(followerPlaybackRate(2, 10)).toBe(8);
    expect(followerPlaybackRate(1, Number.NaN)).toBe(1);
  });
});

describe("a saved review replays the way it was matched", () => {
  it("an older review, with one sync mark, is the plain offset and its second clip is left alone", () => {
    const old: SyncMarks = { syncL: 2, syncR: 0.5 };
    expect(savedRightTime(1, old)).toBe(-0.5);
    expect(savedRightRate(1, 0.5, old)).toBeNull();
  });

  it("a review with matched moments stretches the second clip at whatever speed the first plays", () => {
    const marks: SyncMarks = { syncL: 1, syncR: 10, points: [{ l: 1, r: 10 }, { l: 3, r: 11 }] };
    expect(savedRightTime(2, marks)).toBe(10.5);
    expect(savedRightRate(2, 1, marks)).toBe(0.5);
    expect(savedRightRate(2, 0.5, marks)).toBe(0.25);
    expect(savedRightRate(5, 1, marks)).toBe(1);
  });
});

describe("the speed slider and the frame wheel", () => {
  it("runs from very slow to 2x, with half its travel at the slow end", () => {
    expect(speedForSlider(0)).toBe(SLOWEST_SPEED);
    expect(speedForSlider(100)).toBe(FASTEST_SPEED);
    expect(speedForSlider(50)).toBeLessThan(0.4);
    // Every speed comes back to where it was set from.
    // A browser throws on a rate under 0.0625x: the slider must never hand one out.
    expect(SLOWEST_SPEED).toBeGreaterThan(MIN_PLAYBACK_RATE);
    for (let p = 0; p <= 100; p++) expect(speedForSlider(p)).toBeGreaterThanOrEqual(SLOWEST_SPEED);
    for (const speed of [0.07, 0.1, 0.25, 0.5, 1, 2]) {
      expect(Math.abs(speedForSlider(sliderForSpeed(speed)) - speed)).toBeLessThan(0.02);
    }
  });

  it("normal speed is easy to land on", () => {
    expect(speedForSlider(sliderForSpeed(1))).toBe(1);
    expect(speedForSlider(sliderForSpeed(1) + 3)).toBeGreaterThan(1.05);
  });

  it("a slow drag of the wheel adds up to frames and loses none", () => {
    let carried = 0;
    let frames = 0;
    for (let i = 0; i < WHEEL_PIXELS_PER_FRAME * 3; i++) {
      const step = wheelFrames(carried, 1);
      carried = step.carriedPx;
      frames += step.frames;
    }
    expect(frames).toBe(3);
    expect(wheelFrames(0, -WHEEL_PIXELS_PER_FRAME * 2 - 1).frames).toBe(-2);
  });

  it("steps whole frames on the frame grid and stays inside the clip", () => {
    expect(stepFrames(1, 3, 30)).toBeCloseTo(1.1, 3);
    expect(stepFrames(1, -3, 30)).toBeCloseTo(0.9, 3);
    expect(stepFrames(0.02, -5, 30)).toBe(0);
    expect(stepFrames(1.99, 30, 30, 2)).toBe(2);
    expect(stepFrames(1, 0, 30)).toBe(1);
  });
});

/** A person standing, then dipping and coming back, as MediaPipe would number them. */
function clip(options: { startMs: number; downMs: number; upMs: number; part: "hips" | "hands"; fps?: number }): MomentFrame[] {
  const fps = options.fps ?? 30;
  const total = options.startMs + options.downMs + options.upMs + 600;
  const frames: MomentFrame[] = [];
  for (let ms = 0; ms <= total; ms += 1000 / fps) {
    let depth = 0;
    if (ms > options.startMs && ms <= options.startMs + options.downMs) depth = (ms - options.startMs) / options.downMs;
    else if (ms > options.startMs + options.downMs && ms <= options.startMs + options.downMs + options.upMs)
      depth = 1 - (ms - options.startMs - options.downMs) / options.upMs;
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    const hipY = 0.5 + (options.part === "hips" ? 0.2 * depth : 0);
    const wristY = 0.3 + (options.part === "hands" ? -0.2 * depth : 0);
    landmarks[11] = landmarks[12] = { x: 0.5, y: 0.25, visibility: 0.9 };
    landmarks[23] = landmarks[24] = { x: 0.5, y: hipY, visibility: 0.9 };
    landmarks[15] = landmarks[16] = { x: 0.5, y: wristY, visibility: 0.9 };
    landmarks[27] = landmarks[28] = { x: 0.5, y: 0.9, visibility: 0.9 };
    frames.push({ t: ms, landmarks });
  }
  return frames;
}

describe("auto-match from the skeleton", () => {
  it("finds where one rep starts, turns and finishes", () => {
    const moments = repMoments(clip({ startMs: 1000, downMs: 1000, upMs: 800, part: "hips" }));
    expect(moments?.basis).toBe("hips");
    expect(moments!.start).toBeGreaterThan(0.95);
    expect(moments!.start).toBeLessThan(1.3);
    expect(Math.abs(moments!.turn - 2)).toBeLessThan(0.12);
    expect(moments!.finish).toBeGreaterThan(2.55);
    expect(moments!.finish).toBeLessThan(2.9);
  });

  it("reads a press off the hands, where the hips do not move", () => {
    expect(repMoments(clip({ startMs: 500, downMs: 600, upMs: 600, part: "hands" }))?.basis).toBe("hands");
  });

  it("pairs a slow lifter with a fast one on all three moments", () => {
    const slow = clip({ startMs: 1000, downMs: 2000, upMs: 1600, part: "hips" });
    const fast = clip({ startMs: 400, downMs: 1000, upMs: 800, part: "hips", fps: 60 });
    const match = matchFromSkeletons(slow, fast);
    expect(match?.points).toHaveLength(3);
    const marks = match!.points.reduce(addMatchPoint, { syncL: 0, syncR: 0 } as SyncMarks);
    expect(matchPoints(marks)).toHaveLength(3);
    // The slow clip's turn (3.0s) lands on the fast clip's turn (1.4s).
    expect(Math.abs(leftToRight(3, marks) - 1.4)).toBeLessThan(0.15);
    // And the fast clip is slowed to about half between the moments.
    expect(Math.abs(linkRate("left", 2, marks) - 0.5)).toBeLessThan(0.1);
  });

  it("is not fooled by a walk-in, a reach for the bar, or a clip that stops mid-rep", () => {
    // The whole body drifts down the picture for a second (walking toward the camera) and the
    // hands go up to the bar and stay there, then one squat.
    const real = clip({ startMs: 2500, downMs: 1000, upMs: 900, part: "hips" }).map((f) => {
      const walk = Math.min(1, f.t / 1000) * 0.08;
      const reach = f.t > 1200 ? -0.12 : 0;
      return {
        ...f,
        landmarks: f.landmarks.map((p, i) => ({ ...p, y: p.y + walk + (i === 15 || i === 16 ? reach : 0) })),
      };
    });
    const moments = repMoments(real);
    expect(moments?.basis).toBe("hips");
    expect(Math.abs(moments!.turn - 3.5)).toBeLessThan(0.15);

    const cutShort = clip({ startMs: 500, downMs: 1000, upMs: 900, part: "hips" }).filter((f) => f.t < 1700);
    expect(repMoments(cutShort)).toBeNull();
  });

  it("a lifter walking toward the camera, growing in the picture, is not a rep", () => {
    // Found on a real clip: for the first two seconds the body is drawn 2.5x to 1x its later
    // size (measured from the feet), a bigger change in pixels than the squat that follows.
    const real = clip({ startMs: 4000, downMs: 1000, upMs: 900, part: "hips" }).map((f) => {
      const size = f.t < 2000 ? 2.5 - 1.5 * (f.t / 2000) : 1;
      return { ...f, landmarks: f.landmarks.map((p) => ({ ...p, y: 0.9 + (p.y - 0.9) * size })) };
    });
    const moments = repMoments(real);
    expect(moments?.basis).toBe("hips");
    expect(Math.abs(moments!.turn - 5)).toBeLessThan(0.15);
    expect(moments!.start).toBeGreaterThan(3.9);
  });

  it("offers nothing for a clip nobody moves in, or two different movements", () => {
    const still = clip({ startMs: 500, downMs: 500, upMs: 500, part: "hips" }).map((f) => ({
      ...f,
      landmarks: f.landmarks.map((p, i) => (i === 23 || i === 24 ? { ...p, y: 0.5 } : p)),
    }));
    expect(repMoments(still)).toBeNull();
    expect(matchFromSkeletons(still, clip({ startMs: 500, downMs: 500, upMs: 500, part: "hips" }))).toBeNull();
    expect(
      matchFromSkeletons(
        clip({ startMs: 500, downMs: 500, upMs: 500, part: "hips" }),
        clip({ startMs: 500, downMs: 500, upMs: 500, part: "hands" }),
      ),
    ).toBeNull();
    expect(repMoments(null)).toBeNull();
  });
});

describe("a skeleton's clock is seconds from the browser and milliseconds from the iPhone", () => {
  it("finds the same moments either way", () => {
    const inMs = clip({ startMs: 1000, downMs: 1000, upMs: 800, part: "hips" });
    const inSeconds = inMs.map((f) => ({ ...f, t: f.t / 1000 }));
    const a = repMoments(inMs)!;
    const b = repMoments(inSeconds)!;
    expect(b.turn).toBeCloseTo(a.turn, 3);
    expect(b.start).toBeCloseTo(a.start, 3);
    expect(frameNear(inSeconds, 2)?.t).toBeCloseTo(2, 1);
    expect(frameNear(inMs, 2)?.t).toBeCloseTo(2000, -2);
  });
});

describe("the same joint on both clips", () => {
  const frame = (ms: number, kneeBend: boolean, rightSeen = 0.9): MomentFrame => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    landmarks[23] = { x: 0.5, y: 0.4, visibility: 0.9 };
    landmarks[25] = { x: 0.5, y: 0.6, visibility: 0.9 };
    landmarks[27] = kneeBend ? { x: 0.7, y: 0.6, visibility: 0.9 } : { x: 0.5, y: 0.8, visibility: 0.9 };
    landmarks[24] = { x: 0.5, y: 0.4, visibility: rightSeen };
    landmarks[26] = { x: 0.5, y: 0.6, visibility: rightSeen };
    landmarks[28] = { x: 0.5, y: 0.8, visibility: rightSeen };
    return { t: ms, landmarks };
  };

  it("reads the angle on the frame nearest the clip time", () => {
    // A skeleton read in the browser: its frame times are in seconds.
    const frames = [frame(0, false, 0.1), frame(0.5, true, 0.1)];
    expect(jointAngleAt(frames, 0.05, "knee", 1)).toBe(180);
    expect(jointAngleAt(frames, 0.45, "knee", 1)).toBe(90);
  });

  it("reads the side of the body that is seen better", () => {
    // Left knee bent and seen at 0.9; right leg straight and seen at 0.95.
    expect(jointAngleAt([frame(0, true, 0.95)], 0, "knee", 1)).toBe(180);
    expect(jointAngleAt([frame(0, true, 0.5)], 0, "knee", 1)).toBe(90);
  });

  it("says nothing where there is no frame near, or the joint is not seen", () => {
    expect(frameNear([frame(0, false)], 1)).toBeNull();
    expect(jointAngleAt([frame(0, false)], 1, "knee", 1)).toBeNull();
    const unseen = frame(0, false, 0.1);
    unseen.landmarks[25] = { x: 0.5, y: 0.6, visibility: 0.1 };
    expect(jointAngleAt([unseen], 0, "knee", 1)).toBeNull();
    expect(jointAngleAt(null, 0, "knee", 1)).toBeNull();
  });
});

describe("skeleton reads take turns", () => {
  it("never runs two at once, and a failed read does not hold up the next", async () => {
    let running = 0;
    let most = 0;
    const read = (fail: boolean) => async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((done) => setTimeout(done, 5));
      running--;
      if (fail) throw new Error("no read");
      return "frames";
    };
    const results = await Promise.allSettled([oneReadAtATime(read(false)), oneReadAtATime(read(true)), oneReadAtATime(read(false))]);
    expect(most).toBe(1);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });
});
