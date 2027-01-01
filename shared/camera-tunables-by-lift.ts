// ONE SET OF NUMBERS PER FILMABLE THING. 54 exercises, 216 skill drills, 270 in all.
//
// Scott, 2026-10-06, having been told that bench and squat share one code path and that a
// constant fitted on one moves the other:
//
//   "give each 54 exercises, and while you're at it all of the speed/agility, and skills that
//   can be filmed too ... every single thing that can be filmed needs its own system, because
//   again, if we're testing let's say a 40 yard dash, it shouldn't change any bench press
//   numbers."
//
// And on what the numbers start as: "Don't change the numbers that are already there, just make
// sure they are their own separate individual numbers" / "So copy and paste."
//
// THAT IS EXACTLY WHAT THIS IS. Every identity below gets its OWN record, carrying the values
// the pipeline uses today, copied -- not shared, not referenced, not inherited at read time. So
// today every lift reads what it read before (`camera-tunables-are-a-copy.test.ts` proves it
// against the real constants), and tomorrow a number fitted on the 40-yard dash is written into
// the dash's own record and cannot reach the bench press, because there is no longer one object
// for both to read.
//
// WHY A FACTORY AND NOT 270 HAND-TYPED BLOCKS. "Copy and paste" is the semantics, and the
// semantics is what matters: one independent, separately writable record per identity. Typing
// the same fifteen numbers out 270 times would be 4,000 lines nobody can review, and the first
// typo in it would be a per-lift calibration nobody intended -- the exact failure mode this file
// exists to prevent. `freshTunables()` returns a new object every call, so the records are as
// separate as if they had been typed out, and the values are in ONE place to read rather than
// 270 places to compare. A fitted number is then written as an override beside the name, which
// is the line a reviewer actually needs to see.
//
// WHAT IS NOT IN HERE, and why. Only the constants that a sensor comparison has ever moved, or
// could plausibly move, are per-lift. The plausibility gates (a frame implying an impossible
// velocity), the occlusion windows and the arbiter's grip-width threshold stay shared on
// purpose: those are statements about physics and about the camera, not about the lift, and
// splitting them 270 ways would mean 270 uncalibrated guesses where today there is one
// considered number. Rule #3 applies to constants as much as to sensors -- a number nobody can
// fit is not made better by having more copies of it.
//
// HOW A NUMBER GETS INTO HERE. It is fitted from a take filmed beside the OVR sensor, the
// comparison is written up in docs/camera-tracking-notes.md with the before and after, and the
// override is added below with the date and the measured error beside it. Never from reasoning
// alone, and never on more than the one identity it was measured on.

/** The numbers a calibration session can move. One copy per filmable thing. */
export type CameraTunables = {
  // --- the rep gate: what counts as a rep at all -------------------------------------------
  /** Floor on a rep's range of motion, as a fraction of the athlete's standing height. */
  minRomFractionOfHeight: number;
  /** Ceiling on the same, which is what catches a scale several times too large. */
  maxRomFractionOfHeight: number;
  /** How far the bar must leave its start before travel counts, in metres. */
  travelOnsetMarginM: number;
  // --- the set's headline numbers ------------------------------------------------------------
  /** A rep's peak may not exceed its own mean by more than this (build 577). */
  maxPeakToMeanRatio: number;
  /** The reported concentric window starts at this fraction of the rep's own peak speed. */
  driveOnsetFraction: number;
  /** Ceiling on bar-path deviation, as a fraction of standing height. */
  maxDeviationFractionOfHeight: number;
  // --- segmentation: the un-rack, the settle, the re-rack ------------------------------------
  /** How many reps the count-trim may remove from either end of a set (build 622). */
  maxCountTrimPerEdge: number;
  /** How odd a rep must score before the trim will remove it. */
  minCountTrimOddness: number;
  // --- scale: which ruler is believed how much ----------------------------------------------
  /** The height ruler's uncertainty, which sets its weight in the inverse-variance blend. */
  heightRulerUncertainty: number;
  /** The 3D depth ruler's zero, fitted from sets 5, 6 and 7 (build 574). */
  depthRulerBias: number;
  /** The 3D depth ruler's uncertainty. */
  depthRulerUncertainty: number;
  /** The 3D ankle ruler's uncertainty. */
  ankle3DRulerUncertainty: number;
  /** How far a shoulder span may disagree with ITSELF across one set before the shoulder ruler
   *  refuses to vote at all -- median absolute deviation as a fraction of the span.
   *
   *  HERE BECAUSE IT WAS FITTED ON ONE LIFT. 0.4 was chosen 2026-10-06 as the one value that
   *  refuses build 632's Pendlay Row (0.464, and reinstating that ruler costs the row 17.5%)
   *  while keeping the standing press (0.063) and the bench (0.21). The author checked it
   *  against two other lifts, which is the discipline this repo requires -- but checking a
   *  number against other lifts is not the same as it BELONGING to them, and as a shared module
   *  constant one take's 0.464 decided whether the shoulder ruler votes on all 269 identities.
   *  The shoulder ruler is the highest-weight voter on most takes, so that is the most
   *  consequential thing in the registry to have left outside it.
   *
   *  Contrast DRIVE_ONSET_FRACTION, which stays SHARED on purpose: it was fitted across five
   *  movements on thirteen sets, so it describes the pipeline rather than a lift. The test of a
   *  split is not "is it a number" but "could somebody fit it from one take" -- and this one
   *  already was. */
  maxShoulderSpanSpread: number;
  // --- the scale blend's own numbers -------------------------------------------------------
  //
  // MOVED IN 2026-10-20, AND THE AUDIT THAT FOUND THEM IS WHY. Scott: "I want everything
  // separate, everything needs its own place." A sixteen-agent pass over every numeric constant
  // the Back Squat, the Romanian Deadlift and the Box Jump read -- each claim challenged once on
  // its provenance and once on whether those three lifts actually reach it -- found SEVEN shared
  // FITTED numbers whose evidence is a lift he was not filming. Six of the seven are a BENCH
  // PRESS and one is a Pendlay Row, which is why an earlier search for "Pendlay" found almost
  // nothing and reported two.
  //
  // Three of the seven already had their own place (depthRulerBias, maxPeakToMeanRatio,
  // maxPlateSizeInYardsticks). These are the four that did not, plus the one derived from them.
  // EVERY RECORD HOLDS THE SAME VALUE and FITTED_OVERRIDES stays empty, so this moves no number
  // on any lift -- it is the same copy-and-paste the first twelve were, and
  // camera-tunables-are-a-copy.test.ts asserts each against the constant it came from.

  /** The floor on the shoulder ruler's stated uncertainty.
   *
   *  FITTED ON NINE TAKES ACROSS THREE LIFTS, 2026-10-06 (`e70cc096`): bench, Pendlay row and
   *  push press, same athlete, same room, NONE of them one of the three now being filmed. Here
   *  because it is the floor on the highest-weight voter: replayed on the 2026-10-19 candidates
   *  it moves the BOX JUMP +4.3% at 0.1 and -1.8% at 0.4, and the Back Squat -1.7% / +0.7%. The
   *  RDL is inert to it (±0.04%) only because that take's two voters agree to 0.146%. */
  biacromialToleranceFraction: number;
  /** The widest an agreement test may be before it stops being a test -- a CEILING that can only
   *  ever make the test stricter.
   *
   *  IT IS HERE BECAUSE IT IS DERIVED FROM THE FIELD ABOVE, and separating one without the other
   *  breaks the link. Its value is written `0.2 * SCALE_AGREEMENT_MULTIPLE` in pose-tracking.ts
   *  -- a hardcoded literal whose comment claims it is `BIACROMIAL_TOLERANCE_FRACTION x the
   *  multiple`. Identical today, linked only by that sentence, so the day the floor is fitted on
   *  one lift this silently stops tracking it. The 2026-10-09 Pendlay row DIAGNOSED the pathology
   *  it exists for (a floored ruler's doubled tolerance reached 1.174 and vouched for a plate 3.5x
   *  away); it did not choose the number, which is the width every take used before any floor
   *  existed. Verified inert on all four 2026-10-19 takes -- each sat at the natural tolerance. */
  maxScaleAgreementTolerance: number;
  /** How far LiDAR may sit from the blend of the other rulers, when two or more of them agree
   *  with each other, before overwatch unlocks it on that take. 0 is off. See
   *  `reconcileScaleEstimates`. Added 2026-12-28; on for Back Squat and Romanian Deadlift only. */
  lidarOutvotedBeyond: number;
  /** The 3D body ruler's uncertainty once the skeleton has been corrected by a stated height.
   *
   *  FITTED ON SEVEN SENSOR-PAIRED BENCHES, 2026-09-30 (`260d479b`), and named in CLAUDE.md as
   *  "the one to watch ... Next candidate to move" since 2026-10-16. The BOX JUMP is the lift it
   *  is live on: +3.3% at 0.1, +7.0% at 0.05. The Back Squat is one-sided (-1.6% at 0.3 and
   *  exactly 0.00% at or below 0.2, because the 3D-pose collapse takes `Math.max` of the pair's
   *  uncertainties and depth's own 0.2 masks it) and the RDL moves under 0.05%. */
  body3DCorrectedUncertainty: number;
  /** How long the position trace is smoothed over before velocity is differenced from it, in ms.
   *
   *  FITTED ON ONE BENCH TAKE, 2026-09-23 (`59c95751`), and the file says so in its own words:
   *  "Untuned against more than one paired set." It sets the reported PEAK and its peak index
   *  anchors BOTH window trims, so it also moves the window the mean is measured over -- and no
   *  sweep of it exists, so its effect on a squat or a hinge is unmeasured rather than small. */
  velocitySmoothingMs: number;
  /** How much larger than the set's own median a first or last concentric may be before it is
   *  read as a rack move rather than a rep.
   *
   *  TWO-SIDED, AND ONLY THE UPPER BOUND IS A PENDLAY ROW: that take's pickup was 1.79x its set's
   *  median (`7df011e0`), and the lower bound is the deepest genuine edge rep across fourteen
   *  sensor-paired sets spanning movements (1.3x). 1.6 sits in the gap. It deletes a rep when it
   *  fires, so it changes the rep count and every set mean with it; edge reps only, and it needs
   *  at least three concentrics to be consulted at all. */
  edgeOversizedAmplitudeRatio: number;
  /** THE REP RULES' CUTOFFS, ONE COPY PER LIFT (Scott, 2026-12-17: "every lift gets separate
   *  rules until we find a bug then it gets fixed for everything"). The rule CODE that finds reps
   *  is shared, so a bug fixed in it reaches every lift; the numbers it judges with are per lift,
   *  so tuning a box squat's or an incline bench's cutoff can never move the back squat or the flat
   *  bench. All seven were function-local constants in summarizeTrackedSet until 2026-12-17 and are
   *  copied at the values they held, so nothing moved.
   *  A phase shorter than this share of the set's median concentric duration is a blip. */
  phantomDurationRatio: number;
  /** A first or last move smaller than this share of the median rep's size is a rack move. */
  edgePhantomAmplitudeRatio: number;
  /** A first or last move whose peak speed is under this share of the median peak is a rack move. */
  edgePhantomVelocityRatio: number;
  /** A first or last move this many times slower than the median rep is the walkout or re-rack. */
  edgePhantomDurationRatio: number;
  /** A move mid-set this many times slower than the median rep is not a rep. Shared 2.5 with the
   *  edge test until 2026-12-17; its own field so one can move without the other. */
  midSetOverlongDurationRatio: number;
  /** A move mid-set this many times the median rep's size is not a rep. */
  phantomOvershootRatio: number;
  /** A run of reps this share of the largest run or smaller, cut off by rejected phases, is a
   *  rack move. */
  isolatedRunMaxFraction: number;
  /** The box ruler's uncertainty: the typed box height over the measured pixel gap between the
   *  athlete's own ankle floor and the box top Vision found.
   *
   *  HERE BECAUSE IT WAS A BARE `0.05` IN av-jump-tracker-dialog.tsx WITH NO NAME AND NO
   *  COMMENT, found by the 2026-10-20 plumbing pass. It is the most confident uncertainty any
   *  ruler in this pipeline states -- four times tighter than a body ruler's 0.2 and tighter
   *  than COREML_BOX_LONG_EDGE_UNCERTAINTY's measured 0.056 -- so it decides the box jump's
   *  scale almost by itself whenever the box is found at all. Nothing is recorded about where
   *  0.05 came from, and the only lift it has ever reached is the Box Jump, which is one of the
   *  three now being filmed.
   *
   *  NOT the same thing as COREML_BOX_LONG_EDGE_UNCERTAINTY, which is a property of the CoreML
   *  detector and is correctly shared: this ruler's denominator is a Vision box-top read plus a
   *  tenth-percentile ankle floor, two different measurements with their own error. Unmeasured
   *  either way -- a jump filmed beside the sensor with the box ruler's own error written down
   *  is what would let it be fitted, and until then it keeps the value it has always had. */
  boxRulerUncertainty: number;
  // --- the gates: what the pipeline will believe about one frame ----------------------------
  //
  // SPLIT ON SCOTT'S SECOND INSTRUCTION, 2026-10-06: "Split those too, every single thing should
  // be the same but separate, if we change the gate on med ball throws it might change the gate
  // on a golf swing and yes they are similar but very different."
  //
  // The first version of this file left these shared, on the argument that they describe physics
  // and the camera rather than the lift. He overruled it, and he is right about the thing the
  // argument missed: a gate is only "physics" once you have fixed WHICH movement you are talking
  // about. 3 m/s is impossible for a bar and ordinary for a thrown med ball; 15 m/s is a sane
  // ceiling for a golf club head and nonsense for a kettlebell. The constants were ALREADY
  // per-tracker for exactly that reason -- they just shared one value across every lift inside a
  // tracker, so the 46 bar lifts shared one and the 8 jumps shared another.
  /** Ceiling on a single frame's speed for THIS movement, m/s. */
  maxPlausibleSpeedMps: number;
  /** The per-frame speed ceiling of the bar tracker that runs in a WEB BROWSER (MediaPipe), m/s.
   *  It has been 4 since that tracker was written, where the phone's is 3 (maxPlausibleSpeedMps),
   *  and nobody has filmed a browser take beside a sensor to say which is right. Copied here at
   *  its own value on 2026-12-11, NOT unified with the phone's: the registry is now its only
   *  source, so the browser bar tracker reads its own record like every other tracker and a
   *  number fitted on one lift's browser takes moves that lift only. */
  browserFrameSpeedGateMps: number;
  /** Ceiling on a timed run's average speed (the whole run and each split), in YARDS per second.
   *  A sprint or a sled push is timed over a known distance and never scaled, so its gate is in
   *  its own units and is its own field. It only ever sets a flag (`likelyGlitch`); the time is
   *  kept (Rule #1). In the record since 2026-12-11 so a number fitted on the 40-yard dash moves
   *  the 40-yard dash and no other drill. */
  maxPlausibleSprintSpeedYps: number;
  /** Ceiling on a frame-to-frame acceleration, in g. */
  maxPlausibleAccelG: number;
  /** The most a set's velocity may change across it before the fatigue number is withheld, %. */
  maxPlausibleVelocityChangePct: number;
  /** How confident a landmark or an object box must be before its position is used. */
  minTrackingConfidence: number;
  /** The visibility under which a wrist is not used at all (pose-tracking.ts's
   *  LOW_VISIBILITY_WRIST_FLOOR). Between it and MIN_VISIBILITY a wrist is used at its own low
   *  confidence. Per lift because a bench filmed from the side hides the hands at the chest. */
  lowVisibilityWristFloor: number;
  /** The gap either side of which an occlusion is NOT interpolated across, ms. */
  occlusionMinGapMs: number;
  occlusionMaxGapMs: number;
  // --- overwatch's gates, per movement -------------------------------------------------------
  //
  // THE SWIFT PORT STILL USES ONE VALUE EACH, and that is recorded rather than hidden: overwatch
  // has to act mid-clip, so it runs natively (`AvTrackerArbiter`), and the native side is handed
  // a tracking mode, not a tunables record. These four are per-lift on the TypeScript side today
  // -- which is what the replay harness and every test read -- and the Swift copy keeps the
  // shared default until the record is plumbed through the plugin. `tracker-arbiter.test.ts`
  // compares Swift against the DEFAULT, so the two cannot drift on the value they do share, and
  // a fitted per-lift arbiter number would be inert on the phone until that plumbing lands.
  // Do not fit one before then; it would read as applied and not be.
  maxLockDistanceInYardsticks: number;
  maxPlateAspectRatio: number;
  maxPlateSizeInYardsticks: number;
  maxYardstickDeviationRatio: number;
  // --- overwatch's two checks on the HANDS of a two-handed bar lift (2026-12-14) ---------------
  /** How far one frame's right-arm/left-arm length ratio may sit from the take's own before the
   *  wrist whose arm changed is refused for that frame (arm-length-watch.ts). 0 = the check runs
   *  and is recorded on the take, and refuses nothing. */
  maxArmLengthMismatch: number;
  /** How far, in grip widths, the hands' bar point may sit from where an earned, riding plate
   *  puts the bar before the plate places it for that frame (equipment-bar-point.ts). 0 = the
   *  disagreement is recorded on the take, and the hands keep the point. */
  plateOverHandsDisputeGrips: number;
  /** 1 = a plate that rode with the hands and whose box is a believable size joins the agreeing
   *  group at its own uncertainty and cannot be outvoted (client/src/lib/plate-earns-its-vote.ts,
   *  2026-12-14). 0 = it is measured and recorded on the take (calibration.plateEarnedVote) and
   *  changes nothing. Turned on per lift from that lift's own takes. */
  earnedPlateJoins: number;
  /** The plate's reading is multiplied by this before it votes (round forty, 2026-12-15). On a
   *  bench filmed from the side the near plate sits nearer the phone than the hands the scale is
   *  for, so the plate reads the scale low there. 1 = the plate's reading as measured. */
  plateScaleBias: number;
  /** 1 = this lift's reported speed is the slope of a line fitted through the positions in the
   *  smoothing window (bar-tracking.ts slopeSpeeds); 0 = the moving-average difference. */
  speedLineFit: number;
  /** 1 = on this lift the set's numbers come from the plate's own reading of the saved clip when
   *  that reading earned the take (client/src/lib/plate-ruler-read.ts, 2026-12-21); 0 = both
   *  readings are recorded on the take (calibration.plateRuler) and the hands' stands. */
  plateRulerLeads: number;
  /** 1 = on this lift the plate's own height sets the SIZE of the hands' reading whenever the plate
   *  read gave three or more alike reps, even when the read did not reach the end of the clip
   *  (plate-ruler-read.ts, 2026-12-29): the hands keep the count and the timing, the distance is
   *  the plate's. 0 = the hands' reading keeps the blended scale. */
  plateRulerSetsScale: number;
  /** LIDAR CHECKED AGAINST THE BODY (pose-tracking.ts reconcileScaleEstimates, 2026-12-29), for a
   *  lift whose body rulers cannot outvote LiDAR by agreeing with each other. `lidarOverBodyExpected`
   *  is what LiDAR's reading over the other rulers' blend has been across this lift's takes;
   *  `lidarBodyCheckBeyond` is how far from it a take's ratio may sit before LiDAR steps out and the
   *  take reads at the others' blend moved by the expected ratio. 0 = off. */
  lidarBodyCheckBeyond: number;
  lidarOverBodyExpected: number;
  /** On this lift a rep the bar's rest cut short is reported to where the bar stopped moving at this
   *  share of the rep's peak speed (bar-tracking.ts driveEndAfterArrival, 2026-12-21); 0 = to where
   *  it came within reach of its rest. */
  restDriveEndFraction: number;
  /** The plate reader's first look at the saved clip: the whole picture squeezed to this many pixels
   *  a side (plate-reader-runner.ts). 320 = the same size as its locked look. On a lift filmed from
   *  behind the plate is edge-on and about 25 by 8 pixels at 320, which no model finds; measured on
   *  the held-back 12-17 squat frames, 2026-12-22 (docs/camera-tracking-notes.md). A multiple of 32. */
  plateFirstLookInput: number;
  /** Which detector reads the saved clip for the plate (PLATE_READER_MODELS in
   *  client/src/lib/plate-reader.ts): 0 = the shared one; 1 = the one retrained 2026-12-29 on a
   *  bench plate seen at an angle in haze. A lift takes another only where its own clips read
   *  closer to the OVR with it (client/public/models/README-plate-reader.md). */
  plateReaderModel: number;
  /** Multiplies the plate's own reading of the saved clip (plate-ruler.ts): the detector's box runs
   *  a little taller or shorter than the plate on a given lift's view of it. 1 = as measured. */
  plateRulerBias: number;
  /** 1 = on this lift the set's numbers come from overwatch's frame-by-frame path
   *  (client/src/lib/frame-handoff.ts, 2026-12-21) when it earned the take; 0 = that path is
   *  built and recorded on the take (calibration.frameHandoff) and the earlier reading stands. */
  frameHandoffLeads: number;
  /** This lift's learned trust in a hand and in the object when overwatch compares their
   *  confidence on a frame (frame-handoff.ts): each multiplies that source's confidence. */
  handoffHandTrust: number;
  handoffObjectTrust: number;
  /** 1 = on this lift a rep's mean speed divides the RAW travel over its drive window by that
   *  window's time, the same series its reported range is read off; 0 = the smoothed series'
   *  travel, as every lift read until 2026-12-21. The smoothed series overshoots each turning
   *  point, so its travel ran 3.2-6.7% longer than the range on all twenty takes of 2026-12-18
   *  and the mean read that much high against a sensor whose mean is its range over its time. */
  driveDistanceFromRaw: number;
};

