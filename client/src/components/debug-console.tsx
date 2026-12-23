import { useEffect, useRef, useState } from "react";
import { depthEveryFrameWanted, setDepthEveryFrameWanted } from "@/lib/depth-switch";
import { useLocation } from "wouter";
import { Bug, X, Trash2 } from "lucide-react";
import {
  subscribeDebug,
  subscribeKeptDebug,
  clearDebug,
  clearKeptDebug,
  logDebug,
  type DebugEntry,
} from "@/lib/debug-console";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useAuth } from "@/hooks/use-auth";
import { useT } from "@/i18n";

/** Temporary, on-screen debug console -- a floating toggle that opens a
 * scrollable, timestamped log of AUTH/NAV events so they can be screenshotted
 * directly off the phone, the same way the AR tracker dialogs' own diagLog
 * strip already works. Meant to come back out once login/password-save is
 * actually diagnosed -- this is a debugging tool, not a shipped feature, so
 * it's deliberately a single self-contained component easy to delete along
 * with its one mount point in App.tsx and its lib/debug-console.ts module. */
export function DebugConsole() {
  const t = useT();
  // ADMIN ONLY, AND THE LOGGING IS DELIBERATELY NOT.
  //
  // Scott, 2026-10-19, reading his own console on an admin account: "make sure the debug is only
  // for the admin, never for the other users." Until now the only gate was the mount site's
  // Capacitor.isNativePlatform() in App.tsx, which is a statement about the PLATFORM and says
  // nothing about who is signed in -- so every athlete, Free Agent and coach on the native app
  // got a floating bug icon over their training screen, minors included, opening a log of their
  // own navigation and in-app-purchase traffic. A debugging tool shipped to people who are not
  // debugging, which is the exact thing the mount site's own comment says it is gated to prevent.
  //
  // The gate is on the RENDER, not on the hooks above it, and that is the point: every hook below
  // still runs for everybody, so the NAV lines and the pre-sign-in [IAP] lines keep being
  // recorded. They have to be -- the console's most useful lines are the ones written BEFORE
  // anyone signs in (a held StoreKit transaction, a relaunch marker), and a log that only starts
  // once an admin is already signed in would have nothing to say about how they got there. The
  // store is local to the device and goes nowhere; what changes here is only who can OPEN it.
  //
  // Explicit === "admin": unknown is not yes. user is undefined while /api/auth/me is in flight,
  // and the icon must not flash up and vanish on every cold start for everybody.
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<DebugEntry[]>([]);
  const [location] = useLocation();
  const listRef = useRef<HTMLDivElement>(null);
  const lastLoggedLocation = useRef<string | null>(null);

  useEffect(() => subscribeDebug(setEntries), []);

  // The long-lived list: failures, held or queued saves and every video outcome, kept across
  // relaunches after the 400 recent lines have rolled over. See debug-console.ts.
  const [keptEntries, setKeptEntries] = useState<DebugEntry[]>([]);
  const [showKept, setShowKept] = useState(false);
  // Depth through the whole take (depth-through-take.ts): kept on this phone, read when the
  // camera next opens. 1x only; the take is filmed at 60 frames a second while it is on.
  const [depthOn, setDepthOn] = useState(() => depthEveryFrameWanted());
  useEffect(() => subscribeKeptDebug(setKeptEntries), []);

  // THE BUILD NUMBER, BECAUSE "IS THIS FIX EVEN INSTALLED" KEPT BEING THE QUESTION.
  //
  // Several fixes in a row were tested against a build that predated them, and the only way to
  // tell was to cross-reference a TestFlight screen against a commit. It comes from
  // CFBundleVersion via Capacitor rather than anything baked into the web bundle: the web
  // bundle is compiled into the binary, so a number written at web build time would be right
  // by accident and wrong the moment anything is rebuilt without it.
  const [buildLabel, setBuildLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    CapacitorApp.getInfo()
      .then((info) => setBuildLabel(`v${info.version} (${info.build})`))
      .catch(() => {
        // A missing build number must never be the thing that hides the log.
      });
  }, []);

  useEffect(() => {
    if (lastLoggedLocation.current === location) return;
    lastLoggedLocation.current = location;
    logDebug("NAV", `location -> ${location}`);
  }, [location]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Only follow new entries when already near the bottom -- otherwise a
    // deliberate scroll-up to read/screenshot an earlier line gets yanked
    // back down the next time something logs.
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [entries]);

  // Below every hook, never above one: an early return placed higher would change the hook order
  // the moment a sign-in resolves, which React treats as a different component.
  if (user?.role !== "admin") return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? t("Close debug console") : t("Open debug console")}
        className="fixed bottom-4 left-4 z-[999] flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white shadow-lg backdrop-blur-sm"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        <Bug className="h-5 w-5" />
      </button>

      {open && (
        <div
          className="fixed inset-x-0 bottom-0 z-[998] flex h-[55vh] flex-col rounded-t-xl border-t border-white/20 bg-black/95 text-white"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-3 py-2">
            <span className="font-mono text-[11px] font-semibold text-white/80">
              {t("DEBUG CONSOLE, {count} lines", { count: entries.length })}
              {buildLabel ? <span className="ml-2 text-primary">{buildLabel}</span> : null}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const next = !depthOn;
                  setDepthEveryFrameWanted(next);
                  setDepthOn(next);
                }}
                aria-pressed={depthOn}
                className={`h-7 rounded-full px-2 font-mono text-[10px] ${depthOn ? "bg-primary text-primary-foreground" : "bg-white/10"}`}
              >
                {depthOn ? t("Depth: on") : t("Depth: off")}
              </button>
              <button
                type="button"
                onClick={() => setShowKept((k) => !k)}
                aria-pressed={showKept}
                className={`h-7 rounded-full px-2 font-mono text-[10px] ${showKept ? "bg-primary text-primary-foreground" : "bg-white/10"}`}
              >
                {showKept ? t("Recent") : t("Kept ({count})", { count: keptEntries.length })}
              </button>
              <button
                type="button"
                onClick={() => (showKept ? clearKeptDebug() : clearDebug())}
                aria-label={t("Clear log")}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("Close")}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div ref={listRef} className="select-text flex-1 overflow-y-auto px-3 py-2">
            {showKept && (
              <p className="mb-1 font-mono text-[10px] font-semibold text-amber-300">
                {t("KEPT: failures, held or queued saves, every video result. {count} lines, newest last.", {
                  count: keptEntries.length,
                })}
              </p>
            )}
            {(showKept ? keptEntries : entries).length === 0 && (
              <p className="font-mono text-[10px] text-white/40">{t("Nothing logged yet.")}</p>
            )}
            {(showKept ? keptEntries : entries).map((e, i) => {
              // A kept line can be days old, so it carries its date and hour; a recent one does not.
              const time = showKept
                ? new Date(e.t).toLocaleString(undefined, {
                    hour12: false,
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })
                : new Date(e.t).toLocaleTimeString(undefined, {
                    hour12: false,
                    minute: "2-digit",
                    second: "2-digit",
                  });
              return (
                <div key={i} className="mb-0.5 font-mono text-[10px] leading-tight">
                  <span className="text-white/40">{time} </span>
                  <span
                    className={
                      e.tag === "AUTH"
                        ? "text-amber-400"
                        : e.tag === "NAV"
                          ? "text-sky-400"
                          : "text-emerald-400"
                    }
                  >
                    [{e.tag}]
                  </span>{" "}
                  <span className="text-white/80">{e.message}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
