/**
 * SEPARATE BUT EQUAL, FOR EVERY TRACKER.
 *
 * Scott, 2026-12-11: "Make every camera system work on every lift, also make sure they are
 * separate but equal, we've got maybe like 40 sprint drills? Similar, so code should read similar,
 * but changing something on a 40 yard dash doesn't accidentally change something on a 60 yard
 * dash. A barbell bench calibration doesn't change an incline calibration."
 *
 * SEPARATE: every place a number can be fitted or learned is keyed by the lift's or drill's EXACT
 * name. Each case hands one name a made-up entry and asserts the neighbour is untouched: the
 * per-lift record, LiDAR's learned versions, overwatch's learned versions and the second
 * skeleton's learned versions.
 *
 * EQUAL: every native tracker dialog in the components directory resolves its own record and
 * hands overwatch its settings both at Record and at Stop. The dialogs are read off the directory,
 * never a list, so a ninth native tracker is held to this the day it is written.
 *
 * It proves plumbing, not accuracy: no drill here has been filmed beside a sensor.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cameraTunablesFor, FITTED_OVERRIDES, TRACKER_FOR_TRACKING_LEVEL } from "./camera-tunables-by-lift";
import { applyLearnedLidar, type LidarVersion } from "./lidar-learning";
import { overwatchSettingsFor, type OverwatchVersion } from "./overwatch-learning";
import { learnedSecondSkeletonFor, type SecondSkeletonVersion } from "./second-skeleton-learning";
import { DRILL_OBJECT_CLASSES, objectClassForSkillType } from "./drill-object-class";

const COMPONENTS = join(__dirname, "..", "client", "src", "components");

const SHARED_SPRINT_GATE_YPS = 15;
const SCRIBBLE = -999;
const MADE_UP_BIAS = 0.1;
const MADE_UP_FLOOR = 0.2;
const MADE_UP_SCALE = 0.004;
const MADE_UP_UNCERTAINTY = 0.06;
const MADE_UP_LOCK_DISTANCE = 3.5;
const MADE_UP_PLATE_SIZE = 1.6;
const MADE_UP_DEVIATION = 1.5;
const MADE_UP_LIDAR = {
  biasFraction: MADE_UP_BIAS,
  uncertaintyFloor: MADE_UP_FLOOR,
  scale: MADE_UP_SCALE,
  uncertaintyFraction: MADE_UP_UNCERTAINTY,
};
const MADE_UP_OVERWATCH = {
  maxLockDistanceInYardsticks: MADE_UP_LOCK_DISTANCE,
  maxPlateSizeInYardsticks: MADE_UP_PLATE_SIZE,
  maxYardstickDeviationRatio: MADE_UP_DEVIATION,
};
const DEPTH_STEP: Record<string, number> = { "(": 1, ")": -1 };
const MADE_UP_AGREEMENT = 0.15;
const NATIVE_TRACKERS_AT_LEAST = 8;
const DETECTOR_CLASSES_AT_LEAST = 4;

/** Where an end-of-line comment starts on a line, or -1. The two slashes only count when the
 *  quotes before them are balanced, so the slashes of a URL inside a string are kept. */
function lineCommentStart(line: string): number {
  const found = Array.from(line).reduce(
    (state, ch, i) => {
      if (state.cut !== -1) return state;
      if (state.quote) return ch === state.quote && line[i - 1] !== "\\" ? { ...state, quote: "" } : state;
      if (ch === '"' || ch === "'" || ch === "`") return { ...state, quote: ch };
      return ch === "/" && line[i + 1] === "/" ? { ...state, cut: i } : state;
    },
    { cut: -1, quote: "" },
  );
  return found.cut;
}

/** Comments out, so prose about a call is never read as the call. A block comment counts only
 *  where its opener starts the line (after spaces). */
