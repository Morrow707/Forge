// RULE #1: THE CAMERA NEVER REJECTS A TAKE. A set that was filmed gets a row, a number and an
// explanation, however little this code trusts it -- a wrong number can be calibrated against a
// bar sensor, a refusal cannot. The filming angle is never a reason to withhold anything. If a
// check here would drop a number the pipeline already computed, make it a flag and a caveat
// instead. See RULE #1 at the top of CLAUDE.md.

// On-device body pose estimation for the camera tracker -- replaces the old
// colored-tape-marker centroid tracker with MediaPipe's PoseLandmarker
// (BlazePose, 33 landmarks), so nothing needs to be stuck on the bar
// anymore and the tracker gets a real skeleton instead of one blob.
// Runs entirely client-side (WASM/WebGL), same privacy story as before:
// only derived numbers ever leave the device, never video or frames.
import { FilesetResolver, PoseLandmarker, type Landmark, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { formatDistanceCm, loadDistanceUnitPref } from "./distance-unit";

// Self-hosted (see scripts/copy-mediapipe-wasm.mjs) rather than pointed at a
// public CDN -- same-origin, no external dependency at runtime, and the PWA
// service worker can cache it like any other static asset.
const WASM_BASE_PATH = "/mediapipe-wasm";
// Google's own hosting for the model weights -- the "full" tier trades some
// latency for meaningfully better landmark accuracy than "lite", which is
// worth it here since every set is tracked live but scored afterward (no
// video-call-style real-time constraint), and accurate landmarks matter more
// than a few extra milliseconds per frame for velocity/ROM/depth numbers a
// coach will actually make decisions from.
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task";

// BlazePose's fixed 33-point topology.
export const POSE_LANDMARKS = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const MIN_VISIBILITY = 0.5;

// Stricter than MIN_VISIBILITY above -- used only by isFullBodyInFrame's
// "is anyone actually here" gate, not by anything mid-tracking. Getting
// this gate wrong is worse than getting a mid-rep confidence check wrong:
// a real athlete briefly losing a landmark to occlusion just means one
// noisier frame, but a false "yes, a person is in frame" on an empty rack
// (a rack's hanging bands/straps and other loosely humanoid-shaped gym
// clutter can accidentally clear a lower bar) starts a whole set on
// nothing, so the presence check alone gets held to a tighter standard.
const PRESENCE_MIN_VISIBILITY = 0.75;

// landmarks (normalized image-space) still drive same-axis ratio checks
// (valgus: knee width over ankle width, both x-only) -- an x-only or y-only
// comparison stays scale-invariant under 2D projection. Anything that
// measures an actual angle -- a joint's inside angle (knee, elbow, hip...),
// or an angle FROM VERTICAL (torso lean, bar tilt, the squat/deadlift
// movement-pattern guess) -- mixes an x-component with a y-component, and
// needs worldLandmarks instead: a normalized image's x and y axes are each
// independently divided by frame width/height, so on any non-square video
// -- portrait phone video, essentially always -- that mismatched scaling
// bends the angle, and gets worse again with any camera tilt.
// worldLandmarks (real-world meters, hip-centered) sidestep that entirely,
// and also drive every absolute-distance metric (bar path, velocity, ROM,
// power) -- see deriveBarPoint et al. below.
export type PoseFrame = {
  t: number;
  landmarks: NormalizedLandmark[];
  worldLandmarks: Landmark[];
  /** Every OTHER person the read found in the same picture, when it was asked for several
   *  (getSeveralPosesLandmarker). The second skeleton picks the lifter among them. */
  others?: NormalizedLandmark[][];
};

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

// Loaded once per page session and reused across every tracked set --
// re-initializing the WASM runtime and re-downloading the model on every
// "Track this set" tap would make the setup step feel broken.
export function getPoseLandmarker(): Promise<PoseLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = FilesetResolver.forVisionTasks(WASM_BASE_PATH).then((fileset) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: 1,
      }),
    );
  }
  return landmarkerPromise;
}

let roiLandmarkerPromise: Promise<PoseLandmarker> | null = null;

// A second, independent PoseLandmarker instance for roi-refine.ts's
// crop-and-re-detect pass -- deliberately NOT the same instance
// getPoseLandmarker returns. MediaPipe's VIDEO running mode keeps
// temporal tracking state per instance, assuming each detectForVideo call
// is the next frame of one continuous video; feeding the same instance a
// same-timestamp, spatially-unrelated cropped image between ordinary
// full-frame calls would confuse that state rather than just costing
// extra compute. A second instance costs roughly double the model's
// memory footprint, which is the real tradeoff for the sharper lower-body
// read roi-refine.ts uses it for.
export function getRoiPoseLandmarker(): Promise<PoseLandmarker> {
  if (!roiLandmarkerPromise) {
    roiLandmarkerPromise = FilesetResolver.forVisionTasks(WASM_BASE_PATH).then((fileset) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: 1,
      }),
    );
  }
  return roiLandmarkerPromise;
}

let offlineLandmarkerPromise: Promise<PoseLandmarker> | null = null;

// A third, independent PoseLandmarker instance for video-pose-analysis.ts's
// offline analyzeVideoPose() pass -- same "never share state with a live
// tracker" reasoning as getRoiPoseLandmarker() above, for a different
// cross-talk hazard this time: analyzeVideoPose() has no cancellation tied
// to VideoAnalysisDialog's lifecycle, so closing that dialog before its
// several-second analysis finishes leaves the pass running in the
// background, still feeding whatever instance it holds. If that were the
// SAME instance a live tracker's tick() loop started moments later is
// feeding real performance.now() timestamps to, the two unsynchronized
// sequences (live: real wall-clock time; offline: clip-relative time
// seeded once at analysis start) can interleave out of order --
// MediaPipe's VIDEO mode rejects any call whose timestamp doesn't strictly
// exceed the last one it saw for that instance ("New timestamp is equal or
// less than the last one", straight from the compiled graph runner), and
// whichever side loses that race gets its call rejected. For a live
// tracker's tick(), that's a thrown exception mid-frame -- which kills its
// self-perpetuating requestAnimationFrame(tick) chain silently, with
// nothing telling the athlete or coach tracking just froze. A dedicated
// instance here removes the shared state entirely, same fix as the
// ROI-refine pass above.
export function getOfflinePoseLandmarker(): Promise<PoseLandmarker> {
  if (!offlineLandmarkerPromise) {
    offlineLandmarkerPromise = FilesetResolver.forVisionTasks(WASM_BASE_PATH).then((fileset) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: 1,
      }),
    );
  }
  return offlineLandmarkerPromise;
}

let severalPosesLandmarkerPromise: Promise<PoseLandmarker> | null = null;

/** How many people the second skeleton's read may return in one picture. */
export const SECOND_SKELETON_MAX_POSES = 3;

// A fourth instance, for the second skeleton only (second-skeleton-runner.ts), and the only one
// that returns MORE THAN ONE PERSON. Round thirty-six, 2026-12-08: on a bench filmed with three
// people in the picture the single-person read followed somebody else on 399 of 501 samples, every
// one of them was (rightly) not used, and MediaPipe filled nothing: the left wrist's longest unseen
// stretch stayed at 3.03s. With several people returned, the one standing where Apple's tracker has
// the lifter is the one read. Its own instance for the same reason as the two above: VIDEO mode
// keeps tracking state per instance.
export function getSeveralPosesLandmarker(): Promise<PoseLandmarker> {
  if (!severalPosesLandmarkerPromise) {
    severalPosesLandmarkerPromise = FilesetResolver.forVisionTasks(WASM_BASE_PATH).then((fileset) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: SECOND_SKELETON_MAX_POSES,
      }),
    );
  }
  return severalPosesLandmarkerPromise;
}

export function visible<T extends { visibility: number }>(lm: T | undefined): lm is T {
  return !!lm && lm.visibility >= MIN_VISIBILITY;
}

export type WorldPoint = { x: number; y: number; z: number };

function averageWorldPoint(points: (Landmark | undefined)[]): WorldPoint | null {
  const visiblePoints = points.filter(visible);
  if (visiblePoints.length === 0) return null;
  return {
    x: visiblePoints.reduce((a, p) => a + p.x, 0) / visiblePoints.length,
    y: visiblePoints.reduce((a, p) => a + p.y, 0) / visiblePoints.length,
    z: visiblePoints.reduce((a, p) => a + p.z, 0) / visiblePoints.length,
  };
}

// The tracker's "bar point" was always really a stand-in for whatever the
// athlete is moving -- the wrist midpoint is that same stand-in without
// needing a physical marker: for barbell/dumbbell lifts it tracks the
// implement almost exactly, and for bodyweight moves it still tracks the
// athlete's own path. Real-world meters (hip-centered origin), not pixels --
// no frame dimensions needed and no calibration step to derive a
// pixels-per-meter scale factor first.
//
// requireBothWrists (only meaningful for a real shared two-handed implement
// -- see usesSharedBarEquipment) skips averaging-whatever's-visible when
// only one wrist clears MIN_VISIBILITY: a real bar is rigid, so both hands
// should read together or not at all, and briefly falling back to a single
// wrist mid-set (a head turn or the other arm dipping behind the torso, both
// common on a back squat) silently shifts the "bar point" by about half a
// shoulder width for those frames -- not real motion, but indistinguishable
// from it once it's in the trace, and exactly the kind of spurious jump
// bar-path-deviation's percentile stat can't tell apart from a genuinely
// bad rep. Returning null for those frames instead lets the caller's own
// occlusion-gap interpolation (see interpolateOcclusionGap) smooth over the
// brief dropout the same way it already does for a chalk cloud or an arm
// crossing the bar, rather than baking the jump into the trace. Left off by
// default so bodyweight/dumbbell/unilateral tracking keeps its existing,
// more forgiving fallback -- a real single-visible-wrist frame is common
// and legitimate there, not just tracking noise.
export function deriveBarPoint(worldLandmarks: Landmark[], requireBothWrists = false): WorldPoint | null {
  const left = worldLandmarks[POSE_LANDMARKS.LEFT_WRIST];
  const right = worldLandmarks[POSE_LANDMARKS.RIGHT_WRIST];
  if (!requireBothWrists) return averageWorldPoint([left, right]);
  if (visible(left) && visible(right)) return averageWorldPoint([left, right]);
  // Exactly one side occluded on an otherwise-rigid two-handed bar (a rack
  // post blocking one hand, a heavy plate stack in the way) -- mirror the
  // confident wrist across the body's own midline instead of losing the
  // frame. World landmarks are hip-centered, so x=0 IS that midline;
  // averaging a real point with its own mirror image always collapses to
  // x=0 exactly, which is the bar's CENTER under a roughly even grip --
  // the same assumption bar-tilt/valgus already lean on for a real barbell
  // (see usesSharedBarEquipment, the only caller that ever sets
  // requireBothWrists true). This covers a different failure mode than
  // interpolateOcclusionGap: that smooths a BRIEF dropout with a confident
  // frame on both sides of the gap, but can't help a SUSTAINED one-side
  // occlusion with no recovery point to interpolate toward (one hand
  // blocked for a whole set, not just a few frames).
  const visibleWrist = visible(left) ? left : visible(right) ? right : null;
  if (!visibleWrist) return null;
  return { x: 0, y: visibleWrist.y, z: visibleWrist.z };
}

// Confidence companion to deriveBarPoint above -- same wrist selection
// logic (both averaged, or the one confident wrist in a mirrored read),
// but returns how much to trust that position (the pose model's own
// per-landmark visibility score, 0-1) rather than the position itself.
// bar-tracker-dialog.tsx uses this to weight the wrist-derived position
// against the implement tracker's own confidence when fusing the two into
// one tracked point every frame -- a genuine blend, not an either/or
// switch, so a marginally-visible wrist still gets some say even once the
// implement tracker is fully confident, and vice versa.
export function barPointConfidence(worldLandmarks: Landmark[], requireBothWrists = false): number {
  const left = worldLandmarks[POSE_LANDMARKS.LEFT_WRIST];
  const right = worldLandmarks[POSE_LANDMARKS.RIGHT_WRIST];
  if (!requireBothWrists) {
    const vis = [left, right].filter(visible);
    return vis.length ? vis.reduce((a, p) => a + p.visibility, 0) / vis.length : 0;
  }
  if (visible(left) && visible(right)) return (left.visibility + right.visibility) / 2;
  const visibleWrist = visible(left) ? left : visible(right) ? right : null;
  return visibleWrist ? visibleWrist.visibility : 0;
}

// Same wrist-midpoint concept as deriveBarPoint above, but in normalized
// [0,1] image-space rather than real-world meters -- for implement-tracking.ts's
// motion-diff scan, which works directly in downscaled pixel space and has
// no use for a metric coordinate. Mirrors the same requireBothWrists
// gating so the two stay consistent when called together on the same
// frame (see bar-tracker-dialog.tsx's usesSharedBar).
export function deriveNormalizedWristPoint(
  landmarks: NormalizedLandmark[],
  requireBothWrists = false,
): { x: number; y: number } | null {
  const left = landmarks[POSE_LANDMARKS.LEFT_WRIST];
  const right = landmarks[POSE_LANDMARKS.RIGHT_WRIST];
  if (requireBothWrists && !(visible(left) && visible(right))) return null;
  const points = [left, right].filter(visible);
  if (points.length === 0) return null;
  return {
    x: points.reduce((a, p) => a + p.x, 0) / points.length,
    y: points.reduce((a, p) => a + p.y, 0) / points.length,
  };
}

// Same normalized image-space concept as deriveNormalizedWristPoint above,
// but each wrist kept separate rather than averaged into one midpoint --
// world-space deriveWristPoints' own sibling. Seeds a per-side implement
// tracker (bar-tracker-dialog.tsx runs one for the left grip and one for
// the right) so each side's motion search starts from ITS OWN wrist
// instead of the combined midpoint, which for a wide grip could be
// nowhere near either individual hand.
export function deriveNormalizedWristPoints(
  landmarks: NormalizedLandmark[],
): { left: { x: number; y: number } | null; right: { x: number; y: number } | null } {
  const left = landmarks[POSE_LANDMARKS.LEFT_WRIST];
  const right = landmarks[POSE_LANDMARKS.RIGHT_WRIST];
  return {
    left: visible(left) ? { x: left.x, y: left.y } : null,
    right: visible(right) ? { x: right.x, y: right.y } : null,
  };
}

// Single-side confidence companion to deriveWristPoints -- how much to
// trust JUST the left or right wrist's own position (the pose model's
// visibility score for that one landmark), for fusing it against that
// side's own implement tracker rather than the combined bar-point
// confidence barPointConfidence above already covers.
export function wristConfidence(worldLandmarks: Landmark[], side: "left" | "right"): number {
  const lm = worldLandmarks[side === "left" ? POSE_LANDMARKS.LEFT_WRIST : POSE_LANDMARKS.RIGHT_WRIST];
  return visible(lm) ? lm.visibility : 0;
}

// A WRIST THE MODEL IS UNSURE OF IS STILL A WRIST (RULE #1, at the sample). Below MIN_VISIBILITY
// wristConfidence answers 0 and the frame has no hand at all; on Scott's bench of 2026-10-02
// (set 2, build 594, filmed from the foot of the bench at an angle) that was 360 of 680 frames,
// against 26 on the set before it. The trace it left had fifteen holes of a third of a second
// or more, the segmenter read the holes as reps, and the set came out at 0.47 m/s against the
// sensor's 0.76. A wrist read at 0.3 is a worse point than one read at 0.7, and it is a far
// better point than none: it still goes through the plausibility gate like every other sample,
// and it carries its own low confidence into the trust score. This is the floor under which
// even that stops -- below it Vision is guessing, not reading.
export const LOW_VISIBILITY_WRIST_FLOOR = 0.2;

/** The wrist's raw visibility when it is under MIN_VISIBILITY but over the low floor, else 0. */
export function lowVisibilityWristConfidence(
  worldLandmarks: Landmark[],
  side: "left" | "right",
  floor: number = LOW_VISIBILITY_WRIST_FLOOR,
): number {
  const lm = worldLandmarks[side === "left" ? POSE_LANDMARKS.LEFT_WRIST : POSE_LANDMARKS.RIGHT_WRIST];
  if (!lm) return 0;
  const visibility = lm.visibility;
  if (visibility >= MIN_VISIBILITY) return 0;
  return visibility >= floor ? visibility : 0;
}

// Same {score, label, notes} shape bar-tracking.ts's own per-rep RepTrustScore already uses, for
// a best-of-set mode (med-ball, kb-swing, swing) that has exactly one confidence reading for the
// whole set rather than one per rep.
export type SetTrustScore = {
  score: number;
  label: "high" | "medium" | "low";
  notes: string[];
};

export type BlendedSpeedResult = {
  speedMps: number;
  trust: SetTrustScore;
};

// Confidence-weighted blend of two INDEPENDENT speed estimates for the same motion, rather than
// picking one and discarding the other -- generalizes bar_path/full's own frame-by-frame position
// fusion (av-bar-tracker-dialog.tsx's fuseSide, which blends an implement reading against wrist
// confidence every frame) to a single post-hoc blend for the best-of-set modes, where the two
// signals come from two separate analyses (an object tracker's own trace vs. a body-joint-derived
// proxy) instead of one continuous fused trace. Deliberately NOT position-level fusion the way
// fuseSide is: a thrown med-ball leaves the hand at release, so assuming the object and the wrist
// stay rigidly co-located (what position fusion assumes) breaks down at exactly the moment that
// matters most. Either signal may be absent -- the present one is used alone at reduced
// confidence rather than reporting nothing. Agreement thresholds are honest, untuned-against-
// real-footage guesses (no camera in this sandbox to calibrate against), same caveat as every
// other plausibility constant in this pipeline (see MAX_PLAUSIBLE_BALL_SPEED_MPS's own comment in
// av-medball-tracker-dialog.tsx).
export function blendSpeedEstimates(
  objectSignal: { speedMps: number; confidence: number } | null,
  proxySignal: { speedMps: number; confidence: number } | null,
  objectMissingNote: string,
  proxyMissingNote: string,
): BlendedSpeedResult | null {
  if (objectSignal == null && proxySignal == null) return null;
  if (objectSignal == null) {
    return { speedMps: proxySignal!.speedMps, trust: { score: 55, label: "medium", notes: [objectMissingNote] } };
  }
  if (proxySignal == null) {
    return { speedMps: objectSignal.speedMps, trust: { score: 65, label: "medium", notes: [proxyMissingNote] } };
  }
  const totalWeight = objectSignal.confidence + proxySignal.confidence;
  const blended =
    totalWeight > 0
      ? (objectSignal.speedMps * objectSignal.confidence + proxySignal.speedMps * proxySignal.confidence) /
        totalWeight
      : (objectSignal.speedMps + proxySignal.speedMps) / 2;
  const speedMps = Math.round(blended * 100) / 100;
  const bigger = Math.max(objectSignal.speedMps, proxySignal.speedMps);
  const agreementRatio = bigger > 0 ? Math.min(objectSignal.speedMps, proxySignal.speedMps) / bigger : 1;
  if (agreementRatio >= 0.75) {
    return { speedMps, trust: { score: 90, label: "high", notes: [] } };
  }
  if (agreementRatio >= 0.5) {
    return {
      speedMps,
      trust: {
        score: 60,
        label: "medium",
        notes: ["Object-tracked speed and body-motion speed only partly agreed this set"],
      },
    };
  }
  return {
    speedMps,
    trust: {
      score: 30,
      label: "low",
      notes: [
        `Object-tracked speed (${objectSignal.speedMps.toFixed(1)} m/s) and body-motion speed ` +
          `(${proxySignal.speedMps.toFixed(1)} m/s) disagreed significantly this set, treat with caution`,
      ],
    },
  };
}

// A single time window within a longer recording that a throw-type motion (med-ball, kb-swing)
// actually happened in -- the equivalent of bar-tracking.ts's own RepBreakdown.startT/endT for a
// cyclic lift, just detected differently. A barbell rep is a direction reversal in a continuous
// motion (segmentPhases' concentric/eccentric split); a thrown implement's reps are each their
// own separate event with real dead time between them (the athlete resets, picks the ball back
// up), so this segments on sustained above-threshold speed instead of a direction change.
// startT/endT are in the same units as the samples passed in -- milliseconds, matching every
// other startT/endT in this pipeline (RepBreakdown, jump-tracking.ts's own windows, every AV
// tracker dialog's own `t = f.timestamp * 1000`), NOT seconds.
export type ThrowRepWindow = { repNumber: number; startT: number; endT: number };

// Below this speed, the implement isn't being thrown -- it's being held, carried back to the
// start position, or handed off between reps. Deliberately low relative to
// MAX_PLAUSIBLE_BALL_SPEED_MPS (av-medball-tracker-dialog.tsx) -- this only has to separate
// "actively throwing" from "not," not judge how hard any given throw was. Untuned against real
// footage, same caveat as every other plausibility constant in this pipeline.
const THROW_ACTIVE_SPEED_FLOOR_MPS = 1.2;

// Once the speed trace drops back under the floor, it has to stay there this long before a NEW
// above-floor stretch counts as a separate rep rather than a continuation of the same one --
// without this, a single throw's own natural speed dip mid-motion (deceleration through release,
// into the follow-through, before the arm re-accelerates to reset) would split one real throw
// into two counted reps. Milliseconds, not seconds -- see ThrowRepWindow's own comment on why.
const MIN_REP_GAP_MS = 350;

// Below this duration, an above-floor stretch is more likely a tracking spike (the implement
// tracker briefly locking onto something wrong) than a real throw -- a real throw's
// acceleration-to-release arc takes measurably longer than one bad frame reading a false speed.
// Milliseconds, not seconds -- see ThrowRepWindow's own comment on why.
const MIN_REP_DURATION_MS = 120;

// Segments a chronological speed trace (frame-to-frame speed samples, already computed by the
// caller from whichever signal best reflects the implement's own motion -- the ball's tracked
// position for med-ball, same idea for kb-swing) into individual rep windows. samples[].t must be
// milliseconds (see ThrowRepWindow's own comment) -- every other timestamp field in this pipeline
// already is, so callers building a trace from an existing frames/points array (which already
// carry a millisecond t) need no conversion. Merges near-adjacent above-floor stretches
// (MIN_REP_GAP_MS) and drops anything too short to be a real throw (MIN_REP_DURATION_MS) -- same
// "phantom phase" filtering bar-tracking.ts's own segmentPhases already does for cyclic lifts,
// adapted to event-based motion instead of direction reversals. Returns zero windows (not a
// fallback single window) when nothing in the trace ever clears the floor -- callers decide what
// "no reps detected" means for them, same "no number is better than a wrong one" stance every
// other signal in this file takes.
export function detectThrowReps(samples: { t: number; speed: number }[]): ThrowRepWindow[] {
  if (samples.length === 0) return [];
  const sorted = [...samples].sort((a, b) => a.t - b.t);

  type RawWindow = { startT: number; endT: number };
  const raw: RawWindow[] = [];
  let current: RawWindow | null = null;
  for (const s of sorted) {
    if (s.speed >= THROW_ACTIVE_SPEED_FLOOR_MPS) {
      if (current == null) {
        current = { startT: s.t, endT: s.t };
      } else {
        current.endT = s.t;
      }
    } else if (current != null) {
      raw.push(current);
      current = null;
    }
  }
  if (current != null) raw.push(current);

  const merged: RawWindow[] = [];
  for (const w of raw) {
    const last = merged[merged.length - 1];
    if (last && w.startT - last.endT <= MIN_REP_GAP_MS) {
      last.endT = w.endT;
    } else {
      merged.push({ ...w });
    }
  }

  return merged
    .filter((w) => w.endT - w.startT >= MIN_REP_DURATION_MS)
    .map((w, i) => ({ repNumber: i + 1, startT: w.startT, endT: w.endT }));
}

// World landmarks' vertical axis isn't documented as matching (or opposing)
// normalized image-space landmarks' "y grows downward" convention, and there
// is no way to confirm it empirically without a live camera + real body in
// front of it. Rather than hard-code an assumption that could silently
// invert every velocity/height number, this derives the sign from the
// athlete's own skeleton each time it's confidently readable: shoulders are
// physically above hips in every rep of every exercise this feature tracks,
// so whichever sign makes shoulderY < hipY (matching the image-space
// convention every downstream formula in bar-tracking.ts/jump-tracking.ts
// already assumes) is correct for this device/model. Returns null when the
// shoulder/hip gap is too small to trust (e.g. bent fully over), so the
// caller should keep its last confident reading rather than latch onto noise.
export function worldVerticalSign(worldLandmarks: Landmark[]): 1 | -1 | null {
  const lShoulder = worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lHip = worldLandmarks[POSE_LANDMARKS.LEFT_HIP];
  const rHip = worldLandmarks[POSE_LANDMARKS.RIGHT_HIP];
  if (!visible(lShoulder) || !visible(rShoulder) || !visible(lHip) || !visible(rHip)) return null;
  const shoulderY = (lShoulder.y + rShoulder.y) / 2;
  const hipY = (lHip.y + rHip.y) / 2;
  if (Math.abs(shoulderY - hipY) < 0.05) return null;
  return shoulderY < hipY ? 1 : -1;
}

// Minimum real-world hand separation (meters) for computeBarTiltDegrees to
// trust the pair as an actual two-handed bar grip rather than a misdetected/
// collapsed wrist pair -- comfortably under even a narrow bench-press grip,
// generously under a full-width squat/deadlift grip, for an average adult.
const MIN_BAR_GRIP_SEPARATION_M = 0.15;

// A controlled barbell rep -- squat, deadlift, press, row -- never has the
// bar tilted this far off horizontal while still being lifted; well past
// this and the plates would already be scraping the floor or the bar would
// be visibly rolling out of the grip. atan(dy/dx) is extremely sensitive
// once dx is small (exactly the regime MIN_BAR_GRIP_SEPARATION_M's floor
// only partially guards against -- a modest few cm of dy jitter on a dx
// just above that floor is enough to swing the angle past 50 degrees), so a
// reading beyond this ceiling is categorically a tracking artifact (a
// misdetected wrist for one frame, hands read as nearly stacked from a
// camera angle) rather than a real tilt -- rejected the same way an
// implausible velocity reading is now excluded in bar-tracking.ts, instead
// of being reported as the set's "worst tilt."
const MAX_PLAUSIBLE_BAR_TILT_DEG = 30;

// Signed tilt of the wrist-to-wrist LINE from horizontal, in degrees -- 0 is
// level, positive means the right hand is lower than the left. This is the
// same idea as an oriented bounding box around the bar (its rotation angle
// relative to horizontal), but reuses landmarks we already track every
// frame instead of needing a separate rotated-object detector. Only
// meaningful when the hands are meaningfully apart horizontally (i.e. an
// actual barbell/handle grip), so returns null for single-arm work or any
// frame where the hands are stacked rather than spread on a bar.
//
// Takes worldLandmarks (real-world meters), not normalized image-space --
// image-space x/y are each independently normalized by frame width/height,
// which on portrait video (or with any camera tilt) distorts an angle
// computed by mixing the two, the same bug that inflated torso lean above.
// World-space has no such distortion.
//
// Deliberately atan(dy/dx), not atan2(dy,dx): a line has no direction, only
// slope, so the sign of dx (which wrist happens to be further right) must
// not affect the magnitude. atan2 over the full vector is direction-
// sensitive -- whenever the anatomical right wrist sits at a smaller x than
// the left (the ordinary case facing the camera, since screen-left is the
// athlete's own right), it reports an angle near +/-180 for what is
// actually a nearly level bar. atan(dy/dx) always lands in (-90, 90),
// correctly describing slope regardless of which wrist is on which side.
// Magnitude doesn't need vertical-sign correction either -- atan is odd, so
// flipping dy's sign only flips the result's sign, never its magnitude.
//
// The sign DOES need correction, though: world Y's up/down convention is
// ambiguous per worldVerticalSign's own comment, so `verticalSign` (the
// caller's best current reading, from worldVerticalSign) is applied to dy
// first to bring it into the same "larger = lower" convention the rest of
// the codebase already assumes before reading off which wrist is lower.
export function computeBarTiltDegrees(worldLandmarks: Landmark[], verticalSign: 1 | -1): number | null {
  const left = worldLandmarks[POSE_LANDMARKS.LEFT_WRIST];
  const right = worldLandmarks[POSE_LANDMARKS.RIGHT_WRIST];
  if (!visible(left) || !visible(right)) return null;
  return tiltDegreesFromPoints(left, right, verticalSign);
}

// Same core math as computeBarTiltDegrees above, split out to take two
// explicit world-space points instead of a full landmarks array -- lets a
// caller feed in something OTHER than the raw pose wrist landmarks (e.g.
// bar-tracker-dialog.tsx's own left/right implement-tracker fusion, which
// produces a point per side that's already been corroborated against a
// second, independent signal) without duplicating the angle formula.
// Doesn't itself gate on visibility (a plain WorldPoint has none to check)
// -- callers that DO have visibility to check (like computeBarTiltDegrees
// above) do so before calling in.
export function tiltDegreesFromPoints(
  left: { x: number; y: number },
  right: { x: number; y: number },
  verticalSign: 1 | -1,
): number | null {
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  if (Math.abs(dx) < MIN_BAR_GRIP_SEPARATION_M) return null;
  const magnitude = Math.abs((Math.atan(dy / dx) * 180) / Math.PI);
  if (magnitude > MAX_PLAUSIBLE_BAR_TILT_DEG) return null;
  const correctedDy = verticalSign * dy;
  if (correctedDy > 0) return magnitude;
  if (correctedDy < 0) return -magnitude;
  return 0;
}

// ---------- Automatic real-world scale calibration ----------
// MediaPipe's worldLandmarks claim to be real-world meters, but they're
// actually scaled by the model's own LEARNED, population-average body-
// proportion prior -- not measured against anything in the actual scene.
// That's the root cause behind velocity/distance numbers drifting off in
// either direction (too fast for one athlete's setup, too slow for
// another's): the model's "average adult" assumption is never exactly
// right for a specific person. The athlete's real height is already on
// file and isn't subject to that ambiguity at all -- comparing MediaPipe's
// own implied height (read off the same landmarks, at the exact moment
// isFullBodyInFrame already confirms they're standing fully visible before
// a set starts) against their real height gives a direct correction ratio,
// with no new sensor, permission, or interruption to the athlete.

// Nose-to-ankle span understates true standing height by roughly the
// nose-to-crown distance -- average adult anthropometric data puts that
// around 11-12cm. This is an approximation, not a per-athlete measurement,
// but the correction this feeds is itself just a nudge toward this
// specific athlete's proportions (see MAX/MIN_PLAUSIBLE_SCALE_CORRECTION
// below) -- it doesn't need to be exact, just close enough to meaningfully
// improve on trusting the population-average guess outright.
const NOSE_TO_CROWN_M = 0.12;

// MediaPipe's implied standing height, in meters, from the same landmarks
// already being read every frame -- null whenever nose or either ankle
// isn't confidently visible (mid-squat depth, an ankle out of frame),
// which is exactly why this is only ever sampled during the readiness
// check's "standing fully visible" moment, not during tracking itself.
export function computeImpliedStandingHeightM(
  worldLandmarks: Landmark[],
  verticalSign: 1 | -1,
): number | null {
  const nose = worldLandmarks[POSE_LANDMARKS.NOSE];
  const lAnkle = worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
  if (!visible(nose) || !visible(lAnkle) || !visible(rAnkle)) return null;
  const ankleY = (lAnkle.y + rAnkle.y) / 2;
  const span = verticalSign * (ankleY - nose.y);
  if (span <= 0) return null;
  return span + NOSE_TO_CROWN_M;
}

// A correction outside this band is more likely a noisy or off-angle
// reading than a genuine 15%+ miss on MediaPipe's own body-proportion
// model -- in that case the caller skips correction for this session
// entirely (falls back to exactly today's uncorrected behavior) rather
// than risk applying a bad multiplier with false confidence. Same "don't
// trust a number that looks wrong just because a formula produced it"
// stance as every other plausibility gate added this round.
const MIN_PLAUSIBLE_SCALE_CORRECTION = 0.85;
const MAX_PLAUSIBLE_SCALE_CORRECTION = 1.15;

export function computeHeightScaleCorrection(
  worldLandmarks: Landmark[],
  verticalSign: 1 | -1,
  athleteHeightIn: number | null | undefined,
): number | null {
  if (!athleteHeightIn || athleteHeightIn <= 0) return null;
  const impliedHeightM = computeImpliedStandingHeightM(worldLandmarks, verticalSign);
  if (impliedHeightM == null) return null;
  const trueHeightM = athleteHeightIn * 0.0254;
  const factor = trueHeightM / impliedHeightM;
  if (factor < MIN_PLAUSIBLE_SCALE_CORRECTION || factor > MAX_PLAUSIBLE_SCALE_CORRECTION) return null;
  return factor;
}

// Applied once per frame to the raw worldLandmarks the moment they come
// back from detectForVideo -- every downstream consumer (bar-point
// derivation, tilt, grip width, joint angles, jump ankle point) already
// reads worldLandmarks as its source of truth, so scaling here is the one
// place a correction needs to happen for it to propagate through the
// entire existing pipeline with no other call site touched.
export function scaleWorldLandmarks(worldLandmarks: Landmark[], factor: number): Landmark[] {
  return worldLandmarks.map((lm) => ({ ...lm, x: lm.x * factor, y: lm.y * factor, z: lm.z * factor }));
}

