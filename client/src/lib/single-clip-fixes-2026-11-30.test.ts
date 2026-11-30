import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildManualSprintResult } from "./sprint-tracking";

/**
 * THE SINGLE-CLIP TOOLS, 2026-11-30: Retake, the saved skeleton, the recorder's clock, a clip
 * with nowhere to be attached later, and the sprint badges. Comment lines are dropped before a
 * check, because each fix's own comment quotes the code it replaced.
 */
const SRC = join(__dirname, "..");
const MS_PER_SECOND = 1000;
const START_SECONDS = 4.2;
const FINISH_SECONDS = 9.1;

/** A file's code with comment-only lines removed (//, block and JSX comment lines). */
function code(relative: string): string {
  return readFileSync(join(SRC, relative), "utf8")
    .split("\n")
    // A line holding only a comment.
    .filter((line) => !/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line))
    .join("\n");
}

describe("single-clip tools, 2026-11-30", () => {
  it("Retake opens the tracker on a tracked exercise and is not offered to an account that may not film", () => {
    const src = code("pages/workout.tsx");
    const retake = src.slice(src.indexOf("onRetake={"), src.indexOf("onRemove={", src.indexOf("onRetake={")));
    expect(retake).toContain("cameraAllowed && !user?.trackingOptOut");
    expect(retake).toContain("if (mergedTracking) startTracking(setNumber);");
    expect(retake).toContain(": undefined");
    expect(code("components/set-video-review.tsx")).toContain("{onRetake && (");
  });

  it("the analysis tools fetch a set's saved skeleton when it is not in hand, and redraw every frame while playing", () => {
    const dialog = code("components/video-analysis-dialog.tsx");
    expect(dialog).toContain('await apiRequest("GET", framesUrl)');
    // The fetch comes before the platform branch that says no replay is stored.
    expect(dialog.indexOf('apiRequest("GET", framesUrl)')).toBeLessThan(dialog.indexOf("No skeleton replay is stored"));
    expect(dialog).toContain("if (!playing || !showSkeleton) return;");
    expect(code("pages/workout.tsx")).toContain("framesUrl={savedFramesUrl(previewSet.setNumber)}");
    expect(code("pages/coach/analytics.tsx").match(/\/clips\/\$\{[^}]+\}\/frames/g)).toHaveLength(2);
  });

  it("a skeleton angle carries the camera accuracy note", () => {
    expect(code("components/video-analysis-dialog.tsx")).toContain('{selectedJointKey && <CameraMetricCaveat variant="inline" />}');
  });

  it("a clip whose address timed out is asked for again before the player gives up", () => {
    const preview = code("components/set-video-review.tsx");
    expect(preview).toContain("onError={() => void handleVideoError()}");
    expect(preview).toContain("const next = await refreshVideoUrl()");
    expect(code("pages/workout.tsx")).toContain("refreshVideoUrl={() => refreshSetVideoUrl(item.kind, item.refId, previewSet.setNumber)}");
  });

  it("the recorder's clock is read off the time, restarts clean, and a failed queue returns to the preview", () => {
    const recorder = code("components/form-video-recorder-dialog.tsx");
    expect(recorder).toContain("Math.floor((Date.now() - startedAt) / MS_PER_SECOND)");
    expect(recorder).not.toContain("return s + 1;");
    const queueFailure = recorder.slice(recorder.indexOf("storage may be full"));
    expect(queueFailure.slice(0, queueFailure.indexOf("return;"))).toContain('setStep("preview")');
  });

  it("a clip with nowhere to be attached later uploads now, and the comment's record button needs camera access", () => {
    expect(code("components/form-video-recorder-dialog.tsx")).toContain("if (!uploadNow && !(await isOnWifi())) {");
    const thread = code("components/workout-comment-thread.tsx");
    expect(thread).toMatch(/<FormVideoRecorderDialog[\s\S]{0,120}uploadNow/);
    expect(thread).toContain('{role === "athlete" && mayFilm && (');
    expect(code("pages/skill-workout.tsx")).toMatch(/onOpenChange=\{\(o\) => !o && setRecordingExercise\(null\)\}\s+uploadNow/);
  });

  it("sprint badges sit on the video's clock: the start is added on the iPhone, and a hand-timed start is in milliseconds", () => {
    expect(code("components/av-sprint-tracker-dialog.tsx")).toContain("startMs: startCrossingMs + elapsedMs,");
    const manual = buildManualSprintResult(START_SECONDS, FINISH_SECONDS, [
      { segmentDistanceYards: 0 },
      { segmentDistanceYards: 40 },
    ] as never);
    expect(manual?.startCrossingT).toBe(START_SECONDS * MS_PER_SECOND);
  });
});
