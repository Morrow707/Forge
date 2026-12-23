import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Play,
  Pause,
  Pencil,
  ArrowUpRight,
  Minus,
  Circle,
  Square,
  Type,
  Ruler as RulerIcon,
  MoveVertical,
  MoveHorizontal,
  Undo2,
  Redo2,
  Trash2,
  Share2,
  ClipboardPlus,
  Save,
  Mic,
  Square as StopIcon,
  MousePointer2,
  Triangle,
  Scaling,
  PersonStanding,
  Grid3x3,
  FlipHorizontal2,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Timer,
  ChevronLeft,
  ChevronRight,
  Repeat,
  Loader2,
} from "lucide-react";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { resolveApiUrl, apiRequest, authHeaders, getJson } from "@/lib/queryClient";
import { useQuery } from "@tanstack/react-query";
import { ReadFailed } from "@/components/read-failed";
import { CueDrawer } from "@/components/cue-drawer";
import { ExercisePickerDialog } from "@/components/exercise-picker-dialog";
import { ReviewStage, stageContext } from "@/components/review-stage";
import { drawEvents, drawGrid, drawSelection, type Box } from "@/lib/review-draw";
import { drawSkeleton, nearestSkeletonFrame } from "@/lib/skeleton-draw";
import { savedSkeletonUrls, useClipSkeleton } from "@/lib/use-clip-skeleton";
import { amend, canRedo, canUndo, commit, redo as redoStep, startHistory, undo as undoStep } from "@/lib/review-history";
import {
  angleDegrees,
  clipToDisplay,
  cmPerUnit,
  displayToClip,
  latestCalibration,
  measuredCm,
  movedPayload,
  nearestJointAngle,
  nearestLandmark,
  pickMark,
  PICK_RADIUS_MOUSE,
  PICK_RADIUS_TOUCH,
  typedLengthToCm,
  zoomAbout,
  clampPan,
  type Pt,
} from "@/lib/review-geometry";
import { inTimeOrder, logForNewRecording, stampFor, stopwatchMark, transportEvents, type RecordedAction } from "@/lib/review-recording";
import { estimateFps, savedRightRate, savedRightTime, stepFrame, stepFrames } from "@/lib/video-sync";
import { SpeedControl, FrameWheel } from "@/components/playback-controls";
import {
  DEFAULT_MARK_HOLD_SECONDS,
  MARK_HOLD_CHOICES,
  isDrawing,
  loopJump,
  markVideoTime,
  replayMode,
  reviewLoop,
  viewAt,
  visibleForReplay,
  withView,
  type ReviewEvent,
  type ReviewEventPayload,
  type ReviewView,
} from "@shared/video-review";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CustomPenColor } from "@/components/custom-pen-color";
import { useAuth } from "@/hooks/use-auth";
import { useStageLayout, useVideoLandscape } from "@/lib/video-landscape";
import { STAGE_DIALOG_CLASS, STAGE_ICON_BUTTON, StageCell, StageToolsButton, VideoStageChrome } from "@/components/video-stage-chrome";

import { msg, useT } from "@/i18n";
/**
 * The review editor: every tool on one clip (or two), and everything saved with the review.
 *
 * WHY THE EDITOR HOLDS THE WHOLE LOG IN MEMORY AND SAVES IT WHOLE. Undo is the previous log,
 * redo the next one, and the server never has to reason about event ordering or partial writes:
 * `PUT .../events` replaces the timeline. A review is a few hundred marks at most.
 *
 * THE TIME A MARK BELONGS TO IS THE VIDEO'S TIME, NOT THE WALL CLOCK. A coach scrubs to the
 * sticking point, draws, scrubs on. The drawing belongs to that frame, which is what makes the
 * review replayable. While a voice-over is recording a mark belongs to the moment in the speech
 * instead, and says so (shared/video-review.ts, format 2).
 *
 * A MARK IS STORED IN THE CLIP'S OWN COORDINATES (review-geometry.ts), so it stays on the thing
 * it was drawn on when the clip is flipped, turned or zoomed, on a phone or a laptop.
 *
 * ONE TOOLBAR SINCE 2026-12-22 (Scott: "be able to edit everything, give me an undo button too
 * ... save their edits"): the angle, the measure, the stopwatch, the grid, the skeleton and the
 * slow motion used to live on three other screens and were lost when those closed.
 */

type Tool =
  | "select"
  | "stroke"
  | "arrow"
  | "line"
  | "circle"
  | "box"
  | "text"
  | "angle"
  | "measure"
  | "calibration"
  | "jointAngle"
  | "guideV"
  | "guideH";

/** In number-key order: 1 picks the first, 2 the second, and so on to 9. */
const TOOLS: { id: Tool; label: string; icon: typeof Pencil }[] = [
  { id: "select", label: msg("Select"), icon: MousePointer2 },
  { id: "stroke", label: msg("Freehand"), icon: Pencil },
  { id: "arrow", label: msg("Arrow"), icon: ArrowUpRight },
  { id: "line", label: msg("Line"), icon: Minus },
  { id: "circle", label: msg("Circle"), icon: Circle },
  { id: "box", label: msg("Box"), icon: Square },
  { id: "text", label: msg("Label"), icon: Type },
  { id: "angle", label: msg("Angle"), icon: Triangle },
  { id: "measure", label: msg("Measure"), icon: RulerIcon },
  { id: "calibration", label: msg("Set the scale"), icon: Scaling },
  { id: "jointAngle", label: msg("Joint angle"), icon: PersonStanding },
  { id: "guideV", label: msg("Plumb line"), icon: MoveVertical },
  { id: "guideH", label: msg("Floor line"), icon: MoveHorizontal },
];

const COLORS = ["#ef4444", "#22c55e", "#3b82f6", "#eab308", "#ffffff"];

/** On the stage the tool strip sits where a clip's name normally does, so the name goes under it. */
const BELOW_THE_TOOL_STRIP = "top-[calc(env(safe-area-inset-top)+3rem)]";

type SavedClip = { videoUrl?: string | null; label?: string | null; setId?: number | null };
type SavedForEditor = {
  events: ReviewEvent[];
  athleteId?: number | null;
  leftClip?: SavedClip | null;
  rightClip?: SavedClip | null;
  syncL?: number | null;
  syncR?: number | null;
  syncPoints?: { l: number; r: number }[] | null;
  mode?: "split" | "overlay" | null;
  voiceOverUrl?: string | null;
};

type EditorProps = Omit<Parameters<typeof VideoReviewEditorInner>[0], "saved">;

/**
 * THE EDITOR OPENS ON WHAT IS SAVED, NEVER ON NOTHING (2026-11-30). It used to start from an
 * empty mark list unless a caller passed one, and no caller did. Reopening a saved review showed
 * "0 marks", and Save replaces the whole log on the server, so one new line deleted every
 * drawing and cue the review had. The saved review is read here first; the editor is not drawn
 * until that read lands, and a read that fails says so and offers no Save.
 */
