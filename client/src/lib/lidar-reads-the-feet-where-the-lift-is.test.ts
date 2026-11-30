import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  depthOfFloorPixel,
  feetLowestInTheImage,
  feetWhereTheyDwell,
  geometryUncertainty,
  gravityInImage,
  handsOverFeetRatio,
} from "./lidar-floor-ruler";
import { reconcileScaleEstimates } from "./pose-tracking";

/** Round thirty, 2026-11-30, set 2 on build 886 beside the OVR: the first bar lifts with LiDAR.
 *  The Back Squat's LiDAR scale came out 17% low. Two causes, both in how the floor's distance
 *  reaches the bar, and both replayed here off the take's own stored ankles and wrists. */
const takes = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "ovr-2026-11-30-set-2-export.json"), "utf8")) as any[];
const W = 720;
const H = 1280;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

function feetOf(take: any) {
  const lidar = take.trackingDiagnostics.calibration.lidarFloor;
  const rec = take.trackingDiagnostics.recording;
  const gravity = gravityInImage(rec.cameraPitchDeg, rec.cameraRollDeg, false);
  const plane = lidar.scan.cameraHeightM - lidar.ankleHeightM;
  const focal = (H * 0.5) / Math.tan((lidar.fovDeg * Math.PI) / 360);
  const frames = take.bodyWitnessTrace.points
    .filter((p: any) => p.an != null)
    .map((p: any) => {
      const py = (H + p.an) / H;
      return {
        py,
        z: depthOfFloorPixel(W / 2, py * H, W, H, lidar.fovDeg, gravity, plane) as number,
        ankle: [W / 2, py * H] as [number, number],
        wrist: p.wr != null ? ([W / 2, H + p.wr] as [number, number]) : null,
        focal,
        centre: [W / 2, H / 2] as [number, number],
      };
    })
    .filter((r: any) => r.z != null && r.z > 0.3 && r.z < 15);
  return { lidar, gravity, plane, frames: frames as { py: number; z: number; ankle: [number, number]; wrist: [number, number] | null; focal: number; centre: [number, number] }[] };
}

const squat = takes.find((t) => t.exerciseName === "Back Squat");
const rdl = takes.find((t) => t.exerciseName === "Romanian Deadlift");
const SQUAT_SENSOR_ROM_CM = 74.37; // OVR 28.9, 29.0, 28.5, 30.3, 29.7 in
const RDL_SENSOR_ROM_CM = 59.34; // OVR 24.7, 23.9, 24.2, 23.2, 22.8, 22.4, 22.6, 23.1 in

describe("the feet LiDAR reads on a bar lift are the feet under the bar", () => {
  it("the lowest feet in the image are the walk to the rack: the squat as it shipped", () => {
    const { lidar, frames } = feetOf(squat);
    const walk = feetLowestInTheImage(frames);
    expect(median(walk.map((r: any) => r.z))).toBeCloseTo(lidar.distanceM, 1); // 1.95m, what the phone read
    expect(walk.length).toBeLessThan(frames.length * 0.2);
  });

  it("where the feet dwell is the lift: 2.8m on the squat, most of the take", () => {
    const { frames } = feetOf(squat);
    const lift = feetWhereTheyDwell(frames);
    expect(median(lift.map((r: any) => r.z))).toBeGreaterThan(2.7);
    expect(median(lift.map((r: any) => r.z))).toBeLessThan(2.9);
    expect(lift.length).toBeGreaterThan(frames.length * 0.6);
  });

  it("on the RDL (bar at the feet, a short walk) both rules read the same distance", () => {
    const { lidar, frames } = feetOf(rdl);
    expect(median(feetWhereTheyDwell(frames).map((r: any) => r.z))).toBeCloseTo(lidar.distanceM, 1);
    expect(median(feetLowestInTheImage(frames).map((r: any) => r.z))).toBeCloseTo(lidar.distanceM, 1);
  });

  it("feet that never move keep every frame, and an empty take reads nothing", () => {
    const still = Array.from({ length: 50 }, (_, i) => ({ py: 0.7 + (i % 3) * 0.001 }));
    expect(feetWhereTheyDwell(still)).toHaveLength(50);
    expect(feetWhereTheyDwell([])).toEqual([]);
  });

  it("a walk-in spread over the frame never outvotes a shorter stand in one place", () => {
    const walk = Array.from({ length: 60 }, (_, i) => ({ py: 0.98 - i * 0.004 }));
    const stand = Array.from({ length: 40 }, () => ({ py: 0.68 }));
    const read = feetWhereTheyDwell([...walk, ...stand]);
    expect(read.every((r) => Math.abs(r.py - 0.68) <= 0.02)).toBe(true);
  });
});

