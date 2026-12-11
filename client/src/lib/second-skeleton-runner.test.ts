import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { startSecondSkeleton, SECOND_SKELETON_EXTRA_WAIT_MS } from "./second-skeleton-runner";
import type { PoseFrame } from "./pose-tracking";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

const CLIP_SECONDS = 2;
const LANDMARKS = 33;
const VISIBLE = 0.9;
const MID = 0.5;
const APPLE_FPS = 30;
const APPLE_FRAMES = 10;
const FRAME_PX = 1000;
const EVERY_OTHER = 2;
const STOP_GRACE_MS = 3000;

const body = (): NormalizedLandmark[] =>
  Array.from({ length: LANDMARKS }, () => ({ x: MID, y: MID, z: 0, visibility: VISIBLE }));

function fakeSession(opts: { seesBodyAt?: (t: number) => boolean } = {}) {
  const asked: number[] = [];
  const closed = vi.fn();
  return {
    asked,
    closed,
    open: async () => ({
      duration: CLIP_SECONDS,
      readAt: async (t: number): Promise<PoseFrame | null> => {
        asked.push(t);
        return (opts.seesBodyAt ?? (() => true))(t) ? { t, landmarks: body(), worldLandmarks: [] } : null;
      },
      close: closed,
    }),
  };
}

const appleFrames = (): NativePoseFrame[] =>
  Array.from({ length: APPLE_FRAMES }, (_, i) => ({
    frameIndex: i,
    timestamp: i / APPLE_FPS,
    tracked: true,
    joints: [],
    frameWidth: FRAME_PX,
    frameHeight: FRAME_PX,
  }));

beforeEach(() => {
  vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:take", revokeObjectURL: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the second skeleton's runner", () => {
  it("reads the whole clip evenly, searches what Apple missed, and closes the clip", async () => {
    const fake = fakeSession();
    const run = startSecondSkeleton(Promise.resolve(new Blob()), fake.open);
    const { report, mediapipeFrames } = await run.finish(appleFrames(), { width: FRAME_PX, height: FRAME_PX });
    expect(report.ran).toBe(true);
    expect(report.samplesRead).toBeGreaterThan(APPLE_FRAMES);
    expect(report.searched).toBeGreaterThan(0);
    expect(mediapipeFrames.map((f) => f.t)).toEqual([...mediapipeFrames.map((f) => f.t)].sort((a, b) => a - b));
    expect(fake.closed).toHaveBeenCalled();
  });

  it("tries the frame either side when MediaPipe sees nobody at a searched moment", async () => {
    const fake = fakeSession({ seesBodyAt: (t) => Math.round(t * APPLE_FPS) % EVERY_OTHER === 0 });
    const run = startSecondSkeleton(Promise.resolve(new Blob()), fake.open);
    const { report } = await run.finish(appleFrames(), null);
    expect(report.foundBySearch).toBeGreaterThan(0);
  });

  it("keeps Apple's frames, and says why, when the clip cannot be read", async () => {
    const apple = appleFrames();
    const run = startSecondSkeleton(Promise.reject(new Error("no saved copy")), fakeSession().open);
    const { frames, report } = await run.finish(apple, null);
    expect(frames).toBe(apple);
    expect(report.ran).toBe(false);
    expect(report.unavailableBecause).toBe("no saved copy");
  });

  it("stops at the deadline rather than holding the take", async () => {
    vi.useFakeTimers();
    try {
      const never = new Promise<Blob>(() => {});
      const run = startSecondSkeleton(never, fakeSession().open);
      const done = run.finish(appleFrames(), null);
      await vi.advanceTimersByTimeAsync(SECOND_SKELETON_EXTRA_WAIT_MS + STOP_GRACE_MS);
      // The saved copy never arrived: the take moves on with Apple's frames and says why.
      const { frames, report } = await done;
      expect(frames).toHaveLength(APPLE_FRAMES);
      expect(report.unavailableBecause).toBe("MediaPipe did not finish in time");
    } finally {
      vi.useRealTimers();
    }
  });

  // 2026-12-11: a bench's search spent 45s on two moments while the athlete waited at "Analyzing".
  it("a search read that never comes back does not hold the take past the deadline", async () => {
    vi.useFakeTimers();
    try {
      const fake = fakeSession();
      const opened = await fake.open();
      let evenPassDone = false;
      const hangsInTheSearch = async () => ({
        ...opened,
        readAt: (t: number) => (evenPassDone ? new Promise<PoseFrame | null>(() => {}) : opened.readAt(t)),
      });
      const run = startSecondSkeleton(Promise.resolve(new Blob()), hangsInTheSearch);
      await vi.advanceTimersByTimeAsync(1);
      evenPassDone = true;
      const done = run.finish(appleFrames(), null);
      await vi.advanceTimersByTimeAsync(SECOND_SKELETON_EXTRA_WAIT_MS + STOP_GRACE_MS + 1);
      const { report, mediapipeFrames } = await done;
      expect(report.ran).toBe(true);
      expect(report.stoppedEarlyBecause).toBe("deadline");
      expect(mediapipeFrames.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports why reads came back with nobody, and the slowest read, when the clip session counts them", async () => {
    const fake = fakeSession();
    const COUNTS = { reads: 31, seekFailed: 2, noPose: 5, notPlausible: 1, onePersonAsked: 6, onePersonFound: 4 };
    const counting = async () => ({ ...(await fake.open()), stats: () => COUNTS });
    const { report } = await startSecondSkeleton(Promise.resolve(new Blob()), counting).finish(appleFrames(), null);
    expect(report.reads).toMatchObject(COUNTS);
    expect(report.reads?.slowestReadMs).toBeGreaterThanOrEqual(0);
    const plain = await startSecondSkeleton(Promise.resolve(new Blob()), fake.open).finish(appleFrames(), null);
    expect(plain.report.reads).toBeNull();
  });
});
