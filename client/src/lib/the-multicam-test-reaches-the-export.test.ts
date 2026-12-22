import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { trackingDiagnosticsSchema } from "@shared/schema";
import type { AvMultiCamReport } from "./native-av-preview";

/**
 * THE 0.5x-WITH-LiDAR TEST (2026-12-15). The phone answers whether it can run the ultra-wide
 * beside the LiDAR camera; that answer is only worth anything if it survives the save into the
 * export. zod strips what it does not declare, so every field comes back out whole here, and the
 * native side's every exit still starts the recording.
 */
const LIVE_VIDEO_FRAMES = 31;
const LIVE_DEPTH_FRAMES = 15;
const report: AvMultiCamReport = {
  multiCamSupported: true,
  deviceSets: [["lidar", "ultraWide"], ["ultraWide", "wide"]],
  ultraWideWithLidar: true,
  ultraWideWithWide: true,
  devices: { ultraWide: { multiCamFormats: 6, maxMultiCamFps: 60 }, lidar: { multiCamFormats: 3, maxMultiCamFps: 30, multiCamFormatsWithDepth: 3, formatsWithDepth: 9, maxFpsWithDepth: 60, formatsWithDepthAt120: 0, sizeAtMaxFpsWithDepth: "1920x1080", maxFpsAnyFormat: 120 } },
  live: {
    ran: true,
    note: "0.5x video and LiDAR depth ran together",
    hardwareCost: 0.82,
    systemPressureCost: 0.4,
    ultraWideFormat: "1920x1080",
    ultraWideMaxFps: 60,
    videoFrames: LIVE_VIDEO_FRAMES,
    depthFrames: LIVE_DEPTH_FRAMES,
    videoFps: 30,
    depthFps: 15,
    depthMap: "320x240",
    seconds: 1.3,
  },
};

const SWIFT = readFileSync(new URL("../../../ios/App/App/AvBodyTrackingPlugin.swift", import.meta.url), "utf8");
const probeBody = SWIFT.slice(SWIFT.indexOf("private final class AvMultiCamProbe"));

describe("the 0.5x-with-LiDAR test", () => {
  it("comes back out of the save whole", () => {
    const recording = trackingDiagnosticsSchema.shape.recording.unwrap().unwrap();
    const saved = recording.partial().parse({ multiCam: report });
    expect(saved.multiCam).toEqual(report);
  });

  it("is handed back by stopRecording and merged into the recording facts", () => {
    expect(SWIFT).toMatch(/result\["multiCam"\] = multiCam/);
    const hook = readFileSync(new URL("./use-av-body-tracking.ts", import.meta.url), "utf8");
    expect(hook).toMatch(/tilt\.multiCam\)/);
    const preview = readFileSync(new URL("./native-av-preview.ts", import.meta.url), "utf8");
    // Inside the `tilt` object stopRecording's answer is handed back in, whatever sits beside it.
    expect(preview).toMatch(/tilt: \{[^}]*\bmultiCam\b[^}]*\}/);
  });

  // Build 982, 2026-12-18: run at the first take of a launch with the camera on 1x, the live try
  // left the preview black and the take recorded no video. A test may never cost a take, so
  // nothing on the recording path may start it (comments stripped, so this note cannot hide one).
  it("is never started during a take", () => {
    const code = SWIFT.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/\.runLiveTry\(\)/);
    expect(code).toMatch(/if stillCurrent \{[\s\S]*?session\.startRunning\(\)/);
  });

  it("guards every add with its canAdd check, so a refusal is a sentence and never a crash", () => {
    const adds = probeBody.match(/session\.add(InputWithNoConnections|OutputWithNoConnections|Connection)\(/g) ?? [];
    const checks = probeBody.match(/session\.canAdd(Input|Output|Connection)\(/g) ?? [];
    expect(adds.length).toBeGreaterThan(0);
    expect(checks.length).toBe(adds.length);
  });
});
