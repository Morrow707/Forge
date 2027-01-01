import { joinEarnedPlate } from "./plate-earns-its-vote";
import { LIFTS_WHERE_THE_BODY_MODEL_VOTES, LIFTS_WHERE_THE_SKELETON_VOTES, SKELETON_UNEARNED_UNCERTAINTY } from "@shared/athlete-body-model";
import { lidarLensOfRow,
  candidatesAsFilmedWithBodyModel,
  errorPctAgainstSensor,
  type LedgerRow,
} from "@shared/accuracy-ledger";
import {
  reconcileScaleEstimates,
  coreMlBoxUncertaintyForConfidence,
  CALIBRATION_REFERENCES,
  PLATE_TO_GRIP_RATIO_LOW,
  type ScaleEstimate,
} from "./pose-tracking";
import { postureForExercise, postureAllowsHeightCalibration, romBucketForExercise } from "./exercise-camera-profile";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { learnedLidarFor, LIDAR_VERSIONS } from "@shared/lidar-learning";
import { FEET_DEPTH_UNCERTAINTY } from "./lidar-floor-ruler";
import { PLATE_MIN_REPS_FOR_RULER, PLATE_REPS_ALIKE, PLATE_SETS_SCALE_MIN_FOLLOWED_SHARE } from "./plate-ruler-read";

const PER_CENT = 100;

/* THE LEDGER REPLAY, moved out of the-ledger-replays-every-paired-take.test.ts on 2026-11-11 so
 * the same code that PINS every sealed take also SWEEPS a proposed setting across them
 * (scripts/sweep-lift-setting.ts). Two copies of a replay would be two measurements; this is one.
 *
 * WHY THE SWEEP EXISTS. Scott, 2026-11-11: "every week we start high, get it dialed in, then the
 * next week they are high again". The settings were holding -- the ledger proves it -- but each
 * week's step was chosen on that week's one or two takes, and the same lift reads 10-20% apart
 * between takes with nothing changed (bench 11-06 +2% against 11-10 -9% at one record). A step
 * chosen on one take is mostly that take's wobble. `errorPctFor` with a patch answers what a
 * proposed setting does to EVERY take of the lift, which is the number a step is chosen on now
 * (shared/lift-standing.ts holds the rule).
 *
 * Read by a test and a script, never by a page. */

export type ReplayOptions = { applyLearnedLidar?: boolean; /** Read the take from its blended scale though its plate could set the size (the stress test and the scale sweeps ask about the blend). */ withoutPlateRuler?: boolean; /** Filled by the replay with LiDAR's reading over the other rulers' blend, as the blend saw them. */ probe?: { lidarOverBody?: number | null } };

/** The row with a learned LiDAR correction applied to its LiDAR candidate, as the phone applies it. */
export function learnedLidarRow(row: LedgerRow, v: { biasFraction: number; uncertaintyFloor: number }): LedgerRow {
  const lidar = row.uncertaintiesAsFilmed.lidar;
  if (lidar == null) return row;
  return {
    ...row,
    candidates: row.candidates.map((c) => (c.source === "lidar" ? { ...c, scaleX1000: c.scaleX1000 / (1 + v.biasFraction) } : c)),
    uncertaintiesAsFilmed: { ...row.uncertaintiesAsFilmed, lidar: Math.max(lidar, v.uncertaintyFloor) },
  };
}

/** A proposed change to one lift's scale settings: the four the replay reads. */
export type LedgerSettingsPatch = Partial<{
  plateScaleBias: number;
  heightRulerUncertainty: number;
  biacromialToleranceFraction: number;
  depthRulerUncertainty: number;
  body3DCorrectedUncertainty: number;
  lidarOutvotedBeyond: number;
  lidarBodyCheckBeyond: number;
  lidarOverBodyExpected: number;
}>;

/** The live pipeline's uncertainty for a ruler, EVERY ONE READ BY NAME so a refit of any of the
 *  four reaches this file. The first draft typed `0.2` for the two 3D rulers, which is the same
 *  defect this file is about -- a frozen value beside live constants -- in the file that exists
 *  to catch it. `shoulder_width` takes BIACROMIAL_TOLERANCE_FRACTION because that is its FLOOR
 *  (e70cc096 made it `max(floor, spanSpreadFraction, gripFloor)`), and a sealed row carries no
 *  frames, so the floor is the most this replay can know. */
