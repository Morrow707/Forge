import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Columns2,
  FlipHorizontal2,
  Layers,
  Link2,
  Link2Off,
  Pause,
  Play,
  StepBack,
  StepForward,
  VideoOff,
  X,
  Flag,
  Film,
  Grid3x3,
  Eye,
  EyeOff,
  SlidersHorizontal,
} from "lucide-react";
import { useStageLayout, useVideoLandscape } from "@/lib/video-landscape";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { ClipPickerDialog, type CompareClip, type CompareSubject } from "@/components/clip-picker";
import { getJson, resolveApiUrl, apiRequest } from "@/lib/queryClient";
import { toast } from "sonner";
import { VideoReviewEditorDialog } from "@/components/video-review-editor";
import { cn } from "@/lib/utils";
import { drawSkeleton, nearestSkeletonFrame } from "@/lib/skeleton-draw";
import type { PoseFrame } from "@/lib/pose-tracking";
import {
  NO_TRIM,
  trimmedTime,
  hasTrim,
  type TrimRange,
  alignableReps,
  clampTime,
  driftToleranceSeconds,
  estimateFps,
  linkedTime,
  marksForRep,
  otherSide,
  sidesToDrive,
  stepFrame,
  swapMarks,
  addMatchPoint,
  clearMatchPoints,
  followerPlaybackRate,
  linkRate,
  matchPoints,
  removeMatchPoint,
  stepFrames,
  type Side,
  type SyncMarks,
  type TransportTarget,
} from "@/lib/video-sync";
import { SpeedControl, FrameWheel } from "@/components/playback-controls";
import { useClipSkeleton } from "@/lib/use-clip-skeleton";
import { jointAngleAt, matchFromSkeletons, READOUT_JOINTS, type ReadoutJoint } from "@/lib/compare-moments";

import { useT } from "@/i18n";
export type { CompareClip, CompareSubject };

/**
 * Two clips, side by side or one over the other, with a transport that can drive either or both.
 *
 * Phase 1 of docs/video-review-plan.md. The time model is in lib/video-sync.ts (one offset from
 * two sync marks); this file is the <video> plumbing around it. Nothing here is saved -- a saved
 * review (Phase 2) will be the two clip references, the marks, the mode and overlay settings
 * below, and a timed event log against the LEFT clip's time.
 *
 * Transport rule: every play() and pause() on a <video> goes through driveSides, and driveSides
 * asks sidesToDrive which sides a control reaches. When the link is off, a control on one side
 * never touches the other. transport-respects-unlink.test.ts scans this file for that.
 */

type OverlaySettings = {
  opacity: number; // 0..100, the right clip's alpha over the left
  mirror: boolean; // flip the right clip horizontally (a left-hander against a right-hander)
  scale: number; // right clip's scale about its centre
  dx: number; // nudge, as a fraction of the frame width
  dy: number; // nudge, as a fraction of the frame height
};

const DEFAULT_OVERLAY: OverlaySettings = { opacity: 50, mirror: false, scale: 1, dx: 0, dy: 0 };
const RIGHT_SKELETON_COLOR = "#fb923c";
/** Overlay canvas is capped at this width; iOS WebView struggles compositing two 4K frames a tick. */
const MAX_CANVAS_WIDTH = 1280;

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec)) return "0:00.00";
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

/** The rectangle a (vw x vh) frame occupies inside a (cw x ch) box under object-fit: contain. */
function containRect(vw: number, vh: number, cw: number, ch: number) {
  if (!vw || !vh || !cw || !ch) return { x: 0, y: 0, w: cw, h: ch };
  const scale = Math.min(cw / vw, ch / vh);
  const w = vw * scale;
  const h = vh * scale;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

type FrameSample = { presentedFrames: number; mediaTime: number };

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: FrameSample) => void) => number;
};

function useClipFrames(clip: CompareClip | null): { frames: PoseFrame[] | null; failed: boolean; retry: () => void } {
  const inHand = clip?.skeletonFrames ?? null;
  const url = inHand ? null : (clip?.framesUrl ?? null);
  const q = useQuery<{ skeletonFrames: PoseFrame[] }>({
    queryKey: [url],
    queryFn: () => getJson(url!),
    enabled: !!url,
    staleTime: Infinity,
  });
  return {
    frames: inHand ?? (url ? (q.data?.skeletonFrames ?? null) : null),
    failed: !!url && q.isError,
    retry: () => void q.refetch(),
  };
}

