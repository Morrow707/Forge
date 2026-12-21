import type { PoseFrame, PoseJoint } from "@/lib/native-av-preview";

/** WHO DID THE LIFT, DECIDED AFTER THE TAKE.
 *
 *  With several people in the picture the phone picks one each frame (the person with a hand at
 *  the object, else the same person as last frame). Round thirty set 4, 2026-11-30, build 891, an
 *  RDL with one person sitting to the left and one standing to the right: at second 12 the athlete
 *  crossed in front of the seated person, a plate beside that person looked held, and the trace
 *  stayed on somebody sitting still for the last ten seconds. 4 reps of 8, "bar drifted 92cm".
 *
 *  A frame-by-frame choice cannot know what the whole take shows: one person's hands went up and
 *  down eight times and the others' did not. So the phone now sends everybody it saw
 *  (PoseFrame.otherBodies), and this links them into people across the take and picks the lifter:
 *
 *    hand travel: how far the hands moved against the person's own feet, in body heights, added up
 *      over the take. Walking toward the camera moves hands and feet together and adds nothing; a
 *      rep adds about twice its depth. Someone sitting or standing adds nothing.
 *    the object: the share of the person's frames with a hand at the tracked object. It multiplies
 *      the travel, so of two people moving, the one holding the implement wins (Scott: "Has to be
 *      attached to the item"). It cannot crown somebody who never moved.
 *
 *  The trace is then rebuilt from the lifter's own joints on every frame. A frame the lifter is
 *  not in becomes a frame with no body (the trace has a hole there; it is not filled with
 *  somebody else). A take with one person in it is returned untouched. Records what it did. */

const LINK_WITHIN_OF_FRAME = 0.18;
const LINK_WITHIN_SECONDS = 1.5;
const MIN_JOINT_CONFIDENCE = 0.1;
/** Hand-height changes under this (in body heights) are landmark jitter and add no travel. */
const TRAVEL_DEADBAND = 0.04;
const HOLDS_WITHIN_SHOULDER_WIDTHS = 1;
const FALLBACK_SHOULDER_WIDTH = 0.15;
/** A piece that shares at most this share of its own frames with the lifter is the lifter too (see
 *  the fold below). A second person in the picture shares nearly all of theirs: the bystander in
 *  the tests shares 97%, the seated person 87%. Round thirty-three, 2026-12-04: the bench's lifter
 *  came apart in two pieces of 407 and 310 frames, each 98% the phone's own choice, that met on a
 *  few of the 12 frames with a second person in view; the rule that folded only a piece sharing NO
 *  frame left the second piece out, and its 298 frames were blanked. 5 reps of 8. */
const MAX_SHARED_FRAME_SHARE_OF_A_PIECE = 0.1;

/* THE SPOTTER LOCK (2026-12-21). Scott: "I might have other people in frame, maybe a spotter
 * holding the bar too ... how is it telling who is lifting". Hand travel and a hand at the object
 * cannot tell a lifter from a spotter whose hands ride the bar: both hold it and both follow it.
 * And hand travel is measured against the person's own feet, so a lifter lying on a bench with
 * the feet out of sight scores none and the spotter standing over them wins outright.
 *
 * So when two or more people have HANDS AT THE BAR (a hand at the object on most of their frames,
 * and hands that rise and fall with it), the one UNDER it is the lifter: a lifter's shoulders are
 * below the hands (bench, press) or level with them (the bar on the back), a spotter reaches down
 * to it from above. The reach is measured in the object's own size, so it does not depend on how
 * far away anybody stands. When that does not separate them (both under, or both over), the
 * choice stays with hand travel as before and the take says the bar was contested. Nothing is
 * refused either way. NO FILMED TAKE HAS A SPOTTER IN IT: every number here is a first guess, and
 * each person's two measurements are recorded on the take so a real one can set them. */
const AT_THE_BAR_HOLDING_SHARE = 0.5;
const AT_THE_BAR_FOLLOWS = 0.7;
const AT_THE_BAR_MIN_FRAMES = 15;
/** The object has to have moved this far (of the frame) for "follows it" to mean anything. */
const OBJECT_MOVED_AT_LEAST = 0.02;
/** Shoulders above the hands by at most this many object sizes: under the bar. */
const UNDER_THE_BAR_REACH = 0.4;
/** Shoulders above the hands by at least this many object sizes: reaching down to it. */
const OVER_THE_BAR_REACH = 1;
/** A bar is contested once this many people have hands at it. */
const CONTESTED_FROM_PEOPLE = 2;
const HALF = 0.5;

