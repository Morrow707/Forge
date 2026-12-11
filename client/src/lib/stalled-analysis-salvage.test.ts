import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { salvageFailedAnalysis } from "./stalled-analysis-salvage";
import type { PoseFrame } from "./native-av-preview";

/**
 * RULE #1 ON A READ THAT FAILED PARTWAY (2026-11-30). The 15-second stall watchdog rejects the
 * native call with "Analysis timed out"; the frames it had read were already on the web side and
 * were thrown away. They are the take now, flagged "stalled".
 */
const FPS = 30;
const FILE_FRAMES = 240;
const SHORT_FILE_FRAMES = 6;
const LIVE_FRAMES = 300;
const RECORDED_SECONDS = 20;
const ELAPSED_SECONDS = 23;
const UNTRACKED_EVERY = 10;
const DETAIL = "Analysis timed out";

const frames = (count: number, source: "file" | "live"): PoseFrame[] =>
  Array.from({ length: count }, (_, i) => ({ frameIndex: i, timestamp: i / FPS, tracked: true, joints: {}, source }) as unknown as PoseFrame);

const salvage = (fileFrames: PoseFrame[], liveFrames: PoseFrame[]) =>
  salvageFailedAnalysis({ fileFrames, liveFrames, detail: DETAIL, recordedSeconds: RECORDED_SECONDS, elapsedSeconds: ELAPSED_SECONDS });

describe("an analysis that failed partway keeps the frames it read", () => {
  it("makes the file read's frames the take, flagged stalled with the failure's own sentence", () => {
    const out = salvage(frames(FILE_FRAMES, "file"), []);
    expect(out).not.toBeNull();
    expect(out!.rawFrames).toHaveLength(FILE_FRAMES);
    expect(out!.recordingStats.readerStatus).toBe("stalled");
    expect(out!.recordingStats.analysisPath).toBe("file");
    expect(out!.recordingStats.readerErrorMessage).toBe(DETAIL);
    expect(out!.recordingStats.frameCount).toBe(FILE_FRAMES);
    expect(out!.recordingStats.assetDurationSeconds).toBe(RECORDED_SECONDS);
  });

  it("uses the live trace when it covers more of the take than the file read got through", () => {
    const out = salvage(frames(SHORT_FILE_FRAMES, "file"), frames(LIVE_FRAMES, "live"));
    expect(out!.rawFrames).toHaveLength(LIVE_FRAMES);
    expect(out!.recordingStats.analysisPath).toBe("live");
    expect(out!.recordingStats.liveFallbackReason).toBeDefined();
  });

  it("uses the live trace when the read hung before its first frame", () => {
    expect(salvage([], frames(LIVE_FRAMES, "live"))!.rawFrames).toHaveLength(LIVE_FRAMES);
  });

  it("keeps the file read when it covers more than the live trace", () => {
    expect(salvage(frames(FILE_FRAMES, "file"), frames(SHORT_FILE_FRAMES, "live"))!.recordingStats.analysisPath).toBe("file");
  });

  it("drops frames with no body in them, as the ordinary path does", () => {
    const some = frames(FILE_FRAMES, "file").map((f, i) => (i % UNTRACKED_EVERY === 0 ? { ...f, tracked: false } : f));
    const out = salvage(some, []);
    expect(out!.rawFrames.every((f) => f.tracked)).toBe(true);
    expect(out!.rawFrames).toHaveLength(FILE_FRAMES - FILE_FRAMES / UNTRACKED_EVERY);
  });

  it("answers null only when neither trace has a frame", () => {
    expect(salvage([], [])).toBeNull();
  });
});

describe("the hook and the dialogs use it", () => {
  const COMMENT_STARTS = ["//", "*", "/*"];
  const strip = (src: string) =>
    src
      .split("\n")
      .filter((line) => !COMMENT_STARTS.some((start) => line.trimStart().startsWith(start)))
      .join("\n");
  const squash = (src: string) => src.split(/\s+/u).join(" ");
  const read = (path: string) => squash(strip(readFileSync(join(__dirname, path), "utf8")));
  const hook = read("use-av-body-tracking.ts");

  it("the hook salvages inside the analysis catch, and never for the athlete's own cancel", () => {
    // The read goes through the take queue since 2026-12-11 (take-read-queue.ts); the catch is the same one.
    const catchAt = hook.indexOf("} catch (err) {", hook.indexOf("recordingStats = await read;"));
    const salvageAt = hook.indexOf("salvageFailedAnalysis(", catchAt);
    const nextReturnNull = hook.indexOf("return null;", catchAt);
    expect(catchAt).toBeGreaterThan(0);
    expect(salvageAt).toBeGreaterThan(catchAt);
    expect(salvageAt).toBeLessThan(nextReturnNull);
    expect(hook).toContain("const salvaged = take.cancelled ? null : salvageFailedAnalysis(");
    // The salvaged frames are what the take is read from (the lifter choice among several people runs on them after).
    expect(hook).toMatch(/const framesAsThePhoneChose\s*=\s*salvagedFrames \?\?/);
  });

  it.each(["../components/av-bar-tracker-dialog.tsx", "../components/av-jump-tracker-dialog.tsx"])(
    "%s tells the athlete a stalled take may not cover every rep",
    (path) => {
      expect(read(path)).toContain('recordingStats.readerStatus === "stalled") && recordingStats.frameCount > 0');
    },
  );
});