export function VideoCompareDialog({
  open,
  onOpenChange,
  subject,
  initialLeft = null,
  initialRight = null,
  title = "Compare",
  sideFooter,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: CompareSubject;
  initialLeft?: CompareClip | null;
  initialRight?: CompareClip | null;
  title?: string;
  /** Extra per-side controls from the caller (set-video-review's best/worst flags). */
  sideFooter?: (clip: CompareClip, side: Side) => ReactNode;
  /** A strip across the bottom of the whole dialog, under both sides.
   *
   * The Free Agent workbench puts its session recorder here. Kept as a slot rather than built
   * in, because recording is a bought add-on and this dialog is also the coach's compare tool --
   * which has a server behind it and needs no recorder at all. */
  footer?: ReactNode;
}) {
  const t = useT();
  const [clips, setClips] = useState<{ left: CompareClip | null; right: CompareClip | null }>({
    left: initialLeft,
    right: initialRight,
  });
  // Re-seed from the caller each time the dialog opens: the workout page reopens it with the
  // flagged best/worst, and a stale pair from a previous open would be wrong. Not the
  // hydrate-in-an-effect shape -- these are props, not a query, and nothing is saved back.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setClips({ left: initialLeft, right: initialRight });
      setMarks({ syncL: 0, syncR: 0 });
    }
    wasOpen.current = open;
  }, [open, initialLeft, initialRight]);

  const [picking, setPicking] = useState<Side | null>(null);
  const [mode, setMode] = useState<"split" | "overlay">("split");
  const [overlay, setOverlay] = useState<OverlaySettings>(DEFAULT_OVERLAY);
  const [linked, setLinked] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [marks, setMarks] = useState<SyncMarks>({ syncL: 0, syncR: 0 });
  const [playing, setPlaying] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  const [times, setTimes] = useState<{ left: number; right: number }>({ left: 0, right: 0 });
  const [durations, setDurations] = useState<{ left: number; right: number }>({ left: 0, right: 0 });
  const [loadErrors, setLoadErrors] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  const [showSkeleton, setShowSkeleton] = useState(true);

  const leftVideo = useRef<HTMLVideoElement>(null);
  const rightVideo = useRef<HTMLVideoElement>(null);
  const leftCanvas = useRef<HTMLCanvasElement>(null);
  const rightCanvas = useRef<HTMLCanvasElement>(null);
  const overlayCanvas = useRef<HTMLCanvasElement>(null);
  const videoRefs = useMemo(() => ({ left: leftVideo, right: rightVideo }), []);
  const canvasRefs = useMemo(() => ({ left: leftCanvas, right: rightCanvas }), []);

  // Which side is the ruler while linked: the side the last control was aimed at. The follower
  // is corrected towards it in the animation loop.
  const [showGrid, setShowGrid] = useState(false);
  /** SIDEWAYS, WITH THE TOOLS OVER THE PICTURE (2026-12-23). In the iPhone and iPad app the
   *  screen is turned while this is open, and on any touch device held sideways the two clips
   *  fill the screen side by side. The constant controls sit in a bar over the bottom of the
   *  picture; the rest opens from Tools; the eye hides all of it to see the whole picture. */
  const stage = useStageLayout();
  useVideoLandscape(open);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [bare, setBare] = useState(false);
  const more = !stage || toolsOpen;
  /** THE SAME JOINT ON BOTH CLIPS (2026-12-23): off until the coach picks a joint. */
  const [angleJoint, setAngleJoint] = useState<ReadoutJoint | "off">("off");
  const [angles, setAngles] = useState<{ left: number | null; right: number | null }>({ left: null, right: null });
  /** A clip with no saved skeleton (an imported model lift) is read on the device, but only
   *  once something needs it: the angle readout or Auto-match. */
  const [readSkeletons, setReadSkeletons] = useState(false);
  const [autoMatchAsked, setAutoMatchAsked] = useState(false);
  /** Per side, because the two clips are different takes: the rep worth looping on one is not
   * at the same second on the other. Phase 4 polish of docs/video-review-plan.md. */
  const [trims, setTrims] = useState<{ left: TrimRange; right: TrimRange }>({
    left: NO_TRIM,
    right: NO_TRIM,
  });
  const [savingReview, setSavingReview] = useState(false);
  const [editingReview, setEditingReview] = useState<
    { id: number; title: string; clipUrl: string; clipLabel: string } | null
  >(null);

  /**
   * Keep this pairing as a review, then open the editor on it.
   *
   * The clips and the SYNC MARKS go with it: lining two takes up is most of the work, and a
   * review that lost them would make the coach do it again before they could draw anything.
   * The route is chosen by who is looking -- a coach files it against the athlete, an athlete
   * files it as their own (Phase 4b) -- and the server decides what either may do, not this.
   */
  async function saveAsReview() {
    const left = clips.left;
    if (!left) return;
    const isSelf = subject.kind === "self";
    // A REVIEW IS FILED WITH ONE ATHLETE. Comparing two athletes is what the Roster tab is for,
    // and it works; saving it was refused by the server after the tap, with the server's words.
    const subjectAthleteId = subject.kind === "roster" ? subject.athleteId : null;
    const someoneElses = [left, clips.right].some(
      (c) => c?.otherAthleteId != null && c.otherAthleteId !== subjectAthleteId,
    );
    if (someoneElses) {
      toast.message(
        t("A saved review belongs to one athlete, so both clips have to be theirs. You can still compare these two here."),
      );
      return;
    }
    setSavingReview(true);
    try {
      const body: Record<string, unknown> = {
        title: clips.right ? `${left.label} vs ${clips.right.label}` : left.label,
        // EACH CLIP SAYS WHERE IT CAME FROM. Both sides were sent as "set", and the server only
        // accepts a reference-library file when it is named as one, so a coach comparing an
        // athlete with a model lift could not save the comparison (found 2026-12-22).
        leftClip: { videoUrl: left.videoUrl, source: left.source ?? "set", label: left.label, repBreakdown: left.repBreakdown ?? null },
        rightClip: clips.right
          ? {
              videoUrl: clips.right.videoUrl,
              source: clips.right.source ?? "set",
              label: clips.right.label,
              repBreakdown: clips.right.repBreakdown ?? null,
            }
          : null,
        syncL: marks.syncL,
        syncR: marks.syncR,
        // Every matched moment, so the saved review plays stretched the way it was set up.
        syncPoints: matchPoints(marks).length >= 2 ? matchPoints(marks) : null,
        mode,
        // What Overlay looked like: without it a review saved in Overlay had no opacity, mirror,
        // size or nudge to replay with.
        // Opacity is saved as a share from 0 to 1; the slider here runs 0 to 100.
        overlaySettings: {
          opacity: overlay.opacity / 100,
          mirror: overlay.mirror,
          scale: overlay.scale,
          dx: overlay.dx,
          dy: overlay.dy,
        },
      };
      if (subject.kind === "roster") body.athleteId = subject.athleteId;
      const res = await apiRequest(
        "POST",
        isSelf ? "/api/athlete/self-reviews" : "/api/coach/video-reviews",
        body,
      );
      const saved = (await res.json()) as { id: number; title: string };
      setEditingReview({
        id: saved.id,
        title: saved.title,
        clipUrl: left.videoUrl,
        clipLabel: left.label,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't save this as a review."));
    } finally {
      setSavingReview(false);
    }
  }

  const masterRef = useRef<Side>("left");
  const lastAngleAt = useRef(0);
  // Read inside the rAF loop, which does not re-subscribe on every state change.
  const trimsRef = useRef(trims);
  trimsRef.current = trims;
  const linkedRef = useRef(linked);
  linkedRef.current = linked;
  const marksRef = useRef(marks);
  marksRef.current = marks;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const fpsRef = useRef<{ left: number | null; right: number | null }>({ left: null, right: null });
  const fpsSamples = useRef<{ left: FrameSample | null; right: FrameSample | null }>({ left: null, right: null });

  const savedLeftFrames = useClipFrames(clips.left);
  const savedRightFrames = useClipFrames(clips.right);
  const readLeft = useClipSkeleton({ videoUrl: clips.left?.videoUrl ?? null }, readSkeletons && !!clips.left && !savedLeftFrames.frames?.length);
  const readRight = useClipSkeleton({ videoUrl: clips.right?.videoUrl ?? null }, readSkeletons && !!clips.right && !savedRightFrames.frames?.length);
  const leftFrames = { ...savedLeftFrames, frames: savedLeftFrames.frames?.length ? savedLeftFrames.frames : readLeft.frames };
  const rightFrames = { ...savedRightFrames, frames: savedRightFrames.frames?.length ? savedRightFrames.frames : readRight.frames };
  // Still waiting = asked for and not yet answered. "idle" counts: the read starts a render
  // after it is asked for, and Auto-match must not decide in that gap.
  const unanswered = (status: string) => status === "idle" || status === "reading";
  const skeletonReading =
    readSkeletons &&
    ((!!clips.left && !leftFrames.frames?.length && unanswered(readLeft.status)) ||
      (!!clips.right && !rightFrames.frames?.length && unanswered(readRight.status)));
  const skeletonMissing =
    readSkeletons &&
    !skeletonReading &&
    ((!!clips.left && !leftFrames.frames?.length) || (!!clips.right && !rightFrames.frames?.length));
  const framesRef = useRef<{ left: PoseFrame[] | null; right: PoseFrame[] | null }>({ left: null, right: null });
  framesRef.current = { left: leftFrames.frames, right: rightFrames.frames };
  const angleJointRef = useRef(angleJoint);
  angleJointRef.current = angleJoint;
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const showSkeletonRef = useRef(showSkeleton);
  showSkeletonRef.current = showSkeleton;

  const video = useCallback((side: Side) => videoRefs[side].current, [videoRefs]);
  const durationOf = useCallback((side: Side) => {
    const v = videoRefs[side].current;
    return v && Number.isFinite(v.duration) ? v.duration : null;
  }, [videoRefs]);

  const seekSide = useCallback(
    (side: Side, t: number) => {
      const v = videoRefs[side].current;
      if (!v) return;
      const clamped = clampTime(t, durationOf(side));
      v.currentTime = clamped;
      setTimes((prev) => (prev[side] === clamped ? prev : { ...prev, [side]: clamped }));
    },
    [videoRefs, durationOf],
  );

  /** THE ONLY PLACE A <video> IS PLAYED OR PAUSED. See the file comment. */
  function driveSides(target: TransportTarget, action: "play" | "pause") {
    const sides = sidesToDrive(target, linked);
    const master: Side = target === "both" ? "left" : target;
    masterRef.current = master;
    if (action === "play" && sides.length === 2) {
      // Put the follower where the link says before both start, so they start together.
      const follower = otherSide(master);
      const m = video(master);
      if (m) seekSide(follower, linkedTime(master, m.currentTime, marks, durationOf(follower)));
    }
    for (const side of sides) {
      const v = videoRefs[side].current;
      if (!v) continue;
      if (action === "play") {
        void v.play().catch(() => {});
      } else {
        v.pause();
      }
    }
  }

  function scrub(target: TransportTarget, t: number) {
    const master: Side = target === "both" ? "left" : target;
    masterRef.current = master;
    seekSide(master, t);
    const sides = sidesToDrive(target, linked);
    if (sides.length === 2) {
      const follower = otherSide(master);
      seekSide(follower, linkedTime(master, clampTime(t, durationOf(master)), marks, durationOf(follower)));
    }
  }

  function step(target: TransportTarget, direction: 1 | -1) {
    driveSides(target, "pause");
    const master: Side = target === "both" ? "left" : target;
    const v = video(master);
    if (!v) return;
    scrub(target, stepFrame(v.currentTime, direction, fpsRef.current[master], durationOf(master)));
  }

  /** The frame wheel: whole frames on both clips (or the one the link leaves alone). */
  function jog(frames: number) {
    const target: TransportTarget = clips.left && clips.right ? "both" : clips.left ? "left" : "right";
    driveSides(target, "pause");
    const master: Side = target === "both" ? "left" : target;
    const v = video(master);
    if (!v) return;
    scrub(target, stepFrames(v.currentTime, frames, fpsRef.current[master], durationOf(master)));
  }

  /** One sync mark is one offset; setting it puts any matched moments away. */
  function markSync(side: Side) {
    const v = video(side);
    if (!v) return;
    setMarks((prev) =>
      side === "left" ? { syncL: v.currentTime, syncR: prev.syncR } : { syncL: prev.syncL, syncR: v.currentTime },
    );
  }

  /** "These two frames are the same moment." With two or more, the right clip is stretched
   *  between them so both reach each moment together. */
  function matchThisMoment() {
    const l = video("left");
    const r = video("right");
    if (!l || !r) return;
    driveSides("both", "pause");
    setMarks((prev) => addMatchPoint(prev, { l: l.currentTime, r: r.currentTime }));
  }

  /** Asked for by a tap, never applied unasked: the moments come from the skeleton, and one
   *  tap on Clear puts them away. Waits for the read when a clip has no saved skeleton. */
  function autoMatch() {
    setReadSkeletons(true);
    setAutoMatchAsked(true);
  }

  function alignToRep(repNumber: number) {
    const next = marksForRep(clips.left?.repBreakdown, clips.right?.repBreakdown, repNumber);
    if (!next) return;
    setMarks(next);
    driveSides("both", "pause");
    seekSide("left", next.syncL);
    seekSide("right", next.syncR);
  }

  function swapSides() {
    driveSides("both", "pause");
    setClips((prev) => ({ left: prev.right, right: prev.left }));
    setMarks((prev) => swapMarks(prev));
  }

  function putClip(side: Side, clip: CompareClip) {
    driveSides(side, "pause");
    setClips((prev) => ({ ...prev, [side]: clip }));
    // A new clip has none of the old clip's moments.
    setMarks((prev) => (side === "left" ? { syncL: 0, syncR: prev.syncR } : { syncL: prev.syncL, syncR: 0 }));
    setLoadErrors((prev) => ({ ...prev, [side]: false }));
  }

  // Speed applies to both clips: the offset is in clip seconds and playbackRate stretches wall
  // time, so one rate on both keeps them linked (lib/video-sync.ts).
  useEffect(() => {
    for (const side of ["left", "right"] as const) {
      const v = videoRefs[side].current;
      if (v) v.playbackRate = speed;
    }
    // Also when the link or the moments change: a follower left stretched would stay stretched.
  }, [speed, linked, marks, videoRefs, clips.left?.key, clips.right?.key]);

  // Auto-match, once both skeletons are in hand.
  useEffect(() => {
    if (!autoMatchAsked || skeletonReading) return;
    setAutoMatchAsked(false);
    const found = matchFromSkeletons(leftFrames.frames, rightFrames.frames);
    if (!found) {
      toast.message(t("Couldn't find the same movement on both clips. Match the moments by hand."));
      return;
    }
    driveSides("both", "pause");
    setLinked(true);
    setMarks((prev) => found.points.reduce(addMatchPoint, clearMatchPoints(prev)));
    seekSide("left", found.points[0].l);
    seekSide("right", found.points[0].r);
    toast.success(
      found.basis === "hips"
        ? t("Matched the start, the turn and the finish, read off the hips. Check it before you trust it.")
        : t("Matched the start, the turn and the finish, read off the hands. Check it before you trust it."),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMatchAsked, skeletonReading, leftFrames.frames, rightFrames.frames]);

  // Frame-rate estimation through requestVideoFrameCallback where the browser has it. Nothing
  // else depends on it: stepping falls back to 1/30 s and drawing runs on rAF regardless.
  const watchFrameRate = useCallback(
    (side: Side) => {
      const v = videoRefs[side].current as VideoWithFrameCallback | null;
      if (!v || typeof v.requestVideoFrameCallback !== "function") return;
      fpsSamples.current[side] = null;
      fpsRef.current[side] = null;
      const tick = (_now: number, meta: FrameSample) => {
        const first = fpsSamples.current[side];
        if (!first) fpsSamples.current[side] = meta;
        else {
          const fps = estimateFps(first, meta);
          if (fps) {
            fpsRef.current[side] = fps;
            return; // enough samples; stop asking
          }
        }
        if (videoRefs[side].current === v) v.requestVideoFrameCallback!(tick);
      };
      v.requestVideoFrameCallback(tick);
    },
    [videoRefs],
  );

  // The draw loop: skeletons in split mode, the whole composite in overlay mode, and drift
  // correction of the follower while linked. rAF rather than timeupdate because timeupdate is
  // ~4 Hz and a skeleton that lags the body by a quarter second reads as wrong tracking.
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const vl = leftVideo.current;
      const vr = rightVideo.current;

      // Drift correction. Only while linked, only when the master is playing, and only when the
      // follower is more than a tolerance off -- a seek is a keyframe decode, not free.
      if (linkedRef.current && vl && vr) {
        const master = masterRef.current;
        const m = master === "left" ? vl : vr;
        const f = master === "left" ? vr : vl;
        if (!m.paused && !m.ended) {
          const want = linkedTime(master, m.currentTime, marksRef.current, Number.isFinite(f.duration) ? f.duration : null);
          if (Math.abs(f.currentTime - want) > driftToleranceSeconds(speedRef.current, fpsRef.current[otherSide(master)])) {
            f.currentTime = want;
          }
          // Between two matched moments the follower plays faster or slower than the master,
          // so both arrive at the next moment together. One sync mark gives a rate of 1.
          const rate = followerPlaybackRate(speedRef.current, linkRate(master, m.currentTime, marksRef.current));
          if (Math.abs(f.playbackRate - rate) > 0.005) f.playbackRate = rate;
          if (Math.abs(m.playbackRate - speedRef.current) > 0.005) m.playbackRate = speedRef.current;
        }
      }

      // The same joint on both clips, about ten times a second.
      const joint = angleJointRef.current;
      if (joint !== "off" && performance.now() - lastAngleAt.current > 100) {
        lastAngleAt.current = performance.now();
        const read = (v: HTMLVideoElement | null, frames: PoseFrame[] | null) =>
          v && v.videoWidth > 0 ? jointAngleAt(frames, v.currentTime, joint, v.videoWidth / v.videoHeight) : null;
        const next = { left: read(vl, framesRef.current.left), right: read(vr, framesRef.current.right) };
        setAngles((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
      }

      if (modeRef.current === "split") {
        // TRIM. Two numbers and a loop, never a re-encode: the point is to watch one rep over
        // and over, so the file on disk is untouched and the marks stay free to move. Applied
        // here rather than at seek time because it has to hold during playback, which is when
        // somebody is actually using it.
        for (const side of ["left", "right"] as const) {
          const v = side === "left" ? vl : vr;
          if (!v) continue;
          const want = trimmedTime(v.currentTime, trimsRef.current[side], v.duration || 0);
          // Compared before assigning: writing currentTime every frame is what makes iOS
          // stutter, and trimmedTime returns the same number when there is nothing to do.
          if (want !== v.currentTime) v.currentTime = want;
        }
        for (const side of ["left", "right"] as const) {
          const v = side === "left" ? vl : vr;
          const c = canvasRefs[side].current;
          if (!v || !c) continue;
          const cw = c.clientWidth;
          const ch = c.clientHeight;
          if (c.width !== cw || c.height !== ch) {
            c.width = cw;
            c.height = ch;
          }
          const ctx = c.getContext("2d");
          if (!ctx) continue;
          ctx.clearRect(0, 0, c.width, c.height);
          const frames = framesRef.current[side];
          if (!showSkeletonRef.current || !frames?.length) continue;
          const frame = nearestSkeletonFrame(frames, v.currentTime);
          if (!frame) continue;
          const r = containRect(v.videoWidth, v.videoHeight, cw, ch);
          drawSkeleton(ctx, frame.landmarks, cw, ch, {
            transform: (x, y) => ({ x: r.x + x * r.w, y: r.y + y * r.h }),
          });
        }
        return;
      }

      // Overlay: left as the base, right composited on top with the overlay settings.
      const c = overlayCanvas.current;
      if (!c || !vl) return;
      const vw = vl.videoWidth || 640;
      const vh = vl.videoHeight || 360;
      const scaleDown = Math.min(1, MAX_CANVAS_WIDTH / vw);
      const W = Math.round(vw * scaleDown);
      const H = Math.round(vh * scaleDown);
      if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
      }
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, W, H);
      try {
        ctx.drawImage(vl, 0, 0, W, H);
      } catch {
        // A frame not yet decodable throws in some engines; the next tick draws it.
      }
      const lf = showSkeletonRef.current ? nearestSkeletonFrame(framesRef.current.left, vl.currentTime) : null;
      if (lf) drawSkeleton(ctx, lf.landmarks, W, H);

      if (!vr) return;
      const o = overlayRef.current;
      const rr = containRect(vr.videoWidth || vw, vr.videoHeight || vh, W, H);
      const sx = o.mirror ? -o.scale : o.scale;
      const cx = W / 2 + o.dx * W;
      const cy = H / 2 + o.dy * H;
      ctx.save();
      ctx.globalAlpha = o.opacity / 100;
      ctx.translate(cx, cy);
      ctx.scale(sx, o.scale);
      try {
        ctx.drawImage(vr, rr.x - W / 2, rr.y - H / 2, rr.w, rr.h);
      } catch {
        // as above
      }
      ctx.restore();
      const rf = showSkeletonRef.current ? nearestSkeletonFrame(framesRef.current.right, vr.currentTime) : null;
      if (rf) {
        drawSkeleton(ctx, rf.landmarks, W, H, {
          color: RIGHT_SKELETON_COLOR,
          alpha: Math.max(0.35, o.opacity / 100),
          transform: (x, y) => ({
            x: cx + sx * (rr.x + x * rr.w - W / 2),
            y: cy + o.scale * (rr.y + y * rr.h - H / 2),
          }),
        });
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [open, canvasRefs]);

  const reps = alignableReps(clips.left?.repBreakdown, clips.right?.repBreakdown);
  const bothPlaying = playing.left && playing.right;
  const anyPlaying = playing.left || playing.right;

  // SPLIT AND OVERLAY DRAW THE TWO PLAYERS IN DIFFERENT PLACES, so switching rebuilds them: each
  // clip went back to its start, and a clip that was playing left its "playing" flag set with
  // nothing playing. The switch stops both, remembers where each was, and the new players seek
  // there when they load.
  const resumeAfterModeSwitch = useRef<{ left: number | null; right: number | null }>({ left: null, right: null });
  function switchMode(next: "split" | "overlay") {
    if (next === mode) return;
    resumeAfterModeSwitch.current = {
      left: videoRefs.left.current?.currentTime ?? null,
      right: videoRefs.right.current?.currentTime ?? null,
    };
    driveSides("both", "pause");
    setPlaying({ left: false, right: false });
    setMode(next);
  }

  function videoEl(side: Side) {
    const clip = clips[side];
    const v = videoRefs[side];
    return (
      <video
        ref={v}
        // Drawn onto a canvas in overlay mode; without this the canvas taints and drawImage
        // throws (same fix as VideoAnalysisDialog).
        crossOrigin="anonymous"
        src={clip ? resolveApiUrl(clip.videoUrl) : undefined}
        playsInline
        muted
        preload="auto"
        className={cn(
          "block h-full w-full object-contain",
          mode === "overlay" && "pointer-events-none absolute h-px w-px opacity-0",
        )}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          el.playbackRate = speedRef.current;
          // Back to where this side was before a Split/Overlay switch rebuilt its player.
          const resumeAt = resumeAfterModeSwitch.current[side];
          if (resumeAt != null) {
            el.currentTime = Math.min(resumeAt, el.duration || resumeAt);
            resumeAfterModeSwitch.current[side] = null;
          }
          setDurations((prev) => ({ ...prev, [side]: el.duration }));
          watchFrameRate(side);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setTimes((prev) => (Math.abs(prev[side] - t) < 0.01 ? prev : { ...prev, [side]: t }));
        }}
        onPlay={() => setPlaying((prev) => ({ ...prev, [side]: true }))}
        onPause={() => setPlaying((prev) => ({ ...prev, [side]: false }))}
        onEnded={() => setPlaying((prev) => ({ ...prev, [side]: false }))}
        onError={() => setLoadErrors((prev) => ({ ...prev, [side]: true }))}
      />
    );
  }


  /**
   * KEYBOARD, ON WEB (Phase 4 polish of docs/video-review-plan.md).
   *
   * Space plays both, the arrows step a frame, and [ and ] set the sync marks -- which is the
   * pair of keys anybody who has used a video editor reaches for, and the one action here that
   * is genuinely fiddly with a mouse: marking a sync point means landing on a frame, and
   * clicking a button moves the pointer off the thing you were looking at.
   *
   * Ignored while a text field has focus, or the filter box in the picker would swallow every
   * letter into the transport.
   */
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      const typing =
        el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable === true;
      if (typing) return;
      switch (e.key) {
        case " ":
          e.preventDefault();
          driveSides("both", playing.left || playing.right ? "pause" : "play");
          break;
        case "ArrowRight":
          e.preventDefault();
          step("both", 1);
          break;
        case "ArrowLeft":
          e.preventDefault();
          step("both", -1);
          break;
        case "[":
          markSync("left");
          break;
        case "]":
          markSync("right");
          break;
        default:
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function jointName(id: ReadoutJoint): string {
    switch (id) {
      case "knee":
        return t("Knee");
      case "hip":
        return t("Hip");
      case "elbow":
        return t("Elbow");
      case "shoulder":
        return t("Shoulder");
      case "ankle":
        return t("Ankle");
    }
  }

  function sideHeader(side: Side) {
    const clip = clips[side];
    const frames = side === "left" ? leftFrames : rightFrames;
    return (
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          stage && "absolute left-2 top-10 z-10 max-w-[80%] rounded bg-black/55 px-1.5 py-0.5",
          stage && bare && "hidden",
        )}
      >
        <button
          type="button"
          onClick={() => setPicking(side)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-white/90 hover:text-white"
        >
          <Film className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{clip ? clip.label : t("Choose a {side} clip", { side: side === "left" ? t("left") : t("right") })}</span>
          {clip?.sublabel && <span className="hidden truncate text-white/50 sm:inline">· {clip.sublabel}</span>}
        </button>
        {frames.failed && (
          <button type="button" onClick={frames.retry} className="shrink-0 text-[10px] text-amber-300 underline">
            {t("skeleton didn't load — retry")}
          </button>
        )}
      </div>
    );
  }

  function sideTransport(side: Side) {
    const clip = clips[side];
    const dur = durations[side] || 0;
    const disabled = !clip || loadErrors[side];
    return (
      <div
        className={cn(
          "space-y-1",
          // Over the bottom of this clip's picture, above the bar both clips share.
          // With Tools open the shared panel grows up the screen, so this clip's own controls
          // move to the top of its picture, where they stay reachable.
          stage && "absolute inset-x-1 z-10 rounded-md bg-black/55 p-1 backdrop-blur-sm",
          stage && (toolsOpen ? "top-[4.25rem]" : "bottom-[6.25rem]"),
          stage && bare && "hidden",
        )}
      >
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="outline"
            className="h-7 w-7 shrink-0"
            disabled={disabled}
            aria-label={playing[side] ? t("Pause {side}", { side: side === "left" ? t("left") : t("right") }) : t("Play {side}", { side: side === "left" ? t("left") : t("right") })}
            onClick={() => driveSides(side, playing[side] ? "pause" : "play")}
          >
            {playing[side] ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
          <Button size="icon" variant="outline" className="h-7 w-7 shrink-0" disabled={disabled} aria-label={t("Step {side} back one frame", { side: side === "left" ? t("left") : t("right") })} onClick={() => step(side, -1)}>
            <StepBack className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon" variant="outline" className="h-7 w-7 shrink-0" disabled={disabled} aria-label={t("Step {side} forward one frame", { side: side === "left" ? t("left") : t("right") })} onClick={() => step(side, 1)}>
            <StepForward className="h-3.5 w-3.5" />
          </Button>
          <input
            type="range"
            min={0}
            max={dur || 1}
            step={0.001}
            value={Math.min(times[side], dur || 1)}
            disabled={disabled}
            onChange={(e) => scrub(side, Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 accent-primary"
            aria-label={t("Scrub {side}", { side: side === "left" ? t("left") : t("right") })}
          />
          <span className="w-16 shrink-0 text-right font-mono text-[10px] text-white/80">{fmtTime(times[side])}</span>
        </div>
        <div className={cn("flex items-center justify-between gap-2", !more && "hidden")}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => markSync(side)}
            className="flex items-center gap-1 rounded-full border border-white/20 px-2 py-0.5 text-[10px] font-semibold text-white/80 hover:text-white disabled:opacity-40"
          >
            <Flag className="h-3 w-3" />
            {t("Mark sync here")}
          </button>
          <span className="font-mono text-[10px] text-white/50">
            {t("sync {time}", { time: fmtTime(side === "left" ? marks.syncL : marks.syncR) })}
          </span>
        </div>
        {/* TRIM: loop one rep without cutting the file. Per side, because the rep worth
            looping is not at the same second on two different takes. */}
        <div className={cn("flex items-center gap-1.5 text-[10px] text-white/70", !more && "hidden")}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setTrims((prev) => ({ ...prev, [side]: { ...prev[side], in: times[side] } }))}
            className="rounded-full border border-white/20 px-2 py-0.5 font-semibold hover:text-white disabled:opacity-40"
          >
            {t("Set in")}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setTrims((prev) => ({ ...prev, [side]: { ...prev[side], out: times[side] } }))}
            className="rounded-full border border-white/20 px-2 py-0.5 font-semibold hover:text-white disabled:opacity-40"
          >
            {t("Set out")}
          </button>
          {hasTrim(trims[side], dur) ? (
            <>
              <span className="font-mono text-white/50">
                {t("{value}–{value2} looping", { value: fmtTime(trims[side].in ?? 0), value2: fmtTime(trims[side].out ?? dur) })}</span>
              <button
                type="button"
                onClick={() => setTrims((prev) => ({ ...prev, [side]: NO_TRIM }))}
                className="underline hover:text-white"
              >
                {t("clear")}
              </button>
            </>
          ) : (
            // Said rather than silently ignored: somebody who put OUT before IN has made a
            // range that ends before it starts, and a clip that simply refused to play would
            // read as broken video.
            (trims[side].in != null || trims[side].out != null) && (
              <span className="text-amber-300">{t("out must come after in")}</span>
            )
          )}
        </div>
        {clip && sideFooter ? <div>{sideFooter(clip, side)}</div> : null}
      </div>
    );
  }

  function pane(side: Side) {
    const clip = clips[side];
    return (
      // On a phone each clip keeps a fixed height and the screen scrolls; two clips, their
      // controls and the tools below do not fit one screen, and squeezing them made the tools
      // panel sit on top of the second clip's buttons.
      <div className={cn(stage ? "relative h-full min-w-0 flex-1" : "flex flex-col gap-1.5 sm:min-h-0 sm:flex-1")}>
        {sideHeader(side)}
        <div
          className={cn(
            "overflow-hidden bg-black",
            stage ? "absolute inset-0" : "relative h-48 rounded-md sm:h-auto sm:min-h-[140px] sm:flex-1",
          )}
        >
          {!clip ? (
            <button
              type="button"
              onClick={() => setPicking(side)}
              className="flex h-full w-full flex-col items-center justify-center gap-2 text-sm text-white/70 hover:text-white"
            >
              <Film className="h-8 w-8" />
              {t("Choose a clip")}
            </button>
          ) : loadErrors[side] ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-white/70">
              <VideoOff className="h-6 w-6" />
              {t("This video couldn't be loaded — it may not have finished uploading, or the file is missing.")}
            </div>
          ) : null}
          {videoEl(side)}
          {clip && !loadErrors[side] && (
            <canvas ref={canvasRefs[side]} className="pointer-events-none absolute inset-0 h-full w-full" />
          )}
          {/* An optional grid -- thirds, for judging whether a bar drifted or the CAMERA did.
              Drawn in CSS rather than on the skeleton canvas so it never lands in an export or
              a saved review: it is a viewing aid, not something the coach drew. */}
          {showGrid && clip && !loadErrors[side] && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(255,255,255,0.25) 1px, transparent 1px)," +
                  "linear-gradient(to bottom, rgba(255,255,255,0.25) 1px, transparent 1px)",
                backgroundSize: "33.333% 33.333%",
              }}
            />
          )}
        </div>
        {sideTransport(side)}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="inset-0 top-0 left-0 flex h-screen w-screen max-w-none max-h-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-black p-0 text-white [&>button]:hidden"
        hideClose
      >
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]",
            stage && "absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/70 to-transparent pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]",
          )}
        >
          <DialogTitle className={cn("truncate text-sm text-white", stage && bare && "invisible")}>{t(title)}</DialogTitle>
          <div className="flex items-center gap-1">
            {stage && (
              <button
                type="button"
                onClick={() => setBare((b) => !b)}
                className="mr-1 rounded-md border border-white/20 bg-black/40 p-1 text-white/80 hover:text-white"
                aria-pressed={bare}
                aria-label={bare ? t("Show the tools") : t("Hide the tools")}
                data-testid="compare-hide-tools"
              >
                {bare ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
            )}
            <div className={cn("flex overflow-hidden rounded-md border border-white/20 text-[11px] font-semibold", stage && bare && "hidden")}>
              <button
                type="button"
                onClick={() => switchMode("split")}
                className={cn("flex items-center gap-1 px-2 py-1", mode === "split" ? "bg-white text-black" : "text-white/70")}
              >
                <Columns2 className="h-3.5 w-3.5" />
                {t("Split")}
              </button>
              <button
                type="button"
                onClick={() => switchMode("overlay")}
                className={cn("flex items-center gap-1 px-2 py-1", mode === "overlay" ? "bg-white text-black" : "text-white/70")}
              >
                <Layers className="h-3.5 w-3.5" />
                {t("Overlay")}
              </button>
            </div>
            <DialogClose className="ml-1 rounded-sm text-white/70 hover:text-white">
              <X className="h-5 w-5" />
              <span className="sr-only">{t("Close")}</span>
            </DialogClose>
          </div>
        </div>

        <div className={cn(stage ? "relative min-h-0 flex-1 overflow-hidden" : "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-2")} data-testid="compare-body" data-stage={stage ? "on" : "off"}>
          {mode === "split" ? (
            <div className={cn(stage ? "absolute inset-0 flex flex-row gap-0.5" : "flex flex-col gap-3 sm:min-h-0 sm:flex-1 sm:flex-row")}>
              {pane("left")}
              {pane("right")}
            </div>
          ) : (
            <div className={cn(stage ? "absolute inset-0" : "flex min-h-0 flex-1 flex-col gap-2")}>
              <div className={cn("grid grid-cols-1 gap-1 sm:grid-cols-2", stage && "hidden")}>
                {!stage && sideHeader("left")}
                {!stage && sideHeader("right")}
              </div>
              <div className={cn("overflow-hidden bg-black", stage ? "absolute inset-0" : "relative min-h-[180px] flex-1 rounded-md")}>
                <canvas ref={overlayCanvas} className="block h-full w-full object-contain" />
                {videoEl("left")}
                {videoEl("right")}
                {(!clips.left || !clips.right) && (
                  <div className="absolute inset-0 flex items-center justify-center text-sm text-white/70">
                    {t("Choose a clip for both sides to overlay them.")}
                  </div>
                )}
              </div>
              <div
                className={cn(
                  stage
                    ? "absolute inset-x-1 top-[2.75rem] z-10 max-h-[45%] space-y-2 overflow-y-auto rounded-md bg-black/60 p-2 backdrop-blur-sm"
                    : "contents",
                  stage && (bare || !toolsOpen) && "hidden",
                )}
              >
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-white/80 sm:grid-cols-4">
                <label className="flex items-center gap-2">
                  <span className="w-12 shrink-0">{t("Opacity")}</span>
                  <input type="range" min={0} max={100} step={5} value={overlay.opacity} onChange={(e) => setOverlay((o) => ({ ...o, opacity: Number(e.target.value) }))} className="h-1.5 flex-1 accent-primary" aria-label={t("Overlay opacity")} />
                </label>
                <label className="flex items-center gap-2">
                  <span className="w-12 shrink-0">{t("Scale")}</span>
                  <input type="range" min={0.5} max={1.5} step={0.01} value={overlay.scale} onChange={(e) => setOverlay((o) => ({ ...o, scale: Number(e.target.value) }))} className="h-1.5 flex-1 accent-primary" aria-label={t("Overlay scale")} />
                </label>
                <label className="flex items-center gap-2">
                  <span className="w-12 shrink-0">{t("Left/right")}</span>
                  <input type="range" min={-0.5} max={0.5} step={0.005} value={overlay.dx} onChange={(e) => setOverlay((o) => ({ ...o, dx: Number(e.target.value) }))} className="h-1.5 flex-1 accent-primary" aria-label={t("Overlay horizontal nudge")} />
                </label>
                <label className="flex items-center gap-2">
                  <span className="w-12 shrink-0">{t("Up/down")}</span>
                  <input type="range" min={-0.5} max={0.5} step={0.005} value={overlay.dy} onChange={(e) => setOverlay((o) => ({ ...o, dy: Number(e.target.value) }))} className="h-1.5 flex-1 accent-primary" aria-label={t("Overlay vertical nudge")} />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant={overlay.mirror ? "default" : "outline"} className="h-7 text-xs" onClick={() => setOverlay((o) => ({ ...o, mirror: !o.mirror }))} aria-pressed={overlay.mirror}>
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  {t("Mirror")}
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setOverlay(DEFAULT_OVERLAY)}>
                  {t("Reset overlay")}
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>div]:static [&>div]:bg-transparent [&>div]:p-0">
                {sideTransport("left")}
                {sideTransport("right")}
              </div>
              </div>
            </div>
          )}

          {/* Shared transport: both sides, the link, speed, rep alignment, swap. */}
          <div
            className={cn(
              "space-y-2 rounded-md border border-white/15 p-2",
              stage
                ? "absolute inset-x-1 bottom-1 z-20 max-h-[80%] overflow-y-auto bg-black/65 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
                : "shrink-0",
              stage && bare && "hidden",
            )}
            data-testid="compare-tools"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 text-xs"
                disabled={!clips.left || !clips.right}
                onClick={() => driveSides("both", anyPlaying ? "pause" : "play")}
              >
                {bothPlaying || anyPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {anyPlaying ? t("Pause both") : t("Play both")}
              </Button>
              <Button size="icon" variant="outline" className="h-7 w-7" disabled={!clips.left || !clips.right} aria-label={t("Step both back one frame")} onClick={() => step("both", -1)}>
                <StepBack className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="outline" className="h-7 w-7" disabled={!clips.left || !clips.right} aria-label={t("Step both forward one frame")} onClick={() => step("both", 1)}>
                <StepForward className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant={linked ? "default" : "outline"}
                className="h-7 text-xs"
                aria-pressed={linked}
                onClick={() => {
                  driveSides("both", "pause");
                  setLinked((l) => !l);
                }}
              >
                {linked ? <Link2 className="h-3.5 w-3.5" /> : <Link2Off className="h-3.5 w-3.5" />}
                {linked ? t("Linked") : t("Unlinked")}
              </Button>
              {stage && (
                <Button
                  size="sm"
                  variant={toolsOpen ? "default" : "outline"}
                  className="h-7 text-xs"
                  aria-pressed={toolsOpen}
                  onClick={() => setToolsOpen((o) => !o)}
                  data-testid="compare-more-tools"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {t("Tools")}
                </Button>
              )}
              {more && (
                <>
              <Button
                size="sm"
                variant={showSkeleton ? "default" : "outline"}
                className="h-7 text-xs"
                aria-pressed={showSkeleton}
                onClick={() => setShowSkeleton((s) => !s)}
                disabled={!leftFrames.frames?.length && !rightFrames.frames?.length}
              >
                {t("Skeleton")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={!clips.left || !clips.right}
                onClick={matchThisMoment}
                data-testid="match-moment"
              >
                <Flag className="h-3.5 w-3.5" />
                {t("Match this moment")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={!clips.left || !clips.right || autoMatchAsked}
                onClick={autoMatch}
                data-testid="auto-match"
              >
                {autoMatchAsked ? t("Reading...") : t("Auto-match")}
              </Button>
              <Button
                size="sm"
                variant={showGrid ? "default" : "outline"}
                className="h-7 text-xs"
                aria-pressed={showGrid}
                onClick={() => setShowGrid((g) => !g)}
              >
                <Grid3x3 className="h-3.5 w-3.5" />
                {t("Grid")}
              </Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!clips.left && !clips.right} onClick={swapSides}>
                <ArrowLeftRight className="h-3.5 w-3.5" />
                {t("Swap")}
              </Button>
              {/* SAVE WHAT YOU SET UP. The pairing and the sync marks are the expensive part of
                  a review -- finding the two clips and lining them up -- and until this existed
                  there was no way to keep them: the routes were there, nothing called them, and
                  both saved-review lists promised something no button could produce.
                  A guardian gets no button: they watch what was shared, they do not author. */}
              {subject.kind !== "guardian" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={!clips.left || savingReview}
                  onClick={() => void saveAsReview()}
                >
                  <Film className="h-3.5 w-3.5" />
                  {savingReview ? t("Saving...") : t("Save as review")}
                </Button>
              )}
                </>
              )}
            </div>
            {more && reps.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold uppercase text-white/60">{t("Align to rep")}</span>
                {reps.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => alignToRep(n)}
                    className="rounded-full border border-white/20 px-2 py-0.5 text-[11px] text-white/80 hover:bg-white/10 hover:text-white"
                  >
                    {n}
                  </button>
                ))}
                {/* Rep starts come from the camera's own rep detection: aligning to one is only
                    as good as that detection. The caveat is permanent here -- it is the numbers
                    on this screen that are in question. */}
                <CameraMetricCaveat variant="inline" className="basis-full text-white/60" />
              </div>
            )}
            {/* SPEED AND THE FRAME WHEEL: one row, both clips. */}
            <div className="flex flex-wrap items-center gap-2">
              <SpeedControl speed={speed} onChange={setSpeed} tone="dark" />
              <FrameWheel onFrames={jog} tone="dark" disabled={!clips.left && !clips.right} />
            </div>
            {/* THE MATCHED MOMENTS. Two or more stretch the right clip between them. */}
            {more && (marks.points?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" data-testid="match-points">
                <span className="text-[10px] font-semibold uppercase text-white/60">{t("Matched moments")}</span>
                {matchPoints(marks).map((p, i) => (
                  <span key={`${p.l}-${p.r}`} className="flex items-center gap-1 rounded-full border border-white/20 px-2 py-0.5 text-[11px] text-white/80">
                    <button
                      type="button"
                      className="font-mono hover:text-white"
                      onClick={() => {
                        driveSides("both", "pause");
                        seekSide("left", p.l);
                        seekSide("right", p.r);
                      }}
                    >
                      {fmtTime(p.l)} = {fmtTime(p.r)}
                    </button>
                    <button type="button" aria-label={t("Remove this matched moment")} className="text-white/60 hover:text-white" onClick={() => setMarks((prev) => removeMatchPoint(prev, i))}>
                      ×
                    </button>
                  </span>
                ))}
                <button type="button" className="text-[11px] text-white/70 underline hover:text-white" onClick={() => setMarks((prev) => clearMatchPoints(prev))}>
                  {t("Clear matches")}
                </button>
              </div>
            )}
            {/* THE SAME JOINT ON BOTH CLIPS. */}
            <div className={cn("flex flex-wrap items-center gap-2 text-xs text-white/80", !more && angleJoint === "off" && "hidden")} data-testid="angle-readout">
              <label className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase text-white/60">{t("Joint angle")}</span>
                <select
                  value={angleJoint}
                  onChange={(e) => {
                    const next = e.target.value as ReadoutJoint | "off";
                    setAngleJoint(next);
                    if (next !== "off") setReadSkeletons(true);
                  }}
                  className="h-7 rounded-md border border-white/20 bg-transparent px-1.5 text-xs text-white"
                  aria-label={t("Joint angle")}
                  data-testid="angle-joint"
                >
                  <option value="off" className="text-black">{t("Off")}</option>
                  {READOUT_JOINTS.map((j) => (
                    <option key={j.id} value={j.id} className="text-black">
                      {jointName(j.id)}
                    </option>
                  ))}
                </select>
              </label>
              {angleJoint !== "off" && (
                <>
                  <span data-testid="angle-left">{t("Left clip")}: {angles.left != null ? `${angles.left}°` : "--"}</span>
                  <span data-testid="angle-right">{t("Right clip")}: {angles.right != null ? `${angles.right}°` : "--"}</span>
                  {angles.left != null && angles.right != null && (
                    <span className="font-semibold text-white" data-testid="angle-apart">
                      {t("{degrees}° apart", { degrees: Math.abs(angles.left - angles.right) })}
                    </span>
                  )}
                  {skeletonReading && <span className="text-white/60">{t("Reading the skeleton...")}</span>}
                  {skeletonMissing && <span className="text-amber-300">{t("No skeleton could be read on one of these clips.")}</span>}
                  <span className="basis-full text-[10px] text-white/50">
                    {t("Read off the picture, so two clips filmed from different sides will not read the same.")}
                  </span>
                </>
              )}
            </div>
            {more && linked && (
              <p className="text-[10px] text-white/50">
                {matchPoints(marks).length >= 2
                  ? t("Linked on {count} matched moments: the right clip speeds up or slows down between them so both reach each one together.", { count: matchPoints(marks).length })
                  : t("Linked: right = left − {value} + {value2}. Mark a sync point on each side to line up a moment.", { value: fmtTime(marks.syncL), value2: fmtTime(marks.syncR) })}
              </p>
            )}
          </div>
        </div>

        {/* Not in the sideways layout: every line of height there is picture. */}
        {footer && <div className={cn("border-t border-white/10 px-3 py-2", stage && "hidden")}>{footer}</div>}

      </DialogContent>
      {editingReview && (
        <VideoReviewEditorDialog
          open
          onOpenChange={(o) => !o && setEditingReview(null)}
          reviewId={editingReview.id}
          title={editingReview.title}
          clipUrl={editingReview.clipUrl}
          clipLabel={editingReview.clipLabel}
          variant={subject.kind === "self" ? "self" : "coach"}
          initialShared={false}
        />
      )}
      {picking && (
        <ClipPickerDialog
          open
          onOpenChange={(o) => !o && setPicking(null)}
          subject={subject}
          sideLabel={picking}
          excludeKey={clips[picking]?.key}
          suggestFrom={clips[otherSide(picking)]}
          onPick={(clip) => putClip(picking, clip)}
        />
      )}
    </Dialog>
  );
}