export function VideoReviewEditorDialog(props: EditorProps) {
  const t = useT();
  const base = (props.variant ?? "coach") === "coach" ? "/api/coach/video-reviews" : "/api/athlete/self-reviews";
  const url = `${base}/${props.reviewId}`;
  const saved = useQuery<SavedForEditor>({
    queryKey: [url, "editor"],
    queryFn: () => getJson(url),
    enabled: props.open,
    // Every open reads the server: marks saved a moment ago, by this or another screen, are the
    // ones to edit, and the clip link is signed fresh.
    staleTime: 0,
    gcTime: 0,
  });
  // The iPhone and iPad app turns sideways for as long as the editor is open, the wait for the
  // saved review included.
  useVideoLandscape(props.open);
  if (!props.open) return null;
  if (saved.data && !saved.isFetching) {
    return (
      <VideoReviewEditorInner
        {...props}
        key={`${props.reviewId}-${saved.dataUpdatedAt}`}
        initialEvents={saved.data.events}
        clipUrl={saved.data.leftClip?.videoUrl ?? props.clipUrl}
        saved={saved.data}
      />
    );
  }
  return (
    <Dialog open onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
        </DialogHeader>
        {saved.isError ? (
          <ReadFailed what={t("this review")} onRetry={() => void saved.refetch()} />
        ) : (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type Side = "left" | "right";

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { presentedFrames: number; mediaTime: number }) => void) => number;
};

/** Marks that stay on until the coach's next pause or jump unless told otherwise: they describe
 * the whole lift, not one moment of it. */
const STAYS_ON: ReviewEventPayload["kind"][] = ["guide", "calibration", "trackedAngle"];

function VideoReviewEditorInner({
  open,
  onOpenChange,
  reviewId,
  title,
  clipUrl,
  clipLabel,
  initialEvents = [],
  initialShared = false,
  variant = "coach",
  canSend = true,
  onSaved,
  saved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reviewId: number;
  title: string;
  clipUrl: string;
  clipLabel: string;
  initialEvents?: ReviewEvent[];
  initialShared?: boolean;
  /**
   * WHOSE review this is. "coach" is the original editor; "self" is an athlete on their own
   * lift (Phase 4b of docs/video-review-plan.md).
   *
   * One component rather than two, because the drawing surface, the timeline and the tools are
   * the same thing -- and a copy would drift, which on this screen means one of the two
   * silently losing a tool. What differs is the routes it writes to, the word on the share
   * button, and the two coach-only affordances (voice-over, prescribing a corrective).
   */
  variant?: "coach" | "self";
  /**
   * Whether there is anybody to send this to. False only for an athlete with no coach, and the
   * button is not drawn at all in that case -- "Send to coach" in front of somebody who has no
   * coach is the shape this repo removed from three cards on /athlete/progress in 2026-09-22
   * ("what the does ask a coach do? What coach?"). Defaults TRUE so every existing caller keeps
   * the button it has today; a coach's own review is unaffected by construction.
   */
  canSend?: boolean;
  onSaved?: () => void;
  /** The saved review as the server holds it: the second clip, the sync marks, the voice-over. */
  saved?: SavedForEditor;
}) {
  const t = useT();
  const { user } = useAuth();
  const unit: "in" | "cm" = user?.preferredWeightUnit === "kg" ? "cm" : "in";
  const base = variant === "coach" ? "/api/coach/video-reviews" : "/api/athlete/self-reviews";
  const isCoach = variant === "coach";
  const rightClip = saved?.mode !== "overlay" && saved?.rightClip?.videoUrl ? saved.rightClip : null;
  const syncL = saved?.syncL ?? 0;
  const syncR = saved?.syncR ?? 0;

  const videos = { left: useRef<HTMLVideoElement | null>(null), right: useRef<HTMLVideoElement | null>(null) };
  const canvases = { left: useRef<HTMLCanvasElement | null>(null), right: useRef<HTMLCanvasElement | null>(null) };
  const videoRef = videos.left;

  const [history, setHistory] = useState(() => startHistory<ReviewEvent[]>(inTimeOrder(initialEvents)));
  const events = history.present;
  const [selected, setSelected] = useState<ReviewEvent | null>(null);
  const [tool, setTool] = useState<Tool>("stroke");
  const [color, setColor] = useState(COLORS[0]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [stopwatchIn, setStopwatchIn] = useState<number | null>(null);
  // WHICH CLIP THE STOPWATCH AND A CUE GO ON (2026-12-23). Both were fixed to the first clip. With
  // two clips it is the one last touched, or the one picked by name under the transport.
  const [markSideChoice, setMarkSide] = useState<Side>("left");
  const markSide: Side = rightClip ? markSideChoice : "left";
  const [saving, setSaving] = useState(false);
  const [shared, setShared] = useState(initialShared);
  const [pickingCorrective, setPickingCorrective] = useState(false);
  const [dirty, setDirty] = useState(false);
  const fps = useRef<number | null>(null);
  // THE STAGE (2026-12-23): the clip fills the screen and the tools are laid over it.
  const stage = useStageLayout();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);

  // A review saved before clocks were stated, that has a voice-over, keeps its marks unstated
  // until a new voice-over is recorded: stating one would change how the old ones replay.
  const statesClock = useRef(!(saved?.voiceOverUrl && replayMode(initialEvents) === "legacy"));

  const views: Record<Side, ReviewView> = useMemo(
    () => ({ left: viewAt(events, Infinity, "left"), right: viewAt(events, Infinity, "right") }),
    [events],
  );
  // The saved skeleton is asked for by set id where there is one and by the clip's own file where
  // there is not (a review started from the Video page), on either clip. Neither found: the clip
  // is read on this device.
  const savedSkeletonFor = (clip: SavedClip | null | undefined, videoUrl: string | null | undefined) =>
    savedSkeletonUrls({
      setId: clip?.setId,
      athleteId: saved?.athleteId,
      viewerId: user?.id,
      viewerIsCoach: user?.role === "coach",
      videoUrl,
    });
  const skeletons = {
    left: useClipSkeleton({ videoUrl: clipUrl, framesUrl: savedSkeletonFor(saved?.leftClip, clipUrl) }, !!views.left.skeleton),
    right: useClipSkeleton(
      // The second clip is asked for by its file only: its stored set id was never used.
      { videoUrl: rightClip?.videoUrl ?? null, framesUrl: savedSkeletonFor(null, rightClip?.videoUrl) },
      !!views.right.skeleton && !!rightClip,
    ),
  };

  // THE LOOP IS PART OF THE REVIEW (2026-12-23). It was a setting of this screen and was gone when
  // the screen closed. It is kept on the first clip's view, so it is saved, undone and redone
  // like everything else, and the player repeats the same section.
  const loop = { from: views.left.loopFrom ?? null, to: views.left.loopTo ?? null };
  const savedLoop = useMemo(() => reviewLoop(events), [events]);
  /** The first clip's time one frame ago: a loop goes back only when playback crosses its end. */
  const lastTickT = useRef(0);

  /** One change the coach made. `fold` joins it to the step before (a zoom gesture is one undo). */
  const lastFoldAt = useRef(0);
  const change = useCallback((next: ReviewEvent[], fold = false) => {
    const now = Date.now();
    const joins = fold && now - lastFoldAt.current < 800;
    lastFoldAt.current = fold ? now : 0;
    setHistory((h) => (joins ? amend(h, next) : commit(h, next)));
    setDirty(true);
  }, []);

  const undo = () => {
    setHistory(undoStep);
    setSelected(null);
    setDirty(true);
  };
  const redo = () => {
    setHistory(redoStep);
    setSelected(null);
    setDirty(true);
  };

  /** The review has to EXIST on the server for this, and it does -- the editor is only ever
   * opened on a saved review. Unsaved marks are a separate thing and are not implied by
   * prescribing a drill, so this deliberately does not save them first. */
  async function addCorrective(exerciseId: number) {
    try {
      await apiRequest("POST", `${base}/${reviewId}/corrective`, { exerciseId });
      toast.success(t("Added to their next training day"));
    } catch (err) {
      // The server says which of the real refusals this is ("no upcoming training day", "not
      // about an athlete"), and those are the useful sentences -- not a generic failure.
      toast.error(err instanceof Error ? err.message : t("Couldn't add that corrective."));
    }
  }

  // VOICE-OVER. While recording, the coach's marks AND what they do to the clip are logged
  // against the speech's clock -- see shared/video-review.ts and review-recording.ts.
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const recStartedAtMs = useRef(0);
  const recStartVideoT = useRef(0);
  const audioElapsed = () => (Date.now() - recStartedAtMs.current) / 1000;
  const videoNow = () => videoRef.current?.currentTime ?? 0;

  /** Logs what the coach just did to the clip, when a voice-over is being recorded. */
  function logTransport(did: RecordedAction) {
    if (!recording) return;
    const at = audioElapsed();
    const logged = transportEvents(did, at, videoNow());
    if (logged.length === 0) return;
    setHistory((h) => {
      // Dragging the scrub bar is one jump, not sixty: a jump within a fifth of a second of the
      // last one replaces it.
      // The newest entry on the speech's clock (the list also holds marks on the video's).
      let lastSpoken = -1;
      for (let i = h.present.length - 1; i >= 0 && lastSpoken < 0; i--) {
        if (h.present[i].payload.clock === "audio") lastSpoken = i;
      }
      const last = lastSpoken >= 0 ? h.present[lastSpoken] : null;
      const dragging = did.action === "seek" && last?.payload.kind === "scrub" && at - last.t < 0.2;
      const kept = dragging ? h.present.filter((_, i) => i !== lastSpoken) : h.present;
      return amend(h, inTimeOrder([...kept, ...logged]));
    });
    setDirty(true);
  }

  // --- the clock, the second clip and the painting -----------------------------------------

  // In-progress gestures, in refs: they update on every pointer move, and re-rendering React
  // sixty times a second to draw a line is wasteful.
  const drag = useRef<{ side: Side; from: Pt; points: Pt[] } | null>(null);
  const moving = useRef<{ side: Side; from: Pt; at: Pt; mark: ReviewEvent } | null>(null);
  const panning = useRef<{ side: Side; fromFrame: Pt; view: ReviewView } | null>(null);
  const pinch = useRef<{ side: Side; distance: number; mid: Pt; view: ReviewView } | null>(null);
  const pointers = useRef(new Map<number, Pt>());
  const anglePoints = useRef<{ side: Side; pts: Pt[] } | null>(null);

  // Through every matched moment the compare tool saved; with none it is the one offset.
  const savedMarks = { syncL, syncR, points: saved?.syncPoints ?? undefined };
  const rightTimeFor = (leftT: number) => savedRightTime(leftT, savedMarks);
  const speedLogTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        // Loop a section: back to the in mark on crossing the out mark.
        const back = v.paused ? null : loopJump(savedLoop, lastTickT.current, v.currentTime);
        if (back != null) v.currentTime = back;
        lastTickT.current = back ?? v.currentTime;
        setTime(v.currentTime);
        if (Number.isFinite(v.duration)) setDuration(v.duration);
        const r = videos.right.current;
        if (r && rightClip) {
          const want = rightTimeFor(v.currentTime);
          if (Math.abs(r.currentTime - want) > 0.08 && want >= 0 && want <= (r.duration || 0)) r.currentTime = want;
          // Between two matched moments the second clip runs faster or slower than the first.
          const stretched = savedRightRate(v.currentTime, v.playbackRate, savedMarks);
          if (stretched != null && Math.abs(r.playbackRate - stretched) > 0.005) r.playbackRate = stretched;
        }
        paint("left", v.currentTime);
        if (rightClip) paint("right", v.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function clipAspectOf(side: Side): number {
    const v = videos[side].current;
    return v && v.videoWidth > 0 && v.videoHeight > 0 ? v.videoWidth / v.videoHeight : 9 / 16;
  }

  function paint(side: Side, now: number) {
    const view = views[side];
    const stage = stageContext(canvases[side].current, view.zoom);
    if (!stage) return;
    const { ctx } = stage;
    const b: Box = { width: stage.width, height: stage.height, flip: view.flip, rotate: view.rotate, unit };
    drawGrid(ctx, b, view.grid);
    const clipNow = side === "left" ? now : rightTimeFor(now);
    const frame = view.skeleton ? nearestSkeletonFrame(skeletons[side].frames, clipNow) : null;
    if (frame) {
      drawSkeleton(ctx, frame.landmarks, b.width, b.height, {
        transform: (x, y) => {
          const d = clipToDisplay({ x, y }, view);
          return { x: d.x * b.width, y: d.y * b.height };
        },
      });
    }
    const visible = visibleForReplay(events, { videoT: now, audioT: recording ? audioElapsed() : null }, side);
    const mv = moving.current;
    for (const e of visible) {
      // The mark being dragged is painted where the pointer has taken it.
      if (mv && mv.mark === e) {
        const moved = { ...e, payload: movedPayload(e.payload, mv.at.x - mv.from.x, mv.at.y - mv.from.y) };
        drawEvents(ctx, [moved], b, frame);
        drawSelection(ctx, moved, b, frame);
      } else {
        drawEvents(ctx, [e], b, frame);
        if (selected === e) drawSelection(ctx, e, b, frame);
      }
    }
    // The mark being drawn right now, painted from the same code path so what the coach sees
    // while drawing is exactly what lands in the log.
    const d = drag.current;
    if (d && d.side === side) {
      const preview = previewPayload(d, side);
      if (preview) drawEvents(ctx, [{ t: now, side, payload: preview }], b, frame);
    }
    const ap = anglePoints.current;
    if (ap && ap.side === side && ap.pts.length > 0) {
      const dots: ReviewEvent[] = ap.pts.map((q) => ({ t: now, side, payload: { kind: "circle", center: q, radius: 0.008, color } }));
      if (ap.pts.length === 2) dots.push({ t: now, side, payload: { kind: "line", from: ap.pts[0], to: ap.pts[1], color } });
      drawEvents(ctx, dots, b, frame);
    }
  }

  function previewPayload(d: NonNullable<typeof drag.current>, side: Side): ReviewEventPayload | null {
    const to = d.points[d.points.length - 1] ?? d.from;
    switch (tool) {
      case "stroke":
        return { kind: "stroke", points: d.points, color };
      case "arrow":
        return { kind: "arrow", from: d.from, to, color };
      case "line":
        return { kind: "line", from: d.from, to, color };
      case "box":
        return { kind: "box", from: d.from, to, color };
      case "circle": {
        // A share of the clip's smaller edge, as review-draw.ts paints it.
        const aspect = clipAspectOf(side);
        const r = Math.hypot((to.x - d.from.x) * aspect, to.y - d.from.y) / Math.min(aspect, 1);
        return { kind: "circle", center: d.from, radius: r, color };
      }
      case "calibration":
        return { kind: "ruler", from: d.from, to, color };
      case "measure": {
        const cal = latestCalibration(events, side);
        const scale = cal ? cmPerUnit(cal, clipAspectOf(side)) : null;
        if (scale == null) return { kind: "ruler", from: d.from, to, color };
        return { kind: "measure", from: d.from, to, cm: measuredCm(d.from, to, scale, clipAspectOf(side)), color };
      }
      default:
        return null;
    }
  }

  // --- adding, picking, moving and deleting marks ------------------------------------------

  function addMark(payload: ReviewEventPayload, side: Side, hold?: number | null) {
    const stamp = stampFor(recording, audioElapsed(), videoNow());
    const stated = statesClock.current
      ? ({ ...payload, clock: stamp.clock, ...(stamp.videoT != null ? { videoT: stamp.videoT } : {}) } as ReviewEventPayload)
      : payload;
    const holdSeconds = hold !== undefined ? hold : STAYS_ON.includes(payload.kind) ? null : DEFAULT_MARK_HOLD_SECONDS;
    // Inserted in time order so the log stays sorted: visibleAt scans forward for the next
    // boundary and would find the wrong one otherwise, and the server returns it sorted too.
    const mark: ReviewEvent = { t: stamp.t, side, holdSeconds, payload: stated };
    change(inTimeOrder([...events, mark]));
    setSelected(mark);
  }

  function replaceMark(old: ReviewEvent, next: ReviewEvent | null) {
    change(events.flatMap((e) => (e === old ? (next ? [next] : []) : [e])));
    setSelected(next);
  }

  function setView(side: Side, patch: Partial<ReviewView>, fold = false) {
    const next = { ...views[side], ...patch };
    next.panX = clampPan(next.panX, next.zoom);
    next.panY = clampPan(next.panY, next.zoom);
    change(withView(events, side, next, statesClock.current), fold);
  }

  /** The pointer as a point of the stage's frame (0..1), where zoom and pan are measured. */
  function framePoint(side: Side, e: { clientX: number; clientY: number }): Pt {
    const frame = canvases[side].current?.parentElement?.parentElement;
    if (!frame) return { x: 0.5, y: 0.5 };
    const r = frame.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  /** The pointer as a point of the CLIP. The canvas rides inside the zoomed layer, so its
   * on-screen rectangle already carries zoom and pan. */
  function clipPoint(side: Side, e: { clientX: number; clientY: number }): Pt {
    const c = canvases[side].current;
    if (!c) return { x: 0, y: 0 };
    const r = c.getBoundingClientRect();
    return displayToClip({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }, views[side]);
  }

  function onPointerDown(side: Side, e: React.PointerEvent) {
    setMarkSide(side);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.target as Element).setPointerCapture?.(e.pointerId);

    // Two fingers: pinch to zoom, drag to pan. Whatever one finger had started is dropped.
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      drag.current = null;
      moving.current = null;
      pinch.current = {
        side,
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        mid: framePoint(side, { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }),
        view: views[side],
      };
      return;
    }

    const at = clipPoint(side, e);
    const aspect = clipAspectOf(side);

    // A modifier or the middle button pans with a mouse.
    if (e.button === 1 || e.altKey || e.shiftKey) {
      panning.current = { side, fromFrame: framePoint(side, e), view: views[side] };
      return;
    }

    if (tool === "select") {
      const visible = visibleForReplay(events, { videoT: videoNow(), audioT: null }, side).filter((m) => m.side === side);
      const hit = pickMark(visible, at, aspect, e.pointerType === "touch" ? PICK_RADIUS_TOUCH : PICK_RADIUS_MOUSE);
      if (hit >= 0) {
        setSelected(visible[hit]);
        moving.current = { side, from: at, at, mark: visible[hit] };
      } else {
        setSelected(null);
        // Nothing under the pointer: on a zoomed clip a drag moves the picture.
        if (views[side].zoom > 1) panning.current = { side, fromFrame: framePoint(side, e), view: views[side] };
      }
      return;
    }
    if (tool === "text") {
      const text = window.prompt(t("Label"));
      if (text?.trim()) addMark({ kind: "text", at, text: text.trim().slice(0, 280), color }, side);
      return;
    }
    if (tool === "guideV" || tool === "guideH") {
      // With the skeleton on, a line dropped on a joint follows that joint through the lift.
      const frame = views[side].skeleton
        ? nearestSkeletonFrame(skeletons[side].frames, side === "left" ? videoNow() : rightTimeFor(videoNow()))
        : null;
      const joint = nearestLandmark(frame?.landmarks, at, aspect);
      addMark(
        {
          kind: "guide",
          orientation: tool === "guideV" ? "vertical" : "horizontal",
          at: tool === "guideV" ? at.x : at.y,
          joint: joint >= 0 ? joint : null,
          color,
        },
        side,
      );
      return;
    }
    if (tool === "jointAngle") {
      const frame = nearestSkeletonFrame(skeletons[side].frames, side === "left" ? videoNow() : rightTimeFor(videoNow()));
      if (!views[side].skeleton || !frame) {
        toast.message(t("Turn the skeleton on first, then tap a joint."));
        return;
      }
      const found = nearestJointAngle(frame.landmarks, at, aspect);
      if (!found) {
        toast.message(t("Tap an elbow, shoulder, hip, knee or ankle on the skeleton."));
        return;
      }
      addMark({ kind: "trackedAngle", joints: found.joints, color }, side);
      return;
    }
    if (tool === "angle") {
      // Three taps: one end, the joint, the other end.
      const ap = anglePoints.current && anglePoints.current.side === side ? anglePoints.current : { side, pts: [] as Pt[] };
      ap.pts.push(at);
      anglePoints.current = ap;
      if (ap.pts.length === 3) {
        const [a, vertex, b] = ap.pts;
        anglePoints.current = null;
        addMark({ kind: "angle", vertex, a, b, degrees: angleDegrees(vertex, a, b, aspect), color }, side);
      }
      return;
    }
    drag.current = { side, from: at, points: [at] };
  }

  function onPointerMove(side: Side, e: React.PointerEvent) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pz = pinch.current;
    if (pz && pointers.current.size >= 2) {
      const [a, b] = Array.from(pointers.current.values());
      const mid = framePoint(side, { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      const zoomed = zoomAbout(pz.view, (pz.view.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pz.distance, pz.mid);
      setView(pz.side, { zoom: zoomed.zoom, panX: zoomed.panX + (mid.x - pz.mid.x), panY: zoomed.panY + (mid.y - pz.mid.y) }, true);
      return;
    }
    const pn = panning.current;
    if (pn) {
      const f = framePoint(pn.side, e);
      setView(pn.side, { panX: pn.view.panX + (f.x - pn.fromFrame.x), panY: pn.view.panY + (f.y - pn.fromFrame.y) }, true);
      return;
    }
    if (moving.current) {
      moving.current.at = clipPoint(side, e);
      return;
    }
    if (drag.current) drag.current.points.push(clipPoint(side, e));
  }

  function onPointerUp(side: Side, e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null;
      return;
    }
    if (panning.current) {
      panning.current = null;
      return;
    }
    const mv = moving.current;
    moving.current = null;
    if (mv) {
      const dx = mv.at.x - mv.from.x;
      const dy = mv.at.y - mv.from.y;
      // A tap picks; only a real drag moves.
      if (Math.hypot(dx, dy) > 0.004) replaceMark(mv.mark, { ...mv.mark, payload: movedPayload(mv.mark.payload, dx, dy) });
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    // A tap with no movement is not a drawing. Without this every stray touch on the canvas
    // becomes a zero-length line in the log that renders as nothing and cannot be seen to undo.
    const last = d.points[d.points.length - 1];
    if (Math.hypot(last.x - d.from.x, last.y - d.from.y) < 0.01 && tool !== "stroke") return;
    if (tool === "stroke" && d.points.length < 2) return;
    if (tool === "calibration") {
      const typed = window.prompt(
        unit === "in"
          ? t("How long is the thing under that line, in inches? A 45 lb plate is 17.7 inches across.")
          : t("How long is the thing under that line, in centimetres? A 20 kg plate is 45 cm across."),
      );
      const cm = typed ? typedLengthToCm(typed, unit) : null;
      if (cm == null) {
        if (typed) toast.error(t("That was not a length. Type a number, such as 17.7."));
        return;
      }
      addMark({ kind: "calibration", from: d.from, to: last, cm, color }, side);
      setTool("measure");
      return;
    }
    if (tool === "measure" && !latestCalibration(events, side)) {
      // Nothing to measure against yet. Say what to do; the line is not kept as a guess.
      toast.message(t("Set the scale first: draw a line over something whose length you know."));
      setTool("calibration");
      return;
    }
    const payload = previewPayload(d, side);
    if (payload) addMark(payload, side);
  }

  // --- playback -----------------------------------------------------------------------------

  function play() {
    const v = videoRef.current;
    if (!v) return;
    // Play pressed at or past the end of the loop starts the loop again.
    if (savedLoop && v.currentTime >= savedLoop.to) seekTo(savedLoop.from);
    v.playbackRate = speed;
    void v.play().catch(() => {});
    const r = videos.right.current;
    if (r && rightClip) {
      r.playbackRate = speed;
      void r.play().catch(() => {});
    }
    setPlaying(true);
    logTransport({ action: "play", rate: speed });
    watchFrameRate();
  }
  function pause() {
    videoRef.current?.pause();
    videos.right.current?.pause();
    setPlaying(false);
    logTransport({ action: "pause" });
  }
  function seekTo(to: number) {
    const v = videoRef.current;
    if (!v) return;
    const clamped = Math.min(Math.max(0, to), Number.isFinite(v.duration) ? v.duration : to);
    v.currentTime = clamped;
    const r = videos.right.current;
    if (r && rightClip) r.currentTime = Math.max(0, rightTimeFor(clamped));
    logTransport({ action: "seek", to: clamped });
  }
  function changeSpeed(rate: number) {
    setSpeed(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
    if (videos.right.current) videos.right.current.playbackRate = rate;
    // A drag of the slider is one change of speed, not a hundred: what is recorded under a
    // voice-over is where the slider came to rest.
    if (speedLogTimer.current) clearTimeout(speedLogTimer.current);
    speedLogTimer.current = setTimeout(() => logTransport({ action: "speed", rate, playing }), 150);
  }
  function step(direction: 1 | -1) {
    if (playing) pause();
    seekTo(stepFrame(videoNow(), direction, fps.current, duration || null));
  }
  /** The frame wheel: whole frames, both clips (the second follows through the link). */
  function jog(frames: number) {
    if (playing) pause();
    seekTo(stepFrames(videoNow(), frames, fps.current, duration || null));
  }

  /** The clip's own frame rate, where the browser will say; frame step uses 1/30 s until then. */
  function watchFrameRate() {
    const v = videoRef.current as VideoWithFrameCallback | null;
    if (!v || fps.current != null || typeof v.requestVideoFrameCallback !== "function") return;
    let first: { presentedFrames: number; mediaTime: number } | null = null;
    const tick = (_now: number, meta: { presentedFrames: number; mediaTime: number }) => {
      if (!first) first = meta;
      else {
        const rate = estimateFps(first, meta);
        if (rate) {
          fps.current = rate;
          return;
        }
      }
      if (videoRef.current === v && !v.paused) v.requestVideoFrameCallback!(tick);
    };
    v.requestVideoFrameCallback(tick);
  }

  function setLoop(ends: { loopFrom?: number | null; loopTo?: number | null }) {
    setView("left", ends);
  }

  function markStopwatch() {
    const now = videoNow();
    if (stopwatchIn == null) {
      setStopwatchIn(now);
      return;
    }
    const mark = stopwatchMark(stopwatchIn, now, markSide, color, statesClock.current);
    setStopwatchIn(null);
    if (!mark) return;
    change(inTimeOrder([...events, mark]));
    setSelected(mark);
  }

  // --- keys ---------------------------------------------------------------------------------

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (mod || e.altKey) return;
    if (e.key === " ") {
      e.preventDefault();
      if (playing) pause();
      else play();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    } else if (e.key === "[") {
      setLoop({ loopFrom: videoNow() });
    } else if (e.key === "]") {
      setLoop({ loopTo: videoNow() });
    } else if ((e.key === "Delete" || e.key === "Backspace") && selected) {
      e.preventDefault();
      replaceMark(selected, null);
    } else if (/^[1-9]$/.test(e.key)) {
      const picked = TOOLS[Number(e.key) - 1];
      if (picked) setTool(picked.id);
    }
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // The wheel zooms about the pointer (the stage attaches it natively, so the page does not
  // scroll under the clip).
  const onWheel = (side: Side) => (e: WheelEvent) => {
    e.preventDefault();
    setView(side, zoomAbout(views[side], views[side].zoom * Math.exp(-e.deltaY * 0.0015), framePoint(side, e)), true);
  };

  // --- voice-over ---------------------------------------------------------------------------

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunks.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      mr.onstop = () => {
        // Every track stopped, or iOS leaves the microphone indicator on after the dialog
        // closes and the coach reasonably concludes the app is still listening.
        stream.getTracks().forEach((t2) => t2.stop());
        void uploadTake(new Blob(chunks.current, { type: mr.mimeType || "audio/webm" }));
      };
      // A new recording replaces the one before it, so the marks and moves that belonged to the
      // old speech go with it (one undo brings them back). From here every entry states its clock.
      statesClock.current = true;
      change(logForNewRecording(events));
      recStartedAtMs.current = Date.now();
      recStartVideoT.current = videoNow();
      mr.start();
      recorder.current = mr;
      setRecording(true);
      // The narration runs over the lift, so playback starts with it, at the speed chosen. The
      // opening speed is logged at the first instant of the speech, so replay starts at it too.
      const v = videoRef.current;
      if (v) {
        v.playbackRate = speed;
        void v.play().catch(() => {});
      }
      setPlaying(true);
      setHistory((h) =>
        amend(h, inTimeOrder([...h.present, ...transportEvents({ action: "play", rate: speed }, 0, recStartVideoT.current)])),
      );
    } catch {
      // A refused permission is the common case, not an error worth a stack trace.
      toast.error(t("Forge needs microphone access to record a voice-over."));
    }
  }

  // Leaving the screen any other way (the page navigating, the parent unmounting) stops the
  // recorder too, so the microphone is never left open.
  useEffect(
    () => () => {
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      recorder.current = null;
    },
    [],
  );

  function stopRecording() {
    recorder.current?.stop();
    recorder.current = null;
    setRecording(false);
    videoRef.current?.pause();
    videos.right.current?.pause();
    setPlaying(false);
  }

  async function uploadTake(blob: Blob) {
    try {
      const form = new FormData();
      // The extension is decided server-side from the mimetype; the name is only a label.
      form.append("audio", blob, "voice-over");
      form.append("startAt", String(recStartVideoT.current));
      const res = await fetch(resolveApiUrl(`${base}/${reviewId}/audio`), {
        method: "POST",
        body: form,
        credentials: "include",
        // The iPhone app signs in with a token, not the cookie: without it this upload is a 401.
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(t("Voice-over saved. Press Save to keep the marks you made while talking."));
      onSaved?.();
    } catch {
      toast.error(t("Couldn't save the voice-over. The drawings you made are still here."));
    }
  }

  async function save() {
    setSaving(true);
    try {
      await apiRequest("PUT", `${base}/${reviewId}/events`, {
        events: events.map((e) => ({
          t: Math.max(0, e.t),
          side: e.side,
          holdSeconds: e.holdSeconds != null && e.holdSeconds > 0 ? e.holdSeconds : undefined,
          payload: e.payload,
        })),
      });
      setDirty(false);
      toast.success(t("Review saved"));
      onSaved?.();
    } catch {
      // Left dirty on purpose: the marks stay on screen and the button stays live, so a failed
      // save is a retry rather than lost work.
      toast.error(t("Couldn't save the review. Your drawings are still here, try again."));
    } finally {
      setSaving(false);
    }
  }

  async function toggleShare() {
    const next = !shared;
    try {
      await apiRequest("PATCH", `${base}/${reviewId}`, isCoach ? { shared: next } : { sentToCoach: next });
      setShared(next);
      toast.success(
        isCoach
          ? next
            ? t("Shared with the athlete")
            : t("No longer shared")
          : next
            ? t("Sent to your coach")
            : t("Taken back from your coach"),
      );
      onSaved?.();
    } catch {
      toast.error(t("Couldn't change who can see this review."));
    }
  }

  const marks = useMemo(() => events.filter((e) => isDrawing(e.payload.kind)), [events]);
  const marksHere = useMemo(
    () => visibleForReplay(events, { videoT: time, audioT: null }).length,
    [events, time],
  );

  // CLOSING NEVER DROPS WORK SILENTLY. A voice-over still recording is stopped first, which
  // saves the take (the microphone used to stay open behind the closed dialog); marks that are
  // not saved are named, and the coach chooses.
  function requestClose(next: boolean) {
    if (next) return onOpenChange(true);
    if (recording) stopRecording();
    if (dirty && !window.confirm(t("You have marks that are not saved. Close without saving them?"))) return;
    onOpenChange(false);
  }

  const stageProps = (side: Side) => ({
    className: cn("touch-none", tool === "select" ? "cursor-default" : "cursor-crosshair"),
    onPointerDown: (e: React.PointerEvent) => onPointerDown(side, e),
    onPointerMove: (e: React.PointerEvent) => onPointerMove(side, e),
    onPointerUp: (e: React.PointerEvent) => onPointerUp(side, e),
    onPointerCancel: (e: React.PointerEvent) => onPointerUp(side, e),
    "data-testid": `review-canvas-${side}`,
  });

  const skeletonLine = (side: Side) => {
    const s = skeletons[side];
    if (!views[side].skeleton) return null;
    if (s.status === "reading")
      return (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid={`skeleton-status-${side}`}>
          <Loader2 className="h-3 w-3 animate-spin" />
          {t("Reading the clip for a skeleton: {percent}%", { percent: Math.round(s.progress * 100) })}
        </p>
      );
    if (s.status === "none")
      return <p className="text-xs text-muted-foreground" data-testid={`skeleton-status-${side}`}>{t("No person was found in this clip, so there is no skeleton to draw.")}</p>;
    if (s.status === "failed")
      return <p className="text-xs text-muted-foreground" data-testid={`skeleton-status-${side}`}>{t("The skeleton could not be read on this device. Every other tool still works.")}</p>;
    return null;
  };

  const viewControls = (side: Side) => {
    const view = views[side];
    return (
      <div className="flex flex-wrap items-center gap-1" data-testid={`view-controls-${side}`}>
        {rightClip && <span className="w-full text-[11px] font-medium text-muted-foreground">{side === "left" ? t("First clip") : t("Second clip")}</span>}
        <Button size="sm" variant={view.skeleton ? "default" : "outline"} onClick={() => setView(side, { skeleton: !view.skeleton })} aria-pressed={!!view.skeleton} title={t("Skeleton")}>
          <PersonStanding className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{t("Skeleton")}</span>
        </Button>
        <Button
          size="sm"
          variant={view.grid !== "off" ? "default" : "outline"}
          onClick={() => setView(side, { grid: view.grid === "off" ? "thirds" : view.grid === "thirds" ? "fine" : "off" })}
          title={t("Grid")}
        >
          <Grid3x3 className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{view.grid === "off" ? t("Grid") : view.grid === "thirds" ? t("Grid: thirds") : t("Grid: fine")}</span>
        </Button>
        <Button size="sm" variant={view.flip ? "default" : "outline"} onClick={() => setView(side, { flip: !view.flip })} aria-pressed={view.flip} title={t("Flip")}>
          <FlipHorizontal2 className="h-3.5 w-3.5" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setView(side, { rotate: ((view.rotate + 90) % 360) as ReviewView["rotate"] })} title={t("Turn a quarter turn")}>
          <RotateCw className="h-3.5 w-3.5" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setView(side, zoomAbout(view, view.zoom / 1.5, { x: 0.5, y: 0.5 }))} disabled={view.zoom <= 1} title={t("Zoom out")}>
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setView(side, zoomAbout(view, view.zoom * 1.5, { x: 0.5, y: 0.5 }))} disabled={view.zoom >= 8} title={t("Zoom in")}>
          <ZoomIn className="h-3.5 w-3.5" />
        </Button>
        {view.zoom > 1 && <span className="text-[11px] tabular-nums text-muted-foreground">{view.zoom.toFixed(1)}x</span>}
      </div>
    );
  };

  // THE SAME CONTROLS, LAID OUT TWICE (2026-12-23). On a computer the tools sit under and beside
  // the clip, as they always have. On the stage (the phone and tablet app, or a touch device held
  // sideways) the clip fills the screen and these same pieces are laid over it. Each piece is
  // built once here so neither layout can lose a tool the other has.
  const onDark = stage ? "border-white/25 bg-transparent text-white hover:bg-white/15 hover:text-white" : "";

  const clipStage = (side: Side) =>
    side === "left" ? (
      <ReviewStage
        src={clipUrl}
        label={clipLabel}
        labelClassName={stage ? BELOW_THE_TOOL_STRIP : undefined}
        className={stage ? "rounded-none" : undefined}
        view={views.left}
        videoRef={videos.left}
        canvasRef={canvases.left}
        maxHeight={stage ? "100dvh" : "var(--stage-h)"}
        canvasProps={stageProps("left")}
        onWheel={onWheel("left")}
        onEnded={() => {
          // A loop that runs to the end of the clip goes round again from there.
          const back = loopJump(savedLoop, lastTickT.current, videoNow(), true);
          if (back != null && playing) {
            seekTo(back);
            void videoRef.current?.play().catch(() => {});
            return;
          }
          videos.right.current?.pause();
          setPlaying(false);
        }}
      />
    ) : (
      <ReviewStage
        src={rightClip!.videoUrl!}
        label={rightClip!.label ?? undefined}
        // The Tools panel opens over the right of the screen: the second clip's name would sit
        // half under it, so it steps aside while the panel is open.
        labelClassName={stage ? cn(BELOW_THE_TOOL_STRIP, toolsOpen && "hidden") : undefined}
        className={stage ? "rounded-none" : undefined}
        view={views.right}
        videoRef={videos.right}
        canvasRef={canvases.right}
        maxHeight={stage ? "100dvh" : "var(--stage-h)"}
        muted
        canvasProps={stageProps("right")}
        onWheel={onWheel("right")}
      />
    );

  const transport = (
    <>
      <Button size="sm" variant="outline" className={onDark} onClick={() => step(-1)} aria-label={t("Back one frame")} title={t("Back one frame")}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button size="sm" variant="secondary" onClick={() => (playing ? pause() : play())} aria-label={playing ? t("Pause") : t("Play")} data-testid="review-play">
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </Button>
      <Button size="sm" variant="outline" className={onDark} onClick={() => step(1)} aria-label={t("Forward one frame")} title={t("Forward one frame")}>
        <ChevronRight className="h-4 w-4" />
      </Button>
      <input
        type="range"
        min={0}
        max={Math.max(duration, 0.1)}
        step={1 / 60}
        value={time}
        onChange={(e) => seekTo(Number(e.target.value))}
        className="h-1.5 min-w-[8rem] flex-1 accent-primary"
        aria-label={t("Scrub")}
        data-testid="review-scrub"
      />
      <span className={cn("w-14 text-right text-xs tabular-nums", stage ? "text-white/80" : "text-muted-foreground")}>{time.toFixed(2)}s</span>
    </>
  );

  const speedRow = (
    <div
      className={cn(
        "flex basis-full items-center gap-2",
        // On the stage the speed takes the second line of the bar on a phone and joins the first on a tablet.
        stage ? "order-last lg:order-none lg:flex-1 lg:basis-0" : "flex-wrap",
      )}
      data-testid="review-speed"
    >
      <SpeedControl speed={speed} onChange={changeSpeed} tone={stage ? "dark" : "light"} />
      <FrameWheel onFrames={jog} tone={stage ? "dark" : "light"} />
    </div>
  );

  // Every mark, where it sits in the clip. Tap one to go to it and pick it.
  const marksStrip = (
    <div
      className={cn("relative rounded", stage ? "h-4 bg-white/15" : "h-6 bg-muted/50")}
      data-testid="review-marks-strip"
      aria-label={t("Marks on the clip")}
    >
      {loop.from != null && loop.to != null && loop.to > loop.from && duration > 0 && (
        <div
          className="absolute inset-y-0 bg-primary/20"
          style={{ left: `${(loop.from / duration) * 100}%`, width: `${((loop.to - loop.from) / duration) * 100}%` }}
        />
      )}
      {duration > 0 &&
        marks.map((m, i) => (
          <button
            key={i}
            type="button"
            onClick={() => {
              seekTo(markVideoTime(m));
              setSelected(m);
              setTool("select");
            }}
            className={cn("absolute -translate-x-1/2 rounded-sm", stage ? "top-0.5 h-3 w-2" : "top-1 h-4 w-1.5", selected === m && "ring-2 ring-foreground")}
            style={{ left: `${Math.min(100, (markVideoTime(m) / duration) * 100)}%`, backgroundColor: "color" in m.payload ? m.payload.color : "#ffffff" }}
            aria-label={t("Go to the mark at {seconds} seconds", { seconds: markVideoTime(m).toFixed(1) })}
          />
        ))}
      {duration > 0 && (
        <div className={cn("pointer-events-none absolute inset-y-0 w-px", stage ? "bg-white" : "bg-foreground")} style={{ left: `${(time / duration) * 100}%` }} />
      )}
    </div>
  );

  const loopRow = (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Button size="sm" variant="outline" onClick={() => setLoop({ loopFrom: videoNow() })} title={t("Loop from here")} data-testid="review-loop-from">
        <Repeat className="h-3.5 w-3.5" /> {t("Loop from here")}
      </Button>
      <Button size="sm" variant="outline" onClick={() => setLoop({ loopTo: videoNow() })} title={t("Loop to here")} data-testid="review-loop-to">
        {t("Loop to here")}
      </Button>
      {(loop.from != null || loop.to != null) && (
        <Button size="sm" variant="ghost" onClick={() => setLoop({ loopFrom: null, loopTo: null })}>
          {t("Stop looping")}
        </Button>
      )}
      <Button size="sm" variant={stopwatchIn != null ? "default" : "outline"} onClick={markStopwatch} data-testid="review-stopwatch">
        <Timer className="h-3.5 w-3.5" /> {stopwatchIn == null ? t("Stopwatch: start here") : t("Stopwatch: stop here")}
      </Button>
      {rightClip && (
        <span className={cn("flex items-center gap-1", stage && "flex-wrap")} data-testid="review-mark-side">
          <span className="text-muted-foreground">{t("Stopwatch and cues go on")}</span>
          {(["left", "right"] as const).map((side) => (
            <Button
              key={side}
              size="sm"
              variant={markSide === side ? "default" : "outline"}
              onClick={() => setMarkSide(side)}
              aria-pressed={markSide === side}
            >
              {side === "left" ? t("First clip") : t("Second clip")}
            </Button>
          ))}
        </span>
      )}
      <span className="text-muted-foreground" data-testid="review-mark-count">
        {t.plural(marks.length, "{count} mark", "{count} marks")}
        {marksHere > 0 ? t(" ({marksHere} on screen)", { marksHere }) : ""}
      </span>
    </div>
  );

  const toolButtons = TOOLS.map((tl, i) =>
    stage ? (
      <button
        key={tl.id}
        type="button"
        onClick={() => {
          setTool(tl.id);
          anglePoints.current = null;
          // The picture is what the tool is for: the panel gets out of its way.
          setToolsOpen(false);
        }}
        aria-pressed={tool === tl.id}
        aria-label={t(tl.label)}
        title={t(tl.label)}
        data-testid={`review-tool-${tl.id}`}
        className={cn(STAGE_ICON_BUTTON, "h-8 w-8", tool === tl.id && "bg-primary text-primary-foreground hover:bg-primary")}
      >
        <tl.icon className="h-4 w-4 shrink-0" />
      </button>
    ) : (
      <Button
        key={tl.id}
        size="sm"
        variant={tool === tl.id ? "default" : "outline"}
        onClick={() => {
          setTool(tl.id);
          anglePoints.current = null;
        }}
        aria-pressed={tool === tl.id}
        title={i < 9 ? `${t(tl.label)} (${i + 1})` : t(tl.label)}
        data-testid={`review-tool-${tl.id}`}
        className="justify-center lg:justify-start"
      >
        <tl.icon className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden truncate lg:inline">{t(tl.label)}</span>
      </Button>
    ),
  );

  const colorRow = (
    <div className="flex flex-wrap items-center gap-1.5">
      {COLORS.map((c) => (
        <button
          key={c}
          onClick={() => setColor(c)}
          aria-label={t("Colour {c}", { c })}
          aria-pressed={color === c}
          className={cn("h-6 w-6 rounded-full border-2", color === c ? "border-foreground" : "border-transparent")}
          style={{ backgroundColor: c }}
        />
      ))}
      <CustomPenColor color={color} presets={COLORS} onChange={setColor} video={() => videoRef.current} />
    </div>
  );

  const clearButton = (
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        // The view stays; only the marks go. Undo brings every one back.
        change(events.filter((e) => e.payload.kind === "view"));
        setSelected(null);
      }}
      disabled={marks.length === 0}
    >
      <Trash2 className="h-3.5 w-3.5" /> {t("Clear")}
    </Button>
  );

  const selectionPanel = selected && isDrawing(selected.payload.kind) && (
    <div className="space-y-1.5 rounded-md border border-border p-2 text-xs" data-testid="review-selection">
      <p className="font-medium">{t("The mark you picked")}</p>
      <label className="flex items-center gap-2">
        <span className="text-muted-foreground">{t("Show for")}</span>
        <select
          className="h-7 rounded-md border border-input bg-background px-1"
          value={selected.holdSeconds == null ? "on" : String(selected.holdSeconds)}
          onChange={(e) =>
            replaceMark(selected, { ...selected, holdSeconds: e.target.value === "on" ? null : Number(e.target.value) })
          }
          disabled={selected.payload.kind === "stopwatch"}
          data-testid="review-hold"
        >
          {MARK_HOLD_CHOICES.map((choice) => (
            <option key={String(choice)} value={choice == null ? "on" : String(choice)}>
              {choice == null ? t("Stays on") : t.plural(choice, "{count} second", "{count} seconds")}
            </option>
          ))}
          {selected.holdSeconds != null && !MARK_HOLD_CHOICES.includes(selected.holdSeconds) && (
            <option value={String(selected.holdSeconds)}>{t("{seconds} seconds", { seconds: selected.holdSeconds.toFixed(2) })}</option>
          )}
        </select>
      </label>
      <Button size="sm" variant="outline" onClick={() => replaceMark(selected, null)} data-testid="review-delete-mark">
        <Trash2 className="h-3.5 w-3.5" /> {t("Delete this mark")}
      </Button>
    </div>
  );

  // A cue carries a COPY of its text into the event, never the cue's id: editing or deleting a
  // cue later must not change what the coach already said in a review somebody has watched.
  // cueId rides along only as provenance. The cue library is a coach's, and there is no athlete
  // equivalent: a drawer that always came back empty would be a promise the app does not keep.
  const cueDrawer = isCoach && (
    <CueDrawer
      onDrop={(cue) => addMark({ kind: "cue", text: cue.body, audioUrl: cue.audioUrl, cueId: cue.id, color }, markSide)}
    />
  );

  const coachRow = (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* Coach-only for now: there is no self-review audio route, and drawing a button
          that always fails is worse than not drawing one. */}
      {isCoach && (
        <Button size="sm" variant={recording ? "destructive" : "outline"} onClick={() => (recording ? stopRecording() : void startRecording())}>
          {recording ? <StopIcon className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          {recording ? t("Stop") : t("Voice-over")}
        </Button>
      )}
      {/* Coach-only: prescribing work is the coach's job. From the review straight to the
          athlete's next session. It writes a per-athlete corrective, never an edit to the
          shared program day -- see addCorrectiveFromReview in storage.ts. */}
      {isCoach && (
        <Button size="sm" variant="outline" onClick={() => setPickingCorrective(true)}>
          <ClipboardPlus className="h-3.5 w-3.5" /> {t("Add a corrective")}
        </Button>
      )}
    </div>
  );

  const shareRow = (
    <div className="flex flex-wrap items-center gap-1.5">
      {canSend && (
        <Button size="sm" variant={shared ? "default" : "outline"} onClick={() => void toggleShare()}>
          <Share2 className="h-3.5 w-3.5" />{" "}
          {isCoach ? (shared ? t("Shared") : t("Share")) : shared ? t("Sent") : t("Send to coach")}
        </Button>
      )}
      <Button size="sm" onClick={() => void save()} disabled={saving || !dirty} data-testid="review-save">
        <Save className="h-3.5 w-3.5" /> {saving ? t("Saving...") : t("Save")}
      </Button>
    </div>
  );

  // A length here is the coach's own measurement: it comes from a line they drew and a number
  // they typed, and it holds only for things as far from the lens as the thing they set the
  // scale on. Said on the screen that makes it.
  const measureNote = events.some((e) => e.payload.kind === "calibration" || e.payload.kind === "measure") && (
    <p className="text-xs text-muted-foreground" data-testid="review-measure-note">
      {t(
        "Lengths here are your own measurement, from the scale you set. They hold for things the same distance from the camera as the thing you measured the scale on.",
      )}
    </p>
  );

  const correctivePicker = (
    <ExercisePickerDialog
      open={pickingCorrective}
      onOpenChange={setPickingCorrective}
      correctivesOnly
      title={t("Add a corrective from this review")}
      onSelect={(exercise) => {
        setPickingCorrective(false);
        void addCorrective(exercise.id);
      }}
    />
  );

  if (stage) {
    const skeletonNotice = skeletonLine("left") || (rightClip ? skeletonLine("right") : null);
    return (
      <Dialog open={open} onOpenChange={requestClose}>
        <DialogContent hideClose aria-describedby={undefined} className={STAGE_DIALOG_CLASS} data-testid="review-editor-stage">
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <div className={cn("absolute inset-0 grid", rightClip ? "grid-cols-2" : "grid-cols-1")} data-testid="stage-clips">
            <StageCell>{clipStage("left")}</StageCell>
            {rightClip && <StageCell>{clipStage("right")}</StageCell>}
          </div>
          <VideoStageChrome
            hidden={chromeHidden}
            onHiddenChange={setChromeHidden}
            onClose={() => requestClose(false)}
            panelOpen={toolsOpen}
            onPanelOpenChange={setToolsOpen}
            notice={skeletonNotice}
            top={
              // The drawing tools stay within reach while the picture is drawn on: a strip one
              // button high, with undo beside it.
              <div
                className="pointer-events-auto inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-black/60 p-0.5 backdrop-blur"
                data-testid="review-tools"
              >
                {toolButtons}
                <span className="mx-0.5 h-5 w-px shrink-0 bg-white/25" aria-hidden />
                <span className="h-4 w-4 shrink-0 rounded-full border border-white/60" style={{ backgroundColor: color }} aria-hidden />
                <button type="button" className={cn(STAGE_ICON_BUTTON, "h-8 w-8")} onClick={undo} disabled={!canUndo(history)} aria-label={t("Undo")} title={t("Undo")} data-testid="review-undo">
                  <Undo2 className="h-4 w-4" />
                </button>
                <button type="button" className={cn(STAGE_ICON_BUTTON, "h-8 w-8")} onClick={redo} disabled={!canRedo(history)} aria-label={t("Redo")} title={t("Redo")} data-testid="review-redo">
                  <Redo2 className="h-4 w-4" />
                </button>
                {selected && isDrawing(selected.payload.kind) && (
                  <button
                    type="button"
                    className={cn(STAGE_ICON_BUTTON, "h-8 w-8")}
                    onClick={() => replaceMark(selected, null)}
                    aria-label={t("Delete this mark")}
                    title={t("Delete this mark")}
                    data-testid="review-delete-mark-quick"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  className={cn(STAGE_ICON_BUTTON, "h-8 w-8", dirty && "text-primary")}
                  onClick={() => void save()}
                  disabled={saving || !dirty}
                  aria-label={saving ? t("Saving...") : t("Save")}
                  title={t("Save")}
                  data-testid="review-save-quick"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                </button>
              </div>
            }
            panel={
              <>
                {shareRow}
                {colorRow}
                {viewControls("left")}
                {rightClip && viewControls("right")}
                <div className="flex flex-wrap items-center gap-1.5">{clearButton}</div>
                {selectionPanel}
                {loopRow}
                {cueDrawer}
                {coachRow}
                {skeletonLine("left")}
                {rightClip && skeletonLine("right")}
                {measureNote}
                <CameraMetricCaveat variant="inline" />
              </>
            }
            bar={
              <div className="space-y-1">
                {marksStrip}
                <div className="flex flex-wrap items-center gap-2">
                  {transport}
                  {speedRow}
                  <StageToolsButton open={toolsOpen} onOpenChange={setToolsOpen} />
                </div>
              </div>
            }
          />
        </DialogContent>
        {correctivePicker}
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className="max-h-[96vh] max-w-[min(96vw,1500px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
          {/* The clip, large, with the transport and the marks strip under it. */}
          <div className="min-w-0 space-y-2">
            {/* On a phone the clip stays in view while the tools under it scroll, so a tool can be
                picked and used without scrolling back up to the picture. */}
            <div
              className={cn(
                "sticky top-0 z-10 grid gap-2 bg-background [--stage-h:42vh] lg:static lg:[--stage-h:min(64vh,760px)]",
                rightClip ? "grid-cols-2" : "grid-cols-1",
              )}
            >
              {clipStage("left")}
              {rightClip && clipStage("right")}
            </div>
            {skeletonLine("left")}
            {rightClip && skeletonLine("right")}

            <div className="flex flex-wrap items-center gap-2">
              {transport}
              {speedRow}
            </div>

            {marksStrip}

            {loopRow}
          </div>

          {/* The tools: a side column on a computer, under the clip on a phone. */}
          <div className="space-y-3">
            <div className="grid grid-cols-7 gap-1 lg:grid-cols-2" data-testid="review-tools">
              {toolButtons}
            </div>

            {colorRow}

            {viewControls("left")}
            {rightClip && viewControls("right")}

            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={undo} disabled={!canUndo(history)} data-testid="review-undo">
                <Undo2 className="h-3.5 w-3.5" /> {t("Undo")}
              </Button>
              <Button size="sm" variant="outline" onClick={redo} disabled={!canRedo(history)} data-testid="review-redo">
                <Redo2 className="h-3.5 w-3.5" /> {t("Redo")}
              </Button>
              {clearButton}
            </div>

            {selectionPanel}

            {cueDrawer}

            {coachRow}

            {shareRow}

            {measureNote}
            <p className="hidden text-[11px] text-muted-foreground lg:block">
              {t("Keys: space plays, the arrow keys step a frame, [ and ] set the loop, 1 to 9 pick a tool, Delete removes the picked mark. Scroll to zoom; hold Shift and drag to move the picture.")}
            </p>
            <CameraMetricCaveat variant="inline" />
          </div>
        </div>
      </DialogContent>
      {correctivePicker}
    </Dialog>
  );
}
