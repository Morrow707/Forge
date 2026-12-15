/* Scott, 2026-12-15, on the "Where to film from / Keep in frame" card the bar tracker opened on
 * every camera: "Take them all out, no warnings." The camera is built to be filmed from wherever
 * the athlete stands (Rule #1), so no surface tells them where to put the phone, before a take or
 * after it. exercise-camera-profile.ts keeps its per-lift view text for the diagnostics and the
 * tests; nothing an athlete sees may draw it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(process.cwd(), "client/src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

const stripComments = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .replace(/^\s*\/\/.*$/gm, "");

const SCREENS = [...files(join(ROOT, "components")), ...files(join(ROOT, "pages"))];

describe("no screen tells the athlete where to film from", () => {
  it("finds the screens it is scanning", () => {
    expect(SCREENS.some((f) => f.endsWith("av-bar-tracker-dialog.tsx"))).toBe(true);
  });

  it("no screen draws the per-lift filming guidance", () => {
    const offenders = SCREENS.filter((f) => /filmGuidanceForExercise\s*\(/.test(stripComments(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("no screen carries the filming card's heading", () => {
    const offenders = SCREENS.filter((f) => /["'`]Where to film from["'`]|["'`]Keep in frame["'`]/i.test(stripComments(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("the comment strip cannot hide a live call", () => {
    expect(stripComments('// filmGuidanceForExercise(x)\nconst g = 1;')).not.toMatch(/filmGuidanceForExercise\(/);
    expect(stripComments('const g = filmGuidanceForExercise(x);')).toMatch(/filmGuidanceForExercise\(/);
  });
});
