// THE SINGLE EDITOR TOOLBAR, 2026-12-22. The decisions live in pure modules and are DRIVEN here:
// undo and redo, where a point is under flip, turn and zoom, picking and moving a mark, the
// measure's arithmetic, and the voice-over's clock. A scan over a decision can only see the
// words it is written with; these call it.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { amend, canRedo, canUndo, commit, HISTORY_LIMIT, redo, startHistory, undo } from "./review-history";
import {
  angleDegrees,
  clampPan,
  clipDistance,
  clipToDisplay,
  cmPerUnit,
  displayAspect,
  displayToClip,
  distanceToMark,
  formatLength,
  latestCalibration,
  measuredCm,
  movedPayload,
  nearestJointAngle,
  pickMark,
  typedLengthToCm,
  zoomAbout,
} from "./review-geometry";
import { inTimeOrder, logForNewRecording, stampFor, transportEvents } from "./review-recording";
import { PAINTED_KINDS } from "./review-draw";
import {
  DRAWING_KINDS,
  replaceableForTest,
  replayAudioTime,
  replayMode,
  replayVideoTime,
  reviewEventPayloadSchema,
  videoTimeForAudioTime,
  viewAt,
  visibleAt,
  visibleForReplay,
  withView,
  DEFAULT_REVIEW_VIEW,
  type ReviewEvent,
} from "@shared/video-review";

const line = (t: number, extra: Partial<ReviewEvent> = {}, clock?: "audio" | "video", videoT?: number): ReviewEvent => ({
  t,
  side: "left",
  ...extra,
  payload: { kind: "line", from: { x: 0.1, y: 0.1 }, to: { x: 0.3, y: 0.3 }, color: "#fff", ...(clock ? { clock } : {}), ...(videoT != null ? { videoT } : {}) },
});

describe("undo and redo", () => {
  it("steps back and forward through every change, and a new change ends redo", () => {
    let h = startHistory<string[]>([]);
    h = commit(h, ["a"]);
    h = commit(h, ["a", "b"]);
    expect(canUndo(h)).toBe(true);
    h = undo(h);
    expect(h.present).toEqual(["a"]);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toEqual(["a", "b"]);
    h = undo(undo(h));
    expect(h.present).toEqual([]);
    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    h = commit(h, ["c"]);
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);
  });

  it("brings every mark back after a clear", () => {
    let h = startHistory(["a", "b", "c"]);
    h = commit(h, []);
    expect(undo(h).present).toEqual(["a", "b", "c"]);
  });

  it("folds a gesture into one step and keeps a bounded number of steps", () => {
    let h = commit(startHistory(1), 2);
    h = amend(h, 3);
    h = amend(h, 4);
    expect(undo(h).present).toBe(1);
    let long = startHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) long = commit(long, i);
    expect(long.past.length).toBe(HISTORY_LIMIT);
  });
});

