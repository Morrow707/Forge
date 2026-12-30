/* THE VIDEO SCREENS ARE WATCHED SIDEWAYS (Scott, 2026-12-23): "It's going to look better in
 * landscape, can we force it into landscape? Record in either and then be able to view in
 * landscape ... one video full screen with tools overlaid and then when there's two videos have
 * them be side by side with tools overlaid", and "it would look best landscape on iPad too".
 *
 * Two things, kept apart:
 *   1. TURNING THE DEVICE'S SCREEN (`useVideoLandscape`). Only the iPhone and iPad app can do it:
 *      while a compare screen, review editor or review player is open the app holds the screen
 *      sideways, and puts it back when the last one closes. A browser cannot be turned by a page,
 *      so there this does nothing and the layout below follows however the device is held.
 *   2. WHICH LAYOUT TO DRAW (`useStageLayout`). "Stage" is the picture filling the screen with
 *      the tools laid over it. It is drawn in the app (which is sideways by then) and on any
 *      touch device held sideways. A desktop browser keeps the roomy layout with the tools
 *      under the picture: there is space for both, and a mouse wants bigger targets apart.
 *
 * Recording is not touched: a clip is filmed upright or sideways as before.
 */
import { useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

type VideoLandscapeApi = {
  setVideoLandscape(options: { open: boolean }): Promise<{ open: boolean }>;
  setVideoFreeRotate(options: { open: boolean }): Promise<{ open: boolean }>;
};
// The method lives on the AppIcon plugin for the reason setStationOpen does: a new Swift file
// has to be added to the Xcode project by hand, and that one is already in it.
const AppIcon = registerPlugin<VideoLandscapeApi>("AppIcon");

const isIosApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

/** How many video screens are open. The compare screen opens the editor on top of itself, so
 *  the screen turns back only when the LAST one closes. */
let openScreens = 0;

/** Pure, for the test: what to tell the app after a screen opens (+1) or closes (-1). Null
 *  means say nothing (another video screen is still open, or already was). */
export function landscapeCallFor(before: number, change: 1 | -1): { count: number; call: boolean | null } {
  const count = Math.max(0, before + change);
  if (before === 0 && count === 1) return { count, call: true };
  if (before === 1 && count === 0) return { count, call: false };
  return { count, call: null };
}

async function tell(open: boolean): Promise<void> {
  if (!isIosApp()) return;
  try {
    await AppIcon.setVideoLandscape({ open });
  } catch {
    // An older build without the method: the screens still work upright.
  }
}

/** On the body while a video screen is open. index.css reads it to move pop-up messages off the
 *  corner buttons of the sideways layout ("Review saved" sat on the hide and close buttons). */
export const VIDEO_SCREEN_OPEN_CLASS = "video-screen-open";

/** Hold the app's screen sideways while this video screen is open. */
export function useVideoLandscape(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const opened = landscapeCallFor(openScreens, 1);
    openScreens = opened.count;
    if (opened.call != null) void tell(opened.call);
    if (typeof document !== "undefined") document.body.classList.add(VIDEO_SCREEN_OPEN_CLASS);
    return () => {
      const closed = landscapeCallFor(openScreens, -1);
      openScreens = closed.count;
      if (closed.call != null) void tell(closed.call);
      if (closed.count === 0 && typeof document !== "undefined") document.body.classList.remove(VIDEO_SCREEN_OPEN_CLASS);
    };
  }, [open]);
}

const SIDEWAYS_TOUCH = "(orientation: landscape) and (pointer: coarse)";

/** Pure, for the test: the app is always the stage; a browser is when a touch device is sideways. */
export function isStageLayout(iosApp: boolean, sidewaysTouch: boolean): boolean {
  return iosApp || sidewaysTouch;
}

/** True when the picture should fill the screen with the tools laid over it. */
export function useStageLayout(): boolean {
  const read = () =>
    isStageLayout(isIosApp(), typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(SIDEWAYS_TOUCH).matches);
  const [stage, setStage] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia(SIDEWAYS_TOUCH);
    const update = () => setStage(read());
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return stage;
}

/** How many demo videos are playing. The screen stops following the phone when the last stops. */
let freeRotateVideos = 0;

async function tellFreeRotate(open: boolean): Promise<void> {
  if (!isIosApp()) return;
  try {
    await AppIcon.setVideoFreeRotate({ open });
  } catch {
    // An older build without the method: the video still plays upright.
  }
}

/** A DEMO VIDEO TURNS WITH THE PHONE (Scott, 2026-12-30: "can we make it auto rotate when the
 *  screen rotates?"). While a demo video is playing the iPhone app's screen may be held either
 *  way; nothing is forced sideways. A browser already turns with the device. */
export function useVideoFreeRotate(playing: boolean): void {
  useEffect(() => {
    if (!playing) return;
    const opened = landscapeCallFor(freeRotateVideos, 1);
    freeRotateVideos = opened.count;
    if (opened.call != null) void tellFreeRotate(opened.call);
    return () => {
      const closed = landscapeCallFor(freeRotateVideos, -1);
      freeRotateVideos = closed.count;
      if (closed.call != null) void tellFreeRotate(closed.call);
    };
  }, [playing]);
}

/** True while a touch device is held sideways. */
export function useHeldSideways(): boolean {
  const read = () => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(SIDEWAYS_TOUCH).matches;
  const [sideways, setSideways] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia(SIDEWAYS_TOUCH);
    const update = () => setSideways(query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return sideways;
}

/** Pure, for the test: is the demo video filling the screen? Turning the phone decides it until
 *  the button is pressed; the button's choice holds until the phone is turned again. */
export function demoFillsTheScreen(heldSideways: boolean, chosen: boolean | null): boolean {
  return chosen ?? heldSideways;
}
