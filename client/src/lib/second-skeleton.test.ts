import { describe, it, expect } from "vitest";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { JOINTS, combineSkeletons, compareSkeletons, timesToSearch, type SecondSkeletonSample } from "./second-skeleton";
import { POSE_LANDMARKS } from "./pose-tracking";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";

// One standing lifter in Vision's picture (y up from the bottom), frame 1000 x 1000.
const FRAME_PX = 1000;
const FPS = 30;
const FRAMES = 30;
const CONFIDENT = 0.9;
const FAINT = 0.2;
// The lifter's body: a centre line, half-widths either side of it, and a height for each level.
const MID = 0.5;
const HEAD_Y = 0.9;
const EYE_Y = 0.91;
const SHOULDER_Y = 0.75;
const ELBOW_Y = 0.62;
const WRIST_Y = 0.5;
const HIP_Y = 0.5;
const KNEE_Y = 0.3;
const ANKLE_Y = 0.1;
const EYE_HALF = 0.01;
const EAR_HALF = 0.02;
const SHOULDER_HALF = 0.06;
const ELBOW_HALF = 0.08;
const WRIST_HALF = 0.09;
const LEG_HALF = 0.04;
const pair = (half: number, y: number): [[number, number], [number, number]] => [
  [MID - half, y],
  [MID + half, y],
];
const [leftEye, rightEye] = pair(EYE_HALF, EYE_Y);
const [leftEar, rightEar] = pair(EAR_HALF, HEAD_Y);
const [leftShoulder, rightShoulder] = pair(SHOULDER_HALF, SHOULDER_Y);
const [leftElbow, rightElbow] = pair(ELBOW_HALF, ELBOW_Y);
const [leftWrist, rightWrist] = pair(WRIST_HALF, WRIST_Y);
const [leftHip, rightHip] = pair(LEG_HALF, HIP_Y);
const [leftKnee, rightKnee] = pair(LEG_HALF, KNEE_Y);
const [leftAnkle, rightAnkle] = pair(LEG_HALF, ANKLE_Y);
const LIFTER: Record<string, [number, number]> = {
  nose: [MID, HEAD_Y],
  leftEye,
  rightEye,
  leftEar,
  rightEar,
  leftShoulder,
  rightShoulder,
  leftElbow,
  rightElbow,
  leftWrist,
  rightWrist,
  leftHip,
  rightHip,
  leftKnee,
  rightKnee,
  leftAnkle,
  rightAnkle,
};
const NEAR_ZERO_TORSO = 0.01;
const DECIMALS = 5;
const NAME_TO_INDEX: Record<string, number> = {
  nose: POSE_LANDMARKS.NOSE,
  leftEye: POSE_LANDMARKS.LEFT_EYE,
  rightEye: POSE_LANDMARKS.RIGHT_EYE,
  leftEar: POSE_LANDMARKS.LEFT_EAR,
  rightEar: POSE_LANDMARKS.RIGHT_EAR,
  leftShoulder: POSE_LANDMARKS.LEFT_SHOULDER,
  rightShoulder: POSE_LANDMARKS.RIGHT_SHOULDER,
  leftElbow: POSE_LANDMARKS.LEFT_ELBOW,
  rightElbow: POSE_LANDMARKS.RIGHT_ELBOW,
  leftWrist: POSE_LANDMARKS.LEFT_WRIST,
  rightWrist: POSE_LANDMARKS.RIGHT_WRIST,
  leftHip: POSE_LANDMARKS.LEFT_HIP,
  rightHip: POSE_LANDMARKS.RIGHT_HIP,
  leftKnee: POSE_LANDMARKS.LEFT_KNEE,
  rightKnee: POSE_LANDMARKS.RIGHT_KNEE,
  leftAnkle: POSE_LANDMARKS.LEFT_ANKLE,
  rightAnkle: POSE_LANDMARKS.RIGHT_ANKLE,
};
const MP_LANDMARK_COUNT = 33;
const SHIFT_OTHER_PERSON = 0.35;
const JUMP = 0.25;
const MISSING_FROM = 10;
const MISSING_TO = 14;
const FAINT_FRAME = 20;
const JUMP_FRAME = 25;