/* THE LIVE UNCERTAINTIES ARE THIS LIFT'S OWN, read off the registry exactly as the bar dialog
 * reads them, because since 2026-10-29 a lift can carry a FITTED_OVERRIDES entry and a replay
 * that read the module constants would certify a blend no phone produces -- the hybrid this
 * file exists to refuse, one layer up. The module constants are still imported and asserted
 * below so the registry's defaults cannot drift from them unnoticed. */
export function liveUncertainty(source: string, exercise: string, row?: LedgerRow, patch: LedgerSettingsPatch = {}): number {
  const t = { ...cameraTunablesFor(exercise, romBucketForExercise(exercise)).values, ...patch };
  if (source === "height") return t.heightRulerUncertainty;
  // The floor is the constant; the span's own spread on the day is a fact about the take, and the
  // phone states the larger of the two (the 10-30 row set 2 shipped at 0.317 over a 0.2 floor).
  // And the grip's loosening, a property of the take the row records since 2026-11-23.
  if (source === "shoulder_width") return Math.max(t.biacromialToleranceFraction, row?.shoulderSpanSpreadFraction ?? 0, row?.shoulderGripFloorFraction ?? 0);
  if (source === "depth") return t.depthRulerUncertainty;
  if (source === "box") return t.boxRulerUncertainty;
  // LIDAR STATES ITS OWN UNCERTAINTY FROM THE TAKE'S GEOMETRY (geometryUncertainty, the hands'
  // carry in quadrature): a property of the take like the shoulder span's spread, so it is read
  // off the row as filmed. No registry number decides it (round thirty-one, 2026-12-01).
  // THE ATHLETE'S ONE SKELETON STATES ITS OWN UNCERTAINTY ON THE TAKE (how well its settled bones
  // agreed), like LiDAR below; a row whose candidates carry `body_model` carries what it stated.
  // The row's body_model candidate is the athlete's skeleton (it voted from 2026-12-07): at what it
  // stated where it has earned its vote, and no tighter than SKELETON_UNEARNED_UNCERTAINTY elsewhere
  // (round thirty-nine), exactly as the phone does.
  if (source === "body_model" && row?.uncertaintiesAsFilmed.body_model != null)
    return LIFTS_WHERE_THE_SKELETON_VOTES.includes(row.exercise)
      ? row.uncertaintiesAsFilmed.body_model
      : Math.max(row.uncertaintiesAsFilmed.body_model, SKELETON_UNEARNED_UNCERTAINTY);
  if (source === "lidar") {
    const u = row?.uncertaintiesAsFilmed.lidar;
    if (u == null) throw new Error(`${row?.id ?? exercise}: a LiDAR candidate with no as-filmed uncertainty`);
    return u;
  }
  // The plate's own height, read off the saved clip (plate-ruler.ts), states what the take stated.
  if (source === "plate_ruler") {
    const u = row?.uncertaintiesAsFilmed.plate_ruler;
    if (u == null) throw new Error(`${row?.id ?? exercise}: a plate-ruler candidate with no as-filmed uncertainty`);
    return u;
  }
  if (source === "plate") {
    // What `computeReferenceObjectScale` states for a bumper plate the detector boxed: the casting
    // tolerance over the nominal diameter, in quadrature with the detector's own measured noise.
    // The 2026-10-19 RDL set 2 row is the one take so far with a plate in the vote.
    const plate = CALIBRATION_REFERENCES.find((r) => r.id === "bumper_plate_perform_better");
    if (!plate) throw new Error("the bumper plate reference is gone from CALIBRATION_REFERENCES");
    // FLOORED BY THE BAND THIS TAKE'S OWN CONFIDENCE EARNED since 2026-10-31. Read off the row,
    // never a constant: the floor is a fact about the take in exactly the way the shoulder span's
    // spread is, and a replay through the pooled value alone would weight the 10-30 row's six
    // frames at 0.44 as if they were the bench's 205 at 0.93. A row with no plate in the vote
    // never reaches this branch, so the missing field decides nothing.
    return Math.hypot(
      plate.toleranceM / plate.nominalSizeM,
      coreMlBoxUncertaintyForConfidence(row?.plateMeanCoreMlConfidence ?? null),
    );
  }
  return t.body3DCorrectedUncertainty;
}

