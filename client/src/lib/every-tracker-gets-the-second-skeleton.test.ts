import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// MEDIAPIPE RUNS BESIDE APPLE'S BODY TRACKER ON EVERY TAKE (Scott, 2026-12-06: "All camera
// systems work separately but together"). It is started and joined in ONE place,
// use-av-body-tracking.ts, which every native tracker takes its frames from. These checks keep
// it there: started with the saved copy, joined before the replay frames are built (so the replay
// shows what the numbers were made from), let go of when a take ends with nothing, and never a
// static import of MediaPipe (it loads only when the clip is read).

// Block comments: matches "/* a note */", leaves "a / b * c" alone.
// https://regex101.com/?regex=%5C%2F%5C*%5B%5Cs%5CS%5D*%3F%5C*%5C%2F&testString=%2F*%20a%20note%20*%2F%20a%20%2F%20b%20*%20c
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
// Line comments: matches "// a note" to the end of its line, leaves "https://x" alone.
// https://regex101.com/?regex=(%5E%7C%5B%5E%3A%5D)%5C%2F%5C%2F.*%24&flags=gm&testString=x%20%2F%2F%20a%20note%0Ahttps%3A%2F%2Fx
const LINE_COMMENT = /(^|[^:])\/\/.*$/gm;
const stripComments = (src: string) => src.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "$1");
const MIN_TRACKERS = 8;
// A runtime import statement, across lines, capturing where it is from: matches
// 'import {\n  A,\n} from "./x"' (capturing ./x), skips 'import type { A } from "./x"'.
// https://regex101.com/?regex=%5Eimport%5Cs%2B(%3F!type%5Cb)%5B%5E%3B%5D*%3F%5Cbfrom%5Cs%2B%22(%5B%5E%22%5D%2B)%22&flags=gm&testString=import%20%7B%0A%20%20A%2C%0A%7D%20from%20%22.%2Fx%22%3B%0Aimport%20type%20%7B%20A%20%7D%20from%20%22.%2Fx%22%3B
const RUNTIME_IMPORT = /^import\s+(?!type\b)[^;]*?\bfrom\s+"([^"]+)"/gm;
const hook = stripComments(readFileSync(join(process.cwd(), "client/src/lib/use-av-body-tracking.ts"), "utf8"));

describe("the second skeleton runs for every native tracker", () => {
  it("starts with the saved copy", () => {
    // The saved copy, handed over at once on every lift but one where the plate leads, where the
    // plate reader has the clip first (2026-12-22, one clip reader at a time).
    expect(hook).toContain("startSecondSkeleton(skeletonBlob,");
    // And since 2026-12-29 on a lift where the plate sets the size (the squat and the RDL).
    expect(hook).toMatch(/const skeletonBlob = plateReadsFirst && plateReader \? Promise\.all\(\[blobPromise, plateReader\.idle\]\)\.then\(\(\[ready\]\) => ready\) : blobPromise;/);
  });

  it("is joined before the replay frames are built, and the take's frames are the joined ones", () => {
    const joined = hook.indexOf("secondSkeleton.finish(");
    const replay = hook.indexOf("buildSkeletonReplayFrames(rawFrames)");
    expect(joined).toBeGreaterThan(0);
    expect(replay).toBeGreaterThan(joined);
    expect(hook).toContain("const rawFrames = second.frames;");
    expect(hook).toContain("secondSkeleton: second.report");
  });

  it("lets go of the clip when a take ends with nothing to keep", () => {
    expect(hook).toContain("secondSkeleton.abandon()");
  });

  it("loads MediaPipe only when the clip is read", () => {
    expect(hook).toContain('await import("./video-pose-analysis")');
    ["second-skeleton.ts", "second-skeleton-runner.ts"].forEach((file) => {
      const src = stripComments(readFileSync(join(process.cwd(), "client/src/lib", file), "utf8"));
      const runtimeImports = [...src.matchAll(RUNTIME_IMPORT)].map((m) => m[1]);
      // The scan sees a real import (the runner's own, of second-skeleton.ts), so an empty list is not a blind one.
      if (file === "second-skeleton-runner.ts") expect(runtimeImports).toContain("./second-skeleton");
      ["./pose-tracking", "./video-pose-analysis", "@mediapipe/tasks-vision"].forEach((from) =>
        expect(runtimeImports).not.toContain(from),
      );
    });
  });

  it("reaches every native tracker dialog through the hook", () => {
    const dir = join(process.cwd(), "client/src/components");
    const trackers = readdirSync(dir).filter((f) => f.startsWith("av-") && f.endsWith("tracker-dialog.tsx"));
    expect(trackers.length).toBeGreaterThanOrEqual(MIN_TRACKERS);
    trackers.forEach((f) => expect(readFileSync(join(dir, f), "utf8")).toContain("useAvBodyTracking"));
  });
});
