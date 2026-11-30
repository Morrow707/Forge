import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nearestSkeletonFrame, secondsPerFrameTick } from "./skeleton-draw";
import type { PoseFrame } from "./pose-tracking";

/**
 * THE VIDEO REVIEW AUDIT OF 2026-11-30, the client half.
 *  - A saved skeleton is on a millisecond clock when the iPhone filmed it and a seconds clock when
 *    the browser re-analysed it. Every reader asked in seconds, so the iPhone's stood still.
 *  - The review editor opened on an empty mark list and its Save replaces the whole log.
 *  - The voice-over and export uploads went without the iPhone app's sign-in.
 */
const FPS = 30;
const SECONDS = 20;
const MS = 1000;
const ASK_AT_SECONDS = 12.5;
const frames = (tickPerSecond: number): PoseFrame[] =>
  Array.from({ length: FPS * SECONDS }, (_, i) => ({ t: (i / FPS) * tickPerSecond, landmarks: [], worldLandmarks: [] }) as unknown as PoseFrame);

describe("the saved skeleton is looked up on its own clock", () => {
  it("finds the frame at the asked moment in a trace saved in milliseconds", () => {
    const saved = frames(MS);
    expect(secondsPerFrameTick(saved)).toBe(1 / MS);
    const found = nearestSkeletonFrame(saved, ASK_AT_SECONDS)!;
    expect(found.t / MS).toBeCloseTo(ASK_AT_SECONDS, 1);
    expect(nearestSkeletonFrame(saved, 0)!.t).toBe(0);
  });

  it("finds the same moment in a trace saved in seconds", () => {
    const saved = frames(1);
    expect(secondsPerFrameTick(saved)).toBe(1);
    expect(nearestSkeletonFrame(saved, ASK_AT_SECONDS)!.t).toBeCloseTo(ASK_AT_SECONDS, 1);
  });

  it("answers null for no frames", () => {
    expect(nearestSkeletonFrame([], ASK_AT_SECONDS)).toBeNull();
    expect(nearestSkeletonFrame(null, ASK_AT_SECONDS)).toBeNull();
  });
});

describe("the wiring", () => {
  const COMMENT_STARTS = ["//", "*", "/*", "{/*"];
  const code = (path: string) =>
    readFileSync(join(__dirname, path), "utf8")
      .split("\n")
      .filter((line) => !COMMENT_STARTS.some((start) => line.trimStart().startsWith(start)))
      .join("\n");

  it("the single-clip analysis tool uses the one lookup", () => {
    const dialog = code("../components/video-analysis-dialog.tsx");
    expect(dialog).toContain("return nearestSkeletonFrame(frames, tSec);");
    expect(dialog).not.toContain("Math.abs(best.t - tSec)");
  });

  it("the editor reads the saved review before it can be edited, and shows a failed read as one", () => {
    const editor = code("../components/video-review-editor.tsx");
    expect(editor).toContain("export function VideoReviewEditorDialog(props: EditorProps)");
    expect(editor).toContain("initialEvents={saved.data.events}");
    expect(editor).toContain("saved.isError ?");
    expect(editor).toContain("if (saved.data && !saved.isFetching)");
    expect(editor).not.toContain("export function VideoReviewEditorInner");
  });

  it.each(["../components/video-review-editor.tsx", "../components/export-review-button.tsx"])("%s sends the app's sign-in with its upload", (path) => {
    expect(code(path)).toContain("headers: authHeaders(),");
  });
});