/** TODAY'S VALUES, and the only place they are written down. Read off the constants they came
 *  from -- `camera-tunables-are-a-copy.test.ts` asserts each against its source, so a change to
 *  one of those files that is not mirrored here fails rather than drifting. */
export const SHARED_CAMERA_TUNABLES: Readonly<CameraTunables> = Object.freeze({
  minRomFractionOfHeight: 0.05, // DEFAULT_MIN_ROM_FRACTION
  maxRomFractionOfHeight: 1.3, // DEFAULT_MAX_ROM_FRACTION
  travelOnsetMarginM: 0.01, // TRAVEL_ONSET_MARGIN_M
  maxPeakToMeanRatio: 2.0, // MAX_PEAK_TO_MEAN_RATIO
  driveOnsetFraction: 0.04, // DRIVE_ONSET_FRACTION
  maxDeviationFractionOfHeight: 0.2, // DEFAULT_MAX_DEVIATION_FRACTION
  maxCountTrimPerEdge: 4, // bar-tracking.ts, build 622
  minCountTrimOddness: 1,
  heightRulerUncertainty: 0.1, // HEIGHT_RULER_UNCERTAINTY
  depthRulerBias: 0.9, // DEPTH_RULER_BIAS
  depthRulerUncertainty: 0.2, // DEPTH_RULER_UNCERTAINTY
  ankle3DRulerUncertainty: 0.2, // ANKLE_3D_RULER_UNCERTAINTY
  maxShoulderSpanSpread: 0.4, // MAX_SHOULDER_SPAN_SPREAD
  biacromialToleranceFraction: 0.2, // BIACROMIAL_TOLERANCE_FRACTION
  maxScaleAgreementTolerance: 0.4, // MAX_SCALE_AGREEMENT_TOLERANCE
  lidarOutvotedBeyond: 0, // off
  body3DCorrectedUncertainty: 0.2, // BODY_3D_CORRECTED_UNCERTAINTY
  velocitySmoothingMs: 165, // VELOCITY_SMOOTHING_MS
  edgeOversizedAmplitudeRatio: 1.6, // EDGE_OVERSIZED_AMPLITUDE_RATIO
  phantomDurationRatio: 0.4, // summarizeTrackedSet's PHANTOM_DURATION_RATIO until 2026-12-17
  edgePhantomAmplitudeRatio: 0.5, // EDGE_PHANTOM_AMPLITUDE_RATIO, same
  edgePhantomVelocityRatio: 0.4, // EDGE_PHANTOM_VELOCITY_RATIO, same
  edgePhantomDurationRatio: 2.5, // EDGE_PHANTOM_DURATION_RATIO, same
  midSetOverlongDurationRatio: 2.5, // the overlong test read EDGE_PHANTOM_DURATION_RATIO, same
  phantomOvershootRatio: 2, // PHANTOM_OVERSHOOT_RATIO, same
  isolatedRunMaxFraction: 0.25, // ISOLATED_RUN_MAX_FRACTION, same
  boxRulerUncertainty: 0.05, // av-jump-tracker-dialog.tsx's box scale, a bare literal until 10-20
  maxPlausibleSpeedMps: 3, // MAX_PLAUSIBLE_LIFT_VELOCITY_MPS -- the bar's, overridden per tracker
  browserFrameSpeedGateMps: 4, // was MAX_PLAUSIBLE_VELOCITY_MPS in bar-tracker-dialog.tsx; the registry is its source
  maxPlausibleSprintSpeedYps: 15, // MAX_PLAUSIBLE_SPRINT_SPEED_YARDS_PER_SEC, sprint-tracking.ts
  maxPlausibleAccelG: 6, // MAX_PLAUSIBLE_ACCEL_G
  maxPlausibleVelocityChangePct: 100, // MAX_PLAUSIBLE_VELOCITY_CHANGE_PCT
  minTrackingConfidence: 0.5, // MIN_TRACKING_CONFIDENCE
  lowVisibilityWristFloor: 0.2, // LOW_VISIBILITY_WRIST_FLOOR
  occlusionMinGapMs: 70, // OCCLUSION_MIN_GAP_MS
  occlusionMaxGapMs: 200, // OCCLUSION_MAX_GAP_MS
  maxLockDistanceInYardsticks: 2.5, // MAX_LOCK_DISTANCE_IN_YARDSTICKS
  maxPlateAspectRatio: 1.7, // MAX_PLATE_ASPECT_RATIO
  maxPlateSizeInYardsticks: 2.0, // MAX_PLATE_SIZE_IN_YARDSTICKS
  maxYardstickDeviationRatio: 2.0, // MAX_YARDSTICK_DEVIATION_RATIO
  maxArmLengthMismatch: 0, // recorded only until a lift's own take earns it (ARM_LENGTH_RECORD_ONLY)
  plateOverHandsDisputeGrips: 0, // recorded only until a lift's own take earns it (PLATE_DISPUTE_RECORD_ONLY)
  earnedPlateJoins: 0, // recorded only until a lift's own takes earn it
  plateScaleBias: 1, // the plate's reading as measured
  speedLineFit: 0, // SPEED_LINE_FIT_OFF
  plateRulerLeads: 0, // recorded only until a lift's own takes earn it
  plateRulerSetsScale: 0, // the blended scale, until a lift's own takes earn the plate's
  lidarBodyCheckBeyond: 0, // off, until a lift's own takes earn it
  lidarOverBodyExpected: 1, // read only where the check is on
  plateRulerBias: 1, // the plate's own reading as measured
  plateFirstLookInput: 320, // PLATE_READER_INPUT: the first look the size of the locked look
  plateReaderModel: 0, // the shared detector, until a lift's own clips earn another
  restDriveEndFraction: 0, // the arrival, until a lift's own takes earn the drive's end
  frameHandoffLeads: 0, // recorded only until a lift's own takes earn it
  handoffHandTrust: 1, // a hand's confidence as reported
  handoffObjectTrust: 1, // the object's confidence as reported
  driveDistanceFromRaw: 0, // the smoothed travel, until a lift's own takes earn the raw one
});

/** Which tracker films an identity. The caller knows it -- every tracker dialog names its own
 *  mode already (see resolve-tracking-mode.ts), and a skill drill is mechanics or sprint-timed by
 *  its skillType -- so it is passed in rather than re-derived here, which would put a client
 *  module's name patterns into shared/. */
export type FilmingTracker =
  | "bar"
  | "jump"
  | "med_ball"
  | "kb_swing"
  | "golf_swing"
  | "baseball_swing"
  | "sprint"
  | "mechanics"
  | "horizontal_load";

/** The `trackingLevel` a set is saved with, which is what every tracker dialog branches on.
 *  Written out here rather than imported from shared/schema.ts because this module is in the
 *  CLIENT bundle and the schema is deliberately kept out of it (CLAUDE.md, "Speed and
 *  findability"). `every-tracker-reads-its-own-numbers.test.ts` holds this union against the real
 *  pgEnum, so a level added to the database cannot stay missing from here. */
export type CaptureTrackingLevel =
  | "none"
  | "bar_path"
  | "full"
  | "jump"
  | "sprint"
  | "mechanics"
  | "golf_swing"
  | "baseball_swing"
  | "med_ball"
  | "kb_swing"
  | "horizontal_load";

/** WHICH RECORD A SAVED TRACKING LEVEL READS. Exhaustive on purpose, and the reason is the
 *  defect this mapping was written to stop: `cameraTunablesFor`'s third parameter DEFAULTS to
 *  "bar", so a dialog that resolves a record without naming its tracker silently gets the bar's
 *  gates -- a 3 m/s frame ceiling on a thrown med ball, which is Scott's own example of what
 *  must never happen ("if we change the gate on med ball throws it might change the gate on a
 *  golf swing"). A `Record` over the whole union means a new level is a type error here instead
 *  of a quiet default, and `null` says "this level never films" rather than leaving it to a
 *  falsy check.
 *
 *  `bar_path` and `full` are the two GENERIC levels -- see resolve-tracking-mode.ts, which
 *  resolves them against the exercise's name and equipment before a dialog is chosen -- so by
 *  the time a dialog is on screen they mean the bar tracker. */
export const TRACKER_FOR_TRACKING_LEVEL: Record<CaptureTrackingLevel, FilmingTracker | null> = {
  none: null,
  bar_path: "bar",
  full: "bar",
  jump: "jump",
  sprint: "sprint",
  mechanics: "mechanics",
  golf_swing: "golf_swing",
  baseball_swing: "baseball_swing",
  med_ball: "med_ball",
  kb_swing: "kb_swing",
  horizontal_load: "horizontal_load",
};

/** THE GATES EACH TRACKER USES TODAY, copied from the tracker's own constant. These are the
 *  numbers that were already per-tracker; copying them in is what makes an identity's record
 *  complete, so no lift reads half its numbers from its own record and half from somewhere
 *  else. A tracker absent from a field keeps the shared value above. */
const GATES_BY_TRACKER: Record<FilmingTracker, Partial<CameraTunables>> = {
  // MAX_PLAUSIBLE_LIFT_VELOCITY_MPS, bar-tracking.ts.
  bar: {},
  // A jump's gates are flight-time bounded rather than speed bounded (jump-tracking.ts), so the
  // speed ceiling is the bar's until a jump take says otherwise.
  jump: {},
  // MAX_PLAUSIBLE_BALL_SPEED_MPS, av-medball-tracker-dialog.tsx. A thrown ball leaves the hand
  // far faster than any bar moves, which is the whole of Scott's point.
  //
  // AND `heightRulerUncertainty: 0.05` IS NOT A CHOICE ANYBODY MADE -- it is what these two
  // dialogs have hardcoded since `2436110b` (2026-09-29), when the shared constant was also
  // 0.05. `HEIGHT_RULER_UNCERTAINTY` was refit to 0.1 on 2026-10-05 (`812becb7`, the stopgap
  // over the failing object system) and the refit could not reach a LITERAL, so for six weeks
  // the med ball and kettlebell trackers have stated their height ruler as twice as confident
  // as the pipeline believes -- which in an inverse-variance blend is FOUR TIMES the weight.
  // Sixth instance of the class CLAUDE.md keeps naming: a correction wired to one path,
  // invisible because the path that IS taken looks like it worked.
  //
  // IT IS COPIED HERE AT TODAY'S VALUE, NOT CORRECTED, and the distinction is the whole point of
  // this file. Setting it to 0.1 would move a number on two trackers inside a commit whose
  // claim is that it moves none -- and 0.1 was fitted on a BENCH and a SQUAT, so applying it to
  // a thrown ball is the leak this registry exists to stop, just pointing the other way. Nobody
  // has filmed a med ball throw or a kettlebell swing beside the sensor with the height ruler's
  // own error written down, so neither value has evidence behind it on these two movements.
  // What settles it is one paired take; until then the separation is recorded and visible,
  // which is the thing that was missing.
  med_ball: { maxPlausibleSpeedMps: 25, heightRulerUncertainty: 0.05 },
  // MAX_PLAUSIBLE_KB_SWING_SPEED_MPS, kb-swing-tracking.ts.
  kb_swing: { maxPlausibleSpeedMps: 8, heightRulerUncertainty: 0.05 },
  // MAX_PLAUSIBLE_GRIP_SPEED_MPS, swing-tracking.ts -- the GRIP, not the club head.
  golf_swing: { maxPlausibleSpeedMps: 15 },
  baseball_swing: { maxPlausibleSpeedMps: 15 },
  // A sprint's gate is maxPlausibleSprintSpeedYps (yards per second), a shared field of its own;
  // it has no metre-per-second frame gate to copy.
  sprint: {},
  // MAX_PLAUSIBLE_WRIST_SPEED_MPS, mechanics-tracking.ts.
  mechanics: { maxPlausibleSpeedMps: 20 },
  horizontal_load: {},
};

/** A NEW record every call. This is the "copy and paste": nothing below holds a reference to
 *  the object above, so writing to one identity's record is invisible to every other. */
export function freshTunables(): CameraTunables {
  return { ...SHARED_CAMERA_TUNABLES };
}

// THE ROM BUCKETS ARE THE ONE PLACE A PER-LIFT NUMBER ALREADY EXISTED, so they are copied into
// the per-lift records rather than left as a lookup beside them -- otherwise half of each lift's
// numbers would be its own and half would still be shared, which is the thing being fixed.
// Values are exactly bar-tracking.ts's MIN_ROM_FRACTION_OF_HEIGHT / MAX_ROM_FRACTION_OF_HEIGHT /
// MAX_DEVIATION_FRACTION_OF_HEIGHT / TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M.
const BY_ROM_BUCKET: Record<string, Partial<CameraTunables>> = {
  horizontal_press_or_row: { minRomFractionOfHeight: 0.08, maxRomFractionOfHeight: 0.5, travelOnsetMarginM: 0.0075 },
  squat: { minRomFractionOfHeight: 0.10, maxRomFractionOfHeight: 0.6 },
  deadlift: { minRomFractionOfHeight: 0.12, maxRomFractionOfHeight: 0.7 },
  overhead_press: { minRomFractionOfHeight: 0.10, maxRomFractionOfHeight: 0.7 },
  olympic: { minRomFractionOfHeight: 0.15, maxRomFractionOfHeight: 1.35, maxDeviationFractionOfHeight: 0.3 },
  vertical_pull: { minRomFractionOfHeight: 0.08, maxRomFractionOfHeight: 0.55 },
  elbow_flexion_extension: { minRomFractionOfHeight: 0.04, maxRomFractionOfHeight: 0.45 },
  ankle_or_shrug: { minRomFractionOfHeight: 0.01, maxRomFractionOfHeight: 0.2 },
  lunge_or_step: { minRomFractionOfHeight: 0.06, maxRomFractionOfHeight: 0.55 },
  dip_or_pushup: { minRomFractionOfHeight: 0.05, maxRomFractionOfHeight: 0.45 },
};

/** A FITTED NUMBER GOES HERE, against the one identity it was measured on, with the date and
 *  the measured error in FITTED_OVERRIDE_EVIDENCE beside it. The list was empty until
 *  2026-10-29 and that was the correct state then: every earlier win was a LABEL or a RULE, and
 *  the 10-06 bias sweep is on the record as evidence against fitting blind. An entry gets in one
 *  way only: costed on every ledger row and every stored trace of that lift, with the other
 *  lifts shown unmoved -- the registry is machinery for fitting one lift safely, not permission
 *  to guess. */
export const FITTED_OVERRIDES: Record<string, Partial<CameraTunables>> = {
  // e.g. "Bench Press": { driveOnsetFraction: 0.09 }, // 2026-10-__, +4.3% -> 0.0% against OVR
  // SCALE numbers (ruler uncertainties) survive 2026-11-05; every VELOCITY number fitted before
  // it was fitted on the lowering and is gone -- see VELOCITY_OVERRIDES_REMOVED_2026_11_05 and
  // the-concentric-is-the-way-up.test.ts.
  "Romanian Deadlift": { depthRulerUncertainty: 0.3, driveOnsetFraction: 0, maxPeakToMeanRatio: 1.66, biacromialToleranceFraction: 0.16, body3DCorrectedUncertainty: 0.09, lidarOutvotedBeyond: 0.1, maxArmLengthMismatch: 0.15, plateOverHandsDisputeGrips: 0.08, earnedPlateJoins: 1, plateFirstLookInput: 480, plateRulerSetsScale: 1 },
  "Back Squat": { heightRulerUncertainty: 0.18, biacromialToleranceFraction: 0.2, depthRulerUncertainty: 0.8, lidarOutvotedBeyond: 0.1, driveOnsetFraction: 0.01, velocitySmoothingMs: 130, speedLineFit: 1, driveDistanceFromRaw: 1, plateFirstLookInput: 480, plateRulerSetsScale: 1 },
  "Box Jump": { boxRulerUncertainty: 0.07, heightRulerUncertainty: 0.05, body3DCorrectedUncertainty: 0.2 },
  "Pendlay Row": { depthRulerUncertainty: 0.6 },
  "Dumbbell Shoulder Press": {
    biacromialToleranceFraction: 0.8,
    heightRulerUncertainty: 0.44,
    depthRulerUncertainty: 0.8,
    body3DCorrectedUncertainty: 0.08,
    driveOnsetFraction: 0,
    maxPeakToMeanRatio: 1.52,
    driveDistanceFromRaw: 1,
    lidarOutvotedBeyond: 0.2,
  },
  "Bench Press": { body3DCorrectedUncertainty: 0.29, depthRulerUncertainty: 0.105, driveOnsetFraction: 0.01, lowVisibilityWristFloor: 0.1, maxPeakToMeanRatio: 1.45, biacromialToleranceFraction: 0.18, plateScaleBias: 1.06, plateRulerLeads: 1, driveDistanceFromRaw: 1, plateRulerBias: 0.975, lidarOutvotedBeyond: 0.2, plateReaderModel: 1 },
  "Single-Arm Dumbbell Row": { depthRulerUncertainty: 0.95, driveOnsetFraction: 0, biacromialToleranceFraction: 0.25, body3DCorrectedUncertainty: 0.196, velocitySmoothingMs: 240, maxPeakToMeanRatio: 1.6, driveDistanceFromRaw: 1, lidarBodyCheckBeyond: 0.25, lidarOverBodyExpected: 1.184 },
};

/** THE VELOCITY OVERRIDES REMOVED ON 2026-11-05, AND WHY -- kept as data so the next reader does
 *  not re-propose them from the notes that recommended them. Every one was fitted against the
 *  OVR's CONCENTRIC with Forge reading the ECCENTRIC: summarizeTrackedSet's direction rule had
 *  the trace's polarity backwards from the day it shipped (2026-09-30) until 2026-11-05 (a larger
 *  y is LOWER, and the rule read a rise in y as the bar going up), so on every native take the
 *  reported "concentric" was the lowering. A window, a smoothing or a cap fitted to make the
 *  lowering match the sensor's drive is not evidence about the drive -- and that includes the
 *  2026-10-31 re-sweeps (rounds six and seven), which corrected the set mean's window and then
 *  fitted the corrected mean of the wrong half of the rep. Costed on the corrected labels before
 *  removal (ovr-2026-10-30-every-lift-reads-only-its-own-record.test.ts has the numbers):
 *  - Bench Press driveOnsetFraction 0.03 + velocitySmoothingMs 200 (round four) +
 *    maxPeakToMeanRatio 1.6 (round seven): on the corrected phases the bench's drives read 29 to
 *    48% high at the shared window and the three together moved that by a few points; the bench's
 *    concentric is open (see the notes, "Round eight").
 *  - Barbell Shoulder Press driveOnsetFraction 0.08 (round five) then 0.12 (round seven): fitted
 *    to lift a lowering that read low; the real press at the shared 0.04 reads inside 5% on all
 *    three paired sets and 19 to 30% high at 0.08. Removed; the press reads the shared copy.
 *  - Romanian Deadlift maxPeakToMeanRatio 2.5 (round one): the "capped" peaks it released were the
 *    lowering's. Removed. */
export const VELOCITY_OVERRIDES_REMOVED_2026_11_05: Record<string, string[]> = {
  "Bench Press": ["driveOnsetFraction", "velocitySmoothingMs", "maxPeakToMeanRatio"],
  "Barbell Shoulder Press": ["driveOnsetFraction"],
  "Romanian Deadlift": ["maxPeakToMeanRatio"],
};

/** WHY EACH OVERRIDE EXISTS, in the sentence a reader needs to decide whether it still should.
 *  One entry per identity in FITTED_OVERRIDES, held equal by camera-tunables-are-a-copy.test.ts;
 *  an override with no evidence here is a number somebody guessed, and the test refuses it. */
