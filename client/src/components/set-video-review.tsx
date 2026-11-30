import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogClose, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { resolveApiUrl } from "@/lib/queryClient";
import {
  RotateCcw,
  Trash2,
  ThumbsUp,
  ThumbsDown,
  Wand2,
  X,
  Heart,
  Trophy,
  VideoOff,
} from "lucide-react";
import { lazyDialog } from "@/components/lazy-dialog";
// The analysis dialog carries MediaPipe's loader and the whole pose-tracking module (~165 kB);
// it is fetched the first time a clip is analysed, not with the page. See lazyDialog.
const VideoAnalysisDialog = lazyDialog(() => import("@/components/video-analysis-dialog").then((m) => ({ default: m.VideoAnalysisDialog })));
import type { PoseFrame } from "@/lib/pose-tracking";
import type { CompareClip } from "@/components/clip-picker";

import { useT } from "@/i18n";
export type FlaggedSetVideo = {
  setNumber: number;
  videoUrl: string;
  flag: "best" | "worst" | null;
  // Optional -- only present on sets tracked with trackingLevel "full"/etc.
  // Used purely to align two videos by rep in the ghost-overlay mode below;
  // a plain form-check clip with no CV data still compares fine, just
  // unaligned (offset falls back to 0).
  repBreakdown?: { repNumber: number; startT: number; endT: number }[] | null;
  // Real per-frame skeleton positions saved live during an iOS set's original capture -- see
  // workoutSetEntries.skeletonFrames' own comment in shared/schema.ts. Optional/nullable same as
  // repBreakdown above: absent for a plain form-check clip, for any Android/web-tracked set (that
  // path's own skeleton replay re-runs MediaPipe fresh against the video instead), and for sets
  // logged before this existed.
  skeletonFrames?: PoseFrame[] | null;
  /** Where the saved skeleton is fetched from when `skeletonFrames` is not in hand. */
  framesUrl?: string | null;
};

