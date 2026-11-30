import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { metricsFailureFrom, runMetricsStep } from "./metrics-step-salvage";
import { analysisFailedDiagnostics } from "./tracking-diagnostics";

/** Rule #1. 2026-11-30: the bar tracker's numbers step threw after Stop, stopTracking had no
 *  catch, and two filmed sets were never saved. See metrics-step-salvage.ts. */

const uploaded = Promise.resolve({ status: "uploaded" as const, url: "/uploads/form-videos/a.mp4" });

function harness(run: () => Promise<void>, upload: Promise<{ status: "uploaded"; url: string } | { status: "queued" }> | null) {
  const saved: { stage: string; detail: string; framesRead: number; videoUrl: string | undefined }[] = [];
  const lines: string[] = [];
  let count = 0;
  const step = runMetricsStep({
    run: () => run().then(() => undefined),
    handedUp: () => count,
    framesRead: 412,
    uploadPromise: upload,
    log: (line) => lines.push(line),
    salvage: (failure, videoUrl) => saved.push({ ...failure, videoUrl }),
  });
  return { step, saved, lines, handUp: () => (count += 1) };
}

describe("a crash in the numbers step", () => {
  it("saves the set with the reason, the frame count and the clip", async () => {
    const h = harness(async () => {
      throw new TypeError("Cannot read properties of undefined (reading 'includes')");
    }, uploaded);
    await h.step;
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0].stage).toBe("metrics");
    expect(h.saved[0].detail).toContain("reading 'includes'");
    expect(h.saved[0].framesRead).toBe(412);
    expect(h.saved[0].videoUrl).toBe("/uploads/form-videos/a.mp4");
    expect(h.lines.join(" ")).toContain("saving the set anyway");
  });

  it("still saves the set when the clip's upload failed too, or there was no clip", async () => {
    const failedUpload = Promise.reject(new Error("offline"));
    failedUpload.catch(() => {});
    for (const upload of [failedUpload, null, Promise.resolve({ status: "queued" as const })]) {
      const h = harness(async () => {
        throw new Error("boom");
      }, upload);
      await h.step;
      expect(h.saved).toHaveLength(1);
      expect(h.saved[0].videoUrl).toBeUndefined();
    }
  });

  it("never writes an empty take over numbers this take already handed up", async () => {
    let handUp = () => {};
    const h = harness(async () => {
      // The step starts before the harness returns; the numbers are handed up a tick later.
      await Promise.resolve();
      handUp();
      throw new Error("the clip follow-up failed");
    }, uploaded);
    handUp = h.handUp;
    await h.step;
    expect(h.saved).toHaveLength(0);
    expect(h.lines.join(" ")).toContain("the saved take is kept");
  });

  it("does nothing when the step finishes", async () => {
    const h = harness(async () => {}, uploaded);
    await h.step;
    expect(h.saved).toHaveLength(0);
    expect(h.lines).toHaveLength(0);
  });

  it("the saved row's note names the stage and the error, so the report can show it", () => {
    const note = analysisFailedDiagnostics(metricsFailureFrom(new TypeError("x is undefined"), 7), null).message;
    expect(note).toContain("metrics");
    expect(note).toContain("7 frames read");
    expect(note).toContain("x is undefined");
  });
});

/** Line comments are cut only where the `//` starts the code's own comment (not inside a string
 *  or a URL); block comments only where the opener starts its line. */
function stripComments(src: string): string {
  return src
    .split("\n")
    .filter((line) => !/^\s*(\/\*|\*)/.test(line))
    .map((line) => {
      const at = line.search(/(^|\s)\/\//);
      return at < 0 ? line : line.slice(0, at);
    })
    .join("\n");
}

describe("every native tracker that computes its numbers after Stop", () => {
  const dir = join(__dirname, "..", "components");
  const dialogs = readdirSync(dir).filter((f) => /^av-.*tracker-dialog\.tsx$/.test(f));
  const withNumbersStep = dialogs.filter((f) => /\bfinish(WithRecording|Tracking)\(/.test(stripComments(readFileSync(join(dir, f), "utf8"))));

  it("finds the trackers (bar and jump among them)", () => {
    expect(withNumbersStep).toEqual(expect.arrayContaining(["av-bar-tracker-dialog.tsx", "av-jump-tracker-dialog.tsx"]));
    expect(withNumbersStep.length).toBeGreaterThanOrEqual(5);
  });

  it.each(withNumbersStep)("%s never awaits its numbers step bare", (file) => {
    const src = stripComments(readFileSync(join(dir, file), "utf8"));
    // FORBIDDEN: `await finishWithRecording(` / `await finishTracking(`. A throw there leaves the
    // function with nothing saved. The call belongs inside runMetricsStep's `run`.
    expect(src).not.toMatch(/await\s+finish(WithRecording|Tracking)\(/);
    expect(src).toMatch(/runMetricsStep\(\{\s*run: \(\) =>\s*finish(WithRecording|Tracking)\(/);
    expect(src).toMatch(/salvage: \(failure, videoUrl\) => \{[\s\S]*?onCapture\(/);
  });

  it("the comment strip is what keeps prose from passing for code", () => {
    const prose = "  // await finishWithRecording( used to sit here bare\n  run: () => 1";
    expect(prose).toMatch(/await\s+finishWithRecording\(/);
    expect(stripComments(prose)).not.toMatch(/await\s+finishWithRecording\(/);
  });
});