// ---------- Vision pipeline calibration (units-crossing, not a nudge) ----------
// computeHeightScaleCorrection above assumes worldLandmarks are ALREADY approximately
// real-world meters (true for MediaPipe and ARKit alike) and just nudges that estimate
// toward this specific athlete's proportions -- factor stays near 1.0, and anything outside
// [0.85, 1.15] is rejected as noise rather than a genuine correction. Vision-sourced
// worldLandmarks (see vision-body-landmarks.ts) are NOT in that position at all: Vision has
// no depth information whatsoever, so its worldLandmarks-slot values are pixel-space (an
// arbitrary unit with zero inherent relationship to meters) until calibrated for the first
// time. Reusing computeHeightScaleCorrection as-is here would either be meaningless (its
// hardcoded NOSE_TO_CROWN_M is a real-meters anthropometric constant, not a pixel-space one)
// or would simply always return null (a pixel-space "height" of a few hundred/thousand units
// vs. a real height in meters is nowhere near the plausibility band's near-1.0 window) --
// this is a genuinely different calibration problem: bootstrapping meters-per-pixel-unit from
// scratch, not nudging an existing metric estimate.

// Average shoulder (acromion) height as a fraction of standing height --
// Drillis & Contini's widely-cited anthropometric proportions, the same
// family of "body segment as a fraction of stature" data ergonomics/
// biomechanics references use. Only reached as a FALLBACK below when no
// frame ever showed the athlete's whole body (nose to ankles) at once --
// real people vary around this average more than a direct height
// measurement does, so this is deliberately less precise than the primary
// method, not a replacement for it.
const SHOULDER_HEIGHT_FRACTION = 0.818;

// ...BUT THE SPAN THIS IS DIVIDED INTO ENDS AT THE ANKLE, NOT AT THE FLOOR.
//
// 0.818 is acromion height above the GROUND. What the fallback below actually measures is the
// vertical drop from shoulder to the ANKLE JOINT, and the ankle sits about 0.039 of stature up
// -- Drillis & Contini again, the same table the figure above comes from. Dividing a
// shoulder-to-ankle span by a shoulder-to-FLOOR fraction therefore implies an athlete shorter
// than they are, which makes metres-per-unit too small, which makes every distance downstream
// too small. One-sided, like the compression error the percentile below already answers.
//
// Measured against an OVR bar sensor on 2026-09-21: range of motion came back 17% LOW on a back
// squat, identically at 60fps and at 120fps, on a set the sensor says travels 29.8in. A pure
// multiplicative error, which is what a wrong divisor looks like. This accounts for about 5
// points of that 17 and is the part that can be derived rather than fitted; the residual is
// still open and is NOT papered over with a multiplier here, because a fudge factor that makes
// one athlete's squat match one sensor is exactly the uncalibrated number this pipeline exists
// to stop shipping. calibrationImpliedHeightIn (below) is what will localise the rest.
const ANKLE_HEIGHT_FRACTION = 0.039;
const SHOULDER_TO_ANKLE_FRACTION = SHOULDER_HEIGHT_FRACTION - ANKLE_HEIGHT_FRACTION;

// SHOULDER BREADTH, FOR THE LIFTS WHERE BODY LENGTH IS NOT AVAILABLE.
//
// Every scale this file derives measures the athlete along their own long axis -- nose to ankle,
// shoulder to ankle, a supine body at full length. All three need that axis to lie across the
// frame, which is why they fail on a bench press and why a bench press was refused outright: the
// athlete is lying down, and from anywhere near the end of the bench their length points at the
// lens where nothing can measure it.
//
// Their WIDTH does not. Biacromial breadth sits perpendicular to the body's long axis, so it is
// broadside in exactly the framing that destroys the length -- filmed from the foot of a bench,
// a lifter's shoulders span the frame while their body is a foot deep. It is the one
// anthropometric reference still measurable there, and it was being ignored in favour of
// refusing to measure at all.
//
// 0.23 of stature is the usual adult figure and it is genuinely looser than a length read:
// biacromial-to-height varies with sex, build and training age, and a broad-shouldered lifter
// and a narrow one of the same height differ by something like a tenth. That is a real
// uncertainty and it is carried as one -- a scale from this source is marked as such, so a
// number built on it is never mistaken for one built on a full-length read. It is not close and
// it is not exact; it is the difference between a bench press having numbers and having none.
const BIACROMIAL_HEIGHT_FRACTION = 0.23;
// 0.1 -> 0.2 ON 2026-10-06, AND THE REFIT IS OF A DIFFERENT QUANTITY THAN THE OLD NUMBER WAS.
//
// The paragraph above sets 0.1 from how much biacromial-to-height varies BETWEEN PEOPLE. That is
// a real uncertainty and it is the right size, but it is not what the inverse-variance blend
// needs: for one athlete filmed six times in one afternoon, the between-person term is a constant
// BIAS, not a variance, and what decides the weight is this ruler's own MEASUREMENT NOISE.
//
// That is measurable with no sensor at all, which is the point: within one session the true scale
// barely changes, so the spread of a ruler's implied scale across takes IS its noise. Over the
// nine barbell takes of 2026-10-06 (same athlete, same room):
//
//     height          5.3%   (uncertainty 0.1)
//     body_3d        11.8%   (uncertainty 0.2)
//     shoulder_width 12.0%   (uncertainty 0.1)  <- as noisy as body_3d, trusted twice as much
//     depth          24.8%   (uncertainty 0.2)
//
// Inverse variance squares the ratio, so shoulder_width was carrying FOUR TIMES body_3d's weight
// on identical noise -- 80% of the entire blend on every lying or bent-over lift, where the
// height ruler is absent. Both of that session's scale errors followed it off in opposite
// directions: the bench +16.4% and the row -22.0%, with the shoulder span reading 95.7px and
// 103.2px on takes whose true scale was nearly the same.
//
// Against the sensor the refit moves the shoulder press from +8.9% to +1.8% and the bench from
// +16.4% to +3.3%; the row goes -22.0% to -25.0%, which is the one take whose problem is NOT
// scale (see the set-range-of-motion fix, same day). Median absolute error 16.4% -> 3.3%.
//
// This CORRECTS the 10-06 morning note, which read shoulder_width's low BIAS (+5.5% median, the
// least biased of the four) as a reason to leave its uncertainty alone. Bias and variance are
// different numbers and the blend needs the second one.
export const BIACROMIAL_TOLERANCE_FRACTION = 0.2;

/* THE HEIGHT RULER IS NOT THE MOST RELIABLE RULER IN THE SYSTEM, AND 0.05 CLAIMED IT WAS.
 *
 * Fitted 2026-10-05 from the four lifts beside the OVR on 2026-10-04
 * (docs/camera-tracking-notes.md). Range of motion came back 8% LOW on BOTH barbell lifts --
 * 0.920 on the Back Squat and 0.921 on the RDL, agreeing to one part in a thousand, which is
 * one scale error rather than two. Reconstructing the blend from the exported candidates
 * reproduces the shipped number to within 0.8% on the squat and EXACTLY on the box jump, so the
 * mechanism is not in doubt:
 *
 *   reconcileScaleEstimates weights inverse-variance, so 0.05 gave the height ruler 1/0.05^2 =
 *   400 against the 3D ruler's 25 (BODY_3D_CORRECTED_UNCERTAINTY 0.2) and the shoulder ruler's
 *   100. The blend WAS the height ruler. And on both lifts the height ruler was the lowest
 *   candidate present (3.381e-3 and 3.275e-3) while the candidate that matched the sensor sat
 *   well above it -- on the squat, body_3d:upperArm read 3.970e-3 against the 3.973e-3 the
 *   sensor requires, and was outvoted 16 to 1.
 *
 * The claim behind 0.05 was never measurable. calibrateFromFrames divides a known stature by a
 * SHOULDER-TO-ANKLE OR NOSE-TO-ANKLE SPAN -- the function's own comment says the span is "not a
 * stature, and it shortens legitimately with posture" -- and corrects the one-sided compression
 * error by taking the tenth-percentile scale rather than the median. That correction is fitted,
 * and a fitted correction cannot leave the result four times tighter than every other ruler.
 *
 * 0.1, fitted jointly against both lifts rather than picked. Figures are from
 * reconcileScaleEstimates itself, driven with each take's real exported candidate list, not from
 * a hand-rolled weighted mean -- and 0.05 reproduces the -8% that was actually observed, which
 * is what makes the rest of the column trustworthy:
 *
 *   height u    squat vs sensor    RDL vs sensor    worst
 *   0.05        -8.0%              -7.9%            8.0%   <- shipped through build 617
 *   0.08        -2.0%              -4.2%            4.2%
 *   0.1         +1.2%              -2.3%            2.3%   <- chosen, best worst-case
 *   0.12        +3.7%              -0.7%            3.7%
 *   0.15        +6.5%              +1.0%            6.5%
 *   0.2         +9.3%              +2.7%            9.3%
 *
 * Chosen on the WORST of the two rather than the average: a constant that fixes one lift by
 * overshooting the other has not improved the pipeline, it has moved the error. Two lifts is
 * also a thin fit and this number should be refitted as pairings accumulate -- the weightPct
 * field added to the export in the same change is what makes that possible.
 *
 * This is NOT a correction factor applied to the output. Nothing is multiplied, no ruler is
 * appointed, and the blend still decides from agreement -- one ruler's stated confidence is
 * brought into line with its measured error, which is how DEPTH_RULER_BIAS and
 * BODY_3D_CORRECTED_UNCERTAINTY were each set. 0.1 is also exactly
 * BIACROMIAL_TOLERANCE_FRACTION was until 2026-10-06. They are no longer equal and the reason is
 * MEASURED: across nine takes in one session the height ruler's implied scale spread 5.3% and the
 * shoulder ruler's 12.0%. Both are body-span rulers from the same landmark set, but a long span is
 * far less sensitive to landmark noise than a short one -- the same few pixels of jitter are a
 * twentieth of a stature and a sixth of a shoulder breadth. So height keeps 0.1 and the shoulder
 * went to 0.2; see BIACROMIAL_TOLERANCE_FRACTION's own comment.
 *
 * ONE CONSTANT FOR BOTH DIALOGS, which is why it lives here. The bar tracker and the jump
 * tracker each hardcoded 0.05 separately. It costs the box jump about 1% (44.0cm to 43.5cm,
 * because the box ruler sits lower and gains relative weight) and that is accepted knowingly:
 * the box jump's 28% error is NOT a scale error at all -- getting 44cm to the 61cm it cleared
 * needs a scale of 4.88e-3, which is above EVERY candidate that take produced, box and
 * shoulder included. That one is in the jump-height computation and is open work.
 */
export const HEIGHT_RULER_UNCERTAINTY = 0.1;

// Below this the shoulders are turned away from the lens rather than square to it, and their
// apparent width is foreshortened by an unknown amount -- the same failure the length read hits,
// in the other axis. Refusing here is right; there is nothing to measure.
const MIN_SHOULDER_BROADSIDE_RATIO = 2;

/** A shoulder span whose median absolute deviation exceeds this fraction of itself is not a
 *  measurement of anybody's shoulders. 0.4, fitted 2026-10-06 as the one value that refuses the
 *  Pendlay Row of build 632 (0.464, and reinstating it costs the row 17.5%) while keeping the
 *  standing press (0.063) and the bench (0.21) -- both of which were accepted before and both of
 *  which this must not change. It replaces a body-length ratio that a hinge defeats; see
 *  shoulderWidthScaleFromFrames. */
export const MAX_SHOULDER_SPAN_SPREAD = 0.4;

/**
 * Real-world scale from the athlete's shoulder breadth, for a body whose length the camera
 * cannot see. Metres per pixel-space unit, with the honest uncertainty of the estimate.
 *
 * Returns null when the shoulders are not reliably visible, or are angled enough that their
 * apparent width is foreshortened -- a bad scale is worse than none, which is the one part of
 * the old refusal that was right.
 */
export type ScaleEstimate = {
  source: "plate" | "box" | "lidar" | "grip_width" | "depth" | "body_3d" | "body_model" | "height" | "shoulder_width";
  scale: number;
  /** How wrong this source can be even when it is working correctly. */
  uncertaintyFraction: number;
  /** Ranked after every undemoted source, whatever its name. Set by a caller whose reading came
   *  from a method the comparisons have shown wrong -- the 3D ruler's longest-projection method,
   *  1.8-1.9x too small on both of its real takes (body-3d-ruler.ts). The candidate is still
   *  computed, still recorded and still joins an agreeing cluster; it just does not get to
   *  anchor one over a ruler with a better record. Overwatch ranking, not a switch. */
  demoted?: boolean;
};

/** The blend's own account of how it decided. Recorded, never read by the pipeline. */
export type ScaleBlendTrace = {
  inputs: { source: string; scale: number; uncertaintyFraction: number; demoted?: boolean }[];
  toleranceMultiple: number;
  /** The in-plane 3D ruler and the depth ruler are one sensor, so they vote once -- this is the
   *  witness they became, and null when the take had only one of them.
   *
   *  `disagreement` IS THE NUMBER THIS BLOCK EXISTS FOR, added 2026-10-19 after the Romanian
   *  Deadlift read +12.0% of the OVR and the collapse turned out to BE the whole error: body_3d
   *  was -1.1% and depth +27.1%, and their geometric mean is +12.1%. The collapse is right that
   *  the pair is one sensor (Rule #3) and says nothing about the pair AGREEING, so a near-perfect
   *  reading and a badly-wrong one average into a confident wrong answer with no trace of it.
   *  Order-independent (high over low, so never negative) and `higher` names the source that read
   *  high -- on all four takes of 2026-10-19 that was `depth`, which is the pattern to watch.
   *  Per-source scales are in `inputs`; this is here so nobody has to divide them by hand.
   *  RECORDS AND GATES NOTHING (Rule #1): the collapse is unchanged and still averages the pair. */
  collapsedPose3d: {
    from: string[];
    scale: number;
    uncertaintyFraction: number;
    disagreement: number;
    higher: string;
  } | null;
  voters: { source: string; scale: number; uncertaintyFraction: number }[];
  /** The candidate the winning cluster was anchored on. The agreement test is asymmetric --
   *  `|other/anchor - 1|` is a different number read each way -- so which anchor won decides
   *  membership on a two-candidate take, and that is exactly what was unreadable before. */
  clusterAnchor: string | null;
  cluster: string[];
  /** Every pair, both directions, with the tolerance each was judged against. */
  pairwise: { anchor: string; other: string; ratio: number; tolerance: number; agrees: boolean }[];
  blended: boolean;
  plateSteppedOut: boolean;
  /** Overwatch unlocked LiDAR on this take: nothing agreed with it and two or more independent
   *  rulers agreed with each other. The others decided the scale. */
  lidarSteppedOut?: boolean;
  /** LiDAR stepped out because the other rulers, agreeing with each other, sat further from it
   *  than this lift's `lidarOutvotedBeyond` (rather than because nothing agreed with it). */
  lidarOutvoted?: boolean;
  /** LiDAR stepped out because its reading over the other rulers' blend sat further from this
   *  lift's expected ratio than its line (`lidarBodyCheck`); the take reads at the others' blend
   *  moved by that expected ratio. */
  lidarFailedBodyCheck?: boolean;
  /** LiDAR's reading over the other rulers' blend on this take, and what this lift expects. */
  lidarOverBody?: number;
  lidarOverBodyExpected?: number;
  /** What the take would have read had LiDAR led, on a take where overwatch unlocked it. */
  scaleIfLidarLed?: number;
  /** LiDAR had a reading and was the main ruler on this take (see LIDAR IS THE MAIN RULER). */
  lidarLed?: boolean;
  /** What the blend read with LiDAR left out: the number to hold against the sensor beside the
   *  LiDAR-led one. Null when LiDAR was the only ruler. */
  scaleWithoutLidar?: number | null;
  /** The other rulers that agreed with LiDAR and were averaged in with it. */
  joinedLidar?: string[];
};

export type ScaleVerdict = {
  scale: number | null;
  /** Which sources were used for the chosen number. */
  agreedSources: ScaleEstimate["source"][];
  /** Sources that were computed and disagreed with the chosen cluster. */
  outliers: { source: ScaleEstimate["source"]; scale: number; ratioToChosen: number }[];
  /** True when the chosen number is the AVERAGE of the height and shoulder rulers although they
   *  disagreed -- see the body-pair rule in reconcileScaleEstimates. Not corroboration. */
  blended?: boolean;
  /** True when two or more independent sources agreed -- the only case where anything here is
   *  corroborated rather than merely asserted. */
  corroborated: boolean;
  /** EVERY STEP THE BLEND TOOK, SO A WEIGHT NOBODY EXPECTED CAN BE READ RATHER THAN GUESSED AT.
   *
   *  Added 2026-10-07. The bench filmed on build 634 recorded its weights as body_3d 100% /
   *  shoulder_width 0%, and replaying this function against that take's exported candidates --
   *  on the very commit the build was cut from -- returns 50/50. The row and the press replay
   *  exactly; only the bench disagrees, and nothing in the export could say why, because
   *  everything between the candidate list and the weights was invisible: whether the 3D pair
   *  collapsed, which anchor won the cluster, whether the body-ruler average fired, whether a
   *  plate stepped out. Scott: "So if you can't see, and can't guess, then put it in the export
   *  file I download, that way we can exactly see what's happening."
   *
   *  `inputs` is the list EXACTLY as passed, so a take can be replayed offline with no phone. */
  blendTrace?: ScaleBlendTrace;
  /** WHAT EACH VOTER WAS ACTUALLY WORTH IN THE BLEND, as a percentage of the total weight.
   *
   *  Added 2026-10-05. The four lifts beside the OVR on 2026-10-04 came back 8% low on range of
   *  motion on BOTH barbell lifts -- 0.920 and 0.921 of the sensor, one scale error, not two --
   *  and the question "which ruler dragged the blend down" could not be asked of the export:
   *  the candidates were recorded with their scales and nothing about their weights, so a
   *  blend sitting 8% below the candidate that matched the sensor exactly was unattributable.
   *  See docs/camera-tracking-notes.md, "Four lifts beside OVR, 2026-10-04".
   *
   *  Voters only -- a rejected or outlying candidate has no weight by definition. */
  weights: { source: ScaleEstimate["source"]; weightPct: number }[];
};

// Two scale estimates count as agreeing when they are within the looser one's own stated
// uncertainty, doubled. Doubled because each is allowed to be wrong by its own tolerance in
// opposite directions, so two honest readings of the same take can legitimately sit that far
// apart without either being broken.
const SCALE_AGREEMENT_MULTIPLE = 2;

/** THE WIDEST AN AGREEMENT TEST IS ALLOWED TO BE BEFORE IT STOPS BEING A TEST. Added 2026-10-09.
 *
 *  The tolerance above is the LOOSER ruler's own uncertainty, doubled -- which is right while
 *  every ruler states something like 0.2. It stops being right the moment a ruler is allowed to
 *  say it is very unsure: the grip floor shipped in build 654 put the shoulder ruler at 0.587 on
 *  a Pendlay row, its tolerance became 1.174, and at that width it "agreed" with a plate 3.5x
 *  away from it and with a body ruler 1.85x away. All three landed in one cluster anchored on
 *  the vaguest witness in the room, and the plate -- whose stated 0.0133 buys it 5,625 times the
 *  weight of a body ruler -- then took 99.5% of the blend and the set read -58.4%.
 *
 *  A ruler that cannot tell 1.85x from agreement is not corroborating anything; it is abstaining,
 *  and an abstention must not be able to vouch for a third witness. So the tolerance is capped at
 *  what a NORMALLY-stated ruler would produce (BIACROMIAL_TOLERANCE_FRACTION x the multiple, the
 *  0.4 every take used before any floor existed). Loosening a ruler still costs it weight in the
 *  blend, which is the whole point of the floor -- it just no longer buys it the power to drag
 *  other witnesses into a cluster.
 *
 *  This is a CEILING on a tolerance, not a floor on a ruler: it can only ever make the agreement
 *  test stricter, never admit a pair the old code refused. */
export const MAX_SCALE_AGREEMENT_TOLERANCE = 0.2 * SCALE_AGREEMENT_MULTIPLE;

/** The agreement window between two readings: the looser one's stated uncertainty, doubled, and
 *  never wider than a ruler with an ordinary uncertainty would ask for. */
function agreementTolerance(
  a: ScaleEstimate,
  b: ScaleEstimate,
  ceiling: number = MAX_SCALE_AGREEMENT_TOLERANCE,
): number {
  return Math.min(
    Math.max(a.uncertaintyFraction, b.uncertaintyFraction) * SCALE_AGREEMENT_MULTIPLE,
    ceiling,
  );
}

/**
 * WHETHER TWO RULERS AGREE. Asked from the anchor's end, as it always was -- and, for a PLATE,
 * from the plate's end as well.
 *
 * The test is `|other/anchor - 1| <= tolerance`, which is not symmetric: a ruler reading 0.65 of
 * its anchor is "within 0.4" (|0.65 - 1| = 0.35), while the anchor read from that ruler is 1.53x
 * away and fails. The 10-07 note recorded the asymmetry and let the pairwise trace show both
 * directions. It is LOAD-BEARING for the body rulers and stays: on the 2026-10-05 Back Squat
 * the height ruler sat at 0.7 of the two body rulers and was the one near the sensor, and it
 * was admitted into their cluster from their end only -- making the test symmetric for every
 * ruler replays that take from -3.6% to +24%, measured on the accuracy ledger before this was
 * written the way it is.
 *
 * For a plate it is the defect. Romanian Deadlift set 2, 2026-10-29, the first take filmed
 * square-on with the lift's own record: the barbell plate was boxed 1.63x too large
 * (plateBoxToExpectedRatio 1.627, no gate fired) and read 0.00256 against body_3d 0.00392 and
 * shoulder_width 0.00441. Anchored on the plate every body ruler is 1.5-1.7x away, so the
 * plate's own cluster was one and the lone-plate rule below would have stepped it out. Anchored
 * on body_3d the plate is 0.653 of it, 0.347 from one, inside 0.4 -- so the body-anchored
 * cluster held all three, inverse-variance weighting handed a ruler stated at 0.058 86% of the
 * blend, and the set read 41.1cm against the sensor's 62.5 (-34.2%). A plate is the one ruler
 * here that claims a known size to a few per cent; a plate that cannot vouch for the anchor
 * from its own end is not corroborating it, it is a box of the wrong size (Rule #5: a rejected
 * object read is a bug report, and plateBoxToExpectedRatio is the report). With it refused,
 * that take's two body rulers blend to 0.00416, -1.9% of the sensor. A RULE about plates, so it
 * is shared; replayed on the accuracy ledger and the capture corpus, where no take without a
 * plate can move by construction.
 */
/** A ruler that is an object of known size: a bumper plate the detector boxed, or a box jump's
 *  box (its typed height over the gap Vision read). Until 2026-11-23 the box ruler was handed
 *  in as "plate", so the plate rules below reached it by accident and every diagnostic named a
 *  plate on a box jump; it has its own name now and the rules reach it on purpose. */
export function isKnownSizeObjectRuler(source: ScaleEstimate["source"]): boolean {
  return source === "plate" || source === "box";
}

/** A ruler that is ONE instrument with nothing inside the scene to check it: a known-size object
 *  or the LiDAR floor reading. Overwatch's guard on these is the same: one that agrees with no
 *  other ruler, while two or more independent readings stand against it, steps out of the vote
 *  (Rule #3 -- a tight-stated witness may boost the cluster it joins, never decide alone). */
export function isSingleWitnessRuler(source: ScaleEstimate["source"]): boolean {
  return isKnownSizeObjectRuler(source) || source === "lidar";
}

function scalesAgree(anchor: ScaleEstimate, other: ScaleEstimate, tolerance: number): boolean {
  const fromAnchor = Math.abs(other.scale / anchor.scale - 1) <= tolerance;
  // The LiDAR ruler is held to the plate's two-ended test for the plate's reason: it is stated
  // tight enough that a one-sided "agreement" hands it most of the blend.
  if (!isSingleWitnessRuler(other.source)) return fromAnchor;
  return fromAnchor && Math.abs(anchor.scale / other.scale - 1) <= tolerance;
}

/**
 * Reconciles every real-world scale the take could produce, instead of taking the first one that
 * answered.
 *
 * Scale used to be a waterfall -- plate, else the athlete's height, else their shoulder breadth,
 * with the later ones not even computed once an earlier one returned. So the pipeline held at
 * most one opinion about how big a pixel is, could not tell a good reading from a bad one, and
 * had no way to notice two sources disagreeing by a factor of six. That is precisely how a
 * shoulder-derived scale six times too small reached an athlete's screen: nothing in the system
 * had a second opinion to check it against.
 *
 * Every source is computed now and they are compared. Where two or more agree, their mean is the
 * answer and it is marked corroborated -- two independent measurements landing in the same place
 * is real evidence, and it is the strongest signal this pipeline can produce. Where they
 * disagree, the most trustworthy single source still answers, the others are reported as
 * outliers with how far off they were, and the result is explicitly NOT corroborated so
 * everything downstream can say so rather than presenting a lone guess as a measurement.
 *
 * Order of trust when nothing agrees: a plate is an object of known size and does not care about
 * the camera; height is measured on the athlete but along their whole body; shoulder breadth is
 * the loosest, since biacromial-to-height genuinely varies by build.
 */
/** How far a candidate scale may put the athlete from their real height before it is treated as
 *  measuring something other than what it thinks it is. Generous on purpose: the body span the
 *  pose can see is a shoulder-to-ankle or nose-to-ankle reach, not a stature, and it shortens
 *  legitimately with posture. What it is here to catch is not a 20% error, it is the factor of
 *  four that says a detector locked onto the rack instead of the bar. */
const IMPLAUSIBLE_BODY_HEIGHT_LOW = 0.55;
const IMPLAUSIBLE_BODY_HEIGHT_HIGH = 1.8;

/**
 * THE ONE NUMBER WE ACTUALLY KNOW IS HOW TALL THE ATHLETE IS.
 *
 * Two takes, two different sources wrong, and a fixed trust order got one right and one wrong.
 * On a bench filmed from the side the shoulders sit one behind the other, their separation
 * collapses, and the shoulder scale came out 4.2x off -- the plate was right and preferring it
 * saved the take. On a back squat the plate detector measured 512px for something that is 45cm,
 * which at the body's own scale would be about 2 metres, so the plate was wrong and preferring
 * it cost the take. Rank cannot tell those apart, because rank does not look at the footage.
 *
 * This does. Every candidate scale implies a height for the athlete in frame: the body span the
 * pose measured, times that scale. We know their real height. A scale that says a 5'10" athlete
 * is 16 inches tall is not a scale, whatever produced it, and it is dropped before anything is
 * averaged or ranked.
 *
 * Left alone entirely when the pose gives no usable span -- a bench where calibration failed on
 * 97% of frames has nothing to check against, and refusing on no evidence would throw away the
 * only good source that take had.
 */
export function rejectImplausibleScales(
  estimates: ScaleEstimate[],
  bodySpanUnits: number | null,
  heightIn: number | null | undefined,
  // THE HANDS ON THE BAR, AS A SECOND YARDSTICK. The body-height check above needs the body's
  // length in frame, which a lying athlete never gives (a bench from the foot of the bench
  // resolved it on 0 of 914 frames), so on exactly the takes with the most rulers in play it
  // checks nothing. The grip is measured on essentially every frame of a barbell lift: a
  // candidate that puts two hands on a bar closer together than a fist or further apart than an
  // outstretched adult is measuring something else. Generous on purpose -- this catches a scale
  // wrong by a factor, not one wrong by a tenth.
  gripSpanUnits: number | null = null,
): {
  kept: ScaleEstimate[];
  rejected: ImplausibleScaleRejection[];
  /** A YARDSTICK THAT CONVICTS MOST OF THE WITNESSES IS THE THING ON TRIAL. Set when a yardstick
   *  would have rejected a strict majority of the candidates and so stood down instead; what it
   *  would have thrown out is listed, because an abstention nobody can see is the same kind of
   *  invisible as a wrong rejection. */
  abstained: ScaleYardstickAbstention[];
} {
  const trueHeightM = heightIn && heightIn > 0 ? heightIn * 0.0254 : null;
  const checkHeight = !!bodySpanUnits && trueHeightM != null;
  const checkGrip = !!gripSpanUnits && gripSpanUnits > 0;
  if (!checkHeight && !checkGrip) return { kept: estimates, rejected: [], abstained: [] };
  const verdicts = estimates.map((e) => {
    const impliedM = checkHeight ? bodySpanUnits! * e.scale : null;
    const heightRatio = impliedM != null && trueHeightM != null ? impliedM / trueHeightM : null;
    const impliedGripM = checkGrip ? gripSpanUnits! * e.scale : null;
    const badHeight =
      heightRatio != null && (heightRatio < IMPLAUSIBLE_BODY_HEIGHT_LOW || heightRatio > IMPLAUSIBLE_BODY_HEIGHT_HIGH);
    const badGrip =
      impliedGripM != null && (impliedGripM < IMPLAUSIBLE_GRIP_LOW_M || impliedGripM > IMPLAUSIBLE_GRIP_HIGH_M);
    const record: ImplausibleScaleRejection = {
      source: e.source,
      impliedHeightIn: impliedM != null ? Math.round((impliedM / 0.0254) * 10) / 10 : 0,
      ...(impliedGripM != null ? { impliedGripIn: Math.round((impliedGripM / 0.0254) * 10) / 10 } : {}),
    };
    return { e, badHeight, badGrip, record };
  });

  // A YARDSTICK ABSTAINS WHEN IT WOULD CONVICT A STRICT MAJORITY. The Pendlay row beside OVR,
  // 2026-10-30 set 2: the grip read 52.7 units on a take whose shoulder span was 70 (a grip
  // NARROWER than the shoulders, the only such ratio on any take in the corpus -- 280 of 579 bar
  // points were a lone hand carried), so the grip yardstick said the 3D bone implied a 7.5in grip
  // and the depth ruler a 4in one and threw both out. The one ruler it kept, the shoulder span,
  // was 53% high and took the whole scale. Two independent rulers agreeing with the sensor to
  // within 3% and one yardstick disagreeing with both is evidence about the yardstick: a grip is
  // ONE measurement, the rulers it is judging are several, and when most of them fail it the
  // likelier reading is that the hands were not where the tracker put them. The clause below this
  // one already said so for the unanimous case ("the body span is the thing that is wrong, not
  // all three scales at once"); a majority is the same argument with one dissenter. A lone
  // outlier -- the 10-01 squat's plate at 1 of 5, the 09-29 bench's 3D ruler at 1 of 2 -- is still
  // rejected exactly as before, because there the rulers outvote the candidate, not the yardstick.
  // A RULE about a mechanism, shared by every lift (Rule #3: it appoints nobody and removes
  // nothing; Rule #1: it only ever ADMITS a candidate). It never fires on fewer than three
  // candidates with a lone dissenter, because 1 of 2 is not a majority.
  const abstained: ScaleYardstickAbstention[] = [];
  const majority = (n: number) => n * 2 > estimates.length;
  const heightAbstains = checkHeight && majority(verdicts.filter((v) => v.badHeight).length);
  const gripAbstains = checkGrip && majority(verdicts.filter((v) => v.badGrip).length);
  if (heightAbstains) {
    abstained.push({ yardstick: "height", wouldHaveRejected: verdicts.filter((v) => v.badHeight).map((v) => v.record) });
  }
  if (gripAbstains) {
    abstained.push({ yardstick: "grip", wouldHaveRejected: verdicts.filter((v) => v.badGrip).map((v) => v.record) });
  }

  const kept: ScaleEstimate[] = [];
  const rejected: ImplausibleScaleRejection[] = [];
  for (const v of verdicts) {
    const badHeight = v.badHeight && !heightAbstains;
    const badGrip = v.badGrip && !gripAbstains;
    if (badHeight || badGrip) rejected.push(v.record);
    else kept.push(v.e);
  }
  // Never reject everything. If no candidate survives, the body span is the thing that is wrong,
  // not all three scales at once, and a take with a questionable number beats a take with none.
  // (Unreachable since the majority clause above, which covers the unanimous case too; kept as
  // the floor it always was.)
  return kept.length > 0 ? { kept, rejected, abstained } : { kept: estimates, rejected: [], abstained };
}

export type ImplausibleScaleRejection = { source: string; impliedHeightIn: number; impliedGripIn?: number };
export type ScaleYardstickAbstention = {
  yardstick: "height" | "grip";
  wouldHaveRejected: ImplausibleScaleRejection[];
};

/** Wrist-to-wrist on a bar, metres. A close-grip bench sits near 0.35m and a wide one near 0.9m;
 *  the bounds are outside anything a person does with two hands on one bar so that only a scale
 *  wrong by a factor trips them. */
export const IMPLAUSIBLE_GRIP_LOW_M = 0.2;
export const IMPLAUSIBLE_GRIP_HIGH_M = 1.4;

