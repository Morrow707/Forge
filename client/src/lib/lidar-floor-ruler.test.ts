/**
 * THE LIDAR FLOOR RULER, DRIVEN ON GEOMETRY WHOSE ANSWER IS KNOWN.
 *
 * A camera of known height and tilt looking at feet on a floor at a known distance: the ruler has
 * to give back that distance, and the metres-per-pixel that distance implies, for a short athlete
 * and a tall one, upright and tilted, portrait and landscape -- and it has to refuse (with a reason,
 * never a number) when it has no scan, no floor or no feet.
 */
import { describe, expect, it } from "vitest";
import { depthOfFloorPixel, gravityInImage, LIDAR_FLOOR_RULER_UNCERTAINTY, lidarFloorScale, type LidarFloorScan } from "./lidar-floor-ruler";
import type { PoseFrame } from "./native-av-preview";

const FRAME_W = 720;
const FRAME_H = 1280;
const ULTRA_WIDE_FOV_DEG = 106;
const CAMERA_HEIGHT_M = 1.0;
const DISTANCE_M = 2.5;
const INCHES_5_1 = 61;
const INCHES_6_6 = 78;
const METRES_PER_INCH = 0.0254;
const ANKLE_FRACTION = 0.039;
const FRAMES = 12;
const TWO_DECIMALS = 2;
const THREE_DECIMALS = 3;
const HALF = 0.5;
const DEGREES_IN_HALF_TURN = 180;
const DEG = Math.PI / DEGREES_IN_HALF_TURN;
const FLOOR_SHARE = 0.3;
const FLAT_SPREAD_M = 0.01;
const SCAN_FRAMES = 8;
const LITTLE_FLOOR = 0.01;
const ANKLE_CONFIDENCE = 0.9;
const TWO = 2;
const PERCENT = 100;
const SIX_DECIMALS = 6;
const PITCH_DOWN_DEG = 12;
const ROLL_ERROR_FLOOR_M = 0.1;
const BOX_M = 0.61;
const FLOOR_FRAMES = 6;
const BOX_FRAMES = 20;
const GOOD_SCAN: LidarFloorScan = { cameraHeightM: CAMERA_HEIGHT_M, floorShare: FLOOR_SHARE, spreadM: FLAT_SPREAD_M, frames: SCAN_FRAMES };

/** Where on the image an ankle at `distanceM` lands, for a camera tilted down by pitchDeg. */
function anklePixel(distanceM: number, ankleHeightM: number, pitchDeg: number): { x: number; y: number } {
  const focal = (Math.max(FRAME_W, FRAME_H) * HALF) / Math.tan(ULTRA_WIDE_FOV_DEG * DEG * HALF);
  // World: camera at origin, floor-plane-for-the-ankle (CAMERA_HEIGHT - ankle) below. Point straight
  // ahead at horizontal range R; rotate into a camera pitched down by pitchDeg.
  const drop = CAMERA_HEIGHT_M - ankleHeightM;
  const p = pitchDeg * DEG;
  // Find R so that the camera-space depth equals distanceM: z = R cos p + drop sin p.
  const range = (distanceM - drop * Math.sin(p)) / Math.cos(p);
  const yCam = drop * Math.cos(p) - range * Math.sin(p);
  return { x: FRAME_W * HALF, y: FRAME_H * HALF + (focal * yCam) / distanceM };
}

function frames(px: { x: number; y: number }, count = FRAMES): PoseFrame[] {
  return Array.from({ length: count }, (_, i) => ({
    frameIndex: i,
    timestamp: i,
    tracked: true,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    joints: [
      { name: "leftAnkle", x: px.x / FRAME_W, y: 1 - px.y / FRAME_H, confidence: ANKLE_CONFIDENCE },
      { name: "rightAnkle", x: px.x / FRAME_W, y: 1 - px.y / FRAME_H, confidence: ANKLE_CONFIDENCE },
    ],
  })) as unknown as PoseFrame[];
}