type Point = { x: number; y: number };
type Body = { joints: PoseJoint[]; centre: Point; handHeight: number | null; holds: boolean | null; chosenByPhone: boolean; handY: number | null; objectY: number | null; reach: number | null };
type Person = {
  id: number;
  last: Point;
  lastSeconds: number;
  frames: number;
  framesChosenByPhone: number;
  travel: number;
  anchor: number | null;
  framesMeasuredAgainstObject: number;
  framesHolding: number;
  byFrame: Map<number, PoseJoint[]>;
  /** Hand height and the object's height on the frames both were seen, and the reach on each. */
  handAndObject: { hand: number; object: number }[];
  reach: number[];
};

export type LifterChoice = {
  people: number;
  framesWithSeveralPeople: number;
  /** Hand travel in body heights and the share of frames at the object, per person, best first. */
  scores: {
    handTravel: number;
    atTheObjectShare: number | null;
    frames: number;
    followedByPhoneShare: number;
    /** How closely the hands rose and fell with the object (1 = exactly), where it moved. */
    followsTheObject?: number | null;
    /** Shoulders above the hands, in object sizes (below 0: the hands are above the shoulders). */
    shouldersOverHands?: number | null;
  }[];
  /** Frames whose body was swapped from the phone's choice to the lifter. */
  framesSwapped: number;
  /** Frames the lifter was not seen in, left with no body. */
  framesLifterMissing: number;
  changedThePerson: boolean;
  /** How many people had hands at the bar (holding it and following it). Two or more: contested. */
  handsAtTheBar?: number;
  /** "under_the_bar" when the spotter lock chose between people at the bar; "hand_travel" otherwise. */
  decidedBy?: "hand_travel" | "under_the_bar";
};

function joint(joints: PoseJoint[], name: string): PoseJoint | null {
  const j = joints.find((x) => x.name === name);
  return j && j.confidence > MIN_JOINT_CONFIDENCE ? j : null;
}

function meanOf(joints: PoseJoint[], names: string[]): Point | null {
  const seen = names.map((n) => joint(joints, n)).filter((j): j is PoseJoint => j != null);
  if (seen.length === 0) return null;
  return { x: seen.reduce((s, j) => s + j.x, 0) / seen.length, y: seen.reduce((s, j) => s + j.y, 0) / seen.length };
}

function describe(joints: PoseJoint[], object: { x: number; y: number; width: number; height: number } | undefined, chosenByPhone: boolean): Body | null {
  const seen = joints.filter((j) => j.confidence > MIN_JOINT_CONFIDENCE);
  if (seen.length === 0) return null;
  const centre = { x: seen.reduce((s, j) => s + j.x, 0) / seen.length, y: seen.reduce((s, j) => s + j.y, 0) / seen.length };
  const wrists = meanOf(joints, ["leftWrist", "rightWrist"]);
  const ankles = meanOf(joints, ["leftAnkle", "rightAnkle"]);
  const shoulders = meanOf(joints, ["leftShoulder", "rightShoulder"]);
  const bodyHeight = ankles && shoulders ? Math.abs(shoulders.y - ankles.y) : 0;
  const handHeight = wrists && ankles && bodyHeight > 0.03 ? (wrists.y - ankles.y) / bodyHeight : null;
  const left = joint(joints, "leftShoulder");
  const right = joint(joints, "rightShoulder");
  const shoulderWidth = left && right && Math.hypot(left.x - right.x, left.y - right.y) > 0.02 ? Math.hypot(left.x - right.x, left.y - right.y) : FALLBACK_SHOULDER_WIDTH;
  const hands = ["leftWrist", "rightWrist"].map((n) => joint(joints, n)).filter((j): j is PoseJoint => j != null);
  const holds =
    object && hands.length > 0
      ? hands.some((h) => {
          // The box is reported by its centre.
          const dx = Math.max(Math.abs(h.x - object.x) - object.width / 2, 0);
          const dy = Math.max(Math.abs(h.y - object.y) - object.height / 2, 0);
          return Math.hypot(dx, dy) <= HOLDS_WITHIN_SHOULDER_WIDTHS * shoulderWidth;
        })
      : null;
  const objectSize = object ? Math.max(object.width, object.height) : 0;
  const reach = object && wrists && shoulders && objectSize > 0 ? (shoulders.y - wrists.y) / objectSize : null;
  return { joints, centre, handHeight, holds, chosenByPhone, handY: wrists?.y ?? null, objectY: object?.y ?? null, reach };
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * HALF)];
}

