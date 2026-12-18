import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { BUDGET_POLL_MS, startThirdSkeleton, THIRD_SKELETON_BUDGET_MS, type ThirdSkeletonReader } from "./third-skeleton-runner";
import { COCO_KEYPOINTS, type Crop } from "./third-skeleton";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

const APPLE_FPS = 30;
const APPLE_FRAMES = 30;
const FRAME_PX = 1000;
const STOP_GRACE_MS = 2000;

const appleFrames = (): NativePoseFrame[] =>
  Array.from({ length: APPLE_FRAMES }, (_, i) => ({
    frameIndex: i,
    timestamp: i / APPLE_FPS,
    tracked: true,
    joints: [
      { name: "leftShoulder", x: 0.45, y: 0.8, confidence: 1 },
      { name: "rightAnkle", x: 0.55, y: 0.1, confidence: 1 },
    ],
    frameWidth: FRAME_PX,
    frameHeight: FRAME_PX,
  }));

/** Every keypoint seen; the legs placed so each side reads 200px. */
function keypoints() {
  const at: Record<string, [number, number]> = {
    leftHip: [0.45, 0.5], rightHip: [0.55, 0.5], leftKnee: [0.45, 0.6], rightKnee: [0.55, 0.6],
    leftAnkle: [0.45, 0.7], rightAnkle: [0.55, 0.7],
  };
  return COCO_KEYPOINTS.map((name) => ({ name, x: at[name]?.[0] ?? 0.5, y: at[name]?.[1] ?? 0.3, score: 0.9 }));
}

function fakeReader(read?: (t: number, crop: Crop) => Promise<ReturnType<typeof keypoints> | null>) {
  const asked: { t: number; crop: Crop }[] = [];
  const closed = vi.fn();
  const open = async (): Promise<ThirdSkeletonReader> => ({
    clipWidth: FRAME_PX,
    clipHeight: FRAME_PX,
    duration: 1,
    readAt: async (t, crop) => {
      asked.push({ t, crop });
      return read ? read(t, crop) : keypoints();
    },
    close: closed,
  });
  return { asked, closed, open };
}

const input = (rememberedLegMetres: number | null = 0.9) => ({
  appleFrames: appleFrames(),
  frameSize: { width: FRAME_PX, height: FRAME_PX },
  transform: "same" as const,
  clockOffsetSeconds: 0.04,
  mediapipeFrames: [],
  rememberedLegMetres,
});

beforeEach(() => {
  vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:take", revokeObjectURL: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the third skeleton's runner", () => {
  it("reads across the take on MediaPipe's clock, cropped around Apple's joints, and records the leg ruler", async () => {
    const fake = fakeReader();
    const report = await startThirdSkeleton(Promise.resolve(new Blob()), fake.open).finish(input());
    expect(report.ran).toBe(true);
    expect(report.framesRead).toBeGreaterThan(APPLE_FRAMES / 3);
    expect(report.framesRead).toBe(report.readsPlanned);
    expect(report.cutShortByBudget).toBe(false);
    // Clip time is Apple's time minus the offset MediaPipe found.
    expect(Math.min(...fake.asked.map((a) => a.t))).toBeCloseTo(-0.04, 9);
    // The crop is around Apple's shoulder and ankle, flipped onto the clip's top-left picture.
    expect(fake.asked[0].crop.y).toBeLessThan(0.2 * FRAME_PX);
    expect(fake.asked[0].crop.y + fake.asked[0].crop.height).toBeGreaterThan(0.9 * FRAME_PX);
    expect(report.legRuler.bothUnits).toBeCloseTo(200, 6);
    expect(report.legRulerScale).toBeCloseTo(0.9 / 200, 9);
    expect(report.bothWristsSeenShare).toBe(1);
    expect(fake.closed).toHaveBeenCalled();
  });

  it("records why, and keeps nothing, when the model or clip cannot open", async () => {
    const report = await startThirdSkeleton(Promise.resolve(new Blob()), async () => {
      throw new Error("model failed to load");
    }).finish(input());
    expect(report.ran).toBe(false);
    expect(report.unavailableBecause).toBe("model failed to load");
    expect(report.legRulerScale).toBeNull();
  });

  it("records a read that throws instead of throwing", async () => {
    const fake = fakeReader(async () => {
      throw new Error("session.run failed");
    });
    const report = await startThirdSkeleton(Promise.resolve(new Blob()), fake.open).finish(input());
    expect(report.ran).toBe(false);
    expect(report.unavailableBecause).toBe("session.run failed");
    expect(fake.closed).toHaveBeenCalled();
  });

  it("does not hold the take past its budget when a read never comes back", async () => {
    vi.useFakeTimers();
    try {
      let reads = 0;
      const FAST_READS = 3;
      const fake = fakeReader(async () => {
        reads += 1;
        return reads <= FAST_READS ? keypoints() : new Promise(() => {});
      });
      const run = startThirdSkeleton(Promise.resolve(new Blob()), fake.open);
      await vi.advanceTimersByTimeAsync(1);
      const done = run.finish(input());
      await vi.advanceTimersByTimeAsync(THIRD_SKELETON_BUDGET_MS + STOP_GRACE_MS + 1);
      const report = await done;
      expect(report.ran).toBe(true);
      expect(report.cutShortByBudget).toBe(true);
      expect(report.framesRead).toBe(FAST_READS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends within one poll of the deadline when the timers run late (row left sets 7 and 9, 12-18: 83s and 161s)", async () => {
    vi.useFakeTimers();
    try {
      const fake = fakeReader(() => new Promise(() => {}));
      const run = startThirdSkeleton(Promise.resolve(new Blob()), fake.open);
      await vi.advanceTimersByTimeAsync(1);
      let settled = false;
      const done = run.finish(input()).then((r) => {
        settled = true;
        return r;
      });
      await vi.advanceTimersByTimeAsync(BUDGET_POLL_MS);
      // The phone's clock moved past the budget while no timer fired (a busy phone).
      const now = performance.now();
      const later = now + THIRD_SKELETON_BUDGET_MS + STOP_GRACE_MS + 1;
      vi.spyOn(performance, "now").mockReturnValue(later);
      await vi.advanceTimersByTimeAsync(BUDGET_POLL_MS + 1);
      expect(settled).toBe(true);
      expect((await done).cutShortByBudget).toBe(true);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("does not hold the take past its budget when the model never loads", async () => {
    vi.useFakeTimers();
    try {
      const run = startThirdSkeleton(Promise.resolve(new Blob()), () => new Promise(() => {}));
      const done = run.finish(input());
      await vi.advanceTimersByTimeAsync(THIRD_SKELETON_BUDGET_MS + 1);
      const report = await done;
      expect(report.ran).toBe(false);
      expect(report.unavailableBecause).toMatch(/not ready within its budget/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets go of the clip when the take ends with nothing to keep", async () => {
    const fake = fakeReader();
    const run = startThirdSkeleton(Promise.resolve(new Blob()), fake.open);
    await new Promise((r) => setTimeout(r, 0));
    run.abandon();
    expect(fake.closed).toHaveBeenCalled();
  });
});