function stripComments(src: string): string {
  const kept = src.split("\n").reduce(
    (state, line) => {
      const trimmed = line.trimStart();
      if (state.inBlock) return { ...state, inBlock: !line.includes("*/") };
      if (trimmed.startsWith("/*")) return { ...state, inBlock: !trimmed.includes("*/") };
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) return state;
      const cut = lineCommentStart(line);
      return { ...state, lines: [...state.lines, cut === -1 ? line : line.slice(0, cut)] };
    },
    { lines: [] as string[], inBlock: false },
  );
  return kept.lines.join("\n");
}

/** The index of the bracket that closes the one at `open`, matched on the call's own brackets. */
function closingParen(src: string, open: number): number {
  const walked = Array.from(src.slice(open)).reduce(
    (state, ch, i) => {
      if (state.end !== -1) return state;
      const depth = state.depth + (DEPTH_STEP[ch] ?? 0);
      return depth === 0 ? { depth, end: open + i } : { depth, end: -1 };
    },
    { depth: 0, end: -1 },
  );
  return walked.end;
}

/** The text between the parentheses of every `name(` call in a source file. */
function callArguments(src: string, name: string): string[] {
  const needle = `${name}(`;
  return src
    .split(needle)
    .slice(1)
    .map((_, n) => {
      const at = src.split(needle).slice(0, n + 1).join(needle).length;
      const open = at + needle.length - 1;
      return { before: src[at - 1] ?? " ", text: src.slice(open + 1, closingParen(src, open)) };
    })
    // A letter, digit, underscore or dollar sign just before the name means a longer identifier:
    // "restartRecording(" is not a call of "startRecording(". Matches "t", rejects " " and ".".
    // https://regex101.com/?regex=%5BA-Za-z0-9_%24%5D&testString=t
    .filter((call) => !/[A-Za-z0-9_$]/.test(call.before))
    .map((call) => call.text);
}

const PAIRS: [string, string, "bar" | "sprint"][] = [
  ["40-Yard Dash", "60-Yard Dash", "sprint"],
  ["20-Yard Dash", "40-Yard Dash", "sprint"],
  ["Bench Press", "Incline Bench Press", "bar"],
  ["Back Squat", "Front Squat", "bar"],
];

