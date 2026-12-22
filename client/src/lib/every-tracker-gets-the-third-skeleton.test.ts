import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// RTMPOSE, A THIRD SKELETON, READS EVERY NATIVE TRACKER'S SAVED CLIP (2026-12-18). Like MediaPipe it
// is started and joined in ONE place, use-av-body-tracking.ts, which every native tracker takes its
// frames from. These checks keep it there: started with the saved copy, read once Apple and
// MediaPipe are in, let go of when a take ends with nothing, its report written into the take's
// recording, and never a static import of onnxruntime or the model reader (both load only when
// the clip is read).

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
const lib = (file: string) => stripComments(readFileSync(join(process.cwd(), "client/src/lib", file), "utf8"));
const hook = lib("use-av-body-tracking.ts");

describe("the third skeleton runs for every native tracker", () => {
  it("starts with the saved copy, loading its reader on demand", () => {
    expect(hook).toContain("startThirdSkeleton(skeletonBlob,");
    expect(hook).toContain('await import("./rtmpose-reader")');
  });

  it("reads after MediaPipe has joined, on Apple's own frames, and only writes the recording", () => {
    const second = hook.indexOf("secondSkeleton.finish(");
    const third = hook.indexOf("thirdSkeleton.finish(");
    expect(second).toBeGreaterThan(0);
    expect(third).toBeGreaterThan(second);
    expect(hook).toContain("appleFrames: lifterFrames,");
    expect(hook).toContain("recordingStats = { ...recordingStats, thirdSkeleton: third };");
    // The take's frames are still MediaPipe's join and nothing of RTMPose's.
    expect(hook).toContain("const rawFrames = second.frames;");
  });

  it("lets go of the clip when a take ends with nothing to keep", () => {
    expect(hook).toContain("thirdSkeleton.abandon()");
  });

  it("never imports onnxruntime or the reader at load time", () => {
    ["third-skeleton.ts", "third-skeleton-runner.ts", "use-av-body-tracking.ts"].forEach((file) => {
      const runtimeImports = [...lib(file).matchAll(RUNTIME_IMPORT)].map((m) => m[1]);
      // The scan sees real imports, so an empty list is not a blind one.
      expect(runtimeImports.length).toBeGreaterThan(0);
      ["./rtmpose-reader", "@/lib/rtmpose-reader", "onnxruntime-web", "onnxruntime-web/wasm"].forEach((from) =>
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
