// FOUR FIXES TO THE SAVED REVIEW, 2026-12-23. Each decision is a pure function and is DRIVEN here:
//   A. the saved skeleton is asked for by the clip's file when the review holds no set id;
//   B. the loop is saved with the review and the player repeats it;
//   C. a stopwatch and a cue can sit on either clip of a two-clip review;
//   D. an export paints the clip as the stage shows it (zoom, pan, flip, turn, grid, skeleton).
// The scans at the bottom only check that the screens call those functions; every scan that says
// something is ABSENT reads the source with its comments taken out.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { savedSkeletonUrl, savedSkeletonUrls } from "./use-clip-skeleton";
import { stopwatchMark } from "./review-recording";
import { paintReviewClip, shownSize } from "./review-export";
import { clipToDisplay } from "./review-geometry";
import {
  DEFAULT_REVIEW_VIEW,
  clipPathOf,
  eventSide,
  loopJump,
  reviewEventPayloadSchema,
  reviewLoop,
  viewAt,
  visibleForReplay,
  withView,
  type ReviewEvent,
  type ReviewView,
} from "@shared/video-review";

describe("A. the saved skeleton is found by the clip's file", () => {
  const signed = "/uploads/form-videos/abc.mp4?exp=1&sig=2";

  it("reads the stored path out of a signed link or a full address, and nothing out of anything else", () => {
    expect(clipPathOf(signed)).toBe("/uploads/form-videos/abc.mp4");
    expect(clipPathOf("https://forge.example/uploads/form-videos/abc.mp4?exp=1&sig=2#t=3")).toBe("/uploads/form-videos/abc.mp4");
    expect(clipPathOf("capacitor://localhost/uploads/own-clips/x.mov")).toBe("/uploads/own-clips/x.mov");
    expect(clipPathOf("blob:https://forge.example/1234")).toBeNull();
    expect(clipPathOf("/api/athlete/clips/7/frames")).toBeNull();
    expect(clipPathOf("/uploads/lesson-videos/../form-videos/abc.mp4")).toBeNull();
    expect(clipPathOf("/uploads/form%2Dvideos/abc.mp4")).toBeNull();
    expect(clipPathOf(null)).toBeNull();
    expect(clipPathOf("")).toBeNull();
  });

  it("a review with no set id asks by the clip's path, on the coach route for a roster athlete and the own route otherwise", () => {
    const q = "path=%2Fuploads%2Fform-videos%2Fabc.mp4";
    expect(savedSkeletonUrl({ setId: null, athleteId: 2, viewerId: 1, viewerIsCoach: true, videoUrl: signed })).toBe(
      `/api/coach/roster/2/clip-frames-by-path?${q}`,
    );
    expect(savedSkeletonUrl({ setId: null, athleteId: 1, viewerId: 1, viewerIsCoach: false, videoUrl: signed })).toBe(
      `/api/athlete/clip-frames-by-path?${q}`,
    );
    // Nobody named (a coach's own clip): the reader's own sets are the only ones that could match.
    expect(savedSkeletonUrl({ setId: null, athleteId: null, viewerId: 1, viewerIsCoach: true, videoUrl: signed })).toBe(
      `/api/athlete/clip-frames-by-path?${q}`,
    );
  });

  it("asks by set id first and by path second, so a stale id still finds the skeleton", () => {
    expect(savedSkeletonUrls({ setId: 7, athleteId: 2, viewerId: 1, viewerIsCoach: true, videoUrl: signed })).toEqual([
      "/api/coach/roster/2/clips/7/frames",
      "/api/coach/roster/2/clip-frames-by-path?path=%2Fuploads%2Fform-videos%2Fabc.mp4",
    ]);
  });

  it("asks nothing for an imported or reference clip, or for somebody else's clip when the reader is no coach", () => {
    expect(savedSkeletonUrls({ setId: null, athleteId: 2, viewerId: 1, viewerIsCoach: true, videoUrl: "/uploads/own-clips/a.mp4?exp=1&sig=2" })).toEqual([]);
    expect(savedSkeletonUrls({ setId: null, athleteId: 2, viewerId: 1, viewerIsCoach: true, videoUrl: "/uploads/reference-clips/a.mp4" })).toEqual([]);
    expect(savedSkeletonUrls({ setId: 7, athleteId: 2, viewerId: 3, viewerIsCoach: false, videoUrl: signed })).toEqual([]);
    expect(savedSkeletonUrls({ setId: null, athleteId: 2, viewerId: 1, viewerIsCoach: true })).toEqual([]);
  });
});