export function blendX1000(
  candidates: readonly { source: string; scaleX1000: number }[],
  uncertaintyFor: (source: string) => number,
): number {
  const verdict = reconcileScaleEstimates(
    candidates.map((c) => ({
      source: c.source as "body_3d",
      scale: c.scaleX1000 / 1000,
      uncertaintyFraction: uncertaintyFor(c.source),
    })),
  );
  if (verdict.scale == null) throw new Error("the blend returned no scale");
  return verdict.scale * 1000;
}

/** The take as the build that filmed it saw it. */
export function asFilmedX1000(row: LedgerRow): number {
  // A take filmed with a learned LiDAR version applied carries the reading before it and the
  // version's id; the phone's blend saw the corrected reading.
  const version = row.lidarVersionAsFilmed ? LIDAR_VERSIONS.find((v) => v.id === row.lidarVersionAsFilmed) : null;
  if (row.lidarVersionAsFilmed && !version) throw new Error(`${row.id}: LiDAR version "${row.lidarVersionAsFilmed}" is not on record`);
  if (version) row = learnedLidarRow(row, version);
  const plateBias = row.plateScaleBiasAsFilmed ?? 1;
  const asFilmed = candidatesAsFilmedWithBodyModel(row).map((c) =>
    c.source === "plate" ? { ...c, scaleX1000: c.scaleX1000 * plateBias } : c,
  );
  const blend = blendX1000(asFilmed, (s) => {
    // row.bodyModel is the per-lift bones; it states its own uncertainty only where IT voted as filmed.
    // A body_model candidate the skeleton supplied (2026-12-07 to 12-14) keeps its row uncertainty.
    if (s === "body_model" && row.bodyModel && row.bodyModelVotedAsFilmed) return row.bodyModel.uncertaintyFraction;
    const u = row.uncertaintiesAsFilmed[s];
    if (u == null) throw new Error(`${row.id}: no as-filmed uncertainty for "${s}"`);
    return u;
  });
  // An earned plate joined after the blend (round thirty-nine). The candidates must reproduce the
  // blend before the join; only then is the recorded scale after it the one this row shipped.
  const join = row.plateJoinedAsFilmed;
  const shipped = join && Math.abs(blend / join.beforeX1000 - 1) < 0.0001 ? join.afterX1000 : blend;
  return row.workingHandScaleAppliedAsFilmed && row.workingHandScaleRatio != null ? shipped * row.workingHandScaleRatio : shipped;
}

/** The same candidates through the pipeline as it stands, posture gate included -- because a
 *  relabel moves a take as far as a refit does and is a different event. */
