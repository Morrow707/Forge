/**
 * EVERY NATIVE TRACKER'S TAKE, THROUGH OVERWATCH'S FRAME-BY-FRAME RULE (frame-handoff.ts).
 *
 * Scott, 2026-12-21: "It needs to be for everything. For every set, every workout, every exercise."
 * The camera hook all eight native trackers share hands the lifter's frames to this: each wrist and
 * the object the detector boxed, read straight off the phone's frames in picture units, so a jump,
 * a swing, a throw, a sprint and a sled push record the same decision a bar lift does. A tracker
 * that has a scale (the bar tracker) runs the rule again in metres and may read its set from it;
 * here the rule records who would have won each frame and what each source saw, and changes no
 * number. Nothing is refused (Rule #1).
 */
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";
import { handoffFrameLog, packHandoffLog, readTakeByHandoff, sourceShares, type HandoffDecision, type HandoffFrame } from "./frame-handoff-read";

/** A torso (shoulders to hips) is about half a metre: enough of a ruler for the rule's lines. */
export const TORSO_METRES = 0.5;
const MS_PER_S = 1000;
const HALF = 0.5;
const KNOWN_JOINT = 0.01;

type Named = { x: number; y: number; confidence: number } | null;

function joint(frame: NativePoseFrame, name: string): Named {
  const j = frame.joints.find((x) => x.name === name);
  return j && j.confidence >= KNOWN_JOINT ? { x: j.x, y: j.y, confidence: j.confidence } : null;
}

/** Vision counts y up from the bottom of the picture; the rule's sources are y down. In picture heights. */
const seen = (p: Named, aspect: number) => (p ? { x: p.x * aspect, y: 1 - p.y, confidence: p.confidence } : null);

function torsoUnits(frames: NativePoseFrame[]): number | null {
  const lengths = frames
    .flatMap((f) => {
      const ls = joint(f, "leftShoulder");
      const rs = joint(f, "rightShoulder");
      const lh = joint(f, "leftHip");
      const rh = joint(f, "rightHip");
      if (!ls || !rs || !lh || !rh) return [];
      const aspect = f.frameHeight > 0 ? f.frameWidth / f.frameHeight : 1;
      return [Math.hypot(((ls.x + rs.x) * HALF - (lh.x + rh.x) * HALF) * aspect, (ls.y + rs.y) * HALF - (lh.y + rh.y) * HALF)];
    })
    .sort((a, b) => a - b);
  return lengths.length ? lengths[Math.floor(lengths.length * HALF)] : null;
}

export function handoffFramesFromNative(frames: NativePoseFrame[]): HandoffFrame[] {
  return frames.map((f) => {
    const aspect = f.frameHeight > 0 ? f.frameWidth / f.frameHeight : 1;
    const box = f.coreMlImplement ?? null;
    return {
      t: f.timestamp * MS_PER_S,
      left: seen(joint(f, "leftWrist"), aspect),
      right: seen(joint(f, "rightWrist"), aspect),
      object: seen(box ? { x: box.x, y: box.y, confidence: box.confidence } : null, aspect),
    };
  });
}

/** The record for a take's diagnostics: who would have won each frame, and what each source saw. */
export function handoffRecordFromNative(frames: NativePoseFrame[]): HandoffDecision | null {
  const handoffFrames = handoffFramesFromNative(frames);
  const torso = torsoUnits(frames);
  const read = readTakeByHandoff({
    frames: handoffFrames,
    workingHand: null,
    bodyCarries: false,
    clipObject: null,
    clipObjectIsRuler: false,
    settings: torso ? { unitsPerMetre: torso / TORSO_METRES } : {},
  });
  if (!read) return null;
  return {
    leads: false,
    acted: false,
    because: "recorded by the camera every tracker shares, in picture units; this tracker's numbers are its own",
    loggedReps: null,
    handoff: null,
    before: null,
    ruler: read.ruler,
    share: sourceShares(read.report),
    report: read.report,
    frames: packHandoffLog(handoffFrameLog(handoffFrames, read)),
  };
}