/** How closely the hands rose and fell with the object: their correlation, where the object moved. */
function followsTheObject(samples: { hand: number; object: number }[]): number | null {
  if (samples.length < AT_THE_BAR_MIN_FRAMES) return null;
  const mean = (pick: (s: { hand: number; object: number }) => number) => samples.reduce((sum, s) => sum + pick(s), 0) / samples.length;
  const handMean = mean((s) => s.hand);
  const objectMean = mean((s) => s.object);
  const objects = samples.map((s) => s.object);
  if (Math.max(...objects) - Math.min(...objects) < OBJECT_MOVED_AT_LEAST) return null;
  const cross = samples.reduce((sum, s) => sum + (s.hand - handMean) * (s.object - objectMean), 0);
  const squares = (pick: (s: { hand: number; object: number }) => number, centre: number) => samples.reduce((sum, s) => sum + (pick(s) - centre) * (pick(s) - centre), 0);
  const spread = Math.sqrt(squares((s) => s.hand, handMean) * squares((s) => s.object, objectMean));
  return spread > 0 ? cross / spread : null;
}

export function chooseTheLifter(frames: PoseFrame[]): { frames: PoseFrame[]; choice: LifterChoice | null } {
  const several = frames.filter((f) => f.tracked && (f.otherBodies?.length ?? 0) > 0).length;
  if (several === 0) return { frames, choice: null };

  const people: Person[] = [];
  frames.forEach((frame, index) => {
    if (!frame.tracked) return;
    const bodies = [describe(frame.joints, frame.coreMlImplement, true), ...(frame.otherBodies ?? []).map((j) => describe(j, frame.coreMlImplement, false))].filter(
      (b): b is Body => b != null,
    );
    const taken = new Set<number>();
    for (const body of bodies) {
      const candidates = people
        .filter((p) => !taken.has(p.id) && frame.timestamp - p.lastSeconds <= LINK_WITHIN_SECONDS)
        .map((p) => ({ p, d: Math.hypot(p.last.x - body.centre.x, p.last.y - body.centre.y) }))
        .filter((c) => c.d <= LINK_WITHIN_OF_FRAME)
        .sort((a, b) => a.d - b.d);
      const person: Person =
        candidates[0]?.p ??
        (() => {
          const made: Person = { id: people.length, last: body.centre, lastSeconds: frame.timestamp, frames: 0, framesChosenByPhone: 0, travel: 0, anchor: null, framesMeasuredAgainstObject: 0, framesHolding: 0, handAndObject: [], reach: [], byFrame: new Map() };
          people.push(made);
          return made;
        })();
      taken.add(person.id);
      person.last = body.centre;
      person.lastSeconds = frame.timestamp;
      person.frames += 1;
      if (body.chosenByPhone) person.framesChosenByPhone += 1;
      person.byFrame.set(index, body.joints);
      if (body.handHeight != null) {
        // Travel is counted in steps past a deadband, so jitter around one height adds nothing.
        if (person.anchor == null) person.anchor = body.handHeight;
        else if (Math.abs(body.handHeight - person.anchor) > TRAVEL_DEADBAND) {
          person.travel += Math.abs(body.handHeight - person.anchor);
          person.anchor = body.handHeight;
        }
      }
      if (body.holds != null) {
        person.framesMeasuredAgainstObject += 1;
        if (body.holds) person.framesHolding += 1;
      }
      if (body.handY != null && body.objectY != null) person.handAndObject.push({ hand: body.handY, object: body.objectY });
      if (body.reach != null && body.holds) person.reach.push(body.reach);
    }
  });

  const scoreOf = (p: Person) => p.travel * (1 + (p.framesMeasuredAgainstObject > 0 ? p.framesHolding / p.framesMeasuredAgainstObject : 0));
  const byTravel = [...people].sort((a, b) => scoreOf(b) - scoreOf(a));
  // THE SPOTTER LOCK: see the constants above.
  const atTheBar = byTravel.filter((p) => {
    const holding = p.framesMeasuredAgainstObject > 0 ? p.framesHolding / p.framesMeasuredAgainstObject : 0;
    return holding >= AT_THE_BAR_HOLDING_SHARE && (followsTheObject(p.handAndObject) ?? 0) >= AT_THE_BAR_FOLLOWS;
  });
  const under = atTheBar.filter((p) => (medianOf(p.reach) ?? Number.POSITIVE_INFINITY) <= UNDER_THE_BAR_REACH);
  const over = atTheBar.filter((p) => (medianOf(p.reach) ?? Number.NEGATIVE_INFINITY) >= OVER_THE_BAR_REACH);
  const underTheBar = atTheBar.length >= CONTESTED_FROM_PEOPLE && under.length > 0 && over.length > 0 ? under[0] : null;
  const ranked = underTheBar ? [underTheBar, ...byTravel.filter((p) => p !== underTheBar)] : byTravel;
  // ONE PERSON, POSSIBLY IN PIECES. Vision loses a body for a moment and the link breaks, so the
  // lifter can be two or three "people" end to end. One person is never in a frame twice: a piece
  // that shares no frame with the lifter so far is the same lifter, and is folded in. A piece that
  // shares only a few of its frames is the lifter too: a link that broke can pick the lifter up
  // again on a frame where the second person was also linked, so the two pieces meet there. It
  // fills the frames the lifter lacks and the lifter keeps its own where both have one. A second
  // person shares nearly every frame of theirs with the lifter and is never folded.
  const lifter = ranked[0];
  for (const piece of ranked.slice(1)) {
    const shared = [...piece.byFrame.keys()].filter((index) => lifter.byFrame.has(index)).length;
    if (shared > piece.byFrame.size * MAX_SHARED_FRAME_SHARE_OF_A_PIECE) continue;
    piece.byFrame.forEach((joints, index) => {
      if (!lifter.byFrame.has(index)) lifter.byFrame.set(index, joints);
    });
    lifter.handAndObject.push(...piece.handAndObject);
    lifter.reach.push(...piece.reach);
    lifter.frames += piece.frames;
    lifter.framesChosenByPhone += piece.framesChosenByPhone;
    lifter.travel += piece.travel;
    lifter.framesHolding += piece.framesHolding;
    lifter.framesMeasuredAgainstObject += piece.framesMeasuredAgainstObject;
    piece.frames = 0;
  }
  const byPhone = people.filter((p) => p.frames > 0).sort((a, b) => b.framesChosenByPhone - a.framesChosenByPhone)[0];

  let framesSwapped = 0;
  let framesLifterMissing = 0;
  const rebuilt = frames.map((frame, index) => {
    if (!frame.tracked) return frame;
    const mine = lifter.byFrame.get(index);
    if (mine === frame.joints) return { ...frame, otherBodies: undefined };
    if (mine) {
      framesSwapped += 1;
      // The hands, the 3D skeleton and the object lock on this frame were read for somebody else.
      return { ...frame, joints: mine, otherBodies: undefined, handJoints: undefined, body3DJoints: undefined, body3DHeightM: undefined, body3DHeightSource: undefined, bodyConfidence: undefined };
    }
    framesLifterMissing += 1;
    return { ...frame, tracked: false, joints: [], otherBodies: undefined, handJoints: undefined, body3DJoints: undefined, body3DHeightM: undefined, body3DHeightSource: undefined, bodyConfidence: undefined };
  });
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    frames: rebuilt,
    choice: {
      people: people.filter((p) => p.frames > 0).length,
      framesWithSeveralPeople: several,
      scores: ranked.filter((p) => p.frames > 0).slice(0, 4).map((p) => ({
        handTravel: round(p.travel),
        atTheObjectShare: p.framesMeasuredAgainstObject > 0 ? round(p.framesHolding / p.framesMeasuredAgainstObject) : null,
        frames: p.frames,
        followedByPhoneShare: round(p.framesChosenByPhone / p.frames),
        followsTheObject: ((v) => (v == null ? null : round(v)))(followsTheObject(p.handAndObject)),
        shouldersOverHands: ((v) => (v == null ? null : round(v)))(medianOf(p.reach)),
      })),
      framesSwapped,
      framesLifterMissing,
      changedThePerson: lifter !== byPhone,
      handsAtTheBar: atTheBar.length,
      decidedBy: underTheBar ? "under_the_bar" : "hand_travel",
    },
  };
}
