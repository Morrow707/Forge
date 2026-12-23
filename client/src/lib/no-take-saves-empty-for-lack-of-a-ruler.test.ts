/**
 * THE REST OF RULE #1 ON THE SAVE PATHS (2026-11-29).
 *  - a take with a body and no ruler gets a number from an assumed stature, and says so;
 *  - LiDAR's stated trust follows the take's geometry and can only loosen;
 *  - a sprint or mechanics take whose analysis failed writes a row, without a set number.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ASSUMED_STATURE_IN, lastResortScale } from "./body-scale-fallback";
import { LIDAR_FLOOR_RULER_UNCERTAINTY, geometryUncertainty } from "./lidar-floor-ruler";
import { calibrateFromFrames } from "./pose-tracking";

const DIR = join(__dirname, "..", "components");
const read = (f: string) => readFileSync(join(DIR, f), "utf8");

/** A standing figure 600 units tall: nose at the top, ankles at the bottom. */
function standingFrames() {
  const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.9 }));
  const set = (i: number, x: number, y: number) => (lm[i] = { x, y, z: 0, visibility: 0.9 });
  set(0, 0, -600);
  set(11, -60, -500);
  set(12, 60, -500);
  set(23, -40, -300);
  set(24, 40, -300);
  set(25, -40, -150);
  set(26, 40, -150);
  set(27, -40, 0);
  set(28, 40, 0);
  // A hair of sway per frame: an exact repeat is read as one look at the athlete, not thirty.
  return Array.from({ length: 30 }, (_, i) => ({ worldLandmarks: lm.map((p) => ({ ...p, x: p.x + i * 0.3 })) }));
}

describe("a take with a body and no ruler still gets a number", () => {
  it("a real scale is passed through untouched and nothing is flagged", () => {
    expect(lastResortScale(0.0031, standingFrames())).toEqual({ scale: 0.0031, assumedStatureIn: null });
  });

  it("no real scale: the assumed stature gives one, and it is flagged", () => {
    const frames = standingFrames();
    const r = lastResortScale(null, frames);
    expect(r.assumedStatureIn).toBe(ASSUMED_STATURE_IN);
    expect(r.scale).toBe(calibrateFromFrames(frames, ASSUMED_STATURE_IN));
    expect(r.scale).toBeGreaterThan(0);
  });

  it("no body at all: still null, never an invented number", () => {
    expect(lastResortScale(null, [])).toEqual({ scale: null, assumedStatureIn: null });
  });

  it("jump, kettlebell and med ball all read it", () => {
    for (const f of ["av-jump-tracker-dialog.tsx", "av-kb-swing-tracker-dialog.tsx", "av-medball-tracker-dialog.tsx"]) {
      const src = read(f);
      expect(src).toMatch(/const scaleFactor = lastResort\.scale;/);
      expect(src).toMatch(/assumedStatureIn: lastResort\.assumedStatureIn/);
    }
  });
});

describe("LiDAR's trust follows the take's geometry", () => {
  const FOV_1X = 70;
  const FOV_HALF = 108;
  it("a high tripod close in keeps the floor value", () => {
    expect(geometryUncertainty(FOV_1X, 0.4)).toBe(LIDAR_FLOOR_RULER_UNCERTAINTY);
  });
  it("a low tripod far away is trusted less", () => {
    expect(geometryUncertainty(FOV_1X, 0.1)).toBeGreaterThan(LIDAR_FLOOR_RULER_UNCERTAINTY * 2);
  });
  it("a wider lens is trusted less at the same geometry", () => {
    expect(geometryUncertainty(FOV_HALF, 0.2)).toBeGreaterThan(geometryUncertainty(FOV_1X, 0.2));
  });
  it("it never goes under the floor value", () => {
    for (const down of [0.05, 0.1, 0.3, 0.6, 0.99]) {
      expect(geometryUncertainty(FOV_1X, down)).toBeGreaterThanOrEqual(LIDAR_FLOOR_RULER_UNCERTAINTY);
    }
  });
  it("the bar and jump trackers state the take's own value, not the constant", () => {
    for (const f of ["av-bar-tracker-dialog.tsx", "av-jump-tracker-dialog.tsx"]) {
      // The take's own reading, with only the lift's learned version applied (shared/lidar-learning.ts).
      // ...and only a version learned from this take's own kind of reading (2026-12-08).
      expect(read(f)).toContain("applyLearnedLidar(lidarRuler.reading, exerciseName, undefined, lidarReadAtOf(lidarRuler.reading), lidarLensOf(lidarFovDeg))");
      expect(read(f)).toContain("uncertaintyFraction: lidarLearned.uncertaintyFraction");
      expect(read(f)).not.toContain("LIDAR_FLOOR_RULER_UNCERTAINTY");
    }
  });
});