const line = (t: number, side: ReviewEvent["side"] = "left"): ReviewEvent => ({
  t,
  side,
  holdSeconds: 3,
  payload: { kind: "line", from: { x: 0.1, y: 0.1 }, to: { x: 0.3, y: 0.3 }, color: "#fff", clock: "video" },
});

describe("B. the loop is saved with the review", () => {
  it("the schema keeps both ends, so the save does not drop them", () => {
    const view = { kind: "view", zoom: 1, panX: 0, panY: 0, flip: false, rotate: 0, grid: "off", skeleton: false, clock: "video", loopFrom: 1.5, loopTo: 4.25 };
    expect(reviewEventPayloadSchema.parse(view)).toEqual(view);
    expect(reviewEventPayloadSchema.safeParse({ ...view, loopFrom: -1 }).success).toBe(false);
  });

  it("is kept on the first clip's view, survives every other view change, and is read back", () => {
    let log = withView([line(1)], "left", { ...DEFAULT_REVIEW_VIEW, loopFrom: 2, loopTo: 5 });
    expect(reviewLoop(log)).toEqual({ from: 2, to: 5 });
    // The editor changes a view by spreading the one in force, so a zoom keeps the loop.
    log = withView(log, "left", { ...viewAt(log, Infinity, "left"), zoom: 3 });
    log = withView(log, "right", { ...viewAt(log, Infinity, "right"), flip: true });
    expect(reviewLoop(log)).toEqual({ from: 2, to: 5 });
    expect(viewAt(log, Infinity, "left")).toMatchObject({ zoom: 3, loopFrom: 2, loopTo: 5 });
    // What is sent to the server parses whole.
    for (const e of log) expect(reviewEventPayloadSchema.parse(e.payload)).toEqual(e.payload);
  });

  it("is never stored on the second clip, and an end that was cleared is left out, not stored as null", () => {
    const right = withView([], "right", { ...DEFAULT_REVIEW_VIEW, loopFrom: 2, loopTo: 5 });
    expect(right[0].payload).not.toHaveProperty("loopFrom");
    expect(reviewLoop(right)).toBeNull();
    const cleared = withView([], "left", { ...DEFAULT_REVIEW_VIEW, loopFrom: null, loopTo: null });
    expect(cleared[0].payload).not.toHaveProperty("loopFrom");
    expect(cleared[0].payload).not.toHaveProperty("loopTo");
  });

  it("needs both ends in order: one end alone, or an end before the start, repeats nothing", () => {
    expect(reviewLoop(withView([], "left", { ...DEFAULT_REVIEW_VIEW, loopFrom: 2 }))).toBeNull();
    expect(reviewLoop(withView([], "left", { ...DEFAULT_REVIEW_VIEW, loopTo: 2 }))).toBeNull();
    expect(reviewLoop(withView([], "left", { ...DEFAULT_REVIEW_VIEW, loopFrom: 5, loopTo: 2 }))).toBeNull();
  });

  it("OLD REVIEWS PLAY STRAIGHT THROUGH: a view saved before loops has none, and reads exactly as it did", () => {
    const old: ReviewEvent[] = [
      { t: 0, side: "left", payload: { kind: "view", zoom: 2, panX: 0, panY: 0, flip: true, rotate: 90, grid: "thirds", skeleton: true } },
      line(1),
    ];
    expect(reviewLoop(old)).toBeNull();
    expect(viewAt(old, Infinity, "left")).toEqual({ zoom: 2, panX: 0, panY: 0, flip: true, rotate: 90, grid: "thirds", skeleton: true });
    expect(viewAt([], 0, "left")).toEqual(DEFAULT_REVIEW_VIEW);
    expect(loopJump(reviewLoop(old), 3.99, 4.01)).toBeNull();
  });

  it("goes back on crossing the end from inside, and when the clip runs out inside the loop", () => {
    const loop = { from: 2, to: 4 };
    expect(loopJump(loop, 3.98, 4.01)).toBe(2);
    expect(loopJump(loop, 3.5, 3.6)).toBeNull();
    expect(loopJump(loop, 3.9, 3.9, true)).toBe(2);
    // Playing up to the loop from before it is not a crossing of its end.
    expect(loopJump(loop, 1.98, 2.01)).toBeNull();
  });

  it("leaves a reader who scrubbed past the loop where they went", () => {
    const loop = { from: 2, to: 4 };
    expect(loopJump(loop, 6, 6.03)).toBeNull();
    expect(loopJump(loop, 4, 4.03)).toBeNull();
    expect(loopJump(loop, 6, 6, true)).toBeNull();
  });
});