export const FITTED_OVERRIDE_EVIDENCE: Record<string, string> = {
  "Box Jump":
    "2026-12-17, round forty-two (RULE #7), five sets onto a 30in (76.2cm) box, build 976, 0.5x, OVR reps 2-6 (Scott). Rise " +
    "+4.8/+11.0/+4.2/+2.5/-4.3%, mean +0.8/+4.1/+6.5/-4.7/-8.0%, peak +11.3/+5.2/+20.4/+19.9/+7.8% against the OVR. Bug fixed " +
    "(shared, jump-tracking.ts): set 5 lost a jump when walking back to the start read as a takeoff and the real jump closed " +
    "a 2.27s flight; a too-long flight that held still and then rose a jump's amplitude now restarts from the stillness " +
    "(stood_in_flight), and set 5 reads 5 jumps. No settings step: box jumps have no ledger rows, so the step gate cannot " +
    "judge one across every set on record (the 12-15 rule: then the lift gets bug fixes only). Measured and not shipped: " +
    "heightRulerUncertainty 0.05 -> 0.055 takes today's five blends 5.40% -> 5.29% (the height ruler read +1.7 to +10.5% " +
    "high, LiDAR -0.8% on average) and reverses the November steps on takes this replay cannot see. The peak's +13% is not " +
    "scale (the rise is +3.7%): every countermovement now records the hip samples its peak was read from (driveSamples). " +
    "2026-12-14, round thirty-nine (RULE #7), set 2, build 951, OVR reps 2-6: 67.0cm, 1.40, 2.776. Phone 5 jumps = OVR 2-6, rise " +
    "71.4cm (+6.5%), mean 1.54 (+10.1%), peak 2.95 (+6.3%): a floor scale about 6% high, as on set 1. LiDAR sat on the scale the " +
    "sensor asks for (3.95) and the height ruler (+7.8%) and 3D bone (+21.8%) pulled the blend up. Step: body3DCorrectedUncertainty " +
    "0.19 -> 0.20 (the height ruler stays: it has flipped four times). Replayed blends: set 2 -0.05%, set 1 -0.04%, 12-07 -0.09%, " +
    "11-30 set 4 -0.24%; nothing else filmed at 0.19. " +
    "2026-12-14, round thirty-eight (RULE #7), build 947, live path, 0.5x, OVR reps 2-6 (rep 1 a set-up jump, Scott): 70.8cm, " +
    "mean 1.418, peak 2.776. The phone counted 6 jumps for 5 logged; its jump 1 is the set-up, flagged and left out of the " +
    "averages, so jumps 2-6 are the OVR's reps 2-6. Hip peak 2.84 (+2.3%), best height 70.7cm, mean 1.61 (+13.6%). A bug, fixed " +
    "as a shared rule: the hip's apex was called at the first single sample under its best, and jumps 5 and 6 read their rise " +
    "as 0.32s and 0.43s (means 1.92 and 1.74 against the OVR's 1.43 and 1.45) where the stored hip record rises to an apex 0.47s " +
    "and 0.50s after the dip. The apex now needs two samples in a row under it (APEX_DESCENT_SAMPLES). From the stored hip " +
    "record the five means then read about 1.46 (+3%). No number in this record moved: the height ruler has gone 0.055 -> 0.05 " +
    "-> 0.055 -> 0.05 over four rounds on single takes, and a fifth move on one take is not a cause (RULE #6). Open, measured: " +
    "the hip's rise reads 81cm on jumps 2-3 and 73-74cm on 4-6 where the OVR reads 69-72 on all five (hip landmark noise of " +
    "about 3cm at each end at 0.5x); the next take's bodyWitnessTrace says whether that repeats. " +
    "2026-12-07, round thirty-four (RULE #7), build 920, live path, 0.5x, in pants on purpose, OVR reps 2-6 (28.46in = " +
    "72.3cm, 1.436, 2.88). 5 of 5, height -4.3% (69.2cm), mean -2.5% (1.40), peak -12.5% (2.52). No number in this record " +
    "moved. The floor scan put the lens at 1.757m on 12% floor; held against the athlete's standing height (the shared " +
    "rule in lidar-floor-ruler.ts) LiDAR reads 5% nearer, no ruler agrees with it, overwatch lets it go and the height " +
    "and 3D rulers set the scale 6.6% higher (replayed through the blend): mean about +4%, peak about -7%. Reading the " +
    "feet where they stand to jump instead of at their lowest was replayed on the three 11-30 jump takes, read their " +
    "drive speeds 12-28% high, and was not shipped. " +
    "2026-11-30, round thirty set 2 (RULE #7), build 886, live, OVR reps 2-6 (26.3in, 1.41, 2.808). " +
    "body3DCorrectedUncertainty 0.2 -> 0.19. 5 of 5, mean 0.0% (1.41), peak -1.0% (2.78), ankle height on the box " +
    "-1.0% (66.1 against 66.8cm). LiDAR 4.135e-3, blend 4.123e-3. At 0.19 the scale is x1.0007: peak -0.9%, mean " +
    "+0.1%, a wash; set 1 moves 0.07% the other way. The two sets today sit either side of the sensor. " +
    "2026-11-30, round thirty (RULE #7), build 883, live path, 0.5x, the first take with LiDAR, OVR reps 2-6 " +
    "(26.2in, 1.404, 2.804; rep 1 the set-up jump, which the phone also set aside). heightRulerUncertainty " +
    "0.055 -> 0.05. 5 of 5. Hip peak +0.2% (2.81), mean to the apex +5.4% (1.48), ankle height on the box " +
    "-1.8% (65.5 against 66.6cm; the box ruler sets it, no scale setting moves it), hip rise to the apex " +
    "+13% (75.4cm). LiDAR led the scale (camera 1.685m above the floor, feet 2.03m away, 4.216e-3) and " +
    "height, 3D pose and shoulder joined it: blend 4.406e-3, without LiDAR 4.545e-3. Re-blended at 0.05 " +
    "the scale is x0.9991: mean about +5.3%, peak about +0.1%. LiDAR alone would read mean +0.9%, peak " +
    "-4.1%. On the takes with no LiDAR this is the 11-23 half step taken back: set 3 about 0.4% closer, " +
    "set 4 about 0.4% further. " +
    "2026-11-23, round twenty-five set 4 (RULE #7), build 834 (filmed at 0.06), OVR reps 2-6 (27.2in, " +
    "1.476, 2.84). heightRulerUncertainty 0.05 -> 0.055. Set 4 read rise-to-apex -1.6% (68.0 against " +
    "69.1cm), mean +0.9%, peak -0.6%, 5 of 5 (the setup jump set aside as short of the box). The box " +
    "ruler stepped out (32% under the body rulers). At 0.05 the blend's scale drops 0.84% and the " +
    "rise would read about -2.4%; at 0.055 about -2.0%. Set 3 (+4.7% at 0.07) pulls the other way: " +
    "Rule #6 scatter, half a step back toward set 4. " +
    "2026-11-23, round twenty-five set 3 (RULE #7), build 833, file path, OVR reps 2-6. " +
    "heightRulerUncertainty 0.06 -> 0.05. Set 3 read rise-to-apex +4.7% (74.4 against 71.0cm), " +
    "mean -0.4% (1.50 against 1.506), peak +5.5% (3.05 against 2.89): scale high, at 0.07 as filmed. " +
    "Re-blended at 0.06 (build 834) x0.993, at 0.05 x0.993 again: rise about +3.3%. Every other " +
    "box jump on file moves about 0.8% lower (11-20 set 2 about 0.9% higher). The box ruler read " +
    "35-40% low on all three sets today (the rectangle detector put the box top about 1.0m up on a " +
    "0.61m box, uncorroborated) and stepped out of the vote each time; recorded, and the box ruler " +
    "is named \"box\" now instead of \"plate\". " +
    "2026-11-23, round twenty-five set 2 (RULE #7), build 833, OVR reps 2-6. heightRulerUncertainty " +
    "0.07 -> 0.06. Set 2 counted 5 of 5 (both jump fixes live) and read rise +7.5%, mean +14.5%, " +
    "peak +8.9%; even the height ruler alone (3.375e-3) sat above the 3.26e-3 the OVR requires. " +
    "Re-blended: set 2 scale x0.992 (rise about +6.6%), set 1 x0.991 (rise about -0.2%). A " +
    "shoulder-floor step to 0.3 gave the same total on the two sets and costs the 11-20 sets more. " +
    "The rise-to-apex window read short again (5.7%, set 1 5%): systematic, next. " +
    "2026-11-23, round twenty-five (RULE #7), set 1 on build 827 against OVR \"Jump Squat\" reps " +
    "2-6 (filmed from behind). heightRulerUncertainty 0.08 -> 0.07. On the four jumps the phone " +
    "kept (its second was a step-down spike, its fifth lost to a false flight: both fixed in " +
    "jump-tracking.ts this round), rise +1.6%, mean +7.1%, peak +3.1%; the height ruler " +
    "(3.385e-3) was the lowest voter left. Re-blended at 0.07: scale x0.991, so rise about " +
    "+0.7%, mean +6.1%, peak +2.2%. The rest of the mean is the rise-to-apex window reading " +
    "about 5% short of the OVR's (0.46s against 0.49s), recorded for next. Costs the 11-20 sets " +
    "about 0.9 points each in the low direction (set 1 mean -5.1 -> about -6.0%). " +
    "2026-11-20, round twenty-four (RULE #7), set 3 on build 809 against OVR \"Jump Squat\" reps " +
    "2-6. heightRulerUncertainty 0.1 -> 0.08. Set 3 read mean +10.0% (1.47 vs 1.34), peak +2.0%, " +
    "rise +6.6%: scale high; its box ruler (2.39e-3) stepped out and the height ruler (3.65e-3) " +
    "was the lowest voter left. Re-blended at 0.08: set 3 peak +2.0 -> +0.1%, mean +10.0 -> " +
    "+7.9%; set 2 peak -7.3 -> -6.6%, mean -2.1 -> -1.4%; set 1 peak +1.0 -> -0.8%, mean -3.3 -> " +
    "-5.1% (the one set it costs). Summed error over the three sets 25.8 -> 21.9 points. " +
    "2026-11-20, round twenty-three (RULE #7), set 2 on build 807 against the OVR's \"Jump Squat\" " +
    "reps 2-6 (rep 1 the set-up jump, skipped). boxRulerUncertainty 0.05 -> 0.07. Set 2 read mean " +
    "-5.2%, peak -10.3%, height -3.3% because the box ruler (3.131e-3) was corroborated by the " +
    "detector this time (box top 0.648m vs 0.61m typed), joined the height ruler's cluster and, " +
    "stated at 0.05, the tightest number in the blend, pulled the scale to 3.329e-3 where set 1 " +
    "shipped 4.354e-3 from the same spot. Re-blended at 0.07: scale 3.439e-3, mean -2.1%, height " +
    "about -0.1%, peak -7.3%. Set 1 is unchanged (its box ruler stepped out of the cluster). 0.08 is " +
    "the next step. No box-jump ledger row exists yet; the next filmed box jump is its test.",
  "Back Squat":
    "2026-12-29, the plate's own height sets the size (plateRulerSetsScale 1; no take was filmed for it). On the four 12-28 sets LiDAR led from a " +
    "distance 30 to 45% wrong and the range saved -11.9 / +12.7 / -24.9 / +16.1%; the phone's own read of the saved clip had measured the plate by " +
    "its 45cm height at 71.7 / 73.5 / 72.3 / 72.7cm against the OVR's 73.3 / 73.1 / 74.3 / 73.4 and it was recorded and not used. With the hands' " +
    "reps measured by that ruler (count and timing the hands', distance the plate's; three alike reps and half the reads followed, the read need " +
    "not reach the end of the clip) those four replay to -2.0 / +0.5 / -1.9 / -1.6% range, mean inside 2.3%, peak inside 3.1%, 5 of 5. Held out: the " +
    "app's own reader on the 12-21 and 12-28 clips in a desktop browser (13 scored sets, the 12-17 clips at 0.5x gave no plate): average 1.31% " +
    "against 1.65% from the blend through the same day's LiDAR rules, 1.13% against 1.77% on the seven it acted on. Standing 1.92% -> 1.81% over 35 " +
    "sets. The 0.21 shoulder step of 12-28 no longer earns with those four sets read from the plate and is withdrawn (0.2). Also the ledger's " +
    "replay now takes its blend with this lift's own outvote line (it did not on the squat). Not run on a phone. " +
    "2026-12-28, later the same day, lidarOutvotedBeyond 0.1: LiDAR led all four of the day's squats 20 to 30% from five rulers that agreed with each " +
    "other (set 3: LiDAR 2.68, the others 3.61 to 4.35), because the unlock needed NO ruler inside LiDAR's 40% window. With this line, when two or more " +
    "of the other rulers agree with each other and LiDAR sits more than 10% from their blend, LiDAR steps out of that take and is recorded. On the 18 " +
    "squat sets with a LiDAR reading, as filmed: 6.36% -> 2.50% (the 14 before 12-28, which did not choose the line: 3.49% -> 2.72%). Through the live " +
    "rules, which already carry the day's two LiDAR distance fixes, no squat row moves (1.97% over 35 sets): it is the guard for a LiDAR miss of a kind not seen yet. " +
    "2026-12-28, round forty-six, biacromialToleranceFraction 0.2 -> 0.21 (the step gate): across the 35 squat sets on record " +
    "the average goes 1.99% -> 1.97%, the wobble 2.5% -> 2.48%, held out 1.97%, lean -0.08%. The day's four sets (135x5, build " +
    "1016, 1x) shipped -11.9, +12.7, -24.9 and +16.1% on range because LiDAR led from a distance that read 1.9 to 3.8m where " +
    "the athlete stood about 2.8m away; that is fixed as two shared LiDAR rules (lidar-floor-ruler.ts), through which the four " +
    "read +4.7, +1.0, +1.5 and +4.6%. " +
    "2026-12-22, plateFirstLookInput 480 (no take filmed; held-back frames): the plate reader's first look squeezes the whole " +
    "picture to 320 and found 1 to 8 of 34 edge-on bar plates on the 2026-12-17 squats (scripts/med-ball-detector/heldout); " +
    "at 480 the same four models find 10, 21, 21 and 28, at 640 14, 32, 27 and 32. The plate's reading is recorded only on " +
    "this lift (plateRulerLeads 0), so no number moves; 480 is the cheaper step (about 2.25 times a 320 read, not timed on " +
    "a phone: read recording.plateReader seedMs / seedReads / seedInput on the next take). " +
    "2026-12-21, round forty-four, five sets of 135x5 on build 991 at 1x (set 2 had a second person walk across in front and is not " +
    "scored): range +1.6/-0.4/+0.8/+1.7%, peak +4.3/-0.8/-3.1/0.0%, mean +5.7/+13.4/+8.9/+8.7% as the settings stood. Step: " +
    "driveDistanceFromRaw 1, so a rep's mean divides the raw travel, the series its range is read off. Mean over the four sets " +
    "9.2% -> 7.6%, and over the five 12-17 sets 2.2% -> 0.8%. Older takes: 11-05 set 1 +3.4 -> +2.2%, set 2 +3.7 -> +1.2%; three " +
    "further by about 2.5 points (10-29 set 1, 11-23, 12-14). TRIED AND NOT TAKEN: restDriveEndFraction 0.1 (the rep runs on past " +
    "the arrival while the bar still moves at a tenth of its peak) read 12-21 6.6% and 12-17 1.4%, better on the day it was " +
    "written for and worse on the other; it stays 0. WITHDRAWN: the 12-17 step biacromialToleranceFraction 0.195 no longer beats " +
    "0.2 over 31 sets (a tie to 0.01%), so it is 0.2 again. No scale step earns: 0.18-0.21 shoulder, 0.16-0.2 height, 0.6-1.2 " +
    "depth, 0.15-0.25 3D all sit within 0.01% of 1.97% or worse. The squat's first learned LiDAR version at 1x " +
    "(lidar-back-squat-v2, -7.1%): the four sets 1.6% -> 1.09% held out. " +
    "2026-12-17, round forty-two (RULE #7), five sets of 135x5 on build 976, 0.5x, all 5 of 5: range +1.2/-1.3/-1.0/-2.2/-3.6%, " +
    "mean +3.7/+0.7/+2.0/-0.7/+1.4%, peak +0.5/-0.2/-2.1/-3.1/-1.4% against the OVR. Step: biacromialToleranceFraction 0.2 -> " +
    "0.195 (its first own value), the step the gate passes with the lowest average: 27 squat sets 2.03% -> 2.01%, wobble 2.48% -> " +
    "2.48%, held out 2.01%; today's five +1.98/-0.66/-0.12/-1.36/-3.01%. " +
    "2026-12-15, the step gate (client/src/lib/setting-step-gate.ts): depthRulerUncertainty 0.21 -> 0.8, chosen across every squat set on record, not one take. Average 3.19% -> 2.15%, wobble 3.64% -> 2.63%, held out 2.15%, over 22 sets; 15 sets closer, 7 a little further. 2026-12-14, round thirty-nine (the second round of the day, RULE #7), set 2, build 951 (round thirty-eight on the phone), live, 0.5x: " +
    "OVR 75.54cm / 0.74 / 1.082. Phone 72.0cm (-4.7%), 0.74 (0.0%), 1.07 (-1.1%): the fitted-slope speed held, rep peaks within 0.11. " +
    "Step: depthRulerUncertainty 0.22 -> 0.21. With the shared skeleton rule of this round in (the athlete's skeleton no longer " +
    "votes), set 2 -3.62% -> -3.60% and set 1 -1.34% -> -1.33%; the 22 squat sets average 3.11% -> 3.18% (the cost, named). Every " +
    "other ruler step moved set 2 by 0.05 or less; LiDAR leads at 0.06 and its learning step held (2.73% now, 3.24% held out). " +
    "2026-12-14, round thirty-eight (RULE #7), build 947, live path, 0.5x, OVR 29.44in = 74.78cm / 0.73 / 1.07. 5 of 5, range " +
    "-3.3% (72.3cm), mean 0.0% (0.73; rep for rep 0.71/0.72/0.79/0.67/0.76 against 0.73/0.75/0.78/0.67/0.72), peak +17% (1.25): " +
    "reps 1, 3 and 5 peaked 1.37/1.47/1.25 against the sensor's 1.14/1.17/1.02. The cause: the reported speed differences a " +
    "moving average of positions, and on the live path the samples arrive 25-50ms apart (33ms on every file-read squat), so " +
    "the average leans to whichever side has more samples and the difference swings; the position noise itself is the same " +
    "0.6-1.0cm on live and file reads. speedLineFit 1 on this lift: the speed is the slope of a line fitted through the " +
    "window's positions against their own times. Replayed with no cap: 1.11 (+3.7%), reps 1.15/1.14/1.24/0.95/1.05 against " +
    "1.14/1.13/1.17/0.92/1.02; every file-read squat on record within 0.02 of before (12-07 1.20 -> 1.19 against 1.19). A " +
    "peak cap of 1.6 was tried first and removed: it trimmed the number and left the cause. Not turned on for other lifts: " +
    "the bench's stored peaks rise 0.05-0.10 under it (they already read high, and the bench's fault is its trace) and the " +
    "rows move both ways; each wants its own take. Range: LiDAR led with its learned version, the row reads -2.61% live, no " +
    "scale number moved. Also, shared: a rep whose end a hold cut is reported to where a creep into the hold began " +
    "(creepStartBeforeRest), which moves only the held last rep of the 11-23 set 4 and 11-30 set 4 squats. " +
    "2026-12-07, round thirty-four (RULE #7), build 920, file path, 0.5x, in pants on purpose, OVR 30.12in / 0.79 / 1.19. " +
    "5 of 5, range -6.1% (71.8 against 76.5cm), mean -7.6%, peak +0.8%. No number in this record moved. LiDAR led and read " +
    "8.7% under the scale the sensor requires, the same as on 11-30 set 4 (8.7%), so this lift's step is LiDAR's first " +
    "learned version for the squat (shared/lidar-versions-on-record.json, lidar-back-squat-v1, bias -0.0879). The three " +
    "squat rows with a LiDAR reading replay -13.73 / -6.55 / -4.48% -> -4.82 / +0.20 / +2.30%. " +
    "2026-11-30, round thirty set 4 (RULE #7), build 891, file path, two other people in view, OVR 30.4in / " +
    "0.78 / 1.142. heightRulerUncertainty 0.17 -> 0.18. 5 of 5, range -7.2% (71.7 against 77.3cm), mean -5.1%, " +
    "peak -4.6%. LiDAR led at 4.406e-3 (feet 2.27m where they dwell, hands by geometry x0.933), 8.8% under the " +
    "4.829e-3 the sensor requires; the 3D pose read +1.1%, height -16%. At 0.18 the range reads -7.11% (LiDAR " +
    "carries the blend, so no body-ruler step moves it far). Open: geometry puts the bar 5-7% nearer than the " +
    "feet and the sensor wants it level with them on both LiDAR squats (required ratio 0.97 and 1.02). " +
    "2026-11-30, round thirty set 2 (RULE #7), build 886, file path, 0.5x, the first squat with LiDAR, OVR 29.3in / " +
    "0.734 / 1.066. heightRulerUncertainty 0.16 -> 0.17. As filmed 5 of 5, range -13.7% (64.2 against 74.4cm), mean " +
    "-10.1%, peak -9.0%: LiDAR led at 4.639e-3, 17% under the 5.594e-3 the sensor requires, because it read the " +
    "feet on the walk to the rack (1.95m; fixed, a shared rule: 2.79m where the feet dwell) and carried it to the " +
    "hands by the 3D pose (x1.145; now by geometry over the feet, x0.949). Replayed with both fixes the range reads " +
    "-2.05%, mean about +2.0%, peak about +3.3%. At 0.17 the range reads -1.92%. Earlier squat rows: see the ledger. " +
    "2026-11-23, round twenty-five set 4 (RULE #7), build 834 (filmed at height 0.15). " +
    "depthRulerUncertainty 0.2 -> 0.22 (its first entry). Set 4 read range +3.4% (78.8 against " +
    "30.0in, 76.2cm), mean 0.0% (0.85), peak +0.8%. On today's record (height 0.16) it replays " +
    "+4.13%; at depth 0.22, +3.85%, and set 3 also moves closer (-3.88 -> -3.83%). Squat average " +
    "over 17 sets 2.86% -> 2.73%. The height ruler step back (0.155) was the other candidate and " +
    "would have undone part of set 3's. " +
    "2026-11-23, round twenty-five set 3 (RULE #7), build 833 (filmed at 0.14). heightRulerUncertainty " +
    "0.15 -> 0.16. Set 3 read range -4.7% (73.1 against 30.2in, 76.7cm), mean 0.0% (0.83), peak -3.3%. " +
    "As filmed, all three of today's sets read low; 0.15 -> 0.16 moves set 3 -4.3 -> -3.9%, set 2 " +
    "-4.2 -> -3.5%, set 1 -3.7 -> -2.9%. The ledger now carries each squat take's grip-loosened shoulder ruler " +
    "(shoulderGripFloorFraction); with it the 15 sealed squat sets average 2.55% at 0.15 and 2.70% " +
    "at 0.16 (lean +0.3 -> +1.1%): the older side-on takes read high, today's from-behind takes low. " +
    "2026-11-23, round twenty-five set 2 (RULE #7), build 833. heightRulerUncertainty 0.14 -> " +
    "0.15. Set 2 read range -4.9% (71.5 vs 29.6in, every rep about 4.5% short), mean +1.3% (the " +
    "stand fix live), peak -2.7%; the height ruler (3.572e-3) again the lowest voter at 61.8%. As " +
    "filmed: set 2 -4.9 -> -4.2%, set 1 -5.4 -> -3.7%, average over 15 squat takes 3.70 -> 3.53%. " +
    "2026-11-23, round twenty-five (RULE #7), set 1 on build 827 (filmed from behind). " +
    "heightRulerUncertainty 0.13 -> 0.14. Range -5.4% (75.2 vs 31.3in), peak -5.4%: scale low, " +
    "the height ruler (3.038e-3) carrying 64.8% as the lowest voter. As filmed (the shoulder " +
    "ruler at its grip-loosened 0.375): today -5.4 -> -4.6%, average over the 14 squat takes " +
    "3.61 -> 3.21%. The sealed replay (shoulder at its 0.2 floor) reads the opposite way and is " +
    "the known limit on a wide-grip squat. The mean's -13% was a bug, fixed this round: rep 5 " +
    "stood a second at lockout and the stand rule only cut stands under a second " +
    "(restArrivalAfterPeak, cutStandThePhaseEndsIn) -- 0.65 -> 0.74 against 0.75. " +
    "2026-11-20, round twenty-four (RULE #7), set 3 on build 809, in shorts. heightRulerUncertainty " +
    "0.14 -> 0.13 (back to round eighteen's value). Set 3 read range +4.0% (81.6 vs 30.9in), mean " +
    "+8.8%, peak +8.1%: scale high, and the height ruler (3.571e-3) was the lowest voter. Re-blended " +
    "with the uncertainties the phone stated: set 3 range +3.96 -> +3.20% (mean and peak 0.7 point " +
    "closer); set 2 range -0.23 -> -1.25% (mean +2.3 -> +1.3%, peak +5.1 -> +4.0%); set 1 range " +
    "-1.55 -> -2.14%. The window was tried first and REFUSED: any driveOnsetFraction under 0.01 " +
    "brings the 11-09 squat's lockout stand back into rep 5 (0.27 against a flat sensor, set " +
    "spread 0.29 -> 0.52), re-opening round twelve's fake-fatigue bug. " +
    "2026-11-20, round twenty-three (RULE #7), set 2 on build 807. driveOnsetFraction 0.02 -> 0.01. " +
    "Set 2 read range -0.2% (77.8 vs 30.7in), mean +5.8%, peak +5.1%; set 1 mean +3.3%. The range " +
    "is right, so the mean's error is the window. Replayed: set 2 mean +4.7% -> +2.3%, set 1 " +
    "+3.3% -> +2.2%, peak and range unmoved, every rep count unchanged. 0 is the next step " +
    "(+1.2% / +1.1%). The peak (+5.1% on set 2, -0.7% on set 1) is left for the next take. " +
    "2026-11-20, round twenty-two (RULE #7). heightRulerUncertainty 0.13 -> 0.14. 135x5 on build " +
    "797 in sweatpants read range -2.1% (77.8cm vs the OVR's 31.3in), mean +3.3%, peak -1.4%; the " +
    "height ruler (3.489e-3) again sat lowest. The blend run with the uncertainties the phone stated " +
    "(the shoulder ruler grip-loosened to 0.469) reads range -2.14 -> -1.55%, peak -1.40 -> -0.80%, " +
    "mean +3.26 -> +3.89% (the mean is high from a push window ~3% short, not scale): total off " +
    "6.8 -> 6.2 points. The sealed ledger replay reads the earlier squats about 1 point higher " +
    "(average 2.33% -> 3.07%), but it knows the shoulder ruler only at its 0.2 floor, not the " +
    "grip-loosened value the phone used, and as filmed those squats read LOW (11-16 set 2 -3.1%). " +
    "Reported, not a veto. " +
    "2026-11-16, round eighteen, Scott's rule (one fix per lift per take toward the OVR, RULE #7). " +
    "heightRulerUncertainty 0.12 -> 0.13. Set 2 on build 769 (135x5, file path, 5 of 5) read range " +
    "-3.1%, mean +1.2%, peak -4.1% against the OVR (29.6in / 0.81 / 1.21); its height ruler (3.536e-3) " +
    "sat under the scale the OVR's range requires (3.845e-3). At 0.13: range -2.5%, peak -3.6%, mean " +
    "+1.8%. 0.18 would land the range on 0 and was swept: it takes the earlier squat ledger rows from " +
    "an average |error| of 2.1% to 4.0% (most from about +2% to +7-9%), so the step is one notch; " +
    "at 0.13 their average reads 2.5%. " +
    "2026-11-09, round twelve. driveOnsetFraction 0 -> 0.02, PUTTING BACK THE VALUE ROUND NINE " +
    "REMOVED, on evidence round nine did not have: a set with PAUSES in it. At 0 the reported " +
    "window has no speed-based close at all -- the threshold is zero, so trimPhaseToDrive never " +
    "closes early and the window is whatever the phase and the rest rule leave it. That is not a " +
    "small value, it is a different KIND of value, and it is structurally unprotected against any " +
    "non-moving time inside the phase. Round nine's own argument for it ('a positive fraction only " +
    "ever trims the zero-speed turnaround samples, which the sensor counts') is true of a " +
    "continuous set and was measured on four of them. On 2026-11-09 Scott stood 0.20-0.37s at " +
    "lockout between reps and the set read -40.3% against the sensor (0.43 against 0.72) with a " +
    "fake 54% velocity loss across a set the sensor says was flat. Swept over all five paired " +
    "squats WITH the round-twelve rest fix in (see bar-tracking.ts, REST_AT_TOP_MIN_SECONDS): at 0 " +
    "they read -0.2 / -1.1 / +2.2 / +1.4 / -34.1% (bias -6.3%, worst 34.1%), at 0.02 they read " +
    "+1.8 / +2.2 / +4.6 / +2.7 / -16.2% (bias -1.0%, worst 16.2%). So the four continuous takes " +
    "pay 2-3 points and all four stay inside 5%, the bias falls sixfold and the worst case halves. " +
    "0.03 is NOT the next step and buys nothing: the 11-09 take reads -16.2% there too (the " +
    "threshold has already passed the last slow sample of every rep) while the four continuous " +
    "takes each give up another point. The next paused squat is what says whether to move again. " +
    "Rep counts and range of motion unchanged at every value; no other lift reads this record. " +
    "2026-11-05, round ten. heightRulerUncertainty 0.11 -> 0.12, the same one-point step round two " +
    "took (0.1 -> 0.11), worth about +1% of scale on every squat take. Set 2 beside the OVR (135x5, " +
    "build 712, file path) read its range -2.7% as filmed and set 1 -1.9%; across the eight squat " +
    "rows the ledger holds (10-04, 10-05, 10-19 x2, 10-29 x2, 11-05 x2) the as-filmed and live " +
    "errors read -4.8 / -1.7 / -2.0 / +2.1 / +1.2 / +1.6 / -1.9 / -2.7, five of eight low, mean -1.0%, " +
    "scatter 2.4% -- so this is the one-point step and not a fit (Rule #6), and the four TRACED " +
    "squats all read low. Two other squat moves were measured this round and rejected: reading the " +
    "rep's range off the smoothed series (lands the four squats inside 1% and reads 2-12 points high " +
    "on the fifteen other paired takes, see the romCm comment in bar-tracking.ts) and the raw extreme " +
    "within 1-3 samples of each endpoint (moves no squat). The mean's +2.4% on both sets is a " +
    "phase edge one sample short of the sensor's concentric on 30fps samples, not a window. " +
    "2026-11-05, round nine. driveOnsetFraction 0.02 -> 0 (the whole travel window) and " +
    "velocitySmoothingMs 165 -> 130, both on this lift only. The 2026-11-05 squat beside the OVR " +
    "(135x5, build 710, analysed on the file path) read its mean +4.8% at 0.02 and +2.4% at 0, and " +
    "the sweep shows nothing between the two moves it: at 0.015, 0.01 and 0.005 every squat take " +
    "reads exactly as at 0.02, because the only samples the trim ever removes are the zero-speed " +
    "turnaround samples at each end of the phase, which the sensor counts. Over the five paired " +
    "squats the mean error is +1.2 / 0.0 / +2.0 / +2.2 / +4.8% at 0.02 and 0.0 / -3.5 / 0.0 / -1.1 " +
    "/ +2.4% at 0 (average +2.0% -> -0.4%); the 10-19 take is the cost, 3.5 points, written here. " +
    "The peak read 4-9% under the sensor on every paired squat at 165ms (-5.5 / -4.2 / -9.2 on " +
    "11-05, 10-29, 10-19); the smoother is a time window over 33ms samples, so 165 is five samples " +
    "and the next narrower window is three (130; 140 and 150 read as 165, 100 and 120 as 130): " +
    "-3.9 / -3.3 / -8.5. One notch, every take the same way, the mean untouched (a window moves " +
    "the mean, a smoothing the peak). Rep counts and range of motion unchanged at both. " +
    "2026-11-05, round eight, the first velocity number fitted on the squat's actual drive (every one " +
    "before it was fitted on the lowering -- see VELOCITY_OVERRIDES_REMOVED_2026_11_05). " +
    "driveOnsetFraction 0.04 -> 0.02 on this lift only. With the direction rule corrected the four " +
    "paired squats (10-19 set 2, 10-29 sets 1 and 2 beside the OVR, 10-01 set 1) read their mean " +
    "+2.3 / +5.0 / +4.8 / +4.8% at the shared 0.04, +0.0 / +1.2 / +2.4 / +1.8% at 0.02 and -1.2 / " +
    "0.0 / -1.2 / -0.2% at 0.0 -- every take the same way, and the squat is the one lift whose " +
    "corrected drive reads the sensor rep for rep (10-29 set 1: 0.88 / 0.80 / 0.85 / 0.76 / 0.72 " +
    "against 0.87 / 0.83 / 0.82 / 0.77 / 0.74). 0.02 is the small step; 0.0 (the whole travel " +
    "window) is the next if the next squat still reads high. Rep counts unchanged at every value, " +
    "the peak untouched (a window moves the mean), the RDL, bench, row and press traces untouched by " +
    "construction. " +
    "2026-10-29. heightRulerUncertainty 0.1 -> 0.11 on this lift only, the first of the SMALL steps " +
    "Scott asked for (\"small adjustments on everything ... until we get to 0%\"). Against the OVR the " +
    "squat's range of motion has read LOW on the last four paired takes (-5.3, -1.5, -1.9, -1.3% on " +
    "10-19 x2 and 10-29 x2) with one signature every time: the height ruler 6-10% under the scale " +
    "the sensor requires at 75% of the weight, the two body rulers 10-20% over it. Stating the " +
    "height ruler a tenth less certain moves about four points of weight from the low voter to the " +
    "high ones, about +0.8% on the blend, replayed on all six squat ledger rows and no other lift's. " +
    "Not a refit of HEIGHT_RULER_UNCERTAINTY, which is shared and was fitted on a squat AND an RDL.",
  "Romanian Deadlift":
    "2026-12-29, the plate's own height sets the size (plateRulerSetsScale 1; no take was filmed for it). The 12-28 sets saved +18.7 / +23.2 / +8.8 / " +
    "+0.4% range; the phone's own plate read measured 49.7 / 50.0 / 49.3cm against the OVR's 48.8 / 48.4 / 48.1 on sets 1 to 3 (set 4's path gave no " +
    "reps, so it keeps the blend). With the hands' reps measured by the plate's ruler those three replay to +1.9 / +3.3 / +2.6%, 8 of 8. Held out, " +
    "the app's own reader on the 12-21 and 12-28 clips in a desktop browser (12 scored sets): average 4.65% against 7.71% from the blend, 3.40% " +
    "against 8.66% on the seven it acted on. Standing 7.44% -> 6.54% over 33 sets. Reading the whole set from the plate's path was tried and not " +
    "taken: it counted 8 of 8 on all seven and its mean sat 4.6% out against 5.9%, but its peak sat 11.1% out against 6.5% (the path is read at 7.5 " +
    "moments a second). Not run on a phone. " +
    "2026-12-28, later the same day, lidarOutvotedBeyond 0.1: LiDAR led all four of the day's sets while one to three rulers sat inside its 40% window, so " +
    "overwatch never unlocked it. With this line, when two or more of the other rulers agree with each other and LiDAR sits more than 10% from " +
    "their blend, LiDAR steps out of that take and is recorded. On the 17 RDL sets with a LiDAR reading: as filmed 10.29% -> 9.47% (the 13 before " +
    "12-28: 9.52% -> 9.17%); through the live rules one set moves, 12-17 set 5, +14.8% -> +7.9%, and the 33-set average goes 7.54% -> 7.37% (with the shoulder floor back at 0.16). " +
    "Shared at 0.2 the same line takes the single-arm row's 33 LiDAR sets from 8.03% to 11.44%, so it is this lift's own. " +
    "The 0.15 shoulder step below was WITHDRAWN with it (wobble 9.06% -> 9.07% once the line is in); the floor is 0.16 again. " +
    "2026-12-28, round forty-six, biacromialToleranceFraction 0.16 -> 0.15 (the step gate, withdrawn the same day): across the 33 RDL sets on record the average goes " +
    "7.58% -> 7.54%, the wobble stays 9.33%, held out 7.54%, lean +0.3%. (plateScaleBias 0.98 passed the gate too and was not taken: " +
    "it moved the 12-14 set 2's earned plate from -10.69% to -11.21%.) The day's four sets (135x8, build 1016, 1x) " +
    "shipped +18.7, +23.2, +8.8 and +0.4% on range with LiDAR leading from the scene's depth on three of them; through the " +
    "two shared LiDAR rules of the day they read -12.0, -6.5, -19.0 and +3.8%. The bar travelled 109 to 139 picture units a " +
    "rep between sets filmed from one spot, so the rest is the trace, not a scale setting. " +
    "2026-12-22, plateFirstLookInput 480 (no take filmed; held-back frames): the plate reader's first look squeezes the whole " +
    "picture to 320 and found 1 to 8 of 34 edge-on bar plates on the 2026-12-17 squats (scripts/med-ball-detector/heldout); " +
    "at 480 the same four models find 10, 21, 21 and 28, at 640 14, 32, 27 and 32. The plate's reading is recorded only on " +
    "this lift (plateRulerLeads 0), so no number moves; 480 is the cheaper step (about 2.25 times a 320 read, not timed on " +
    "a phone: read recording.plateReader seedMs / seedReads / seedInput on the next take). " +
    "2026-12-21, round forty-four, five sets of 135x8 on build 991 at 1x, filmed from behind (set 2 had a second person in the " +
    "picture and is not scored): range +5.9/-5.5/-8.9/+5.1% on the ledger. No step earns over 29 sets (average 7.2%, wobble " +
    "8.9%): depth 0.26-0.35, 3D 0.085-0.1, shoulder floor 0.15-0.18 all tie or raise the wobble. WITHDRAWN: the 12-17 step " +
    "depthRulerUncertainty 0.28 raised the wobble 8.85% -> 8.86% with these sets in, so it is 0.3 again. A learned LiDAR version at " +
    "1x (lidar-romanian-deadlift-v2, +4.4%): 6.34% -> 6.25% held out. " +
    "2026-12-17, round forty-two (RULE #7), five sets of 135x8 on build 976, 0.5x, all 8 of 8. OVR 57.59/61.47/56.18/53.92/" +
    "56.36cm; phone as filmed +5.23/+3.30/-9.09/-16.76/+14.74% on range. Step: depthRulerUncertainty 0.3 -> 0.28, the one RDL " +
    "scale step the gate passes: 25 RDL sets 7.35% -> 7.34%, wobble 9.15% -> 9.15%, held out 7.34%; today's five +5.35/+3.36/" +
    "-8.96/-16.70/+14.76%. Everything else was swept and refused (shoulder floor, 3D pose, plate bias: each raises the wobble), " +
    "and removing LiDAR's learned version reads 7.95% over the 25. The spread is LiDAR and the 3D pose moving together, -19% " +
    "on set 4 and +5% on set 5: LiDAR's hand distance comes through the 3D pose's depth ratio. Bug fixed the same round " +
    "(shared): a count-trimmed rep the camera did not see goes before one it saw (set 3 lost pull 1 to a two-frame rise at " +
    "9-18% confidence after the set-down). " +
    "2026-12-14, round thirty-nine (RULE #7), set 2, build 951 with the arm check and the riding plate on: OVR 56.52cm / 0.83 / " +
    "1.42. Phone 44.2cm (-21.8%), 0.67, 1.13. The arm check acted (40 wrists refused) and the two arms read equal (0.98), so this is " +
    "not set 1's fault. Step: biacromialToleranceFraction 0.17 -> 0.16. With the skeleton out of the vote (shared, this round: " +
    "set 2 -21.65% -> -16.88%), the step takes set 2 to -16.81% and the 20 RDL sets 7.07% -> 7.04%. The rest of the gap is open: " +
    "LiDAR reads the RDL about 10% low on both 12-14 sets and 22% high on 12-07. Then earnedPlateJoins 1 (Scott: \"Build " +
    "plate rule\"): a plate that rode with the hands and whose box is a believable size joins the agreeing group and cannot be " +
    "outvoted (plate-earns-its-vote.ts). Set 2 -16.81% -> -10.69%; no other row on record moves (the old detector\'s -50% " +
    "plates are boxed 2x, the 12-07 plate wandered 0.48 grips). It rests on the two 12-14 takes; the next RDLs are its test. " +
    "2026-12-14, round thirty-eight (RULE #7), build 947, live path, 0.5x, OVR 20.36in = 51.72cm / 0.70 / 1.20. 8 of 8, range " +
    "-14.5% (44.2cm), mean -30% (0.49), peak -26% (0.89). The cause is the wrists, not the scale: at the bottom of the pulls " +
    "the right wrist was seen at 0.14-0.3 and read 15-20cm up the arm (shoulder to wrist 42-50cm against the left arm's " +
    "62-68cm), and the bar point is the middle of the two wrists; the plate, tracked on 658 of 711 frames, travelled the full " +
    "53cm and was not asked. Two checks, each at this lift's own line and counted on every other bar lift without acting: " +
    "maxArmLengthMismatch 0.15 (the wrist whose arm left the take's right/left ratio is dropped for the frame) and " +
    "plateOverHandsDisputeGrips 0.08 (an earned plate that is riding the bar places it when the hands sit further than that " +
    "from it). Simulated on the stored wrists and plate centres: 51.9cm (+0.3%), mean 0.70 (0.0%), peak 1.16 (-3.3%), reps " +
    "52.8/50.9/46.6/53.5/50.9/53.4/48.7 against 54.6/53.1/50.0/49.0/50.3/53.3/55.1. Not run on a phone. Shared: the eighth " +
    "rep crept 7cm for 1.2s into its hold and read 1.58s at 0.32 m/s against the OVR's 0.78s at 0.62; a rep cut by a hold " +
    "is now reported to where the creep began (0.76s, 0.73). Scale: LiDAR's first learned version for this lift " +
    "(lidar-romanian-deadlift-v1, bias 0.0759) and the learned ruler trust the camera memory adopted (3D pose 0.13 -> 0.09, " +
    "shoulder floor 0.28 -> 0.17, depth 0.6 -> 0.3): 19 rows average 7.89% -> 6.53%, the 12-07 row +24.2 -> +8.1, 11-30 " +
    "+1.9 -> -1.5, today -1.55; rows that pay: 10-19 set 1 +3.5 -> +5.1, 10-29 +19.5 -> +20.9, 11-16 set 2 +14.5 -> +16.4, " +
    "11-23 set 2 +5.2 -> +7.7. " +
    "2026-12-07, round thirty-four (RULE #7), build 920, live path, 0.5x, in pants on purpose, OVR 22.89in / 0.78 / 1.31. " +
    "8 of 8, range +24.7% (72.5 against 58.13cm), mean +20%, peak +29%. A bug first: LiDAR led 22% over the scale the " +
    "sensor requires, because its floor scan put the lens at 1.786m on 7% floor; a thin scan is now held against the " +
    "athlete's standing height (lidar-floor-ruler.ts), which replays this take at about +9.6%. Then this lift's step: " +
    "body3DCorrectedUncertainty 0.14 -> 0.13 (the 3D bone read -2.7% on this take). Ledger replay of the take as filmed " +
    "+24.72% -> +24.20%, the 11-30 take +2.19% -> +1.88%; the 18 RDL rows average 7.86% -> 7.89%. " +
    "2026-11-30, round thirty set 2 (RULE #7), build 886, file path, 0.5x, the first RDL with LiDAR, OVR 23.4in / " +
    "0.876 / 1.49. body3DCorrectedUncertainty 0.15 -> 0.14. 8 of 8, range +2.5% (60.8 against 59.3cm), mean +9.6%, " +
    "peak +7.4%. LiDAR led at 4.909e-3 (+0.8% against the sensor) with the remembered bones, 3D pose and shoulder " +
    "joining. At 0.14 the range reads +2.27% and both speeds move the same way. Carrying LiDAR to the hands by " +
    "geometry instead of the 3D pose reads -14% on this take, so a hinge keeps the pose ratio (one take, Rule #6). " +
    "2026-11-23, round twenty-five set 4 (RULE #7), build 834, the first RDL where the remembered " +
    "bones voted (2 limbs, 0.08, +10.2%). body3DCorrectedUncertainty 0.155 -> 0.15. OVR 25.2in " +
    "(64.01cm), 0.95, 1.61; Forge 69.4cm (+8.4%), 1.01 (+6.3%), 1.62 (+0.6%). Replays +8.30% -> " +
    "+8.16% (set 3 +11.79% -> +11.67%); RDL average over 16 sets 7.01% -> 7.06%, reported. " +
    "2026-11-23, round twenty-five (RULE #7), set 3 on build 833, filmed from behind. " +
    "body3DCorrectedUncertainty 0.16 -> 0.155. OVR 24.5in (62.23cm), mean 0.89, peak 1.56; Forge " +
    "read 67.2cm (+8.0%), mean 1.05, peak 1.64. Every ruler read high (3D torso +2.2%, shoulder " +
    "+20%) and the remembered bones +13%, so on today's pipeline (body memory voting) the take " +
    "replays +11.91%; at 0.155 it replays +11.79%, the smallest step that moves it toward the OVR. " +
    "Ledger replay on the other 14 RDL sets: average 6.86% -> 6.92% (the sets that read low move " +
    "further low by about 0.3 points). Reported, not a veto (RULE #7). " +
    "2026-11-23, round twenty-five (RULE #7), set 1 on build 827, filmed from behind. " +
    "body3DCorrectedUncertainty 0.2 -> 0.16 (its first entry). Range +7.7% (65.1 vs 23.8in), " +
    "mean +14%, peak +10%. The 3D torso read 3.987e-3 against the 3.988e-3 the OVR requires; " +
    "the shoulder ruler (4.701e-3, +18%) held 33.8% and pulled the blend high. As filmed: today " +
    "+7.7 -> +5.7%, average over the RDL takes 9.36 -> 8.40%; the 11-20 set 2 (which read low) " +
    "pays -6.2 -> -7.8%. The rest of the mean is the window (phases about 6-8% shorter than the " +
    "OVR's), recorded for next. " +
    "2026-11-20, round twenty-three (RULE #7), set 2 on build 807. biacromialToleranceFraction " +
    "0.3 -> 0.28. Set 2 read range -6.2% (57.2cm vs 24.0in), mean 0.0%, peak -2.0%. Re-blended: " +
    "range -5.8%, peak -1.6%, mean +0.4% (total off 8.2 -> 7.8 points). Set 1 moves +0.6% on all " +
    "three (range -0.3 -> +0.3%). Most of set 2's short range is reps 1, 3, 6 and 8 reading 7-12cm " +
    "under the sensor while the other four sit inside 2%: tracking on those pulls, not scale. " +
    "2026-11-20, round twenty-two (RULE #7). maxPeakToMeanRatio 1.75 -> 1.66, the OVR's own " +
    "peak/mean on this set (1.60 to 1.74 per rep, 1.66 average). 135x8 on build 797: range -0.3% " +
    "(59.5cm vs 23.5in), mean +1.1%, peak 1.60 vs 1.49 (+7.4%), every rep's peak at or near the cap. " +
    "Replayed through the real pipeline: 1.75 reproduces the phone exactly (1.60); 1.66 reads 1.51 " +
    "(+1.3%); range and mean do not move. The 11-16 set 1 RDL (OVR peak 1.66) goes 1.77 -> 1.70 " +
    "(+6.6% -> +2.4%); set 2 (1.19) is unchanged. Older replays: 11-05 set 1 +18.6% -> +13.0%, " +
    "11-05 set 2 +13.9% -> +10.1%, 10-19 set 2 +18% -> +13%; the 10-29 set 1, already low, goes " +
    "-5.2% -> -8.4% (1.46 -> 1.41 against 1.54). " +
    "2026-11-16, round eighteen, Scott's rule (one fix per lift per take toward the OVR, RULE #7). " +
    "biacromialToleranceFraction 0.2 -> 0.3. Set 2 on build 769 (135x7; logged 8, the extra rep is " +
    "the pickup off the floor) read range of motion +22.7% on every rep (1.24-1.31x the OVR's 24.3in) " +
    "with both voters high: shoulder 4.896e-3 and the collapsed 3D pair 4.144e-3 against ~3.53e-3 " +
    "required; the shoulder span read 10-17% high on both of today's sets. At 0.3: +22.7% -> +18.8%, " +
    "and the RDL ledger rows' average |error| falls 6.6% -> 5.8%. 0.6 was swept (+14.5% today) and " +
    "raises that average to about 6.5%. " +
    "2026-11-16, round seventeen. maxPeakToMeanRatio 2 -> 1.75 on this lift only, fitted on the " +
    "DRIVES (the 2.5 it once carried was fitted on the lowering and stays removed). The sensor's own " +
    "peak over its own mean on an RDL is 1.73 / 1.66 / 1.62 / 1.71 on the four paired sets with a " +
    "trace (11-05 x2, 11-09, 11-16) and 1.67-1.76 on every rep of the 11-16 set, while Forge capped " +
    "7 of 8 reps at exactly 2.0 on 11-16 (trace.repPeaksCappedToMeanRatio 7): the raw peak is sample " +
    "noise and the cap is the number being reported. At 1.75 the set peak reads +29.8 -> +18.6% " +
    "(11-05 set 1), +19.0 -> +13.9% (11-05 set 2), +19.9 -> +6.6% (11-16), and -11.4 -> -20.3% on " +
    "11-09 set 1, whose mean is 26% low on a scale fault, so its peak was near the sensor only by " +
    "cancellation; with each take's mean error divided out the peak sits within 2.4% on three of " +
    "four. Rep counts, means and ranges unchanged (the cap touches peaks only). Smoothing was swept " +
    "(250, 330ms) and does not do this consistently. " +
    "2026-11-05, round ten. driveOnsetFraction 0.02 -> 0 (the whole travel window), the step round " +
    "nine named as next, costed after the rest-at-top rule (bar-tracking.ts, restArrivalAfterPeak) " +
    "gave both 11-05 sets and the 10-19 take their eighth pull: at 0.02 -> 0 the mean reads " +
    "+20.0% -> +15.8% on set 2 (135x8, build 712, live), +25.8% -> +16.1% on set 1, +32.2% -> " +
    "+7.8% on 10-29 set 1 and +25.8% -> +22.5% on 10-19 set 2. Every take the same way, rep counts " +
    "and ranges unchanged by the window, the peak untouched (+19% on set 2, +30% on set 1, not " +
    "fitted: a more peaked profile on the same distance). " +
    "2026-11-05, round nine. driveOnsetFraction 0.04 -> 0.02 on this lift only, the same first step " +
    "the squat took in round eight. The 2026-11-05 RDL beside the OVR (135x8, build 710, live path) " +
    "read its mean +35.5% at 0.04 and +29.0% at 0.02 (+17.2% at 0); the two earlier traced RDLs " +
    "read +45.6 -> +32.2% (10-29 set 1, a scale fault of +35% in it) and +30.3 -> +25.8% (10-19 " +
    "set 2). Every take the same way, rep counts and range of motion unchanged, the peak untouched. " +
    "0 is the next step. What is NOT fitted, with its costing: the RDL's peaks read +29 to +35% on " +
    "every rep of every take and only a 400ms smoothing (12 samples over a 15-sample drive) reaches " +
    "the sensor, which is a blur and not a peak; and a shoulder-floor step (biacromialToleranceFraction " +
    "0.2 -> 0.21, to take 2 points off today's +4% scale) was replayed on the six RDL ledger rows and " +
    "moved three toward the sensor and three away by 0.3 points each, so it does not ship. " +
    "2026-10-29 (the maxPeakToMeanRatio 2.5 that shipped beside this was REMOVED 2026-11-05: the " +
    "peaks it released were the lowering's, see VELOCITY_OVERRIDES_REMOVED_2026_11_05). " +
    "depthRulerUncertainty 0.2 -> 0.6 on this lift only: the depth ruler read HIGH against the sensor " +
    "on five of five RDL takes (+10, +8, +35, +27, +44% on 10-04, 10-05, 10-19 x2, 10-29) while the " +
    "in-plane bone read -9, -17, -1, -1, +16, and the collapse averaged them equally, so the pair's " +
    "witness carried half the depth ruler's error into every hinge. 0.6 states it as the instrument " +
    "it has measured as on a hinge (three times the bone's 0.2, a ninth of the weight), which is a " +
    "judgement about an uncertainty and not a fit of a bias; replayed on all five ledger rows it takes " +
    "the RDL's median error from 12.0% to under 8% and moves no squat row, since the squat's record " +
    "still states 0.2 for both.",
  "Pendlay Row":
    "2026-10-30, round four, build 701 beside the OVR. depthRulerUncertainty 0.2 -> 0.6 on this lift " +
    "only, the same statement the Romanian Deadlift's record makes about the same instrument on a " +
    "hinge: the depth ruler read -64% of the scale the sensor requires on 10-30 (0.00126 against " +
    "0.00347), -22% on 10-09 set 1, -27% on 10-09 set 3 and +0.4% on 10-09 set 2, while the in-plane " +
    "bone read -15%, -9%, -21% and -3% -- a hinge filmed oblique puts the wrist's depth where the " +
    "collapse's equal weighting carries half of that error into the pair's one witness. At 0.6 (a " +
    "ninth of the bone's weight) the four paired row takes read +0.6%, -2.7%, -2.4%, -15.2% where they " +
    "read -10.8%, -7.3%, -1.1%, -17.5% at 0.2: median |error| 9.0% -> 2.6%, the one cost being set 2's " +
    "1.3 points, written here rather than averaged away. An uncertainty, not a bias: the row's depth " +
    "ruler reads LOW where the RDL's reads HIGH, which is exactly why neither lift's record states a " +
    "correction. Replayed through reconcileScaleEstimates on all four; no squat, RDL or bench row " +
    "moves, since each reads its own record.",
  "Dumbbell Shoulder Press":
    "2026-12-29, round forty-seven (RULE #7), five sets, 30lb x8, build 1020 at 1x, filmed into low sun through an open door (sets 1-2 in a " +
    "jacket), every set 8 of 8. OVR (Push Press, the last 8 reps count). Range as filmed +2.6 / +24.0 / -6.1 / +8.3 / +7.1%, mean +6.8 / +24.2 / " +
    "-5.8 / -3.0 / +2.7%. Set 2 (jacket): every ruler read high together (LiDAR's depth at the feet 2.20, the 3D bone 2.43, the stored skeleton " +
    "2.27 against the 1.93 the sensor needs), so no vote can land it. STEP through the gate: heightRulerUncertainty 0.42 -> 0.44, average 8.36% " +
    "-> 8.32%, wobble 8.92% -> 8.91%, held out 8.32%, over 32 sets; no take moves by more than 0.15 of a point. The 12-18 step 0.4 -> 0.42 " +
    "stopped passing the gate on its own once these five sets were counted (wobble 8.91% -> 8.92%); it is kept because the setting it led to " +
    "is the base of this one. " +
    "2026-12-29, lidarOutvotedBeyond 0.2 (no take was filmed for it), from the bad-LiDAR stress test (client/src/lib/lidar-stress.ts): with the " +
    "press's 17 LiDAR takes pushed 30% long and short the lift read 23.1 / 18.2% without a line and 13.7 / 10.5% with it; no take on record moves " +
    "(8.30% over 27 sets both ways). A tighter line costs the lift (0.1: 9.11%), so the press is still listed as unguarded " +
    "(shared/lidar-stress-on-record.json). " +
    "2026-12-22, round forty-five, later the same day, PEAK CAP: maxPeakToMeanRatio 1.58 -> 1.52, judged on every press take with a stored " +
    "trace and an OVR peak (22 takes, 11-06 to 12-22), not on one day. What the replay showed first: the raw peak reads " +
    "+36% on average with the cap lifted (as much as +105%), so on this lift EVERY rep's peak is the cap times its mean, " +
    "and the cap is the OVR's own peak-over-mean or it is nothing. The OVR's ratio over the 22 takes: mean 1.533, median " +
    "1.511 (1.44 to 1.70; 1.485 median on the eleven takes from 12-08). The phone's ratio against the OVR's, take by take: " +
    "at 1.58 it runs +3.06% high (mean miss 4.50%), at 1.52 -0.54% (3.38%), at 1.50 -1.72% (3.36%). Peak against the " +
    "OVR over the 22: mean miss 16.20% -> 13.16%, bias +14.45% -> +10.43%; held out (the cap chosen on the other 21 by " +
    "the ratio, then read on the take left out) 12.80%. No rep count, range or mean moves on any take (the cap touches " +
    "the peak only). Per take, peak before -> after, 11-06 +52.3 -> +46.4; 11-10 +41.8 / +19.6 / +18.2 -> +36.6 / +15.1 / " +
    "+13.8; 11-17 +9.4 -> +5.0; 12-01 -11.0 / +5.2 -> -14.4 / +1.5; 12-04 +5.0 -> +1.4; 12-08 +18.3 -> +13.4; 12-11 -7.5 " +
    "-> -11.0; 12-15 -0.8 / +25.6 -> -4.5 / +20.7; 12-18 +22.7 / +17.4 / +5.1 / +17.3 / +23.3 -> +18.6 / +13.4 / +2.6 / " +
    "+13.5 / +18.2; 12-22 +11.6 / +16.9 / +7.9 / +13.3 / +6.0 -> +7.8 / +13.3 / +3.7 / +8.8 / +5.3 (the three takes that " +
    "read low on the peak read lower: they read low on range and mean by the same amount, which is scale, not the cap). " +
    "NOT taken, each swept on the same 22: a lower cap chosen on the peak itself (1.40 gives 9.14%, and every lower value " +
    "is better still, because it would be paying for the +13% scale and mean miss with a peak read too low); the fitted-" +
    "slope speed the squat uses (speedLineFit 1: 15.90%, and 25.23% with the cap lifted); smoothing 130 / 200 / 240ms " +
    "(16.53 / 16.38 / 15.85%). The earlier steps 1.5 -> 1.52 -> 1.55 -> 1.58 (12-01, 12-08, 12-15) each followed one take. " +
    "2026-12-22, round forty-five (RULE #7), five sets, 30lb x8, build 1000 at 1x, every set 8 of 8: sets 1-2 in a jacket, " +
    "3-4 in shirt and shorts, set 5 with a second person in the picture (Scott, on purpose). OVR (Push Press, 10-11 reps, " +
    "the last 8 count). Range as filmed +3.2 / +7.4 / +3.8 / +4.7 / +20.8%, mean +2.9 / +11.9 / +2.1 / +4.5 / +18.9%, peak " +
    "+13.9 / +16.2 / +7.9 / +11.8 / +6.7%. LiDAR applied its 1x version (lidar-dumbbell-shoulder-press-v2). Set 5: the 3D " +
    "bone ruler read 3.196 against 2.92-3.02 on sets 1-4 and the lifter was swapped on 203 frames; not fixed, see the " +
    "status board. STEP through the gate: body3DCorrectedUncertainty 0.07 -> 0.08, average 8.46% -> 8.3%, wobble 8.77% -> " +
    "8.7%, held out 8.3%, over 27 sets (0.09 and 0.1 also pass; one small step). " +
    "2026-12-21, LiDAR's own version for the 1x lens and the mean over the raw travel (no take was filmed for either). " +
    "LiDAR: the press's first learned version was learned on 0.5x takes, where LiDAR read 22-32% under the scale the OVR " +
    "requires; on the five 1x sets of 2026-12-18 it read 9-21% under, the 0.5x version was applied anyway and the range " +
    "read +13.1 / +13.0 / -0.5 / +8.5 / +15.8%. A version now belongs to one lens (shared/lidar-learning.ts); " +
    "lidar-dumbbell-shoulder-press-v2 (bias -0.1221) is the 1x one: +8.4 / +7.0 / -5.8 / +3.1 / +10.6% (average 10.17% -> " +
    "7.01%; 8.62% held out, each set predicted from the other four), and the lift's average over its 22 sets goes 9.29% -> " +
    "8.56%. The mean: On all twenty takes of 2026-12-18 the smoothed travel a rep's mean was built on ran 3.2-6.7% longer " +
    "than the raw range the rep reports (the smoother overshoots each turning point), so the mean read that much high " +
    "against a sensor whose mean is its own range over its own time. driveDistanceFromRaw 1 reads the mean's distance off " +
    "the raw points, the series the range is read off. A switch in this lift's own record; the legs keep the smoothed " +
    "travel (the squat's matched the sensor in round nine). Not filmed for; measured on stored traces. Press, the five " +
    "12-18 sets at the scale they shipped on: mean +19.7 / +14.6 / +4.7 / +14.8 / +21.0% before, +14.7 / +9.6 / 0.0 / +9.3 " +
    "/ +16.2% after; the six earlier sets with a stored trace and an OVR mean: average 11.50% -> 10.06%, four closer and " +
    "two further (the two whose range reads 9% low). " +
    "2026-12-18, round forty-three (RULE #7), five sets, 30lb x8, build 984, every set 8 of 8. OVR (Push Press, 11 reps, the first 3 set-up on Scott's word) reps 4-11. Range +13.2/+13.0/-0.4/+8.5/+15.9% with the rep-by-rep shape matching the sensor; LiDAR applied its learned version (lidar-dumbbell-shoulder-press-v1). STEP through the gate: heightRulerUncertainty 0.4 -> 0.42, average 9.32% -> 9.29%, wobble 9.28% -> 9.27%, held out 9.29%, over 22 sets; 0.45 also passes and is the next step. " +
    "2026-12-15, the step gate: biacromialToleranceFraction 0.4 -> 0.8 across every press set on record. Average 9.35% -> 9.06%, wobble 10.02% -> 9.98%, held out 9.06%, over 17 sets. 2026-12-15, round forty-one (RULE #7), set 2, build 959, 30lb. OVR (Push Press) reps 4-11 (the first 3 set-ups): 53.34cm, " +
    "0.925, 1.441. As filmed 7 of 8 at 64-68cm each, 66.1cm (+23.9%), 1.17, 1.85: press 1 rose glued to the clean and the " +
    "set-down read as two more reps; the count-met rescue refused the candidate that cut both (8, nearer the count) because it " +
    "only took one exactly as near (BUG, fixed as a shared rule: a candidate nearer the count wins outright). 8 of 8 now. The " +
    "range is scale: LiDAR (2.64 after its version) sat 4% over the 2.54 the sensor requires and the 3D bone at 3.21 pulled " +
    "the blend to 3.14. STEP: depthRulerUncertainty 0.6 -> 0.8. This take +23.92% -> +23.72%; the 17 press sets average " +
    "9.44% -> 9.35%. The 3D bone 0.08-0.12 (this take to +21.00%) costs the 17 sets 9.59-10.71%; the LiDAR learner holds " +
    "(8.5% now, 8.56% held out). " +
    "2026-12-15, round forty (RULE #7), set 1, 0.5x, 30lb. OVR (Push Press) reps 4-11 (Scott: the first 3 are set-up " +
    "markers): 54.36cm, 0.869, 1.341. As filmed 49.1cm, 0.77, 1.22: the set-down after the set was counted as rep 8 and the " +
    "first press, glued to the set-up, was missing (BUG, fixed as a shared rule: trimDisplacedTrailingPhases). Replayed 50.9cm " +
    "(-6.4%), 0.85 (-2.2%), 1.32 (-1.6%). No ruler step brings this take closer without moving the other fifteen press sets " +
    "further (body 3D 0.075/0.08, height 0.37/0.35, shoulder 0.37/0.35, depth 0.55/0.5: each -6.36% -> -6.18..-6.36% at an " +
    "average cost of 0.03-0.19 points). STEP: maxPeakToMeanRatio 1.55 -> 1.58. Every rep's peak was capped; this take 1.32 -> " +
    "1.34 (-1.6% -> about 0%), the 12-11 press 1.33 -> 1.35 (-6.8% -> about -5%). " +
    "2026-12-11, round thirty-seven (RULE #7), set 1, 0.5x, 30lb. OVR 11 reps, the first 3 set-ups (Scott): reps 4-11, 53.57cm, " +
    "0.9025, 1.4275. Forge 48.7cm (-9.1%), 0.86 (-4.7%), 1.34 (-6.1%); 7 presses measured and the first cut from the clean and " +
    "left out of the set's numbers, as built. LiDAR with its learned version was the closest ruler (-4.4%); the 3D bone at 0.06 " +
    "(-12.3%) carried 54% of the blend and the skeleton (-13.4%) 15%. STEP: body3DCorrectedUncertainty 0.06 -> 0.07, which hands " +
    "weight to LiDAR: this take -9.09 -> -8.55, the 12-08 set 2 +9.63 -> +8.92. REPORTED, NOT HIDDEN: the 15 press sets average " +
    "8.56% -> 8.74%, because this lift read high on most earlier takes and low on this one and on 12-01 set 1; the two newest " +
    "takes both move toward the sensor. 0.08 and 0.1 were costed (average 8.96%, 9.62%) and not taken. || " +
    "2026-12-08, round thirty-six (RULE #7), set 2, build 929, 0.5x, 30lb, OVR 13 reps with the first 3 and the last not the " +
    "set (Scott): reps 4-12, 53.37cm, 0.962, 1.428. Nine working reps were done and 8 logged, so Forge kept 8: 59.1cm (+10.7%), " +
    "1.10 (+14%), 1.70 (+19%). LiDAR with its learned version read +0.5% on the scale the sensor requires; the 3D bone read " +
    "+12.8% and, stated at 0.045, carried 80% of the blend. body3DCorrectedUncertainty 0.045 -> 0.06: this take +10.74% -> " +
    "+9.63%; the four takes LiDAR led average 6.17% -> 5.68% (12-01 set 1 -7.61 -> -6.15, set 2 +0.44 -> +0.74, 12-04 +5.87 -> " +
    "+6.19); the ten takes from before LiDAR each read 0.3-1.2 points higher, so all fourteen average 8.26% -> 8.52%. Every " +
    "take from here has LiDAR. 0.08 is the next step (this take +8.25%). " +
    "2026-12-08, round thirty-five (RULE #7), build 927, 0.5x, 30lb, OVR reps 3-10 (the first 2 set-ups): 54.36cm, 0.866, 1.384. " +
    "The phone reported ONE rep of 450cm at 2.59 m/s: the hands read 3-4m away for 15 frames after the last press and came " +
    "back, and that excursion swallowed the eight presses -- a bug, fixed the same round as a shared rule " +
    "(repairExcursionsThatComeBack). Replayed with the rule: 8 of 8, 55.0cm (+1.2%), mean 0.89 (+2.8%), peak 1.36 (-1.7%). " +
    "maxPeakToMeanRatio 1.52 -> 1.55 (the sensor's own peak/mean on this take is 1.60): peak -1.7% -> +0.4%; on the earlier " +
    "press traces every set peak rises 1.4-2.3% (12-04 1.45 -> 1.47 against 1.40 on a take whose range read +6%; 12-01 set 1 " +
    "1.27 -> 1.29 against 1.46; 12-01 set 2 1.39 -> 1.41 against 1.35). Means, ranges and rep counts unchanged. No ruler " +
    "candidates survive from this take (the diagnostics bug of the same day), so no ledger row and no scale step. " +
    "2026-12-04, round thirty-three (RULE #7), 0.5x, the camera code of build 901, OVR reps 3-10 (the first 2 set-ups): 56.32cm, " +
    "0.871, 1.40. Forge 59.7cm (+6.0%), mean 0.95, peak 1.44, 8 of 8. body3DCorrectedUncertainty 0.05 -> 0.045: this take " +
    "+6.00% -> +5.88%, the 13 press sets average 8.36% -> 8.22%; 12-01 set 1 moves the other way, -9.06% -> -9.29%. " +
    "2026-12-01, round thirty-two (RULE #7), build 899 (set 2) and 896 (set 1), 0.5x, OVR set 1 the eight after the set-up rows " +
    "(57.40cm, 0.91, 1.46), set 2 reps 4-11 (55.18cm, 0.89, 1.35). maxPeakToMeanRatio 1.5 -> 1.52. Set 2 read +0.9% range, " +
    "+2.9% mean, +2.1% peak as filmed; set 1 -9.1%, -8.7%, -13.4%. The two sets ask for opposite scales, so no ruler step helps " +
    "both; set 1's own sensor peak/mean is 1.60 against the cap. Replayed, scale divided out: set 1 peak -5.5% -> -4.0%, set 2 " +
    "+1.2% -> +1.9%, 11-17 set 1 -2.6% -> -0.9%; means and ranges unchanged. Overwatch stepped LiDAR out on both sets. " +
    "2026-11-24, round twenty-nine, set 4 on build 840 at 0.5x (30lb x12, OVR reps 5-12 after 4 set-up reps: 53.47cm, mean 1.03, " +
    "peak 1.57). Forge 65.6cm (+22.7%), 1.32, 1.96, 8 of 8, file path, 2 dropouts. The rep timing matches the sensor (0.52s against " +
    "53.47/1.03 = 0.52s), so the whole error is scale: every ruler read above the 2.641e-3 the sensor needs (bones 3.18, height 4.49, " +
    "shoulder 4.37, depth 5.60, body memory 3.27). Step: body3DCorrectedUncertainty 0.055 -> 0.05, set 4 +22.68% -> +22.30%, the ten " +
    "press sets' average 9.46% -> 9.27%. " +
    "2026-11-24, round twenty-eight, set 3 on build 838 at 0.5x with the lens fix in (30lb x10, OVR reps 3-10 after 2 setup reps: " +
    "53.76cm, mean 1.01, peak 1.53). Forge 60.1cm (+11.8%), 1.16, 1.73, 7 of 8. Every ruler read above the scale the sensor needs " +
    "(the bones +10%, depth +75%, height +41%, shoulder +37%), so no weighting reaches it; the depth ruler now reads 1.59x the bones " +
    "where it read 1.88x before the lens fix. body3DCorrectedUncertainty 0.06 -> 0.055: this take +11.79 -> +11.53%, all nine press " +
    "sets closer, average 8.17 -> 7.99%. " +
    "2026-11-24, round twenty-seven, set 2 on build 836 at 0.5x (30lb x8; OVR reps 3-10 after 2 setup reps: 53.45cm, mean 1.01, " +
    "peak 1.53). Forge 54.6cm (+2.2% as filmed), 1.06, 1.60, 8 of 8, no dropouts: the jacket take's hand fault did not repeat. " +
    "body3DCorrectedUncertainty 0.065 -> 0.06: this take +2.15 -> +2.02% live (its depth ruler was refused on the phone by the stature yardstick at 1.9x high, the 0.5x intrinsics bug), all eight press sets closer, average 7.89 -> 7.71%. " +
    "2026-11-24, round twenty-six, set 1 on build 834 (30lb x8, a jacket on purpose to hide the wrists; OVR reps 3-10 after 2 setup " +
    "reps: 52.93cm, mean 0.97, peak 1.41). Forge read 18.2cm, 0.27, 0.40: the hand point travelled about a third of the bar's path " +
    "(mostly sideways in the image) with 133 of 449 frames under the wrist floor, so a hand-tracking fault, not a scale one, and it is " +
    "not a ledger row. The one step that moves THIS take toward the OVR: body3DCorrectedUncertainty 0.06 -> 0.065, range 18.20 -> " +
    "18.28cm. Reported, not a veto: the seven sealed press sets read high and their average goes 8.53% -> 8.71%. " +
    "2026-11-17, round twenty-one, set 3 on build 781 (30lb x8, OVR reps 4-11 after 3 warm-ups: 51.16cm, mean 0.94, " +
    "peak 1.40): range of motion -0.8% through the live record, so this round's fix is the peak: maxPeakToMeanRatio " +
    "1.6 -> 1.5, the sensor's own peak over mean on set 3 (1.49) and set 2 (1.50). Peak set 3 +10.0 -> +7.9%, set 2 " +
    "+28.1 -> +20.9%, 8 of 8 kept on both. The mean's +6.4% is the window, not fitted. PRIOR: " +
    "2026-11-17, round twenty, set 2 on build 781 (30lb x8, OVR reps 4-11: 54.04cm, mean 1.0075, peak 1.514): " +
    "body3DCorrectedUncertainty 0.08 -> 0.06, round nineteen's named next step. Range of motion through the " +
    "blend: today +9.55 -> +9.10, set 1 +6.87 -> +5.98, 11-10 sets 1/2/3 +22.36/+1.78/+7.25 -> " +
    "+21.27/+0.77/+6.06, 11-06 +17.40 -> +15.74 -- all six closer, average 10.87 -> 9.82. Counted 8 of 8. " +
    "Mean +19% and peak +27% on this take are about +9.5 points of scale and the rest window; not fitted. " +
    "PRIOR: 2026-11-17, round nineteen, build 772 (35lb x8 on the OVR, its first three reps set-up on Scott's " +
    "word): body3DCorrectedUncertainty 0.12 -> 0.08 and maxPeakToMeanRatio 2.0 -> 1.6 (the sensor's own " +
    "peak over mean is 1.56). Range of motion through the blend: today +9.11 -> +6.87, 11-06 +21.6 -> " +
    "+17.4, 11-10 set 1 +25.1 -> +22.36, set 2 +4.32 -> +1.78, set 3 +10.25 -> +7.25 -- all five closer, " +
    "average 14.08 -> 11.13. Peak on today's take (as filmed) 2.00 -> 1.83 against the sensor's 1.59. " +
    "Also: the first press is no longer lost to the clean (trimOversizedLeadIn), 8 of 8. 0.06 is the " +
    "next 3D step. EARLIER: " +
    "2026-11-10, round sixteen, set 3 on build 732 (30lb x11 on the OVR, the first three set-up on " +
    "Scott's word, eight read): body3DCorrectedUncertainty 0.15 -> 0.12 and driveOnsetFraction 0.01 -> 0. " +
    "Range of motion through the blend: 11-06 +25.2 -> +21.6, set 1 +27.4 -> +25.1, set 2 +6.5 -> +4.3, " +
    "set 3 +12.8 -> +10.2 -- every press take closer, the 3D pair again the lowest ruler and the nearest " +
    "the sensor. Mean with the scale divided out: set 1 +13.1 -> +5.3, set 2 +17.0 -> +14.2, set 3 " +
    "+10.8 -> +7.3; no rep count moves (set 3 finds 7 of 8 at every fraction). 0.10 is the next 3D step. " +
    "EARLIER: " +
    "2026-11-10, round fifteen, set 2 on build 730 (30lb, the OVR's reps from the 0.92 rep on Scott's " +
    "word, 8 of 8): body3DCorrectedUncertainty 0.2 -> 0.15 and driveOnsetFraction 0.02 -> 0.01 on this " +
    "lift only. Round fourteen's record read set 2 +10.1% as filmed, the first take on it (set 1 +46.5% " +
    "as filmed on 728); the 3D pair is the lowest ruler on every press take and the others read high, so " +
    "trusting it more lowers the press on all three: 11-06 +31.2 -> +25.2, set 1 +31.3 -> +27.4, set 2 " +
    "+10.1 -> +6.5. The set-to-set spread is the open item (1.19x on one camera minutes apart). TIMING: " +
    "with the scale divided out set 1 +15.7 -> +13.1, set 2 +15.0 unchanged; no rep count moves. " +
    "EARLIER: " +
    "2026-11-10, round fourteen, build 728 (30lb, the OVR's reps 5-12 on Scott's word): heightRulerUncertainty " +
    "0.1 -> 0.4, depthRulerUncertainty 0.2 -> 0.6 and driveOnsetFraction 0.04 -> 0.02 on this lift only. The " +
    "range of motion read +46.5% (80.0cm against 54.6) and on 11-06 +47.0%: the SAME error twice, so it is a " +
    "bias and not scatter. The height ruler read +48.8% and +44.4%, and the body itself says why: the " +
    "hip-to-ankle span over the shoulder-to-hip span, read off bodyWitnessTrace, is 1.12 and 1.09 on the two " +
    "press takes against 1.26 to 1.96 on every other take in the corpus -- the nose-to-ankle span is not a " +
    "stature on this lift (seated, or the feet cropped). The depth ruler read +57% and +13%. Together: " +
    "+41.8% -> +31.2% (11-06) and +46.5% -> +31.3% (11-10), the two takes now identical. What is left is the " +
    "3D witness: its bone median landed on the shoulder width (+19.8%) and the upper arm (+13%) where the " +
    "torso read +5.8% and within 2% -- a bone choice, the next thing to build. TIMING: with the scale divided " +
    "out the mean reads +17.3% and +24.0% at 0.04, +15.8% and +18.3% at 0.02; no rep count moves. " +
    "EARLIER: " +
    "2026-11-06, round eleven, build 714 beside the OVR (35lb x8, live path, 7 of 8; the first dumbbell " +
    "lift ever filmed beside the sensor). biacromialToleranceFraction 0.2 -> 0.4 on this lift only. The " +
    "take shipped 2.980e-3 against the 2.027e-3 the sensor requires (range of motion 85.6cm against " +
    "58.2, +47%) and every ruler read HIGH: the shoulder ruler 3.721e-3 (+84%), the height ruler " +
    "2.928e-3 (+44%, the ankle landmark wandering 420px with the wrists at the top edge of the frame), " +
    "the collapsed 3D pair 2.445e-3 (+21%, the bone median landing on the upper arm at +13% where the " +
    "torso and shin read the sensor within 2%). The shoulder is the worst of them and the one with a " +
    "mechanism already on record: its 117.7-unit span is 0.239m at the sensor's scale against this " +
    "athlete's 0.438m biacromial breadth, the landmarks collapsed to 55% with the arms overhead -- the " +
    "same collapse the grip rule of 2026-10-09 caught on both barbell presses (grip/shoulder 2.06 -> " +
    "the ruler +49%) and misses here because a dumbbell grip is narrower (1.735 against the 1.85 " +
    "ceiling), not because the shoulders read better. At 0.4 the shoulder carries 4.8% of the blend " +
    "instead of 16.7% and the take reads +41.8% (2.874e-3); 0.6 reads +40.6%, diminishing, so 0.4 is " +
    "the small step. A floor, so it can only loosen (Rule #1). What is left is the height ruler and the " +
    "3D pick, both mechanisms and both recorded in the notes rather than fitted on one take: loosening " +
    "the height ruler instead was swept and makes the take WORSE (0.2 -> +49.5%), because the weight it " +
    "gives up lands on the shoulder. Replayed on every ledger row: no other identity reads this record, " +
    "so none moves.",
  // ROUND FOURTEEN, 2026-11-10, build 728 beside the OVR. Costed by
  // client/src/lib/ovr-2026-11-10-every-lift-reads-only-its-own-record.test.ts.
  "Bench Press":
    "2026-12-29, plateReaderModel 1 (five sets, 135x8, build 1020 at 1x, filmed into low sun through an open door; sets 1-2 in a jacket): " +
    "the shared detector found no usable plate on any of the five saved clips and the sets were saved from the hands at -46.0 / +57.5 / " +
    "-64.9 / -58.0 / -36.6% of the OVR's range, two of them 3 reps of 8. A detector retrained on plate boxes followed through sets 1, 2, 3 " +
    "and 5 (set 4 held out) reads the five clips through the app's own reader at -7.3 / +0.1 / -1.5 / +4.6 / -2.8%, 8 of 8 on all five " +
    "(set 4, the one held out: +4.6%, mean +3.7%). The same ten clear bench clips with each detector: 12-22 2.58% against 2.90%, 12-18 " +
    "1.03% against 0.97%. NOT taken by the squat or the RDL: on 12-28 sets 1 and 3 of each it read 3.6% from the OVR with one lost rep " +
    "against the shared detector's 2.8% (squat set 3 -7.6% against +0.9%). Not run on a phone. " +
    "2026-12-29, lidarOutvotedBeyond 0.2 (no take was filmed for it), from the bad-LiDAR stress test (client/src/lib/lidar-stress.ts): with the " +
    "bench's eight LiDAR takes pushed 30% long and short the lift read 7.2 / 15.1% without a line and 4.8 / 4.7% with it. Across all 16 sets the " +
    "line costs 0.03 of a point (6.26% -> 6.29%: 12-15 set 2 -9.1 -> -7.8%, 12-22 set 3 -7.2 -> -8.9%). The bench is read from the plate where the " +
    "plate read earns the take; this guards the takes where it does not. " +
    "2026-12-22, round forty-five (RULE #7), five sets, 135x8, build 1000 at 1x: sets 1-2 in a jacket, 3-4 in shirt and " +
    "shorts, set 5 with a second person in the picture. As filmed: range -45.7 / -35.6 / -7.4 / +3.6 / -7.0%; set 2 saved 3 " +
    "of 8 reps. The plate reader was cut short by its time budget on all five sets; set 1 shipped the hands at half range " +
    "(wrists lost under the jacket on 256 of 545 frames) beside a plate reading of 34.8cm, set 2 shipped a 3-rep plate " +
    "reading, sets 3 and 4 reported no moving plate and were read from the hands. Fixed as rules in 548dd36d (the plate " +
    "reader reads first and alone, a plate reading never wins with a count further from the logged one, stale pictures " +
    "dropped); on a desktop browser the five clips then read -3.5 / +1.6 / -7.1 / -1.5 / -0.7%, 8 of 8, not yet on a phone. " +
    "Only sets 3 and 4 are ledger rows (the other three ranges were not made by the blended scale). STEP through the gate: " +
    "depthRulerUncertainty 0.11 -> 0.105, average 6.36% -> 6.26%, wobble 8.5% -> 8.4%, held out 6.26%, over 16 sets. No " +
    "step was fitted to the jacket sets. " +
    "2026-12-21, the plate ruler's own bias (plateRulerBias 0.975; no take was filmed for it). The plate's own reading of " +
    "the five 12-18 bench clips ran long on every set: +0.6 / +1.1 / +3.1 / +3.4 / +4.1% of the OVR's range in a real " +
    "browser running the app's reader (average +2.46%) and +3.0 / +3.3 / +4.4 / +2.3 / +3.4% from the stored reads in the " +
    "fixture (average +3.28%). Five of five the same way, spread 1.5 and 0.7 points. Held out (each set corrected by the " +
    "average of the other four): browser 2.46% -> 1.61% average, fixture 3.28% -> 0.63%. 0.975 is the browser's average, " +
    "the smaller correction; the fixture's five then read +0.4 / +0.7 / +1.8 / -0.3 / +0.8%. It multiplies the plate's " +
    "track only, so no reading from the hands and no other lift moves. " +
    "2026-12-21, the mean over the raw travel (no take was filmed for it). On all twenty takes of 2026-12-18 the smoothed " +
    "travel a rep's mean was built on ran 3.2-6.7% longer than the raw range the rep reports (the smoother overshoots each " +
    "turning point), so the mean read that much high against a sensor whose mean is its own range over its own time. " +
    "driveDistanceFromRaw 1 reads the mean's distance off the raw points, the series the range is read off. A switch in " +
    "this lift's own record; the legs keep the smoothed travel (the squat's matched the sensor in round nine). Not filmed " +
    "for; measured on stored traces. Bench, the plate's reading of the five 12-18 clips: mean +9.0 / +6.3 / +12.3 / +6.0 / " +
    "+9.4% of the OVR before, +3.8 / +2.5 / +7.4 / +1.2 / +4.7% after (average 8.6% -> 3.9%), reps and range unchanged. The " +
    "six earlier bench sets with a stored trace and an OVR mean (11-24 to 12-15, read from the hands): average 12.37% -> " +
    "9.20%, five closer and one further (12-15 set 1, -2.2% -> -6.5%, a set whose range reads low). " +
    "2026-12-21, the plate as its own ruler (plateRulerLeads 1; no take was filmed for it, it was measured on the five " +
    "saved clips of the 2026-12-18 bench sets). Those five read -19.6 / +1.4 / +36.9 / -21.5 / +9.4% of the OVR's range as " +
    "filmed, with set 4 counted 7 of 8: the wrists are hidden at the chest and the body rulers swing between takes. The " +
    "detector read on every frame of the saved clip boxes the plate tightly; following the plate that MOVES, taking its top " +
    "edge as the bar and its own 45cm height as the ruler (client/src/lib/plate-ruler.ts), the same five read +0.6 / +1.1 / " +
    "+3.1 / +3.4 / +4.1% in a real browser running the app's own reader, 8 of 8 on all five; +1.9 to +5.8% from every " +
    "second frame; with the detailed pass cut short (the quick pass alone) +0.3 / -4.3 (7 of 8) / -3.0 / -3.3 / -12.1%. Mean speed reads +6 to +13% (the " +
    "rep's time window reads about one frame short); not fitted. The plate's reading is the set's numbers only when it " +
    "earned the take (plate-ruler-read.ts); otherwise the hands' reading stands as before. NOT RUN ON A PHONE: how many " +
    "frames a phone reads inside the budget is unknown, and the thresholds were chosen looking at these same five sets, " +
    "so Tuesday 2026-12-22's bench is its first real test. No other lift reads this switch. " +
    "2026-12-15, round forty-one (RULE #7), set 2, build 959, 135x8. OVR 36.83cm, 0.776, 1.109. As filmed 7 of 8 at 17-36cm " +
    "each, 25.2cm (-31.6%), 0.67: the wrists were lost or misread at the chest on every press while the plate rode the bar " +
    "(BUG, fixed as a shared rule: chooseBarTrack reads the set from the plate's own track when the hands miss the count and " +
    "the plate meets it with reps more alike). 8 of 8, 33.3cm (-9.6%), 0.75 (-3.4%), 1.04 (-6.2%). The plate boxed small " +
    "again (0.916). STEP: plateScaleBias 1.05 -> 1.06. This take -9.58% -> -9.07%, set 1 -6.30% -> -5.83%; the 14 bench " +
    "sets average 6.46% -> 6.49% (the four that read high move further). 1.07 tips this take into another cluster (-16.5%). " +
    "2026-12-15, round forty (RULE #7), set 1, 0.5x, 135x8. OVR 38.1cm, 0.695, 0.954. Forge 34.7cm (-8.9%), 0.59 (-15%), " +
    "0.92 (-3.6%). Rep 1 left the chest twice and read 0.29 m/s (BUG, fixed as a shared rule: lastDepartureFromBottom); the set " +
    "reads 0.68 (-2.2%) and 0.97 (+1.7%). STEP: biacromialToleranceFraction 0.18 (shared 0.2). This take -8.92% -> -8.67%; " +
    "the 13 bench sets average 6.39% -> 6.35%. Depth 0.12 (6.39% -> 6.69%) and the 3D bone 0.32 (-> 6.46%) were swept and cost more. " +
    "AND plateScaleBias 1.05 (a new per-lift field, 1 everywhere else): the plate read the scale low on four of the five bench " +
    "takes since 12-01 (0.86, 0.90, 0.86, 0.90 of what the sensor needs; 1.20 on 11-24) because the near plate sits nearer " +
    "the phone than the hands the scale is for. Swept 1.0-1.15 over the 13 bench sets: 1.05 is the best average (6.36% -> " +
    "6.22%), today -8.67% -> -6.3%; 1.10 and up flip the 11-24 take from +0.2% to +26%. Loosening depth with it (0.12-0.15) " +
    "brings today to -5.5% and the average to 6.5-7.6%: not taken. " +
    "2026-12-11, round thirty-seven (RULE #7), set 1, 0.5x, 135x8, three people in view. OVR 37.59cm, 0.69, 0.99. Forge 36.9cm " +
    "(-1.8%), 0.84 (+22%), 1.29 (+30%), 8 of 8. PEAK: this lift's own maxPeakToMeanRatio 1.45, the sensor's own peak over mean " +
    "(1.435 on this set, 1.41 on the 10-30 sets); the shared 2.0 let single-frame spikes through a trace with 115 redrawn points. " +
    "Replayed: this take 1.28 -> 1.16 (+29% -> +17%), 12-08 set 2 1.23 -> 1.20, 12-04 1.20 -> 1.04; no mean, range or rep count " +
    "moves. SCALE: the bench's first learned LiDAR version (lidar-bench-press-v1, bias -0.226, floor 0.183, three takes, 5.22% " +
    "-> 3.65% held out). MEAN, OPEN WITH WHAT WAS TRIED: the wrists sit still at the chest 0.1-0.3s and then rise in 0.33-0.47s " +
    "where the sensor's press takes 0.48-0.54s, so the slow start of each press is missing from the trace. Tried and measured: " +
    "driveOnsetFraction 0 (mean unchanged), travelOnsetMarginM 0.001-0.03 (unchanged), velocitySmoothingMs 200-300 (mean " +
    "unchanged), and letting the plate place the bar where it moves with the hands (mean 0.83 -> 0.95, worse). MediaPipe, which " +
    "exists to fill this hole, followed another person (2.1 torso lengths off) and filled nothing. The next bench has to record " +
    "why each MediaPipe read gave no lifter (added this round). || " +
    "2026-12-08, round thirty-six (RULE #7), set 2, build 929, 0.5x, 135x8, OVR 36.58cm, 0.73, 1.06. Forge 32.7cm (-10.6%), " +
    "0.90 (+23%), 1.27 (+20%), 8 of 8. The object lock held 733 of 1002 frames (0 before build 929) and the plate was boxed at " +
    "0.98 of its size. The trace is the fault again: 202 wrist frames under the visibility floor, 98 points redrawn by the " +
    "spike repair, four presses 0.23-0.30s long against the sensor's 0.5s. The plate did not place the bar: its offset from " +
    "the hands wandered 0.898 grips (about 145 pixels, more than the press), so either wrists above the floor are wrong too " +
    "or the lock sat on more than one object, and the export held no plate position to say which. From this round every " +
    "trace point carries the plate's own centre (`py`). depthRulerUncertainty 0.1 -> 0.11: this take -10.61% -> -10.56%, the " +
    "eleven bench sets average 7.41% -> 7.22% (12-01 -6.84 -> -7.75, 12-04 +0.47 -> +0.74). " +
    "2026-12-08, round thirty-five (RULE #7), build 927, 0.5x, 135x8, OVR 36.83cm, 0.709, 1.01. Forge 36.1cm (-2.0%), mean 0.97 " +
    "(+37%), peak 1.58 (+56%), 8 of 8. The scale landed and the speed did not: 43% of the moving trace is straight-line fill " +
    "(16-28% on the four benches before it) and the presses read 0.23-0.5s long against the sensor's 0.52s. Which system filled " +
    "it is not known: build 927 sent one record out of shape and the server replaced this take's whole diagnostics (fixed the " +
    "same round), so there are no ruler candidates and no ledger row. driveOnsetFraction 0.03 -> 0.01: this take's mean +34% -> " +
    "+7% on the replay (0.95 -> 0.76); across the ten bench traces from 11-06 on, range over mean (the sensor's is 0.47-0.52s) " +
    "moves toward the sensor or holds on nine (0.38 -> 0.40, 0.42 -> 0.45, 0.40 -> 0.44, 0.41 -> 0.42, 0.38 -> 0.47) and past it " +
    "on one, 12-01 set 2 (0.40 -> 0.56), the take the still-torso bug cut to 22cm. 0 was swept and reads two takes 0.57-0.59s. " +
    "No rep count moves at any value. The peak (+42% at any window) is the same filled trace and no setting was moved for it. " +
    "2026-12-04, round thirty-three (RULE #7), 0.5x, the camera code of build 901, 135x8, OVR 37.59cm, 0.73, 1.01. Forge 37.8cm " +
    "(+0.56%), 5 of 8 reps from the lifter-split bug fixed the same round. body3DCorrectedUncertainty 0.3 -> 0.29: this take " +
    "+0.56% -> +0.47%, the 10 bench sets average 7.13% -> 7.09%. " +
    "2026-12-01, round thirty-two (RULE #7), build 899. depthRulerUncertainty 0.103 -> 0.1. Set 2 (OVR 36.45cm, 0.78, 1.10) read " +
    "22.2cm, 7 of 8: the still-torso guard dropped 89 frames in runs up to 1.6s, whole presses among them -- a bug, fixed the " +
    "same round (only a run of 5 frames or fewer is a jumped read now); its numbers cannot choose a setting. On set 1 the step " +
    "reads -7.09% -> -6.81%; across the 9 bench rows the mean |error| 7.77% -> 7.87% (4 closer, 4 further). " +
    "2026-12-01, round thirty-one, set 1 on build 896 at 0.5x with LiDAR leading (135x8; OVR 38.61cm, 0.74, 1.03). Forge read " +
    "35.8cm (-7.27%), mean 0.87, peak 1.14, 8 of 8, three people in view. LiDAR (4.40e-3), the plate (4.51e-3, boxed 1.19x its " +
    "size) and the collapsed 3D pair (5.46e-3) clustered; the sensor needs about 5.25e-3. depthRulerUncertainty 0.105 -> 0.103 " +
    "(the collapsed pair states the depth ruler's): this take -7.27 -> -7.11%; the eight bench ledger rows' mean 7.76 -> 7.85% " +
    "(three closer, five further, each under 0.5 points). The wrists dropped under the floor on 252 frames and 32 dropouts lost " +
    "7.9s, so the reps scatter 12.8-40.1cm against the sensor's 36.3-41.4: the velocities are the trace, not the scale. " +
    "TIMING, same round, NOT CHANGED: on the four 0.5x benches with a fixture the window 0.01 and smoothing 360 move every " +
    "take closer (peak 31.6 -> 4.95%), but on the older benches they cost the 09-30 set 10 its peak (1.15+ -> 1.04, the take " +
    "that landed on the sensor) and 10-06 found 200ms the best over seven takes. Every bench since has the chest tracking hole, " +
    "so the timing is the trace's fault; fixing the hole comes before fitting a window to it. " +
    "2026-11-24, round twenty-seven, set 2 on build 836 at 0.5x (135x8; OVR 36.58cm, 0.73, 1.05). Forge read 64.0cm (+75%): the " +
    "plate was boxed at 0.55 of its size, read as a disc and so skipped the grip check at 0.333 grips (a bug, fixed: a disc is excused " +
    "for reading too big beside the hands, never too small), which replays the take at +19.7%. Then body3DCorrectedUncertainty " +
    "0.35 -> 0.3 (the 3D torso read -3.4%, the shoulder +27%): this take +19.73 -> +17.84%, eight-set average 7.98 -> 7.76%; the " +
    "11-10 set 2 and 11-17 benches read about 0.4-0.7 points lower. " +
    "2026-11-24, round twenty-six, set 1 on build 834 (135x8, a jacket on purpose; OVR 36.07cm, 0.74, 1.07): range -1.86% through " +
    "the live record, so depthRulerUncertainty 0.1 -> 0.105: this take -1.86 -> -0.73%, seven-set average 6.58 -> 6.31%. Velocities " +
    "(mean -26%, peak +21%) are the trace: wrists under the floor on 229 of 409 frames, 29 dropouts. " +
    "2026-11-17, round twenty-one, set 3 on build 781: 6 of 8 reps, range 20.8cm against the sensor's 36.3, mean 0.29 " +
    "-- a tracking hole, not a scale. 32 dropouts, 7.6s missing, a 0.4-0.6s gap at the bottom of every press: the " +
    "wrists at the chest read 0.12-0.20 visibility from the side and the shared LOW_VISIBILITY_WRIST_FLOOR (0.2) threw " +
    "them out (round sixteen's set 3 the same). lowVisibilityWristFloor 0.2 -> 0.1 on this lift only; the plausibility " +
    "gate still filters every sample. Not replayable (the stored trace lost the frames), so no ledger row; the next " +
    "bench is its test. Bench set 2 never reached the server (a dropped 409 replay on 781, fixed in 783). PRIOR: " +
    "2026-11-17, round nineteen, build 772 (135 x8 on the OVR): depthRulerUncertainty 0.15 -> 0.10 and " +
    "body3DCorrectedUncertainty 0.25 -> 0.35, on this lift only. Today's take read -23.5% (all three " +
    "rulers low and no plate candidate at all) -> -15.26. Ledger: 10-30 +0.13 -> -4.06, 10-30 set 3 " +
    "+3.56 -> +3.80, 11-06 -2.77 -> -8.92, 11-10 set 1 -4.84 -> +2.19, set 2 -13.12 -> -9.97; average " +
    "over the six sets 7.98 -> 7.37 (three move away, three closer -- Rule #7's one fix on this take). " +
    "No rep count moves. EARLIER: " +
    "2026-11-10, round sixteen: depthRulerUncertainty 0.18 -> 0.15 on this lift only, round fifteen's " +
    "named next step. Ledger: 10-30 +1.58 -> +0.13, 10-30 set 3 +3.77 -> +3.56, 11-06 +0.32 -> -2.77 " +
    "(the one that moves away), 11-10 set 1 -7.28 -> -4.84, set 2 -14.20 -> -13.12; mean absolute 5.43 " +
    "-> 4.88. Set 3 (build 732) is NOT costed here: the hand went unseen for 0.3-0.6s at the bottom of " +
    "every press (seven holes, 5.4s in all), so each rep's range was cut off at the chest and the take " +
    "read 15cm a rep against the sensor's 36.8 -- a tracking hole, not a scale. " +
    "EARLIER: " +
    "2026-11-10, round fifteen, set 2 on build 730 (135lb x8): depthRulerUncertainty 0.2 -> 0.18 on " +
    "this lift only. Both 11-10 sets read low (set 1 -8.6%, set 2 -14.8% on the round-fourteen record) " +
    "and the depth ruler is the high ruler on both, so a little more weight on it lifts both: set 1 " +
    "-8.6 -> -7.3, set 2 -14.8 -> -14.2, and on the other ledger rows 10-30 +2.29 -> +1.58, 10-30 set 3 " +
    "+3.91 -> +3.77, 11-06 +2.14 -> +0.32 -- every bench take closer, none crossing the sensor. 0.15 " +
    "is the next step (11-06 crosses to -2.8 there). Rejected: body3D 0.3 (the plate-led 10-30 rows " +
    "move away) and smoothing 200 (set 2's peak +10.8 -> +12.6). OPEN: set 1 and set 2 read 6 points " +
    "apart on one camera; with the scale divided out the mean reads +33% and +12%, a window the drive " +
    "fraction does not move (0.02 changes set 2 by nothing). " +
    "EARLIER: " +
    "2026-11-10, round fourteen, build 728 beside the OVR (135lb x8, file path, 8 of 8). " +
    "body3DCorrectedUncertainty 0.2 -> 0.25 and driveOnsetFraction 0.04 -> 0.03 on this lift only. " +
    "SCALE: range of motion 32.6cm against the sensor's 36.3 (-10.2%); the collapsed 3D pair read " +
    "-7.7% and the shoulder -12.8%, with the 3D bones scattering from -16% to -39%. Loosening the 3D " +
    "witness moves weight to the shoulder ruler. On the four bench ledger rows: 11-10 set 1 -10.2 -> " +
    "-8.6 and 11-06 set 1 +2.5 -> +2.1 (no plate in the vote), and the two plate-led 10-30 rows a little " +
    "the wrong way, +2.20 -> +2.29 and +3.58 -> +3.91; mean absolute 4.63 -> 4.24. 0.3 is the next step, " +
    "to be costed the same way. TIMING: with the scale divided out, the mean reads +36.2% (11-10) and +6.3% (11-06) at " +
    "0.04, and +33.1% and +4.6% at 0.03; both takes move toward the sensor, no rep count moves, and " +
    "the peak does not move. 0.02 is the next step.",
  "Single-Arm Dumbbell Row":
    "2026-12-29, round forty-seven (RULE #7), ten takes, 70lb x8 each arm, build 1020 at 1x, filmed into low sun through an open door (pairs " +
    "1-2 in a jacket). OVR (Pendlay Row; reps under 0.8 m/s dropped, right arm first). Range as filmed, right -6.2 / -0.9 / -5.6 / +8.1 (4 reps " +
    "of 8, a second person across the picture) / -7.7%, left -50.2 / -33.8 / -1.2 / -22.9 / -15.0%. On four left takes the floor scan saw no " +
    "floor, LiDAR read the scene at 0.46 to 0.71m, overwatch let it go, and build 1020 still worked out the hand's scale from that distance. " +
    "Through today's rules (the hand's distance from the agreed scale, and LiDAR checked against the body) the left takes read +0.9 / +4.7 / " +
    "-1.2 / +26.7 / +33.6%: takes 8 and 10 have the stored skeleton (2.63, 2.74) and the shoulder span (3.27, 3.50) well over the 3D bone (1.97, " +
    "2.07) and the sensor's 2.10, 2.14. STEP through the gate: depthRulerUncertainty 0.9 -> 0.95, average 8.15% -> 7.77%, wobble 12.71% -> " +
    "11.95%, held out 7.77%, over 61 sets. The whole gain is one take, 12-08 left set 3 (-35.3% -> -12.2%), where the looser depth ruler joins " +
    "the agreeing group; no other take moves by more than 0.3 of a point. " +
    "2026-12-29, LiDAR checked against the body (lidarBodyCheckBeyond 0.25, lidarOverBodyExpected 1.184; no take was filmed for it). The row had no " +
    "guard against a wrong LiDAR distance: its body rulers read short by a steady amount, so they never outvote LiDAR by agreeing with each " +
    "other. Across its 32 LiDAR takes with two or more other rulers, LiDAR over the others' blend is 1.184 at the middle (0.86 to 1.33). When a " +
    "take's ratio sits more than 25% from that, LiDAR steps out and the take reads at the others' blend times 1.184. Judged held out (each take " +
    "against the middle ratio of the other takes): all 51 sets 8.30% -> 7.87%, worst 43.7% -> 35.3%. Two takes act, both from 2026-12-04, " +
    "where LiDAR put the hand in front of the feet: the left -43.7 -> -7.7%, the right -16.4 -> +30.5% (it gets worse). With LiDAR pushed 30% long " +
    "and short the 33 LiDAR takes read 18.4 / 11.1% where they read 36.5 / 26.5%. A line of 0.15 or 0.2 acts on five takes and costs the lift " +
    "(9.11%); 0.3 changes no take. Not run on a phone. " +
    "2026-12-22, round forty-five (RULE #7), five pairs, 70lb x8 each arm, build 1000 at 1x, all ten takes 8 of 8: pairs " +
    "1-2 in a jacket, 3-4 in shirt and shorts, pair 5 with a second person in the picture. OVR (Pendlay Row; reps under 0.8 " +
    "m/s dropped, right arm first). Range as filmed, right +9.8 / +2.7 / +2.7 / +3.9 / +4.0%, left -1.1 / -3.3 / +5.5 / " +
    "+10.8 / +12.7%. The right take of each pair was filmed first and every take's measured hand agreed with the declared " +
    "side. STEP through the gate: depthRulerUncertainty 0.85 -> 0.9, average 8.32% -> 8.3%, wobble 13.06% -> 13.04%, held " +
    "out 8.3%, over 51 sets. " +
    "2026-12-21, the mean over the raw travel (no take was filmed for it). On all twenty takes of 2026-12-18 the smoothed " +
    "travel a rep's mean was built on ran 3.2-6.7% longer than the raw range the rep reports (the smoother overshoots each " +
    "turning point), so the mean read that much high against a sensor whose mean is its own range over its own time. " +
    "driveDistanceFromRaw 1 reads the mean's distance off the raw points, the series the range is read off. A switch in " +
    "this lift's own record; the legs keep the smoothed travel (the squat's matched the sensor in round nine). Not filmed " +
    "for; measured on stored traces. Row, the ten 12-18 sets: mean error average 6.93% -> 5.63% and lean +4.9% -> +0.5% " +
    "(the five left-arm sets +9.9 / +15.4 / +1.2 / +17.6 / +9.1% -> +3.3 / +9.8 / -4.0 / +13.4 / +4.3%; the right-arm sets " +
    "move 3-4 points lower, three of them past the sensor, each with a last rep that runs into standing up). The fourteen " +
    "earlier row sets with a stored trace and an OVR mean: average 26.42% -> 24.19%, lean +6.1% -> +1.7%. LiDAR's 1x " +
    "readings on the row (+8 to +19% at the feet) were scored for a version of their own and it does not earn one: the " +
    "working-hand scale already takes that out (2.6% on range). " +
    "2026-12-18, round forty-three (RULE #7), five pairs, right first, build 984, 70lb, 8 a side, every side 8 of 8. OVR (Scott): sets 1-2 right skip rep 1 and left the last 8, set 3 skips the half rep, set 4 skips rep 1, set 5 8 and 8. Range within 7% on all ten sides (average 2.6%), right-arm mean -9% to +3%, left-arm mean +1% to +18% (its middle pulls read 10-15% long). STEP through the gate: depthRulerUncertainty 0.8 -> 0.85, average 8.98% -> 8.96%, wobble 13.83% -> 13.81%, held out 8.96%, over 41 sets; 0.9 and 1.0 also pass and are the next steps. " +
    "2026-12-15, the step gate: depthRulerUncertainty 0.65 -> 0.8 across every row set on record. Average 11.16% -> 11.04%, wobble 15.61% -> 15.56%, held out 11.04%, over 31 sets. 2026-12-15, round forty-one (RULE #7), set 2 right then left, build 959, 70lb, 8 a side. OVR (Pendlay Row) 17 reps, " +
    "the 0.27 rep 9 a set-up: right reps 1-8 48.10cm, 0.915, 1.486; left reps 10-17 45.91cm, 0.911, 1.460. Forge right " +
    "48.2cm (+0.2%), 0.93, 1.47; left 47.7cm (+3.9%), 0.97, 1.55. LiDAR led both at the feet and carries the scale, so the " +
    "body rulers reach these takes by hundredths. STEP: body3DCorrectedUncertainty 0.198 -> 0.196. Right +0.21% -> +0.18%, " +
    "left +3.90% -> +3.88%; the 31 row sets average 11.13% -> 11.16%. Shoulder 0.24/0.26, depth 0.6/0.7, height 0.1/0.12 and " +
    "the 3D bone 0.19-0.21 were swept: each either moves one of these takes away or costs the 31 sets more. " +
    "2026-12-15, round forty (RULE #7), right then left, 0.5x, 70lb, 8 a side. OVR (Pendlay Row) 17 reps, rep 9 a set-up " +
    "(Scott): right reps 1-8 45.37cm, 0.899, 1.448; left reps 10-17 43.34cm, 0.8725, 1.391. Forge right 47.8cm (+5.4%), " +
    "0.94 (+4.6%), 1.45 (0.0%); left 42.3cm (-2.4%), 0.93 (+6.6%), 1.59 (+14.3%). The left's rep 1 sat at the hang inside its " +
    "phase (0.49 m/s; fixed by lastDepartureFromBottom, 1.08). STEP: this lift's own maxPeakToMeanRatio 1.6, the sensor's own " +
    "peak over mean (1.61 right, 1.59 left). Left 1.59 -> 1.48 (+14.3% -> +6.4%), right 1.45 -> 1.41 (+0.2% -> -2.6%), the 12-11 " +
    "left 27% -> 11.5% over its replay. The two sides need scales 5% apart in opposite directions (LiDAR at the feet leads " +
    "both), so no ruler step can serve both. " +
    "2026-12-11, round thirty-seven, right (set 2) then left (set 1), 0.5x, 70lb, the first row takes on the wrist-placed point " +
    "with LiDAR read at the feet. OVR 18 reps, the two near 0.5 m/s the set-ups (Scott): right reps 2-9 (45.70cm, 0.9275, 1.445), " +
    "left reps 11-18 (41.53cm, 0.8375, 1.3275). The phone saved the right as 2 reps of 272.7cm and the left as 45.4cm (+9.3%). " +
    "NO RULER NUMBER MOVED; THREE RULES. (1) repairExcursionsThatComeBack: a jump of at least the athlete's height that comes " +
    "back is repaired however long it lasts (the right wrist read 4.4m away for 2.4s before pull 1; the limit was 1.5s), and a " +
    "jump is measured over its whole run of fast steps. (2) The take's scale is taken at the working hand on a bent-over " +
    "one-arm lift (workingHandDepth, recorded since 12-08): right +11.8% -> -0.8%, left +9.3% -> -3.0%. (3) When the count was " +
    "met, the lead-in is still tried and taken if its reps are clearly more alike: the right's eight were pulls 2-8 and the " +
    "stand-up after the set (74.7cm over 0.84s); it now reads pull 1 cut from the pickup and pulls 2-8, 45.3cm at the hand " +
    "against 45.70, mean 0.96 against 0.9275, peak 1.42 against 1.445. The left's last pull runs into the stand-up (70cm) and " +
    "is still one rep; its set numbers do not change with or without it. || " +
    "2026-12-08, round thirty-six, sets 3 (left) and 4 (right), build 929, 0.5x, 70lb. OVR 18 reps, the two near 0.4 m/s the " +
    "set-ups (Scott): right reps 2-9 (48.99cm, 0.97, 1.535), left reps 11-18 (46.83cm, 0.915, 1.471). Forge right 94.4cm " +
    "(+93%), 7 of 8; left 51.9cm (+10.8%), 8 of 8. NO RULER NUMBER MOVED; THREE CAUSES WERE FIXED AS RULES. (1) LiDAR's learned " +
    "row version (x1.72, learned from readings carried to the hand by the 3D pose) was applied to a reading that stayed at the " +
    "feet, so both scales shipped 1.6-1.9x too big: a version now applies only to the kind of reading it was learned from " +
    "(shared/lidar-learning.ts). (2) The hand point was an average of the wrist and the motion tracker's point 85-130 pixels " +
    "away, and the trace moved 0.76-0.85 of the wrist's own travel on every row take with that point (1.04 on the one without): " +
    "on a one-arm lift the wrist places the point (client/src/lib/working-hand-point.ts). That quarter of missing travel is why " +
    "every ruler read about 25% low on this lift. (3) Carrying LiDAR to the hand by the 3D pose read five takes 6-47% low; read " +
    "at the feet the same five sit +1% to +17% against the wrist's travel, so a bent-over one-arm lift reads LiDAR at the feet. " +
    "And pull 1 on the right, glued to a 1.5s hold after the pickup, was deleted as overlong (trimOversizedLeadIn now reads " +
    "time too): 8 of 8 on replay. THE 23 ROW SETS BEFORE THIS WERE MEASURED ON THE AVERAGED POINT: do not fit a row ruler " +
    "against them. The next row take is the first on all three rules. " +
    "2026-12-08, round thirty-five, build 927, 0.5x, 70lb, filmed from the side, each arm its own row. OVR (logged as Pendlay " +
    "Row): rep 1 a set-up, right reps 2-9 (39.94cm, 0.8125, 1.2775); nine reps not filmed; then a set-up, left the eight from " +
    "0.84 (37.97cm, 0.80, 1.249). Forge right 47.5cm (+18.9%), 1.00, 1.50; left 33.3cm (-12.3%), 0.73, 1.02; 8 of 8 both. NO " +
    "NUMBER MOVED: the two arms ask for scales 31 points apart again, and the ruler candidates that would cost a scale step " +
    "were lost with the diagnostics (build 927's out-of-shape record, fixed the same round). With the scale divided out both " +
    "sides' means read +3.5% and +4.0% at window 0, one frame of a 0.5s pull; smoothing was swept 165-260 and the left peak " +
    "moves without order (1.32, 1.00, 1.10, 1.02, 0.98), so no step was taken on it. " +
    "2026-12-04, round thirty-three (RULE #7), 0.5x, the camera code of build 901, 70lb, OVR rep 1 and rep 10 set-ups: right " +
    "reps 2-9 42.89cm, left 11-18 43.62cm. Forge right 29.0cm (-32.4%), left 21.6cm (-50.5%): LiDAR led with the hands at 0.64 " +
    "and 0.53 of the feet's distance. depthRulerUncertainty 0.6 -> 0.65: right -32.39% -> -32.17%, left -50.48% -> -50.19%, the " +
    "23 row sets average 14.09% -> 14.01%. " +
    "2026-12-01, round thirty-two (RULE #7), build 899, 0.5x, OVR 18 reps with rep 1 and rep 10 the set-ups: right reps 2-9 " +
    "(43.05cm, 0.88, 1.41), left reps 11-18 (41.5cm, 0.89, 1.41). depthRulerUncertainty 0.55 -> 0.6. The right side read -8.5% " +
    "range (LiDAR now at the working wrist, still 0.76 of the feet's distance); at 0.6 it reads -8.0%, all three 12-01 right sides " +
    "closer, the 21 row rows' mean |error| 11.56% -> 11.49% (14 closer, 7 further). The left side followed the braced hand (the " +
    "measured hand overrode the declared side), a bug fixed the same round, and is not scored. The right side's peak reads -25% " +
    "with its scale divided out where every earlier row prefers smoothing 240: open. " +
    "2026-12-01, round thirty-one, set 1 on build 896 at 0.5x with LiDAR leading (70lb; OVR 19 reps, rep 1 and rep 10 set-ups: " +
    "right reps 2-9 48.15cm / 0.96 / 1.58, left reps 11-19 44.79cm / 0.86 / 1.39). Forge right 32.0cm (-33.5%), left 27.0cm " +
    "(-39.7%), both 8 of 8. Without LiDAR the other rulers read +2.4% and +5.6%. The ruler's distance was carried to the AVERAGE " +
    "of both wrists, so the braced hand pulled it toward the bench (3D ratio 0.80 and 0.68 where the sensor needs 1.28 and 1.17): " +
    "a BUG, fixed in the shared ruler (lidar-floor-ruler.ts, workingHand), not a setting. Step: body3DCorrectedUncertainty " +
    "0.2 -> 0.198 (the 3D pair sits above LiDAR on both sides): right -33.45 -> -33.43%, left -39.72 -> -39.70%; the eighteen " +
    "row ledger rows' mean 8.93 -> 8.95% (eight closer, ten further, each under 0.6 points). " +
    "TIMING, same round, costed on the eight row sides with a fixture (12-01, 11-24, 11-17, 11-10), scale divided out: " +
    "driveOnsetFraction 0.01 -> 0 (mean 11.4 -> 9.75%; today's right +13.9 -> +6.1%) and velocitySmoothingMs 165 -> 240 (peak " +
    "18.1 -> 7.6%; today right +17.1 -> +6.7%, left +3.4 -> -1.3%; 300 crosses four sides below zero). No rep count moves. " +
    "2026-11-24, round twenty-nine, set 4 on build 840 at 0.5x (70lb x8 a side, right first; OVR 16 reps, no set-up rep: right 1-8 " +
    "53.63cm, left 9-16 49.59cm). Right 53.7cm (+0.1%), left 50.9cm (+2.6%), both 8 of 8; the left wrist depth read 0.871m, so set 3's " +
    "impossible 0.357m did not repeat. Step: biacromialToleranceFraction 0.24 -> 0.25, left +2.64% -> +0.83%, right +0.13% -> -1.45% " +
    "(the pair 2.77 -> 2.28 points), the eighteen row sets' average 8.94% -> 8.93%. " +
    "2026-11-24, round twenty-eight, set 3 on build 838 at 0.5x (70lb x8 a side, right first; OVR 16 reps with no set-up rep, so the " +
    "right arm is reps 1-8 52.20cm and the left 9-16 50.29cm). Right 51.4cm (-1.5%), left 40.7cm (-19.1%), both 8 of 8. The left " +
    "side's median wrist depth read 0.357m (0.331m on set 2), a depth ruler 3.0x under the bones; dropping a depth reading that far " +
    "from its own bones was tried and costed: it moved the left set 2 from +3.5% to +9.3%, so it was not shipped. " +
    "biacromialToleranceFraction 0.25 -> 0.24: right -1.53 -> -0.07%, left -19.07 -> -17.96%, sixteen sets 9.90 -> 9.89%. " +
    "2026-11-24, round twenty-seven, set 2 on build 836 at 0.5x (70lb x8 a side; OVR rep 9 the set-up, truth reps 1-8 44.04cm and " +
    "10-17 42.67cm). Right -0.54%, left +4.29% as filmed. depthRulerUncertainty 0.6 -> 0.55: left +4.29 -> +3.51%, right -0.55 -> " +
    "-0.61% (0.06 away; the other steps cost the right 2 points), fourteen-set average 9.87 -> 9.85%. " +
    "2026-11-24, round twenty-six, set 1 on build 834 (70lb x8 a side, right first; truth OVR reps 2-8 45.65cm and 10-16 41.08cm): " +
    "biacromialToleranceFraction 0.24 -> 0.25. Right +1.20 -> -0.30%, left +10.03 -> +7.98%, twelve-set average 11.34 -> 11.11%. " +
    "The left read 44% fast because the torso check dropped 126 of 259 hand points (the working shoulder was in its anchor; fixed). " +
    "2026-11-17, round twenty-one, set 3 on build 781 (no setup rep: OVR reps 1-8 right, 9-16 left; truth reps 2-8 " +
    "46.55cm and 10-16 46.04cm): biacromialToleranceFraction 0.23 -> 0.24. Right -15.02 -> -15.92, left +8.70 -> +7.77, " +
    "this take's mean error 11.86 -> 11.85; ten-set average 12.45 -> 12.48. Third take running where the left arm reads " +
    "6-24 points above the right in one set: a per-side depth fault (the near arm travels more pixels), which no " +
    "shared setting can close; the next row work is a per-side scale from the working wrist's 3D depth. PRIOR: " +
    "2026-11-17, round twenty, set 2 on build 781 (OVR reps 2-8 right 45.90cm, reps 11-17 left 41.95cm): " +
    "biacromialToleranceFraction 0.22 -> 0.23. Left +15.38 -> +13.77, right -1.31 -> -2.95; across all eight " +
    "row sets average 12.76 -> 12.60, wobble 17.89 -> 17.23. The two sides of one take need scales about 1.9x " +
    "apart (right 4.02e-3, left 2.13e-3), which no shared constant can serve (Rule #6); 0.25 and 0.3 cost more " +
    "than they gave. Both sides counted 8 of 8. " +
    "PRIOR: 2026-11-17, round nineteen, build 772 (70lb x8 a side, right arm first: the OVR's reps 1-8 right, " +
    "10-17 left, rep 9 set-up): biacromialToleranceFraction 0.2 -> 0.22 on this lift only. The bigger " +
    "move is a BUG, not a setting: the dialog judged the shoulder ruler against a wrist-to-wrist grip a " +
    "one-arm lift does not have (gripForRulers, av-bar-tracker-dialog.tsx), which loosened it to 0.44-0.46 " +
    "and shipped -20.7% / -12.1% (against the sensor's reps 2-8, the seven Forge counted). At the floor " +
    "the two read +4.3 / +10.0; at 0.22, +0.8 / +6.8. 11-10 set 1 left -2.65 -> -6.08 (the one that moves " +
    "away), right +11.0 -> +7.98; set 3 unchanged (its shoulder ruler was refused on spread). Average over " +
    "six sets 15.28 -> 14.23; 0.25 is the next step. Both sides now count 8 of 8 (trimOversizedLeadIn). " +
    "EARLIER: " +
    "2026-11-10, round sixteen, Set 3 Left and Right on build 732 (the OVR's 17: reps 1-8 left, " +
    "9-16 right, 17 the set-down): depthRulerUncertainty 0.4 -> 0.6 on this lift only, the statement " +
    "the Pendlay Row's record makes about the same instrument. Set 1 left -4.4 -> -2.7, right +10.5 " +
    "-> +11.0 (the one that moves away), Set 3 left -38.1 -> -35.4, right -30.5 -> -28.3. Set 3 reads a " +
    "third low because the shoulder ruler did not vote (left refused at spread 0.444, right at " +
    "0.62) and the 3D bones read -33% and -39% on their own: the row's body rulers read -20% to -39% " +
    "on all four takes, and no uncertainty reaches that. The dumbbell was detected (19 and 45 " +
    "candidates) and never held a lock; a dumbbell has no standard size to be a ruler anyway. " +
    "EARLIER: " +
    "2026-11-10, round fifteen: driveOnsetFraction 0.02 -> 0.01 on this lift only. Costed on set 1 (the " +
    "only row set with a sensor screen): with the scale divided out the left reads +28.4 -> +26.2% and " +
    "the right +1.2 -> +0.2%; no rep count moves on any of the four takes. Set 2 (Set 2 Left and Right " +
    "on build 730) has no OVR screen and fits nothing. SCALE IS NOT A CONSTANT HERE: the trace travel " +
    "per rep is 150 units (left) against 203 (right) on set 1 for 46.8 against 43.5cm on the sensor, " +
    "so the right arm was nearer the lens; on set 2 the two sides travel 162 and 164 units. A per-side " +
    "scale wants the working hand's own depth from the 3D pose, not another body-ruler number. " +
    "EARLIER: " +
    "2026-11-10, round fourteen, build 728 beside the OVR (70lb, ten reps per side on purpose, filmed " +
    "as two rows: Set 1 Left and Set 1 Right; the OVR's reps 1-10 are the left arm and 11-20 the right). " +
    "depthRulerUncertainty 0.2 -> 0.4 and driveOnsetFraction 0.04 -> 0.02 on this lift only. SCALE: the " +
    "depth ruler read -64% (left) and -29% (right), the statement the Pendlay Row's record already makes " +
    "about the same instrument on a hinged row (0.6). Left -9.0% -> -4.4%, right +9.2% -> +10.5%, mean " +
    "absolute 9.1 -> 7.5, and the spread between the two sides 18.2 -> 14.9 points; 0.6 is the next step " +
    "(-2.7 / +11.0). The two sides need scales 1.45x apart because the phone sat at a different distance " +
    "from each arm, which no constant can close (Rule #6). TIMING: with the scale divided out the mean " +
    "reads +33.6% (left) and +6.6% (right) at 0.04 and +27.9% / +1.4% at 0.02; both sides move toward the " +
    "sensor, no rep count moves (9 of 10 on each side, logged as 8).",
};