describe("a sprint or mechanics take whose analysis failed writes a row", () => {
  for (const [file, level] of [
    ["av-sprint-tracker-dialog.tsx", "sprint"],
    ["av-mechanics-tracker-dialog.tsx", "mechanics"],
  ] as const) {
    it(`${file} posts the failure, with no set number`, () => {
      const src = read(file);
      const at = src.indexOf("const failure = lastAnalysisFailure();");
      expect(at).toBeGreaterThan(0);
      const open = src.indexOf("saveSkillSession(", at);
      let depth = 0;
      let end = open;
      for (let i = src.indexOf("(", open); i < src.length; i++) {
        if (src[i] === "(") depth++;
        if (src[i] === ")" && --depth === 0) {
          end = i;
          break;
        }
      }
      const call = src.slice(open, end);
      expect(call).toContain(`trackingLevel: "${level}"`);
      expect(call).toContain("analysisFailedDiagnostics(failure");
      expect(call).not.toMatch(/\bsetNumber\b/);
      expect(call).not.toMatch(/\bdate\b/);
    });
  }
});

describe("the bar tracker and the sled, 2026-11-29", () => {
  it("the bar falls back to an assumed stature only when the vote produced nothing", () => {
    const src = read("av-bar-tracker-dialog.tsx");
    expect(src).toContain("const scaleAtBody = (plateJoinsHere ? plateVote.scaleAfter : null) ?? scaleVerdict.scale ?? assumedScale;"); // an earned plate joins the vote first (round thirty-nine)
    expect(src).toMatch(/const assumedScale =\s*scaleVerdict\.scale != null\s*\? null/);
    expect(src).toContain("assumedStatureIn: assumedScale != null ? ASSUMED_STATURE_IN : null,");
  });

  it("the sled's failed-analysis row carries its reason to the page", () => {
    const sled = read("av-horizontal-load-tracker-dialog.tsx");
    expect(sled).toMatch(/onCapture\(\s*null,\s*salvagedVideoUrl,\s*null,\s*analysisFailedDiagnostics\(/);
    expect(sled).not.toMatch(/onCapture\(null, salvagedVideoUrl, null\)/);
    const page = readFileSync(join(DIR, "..", "pages", "workout.tsx"), "utf8");
    expect(page).toContain("trackingDiagnostics: metrics?.trackingDiagnostics ?? failureDiagnostics ?? null,");
  });
});

describe("the web trackers, read line by line 2026-11-29", () => {
  const strip = (src: string) =>
    src
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join("\n");

  it("no web set tracker ties frame capture to the video recorder", () => {
    for (const f of ["kb-swing-tracker-dialog.tsx", "medball-tracker-dialog.tsx", "swing-tracker-dialog.tsx"]) {
      const src = strip(read(f));
      expect(src).not.toMatch(/recorderRef\.current\?\.state === "recording" && landmarks/);
      expect(src).toContain("if (capturingRef.current && landmarks && worldLandmarks)");
    }
  });

  it("the web sprint can be stopped and marked by hand, and saved without a time", () => {
    const src = strip(read("sprint-tracker-dialog.tsx"));
    expect(src).toContain("onClick={stopCaptureManually}");
    expect(src).toContain('step === "manual"');
    expect(src).toContain("buildManualSprintResult(");
    expect(src).toContain("onClick={saveWithoutATime}");
  });

  it("the web sled's manual step is not a dead end, and retry runs one loop", () => {
    const src = strip(read("horizontal-load-tracker-dialog.tsx"));
    expect(src).toContain("onClick={saveWithoutATime}");
    expect(src).toMatch(/if \(rafRef\.current\) cancelAnimationFrame\(rafRef\.current\);\s*rafRef\.current = requestAnimationFrame\(tick\);/);
  });

  it("the web bar's empty rows carry diagnostics and do not claim a clip was saved", () => {
    const src = strip(read("bar-tracker-dialog.tsx"));
    expect(src).not.toMatch(/setResult\(\{ \.\.\.EMPTY_WEB_REP_METRICS \}\)/);
    expect(src).not.toMatch(/return \{ \.\.\.EMPTY_WEB_JUMP_METRICS \};/);
    expect(src).not.toContain("on this take. The clip is saved.");
    expect(src).not.toContain("an angled camera skews the reading");
  });
});