export function liveX1000(row: LedgerRow, patch: LedgerSettingsPatch = {}, opts: ReplayOptions = {}): number {
  // LIDAR'S LEARNED VERSION FOR THE LIFT, applied exactly as the phone applies it
  // (shared/lidar-learning.ts), so the replay never certifies a blend no phone produces. The
  // learner itself replays with it off and supplies its own candidate correction.
  // ROUND FORTY-SIX: a scene read before a standing athlete stood there does not vote, and a thin
  // scan's distance gives way to LiDAR's own depth at the feet (lidar-floor-ruler.ts). Neither
  // reading takes a version learned from the lens-height geometry.
  const atFeetDepth = row.lidarFeetDepthOverDistance != null && row.uncertaintiesAsFilmed.lidar != null;
  if (row.lidarSceneReadOnTheFeet) {
    row = { ...row, candidates: row.candidates.filter((c) => c.source !== "lidar") };
  } else if (atFeetDepth) {
    const over = row.lidarFeetDepthOverDistance as number;
    row = {
      ...row,
      candidates: row.candidates.map((c) => (c.source === "lidar" ? { ...c, scaleX1000: c.scaleX1000 * over } : c)),
      uncertaintiesAsFilmed: { ...row.uncertaintiesAsFilmed, lidar: Math.hypot(row.uncertaintiesAsFilmed.lidar as number, FEET_DEPTH_UNCERTAINTY) },
    };
  }
  const learned =
    opts.applyLearnedLidar === false || row.lidarSceneReadOnTheFeet || atFeetDepth
      ? null
      : learnedLidarFor(row.exercise, undefined, row.lidarReadAt, lidarLensOfRow(row));
  if (learned) row = learnedLidarRow(row, learned);
  const heightVotesToday = postureAllowsHeightCalibration(postureForExercise(row.exercise));
  // THE STATURE YARDSTICK RUNS EXACTLY WHERE THE HEIGHT RULER VOTES (2026-11-06), so a candidate it
  // convicted on a posture where it no longer runs is admitted today; a grip refusal stands, since
  // a sealed row carries no span to re-judge it with. See LedgerRow.rejectedAsFilmed.
  const stillRefused = new Set(
    (row.rejectedAsFilmed ?? [])
      .filter((r) => r.yardstick === "grip" || heightVotesToday)
      .map((r) => r.source),
  );
  const candidates = (heightVotesToday
    ? row.candidates
    : row.candidates.filter((c) => c.source !== "height")
  ).filter((c) => !stillRefused.has(c.source))
    // A disc under the grip floor is refused today (round twenty-seven); a row that recorded its
    // plate-to-grip ratio is re-judged against it. See LedgerRow.plateToGripRatio.
    .filter((c) => !(c.source === "plate" && row.plateToGripRatio != null && row.plateToGripRatio < PLATE_TO_GRIP_RATIO_LOW))
    // The lift's own plate bias (round forty), as the bar tracker applies it.
    .map((c) => (c.source === "plate" ? { ...c, scaleX1000: c.scaleX1000 * plateBiasFor(row.exercise, patch) } : c));
  // The remembered bones vote where the phone lets them (LIFTS_WHERE_THE_BODY_MODEL_VOTES), at
  // the uncertainty they stated on the take.
  // On the phone the skeleton's vote replaces the per-lift bones' (bodyModelScale in the bar tracker),
  // so a row whose candidates already carry the skeleton gets no second body_model vote.
  // Where the lift's own bones have earned their vote and the skeleton has not, the bones vote
  // instead of it (round thirty-nine), as the bar tracker decides.
  const bonesEarned = row.bodyModel != null && LIFTS_WHERE_THE_BODY_MODEL_VOTES.includes(row.exercise);
  const skeletonYields = bonesEarned && !LIFTS_WHERE_THE_SKELETON_VOTES.includes(row.exercise);
  const voting = skeletonYields ? candidates.filter((c) => c.source !== "body_model") : candidates;
  const skeletonInRow = voting.some((c) => c.source === "body_model");
  const bodyModel = row.bodyModel && !skeletonInRow && bonesEarned ? row.bodyModel : null;
  const withBodyModel = bodyModel ? [...voting, { source: "body_model", scaleX1000: bodyModel.scaleX1000 }] : voting;
  const uncertaintyOf = (s: string) => (s === "body_model" && bodyModel ? bodyModel.uncertaintyFraction : liveUncertainty(s, row.exercise, row, patch));
  // AN EARNED PLATE IS NOT OUTVOTED (round thirty-nine): see plate-earns-its-vote.ts, which the bar
  // tracker calls with the same inputs. A row records whether its plate rode with the hands.
  const voters = withBodyModel.map((c) => ({ source: c.source, scale: c.scaleX1000 / 1000, uncertaintyFraction: uncertaintyOf(c.source) }));
  const outvotedBeyond = patch.lidarOutvotedBeyond ?? cameraTunablesFor(row.exercise, romBucketForExercise(row.exercise)).values.lidarOutvotedBeyond;
  const tuned = { ...cameraTunablesFor(row.exercise, romBucketForExercise(row.exercise)).values, ...patch };
  const bodyCheck = tuned.lidarBodyCheckBeyond > 0 ? { expectedOverBody: tuned.lidarOverBodyExpected, beyond: tuned.lidarBodyCheckBeyond } : null;
  const verdict = reconcileScaleEstimates(voters as ScaleEstimate[], undefined, outvotedBeyond, bodyCheck);
  if (opts.probe) {
    const lidar = voters.find((v) => v.source === "lidar");
    const rest = voters.filter((v) => v.source !== "lidar");
    const without = rest.length >= 2 ? reconcileScaleEstimates(rest as ScaleEstimate[]).scale : null;
    opts.probe.lidarOverBody = lidar && without ? lidar.scale / without : null;
  }
  // The blend is this verdict's, with the lift's own outvote line: a blend taken without it would
  // certify a scale the phone does not produce on a take where the line lets LiDAR go.
  if (verdict.scale == null) throw new Error("the blend returned no scale");
  const blendBefore = verdict.scale * 1000;
  const plateFree = voters.some((v) => v.source === "plate") ? reconcileScaleEstimates(voters.filter((v) => v.source !== "plate") as ScaleEstimate[], undefined, outvotedBeyond, bodyCheck).scale : null;
  const joined = joinEarnedPlate({
    voters,
    agreedSources: verdict.agreedSources,
    scale: blendBefore / 1000,
    plateFreeScale: plateFree,
    rodeWithHands: row.plateRodeWithHands === true,
  });
  const plateJoinsHere = cameraTunablesFor(row.exercise, romBucketForExercise(row.exercise)).values.earnedPlateJoins > 0;
  const blend = plateJoinsHere ? (joined.scaleAfter ?? blendBefore / 1000) * 1000 : blendBefore;
  // The scale is taken at the working hand on a bent-over one-arm lift (round thirty-seven).
  const agreed = row.workingHandAtAgreedScale;
  const lidarCandidate = row.candidates.find((c) => c.source === "lidar")?.scaleX1000;
  if (agreed && lidarCandidate != null && lidarCandidate > 0) {
    // The phone's rule (bodyDistanceForHand): the same lens puts a body at the agreed scale this far away.
    const bodyDistanceM = (blend * agreed.lidarDistanceM) / lidarCandidate;
    if (!(bodyDistanceM > agreed.halfShoulderM)) return blend;
    return (blend * (bodyDistanceM + (agreed.near ? -agreed.halfShoulderM : agreed.halfShoulderM))) / bodyDistanceM;
  }
  return row.workingHandScaleRatio != null ? blend * row.workingHandScaleRatio : blend;
}

