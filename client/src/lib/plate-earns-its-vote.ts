/* AN EARNED PLATE IS NOT OUTVOTED (round thirty-nine, 2026-12-14).
 *
 * Scott, on the RDL reading 22% short: "if we know ... what the dimensions or the barbell and plates
 * are, how are we 22% off? ... What is overwatch doing?" and "Why is overwatch picking rules? It
 * should know all rules and find which one is the most accurate." The plate is the one ruler whose
 * real size is KNOWN (Rule #5). Overwatch's blend takes the group of rulers that agree, and on the
 * RDL the group that agreed was the athlete's stored skeleton, the 3D bone and LiDAR, whose hand
 * distance is the floor distance times a 3D-pose depth ratio: three readings with one source. The
 * plate, right on average across the day's two sets (5.21 and 6.19 against the 5.75 the sensor
 * asks for), was outvoted on set 2 and outweighed on set 1.
 *
 * A plate is NOT trusted for being confident: the detector's confidence did not separate a good box
 * from a bad one (0.86 on the 12-07 RDL whose plate read +39%, and on the 12-14 set 1 at +5%). Two
 * signals the phone already measures did, across every paired take with a plate:
 *   1. IT RODE WITH THE HANDS: the offset from the plate to the hands held steady, the existing
 *      MIN_EQUIPMENT_AGREEMENT_FRAMES / MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS test. Both 12-14 RDL
 *      plates held to 0.15 and 0.12 grips; every plate that read wrong since the detector's outline
 *      retrain wandered 0.36 to 0.90 (12-07 RDL 0.48, benches 0.36-0.90).
 *   2. ITS BOX IS A BELIEVABLE SIZE: the box against the size the other rulers expect
 *      (objectGate.plateBoxToExpectedRatio). The old detector's -50% RDL plates were boxed 2.0-2.2x;
 *      the 12-14 plates 0.93 and 0.72.
 * A plate that passes both JOINS the agreeing group at its own uncertainty, whatever the group
 * says; it is never made the only voter, and nothing is refused (Rule #1). It passes on two of the
 * fourteen plate takes on record, both 12-14 RDLs: the next takes are this rule's test, and
 * `calibration.plateEarnedVote` records every input so it can be judged. */
import { MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS, MIN_EQUIPMENT_AGREEMENT_FRAMES } from "./equipment-bar-point";

/** The plate's box over the box the other rulers expect, inside which the box is believable. */
export const PLATE_BOX_RATIO_LOW = 0.67;
export const PLATE_BOX_RATIO_HIGH = 1.5;
const HALF = 2;

export type PlateRidingMeasure = { frames: number; spreadGrips: number | null; rode: boolean };

/** How steadily the plate rode with the hands, from per-frame vertical positions in any one unit
 *  (pixels before the scale is set) and the grip span in the same unit. Scale-free by construction,
 *  so it can be measured before the scale vote. A frame needs both the plate and the hands. */
export function measurePlateRiding(samples: readonly { handsY: number | null; plateY: number | null }[], gripUnits: number | null): PlateRidingMeasure {
  const dy = samples.flatMap((s) => (s.handsY != null && s.plateY != null ? [s.handsY - s.plateY] : []));
  if (dy.length === 0 || gripUnits == null || !(gripUnits > 0)) return { frames: dy.length, spreadGrips: null, rode: false };
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / HALF)];
  const m = median(dy);
  const spreadGrips = median(dy.map((v) => Math.abs(v - m))) / gripUnits;
  return {
    frames: dy.length,
    spreadGrips,
    rode: dy.length >= MIN_EQUIPMENT_AGREEMENT_FRAMES && spreadGrips <= MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS,
  };
}

export type PlateVerdict = { earned: boolean; boxRatio: number | null; joined: boolean; scaleBefore: number | null; scaleAfter: number | null };

type Voter = { source: string; scale: number; uncertaintyFraction: number };

/** The blend's answer with an earned plate in it. `voters` are every candidate the blend was
 *  handed; `agreedSources` the group it chose; `plateFreeScale` the blend without the plate (the
 *  size the other rulers expect the box to be). A plate already in the group, or one that has not
 *  earned its vote, leaves the scale as it was. */
export function joinEarnedPlate(input: {
  voters: readonly Voter[];
  agreedSources: readonly string[];
  scale: number | null;
  plateFreeScale: number | null;
  rodeWithHands: boolean;
}): PlateVerdict {
  const plate = input.voters.find((v) => v.source === "plate");
  const boxRatio = plate && input.plateFreeScale ? input.plateFreeScale / plate.scale : null;
  const earned = plate != null && input.rodeWithHands && boxRatio != null && boxRatio >= PLATE_BOX_RATIO_LOW && boxRatio <= PLATE_BOX_RATIO_HIGH;
  const inGroup = input.agreedSources.includes("plate");
  if (!plate || !earned || inGroup || input.scale == null) {
    return { earned, boxRatio, joined: false, scaleBefore: input.scale, scaleAfter: input.scale };
  }
  const weight = (u: number) => 1 / (u * u);
  const group = input.voters.filter((v) => input.agreedSources.includes(v.source));
  const groupWeight = group.reduce((sum, v) => sum + weight(v.uncertaintyFraction), 0);
  const plateWeight = weight(plate.uncertaintyFraction);
  const scaleAfter = (groupWeight * input.scale + plateWeight * plate.scale) / (groupWeight + plateWeight);
  return { earned, boxRatio, joined: true, scaleBefore: input.scale, scaleAfter };
}
