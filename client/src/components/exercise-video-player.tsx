import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minimize2, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { extractYouTubeId } from "@/components/exercise-video";
import { clipWindowFromUrl } from "@shared/exercise-video-match";
import { youTubePlayerState, youTubeSecondsPlayed } from "@/lib/youtube-player-state";
import { youTubeEmbedSrc } from "@/lib/youtube-embed-src";
import { demoFillsTheScreen, useHeldSideways, useVideoFreeRotate, useVideoLandscape } from "@/lib/video-landscape";

import { msg, useT } from "@/i18n";
/**
 * THE DEMO VIDEO PLAYS INSIDE FORGE, AND THAT IS ALL IT DOES.
 *
 * Scott, 2026-11-23: "I don't want a way for them to search either only to play or replay our
 * video, nothing else." So:
 * - A link with no video in it (a seeded youtube.com/results search page, an unknown host) draws
 *   NOTHING. There is no "Find a demo" and no way to search from Forge.
 * - A YouTube video plays in YouTube's own player (we stream it, we never store it: the video is
 *   the uploader's, shown in their player with their attribution), with its own controls OFF and
 *   a Forge layer over the whole frame. YouTube's title, logo, "more videos" strip and end screen
 *   are all links out to YouTube; the layer takes every tap, so none of them can be reached. Our
 *   layer has exactly three things: play, pause, and replay at the end.
 * - A video whose owner refused embedding says so in one sentence, with no link out.
 *
 * nocookie, and click-to-load: an athlete who never presses play never touches Google, which
 * matters on a platform with thirteen-year-olds on it. playsinline keeps iOS from throwing it
 * into the system fullscreen player.
 *
 * FULL SCREEN AND TURNING THE PHONE (Scott, 2026-12-30: "make sure that page can rotate into
 * landscape mode and click in and out of full screen" and "can we make it auto rotate when the
 * screen rotates?"). Once a video is playing the iPhone app lets the screen follow the phone
 * (useVideoFreeRotate). Turning the phone sideways fills the screen with the video and turning it
 * back puts it where it was; the corner button does the same by hand and its choice holds until
 * the phone is turned again. The full-screen video is drawn on the page body, because a pop-up
 * that is moved into place with a transform would otherwise clip it; the frame is loaded again
 * when it moves, so it picks up from the second it had reached.
 *
 * Driven through YouTube's documented iframe postMessage commands (enablejsapi=1), so no script
 * from YouTube is loaded into Forge's page.
 */
/** How often the player is told again that this page is listening, until it answers. */
const LISTEN_AGAIN_MS = 500;

type PlayerState = "playing" | "paused" | "ended" | "error" | "loading";

/** What the layer over the frame says in each state; `word` null draws no label. */
const LAYER: Record<Exclude<PlayerState, "error">, { label: string; word: string | null }> = {
  loading: { label: msg("Play {name} demo video"), word: msg("Play") },
  playing: { label: msg("Pause {name} demo video"), word: null },
  paused: { label: msg("Play {name} demo video"), word: msg("Play") },
  ended: { label: msg("Replay {name} demo video"), word: msg("Replay") },
};

