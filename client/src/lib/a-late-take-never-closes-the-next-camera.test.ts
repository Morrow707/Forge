import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

// 2026-12-18, build 984. Scott filmed a single-arm row's right side, stopped, reopened the camera
// for the left side while the right was still being read; ~35s later the right's save path called
// onOpenChange(false), which closed the camera on the left take mid-set and lost its video.
// Every tracker dialog that closes at Stop must route each later close through closeAfterTake,
// which closes only when the camera has not been opened again since the last Stop.

const DIR = new URL("../components/", import.meta.url);
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").split("\n").filter((l) => l.trim() !== "").join("\n");

// Discovered, not listed: every dialog that hands control back at onRecordingStopped.
const DIALOGS = readdirSync(DIR)
  .filter((f) => /-tracker-dialog\.tsx$/.test(f))
  .filter((f) => /onRecordingStopped\s*:/.test(strip(readFileSync(new URL(f, DIR), "utf8"))));

function closesOutsideTheGuard(code: string): string[] {
  const lines = code.split("\n");
  const bad: string[] = [];
  lines.forEach((line, i) => {
    if (!/onOpenChange\(false\)/.test(line)) return;
    if (/onClick/.test(line)) return; // the athlete's own close button, one line
    const block = lines.slice(Math.max(0, i - 15), i).join("\n");
    const opened = block.lastIndexOf("onClick={() => {");
    if (opened >= 0 && !block.slice(opened).includes("}}")) return; // ... or written as a block
    const before = lines.slice(Math.max(0, i - 4), i).join("\n");
    if (/onRecordingStopped|onAnalysisStarted\(/.test(before)) return; // the instant of Stop itself
    if (/cameraOpenedCountRef\.current !== cameraOpenedAtLastStopRef\.current\) return;/.test(before)) return; // closeAfterTake's own body
    bad.push(`${i + 1}: ${line.trim()}`);
  });
  return bad;
}

describe("a take that finishes late never closes the next take's camera", () => {
  it("finds the five dialogs that close at Stop", () => {
    expect(DIALOGS.length).toBeGreaterThanOrEqual(5);
  });

  for (const file of DIALOGS) {
    describe(file, () => {
      const code = strip(readFileSync(new URL(file, DIR), "utf8"));
      it("closes after Stop only through closeAfterTake", () => {
        expect(closesOutsideTheGuard(code)).toEqual([]);
      });
      it("counts every time the camera opens and records the count at Stop", () => {
        expect(code).toMatch(/if \(open\) cameraOpenedCountRef\.current \+= 1;/);
        const stop = code.slice(code.indexOf("async function stopTracking() {"));
        expect(stop.slice(0, stop.indexOf("try {"))).toMatch(/cameraOpenedAtLastStopRef\.current = cameraOpenedCountRef\.current;/);
      });
    });
  }
});