describe("the bar over the feet: the hands' distance by geometry", () => {
  it("a bar on the back sits a little NEARER than the feet under a lens tilted down, never 14% farther", () => {
    const { lidar, gravity, frames } = feetOf(squat);
    const hands = handsOverFeetRatio(feetWhereTheyDwell(frames), gravity)!;
    expect(lidar.depthRatioToFeet).toBeCloseTo(1.145, 2); // what the 3D pose said on the phone
    expect(hands.ratio).toBeGreaterThan(0.9);
    expect(hands.ratio).toBeLessThan(1);
  });

  it("with both fixes the squat's LiDAR lands within 3% of the scale the OVR requires, and the blend with it", () => {
    const { lidar, gravity, plane, frames } = feetOf(squat);
    const cal = squat.trackingDiagnostics.calibration;
    const lift = feetWhereTheyDwell(frames);
    const z = median(lift.map((r: any) => r.z));
    const hands = handsOverFeetRatio(lift, gravity)!;
    const perMetre = lidar.scale / (lidar.distanceM * lidar.depthRatioToFeet);
    const fixed = z * hands.ratio * perMetre;
    const required = (cal.scaleFactor * SQUAT_SENSOR_ROM_CM) / squat.reported.romCm;
    expect(lidar.scale / required - 1).toBeLessThan(-0.15); // as shipped: -17%
    expect(Math.abs(fixed / required - 1)).toBeLessThan(0.03);
    const blended = reconcileScaleEstimates(
      cal.scaleBlend.inputs.map((i: any) =>
        i.source === "lidar" ? { ...i, scale: fixed, uncertaintyFraction: Math.hypot(geometryUncertainty(lidar.fovDeg, plane / z), hands.sigmaFraction) } : i,
      ),
    ).scale as number;
    expect(Math.abs(blended / required - 1)).toBeLessThan(0.03); // -13.7% as filmed
  });

  it("the RDL is why a hinge keeps the 3D pose's ratio: geometry reads it 14% under the OVR", () => {
    const { lidar, gravity, frames } = feetOf(rdl);
    const cal = rdl.trackingDiagnostics.calibration;
    const lift = feetWhereTheyDwell(frames);
    const hands = handsOverFeetRatio(lift, gravity)!;
    const required = (cal.scaleFactor * RDL_SENSOR_ROM_CM) / rdl.reported.romCm;
    expect(Math.abs(lidar.scale / required - 1)).toBeLessThan(0.02); // pose ratio, as shipped: +0.8%
    expect((lidar.scale * hands.ratio) / lidar.depthRatioToFeet / required - 1).toBeLessThan(-0.1);
  });

  it("no wrist in view, or a ray that never meets the plane, gives no ratio", () => {
    const { gravity, frames } = feetOf(squat);
    expect(handsOverFeetRatio(frames.map((f: any) => ({ ...f, wrist: null })), gravity)).toBeNull();
  });
});

describe("which tracker reads which feet", () => {
  const strip = (src: string) =>
    src
      .split("\n")
      .filter((line) => !/^\s*(\/\*|\*|\/\/)/.test(line))
      .join("\n");
  const read = (f: string) => strip(readFileSync(join(__dirname, "..", "components", f), "utf8"));

  it("the bar tracker reads the feet where they dwell and carries the distance by geometry only when standing", () => {
    const bar = read("av-bar-tracker-dialog.tsx");
    expect(bar).toMatch(/feetStayOnTheFloor: true/);
    expect(bar).toMatch(/handsOverFeet: postureAllowsHeightCalibration\(posture\),/);
  });

  it("the jump tracker keeps the lowest feet (the box is above the floor)", () => {
    expect(read("av-jump-tracker-dialog.tsx")).not.toMatch(/feetStayOnTheFloor/);
  });

  it.each(["av-kb-swing-tracker-dialog.tsx", "av-medball-tracker-dialog.tsx", "av-swing-tracker-dialog.tsx"])("%s reads the feet where they dwell", (f) => {
    expect(read(f)).toMatch(/feetStayOnTheFloor: true/);
  });
});
