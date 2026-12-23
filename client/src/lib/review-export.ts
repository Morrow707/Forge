import { drawEvents, drawGrid, type Box } from "@/lib/review-draw";
import { clipToDisplay } from "@/lib/review-geometry";
import { drawSkeleton, nearestSkeletonFrame } from "@/lib/skeleton-draw";
import type { PoseFrame } from "@/lib/pose-tracking";
import {
  audioClockEvents,
  replayMode,
  replayVideoTime,
  speedAt,
  viewAt,
  visibleForReplay,
  type ReviewEvent,
  type ReviewView,
} from "@shared/video-review";

/**
 * Longest review that may be exported. The render runs in REAL TIME -- a three-minute review
 * takes three minutes with the phone awake and the tab in front -- so this is a limit on how
 * long somebody can be asked to wait, not on file size.
 */
export const MAX_EXPORT_SECONDS = 180;

/** What the caller must have on screen already: the videos are played, not re-decoded. */
export type ExportSources = {
  left: HTMLVideoElement;
  right?: HTMLVideoElement | null;
  /** The recorded voice-over, when there is one. Mixed into the output. */
  audio?: HTMLAudioElement | null;
  events: ReviewEvent[];
  /** Right-side time from left-side time, the review's own sync (see rightTimeForLeftTime). */
  rightTimeFor?: (leftT: number) => number;
  /** Where the clip was when the voice-over began. */
  voiceOverStartAt?: number | null;
  /** The skeleton for each clip, ONLY when it is being shown: the export draws what is on screen. */
  skeletons?: { left?: PoseFrame[] | null; right?: PoseFrame[] | null };
  /** The reader's unit for a measured length, as the player labels it. */
  unit?: "in" | "cm";
  width?: number;
  height?: number;
};

export type Rect = { x: number; y: number; width: number; height: number };

/** The size of a clip AS SHOWN: a quarter turn swaps its width and height. */
export function shownSize(clipWidth: number, clipHeight: number, view: Pick<ReviewView, "rotate">) {
  return view.rotate === 90 || view.rotate === 270 ? { width: clipHeight, height: clipWidth } : { width: clipWidth, height: clipHeight };
}

/** How much bigger than a phone screen the export is: fixed-width lines (the grid, the skeleton)
 * are drawn that much heavier so they read the same in the file as they did on screen. */
const SCREEN_EDGE = 400;

/**
 * ONE CLIP AS THE STAGE SHOWS IT, PAINTED INTO AN EXPORT (2026-12-23). The export drew the raw
 * picture with the marks on top and nothing else, so a clip the coach had flipped, turned or
 * zoomed came out unflipped, unturned and whole, with its marks in the wrong places, and with no
 * grid and no skeleton. This is review-stage.tsx's layout in canvas calls, in the same order:
 * the frame clips; zoom and pan move everything inside it; the picture is flipped then turned;
 * and the grid, skeleton and marks are drawn over it in the shown picture's own box.
 *
 * `frame` is where the SHOWN picture sits on the export canvas (its shape is the turned clip's).
 */
export function paintReviewClip(
  ctx: CanvasRenderingContext2D,
  picture: CanvasImageSource,
  frame: Rect,
  view: ReviewView,
  over: { events: ReviewEvent[]; skeleton?: PoseFrame | null; unit?: "in" | "cm" },
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(frame.x, frame.y, frame.width, frame.height);
  ctx.clip();
  // CSS on the stage: translate(pan) scale(zoom) about the centre.
  ctx.translate(frame.x + frame.width * HALF + view.panX * frame.width, frame.y + frame.height * HALF + view.panY * frame.height);
  ctx.scale(view.zoom, view.zoom);

  // The picture: rotate(turn) scaleX(flip), which flips first and turns second.
  const clip = shownSize(frame.width, frame.height, view);
  ctx.save();
  ctx.rotate((view.rotate * Math.PI) / 180);
  if (view.flip) ctx.scale(-1, 1);
  ctx.drawImage(picture, -clip.width * HALF, -clip.height * HALF, clip.width, clip.height);
  ctx.restore();

  // Everything drawn over it, in the shown picture's box with its corner at the origin.
  ctx.translate(-frame.width * HALF, -frame.height * HALF);
  const box: Box = { width: frame.width, height: frame.height, flip: view.flip, rotate: view.rotate, unit: over.unit };
  const k = Math.max(1, Math.min(frame.width, frame.height) / SCREEN_EDGE);
  ctx.save();
  ctx.scale(k, k);
  const onScreen = { width: frame.width / k, height: frame.height / k };
  drawGrid(ctx, onScreen, view.grid);
  if (over.skeleton) {
    drawSkeleton(ctx, over.skeleton.landmarks, onScreen.width, onScreen.height, {
      transform: (x, y) => {
        const d = clipToDisplay({ x, y }, view);
        return { x: d.x * onScreen.width, y: d.y * onScreen.height };
      },
    });
  }
  ctx.restore();
  // The skeleton frame is what a plumb or floor line pinned to a joint follows, and what a joint
  // angle is read from; both were dropped from an export before.
  drawEvents(ctx, over.events, box, over.skeleton ?? null);
  ctx.restore();
}