// A BUMPER PLATE AGAINST THE HANDS HOLDING THE BAR IT IS ON.
//
// A plate is 45cm. A bench grip runs roughly 35cm at its closest to 95cm at its widest, so a real
// plate measures somewhere between about a quarter and two and a half times the hand span,
// generously bounded. Anything outside that is not a plate, whatever the detector called it.
//
// This matters because the guard that has been catching bad plate reads all week --
// rejectImplausibleScales, which asks how tall the athlete would have to be -- needs the body to
// have been measured, and returns everything untouched when it has not. So it switches itself off
// in exactly the case where the plate is the ONLY source and nothing else can contradict it.
// That is what happened on a bench press filmed with the ankles out of shot: calibration failed on
// 89% of frames, the plate read 497px unchallenged, and every number downstream came out at the
// wrong scale.
//
// The wrists need no calibration and were tracked on every frame of that take.
// WHY THESE NUMBERS, RATHER THAN THE FACTOR-OF-TEN WINDOW THEY REPLACE.
//
// The ratio of a plate's apparent size to the grip's apparent width is DEPTH-INDEPENDENT when
// both are on the same bar: move the camera and both shrink together. That is what makes it a
// usable check at all, and it also means the honest window is much narrower than the old
// 0.25-2.5, which was picked as "wide enough not to fire by accident" rather than derived.
//
// A bumper plate is 0.45m. Grip widths run from about 0.40m (close grip) to 0.81m (a wide
// competition bench grip), so a correct read lands between 0.45/0.81 = 0.56 and 0.45/0.40 = 1.13.
// Perspective only pushes it upward: a bar angled to the lens foreshortens the grip line while
// leaving the plate's larger axis alone, and at 45 degrees off square that is about 1.6.
//
// 0.45 to 2.0 keeps roughly a 25% margin below the narrowest real read and a 25% margin above the
// most foreshortened one. The old low bound was the expensive half: a plate on a rack at twice the
// athlete's distance reads about half the pixels, lands near 0.4, and passed comfortably -- and a
// plate measured at half its true size doubles the metres-per-pixel scale, which is precisely the
// inflation that turns settling wobble into reps.
//
// Derived from geometry, not from footage, which is the same caveat every constant in this
// pipeline carries. The difference now is that the object-lock telemetry records the distances
// and rejections this produces, so the next revision can be made from takes instead of from
// reasoning. Do not widen these back without that data -- widening is what made the check
// decorative the first time.
/** LiDAR is checked against the body only when two or more other rulers read the take. */
const MIN_RULERS_TO_CHECK_LIDAR = 2;
const HUNDREDTHS_PER_UNIT = 100;

/** The widest a barbell grip gets, in metres -- a wide competition bench grip.
 *
 *  The same 0.81 the plate-to-grip window above is derived from, named so the shoulder ruler
 *  can divide by it rather than restating it. See WIDEST_PLAUSIBLE_GRIP_TO_BIACROMIAL. */
export const WIDEST_BARBELL_GRIP_M = 0.81;

export const PLATE_TO_GRIP_RATIO_LOW = 0.45;
const PLATE_TO_GRIP_RATIO_HIGH = 2.0;

export function plateReadIsPlausibleAgainstGrip(
  platePixelSize: number,
  gripWidthPx: number | null,
): boolean {
  if (!gripWidthPx || gripWidthPx <= 0 || !(platePixelSize > 0)) return true;
  const ratio = platePixelSize / gripWidthPx;
  return ratio >= PLATE_TO_GRIP_RATIO_LOW && ratio <= PLATE_TO_GRIP_RATIO_HIGH;
}

export function reconcileScaleEstimates(
  estimates: ScaleEstimate[],
  /** THIS LIFT'S CEILING ON THE AGREEMENT WINDOW, defaulted so every existing caller -- the
   *  replay harness, the fixtures, the trackers that have not been plumbed yet -- is unchanged.
   *  Separated 2026-10-20 because it is DERIVED from BIACROMIAL_TOLERANCE_FRACTION, so leaving
   *  it shared while that became per-lift would have broken the link between a ruler's floor and
   *  the ceiling meant to mirror it. It can only ever make the agreement test stricter. */
  maxAgreementTolerance: number = MAX_SCALE_AGREEMENT_TOLERANCE,
  /** THIS LIFT'S LINE FOR LETTING LIDAR GO WHEN THE OTHER RULERS OUTVOTE IT (2026-12-28). 0 is
   *  off, which is every lift but the two that earned it. When two or more independent rulers
   *  agree with each other and LiDAR sits further than this fraction from their blend, overwatch
   *  unlocks LiDAR on that take: the others decide it and LiDAR is recorded as the outlier
   *  (`lidarSteppedOut`, `scaleIfLidarLed`). The old unlock needed NO ruler inside LiDAR's 40%
   *  agreement window, so on 2026-12-28 a LiDAR read 20 to 30% from five rulers that agreed with
   *  each other still led every squat. Per lift on purpose: on the single-arm row LiDAR is the
   *  better ruler and the same line at 0.2 takes its 33 LiDAR sets from 8.0% to 11.4%. */
  lidarOutvotedBeyond: number = 0,
  /** THIS LIFT'S CHECK OF LIDAR AGAINST THE BODY (2026-12-29), for a lift whose body rulers are too
   *  loose or too biased to outvote LiDAR by agreeing with each other. `expectedOverBody` is what
   *  LiDAR's reading over the other rulers' blend has been on this lift's takes (the row's body
   *  rulers read short by a steady amount; that amount is this number). When LiDAR's ratio on this
   *  take sits further than `beyond` from it, LiDAR steps out and the take reads at the other
   *  rulers' blend moved by the expected ratio. Null is off. Needs two or more other rulers. */
  lidarBodyCheck: { expectedOverBody: number; beyond: number } | null = null,
): ScaleVerdict {
  const usable = estimates.filter((e) => Number.isFinite(e.scale) && e.scale > 0);
  if (usable.length === 0) {
    return { scale: null, agreedSources: [], outliers: [], corroborated: false, weights: [] };
  }

  const TRUST: Record<ScaleEstimate["source"], number> = {
    plate: 0,
    // A box jump's box: an object of known size, ranked as the plate always ranked it (it was
    // handed in under the plate's name until 2026-11-23).
    box: 0,
    // A grip the athlete MEASURED sits above height, and the ordering is the point of the
    // feature. Height is exact too, but a lying athlete's length points at the lens and a
    // standing one's needs their whole body in frame; a stated grip is a known distance between
    // two joints that are visible on essentially every frame of a barbell lift, at any framing.
    // It is the first ruler in this pipeline that is neither a population average nor dependent
    // on the camera being somewhere particular.
    grip_width: 1,
    // THE FOURTH CAMERA SYSTEM: LiDAR's floor height, turned into the athlete's distance from the
    // lens (lidar-floor-ruler.ts). A measured distance with no body proportion in it, ranked with
    // the measured grip. Since 2026-11-30 it is the MAIN ruler whenever it has a reading (see
    // LIDAR IS THE MAIN RULER below); this rank no longer decides anything for it.
    lidar: 1,
    // THE WRISTS' DISTANCE FROM THE LENS, TIMES THE LENS'S FIELD OF VIEW. No bone proportion
    // and no population fraction in it -- see depthRulerScale in body-3d-ruler.ts. Read 8% low
    // on both sensor-paired takes it has been held against, at two distances, which is the
    // shape of an instrument that can be zeroed (DEPTH_RULER_BIAS) rather than one that
    // wanders. Below a measured grip and a plate; above every ruler built on a proportion.
    depth: 2,
    // THE ATHLETE'S OWN BONES, IN METRES, ON THIS TAKE. Vision's 3D pose reports every joint
    // in metres; the client corrects a reference-scaled skeleton by the athlete's known height
    // and takes a depth-measured one as is (body-3d-ruler.ts). Below a measured grip because
    // the skeleton's scale is a model estimate; above the learned bone because it is measured
    // on THIS take rather than carried over, and above every population fraction because it is
    // this athlete's actual bone and does not care where the phone stood.
    body_3d: 3,
    // THE ATHLETE'S OWN BONE, LEARNED FROM AN EARLIER TAKE THAT HAD A REAL RULER.
    //
    // Below a measured grip because it is one step removed -- the grip was measured with a
    // tape, this was measured by a camera that had a tape-or-plate-grade ruler at the time. Above
    // height and shoulder breadth because it is THIS athlete's actual bone rather than a
    // population fraction of their stature, and because it needs no particular framing: a bench
    // filmed from the foot of the bench still shows a forearm.
    body_model: 4,
    height: 5,
    shoulder_width: 6,
  };
  const rank = (e: ScaleEstimate) => TRUST[e.source] + (e.demoted ? 100 : 0);

  // TWO READINGS FROM ONE SENSOR ARE ONE VOTE. Rule #3.
  //
  // The in-plane 3D ruler (body_3d) and the depth ruler (depth) are both read off Vision's 3D
  // body pose: one is a bone's length in that skeleton, the other the wrists' distance from the
  // lens in it. When the pose scales the skeleton wrong they go wrong TOGETHER, and until build
  // 578 they then counted as two independent witnesses agreeing against the 2D shoulder ruler.
  // Bench set 11 and the Pendlay row beside OVR, 2026-09-30: the pair agreed at 27% and 20%
  // low, outvoted the shoulder ruler, and the shoulder ruler was the one within a few percent
  // of the sensor both times. So the pair is collapsed into one witness before the vote (its
  // geometric mean, the wider of the two uncertainties), and both original sources are still
  // reported in agreedSources/outliers so the record shows what each read.
  // THE PAIR'S MEAN IS WEIGHTED BY WHAT EACH HALF STATES (2026-10-29). The geometric mean was
  // UNWEIGHTED, so a depth reading stated at 0.6 pulled exactly as hard as a bone stated at 0.2
  // -- the one place in this blend where a stated uncertainty bought nothing. On the Romanian
  // deadlift, where the depth ruler has read 8-44% HIGH on every one of five sensor-paired takes
  // while the in-plane bone sat at -1% on three of them, the plain mean was the whole error on
  // 10-19 (+12% and +16%, with body_3d at -1%). Inverse-variance weights in log space: with
  // equal uncertainties this IS the old geometric mean to the last digit, so every lift whose
  // record states 0.2 for both (all of them but the one with an override) is bit-identical, and
  // the ledger replay asserts that on every row. The collapsed witness states the TIGHTER of the
  // two uncertainties: the pair is one sensor, its scale follows the half that claims to know
  // better, and a vaguer second reading cannot make the first one vaguer than it was on its own
  // (the old max() made exactly that happen the moment the two differed, handing the vote to
  // whichever 2D ruler was left). With equal uncertainties min() and max() are the same number.
  const pose3d = usable.filter((e) => (e.source === "body_3d" || e.source === "depth") && !e.demoted);
  const collapsed: ScaleEstimate | null =
    pose3d.length === 2
      ? (() => {
          const w0 = 1 / (pose3d[0].uncertaintyFraction * pose3d[0].uncertaintyFraction);
          const w1 = 1 / (pose3d[1].uncertaintyFraction * pose3d[1].uncertaintyFraction);
          const scale =
            Number.isFinite(w0) && Number.isFinite(w1) && w0 + w1 > 0
              ? Math.exp((w0 * Math.log(pose3d[0].scale) + w1 * Math.log(pose3d[1].scale)) / (w0 + w1))
              : Math.sqrt(pose3d[0].scale * pose3d[1].scale);
          return {
            source: "body_3d" as const,
            scale,
            uncertaintyFraction: Math.min(pose3d[0].uncertaintyFraction, pose3d[1].uncertaintyFraction),
          };
        })()
      : null;
  let voters = collapsed ? [...usable.filter((e) => !pose3d.includes(e)), collapsed] : usable;
  const ranked = [...voters].sort((a, b) => rank(a) - rank(b));

  // The largest set that agrees with each other, preferring the one anchored on the most
  // trustworthy source when two clusters are the same size.
  let best: ScaleEstimate[] = [ranked[0]];
  let clusterAnchor: ScaleEstimate | null = ranked[0] ?? null;
  const pairwise: ScaleBlendTrace["pairwise"] = [];
  for (const anchor of ranked) {
    const cluster = ranked.filter((other) => {
      const tolerance = agreementTolerance(anchor, other, maxAgreementTolerance);
      const ratio = other.scale / anchor.scale;
      const agrees = scalesAgree(anchor, other, tolerance);
      if (anchor !== other) {
        pairwise.push({
          anchor: anchor.source,
          other: other.source,
          ratio: Math.round(ratio * 1000) / 1000,
          tolerance: Math.round(tolerance * 1000) / 1000,
          agrees,
        });
      }
      return agrees;
    });
    if (cluster.length > best.length) {
      best = cluster;
      clusterAnchor = anchor;
    }
  }

  // LIDAR IS THE MAIN RULER (Scott, 2026-11-30: "make lidar the main ruler with the other
  // cameras supplementing and adding to it"). It is the one ruler that MEASURES the distance to
  // the athlete; every other ruler infers a scale from the picture and has swung 30-90% between
  // takes of one lift. So when LiDAR has a reading it anchors the take: every other ruler that
  // agrees with it is averaged in by its own stated uncertainty (they supplement it and tighten
  // it), a ruler that disagrees is recorded as an outlier, and LiDAR never steps out. With no
  // LiDAR reading (no LiDAR on the phone, no scan, no feet seen) the blend below is exactly what
  // it was. Nothing is refused either way (Rule #1): `scaleWithoutLidar` records what the other
  // rulers read by themselves on the same take, so both can be held against the sensor.
  // This is Scott's own exception to "none leads" in Rule #3, for the one sensor that measures.
  //
  // OVERWATCH CAN LET LIDAR GO (Scott, same day: "the ai overwatch should be able to lock and
  // unlock a camera when its not sure of its accuracy"). LiDAR is unlocked on a take only on a
  // positive finding against it: NO other ruler agrees with it, AND two or more independent
  // rulers agree with each other somewhere else. Then the others decide that take, LiDAR is
  // recorded as the outlier with what it would have read (`scaleIfLidarLed`), and the take still
  // has its number. Rulers that merely disagree among themselves convict nothing: LiDAR stays
  // locked and leads.
  const lidarLead = ranked.find((e) => e.source === "lidar" && !e.demoted) ?? null;
  let scaleWithoutLidar: number | null = null;
  if (lidarLead) {
    const others = estimates.filter((e) => e.source !== "lidar");
    const withoutLidar = others.length > 0 ? reconcileScaleEstimates(others, maxAgreementTolerance) : null;
    scaleWithoutLidar = withoutLidar?.scale ?? null;
    const withLidar = ranked.filter(
      (other) => other === lidarLead || scalesAgree(lidarLead, other, agreementTolerance(lidarLead, other, maxAgreementTolerance)),
    );
    const outvoted =
      lidarOutvotedBeyond > 0 &&
      withoutLidar?.corroborated === true &&
      withoutLidar.scale != null &&
      Math.abs(lidarLead.scale / withoutLidar.scale - 1) > lidarOutvotedBeyond;
    const overBody = withoutLidar?.scale != null && withoutLidar.scale > 0 ? lidarLead.scale / withoutLidar.scale : null;
    const failsBodyCheck =
      lidarBodyCheck != null &&
      lidarBodyCheck.beyond > 0 &&
      lidarBodyCheck.expectedOverBody > 0 &&
      others.length >= MIN_RULERS_TO_CHECK_LIDAR &&
      overBody != null &&
      Math.abs(overBody / lidarBodyCheck.expectedOverBody - 1) > lidarBodyCheck.beyond;
    if (failsBodyCheck && lidarBodyCheck && withoutLidar?.scale != null) {
      return {
        ...withoutLidar,
        scale: withoutLidar.scale * lidarBodyCheck.expectedOverBody,
        outliers: [
          ...withoutLidar.outliers,
          { source: "lidar", scale: lidarLead.scale, ratioToChosen: Math.round((lidarLead.scale / (withoutLidar.scale * lidarBodyCheck.expectedOverBody)) * HUNDREDTHS_PER_UNIT) / HUNDREDTHS_PER_UNIT },
        ],
        blendTrace: withoutLidar.blendTrace
          ? {
              ...withoutLidar.blendTrace,
              inputs: [...withoutLidar.blendTrace.inputs, { source: "lidar", scale: lidarLead.scale, uncertaintyFraction: lidarLead.uncertaintyFraction }],
              lidarSteppedOut: true,
              lidarLed: false,
              scaleIfLidarLed: lidarLead.scale,
              lidarFailedBodyCheck: true,
              lidarOverBody: overBody ?? undefined,
              lidarOverBodyExpected: lidarBodyCheck.expectedOverBody,
            }
          : undefined,
      };
    }
    if ((withLidar.length === 1 || outvoted) && withoutLidar?.corroborated && withoutLidar.scale != null) {
      return {
        ...withoutLidar,
        outliers: [
          ...withoutLidar.outliers,
          { source: "lidar", scale: lidarLead.scale, ratioToChosen: Math.round((lidarLead.scale / withoutLidar.scale) * 100) / 100 },
        ],
        blendTrace: withoutLidar.blendTrace
          ? {
              ...withoutLidar.blendTrace,
              inputs: [
                ...withoutLidar.blendTrace.inputs,
                { source: "lidar", scale: lidarLead.scale, uncertaintyFraction: lidarLead.uncertaintyFraction },
              ],
              lidarSteppedOut: true,
              lidarLed: false,
              scaleIfLidarLed: lidarLead.scale,
              ...(outvoted && withLidar.length > 1 ? { lidarOutvoted: true } : {}),
            }
          : undefined,
      };
    }
    best = withLidar;
    clusterAnchor = lidarLead;
  }

  // THE TWO BODY RULERS ARE AVERAGED WHEN THEY ARE ALL THE TAKE HAS, WHETHER OR NOT THEY AGREE.
  //
  // Fitted on three OVR-paired back squats, 2026-09-28. Height alone read 6%, 13% and 19% low;
  // shoulder breadth alone read 6% to 17% high; the mean of the two landed within 5% on all
  // three. The old rule only averaged them inside a tolerance, so on two of the three it kept
  // height alone -- the worse answer each time. Neither ruler is anchored (both are population
  // fractions of a body), and two biased guesses pulling opposite ways is exactly the case an
  // average helps. Never applied when a real ruler (plate, measured grip, learned bone) is in
  // the room: those win the cluster as before. Reported as `blended`, not as corroboration.
  //
  // EXTENDED 2026-09-29 TO EVERY RULER BUILT ON THE BODY, not just the pair. Set 6 on build
  // 572: the in-plane 3D ruler alone won at 26% low while the shoulder ruler beside it was
  // exact, because the two sat outside each other's tolerance and rank decided. Set 5 the day
  // before had them the other way round, and their average was within 5%. Two body rulers that
  // disagree are two guesses that pull opposite ways more often than not; with nothing anchored
  // in the room the average is the better answer, exactly as it was for height and shoulders.
  const BODY_RULERS: ScaleEstimate["source"][] = ["height", "shoulder_width", "body_3d", "depth"];

  // A PLATE NOBODY AGREES WITH IS NOT A PLATE. Rule #3: no witness leads by rule.
  //
  // The plate ranks first because a disc of known size is the best ruler there is WHEN IT IS
  // A DISC. In every sensor-paired take where the detector offered one (squat set 2 on
  // 2026-10-01, the push press and the Pendlay row on 2026-10-02) it was the athlete's torso or
  // a rack, read at a third of the true scale, and because rank decides between singleton
  // clusters it was the whole answer each time two body rulers stood against it. So a plate
  // that corroborates with nothing, when at least two other rulers are in the room, steps out
  // of the vote and is reported as the outlier it is. A plate that agrees with anything keeps
  // its rank; a plate that is the only other ruler keeps it too (one against one is a tie
  // rank is allowed to break).
  // THE COLLAPSE TURNED THIS GUARD OFF ON THE TAKE IT WAS WRITTEN FOR. Fixed 2026-10-09.
  //
  // The condition was `voters.length >= 3`, counted AFTER the 3D-pose collapse above folds
  // body_3d and depth into one witness. So a take whose rulers are exactly {plate, body_3d,
  // depth} -- the commonest shape there is -- arrives here with TWO voters, the guard does not
  // fire, and a plate that agrees with nothing takes the whole scale.
  //
  // Pendlay Row set 2, 2026-10-09, measured against the OVR: plate 0.00139 at 100% of the
  // weight, body_3d 0.00342 and depth 0.00353 at 0%. Truth was 0.00352. The two body readings
  // were -2.7% and +0.4%; the plate was -60.5%, and the set reported 22.3 cm against a real
  // 56.4. Set 1 of the same lift, minutes earlier, had no plate at all and read +23.1%, which
  // is how one lift came to disagree with itself by 3.21x while the sensor's own two sets
  // differed by 1.03x.
  //
  // The collapse exists to stop a CORRELATED PAIR out-voting a third witness on agreement, and
  // that is right. Reusing its output to count CORROBORATION is a different question and gives
  // the wrong answer: two readings that agree with each other to 3% and both disagree with the
  // plate by 2.5x are not "one against one, a tie rank may break". So the count is taken on the
  // independent non-plate READINGS, before the collapse. One non-plate ruler still leaves the
  // plate its rank, which is the tie the original comment meant to protect.
  // THE LIDAR READING IS HELD TO THE SAME RULE (2026-11-24): a single instrument stated tight
  // enough to out-weigh every body ruler, so a lone LiDAR read that nothing corroborates steps
  // out exactly as a lone plate does, and the step-out is reported the same way.
  // Not asked when LiDAR leads: it anchors the take and a plate is one more ruler beside it.
  const singleWitness = !lidarLead && best.length === 1 && isSingleWitnessRuler(best[0].source) ? best[0].source : null;
  // A plate steps out with every known-size object (they are one class); LiDAR steps out alone.
  const stepsOutWithIt = (e: ScaleEstimate) =>
    singleWitness === "lidar" ? e.source === "lidar" : isKnownSizeObjectRuler(e.source);
  const nonPlateReadings = usable.filter((e) => !stepsOutWithIt(e)).length;
  let plateSteppedOut = false;
  let lidarSteppedOut = false;
  if (singleWitness != null && nonPlateReadings >= 2) {
    const withoutPlate = voters.filter((e) => !stepsOutWithIt(e));
    const rerankedWithoutPlate = [...withoutPlate].sort((a, b) => rank(a) - rank(b));
    let bestWithoutPlate: ScaleEstimate[] = [rerankedWithoutPlate[0]];
    for (const anchor of rerankedWithoutPlate) {
      const cluster = rerankedWithoutPlate.filter((other) => {
        const tolerance = agreementTolerance(anchor, other, maxAgreementTolerance);
        return scalesAgree(anchor, other, tolerance);
      });
      if (cluster.length > bestWithoutPlate.length) bestWithoutPlate = cluster;
    }
    best = bestWithoutPlate;
    voters = withoutPlate;
    if (singleWitness === "lidar") lidarSteppedOut = true;
    else plateSteppedOut = true;
  }

  const onlyBodyRulers = voters.every((e) => BODY_RULERS.includes(e.source));
  const bodyRulerCount = voters.filter((e) => BODY_RULERS.includes(e.source)).length;
  let blended = false;
  if (onlyBodyRulers && bodyRulerCount >= 2 && best.length === 1) {
    best = voters.filter((e) => BODY_RULERS.includes(e.source));
    blended = true;
  }

  // WEIGHTED BY WHAT EACH RULER HAS BEEN SHOWN TO BE WORTH, not a plain mean. Inverse-variance:
  // a ruler that has wandered 25% across the sensor-paired benches carries a tenth of the weight
  // of one that has held to 8%. The uncertainties are the evidence (see each source's constant:
  // BIACROMIAL_TOLERANCE_FRACTION, BODY_3D_CORRECTED_UNCERTAINTY, DEPTH_RULER_UNCERTAINTY), so
  // no ruler is appointed by name and the weights move when the evidence does. A plain mean of
  // set 11's rulers was 13% low; this is 5%.
  const weightOf = (e: ScaleEstimate) => 1 / Math.max(0.01, e.uncertaintyFraction) ** 2;
  const scale = best.reduce((sum, e) => sum + e.scale * weightOf(e), 0) / best.reduce((sum, e) => sum + weightOf(e), 0);
  // The collapsed 3D-pose witness stands for both of its sources in the record.
  const agreedSources = best.flatMap((e) => (e === collapsed ? pose3d.map((p) => p.source) : [e.source]));
  const outliers = usable
    .filter((e) => !agreedSources.includes(e.source))
    .map((e) => ({
      source: e.source,
      scale: e.scale,
      ratioToChosen: Math.round((e.scale / scale) * 100) / 100,
    }));

  const totalWeight = best.reduce((sum, e) => sum + weightOf(e), 0);
  const weights = best.map((e) => ({
    source: e.source,
    weightPct: Math.round((weightOf(e) / totalWeight) * 1000) / 10,
  }));
  // THE TRACE IS A RECORDING AND GATES NOTHING (Rule #1). It is built from state the blend has
  // already finished using; no branch above reads it, nothing below can refuse on it, and the
  // number returned is identical with it removed. `the-blend-shows-its-work.test.ts` pins that.
  const round = (v: number) => Math.round(v * 1e8) / 1e8;
  const blendTrace: ScaleBlendTrace = {
    inputs: estimates.map((e) => ({
      source: e.source,
      scale: round(e.scale),
      uncertaintyFraction: e.uncertaintyFraction,
      ...(e.demoted ? { demoted: true } : {}),
    })),
    toleranceMultiple: SCALE_AGREEMENT_MULTIPLE,
    collapsedPose3d: collapsed
      ? {
          from: pose3d.map((p) => p.source),
          scale: round(collapsed.scale),
          uncertaintyFraction: collapsed.uncertaintyFraction,
          // High over low, so the figure reads the same whichever order `usable` held them in.
          disagreement: round(
            Math.max(...pose3d.map((p) => p.scale)) / Math.min(...pose3d.map((p) => p.scale)) - 1,
          ),
          higher: pose3d.reduce((a, b) => (b.scale > a.scale ? b : a)).source,
        }
      : null,
    voters: voters.map((e) => ({
      source: e.source,
      scale: round(e.scale),
      uncertaintyFraction: e.uncertaintyFraction,
    })),
    clusterAnchor: clusterAnchor?.source ?? null,
    cluster: best.map((e) => e.source),
    pairwise,
    blended,
    plateSteppedOut,
    lidarSteppedOut,
    ...(lidarLead
      ? {
          lidarLed: true,
          scaleWithoutLidar: scaleWithoutLidar != null ? round(scaleWithoutLidar) : null,
          joinedLidar: agreedSources.filter((source) => source !== "lidar"),
        }
      : {}),
  };
  return {
    scale,
    agreedSources,
    outliers,
    corroborated: best.length > 1 && !blended,
    blended,
    weights,
    blendTrace,
  };
}

export type ShoulderScaleReading = {
  scale: number | null;
  uncertaintyFraction: number;
  // What was actually measured, reported whether or not the scale was accepted.
  //
  // The first version of this returned a bare scale or null, and its first real take produced a
  // scale about six times too small on a bench filmed from roughly 45 degrees. Nothing in the
  // output said what it had measured, so the only way to reason about it was to infer backwards
  // from a range of motion -- which is guessing dressed up as analysis. Every input to the
  // decision is now reported, so the next take answers the question instead of prompting another
  // round of inference.
  framesUsed: number;
  framesRejectedForAngle: number;
  medianSpanUnits: number | null;
  /** HOW MUCH THIS RULER DISAGREED WITH ITSELF ACROSS THE TAKE, as MAD over the median.
   *
   *  The paragraph on shoulderWidthScaleFromFrames records two bench sets measuring the same
   *  shoulders 31% apart and concludes "a ruler that disagrees with itself by a third between two
   *  sets is not a ruler" -- and then nothing in the export ever carried that spread, so it could
   *  only ever be noticed by comparing takes by hand afterwards. On 2026-10-06 the uncertainty
   *  refit was done exactly that way, across nine takes in a spreadsheet. With this on the take,
   *  the ruler states its own reliability on the one capture, every capture. */
  spanSpreadFraction: number | null;
  rejectedBecause:
    | "no_height"
    | "too_few_frames"
    | "implausible_span"
    | "foreshortened_by_posture"
    | null;
};

/**
 * Real-world scale from the athlete's shoulder breadth, for a body whose length the camera
 * cannot see. Metres per pixel-space unit, with the honest uncertainty of the estimate.
 *
 * Returns a reading whose `scale` is null when it will not commit -- the shoulders are not
 * reliably visible, are angled enough that their apparent width is foreshortened by an unknown
 * amount, or imply a span no human has. A bad scale is worse than none.
 */
/** THE ONE DISTANCE THE ATHLETE CAN JUST TELL US.
 *
 * Every other ruler here is inferred. The plate is a known object but the detector has to find
 * one. Height is exact but needs a body the camera can see end to end, which a bench press
 * filmed from the foot of the bench never provides. Shoulder breadth needs no framing at all
 * and is a POPULATION AVERAGE -- biacromial-to-height varies by build, so it carries a tenth of
 * error before anything goes wrong, and on one athlete across five stored takes it implied
 * shoulders anywhere from 34cm to 47cm.
 *
 * A grip width is none of those. It is a fixed distance between two joints that are visible on
 * essentially every frame of a barbell lift, at any camera position, and the athlete can put a
 * tape measure across it in ten seconds. shoulderWidthScaleFromFrames' own comment says the
 * shoulder ruler "stays until the plate can carry the measurement" -- this is the other thing
 * that can carry it, and it needs no detector to cooperate.
 *
 * THE MAXIMUM SPAN, NOT THE MEDIAN, AND THAT IS THE WHOLE TRICK.
 *
 * A grip does not change during a set, so every honest reading of it is the same number. What
 * varies is how much of it the camera can see: a bar angled to the lens foreshortens, and
 * foreshortening can only ever make a segment look SHORTER than it is. So across several
 * hundred frames the largest reading is the one closest to square-on, and it is the true span.
 * A median would sit in the middle of the foreshortened readings and report a grip narrower
 * than the athlete's, which inflates metres-per-pixel and every distance downstream.
 *
 * This is the same reasoning movementAxisFromGrip already applies with its own `widest`, and it
 * is why this ruler does not need the athlete to film from anywhere in particular -- which is
 * rule #1's whole point.
 *
 * A high percentile rather than the literal maximum: one frame where a wrist landmark flew off
 * the athlete would otherwise set the ruler for the entire set.
 */
const GRIP_SPAN_PERCENTILE = 0.95;

/** Measurement error on a tape across two hands, plus the fact that the athlete's wrists are
 *  not exactly where they put the tape. Far below the shoulder ruler's tenth, and that gap is
 *  the reason to prefer it. */
const GRIP_WIDTH_TOLERANCE_FRACTION = 0.04;

/** Enough frames that the 95th percentile is describing the set rather than a handful of reads. */
const MIN_GRIP_SPAN_SAMPLES = 20;

export function gripWidthScaleFromFrames(
  frames: { worldLandmarks: Landmark[] }[],
  gripWidthIn: number | null | undefined,
): ScaleEstimate | null {
  if (!gripWidthIn || gripWidthIn <= 0) return null;
  const spans: number[] = [];
  for (const f of frames) {
    const l = f.worldLandmarks[POSE_LANDMARKS.LEFT_WRIST];
    const r = f.worldLandmarks[POSE_LANDMARKS.RIGHT_WRIST];
    if (!visible(l) || !visible(r)) continue;
    // Across the image plane only. Vision's z is the least trustworthy axis it produces, and
    // including it would add depth noise to a measurement whose entire virtue is that it does
    // not depend on depth.
    const span = Math.hypot(l.x - r.x, l.y - r.y);
    if (span > 0) spans.push(span);
  }
  if (spans.length < MIN_GRIP_SPAN_SAMPLES) return null;
  spans.sort((a, b) => a - b);
  const trueSpanUnits = spans[Math.min(spans.length - 1, Math.floor(spans.length * GRIP_SPAN_PERCENTILE))];
  if (!(trueSpanUnits > 0)) return null;
  return {
    source: "grip_width",
    scale: (gripWidthIn * 0.0254) / trueSpanUnits,
    uncertaintyFraction: GRIP_WIDTH_TOLERANCE_FRACTION,
  };
}

/** How much of the measured grip span lies ACROSS the body rather than along it, median over the
 *  frames that have both wrists and both hips; null when no frame does.
 *
 *  The grip span is the yardstick EVERY object gate is measured against (see the arbiter and
 *  plateReadIsPlausibleAgainstGrip), and on a supine athlete filmed from the side both wrists are
 *  stacked down the lens, so the span that remains runs ALONG the body and is not a grip at all.
 *  A gate judging with that yardstick will call any plate too large -- which is what the bench of
 *  build 632 did, to a plate detected on 18 frames at 0.88-1.00 confidence.
 *
 *  Near 1 is an intact yardstick. It MEASURES AND GATES NOTHING; it is recorded so a refusal can
 *  be scored against the sensor, which three sessions of plateRejectedReasons could not be. */
