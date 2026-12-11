// Runs the pose-tracking model over an already-recorded video file (as
// opposed to a live camera stream) -- the skeleton-overlay half of the
// video-analysis tool (see video-analysis-dialog.tsx). Every live tracker
// (bar-tracker-dialog, mechanics-tracker-dialog, sprint-tracker-dialog)
// feeds getPoseLandmarker() a live <video> element frame-by-frame via
// requestAnimationFrame; this instead seeks a detached, offscreen <video>
// element through the whole clip once up front so the review screen can
// scrub freely afterward without re-running detection on every frame. Uses
// its own dedicated instance (getOfflinePoseLandmarker), never the shared
// live one -- see that function's own comment for why: this pass has no
// cancellation tied to its calling dialog's lifecycle, so an abandoned
// analysis can keep running (and feeding whatever instance it holds) well
// after the dialog that started it has closed.
import { getOfflinePoseLandmarker, getSeveralPosesLandmarker, isPlausibleHumanFrame, type PoseFrame } from "./pose-tracking";
import { resolveApiUrl } from "./queryClient";
import { resolveVideoDuration } from "./video-recording";

// Detection is the expensive part, not seeking -- capping the sample count
// bounds worst-case analysis time for a longer clip (a full tracked set can
// run well past the ~10s form-check cap) at the cost of coarser scrubbing
// resolution, which review doesn't need much of anyway.
const MAX_SAMPLES = 180;
const MIN_INTERVAL_SEC = 1 / 15;

// The actual last timestamp fed to getOfflinePoseLandmarker()'s shared
// singleton, tracked across calls -- see analyzeVideoPose's own comment on
// why seeding purely from performance.now() isn't a real guarantee.
let lastOfflineTimestampMs = 0;

function waitForSeek(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    function onSeeked() {
      video.removeEventListener("seeked", onSeeked);
      resolve();
    }
    video.addEventListener("seeked", onSeeked);
  });
}