describe("C. a stopwatch and a cue on either clip", () => {
  it("makes the span on the clip that was named, from the earlier moment, whichever was marked first", () => {
    const mark = stopwatchMark(5.5, 4.25, "right", "#22c55e")!;
    expect(mark).toMatchObject({ t: 4.25, side: "right", holdSeconds: 1.25 });
    expect(mark.payload).toEqual({ kind: "stopwatch", seconds: 1.25, color: "#22c55e", clock: "video" });
    expect(stopwatchMark(1, 2, "left", "#fff")!.side).toBe("left");
    expect(reviewEventPayloadSchema.parse(mark.payload)).toEqual(mark.payload);
  });

  it("keeps no span too short to be meant, and states no clock in a review that does not state them", () => {
    expect(stopwatchMark(3, 3.005, "left", "#fff")).toBeNull();
    expect(stopwatchMark(3, 4, "left", "#fff", false)!.payload).not.toHaveProperty("clock");
  });

  it("replays on the clip it was put on and not on the other", () => {
    const sw = stopwatchMark(2, 3, "right", "#fff")!;
    const cue: ReviewEvent = { t: 2.2, side: "right", holdSeconds: 3, payload: { kind: "cue", text: "Chest up", color: "#fff", clock: "video" } };
    const log = [sw, cue, line(2.1, "left")];
    const kinds = (side: "left" | "right") => visibleForReplay(log, { videoT: 2.5, audioT: null }, side).map((e) => e.payload.kind);
    expect(kinds("right")).toEqual(["stopwatch", "cue"]);
    expect(kinds("left")).toEqual(["line"]);
  });

  it("OLD REVIEWS: an event with no clip named is on the first clip", () => {
    expect(eventSide(undefined)).toBe("left");
    expect(eventSide(null)).toBe("left");
    expect(eventSide("")).toBe("left");
    expect(eventSide("left")).toBe("left");
    expect(eventSide("right")).toBe("right");
    expect(eventSide("both")).toBe("both");
    // A stopwatch saved before the change was written on the first clip and still shows there only.
    const old: ReviewEvent = { t: 1, side: eventSide(undefined), holdSeconds: 1, payload: { kind: "stopwatch", seconds: 1, color: "#fff" } };
    expect(visibleForReplay([old], { videoT: 1.5, audioT: null }, "left")).toHaveLength(1);
    expect(visibleForReplay([old], { videoT: 1.5, audioT: null }, "right")).toHaveLength(0);
  });
});

/** A canvas context that writes down what it was asked to do and tracks its transform, so the
 * export's painting can be driven with no browser. */
function recordingContext() {
  type M = [number, number, number, number, number, number];
  let m: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const calls: { name: string; args: unknown[]; at?: (x: number, y: number) => { x: number; y: number } }[] = [];
  const mul = (a: M, b: M): M => [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  const own: Record<string, (...args: number[]) => void> = {
    save: () => void stack.push(m),
    restore: () => void (m = stack.pop() ?? m),
    translate: (x, y) => void (m = mul(m, [1, 0, 0, 1, x, y])),
    scale: (x, y) => void (m = mul(m, [x, 0, 0, y, 0, 0])),
    rotate: (r) => void (m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0])),
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop === "measureText") return () => ({ width: 10 });
      if (prop in own) return (...args: number[]) => own[prop](...args);
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        const now = m;
        calls.push({ name: prop, args, at: (x, y) => ({ x: now[0] * x + now[2] * y + now[4], y: now[1] * x + now[3] * y + now[5] }) });
      };
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const PICTURE = {} as CanvasImageSource;
const view = (patch: Partial<ReviewView>): ReviewView => ({ ...DEFAULT_REVIEW_VIEW, ...patch });
const close = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

/** Where a point of the CLIP (0..1) lands on the export canvas, read off the drawImage call. */
function pictureCorner(v: ReviewView, frame: { x: number; y: number; width: number; height: number }, cx: number, cy: number) {
  const { ctx, calls } = recordingContext();
  paintReviewClip(ctx, PICTURE, frame, v, { events: [] });
  const draw = calls.find((c) => c.name === "drawImage")!;
  const [, dx, dy, dw, dh] = draw.args as [unknown, number, number, number, number];
  return draw.at!(dx + cx * dw, dy + cy * dh);
}

