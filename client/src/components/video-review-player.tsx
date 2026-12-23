import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Play, Pause, SkipBack, ChevronLeft, ChevronRight, PersonStanding, Loader2, Repeat } from "lucide-react";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { ReadFailed } from "@/components/read-failed";
import { useQuery } from "@tanstack/react-query";
import { getJson, resolveApiUrl } from "@/lib/queryClient";
import { drawEvents, drawGrid, type Box } from "@/lib/review-draw";
import { ReviewStage, stageContext } from "@/components/review-stage";
import { savedSkeletonUrls, useClipSkeleton } from "@/lib/use-clip-skeleton";
import { clipToDisplay } from "@/lib/review-geometry";
import { savedRightRate, savedRightTime, stepFrame, stepFrames } from "@/lib/video-sync";
import { SpeedControl, FrameWheel } from "@/components/playback-controls";
import { useAuth } from "@/hooks/use-auth";
import { ExportReviewButton } from "@/components/export-review-button";
import { drawSkeleton, nearestSkeletonFrame } from "@/lib/skeleton-draw";
import {
  audioClockEvents,
  audioCuesCrossed,
  eventSide,
  loopJump,
  replayAudioTime,
  replayMode,
  replayVideoTime,
  reviewLoop,
  speedAt,
  viewAt,
  visibleForReplay,
  type ReviewEvent,
} from "@shared/video-review";
import type { PoseFrame } from "@/lib/pose-tracking";
import { cn } from "@/lib/utils";

import { useT } from "@/i18n";
import { useStageLayout, useVideoLandscape } from "@/lib/video-landscape";
import { STAGE_DIALOG_CLASS, StageCell, StageToolsButton, VideoStageChrome } from "@/components/video-stage-chrome";
/**
 * A saved review, played back.
 *
 * READ-ONLY, AND THAT IS THE POINT. The athlete and their guardian see exactly what the coach
 * left them -- the clip, the drawings, at the moments they were made -- and cannot alter it.
 * The coach's editor is a different component that writes the same event log this one reads.
 *
 * PLAYBACK IS RE-RENDERING, NOT A VIDEO. The event log is replayed against the video's own
 * currentTime: visibleAt says which marks belong on screen at this instant, review-draw paints
 * them. Nothing was ever burned into a file, which is why a review is kilobytes and why
 * scrubbing backwards works at all.
 *
 * The right clip, when there is one, is driven through the same sync offset the compare tool
 * used -- so a review made side-by-side replays side-by-side, in step.
 */

type ReviewClip = {
  videoUrl: string;
  source: "set" | "skill" | "reference" | "upload";
  label: string;
  setId?: number | null;
};

type SavedOverlay = { opacity: number; mirror: boolean; scale: number; dx: number; dy: number };
/** Opacity is saved as a share from 0 to 1 (the compare tool's slider runs 0 to 100). */
const DEFAULT_SAVED_OVERLAY: SavedOverlay = { opacity: 0.5, mirror: false, scale: 1, dx: 0, dy: 0 };
const PERCENT = 100;

/** The second clip's place over the first, in CSS: the same numbers the compare tool draws with. */
export function overlayStyle(saved: Partial<SavedOverlay> | null | undefined): CSSProperties {
  const o = { ...DEFAULT_SAVED_OVERLAY, ...(saved ?? {}) };
  return {
    opacity: o.opacity,
    transform: `translate(${o.dx * PERCENT}%, ${o.dy * PERCENT}%) scale(${o.mirror ? -o.scale : o.scale}, ${o.scale})`,
  };
}

type SavedReview = {
  id: number;
  title: string;
  leftClip: ReviewClip;
  rightClip: ReviewClip | null;
  syncL: number;
  syncR: number;
  syncPoints?: { l: number; r: number }[] | null;
  mode: "split" | "overlay";
  /** Opacity, mirror, size and nudge of the second clip, as the compare tool saved them. */
  overlaySettings?: Partial<SavedOverlay> | null;
  voiceOverUrl: string | null;
  voiceOverStartAt: number | null;
  purgedAt: string | null;
  /** Who the review is about; null for two reference clips. Read here only to tell the export
   * confirmation whether it is somebody's footage. */
  athleteId: number | null;
  events: { t: number; kind: string; payload: unknown; side: string; holdSeconds: number | null }[];
};

