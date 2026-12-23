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
import { clipPathOf } from "@shared/video-review";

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
 *
 * WITH NO SET ID THE CLIP'S OWN FILE IS THE QUESTION (2026-12-23). A review started from the Video
 * page stores no set id, so the saved skeleton was never asked for. A set clip is asked for by its
 * path instead, on a route with the same permission as the by-id one; the server answers 404 for
 * a path that is not one of that athlete's sets, and the clip is then read here as before.
 * Null when there is nothing to ask: no set, and a clip that is not a set's video (an imported
 * clip, a reference clip).
 */
export type SavedSkeletonQuestion = {
  setId: number | null | undefined;
  athleteId: number | null | undefined;
  viewerId: number | null | undefined;
  viewerIsCoach: boolean;
  /** The clip's address as the reader holds it (a signed link). */
  videoUrl?: string | null;
};

/**
 * Every address worth asking, in order: by set id when there is one, then by the clip's path. Both
 * are asked because a stored set id can have gone stale (re-saving a day re-creates its set rows)
 * while the clip's file is still the same file.
 */
export function savedSkeletonUrls(input: SavedSkeletonQuestion): string[] {
  const someoneElse = input.athleteId != null && input.athleteId !== input.viewerId;
  if (someoneElse && !input.viewerIsCoach) return [];
  const out: string[] = [];
  if (input.setId) {
    out.push(someoneElse ? `/api/coach/roster/${input.athleteId}/clips/${input.setId}/frames` : `/api/athlete/clips/${input.setId}/frames`);
  }
  const path = clipPathOf(input.videoUrl);
  // Set clips are the only clips with a saved skeleton, and they live in one directory.
  if (path && path.startsWith(SET_CLIP_DIR)) {
    const query = `path=${encodeURIComponent(path)}`;
    out.push(someoneElse ? `/api/coach/roster/${input.athleteId}/clip-frames-by-path?${query}` : `/api/athlete/clip-frames-by-path?${query}`);
  }
  return out;
}

/** The first address to ask, or null when there is none. */
export function savedSkeletonUrl(input: SavedSkeletonQuestion): string | null {
  return savedSkeletonUrls(input)[0] ?? null;
}

/** Where a set's form-check video is stored (server/routes.ts, the form-videos upload). */
export const SET_CLIP_DIR = "/uploads/form-videos/";

const IDLE: ClipSkeleton = { frames: null, status: "idle", progress: 0, source: null };
const cache = new Map<string, { frames: PoseFrame[]; source: "saved" | "read" }>();

/** The line every on-device read waits in. A failed read must not hold up the next one. */
let readQueue: Promise<unknown> = Promise.resolve();
export function oneReadAtATime<T>(read: () => Promise<T>): Promise<T> {
  const next = readQueue.then(read, read);
  readQueue = next.catch(() => undefined);
  return next;
}

export function useClipSkeleton(
  clip: { videoUrl: string | null | undefined; framesUrl?: string | string[] | null },
  wanted: boolean,
): ClipSkeleton {
  const [state, setState] = useState<ClipSkeleton>(IDLE);
  const videoUrl = clip.videoUrl ?? null;
  // One string, so a list built afresh on every render does not restart the read.
  const framesKey = (Array.isArray(clip.framesUrl) ? clip.framesUrl : clip.framesUrl ? [clip.framesUrl] : []).join("\n");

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
      for (const framesUrl of framesKey ? framesKey.split("\n") : []) {
        try {
          const saved = (await getJson(framesUrl)) as { skeletonFrames?: PoseFrame[] | null };
          if (saved?.skeletonFrames?.length) {
            cache.set(videoUrl, { frames: saved.skeletonFrames, source: "saved" });
            if (!cancelled) setState({ frames: saved.skeletonFrames, status: "ready", progress: 1, source: "saved" });
            return;
          }
        } catch {
          // No saved skeleton at this address is ordinary; the next is asked, then the clip is read below.
        }
        if (cancelled) return;
      }
      try {
        const { analyzeVideoPose } = await import("@/lib/video-pose-analysis");
        // ONE READ AT A TIME (2026-12-23). The reader is one shared model whose frame clock
        // may only move forward; two clips read at once (both sides of a comparison) feed it
        // interleaved times, it throws, and both clips came back with no skeleton.
        const frames = await oneReadAtATime(async () => {
          if (cancelled) return [];
          const hitNow = cache.get(videoUrl);
          if (hitNow) return hitNow.frames;
          return analyzeVideoPose(videoUrl, (fraction) => {
            if (!cancelled) setState((s) => (s.status === "reading" ? { ...s, progress: fraction } : s));
          });
        });
        if (cancelled) return;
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
  }, [wanted, videoUrl, framesKey]);

  return state;
}