describe("D. an export paints the clip as the stage shows it", () => {
  const frame = { x: 100, y: 0, width: 400, height: 800 };

  it("a quarter turn swaps the shown picture's sides", () => {
    expect(shownSize(1080, 1920, { rotate: 0 })).toEqual({ width: 1080, height: 1920 });
    expect(shownSize(1080, 1920, { rotate: 180 })).toEqual({ width: 1080, height: 1920 });
    expect(shownSize(1080, 1920, { rotate: 90 })).toEqual({ width: 1920, height: 1080 });
    expect(shownSize(1080, 1920, { rotate: 270 })).toEqual({ width: 1920, height: 1080 });
  });

  it("with nothing changed the picture fills its frame, corner to corner", () => {
    close(pictureCorner(view({}), frame, 0, 0), 100, 0);
    close(pictureCorner(view({}), frame, 1, 1), 500, 800);
  });

  it("puts every corner of the picture where the marks' own mapping puts it, for every flip and turn", () => {
    for (const flip of [false, true]) {
      for (const rotate of [0, 90, 180, 270] as const) {
        const v = view({ flip, rotate });
        for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [0.25, 0.6]]) {
          const shown = clipToDisplay({ x: cx, y: cy }, v);
          close(pictureCorner(v, frame, cx, cy), frame.x + shown.x * frame.width, frame.y + shown.y * frame.height);
        }
      }
    }
  });

  it("zooms about the centre and pans by shares of the frame, as the stage's CSS does", () => {
    // Stage: frame point = centre + pan * size + (content point - centre) * zoom.
    const v = view({ zoom: 2, panX: 0.25, panY: -0.1 });
    close(pictureCorner(v, frame, 0.5, 0.5), 100 + 200 + 0.25 * 400, 400 - 0.1 * 800);
    close(pictureCorner(v, frame, 0, 0), 100 + 200 + 100 - 400, 400 - 80 - 800);
  });

  it("clips to the frame before anything is drawn, so a zoomed clip never spills onto the other clip", () => {
    const { ctx, calls } = recordingContext();
    paintReviewClip(ctx, PICTURE, frame, view({ zoom: 3 }), { events: [] });
    const names = calls.map((c) => c.name);
    expect(names.indexOf("clip")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("clip")).toBeLessThan(names.indexOf("drawImage"));
    expect(calls.find((c) => c.name === "rect")!.args).toEqual([100, 0, 400, 800]);
  });

  it("draws the grid only when the review has one, over the picture", () => {
    const strokes = (grid: ReviewView["grid"]) => {
      const { ctx, calls } = recordingContext();
      paintReviewClip(ctx, PICTURE, frame, view({ grid }), { events: [] });
      const names = calls.map((c) => c.name);
      return { count: names.filter((n) => n === "stroke").length, afterPicture: names.indexOf("stroke") > names.indexOf("drawImage") };
    };
    expect(strokes("off").count).toBe(0);
    expect(strokes("thirds")).toEqual({ count: 2, afterPicture: true });
    expect(strokes("fine").count).toBe(11);
  });

  it("a mark lands on the same part of the picture whatever the view: a point of the clip is drawn where the picture's own point is", () => {
    const v = view({ flip: true, rotate: 90, zoom: 2, panX: 0.1, panY: 0.2 });
    const mark: ReviewEvent = { t: 0, side: "left", payload: { kind: "line", from: { x: 0.2, y: 0.3 }, to: { x: 0.7, y: 0.9 }, color: "#fff" } };
    const { ctx, calls } = recordingContext();
    paintReviewClip(ctx, PICTURE, frame, v, { events: [mark] });
    const moveTo = calls.find((c) => c.name === "moveTo")!;
    const lineTo = calls.find((c) => c.name === "lineTo")!;
    const from = moveTo.at!(...(moveTo.args as [number, number]));
    const to = lineTo.at!(...(lineTo.args as [number, number]));
    const wantFrom = pictureCorner(v, frame, 0.2, 0.3);
    const wantTo = pictureCorner(v, frame, 0.7, 0.9);
    close(from, wantFrom.x, wantFrom.y);
    close(to, wantTo.x, wantTo.y);
  });

  it("draws the skeleton when it is on, on the body, and hands it to the marks so a line pinned to a joint follows it", () => {
    const landmarks = Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.5, z: 0, visibility: i === 23 ? 1 : 0 }));
    landmarks[23] = { x: 0.3, y: 0.8, z: 0, visibility: 1 };
    const skeleton = { t: 0, landmarks } as never;
    const guide: ReviewEvent = { t: 0, side: "left", payload: { kind: "guide", orientation: "vertical", at: 0.9, joint: 23, color: "#fff" } };
    const v = view({ flip: true });

    const withSkeleton = recordingContext();
    paintReviewClip(withSkeleton.ctx, PICTURE, frame, v, { events: [guide], skeleton });
    // The joint's dot is on the joint of the flipped picture.
    const dot = withSkeleton.calls.find((c) => c.name === "arc")!;
    const at = dot.at!(...(dot.args as [number, number]));
    const joint = pictureCorner(v, frame, 0.3, 0.8);
    close(at, joint.x, joint.y);
    // The plumb line runs through the joint's x, not the 0.9 it was dropped at.
    const start = withSkeleton.calls.filter((c) => c.name === "moveTo").pop()!;
    expect(start.at!(...(start.args as [number, number])).x).toBeCloseTo(joint.x, 6);

    const without = recordingContext();
    paintReviewClip(without.ctx, PICTURE, frame, v, { events: [guide] });
    expect(without.calls.some((c) => c.name === "arc")).toBe(false);
    const fallback = without.calls.filter((c) => c.name === "moveTo").pop()!;
    expect(fallback.at!(...(fallback.args as [number, number])).x).toBeCloseTo(pictureCorner(v, frame, 0.9, 0).x, 6);
  });
});

