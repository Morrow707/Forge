import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Timer, BellRing } from "lucide-react";
import { cn } from "@/lib/utils";
import { playRestOverAlarm } from "@/lib/audio-cues";
import { hapticLight } from "@/lib/haptics";
import { apiRequest } from "@/lib/queryClient";
import { useT } from "@/i18n";
import { cancelRestOverNotification, restAlertPlan, scheduleRestOverNotification, type RestAlertWords } from "@/lib/rest-timer-notification";
import { Capacitor } from "@capacitor/core";

// Backs up the in-page countdown with a real OS push notification so a
// locked phone (whose JS timers get throttled/suspended) still gets a "rest
// over" alert on the lock screen. Fire-and-forget: if the athlete hasn't
// opted into push, or push isn't configured on the server, these just fail
// silently and the in-page alert/chime is all they get, same as before.
function schedulePushForRest(seconds: number) {
  apiRequest("POST", "/api/athlete/rest-timer/schedule-push", {
    seconds,
    url: window.location.pathname,
  }).catch(() => {});
}

function cancelPushForRest() {
  apiRequest("POST", "/api/athlete/rest-timer/cancel-push").catch(() => {});
}

// Felt on Android/most PWA contexts. iOS Safari has never implemented the
// Vibration API at all -- in *any* context, tab or installed-to-homescreen
// PWA alike -- so this is silently a no-op there, and no amount of JS on
// our side changes that; it's a WebKit gap, not a bug here.
function vibrateRestOver() {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate([300, 150, 300, 150, 300]);
  }
}

/** THE ALERT FOR A REST THE ATHLETE IS NOT LOOKING AT. The phone schedules its own notification
 *  (rest-timer-notification.ts: no server, no signal needed); only when it cannot does the
 *  server's push stand in, as it always did on the web. */
function scheduleAlertForRest(seconds: number, words: RestAlertWords) {
  void scheduleRestOverNotification(seconds, words).then((localScheduled) => {
    if (restAlertPlan({ native: Capacitor.isNativePlatform(), localScheduled }) === "server") schedulePushForRest(seconds);
  });
}

function cancelAlertForRest() {
  void cancelRestOverNotification();
  cancelPushForRest();
}

/** With this little left and the app on screen, the app rings by itself: the phone's own alert
 *  is taken back so the two do not both go off. */
const APP_RINGS_ITSELF_SECONDS = 1;

const PRESETS = [30, 60, 90, 120, 180];

const MS_PER_SECOND = 1000;
/** How often the countdown re-reads the clock. Short, so a phone coming back from the lock
 *  screen shows the right number at once. */
const CLOCK_CHECK_MS = 250;

/** THE COUNTDOWN FOLLOWS THE CLOCK, NOT ITS OWN TICKS (2026-11-30). It used to take one second off
 *  per timer tick, and a locked or backgrounded phone stops the ticks: a 90 second rest locked at
 *  80 was still at 80 when the phone came back, minutes later. It is the time left until a fixed
 *  end now, so it is right whenever the page gets to look, and already over if the end passed. */
export function secondsLeft(endsAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((endsAtMs - nowMs) / MS_PER_SECOND));
}