describe("where a point is under flip and turn", () => {
  const views = [0, 90, 180, 270].flatMap((rotate) => [false, true].map((flip) => ({ flip, rotate: rotate as 0 | 90 | 180 | 270 })));

  it.each(views)("round-trips at flip=$flip rotate=$rotate", (o) => {
    for (const p of [{ x: 0.2, y: 0.7 }, { x: 0, y: 0 }, { x: 1, y: 0.25 }]) {
      const back = displayToClip(clipToDisplay(p, o), o);
      expect(back.x).toBeCloseTo(p.x, 10);
      expect(back.y).toBeCloseTo(p.y, 10);
    }
  });

  it("turns the picture clockwise and flips it left to right", () => {
    // The clip's top-left corner goes to the top-right after a clockwise quarter turn.
    expect(clipToDisplay({ x: 0, y: 0 }, { flip: false, rotate: 90 })).toEqual({ x: 1, y: 0 });
    expect(clipToDisplay({ x: 0.2, y: 0.5 }, { flip: true, rotate: 0 })).toEqual({ x: 0.8, y: 0.5 });
    expect(displayAspect(9 / 16, { flip: false, rotate: 90 })).toBeCloseTo(16 / 9);
    expect(displayAspect(9 / 16, { flip: true, rotate: 180 })).toBeCloseTo(9 / 16);
  });

  it("keeps the point under the pointer still while zooming, and never shows past an edge", () => {
    const at = { x: 0.8, y: 0.3 };
    const before = { zoom: 1, panX: 0, panY: 0 };
    const after = zoomAbout(before, 2, at);
    // Content under the pointer before and after: f = 0.5 + pan + (c - 0.5) * zoom.
    const content = (v: typeof after, f: number, pan: number) => 0.5 + (f - 0.5 - pan) / v.zoom;
    expect(content(after, at.x, after.panX)).toBeCloseTo(content(before, at.x, before.panX), 10);
    expect(clampPan(5, 2)).toBe(0.5);
    expect(clampPan(-5, 1)).toBe(0);
    expect(zoomAbout(before, 99, at).zoom).toBe(8);
    expect(zoomAbout({ zoom: 2, panX: 0.4, panY: 0 }, 0.2, at)).toEqual({ zoom: 1, panX: 0, panY: 0 });
  });
});

describe("angles and lengths are taken in the clip's real proportions", () => {
  it("reads a right angle as 90 on a portrait clip, where raw normalised numbers would not", () => {
    const aspect = 9 / 16;
    const vertex = { x: 0.5, y: 0.5 };
    // Equal lengths on screen: 0.16 of the width is 0.09 of the height at 9:16.
    expect(angleDegrees(vertex, { x: 0.66, y: 0.5 }, { x: 0.5, y: 0.41 }, aspect)).toBeCloseTo(90, 6);
    expect(angleDegrees(vertex, { x: 0.66, y: 0.5 }, { x: 0.66, y: 0.5 + 0.16 * aspect }, aspect)).toBeCloseTo(45, 6);
    expect(angleDegrees(vertex, vertex, { x: 1, y: 1 }, aspect)).toBe(0);
  });

  it("measures against the scale the coach set", () => {
    const aspect = 9 / 16;
    // A 45 cm plate drawn across 0.2 of the picture's height.
    const scale = cmPerUnit({ from: { x: 0.5, y: 0.4 }, to: { x: 0.5, y: 0.6 }, cm: 45 }, aspect)!;
    expect(scale).toBeCloseTo(225, 6);
    // The same length drawn sideways covers more of the narrow width, and measures the same.
    expect(measuredCm({ x: 0.2, y: 0.5 }, { x: 0.2 + 0.2 / aspect, y: 0.5 }, scale, aspect)).toBeCloseTo(45, 6);
    expect(cmPerUnit({ from: { x: 0.5, y: 0.5 }, to: { x: 0.5, y: 0.5 }, cm: 45 }, aspect)).toBeNull();
    expect(clipDistance({ x: 0, y: 0 }, { x: 1, y: 0 }, aspect)).toBeCloseTo(aspect, 10);
  });

  it("shows a length in the reader's unit and reads what the coach typed", () => {
    expect(formatLength(45, "cm")).toBe("45.0 cm");
    expect(formatLength(45, "in")).toBe("17.7 in");
    expect(typedLengthToCm("17.7", "in")).toBeCloseTo(44.958, 3);
    expect(typedLengthToCm("45,5", "cm")).toBe(45.5);
    expect(typedLengthToCm("plate", "in")).toBeNull();
    expect(typedLengthToCm("0", "cm")).toBeNull();
    expect(typedLengthToCm("-3", "cm")).toBeNull();
  });

  it("reads the newest scale on the clip being measured, never the other clip's", () => {
    const cal = (side: "left" | "right", cm: number, t: number): ReviewEvent => ({
      t,
      side,
      payload: { kind: "calibration", from: { x: 0, y: 0 }, to: { x: 0, y: 0.5 }, cm, color: "#fff" },
    });
    const events = [cal("left", 45, 0), cal("right", 100, 1), cal("left", 60, 2)];
    expect(latestCalibration(events, "left")?.cm).toBe(60);
    expect(latestCalibration(events, "right")?.cm).toBe(100);
    expect(latestCalibration([], "left")).toBeNull();
  });
});

