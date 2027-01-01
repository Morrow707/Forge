/** THE ACCURACY LEDGER: one row per sensor-paired take, carrying its INPUTS beside its error.
 *
 * CLAUDE.md asked for this on 2026-10-19 and named the failure it exists to stop: "an RDL that
 * read -3.7% on 10-08 reads +12.0% today with no code change between them ... invisible to every
 * test because no test has a height on file." A camera comparison is a function of its inputs,
 * and every input but the candidate scales was being thrown away the moment the session ended.
 *
 * WHAT WENT WRONG WITHOUT IT, measured 2026-10-23 and the reason this file exists in this shape.
 * Two pinned OVR guards -- `height-ruler-uncertainty.test.ts` and
 * `four-lifts-beside-ovr-2026-10-05.test.ts` -- each hand-rolled a blend from their take's real
 * candidate scales, typed the shoulder ruler's uncertainty as a literal `0.1`, and imported
 * `HEIGHT_RULER_UNCERTAINTY` by name. Both halves were defensible on the day they were written
 * and together they are neither thing:
 *
 *   - the `0.1` is CORRECT HISTORY. `BIACROMIAL_TOLERANCE_FRACTION` was 0.1 from 2026-09-09
 *     (2a19782c) until e70cc096 on 2026-10-06 moved it to 0.2 and made it a FLOOR, and all four
 *     rows below reproduce their shipped scale to 0.0000% at the uncertainties recorded here.
 *     Deleting that literal as "stale" -- which a review proposed -- would have replaced four
 *     faithful records with four fictions.
 *   - and the imported constant is LIVE, so a refit of it silently rewrote a sealed comparison.
 *
 * So each guard asserted a HYBRID: the 10-04 squat read -7.98% as filmed and reads -5.97% today,
 * and the guard asserts +1.21%. No build ever produced that number. The assertion passed 5/5
 * throughout and could not have failed, because the one input a refit can reach was pinned by
 * hand and the one it could not was read live.
 *
 * THE RULE THIS FILE ENFORCES: a sealed take states EVERY uncertainty it was measured with, and
 * is replayed twice -- once as filmed, which must reproduce the scale the phone actually shipped,
 * and once through the live constants, whose answer is RECORDED here. The first proves the row is
 * a record rather than a reconstruction. The second is the ratchet: a refit moves `liveErrorPct`,
 * the replay goes red, and updating it is how a constant's cost on every already-measured take
 * becomes visible in the diff instead of seventeen days later.
 *
 * It records and gates nothing (Rule #1): no capture is refused, no number is corrected, and
 * `FITTED_OVERRIDES` stays empty. A ledger is a mechanism, not a fitted number, so it is SHARED
 * across every movement -- the test CLAUDE.md's own "what 'its own numbers' means" section sets.
 *
 * NO IMPORTS ON PURPOSE. The replay needs `reconcileScaleEstimates` from
 * `client/src/lib/pose-tracking.ts`, which `bundle-budget.test.ts` keeps out of the eager entry;
 * importing it from `shared/` would be a route into that bundle for every page. The data lives
 * here, where the server's export can read it too, and the replay lives in the client test beside
 * the pipeline it replays.
 */

/** A ruler that voted on a take's scale. The string, not a union of the pipeline's type, because
 *  a ledger row is a historical record and a source retired from the pipeline must stay readable
 *  in the rows that used it. */
export type LedgerRulerSource = string;

export type LedgerCandidate = {
  readonly source: LedgerRulerSource;
  /** Metres per unit x1000, exactly as `trackingDiagnostics.calibration.scaleCandidates` carries
   *  it. Scaled by a thousand only so the digits are readable in a diff. */
  readonly scaleX1000: number;
};

export type LedgerRow = {
  /** Stable, sortable, and the thing a note or a commit message cites. */
  readonly id: string;
  /** The day it was filmed, not the day the row was written. */
  readonly date: string;
  /** The iOS build on the phone, from the run list. Null where it was not recorded. */
  readonly build: number | null;
  readonly exercise: string;
  /** The commit the take was filmed ON -- what makes the uncertainties below checkable. */
  readonly filmedOnCommit: string;

  /** Every candidate the blend was handed, as the export carries them. */
  readonly candidates: readonly LedgerCandidate[];
  /** WHAT EACH RULER STATED ON THE DAY. The half that was being thrown away: without it a row
   *  cannot be replayed, and a replay that borrows today's value is not a record of anything. */
  readonly uncertaintiesAsFilmed: Readonly<Record<LedgerRulerSource, number>>;
  /** Whether the height ruler voted. It is a separate fact from its uncertainty, because a
   *  posture LABEL decides it: both RDLs below shipped WITH a height ruler, and the hinge fix of
   *  2026-10-05 means today's pipeline would not admit one at all. A refit and a relabel move a
   *  take by similar amounts and are not the same event. */
  readonly heightRulerVotedAsFilmed: boolean;
  /** A CANDIDATE THE PHONE REFUSED BEFORE THE BLEND, AND WHICH YARDSTICK REFUSED IT. Listed in
   *  `candidates` (it was measured) and excluded from the as-filmed blend (it never voted), so the
   *  row still replays to the shipped scale. The live replay re-admits a `height` refusal on a
   *  posture where the stature yardstick no longer runs (since 2026-11-06 it runs only where the
   *  height ruler may vote, `postureAllowsHeightCalibration`): the 11-06 bench's shoulder ruler,
   *  convicted by a supine athlete's "stature" of 163.6in, is the case. A `grip` refusal stands
   *  either way, because a sealed row has no span to re-judge it with. */
  readonly rejectedAsFilmed?: readonly { source: LedgerRulerSource; yardstick: "height" | "grip"; impliedHeightIn?: number }[];
  /** THE SHOULDER SPAN'S OWN SCATTER ON THIS TAKE, where the export carries it
   *  (`shoulderRuler.spanSpreadFraction`). A property of the TAKE, not a constant: the shoulder
   *  ruler states `max(floor, spread, gripFloor)`, and a replay through the live floor alone would
   *  weight a jittery span as if it were steady. Set only where the spread exceeded the floor on
   *  the day (the 10-30 row set 2, 0.317 against 0.2); absent means the floor was what shipped. */
  readonly shoulderSpanSpreadFraction?: number;
  /** THE GRIP'S LOOSENING OF THE SHOULDER RULER ON THIS TAKE (2026-11-23). The phone states the
   *  shoulder ruler at `max(floor, spread, gripFloor)`, and the grip floor is a property of the
   *  take (how far the grip span sat past what a shoulder span allows), like the spread above. A
   *  sealed row carried neither, so the live replay stated every back squat's shoulder ruler at
   *  the bare 0.2 floor while the phone stated 0.34-0.56 -- and the ledger said the squat read
   *  HIGH on the very takes that read 4-5% LOW as filmed (round twenty-five). Set on the rows
   *  whose shoulder ruler shipped above the floor for that reason; it is the as-filmed value. */
  readonly shoulderGripFloorFraction?: number;
  /** THE PLATE'S BOX OVER THE GRIP SPAN, as filmed (`calibration.plateToGripRatio`). Recorded from
   *  round twenty-seven, when a disc under the grip floor stopped being excused (a disc is excused
   *  for reading too big beside a foreshortened grip, never too small); the live replay refuses
   *  the plate on a row whose ratio is under that floor. Absent on older rows, which are left as
   *  they were filmed. */
  readonly plateToGripRatio?: number;
  /** WHAT THE ATHLETE'S REMEMBERED BONES READ ON THIS TAKE (`calibration.bodyModel`), and the
   *  uncertainty they stated, where the take carried one. It did not vote as filmed on any row so
   *  far, so the as-filmed replay leaves it out; the live replay adds it on a lift in
   *  LIFTS_WHERE_THE_BODY_MODEL_VOTES, because that is what the phone does now (2026-11-23: the
   *  RDL votes, and without this field the ledger could not see the vote at all). */
  readonly bodyModel?: { readonly scaleX1000: number; readonly uncertaintyFraction: number };
  /** TRUE ON A TAKE WHOSE REMEMBERED BONES ACTUALLY VOTED ON THE PHONE (`calibration.bodyModel.voted`),
   *  so the as-filmed replay blends them in at the uncertainty they stated and reproduces the scale
   *  that shipped. First on the 2026-11-23 RDL set 4 (build 834). */
  readonly bodyModelVotedAsFilmed?: boolean;
  /** THE DETECTOR'S OWN MEAN CONFIDENCE ON THIS TAKE, where a plate joined the vote
   *  (`objectDetection.avgCoreMlConfidence`). A property of the TAKE, like the span's spread
   *  above, and for the identical reason: since 2026-10-31 the plate's uncertainty is FLOORED by
   *  the band its confidence earned on held-out images, so a replay through the pooled constant
   *  alone would weight the 10-30 row's six frames at 0.44 as if the detector had been as sure of
   *  them as of the bench's 205 frames at 0.93. Set on every row whose candidates include a
   *  plate; absent means no plate was in the vote and the field decides nothing. */
  readonly plateMeanCoreMlConfidence?: number;
  /** WHETHER THE PLATE RODE WITH THE HANDS on this take (round thirty-nine): at least
   *  MIN_EQUIPMENT_AGREEMENT_FRAMES frames with its offset from the hands steady to
   *  MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS, read off the export's trace.equipmentAgreementFrames and
   *  equipmentOffsetSpreadGrips. With a believable box it earns a vote no group can outvote
   *  (client/src/lib/plate-earns-its-vote.ts). Absent where the take recorded neither. */
  readonly plateRodeWithHands?: boolean;
  /** The plateScaleBias the filming build multiplied the plate candidate by (the Bench Press 1.05 from
   *  round forty, 2026-12-15). The candidate above is the plate's own reading before it. Absent = 1. */
  readonly plateScaleBiasAsFilmed?: number;
  /** Where an EARNED plate joined the group after the blend (round thirty-nine,
   *  `calibration.plateEarnedVote`): the blend before the join and the scale after it. The as-filmed
   *  replay must reproduce `beforeX1000` from the candidates and then ships `afterX1000`, because the
   *  join is the phone's own later step. Absent = no join. */
  readonly plateJoinedAsFilmed?: { readonly beforeX1000: number; readonly afterX1000: number };

  /** The scale the phone really used, x1000. The replay must reproduce this -- unless
   *  `shippedUnderDefect` names the rule that produced it and has since been fixed. */
  readonly shippedScaleX1000: number;
  /** SET ONLY WHEN THE SHIPPED SCALE CAME OUT OF A RULE THAT WAS WRONG AND IS GONE. A mechanism
   *  fix is the one change the as-filmed replay cannot absorb: the inputs are sealed, the rule is
   *  not, and a row whose shipped number depended on the old rule will never replay to it again.
   *  Such a row keeps its shipped scale as history and says here which rule made it, and the
   *  replay asserts the OPPOSITE of the usual check -- that the fixed pipeline no longer
   *  reproduces the defect. Never set this to excuse a row that simply does not replay. */
  readonly shippedUnderDefect?: string;
  /** How this take's LiDAR reading got from the floor to the hands (shared/lidar-learning.ts,
   *  LidarReadAt), recorded from 2026-12-08. A learned LiDAR version is a correction for one kind
   *  of reading; a row without the field was sealed before kinds were recorded. */
  readonly lidarReadAt?: "feet" | "over_the_feet" | "pose_depth" | "feet_depth" | "scene";
  /** ROUND FORTY-SIX, 2026-12-28. The take's floor scan saw no floor, so its LiDAR candidate is the
   *  scene's depth, read at Record before a standing athlete walked into place. On a lift done on
   *  the feet that reading no longer votes (lidar-floor-ruler.ts), so the live replay leaves the
   *  LiDAR candidate out; the as-filmed replay keeps it, because the phone led with it. */
  readonly lidarSceneReadOnTheFeet?: boolean;
  /** ROUND FORTY-SIX. LiDAR's own depth at the feet over the distance its thin floor scan worked
   *  out (`feetSpotAnkleDepthM / distanceM`), on a take where the scan saw under 15% floor and the
   *  two sat more than 10% apart. The phone now takes the depth at the feet as the distance on
   *  such a take, stated looser, with no learned version; the live replay does the same. */
  readonly lidarFeetDepthOverDistance?: number;
  /** The lens the take was filmed through (shared/lidar-learning.ts, LidarLens), recorded from
   *  2026-12-18. Read it with `lidarLensOfRow`: a row without the field is a 0.5x take. */
  readonly lidarLens?: "wide" | "ultraWide";
  /** THE SCALE AT THE WORKING HAND OVER THE SCALE AT THE BODY (`calibration.workingHandDepth.ratio`),
   *  on a bent-over one-arm lift whose facing was clear. Every ruler measures the body; the hand
   *  hangs half a shoulder breadth nearer the phone or farther. The phone takes the take's scale
   *  at the hand from 2026-12-11 (round thirty-seven), so the live replay multiplies the blend by
   *  this; the as-filmed replay does not, unless `workingHandScaleAppliedAsFilmed` says the phone
   *  did. Absent on a row with no recorded ratio, which is left at the body's scale. */
  readonly workingHandScaleRatio?: number;
  readonly workingHandScaleAppliedAsFilmed?: boolean;
  /** ROUND FORTY-SEVEN, 2026-12-29. Set on a take where overwatch let a scene-read LiDAR distance
   *  go and the filming build still worked out the hand's scale from that distance (four left-arm
   *  rows read 0.46 to 0.71m and were cut by a third to a half). The phone now uses the distance
   *  the agreed scale itself implies (working-hand-depth.ts, bodyDistanceForHand), so the live
   *  replay works the ratio out from its own blend: the body is `blend x lidarDistanceM / the
   *  row's LiDAR candidate` away, and the hand half a shoulder breadth nearer or farther. The
   *  as-filmed replay keeps `workingHandScaleRatio`, because that is what shipped. */
  readonly workingHandAtAgreedScale?: { readonly halfShoulderM: number; readonly lidarDistanceM: number; readonly near: boolean };
  /** The learned LiDAR version the phone applied on this take (its id in
   *  shared/lidar-versions-on-record.json). The LiDAR candidate above is the reading BEFORE it, so
   *  the as-filmed replay applies exactly this version and the live replay applies today's. */
  readonly lidarVersionAsFilmed?: string;
  /** THE PLATE'S OWN READING OF THE SET, as the phone recorded it (calibration.plateRuler, from
   *  2026-12-28): the range the plate travelled measured by its own 45cm height, how many reps its
   *  path gave, how alike they were and the share of reads it was followed on. On a lift whose
   *  record lets the plate set the scale (`plateRulerSetsScale`) the live replay reads the take at
   *  this range when the read can serve as a ruler, exactly as the bar tracker does. */
  readonly plateRuler?: { readonly romCm: number; readonly reps: number; readonly repSpread: number | null; readonly followedShare: number };
  /** What the app reported, and what the sensor beside it read. Their ratio is the only thing
   *  that turns a scale into an error, and neither number alone is enough. */
  readonly reportedRomCm: number;
  readonly sensorRomCm: number;

  /** RECOMPUTED, NEVER FITTED: the error the LIVE constants produce on this take's own
   *  candidates today, in per cent. A refit moves it, the replay goes red, and the diff shows
   *  what the refit cost on every take already measured against a sensor. It is not a target --
   *  nothing is tuned to make it smaller. */
  readonly liveErrorPct: number;

  /** Why this row is here and what it is evidence of. Read in a diff, so it has to stand alone. */
  readonly notes: string;
};

/** The scale the sensor's own range of motion requires: what the app used, corrected by how
 *  wrong its range of motion was. Every error figure in this file goes through here. */
export function sensorScaleX1000(row: LedgerRow): number {
  return row.shippedScaleX1000 * (row.sensorRomCm / row.reportedRomCm);
}

/** A blended scale (x1000) as a per-cent error against this take's sensor. */
export function errorPctAgainstSensor(blendedX1000: number, row: LedgerRow): number {
  return (blendedX1000 / sensorScaleX1000(row) - 1) * 100;
}

/** The rulers a row actually blended, after the height ruler's own admission. */
export function candidatesAsFilmed(row: LedgerRow): readonly LedgerCandidate[] {
  const refused = new Set((row.rejectedAsFilmed ?? []).map((r) => r.source));
  return (row.heightRulerVotedAsFilmed
    ? row.candidates
    : row.candidates.filter((c) => c.source !== "height")
  ).filter((c) => !refused.has(c.source));
}

/** The as-filmed candidates plus the remembered bones where they voted on the phone. */
export function candidatesAsFilmedWithBodyModel(row: LedgerRow): readonly { source: string; scaleX1000: number }[] {
  const base = candidatesAsFilmed(row);
  return row.bodyModelVotedAsFilmed && row.bodyModel
    ? [...base, { source: "body_model", scaleX1000: row.bodyModel.scaleX1000 }]
    : base;
}

/* THE ROWS.
 *
 * Four, reconstructed on 2026-10-23 from the two pinned guards' own fixtures -- which are real
 * export numbers, not hand-rolled, and which each reproduce their shipped scale exactly here.
 *
 * STATED LIMIT, so the file is not read as more complete than it is: these four were rebuilt
 * from what those two tests happened to keep, so they carry the candidates, the uncertainties and
 * the two ranges of motion and NOT the rest of what a row should hold -- the athlete's height on
 * file, `spanSpreadFraction`, the grip ratio, `cadenceHeld`, the rep count. Those are in the
 * export and are to be filled in for the next take filmed beside a sensor, not back-guessed for
 * these. A row added from a live export carries them; `heightInOnFile` is deliberately absent
 * rather than assumed, because an invented input is worse than a missing one.
 *
 * AND THE 2026-10-19 SESSION -- THE ONE SCOTT ACTUALLY FILMED -- IS NOT HERE, DELIBERATELY.
 * Its three takes are the rows this file most wants, and `docs/camera-tracking-notes.md` records
 * real candidate scales for two of them (Back Squat set 2: height 0.00339639, shoulder_width
 * 0.00433825, body_3d 0.00412932; RDL set 2: shoulder_width 0.00402663, body_3d 0.00403251,
 * plate 0.00205555, required 0.00359453). **They are not enough for a row, and the replay would
 * have caught it rather than me.** That `body_3d` is the POST-COLLAPSE witness -- the geometric
 * mean of the raw body_3d and depth candidates, which vote once (Rule #3, build 578) -- so the
 * raw `depth` is missing, and with it any chance of reproducing the scale the phone shipped. A
 * row that cannot be replayed is the fiction this file exists to refuse, so prose is not a
 * source for one.
 *
 * WHAT THE NEXT EXPORT HAS TO YIELD for each sensor-paired take, so the entry is mechanical:
 * `calibration.scaleCandidates` (the RAW rows, before the collapse -- `calibration.scaleBlend`
 * carries `blendTrace.inputs`, which is exactly that), `calibration.scaleBlend.rulerUncertainties`
 * (the uncertainty each ruler stated ON THE DAY -- the half that keeps going missing), the take's
 * `scaleFactor`, the reported range of motion and the sensor's own reading, plus
 * `calibration.posture` and `heightIn`. Everything but the sensor's number is already in the
 * admin capture download.
 */
/** The lens a row's LiDAR reading was taken through. Every LiDAR take sealed before the field was
 *  recorded was filmed at 0.5x: LiDAR first ran on 2026-11-30 and the camera opened on 0.5x from
 *  2026-11-24 until 2026-12-17 (each of those exports records lens "ultraWide"). */
export function lidarLensOfRow(row: Pick<LedgerRow, "lidarLens">): "wide" | "ultraWide" {
  return row.lidarLens ?? "ultraWide";
}

