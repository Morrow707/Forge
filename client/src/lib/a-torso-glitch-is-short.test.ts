/**
 * ONLY A SHORT RUN OF JUMPED TORSO READS IS DROPPED (round thirty-two, 2026-12-01).
 *
 * The still-torso guard drops bar points from frames whose torso anchor jumped, on the reasoning
 * that a jumped pose read moves the wrists with it. A jumped landmark lasts a frame or two. Bench
 * set 2 on 2026-12-01 lost 89 frames to the guard in runs up to 1.6s long, whole presses among
 * them, and read 22.2cm of range against the sensor's 36.4. A run longer than
 * TORSO_JUMP_MAX_RUN_FRAMES is kept.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TORSO_JUMP_MAX_RUN_FRAMES, torsoJumpTimesToDrop } from "./bar-tracking";

const FRAME_MS = 33;
/** A block comment. Matches "/* x *\/", not "// x". https://regex101.com/?regex=%5C%2F%5C*%5B%5Cs%5CS%5D*%3F%5C*%5C%2F */
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
/** A whole-line // comment. Matches "  // x", not "a = 1; // x". https://regex101.com/?regex=%5E%5Cs*%5C%2F%5C%2F.*%24&flags=gm */
const LINE_COMMENT = /^\s*\/\/.*$/gm;
/** The dialog filters on the short-run set. Matches "!droppable.has(p.t)", not "!torsoJumpFrameTimes.has(p.t)".
 *  https://regex101.com/?regex=!droppable%5C.has%5C(p%5C.t%5C) */
const FILTERS_ON_SHORT_RUNS = /!droppable\.has\(p\.t\)/;
/** The old filter on every jumped frame. Matches "!torsoJumpFrameTimes.has(p.t)", not "!droppable.has(p.t)".
 *  https://regex101.com/?regex=!torsoJumpFrameTimes%5C.has%5C(p%5C.t%5C) */
const FILTERS_ON_EVERY_JUMP = /!torsoJumpFrameTimes\.has\(p\.t\)/;

/** `pattern` is a string of "." (still) and "J" (jumped), one per frame. */
const frames = (pattern: string) => [...pattern].map((c, i) => ({ t: i * FRAME_MS, jumped: c === "J" }));
const dropped = (pattern: string) =>
  [...torsoJumpTimesToDrop(frames(pattern), TORSO_JUMP_MAX_RUN_FRAMES)].map((t) => t / FRAME_MS).sort((a, b) => a - b);

describe("a jumped torso read is a glitch only while it is short", () => {
  it("drops a one- or two-frame jump", () => {
    expect(dropped("..J..JJ..")).toEqual([2, 5, 6]);
  });

  it("keeps a run longer than the limit, whole", () => {
    const long = ".".repeat(2) + "J".repeat(TORSO_JUMP_MAX_RUN_FRAMES + 1) + "..";
    expect(dropped(long)).toEqual([]);
  });

  it("drops a run exactly at the limit, including one that ends the take", () => {
    const atLimit = "..".concat("J".repeat(TORSO_JUMP_MAX_RUN_FRAMES));
    expect(dropped(atLimit)).toHaveLength(TORSO_JUMP_MAX_RUN_FRAMES);
  });

  it("the bar dialog filters on the short runs, not on every jumped frame", () => {
    const raw = readFileSync(join(__dirname, "..", "components", "av-bar-tracker-dialog.tsx"), "utf8");
    const code = raw.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "");
    expect(code).toMatch(FILTERS_ON_SHORT_RUNS);
    expect(code).not.toMatch(FILTERS_ON_EVERY_JUMP);
  });
});