export function VideoReviewPlayerDialog({
  open,
  onOpenChange,
  /** Where to fetch it from -- the athlete, guardian and coach routes all return the same shape. */
  fetchUrl,
  canExport = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fetchUrl: string;
  /** Draw the burn-in export control (Phase 5). Coach-side, on their own reviews. */
  canExport?: boolean;
}) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useQuery<SavedReview>({
    queryKey: [fetchUrl],
    queryFn: () => getJson(fetchUrl),
    enabled: open,
  });
  // The iPhone and iPad app turns sideways while a review is watched. On the stage the clip
  // fills the screen and the controls are laid over it (video-stage-chrome.tsx).
  useVideoLandscape(open);
  const stage = useStageLayout();

  if (stage && data && !isError) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent hideClose aria-describedby={undefined} className={STAGE_DIALOG_CLASS} data-testid="review-player-stage">
          <DialogTitle className="sr-only">{data.title}</DialogTitle>
          <ReviewPlayback review={data} canExport={canExport} stage onClose={() => onOpenChange(false)} />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{data?.title ?? t("Review")}</DialogTitle>
        </DialogHeader>
        {/* isError BEFORE the spinner and before the player, per CLAUDE.md: a failed read is
            never rendered as "there is nothing here", and an editor never opens on one. */}
        {isError ? (
          <ReadFailed what={t("this review")} onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <div className="h-64 w-full animate-pulse rounded-lg bg-surface" />
        ) : (
          <ReviewPlayback review={data} canExport={canExport} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReviewPlayback({
  review,
  /** Only a coach reading their OWN review gets an export button. Exporting is publishing, and
   * the server refuses anybody else -- this just stops drawing a button that always fails. */
  canExport = false,
  stage = false,
  onClose,
}: {
  review: SavedReview;
  canExport?: boolean;
  /** The clip fills the screen and the controls are laid over it. */
  stage?: boolean;
  onClose?: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const unit: "in" | "cm" = user?.preferredWeightUnit === "kg" ? "cm" : "in";
  const leftRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** Where the cue clock was last frame. Seeded to the start, so a cue at t=0 fires when
   * playback first moves past it rather than on the first paint of a paused review. */
  const lastCueT = useRef(0);
  const hasVoiceOver = !!review.voiceOverUrl;
  const overlaid = review.mode === "overlay" && !!review.rightClip;
  const rightRef = useRef<HTMLVideoElement | null>(null);
  const leftCanvas = useRef<HTMLCanvasElement | null>(null);
  const rightCanvas = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  // The reader's own speed, when there is no voice-over to set it. With one, the speech is the
  // clock and the clip runs at whatever speed the coach had it.
  const [speed, setSpeed] = useState(1);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);

  const events: ReviewEvent[] = useMemo(
    () =>
      review.events.map((e) => ({
        t: e.t,
        // A row with no clip named is on the first clip, as every stopwatch and cue was before
        // either could be put on the second.
        side: eventSide(e.side),
        holdSeconds: e.holdSeconds,
        payload: e.payload as ReviewEvent["payload"],
      })),
    [review.events],
  );
  const clocked = useMemo(() => replayMode(events) === "clocked", [events]);
  const views = useMemo(
    () => ({ left: viewAt(events, Infinity, "left"), right: viewAt(events, Infinity, "right") }),
    [events],
  );

  // THE LOOP THE MAKER LEFT ON (2026-12-23) repeats here too, and the reader can turn it off.
  // Under a voice-over the speech is the clock and plays straight through, so nothing loops.
  const savedLoop = useMemo(() => reviewLoop(events), [events]);
  const [loopOn, setLoopOn] = useState(true);
  const loop = savedLoop && loopOn && !hasVoiceOver ? savedLoop : null;

  // THE SKELETON, ON ANY CLIP (2026-12-22). The saved one first; with none, the clip is read on
  // this device when the coach left the skeleton on or the reader turns it on. A reader can
  // always turn it off.
  const [skeletonChoice, setSkeletonChoice] = useState<boolean | null>(null);
  const skeletonOn = { left: skeletonChoice ?? !!views.left.skeleton, right: skeletonChoice ?? !!views.right.skeleton };
  const savedSkeletonFor = (setId: number | null | undefined, videoUrl: string | null | undefined) =>
    savedSkeletonUrls({ setId, athleteId: review.athleteId, viewerId: user?.id, viewerIsCoach: user?.role === "coach", videoUrl });
  const skeletons = {
    left: useClipSkeleton(
      {
        videoUrl: review.purgedAt ? null : review.leftClip.videoUrl,
        framesUrl: savedSkeletonFor(review.leftClip.setId, review.leftClip.videoUrl),
      },
      skeletonOn.left,
    ),
    right: useClipSkeleton(
      {
        videoUrl: review.purgedAt ? null : (review.rightClip?.videoUrl ?? null),
        framesUrl: savedSkeletonFor(null, review.rightClip?.videoUrl),
      },
      skeletonOn.right && !!review.rightClip && !overlaid,
    ),
  };

  /** The right clip's time for a given left time, through the saved marks. Identical to the
   * compare tool's linkedTime -- a review made in sync replays in sync. */
  const savedMarks = { syncL: review.syncL, syncR: review.syncR, points: review.syncPoints ?? undefined };
  const rightTimeFor = (leftT: number) => savedRightTime(leftT, savedMarks);

  /** Seconds into the speech, or null when there is none. What an audio-clock mark is shown by. */
  const speechNow = () => (hasVoiceOver && audioRef.current ? audioRef.current.currentTime : null);

  // One rAF loop drives the clock, the follower and the painting. rAF rather than timeupdate:
  // timeupdate fires about four times a second, which is visibly coarse for a drawing that is
  // meant to appear on a particular frame of a lift.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const l = leftRef.current;
      // WITH NARRATION THE AUDIO IS THE MASTER. The video is driven to wherever the speech has
      // reached, through the integral of the speed events -- not set equal to the audio time,
      // which would drift apart as soon as the coach slowed the clip down to point at something.
      const a = audioRef.current;
      if (hasVoiceOver && a && l) {
        const want = replayVideoTime(events, a.currentTime, review.voiceOverStartAt ?? 0);
        if (Math.abs(l.currentTime - want) > 0.08) l.currentTime = want;
        // A review that states its clocks also says when the coach held the clip still and how
        // fast it ran, so the picture is held and run the same way while the speech plays on.
        if (clocked && !a.paused) {
          const rate = speedAt(audioClockEvents(events), a.currentTime);
          if (rate === 0) {
            if (!l.paused) l.pause();
            rightRef.current?.pause();
          } else {
            if (l.playbackRate !== rate) l.playbackRate = rate;
            if (l.paused && !l.ended) void l.play().catch(() => {});
            const r = rightRef.current;
            if (r) {
              if (r.playbackRate !== rate) r.playbackRate = rate;
              if (r.paused && !r.ended) void r.play().catch(() => {});
            }
          }
        }
      }
      if (l) {
        // Back to the start of the loop on crossing its end. lastCueT is the clip's time one frame
        // ago; a reader who scrubs past the loop is left where they went.
        const back = l.paused ? null : loopJump(loop, lastCueT.current, l.currentTime);
        if (back != null) seek(back);
        setTime(l.currentTime);
        if (Number.isFinite(l.duration)) setDuration(l.duration);
        const r = rightRef.current;
        if (r) {
          const want = rightTimeFor(l.currentTime);
          // Only correct real drift. Seeking every frame makes the follower stutter on iOS.
          if (Math.abs(r.currentTime - want) > 0.08 && want >= 0 && want <= (r.duration || 0)) {
            r.currentTime = want;
          }
          // Between two matched moments the second clip runs faster or slower than the first.
          const stretched = savedRightRate(l.currentTime, l.playbackRate, savedMarks);
          if (stretched != null && Math.abs(r.playbackRate - stretched) > 0.005) r.playbackRate = stretched;
        }
        // AUDIO CUES fire on the interval the frame crossed, never on an equality or a >=
        // test: a rAF loop can skip 300ms under load, which drops a cue entirely, and >= would
        // replay one on every frame after it. See audioCuesCrossed.
        for (const cue of audioCuesCrossed(events, lastCueT.current, l.currentTime)) {
          const el = new Audio(resolveApiUrl(cue.audioUrl));
          // A cue that will not play (a missing file, an autoplay refusal) must not take the
          // review down with it -- the words are on screen either way.
          void el.play().catch(() => {});
        }
        lastCueT.current = l.currentTime;

        paint(leftCanvas.current, "left", l.currentTime);
        paint(rightCanvas.current, "right", l.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function paint(canvas: HTMLCanvasElement | null, side: "left" | "right", now: number) {
    const view = views[side];
    const stage = stageContext(canvas, view.zoom);
    if (!stage) return;
    const { ctx } = stage;
    const box: Box = { width: stage.width, height: stage.height, flip: view.flip, rotate: view.rotate, unit };
    drawGrid(ctx, box, view.grid);
    const clipNow = side === "left" ? now : rightTimeFor(now);
    const frame = skeletonOn[side] ? nearestSkeletonFrame(skeletons[side].frames, clipNow) : null;
    // drawSkeleton takes the landmark array, not the frame wrapper.
    if (frame) {
      drawSkeleton(ctx, frame.landmarks, box.width, box.height, {
        transform: (x, y) => {
          const d = clipToDisplay({ x, y }, view);
          return { x: d.x * box.width, y: d.y * box.height };
        },
      });
    }
    drawEvents(ctx, visibleForReplay(events, { videoT: now, audioT: speechNow() }, side), box, frame);
  }

  /** What the exporter plays through its canvas: the elements already on screen, so nothing is
   * re-decoded and the export cannot drift from what is being watched. */
  const exportSources = () => ({
    left: leftRef.current!,
    right: rightRef.current,
    audio: audioRef.current,
    events,
    rightTimeFor,
    voiceOverStartAt: review.voiceOverStartAt,
    // What is on screen is what is exported: a skeleton only while it is shown, lengths in the
    // reader's unit. Zoom, pan, flip, turn and the grid are read from the events.
    skeletons: {
      left: skeletonOn.left ? skeletons.left.frames : null,
      right: skeletonOn.right ? skeletons.right.frames : null,
    },
    unit,
  });

  function toggle() {
    const l = leftRef.current;
    const r = rightRef.current;
    if (!l) return;
    const a = audioRef.current;
    if (l.paused && (!a || a.paused)) {
      // Under a voice-over the log carries the speed; otherwise the reader's own choice is it.
      l.playbackRate = hasVoiceOver ? speedAt(events, l.currentTime) || 1 : speed;
      void l.play().catch(() => {});
      if (r) {
        r.playbackRate = l.playbackRate;
        void r.play().catch(() => {});
      }
      // Pausing the narration pauses everything, and starting it starts everything -- the coach
      // talking is the thing being watched, and a video that ran on without it would be a
      // different review.
      if (a) void a.play().catch(() => {});
      setPlaying(true);
    } else {
      l.pause();
      r?.pause();
      a?.pause();
      setPlaying(false);
    }
  }

  function seek(to: number) {
    const l = leftRef.current;
    if (!l) return;
    l.currentTime = to;
    const r = rightRef.current;
    if (r) r.currentTime = rightTimeFor(to);
    // WITH NARRATION THE SPEECH MOVES TOO. The audio is the master clock, so a scrub that moved
    // only the video was pulled straight back on the next frame and the bar could not be
    // dragged. Where the coach never spoke over that part of the clip (before the take began),
    // the speech goes to its start.
    const a = audioRef.current;
    if (hasVoiceOver && a) {
      const speechAt = replayAudioTime(events, to, review.voiceOverStartAt ?? 0, a.duration || Infinity);
      a.currentTime = speechAt ?? 0;
    }
    lastCueT.current = to;
  }

  function changeSpeed(rate: number) {
    setSpeed(rate);
    if (hasVoiceOver) return;
    if (leftRef.current) leftRef.current.playbackRate = rate;
    if (rightRef.current) rightRef.current.playbackRate = rate;
  }

  function step(direction: 1 | -1) {
    const l = leftRef.current;
    if (!l) return;
    if (playing) toggle();
    seek(stepFrame(l.currentTime, direction, null, Number.isFinite(l.duration) ? l.duration : null));
  }

  function jog(frames: number) {
    const l = leftRef.current;
    if (!l) return;
    if (playing) toggle();
    seek(stepFrames(l.currentTime, frames, null, Number.isFinite(l.duration) ? l.duration : null));
  }

  const skeletonLine = (side: "left" | "right") => {
    if (!skeletonOn[side]) return null;
    const s = skeletons[side];
    if (s.status === "reading")
      return (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          {t("Reading the clip for a skeleton: {percent}%", { percent: Math.round(s.progress * 100) })}
        </p>
      );
    if (s.status === "none") return <p className="text-xs text-muted-foreground">{t("No person was found in this clip, so there is no skeleton to draw.")}</p>;
    if (s.status === "failed") return <p className="text-xs text-muted-foreground">{t("The skeleton could not be read on this device. Every other tool still works.")}</p>;
    return null;
  };

  // THE SAME PIECES, LAID OUT TWICE (2026-12-23): under the clip on a computer, over it on the stage.
  const onDark = stage ? "border-white/25 bg-transparent text-white hover:bg-white/15 hover:text-white" : "";
  const stageMax = stage ? "100dvh" : "min(66vh, 780px)";
  const stageLabel = stage ? "top-[calc(env(safe-area-inset-top)+0.5rem)]" : undefined;

  const purgedNote = review.purgedAt && (
    // The notes survived the footage. Saying so is the whole reason the row is kept: a
    // review that simply vanished would read as data loss rather than as retention.
    <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-muted-foreground">
      {t("The clip for this review has passed its retention limit and is gone. The coach's notes below are kept.")}
    </p>
  );

  // A REVIEW SET UP IN OVERLAY REPLAYS IN OVERLAY: the second clip sits over the first at the
  // opacity, mirror, size and nudge it was saved with. It used to replay side by side whatever
  // it was saved as.
  const leftStage = (
    <ReviewStage
      // The export draws these videos onto a canvas and records it; the stage loads them
      // with CORS so the canvas is not tainted in the iPhone app.
      src={review.leftClip.videoUrl}
      label={review.leftClip.label}
      labelClassName={stageLabel}
      className={stage ? "rounded-none" : undefined}
      view={views.left}
      videoRef={leftRef}
      canvasRef={leftCanvas}
      maxHeight={stageMax}
      canvasProps={{ className: "pointer-events-none" }}
      // The clip ending stops everything and puts the button back to Play. It stayed on
      // Pause, and the first tap after the end did nothing visible.
      onEnded={() => {
        // A loop that runs to the end of the clip goes round again.
        const l = leftRef.current;
        const back = l && playing ? loopJump(loop, lastCueT.current, l.currentTime, true) : null;
        if (l && back != null) {
          seek(back);
          void l.play().catch(() => {});
          return;
        }
        rightRef.current?.pause();
        audioRef.current?.pause();
        setPlaying(false);
      }}
    >
      {overlaid && review.rightClip && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden bg-transparent" style={overlayStyle(review.overlaySettings)}>
          <video
            ref={rightRef}
            crossOrigin="anonymous"
            src={resolveApiUrl(review.rightClip.videoUrl)}
            className="block h-full w-full object-contain"
            playsInline
            preload="metadata"
            muted
          />
          <canvas ref={rightCanvas} className="pointer-events-none absolute inset-0 h-full w-full" />
          <span className={cn("absolute right-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white", stage && "top-[calc(env(safe-area-inset-top)+3rem)]")}>{review.rightClip.label}</span>
        </div>
      )}
    </ReviewStage>
  );
  const rightStage = !overlaid && review.rightClip && (
    <ReviewStage
      src={review.rightClip.videoUrl}
      label={review.rightClip.label}
      labelClassName={stage ? cn(stageLabel, toolsOpen && "hidden") : undefined}
      className={stage ? "rounded-none" : undefined}
      view={views.right}
      videoRef={rightRef}
      canvasRef={rightCanvas}
      maxHeight={stageMax}
      muted
      canvasProps={{ className: "pointer-events-none" }}
    />
  );

  const voiceOver = hasVoiceOver && (
    <audio
      ref={audioRef}
      // Routed through the audio system for an export: cross-origin audio without this is
      // recorded as silence.
      crossOrigin="anonymous"
      src={resolveApiUrl(review.voiceOverUrl!)}
      preload="metadata"
      className="hidden"
      onEnded={() => {
        leftRef.current?.pause();
        rightRef.current?.pause();
        setPlaying(false);
      }}
    />
  );

  const transport = (
    <>
      <Button size="sm" variant="outline" className={onDark} onClick={() => step(-1)} aria-label={t("Back one frame")}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button size="sm" variant="secondary" onClick={toggle} aria-label={playing ? t("Pause") : t("Play")} data-testid="review-player-play">
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </Button>
      <Button size="sm" variant="outline" className={onDark} onClick={() => step(1)} aria-label={t("Forward one frame")}>
        <ChevronRight className="h-4 w-4" />
      </Button>
      <Button size="sm" variant="outline" className={onDark} onClick={() => seek(0)} aria-label={t("Back to start")}>
        <SkipBack className="h-4 w-4" />
      </Button>
      {/* A plain range input, matching the compare tool -- there is no Slider primitive in
          this UI kit and adding one for a scrub bar is not worth the surface. */}
      <input
        type="range"
        min={0}
        max={Math.max(duration, 0.1)}
        step={1 / 60}
        value={time}
        onChange={(e) => seek(Number(e.target.value))}
        className="h-1.5 min-w-[8rem] flex-1 accent-primary"
        aria-label={t("Scrub the review")}
      />
      <span className={cn("w-16 text-right text-xs tabular-nums", stage ? "text-white/80" : "text-muted-foreground")}>
        {time.toFixed(2)}s
      </span>
      {!hasVoiceOver && (
        <div className={cn("flex basis-full items-center gap-2", stage ? "order-last lg:order-none lg:flex-1 lg:basis-0" : "flex-wrap")}>
          <SpeedControl speed={speed} onChange={changeSpeed} tone={stage ? "dark" : "light"} />
          <FrameWheel onFrames={jog} tone={stage ? "dark" : "light"} />
        </div>
      )}
    </>
  );

  const toggles = (
    <>
      {savedLoop && !hasVoiceOver && !review.purgedAt && (
        <Button
          size="sm"
          variant={loopOn ? "default" : "outline"}
          onClick={() => setLoopOn(!loopOn)}
          aria-pressed={loopOn}
          title={t("Repeats from {from}s to {to}s", { from: savedLoop.from.toFixed(1), to: savedLoop.to.toFixed(1) })}
          data-testid="review-player-loop"
        >
          <Repeat className="h-3.5 w-3.5" /> {t("Loop")}
        </Button>
      )}
      {!review.purgedAt && (
        <Button
          size="sm"
          variant={skeletonOn.left ? "default" : "outline"}
          onClick={() => setSkeletonChoice(!skeletonOn.left)}
          aria-pressed={skeletonOn.left}
          data-testid="review-player-skeleton"
        >
          <PersonStanding className="h-3.5 w-3.5" /> {t("Skeleton")}
        </Button>
      )}
    </>
  );

  const exportButton = canExport && (
    <ExportReviewButton
      review={{ id: review.id, title: review.title, athleteId: review.athleteId ?? null }}
      sources={exportSources}
    />
  );

  const measureNote = events.some((e) => e.payload.kind === "calibration" || e.payload.kind === "measure") && (
    <p className="text-xs text-muted-foreground">
      {t("Lengths in this review were measured by the person who made it, from a scale they set on the clip. They are not a Forge camera measurement.")}
    </p>
  );

  if (stage) {
    const skeletonNotice = skeletonLine("left") || (!overlaid && review.rightClip ? skeletonLine("right") : null);
    return (
      <>
        <div className={cn("absolute inset-0 grid", rightStage ? "grid-cols-2" : "grid-cols-1")} data-testid="stage-clips">
          <StageCell>{leftStage}</StageCell>
          {rightStage && <StageCell>{rightStage}</StageCell>}
        </div>
        {voiceOver}
        <VideoStageChrome
          hidden={chromeHidden}
          onHiddenChange={setChromeHidden}
          onClose={() => onClose?.()}
          panelOpen={toolsOpen}
          onPanelOpenChange={setToolsOpen}
          // The footage being gone is said on the picture, not behind a button.
          notice={review.purgedAt ? <p className="text-xs">{t("The clip for this review has passed its retention limit and is gone. The coach's notes below are kept.")}</p> : skeletonNotice}
          panel={
            <>
              <p className="text-sm font-medium">{review.title}</p>
              <div className="flex flex-wrap items-center gap-2">{toggles}</div>
              {exportButton}
              {skeletonLine("left")}
              {!overlaid && review.rightClip && skeletonLine("right")}
              {measureNote}
            </>
          }
          bar={
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {transport}
                <StageToolsButton open={toolsOpen} onOpenChange={setToolsOpen} />
              </div>
              {/* Any angle or measurement in a review is a camera number and carries the caveat
                  like every other surface: on the stage it stays on screen with the controls. */}
              <CameraMetricCaveat variant="inline" className="text-white/80" />
            </div>
          }
        />
      </>
    );
  }

  return (
    <div className="space-y-3">
      {purgedNote}

      <div className={cn("grid gap-2", !overlaid && review.rightClip ? "sm:grid-cols-2" : "grid-cols-1")}>
        {leftStage}
        {rightStage}
      </div>
      {skeletonLine("left")}
      {!overlaid && review.rightClip && skeletonLine("right")}

      {voiceOver}

      <div className="flex flex-wrap items-center gap-2">
        {transport}
        {toggles}
      </div>

      {exportButton}

      {measureNote}

      {/* Any angle or measurement in a review is a camera number and carries the caveat like
          every other surface. Never exempt this one: a drawn angle looks more authoritative
          than a figure in a table, not less. */}
      <CameraMetricCaveat variant="inline" />
    </div>
  );
}
