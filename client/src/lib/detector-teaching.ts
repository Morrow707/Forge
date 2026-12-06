/**
 * THE FRAMES THE OBJECT DETECTOR WAS SURE OF, MARKED AS "THIS IS WHAT WE'RE LOOKING FOR".
 *
 * Scott, 2026-12-06: "When any camera system is like 90% confident maybe we mark those frames and
 * say this is what we're looking for." The detector's model is retrained from labelled photos
 * (training-data/med-ball, the Roboflow project); this picks, on every take, the moments the
 * detector was at least 90% sure AND the body agreed -- the box sits at one of the athlete's hands,
 * within a grip width of it -- and records each with its box, ready to be a training label.
 *
 * Confidence alone never teaches: a detector confidently boxing a rack upright would only learn
 * to box rack uprights. The hands are the second witness, as they are for overwatch.
 *
 * NOTHING IS STORED BUT NUMBERS: a time and a box per frame in `recording.detectorTeaching`. The
 * picture is pulled later, in the admin's browser, from the clip that is already kept, through the
 * existing detector-training page -- research-consenting adults only, as that page already is --
 * and a person approves each before it is added to the training photos. Rule #1: recording only.
 */
import type { PoseFrame as NativePoseFrame, PoseCoreMlImplement } from "./native-av-preview";

/** The model's class order (dataset.yaml; implement-detection.ts's CLASS_NAMES): a YOLO label's number. */
export const DETECTOR_CLASS_ORDER = [
  "med_ball", "plate", "baseball", "golf_ball", "tennis_ball", "kettlebell", "dumbbell", "barbell",
] as const;

/** "90% confident". */
export const DETECTOR_TEACHING_CONFIDENCE = 0.9;
/** The box's centre within this many grip widths of a hand: the body agrees the object is held. */
const MAX_GRIP_WIDTHS_FROM_A_HAND = 1;
const KNOWN_JOINT = 0.5;
/** Frames this close in time are nearly the same picture; one teaches as much as several. */
const MIN_SECONDS_APART = 0.5;
const MAX_FRAMES = 12;
const DECIMALS = 10000;
const round4 = (n: number) => Math.round(n * DECIMALS) / DECIMALS;

export type DetectorTeachingFrame = {
  /** Apple's time and the saved clip's time for the same moment, seconds. */
  t: number;
  clipT: number;
  label: string;
  classIndex: number;
  /** YOLO convention: centre and size, normalised, top-left origin. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  confidence: number;
};

export type DetectorTeaching = {
  confidenceAtLeast: number;
  /** Frames that met the bar before spreading them out. */
  candidates: number;
  frames: DetectorTeachingFrame[];
};

type Box = PoseCoreMlImplement & { label: string };

function joint(frame: NativePoseFrame, name: string) {
  const j = frame.joints.find((x) => x.name === name);
  return j && j.confidence >= KNOWN_JOINT ? j : null;
}

/** The box is held: its centre within a grip width of the nearer hand. */
function heldByTheAthlete(frame: NativePoseFrame, box: Box): boolean {
  const left = joint(frame, "leftWrist");
  const right = joint(frame, "rightWrist");
  if (!left || !right) return false;
  const px = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot((a.x - b.x) * frame.frameWidth, (a.y - b.y) * frame.frameHeight);
  const grip = px(left, right);
  if (grip <= 0) return false;
  const nearest = Math.min(px(box, left), px(box, right));
  return nearest / grip <= MAX_GRIP_WIDTHS_FROM_A_HAND;
}

function boxesOf(frame: NativePoseFrame, primaryLabel: string | null | undefined): Box[] {
  const primary = frame.coreMlImplement && primaryLabel ? [{ ...frame.coreMlImplement, label: primaryLabel }] : [];
  const secondary = frame.coreMlSecondary ? [frame.coreMlSecondary] : [];
  return [...primary, ...secondary];
}

export function detectorTeachingFrames(
  frames: NativePoseFrame[],
  primaryLabel: string | null | undefined,
  clipOffsetSeconds: number,
): DetectorTeaching {
  const candidates = frames.flatMap((frame) =>
    boxesOf(frame, primaryLabel)
      .filter((box) => !box.held && box.confidence >= DETECTOR_TEACHING_CONFIDENCE)
      .filter((box) => (DETECTOR_CLASS_ORDER as readonly string[]).includes(box.label))
      .filter((box) => heldByTheAthlete(frame, box))
      .map((box) => ({ frame, box })),
  );
  const chosen = [...candidates]
    .sort((a, b) => b.box.confidence - a.box.confidence)
    .reduce<typeof candidates>((kept, c) => {
      if (kept.length >= MAX_FRAMES) return kept;
      const tooClose = kept.some((k) => Math.abs(k.frame.timestamp - c.frame.timestamp) < MIN_SECONDS_APART);
      return tooClose ? kept : [...kept, c];
    }, [])
    .sort((a, b) => a.frame.timestamp - b.frame.timestamp);
  return {
    confidenceAtLeast: DETECTOR_TEACHING_CONFIDENCE,
    candidates: candidates.length,
    frames: chosen.map(({ frame, box }) => ({
      t: round4(frame.timestamp),
      clipT: round4(Math.max(0, frame.timestamp - clipOffsetSeconds)),
      label: box.label,
      classIndex: DETECTOR_CLASS_ORDER.indexOf(box.label as (typeof DETECTOR_CLASS_ORDER)[number]),
      cx: round4(box.x),
      // Vision's box is counted from the bottom-left; a YOLO label from the top-left.
      cy: round4(1 - box.y),
      w: round4(box.width),
      h: round4(box.height),
      confidence: round4(box.confidence),
    })),
  };
}

/** One YOLO label line for a teaching frame. */
export const yoloLine = (f: Pick<DetectorTeachingFrame, "classIndex" | "cx" | "cy" | "w" | "h">) => `${f.classIndex} ${f.cx} ${f.cy} ${f.w} ${f.h}`;