export const ACCURACY_LEDGER: readonly LedgerRow[] = [
  {
    id: "2026-10-04-back-squat",
    date: "2026-10-04",
    build: 609,
    exercise: "Back Squat",
    filmedOnCommit: "9503d966",
    candidates: [
      { source: "body_3d", scaleX1000: 3.969567544340341 },
      { source: "depth", scaleX1000: 4.644838614278044 },
      { source: "height", scaleX1000: 3.3809652356778645 },
      { source: "shoulder_width", scaleX1000: 4.59032418468343 },
    ],
    // HEIGHT_RULER_UNCERTAINTY was 0.05 until 812becb7 (2026-10-05) and
    // BIACROMIAL_TOLERANCE_FRACTION was 0.1 until e70cc096 (2026-10-06).
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.05, shoulder_width: 0.1 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.6547947529533787,
    reportedRomCm: 68.0,
    sensorRomCm: 73.9,
    liveErrorPct: -0.6,
    notes:
      "The take HEIGHT_RULER_UNCERTAINTY was refit on: at 0.05 the height ruler held 400 units " +
      "of inverse-variance weight against the 3D ruler's 25, so the blend WAS the height ruler " +
      "and the height ruler was the lowest candidate. Read 8.0% low as filmed. The refit to 0.1 " +
      "and the shoulder floor to 0.2 together take it to -6.0%; the 2.0 points are real and the " +
      "+1.2% its own guard asserted was a blend no build produced.",
  },
  {
    id: "2026-10-04-romanian-deadlift",
    date: "2026-10-04",
    build: 609,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "9503d966",
    candidates: [
      { source: "body_3d", scaleX1000: 3.388318439849525 },
      { source: "depth", scaleX1000: 4.113168590661936 },
      { source: "height", scaleX1000: 3.2753940478179103 },
      { source: "shoulder_width", scaleX1000: 3.990397918112161 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.05, shoulder_width: 0.1 },
    // A hinge was classified "standing" until 2026-10-05, so it was offered a stature span
    // measured across a torso that is not upright, and took it.
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.43338517946498,
    reportedRomCm: 54.7,
    sensorRomCm: 59.4,
    liveErrorPct: -4.13,
    notes:
      "Read 7.9% low as filmed. Today's pipeline admits NO height ruler here -- the hinge is " +
      "bent_over since 2026-10-05 -- and that relabel plus the shoulder floor take it to +3.6%, " +
      "which crosses zero. The largest live move of the four, and it is a LABEL rather than a " +
      "fitted number, which is the shape CLAUDE.md says to prefer.",
  },
  {
    id: "2026-10-05-back-squat",
    date: "2026-10-05",
    build: 620,
    exercise: "Back Squat",
    filmedOnCommit: "660b025d",
    candidates: [
      { source: "body_3d", scaleX1000: 4.3906832628553705 },
      { source: "depth", scaleX1000: 6.182978508470917 },
      { source: "height", scaleX1000: 3.468957241363022 },
      { source: "shoulder_width", scaleX1000: 5.263465218260532 },
    ],
    // Filmed after 812becb7 refit the height ruler and before e70cc096 floored the shoulder.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.1 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 4.460001794224457,
    reportedRomCm: 78.1,
    sensorRomCm: 73.7,
    liveErrorPct: 3.03,
    notes:
      "The control for the hinge fix: a standing lift keeps its height ruler, so dropping that " +
      "ruler reads 24% HIGH and the fix had to leave this take alone. Read +6.0% as filmed and " +
      "-3.6% today, the whole move being the shoulder floor 0.1 -> 0.2. It changed sign, so " +
      "'the squat is high' and 'the squat is low' are both true of this one take depending on " +
      "which build is asked, which is exactly what Rule #6 is about.",
  },
  {
    id: "2026-10-05-romanian-deadlift",
    date: "2026-10-05",
    build: 620,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "660b025d",
    candidates: [
      { source: "body_3d", scaleX1000: 3.385283084489443 },
      { source: "depth", scaleX1000: 4.393551787195805 },
      { source: "height", scaleX1000: 3.4297664588115316 },
      { source: "shoulder_width", scaleX1000: 4.12703743774313 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.1 },
    heightRulerVotedAsFilmed: true,
    plateMeanCoreMlConfidence: 0.84,
    shippedScaleX1000: 3.7870913839708666,
    reportedRomCm: 60.0,
    sensorRomCm: 64.5,
    liveErrorPct: -11.09,
    notes:
      "The take the hinge fix was made on: the height ruler read 16% below the scale the sensor " +
      "requires while carrying 44.4% of the weight, and dropping it took the take from -7.0% to " +
      "0.0% on that build. It reads -2.0% today, the extra 2 points being the shoulder floor -- " +
      "so the '0.0%' in the note is a fact about build 620 and not a standing property.",
  },
  /* THE 2026-10-19 SESSION, from the admin capture export Scott attached on 2026-10-29 -- the
   * rows the note above said were missing, entered mechanically from `calibration.scaleBlend.inputs`
   * (the RAW rows before the 3D-pose collapse, uncertainties as stated on the day) and
   * `calibration.scaleFactor`. The sensor's range of motion is the OVR's, converted from inches,
   * as docs/camera-tracking-notes.md "Three lifts beside OVR, 2026-10-19" records it. Filmed on
   * build 673 (34574c60); the camera pipeline on it is e40ea299's. `heightIn` was 75 on every row.
   * The shoulder ruler's uncertainty on both squats is the GRIP FLOOR's answer (grip/shoulder 2.49
   * and 2.57 against a 1.85 ceiling), which is why it is not the 0.2 floor; the live replay can
   * only know the floor, so `liveErrorPct` on those two rows is the blend at 0.2, not at what
   * the frames would loosen it to. */
  {
    id: "2026-10-19-back-squat-set-1",
    date: "2026-10-19",
    build: 673,
    exercise: "Back Squat",
    filmedOnCommit: "34574c60",
    candidates: [
      { source: "body_3d", scaleX1000: 3.95753 },
      { source: "depth", scaleX1000: 4.15814 },
      { source: "height", scaleX1000: 3.24164 },
      { source: "shoulder_width", scaleX1000: 4.19401 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.3483303821163719 },
    shoulderGripFloorFraction: 0.3483303821163719,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.4534573167314636,
    reportedRomCm: 70.6,
    sensorRomCm: 74.6,
    liveErrorPct: -0.04,
    notes:
      "First session with a height on file (75in). Read -5.3% as filmed. The height ruler carried " +
      "75% of the weight and read 7.5% LOW against the sensor's scale; body_3d read +12.9% and " +
      "shoulder_width +19.6% HIGH. The blend lands because two biases of opposite sign meet in " +
      "the middle, which is not the same as either ruler being right -- the pattern every squat " +
      "on this account repeats.",
  },
  {
    id: "2026-10-19-back-squat-set-2",
    date: "2026-10-19",
    build: 673,
    exercise: "Back Squat",
    filmedOnCommit: "34574c60",
    candidates: [
      { source: "body_3d", scaleX1000: 3.84052 },
      { source: "depth", scaleX1000: 4.43984 },
      { source: "height", scaleX1000: 3.39639 },
      { source: "shoulder_width", scaleX1000: 4.33825 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.3920177678390395 },
    shoulderGripFloorFraction: 0.3920177678390395,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.5823291387545777,
    reportedRomCm: 72.6,
    sensorRomCm: 73.7,
    liveErrorPct: 1.35,
    notes:
      "The best standing result on record: -1.5% on range of motion and 0.00 m/s on the mean " +
      "(0.84 against 0.84). The height ruler alone was within 1.5% of the sensor's scale on this " +
      "take; the segmenter found 4 reps of 5. Same shape as set 1 -- height low, the two body " +
      "rulers high -- with the height ruler less low than usual.",
  },
  {
    id: "2026-10-19-romanian-deadlift-set-1",
    date: "2026-10-19",
    build: 673,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "34574c60",
    candidates: [
      { source: "body_3d", scaleX1000: 3.33607 },
      { source: "depth", scaleX1000: 4.54961 },
      { source: "shoulder_width", scaleX1000: 3.93503 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    // bent_over since 2026-10-05: no height ruler is offered to a hinge.
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 3.915452007948545,
    reportedRomCm: 65.2,
    sensorRomCm: 56.0,
    liveErrorPct: 5.44,
    notes:
      "Read +16.4% as filmed, and the whole error is the 3D-pose collapse: body_3d alone was " +
      "-0.8% of the sensor's scale and depth +35.3%, they vote once at their geometric mean " +
      "(+15.8%), and a hinge has no height ruler on the other side to pull it back. Two fixes " +
      "were measured and rejected the same day; see the notes. depth read HIGH on all four takes.",
  },
  {
    id: "2026-10-19-romanian-deadlift-set-2",
    date: "2026-10-19",
    build: 673,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "34574c60",
    candidates: [
      { source: "plate", scaleX1000: 2.05555 },
      { source: "body_3d", scaleX1000: 3.55661 },
      { source: "depth", scaleX1000: 4.5721 },
      { source: "shoulder_width", scaleX1000: 4.02663 },
    ],
    // The plate states the detector's own measured noise (COREML_BOX_LONG_EDGE_UNCERTAINTY 0.056)
    // in quadrature with the 6mm casting tolerance of a 450mm bumper: 0.0576.
    uncertaintiesAsFilmed: { plate: 0.05756542171979441, body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.83,
    shippedScaleX1000: 4.0295695742386135,
    reportedRomCm: 64.3,
    sensorRomCm: 57.4,
    liveErrorPct: 3.59,
    notes:
      "Read +12.0% as filmed. The one take of the four with a plate in the vote -- 2.06 against a " +
      "required 3.59, i.e. the box 1.75x too big -- and the lone-plate rule correctly stepped it " +
      "out (0% weight), leaving body_3d (-1.1%) collapsed with depth (+27.1%) at +12.1%. The " +
      "collapse is the error again; the plate was never in a position to help.",
  },

  /* THE 2026-10-29 SESSION. Same athlete, same height on file, filmed on build 695 (039ae04; the
   * camera pipeline is byte-identical to 693's and to e40ea299's). The OVR called the second
   * lift "Deadlift"; Forge logged it as Romanian Deadlift, which is the label that decides the
   * posture and so whether a height ruler is offered. */
  {
    id: "2026-10-29-back-squat",
    date: "2026-10-29",
    build: 695,
    exercise: "Back Squat",
    filmedOnCommit: "039ae04",
    candidates: [
      { source: "body_3d", scaleX1000: 3.99216 },
      { source: "depth", scaleX1000: 4.86174 },
      { source: "height", scaleX1000: 3.16385 },
      { source: "shoulder_width", scaleX1000: 4.03818 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.3387229966186345 },
    shoulderGripFloorFraction: 0.3387229966186345,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.452992524721314,
    reportedRomCm: 71.8,
    sensorRomCm: 73.2,
    liveErrorPct: 2.85,
    notes:
      "Read -1.9% as filmed, 5 of 5 reps, cadence held, no dropouts: the control. Against the " +
      "sensor's scale the height ruler read -10.1% at 74.8% of the weight, body_3d +13.4%, " +
      "shoulder_width +14.7%, depth +38.1%. Third squat take in a row with the same signature: the " +
      "height ruler 8-10% low and the two body rulers 13-20% high, cancelling. Its shipped scale " +
      "(3.4530) is the RDL's (3.4496) to three decimals, filmed minutes apart from the same spot.",
  },
  {
    id: "2026-10-29-romanian-deadlift",
    date: "2026-10-29",
    build: 695,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "039ae04",
    candidates: [
      { source: "body_3d", scaleX1000: 3.05709 },
      { source: "depth", scaleX1000: 3.80237 },
      { source: "shoulder_width", scaleX1000: 3.48977 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 3.449596630517205,
    reportedRomCm: 81.2,
    sensorRomCm: 62.2,
    liveErrorPct: 21.23,
    notes:
      "Read +30.5% as filmed, the worst RDL on record, and this time EVERY ruler is high: body_3d " +
      "+15.7%, shoulder_width +32.0% (grip/shoulder 1.77, spread 0.12 -- the span foreshortened on " +
      "a hinge filmed oblique, grip axis 32.6 deg from vertical), depth +43.9%. No height ruler to " +
      "oppose them. Not a clean scale error either: 168 of 611 frames had a wrist under the " +
      "visibility floor, 108 bar points were a lone hand carried, 5 of 7 rep peaks were floored " +
      "to their means, and per-rep ROM ran 62-93cm where the sensor read 59-64. A trace problem " +
      "and a scale problem on one take, which is why nothing was fitted to it.",
  },
  {
    id: "2026-10-29-back-squat-set-2",
    date: "2026-10-29",
    build: 697,
    exercise: "Back Squat",
    filmedOnCommit: "6d8f259",
    candidates: [
      { source: "body_3d", scaleX1000: 4.02739 },
      { source: "depth", scaleX1000: 4.44778 },
      { source: "height", scaleX1000: 3.43669 },
      { source: "shoulder_width", scaleX1000: 4.21316 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.39758842671480643 },
    shoulderGripFloorFraction: 0.39758842671480643,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.6255637866370203,
    reportedRomCm: 74.7,
    sensorRomCm: 75.7,
    liveErrorPct: 2.41,
    notes:
      "Read -1.3% as filmed, 5 of 5 reps, cadence 0.991, one dropout, the second squat of the day " +
      "an hour after the first and the best squat on record. Mean +6.0% (0.89 against 0.84) and " +
      "peak +1.6%. The fourth squat take in a row with the one signature: height ruler -6.5% of " +
      "the sensor's scale at 76.1% of the weight, body_3d +9.6%, shoulder_width +14.7% (grip floor " +
      "loosened it to 0.398), depth +21.1%. Rep 1's drive window again opened at the walk-out " +
      "(phase 3.40s, drive 1.07s, mean 0.66 against the sensor's 0.86) while reps 2-5 ran 0.80s " +
      "and read 7-22% HIGH against a sensor whose reps slow from 0.88 to 0.78 and Forge's do not. " +
      "The row the first per-lift squat number (heightRulerUncertainty 0.11) was costed on.",
  },
  {
    id: "2026-10-29-romanian-deadlift-set-2",
    date: "2026-10-29",
    build: 697,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "6d8f259",
    candidates: [
      { source: "plate", scaleX1000: 2.55966 },
      { source: "body_3d", scaleX1000: 3.82238 },
      { source: "depth", scaleX1000: 4.95564 },
      { source: "shoulder_width", scaleX1000: 4.40749 },
    ],
    uncertaintiesAsFilmed: { plate: 0.05756542171979441, body_3d: 0.2, depth: 0.6, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.84,
    shippedScaleX1000: 2.7878659744209606,
    reportedRomCm: 41.1,
    sensorRomCm: 62.5,
    shippedUnderDefect:
      "a plate admitted into the body rulers' cluster from the anchor's end only (0.653 of body_3d " +
      "is inside 0.4; body_3d is 1.53x the plate and is not), at 85.8% of the blend; fixed in " +
      "scalesAgree, 2026-10-29",
    liveErrorPct: -5.04,
    notes:
      "THE FIRST RDL FILMED SQUARE-ON WITH THE LIFT'S OWN RECORD, and it read -34.2% (41.1 against " +
      "62.5) because the barbell plate took the scale: boxed at 175.8px where the body consensus " +
      "expects 108 (plateBoxToExpectedRatio 1.627), stated at 0.058, no gate fired, 85.8% of the " +
      "weight. Without it the two body rulers (shoulder 0.00441, the collapsed pair 0.00392 with " +
      "depth at its new 0.6) blend to 0.00416, -1.9% of the sensor: square-on, the body rulers on " +
      "a hinge are within 2%, where the oblique morning take had every one of them 16-44% high. " +
      "7 of 8 reps found both sets. With the scale right the velocities are still LOW: mean would " +
      "read 0.68 against 0.85, peak 1.23 against 1.43 -- the concentric runs 0.83-0.93s against a " +
      "sensor whose 0.625m at 0.85m/s is 0.74s. The next RDL thing is the window, not the scale.",
  },

  /* THE 2026-10-30 SESSION, round four, build 701 (980fcd4): bench press, Pendlay row and
   * barbell shoulder press, the three lifts NOT under test since 10-20, filmed at Scott's choice
   * ("next I'm doing bench press, pendlay rows, and shoulder press, reps of probably 8"). The
   * press has no row yet: its OVR screen was not sent with the other two, and a row without a
   * sensor range is a reconstruction. */
  {
    id: "2026-10-30-bench-press",
    date: "2026-10-30",
    build: 701,
    exercise: "Bench Press",
    filmedOnCommit: "980fcd4",
    candidates: [
      { source: "plate", scaleX1000: 4.43957 },
      { source: "body_3d", scaleX1000: 3.1213 },
      { source: "depth", scaleX1000: 3.38311 },
      { source: "shoulder_width", scaleX1000: 4.90914 },
    ],
    uncertaintiesAsFilmed: { plate: 0.05756542171979441, body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.72,
    shippedScaleX1000: 4.388368159185664,
    reportedRomCm: 36.7,
    sensorRomCm: 35.56,
    liveErrorPct: 0.25,
    notes:
      "Read +3.2% as filmed (36.7 against 14.0in), the first bench on record whose range of motion " +
      "lands, and the first real take where the PLATE was the ruler: locked on 251 of 994 frames, " +
      "boxed 101.4px against the body consensus's 110.3 (plateBoxToExpectedRatio 0.919), admitted " +
      "from both ends, 85.8% of the blend at +4.4% of the sensor's scale -- where every earlier " +
      "bench plate was 2-7x too big and refused. The body rulers were the usual bench pair: " +
      "shoulder_width +15.5%, the collapsed 3D witness -23.6%. 8 of 8 reps, cadence 0.994, rep 8 " +
      "(23.2cm, the re-rack folded in) dropped by repConsistency and odd on the sensor too. The " +
      "velocities are the window, not the scale: mean +10.3% (0.75 against 0.68) and peak +18.6% " +
      "(1.15 against 0.97) with a 0.49s concentric against the sensor's 0.52 -- the same +6..+16% " +
      "mean the three stored benches read, which is what the bench's own driveOnsetFraction (0.03) " +
      "and velocitySmoothingMs (200) were costed on.",
  },
  {
    id: "2026-10-30-pendlay-row",
    date: "2026-10-30",
    build: 701,
    exercise: "Pendlay Row",
    filmedOnCommit: "980fcd4",
    candidates: [
      { source: "body_3d", scaleX1000: 2.96168 },
      { source: "depth", scaleX1000: 1.25511 },
      { source: "shoulder_width", scaleX1000: 4.2704 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 3.0992059950320987,
    reportedRomCm: 46.9,
    sensorRomCm: 52.58,
    liveErrorPct: 0.57,
    notes:
      "Read -10.8% as filmed (46.9 against 20.7in), 8 of 8 reps, cadence 0.948, no plate lock (32 " +
      "CoreML frames at 0.33 confidence, 76 fresh detections all broken on low confidence). The " +
      "depth ruler read 0.00126 against a required 0.00347, -64%, the worst depth read on any take " +
      "in this file, and it collapsed with the in-plane bone (-15%) into one witness at -44% that " +
      "the shoulder span (+23%, grip/shoulder 1.80 inside the ceiling, spread 0.121) was then " +
      "averaged with. The row's own depthRulerUncertainty (0.6) is what this row was costed on: at " +
      "it the blend reads +0.6%. The velocities are a trace fault and not a scale one and get WORSE " +
      "with the scale right: mean +23.6% (1.10 against 0.89) and peak +6% at the shipped scale, " +
      "because the segmented phase (0.45-0.63s) is already shorter than the sensor's concentric " +
      "(0.55-0.66s) -- 172 of 586 frames had a wrist under the visibility floor and 196 bar points " +
      "were a lone hand carried, which is the bottom of a Pendlay rep, hands at the plates.",
  },

/** 2026-10-30, round five, set 2 of the row, on 703 (the export's ruler uncertainties carry the
 *  row's own depth 0.6, so the row's record was on the phone). Filmed oblique again
 *  (axisForeshortening 1.575). THE GRIP YARDSTICK CONVICTED THE TWO GOOD RULERS: the grip read
 *  52.7 units against a 69.8-unit shoulder span (grip/shoulder 0.755, the only ratio under 1 on
 *  any take in the corpus; 280 of 579 bar points a lone hand carried, 105 wrist frames under the
 *  floor), so the 3D bone and the depth ruler "implied" 7.5in and 4in grips and were rejected,
 *  and the shoulder span alone shipped the take 53% high. */
  {
    id: "2026-10-30-pendlay-row-set-2",
    date: "2026-10-30",
    build: 703,
    exercise: "Pendlay Row",
    filmedOnCommit: "87aa268",
    candidates: [
      { source: "body_3d", scaleX1000: 3.635733273396519 },
      { source: "depth", scaleX1000: 1.9111024480728291 },
      { source: "shoulder_width", scaleX1000: 6.278493176066047 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.317 },
    shoulderSpanSpreadFraction: 0.317,
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 6.278493176066048,
    shippedUnderDefect:
      "the grip yardstick rejected 2 of the 3 rulers (body_3d at an implied 7.5in grip, depth at 4in) " +
      "off a 52.7-unit grip read on a 69.8-unit shoulder span, and the shoulder span shipped alone; " +
      "fixed in rejectImplausibleScales (a yardstick that would convict a strict majority stands " +
      "down), 2026-10-30 round five",
    reportedRomCm: 78.4,
    sensorRomCm: 51.31,
    liveErrorPct: 2.85,
    notes:
      "Read +52.8% as filmed (78.4 against 20.2in), 8 of 8 reps, cadence 0.943, the plate seen but " +
      "refused too_far_from_athlete (box 1.391 of expected; plateScaleIfAdmitted 0.004514 would have " +
      "read +10%). The shipped scale was the shoulder span ALONE at 100% because the grip yardstick " +
      "threw out the other two rulers: the grip read 52.7 units, narrower than the shoulders (0.755), " +
      "which no real barbell grip is -- the hands were at the plates for half the take and the " +
      "yardstick measured whatever the tracker carried. The two rulers it rejected collapse to a " +
      "witness within 3% of the scale the sensor requires (0.004109). The defect is a RULE and is " +
      "fixed as one: a yardstick that would convict a strict majority of the rulers abstains. The " +
      "velocities at the shipped scale read mean 1.61 against 0.85 and peak 2.50 against 1.48, which " +
      "is the scale error (x1.53) on top of the row's window fault; at the corrected scale the mean " +
      "would read ~+27% and the peak ~+10%, the same trace fault set 1 carries.",
  },

/** 2026-10-30, round five: the Barbell Shoulder Press beside the OVR for the first time. The OVR
 *  labels the lift "Push Press"; Scott pressed it standing, strict, 65lb x 8. The sensor counted a
 *  NINTH rep (35.0in of travel at 0.61 m/s) that is the bar being lowered from the shoulders to the
 *  floor, and it is excluded from the sensor's range here (the eight real reps average 24.51in).
 *  Filmed head-on (facing_camera), live path, cadence 0.949. Forge found 7 of the 8: the eighth
 *  press is in the trace and was folded into the lowering that follows it. */
  {
    id: "2026-10-30-barbell-shoulder-press-set-1",
    date: "2026-10-30",
    build: 701,
    exercise: "Barbell Shoulder Press",
    filmedOnCommit: "980fcd4",
    candidates: [
      { source: "body_3d", scaleX1000: 3.4734 },
      { source: "depth", scaleX1000: 3.84733 },
      { source: "height", scaleX1000: 3.38781 },
      { source: "shoulder_width", scaleX1000: 3.90989 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.519451709909543,
    reportedRomCm: 63.0,
    sensorRomCm: 62.26,
    liveErrorPct: 1.19,
    notes:
      "Read +1.3% as filmed (63.0 against the eight real reps' 24.51in) with four body rulers and no " +
      "plate seen, the height ruler at two-thirds of the weight -- a standing lift keeps its height " +
      "ruler, and this one lands. The error on the day was the WINDOW: mean 0.71 against 0.82 " +
      "(-13.5%) and peak 1.30 against 1.40 (-7.2%) at the shared drive onset 0.04; the press's own " +
      "driveOnsetFraction 0.08 reads the mean at -3.8% on this take, 0.0% on set 2 and +2.9% on the " +
      "10-02 push-press fixture. Seven of eight reps: the eighth (a 68cm rise at 19.0-19.8s) is " +
      "folded into the 2.7m lowering to the floor that follows -- a press re-racks DOWNWARD, so the " +
      "last eccentric runs on into the re-rack; the RDL loses one rep per take the same way.",
  },

/** 2026-10-30, round five, set 2 of the press at 85lb x 8, head-on, live path. The plate was
 *  seen (box 1.482 of expected, every frame admitted by the gates) and its 0.00241 sat at 0.65-0.7
 *  of the body rulers; the blend's two-ended plate test kept it out and the four body rulers
 *  shipped the take. 28 dropouts and 206 wrist frames under the floor on this one. */
  {
    id: "2026-10-30-barbell-shoulder-press-set-2",
    date: "2026-10-30",
    build: 703,
    exercise: "Barbell Shoulder Press",
    filmedOnCommit: "87aa268",
    candidates: [
      { source: "plate", scaleX1000: 2.4145460285527074 },
      { source: "body_3d", scaleX1000: 3.725433047257267 },
      { source: "depth", scaleX1000: 4.757256405341153 },
      { source: "height", scaleX1000: 3.310957189949788 },
      { source: "shoulder_width", scaleX1000: 4.022723382239999 },
    ],
    uncertaintiesAsFilmed: { plate: 0.05756542171979441, body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: true,
    plateMeanCoreMlConfidence: 0.57,
    shippedScaleX1000: 3.579400420433846,
    reportedRomCm: 56.7,
    sensorRomCm: 61.72,
    liveErrorPct: -8.13,
    notes:
      "Read -8.1% as filmed (56.7 against 24.3in), 7 of 8 reps again (the eighth at 26.4-27.4s " +
      "folded into the lowering), cadence 0.906 with 28 dropouts and 206 wrist frames under the " +
      "floor -- the trace, not the scale, is the likelier reason the range came up short, since the " +
      "shipped scale (0.003579) is within 2% of set 1's (0.003519) from the same spot and set 1 " +
      "landed. The plate was boxed 1.48x too big (the retrained detector's third oversized plate on " +
      "a non-bench) and correctly kept out from both ends. At the shared window the mean read -2.7% " +
      "and the peak +0.8%; at the press's own 0.08 the mean reads 0.0%. Rep-by-rep the sensor's " +
      "peaks run 0.91-1.34 and Forge's 0.97-1.48 at the shared smoothing.",
  },
/** 2026-10-30, round SIX: set 3 of the bench on build 705, the first bench take filmed through
 *  the round-five pipeline. Square-ish to the side, live path, cadence 0.979 with 4 dropouts, 8
 *  of 8 reps found -- the cleanest trace of the three set-3 takes by a wide margin. The plate was
 *  the ruler again and it was an EARNED read: the lock held 256 of 865 tracked frames, 206 plate
 *  frames at 0.93 average confidence, 3 fresh detections and 1 low-confidence break all take. */
  {
    id: "2026-10-30-bench-press-set-3",
    date: "2026-10-30",
    build: 705,
    exercise: "Bench Press",
    filmedOnCommit: "bfcc130",
    candidates: [
      { source: "plate", scaleX1000: 4.249 },
      { source: "body_3d", scaleX1000: 3.15079 },
      { source: "depth", scaleX1000: 4.05365 },
      { source: "shoulder_width", scaleX1000: 3.63684 },
    ],
    uncertaintiesAsFilmed: { plate: 0.05756542171979441, body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.93,
    shippedScaleX1000: 4.15751295357763,
    reportedRomCm: 39.4,
    sensorRomCm: 37.338,
    liveErrorPct: 6.77,
    notes:
      "Read +5.5% as filmed (39.4 against 14.7in), up from set 1's +3.2% on the same lift two " +
      "builds earlier. THE PLATE CARRIES 86% OF THIS BLEND and that is arithmetic rather than a " +
      "reading: at 0.0576 against the body rulers' 0.2 its inverse-variance weight is 12x theirs, " +
      "and the weighted mean of these four candidates after the collapse is 4.157e-3 against a " +
      "shipped 4.15751e-3. Both body rulers sit BELOW the sensor's required 3.9399e-3 (shoulder " +
      "3.637e-3, -7.7%; the collapsed pair 3.574e-3, -9.3%) and the plate sits above it at " +
      "+7.8%, so the plate is what the +5.5% is. Its box measured 105.9px where 114.2px would " +
      "have hit the sensor -- 7.3% too SMALL, the opposite direction from the pre-retrain model's " +
      "2-7x too large -- and plateBoxToExpectedRatio read 0.849. Window and smoothing: mean +12.1% " +
      "(0.74 against 0.66) and peak +25.3% (1.14 against 0.91) at this lift's own drive onset 0.03 " +
      "and smoothing 200. The export says 165 for the smoothing and that is the RECORD being " +
      "wrong, not the pipeline: av-bar-tracker-dialog.tsx wrote the shared module constant into " +
      "the diagnostic while bar-tracking.ts read tune.velocitySmoothingMs, fixed in the same " +
      "commit as this row. axisForeshortening 1.112, so some of the travel was along the lens. " +
      "AND THE +12.1% MEAN WAS A BUG, FOUND ON THIS TAKE AND FIXED 2026-10-31: the SET mean summed " +
      "the whole PHASE's distance over the DRIVE window's time -- the pairing `romM`'s own comment " +
      "in bar-tracking.ts names, fixed at the rep on 2026-10-06 and left in the set-level " +
      "aggregation because `driveRomM` was not on the record to sum. A mean error 2.5x the distance " +
      "error is not scale, it is the clock, exactly as that comment argues. Summing the drive " +
      "window's distance reads this take at +2.9%; the shipped 0.74 was never reproducible after " +
      "the fix and is kept here as history. What is LEFT on this take is the SCALE (+5.5%, a plate " +
      "boxed 7.3% small carrying 86% of the blend) and the PEAK (+19.8% at the bench's own 200ms, " +
      "which is the sweep's own minimum across seven bench takes -- so the peak is not the " +
      "smoothing, and it is open).",
  },

/** 2026-10-30, round SIX: set 3 of the Pendlay row on 705. Round five's yardstick rule is NOT
 *  what this take is about -- scaleYardstickAbstained and scalesRejectedAsImplausible are both
 *  empty, nothing was rejected, and all three witnesses voted. The error moved from set 2's
 *  +52.8% to +23.2% and changed cause entirely: a plate measured off a detector that never once
 *  held a lock took 86% of the blend. Cadence 0.937, 16 dropouts, 8 of 8 reps. */
  {
    id: "2026-10-30-pendlay-row-set-3",
    date: "2026-10-30",
    build: 705,
    exercise: "Pendlay Row",
    filmedOnCommit: "bfcc130",
    candidates: [
      { source: "plate", scaleX1000: 4.86486 },
      { source: "body_3d", scaleX1000: 3.79838 },
      { source: "depth", scaleX1000: 2.49038 },
      { source: "shoulder_width", scaleX1000: 5.74208 },
    ],
    uncertaintiesAsFilmed: { plate: 0.05756542171979441, body_3d: 0.2, depth: 0.6, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.44,
    shippedScaleX1000: 4.840255324542491,
    reportedRomCm: 70.1,
    sensorRomCm: 56.896,
    liveErrorPct: 20.78,
    notes:
      "Read +23.2% as filmed (70.1 against 22.4in), and THE PLATE IS THE WHOLE OF IT: 4.865e-3 " +
      "against the sensor's required 3.9285e-3, +23.8%, carrying 86% of the blend at its 0.0576 " +
      "while the collapsed 3D pair (3.641e-3, -7.3%) and the shoulder span (5.742e-3, +46.2%) hold " +
      "7% each. The weighted mean of the three is 4.840e-3 against a shipped 4.84026e-3, so the " +
      "blend did exactly what its weights said. THE PLATE STATED THE SAME UNCERTAINTY AS THE BENCH " +
      "TAKE ABOVE AND HAD NOTHING LIKE THE EVIDENCE: objectLock.framesLockHeld 0, 20 plate frames " +
      "of 663 tracked at 0.44 average confidence, and all 59 fresh detections broken on low " +
      "confidence -- 5 samples clears MIN_CALIBRATION_SAMPLES, so a median off 20 jittery frames " +
      "asserts the detector's held-out median noise. That is the shoulder ruler's old bug one " +
      "instrument over, and the cure this repo already uses is a floor that can only loosen -- " +
      "WHICH IS WHAT ROUND SEVEN SHIPPED, 2026-10-31: the plate's box uncertainty is now floored " +
      "by the band its own take-mean confidence earned on the same 41 held-out images (conf < 0.55 " +
      "reads sigma 0.211 over 24 plate boxes against 0.075 over 53 above it), so this take's 0.44 " +
      "states 0.212 instead of 0.084, the plate's weight falls six-fold, and the row reads +20.79%. " +
      "It is the ONLY ledger row below the split, so nothing else moved: 1 better, 0 worse, 19 " +
      "unchanged. The remaining +20.8% is still the plate -- a floor de-weights a bad ruler, it " +
      "does not make a box 19.2% too small right. " +
      "plateBoxToExpectedRatio read 0.964, which looks like a perfect box and is not evidence: it " +
      "divides by the blend with the plate removed, and that pair spans 58% here, so a plate 24% " +
      "high lands near its midpoint and scores as corroborated. Box 92.5px where 114.5px hits the " +
      "sensor, 19.2% too small. Peak +46.0% (2.03 against 1.39); the sensor's Avg field is cut off " +
      "on the screen for this set, so no mean comparison. gripToShoulderSpanRatio 1.962 and " +
      "spanSpreadFraction 0.165, both under what would loosen the 0.2 floor.",
  },

/** 2026-10-30, round SIX: set 3 of the press on 705, 85lb x 8. THE OVR LABELS THIS LIFT "PUSH
 *  PRESS" AND THAT IS THE OVR'S OWN VOCABULARY, NOT A SECOND MOVEMENT. Scott, 2026-10-31, asked
 *  directly: "The push press is the shoulder press, they don't have another name." So all three
 *  press takes are one identity's record and round five's `driveOnsetFraction` 0.08, fitted across
 *  sets 1 and 2 and the 10-02 fixture, is fitted on this lift rather than across two. This
 *  CORRECTS the 2026-10-07 note that held a push press out of the press's evidence until one was
 *  filmed without the dip: the concern there was GEOMETRY (that take's axisForeshortening was
 *  1.452) and it stands as a geometry caveat, which is a reason to weigh a take, never a reason to
 *  call it a different lift. No plate was seen at all here (plateMeasuredPx null), so this is the
 *  one set-3 take decided entirely by body rulers, and it is also the most accurate. */
  {
    id: "2026-10-30-barbell-shoulder-press-set-3",
    date: "2026-10-30",
    build: 705,
    exercise: "Barbell Shoulder Press",
    filmedOnCommit: "bfcc130",
    candidates: [
      { source: "body_3d", scaleX1000: 3.74773 },
      { source: "depth", scaleX1000: 4.73345 },
      { source: "height", scaleX1000: 3.74643 },
      { source: "shoulder_width", scaleX1000: 3.94121 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.8564646965464013,
    reportedRomCm: 61.8,
    sensorRomCm: 59.944,
    liveErrorPct: 3.1,
    notes:
      "Read +3.1% as filmed (61.8 against 23.6in as the screen displays it). The height ruler " +
      "landed on the sensor almost exactly -- 3.74643e-3 against a required 3.7406e-3, +0.16% -- " +
      "and carries half the blend at its 0.1; the shoulder span is +5.4% and the collapsed 3D pair " +
      "+12.6%, so the +3.1% is those two pulling a correct height ruler up. Every pairwise test " +
      "agreed, nothing was rejected, no plate was found. Mean -2.4% (0.80 against 0.82) and peak " +
      "+12.7% (1.42 against 1.26) at this lift's own drive onset 0.08, which is the window round " +
      "five fitted and it holds on a take it was not fitted on. Seven of eight reps for the third " +
      "press take running: cadence 0.822, 18 dropouts, 4.228s lost and a largest gap of 2.885s, " +
      "the worst trace of the three. axisForeshortening 1.188 -- 1.56m of the 2.89m travel is " +
      "along the lens, against 1.007 on the row and 1.112 on the bench -- so the range of motion " +
      "landing inside 3.1% is partly luck and this take is NOT a candidate to fit anything to. " +
      "The lift is ONE identity (see the note above): the OVR's \"push press\" label is its own " +
      "vocabulary for the same movement.",
  },

  /* THE 2026-11-05 SESSION, round nine, build 710 (4c30e37): back squat, Romanian deadlift and
   * box jump, the three lifts under test, the first takes on the corrected direction rule. The
   * box jump has no row: a ledger row is a scale blend with a sensor range beside it, and the
   * jump's sensor is on the hip while its rulers are on the ankle (its numbers are in
   * tracker-ground-truth.ts, OVR_BOX_JUMP_HIP_2026_11_05). */
  {
    id: "2026-11-05-back-squat",
    date: "2026-11-05",
    build: 710,
    exercise: "Back Squat",
    filmedOnCommit: "4c30e37",
    candidates: [
      { source: "body_3d", scaleX1000: 3.99977457432818 },
      { source: "depth", scaleX1000: 4.32610111255794 },
      { source: "height", scaleX1000: 3.4052851219247026 },
      { source: "shoulder_width", scaleX1000: 4.447818301521822 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.11, shoulder_width: 0.3778601361518843 },
    shoulderGripFloorFraction: 0.3778601361518843,
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.044,
    shippedScaleX1000: 3.6334879618557616,
    reportedRomCm: 73.0,
    sensorRomCm: 74.42,
    // -1.91% as filmed; the live replay reads +1.07% because a sealed row has no frames, so it can
    // only state the shoulder ruler's floor (0.2) and not the 0.378 the grip floor loosened it to
    // on the phone -- the limit the ledger's own header records.
    liveErrorPct: 1.65,
    notes:
      "135x5 beside the OVR, filmed from the front of the rack (shoulders carried the bar, 708 " +
      "shoulder points), analysed on the FILE path (live coverage 0.84 fell under the gate). 5 of 5. " +
      "Range of motion -1.9%: the height ruler at 72.1% of the blend reads 6.3% under the scale the " +
      "sensor requires, the collapsed 3D pair +14%, the shoulder ruler +22% with its uncertainty " +
      "loosened to 0.378 by the grip floor (grip 2.55 shoulder spans against a 1.85 ceiling). Per rep " +
      "the drive-window distances are 72.7 / 74.6 / 73.6 / 75.0 / 75.6 against the sensor's 73.7 / " +
      "73.4 / 73.7 / 74.9 / 76.7 -- inside 1.6% every rep -- while the set's number is the mean of " +
      "the reps' RAW-endpoint distances (71.5 / 72.9 / 72.4 / 73.7 / 74.6), 1.5cm under the smoothed " +
      "phase on every rep. Recorded, not changed: which of the two is the set's range is a rule for " +
      "every lift. Velocities at the squat's own record after this round (window 0, smoothing 130): " +
      "mean +2.4%, peak -3.9%, rep for rep 0.84 / 0.90 / 0.82 / 0.90 / 0.79 against 0.85 / 0.87 / " +
      "0.81 / 0.84 / 0.79.",
  },
  {
    id: "2026-11-05-romanian-deadlift",
    date: "2026-11-05",
    build: 710,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "4c30e37",
    candidates: [
      { source: "body_3d", scaleX1000: 3.2740642593701843 },
      { source: "depth", scaleX1000: 4.408099971921619 },
      { source: "shoulder_width", scaleX1000: 4.11927765644125 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.124,
    shippedScaleX1000: 3.7460894387513865,
    // 63.4 is what the trace reads over the EIGHT pulls under round ten's rules (the rest-at-top
    // rule returned the eighth, deleted as a re-rack behind its 1.7s stand at lockout; the
    // athlete's count then trimmed the set-up phase -- a 0.239s hole holding 61% of a 48.6cm
    // phase -- that round nine had read as a starved rep 1 and set 63.8 over "reps 2-8" from).
    // The phone printed 61.5 with the set-up averaged in and the eighth pull gone. The scale's
    // error is the eight pulls', so that is the range this row holds the scale against.
    reportedRomCm: 63.4,
    sensorRomCm: 61.21,
    liveErrorPct: -2.15,
    notes:
      "135x8 beside the OVR, square to the side, live path (cadence 0.939, 18 dropouts, 99 wrist " +
      "frames under the visibility floor, 43 points carried from a lone hand). 8 of 8 since round " +
      "ten (the phone's 8 was the set-up plus seven pulls; see the reportedRomCm comment). Scale +3.6% " +
      "over the eight pulls (+4.2% over the seven round nine read, the figure the rest of this note " +
      "was written against): the shoulder ruler +14% against the scale the sensor requires, the 3D " +
      "bone -9%, the depth ruler at 0.6 carrying 0%, the collapse and the blend splitting the two " +
      "50/50. Per rep the phase distances scatter +1 / +13 / +12 / 0 / +8 / -6 / +15% against the " +
      "sensor's reps, where the sensor's own rep-to-rep spread is 5%: the trace's noise on a hinge is " +
      "larger than its bias (Rule #6), so no scale number moved; a shoulder-floor step was replayed " +
      "on all six RDL rows and was a wash (see FITTED_OVERRIDE_EVIDENCE). Velocities: the phase " +
      "durations match the sensor's concentric within 12% on reps 3, 4, 6, 7 and 8 and read 1.35-1.38x " +
      "short on reps 1, 2 and 5 (rep 1 the hole; reps 2 and 5 a 0.50s and a 0.49s phase against the " +
      "sensor's 0.69 and 0.66, each with a 0.19-0.25s dwell at the bottom in front of it), and the peaks read +26 to +54% on every rep with the distance " +
      "right -- a more peaked profile on the same distance, not a window. Mean +35.5% at the shared " +
      "window, +29.0% at the RDL's own 0.02 after this round; peak +35%. Open: whether the hands " +
      "move faster than the body on a hinge, which the export's new bodyWitnessTrace is for.",
  },
  /* SET 2 OF THE SAME SESSION, round ten, build 712 (3ac2b34): the back squat and the Romanian
   * deadlift again, filmed in the afternoon. Set 1's rows had already been deleted from the server
   * by the stale-cache day wipe (see CLAUDE.md) when these were filmed; the fixture is the only
   * copy of either. The box jump has no row for the reason set 1's note gives. */
  {
    id: "2026-11-05-back-squat-set-2",
    date: "2026-11-05",
    build: 712,
    exercise: "Back Squat",
    filmedOnCommit: "3ac2b34",
    candidates: [
      { source: "body_3d", scaleX1000: 4.28219 },
      { source: "depth", scaleX1000: 4.85248 },
      { source: "height", scaleX1000: 3.47491 },
      { source: "shoulder_width", scaleX1000: 4.88205 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.11, shoulder_width: 0.39676562596294773 },
    shoulderGripFloorFraction: 0.39676562596294773,
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.054,
    shippedScaleX1000: 3.790943613931826,
    reportedRomCm: 71.9,
    sensorRomCm: 73.91,
    liveErrorPct: 1.51,
    notes:
      "135x5 beside the OVR, the afternoon's set 2, file path, cadence 1.0 and no dropouts (the " +
      "cleanest squat trace in the corpus). 5 of 5. Range of motion -2.7% as filmed at the squat's " +
      "0.11: the height ruler reads 8.6% under the scale the sensor requires, the collapsed 3D pair " +
      "+20%, the shoulder ruler +28% at a grip-loosened 0.397 (grip 2.58 spans). The one-point step " +
      "to 0.12 shipped in round ten reads this take -1.7% (see FITTED_OVERRIDE_EVIDENCE). Velocities " +
      "at the squat's record: mean +2.4% (0.84 against 0.82, rep for rep 0.79 / 0.92 / 0.86 / 0.84 / " +
      "0.78 against 0.79 / 0.90 / 0.83 / 0.84 / 0.78), peak +1.6% (1.26 against 1.24). The drive " +
      "windows run one 33ms sample short of the sensor's concentric on four of five reps, which is " +
      "the whole of the mean's +2.4%; the drive distances on the smoothed series read the sensor's " +
      "reps within 2% every rep (68.7 / 73.7 / 74.9 / 75.8 / 75.6 against 68.6 / 73.2 / 75.7 / 76.7 / " +
      "76.5) while the reported range reads 1.5-2cm under each -- measured as a candidate rule and " +
      "rejected, because the same series reads 2-12 points HIGH on every bench, row, press and RDL " +
      "beside a sensor (the Kalman smoother overshoots a fast reversal).",
  },
  {
    id: "2026-11-05-romanian-deadlift-set-2",
    date: "2026-11-05",
    build: 712,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "3ac2b34",
    candidates: [
      { source: "plate", scaleX1000: 1.83617 },
      { source: "body_3d", scaleX1000: 3.50179 },
      { source: "depth", scaleX1000: 4.61839 },
      { source: "shoulder_width", scaleX1000: 4.31702 },
    ],
    // The plate: casting tolerance in quadrature with the band its 0.77 mean confidence earned.
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, body_3d: 0.2, depth: 0.6, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.087,
    plateMeanCoreMlConfidence: 0.77,
    plateRodeWithHands: true,
    shippedScaleX1000: 3.958541816426069,
    // 66.6 over the EIGHT pulls under round ten's rules; the phone printed 67.8 over seven, the
    // eighth deleted as a re-rack behind its 2.2s stand at lockout (restArrivalAfterPeak).
    reportedRomCm: 66.6,
    sensorRomCm: 64.26,
    liveErrorPct: -1.58,
    notes:
      "135x8 beside the OVR, square to the side, live path (cadence 0.937, 18 dropouts, 123 wrist " +
      "frames under the visibility floor). The phone printed 7 of 8 -- the eighth pull merged with a " +
      "2.2s stand at lockout and deleted as a re-rack -- and reads 8 of 8 under the rest-at-top rule " +
      "this take produced. Scale +3.6% over the eight pulls: the shoulder ruler +9% against the scale " +
      "the sensor requires, the 3D bone -12%, the depth ruler +17% at 0.6 (0% of the blend), the " +
      "collapse at -9% and the blend splitting shoulder and collapse 50/50. A plate was boxed 2.156x " +
      "too big (plateBoxToExpectedRatio) and carried nothing: outside the agreement cluster by the " +
      "plate rule of round two. Velocities at the RDL's record after round ten (window 0): mean " +
      "+15.8% (1.10 against 0.95; +20.0% at 0.02, +23.2% at the shared 0.04), peak +19.0% (1.88 " +
      "against 1.58, not fitted). The eighth pull reads 57.7cm against the sensor's 62.7: the rest " +
      "arrives where the bar creeps under 4cm a second, which is 2cm short of full lockout on this " +
      "take -- the cost of the rule, recorded. The set-up phase before rep 1 (89cm from the floor, " +
      "0.9s of travel, then a 1.6s stand) is cut at its rest too and trimmed by the athlete's count; " +
      "with no count logged it would have been reported as a ninth rep.",
  },
  /* ROUND ELEVEN, 2026-11-06, build 714 (5003fef): the bench, and the first two DUMBBELL lifts ever
   * filmed beside the OVR. The Single-Arm Dumbbell Row (70lb x8, OVR "Pendlay Row" x18 with reps 1-2
   * the set-up and the other arm's eight after) has NO ROW HERE, on purpose: its reported range
   * (21.9cm against the sensor's 41.3 on the first arm and 47.1 on the second -- which arm the camera
   * saw is not recorded, which is what per-side filming is for) was built from the MIDPOINT of a
   * braced hand and the working hand (537 lone-hand carries, 84 midpoints, 11 bare), which halves the
   * travel exactly, so a row would score its scale against a range that half-measured the hand -- a
   * point-rule defect, not a scale one, and `shippedUnderDefect` is a statement about the scale. The
   * fix is the working-hand rule in bar-tracking.ts (workingHandForUnilateral); the next row take,
   * filmed on it, gets the row. Its candidates for the record: body_3d (upper arm) 1.75979, depth
   * 2.33829, shoulder_width 1.93722, all at 0.2, shipped 1.982872; doubled under a still braced hand
   * the range reads 43.8cm, between the two arms. */
  {
    id: "2026-11-06-bench-press-set-1",
    date: "2026-11-06",
    build: 714,
    exercise: "Bench Press",
    filmedOnCommit: "5003fef",
    candidates: [
      { source: "body_3d", scaleX1000: 3.17939 },
      { source: "depth", scaleX1000: 2.93212 },
      { source: "shoulder_width", scaleX1000: 4.11144 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    // The stature yardstick read a SUPINE athlete's nose-to-ankle span (1011 units) as a stature
    // and convicted the shoulder ruler at an implied 163.6in; at the scale the sensor requires that
    // same span is a 139-inch man, so the yardstick was the thing that was wrong. It stands down on
    // a lying posture since this round, which is what re-admits the shoulder in the live replay.
    rejectedAsFilmed: [{ source: "shoulder_width", yardstick: "height", impliedHeightIn: 163.6 }],
    shoulderSpanSpreadFraction: 0.099,
    shippedScaleX1000: 3.053252770384875,
    reportedRomCm: 29.3,
    sensorRomCm: 33.53,
    liveErrorPct: -6.92,
    notes:
      "135x8 beside the OVR, live path, 8 of 8, filmed from the foot of the bench as every bench in " +
      "this repo. Range of motion -12.6% as filmed: the shoulder ruler (+17.8% against the sensor) was " +
      "refused by the stature yardstick and the scale fell to the collapsed 3D pair alone (-12.5%); " +
      "with the yardstick standing down on a lying posture the two bracket the sensor and read +2.5%. " +
      "THE PLATE WAS FOUND AND MEASURED SMALL: 724 samples at 0.90 mean confidence, the lock held on " +
      "866 of 994 frames, boxed 60.85 x 119.96 px (aspect 1.96, a disc seen about 59 degrees off its " +
      "face) and refused on aspect_ratio alone; plateBoxToExpectedRatio 0.814, plateScaleIfAdmitted " +
      "3.751e-3 against the 3.491e-3 the sensor requires (+7.4%), a box 7% too SMALL -- the direction " +
      "the 10-31 note predicted for the retrained detector. Admitting it at a per-lift aspect ceiling " +
      "of 2.0 was built, costed and NOT shipped: with the shoulder admitted it reads +6.2% (the plate " +
      "at 73.9% of the blend) against +2.5% without, and with the stature yardstick still running the " +
      "plate is convicted by it too (implied 149in), so the ceiling alone moves nothing. Velocities at " +
      "the shared record: mean 0.64 against 0.70 (-8.6%), peak 1.08 against 1.01 (+6.9%), rep for rep " +
      "0.60 / 0.66 / 0.68 / 0.65 / 0.66 / 0.65 / 0.60 / 0.60 against 0.71 / 0.73 / 0.74 / 0.73 / 0.72 / " +
      "0.72 / 0.66 / 0.64 -- the mean's error is the scale's -12.6% and a window reading long, which the " +
      "corrected scale alone would take to about +4%.",
  },
  {
    id: "2026-11-06-dumbbell-shoulder-press-set-1",
    date: "2026-11-06",
    build: 714,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "5003fef",
    candidates: [
      { source: "body_3d", scaleX1000: 2.29978 },
      { source: "depth", scaleX1000: 2.60016 },
      { source: "height", scaleX1000: 2.9282 },
      { source: "shoulder_width", scaleX1000: 3.72107 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.088,
    shippedScaleX1000: 2.979875841056815,
    reportedRomCm: 85.6,
    sensorRomCm: 58.24,
    liveErrorPct: 15.22,
    notes:
      "35lb x8 beside the OVR (its \"Push Press\" x10, reps 1-2 the set-up and ignored on Scott's word), " +
      "live path, 7 of 8, the first dumbbell press ever paired. Range of motion +47.0% as filmed and " +
      "EVERY ruler high: the shoulder ruler +84% (a 117.7-unit span that is 0.239m at the sensor's scale " +
      "against this athlete's 0.438m biacromial breadth -- the landmarks collapsed to 55% with the arms " +
      "overhead, the collapse the 10-09 grip rule catches on a barbell press at grip/shoulder 2.06 and " +
      "misses at a dumbbell's 1.735), the height ruler +44% (noseToAnkleFrames 418 of 741, the ankle " +
      "landmark wandering 420px while the wrists sat at the top edge of the frame), the collapsed 3D " +
      "pair +21% (the bone median landed on the upper arm, 2.300e-3, where the torso 2.060e-3 and shin " +
      "2.004e-3 read the sensor within 2%; forearm 1.522e-3, femur 2.571e-3, shoulderWidth 2.542e-3). " +
      "The per-rep wrist travel in the body witness is 287px, which at the torso's scale IS the sensor's " +
      "range: the travel is right and the 2D rulers are wrong. The press's own biacromialToleranceFraction " +
      "0.4 (FITTED_OVERRIDE_EVIDENCE) reads it +41.8%; loosening the height ruler instead reads +49.5%, " +
      "because the weight lands on the shoulder. Velocities at the shared record: mean 1.52 against " +
      "0.834 and peak 2.78 against 1.36, the scale's +47% and nothing else to read until the scale is " +
      "right. Object system: class dumbbell (correct), 100 CoreML frames at 0.60, the lock held on 30 " +
      "of 741 with 70 breaks on low confidence; overwatch judged every frame, 69 body-suspect.",
  },
  /* ROUND FOURTEEN, 2026-11-10, build 728 beside the OVR: bench, dumbbell shoulder press and the
   * single-arm row filmed one side at a time. See docs/camera-tracking-notes.md "Round fourteen". */
  {
    id: "2026-11-10-bench-press-set-1",
    date: "2026-11-10",
    build: 728,
    exercise: "Bench Press",
    filmedOnCommit: "45e1102",
    candidates: [
      { source: "body_3d", scaleX1000: 3.508695846152925 },
      { source: "depth", scaleX1000: 4.849835762687241 },
      { source: "shoulder_width", scaleX1000: 3.8942636216131583 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 4.009690815724052,
    reportedRomCm: 32.6,
    sensorRomCm: 36.32,
    liveErrorPct: 0.15,
    notes:
      "135x8 beside the OVR, FILE path (the live path fell back: coverage 0.83, drop rate 3.13), 8 of 8. " +
      "Range of motion -10.2% as filmed: the collapsed 3D pair read -7.7% (the femur -21.5%, depth +8.6%) " +
      "and the shoulder -12.8%; the six 3D bones scatter from -16% to -39%. The bench's own 3D-pose " +
      "uncertainty 0.25 (round fourteen) reads it -8.6%. Velocities: mean 0.88 against 0.72 (+22.2%), peak " +
      "1.27 against 1.02 (+24.5%); with the scale divided out the mean reads +36% -- the drive window is " +
      "short on this take, and the bench's own 0.03 takes the shipped mean to +19.4%.",
  },
  {
    id: "2026-11-10-dumbbell-shoulder-press-set-1",
    date: "2026-11-10",
    build: 728,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "45e1102",
    candidates: [
      { source: "body_3d", scaleX1000: 2.4621745723320404 },
      { source: "depth", scaleX1000: 3.224406760139486 },
      { source: "height", scaleX1000: 3.059902692774408 },
      { source: "shoulder_width", scaleX1000: 3.0193164835347567 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.1, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.011823293512697,
    reportedRomCm: 80,
    sensorRomCm: 54.61,
    liveErrorPct: 21.25,
    notes:
      "30lb beside the OVR (its \"Push Press\" x12, reps 1-4 the set-up and ignored on Scott's word: \"the .91 " +
      "seems like the start\"), live path, 8 of 8. Range of motion +46.5% as filmed -- the same +47% as 11-06, " +
      "so a bias, not scatter. Every ruler high: height +48.8%, shoulder +46.9%, depth +56.8%, the 3D bone " +
      "median (shoulder width) +19.8% with the torso at +5.8%. The body says why the height ruler is wrong: " +
      "hip-to-ankle over shoulder-to-hip is 1.12 here and 1.09 on 11-06 against 1.26-1.96 on every other take, " +
      "so the nose-to-ankle span is not a stature on this lift. Round fourteen's height 0.4 and depth 0.6 read " +
      "it +31.3% (and 11-06 +31.2%). Velocities: mean 1.55 against 0.902, peak 2.50 against 1.53 -- the scale, " +
      "plus a window reading +17% short with the scale divided out.",
  },
  {
    id: "2026-11-10-single-arm-dumbbell-row-left",
    date: "2026-11-10",
    build: 728,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "45e1102",
    candidates: [
      { source: "body_3d", scaleX1000: 2.0194258633313 },
      { source: "depth", scaleX1000: 1.1307907218700822 },
      { source: "shoulder_width", scaleX1000: 4.148279610466687 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.8297104554308476,
    reportedRomCm: 42.6,
    sensorRomCm: 46.81,
    liveErrorPct: -9.93,
    notes:
      "70lb, the LEFT arm filmed on its own row (Set 1 · Left), ten reps on purpose (logged 8); the OVR's reps " +
      "1-10. Live path, 9 of 10, the working-hand rule on the left wrist as declared. The first single-arm row " +
      "in this ledger: the 11-06 take traced the midpoint of the two hands and has none. Range of motion " +
      "-9.0% as filmed: shoulder +33.4%, 3D (upper arm) -35.1%, depth -63.6%. Velocities: mean 1.16 against " +
      "0.954, peak 1.78 against 1.499.",
  },
  {
    id: "2026-11-10-single-arm-dumbbell-row-right",
    date: "2026-11-10",
    build: 728,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "45e1102",
    candidates: [
      { source: "body_3d", scaleX1000: 1.7187361543671295 },
      { source: "depth", scaleX1000: 1.527559396210462 },
      { source: "shoulder_width", scaleX1000: 3.0600579305026273 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.3401943129134663,
    reportedRomCm: 47.5,
    sensorRomCm: 43.51,
    liveErrorPct: 3.73,
    notes:
      "70lb, the RIGHT arm on its own row (Set 1 · Right), ten reps (logged 8); the OVR's reps 11-20. Live path, " +
      "9 of 10, the working hand the right wrist as declared. Range of motion +9.2% as filmed: shoulder +42.8%, " +
      "3D (forearm) -19.8%, depth -28.7%. The two sides need scales 1.45x apart (the phone at a different " +
      "distance from each arm), so no one constant closes both (Rule #6). Velocities: mean 1.04 against 0.894, " +
      "peak 1.87 against 1.446.",
  },
  {
    id: "2026-11-10-bench-press-set-2",
    date: "2026-11-10",
    build: 730,
    exercise: "Bench Press",
    filmedOnCommit: "44e6722",
    candidates: [
      { source: "body_3d", scaleX1000: 3.661 },
      { source: "depth", scaleX1000: 4.35123 },
      { source: "shoulder_width", scaleX1000: 3.92835 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.25, depth: 0.2, shoulder_width: 0.209 },
    shoulderSpanSpreadFraction: 0.209,
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 4.001042514321255,
    reportedRomCm: 31.6,
    sensorRomCm: 37.08,
    liveErrorPct: -10.6,
    notes:
      "135x8 beside the OVR, the first bench on round fourteen's record (build 730), 8 of 8. Range of motion " +
      "-14.8% as filmed against set 1's -8.6% on the same record: one camera, minutes apart, six points of " +
      "scatter (Rule #6). Every ruler low: the 3D pair, the shoulder (spread 0.209) and the depth ruler the " +
      "highest of the three. Velocities: mean 0.74 against 0.78, peak 1.23 against 1.11; with the scale " +
      "divided out the mean reads +11% (set 1 +33%).",
  },
  {
    id: "2026-11-10-dumbbell-shoulder-press-set-2",
    date: "2026-11-10",
    build: 730,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "44e6722",
    candidates: [
      { source: "body_3d", scaleX1000: 3.2173 },
      { source: "depth", scaleX1000: 4.57078 },
      { source: "height", scaleX1000: 4.04132 },
      { source: "shoulder_width", scaleX1000: 4.01038 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.5634683803538096,
    reportedRomCm: 59.1,
    sensorRomCm: 53.7,
    liveErrorPct: 0.74,
    notes:
      "30lb beside the OVR (its \"Push Press\" x11; the first rows are set-up and the set starts at the 0.92 rep " +
      "on Scott's word, which leaves eight, the eight logged), the first press on round fourteen's record " +
      "(build 730), 8 of 8. Range of motion +10.1% as filmed against set 1's +46.5% on 728 -- the round-fourteen " +
      "record working on a take it was not fitted on. The 3D pair is again the lowest ruler (3.22 against " +
      "4.01-4.57). Velocities: mean 1.21 against 0.971, peak 2.08 against 1.564; with the scale divided out " +
      "the mean reads +15%, the same as set 1.",
  },
  {
    id: "2026-11-10-dumbbell-shoulder-press-set-3",
    date: "2026-11-10",
    build: 732,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "68158cd",
    candidates: [
      { source: "body_3d", scaleX1000: 2.71098 },
      { source: "depth", scaleX1000: 3.85924 },
      { source: "height", scaleX1000: 3.4931300000000003 },
      { source: "shoulder_width", scaleX1000: 3.50532 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.15, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 2.92842384910565,
    reportedRomCm: 60.8,
    sensorRomCm: 53.91,
    liveErrorPct: 6,
    notes:
      "30lb beside the OVR (its \"Push Press\" x11; the first three set-up on Scott's word, the eight from the 1.07 rep " +
      "read), build 732, live path, 7 of 8. Range of motion +12.8% as filmed. The 3D pair again the lowest " +
      "ruler and the nearest the sensor (2.71 against 3.49-3.86). Mean 1.29 against 1.03; with the scale " +
      "divided out +10.8% at 0.01 and +7.3% at the drive onset of 0.",
  },
  {
    id: "2026-11-10-single-arm-dumbbell-row-set-3-left",
    date: "2026-11-10",
    build: 732,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "68158cd",
    candidates: [
      { source: "body_3d", scaleX1000: 1.84015 },
      { source: "depth", scaleX1000: 1.19956 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.4 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 1.6892226733963025,
    reportedRomCm: 28.1,
    sensorRomCm: 45.4,
    liveErrorPct: -33.74,
    notes:
      "70lb, Set 3 Left on build 732 (the OVR's reps 1-8 of 17, the 17th the set-down), live path. FOUR of " +
      "eight on the phone: the pickup swallowed the first pull, the working wrist went unseen for 1.36s " +
      "(one pull lost inside the hole, which no rule recovers), the rep before the hole was deleted as a " +
      "rack move (round sixteen's trace-hole rule returns it, five of eight), and the last merged with " +
      "the set-down. Range -39% as filmed: no shoulder ruler (refused, spread 0.444) and the 3D pair -33%.",
  },
  {
    id: "2026-11-10-single-arm-dumbbell-row-set-3-right",
    date: "2026-11-10",
    build: 732,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "68158cd",
    candidates: [
      { source: "body_3d", scaleX1000: 1.84619 },
      { source: "depth", scaleX1000: 1.21808 },
      { source: "shoulder_width", scaleX1000: 5.97696 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.4, shoulder_width: 0.6219027197185618 },
    shoulderSpanSpreadFraction: 0.6219027197185618,
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.099838671099803,
    reportedRomCm: 28.7,
    sensorRomCm: 41.28,
    liveErrorPct: -27.45,
    notes:
      "70lb, Set 3 Right on build 732 (the OVR's reps 9-16 of 17), file path after the live gate, 8 of 8. " +
      "Range -31% as filmed: the shoulder ruler voted at a spread of 0.62 (2x the sensor's scale) and " +
      "the 3D pair read -39%. The row's body rulers read -20% to -39% on every take.",
  },
  /* ROUND SEVENTEEN, 2026-11-16, build 764: Back Squat 135x5, Romanian Deadlift 135x8 and a Box
   * Jump x5 beside the OVR. The squat's file read was interrupted when the app left the screen
   * (two reps of five analysed), so its row is the SCALE over the two reps it read, against the
   * sensor's first two. The jump has no row: its scale is the box ruler's and its fault was the
   * landing gate (jump-tracking.ts, LANDING_ABOVE_BOX_FRACTION_OF_BOX). */
  {
    id: "2026-11-16-back-squat",
    date: "2026-11-16",
    build: 764,
    exercise: "Back Squat",
    filmedOnCommit: "6416d52c",
    candidates: [
      { source: "body_3d", scaleX1000: 4.294180201554777 },
      { source: "depth", scaleX1000: 4.738740533871935 },
      { source: "height", scaleX1000: 3.585248363406062 },
      { source: "shoulder_width", scaleX1000: 5.1674342179212525 },
    ],
    // The shoulder ruler at the grip floor: grip over shoulder span 2.888 on a low-bar squat.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.12, shoulder_width: 0.5620798738269628 },
    shoulderGripFloorFraction: 0.5620798738269628,
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.027,
    shippedScaleX1000: 3.8736566719927575,
    reportedRomCm: 71.1,
    sensorRomCm: 76.58,
    // The sealed replay knows the shoulder ruler only at its 0.2 floor, not the 0.562 the grip
    // loosened it to on the phone, so it reads this take -1.49% where the phone shipped -7.16%.
    liveErrorPct: -4.59,
    notes:
      "135x5 beside the OVR; the phone analysed 15.6s of a 33.0s clip (readerStatus failed, " +
      "'Operation Interrupted', 512 frames) because the app was left for the sensor's screen the " +
      "moment the video ended, and reported two reps. Range 71.1cm over those two against the " +
      "sensor's first two (29.9, 30.4in): -7.2%. The height ruler read 14% under the scale the " +
      "sensor requires at 71% of the blend; the 3D shin read +2.9%, the shoulder +24% at 3% (grip " +
      "floor), depth +13.5% at 0. The same signature as every low squat on record. Velocities over " +
      "the two reps: mean 0.77 against 0.79 (-2.5%), peak 1.08 against 1.15 (-6.1%).",
  },
  {
    id: "2026-11-16-romanian-deadlift",
    date: "2026-11-16",
    build: 764,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "6416d52c",
    candidates: [
      { source: "plate", scaleX1000: 1.9008542151837976 },
      { source: "body_3d", scaleX1000: 3.8129773804751257 },
      { source: "depth", scaleX1000: 4.950350493520137 },
      { source: "shoulder_width", scaleX1000: 4.616045767014146 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, body_3d: 0.2, depth: 0.6, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.132,
    plateMeanCoreMlConfidence: 0.74,
    shippedScaleX1000: 4.26493537408294,
    reportedRomCm: 64,
    sensorRomCm: 62.74,
    liveErrorPct: -2.68,
    notes:
      "135x8 beside the OVR, live path (cadence 0.978, 5 dropouts), 8 of 8. Range 64.0cm against " +
      "24.7in: +2.0%. The plate was boxed 2.24x too big and carried nothing; the 3D torso and the " +
      "shoulder ruler split the blend 50/50 (-8.7% and +10.5% against the scale the sensor requires). " +
      "Mean 1.01 against 0.97 (+4.1%). Peak 1.99 against 1.66 (+19.9%) with 7 of 8 reps capped at " +
      "exactly 2.0x their mean; at the RDL's own cap of 1.75 (this round) it reads +6.6%. Rep 8 reads " +
      "1.52 against the sensor's 0.95 on a 0.45s window, the one rep off.",
  },
  {
    id: "2026-11-16-back-squat-set-2",
    date: "2026-11-16",
    build: 769,
    exercise: "Back Squat",
    filmedOnCommit: "dd4c3da7",
    candidates: [
      { source: "body_3d", scaleX1000: 4.05568 },
      { source: "depth", scaleX1000: 4.1621 },
      { source: "height", scaleX1000: 3.5357 },
      { source: "shoulder_width", scaleX1000: 4.44808 },
    ],
    // The shoulder ruler at the grip floor (0.436) on the phone, as on the set 1 row.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.12, shoulder_width: 0.4357421824825143 },
    shoulderGripFloorFraction: 0.4357421824825143,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.7275184083452287,
    reportedRomCm: 72.9,
    sensorRomCm: 75.18,
        // The sealed replay knows the shoulder ruler only at its 0.2 floor, not the 0.436 the grip
    // loosened it to on the phone, so it reads +0.82% where the phone (at 0.13) reads -2.5%.
liveErrorPct: -0.38,
    notes:
      "135x5 beside the OVR on build 769, file path, readerStatus completed with no interruption, " +
      "5 of 5 reps. Range 72.9cm against the sensor's 29.6in (75.2cm): -3.1%; mean 0.82 against " +
      "0.81 (+1.2%); peak 1.16 against 1.21 (-4.1%). Per rep the range reads -1.6 to -5.6%. The " +
      "height ruler sat under the scale the sensor requires again (3.536e-3 against 3.845e-3). " +
      "Round eighteen moved the squat's heightRulerUncertainty 0.12 -> 0.13 on this take (RULE #7).",
  },
  {
    id: "2026-11-16-romanian-deadlift-set-2",
    date: "2026-11-16",
    build: 769,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "dd4c3da7",
    candidates: [
      { source: "body_3d", scaleX1000: 4.01425 },
      { source: "depth", scaleX1000: 5.51112 },
      { source: "shoulder_width", scaleX1000: 4.89591 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 4.519706691956185,
    reportedRomCm: 75.7,
    sensorRomCm: 61.72,
    liveErrorPct: 16.88,
    notes:
      "135x7 beside the OVR on build 769, file path. Scott did 7 and logged 8, so the count-trim " +
      "kept the pickup off the floor as rep 1 (1.5s at 0.55 m/s, already sample-starved and out of " +
      "the set's range); replayed with 7 logged it reads the 7 pulls. Range 75.7cm against the " +
      "sensor's 24.3in (61.7cm): +22.7%, every pull 1.24-1.31x the sensor's, so this is scale: the " +
      "shoulder span and the collapsed 3D pair both read high (4.896e-3 and 4.144e-3 against " +
      "~3.53e-3 required). Filmed head-on with axisForeshortening 1.528 (set 1: 1.003). Round " +
      "eighteen moved the RDL's biacromialToleranceFraction 0.2 -> 0.3 on this take (RULE #7).",
  },
  {
    id: "2026-11-20-back-squat",
    date: "2026-11-20",
    build: 797,
    exercise: "Back Squat",
    filmedOnCommit: "4ea0fa5d",
    candidates: [
      { source: "body_3d", scaleX1000: 3.97275 },
      { source: "depth", scaleX1000: 4.17401 },
      { source: "height", scaleX1000: 3.4891 },
      { source: "shoulder_width", scaleX1000: 4.61682 },
    ],
    // The shoulder ruler at the grip floor (0.469, grip/shoulder 2.715) on the phone.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.13, shoulder_width: 0.4686843725488721 },
    shoulderGripFloorFraction: 0.4686843725488721,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.711246735068609,
    reportedRomCm: 77.8,
    sensorRomCm: 79.5,
    liveErrorPct: -0.35,
    notes:
      "135x5 beside the OVR on build 797, 5 of 5 reps, in sweatpants (Scott: the camera could not " +
      "see the legs unless bent, nor the ankles). Range 77.8cm against the sensor's 31.3in (79.5cm): " +
      "-2.1%, every rep 1-3% low; mean 0.95 against 0.92 (+3.3%); peak 1.41 against 1.43 (-1.4%). " +
      "The height ruler again sat lowest (3.489e-3 against ~3.80e-3 required) and carried the most " +
      "weight. Round twenty-two moved the squat's heightRulerUncertainty on this take (RULE #7).",
  },
  {
    id: "2026-11-20-romanian-deadlift",
    date: "2026-11-20",
    build: 797,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "4ea0fa5d",
    candidates: [
      { source: "plate", scaleX1000: 2.1153 },
      { source: "body_3d", scaleX1000: 3.82669 },
      { source: "depth", scaleX1000: 5.11303 },
      { source: "shoulder_width", scaleX1000: 4.76127 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, body_3d: 0.2, depth: 0.6, shoulder_width: 0.3 },
    plateMeanCoreMlConfidence: 0.82,
    heightRulerVotedAsFilmed: false,
    plateRodeWithHands: true,
    shippedScaleX1000: 4.1921454606503395,
    reportedRomCm: 59.5,
    sensorRomCm: 59.69,
    liveErrorPct: -1.99,
    notes:
      "135x8 beside the OVR on build 797 (the OVR calls it Deadlift), 8 of 8 pulls, in sweatpants. " +
      "Range 59.5cm against the sensor's 23.5in (59.7cm): -0.3%, the best RDL range on record; mean " +
      "0.91 against 0.90 (+1.1%); peak 1.60 against 1.49 (+7.4%). The plate (2.115e-3, half the " +
      "scale) stepped out alone as it should. Round twenty-two's RDL fix is its peak cap (velocity, " +
      "not scale), so this row's scale is untouched by it.",
  },  {
    id: "2026-11-20-back-squat-set-2",
    date: "2026-11-20",
    build: 807,
    exercise: "Back Squat",
    filmedOnCommit: "b0fca605",
    candidates: [
      { source: "body_3d", scaleX1000: 4.0201 },
      { source: "depth", scaleX1000: 4.7943 },
      { source: "height", scaleX1000: 3.279 },
      { source: "shoulder_width", scaleX1000: 4.3165 },
    ],
    // The shoulder ruler at the grip floor (0.375) on the phone.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.14, shoulder_width: 0.3753712095723527 },
    shoulderGripFloorFraction: 0.3753712095723527,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.701831302579659,
    reportedRomCm: 77.8,
    sensorRomCm: 77.98,
    liveErrorPct: -0.1,
    notes:
      "Set 2, 135x5 beside the OVR on build 807 (round twenty-two's 0.14 in), 5 of 5. Range 77.8cm " +
      "against the sensor's 30.7in (77.98cm): -0.2%. Mean 0.91 against 0.86 (+5.8%), peak 1.43 " +
      "against 1.36 (+5.1%): the range is right, so the mean is the window. Round twenty-three " +
      "moved the squat's driveOnsetFraction 0.02 -> 0.01 on this take (RULE #7).",
  },
  {
    id: "2026-11-20-romanian-deadlift-set-2",
    date: "2026-11-20",
    build: 807,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "b0fca605",
    candidates: [
      { source: "plate", scaleX1000: 2.08928 },
      { source: "body_3d", scaleX1000: 4.0111 },
      { source: "depth", scaleX1000: 5.4437 },
      { source: "shoulder_width", scaleX1000: 4.6404 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, body_3d: 0.2, depth: 0.6, shoulder_width: 0.3 },
    plateMeanCoreMlConfidence: 0.82,
    heightRulerVotedAsFilmed: false,
    plateRodeWithHands: true,
    shippedScaleX1000: 4.290861142132063,
    reportedRomCm: 57.2,
    sensorRomCm: 60.96,
    liveErrorPct: -7.28,
    notes:
      "Set 2, 135x8 beside the OVR on build 807 (round twenty-two's peak cap 1.66 in), 8 of 8. " +
      "Range 57.2cm against the sensor's 24.0in (60.96cm): -6.2%; mean 0.89 against 0.89 (0.0%); " +
      "peak 1.49 against 1.52 (-2.0%). Reps 2, 4, 5 and 7 sit inside 2% of the sensor; reps 1, 3, 6 " +
      "and 8 read 7-12cm short (rep 6 48.8 against 60.5, its mean 0.69 against 0.85), so most of " +
      "the shortfall is tracking on those pulls. Legs well seen (knees 775 of 819 frames). Round " +
      "twenty-three moved the RDL's shoulder floor 0.3 -> 0.28 on this take (RULE #7).",
  },  {
    id: "2026-11-20-back-squat-set-3",
    date: "2026-11-20",
    build: 809,
    exercise: "Back Squat",
    filmedOnCommit: "bc3bdd7c",
    candidates: [
      { source: "body_3d", scaleX1000: 4.0521 },
      { source: "depth", scaleX1000: 4.7705 },
      { source: "height", scaleX1000: 3.5706 },
      { source: "shoulder_width", scaleX1000: 4.4169 },
    ],
    // The shoulder ruler at the grip floor on the phone.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.14, shoulder_width: 0.3929550684659948 },
    shoulderGripFloorFraction: 0.3929550684659948,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.887349028213025,
    reportedRomCm: 81.6,
    sensorRomCm: 78.49,
    liveErrorPct: 3.43,
    notes:
      "Set 3, 135x5 beside the OVR on build 809, in shorts, 5 of 5. Range 81.6cm against the " +
      "sensor's 30.9in (78.49cm): +4.0%; mean 0.87 against 0.80 (+8.8%); peak 1.33 against 1.23 " +
      "(+8.1%). Legs seen on 1122 of 1133 frames. Round twenty-four moved the squat's " +
      "heightRulerUncertainty 0.14 -> 0.13 on this take (RULE #7).",
  },


  {
    id: "2026-11-17-single-arm-dumbbell-row-right",
    date: "2026-11-17",
    build: 772,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "7ac9fd3d",
    candidates: [
      { source: "body_3d", scaleX1000: 2.22316 },
      { source: "depth", scaleX1000: 1.35298 },
      { source: "shoulder_width", scaleX1000: 4.40995 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.45899995948300054 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.481573930706279,
    reportedRomCm: 33.8,
    sensorRomCm: 42.6,
    liveErrorPct: -3.19,
    notes:
      "70lb x 8, right arm first; OVR (labelled Pendlay Row) reps 1-8 (rep 9 a setup rep, Scott): range 17.93in, mean 0.925, peak 1.57. Forge found 7 of 8 reps, pulls 2-8 (pull 1 merged with the pickup and deleted; " +
      "round nineteen's trimOversizedLeadIn returns it), so the truth here is OVR reps 2-8, 42.60cm; range 33.8cm (-20.7% as filmed), " +
      "mean 0.74, peak 1.39. Round nineteen.",
  },
  {
    id: "2026-11-17-single-arm-dumbbell-row-left",
    date: "2026-11-17",
    build: 772,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "7ac9fd3d",
    candidates: [
      { source: "body_3d", scaleX1000: 2.39042 },
      { source: "depth", scaleX1000: 1.3834 },
      { source: "shoulder_width", scaleX1000: 4.27622 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.43767040036877836 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.6109328489138814,
    reportedRomCm: 38,
    sensorRomCm: 43.25,
    liveErrorPct: 3.5,
    notes:
      "70lb x 8, left arm second; OVR reps 10-17: range 18.01in, mean 0.95, peak 1.48. Forge found 7 of 8 reps, pulls 2-8, so the truth here is OVR reps 11-17, " +
      "43.25cm; range 38cm (-12.1% as filmed), " +
      "mean 0.84, peak 1.52. Round nineteen.",
  },
  {
    id: "2026-11-17-dumbbell-shoulder-press",
    date: "2026-11-17",
    build: 772,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "7ac9fd3d",
    candidates: [
      { source: "body_3d", scaleX1000: 2.95558 },
      { source: "depth", scaleX1000: 4.11978 },
      { source: "height", scaleX1000: 3.64305 },
      { source: "shoulder_width", scaleX1000: 3.46343 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.12, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.078943028685303,
    reportedRomCm: 62.5,
    sensorRomCm: 57.28,
    liveErrorPct: 6.02,
    notes:
      "30lb x 8; the OVR (labelled Push Press) counted 11 and its first 3 are setup reps (Scott), so reps 4-11: range 22.55in, mean 1.02, peak 1.59. Forge found 7 of 8 reps; range 62.5cm against 57.28cm (+9.1% as filmed), " +
      "mean 1.11, peak 2. Round nineteen.",
  },
  {
    id: "2026-11-17-bench-press",
    date: "2026-11-17",
    build: 772,
    exercise: "Bench Press",
    filmedOnCommit: "7ac9fd3d",
    candidates: [
      { source: "body_3d", scaleX1000: 3.14961 },
      { source: "depth", scaleX1000: 4.66203 },
      { source: "shoulder_width", scaleX1000: 3.23378 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.25, depth: 0.15, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 3.8536566078793446,
    reportedRomCm: 27.6,
    sensorRomCm: 36.07,
    liveErrorPct: -17.7,
    notes:
      "135x8, OVR all 8 reps: range 14.2in, mean 0.72, peak 1.04. Forge found 8 of 8 reps; range 27.6cm against 36.07cm (-23.5% as filmed), " +
      "mean 0.66, peak 0.99. Round nineteen.",
  },
  {
    id: "2026-11-17-single-arm-dumbbell-row-right-set-2",
    date: "2026-11-17",
    build: 781,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "a54d93ef",
    candidates: [
      { source: "body_3d", scaleX1000: 2.71585 },
      { source: "depth", scaleX1000: 1.76165 },
      { source: "shoulder_width", scaleX1000: 5.62203 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.22 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 3.967872017564373,
    reportedRomCm: 45.3,
    sensorRomCm: 45.9,
    liveErrorPct: -5.66,
    notes:
      "70lb x 8, right arm first, set 2, the first row filmed on round nineteen's rules; OVR reps 1-8 (rep 9 a setup rep). Forge counted 8 of 8 " +
      "(pull 1 returned out of the pickup and left out of the set's numbers), so the truth is OVR reps 2-8, 45.90cm; range 45.3cm (-1.3% as filmed), " +
      "mean 1.02 against ~0.947, peak 1.88. Round twenty.",
  },
  {
    id: "2026-11-17-single-arm-dumbbell-row-left-set-2",
    date: "2026-11-17",
    build: 781,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "a54d93ef",
    candidates: [
      { source: "body_3d", scaleX1000: 1.90141 },
      { source: "depth", scaleX1000: 0.8266 },
      { source: "shoulder_width", scaleX1000: 3.31286 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.22 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.4568681716118203,
    reportedRomCm: 48.4,
    sensorRomCm: 41.95,
    liveErrorPct: 12.67,
    notes:
      "70lb x 8, left arm second, set 2; OVR reps 10-17. Forge counted 8 of 8, so the truth is OVR reps 11-17, 41.95cm; range 48.4cm " +
      "(+15.4% as filmed), mean 1.11 against ~0.909, peak 1.48. The dumbbell was seen on 56 of ~1072 frames. Round twenty.",
  },
  {
    id: "2026-11-17-dumbbell-shoulder-press-set-2",
    date: "2026-11-17",
    build: 781,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "a54d93ef",
    candidates: [
      { source: "body_3d", scaleX1000: 2.94995 },
      { source: "depth", scaleX1000: 3.91082 },
      { source: "height", scaleX1000: 2.77676 },
      { source: "shoulder_width", scaleX1000: 3.55581 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.08, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 2.9794615836207343,
    reportedRomCm: 59.2,
    sensorRomCm: 54.04,
    liveErrorPct: 8.75,
    notes:
      "30lb x 8, set 2; the OVR (labelled Push Press) counted its first 3 as setup reps (Scott), so reps 4-11: range 54.04cm, mean 1.0075, peak 1.514. " +
      "Forge counted 8 of 8 (the press out of the clean returned and left out of the set's numbers); range 59.2cm (+9.5% as filmed), mean 1.2, peak 1.92. Round twenty.",
  },  {
    id: "2026-11-17-single-arm-dumbbell-row-right-set-3",
    date: "2026-11-17",
    build: 781,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "a54d93ef",
    candidates: [
      { source: "body_3d", scaleX1000: 1.94152 },
      { source: "depth", scaleX1000: 1.80133 },
      { source: "shoulder_width", scaleX1000: 3.18619 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.22 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.496780786011247,
    reportedRomCm: 40,
    sensorRomCm: 46.55,
    liveErrorPct: -17.01,
    notes:
      "70lb x 8 a side, set 3, no setup rep this time (Scott): OVR reps 1-8 right, 9-16 left. Forge counted 8 of 8 (pull 1 out of the " +
      "dead hang trimmed and left out of the set's numbers), so the truth is OVR reps 2-8, 18.33in = 46.55cm; range 40cm (-14.1% as filmed), " +
      "mean 0.84 against ~0.91, peak 1.48. Round twenty-one.",
  },
  {
    id: "2026-11-17-single-arm-dumbbell-row-left-set-3",
    date: "2026-11-17",
    build: 781,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "a54d93ef",
    candidates: [
      { source: "body_3d", scaleX1000: 2.47717 },
      { source: "depth", scaleX1000: 1.77223 },
      { source: "shoulder_width", scaleX1000: 3.59744 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.22 },
    heightRulerVotedAsFilmed: false,
    shippedScaleX1000: 2.9394111108987926,
    reportedRomCm: 50.5,
    sensorRomCm: 46.04,
    liveErrorPct: 7.57,
    notes:
      "Left arm, set 3; OVR reps 9-16, Forge counted 8 of 8 with pull 1 (91cm out of the hang) trimmed, so the truth is OVR reps 10-16, " +
      "18.13in = 46.04cm; range 50.5cm (+9.7% as filmed), mean 1.16 against ~0.96, peak 1.96. Round twenty-one.",
  },
  {
    id: "2026-11-17-dumbbell-shoulder-press-set-3",
    date: "2026-11-17",
    build: 781,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "a54d93ef",
    candidates: [
      { source: "body_3d", scaleX1000: 3.02424 },
      { source: "depth", scaleX1000: 4.31288 },
      { source: "height", scaleX1000: 2.96266 },
      { source: "shoulder_width", scaleX1000: 3.88866 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.08, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.071391219161906,
    reportedRomCm: 51.1,
    sensorRomCm: 51.16,
    liveErrorPct: -1.12,
    notes:
      "30lb x 8, set 3; the OVR counted 11 and its first 3 are warm-up reps (Scott), so reps 4-11: 20.14in = 51.16cm, mean 0.94, peak 1.40. " +
      "Forge counted 8 of 8; range 51.1cm (-0.1% as filmed), mean 1.00, peak 1.54. Round twenty-one.",
  },
  {
    id: "2026-11-23-back-squat",
    date: "2026-11-23",
    build: 827,
    exercise: "Back Squat",
    filmedOnCommit: "5cf37430",
    candidates: [
      { source: "body_3d", scaleX1000: 3.640809568597649 },
      { source: "depth", scaleX1000: 4.142264960113565 },
      { source: "height", scaleX1000: 3.03834657376426 },
      { source: "shoulder_width", scaleX1000: 4.070256220310393 },
    ],
    // The shoulder ruler at the grip floor on the phone.
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.13, shoulder_width: 0.37547659278746637 },
    shoulderGripFloorFraction: 0.37547659278746637,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.3500448357602496,
    reportedRomCm: 75.2,
    sensorRomCm: 79.502,
    liveErrorPct: -3.86,
    notes:
      "135x5 beside the OVR on build 827, 5 of 5. Range 75.2cm against the sensor's 31.3in " +
      "(79.50cm): -5.4%; mean 0.65 against 0.75 (rep 5 read 0.43 over a 1.77s window: the bar " +
      "stood a second at lockout, fixed in round twenty-five's stand rule, 0.74 on replay); peak " +
      "1.06 against 1.12. The height ruler (3.038e-3) was the lowest voter at 64.8% of the blend.",
  },
  {
    id: "2026-11-23-romanian-deadlift",
    date: "2026-11-23",
    build: 827,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "5cf37430",
    candidates: [
      { source: "body_3d", scaleX1000: 3.987402376679522 },
      { source: "depth", scaleX1000: 5.049542662105233 },
      { source: "shoulder_width", scaleX1000: 4.701168660411574 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 4.03990798418155, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.291634600609054,
    reportedRomCm: 65.1,
    sensorRomCm: 60.452,
    liveErrorPct: 3.66,
    notes:
      "135x8 beside the OVR (labelled Deadlift) on build 827, 8 of 8. Range 65.1cm against " +
      "23.8in (60.45cm): +7.7%; mean 0.97 against 0.85; peak 1.59 against 1.44. The torso bone " +
      "(3.987e-3) reads the sensor's scale almost exactly; the shoulder ruler (4.701e-3, +18%) " +
      "carried 33.8% and pulled it high. Body memory read 4.040e-3 (+1.3%).",
  },
  {
    id: "2026-11-23-back-squat-set-2",
    date: "2026-11-23",
    build: 833,
    exercise: "Back Squat",
    filmedOnCommit: "a7d1dcaa",
    candidates: [
      { source: "body_3d", scaleX1000: 4.251 },
      { source: "depth", scaleX1000: 4.499 },
      { source: "height", scaleX1000: 3.572 },
      { source: "shoulder_width", scaleX1000: 4.859 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.14, shoulder_width: 0.392 },
    shoulderGripFloorFraction: 0.392,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.915955520369844,
    reportedRomCm: 71.5,
    sensorRomCm: 75.184,
    liveErrorPct: -3.24,
    notes:
      "Set 2, 135x5 beside the OVR on build 833 (round twenty-five's fixes in), filmed from behind, " +
      "5 of 5. Range 71.5cm against 29.6in (75.18cm): -4.9%, every rep about 4.5% short; mean 0.78 " +
      "against 0.77 (+1.3%, the stand fix working); peak 1.09 against 1.12. The height ruler " +
      "(3.572e-3) was the lowest voter at 61.8%. A plate was found (569 boxes, 0.69 confidence) " +
      "but boxed at 0.52 of a plate's size (7.6e-3) and stepped out at 0% weight, so it is not " +
      "listed as a voter here.",
  },
  {
    id: "2026-11-23-back-squat-set-3",
    date: "2026-11-23",
    build: 833,
    exercise: "Back Squat",
    filmedOnCommit: "a7d1dcaa",
    candidates: [
      { source: "body_3d", scaleX1000: 4.01474 },
      { source: "depth", scaleX1000: 3.88833 },
      { source: "height", scaleX1000: 3.58317 },
      { source: "shoulder_width", scaleX1000: 4.60349 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.14, shoulder_width: 0.39435420423707535 },
    shoulderGripFloorFraction: 0.39435420423707535,
    heightRulerVotedAsFilmed: true,
    shippedScaleX1000: 3.7742803481688876,
    reportedRomCm: 73.1,
    sensorRomCm: 76.708,
    liveErrorPct: -2.57,
    notes:
      "Set 3 (round twenty-five's third), 135x5 beside the OVR on build 833, filmed from behind, 5 " +
      "of 5. Range 73.1cm against 30.2in (76.71cm): -4.7%; mean 0.83 against 0.83 (0.0%); peak " +
      "1.18 against 1.22 (-3.3%). The height ruler (3.583e-3) again the lowest voter. A plate was " +
      "boxed at 0.52 of a plate's size and refused (size_vs_grip, aspect_ratio). Body memory read " +
      "3.667e-3 (-7.4%).",
  },
  {
    id: "2026-11-23-romanian-deadlift-set-2",
    date: "2026-11-23",
    build: 833,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a7d1dcaa",
    candidates: [
      { source: "body_3d", scaleX1000: 3.916 },
      { source: "depth", scaleX1000: 4.847 },
      { source: "shoulder_width", scaleX1000: 4.574 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.16, depth: 0.6, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.718060455552076, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.1200171797347975,
    reportedRomCm: 72.5,
    sensorRomCm: 64.008,
    liveErrorPct: 7.95,
    notes:
      "Set 2, 135x8 on build 833, filmed from behind, someone walked behind twice on purpose: reps " +
      "4 and 7 read 119 and 88cm through the half-second gaps and were left out of the set's " +
      "numbers (outlier, sample-starved). The other six read about 13% long: every ruler high " +
      "(3D torso +7%, shoulder +25%); the remembered bones read +2.2%. Round twenty-five's " +
      "second step lets them vote on the RDL.",
  },
  {
    id: "2026-11-23-romanian-deadlift-set-3",
    date: "2026-11-23",
    build: 833,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a7d1dcaa",
    candidates: [
      { source: "body_3d", scaleX1000: 3.88531 },
      { source: "depth", scaleX1000: 4.98474 },
      { source: "shoulder_width", scaleX1000: 4.56965 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.16, depth: 0.6, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 4.301121693852703, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.102615521281547,
    reportedRomCm: 67.2,
    sensorRomCm: 62.23,
    liveErrorPct: 10.66,
    notes:
      "Set 3, 135x8 on build 833, filmed from behind. OVR 24.5in (25.9, 24.1, 23.8, 23.6, 24.3, " +
      "24.7, 24.9, 24.9), mean 0.89, peak 1.56. Every ruler read high again (3D torso +2.2%, " +
      "shoulder +20%); this time the remembered bones read +13%, the first RDL set where they sat " +
      "further from the sensor than the blend. The body-model vote was not on the phone yet (it " +
      "reached it in build 834, after this set). The set's clip uploaded and never reached the row: the " +
      "save that carried its url waited behind a save queue that only advanced on a mutate() " +
      "callback, which TanStack skips once the workout screen has unmounted.",
  },
  {
    id: "2026-11-23-back-squat-set-4",
    date: "2026-11-23",
    build: 834,
    exercise: "Back Squat",
    filmedOnCommit: "0df0c5e8",
    candidates: [
      { source: "body_3d", scaleX1000: 3.74727 },
      { source: "depth", scaleX1000: 4.34065 },
      { source: "height", scaleX1000: 3.26351 },
      { source: "shoulder_width", scaleX1000: 4.12739 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.2, height: 0.15, shoulder_width: 0.3880144164815129 },
    shoulderGripFloorFraction: 0.3880144164815129,
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 3.4295406917020446, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.59177680906438,
    reportedRomCm: 78.8,
    sensorRomCm: 76.2,
    liveErrorPct: 2.55,
    notes:
      "Set 4, 135x5 on build 834, filmed from behind, 5 of 5. Range 78.8cm against 30.0in " +
      "(76.2cm): +3.4%; mean 0.85 against 0.85 (0.0%); peak 1.22 against 1.21 (+0.8%). The first " +
      "squat of the day to read HIGH: set 3 read -4.7% at the height ruler's 0.14, set 4 +3.4% at " +
      "0.15, with the height ruler (3.264e-3) the lowest voter both times.",
  },
  {
    id: "2026-11-23-romanian-deadlift-set-4",
    date: "2026-11-23",
    build: 834,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "0df0c5e8",
    candidates: [
      { source: "body_3d", scaleX1000: 3.88176 },
      { source: "depth", scaleX1000: 4.99664 },
      { source: "shoulder_width", scaleX1000: 4.56251 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.16, depth: 0.6, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 4.374741917029833, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    shippedScaleX1000: 4.306018009588907,
    reportedRomCm: 69.4,
    sensorRomCm: 64.008,
    liveErrorPct: 6.72,
    notes:
      "Set 4, 135x8 on build 834, 8 of 8; the first take on which the remembered bones voted. " +
      "OVR 25.2in (64.01cm), mean 0.95, peak 1.61; Forge 69.4cm (+8.4%), 1.01 (+6.3%), 1.62 " +
      "(+0.6%). 3D torso -0.6% of the scale the sensor requires, shoulder +14.9%, bones +10.2% at " +
      "0.08 with only 2 limbs voting; the bones carried most of the weight.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-right",
    date: "2026-11-24",
    build: 834,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "0df0c5e8",
    candidates: [
      { source: "body_3d", scaleX1000: 2.22711 },
      { source: "depth", scaleX1000: 1.67701 },
      { source: "shoulder_width", scaleX1000: 4.54531 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.24 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 2.75106, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.1404282235239665,
    reportedRomCm: 46.2,
    sensorRomCm: 45.65,
    liveErrorPct: -0.3,
    notes:
      "70lb x 8 a side, right arm first (OVR reps 1-8 right, 9-16 left). Forge counted 8 of 8 and left pull 1 out of the set's numbers, " +
      "so the truth is OVR reps 2-8: 17.97in = 45.65cm, mean 0.95, peak 1.56. Range 46.2cm (+1.2% as filmed), mean 1.07, peak 1.86. " +
      "Read from the file (the live path's working wrist was unseen 0.60s). Filmed in a jacket on purpose, to hide the wrists. Round twenty-six.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-left",
    date: "2026-11-24",
    build: 834,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "0df0c5e8",
    candidates: [
      { source: "body_3d", scaleX1000: 1.62915 },
      { source: "depth", scaleX1000: 1.26569 },
      { source: "shoulder_width", scaleX1000: 4.07037 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.24 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 2.42104, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 2.605681446320728,
    reportedRomCm: 45.2,
    sensorRomCm: 41.08,
    liveErrorPct: 7.6,
    notes:
      "Left arm, OVR reps 9-16. Forge found 7 of 8 and the set's numbers use reps 2 and 4-7 (1 and 3 sample-starved), so the truth is OVR " +
      "reps 10-16: 16.17in = 41.08cm, mean 0.89, peak 1.40. Range 45.2cm (+10.0% as filmed), mean 1.29, peak 2.18. Live path, and the " +
      "torso-stillness check dropped 126 of 259 hand points because the working shoulder was in its anchor (fixed the same day), so the " +
      "trace this row's range comes from is the damaged one. Round twenty-six.",
  },
  {
    id: "2026-11-24-bench-press",
    date: "2026-11-24",
    build: 834,
    exercise: "Bench Press",
    filmedOnCommit: "0df0c5e8",
    candidates: [
      { source: "plate", scaleX1000: 5.76398 },
      { source: "body_3d", scaleX1000: 2.97954 },
      { source: "depth", scaleX1000: 3.20854 },
      { source: "shoulder_width", scaleX1000: 4.64973 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, body_3d: 0.35, depth: 0.1, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.89,
    plateRodeWithHands: false,
    shippedScaleX1000: 4.693553518019948,
    reportedRomCm: 35.4,
    sensorRomCm: 36.07,
    liveErrorPct: 3.05,
    notes:
      "135lb x 8, the OVR's 8 reps: 14.2in = 36.07cm, mean 0.74, peak 1.07. Forge found 7 of 8; range 35.4cm (-1.9% as filmed), mean 0.55, " +
      "peak 1.29. Wrists under the visibility floor on 229 of 409 frames (a jacket, on purpose) and 29 dropouts losing 7.2s, so the reps " +
      "are ragged (two read 2.2-2.6 m/s, one 0.09) and the velocities are a trace fault, not a scale one. The plate was boxed at 0.60 of " +
      "its size and still joined the vote. Round twenty-six.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-right-set-2",
    date: "2026-11-24",
    build: 836,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "7e3ccfe3",
    candidates: [
      { source: "body_3d", scaleX1000: 3.7113 },
      { source: "depth", scaleX1000: 3.4199 },
      { source: "shoulder_width", scaleX1000: 8.8987 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.314 },
    shoulderSpanSpreadFraction: 0.314,
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.2729072897843665, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 5.186935818579672,
    reportedRomCm: 43.8,
    sensorRomCm: 44.04,
    liveErrorPct: -1.14,
    notes:
      "Set 2 at 0.5x (the first row filmed on the ultra-wide), 70lb x 8 a side. OVR 17 reps, rep 9 the set-up; Forge counted all 8 right " +
      "pulls, so the truth is OVR reps 1-8: 17.34in = 44.04cm, mean 0.88, peak 1.39. Range 43.8cm (-0.5% as filmed), mean 0.90, peak 1.66. " +
      "Live path, no dropouts. Round twenty-seven.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-left-set-2",
    date: "2026-11-24",
    build: 836,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "7e3ccfe3",
    candidates: [
      { source: "body_3d", scaleX1000: 2.8218 },
      { source: "depth", scaleX1000: 0.7654 },
      { source: "shoulder_width", scaleX1000: 8.8185 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.6, shoulder_width: 0.275 },
    shoulderSpanSpreadFraction: 0.275,
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.4220608657801175, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.670561714250618,
    reportedRomCm: 44.5,
    sensorRomCm: 42.67,
    liveErrorPct: 5.95,
    notes:
      "Left arm, OVR reps 10-17 (rep 9 the set-up): 16.8in = 42.67cm, mean 0.84, peak 1.37. Forge 8 of 8 from the file: range 44.5cm " +
      "(+4.3% as filmed), mean 0.97, peak 1.65. One 1.03s gap. At 0.5x. Round twenty-seven.",
  },
  {
    id: "2026-11-24-dumbbell-shoulder-press-set-2",
    date: "2026-11-24",
    build: 836,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "7e3ccfe3",
    candidates: [
      { source: "body_3d", scaleX1000: 3.781 },
      { source: "depth", scaleX1000: 7.1056 },
      { source: "height", scaleX1000: 3.7787 },
      { source: "shoulder_width", scaleX1000: 5.2107 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.065, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    shoulderSpanSpreadFraction: 0.058,
    rejectedAsFilmed: [{ source: "depth", yardstick: "height" }],
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 3.5014857699105974, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.816830671288561,
    reportedRomCm: 54.6,
    sensorRomCm: 53.45,
    liveErrorPct: 1.56,
    notes:
      "Set 2, 30lb dumbbells x 8 at 0.5x. OVR 10 reps, the first 2 the set-up; the truth is OVR reps 3-10: 21.04in = 53.45cm, mean 1.01, " +
      "peak 1.53. Forge 8 of 8 live: range 54.6cm (+2.2% as filmed), mean 1.06, peak 1.60. The depth ruler read +90% (Vision's 3D pose " +
      "had no camera intrinsics at 0.5x) and carried no weight. Round twenty-seven.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-right-set-3",
    date: "2026-11-24",
    build: 838,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "ac6c9495",
    candidates: [
      { source: "body_3d", scaleX1000: 3.4337 },
      { source: "depth", scaleX1000: 2.7516 },
      { source: "shoulder_width", scaleX1000: 6.9455 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.55, shoulder_width: 0.25 },
    shoulderSpanSpreadFraction: 0.206,
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.7429132708380847, uncertaintyFraction: 0.187798507697189 },
    shippedScaleX1000: 4.750736755916418,
    reportedRomCm: 51.4,
    sensorRomCm: 52.2,
    liveErrorPct: -1.52,
    notes:
      "Set 3 at 0.5x on build 838 (the lens fix in), 70lb x 8 a side, right first. OVR 16 reps, no set-up rep this set, so the right " +
      "arm is OVR reps 1-8: 20.55in = 52.20cm, mean 1.02, peak 1.65. Range 51.4cm (-1.5% as filmed), mean 1.03, peak 1.86, 8 of 8, " +
      "live path, no dropouts. Round twenty-eight.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-left-set-3",
    date: "2026-11-24",
    build: 838,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "ac6c9495",
    candidates: [
      { source: "body_3d", scaleX1000: 2.4409 },
      { source: "depth", scaleX1000: 0.8255 },
      { source: "shoulder_width", scaleX1000: 4.2282 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.55, shoulder_width: 0.25 },
    shoulderSpanSpreadFraction: 0.22,
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 2.880684776636356, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 2.961372511143171,
    reportedRomCm: 40.7,
    sensorRomCm: 50.29,
    liveErrorPct: -16.49,
    notes:
      "Set 3, left arm: OVR reps 9-16, 19.80in = 50.29cm, mean 0.99, peak 1.61. Range 40.7cm (-19.1% as filmed), mean 0.95, peak 1.65, " +
      "8 of 8. The median wrist depth read 0.357m (0.331m on set 2): the depth ruler 0.83 against the bones' 2.44, and focus never " +
      "settled (20 of 20 samples adjusting). Round twenty-eight.",
  },
  {
    id: "2026-11-24-dumbbell-shoulder-press-set-3",
    date: "2026-11-24",
    build: 838,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "ac6c9495",
    candidates: [
      { source: "body_3d", scaleX1000: 3.6558 },
      { source: "depth", scaleX1000: 5.8223 },
      { source: "height", scaleX1000: 4.6959 },
      { source: "shoulder_width", scaleX1000: 4.5427 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.06, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    shoulderSpanSpreadFraction: 0.055,
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 2.6633916100756157, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.71340390851876,
    reportedRomCm: 60.1,
    sensorRomCm: 53.76,
    liveErrorPct: 11.79,
    notes:
      "Set 3 at 0.5x on build 838, 30lb x 10 with 2 set-up reps: OVR reps 3-10, 21.16in = 53.76cm, mean 1.01, peak 1.53. Range 60.1cm " +
      "(+11.8% as filmed), mean 1.16, peak 1.73, 7 of 8, file path, 8 dropouts. The depth ruler read 1.59x the bones after the lens fix " +
      "(1.88x before it). Round twenty-eight.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-right-set-4",
    date: "2026-11-24",
    build: 840,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "5df98b3f",
    candidates: [
      { source: "body_3d", scaleX1000: 3.3994 },
      { source: "depth", scaleX1000: 1.6787 },
      { source: "shoulder_width", scaleX1000: 6.9072 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.55, shoulder_width: 0.24 },
    shoulderSpanSpreadFraction: 0.212,
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.317438627680902, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.678328804628971,
    reportedRomCm: 53.7,
    sensorRomCm: 53.63,
    liveErrorPct: 0.06,
    notes:
      "Set 4 at 0.5x on build 840, 8 a side, right first. OVR 16 reps, no set-up rep: right arm reps 1-8, 21.11in = 53.63cm, mean 1.02, " +
      "peak 1.62. Range 53.7cm (+0.1% as filmed), mean 1.07, peak 2.04, 8 of 8, live path. Round twenty-nine.",
  },
  {
    id: "2026-11-24-single-arm-dumbbell-row-left-set-4",
    date: "2026-11-24",
    build: 840,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "5df98b3f",
    candidates: [
      { source: "body_3d", scaleX1000: 2.5614 },
      { source: "depth", scaleX1000: 2.014 },
      { source: "shoulder_width", scaleX1000: 6.0321 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.2, depth: 0.55, shoulder_width: 0.24 },
    shoulderSpanSpreadFraction: 0.2,
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 2.993999199893319, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.941974997348337,
    reportedRomCm: 50.9,
    sensorRomCm: 49.59,
    liveErrorPct: 0.69,
    notes:
      "Set 4, left arm: OVR reps 9-16, 19.53in = 49.59cm, mean 0.91, peak 1.56. Range 50.9cm (+2.6% as filmed), mean 1.23, peak 1.95, " +
      "8 of 8, file path. The wrist depth read 0.871m (0.357m on set 3), so the left side's impossible depth did not repeat. " +
      "Round twenty-nine.",
  },
  {
    id: "2026-11-24-dumbbell-shoulder-press-set-4",
    date: "2026-11-24",
    build: 840,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "5df98b3f",
    candidates: [
      { source: "body_3d", scaleX1000: 3.1805 },
      { source: "depth", scaleX1000: 5.6003 },
      { source: "height", scaleX1000: 4.4877 },
      { source: "shoulder_width", scaleX1000: 4.3722 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.055, depth: 0.6, height: 0.4, shoulder_width: 0.4 },
    shoulderSpanSpreadFraction: 0.064,
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 3.2672052487519674, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.2405300578468898,
    reportedRomCm: 65.6,
    sensorRomCm: 53.47,
    liveErrorPct: 23.06,
    notes:
      "Set 4 at 0.5x on build 840, 30lb x12 with 4 set-up reps: OVR reps 5-12, 21.05in = 53.47cm, mean 1.03, peak 1.57. Range 65.6cm " +
      "(+22.7% as filmed), mean 1.32, peak 1.96, 8 of 8, file path. Every ruler read above the scale the sensor needs. " +
      "Round twenty-nine.",
  },
  {
    id: "2026-11-24-bench-press-set-2",
    date: "2026-11-24",
    build: 836,
    exercise: "Bench Press",
    filmedOnCommit: "7e3ccfe3",
    candidates: [
      { source: "plate", scaleX1000: 8.3032 },
      { source: "body_3d", scaleX1000: 4.3751 },
      { source: "depth", scaleX1000: 8.8005 },
      { source: "shoulder_width", scaleX1000: 5.7623 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, body_3d: 0.35, depth: 0.105, shoulder_width: 0.2 },
    shoulderSpanSpreadFraction: 0.081,
    plateToGripRatio: 0.333,
    rejectedAsFilmed: [{ source: "depth", yardstick: "grip" }],
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.85,
    bodyModel: { scaleX1000: 6.624007103888733, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 7.921517075935067,
    reportedRomCm: 64,
    sensorRomCm: 36.58,
    liveErrorPct: 18.75,
    notes:
      "Set 2, 135lb x 8 at 0.5x. OVR 14.4in = 36.58cm, mean 0.73, peak 1.05. Forge found 6 of 8 from the file (18 dropouts, 6.8s lost, a " +
      "2.5s hole); range 64.0cm (+75% as filmed), mean 1.44, peak 2.15. The plate was boxed at 0.55 of its size (+83%) and the depth " +
      "ruler read +94% (Vision's 3D pose had no camera intrinsics at 0.5x), so the two agreed with each other and carried the scale. " +
      "The 3D torso read -3.4%. Round twenty-seven.",
  },
  {
    id: "2026-12-01-single-arm-dumbbell-row-right",
    date: "2026-12-01",
    build: 896,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "3e482379",
    candidates: [
      { source: "lidar", scaleX1000: 3.37424 },
      { source: "body_3d", scaleX1000: 3.70301 },
      { source: "depth", scaleX1000: 3.53086 },
      { source: "shoulder_width", scaleX1000: 8.35772 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.2838117763493264, body_3d: 0.2, depth: 0.55, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.7166456097218583, uncertaintyFraction: 0.1319465416516317 },
    shippedScaleX1000: 3.580201340526091,
    reportedRomCm: 32.0,
    sensorRomCm: 48.15,
    liveErrorPct: -18.87,
    notes:
      "THE FIRST LEDGER ROW WITH A LIDAR CANDIDATE. 70lb, OVR 19 reps with rep 1 and rep 10 set-ups (Scott): right arm reps 2-9, " +
      "18.95in = 48.15cm, mean 0.96, peak 1.58. Forge 32.0cm (-33.5% as filmed), mean 0.73, peak 1.22, 8 of 8, file path, 0.5x. " +
      "LiDAR led (feet at 2.03m, carried to the hands by the 3D pose at 0.80 of the feet's depth) and threw the shoulder ruler out " +
      "at 2.48x; the other rulers alone read +2.4%. The carry averaged both wrists, so the braced hand pulled it toward the bench: " +
      "fixed the same round (workingHand). This row cannot replay that fix -- the export holds no 3D joints -- so it keeps the " +
      "LiDAR reading the phone made. Round thirty-one.",
  },
  {
    id: "2026-12-01-single-arm-dumbbell-row-left",
    date: "2026-12-01",
    build: 896,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "3e482379",
    candidates: [
      { source: "lidar", scaleX1000: 2.34237 },
      { source: "body_3d", scaleX1000: 2.64935 },
      { source: "depth", scaleX1000: 1.60935 },
      { source: "shoulder_width", scaleX1000: 6.96936 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.20595821382736637, body_3d: 0.2, depth: 0.55, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.5648354870742227, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 2.423252146301169,
    reportedRomCm: 27.0,
    sensorRomCm: 44.79,
    liveErrorPct: -22.34,
    notes:
      "Left arm, OVR reps 11-19 (rep 10 the set-up): 17.63in = 44.79cm, mean 0.86, peak 1.39. Forge 27.0cm (-39.7% as filmed), " +
      "mean 0.56, peak 0.86, 8 of 8 (the OVR counted 9 pulls), file path. LiDAR led at 1.66m to the feet, carried at 0.68; the " +
      "other rulers alone read +5.6%. Same carry fault as the right side. Round thirty-one.",
  },
  {
    id: "2026-12-01-bench-press",
    date: "2026-12-01",
    build: 896,
    exercise: "Bench Press",
    filmedOnCommit: "3e482379",
    candidates: [
      { source: "plate", scaleX1000: 4.51411 },
      { source: "lidar", scaleX1000: 4.39882 },
      { source: "body_3d", scaleX1000: 4.89753 },
      { source: "depth", scaleX1000: 5.53329 },
      { source: "shoulder_width", scaleX1000: 6.2593 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.36895591087778007, body_3d: 0.3, depth: 0.105, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    plateMeanCoreMlConfidence: 0.86,
    plateToGripRatio: 0.67,
    bodyModel: { scaleX1000: 5.5990879401059766, uncertaintyFraction: 0.10609652564953219 },
    plateRodeWithHands: false,
    shippedScaleX1000: 4.868864675063161,
    reportedRomCm: 35.8,
    sensorRomCm: 38.61,
    liveErrorPct: -0.92,
    notes:
      "135x8, the OVR's 8 reps: 15.2in = 38.61cm, mean 0.74, peak 1.03. Forge 35.8cm (-7.3% as filmed), mean 0.87, peak 1.14, " +
      "8 of 8, file path, three people in view (the athlete chosen throughout). LiDAR led with the plate (boxed 1.19x its size) " +
      "and the collapsed 3D pair; without LiDAR the blend reads -4.4%. Wrists under the floor on 252 of 617 frames and 32 " +
      "dropouts losing 7.9s: the reps scatter 12.8-40.1cm, so the velocities are the trace. Round thirty-one.",
  },
  {
    id: "2026-12-01-single-arm-dumbbell-row-right-set-2",
    date: "2026-12-01",
    build: 899,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "1135f5bd",
    candidates: [
      { source: "lidar", scaleX1000: 3.0256 },
      { source: "body_3d", scaleX1000: 3.3996 },
      { source: "depth", scaleX1000: 2.42558 },
      { source: "shoulder_width", scaleX1000: 9.14748 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.6976068999872768, body_3d: 0.198, depth: 0.55, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    bodyModel: { scaleX1000: 3.63194462167898, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 3.2521904984034317,
    reportedRomCm: 39.4,
    sensorRomCm: 43.05,
    liveErrorPct: -1.85,
    notes:
      "Set 2, 70lb, the first take with LiDAR read at the working wrist (build 899). OVR 18 reps, rep 1 and rep 10 the set-ups " +
      "(Scott): right arm reps 2-9, 16.95in = 43.05cm, mean 0.88, peak 1.41. Forge 39.4cm (-8.5% as filmed), mean 0.87, peak 0.96, " +
      "8 of 8. LiDAR still read the hand at 0.76 of the feet's distance and stated itself at 0.70. The remembered bones read 3.632, " +
      "+2.2% of the scale the sensor needs, where the blend read -8.5%. Round thirty-two.",
  },
  {
    id: "2026-12-01-dumbbell-shoulder-press-set-1",
    date: "2026-12-01",
    build: 896,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "3e482379",
    candidates: [
      { source: "body_3d", scaleX1000: 4.29866 },
      { source: "depth", scaleX1000: 7.08483 },
      { source: "height", scaleX1000: 5.47799 },
      { source: "shoulder_width", scaleX1000: 6.16171 },
      { source: "lidar", scaleX1000: 3.5885091263347735 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.05, depth: 0.6, height: 0.4, shoulder_width: 0.4, lidar: 0.09447041584414326 },
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 4.76374359509778, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.359145066928978,
    reportedRomCm: 52.2,
    sensorRomCm: 57.4,
    liveErrorPct: -5.18,
    notes:
      "Set 1, 30lb dumbbells x 8 at 0.5x. Scott's screen shows the set's last nine OVR rows; the first visible (0.40, 15.8in) is the " +
      "second set-up rep (skip the first two), so the truth is the eight after it: 22.6in = 57.40cm, mean 0.91, peak 1.46. Forge 52.2cm " +
      "(-9.1% as filmed), mean 0.83, peak 1.26. Overwatch stepped LiDAR out (no ruler agreed with it). Round thirty-two.",
  },
  {
    id: "2026-12-01-dumbbell-shoulder-press-set-2",
    date: "2026-12-01",
    build: 899,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "1135f5bd",
    candidates: [
      { source: "body_3d", scaleX1000: 4.42464 },
      { source: "depth", scaleX1000: 6.96691 },
      { source: "height", scaleX1000: 5.50226 },
      { source: "shoulder_width", scaleX1000: 5.57165 },
      { source: "lidar", scaleX1000: 3.28216855176292 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.05, depth: 0.6, height: 0.4, shoulder_width: 0.4, lidar: 0.09703604537520373 },
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 5.437746280168919, uncertaintyFraction: 0.14348624670710086 },
    shippedScaleX1000: 4.47179764603897,
    reportedRomCm: 55.7,
    sensorRomCm: 55.18,
    liveErrorPct: 0.4,
    notes:
      "Set 2, 30lb dumbbells x 11 on the OVR, the first 3 the set-ups (Scott): reps 4-11, 21.73in = 55.18cm, mean 0.89, peak 1.35. " +
      "Forge 55.7cm (+0.9% as filmed), mean 0.92 (+2.9%), peak 1.38 (+2.1%), 8 of 8. Overwatch stepped LiDAR out again. Round thirty-two.",
  },
  {
    id: "2026-12-04-bench-press",
    date: "2026-12-04",
    build: null,
    exercise: "Bench Press",
    filmedOnCommit: "6bf37a58",
    candidates: [
      { source: "body_3d", scaleX1000: 4.80909 },
      { source: "depth", scaleX1000: 5.77839 },
      { source: "shoulder_width", scaleX1000: 6.70086 },
      { source: "lidar", scaleX1000: 3.06277306616735 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.3, depth: 0.1, shoulder_width: 0.2092573156051516, lidar: 0.1953021621465519 },
    heightRulerVotedAsFilmed: false,
    shoulderGripFloorFraction: 0.2092573156051516,
    shippedScaleX1000: 5.864304915368045,
    reportedRomCm: 37.8,
    sensorRomCm: 37.59,
    liveErrorPct: 0.6,
    notes:
      "Round thirty-three, 135x8 at 0.5x, filmed between build 901 and 907 (the camera code is 901's either way). OVR 8 reps: " +
      "14.8in = 37.59cm, mean 0.73, peak 1.01. Forge 37.8cm (+0.6%), mean 0.69, peak 1.16, but 5 of 8: a second person in view " +
      "split the lifter into two pieces after the take and 298 frames were blanked (fixed the same round). The range is the four " +
      "whole reps' median and is scored; the velocities are not. Overwatch stepped LiDAR out (no ruler agreed with it).",
  },
  {
    id: "2026-12-04-dumbbell-shoulder-press",
    date: "2026-12-04",
    build: null,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "6bf37a58",
    candidates: [
      { source: "body_3d", scaleX1000: 4.00431 },
      { source: "depth", scaleX1000: 4.89973 },
      { source: "height", scaleX1000: 4.35936 },
      { source: "shoulder_width", scaleX1000: 4.99419 },
      { source: "lidar", scaleX1000: 3.01283385321346 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.05, depth: 0.6, height: 0.4, shoulder_width: 0.4, lidar: 0.11118296181526861 },
    heightRulerVotedAsFilmed: true,
    bodyModel: { scaleX1000: 3.7509672021064275, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.0300951534343625,
    reportedRomCm: 59.7,
    sensorRomCm: 56.32,
    liveErrorPct: 6.02,
    notes:
      "Round thirty-three, 30lb dumbbells, OVR 10 reps with the first 2 set-ups (Scott): reps 3-10, 22.18in = 56.32cm, mean 0.871, " +
      "peak 1.40. Forge 59.7cm (+6.0%), mean 0.95 (+9.1%), peak 1.44 (+2.7%), 8 of 8, file path, no dropouts. Every ruler but " +
      "LiDAR read above the 3.802e-3 the sensor needs; the remembered bones read 3.751 (-1.3%). Overwatch stepped LiDAR out.",
  },
  {
    id: "2026-12-04-single-arm-dumbbell-row-right",
    date: "2026-12-04",
    build: null,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "6bf37a58",
    candidates: [
      { source: "lidar", scaleX1000: 2.42887 },
      { source: "body_3d", scaleX1000: 3.42266 },
      { source: "depth", scaleX1000: 2.40709 },
      { source: "shoulder_width", scaleX1000: 7.20861 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.247176507356299, body_3d: 0.198, depth: 0.6, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.211,
    bodyModel: { scaleX1000: 2.678018466249262, uncertaintyFraction: 0.10317054137015347 },
    shippedScaleX1000: 2.963384864263383,
    reportedRomCm: 29,
    sensorRomCm: 42.89,
    liveErrorPct: 30.58,
    notes:
      "Round thirty-three, 70lb, OVR 18 reps, the two at about 0.5 m/s (rep 1 and rep 10) the set-ups (Scott): right arm reps 2-9, " +
      "16.89in = 42.89cm, mean 0.881, peak 1.39. Forge 29.0cm (-32.4%), mean 0.59, peak 0.97, 8 of 8, the declared side traced. " +
      "LiDAR led (hands at 0.644 of the feet's distance by the 3D pose) with the collapsed 3D pair joining; without LiDAR 4.811e-3 " +
      "(+9.8%). The sensor needs 4.383e-3.",
  },
  {
    id: "2026-12-04-single-arm-dumbbell-row-left",
    date: "2026-12-04",
    build: null,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "6bf37a58",
    candidates: [
      { source: "lidar", scaleX1000: 1.81966 },
      { source: "body_3d", scaleX1000: 2.55105 },
      { source: "depth", scaleX1000: 1.49836 },
      { source: "shoulder_width", scaleX1000: 5.45927 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.3950262779435908, body_3d: 0.198, depth: 0.6, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.079,
    bodyModel: { scaleX1000: 2.5341199746193896, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 2.3003863217064165,
    reportedRomCm: 21.6,
    sensorRomCm: 43.62,
    liveErrorPct: -7.63,
    notes:
      "Round thirty-three, 70lb, left arm OVR reps 11-18: 17.18in = 43.62cm, mean 0.895, peak 1.44. Forge 21.6cm (-50.5%), mean 0.52, " +
      "peak 0.75, 8 of 8 (6 in the range), the declared side traced. LiDAR led (hands at 0.529 of the feet's distance) with the 3D pair " +
      "joining; without LiDAR 3.592e-3 (-22.7%). The sensor needs 4.645e-3.",
  },
  // THE FIVE LIDAR TAKES OF SQUAT AND RDL (added 2026-12-07). The three 11-30 takes were scored on
  // the status board at the time and never entered here, so LiDAR's learned version for these two
  // lifts had no takes to learn from (shared/lidar-learning.ts reads this file).
  {
    id: "2026-11-30-back-squat-set-2",
    date: "2026-11-30",
    build: 886,
    exercise: "Back Squat",
    filmedOnCommit: "5623b6c",
    candidates: [
      { source: "lidar", scaleX1000: 4.638731091181725 },
      { source: "body_3d", scaleX1000: 5.942358926551463 },
      { source: "depth", scaleX1000: 5.870886287960234 },
      { source: "height", scaleX1000: 4.908484094505952 },
      { source: "shoulder_width", scaleX1000: 6.764977279179363 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.07941817582328482, body_3d: 0.2, depth: 0.22, height: 0.16, shoulder_width: 0.4672424753098654 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.048,
    bodyModel: { scaleX1000: 4.446447622212813, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 4.828824416628033,
    reportedRomCm: 64.2,
    sensorRomCm: 74.37,
    liveErrorPct: 3.7,
    notes:
      "Round thirty set 2, 135x5, file path, 0.5x, the first squat with LiDAR. OVR 28.9, 29.0, 28.5, 30.3, 29.7in = 74.37cm. Forge " +
      "64.2cm (-13.7%). LiDAR led and read 17% low: it read the feet on the walk to the rack (1.95m) and carried them to the bar by " +
      "the 3D pose (x1.145). Both were fixed in build 888, so this row's LiDAR reading is the one the bug produced.",
  },
  {
    id: "2026-11-30-romanian-deadlift-set-2",
    date: "2026-11-30",
    build: 886,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "5623b6c",
    candidates: [
      { source: "lidar", scaleX1000: 4.908820384288 },
      { source: "body_3d", scaleX1000: 4.190119750599624 },
      { source: "depth", scaleX1000: 7.718400326589704 },
      { source: "shoulder_width", scaleX1000: 5.0211320283257655 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.07384594378516454, body_3d: 0.15, depth: 0.6, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.085,
    bodyModel: { scaleX1000: 5.265883179687284, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    shippedScaleX1000: 4.989699247352826,
    reportedRomCm: 60.8,
    sensorRomCm: 59.34,
    liveErrorPct: -1.48,
    notes:
      "Round thirty set 2, 135x8, 0.5x, the first RDL with LiDAR. OVR 24.7, 23.9, 24.2, 23.2, 22.8, 22.4, 22.6, 23.1in = 59.34cm. " +
      "Forge 60.8cm (+2.5%). LiDAR led at +0.6% of the scale the sensor requires (feet 2.13m, hands x1.106 by the 3D pose); the 3D " +
      "bone read -14% and the remembered bones +7.9%.",
  },
  {
    id: "2026-11-30-back-squat-set-4",
    date: "2026-11-30",
    build: 891,
    exercise: "Back Squat",
    filmedOnCommit: "4927b03",
    candidates: [
      { source: "lidar", scaleX1000: 4.406142995429606 },
      { source: "body_3d", scaleX1000: 4.882387229039252 },
      { source: "depth", scaleX1000: 6.331030585441166 },
      { source: "height", scaleX1000: 4.051849132460193 },
      { source: "shoulder_width", scaleX1000: 5.268034443984976 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06119927585108188, body_3d: 0.2, depth: 0.22, height: 0.17, shoulder_width: 0.2868256081063969 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.092,
    bodyModel: { scaleX1000: 4.456088249937492, uncertaintyFraction: 0.09082315464120674 },
    shippedScaleX1000: 4.480980169463435,
    reportedRomCm: 71.7,
    sensorRomCm: 77.3,
    liveErrorPct: -0.6,
    notes:
      "Round thirty set 4, 135x5, file path, 0.5x, two other people in view. OVR 30.4in = 77.3cm, mean 0.78, peak 1.142. Forge 71.7cm " +
      "(-7.2%), 0.74, 1.09. LiDAR led with the feet read where they dwell (2.27m) and the hands by geometry (x0.933): 8.7% under " +
      "the scale the sensor requires.",
  },
  {
    id: "2026-12-07-romanian-deadlift",
    date: "2026-12-07",
    build: 920,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "60aca8ce",
    candidates: [
      { source: "plate", scaleX1000: 6.873508353221957 },
      { source: "lidar", scaleX1000: 5.999776845686304 },
      { source: "body_3d", scaleX1000: 4.780683700576122 },
      { source: "shoulder_width", scaleX1000: 6.308690070050688 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.06741859540711599, body_3d: 0.14, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.109,
    plateMeanCoreMlConfidence: 0.86,
    plateToGripRatio: 0.516,
    plateRodeWithHands: false,
    shippedScaleX1000: 6.153371071944211,
    reportedRomCm: 72.5,
    sensorRomCm: 58.13,
    liveErrorPct: 8.41,
    notes:
      "Round thirty-four, 135x8, live path, 0.5x, in pants on purpose, 8 of 8. OVR 23.4, 22.1, 23.7, 22.4, 23.6, 23.1, 23.0, 21.8in = " +
      "58.13cm, mean 0.78, peak 1.31. Forge 72.5cm (+24.7%), 0.94, 1.69. LiDAR led 22% over the scale the sensor requires: its floor " +
      "scan put the lens at 1.786m on 7% floor (1.64-1.68m on 11-30, about 1.65m by the athlete's standing height) and the 3D pose " +
      "put the hands 8.9% beyond the feet. The plate (boxed at the right edge, 40% high) and the shoulder ruler (+28%) joined it. " +
      "The 3D bone read -2.7%. The depth ruler was refused by the grip yardstick. This row is the take as the bug produced it.",
  },
  {
    id: "2026-12-07-back-squat",
    date: "2026-12-07",
    build: 920,
    exercise: "Back Squat",
    filmedOnCommit: "60aca8ce",
    candidates: [
      { source: "lidar", scaleX1000: 5.151168414964597 },
      { source: "body_3d", scaleX1000: 6.12907850138928 },
      { source: "depth", scaleX1000: 6.7426169419818995 },
      { source: "height", scaleX1000: 5.433928955187177 },
      { source: "shoulder_width", scaleX1000: 6.95370976956637 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06061770136570899, body_3d: 0.2, depth: 0.22, height: 0.18, shoulder_width: 0.45009314722913873 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.068,
    bodyModel: { scaleX1000: 5.760653001148764, uncertaintyFraction: 0.08 },
    shippedScaleX1000: 5.297835514948122,
    reportedRomCm: 71.8,
    sensorRomCm: 76.5,
    liveErrorPct: 2.01,
    notes:
      "Round thirty-four, 135x5, file path, 0.5x, in pants on purpose, 5 of 5. OVR 29.0, 30.6, 30.5, 30.5, 30.0in = 76.5cm, mean 0.79, " +
      "peak 1.19. Forge 71.8cm (-6.1%), 0.73, 1.20. LiDAR led 8.7% under the scale the sensor requires, the same as on 11-30 set 4 " +
      "(8.7%): feet where they dwell (2.72m), hands by geometry (x0.912). The plate was boxed 0.86 of its size and refused against " +
      "the grip.",
  },
  // ROUND THIRTY-SIX, 2026-12-08, SET 2 OF BENCH AND PRESS AND SETS 3-4 OF THE ROW, ON BUILD 929.
  // The first rows that carry how LiDAR was read (`lidarReadAt`) and, where a learned LiDAR
  // version was applied on the phone, which one (`lidarVersionAsFilmed`); the LiDAR candidate is
  // the reading BEFORE the version, so the live replay applies today's version for that kind.
  {
    id: "2026-12-08-bench-press-set-2",
    date: "2026-12-08",
    build: 929,
    exercise: "Bench Press",
    filmedOnCommit: "3e5f248f",
    candidates: [
      { source: "plate", scaleX1000: 4.523429884206287 },
      { source: "lidar", scaleX1000: 3.878950587197048 },
      { source: "body_3d", scaleX1000: 4.306240223070847 },
      { source: "depth", scaleX1000: 4.444207737479152 },
      { source: "shoulder_width", scaleX1000: 5.314113374578705 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.16913067073904653, body_3d: 0.29, depth: 0.1, shoulder_width: 0.205 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.205,
    plateToGripRatio: 0.615,
    plateMeanCoreMlConfidence: 0.82,
    lidarReadAt: "pose_depth",
    plateRodeWithHands: false,
    shippedScaleX1000: 4.479707111884489,
    reportedRomCm: 32.7,
    sensorRomCm: 36.58,
    liveErrorPct: -5.33,
    notes:
      "Round thirty-six, 135x8, set 2, build 929, 8 of 8. OVR 14.4in = 36.58cm, mean 0.73, peak 1.06. Forge 32.7cm (-10.6%), mean " +
      "0.90 (+23%), peak 1.27 (+20%). The object lock held 733 of 1002 frames (0 on every earlier bench) and the plate was boxed " +
      "0.98 of its size; LiDAR led and every ruler joined it. The trace is the fault: 202 wrist frames under the visibility floor, " +
      "98 points redrawn by the spike repair, four presses read 0.23-0.30s against the sensor's 0.5s. The plate never placed the bar: " +
      "its offset from the hands wandered 0.898 grips, more than the press itself. The range is scored; the velocities are the trace's.",
  },
  {
    id: "2026-12-08-dumbbell-shoulder-press-set-2",
    date: "2026-12-08",
    build: 929,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "3e5f248f",
    candidates: [
      { source: "lidar", scaleX1000: 2.2950719792875725 },
      { source: "body_3d", scaleX1000: 3.4402004561991295 },
      { source: "height", scaleX1000: 4.1800588859383145 },
      { source: "shoulder_width", scaleX1000: 4.655953955303296 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.0933894573156013, body_3d: 0.045, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    rejectedAsFilmed: [{ source: "depth", yardstick: "height", impliedHeightIn: 139.1 }],
    bodyModel: { scaleX1000: 3.4091500394352885, uncertaintyFraction: 0.08 },
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 3.377894393533609,
    reportedRomCm: 59.1,
    sensorRomCm: 53.37,
    liveErrorPct: 8.14,
    notes:
      "Round thirty-six, 30lb dumbbells, set 2, build 929. OVR 13 reps: the first 3 and the last are not the set (Scott), reps 4-12, " +
      "21.01in = 53.37cm, mean 0.962, peak 1.428. Nine working reps were done and 8 logged, so Forge kept 8: 59.1cm (+10.7%), mean " +
      "1.10 (+14%), peak 1.70 (+19%). LiDAR with its learned version read 3.066e-3 against the 3.050e-3 the sensor requires (+0.5%); " +
      "the 3D bone at 0.045 read 3.440e-3 (+12.8%) and carried 80% of the blend. The first take a learned LiDAR version was applied on.",
  },
  {
    id: "2026-12-08-single-arm-dumbbell-row-right-set-4",
    date: "2026-12-08",
    build: 929,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "3e5f248f",
    candidates: [
      { source: "lidar", scaleX1000: 3.433741414168391 },
      { source: "shoulder_width", scaleX1000: 4.39096872325801 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.127,
    bodyModel: { scaleX1000: 2.2728702174573253, uncertaintyFraction: 0.14773319948216196 },
    lidarReadAt: "feet",
    shippedUnderDefect:
      "LiDAR's learned row version, learned from readings carried to the hand by the 3D pose, was applied to a reading taken at the feet (x1.72)",
    shippedScaleX1000: 5.123498243437492,
    reportedRomCm: 94.4,
    sensorRomCm: 48.99,
    liveErrorPct: 31.1,
    notes:
      "Round thirty-six, 70lb, build 929, right arm = OVR reps 2-9 (the two reps near 0.4 m/s are set-ups, Scott): 19.29in = 48.99cm, " +
      "mean 0.97, peak 1.535. Forge 94.4cm (+93%), mean 2.06, peak 2.73, 7 of 8 (pull 1 was glued to the pickup and deleted as " +
      "overlong; fixed the same round). Four people in view, no 3D frames of the lifter, so the pose gave no carry and LiDAR stayed at " +
      "the feet (3.434e-3, +29% on the 2.659e-3 the sensor requires); the row's learned version then multiplied it to 5.893e-3. The " +
      "one row take with no motion-tracker point (1 frame of 289): its trace moved 1.04 of the raw wrist's travel, where every row " +
      "take with the motion point moved 0.76-0.85. Replayed at the sensor's scale: 49.1cm, mean 1.07, peak 1.86.",
  },
  {
    id: "2026-12-08-single-arm-dumbbell-row-left-set-3",
    date: "2026-12-08",
    build: 929,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "3e5f248f",
    candidates: [
      { source: "lidar", scaleX1000: 3.062813765491558 },
      { source: "body_3d", scaleX1000: 2.5302430306461305 },
      { source: "depth", scaleX1000: 1.2833170105623988 },
      { source: "shoulder_width", scaleX1000: 5.060001154801451 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.135,
    bodyModel: { scaleX1000: 2.3117541586168953, uncertaintyFraction: 0.26158891686548963 },
    lidarReadAt: "feet",
    shippedUnderDefect:
      "LiDAR's learned row version, learned from readings carried to the hand by the 3D pose, was applied to a reading taken at the feet (x1.72)",
    shippedScaleX1000: 5.155719655051486,
    reportedRomCm: 51.9,
    sensorRomCm: 46.83,
    liveErrorPct: -12.18,
    notes:
      "Round thirty-six, 70lb, build 929, left arm = OVR reps 11-18: 18.44in = 46.83cm, mean 0.915, peak 1.471. Forge 51.9cm (+10.8%), " +
      "mean 1.21, peak 1.93, 8 of 8. TWO ERRORS CANCELLING: the scale shipped about 1.6x too big (same defect as the right arm), and " +
      "the trace moved only 0.76 of the working wrist's own travel (111 pixels a rep against the wrist's 146), because the hand point " +
      "was an average of the wrist and the motion tracker's point 85 pixels away, and 28 fast frames were then refused at the inflated " +
      "scale. By the wrist's own travel the sensor requires about 3.2e-3, which LiDAR at the feet read within 5% (3.063e-3). So " +
      "sensorScaleX1000 on THIS row (4.652e-3) is the clipped trace's and overstates what a wrist-placed trace needs by about a third.",
  },
  // ROUND THIRTY-SEVEN, 2026-12-11: BENCH, DUMBBELL PRESS, AND THE ROW RIGHT THEN LEFT, ALL AT 0.5x.
  // The first rows where the athlete's one skeleton voted in the blend (candidate `body_model`, at
  // the uncertainty it stated on the take), and the first two row takes filmed on the wrist-placed
  // point with LiDAR read at the feet. The build was not read off the run list (931 or later).
  {
    id: "2026-12-11-single-arm-dumbbell-row-right-set-2",
    date: "2026-12-11",
    build: null,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e9088416",
    candidates: [
      { source: "lidar", scaleX1000: 4.047375540992129 },
      { source: "body_3d", scaleX1000: 3.409857650134062 },
      { source: "depth", scaleX1000: 3.771333413022112 },
      { source: "body_model", scaleX1000: 3.7097483324523 },
      { source: "shoulder_width", scaleX1000: 6.347851170065082 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, body_model: 0.174110870962728, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.158,
    lidarReadAt: "feet",
    workingHandScaleRatio: 0.8874,
    shippedScaleX1000: 3.968119438143816,
    reportedRomCm: 51.1,
    sensorRomCm: 45.7,
    liveErrorPct: -0.37,
    notes:
      "Round thirty-seven, 70lb, right arm filmed first = OVR reps 2-9 (the two reps near 0.5 m/s are set-ups, Scott): 17.99in = " +
      "45.70cm, mean 0.9275, peak 1.445. THE PHONE SAVED 2 REPS OF 272.7cm: from 3.7s to 6.2s, before the first pull, the working " +
      "wrist (seen at about 0.3) read 4.4m away along the lift and came back; 2.4s is past the 1.5s the excursion repair allowed, " +
      "so it stayed, became one 538cm rep, and the eight pulls fell under the relative gate. With the repair's body-length rule " +
      "the stored trace reads 8 of 8 at 51.1cm (+11.8%), mean 1.04, peak 1.57 at the shipped scale; reportedRomCm is that replay. " +
      "LiDAR at the feet led (4.047e-3, +14% on the 3.549e-3 the sensor requires). The working arm was the near one (ratio 0.8874): " +
      "at the hand the take reads -0.8%. No body witness trace was stored for this take.",
  },
  {
    id: "2026-12-11-single-arm-dumbbell-row-left-set-1",
    date: "2026-12-11",
    build: null,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e9088416",
    candidates: [
      { source: "lidar", scaleX1000: 4.059893123953125 },
      { source: "body_3d", scaleX1000: 3.314337557272432 },
      { source: "depth", scaleX1000: 2.1804827765051207 },
      { source: "body_model", scaleX1000: 3.3905142214755496 },
      { source: "shoulder_width", scaleX1000: 6.297296137518068 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, body_model: 0.0984980076438089, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.141,
    lidarReadAt: "feet",
    workingHandScaleRatio: 0.8877,
    shippedScaleX1000: 3.836038608839575,
    reportedRomCm: 45.4,
    sensorRomCm: 41.53,
    liveErrorPct: 0.42,
    notes:
      "Round thirty-seven, 70lb, left arm = OVR reps 11-18: 16.35in = 41.53cm, mean 0.8375, peak 1.3275. Forge 45.4cm (+9.3%), " +
      "mean 0.94 (+12%), peak 1.70 (+28%), 8 of 8, live path. LiDAR at the feet led (4.060e-3, +15.7% on the 3.509e-3 the sensor " +
      "requires); the skeleton (3.391e-3) and the 3D bone (3.314e-3) read -3.4% and -5.6%. The working arm was the near one " +
      "(ratio 0.8877): at the hand the take reads -3.0%. The last rep is 70cm over 0.77s (the set-down), in the set as filmed.",
  },
  {
    id: "2026-12-11-dumbbell-shoulder-press-set-1",
    date: "2026-12-11",
    build: null,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "e9088416",
    candidates: [
      { source: "lidar", scaleX1000: 3.1628375155917173 },
      { source: "body_3d", scaleX1000: 3.8751344280643237 },
      { source: "depth", scaleX1000: 6.40964820410625 },
      { source: "body_model", scaleX1000: 3.82870172087475 },
      { source: "height", scaleX1000: 5.0106931589549335 },
      { source: "shoulder_width", scaleX1000: 5.857928944259867 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.08243766674214582, body_3d: 0.06, depth: 0.6, body_model: 0.11459116803698928, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 4.016908315956324,
    reportedRomCm: 48.7,
    sensorRomCm: 53.57,
    liveErrorPct: -7.83,
    notes:
      "Round thirty-seven, 30lb dumbbells, set 1. OVR 11 reps, the first 3 are set-ups (Scott): reps 4-11, 21.09in = 53.57cm, mean " +
      "0.9025, peak 1.4275. Forge 48.7cm (-9.1%), mean 0.86 (-4.7%), peak 1.34 (-6.1%), 8 of 8; Forge's first rep (59.4cm at 0.60 " +
      "over 1.0s) reads like a set-up rep, so one working press may be missing. LiDAR with its learned version read 4.225e-3 " +
      "(-4.4% on the 4.419e-3 the sensor requires) and was the closest ruler; the 3D bone at 0.06 (3.875e-3, -12.3%) carried 54% " +
      "and the skeleton (3.829e-3, -13.4%) 15%.",
  },
  {
    id: "2026-12-11-bench-press-set-1",
    date: "2026-12-11",
    build: null,
    exercise: "Bench Press",
    filmedOnCommit: "e9088416",
    candidates: [
      { source: "plate", scaleX1000: 4.788029925187033 },
      { source: "lidar", scaleX1000: 4.971737903948323 },
      { source: "body_3d", scaleX1000: 4.117055320300686 },
      { source: "depth", scaleX1000: 7.006217192800121 },
      { source: "body_model", scaleX1000: 2.88265848035751 },
      { source: "shoulder_width", scaleX1000: 6.06719592633154 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.3010683145183633, body_3d: 0.29, depth: 0.11, body_model: 0.08, shoulder_width: 0.266 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.266,
    plateToGripRatio: 0.59,
    plateMeanCoreMlConfidence: 0.89,
    lidarReadAt: "pose_depth",
    plateRodeWithHands: false,
    shippedScaleX1000: 5.453953751246971,
    reportedRomCm: 36.9,
    sensorRomCm: 37.59,
    liveErrorPct: 2.97,
    notes:
      "Round thirty-seven, 135x8, set 1, 8 of 8, three people in view (the lifter kept). OVR 14.8in = 37.59cm, mean 0.69, peak " +
      "0.99. Forge 36.9cm (-1.8%), mean 0.84 (+22%), peak 1.29 (+30%). The range landed by rulers cancelling: plate -13.8% (boxed " +
      "1.32 of its expected size, lock held 580 of 787), LiDAR -10.5% at 0.30, the 3D pair +18%, shoulder +9%; the skeleton read " +
      "-48% on a lying athlete and joined nothing. The velocities are the trace: the wrists sit still at the chest for 0.1-0.3s " +
      "and then rise in 0.33-0.47s where the sensor's press takes 0.48-0.54s, and the last grinding rep (sensor 1.05s at 0.40) " +
      "reads 0.61s at 0.70. MediaPipe disagreed with Apple by 2.1 torso lengths (another person) and filled nothing.",
  },
  // ROUND THIRTY-EIGHT, 2026-12-14, SQUAT AND RDL ON BUILD 947 (the box jump has no ledger row:
  // a jump's scale is not replayed here). The RDL's range is the take's trace with the two hand
  // checks applied (simulated from the stored wrists and plate), at the scale the phone shipped;
  // as filmed it read 44.2cm because the right wrist was misread at the bottom of the pulls.
  {
    id: "2026-12-14-back-squat",
    date: "2026-12-14",
    build: 947,
    exercise: "Back Squat",
    filmedOnCommit: "a94d7c1",
    candidates: [
      { source: "lidar", scaleX1000: 3.7764038076826202 },
      { source: "body_3d", scaleX1000: 4.461355892102655 },
      { source: "depth", scaleX1000: 4.559821882574864 },
      { source: "body_model", scaleX1000: 3.971524489097029 },
      { source: "height", scaleX1000: 4.358597262655624 },
      { source: "shoulder_width", scaleX1000: 4.928335083874207 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06024762578648903, body_3d: 0.2, depth: 0.22, body_model: 0.10480289213697946, height: 0.18, shoulder_width: 0.36765373139687574 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.065,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    shippedScaleX1000: 4.155064859392136,
    reportedRomCm: 72.3,
    sensorRomCm: 74.78,
    liveErrorPct: -1.59,
    notes:
      "Round thirty-eight, 135x5, live path, 0.5x, 5 of 5. OVR 28.3, 29.5, 30.3, 28.9, 30.2in = 74.78cm, mean 0.73, peak 1.07. " +
      "Forge 72.3cm (-3.3%), mean 0.73 (0.0%), peak 1.25 (+17%). LiDAR led with its learned version (x1.096 on a reading at the " +
      "hands over the feet) and landed 2.9% under the scale the sensor requires; the skeleton read -7.5% and the other rulers " +
      "+1.5% to +14.8%. The plate was boxed at 0.45 of its size and refused. The peak is the trace: three reps peaked 20-25% " +
      "over the sensor's on spikes in the shoulder point (35 frames repaired).",
  },
  {
    id: "2026-12-14-romanian-deadlift",
    date: "2026-12-14",
    build: 947,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a94d7c1",
    candidates: [
      { source: "plate", scaleX1000: 5.213603185100839 },
      { source: "lidar", scaleX1000: 5.319394869713439 },
      { source: "body_3d", scaleX1000: 4.569682327951565 },
      { source: "depth", scaleX1000: 5.641970280670725 },
      { source: "body_model", scaleX1000: 4.53046335714878 },
      { source: "shoulder_width", scaleX1000: 5.461423878552282 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.0884458971057498, body_3d: 0.13, depth: 0.6, body_model: 0.08, shoulder_width: 0.28 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.137,
    plateToGripRatio: 0.598,
    plateMeanCoreMlConfidence: 0.86,
    lidarReadAt: "pose_depth",
    bodyModel: { scaleX1000: 5.189163194633424, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    shippedScaleX1000: 4.961128722806143,
    reportedRomCm: 51.9,
    sensorRomCm: 51.72,
    liveErrorPct: 2.08,
    notes:
      "Round thirty-eight, 135x8, live path, 0.5x, 8 of 8. OVR 21.5, 20.9, 19.7, 19.3, 19.8, 21.0, 21.7, 19.0in = 51.72cm, mean " +
      "0.70, peak 1.20. The phone saved 44.2cm (-14.5%), mean 0.49, peak 0.89: at the bottom of the pulls the right wrist was seen " +
      "at 0.14-0.3 and read 15-20cm up the arm (its shoulder-to-wrist length 42-50cm against the left arm's 62-68cm), and the bar " +
      "point is the middle of the two wrists. reportedRomCm here is the trace with the arm-length check and the riding plate " +
      "applied, simulated from the stored wrists and plate centres, at the shipped scale. The scale itself: LiDAR and the plate " +
      "agreed within 2% (5.32 and 5.21); the skeleton and the 3D bone read 14% under them and carried 43% of the blend.",
  },
  {
    id: "2026-12-14-back-squat-set-2",
    date: "2026-12-14",
    build: 951,
    exercise: "Back Squat",
    filmedOnCommit: "c7f05da",
    candidates: [
      { source: "lidar", scaleX1000: 3.96243980177728 },
      { source: "body_3d", scaleX1000: 4.43828 },
      { source: "depth", scaleX1000: 4.9321 },
      { source: "body_model", scaleX1000: 4.37485 },
      { source: "height", scaleX1000: 4.30744 },
      { source: "shoulder_width", scaleX1000: 5.32882 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.061294182602443195, body_3d: 0.2, depth: 0.22, body_model: 0.1793801305166417, height: 0.18, shoulder_width: 0.3706269333488521 },
    heightRulerVotedAsFilmed: true,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    plateToGripRatio: 0.436,
    shippedScaleX1000: 4.3852408189772926,
    reportedRomCm: 72.0,
    sensorRomCm: 75.54,
    liveErrorPct: -3.95,
    notes:
      "Round thirty-nine (the second round of 12-14), set 2, 135x5, live path, 0.5x, 5 of 5, on build 951, the first take with " +
      "round thirty-eight on the phone. OVR 28.4, 30.0, 29.9, 30.4, 30.0in = 75.54cm, mean 0.74, peak 1.082. Forge 72.0cm " +
      "(-4.7%), mean 0.74 (0.0%), peak 1.07 (-1.1%): the fitted-slope speed held on the phone, rep peaks 1.08/1.19/1.08/0.98/1.03 " +
      "against 1.09/1.18/1.05/1.09/1.00. LiDAR led with its learned version and landed 4.7% under the scale the sensor requires " +
      "(4.60); the height ruler (4.31) and the remembered bones (4.37) agreed with it, the 3D bone, depth and shoulder read over.",
  },
  {
    id: "2026-12-14-romanian-deadlift-set-2",
    date: "2026-12-14",
    build: 951,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "c7f05da",
    candidates: [
      { source: "plate", scaleX1000: 6.19234 },
      { source: "lidar", scaleX1000: 5.047572726465222 },
      { source: "body_3d", scaleX1000: 4.43049 },
      { source: "depth", scaleX1000: 5.13327 },
      { source: "body_model", scaleX1000: 3.93106 },
      { source: "shoulder_width", scaleX1000: 5.1514 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.09489763177250833, body_3d: 0.09, depth: 0.3, body_model: 0.10290947507995092, shoulder_width: 0.17 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.136,
    plateToGripRatio: 0.482,
    plateMeanCoreMlConfidence: 0.93,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 4.908332166067176, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    shippedScaleX1000: 4.467512236179743,
    reportedRomCm: 44.2,
    sensorRomCm: 56.52,
    liveErrorPct: -10.69,
    notes:
      "Round thirty-nine (the second round of 12-14), set 2, 135x8, live path, 0.5x, 8 of 8, on build 951 with the arm-length " +
      "check and the riding plate on. OVR 21.6, 21.7, 21.3, 21.8, 22.4, 23.4, 22.6, 23.2in = 56.52cm, mean 0.83, peak 1.42. " +
      "Forge 44.2cm (-21.8%), mean 0.67, peak 1.13. The arm check acted (40 wrists refused, usual ratio 0.968), and with both wrists " +
      "seen well the two arms read the same length (0.98), so this is not set 1's misread wrist. Filmed oblique where set 1 was " +
      "head-on, 2.28m against 2.33m. LiDAR led at 4.69 after its learned version (5.05 raw) and the skeleton read 3.93; the plate " +
      "(6.19) is the only ruler over the 5.71 the sensor requires, and its lock sat on a rack plate for spans of the take.",
  },
  // ROUND FORTY, 2026-12-15, BENCH 135x8, DUMBBELL PRESS 30lb, SINGLE-ARM ROW 70lb RIGHT THEN LEFT,
  // 0.5x. OVR rules (Scott): the press is "Push Press" on the OVR and its first 3 reps are set-up
  // markers (reps 4-11); the row is "Pendlay Row", 17 reps, rep 9 a set-up, right 1-8, left 10-17.
  // A row's candidates and range are at the body's scale; the phone applied the working hand's.
  {
    id: "2026-12-15-single-arm-dumbbell-row-right-set-2",
    date: "2026-12-15",
    build: null,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "a94d7c1",
    candidates: [
      { source: "lidar", scaleX1000: 3.38437 },
      { source: "body_3d", scaleX1000: 3.09634 },
      { source: "depth", scaleX1000: 3.6904 },
      { source: "body_model", scaleX1000: 2.47792 },
      { source: "shoulder_width", scaleX1000: 5.30613 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.132,
    lidarReadAt: "feet",
    workingHandScaleRatio: 0.8653,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.883786819121486,
    reportedRomCm: 47.8,
    sensorRomCm: 45.37,
    liveErrorPct: 5.31,
    notes:
      "Round forty, 70lb x 8, right arm, 0.5x, 8 of 8. OVR reps 1-8: 22.2, 19.2, 17.2, 17.4, 17.4, 17.2, 16.1, 16.2in = " +
      "45.37cm, mean 0.899, peak 1.448. Forge 47.8cm (+5.4%), mean 0.94 (+4.6%), peak 1.45 (0.0%), at the working hand's " +
      "scale (ratio 0.865). LiDAR led at the feet; the rep-by-rep shape matches the sensor's (55, 51, 48 ... 47 against 56, 49, 44 ... 41).",
  },
  {
    id: "2026-12-15-single-arm-dumbbell-row-left-set-1",
    date: "2026-12-15",
    build: null,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "a94d7c1",
    candidates: [
      { source: "lidar", scaleX1000: 3.79461 },
      { source: "body_3d", scaleX1000: 3.36777 },
      { source: "depth", scaleX1000: 1.84058 },
      { source: "body_model", scaleX1000: 2.81902 },
      { source: "shoulder_width", scaleX1000: 5.39846 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, body_model: 0.31975820020396556, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.224,
    lidarReadAt: "feet",
    workingHandScaleRatio: 0.8799,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 3.269210084182945,
    reportedRomCm: 42.3,
    sensorRomCm: 43.34,
    liveErrorPct: -2.25,
    notes:
      "Round forty, 70lb x 8, left arm, 0.5x, 8 of 8. OVR reps 10-17: 21.6, 16.7, 17.1, 16.4, 16.7, 16.6, 15.7, 15.7in = " +
      "43.34cm, mean 0.8725, peak 1.391. Forge 42.3cm (-2.4%), mean 0.93 (+6.6%), peak 1.59 (+14.3%). Rep 1 sat at the hang for " +
      "0.55s inside its phase and read 0.49 m/s (fixed this round: lastDepartureFromBottom, 1.08); it is the lead-in rep and is " +
      "left out of the set's numbers, as built.",
  },
  {
    id: "2026-12-15-dumbbell-shoulder-press-set-1",
    date: "2026-12-15",
    build: null,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "a94d7c1",
    candidates: [
      { source: "lidar", scaleX1000: 2.972571557505373 },
      { source: "body_3d", scaleX1000: 4.07366 },
      { source: "depth", scaleX1000: 5.95644 },
      { source: "body_model", scaleX1000: 3.61251 },
      { source: "height", scaleX1000: 5.02504 },
      { source: "shoulder_width", scaleX1000: 5.51645 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09100513772349667, body_3d: 0.07, depth: 0.6, body_model: 0.3, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.057,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 4.078471174168645,
    reportedRomCm: 50.9,
    sensorRomCm: 54.36,
    liveErrorPct: -7.1,
    notes:
      "Round forty, 30lb, 8 logged. OVR (Push Press) reps 4-11: 22.7, 21.3, 20.6, 21.0, 21.6, 20.9, 21.5, 21.6in = 54.36cm, mean " +
      "0.869, peak 1.341. As filmed 49.1cm with the dumbbells' set-down after the set as rep 8 (36cm at 0.43) and the first press, " +
      "glued to the set-up, missing. Replayed with round forty's trailing rule: the first press back, the set-down gone, 50.9cm " +
      "(-6.4%), mean 0.85 (-2.2%), peak 1.32 (-1.6%). The range here is the replay's.",
  },
  {
    id: "2026-12-15-bench-press-set-1",
    date: "2026-12-15",
    build: null,
    exercise: "Bench Press",
    filmedOnCommit: "a94d7c1",
    candidates: [
      { source: "plate", scaleX1000: 4.81455 },
      { source: "lidar", scaleX1000: 4.410615378617593 },
      { source: "body_3d", scaleX1000: 3.95698 },
      { source: "depth", scaleX1000: 4.79799 },
      { source: "body_model", scaleX1000: 2.56203 },
      { source: "shoulder_width", scaleX1000: 5.51833 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.27273171798233, body_3d: 0.29, depth: 0.11, body_model: 0.3, shoulder_width: 0.2 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.14,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-bench-press-v1",
    plateMeanCoreMlConfidence: 0.94,
    plateRodeWithHands: true,
    shippedScaleX1000: 4.885454331455959,
    reportedRomCm: 34.7,
    sensorRomCm: 38.1,
    liveErrorPct: -5.97,
    notes:
      "Round forty, 135x8, set 1, 0.5x, 8 of 8. OVR 14.5, 14.2, 15.0, 14.4, 14.6, 15.4, 15.1, 16.8in = 38.1cm, mean 0.695, peak " +
      "0.954. Forge 34.7cm (-8.9%), mean 0.59 (-15%), peak 0.92 (-3.6%). Rep 1 left the chest twice (hands lost 0.33s at the " +
      "bottom) and read 0.29 m/s; with round forty's rep-start rule 0.71 and the set 0.68 (-2.2%), peak 0.97 (+1.7%). The plate " +
      "rode with the hands (543 frames, box 1.03 of its size) and read 4.81, 10% under the 5.36 the sensor requires.",
  },
  {
    id: "2026-12-15-single-arm-dumbbell-row-right-set-4",
    date: "2026-12-15",
    build: 959,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "4ba01c6",
    candidates: [
      { source: "lidar", scaleX1000: 3.296184159407108 },
      { source: "body_3d", scaleX1000: 2.73544 },
      { source: "depth", scaleX1000: 2.10187 },
      { source: "body_model", scaleX1000: 2.64741 },
      { source: "shoulder_width", scaleX1000: 5.01128 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, body_model: 0.3534028507403913, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.117,
    lidarReadAt: "feet",
    workingHandScaleRatio: 0.8617,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.7820320324178893,
    reportedRomCm: 48.2,
    sensorRomCm: 48.1,
    liveErrorPct: 0.23,
    notes:
      "Round forty-one, 70lb, set 2 right arm, build 959, 8 of 8. OVR (Pendlay Row) reps 1-8 (rep 9 at 0.27 a set-up): 23.4, " +
      "19.2, 19.1, 18.3, 17.9, 17.1, 17.8, 18.7in = 48.10cm, mean 0.915, peak 1.486. Forge 48.2cm (+0.2%), mean 0.93 (+1.6%), " +
      "peak 1.47 (-1.1%), at the working hand's scale (ratio 0.862). The save was held on the phone through a server redeploy.",
  },
  {
    id: "2026-12-15-single-arm-dumbbell-row-left-set-3",
    date: "2026-12-15",
    build: 959,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "4ba01c6",
    candidates: [
      { source: "lidar", scaleX1000: 3.770523299832447 },
      { source: "body_3d", scaleX1000: 3.24764 },
      { source: "depth", scaleX1000: 1.79896 },
      { source: "body_model", scaleX1000: 2.96543 },
      { source: "shoulder_width", scaleX1000: 5.58665 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.198, depth: 0.65, body_model: 0.3690849215614408, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.176,
    lidarReadAt: "feet",
    workingHandScaleRatio: 0.8791,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 3.2486757021255115,
    reportedRomCm: 47.7,
    sensorRomCm: 45.91,
    liveErrorPct: 4.04,
    notes:
      "Round forty-one, 70lb, set 2 left arm, build 959, 8 of 8. OVR reps 10-17: 20.3, 19.3, 17.8, 18.6, 19.0, 17.5, 16.6, " +
      "15.5in = 45.91cm, mean 0.911, peak 1.460. Forge 47.7cm (+3.9%), mean 0.97 (+6.5%), peak 1.55 (+6.2%), at the working " +
      "hand's scale (ratio 0.879).",
  },
  {
    id: "2026-12-15-dumbbell-shoulder-press-set-2",
    date: "2026-12-15",
    build: 959,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "4ba01c6",
    candidates: [
      { source: "lidar", scaleX1000: 1.9741570783761873 },
      { source: "body_3d", scaleX1000: 3.19996 },
      { source: "depth", scaleX1000: 4.40721 },
      { source: "body_model", scaleX1000: 2.9115 },
      { source: "height", scaleX1000: 4.04947 },
      { source: "shoulder_width", scaleX1000: 3.81069 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.20639021945797845, body_3d: 0.07, depth: 0.6, body_model: 0.3036939787947044, height: 0.4, shoulder_width: 0.4 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.059,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 3.1432172615459813,
    reportedRomCm: 66.1,
    sensorRomCm: 53.34,
    liveErrorPct: 23.11,
    notes:
      "Round forty-one, 30lb x 11 on the OVR (Push Press), its first 3 reps set-ups: reps 4-11 22.1, 20.0, 20.1, 20.4, 20.7, " +
      "22.0, 21.5, 21.2in = 53.34cm, mean 0.925, peak 1.441. Forge 7 of 8 at 64-68cm each, 66.1cm (+23.9%), mean 1.17, peak " +
      "1.85: a scale error, every rep alike. The athlete stood nearer the phone than on set 1 (LiDAR 1.375m against 1.648m). " +
      "LiDAR read 2.64 after its learned version, 4% over the 2.54 the sensor requires; the 3D bone at 3.21 (stated 0.07) " +
      "pulled the blend to 3.14.",
  },
  {
    id: "2026-12-15-bench-press-set-2",
    date: "2026-12-15",
    build: 959,
    exercise: "Bench Press",
    filmedOnCommit: "4ba01c6",
    candidates: [
      { source: "plate", scaleX1000: 4.75039 },
      { source: "lidar", scaleX1000: 2.808473011020804 },
      { source: "body_3d", scaleX1000: 3.26988 },
      { source: "depth", scaleX1000: 4.71243 },
      { source: "body_model", scaleX1000: 1.75352 },
      { source: "shoulder_width", scaleX1000: 4.21075 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.25637120197598107, body_3d: 0.29, depth: 0.11, body_model: 0.3, shoulder_width: 0.32 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.32,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-bench-press-v1",
    plateMeanCoreMlConfidence: 0.93,
    plateRodeWithHands: false,
    plateScaleBiasAsFilmed: 1.05,
    shippedScaleX1000: 4.7127251067608155,
    reportedRomCm: 33.3,
    sensorRomCm: 36.83,
    liveErrorPct: -7.76,
    notes:
      "Round forty-one, 135x8, set 2, 0.5x. OVR 13.6, 14.7, 15.1, 14.4, 14.4, 13.2, 14.8, 16.3in = 36.83cm, mean 0.776, peak " +
      "1.109. As filmed 7 of 8 at 17-36cm each, 25.2cm (-31.6%), mean 0.67: the wrists were lost or misread at the chest on " +
      "every press. Read from the plate's own track (chooseBarTrack: the hands missed the count, the plate met it with reps " +
      "more alike) 8 of 8, 33.3cm (-9.6%), mean 0.75 (-3.4%), peak 1.04 (-6.2%). The range here is that replay's.",
  },
  // ROUND FORTY-TWO, 2026-12-17, BACK SQUAT 135x5, ROMANIAN DEADLIFT 135x8, BOX JUMP x5, FIVE SETS
  // EACH, 0.5x, BUILD 976. OVR rules (Scott): the RDL is "Deadlift" on the OVR, all 8 reps; the box
  // jump is "Jump Squat", rep 1 a set-up (reps 2-6). sensorRomCm is the mean of the OVR's reps.
  {
    id: "2026-12-17-romanian-deadlift-set-1",
    date: "2026-12-17",
    build: 976,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "plate", scaleX1000: 5.00891 },
      { source: "lidar", scaleX1000: 5.125908 },
      { source: "body_3d", scaleX1000: 4.45951 },
      { source: "depth", scaleX1000: 7.39237 },
      { source: "shoulder_width", scaleX1000: 5.02422 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.10733837829725039, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.113,
    plateToGripRatio: 0.599,
    plateMeanCoreMlConfidence: 0.91,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 5.2831528730703265, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    shippedScaleX1000: 4.968418390262569,
    reportedRomCm: 60.6,
    sensorRomCm: 57.59,
    liveErrorPct: 5.24,
    notes: "Round forty-two, 2026-12-17, set 1 on build 976, 0.5x. " +
      "OVR 21.7-23.9in (57.59cm), mean 0.81, peak 1.37. Phone 60.6cm, 0.74, 1.27, 8 of 8. LiDAR led (4.76 after its learned version, 5.13 raw) with the plate (5.01, box 0.99) and shoulder (5.02) agreeing; the scale the sensor needs is 4.70. Rep 8 crept into the lockout hold and read 1.3s at 0.50 m/s against the OVR's 0.87.",
  },
  {
    id: "2026-12-17-romanian-deadlift-set-2",
    date: "2026-12-17",
    build: 976,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 4.007459 },
      { source: "body_3d", scaleX1000: 3.8645 },
      { source: "depth", scaleX1000: 4.57138 },
      { source: "shoulder_width", scaleX1000: 4.171 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.14185635837490235, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.109,
    plateToGripRatio: 0.472,
    plateMeanCoreMlConfidence: 0.84,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 4.505189752907341, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: false,
    shippedScaleX1000: 4.167920315545417,
    reportedRomCm: 63.5,
    sensorRomCm: 61.47,
    liveErrorPct: 5.01,
    notes: "Round forty-two, 2026-12-17, set 2 on build 976, 0.5x. " +
      "OVR 23.6-24.7in (61.47cm), mean 0.93, peak 1.52. Phone 63.5cm, 1.02, 1.70, 8 of 8. LiDAR led (3.72 after its version, 4.01 raw, 0.7% under the 4.04 the sensor needs before the version took it 7.7% low). The plate did not ride with the hands (offset spread 0.25 grips) and stayed out.",
  },
  {
    id: "2026-12-17-romanian-deadlift-set-3",
    date: "2026-12-17",
    build: 976,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "plate", scaleX1000: 5.16093 },
      { source: "lidar", scaleX1000: 4.566365 },
      { source: "body_3d", scaleX1000: 3.43293 },
      { source: "depth", scaleX1000: 7.26982 },
      { source: "shoulder_width", scaleX1000: 4.29472 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.08426495683909799, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.125,
    plateToGripRatio: 0.488,
    plateMeanCoreMlConfidence: 0.87,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 3.9188000594162196, uncertaintyFraction: 0.09322061958515164 },
    bodyModelVotedAsFilmed: true,
    plateJoinedAsFilmed: { beforeX1000: 3.984805827214573, afterX1000: 4.276128864903468 },
    plateRodeWithHands: true,
    shippedScaleX1000: 4.276128864903468,
    reportedRomCm: 51,
    sensorRomCm: 56.1,
    liveErrorPct: -9.09,
    notes: "Round forty-two, 2026-12-17, set 3 on build 976, 0.5x. " +
      "OVR 21.7-22.5in (56.18cm), mean 0.84, peak 1.42. Phone 51.0cm, 0.91, 1.50, counted 8 by dropping real pull 1 and keeping a two-sample rise at 9% and 18% confidence after the set-down (2.03 m/s, 0.33s). Fixed this round: the unseen rise goes first; replayed 50.5cm, 0.89, 1.47. The earned plate (5.16, box 0.77) joined: 3.98 -> 4.28 against the 4.69 needed. The 3D pose read 22% low.",
  },
  {
    id: "2026-12-17-romanian-deadlift-set-4",
    date: "2026-12-17",
    build: 976,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 4.228036 },
      { source: "body_3d", scaleX1000: 3.95537 },
      { source: "depth", scaleX1000: 4.59451 },
      { source: "shoulder_width", scaleX1000: 4.57543 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.08657482336955204, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.126,
    plateToGripRatio: 0.445,
    plateMeanCoreMlConfidence: 0.87,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 5.079829340926771, uncertaintyFraction: 0.0942934422627152 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    shippedScaleX1000: 4.046207225272212,
    reportedRomCm: 44.9,
    sensorRomCm: 53.94,
    liveErrorPct: -6.9,
    notes: "Round forty-two, 2026-12-17, set 4 on build 976, 0.5x. " +
      "OVR 19.8-22.7in (53.92cm), mean 0.81, peak 1.38. Phone 44.9cm, 0.71, 1.17, 8 of 8. Every ruler but the remembered bones read low: LiDAR 3.93 (raw 4.23) and the 3D pose 3.96 against the 4.85 the sensor needs; the bones (5.08) were the closest and were outvoted. The plate did not earn its vote.",
  },
  {
    id: "2026-12-17-romanian-deadlift-set-5",
    date: "2026-12-17",
    build: 976,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "plate", scaleX1000: 5.82054 },
      { source: "lidar", scaleX1000: 4.792994 },
      { source: "body_3d", scaleX1000: 4.46856 },
      { source: "depth", scaleX1000: 5.13096 },
      { source: "shoulder_width", scaleX1000: 5.14817 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.0836, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.123,
    plateToGripRatio: 0.515,
    plateMeanCoreMlConfidence: 0.93,
    lidarReadAt: "pose_depth",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 4.665714844941484, uncertaintyFraction: 0.08626434909608843 },
    bodyModelVotedAsFilmed: true,
    plateJoinedAsFilmed: { beforeX1000: 4.5990527281281555, afterX1000: 4.890603461724977 },
    plateRodeWithHands: true,
    shippedScaleX1000: 4.890603461724977,
    reportedRomCm: 64.3,
    sensorRomCm: 56.04,
    liveErrorPct: 18.25,
    notes: "Round forty-two, 2026-12-17, set 5 on build 976, 0.5x. " +
      "OVR 20.8-23.1in (56.36cm), mean 0.83, peak 1.40. Phone 64.3cm, 1.01, 1.66, 8 of 8. The bar path and skeleton frames were not stored (numbers and diagnostics were): see the round's note on the save. Every ruler read high; the earned plate (5.82, box 0.79) joined and moved the scale from 4.60 to 4.89 against the 4.25 needed.",
  },

  {
    id: "2026-12-17-back-squat-set-1",
    date: "2026-12-17",
    build: 976,
    exercise: "Back Squat",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 4.83001 },
      { source: "body_3d", scaleX1000: 5.56544 },
      { source: "depth", scaleX1000: 5.73909 },
      { source: "body_model", scaleX1000: 5.20458 },
      { source: "height", scaleX1000: 5.51101 },
      { source: "shoulder_width", scaleX1000: 6.11094 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.060644359893010404, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.3684997644014236 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.028,
    plateToGripRatio: 0.255,
    plateMeanCoreMlConfidence: 0.95,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 5.013769554389494, uncertaintyFraction: 0.08 },
    plateRodeWithHands: false,
    shippedScaleX1000: 5.349340409596612,
    reportedRomCm: 73.9,
    sensorRomCm: 73.0,
    liveErrorPct: 1.93,
    notes: "Round forty-two, 2026-12-17, set 1 on build 976, 0.5x. " +
      "OVR 27.2-29.8in (73.0cm), mean 0.75, peak 1.14. Phone 73.9cm (+1.2%), 0.78 (+3.7%), 1.15 (+0.5%), 5 of 5. LiDAR read over the feet; every rep's range within 3cm of the sensor's.",
  },
  {
    id: "2026-12-17-back-squat-set-2",
    date: "2026-12-17",
    build: 976,
    exercise: "Back Squat",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 4.236437 },
      { source: "body_3d", scaleX1000: 4.65068 },
      { source: "body_model", scaleX1000: 4.44534 },
      { source: "height", scaleX1000: 4.5386 },
      { source: "shoulder_width", scaleX1000: 5.3022 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06741343667726009, body_3d: 0.2, body_model: 0.3, height: 0.18, shoulder_width: 0.29208135086149656 },
    heightRulerVotedAsFilmed: true,
    rejectedAsFilmed: [{ source: "depth", yardstick: "height", impliedHeightIn: 129.2 }],
    shoulderSpanSpreadFraction: 0.044,
    plateToGripRatio: 0.377,
    plateMeanCoreMlConfidence: 0.94,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.9026335239428946, uncertaintyFraction: 0.1394773718705958 },
    plateRodeWithHands: false,
    shippedScaleX1000: 4.652626958791137,
    reportedRomCm: 73.3,
    sensorRomCm: 74.27,
    liveErrorPct: -0.72,
    notes: "Round forty-two, 2026-12-17, set 2 on build 976, 0.5x. " +
      "OVR 28.7-30.5in (74.3cm), mean 0.83, peak 1.23. Phone 73.3cm (-1.3%), 0.84 (+0.7%), 1.23 (-0.2%), 5 of 5.",
  },
  {
    id: "2026-12-17-back-squat-set-3",
    date: "2026-12-17",
    build: 976,
    exercise: "Back Squat",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 4.040331 },
      { source: "body_3d", scaleX1000: 4.81019 },
      { source: "depth", scaleX1000: 6.72874 },
      { source: "body_model", scaleX1000: 4.34457 },
      { source: "height", scaleX1000: 4.46545 },
      { source: "shoulder_width", scaleX1000: 5.31573 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.07555433262204911, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.28810614889049035 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.049,
    plateToGripRatio: 0.366,
    plateMeanCoreMlConfidence: 0.86,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.6906063314553688, uncertaintyFraction: 0.08136877765466341 },
    plateRodeWithHands: false,
    shippedScaleX1000: 4.519166178777981,
    reportedRomCm: 73.9,
    sensorRomCm: 74.68,
    liveErrorPct: -0.2,
    notes: "Round forty-two, 2026-12-17, set 3 on build 976, 0.5x. " +
      "OVR 28.6-29.8in (74.7cm), mean 0.92, peak 1.33. Phone 73.9cm (-1.0%), 0.94 (+2.0%), 1.31 (-2.1%), 5 of 5. Rep 5 read 78.7cm against 75.7.",
  },
  {
    id: "2026-12-17-back-squat-set-4",
    date: "2026-12-17",
    build: 976,
    exercise: "Back Squat",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 3.947191 },
      { source: "body_3d", scaleX1000: 4.83379 },
      { source: "depth", scaleX1000: 6.62238 },
      { source: "body_model", scaleX1000: 4.46282 },
      { source: "height", scaleX1000: 4.06628 },
      { source: "shoulder_width", scaleX1000: 5.21925 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.0653535024201285, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.29799115768258155 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.067,
    plateToGripRatio: 0.332,
    plateMeanCoreMlConfidence: 0.87,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 2.945141351481822, uncertaintyFraction: 0.11685419881584137 },
    plateRodeWithHands: false,
    shippedScaleX1000: 4.386468278583961,
    reportedRomCm: 68.8,
    sensorRomCm: 70.36,
    liveErrorPct: -1.44,
    notes: "Round forty-two, 2026-12-17, set 4 on build 976, 0.5x. " +
      "OVR 26.5-28.9in (70.4cm), mean 0.88, peak 1.28. Phone 68.8cm (-2.2%), 0.88 (-0.7%), 1.24 (-3.1%), 5 of 5; every rep mean within 0.03 m/s.",
  },
  {
    id: "2026-12-17-back-squat-set-5",
    date: "2026-12-17",
    build: 976,
    exercise: "Back Squat",
    filmedOnCommit: "8f174d51",
    candidates: [
      { source: "lidar", scaleX1000: 3.910043 },
      { source: "body_3d", scaleX1000: 4.57321 },
      { source: "depth", scaleX1000: 4.93672 },
      { source: "body_model", scaleX1000: 4.47343 },
      { source: "height", scaleX1000: 4.07003 },
      { source: "shoulder_width", scaleX1000: 5.0261 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06452568572893898, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.26959012390148773 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.047,
    plateToGripRatio: 0.245,
    plateMeanCoreMlConfidence: 0.93,
    lidarReadAt: "over_the_feet",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.7854646561565453, uncertaintyFraction: 0.1455581276233176 },
    plateRodeWithHands: true,
    shippedScaleX1000: 4.32807346328525,
    reportedRomCm: 67.1,
    sensorRomCm: 69.6,
    liveErrorPct: -3.07,
    notes: "Round forty-two, 2026-12-17, set 5 on build 976, 0.5x. " +
      "OVR 26.7-29.4in (69.6cm), mean 0.85, peak 1.24. Phone 67.1cm (-3.6%), 0.87 (+1.4%), 1.23 (-1.4%), 5 of 5. Rep 5 the shortest against the sensor (70.6 vs 74.7cm).",
  },

  // ROUND FORTY-THREE, 2026-12-18, SINGLE-ARM ROW 70lb, FIVE PAIRS, RIGHT ARM FIRST, 1x, BUILD 984.
  {
    id: "2026-12-18-single-arm-dumbbell-row-left-set-1",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.4299 },
      { source: "body_3d", scaleX1000: 1.75803 },
      { source: "depth", scaleX1000: 1.6973 },
      { source: "body_model", scaleX1000: 2.2492 },
      { source: "shoulder_width", scaleX1000: 2.86525 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.056,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.8952,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.1410714272569353,
    reportedRomCm: 47.9,
    sensorRomCm: 46.74,
    liveErrorPct: 2.48,
    notes:
      "Round forty-three, 70lb x 8, left arm, pair 1, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 46.74cm, mean 0.910, peak 1.455. " +
      "Forge 47.9cm, mean 1, peak 1.56, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-right-set-1",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.70012 },
      { source: "body_3d", scaleX1000: 2.31342 },
      { source: "depth", scaleX1000: 1.71538 },
      { source: "body_model", scaleX1000: 2.3838 },
      { source: "shoulder_width", scaleX1000: 4.47033 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.12,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9057,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.4034758030380403,
    reportedRomCm: 43,
    sensorRomCm: 43.85,
    liveErrorPct: -1.91,
    notes:
      "Round forty-three, 70lb x 8, right arm, pair 1, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 43.85cm, mean 0.881, peak 1.391. " +
      "Forge 43cm, mean 0.89, peak 1.39, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-left-set-2",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.48817 },
      { source: "body_3d", scaleX1000: 2.0643 },
      { source: "depth", scaleX1000: 1.76059 },
      { source: "body_model", scaleX1000: 2.1778 },
      { source: "shoulder_width", scaleX1000: 3.44665 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.066,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.8976,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.234492651287718,
    reportedRomCm: 43.2,
    sensorRomCm: 42.61,
    liveErrorPct: 1.38,
    notes:
      "Round forty-three, 70lb x 8, left arm, pair 2, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 42.61cm, mean 0.892, peak 1.426. " +
      "Forge 43.2cm, mean 1.03, peak 1.54, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-right-set-2",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.77485 },
      { source: "body_3d", scaleX1000: 2.33414 },
      { source: "depth", scaleX1000: 1.83163 },
      { source: "body_model", scaleX1000: 2.42366 },
      { source: "shoulder_width", scaleX1000: 4.32868 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.102,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9082,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.4734366029155908,
    reportedRomCm: 48.3,
    sensorRomCm: 49.69,
    liveErrorPct: -2.78,
    notes:
      "Round forty-three, 70lb x 8, right arm, pair 2, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 49.69cm, mean 1.050, peak 1.670. " +
      "Forge 48.3cm, mean 1.08, peak 1.68, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-left-set-3",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.60098 },
      { source: "body_3d", scaleX1000: 2.08502 },
      { source: "depth", scaleX1000: 1.34337 },
      { source: "body_model", scaleX1000: 2.31788 },
      { source: "shoulder_width", scaleX1000: 3.73403 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.08,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9021,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.29499137283763,
    reportedRomCm: 43.2,
    sensorRomCm: 45.12,
    liveErrorPct: -4.22,
    notes:
      "Round forty-three, 70lb x 8, left arm, pair 3, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 45.12cm, mean 0.959, peak 1.504. " +
      "Forge 43.2cm, mean 0.97, peak 1.52, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-right-set-3",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.84745 },
      { source: "body_3d", scaleX1000: 2.52516 },
      { source: "depth", scaleX1000: 1.56942 },
      { source: "body_model", scaleX1000: 2.59816 },
      { source: "shoulder_width", scaleX1000: 4.70623 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.124,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9106,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.5554512455459353,
    reportedRomCm: 53.1,
    sensorRomCm: 54.55,
    liveErrorPct: -2.62,
    notes:
      "Round forty-three, 70lb x 8, right arm, pair 3, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 54.55cm, mean 1.091, peak 1.719. " +
      "Forge 53.1cm, mean 0.99, peak 1.61, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-left-set-4",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.59833 },
      { source: "body_3d", scaleX1000: 2.05048 },
      { source: "depth", scaleX1000: 1.541 },
      { source: "body_model", scaleX1000: 2.12888 },
      { source: "shoulder_width", scaleX1000: 3.37186 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.077,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.902,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.3219601476676055,
    reportedRomCm: 49.8,
    sensorRomCm: 46.7,
    liveErrorPct: 6.66,
    notes:
      "Round forty-three, 70lb x 8, left arm, pair 4, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 46.70cm, mean 0.961, peak 1.524. " +
      "Forge 49.8cm, mean 1.13, peak 1.76, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-right-set-4",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.82246 },
      { source: "body_3d", scaleX1000: 2.48999 },
      { source: "depth", scaleX1000: 1.56296 },
      { source: "body_model", scaleX1000: 2.48399 },
      { source: "shoulder_width", scaleX1000: 4.14752 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.105,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9098,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.527042160954052,
    reportedRomCm: 58.5,
    sensorRomCm: 56.74,
    liveErrorPct: 3.15,
    notes:
      "Round forty-three, 70lb x 8, right arm, pair 4, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 56.74cm, mean 1.110, peak 1.780. " +
      "Forge 58.5cm, mean 1.11, peak 1.77, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-left-set-5",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.40312 },
      { source: "body_3d", scaleX1000: 1.83748 },
      { source: "depth", scaleX1000: 1.07082 },
      { source: "shoulder_width", scaleX1000: 3.32065 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.089,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.894,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.1442890333947293,
    reportedRomCm: 48.8,
    sensorRomCm: 48.42,
    liveErrorPct: 0.82,
    notes:
      "Round forty-three, 70lb x 8, left arm, pair 5, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 48.42cm, mean 1.026, peak 1.644. " +
      "Forge 48.8cm, mean 1.12, peak 1.72, at the working hand's scale.",
  },
  {
    id: "2026-12-18-single-arm-dumbbell-row-right-set-5",
    date: "2026-12-18",
    build: 984,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.53668 },
      { source: "body_3d", scaleX1000: 2.10876 },
      { source: "depth", scaleX1000: 1.74121 },
      { source: "body_model", scaleX1000: 2.17902 },
      { source: "shoulder_width", scaleX1000: 3.87065 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.8, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.05,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.8996,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.2371319465990904,
    reportedRomCm: 54.5,
    sensorRomCm: 54.51,
    liveErrorPct: 0.0,
    notes:
      "Round forty-three, 70lb x 8, right arm, pair 5, 8 of 8. OVR (Scott's rules: right first; sets 1-2 right skip rep 1 " +
      "and left the last 8; set 3 skips the half rep; set 4 skips rep 1; set 5 8 and 8) 54.51cm, mean 1.110, peak 1.740. " +
      "Forge 54.5cm, mean 1.09, peak 1.73, at the working hand's scale.",
  },
  // ROUND FORTY-THREE, 2026-12-18, DUMBBELL SHOULDER PRESS 30lb x8, FIVE SETS, BUILD 984.
  {
    id: "2026-12-18-dumbbell-shoulder-press-set-1",
    date: "2026-12-18",
    build: 984,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 1.9542973419853167 },
      { source: "body_3d", scaleX1000: 2.42087 },
      { source: "depth", scaleX1000: 2.8805 },
      { source: "body_model", scaleX1000: 2.4471 },
      { source: "height", scaleX1000: 3.19944 },
      { source: "shoulder_width", scaleX1000: 3.28302 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12910478844333642, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.4, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.079,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 2.4863820981680798,
    reportedRomCm: 55.3,
    sensorRomCm: 48.86,
    liveErrorPct: 8.05,
    notes:
      "Round forty-three, 30lb x 8, set 1, 8 of 8. OVR (Push Press, 11 reps, the first 3 set-up on Scott's word) reps 4-11 " +
      "48.86cm, mean 1.002, peak 1.475. Forge 55.3cm, mean 1.19, peak 1.84.",
  },
  {
    id: "2026-12-18-dumbbell-shoulder-press-set-2",
    date: "2026-12-18",
    build: 984,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.2586153616611093 },
      { source: "body_3d", scaleX1000: 2.82879 },
      { source: "depth", scaleX1000: 3.35197 },
      { source: "body_model", scaleX1000: 2.7204 },
      { source: "height", scaleX1000: 3.56653 },
      { source: "shoulder_width", scaleX1000: 3.32177 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09253363129850334, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.4, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.097,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 2.9080021861273213,
    reportedRomCm: 57.7,
    sensorRomCm: 51.05,
    liveErrorPct: 6.5,
    notes:
      "Round forty-three, 30lb x 8, set 2, 8 of 8. OVR (Push Press, 11 reps, the first 3 set-up on Scott's word) reps 4-11 " +
      "51.05cm, mean 1.012, peak 1.490. Forge 57.7cm, mean 1.16, peak 1.84.",
  },
  {
    id: "2026-12-18-dumbbell-shoulder-press-set-3",
    date: "2026-12-18",
    build: 984,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.436684027541453 },
      { source: "body_3d", scaleX1000: 2.80281 },
      { source: "depth", scaleX1000: 3.8299 },
      { source: "body_model", scaleX1000: 2.84964 },
      { source: "height", scaleX1000: 3.69475 },
      { source: "shoulder_width", scaleX1000: 3.73103 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09455969866776034, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.4, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.094,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 2.980427530478349,
    reportedRomCm: 51.1,
    sensorRomCm: 51.31,
    liveErrorPct: -5.77,
    notes:
      "Round forty-three, 30lb x 8, set 3, 8 of 8. OVR (Push Press, 11 reps, the first 3 set-up on Scott's word) reps 4-11 " +
      "51.31cm, mean 1.070, peak 1.589. Forge 51.1cm, mean 1.12, peak 1.68.",
  },
  {
    id: "2026-12-18-dumbbell-shoulder-press-set-4",
    date: "2026-12-18",
    build: 984,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 1.9046892476350337 },
      { source: "body_3d", scaleX1000: 2.60638 },
      { source: "depth", scaleX1000: 3.10654 },
      { source: "body_model", scaleX1000: 2.52887 },
      { source: "height", scaleX1000: 3.21211 },
      { source: "shoulder_width", scaleX1000: 3.31923 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.10349415874340838, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.4, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.074,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 2.6030790668587396,
    reportedRomCm: 55.1,
    sensorRomCm: 50.77,
    liveErrorPct: 2.12,
    notes:
      "Round forty-three, 30lb x 8, set 4, 8 of 8. OVR (Push Press, 11 reps, the first 3 set-up on Scott's word) reps 4-11 " +
      "50.77cm, mean 1.089, peak 1.586. Forge 55.1cm, mean 1.25, peak 1.95.",
  },
  {
    id: "2026-12-18-dumbbell-shoulder-press-set-5",
    date: "2026-12-18",
    build: 984,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "dd3b4a68",
    candidates: [
      { source: "lidar", scaleX1000: 2.340815893679022 },
      { source: "body_3d", scaleX1000: 2.90636 },
      { source: "depth", scaleX1000: 3.59481 },
      { source: "body_model", scaleX1000: 2.84138 },
      { source: "height", scaleX1000: 3.7353 },
      { source: "shoulder_width", scaleX1000: 3.60163 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.11471337836216351, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.4, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.091,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v1",
    shippedScaleX1000: 2.9841705358890525,
    reportedRomCm: 60.5,
    sensorRomCm: 52.2,
    liveErrorPct: 10.2,
    notes:
      "Round forty-three, 30lb x 8, set 5, 8 of 8. OVR (Push Press, 11 reps, the first 3 set-up on Scott's word) reps 4-11 " +
      "52.20cm, mean 1.050, peak 1.565. Forge 60.5cm, mean 1.26, peak 1.99.",
  },
  // ROUND FORTY-FOUR, 2026-12-21: four clean sets each of Back Squat 135x5 and Romanian Deadlift 135x8
  // on build 991 at 1x. Set 2 of each lift was filmed with a second person in the picture on purpose
  // and is in the fixture (ovr-2026-12-21-export.json) with no row here.
  {
    id: "2026-12-21-back-squat-set-1",
    date: "2026-12-21",
    build: 991,
    exercise: "Back Squat",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "lidar", scaleX1000: 3.29418 },
      { source: "body_3d", scaleX1000: 3.5708 },
      { source: "depth", scaleX1000: 3.47597 },
      { source: "body_model", scaleX1000: 3.4484 },
      { source: "height", scaleX1000: 2.95097 },
      { source: "shoulder_width", scaleX1000: 4.12514 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.0602406788233925, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.4013444610400896 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.045,
    plateToGripRatio: 0.425,
    plateMeanCoreMlConfidence: 0.9,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.6273878867079508, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    shippedScaleX1000: 3.5537786027833143,
    reportedRomCm: 76.1,
    sensorRomCm: 74.93,
    liveErrorPct: 0.17,
    notes: "Round forty-four, 2026-12-21, set 1 on build 991, 1x. " +
      "OVR 74.93cm, mean 0.672, peak 0.968. Phone 76.1cm (+1.6%), 0.71 (+5.7%), 1.01 (+4.3%), 5 of 5. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-back-squat-set-3",
    date: "2026-12-21",
    build: 991,
    exercise: "Back Squat",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "lidar", scaleX1000: 3.35505 },
      { source: "body_3d", scaleX1000: 3.66343 },
      { source: "depth", scaleX1000: 3.69814 },
      { source: "body_model", scaleX1000: 3.50702 },
      { source: "height", scaleX1000: 3.05016 },
      { source: "shoulder_width", scaleX1000: 4.14405 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06009934667927218, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.3762009270615201 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.033,
    plateToGripRatio: 0.412,
    plateMeanCoreMlConfidence: 0.8,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.596896697877855, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    shippedScaleX1000: 3.626152532969533,
    reportedRomCm: 73.4,
    sensorRomCm: 73.76,
    liveErrorPct: -1.84,
    notes: "Round forty-four, 2026-12-21, set 3 on build 991, 1x. " +
      "OVR 73.76cm, mean 0.732, peak 1.2. Phone 73.4cm (-0.5%), 0.85 (+16.1%), 1.19 (-0.8%), 5 of 5. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-back-squat-set-4",
    date: "2026-12-21",
    build: 991,
    exercise: "Back Squat",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "lidar", scaleX1000: 3.05973 },
      { source: "body_3d", scaleX1000: 3.32229 },
      { source: "depth", scaleX1000: 3.70848 },
      { source: "body_model", scaleX1000: 3.20912 },
      { source: "height", scaleX1000: 2.88397 },
      { source: "shoulder_width", scaleX1000: 3.85435 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06020118573967669, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.3532194804934483 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.036,
    plateToGripRatio: 0.432,
    plateMeanCoreMlConfidence: 0.92,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.5373697992397233, uncertaintyFraction: 0.11975862414647148 },
    plateRodeWithHands: true,
    shippedScaleX1000: 3.3192497606254414,
    reportedRomCm: 73.3,
    sensorRomCm: 72.75,
    liveErrorPct: 0.45,
    notes: "Round forty-four, 2026-12-21, set 4 on build 991, 1x. " +
      "OVR 72.75cm, mean 0.854, peak 1.3. Phone 73.3cm (+0.8%), 0.94 (+10.1%), 1.26 (-3.1%), 5 of 5. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-back-squat-set-5",
    date: "2026-12-21",
    build: 991,
    exercise: "Back Squat",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "plate", scaleX1000: 1.7976 },
      { source: "lidar", scaleX1000: 3.26733 },
      { source: "body_3d", scaleX1000: 3.61991 },
      { source: "depth", scaleX1000: 3.64002 },
      { source: "body_model", scaleX1000: 3.36956 },
      { source: "height", scaleX1000: 3.03855 },
      { source: "shoulder_width", scaleX1000: 4.05341 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.06030275816418054, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.33374578343257877 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.033,
    plateToGripRatio: 0.939,
    plateMeanCoreMlConfidence: 0.74,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-back-squat-v1",
    bodyModel: { scaleX1000: 3.248940703080852, uncertaintyFraction: 0.08 },
    plateRodeWithHands: false,
    shippedScaleX1000: 3.5424866726565543,
    reportedRomCm: 72.4,
    sensorRomCm: 71.22,
    liveErrorPct: 0.83,
    notes: "Round forty-four, 2026-12-21, set 5 on build 991, 1x. " +
      "OVR 71.22cm, mean 0.828, peak 1.22. Phone 72.4cm (+1.7%), 0.9 (+8.7%), 1.17 (-4.1%), 5 of 5. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-romanian-deadlift-set-1",
    date: "2026-12-21",
    build: 991,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "lidar", scaleX1000: 3.43314 },
      { source: "body_3d", scaleX1000: 3.16851 },
      { source: "depth", scaleX1000: 3.6426 },
      { source: "shoulder_width", scaleX1000: 3.92768 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.10808283101891707, body_3d: 0.09, depth: 0.28, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.064,
    plateToGripRatio: 0.621,
    plateMeanCoreMlConfidence: 0.69,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 3.219981850017416, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: false,
    shippedScaleX1000: 3.2791971828933737,
    reportedRomCm: 53.2,
    sensorRomCm: 50.23,
    liveErrorPct: 6.52,
    notes: "Round forty-four, 2026-12-21, set 1 on build 991, 1x. " +
      "OVR 50.23cm, mean 0.7063, peak 1.1988. Phone 53.2cm (+5.9%), 0.75 (+6.2%), 1.26 (+5.1%), 8 of 8. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-romanian-deadlift-set-3",
    date: "2026-12-21",
    build: 991,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "plate", scaleX1000: 4.68987 },
      { source: "lidar", scaleX1000: 3.87952 },
      { source: "body_3d", scaleX1000: 3.38025 },
      { source: "depth", scaleX1000: 3.88286 },
      { source: "shoulder_width", scaleX1000: 4.05893 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.0836, body_3d: 0.09, depth: 0.28, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.073,
    plateToGripRatio: 0.503,
    plateMeanCoreMlConfidence: 0.93,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 3.185640742439981, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: false,
    shippedScaleX1000: 3.4535055173077285,
    reportedRomCm: 53.3,
    sensorRomCm: 56.42,
    liveErrorPct: -4.65,
    notes: "Round forty-four, 2026-12-21, set 3 on build 991, 1x. " +
      "OVR 56.42cm, mean 0.865, peak 1.4825. Phone 53.3cm (-5.5%), 0.81 (-6.4%), 1.35 (-8.9%), 8 of 8. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-romanian-deadlift-set-4",
    date: "2026-12-21",
    build: 991,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "lidar", scaleX1000: 3.88344 },
      { source: "body_3d", scaleX1000: 3.72517 },
      { source: "depth", scaleX1000: 4.19545 },
      { source: "shoulder_width", scaleX1000: 4.34204 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.0836, body_3d: 0.09, depth: 0.28, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.077,
    plateToGripRatio: 0.301,
    plateMeanCoreMlConfidence: 0.94,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 3.3469835621338007, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    shippedScaleX1000: 3.6247041193114233,
    reportedRomCm: 50.2,
    sensorRomCm: 55.09,
    liveErrorPct: -8.06,
    notes: "Round forty-four, 2026-12-21, set 4 on build 991, 1x. " +
      "OVR 55.09cm, mean 0.7813, peak 1.3212. Phone 50.2cm (-8.9%), 0.71 (-9.1%), 1.14 (-13.7%), 8 of 8. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  {
    id: "2026-12-21-romanian-deadlift-set-5",
    date: "2026-12-21",
    build: 991,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "a931903",
    candidates: [
      { source: "lidar", scaleX1000: 3.29717 },
      { source: "body_3d", scaleX1000: 3.16462 },
      { source: "depth", scaleX1000: 3.54185 },
      { source: "shoulder_width", scaleX1000: 3.72003 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.10219721867858104, body_3d: 0.09, depth: 0.28, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.106,
    plateToGripRatio: 0.535,
    plateMeanCoreMlConfidence: 0.93,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v1",
    bodyModel: { scaleX1000: 3.463163817496724, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    shippedScaleX1000: 3.3163762231790392,
    reportedRomCm: 57.4,
    sensorRomCm: 54.64,
    liveErrorPct: 5.69,
    notes: "Round forty-four, 2026-12-21, set 5 on build 991, 1x. " +
      "OVR 54.64cm, mean 0.76, peak 1.315. Phone 57.4cm (+5.1%), 0.84 (+10.5%), 1.41 (+7.2%), 8 of 8. Set 2 of this lift was filmed with a second person in the picture and has no row.",
  },
  /* ROUND FORTY-FIVE, 2026-12-22, build 1000 (e3376485), 1x: the upper body, five sets a lift. Scott
   * filmed sets 1 and 2 of every lift in a jacket and set 5 with a second person in the picture, on
   * purpose, and nothing is left out for that. Seventeen rows: five presses, ten rows (five a side) and
   * bench sets 3 and 4. BENCH SETS 1, 2 AND 5 HAVE NO ROW, on purpose, and the reason is the 11-06
   * row's own: a row scores a SCALE against the sensor, and those three ranges were not made by the
   * blended scale. Set 1 shipped 20.2cm against 37.2 from the hands, whose wrists were lost under the
   * jacket on 256 of 545 frames (a point fault). Set 2 shipped a 3-rep plate reading for a set of 8.
   * Set 5 was read from the plate at its own height (-7.0%). The first two are fixed as rules in
   * 548dd36d (client/src/lib/plate-ruler-read.ts); all five bench sets are pinned as filmed in
   * the-upper-body-of-12-22-holds-until-it-is-filmed-again.test.ts. */
  {
    id: "2026-12-22-bench-press-set-3",
    date: "2026-12-22",
    build: 1000,
    exercise: "Bench Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 3.781505694753 },
      { source: "body_3d", scaleX1000: 2.9533 },
      { source: "depth", scaleX1000: 4.09857 },
      { source: "body_model", scaleX1000: 3.05794 },
      { source: "shoulder_width", scaleX1000: 4.12955 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.32365709071040516, body_3d: 0.29, depth: 0.11, body_model: 0.3, shoulder_width: 0.23 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.23,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-bench-press-v1",
    shippedScaleX1000: 3.9583023863075733,
    reportedRomCm: 35.1,
    sensorRomCm: 37.91,
    liveErrorPct: -8.94,
    notes:
      "Round forty-five, 135x8, set 3, shirt and shorts, 1x on build 1000. OVR all 8 reps 37.91cm, mean 0.77, peak " +
      "1.091. Forge 35.1cm (-7.4%), mean 0.73 (-5.2%), peak 1.09 (-0.1%), 8 of 8. Read from the hands at the blended " +
      "scale: the plate reader ran out of time and reported no moving plate. Sets 1, 2 and 5 have no row (see the note " +
      "above these rows).",
  },
  {
    id: "2026-12-22-bench-press-set-4",
    date: "2026-12-22",
    build: 1000,
    exercise: "Bench Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.879866298214 },
      { source: "body_3d", scaleX1000: 3.31742 },
      { source: "depth", scaleX1000: 3.80277 },
      { source: "body_model", scaleX1000: 2.97047 },
      { source: "shoulder_width", scaleX1000: 3.19573 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.2176971451350592, body_3d: 0.29, depth: 0.11, body_model: 0.3, shoulder_width: 0.307 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.307,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-bench-press-v1",
    shippedScaleX1000: 3.6212838280522766,
    reportedRomCm: 40.2,
    sensorRomCm: 38.8,
    liveErrorPct: 3.91,
    notes:
      "Round forty-five, 135x8, set 4, shirt and shorts, 1x on build 1000. OVR all 8 reps 38.8cm, mean 0.776, peak " +
      "1.081. Forge 40.2cm (+3.6%), mean 0.81 (+4.4%), peak 1.15 (+6.4%), 8 of 8. Read from the hands at the blended " +
      "scale: the plate reader ran out of time and reported no moving plate. Sets 1, 2 and 5 have no row (see the note " +
      "above these rows).",
  },
  {
    id: "2026-12-22-dumbbell-shoulder-press-set-1",
    date: "2026-12-22",
    build: 1000,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.378025418239 },
      { source: "body_3d", scaleX1000: 3.01223 },
      { source: "depth", scaleX1000: 3.82215 },
      { source: "body_model", scaleX1000: 2.57242 },
      { source: "height", scaleX1000: 3.2033 },
      { source: "shoulder_width", scaleX1000: 3.44102 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.08642990385805048, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.122,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 2.892540589228242,
    reportedRomCm: 50.8,
    sensorRomCm: 49.24,
    liveErrorPct: 2.51,
    notes:
      "Round forty-five, 30lb x 8, set 1, in a jacket, 1x on build 1000. OVR (Push Press, 10 reps, the last 8 count on " +
      "Scott's word) 49.24cm, mean 0.914, peak 1.317. Forge 50.8cm (+3.2%), mean 0.94 (+2.8%), peak 1.5 (+13.9%), 8 of " +
      "8.",
  },
  {
    id: "2026-12-22-dumbbell-shoulder-press-set-2",
    date: "2026-12-22",
    build: 1000,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.309735932521 },
      { source: "body_3d", scaleX1000: 2.95349 },
      { source: "depth", scaleX1000: 3.60772 },
      { source: "body_model", scaleX1000: 2.57145 },
      { source: "height", scaleX1000: 2.74423 },
      { source: "shoulder_width", scaleX1000: 3.15876 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09305156744955487, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.143,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 2.8308545371162883,
    reportedRomCm: 54.1,
    sensorRomCm: 50.36,
    liveErrorPct: 6.66,
    notes:
      "Round forty-five, 30lb x 8, set 2, in a jacket, 1x on build 1000. OVR (Push Press, 10 reps, the last 8 count on " +
      "Scott's word) 50.36cm, mean 0.939, peak 1.394. Forge 54.1cm (+7.4%), mean 1.05 (+11.8%), peak 1.62 (+16.2%), 8 " +
      "of 8.",
  },
  {
    id: "2026-12-22-dumbbell-shoulder-press-set-3",
    date: "2026-12-22",
    build: 1000,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.494557391707 },
      { source: "body_3d", scaleX1000: 2.92106 },
      { source: "depth", scaleX1000: 3.75239 },
      { source: "body_model", scaleX1000: 2.66535 },
      { source: "height", scaleX1000: 2.70727 },
      { source: "shoulder_width", scaleX1000: 3.55919 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09088220769224548, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.124,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 2.8874264249056596,
    reportedRomCm: 51.7,
    sensorRomCm: 49.78,
    liveErrorPct: 3.66,
    notes:
      "Round forty-five, 30lb x 8, set 3, shirt and shorts, 1x on build 1000. OVR (Push Press, 11 reps, the last 8 " +
      "count on Scott's word) 49.78cm, mean 0.97, peak 1.446. Forge 51.7cm (+3.9%), mean 0.99 (+2.1%), peak 1.56 " +
      "(+7.9%), 8 of 8.",
  },
  {
    id: "2026-12-22-dumbbell-shoulder-press-set-4",
    date: "2026-12-22",
    build: 1000,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.560605533265 },
      { source: "body_3d", scaleX1000: 3.0171 },
      { source: "depth", scaleX1000: 3.40105 },
      { source: "body_model", scaleX1000: 2.65726 },
      { source: "height", scaleX1000: 3.52392 },
      { source: "shoulder_width", scaleX1000: 3.45001 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.08028367191307262, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.107,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 2.976157002199378,
    reportedRomCm: 52.9,
    sensorRomCm: 50.55,
    liveErrorPct: 4.44,
    notes:
      "Round forty-five, 30lb x 8, set 4, shirt and shorts, 1x on build 1000. OVR (Push Press, 11 reps, the last 8 " +
      "count on Scott's word) 50.55cm, mean 0.89, peak 1.333. Forge 52.9cm (+4.6%), mean 0.93 (+4.5%), peak 1.49 " +
      "(+11.8%), 8 of 8.",
  },
  {
    id: "2026-12-22-dumbbell-shoulder-press-set-5",
    date: "2026-12-22",
    build: 1000,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.551558203731 },
      { source: "body_3d", scaleX1000: 3.19568 },
      { source: "depth", scaleX1000: 3.7046 },
      { source: "body_model", scaleX1000: 2.88486 },
      { source: "height", scaleX1000: 3.76687 },
      { source: "shoulder_width", scaleX1000: 3.8366 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09920969956898804, body_3d: 0.07, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.069,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 3.1096738461866873,
    reportedRomCm: 62.2,
    sensorRomCm: 51.5,
    liveErrorPct: 20.15,
    notes:
      "Round forty-five, 30lb x 8, set 5, a second person in the picture, 1x on build 1000. OVR (Push Press, 10 reps, " +
      "the last 8 count on Scott's word) 51.5cm, mean 0.984, peak 1.481. Forge 62.2cm (+20.8%), mean 1.17 (+18.9%), " +
      "peak 1.58 (+6.7%), 8 of 8. The 3D bone ruler read 3.196 against 2.92 to 3.02 on sets 1 to 4 and the lifter was " +
      "swapped on 203 frames.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-left-set-1",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.90067 },
      { source: "body_3d", scaleX1000: 2.38111 },
      { source: "depth", scaleX1000: 1.65209 },
      { source: "body_model", scaleX1000: 2.47168 },
      { source: "shoulder_width", scaleX1000: 4.08747 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.107,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9122,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.589719069691098,
    reportedRomCm: 43,
    sensorRomCm: 43.5,
    liveErrorPct: -1.14,
    notes:
      "Round forty-five, 70lb x 8, left arm, pair 1, in a jacket, 1x on build 1000. OVR (Pendlay Row; reps under 0.8 " +
      "m/s dropped, the first 8 kept are the right arm, the rest the left) 43.5cm, mean 0.907, peak 1.433. Forge 43cm " +
      "(-1.1%), mean 0.92 (+1.4%), peak 1.46 (+1.9%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-right-set-1",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.90209 },
      { source: "body_3d", scaleX1000: 2.15883 },
      { source: "depth", scaleX1000: 1.75542 },
      { source: "body_model", scaleX1000: 2.30161 },
      { source: "shoulder_width", scaleX1000: 4.10228 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.109,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9122,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.5703448449044837,
    reportedRomCm: 53.5,
    sensorRomCm: 48.7,
    liveErrorPct: 9.86,
    notes:
      "Round forty-five, 70lb x 8, right arm, pair 1, in a jacket, 1x on build 1000. OVR (Pendlay Row; reps under 0.8 " +
      "m/s dropped, the first 8 kept are the right arm, the rest the left) 48.7cm, mean 0.934, peak 1.518. Forge 53.5cm " +
      "(+9.9%), mean 1.02 (+9.2%), peak 1.62 (+6.7%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-left-set-2",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.87731 },
      { source: "body_3d", scaleX1000: 2.37772 },
      { source: "depth", scaleX1000: 2.02668 },
      { source: "body_model", scaleX1000: 2.55031 },
      { source: "shoulder_width", scaleX1000: 4.58204 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.111,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9115,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.5730369909564015,
    reportedRomCm: 44.2,
    sensorRomCm: 45.69,
    liveErrorPct: -3.25,
    notes:
      "Round forty-five, 70lb x 8, left arm, pair 2, in a jacket, 1x on build 1000. OVR (Pendlay Row; reps under 0.8 " +
      "m/s dropped, the first 8 kept are the right arm, the rest the left) 45.69cm, mean 0.943, peak 1.502. Forge " +
      "44.2cm (-3.3%), mean 0.91 (-3.5%), peak 1.31 (-12.8%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-right-set-2",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.90503 },
      { source: "body_3d", scaleX1000: 2.45298 },
      { source: "depth", scaleX1000: 1.56942 },
      { source: "body_model", scaleX1000: 2.4733 },
      { source: "shoulder_width", scaleX1000: 5.04869 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.168,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9123,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.5982326106083087,
    reportedRomCm: 47.4,
    sensorRomCm: 46.13,
    liveErrorPct: 2.77,
    notes:
      "Round forty-five, 70lb x 8, right arm, pair 2, in a jacket, 1x on build 1000. OVR (Pendlay Row; reps under 0.8 " +
      "m/s dropped, the first 8 kept are the right arm, the rest the left) 46.13cm, mean 0.934, peak 1.488. Forge " +
      "47.4cm (+2.8%), mean 1.01 (+8.1%), peak 1.58 (+6.2%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-left-set-3",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.59137 },
      { source: "body_3d", scaleX1000: 2.17427 },
      { source: "depth", scaleX1000: 1.35758 },
      { source: "body_model", scaleX1000: 2.32073 },
      { source: "shoulder_width", scaleX1000: 4.3962 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.138,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9017,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.293180469113666,
    reportedRomCm: 49,
    sensorRomCm: 46.45,
    liveErrorPct: 5.51,
    notes:
      "Round forty-five, 70lb x 8, left arm, pair 3, shirt and shorts, 1x on build 1000. OVR (Pendlay Row; reps under " +
      "0.8 m/s dropped, the first 8 kept are the right arm, the rest the left) 46.45cm, mean 0.954, peak 1.483. Set 3 " +
      "has 16 OVR reps: right 1-8, left scored on 10-16 (rep 9 read 0.63 m/s over 31.9in and is not scored). Forge 49cm " +
      "(+5.5%), mean 0.99 (+3.8%), peak 1.55 (+4.5%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-right-set-3",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.89598 },
      { source: "body_3d", scaleX1000: 2.55824 },
      { source: "depth", scaleX1000: 1.55521 },
      { source: "body_model", scaleX1000: 2.48068 },
      { source: "shoulder_width", scaleX1000: 4.81007 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.173,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9121,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.597687078217414,
    reportedRomCm: 51.7,
    sensorRomCm: 50.32,
    liveErrorPct: 2.77,
    notes:
      "Round forty-five, 70lb x 8, right arm, pair 3, shirt and shorts, 1x on build 1000. OVR (Pendlay Row; reps under " +
      "0.8 m/s dropped, the first 8 kept are the right arm, the rest the left) 50.32cm, mean 0.999, peak 1.586. Set 3 " +
      "has 16 OVR reps: right 1-8, left scored on 10-16 (rep 9 read 0.63 m/s over 31.9in and is not scored). Forge " +
      "51.7cm (+2.7%), mean 1.02 (+2.1%), peak 1.64 (+3.4%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-left-set-4",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.34831 },
      { source: "body_3d", scaleX1000: 1.76519 },
      { source: "depth", scaleX1000: 1.30462 },
      { source: "body_model", scaleX1000: 2.28022 },
      { source: "shoulder_width", scaleX1000: 2.67186 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.083,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.8915,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.0627629921328188,
    reportedRomCm: 53.1,
    sensorRomCm: 47.91,
    liveErrorPct: 10.84,
    notes:
      "Round forty-five, 70lb x 8, left arm, pair 4, shirt and shorts, 1x on build 1000. OVR (Pendlay Row; reps under " +
      "0.8 m/s dropped, the first 8 kept are the right arm, the rest the left) 47.91cm, mean 0.951, peak 1.522. Forge " +
      "53.1cm (+10.8%), mean 1.1 (+15.7%), peak 1.74 (+14.3%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-right-set-4",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.77184 },
      { source: "body_3d", scaleX1000: 2.24082 },
      { source: "depth", scaleX1000: 1.57458 },
      { source: "body_model", scaleX1000: 2.23127 },
      { source: "shoulder_width", scaleX1000: 3.89762 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.059,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9081,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.4570117476172855,
    reportedRomCm: 52.2,
    sensorRomCm: 50.26,
    liveErrorPct: 3.87,
    notes:
      "Round forty-five, 70lb x 8, right arm, pair 4, shirt and shorts, 1x on build 1000. OVR (Pendlay Row; reps under " +
      "0.8 m/s dropped, the first 8 kept are the right arm, the rest the left) 50.26cm, mean 0.949, peak 1.508. Forge " +
      "52.2cm (+3.9%), mean 0.98 (+3.3%), peak 1.49 (-1.2%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-left-set-5",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.79175 },
      { source: "body_3d", scaleX1000: 2.16154 },
      { source: "depth", scaleX1000: 1.77092 },
      { source: "body_model", scaleX1000: 2.32919 },
      { source: "shoulder_width", scaleX1000: 3.78049 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.139,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9088,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.5197975738740426,
    reportedRomCm: 58.7,
    sensorRomCm: 52.1,
    liveErrorPct: 12.68,
    notes:
      "Round forty-five, 70lb x 8, left arm, pair 5, a second person in the picture, 1x on build 1000. OVR (Pendlay " +
      "Row; reps under 0.8 m/s dropped, the first 8 kept are the right arm, the rest the left) 52.1cm, mean 1.008, peak " +
      "1.616. Forge 58.7cm (+12.7%), mean 1.16 (+15.1%), peak 1.65 (+2.1%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-22-single-arm-dumbbell-row-right-set-5",
    date: "2026-12-22",
    build: 1000,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "e3376485",
    candidates: [
      { source: "lidar", scaleX1000: 2.71918 },
      { source: "body_3d", scaleX1000: 2.17658 },
      { source: "depth", scaleX1000: 1.29687 },
      { source: "body_model", scaleX1000: 2.28942 },
      { source: "shoulder_width", scaleX1000: 4.7891 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.06, body_3d: 0.196, depth: 0.85, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.139,
    lidarReadAt: "feet",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9063,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.4058957301665833,
    reportedRomCm: 50,
    sensorRomCm: 48.07,
    liveErrorPct: 4.03,
    notes:
      "Round forty-five, 70lb x 8, right arm, pair 5, a second person in the picture, 1x on build 1000. OVR (Pendlay " +
      "Row; reps under 0.8 m/s dropped, the first 8 kept are the right arm, the rest the left) 48.07cm, mean 0.976, " +
      "peak 1.524. Forge 50cm (+4.0%), mean 0.97 (-0.6%), peak 1.53 (+0.4%), 8 of 8. At the working hand's scale.",
  },
  // ROUND FORTY-SIX, 2026-12-28: four sets each of Back Squat 135x5 and Romanian Deadlift 135x8 on build
  // 1016 at 1x, all from one spot. LiDAR led every take and read the athlete 1.9 to 2.2m away on the takes
  // whose scan saw 5-6% floor and 3.7 to 4.2m on the takes whose scan saw none; its own depth at the feet
  // read 2.7 to 2.9m. The four box jump sets of the day are in the fixture with no row here.
  {
    id: "2026-12-28-back-squat-set-1",
    date: "2026-12-28",
    build: 1016,
    exercise: "Back Squat",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 2.737277094815 },
      { source: "body_3d", scaleX1000: 3.81172 },
      { source: "depth", scaleX1000: 3.51343 },
      { source: "body_model", scaleX1000: 3.19502 },
      { source: "height", scaleX1000: 3.11069 },
      { source: "shoulder_width", scaleX1000: 4.05776 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.08402676977044957, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.42033098330765517 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.036,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-back-squat-v2",
    lidarFeetDepthOverDistance: 1.4251,
    bodyModel: { scaleX1000: 3.849819196098626, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    plateRuler: { romCm: 71.7, reps: 4, repSpread: 0.035, followedShare: 0.929 },
    shippedScaleX1000: 3.111621346661836,
    reportedRomCm: 64.6,
    sensorRomCm: 73.3,
    liveErrorPct: -2.18,
    notes:
      "Round forty-six, 135x5, set 1, 1x on build 1016. OVR 73.3cm, mean 0.694, peak 1.01. Forge 64.6cm (-11.9%), mean " +
      "0.63 (-9.2%), peak 0.9 (-10.9%), 5 of 5. As filmed the floor scan saw 6% floor and LiDAR led at 1.976m where its " +
      "own depth at the feet read 2.816m.",
  },
  {
    id: "2026-12-28-back-squat-set-2",
    date: "2026-12-28",
    build: 1016,
    exercise: "Back Squat",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 4.38895 },
      { source: "body_3d", scaleX1000: 3.58081 },
      { source: "depth", scaleX1000: 3.58706 },
      { source: "body_model", scaleX1000: 3.1619 },
      { source: "height", scaleX1000: 3.05903 },
      { source: "shoulder_width", scaleX1000: 3.8869 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12118974850006264, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.41483578905067087 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.035,
    lidarLens: "wide",
    lidarSceneReadOnTheFeet: true,
    bodyModel: { scaleX1000: 3.6822365620244613, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    plateRuler: { romCm: 73.5, reps: 5, repSpread: 0.114, followedShare: 0.869 },
    shippedScaleX1000: 3.836734716727267,
    reportedRomCm: 82.4,
    sensorRomCm: 73.1,
    liveErrorPct: 0.55,
    notes:
      "Round forty-six, 135x5, set 2, 1x on build 1016. OVR 73.1cm, mean 0.716, peak 1.038. Forge 82.4cm (+12.7%), mean " +
      "0.83 (+15.9%), peak 1.19 (+14.6%), 5 of 5. As filmed the floor scan saw no floor and LiDAR led from the scene's " +
      "depth, 3.66m, read before the athlete stood there.",
  },
  {
    id: "2026-12-28-back-squat-set-3",
    date: "2026-12-28",
    build: 1016,
    exercise: "Back Squat",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 2.49140543583 },
      { source: "body_3d", scaleX1000: 4.07917 },
      { source: "depth", scaleX1000: 4.00428 },
      { source: "body_model", scaleX1000: 3.77342 },
      { source: "height", scaleX1000: 3.61237 },
      { source: "shoulder_width", scaleX1000: 4.35357 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.09808518353261395, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.42005306562601286 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.046,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-back-squat-v2",
    lidarFeetDepthOverDistance: 1.5387,
    bodyModel: { scaleX1000: 3.925791894661115, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    plateRuler: { romCm: 72.3, reps: 3, repSpread: 0.084, followedShare: 0.796 },
    shippedScaleX1000: 2.8953108456160974,
    reportedRomCm: 55.8,
    sensorRomCm: 74.32,
    liveErrorPct: -2.72,
    notes:
      "Round forty-six, 135x5, set 3, 1x on build 1016. OVR 74.32cm, mean 0.804, peak 1.208. Forge 55.8cm (-24.9%), " +
      "mean 0.62 (-22.9%), peak 0.91 (-24.7%), 5 of 5. As filmed the floor scan saw 6% floor and LiDAR led at 1.875m " +
      "where its own depth at the feet read 2.885m.",
  },
  {
    id: "2026-12-28-back-squat-set-4",
    date: "2026-12-28",
    build: 1016,
    exercise: "Back Squat",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 4.6388 },
      { source: "body_3d", scaleX1000: 3.73131 },
      { source: "depth", scaleX1000: 3.68264 },
      { source: "body_model", scaleX1000: 3.40942 },
      { source: "height", scaleX1000: 3.40019 },
      { source: "shoulder_width", scaleX1000: 4.09145 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12190723499627708, body_3d: 0.2, depth: 0.8, body_model: 0.3, height: 0.18, shoulder_width: 0.39386952619871307 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.042,
    lidarLens: "wide",
    lidarSceneReadOnTheFeet: true,
    bodyModel: { scaleX1000: 3.756811933677499, uncertaintyFraction: 0.08 },
    plateRodeWithHands: true,
    plateRuler: { romCm: 72.7, reps: 5, repSpread: 0.107, followedShare: 0.889 },
    shippedScaleX1000: 4.083219103138956,
    reportedRomCm: 85.2,
    sensorRomCm: 73.41,
    liveErrorPct: -0.97,
    notes:
      "Round forty-six, 135x5, set 4, 1x on build 1016. OVR 73.41cm, mean 0.764, peak 1.086. Forge 85.2cm (+16.1%), " +
      "mean 0.9 (+17.8%), peak 1.29 (+18.8%), 5 of 5. As filmed the floor scan saw no floor and LiDAR led from the " +
      "scene's depth, 3.83m, read before the athlete stood there.",
  },
  {
    id: "2026-12-28-romanian-deadlift-set-1",
    date: "2026-12-28",
    build: 1016,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 4.93303 },
      { source: "body_3d", scaleX1000: 3.45902 },
      { source: "depth", scaleX1000: 3.84798 },
      { source: "shoulder_width", scaleX1000: 4.45157 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12179137886903768, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.105,
    lidarLens: "wide",
    lidarSceneReadOnTheFeet: true,
    bodyModel: { scaleX1000: 3.3227348339685414, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    plateRuler: { romCm: 49.7, reps: 8, repSpread: 0.119, followedShare: 0.732 },
    shippedScaleX1000: 4.756401281443124,
    reportedRomCm: 57.9,
    sensorRomCm: 48.77,
    liveErrorPct: 1.91,
    notes:
      "Round forty-six, 135x8, set 1, 1x on build 1016. OVR (Deadlift on the OVR, all 8 reps) 48.77cm, mean 0.68, peak " +
      "1.177. Forge 57.9cm (+18.7%), mean 0.77 (+13.2%), peak 1.29 (+9.6%), 8 of 8. As filmed the floor scan saw no " +
      "floor and LiDAR led from the scene's depth, 4.04m, read before the athlete stood there.",
  },
  {
    id: "2026-12-28-romanian-deadlift-set-2",
    date: "2026-12-28",
    build: 1016,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 4.80955 },
      { source: "body_3d", scaleX1000: 3.46499 },
      { source: "depth", scaleX1000: 3.88027 },
      { source: "shoulder_width", scaleX1000: 4.31122 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12266187896631249, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.102,
    lidarLens: "wide",
    lidarSceneReadOnTheFeet: true,
    bodyModel: { scaleX1000: 3.3184398947949445, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: false,
    plateRuler: { romCm: 50, reps: 6, repSpread: 0.089, followedShare: 0.908 },
    shippedScaleX1000: 4.625083644454707,
    reportedRomCm: 59.6,
    sensorRomCm: 48.39,
    liveErrorPct: 3.33,
    notes:
      "Round forty-six, 135x8, set 2, 1x on build 1016. OVR (Deadlift on the OVR, all 8 reps) 48.39cm, mean 0.699, peak " +
      "1.225. Forge 59.6cm (+23.2%), mean 0.88 (+25.9%), peak 1.49 (+21.6%), 8 of 8. As filmed the floor scan saw no " +
      "floor and LiDAR led from the scene's depth, 4m, read before the athlete stood there.",
  },
  {
    id: "2026-12-28-romanian-deadlift-set-3",
    date: "2026-12-28",
    build: 1016,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "lidar", scaleX1000: 5.07421 },
      { source: "body_3d", scaleX1000: 3.57112 },
      { source: "depth", scaleX1000: 4.05982 },
      { source: "shoulder_width", scaleX1000: 4.36467 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12129682809500042, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.118,
    lidarLens: "wide",
    lidarSceneReadOnTheFeet: true,
    bodyModel: { scaleX1000: 3.368302716833344, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    plateRuler: { romCm: 49.3, reps: 8, repSpread: 0.143, followedShare: 0.792 },
    shippedScaleX1000: 4.815252428929755,
    reportedRomCm: 52.3,
    sensorRomCm: 48.07,
    liveErrorPct: 2.56,
    notes:
      "Round forty-six, 135x8, set 3, 1x on build 1016. OVR (Deadlift on the OVR, all 8 reps) 48.07cm, mean 0.661, peak " +
      "1.154. Forge 52.3cm (+8.8%), mean 0.8 (+21.0%), peak 1.35 (+17.0%), 8 of 8. As filmed the floor scan saw no " +
      "floor and LiDAR led from the scene's depth, 4.16m, read before the athlete stood there.",
  },
  {
    id: "2026-12-28-romanian-deadlift-set-4",
    date: "2026-12-28",
    build: 1016,
    exercise: "Romanian Deadlift",
    filmedOnCommit: "4a6ad5ae",
    candidates: [
      { source: "plate", scaleX1000: 3.8462 },
      { source: "lidar", scaleX1000: 2.720081919307 },
      { source: "body_3d", scaleX1000: 3.41732 },
      { source: "depth", scaleX1000: 4.61396 },
      { source: "shoulder_width", scaleX1000: 4.2551 },
    ],
    uncertaintiesAsFilmed: { plate: 0.08408828195392086, lidar: 0.17769818007805535, body_3d: 0.09, depth: 0.3, shoulder_width: 0.16 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.106,
    lidarReadAt: "pose_depth",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-romanian-deadlift-v2",
    lidarFeetDepthOverDistance: 1.2113,
    plateMeanCoreMlConfidence: 0.92,
    bodyModel: { scaleX1000: 3.2491953463289387, uncertaintyFraction: 0.08 },
    bodyModelVotedAsFilmed: true,
    plateRodeWithHands: true,
    plateJoinedAsFilmed: { beforeX1000: 3.2842855094461116, afterX1000: 3.4555864723510843 },
    plateRuler: { romCm: 0, reps: 0, repSpread: null, followedShare: 0.433 },
    shippedScaleX1000: 3.4555864723510843,
    reportedRomCm: 47.9,
    sensorRomCm: 47.69,
    liveErrorPct: 3.82,
    notes:
      "Round forty-six, 135x8, set 4, 1x on build 1016. OVR (Deadlift on the OVR, all 8 reps) 47.69cm, mean 0.629, peak " +
      "1.073. Forge 47.9cm (+0.4%), mean 0.61 (-3.0%), peak 1.01 (-5.9%), 8 of 8. As filmed the floor scan saw 5% floor " +
      "and LiDAR led at 2.243m where its own depth at the feet read 2.717m.",
  },
  // ROUND FORTY-SEVEN, 2026-12-29: five Dumbbell Shoulder Press sets and ten Single-Arm Dumbbell Row takes on
  // build 1020 at 1x, filmed into low sun through an open door on purpose (sets 1-2 of each in a jacket).
  // The five Bench Press sets of the day have no row: their saved ranges (-46.0 / +57.5 / -64.9 / -58.0 /
  // -36.6%) were not made by the blended scale. The shared detector could not see the plate in the haze, so
  // the hands read every set, two of them at 3 reps of 8 and three at a third to two thirds of the travel.
  // The scale each would need (5.3 to 6.4) is above every ruler on the take.
  {
    id: "2026-12-29-dumbbell-shoulder-press-set-1",
    date: "2026-12-29",
    build: 1020,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.523509473418 },
      { source: "body_3d", scaleX1000: 3.07784 },
      { source: "depth", scaleX1000: 3.70589 },
      { source: "body_model", scaleX1000: 2.7274 },
      { source: "height", scaleX1000: 3.88996 },
      { source: "shoulder_width", scaleX1000: 4.13091 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.1940259414273619, body_3d: 0.08, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.129,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 3.0587690793477957,
    reportedRomCm: 51.6,
    sensorRomCm: 50.29,
    liveErrorPct: 2.53,
    notes:
      "Round forty-seven, 30lb x 8, set 1, in a jacket, filmed into low sun through an open door, 1x on build 1020. OVR " +
      "(Push Press, the last 8 reps count on Scott's word) 50.29cm, mean 1.011, peak 1.488. Forge 51.6cm (+2.6%), mean " +
      "1.08 (+6.8%), peak 1.65 (+10.9%), 8 of 8.",
  },
  {
    id: "2026-12-29-dumbbell-shoulder-press-set-2",
    date: "2026-12-29",
    build: 1020,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.20108 },
      { source: "body_3d", scaleX1000: 2.42797 },
      { source: "depth", scaleX1000: 3.25638 },
      { source: "body_model", scaleX1000: 2.26921 },
      { source: "height", scaleX1000: 3.01864 },
      { source: "shoulder_width", scaleX1000: 3.05743 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.14893488055197557, body_3d: 0.08, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.077,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    shippedScaleX1000: 2.3981256927661128,
    reportedRomCm: 63,
    sensorRomCm: 50.8,
    liveErrorPct: 23.94,
    notes:
      "Round forty-seven, 30lb x 8, set 2, in a jacket, filmed into low sun through an open door, 1x on build 1020. OVR " +
      "(Push Press, the last 8 reps count on Scott's word) 50.8cm, mean 1.071, peak 1.581. Forge 63cm (+24.0%), mean " +
      "1.33 (+24.2%), peak 2.01 (+27.1%), 8 of 8. LiDAR's distance is its own depth at the feet (a thin floor scan), " +
      "with no learned version.",
  },
  {
    id: "2026-12-29-dumbbell-shoulder-press-set-3",
    date: "2026-12-29",
    build: 1020,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.5652 },
      { source: "body_3d", scaleX1000: 2.74474 },
      { source: "depth", scaleX1000: 3.41397 },
      { source: "body_model", scaleX1000: 2.54071 },
      { source: "height", scaleX1000: 3.05169 },
      { source: "shoulder_width", scaleX1000: 3.46467 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.21186945077847416, body_3d: 0.08, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.104,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    shippedScaleX1000: 2.7321713636034017,
    reportedRomCm: 47.6,
    sensorRomCm: 50.7,
    liveErrorPct: -6.14,
    notes:
      "Round forty-seven, 30lb x 8, set 3, filmed into low sun through an open door, 1x on build 1020. OVR (Push Press, " +
      "the last 8 reps count on Scott's word) 50.7cm, mean 1.051, peak 1.565. Forge 47.6cm (-6.1%), mean 0.99 (-5.8%), " +
      "peak 1.51 (-3.5%), 8 of 8. LiDAR's distance is its own depth at the feet (a thin floor scan), with no learned " +
      "version.",
  },
  {
    id: "2026-12-29-dumbbell-shoulder-press-set-4",
    date: "2026-12-29",
    build: 1020,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.40994 },
      { source: "body_3d", scaleX1000: 2.56431 },
      { source: "depth", scaleX1000: 3.73173 },
      { source: "body_model", scaleX1000: 2.38514 },
      { source: "height", scaleX1000: 3.35988 },
      { source: "shoulder_width", scaleX1000: 3.39276 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.18640861180148488, body_3d: 0.08, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.066,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    shippedScaleX1000: 2.5621698452795667,
    reportedRomCm: 57.2,
    sensorRomCm: 52.83,
    liveErrorPct: 8.19,
    notes:
      "Round forty-seven, 30lb x 8, set 4, filmed into low sun through an open door, 1x on build 1020. OVR (Push Press, " +
      "the last 8 reps count on Scott's word) 52.83cm, mean 0.979, peak 1.491. Forge 57.2cm (+8.3%), mean 0.95 (-3.0%), " +
      "peak 1.53 (+2.6%), 8 of 8. LiDAR's distance is its own depth at the feet (a thin floor scan), with no learned " +
      "version.",
  },
  {
    id: "2026-12-29-dumbbell-shoulder-press-set-5",
    date: "2026-12-29",
    build: 1020,
    exercise: "Dumbbell Shoulder Press",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.544181700152 },
      { source: "body_3d", scaleX1000: 2.37951 },
      { source: "depth", scaleX1000: 3.70073 },
      { source: "body_model", scaleX1000: 2.40884 },
      { source: "height", scaleX1000: 2.90408 },
      { source: "shoulder_width", scaleX1000: 3.19321 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.13638031717147647, body_3d: 0.08, depth: 0.8, body_model: 0.3, height: 0.42, shoulder_width: 0.8 },
    heightRulerVotedAsFilmed: true,
    shoulderSpanSpreadFraction: 0.102,
    lidarReadAt: "over_the_feet",
    lidarLens: "wide",
    lidarVersionAsFilmed: "lidar-dumbbell-shoulder-press-v2",
    shippedScaleX1000: 2.528741464780173,
    reportedRomCm: 54.6,
    sensorRomCm: 50.96,
    liveErrorPct: 2.26,
    notes:
      "Round forty-seven, 30lb x 8, set 5, filmed into low sun through an open door, 1x on build 1020. OVR (Push Press, " +
      "the last 8 reps count on Scott's word) 50.96cm, mean 1.129, peak 1.677. Forge 54.6cm (+7.1%), mean 1.16 (+2.7%), " +
      "peak 1.77 (+5.5%), 8 of 8.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-right-set-1",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.89961 },
      { source: "body_3d", scaleX1000: 2.88672 },
      { source: "depth", scaleX1000: 1.86393 },
      { source: "body_model", scaleX1000: 2.83707 },
      { source: "shoulder_width", scaleX1000: 5.75673 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.14453465893979464, body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.173,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9122,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.618057697954942,
    reportedRomCm: 42.7,
    sensorRomCm: 45.53,
    liveErrorPct: -6.16,
    notes:
      "Round forty-seven, 70lb x 8, right arm, take 1 (pair 1), in a jacket, filmed into low sun through an open door, " +
      "1x on build 1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 45.53cm, mean 0.966, peak " +
      "1.518. Forge 42.7cm (-6.2%), mean 0.91 (-5.8%), peak 1.3 (-14.4%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-left-set-1",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "body_3d", scaleX1000: 1.98694 },
      { source: "depth", scaleX1000: 1.95305 },
      { source: "body_model", scaleX1000: 2.28403 },
      { source: "shoulder_width", scaleX1000: 3.9614 },
      { source: "lidar", scaleX1000: 0.534764665807 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25, lidar: 0.12 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.092,
    lidarReadAt: "scene",
    lidarLens: "wide",
    workingHandScaleRatio: 0.5237,
    workingHandScaleAppliedAsFilmed: true,
    workingHandAtAgreedScale: { halfShoulderM: 0.219, lidarDistanceM: 0.46, near: true },
    shippedScaleX1000: 1.0866405672799488,
    reportedRomCm: 23.9,
    sensorRomCm: 48.01,
    liveErrorPct: 0.88,
    notes:
      "Round forty-seven, 70lb x 8, left arm, take 2 (pair 1), in a jacket, filmed into low sun through an open door, " +
      "1x on build 1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 48.01cm, mean 1.001, peak " +
      "1.595. Forge 23.9cm (-50.2%), mean 0.49 (-51.0%), peak 0.76 (-52.4%), 8 of 8. The floor scan saw no floor; LiDAR " +
      "read the scene at 0.46m, overwatch let it go, and build 1020 still worked out the hand's scale from that " +
      "distance (ratio 0.5237). The phone now uses the distance the agreed scale implies (2026-12-29, " +
      "bodyDistanceForHand); the live replay does the same.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-right-set-2",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 3.48409 },
      { source: "body_3d", scaleX1000: 2.73728 },
      { source: "depth", scaleX1000: 2.08093 },
      { source: "body_model", scaleX1000: 2.8674 },
      { source: "shoulder_width", scaleX1000: 5.69812 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.129218675525118, body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.164,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9269,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.969848782741656,
    reportedRomCm: 45.8,
    sensorRomCm: 46.23,
    liveErrorPct: -0.9,
    notes:
      "Round forty-seven, 70lb x 8, right arm, take 3 (pair 2), in a jacket, filmed into low sun through an open door, " +
      "1x on build 1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 46.23cm, mean 0.97, peak 1.529. " +
      "Forge 45.8cm (-0.9%), mean 0.93 (-4.1%), peak 1.48 (-3.2%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-left-set-2",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "body_3d", scaleX1000: 2.33013 },
      { source: "depth", scaleX1000: 1.27879 },
      { source: "body_model", scaleX1000: 2.22953 },
      { source: "shoulder_width", scaleX1000: 4.0153 },
      { source: "lidar", scaleX1000: 0.790521679888 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25, lidar: 0.12 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.09,
    lidarReadAt: "scene",
    lidarLens: "wide",
    workingHandScaleRatio: 0.6778,
    workingHandScaleAppliedAsFilmed: true,
    workingHandAtAgreedScale: { halfShoulderM: 0.219, lidarDistanceM: 0.68, near: true },
    shippedScaleX1000: 1.529366681904577,
    reportedRomCm: 31.1,
    sensorRomCm: 46.96,
    liveErrorPct: 4.87,
    notes:
      "Round forty-seven, 70lb x 8, left arm, take 4 (pair 2), in a jacket, filmed into low sun through an open door, " +
      "1x on build 1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 46.96cm, mean 0.968, peak " +
      "1.542. Forge 31.1cm (-33.8%), mean 0.65 (-32.9%), peak 1.03 (-33.2%), 8 of 8. The floor scan saw no floor; LiDAR " +
      "read the scene at 0.68m, overwatch let it go, and build 1020 still worked out the hand's scale from that " +
      "distance (ratio 0.6778). The phone now uses the distance the agreed scale implies (2026-12-29, " +
      "bodyDistanceForHand); the live replay does the same.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-right-set-3",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 3.28355 },
      { source: "body_3d", scaleX1000: 3.16551 },
      { source: "depth", scaleX1000: 1.62884 },
      { source: "body_model", scaleX1000: 3.13074 },
      { source: "shoulder_width", scaleX1000: 6.4258 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.11661903789690602, body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.157,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9224,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.968748133923917,
    reportedRomCm: 42.3,
    sensorRomCm: 44.83,
    liveErrorPct: -5.58,
    notes:
      "Round forty-seven, 70lb x 8, right arm, take 5 (pair 3), filmed into low sun through an open door, 1x on build " +
      "1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 44.83cm, mean 0.966, peak 1.521. Forge " +
      "42.3cm (-5.6%), mean 0.92 (-4.8%), peak 1.3 (-14.5%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-left-set-3",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "body_3d", scaleX1000: 2.10835 },
      { source: "depth", scaleX1000: 1.44412 },
      { source: "body_model", scaleX1000: 2.29011 },
      { source: "shoulder_width", scaleX1000: 3.73204 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.116,
    shippedScaleX1000: 2.137620124156763,
    reportedRomCm: 48.4,
    sensorRomCm: 48.99,
    liveErrorPct: -1.09,
    notes:
      "Round forty-seven, 70lb x 8, left arm, take 6 (pair 3), filmed into low sun through an open door, 1x on build " +
      "1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 48.99cm, mean 1.015, peak 1.62. Forge " +
      "48.4cm (-1.2%), mean 0.92 (-9.4%), peak 1.51 (-6.8%), 8 of 8. No LiDAR reading (the floor scan timed out and the " +
      "scene gave none), so the take is at the body's scale.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-right-set-4",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.86338 },
      { source: "body_3d", scaleX1000: 2.50749 },
      { source: "depth", scaleX1000: 2.1636 },
      { source: "body_model", scaleX1000: 2.42111 },
      { source: "shoulder_width", scaleX1000: 4.98153 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.12701284910575306, body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.151,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    workingHandScaleRatio: 0.9111,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.4744018507859864,
    reportedRomCm: 49.8,
    sensorRomCm: 46.08,
    liveErrorPct: 8.1,
    notes:
      "Round forty-seven, 70lb x 8, right arm, take 7 (pair 4), filmed into low sun through an open door, 1x on build " +
      "1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 46.08cm, mean 0.994, peak 1.564. Forge " +
      "49.8cm (+8.1%), mean 0.45 (-54.7%), peak 0.74 (-52.7%), 4 of 8. At the working hand's scale. A second person was " +
      "in the picture on 197 frames and the trace has a 2.0s hole: 4 reps saved, and the OVR has 7 right-arm reps at or " +
      "over 0.8 m/s for this pair.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-left-set-4",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "body_3d", scaleX1000: 1.96985 },
      { source: "depth", scaleX1000: 1.25683 },
      { source: "body_model", scaleX1000: 2.62819 },
      { source: "shoulder_width", scaleX1000: 3.26865 },
      { source: "lidar", scaleX1000: 0.744020404601 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.196, depth: 0.9, body_model: 0.43339277037833046, shoulder_width: 0.25, lidar: 0.12 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.1,
    lidarReadAt: "scene",
    lidarLens: "wide",
    workingHandScaleRatio: 0.6577,
    workingHandScaleAppliedAsFilmed: true,
    workingHandAtAgreedScale: { halfShoulderM: 0.219, lidarDistanceM: 0.64, near: true },
    shippedScaleX1000: 1.6185148461913135,
    reportedRomCm: 37.4,
    sensorRomCm: 48.51,
    liveErrorPct: 26.79,
    notes:
      "Round forty-seven, 70lb x 8, left arm, take 8 (pair 4), filmed into low sun through an open door, 1x on build " +
      "1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 48.51cm, mean 0.989, peak 1.584. Forge " +
      "37.4cm (-22.9%), mean 0.75 (-24.2%), peak 1.2 (-24.2%), 8 of 8. The floor scan saw no floor; LiDAR read the " +
      "scene at 0.64m, overwatch let it go, and build 1020 still worked out the hand's scale from that distance (ratio " +
      "0.6577). The phone now uses the distance the agreed scale implies (2026-12-29, bodyDistanceForHand); the live " +
      "replay does the same.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-right-set-5",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "lidar", scaleX1000: 2.5024 },
      { source: "body_3d", scaleX1000: 2.22694 },
      { source: "depth", scaleX1000: 1.86651 },
      { source: "body_model", scaleX1000: 2.53721 },
      { source: "shoulder_width", scaleX1000: 4.10742 },
    ],
    uncertaintiesAsFilmed: { lidar: 0.2642609776715772, body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.105,
    lidarReadAt: "feet_depth",
    lidarLens: "wide",
    workingHandScaleRatio: 0.8982,
    workingHandScaleAppliedAsFilmed: true,
    shippedScaleX1000: 2.1212543722106134,
    reportedRomCm: 44.8,
    sensorRomCm: 48.55,
    liveErrorPct: -7.69,
    notes:
      "Round forty-seven, 70lb x 8, right arm, take 9 (pair 5), filmed into low sun through an open door, 1x on build " +
      "1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 48.55cm, mean 1.0, peak 1.573. Forge 44.8cm " +
      "(-7.7%), mean 0.88 (-12.0%), peak 1.38 (-12.3%), 8 of 8. At the working hand's scale.",
  },
  {
    id: "2026-12-29-single-arm-dumbbell-row-left-set-5",
    date: "2026-12-29",
    build: 1020,
    exercise: "Single-Arm Dumbbell Row",
    filmedOnCommit: "90294cbc",
    candidates: [
      { source: "body_3d", scaleX1000: 2.06842 },
      { source: "depth", scaleX1000: 1.58492 },
      { source: "body_model", scaleX1000: 2.73564 },
      { source: "shoulder_width", scaleX1000: 3.49647 },
      { source: "lidar", scaleX1000: 0.825397636354 },
    ],
    uncertaintiesAsFilmed: { body_3d: 0.196, depth: 0.9, body_model: 0.3, shoulder_width: 0.25, lidar: 0.12 },
    heightRulerVotedAsFilmed: false,
    shoulderSpanSpreadFraction: 0.124,
    lidarReadAt: "scene",
    lidarLens: "wide",
    workingHandScaleRatio: 0.6914,
    workingHandScaleAppliedAsFilmed: true,
    workingHandAtAgreedScale: { halfShoulderM: 0.219, lidarDistanceM: 0.71, near: true },
    shippedScaleX1000: 1.81555455489269,
    reportedRomCm: 42.5,
    sensorRomCm: 50.01,
    liveErrorPct: 33.67,
    notes:
      "Round forty-seven, 70lb x 8, left arm, take 10 (pair 5), filmed into low sun through an open door, 1x on build " +
      "1020. OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first) 50.01cm, mean 1.011, peak 1.62. Forge " +
      "42.5cm (-15.0%), mean 0.86 (-14.9%), peak 1.33 (-17.9%), 8 of 8. The floor scan saw no floor; LiDAR read the " +
      "scene at 0.71m, overwatch let it go, and build 1020 still worked out the hand's scale from that distance (ratio " +
      "0.6914). The phone now uses the distance the agreed scale implies (2026-12-29, bodyDistanceForHand); the live " +
      "replay does the same.",
  },
];

/* ROUND THIRTY SET 4, 2026-11-30: the Back Squat's heightRulerUncertainty 0.17 -> 0.18 (RULE #7). Today's
 * take -7.21 -> -7.11; the 17 squat rows average 2.96% -> 3.31%. No other lift moves. */

/* THE ROUND-THIRTY MOVE, 2026-11-30 (set 2 on build 886, the first bar lifts with LiDAR; RULE #7):
 * the Back Squat's heightRulerUncertainty 0.16 -> 0.17 and the Romanian Deadlift's
 * body3DCorrectedUncertainty 0.15 -> 0.14. Each moves its own take closer (squat -2.05 -> -1.92
 * after the two LiDAR fixes; RDL +2.54 -> +2.27) and costs the earlier takes a little: the 17
 * squat rows go from an average 2.73% to 2.96% (7 closer, 10 further), the 16 RDL rows from 7.06%
 * to 7.16% (7 closer, 9 further). No row of any other lift moves. Today's two takes are NOT rows:
 * this ledger has no LiDAR candidate yet, and their fixtures replay in
 * client/src/lib/lidar-reads-the-feet-where-the-lift-is.test.ts. */

/* THE ROUND-EIGHT MOVE, 2026-11-05: a RULE, and it touches NO scale number on any row.
 * summarizeTrackedSet's direction rule had the trace's polarity backwards from 2026-09-30 to
 * 2026-11-05 -- a larger y is LOWER, and the rule read a rise in y as the bar going up -- so every
 * native take reported its LOWERING as its lift (the-concentric-is-the-way-up.test.ts). This
 * ledger replays SCALE, which is direction-agnostic (a range of motion is the same magnitude either
 * way round), so every liveErrorPct here is unchanged by the fix and every scale change rounds six
 * and seven made (the plate's MAD-to-sigma, the confidence floor, the three set-3 rows above)
 * stands. Every VELOCITY figure quoted in the notes on these rows -- means, peaks, the windows and
 * caps fitted to them in rounds four through seven -- was read off the descent and is re-stated in
 * docs/camera-tracking-notes.md "Round eight". The velocity overrides fitted on the descent
 * (bench 0.03 / 200 / 1.6, press 0.12, RDL cap 2.5) are gone from FITTED_OVERRIDES; the squat
 * carries the first drive window fitted on an actual drive (0.02).
 *
 * THE SEVENTH MOVE, 2026-10-31 (round seven): ONE SMALL STEP ON EACH OF THE THREE LIFTS FILMED
 * ON 10-30, which is Scott's standing instruction for this loop ("change something on all lifts
 * after this round ... until we get to 0% I want to keep making small adjustments on everything").
 * Round six shipped two SHARED mechanism fixes, so the bench improved, the row moved only as a
 * side effect and the PRESS came out worse than it went in -- which is what this round answers.
 *
 *   BENCH PRESS, its own `maxPeakToMeanRatio` 2.0 -> 1.6. A peak cap, so it moves no ledger row
 *   (the ledger replays SCALE). Re-swept because the set-mean fix changed what a peak-to-mean
 *   ratio is and so voided round four's own rejection of 1.6: on the six bench takes with a
 *   sensor peak the bias goes +8.5% -> +3.8%, median |err| 9.45 -> 5.40, and the SPREAD is at its
 *   own minimum (24.3 -> 20.4 points); 1.5 and 1.4 buy the last of the bias by paying it back in
 *   spread, so they are the next steps and not this one. On all ten stored bench takes the reps,
 *   the range of motion and the set mean are identical at 1.6 and at 2.0.
 *
 *   BARBELL SHOULDER PRESS, its own `driveOnsetFraction` 0.08 -> 0.12. Also a window, so no
 *   ledger row moves. Round five's 0.08 was fitted against the pre-fix mean, where narrowing the
 *   window moved only the denominator; with both sums from the drive window the press reads low
 *   at 0.08 on all three 10-30 sets AND the 10-02 fixture, and 0.12 weakly dominates 0.08 and
 *   0.10 -- no take of the four is worse at it than at either. Bias -4.4% -> -1.6%, median |err|
 *   5.20 -> 1.85, spread 5.2 -> 2.7. Rep counts unchanged at every value.
 *
 *   PENDLAY ROW, and every lift, through a shared RULE rather than a number: the plate's box
 *   uncertainty is FLOORED by the band its own take-mean detection confidence earned on the 41
 *   held-out val images. Measured the same day on the same 77 plate boxes the pooled MAD comes
 *   from: conf >= 0.55 reads sigma 0.075 over 53 boxes, conf < 0.55 reads 0.211 over 24, and the
 *   step sits between the 0.40-0.55 and 0.55-0.70 bins in the plate class AND in all 145 boxes,
 *   so the split is read off the measurement rather than off this ledger. The 10-30 row's set 3
 *   is the only row below it (six plate frames at 0.44 take-mean confidence, stating the same
 *   0.084 as the bench take beside it whose plate held 205 frames at 0.93): **22.68% -> 20.79%,
 *   1 better, 0 worse, 19 unchanged.** A FLOOR, never a substitution -- the confident bin's 0.075
 *   is inside its own noise over 53 boxes, and tightening the one ruler that already dominates
 *   every blend it joins on that evidence is not a step this corpus supports; costed as a
 *   two-sided band it is 1 better and 3 WORSE. A detector property, like the pooled MAD, so it is
 *   shared across all 270 identities and FITTED_OVERRIDES is untouched by it.
 *
 * Every row with a plate in its vote now carries `plateMeanCoreMlConfidence`, read off the raw
 * exports' `objectDetection.avgCoreMlConfidence`, which is what makes the rule replayable on
 * takes filmed long before it existed rather than only on the next one.
 */

/* THE SIXTH MOVE, 2026-10-31 (round six): a STATISTIC corrected, not a number fitted.
 * `COREML_BOX_LONG_EDGE_UNCERTAINTY` was the detector's relative MAD (0.056) handed straight to
 * an inverse-variance blend, which needs a SIGMA -- so the plate's weight was overstated by
 * 1.4826^2 = 2.2x, 12.1 times a body ruler's where the measurement supports 5.7. Converting it
 * (MAD / 0.6745 = 0.083) moves the THREE rows whose plate actually joined the cluster and no
 * others: bench set 1 +3.21 -> +2.20, bench set 3 +5.52 -> +3.58, row set 3 +23.21 -> +22.68.
 * Seventeen rows unchanged, NONE worse. Found on the bench's set 3, whose plate had done nothing
 * wrong: 205 frames at 0.60-1.00 confidence, aspect 0.93, and a box 7.3% small -- 1.26 sigma of
 * what the constant states. An ordinary draw carrying 86% of the blend, which is the finding.
 *
 * THE FIFTH MOVE, 2026-10-31 (round six): the SET mean sums the DRIVE window's distance rather
 * than the whole phase's. Not a scale number, so no row's liveErrorPct moves for it; the bench
 * set 3 row's note carries the +10.4% -> +2.9% and the twelve-take costing. */

/* THE FOURTH MOVE, 2026-10-30 (round five, on the set-2 takes of 703): a RULE, not a number. The
 * grip yardstick in rejectImplausibleScales stands down when it would convict a strict majority
 * of the rulers, which is what it did on the row's set 2 (2 of 3, off a grip read narrower than
 * the shoulders). That row records the defect (shippedUnderDefect) and reads +2.85% through the
 * fixed pipeline at the row's record; NO other row moves, because the only other take in the
 * corpus with a rejection is the 10-01 squat set 2 fixture at 1 of 5. The Barbell Shoulder
 * Press's own driveOnsetFraction (0.08) is a window number the scale replay never reads, so its
 * two rows' liveErrorPct are their as-filmed +1.19% and -8.13%. The row's set-2 shoulder spread
 * (0.317) is on the row and the live replay states max(floor, spread) for the shoulder ruler,
 * which is what the phone does; every other row's spread was under the floor and is unaffected.
 *
 * THE THIRD MOVE, 2026-10-30 (round four on build 701): the Pendlay Row's own depthRulerUncertainty
 * (0.2 -> 0.6, FITTED_OVERRIDES) moved the one row row from -10.8% to +0.6% and NO squat, RDL or
 * bench row; the Bench Press's own driveOnsetFraction and velocitySmoothingMs are window and
 * smoothing numbers that the ledger's scale replay never reads, so the bench row's liveErrorPct is
 * its as-filmed +3.2%. The row's number was costed on the three 10-09 row takes as well (their
 * candidates live in the two lone-plate guards, not here, because those rows carry no sensor
 * range): -7.3 -> -2.7, -1.1 -> -2.4, -17.5 -> -15.2.
 *
 * THE SECOND MOVE, 2026-10-29 (evening, round two on build 697): the Back Squat's own
 * heightRulerUncertainty (0.1 -> 0.11, FITTED_OVERRIDES) moved the five squat rows by about one
 * point each and no RDL row -- 10-04 -5.97 -> -4.81, 10-05 -3.58 -> -1.74, 10-19 set 1 -3.09 ->
 * -2.04, 10-19 set 2 1.07 -> 2.07, 10-29 set 1 -0.11 -> 1.20 -- the small step Scott asked for.
 * The same commit made a plate agree from both ends (scalesAgree): no row moved for it, because
 * the only row with an asymmetrically admitted plate is the new 10-29 RDL set 2, which records
 * the defect instead of replaying to it. Making the test symmetric for EVERY ruler was replayed
 * first and rejected: it takes the 10-05 Back Squat from -3.58% to +24.43%, because that take's
 * height ruler was admitted from the body rulers' end and was the one near the sensor.
 *
 * THE FIRST MOVE THIS RATCHET RECORDED, 2026-10-29: the Romanian Deadlift's own record
 * (FITTED_OVERRIDES: depthRulerUncertainty 0.6, with the collapse weighing its pair) moved the
 * five RDL rows and no squat row:
 *   10-04 RDL  +3.58 -> -0.16    10-05 RDL  -1.95 -> -6.64
 *   10-19 RDL s1 +16.43 -> +9.67    10-19 RDL s2 +12.02 -> +6.66    10-29 RDL +30.55 -> +25.16
 * Median |error| on the RDL 12.0% -> 6.7%; the 10-05 take (filmed with no height on file, the
 * one where depth read only +8%) is the cost, 4.7 points, and it is written here rather than
 * averaged away. Every squat row is identical to the hundredth of a point, which is what "a
 * change to one lift reaches one lift" means in this file. */

/** Every take filmed on a given day, in the order they were added. */
export function ledgerRowsOn(date: string): readonly LedgerRow[] {
  return ACCURACY_LEDGER.filter((r) => r.date === date);
}

export function ledgerRow(id: string): LedgerRow {
  const row = ACCURACY_LEDGER.find((r) => r.id === id);
  if (!row) throw new Error(`No accuracy-ledger row "${id}"`);
  return row;
}

/* ROUND THIRTY-FOUR, 2026-12-07 (RULE #7). Two things moved rows here.
 * The Romanian Deadlift's body3DCorrectedUncertainty 0.14 -> 0.13: today's take +24.72 -> +24.20 as
 * filmed (the thin floor scan that caused most of it is fixed in lidar-floor-ruler.ts and cannot be
 * replayed from a sealed row), the 11-30 take +2.19 -> +1.88, the 18 RDL rows average 7.86% -> 7.89%.
 * The Back Squat's first learned LiDAR version (lidar-back-squat-v1, bias -0.0879): the three squat
 * rows with a LiDAR reading go -13.73 / -6.55 / -4.48 -> -4.82 / +0.20 / +2.30. No other lift moves. */

/* ROUND THIRTY-SEVEN, 2026-12-11 (RULE #7). Three things moved rows here.
 * The Dumbbell Shoulder Press's body3DCorrectedUncertainty 0.06 -> 0.07: today's take -9.09 -> -8.55,
 * the 12-08 set 2 +9.63 -> +8.92; the 15 press rows average 8.56% -> 8.74% (most older takes read
 * high and move up by 0.2 to 0.9 of a point; written here, not averaged away).
 * The Bench Press's first learned LiDAR version (lidar-bench-press-v1, bias -0.226): the three
 * bench rows with a LiDAR reading go -7.75 / -10.56 / -1.84 -> -4.42 / -7.91 / -0.68.
 * The scale at the working hand on a bent-over one-arm lift (workingHandScaleRatio, a rule): the
 * two 12-11 row rows read +11.8% and +9.3% at the body's scale and -0.77% and -2.96% at the hand's.
 * Older row rows carry no recorded ratio and do not move. */

/* ROUND FORTY-FIVE, 2026-12-22 (RULE #7, through the step gate). Seventeen rows were added (five
 * dumbbell presses, ten single-arm rows, bench sets 3 and 4) and three steps moved rows here.
 * The Dumbbell Shoulder Press's body3DCorrectedUncertainty 0.07 -> 0.08: today's five sets +3.17 /
 * +7.43 / +3.86 / +4.65 / +20.78 -> +2.51 / +6.66 / +3.66 / +4.44 / +20.20; the 27 press rows average
 * 8.46% -> 8.3%. Older sets that read high and move further up, written here and not averaged away:
 * 11-06 +14.89 -> +15.31, 11-10 set 1 +20.98 -> +21.33, 11-24 set 4 +22.58 -> +23.21.
 * The Bench Press's depthRulerUncertainty 0.11 -> 0.105: today's sets 3 and 4 -7.41 / +3.61 -> -7.24 /
 * +3.91; the 16 bench rows average 6.36% -> 6.26%. Moves away: 11-06 -6.28 -> -6.92, 12-11 +2.26 -> +2.97.
 * The Single-Arm Dumbbell Row's depthRulerUncertainty 0.85 -> 0.9: no row moves by more than 0.3 of a
 * point; the 51 row rows average 8.32% -> 8.3%. No leg row moves. */