/** Where each of an identity's numbers came from. The report prints this, so a reader can tell
 *  a number fitted on this lift from one that is still the shared starting value -- the
 *  distinction Rule #5 makes about corroboration, applied to constants. */
export type TunableSource = "shared" | "tracker" | "rom_bucket" | "fitted";

export type ResolvedCameraTunables = {
  /** This identity's own record. Mutating it affects nothing else. */
  values: CameraTunables;
  sources: Record<keyof CameraTunables, TunableSource>;
  /** The name the record was resolved for, as the capture recorded it. */
  identity: string;
  /** Which tracker's gates it was built from. */
  tracker: FilmingTracker;
};

/** THIS IDENTITY'S OWN NUMBERS. A fresh record every call, so two lifts analysed in one session
 *  can never share one. `romBucket` is the exercise's bucket where it has one (the caller
 *  already has it from `romBucketForExercise`); a skill drill passes null. */
export function cameraTunablesFor(
  identity: string | null | undefined,
  romBucket?: string | null,
  tracker: FilmingTracker = "bar",
): ResolvedCameraTunables {
  const values = freshTunables();
  const sources = {} as Record<keyof CameraTunables, TunableSource>;
  for (const key of Object.keys(values) as (keyof CameraTunables)[]) sources[key] = "shared";

  for (const [key, value] of Object.entries(GATES_BY_TRACKER[tracker]) as [keyof CameraTunables, number][]) {
    values[key] = value;
    sources[key] = "tracker";
  }

  const bucket = romBucket ? BY_ROM_BUCKET[romBucket] : undefined;
  if (bucket) {
    for (const [key, value] of Object.entries(bucket) as [keyof CameraTunables, number][]) {
      values[key] = value;
      sources[key] = "rom_bucket";
    }
  }

  const fitted = identity ? FITTED_OVERRIDES[identity] : undefined;
  if (fitted) {
    for (const [key, value] of Object.entries(fitted) as [keyof CameraTunables, number][]) {
      values[key] = value;
      sources[key] = "fitted";
    }
  }

  return { values, sources, identity: identity ?? "(unnamed)", tracker };
}
