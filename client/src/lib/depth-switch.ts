// The on/off switch for depth through the whole take (see depth-through-take.ts). Its own small
// file because the debug console, which is on the first paint, reads it.

const SWITCH_KEY = "forge.depthEveryFrame";

export function depthEveryFrameWanted(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(SWITCH_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDepthEveryFrameWanted(on: boolean): void {
  try {
    if (on) localStorage.setItem(SWITCH_KEY, "1");
    else localStorage.removeItem(SWITCH_KEY);
  } catch {
    // A phone that cannot keep the switch films without depth.
  }
}