describe("the screens call the functions above", () => {
  /** Block comments, then line comments (only where the slashes start the line or follow a space,
   * so an address inside a string is left alone), then JSX comment braces. */
  const strip = (src: string) =>
    src
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
      .split("\n")
      .map((l) => (/^\s*(\/\/|\*)/.test(l) ? "" : l.replace(/\s\/\/ .*$/, "")))
      .join("\n");
  const read = (...parts: string[]) => strip(readFileSync(join(__dirname, "..", ...parts), "utf8"));
  const editor = read("components", "video-review-editor.tsx");
  const player = read("components", "video-review-player.tsx");
  const exporter = read("lib", "review-export.ts");

  it("the comment strip really removes what it is trusted to remove", () => {
    const sample = ['const a = 1; // setLoop((l) => x)', "/* useState<{ from: number", " * more */", '{/* side: "left" */}', 'const url = "https://x/y";'].join("\n");
    const out = strip(sample);
    expect(out).not.toContain("setLoop");
    expect(out).not.toContain("useState");
    expect(out).not.toContain('"left"');
    expect(out).toContain('"https://x/y"');
  });

  it("A: both screens ask with the helper, for both clips, and hand it the clip's address", () => {
    for (const src of [editor, player]) {
      expect(src).toMatch(/savedSkeletonUrls\(\{/);
      expect(src).toMatch(/videoUrl,?\s*\}\)/);
    }
    expect(editor).toMatch(/savedSkeletonFor\(null, rightClip\?\.videoUrl\)/);
  });

  it("B: the editor keeps the loop in the saved view and holds no loop of its own; the player repeats it", () => {
    expect(editor).toMatch(/setView\("left", ends\)/);
    expect(editor).toMatch(/reviewLoop\(events\)/);
    expect(editor).toMatch(/loopJump\(savedLoop/);
    // The loop used to be a piece of this screen's own state, which is why it was never saved.
    expect(editor).not.toMatch(/useState<\{\s*from:/);
    expect(player).toMatch(/reviewLoop\(events\)/);
    expect(player).toMatch(/loopJump\(loop, lastCueT\.current, l\.currentTime\)/);
    // Under a voice-over the speech is the clock; the loop stands down.
    expect(player).toMatch(/savedLoop && loopOn && !hasVoiceOver/);
  });

  it("C: the stopwatch and a cue go on the chosen clip, and nothing in the editor fixes a mark to the first clip", () => {
    expect(editor).toMatch(/stopwatchMark\(stopwatchIn, now, markSide,/);
    expect(editor).toMatch(/kind: "cue"[^\n]*\}, markSide\)/);
    expect(editor).not.toMatch(/\},\s*"left"\)/);
    expect(editor).not.toMatch(/side:\s*"left",/);
    expect(player).toMatch(/side: eventSide\(e\.side\)/);
  });

  it("D: the export paints both clips with the one function and the player hands it what is on screen", () => {
    expect(exporter.match(/paintReviewClip\(ctx!/g)).toHaveLength(2);
    expect(exporter).toMatch(/viewAt\(events, Infinity, "left"\)/);
    expect(exporter).toMatch(/viewAt\(events, Infinity, "right"\)/);
    // The raw picture is drawn in one place only: inside paintReviewClip.
    expect(exporter.match(/\.drawImage\(/g)).toHaveLength(1);
    expect(player).toMatch(/skeletons: \{\s*left: skeletonOn\.left \? skeletons\.left\.frames : null/);
  });
});