function FlagButton({
  active,
  onClick,
  icon: Icon,
  label,
  activeClass,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof ThumbsUp;
  label: string;
  activeClass: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
        active ? activeClass : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

// Full-screen review of a single set's form-check clip -- opened by tapping
// a set row's video pill once it already has a recording. Flagging best/worst
// here is the same action available from the compare dialog below; both
// just call onFlag, which is responsible for clearing the flag off whichever
// other set in the exercise previously held it (at most one best and one
// worst per exercise/day).
export function SetVideoPreviewDialog({
  open,
  onOpenChange,
  setNumber,
  videoUrl,
  flag,
  onFlag,
  onRetake,
  onRemove,
  favorited,
  onToggleFavorite,
  isPr,
  skeletonFrames,
  framesUrl,
  refreshVideoUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Asks the server for this clip's address again. A clip's address is good for an hour and the
   * workout screen holds the one it was given when the day opened, so a clip opened later in a
   * long session failed to load. Called once when the player cannot load. */
  refreshVideoUrl?: () => Promise<string | null>;
  setNumber: number;
  videoUrl: string;
  flag: "best" | "worst" | null;
  onFlag: (flag: "best" | "worst" | null) => void;
  /** Left out when this account may not film (no camera access, tracking off): the button is
   * then not drawn, where it used to open a recorder whose upload the server refuses. */
  onRetake?: () => void;
  onRemove: () => void;
  /** The heart -- the only thing that exempts a video from the rolling
   * storage cap (see server/video-retention-job.ts). Applies to every
   * athlete, coached or Free Agent alike. */
  favorited?: boolean;
  onToggleFavorite?: () => void;
  /** Auto-computed server-side (submitWorkoutLog) -- purely a badge, never
   * user-set, never a reason a video survives the cap on its own. */
  isPr?: boolean;
  /** See FlaggedSetVideo.skeletonFrames' own comment -- threaded straight through to
   * VideoAnalysisDialog's own prop of the same name. */
  skeletonFrames?: PoseFrame[] | null;
  /** Where the saved skeleton is fetched from when it is not in hand (a day reopened later). */
  framesUrl?: string | null;
}) {
  const t = useT();
  const [analyzing, setAnalyzing] = useState(false);
  // Same reasoning as VideoAnalysisDialog's own loadError -- without this,
  // a failed <video> load (an expired/malformed signed URL, a genuinely
  // missing file) just silently renders the browser's bare "no source"
  // icon with no explanation and no controls, indistinguishable from the
  // video never having recorded at all.
  const [loadError, setLoadError] = useState(false);
  const [freshUrl, setFreshUrl] = useState<string | null>(null);
  const [refreshTried, setRefreshTried] = useState(false);
  useEffect(() => {
    setLoadError(false);
    setFreshUrl(null);
    setRefreshTried(false);
  }, [videoUrl]);
  const playingUrl = freshUrl ?? videoUrl;
  async function handleVideoError() {
    if (!refreshVideoUrl || refreshTried) {
      setLoadError(true);
      return;
    }
    setRefreshTried(true);
    const next = await refreshVideoUrl().catch(() => null);
    if (next && next !== playingUrl) setFreshUrl(next);
    else setLoadError(true);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Full-screen (same pattern as VideoAnalysisDialog/
          form-video-recorder-dialog.tsx) -- besides giving the video more
          room, this fixes the native <video controls> bar's own top row
          (fullscreen/AirPlay/volume icons) rendering right under the
          notch/Dynamic Island: those icons sit near the video element's own
          top edge, so a small centered card with little top margin put that
          edge close enough to the cutout to collide with it. The safe-area
          padding below pushes the video's top edge safely clear of it. */}
      <DialogContent
        className="inset-0 top-0 left-0 flex h-screen w-screen max-w-none max-h-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-black p-0 [&>button]:hidden"
        hideClose
      >
        <div className="flex shrink-0 items-center justify-between px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <DialogTitle className="text-sm text-white">{t("Set {setNumber} — Form Check", { setNumber })}</DialogTitle>
          <div className="flex items-center gap-3">
            {onToggleFavorite && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={favorited ? t("Remove favorite") : t("Favorite this video")}
                aria-pressed={!!favorited}
                className={cn(
                  "transition-colors",
                  favorited ? "text-destructive" : "text-white/70 hover:text-white",
                )}
              >
                <Heart className={cn("h-5 w-5", favorited && "fill-current")} />
              </button>
            )}
            <DialogClose className="rounded-sm text-white/70 transition-colors hover:text-white focus:outline-none focus:ring-2 focus:ring-ring">
              <X className="h-5 w-5" />
              <span className="sr-only">{t("Close")}</span>
            </DialogClose>
          </div>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
          {isPr && (
            <span className="absolute left-3 top-3 z-10 flex items-center gap-1 rounded-full bg-amber-400/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-black">
              <Trophy className="h-3 w-3" />
              {t("PR")}
            </span>
          )}
          {loadError ? (
            <div className="flex flex-col items-center gap-2 px-6 text-center text-sm text-white/70">
              <VideoOff className="h-8 w-8" />
              {t("This video couldn't be loaded — it may not have finished uploading, or the file is missing.")}
            </div>
          ) : (
            <video
              // Same cross-origin canvas-taint fix as VideoAnalysisDialog's
              // own video element -- Analysis Tools below opens that exact
              // dialog on this same video, which draws it onto a canvas.
              crossOrigin="anonymous"
              src={resolveApiUrl(playingUrl)}
              controls
              playsInline
              className="h-full max-h-full w-full max-w-full object-contain"
              onError={() => void handleVideoError()}
            />
          )}
        </div>
        <div className="shrink-0 space-y-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <Button variant="outline" className="w-full" onClick={() => setAnalyzing(true)}>
            <Wand2 className="h-4 w-4" />
            {t("Analysis Tools")}
          </Button>
          <div className="flex items-center justify-center gap-2">
            <FlagButton
              active={flag === "best"}
              onClick={() => onFlag(flag === "best" ? null : "best")}
              icon={ThumbsUp}
              label={t("Best Set")}
              activeClass="border-success bg-success/15 text-success"
            />
            <FlagButton
              active={flag === "worst"}
              onClick={() => onFlag(flag === "worst" ? null : "worst")}
              icon={ThumbsDown}
              label={t("Worst Set")}
              activeClass="border-destructive bg-destructive/15 text-destructive"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={onRemove}>
              <Trash2 className="h-4 w-4" />
              {t("Remove")}
            </Button>
            {onRetake && (
              <Button variant="outline" onClick={onRetake}>
                <RotateCcw className="h-4 w-4" />
                {t("Retake")}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
      <VideoAnalysisDialog
        open={analyzing}
        onOpenChange={setAnalyzing}
        videoUrl={playingUrl}
        title={t("Set {setNumber} — Form Check", { setNumber })}
        skeletonFrames={skeletonFrames ?? null}
        framesUrl={framesUrl ?? null}
      />
    </Dialog>
  );
}

function pickDefault(sets: FlaggedSetVideo[], want: "best" | "worst", fallbackIndex: number) {
  return sets.find((s) => s.flag === want)?.setNumber ?? sets[fallbackIndex]?.setNumber;
}

// The compare tool proper -- two clips from anywhere, sync marks, a transport that links or
// unlinks, overlay with mirror/scale/nudge (see video-compare.tsx and docs/video-review-plan.md,
// Phase 1). Lazy for the same reason the analysis dialog is: it is opened from a workout page
// that most sessions never compare anything on.
const VideoCompareDialog = lazyDialog(() =>
  import("@/components/video-compare").then((m) => ({ default: m.VideoCompareDialog })),
);

function toCompareClip(s: FlaggedSetVideo): CompareClip {
  return {
    key: `set-today:${s.setNumber}`,
    videoUrl: s.videoUrl,
    label: `Set ${s.setNumber}`,
    sublabel: "today",
    repBreakdown: s.repBreakdown ?? null,
    // In hand for a set captured this session; fetched for one saved on an earlier visit.
    framesUrl: s.framesUrl ?? null,
    skeletonFrames: s.skeletonFrames ?? null,
  };
}

// Comparison of this exercise's recorded sets -- defaults to the flagged Worst on the left and
// Best on the right when both exist, since that's the comparison the athlete set the flags up
// for. Either side can be repointed at any clip the picker offers: another set today, another
// day, or (for a coach) another athlete. The flags stay here, under each side, because they are
// what this page is for; the pairing itself is the compare tool's.
export function SetVideoCompareDialog({
  open,
  onOpenChange,
  sets,
  onFlag,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sets: FlaggedSetVideo[];
  onFlag: (setNumber: number, flag: "best" | "worst" | null) => void;
}) {
  const t = useT();
  const leftSet = sets.find((s) => s.setNumber === pickDefault(sets, "worst", 0));
  const rightSet = sets.find((s) => s.setNumber === pickDefault(sets, "best", sets.length - 1));
  const initialLeft = useMemo(() => (leftSet ? toCompareClip(leftSet) : null), [leftSet?.setNumber, leftSet?.videoUrl]);
  const initialRight = useMemo(() => (rightSet ? toCompareClip(rightSet) : null), [rightSet?.setNumber, rightSet?.videoUrl]);

  function setFor(clip: CompareClip): FlaggedSetVideo | undefined {
    if (!clip.key.startsWith("set-today:")) return undefined;
    return sets.find((s) => s.setNumber === Number(clip.key.slice("set-today:".length)));
  }

  return (
    <VideoCompareDialog
      open={open}
      onOpenChange={onOpenChange}
      subject={{ kind: "self" }}
      title={t("Compare Sets")}
      initialLeft={initialLeft}
      initialRight={initialRight}
      sideFooter={(clip) => {
        const s = setFor(clip);
        if (!s) return null;
        return (
          <div className="flex items-center justify-center gap-2 pt-1">
            <FlagButton
              active={s.flag === "best"}
              onClick={() => onFlag(s.setNumber, s.flag === "best" ? null : "best")}
              icon={ThumbsUp}
              label={t("Best")}
              activeClass="border-success bg-success/15 text-success"
            />
            <FlagButton
              active={s.flag === "worst"}
              onClick={() => onFlag(s.setNumber, s.flag === "worst" ? null : "worst")}
              icon={ThumbsDown}
              label={t("Worst")}
              activeClass="border-destructive bg-destructive/15 text-destructive"
            />
          </div>
        );
      }}
    />
  );
}