describe("the LiDAR floor ruler", () => {
  it("rebuilds gravity pointing down the image for an upright portrait phone", () => {
    const g = gravityInImage(0, 0, false);
    expect(g[0]).toBeCloseTo(0, THREE_DECIMALS);
    expect(g[1]).toBeCloseTo(1, THREE_DECIMALS);
    expect(g[2]).toBeCloseTo(0, THREE_DECIMALS);
  });

  it("puts gravity partly along the lens when the phone tilts down", () => {
    const g = gravityInImage(PITCH_DOWN_DEG, 0, false);
    expect(g[2]).toBeCloseTo(Math.sin(PITCH_DOWN_DEG * DEG), THREE_DECIMALS);
  });

  it("returns the known distance for a short and a tall athlete, level and tilted", () => {
    [INCHES_5_1, INCHES_6_6].forEach((inches) => {
      [0, PITCH_DOWN_DEG].forEach((pitch) => {
        const ankle = inches * METRES_PER_INCH * ANKLE_FRACTION;
        const { reading, refusedBecause } = lidarFloorScale({
          scan: GOOD_SCAN,
          pitchDeg: pitch,
          rollDeg: 0,
          fovDeg: ULTRA_WIDE_FOV_DEG,
          frames: frames(anklePixel(DISTANCE_M, ankle, pitch)),
          heightIn: inches,
        });
        expect(refusedBecause, `${inches}in pitch ${pitch}`).toBeNull();
        expect(reading?.distanceM, `${inches}in pitch ${pitch}`).toBeCloseTo(DISTANCE_M, TWO_DECIMALS);
        const expectedScale = (DISTANCE_M * TWO * Math.tan(ULTRA_WIDE_FOV_DEG * DEG * HALF)) / FRAME_H;
        expect(reading?.scale).toBeCloseTo(expectedScale, SIX_DECIMALS);
      });
    });
  });

  it("returns the same distance with the phone rolled 20 degrees to either side", () => {
    // A magnet mount on a rack: the motion sensor reports the roll, and gravity in the picture
    // turns with it, so the feet sit along the rolled "down" and the distance does not change.
    const ROLL_DEG = 20;
    const ankle = INCHES_6_6 * METRES_PER_INCH * ANKLE_FRACTION;
    const level = anklePixel(DISTANCE_M, ankle, 0);
    const below = level.y - FRAME_H * HALF;
    [ROLL_DEG, -ROLL_DEG].forEach((roll) => {
      const g = gravityInImage(0, roll, false);
      const rolled = { x: FRAME_W * HALF + below * g[0], y: FRAME_H * HALF + below * g[1] };
      const { reading } = lidarFloorScale({
        scan: GOOD_SCAN, pitchDeg: 0, rollDeg: roll, fovDeg: ULTRA_WIDE_FOV_DEG, frames: frames(rolled), heightIn: INCHES_6_6,
      });
      expect(reading?.distanceM, `roll ${roll}`).toBeCloseTo(DISTANCE_M, TWO_DECIMALS);
    });
    // Read as level, the same rolled picture gives a different distance: the roll is being used.
    const g = gravityInImage(0, ROLL_DEG, false);
    const rolled = { x: FRAME_W * HALF + below * g[0], y: FRAME_H * HALF + below * g[1] };
    const asLevel = lidarFloorScale({ scan: GOOD_SCAN, pitchDeg: 0, rollDeg: 0, fovDeg: ULTRA_WIDE_FOV_DEG, frames: frames(rolled), heightIn: INCHES_6_6 });
    expect(Math.abs((asLevel.reading?.distanceM ?? 0) - DISTANCE_M)).toBeGreaterThan(ROLL_ERROR_FLOOR_M);
  });

  it("refuses with a reason, never a number, when it cannot read", () => {
    const base = { pitchDeg: 0, rollDeg: 0, fovDeg: ULTRA_WIDE_FOV_DEG, heightIn: INCHES_6_6 };
    const feet = frames(anklePixel(DISTANCE_M, INCHES_6_6 * METRES_PER_INCH * ANKLE_FRACTION, 0));
    expect(lidarFloorScale({ ...base, scan: null, frames: feet }).refusedBecause).toBe("no_scan");
    expect(lidarFloorScale({ ...base, scan: { ...GOOD_SCAN, floorShare: LITTLE_FLOOR }, frames: feet }).refusedBecause).toBe("scan_saw_no_floor");
    expect(lidarFloorScale({ ...base, scan: GOOD_SCAN, pitchDeg: null, frames: feet }).refusedBecause).toBe("no_gravity");
    expect(lidarFloorScale({ ...base, scan: GOOD_SCAN, frames: [] }).refusedBecause).toBe("no_feet_on_the_floor");
  });

  it("reads the floor frames of a box jump however long the athlete stands on the box", () => {
    const ankle = INCHES_6_6 * METRES_PER_INCH * ANKLE_FRACTION;
    const onFloor = frames(anklePixel(DISTANCE_M, ankle, PITCH_DOWN_DEG), FLOOR_FRAMES);
    const onBox = frames(anklePixel(DISTANCE_M, ankle + BOX_M, PITCH_DOWN_DEG), BOX_FRAMES);
    const { reading } = lidarFloorScale({
      scan: GOOD_SCAN,
      pitchDeg: PITCH_DOWN_DEG,
      rollDeg: 0,
      fovDeg: ULTRA_WIDE_FOV_DEG,
      frames: [...onFloor, ...onBox],
      heightIn: INCHES_6_6,
    });
    expect(reading?.distanceM).toBeCloseTo(DISTANCE_M, TWO_DECIMALS);
    expect(reading?.framesUsed).toBe(FLOOR_FRAMES);
  });

  it("skips a ray that never comes down to the floor", () => {
    const g = gravityInImage(0, 0, false);
    expect(depthOfFloorPixel(FRAME_W * HALF, 0, FRAME_W, FRAME_H, ULTRA_WIDE_FOV_DEG, g, 1)).toBeNull();
  });
});