describe("picking and moving one mark", () => {
  const aspect = 9 / 16;
  const marks: ReviewEvent[] = [
    { t: 0, side: "left", payload: { kind: "line", from: { x: 0.1, y: 0.1 }, to: { x: 0.9, y: 0.1 }, color: "#fff" } },
    { t: 0, side: "left", payload: { kind: "circle", center: { x: 0.5, y: 0.5 }, radius: 0.2, color: "#fff" } },
    { t: 0, side: "left", payload: { kind: "box", from: { x: 0.1, y: 0.7 }, to: { x: 0.4, y: 0.9 }, color: "#fff" } },
  ];

  it("picks the mark under the pointer and nothing when there is none", () => {
    expect(pickMark(marks, { x: 0.5, y: 0.105 }, aspect)).toBe(0);
    expect(pickMark(marks, { x: 0.5, y: 0.5 }, aspect)).toBe(1);
    expect(pickMark(marks, { x: 0.1, y: 0.8 }, aspect)).toBe(2);
    expect(pickMark(marks, { x: 0.95, y: 0.95 }, aspect)).toBe(-1);
    // Inside a box is not on it: the box's edges are the mark.
    expect(pickMark(marks, { x: 0.25, y: 0.8 }, aspect)).toBe(-1);
  });

  it("takes the later mark when two are equally close, since it is painted on top", () => {
    expect(pickMark([marks[0], { ...marks[0] }], { x: 0.5, y: 0.1 }, aspect)).toBe(1);
  });

  it("reaches further for a finger than for a mouse", () => {
    const near = { x: 0.5, y: 0.135 };
    expect(pickMark(marks, near, aspect, 0.02)).toBe(-1);
    expect(pickMark(marks, near, aspect, 0.045)).toBe(0);
  });

  it("moves every point of a mark by the same amount, and leaves the others' data alone", () => {
    const moved = movedPayload(marks[0].payload, 0.05, -0.02);
    expect(moved).toMatchObject({ from: { x: 0.15000000000000002, y: 0.08 }, to: { x: 0.9500000000000001, y: 0.08 } });
    expect(marks[0].payload).toMatchObject({ from: { x: 0.1, y: 0.1 } });
    const stroke = movedPayload({ kind: "stroke", points: [{ x: 0, y: 0 }, { x: 0.1, y: 0.1 }], color: "#fff" }, 0.1, 0.1);
    expect(stroke).toMatchObject({ points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }] });
    const guide = movedPayload({ kind: "guide", orientation: "vertical", at: 0.5, joint: null, color: "#fff" }, 0.1, 0.3);
    expect(guide).toMatchObject({ at: 0.6 });
    // A line that follows a joint has no place of its own to move.
    const following = { kind: "guide" as const, orientation: "vertical" as const, at: 0.5, joint: 23, color: "#fff" };
    expect(movedPayload(following, 0.1, 0.1)).toBe(following);
    expect(distanceToMark(following, { x: 0.5, y: 0.5 }, aspect)).toBe(Infinity);
    expect(distanceToMark({ kind: "pause" }, { x: 0.5, y: 0.5 }, aspect)).toBe(Infinity);
  });

  it("finds the joint an angle should follow from a tap near it", () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 1 }));
    landmarks[25] = { x: 0.5, y: 0.7, visibility: 1 };
    expect(nearestJointAngle(landmarks, { x: 0.51, y: 0.71 }, aspect)?.joints).toEqual([23, 25, 27]);
    expect(nearestJointAngle(landmarks, { x: 0.9, y: 0.2 }, aspect)).toBeNull();
    landmarks[25].visibility = 0.1;
    expect(nearestJointAngle(landmarks, { x: 0.5, y: 0.7 }, aspect)).toBeNull();
    expect(nearestJointAngle(null, { x: 0.5, y: 0.7 }, aspect)).toBeNull();
  });
});