export function ExerciseVideoPlayer({
  url,
  name,
  className,
}: {
  url: string | null | undefined;
  name: string;
  className?: string;
}) {
  const t = useT();
  const [started, setStarted] = useState(false);
  const [state, setState] = useState<PlayerState>("loading");
  const [muted, setMuted] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  /** Seconds played, as the player last reported them. */
  const playedSeconds = useRef<number | null>(null);
  /** Where the frame starts when it is loaded again on the way in or out of full screen. */
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  /** The button's choice; null follows how the phone is held. */
  const [fullChosen, setFullChosen] = useState<boolean | null>(null);
  const videoId = url ? extractYouTubeId(url) : null;
  const heldSideways = useHeldSideways();
  const full = started && demoFillsTheScreen(heldSideways, fullChosen);
  useVideoFreeRotate(started);
  // THE FULL SCREEN BUTTON TURNS THE SCREEN ITSELF (Scott, 2026-12-31: "I can't tilt my phone
  // sideways"). A phone with its rotation lock on never turns with the hand, so the button asks
  // the app to turn the screen, as the video screens do; the same button turns it back.
  const [turnedByButton, setTurnedByButton] = useState(false);
  useVideoLandscape(started && turnedByButton);
  // Turning the phone takes over from the button again.
  useEffect(() => setFullChosen(null), [heldSideways]);
  // The frame is loaded again when it moves between the page and the full screen.
  const wasFull = useRef(full);
  useEffect(() => {
    if (wasFull.current === full) return;
    wasFull.current = full;
    setResumeAt(playedSeconds.current != null ? Math.floor(playedSeconds.current) : null);
    setState("loading");
    // A frame loaded again starts with its sound on.
    setMuted(false);
  }, [full]);
  useEffect(() => {
    if (!started) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const seconds = youTubeSecondsPlayed(e.data);
      // The clock moving forward means it is playing, even when no state message said so.
      const movedOn = seconds != null && playedSeconds.current != null && seconds > playedSeconds.current;
      if (seconds != null) playedSeconds.current = seconds;
      const next = youTubePlayerState(e.data);
      if (next) setState(next);
      else if (movedOn) setState((was) => (was === "loading" ? "playing" : was));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [started]);

  // The player says what it is doing only once it has heard that somebody is listening, and a
  // message sent before its script is ready is lost (on a phone the Play button then stayed over
  // a playing video). So it is told again until it has answered.
  useEffect(() => {
    if (!started || state !== "loading" || !videoId) return;
    const again = window.setInterval(() => {
      frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: videoId }), "*");
    }, LISTEN_AGAIN_MS);
    return () => window.clearInterval(again);
  }, [started, state, videoId, full]);

  if (!url || !videoId) return null;

  // A demo cut from a chapter of a routine plays only its own chapter (see parseChapters).
  const clip = clipWindowFromUrl(url);
  const startAt = resumeAt ?? clip.start;
  const clipParams = `${startAt != null ? `&start=${startAt}` : ""}${clip.end != null ? `&end=${clip.end}` : ""}`;

  const send = (func: string, args: unknown[] = []) =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  // Ask the player to report its state changes to this page.
  const listen = () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: videoId }), "*");

  const onLayerTap = () => {
    if (state === "playing") send("pauseVideo");
    else if (state === "ended") {
      send("seekTo", [clip.start ?? 0, true]);
      send("playVideo");
    } else send("playVideo");
  };

  const toggleSound = () => {
    send(muted ? "unMute" : "mute");
    setMuted(!muted);
  };

  const player = (
    <div
      className={
        full
          ? // pointer-events-auto: an open pop-up turns taps off for the rest of the page body.
            "pointer-events-auto fixed inset-0 z-[300] bg-black"
          : "relative aspect-video w-full overflow-hidden rounded-md border border-border bg-black"
      }
    >
            <iframe
              ref={frame}
              onLoad={listen}
              // Forge's own player page, which frames the youtube-nocookie.com/embed/ player and
              // passes the messages both ways (see youtube-embed-src.ts for why).
              src={youTubeEmbedSrc(
                videoId,
                `autoplay=1&playsinline=1&rel=0&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&enablejsapi=1${clipParams}`,
              )}
              title={t("{name} demo video", { name })}
              className="pointer-events-none h-full w-full"
              allow="autoplay; encrypted-media; picture-in-picture"
            />
            {state === "error" ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black p-4 text-center text-sm text-white/80">
                {t("This video can't play in Forge.")}
              </div>
            ) : (
              // Covers the whole frame, so nothing of YouTube's can be tapped.
              <button
                type="button"
                onClick={onLayerTap}
                aria-label={t(LAYER[state].label, { name })}
                className={`absolute inset-0 flex items-center justify-center transition-colors ${state === "playing" ? "bg-transparent" : "bg-black/60"}`}
              >
                {LAYER[state].word && (
                  <span className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm font-semibold text-white">
                    {state === "ended" ? <RotateCcw className="h-5 w-5" /> : <Play className="h-5 w-5 fill-white" />}
                    {t(LAYER[state].word!)}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFullChosen(!full);
                setTurnedByButton(!full && !heldSideways);
              }}
              aria-label={full ? t("Leave full screen") : t("Full screen")}
              className={`absolute flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white ${full ? "right-[max(0.5rem,env(safe-area-inset-right))] top-[max(0.5rem,env(safe-area-inset-top))]" : "right-2 top-2"}`}
            >
              {full ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
            </button>
            {state !== "error" && (
              // Sound on and off. The phone's own volume buttons set how loud it plays.
              <button
                type="button"
                onClick={toggleSound}
                aria-label={muted ? t("Turn the sound on") : t("Turn the sound off")}
                className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white"
              >
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            )}
    </div>
  );

  if (started) {
    return (
      <div className={className}>
        {full ? (
          <>
            {/* Holds the video's place on the page while it fills the screen. */}
            <div className="aspect-video w-full rounded-md border border-border bg-black" />
            {createPortal(player, document.body)}
          </>
        ) : (
          player
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="relative aspect-video w-full overflow-hidden rounded-md border border-border bg-black">
          <button
            type="button"
            onClick={() => setStarted(true)}
            aria-label={t("Play {name} demo video", { name })}
            className="group relative h-full w-full"
          >
            <img
              src={`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`}
              alt=""
              // Decorative: the button's aria-label already names the video.
              aria-hidden="true"
              className="h-full w-full object-cover"
              loading="lazy"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/30 transition-colors group-hover:bg-black/40">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70">
                <Play className="h-6 w-6 fill-white text-white" />
              </span>
            </span>
          </button>
      </div>
    </div>
  );
}