// Resolves with every sampled frame that had a confident single-person
// detection (frames with nobody readable in them are simply skipped, same
// convention as the live trackers). `onProgress` gets a 0-1 fraction for a
// loading indicator during what can be a several-second pass.
export async function analyzeVideoPose(
  videoUrl: string,
  onProgress?: (fraction: number) => void,
): Promise<PoseFrame[]> {
  const landmarker = await getOfflinePoseLandmarker();

  const video = document.createElement("video");
  // crossOrigin must be set before src -- landmarker.detectForVideo() feeds
  // this element into MediaPipe's WebGL pipeline as a texture, and WebKit
  // throws a SecurityError ("The operation is insecure") uploading a texture
  // from a cross-origin element that wasn't explicitly loaded with CORS. On
  // native this element's src IS cross-origin (capacitor://localhost's own
  // WebView loading a real https://forgeperformancesystems.com video, see
  // resolveApiUrl's own comment below) -- "anonymous" (no cookies) is enough
  // since /uploads is served unauthenticated, and the server's CORS
  // allowlist already covers capacitor://localhost (see server/index.ts).
  video.crossOrigin = "anonymous";
  // Callers pass the server-relative path as stored (formCheckVideoUrl,
  // etc.) -- on native that has to be resolved against the real backend
  // rather than the bundled capacitor://localhost origin the WebView
  // otherwise resolves it against, same as every fetch() call against this
  // app's own backend already does (see resolveApiUrl's own comment).
  video.src = resolveApiUrl(videoUrl);
  video.muted = true;
  video.playsInline = true;

  // Everything from here down runs inside a try/finally so the element is always released.
  //
  // video-frames.ts does this and says why: an abandoned media element keeps a live WebKit media
  // session, and on iOS that is what stops the athlete's music. This pass never had it, and it is
  // the heavier of the two -- it holds a remote https source and a WebGL texture path open for
  // the whole length of the clip, and a coach reviewing a session opens one after another.
  try {
    await new Promise<void>((resolve, reject) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error("Could not load this video for analysis.")), {
        once: true,
      });
    });

    return await analyseLoadedVideo(video, landmarker, onProgress);
  } finally {
    // Same teardown, same order, as video-frames.ts: pause first so the session stops, then
    // drop the source, then load() to make the element actually let go of it.
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

async function analyseLoadedVideo(
  video: HTMLVideoElement,
  landmarker: Awaited<ReturnType<typeof getOfflinePoseLandmarker>>,
  onProgress?: (fraction: number) => void,
): Promise<PoseFrame[]> {
  const duration = await resolveVideoDuration(video);
  if (!Number.isFinite(duration) || duration <= 0) return [];

  const interval = Math.max(MIN_INTERVAL_SEC, duration / MAX_SAMPLES);
  // Floored against lastOfflineTimestampMs + 1, not just performance.now() --
  // this dedicated instance (see getOfflinePoseLandmarker's own comment --
  // deliberately not the shared live-tracker landmarker) is a lazy singleton
  // reused across every video a coach analyzes, not a fresh one per call, and
  // detectForVideo throws if a timestamp ever goes backwards or repeats.
  // performance.now() alone isn't a real guarantee of that: it only proves
  // this call started later in wall-clock time than the previous one did,
  // not that this call's *starting* timestamp is past whatever synthetic
  // offset (up to the PREVIOUS video's own duration * 1000) the previous
  // call last fed the instance -- seeking+inference on a short clip can
  // easily finish in less real time than the clip's own duration, so two
  // videos analyzed back-to-back could otherwise start the second call's
  // timestamps behind the first call's last one.
  const baseTimestampMs = Math.max(performance.now(), lastOfflineTimestampMs + 1);

  const frames: PoseFrame[] = [];
  for (let t = 0; t <= duration; t += interval) {
    video.currentTime = Math.min(t, duration);
    await waitForSeek(video);
    const timestampMs = Math.round(baseTimestampMs + t * 1000);
    const detection = landmarker.detectForVideo(video, timestampMs);
    lastOfflineTimestampMs = timestampMs;
    const landmarks = detection.landmarks[0];
    const worldLandmarks = detection.worldLandmarks[0];
    if (landmarks && worldLandmarks && isPlausibleHumanFrame(landmarks)) {
      frames.push({ t, landmarks, worldLandmarks });
    }
    onProgress?.(Math.min(1, t / duration));
  }
  onProgress?.(1);
  return frames;
}

/** A loaded clip MediaPipe can be asked about at any time in it, in any order. The second
 *  skeleton (second-skeleton-runner.ts) reads a clip once evenly, then searches the moments Apple's
 *  body tracker lost the lifter. Close it when done: it holds a media session open. */
export type PoseVideoSession = {
  duration: number;
  /** The lifter MediaPipe sees at `t` seconds, or null when it sees nobody (or the seek stalled). */
  readAt: (t: number) => Promise<PoseFrame | null>;
  close: () => void;
  /** Why reads came back with nobody, counted. See PoseReadStats. */
  stats?: () => PoseReadStats;
};

/** WHY A READ GAVE NO LIFTER (2026-12-11, round thirty-seven). Three takes that day read 344, 301
 *  and 450 moments and found a body on none of them, and the record could not say whether the
 *  clip would not seek, the model saw nobody, or it saw somebody the plausibility check refused.
 *  Counted per session; records only. */
export type PoseReadStats = {
  reads: number;
  seekFailed: number;
  noPose: number;
  notPlausible: number;
  /** Reads where the several-people model saw nobody and the one-person model was asked instead. */
  onePersonAsked: number;
  /** Of those, the reads where the one-person model found the lifter. */
  onePersonFound: number;
};

// A seek that never reports back is a read with nobody in it, never a hang.
const SEEK_TIMEOUT_MS = 2000;
const SAME_TIME_SECONDS = 1e-4;

function seekTo(video: HTMLVideoElement, t: number): Promise<boolean> {
  if (Math.abs(video.currentTime - t) < SAME_TIME_SECONDS) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      video.removeEventListener("seeked", onSeeked);
      resolve(false);
    }, SEEK_TIMEOUT_MS);
    function onSeeked() {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      resolve(true);
    }
    video.addEventListener("seeked", onSeeked);
    video.currentTime = t;
  });
}