describe("the voice-over's clock", () => {
  it("BUG, reproduced: a mark made 20 s into talking over a clip at quarter speed belongs at 5 s of video, and the old replay showed it at 20 s", () => {
    // What the old editor saved: the mark's t is the seconds into the SPEECH, and nothing says so.
    const oldLog: ReviewEvent[] = [{ t: 0, side: "left", payload: { kind: "speed", rate: 0.25 } }, line(20)];
    const videoAtTheMark = videoTimeForAudioTime(oldLog, 20);
    expect(videoAtTheMark).toBeCloseTo(5, 6);
    // The old player drew by video time alone: at the frame the coach drew on, nothing shows.
    expect(visibleAt(oldLog, videoAtTheMark, "left")).toHaveLength(0);
  });

  it("FIXED: a stated mark shows at the moment in the speech it was made, on the frame it was made on", () => {
    const log = inTimeOrder([
      ...transportEvents({ action: "play", rate: 0.25 }, 0, 0),
      { ...line(0), ...stampFor(true, 20, 5), payload: { ...line(0).payload, clock: "audio" as const, videoT: 5 } },
    ]);
    expect(replayMode(log)).toBe("clocked");
    const videoT = replayVideoTime(log, 20);
    expect(videoT).toBeCloseTo(5, 6);
    expect(visibleForReplay(log, { videoT, audioT: 20 }, "left")).toHaveLength(1);
    expect(visibleForReplay(log, { videoT: replayVideoTime(log, 19), audioT: 19 }, "left")).toHaveLength(0);
  });

  it("only what was done while talking moves the picture under the speech; a video-clock mark is shown by video time", () => {
    // A video-clock mark at 30 s of video, a jump stated on the VIDEO's clock (nothing writes
    // one today; the filter is what would keep it out), then a recording that starts at 2 s.
    const log = inTimeOrder([
      line(30, {}, "video"),
      { t: 1, side: "both" as const, payload: { kind: "scrub" as const, to: 50, clock: "video" as const } },
      ...transportEvents({ action: "play", rate: 1 }, 0, 2),
    ]);
    expect(replayVideoTime(log, 4, 2)).toBeCloseTo(6, 6);
    // And it still shows by video time, whatever the speech is doing.
    expect(visibleForReplay(log, { videoT: 30.5, audioT: 4 }, "left")).toHaveLength(1);
    expect(visibleForReplay(log, { videoT: 6, audioT: 30.5 }, "left")).toHaveLength(0);
  });

  it("BUG, reproduced and FIXED: a pause while talking holds the picture still on replay", () => {
    // The coach talks for 3 s, pauses the clip for 10 s to draw, then plays on.
    const unlogged: ReviewEvent[] = [];
    expect(videoTimeForAudioTime(unlogged, 13)).toBeCloseTo(13, 6); // the old log: the clip ran on
    const logged = inTimeOrder([
      ...transportEvents({ action: "play", rate: 1 }, 0, 0),
      ...transportEvents({ action: "pause" }, 3, 3),
      ...transportEvents({ action: "play", rate: 1 }, 13, 3),
    ]);
    expect(replayVideoTime(logged, 8)).toBeCloseTo(3, 6);
    expect(replayVideoTime(logged, 13)).toBeCloseTo(3, 6);
    expect(replayVideoTime(logged, 15)).toBeCloseTo(5, 6);
    // Dragging the reader's scrub bar to 4 s of video puts the speech after the pause.
    expect(replayAudioTime(logged, 4)).toBeCloseTo(14, 6);
  });

  it("logs a jump and a speed change, and a speed picked while paused waits for play", () => {
    const jump = transportEvents({ action: "seek", to: 12 }, 5, 7);
    expect(jump).toHaveLength(1);
    expect(jump[0]).toMatchObject({ t: 5, payload: { kind: "scrub", to: 12, clock: "audio", videoT: 7 } });
    expect(replayVideoTime(inTimeOrder([...transportEvents({ action: "play", rate: 1 }, 0, 0), ...jump]), 6)).toBeCloseTo(13, 6);
    expect(transportEvents({ action: "speed", rate: 0.5, playing: false }, 1, 1)).toEqual([]);
    expect(transportEvents({ action: "speed", rate: 0.5, playing: true }, 1, 1)[0].payload).toMatchObject({ kind: "speed", rate: 0.5 });
    // A pause is a speed of zero AND a boundary, so a mark that "stays on" ends at it.
    expect(transportEvents({ action: "pause" }, 3, 3).map((e) => e.payload.kind)).toEqual(["speed", "pause"]);
  });

  it("shows the coach's marks at the frame they were drawn on when the recording is not playing or is lost", () => {
    const spoken: ReviewEvent = { t: 20, side: "left", holdSeconds: 3, payload: { ...line(0).payload, clock: "audio", videoT: 5 } };
    expect(visibleForReplay([spoken], { videoT: 5.5, audioT: null }, "left")).toHaveLength(1);
    expect(visibleForReplay([spoken], { videoT: 20, audioT: null }, "left")).toHaveLength(0);
  });

  it("OLD REVIEWS REPLAY AS THEY ALWAYS DID: no stated clock means one list, by video time", () => {
    const old: ReviewEvent[] = [line(2), { t: 4, side: "left", payload: { kind: "scrub", to: 9 } }, line(6, { holdSeconds: 2 })];
    expect(replayMode(old)).toBe("legacy");
    for (const t of [0, 2, 3.9, 4, 6, 8, 8.1]) {
      expect(visibleForReplay(old, { videoT: t, audioT: 1 }, "left")).toEqual(visibleAt(old, t, "left"));
      expect(replayVideoTime(old, t, 1)).toBe(videoTimeForAudioTime(old, t, 1));
    }
  });

  it("a new recording drops what belonged to the old speech and keeps the rest, stated as video time", () => {
    const log = [line(1), line(2, {}, "video"), line(3, {}, "audio", 9), ...transportEvents({ action: "pause" }, 4, 4)];
    const next = logForNewRecording(log);
    expect(next).toHaveLength(2);
    expect(next.every((e) => e.payload.clock === "video")).toBe(true);
    expect(next.map((e) => e.t)).toEqual([1, 2]);
  });

  it("stamps a mark on the speech's clock only while recording", () => {
    expect(stampFor(false, 99, 4)).toEqual({ t: 4, clock: "video" });
    expect(stampFor(true, 12, 4)).toEqual({ t: 12, clock: "audio", videoT: 4 });
  });
});