describe("LiDAR is the main ruler, and overwatch can let it go", () => {
  const BODY_3D = 0.004;
  const DEPTH = 0.0041;
  const SHOULDER = 0.0042;
  const BODY_UNCERTAINTY = 0.2;
  const FAR_OFF = 0.0024;
  const AGREEING = 0.00405;
  const SCALE_DIGITS = 8;
  const load = async () => ({
    reconcile: (await import("./pose-tracking")).reconcileScaleEstimates,
    lidarUncertainty: (await import("./lidar-floor-ruler")).LIDAR_FLOOR_RULER_UNCERTAINTY,
  });

  it("leads, and the rulers that agree with it are averaged in", async () => {
    const { reconcile, lidarUncertainty } = await load();
    const verdict = reconcile([
      { source: "body_3d", scale: BODY_3D, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "shoulder_width", scale: SHOULDER, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "lidar", scale: AGREEING, uncertaintyFraction: lidarUncertainty },
    ]);
    expect(verdict.blendTrace?.clusterAnchor).toBe("lidar");
    expect(verdict.blendTrace?.lidarLed).toBe(true);
    expect(verdict.blendTrace?.joinedLidar).toEqual(["body_3d", "shoulder_width"]);
    expect(verdict.weights.find((w) => w.source === "lidar")!.weightPct).toBeGreaterThan(HALF * PERCENT);
    expect(verdict.blendTrace?.scaleWithoutLidar).toBeGreaterThan(0);
  });

  it("leads alone when the other rulers disagree with it and with each other", async () => {
    // The old rule threw LiDAR out here and averaged two body rulers a factor of two apart.
    const { reconcile, lidarUncertainty } = await load();
    const verdict = reconcile([
      { source: "body_3d", scale: BODY_3D, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "shoulder_width", scale: BODY_3D * TWO, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "lidar", scale: FAR_OFF, uncertaintyFraction: lidarUncertainty },
    ]);
    expect(verdict.scale).toBeCloseTo(FAR_OFF, SCALE_DIGITS);
    expect(verdict.agreedSources).toEqual(["lidar"]);
    expect(verdict.blendTrace?.lidarSteppedOut).toBe(false);
    expect(verdict.outliers.map((o) => o.source).sort()).toEqual(["body_3d", "shoulder_width"]);
  });

  it("leads with one ruler beside it even when more rulers agree with each other elsewhere", async () => {
    const { reconcile, lidarUncertainty } = await load();
    const verdict = reconcile([
      { source: "height", scale: BODY_3D, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "body_3d", scale: DEPTH, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "shoulder_width", scale: SHOULDER, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "plate", scale: FAR_OFF, uncertaintyFraction: lidarUncertainty },
      { source: "lidar", scale: FAR_OFF, uncertaintyFraction: lidarUncertainty },
    ]);
    expect(verdict.scale).toBeCloseTo(FAR_OFF, SCALE_DIGITS);
    expect(verdict.blendTrace?.joinedLidar).toEqual(["plate"]);
  });

  it("leads when it is the only ruler", async () => {
    const { reconcile, lidarUncertainty } = await load();
    const verdict = reconcile([{ source: "lidar", scale: FAR_OFF, uncertaintyFraction: lidarUncertainty }]);
    expect(verdict.scale).toBeCloseTo(FAR_OFF, SCALE_DIGITS);
    expect(verdict.blendTrace?.scaleWithoutLidar).toBeNull();
  });

  it("is unlocked by overwatch when nothing agrees with it and two independent rulers agree elsewhere", async () => {
    const { reconcile, lidarUncertainty } = await load();
    const verdict = reconcile([
      { source: "body_3d", scale: BODY_3D, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "shoulder_width", scale: SHOULDER, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "lidar", scale: FAR_OFF, uncertaintyFraction: lidarUncertainty },
    ]);
    expect(verdict.agreedSources).not.toContain("lidar");
    expect(verdict.scale).toBeGreaterThan(BODY_3D);
    expect(verdict.blendTrace?.lidarSteppedOut).toBe(true);
    expect(verdict.blendTrace?.lidarLed).toBe(false);
    expect(verdict.blendTrace?.scaleIfLidarLed).toBe(FAR_OFF);
    expect(verdict.outliers.some((o) => o.source === "lidar")).toBe(true);
  });

  it("is not unlocked by the two readings of one sensor agreeing with each other", async () => {
    // body_3d and depth are both the 3D pose: one witness, so no independent pair stands against LiDAR.
    const { reconcile, lidarUncertainty } = await load();
    const verdict = reconcile([
      { source: "body_3d", scale: BODY_3D, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "depth", scale: DEPTH, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "lidar", scale: FAR_OFF, uncertaintyFraction: lidarUncertainty },
    ]);
    expect(verdict.scale).toBeCloseTo(FAR_OFF, SCALE_DIGITS);
    expect(verdict.blendTrace?.lidarLed).toBe(true);
  });

  it("changes nothing on a take with no LiDAR reading", async () => {
    const { reconcile } = await load();
    const verdict = reconcile([
      { source: "body_3d", scale: BODY_3D, uncertaintyFraction: BODY_UNCERTAINTY },
      { source: "shoulder_width", scale: SHOULDER, uncertaintyFraction: BODY_UNCERTAINTY },
    ]);
    expect(verdict.blendTrace?.lidarLed).toBeUndefined();
    expect(verdict.blendTrace?.scaleWithoutLidar).toBeUndefined();
  });
});