describe("every lift and drill is separate", () => {
  it("gives two similar lifts or drills two records that share no object", () => {
    PAIRS.forEach(([a, b, tracker]) => {
      const first = cameraTunablesFor(a, null, tracker);
      const second = cameraTunablesFor(b, null, tracker);
      expect(first.values).not.toBe(second.values);
      const before = { ...second.values };
      (Object.keys(first.values) as (keyof typeof first.values)[]).forEach((key) => {
        first.values[key] = SCRIBBLE;
      });
      expect(second.values, `writing to ${a}'s record reached ${b}'s`).toEqual(before);
      // A fresh resolve of the first is untouched by the scribble: nothing is cached.
      expect(cameraTunablesFor(a, null, tracker).values.maxPlausibleSprintSpeedYps).toBe(SHARED_SPRINT_GATE_YPS);
    });
  });

  it("keeps a number fitted on the bench press off the incline bench press", () => {
    expect(FITTED_OVERRIDES["Bench Press"], "the bench has fitted numbers; this case needs them").toBeTruthy();
    const bench = cameraTunablesFor("Bench Press", "horizontal_press_or_row");
    const incline = cameraTunablesFor("Incline Bench Press", "horizontal_press_or_row");
    expect(Object.values(bench.sources)).toContain("fitted");
    expect(Object.values(incline.sources), "the incline bench is reading somebody's fitted number").not.toContain("fitted");
    (Object.keys(FITTED_OVERRIDES["Bench Press"]) as (keyof typeof bench.values)[]).forEach((key) => {
      expect(bench.sources[key]).toBe("fitted");
      expect(incline.sources[key]).not.toBe("fitted");
    });
  });

  it("matches a fitted record by the exact name, never by a name that contains it", () => {
    Object.keys(FITTED_OVERRIDES)
      .flatMap((fitted) =>
        [`Incline ${fitted}`, `${fitted} (Paused)`, fitted.toLowerCase(), `${fitted} `].map((near) => ({ fitted, near })),
      )
      .filter(({ near }) => !(near in FITTED_OVERRIDES))
      .forEach(({ fitted, near }) => {
        const sources = Object.values(cameraTunablesFor(near, null).sources);
        expect(sources, `"${near}" picked up "${fitted}"'s fitted numbers`).not.toContain("fitted");
      });
  });

  it("gives the 40-yard dash its own speed gate field, in the sprint's own units", () => {
    const forty = cameraTunablesFor("40-Yard Dash", null, TRACKER_FOR_TRACKING_LEVEL.sprint ?? "sprint");
    expect(forty.tracker).toBe("sprint");
    expect(forty.values.maxPlausibleSprintSpeedYps).toBe(SHARED_SPRINT_GATE_YPS);
    expect(forty.identity).toBe("40-Yard Dash");
  });

  it("applies a learned LiDAR version to the one drill it was learned on", () => {
    const versions = [
      {
        id: "lidar-40-yard-dash-v1",
        exercise: "40-Yard Dash",
        biasFraction: MADE_UP_LIDAR.biasFraction,
        uncertaintyFloor: MADE_UP_LIDAR.uncertaintyFloor,
      },
    ] as unknown as readonly LidarVersion[];
    const reading = { scale: MADE_UP_LIDAR.scale, uncertaintyFraction: MADE_UP_LIDAR.uncertaintyFraction };
    const forty = applyLearnedLidar(reading, "40-Yard Dash", versions);
    const sixty = applyLearnedLidar(reading, "60-Yard Dash", versions);
    expect(forty.learnedVersion).toBe("lidar-40-yard-dash-v1");
    expect(forty.scale).not.toBe(reading.scale);
    expect(sixty.learnedVersion).toBeNull();
    expect(sixty.scale).toBe(reading.scale);
    expect(sixty.uncertaintyFraction).toBe(reading.uncertaintyFraction);
  });

  it("applies a learned overwatch version to the one lift it was learned on", () => {
    const registry = cameraTunablesFor("Incline Bench Press", null).values;
    const versions = [
      { id: "overwatch-bench-press-v1", exercise: "Bench Press", settings: MADE_UP_OVERWATCH },
    ] as unknown as readonly OverwatchVersion[];
    expect(overwatchSettingsFor("Bench Press", registry, versions).settings).toEqual(MADE_UP_OVERWATCH);
    const incline = overwatchSettingsFor("Incline Bench Press", registry, versions);
    expect(incline.version).not.toBe("overwatch-bench-press-v1");
    expect(incline.settings.maxLockDistanceInYardsticks).toBe(registry.maxLockDistanceInYardsticks);
    expect(incline.settings.maxPlateSizeInYardsticks).toBe(registry.maxPlateSizeInYardsticks);
    expect(incline.settings.maxYardstickDeviationRatio).toBe(registry.maxYardstickDeviationRatio);
  });

  it("applies a learned second-skeleton version to the one drill it was learned on", () => {
    const versions = [
      { id: "second-40-yard-dash-v1", exercise: "40-Yard Dash", jointOffsets: {}, agreementMaxErrorTorso: MADE_UP_AGREEMENT },
    ] as unknown as readonly SecondSkeletonVersion[];
    expect(learnedSecondSkeletonFor("40-Yard Dash", versions)?.version).toBe("second-40-yard-dash-v1");
    expect(learnedSecondSkeletonFor("60-Yard Dash", versions)).toBeNull();
  });
});

const nativeDialogs = readdirSync(COMPONENTS)
  .filter((f) => f.startsWith("av-") && f.endsWith("-tracker-dialog.tsx"))
  .sort();

const dialogSource = (f: string) => stripComments(readFileSync(join(COMPONENTS, f), "utf8"));