describe("the saved format", () => {
  it("keeps every new field through the save: the schema declares each one", () => {
    const payloads = [
      { kind: "calibration", from: { x: 0, y: 0 }, to: { x: 0, y: 0.2 }, cm: 45, color: "#fff", clock: "video" },
      { kind: "measure", from: { x: 0, y: 0 }, to: { x: 0, y: 0.2 }, cm: 45, color: "#fff", clock: "audio", videoT: 3 },
      { kind: "stopwatch", seconds: 0.84, color: "#fff", clock: "video" },
      { kind: "view", zoom: 2, panX: 0.1, panY: -0.2, flip: true, rotate: 90, grid: "fine", skeleton: true, clock: "video" },
      { kind: "trackedAngle", joints: [23, 25, 27], color: "#fff", clock: "video" },
      { kind: "angle", vertex: { x: 0, y: 0 }, a: { x: 1, y: 0 }, b: { x: 0, y: 1 }, degrees: 90, color: "#fff", clock: "video" },
      { kind: "guide", orientation: "vertical", at: 0.5, joint: 23, color: "#fff", clock: "video" },
    ];
    for (const payload of payloads) expect(reviewEventPayloadSchema.parse(payload)).toEqual(payload);
    // An old payload with no clock still parses, and gains nothing.
    const old = { kind: "line", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, color: "#fff" };
    expect(reviewEventPayloadSchema.parse(old)).toEqual(old);
    expect(reviewEventPayloadSchema.safeParse({ kind: "view", zoom: 0.5, panX: 0, panY: 0, flip: false, rotate: 45, grid: "off" }).success).toBe(false);
  });

  it("paints every kind that draws, the new ones included", () => {
    const componentPainted = ["barPath"];
    expect(DRAWING_KINDS.filter((k) => !PAINTED_KINDS.includes(k as never) && !componentPainted.includes(k))).toEqual([]);
    expect(replaceableForTest).toBe(true);
  });

  it("holds one view a side, replaced on change, and a view is never a mark on screen", () => {
    const a = withView([line(1)], "left", { ...DEFAULT_REVIEW_VIEW, zoom: 2 });
    const b = withView(a, "left", { ...DEFAULT_REVIEW_VIEW, flip: true });
    const c = withView(b, "right", { ...DEFAULT_REVIEW_VIEW, rotate: 90 });
    expect(c.filter((e) => e.payload.kind === "view")).toHaveLength(2);
    expect(viewAt(c, Infinity, "left")).toMatchObject({ zoom: 1, flip: true, rotate: 0 });
    expect(viewAt(c, Infinity, "right")).toMatchObject({ rotate: 90, flip: false });
    expect(viewAt([], 0, "left")).toEqual(DEFAULT_REVIEW_VIEW);
    expect(visibleAt(c, 5)).toHaveLength(1);
    // A review saved before clocks were stated, still on its old voice-over, stays unstated.
    expect(replayMode(withView([line(1)], "left", DEFAULT_REVIEW_VIEW, false))).toBe("legacy");
  });
});