function formatClock(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export type RestTimerHandle = {
  /** Starts the timer for `seconds`, but only if it's currently idle -- a
   * set completing mid-countdown (e.g. the other side of a superset)
   * shouldn't interrupt a rest that's already running. */
  autoStart: (seconds: number | null | undefined) => void;
};

/** Rest timer for the bottom nav bar of the athlete's workout view -- presets
 * default to the current exercise's prescribed rest, counts down, then rings
 * repeatedly (not a single chime-and-forget) until the athlete dismisses it. */
export const RestTimerControl = forwardRef<RestTimerHandle, { defaultSeconds?: number | null }>(
  function RestTimerControl({ defaultSeconds }, ref) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [ringing, setRinging] = useState(false);
  const alertWords = { title: t("Rest Over"), body: t("Time to get back to it") };
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** When the running rest ends, on the wall clock. */
  const endsAtRef = useRef<number | null>(null);
  const ringIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useImperativeHandle(ref, () => ({
    autoStart: (seconds) => {
      if (!seconds || seconds <= 0) return;
      setRemaining((current) => {
        if (current !== null || ringing) return current;
        endsAtRef.current = Date.now() + seconds * MS_PER_SECOND;
        scheduleAlertForRest(seconds, alertWords);
        return seconds;
      });
    },
  }));

  useEffect(() => {
    if (remaining === null) return;
    if (remaining <= 0) {
      setRemaining(null);
      setRinging(true);
      return;
    }
    // A light tick in the last 5 seconds -- felt through a pocket the way
    // the visual pulse below is seen, without needing eyes on the screen.
    if (remaining <= 5) hapticLight();
    if (remaining <= APP_RINGS_ITSELF_SECONDS && document.visibilityState === "visible") void cancelRestOverNotification();
    const readClock = () =>
      setRemaining((r) => (r === null ? null : endsAtRef.current != null ? secondsLeft(endsAtRef.current, Date.now()) : r - 1));
    timeoutRef.current = setInterval(readClock, CLOCK_CHECK_MS);
    // Coming back from the lock screen or another app: read the clock now, not at the next tick.
    document.addEventListener("visibilitychange", readClock);
    return () => {
      if (timeoutRef.current) clearInterval(timeoutRef.current);
      document.removeEventListener("visibilitychange", readClock);
    };
  }, [remaining]);

  useEffect(() => {
    if (!ringing) return;
    playRestOverAlarm();
    vibrateRestOver();
    ringIntervalRef.current = setInterval(() => {
      playRestOverAlarm();
      vibrateRestOver();
    }, 1800);
    return () => {
      if (ringIntervalRef.current) clearInterval(ringIntervalRef.current);
    };
  }, [ringing]);

  // A tiny bottom-nav pill is easy to miss if attention is on the camera
  // tracker, a comment thread, or anywhere else on screen -- both the
  // running countdown and the "time's up" state below render centered over
  // the whole viewport, as a portal to document.body instead of inline in
  // this component's normal position. A plain `fixed inset-0` here isn't
  // enough on its own: this component sits inside AppShell's scroll area,
  // and any ancestor with a transform, filter, or backdrop-filter (several
  // show up between here and <body> in this app) turns into a containing
  // block for fixed descendants, which silently clips them to that ancestor
  // instead of the true viewport -- confirmed happening here, the sticky top
  // header was rendering above the "rest over" overlay instead of being
  // covered by it. The portal sidesteps that entirely, and since this
  // component instance is mounted once for the whole logging session (not
  // remounted per exercise page), both overlays stay centered and running
  // no matter how far the athlete scrolls or how many times they tap
  // Back/Next between exercises. The small inline control below the portal
  // calls stays in its normal spot for the bottom nav row's layout. The
  // overlay's audio/vibration are still bound by whatever the phone's
  // ringer/silent switch and Web Audio allow (see audio-cues.ts) -- no web
  // API lets a page or installed PWA override that on iOS, so a muted phone
  // genuinely won't make sound no matter how the tone is built; that's a
  // WebKit platform ceiling, not something fixable in this file. None of
  // that matters if the phone is locked, though: locking suspends this
  // page's JS timers entirely, so a countdown started right before a lock
  // may never reach this code at all. schedulePushForRest backs that case
  // with a real server-scheduled push, delivered by the OS rather than this
  // page, which is what actually reaches a lock screen -- see
  // server/rest-timer-push.ts.
  if (ringing) {
    return (
      <>
        <button
          type="button"
          onClick={() => setRinging(false)}
          className="flex animate-pulse items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-sm font-bold text-primary-foreground"
        >
          <BellRing className="h-4 w-4" />
          {t("Rest over")}
        </button>
        {createPortal(
          <div
            role="alertdialog"
            aria-label={t("Rest time is up")}
            onClick={() => setRinging(false)}
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-primary px-6 text-center"
          >
            <BellRing className="h-20 w-20 text-primary-foreground" />
            <p className="font-display text-6xl font-extrabold leading-none text-primary-foreground">
              {t("Rest Over")}
            </p>
            <p className="text-lg font-semibold text-primary-foreground/80">
              {t("Time to get back to it")}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setRinging(false);
              }}
              className="mt-4 rounded-full bg-primary-foreground px-10 py-4 text-lg font-bold text-primary shadow-lg"
            >
              {t("Dismiss")}
            </button>
          </div>,
          document.body,
        )}
      </>
    );
  }

  if (remaining !== null) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setRemaining(null);
            cancelAlertForRest();
          }}
          className="flex items-center gap-1.5 text-sm font-semibold text-primary"
        >
          <Timer className="h-4 w-4" />
          {formatClock(remaining)}
        </button>
        {createPortal(
          <div className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center px-4">
            <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-3xl border border-primary/40 bg-surface/95 px-10 py-8 text-center shadow-2xl backdrop-blur">
              <Timer className="h-8 w-8 text-primary" />
              <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("Resting")}
              </p>
              {/* Heartbeat glow quickens as the clock runs low -- a "get
                  ready" cue that doesn't need eyes on the screen to notice
                  (see the matching haptic tick above and rest-heartbeat's
                  own comment in index.css). */}
              <p
                className={cn(
                  "rounded-full font-display text-7xl font-extrabold leading-none tabular-nums text-primary",
                  remaining <= 5
                    ? "animate-[rest-heartbeat_0.6s_ease-in-out_infinite]"
                    : remaining <= 15
                      ? "animate-[rest-heartbeat_1.3s_ease-in-out_infinite]"
                      : "",
                )}
              >
                {formatClock(remaining)}
              </p>
              <button
                type="button"
                onClick={() => {
                  setRemaining(null);
                  cancelAlertForRest();
                }}
                className="mt-2 text-sm font-semibold text-muted-foreground underline"
              >
                {t("Skip")}
              </button>
            </div>
          </div>,
          document.body,
        )}
      </>
    );
  }

  const presets =
    defaultSeconds && !PRESETS.includes(defaultSeconds) ? [defaultSeconds, ...PRESETS] : PRESETS;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 text-sm font-semibold text-primary"
        >
          <Timer className="h-4 w-4" />
          {t("Select Timer")}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="w-48">
        <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">{t("Rest timer")}</p>
        <div className="grid grid-cols-3 gap-1.5">
          {presets.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                endsAtRef.current = Date.now() + s * MS_PER_SECOND;
                setRemaining(s);
                scheduleAlertForRest(s, alertWords);
                setOpen(false);
              }}
              className={cn(
                "rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors",
                s === defaultSeconds
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/50 hover:text-primary",
              )}
            >
              {s}s
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
  },
);
