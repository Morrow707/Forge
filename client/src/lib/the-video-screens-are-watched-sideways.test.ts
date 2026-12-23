import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isStageLayout, landscapeCallFor } from "./video-landscape";

/**
 * THE VIDEO SCREENS ARE WATCHED SIDEWAYS (Scott, 2026-12-23): "can we force it into landscape?
 * ... one video full screen with tools overlaid and then when there's two videos have them be
 * side by side with tools overlaid", and "it would look best landscape on iPad too".
 */
const root = join(__dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
/** Comments out, so a sentence about the rule cannot stand in for the code. */
const code = (path: string) =>
  read(path)
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");

describe("turning the app's screen", () => {
  it("turns when the first video screen opens and back only when the last one closes", () => {
    // The compare screen opens the editor on top of itself: two screens, one turn each way.
    const first = landscapeCallFor(0, 1);
    expect(first).toEqual({ count: 1, call: true });
    const second = landscapeCallFor(first.count, 1);
    expect(second).toEqual({ count: 2, call: null });
    const closeEditor = landscapeCallFor(second.count, -1);
    expect(closeEditor).toEqual({ count: 1, call: null });
    expect(landscapeCallFor(closeEditor.count, -1)).toEqual({ count: 0, call: false });
    // A stray close never goes below zero or sends a second "back".
    expect(landscapeCallFor(0, -1)).toEqual({ count: 0, call: null });
  });

  it("every video screen holds the screen sideways while it is open", () => {
    for (const file of ["video-compare.tsx", "video-review-editor.tsx", "video-review-player.tsx"]) {
      const src = code(`client/src/components/${file}`);
      expect(src, `${file} does not call useVideoLandscape`).toMatch(/useVideoLandscape\(/);
      expect(src, `${file} does not read useStageLayout`).toMatch(/useStageLayout\(/);
    }
  });

  it("the app answers landscape, on an iPhone and an iPad, before any other rule", () => {
    const delegate = code("ios/App/App/AppDelegate.swift");
    const at = delegate.indexOf("if AppDelegate.videoLandscapeOpen");
    expect(at).toBeGreaterThan(-1);
    // Straight to .landscape: no device check in front of it, so an iPad turns too.
    expect(delegate.slice(at, at + 120)).toMatch(/videoLandscapeOpen\s*\{\s*return \.landscape/);
    expect(at).toBeLessThan(delegate.indexOf("if AppDelegate.weightRoomStationOpen"));

    const plugin = code("ios/App/App/AppIconPlugin.swift");
    expect(plugin).toMatch(/CAPPluginMethod\(name: "setVideoLandscape"/);
    const body = plugin.slice(plugin.indexOf("@objc func setVideoLandscape"), plugin.indexOf("@objc func setStationOpen"));
    expect(body).toMatch(/requestGeometryUpdate\(\.iOS\(interfaceOrientations: \.landscape\)\)/);
    // Closing turns an iPhone back upright and leaves an iPad free to turn.
    expect(body).toMatch(/userInterfaceIdiom != \.pad[\s\S]*interfaceOrientations: \.portrait/);
  });
});

describe("which layout is drawn", () => {
  it("the app is always the stage; a browser only when a touch device is held sideways", () => {
    expect(isStageLayout(true, false)).toBe(true);
    expect(isStageLayout(false, true)).toBe(true);
    // A desktop browser keeps the tools under the picture.
    expect(isStageLayout(false, false)).toBe(false);
  });

  it("filming is not touched: no recorder or tracker asks for the sideways hold", () => {
    for (const file of ["form-video-recorder-dialog.tsx", "av-bar-tracker-dialog.tsx"]) {
      expect(code(`client/src/components/${file}`)).not.toMatch(/useVideoLandscape/);
    }
  });
});