describe("the editor and the player", () => {
  const strip = (src: string) =>
    src
      .split("\n")
      .map((l) => (/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(l) ? "" : l))
      .join("\n");
  const read = (f: string) => strip(readFileSync(join(__dirname, "..", "components", f), "utf8"));
  const editor = read("video-review-editor.tsx");
  const player = read("video-review-player.tsx");

  it("both mount the one stage and replay by the one rule", () => {
    for (const src of [editor, player]) {
      expect(src).toMatch(/<ReviewStage\b/);
      expect(src).toMatch(/visibleForReplay\(/);
      expect(src).not.toMatch(/\bvisibleAt\(/);
    }
    expect(player).toMatch(/replayVideoTime\(/);
    expect(player).toMatch(/replayAudioTime\(/);
  });

  it("the editor draws on either clip and never fixes the side", () => {
    expect(editor).not.toMatch(/side:\s*"left",\s*payload/);
    expect(editor).toMatch(/onPointerDown\(side, e\)/);
  });

  it("the editor logs what the coach does to the clip while recording", () => {
    for (const action of ["play", "pause", "seek", "speed"]) {
      expect(editor).toMatch(new RegExp(`logTransport\\(\\{ action: "${action}"`));
    }
    expect(editor).toMatch(/logForNewRecording\(events\)/);
  });

  it("the pose reader stays out of the first paint", () => {
    const hook = strip(readFileSync(join(__dirname, "use-clip-skeleton.ts"), "utf8"));
    expect(hook).toMatch(/await import\("@\/lib\/video-pose-analysis"\)/);
    expect(hook).not.toMatch(/^import .*video-pose-analysis/m);
    for (const src of [editor, player]) expect(src).not.toMatch(/from "@\/lib\/video-pose-analysis"/);
  });

  it("says a typed-scale length is the maker's own measurement, on the screen that makes it and the one that shows it", () => {
    expect(editor).toMatch(/your own measurement/);
    expect(player).toMatch(/not a Forge camera measurement/);
  });
});