export async function openPoseVideoSession(videoUrl: string, options: { severalPeople?: boolean } = {}): Promise<PoseVideoSession> {
  // With `severalPeople` every person in the picture comes back (the first as the frame itself,
  // the rest in `others`), so the caller can pick the lifter. See getSeveralPosesLandmarker.
  const landmarker = options.severalPeople ? await getSeveralPosesLandmarker() : await getOfflinePoseLandmarker();
  // WHEN THE SEVERAL-PEOPLE MODEL SEES NOBODY, THE ONE-PERSON MODEL IS ASKED (2026-12-11). The
  // several-people model shipped in build 931 and found a body on 0 of 1,095 reads across three
  // one-person takes; the one-person model had found the lifter on these lifts on 12-08. Loaded
  // only when first needed. One sensor failing is what the other is for.
  let onePerson: Awaited<ReturnType<typeof getOfflinePoseLandmarker>> | null = null;
  const stats: PoseReadStats = { reads: 0, seekFailed: 0, noPose: 0, notPlausible: 0, onePersonAsked: 0, onePersonFound: 0 };
  const video = document.createElement("video");
  // Same three settings, same reasons, as analyzeVideoPose above.
  video.crossOrigin = "anonymous";
  video.src = resolveApiUrl(videoUrl);
  video.muted = true;
  video.playsInline = true;
  const close = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error("Could not load this video for analysis.")), { once: true });
    });
    const duration = await resolveVideoDuration(video);
    const readAt = async (t: number): Promise<PoseFrame | null> => {
      const at = Math.max(0, Math.min(t, duration));
      stats.reads += 1;
      if (!(await seekTo(video, at))) {
        stats.seekFailed += 1;
        return null;
      }
      // Always forward, whatever order the times are asked in: see analyseLoadedVideo's comment.
      const timestampMs = Math.max(Math.round(performance.now()), lastOfflineTimestampMs + 1);
      const detection = landmarker.detectForVideo(video, timestampMs);
      lastOfflineTimestampMs = timestampMs;
      const seen = detection.landmarks.map((landmarks, k) => ({ landmarks, worldLandmarks: detection.worldLandmarks[k] }));
      let people = seen.filter((p) => p.landmarks && p.worldLandmarks && isPlausibleHumanFrame(p.landmarks));
      if (people.length === 0 && options.severalPeople) {
        stats.onePersonAsked += 1;
        onePerson = onePerson ?? (await getOfflinePoseLandmarker());
        const again = onePerson.detectForVideo(video, lastOfflineTimestampMs + 1);
        lastOfflineTimestampMs += 1;
        const single = again.landmarks.map((landmarks, k) => ({ landmarks, worldLandmarks: again.worldLandmarks[k] }));
        people = single.filter((p) => p.landmarks && p.worldLandmarks && isPlausibleHumanFrame(p.landmarks));
        if (people.length > 0) stats.onePersonFound += 1;
        else if (seen.length === 0 && single.length === 0) stats.noPose += 1;
        else stats.notPlausible += 1;
      } else if (people.length === 0) {
        if (seen.length === 0) stats.noPose += 1;
        else stats.notPlausible += 1;
      }
      if (people.length === 0) return null;
      const [first, ...rest] = people;
      return {
        t: at,
        landmarks: first.landmarks,
        worldLandmarks: first.worldLandmarks,
        ...(rest.length > 0 ? { others: rest.map((p) => p.landmarks) } : {}),
      };
    };
    return { duration: Number.isFinite(duration) ? duration : 0, readAt, close, stats: () => ({ ...stats }) };
  } catch (err) {
    close();
    throw err;
  }
}