/**
 * The media type the platform will actually produce.
 *
 * iOS Safari gives mp4 and refuses webm; Chrome is the other way round. Asking for the wrong
 * one does not error -- MediaRecorder silently falls back to its default and the caller ends up
 * uploading a file whose extension lies about its contents, which is exactly the kind of bug
 * that only shows up on somebody else's phone.
 */
export function pickExportMimeType(): string | null {
  const candidates = [
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  if (typeof MediaRecorder === "undefined") return null;
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

export type ExportProgress = { seconds: number; total: number };

/**
 * BURN A REVIEW INTO A REAL VIDEO FILE (Phase 5 of docs/video-review-plan.md).
 *
 * Plays the review through a canvas and records the canvas. It is deliberately a REPLAY rather
 * than a re-render: the same drawEvents and the same visibleAt the player uses, driven by the
 * same clock, so an export cannot drift from what the coach watched when they saved it. A
 * second renderer that "produces the same thing" is a second renderer to keep in step, and it
 * would not stay in step.
 *
 * Real time is not an implementation detail either. captureStream records what a canvas
 * actually painted, and the videos decode at their own pace; running the clock faster produces
 * dropped frames rather than a faster export.
 */
export async function renderReviewToBlob(
  sources: ExportSources,
  onProgress?: (p: ExportProgress) => void,
): Promise<{ blob: Blob; mimeType: string }> {
  const mimeType = pickExportMimeType();
  if (!mimeType) throw new Error("This device can't record video from a canvas.");

  const { left, right, audio, events } = sources;
  const total = Math.min(left.duration || 0, MAX_EXPORT_SECONDS);
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error("This clip hasn't loaded yet — give it a moment and try again.");
  }

  // How each clip is looked at, exactly as the player reads it.
  const views = { left: viewAt(events, Infinity, "left"), right: viewAt(events, Infinity, "right") };
  // Each clip gets a panel the shape of the FIRST clip as shown (a quarter turn swaps its sides).
  const panel = shownSize(sources.width ?? (left.videoWidth || 720), sources.height ?? (left.videoHeight || 1280), views.left);
  const width = panel.width;
  const height = panel.height;
  const canvas = document.createElement("canvas");
  // Two clips sit side by side, one fills the frame.
  canvas.width = right ? width * 2 : width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This device can't render the export.");

  const stream = canvas.captureStream(EXPORT_FRAME_RATE);
  // The voice-over is the review as much as the drawings are; an export without it would be
  // a silent film of somebody explaining something.
  const graph = audio ? audioGraphFor(audio) : null;
  const recordedAudio = graph ? graph.context.createMediaStreamDestination() : null;
  if (graph && recordedAudio) {
    graph.source.connect(recordedAudio);
    for (const track of recordedAudio.stream.getAudioTracks()) stream.addTrack(track);
  }

  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const rightTimeFor = sources.rightTimeFor ?? ((t: number) => t);
  // A voice-over in a review that states its clocks (2026-12-22) is the master here as it is in
  // the player: the picture is held, slowed and moved wherever the coach had it at that point in
  // the speech, and the export runs for as long as the speech does.
  const followsSpeech = !!audio && replayMode(events) === "clocked";
  const speechStartAt = sources.voiceOverStartAt ?? 0;
  const speechNow = () => (audio ? audio.currentTime : null);
  let raf = 0;
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  function paint() {
    if (followsSpeech && audio && !audio.paused) {
      const want = replayVideoTime(events, audio.currentTime, speechStartAt);
      const rate = speedAt(audioClockEvents(events), audio.currentTime);
      if (rate === 0) {
        if (!left.paused) left.pause();
        right?.pause();
      } else {
        if (left.playbackRate !== rate) left.playbackRate = rate;
        if (left.paused && !left.ended) void left.play().catch(() => {});
        if (right) {
          if (right.playbackRate !== rate) right.playbackRate = rate;
          if (right.paused && !right.ended) void right.play().catch(() => {});
        }
      }
      if (Math.abs(left.currentTime - want) > 0.08) {
        left.currentTime = want;
        if (right) right.currentTime = rightTimeFor(want);
      }
    }
    const t = left.currentTime;
    ctx!.clearRect(0, 0, canvas.width, canvas.height);
    const now = { videoT: t, audioT: speechNow() };
    paintReviewClip(ctx!, left, { x: 0, y: 0, width, height }, views.left, {
      events: visibleForReplay(events, now, "left"),
      skeleton: nearestSkeletonFrame(sources.skeletons?.left, t),
      unit: sources.unit,
    });
    if (right) {
      // The second clip keeps its own shape, as shown, inside its half. Drawn to the first clip's
      // width and height it was stretched whenever the two were filmed in different shapes, and
      // every drawing on it with it.
      const shown = shownSize(right.videoWidth || width, right.videoHeight || height, views.right);
      const fit = containedIn(shown.width, shown.height, width, height);
      paintReviewClip(ctx!, right, { x: width + fit.x, y: fit.y, width: fit.width, height: fit.height }, views.right, {
        events: visibleForReplay(events, now, "right"),
        skeleton: nearestSkeletonFrame(sources.skeletons?.right, rightTimeFor(t)),
        unit: sources.unit,
      });
    }
    onProgress?.({ seconds: t, total });
    raf = requestAnimationFrame(paint);
  }

  left.currentTime = followsSpeech ? speechStartAt : 0;
  if (right) right.currentTime = rightTimeFor(left.currentTime);
  if (audio) audio.currentTime = 0;
  left.playbackRate = (followsSpeech ? speedAt(audioClockEvents(events), 0) : speedAt(events, 0)) || 1;
  if (right) right.playbackRate = left.playbackRate;

  const finish = async () => {
    cancelAnimationFrame(raf);
    left.pause();
    right?.pause();
    audio?.pause();
    if (graph && recordedAudio) graph.source.disconnect(recordedAudio);
    if (recorder.state !== "inactive") {
      recorder.stop();
      await stopped;
    }
  };

  try {
    recorder.start();
    raf = requestAnimationFrame(paint);
    await Promise.all([
      left.play(),
      right ? right.play() : Promise.resolve(),
      audio ? audio.play() : Promise.resolve(),
    ]);

    // IT ENDS, ONE WAY OR THE OTHER. The wait used to watch only for the clip reaching its end,
    // so a clip that stopped (the screen locked, the app left, a decode that stalled) left the
    // button on "Rendering…" for good. A clip that has not moved for a while is started once
    // more, and if it still does not move the export stops and says so.
    await new Promise<void>((resolve, reject) => {
      // What "still moving" means: the speech when it is the master (a clip the coach held
      // still is not a stall), the clip otherwise.
      const clock = () => (followsSpeech && audio ? audio.currentTime : left.currentTime);
      let lastTime = clock();
      let stillFor = 0;
      let restarted = false;
      const check = () => {
        if (followsSpeech && audio ? audio.ended || audio.currentTime >= MAX_EXPORT_SECONDS : left.ended || left.currentTime >= total) return resolve();
        if (clock() > lastTime) {
          lastTime = clock();
          stillFor = 0;
        } else {
          stillFor += EXPORT_POLL_MS;
        }
        if (stillFor >= EXPORT_STALL_MS) {
          if (restarted) {
            return reject(new Error("The export stopped because the video stopped playing. Keep this screen open and try again."));
          }
          restarted = true;
          stillFor = 0;
          void left.play().catch(() => {});
          void right?.play().catch(() => {});
          void audio?.play().catch(() => {});
        }
        window.setTimeout(check, EXPORT_POLL_MS);
      };
      check();
    });
  } catch (err) {
    await finish();
    throw err;
  }

  await finish();
  return { blob: new Blob(chunks, { type: mimeType }), mimeType };
}

const EXPORT_FRAME_RATE = 30;
const EXPORT_POLL_MS = 100;
/** How long the clip may sit still before the export restarts it, and then gives up. */
const EXPORT_STALL_MS = 4000;
const HALF = 0.5;

/** Where a picture of one shape sits, whole and centred, inside a frame of another. */
export function containedIn(sourceWidth: number, sourceHeight: number, frameWidth: number, frameHeight: number) {
  const scale = Math.min(frameWidth / sourceWidth, frameHeight / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return { x: (frameWidth - width) * HALF, y: (frameHeight - height) * HALF, width, height };
}

type AudioGraph = { context: AudioContext; source: MediaElementAudioSourceNode };
const audioGraphs = new WeakMap<HTMLAudioElement, AudioGraph>();

/**
 * An audio element can be wired into the audio system ONCE. A second export of the same review
 * made a second wiring, the browser threw, and the export failed before it started. The wiring is
 * kept per element and reused; each export adds and removes only its own recording branch.
 */
function audioGraphFor(audio: HTMLAudioElement): AudioGraph | null {
  const kept = audioGraphs.get(audio);
  if (kept) {
    void kept.context.resume().catch(() => {});
    return kept;
  }
  const AudioCtor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  const context = new AudioCtor();
  const source = context.createMediaElementSource(audio);
  source.connect(context.destination);
  const graph = { context, source };
  audioGraphs.set(audio, graph);
  return graph;
}

/** The file name an export is offered under. mp4 or webm, matching what was actually recorded
 * -- an extension that lies about the contents is the bug this exists to avoid. */
export function exportFileName(title: string, mimeType: string): string {
  const ext = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
  const slug = title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "review"}.${ext}`;
}
