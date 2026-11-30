import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Play, Pause, SkipBack } from "lucide-react";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { ReadFailed } from "@/components/read-failed";
import { useQuery } from "@tanstack/react-query";
import { getJson, resolveApiUrl } from "@/lib/queryClient";
import { drawEvents } from "@/lib/review-draw";
import { ExportReviewButton } from "@/components/export-review-button";
import { drawSkeleton, nearestSkeletonFrame } from "@/lib/skeleton-draw";
import {
  visibleAt,
  audioCuesCrossed,
  speedAt,
  videoTimeForAudioTime,
  audioTimeForVideoTime,
  type ReviewEvent,
} from "@shared/video-review";
import type { PoseFrame } from "@/lib/pose-tracking";
import { cn } from "@/lib/utils";

import { useT } from "@/i18n";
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
  source: "set" | "skill" | "reference";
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
}: {
  review: SavedReview;
  canExport?: boolean;
}) {
  const t = useT();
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

  const events: ReviewEvent[] = useMemo(
    () =>
      review.events.map((e) => ({
        t: e.t,
        side: e.side as ReviewEvent["side"],
        holdSeconds: e.holdSeconds,
        payload: e.payload as ReviewEvent["payload"],
      })),
    [review.events],
  );

  // Saved skeletons, fetched per clip and only when the clip has one. Never shipped with a list
  // (see shared/video-clips.ts) -- ~450 frames of 33 landmarks each.
  const [leftFrames, setLeftFrames] = useState<PoseFrame[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const setId = review.leftClip.setId;
    if (!setId) {
      setLeftFrames(null);
      return;
    }
    void getJson(`/api/athlete/clips/${setId}/frames`)
      // The route answers `{ skeletonFrames }`. This read `frames`, a key it has never sent, so
      // a saved review never drew a skeleton even when one was fetched.
      .then((r: { skeletonFrames?: PoseFrame[] }) => {
        if (!cancelled) setLeftFrames(r?.skeletonFrames ?? null);
      })
      // A missing skeleton is ordinary -- most web-captured clips have none. The review still
      // plays; only the overlay and joint-snapped guides lose their anchor.
      .catch(() => {
        if (!cancelled) setLeftFrames(null);
      });
    return () => {
      cancelled = true;
    };
  }, [review.leftClip.setId]);

  /** The right clip's time for a given left time, through the saved marks. Identical to the
   * compare tool's linkedTime -- a review made in sync replays in sync. */
  const rightTimeFor = (leftT: number) => leftT - review.syncL + review.syncR;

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
        const want = videoTimeForAudioTime(events, a.currentTime, review.voiceOverStartAt ?? 0);
        if (Math.abs(l.currentTime - want) > 0.08) l.currentTime = want;
      }
      if (l) {
        setTime(l.currentTime);
        if (Number.isFinite(l.duration)) setDuration(l.duration);
        const r = rightRef.current;
        if (r) {
          const want = rightTimeFor(l.currentTime);
          // Only correct real drift. Seeking every frame makes the follower stutter on iOS.
          if (Math.abs(r.currentTime - want) > 0.08 && want >= 0 && want <= (r.duration || 0)) {
            r.currentTime = want;
          }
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

        paint(leftCanvas.current, l, "left", l.currentTime);
        paint(rightCanvas.current, rightRef.current, "right", l.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function paint(
    canvas: HTMLCanvasElement | null,
    video: HTMLVideoElement | null,
    side: "left" | "right",
    now: number,
  ) {
    if (!canvas || !video) return;
    const box = { width: canvas.clientWidth, height: canvas.clientHeight };
    if (box.width === 0 || box.height === 0) return;
    // Match the backing store to the CSS box so lines are crisp rather than resampled.
    if (canvas.width !== box.width || canvas.height !== box.height) {
      canvas.width = box.width;
      canvas.height = box.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, box.width, box.height);
    const frame = side === "left" ? nearestSkeletonFrame(leftFrames, now) : null;
    // drawSkeleton takes the landmark array, not the frame wrapper.
    if (frame) drawSkeleton(ctx, frame.landmarks, box.width, box.height);
    drawEvents(ctx, visibleAt(events, now, side), box, frame);
  }

  /** What the exporter plays through its canvas: the elements already on screen, so nothing is
   * re-decoded and the export cannot drift from what is being watched. */
  const exportSources = () => ({
    left: leftRef.current!,
    right: rightRef.current,
    audio: audioRef.current,
    events,
    rightTimeFor,
  });

  function toggle() {
    const l = leftRef.current;
    const r = rightRef.current;
    if (!l) return;
    const a = audioRef.current;
    if (l.paused) {
      l.playbackRate = speedAt(events, l.currentTime);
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
      const speechAt = audioTimeForVideoTime(events, to, review.voiceOverStartAt ?? 0, a.duration || Infinity);
      a.currentTime = speechAt ?? 0;
    }
    lastCueT.current = to;
    // With narration, the scrub bar still moves the VIDEO -- which is what a reader means by
    // dragging it -- and the rAF loop above will pull the video back to wherever the speech is
    // on the next frame. Seeking the audio to match would need audioTimeForVideoTime and a null
    // case for a frame the coach never narrated over; that is Phase 4's polish, and doing it
    // half-way here would strand the reader mid-sentence.
  }

  return (
    <div className="space-y-3">
      {review.purgedAt && (
        // The notes survived the footage. Saying so is the whole reason the row is kept: a
        // review that simply vanished would read as data loss rather than as retention.
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-muted-foreground">
          {t("The clip for this review has passed its retention limit and is gone. The coach's notes below are kept.")}
        </p>
      )}

      {/* A REVIEW SET UP IN OVERLAY REPLAYS IN OVERLAY: the second clip sits over the first at the
          opacity, mirror, size and nudge it was saved with. It used to replay side by side
          whatever it was saved as. */}
      <div
        className={cn(
          "grid gap-2",
          overlaid ? "relative grid-cols-1" : review.rightClip ? "sm:grid-cols-2" : "grid-cols-1",
        )}
      >
        <div className="relative overflow-hidden rounded-lg bg-black">
          <video
            ref={leftRef}
            // The export draws these two videos onto a canvas and records it. In the iPhone
            // app the clip comes from another origin, and without this the canvas is tainted and
            // the recording is refused.
            crossOrigin="anonymous"
            src={resolveApiUrl(review.leftClip.videoUrl)}
            className="block w-full"
            playsInline
            preload="metadata"
            // The clip ending stops everything and puts the button back to Play. It stayed on
            // Pause, and the first tap after the end did nothing visible.
            onEnded={() => {
              rightRef.current?.pause();
              audioRef.current?.pause();
              setPlaying(false);
            }}
          />
          <canvas ref={leftCanvas} className="pointer-events-none absolute inset-0 h-full w-full" />
          <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
            {review.leftClip.label}
          </span>
        </div>
        {review.rightClip && (
          <div
            className={cn(
              "relative overflow-hidden rounded-lg",
              overlaid ? "pointer-events-none absolute inset-0 bg-transparent" : "bg-black",
            )}
            style={overlaid ? overlayStyle(review.overlaySettings) : undefined}
          >
            <video
              ref={rightRef}
              crossOrigin="anonymous"
              src={resolveApiUrl(review.rightClip.videoUrl)}
              className="block w-full"
              playsInline
              preload="metadata"
              muted
            />
            <canvas ref={rightCanvas} className="pointer-events-none absolute inset-0 h-full w-full" />
            <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
              {review.rightClip.label}
            </span>
          </div>
        )}
      </div>

      {hasVoiceOver && (
        <audio
          ref={audioRef}
          // Routed through the audio system for an export: cross-origin audio without this is
          // recorded as silence.
          crossOrigin="anonymous"
          src={resolveApiUrl(review.voiceOverUrl!)}
          preload="metadata"
          className="hidden"
        />
      )}

      <div className="flex items-center gap-3">
        <Button size="sm" variant="secondary" onClick={toggle} aria-label={playing ? t("Pause") : t("Play")}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
        <Button size="sm" variant="outline" onClick={() => seek(0)} aria-label={t("Back to start")}>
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
          className="h-1.5 flex-1 accent-primary"
          aria-label={t("Scrub the review")}
        />
        <span className="w-16 text-right text-xs tabular-nums text-muted-foreground">
          {time.toFixed(2)}s
        </span>
      </div>

      {canExport && (
        <ExportReviewButton
          review={{ id: review.id, title: review.title, athleteId: review.athleteId ?? null }}
          sources={exportSources}
        />
      )}

      {/* Any angle or measurement in a review is a camera number and carries the caveat like
          every other surface. Never exempt this one: a drawn angle looks more authoritative
          than a figure in a table, not less. */}
      <CameraMetricCaveat variant="inline" />
    </div>
  );
}