const time = (i: number) => i / FPS;
// The lifter rises and sinks a little through the take, so the two clocks can be lined up.
const SWAY = 0.03;
const TWO = 2;
const FULL_TURN = TWO * Math.PI;
const SAME_MOMENT = 1e-6;
const SWAY_PERIOD_SECONDS = 1;
const sway = (t: number) => SWAY * Math.sin((FULL_TURN * t) / SWAY_PERIOD_SECONDS);

function appleFrame(i: number, opts: { faintWrist?: boolean; jumpedWrist?: boolean } = {}): NativePoseFrame {
  const joints = Object.entries(LIFTER).map(([name, [x, y]]) => {
    const isWrist = name === "leftWrist";
    const confidence = isWrist && opts.faintWrist ? FAINT : CONFIDENT;
    const jx = isWrist && opts.jumpedWrist ? x + JUMP : x;
    return { name, x: jx, y: y + sway(time(i)), confidence };
  });
  return { frameIndex: i, timestamp: time(i), tracked: true, joints, frameWidth: FRAME_PX, frameHeight: FRAME_PX };
}

/** MediaPipe's read: the same lifter in MediaPipe's picture (y down from the top), optionally mirrored or moved. */
function mediapipeSample(i: number, opts: { mirrored?: boolean; shiftX?: number } = {}): SecondSkeletonSample {
  const landmarks: NormalizedLandmark[] = Array.from({ length: MP_LANDMARK_COUNT }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  Object.entries(LIFTER).forEach(([name, [x, y]]) => {
    const mx = opts.mirrored ? 1 - x : x;
    landmarks[NAME_TO_INDEX[name]] = { x: mx + (opts.shiftX ?? 0), y: 1 - (y + sway(time(i))), z: 0, visibility: CONFIDENT };
  });
  return { t: time(i), landmarks };
}

const indexes = Array.from({ length: FRAMES }, (_, i) => i);
const isMissing = (i: number) => i >= MISSING_FROM && i <= MISSING_TO;
const appleTake = () =>
  indexes
    .filter((i) => !isMissing(i))
    .map((i) => appleFrame(i, { faintWrist: i === FAINT_FRAME, jumpedWrist: i === JUMP_FRAME }));

describe("the second skeleton beside Apple's", () => {
  it("agrees with Apple's skeleton on the same lifter, and says how MediaPipe's picture lines up", () => {
    const agreement = compareSkeletons(appleTake(), indexes.map((i) => mediapipeSample(i)));
    expect(agreement.usable).toBe(true);
    expect(agreement.transform).toBe("same");
    expect(agreement.medianErrorTorso).toBeLessThan(NEAR_ZERO_TORSO);
  });

  it("finds a mirrored clip rather than calling the skeletons different", () => {
    const agreement = compareSkeletons(appleTake(), indexes.map((i) => mediapipeSample(i, { mirrored: true })));
    expect(agreement.usable).toBe(true);
    expect(agreement.transform).toBe("mirrored");
  });

  it("fills the frames Apple lost the body on, tagged, and keeps every Apple frame", () => {
    const apple = appleTake();
    const { frames, report } = combineSkeletons(apple, indexes.map((i) => mediapipeSample(i)));
    expect(report.framesFilled).toBe(MISSING_TO - MISSING_FROM + 1);
    expect(frames.filter((f) => f.filledBy === "mediapipe")).toHaveLength(report.framesFilled);
    expect(frames.filter((f) => !f.filledBy)).toHaveLength(apple.length);
    const times = frames.map((f) => f.timestamp);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("records when it stepped in and how much of each joint's blind time it closed", () => {
    const apple = appleTake();
    const { report } = combineSkeletons(apple, indexes.map((i) => mediapipeSample(i)));
    const effect = report.effect!;
    expect(effect.framesBefore).toBe(apple.length);
    expect(effect.framesAfter).toBe(apple.length + report.framesFilled);
    // The lost frames come back as ONE run, at the times they were lost.
    const lost = effect.spans.filter((span) => span.what === "frame");
    expect(lost).toHaveLength(1);
    expect(lost[0].n).toBe(report.framesFilled);
    expect(lost[0].from).toBeCloseTo(time(MISSING_FROM), TWO);
    expect(lost[0].to).toBeCloseTo(time(MISSING_TO), TWO);
    expect(effect.spans.some((span) => span.what === "joint" && span.joint === "leftWrist")).toBe(true);
    expect(effect.spans.some((span) => span.what === "jumped" && span.joint === "leftWrist")).toBe(true);
    // The hole Apple had is shorter once MediaPipe joined.
    const hip = effect.longestUnseenSeconds.leftHip;
    expect(hip.before!).toBeGreaterThan(hip.after!);
    expect(hip.before!).toBeCloseTo(time(MISSING_TO + 1) - time(MISSING_FROM - 1), TWO);
    expect(effect.spansDropped).toBe(0);
  });

  it("fills a joint Apple saw too faintly", () => {
    const { frames, report } = combineSkeletons(appleTake(), indexes.map((i) => mediapipeSample(i)));
    expect(report.jointsFilled.leftWrist).toBe(1);
    const wrist = frames.find((f) => f.timestamp === time(FAINT_FRAME))!.joints.find((j) => j.name === "leftWrist")!;
    expect(wrist.confidence).toBe(CONFIDENT);
  });

  it("replaces a joint that jumped away from its own neighbours when MediaPipe's sits where they say", () => {
    const { frames, report } = combineSkeletons(appleTake(), indexes.map((i) => mediapipeSample(i)));
    expect(report.jointsReplacedAsJumped).toBe(1);
    const wrist = frames.find((f) => f.timestamp === time(JUMP_FRAME))!.joints.find((j) => j.name === "leftWrist")!;
    expect(wrist.x).toBeCloseTo(LIFTER.leftWrist[0], DECIMALS);
  });

  it("does not use another person's body to fill the lifter's frames", () => {
    const apple = appleTake();
    const samples = indexes.map((i) => mediapipeSample(i, { shiftX: isMissing(i) ? SHIFT_OTHER_PERSON : 0 }));
    const { report } = combineSkeletons(apple, samples);
    expect(report.framesFilled).toBe(0);
    expect(report.otherPersonSkipped).toBe(MISSING_TO - MISSING_FROM + 1);
  });

  // Round thirty-six, 2026-12-08: a bench with three people in the picture. MediaPipe's one person
  // was somebody else on 399 of 501 samples, none was used, and it filled nothing.
  it("reads the lifter when somebody else is MediaPipe's first person and the lifter is among the others", () => {
    const apple = appleTake();
    const samples = indexes.map((i) => {
      const lifter = mediapipeSample(i);
      const somebodyElse = mediapipeSample(i, { shiftX: SHIFT_OTHER_PERSON });
      return isMissing(i) ? { t: lifter.t, landmarks: somebodyElse.landmarks, others: [lifter.landmarks] } : lifter;
    });
    const { frames, report } = combineSkeletons(apple, samples);
    const missing = MISSING_TO - MISSING_FROM + 1;
    expect(report.otherPersonSkipped).toBe(0);
    expect(report.lifterChosenAmongSeveral).toBe(missing);
    expect(report.framesFilled).toBe(missing);
    expect(frames).toHaveLength(FRAMES);
  });

  it("still skips the sample when nobody MediaPipe saw is the lifter", () => {
    const apple = appleTake();
    const samples = indexes.map((i) => {
      const somebodyElse = mediapipeSample(i, { shiftX: SHIFT_OTHER_PERSON });
      const anotherPerson = mediapipeSample(i, { shiftX: -SHIFT_OTHER_PERSON });
      return isMissing(i) ? { t: somebodyElse.t, landmarks: somebodyElse.landmarks, others: [anotherPerson.landmarks] } : mediapipeSample(i);
    });
    const { report } = combineSkeletons(apple, samples);
    expect(report.framesFilled).toBe(0);
    expect(report.lifterChosenAmongSeveral).toBe(0);
    expect(report.otherPersonSkipped).toBe(MISSING_TO - MISSING_FROM + 1);
  });

  it("leaves Apple's frames exactly as they were when the skeletons do not agree, and says why", () => {
    const apple = appleTake();
    const { frames, report } = combineSkeletons(apple, indexes.map((i) => mediapipeSample(i, { shiftX: SHIFT_OTHER_PERSON })));
    expect(report.agreement.usable).toBe(false);
    expect(report.agreement.notUsedBecause).toBe("skeletons_disagree");
    expect(frames).toBe(apple);
  });

  it("says it had too little to compare when MediaPipe read almost nothing", () => {
    const apple = appleTake();
    const { frames, report } = combineSkeletons(apple, [mediapipeSample(0)]);
    expect(report.agreement.notUsedBecause).toBe("too_few_frames_to_compare");
    expect(frames).toBe(apple);
  });
});

const CLIP_SECONDS = FRAMES / FPS;
const MAX_SEARCHES = 100;
const FEW_SEARCHES = 3;
const CLOCK_OFFSET_FRAMES = 3;
const CLOCK_OFFSET = CLOCK_OFFSET_FRAMES / FPS;
const HALF_RATE = 2;

describe("where overwatch has MediaPipe look again", () => {
  it("searches Apple's hole and the faint frame, and nothing the first pass already read", () => {
    const firstPass = indexes.filter((i) => i % HALF_RATE === 0).map((i) => mediapipeSample(i));
    const times = timesToSearch(appleTake(), firstPass, CLIP_SECONDS, MAX_SEARCHES);
    const expectedHole = [MISSING_FROM + 1, MISSING_TO - 1].map(time);
    expectedHole.forEach((t) => expect(times.some((x) => Math.abs(x - t) < SAME_MOMENT)).toBe(true));
    // Frame 20 (the faint wrist) was already read by the even first pass.
    expect(times.some((x) => Math.abs(x - time(FAINT_FRAME)) < SAME_MOMENT)).toBe(false);
    times.forEach((t) => expect(firstPass.some((s) => Math.abs(s.t - t) < SAME_MOMENT)).toBe(false));
  });

  it("keeps to the cap, spread over the take", () => {
    const times = timesToSearch(appleTake(), [], CLIP_SECONDS, FEW_SEARCHES);
    expect(times).toHaveLength(FEW_SEARCHES);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("the second skeleton when the clocks or Apple disagree", () => {
  it("finds the saved copy's clock running behind Apple's and still lines the skeletons up", () => {
    const samples = indexes.map((i) => ({ ...mediapipeSample(i), t: time(i) - CLOCK_OFFSET }));
    const agreement = compareSkeletons(appleTake(), samples);
    expect(agreement.usable).toBe(true);
    expect(agreement.timeOffsetSeconds).toBeCloseTo(CLOCK_OFFSET, TWO);
  });

  it("uses MediaPipe's read alone when Apple saw almost no body (nothing refused)", () => {
    const { frames, report } = combineSkeletons([], indexes.map((i) => mediapipeSample(i)), {
      frameSize: { width: FRAME_PX, height: FRAME_PX },
    });
    expect(report.usedAlone).toBe(true);
    expect(frames).toHaveLength(FRAMES);
    frames.forEach((f) => expect(f.filledBy).toBe("mediapipe"));
  });
});

describe("the joint numbers", () => {
  it("are MediaPipe's own BlazePose numbers for each of Apple's joints", () => {
    JOINTS.forEach(({ name, index }) => expect(index).toBe(NAME_TO_INDEX[name]));
    expect(JOINTS.map((j) => j.name).sort()).toEqual(Object.keys(NAME_TO_INDEX).sort());
  });
});
