// WHICH BAR SPEED A FILMED SET SHOWS: its average or its peak (Scott, 2026-12-28: "have there be
// a toggle between peak and average m/s some people care, and have that transfer over from one
// exercise to the next"). Both numbers are measured and stored on every filmed set; this is only
// which one is drawn. One choice per device, shared by every exercise and every set on screen,
// the same pattern as the jump distance unit (distance-unit.ts).
import { useEffect, useState } from "react";

export type SpeedView = "avg" | "peak";

const SPEED_VIEW_KEY = "forge:speed-view";

export function loadSpeedView(): SpeedView {
  if (typeof window === "undefined") return "avg";
  return window.localStorage.getItem(SPEED_VIEW_KEY) === "peak" ? "peak" : "avg";
}

/** The number to draw for a set or a rep: the chosen one, or the other when the chosen one was
 *  not measured, so a set never shows a blank because of a display choice. */
export function speedToShow(
  view: SpeedView,
  speeds: { meanVelocityMps?: number | null; peakVelocityMps?: number | null },
): { speed: number; view: SpeedView } | null {
  const mean = speeds.meanVelocityMps ?? null;
  const peak = speeds.peakVelocityMps ?? null;
  if (view === "peak") return peak != null ? { speed: peak, view: "peak" } : mean != null ? { speed: mean, view: "avg" } : null;
  return mean != null ? { speed: mean, view: "avg" } : peak != null ? { speed: peak, view: "peak" } : null;
}

const listeners = new Set<(view: SpeedView) => void>();

export function useSpeedView(): [SpeedView, (next: SpeedView) => void] {
  const [view, setViewState] = useState<SpeedView>(loadSpeedView);

  useEffect(() => {
    listeners.add(setViewState);
    function onStorage(e: StorageEvent) {
      if (e.key === SPEED_VIEW_KEY) setViewState(loadSpeedView());
    }
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(setViewState);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  function setView(next: SpeedView) {
    window.localStorage.setItem(SPEED_VIEW_KEY, next);
    listeners.forEach((l) => l(next));
  }

  return [view, setView];
}
