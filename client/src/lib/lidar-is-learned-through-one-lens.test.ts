/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- a test: the numbers are the takes' own, and each regex is explained where it is used */
/* A LEARNED LIDAR VERSION BELONGS TO ONE LENS (2026-12-21).
 *
 * The dumbbell press's first version was learned on 0.5x takes, where LiDAR read 22-32% under the
 * OVR's scale. On the five 1x takes of 2026-12-18 it read 9-21% under, the 0.5x version was
 * applied anyway, and the set's range read +13.1, +13.0, -0.5, +8.5, +15.8%. See LidarLens in
 * shared/lidar-learning.ts. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCURACY_LEDGER, lidarLensOfRow } from "@shared/accuracy-ledger";
import { LIDAR_VERSIONS, applyLearnedLidar, learnedLidarFor, lidarLensOf } from "@shared/lidar-learning";
import { lidarLearnings, lidarRows } from "./lidar-learning-score";
import { errorPctFor } from "./ledger-replay";

const PRESS = "Dumbbell Shoulder Press";
const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
// Whole-line comments only: a line whose first non-space characters open a comment.
const stripComments = (src: string) =>
  src
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
const meanAbs = (xs: number[]) => xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length;

describe("the lens a LiDAR reading was taken through", () => {
  it("is read off the field of view the take recorded", () => {
    expect(lidarLensOf(73.3)).toBe("wide");
    expect(lidarLensOf(106.2)).toBe("ultraWide");
    expect(lidarLensOf(null)).toBeNull();
    expect(lidarLensOf(0)).toBeNull();
  });

  it("every version on record says which lens it was learned through", () => {
    expect(LIDAR_VERSIONS.length).toBeGreaterThan(0);
    expect(LIDAR_VERSIONS.filter((v) => v.lens !== "wide" && v.lens !== "ultraWide").map((v) => v.id)).toEqual([]);
  });

  it("a ledger row sealed before the field was recorded is a 0.5x take; the 12-18 rows are 1x", () => {
    const withLidar = lidarRows();
    const before = withLidar.filter((r) => r.date < "2026-12-18");
    const friday = withLidar.filter((r) => r.date === "2026-12-18");
    expect(before.length).toBeGreaterThan(20);
    expect(friday.length).toBe(15);
    expect(before.filter((r) => lidarLensOfRow(r) !== "ultraWide").map((r) => r.id)).toEqual([]);
    expect(friday.filter((r) => lidarLensOfRow(r) !== "wide").map((r) => r.id)).toEqual([]);
  });
});

describe("which version a reading takes", () => {
  it("the press takes the version learned through the reading's own lens", () => {
    expect(learnedLidarFor(PRESS, LIDAR_VERSIONS, "over_the_feet", "ultraWide")?.id).toBe("lidar-dumbbell-shoulder-press-v1");
    expect(learnedLidarFor(PRESS, LIDAR_VERSIONS, "over_the_feet", "wide")?.id).toBe("lidar-dumbbell-shoulder-press-v2");
  });

  it("the 1x version corrects less than the 0.5x one", () => {
    const reading = { scale: 0.002, uncertaintyFraction: 0.1 };
    const wide = applyLearnedLidar(reading, PRESS, LIDAR_VERSIONS, "over_the_feet", "wide");
    const ultra = applyLearnedLidar(reading, PRESS, LIDAR_VERSIONS, "over_the_feet", "ultraWide");
    expect(wide.scale).toBeGreaterThan(reading.scale);
    expect(wide.scale).toBeLessThan(ultra.scale);
  });

  it("a lift with no version through the reading's lens keeps the one it has", () => {
    expect(learnedLidarFor("Bench Press", LIDAR_VERSIONS, "pose_depth", "wide")?.id).toBe("lidar-bench-press-v1");
    // The squat had none at 1x until its four clean 12-21 sets taught one (v2); the 12-28 sets
    // taught v3 (same bias, stated looser).
    expect(learnedLidarFor("Back Squat", LIDAR_VERSIONS, "over_the_feet", "wide")?.id).toBe("lidar-back-squat-v3");
    expect(learnedLidarFor("Back Squat", LIDAR_VERSIONS, "over_the_feet", "ultraWide")?.id).toBe("lidar-back-squat-v1");
  });

  it("the kind of reading still decides first: the row's pose-depth version never reaches a reading at the feet", () => {
    expect(learnedLidarFor("Single-Arm Dumbbell Row", LIDAR_VERSIONS, "feet", "wide")).toBeNull();
  });
});

describe("what the lens rule does to the press against the OVR", () => {
  const friday = ACCURACY_LEDGER.filter((r) => r.exercise === PRESS && r.date === "2026-12-18");
  const earlier = ACCURACY_LEDGER.filter((r) => r.exercise === PRESS && r.date < "2026-12-18");

  it("the five 1x sets read closer than they did under the 0.5x version (10.17% as shipped)", () => {
    expect(friday.length).toBe(5);
    const now = meanAbs(friday.map((r) => errorPctFor(r)));
    expect(now).toBeLessThan(7.5);
    expect(now).toBeGreaterThan(6.5);
  });

  it("the press's 0.5x sets still take the 0.5x version", () => {
    const withLidar = earlier.filter((r) => r.uncertaintiesAsFilmed.lidar != null);
    expect(withLidar.length).toBeGreaterThan(3);
    const taken = withLidar.map((r) => learnedLidarFor(r.exercise, LIDAR_VERSIONS, r.lidarReadAt, lidarLensOfRow(r))?.id);
    expect([...new Set(taken)]).toEqual(["lidar-dumbbell-shoulder-press-v1"]);
  });

  it("the learner teaches the press from the takes filmed through its newest take's lens", () => {
    const press = lidarLearnings().find((l) => l.exercise === PRESS);
    expect(press?.lens).toBe("wide");
    // The five of 2026-12-18, the five of 2026-12-22 and sets 1 and 5 of 2026-12-29, all at 1x. Sets 2 to 4 of
    // 12-29 took their distance from LiDAR's own depth at the feet, a different kind of reading.
    expect(press?.takes).toBe(12);
    // Held out, each set predicted from the other four: 8.62% against 10.17% under the 0.5x version.
    const v2 = LIDAR_VERSIONS.find((v) => v.id === "lidar-dumbbell-shoulder-press-v2");
    expect(v2?.evidence.heldOutMeanAbsErrorPct).toBeLessThan(v2?.evidence.meanAbsErrorPctBefore ?? 0);
    expect(v2?.lens).toBe("wide");
  });
});

describe("every place the phone applies a version hands it the take's lens", () => {
  it.each([
    ["client/src/components/av-bar-tracker-dialog.tsx", "lidarLensOf(lidarFovDeg)"],
    ["client/src/components/av-jump-tracker-dialog.tsx", "lidarLensOf(lidarFovDeg)"],
    ["client/src/lib/lidar-floor-witness.ts", "lidarLensOf(fovDeg)"],
  ])("%s", (file, lens) => {
    const src = stripComments(read(file));
    // The whole call, from its name to the closing bracket of its arguments on one line.
    const calls = src.match(/applyLearnedLidar\([^\n]*\)/g) ?? [];
    expect(calls.length).toBe(1);
    expect(calls[0]).toContain(lens);
  });
});