describe("no feet in the picture: the head gives the distance", () => {
  const NOSE_FRACTION = 0.93;
  const NOSE_CONFIDENCE = 0.9;
  const SQUAT_DROP_PX = 60;
  const STANDING_FRAMES = 8;
  const SQUATTING_FRAMES = 30;
  const FEET_DISTANCE_M = 3;
  const base = { scan: GOOD_SCAN, rollDeg: 0, fovDeg: ULTRA_WIDE_FOV_DEG };

  function noseFrames(px: { x: number; y: number }, count: number): PoseFrame[] {
    return Array.from({ length: count }, (_, i) => ({
      frameIndex: i,
      timestamp: i,
      tracked: true,
      frameWidth: FRAME_W,
      frameHeight: FRAME_H,
      joints: [{ name: "nose", x: px.x / FRAME_W, y: 1 - px.y / FRAME_H, confidence: NOSE_CONFIDENCE }],
    })) as unknown as PoseFrame[];
  }
  const nosePixel = (inches: number, pitch: number) => anklePixel(DISTANCE_M, inches * METRES_PER_INCH * NOSE_FRACTION, pitch);

  it("returns the known distance for a short and a tall athlete, level and tilted", () => {
    [INCHES_5_1, INCHES_6_6].forEach((inches) => {
      [0, PITCH_DOWN_DEG].forEach((pitch) => {
        const { reading, refusedBecause } = lidarFloorScale({
          ...base, pitchDeg: pitch, frames: noseFrames(nosePixel(inches, pitch), FRAMES), heightIn: inches, standsUpright: true,
        });
        expect(refusedBecause, `${inches}in pitch ${pitch}`).toBeNull();
        expect(reading?.anchoredOn).toBe("head");
        expect(reading?.distanceM, `${inches}in pitch ${pitch}`).toBeCloseTo(DISTANCE_M, TWO_DECIMALS);
        expect(reading!.uncertaintyFraction).toBeGreaterThan(LIDAR_FLOOR_RULER_UNCERTAINTY);
      });
    });
  });

  it("reads the frames where the head is highest, so the bottom of a squat does not move it", () => {
    const standing = nosePixel(INCHES_6_6, 0);
    const squatting = { x: standing.x, y: standing.y + SQUAT_DROP_PX };
    const { reading } = lidarFloorScale({
      ...base, pitchDeg: 0, heightIn: INCHES_6_6, standsUpright: true,
      frames: [...noseFrames(standing, STANDING_FRAMES), ...noseFrames(squatting, SQUATTING_FRAMES)],
    });
    expect(reading?.distanceM).toBeCloseTo(DISTANCE_M, TWO_DECIMALS);
  });

  it("is not asked on a lift that never stands upright, or with no height on file", () => {
    const nose = noseFrames(nosePixel(INCHES_6_6, 0), FRAMES);
    expect(lidarFloorScale({ ...base, pitchDeg: 0, frames: nose, heightIn: INCHES_6_6 }).refusedBecause).toBe("no_feet_on_the_floor");
    expect(lidarFloorScale({ ...base, pitchDeg: 0, frames: nose, heightIn: null, standsUpright: true }).refusedBecause).toBe("no_feet_on_the_floor");
  });

  it("leaves the feet as the anchor whenever the feet are seen", () => {
    const ankle = INCHES_6_6 * METRES_PER_INCH * ANKLE_FRACTION;
    const withBoth = frames(anklePixel(FEET_DISTANCE_M, ankle, 0)).map((f, i) => ({
      ...f,
      joints: [...(f.joints as unknown[]), ...(noseFrames(nosePixel(INCHES_6_6, 0), FRAMES)[i].joints as unknown[])],
    })) as unknown as PoseFrame[];
    const { reading } = lidarFloorScale({ ...base, pitchDeg: 0, frames: withBoth, heightIn: INCHES_6_6, standsUpright: true });
    expect(reading?.anchoredOn).toBe("feet");
    expect(reading?.distanceM).toBeCloseTo(FEET_DISTANCE_M, TWO_DECIMALS);
  });

  it("reads a phone propped on the floor from the head, where the feet's ray runs along the floor", () => {
    const FLOOR_PHONE_M = 0.06;
    const TILT_UP_DEG = -15;
    const scan = { ...GOOD_SCAN, cameraHeightM: FLOOR_PHONE_M };
    const at = (heightAboveFloorM: number) => {
      const focal = (Math.max(FRAME_W, FRAME_H) * HALF) / Math.tan(ULTRA_WIDE_FOV_DEG * DEG * HALF);
      const drop = FLOOR_PHONE_M - heightAboveFloorM;
      const p = TILT_UP_DEG * DEG;
      const range = (DISTANCE_M - drop * Math.sin(p)) / Math.cos(p);
      return { x: FRAME_W * HALF, y: FRAME_H * HALF + (focal * (drop * Math.cos(p) - range * Math.sin(p))) / DISTANCE_M };
    };
    const ankle = INCHES_6_6 * METRES_PER_INCH * ANKLE_FRACTION;
    const both = frames(at(ankle)).map((f, i) => ({
      ...f,
      joints: [...(f.joints as unknown[]), ...(noseFrames(at(INCHES_6_6 * METRES_PER_INCH * NOSE_FRACTION), FRAMES)[i].joints as unknown[])],
    })) as unknown as PoseFrame[];
    const { reading, refusedBecause } = lidarFloorScale({
      scan, rollDeg: 0, fovDeg: ULTRA_WIDE_FOV_DEG, pitchDeg: TILT_UP_DEG, frames: both, heightIn: INCHES_6_6, standsUpright: true,
    });
    expect(refusedBecause).toBeNull();
    expect(reading?.anchoredOn).toBe("head");
    expect(reading?.distanceM).toBeCloseTo(DISTANCE_M, TWO_DECIMALS);
  });
});