describe("every native tracker gets the same systems", () => {
  it("finds the native tracker dialogs on disk, never from a list", () => {
    expect(nativeDialogs.length).toBeGreaterThanOrEqual(NATIVE_TRACKERS_AT_LEAST);
    expect(nativeDialogs).toContain("av-sprint-tracker-dialog.tsx");
    expect(nativeDialogs).toContain("av-bar-tracker-dialog.tsx");
  });

  it("resolves its own record in every native dialog", () => {
    nativeDialogs.forEach((f) => {
      expect(callArguments(dialogSource(f), "cameraTunablesFor").length, `${f} resolves no record`).toBeGreaterThan(0);
    });
  });

  it("hands overwatch this lift's settings at Record AND at Stop in every native dialog", () => {
    nativeDialogs.forEach((f) => {
      const src = dialogSource(f);
      const starts = callArguments(src, "startRecording");
      const stops = callArguments(src, "stopRecordingAndAnalyze");
      expect(starts.length, `${f} never starts a recording`).toBeGreaterThan(0);
      expect(stops.length, `${f} never stops a recording`).toBeGreaterThan(0);
      starts.forEach((args) => expect(args, `${f} starts a recording without overwatch's settings`).toContain("arbiterTunables"));
      stops.forEach((args) => expect(args, `${f} stops a recording without overwatch's settings`).toContain("arbiterTunables"));
    });
  });

  it("asks for the LiDAR floor scan at Record in every native dialog", () => {
    nativeDialogs.forEach((f) => {
      callArguments(dialogSource(f), "startRecording").forEach((args) => {
        expect(args, `${f} starts a recording without asking LiDAR`).toContain("lidarFloorScan");
      });
    });
  });

  it("records whose record and which overwatch a take ran on in every native dialog", () => {
    nativeDialogs.forEach((f) => {
      const src = dialogSource(f);
      const recordsItsRecord = src.includes("liftRecord") || callArguments(src, "recordDiagnostics").length > 0;
      const recordsOverwatch = src.includes("overwatch:") || src.includes(".overwatch =") || callArguments(src, "recordDiagnostics").length > 0;
      expect(recordsItsRecord, `${f} does not record its per-lift record`).toBe(true);
      expect(recordsOverwatch, `${f} does not record its overwatch settings`).toBe(true);
    });
  });

  it("the comment strip is what keeps prose from passing for a call", () => {
    const prose = "// startRecording({ lidarFloorScan: true, arbiterTunables })\nstartRecording({ detectBox: true });";
    expect(callArguments(prose, "startRecording").some((a) => a.includes("arbiterTunables"))).toBe(true);
    const stripped = callArguments(stripComments(prose), "startRecording");
    expect(stripped).toHaveLength(1);
    expect(stripped[0]).not.toContain("arbiterTunables");
  });
});

describe("a mechanics drill asks the detector only for a ball it knows", () => {
  it("asks for a class the phone's detector accepts", () => {
    const swift = readFileSync(join(__dirname, "..", "ios", "App", "App", "AvBodyTrackingPlugin.swift"), "utf8");
    const opener = "static let supportedTrackingModes: Set<String> = [";
    const at = swift.indexOf(opener);
    expect(at, "could not find the phone's list of tracking modes").toBeGreaterThan(-1);
    const list = swift.slice(at + opener.length, swift.indexOf("]", at + opener.length));
    const modes = list.split(",").map((m) => m.trim().split('"').join("")).filter(Boolean);
    expect(modes.length).toBeGreaterThanOrEqual(DETECTOR_CLASSES_AT_LEAST);
    expect(DRILL_OBJECT_CLASSES.length).toBeGreaterThan(0);
    DRILL_OBJECT_CLASSES.forEach((cls) => expect(modes, `the phone would ignore "${cls}"`).toContain(cls));
  });

  it("asks for nothing where one skill type covers several different balls", () => {
    expect(objectClassForSkillType("Pitching")).toBe("baseball");
    expect(objectClassForSkillType("Full Swing")).toBe("golf_ball");
    expect(objectClassForSkillType("Serve")).toBe("tennis_ball");
    ["Throwing", "Shooting", "Serving", "QB Mechanics", "Kicking", "Sprint Mechanics", "Starts", null, undefined].forEach((mixed) => {
      expect(objectClassForSkillType(mixed), `${mixed} must not guess a ball`).toBeNull();
    });
  });
});
