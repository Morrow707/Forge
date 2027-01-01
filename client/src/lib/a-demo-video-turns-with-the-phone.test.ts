import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { demoFillsTheScreen } from "./video-landscape";
import { youTubeSecondsPlayed } from "./youtube-player-state";

/** A DEMO VIDEO TURNS WITH THE PHONE AND GOES IN AND OUT OF FULL SCREEN (Scott, 2026-12-30). */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("a demo video on the phone", () => {
  it("fills the screen when the phone is turned, and the button's choice wins until it is turned again", () => {
    expect(demoFillsTheScreen(false, null)).toBe(false);
    expect(demoFillsTheScreen(true, null)).toBe(true);
    expect(demoFillsTheScreen(false, true)).toBe(true);
    expect(demoFillsTheScreen(true, false)).toBe(false);
  });

  it("reads how far the video has played, so it picks up there after the switch", () => {
    expect(youTubeSecondsPlayed(JSON.stringify({ event: "infoDelivery", info: { currentTime: 4.6 } }))).toBe(4.6);
    expect(youTubeSecondsPlayed(JSON.stringify({ event: "infoDelivery", info: { muted: false } }))).toBeNull();
    expect(youTubeSecondsPlayed("not json")).toBeNull();
  });

  it("has a way in and a way out of full screen, and lets the screen follow the phone while it plays", () => {
    const player = code("client/src/components/exercise-video-player.tsx");
    expect(player).toContain('t("Leave full screen")');
    expect(player).toContain('t("Full screen")');
    expect(player).toContain("useVideoFreeRotate(started)");
    expect(player).toContain("createPortal(player, document.body)");
  });

  it("turns the screen itself from the full screen button, for a phone with its rotation lock on", () => {
    const player = code("client/src/components/exercise-video-player.tsx");
    expect(player).toContain("useVideoLandscape(started && turnedByButton)");
    expect(player).toContain("setTurnedByButton(!full && !heldSideways)");
  });

  it("tells the player again that somebody is listening until it answers, on the page and in the frame", () => {
    const player = code("client/src/components/exercise-video-player.tsx");
    expect(player).toMatch(/state !== "loading"[\s\S]{0,200}setInterval/);
    const page = code("server/youtube-embed.ts");
    expect(page).toContain('"event":"listening"');
    expect(page).toContain("if (heard || tries > ${LISTEN_TRIES}) return clearInterval(asking);");
  });

  it("is allowed to turn by the iPhone app only while a demo plays, and is put back upright after", () => {
    const plugin = code("ios/App/App/AppIconPlugin.swift");
    expect(plugin).toMatch(/CAPPluginMethod\(name: "setVideoFreeRotate"/);
    const body = plugin.slice(plugin.indexOf("@objc func setVideoFreeRotate"), plugin.indexOf("@objc func setStationOpen"));
    expect(body).toContain("AppDelegate.videoFreeRotateOpen = open");
    expect(body).toContain(".portrait");
    const delegate = code("ios/App/App/AppDelegate.swift");
    expect(delegate).toContain("if AppDelegate.videoFreeRotateOpen {");
    expect(delegate.indexOf("if AppDelegate.videoLandscapeOpen {")).toBeLessThan(delegate.indexOf("if AppDelegate.videoFreeRotateOpen {"));
  });
});