function plateBiasFor(exercise: string, patch: LedgerSettingsPatch): number {
  return patch.plateScaleBias ?? cameraTunablesFor(exercise, romBucketForExercise(exercise)).values.plateScaleBias;
}

/** THE PLATE'S OWN HEIGHT SETS THE SIZE where the lift's record asks for it and the take's plate
 *  read can serve as a ruler (plate-ruler-read.ts, 2026-12-29): three or more alike reps, followed
 *  on half its reads. Then the take reads at the plate's range, whatever the blend says, exactly
 *  as the bar tracker measures the hands' reps with the plate's ruler. Null when the blend stands. */
export function plateRulerErrorPct(row: LedgerRow, opts: ReplayOptions = {}): number | null {
  const p = row.plateRuler;
  if (!p || opts.withoutPlateRuler) return null;
  if (!(cameraTunablesFor(row.exercise, romBucketForExercise(row.exercise)).values.plateRulerSetsScale > 0)) return null;
  const alike = p.repSpread != null && p.repSpread <= PLATE_REPS_ALIKE;
  if (p.reps < PLATE_MIN_REPS_FOR_RULER || !alike || p.followedShare < PLATE_SETS_SCALE_MIN_FOLLOWED_SHARE) return null;
  return (p.romCm / row.sensorRomCm - 1) * PER_CENT;
}

/** The take's error against its sensor, in per cent, through the live pipeline with an optional
 *  proposed patch to its lift's settings. */
export function errorPctFor(row: LedgerRow, patch: LedgerSettingsPatch = {}, opts: ReplayOptions = {}): number {
  return plateRulerErrorPct(row, opts) ?? errorPctAgainstSensor(liveX1000(row, patch, opts), row);
}
