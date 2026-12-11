import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** 2026-12-11, iOS run 943: `fastlane 2.243.0` (2.242.0 the run before) re-reads Info.plist after
 *  setting the build number and stopped the lane with "agvtool left App/Info.plist unreadable".
 *  The file had two dashes in a row inside three comments, which XML does not allow; Apple's own
 *  reader let it pass and a strict one does not. No build could be made until it was fixed. */
const APP_DIR = "ios/App/App";
const PLIST_ENDINGS = [".plist", ".entitlements"];
const COMMENT_OPEN = "<!--";
const COMMENT_CLOSE = "-->";
const TWO_DASHES = "--";

/** The text inside every XML comment of `source`. */
function commentBodies(source: string): string[] {
  return source
    .split(COMMENT_OPEN)
    .slice(1)
    .map((rest) => rest.split(COMMENT_CLOSE)[0]);
}

describe("the iOS app's plists", () => {
  const files = readdirSync(path.resolve(process.cwd(), APP_DIR)).filter((name) => PLIST_ENDINGS.some((end) => name.endsWith(end)));

  it("finds the files it is about", () => {
    expect(files).toContain("Info.plist");
  });

  it.each(files)("%s has no two dashes in a row inside a comment", (name) => {
    const bodies = commentBodies(readFileSync(path.resolve(process.cwd(), APP_DIR, name), "utf8"));
    bodies.forEach((body) => expect(body.includes(TWO_DASHES), body.trim().slice(0, 60)).toBe(false));
  });
});
