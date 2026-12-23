// A SKELETON FOR ANY CLIP (2026-12-22). The review tools drew a skeleton only on a clip the
// camera tracker had filmed; on an iPhone any other clip said "No skeleton replay is stored".
// The saved skeleton still comes first. When there is none, the pose reader that already ships
// (video-pose-analysis.ts, MediaPipe) reads the clip here, in the web view, on every platform.
// It is loaded only when asked for, so nothing is added to the first paint.
//
// It draws a picture and decides nothing. No number is taken from it except an angle the coach
// asks to follow, which is labelled like every other angle in a review.
import { useEffect, useState } from "react";
import type { PoseFrame } from "@/lib/pose-tracking";
import { getJson } from "@/lib/queryClient";

export type ClipSkeleton = {
  frames: PoseFrame[] | null;
  /** idle: not asked. reading: under way. ready. none: read, nobody found. failed: could not run. */
  status: "idle" | "reading" | "ready" | "none" | "failed";
  /** 0 to 1 while the clip is being read. */
  progress: number;
  source: "saved" | "read" | null;
};

/**
 * Where a clip's saved skeleton is read from. The athlete route answers for the reader's own
 * sets only, so a coach looking at a roster athlete's clip is sent to the coach route; before
 * 2026-12-23 a coach always asked the athlete route, was refused, and the clip was read again
 * from scratch (over a minute on a slow device) while a saved skeleton sat on the server.
 * Null when there is no set to ask about; the clip is then read here.
 */
export function savedSkeletonUrl(input: {
  setId: number | null | undefined;
  athleteId: number | null | undefined;
  viewerId: number | null | undefined;
  viewerIsCoach: boolean;
}): string | null {
  if (!input.setId) return null;
  const someoneElse = input.athleteId != null && input.athleteId !== input.viewerId;
  if (someoneElse) return input.viewerIsCoach ? `/api/coach/roster/${input.athleteId}/clips/${input.setId}/frames` : null;
  return `/api/athlete/clips/${input.setId}/frames`;
}

const IDLE: ClipSkeleton = { frames: null, status: "idle", progress: 0, source: null };
const cache = new Map<string, { frames: PoseFrame[]; source: "saved" | "read" }>();

export function useClipSkeleton(clip: { videoUrl: string | null | undefined; framesUrl?: string | null }, wanted: boolean): ClipSkeleton {
  const [state, setState] = useState<ClipSkeleton>(IDLE);
  const videoUrl = clip.videoUrl ?? null;
  const framesUrl = clip.framesUrl ?? null;

  useEffect(() => {
    if (!wanted || !videoUrl) {
      setState(IDLE);
      return;
    }
    const hit = cache.get(videoUrl);
    if (hit) {
      setState({ frames: hit.frames, status: "ready", progress: 1, source: hit.source });
      return;
    }
    let cancelled = false;
    setState({ frames: null, status: "reading", progress: 0, source: null });
    void (async () => {
      if (framesUrl) {
        try {
          const saved = (await getJson(framesUrl)) as { skeletonFrames?: PoseFrame[] | null };
          if (saved?.skeletonFrames?.length) {
            cache.set(videoUrl, { frames: saved.skeletonFrames, source: "saved" });
            if (!cancelled) setState({ frames: saved.skeletonFrames, status: "ready", progress: 1, source: "saved" });
            return;
          }
        } catch {
          // No saved skeleton is ordinary; the clip is read below.
        }
      }
      try {
        const { analyzeVideoPose } = await import("@/lib/video-pose-analysis");
        const frames = await analyzeVideoPose(videoUrl, (fraction) => {
          if (!cancelled) setState((s) => (s.status === "reading" ? { ...s, progress: fraction } : s));
        });
        if (frames.length > 0) cache.set(videoUrl, { frames, source: "read" });
        if (!cancelled) {
          setState(
            frames.length > 0
              ? { frames, status: "ready", progress: 1, source: "read" }
              : { frames: null, status: "none", progress: 1, source: null },
          );
        }
      } catch {
        if (!cancelled) setState({ frames: null, status: "failed", progress: 0, source: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wanted, videoUrl, framesUrl]);

  return state;
}