export function gripAcrossBodyFractionFromFrames(
  frames: { worldLandmarks: Landmark[] }[],
): number | null {
  const vals: number[] = [];
  for (const f of frames) {
    const lm = f.worldLandmarks;
    const lw = lm[POSE_LANDMARKS.LEFT_WRIST];
    const rw = lm[POSE_LANDMARKS.RIGHT_WRIST];
    const ls = lm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rs = lm[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lh = lm[POSE_LANDMARKS.LEFT_HIP];
    const rh = lm[POSE_LANDMARKS.RIGHT_HIP];
    if (!visible(lw) || !visible(rw) || !visible(ls) || !visible(rs) || !visible(lh) || !visible(rh)) {
      continue;
    }
    const dx = lw.x - rw.x;
    const dy = lw.y - rw.y;
    const full = Math.hypot(dx, dy);
    if (!(full > 0)) continue;
    const axisX = (ls.x + rs.x) / 2 - (lh.x + rh.x) / 2;
    const axisY = (ls.y + rs.y) / 2 - (lh.y + rh.y) / 2;
    const axisLen = Math.hypot(axisX, axisY);
    if (!(axisLen > 0)) continue;
    vals.push(Math.abs((dx * -axisY + dy * axisX) / axisLen) / full);
  }
  if (vals.length === 0) return null;
  vals.sort((a, b) => a - b);
  return Math.round(vals[Math.floor(vals.length / 2)] * 1000) / 1000;
}

export function shoulderWidthScaleFromFrames(
  frames: { worldLandmarks: Landmark[] }[],
  heightIn: number | null | undefined,
  // A LYING ATHLETE'S SHOULDERS POINT AT THE LENS, AND NOTHING IN THE FRAMES CAN SAY SO.
  //
  // The depth guard below leans on Vision's z, the least trustworthy axis it produces, and an
  // attempt to read the torso's orientation instead was worse than useless: these are WORLD
  // landmarks, which are body-centred, so a supine athlete's torso is "vertical" in them just
  // like a standing one's. It shipped in build 515 and refused nothing.
  //
  // What the frames cannot say, the exercise can. A bench press is filmed from the side with
  // the athlete supine, so the line between the shoulders runs down the camera's axis and the
  // apparent breadth is a foreshortened fraction of the real one. Two bench sets minutes apart
  // on 2026-09-22 measured that breadth at 88.0px and 115.3px -- a 31% spread on an athlete
  // whose shoulders had not changed -- and produced scales of 0.004981 and 0.003799 m/unit,
  // against 0.0035-0.0042 for the same phone's squats. A ruler that disagrees with itself by a
  // third between two sets is not a ruler.
  //
  // Refusing by POSTURE rather than by geometry is the honest shape: it is a fact about how the
  // lift is filmed, it is already known before a frame is read, and it cannot be defeated by
  // the landmark space the caller happens to pass.
  posture?: "standing" | "seated" | "lying" | "supported" | "hanging" | "bent_over",
  /* THIS LIFT'S NUMBER, not the pipeline's. Defaulted to the module constant so a caller that
   * passes nothing behaves exactly as it did -- the same arrangement robustPeakSpeed,
   * plausibleMean and rejectImplausibleAccelerationSpikes already use for their gates. See
   * maxShoulderSpanSpread in shared/camera-tunables-by-lift.ts for why a value fitted on one
   * Pendlay Row should not be deciding whether the shoulder ruler votes on a 40-yard dash. */
  maxSpanSpread: number = MAX_SHOULDER_SPAN_SPREAD,
  /* THE GRIP SPAN FROM THE SAME FRAMES, for the foreshortening floor below. Optional, and a
   * caller that passes nothing gets exactly the old behaviour. */
  gripWidthPx?: number | null,
  /* THIS LIFT'S FLOOR ON ITS OWN UNCERTAINTY, defaulted exactly like maxSpanSpread above.
   * Separated 2026-10-20: the 0.2 default was fitted on nine takes of bench, Pendlay row and
   * push press (2026-10-06) and on none of the three lifts being filmed against the sensor, and
   * replayed on the 2026-10-19 candidates it is worth +4.3% to the box jump at 0.1. */
  toleranceFraction: number = BIACROMIAL_TOLERANCE_FRACTION,
): ShoulderScaleReading {
  const empty: ShoulderScaleReading = {
    scale: null,
    uncertaintyFraction: toleranceFraction,
    framesUsed: 0,
    spanSpreadFraction: null,
    framesRejectedForAngle: 0,
    medianSpanUnits: null,
    rejectedBecause: null,
  };
  if (!heightIn || heightIn <= 0) return { ...empty, rejectedBecause: "no_height" };
  // WITHDRAWN 2026-09-22, THE SAME DAY IT SHIPPED, AND THE REASON IS NOT THAT IT WAS WRONG.
  //
  // Refusing here is defensible: a shoulder ruler read at an oblique angle measured the same
  // athlete's shoulders at 88.0px and 115.3px on two sets minutes apart. But the refusal landed
  // before anything replaced it, so the athlete filmed four bench sets across two builds and got
  // less than he had that morning -- the numbers were wrong before and absent after, and absent
  // is not an improvement when there is nothing else on offer. Scott, on the fourth one: "Dude
  // ..... again."
  //
  // So the shoulder ruler is back, with the accuracy caveat that was always attached to it, and
  // it stays until the plate can carry the measurement. When it can, this refusal comes back
  // with it -- in that order, not this one. Never ship the refusal before the replacement.
  //
  // (The posture argument itself stands and is written up in docs/camera-tracking-notes.md.)
  // posture IS read below, for the body-length yardstick only -- never to refuse a take.

  const widths: number[] = [];
  let framesRejectedForAngle = 0;
  for (const f of frames) {
    const l = f.worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
    const r = f.worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
    if (!visible(l) || !visible(r)) continue;
    const across = Math.hypot(l.x - r.x, l.y - r.y);
    const depth = Math.abs(l.z - r.z);
    if (!(across > 0)) continue;
    // Square to the lens: the two shoulders sit side by side in the image rather than one behind
    // the other. A body rotated toward the camera fails this and is skipped.
    if (depth > 0 && across / depth < MIN_SHOULDER_BROADSIDE_RATIO) {
      framesRejectedForAngle++;
      continue;
    }
    widths.push(across);
  }
  if (widths.length < MIN_CALIBRATION_SAMPLES) {
    return { ...empty, framesRejectedForAngle, rejectedBecause: "too_few_frames" };
  }
  widths.sort((a, b) => a - b);
  const medianSpanUnits = widths[Math.floor(widths.length / 2)];
  if (!(medianSpanUnits > 0)) {
    return { ...empty, framesRejectedForAngle, rejectedBecause: "too_few_frames" };
  }

  // Median absolute deviation over the median, not a range: one bad frame is exactly the outlier
  // this is meant to survive rather than be defined by. Same estimator repConsistency uses.
  const spanSpreadFraction = (() => {
    const devs = widths.map((w) => Math.abs(w - medianSpanUnits)).sort((a, b) => a - b);
    const mad = devs[Math.floor(devs.length / 2)];
    return Math.round((mad / medianSpanUnits) * 1000) / 1000;
  })();

  const realWidthM = heightIn * 0.0254 * BIACROMIAL_HEIGHT_FRACTION;
  const scale = realWidthM / medianSpanUnits;

  // A SPAN THAT IMPLIES AN IMPOSSIBLE BODY IS NOT A MEASUREMENT.
  //
  // The angle guard leans on Vision's z, which is the least trustworthy axis it produces, and it
  // let a 45-degree take through and returned a scale roughly six times too small. Whatever the
  // z estimate was doing there, the span itself was the thing that could have been checked and
  // was not.
  //
  // The rest of this pipeline works in the same units the body itself is measured in, so the
  // athlete's own height in those units is the yardstick: shoulder breadth near a quarter of it.
  // Landing outside a generous band around that means the two points are not the shoulders of a
  // body facing the camera -- one of them is behind the other, or the tracker has them somewhere
  // it should not. Refusing there costs a take its metres and keeps every rep count, tempo and
  // ratio, which is a far better trade than a number wrong by a factor of six.
  //
  // AND THE YARDSTICK ONLY MEANS SOMETHING ON AN UPRIGHT ATHLETE. Fitted 2026-10-06 from the
  // Pendlay Row filmed beside the OVR on build 632: the shoulder span read 68.5 units, implying
  // a stature of 297.6, against an impliedBodyLengthUnits of under 149 on an athlete FOLDED AT
  // THE HIP -- so the ratio cleared 2 and the ruler was refused. The refusal happened to be the
  // right answer (that take's span disagreed with ITSELF by 46.4%, and reinstating the ruler
  // takes the row from -15.3% to +17.5%) and it was reached for entirely the wrong reason: a
  // nose-to-ankle span shortens legitimately on a hinge, which is the Romanian deadlift bug of
  // 2026-10-05 in its second home. A guard that is right by accident cannot be tuned, and the
  // next hinge it refuses may be a good ruler.
  //
  // So the guard asks the body length only where a body length is a stature, and the span's own
  // self-disagreement -- spanSpreadFraction, measured every take, no posture assumption in it --
  // is what refuses a non-upright take. A ruler that moves by half its own length across one set
  // is not measuring shoulders whatever the posture is.
  const bodyLengthIsAStature =
    posture == null || posture === "standing" || posture === "seated" || posture === "supported";
  if (spanSpreadFraction > maxSpanSpread) {
    return {
      ...empty,
      framesUsed: widths.length,
      framesRejectedForAngle,
      medianSpanUnits,
      spanSpreadFraction,
      rejectedBecause: "implausible_span",
    };
  }
  const impliedHeightUnits = medianSpanUnits / BIACROMIAL_HEIGHT_FRACTION;
  const bodyUnits = bodyLengthIsAStature ? impliedBodyLengthUnits(frames) : null;
  if (bodyUnits != null) {
    const ratio = impliedHeightUnits / bodyUnits;
    if (ratio < 0.5 || ratio > 2) {
      return {
        ...empty,
        framesUsed: widths.length,
        framesRejectedForAngle,
        medianSpanUnits,
      spanSpreadFraction,
        rejectedBecause: "implausible_span",
      };
    }
  }

  // THE RULER STATES ITS OWN MEASURED CONFIDENCE, NEVER TIGHTER THAN THE FITTED FLOOR.
  //
  // BIACROMIAL_TOLERANCE_FRACTION is fitted ACROSS takes (0.2, from a 12.0% spread of implied
  // scale over nine of them). spanSpreadFraction is this take's disagreement WITH ITSELF, and
  // the two bench press takes of 2026-10-06 measured 6.3% on the standing press and 21.0% on
  // the bench -- the same athlete, the same ruler, a factor of three apart in noise and until
  // now identical in stated confidence. reconcileScaleEstimates weights inverse-variance, so a
  // ruler that cannot hold still was voting as though it could.
  //
  // The floor stays because a take can agree with itself and still be biased: six per cent of
  // self-agreement is not evidence that the shoulder ruler is twice as good as the height
  // ruler, and the cross-take fit is the only thing that can say what it is worth at its best.
  // So the spread can only ever LOOSEN this ruler, never tighten it.
  //
  // It moves nothing measurable today, and that is on purpose: the press's 6.3% is under the
  // floor, the bench's 21.0% changes its blend by 0.1cm, and the row is refused. What it buys
  // is that the next take's weight is attributable to a number the export carries.
  // AND A THIRD FLOOR: THE GRIP SAYS WHEN THE SHOULDER SPAN CANNOT BE RIGHT. Added 2026-10-09.
  //
  // This ruler is BIACROMIAL_HEIGHT_FRACTION x height divided by one measured span, and nothing
  // else -- on the six sensor-paired takes of 2026-10-09, scale x span came to 0.438 m every
  // time for a 75in athlete. So when that span reads small the scale reads large, in exact
  // proportion, and nothing inside this function can tell a small span from a near one.
  //
  // The grip can. Both are horizontal spans the body tracker measures in the same frames, so
  // their RATIO is a pure number, and anatomy bounds it: the widest barbell grip is about
  // 0.81 m (WIDEST_BARBELL_GRIP_M, the same figure the plate-to-grip window is derived from)
  // against a biacromial breadth of BIACROMIAL_HEIGHT_FRACTION x stature. For this athlete that
  // ceiling is 1.85, and a measured ratio above it is not a grip anyone can take -- it is a
  // shoulder span read too small. The excess is how much too small, at minimum.
  //
  //     ratio   shoulder ruler vs the OVR          ratio   vs the OVR
  //     1.47          +1.4%  (bench set 1)         2.16         +25.8%  (press set 2)
  //     1.74          +8.3%  (bench set 2)         2.91         +62.0%  (row set 1)
  //     2.06         +49.1%  (press set 1)         3.20         +69.2%  (row set 2)
  //
  // Five of the six order exactly, and the pair that inverts is the two presses. The two ROW
  // sets are the important ones: same lift, same grip, same session, ratio 2.91 then 3.20 and
  // error +62.0% then +69.2% -- which is the confound that stopped this being actionable on
  // 2026-10-09 morning, when all three takes were different lifts with genuinely different
  // grips, broken by a repeat of one lift.
  //
  // THE MECHANISM IS NOT SETTLED AND THE COMMENT SHOULD NOT PRETEND IT IS. Rotation about the
  // vertical axis foreshortens the grip and the shoulders TOGETHER, which would leave the ratio
  // invariant -- so plain turning does not explain this, and the likelier cause is the shoulder
  // landmarks collapsing toward the spine on a hinged or supine athlete, where the two sets with
  // ratios past 2.9 both sit. What IS established is that the ratio is measured from a signal
  // this ruler does not produce, that it tracks this ruler's error across six paired takes, and
  // that it is past anatomy on every take where the ruler is badly wrong.
  //
  // So it is carried as UNCERTAINTY, never as a correction: the blend is already inverse-variance
  // weighted and has only ever been handed a guessed 0.2, so a measured floor is the honest
  // version of a number that is currently invented. FLOORED like the spread above -- it can only
  // ever LOOSEN this ruler, never tighten it -- and `FITTED_OVERRIDES` stays empty because the
  // ceiling is DERIVED per athlete from two constants that already exist, not fitted to the
  // error column above.
  const biacromialM =
    heightIn != null && heightIn > 0 ? BIACROMIAL_HEIGHT_FRACTION * heightIn * 0.0254 : null;
  const gripToShoulderCeiling =
    biacromialM != null && biacromialM > 0 ? WIDEST_BARBELL_GRIP_M / biacromialM : null;
  const measuredGripToShoulder =
    gripWidthPx != null && gripWidthPx > 0 && medianSpanUnits > 0
      ? gripWidthPx / medianSpanUnits
      : null;
  const foreshorteningFloor =
    measuredGripToShoulder != null && gripToShoulderCeiling != null
      && measuredGripToShoulder > gripToShoulderCeiling
      ? measuredGripToShoulder / gripToShoulderCeiling - 1
      : 0;

  return {
    scale,
    uncertaintyFraction: Math.max(
      toleranceFraction,
      spanSpreadFraction,
      foreshorteningFloor,
    ),
    framesUsed: widths.length,
    framesRejectedForAngle,
    medianSpanUnits,
    spanSpreadFraction,
    rejectedBecause: null,
  };
}

/** The longest body segment the take can see, in the same units, as a cross-check on the
 *  shoulder span. Null when nothing usable was tracked -- then there is nothing to check
 *  against and the span stands on its own. */
export function impliedBodyLengthUnits(frames: { worldLandmarks: Landmark[] }[]): number | null {
  const spans: number[] = [];
  for (const f of frames) {
    const lShoulder = f.worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder = f.worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lAnkle = f.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnkle = f.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
    if (!visible(lShoulder) || !visible(rShoulder) || !visible(lAnkle) || !visible(rAnkle)) {
      continue;
    }
    const shoulderX = (lShoulder.x + rShoulder.x) / 2;
    const shoulderY = (lShoulder.y + rShoulder.y) / 2;
    const ankleX = (lAnkle.x + rAnkle.x) / 2;
    const ankleY = (lAnkle.y + rAnkle.y) / 2;
    const span = Math.hypot(shoulderX - ankleX, shoulderY - ankleY);
    if (span > 0) spans.push(span / SHOULDER_HEIGHT_FRACTION);
  }
  if (spans.length < MIN_CALIBRATION_SAMPLES) return null;
  spans.sort((a, b) => a - b);
  // The LARGEST readings, not the median: a body swinging toward and away from the lens is
  // foreshortened in most frames and true in its best ones, so the upper end is the honest
  // estimate of its real extent.
  return spans[Math.floor(spans.length * 0.9)];
}

// Same nose-to-ankle-span idea as computeImpliedStandingHeightM, but returns the RAW pixel-
// space span with no anthropometric NOSE_TO_CROWN_M add-on -- that 0.12m constant is
// real-meters-specific, and estimating its pixel-space equivalent would need a scale factor
// this function's own job is to produce, a circular dependency not worth introducing for a
// small, consistent underestimate of true standing height.
//
// Falls back to a shoulder-to-ankle span (scaled by SHOULDER_HEIGHT_FRACTION above) when nose
// isn't visible in any frame that has both ankles -- a phone mounted at a typical rack-facing
// distance/height clips the top of the frame (the head, especially mid-rep when it tips down or
// reaches overhead) far more often than it clips the feet, and requiring the exact nose-to-ankle
// reading meant an athlete had to consciously stand back and check themselves fully into frame
// before every single set for calibration to work at all. Shoulders are the most reliably
// visible landmark pair in an ordinary lifting frame (already relied on elsewhere for exactly
// this reason -- see implement-tracking.ts's own shoulderPixelsPerMeter), so this fallback
// succeeds in most of the cases the strict version used to reject outright.
// How much of a head-to-ankle segment's total length has to lie along the vertical axis
// before that segment's VERTICAL component can stand in for the athlete's standing height.
//
// This whole calibration reads one number off the frame -- the vertical drop from head (or
// shoulders) to ankles -- and calls it the athlete's height. That identity only holds while
// they are actually upright. Lying on a bench, head-to-ankle is a mostly HORIZONTAL span, and
// its vertical component is just the leftovers: bench incline, camera tilt, perspective. That
// leftover is still a positive number, so the bare `span > 0` test this used to do accepted
// it, divided a real 1.8m height by a fraction of the pixels it should have, and handed every
// downstream metric a scale several times too large.
//
// Confirmed against a real field report -- bench press, camera behind the head, athlete's
// height on file. Reported 154cm of range of motion against 39cm actually pressed (~4x), and
// the same 4x rode through into velocity, power, bar-path deviation and the "bar drifted 29.4
// in" form fault. It also doubled the rep count: BASE_MIN_REP_AMPLITUDE_CM (bar-tracking.ts)
// rejects reversals under 20cm as noise, and at 4x the athlete's ordinary 5cm of wobble clears
// that floor, so 9 real reps segmented into 18. Every one of those numbers was presented with
// no indication anything was wrong, because nothing checked.
//
// 0.75 sits well clear of both cases rather than splitting them: a standing athlete runs
// ~0.97-1.0 here (head directly above ankles), and supine runs near zero. Deep squats and
// hinges compress the ratio, but calibrateFromFrames takes a MEDIAN across every frame of the
// take, and the setup/lockout frames that bracket any barbell set are upright -- so this costs
// those lifts sample count, not calibration.
const MIN_UPRIGHT_VERTICAL_FRACTION = 0.75;

// True when the head-to-ankle segment is upright enough for its vertical component to mean
// what impliedStandingHeightPixels needs it to mean. Compares against the segment's own full
// 3D length rather than any absolute threshold, so it is independent of the athlete's real
// height, their distance from the camera, and the units of whatever pipeline produced these
// landmarks.
function uprightEnough(verticalSpan: number, head: Landmark, ankleY: number, ankleX: number, ankleZ: number): boolean {
  const dx = head.x - ankleX;
  const dy = head.y - ankleY;
  const dz = head.z - ankleZ;
  const totalLength = Math.hypot(dx, dy, dz);
  if (!(totalLength > 0)) return false;
  return verticalSpan / totalLength >= MIN_UPRIGHT_VERTICAL_FRACTION;
}

// Biacromial (shoulder-to-shoulder) breadth as a fraction of standing height.
//
// The attribution here used to say Drillis & Contini, which is wrong: their figure is ~0.259,
// and 0.245 sits above every measured population mean found since (NHANES ~0.226, ANSUR II
// ~0.237, a weightlifter sample ~0.238). It is a round number someone picked, not a sourced
// one. That is harmless for the ONLY thing it is used for below -- a loose rejection threshold,
// where being a few percent generous costs nothing -- but it would be a +3 to +8% systematic
// bias the moment anything treats it as a real scale constant. Do not promote it to one.
//
// Population variability is the deeper reason not to: biacromial breadth correlates with
// stature at only r ~ 0.42 in men, so knowing an athlete's height barely predicts their
// shoulder width. The residual is ~4.2% at one sigma, ~8.4% at two.
const SHOULDER_BREADTH_FRACTION = 0.245;

// The floor on impliedHeight / shoulderWidth before a frame is trusted to be showing a
// body at something like its true length.
//
// uprightEnough above is necessary but NOT sufficient, and on the 2D Vision path it is
// weaker than it looks: visionJointsToWorldLandmarks fills z with 0 (Vision's 2D request
// has no depth), so that check reduces to "which way does this body run across the IMAGE."
// It correctly rejects a supine athlete filmed from the side of the bench, whose body lies
// across the frame -- but a supine athlete filmed end-on, from the foot or the head of the
// bench, runs UP AND DOWN the frame just like a standing one. Direction alone waves that
// through, and it is the single most foreshortened view there is: the body points straight
// away from the lens, so head-to-ankle collapses to a fraction of its real length and the
// scale inflates by exactly that fraction.
//
// Shoulder width is the check that catches it, because it is roughly perpendicular to the
// body's long axis: rotating a body away from the camera about its left-right axis
// foreshortens head-to-ankle while leaving shoulder width alone. So the RATIO between them
// measures foreshortening directly, and it is free of everything that would otherwise have
// to be known -- the athlete's real height, their distance from the lens, the units of
// whatever pipeline produced the landmarks.
//
// 2.5 against an anatomical ~4.1 leaves generous room for real build variation, a shoulder
// width itself partly foreshortened, and ordinary perspective, while still sitting far
// above the ~1-2 an end-on supine frame produces. A standing athlete filmed from the side
// has overlapping shoulders and a tiny shoulder width, which only pushes this ratio up.
/* WHICH FRAMES DECIDE THE HEIGHT RULER. Shared by the ruler and by the posture diagnostic that
 * reports on it, so the diagnostic describes the frames the ruler really used rather than a
 * lookalike selection that can drift from it -- change one, change both, the same arrangement
 * the Swift arbiter port uses for its constants.
 *
 * The ruler takes the 10th-percentile SCALE, and scale is height over span, so this is the
 * athlete at their most EXTENDED: the longest few spans. Not the single longest, because one
 * stretched landmark would take it every time. See calibrateFromFrames for why the estimator is
 * a tail rather than a median at all (the error is one-sided -- a frame can only ever measure an
 * athlete shorter than they are, never taller).
 */
export const HEIGHT_RULER_EXTENSION_PERCENTILE = 0.1;

const MIN_HEIGHT_TO_SHOULDER_RATIO = 2.5;

/* WHAT THE FRAMES SAY ABOUT POSTURE, BESIDE WHAT THE EXERCISE NAME CLAIMS.
 *
 * Added 2026-10-06. Posture decides which rulers a take gets -- a `bent_over` or `seated` lift
 * drops the height ruler entirely (postureAllowsHeightCalibration) -- and it is currently
 * decided by the exercise's NAME alone, from a static table. Nothing has ever checked that
 * table against the body the camera actually saw.
 *
 * Two takes in two days say that is worth measuring. The Romanian Deadlift was mapped standing
 * and is a hinge, which cost it its height ruler being WRONGLY PRESENT (-7.0% of the sensor,
 * fixed 2026-10-05). And on 2026-10-06 a lift logged as "Barbell Shoulder Press" -- seated in
 * the library, so no height ruler -- was filmed beside an OVR that recorded it as a PUSH PRESS,
 * which is standing with leg drive. If that is what was performed, the take was denied a ruler
 * it should have had, which is the same bug in the other direction.
 *
 * THIS MEASURES AND RECORDS. It changes no scale and overrides no profile, because one
 * mislabelled take is not evidence enough to let the frames outvote the library, and a posture
 * that flips mid-pipeline would move every ruler under it. It exists so the NEXT pairing can
 * answer "was he actually standing?" from the export instead of from a screenshot -- the
 * standing rule that when a fix needs a number the export does not carry, the field lands in
 * the same change.
 *
 * Both numbers are RATIOS or angles, so neither needs a scale, which is the point: they are
 * readable on a take whose ruler is the thing in question.
 */
export type MeasuredPosture = {
  /** MEDIAN angle of the hip->shoulder vector from the image vertical, degrees. Read it as
   *  "the posture of the typical frame", which is NOT the same question as "is this a hinge" --
   *  see torsoFromVerticalP90Deg, and the correction note below. */
  torsoFromVerticalDeg: number | null;
  /** THE SAME ANGLE AT ITS EXTREME (90th percentile), which is what tells a hinge from a
   *  standing lift. An athlete doing Romanian deadlifts is UPRIGHT BETWEEN REPS and upright
   *  through the setup and the finish, so the median spends most of the take near zero however
   *  deep the hinge gets; the bottom of the rep is a minority of frames by construction. The
   *  2026-10-08 RDL measured 7.13 on this field's median over 436 frames, against a comment
   *  that promised "approaching 90 on a hinge" -- and the commit that added it claimed it would
   *  have caught the mislabelled RDL of 2026-10-05. On real footage it would not have: nobody
   *  reads 7.13 as a hinge. The separation was real but far too small to act on (the same
   *  session's Back Squat read 1.06), and a diagnostic whose stated meaning its own statistic
   *  cannot deliver is worse than an absent one, because it gets believed. */
  torsoFromVerticalP90Deg: number | null;
  /** The median torso angle over the frames with the LONGEST implied standing span -- the top
   *  decile, which is exactly the neighbourhood calibrateFromFrames picks its scale from (it
   *  takes the HEIGHT_RULER_EXTENSION_PERCENTILE-th smallest scale, and scale is height over
   *  span, so the smallest scales ARE the longest spans). This is the posture question that
   *  decides a NUMBER: the height ruler is chosen by a handful of frames at maximum extension,
   *  and whether the torso was upright IN THOSE FRAMES is what says the stature span was
   *  measured across a standing body. The median over the whole take cannot say it, and on a
   *  hinge the two come apart -- calibrateFromFrames corrects one-sided COMPRESSION, while a
   *  hinge rotates the torso OUT OF PLANE and LENGTHENS the apparent span, so the frames that
   *  win the decile on a hinge are the hinged ones.
   *
   *  Computed whether or not the ruler actually ran. It is null on a bent_over or seated lift
   *  today (postureAllowsHeightCalibration drops the ruler before this matters) and that is
   *  precisely why it must not be plumbed out of the ruler: the dangerous direction is a lift
   *  labelled STANDING that is really a hinge, where the ruler does run and nothing says the
   *  frames disagreed. */
  torsoAtLongestSpanDeg: number | null;
  /** Median (ankle->shoulder vertical extent) / (shoulder span). Separates STANDING from SEATED,
   *  which the torso angle cannot: both are upright, but a seated athlete's ankles sit under
   *  their knees so the extent collapses. Compare against MIN_HEIGHT_TO_SHOULDER_RATIO. */
  heightToShoulderRatio: number | null;
  framesUsed: number;
};

export function measurePostureFromFrames(
  frames: { worldLandmarks: Landmark[] }[],
): MeasuredPosture {
  const angles: number[] = [];
  const ratios: number[] = [];
  // Torso angle paired with the implied standing span on the SAME frame, so the frames the
  // height ruler would choose can be asked what posture they were in. Only frames that produce
  // both are kept -- a frame with no readable span is not one the ruler could have picked.
  const spanAndAngle: { span: number; angle: number }[] = [];
  let lastSign: 1 | -1 = 1;
  for (const f of frames) {
    const lm = f.worldLandmarks;
    const lSh = lm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rSh = lm[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lHip = lm[POSE_LANDMARKS.LEFT_HIP];
    const rHip = lm[POSE_LANDMARKS.RIGHT_HIP];
    if (!visible(lSh) || !visible(rSh)) continue;
    const shoulderSpan = Math.hypot(lSh.x - rSh.x, lSh.y - rSh.y);
    const shX = (lSh.x + rSh.x) / 2;
    const shY = (lSh.y + rSh.y) / 2;
    if (visible(lHip) && visible(rHip)) {
      const hipX = (lHip.x + rHip.x) / 2;
      const hipY = (lHip.y + rHip.y) / 2;
      const dx = shX - hipX;
      const dy = shY - hipY;
      if (Math.hypot(dx, dy) > 0) {
        // Image y runs downward, so a torso standing straight up has dy negative and |dy| large.
        const angle = (Math.atan2(Math.abs(dx), Math.abs(dy)) * 180) / Math.PI;
        angles.push(angle);
        // Same span and the same vertical sign the height ruler reads, so the decile below is
        // the ruler's own selection rather than a lookalike that can drift from it.
        const sign: 1 | -1 = worldVerticalSign(lm) ?? lastSign;
        lastSign = sign;
        const span = impliedStandingHeightPixels(lm, sign);
        if (span != null && span > 0) spanAndAngle.push({ span, angle });
      }
    }
    const lAnk = lm[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnk = lm[POSE_LANDMARKS.RIGHT_ANKLE];
    if (shoulderSpan > 0 && (visible(lAnk) || visible(rAnk))) {
      const ankleY = visible(lAnk) && visible(rAnk) ? Math.max(lAnk.y, rAnk.y) : visible(lAnk) ? lAnk.y : rAnk.y;
      const extent = Math.abs(ankleY - shY);
      if (extent > 0) ratios.push(extent / shoulderSpan);
    }
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const quantile = (v: number[], q: number) => {
    if (v.length === 0) return null;
    const s = [...v].sort((a, b) => a - b);
    return round2(s[Math.min(s.length - 1, Math.floor(s.length * q))]);
  };
  const median = (v: number[]) => quantile(v, 0.5);

  // The top decile BY SPAN, then the median angle within it. Taking the single longest span
  // would hand the whole diagnostic to one stretched landmark, the same reason the ruler itself
  // takes a percentile rather than the extreme (see calibrateFromFrames).
  let torsoAtLongestSpanDeg: number | null = null;
  if (spanAndAngle.length > 0) {
    const bySpanDesc = [...spanAndAngle].sort((a, b) => b.span - a.span);
    const take = Math.max(1, Math.floor(bySpanDesc.length * HEIGHT_RULER_EXTENSION_PERCENTILE));
    torsoAtLongestSpanDeg = median(bySpanDesc.slice(0, take).map((s) => s.angle));
  }

  return {
    torsoFromVerticalDeg: median(angles),
    torsoFromVerticalP90Deg: quantile(angles, 0.9),
    torsoAtLongestSpanDeg,
    heightToShoulderRatio: median(ratios),
    framesUsed: Math.max(angles.length, ratios.length),
  };
}

// Whether the implied standing height is anatomically consistent with the shoulder width
// measured on the same frame. Returns true when shoulder width can't be measured at all --
// this is a check for a specific, identifiable failure, not another visibility gate.
function foreshorteningPlausible(impliedHeight: number, worldLandmarks: Landmark[]): boolean {
  const lShoulder = worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  if (!visible(lShoulder) || !visible(rShoulder)) return true;
  const shoulderWidth = Math.hypot(
    lShoulder.x - rShoulder.x,
    lShoulder.y - rShoulder.y,
    lShoulder.z - rShoulder.z,
  );
  if (!(shoulderWidth > 0)) return true;
  return impliedHeight / shoulderWidth >= MIN_HEIGHT_TO_SHOULDER_RATIO;
}

function impliedStandingHeightPixels(
  worldLandmarks: Landmark[],
  verticalSign: 1 | -1,
  shoulderFraction: number = SHOULDER_TO_ANKLE_FRACTION,
): number | null {
  const lAnkle = worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
  if (!visible(lAnkle) || !visible(rAnkle)) return null;
  const ankleY = (lAnkle.y + rAnkle.y) / 2;
  const ankleX = (lAnkle.x + rAnkle.x) / 2;
  const ankleZ = (lAnkle.z + rAnkle.z) / 2;

  const nose = worldLandmarks[POSE_LANDMARKS.NOSE];
  if (visible(nose)) {
    const span = verticalSign * (ankleY - nose.y);
    if (
      span > 0 &&
      uprightEnough(span, nose, ankleY, ankleX, ankleZ) &&
      foreshorteningPlausible(span, worldLandmarks)
    ) {
      return span;
    }
  }

  const lShoulder = worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  if (visible(lShoulder) && visible(rShoulder)) {
    const shoulderY = (lShoulder.y + rShoulder.y) / 2;
    const shoulderToAnkle = verticalSign * (ankleY - shoulderY);
    const shoulderMid: Landmark = {
      ...lShoulder,
      x: (lShoulder.x + rShoulder.x) / 2,
      y: shoulderY,
      z: (lShoulder.z + rShoulder.z) / 2,
    };
    const impliedHeight = shoulderToAnkle / shoulderFraction;
    if (
      shoulderToAnkle > 0 &&
      uprightEnough(shoulderToAnkle, shoulderMid, ankleY, ankleX, ankleZ) &&
      foreshorteningPlausible(impliedHeight, worldLandmarks)
    ) {
      return impliedHeight;
    }
  }

  // Neither upright branch could resolve this frame. Before giving up, the one remaining
  // case worth trying is a body that is lying down but still shown at its true length --
  // see supineInPlaneHeightPixels. Reached for every upright failure, not just a failed
  // uprightEnough check: a body square-on to a side camera has a vertical span of almost
  // exactly zero, so it falls out at the `span > 0` tests above long before orientation is
  // ever considered.
  return supineInPlaneHeightPixels(worldLandmarks, ankleX, ankleY, ankleZ);
}

// Above this share of its own length lying along the vertical axis, a body is not "lying
// down" in any useful sense and the supine branch below must not touch it. Deliberately far
// below MIN_UPRIGHT_VERTICAL_FRACTION rather than just under it, so the two leave a wide
// band of nothing between them: a body in that band (an athlete folded at the bottom of a
// deep squat, a hinge) calibrates through neither, which is the correct answer for both.
// Without that gap the supine branch would happily accept a squat's bottom frames, whose
// straight-line head-to-ankle distance is barely half a real standing height, and inflate
// the scale for the one lift this pipeline measures best today.
const MAX_SUPINE_VERTICAL_FRACTION = 0.35;

// The one case where a lying athlete CAN still be calibrated from their own height: filmed
// from the side, their head-to-ankle segment lies flat in the image plane at very close to
// its true length, even though almost none of it is vertical. Measure that segment's full
// length instead of its vertical component, and the athlete's real height maps onto it the
// same way it maps onto a standing body's vertical drop.
//
// This is what makes a side-on bench press measurable at all. It deliberately does NOT help
// the end-on view (camera at the foot or head of the bench): there the same segment points
// straight away from the lens, and foreshorteningPlausible rejects it -- correctly, since
// there is no information in that frame about how long the body really is.
//
// It is no longer unvalidated, and what validation found is the branch below it.
//
// Nose-to-ankle is the body's full length ONLY when the legs are straight. On a bench press
// they are not: feet planted on the floor, knees near a right angle, which is how every
// coaching cue in the app tells an athlete to set up. That folds the shin out of the segment
// entirely and drops nose-to-ankle to roughly three quarters of standing height, so mapping
// the athlete's real height onto it inflates every distance downstream by about a third.
//
// Replaying the seventeen stored bench captures is what surfaced it: range of motion came back
// anywhere from 7cm to 277cm on a movement that travels about 40, with no take in the corpus
// landing right. Back squat and box jump, whose calibration never goes down this path, sat
// inside their plausible band on every take.
const NOSE_TO_ANKLE_FRACTION = 1;

// Nose to hip joint, as a fraction of standing height: roughly 0.93 down to the nose and 0.53
// to the greater trochanter on the standard segment tables, so about 0.40 between them.
//
// The point of this segment is that it ends ABOVE the knee, so it is the same length whether
// the athlete's legs are straight, planted, or in the air. It is the shorter of the two
// measurements and therefore the noisier one -- a given error in locating either landmark is a
// bigger share of 0.40 of a body than of a whole one -- which is why it is the fallback rather
// than the default. Both numbers are population averages; an athlete with unusual proportions
// calibrates slightly off through either branch, the same caveat the shoulder path carries.
const NOSE_TO_HIP_FRACTION = 0.4;

// How far the two measurements may disagree before the longer one is treated as folded.
//
// Straight legs put them within a few percent of each other. A bench setup puts nose-to-ankle
// about 25% below what nose-to-hip implies, so 0.12 sits with a comfortable margin on either
// side of anything the corpus shows. Erring toward the fallback is the safe direction: the hip
// segment is noisier but it is never WRONG about the legs, whereas the ankle segment is exactly
// right until it is badly wrong.
const MAX_SUPINE_SEGMENT_DISAGREEMENT = 0.12;
function supineInPlaneHeightPixels(
  worldLandmarks: Landmark[],
  ankleX: number,
  ankleY: number,
  ankleZ: number,
): number | null {
  const nose = worldLandmarks[POSE_LANDMARKS.NOSE];
  if (!visible(nose)) return null;
  const noseToAnkle = Math.hypot(nose.x - ankleX, nose.y - ankleY, nose.z - ankleZ);
  if (!(noseToAnkle > 0)) return null;
  const verticalFraction = Math.abs(nose.y - ankleY) / noseToAnkle;
  if (verticalFraction > MAX_SUPINE_VERTICAL_FRACTION) return null;

  // Cross-check the full-length reading against a segment the knees cannot shorten, and take
  // the hip one when they disagree. Falling through with nose-to-ankle when the hips are not
  // visible keeps this no worse than it was before the check existed.
  const totalLength = (() => {
    const lHip = worldLandmarks[POSE_LANDMARKS.LEFT_HIP];
    const rHip = worldLandmarks[POSE_LANDMARKS.RIGHT_HIP];
    if (!visible(lHip) || !visible(rHip)) return noseToAnkle;
    const hipX = (lHip.x + rHip.x) / 2;
    const hipY = (lHip.y + rHip.y) / 2;
    const hipZ = (lHip.z + rHip.z) / 2;
    const noseToHip = Math.hypot(nose.x - hipX, nose.y - hipY, nose.z - hipZ);
    if (!(noseToHip > 0)) return noseToAnkle;
    const impliedFromHip = noseToHip / NOSE_TO_HIP_FRACTION;
    const impliedFromAnkle = noseToAnkle / NOSE_TO_ANKLE_FRACTION;
    const disagreement = Math.abs(impliedFromAnkle - impliedFromHip) / impliedFromHip;
    return disagreement > MAX_SUPINE_SEGMENT_DISAGREEMENT ? impliedFromHip : impliedFromAnkle;
  })();
  // Same anatomical check as every other branch, and here it is doing the whole job: it is
  // what separates a body lying ACROSS the frame at true length (side-on, ratio ~4) from one
  // pointing AWAY from the lens (end-on, ratio ~1).
  if (!foreshorteningPlausible(totalLength, worldLandmarks)) return null;
  return totalLength;
}

// Diagnostic-only mirror of impliedStandingHeightPixels' own branching, for the AR Diagnosis
// admin page (see tracking-diagnostics.ts) -- reports which method each frame actually
// resolved calibration through (or neither) without touching calibrateFromFrames' own
// median-of-samples math at all. Deliberately a separate pass over the same frames rather
// than threading a method tag through the real calibration path -- calibrateFromFrames has
// six call sites across every AV tracker dialog, and this keeps that path's behavior
// completely unchanged while still answering "why didn't this calibrate" for a failed set.
export function calibrationMethodBreakdown(
  frames: { worldLandmarks: Landmark[] }[],
): {
  noseToAnkleFrames: number;
  shoulderToAnkleFrames: number;
  supineFullLengthFrames: number;
  unresolvedFrames: number;
} {
  let noseToAnkleFrames = 0;
  let shoulderToAnkleFrames = 0;
  let supineFullLengthFrames = 0;
  let unresolvedFrames = 0;
  let lastSign: 1 | -1 = 1;
  for (const f of frames) {
    const sign: 1 | -1 = worldVerticalSign(f.worldLandmarks) ?? lastSign;
    lastSign = sign;
    const lAnkle = f.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnkle = f.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
    if (!visible(lAnkle) || !visible(rAnkle)) {
      unresolvedFrames++;
      continue;
    }
    const ankleY = (lAnkle.y + rAnkle.y) / 2;
    const ankleX = (lAnkle.x + rAnkle.x) / 2;
    const ankleZ = (lAnkle.z + rAnkle.z) / 2;
    const nose = f.worldLandmarks[POSE_LANDMARKS.NOSE];
    const noseSpan = visible(nose) ? sign * (ankleY - nose.y) : 0;
    // Same MIN_UPRIGHT_VERTICAL_FRACTION gate the real path applies, so a supine take reports
    // as unresolved here instead of claiming a calibration method that was actually rejected.
    // Without this the diagnostics actively mislead: the field report that found the supine
    // bug read "calibration succeeded -- nose-to-ankle on 140/781 frames" for a bench set
    // whose scale was ~4x wrong.
    if (
      visible(nose) &&
      noseSpan > 0 &&
      uprightEnough(noseSpan, nose, ankleY, ankleX, ankleZ) &&
      foreshorteningPlausible(noseSpan, f.worldLandmarks)
    ) {
      noseToAnkleFrames++;
      continue;
    }
    const lShoulder = f.worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder = f.worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
    if (visible(lShoulder) && visible(rShoulder)) {
      const shoulderY = (lShoulder.y + rShoulder.y) / 2;
      const shoulderSpan = sign * (ankleY - shoulderY);
      const shoulderMid: Landmark = {
        ...lShoulder,
        x: (lShoulder.x + rShoulder.x) / 2,
        y: shoulderY,
        z: (lShoulder.z + rShoulder.z) / 2,
      };
      if (
        shoulderSpan > 0 &&
        uprightEnough(shoulderSpan, shoulderMid, ankleY, ankleX, ankleZ) &&
        foreshorteningPlausible(shoulderSpan / SHOULDER_HEIGHT_FRACTION, f.worldLandmarks)
      ) {
        shoulderToAnkleFrames++;
        continue;
      }
    }
    // Same last-resort branch the real path takes -- a lying body shown at true length.
    if (supineInPlaneHeightPixels(f.worldLandmarks, ankleX, ankleY, ankleZ) != null) {
      supineFullLengthFrames++;
    } else {
      unresolvedFrames++;
    }
  }
  return { noseToAnkleFrames, shoulderToAnkleFrames, supineFullLengthFrames, unresolvedFrames };
}

// First of Vision's two calibration mechanisms: the athlete's own known real height compared
// against their implied height in the pipeline's pixel-space units, at the same "standing
// fully visible" moment computeImpliedStandingHeightM's callers already sample from. Returns
// meters-per-pixel-unit (feed straight into scaleWorldLandmarks, same application point every
// other calibration mode already uses) -- not a near-1.0 nudge, so no plausibility band is
// applied here the way computeHeightScaleCorrection's is; a wildly-off reading (a bad angle,
// partial occlusion) shows up downstream as an implausible scaled metric instead, the same
// "flag, don't silently reject" stance this app takes elsewhere (e.g. SprintResult's own
// likelyGlitch) rather than a magic band tuned for a units problem this function doesn't have.
export function computePixelToMeterScale(
  worldLandmarks: Landmark[],
  verticalSign: 1 | -1,
  athleteHeightIn: number | null | undefined,
  shoulderFraction: number = SHOULDER_TO_ANKLE_FRACTION,
): number | null {
  if (!athleteHeightIn || athleteHeightIn <= 0) return null;
  const impliedHeightPixels = impliedStandingHeightPixels(worldLandmarks, verticalSign, shoulderFraction);
  if (impliedHeightPixels == null) return null;
  const trueHeightM = athleteHeightIn * 0.0254;
  return trueHeightM / impliedHeightPixels;
}

// Second calibration mechanism: a known-size reference object (a bumper plate, a regulation
// ball) visible in frame, instead of the athlete's own height -- same units-crossing ratio,
// given a measured pixel-space size (in this bridge's pixel-space units, whatever produced
// it -- Vision object detection is a separate, later piece of work) and the object's real,
// known size. Deliberately generic over what "size" means (a diameter, a side length) --
// callers are responsible for measuring and supplying consistent units on both sides.
//
// toleranceM is real, not decoration: a "known" plate size is only ever an assumption unless
// a coach has actually measured the specific plate on the bar. Bumper plates from different
// manufacturers (Rogue, Eleiko, Perform Better, off-brand) all target roughly the same
// training-standard diameter but don't cast identically -- treating that as one exact
// constant would silently understate error on every calibration that uses it. Passing 0 means
// the caller supplied a real measurement (a coach's own tape-measure reading), not an
// assumption -- the only case where uncertaintyFraction should come back 0.
//
// AND THE DENOMINATOR HAS ITS OWN ERROR, WHICH THIS IGNORED UNTIL 2026-10-09. The scale is
// `knownRealSizeM / measuredPixelSize`, and only the NUMERATOR's uncertainty was propagated --
// the measured pixel size was treated as exact. For a plate that denominator is a CoreML box's
// long edge, and the box is the least certain thing in the calculation by a wide margin: the
// plate's physical tolerance is 6mm on 450mm, 1.3%, while the detector's box noise is 5.6%
// (see COREML_BOX_LONG_EDGE_UNCERTAINTY). So the plate ruler has been stating a confidence four
// times too tight, and because the scale blend weights by 1/sigma^2 that overstated its weight
// by roughly eighteen times -- which is how a plate took 100% of the vote on the 2026-10-09
// Pendlay Row while two body rulers that agreed with each other to 3% carried nothing.
// `measurementUncertaintyFraction` is that term, combined in quadrature because the two are
// independent (how big the disc is, and how well the detector boxed it). It DEFAULTS TO ZERO,
// so a caller that does not state one is bit-identical to before.
export function computeReferenceObjectScale(
  measuredPixelSize: number,
  knownRealSizeM: number,
  toleranceM = 0,
  measurementUncertaintyFraction = 0,
): { scale: number; uncertaintyFraction: number } | null {
  if (!(measuredPixelSize > 0) || !(knownRealSizeM > 0) || toleranceM < 0) return null;
  if (!(measurementUncertaintyFraction >= 0)) return null;
  return {
    scale: knownRealSizeM / measuredPixelSize,
    uncertaintyFraction: Math.hypot(toleranceM / knownRealSizeM, measurementUncertaintyFraction),
  };
}

/** How wrong a CoreML box's long edge is, MEASURED on held-out data rather than assumed.
 *
 *  `scripts/med-ball-detector/validate_box_size.py` IoU-matches the retrained detector's
 *  predictions to ground truth on the 41 val images it never trained on and reports the ratio of
 *  long edges -- the one quantity a scale ruler reads off a box. On the plate class (77 matched
 *  boxes, the largest sample there is) the median is 1.011 and the relative MAD is **0.056**;
 *  barbell is 0.049 over 19 and dumbbell 0.051 over 23, so the three agree and 0.056 is the
 *  widest of them, which is the right one to state.
 *
 *  **It is a property of the DETECTOR, not of a movement, so it is shared and belongs nowhere
 *  near the per-lift registry.** CLAUDE.md's test for a split is "is this a NUMBER somebody
 *  could fit from one take?" -- this one is fitted on 77 boxes across 41 photographs of other
 *  people's gyms, and splitting it 270 ways would invite exactly the per-lift fitting that
 *  `FITTED_OVERRIDES` stays empty to prevent.
 *
 *  **Why the median over frames does not shrink it:** within one take the box error is largely
 *  systematic -- same plate, same angle, same lighting -- so averaging frames removes jitter and
 *  not bias. The spread measured here is ACROSS images, which is the right scale of variation
 *  for a take's median, and the right thing to hand the blend.
 *
 *  **Re-measure this when the model is retrained.** It describes one specific set of weights.
 *
 *  AND A MAD IS NOT A SIGMA -- CORRECTED 2026-10-31, found on the bench's set 3.
 *
 *  The script measures a relative MAD on purpose, and that is the right way to MEASURE this: a
 *  detector that occasionally boxes something absurd must not have its spread dominated by that
 *  tail. But the CONSUMER is `reconcileScaleEstimates`, an inverse-variance blend, which weights
 *  by 1/sigma^2 and so needs a sigma. For a normal core sigma = MAD / 0.6745, so handing the raw
 *  MAD over understated the plate's sigma by a third and **overstated its weight by 1.4826^2 =
 *  2.2x**: 12.1 times a body ruler's where the measurement supports 5.7.
 *
 *  **What found it: a plate that had done nothing wrong.** The bench's set 3 (2026-10-30) boxed
 *  its plate over 205 frames at 0.60-1.00 confidence with an aspect ratio of 0.93 -- a disc seen
 *  face-on, the best plate read in the corpus -- and the box still came out 7.3% small, which is
 *  **1.26 sigma** of what this constant states. An ordinary draw. The scale still shipped +5.5%
 *  high, because at 12x the plate carried 86% of the blend and the two body rulers bracketing the
 *  truth from below held 7% each. So the error was not the detector and not a bad box; it was the
 *  weight, and the weight came from a statistic used one conversion short.
 *
 *  **Costed on all twenty ledger rows: three better, none worse, seventeen unchanged** -- only
 *  the rows whose plate actually joined the cluster move (bench set 1 +3.21% -> +2.20%, bench
 *  set 3 +5.52% -> +3.58%, row set 3 +23.21% -> +22.68%). The rows whose plate stepped out or was
 *  refused are untouched by construction.
 *
 *  **It widens an agreement tolerance, which is the hazard CLAUDE.md names** ("a change that
 *  widens an uncertainty widens a TOLERANCE somewhere"): the plate's own window goes 0.115 ->
 *  0.168, both far under the 0.4 ceiling, and the ledger replay is what says no cluster flipped.
 *
 *  **If anything this is a FLOOR on the correction, not an overshoot.** MAD / 0.6745 recovers the
 *  sigma of a GAUSSIAN core; box-size ratios have a heavier tail than that (6% of val plates box
 *  past 1.25x), so the true sigma is at least this.
 *
 *  **2026-11-23 RETRAIN, AND WHY THIS NUMBER DID NOT MOVE.** The detector was retrained on
 *  outline-derived boxes (`training-data/med-ball/outlines.coco.json`) and measured a plate
 *  relative MAD of **0.030** (barbell 0.022). It is NOT written here, on purpose: every val photo
 *  is a frame of a video that also has frames in training, so that number is flattered by
 *  leakage, and lowering the noise would hand the plate ~3.5x the weight in the blend on evidence
 *  that cannot be checked on an unseen video. 0.056 was measured the same leaky way and is the
 *  larger of the two, so keeping it can only leave the plate's weight where it already was. The
 *  first filmed take's `objectGate.plateBoxToExpectedRatio` is what earns a lower number. */
export const COREML_BOX_LONG_EDGE_RELATIVE_MAD = 0.056;
/** The constant the blend actually reads: the MAD above converted to the sigma an
 *  inverse-variance weighting needs. `0.6745` is the normal distribution's MAD in units of sigma;
 *  the division is the whole of the correction and is spelled out rather than folded into a
 *  literal so a re-measurement only has to update the MAD. */
export const COREML_BOX_LONG_EDGE_UNCERTAINTY = COREML_BOX_LONG_EDGE_RELATIVE_MAD / 0.6745;

/** AND THE SAME DETECTOR IS NOT EQUALLY CERTAIN ON EVERY TAKE: SPLIT BY ITS OWN CONFIDENCE,
 *  MEASURED 2026-10-31 ON THE SAME HELD-OUT IMAGES.
 *
 *  `COREML_BOX_LONG_EDGE_RELATIVE_MAD` above pools all 77 matched plate boxes into one number,
 *  so a plate the detector was barely sure it saw states exactly the confidence of one it was
 *  certain about. The 2026-10-30 Pendlay row is what that costs: six plate frames of 663 at a
 *  take-mean CoreML confidence of **0.44**, stating the same 0.084 as the bench take beside it
 *  whose plate held a lock on 205 frames at 0.93 -- and at twelve times a body ruler's weight it
 *  took 86% of the blend and shipped the set 23% high.
 *
 *  Re-binned by the detector's own confidence (plate class, 77 boxes, 41 val images it never
 *  trained on; sigma = relMAD / 0.6745 as above):
 *
 *      conf 0.25-0.40   n=10   relMAD 0.115   sigma 0.170
 *      conf 0.40-0.55   n=14   relMAD 0.164   sigma 0.243
 *      conf 0.55-0.70   n=12   relMAD 0.071   sigma 0.105
 *      conf 0.70-0.85   n=26   relMAD 0.042   sigma 0.063
 *      conf 0.85-1.00   n=15   relMAD 0.030   sigma 0.044
 *      ---- pooled either side of the cliff ----
 *      conf >= 0.55     n=53   relMAD 0.051   sigma 0.075
 *      conf <  0.55     n=24   relMAD 0.143   sigma 0.211
 *
 *  **The split is read off the measurement, not off the ledger.** The step sits between the
 *  0.40-0.55 and 0.55-0.70 bins in the plate class (0.243 -> 0.105) and in all 145 boxes across
 *  every class (0.136 -> 0.085); it is the one place the series is not merely noisy.
 *
 *  **IT IS A FLOOR, so it can only ever LOOSEN** -- the same shape the shoulder ruler's
 *  `max(BIACROMIAL_TOLERANCE_FRACTION, spanSpreadFraction, gripFloor)` already uses, and for the
 *  same reason: the confident bin measures 0.075 against the pooled 0.083, which is inside its
 *  own noise over 53 boxes, and TIGHTENING the one ruler that already dominates every blend it
 *  joins on that evidence is not a step this corpus supports. Costed on all twenty ledger rows
 *  both ways: as a two-sided band it is 1 row better and 3 worse (the bench's two rows and the
 *  press's set 2 all read further out), and as a floor it is **1 better, 0 worse, 19 unchanged**
 *  -- the 10-30 Pendlay row's set 3, 22.68% -> 20.79%.
 *
 *  **A property of the DETECTOR, like the pooled MAD, so it is shared across all 270 identities
 *  and belongs nowhere near FITTED_OVERRIDES.** No take chose either number; both come off 41
 *  photographs of other people's gyms.
 *
 *  **Re-measure both MADs when the model is retrained** -- `validate_box_size.py` prints the
 *  pooled one, and the confidence bins are the same script split on `boxes.conf`. */
export const COREML_BOX_LONG_EDGE_RELATIVE_MAD_UNCONFIDENT = 0.143;
/** Converted exactly as the pooled MAD is, so a re-measurement updates only the MAD. */
export const COREML_BOX_LONG_EDGE_UNCERTAINTY_UNCONFIDENT =
  COREML_BOX_LONG_EDGE_RELATIVE_MAD_UNCONFIDENT / 0.6745;
/** Where the measured series steps, and the only threshold here. */
export const COREML_CONFIDENCE_SPLIT = 0.55;

/** The box-size uncertainty to state for a take, given the MEAN confidence of the detector's own
 *  implement detections across it -- the quantity the export has always carried as
 *  `objectDetection.avgCoreMlConfidence`, which is what makes this replayable on every take ever
 *  filmed rather than only on the ones shot after it shipped.
 *
 *  **The take-level mean, NOT the mean of the frames the ruler kept.** Those frames are filtered
 *  ON confidence (`COREML_MIN_CONFIDENCE_TO_PENALIZE`), so their mean is a truncated sample of
 *  the thing being asked about and reads higher than the detector's real performance on the take
 *  by construction. The unfiltered mean is the honest statement of "how well did it see its
 *  object here", and it is the one the bins above were measured against.
 *
 *  Floored, never substituted: an unknown confidence states the pooled value. */
export function coreMlBoxUncertaintyForConfidence(meanConfidence: number | null | undefined): number {
  if (meanConfidence == null || !Number.isFinite(meanConfidence)) return COREML_BOX_LONG_EDGE_UNCERTAINTY;
  return meanConfidence < COREML_CONFIDENCE_SPLIT
    ? Math.max(COREML_BOX_LONG_EDGE_UNCERTAINTY, COREML_BOX_LONG_EDGE_UNCERTAINTY_UNCONFIDENT)
    : COREML_BOX_LONG_EDGE_UNCERTAINTY;
}

// A named reference size with its own honest uncertainty, not a bare exact-looking number --
// see computeReferenceObjectScale's own comment on why a single constant would be dishonest
// here. "generic" entries are a best-effort assumption for when the coach hasn't confirmed
// exactly which plate/ball is on the bar; a coach-measured value should always be preferred
// (build a reference with toleranceM: 0 from that instead of looking one up here).
export type CalibrationReference = {
  id: string;
  label: string;
  nominalSizeM: number;
  toleranceM: number;
};

// Deliberately small, and every entry below is either a rules-regulated sport object or backed
// by a real, sourced spec number plus an independent confirming measurement -- no invented
// brand-specific "exact" diameters, which would repeat the exact mistake this whole mechanism
// exists to avoid, just one level more specific. A coach who knows their exact plate/ball
// should still prefer measuring it and calibrating with toleranceM: 0 over picking one of these.
export const CALIBRATION_REFERENCES: CalibrationReference[] = [
  {
    id: "bumper_plate_generic",
    label: "Bumper plate (brand unknown)",
    // 450mm / 17.7in is the near-universal training standard most bumper plate
    // manufacturers target regardless of weight (unlike solid metal plates, whose diameter
    // genuinely scales with load) -- IWF competition plates hold this to ~1mm, but training/
    // commercial plates commonly run a few mm off it from mold and rubber-thickness variance
    // across brands. ±1.8% covers that realistic spread without pretending to know which
    // brand is actually on the bar.
    nominalSizeM: 0.45,
    toleranceM: 0.008,
  },
  {
    id: "bumper_plate_perform_better",
    label: "Bumper plate (Perform Better)",
    // Unlike the generic entry above, this one has two independent, agreeing sources: Perform
    // Better's own First Place bumper line spec (17.7in / 450mm, constant across weights) and a
    // direct tape measurement of an actual 10lb plate from this app's own field-testing ("a
    // little more than 17.5in"). NOT every plate that says "bumper" on it holds this constant,
    // though -- a rubber-coated tri-grip/grip-style plate from the same gym measured 13in at
    // 25lb and 14.5in at 35lb, genuinely scaling with weight like a solid plate would. Only use
    // this entry when a true full-diameter bumper (not a grip-style plate) is confirmed on the
    // bar -- see computeReferenceObjectScale's own comment on why guessing which type is loaded
    // would be worse than not calibrating at all.
    nominalSizeM: 0.45,
    toleranceM: 0.006,
  },
  {
    id: "tri_grip_plate_25_35lb",
    label: "Tri-grip plate, 25-35lb (secondary set)",
    // Doesn't need to know the exact weight loaded to be useful -- this is barbell PATH
    // tracking, not weight identification, so a wide-but-real window across the family still
    // narrows the plausible real-world scale far more than no reference at all (same reasoning
    // as weighted_training_ball below). Two direct tape measurements from the same gym: 13in at
    // 25lb, 14.5in at 35lb, with 14.75in confirmed as the hard boundary before it becomes a
    // 45lb plate (see bumper_plate_perform_better's own comment on why this family scales with
    // weight at all, unlike a true bumper). Nominal sits at the midpoint of that confirmed
    // 13-14.75in span; deliberately does NOT extend to cover the 45lb plate, whose actual size
    // was never measured, only bounded below. Labeled "secondary set" because this gym's tri-
    // grip plates aren't used in unison with the primary Perform Better bumpers for tracked
    // lifts -- only small metal change plates (5lb/2.5lb) are.
    nominalSizeM: 0.3524,
    toleranceM: 0.0222,
  },
  {
    id: "baseball_regulation",
    label: "Baseball (regulation)",
    // MLB/NCAA Official Baseball Rule 3.02 fixes circumference at 9-9.25in, which works out to
    // ~72.8-74.8mm diameter -- a rules-regulated range, not a brand guess, so the tolerance here
    // is the legal spread itself (nominal at the range's midpoint) rather than an assumption.
    nominalSizeM: 0.0738,
    toleranceM: 0.001,
  },
  {
    id: "softball_regulation",
    label: "Softball (regulation, 12in)",
    // ASA/USA Softball & NCAA rules fix a 12in (fast-pitch/slow-pitch standard) softball's
    // circumference at 11.88-12.13in, which works out to ~96.1-98.1mm diameter -- same
    // "tolerance is the legal range itself" approach as baseball_regulation above. An 11in
    // softball also exists in some slow-pitch leagues (smaller, ~84-85mm) -- this entry is the
    // more common 12in size; a coach who knows it's the 11in variant should measure directly.
    nominalSizeM: 0.0971,
    toleranceM: 0.001,
  },
  {
    id: "weighted_training_ball",
    label: "Weighted training ball (baseball-to-softball range)",
    // For the weighted balls used in throwing drills (not a regulation game ball) -- these
    // genuinely vary in size ball-to-ball, roughly baseball-sized up through softball-sized,
    // with no single documented constant the way a regulation baseball or golf ball has. Rather
    // than invent a fake-precise number for an object that legitimately has none, this spans
    // the full baseball_regulation-to-softball_regulation range as one wide, honest confidence
    // window: nominal at the range's own midpoint, tolerance at half its spread (~72.8mm to
    // ~98.1mm across both entries' own sourced bounds -- see their own comments). A coach who
    // knows the specific ball's actual diameter should still measure it directly instead.
    nominalSizeM: 0.0855,
    toleranceM: 0.0127,
  },
  {
    id: "golf_ball_regulation",
    label: "Golf ball (regulation)",
    // USGA/R&A Rules of Golf, Equipment Rules set a hard MINIMUM diameter of 42.67mm -- no
    // stated maximum, but real manufactured balls cluster tightly at or just above it (going
    // bigger only costs performance), so this is one of the tightest-tolerance objects
    // available for calibration.
    nominalSizeM: 0.0427,
    toleranceM: 0.0001,
  },
  {
    id: "med_ball_giant_20lb",
    label: "Medicine ball, 20lb (Giant Lifting)",
    // Unlike a bumper plate or a sport-regulated ball, a medicine ball's diameter genuinely
    // grows with its weight AND varies by brand/line -- there's no single "medicine ball"
    // constant, so this entry only applies to THIS specific weight and brand, from a direct
    // tape measurement (~7in) of an actual ball, not a spec sheet. A different weight or brand
    // needs its own separately-measured entry, not an interpolation from this one.
    nominalSizeM: 0.1778,
    toleranceM: 0.005,
  },
  {
    id: "med_ball_giant_15lb",
    label: "Medicine ball, 15lb (Giant Lifting)",
    // No direct measurement of this one -- linearly interpolated between the two real anchors
    // that DO exist: the large unbranded slam-ball family's ~9.5in tile-grid read at 10lb
    // (large_med_ball_10_30lb below) and Giant Lifting's own direct 7in tape measurement at 20lb
    // (med_ball_giant_20lb above). Those two anchors are different product lines (a soft
    // training slam ball vs. Giant's denser line), so this is a genuine extrapolation across
    // brands, not a same-product interpolation -- by explicit instruction rather than a
    // measurement. nominalSizeM sits at the exact midpoint; toleranceM is set to reach exactly
    // the two source anchors (7in-9.5in) rather than some smaller invented band, so the stated
    // confidence never claims more than "somewhere between the two real numbers we have."
    nominalSizeM: 0.2095,
    toleranceM: 0.0318,
  },
  {
    id: "large_med_ball_10_30lb",
    label: "Med/slam ball, 10-30lb (large family)",
    // Unlike med_ball_giant_20lb above (a direct tape measurement of one specific ball), this
    // covers three unbranded slam balls (10lb, 15lb, 30lb) plus a Perform Better "PB Extreme"
    // 20lb ball, estimated from tile-grid photos (25in puzzle-piece tiles, same floor as the
    // baseball/golf-ball reference shots) rather than a tape reading directly against the ball
    // -- a real but lower-precision method, so this carries a wider tolerance than the
    // tape-measured entries elsewhere in this file. Confirmed directly: these balls are
    // "roughly the same size" across that whole weight range -- weight comes from density, not
    // a bigger ball, the same reasoning that makes a competition kettlebell's body diameter
    // weight-invariant. Nominal sits near the middle of the individual tile-grid estimates
    // (~8.5-11in across the four balls); tolerance is wide enough to cover that real spread
    // honestly rather than claim a precision this method doesn't have.
    nominalSizeM: 0.2413,
    toleranceM: 0.0254,
  },
  {
    id: "hard_med_ball_2lb",
    label: "Hard med ball, 2lb",
    // A distinctly different, much smaller class from the "large" family above -- a small,
    // dense, low-weight training ball, not a scaled-down version of the same product.
    // Tile-grid estimate only (no tape reading), same lower-confidence caveat as
    // large_med_ball_10_30lb.
    nominalSizeM: 0.1651,
    toleranceM: 0.019,
  },
];

// Real-world diameter band a genuine medicine/slam ball can plausibly fall within, in meters --
// NOT an invented number: derived directly from this file's own CALIBRATION_REFERENCES entries
// for the medicine-ball family above (med_ball_giant_20lb, med_ball_giant_15lb,
// large_med_ball_10_30lb, hard_med_ball_2lb), taking the widest span any of their own
// nominalSizeM +/- toleranceM bands reaches. If a new measured med-ball reference is ever added
// above, this band should be revisited against it too rather than left to drift out of sync.
export const MED_BALL_PLAUSIBLE_DIAMETER_RANGE_M = { min: 0.14, max: 0.27 };

// Converts a CoreML-detected implement's own bounding box into an estimated real-world
// diameter, using whatever pixels-per-meter scale calibrateFromFrames/computeReferenceObjectScale
// already computed for this clip -- see AvBodyTrackingPlugin.swift's AvCoreMlImplementDetector
// for where the box itself comes from and native-av-preview.ts's PoseCoreMlImplement for its
// shape (normalized 0-1 width/height, same convention as every other coordinate this bridge
// hands back). Takes the larger of width/height in pixels rather than an average -- a ball's
// box should be roughly square, and the larger side is slightly more robust to partial
// occlusion clipping one edge than an average would be.
export function estimateImplementDiameterM(
  box: { width: number; height: number },
  frameWidth: number,
  frameHeight: number,
  metersPerPixel: number,
): number {
  const boxDiameterPx = Math.max(box.width * frameWidth, box.height * frameHeight);
  return boxDiameterPx * metersPerPixel;
}

// Cross-checks an estimated implement diameter against MED_BALL_PLAUSIBLE_DIAMETER_RANGE_M --
// e.g. a detection reading ~45cm across is far more likely a weight plate than a medicine ball,
// even if the CoreML model itself was confident. Deliberately approximate, not a hard gate: the
// calibration scale is anchored to the athlete's body plane, while a thrown ball is often at a
// different depth in the scene at the moment of release, so this can only ever be a soft
// corroborating signal -- same role as implement-appearance-memory.ts's color check plays for
// the motion-diff tracker, never something tracking is rejected over on its own.
export function isPlausibleMedBallSize(diameterM: number): boolean {
  return (
    diameterM >= MED_BALL_PLAUSIBLE_DIAMETER_RANGE_M.min &&
    diameterM <= MED_BALL_PLAUSIBLE_DIAMETER_RANGE_M.max
  );
}

// Turns an uncertainty fraction into the same kind of plain-language note
// bar-tracking.ts's RepTrustScore.notes already surfaces for every other source of tracking
// uncertainty (position-fusion confidence, tracker disagreement, camera alignment) -- this is
// that pattern's calibration-side equivalent, not a new one-off. Returns null for a
// coach-confirmed exact measurement (uncertaintyFraction 0), since there's nothing to caveat.
export function calibrationConfidenceNote(uncertaintyFraction: number): string | null {
  if (uncertaintyFraction <= 0) return null;
  const pct = Math.round(uncertaintyFraction * 1000) / 10;
  return `Calibrated from a generic size assumption (±${pct}%), confirm the exact plate/ball size for tighter accuracy.`;
}

// Not enough samples to trust a correction -- same "don't apply a bad multiplier with false
// confidence" bar the ARKit-era height correction (MIN/MAX_PLAUSIBLE_SCALE_CORRECTION above)
// already established as a working precedent for this app, applied to the units-crossing
// case instead of the near-1.0-nudge case.
export const MIN_CALIBRATION_SAMPLES = 5;

// Shared by every AV-pipeline tracker dialog that needs metric calibration (Jump, Mechanics,
// Swing today) -- was duplicated near-identically across all three before this: walks every
// tracked frame's raw (pixel-space) worldLandmarks, tracks vertical sign per-frame the same
// way live ARKit tracking does (worldVerticalSign can return null on a single noisy frame;
// falls back to the last known-good sign rather than defaulting to a guess), and returns the
// TENTH PERCENTILE of every valid computePixelToMeterScale sample. (This said "median" long
// after the estimator stopped being one -- see the block comment on the return statement itself
// for why a median is the wrong estimator for a one-sided error, and do not restore it.)
// Consolidated here so a fix to this logic (or the sample-count bar) lands in one place, not
// three separately-drifting copies.
// Movements performed lying down, matched by NAME rather than inferred from the landmarks.
//
// That choice is the whole point. Two attempts to infer "is this athlete lying down" from the
// geometry have now been defeated by real footage, and a third was modelled and defeated before
// shipping. The exercise, by contrast, is not ambiguous: a bench press is performed supine from
// every camera angle there is, on every rep, for every athlete. Reading it off the name is
// something no camera position can fool.
//
// Deliberately narrow and defaulting to false. An unrecognised exercise keeps today's behaviour
// exactly; only these named movements change. Not routed through expectedPatternFromName,
// which groups presses with rows -- a Pendlay row is performed standing and its athlete-height
// calibration is fine.
const SUPINE_MOVEMENT_PATTERNS = [
  /bench\s*press/i,
  /floor\s*press/i,
  /chest\s*(fly|flye)/i,
  /skull\s*crusher/i,
  /(lying|supine)\s+/i,
  /hip\s*thrust/i,
  /glute\s*bridge/i,
];

export function isKnownSupineMovement(exerciseName: string | null | undefined): boolean {
  if (!exerciseName) return false;
  return SUPINE_MOVEMENT_PATTERNS.some((re) => re.test(exerciseName));
}

// A DUPLICATE FRAME IS ONE SAMPLE, NOT TWO.
//
// The tenth-percentile estimator below assumes each sample is one look at the athlete. A
// stalled camera -- a phone that dropped frames and repeated the last one, a paused replay, an
// encoder that duplicated a frame -- hands calibrateFromFrames the same landmark set again and
// again, and every copy counts. Stall at the bottom of a squat and the compressed span is
// repeated enough times to drag the tenth percentile down into the very error the percentile
// was chosen to sit clear of. This is a dedup, not a new threshold: the estimator and the
// sample floor are untouched, and only a frame that is a COPY of the one before it is dropped.
//
// The epsilon is a millionth of a unit (metres on MediaPipe, scaled pixels on the Vision
// path). Two consecutive live reads of a real athlete never agree on every one of 33 joints to
// that precision -- sensor noise alone moves a landmark by orders of magnitude more -- so the
// only thing this can match is the same detection served twice. It is not zero because a
// world-landmark array can pass through scaleWorldLandmarks on the way here, and a float
// multiply should not be what decides whether two identical frames look identical.
export const DUPLICATE_FRAME_EPSILON = 1e-6;

export function isDuplicateLandmarkFrame(a: Landmark[], b: Landmark[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (
      Math.abs(p.x - q.x) > DUPLICATE_FRAME_EPSILON ||
      Math.abs(p.y - q.y) > DUPLICATE_FRAME_EPSILON ||
      Math.abs(p.z - q.z) > DUPLICATE_FRAME_EPSILON ||
      Math.abs(p.visibility - q.visibility) > DUPLICATE_FRAME_EPSILON
    ) {
      return false;
    }
  }
  return true;
}

/**
 * THIS ATHLETE'S OWN SHOULDER FRACTION, MEASURED, NOT ASSUMED.
 *
 * Scott, 2026-09-21: "no athlete will be filming from the front, it will be back or behind."
 * That is the whole point. Filmed from behind the NOSE is never visible, so the nose-to-ankle
 * path -- the one that measures the athlete directly -- carries almost nothing, and the
 * shoulder path carries the set. On a real back squat that split was 86 frames against 977.
 *
 * The shoulder path divides by SHOULDER_TO_ANKLE_FRACTION, a POPULATION AVERAGE. So for the
 * standard camera angle, every distance this pipeline reports rests on an assumption about
 * where an average person's shoulders sit, and an athlete whose proportions differ from that
 * average carries the difference into every number, every take, invisibly.
 *
 * But the athlete is measured directly on the frames where the nose IS visible -- a turn of the
 * head, a glance at the rack -- and 86 frames is far more than enough to fit one ratio. So those
 * frames are spent teaching the pipeline this athlete's real proportion, and the other 977 use
 * it instead of the average. The population figure survives only as the fallback for a take
 * where the nose is never seen at all.
 *
 * MEDIAN, not mean: a single frame with a jumped nose landmark would drag a mean, and the whole
 * reason to prefer a measured ratio is that it is less arbitrary than the constant it replaces.
 * The plausibility band is deliberately wide enough to admit real human variation and narrow
 * enough to refuse a mis-tracked frame -- outside it, the population average is the better bet.
 */
const MIN_FRACTION_SAMPLES = 12;
const FRACTION_PLAUSIBLE_MIN = 0.70;
const FRACTION_PLAUSIBLE_MAX = 0.86;

export function measureShoulderToAnkleFraction(
  frames: { worldLandmarks: Landmark[] }[],
): number | null {
  const ratios: number[] = [];
  let lastSign: 1 | -1 = 1;
  for (const f of frames) {
    const lm = f.worldLandmarks;
    const sign: 1 | -1 = worldVerticalSign(lm) ?? lastSign;
    lastSign = sign;
    const lAnkle = lm[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnkle = lm[POSE_LANDMARKS.RIGHT_ANKLE];
    const nose = lm[POSE_LANDMARKS.NOSE];
    const lShoulder = lm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder = lm[POSE_LANDMARKS.RIGHT_SHOULDER];
    if (!visible(lAnkle) || !visible(rAnkle) || !visible(nose)) continue;
    if (!visible(lShoulder) || !visible(rShoulder)) continue;
    const ankleY = (lAnkle.y + rAnkle.y) / 2;
    const ankleX = (lAnkle.x + rAnkle.x) / 2;
    const ankleZ = (lAnkle.z + rAnkle.z) / 2;
    // The SAME span and the SAME two guards the nose branch of impliedStandingHeightPixels
    // applies, deliberately: a frame this ratio is learned from has to be one that branch would
    // itself have trusted, or the fraction is fitted to frames the pipeline would have refused.
    const viaNose = sign * (ankleY - nose.y);
    if (
      !(viaNose > 0) ||
      !uprightEnough(viaNose, nose, ankleY, ankleX, ankleZ) ||
      !foreshorteningPlausible(viaNose, lm)
    ) {
      continue;
    }
    const shoulderY = (lShoulder.y + rShoulder.y) / 2;
    const shoulderToAnkle = sign * (ankleY - shoulderY);
    if (!(shoulderToAnkle > 0)) continue;
    const ratio = shoulderToAnkle / viaNose;
    if (ratio >= FRACTION_PLAUSIBLE_MIN && ratio <= FRACTION_PLAUSIBLE_MAX) ratios.push(ratio);
  }
  if (ratios.length < MIN_FRACTION_SAMPLES) return null;
  const sorted = [...ratios].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function calibrateFromFrames(
  frames: { worldLandmarks: Landmark[] }[],
  heightIn: number | null | undefined,
): number | null {
  if (!heightIn || heightIn <= 0) return null;
  // Spend the nose frames on learning this athlete, then use what was learned on the rest.
  const measuredFraction = measureShoulderToAnkleFraction(frames) ?? SHOULDER_TO_ANKLE_FRACTION;
  let lastSign: 1 | -1 = 1;
  const samples: number[] = [];
  let previous: Landmark[] | null = null;
  for (const f of frames) {
    // See isDuplicateLandmarkFrame: a repeated frame is the same look at the athlete and gets
    // one sample. Checked BEFORE the percentile, on the raw landmark set, never on the
    // computed scale -- two different poses can legitimately produce the same scale.
    if (previous && isDuplicateLandmarkFrame(f.worldLandmarks, previous)) continue;
    previous = f.worldLandmarks;
    const sign: 1 | -1 = worldVerticalSign(f.worldLandmarks) ?? lastSign;
    lastSign = sign;
    const candidate = computePixelToMeterScale(f.worldLandmarks, sign, heightIn, measuredFraction);
    if (candidate != null) samples.push(candidate);
  }
  if (samples.length < MIN_CALIBRATION_SAMPLES) return null;
  // AN ATHLETE IS NEVER TALLER THAN THEIR HEIGHT, AND USUALLY SHORTER.
  //
  // This took the MEDIAN of the per-frame scales, which is the right estimator for a quantity
  // scattered symmetrically around a true value and the wrong one here. The error is one-sided:
  // a frame can only ever measure the athlete SHORTER than they are -- a squat at depth, the dip
  // before a jump, a hinge -- never taller. Scale is height divided by that span, so every
  // compressed frame produces a scale too LARGE, and the median of a set of one-sided errors
  // sits inside the error rather than at the truth.
  //
  // It bites hardest on exactly the movements that compress the most. At the bottom of a back
  // squat the nose-to-ankle span runs around two thirds of standing height, and both guards
  // above pass it: the body is still vertical, and the height-to-shoulder ratio is still about
  // 2.8 against a 2.5 floor. A whole set of those frames drags the median well off, and every
  // distance, velocity and power number downstream carries the same factor.
  //
  // The tenth-percentile scale is the smallest few, which is the LARGEST few spans, which is the
  // athlete at their most extended. Not the single largest: one bad landmark can stretch a span
  // and a pure minimum would take that outlier every time.
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * HEIGHT_RULER_EXTENSION_PERCENTILE));
  return sorted[idx];
}

// Enough coverage from head to ankle that the wrist/ankle point the tracker
// actually follows is reliably readable through a full rep -- deliberately
// not every one of the 33 landmarks (a foot slightly out of frame shouldn't
// block auto-start; see isFullBodyInFrame below).
const FULL_BODY_CHECKPOINTS = [
  POSE_LANDMARKS.NOSE,
  POSE_LANDMARKS.LEFT_SHOULDER,
  POSE_LANDMARKS.RIGHT_SHOULDER,
  POSE_LANDMARKS.LEFT_HIP,
  POSE_LANDMARKS.RIGHT_HIP,
  POSE_LANDMARKS.LEFT_KNEE,
  POSE_LANDMARKS.RIGHT_KNEE,
  POSE_LANDMARKS.LEFT_ANKLE,
  POSE_LANDMARKS.RIGHT_ANKLE,
];

// Whether a whole person is currently readable in frame -- the automatic
// half of what used to be a manual "does this look right?" check a second
// person had to make by looking at the screen (the athlete, mid-lift, can't
// look at their own phone). Driving auto-start off this instead means
// propping the phone up and walking into position is enough; nobody has to
// watch the preview or tap anything.
export function isFullBodyInFrame(landmarks: NormalizedLandmark[]): boolean {
  return FULL_BODY_CHECKPOINTS.every((i) => {
    const lm = landmarks[i];
    return !!lm && lm.visibility >= PRESENCE_MIN_VISIBILITY;
  });
}

// Same PRESENCE_MIN_VISIBILITY bar as isFullBodyInFrame, but over the torso
// only (nose, shoulders, hips) rather than all 9 of its checkpoints --
// ankles/knees legitimately drop below MIN_VISIBILITY mid-rep (the bottom
// of a squat, a jump's flight), so holding every DURING-tracking frame to
// isFullBodyInFrame's full standard would reject good frames along with bad
// ones. The torso essentially never does for any framing this feature
// supports, so it's the right bar for an ongoing "is this still actually a
// person" check. Unlike isFullBodyInFrame (used once, to gate auto-start),
// this runs every tracked frame: MediaPipe's pose model can occasionally
// return a low-confidence "person" on a strongly rectangular, loosely
// humanoid object -- a plyo box's stacked edges, a rack's hanging straps --
// and isFullBodyInFrame's own comment already names this exact failure mode
// for the one-time auto-start check; nothing before this caught it for
// every frame afterward, which is how a false detection on a box mid-set
// could get drawn as a skeleton and folded into the tracked trace.
const TORSO_PRESENCE_CHECKPOINTS = [
  POSE_LANDMARKS.NOSE,
  POSE_LANDMARKS.LEFT_SHOULDER,
  POSE_LANDMARKS.RIGHT_SHOULDER,
  POSE_LANDMARKS.LEFT_HIP,
  POSE_LANDMARKS.RIGHT_HIP,
];
export function isPlausibleHumanFrame(landmarks: NormalizedLandmark[]): boolean {
  return TORSO_PRESENCE_CHECKPOINTS.every((i) => {
    const lm = landmarks[i];
    return !!lm && lm.visibility >= PRESENCE_MIN_VISIBILITY;
  });
}

// A hip-midpoint jump this large between one tracked frame and the next
// isn't a real athlete moving fast -- even an explosive jump's hips cover
// real ground more slowly, frame to frame at a typical tracking rate, than
// this. It's the signature of a different failure: MediaPipe's PoseLandmarker
// runs in single-subject mode (numPoses: 1, see getPoseLandmarker), which
// only ever reports ONE person, but has no notion of "the same one as last
// frame" -- a spotter stepping into frame, or a background lifter walking
// past, can make its one detection jump onto them instead of continuing to
// track the athlete. Untuned against real footage (this environment has no
// camera to test against) -- treat as a starting point to revisit once
// tried against a real gym-noise scene.
const MAX_SUBJECT_JUMP_FRACTION = 0.3;

// Companion check to isPlausibleHumanFrame, not a replacement -- that one
// asks "is this a person at all," this one asks "is it plausibly the SAME
// one as the last confidently-tracked frame." Hip midpoint specifically
// because it's present and stable in every mode this file serves
// (bar-tracker-dialog.tsx tracks wrists, sprint/mechanics track hips
// directly) -- a mode-specific point like a single wrist would go
// untracked, and therefore unusable for this check, on frames where only
// the OTHER wrist happens to be visible. lastConfidentLandmarks is null
// before the first confident frame of a set, which this passes
// permissively (nothing to compare continuity against yet). Exported for
// SubjectContinuityGate below, which is what callers actually use.
export function isPlausibleSubjectContinuity(
  landmarks: NormalizedLandmark[],
  lastConfidentLandmarks: NormalizedLandmark[] | null,
): boolean {
  if (!lastConfidentLandmarks) return true;
  const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const prevLHip = lastConfidentLandmarks[POSE_LANDMARKS.LEFT_HIP];
  const prevRHip = lastConfidentLandmarks[POSE_LANDMARKS.RIGHT_HIP];
  if (!visible(lHip) || !visible(rHip) || !visible(prevLHip) || !visible(prevRHip)) return true;
  const hipX = (lHip.x + rHip.x) / 2;
  const hipY = (lHip.y + rHip.y) / 2;
  const prevHipX = (prevLHip.x + prevRHip.x) / 2;
  const prevHipY = (prevLHip.y + prevRHip.y) / 2;
  return Math.hypot(hipX - prevHipX, hipY - prevHipY) <= MAX_SUBJECT_JUMP_FRACTION;
}

// A real person detected in frame, just implausibly far from where the
// gate last confidently saw someone, for this many consecutive frames --
// past this, the gate stops comparing against what's now a stale position
// and lets the next confident frame re-lock fresh. Without this, a genuine
// gap (the athlete steps out of frame and back in somewhere else, not a
// different person replacing them) would leave the gate permanently
// rejecting them, since nothing would ever again be "close enough" to a
// position from before the gap.
const CONTINUITY_RESET_STREAK = 20;

// Stateful wrapper combining isPlausibleHumanFrame + isPlausibleSubjectContinuity
// into the one call site every MediaPipe tracker dialog's tick loop already
// makes -- same "instantiate once per dialog via useRef, call .reset() at
// the same points PoseSmoother/ImplementTracker already get reset" pattern
// this codebase already uses for exactly this kind of per-set tracking state.
export class SubjectContinuityGate {
  private lastConfident: NormalizedLandmark[] | null = null;
  private rejectStreak = 0;

  reset(): void {
    this.lastConfident = null;
    this.rejectStreak = 0;
  }

  // rawLandmarks straight off detection.landmarks[0] -- returns them back
  // unchanged if trusted, null otherwise (same shape the old inline
  // `rawLandmarks && isPlausibleHumanFrame(rawLandmarks) ? rawLandmarks :
  // null` ternary already produced, so this is a drop-in replacement for it).
  admit(rawLandmarks: NormalizedLandmark[] | null): NormalizedLandmark[] | null {
    if (!rawLandmarks || !isPlausibleHumanFrame(rawLandmarks)) return null;
    if (!isPlausibleSubjectContinuity(rawLandmarks, this.lastConfident)) {
      this.rejectStreak += 1;
      if (this.rejectStreak > CONTINUITY_RESET_STREAK) {
        this.lastConfident = null;
        this.rejectStreak = 0;
      }
      return null;
    }
    this.lastConfident = rawLandmarks;
    this.rejectStreak = 0;
    return rawLandmarks;
  }
}

export type CameraAlignment = { aligned: boolean; reason: "ok" | "angled" | "axial" | "unknown" };

// Whether the camera is roughly square to the athlete rather than shooting
// from an oblique angle -- an angled camera is the single biggest source of
// bad bar-path/velocity numbers this pipeline has no other way to correct
// for (parallax makes a straight bar path look like it drifted, and
// foreshortens real distance travelled, which throws off velocity and ROM
// together). Uses the world-landmark depth (z) gap between the two
// shoulders as a proxy: squared up to the camera, both shoulders sit at
// roughly the same distance from the lens; rotated even a modest amount,
// one shoulder measurably nears the camera while the other falls away.
// Compared against shoulder WIDTH (x), not an absolute distance, so this
// self-scales for however far back the athlete happens to be standing.
// Whether the athlete is side-on, facing the camera, or somewhere between.
//
// assessCameraAlignment below asks a narrower question -- "is the athlete squared up to the
// lens" -- and treats anything else as a fault. That is the right question for a front-view lift
// and precisely the wrong one for a side-view lift, which is nearly all of them: a correct side
// view puts one shoulder behind the other, so the shoulders stop being spread across the frame
// and the check reported "framing couldn't be confirmed" and docked the take. The correct camera
// position was scoring worse than a front view that cannot see bar drift at all.
//
// Measured as shoulder spread against torso length rather than any absolute distance, so it
// self-scales with how far back the athlete is standing. Facing the lens, biacromial breadth is
// comfortably wider than the shoulder-to-hip segment; side-on, the shoulders collapse onto each
// other while the torso keeps its length. Deliberately uses x and y only, no depth: on the 2D
// Vision path z is always zero, so anything reading it would silently classify every frame the
// same way.
export type SubjectFacing = "side_on" | "facing_camera" | "oblique" | "unknown";

const FACING_CAMERA_SHOULDER_RATIO = 0.7;
const SIDE_ON_SHOULDER_RATIO = 0.35;

export function assessSubjectFacing(worldLandmarks: Landmark[]): SubjectFacing {
  const lShoulder = worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lHip = worldLandmarks[POSE_LANDMARKS.LEFT_HIP];
  const rHip = worldLandmarks[POSE_LANDMARKS.RIGHT_HIP];
  if (!visible(lShoulder) || !visible(rShoulder) || !visible(lHip) || !visible(rHip)) {
    return "unknown";
  }
  const shoulderMidX = (lShoulder.x + rShoulder.x) / 2;
  const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
  const hipMidX = (lHip.x + rHip.x) / 2;
  const hipMidY = (lHip.y + rHip.y) / 2;
  const torsoLength = Math.hypot(shoulderMidX - hipMidX, shoulderMidY - hipMidY);
  if (!(torsoLength > 0)) return "unknown";

  // THE SPREAD IS MEASURED ACROSS THE BODY, NOT ACROSS THE IMAGE.
  //
  // Fitted 2026-10-06 -- fixed, rather, because there is no constant in it. This was
  // `Math.abs(lShoulder.x - rShoulder.x)`, the spread along the IMAGE's horizontal, held against
  // a torso length that is a length in any direction. On an upright athlete those are the same
  // thing, because the torso runs up the image and the shoulders run across it. **On a SUPINE
  // athlete the body's long axis is horizontal**, so every landmark error ALONG the body shows up
  // in x and is counted as shoulder breadth.
  //
  // Scott films every bench press from the side, and has done since the first one. The bench of
  // build 632 came back `subjectFacing: "facing_camera"` with the note about being filmed head-on
  // attached to it, which is simply not what happened -- and that wrong sentence was read as
  // evidence and cost an afternoon. The ratio it was reached by is the whole bug: a side-on
  // supine athlete must read `side_on`, and with the raw x-spread it cannot, whatever the
  // thresholds are set to.
  //
  // So the spread is the component PERPENDICULAR to the torso's own axis, which is what shoulder
  // breadth means in every posture and is unchanged on an upright athlete (there the torso axis
  // IS the image vertical, so the perpendicular component IS the x-spread, to floating point).
  // No threshold moves; FACING_CAMERA_SHOULDER_RATIO and SIDE_ON_SHOULDER_RATIO are what they
  // were. This is the third instance in three days of the same error class -- the Romanian
  // deadlift's height ruler (10-05) and the shoulder press's posture label (10-06) were both a
  // measurement that assumed an upright body -- and it is the first one fixed by making the
  // measurement rotation-invariant rather than by labelling the posture.
  const torsoAxisX = (shoulderMidX - hipMidX) / torsoLength;
  const torsoAxisY = (shoulderMidY - hipMidY) / torsoLength;
  const dx = lShoulder.x - rShoulder.x;
  const dy = lShoulder.y - rShoulder.y;
  // The perpendicular of (ax, ay) is (-ay, ax); the dot product is the across-body component.
  const shoulderSpread = Math.abs(dx * -torsoAxisY + dy * torsoAxisX);
  const ratio = shoulderSpread / torsoLength;
  if (ratio >= FACING_CAMERA_SHOULDER_RATIO) return "facing_camera";
  if (ratio <= SIDE_ON_SHOULDER_RATIO) return "side_on";
  return "oblique";
}

/** Does what the camera actually saw match what this lift needs?
 *
 * Returns null when it matches or cannot be judged, otherwise a short reason naming the problem
 * in the athlete's terms. The point is that "wrong angle" is not a degradation -- filming a
 * squat from the front does not make bar drift noisy, it makes it invisible, because the drift
 * that matters points straight at the lens. */
export function cameraViewMismatch(
  facing: SubjectFacing,
  expected: "side" | "front" | "either" | null,
): string | null {
  if (!expected || expected === "either") return null;
  if (facing === "unknown" || facing === "oblique") return null;
  if (expected === "side" && facing === "facing_camera") {
    // FROM BEHIND IS A REAL ANGLE, NOT A MISTAKE.
    //
    // Scott films his squats from behind: the bar is in clear view, so are both wrists and the
    // torso. This told him the lift "needs a side view" and that the drift "can't be measured at
    // all", which is wrong twice. Only FORWARD-AND-BACK drift points at the lens. Everything
    // vertical -- range of motion, rep timing, velocity, power -- is measured exactly as well
    // from here, and side-to-side drift and bar tilt are measured BETTER from here than from the
    // side, where one plate hides the other.
    //
    // The two shoulders spread wide whether the athlete is facing the camera or has their back
    // to it, so this cannot tell those apart and does not pretend to. What it can say is what
    // this framing costs, which is one axis, and it says that instead of condemning the take.
    return "Filmed head-on or from behind. Everything vertical is measured normally, and side-to-side bar drift and tilt are measured well from here, only forward-and-back drift points at the lens, so that one axis is not reported.";
  }
  if (expected === "front" && facing === "side_on") {
    return "This lift needs a front or back view. From the side, one arm or leg hides the other.";
  }
  return null;
}

export function assessCameraAlignment(worldLandmarks: Landmark[]): CameraAlignment {
  const lShoulder = worldLandmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  if (!visible(lShoulder) || !visible(rShoulder)) return { aligned: false, reason: "unknown" };
  const shoulderWidth = Math.abs(lShoulder.x - rShoulder.x);
  if (shoulderWidth < 0.05) return { aligned: false, reason: "unknown" };
  const depthGap = Math.abs(lShoulder.z - rShoulder.z);
  if (depthGap / shoulderWidth > 0.5) return { aligned: false, reason: "angled" };

  // A second, unrelated way to be misaligned that the shoulder check above
  // can't see: the camera pointed along the athlete's body -- filming a
  // bench press from the feet (or the head) instead of the side. Shoulders
  // can still sit level with each other in that framing (it isn't a
  // left/right rotation at all), but the body's whole length collapses
  // toward the lens instead of spreading across the frame, which is just as
  // fatal for bar-path/velocity accuracy: nearly all real motion becomes
  // toward/away from the camera, exactly where a single 2D camera has the
  // least ability to resolve position, and is the likeliest explanation for
  // wildly inflated velocity/drift numbers and flickering ("ghost") skeleton
  // detections. Ankle-to-shoulder is the longest stable segment available
  // (spans the whole body), compared as its own-plane spread (x/y -- however
  // that segment happens to be oriented in the image) against its depth (z)
  // spread: a good side view keeps that segment roughly in the camera's
  // image plane (small z change along its length); an axial shot points it
  // straight at the lens instead (z change dominates). No division needed
  // (and no risk of a div-by-zero on a compact pose) since both sides are
  // compared directly; the 0.2m floor on the depth term keeps ordinary pose
  // noise or a curled-up position from tripping this on their own.
  const lAnkle = worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
  if (visible(lAnkle) && visible(rAnkle)) {
    const ankleMidZ = (lAnkle.z + rAnkle.z) / 2;
    const shoulderMidZ = (lShoulder.z + rShoulder.z) / 2;
    const ankleMidX = (lAnkle.x + rAnkle.x) / 2;
    const ankleMidY = (lAnkle.y + rAnkle.y) / 2;
    const shoulderMidX = (lShoulder.x + rShoulder.x) / 2;
    const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
    const acrossFrame = Math.hypot(shoulderMidX - ankleMidX, shoulderMidY - ankleMidY);
    const towardCamera = Math.abs(shoulderMidZ - ankleMidZ);
    if (towardCamera > 0.2 && towardCamera > acrossFrame) {
      return { aligned: false, reason: "axial" };
    }
  }

  return { aligned: true, reason: "ok" };
}

/** The first frame of a take with a readable facing, or "unknown" when no frame had one.
 *
 * Frame 0 of a clip is usually untracked -- the athlete is walking in, the model has not
 * settled -- so pinning any per-take verdict on it answers "unknown" for good. Keep asking
 * until a frame answers. The FIRST answer is used rather than the most common one because the
 * camera does not move mid-set and the athlete's facing at the start of the set is the framing
 * the set was filmed in; a pivot at the end (racking the bar) should not re-classify it. */
export function subjectFacingFromFrames(frames: { worldLandmarks: Landmark[] }[]): SubjectFacing {
  for (const f of frames) {
    const facing = assessSubjectFacing(f.worldLandmarks);
    if (facing !== "unknown") return facing;
  }
  return "unknown";
}

/** The alignment reason for a path that has NO DEPTH -- the native 2D Vision path, where
 * visionJointsToWorldLandmarks fills z with 0.
 *
 * assessCameraAlignment reads z for both of its faults, so with z pinned to zero it can only
 * ever answer "ok" or "unknown", and it answers "unknown" precisely when the shoulders have
 * collapsed onto each other in x -- which is what a correct side view looks like. That is not
 * a real answer; it is the depth check reporting the absence of depth. This helper answers
 * the same question from what the 2D path CAN measure, the x/y-only facing read
 * (assessSubjectFacing), held against what the lift wants:
 *
 *   - the facing the lift wants                  -> "ok"
 *   - head-on for a side-view lift               -> "axial" (a legitimate angle that costs one
 *                                                  axis, exactly what "axial" already means to
 *                                                  computeRepTrustScores, which does not dock it)
 *   - oblique, or side-on for a front-view lift  -> "angled" (parallax, the fault "angled" names)
 *   - no readable shoulders and hips             -> "unknown"
 *
 * Chosen over making assessCameraAlignment return "unknown" whenever z is absent, because that
 * would be honest and useless: every native take would lose 10 trust points for "framing
 * couldn't be confirmed" when the framing could be confirmed from x and y alone. */
export function alignmentReasonWithoutDepth(
  facing: SubjectFacing,
  expected: "side" | "front" | "either" | null,
): CameraAlignment["reason"] {
  if (facing === "unknown") return "unknown";
  if (!expected || expected === "either") return "ok";
  if (expected === "side") {
    if (facing === "side_on") return "ok";
    if (facing === "facing_camera") return "axial";
    return "angled";
  }
  return facing === "facing_camera" ? "ok" : "angled";
}

/** THE CORRECT CAMERA ANGLE MUST NOT SCORE WORSE THAN THE WRONG ONE.
 *
 * assessCameraAlignment asks whether the athlete is squared up to the lens, which is false by
 * definition when they are side-on -- so the one camera position nearly every barbell lift
 * requires scored worse than a front view that cannot see bar drift at all. On the native path
 * that read "unknown" and cost 10 trust points; on the web path, where z is real, it read
 * "angled" and cost 15. When the lift wants a side view and the footage IS a side view (by the
 * separate x/y facing reader, never by the reader that produced the fault), that is confirmed
 * framing, not unconfirmed. Both tracker dialogs pass their alignment reason through here;
 * side-view-is-not-a-framing-fault.test.ts scans both for the call. */
export function trustAlignmentReason(
  alignmentReason: CameraAlignment["reason"] | null,
  facing: SubjectFacing,
  expected: "side" | "front" | "either" | null,
): CameraAlignment["reason"] | null {
  if (expected === "side" && facing === "side_on") return "ok";
  return alignmentReason;
}

// The tracked point for "jump" mode -- the ankle midpoint rather than the
// wrist midpoint, since a jump has no implement to follow and the ankle
// joint is the cleanest ground-contact proxy available from the skeleton
// (it barely moves vertically until push-off, unlike the hip or knee,
// which shift throughout the crouch). See jump-tracking.ts for how this
// point's trace becomes flight time, height, and distance.
export function deriveJumpPoint(worldLandmarks: Landmark[]): WorldPoint | null {
  return averageWorldPoint([worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE], worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE]]);
}

// The hip midpoint, for the countermovement on a jump (see jump-tracking.ts's
// measureCountermovement). The ankle trace above says when the feet left the floor; it barely
// moves during the loading dip, which happens at the hip. A sensor clipped to the hip (the OVR
// on a finger with hands on hips, 2026-10-01) reads this point.
export function deriveHipPoint(worldLandmarks: Landmark[]): WorldPoint | null {
  return averageWorldPoint([worldLandmarks[POSE_LANDMARKS.LEFT_HIP], worldLandmarks[POSE_LANDMARKS.RIGHT_HIP]]);
}

// Each wrist's own real-world position, independent of deriveBarPoint's
// averaged midpoint -- lets the caller track left/right separately for an
// asymmetry view instead of only the combined bar path.
export function deriveWristPoints(
  worldLandmarks: Landmark[],
): { left: WorldPoint | null; right: WorldPoint | null } {
  const left = worldLandmarks[POSE_LANDMARKS.LEFT_WRIST];
  const right = worldLandmarks[POSE_LANDMARKS.RIGHT_WRIST];
  return {
    left: visible(left) ? { x: left.x, y: left.y, z: left.z } : null,
    right: visible(right) ? { x: right.x, y: right.y, z: right.z } : null,
  };
}

// Angle in degrees at vertex `b`, given three normalized-space points.
// Exported for joint-angles.ts (the video-review angle tool) -- everything
// else in this file only ever needs the inside angle these callers already
// compute, but a manually-placed or tapped-joint angle measurement wants the
// exact same math the rest of the pipeline already trusts.
export function angleAtVertex(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const dot = v1.x * v2.x + v1.y * v2.y;
  const mag1 = Math.hypot(v1.x, v1.y);
  const mag2 = Math.hypot(v2.x, v2.y);
  if (mag1 === 0 || mag2 === 0) return 180;
  const cos = Math.min(1, Math.max(-1, dot / (mag1 * mag2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

// Same 3-point inside-angle formula as angleAtVertex, but for real-world
// (meters) points instead of normalized image-space ones -- angleAtVertex's
// dot-product math mixes an x-component and a y-component exactly the way
// the torso-lean/bar-tilt calculations above used to, so it's just as
// exposed to portrait video's aspect-ratio distortion for ANY joint angle,
// not only "angle from vertical." angleAtVertex itself stays as-is (it's
// shared with joint-angles.ts's fully free-form tap-anywhere tool, which
// measures points that were never real body landmarks in the first place --
// see that file's own comment), but every joint angle actually measured off
// the skeleton -- automated knee angle below, and the tap-a-joint tool's
// preset joints -- needs this version instead.
export function worldAngleAtVertex(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  const v2 = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
  const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
  const mag1 = Math.hypot(v1.x, v1.y, v1.z);
  const mag2 = Math.hypot(v2.x, v2.y, v2.z);
  if (mag1 === 0 || mag2 === 0) return 180;
  const cos = Math.min(1, Math.max(-1, dot / (mag1 * mag2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

// Nth percentile (0-1) of a numeric array -- used wherever a single
// misdetected frame could otherwise dominate a min/max reduction taken
// across many frames: a knee/hip/ankle triple briefly reading as nearly
// collinear, a torso or bar-tilt angle spiking for one bad frame. Unmoved
// by the one or two worst samples in an otherwise-clean rep/set, the same
// reasoning bar-tracking.ts's robustPeakSpeed and barPathDeviationCm
// already use for the equivalent position/velocity failure mode. Exported
// for sprint-tracking.ts/mechanics-tracking.ts, whose own fault/metric
// calculations used to take a raw max/min straight off every frame with no
// such protection -- the same single-bad-frame vulnerability this function
// was written to close here, just not yet closed there.
export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

// Knee angle(s) visible in a single frame (0, 1, or 2 -- whichever legs are
// in frame), shared by detectFormFaults (aggregates across a whole set) and
// computeRepDepths (aggregates within one rep's time window). Takes world
// landmarks, not image-space -- see worldAngleAtVertex's own comment for
// why a knee's real inside angle needs the same fix torso lean/bar tilt got.
// Exported so mechanics-tracking.ts can reuse it for a jump shot's
// knee-bend load depth, the same generic joint-angle reasoning as
// worldAngleAtVertex itself.
export function frameKneeAngles(worldLm: Landmark[]): number[] {
  const angles: number[] = [];
  const lHip = worldLm[POSE_LANDMARKS.LEFT_HIP];
  const rHip = worldLm[POSE_LANDMARKS.RIGHT_HIP];
  const lKnee = worldLm[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = worldLm[POSE_LANDMARKS.RIGHT_KNEE];
  const lAnkle = worldLm[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = worldLm[POSE_LANDMARKS.RIGHT_ANKLE];
  if (visible(lHip) && visible(lKnee) && visible(lAnkle)) angles.push(worldAngleAtVertex(lHip, lKnee, lAnkle));
  if (visible(rHip) && visible(rKnee) && visible(rAnkle)) angles.push(worldAngleAtVertex(rHip, rKnee, rAnkle));
  return angles;
}

// Deepest (smallest) knee angle reached within each rep's time window --
// the per-rep companion to the set-wide "shallow_depth" fault, so depth
// consistency across a set (creeping shallower as fatigue sets in) is
// visible rep-by-rep instead of only as one worst-case flag for the set.
// Returns null for a rep where no leg was in frame for its whole window.
export function computeRepDepths(
  frames: PoseFrame[],
  repWindows: { startT: number; endT: number }[],
): (number | null)[] {
  return repWindows.map(({ startT, endT }) => {
    const angles: number[] = [];
    for (const frame of frames) {
      if (frame.t < startT || frame.t > endT) continue;
      angles.push(...frameKneeAngles(frame.worldLandmarks));
    }
    if (angles.length === 0) return null;
    // 5th percentile, not a raw min -- see percentile's own comment: a
    // single misdetected frame reading as a near-0deg knee angle isn't
    // real anatomy, and shouldn't get to define the whole rep's depth.
    return Math.round(percentile(angles, 0.05));
  });
}

// Knee angle(s) kept per-side rather than pooled -- the leg-drive-asymmetry
// companion to frameKneeAngles above, which deliberately discards which leg
// a given angle came from. Same world-landmark reasoning as frameKneeAngles.
function frameKneeAnglesBySide(worldLm: Landmark[]): { left: number | null; right: number | null } {
  const lHip = worldLm[POSE_LANDMARKS.LEFT_HIP];
  const rHip = worldLm[POSE_LANDMARKS.RIGHT_HIP];
  const lKnee = worldLm[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = worldLm[POSE_LANDMARKS.RIGHT_KNEE];
  const lAnkle = worldLm[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = worldLm[POSE_LANDMARKS.RIGHT_ANKLE];
  return {
    left: visible(lHip) && visible(lKnee) && visible(lAnkle) ? worldAngleAtVertex(lHip, lKnee, lAnkle) : null,
    right: visible(rHip) && visible(rKnee) && visible(rAnkle) ? worldAngleAtVertex(rHip, rKnee, rAnkle) : null,
  };
}

// Hip angle (shoulder-hip-knee, the trunk-to-thigh angle), per side -- one joint up the leg chain
// from frameKneeAnglesBySide above, same worldAngleAtVertex math. Not wired into any fault
// threshold yet; exists so chainConsistencyPenalty below has a real hip reading to cross-check
// the knee against, the same "hip-knee-ankle should move together" reasoning this session's own
// kinetic-chain discussion settled on.
function frameHipAnglesBySide(worldLm: Landmark[]): { left: number | null; right: number | null } {
  const lShoulder = worldLm[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLm[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lHip = worldLm[POSE_LANDMARKS.LEFT_HIP];
  const rHip = worldLm[POSE_LANDMARKS.RIGHT_HIP];
  const lKnee = worldLm[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = worldLm[POSE_LANDMARKS.RIGHT_KNEE];
  return {
    left: visible(lShoulder) && visible(lHip) && visible(lKnee) ? worldAngleAtVertex(lShoulder, lHip, lKnee) : null,
    right: visible(rShoulder) && visible(rHip) && visible(rKnee) ? worldAngleAtVertex(rShoulder, rHip, rKnee) : null,
  };
}

// Ankle angle (knee-ankle-foot, dorsi/plantarflexion) per side -- the third leg-chain joint,
// completing hip-knee-ankle.
function frameAnkleAnglesBySide(worldLm: Landmark[]): { left: number | null; right: number | null } {
  const lKnee = worldLm[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = worldLm[POSE_LANDMARKS.RIGHT_KNEE];
  const lAnkle = worldLm[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = worldLm[POSE_LANDMARKS.RIGHT_ANKLE];
  const lFoot = worldLm[POSE_LANDMARKS.LEFT_FOOT_INDEX];
  const rFoot = worldLm[POSE_LANDMARKS.RIGHT_FOOT_INDEX];
  return {
    left: visible(lKnee) && visible(lAnkle) && visible(lFoot) ? worldAngleAtVertex(lKnee, lAnkle, lFoot) : null,
    right: visible(rKnee) && visible(rAnkle) && visible(rFoot) ? worldAngleAtVertex(rKnee, rAnkle, rFoot) : null,
  };
}

// Elbow angle (shoulder-elbow-wrist) per side -- the arm chain's equivalent of knee angle.
function frameElbowAnglesBySide(worldLm: Landmark[]): { left: number | null; right: number | null } {
  const lShoulder = worldLm[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLm[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lElbow = worldLm[POSE_LANDMARKS.LEFT_ELBOW];
  const rElbow = worldLm[POSE_LANDMARKS.RIGHT_ELBOW];
  const lWrist = worldLm[POSE_LANDMARKS.LEFT_WRIST];
  const rWrist = worldLm[POSE_LANDMARKS.RIGHT_WRIST];
  return {
    left: visible(lShoulder) && visible(lElbow) && visible(lWrist) ? worldAngleAtVertex(lShoulder, lElbow, lWrist) : null,
    right: visible(rShoulder) && visible(rElbow) && visible(rWrist) ? worldAngleAtVertex(rShoulder, rElbow, rWrist) : null,
  };
}

// Shoulder angle (elbow-shoulder-hip) per side -- the arm chain's proximal joint, completing
// shoulder-elbow-wrist the same way hip completes hip-knee-ankle for the leg.
function frameShoulderAnglesBySide(worldLm: Landmark[]): { left: number | null; right: number | null } {
  const lElbow = worldLm[POSE_LANDMARKS.LEFT_ELBOW];
  const rElbow = worldLm[POSE_LANDMARKS.RIGHT_ELBOW];
  const lShoulder = worldLm[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = worldLm[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lHip = worldLm[POSE_LANDMARKS.LEFT_HIP];
  const rHip = worldLm[POSE_LANDMARKS.RIGHT_HIP];
  return {
    left: visible(lElbow) && visible(lShoulder) && visible(lHip) ? worldAngleAtVertex(lElbow, lShoulder, lHip) : null,
    right: visible(rElbow) && visible(rShoulder) && visible(rHip) ? worldAngleAtVertex(rElbow, rShoulder, rHip) : null,
  };
}

// Wrist angle (elbow-wrist-index), completing the arm chain's third joint the same way ankle
// (knee-ankle-foot) completes the leg chain -- LEFT/RIGHT_INDEX are real landmarks in this
// skeleton (see POSE_LANDMARKS), just never used for an angle vertex until now.
function frameWristAnglesBySide(worldLm: Landmark[]): { left: number | null; right: number | null } {
  const lElbow = worldLm[POSE_LANDMARKS.LEFT_ELBOW];
  const rElbow = worldLm[POSE_LANDMARKS.RIGHT_ELBOW];
  const lWrist = worldLm[POSE_LANDMARKS.LEFT_WRIST];
  const rWrist = worldLm[POSE_LANDMARKS.RIGHT_WRIST];
  const lIndex = worldLm[POSE_LANDMARKS.LEFT_INDEX];
  const rIndex = worldLm[POSE_LANDMARKS.RIGHT_INDEX];
  return {
    left: visible(lElbow) && visible(lWrist) && visible(lIndex) ? worldAngleAtVertex(lElbow, lWrist, lIndex) : null,
    right: visible(rElbow) && visible(rWrist) && visible(rIndex) ? worldAngleAtVertex(rElbow, rWrist, rIndex) : null,
  };
}

// How much a rep's kinetic chain should dock a trust score for looking internally inconsistent --
// see this session's own "how does it all work in unison" discussion: a real per-point Vision
// confidence can stay deceptively high on a landmark that's still tracking the wrong local
// feature (a brief occlusion, a misdetection), so a joint moving noticeably less than its
// immediate neighbors in the same chain during the same rep window is a stronger tell than any
// single joint's own confidence score. This stays a coarse "did every joint in the chain show
// SOME real motion" gate rather than a precise inter-joint correlation model -- an actual
// biomechanical correlation threshold would need real reference footage this sandbox doesn't
// have (same honest-uncertainty stance as every other untuned constant in this pipeline).
const MIN_CHAIN_JOINT_RANGE_DEG = 8;
// A chain joint's range needs to fall at least this far below its most-mobile neighbor before
// it's flagged as suspiciously still, rather than ordinary rep-to-rep variation in how much any
// one joint contributes.
const CHAIN_RANGE_RATIO_FLOOR = 0.25;

export function chainConsistencyPenalty(
  frames: PoseFrame[],
  startT: number,
  endT: number,
  chain: "leg" | "arm",
): { penalty: number; note: string | null } {
  const anglesBySide: { name: string; bySide: (worldLm: Landmark[]) => { left: number | null; right: number | null } }[] =
    chain === "leg"
      ? [
          { name: "hip", bySide: frameHipAnglesBySide },
          { name: "knee", bySide: frameKneeAnglesBySide },
          { name: "ankle", bySide: frameAnkleAnglesBySide },
        ]
      : [
          { name: "shoulder", bySide: frameShoulderAnglesBySide },
          { name: "elbow", bySide: frameElbowAnglesBySide },
          { name: "wrist", bySide: frameWristAnglesBySide },
        ];

  const windowFrames = frames.filter((f) => f.t >= startT && f.t <= endT);
  if (windowFrames.length < 4) return { penalty: 0, note: null };

  const ranges = anglesBySide
    .map(({ name, bySide }) => {
      const values: number[] = [];
      for (const f of windowFrames) {
        const { left, right } = bySide(f.worldLandmarks);
        if (left != null) values.push(left);
        if (right != null) values.push(right);
      }
      if (values.length < 4) return null;
      return { name, range: Math.max(...values) - Math.min(...values) };
    })
    .filter((r): r is { name: string; range: number } => r != null);

  if (ranges.length < 2) return { penalty: 0, note: null };

  const maxRange = Math.max(...ranges.map((r) => r.range));
  if (maxRange < MIN_CHAIN_JOINT_RANGE_DEG) return { penalty: 0, note: null };

  const stillJoints = ranges.filter(
    (r) => r.range < MIN_CHAIN_JOINT_RANGE_DEG && r.range / maxRange < CHAIN_RANGE_RATIO_FLOOR,
  );
  if (stillJoints.length === 0) return { penalty: 0, note: null };

  return {
    penalty: Math.min(20, stillJoints.length * 10),
    note: `${stillJoints.map((j) => j.name).join("/")} showed little motion while other joints in the same chain moved a lot, possible tracking glitch`,
  };
}

export type LegDriveAsymmetry = {
  leftDriveDegPerSec: number;
  rightDriveDegPerSec: number;
  asymmetryPercent: number;
  dominantSide: "left" | "right";
};

// A rep's drive phase needs at least this much clean per-side data to trust
// a rate off it -- a shorter window makes tiny pose-noise jitter look like a
// huge angular velocity.
// Milliseconds, like every other timestamp in this pipeline (see
// detectThrowReps' own comment): both callers build PoseFrame.t from
// performance.now() deltas or a native frame timestamp in ms, so comparing
// a raw frame-to-frame delta against a value in seconds both defeated this
// guard (any window at all cleared 0.15) and made the reported deg/sec
// rates 1000x too small, which rounded every one of them to 0.
const MIN_DRIVE_DURATION_MS = 150;

// How much harder one leg drove than the other during each rep's concentric
// (standing-up) phase, for bilateral lower-body lifts -- reuses the same
// hip-knee-ankle angle computeRepDepths already tracks, but keeps left and
// right separate through the drive instead of pooling them, since a real
// strength imbalance shows up as one knee extending measurably faster than
// the other on the way up, not as a difference in how deep either one got.
// Each rep window is the same whole-rep {startT, endT} computeRepDepths
// takes; the concentric-only sub-window is found here by locating the
// window's deepest (pooled) knee angle and measuring drive from there to
// the window's end.
// Returns null for a rep without enough clean per-side data to trust a
// comparison -- same "no number beats a fake-confident one" stance as
// computeForceVelocityProfile.
export function computeLegDriveAsymmetry(
  frames: PoseFrame[],
  repWindows: { startT: number; endT: number }[],
): (LegDriveAsymmetry | null)[] {
  return repWindows.map(({ startT, endT }) => {
    const windowFrames = frames.filter((f) => f.t >= startT && f.t <= endT);
    if (windowFrames.length < 4) return null;

    let bottomIdx = 0;
    let bottomAngle = Infinity;
    windowFrames.forEach((frame, i) => {
      for (const angle of frameKneeAngles(frame.worldLandmarks)) {
        if (angle < bottomAngle) {
          bottomAngle = angle;
          bottomIdx = i;
        }
      }
    });
    const driveFrames = windowFrames.slice(bottomIdx);

    const left: { t: number; angle: number }[] = [];
    const right: { t: number; angle: number }[] = [];
    for (const frame of driveFrames) {
      const sides = frameKneeAnglesBySide(frame.worldLandmarks);
      if (sides.left != null) left.push({ t: frame.t, angle: sides.left });
      if (sides.right != null) right.push({ t: frame.t, angle: sides.right });
    }
    if (left.length < 3 || right.length < 3) return null;

    const leftDurationMs = left[left.length - 1].t - left[0].t;
    const rightDurationMs = right[right.length - 1].t - right[0].t;
    if (leftDurationMs < MIN_DRIVE_DURATION_MS || rightDurationMs < MIN_DRIVE_DURATION_MS) return null;

    const leftRate = (left[left.length - 1].angle - left[0].angle) / (leftDurationMs / 1000);
    const rightRate = (right[right.length - 1].angle - right[0].angle) / (rightDurationMs / 1000);
    // Only a genuine drive (knee opening up) on both sides is comparable --
    // a rate at or below zero means the window missed the concentric phase
    // (pose noise, mistimed rep boundary) rather than a real slow leg.
    if (leftRate <= 0 || rightRate <= 0) return null;

    const faster = Math.max(leftRate, rightRate);
    const slower = Math.min(leftRate, rightRate);
    return {
      leftDriveDegPerSec: Math.round(leftRate),
      rightDriveDegPerSec: Math.round(rightRate),
      asymmetryPercent: Math.round(((faster - slower) / faster) * 100),
      dominantSide: leftRate > rightRate ? "left" : "right",
    } satisfies LegDriveAsymmetry;
  });
}

export type LandingAsymmetryEntry = {
  // Which foot's ankle touched down first -- "even" when both land within
  // MIN_TRUSTWORTHY_LANDING_OFFSET_MS of each other (not trustworthy as a
  // real lead, just per-frame sampling noise).
  leadingFoot: "left" | "right" | "even";
  timingOffsetMs: number;
};

// Comfortably above one frame's worth of timing noise at a real-time
// tracked frame rate -- a smaller gap than this isn't trustworthy as "one
// foot actually landed first" rather than sampling jitter.
const MIN_TRUSTWORTHY_LANDING_OFFSET_MS = 30;

// Per-foot ground-contact timing around a jump's own detected landing
// moment (JumpRep.landingT, itself measured off the COMBINED ankle
// midpoint -- see jump-tracking.ts's takeoff/landing state machine) --
// a direct read on whether the athlete favors one leg on landing, the
// companion question to computeLegDriveAsymmetry's "which leg drives
// harder" for the concentric phase of a squat. Touchdown for a single
// ankle is that ankle's own local Y MAXIMUM within the window (world-Y
// increases toward the ground, same convention this file's torso-lean/
// bar-tilt math already uses -- see worldVerticalSign's own comment): the
// foot descends until ground contact stops it, so the highest raw Y value
// it reaches in the window is the moment it actually landed.
//
// Only genuinely trustworthy with real per-frame 3D ankle positions --
// MediaPipe's are noisy enough at typical frame rates that a small timing
// offset between two ankles is mostly sensor jitter, not a real lead.
// ARKit's tracked joints make this a real signal for the first time (see
// ArJumpTrackerDialog's own comment on where this gets wired in).
export function computeLandingAsymmetry(
  frames: PoseFrame[],
  landings: { landingT: number }[],
  // How far around landingT to search for each ankle's own local max --
  // wide enough to catch a foot that touches down slightly before/after
  // the combined trace's own detected landing moment, tight enough to stay
  // within this landing, not spill into the next rep's.
  windowMs = 250,
): (LandingAsymmetryEntry | null)[] {
  return landings.map(({ landingT }) => {
    const windowFrames = frames.filter((f) => f.t >= landingT - windowMs && f.t <= landingT + windowMs);
    if (windowFrames.length < 4) return null;

    let leftMaxY = -Infinity;
    let leftMaxT = 0;
    let rightMaxY = -Infinity;
    let rightMaxT = 0;
    for (const frame of windowFrames) {
      const left = frame.worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE];
      const right = frame.worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE];
      if (visible(left) && left.y > leftMaxY) {
        leftMaxY = left.y;
        leftMaxT = frame.t;
      }
      if (visible(right) && right.y > rightMaxY) {
        rightMaxY = right.y;
        rightMaxT = frame.t;
      }
    }
    if (leftMaxY === -Infinity || rightMaxY === -Infinity) return null;

    const offsetMs = Math.round(rightMaxT - leftMaxT);
    if (Math.abs(offsetMs) < MIN_TRUSTWORTHY_LANDING_OFFSET_MS) {
      return { leadingFoot: "even", timingOffsetMs: 0 };
    }
    return {
      leadingFoot: offsetMs > 0 ? "left" : "right",
      timingOffsetMs: Math.abs(offsetMs),
    };
  });
}

export type FormFault = {
  code:
    | "shallow_depth"
    | "knee_valgus"
    | "forward_lean"
    | "bar_path_drift"
    | "bar_tilt"
    | "grip_shift"
    | "pelvic_drop"
    | "ankle_mobility_limit"
    | "arm_fallout"
    | "thoracic_extension_loss"
    | "lockout_symmetry"
    | "lockout_lean";
  label: string;
};

/** WHY A FAULT FIRED, OR WHY IT DID NOT. Diagnostics only -- nothing here reaches an athlete.
 *
 * Added 2026-10-06, after a calibration session in which three of the four fixes needed numbers
 * the export did not carry and had to be reconstructed by arithmetic across nine takes. A fault
 * shipped as `{code, label}` -- a sentence with none of its inputs. "Bar tilted ~28 degrees"
 * said nothing about what 28 was measured from, what it was judged against, or that the phone's
 * roll was -2.9 and the grip line was already 15.8 degrees off square.
 *
 * TWO THINGS, AND THE SECOND IS THE ONE THAT WAS MISSING ENTIRELY:
 *
 *  - A fault that FIRED records what it measured and what it was judged against, so a threshold
 *    can be refitted from takes rather than from argument.
 *  - A fault that was SUPPRESSED records that it was, and why. This pipeline now withholds two
 *    coaching claims on purpose -- the grip-span floor and the perspective stand-down -- and
 *    without this a withheld claim and an absent problem look identical in every export. That is
 *    the same complaint CLAUDE.md makes about overwatch: a guard that cannot be shown to have
 *    fired is a guard nobody can tune. It applies at least as hard to a guard that silences
 *    something.
 *
 * `inputs` carries the other measurements the decision read, so a correlation that took a
 * spreadsheet across nine takes is readable on one. */
export type FormFaultEvidence = {
  code: FormFault["code"];
  /** Did the athlete see a sentence for this? */
  fired: boolean;
  /** The number the rule read, in the rule's own units (degrees, cm, a ratio). */
  measured: number | null;
  /** The number it was judged against. */
  threshold: number | null;
  /** Set only when `fired` is false AND the rule would otherwise have fired: why it was held
   *  back. Absent on a fault that simply had nothing to report. */
  suppressedBecause?:
    | "grip_span_too_short"
    | "perspective_rotates_the_grip"
    | "no_samples"
    | "movement_is_a_hinge";
  /** Whatever else the decision read. Free-form on purpose: a rule's inputs differ per rule, and
   *  a fixed shape here would be edited every time one is. */
  inputs?: Record<string, number | string | null>;
};

// Heuristic biomechanics over a whole tracked set, not a single frame --
// these fire on the WORST point observed across the set (e.g. the most
// caved-in a knee got on any rep), so a single sloppy rep among five clean
// ones still gets flagged. Deliberately conservative: only checks that are
// broadly applicable (or explicitly gated off when the movement pattern
// doesn't apply) so this never nags about a fault that doesn't make sense
// for the exercise being tracked.
// The only movementType values (see exercises.movementType) a knee-angle
// fault ever makes sense for -- a Press, Pull, Push, Carry, etc. can jitter
// past the raw knee-ROM heuristic below from pose noise alone (especially
// lying on a bench, where the knee-angle estimate is least reliable) with
// the knees never actually doing anything, and a "knees caving in" flag on
// a bench press is just wrong regardless of what the numbers say. Exported
// so bar-tracker-dialog.tsx can gate loading the (separate, second-model)
// ROI landmarker off the same list -- knee/hip/ankle refinement is only
// ever useful for the same movements this already gates knee faults to.
export const LOWER_BODY_MOVEMENT_TYPES = new Set(["Squat", "Hinge", "Lunge"]);

// A HINGE IS NOT A SHALLOW SQUAT.
//
// The set above answers "are the legs doing work here", which is the right
// question for loading the ROI landmarker and for the knee/hip faults that
// describe the legs. It is the WRONG question for the two faults whose
// SENTENCE assumes a squat pattern:
//
//   "knees only reached ~148 degrees, aim to break parallel"
//   "excessive forward lean (~N degrees from vertical) at the bottom"
//
// Both are correct coaching for a squat or a lunge and both are backwards for
// a hinge, where soft knees and a folded torso ARE the movement. Scott's
// Romanian Deadlift, 2026-10-08, 135lb x 5: the app told him his knees only
// reached ~148deg and to break parallel, on a lift whose own library
// instruction reads "Soft knees, push hips back". 148deg is a correct RDL.
// There is no parallel on an RDL to break, and an athlete who followed that
// cue would turn the lift into a bad squat.
//
// Third instance of one error class in four days -- the RDL's height ruler
// (2026-10-05) and the shoulder press's seated label (2026-10-06) were both a
// hinge or a posture being judged by a standing-squat assumption. The other
// three lower-body faults (knee valgus, pelvic drop, heel rise) describe
// something real on a hinge too and keep the wider gate; only the two whose
// words contradict the movement are narrowed here.
//
// NOT a per-lift number (see CLAUDE.md, "what its own numbers means"): nothing
// here is fitted and nothing could be fitted from one take. It is a rule about
// which sentence belongs to which movement pattern, so it stays shared and
// every hinge in the library gets it at once.
export const SQUAT_PATTERN_MOVEMENT_TYPES = new Set(["Squat", "Lunge"]);

// "Tilt" and "drifted off a straight line" only describe something real when
// both hands share one rigid implement -- for anything else (dumbbells,
// bodyweight, bands, machines with independent handles) each hand moves on
// its own, so the wrist-midpoint math just reports normal independent arm
// motion as if it were a fault. Same Barbell/Trap Bar convention
// workout.tsx's usesPlateCalc already uses for "this has plates to load."
const SHARED_BAR_EQUIPMENT = new Set(["Barbell", "Trap Bar"]);

// Exported so callers (the live tilt overlay, the review screen's "Bar Path
// Deviation" vs. "Hand Path Deviation" label) can apply the same gate
// detectFormFaults uses below, without duplicating the equipment list.
export function usesSharedBarEquipment(equipment?: string | null): boolean {
  return !!equipment && SHARED_BAR_EQUIPMENT.has(equipment);
}

// The five numbers detectFormFaults judges against, previously hardcoded
// inline. Field names match shared/schema.ts's movementProfiles columns
// exactly, so a fetched MovementProfile row can be passed straight in as
// overrides with no adapter -- a null field there means "use this default."
export interface FormFaultThresholds {
  minKneeAngleDeg: number;
  valgusRatioMin: number;
  maxTorsoLeanDeg: number;
  barPathDeviationMaxCm: number;
  barTiltMaxDeg: number;
}

const DEFAULT_FORM_FAULT_THRESHOLDS: FormFaultThresholds = {
  minKneeAngleDeg: 100,
  valgusRatioMin: 0.75,
  maxTorsoLeanDeg: 45,
  barPathDeviationMaxCm: 8,
  barTiltMaxDeg: 7,
};

// Every field on a MovementProfile is nullable (null = "use the default"),
// so this can't just be a spread -- an explicit null in overrides would
// otherwise clobber the default it's supposed to fall back to.
function resolveFormFaultThresholds(
  overrides?: Partial<Record<keyof FormFaultThresholds, number | null>> | null,
): FormFaultThresholds {
  if (!overrides) return DEFAULT_FORM_FAULT_THRESHOLDS;
  const resolved = { ...DEFAULT_FORM_FAULT_THRESHOLDS };
  for (const key of Object.keys(DEFAULT_FORM_FAULT_THRESHOLDS) as (keyof FormFaultThresholds)[]) {
    const value = overrides[key];
    if (value != null) resolved[key] = value;
  }
  return resolved;
}

// See the tilt block inside detectFormFaults. Roughly: 4px of wrist jitter over this span is
// about 2 degrees, comfortably inside any tilt threshold worth reporting.
export const MIN_TILT_GRIP_SPAN_PX = 110;

/** How far the grip line may sit from square before its angle is read as the viewing geometry
 *  rather than as the bar.
 *
 *  MEASURED, not guessed. On the 2026-10-06 session the phone's roll was between -0.7 and -3.4
 *  degrees on all twelve takes -- level, every one -- while `gripAxisFromVerticalDeg` read 9.9,
 *  11, 15.8, 17.7, 19.4, 23.8, 33.3, 39.7 and 52.6. None of that rotation is roll, so all of it
 *  is perspective, and the tilt fault fired on three of those takes at 20, 22, 28 and 29 degrees
 *  "toward the left arm". Set 9 beside the OVR (build 575) is the controlled case: phone upright,
 *  bar going straight up and down, grip line 28 degrees off square.
 *
 *  The effective floor is this OR the fault's own threshold, whichever is higher -- see the use
 *  site. Recorded per take so a sensor-paired set can revise it. */
export const MIN_PERSPECTIVE_GRIP_ROTATION_DEG = 8;

/** Mirrors bar-tracking.ts's MAX_ROLL_FOR_IMAGE_VERTICAL_DEG. It lives twice rather than being
 *  imported because bar-tracking.ts is the heavier module and pose-tracking.ts is loaded by the
 *  live path; `the-tilt-fault-knows-where-down-is.test.ts` asserts the two are equal, the same
 *  change-one-change-both arrangement the Swift arbiter port uses. Both mean the one thing: the
 *  roll below which the image vertical IS gravity. */
export const MAX_ROLL_FOR_LEVEL_PHONE_DEG = 15;

export function detectFormFaults(
  frames: PoseFrame[],
  barPathDeviationCm: number,
  // "jump" landings/crouches are a different judgment call than a squat's:
  // a shallow countermovement is normal (even correct) for a vertical
  // jump, and there's no bar to drift off a straight line -- horizontal
  // travel during a jump might just be an intentional broad jump. Valgus
  // and forward-lean still apply to a jump's landing mechanics, so those
  // stay on regardless of context.
  context: "lift" | "jump" = "lift",
  // The tracked exercise's movementType, when known -- the primary gate for
  // whether lower-body checks apply at all. Left undefined by any caller
  // that doesn't have it (falls back to the ROM heuristic alone, the prior
  // behavior) rather than required, so this can be threaded through
  // gradually without breaking existing callers.
  movementType?: string | null,
  // The tracked exercise's equipment string, when known -- gates tilt/
  // path-drift off entirely for non-barbell equipment (see
  // SHARED_BAR_EQUIPMENT above). Left undefined by any caller that doesn't
  // have it, same gradual-threading reasoning as movementType.
  equipment?: string | null,
  // Already-fused tilt readings from live tracking (bar-tracker-dialog.tsx
  // runs a left AND a right implement tracker, each corroborated against
  // its own wrist, and computes tilt from those two fused points every
  // frame -- see leftImplementTrackerRef's own comment). When provided,
  // used INSTEAD of recomputing tilt from these frames' raw, single-source
  // wrist landmarks below, so the SAVED fault benefits from the same
  // cross-corroborated signal the live readout already does, rather than
  // a strictly worse one. Left undefined by any caller that doesn't have
  // it (falls back to the frame-by-frame raw computation, the prior
  // behavior) -- this can be threaded through gradually the same way
  // movementType/equipment were.
  precomputedTiltDegrees?: number[],
  // Lateral (x-only) separation between the same two fused left/right grip
  // points, in meters, one reading per tracked frame -- lets a genuine
  // regrip (hand sliding to a new position on the bar mid-set) surface as
  // its own fault instead of silently changing what "the grip" means
  // partway through a set. No raw-landmark fallback exists for this one
  // (it's new, not a replacement for prior behavior), so it's simply
  // skipped when not provided.
  gripWidthReadings?: number[],
  // Same rep windows summarizeTrackedSet's own repBreakdown already
  // establishes -- see bar-tracking.ts's summarizeTrackedSet for the full
  // reasoning (this is the identical problem, just for per-frame faults
  // instead of the aggregate bar-path deviation). `frames` spans the whole
  // Start Set-to-Stop Set window, including stepping back out of the rack
  // before the first rep and bending down to re-rack after the last one --
  // real motion, but not a rep, and a re-rack's forward bend easily clears
  // this function's own forward_lean threshold on its own. Left undefined
  // by any caller that doesn't have rep windows yet (falls back to every
  // frame, the prior behavior) -- same gradual-threading pattern as
  // movementType/equipment above.
  repWindows?: { startT: number; endT: number }[],
  // The active MovementProfile for movementType, when one's been applied --
  // undefined/null for everyone else, which resolves to the same defaults
  // this always used. See resolveFormFaultThresholds above.
  thresholdOverrides?: Partial<Record<keyof FormFaultThresholds, number | null>> | null,
  // How far apart the two grips were in the image, in pixels, for this take -- the denominator
  // the tilt angle is computed from. See the tilt block's own comment: below a floor the angle
  // is noise, and a coaching claim built on noise is worse than none. Undefined leaves the
  // behaviour exactly as it was, so no existing caller changes.
  tiltGripSpanPx?: number | null,
  // WHERE DOWN IS, FROM THE PHONE RATHER THAN FROM THE IMAGE. Scott, 2026-10-06, on a bench
  // filmed from an angle that reported "Bar tilted ~28 degrees toward the left arm": "this is
  // the angle I filmed at, all camera systems need to be using gravity adjust to reference what
  // down is, so weird angles down spawn a wrong tilt or shift number."
  //
  // Two separate rotations put a level bar on a slant in the image, and gravity answers exactly
  // one of them:
  //   ROLL -- the phone itself rotated. Every line in the image turns by the roll, so the bar's
  //     tilt against gravity is the image tilt MINUS the roll. CoreMotion measures it per take
  //     (cameraRollDeg), which is a sensor the pose tracker has no hand in -- the same witness
  //     reconcileMovementAxis already uses to decide which way is up.
  //   PERSPECTIVE -- the phone off to one side. The near plate sits lower and larger in frame
  //     than the far one, so the wrist-to-wrist line is rotated by the viewing geometry and no
  //     amount of gravity can undo it. Set 9 beside the OVR (build 575) is the measured case:
  //     phone upright, roll under 5 degrees, bar going straight up and down, grip line 28
  //     degrees off square. That is this exact number, and it was not the bar.
  //
  // So the roll is SUBTRACTED (the fix Scott asked for), and when what is left is still far off
  // square while the phone was near level, the rotation is perspective and the COACHING CLAIM
  // stands down -- same reasoning, and the same precedent, as the grip-span floor below.
  cameraRollDeg?: number | null,
  // How far the grip line sat from square, in degrees, as reconcileMovementAxis measured it
  // (gripAxisFromVerticalDeg). This is the perspective yardstick: it is produced by the grip,
  // not by the tilt, so it can say the tilt is unsupportable without being the tilt's own
  // opinion of itself.
  gripAxisFromVerticalDeg?: number | null,
  // WHY EACH RULE DECIDED WHAT IT DID, pushed into rather than returned, so the return type and
  // every one of this function's callers stay exactly as they are. A caller that passes nothing
  // gets today's behaviour and pays nothing. See FormFaultEvidence.
  evidence?: FormFaultEvidence[],
): FormFault[] {
  const faults: FormFault[] = [];
  const note = (e: FormFaultEvidence) => {
    if (evidence) evidence.push(e);
  };
  // Every distance-based fault label below respects the same device-level
  // cm/in preference distance-unit.ts already drives for jump height --
  // defaults to inches (see loadDistanceUnitPref's own comment), same as
  // this app's lbs-first posture everywhere else. Read once per call
  // rather than per-fault since it can't change mid-computation.
  const distanceUnit = loadDistanceUnitPref();
  const activeFrames =
    repWindows && repWindows.length > 0
      ? frames.filter((f) => repWindows.some((w) => f.t >= w.startT && f.t <= w.endT))
      : frames;
  if (activeFrames.length < 6) return faults;

  const thresholds = resolveFormFaultThresholds(thresholdOverrides);
  const usesSharedBar = context === "lift" && usesSharedBarEquipment(equipment);

  const kneeAngles: number[] = [];
  const valgusRatios: number[] = [];
  const torsoAngles: number[] = [];
  const tiltAngles: number[] = precomputedTiltDegrees ? [...precomputedTiltDegrees] : [];
  // Lateral hip-height difference vs. hip width, same math and same
  // physical sign (Trendelenburg/pelvic drop) as sprint-tracking.ts's
  // hip_drop fault, applied here to a squat/lunge's stance instead of a
  // sprint stride. 3D (not x-only) since this file's own convention --
  // knee_valgus above -- already established 3D Euclidean distances as the
  // camera-angle-independent way to do a same-frame width/width ratio.
  const hipDropRatios: number[] = [];
  // Real-world (meters) heel-above-toe rise, same-frame and camera-angle-
  // independent for the same reason as hipDropRatios above -- a classic
  // ankle-dorsiflexion-restriction compensation (heel lifts off the ground
  // to fake extra depth). One reading per visible foot per frame.
  const heelRiseReadings: number[] = [];
  // Torso lean restricted to frames where both wrists are overhead (see
  // frameIsOverhead below) -- an overhead squat's lockout standard is
  // stricter than a back squat's, and a press's lockout moment is the only
  // part of the rep where "leaning off vertical" is even a meaningful
  // question (mid-rack position naturally isn't upright the same way).
  const lockoutTorsoAngles: number[] = [];
  let overheadFrameCount = 0;
  let trackedOverheadFrameCount = 0;
  // Highest point (smallest vertical-sign-corrected y) each wrist reaches
  // during the capture -- "top of rep" for a press's lockout. The two
  // don't need to come from the same frame for a symmetry comparison to be
  // meaningful (each side's own best height is what a coach means by
  // "how high did that arm lock out"), same reasoning peakWristSpeedMps's
  // sibling metrics in mechanics-tracking.ts use for per-side extremes.
  let topLeftWristCorrectedY = Infinity;
  let topRightWristCorrectedY = Infinity;

  // Best current reading of which way world-Y points "up" -- refined every
  // frame it can be (see worldVerticalSign), held from the last confident
  // frame otherwise, same pattern bar-tracker-dialog.tsx's verticalSignRef
  // uses live. Bar tilt's sign needs this, and so does everything below
  // that asks "is this point higher than that one" (overhead detection,
  // heel rise, top-of-rep wrist height) -- torso lean is the one exception,
  // unsigned and unaffected by which way world-Y points.
  let currentVerticalSign: 1 | -1 = 1;

  for (const frame of activeFrames) {
    const worldLm = frame.worldLandmarks;
    const sign = worldVerticalSign(worldLm);
    if (sign != null) currentVerticalSign = sign;

    if (usesSharedBar && !precomputedTiltDegrees) {
      const tilt = computeBarTiltDegrees(worldLm, currentVerticalSign);
      if (tilt != null) tiltAngles.push(tilt);
    }

    // "Overhead" for this frame: both wrists higher (smaller corrected y)
    // than the nose -- a vertical-only comparison, so it needs no facing-
    // direction assumption the way a forward/backward check would (see the
    // module's own weightTransferPct comment on why that's avoided). Feeds
    // arm_fallout (Squat) and gates lockout_lean/lockoutTorsoAngles (Press)
    // below; top-of-rep wrist height feeds lockout_symmetry regardless of
    // whether this specific frame reads as "overhead."
    const nose3d = worldLm[POSE_LANDMARKS.NOSE];
    const lWrist3d = worldLm[POSE_LANDMARKS.LEFT_WRIST];
    const rWrist3d = worldLm[POSE_LANDMARKS.RIGHT_WRIST];
    let frameIsOverhead = false;
    if (visible(lWrist3d) && visible(rWrist3d)) {
      const leftCorrectedY = currentVerticalSign * lWrist3d.y;
      const rightCorrectedY = currentVerticalSign * rWrist3d.y;
      topLeftWristCorrectedY = Math.min(topLeftWristCorrectedY, leftCorrectedY);
      topRightWristCorrectedY = Math.min(topRightWristCorrectedY, rightCorrectedY);
      if (visible(nose3d)) {
        const noseCorrectedY = currentVerticalSign * nose3d.y;
        frameIsOverhead = leftCorrectedY < noseCorrectedY && rightCorrectedY < noseCorrectedY;
        trackedOverheadFrameCount++;
        if (frameIsOverhead) overheadFrameCount++;
      }
    }

    const lKnee3d = worldLm[POSE_LANDMARKS.LEFT_KNEE];
    const rKnee3d = worldLm[POSE_LANDMARKS.RIGHT_KNEE];
    const lAnkle3d = worldLm[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnkle3d = worldLm[POSE_LANDMARKS.RIGHT_ANKLE];

    kneeAngles.push(...frameKneeAngles(worldLm));

    // Valgus proxy: knee width vs. ankle width -- a healthy squat keeps
    // knees tracking roughly over the ankles, so this ratio stays near 1;
    // it drops well below 1 when the knees cave inward past the ankles.
    // Real-world 3D distance (not image-space x) so this works off ARKit's
    // world-only joints (no 2D landmarks to fall back on) and, as a bonus,
    // stops implicitly assuming a face-on camera angle -- a 3D Euclidean
    // width/width ratio is unaffected by the camera's viewing angle the way
    // a single image-axis difference is.
    if (visible(lKnee3d) && visible(rKnee3d) && visible(lAnkle3d) && visible(rAnkle3d)) {
      const kneeWidth = Math.hypot(lKnee3d.x - rKnee3d.x, lKnee3d.y - rKnee3d.y, lKnee3d.z - rKnee3d.z);
      const ankleWidth = Math.hypot(lAnkle3d.x - rAnkle3d.x, lAnkle3d.y - rAnkle3d.y, lAnkle3d.z - rAnkle3d.z);
      if (ankleWidth > 0.02) valgusRatios.push(kneeWidth / ankleWidth);
    }

    // Torso lean from vertical, in real-world meters (see the PoseFrame
    // comment up top for why this can't be done in image-space). Unsigned
    // and computed via acos(|dy|/magnitude) rather than atan2 -- this needs
    // no vertical-sign correction at all, since flipping world-Y's sign
    // flips dy's sign but not |dy|, and magnitude (a plain 3D distance) is
    // sign-independent by construction.
    const lShoulder3d = worldLm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder3d = worldLm[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lHip3d = worldLm[POSE_LANDMARKS.LEFT_HIP];
    const rHip3d = worldLm[POSE_LANDMARKS.RIGHT_HIP];
    if (visible(lShoulder3d) && visible(rShoulder3d) && visible(lHip3d) && visible(rHip3d)) {
      const dx = (lShoulder3d.x + rShoulder3d.x) / 2 - (lHip3d.x + rHip3d.x) / 2;
      const dy = (lShoulder3d.y + rShoulder3d.y) / 2 - (lHip3d.y + rHip3d.y) / 2;
      const dz = (lShoulder3d.z + rShoulder3d.z) / 2 - (lHip3d.z + rHip3d.z) / 2;
      const magnitude = Math.hypot(dx, dy, dz);
      if (magnitude > 0) {
        const leanDeg = (Math.acos(Math.min(1, Math.abs(dy) / magnitude)) * 180) / Math.PI;
        torsoAngles.push(leanDeg);
        if (frameIsOverhead) lockoutTorsoAngles.push(leanDeg);
      }
    }

    // Pelvic drop (Trendelenburg sign): lateral hip-height difference vs.
    // hip width -- see hipDropRatios' own comment above. Reuses the hip
    // landmarks already fetched for torso lean just above.
    if (visible(lHip3d) && visible(rHip3d)) {
      const hipWidth = Math.hypot(lHip3d.x - rHip3d.x, lHip3d.y - rHip3d.y, lHip3d.z - rHip3d.z);
      if (hipWidth > 0.05) hipDropRatios.push(Math.abs(lHip3d.y - rHip3d.y) / hipWidth);
    }

    // Heel rise: heel higher (smaller corrected y) than the same foot's
    // toe -- see heelRiseReadings' own comment above.
    const lHeel3d = worldLm[POSE_LANDMARKS.LEFT_HEEL];
    const rHeel3d = worldLm[POSE_LANDMARKS.RIGHT_HEEL];
    const lToe3d = worldLm[POSE_LANDMARKS.LEFT_FOOT_INDEX];
    const rToe3d = worldLm[POSE_LANDMARKS.RIGHT_FOOT_INDEX];
    if (visible(lHeel3d) && visible(lToe3d)) {
      heelRiseReadings.push(currentVerticalSign * (lToe3d.y - lHeel3d.y));
    }
    if (visible(rHeel3d) && visible(rToe3d)) {
      heelRiseReadings.push(currentVerticalSign * (rToe3d.y - rHeel3d.y));
    }
  }

  // 5th/95th percentile rather than raw min/max -- see percentile's own
  // comment: a single misdetected frame shouldn't get to set the reported
  // depth or ROM for the whole set.
  const minKneeAngle = kneeAngles.length ? percentile(kneeAngles, 0.05) : 180;
  const kneeRangeOfMotion = kneeAngles.length ? percentile(kneeAngles, 0.95) - minKneeAngle : 0;
  // Only a squat/hinge/lunge-pattern movement bends the knee this much --
  // skip lower-body checks entirely for presses, rows, etc. where knees
  // barely move, so those never get a nonsensical "shallow depth" flag.
  // movementType, when known, is a HARD gate, not just a tiebreaker: a
  // Press never gets a knee/forward-lean/pelvic-drop fault no matter how
  // noisy the angle estimate got. There used to be a ROM-only fallback for
  // callers without movementType, but every current caller (bar-tracker-
  // dialog.tsx, ar-bar-tracker-dialog.tsx, ar-jump-tracker-dialog.tsx) does
  // pass it -- the only way this now reads as null is a real data gap (an
  // exercise saved through the coach edit form with Movement left blank).
  // Guessing "knee-driven" from ROM alone in that case is exactly backwards
  // for a lift lying flat on a bench: gravity-relative torso angle reads as
  // ~80-90deg from vertical by construction (the athlete IS horizontal),
  // and pose noise while supine easily crosses the 25deg ROM bar on its
  // own -- producing a squat-pattern "excessive forward lean"/"hip dropped"
  // fault on a bench press. Skipping the guess when movementType is
  // genuinely unknown is the safer failure mode here (a missed fault on a
  // rare unclassified exercise) than guessing wrong and reporting a fault
  // that contradicts the exercise's own name.
  const isKneeDrivenMovement =
    movementType != null && LOWER_BODY_MOVEMENT_TYPES.has(movementType) && kneeRangeOfMotion > 25;
  // The narrower gate for the two faults whose wording assumes a squat
  // pattern -- see SQUAT_PATTERN_MOVEMENT_TYPES' own comment. A hinge still
  // has the number measured and recorded below; it just never hears
  // "break parallel".
  const isSquatPatternMovement =
    isKneeDrivenMovement && movementType != null && SQUAT_PATTERN_MOVEMENT_TYPES.has(movementType);

  // "Overhead" for the SET as a whole: most tracked frames had both wrists
  // above the nose (see frameIsOverhead in the loop above) -- an overhead
  // squat (arm_fallout, the stricter thoracic_extension_loss threshold
  // below) or a standing overhead press (lockout_lean), as opposed to a
  // back squat or a bench/horizontal press where this fraction should
  // naturally stay low.
  const overheadFraction =
    trackedOverheadFrameCount > 0 ? overheadFrameCount / trackedOverheadFrameCount : 0;
  const isOverheadSet = overheadFraction > 0.5;

  // THE NUMBER IS RECORDED WHETHER OR NOT THE SENTENCE IS SHOWN. Scott,
  // 2026-10-08, reading the RDL's depth flag: "What's that number, and where
  // did it come from?" -- and it could not be answered from the export,
  // because no depth evidence had ever been written. The five lower-body
  // faults below each note what they read and what they were judged against,
  // so the next one of these is one column lookup rather than a code read.
  if (context === "lift" && isKneeDrivenMovement && kneeAngles.length) {
    const wouldFire = minKneeAngle > thresholds.minKneeAngleDeg;
    const fired = wouldFire && isSquatPatternMovement;
    if (fired) {
      faults.push({
        code: "shallow_depth",
        label: `Depth: knees only reached ~${Math.round(minKneeAngle)}°, aim to break parallel`,
      });
    }
    note({
      code: "shallow_depth",
      fired,
      measured: Math.round(minKneeAngle * 10) / 10,
      threshold: thresholds.minKneeAngleDeg,
      ...(wouldFire && !fired ? { suppressedBecause: "movement_is_a_hinge" as const } : {}),
      inputs: {
        movementType: movementType ?? null,
        kneeRangeOfMotionDeg: Math.round(kneeRangeOfMotion * 10) / 10,
        kneeAngleSamples: kneeAngles.length,
      },
    });
  }

  if (isKneeDrivenMovement && valgusRatios.length) {
    const minValgusRatio = percentile(valgusRatios, 0.05);
    const fired = minValgusRatio < thresholds.valgusRatioMin;
    if (fired) {
      faults.push({
        code: "knee_valgus",
        label: "Knees caved inward past the ankles on at least one rep",
      });
    }
    note({
      code: "knee_valgus",
      fired,
      measured: Math.round(minValgusRatio * 1000) / 1000,
      threshold: thresholds.valgusRatioMin,
      inputs: { movementType: movementType ?? null, samples: valgusRatios.length },
    });
  }

  if (isKneeDrivenMovement && hipDropRatios.length) {
    // 95th percentile, not a raw max -- same noise protection as valgus
    // and every other worst-point-of-the-set check in this function.
    const maxHipDropRatio = percentile(hipDropRatios, 0.95);
    // Same cutoff as sprint-tracking.ts's DEFAULT_SKILL_FAULT_THRESHOLDS.
    // hipDropRatioThreshold -- same physical sign (Trendelenburg), same
    // reasonable default.
    const fired = maxHipDropRatio > 0.12;
    if (fired) {
      faults.push({
        code: "pelvic_drop",
        label: "Hip dropped on one side during the rep, work on single-leg glute strength",
      });
    }
    note({
      code: "pelvic_drop",
      fired,
      measured: Math.round(maxHipDropRatio * 1000) / 1000,
      threshold: 0.12,
      inputs: { movementType: movementType ?? null, samples: hipDropRatios.length },
    });
  }

  if (context === "lift" && isKneeDrivenMovement && heelRiseReadings.length) {
    const maxHeelRise = percentile(heelRiseReadings, 0.95);
    // 3cm is a small but real, deliberately conservative heel-off-the-
    // ground reading -- comfortably past ordinary per-frame landmark
    // jitter (this is a same-frame, real-world-meters measurement, same
    // reliability class as the knee/ankle width readings above), well
    // under a heel actually coming up onto the toes.
    const fired = maxHeelRise > 0.03;
    if (fired) {
      faults.push({
        code: "ankle_mobility_limit",
        label: "Heel lifted off the ground at depth, likely limited ankle dorsiflexion",
      });
    }
    note({
      code: "ankle_mobility_limit",
      fired,
      measured: Math.round(maxHeelRise * 1000) / 1000,
      threshold: 0.03,
      inputs: { movementType: movementType ?? null, samples: heelRiseReadings.length },
    });
  }

  if (isKneeDrivenMovement && torsoAngles.length) {
    const maxTorsoAngle = percentile(torsoAngles, 0.95);
    // An overhead squat's lockout standard is stricter than a back squat's
    // -- losing the overhead position needs a lower bar to flag, and the
    // more specific coaching cue, than the generic forward_lean threshold
    // below gives. The two are mutually exclusive per set, not stacked:
    // an overhead squat that also clears the higher forward_lean bar isn't
    // additionally flagged for it, the OHS-specific fault already covers
    // the same underlying angle more precisely.
    if (movementType === "Squat" && isOverheadSet) {
      const fired = maxTorsoAngle > 30;
      if (fired) {
        faults.push({
          code: "thoracic_extension_loss",
          label: `Losing thoracic extension, torso rounded ~${Math.round(maxTorsoAngle)}° from vertical, more than an overhead squat can afford`,
        });
      }
      note({
        code: "thoracic_extension_loss",
        fired,
        measured: Math.round(maxTorsoAngle * 10) / 10,
        threshold: 30,
        inputs: { movementType, samples: torsoAngles.length, overheadFraction: Math.round(overheadFraction * 100) / 100 },
      });
    } else {
      // The shallow-depth fault's twin, and wrong on a hinge for the same
      // reason: a folded torso IS the Romanian deadlift. It did not fire on
      // Scott's 2026-10-08 RDL only because that take's torso read came back
      // near-upright (measuredPosture.torsoFromVerticalDeg 7.1 on a hinge,
      // itself open and recorded in docs/camera-tracking-notes.md) -- a
      // second measurement problem is not a gate, so the gate goes in.
      const wouldFire = maxTorsoAngle > thresholds.maxTorsoLeanDeg;
      const fired = wouldFire && isSquatPatternMovement;
      if (fired) {
        faults.push({
          code: "forward_lean",
          label: `Excessive forward lean (~${Math.round(maxTorsoAngle)}° from vertical) at the bottom`,
        });
      }
      note({
        code: "forward_lean",
        fired,
        measured: Math.round(maxTorsoAngle * 10) / 10,
        threshold: thresholds.maxTorsoLeanDeg,
        ...(wouldFire && !fired ? { suppressedBecause: "movement_is_a_hinge" as const } : {}),
        inputs: { movementType: movementType ?? null, samples: torsoAngles.length },
      });
    }
  }

  // Wrists drifted out of the overhead position at some point during a
  // set that was mostly overhead -- the vertical-only definition of
  // "overhead" above sidesteps needing a forward/backward facing-direction
  // assumption (see weightTransferPct's own comment on why that's
  // avoided), so this reads as "arms came down," not "arms moved forward."
  if (movementType === "Squat" && isOverheadSet) {
    const dropoutFraction = 1 - overheadFraction;
    if (dropoutFraction > 0.15) {
      faults.push({
        code: "arm_fallout",
        label: "Arms drifted down from overhead at some point during the squat",
      });
    }
  }

  if (usesSharedBar) {
    const fired = barPathDeviationCm > thresholds.barPathDeviationMaxCm;
    if (fired) {
      faults.push({
        code: "bar_path_drift",
        label: `Bar drifted ${formatDistanceCm(barPathDeviationCm, distanceUnit)} off a straight vertical line`,
      });
    }
    note({
      code: "bar_path_drift",
      fired,
      measured: Math.round(barPathDeviationCm * 10) / 10,
      threshold: thresholds.barPathDeviationMaxCm,
    });
  }

  // AN ANGLE BETWEEN TWO POINTS NEEDS THE TWO POINTS TO BE APART.
  //
  // Tilt is the height difference between the two grips divided by their separation. When the
  // bar points anywhere near the camera that separation collapses, so the same few pixels of
  // wrist noise that mean nothing at a wide grip become tens of degrees. Scott's bench,
  // 2026-09-22, reported "Bar tilted ~17 degrees toward the left arm" on a take the same
  // diagnostics show was filmed about 39 degrees off square -- a number nobody could act on,
  // sitting on the set card next to real ones.
  //
  // This is NOT the camera refusing a take (RULE #1). The take, its numbers and its diagnostics
  // are all written exactly as before. This suppresses one COACHING CLAIM about the athlete's
  // technique whose input was not measured -- telling somebody their bar is crooked on the
  // strength of arithmetic that could not see it is not a wrong number, it is a wrong
  // instruction. Every other fault and every metric is untouched.
  //
  // The floor is where the geometry stops working: about 4px of wrist jitter across a span of
  // MIN_TILT_GRIP_SPAN_PX resolves to well under the tilt threshold, so a fault that fires is
  // one the separation could actually support.
  const tiltSpanUsable = tiltGripSpanPx == null || tiltGripSpanPx >= MIN_TILT_GRIP_SPAN_PX;
  // The phone was near level and the grip line is still well off square: what is rotating the
  // line is the viewing angle, not the bar. Nothing is withheld but the sentence -- the tilt
  // numbers, the trace and every other fault are written exactly as before (RULE #1).
  const rollKnown = cameraRollDeg != null && Number.isFinite(cameraRollDeg);
  const perspectiveRotatesTheGrip =
    rollKnown &&
    Math.abs(cameraRollDeg as number) <= MAX_ROLL_FOR_LEVEL_PHONE_DEG &&
    gripAxisFromVerticalDeg != null &&
    // Against the FAULT'S OWN threshold, not a number of its own. If the viewing geometry alone
    // rotates the grip line by more than the amount this fault calls a problem, the fault cannot
    // tell the two apart on this take -- whatever that threshold is set to.
    gripAxisFromVerticalDeg >= Math.max(MIN_PERSPECTIVE_GRIP_ROTATION_DEG, thresholds.barTiltMaxDeg);
  // Every branch of this decision is recorded, including the two that silence it. A withheld
  // claim and an absent problem are indistinguishable without this.
  const tiltInputs = {
    cameraRollDeg: rollKnown ? (cameraRollDeg as number) : null,
    gripAxisFromVerticalDeg: gripAxisFromVerticalDeg ?? null,
    gripSpanPx: tiltGripSpanPx ?? null,
    samples: tiltAngles.length,
    rawWorstDeg:
      tiltAngles.length > 0
        ? Math.round(percentile(tiltAngles.map((t) => Math.abs(t)), 0.95) * 10) / 10
        : null,
  };
  if (!tiltAngles.length) {
    note({ code: "bar_tilt", fired: false, measured: null, threshold: thresholds.barTiltMaxDeg, suppressedBecause: "no_samples", inputs: tiltInputs });
  } else if (!tiltSpanUsable) {
    note({ code: "bar_tilt", fired: false, measured: tiltInputs.rawWorstDeg, threshold: thresholds.barTiltMaxDeg, suppressedBecause: "grip_span_too_short", inputs: tiltInputs });
  } else if (perspectiveRotatesTheGrip) {
    note({ code: "bar_tilt", fired: false, measured: tiltInputs.rawWorstDeg, threshold: thresholds.barTiltMaxDeg, suppressedBecause: "perspective_rotates_the_grip", inputs: tiltInputs });
  }
  if (tiltAngles.length && tiltSpanUsable && !perspectiveRotatesTheGrip) {
    // 95th percentile of |tilt|, not a raw max -- see percentile's own
    // comment. Sign comes from the first sample that reaches this robust
    // magnitude, so the label still says which side was actually dropping.
    // THE ROLL COMES OFF FIRST. A camera rolled by r turns every line in the image by r, so the
    // bar's angle against GRAVITY is its angle in the image less the roll -- this is the whole of
    // Scott's "gravity adjust to reference what down is" for this fault. Unknown roll (an older
    // export, the web path) leaves the reading exactly as it was, so nothing that worked before
    // changes.
    const againstGravity = rollKnown
      ? tiltAngles.map((t) => t - (cameraRollDeg as number))
      : tiltAngles;
    const worstMagnitude = percentile(
      againstGravity.map((t) => Math.abs(t)),
      0.95,
    );
    const worstTilt = againstGravity.find((t) => Math.abs(t) >= worstMagnitude) ?? 0;
    const tiltFired = Math.abs(worstTilt) > thresholds.barTiltMaxDeg;
    if (tiltFired) {
      const side = worstTilt > 0 ? "right" : "left";
      faults.push({
        code: "bar_tilt",
        label: `Bar tilted ~${Math.round(Math.abs(worstTilt))}° toward the ${side} arm`,
      });
    }
    // `measured` is the GRAVITY-CORRECTED angle, which is what the rule judged; the uncorrected
    // one sits in inputs.rawWorstDeg beside the roll, so the correction's size is readable.
    note({
      code: "bar_tilt",
      fired: tiltFired,
      measured: Math.round(Math.abs(worstTilt) * 10) / 10,
      threshold: thresholds.barTiltMaxDeg,
      inputs: { ...tiltInputs, side: worstTilt > 0 ? "right" : "left" },
    });
  }

  // 5th/95th spread rather than raw min/max, same reasoning as everywhere
  // else in this function -- a couple of noisy frames at either end
  // shouldn't read as a regrip that never happened. A shoulder-width grip
  // is comfortably under half a meter; an 8cm swing between the widest and
  // narrowest readings across a whole set is well past ordinary per-frame
  // jitter and into "the hands actually moved to a different spot on the
  // bar" territory.
  if (usesSharedBar && gripWidthReadings && gripWidthReadings.length) {
    const narrowest = percentile(gripWidthReadings, 0.05);
    const widest = percentile(gripWidthReadings, 0.95);
    if (widest - narrowest > 0.08) {
      faults.push({
        code: "grip_shift",
        label: `Grip width shifted ~${formatDistanceCm((widest - narrowest) * 100, distanceUnit)} during the set`,
      });
    }
  }

  // Top-of-rep wrist-height symmetry -- the non-barbell (dumbbell/kettlebell/
  // bodyweight) equivalent of bar_tilt above, which only fires for a shared
  // bar. Deliberately skipped when usesSharedBar: a barbell press's two
  // hands can't lock out at different heights (they're on the same rigid
  // bar), so bar_tilt already owns that signal there and this would just
  // duplicate it under a different name.
  if (
    movementType === "Press" &&
    !usesSharedBar &&
    topLeftWristCorrectedY !== Infinity &&
    topRightWristCorrectedY !== Infinity
  ) {
    const symmetryDiffM = Math.abs(topLeftWristCorrectedY - topRightWristCorrectedY);
    if (symmetryDiffM > 0.06) {
      const higherSide = topLeftWristCorrectedY < topRightWristCorrectedY ? "left" : "right";
      faults.push({
        code: "lockout_symmetry",
        label: `One arm locked out ~${formatDistanceCm(symmetryDiffM * 100, distanceUnit)} higher than the other (${higherSide})`,
      });
    }
  }

  // Torso lean restricted to the lockout moment itself (lockoutTorsoAngles
  // only collects frames where both wrists were overhead) -- a standing
  // overhead press's only meaningful "leaning off vertical" question,
  // unlike a bench press where lying flat is the correct, neutral position
  // (see guessMovementPattern's own comment on that same distinction).
  if (movementType === "Press" && isOverheadSet && lockoutTorsoAngles.length) {
    const maxLockoutLean = percentile(lockoutTorsoAngles, 0.95);
    if (maxLockoutLean > 20) {
      faults.push({
        code: "lockout_lean",
        label: `Leaning ~${Math.round(maxLockoutLean)}° off vertical at lockout, check for an excessive arch or lean instead of a straight bar path overhead`,
      });
    }
  }

  return faults;
}

export type MovementPattern = "squat" | "deadlift" | "overhead_press" | "horizontal_press_or_row" | "unknown";

export type MovementGuess = { pattern: MovementPattern; label: string };

// Rule-based motion-signature guess from joint range-of-motion, not a
// trained classifier -- there's no labeled dataset or training pipeline
// here, just a handful of heuristics on top of landmarks we already have.
// Deliberately coarse (can't reliably tell a bench press from a row with a
// single camera and no idea which way it's pointed) and always shown as an
// informational guess/sanity-check, never used to silently relabel
// anything the athlete tracked.
//
// movementType (optional, same taxonomy detectFormFaults gates on) is the
// hard gate for the squat/deadlift branch below -- without it, a bench
// press reliably mislabels as "Deadlift": kneeRangeOfMotion can drift past
// 30 from nothing more than pose noise in legs that are just stabilizing,
// not the focus of the movement, and torsoMax (angle from VERTICAL) reads
// close to 90deg on essentially every rep regardless of form, because the
// torso's correct, neutral orientation for a lying-down press IS
// horizontal -- there's no camera angle or fix to the angle math that
// changes that, it's the wrong question to ask of a supine exercise.
// Left undefined by any caller that doesn't have it, same gradual-
// threading fallback detectFormFaults already established.
export function guessMovementPattern(frames: PoseFrame[], movementType?: string | null): MovementGuess {
  if (frames.length < 6) return { pattern: "unknown", label: "Not enough motion to guess" };

  let kneeMin = 180;
  let kneeMax = 0;
  const torsoAngles: number[] = [];
  let wristYMin = 1;
  let wristYMax = 0;
  let wristAboveShoulderCount = 0;
  let wristSampleCount = 0;

  for (const frame of frames) {
    const lm = frame.landmarks;
    const worldLm = frame.worldLandmarks;
    for (const angle of frameKneeAngles(worldLm)) {
      kneeMin = Math.min(kneeMin, angle);
      kneeMax = Math.max(kneeMax, angle);
    }

    // Wrist-vs-shoulder height stays in image-space -- it's a same-axis (y
    // vs y) comparison within one frame, not an angle, so it isn't subject
    // to the aspect-ratio distortion torso lean below has to avoid.
    const lShoulder = lm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder = lm[POSE_LANDMARKS.RIGHT_SHOULDER];
    if (visible(lShoulder) && visible(rShoulder)) {
      const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
      for (const w of [lm[POSE_LANDMARKS.LEFT_WRIST], lm[POSE_LANDMARKS.RIGHT_WRIST]]) {
        if (!visible(w)) continue;
        wristSampleCount += 1;
        wristYMin = Math.min(wristYMin, w.y);
        wristYMax = Math.max(wristYMax, w.y);
        if (w.y < shoulderMidY) wristAboveShoulderCount += 1;
      }
    }

    // Torso lean from vertical, in real-world meters -- same world-space,
    // unsigned acos(|dy|/magnitude) approach as detectFormFaults uses, and
    // for the same reason (image-space atan2 here is what previously
    // misread an upright squat as a deadlift-steep torso angle).
    const lShoulder3d = worldLm[POSE_LANDMARKS.LEFT_SHOULDER];
    const rShoulder3d = worldLm[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lHip3d = worldLm[POSE_LANDMARKS.LEFT_HIP];
    const rHip3d = worldLm[POSE_LANDMARKS.RIGHT_HIP];
    if (visible(lShoulder3d) && visible(rShoulder3d) && visible(lHip3d) && visible(rHip3d)) {
      const dx = (lShoulder3d.x + rShoulder3d.x) / 2 - (lHip3d.x + rHip3d.x) / 2;
      const dy = (lShoulder3d.y + rShoulder3d.y) / 2 - (lHip3d.y + rHip3d.y) / 2;
      const dz = (lShoulder3d.z + rShoulder3d.z) / 2 - (lHip3d.z + rHip3d.z) / 2;
      const magnitude = Math.hypot(dx, dy, dz);
      if (magnitude > 0) {
        torsoAngles.push((Math.acos(Math.min(1, Math.abs(dy) / magnitude)) * 180) / Math.PI);
      }
    }
  }

  const kneeRangeOfMotion = kneeMax - kneeMin;
  const wristVerticalRange = wristYMax - wristYMin;
  const wristMostlyOverhead = wristSampleCount > 0 && wristAboveShoulderCount / wristSampleCount > 0.6;
  // 95th percentile, not a raw max -- see percentile's own comment: a
  // single misdetected frame shouldn't get to decide "deadlift" vs. "squat"
  // for the whole set.
  const torsoMax = torsoAngles.length ? percentile(torsoAngles, 0.95) : 0;
  // Only worth attempting the squat/deadlift guess when the exercise is
  // unknown (preserving the old fallback for callers without
  // movementType) or already known to be a lower-body pattern -- see this
  // function's own comment above for why a known non-lower-body
  // movementType (Push, Pull, Carry...) makes this branch's signals
  // meaningless rather than just noisy.
  const canGuessLowerBody = movementType == null || LOWER_BODY_MOVEMENT_TYPES.has(movementType);

  if (canGuessLowerBody && kneeRangeOfMotion > 30) {
    // Both fold the knees and hips substantially -- a deadlift keeps the
    // torso pitched forward well past a squat's comparatively upright depth.
    if (torsoMax > 40) return { pattern: "deadlift", label: "Deadlift" };
    return { pattern: "squat", label: "Squat" };
  }

  if (kneeRangeOfMotion < 15 && wristVerticalRange > 0.08) {
    if (wristMostlyOverhead) return { pattern: "overhead_press", label: "Overhead Press" };
    return { pattern: "horizontal_press_or_row", label: "Bench Press / Row" };
  }

  return { pattern: "unknown", label: "Couldn't guess a movement pattern" };
}
