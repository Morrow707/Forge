import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { speedToShow } from "./speed-view";

/* Scott, 2026-12-28: "have there be a toggle between peak and average m/s some people care, and
 * have that transfer over from one exercise to the next". One choice per device, drawn by every
 * filmed set on the workout screen. */
const MEAN = 0.62;
const PEAK = 0.91;

describe("which bar speed a filmed set shows", () => {
  it("shows the chosen speed", () => {
    expect(speedToShow("avg", { meanVelocityMps: MEAN, peakVelocityMps: PEAK })).toEqual({ speed: MEAN, view: "avg" });
    expect(speedToShow("peak", { meanVelocityMps: MEAN, peakVelocityMps: PEAK })).toEqual({ speed: PEAK, view: "peak" });
  });

  it("falls back to the speed that was measured, and says which, so a display choice never blanks a set", () => {
    expect(speedToShow("peak", { meanVelocityMps: MEAN, peakVelocityMps: null })).toEqual({ speed: MEAN, view: "avg" });
    expect(speedToShow("avg", { meanVelocityMps: null, peakVelocityMps: PEAK })).toEqual({ speed: PEAK, view: "peak" });
    expect(speedToShow("avg", {})).toBeNull();
  });

  it("the workout screen keeps ONE choice for every exercise: a single hook call, read by the pill, the rep chips and the jump chip", () => {
    const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const page = strip(readFileSync(resolve(__dirname, "../pages/workout.tsx"), "utf8"));
    const hook = strip(readFileSync(resolve(__dirname, "speed-view.ts"), "utf8"));
    expect(page.match(/useSpeedView\(\)/g)).toHaveLength(1);
    expect(page.match(/speedToShow\(speedView, set\)/g)!.length).toBeGreaterThanOrEqual(3);
    expect(page).toContain("speedToShow(speedView, r)");
    expect(page).toContain("setSpeedView(view)");
    // Kept on the device and shared by every mounted copy, so it follows the athlete from one
    // exercise card to the next and survives a reload.
    expect(hook).toContain("window.localStorage.setItem(SPEED_VIEW_KEY, next)");
    expect(hook).toContain("listeners.forEach((l) => l(next))");
  });
});
