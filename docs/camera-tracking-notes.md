# Camera tracking: what is validated, what is assumed, what will break

## RULE #1, BEFORE ANYTHING ELSE IN THIS DOCUMENT: THE CAMERA NEVER REJECTS. EVER.

Scott, 2026-09-22: "Camera should never ever reject, I'd rather have bad data then it reject the
whole thing, we can calibrate bad data, we can't calibrate a rejection. Never ever, ever, ever,
should the camera ever, reject my filming angle or data. Make that rule number 1."

The filming angle is never a reason to refuse anything, and neither is a posture. A set that was
filmed gets a row, a number and an explanation -- always, however little the pipeline trusts it.
The caveat (`shared/camera-accuracy-copy.ts`) and the `trackingDiagnostics` blob are how a reader
is told not to trust a number; silence is not. Everything below is written under this rule, and a
check that withholds a number the pipeline already computed is wrong as written: make it a flag.

See the RULE #1 section at the top of CLAUDE.md for the full statement.

## STATUS BOARD -- READ THIS FIRST ON ANY CALIBRATION DAY (updated 2027-01-02: the level check, and the phone's level reading was 28 to 30 degrees off LiDAR's own floor on 12-28 and 12-29; before it 2027-01-01: round forty-seven finished from the 12-29 export, all twenty takes on record; before it 2026-12-29, later: round forty-seven, bench only so far, five bench sets filmed into low sun; before it the same day: the fourteen-item list, built and tested, not shipped; before it 2026-12-28, round forty-six: the legs on build 1016, LiDAR's distance wrong on every take and two shared LiDAR rules for it; the 12-28 leg pin)

**2027-01-02: THE LEVEL CHECK. ON 12-28 AND 12-29 THE PHONE'S LEVEL READING WAS 15 TO 32 DEGREES OFF LiDAR'S OWN FLOOR. RECORDS ONLY; NO NUMBER MOVED.**
Scott: "can lidar not tell depth because lidar can't tell if we're level?" No take was filmed for this.

- The floor ruler gets its tilt from the phone's motion sensor (`cameraPitchDeg`), never from LiDAR. `client/src/lib/lidar-level-check.ts`
  fits the floor from the depth picture alone (`lidarFloor.sceneGrid`) and records `calibration.lidarFloor.levelCheck`: the floor's tilt and
  lens height, the sensor's tilt, the difference, and `agrees` (within 5 degrees, on a floor holding 15% of the picture).
- Run on the 52 takes that carry a depth picture:
  - 12-22 (20 takes): floor minus sensor +0.3 to +2.2 degrees on every take. Floor lens height 1.22 to 1.33m against the scan's 1.18 to 1.27.
  - 12-28 (12 takes): +28.0 to +29.0 on all eight squat and RDL sets, +15.5 to +27.1 on the box jumps. The sensor said the lens looked UP
    10 to 21 degrees; the floor says DOWN 5 to 8 at a lens height of 1.47 to 1.57m.
  - 12-29 (20 takes): +28.5 to +31.3 on fifteen, +15 to +23 on three left-arm rows; bench set 1 has no clear floor.
- Which is right was settled by a frame of the 12-28 squat set 1 clip (own-clip reader, deleted after): the camera is at about chest
  height looking slightly down at the floor tiles. The floor is right and the sensor's number was wrong.
- What that did: the floor scan uses the same sensor for "down", so on those days it found 5 to 8% floor and put the lens at 0.49 to
  0.81m, or found none. Every bad LiDAR distance of 12-28 (1.55 to 2.24m, or 3.1 to 4.16m from the scene) follows from it. My 12-28
  reading "a thin floor scan, the phone low and tilted up" was wrong: the phone was on the tripod as on 12-21.
- The sample counts are normal (78 to 189 per take at 5 a second), so it is not a short reading.
- `recording.cameraTiltDetail` (new, phone code, not compiled or run on a phone when written): the middle gravity vector, the tilt's
  lowest, highest, first and last value, and the tilt from the RAW accelerometer, which uses no gyroscope.
- NO FIX: why the sensor read 28 to 30 degrees off from 12-28 on. Scott: nothing about the phone, case or mount changed. Tried, all on
  2027-01-02: the phone code between the 12-22 build and the 12-28 build (the level reading's lines are identical; the only phone-code
  change is the sideways video screens, which do not touch the motion sensor); the iOS version recorded on every take (27.2.1 from 11-30
  through 12-29); the lens (1x on 12-18 through 12-29). Measured: the reading on 25 of 31 takes with a clear floor, at two camera angles
  (squat spot 7 degrees down, bench spot 13 to 27 down), is the floor's gravity plus ONE fixed offset of 0.48 to 0.54 g along the
  phone's screen axis; the other six read 0.26 to 0.48; all twenty 12-22 takes read 0.00 to 0.04. One fixed offset in the phone's own
  frame is what a fault in the phone's motion sensor looks like; a tilted phone or a changed mount would not give the same offset at
  two angles. Not proven from here: the stored takes hold only the fused direction, not the raw sensor. Recorded on every take now:
  `lidarFloor.levelCheck.sensorOffsetAlongScreenAxisG`. The next take (build 1037 or later) has to record
  `recording.cameraTiltDetail`: a still phone's raw reading is 1.00 g long; with this offset it is about 1.06 at the squat spot.
  Scott's 30-second check with no filming: phone flat on a table, Measure app, Level. It should read 0 degrees.
- NO FIX: LiDAR taking its tilt and lens height from its own floor. Tried: worked out by hand for 12-28 squat set 1 (floor lens height
  1.56m, tilt 6.6 down, ankle 21.6 degrees below the lens axis) it gives about 2.9m where the depth at the feet read 2.82 and the
  sets that read right need about 2.8. Measurement: on 12-22, where the sensor is right, the floor fit still reads the lens 3% higher
  and 1.1 degrees further down than the scan, so the fit has its own small bias that is not yet accounted for; and no stored take holds
  the pose frames, so the new distance cannot be replayed through the blend. Next take must record: `levelCheck` beside the scan on a
  take where the two agree and one where they do not, with the OVR.

**ROUND FORTY-SEVEN, FINISHED 2027-01-01 FROM THE 12-29 EXPORT: ALL TWENTY TAKES ON RECORD AND PINNED, THE BENCH'S FALLBACK, ONE STEP EACH FOR THE PRESS AND THE ROW.**
No take was filmed for this. The 12-29 capture download was in the uploads folder all along.

As saved against the OVR's range (truth: `ovr-2026-12-29-truth.json`; fixture `ovr-2026-12-29-export.json`):
- Bench: -46.0 / +57.5 / -64.9 / -58.0 / -36.6% (sets 1-2 at 3 reps of 8).
- Dumbbell press: +2.6 / +24.0 / -6.1 / +8.3 / +7.1%, every set 8 of 8.
- Row, right arm: -6.2 / -0.9 / -5.6 / +8.1 (4 reps of 8) / -7.7%. Left arm: -50.2 / -33.8 / -1.2 / -22.9 / -15.0%.

What is on record:
- **15 ledger rows** (`2026-12-29-*`): five press, ten row. Each replays to the scale the phone shipped. The bench has no row: its saved ranges were not made by the blended scale (the scale each would need, 5.3 to 6.4, is above every ruler on the take).
- **All twenty takes pinned** (`the-upper-body-of-12-29-holds-until-it-is-filmed-again.test.ts`, `upper-body-on-record-2026-12-29.json`). The 12-22, 12-18 and 12-15 pins stay.
- **The left row's fix is now in the ledger's replay** (`workingHandAtAgreedScale`): the four left takes whose hand scale was cut by a scene-read LiDAR distance read -50.2 / -33.8 / -22.9 / -15.0% as saved and +0.9 / +4.9 / +26.8 / +33.7% through today's rules (the hand's distance from the agreed scale, and LiDAR checked against the body).
- **A scene reading has its own kind** (`lidarReadAtOf` returns "scene"; it was named "feet"). It takes no learned version and teaches none.

What is kept:
- **The bench falls back to the live plate's scale** (`decideByPlateRuler` rule 3, `hands_count_live_plate_scale`): when the saved clip gives no usable plate, the hands met the logged count, and the live plate (with the lift's plate bias) says the take's scale is outside 0.75 to 1.33, the hands are read again at the live plate's scale. Asked on all fifteen bench takes of 12-18, 12-22 and 12-29 with the clip read taken away: it acts on 12-29 sets 3, 4, 5 only. Range -64.9 / -58.0 / -36.3% -> -20.6 / -22.6 / -0.4%; mean -39.4 / -55.6 / -37.1% -> +18.7 / -17.3 / -1.6%; peak -43.6 / -53.7 / -32.3% -> +20.1 / -14.5 / +5.6%. Chosen on those takes; not run on a phone. Test `the-bench-falls-back-to-the-live-plate.test.ts` (two mutations caught).
- **Steps through the gate:** Dumbbell Shoulder Press `heightRulerUncertainty` 0.42 -> 0.44 (8.36% -> 8.32% over 32 sets); Single-Arm Dumbbell Row `depthRulerUncertainty` 0.9 -> 0.95 (8.15% -> 7.77% over 61 sets; the whole gain is one take, 12-08 left set 3, -35.3% -> -12.2%). No bench step (no new bench row).
- Standings: squat 1.81% over 35, RDL 6.54% over 33, bench 6.29% over 16, press 8.32% over 32, row 7.77% over 61.

Tried and NOT kept (do not re-propose from the notes):
- **The fallback on a take whose hands missed the count.** 12-29 set 1 and 12-22 set 2 (3 reps of 8): range closer, mean +109% and +122% over the sensor. Three "reps" that are not reps cannot be re-measured.
- **The learned dumbbell size as a ruler** (`calibration.heldObject.learned`, first scored here). On the fifteen press and row takes of 12-29 it reads the scale -16 to -71% on fourteen and +26% on one. The detector's dumbbell box ran 87 to 352px against 47 to 139px on 12-22. It stays recorded only.
- **A lower expected LiDAR-over-body for the row** (1.0, 1.05, 1.1 against 1.184): 8.63 / 8.22 / 8.25% over 61 sets against 7.77%.

NO FIX lines:
- NO FIX: bench sets 1 and 2 (3 reps of 8 from the hands). Tried the live-plate fallback: the range moves closer and the speeds go to twice the sensor's. Read from the saved clip with the bench's own detector both count 8 of 8 (-7.3 / +0.1%), and that detector has been in the app since build 1025. The next bench has to show `recording.plateReader.model` (the bench's own) and `calibration.plateRuler.acted`.
- NO FIX: row take 7 (4 reps of 8). The phone chose the right person (`afterTheTake.decidedBy` hand_travel, no change of person) and could not see him on 184 frames while someone stood across the picture; the trace has a 2.0s hole from 10.0s to 12.1s. There is nothing in the picture to read. The next take with someone crossing has to record `depthThroughTake` (the Depth switch on).
- NO FIX: press set 2 (+24.0%, in a jacket). Every ruler read high together: LiDAR's depth at the feet 2.20, the 3D bone 2.43, the stored skeleton 2.27, against the 1.93 the sensor needs. The learned dumbbell size read -60%. No vote among them lands it. The next jacket press has to record `depthThroughTake` at the wrists.
- NO FIX: left row takes 8 and 10 (+26.8 / +33.7% through today's rules). Their stored skeleton (2.63, 2.74) and shoulder span (3.27, 3.50) sit well over the 3D bone (1.97, 2.07) and the sensor's 2.10 and 2.14, and the body check multiplies that blend by 1.184. Turning the check off helps these two and costs the lift (8.17% against 7.77%). The next left row has to record a floor scan that sees the floor, or `depthThroughTake`.

**ROUND FORTY-SEVEN, 2026-12-29 (BENCH ONLY SO FAR): FIVE BENCH SETS FILMED INTO LOW SUN THROUGH AN OPEN DOOR, BUILD 1020 AT 1x. ON THE BRANCH, NOT SHIPPED (Scott: "Hold for now").**
Scott filmed 5 bench (135x8; sets 1-2 in a jacket), 5 dumbbell shoulder press and 10 single-arm row takes, with every OVR screen. He left the door open on purpose: "we should still be able to get a picture". OVR rules: bench all 8 reps; press ("Push Press" on the OVR) the last 8 reps of each set; row ("Pendlay Row") skips every rep under 0.8 m/s, right arm first. The row and the press have had a first read only; their ledger rows, the fixture, the truth file and the pin for the 20 takes are not written yet.

Bench as saved against the OVR's range: -46.0 / +57.5 / -64.9 / -58.0 / -36.6%, two sets with 3 reps of 8.

Causes, each measured:
- **The shared detector could not see the plate**: a black plate at an angle against the rack, a knee in front of it, an even grey of stray light over the picture (haze level 0.32-0.35 against 0.22-0.28 on the ten clear bench clips of 12-18 and 12-22). The phone's reader and a desktop re-run with unlimited time both found no usable plate on 5 of 5, so the hands read every set.
- **Where a filter did find the plate, the bottom third of every press was still lost**: the detector's box stayed on the plate all the way down and its confidence fell from 0.8 at lockout to under 0.03 near the chest.
- **The phone's reader was starved on sets 1-4**: it ran beside the phone's own re-read of the take from the file. 39 and 20 seeks never answered on sets 1 and 2 (two seconds lost each; 58 and 60 reads in 85 and 110s), 188 stale pictures on set 4. Set 5, which the phone did not re-read, made 245 reads in 16s with no seek unanswered.
- **The follower threw away sure boxes**: on set 1 the plate rested 69px wide and was pressed at 107-118px (it comes toward the phone and turns), outside the 15-20% size lines, so boxes the detector was 0.6-0.94 sure of were dropped.

What is kept (each scored on the fifteen bench clips of 12-18, 12-22 and 12-29 through the app's own reader in a desktop browser):
- **The bench reads its saved clip with its own detector** (`plateReaderModel` 1, per lift; `client/public/models/plate-reader-bench.onnx`, README-plate-reader.md). Retrained from the shared weights on 476 squares cut from sets 1, 2, 3 and 5 with boxes followed by machine and checked by eye on fifty frames; set 4 held out. Today's five: -7.3 / +0.1 / -1.5 / +4.6 / -2.8%, 8 of 8 on all five (3.3% average; set 4, held out, +4.6% range, +3.7% mean, +9.6% peak). 12-22: 2.58% against the shared detector's 2.90%. 12-18: 1.03% against 0.97%. The squat and the RDL do NOT take it: 3.6% with a lost rep against 2.8% on four 12-28 clips.
- **A lost plate that comes back a different size and stays that size is picked up again** (`resizedPlateBox` in plate-ruler.ts, shared): sure boxes only, inside wider size lines, confirmed by five of the next fifteen reads at that same size. Set 1 7 reps -> 8. Moves one pinned number: 12-18 bench set 3 mean 0.85 -> 0.84, peak 1.22 -> 1.21 (OVR mean 0.81), re-recorded. Squat and RDL reads with the shared detector do not move.
- **The plate reader starts when the phone's own read of the take has settled** (use-av-body-tracking.ts), not beside it. Not run on a phone.
- **The haze level is recorded on every take** (`recording.plateReader.hazeLevel`, `client/src/lib/haze.ts`). Nothing acts on it.
- **The left-arm row's scale no longer uses a LiDAR distance overwatch let go** (`bodyDistanceForHand`, commit 833c5bd1): by calculation takes 2, 4, 8, 10 go from -50.2 / -33.8 / -22.9 / -15.0% to -16.6 / -11.5 / +5.2 / +11.0%. Not replayed through the app.

Tried and NOT kept (do not re-propose from the notes):
- **A local contrast boost (CLAHE) before the detector**: the plate found more often, with the lifter's head, shirt and a wall strip boxed as plates; ranges -11.6 to -57.9%.
- **Haze removal (dark channel) before the detector**: with the shared detector a lock on 3 of 5 clips and none on sets 2 and 4, even with the first look at 640; with the retrained detector it made set 1 worse (5 reps against 7).
- **Letting a box under the confidence line continue the plate's path**: with the retrained detector no set moved, and set 1 went from 7 reps to 6.
- **The retrained detector as the shared one**: see the squat and RDL numbers above.
- **A detector trained on Grounding DINO's dumbbell boxes** (earlier the same day): it finds dumbbells and loses squat plates; kept only as a candidate file in heldout/.

Not done, named:
- No ledger rows for 12-29 and no pin. The bench ranges above come from the plate's own height, not the blended scale, so they would be `plateRuler` rows.
- The bench fallback when no plate read earns the take is still the hands at the blended scale (LiDAR-led from the feet on this day). The phone's live plate scale had no weight; by calculation it would have read sets 3-5 at -25 / -27 / -6%.
- The row's take 7 (a second person on 197 frames, a 2.0s trace hole, 4 reps saved) and the press's set 2 (+24%, every ruler high under the jacket) are as saved.
- The held-out bench set is the same room and afternoon as the four it trained on. One other day of haze is what tests it.

What the next bench has to show, read first off the export: `recording.plateReader.model` (the bench's own), `hazeLevel`, `seedReads` / `seedMs` / `seekTimeouts` (the reader no longer starved), `calibration.plateRuler` (acted, 8 reps).

**2026-12-29: THE FOURTEEN-ITEM LIST AFTER THE 12-28 LEG DAY. BUILT AND TESTED ON THE BRANCH, NOT SHIPPED (Scott: "do all of them, test them all and come back, don't ship anything yet").**
No take was filmed. Everything below was measured on stored takes, on the phone's own records in the 12-28 export, and on 28 stored squat and RDL clips read by the app's own plate reader in a desktop browser.

What is built and passes its tests:
- **The plate's own height sets the size of a squat and an RDL** (`plateRulerSetsScale`, per lift, 1 on Back Squat and Romanian Deadlift; `plate-ruler-read.ts`). The hands keep the count and the timing; the distance is the plate's whenever the saved clip's plate read gave three or more alike reps and followed the plate on half its reads, whether or not the read reached the end of the clip. Phone's own records, 12-28: squat range -11.9 / +12.7 / -24.9 / +16.1% as saved, -2.0 / +0.5 / -1.9 / -1.6% through the rule (mean inside 2.3%, peak inside 3.1%, 5 of 5); RDL +18.7 / +23.2 / +8.8% as saved, +1.9 / +3.3 / +2.6% (set 4's plate path gave no reps, so it keeps the blend). Held out, the app's reader on the 12-21 and 12-28 clips: squat 1.31% average over 13 scored sets (blend through today's rules 1.65%), RDL 4.65% over 12 (blend 7.71%). The 12-17 clips (0.5x) gave no plate at all; those takes read from the blend as before. Test `the-plate-sets-the-scale.test.ts`.
- **The ledger knows the plate's reading.** Rows carry `plateRuler` (range, reps, spread, share followed) from 12-28 on, and `errorPctFor` reads a take at the plate's range where the lift lets the plate set the size. Standings: squat 1.92% -> 1.81% over 35 sets, RDL 7.44% -> 6.54% over 33.
- **A BUG OF MINE FROM 12-28, FIXED:** the ledger's live replay took its blend from a call that did not pass the lift's outvote line, so the squat's guard was on the phone and not in the ledger. `ledger-replay.ts` takes the blend from the verdict now. Six rows re-recorded (11-30 squat set 2 -5.0 -> +3.2; 12-17 RDL set 2 +3.3 -> +5.0, set 4 -16.8 -> -6.9, set 5 +7.9 -> +18.3; two bench rows from the bench's new line).
- **The bad-LiDAR stress test** (`client/src/lib/lidar-stress.ts`, `lidar-stress.test.ts`, record `shared/lidar-stress-on-record.json`): every LiDAR take on record replayed with its LiDAR reading pushed 30% long and short. Over each lift's LiDAR takes, today / +30% / -30%: squat 1.7 / 2.9 / 2.9 (holds), RDL 6.9 / 7.7 / 7.7 (holds), bench 4.6 / 4.8 / 4.7 (holds), dumbbell press 7.5 / 13.7 / 10.5 (half guarded), single-arm row 8.0 / 36.5 / 26.5 (no guard). Before the 12-28 guard the squat read 13.7 / 16.7 under the same push.
- **Outvote lines for the bench and the dumbbell press** (`lidarOutvotedBeyond` 0.2 each). Bench: 7.2 / 15.1% under the push without it, 4.8 / 4.7% with it, cost 0.03 of a point over 16 sets. Press: 23.1 / 18.2% -> 13.7 / 10.5%, no take on record moves.
- **`scripts/start-of-day.ts`**: per lift, the last session through today's rules, the all-sets average and the stress test. Today it prints squat 1.60% and RDL 2.90% for the 12-28 session.
- **Floor-scan counters** in the phone code (`AvLidarFloorScan.counts` -> `recording.lidarFloorScanCounts`): depth frames seen, and how many were lost to no gravity, no intrinsics, too few depth points, a thin floor or a lens height out of range, with the best floor share seen. Compiled and validated by the pre-flight (run 1021 on the branch); not uploaded.
- **48 frames of edge-on plates** from the 12-21 and 12-28 squat and RDL clips are in Roboflow (forge-equipment-detector-v3, tag `edge-on-plates-2026-12-29-to-check`) with the reader model's boxes, for Scott to check. No training run was started.

What was tested and does NOT earn its place (do not re-propose from this note):
- **Letting the phone's live edge-on plate vote.** Its box runs about 10% short from behind (squat alone +3.8 to +11.7%). Voting as measured: squat 1.65% -> 3.90% over 13 sets, RDL 8.52% -> 8.83%. With a 0.90 correction fitted to the same takes the squat reads 1.25%; that is in-sample and smaller than the plate ruler's gain, so it is not taken. The wrong-object guard already exists (`plateEarnedVote.rodeWithHands` was false on 12-28 RDL set 2).
- **Depth at the feet on every scan, not only thin ones.** On the 12-22 upper-body takes it would act on three (bench set 3 -8.9 -> -10.0, set 4 +3.9 -> +3.4, press set 5 +20.2 -> -8.3) and the press needs its learned LiDAR version on top (raw depth reads the press 15 to 19% short). Mixed; the thin-scan rule already applies to every lift.
- **An outvote line for the single-arm row.** Every line from 0.1 to 0.3 costs the lift (8.30% -> 12.75% at 0.1) and the pushed takes still read 21.7 / 26.5%.
- **A new overwatch version for the RDL.** With the replay fixed the learner found one (lock distance 1.5, plate size 1.6, span deviation 1.75): 6.10% -> 5.63% on 20 takes, 6.03% held out, five takes closer and two further (12-14 set 2 -10.7 -> -17.2%). Held by a new least-gain rule (`MIN_HELD_OUT_GAIN_PCT` 0.1 of a point held out, `shared/overwatch-learning.ts`): seven hundredths of a point does not pay for changing what the live tracker keeps. Writing it also showed the learner re-proposes at a tie once a version exists (6.10 -> 6.10 "adopt"), because its replay scales every take to reproduce the phone at the CURRENT settings and those takes were filmed at the registry's; no version has ever been on record, so that path had never run.
- **The frame hand-off leading the squat or the RDL.** On the phone's 12-28 records it matched the hands on two squats, ran 6% long on one and lost a rep on one; on the RDL it lost the count on two of four.
- **Reading the whole RDL set from the plate's path.** 8 of 8 on all seven clips and the mean 4.6% out (5.9% for hands with the plate's ruler), but the peak 11.1% out against 6.5%.
- **The plate ruler alone from a full desktop read at 640** scatters more than the app's own first look (squat -7.8 to +4.9%): the size of the read matters, so every figure above is from the app's own reader.

**Later the same night (Scott: "Yes build all of them, test them, don't ship yet"), the four unresolved items:**
- **The row is checked against the body** (`lidarBodyCheckBeyond` 0.25, `lidarOverBodyExpected` 1.184, per lift; `reconcileScaleEstimates`' fourth argument). The row's body rulers read short by a steady amount, so they never outvote LiDAR; LiDAR over their blend has been 1.184 at the middle across 32 takes (0.86 to 1.33). A take whose ratio sits more than 25% from that reads at the others' blend times 1.184 and LiDAR is recorded as stepped out (`scaleBlend.lidarFailedBodyCheck`, `lidarOverBody`). Held out (each take against the middle ratio of the others): 8.30% -> 7.87% over 51 sets; pushed 30%: 36.5 / 26.5% -> 18.4 / 11.1%. It acts on two real takes, both 12-04: the left -43.7 -> -7.7%, the right -16.4 -> +30.5% (worse). Test `lidar-is-checked-against-the-body.test.ts`.
- **The same check on the dumbbell press was costed and left off:** 0.25 moves no take and the pushed takes read 15.8 / 8.9% against 13.7 / 10.5% from its outvote line alone; 0.2 costs the lift (8.74%).
- **The plate reader has the clip first on the squat and the RDL** (`plateSetsScaleHere` in `use-av-body-tracking.ts`): the skeleton readers wait for it, and the take waits past the 20 second budget, up to 45 more, for the whole-picture first look to reach the end of the clip (`finish(..., "first_look")`), not for the even read around the plate. Tried and taken out: visiting every eighth moment first so a short read spans the clip. On the sixteen 12-21 and 12-28 clips that thinner pass read the squat's range 3.1% from the OVR (one set 9.3%) against 1.2% off the full pass; a dense read of part of the set is the better ruler.
- **Overwatch's learner replays each take at the settings it was filmed with** (`settingsFilmedAt`, from `calibration.overwatch.settings`), so a version on record no longer hides its own effect. Proven: after a version the baseline is that version's own result and it does not adopt again.

NO FIX: the single-arm row is half guarded against a wrong LiDAR distance (18.4 / 11.1% under a 30% push against 7.6% today). Tried: an outvote line at six values, the depth at the feet on every scan, and the check against the body at 0.15 to 0.4. Measured: lines tighter than 0.25 act on five real takes and cost the lift (9.11%), because LiDAR over the body's blend itself ranges 0.86 to 1.33 on this lift. The next row take must record `calibration.heldObject.learned` (the dumbbell's learned size) and `calibration.workingHandDepth`.
NO FIX: the dumbbell press is half guarded (13.7 / 10.5% under the push against 7.5% today). Tried: outvote lines 0.1 to 0.35 and the check against the body at 0.15 to 0.4. Measured: nothing beats the 0.2 outvote line without raising the lift's average. The next press take must record `calibration.heldObject.learned` and `lidarFloor.feetSpotAnkleDepthM`.
NO FIX: whether the plate reader now finishes its first look on the phone is not known. Tried: giving it the clip first and up to 65 seconds on the squat and RDL. Measured: nothing on a phone (no take filmed); on 12-28 it managed 130 to 186 of about 280 reads in 24 seconds while sharing the decoder. The next squat and RDL takes must record `recording.plateReader` (seedReads, seedMs, coversWholeTake, seekTimeouts) and `calibration.plateRuler.rule`.

Not run on a phone. Nothing here is on main or on TestFlight.

**2026-12-28, LATER: OVERWATCH LETS LIDAR GO WHEN THE OTHER RULERS OUTVOTE IT (SQUAT AND RDL ONLY).**
Scott: "why does distance matter completely if we are tracking the object too? ... we talked about last week everything
working in unison", then "Yes build the rule if you think it truly brings us more to the positive."
Why LiDAR won on 12-28: the unlock needed NO ruler inside LiDAR's 40% agreement window. Squat set 3: LiDAR 2.68, the five
other rulers 3.61 to 4.35, one of them inside the window, so LiDAR led. A plate was a candidate on 1 of the 8 bar takes.
- **The rule** (`reconcileScaleEstimates`, third argument; per-lift field `lidarOutvotedBeyond`, 0 = off): when two or more
  of the other rulers agree with each other and LiDAR sits further than the lift's line from their blend, LiDAR steps out of
  that take (`scaleBlend.lidarSteppedOut`, `lidarOutvoted`, `scaleIfLidarLed`). Back Squat 0.1, Romanian Deadlift 0.1.
- **Measured.** As filmed, squat's 18 LiDAR sets 6.36% -> 2.50% (the 14 before 12-28: 3.49% -> 2.72%); RDL's 17: 10.29% ->
  9.47% (the 13 before: 9.52% -> 9.17%). Through the live rules one row moves (12-17 RDL set 5, +14.8% -> +7.9%): RDL 7.54%
  -> 7.37% over 33 sets, squat 1.97% unchanged over 35.
- **TRIED, DOES NOT WORK: the same line shared.** At 0.2 the single-arm row's 33 LiDAR sets go 8.03% -> 11.44% and at 0.15
  the dumbbell press 7.52% -> 8.21%: on those lifts LiDAR is the better ruler. "LiDAR leads only when most rulers agree"
  as first proposed does nothing on 12-28: three of the four squats had all five rulers inside the 40% window.
- **WITHDRAWN: the RDL shoulder floor 0.15** (the morning's step). With the line in, its wobble goes 9.06% -> 9.07%; back
  to 0.16, recorded under `withdrawn` in `setting-steps-on-record.json`.
- Test `client/src/lib/lidar-is-outvoted.test.ts` (removing the rule reds it and the 12-17 set 5 ledger row). Leg pins'
  settings re-recorded. Bar tracker only; the jump tracker does not pass the line. Not run on a phone.
- NO FIX: the upper-body lifts have no such guard. Tried: this line on the row, press and bench. Measured: row 8.03% -> 11.44%
  at 0.2, press 7.52% -> 8.21% at 0.15, bench 4.50% -> 4.55%. The next take must record: on each upper-body take,
  `lidarFloor.anchoredOn`, `distanceM` and `feetSpotAnkleDepthM`, so a wrong LiDAR distance on a row or press can be told
  from a right one and a rule fitted to it.

**2026-12-28, ROUND FORTY-SIX: FOUR SETS EACH OF BACK SQUAT 135x5, RDL 135x8, BOX JUMP ONTO A 24in BOX, BUILD 1016, 1x.**
Scott ran out of time after four sets. OVR rules (Scott): RDL is "Deadlift", all 8 reps; box jump is "Jump Squat", the
first reps are set-ups (set 1 reps 2-6, set 2 reps 3-7, set 4 reps 2-6); set 3 he hit the box and fell: reps 2-5 and 8
are the five jumps, reps 6 and 7 (9.4in) are the fall. Fixture `ovr-2026-12-28-export.json`, truth
`ovr-2026-12-28-truth.json`, pin `the-legs-of-12-28-hold-until-they-are-filmed-again.test.ts`, eight ledger rows
`2026-12-28-*`.

As saved against the OVR (range / mean / peak):

| Lift | Set 1 | Set 2 | Set 3 | Set 4 |
|---|---|---|---|---|
| Back Squat | -11.9 / -9.2 / -10.9% | +12.7 / +15.9 / +14.6% | -24.9 / -22.9 / -24.7% | +16.1 / +17.8 / +18.8% |
| RDL | +18.7 / +13.2 / +9.6% | +23.2 / +25.9 / +21.6% | +8.8 / +21.0 / +17.0% | +0.4 / -3.0 / -5.8% |
| Box Jump (mean / hip peak) | -1.7 / +0.7% | +8.6 / +11.8% | -14.0 / -21.6% | -8.5 / -6.5% |

Every squat and RDL take counted every rep; every box jump set counted five jumps.

- **THE CAUSE: LIDAR LED THE SCALE AND ITS DISTANCE WAS WRONG ON EVERY TAKE.** All twelve takes were filmed from one spot
  (the phone is picked up between sets to log, so the lens height moves a little). The floor scan saw 5-8% floor on six
  takes and none on the other six ("timed out after 0 floor reading(s)").
  - Thin scan (squat 1 and 3, RDL 4, box jump 2-4): the scan's lens height read 0.50 to 0.76m, the standing-height check
    replaced it with 0.27 to 0.64m, and the feet came out 1.55 to 2.24m away.
  - No scan (squat 2 and 4, RDL 1-3, box jump 1): the scene's depth answered, 3.1 to 4.16m. That picture is taken at
    Record, before a standing athlete has walked into place, so it is the room behind him.
  - LiDAR's own depth at the feet (`feetSpotAnkleDepthM`, recorded since 12-22) read 2.60 to 2.89m on the six takes that
    have it, and the OVR's range needs 2.55 / 2.90 / 2.84m on the three bar lifts among them.
  - Overwatch did not unlock LiDAR because its agreement window is 0.4 wide: a ruler 1.45x away still "agreed".
- **FIXED, TWO SHARED RULES (`lidar-floor-ruler.ts`, tests in `lidar-scene-ruler.test.ts`):**
  1. On a lift done on the feet (`standsTall` or `standsUpright`), a scene-anchored reading does not vote. It is still
     recorded (`readingIfAdmitted`, refusal `scene_read_before_the_athlete_stood_there`). A lying lift (the bench) keeps
     it, as built.
  2. On a thin scan (under 15% floor) whose distance sits more than 10% from the depth at the feet, the depth at the feet
     is the distance (`lensHeightFrom: "feet_depth"`), stated 0.1 looser, and no learned LiDAR version is applied to it
     (`lidarReadAtOf` returns `feet_depth`). A well-floored scan is left alone.
- **WHAT THE TAKES READ THROUGH THE RULES (ledger live replay, range):** squat +4.5, +0.7, +1.3, +4.3% (16.4% -> 2.7% on
  average); RDL -11.6, -6.2, -18.7, +4.0% (12.8% -> 10.1%). With the phone's own as-filmed uncertainties the squat reads
  +3.9, -2.5, -0.3, +1.6%. Box jump: sets 2 and 4 already had LiDAR stepped out and do not move; set 1 moves 1.4%; set
  3's scale goes x1.30, so its hip peak goes from -21.6% to about +2% and its mean from -14% to about +12%.
- **Steps through the gate:** squat `biacromialToleranceFraction` 0.2 -> 0.21 (35 sets: 1.99% -> 1.97%, wobble 2.5 ->
  2.48%); RDL `biacromialToleranceFraction` 0.16 -> 0.15 (33 sets: 7.58% -> 7.54%, wobble 9.33%). RDL `plateScaleBias`
  0.98 also passed and was not taken (it moved the 12-14 set 2's earned plate from -10.69% to -11.21%). Box jump: no
  ledger rows, no step.
- **Learned:** `lidar-back-squat-v3` (same bias as v2, uncertainty floor 0.06 -> 0.2364; 2.62% -> 1.92% held out over 8
  takes). MediaPipe versions for box jump and RDL re-learned. Standings: squat 1.97% over 35 sets, RDL 7.54% over 33.
- **Net of scale, the timing held:** the squat's mean reads 2 to 4 points above its range error and its peak within 3
  points, on all four sets. The RDL's mean and peak sit -9 to +12 points from its range error (the trace).
- **Not run on a phone.** The first leg take on the next build is the test: read `calibration.lidarFloor.lensHeightFrom`
  (`feet_depth` on a thin scan), `refusedBecause`, `distanceM` against `feetSpotAnkleDepthM`, then the range.
- NO FIX: the floor scan found no floor on six of twelve takes from a spot where it found 5-8% on the other six. Tried:
  read the scan record of all twelve (`scan`, `unavailableBecause`); the phone sends no reason beyond "timed out after 0
  floor reading(s)". Measurement: 6 of 12 with no floor, 6 with `floorShare` 0.051 to 0.076. The next take must record
  how many depth frames the scan saw and how many points each put on the floor plane (native change in the floor scan).
- NO FIX: RDL range still -18.7% to +4.0% through the rules. Tried: every scale setting through the step gate (one
  0.04-point step passed). Measurement: the bar travelled 109, 122, 129 and 139 picture units a rep on the four sets
  against an OVR range of 47.7 to 48.8cm from one spot, so the scatter is in the trace. The next take must record depth
  through the take (the "Depth" switch) so the hands' distance is known on every frame.
- NO FIX: box jump hip peak +11.8% on set 2 and -6.5% on set 4 with LiDAR already stepped out. Tried: the depth at the
  feet as the distance (0.00333 and 0.00320 against the shipped 0.00332 and 0.00310: 0% and +3%). Measurement: neither
  closes it. The next take must record depth through the take on a box jump set.
- NO FIX: the squat's mean still reads 2 to 4 points above its range error. Tried on 12-21 (window, smoothing, raw
  travel); nothing new tried today. Measurement: +4.1, +1.8, +3.3, +1.7 points on the four sets. The next take must
  record depth through the take on a squat so the bottom of the rep is seen in metres.
- NO FIX: the average / peak speed toggle on the workout screen was not opened in a browser or on a phone. Tried: unit
  test and type-check only. The next build's first filmed set shows it under the set's pill.

**2026-12-22, EVENING: DEPTH THROUGH THE WHOLE TAKE IS BUILT (RECORDS ONLY), AND FOUR SIDE FIXES. No take filmed.**
Scott: "Why don't we get depth? We can't track the bars depth on object and the wrist depth on body detectors? And I
want both" / "Build depth and put it in I can test other exercises tomorrow. And then squat on Thursday".
- **Depth through the take.** With the debug console's "Depth" button on (kept on the phone, off by default), a 1x take is
  filmed on the LiDAR camera at 60 frames a second (this phone gives no depth at 120) and the phone reads the distance at
  each wrist, ankle, shoulder, hip and the object's box on every frame the live analysis reads (`AvDepthThroughTake` in
  the plugin). Export: `recording.depthThroughTake` (per point: frames seen, median, 10th/90th percentile, the metres the
  picture's width spans at that distance; plus up to 300 readings a point in millimetres). IT VOTES IN NOTHING
  (`depth-through-take.test.ts`). The floor scan still runs first and puts the depth format back after it. Another lens
  films without depth. A take read from its file (not live) has no depth readings. The Swift is not yet run on a phone;
  the first take is its test. Read first: the debug console's "depth:" lines, then `depthThroughTake.points`, then the
  object's and the wrists' distance against `lidarFloor.distanceM`.
- **A held lock is followed while the body is suspect** (`aa425f95`, build check 1005 passed). Desktop stand-in on the five
  12-22 bench clips (OpenCV's CSRT follower from the last frame the phone held the lock; not Apple's tracker, not the
  phone): 1,010 of 1,010 abstained frames followed, about 1px from the detector. Read by the plate's own 45cm height the
  sets give -1.4%, +4.7%, +3.1%, +0.8%, -7.6% (8, 8, 8, 8, 6 reps) against -45.7%, -35.6%, -7.4%, +3.6%, -7.0% as saved.
  At the hands' scale the near plate reads 10-24% long: do not read a live plate track at the hands' scale.
- **Dumbbell press peak cap 1.58 -> 1.52** (the OVR's own peak over mean, median 1.511 over 22 takes): peak miss 16.20% ->
  13.16%, held out 12.80%; no rep, range or mean moved. Do not retry: a lower cap chosen on the peak, fitted-slope speed
  on the press (15.90%), press smoothing 130/200/240ms, the resting plate height as the bench ruler (12-18 sets +7 to +9%).
- **Saves send only what changed**: a set's camera record rides once and is omitted after the server confirmed it (the
  server keeps the stored record on an absent key); a waiting save is built when sent; an unchanged silent save is skipped;
  every save logs "save asked by". On the 12-22 export: about 2.0-2.6MB a save before, at most about 0.3MB plus the new
  take after. **The debug console keeps** 300 failure, queue and VIDEO lines across relaunches (the "Kept" button).
- **The lock's per-frame record is saved packed** (485KB -> 209KB over the 12-22 takes). **Press set 5 (+20.8%) was scale**,
  not the wrong person: LiDAR's feet distance read 2.551m against about 2.43m on sets 3-4.
- NO FIX: depth during the lift is unproven. Tried: built and unit-tested; the Swift compiled only in the build check.
  Measured: nothing on a phone. The next take must record `recording.depthThroughTake` with the switch on.
- NO FIX: the live plate has no reading at the plate's own height on the phone. Tried: the desktop stand-in above.
  Measured: -1.4 / +4.7 / +0.8% by own height against +24.4 / +14.4% at the hands' scale. The next take must record the
  lock box's height on every reported frame and plate points on frames with no hands point.
- NO FIX: bench set 3's plate box reads 4.7% tall while pressing (pressing/rest 1.095 against 1.027-1.056 on seven other
  sets). Tried: frames at chest and lockout, width against height. Measured: cause not found. The next take must record
  the plate box's resting and pressing height and its distance from the frame edge.
- NO FIX: the sensor's last bench rep includes travel to the rack along the lens. Tried: reading it as vertical travel and
  from the plate shrinking. Measured: -3.9 points on set 3, about -0.5 on sets 4-5. The next take must record the plate
  box height frame by frame through the last rep.
- NO FIX: the RDL plate reading is not ready (12-21 3.8% against 6.4% as filmed; 12-17 9.2% against 9.8%, every set low).
  Tried: second look, merged full-frame boxes, pitch correction. The next take must record the plate box on every frame.
- NO FIX: which callers made the second doubled save (two 2818KB saves 3s apart). Tried: read every caller. Measured: not
  established. The next filming day must record the new "save asked by" lines.

**2026-12-22, ROUND FORTY-FIVE: FIVE SETS OF BENCH 135x8, FIVE OF DUMBBELL PRESS 30x8, FIVE PAIRS OF THE SINGLE-ARM ROW
70x8 (RIGHT ARM FIRST), BUILD 1000, 1x.** Sets 1-2 were filmed in a jacket on purpose, sets 3-4 in shirt and shorts, set 5
with a second person in the picture. Scott: "we don't know what an athlete will be wearing but we have to be prepared for
anything". Nothing is left out. OVR rules (Scott): the bench counts all 8 reps; the press is "Push Press" on the OVR and is
the last 8 OVR reps of each set; the row is "Pendlay Row" on the OVR, every rep under 0.8 m/s average is dropped, the first
8 kept are the right arm and the rest the left, and set 3's left arm is OVR reps 10-16. Fixture
`ovr-2026-12-22-export.json`, truth `ovr-2026-12-22-truth.json`, ledger rows `2026-12-22-*` (17: bench sets 3 and 4, all
five press sets, all ten row takes), pin `the-upper-body-of-12-22-holds-until-it-is-filmed-again.test.ts`, test
`round-forty-five.test.ts`. The 12-18 and 12-15 upper-body pins stay; only their settings were re-recorded for the three
steps below, and none of their takes moved.

As saved by the phone, against the OVR (range / mean / peak):
| take | jacket (sets 1, 2) | shirt and shorts (sets 3, 4) | second person (set 5) |
|---|---|---|---|
| Bench Press | -45.7 / -21.2 / -30.5%; set 2 saved 3 of 8 reps, -35.6 / +19.5 / -3.4% | -7.4 / -5.2 / -0.1%; +3.6 / +4.4 / +6.4% | -7.0 / -11.0 / -14.1% |
| Dumbbell Shoulder Press | +3.2 / +2.8 / +13.9%; +7.4 / +11.8 / +16.2% | +3.9 / +2.1 / +7.9%; +4.6 / +4.5 / +11.8% | +20.8 / +18.9 / +6.7% |
| Row, right arm | +9.9 / +9.2 / +6.7%; +2.8 / +8.1 / +6.2% | +2.7 / +2.1 / +3.4%; +3.9 / +3.3 / -1.2% | +4.0 / -0.6 / +0.4% |
| Row, left arm | -1.1 / +1.4 / +1.9%; -3.3 / -3.5 / -12.8% | +5.5 / +3.8 / +4.5%; +10.8 / +15.7 / +14.3% | +12.7 / +15.1 / +2.1% |

Every press and row take counted 8 of 8, jacket and second person included. Average miss on range by condition: bench
jacket 40.7%, shirt 5.5%, second person 7.0%; press 5.3%, 4.3%, 20.8%; row 4.3%, 5.7%, 8.4%. The jacket cost the bench
and nothing else. The second person cost the press's scale.

Standing over every set on record (average miss on range through today's pipeline), before the day and after:
| lift | before | with today's sets | after today's step |
|---|---|---|---|
| Bench Press | 6.49% over 14 sets | 6.36% over 16 | 6.26% |
| Dumbbell Shoulder Press | 8.56% over 22 sets | 8.46% over 27 | 8.30% |
| Single-Arm Dumbbell Row | 8.96% over 41 sets | 8.32% over 51 | 8.30% |
The leg lifts did not move (Back Squat 1.87% over 31, RDL 7.2% over 29).

FIXED TODAY, in the order Scott gave ("Fix storage first", then "Fix all in order"):
- **RPE is stored per set, and a unilateral set films the right side first** (`db36f186`).
- **A full phone store no longer costs a waiting set its trace** (`4e716c55`): the workout day was kept twice in the
  phone's small store; saved screens are cleared and the pointer retried before any trace is cut.
- **The bench's plate reading** (`548dd36d`): the plate reader reads the clip first and alone and may run until every
  second moment is read (never past 45s); a plate reading is never accepted with a rep count further from the logged count
  than the hands'; when the hands have the count and the plate has the size, the hands' trace is read at the plate's scale;
  a picture identical to the last one after a seek is drawn again, then dropped and counted.
- **A take's record is smaller, and the floor scan says why no second look ran** (`5a0a89ee`): the frame-by-frame handoff
  log is saved once and packed (1,076KB to 209KB across the 20 takes; whole records 2,224KB to 1,357KB).
- **A full store never costs a recording** (`62af869b`): a clip whose pointer the store refuses stays on the phone and
  is adopted by the next flush. Press sets 1-4 have no clip on the server (`hasVideo` false); their numbers and records
  were saved.
- Bench set 2's stored trace counts 3 of 8 and is listed as a known under-count in
  `count-trim-never-empties-a-set.test.ts`, with the rule that now prevents it named beside it.

ADDENDUM, 2026-12-22 (evening): IS THE PHONE'S LIVE PLATE TRACK A NET UNDER THE BENCH'S PLATE READER? MEASURED: NOT YET.
Scott: "I'll wear a jacket again on Friday to start, how do we start at 3.5% and not jump to 40% again". After `548dd36d`
the bench still falls back to the hands alone when the saved-clip plate reader returns nothing AND the wrists are weak.
The only other plate source on the phone is the live detector's plate (`py` on every trace point, the track
`chooseBarTrack` already reads when the hands miss the count). From stored records, not a phone run; range against the
OVR, reps in brackets:

| Take | wrists unseen | trace points with the live plate | shipped | live plate alone | frame handoff | clip plate |
|---|---|---|---|---|---|---|
| 12-22 s1 jacket | 256 of 545 | 43 of 457 | -45.7% (8) | no set (2 reps) | -40.3% (2) | -6.5% (3) |
| 12-22 s2 jacket | 56 of 322 | not in the record | -35.6% (3) | not in the record | -99.5% (2) | -35.6% (3) |
| 12-22 s3 | 78 of 662 | 556 of 586 | -7.4% (8) | +15.6% (8) | -14.0% (9) | none found |
| 12-22 s4 | 34 of 792 | 30 of 649 | +3.6% (8) | no set | +3.6% (8) | none found |
| 12-22 s5 person | 53 of 540 | not in the record | -7.1% (8) | not in the record | -8.9% (8) | -7.1% (8) |
| 12-18 s1 | 108 of 598 | 380 of 576 | -19.6% (8) | +5.6% (7) | | |
| 12-18 s2 | 61 of 503 | 402 of 402 | +1.4% (8) | +1.1% (8) | | |
| 12-18 s3 | 175 of 466 | 335 of 452 | +65.8% (8) | +4.4% (7) | | |
| 12-18 s4 | 110 of 483 | 56 of 466 | +30.7% (7) | no set | | |
| 12-18 s5 | 194 of 466 | 288 of 365 | +4.5% (8) | +2.1% (7) | | |

- WORKS, where the phone reported the plate on most of the trace: the live plate alone reads the range within 6% on four
  of five such takes. It counts 7 of 8 on three of them, and reads +15.6% on 12-22 set 3 where the hands read -7.4%, so
  it may not lead a clean set.
- DOES NOT WORK as a net under a jacket: on the jacket set it is on 43 of 457 trace points. CAUSE, read in
  `AvBodyTrackingPlugin.swift`: on a frame where overwatch calls the body unsure and a lock is held, the phone returns no
  plate at all ("if trackingRequest != nil { return nil }"). The body was called unsure on 416 of 1,028 frames on set 1
  (jacket) and 667 of 958 on set 4 (shirt), and the plate reached 79 of 545 and 83 of 792 analysed frames; on set 3 it was
  4 of 989 frames unsure and the plate reached 641 of 662. The plate is muted exactly when the hands are worst.
- The frame handoff is not a net either: 2 reps on both jacket sets.
- NO RULE SHIPPED, no number moved, no pin re-recorded. SHIPPED: `calibration.livePlateTrack` on every bar take (trace
  points, how many carry the live plate, and the set read from the live plate alone), because the stored trace loses the
  live plate whenever the clip's plate reading replaces it (12-22 sets 2 and 5). Test
  `the-live-plate-is-not-a-net-under-a-jacket-yet.test.ts` holds the measurement and pins the Swift premise, so the day
  the phone reports the plate on body-unsure frames that test goes red and the net is measured again.
- With the clip plate reader forced to nothing on the jacket sets, before and after this change read the same: set 1
  20.2cm (-45.7%, the hands), set 2 the hands' 6 reps of 15.8cm (-58.6%).
- NEXT, in Swift (not compiled here, so not done in this pass): on a body-unsure frame with a held lock, keep advancing
  the tracker and REPORT the box, marked unjudged, without judging or breaking the lock. The body's ruler is needed to
  judge a plate reading, not to make one; the same argument the file already makes for a fresh detection with no lock.
NO FIX: a jacket bench with an empty clip plate read still falls back to weak hands. Tried: the live plate track and the frame handoff as a net, on ten bench takes. Measured: live plate on 43 of 457 trace points under the jacket (no set), frame handoff 2 reps; forced-empty jacket sets read -45.7% and -58.6%. The next take must record: `calibration.livePlateTrack` (share and reading) and `recording.plateReader` on a jacket bench, on a build where the phone reports the plate on body-unsure frames.

CORRECTION to the 12-22 (night) entry below: the second LiDAR look was written for "a later take of one open camera".
Every set opens its own camera, so every take is the first scan of its camera and the second look fired on none of the
20 takes. It never will in the app as it is. The comparison between takes is `lidarFloor.previousTake` now (each take's
scan held beside the take before it), and `recheck.unavailableBecause` says `first_scan_of_this_camera`.

LiDAR take to take, off the 20 records: the floor ruler's distance read 1.89, 2.26, 2.57, 2.79, 3.22m on the five bench
sets and the feet-spot reading 1.81, 1.72, 2.21, 2.09, 2.47m. On the row the two agree within 7% on all ten takes
(2.02 to 2.50m); on the press the feet-spot reads 8 to 14% nearer. Both are recorded on every take; neither has been
scored against the OVR's scale yet, and no LiDAR setting moved.

ONE STEP PER LIFT, each through the step gate (average down, wobble not up, held out still better):
- Bench Press `depthRulerUncertainty` 0.11 -> 0.105: 6.36% -> 6.26%, wobble 8.5% -> 8.4%, held out 6.26%, 16 sets. Every
  other bench value swept did not pass. The jacket sets have no ledger row, so nothing was fitted to them.
- Dumbbell Shoulder Press `body3DCorrectedUncertainty` 0.07 -> 0.08: 8.46% -> 8.30%, wobble 8.77% -> 8.7%, held out 8.30%,
  27 sets.
- Single-Arm Dumbbell Row `depthRulerUncertainty` 0.85 -> 0.9: 8.32% -> 8.30%, wobble 13.06% -> 13.04%, held out 8.30%,
  51 sets.
The learners: no new LiDAR version (the bench has two 1x takes read by the pose depth, three are needed), no new overwatch
version, learned ruler trust and the bone rules still hold. MediaPipe's per-lift versions were re-learned for all three
lifts (`shared/second-skeleton-versions-on-record.json`).

TRIED, DOES NOT WORK, DO NOT RE-TRY BLIND:
- Bench scale steps other than depth 0.105 (3D, shoulder floor, plate bias): none passes the gate over 16 sets.
- Row 3D and shoulder steps: none passes over 51 sets. Press height 0.44-0.5, depth 0.85-1.0 and shoulder 0.85-0.9 pass by
  0.01 to 0.07 points and were not taken (one step a lift; the 3D step was the largest).
- Ledger rows for bench sets 1, 2 and 5: not written. Set 1's range is the hands at half travel under the jacket, set 2's a
  3-rep plate reading, set 5's the plate's own reading. None is the blended scale's work, and a ledger row scores the scale.

NO FIX (Rule #2):
- NO FIX: the phone's stale plate pictures are not proven cured. Tried: after a seek, a picture identical to the last one
  is drawn again after a short wait, then dropped and counted (`548dd36d`). Measured: on build 1000 the plate read was cut
  short on all five bench sets; the cure has not run on a phone. The next take must record:
  `recording.plateReader` `staleRetries`, `staleDropped`, `seekTimeouts`, `evenReadDone` and `waitedPastBudgetMs` on a
  bench filmed on a build that carries `548dd36d`.
- NO FIX: bench set 3 reads -7.1% from the plate on a clean read (-7.4% as saved), in shirt and shorts with nobody else in
  view. Tried: the plate's own reading of the clip at full rate; the scale steps above. Measured: -7.1% from the plate,
  -7.4% from the hands at the blended scale, and set 4 a few minutes later +3.6%; the two agree with each other and not
  with the OVR, and LiDAR's distance moved 2.57m to 2.79m between the two sets. The next take must record: the plate's
  per-rep travel (`calibration.plateRuler`) beside the OVR's per-rep ranges, and `lidarFloor.previousTake`.
- NO FIX: press set 5 read +20.8% with a second person in the picture. Tried: the scale steps above; reading the
  take's own record. Measured: the 3D bone ruler read 3.196 against 2.92 to 3.02 on sets 1-4, and the lifter was
  swapped on 203 frames, so the bones measured were partly the other person's. The next take must record: the people's
  paths (`recording.bodiesInView.afterTheTake.paths`) and which person each 3D bone sample was read from.
- NO FIX: why four press uploads failed is known only from the code. Tried: reading the path; a refused pointer made the
  code delete the clip and throw, which `62af869b` removes. Measured: press sets 1-4 have `hasVideo` false and set 5 true;
  what was filling the phone's store was not captured. The next take must record: the debug console line that names what
  is filling the store, which both storage fixes now print.
- NO FIX: `objectLock.frames` is now the largest part of a take's record. Tried: nothing on it; the handoff log was packed
  first because it was in each record twice. Measured: 589KB across the 20 records as filmed (5 to 74KB a take), against
  209KB for the packed handoff log. The next take must record: nothing new; pack it the way the handoff log was packed and
  re-measure the same 20 records.
- NO FIX: RDL range scatter set to set, by plate and by hands alike. Tried: every RDL scale setting, the plate ruler, the
  frame handoff, both plates each by its own height. Measured: no setting moves the average by more than 0.02%; the plate
  reads about +-5% a set. The next take must record: each plate's travel per rep beside the OVR's per-rep ranges.
- NO FIX: the plate reading is not precise enough to lead the RDL. Tried: the second-look reader on nine clips. Measured:
  7.1% average miss against 8.3% as filmed, a tie on the 12-17 clips. The next take must record: nothing new on the phone;
  the reader has to keep the far plate at the bottom of the pull first.
- NO FIX: the near plate is lost at lockout in front of the rack plates in the 12-17 gym spot. Tried: still-background
  removal. Measured: followed only while the bar is low. The next take must record: a leg take filmed in that spot, whose
  frames can be labelled (12-17 stays held back from training).

THE BUILD TO FILM ON IS STILL 1000 (`e3376485`). Runs 1002 (`4e716c55`) and 1003 (`6d8767ca`) were `verify_build`
pre-flights and both passed; 1001 was cancelled. No build carrying today's fixes has been uploaded to TestFlight, and
round forty-five's own commit has had no pre-flight. Read the run list before trusting this line.

**2026-12-21, ROUND FORTY-FOUR: FIVE SETS EACH OF BACK SQUAT 135x5, RDL 135x8, BOX JUMP ONTO A 24in BOX, BUILD 991, 1x.**
OVR rules (Scott): the RDL is "Deadlift" on the OVR, all 8 reps; the box jump is "Jump Squat", 6 reps, rep 1 is a set-up
(reps 2-6). Set 2 of every lift had a second person in the picture on purpose and is not scored. Fixture
`ovr-2026-12-21-export.json`, truth `ovr-2026-12-21-truth.json`, ledger rows `2026-12-21-*` (squat and RDL sets 1, 3, 4, 5),
pin `the-legs-of-12-21-hold-until-they-are-filmed-again.test.ts`.

As filmed, against the OVR (sets 1, 3, 4, 5):
| lift | range | mean | peak |
|---|---|---|---|
| Back Squat | +1.6 / -0.4 / +0.8 / +1.7% | +5.7 / +13.4 / +8.9 / +8.7% | +4.3 / -0.8 / -3.1 / 0.0% |
| RDL (from behind) | +5.9 / -5.5 / -8.9 / +5.1% | +7.6 / -5.2 / -9.1 / +9.2% | +5.9 / -8.3 / -13.7 / +6.5% |
| Box Jump (height onto the box) | +2.1 / -4.6 / +1.2 / +2.2% | | hip peak +2.7 / -8.1 / -13.2 / -13.1% |

WORKS, KEEP:
- **Squat mean over the raw travel** (`driveDistanceFromRaw` 1 on the Back Squat): the four sets 9.2% -> 7.6%, the five 12-17
  sets 2.2% -> 0.8%. Three older takes read about 2.5 points further (10-29 set 1, 11-23, 12-14); recorded in their tests.
- **The squat's first learned LiDAR version at 1x** (`lidar-back-squat-v2`): 1.6% -> 1.09% held out on the four sets. The RDL's
  (`lidar-romanian-deadlift-v2`) is marginal: 6.34% -> 6.25%.
- **A plate voted in a squat's scale for the first time** (one 12-21 set; `witness-memory-on-record.json`).
- **A box jump set whose own box height is blank reads the set before it** (`client/src/lib/box-height-for-set.ts`). Set 2 read
  +19.5% with `boxRise.outcome: "no_box_height"`.
- **Each person's path through the take is recorded** when several people are in view
  (`recording.bodiesInView.afterTheTake.paths`: seconds, centre, hand height, about two rows a second).
- **People are linked frame to frame by where they were heading and how big they are in the picture**, closest pairs first
  (`the-lifter-among-several-people.ts`). It passes every existing case and gives fewer broken pieces on the rebuilt 12-21
  clips (3 people against 4 on the box jump).

TRIED, DOES NOT WORK, DO NOT RE-TRY BLIND:
- `restDriveEndFraction` 0.1 on the squat (the rep runs past the arrival while the bar still moves): 12-21 7.6% -> 6.6%, 12-17
  0.8% -> 1.4%. The rule is in the code and off for every lift.
- Reading the squat's reported range to the drive's end: 1.1% -> 1.5% off the OVR.
- Squat scale steps (shoulder 0.18-0.21, height 0.16-0.2, depth 0.6-1.2, 3D 0.15-0.25): all within 0.01% of 1.97% over 31 sets.
- RDL scale steps (depth 0.26-0.35, 3D 0.085-0.1, shoulder floor 0.15-0.18): tie or raise the wobble over 29 sets.
- The 12-17 steps (squat shoulder 0.195, RDL depth 0.28) stopped earning with these sets in and are WITHDRAWN (0.2 and 0.3);
  `shared/setting-steps-on-record.json` keeps them under `withdrawn`.
- The RDL from the plate: the clip's plate reader finds a plate on 184 of 392 reads from behind and builds no track; the
  phone's plate centre does not move with the hands (agreement 0 to 0.14), so the frame handoff reads the hands.

NO FIX (Rule #2):
- NO FIX: RDL range scatter (-8.9% to +5.9%, speeds follow it one for one, so it is scale). Tried: every scale setting above,
  the plate ruler, the frame handoff. Measured: no setting changes the average by more than 0.02%; the plate is seen on under
  half the reads from behind. The next take must record: nothing new on the phone; it needs RDL-from-behind plate frames
  labelled so the plate reader can follow the plate (the plate is 45cm and in view the whole pull).
- NO FIX: box jump hip peak -8 to -13% on sets 3-5 with the height right. Tried: reading it against the box ratio and the
  floor scale. Measured: LiDAR put the athlete 2.62m away on set 1 and about 2.2m on sets 3-5 while the scale the OVR needs
  stayed near 0.0030 a unit. The next take must record: LiDAR through the take, or the floor scan's lens height against the
  standing height on each set (`calibration.lidarFloor.lensHeightFrom` is in the export; five more sets decide it).
- NO FIX: squat mean +4 to +12% at 1x with range and peak inside 4%. Tried: the window (0, 0.01), the raw travel (kept), the
  drive's end (not kept). Measured: set 3's first two reps run 0.91s against the OVR's 1.15s, the slow start out of the hole
  is missing from the window. The next take must record: nothing new; `bodyWitnessTrace` hips against the bar on those reps.
- NO FIX: a second person crossing in front (set 2: squat 3 of 5, RDL 6 of 8, box jump +19.5% before the box fix). Tried:
  rebuilding all three clips' people offline (another pose model, every second frame) and replaying the choice with the old
  and the new linking. Measured: both pick the lifter on the rebuilt frames, so the failure is in what Apple's tracker saw
  while one body hid the other, which cannot be re-run off the phone. The next take must record: the people's paths (added
  this round), which replay the phone's own linking.

THE BENCH'S TESTING RUN ON THE LEGS (Scott: "the same testing you did with bench with the new things you built in, the
locks, the frame by frame controls everything"), offline on the 12-21 takes, sets 1, 3, 4, 5:
| reading | squat range | squat mean | RDL range |
|---|---|---|---|
| as it reads now (body / hands) | +1.6 / -0.4 / +0.8 / +1.7% | +4.2 / +12.0 / +7.7 / +6.3% | +5.9 / -5.5 / -8.9 / +5.1% |
| frame handoff (phone's own sources) | +2.0 / +1.5 / +2.4 / +1.5% | -4.8 / +9.3 / +3.0 / +6.3% | +5.9 / -5.9 / -8.9 / +5.2% |
| plate ruler (clip reader, the plate's own 45cm) | +2.6 / no track / -1.4 / +1.9% | | no track on any set |
- Squat: the phone's plate EARNED its place on sets 1, 3 and 4 (it moved with the body, agreement 0.80-0.89) and won or
  shared 400-550 frames a set; on set 5 it was seen on 101 of 588 points and did not earn. The handoff reads the range a
  little further (1.1% -> 1.9% on average), the mean a little nearer (7.6% -> 5.9%), and counts 4 of 5 on set 5 on the stored
  trace. It does not beat the body's reading, so `frameHandoffLeads` stays 0 on the squat. The plate ruler reads sets 1, 4, 5
  within 2.6% and builds no track on set 3 (plate on 246 of 422 reads), so `plateRulerLeads` stays 0 too.
- RDL from behind: the phone's plate centre never earned (agreement -0.01 to 0.14), so every frame went to the hands and the
  handoff reads what the hands read. The clip reader calls the edge-on plates "dumbbell" on 157-277 boxes a set and builds no
  usable track. This is the labelled-frames item in the NO FIX line above.
- The spotter lock: nobody else had hands at the bar on any take (`handsAtTheBar` 0), so it decided nothing.
- **52 RDL-from-behind frames are in Roboflow** (forge-equipment-detector-v3, tag `rdl-2026-12-21-to-check`, batch "RDL from
  behind 2026-12-21 (to check)"): sets 1, 3, 4, 5, both plates boxed on every frame, 49 of them frames where the detector
  missed or misnamed a plate. Boxes were placed by matching and checked by eye; seven deep-bottom frames were boxed by hand.
  No training run was started; Scott checks them first.
- **The retrained detector (`forge-equipment-detector-v3-3-yolov8n-t1`, trained 2026-12-21 on all 1,516 photos) is NOT in the app.**
  Compared with the plate reader's current model (`v3-2-yolov8n-t1`) on every fifth frame of clips, full frame at 640, confidence 0.25.
  Frames with a plate found, old -> new: RDL 12-21 set 2 from behind (no labelled frames from it) 69% -> 100%, called a dumbbell
  19% -> 0%; squat 12-21 sets 1 and 3: 87% -> 100% and 30% -> 100% (same room as the labelled RDL frames, so partly seen);
  RDL and squat 12-17: 100% both. Row 12-15 (unseen day), frames with a dumbbell found: 66 -> 49, 27 -> 53, 12 -> 40, 32 -> 90.
  Bench 12-18: 97/91/93/96/87 -> 97/86/87/83/85. The scratchpad copy of the bench plate ruler read sets 1, 2, 4, 5 within 4% of the
  old model's travel with smaller frame-to-frame jumps, and on set 3 followed a small plate that was not the bar's (plate height
  31px against 141px). Roboflow's own held-out scores are level (mAP50 62.9 old, 62.8 new).
  **Then run through the app's own `plate-ruler.ts`** (same day). Bench 12-18, range against the OVR before `plateRulerBias`,
  old -> new model: +3.0 -> +2.2, +3.3 -> +1.9, +4.4 -> +3.9, +2.3 -> +1.5, +3.4 -> +3.1, eight reps on all five with both; the
  set-3 failure was the scratchpad copy's own follower, not the app's. Squat 12-21 sets 1, 3, 4, 5 from the plate with the new
  model: -11.9% (4 of 5 reps), -3.9, -4.3, -2.0 (the hands as filmed: +1.6, -0.4, +0.8, +1.7; the old model's plate: +2.6, no
  track, -1.4, +1.9). RDL 12-21 sets 1, 3, 4, 5 from the plate with the new model: +7.3, -4.1, -3.1, -4.8, eight reps each
  (as filmed +5.9, -5.5, -8.9, +5.1; the old model gave no usable track). The RDL frames the model was trained on came from
  those same four clips, so the RDL figures are flattering.
  NO FIX: not swapped. Tried: both models through the app's plate ruler on five bench, four squat and four RDL clips. Measured:
  bench level (within 1.4 points, all five hold), squat from the plate worse than the hands on all four sets, RDL from the plate
  4.8% mean against 6.4% as filmed but on clips the model was trained on. Next leg take must record: the plate reader's boxes
  on an RDL the model has never seen (`recording.plateReader`, `calibration.plateRuler`), which is the only fair RDL test.
  **The fair RDL test was run the same night on the five 12-17 RDL clips** (a day neither model was trained on; full frame at
  640, every third frame). With `MAX_RESTING_PLATES` 4 the ruler returns no track on all five with both models: the four slots
  fill with plates on the rack, which rest in every read, and the bar's plate is never followed. With the cap at 12 (tried and
  reverted) both models give a track and both are unusable: old -82.5 (1 rep), -22.2, -59.0, -11.8, -38.6%; new -32.8, no reps,
  -24.6, -21.0 (1 rep), -58.1% (as filmed +5.2, +3.3, -9.1, -16.8, +14.7). So the 12-21 RDL result does not carry to another day.
  NO FIX: the plate cannot measure the RDL yet with either model. Tried: more resting plates followed (cap 12). Measured: the
  five figures above. Not tried: the app's two-pass read (a square round the plate at 320), which this test did not copy. The
  next RDL take must record `recording.plateReader` (the region it chose and its boxes) so the follower can be replayed on what
  the phone really read.
- **24 right-arm row frames from 2026-12-15 are in Roboflow** (tag `row-2026-12-15-to-check`, batch "Row right arm 2026-12-15
  (to check)"), all from clip 240190, each a frame where the 12-21 model missed the dumbbell at 960 input, boxed by hand on
  gridded close-ups and checked by eye; ten are at the top of the pull, where the dumbbell is dark against the shirt and the
  boxes are looser. Read at 960 the 12-21 model was already sure of the dumbbell on 180 of 186 and 146 of 154 reads of the two
  later 12-15 clips (240191, 240192); its misses were in 240189 (60 of 153, nearly all the dumbbell resting on the floor before
  and after the set, not boxed: other small dumbbells sit by the wall) and 240190 (26 in-rep misses). A retrain on these was
  started the same night (version 4). The 12-15 row clips are no longer unseen; the next row takes are the test.
- **A held-back test set for the detector exists** (2026-12-22): `scripts/med-ball-detector/heldout/plates-2026-12-17-18.json`
  (34 frames, 50 bar-plate outlines as tight boxes, numbers only) and `score_heldout.py`. The days are the 12-17 back squat
  and the 12-18 bench; **never label or train on those two days' clips.** Outlines came from a box-prompted segmenter and were
  checked by eye; the 12-17 RDL frames were left out because the outlines there caught rack plates.
  Plates found, and detector box height over outline height (median, spread), whole frame at 640:
  current plate reader `v3-2`: squat 14 of 34, 1.016 / 0.013; bench 16 of 16, 1.010 / 0.002.
  `v3-3` (12-21): squat 32 of 34, 1.013 / 0.016; bench 16 of 16, 1.018 / 0.007.
  `v3-4` (12-22, with the 24 row frames): squat 25 of 34, 1.007 / 0.012; bench 16 of 16, 1.008 / 0.006.
  Whole frame at 320 the three find 1, 2 and 7 of the 34 squat plates.
  **What this says:** the boxes are already within about 1 to 2% of the outline's height, so training on outlines is not where
  the error is; what differs between models is how often a small edge-on plate is found at all, and that swings by training
  run (32 against 25 on the same photos plus 24). A detector frame with the lifter's shorts or back boxed as a plate at 0.35
  confidence was seen on five of the twenty squat frames.
- **Training on app-style crops (2026-12-22, `v3-5`), and where the plate reader actually fails.** 811 training images were
  cut from the labelled photos the way the app looks at a clip (the whole picture squeezed so a plate is 16 to 36 pixels tall,
  and the locked square of 4.6 plate heights), four views to an image, tag `app-crops-2026-12-22`. Two runs on version 5
  (2,351 images) scored the same. Squat plates found of 34 on the held-back 12-17 frames, by how big the first look is:
  | model | whole picture at 320 (the app today) | at 480 | at 640 | locked square at 320 |
  |---|---|---|---|---|
  | `v3-2` (in the app) | 1 | 10 | 14 | 19 |
  | `v3-3` | 2 | 21 | 32 | 32 |
  | `v3-4` | 7 | 21 | 27 | 33 |
  | `v3-5` (app crops) | 8 | 28 | 32 | 33 |
  Bench: 16 of 16 everywhere except `v3-5` at 320 whole picture (14) and `v3-4` at 480 (15). Box height over outline height
  stays 0.997 to 1.029 in every cell.
  **The failure is the first look, not the lock and not the box.** `PLATE_READER_INPUT` is 320 for both passes; on a squat
  filmed from behind the plate is about 25 by 8 pixels in that first look and no model finds it. Training on small views
  moved 480 (21 to 28) and did nothing useful at 320.
  NO FIX: the first look is still 320 in the app. Tried: retraining on app-style views. Measured: 8 of 34 at 320 against 28 at
  480 and 32 at 640 with the same model. Not changed tonight because a filming day follows and a 480 or 640 first look costs
  2.25 or 4 times the read time, which has not been timed on a phone. The next plate-lift take must record the first pass's
  time per read (`recording.plateReader`) so the larger first look can be costed.
- **2026-12-22 (evening): A SUSPECT BODY NO LONGER SILENCES A HELD LOCK (native; Scott: "Yes").** On a frame where
  overwatch calls the body unsure and a lock is held, the phone used to report no object. In the jacket that was 416 of
  1,028 bench frames, so the live plate reached 43 of 457 trace points and the frame-by-frame handoff had only the
  hands to choose from. Now the tracker is advanced and its box reported unjudged; nothing on that frame confirms or
  breaks the lock; the only check kept is the box against its own recent boxes. New counter
  `objectLock.framesReportedUnjudged`. Scott's question the same hour: "A certain function wins on confidence each
  frame correct?" Yes, that is the frame handoff of 12-21, but it can only pick among sources that reported on the
  frame, and it still leads on no lift (`frameHandoffLeads` 0). NOT run on a phone. The first jacket bench on a build
  with this must be read for `calibration.livePlateTrack` and `calibration.frameHandoff` before the handoff or the
  live plate is allowed to lead the bench.
- **2026-12-22 (late night): THE RDL READ FROM THE PLATES, TESTED ON TEN CLIPS, NOT SHIPPED. NO APP CHANGE.** Scott: "Why
  can't you find the plates on RDLs? It's attached to the bar on the floor", then "go back over the videos and try to find
  the bar and plates". Scratchpad work only (`barline/proper.py`, not in the repo); the clips were 12-17 (240114-240118) and
  12-21 (259468-259472).
  - WORKS: the shipped reader already boxes the bar's plates at 0.8-0.9 confidence. Taking the two like-sized plates either
    side of the body that MOVE, and ignoring every plate that never moves, follows the bar on 96-100% of reads on all five
    12-21 clips (second-person set included). Removing the still background (a per-pixel median of the clip) makes the far
    plate followable on 12-17.
  - DOES NOT WORK, do not retry: searching along the line through the wrists (the pose puts the wrists near the knees at
    the bottom of a pull from behind). Reading the plate's bottom edge from pixels (black on a dark floor). A median filter
    over reads taken every third frame (the saved clips are about 23 frames a second, so that is 0.6s and flattens every
    turnaround; read EVERY frame).
  - WITHDRAWN, both said to Scott the same night and both wrong: "the box is 4% taller than the plate on the RDL" and "2% on
    the bench". They came from an edge finder that averaged across the plate's curved top; read as a silhouette at lockout the
    box is 0.99 of the plate on all eight 12-21 tracks. Carry no box correction to any lift. `plateRulerBias` 0.975 stands.
  - MEASURED (range against the OVR, each plate by its own height, top edge from pixels, every frame). 12-21 sets 1, 3, 4, 5:
    left plate +6.8, -3.0, -5.5, +3.2; right +10.2, -3.7, -9.9, +4.1; both +8.5, -3.4, -8.2, +3.6; as filmed +5.9, -5.5,
    -8.9, +5.1. Mean miss: left 4.6%, right 7.0%, both 5.9%, as filmed 6.4%. 12-17, near plate only: -3.1, -18.6 (bottoms
    clipped, not trusted), -8.8, -6.0, -7.9 (5 of 8 reps, not trusted) against +5.2, +3.3, -9.1, -16.8, +14.7 as filmed.
  - WHAT IT MEANS: the set-to-set swing is the same by plate as by hands, in size and direction, and the plate is a 45cm
    ruler at the bar, so the RDL scatter is NOT scale (this corrects the 12-21 entry's "so it is scale"). Phone pitch was
    under 5 degrees on every 12-21 set. The right plate travels 2-5cm further than the left on every set (the bar is not
    level through the pull); the OVR box sits on the floor by the left foot (Scott) and the left plate follows the OVR rep
    for rep on three of four sets (0.87, 0.93, 0.87), though the right plate's reading is also the noisier one.
  - Build 1000 (`e337648`, 999 its pre-flight) is on TestFlight with the night's LiDAR and dumbbell recordings.
  - NO FIX: the RDL swings set to set by plate and by hands alike. Tried: both plates, each by its own height, real top
    edges, every frame. Measured: the two rows above. The next RDL take must record each plate's travel per rep beside the
    OVR's per-rep ranges, and one set with the OVR moved to the right side would settle the left/right question.
  - NO FIX: the plate reading is not precise enough to lead the RDL (about +-5% a set). Tried: the proper build on nine
    clips. Measured: top edge about 12px (4cm) high at the bottom of some pulls, the box-top fallback never engaging, one
    false rep at the start of 259472, 5 of 8 reps on 240118. Next pass: fix those four and re-score the same nine clips.
  - NO FIX: the near plate is lost at lockout in front of the rack plates (12-17 gym spot). Tried: still-background removal.
    Measured: followed only while the bar is low. 12-17 stays held back from training, so the next leg take filmed in that
    spot must supply the frames to label.
  - SECOND PASS, same night (scratchpad `barline/v2.py`, `final.py`). Scott refused moving the OVR or filming from elsewhere:
    never ask for either. The pixel-edge finder was dropped; the reader takes a SECOND LOOK on a 320 crop round each plate on
    every frame and the box top is the path (the box is 0.99 of the plate). That finds the plate in front of the rack plates
    at lockout on 90, 81, 97, 99 and 64% of lockout frames on the five 12-17 clips (0.87-0.97 confidence) with no training.
    Reps are the longest run of evenly spaced pulls: 8 of 8 on all nine scored clips. Range against the OVR, both plates:
    12-21 sets 1, 3, 4, 5 +6.8, -1.0, -6.0, +2.0 (mean miss 3.9% against 6.3% as filmed); 12-17 -4.3, -17.2, -11.5, -6.4,
    -8.8 (9.6% against 9.8%). All nine 7.1% against 8.3%. NOT in the app: it ties on 12-17 and is about +-5% a set.
    Still wrong: the second look loses the other plate at the bottom (about 20% of bottom frames on 12-21, so that plate's
    reps rest on a rigid-bar prediction about 3cm high; the cure is merging the full-frame reads with the second look, not
    built); dumbbell-class boxes must be accepted and are not clean; every 12-17 set reads low (the phone was pitched 12-14
    degrees that day, worth at most 3 points, not applied); 12-17 set 2 reads 51cm with boxes right by eye where the OVR
    says 61.5cm.
- **2026-12-22 (night): LIDAR'S FLOOR READING GETS A SECOND METHOD, A SECOND LOOK AND A KEPT PICTURE; THE CAMERA LEARNS
  THE ATHLETE'S DUMBBELLS. ALL RECORD-ONLY: NO TAKE'S NUMBER MOVES.** Scott: "Why does it matter where the phone sits? ...
  lidars first read? It's reading the space", then "Build all in order". LiDAR's floor reading scatters about 15% between
  takes and leads the scale, so this builds the evidence to fix it without guessing.
  - **The floor where the feet stand** (`lidarFloorDepthAtFeet`, lidar-scene-ruler.ts): the depth picture taken at Record
    is read at the place in the picture the ankles later stand, between cells as one over the depth (exact on a flat
    floor), then brought up the ray to ankle height. It needs the lens height only for that small step (5% off moves it
    under 0.5%), where the floor ruler's distance moves one for one with it. Export: `calibration.lidarFloor.
    feetSpotAnkleDepthM` / `feetSpotFloorDepthM` / `feetSpotCellsUsed`, to hold against `distanceM`. Answers nothing when
    the feet are unseen, outside the depth camera's view, or something stands in the cells.
  - **The depth picture is kept with the take** (`lidarFloor.sceneGrid`, 24 by 32 depths to the centimetre, about 4KB):
    until now a take kept three numbers read off it, so no new method could be tried on a take already filmed.
  - **A second look** (Swift, `lastLidarRecheck`). CORRECTED 2026-12-22 (round forty-five): every set opens its own
    camera, so this never fires in the app; `lidarFloor.previousTake` is the take-to-take comparison now. As written
    that night: a later take of one open camera used to reuse the first take's scan.
    It now scans again at Record (the same pause the first take already takes, up to 1.5s; pass
    `lidarFloorRecheck: false` to turn it off). The FIRST reading still gives the take its distance. Export:
    `lidarFloor.recheck` (`scan`, `lensHeightOverFirst`, `distanceM`, `distanceOverFirst`, `feetSpotAnkleDepthM`,
    `sceneGrid`). Scott approved a look at Stop; it is at Record instead because that pause is proven on the phone and a
    new pause at Stop could collide with the next take being started while the last is read. The first take of an open
    camera has one look only.
  - **The athlete's own dumbbells** (`shared/held-object-memory.ts`): a take that boxed a dumbbell, kettlebell or med ball
    and had a scale adds one reading of its length to `users.bodyModel.heldObjects["dumbbell@15.9kg"]` (server, once per
    take, 25 readings kept, the middle is the size). Once three takes agree within 8% the phone records what that size
    says the take's scale is: `calibration.heldObject.learned` (`sizeM`, `takes`, `settled`, `scale`, `overTakeScale`).
    Nothing is typed. The size is taught by each take's own scale, so it is only as good as the rulers that taught it.
  - **What to read on the next export:** `feetSpotAnkleDepthM / distanceM` on every LiDAR take (near 1 means the two
    methods agree; which one sits nearer the OVR's scale decides which leads); `recheck.lensHeightOverFirst` across a
    session (how much the scan itself scatters with the tripod unmoved); `heldObject.learned.overTakeScale` on the press
    and row once three takes have taught.
  - NO FIX: none of this has run on a phone. The Swift change was not compiled here; `verify_build` is its check, and the
    first export must show `lidarFloor.sceneGrid` and, from the second take of an open camera, `lidarFloor.recheck`.
  - NO FIX: no take has a saved depth picture yet, so the feet-spot reading has not been held against the OVR. Tried:
    the method on a made-up flat floor (within 1% at 2 to 4m, both lenses). The next LiDAR takes must record
    `sceneGrid` and `feetSpotAnkleDepthM` beside an OVR screen.
  - Tests: `lidar-scene-ruler.test.ts` (22), `shared/held-object-memory.test.ts`,
    `server/the-camera-learns-the-athletes-dumbbells.itest.ts` (removing the once-per-take check reds it).
- **SHIPPED 2026-12-22 ON SCOTT'S WORD ("Actually no ship it now"): a per-lift first look for the plate reader, and the
  app-crop model.** `plateFirstLookInput` (shared/camera-tunables-by-lift.ts): 320 everywhere, 480 on Back Squat and Romanian
  Deadlift, the two lifts where the plate's reading is recorded only (`plateRulerLeads` 0). The locked look stays 320.
  `recording.plateReader.seedInput` records the size beside `seedMs` and `seedReads`. The model file is now
  `forge-equipment-detector-v3-5-yolov8n-t1` (README-plate-reader.md): on the 34 held-back squat plates it finds 9, 25 and 32
  at 320, 480 and 640 where the file it replaced found 0, 9 and 14.
  **Bench reads its numbers from this model**, so it was checked first through `plate-ruler.ts` on the five 12-18 bench clips
  with `plateRulerBias` 0.975: eight reps on all five, range +0.5, -0.6, +1.3, -1.6, +1.6% of the OVR (old file +0.5, +0.7,
  +1.8, -0.3, +0.8), mean speed +1.2, +1.2, +4.7, -1.3, +4.4%. The 12-18 bench pin reads the old model's stored boxes and
  does not move. Not run on a phone: the first look's time on Scott's phone is `seedMs / seedReads` on the next squat or RDL.

Standings: Back Squat 1.87% over 31 sets, Romanian Deadlift 7.2% over 29.

**2026-12-21, EVENING: OVERWATCH GIVES EACH FRAME TO THE SOURCE IT TRUSTS MOST, ON EVERY TRACKER; THE BENCH'S PLATE
CORRECTION; ALL TWENTY 12-18 UPPER-BODY TAKES PINNED. NO TAKE WAS FILMED. NOT RUN ON A PHONE. ON THE BRANCH ONLY UNTIL
SCOTT FINISHES FILMING LEGS.** Scott: "It needs to be for everything. For every set, every workout, every exercise ... the
one with the most confidence wins the frame as long as it's correct, it could be a false confidence claim, so ai overwatch
can help. If they are even confidence they both win, and then how are we learning to get smarter."
- **The rule** (`client/src/lib/frame-handoff.ts`, pure, shared). A source is the left wrist, the right wrist, the body
  point under a bar on the back, the object the phone boxed, or an object read off the saved clip. The path is built from
  each source's offset to the path, so it does not step when a frame changes hands. Per frame: the highest confidence
  wins; every source within 0.1 of it wins with it (movement averaged by confidence); a frame nobody can place keeps the
  last position and is marked (`placed: false`), never dropped; what a source moved while nobody saw the load is recovered
  when it comes back.
- **False confidence, refused whatever the number says:** a jump faster than 6 m/s since the source's own last sighting;
  sitting still while a source overwatch is SURE of (0.5+) moved 4cm in the window; outvoted by the middle of three or
  more (5cm across a 300ms window); and a source on another ruler has to EARN its place: its movement over the take must
  agree with the path's ruler at 0.6 correlation or it places nothing unless bridging a gap of 1s at most. A source that
  cannot be measured against the path's ruler at all places nothing. Tests: a plate on the rack at 0.97 and another
  lifter's dumbbell at 0.97 never win a frame.
- **Rulers and clocks:** a source measured by another ruler (a plate by its own 45cm, a box in pixels) is brought to the
  path's ruler from frames where both were sure and moving; a read of the saved clip is lined up by movement within 300ms.
- **Where it runs.** The camera hook all eight native trackers share builds the record from the phone's frames in picture
  units (`frame-handoff-native.ts`, `recording.frameHandoff`): each wrist, the boxed object, who won each frame. The bar
  tracker runs it again in metres with each wrist alone, the shoulders under a bar on the back, the working hand only on
  a one-arm lift, the phone's box, and the plate reader's track (`frame-handoff-read.ts`, `calibration.frameHandoff`),
  summarizes the path, and decides by the lift's own `frameHandoffLeads`. Both records carry a per-frame log (what each
  source read, its confidence, who won), schema declared, so any take from this build on can be run through the rule
  again offline.
- **MEASURED ON THE TWENTY 12-18 TAKES, AND IT LEADS ON NO LIFT YET (`frameHandoffLeads` 0 everywhere).** 8 of 8 on all
  twenty. Bench (plate's track + the stored hands): range +1.9 / +2.5 / +3.9 / +1.8 / +4.2% against the plate alone
  +3.0 / +3.3 / +4.4 / +2.3 / +3.4%; held out the plate alone is steadier (0.63% against 1.2%), so the plate alone keeps
  the bench. Press and row: the hands won nearly every frame and the numbers equal the hands' within a point; the
  dumbbell reads I could build offline (detector on every second frame, the box nearest the wrist) earned their place on
  2 of 5 press sets and 3 of 10 row sets. By the rule "a change ships only if it improves sets it was not tuned on" it
  records and does not decide. The offline test had ONE combined hands trace per take (12-18 exports carry no per-wrist
  heights or confidences), not what the phone will hand the rule.
- **How it learns** (`frame-handoff-learning.ts`): each lift's trust in a hand and in the object (`handoffHandTrust`,
  `handoffObjectTrust`, per lift, 1 today) is tried from 0.5 to 1.5 on that lift's sensor-paired takes, replayed from
  their frame logs, and changes only when it reads them closer on all takes AND held out, three takes up. 0 takes carry a
  log today; the first build with this change is where it starts. Not built: the script that reads an export's logs into
  the learner (the learner and its test are).
- **Bench plate correction: `plateRulerBias` 0.975** (per lift, 1 elsewhere). The plate's own reading ran long on all five
  sets: +0.6 / +1.1 / +3.1 / +3.4 / +4.1% in the browser run of the app's reader, +3.0 / +3.3 / +4.4 / +2.3 / +3.4% from
  the stored reads. Held out: 2.46% -> 1.61% (browser), 3.28% -> 0.63% (stored reads). With it the stored reads give range
  +0.5 / +0.6 / +1.9 / -0.1 / +0.8% and mean +1.3 / -1.2 / +4.9 / -2.4 / +2.4%. **Expected start for the next bench: range
  about 1 to 2% from the OVR, not 0.** Chosen on the same five sets it is quoted on; the held-out figure is the honest one.
- **The pin:** `the-upper-body-of-12-18-holds-until-it-is-filmed-again.test.ts` + `upper-body-on-record-2026-12-18.json`:
  all twenty takes (bench from the plate's reading with the bias, press and row from their stored traces) and the three
  lifts' settings. The 12-15 pin's bench settings gained `plateRulerBias` (no 12-15 take moved: it multiplies only the
  plate reader's track, which no 12-15 take has).
- **Press and row: no number moved.** Press range on the live pipeline 8.4 / 7.0 / -5.8 / 3.1 / 10.6% (spread 6.5 points
  against a lean of 4.7: scatter, Rule #6); sweeps of height 0.6-1.0 and depth 1.0-1.5 pass the step gate at 8.57% ->
  8.36-8.53% over 22 sets and were not applied (0.2 points for a re-record of 22 ledger rows; apply with the next press
  round). Row range 2.6% average with no lean.
- Tests: `frame-handoff.test.ts` (37: the rule, false confidence, rulers and clocks, the five bench sets, the native
  record, the schema, the wiring), `frame-handoff-learning.test.ts` (5). Six mutations caught (even margin, jump check,
  outvote, unmeasured placing, offset recovery, the earned line).
- **The press is at its floor with the rulers it has, and the dumbbell itself is the next ruler.** Tried on the five
  12-18 presses: height 0.6-4, shoulder 0.6-1.2, depth 1-3, 3D 0.05-0.12 (best 8.57% -> 8.33% over 22 sets: the ruler
  settings are saturated); each ruler against the scale the OVR requires (depth +31.7% spread 4.1, LiDAR -14.3% spread
  4.5, 3D +7.1% spread 6.8: every ruler moves the same way set to set); the 3D wrist depth above and below the shoulders,
  the LiDAR distance and the foreshortening ratio (none follows the error). What does: the detector's box around the
  dumbbell near each wrist, read off the saved clips, at the scale the OVR requires is 14.2 / 15.7 / 15.8 / 15.7 /
  14.9cm, the same object within 4%. As a ruler with its size taken from the other four sets the five read +9.3 / -3.5 /
  -4.3 / -3.5 / +3.0% (4.7% average against 7.0% live). On the left-arm rows (side-on) it is 25.3 / 25.5 / 24.1 /
  24.9cm; the right-arm rows have almost no boxes. That was the detector on the clips, not the phone's. Every bar take
  now records the PHONE'S box (`calibration.heldObject`: long and short edge in pixels, spread, and metres at the take's
  scale; `held-object-size.ts`; votes in nothing).
- NO FIX: the dumbbell as a ruler on the press. Tried: the sum above with the clip detector (4.7% held out against
  7.0%). The next press export must carry `calibration.heldObject` on each set; `longEdgePx` times the scale the OVR
  requires must agree across the sets within about 4% before a learned dumbbell size may vote.
- NO FIX: the rule deciding a set's numbers. Tried: the twenty 12-18 takes offline; it matched and did not beat the
  current readings (figures above). The next upper-body export carries `calibration.frameHandoff` with each wrist's own
  height and confidence and the phone's own box on every frame; score `handoff` against `before` and the OVR per lift,
  and switch `frameHandoffLeads` on for a lift only where it is closer held out.
- NO FIX: the rule in metres on the seven trackers that are not the bar tracker. Tried: nothing in metres; they record it
  in picture units from the shared hook. Each needs its own source list (a jump's hip, a throw's ball) wired in its dialog;
  the next export's `recording.frameHandoff` on a jump shows what the wrists and the box read there.
- NO FIX: proof on a phone. Nothing here has run on one. The next take's debug console line starting "frame handoff:"
  and `recording.frameHandoff.report` are the first check.

**2026-12-21, LATER STILL: THE SPOTTER LOCK, AND 61 ROW FRAMES IN ROBOFLOW (Scott: "Build three from before then build the
spotter lock and test it"). NO TAKE WAS FILMED. NOT RUN ON A PHONE.**
- **The spotter lock** (`client/src/lib/the-lifter-among-several-people.ts`, shared, all eight trackers). When two or more
  people have their hands on the object and follow it (holding on at least half their measured frames, hand height moving
  with the object's, correlation 0.7 or more, at least 15 frames), hand travel cannot tell them apart. The lifter is then
  the one UNDER the bar: shoulders at or below the hands (median reach 0.4 of the object's size or less), against a person
  whose shoulders are a full object size or more above their hands. It acts only when the bar has someone under it AND
  someone over it; two people both under, or both over, fall back to hand travel as before. Nothing is refused.
- Recorded on every take with several people: `recording.bodiesInView.afterTheTake.handsAtTheBar`, `.decidedBy`
  ("hand_travel" or "under_the_bar"), and per person `followsTheObject` and `shouldersOverHands` (schema declared).
- Tested on synthetic frames only (six cases in `the-lifter-among-several-people.test.ts`: the phone followed the spotter
  and is swapped back, the phone followed the lifter and nothing is swapped, hands-off spotter, two under one bar, a lone
  deadlifter, no object). Two mutations caught (lock off: 2 fail; thresholds removed: 3 fail). Every threshold is a first
  guess. NO FIX for proof on a real spotter: no clip on record has a second person with hands on the bar (tried: the
  twenty 12-18 clips, none has one). The next bench filmed with a spotter's hands on the bar is the test; read
  `afterTheTake.decidedBy` and the rep count on it.
- **Row dumbbell frames.** 61 frames from the ten 12-18 row clips, each with one box around the whole dumbbell, are in the
  Roboflow project forge-equipment-detector-v3 under the tag `row-2026-12-18-to-check` (two uploads: 38 then 23, every one
  uploaded and annotated; two boxes that touch the right edge of the picture were trimmed to it by Roboflow). The first 38
  were boxed by machine and kept by eye (side-on, both heads visible). The other 23 were boxed by hand on a 40-pixel grid
  and checked on a sheet with the boxes drawn: 15 of them are the dumbbell in hand against the black shirt, the view the
  detector misses. Not among them: end-on views with one head hidden (two candidates were left out because the far head
  could not be seen). No training run was started: Scott checks the boxes first, and a run uses his Roboflow credits. A
  new model ships only if it holds the held-out photo numbers (plate 0.994, barbell 1.013 box size).
- The per-frame handoff between each wrist and the plate is still not built (NO FIX line in the entry below stands for
  that half).

**2026-12-21, LATER: PRESS AND ROW (Scott: "Build press and row"). NO TAKE WAS FILMED; MEASURED ON THE 12-18 EXPORT, THE
EARLIER EXPORTS AND THE SAVED CLIPS. NOT RUN ON A PHONE.**

What was wrong, measured:
- **Press, scale.** LiDAR leads the scale. Its learned correction for the press was learned on 0.5x takes, where LiDAR
  read 22-32% under the scale the OVR requires. On the five 1x sets of 12-18 it read 9-21% under, the 0.5x correction
  was applied anyway, and the range read +13.1 / +13.0 / -0.5 / +8.5 / +15.8%.
- **Every upper-body lift, mean speed.** A rep's range is read off the raw points; its mean speed divided the
  SMOOTHED travel by the drive time, and the smoothed travel ran 3.2-6.7% longer than the range on all twenty 12-18
  takes (the smoother overshoots each turning point). The OVR's mean is its own range over its own time.
- **Row.** Range is within 6.7% on all ten 12-18 sets (average 2.6%). The left arm's mean read +9.9 / +15.4 / +1.2 /
  +17.6 / +9.1%.

What is built:
- **A learned LiDAR version belongs to one lens** (`LidarLens`, `lidarLensOf`, `shared/lidar-learning.ts`). A reading
  takes the version learned through its own lens when the lift has one, the lift's other version when it has none.
  The learner (`lidar-learning-score.ts`) teaches a lift from the takes filmed through its newest take's lens. Ledger
  rows carry `lidarLens` from 12-18; a LiDAR row without it is a 0.5x take (`lidarLensOfRow`). The three places the
  phone applies a version pass the take's lens (bar dialog, jump dialog, `lidar-floor-witness.ts`).
  `lidar-dumbbell-shoulder-press-v2` (1x, bias -0.1221) was adopted by the learner: the five 12-18 sets read
  +8.4 / +7.0 / -5.8 / +3.1 / +10.6% (average 10.17% -> 7.01%; 8.62% held out). Press standing 9.29% -> 8.56% over 22
  sets. Nothing else adopted: bench, squat, RDL and row all HOLD.
- **`driveDistanceFromRaw`** (per-lift switch; 1 on Bench Press, Dumbbell Shoulder Press, Single-Arm Dumbbell Row; 0
  shared and on the legs): the mean's distance is read off the raw points. Reps and ranges do not move. Mean error
  against the OVR, before -> after:
  - bench from the plate, five 12-18 clips: +9.0 / +6.3 / +12.3 / +6.0 / +9.4% -> +3.8 / +2.5 / +7.4 / +1.2 / +4.7%
  - bench from the hands, six earlier sets: average 12.37% -> 9.20% (five closer, one further)
  - press, five 12-18 sets at the shipped scale: +19.7 / +14.6 / +4.7 / +14.8 / +21.0% -> +14.7 / +9.6 / 0.0 / +9.3 / +16.2%
  - press, six earlier sets: average 11.50% -> 10.06% (four closer, two further)
  - row, ten 12-18 sets: average 6.93% -> 5.63%, lean +4.9% -> +0.5%; fourteen earlier sets: 26.42% -> 24.19%
  The peak moves with it where it was capped at a multiple of the mean.

Works, do not touch: the legs keep the smoothed travel (pinned by the legs test). The row's scale (working-hand ratio).

Known not to work, do not try again:
- A LiDAR version for the row at 1x (+0.1289): 2.60% -> 10.53% held out. The working-hand scale already takes LiDAR's
  +8 to +19% at the feet out.
- The dumbbell's box as a ruler or a depth cue: the box changes size as the dumbbell turns (about 1.4x between the
  bottom and the top of a left-arm row), and a dumbbell has no standard size.
- The clip reader's detector on the row: it boxed a dumbbell at 0.25+ on 84 of 210, 5 of 260 and 80 of 203 reads of
  three row clips. On the press it boxes them on every read, with the rack's dumbbells beside them.
- Press ruler steps through the gate after v2: 3D 0.1 / 0.15 / 0.25, shoulder 0.4, height 0.4 do not ship; height 0.8
  (8.57% -> 8.38%) and depth 1.2 (8.57% -> 8.51%) may ship and were left for a filmed take.

Tests re-recorded, each with its reason in the file: the 12-15 upper-body pin (all eight takes: reps and range
unchanged, mean down 0.01-0.04, peak down 0.01-0.06), the five 12-18 press ledger rows, the press standing, the 10-30
bench pins (0.84 / 1.18 -> 0.82 / 1.16, 0.93 / 1.38 -> 0.90 / 1.36), round forty (bench mean -6.5%, press mean -3.3%
of the sensor, were inside 3%) and round forty-one (bench set 2 mean 7.2%, was inside 4%). The 11-06 and 11-10 tests
replay their claims on the smoothed travel they were made on.

- NO FIX: the row's left-arm mean still reads +3.3 / +9.8 / -4.0 / +13.4 / +4.3% (sets 3 and 7 near +10%). Tried: the
  rep windows against the raw trace (they match: the stored trace itself goes bottom to top in 0.40-0.475s on set 3
  where the OVR's range over mean is 0.477s), the trace's confidence (0.81, no fills), the two arms' pairing with the
  OVR (range fits only the pairing in use). Measured: left-arm drive time is 0.89-1.03 of the OVR's, right-arm
  1.02-1.11. The next take must record the OVR's per-rep times for the left arm, so the camera's window can be held
  against the sensor's rep by rep.
- NO FIX: the last row rep runs into standing up on 4 of 10 sets (64-69cm over 0.72-0.91s). Tried: leaving it out of
  the set by hand: right sets 6 / 8 / 10 go -9.3 / 0.0 / -1.8% -> -2.8 / +4.4 / +4.5% and left set 1 +9.9 -> +15%, two
  better and two worse, so no rule was written. The next take must record where the dumbbell stops rising at the top
  of pull 8 (the OVR's rep 8 time would give it).
- NO FIX: the row's dumbbell in hand is missed by the detector. Tried: the clip reader's model on three row clips
  (above). Measured: 5-84 of 203-260 reads. Needs about 60 of Scott's own row frames labelled and a retrain; no take
  needs to record anything new, the 12-18 clips hold the frames.
- NO FIX: the per-frame handoff between each wrist and the plate. Tried: nothing; the bench now reads from the plate
  for the whole set. (The spotter lock was built later the same day, see the entry above.)


**2026-12-21: THE PLATE IS ITS OWN RULER ON THE BENCH. BUILT ON THE FIVE 12-18 BENCH CLIPS, NOT RUN ON A PHONE.** Scott:
"build everything, then test it and see if you can get numbers down toward 0% from OVR, then upload once." No take was filmed.
- **What was wrong.** On the phone the detector runs only on searches and Vision's tracker carries the box between them, loosely
  (the box's size swings 2x in a set, the 12-20 entry below), and one plate per frame is kept. The hands hide at the chest. So
  the bench's bar path came from guessed wrists and its scale from body rulers: -19.6 / +1.4 / +36.9 / -21.5 / +9.4% range on
  the five 12-18 sets, set 4 counted 7 of 8.
- **What is built.** A plate reader on the SAVED 720p clip, in the web view, like the second and third skeletons
  (`plate-reader.ts`, `plate-reader-runner.ts`; model `client/public/models/plate-reader.onnx`, a YOLOv8n from our Roboflow
  project, see its README; no Swift change). Pass 1 reads the whole picture at 320 on every fourth frame and finds the plate
  that MOVES (a rack's plates rest; the bar's plate travels). Pass 2 reads a square around that plate on every frame, coarse to
  fine. `plate-ruler.ts` follows the plate, takes its TOP EDGE as the bar and its own 45cm height as the ruler (height fitted
  against position on whole-box frames, so a plate that changes size as it rises is handled), drops stretches where the box
  left the plate (a passer-by, the re-rack) and smooths read-to-read jitter where reads are a frame apart.
- **What it reads, through the app's own rep code.** In headless Chromium running the app's reader on the five clips: 8 of 8
  on all five; range +1.1 / +0.6 / +4.1 / +3.1 / +3.4%. From every second frame +1.9 to +5.8%; from every fourth -2.9 to +0.4%;
  all 8 of 8. Mean speed +6 to +13% at full rate.
- **Cut short (the slow-phone case), in the same browser with 34s per clip:** pass 1 finished, pass 2 did not, so the path was
  built from pass 1 alone: +0.3 / -4.3 (7 of 8) / -3.0 / -3.3 / -12.1% (one rep read 24cm). Weaker than the full read. Set 2's
  plate was followed on 56% of reads, under the 60% line, so there the hands' reading would have stood. A read whose pass 1
  did not reach the end of the clip is never used (`coversWholeTake`).
- **Who decides.** `plate-ruler-read.ts`: both readings are summarized and recorded on every lift with plates on a bar
  (`calibration.plateRuler`: plate and hands reps, range, mean, peak, which acted, why). The set's numbers come from the plate
  only where the lift's own record says so (`plateRulerLeads`, Bench Press 1, every other lift 0) AND the read earned the take
  (followed on 60% of reads, travelled 0.3 plate heights, and not short of the logged count when the hands met it). Otherwise
  the hands' reading stands exactly as before. `recording.plateReader` records how much was read and how long it took.
- **WORKS, do not touch:** following the moving plate; top edge + own height as ruler; the two-pass read.
- **Bug found by the cut-short test, fixed:** pass 1's boxes are 72-105px wide for one plate from read to read, and the
  follower's 15% width line lost the plate as it left the rack on set 4 (no track at all). Pass 1's reads are followed with a
  35% line (`COARSE_FOLLOW_WIDTH_FRACTION`); pass 2's keep 15%.
- **KNOWN NOT TO WORK, do not retry:** depth from the box's size frame by frame (too noisy, made every set worse); a median
  over reads more than a frame apart (cuts real travel: -3 to -6% at half rate); the box CENTRE as the bar (the knees hide the
  bottom of the plate; the top edge stays in view).
- **Caveats, plainly.** The thresholds were chosen looking at these same five sets, all one session, one camera spot: there is
  no held-out bench with video. The browser here read 8 frames a second; a phone's rate is unknown, and the take waits at most
  20s for it after Apple's read where the plate leads (`PLATE_READER_BUDGET_MS`) and 6s where it only records, so a phone
  may build from fewer reads than the full test did. The model is
  not the phone's CoreML model. Squat and RDL run the reader and record both readings; nothing acts there.
- **NEXT, read on Tuesday's bench export first:** `recording.plateReader` (seedReads, regionReads of readsPlanned, regionMs,
  cutShortByBudget, builtFrom) and `calibration.plateRuler` (acted, because, plate vs hands) against the OVR.
- NO FIX: bench mean speed reads +6 to +13% from the plate at full rate. Tried: the size fit on and off (0.3 points), the
  jitter filter (range -2.5 points, mean -1). Measured: each rep's time window reads 0.42-0.44s against the OVR's 0.45-0.46s,
  about one 37ms frame short, with the last rep of each set running on into the rack (42-45cm against 37). The next take must
  record the OVR's per-rep durations (range over mean per rep) so the window's start and end can be placed against them.
- NO FIX: the per-frame handoff between wrists and plate with each wrist judged alone, the spotter test for the lifter, the
  dumbbell lock for press and row, and the row's detector frames were in the plan agreed 2026-12-20 and are not built. Tried:
  nothing yet; the bench plate reader took the day. The next takes need nothing new recorded for these: the 12-18 press and
  row clips are enough to build and score them.

**2026-12-20: THE PLATE FILLING THE BENCH'S HAND GAPS WAS TRIED ON ALL FIVE 12-18 SETS AND DOES NOT SHIP.** Scott's frame-by-frame
idea: where both skeletons lose the hand, the plate carries the bar, moved onto it by its offset from the hands on clearly seen
frames nearby. As filmed: -19.6 / +1.4 / +36.9 / -21.5 / +9.4% range. Gap = a carried, filled or repaired point: best window (2s)
-19.0 / +1.4 / -7.6 / -22.6 (6 of 8) / -2.6. Gap also = a "both hands" point with one wrist under 0.5 (78-123 such points a
set): set 3 swings to +24 / +226 / +48% with 5-7 reps by window. Not robust, so nothing changed in the app. CAUSE, from
`objectLock.frames`: the plate's box long edge swings 2x inside one set (set 3: 62-145 px p10-p90; set 4 up to 612), and its
offset from the hands wanders 20-28 trace units on sets 3-5. The knees hide part of the plate on some frames; a part-hidden
box's centre is not the plate's centre. MediaPipe cannot fill those frames either: it fills a joint only at 0.5 and up, and
filled 0-2 wrist frames per bench set (wrist blind time unchanged, 1.17s on set 1). FIX FOR THE NEXT TAKE: every bar trace point
now carries `pe`, the plate box's long edge at the take's scale (a whole 45cm plate reads about 45). NO FIX until a bench filmed
on a build with `pe`: use the plate's position only on frames where its box is near full size, and test that on the five sets
against the OVR before it touches the app.

**2026-12-19: STAY AT 120FPS; LIDAR STAYS ONE READING AT RECORD. THE ROBOFLOW DETECTORS DO NOT SHIP.** Scott asked for
overwatch to give LiDAR or the object the right of way frame by frame, by confidence. The phone's own camera list, read off
every 12-18 take (`recording.multiCam.devices.lidar`): depth at 60fps at most, `formatsWithDepthAt120: 0`. So LiDAR every
frame means filming at 60fps, and Scott chose to stay at 120 (2026-12-19). Do not re-propose LiDAR through the take at 120:
the phone cannot. LiDAR stays the floor reading taken at Record, voting in the scale; on the 12-18 bench every ruler joined it
and the scale with and without LiDAR differed 0.2-0.8% (press 1.4-4.8%). Per-frame choice already exists for the bar's
POSITION (wrists or plate per frame). DETECTOR: tested the shipped model, four Roboflow v3 models and one model fine-tuned on
our 1,291 training photos plus Roboflow's 869 generated pictures, on the 56 held-out photos and on 836 frames of the 20 12-18
videos. Roboflow's "real" photos are our own (all 532, the 56 test photos among them), so the only new data was the generated
set. Shipped: plates 239/249, box spread 0.020, kettlebells 46/48; videos bench 75%, press 99%, row 22%. Best Roboflow
(`full`): plates 189/249 matched, spread 0.031, kettlebells 27/48; videos 98/100/46%. Combined: plates 227/249, spread 0.022;
videos 81/99/20%. None shipped. The row's real fault, seen on a contact sheet: the hex dumbbell in the hand goes unboxed on most
frames, and the shipped model boxes the dark shirt as a plate at 0.84-0.93. NO FIX: needs ~60 of Scott's own row frames
labelled (held dumbbell boxed, shirt as a negative) in Roboflow, then a retrain judged on the same 20 videos and 56 photos.

**2026-12-18, ROUND FORTY-THREE: BENCH (FOOT END, AT AN ANGLE, ON PURPOSE), DUMBBELL PRESS, SINGLE-ARM ROW, BUILD 984.**
OVR rules (Scott): row right first; sets 1-2 right skip rep 1 and left the last 8; set 3 skips the half rep; set 4 skips rep 1;
set 5 8 and 8. Press skips its first 3 reps (its OVR screens not yet in). Fixture `ovr-2026-12-18-export.json`.
- **Bench, filmed from the foot of the bench at an angle so one wrist is always in view (Scott: "You shouldn't need both
  wrists").** The hidden wrist goes behind the knees at the bottom of every press; averaged in, the reps read 26-68cm on a 35cm
  press (set 3 +37%). FIX (`fad10c3b`): every trace point records each wrist (`ly`/`ry`) and chooseBarTrack reads the set from
  one wrist when the two-hand reps are uneven (spread > 0.5) and the wrist meets the count with steadier reps. Set 3 rebuilt
  from its bodyWitnessTrace: 8 reps of 27-34cm, -16%. Extended to the jump's ankles and the kettlebell's wrists (`8c2274bc`,
  `one-clear-side.ts`). TRIED AND DOES NOT WORK (do not retry): the whole set from the plate (loses a rep: the plate drops
  out at the top/bottom), the plate on disputed or low-confidence frames, MAD-filtered plate, dropping MediaPipe/interp/lone
  points -- none beat the as-filmed reading on all five sets. NO BENCH STEP: ten values across five fields fail the gate.
  OPEN WITH EVIDENCE: the size reads 15-20% short (set 1, both hands clean: -20%; the plate track at the same scale +6%):
  the hands never reach the bottom in the picture. The next foot-end bench needs ly/ry (now recorded) and the plate locked.
  Set 4 counts 7 of 8 (a 1.5s stay at the chest before press 1); set 5's rep 1 was hidden by a walk-by.
- **Row: every side 8 of 8, range within 7% (average 2.6%).** Step through the gate: depthRulerUncertainty 0.8 -> 0.85
  (41 sets, 8.98% -> 8.96%). The left arm's middle pulls read 7-16% long while the right matches (pair 5 right +0.6%): no
  ruler setting separates the arms (LiDAR at the feet leads both) and the left has scattered -12% to +9% across days. Next
  row take: LiDAR at the working wrist beside the half-shoulder model.
- **Dumbbell press (OVR "Push Press", 11 reps, first 3 skipped): every set 8 of 8, rep shape matches the sensor.** Range
  +13.2/+13.0/-0.4/+8.5/+15.9%, mean +5..+20%, peak +6..+27%: a size error on four of five sets. Step through the gate:
  heightRulerUncertainty 0.4 -> 0.42 (22 sets, 9.32% -> 9.29%; 0.45 also passes). The phone APPLIED the press's learned LiDAR
  version, so its ledger rows carry LiDAR's raw reading (scaleBeforeLearning) and lidarVersionAsFilmed -- the corrected
  value with the version set would apply it twice (+40-50%).
- **RTMPose's 8s budget is a timer and it ran late:** row left sets 7 and 9 waited 83s and 161s (readMs), every other take
  ~8s at ~100 frames. The take is held while it runs; while the camera is up for the next take the timer is throttled.
  FIXED the same day: the budget waits in 250ms steps on performance.now() (third-skeleton-runner.ts).
- Camera fixes this day: 1x start no longer black (`dd3b4a68`, build 984, confirmed on the phone); a take that finishes late
  no longer closes the next take's camera (`f4197697`, not yet on a phone).

**2026-12-18: RTMPOSE IS A THIRD SKELETON ON EVERY NATIVE TRACKER'S SAVED CLIP. RECORDED ONLY; IT DOES NOT VOTE YET.**
After Apple and MediaPipe, RTMPose-m (body7, `client/public/models/rtmpose-m-body7.onnx`, 27MB) reads the saved copy
cropped around Apple's joints, inside an 8s budget (`third-skeleton-runner.ts`), and writes `recording.thirdSkeleton`:
reads made, both-wrists-seen share, longest unseen per joint, the leg ruler (hip-knee + knee-ankle, median, in trace
units), `legRulerScale` (remembered thigh + shin over it, only once both bones have settled) and its wrists against
Apple's and MediaPipe's. Nothing reads it (`the-third-skeleton-never-votes.test.ts`). Why: on two 0.5x RDL sets it saw both
wrists on 73-76% of frames where MediaPipe saw 16-25%, and the leg ruler read -4.0/-4.3% where the shipped scale read
+14.8/+1.2% (two takes: Rule #6). Next: read `legRulerScale` beside the shipped scale on the ledger; read `framesRead` and
`readMs` on the first phone take (8s at ~200ms a read is about 40 reads). Not run on a phone.

**THE LEGS ARE PINNED UNTIL THEY ARE FILMED AGAIN (Scott, 2026-12-17: "make sure the fixes you did today last until
Monday. They haven't been and we've been going in circles").** `the-legs-hold-until-they-are-filmed-again.test.ts`
replays every 12-17 squat and RDL take and fails if its reps, range, mean or peak move, or if a leg lift's own settings
change (values in `__fixtures__/legs-on-record-2026-12-17.json`; box jump counts in `round-forty-two.test.ts`). An
upper-body round that changes a SHARED rule (segmenter, count-trim, blend, smoothing) and turns it red has moved the legs:
either keep the change off the legs, or, if it is right for them too, re-record the number and say which leg take moved
and by how much. Never re-record it to get green.

**2026-12-17, ROUND FORTY-TWO: FIVE SETS EACH OF BACK SQUAT 135x5, RDL 135x8, BOX JUMP ONTO A 30in BOX, BUILD 976, 0.5x.**
First round filmed as five full sets per lift. OVR rules (Scott): the RDL is "Deadlift", all 8 reps; the box jump is "Jump
Squat", rep 1 a set-up (reps 2-6). Fixture `ovr-2026-12-17-export.json`, test `round-forty-two.test.ts`, ledger rows
`2026-12-17-*` (squat and RDL; box jumps have none). Build 976 also carried the retrained object detector.

| lift | range against the OVR (sets 1-5) | mean | peak |
|---|---|---|---|
| Back Squat | +1.2 / -1.3 / -1.0 / -2.2 / -3.6% | +3.7 / +0.7 / +2.0 / -0.7 / +1.4% | +0.5 / -0.2 / -2.1 / -3.1 / -1.4% |
| RDL | +5.6 / +3.3 / -8.7 / -16.6 / +15.1% | -8.6 / +9.7 / +8.3 / -12.3 / +21.6% | -7.3 / +11.8 / +5.6 / -15.2 / +18.6% |
| Box Jump (rise to apex) | +4.8 / +11.0 / +4.2 / +2.5 / -4.3% | +0.8 / +4.1 / +6.5 / -4.7 / -8.0% | +11.3 / +5.2 / +20.4 / +19.9 / +7.8% |

Bugs fixed (shared rules):
- **A rep the camera did not see goes before one it saw** (bar-tracking.ts, the count-trim's `unseen`). RDL set 3 counted
  8 by dropping real pull 1 and keeping a two-sample rise at 9% and 18% confidence after the set-down (2.03 m/s, 0.33s).
  Pull 1 lost on shape because its descent began from 1.5s of standing with the bar. Timing descents from where they
  start moving was tried first and reverted: it broke the bench settle test (`bench-settle-is-not-a-rep`), whose settles
  are told by their slow descents. Replayed: set 3 51.0 -> 50.5cm, mean 0.91 -> 0.89, peak 1.50 -> 1.47. No other take moves.
- **Still for longer than a flight, then a jump, is a jump from the stillness** (jump-tracking.ts, `stood_in_flight`). Box
  jump set 5 found 4 of 5: walking back to the start spot moved the ankle 65cm up the picture (walking away from the
  camera), which read as a takeoff; Scott stood 1.4s and jumped onto the box, and that closed a 2.27s "flight" declined as
  flight_too_long. A too-long flight that held still and then rose a jump's amplitude restarts from the stillness. A
  tracker stuck at the top of a real flight falls after it and stays declined (`jump-gates-that-convict-a-majority-stand-down`).
  The plain replay harness does not reproduce the phone's jump counts; the paired-take replay (landing gate, box) does.
- **RDL set 5 saved its numbers and diagnostics with no bar path and no skeleton** (export: traceAbsentBecause
  "no_trace_stored"). Scott's debug console settled it: a first take of set 5 at 12:50:50 read 0 frames (Apple and
  MediaPipe both saw nobody on 574 frames) and saved as an empty capture, which marked set 5 held by the server; the
  real take landed at 12:51:29 and every save after it ("log POST sending 1391KB (traces 0KB)") omitted set 5's capture
  as already held. A new take now clears the set's mark in `updateSet` (workout.tsx), so the next save carries it
  (`a-capture-is-never-marked-sent-unless-it-was.test.ts`, mutation-tested). Also fixed on the way, a separate path to
  the same loss: a payload the offline queue trims no longer claims the captures it dropped (log-payload-trim.ts).

Steps (the step gate, across every set on record):
- **RDL depthRulerUncertainty 0.3 -> 0.28**: 25 sets 7.35% -> 7.34%, wobble 9.15% flat, held out 7.34%. The only RDL scale
  step that passes; shoulder floor, 3D pose and plate bias each raise the wobble. Removing LiDAR's learned version: 7.95%.
- **Back Squat biacromialToleranceFraction 0.2 -> 0.195** (its first own value): 27 sets 2.03% -> 2.01%, wobble 2.48% flat.
- **Box Jump: none.** No ledger rows, so no step can be judged across every set on record (bug fixes only, the 12-15
  rule). Measured and not shipped: heightRulerUncertainty 0.05 -> 0.055 takes today's five blends 5.40% -> 5.29%.
- Learning: MediaPipe adopted ss-back-squat-v1, ss-box-jump-v2, ss-romanian-deadlift-v2; LiDAR and overwatch hold.
  Standings: Back Squat 2.02% over 27 sets (was 2.16% over 22), RDL 7.34% over 25 (was 6.74% over 20).

What the takes say and where each stands:
- NO FIX: the RDL's take-to-take scatter (set 4 -16.7%, set 5 +14.8% on the replay). Tried: every RDL scale setting
  through the gate, removing and re-learning LiDAR's version. Measured: LiDAR and the 3D pose err together on every set
  (set 4 LiDAR -12.8% raw, 3D -17.5%; set 5 +12.8%, +6.4%) because LiDAR's hand distance is the floor distance times the
  3D pose's depth ratio (`lidarFloor.handsDistanceFrom` "pose_depth"); the raw LiDAR averages +1.1% over the five.
  LiDAR is read only in the 1.5s floor scan at Record, so it cannot see the hands during the pull; the fix is LiDAR
  running through the take, and today's multicam probe (`recording.multiCam.live`) shows this phone ran 0.5x video and
  LiDAR depth together (24 and 27 fps). That is native work for its own build; until it exists, every RDL records
  `lidarFloor.poseDepthRatioToFeet`, which is the ratio this scatter comes through.
- NO FIX: the box jump peak, +12.9% smoothed and +15.7% raw on average with the rise +3.7% (not scale). Tried: reading the
  peak over 45, 50 and 66ms gaps on the stored hip record, which is sampled every 50-67ms and cannot show the difference.
  Each jump now records `countermovement.driveSamples` (the hip samples, raw and smoothed, bottom to takeoff); the next
  box jump's export decides whether a fitted slope (the squat's speedLineFit) reads the OVR's peak.
- The squat is within 4% on every number of every set: leave its rules alone.


**2026-12-15, THE STEP GATE: A SETTING MOVES ONLY IF IT MAKES THE LIFT MORE ACCURATE ACROSS EVERY SET ON RECORD.**
Scott: "only if it makes it more accurate, we're not just changing random shit." Why calibration kept circling (start
high, get close by set 3, off again the next day): each round chose its step on that day's one or two takes, and one
lift reads about 10% apart between takes with nothing changed, so the step fitted that day's wobble. Measured: two of
round forty-one's three steps (bench plateScaleBias 1.05 -> 1.06, row 3D 0.198 -> 0.196) made the all-sets average worse.
- **The rule, enforced in code** (`client/src/lib/setting-step-gate.ts`, `a-setting-step-must-make-the-lift-more-accurate.test.ts`):
  a scale setting step ships only if (1) the lift's average error over every set on record goes down, (2) the
  take-to-take wobble does not go up, (3) held out (pick old or new on every set but one, score the one left out) it
  still beats the old value. Every step is recorded in `shared/setting-steps-on-record.json`; a scale setting that
  changes with no step on record fails the test. `scripts/sweep-lift-setting.ts` prints the gate's verdict.
- **Rule #7 stands**: a step every take, but only a step that passes the gate. A lift with no passing step gets a bug fix
  or nothing; it is not moved to look busy.
- **First steps through the gate:** Back Squat depth 0.21 -> 0.8 (average 3.19% -> 2.15%, wobble 3.64% -> 2.63%, over
  22 sets); Dumbbell Shoulder Press shoulder floor 0.4 -> 0.8 (9.35% -> 9.06%, over 17); Single-Arm Dumbbell Row depth
  0.65 -> 0.8 (11.16% -> 11.04%, over 31). No step for the bench or the RDL passes all three today; their settings stay.
  The bench's 1.06 and the row's 0.196 are not reverted: reverting is also a step, and neither reversal passes.
- **Clothes and angle are not variables to control** (Rule #1). The spread they add is the camera's to absorb: the
  athlete's one skeleton (bones fixed for a person, a reading far off a settled bone flagged and the bone found again)
  is the system for that, and overwatch is what flags it.

**2026-12-15, ROUND FORTY-ONE: SET 2 OF BENCH AND DUMBBELL PRESS ON BUILD 959.** OVR rules (Scott): the press is "Push Press"
and skips its first 3 reps; the row is "Pendlay Row" and skips the 0.2 rep. Row set 2 has no capture on the server: no
save reached it after 20:05:48 UTC, and my multicam push redeployed the server 20:05-20:07 while Scott filmed (CLAUDE.md
says never push to main during testing). A failed save is held on the phone and retried, never dropped.

| Take | OVR | As filmed | Replayed now |
|---|---|---|---|
| Bench set 2 | 36.83cm, 0.776, 1.109 | 7 of 8, 25.2cm (-31.6%), 0.67 | 8 of 8, 33.3cm, 0.75 (plate track), scale step to -9.07% |
| Press set 2 | 53.34cm, 0.925, 1.441 | 7 of 8, 66.1cm (+23.9%), 1.17 | 8 of 8, +23.72% |

- **Bench, BUG, shared rule (`chooseBarTrack`, bar-tracking.ts).** The wrists were lost or misread at the chest on every
  press (17-36cm reps) while the plate rode the bar. Overwatch now reads the set from the plate's own track (`py`) when the
  hands' track missed the logged count and the plate's met it with reps more alike (`repDistanceSpread`). On every stored
  take where the hands met the count nothing changes (12-11 bench, 12-14 squat and RDL sets 1-2, 12-15 bench set 1).
  Recorded as `trace.barTrack`. The replay harness now carries each point's source and plate centre and makes the same
  choice. Step: `plateScaleBias` 1.05 -> 1.06 (this take -9.58% -> -9.07%, set 1 -6.30% -> -5.83%; 14 bench sets
  6.46% -> 6.49%, the four that read high move further; 1.07 tips this take into another cluster).
- **Press, BUG, shared rule.** Press 1 rose glued to the clean and the set-down read as two more reps (9 found). The
  count-met rescue only accepted a candidate exactly as near the count, so it took the set-down cut alone (7) over the
  lead-in and set-down cut together (8). A candidate nearer the count now wins outright. 8 of 8.
- **Press, the range.** The torso (1.34x) and the wrists' 3D depth (1.35x) said the body was nearer than on set 1, and the
  hands' travel in pixels was 1.68x: the travel itself read about 25% long, most likely perspective at 1.4m (the
  dumbbells come toward the lens as they go up). Step: `depthRulerUncertainty` 0.6 -> 0.8 (+23.92% -> +23.72%; 17 press
  sets 9.44% -> 9.35%). Every bar take now records the wrists' distance with the hands above and below the shoulders
  (`calibration.body3DRuler.wristDepthAboveShouldersM` / `BelowShouldersM`).

NO FIX: press set 2's remaining +23.7%. Tried: the 3D bone 0.08-0.12 (this take to +21.0%, 17 sets 9.59-10.71%), depth
0.6-1.0 (+23.63% at best), the LiDAR learner (holds: 8.5% now, 8.56% held out). Measured: torso 1.34x, wrist depth 1.35x,
hand travel 1.68x set 1, so about a quarter of the travel is not in any ruler. The next press take must record
`body3DRuler.wristDepthAboveShouldersM` and `wristDepthBelowShouldersM` (in this build); their ratio is the perspective
correction to fit.

- **Row set 2 arrived** once the held save sent (export 21:37 UTC): right 48.2cm (+0.2%), mean 0.93 (+1.6%), peak 1.47
  (-1.1%) against 48.10 / 0.915 / 1.486 (OVR reps 1-8); left 47.7cm (+3.9%), 0.97 (+6.5%), 1.55 (+6.2%) against 45.91 /
  0.911 / 1.460 (reps 10-17), 8 of 8 each. The best row takes yet. LiDAR led both at the feet. Step:
  `body3DCorrectedUncertainty` 0.198 -> 0.196 (right +0.21% -> +0.18%, left +3.90% -> +3.88%; 31 row sets 11.13% ->
  11.16%). The held save is the proof that a save failing through a redeploy is kept and sent.

NO FIX: the left row's scale. Tried: shoulder 0.24/0.26, depth 0.6/0.7, height 0.1/0.12, the 3D bone 0.19-0.21, the plate
bias, and round forty's rep-start rule switched off (no change on any row take). Measured: per rep the left's lift times
are within 0.94-1.05 of the OVR's while its distances are 1.02-1.10 long, so the error is scale; reps 2-8 read +5.6% on the
left and +3.7% on the right (rep 1, glued to the pickup, is counted and left out of the set's numbers by design); the two
left takes on the same settings read -2.41% and +3.88%, so it is take-to-take scatter in the LiDAR-at-the-feet reading
carried to the hand (ratio 0.879), which no per-lift constant can remove. The next row take must record
`recording.multiCam.live` (build 962 on): videoFrames and depthFrames above zero mean LiDAR can be read at the working
hand during the 0.5x take, which replaces the carried reading.

**2026-12-15, THE 0.5x-WITH-LiDAR TEST (queued, not uploaded).** LiDAR pairs with the 1x sensor only, so a 0.5x take
gets LiDAR once, before Record, and never at the wrist during the lift. `AvMultiCamProbe` (AvBodyTrackingPlugin.swift)
asks the phone which camera pairs it can run at once (every take), and once per app launch, inside the floor scan's
existing pause, runs 0.5x video beside LiDAR depth for one second and counts the frames of each. It is in the export as
`trackingDiagnostics.recording.multiCam` (`ultraWideWithLidar`, `devices`, `live.videoFrames` / `live.depthFrames` /
`live.note`). Records only; the take starts as before on every path. Read it on the first take after the build
carrying it: `live.depthFrames` above zero with `live.videoFrames` above zero means filming 0.5x with LiDAR during the
lift can be built; `ultraWideWithLidar: false` means this phone cannot, and the 0.5x take keeps the scan at Record.
Test: `client/src/lib/the-multicam-test-reaches-the-export.test.ts`.

**2026-12-15, ROUND FORTY: BENCH 135x8, DUMBBELL PRESS 30lb, SINGLE-ARM ROW 70lb RIGHT THEN LEFT, ALL AT 0.5x, ON
BUILD 947 OR NEWER.** Fixture `ovr-2026-12-15-export.json`, test `round-forty.test.ts`, ledger rows `2026-12-15-*`.
OVR rules (Scott): the press is "Push Press" on the OVR, skip its first 3 reps (set-up markers); the row is "Pendlay
Row", 17 reps, rep 9 a set-up, right is reps 1-8 and left 10-17 (right filmed first).

| take | OVR range / mean / peak | phone as filmed | after this round (replayed) |
|---|---|---|---|
| Bench | 38.1cm / 0.695 / 0.954 | 34.7 (-8.9%), 0.59 (-15%), 0.92 (-3.6%) | range -8.67% (ledger), 0.68 (-2.2%), 0.97 (+1.7%) |
| Press | 54.36cm / 0.869 / 1.341 | 49.1 (-9.7%), 0.77 (-11%), 1.22 (-9%) | 50.9 (-6.4%), 0.85 (-2.2%), 1.34 (about 0%) |
| Row right | 45.37cm / 0.899 / 1.448 | 47.8 (+5.4%), 0.94 (+4.6%), 1.45 (0%) | range +5.36%, peak 1.41 (-2.6%) |
| Row left | 43.34cm / 0.8725 / 1.391 | 42.3 (-2.4%), 0.93 (+6.6%), 1.59 (+14.3%) | range -2.39%, peak 1.48 (+6.4%) |

BUGS FIXED (shared rules, `bar-tracking.ts`):
- **A rep starts the last time the bar leaves the bottom** (`lastDepartureFromBottom`, reporting only, concentric
  only). Bench rep 1 reached the chest, the hands were lost 0.33s, and it was back at the chest 0.7s later before the
  press: 0.29 m/s against the OVR's 0.61; now 0.71. The left row's rep 1 sat at the hang 0.55s inside its phase:
  0.49 -> 1.08. "The bottom" is within four travel margins of the phase start, and it moves only when the bar was
  there 0.4s or more (the rest-at-top rule's own numbers), so a rep that drives straight out is untouched.
  `windows.heldAtBottomSeconds` records it (schema declared). Corpus, every changed take against its sensor: row 10-30
  set 1 -16% -> +9%, bench 11-10 set 3 -30% -> -15%, RDL 12-14 -31% -> -27%, today's bench -15% -> -2%; bench 10-30
  set 1 +22% -> +24%, row 10-30 set 3 +11% -> +12%, bench 12-04 (5 of 8 reps found) -8% -> +14%. The lowering is not
  touched (it was, in the first draft; nothing measures it against a sensor).
- **A last phase that starts somewhere else is not a rep** (`trimDisplacedTrailingPhases`, `DISPLACED_START_RATIO`
  1.5). The press counted the dumbbells' set-down after the set as rep 8 (36cm at 0.43) and missed the first press,
  glued to the set-up. When a take ends in a phase starting 1.5+ median rep distances from where the set's reps
  start, the set without it (and with the lead-in rescued) is taken when it is more alike, not "clearly" more alike.
  The 10-02 bench whose wrists were lost has trailing reps 1.02 away that ARE reps: at a 1.0 line it lost them
  (mean 0.71 -> 0.59 against 0.76), which is why the line is 1.5.
- A scratch test (`zz-plate-scratch.test.ts`) had been committed in round thirty-nine; removed.

STEPS (RULE #7), each in its own record:
- Bench: `biacromialToleranceFraction` 0.18 (shared 0.2). Today -8.92% -> -8.67%; 13 bench sets 6.39% -> 6.36%.
  Swept and costlier: depth 0.12 (6.69%), the 3D bone 0.32 (6.46%).
- Press: `maxPeakToMeanRatio` 1.55 -> 1.58 (every rep was capped). Today 1.32 -> 1.34, 12-11 -6.8% -> about -5%.
  No ruler step moves today's -6.36% without costing the other fifteen sets (all swept, in the evidence).
- Row: its own `maxPeakToMeanRatio` 1.6, the sensor's own peak over mean (1.61 right, 1.59 left).

BENCH PLATE, FIXED THE SAME DAY (after Scott: "leave nothing open"): the plate read the scale low on four of the five
bench takes since 12-01 (0.86, 0.90, 0.86, 0.90 of what the sensor needs) because the near plate sits nearer the phone
than the hands. New per-lift field `plateScaleBias` (1 everywhere), the bench's 1.05: today -8.67% -> -6.30%, the 13 bench
sets 6.36% -> 6.22%. 1.10 and up flip the 11-24 take from +0.2% to +26%; depth 0.12-0.15 with it costs the average. The
bench's learned LiDAR version still lowers its five LiDAR takes (3.20% against 4.45% without), though the 12-11 take alone
now reads +1.77% with it and +0.61% without.

WHAT IS LEFT, EACH WITH WHY IT HAS NO FIX IN THIS BUILD:
- NO FIX: row scale scatter. Tried: every ruler on each side, LiDAR at the feet, the 3D-pose wrist depth (1.60m right,
  0.80m left: not believable), the 3D-pose hand-to-feet ratio (round thirty-one: wrong for the row), the LiDAR scene
  snapshot (taken once at Record, before the athlete is set). Measured: across the four row takes on the working-hand step
  (12-11 right -0.77%, left -2.96%; 12-15 right +5.36%, left -2.39%) the bias is -0.2% and the scatter about 4%, and nothing
  on record predicts it, so no setting can move it. Needs: LiDAR depth sampled at the working wrist DURING the take (the
  phone captures none today); a native change that has to be proven on the phone.
- NO FIX: bench take-to-take scatter (-18% to +19% across 13 sets, today -6.3%). Tried: plate bias 1.0-1.15, depth
  0.11-0.15, shoulder 0.16-0.2, the 3D bone 0.29-0.35: each further push on today costs the others more.
- The press's first press is counted and left out of the set's numbers, as built for a lead-in rep (its window still holds
  part of the 0.8s set-up hold: 0.67 against the OVR rep's 0.80). Same for the row right's rep 1 (0.80 against 0.98). The
  set numbers do not use either.

NO WARNINGS (Scott, same day): the "Where to film from / Keep in frame" card on the bar camera is gone; see CLAUDE.md
Rule #1.


**2026-12-14, ROUND THIRTY-NINE (the second round of the day): SET 2 OF BACK SQUAT 135x5, RDL 135x8, BOX JUMP x5, AT 0.5x,
ON BUILD 951 -- THE FIRST TAKES WITH ROUND THIRTY-EIGHT ON THE PHONE.** Fixture `ovr-2026-12-14-set-2-export.json`,
test `round-thirty-nine.test.ts`, ledger rows `2026-12-14-back-squat-set-2` and `2026-12-14-romanian-deadlift-set-2`.
OVR rules (Scott): box jump reps 2-6 only; the RDL is "Deadlift" on the OVR.

| take | OVR range / mean / peak | phone as filmed | after this round (ledger, live) |
|---|---|---|---|
| Back Squat | 75.54cm / 0.74 / 1.082 | 72.0cm (-4.7%), 0.74 (0.0%), 1.07 (-1.1%) | range -3.60% |
| RDL | 56.52cm / 0.83 / 1.42 | 44.2cm (-21.8%), 0.67, 1.13 | range -10.69% (plate rule, below) |
| Box Jump (reps 2-6) | 67.0cm / 1.40 / 2.776 | rise 71.4 (+6.5%), mean 1.54 (+10.1%), peak 2.95 (+6.3%) | blend -0.05% (step below) |

WHAT ROUND THIRTY-EIGHT DID ON THE PHONE: the squat's fitted-slope speed HELD (rep peaks within 0.11 of the OVR, no
cap). The RDL's arm-length check ACTED (40 wrists refused, both arms then read equal, 0.98) and the range still read
44.2cm. **Round thirty-eight's RDL result (+0.3%) was a simulation and the phone did not reproduce it.** Its set-1
ledger row still records the simulated 51.9cm; the phone saved 44.2cm on both sets.

WHY THE RDL IS SHORT (Scott: "What is overwatch doing?"). It is the SCALE, not the hands: where the plate rode, the
plate and the hands travelled the same distance. On both sets the phone's own traces need a scale of about 5.75
(5.80, 5.71). The plate, the one ruler of known size, read 5.21 and 6.19 (average 5.70). LiDAR raw read 5.32 and
5.05 (8-12% low), and its learned version (`lidar-romanian-deadlift-v1`, +7.6%) moved it further down. The 3D
skeleton read 4.4-4.6 and the athlete's stored skeleton 3.9-4.5. Overwatch takes the group that AGREES; the stored
skeleton, the 3D skeleton and LiDAR (whose hand distance is the floor distance times a 3D-pose depth ratio) agree
because they share one source, so the plate was outvoted on set 2 and outweighed on set 1.

WHAT WORKS NOW (do not undo):
- **The stored skeleton votes as a grain of salt until it earns its place** (Scott: "trust them as a grain of salt
  until confidence is 90% or higher but take it into account"). `LIFTS_WHERE_THE_SKELETON_VOTES` (empty) and
  `SKELETON_UNEARNED_UNCERTAINTY` 0.3 in `shared/athlete-body-model.ts`; off the list it votes at no tighter than 0.3,
  and where the lift's own bones have earned their vote (`LIFTS_WHERE_THE_BODY_MODEL_VOTES`) they vote instead of it.
  It still reads, records and learns on every take. RDL set 2 -21.65% -> -16.81%, squat set 1 -2.61 -> -1.52, the
  one-arm row left -2.96 -> +0.34, press -8.55 -> -7.72. The ledger replay does the same (`ledger-replay.ts`).
- One step per lift (RULE #7): squat `depthRulerUncertainty` 0.22 -> 0.21 (set 2 -3.62 -> -3.60; 22 sets 3.11% ->
  3.18%, the cost); RDL `biacromialToleranceFraction` 0.17 -> 0.16 (set 2 -16.88 -> -16.81; 20 sets 7.07% -> 7.04%);
  box jump `body3DCorrectedUncertainty` 0.19 -> 0.20 (both 12-14 blends down 0.04-0.05%, 12-07 -0.09%).
- MediaPipe's first learned versions (`ss-box-jump-v1`, `ss-romanian-deadlift-v1`), adopted by teach-the-cameras.
- **An earned plate is not outvoted** (Scott: "Build plate rule"; `client/src/lib/plate-earns-its-vote.ts`). A plate
  that RODE WITH THE HANDS (15+ frames, offset steady to 0.25 grips, measured in pixels before the scale vote) and
  whose box is a BELIEVABLE SIZE (0.67-1.5 of what the other rulers expect) joins the agreeing group at its own
  uncertainty; it is never the only voter. Confidence was NOT used: 0.86 was both the 12-07 plate at +39% and the
  12-14 set 1 plate at +5%. Measured and recorded on every bar lift (`calibration.plateEarnedVote`), acts only where
  `earnedPlateJoins` is 1: the RDL. RDL set 2 -16.81% -> -10.69%; no other row moves; 20 RDL sets 7.04% -> 6.74%.
  It rests on the two 12-14 RDLs. The phone's early riding measure and the in-loop one can differ (the 12-11 bench:
  0.08 from its stored trace, 0.40 in the loop), which is why it is switched on per lift. Both are in the export:
  read `plateEarnedVote.ridingSpreadGrips` beside `trace.equipmentOffsetSpreadGrips` on the next RDL.

KNOWN NOT TO WORK (do not retry):
- **LiDAR's direct scene depth as the distance** (`sceneDistanceM`): it reads the wall behind the athlete on most
  takes (+17% to +122% on squats, RDLs and rows). The floor-based reading is better on every bar lift but the press.
- **Weighting rulers by their per-lift record (learned ruler trust)**: still worse held out on every lift (RDL 7.12%
  vs 7.04%). The reason is measured: LiDAR on the RDL reads 8-12% LOW on 12-14 and 22% HIGH on 12-07, so no fixed
  trust weight is right for both.
- **Removing the RDL's learned LiDAR version**: set 2 -16.8 -> -15.2 but the 12-07 take 8.4% -> 28.5% (20 sets
  7.04% -> 8.01%).
- **Moving the box jump's height ruler** (it has flipped four times).

OPEN, WITH WHAT WAS TRIED AND WHAT THE NEXT TAKE MUST RECORD:
- **RDL -10.7% after the plate rule.** What is left is LiDAR: about 10% low on both 12-14 sets and 22% high on 12-07
  (its hand distance comes through the 3D pose). Tried: every RDL ruler step, removing the LiDAR version, LiDAR's
  scene depth (all above). Next take records: `calibration.plateEarnedVote` (did the plate earn and join on the phone),
  `lidarFloor.poseDepthRatioToFeet` beside `distanceM`, and the facing.
- **Round thirty-eight's simulated set-1 RDL row** (reportedRomCm 51.9) is what LiDAR v1 and the RDL's learned ruler
  trust were partly learned on. Left as written this round, flagged here; re-learn when the next RDL row is in.
- **Box jump mean +10% beyond the scale** on jump 2 (rise 0.42s against the OVR's ~0.47s): one hip sample early;
  the stored hip record is every other frame, so it cannot be replayed. The next take's `riseToApexSeconds` decide.
- **The stored skeleton's bones are short** (torso 0.48m against the 3D skeleton's 0.54m): taught on takes whose
  scale was low. It is a learning model and is not tuned (CLAUDE.md); it re-learns as better-scaled takes teach it.


**2026-12-14, ROUND THIRTY-EIGHT: BACK SQUAT 135x5, ROMANIAN DEADLIFT 135x8, BOX JUMP x5, ALL AT 0.5x, ON BUILD 947.**
Fixture `ovr-2026-12-14-export.json`, test `round-thirty-eight.test.ts`, ledger rows `2026-12-14-back-squat` and
`2026-12-14-romanian-deadlift`. These are the first takes on 947: MediaPipe found a body on all three (451-516
samples; it found nobody on three of four takes on 12-11), and the takes carry `secondSkeleton.reads`.

OVR rules this round (Scott): the box jump is "Jump Squat" on the OVR and its rep 1 is a set-up jump (reps 2-6 are
the set). The RDL is "Deadlift" on the OVR.

| take | OVR range / mean / peak | phone as filmed | after this round |
|---|---|---|---|
| Back Squat | 74.78cm / 0.73 / 1.07 | 72.3cm (-3.3%), 0.73 (0.0%), 1.25 (+17%) | peak 1.11 (+3.7%) replayed, no cap; range -2.61% (ledger) |
| RDL | 51.72cm / 0.70 / 1.20 | 44.2cm (-14.5%), 0.49 (-30%), 0.89 (-26%) | 51.9cm (+0.3%), 0.70 (0.0%), 1.16 (-3.3%) SIMULATED |
| Box Jump (reps 2-6) | 70.8cm rise / 1.418 / 2.776 | best 70.7cm, mean 1.61 (+13.6%), hip peak 2.84 (+2.3%) | mean about 1.46 (+3%), from the stored hip record |

WHY THE RDL READ LOW (Scott asked: "why didn't overwatch catch this"). The bar point on a two-handed lift is the
middle of the two wrists. At the bottom of the pulls the right wrist was seen at 0.14-0.3 and read 15-20cm up the
arm: its shoulder-to-wrist length was 42-50cm while the left arm, seen at 0.8-0.9, kept 62-68cm. Nothing compared
the two arms. The plate was tracked on 658 of 711 frames and travelled the full 53cm, but a plate only filled frames
with no hands or faint hands, so it was never asked. Overwatch had no check of the hands against the arms or
against the plate. It has both now.

WHAT WORKS NOW (do not undo):
- **An arm does not change length** (`client/src/lib/arm-length-watch.ts`). Both hands on one bar: the ratio of the
  right arm's length to the left's is steady, and the take learns its own. A frame whose ratio is off by more than
  the lift's line has one misread wrist (the one whose own arm changed); that wrist is dropped for the frame and the
  other hand is carried to the middle of the bar. A refused frame never joins the history.
- **A riding plate settles a dispute with the hands** (`PlateRiding`, `chooseBarPoint`'s `dispute`). The plate must
  have earned its offset, be continuous (a hop to a plate on the rack ends it), have agreed with the hands 3 frames
  in a row and then travelled a quarter grip with them. Then, when strongly seen hands sit further from it than the
  lift's line, the plate places the bar, for at most 1s per dispute.
- **Both are per-lift numbers** (`maxArmLengthMismatch`, `plateOverHandsDisputeGrips`): the RDL acts at 0.15 and
  0.08; every other bar lift has 0, which means the check runs and is COUNTED in `trace.handChecks` and changes
  nothing. Turn a lift on only from its own take's counts. Not on a one-arm lift or a bar-on-back lift.
- **A creep into a hold is not part of the pull** (`creepStartBeforeRest`, shared): a rep whose end a hold already
  cut is reported to where a tail slower than 20% of its peak, 0.4s or longer, began. It moves only held last reps:
  today's RDL rep 8 (1.58s at 0.32 -> 0.76s at 0.73; OVR 0.78s at 0.62), the 12-07 RDL's, and the 11-23 set 4 and
  11-30 set 4 squats' fifth reps.
- **A jump's apex needs two samples in a row under it** (`APEX_DESCENT_SAMPLES`, shared). One misread hip sample
  ended the search on jumps 5 and 6 (rises 0.32s and 0.43s against about 0.50s).
- **The squat reads its speed as a fitted slope** (`speedLineFit` 1, `slopeSpeeds` in bar-tracking.ts). WHY THE PEAK
  WAS HIGH: the reported speed differenced a moving average of positions; live frames arrive 25-50ms apart (33ms on
  a file read), the average leans to the side with more samples, and the difference swings. Position noise is the
  same 0.6-1.0cm on live and file reads. The slope of a line fitted through the window's positions against their own
  times reads today's reps 1.15/1.14/1.24/0.95/1.05 against the OVR's 1.14/1.13/1.17/0.92/1.02, with no cap, and
  every file-read squat within 0.02 of before. Per lift: the bench's stored peaks rise 0.05-0.10 under it (its fault
  is its trace) and the rows move both ways, so each is turned on from its own take.
- **RDL scale**: its first learned LiDAR version (`lidar-romanian-deadlift-v1`, bias 0.0759) and the learned ruler
  trust the camera memory adopted for it (3D pose 0.09, shoulder floor 0.17, depth 0.3). 19 rows: 7.89% -> 6.53%.

KNOWN NOT TO WORK (do not retry):
- **Any `driveOnsetFraction` above 0 on the RDL**: 0.05 raises every RDL mean on record by 10-37%.
- **The plate alone at the earned offset, with no arm check**: fixes reps 1 and 7 only; reps 2-6 stay 43-47cm,
  because the lock was on a rack plate for a third of the take.
- **The arm check at a 0.10 line**: fires on 258 of 335 frames (the arms' ratio wanders 8% in a normal pull).
- **Cutting a creep with a 10% line**: the creep has bursts to 18% and the walk-back stops inside it.
- **A peak cap on the squat (1.6)**: tried first this round; it trims the number (+7.5%) and leaves the cause. Removed.
- **Moving the box jump's height ruler again on one take**: it has gone 0.055, 0.05, 0.055, 0.05 over four rounds.

OPEN, WITH WHAT WAS TRIED AND WHAT THE NEXT TAKE MUST RECORD:
- **The two hand checks have not run on a phone.** The RDL result is a simulation from the stored wrists (every
  other frame) and plate centres. Read `trace.handChecks` and `barPointFromEquipmentOverDisputedHands` on the next
  RDL: expect the right wrist refused on roughly 50-60 frames and the range within 3% of the OVR.
- **Bench, press and rows are counted only.** The same simulation on the 12-11 bench was not usable (the stored
  record has one shoulder height, and a lying athlete's arms do not hang), so the bench was not turned on. Its
  next take's `handChecks` counts decide.
- **Squat peak +3.7%, rep 3 +6%.** What is left is the 0.6-1.0cm of position noise at 0.5x; a wider window lowers it
  (165ms: 1.09) but was not taken on one take. Read the next live squat's rep peaks at 130 before moving it.
- **Box jump rise scatters**: 81cm on jumps 2-3, 73-74cm on 4-6, OVR 69-72 on all five. Hip landmark noise of about
  3cm at each end. No number reaches it. The apex fix cannot be replayed (the stored hip record is every other
  frame and rises smoothly); the next take's `riseToApexSeconds` should all sit near 0.5.
- **The replay of today's RDL fixture counts a phantom first rep** (25.9cm at 1.75 m/s) that the phone did not; the
  phone's eight are the eight pulls. Replay only.
- **The plate lock hopped to a rack plate** for about a third of the RDL (the box sat still at one height while the
  hands moved). The riding rule ignores it; the hop itself is a detector lock problem and is not fixed.


**2026-12-11, ROUND THIRTY-SEVEN: BENCH 135x8, DUMBBELL PRESS 30lb, SINGLE-ARM ROW 70lb RIGHT THEN LEFT, ALL AT 0.5x.**
Fixture `ovr-2026-12-11-export.json`, test `round-thirty-seven.test.ts`, four ledger rows `2026-12-11-*`. The build
on the phone was not read off the run list (931 or later).
SHIPPED AS BUILD 947 (`a94d7c1`, 2026-12-11; 945 was its pre-flight). Film the next round on 947 or newer.

OVR rules this round (Scott): the press skips its first 3 reps (reps 4-11 are the set). The row is logged on the OVR
as Pendlay Row, 18 reps; the two reps near 0.5 m/s (rep 1 and rep 10) are set-ups; right is reps 2-9, left 11-18;
right is filmed first.

| take | OVR range / mean / peak | phone as filmed | after this round (replayed) |
|---|---|---|---|
| Row right | 45.70cm / 0.9275 / 1.445 | 2 reps of 272.7cm | 8 of 8, 45.3cm (-0.8%), 0.96 (+3%), 1.42 (-2%) |
| Row left | 41.53cm / 0.8375 / 1.3275 | 45.4cm (+9.3%), 0.94, 1.70 | 40.3cm (-3.0%), 0.83 (-1%), 1.51 (+13%) |
| Press | 53.57cm / 0.9025 / 1.4275 | 48.7cm (-9.1%), 0.86, 1.34 | range -8.55% (ledger), velocities as filmed |
| Bench | 37.59cm / 0.69 / 0.99 | 36.9cm (-1.8%), 0.84 (+22%), 1.29 (+30%) | range -0.68% (ledger), mean +22% (open), peak 1.16 (+17%) |

WHY THE RIGHT ROW BROKE AND THE LEFT DID NOT. From 3.7s to 6.2s, before the first pull, the working wrist (seen at
about 0.3 confidence) read 4.4m away along the lift and came back. The excursion repair only fixed excursions
shorter than 1.5s; this one lasted 2.4s, so it stayed, became one 538cm "rep", and the eight real pulls fell under
the size gate. The left had no such jump. Where the wrist landmark went is not known: this take was saved as
`scale_suspect`, and that save path did not send the skeleton frames up (bug, fixed below).

WHAT WORKS NOW (do not undo):
- `repairExcursionsThatComeBack` (bar-tracking.ts): a jump of at least the athlete's height that comes back is
  repaired however long it lasts; under a body length the 1.5s limit stands. A jump is measured over its whole run
  of fast steps (a stored trace shows a one-frame jump as a 3-step ramp). No other stored take moved.
- The scale is taken at the working hand on a bent-over one-arm lift (`workingHandDepth`, recorded since 12-08,
  `applied: true` now; `scaleAtBody` is what the bones and the skeleton are still taught with). Both row takes read
  the working arm as the near one (ratio 0.887): right +11.8% -> -0.8%, left +9.3% -> -3.0%. Ledger field
  `workingHandScaleRatio`. Only fires where the facing is clear and LiDAR gave a distance.
- When the rep count was met, the lead-in is still tried and taken if its reps are clearly more alike
  (`LEAD_IN_MORE_ALIKE` 0.6 of the other set's spread). The right row's eight were pulls 2-8 plus the stand-up
  after the set (74.7cm over 0.84s); it now reads pull 1 cut from the pickup and pulls 2-8, which line up with the
  OVR rep for rep within 6%. No other stored take changed its count.
- A `scale_suspect` or scale-free take now sends its skeleton frames up (it sent none).
- Bench: its own peak cap `maxPeakToMeanRatio` 1.45 (the sensor's own peak over mean: 1.435 today, 1.41 on 10-30).
  12-11 peak 1.28 -> 1.16, 10-30 set 1 1.32 -> 1.18 (sensor 1.15), 10-30 set 3 1.51 -> 1.38 (sensor 1.14).
- Bench: first learned LiDAR version `lidar-bench-press-v1` (bias -0.226, floor 0.183; 4 takes; 5.22% -> 3.65% held
  out). Bench rows -7.75 / -10.56 / -1.84 -> -4.42 / -7.91 / -0.68. Bench standing 7.22% -> 6.17% over 12 sets.
- Press: `body3DCorrectedUncertainty` 0.06 -> 0.07. Today -9.09 -> -8.55, 12-08 +9.63 -> +8.92. COST: the 15 press
  sets average 8.56% -> 8.74% (older takes read high and move up 0.2-0.9). 0.08 and 0.1 are worse on average
  (8.96%, 9.62%): do not take them without new takes that read low.
- MediaPipe: when the several-people model sees nobody, the one-person model is asked on the same frame; every
  take records why reads found nobody (`recording.secondSkeleton.reads`: seek failed / no pose / not plausible /
  one-person asked and found / slowest read); the search no longer waits on one slow read past its deadline.

KNOWN NOT TO WORK (measured this round; do not retry without new evidence):
- Bench: letting the plate place the bar where the plate moves with the hands. Mean 0.83 -> 0.95, peak 1.52. The
  plate's path does not predict the hands on this take (least-squares slope -0.12, residual 8cm).
- Bench mean: `driveOnsetFraction` 0, `travelOnsetMarginM` 0.001 to 0.03, `velocitySmoothingMs` 200 to 300. None
  moves the mean (0.83 at every value).
- Press: loosening the 3D ruler past 0.07 (see cost above).
- Row LiDAR: a learned version for readings at the feet. Four takes, held (does not bring them closer held out).

OPEN, WITH WHAT WAS TRIED AND WHAT THE NEXT TAKE MUST RECORD:
- Bench mean +22%. The wrists sit still at the chest for 0.1-0.3s and then rise in 0.33-0.47s; the sensor's press
  takes 0.48-0.54s. The slow start of each press is missing from the trace, and the grinding last rep (sensor 1.05s
  at 0.40) reads 0.61s at 0.70. Tried: everything in the list above. MediaPipe is the system meant to fill the
  chest; it followed another person (2.1 torso lengths off Apple, 3 people in view) and filled nothing. Next bench:
  read `secondSkeleton.reads` and `agreement`, and `lifterChosenAmongSeveral` (0 today with 3 people in view).
- MediaPipe found a body on 0 of 344 / 301 / 450 reads on the row and press takes (about 6ms a read). On 12-08, one
  build earlier, it found the lifter on the same lifts. Cause not known from the record. The fallback and the
  counters above are what the next take records to settle it.
- Row left: the last pull runs into the stand-up (70cm over 0.77s) and is one rep. The set's range and mean do not
  change with or without it (45.4cm either way); its own rep row is wrong. The rest-at-top rule does not cut it
  because the hand never rests between the pull and the stand-up. Next: a trailing version of the lead-in rule,
  tested on this fixture and the right side's.
- Press: Forge's first rep is cut from the clean (lead-in) and left out of the set's numbers, as built, so the set
  is 7 measured presses against the sensor's 8.
- Bench with NO logged rep count replays as 1 rep of 75.6cm. Not what happened on the phone (the count was logged);
  seen in replay only. Not fixed.

NO WAIT BETWEEN TAKES (Scott: "I should be able to go from drill to drill to drill and film without it making me
wait"). What he hit: the camera already closes at Stop and the read runs behind it, but opening the camera again
drew "Analyzing recording, N frames processed" over it with Start Set hidden until the last take's read finished.
Today's waits, off the export: right row 14.5s (file read), press 37s, bench 20s plus 45s of MediaPipe's search.
- BUILT: `client/src/lib/take-read-queue.ts` + `use-av-body-tracking.ts`. File reads run one at a time in the
  order takes were stopped. A recording made while any take is waiting for or in its read is NOT analysed live
  (a live run resets the detectors the read is using); it is read from its file when its turn comes. Each take's
  live frames, length and cancel flag are its own. The double-tap guard covers the Stop only (it used to be held
  through the read, so a second take stopped during the first's read would have come back with nothing).
- BUILT: in the five dialogs that close at Stop (bar, jump, kettlebell, med ball, swing) the full-screen
  "Analyzing" cover is a small note ("Your last take is still being read. You can film the next one now.") and
  Start Set stays. Closing the bar camera no longer cancels a read in progress.
- NOT BUILT: sprint, mechanics and sled. Their dialog stays open after Stop to show the result for review, so the
  wait there is part of that screen; the queue underneath is the same. No native (Swift) change was made.
- NOT RUN ON A PHONE. The queue is tested by running it (`take-read-queue.test.ts`, three mutations caught); the
  hook and the dialogs are checked by reading the source only. A take filmed during another's read always goes the
  file path, so it takes longer to finish than a live one; `recording.analysisPath` and the debug console line
  "recording while N earlier take(s) are still being read" say when that happened.

**2026-12-11, NO FILMING: EVERY TRACKER READS ITS OWN RECORD AND HANDS OVERWATCH ITS OWN SETTINGS. HELD ON THE DEVELOPMENT BRANCH.**
Scott: "Make every camera system work on every lift, also make sure they are separate but equal ... changing something
on a 40 yard dash doesn't accidentally change something on a 60 yard dash. A barbell bench calibration doesn't change
an incline calibration."
- **Separate:** all fifteen tracker dialogs call `cameraTunablesFor(name, bucket, tracker)`; `NOT_PLUMBED_YET` is empty.
  New registry fields: `maxPlausibleSprintSpeedYps` (15, the sprint's and the sled's gate, in yards per second) and
  `browserFrameSpeedGateMps` (4, the browser bar tracker's gate, copied at its own value, not unified with the phone's 3).
  The mechanics wrist ceiling is threaded through `analyzeMechanics`. The sled dialogs take `exerciseName`.
  Every fitted or learned number is looked up by exact name: `FITTED_OVERRIDES`, LiDAR versions, overwatch versions,
  second-skeleton versions. `shared/every-lift-and-drill-is-separate-but-equal.test.ts` drives each with a made-up
  entry for one name and checks the neighbour (40 vs 60 yard, bench vs incline); two mutations caught.
- **Equal, native trackers:** all eight send overwatch's settings at Record and at Stop (`client/src/lib/take-record.ts`;
  only the bar did before) and write `calibration.liftRecord` and `calibration.overwatch` to the export. The values
  equal the phone's defaults today, so no take changes from this.
- **Mechanics, the one place numbers move:** it now runs the same ruler blend as the other trackers (height, 3D bone,
  shoulder, LiDAR through `reconcileScaleEstimates`) where it used LiDAR alone, else height alone. Wrist speed, stride
  length and release height change on takes where a second ruler exists. None has been held against a sensor either
  way. It also asks the object detector for the drill's ball where the model knows it (`shared/drill-object-class.ts`:
  Hitting, Pitching, Fielding, Catching -> baseball; Full Swing -> golf ball; Groundstrokes, Serve -> tennis ball).
  The detection is a witness and a record only; no mechanics number reads it.
- **Not done, and why:** (1) sprint, sled and a flat jump still have no object: the model has no cone, sled or box
  class, so that needs labelled photos and a retrain. (2) Sprint and sled compute no scale, so LiDAR is still recorded
  only. (3) The athlete's skeleton is still read and taught by the bar tracker only. (4) The browser bar tracker reads
  its own frame gate but its rep measurement still runs on the shared record, not the lift's phone-fitted numbers.
  (5) Nothing learns on a drill until it is filmed beside a sensor.
- **Not run on a phone.** The mechanics object detection adds per-frame work on a path that films fast throws; read
  `recording.liveDropRate` and `objectLock` on the first mechanics take.

**ROUND THIRTY-SIX, 2026-12-08, BUILD 929 (the first takes on it). FIVE CAUSES FOUND, FIVE RULES, ONE THING STILL NOT KNOWN.**
- **OVR rules (Scott):** row is 18 reps on the OVR, the two near 0.4 m/s are set-ups: right arm reps 2-9, left arm
  reps 11-18 (right first, then left). Press is 13 reps on the OVR: skip the first 3 and the last, the nine between are
  the set (he did 9 and logged 8, so Forge kept 8).

| Take | OVR (range, mean, peak) | Forge as filmed | What was wrong |
|---|---|---|---|
| Bench 135x8, set 2 | 36.58cm, 0.73, 1.06 | 32.7 (-10.6%), 0.90 (+23%), 1.27 (+20%), 8 of 8 | the wrists at the chest again; the plate did not place the bar |
| Dumbbell press 30lb, set 2 | 53.37cm, 0.962, 1.428 (reps 4-12) | 59.1 (+10.7%), 1.10 (+14%), 1.70 (+19%), 8 of 8 logged | the 3D bone (+12.8%) outweighed LiDAR (+0.5%) |
| Row right 70lb, set 4 | 48.99cm, 0.97, 1.535 | 94.4 (+93%), 2.06, 2.73, **7 of 8** | scale 1.9x too big; pull 1 deleted |
| Row left 70lb, set 3 | 46.83cm, 0.915, 1.471 | 51.9 (+10.8%), 1.21, 1.93, 8 of 8 | scale 1.6x too big AND a quarter of the travel lost; they cancelled |

- **WORKS, PROVEN ON THE PHONE: the object lock.** 929's new Vision handler per lock: the lock held 378 of 379 frames
  (row right), 363 of 408 (row left), 611 of 830 (press), 733 of 1002 (bench), with `breaksTrackerError: 0` and
  `firstTrackerError: null` on all four. It held 0 frames on almost every take before. The bench plate was boxed at
  0.98 of its size (`plateBoxToExpectedRatio`).
- **Row cause 1, FIXED: LiDAR's learned row version was applied to the wrong kind of reading.** The version (x1.72)
  was learned from readings carried to the hand by the 3D pose, which read 32-50% low. On both takes the pose gave no
  carry (four people in view on the right; `depthRatioToFeet: null` on both), the reading stayed at the feet, the
  version was applied anyway, and the scale shipped 1.6-1.9x too big. A version now carries `readAt` (`feet`,
  `over_the_feet`, `pose_depth`) and applies only to a reading of that kind (`shared/lidar-learning.ts`,
  `lidarReadAtOf`). The learner groups by kind; the row is back to "recording" with 2 takes read at the feet.
- **Row cause 2, FIXED: the hand point was an average of two different places.** `fuseSide` averaged the wrist with
  the motion tracker's point (AvImplementTracker), which sat a median 85-130 pixels away, weighted by confidences that
  change every frame. On every row take with that point the stored trace moved **0.76-0.85 of the working wrist's own
  travel**; on the one take without it (today's right, 1 motion frame of 289) it moved 1.04. That missing quarter is
  why every ruler read about 25% low on the row since November with no cause found: the rulers were judged against a
  travel that was a quarter short. On a one-arm lift the wrist now places the point and the motion point only fills a
  frame the wrist missed, through its learned offset (`client/src/lib/working-hand-point.ts`;
  `trace.barPointFromImplementOffset`, `implementOffsetFrames`, `implementOffsetSpread`). Two-handed lifts are untouched:
  a squat's trace moves 0.97-1.02 of its wrists; the press 0.86-0.93 and the bench 0.69-0.90 are recorded, not changed
  (the press's averaged trace reads the sensor better than its raw wrists; the bench's wrists are the bad witness).
- **Row cause 3, FIXED: LiDAR carried to the hand by the 3D pose.** Five row takes (12-01 x3, 12-04 x2) read 6-47%
  low that way against the wrist's own travel; read at the feet the same five sit +1%, +6%, +9%, +9%, +17%, and today's
  two -5% and +27%. A bent-over one-arm lift is read at the feet (`measureAt` in the bar dialog). The working-hand
  distance record from 929 (`calibration.workingHandDepth`) had the direction right on both takes (both arms near the
  phone) and is still not applied: its 0.85-0.87 ratio would move those seven to a mean of -6% from +9%, no better.
- **Row cause 4, FIXED: pull 1 on the right.** Pickup, a 1.5s hold a hand's width above the hang, then pull 1: one
  upward phase 1.45x the median (under the 1.6 the lead-in trim looks for) lasting 2.1s against 0.45s, deleted as
  overlong. `trimOversizedLeadIn` now reads time as well as distance; the take replays 8 of 8. The same rule recovered a
  logged rep on three older takes: the 10-02 push press set 2 (9 -> 10), the 10-30 press set 2 and Pendlay row set 2
  (7 -> 8). They left `KNOWN_UNDERCOUNTS`.
- **THE 23 ROW ROWS BEFORE TODAY WERE MEASURED ON THE AVERAGED POINT.** Their `sensorScaleX1000` is what a short trace
  needed, about a quarter more than a wrist-placed trace needs. Do not fit a row ruler against them, and do not read the
  row's standing (13.3% over 25 sets) as the pipeline's. The next row take is the first on all four rules; expect its
  travel in pixels to be about a quarter larger than these.
- **Press, FIXED BY A STEP:** `body3DCorrectedUncertainty` 0.045 -> 0.06 (today +10.74% -> +9.63%; the four takes LiDAR
  led average 6.17% -> 5.68%; the ten from before LiDAR each cost 0.3-1.2 points; all fourteen 8.26% -> 8.52%). 0.08 is
  the next step. The first take a learned LiDAR version was applied on, and it was right to within 0.5%.
- **MediaPipe, FIXED: it followed somebody else.** On the bench (three people in view) its single-person read was
  another person on 399 of 501 samples; all were skipped and nothing was filled (left wrist's longest unseen stretch
  3.03s before and after). The second skeleton now reads up to three people (`getSeveralPosesLandmarker`) and takes the
  one standing where Apple has the lifter (`recording.secondSkeleton.lifterChosenAmongSeveral`). Not run on a phone.
  Its read took 280s on that take because Apple's own file read took 275s (`timing.appleReadyAfterMs`).
- **Bench: ONE STEP, AND THE TRACE IS NOT FIXED.** `depthRulerUncertainty` 0.1 -> 0.11 (today -10.61% -> -10.56%, the
  eleven bench sets 7.41% -> 7.22%). The fault is the trace: 202 wrist frames under the visibility floor, 98 points
  redrawn by the spike repair, four of eight presses read 0.23-0.30s long against the sensor's 0.5s (the other four
  read 0.47-0.53s; three of those four means are within 3% of the OVR's rep for rep and one is 19% low). **What was tried:** 929's rule that an earned plate
  places the bar over weak wrists. **What the take measured:** the plate never earned it. Its offset from the hands
  wandered 0.898 grips (about 145 pixels, more than the 82-pixel press) over 408 frames where both were seen, with the
  lock held on 733 frames at 0.82 confidence and the box the right size. So either wrists ABOVE the visibility floor
  are wrong as well (the body trace shows a wrist at 0.44 visibility 119 pixels above its pair at 18.4s), or the lock sat on more
  than one object (22 new detections, 19 breaks at the wrist gate). **The export could not say which: it held no plate
  position.** Every trace point now carries the plate's own centre along the lift (`py`), earned or not. **The next
  bench take decides it:** if `py` is smooth through the presses, the plate replaces the wrists there by its own
  movement; if it jumps, the lock is the fault.


**ROUND THIRTY-FIVE, 2026-12-08: BUILD 927. THE DIAGNOSTICS OF ALL FOUR TAKES WERE LOST TO A BUG IN 927.**
- **Bug 1, the record:** `calibration.bodyModelStored` (new in 927) walked every key of the stored lift and wrote
  `history` as a bone with no length. The server's check failed on it and replaced each take's WHOLE diagnostics with
  `diagnostics_unreadable`. Numbers, clips and hand traces saved; rulers, LiDAR, skeleton and MediaPipe records did
  not, and the skeleton was taught nothing. Same key that crashed build 883. Fixed in two places: `storedBonesForLift`
  (`shared/athlete-body-model.ts`, bones only; `server/the-stored-bones-record-is-bones-only.test.ts` runs it on a
  model the server built), and `mendDiagnostics` (`shared/schema.ts`): the server cuts out the field that failed, keeps
  the rest and lists what it cut in `validationIssues`. The server half ships on Render, so build 927 keeps its record
  from that deploy on, with `bodyModelStored.history` cut.
- **Bug 2, the press:** after the last press the hands read 3-4m away for 15 frames (0.5s) and came back. The spike
  repair only fixes the edges of a jump, so the excursion became one 450cm "rep" at 2.59 m/s and the eight presses
  fell under the relative amplitude gate. Shared rule `repairExcursionsThatComeBack` (`bar-tracking.ts`): the trace
  jumps further than three quarters of the athlete's height at more than twice the tracker's top speed and returns
  the same way within 1.5s to within a quarter of the jump from where it left; those frames become a straight line.
  Without the size test it took six reps off the 09-29 bench set 7, whose presses are read in one or two frames. Counted in `trace.excursionsRepaired` /
  `excursionFramesRepaired`. No other take in the corpus changes (the full suite's pinned replays hold).
- **OVR rules (Scott):** press skips its first 2 reps. Row was logged on the OVR as Pendlay Row: rep 1 a set-up,
  right arm reps 2-9, the next nine reps were not filmed, 0.73 a set-up, left arm the eight from 0.84.

| Take | OVR (range, mean, peak) | Forge as filmed | Replayed with the fixes |
|---|---|---|---|
| Bench 135x8 | 36.83cm, 0.709, 1.01 | 36.1 (-2.0%), 0.97 (+37%), 1.58 (+56%) | 36.1, 0.76 (+7%) at window 0.01, peak 1.53 |
| Dumbbell press 30x8 | 54.36cm, 0.866, 1.384 | 1 rep, 450cm, 2.59 | 8 of 8, 55.0 (+1.2%), 0.89 (+2.8%), 1.39 (+0.4%) |
| Row right 70x8 | 39.94cm, 0.8125, 1.2775 | 47.5 (+18.9%), 1.00, 1.50 | unchanged |
| Row left 70x8 | 37.97cm, 0.80, 1.249 | 33.3 (-12.3%), 0.73, 1.02 | unchanged |

- **Steps:** Bench `driveOnsetFraction` 0.03 -> 0.01 (evidence in `FITTED_OVERRIDE_EVIDENCE`: nine of ten bench
  traces since 11-06 move toward the sensor's 0.47-0.52s press or hold; 12-01 set 2 moves past it). Press
  `maxPeakToMeanRatio` 1.52 -> 1.55. Row: none. No ledger rows (no candidates).
- **Bench speed, cause found and fixed (same day, after Scott's Rule #2):** from the side the plate hides the hands.
  22-41% of usable bench frames on the three benches before this one were wrists seen at 0.1-0.2 visibility (the
  bench's own floor admits them). They jitter about 15cm, the spike repair draws straight lines through them, and the
  press reads 0.2-0.5s against the sensor's 0.52s. The plate should have carried those frames and never did, for two
  reasons, both fixed:
  1. **The object lock never held.** Every recent take reads "N fresh detections, N low-confidence breaks, held 0"
     (164/164 on the 12-07 RDL, 220/220 squat, 231/231 bench 12-01). `AvCoreMlImplementDetector` kept ONE
     `VNSequenceRequestHandler` for the life of the app and never released a tracker; Vision allows 16 at once, so
     after the first locks of a session every new `VNTrackObjectRequest` threw on its first frame and the catch counted
     it as low confidence. A new handler is made for every lock and at reset. Not provable without a phone:
     `objectLock.breaksTrackerError`, `firstTrackerError` (Vision's own words), `trackersStarted` and
     `meanConfidenceAtBreak` settle it on the next take.
  2. **Weak wrists taught the plate and beat it.** The offset between plate and hands was learned from every hands
     frame, weak ones included, so its spread sat at 0.36 grips against the 0.25 limit (12-04, plate locked 391
     frames, 309 agreeing) and the plate never earned the vote; and it stood in only where there was no hand point.
     `chooseBarPoint` (`equipment-bar-point.ts`): a frame whose every wrist is under the SHARED 0.2 floor teaches
     nothing, and an earned plate places the bar on it (`trace.barPointFromEquipmentOverWeakHands`, source `e`).
  Unproven until a bench is filmed: needs the lock to hold. If `framesLockHeld` is still 0 with
  `breaksTrackerError` 0, the break is Vision's confidence and `meanConfidenceAtBreak` says by how much.
- **Export, so a filled trace names its cause:** every saved trace point drawn by a repair carries `r` ("s" spike
  repair, "x" excursion), with `trace.spikeFramesRepaired`. The per-frame body record in the download
  (`bodyWitnessTrace`, built on the server from stored frames, so it covers takes already filmed) now carries each
  wrist's height and visibility, each shoulder's visibility, and the x of the nose, shoulders and hips.
- **Row, left against right, cause found, recorded, not yet applied:** scored every ruler against the sensor on all
  23 row takes. `body_3d` reads 27-29% low on both arms (sd 8-11), depth 45-59% low, LiDAR 32-51% low, shoulder
  50-60% high (sd 25-36). There is no left/right bias in any ruler (L minus R averages 0), but the gap inside a
  session is either 3-9 points or 15-25. That is the working hand's distance: the rulers measure the body, and the
  hand hangs half a shoulder breadth (0.22m at 75in) nearer the phone or farther; at 2m that is 11% each way, 22
  between arms. `working-hand-depth.ts` reads which arm is near from the picture (facing image-left shows the left
  side) and records `calibration.workingHandDepth` (facing, near side, ratio, scale at the hand, `applied: false`).
  **Why not applied today:** no fixture holds landmark x, so the direction could not be checked against a single
  sensor take, and a wrong sign doubles the error. **What settles it:** download the capture export again (no
  filming): the server now adds nose and hip x to every stored take, 12-08, 12-04 and 12-01 rows included, each with
  an OVR number. If facing predicts the sign on those, the ratio is applied in the next build.
- **Row, every ruler low by about 28%:** measured, cause not found. Tried: per-side split (no bias), LiDAR at the
  working wrist (round 31, still 32-51% low). `body_3d` times a learned 1.39 alone would read the 23 takes about 10%
  mean error against today's 11.6%, too small a gain to ship as a number. Next: the same re-download gives the
  bones' own spans on a bent-over athlete.
- **Known not to work:** bench window 0 (two takes read 0.57-0.59s); row smoothing as a peak lever (no order across
  165-260ms on the left).


**ALSO 2026-12-07: THE ATHLETE HAS ONE SKELETON, TAUGHT BY EVERY LIFT, AND THE CAMERA USES IT (not filmed yet).**
Scott: "Is there a way for the other lifts to teach other lifts? ... my limb measurements shouldn't move from lift to
lift, only get better", "if it's way off it should flag it ... Don't reject the case", "have the camera use those
readings ... be open for change and correction".
- **Why the old memory never read anything:** a take measured each bone as the longest it looked over the WHOLE take, and
  an athlete walking in from the phone is nearer, so every bone looked longer there. The 12-07 RDL taught an upper arm of
  0.58m (its 3D pose read 0.32m). How close the athlete walks changes every take, so no bone held within 8% and none was
  ever read back. `calibration.bodyModelStored` now shows the per-lift store's bones, takes and spread.
- **Code:** `framesAtTheLift` (`client/src/lib/measure-limbs.ts`: only the frames whose feet sit where they dwell),
  `athleteSkeleton` / `skeletonBoneVerdict` / `sortSkeletonReadings` (`shared/athlete-body-model.ts`),
  `learnSkeletonFromTake` (`server/body-model-learning.ts`), wired in `av-bar-tracker-dialog.tsx` and the save in
  `server/storage.ts`. Store: `users.bodyModel.skeleton.byLift`, started EMPTY; the older `byLift` store and its RDL
  vote are untouched.
- **Rules:** taught only by a corroborated LiDAR read, a plate, gravity or a measured grip (never the rulers' consensus).
  A reading more than 20% from the bone's table share of the athlete's height is flagged `outside_stature` and not
  folded in. A settled bone (3+ takes within 8%) takes only readings within 3% of it (`outside_settled_band`); three
  such readings in a row on one side re-open it. Several lifts that settled one bone give their middle, stated no
  tighter than they disagree. The take is never refused and teaches whatever bones pass (Rule #1).
- **Voting:** once two or more settled bones are seen on a take the skeleton votes as `body_model` at its own
  uncertainty (floor 0.08). LiDAR still leads. `calibration.bodySkeleton` records the reading, `taughtBy`, every lift's
  reading of each bone (`known`), `framesAtTheLift`, `taught`, `flagged`, `voted` and `scaleWithout`.
- **It will not vote on the first takes:** the store is empty and a bone needs three takes that agree.
- **Not done:** the jump tracker neither teaches nor reads it. Whether three LiDAR-taught takes ever agree within 8% is
  unknown (LiDAR's own scale has scattered about 15%). The height-table lengths are the sanity check only: read as a
  ruler on the 12-07 takes they sat 14-23% over the scale the OVR requires. Every threshold here is stated, not
  measured. The walk-in fix could not be replayed on a real take (the export holds no per-bone landmarks).

**ROUND THIRTY-FOUR, 2026-12-07 (build 920, 0.5x, in pants on purpose): ONE LIDAR BUG, ONE STEP PER LIFT.**
OVR rule (Scott): the OVR calls the box jump "Jump Squat" and its rep 1 is the set-up; compare reps 2-6.

| Lift | Forge range / mean / peak | OVR | As filmed | After this round (replayed) |
|---|---|---|---|---|
| Romanian Deadlift, 8 of 8 (live) | 72.5cm / 0.94 / 1.69 | 58.13cm / 0.78 / 1.31 | +24.7% / +20% / +29% | about +9% range |
| Back Squat, 5 of 5 (file) | 71.8cm / 0.73 / 1.20 | 76.5cm / 0.79 / 1.19 | -6.1% / -7.6% / +0.8% | about +1% to +2% range |
| Box Jump, 5 of 5 (live) | 69.2cm / 1.40 / 2.52 | 72.3cm / 1.436 / 2.88 | -4.3% / -2.5% / -12.5% | mean about +4%, peak about -7% |

- **Why the RDL was 25% high: LiDAR, which leads the scale, was wrong, and overwatch did not catch it.** Three things
  stacked. (1) The floor scan put the lens at 1.786m with 7% of its points on the floor; the same tripod read
  1.64-1.68m on six takes on 11-30 (16-70% floor) and the athlete's standing height in the picture puts it near 1.65m.
  (2) The 3D pose put the hands 8.9% beyond the feet. (3) The plate (boxed at the right edge of the frame, 40% high)
  and the shoulder ruler (+28%) agreed with LiDAR, so it was not unlocked. The 3D bone read -2.7% and was outvoted.
  Every per-lift setting from earlier rounds was in the build (`calibration.liftRecord`).
- **Bug fixed, shared (`client/src/lib/lidar-floor-ruler.ts`, `lensHeightFromStanding`):** the ankle and the shoulder of
  an athlete standing tall are at known heights (0.039 and 0.818 of stature), so the two rays give the lens height with
  no scan. A scan that saw under 15% floor (`THIN_FLOOR_SHARE`) AND sits more than 5% from that height
  (`LENS_HEIGHT_DISAGREEMENT`) gives way to it, stated 4% looser. Recorded on every take:
  `calibration.lidarFloor.lensHeightFrom` / `lensHeightFromStandingM` / `scanOverStandingRatio`. Asked for by a standing
  lift, a jump and a deadlift (`standsTall`); never by a seated, lying or bent-over-throughout lift. Replayed on stored
  shoulders and ankles: used on today's RDL (ratio 1.08) and box jump (1.05), not on today's squat, not on any 11-30
  take. Test: `a-thin-floor-scan-is-checked-against-standing-height.test.ts` (two mutations caught). **Not run on a
  phone. Both thresholds are fitted on nine takes.**
- **RDL step:** its own `body3DCorrectedUncertainty` 0.14 -> 0.13. The 18 RDL rows average 7.86% -> 7.89%.
- **Squat step:** LiDAR read 8.7% under the scale the sensor needs today and 8.7% on 11-30 set 4, so the squat has its
  first learned LiDAR version (`lidar-back-squat-v1`, bias -0.0879). The three squat rows with LiDAR replay
  -13.73 / -6.55 / -4.48% -> -4.82 / +0.20 / +2.30%. The 11-30 squat and RDL LiDAR takes were never ledger rows; they
  are now (five rows added).
- **Box jump: no number moved.** With the lens check LiDAR reads 5% nearer, no ruler agrees with it, overwatch lets it
  go, and the height and 3D rulers set the scale 6.6% higher. Its ratio (1.054 on the stored trace) sits right at the
  5% line, so on the phone's full frames this take could fall either side of it; the after column is an estimate.
- **Tried and NOT shipped: reading a jump's feet where they stand to jump** (the 11-30 squat's rule). It fits today's
  take and reads the three 11-30 jump takes' drive speeds 12-28% high. Do not re-propose it from today's take alone.
- **Tried and NOT shipped: carrying LiDAR to an RDL's hands by geometry.** Lands today's take, reads 11-30's 12% low.
- **MediaPipe ran on all three and agreed with Apple** (median gap 0.07-0.09 torso). RDL: 11s, 16 frames and about 100
  body joints filled. Squat: 36s, wrists filled 313 times, elbows 250. Box jump: 52s and it hit its deadline before the
  search step. Most fills are face points, which nothing reads.
- **Open, read on the next take:** (1) the object lock held 0 frames on 13 of 17 recent 0.5x takes, every detection
  dropped the next frame; the native counter now splits why (`objectLock.breaksTrackerError`, `breaksNoObservation`,
  `meanConfidenceAtBreak`). (2) The plate is boxed 0.84-0.86 of its size at the frame's edge on both bar lifts.
  (3) LiDAR's floor reading scatters about 15% between takes of one lift and still states 6%. (4) The native scan
  itself is unchanged; it takes the 98th percentile of the points below the lens, which sits in the noise when little
  floor is in view. (5) The RDL had no body-memory reading today (`bodyModel: null`); the squat and jump did.
  (6) The bones LiDAR taught today are 1.6-1.8x too long (a learning model; not tuned).


**ALSO 2026-12-07: READ THESE FIRST ON THE FIRST TAKES WITH MEDIAPIPE.** In each capture's `trackingDiagnostics.recording`:
`secondSkeleton.ran` / `unavailableBecause` / `durationMs` (did it run on the phone at all), `agreement.usable` and
`medianErrorTorso` (did it line up with Apple), `framesFilled` / `jointsFilled`, and new in this build
`secondSkeleton.effect`: `longestUnseenSeconds` per joint (Apple alone, then with MediaPipe) and `spans` (when each
fill happened, seconds on the bar trace's clock). On the bench, fills at the bottom of each press and a shorter wrist
gap are the test of the chest hole. Code: `client/src/lib/second-skeleton-effect.ts`. Not built: the take's numbers
recomputed on Apple's frames alone.

**ALSO 2026-12-06: THE CAMERAS LEARN BETWEEN TAKES.** LiDAR now has learned versions for the single-arm row (bias
-0.4173, floor 0.2562) and the dumbbell press (bias -0.2514): every ledger row of both moved closer to the OVR (row right
-33.45 -> -18.76%, left -39.18 -> -23.06%, 12-04 right -32.17 -> -16.98%, left -50.19 -> -44.55%, set 2 -7.62 -> -3.07%;
press -9.29 -> -7.61%, +0.75 -> +0.44%). The row's left side is still far out: one bias cannot cover both sides (LiDAR
reads the left lower). MediaPipe and the detector record their sure frames from build 920; nothing learned for them yet.
Run `scripts/teach-the-cameras.ts --write` after each round's ledger rows and fixture.

**NEW SINCE ROUND THIRTY-THREE, 2026-12-06, NOT YET FILMED: MEDIAPIPE IS A SECOND SKELETON ON ALL EIGHT TRACKERS.**
`client/src/lib/second-skeleton.ts` (the joint-by-joint rule) and `second-skeleton-runner.ts` (the passes), joined in
`use-av-body-tracking.ts`. MediaPipe reads the saved 720p copy (15 reads a second, started the moment the copy exists),
then searches every moment Apple lost the lifter or saw a key joint faintly. Used only when the two skeletons agree
(median joint gap 0.2 torso or less, with the clip's rotation and a clock shift of up to 0.2s searched); then it fills
frames Apple lost, fills joints Apple saw faintly, and replaces an Apple joint only when it jumped from its neighbours and
MediaPipe's did not. Another person's body is never used. Apple saw almost nothing: MediaPipe's read is used alone (Rule #1).
Waits at most 10s after Apple finishes (+3s grace). Read `recording.secondSkeleton` in the export (and the CAM line in the
debug console) on the next take: whether it ran, how long, `agreement.usable` / `medianErrorTorso` / `transform` /
`timeOffsetSeconds`, `framesFilled`, `jointsFilled`, `jointsReplacedAsJumped`, `disputesKept`. Every threshold is a guess.
Frames it filled carry `filledBy: "mediapipe"`. Expected first effect: the bench's lost-at-the-chest frames and the row's
far-side wrist. Not run on a phone or in a browser yet.

**ROUND THIRTY-THREE, 2026-12-04 (0.5x, filmed between build 901 and 907; the camera code is the same in both): ONE BUG, ONE STEP PER LIFT.**
OVR rules (Scott): the press skips its first 2 reps (reps 3-10); the row skips the two reps near 0.5 m/s (rep 1 and
rep 10), right arm first, right 2-9, left 11-18.

| take | Forge range / mean / peak | OVR | as filmed | live after the step |
|---|---|---|---|---|
| Bench | 37.8cm / 0.69 / 1.16, 5 of 8 | 37.59 / 0.73 / 1.01 | +0.6% range (velocities not scored: the bug) | +0.47% |
| Press | 59.7 / 0.95 / 1.44, 8 of 8 | 56.32 / 0.871 / 1.40 | +6.0% / +9.1% / +2.7% | +5.88% |
| Row right | 29.0 / 0.59 / 0.97 | 42.89 / 0.881 / 1.39 | -32.4% | -32.17% |
| Row left | 21.6 / 0.52 / 0.75 | 43.62 / 0.895 / 1.44 | -50.5% | -50.19% |

- **Bug: the lifter came apart in two and 298 frames were blanked** (`chooseTheLifter`,
  `client/src/lib/the-lifter-among-several-people.ts`). A second person was in view on 12 frames; the lifter's link broke and
  came back as a second piece (407 and 310 frames, each 98% the phone's own choice) that met the first on a few of those
  frames. The fold took only a piece sharing NO frame, so the second piece stayed out and every frame the winning piece lacked
  was blanked: holes at 14.1, 15.8, 16.7 and 17.7s, reps 4-8 merged into two. A piece that shares at most 10% of its frames
  with the lifter is the lifter now and fills the frames the lifter lacks; a real second person shares nearly all of theirs
  (the tests' bystander 97%, the seated person 87%). Test: `the-lifter-among-several-people.test.ts` (red on the old fold).
  The stored trace lost those frames; the next bench with somebody in view is the test.
- **Steps (RULE #7):** bench `body3DCorrectedUncertainty` 0.3 -> 0.29 (+0.56 -> +0.47%, bench average 7.13 -> 7.09% over 10
  sets); press `body3DCorrectedUncertainty` 0.05 -> 0.045 (+6.00 -> +5.88%, average 8.36 -> 8.22% over 13; 12-01 set 1
  -9.06 -> -9.29%); row `depthRulerUncertainty` 0.6 -> 0.65 (right -32.39 -> -32.17%, left -50.48 -> -50.19%, average
  14.09 -> 14.01% over 23). 46 earlier rows re-pinned.
- **Points at next, the row (not changed this round): LiDAR leads the row and reads it low on every take.** It carries the
  feet's distance to the working hand by the 3D pose's depth ratio, which put the hand at 0.64 (right) and 0.53 (left) of the
  feet's distance; the sensor needs about 1.16 and 1.35 (the hand behind the feet's plane). The collapsed 3D pair then agreed
  with LiDAR (ratio 1.36 / 1.33 inside the 0.4 window), so LiDAR kept the lead: one source, the 3D pose, vouching for itself
  through two rulers. Without LiDAR the other rulers read +9.8% / -22.7%. LiDAR has read the row 15-50% low on all five
  takes since 12-01. Round thirty-two's "LiDAR is not the cause" was right for that one take and is not right for these two.
  The next row work is the hand's distance on a bent-over one-arm lift, or not letting a ruler built on the same 3D depth
  count as agreement with LiDAR -- costed on every LiDAR row before either ships.
- **Overwatch:** stepped LiDAR out on the bench and the press (no ruler agreed with it). The learner now has 3 recorded bench
  takes with the OVR and holds (no setting better held out). Ledger rows: all four takes. Fixture:
  `ovr-2026-12-04-export.json`.


**ROUND THIRTY-TWO, 2026-12-01 (build 899, 0.5x, set 2 of all three): TWO BUGS, ONE STEP PER LIFT.**
OVR rules (Scott): the press skips its first 3 reps (set 2: reps 4-11); the row skips the 0.39 and 0.38 reps (rep 1 and
rep 10), right 2-9, left 11-18. Press set 1's screen shows only its last nine rows; the first visible (0.40, 15.8in) is
the second set-up rep, so the truth is the eight after it.

| take | Forge range / mean / peak | OVR | as filmed |
|---|---|---|---|
| Press set 2 | 55.7cm / 0.92 / 1.38 | 55.18cm / 0.89 / 1.35 | +0.9% / +2.9% / +2.1% |
| Press set 1 (build 896) | 52.2 / 0.83 / 1.26 | 57.40 / 0.91 / 1.46 | -9.1% / -8.7% / -13.4% |
| Row right set 2 | 39.4 / 0.87 / 0.96 | 43.05 / 0.88 / 1.41 | -8.5% / -1.4% / -32% |
| Row left set 2 | 23.5 / 0.55 / 1.08 | 41.5 / 0.89 / 1.41 | bug, not scored |
| Bench set 2 | 22.2 / 0.58 / 0.84, 7 of 8 | 36.45 / 0.78 / 1.10 | bug, not scored |

- **Bug: the measured hand overrode the declared side.** Left row set 2: the far-side rowing wrist sat under the
  visibility floor on 295 of 398 frames, the working-hand rule picked the RIGHT wrist (the braced hand), and the trace
  followed the bench hand (reps of 2.0 and 0.19 m/s). Across every unilateral take on record the two disagreed once,
  this one, and the measurement was wrong. The declared side (Film Left / Film Right) wins now; the measurement fills
  in where no side was declared, and a disagreement is still recorded. The stored trace is the braced hand, so this
  take cannot be replayed on the fix; the next left row is its test.
- **Bug: the still-torso guard dropped long runs.** Bench set 2: `torsoStillThisTake` true, 89 frames dropped in runs
  up to 1.6s, whole presses among them (`torsoJumpRejections` 89, cadence 0.65). A jumped landmark lasts a frame or
  two, so only runs of `TORSO_JUMP_MAX_RUN_FRAMES` (5) or fewer are dropped now (`torsoJumpTimesToDrop`). The
  stored trace already lost those frames; the next bench is the test. 99 more frames were untracked at the chest.
- **Steps (RULE #7):** row `depthRulerUncertainty` 0.55 -> 0.6 (right set 2 -8.48 -> -8.00%, row ledger mean
  11.56 -> 11.49, 14 closer); press `maxPeakToMeanRatio` 1.5 -> 1.52 (scale divided out: set 1 peak -5.5 -> -4.0%,
  set 2 +1.2 -> +1.9%, 11-17 set 1 -2.6 -> -0.9%; the two sets ask for opposite scales, so no ruler step helps both);
  bench `depthRulerUncertainty` 0.103 -> 0.1 (set 1 -7.09 -> -6.81%, bench mean 7.77 -> 7.87).
- **LiDAR:** read at the working wrist on the right row (`handsMeasuredAt: right`), still 0.76 of the feet's distance
  and stating itself at 0.70, so the blend leaned on the 3D pose. Overwatch stepped LiDAR out on both press sets (no
  ruler agreed with it). The remembered bones read the right row at +2.2% where the blend read -8.5%; across the row's
  11 takes with a reading they average 19.4% against the blend's 10.7%, so they still do not vote.
- **CLOSED, tested and not the cause: LiDAR on the row.** LiDAR reads the row 15-42% low on all three takes, so the
  question was whether its lead is what sinks the row. Tested by letting LiDAR lead only when its own stated
  uncertainty is under 0.15 to 0.4 (Scott's "unlock a camera when it's not sure"), replayed on all six LiDAR takes:
  the right row set 2 reads -8.00% either way, the two morning rows -33/-39% either way, and the bench gets WORSE
  (-6.81 -> -9.35%). Without LiDAR the other rulers read the row the same, so LiDAR is not what is wrong there. Not
  shipped. What sets the row's scale is the 3D pose (-31% on average across 21 row takes) and the depth ruler (-53%),
  balanced by the shoulder ruler (+47%); the depth step above is the move on that.
- **CLOSED, measured and left: the right row's peak.** Set 2 right reads -25% with scale divided out; at smoothing
  165 this take reads -1% and the six other paired rows read +3 to +42%. Sampling rate (24Hz live vs 30Hz file) does
  not separate them (the 11-17 rows were live at 24Hz and want 240). It is this take's scatter (Rule #6), not a
  setting, and the next row take is where it is read again. Ledger rows: row right set 2, press sets 1 and 2.
  Fixture: `ovr-2026-12-01-set-2-export.json`.

**ROUND THIRTY-ONE, 2026-12-01 (build 896, 0.5x, LiDAR on all three): THE ROW'S LIDAR WAS READ AT BOTH WRISTS.**

| Lift | Forge | OVR | Off by | What was done |
|---|---|---|---|---|
| Single-Arm Row, right (8 of 8) | 32.0cm / 0.73 / 1.22 | reps 2-9: 48.15cm / 0.96 / 1.58 | -33.5% / -24% / -23% | LiDAR bug (below); 3D 0.2 -> 0.198; window 0.01 -> 0; smoothing 165 -> 240 |
| Single-Arm Row, left (8 of 8) | 27.0cm / 0.56 / 0.86 | reps 11-19: 44.79cm / 0.86 / 1.39 | -39.7% / -35% / -38% | same |
| Bench Press (8 of 8) | 35.8cm / 0.87 / 1.14 | 38.61cm / 0.74 / 1.03 | -7.3% / +17.6% / +10.7% | depth 0.105 -> 0.103 (-7.27 -> -7.11) |
| Dumbbell Shoulder Press (8 of 8) | 52.2cm / 0.83 / 1.26 | no OVR screen yet (skip its reps 1-2) | -- | nothing fitted |

- **Bug, shared (`lidar-floor-ruler.ts`, `workingHand`):** LiDAR carried the feet's distance to the AVERAGE of
  both wrists, so on the one-arm row the hand braced on the bench pulled it toward the bench (3D ratio 0.80 and
  0.68; the sensor needs the working hand at 1.28 and 1.17 of the feet). With LiDAR leading the shoulder ruler
  was thrown out at 2.5x and both sides read 33-40% low; without LiDAR the same rulers read +2.4% / +5.6%. The
  ruler now reads the trace's working wrist (`lidarFloor.handsMeasuredAt`). **Not replayable here** (the export
  has no 3D joints): the next row take is its test. If it still reads low, the geometry carry (0.87 here) does
  not help either: the working hand is BEHIND the feet's plane, and the next step is a lateral offset for the
  far-side arm. Test: `lidar-reads-the-working-wrist.test.ts`.
- **LiDAR is in the ledger now** (`ledger-replay.ts` reads its uncertainty off the row), so the bench and the row
  takes are ledger rows and the camera memory and overwatch learn from them (bench: 2 of 3 recorded takes).
- **Row timing (with the scale divided out):** window 0 and smoothing 240, costed on eight row sides: mean
  11.4 -> 9.75%, peak 18.1 -> 7.6%, no rep count moves. **Bench timing was swept and NOT changed:** window 0.01 +
  smoothing 360 helps the four 0.5x benches but costs the 09-30 set 10 its peak; the chest tracking hole is
  the fault (252 frames under the wrist floor, 32 dropouts, 7.9s).
- **LiDAR status:** scanned on all four takes (camera 1.29-1.33m, 8 frames). Led the bench and the row; on the
  press overwatch unlocked it (LiDAR 3.59e-3 against a height/shoulder/3D cluster at 4.36e-3), unscored until
  the press's OVR screen arrives.
- **Recorded, not fixed:** the bench plate boxed at 1.19x (its scale reads -14% for that alone); three people
  in view on the bench, athlete held throughout.

**ROUND THIRTY, SET 4, 2026-11-30 (build 891, 0.5x): THREE PEOPLE IN THE PICTURE. THE LIFTER IS NOW CHOSEN AGAIN AFTER THE TAKE.**

| Lift | Forge | OVR | Off by | What was done |
|---|---|---|---|---|
| Back Squat, 5 of 5 | 71.7cm / 0.74 / 1.09 | 77.3cm / 0.78 / 1.142 | -7.2% / -5.1% / -4.6% | height ruler 0.17 -> 0.18 (-7.21 -> -7.11) |
| Box Jump, 5 of 5 | mean 1.45 / peak 2.56 | 1.424 / 2.816 (rep 1 skipped) | +1.8% / -9.1%, height +0.5% | no constant: the three numbers disagree on direction |
| Romanian Deadlift, 4 of 8 | not scored | OVR rep 9 skipped | -- | the phone followed a seated person from second 12; fixed by the rule below |

- **Works, do not touch:** the watchdog fix, the 888 LiDAR foot rules, counting on squat and jump with two bystanders.
- **Did not work:** choosing the athlete frame by frame. A plate beside a seated person read as held, both people
  "held" the object, and continuity kept the wrong one. `bodiesInView` showed 3 people and 0 handovers.
- **Fix (code: `AvBodyTrackingPlugin.swift` `otherBodies`, `client/src/lib/the-lifter-among-several-people.ts`,
  `use-av-body-tracking.ts`):** every frame carries up to three other people; after the take the people are linked
  across frames and the lifter is the one whose hands travelled most while at the object. Recorded as
  `recording.bodiesInView.afterTheTake`. All eight trackers. Not run on a phone; the hand pose and 3D pose are dropped
  on frames where the choice changed.
- **Points at next:** the squat's LiDAR hands ratio (geometry 0.933 where the OVR wants about 1.0; second take running);
  the jump's LiDAR distance (1.54m on 58 frames, box ratio 0.889); RDL speeds; an RDL retake with people in view.

**ROUND THIRTY, SET 3, 2026-11-30 (build 888): A SECOND PERSON STOOD BESIDE THE LIFT, ON PURPOSE.**

Squat read 2 of 5 (13.8cm), RDL 0 of 8 ("bar path drifted 95cm"), box jump 7 for 5. OVR: squat
29.7in / 0.84 / 1.28; RDL 23.8in / 0.91 / 1.46; jump reps 2-6 26.3in / 1.38 / 2.66. **No number
from these three takes is scored and no setting moved: the traces mix two people.** Every take
saved, with its video (Rule #1 held).

- **Bug, native: every reader of the body pose took `results?.first`**, whichever person Vision
  listed first. The bar point jumped sideways on 52 (RDL), 19 (squat) and 55 (jump) frames, against
  0-12 on the same lifts an hour earlier.
- **The athlete is the person holding the object, and overwatch decides it** (Scott: "Has to be
  attached to the item ... If I have two 6'3 people next to each other with similar builds how
  does it know? That's where the AI overwatch comes in."). `AvBodyTrackingPlugin.athlete(among:
  objects:state:)`: (1) the object detector's sightings of the lift's implement, kept from BEFORE
  any body filters them (`objectsLastSeen`), against each person's wrists in that person's own
  shoulder widths; exactly one person at the object is the athlete, and the trace hands over after
  3 frames (30 once the followed person has been seen holding it for 10); (2) otherwise the body
  nearest where the athlete was last frame; (3) only on a take with no object at all (a jump), the
  body nearest the middle of the picture. One body is always followed. `recording.bodiesInView`
  records the most people in a frame, the frames with several, and who decided.
- **Every camera system reads the same person.** 2D body pose: the chosen athlete (all eight
  native trackers share `processFrame`). Object detector: searches around the chosen wrists, and
  its unfiltered sightings are what chose them. Hand pose: asks for four hands when several
  people are in view and drops a hand farther than 0.12 of the frame from both athlete wrists
  (`handsOfAnotherPerson`). 3D pose: the skeleton whose root lands nearest the athlete; one that
  lands on somebody else is not emitted (`body3DOfAnotherPerson`). LiDAR and every body ruler read
  the chosen frames. The web trackers ask MediaPipe for one pose and are unchanged.
- **Overwatch records the choice so it can be learned.** `recording.bodiesInView.choices`: one row
  per frame with several people, [seconds, people, the followed person's hand-to-object distance,
  the nearest other person's, who decided], in shoulder widths. `shared/athlete-choice-evidence.ts`
  reads them and proposes the holding distance (1.0 today, a stated guess) only from 3+ takes and
  200+ measured frames that separate; `scripts/overwatch-learn.ts` prints it. Today: 0 takes carry
  the record. Overwatch still learns nothing DURING a take (Rule #3).
- **Known limits, stated:** two people each at an object (a spotter with hands at the bar, a second
  lifter in the next rack) fall back to continuity; a jump has no object, so two people on a jump
  are told apart by continuity and the middle of the picture only. The 3D pose request returns one
  person of its own choosing; its bones can be the bystander's. None of this has run on a phone,
  and there is no Swift compiler here: the build is its first compile.
- **Second bug, native: the stall watchdog counted time off screen.** The squat's file read came
  back `readerStatus: stalled` after 56.7s and the take was saved off its live trace (the 11-30
  salvage working). iOS does not analyse while Forge is off screen, the idle clock is wall time,
  so returning from another app after 15s fired the watchdog on a read that was only waiting. A
  check that ran late, or with the app not active, restarts the clock (`AvAnalysisProgress.touch`).

**ROUND THIRTY, SET 2, 2026-11-30 (build 886, 0.5x): THE FIRST BAR LIFTS WITH LIDAR. ALL THREE SAVED.**

OVR: squat 29.3in / 0.734 / 1.066; RDL 23.4in / 0.876 / 1.49; box jump reps 2-6 26.3in / 1.41 / 2.808.

| Lift | Reps | Range | Mean | Peak | LiDAR alone |
|---|---|---|---|---|---|
| Back Squat (file) | 5 of 5 | -13.7% | -10.1% | -9.0% | -17% |
| Romanian Deadlift (file) | 8 of 8 | +2.5% | +9.6% | +7.4% | +0.8% |
| Box Jump (live) | 5 of 5 | -1.0% (height) | 0.0% | -1.0% | within 1% of the blend |

- **Bug first, a shared rule: LiDAR read the squat's feet on the walk to the rack.** `floorAnchoredScale`
  took the lowest feet in the image (right for a box, which is above the floor). Walking from the
  phone to the bar puts the feet lower still, so it read 106 walk-in frames of 823 and put the feet
  at 1.95m. A lift whose feet stay on the floor now reads them where they DWELL
  (`feetWhereTheyDwell`, `feetStayOnTheFloor`: bar, kettlebell, med ball, swing); the jump keeps the
  lowest feet. Replayed on the squat's stored ankles: 2.79m. The RDL reads 2.13m by either rule.
- **Second, standing lifts only: the hands' distance comes from geometry, not the 3D pose.** The
  3D pose said the bar on the back was 14.5% farther than the feet. The bar is over the feet, so
  the wrist's ray meets the upright plane through the ankles at its depth (`handsOverFeetRatio`,
  `handsOverFeet`): x0.949. With both fixes the squat's LiDAR reads -1.7% and the blend **-2.05%**
  (mean about +2.0%, peak about +3.3%). **A hinge keeps the pose ratio**: on the RDL geometry reads
  0.926 and the take -14%, where the pose ratio (1.106) reads +2.5%. One take each way; the RDL's
  per-rep ranges scatter 50.6-70.1cm against the sensor's 57-63, so its required scale is soft
  (Rule #6). `lidarFloor.handsDistanceFrom` and `poseDepthRatioToFeet` record which was used and
  what the other read. Read both on the next RDL.
- **Steps (RULE #7), with their cost on the ledger:** squat `heightRulerUncertainty` 0.16 -> 0.17
  (today -2.05 -> -1.92; the 17 earlier squats average 2.73% -> 2.96%); RDL
  `body3DCorrectedUncertainty` 0.15 -> 0.14 (today +2.54 -> +2.27; the 16 earlier RDLs 7.06% ->
  7.16%); Box Jump `body3DCorrectedUncertainty` 0.2 -> 0.19 (peak -1.0 -> -0.9, mean 0.0 -> +0.1, a
  wash). Each moves today's take and costs the older ones a little; say so when asked.
- **LiDAR's scan** (camera 1.64-1.69m above the floor on all four takes today; floor 21-23% of the
  view on the bar lifts, 47-70% on the jumps). The scene's depth at the body read 2.3-3.5m on every
  take: it is taken at Record, before the athlete is in place, so it is the background.
- **Recorded, not fixed:** the squat's plate was boxed at 0.66 of its size and refused; the RDL's at
  1.66 and refused. RDL mean +9.6% with range +2.5%: its drive times read 4% short. The body
  memory voted on the RDL at +8%. The ledger has no LiDAR candidate, so today's bar takes are
  fixtures (`ovr-2026-11-30-set-2-export.json`), not rows.

**ROUND THIRTY, 2026-11-30 (build 883, 0.5x): THE FIRST LIDAR TAKE, AND A SQUAT AND AN RDL THAT WERE NEVER SAVED.**

- **Bug first: every bar-lift take on 883 crashed after Stop and saved nothing.** Scott filmed Back
  Squat, Box Jump and RDL. All three clips uploaded (201 at 18:30:23, 18:31:33, 18:33:42 UTC); only
  the jump's numbers were ever sent. `bonesAcrossLifts` (`shared/athlete-body-model.ts`, added
  2026-11-30, bar dialog only) walked every key of a stored lift as a bone, and the server stores
  `history` beside the bones; `history.sources` is undefined, so it threw
  ("reading 'includes'") on any account with learned bones. `stopTracking` had a `finally` and no
  `catch`, so the throw left with no `onCapture`: no row, no diagnostics, no debug line. The two
  clips are on the server's disk, attached to no set. **Fixed twice:** the reader skips anything
  that is not an estimate, and all five native trackers that compute numbers after Stop (bar,
  jump, kettlebell, med ball, swing) run that step through `runMetricsStep`
  (`client/src/lib/metrics-step-salvage.ts`): a throw saves the set with no numbers, the error
  text, the clip and the skeleton trace. Tests: `server/the-cross-lift-bones-read-what-the-server-
  stores.test.ts` (builds the model the way the server does; the old test built it by hand without
  `history`), `client/src/lib/a-crash-after-stop-still-saves-the-set.test.ts`. **No bar take has
  run on a phone with LiDAR yet**: the head anchor, the hands distance and the scene-at-the-body
  reading are still unread.
- **Box Jump, set 1, live path, 5 of 5** (the set-up jump set aside by the recovery valve; OVR's
  rep 1 is that jump, compare reps 2-6: 26.2in / 1.404 / 2.804). Hip peak **+0.2%** (2.81), mean to
  the apex **+5.4%** (1.48), ankle height on the box -1.8% (65.5 against 66.6cm), hip rise to the
  apex +13% (75.4cm, with the time +7%: not a scale error, the peak says the scale is right).
- **LiDAR worked on its first take.** Scan: camera 1.685m above the floor, floor 70% of the view,
  spread 1.8cm, 8 frames. Anchored on the feet at 2.03m (the scene's depth at the body read 2.52m).
  `lidarLed: true`; height (x1.036), 3D pose (x1.331) and shoulder (x1.383) all joined it, nothing
  stepped out. Shipped scale 4.406e-3; LiDAR alone 4.216e-3; without LiDAR 4.545e-3. Against the
  OVR the peak wants the blend and the mean wants LiDAR alone (peak -4.1%, mean +0.9%): one take,
  no trust number moved (Rule #6).
- **One step (RULE #7): Box Jump `heightRulerUncertainty` 0.055 -> 0.05.** Scale x0.9991 on this
  take (mean about +5.3%, peak about +0.1%). On the no-LiDAR takes it is the 11-23 half step taken
  back (set 3 about 0.4% closer, set 4 about 0.4% further).
- **Recorded, not fixed:** the rectangle detector put the box top at 1.78m on a 0.61m box again
  (uncorroborated; the box-rise ruler from the landings was used, ratio 1.058). Body memory read
  4.998e-3 on four bones (+13% over the blend), not voting. Overwatch: 697 frames judged, 0 frozen.
  Upload copy 27.6fps. Ten App Store verify calls answered 403 at launch on the admin account
  (other accounts' purchases; known).

**WHOLE-SYSTEM READ, 2026-11-29 (no filming). Two save-path bugs fixed; four open items named.**

- **LIDAR IS THE MAIN RULER (2026-11-30, Scott's word).** `reconcileScaleEstimates`: when LiDAR
  has a reading it anchors the take, every ruler that agrees with it is averaged in by its own
  uncertainty, a ruler that disagrees is an outlier, and the old "lone LiDAR steps out" rule is
  gone. **Overwatch can unlock it** on one finding only: no ruler agrees with LiDAR AND two or
  more independent rulers agree with each other; then the others decide that take
  (`scaleBlend.lidarSteppedOut`, `scaleIfLidarLed`). Each led take records `lidarLed`,
  `joinedLidar` and `scaleWithoutLidar` (what the other rulers read alone), so both numbers can
  be held against the OVR. No LiDAR reading: the blend is what it was. Mechanics: LiDAR is the
  scale when present, height otherwise. LiDAR's own checks (`lidarFloor.refusedBecause`) still
  keep a doubted reading out, with `scaleIfAdmitted` recorded. **Not read on a single take yet;
  its 0.06 uncertainty is unmeasured. READ FIRST on the next export: `lidarFloor`, then
  `scaleBlend.lidarLed` / `scaleWithoutLidar` against the sensor.** Overwatch learning is on
  (`scripts/overwatch-learn.ts`: 8 recorded takes, no lift has 3 with a plate vote yet, no
  version adopted); nothing learns LiDAR's trust until paired takes carry a LiDAR candidate.
- **No feet in the picture: the head gives LiDAR its distance (2026-11-30).** The scan gives the
  floor; any point of known height gives the distance. With no feet seen, the athlete's height on
  file and a lift that stands upright (`standsUpright`: the bar by posture, the jump always), the
  nose at 0.93 of stature on the frames where the head is highest is the anchor
  (`lidarFloor.anchoredOn: "head"`), stated looser than the feet. Lying, seated and hinged-throughout
  lifts with no feet still fall back to the other rulers (`no_feet_on_the_floor`). All eight
  native trackers pass it since the same day: kettlebell and mechanics upright, med ball by its
  posture, the swing and the sprint as an athletic stance and the sled as a hard lean
  (`HEAD_HEIGHT_ERROR_M`: 0.03 / 0.12 / 0.3m, stated, not measured, and only widening the
  uncertainty). Sprint and sled now receive the athlete's height; both still only record LiDAR.
- **LiDAR's depth at the body, for a bench with no feet in view (2026-11-30, UNPROVEN).** The
  scan at Record now also keeps a coarse depth picture of the scene (`AvLidarFloorScan.Scene`,
  32x24 cells, turned upright to match the video, sent as `lidarScene` at Stop).
  `lidar-scene-ruler.ts` reads the NEAREST SURFACE (3+ cells agreeing within 8%) in a window
  around where the torso later lies, matching video pixel to depth cell by angle so any lens
  works. `lidarFloorScale` uses it only when the floor could not give a reading (no feet, not
  upright, no floor scan): `lidarFloor.anchoredOn: "scene"`, uncertainty 0.12 stated,
  `floorRefusedBecause` kept. **On every take with both, `sceneDistanceM` is recorded beside the
  floor's `distanceM`: compare those two first, then against the sensor, before trusting it.**
  What can go wrong and is not known: the athlete walking into the scan, a nearer object in the
  window, the depth camera (1x view, about 5m range) not covering the athlete at 0.5x framing,
  and the quarter-turn mapping from the sensor's landscape to the upright video. Wired on the bar
  and jump trackers directly and on the other six through `lidarFloorWitness`.
  **Also changed, unconfirmed on a phone:** the floor scan's gravity term `gy` was `+g.x` and is
  `-g.x` (the old mapping was not a rotation of the device axes); it only matters on a rolled phone.
- **A phone on the floor (2026-11-30).** The lens-height floor was 0.1m on both sides of the bridge
  (`AvLidarFloorScan.minCameraHeightM`, `MIN_CAMERA_HEIGHT_M`), which threw out a phone propped on
  the floor; both are 0.02 now. From there the feet's ray runs along the floor and is skipped, and
  the head anchor gives the distance on an upright lift. Whether the scan sees enough floor from
  5cm up is not known. Tilt and roll come from the motion sensor (`cameraPitchDeg`,
  `cameraRollDeg`), not LiDAR; a 20 degree roll is now a test case.
- **LiDAR-measured bones carry to other lifts, recorded only (2026-11-30).** `bonesAcrossLifts`
  pools, per bone, what the athlete's OTHER lifts learned on LiDAR-taught takes;
  `calibration.bodyModelAcrossLifts` is what they read on this take, with `fromLifts`. It does
  not vote. Nothing is LiDAR-taught yet, so it is null until LiDAR takes exist. To score: compare
  its `scale` with the scale the sensor requires, per lift, as for the per-lift model. A jump take
  LiDAR led now teaches bones without needing a second ruler to agree (the bar already did).
- **Eighth commit (2026-11-30): a file read that fails partway keeps the frames it read.** The
  15-second stall watchdog rejects the native call ("Analysis timed out") and the hook threw away
  every frame already handed up; the set saved with no numbers. `stalled-analysis-salvage.ts`
  (called in `use-av-body-tracking.ts`'s analysis catch) makes the take the LONGER of the file
  read's frames so far and the live trace, `readerStatus: "stalled"`, the failure's sentence in
  `readerErrorMessage`. Only the athlete's own cancel, or no frame on either trace, still saves
  empty. No Swift change. Not run on a phone. The `flight_too_long` and `recovery_valve`
  re-admissions now have their own tests (each mutation caught). Found while writing them and fixed the same
  day: the grounded baseline followed any rise under the takeoff trigger per SAMPLE, so a trace
  sampled at 60Hz or faster never registered a takeoff. The allowance is scaled by the take's
  sample interval against 30ms (`BASELINE_FOLLOW_REFERENCE_MS`); at 30Hz or slower nothing
  changes, and every paired jump replay is unchanged. `a-takeoff-is-seen-at-any-sample-rate.test.ts`
  counts the same three jumps at 15 to 240Hz. The held-still clause is proven at 240Hz: without it
  every flat jump after the first reads a 3cm net rise. Found proving it, and real at 30Hz: a
  rise past the takeoff trigger that never became a jump and then held still (a heel raise, a
  plate underfoot) left the tracker "airborne", and the next real jump was declined as
  `flight_too_long`. It is a `stance_shift` event now: back to grounded at the new height, no
  rep. Every paired jump replay is unchanged.
- **Seventh commit: the jump gates and the native overwatch and detector, re-read against Rule #1.**
  - **Jump gates that convict a majority stand down** (`summarizeJumpSet`). Three gates decline a
    candidate on a measurement: `short_of_box` (rise under half the typed box, only as right as
    the scale and the typed height), `flight_too_long` and `recovery_valve`. When the declined
    outnumber the reps that passed, they come back as reps, each flagged `admittedDespite`, and
    the take records `gates_stood_down`. One declined candidate among good reps is still
    filtered (the 11-23 spike). A step down (`dismount_rejected`) is never a candidate. Every
    paired box jump on record counts the same reps as before
    (`every-paired-take-still-counts-its-reps.test.ts`).
  - **Every declined candidate records what it measured** (`jumpEvents[].flightSeconds`,
    `netRiseCm`, `peakCm`), so a wrongly declined jump can be checked against the sensor.
  - **`bestEffort` on a jump rep was stripped by the save schema** (never declared in
    `jumpBreakdownEntrySchema`); declared now, with `admittedDespite`.
  - **Native, read and found sound:** overwatch's `judge` records and withholds nothing; the
    detector's refusals are per frame and each is counted; a file read that fails partway still
    returns the frames it read. Every `call.reject` is a real failure (camera, file, cancel,
    stall), and each now saves a row with its reason (commits one and two above).
  - **Native, two silent cases now recorded:** a box seen on fewer than 5 frames was dropped with
    no trace (`recording.boxTopCandidateFrames`, `recording.boxTopIfAdmitted`); a detector model
    that failed to load read the same as a mode that never asked for an object
    (`recording.objectDetectorUnavailable`).
  - **Open, not changed:** the stall watchdog ("Analysis timed out", no frame for 15s) returns
    none of the frames already read. They belong to the stuck thread; handing them over safely
    needs a phone to test on. The take still saves a row with the reason.

- **BUG, fixed (server): the diagnostics validator refused nine trackers.** `bodyPose` and
  `objectDetection` were required objects in `trackingDiagnosticsSchema`. The native sprint,
  mechanics and sled dialogs and the web kettlebell, med ball, swing and sled dialogs send neither,
  so both save schemas failed and the save answered 400. Both are optional now; the admin report
  prints "not summarised by this capture mode" instead of reading through a null.
- **BUG, fixed (client): a take whose analysis failed was saved and invisible.** The salvage row
  carried empty metrics and no diagnostics, so no camera column was set and the tracking report and
  the capture export never listed it. It now carries the stage it died at, the error and the frames
  read (`analysisFailedDiagnostics`; the hook's `lastAnalysisFailure`). Same for the three web
  dialogs' empty rows. `a-failed-analysis-still-explains-itself.test.ts`.
- **Fixed the same day (second commit):**
  1. **Sprint and mechanics write a row when analysis fails** (the stage, the error, frames read).
     Sent with NO set number: with one, the server writes over that set's row and deletes its clip.
     Not sent when the athlete cancelled. The sled already saved a row; its row carries no
     diagnostics because its `onCapture(null, ...)` has nowhere to put them (open).
  2. **Jump, kettlebell and med ball never save empty for lack of a ruler.** With a body in frame
     and no ruler at all, the body's span is read against an assumed 69in stature
     (`lastResortScale`, body-scale-fallback.ts) and `calibration.assumedStatureIn` says so. It
     never votes and never replaces a ruler that exists. Empty is now only "no body was seen".
  3. **LiDAR's stated trust follows the take's geometry** (`geometryUncertainty`): ankle jitter (1%
     of the frame, turned into an angle by the lens) over the ray's downward component, FLOORED at
     0.06 so it can only loosen. At 1x with the lens 1m up and the athlete 3m away it stays 0.06;
     at 0.5x the same set-up reads about 0.08; a lens 0.5m up at 4m reads about 0.25. Derived, not
     fitted. `lidarFloor.rayDownwardComponent` and `.uncertaintyFraction` are in the export. No
     ledger row carries a LiDAR vote, so no number on record moves.
- **Third commit, same day:** the bar tracker with no ruler reads the body against the assumed
  stature too (nose to ankle where a body length is a stature, the shoulder span on a lying or
  seated lift) and keeps its metres, flagged by `calibration.assumedStatureIn`. Reached only when
  the vote produced no scale; every take on record has one, so none moves. The sled's
  failed-analysis row now carries its reason (a fourth `onCapture` argument, read by workout.tsx).
- **Fourth commit, the web trackers read through (all seven):**
  - Web sprint: a run whose finish was never auto-detected could only be cancelled. It now has
    Stop, the mark-by-hand step (`buildManualSprintResult`, shared with the iPhone dialog), a
    30s limit, and "Save without a time".
  - Web sled: the manual step with no clip had two dead buttons; "Save without a time" added, and
    Retry no longer starts a second frame loop.
  - Web kettlebell, med ball, swing: frames were kept only while the video recorder ran, so a
    take with no recorder was always empty (`capturingRef`); a recorder that cannot start no
    longer stops the take; "The clip is saved" is said only when there is a clip; the med ball
    keeps its release height on a take with no speed.
  - Web bar: empty rows and every web jump carry diagnostics now; sampling is measured from the
    trace (it reported an empty list); setup text no longer says an angled camera skews the reading.
  - **Fifth commit: sprint and mechanics have an offline queue** (`skill-session-queue.ts` holds
    the rules, `skill-session-sync.ts` the wiring; all four skill dialogs save through it). Any
    failed save is kept on the device and re-sent at launch, sign-in, reconnect and app resume. A
    refusal (4xx) is HELD and retried on a slowing clock, never dropped. The newest save of a set
    replaces an older queued one, so a stale take is never replayed over a retake. Sent only for
    the account that filmed it. Loaded after first paint (the eager bundle had 216 bytes of room).
    **The Video Bank shows what is waiting** (`waiting-to-send-card.tsx`, rules in
    `waiting-to-send.ts`): each unsent workout day and skill take for the signed-in account, whether
    it is waiting for a connection or held by the server (with the server's sentence), and a Send
    now button that also retries held takes at once. The dashboard banner counts them.
- **Sixth commit: LiDAR is read where the hands are.** The floor ruler gives the FEET's distance;
  on an angled take the bar is not there. `depthRatioToFeet` takes the 3D pose's hands-depth over
  ankles-depth (a ratio, so the 3D pose's overall depth error cancels) and the bar, kettlebell, med
  ball and swing trackers carry the ruler out by it (`measureAt: "wrists"`); the jump stays at the
  feet. The ratio's own spread (1.4826 x relative MAD) joins the stated uncertainty, so carrying
  can only loosen. Export: `lidarFloor.depthRatioToFeet`, `.measuredAt`. **Not checked against a
  real take: no stored fixture carries per-frame 3D depths.** Read the ratio on the first export:
  about 1.0 side-on, above 1 from the foot of a bench.
- **Rule #1 review of the whole day (Scott: "nothing should reject, ever"). Four more fixes:**
  1. **A measured number is never refused for its range.** Eleven skill fields had bounds (sprint
     under 120s, stride under 3m, wrist under 60 m/s ...); outside one, the save was a 400. Any
     finite number is stored now (`measuredNumber`).
  2. **The diagnostics note can never fail a save.** Both save schemas use
     `diagnosticsThatNeverRefuseASave`: a note that does not validate is replaced by
     `outcome: "diagnostics_unreadable"` plus `validationIssues` naming the bad fields, and the
     set saves. The admin report prints the issues.
  3. **A list past its cap is cut to the cap, not refused** (`keepFirst`: path 7,200 points,
     skeleton 3,600 frames, 200 reps, both arm paths).
  4. **LiDAR's own quality checks keep it out of the vote, not out of the record**:
     `lidarFloor.scaleIfAdmitted` / `distanceIfAdmittedM` say what it would have read. And the
     sprint and mechanics failure row is written when the analysis was cancelled too.
- **What can still come back with no number, each with its reason on the row:** no body seen in
  the take at all; a bar take whose reps cannot be split and whose tempo cannot be read either.
  Still refused on purpose: a save for an account whose guardian turned tracking off (consent),
  and more than 100 sets on one exercise or 100 exercises on one day. Not re-read today: the
  jump tracker's per-jump gates and the native overwatch and detector code.
- None of the web changes has been run in a browser with a camera.

**LIDAR IN EVERY NATIVE TRACKER, 2026-11-29 (no filming).** Scott: "wire lidar into the other 6."
All eight iPhone trackers now ask for the floor scan at Record and write `calibration.lidarFloor`.
One shared helper builds the ruler and the export block (`client/src/lib/lidar-floor-witness.ts`);
the bar and jump dialogs keep their own inline copies, unchanged.

| Tracker | What LiDAR does there |
|---|---|
| Kettlebell, med ball, golf and baseball swing | Votes in the scale as a peer, under the same step-out rule as the bar and jump |
| Mechanics | Height stays the scale when there is one; LiDAR is recorded beside it with the ratio. With NO height ruler, LiDAR supplies the scale, so wrist speed, stride length and release height are no longer blank |
| Sprint, sled | Recorded only (lens height, athlete distance). These time a crossing and compute no scale |

- **Not changed:** the LiDAR uncertainty (0.06, still unmeasured), every per-lift record, the bar and
  jump trackers. No number moves on a phone without LiDAR.
- **Known cost:** the first take of an open camera waits up to 1.5s at Record for the scan, now on
  the sprint and the sled too. If a timed take ever starts late because of it, drop
  `lidarFloorScan` from that tracker's `startRecording` and the test will say which one.
- **Unproven, same as before:** nothing here has run on a phone. Read `calibration.lidarFloor` on
  the first take of any mode: `scan`, `refusedBecause`, and `ratioTo`.
- `every-native-tracker-asks-lidar.test.ts` reads the dialog directory, so a ninth tracker is held
  to it the day it is written.

**THE "95% FOR ANYONE, FIRST TRY" BUILD, 2026-11-25 (no filming).** Scott: point and shoot, no
second phone, no square on the floor, a 5'1" or a 6'6" athlete, 0.5x stays the default. Five
pieces, in order:

1. **LiDAR is the fourth camera system** (`AvLidarFloorScan`, `client/src/lib/lidar-floor-ruler.ts`).
   At Record, on a LiDAR phone, about a second of depth on the floor gives the lens's height above
   it. Then gravity and the ankles give the athlete's distance, and that distance gives a ruler on any
   lens. It votes as `source: "lidar"`. Overwatch holds it to the plate's rules: it must agree from both
   ends, and a lone LiDAR read steps out (`blendTrace.lidarSteppedOut`). The first take of an open
   camera pays for the scan; later sets reuse it. No LiDAR, no floor or a timeout leaves the take as
   before. **Read `calibration.lidarFloor` first on the next take**: `scan.cameraHeightM` (tape the
   tripod's lens height once to check it), `refusedBecause`, `distanceM` and `ratioTo` (every other
   ruler over LiDAR's). **Its uncertainty 0.06 is unmeasured**, and the first sensor-paired takes set it.
   Unproven on a phone: the depth camera's frame orientation (native landscape assumed) and whether
   the filming format comes back unchanged after the scan.
2. **Every stored take replayed as a 5'1" and a 6'6" athlete** (`synthetic-body.test.ts`). The travel
   margin, the 8cm relative rep floor and the smoother's noise were in metres fitted at 75in; they
   scale with `statureRatioToCalibrationAthlete` now (1 at 75in, so nothing on file moved). Worst
   range-of-motion error 23% -> 10%; median 0.07%. Four takes with already-broken tracking stay on a
   shrink-only list. **What it cannot see:** real bodies are not scaled copies, and Vision's error on
   a smaller figure in frame is not modelled.
3. **The detector shown cheap-phone frames** (`scripts/med-ball-detector/degrade_for_phones.py`):
   a softer, noisier, more compressed copy of every training image, and a held-out `val_phone`
   split. Results are in the README under the 2026-11-25 retrain. Distortion correction on the
   ultra-wide is now set explicitly and logged ("distortion correction: on").
4. **A 40 from the finish line** (`client/src/lib/sprint-finish-view.ts`, "Phone at: The finish
   line"). The phone stands on the finish line, off to the side, angled back up the lane, and the
   athlete taps both ends of the line. Finish: the chest crosses the tapped line, which is exact at
   any distance because the lens is in the finish plane. Start: the drive out of the set, by a hinge
   fit. Synthetic, both heights: 3-4ms; with 1.5px noise, 14ms and 95ms, both inside the stated
   uncertainty. **From 40 yards at 0.5x the athlete is about 5px tall**, so `sprintFinishView.startConfidence`
   reads about 0.1. The start is where a real take will be weakest; compare against a stopwatch or
   timing gates first.

**ROUND TWENTY-NINE, 2026-11-24 (set 4 on build 840, 0.5x).** OVR truths (Scott): press 12 reps, the
first 4 set-up, so reps 5-12 (53.47cm, 1.03, 1.57); rows 16 reps, no set-up rep, right 1-8 (53.63cm,
1.02, 1.62) and left 9-16 (49.59cm, 0.91, 1.56); bench 135x8 (37.59cm, 0.78, 1.12).

| Lift | Range as filmed | Mean | Peak | Live after this round |
|---|---|---|---|---|
| Row right | +0.1% | 1.07 vs 1.02 | 2.04 vs 1.62 | -1.45% |
| Row left | +2.6% | 1.23 vs 0.91 | 1.95 vs 1.56 | +0.83% |
| Dumbbell press | **+22.7%** (8 of 8) | 1.32 vs 1.03 | 1.96 vs 1.57 | +22.30% |
| Bench | +32.5% (**4 of 8**) | 0.78 vs 0.78 | 1.12 vs 1.12 | not a ledger row |

- **The press is all scale.** Its concentric lasts 0.52s on the phone and 53.47/1.03 = 0.52s on the
  sensor, so the window is right; every ruler read above the 2.641e-3 the sensor needs (bones 3.18,
  shoulder 4.37, height 4.49, depth 5.60, body memory 3.27). Step: 3D 0.055 -> 0.05. The press now
  reads +2% to +22% on the same build and lens across sets 2-4 (Rule #6 scatter).
- **The bench loses the BODY, not the wrist, at the chest at 0.5x.** File path, 644 of 902 frames
  tracked, 15 dropouts, 7.3s in dropouts, a 0.7-1.3s hole at the bottom of every press; only 13
  frames lacked a wrist, so the wrist floor (0.1) does not reach it. Three bench takes at 0.5x, three
  broken traces. No bench number moved. Next: whether Vision returns no observation or every joint
  under the 0.1 confidence guard on those frames (per-frame body confidence is not in the export).
- **The left row's impossible depth did not repeat** (0.871m, 0.357m on set 3). Step: shoulder floor
  0.24 -> 0.25 (left +2.64% -> +0.83%, right +0.13% -> -1.45%, eighteen-set average 8.94% -> 8.93%).

**ROUND TWENTY-EIGHT, 2026-11-24 (set 3 on build 838, the first build with the 3D pose told its
lens).** OVR truths (Scott): press reps 3-10 (53.76cm, 1.01, 1.53); rows 16 reps with no set-up rep,
right 1-8 (52.20cm, 1.02, 1.65) and left 9-16 (50.29cm, 0.99, 1.61); bench 135x8 (37.08cm, 0.72, 1.01).

| Lift | Range as filmed | Mean | Peak | Live after this round |
|---|---|---|---|---|
| Row right | -1.5% | 1.03 vs 1.02 | 1.86 vs 1.65 | -0.07% |
| Row left | **-19.1%** | 0.95 vs 0.99 | 1.65 vs 1.61 | -17.96% |
| Dumbbell press | +11.8% (7 of 8) | 1.16 vs 1.01 | 1.73 vs 1.53 | +11.53% |
| Bench | **-28.5%** (6 of 8) | 0.63 vs 0.72 | 0.94 vs 1.01 | not a ledger row |

- **The lens fix works.** Depth over bones: bench 1.09x (2.0x on set 2), press 1.59x (1.88x).
- **The bench is a short trace, not a scale.** Its grip measured 162.5 units on sets 2 and 3 alike;
  the shipped scale puts the shoulder landmarks at 0.37m (0.1934 of stature, the 3D skeleton's own
  ratio) and the grip at 0.80m; the scale the sensor "needs" would make the grip 1.12m. The wrists
  sat at a median confidence of 0.23 (0.35 on set 2): the hands are small at 0.5x and the travel
  under-reads. The plate (box 0.425 of the grip) was correctly refused by round 27's rule. No bench
  number moved: a scale step would push the wrong way. Next: the bar point at low wrist confidence.
- **The left row's depth is impossible.** Median wrist depth 0.357m (0.331m on set 2), the ruler
  3.0x under the bones. Dropping a depth reading past 2.5x of its own bones was built and costed: the
  left set 2 went +3.5% -> +9.3% and three older as-filmed replays moved, so it was reverted. Not
  tried again without per-wrist depth in the export.
- Steps: row `biacromialToleranceFraction` 0.25 -> 0.24 (16 sets 9.90 -> 9.89%), press
  `body3DCorrectedUncertainty` 0.06 -> 0.055 (9 sets 8.17 -> 7.99%). Peak velocity still reads 10-15%
  high on the rows and the press.

**ROUND TWENTY-SEVEN, 2026-11-24 (set 2 of the rows, the dumbbell press and the bench on build 836,
the first round at 0.5x).** OVR truths (Scott): press reps 3-10 (53.45cm, 1.01, 1.53); row rep 9 is
setup, so reps 1-8 right (44.04cm) and 10-17 left (42.67cm); bench 135x8 (36.58cm, 0.73, 1.05).
Every take carried its skeleton (the round-26 trace-file fix held).

| Lift | Range as filmed | Mean | Peak | Live after this round |
|---|---|---|---|---|
| Row right | -0.5% | 0.90 vs 0.88 | 1.66 vs 1.39 | -0.61% |
| Row left | +4.3% | 0.97 vs 0.84 | 1.65 vs 1.37 | +3.51% |
| Dumbbell press | +2.2% | 1.06 vs 1.01 | 1.60 vs 1.53 | +2.02% |
| Bench | **+75%** (6 of 8, 18 dropouts) | 1.44 | 2.15 | +17.84% |

- **BUG, fixed (native): the 3D pose was never told the lens.** `VNDetectHumanBodyPose3DRequest` ran
  on a handler with `options: [:]`, so Vision assumed a lens. At 0.5x the depth ruler (wrist depth x
  2 tan(fov/2)) read 1.94x on the bench and 1.90x on the press while the 3D bones stayed within 3%.
  The 3D request now gets its own handler with `.cameraIntrinsics` from the format's field of view
  (live path: the active format; file path: the field of view remembered by recording path).
  `the-3d-pose-is-told-the-lens.test.ts`. Read `depthRulerScale` against `body_3d` on the next 0.5x
  take: they should agree within ~10%. No depth uncertainty is refit until that take exists.
- **BUG, fixed (shared rule): the disc bypass let an undersized plate in.** A near-square plate box
  skipped the plate-to-grip check entirely; the bench's was 0.333 of the grip (floor 0.45), boxed at
  0.55 of its true size, so the scale doubled. The bypass now excuses a disc for reading too BIG,
  never too small (`plateTooSmallForItsGrip`). Ledger rows carry `plateToGripRatio` and the replay
  re-judges it. Bench +75% -> about +19.7% before the step. Likely mechanism: perspective (the plate
  sits nearer or further than the hands at 0.5x).
- Steps: bench `body3DCorrectedUncertainty` 0.35 -> 0.3 (8-set average 7.98 -> 7.76%), press 0.065 ->
  0.06 (7.89 -> 7.71%), row `depthRulerUncertainty` 0.6 -> 0.55 (14 sets 9.87 -> 9.85%).
- Open: the bench's 2 lost reps and 18 dropouts at 0.5x; peak velocity reads 15-20% high on every
  lift this round.

**ROUND TWENTY-SIX, 2026-11-24 (upper body on build 834, not shipped). Shorts on, and a jacket on
purpose to hide the wrists and elbows.** Row 70lb x8 a side (right first: OVR reps 1-8 right, 9-16
left), dumbbell shoulder press 30lb x8 (the OVR's 10 reps: skip the first 2, setup), bench 135x8.

| lift | Forge as filmed | OVR | error | step |
|---|---|---|---|---|
| Row right range / mean / peak | 46.2 / 1.07 / 1.86 | reps 2-8: 45.65 / 0.95 / 1.56 | +1.2% / +13% / +19% | shoulder floor 0.24 -> 0.25 (right +1.20 -> -0.30%) |
| Row left range / mean / peak | 45.2 / 1.29 / 2.18 (7 of 8) | reps 10-16: 41.08 / 0.89 / 1.40 | +10.0% / +44% / +56% | same step (left +10.03 -> +7.98%); row average 11.34 -> 11.11% |
| Press range / mean / peak | 18.2 / 0.27 / 0.40 | reps 3-10: 52.93 / 0.97 / 1.41 | -66% / -72% / -72% | 3D pose 0.06 -> 0.065 (18.20 -> 18.28cm); press average 8.53 -> 8.71% (reported per Rule #7) |
| Bench range / mean / peak | 35.4 / 0.55 / 1.29 (7 of 8) | 36.07 / 0.74 / 1.07 | -1.9% / -26% / +21% | depth ruler 0.10 -> 0.105 (-1.86 -> -0.73%); bench average 6.58 -> 6.31% |

- **Bugs fixed:** (1) on a one-arm lift the torso-stillness anchor no longer includes the working
  shoulder: the left row lost 126 of 259 hand points to it (hips unseen, anchor = two shoulders), which
  is the +44% mean. (2) `captureDeviceInfo.lens` read only the opening lens, so a 0.5x tapped after
  opening recorded as "wide"; it reads the last lens, with `lensSwitches` and `zoomFactor`. (3) The
  "Tracked N reps on a set prescribed at M" toast is gone (Rule #1: a plausibility finding stays in the
  report). (4) "about 1x SHORTER" reads as a percentage under 1.5x. (5) The AI form check's frame grab
  retries once and its failure says the clip is saved ("Could not load video" read as a lost video).
  (6) Overwatch's learning replay now follows the phone (plate only where the phone admitted one, the
  bones' vote, the ledger's own replay) and carries its measured plate miss per take, so all 8 recorded
  takes teach; the 11-23 RDL "adopt" was an artifact of the old replay and is gone.
- **The press is a hand-tracking fault, not a scale one.** Under the jacket 133 of 449 frames had
  wrists under the floor; the hand point moved about a third of the real path, mostly sideways in the
  image. The dumbbell detector never held a lock (41 breaks on low confidence). Not a ledger row.
  Next: one frame of the press to see what Vision called a wrist.
- **The bench plate did not stand in for the hidden hands** (`barPointFromEquipment` 0 with the plate
  locked 344 frames), because its offset to the hand point spread 0.43 grips against the 0.25 gate --
  the hand points themselves were the jacket's guesses. The plate box is 0.60 of its size (squat 0.52,
  RDL 0.51 yesterday): one screenshot of a plate frame is what decides whether that is the detector.
- **Body memory:** the press taught plausible bones (upper arm 0.43m, femur 0.45, shin 0.48); the bench
  taught bones about twice too long (shin 1.12m, torso 1.30m, supine). Recorded, not tuned.
- **Open:** the export carries no body skeleton (`bodyWitnessTrace`) for the press, the bench, and most
  of 11-23's sets; only the first set of each lift has one. Not yet traced.


**ROUND TWENTY-FIVE SET 4, 2026-11-23 (filmed on build 834, from behind; not shipped).** OVR reps
2-6 on the box jump. All three counted right (squat 5/5, RDL 8/8, box jump 5/5 with the setup jump
set aside as short of the box).

| lift | Forge as filmed | OVR | error | step |
|---|---|---|---|---|
| Squat range / mean / peak | 78.8 / 0.85 / 1.22 | 30.0in (76.2) / 0.85 / 1.21 | +3.4% / 0.0% / +0.8% | depth ruler 0.2 -> 0.22 (replays +4.13 -> +3.85%; set 3 also closer) |
| RDL range / mean / peak | 69.4 / 1.01 / 1.62 | 25.2in (64.0) / 0.95 / 1.61 | +8.4% / +6.3% / +0.6% | 3D pose 0.155 -> 0.15 (+8.30 -> +8.16%) |
| Box jump rise / mean / peak | 68.0 / 1.49 / 2.82 | 27.2in (69.1) / 1.476 / 2.84 | -1.6% / +0.9% / -0.6% | height ruler 0.05 -> 0.055 (about -2.4 -> -2.0% on today's record) |

- **The first RDL take on which the remembered bones voted** (2 limbs, uncertainty 0.08, +10.2% of
  the scale the OVR requires). They carried most of the weight. The ledger now records a vote that
  happened on the phone (`bodyModelVotedAsFilmed`) so the as-filmed replay reproduces 834's scale.
- **Open, not fixed: the held last rep of an RDL reads fast.** Rep 8 on set 3 (1.31 vs 0.90) and set
  4 (1.23 vs 0.86) is the rep held about 2s at the top. Its window is 0.567s where the OVR implies
  about 0.70s: it starts ~0.1s after the real bottom (low-confidence samples at the bottom of the
  pull, one marked lost) and the rest rule ends it while the bar is still rising slowly
  (`closeSpeedFraction` 0.12; other reps 0.02-0.06). A sealed take cannot replay this rule, so no
  change was guessed. Next: replay `restArrivalAfterPeak` on these two traces from the fixture.
- **Open, not fixed: box jump set 4 has numbers and a clip and no stored trace**
  (`traceAbsentBecause: no_trace_stored`, live analysis path, 610 samples measured). Its save landed
  at 20:55:46 (200) and its clip at 20:55:49 (201). The other live-path jumps today kept their
  traces, so the path alone is not the cause. Not reproduced; the next export with a traceless take
  should be read beside the debug console's SAVE lines for that set.
- **Squat scatter across today's four sets:** -0.2, -3.5, -4.7, +3.4% as filmed (height ruler at
  0.14-0.15). Rule #6: the steps chase a spread about as wide as the bias.

**ROUND TWENTY-FIVE SET 3, 2026-11-23 (filmed on build 833, from behind; fixed and NOT shipped,
on Scott's word "fix those now but don't ship").** OVR reps 2-6 on the box jump.

| lift | Forge as filmed | OVR | error | after set 3's step |
|---|---|---|---|---|
| Squat range / mean / peak | 73.1 / 0.83 / 1.18 | 30.2in (76.71) / 0.83 / 1.22 | -4.7% / 0.0% / -3.3% | range about -3.9% (height ruler 0.15 -> 0.16) |
| RDL range / mean / peak | 67.2 / 1.05 / 1.64 | 24.5in (62.23) / 0.89 / 1.56 | +8.0% / +18% / +5.1% | replays +11.79% (3D pose 0.16 -> 0.155; +11.91% on today's pipeline, body memory voting) |
| Box jump rise / mean / peak | 74.4 / 1.50 / 3.05 | 27.96in (71.02) / 1.506 / 2.89 | +4.7% / -0.4% / +5.5% | rise about +3.3% (height ruler 0.06 -> 0.05) |

- **RDL set 3 arrived in the second export with `hasVideo: false`, and THAT is the bug Scott saw.**
  The clip uploaded (201 at 20:15:33); the set saved at 20:16:08 without it. The camera dialog hands
  a take up twice (numbers, then the clip's url), its analysis finishes after the athlete has left
  the screen, and the workout screen's save queue only advanced on an `onSettled` passed to
  `mutate()`, which TanStack skips once nothing is mounted. So the first save went and the one
  carrying the url waited in `pendingSaveRef` forever. The queue now advances on the `mutateAsync`
  promise (`a-save-queue-outlives-the-screen.test.ts`, the library premise driven on the real
  MutationObserver, mutation caught). That clip is on the server, unattached; it is in the Video Bank.
- **The RDL's remembered bones read +13% on set 3**, the first RDL set where they sat further from
  the sensor than the blend (they were closer on the three before). They vote on the RDL now, so
  the take replays +11.9% rather than the +8.0% the phone showed. Recorded, not tuned (a learning
  model). RDL standing 6.50% -> 6.92% over 15 sets.
- **The ledger now replays what the phone does on two things it could not see.** Each back squat
  row carries its grip-loosened shoulder ruler (`shoulderGripFloorFraction`, 0.34-0.56 as filmed,
  where the replay had stated the bare 0.2 floor), and the RDL rows carry the body memory's reading
  (`bodyModel`), which votes on the RDL since set 2. Squat average over its sets 3.57 -> 2.78%
  (16 sets); RDL 7.32 -> 6.50%. The sealed squat rows now read centred (lean about +1%): the older
  side-on takes high, today's three from-behind takes 3-4% low.
- **The box ruler was named "plate".** The jump dialog handed the box in under the plate's name;
  every diagnostic renamed it except `scaleBlend`, so the export named a plate on every box jump.
  It is `"box"` now (`isKnownSizeObjectRuler` keeps the plate's two rules on it on purpose).
- **The rectangle detector put the box top about 1.0m up on a 0.61m box on all three of today's
  sets** (`boxTopFromDetectorM` 0.986 / 0.977 / 1.022, uncorroborated), so the box ruler read
  35-40% low and stepped out of the vote each time. No number moved for it; the detector is
  finding something else from behind. Next: the frames.
- **Drive window ends read between frames** (`client/src/lib/turning-point.ts`, at most half a
  frame): the jump's rise-to-apex window and the bar's drive window. 31 of 67 stored bar takes move,
  none by 0.03 m/s or more.
- **A walk-by hole of 10+ frames holding a quarter of a rep starves it**
  (`SAMPLE_STARVED_LONG_GAP_MULTIPLE`): set 2's rep 4 (0.634s, 42% of its 119cm) is out of the set
  now, as rep 7 already was; one 11-10 press rep goes with it.
- **Overwatch has no record on jumps**: the box comes from the rectangle detector, not the CoreML
  object tracker, so there is no lock for overwatch to judge. Recorded, not built.
- **The squat's plate was boxed at 0.52 of a plate's size again** (61.7 against 119.2px) and
  refused. Labelled images of a plate from behind are what fix it.

**ROUND TWENTY-FIVE SET 2, 2026-11-23 (build 833, every set-1 fix live, still from behind).** OVR
reps 2-6 on the box jump. For the RDL, Scott had someone walk behind him twice on purpose.

| lift | Forge as filmed | OVR | error | after set 2's step |
|---|---|---|---|---|
| Squat range / mean / peak | 71.5 / 0.78 / 1.09 | 29.6in (75.18) / 0.77 / 1.12 | -4.9% / +1.3% / -2.7% | range about -4.2% (height ruler 0.14 -> 0.15) |
| RDL range / mean / peak | 72.5 / 0.98 / 1.58 | 25.2in (64.01) / 0.83 / 1.39 | +13.3% / +17% / +14% | scale about +5.0% (the body memory votes) |
| Box jump rise / mean / peak | 70.2 / 1.53 / 2.72 | 25.7in (65.33) / 1.33 / 2.50 | +7.5% / +14.5% / +8.9% | rise about +6.6% (height ruler 0.07 -> 0.06) |

- **The set-1 fixes held on the phone.** Squat mean +1.3% (the stand cut); box jump 5 of 5 with no
  fake jump and no lost one; the jump tracker taught its bones for the first time ("consensus").
- **The walk-bys were absorbed, not refused.** The hands were lost for about half a second twice;
  the gap-filled bottoms made reps 4 and 7 read 119 and 88cm. Rep 4 was flagged an outlier and rep
  7 sample-starved, and the set's range, mean and peak leave both out. All 8 rows kept (Rule #1).
- **RDL: the remembered bones vote now** (`LIFTS_WHERE_THE_BODY_MODEL_VOTES = ["Romanian
  Deadlift"]`, the first lift). On every RDL set with a reading they sat closer to the OVR than the
  blend: 11-20 set 3 -12.8 vs -17.3%, 11-23 set 1 +1.4 vs +7.7%, set 2 +2.2 vs +13.3%. Re-blended
  with them voting: -14.9%, +2.6%, +5.0%. One peer among the rulers, never alone. The sealed
  ledger cannot replay a remembered bone, so the RDL rows there do not show this step.
- **Squat: height ruler 0.15** (as filmed: set 2 -4.9 -> -4.2%, set 1 -5.4 -> -3.7%, average over
  15 takes 3.70 -> 3.53%; the sealed replay reads 3.15 -> 3.57%, the known wide-grip limit).
  Squat set 2's plate: found on 569 frames but boxed at 0.52 of a plate's size, stepped out.
- **Box jump: height ruler 0.06** (a shoulder-floor step to 0.3 gave the same total and costs the
  11-20 sets more). Its rise-to-apex window read short on both sets (5.7%, 5%): systematic, next.
- **Overwatch: 2 of 3 sensor-paired takes on the squat and the RDL.** One more set of each and the
  learner may publish a version (`scripts/overwatch-learn.ts`).
- Ledger rows `2026-11-23-back-squat-set-2`, `2026-11-23-romanian-deadlift-set-2`; fixture
  `ovr-2026-11-23-set-2-export.json`; set-2 case in `round-twenty-five.test.ts`.

**ROUND TWENTY-FIVE, 2026-11-23 (set 1 each, build 827, FILMED FROM BEHIND; Thursday's were more
from the side).** OVR reps 2-6 on the box jump ("Jump Squat"). Bugs first, then one step per lift.

| lift | Forge as filmed | OVR | error | after this round |
|---|---|---|---|---|
| Squat range / mean / peak | 75.2cm / 0.65 / 1.06 | 31.3in (79.50) / 0.75 / 1.12 | -5.4% / -13% / -5.4% | mean 0.74 (stand bug fixed); range about -4.6% (height ruler 0.13 -> 0.14) |
| RDL range / mean / peak | 65.1cm / 0.97 / 1.59 | 23.8in (60.45) / 0.85 / 1.44 | +7.7% / +14% / +10% | range about +5.7% (3D pose 0.2 -> 0.16) |
| Box jump rise / mean / peak (4 jumps kept) | 70.9 avg / 1.55 / 2.84 | 27.6in (70.05) / 1.45 / 2.72 | +1.6% / +7.1% / +3.1% | 5 of 5 jumps now (2 bugs fixed); about +0.7% / +6.1% / +2.2% (height ruler 0.08 -> 0.07) |

- **Squat bug: a stand of a second or more at lockout counted as part of the rep.** Rep 5 reached
  lockout 0.27s after its peak and stood 1.0s before its phase closed; `restArrivalAfterPeak`
  cut a stand of 0.4-1.0s but returned "no cut" once the stand reached a full second, so the
  longer the athlete stood the slower the rep read (0.43 against 0.73). The reporting end now
  cuts it at the arrival too (`cutStandThePhaseEndsIn`); the rep-deciding end is untouched, so
  no rep count moves. Replayed on all 65 stored bar takes: only this squat changes (0.68 -> 0.74).
- **Box jump bug 1: a step down read as a takeoff that never landed.** The foot lifted off the box
  edge cleared the takeoff trigger; the step never reached flight height, so the landing test
  never ran and the tracker stayed "airborne" until jump 5 landed inside that false flight and
  was thrown out as flight_too_long. Settling clearly below the takeoff level is now a step down
  (back to the ground, no rep).
- **Box jump bug 2: a 21.6cm "jump" onto a 61cm box.** A landmark spike in the middle of the step
  down after jump 1. On a box set a landing under half the box is not a box jump
  (`short_of_box`), the same half-box share the box ruler already uses. Two older takes (11-16,
  11-20 set 3) lose a fake -1.1cm jump the same way and now count exactly 5. Every box jump on
  record replayed; nothing else changed.
- **Squat step, height ruler 0.13 -> 0.14.** As filmed (shoulder ruler grip-loosened to 0.375):
  today -5.4 -> -4.6%, average over 14 squat takes 3.61 -> 3.21%. The SEALED replay (shoulder at
  its 0.2 floor) reads the opposite, 2.50 -> 3.15%; on a wide-grip squat read the as-filmed one.
- **RDL step, 3D pose 0.2 -> 0.16.** The 3D torso read 3.987e-3 against the 3.988e-3 the OVR
  requires; the shoulder ruler read +18% at 33.8% weight. As filmed: today +7.7 -> +5.7%, average
  9.36 -> 8.40%. Sealed: 6.55 -> 6.87%, the low takes (11-20 set 2 -5.8 -> -7.5) pay.
- **Box jump step, height ruler 0.08 -> 0.07.** Re-blended: scale x0.991. The rest of its mean is
  the rise-to-apex window, ~5% shorter than the OVR's (0.46s vs 0.49s): next box-jump lever.
- **RDL, next:** its phases read 6-8% shorter than the OVR's on reps 3-7 (window, not scale) and
  its driveOnsetFraction is already 0. From behind, much of the pull runs along the lens.
- **Body memory: NOT wiped.** Squat read 7 remembered bones today (3.40e-3, -4% of the OVR). The
  RDL read only its torso: its 2D bones were taught 0.56/0.78/0.59/0.65m (upper arm) across four
  takes filmed from different angles, never inside the 8% that lets a bone be read. 2D spans
  change with the camera angle; the 3D torso did not. Not tuned (learning model). Open, Scott's
  call: teach the memory from 3D bone lengths instead of 2D spans.
- **The jump tracker now reads and teaches the body memory** (it did neither, so jumps never
  learned a bone). Taught only from a corroborated take, as the bar tracker is.
- **Overwatch is learning, not forgetting.** Today's squat (666 boxes) and RDL (84) are the first
  sensor-paired takes with its per-frame record: 1 of the 3 each lift needs before a version can
  ship (`scripts/overwatch-learn.ts`). The box jump has no CoreML lock (rectangle box detector), so
  nothing to learn there yet.
- **Detector:** the squat's "plate" was a wide flat box at the frame's left edge (aspect 3.3, 0.35x
  a plate's size) and the RDL's a tall narrow one (aspect 0.37, 1.66x): both refused, correctly.
  Read `objectGate` on the next take.
- **The AI is OFF until 2026-12-01: the Anthropic account hit its spending limit** (Render log
  18:49:40, "You have reached your specified API usage limits"). Scott raises it in the console.
  The form check's fallback said "try again with a clearer angle" (Rule #1); it now says the AI
  did not look and the clip and numbers are saved, and both prompts forbid telling the athlete
  where to film from.
- Ledger rows `2026-11-23-back-squat`, `2026-11-23-romanian-deadlift`; fixture
  `ovr-2026-11-23-export.json`; tests `round-twenty-five.test.ts`,
  `the-jump-tracker-learns-limbs.test.ts`, `an-ai-form-check-never-blames-the-angle.test.ts`.


**ROUND TWENTY-FOUR, 2026-11-20 (set 3, build 809, in shorts).** OVR reps 2-6 on the box jump.

| lift | Forge as filmed | OVR | error | after this round |
|---|---|---|---|---|
| Squat range / mean / peak | 81.6cm / 0.87 / 1.33 | 30.9in (78.49) / 0.80 / 1.23 | +4.0% / +8.8% / +8.1% | about +3.2% / +8.0% / +7.3% (height ruler 0.14 -> 0.13) |
| Box jump rise / mean / peak | 70.6 / 1.47 / 2.73 | 26.1in (66.19) / 1.34 / 2.68 | +6.6% / +10.0% / +2.0% | mean about +7.9%, peak +0.1% (height ruler 0.1 -> 0.08) |
| RDL (filmed at 0.5x) | not in the export | 24.1in / 0.91 / 1.58 | -- | waits on the next export |

- **Squat: the window was tried first and REFUSED.** Any `driveOnsetFraction` under 0.01 puts the
  11-09 squat's lockout stand back into rep 5 (0.27 against a flat sensor, spread 0.29 -> 0.52):
  round twelve's fake-fatigue bug. The window cannot go lower until the rest-at-top rule catches
  that stand on its own. So the squat's step is the height ruler, back to 0.13. Sealed ledger:
  squat average 3.31% -> 2.54% over 13 sets.
- **Box jump: its height ruler, 0.1 -> 0.08.** Set 3's box ruler stepped out (box top read 1.00m
  against 0.61m typed) and the height ruler was the lowest voter left. Sums over the three sets
  25.8 -> 21.9 points; set 1's mean pays 1.8.
- **RDL set 3 saved at 20:03:56, four seconds after the export (20:03:52).** It is on the server;
  download the export again. It is the first take at 0.5x: read `captureDeviceInfo.lens`
  (`ultraWide`), the per-rep ranges, and the `ey` plate column beside `y` at each pull's bottom.
- Ledger row `2026-11-20-back-squat-set-3`; fixture `ovr-2026-11-20-set-3-export.json`; test
  `round-twenty-four-set-three.test.ts`.
- Noted, not a defect: at sign-in the phone re-sent ten old App Store transactions and the server
  answered 403 to each ("nothing is sold to this account"; the account is an admin). They stay
  unfinished on purpose, so the account that bought them can still claim them.

**ROUND TWENTY-THREE, 2026-11-20 (set 2 of the same three lifts, build 807, `b0fca605`, round
twenty-two's changes in). The OVR's "Jump Squat" is the box jump; its rep 1 is the set-up jump, so
compare reps 2-6.**

| lift | Forge as filmed | OVR | error | after this round |
|---|---|---|---|---|
| Squat range / mean / peak | 77.8cm / 0.91 / 1.43 | 30.7in (77.98) / 0.86 / 1.36 | -0.2% / +5.8% / +5.1% | mean +2.3% on replay (window 0.02 -> 0.01) |
| RDL range / mean / peak | 57.2cm / 0.89 / 1.49 | 24.0in (60.96) / 0.89 / 1.52 | -6.2% / 0.0% / -2.0% | range -5.8%, peak -1.6%, mean +0.4% (shoulder floor 0.3 -> 0.28) |
| Box jump height / mean / peak | 68.8cm / 1.37 / 2.51 | 71.1cm / 1.45 / 2.80 | -3.3% / -5.2% / -10.3% | about -0.1% / -2.1% / -7.3% (box ruler 0.05 -> 0.07) |

- **Squat (`FITTED_OVERRIDES["Back Squat"].driveOnsetFraction` 0.02 -> 0.01).** The range was right
  and the mean high on both sets (+3.3%, +5.8%): the push window. Replayed: set 2 +4.7 -> +2.3%,
  set 1 +3.3 -> +2.2%, reps and range unmoved. Cost: the 11-09 take (already low from its lockout
  stand) goes -15.3 -> -20.8%. 0 is the next step. Peak +5.1% left for the next take.
- **RDL (`biacromialToleranceFraction` 0.3 -> 0.28).** The scale is a weak lever here: most of
  set 2's short range is reps 1, 3, 6 and 8 reading 7-12cm short (rep 6 48.8 against 60.5cm) while
  reps 2, 4, 5, 7 sit inside 2%. That is tracking on those pulls, open. Ledger: the RDL rows that
  read low move up about 0.5 (10-04 -2.92 -> -2.49, 10-05 -9.72 -> -9.24, 11-16 -1.22 -> -0.72);
  the high ones move up too (10-29 22.50 -> 22.91, 11-16 set 2 18.72 -> 19.34).
- **Box jump (`FITTED_OVERRIDES["Box Jump"].boxRulerUncertainty` 0.05 -> 0.07, its first entry).**
  The box ruler (typed box height over the box top) was corroborated by the detector on set 2
  (0.648m against 0.61m typed), joined the height ruler's cluster and, stated at 0.05, pulled the
  scale to 3.33e-3 where set 1 shipped 4.35e-3 from the same spot. Re-blended at 0.07: 3.44e-3. Set
  1 is unchanged (its box ruler stepped out). Estimated by re-blending, not replayed; the next box
  jump is its test.
- **Body memory is learning.** Squat set 2 (build 807) read 3.54e-3 from the remembered bones
  against the 3.70e-3 the blend shipped (-4.5%); on set 1 the stale 3mm bones read 1.47e-5. RDL
  wrote no reading this set. Not tuned (a learning model).
- **Leg visibility.** Set 2 recorded it: squat knees 1047 of 1066 frames at 0.85, ankles 1043;
  RDL knees 775 of 819, ankles 765. Set 1 (build 797) had no field.
- **RDL short pulls: the export now carries the witness to settle them.** On reps 1, 3, 6 and 8
  the hands' bar point (and the body witness's wrist) bottomed 7-12cm short; the plate was locked
  on 677 frames but no per-frame plate position reached the export. Every trace point now carries
  `ey`, where the earned plate put the bar on that frame (`EquipmentOffsetLearner.implied`,
  recorded, never used). Next RDL: compare `ey` with `y` at each pull's bottom. If the plate
  reaches the depth the hands miss, the fix is a disagreement rule under overwatch, not a constant.
- Ledger rows `2026-11-20-back-squat-set-2`, `2026-11-20-romanian-deadlift-set-2`; fixture
  `ovr-2026-11-20-set-2-export.json`; test `round-twenty-three-set-two.test.ts`.

**ROUND TWENTY-TWO, 2026-11-20 (build 797, `4ea0fa5d`; Back Squat 135x5, Romanian Deadlift 135x8,
Box Jump x5 onto 24in). Filmed in sweatpants: Scott, "it couldn't see my legs unless they were
bent, and no ankle". OVR reading rule (Scott): the OVR calls the box jump "Jump Squat" and its rep
1 is the set-up jump -- compare its reps 2-6. Forge skipped the same jump and counted 5.**

| lift | Forge as filmed | OVR | error | after this round |
|---|---|---|---|---|
| Squat range / mean / peak | 77.8cm / 0.95 / 1.41 | 31.3in (79.5) / 0.92 / 1.43 | -2.1% / +3.3% / -1.4% | -1.55% / +3.9% / -0.8% (height ruler 0.13 -> 0.14) |
| RDL range / mean / peak | 59.5cm / 0.91 / 1.60 | 23.5in (59.7) / 0.90 / 1.49 | -0.3% / +1.1% / +7.4% | peak 1.51, +1.3% (peak cap 1.75 -> 1.66) |
| Box jump rise / mean / peak | 70.4cm / 1.42 / 2.92 | 72.0cm / 1.47 / 2.89 | -2.1% / -3.3% / +1.0% | no constant (see below) |

- **RDL: the best range on record (-0.3%).** Every rep's peak sat at the 1.75 cap; the OVR's own
  peak/mean on this set is 1.60-1.74, average 1.66. The replay reproduces the phone at 1.75 exactly
  and reads 1.51 at 1.66; the 11-16 set 1 RDL goes +6.6% -> +2.4%.
- **Squat: the height ruler sat lowest again** (3.489e-3 against ~3.80e-3 required) and carries
  most weight. 0.14 is one notch. The mean is high from a push window ~3% short, not scale -- the
  next squat lever is the window, not another ruler step. The sealed ledger replay reads the
  squats about a point HIGHER at 0.14 because it knows the shoulder ruler only at its 0.2 floor; as
  filmed (grip-loosened to 0.44-0.47) they read LOW. Read the as-filmed blend, not the sealed one,
  on a wide-grip squat.
- **Box jump: no constant moved, and why.** Four of five jumps read mean and rise within +-3.5%;
  without jump 1 the set reads mean +0.3%, rise -0.3%. Jump 1 (OVR rep 2, right after the set-up
  jump) placed its takeoff early (push 28.3cm against 33-39), and the box correction shrinks only
  the part after takeoff, so more of its rise was shrunk (uncorrected, all five rise 77.7-82.1cm).
  That is a rule in jump-tracking.ts, no box-jump setting reaches it, and the harness cannot replay
  the jump's push (no countermovement in a replay). The height-ruler step was costed and REFUSED:
  the box ratio grows with the scale, so only the ~28cm push moves and the take's total error does
  not drop. Next jump: read `concentricRiseCm` per rep -- a short one next to a long rise is this.
- **Body memory: plumbing found and fixed; accuracy left alone.** The squat's reading was 1.47e-5
  against a scale of 3.7e-3 (250x): its stored bones were still the 3mm unit-error ones of 11-16,
  which clear only when a take teaches. `scaleFromKnownLimb` now ignores a stored bone outside
  0.08-1.3m. Today's taught bones read 1.2-1.9x long (shoulders 0.69m where the shoulder ruler
  reads the same span as 0.39m): the 95th-percentile span picks up landmark jumps. Self-consistent
  (taught and read the same way), so the scale it gives back is not biased by it, and it is a
  learning model -- recorded, not tuned.
- **Sweatpants: `calibration.legVisibility` on every bar take from this round** -- per hip, knee
  and ankle, the frames it cleared the limb measurement's visibility bar and Vision's median
  confidence. Measures only. Today: ankles seen on 154 of 885 squat frames and 42 of 565 RDL
  frames (`noseToAnkleFrames`). Compare a take in shorts against one in sweatpants before letting
  it gate anything.
- **"The operation is insecure."** after the RDL: the AI form check loads the uploaded clip into
  an offscreen video and reads frames back, and with no `crossOrigin` the phone's canvas is
  tainted. Fixed in video-frames.ts, video-watermark.ts and extract-video-frames.ts;
  a-video-made-in-code-is-cross-origin.test.ts.
- Ledger rows `2026-11-20-back-squat` and `2026-11-20-romanian-deadlift`; fixture
  `ovr-2026-11-20-export.json`; test `round-twenty-two-squat-rdl-box-jump.test.ts`.


**Round twenty-one, 2026-11-17 (set 3 on 781):** bench's low-visibility wrist floor 0.1 (its own; the hands
at the chest read 0.12-0.20 and every bottom was dropped), press peak cap 1.5, row shoulder floor 0.24. The
row's left reads high and the right low on all three sets: per-side depth, next.

**Round twenty, 2026-11-17 (set 2 on 781):** press 3D 0.06 (every press set closer); row shoulder floor
0.23 (left closer, right one point further; the sides need ~1.9x different scales, which is perspective,
not a constant -- do not chase it with the shoulder floor past 0.25). Bench set 2 lost to a dropped 409
replay -- fixed in the queue (queued-save-rebase.ts), never dropped again.

**ROUND NINETEEN, 2026-11-17 (build 772; bench, dumbbell shoulder press, single-arm dumbbell row
both sides). TWO BUGS FIRST, THEN ONE CHANGE PER LIFT.** OVR reading for this round (standing,
Scott): the press's first three OVR reps are set-up; the row's OVR rep 9 is set-up; the OVR labels
our Single-Arm Dumbbell Row "Pendlay Row"; **right arm is always first from now on: OVR reps 1-8 are
the right arm, 10-17 the left.**

| lift | as filmed (build 772) | after round nineteen | what moved it |
|---|---|---|---|
| Row right range (vs OVR reps 2-8) | -20.7% | +0.8% | grip bug fixed, shoulder floor 0.22 |
| Row left range (vs OVR reps 11-17) | -12.1% | +6.8% | same |
| Dumbbell press range | +9.1% | +6.9% | 3D-pose uncertainty 0.12 -> 0.08 |
| Dumbbell press peak | 2.00 vs 1.59 | 1.83 | peak cap 2.0 -> 1.6 (the sensor's peak/mean is 1.56) |
| Bench range | -23.5% | -15.3% | depth 0.15 -> 0.10, 3D pose 0.25 -> 0.35 |
| Reps (row R / row L / press) | 7 / 7 / 7 of 8 | 8 / 8 / 8 | `trimOversizedLeadIn` |

- **BUG 1, 7 OF 8 ON ALL THREE: the first rep was glued to the lead-in.** The row's first pull
  starts from a dead hang lower than every later bottom; the press's first press runs out of the
  clean. One upward phase 2-3.5x the median, and the oversized-edge test (`isEdgeRackArtifact`,
  `edgeOversizedAmplitudeRatio` 1.6) deleted it. `trimOversizedLeadIn` (bar-tracking.ts) keeps
  the phase's last rep of travel from its slowest point, only when every gate counts BELOW the
  logged reps -- the 10-02 Pendlay pickup (one too many) still goes. The trimmed rep is counted,
  keeps its row, and leaves the set's aggregates (`windows.leadInTrimmed`): on the row it starts
  mid-pull and would read 1.57 m/s. Also recovered: the 10-30 press set 3 (8 of 8) and the 11-10
  left row (6 of 8). NOT recovered: the 10-30 press sets 1 and 2.
- **BUG 2, the row's scale: a one-arm lift was judged by a two-hand grip.** `gripWidthPxFromFrames`
  measured the working wrist to the braced wrist and the shoulder ruler read that as a grip far
  too wide, loosening itself to 0.44-0.46 (`gripForeshorteningFloor`) and handing the blend to the
  low 3D bones. `gripForRulers` is null on a unilateral lift, in the shoulder ruler and the
  plausibility yardstick (av-bar-tracker-dialog.tsx).
- **The row's ledger truth is OVR reps 2-8 / 11-17**, because the phone's reported range was over
  pulls 2-8 (pull 1 was the deleted one). From the next take the count includes pull 1, but its
  range is the trimmed one and leaves the set's number, so reps 2-8 stays the comparison.
- **Bench found no plate candidate at all today** (all rulers low, -23.5%). Not investigated;
  the next bench should be read for `objectDetection.candidatesSeenOfClass` first.
- **Body memory stored bones 1.4-2.6x too long on bench and press** (`calibration.bodyModel`).
  Recorded, not tuned (it is a learning model and does not vote).
- Averages over every set on record: bench 7.98 -> 7.37 (6 sets), press 14.08 -> 11.13 (5), row
  15.28 -> 14.23 (6). Next steps if the next take reads the same way: press 3D 0.06, row shoulder
  floor 0.25.


**ROUND EIGHTEEN, 2026-11-16 EVENING (build 769; squat, RDL, box jump). SET 1 OF EACH WAS ON 764,
SET 2 ON 769, AND SCOTT'S RULE IS NOW WRITTEN DOWN.** Read `calibration.liftRecord` to tell the
builds apart: the set-1 takes carry the RDL's old 2.0 cap, the squat's uninterrupted-read field is
absent and the box jump refuses landings as floating, all three fixed in 769. Compare set 2 only.

| lift (set 2, build 769) | Forge | OVR | error as filmed | after this round's fix |
|---|---|---|---|---|
| Back squat range | 72.9cm | 29.6in (75.2) | -3.1% | -2.5% (height ruler 0.12 -> 0.13) |
| Back squat mean / peak | 0.82 / 1.16 | 0.81 / 1.21 | +1.2% / -4.1% | +1.8% / -3.6% |
| RDL range (7 pulls) | 75.7cm | 24.3in (61.7) | +22.7% | +18.8% (shoulder floor 0.2 -> 0.3) |
| Box jump mean / peak / rise (5 jumps) | 1.51 / 2.73 / 69.5cm | 1.46 / 2.87 / 68.8 | +3.4% / -4.6% / +1.0% | peak about -1.3%, estimated (peak through takeoff) |

- **RULE #7 (CLAUDE.md): one fix per lift per take, every take, toward the OVR, even .001.** The
  5+ sets gate of 2026-11-11 was a session's rule, not Scott's, and is cancelled; the ledger replay
  of earlier takes is reported in each override's evidence, never a veto.
- **RDL 7 vs 8: Scott did 7 and logged 8.** Forge's rep 1 is the pickup off the floor (1.5s at
  0.55 m/s, already marked sample-starved and out of the range). The count-trim keeps what is
  logged; replayed with 7 logged it reads the 7 pulls. Log the reps actually done.
- **RDL set 2 is a scale fault on every rep (1.24-1.31x the sensor)**, both voters high, filmed
  head-on with `axisForeshortening` 1.528 against set 1's 1.003 and the hands travelling 13% further
  than the shoulders in the image. One take; the next RDL says whether it repeats.
- **Box jump: Forge saw the setup jump and did not count it**, like the OVR; its one extra "jump"
  (1.6s after a landing, flagged as a glitch) is the step down. The fix reads the peak through one
  sample past takeoff, where the hip is fastest (rep 6 read 2.33 against its own trace's 2.80 and
  the OVR's 2.86). Not replayable from an export; the next take is the test.
- **The body memory had never learned anything usable** (`46a29447`): the bar dialog taught each
  bone from landmarks already multiplied by the scale and multiplied again, so it stored an upper
  arm of 3mm and could never give a scale back. Fixed; a bone outside 0.08-1.3m is not stored and
  the bad ones clear themselves. Per Scott it is a learning model: it never blocks and is not tuned
  for its early accuracy.
- Ledger rows `2026-11-16-back-squat-set-2` and `2026-11-16-romanian-deadlift-set-2`; the earlier
  squat and RDL rows re-pinned at the new settings (squat average 2.1% -> 2.5% over 9 sets, RDL
  6.6% -> 5.8%). Witness memory re-recorded.

**ROUND SEVENTEEN, 2026-11-16 (build 764; squat, RDL, box jump only). TWO OF THE THREE "FAR OFF"
READS WERE NOT CALIBRATION, THEY WERE TAKES CUT SHORT.** Scott: "Why are we so far off again? ...
the next Monday we start at square 1." Checked first: every per-lift number is in the build
(`calibration.liftRecord` on each capture: squat height 0.12 / window 0.02 / smoothing 130; RDL
depth 0.6 / window 0). Nothing was lost between updates. What the three takes read:

| lift | Forge | OVR | error | cause |
|---|---|---|---|---|
| RDL range | 64.0cm | 24.7in (62.7) | +2.0% | the best RDL on record |
| RDL mean | 1.01 | 0.97 | +4.1% | |
| RDL peak | 1.99 | 1.66 | +19.9% | 7 of 8 reps capped at 2.0x their mean |
| Squat | 2 reps of 5 | 5 | - | file read interrupted when the app left the screen |
| Squat range (2 reps) | 71.1cm | 76.6 | -7.2% | height ruler 14% low at 71% of the blend |
| Box jump | 2 jumps of 5 | 5 | - | every landing refused as "floating above the box" |
| Box jump net rise (replayed) | 66.8cm | 67.3 | -0.8% | once the five landings are counted |

**THE BODY IS REMEMBERED PER ATHLETE, PER LIFT (same day; `shared/athlete-body-model.ts`).**
Scott: "it should learn my height and my limb length and continue to get more accurate not
starting over each week" / "do them all, what if a shin is hidden?" `users.bodyModel` existed and
was EMPTY on every account: its only teachers were a plate-only, gravity or tape scale, and no
take was ever scaled that way. Now any take whose other rulers agreed ("consensus", the model
itself never among them) teaches every bone it can see into `bodyModel.byLift[exercise]`, a
median over up to 25 takes. On a later take of that lift every remembered, visible bone gives a
scale and the middle one is the model's reading (`calibration.bodyModel` in every export).
**It records on every take and votes on none yet** (`LIFTS_WHERE_THE_BODY_MODEL_VOTES` is
empty), because measured on the 22 paired takes with bone spans: taught by the phone's own
scales it made the 11-16 RDL worse (+2.0 -> +7.0%, its teachers the 11-09 takes) and a dumbbell
press worse, one bench better; taught by the sensor's scale (the ceiling) it reads Pendlay 8.1 ->
4.0%, dumbbell press 15.3 -> 6.7%, squat and RDL level, barbell press worse (4.1 -> 5.9). A
remembered body caps the bad takes; it does not reach the sensor alone, and bad teachers are
repeated. A lift is added to the voting list when its recorded `calibration.bodyModel.scale`
sits closer to the sensor than the blend across its sets. Bones are the 2D 95th-percentile span,
so the per-take pixel reading (3-5%) is the floor. Not run on a phone or against Postgres here.

**SESSION LOG, 2026-11-16, in order (what was done, so nothing is re-derived):**
1. Read the export: squat `readerStatus failed / Operation Interrupted`, 512 frames of a 33s clip;
   box jump `jumpEvents` four `flight_too_long` behind `floating_above_box`; RDL clean.
2. Box jump: landing-gate slack as a share of the box. 0.5 fixed today's take and still lost jumps
   on 11-05 x2 and 11-09 replayed gate-on (3/5, 0/5, 2/6); 1.0 counts all four the same both ways.
3. Squat: `runPoseAnalysis` resumes a failed reader at the last frame once the app is active
   (compiled in run 765; not yet run on a phone).
4. RDL: `maxPeakToMeanRatio` 1.75 (sensor peak/mean 1.62-1.73 on four paired sets). Smoothing
   250/330ms swept, inconsistent, not used.
5. Ledger rows `2026-11-16-back-squat` (as filmed -7.2%, live replay -1.5% because a sealed row
   knows the shoulder ruler only at its floor) and `2026-11-16-romanian-deadlift` (+2.0%); ground
   truth for all three; fixture `ovr-2026-11-16-export.json`; standing squat 9 sets 2.09%, RDL 9
   sets 6.58%.
6. Why takes differ: within one take the rulers disagree 20-40% and the mix changes (plate absent,
   then 74% of the blend, then 0% across three RDLs). Bones per lift are steady (squat upper arm
   0.289-0.295m, shin 0.42-0.46m across squat and RDL); across lifts they are not (bench shin
   0.55-0.74m).
7. Body memory built per lift, all bones, recording only (see above and CLAUDE.md for how a lift
   is switched on). Shin-only was built first and dropped on Scott's word and on the data.
8. `self-training-video-upload.test.ts` followed the other session's rename to
   `coachMayUseOwnTools`. Version 1.0.2.
Open after today: RDL rep 8 (1.52 against 0.95 on a 0.45s window); the squat's height ruler 14%
low at 71% of the blend; the stray sixth "jump" at the end of the 11-16 clip (10.5cm, drawn as a
chip); no ledger rows for 11-09; the body memory's save path not run against Postgres.

Fixed this round, one per lift:
- **Squat: an interrupted file read is resumed** (`AvBodyTrackingPlugin.swift`, `runPoseAnalysis`).
  iOS takes the decoder from an app that is not on screen; the reader failed 15.6s into a 33s clip
  and the partial read was reported as the take. It now waits for the app to return, reopens at
  the last frame read and finishes the clip. `recording.readerResumes` counts it. **Not tested on
  a phone** (no Swift test target here; `verify_build` compiles it). The numbers still cannot
  appear while the app is away: iOS does not let the decoder run then. They finish when Forge is
  reopened.
- **Box jump: a landing on the box is a landing** (`jump-tracking.ts`,
  `LANDING_ABOVE_BOX_FRACTION_OF_BOX` 1.0, one box height; every paired box jump on file is replayed gate-on and gate-off by `every-paired-take-still-counts-its-reps.test.ts` and must count the same). The gate allowed 5cm above the typed box; real
  landings read 3-8cm above it (nearer the lens), stayed "airborne" until the step-down and were
  thrown out as too long a flight. Replayed: 5 of 5, net rise 66.8 against 67.3.
- **RDL: its own peak cap, 1.75** (`FITTED_OVERRIDES`). The sensor's peak over mean on an RDL is
  1.62-1.73 on all four paired sets; Forge was reporting the 2.0 cap. Peak +19.9 -> +6.6% today,
  +29.8 -> +18.6 and +19.0 -> +13.9 on the two 11-05 sets; 11-09 set 1 goes -11 -> -20 (its mean
  is 26% low on a scale fault).

Standing after this round (range of motion, all sets): squat 9 sets avg 2.09%, RDL 9 sets avg
6.58%. **Last Monday's RDL (11-09 set 1) read -25%; today's read +2%.** Not changed and why: no
scale setting moved (the all-sets rule; the sweep finds no step that lowers either lift's
average). Open: RDL rep 8 read 1.52 against 0.95 on a 0.45s window; the squat's height ruler low
on every take; `11-09` takes still have no ledger rows.


**HOW A ROUND CHOOSES A SETTINGS STEP NOW (2026-11-11, agreed with Scott; read before touching any
number).** Scott: "every week we start high, get it dialed in, then the next week they are high
again." Not a leak -- every sealed take still replays to what it read. It was the method: each step
was chosen on that round's one or two takes, and the same lift reads 10-20% apart between takes
with NOTHING changed (bench 11-06 +2% vs 11-10 -9% on one record; press +47% vs +10% minutes
apart; row -3% vs -35% the same evening). So, `shared/lift-standing.ts`:
1. **A lift is judged by its average and spread over every sensor-paired set**, never its newest.
   Today (range of motion, live pipeline): squat 8 sets avg 2.2% / wobble 2.4; RDL 8, 7.2 / 9.6;
   bench 5, 4.9 / 6.3; barbell press 3, 4.1 / 6.0; Pendlay 3, 8.1 / 11.1; DB press 4, 15.3 / 9.7;
   single-arm row 4, 19.3 / 21.7. None dialed in (5+ sets all inside +-3%).
2. **A scale setting moves only once the lift has 5 sets, and only by a step that lowers its
   average across ALL of them.** Choose it with
   `npx tsx scripts/sweep-lift-setting.ts "<lift>" <field> <values...>`, which prints every set and
   the verdict. Bugs (a lost hand, a split rep, a wrong ruler) are fixed the day they are seen.
   `STANDING_ON_RECORD` (`shared/lift-standing-on-record.json`) is the ratchet: a change that moves
   a lift's average reds `every-lift-is-judged-across-all-its-sets.test.ts` with the direction.
3. **Filming routine stays: one set of each of the three lifts, uploaded together.** Sets accumulate
   across sessions; nothing extra to film.
**And the take-to-take wobble is the real target**, which settings cannot remove: on a one-arm lift
the live gate now also reads the WORKING WRIST's unseen time (`wristGaps` in the export, both
paths) and re-reads the take from the file past 1.0s. Unproven whether the file recovers the hand;
the next row take's `wristGaps` on both paths answers it.


**ROUND SIXTEEN (2026-11-10 evening), THE ONE-LINE VERSION:** set 3 of all three on **build 732**.
**The left row found 4 of 8 for four separate reasons** -- the pickup swallowed the first pull, the
working wrist went unseen for 1.36s (one pull lost inside the hole), the rep before that hole was
deleted as a "rack move", and the last pull merged with the set-down. The third is fixed by a
SHARED rule (a phantom phase that holds a 0.5s+ hole in the trace does not end the set's run): left
4 -> 5, and the 10-02 bench 9 -> 10 of 10. **The bench's set 3 read 15cm a rep** because the hand
went unseen at the chest on every press (seven holes, 5.4s) -- a tracking hole, not a scale; it is
not a ledger row. Per-lift steps: bench depth 0.15, press 3D 0.12 + window 0, row depth 0.6 (ledger
in "Round sixteen"). **Next, named:** the live/file gate measures holes in the BODY, not the
working WRIST (left row: 1.36s wrist hole, body gap 0.19s, so it stayed live); the row's body
rulers read -20% to -39% on every take and no uncertainty reaches it; the pickup and the set-down
are each merged into an edge rep on the row.

**ROUND FIFTEEN (2026-11-10 evening), THE ONE-LINE VERSION:** set 2 of all three on **build 730**,
the first takes on round fourteen's record, plus the export fix (every capture in the download now
carries `side`; the four row takes -- Set 1 L/R, Set 2 L/R -- all had their videos). Round fourteen
held where it was tested: **press set 2 +10.1% as filmed** (set 1 was +46.5% on 728). Bench set 2
read **-14.8%** against set 1's -8.6% on the same record (six points of scatter on one camera, Rule
#5). One step per lift, each in its own record: **bench `depthRulerUncertainty` 0.18** (every bench
ledger row closer: 11-10 s1 -8.6 -> -7.3, s2 -14.8 -> -14.2, 11-06 +2.1 -> +0.3, 10-30 +2.3 -> +1.6 /
+3.9 -> +3.8); **press `body3DCorrectedUncertainty` 0.15 + `driveOnsetFraction` 0.01** (11-06 +31.2 ->
+25.2, s1 +31.3 -> +27.4, s2 +10.1 -> +6.5; mean at true scale s1 +15.7 -> +13.1, s2 unchanged);
**row `driveOnsetFraction` 0.01** (costed on set 1 only -- set 2 has no OVR screen; mean at true scale
left +28.4 -> +26.2, right +1.2 -> +0.2). No rep count moves. **Next, named:** the row needs a
per-side scale from the working hand's own depth (set 1: 150 trace units left vs 203 right for
46.8 vs 43.5cm, the right arm nearer the lens; set 2: 162 vs 164 -- the setup moved between sets);
the press's 3D bone choice; the bench's set-to-set spread and its window (+33% / +12% at true scale).
Read "Round fifteen" below.

**ROUND FOURTEEN (2026-11-10), THE ONE-LINE VERSION:** bench, dumbbell shoulder press and the
single-arm row (each side its own row) on **build 728**; every lift touched, every fix in that lift's
own record. Range of motion: **bench -10.2% -> -8.6%, press +46.5% -> +31.3% (and 11-06 +41.8% ->
+31.2%), row left -9.0% -> -4.4%, row right +9.2% -> +10.5%** (the one that moved the wrong way; the
two sides need scales 1.45x apart). Mean velocity with the scale divided out moves toward the sensor
on every take and no rep count moves. **The press's remaining +31% is the 3D bone median** (it lands
on the shoulder width / upper arm; the torso reads +5.8% and on 11-06 within 2%) -- next to build.
Read "Round fourteen" below before touching any of the three. **Shipped as build 730** (729 its
`verify_build`, both on `44e6722`) -- the build to film on next.

**ROUND TWELVE (2026-11-09), THE ONE-LINE VERSION:** squat, RDL and box jump on **build 720**.
The squat's fault was the CLOCK, not the scale -- a 0.2-0.4s stand at lockout between reps was
counted as lifting, worth **-40.3%** of its mean -- and it is fixed two ways: a shared RULE (a rest
the phase ENDS INSIDE is still a rest, `REST_AT_TOP_MIN_SECONDS` 0.4) and the squat's own
`driveOnsetFraction` back to 0.02. **Squat -40.3% -> -15.3%; only Back Squat takes move in the
whole 44-capture corpus; no rep count and no range of motion changes anywhere.** The RDL (-25%,
pure scale, mean error == range error) and the box jump (height +5.0%, velocities -50%) are read,
measured and NOT fixed; see "Round twelve" for what to do next on each.

**ROUND THIRTEEN (2026-11-09 evening), MEASURED AND NOTHING SHIPPED -- READ "Round thirteen"
BEFORE TOUCHING THE SQUAT'S BAR POINT OR THE JUMP'S STEP-DOWN.** Set 2 of all three lifts is
missing from the export (the bug build 726 fixes). The squat's set 3 reads +17.8% on range with
the clock right; the hip read the sensor to -1.8% and the shoulder +15%. **The same check on set 1
says the opposite way round** (shoulder/hip 1.05 on every real rep, and set 1 reads LOW), so a
hip bar point helps set 3 and hurts set 1 -- not fitted, Rule #6. The box jump's nine "reps" on a
five-rep set (five ups, four step-downs) are the next RULE, and **the set-3 export is not in the
repo** -- it has to be re-downloaded before that rule can be costed.

Scott, 2026-10-29: "I want you keeping a running log wherever you need to ... so we don't keep
going in circles with what works and what doesn't, when your feed goes stale you don't remember
what you fixed yesterday in the camera or last week." This board is that log. It is SHORT on
purpose; every line points at the dated section that holds the evidence. **Update it at the end
of every session, before the push, and date the heading.** The replayable record behind it is
`shared/accuracy-ledger.ts` (one row per sensor-paired take, replayed by
`the-ledger-replays-every-paired-take.test.ts`); a take that is not a row there is not measured.

**Under test (Scott, 2026-10-20): Back Squat, Romanian Deadlift, Box Jump. And from 2026-10-30, at
his choice, Bench Press, Pendlay Row and Barbell Shoulder Press ("reps of probably 8 ... multiple
sets"). Every round fixes something on every lift filmed that round.**

### HOW TO READ AN OVR SCREEN -- STANDING RULES, NOT PER-TAKE DECISIONS (2026-11-09)

Both of these have been settled take by take in six different comment blocks; they are standing
rules now so no session asks again.

- **SHOULDER PRESS: THE OVR'S FIRST THREE REPS ARE SETUP REPS. SINGLE-ARM ROW: THE OVR'S REP 9 IS
  A SETUP REP.** Scott, 2026-11-17: "For shoulder press skip the first 3 reps on OVR as those are
  setup reps, I did do 8 though for pendlay row, which is our single arm row, skip rep 9 that was a
  setup rep too." So a press screen's reps 4 onward are the set, and a row screen's reps 1-8 are
  the set (8 done). **The OVR's "Pendlay Row" label is the sensor's vocabulary for our Single-Arm
  Dumbbell Row** on these takes -- the same rule as "Jump Squat" for the box jump: pair by date,
  load, rep count and the Forge export, never by the OVR's label. Recorded in ground truth as the
  ignored reps, never deleted.
- **2026-11-17 BUG REPORT, NOT A CALIBRATION: both row sides counted 7 when 8 were done.** Scott:
  "rows both sides counted 7 reps when I did 8". A wrong rep count is fixed before any settings
  step (Rule #7, bugs first), and every number on the take is suspect until the count is right.
  Read the export's segmenter fields for both sides (pickup merged into rep 1, the set-down merged
  into the last pull, a rep deleted as a rack move, `wristGaps` on the working wrist) -- round
  sixteen found all four on the left row.
- **ON A JUMP, THE OVR'S REP 1 IS THE SETUP REP AND IS NOT ONE OF OURS.** Scott, 2026-11-09:
  "For box jump or 'jump squat' on the OVR, skip rep one that is a setup rep." **"JUMP SQUAT" is
  the OVR's own name for the profile he selects when he films a BOX JUMP** -- he confirmed the
  same morning that he is "only doing squats box jumps and rdls" -- so a screen headed JUMP SQUAT
  and a Forge capture against Box Jump are the same take, exactly as the OVR's "Deadlift" screen
  is his Romanian Deadlift and its "Push Press" was the Barbell Shoulder Press (2026-10-31: "they
  don't have another name"). **Read the OVR's exercise label as the sensor's vocabulary, never as
  a statement about which lift was performed** -- the pairing is decided by the date, the load and
  the rep count, and by the Forge export. The rule is **recorded, never deleted** -- the
  ground-truth entries
  carry it as `ignoredRep1` beside the reps, so a later session can see what was excluded and
  re-derive the set either way. Same shape as Rule #1 one layer up: the number is kept and
  labelled rather than thrown away. It is also VISIBLE in the data rather than taken on trust --
  on 11-05 set 1 the setup rep reads 34.9in of ROM against 26-28in for the five real reps, and
  0.93 m/s mean against 1.40-1.56. A jump rep 1 that looks like the others is worth a question
  before it is dropped. The set row the sensor prints still averages it in, so **never read the
  sensor's own set aggregate on a jump** -- `reportedOverOurReps` is computed over our reps only.
  (Not jump-only in general: the 10-30 shoulder press skipped reps 1-2 and the Pendlay row the
  same, on his word each time. What is standing is the JUMP case.)
- **THE OVR'S LOAD FIELD ON A JUMP: 1LB IS FINE AND BODY WEIGHT WOULD CHANGE NOTHING WE COMPARE.**
  Scott, 2026-11-09: "I've just been putting 1lb as the OVR needs a weight, should I be putting in
  how much I weigh?" No. Every number a jump take is scored on is KINEMATIC -- mean velocity, peak
  velocity, ROM, time to peak velocity -- and all four come from tether displacement over time,
  with no load term in them. The load reaches only the sensor's POWER and its load-velocity
  figures, and **Forge computes no power at all on a jump**: `jump-tracking.ts` says so in its own
  comment ("loadKg has no equivalent here ... this is display of body-flight kinematics, not force
  or power"), where `bar-tracking.ts` has `meanPowerWatts = loadKg * g * meanVelocity` for a bar
  lift. So there is nothing to pair a jump wattage with. Checked rather than assumed: across all
  four jump takes in `tracker-ground-truth.ts` (10-01 jump squat, 10-01 box jump, 11-05 box jump
  sets 1 and 2) **not one row records a load and not one records a watt figure** -- the field has
  never entered a comparison.
  **And there is a reason not to change it now**: every jump row in the repo was taken at 1lb, so
  switching the field mid-series would introduce a difference between takes that is not supposed
  to matter, and if it turned out to matter the one jump series we have would carry a confound.
  The OVR's firmware is not inspectable from here, so "the load cannot affect the kinematics" is
  an inference from physics, not a reading of their code -- what IS measured is that at 1lb those
  kinematics agree with Forge's hip measurements to 2-3% on both 11-05 sets (hip peak +2.1% and
  +0.3%, net rise 69.7cm against the sensor's 69.3), which a corrupted velocity would not do.
  **If a jump POWER comparison is ever wanted, that is a new number to build, not a calibration
  fix**: Forge would compute body weight x g x hip velocity, and body weight would then have to go
  in the OVR for it to be paired. Say so and it gets built; until then 1lb.

**THE STANDING ORDER FOR THE NEXT SESSION (Scott, 2026-10-29, after build 697 shipped the RDL's
record):** "Ok I'll record all 3, but I want you to change something on all lifts after this
round. 1.5% is good but I want to make it 0% and steady." Then: "Small changes. .001% changes."
And, refining it: "If you have to do multiple changes that's fine, but until we get to 0% I
want to keep making small adjustments on everything to remain steady and confident."
So when the 697 export and the OVR numbers arrive: add the ledger rows FIRST, then ship
adjustments to EACH of the three lifts -- one or several per lift, in that lift's
`FITTED_OVERRIDES` record or a rule gated on that lift, never a shared constant -- every one of
them SMALL (a nudge on the order of the residual, not a swing; he said .001%), each replayed on
every ledger row and the fixture corpus to show the other two lifts do not move to the
hundredth, and the board's "what is known not to work" list read before any lever is picked.
**This is the loop until every lift reads 0%: film, ledger, small nudges per lift, verify_build,
beta, film again.** A big correction that lands once is not what he asked for; a run of small
ones that each hold on the next take is. Target is 0% AND steady, so repeatability across the
takes counts as much as the mean (Rule #6): a change that closes the mean and widens the
take-to-take spread is not the change. Build to film on: **705** (round five; 704 was its
`verify_build` on the same commit; 703 carried round four, 701 round three, 699 round two).
**ROUND SIX (2026-10-31) SHIPPED NO CONSTANT**: it added the three set-3 ledger rows, corrected a
DIAGNOSTIC that had been reporting the shared smoothing instead of the bench's own, and named the
plate's unearned precision as the next lever -- which wants one more filmed set before anything
moves, per Rule #6.
**ROUND SEVEN (2026-10-31) IS THE ONE THAT HONOURED THE STANDING ORDER: ONE SMALL STEP ON EACH
OF THE THREE.** Scott, auditing round six: "so i told fable to make a change, no matter how small
even if its a .001% change on every single lift, did you apply a fix to bench, shoulder press, and
pendlay rows?" The honest answer was no -- round six's two fixes were SHARED mechanism fixes, so
the bench improved, the row moved only as a side effect, and **the press came out WORSE than it
went in** (set 1 -3.2% -> -6.3%, set 2 +0.1% -> -5.0%), because the set-mean fix voided the sweep
round five's 0.08 was chosen by. Round seven:
- **Bench Press**: its own `maxPeakToMeanRatio` 2.0 -> **1.6**. Peak bias +8.5% -> +3.8%, median
  |err| 9.45 -> 5.40, spread at its own minimum (24.3 -> 20.4 points) across the six bench takes
  with a sensor peak. Round four REJECTED 1.6 ("caps half the reps") and that measurement is
  VOID: the cap bounds a rep's peak by its own MEAN, and the set-mean fix changed what a mean is.
  On all ten stored bench takes the reps, the range of motion and the set mean are identical at
  1.6 and at 2.0 -- only the peak moves. **1.5 and 1.4 are the next steps** (lower bias, wider
  spread, which is Rule #6's refusal).
- **Barbell Shoulder Press**: its own `driveOnsetFraction` 0.08 -> **0.12**. Bias -4.4% -> -1.6%,
  median |err| 5.20 -> 1.85, spread 5.2 -> 2.7 across its three 10-30 sets and the 10-02 fixture;
  0.12 weakly DOMINATES both 0.08 and 0.10 (no take of the four is worse at it than at either).
  Rep counts unchanged at every value. **0.13 is the next step** -- it is the exact argmin of a
  four-take sample and sits one notch from the cliff (0.14 flips two takes positive, 0.16 blows
  set 1 to +8.4%), so it is not spent this round.
- **Pendlay Row**, through a shared RULE rather than a number: the plate's box uncertainty is
  FLOORED by the band its own take-mean detection confidence earned on held-out data. Row set 3
  **+22.68% -> +20.79%**; 1 ledger row better, 0 worse, 19 unchanged.
So the build to film on was **707** (706 its `verify_build`).
**ROUND EIGHT (2026-11-05) IS A RULE, AND IT RE-OPENS EVERY VELOCITY NUMBER ON THE BOARD: THE
SEGMENTER HAD BEEN CALLING THE LOWERING THE LIFT SINCE 2026-09-30.** The trace is y-DOWN (a larger
y is LOWER; `worldVerticalSign` and the Vision bridge both pin it) and the direction rule in
`summarizeTrackedSet` read a RISE in y as the bar going up, so on every native take the reported
"concentric" -- mean, peak, drive window, every velocity fit from the shared 0.04 (10-07) through
round seven's bench cap and press window -- was the descent, compared to the OVR's drive. Range of
motion and scale are magnitudes and are untouched: every ledger row, the plate's sigma, the
confidence floor and the depth uncertainties stand. Proven three ways (see "Round eight"): a
synthetic fast-up / slow-down bench reports the slow half; every take's pauses sit at the right
end under y-down (15 of 18); and the 10-29 squat's UPWARD phases read 0.88 / 0.80 / 0.85 / 0.76 /
0.72 against the sensor's 0.87 / 0.83 / 0.82 / 0.77 / 0.74, fatigue trend included. **Every
velocity figure in the table and lists below that is dated before 2026-11-05 is a figure about the
lowering**; the corrected numbers are in "Round eight" and the table's state cells. The descent-
fitted velocity overrides are gone (bench 0.03 / 200 / 1.6, press 0.12, RDL cap 2.5); the squat
carries the first window fitted on an actual drive (0.02). Build to film on: **710** (2026-11-05 16:36 UTC,
`4c30e37`; 709 its `verify_build`); 708 was a `verify_build` on the audit fix.
**ROUND NINE (2026-11-05, the first takes ON the corrected direction rule: squat 135x5, RDL 135x8
and a box jump x5 on 710, "only testing the 3 lifts today", "at least one fix per lift"):**
- **Back Squat**: ROM -1.9%, mean +4.8% / peak -5.5% at round eight's record (0.02 / 165), rep for
  rep on the sensor's durations (rep 1: 0.868s against 0.867). Two steps, both its own:
  `driveOnsetFraction` 0.02 -> **0** (the five paired squats +1.2/0.0/+2.0/+2.2/+4.8% at 0.02 ->
  0.0/-3.5/0.0/-1.1/+2.4% at 0; nothing between the two moves anything, because the trim only ever
  removes the zero-speed turnaround samples) and `velocitySmoothingMs` 165 -> **130** (one notch of
  a 33ms-sample window; peaks -5.5/-4.2/-9.2 -> -3.9/-3.3/-8.5). Today's take reads **+2.4% /
  -3.9%** at the new record. Found and recorded, not changed: the set's range is the mean of the
  reps' RAW-endpoint distances (73.0, -1.9%) while the drive-window distances the mean is built
  from average 74.4 (-0.1%), 1.5cm apart on every rep.
- **Romanian Deadlift**: 8 of 8, ROM "+0.5%" by accident -- rep 1 was a 45.6cm fragment (a 0.239s
  hole holding 30cm of the pull; the sensor's rep 1 is 61.2cm) averaged in with seven reps reading
  +3.6%. Two fixes: the **SAMPLE-STARVATION RULE** (shared; a rep whose phase holds a gap past 3x
  the take's cadence AND at least half its distance keeps its row, with the hole written on it,
  and leaves the set's aggregates -- measured on every stored take, it fires on this rep and one
  09-29 bench rep and on no rep of a sensor-paired take; the set reads 63.8, +4.2%, honestly) and
  its own `driveOnsetFraction` 0.04 -> **0.02** (+35.5% -> **+29.0%** today, +45.6 -> +32.2 and
  +30.3 -> +25.8 on the two earlier traced RDLs; 0 is next, +17.2%). NOT fitted, with the costing:
  the peaks read +26 to +54% on every rep with the distance right (only a 400ms blur reaches the
  sensor), and a shoulder-floor step 0.2 -> 0.21 was a wash on the six RDL ledger rows (three
  better, three worse, 0.3 points each). The phase durations match the sensor's concentric within
  12% on five reps and read 1.35-1.38x short on reps 1, 2 and 5, each with a 0.19-0.25s dwell at
  the bottom in front of it. The lift is TRACE-limited (per-rep distances scatter +-15% against a
  sensor whose own spread is 5%; 99 wrist frames under the floor, 43 lone-hand points).
- **Box Jump**: the hip's drive PEAK is the sensor's -- smoothed 2.89 against 2.832 (+2.1%), raw
  2.84 (+0.3%) over the five reps (the sensor's rep 1 was a setup rep, ignored on Scott's word);
  the box-corrected net rise 69.7 against the sensor's hip range 69.3. The drive MEAN reads +28%
  because the sensor's window runs past takeoff and Forge's stops at it -- a different window,
  not an error in either. Fix: `summarizeJumpSet` now carries `hipDrivePeakVelocityMps` and
  `hipDriveMeanVelocityMps` (the reps' average, the bar's set-peak definition) and the jump writes
  them to the set's `peakVelocityMps` / `meanVelocityMps`, so the sensor's own quantity is in the
  export and on the row from the next take. Reps 1 and 5 carry a 0.26s eccentric where reps 2-4
  carry 0.67-0.75s (the dip truncated by the hysteresis walk-back or by the trace); unreadable
  without the hip trace, which is what the export addition below is for.
- **THE EXPORT, on Scott's "can you add anything to it to help?":** `calibration.liftRecord` on
  every bar and jump capture (the whole per-lift record with each number's source: which build,
  which numbers, from the file), per-rep `windows.largestGapSeconds` / `distanceInLargestGapShare`
  / `sampleStarved` plus `trace.repsSampleStarved` and `setRangeOfMotion.sampleStarvedRepNumbers`,
  and -- server-side, no build -- `bodyWitnessTrace`: shoulder, hip, wrist and ankle y per stored
  skeleton frame on the bar trace's own clock, derived from the trace file at download time, so
  the RDL question (do the hands move faster than the body on a hinge?) and the jump's dip can be
  read offline next round. Build to film on: **712** (711 its `verify_build`).
**HOW TO TELL WHICH BUILD A CAPTURE RAN ON, from the export alone:** `scaleYardstickAbstained`
exists from 705, the row's `rulerUncertainties.depth` is 0.6 from 703, and `scaleBlend.identity`
from round four -- and from 712, `calibration.liftRecord` says it outright. Cheaper than the run
list and it cannot drift.
**ROUND ELEVEN (2026-11-06, bench 135x8, DUMBBELL shoulder press 35x8 and SINGLE-ARM dumbbell row
70x8 on 714 -- the first dumbbell lifts beside the sensor; "at least one fix per lift ... are the
two camera systems and the ai overwatch working together?"):** all three systems ran on all three
takes (overwatch judged every frame, frozen 0); the object system asked for the right class on the
bench (plate, 724 samples at 0.90) and the press (dumbbell, weak: lock 30 of 741) and the WRONG one
on the row (plate, forced by `bent_over`). One fix each: the **bench's -12.6%** was the stature
yardstick reading a SUPINE span as a stature (139in at the sensor's scale) and convicting the
shoulder ruler -- it stands down wherever the height ruler does (+2.5% with all three rulers); the
**press's +47%** is every ruler high (shoulder +84%, height +44%, 3D +21%), its own shoulder floor
0.4 is the small step (+41.8%); the **row's 21.9cm against 41-47** is the midpoint of a braced hand
and the working hand, so a unilateral lift is traced by its WORKING hand now, and it asks for a
dumbbell. The bench's plate was found, measured 7% SMALL, and admitting it (a per-lift aspect
ceiling, built) was costed at +6.2% and not shipped. **SHIPPED as build 716** (2026-11-06 19:59 UTC, `af7d4d3`; 715 its
`verify_build`) once Scott lifted the hold -- this line said "held on the branch" for three days
after it went out. **THE BUILD TO FILM ON IS 726** (2026-11-09 20:41 UTC, `baf487d`: round
twelve PLUS the unconditional capture salvage and the traced-gap live gate; 725 its
`verify_build`, which is why 724 -- the same round-twelve camera code without either fix --
was superseded within the hour). Round twelve was FILMED on **720** (2026-11-08 05:30 UTC,
`ac76663`; 719 its `verify_build`), which is what Scott has installed. It added no camera work of
its own -- nor did 718, 721 or 722: all four are the Anvil, and **the last camera-path commit on
`main` is still `af7d4d3`**, build 716's. So 720 CONTAINS round eleven and its camera is 716's
code, and filming on it loses nothing against 721 or 722.
**THIS LINE HAS NOW BEEN WRONG TWICE, THE SAME WAY EACH TIME -- a build number taken from what was
last written down.** CLAUDE.md said "714 remains the one to film on" until 2026-11-09, and 714 is
round TEN: filming on it would have cost round eleven's three fixes, the supine-stature rule among
them (a bench reading -12.6% against +2.5%). The correction said 718, which was already two betas
stale as it was written, because 719 and 720 went out at 05:17 and 05:30 that same morning.
**Check ancestry, and read the number off the iOS workflow's run list, never off a note**:
`git merge-base --is-ancestor <camera commit> <build commit>`. The build to film on is the newest
build that CONTAINS the newest camera commit, which is not always the newest that ADDED one.
See "Round eleven".
**AND PER-SIDE FILMING IS BUILT (2026-11-06):** every set of a unilateral exercise is two rows,
one per side, each logged, filmed and measured on its own (`shared/unilateral-sides.ts`,
`workout_set_entries.side`); the tracker is told the side (`trace.declaredSide`) and records whether
the hand it measured agrees. The next single-arm row take is the first with a known arm.

| lift | paired takes | ROM vs OVR, oldest -> newest | state |
|---|---|---|---|
| Back Squat 135 | 10-19 x2, 10-29 x2 | -5.3%, -1.5%, -1.9%, **-1.3%** (mean 0.81/0.84/0.72/0.89 vs 0.86/0.84/0.80/0.84) | **lands, same signature four takes running; its own height uncertainty (0.11) ships in round two, worth about +1%** **Round eight (11-05): on the DRIVES the four paired squats read +5.0 / +1.2 / +4.0 / +3.2% at the shared window and +1.2 / 0.0 / +2.0 / +2.2% at the squat's own `driveOnsetFraction` 0.02 (the first velocity number ever fitted on a drive); 0.0 is the next step. Peaks -4 to -11% at the shared smoothing, recorded. The squat reads the sensor rep for rep.** **Round nine (11-05, 135x5 on 710, file path): ROM -1.9%, mean +4.8% -> +2.4% at its own 0 window, peak -5.5% -> -3.9% at its own 130ms. Next: 0 is the last window step; the set-range endpoint rule (raw 73.0 vs smoothed 74.4).** **Round ten (11-05, set 2 on 712, file path): ROM -2.7%, mean +2.4%, peak +1.6%, rep for rep. Its own `heightRulerUncertainty` 0.11 -> 0.12 (the six takes on the current pipeline all read low as filmed: -4.3 / -0.5 / -0.9 / -0.3 / -1.9 / -2.7 at 0.11). Measured and REJECTED: the rep's range off the smoothed series (lands the four squats inside 1%, reads 2-12 points high on fifteen other paired takes) and the raw extreme near each endpoint (moves nothing). The mean's +2.4% is one 33ms sample of phase edge on both sets. Next: nothing to step; the sample-edge is a mechanism, not a constant.** |
| Romanian Deadlift 135 | 10-19 x2, 10-29 x2 | +16.4%, +12.0%, +30.5% oblique; **-34.2% square-on on 697** -- a plate boxed 1.63x too big took 86% of the scale. Without it the square-on take reads **-1.9%** | **square-on, the body rulers are within 2%; the plate rule is fixed in round two; the velocities are the next fault (window 25% long)** **Round eight: on the drives the RDL reads +46% / +30% on the mean and +21% / +37% on the peak -- the 10-29 take is oblique at +35% ROM, the 10-19 take carries the +15% collapse; both are scale faults the drive now reads honestly. The cap 2.5 is gone (it released the lowering's peaks). 10-29 set 1 counts 8 of 8 on the drives (7 on the lowerings).** **Round nine (11-05, 135x8 on 710, live): ROM +4.2% over the whole reps (rep 1 a starved fragment, now out of the set), mean +35.5% -> +29.0% at its own 0.02, peak +35% NOT fitted (a trace fault: per-rep distance scatter +-15%, phases 1.35x short on 3 of 8 behind a bottom dwell). Next: window 0 (+17%), the bodyWitnessTrace on the next export.** **Round ten (11-05, set 2 on 712, live): the phone printed 7 of 8 -- the eighth pull merged with a 2.2s stand at lockout and deleted as a re-rack. THE REST-AT-TOP RULE (`restArrivalAfterPeak`, shared): a rep is measured to the rest it came to when the phase goes on past it. 8 of 8 on set 2, and it exposed set 1: its "starved rep 1" was the SET-UP and its eighth had gone the same way (8 of 8 now, the set-up trimmed by the athlete's count as the starved edge); the 10-19 take too (7 -> 8, left KNOWN_UNDERCOUNTS). Window 0.02 -> 0: set 2 ROM +3.6%, mean +15.8%, peak +19.0%; set 1 ROM +3.6%, mean +16.1%, peak +29.8%. Next: the peaks (+19 to +30% on every pull, not a window); the eighth's 2cm of creep the rest cut leaves off.** |
| Box Jump, 24in box | 10-19 x2, 10-29 x2 | box ruler 1.20-1.22 on both 10-29 sets (ankle rise 72-75cm onto 61); hip peak **+2% / -13%** at the floor scale (was -15% / -29% divided by the landing ratio); hip mean +15% / +7% at the floor scale | **round three: the box ratio corrects the LANDING numbers only; the hip's drive keeps the floor scale the squat proved from the same spot. Next: set 1's -13% is a trace with 21 dropouts, and the mean's window** **Round nine (11-05, x5 on 710): hip peak +2.1% smoothed / +0.3% raw, net rise 69.7 vs 69.3; drive mean +28% is the sensor's wider window. The set carries the hip peak and mean from 712. Next: the mean's window, read off the bodyWitnessTrace.** **Round ten (11-05, set 2 on 712): hip peak +2.6% smoothed / +5.5% raw; THE SENSOR'S WINDOW IS SETTLED off the bodyWitnessTrace -- dip bottom to the hip's APEX, 0.45-0.55s per rep against the sensor's 0.48-0.50 -- and `riseToApexMeanVelocityMps` (drive share at the floor scale, flight share over the box ratio) is the set's mean from the next build: +3.1% on the replay where the drive-to-takeoff mean read +24%. Next: read it off the phone's own hip series on the next take; the peak's +2 to +3% on two sets.** |
| Bench Press 135 | 10-30 x2 (set 1 on 703, set 3 on 705; plus the 09-29/09-30/10-02 corpus); **set 2's OVR screen arrived TWICE (0.69 / 0.97 / 14.9in) with NO Forge capture in either export** | **+3.2%** (36.7 vs 35.6) -- the first bench whose scale lands, and the first real take where the retrained detector's PLATE was the ruler (box 0.919 of expected, 86% of the blend); mean +10.3%, peak +18.6%. **Set 3 on 705: +5.5%** (39.4 vs 37.3), mean +12.1%, peak +25.3% -- the plate again, 86% of the blend, boxed 7.3% too SMALL, and both body rulers were BELOW the sensor | **round four: the bench's own window (driveOnsetFraction 0.03) and smoothing (200), costed on the four clean paired benches: mean bias +10.7% -> +6.3%, peak bias +7.2% -> +3.0%. 0.02 is the zero-bias window on those four and the NEXT step; held back because the one trace-poor bench (set 5, 09-29) pays 15 points there. **Round six: the MEAN was a BUG, not a fit -- the SET mean summed the whole phase's distance over the drive window's time (`romM`'s own comment names the pairing; the rep was fixed 10-06 and the set-level aggregation was not). Set 3 +10.4% -> +2.9%; seven of the twelve traced takes improve and the five that read LOW get 1-3 points worse, which is what removing a one-sided inflation does. It made the bench's own `driveOnsetFraction` 0.03 INERT on both 10-30 takes (+5.9% / +3.0% at 0.03 AND at 0.04) -- kept because it still earns its keep on the 09-29/09-30 corpus; 0.02 re-swept and still refused (the trace-poor bench -32.1% -> -42.9%). The SCALE was a STATISTIC: `COREML_BOX_LONG_EDGE_UNCERTAINTY` was the detector's raw relative MAD read as a sigma by an inverse-variance blend, overstating the plate's weight 2.2x -- set 3 **+5.5% -> +3.6%**, set 1 +3.2% -> +2.2%, three ledger rows better and none worse. The plate itself was fine (205 frames, aspect 0.93, box 1.26 sigma small). The PEAK is open and 200ms is already the sweep's minimum across seven bench takes (+0.2% bias), so it is NOT the smoothing: only the two 10-30 takes read high (+14.4%, +19.8%) and those are the two where the plate decides the scale** **Round eight: on the DRIVES every clean bench reads 20-48% HIGH on the mean at the shared window (+32% / +47% on the 10-30 takes, +4 to +37% on the corpus) and the peaks +13 to +66%, while the whole upward phases (0.33-0.60s) match the sensor's 0.50-0.55s concentric -- the drive window at 0.04 trims a bench's slow start; at onset 0 set 1 reads +5.9%. Scatter dominates (Rule #6), so NO bench window is fitted this round; 0.03 / 200 / 1.6 are gone. The slow LAST press (2.6x the median duration) meets the edge rule fitted on descents and is dropped on 10-06, 10-02 and set 3 -- the bench's open RULE.** **Round eleven (11-06, 135x8 on 714, live): ROM -12.6% -- the STATURE yardstick read the supine span as a stature and convicted the shoulder ruler; with it standing down on a lying posture the take reads +2.5%. The plate: 724 samples at 0.90, locked 866 of 994, aspect 1.96, boxed 7% SMALL, admitting it costs 3.7 points (+6.2%), not shipped. Mean -8.6% / peak +6.9% at the shared record, the scale's error. Next: the next bench on the yardstick rule; the window after that.** |
| Pendlay Row 135 | 10-30 x2 (plus 10-09 x3 candidates) | set 1 **-10.8%** (46.9 vs 52.6): the depth ruler read -64% and the collapse carried half of it; set 2 on 703 **+52.8%** (78.4 vs 51.3): the grip yardstick threw out 2 of 3 rulers off a grip read NARROWER than the shoulders (0.755) and the shoulder span shipped alone; mean +24%/+90%, peak +6%/+69%; set 3 on 705 **+23.2%** (70.1 vs 56.9) with NOTHING rejected and no yardstick abstention -- a plate boxed 19.2% too small took 86% of the scale off 20 frames at 0.44 confidence with zero lock held | **round four: the row's own depthRulerUncertainty 0.6: set 1 -10.8% -> +0.6%. Round five: a yardstick that would convict a strict majority of the rulers stands down (`rejectImplausibleScales`), set 2 +52.8% -> **+2.85%** at the row's record; a RULE, nothing else in the corpus moves (the only other rejection is the 10-01 squat's plate at 1 of 5). **Round six: set 3 is the plate and NOT the yardstick rule (that rule was never engaged) -- the collapsed 3D pair was the closest witness at -7.3% and held 7% of the weight. The plate's unearned precision is the open lever.** Next: that, then the window -- the phase is short because the bottom of a Pendlay rep is a hand at the plates (set 2: 280 of 579 points a lone hand carried)** **Round eight: on the drives the row reads -16% / +39% / +10% on the mean -- a lone-hand trace either way round, pinned at what it reads and not fitted. 10-02 counts all ten rows on the drives (nine on the lowerings).** |
| Barbell Shoulder Press 65 / 85 | 10-30 x3 (65x8 on 701, 85x8 on 703, 85x8 on 705). **ONE LIFT, not two** -- Scott, 2026-10-31: "The push press is the shoulder press, they don't have another name." The OVR's "Push Press" label is its own vocabulary | set 1 ROM **+1.3%** (63.0 vs 62.3 over the eight real reps; the OVR counted the lowering as a ninth), mean **-13.5%**, peak -7.2%; set 2 ROM -8.1% (28 dropouts, 206 wrist frames under the floor; the plate boxed 1.48x and kept out), mean -2.7%, peak +0.8%; set 3 on 705 ROM **+3.1%** (61.8 vs 59.9), mean **-2.4%**, peak +12.7% | **round five: the press's own driveOnsetFraction 0.08 (shared 0.04 opens the window on a strict press's dead-stop start): set 1 mean -13.5% -> -3.8%, set 2 -2.7% -> 0.0%, 10-02 push-press fixture -3.8% -> +2.9%; 0.10 is the NEXT step if the next press still reads low. Smoothing stays shared (200 costs the press peaks 6-8 points). **Round six: 0.08 HOLDS on a take it was not fitted on (mean -2.4%), so do NOT spend the 0.10 step -- round five's trigger was "if the next press still reads low" and -2.4% is not low. And set 3's axisForeshortening is 1.188 (1.56m of 2.89m along the lens, against the row's 1.007), so it is not a take to fit to.** 7 of 8 on ALL THREE sets: the 8th is folded into the downward re-rack -- a segmenter RULE, still open** **Round eight: on the DRIVES the press reads +3.5% / -2.7% / +2.4% on the mean at the SHARED 0.04 -- so 0.08 and 0.12 (fitted to lift a lowering that read low) are gone and the press reads the shared copy. Peaks +18 / +9 / +26% with 5 / 1 / 4 of 7 reps capped at 2.0x, recorded. And the missing rep is the FIRST press, merged with the clean into one 2.6m upward phase, not the eighth folded into the re-rack.** |
| Dumbbell Shoulder Press 35 | 11-06 x1 (set 1 on 714; the OVR's "Push Press" x10, reps 1-2 the set-up) | **+47.0%** (85.6 vs 58.2): EVERY ruler high -- shoulder +84% (landmarks collapsed to 55% with the arms overhead; grip/shoulder 1.735 under the barbell rule's 1.85 ceiling), height +44% (ankle wandering 420px, wrists at the top edge), the collapsed 3D pair +21% (the bone median landed on the upper arm; torso and shin read the sensor within 2%); mean 1.52 vs 0.834, peak 2.78 vs 1.36, 7 of 8 | **round eleven: its own `biacromialToleranceFraction` 0.4 (+47.0% -> +41.8%; loosening the height ruler instead reads +49.5%). Next: 0.6 if it reads the same way; the 3D bone pick (shared) and the ankle wander are the mechanisms. The dumbbell class locked 30 of 741 frames at 0.60 -- weak, correct, recorded.** |
| Single-Arm Dumbbell Row 70 | 11-06 x1 (set 1 on 714; the OVR's "Pendlay Row" x18: reps 1-2 the set-up, 3-10 one arm, 11-18 the other; which arm the camera saw is not recorded) | **21.9cm** vs 41.3 (first arm) / 47.1 (second): TEN reps for eight, the bar point the MIDPOINT of a braced hand and the working hand (537 carries, 84 midpoints) -- half the travel exactly; the object system asked for a PLATE and locked nothing | **round eleven: two RULES -- a unilateral lift is traced by its WORKING hand (`workingHandForUnilateral`, tagged `w`), and the equipment's own class comes before the posture fallback (dumbbell, not plate). No ledger row until a take is filmed on the rule (the stored trace is the midpoint). Next: film it on the new build, both sides separately once per-side filming ships.** |

**WHAT WORKS AND MUST NOT BE TOUCHED** (each proven against the sensor, each with a test):
- THE CONCENTRIC IS THE WAY UP, AND THE TRACE'S y GROWS DOWNWARD (round eight, 11-05,
  `the-concentric-is-the-way-up.test.ts`): `wentUp = y[end] < y[start]`, with the phone's own axis
  (IMAGE_VERTICAL_AXIS, the identity) and the harness handing the summariser the same polarity
  (`VERTICAL_AXIS` is the identity too). Proven on a synthetic fast-up / slow-down bench and on the
  10-29 squat rep for rep. Any "fix" that flips y anywhere between the Vision bridge and the
  segmenter re-introduces a month of calibrating the descent.
- A hinge gets NO height ruler (`bent_over`, 10-05): the RDL went -7.0% -> 0.0% that day.
- The un-rack is not a rep (`concSpeed` count-trim term, 10-06): bench 12 reps -> 10.
- A lone plate never takes the whole scale (10-09, `cb67688a`): row -60.5% -> -1.1%.
- The grip floor and the agreement cap (10-09, `d283ec85`, `b88d8850`) -- the only
  pair of changes to take nine paired takes from 10.6% to 5.4% median error.
- `DRIVE_ONSET_FRACTION` 0.04 (10-07): concentric window inside 1.1% on two of three takes.
- The box ruler on a box set, the gravity ruler on a flat jump, never both (10-05, 10-19).
- The box ruler divides what was measured AT THE LANDING and never the hip's drive (10-30, round
  three): its 1.20-1.22 is the landing sitting nearer the lens than the takeoff, proven by the
  height ruler reading the same scale on the box sets as on the squats filmed from the same spot
  minutes earlier. The gravity ruler still scales the drive, because it measures one spot.
- A PLATE agrees from both ends or not at all (`scalesAgree`, 10-29 round two): the 697 RDL's
  1.63x plate was inside 0.4 anchored on the body and 1.53x away anchored on itself, and took
  86% of the blend. For the BODY rulers the one-ended test stays -- see the next list.
- The retrained detector's plate IS a ruler on a bench (10-30, round four): locked 251 of 994
  frames, boxed 0.919 of what the body expects, admitted from both ends, 86% of the blend, and the
  bench's range of motion landed (+3.2%) for the first time on record. Nothing was changed to get
  it; it is the 657 retrain finally read on a bench. Do not touch the plate gates on the strength
  of the RDL's 1.63x -- that was a hinge filmed square-on with the plate edge-on to the lens.
- A hinge's depth ruler is stated at 0.6 IN THAT LIFT'S RECORD (RDL 10-29, Pendlay Row 10-30):
  high on the RDL, low on the row, wide on both; the collapse weighs the pair by what each states.
- A yardstick that would convict a strict MAJORITY of the rulers stands down (round five, 10-30,
  `rejectImplausibleScales`): the row's set 2 grip read 52.7 units on a 69.8-unit shoulder span and
  "proved" the two good rulers implausible (7.5in and 4in grips); the survivor was 53% high. One
  grip measurement against several independent rulers is evidence about the grip. A lone outlier
  (1 of 2, 1 of 5) is still rejected exactly as before; the abstention is recorded in
  `calibration.scaleYardstickAbstained` and printed on the report as "Yardstick stood down".
- A standing press reads its OWN drive window (round five, 10-30, `FITTED_OVERRIDES["Barbell
  Shoulder Press"].driveOnsetFraction` 0.08): -13.5%/-2.7%/-3.8% -> -3.8%/0.0%/+2.9% on the three
  press takes, rep counts and peaks unmoved. The bench went the OTHER way (0.03) for the same
  reason the shared 0.04 fits neither: it was fitted across five movements on duration.
- THE PRESS IS ONE LIFT (Scott, 10-31): "The push press is the shoulder press, they don't have
  another name." The OVR's "Push Press" label is its own vocabulary for the same movement, so all
  three press takes are one identity's evidence and 0.08 was fitted on this lift rather than
  across two. The 10-07 note that held a push press out of the press's evidence "until a press is
  filmed without the dip" survives only as a GEOMETRY caveat about that take's 1.452
  foreshortening -- a reason to weigh a take, never a reason to call it a different lift.
- A MAD IS NOT A SIGMA (round six, 10-31). `COREML_BOX_LONG_EDGE_RELATIVE_MAD` is the measurement
  (0.056, robust on purpose) and `COREML_BOX_LONG_EDGE_UNCERTAINTY` is `that / 0.6745` = 0.083,
  which is what an inverse-variance blend needs. The raw MAD overstated the plate's weight 2.2x;
  three ledger rows better, none worse. Re-measure the MAD on a retrain and leave the division.
- A REPORTED VELOCITY'S DISTANCE AND TIME COME FROM THE SAME WINDOW -- ALL OF THEM, not just the
  rep's (round six, 10-31, `the-set-mean-measures-one-window.test.ts`). The rep has done this since
  10-06; the SET's mean and mean power did not, because `driveRomM` was not on the concentric
  record for them to sum. One field and two reduce callbacks. The reported range of motion still
  spans the whole phase, which is the rep's real travel: two windows, two jobs.
- A DIAGNOSTIC THAT NAMES A PER-LIFT NUMBER READS THIS LIFT'S RECORD (round six, 10-31,
  `a-diagnostic-states-this-lifts-own-number.test.ts`): the export reported the shared
  `VELOCITY_SMOOTHING_MS` (165) on a bench the pipeline had correctly smoothed at the record's 200.
  `FITTED_OVERRIDES` exists to move one lift without the others, so a diagnostic reporting the
  SHARED value makes a per-lift fit and its absence identical on the row where it is read. The
  first export that NEEDED the field to be true was the first one in which it was false.

- THE STATURE YARDSTICK RUNS EXACTLY WHERE THE HEIGHT RULER MAY VOTE (round eleven, 11-06,
  `a-supine-span-is-not-a-stature.test.ts`): a lying, seated, supported or hinged athlete's
  nose-to-ankle span is not a stature, and on the 11-06 bench it read 139in at the sensor's scale
  and convicted the one ruler that was right. It stands down for those postures and only ever
  ADMITS; the grip yardstick still runs everywhere. The only take in the corpus it moves is that
  bench (-12.6% -> +2.5%).
- THE EQUIPMENT'S OWN CLASS FIRST, "plate" ONLY FOR AN IMPLEMENT WITH NONE (round eleven,
  `a-dumbbell-lift-asks-for-a-dumbbell.test.ts`): a bent_over dumbbell row asks for a dumbbell. A
  barbell lift resolves exactly as before.
- A UNILATERAL LIFT IS TRACED BY ITS WORKING HAND (round eleven, `workingHandForUnilateral`,
  `a-unilateral-lift-is-traced-by-its-working-hand.test.ts`): never the midpoint with the braced
  hand, never a carry. Gated on `laterality === "unilateral"`; bilateral takes are bit-identical.
  Untested against the sensor until the next row take.

**THE SQUAT'S FIRST PER-LIFT NUMBER, 10-29 round two** (`FITTED_OVERRIDES["Back Squat"]`):
`heightRulerUncertainty` 0.1 -> 0.11, the small step Scott asked for. Four squat takes in a row
read low with one signature (height ruler 6-10% under at ~75% of the weight, body rulers 10-20%
over), so a tenth less confidence in the low voter moves the blend about +1%. Replayed on all six
squat ledger rows (+1.0 to +1.8 each) and no RDL row. Expect 10-29 set 2's -1.3% to read about
-0.3% on the next build; if the next take reads HIGH, the step was too big and comes back a hundredth.

**THE FIRST PER-LIFT NUMBERS, 10-29** (`FITTED_OVERRIDES["Romanian Deadlift"]`, evidence beside it):
`depthRulerUncertainty` 0.6 (depth read +8..+44% HIGH on 5 of 5 RDL takes; the collapse now weighs
the pair by what each states, which is identical for every lift stating 0.2 twice) and
`maxPeakToMeanRatio` 2.5 (the OVR's own ratio on this lift is 1.57-1.78 on 16 of 16 reps; the
2.0 was 60 bench reps). Replayed on every ledger row: RDL median error 12.0% -> 6.7%, every squat
row identical to the hundredth. See "Second pass, 2026-10-29".

**THE CAMERA HAS A MEMORY AND A LEARNING GATE (2026-11-12), AND TODAY THE GATE ADOPTS NOTHING.**
Run `npx tsx --tsconfig tsconfig.json scripts/camera-memory.ts --write` after adding a round's
ledger rows and fixture. It re-records `shared/witness-memory-on-record.json` (per lift: how far
each ruler, each 3D bone and the object detector sat from the sensor; also in the admin capture
export as `witnessMemory`) and prints two verdicts: whether the ruler trust LEARNED from that
record may replace a lift's settings (held-out sets first, then the all-sets rule), and whether
any rule about which 3D bone to trust may ship. Both read HOLD today. See "The camera's memory".

**WHAT IS KNOWN NOT TO WORK, SO IT IS NOT TRIED AGAIN:**
- **Setting a ruler's uncertainty to its measured miss against the sensor (2026-11-12).** The
  root-mean-square of each ruler's error per lift, put straight into the blend, is no better on
  sets it was not learned from on any lift, and twice as bad on the Back Squat (2.17% -> 4.58%;
  bench 4.88 -> 6.32; RDL 7.16 -> 7.19). `learnedTrustVerdicts()` re-asks every round; adopt only
  when it says so.
- **Leaving 3D bones out of the bone median (2026-11-12).** Without the forearm, without both arm
  bones, legs only, without the torso, without shoulder width, sample-weighted, well-sampled only:
  every one sits within half a point of today's 9.2% over the 23 takes that recorded bones and
  each makes at least one lift worse. `sweepBoneRules()` holds the table.
- Admitting the bench's 1.96-aspect plate by a per-lift aspect ceiling (round eleven, 11-06): the
  plate was 7% SMALL (box 0.814 of expected), so at 73.9% of the blend it reads the take +6.2%
  where the three body rulers read +2.5%; and with the stature yardstick running it is convicted
  by it too (implied 149in), so the ceiling alone moves nothing. The plumbing stays
  (`referenceObjectVerdict.maxPlateAspectRatio`, defaulted); every record still says 1.7.
- Loosening the DUMBBELL press's height ruler (round eleven): 0.1 -> 0.2 reads the take +49.5%
  from +47.0%, because the weight lands on the shoulder ruler (+84%). The shoulder is the lever.
- Writing a ledger row for a take whose reported range is a POINT-RULE artefact (round eleven,
  the single-arm row): it would score a correct scale against a range that half-measured the
  hand, and `shippedUnderDefect` is about the scale. Film it on the rule first.
- Trusting ANY velocity fit made before 2026-11-05 (round eight): the shared `DRIVE_ONSET_FRACTION`
  0.04 (10-07, thirteen sets), the bench's 0.03 / 200 / 1.6, the press's 0.08 and 0.12, the RDL's
  cap 2.5 and round six's set-mean costing were all measured with the segmenter reporting the
  LOWERING. On the drives the 10-07 methodology picks onset 0.0 (median duration error 0.059
  against 0.168 at 0.04 over its seven sets) -- recorded in
  `the-drive-window-was-fitted-on-thirteen-sets.test.ts`, NOT refitted the same day the labels
  flipped. Re-derive from the corrected replay, never from a note dated before 11-05.
- Re-fitting the bench's window or cap on the drives today (11-05): the clean benches scatter from
  -5% to +47% at onset 0 and +4% to +47% at 0.04. Rule #6.
- Making the agreement test symmetric for EVERY ruler (10-29 round two): the 10-05 Back Squat goes
  from -3.58% to +24.43%, because its height ruler sat at 0.7 of the body rulers, was the one near
  the sensor, and was admitted from THEIR end. The asymmetry is load-bearing for body rulers and a
  defect only for a plate, which is why `scalesAgree` asks the plate from both ends and nobody else.
- Reading a floored RDL peak off the UNFILTERED window (10-29): the low-confidence frames are
  noise, not the missing peak -- 2.56, 1.95, 2.0 m/s against a sensor at 1.6. Reverted before
  it shipped; the replay harness is what caught it.
- Refitting the SHARED `DEPTH_RULER_BIAS` (10-29): every value that helps the RDL hurts every
  squat and the worst case stays above 20%; at 1.25 the 10-19 RDL flips to -36% when the plate
  takes the cluster. A shared constant is the wrong lever for a hinge-only error.
- Fitting the RDL by carrying the in-plane 3D value with the pair's split as uncertainty:
  reds three pinned OVR guards (10-19). Widening the collapsed witness alone: no effect (10-19).
- Refitting `HEIGHT_RULER_UNCERTAINTY` or `BIACROMIAL_HEIGHT_FRACTION` off a squat: the squat
  only lands because the height ruler (8-10% LOW, 75% of the weight) cancels the two body rulers
  (13-20% HIGH) on all three squat takes. Move either side alone and the squat breaks.
- TRUSTING `plateBoxToExpectedRatio` AS A TEST OF A PLATE (round six, 10-31). It divides the
  measured box by what the blend-with-the-plate-removed expects, so it can only ever say "is this
  box the size the REST of the scene says" -- and when the rest of the scene disagrees with itself
  the answer means nothing. The row's set 3 read **0.964** on a plate 23.8% high, because the
  non-plate pair spanned 58% and the plate sat near its midpoint; the bench read 0.849 on a plate
  only 7.8% off, so it is not even monotonic in the plate's real error across those two takes. The
  10-09 note's prediction ("at 1.2-1.5 the next work is a corroboration rule") assumed the
  diagnostic would flag the bad take and it did not. What is needed is the PLATE's own scatter.
- READING THE ROW'S SET-3 IMPROVEMENT AS ROUND FIVE'S YARDSTICK FIX WORKING (round six). It was
  not engaged: `scaleYardstickAbstained` and `scalesRejectedAsImplausible` are both empty on that
  take. +52.8% -> +23.2% across builds is a different fault, not a partial cure.
- THE BENCH'S 0.02 WINDOW AS A CURE FOR ITS PEAK (round six): set 3 reads mean +12.1% AND peak
  +25.3%. The window moves the mean; the SMOOTHING moves the peak. Round four's own sweep
  separated them and the 0.02 step is held back for the trace-poor bench, not for the peak.
- READING BENCH SET 3'S SCALE AS A DETECTOR FAULT (round six). Its plate was boxed over 205 frames
  at 0.60-1.00 confidence with an aspect ratio of 0.93 and came out 7.3% small -- **1.26 sigma** of
  the detector's own stated noise, an ordinary draw. The error was the WEIGHT, not the box. Do not
  chase the detector on a take whose `referenceObject.samples` is in the hundreds and whose aspect
  is near 1.0; read the sigma it is being handed instead.
- MOVING THE BENCH'S SMOOTHING OFF 200ms (round six, re-swept 10-31 on seven bench takes with a
  sensor peak): 165 bias +3.0% / median |err| 10.9%, **200 +0.2% / 9.3%**, 240 -2.7% / 10.3%, 280
  -9.1% / 10.8%. 200 is the minimum on both measures; every value past it hurts five takes to help
  the two 10-30 ones. The bench's remaining peak error is not the smoothing.
- READING THE OUTLIER FLAG INTO THE BENCH'S SET PEAK (round six). `repConsistency` flags set 3's
  reps 7 and 8 and `setRangeOfMotion` already drops them, which is why its range of motion reads
  +5.5% rather than +11%. Dropping them from the PEAK moves it 1.14 -> 1.135, because rep 7 is high
  and rep 8 is low and they cancel. It is not that take's lever.
- FITTING A WINDOW CONSTANT AGAINST A VELOCITY WITHOUT CHECKING WHICH WINDOWS ITS NUMERATOR AND
  DENOMINATOR CAME FROM (round six). Round four's 0.03 and round five's 0.08 were both fitted
  against a set mean pairing the phase's distance with the drive's time, so a smaller fraction
  dragged the mean down through the denominator alone. With the pairing fixed, 0.03 is inert on the
  bench's own takes and 0.08 overshoots the press 5-6% low. The values were not wrong to try; the
  evidence for them was measured through a bug.
- Fitting `DEPTH_RULER_BIAS`: depth has read HIGH on every take since the height went on file
  (+14, +22, +27, +35, +38, +44%), scatter as wide as the bias. Rule #6.
- Refusing the shoulder ruler: the only good voter on a bench (10-09).
- Admitting the plate on a HINGE: the retrained detector boxed the plate 1.75x (10-19) and **2.19x
  (10-29)** too big on the two RDL takes read since the retrain, against 1.01-1.03x on held-out
  images, and the gates were right both times. On the 10-30 BENCH it boxed 0.919x and was the
  ruler that landed the take -- so "the object witness is not a ruler on a real take" is now a
  statement about the RDL's framing (plate edge-on, square to the lens), not about the detector.
- The shared `DRIVE_ONSET_FRACTION` 0.04 on a BENCH (10-30): the mean reads +6..+16% HIGH on every
  clean bench take in the repo (+10.3, +10.4, +6.4, +15.7) with the scale inside 3%, because the
  10-07 fit was across five movements and on the sensor's DURATION. The bench carries its own 0.03
  now (0.02 next, if the next bench still reads high); do not move the shared value for it, the
  squat and RDL read the shared copy.
- A bench peak-to-mean CAP as the bench's peak fix (10-30): 1.6 caps half the reps on every take
  (4 of 8, 3 of 10) -- a cap doing the measuring, not a measurement. Smoothing is the lever and
  200ms is where it stops helping: 210+ pushes set 7 and set 10 to -5.5%.
- Raising the onset above 0.04 on a bench (10-30): 0.06-0.15 take the mean from +10% to +18..+41%.
- Smoothing 200 on the PRESS (10-30, round five): the peaks drop 6-8 points on both sets (set 1
  -7.2% -> -8.6%, set 2 +0.8% -> -5.9%) where the bench gained 4. The press keeps 165.
- Onset 0.10 on the press (10-30): lands set 1 (-0.1%) and pays +2.7/+2.9 on set 2 and the 10-02
  fixture; 0.08 is the balanced step and 0.10 is the next one only if the next press reads low.
- Recovering the press's eighth rep by `edgeOversizedAmplitudeRatio` (1.6/2.5/4) or by the logged
  count (8, 9, null): every combination returns 7 on both sets, and `loggedReps: null` returns 2
  on set 2. The fold is in the segmenter's treatment of a DOWNWARD re-rack, not in either knob.
- Fixing the row's set 2 by the grip-to-shoulder RATIO alone (abstain under ~0.9): a close-grip
  bench sits near 0.7-0.95 legitimately, so that threshold would switch the yardstick off on the
  one lift it was built for. The majority rule needs no threshold.

**WHAT ROUND ELEVEN POINTS AT, UNFITTED** (see "Round eleven, 2026-11-06"):
- The dumbbell press's height ruler (+44%): the ankle landmark wandered 420px with the wrists at
  the top edge of the frame -- a stature span measured short and jittery. The height ruler could
  state its own per-frame scatter the way the shoulder ruler states `spanSpreadFraction` (a floor
  that can only loosen); the export does not carry the span's scatter yet, so it is a diagnostic
  to add before it is a rule to fit.
- The 3D bone pick on an even count takes the upper middle: the press's upper arm (+13%) over its
  torso (+1.6%) and shin (-1.3%), while on the bench the upper middle (torso) was the better bone.
  A shared rule; cost it on the corpus before touching it.
- The shoulder landmarks collapse with the arms overhead (55% of breadth on the dumbbell press;
  the barbell presses' +49% in 10-09 are the same thing). The grip rule reaches a barbell press
  and not a dumbbell one; an overhead-lift rule keyed on the wrists being above the shoulders
  would reach both, and wants a second dumbbell take.
- The row's working-hand trace against the sensor, and which arm the camera saw: per-side filming.
- The bench's window: fix the scale (now +2.5%) and read the next bench's mean before touching it.

**WHAT ROUND FIVE POINTS AT, UNFITTED** (see "Round five, 2026-10-30"):
- The press's eighth rep, on BOTH sets now (19.0-19.8s on set 1, 26.4-27.4s on set 2, a 68cm and
  a 58cm press folded into the 2.7m lowering that follows). The RDL loses one the same way on
  10-19 and 10-29. A segmenter rule about a downward re-rack, shared: the last rep's eccentric
  should end where the bar stops at the shoulders, not where it reaches the floor.
- The row's velocities at the corrected scale: set 2's mean ~1.05 against 0.85 (+24%) and peak
  ~1.64 against 1.48 (+10%); set 1's +24%/+6% at its own corrected scale. The harness onset sweep
  on set 2 at the corrected scale: 0.04 -> +17%, 0.02 -> +5%, **0.01 -> +1%**, 0 -> -11%. One take
  points at a row window near 0.01; set 1 has not been swept; NOT fitted on one take with a
  half-carried trace (Rule #6).
- The press's set 2 range of motion, -8.1% with the scale within 2% of set 1's: 28 dropouts and
  206 wrist frames under the floor on an 85lb press filmed head-on. A trace, not a scale.
- Bench set 2 has a sensor screen and no Forge capture in the export. Either the camera did not
  run on it or the set never reached the server; the debug console on the phone says which.

**WHAT ROUND FOUR POINTS AT, UNFITTED** (see "Round four, 2026-10-30"):
- The row's velocities with the scale right get WORSE, not better: mean would read ~1.24 against
  0.89, peak ~1.80 against 1.51, because the segmented phase (0.45-0.63s) is already shorter than
  the sensor's concentric (0.55-0.66s). The bottom of a Pendlay rep is invisible to the hand
  tracker (hands at the plates: 172 frames under the wrist floor, 196 lone-hand points), so the
  phase starts late. A trace fault; no number in the row's record reaches it. The row's smoothing
  at 200 would take today's peak from +6% to -2.6% at the shipped scale (one take plus the weak
  10-02 fixture), recorded, not shipped.
- The press's eighth rep: in the trace at 19.0-19.8s, folded into the 2.7m lowering to the floor
  that follows the last press (the eccentric runs on into the re-rack). A press and a squat
  re-rack DOWNWARD where a bench re-racks UP, which is why the bench's edge rules do not see it.
  The RDL has lost one rep per take the same way (7 of 8, 10-19 and 10-29). Segmenter, shared.
- The press has no sensor numbers. Its 7 reps read ROM 63cm, mean 0.71, peak 1.30, filmed
  head-on (`facing_camera`) this time where 10-06's -1.8% press was side-on.
- The bench's peak is still +14% on today's take at the bench's own smoothing (the four-take bias
  is +3.0%); reps 4 and 5 read 1.43/1.39 against 1.03/1.05 with per-rep ROM 38/43 against the
  sensor's 34/37 -- position noise on an oblique bench, not a window.
- The bench's mean at 0.03 is +8.8% on today's take and +6.3% bias on the four clean takes; 0.02
  takes those four to +0.1% bias and the 09-29 dropout take from -15.6% to -31.2%. If the next
  bench on the new build reads high, 0.02 is the step; if it reads low, 0.03 stands.

**WHAT ROUND TWO POINTS AT, UNFITTED** (see "Round two, 2026-10-29"):
- The RDL's velocities with the scale right: mean 0.68 against 0.85, peak 1.23 against 1.43. The
  concentric runs 0.83-0.93s where the sensor's 0.625m at 0.85m/s is ~0.74s -- the window is a
  quarter long on a hinge. The next RDL lever is the drive window, in the RDL's own record
  (`driveOnsetFraction` is a field), after a second square-on take confirms the scale.
- The jump: DECIDED in round three (10-30), not left to the sensor -- the hip's drive keeps the
  floor scale (see "Round three"). What is left: set 1's peak -13% on a trace with 21 dropouts
  (`cadenceHeld` 0.914) against set 2's +2% with 23 dropouts, so the dropouts alone do not
  separate them; and the mean +15% / +7% beside a window (0.18-0.28s) the sensor reads at
  0.18-0.20 TPV -- the concentric window's start is the lever, in the jump's own record, after
  the next box set confirms the peak holds at the floor scale.
- 7 of 8 RDL reps found on both sets, 10-19 and 10-29: the segmenter loses one every take.

**WHAT THE MORNING'S EVIDENCE POINTED AT, UNFITTED** (see "Three lifts beside OVR, 2026-10-29"):
- The RDL is two faults on one take: body rulers all high (the collapse again, plus a shoulder
  span foreshortened on an oblique hinge) AND a hand trace with 27% of frames under the wrist
  visibility floor, 5 of 7 peaks floored, per-rep ROM 62-93cm against the sensor's 59-64.
- The box jump's `takeoffVelocityMps` on a BOX set is an ankle-ballistic number (the ankle lands
  61cm up because the knees tuck; the centre of mass does not) and reads +30% against the
  sensor's hip; the countermovement's `concentricPeakVelocityMps` is the hip and reads -30%.
  Neither is the sensor's quantity yet. The rise onto the box is right.
- The squat's three identical signatures (height low, body rulers high) are the first stable
  bias pattern on this account. Three takes is not a fit; a fourth and fifth squat beside the
  sensor are what would make one admissible.

Written during the database audit, from reading the tracking code and from
Scott's account of what has actually been tested on real lifts. The point of
this file is that several of the constraints below are not visible from the
code alone and not discoverable by testing the wrong exercise, so a session
that reaches for the obvious answer will get a plausible number that is
wrong.

## The camera's memory, learned trust and the bone rules (2026-11-12)

Scott, after the audit: "concerning the ai I want it to learn and get smarter ... get better at
object detecting, get better at detecting body and movement" and then "build them all in order".
Four things were on the list. The first (feeding the object detector from real takes) is his
labelling and is not in this change. The other three are built, costed on every sensor-paired
take, and HELD on the development branch while he films.

**What was built, and which piece of code it is.**

| piece | code | what it does |
|---|---|---|
| Witness memory | `shared/witness-memory.ts`, `client/src/lib/witness-takes.ts`, `shared/witness-memory-on-record.json` | Per lift: each ruler's and each 3D bone's lean, miss and times-furthest-out against the sensor, and the object detector's seen / locked / voted counts. In the admin capture export as `witnessMemory`. |
| Learned ruler trust | `shared/learned-ruler-trust.ts`, `client/src/lib/learned-trust-verdict.ts` | Measures each ruler's uncertainty per lift from the ledger and tests it leave-one-out; may ship only if it wins on held-out sets AND the all-sets rule allows it. |
| Bone rules | `client/src/lib/bone-rule-sweep.ts` | Seven rules about which 3D bones to leave out, each replayed on every take that recorded bones; a shared rule may ship only if the average falls and no lift with two or more sets gets worse. |
| The one command | `scripts/camera-memory.ts` | Prints all three and, with `--write`, re-records the memory. |

**What the memory says today (lean % / miss %), the lines worth reading first.**

- **The object of known size has voted in the scale on 7 of 35 takes** (bench 2 of 5, RDL 3 of 8,
  Pendlay row 1 of 3, barbell press 1 of 3, and never on the Back Squat's 8). On the takes with detector telemetry the
  squat's plate was seen on 0 of 2 and the bench's on 2 of 3. Rule #5's open item, as a count.
- **`depth` is the furthest ruler from the sensor more often than any other**: 5 of 8 squats
  (+21.6 / 27.3), 3 of 8 RDLs, 3 of 4 dumbbell presses (+44.9 / 45.0), 2 of 3 Pendlay rows (-53.5).
  It leans HIGH on the standing lifts and LOW on the rows.
- **On the bench every body ruler leans low** (3D pair -21.5, shoulder -7.7, depth -7.3) and the
  plate, when it votes, reads +6.1 / 6.4 -- the best witness the bench has.
- **Bones: the torso reads about -40% on both rows** (a hinged torso foreshortens), the forearm
  reads low on every lift but the squat, and on the squat the torso (-5.4) and shoulder width
  (-2.8) are the two nearest the sensor while every limb bone reads +8 to +14.

**Why nothing is adopted, in numbers.** Learned trust, held out: squat 2.17% -> 4.58%, bench
4.88 -> 6.32, RDL 7.16 -> 7.19; the other four lifts have 3 or 4 sets and learning starts at 5.
Bone rules: 8.7% to 10.2% against today's 9.2%, each worse on at least one lift. The take-to-take
wobble (Rule #6) is larger than anything a weight can remove, which is what the 11-11 all-sets
rule already said; this measures it on the two levers people reach for next.

**What it is for, then.** The verdicts are pinned in
`the-camera-remembers-every-paired-take.test.ts` as a RECORD. When a new round's rows flip one --
a lift's learned settings win held out, or a bone rule stops costing any lift -- the test reds and
says where the change goes. That is the loop: film, add rows, run the command, adopt what the
evidence earned. No number on a phone moved in this change and no take is refused by any of it.

**Open, named.** The memory's object counts cover only takes whose export carried
`objectLock` (15 of 35). No barbell lift's export shows a secondary class being asked for
(`secondaryCoreMlClass: null` on every take since 11-05), which is worth reading before the next
detector retrain. Sprint, mechanics and sled still read shared constants.

## Round sixteen, 2026-11-10 evening: set 3 of bench, dumbbell press and single-arm row (build 732)

OVR screens: bench set 3 (135x8: 0.74 / 1.04 / 14.5in), press set 3 ("Push Press" 30lb x11, the
first three set-up on Scott's word -> 1.03 / 1.59 / 21.2in over eight), row set 3 (70lb x17: reps
1-8 left 0.90 / 1.44 / 17.9in, 9-16 right 0.83 / 1.32 / 16.3in, 17 the set-down at 10.0in). Export
at 20:05; the capture download now carries `side` (round fifteen's fix, live on Render).

**Scott: "what the heck happened to my left side video for rows? Right side captured all 8 but left
only did 4??"** The video was recorded (hasVideo true); the rep count was not. Read off the stored
trace (`replay` with the left take's points cut at different starts):
1. **The pickup swallowed pull 1.** The hand goes down to the dumbbell (0.5-2.5s) and the first pull
   comes straight out of the lift-off as one 47-56cm upward phase, which the edge rules drop as
   oversized. Starting the replay at 2.8s returns it.
2. **The working wrist went unseen for 1.36s** (4.5-5.9s; framesNoWristOrImplement 23). One pull is
   inside that hole and no rule can return it. **The live path kept the take** because its gate
   measures gaps in the BODY observation (`maxTracedGapSeconds`, 0.19s here), not in the working
   wrist. The right take fell back to the file path on a 0.43s body gap and found 8 of 8. **Next:**
   a wrist-gap measure in `AvBodyTrackingPlugin.swift` beside the body one (for a unilateral lift,
   the declared side's wrist), so a take with a hand-hole is re-read from the file.
3. **The rep before the hole was deleted as a rack move.** The phase across the hole fails the shape
   tests, which split the set into a run of 1 and a run of 4, and the isolation rule
   (`ISOLATED_RUN_MAX_FRACTION`) removes a run a quarter the size of the largest. **FIXED, shared:**
   a phantom that holds a sampling hole of 0.5s+ (`TRACE_HOLE_SECONDS`, `holdsTraceHole`) does not
   end the run; it is still not counted. Left 4 -> 5. Across the corpus it moved exactly one other
   take, the 10-02 bench, 9 -> 10 of its 10 (off `KNOWN_UNDERCOUNTS`). Mutation-tested.
4. **The last pull merged with the set-down.**

**Bench set 3 read 15cm a rep (scale_suspect).** Scale 0.00413, the same as set 2. The hand went
unseen for 0.3-0.6s at the bottom of every press (gaps at 9.8, 10.9, 11.9, 12.8, 13.8, 15.9, 16.9s;
cadenceHeld 0.77; 77 frames under the wrist floor) on the FILE path, so each rep's range was cut off
at the chest: 30 / 30 / 13.5 / 13 / 11 / 29 / 16.5 / 17.5cm against the sensor's 35-42. Not a scale,
not a ledger row. Next on the bench: what hides the wrist at the chest from this camera spot.

**Fixes, one step per lift, costed on every ledger row:**
- **Bench `depthRulerUncertainty` 0.18 -> 0.15** (round fifteen's named next step): 10-30 +1.58 ->
  +0.13, 10-30 set 3 +3.77 -> +3.56, 11-06 +0.32 -> -2.77 (moves away), 11-10 set 1 -7.28 -> -4.84,
  set 2 -14.20 -> -13.12; mean absolute 5.43 -> 4.88.
- **Press `body3DCorrectedUncertainty` 0.15 -> 0.12 and `driveOnsetFraction` 0.01 -> 0:** 11-06 +25.2
  -> +21.6, set 1 +27.4 -> +25.1, set 2 +6.5 -> +4.3, set 3 (new row) +12.8 -> +10.2. With the scale
  divided out: set 1 +13.1 -> +5.3, set 2 +17.0 -> +14.2, set 3 +10.8 -> +7.3. No rep count moves.
- **Row `depthRulerUncertainty` 0.4 -> 0.6:** set 1 left -4.4 -> -2.7, right +10.5 -> +11.0 (moves
  away), set 3 left -38.1 -> -35.4, right -30.5 -> -28.3.

**Known not to work / open, so it is not re-proposed:**
- **The row's body rulers read -20% to -39% on every take** (3D pair -35/-20/-33/-39%; depth lower
  still); set 1 only landed because the shoulder ruler voted. On set 3 the shoulder was refused on
  the left (spread 0.444) and voted on the right at a spread of 0.62 reading 2x high. Swept and
  rejected: body3D 0.3 (set 1 right +22%, set 3 left -42%), depthRulerBias 0.6 (moves nothing; the
  collapse is weighted, not biased, on these takes). Rule #5: the dumbbell was found (19 and 45
  candidates) and never held a lock (best confidence 0.60-0.63), and has no standard size anyway.
- The press finds 7 of 8 on set 3 (the set-up merged with the first press, as on 11-06).
- The row's timing was left at 0.01: 0 reads the left closer and the right further.

Tests: `ovr-2026-11-10-set-three-reads-only-its-own-record.test.ts` (6 cases), ledger rows
`2026-11-10-dumbbell-shoulder-press-set-3`, `-single-arm-dumbbell-row-set-3-left` / `-right`, ground
truth `OVR_*_SET3_2026_11_10`, fixture `__fixtures__/ovr-2026-11-10-set3-export.json`.

## Round fifteen, 2026-11-10 evening: set 2 of bench, dumbbell press and single-arm row (build 730)

Scott sent the set-2 OVR screens (bench 135x8; the press as the OVR's "Push Press" 30lb x11 with
"skip the first 4 reps, first actual rep is the .92 rep" -- the 0.92 is the fourth row on the screen
after 0.85, 0.60, 0.51, so the eight from it on are the set and match the eight logged; read
literally "skip four" leaves seven, and the anchor he named wins) and the evening export. Row set 2
has no OVR screen; the row screen he re-sent is set 1 (70lb x20, reps 1-10 left, 11-20 right), whose
per-rep numbers are now in `OVR_SINGLE_ARM_DUMBBELL_ROW_2026_11_10`.

**The export, his question:** all four row takes are in it as four captures (sets 1-4: Set 1 Left,
Set 1 Right, Set 2 Left, Set 2 Right), each `hasVideo: true`, each with `trace.declaredSide` and
`unilateralWorkingHand` agreeing. **But no capture carried `side`**: `getStoredCapturesForReplay`
did not select it and the route builds each capture field by field. Both carry it now
(`server/the-capture-download-carries-the-side.test.ts`, mutation-checked; an itest case drives the
query). Server-side: ships on Render.

**What was measured, at round fourteen's record (as filmed on 730 for set 2):**

| take | ROM vs OVR | mean vs OVR | peak vs OVR | mean at true scale |
|---|---|---|---|---|
| bench s1 (728, replayed) | -8.6% | +22.2% | +26.5% | +33.7% |
| bench s2 | -14.8% | -5.1% | +10.8% | +11.3% |
| press s1 (728, replayed) | +31.3% | +51.9% | +46.4% | +15.7% |
| press s2 | +10.1% | +26.7% | +34.3% | +15.1% |
| row s1 left / right | -4.5% / +10.5% | +22.6% / +11.9% | +25.4% / +26.6% | +28.4% / +1.2% |

**Fixes (one per lift, each costed on every ledger row of that lift; nothing else moves):**
- **Bench `depthRulerUncertainty` 0.2 -> 0.18.** The depth ruler is the highest of the bench's rulers
  and both 11-10 sets read low. Ledger: 10-30 +2.29 -> +1.58, 10-30 s3 +3.91 -> +3.77, 11-06 +2.14 ->
  +0.32, 11-10 s1 -8.57 -> -7.28, s2 -14.8 -> -14.20. 0.15 is the next step (11-06 crosses to -2.8).
  **Rejected:** body3D 0.3 (moves the plate-led 10-30 rows away) and smoothing 200 (s2 peak worse).
- **Press `body3DCorrectedUncertainty` 0.2 -> 0.15 and `driveOnsetFraction` 0.02 -> 0.01.** The 3D
  pair is the lowest ruler on all three press takes. Ledger: 11-06 +31.22 -> +25.17, s1 +31.30 ->
  +27.42, s2 +10.1 -> +6.46. Window: s1 +15.7 -> +13.1 at true scale, s2 unchanged (0 would take s1
  to +5.3 and s2 to +13.1 -- the next step).
- **Row `driveOnsetFraction` 0.02 -> 0.01**, costed on set 1 only (left +28.4 -> +26.2, right +1.2 ->
  +0.2 at true scale). 0 reads set 2 right -8% at true scale against the set-1 proxy; held.

**Known not to work / not done, so it is not re-proposed:**
- The row's left/right gap is not a constant. Trace travel per rep, set 1: left ~150 units for
  46.8cm, right ~203 units for 43.5cm -- the right arm moved nearer the lens. Set 2: 162 vs 164
  units, so the setup changed between sets. The body rulers measure the torso, not the hand; a
  per-side scale wants the working wrist's depth from the 3D pose relative to the shoulders.
  `biacromialToleranceFraction` 0.3 was swept: it fixes the right (+10.5 -> -1.9) and breaks the
  left (-4.5 -> -19.0).
- The bench's set 1 and set 2 read six points apart on one camera; its window reads +33% and +12%
  at true scale and the drive fraction does not move set 2 at all. A timing rule, not a constant.

Tests: `ovr-2026-11-10-set-two-reads-only-its-own-record.test.ts` (6 cases), two ledger rows
(`2026-11-10-bench-press-set-2`, `-dumbbell-shoulder-press-set-2`), ground truth
`OVR_BENCH_PRESS_SET2_2026_11_10`, `OVR_DUMBBELL_SHOULDER_PRESS_SET2_2026_11_10`, the row's set-1
per-rep screen, fixture `__fixtures__/ovr-2026-11-10-set2-export.json`.

## Round fourteen, 2026-11-10: bench, dumbbell shoulder press, single-arm row (build 728)

Scott: "For calibration I want every lift to at least be touched. If there's only one fix, fix it,
if there's multiple, fix them. We are trying to get to 0% deviation from the OVR data. Consistent
0%." And: "Only the 3 exercises today, bench row and shoulder press."

**What was filmed** (OVR numbers in `tracker-ground-truth.ts`, `OVR_*_2026_11_10`; Forge captures in
`__fixtures__/ovr-2026-11-10-export.json`; ledger rows `2026-11-10-*`):
- Bench 135x8, FILE path (live fell back at coverage 0.83). OVR mean 0.72 / peak 1.02 / ROM 14.3in.
- Dumbbell shoulder press 30lb; the OVR counted 12 and **reps 1-4 are set-up** (Scott: "the .91 seems
  like the start"), so the sensor's reps 5-12: mean 0.902 / peak 1.53 / ROM 21.5in.
- Single-arm dumbbell row 70lb, **ten reps per side on purpose** (logged 8), filmed as two rows on
  build 728's per-side pager: Set 1 · Left and Set 1 · Right. The OVR recorded all twenty in one set:
  **reps 1-10 left, 11-20 right**. Left mean 0.954 / peak 1.499 / ROM 18.43in; right 0.894 / 1.446 /
  17.13in. Forge found 9 of 10 on each side, with the working hand matching the declared side on both.

**As filmed (shipped):**

| take | ROM | mean | peak | mean with the scale divided out |
|---|---|---|---|---|
| bench | -10.2% | +22.2% | +24.5% | +36.2% |
| press | +46.5% | +71.8% | +63% | +17.3% |
| row left | -9.0% | +21.6% | +18.7% | +33.6% |
| row right | +9.2% | +16.3% | +29.3% | +6.6% |

**The fixes, each in that lift's own `FITTED_OVERRIDES` record, each with `FITTED_OVERRIDE_EVIDENCE`:**
- **Bench**: `body3DCorrectedUncertainty` 0.2 -> 0.25 (scale), `driveOnsetFraction` 0.04 -> 0.03
  (window). Ledger: 11-10 -10.2 -> -8.6, 11-06 +2.5 -> +2.1, and the two plate-led 10-30 rows a little
  the wrong way (+2.20 -> +2.29, +3.58 -> +3.91); mean absolute 4.63 -> 4.24. Window: every bench take
  with a sensor mean moves toward it except 11-06 at its shipped scale (-7.1 -> -8.6; with the scale
  divided out it improves, +6.3 -> +4.6), and the 10-02 bench (wrists lost for half the take) comes
  inside 20% of the sensor for the first time (`set-two-beside-ovr-2026-10-02.test.ts`, no longer
  `it.fails`). **Next steps: 0.3 and 0.02, each costed the same way.**
- **Dumbbell shoulder press**: `heightRulerUncertainty` 0.1 -> 0.4, `depthRulerUncertainty` 0.2 -> 0.6
  (scale), `driveOnsetFraction` 0.04 -> 0.02 (window). The +46.5% is the SAME as 11-06's +47%, a bias
  and not scatter. **Why the height ruler is wrong on this lift, measured:** hip-to-ankle over
  shoulder-to-hip, off `bodyWitnessTrace`, is 1.12 (11-10) and 1.09 (11-06) against 1.26-1.96 on every
  other take in the corpus, so the nose-to-ankle span is not a stature here -- either the press is done
  seated or the feet are cropped; the label was NOT changed to seated, because nobody has said which.
  Ledger: 11-06 +41.8 -> +31.2, 11-10 +46.5 -> +31.3, the two now identical. **What is left is the 3D
  witness**: its bone median landed on the shoulder width (+19.8%) and on 11-06 the upper arm (+13%)
  while the torso read +5.8% and within 2%. Choosing the torso on an overhead lift is a RULE in
  `body-3d-ruler.ts` and the next thing to build; no uncertainty can reach it.
- **Single-arm dumbbell row** (its first record): `depthRulerUncertainty` 0.2 -> 0.4 (the depth ruler
  read -64% and -29%; the Pendlay Row's record already says 0.6 about the same instrument on a hinged
  row), `driveOnsetFraction` 0.04 -> 0.02. Left -9.0 -> -4.4, right +9.2 -> +10.5, mean absolute
  9.1 -> 7.5, the side-to-side spread 18.2 -> 14.9 points. **0.6 is the next step** (-2.7 / +11.0).
  The two sides need scales 1.45x apart (2.14e-3 against 3.11e-3) because the phone sat at a different
  distance from each arm; that is the take's geometry and no constant closes it (Rule #6).

**Swept and NOT shipped:** the press's height uncertainty alone (0.4 gives +35 / +41); the press's
shoulder tolerance 0.8 (moves the two takes apart, +23.7 / +29.1); velocity smoothing on any of the
three (no take improves on both mean and peak); a bench drive onset of 0.02 (11-06 at its shipped scale
-10%). **Rep counts**: no setting swept moves any count on any of the four takes. The row's 9 of 10 on
each side is a count fault for a later round (it was logged as 8, which bounds the count-trim).

**Verified:** the whole client and shared suites (3,542 tests) green; the ledger replays every row
and the squat, RDL and jump rows did not move; `ovr-2026-11-10-every-lift-reads-only-its-own-record.test.ts`
pins that each fix reaches its own lift and no other, and that the window moves every take's mean
toward the sensor.

## Set 2 beside OVR, 2026-10-02: bench, Pendlay row, push press (build 594)

The second set of each lift on build 594, the build cut from the first. Fixtures:
`client/src/lib/__fixtures__/{pendlay-row,bench,push-press}-set2-2026-10-02.json`; test:
`client/src/lib/set-two-beside-ovr-2026-10-02.test.ts`.

| Lift | Path | Device | Sensor | Fix |
|---|---|---|---|---|
| Push press, set 2 | live, 747 frames | 9 reps, 1.07 m/s, 70cm | 9 reps | none needed; the live path's first full take |
| Pendlay row, set 2 | live, 533 frames | 10 reps, 1.07, 56cm | 9 reps, 1.02, 49.5cm | pickup dropped; replays at 9, 1.02, 50.5cm |
| Bench, set 2 | file (live fell back, maxGap 0.43s) | 10 reps, 0.47, 33cm | 10 reps, 0.76, 38.6cm | open, see below |

- **The row's tenth rep was the pickup** (`bar-tracking.ts`, `isEdgeRackArtifact`,
  `EDGE_OVERSIZED_AMPLITUDE_RATIO` 1.6). The first concentric ran 96.8cm over 3.7s, the bar
  coming off the floor to the hang, against a 54cm median rep. Every edge test before this
  looked for a phase that fell SHORT; a phase at the edge that moves far too much is the bar
  being brought to the start. The count trim could not catch it: the program row prescribes
  ten and Scott did nine, so the count agreed with the wrong answer.
- **The live path ran the 3D pose once every four seconds** (`AvBodyTrackingPlugin.swift`,
  `processFrame`, `strideIndex`). The sensor strides are stated in delivered frames (120 is
  once a second at 120fps) and the file path's frame index counts every decoded frame. The
  live path's index counts only the frames the cadence chose, one in four, so the same stride
  fired a quarter as often: 6 3D frames on the row against 27 on its file-read set 1, under
  `MIN_BODY_3D_FRAMES` for every bone, and the take's scale came from the shoulder ruler alone
  (`scaleCandidates` had one entry). The index is scaled back up on the live path, so both
  feeders thin each sensor the same.
- **The bench lost its wrists on 360 of 680 frames** (`trace.framesNoWristOrImplement`; set 1
  from nearly the same angle lost 26). Vision read both wrists under `MIN_VISIBILITY` for half
  the take, the stored trace has fifteen holes of 0.3-1.4s, the segmenter read the holes as
  reps (reps 1-3 are the un-rack at 47-50cm; reps 4-10 are the presses, with their peaks
  floored to their means because the concentric fell in a hole). Fix at capture time, so no
  replay can show it yet: a wrist between `LOW_VISIBILITY_WRIST_FLOOR` (0.2) and the floor is
  used at its own confidence rather than dropped (`pose-tracking.ts`,
  `lowVisibilityWristConfidence`; `av-bar-tracker-dialog.tsx`, `fuseSide`), still through the
  plausibility gate, counted in `trace.wristsBelowVisibilityFloor`. Rule #1 at the sample: a
  wrist read at 0.3 is a worse point than one at 0.7 and far better than none. The plate was
  no help here (`equipmentOffsetSpreadGrips` 0.63 against the 0.25 the substitute needs), and
  the shoulders do not move with a bench bar. Open: whether the plate's offset gate is too
  tight for an oblique bench, and why the live path's largest gap was 0.43s on this take.
- **The press had no video because the program row's form-check switch was off**
  (`workout.tsx`, `mergedTracking`). `recordVideo` required `videoCheckEnabled`, the builder's
  default is off, so the camera filmed the set, saved the numbers and threw the clip away. A
  tracked set now always keeps its clip; the switch only decides whether a coach is asked to
  review it. The export carries `hasVideo` and `videoCheckEnabled` per set so this is a
  column next time, not a guess, and the debug console logs every video outcome (`VIDEO`).

## Three lifts beside OVR, 2026-10-02: bench, Pendlay row, push press (build 589)

Three sets of ten with the bar sensor on the bar, all filmed on build 589 at 120fps, all from an
oblique. Export: the admin captures export of 2026-10-02 19:13. Ground truth in
`client/src/lib/tracker-ground-truth.ts` (`OVR_BENCH_2026_10_02`, `OVR_PENDLAY_ROW_2026_10_02`,
`OVR_PUSH_PRESS_2026_10_02`). The replay harness (`capture-replay.ts`) reproduces the phone on
all three to the second decimal, so every finding below was checked against the replay.

| Set | Sensor mean / peak / ROM | Camera mean / peak / ROM | Reps | Scale vs sensor |
|---|---|---|---|---|
| Bench 135x10 | 0.74 / 1.08 / 37.1cm | 0.85 / 1.22 / 34.7cm | 10/10 | 0.94 |
| Pendlay row 135x10 | 0.85 / 1.54 / 50.0cm | 0.77 / 0.93 / 31.9cm | 11/10 | 0.64 |
| Push press 95x10 | 1.05 / 1.75 / 65.8cm | 1.33 / 1.76 / 81cm | 10/10 | 1.23 |

**Every ruler against every paired set.** With these three there are fourteen sensor-paired takes
carrying each ruler's reading, enough to measure each ruler rather than guess at it (ratio of
ruler to sensor-implied scale, geometric mean and spread of the log ratio):

| Ruler | n | mean ratio | spread |
|---|---|---|---|
| shoulder_width | 13 | 1.13 | 0.095 |
| body_3d (in-plane) | 14 | 0.94 | 0.165 |
| depth | 14 | 0.83 | 0.305 |
| height | 4 | 0.84 | 0.167 |
| plate | 3 | 0.35 | (torso every time) |

Modelled under leave-one-out, the weights `reconcileScaleEstimates` already carries come out best
(about 10% rms); bias-correcting the rulers by their mean ratio made it worse on the sets where
the ruler was exact, and raising the height ruler's uncertainty from its 0.05 cost the three
squats their 4% accuracy. So the constants did not move. The two big misses had specific causes:

- **The row (0.64) was a posture bug, not a weight.** `rejectImplausibleScales` measured the
  body span on a torso held parallel to the floor with the ankles behind the plates, and that
  span implied a 142-inch athlete for the shoulder ruler (0.00475, within 19% of the sensor) and
  a 39-inch one for the plate. Both were thrown out. The one ruler left standing was the height
  ruler, built on that same span, 37% low, carrying a 0.05 uncertainty, so it was the whole
  answer. Fix: `CameraPosture` gains `bent_over` (rows done hinged, good mornings;
  `exercise-camera-profile.ts`), which runs no height ruler and withholds the body span from the
  stature check (`av-bar-tracker-dialog.tsx`, `bodySpanUnits`). The row's remaining rulers then
  blend to 1.11 of the sensor. The grip yardstick still runs on every posture.
- **The push press (1.23) is the shoulder ruler at 1.34 on a standing athlete turned 26 degrees
  from the lens** (`gripAxisFromVerticalDeg`). The 2D shoulder span foreshortens with the turn
  and the ruler's assumed breadth does not. OPEN: the in-plane 3D ruler read 0.83 on the same
  take and is yaw-aware by construction; a yaw read off the 3D pose could de-foreshorten the 2D
  ruler. One take is not enough to fit that. Logged in the fixture; nothing changed for it.
- **The "plate" was the athlete's torso on both standing takes** (103x214 and 191x344 px boxes,
  aspect 2.08 and 1.81, at a third of the true scale), and the plate has now been wrong in all
  three paired sets where the detector offered one. Two fixes: `MAX_PLATE_ASPECT_RATIO` 2.5 ->
  1.7 (`shared/tracker-arbiter.ts`; a disc 54 degrees off-axis reads 1.7), and a plate that
  corroborates with NOTHING while two or more other rulers are present steps out of the vote
  (`reconcileScaleEstimates`). Before this a lone plate won by rank, which is a leader wearing a
  rule's clothes (Rule #3). A plate anything agrees with keeps its rank; one against one is still
  rank's to break.
- **The bench reached the tracker with `movementType` null.** The program row was a copy that
  never carried the library's "Push", so the expected pattern, the torso-at-rest rule and the
  trust note all ran on nothing ("didn't clearly match the selected exercise" on a textbook
  bench). `inferMovementType(name)` is the fallback for a missing type, never an override.

**Still open from these three, with the code each belongs to:**

- **Bench mean 15% high with the range of motion 6% low** means the concentric window is short:
  0.33s against the sensor's ~0.50s on the middle reps. `trimPhaseToDrive` / `trimPhaseToTravel`
  (`bar-tracking.ts`). Bench set 10 passes within 10% through the same code, so the difference
  is in this trace: oblique, 100 lone-hand-carried frames, 14 side flips, a 2.6s hole
  (`largestGapSeconds`). Rep 1 (0.29 m/s, 0.83s) is the settle after the un-rack read as a rep.
- **Row counted 11.** The eleventh (19980-22382ms, 0.70 mean = peak, 27cm) is the bar going to
  the floor after the last pull. Its oddness score sits under `MIN_COUNT_TRIM_ODDNESS` (1) so the
  count trim kept it. Not changed: lowering that floor on one set is the kind of tuning that
  broke bench set 3.
- **Push press rep 1 is the un-rack and dip** (34cm, 0.23s, mean = peak at 1.64) and the count
  trim removed a real press from the far end instead. `repConsistency.outlierReps` already names
  it. Same rule as the bench settle: it is at the front edge and odd; the trim chose the back.
- **Peak velocity on the press read 1.76 against 1.75 with the scale 23% high**, so at the right
  scale the camera's peak is 20% low on a lift whose time to peak is 0.21s. `velocitySmoothingMs`
  165 flattens a 0.2s drive. The squats and benches (0.3-0.5s drives) do not show it.

**The live path, and why the press felt slow.** All three takes fell back from the live trace to
a full re-read of the file: coverage 0.47-0.49, drop rate ~2.1 against a gate of 0.9 and 0.05.
Vision takes ~45ms a frame on this phone, so at 120fps the delegate is busy for five frames in
six and the capture discards them as late; "every Nth delivered frame" on top of that gave a
cadence nobody chose, and the gate was never going to pass at 120fps. The press clip was 33s and
so paid the longest re-read (22s of analysis after a 22s set). `AvBodyTrackingPlugin.swift`:
the live delegate now samples by presentation time (one target interval, stride over capture
rate, between processed frames; sooner frames are skipped before the scaler runs), and the gate
is coverage >= 0.5 of the target rate AND the largest inter-frame gap <= 0.25s
(`maxInterFrameGapSeconds`, which was already measured). A trace at half the rate with no hole in
it is the same measurement at a coarser cadence; a hole is what makes one unusable. The result
carries `liveSkippedForCadence` and `liveMaxGapSeconds`. UNTESTED ON A PHONE: the next take says
whether it holds (`analysisPath: "live"` in the recording diagnostics). If it does, the wait
after Stop drops from ~20s to the upload alone.

## What has actually been field-tested

Four exercises, as of this writing:

- **Back squat** — bar path / full, filmed from behind
- **Pendlay row** — bar path / full
- **Bench press** — bar path / full, filmed from behind
- **Box jump** — jump mode

Everything else in the tracking system is unvalidated against real footage.
That includes sprint, mechanics, med ball, kettlebell swing, sled push and
both rotation modes.

Planned order after these, per Scott: **deadlift**, then **med ball throws**
(the two together), then **Olympic lifts**.

## Trust scores are structurally sound and numerically untuned

Every capture mode now produces a confidence score, normalized into
`workout_set_entries.trust_score_pct` and `skill_session_logs.trust_score_pct`.
The structure is right and the inputs are real signals. **Every threshold in
it is a guess**, made without footage to calibrate against, and the modules
say so.

A trust score is therefore currently a relative signal, not an absolute one.
"This capture scored 40" does not yet mean anything in particular. Calibrating
means running real captures — some deliberately bad — and checking whether the
scores actually separate them.

Note also that a trust score is not accuracy. Adding one changed no reading.
A jump height or a 40 time comes back the same number it did before; what
changed is that it now arrives with a statement of how much to believe it.

## Camera angle changes which axis is measurable

`barPathDeviationCm` takes the median horizontal position across a rep and
reports the 90th percentile distance from it, across **both** horizontal axes
(side-to-side and front-to-back).

The two axes are not equally trustworthy:

- Side-to-side, filming from behind, is real image-plane motion. Measured well.
- Front-to-back, filming from behind, is **depth**, which the pose model
  estimates rather than observes. It is the least reliable number the tracker
  produces.

Squat and bench are currently filmed from behind, which means the axis being
measured best is the one that matters least, and the fault a lifter actually
cares about — the bar drifting forward over the toes, or travelling toward the
face on a press — is being inferred from estimated depth.

A **side view** swaps this: forward-back becomes ordinary image-plane motion.
It should give a materially more trustworthy deviation number for the sagittal
fault. The rear view stays better for left-right bar tilt and for leg-drive
asymmetry, which needs both sides visible.

These are two captures answering two different questions, not a replacement.

**This is reasoning from how the numbers are computed, not from footage.**
Nobody has measured how bad the depth estimate is on real equipment. The test
is to film one set from both angles and compare the deviation each reports.

## Bench press has a known calibration weakness

Calibration resolves a pixels-to-metres scale from a head-to-ankle read
(`calibrateFromFrames` in `pose-tracking.ts`). A lying-flat athlete with feet
out of frame cannot produce one.

A previous attempt worked around this by switching horizontal press/row
barbell sets to a plate-based scale, trading bar-path corroboration for
calibration. Field data the same night showed that made the fused signal noisy
enough to invent readings, and it was reverted — see
`av-bar-tracker-dialog.tsx`'s own comment.

So of the four validated exercises, **bench is where a wrong number is most
likely to be a calibration failure rather than a tracking failure**, and the
two look identical from outside.

## Olympic lifts need their own path model, not a library entry

This is the one that will silently produce wrong numbers if someone treats it
as a new exercise with bar-path tracking switched on.

`barPathDeviationCm` measures departure from a straight vertical line. Peak
velocity is computed on the **vertical component only**. Both are correct for
a squat, bench, row or deadlift, where horizontal bar movement is error.

A correct clean or snatch has a deliberate S-curve: the bar travels back
toward the lifter off the floor, forward under the second pull, then back
again. Under the current model:

- A technically perfect lift reports **large** deviation.
- A lift with no curve at all, which is wrong, reports **clean**.
- Peak velocity **understates** true bar speed, because the horizontal
  component of the second pull does not count — at exactly the moment that
  matters most.

This is the same situation that gave `kb_swing` (an arc) and `horizontal_load`
(straight-line horizontal travel) their own tracking modes rather than folding
them into bar path. An Olympic lift is a third shape again, and needs the same
treatment.

## Deadlift and med ball should be straightforward

Deadlift is bar path / full, the same mode as the three already validated, and
is the friendliest case for the metrics — the intended path really is vertical.
One thing to watch: the bar starts at rest on the floor, and rep segmentation
works from vertical reversals, so a dead-stop reset between reps may segment
differently from a squat's top-start.

Med ball is the mode with the most machinery behind it and the only one where
the object tracker, the body tracker and the physics trajectory check all
cross-check each other. It is the best real test of the three-system design.

## The two trackers now share one referee

Forge points two independent trackers at the same lift: the body tracker finds
the athlete's joints, the object tracker finds the equipment. They had never
compared notes. The object tracker's three guards -- an implausible-jump check,
a physics trajectory fit, and a periodic re-classification -- are all questions
the object tracker asks about the object tracker, and a lock that has slid onto
a plate on the rack behind the lifter answers every one of them correctly about
the wrong object. It jumps nowhere, flies nowhere, and it *is* a plate.

**2026-09-20: the referee now runs on BOTH paths.** Until today `arbitrate()` had
no TypeScript caller -- overwatch lived only in the Swift port, and the web/MediaPipe
path judged its lock with a frame fraction. `client/src/lib/overwatch-tracking.ts`
(`WebOverwatch`) is the web caller, wired into `bar-tracker-dialog.tsx` with the same
order (body first, then the object, then any fresh detection) and the same asymmetry;
`overwatch-tracking.test.ts` scans the dialog for that order. The same day the Swift
side gained per-source yardstick history, a motion-correlation check (the lock has to
move with the hands), a size/edge filter on candidates before the pick, frozen-frame
detection, and a `held` flag on dead-reckoned positions; the three new counters
(`breaksMotionDisagreement`, `candidatesRejectedBySize`, `framesFrozen`) reach the
admin report. `implement-tracker-swift-parity.test.ts` now polices the seven
implement-tracker constants the same way the arbiter's five are policed.

`shared/tracker-arbiter.ts` is the rule that was missing, and it is deliberately
one rule applied in three places rather than three fixes:

1. **Every tracked frame, natively.** A box the body tracker says is nowhere
   near the athlete's hands drops the lock that frame. This is what actually
   fixes drift onto background equipment -- a rack plate fails on every frame,
   while a re-classification boundary comes round only twice a second.
2. **At re-classification.** Candidates are filtered by the same rule *before*
   the most confident one is chosen. The order matters more than the filter:
   choosing first and checking afterwards throws away a good second-place
   detection of the real implement whenever a better-lit duplicate exists
   elsewhere in the room, which for the `plate` class in a gym is most takes.
3. **Once per take, on the client.** `referenceObjectVerdict` decides whether a
   reference-object scale read is allowed to set the scale at all.

**The threshold is expressed in the athlete's own grip widths**, and that is the
whole trick. Grip width is a real-world length the body tracker measures on
every frame, needs no calibration, and shrinks and grows with camera distance
and zoom exactly as the scene does -- so `2.5 grip widths` means the same
physical thing at three feet or thirty, in portrait or landscape, at 1x or 2x. A
threshold in pixels or frame fractions does not, which is why earlier attempts at
this needed per-setup tuning and never got it. It is also a measurement the
object tracker cannot influence, which is what makes it a referee.

**An unanswerable frame PASSES.** A frame with no body reading is ordinary -- the
lifter steps out of shot, a pose read fails -- and absence of a body reading is
not evidence the object is wrong. The gate only fires on a positive finding: the
athlete was measurably right there, and the object was not near them. Inverting
this would reproduce the over-eagerness the whole thing exists to cure.

### Why this was worth doing now, specifically

The mechanism ran all the way to the rep count. A barbell lift tracks the PLATE
(`COREML_TRACKING_MODE_BY_EQUIPMENT` maps `Barbell` to `plate`). A plate further
from the camera measures fewer pixels across; scale is metres per pixel; fewer
pixels for the same 0.45m disc means a larger scale, means every distance in the
take inflated, means settling wobble clearing the rep-amplitude gate. That is the
same inflation that turned eleven bench reps into eighteen. The re-classification
pass, written to *recover* from drift, was itself capable of causing it every
thirty frames.

Two things that were already being measured and then ignored now decide
something: the reference object's aspect ratio (a plate is a disc; the read that
prompted this boxed at 3.12, which is a rack upright) and its median position
relative to the hands. Both had been written into the diagnostics blob purely so
a human could work out after the fact why the numbers had been wrong.

### The part that makes the next change cheap

Every unlock path in the object tracker used to be silent. A take where the lock
broke forty times and a take where it held all set produced byte-identical
diagnostics -- so the one subsystem whose every threshold is an admitted guess
was also the only one producing no evidence about whether the guesses were any
good. That, not the missing check, is why this has been audited three times.

`AvObjectLockTelemetry` now ships with the analysis result, through
`TrackingDiagnostics.objectLock`, onto the admin tracking report. Read two
numbers first: **re-classify corrections** above zero means the detector changed
its mind about which object it was following mid-clip, so any scale derived from
it was measured off more than one thing; **wrist-gate breaks** is the body
tracker catching the object tracker somewhere the athlete was not.

`PLATE_TO_GRIP_RATIO_LOW/HIGH` went from `0.25`-`2.5` to `0.45`-`2.0` at the
same time, derived rather than guessed (the ratio is depth-independent when both
objects are on the same bar, so the honest window is much narrower than a
factor of ten). Do not widen it back without telemetry to justify it -- widening
is what made the check decorative the first time.

### The referee has to referee both teams

The first version of this only judged the object against the body, and that is
a hierarchy rather than cohesion. It also introduced its own bug: making the
body the ruler means a jumped wrist landmark can break a perfectly good object
lock. Vision reports such a landmark with ordinary confidence, because it is
confidently *somewhere* -- just not on a wrist -- and one such frame moves the
hand anchor metres, at which point every object in view is "nowhere near the
athlete".

What catches it is the ruler's own length. The distance between an athlete's
wrists is a physical constant for a set -- they are holding a bar -- so its
apparent length can only change as fast as they rotate relative to the lens,
which is slow. A bar turned well off square reads about half its true width, and
that is the largest honest change available, so a span that doubles between two
sampled frames is a landmark that went somewhere a wrist cannot. **The object
tracker plays no part in detecting that, which is exactly what makes it a
trustworthy check on the body** -- neither half of the arbitration borrows the
other's sensor.

`arbitrate()` returns one of four outcomes -- `agree`, `object_suspect`,
`body_suspect`, `cannot_judge` -- and **the response is deliberately
asymmetric**. A suspect object loses its lock, because a better answer exists:
re-detect. A suspect body gets an abstention: the frame is skipped, the lock is
left exactly as it was, nothing is reported. There is no better body available,
and convicting the object on a measurement just declared untrustworthy is the
worst of both.

The body is checked **first**, before the object gate and before any fresh
detection. Both orderings matter. Judging the object first means a jumped
landmark has already thrown the lock away by the time the jump is noticed; and a
jumped wrist also drags `regionOfInterest` with it, so a detection seeded on
that frame searches the wrong part of the image and locks onto whatever is
there.

One implementation detail that is load-bearing: **only stable spans join the
history**. A rejected reading must never enter the window it was rejected
against, or a run of bad landmark frames teaches the check to accept them and
the guard dissolves precisely when it is needed most.

`framesBodySuspect` rides along in the lock telemetry and onto the report, so a
body-tracking problem cannot be read as an object-tracking one -- which, before
this, is exactly how it would have appeared.

### If you change the rule, change it in both places

The gate has to run natively to correct a lock mid-clip, and there is no Swift
test target in this repo, so the constants exist twice: `shared/tracker-arbiter.ts`
is the source of truth and `AvTrackerArbiter` in `AvBodyTrackingPlugin.swift` is
a port. `shared/tracker-arbiter.test.ts` reads the Swift source and fails if they
drift apart, and also asserts that the gate is still applied per frame, that
candidate filtering still happens before the most-confident pick, that the body
check still precedes both, and that a rejected span cannot reach the history. It is a text
scan and cannot prove the two behave identically -- only that they were handed
the same numbers, which is the half that actually rots.

## Four modes cannot have cross-tracker corroboration at all

Jump, sprint, mechanics and horizontal_load have **no implement in the scene**,
so the object tracker has nothing to look at and body tracking is the only
sensor. Internal corroboration is the ceiling for them, and it has been
reached: jump compares its two independent height estimates (flight time vs.
peak ankle travel, which existed separately and were never compared), and the
checkpoint-timed modes derive a real precision bound from the frame gap
straddling each crossing.

Do not file "add cross-tracker fusion" work against these four. There is no
second tracker to fuse with.

## Not built yet

**Bar-path overlay on video.** The trace is stored per set
(`workout_set_entries.bar_path_trace`) and is drawn today only as an abstract
scatter plot on the coach analytics page. Drawing it over the actual video has
never been built, though the skeleton-replay overlay it would sit alongside
has. The pieces exist and are not connected.

## Bench press vs. a bar-mounted sensor (field report, 2026-09-04)

One bench set (135lb x 9) tracked simultaneously by Forge and by an OVR bar sensor,
which is the reference we are calibrating toward. Forge's numbers against OVR's:

| Metric | OVR | Forge | Ratio |
| --- | --- | --- | --- |
| Range of motion | 15.3 in (38.9 cm) | 154 cm | 4.0x |
| Peak velocity | 1.04 m/s | 3.0 m/s | 2.9x |
| Mean velocity | 0.76 m/s | 1.31 m/s | 1.7x |
| Peak power | 629 W | 3973 W | 6.3x |
| Mean power | 456 W | 1735 W | 3.8x |
| Reps | 9 | 18 | 2.0x |

Every one of those traces back to **one** root cause, now fixed: height calibration
read the vertical drop from head to ankles and called it the athlete's standing
height. On a bench that segment is horizontal, so the vertical component is just
bench incline plus camera tilt, and dividing a real 1.8m into it inflated the scale
about 4x. The rep count doubled as a consequence rather than independently --
BASE_MIN_REP_AMPLITUDE_CM rejects reversals under 20cm as noise, and at 4x the
athlete's ordinary wobble clears that floor. The power ratios also carry a separate
2.2x from the set being logged as 135 **kg** when 135 **lb** was lifted; the unit
toggle was on KG. That is a data-entry trap, not a tracking bug, but it feeds power
directly (power = mass x g x velocity) and 2.9 x 2.2 = 6.3 accounts for peak power
exactly.

**Consequence of the fix: a supine set now calibrates to nothing and reports no
numbers at all**, per this pipeline's standing "no number is better than a wrong
one" rule. That is the correct outcome for the footage above, and it is worse for
the athlete than it sounds -- bench is simply not measurable from where it was
filmed, and was never measurable there.

Two separate things have to be true before bench can be compared to OVR:

1. **Scale.** Height calibration cannot work on a lying athlete from any angle,
   because it needs an upright body. A side view makes head-to-ankle lie flat in
   the image plane, so a supine calibration branch using the segment's FULL length
   (not just its vertical component) would work there. Not built -- it would be
   guesswork without a device to validate against, which is exactly what the
   Olympic-lift note above warns about. The already-built alternative is the CoreML
   plate detector (computeReferenceObjectScale), which needs a bumper plate in shot
   and no upright body at all.
2. **Axis.** Filming from behind the head puts the bar's travel on the estimated
   depth axis, the least reliable number the tracker produces (see the camera-angle
   note above). Even with perfect scale, ROM and velocity from that angle are not
   trustworthy. **Bench has to be filmed from the side** for these numbers to mean
   anything.

Do not tune constants against the table above until bench is re-shot from the side
with a plate in frame. Fitting a fudge factor to depth-axis data would bake the
camera angle into the model.

### Which angle each lift needs, and why it is not the same answer for all of them

The pipeline has ONE camera and no depth on the 2D Vision path
(visionJointsToWorldLandmarks fills z with 0). Two independent things have to survive
whatever angle is chosen:

**Scale** -- how many centimetres a pixel-unit is worth. Today this comes from the
athlete's own body, so the body has to be visible at its true length. A body pointing
away from the lens is foreshortened and its length is unknowable from that frame; no
amount of maths recovers it. There are now three ways a frame can resolve:

| Frame shows | Method | Works for |
| --- | --- | --- |
| Upright body, head over ankles | Vertical head-to-ankle drop | Squat, deadlift, clean, snatch, row, press, jump |
| Upright body, no head | Shoulder-to-ankle / 0.818 | Same, when the head leaves frame |
| Lying body ACROSS the frame at full length | Full head-to-ankle segment length | Bench, floor press, hip thrust |
| Body pointing at or away from the lens | Rejected | -- |

**Axis** -- whether the movement being measured lies in the image plane. Vertical bar
travel is in-plane from ANY azimuth around the lift as long as the camera is LEVEL with
the movement. Filming down at 45 degrees is what breaks it: that mixes real vertical
travel with depth, and depth is the least reliable number the tracker produces. The
failing bench set was shot from a raised corner, which is why its numbers were wrong in
two ways at once.

So, per lift:

- **Squat, deadlift, clean, snatch, Pendlay row, overhead press** -- the athlete is
  upright, so scale resolves from any azimuth. Film from the SIDE, camera level with the
  athlete's mid-torso. Side view also puts the bar's fore-aft drift in plane, which is
  the drift that matters for all of them. Filming from behind still calibrates, but bar
  path becomes a depth measurement and should not be trusted.
- **Bench press, floor press, hip thrust** -- the athlete is horizontal, so scale
  resolves ONLY from the side. Camera square to the side of the bench, level with the
  bar's travel. From the head or foot of the bench the body points down the lens and
  calibration correctly refuses.
- **Box jump** -- upright, and the measured axis is vertical. Any azimuth, camera level.

The one case that genuinely cannot be solved by choosing an angle is measuring BOTH
horizontal bar-drift axes at once. One camera sees one of them. Fore-aft is the one worth
keeping for every lift here, and side-on is where it lives.

### Getting there from any angle (not yet built)

Two routes, both real, neither dependent on the athlete's body being measurable:

1. **Scale off the equipment instead of the athlete.** computeReferenceObjectScale and
   CALIBRATION_REFERENCES already exist. A bumper plate is 450mm and shows as a full
   circle from the side; a bar is ~2.13m sleeve-to-sleeve and shows unforeshortened from
   the head or foot of a bench. So every angle has a known-size object in frame.

   **This is now wired** (it was not when the paragraph above was first written):
   av-bar-tracker-dialog sets coreMlTrackingMode to "plate" for every lift where
   `heightCalibrationUnreliable` is true, which is exactly the lying/seated/supported
   postures -- bench press included -- and plateScaleFromFrames turns the detection into
   a scale. The shipped MedBallDetector model really does carry the plate class (its
   label map is med_ball, plate, baseball, golf_ball, tennis_ball, kettlebell, dumbbell,
   barbell), and the same retrain that kept the plate class usable regressed barbell to
   ~0.02 and dumbbell to ~0.14 confidence, both under the gate.

   What is still open is not the wiring but the evidence: the plate class's supporting
   data is eleven instances from three photos, so a plate-derived bench scale has never
   been checked against a bar sensor. Do that before treating a bench number as settled.
2. **Use the real 3D pose.** VNDetectHumanBodyPose3DRequest (iOS 17+) returns joints in
   actual metres, and visionBody3DToWorldLandmarks already bridges it -- the TRACKING
   path prefers it per frame. Calibration does not: av-bar-tracker-dialog builds
   calibrationInput from visionJointsToWorldLandmarks alone, the depthless 2D bridge.
   On a frame with 3D pose there is nothing to calibrate, the landmarks are already
   metric, and foreshortening stops mattering at any angle. Closing that gap is a
   separate change and needs a device to validate.

### Capture is pinned to 1080p60 (2026-09-04)

`applyHighestFrameRate` previously chose the highest-resolution format that could
clear 60fps, which on a modern iPhone is 3840x2160. That was a fix for preview blur,
not for accuracy, and it cost a great deal for pixels nothing downstream reads:

| Consumer | Resolution it actually uses |
| --- | --- |
| Vision body pose | 1280x720 (`decodeMaxDim` in the reader's outputSettings) |
| Motion-diff implement tracker | 160px long edge (`implementWorkingMaxDim`) |
| CoreML implement detector | 640x640 (the model's own input) |

Because the analysis reader already decodes through `kCVPixelBufferWidth/HeightKey`
at 1280, a 4K source and a 1080p source both arrive at Vision as the same 1280x720
buffer. Tracking accuracy is not merely similar between the two, it is **identical**.

What 4K did cost, all field-reported on 3840x2160@60 clips: 48.2s to analyse a 34.3s
set; `AVAssetReader` dying partway with -11819 `mediaServicesWereReset`, which
restarts the phone's media server and takes the athlete's own music down with it, so
the "analysis stopped early" bug and the "Spotify cuts out at the save step" bug are
the same event; and "Out of offline storage" from the clip sizes.

The frame rate is now pinned to exactly 60 rather than the format's top speed. The
old code set both min and max frame duration to the range's `minFrameDuration` (its
FASTEST rate), so a 1080p format advertising 1-240fps would have been locked to
240fps -- the slow-motion range with binned readout and non-converging autofocus that
the surrounding comments exist to warn against.

Preview softness is the one thing given up. It is a preview-layer problem
(`resizeAspectFill` upscaling a 1080p buffer ~25-30% to a modern iPhone's portrait
pixel count) and wants a preview-layer fix, not a 4x larger recording.

### Bench press: height calibration is refused, and why (2026-09-04)

A simulated sweep over 48 realistic prop positions (camera 0.4-2.0m behind the toes,
0.15-0.90m high, 0-20 degrees of pitch), driving the REAL `calibrateFromFrames` /
`calibrationMethodBreakdown` / `implausibleRangeOfMotion`, against a true bench range
of motion of 39.4cm measured by a bar sensor:

| Outcome | Count | Published range of motion |
| --- | --- | --- |
| Refused | 23 | -- |
| **Published silently** | **25** | **6.1 - 75.4 cm (-85% to +91%)** |

`implausibleRangeOfMotion` fired on **none** of the 25. The athlete's reported 154 /
180.5 / 299cm were the visible tail of a much larger silent band. The flip between
refusing and publishing sits at a camera height of about **0.47m -- the height of the
bench itself**, so moving the phone from the floor onto an adjacent bench turns a loud
refusal into a confident 72cm.

So athlete-height calibration is now refused BY EXERCISE NAME for supine movements
(`isKnownSupineMovement`). Not by inspecting the landmarks: two shipped attempts to infer
posture geometrically were defeated by real footage and a third was defeated in
simulation before shipping. A bench press is performed lying down from every camera
angle, on every rep, for every athlete -- the name is the one signal no prop position
can fool.

`implausibleRangeOfMotion` also gained a FLOOR. It only ever had a ceiling, which catches
a scale read too large; the sweep shows under-reads are just as common, and a 6cm bench
press is exactly as impossible as a 299cm one.

#### What would actually measure a bench, and what it would cost

Shoulder breadth is the best in-plane reference: across the identical 48-position sweep
it gave 36.0-49.5cm, a **1.38x prop-to-prop spread against the height path's 12.4x**.
That ~9x stability gain is the real argument for it -- not accuracy, but that the same
lift stops giving three different answers.

Three findings shape how it must be built, and all three kill the obvious design:

1. **Do not fit `SHOULDER_BREADTH_FRACTION` against bar-sensor data.** The net error is
   the difference of two large opposing terms: geometry (J-path 5-20cm, camera pitch)
   biases LOW by 30%, while 0.245 against a modelled Vision shoulder span biases HIGH by
   21%. They partly cancel, which is why 0.245 looks accidentally right here. That
   cancellation is prop-dependent and fatigue-dependent (the J-path widens as the lifter
   tires), so fitting it bakes in a coincidence that is wrong in the other direction at
   the next camera position.
2. **A dispersion (CV or IQR) refusal gate is backwards.** Measured directly: full
   rep-phase coverage gives CV 5.7% and +6.5% error; lockout-frames-only gives CV 0.9%
   and -0.6%; chest-frames-only gives CV 1.0% and +14.7%. Narrow phase selection of a
   biased landmark is MORE self-consistent than broad sampling of an honest one, so such
   a gate preferentially refuses the good takes.
3. **It must not be a branch inside `impliedStandingHeightPixels`.** That would pollute
   the shared median. It needs its own function and its own sample pool, selected between
   rather than averaged, and gated on `isKnownSupineMovement`.

A regression scenario to respect: a back squat filmed from the corner of the rack with
the feet out of frame currently refuses correctly (fewer than 5 frames have both ankles).
An ungated shoulder branch would resolve on nearly every frame and publish a yaw-corrupted
number. The gate is what keeps that refusing.

**Free validation available with no calibration at all:** time-to-peak-velocity is
scale-invariant. A bar sensor reported 0.26s on footage that already exists. If the
tracker's own time-to-peak does not match that, no amount of scale work will fix the
numbers, and that is worth checking before building any of the above.

## Auditing the pipeline against the execution manual (2026-09-05)

The execution manual describes all 109 camera-trackable exercises one physical action at a time,
from the athlete tapping Start to the athlete tapping Stop. Reading it as a specification and
diffing it against what the code actually computes for each of the 413 seeded library exercises
turned up four defects. All four are now fixed. The per-exercise knowledge lives in
`client/src/lib/exercise-camera-profile.ts`, which is a plain data module with no imports.

### Seated lifts were silently over-scaled by about 30%

This is the one worth remembering. `isKnownSupineMovement` asked whether a lift is done lying
down, which is the right question for a bench press and the wrong shape of question in general.
`uprightEnough` is a DIRECTION test: it compares the head-to-ankle segment's vertical component
against that segment's own length. A seated athlete passes it comfortably, because their head
really is above their ankles. But their head-to-ankle span is roughly 0.77 of their standing
height (sitting height is ~0.52 of stature, and a bench adds ~0.25), so dividing real height by
that span produces a scale factor about 30% too large.

Every centimetre, metre-per-second and watt from a seated cable row, lat pulldown, leg press,
leg extension, machine press, preacher curl or seated calf raise carried that bias, with nothing
flagged. It is small enough to sail through `implausibleRangeOfMotion`, and that is exactly what
made it dangerous: a 4x error announces itself, a 1.3x error looks like a number.

The gate now asks about posture rather than about lying down. `standing` and `hanging` allow
height calibration; `seated`, `lying` and `supported` refuse it and withhold the numbers with a
reason specific to the posture.

Treating a strict dead hang as valid is an ASSUMPTION, not a measurement. The manual specifies
straight arms and a straight body for both pull-up and chin-up, which does span true standing
height, but an athlete who bends their knees breaks it the same way sitting does. Nobody has
checked this against real footage. A dip taken with the ankles crossed and an assisted pull-up
taken kneeling on the platform are both classified `supported` for that reason.

### The whole bench-press family was missing from the refusal list

A board press, pin press, Spoto press, Larsen press, JM press and Tate press are all performed
lying on a bench, and not one of them contains the word "bench". All six fell through the old
`/bench\s*press/` pattern and got a confident number. So did the incline dumbbell press,
chest-supported row, inverted row, reverse hyper, pullovers and the incline and decline flyes.

### The native tracker passed no starting direction at all

`summarizeTrackedSet` takes a `firstPhaseHint` that tells the rep segmenter which phase is the
concentric. The legacy dialog supplied one from the movementType taxonomy. The native AV path --
the one that actually runs on the phone, and the one being calibrated against bar-sensor ground
truth -- passed `undefined`, so every rep's concentric was decided by phase speed alone.

The taxonomy could not have covered it anyway. It has no answer for anything typed Push or
Press, which is every bench press and every overhead press, and it gets three exercises
backwards: a hang clean and a hang snatch both dip to the hang before they pull, and a step-up
drives up before it steps down. The manual answers all 91 bar-path lifts definitively, and that
table is now consulted first in both paths.

### Two mode-routing bugs, and one exercise deliberately left alone

`Med Ball Chest Pass` and `Med Ball Overhead Throw` are both seeded as category `plyometric`, and
the category test ran before the med-ball name test -- so two thrown-object exercises were routed
to jump tracking, which measures ankle displacement. The med-ball check now runs first. `Wall
Ball` and `Suitcase Carry` matched no pattern at all and fell through to bar-path tracking; both
now route correctly.

`Russian Twist` is left routed to bar-path on purpose, against the manual's own suggestion. The
manual notes it should be med ball but also admits the up-down tracker sees almost nothing there,
and med-ball mode's trajectory logic is gated to genuinely thrown, free-flying objects -- a
Russian twist holds the ball throughout. Neither mode measures it. It is classified `seated` for
posture, so it saves the video and withholds numbers rather than inventing them, which is the
honest outcome until a rotational tracker exists.

### ROM buckets

`expectedPatternFromName` was feeding two consumers at once: the ROM ceiling and the
pattern-mismatch trust penalty. The mismatch check only means anything across the four patterns
`guessMovementPattern` can return, so the ROM buckets now come from a separate function. That
split made two fixes possible. An Arnold press and a landmine press are overhead presses whose
names end in "Press", so they were getting the horizontal 0.5x ceiling instead of 0.7x -- tight
enough to reject a real rep. And 48 of the 91 bar-path lifts had no bucket at all and fell to a
1.3x default that catches almost nothing: a calf raise travels about 0.05 of standing height, so
a scale several times too large still landed inside the ceiling and reported as ordinary.

Six new buckets were added, all set generously on purpose. These are anthropometric bounds, not
calibrated thresholds. The job is catching a grossly wrong scale, not judging rep quality: a
false rejection throws away a real set's numbers, which costs more than letting a mildly odd
number through.

## What no longer needs a scale, and what is now measurable (2026-09-05)

Four changes, in the order they matter.

### Numbers that never needed a scale are no longer thrown away

A lift with no real-world scale used to save its video and withhold everything. That discarded
more than it had to. Rep count, how long each rep took, how much the bar slowed across the set,
how long it took to reach top speed, and how far it drifted as a share of its own travel are all
times or ratios, and metres cancel out of every one of them. Velocity loss in particular is the
number a velocity-based-training athlete actually trains against, it is a percentage, and it was
going in the bin alongside the metres it does not need. Bench and every seated lift now return
that half. Only the metres, the metres per second and the watts are withheld.

Reps are segmented relative to the take's own typical rep instead of against the 20cm floor,
which means nothing without a scale and does real damage with a wrong one: at a 4x-inflated scale
an athlete's settling wobble cleared it and 11 real bench reps became 18.

**The trace has to be normalised to a nominal size first**, and finding out why was the useful
part. The acceleration and velocity filters are stated in metres. Handed a trace in arbitrary
units they do not merely stop helping: one whose numbers happen to be large reads as a single
continuous physically-impossible event, so every frame is rejected and the peak collapses to the
ceiling. The same five reps segmented as four at one scale and eight at another until an
invariance test caught it. Normalising is safe precisely because everything reported is a
duration or a ratio, and multiplying every position by a constant changes neither.

There is deliberately no velocity field of any kind in the scale-free output. A number in trace
units per second would look like a speed, sort like a speed, and get compared against last week's
speed by an athlete with no way to know the units changed.

#### "The take's own typical rep" was being measured wrong, and a sticking point paid for it

The relative gate is 40% of a typical reversal, and the typical reversal was the MEDIAN of every
reversal an exploratory pass could find. That is only the size of a rep if reps are the majority
of what the pass returns, and they are nowhere near it. A ten-rep bench trace with a sticking
point came back as five separate amplitude populations -- pose noise, the dip itself, the
remainder of the press once the dip had split it, and two clusters of real reps -- and the reps
were the smallest of the five by count. The median landed a third of the way up a real rep, so
the gate came out below the dip, and the dip became a rep boundary.

That is the defect the OVR paired session found: ten presses reported as fifteen, per-rep peaks
spanning 0.24 to 1.96 m/s against the sensor's 0.91 to 1.10, while the set MEAN stayed within
3.5% because splitting a rep produces a fast half and a slow half that average out. The scale was
never the problem, and several builds were spent looking at it.

Two changes, and both are load-bearing:

**The median is taken over the large reversals only** -- strictest cut first (half the biggest
reversal in the take), dropping to a looser one only when the cut left too few values to take a
median of. A single cut does not work in both directions: too low and the fragments the dip
created stay in the population and drag the gate down onto themselves, too high and one wild pose
frame is the only thing that clears the bar.

**The calibrated path passes a real-world floor** of `MIN_REP_AMPLITUDE_FLOOR_CM`, and it is the
only thing that can tell a take of small reps from a take of no reps. A purely relative gate
cannot: with nothing but noise in the trace, the noise IS the large population, elects itself
typical, and 400 frames of wobble segment into 166 reps. The scale-free path still has no floor
and still cannot answer that question -- correctly, since pixel-space has no centimetres, but
anything consuming it needs to reject an empty take some other way.

A side effect worth knowing about: the better gate absorbs the lone-hand dropout bug outright up
to 30 degrees of camera tilt. `barPointFromSides` is still the actual fix and still the only
thing that holds at 45, but `lone-hand-trace.test.ts` had to narrow its reproduction to that
angle, and the comment there explains why that is the second time it has narrowed.

### The correct camera angle was being scored as a problem

`assessCameraAlignment` asks whether the athlete is squared up to the lens. That is the right
question for a front-view lift and the wrong one for a side-view lift, which is nearly all of
them. A correct side view puts one shoulder behind the other, so the shoulders stop being spread
across the frame, the check returned "unknown", and the take lost 10 trust points to the note
"Camera framing couldn't be confirmed". The one camera position almost every barbell lift
requires was scoring worse than a front view that cannot see bar drift at all.

Footage is now read for which way the athlete is actually facing and judged against the view the
lift needs. A genuine mismatch warns rather than refuses, because everything vertical is still
measured correctly from the wrong side; it is the forward-and-back drift that vanishes.

### Bar-path deviation and peak velocity are withheld on Olympic lifts

The bar deliberately loops back around the knees and in under the athlete. A technically correct
clean scores WORSE on straight-line deviation than a bad one hauled up in a straight line. Those
two numbers are inverted there, not imprecise, so they are withheld rather than shown with a
caveat. Range of motion, timing, velocity loss and rep count are unaffected.

### Thresholds can now be measured instead of argued about

Every threshold in this pipeline is a number somebody picked, because measuring one meant
re-running analysis over real captures and analysis only ever ran once, live, on a phone.

Sets already store their own bar-path trace, and that trace is the input to everything downstream
of tracking. `client/src/lib/capture-replay.ts` replays it, and `scripts/replay-captures.mjs`
runs a batch and diffs against a previous run, so a threshold change that fixes one set and
breaks four is visible instead of invisible. It needs no device, no camera, no video and no
database -- feed it a JSON array of stored set rows.

It is deliberately not a replay of the TRACKING stage. Turning frames into a trace needs the
implement trackers, the CoreML detector and Vision, none of which run outside the app, and
pretending otherwise builds a harness that tests a reimplementation.

**It has already found one thing.** Velocity loss is a ratio and survives losing the scale, but
the calibrated and scale-free paths segment reps differently -- an absolute centimetre floor
versus each reversal's size relative to the take's own typical rep. Same rep count, slightly
different rep boundaries, so the per-rep means the ratio is built from differ. On a synthetic
five-rep squat that is about 1.7 points on a figure near 10, roughly 16% relative. Worth knowing
before anyone compares a bench velocity-loss number against a squat one. The tolerance in the
test is not calibrated; it should be replaced with a measured bound once real captures have been
through the harness.

## A standing calibration pose is off the table

Do not propose one. Taking a standing reference at the start of a supine set would give real
centimetres and watts on bench with code that already exists, and it was considered and rejected
on 2026-09-05: the athlete taps start and gets to their lift. Nothing may be added to the capture
flow that asks them to pose, stand somewhere specific, or hold still for the camera first. The
scale reference has to come from the footage itself -- a plate, the bar, grip width -- or not at
all.

## Full camera-system audit (2026-09-05)

Roughly 13,000 lines across the native capture layer, the six tracker modes, the object
detector, the skill metrics, the trust scores and the video pipeline. Six confirmed defects
fixed. Several reported findings did NOT survive verification and are recorded at the bottom,
because a finding that looks right and is wrong costs more than one nobody raised.

### A transient server error was deleting the athlete's recordings

The worst of them. `flushPendingVideos` treated every `ApiError` as a permanent rejection and
called `clearPersistedVideo`, which deletes the file from disk and the manifest entry. Upload
rejects with `ApiError` for every non-2xx, so a 500, 502, 503, 429 or an expired session all
counted. Film five sets at a gym with no signal, reconnect on the drive home while the server is
cold-starting, and all five clips are erased with a message telling the athlete to re-record
footage that no longer exists.

The workout-log queue had the correct classification all along. The video path never got it. Both
now import one shared `isPermanentUploadRejection`, so they cannot drift apart again: only a 4xx
is permanent, and 401, 408 and 429 are excluded because all three succeed on a later attempt.

### The analysis loop had no autorelease pool

Not one `autoreleasepool` anywhere in the 2,700-line native plugin, and the per-frame loop runs
Vision pose estimation, optional hand pose, a CoreML detection and a camera-drift estimate.
Every autoreleased temporary from all four accumulated until the whole analysis finished --
thousands of frames' worth held at once on a minute of 1080p60.

That is the same memory pressure behind the "Cannot Complete Action" media-services reset that
cut the athlete's music mid-session. Dropping 4K to 1080p addressed one contributor; this was the
other, and it was still there. Wrapped after the sampling guards, since `break` and `continue`
cannot cross a closure boundary in Swift.

### Hip-shoulder separation could report 354 degrees as elite

The headline X-factor number for a swing. The hip and shoulder angle series are unwrapped
independently, each anchored to its own first frame, then differenced with `Math.abs` and no wrap
normalisation. An athlete whose hips read +176 and shoulders -178 has a true separation of four
degrees, near none at all, and was reported at 354 -- which clears every "not enough separation"
threshold and reads as world class. The number is the 95th percentile of that series, so a
wrapped frame is exactly the frame it selects.

### Kettlebell swings were counted twice

`segmentPhases` splits at every direction reversal, so one swing is two phases: the bell falling
back through the legs and the bell driving up. Bar tracking has always classified phases and
counted only the concentric ones; the kettlebell module pushed one rep per phase. A clean
ten-swing set logged about twenty.

### An unfinished drill was reported as a finished one

`detectSprintCrossings` returns a result whenever at least two checkpoints were crossed. A
5-10-5 whose two return legs never registered came back as a completed drill carrying a single
split. The arithmetic was self-consistent -- distance only summed the legs actually detected, so
the speed was right for the ground covered -- but nothing said it was a fraction of the drill.
It now reports how many checkpoints were crossed against how many the drill defines.

### The scale-free path was saving zeros

Found by re-reading the previous change rather than reported. The scale-free save inherited the
empty-metrics zeros for velocity, range of motion and drift, so a bench set showed 0 m/s and 0cm
rather than a blank. Zero is a different lie from absent: a chart plots it and a coach reads it.
Those fields are now explicitly null, which meant widening four types and teaching the
range-of-motion check that "no scale" means "no judgment" rather than "impossible".

### Reported but not confirmed

Worth recording so nobody re-investigates them from scratch:

- **A sprint drill terminating after its first leg.** The claim was that the dialog runs crossing
  detection per frame and finishes on the first non-null result. It does not: detection runs once,
  after recording stops, over the complete point array. The related real problem was the missing
  completeness check, fixed above.
- **Kettlebell speed clamped to the ceiling on garbage input.** Real, but not a kettlebell bug:
  bar tracking's own `robustPeakSpeed` does the same thing deliberately, and the two agree. It is
  a shared design decision worth revisiting on its own terms -- reporting the ceiling as though it
  were a measurement is still questionable -- not a defect in one module.

### THE BARBELL SHOULDER PRESS WAS MAPPED SEATED AND IS STANDING

Scott, 2026-10-06, reading the comparison: "Make barbell shoulder press standing, I am doing it
standing, a barbell seated shoulder press is something different."

That settles the push press row above and it is not cosmetic. `postureAllowsHeightCalibration`
is false for `seated`, so **every Barbell Shoulder Press ever filmed was denied its height
ruler** and scaled on the shoulder and 3D rulers alone -- which is exactly the candidate list
the 10-06 take carried when it read range of motion +15.6%. The library's own instructions said
"Seated, bar at collarbone ... removing leg drive isolates the shoulders more than a standing
Overhead Press", so the app was telling the athlete to sit down for a lift he does standing;
that text and the camera profile's "The seat, both plates" framing note are fixed in the same
change.

**Same class as the RDL hinge (2026-10-05), opposite direction.** There a ruler was wrongly
PRESENT and cost -7.0%; here one was wrongly ABSENT. Both were a static name-to-posture table
being wrong about a lift, and in both cases nothing in the pipeline could notice, because
posture has only ever been read off the exercise NAME.

What the corrected posture does to the number is NOT predictable from this export: the height
ruler was never computed on that take, so there is no candidate to add to the blend offline.
The next filmed shoulder press answers it.

### The frames now say what posture they saw -- `measurePostureFromFrames`

Two posture mislabels in two days, each costing a ruler, and neither visible in any export. So
the take now records what the BODY looked like beside what the exercise claimed:
`calibration.posture` (the profile's answer) and `calibration.measuredPosture`:

- `torsoFromVerticalDeg` -- median angle of the hip->shoulder vector from the image vertical.
  Near 0 standing or seated, approaching 90 on a hinge. This is what would have caught the RDL.
- `heightToShoulderRatio` -- median (ankle->shoulder vertical extent) / (shoulder span). This is
  what separates SEATED from STANDING, which the torso angle cannot, since both are upright.
  Compare against `MIN_HEIGHT_TO_SHOULDER_RATIO` (2.5). This is what would have caught the
  shoulder press.

**It measures and records, and nothing reads it back to choose a ruler.** One mislabelled take
is not evidence enough to let the frames outvote the library, and a posture that flipped
mid-pipeline would move every ruler under it at once. Both numbers are angles or ratios, so
neither needs a scale -- which is the point, since they have to be readable on a take whose
ruler is the thing in question. `measured-posture.test.ts` pins the three cases and the
no-override. The export carries the whole `trackingDiagnostics` column, so these arrive with
the build and need no Render deploy.

### The row's -18.6% is NOT a projection error, and that was worth ruling out

The obvious suspect, given a bent-over lift and a gravity-derived movement axis, is that the bar
travels diagonally and Forge reports only its vertical component. Measured off the trace, per
rep, the across-axis travel is 0.6 to 4.7cm on nine of the ten reps against 41-60cm along it, so
the full 2D path magnitude would raise the set's range of motion by **1.3%**, not 19%.

So the row is a genuine scale error, and on that take every ruler was low: `shoulder_width`
-13.0%, `body_3d` -36.3%, `depth` -45.2%. No voter was right, which is why the blend could not
save it. **No mechanism is proposed here on purpose** -- one paired take on this build, against
31.9 / 56.0 / 51.3 cm across one earlier session, is not enough to fit anything to. It is the
next thing to film deliberately.

### Still open, ranked

Not fixed here, in the order they are worth taking:

1. **Mixed coordinate systems between the 2D and 3D pose bridges.** The 2D bridge is image-space
   with a negated y and a scale factor applied; the 3D bridge is metres in a hip-relative frame
   with Vision's own y sign. The native plugin runs the 3D request on a stride of 3, so on iOS 17
   every third frame may be in a different origin from its neighbours. If that is real it would
   corrupt jump height, kettlebell speed and swing tempo. It needs verifying against a real
   device capture before anything is changed, because the fix is large and the failure is silent.
2. **Anisotropic pixels-per-metre in the implement tracker.** Shoulder span is measured with x and
   y scaled by different frame dimensions, then used to convert vertical offsets. If correct, bar
   range of motion is off by the frame aspect ratio whenever the object tracker contributes.
3. **The trust score can report 100 on a capture of someone standing still.** Nothing in it asks
   whether any rotation actually occurred.
4. **`armSlot` ignores depth**, so a genuine sidearm filmed from front or behind reads as 86
   degrees, "overhand", with no angle gate.
5. **The plate detector class is unreachable.** No call site can request it, though the training
   notes suggest it is one of the healthier classes in the shipped model -- healthier than the
   barbell and dumbbell classes the app does wire up.

## Three fixes from the audit's open list (2026-09-05)

### The two pose bridges really were in different coordinate spaces

I hedged on this in the notes above, saying it needed a device capture before anyone touched it.
That was half right and I should have gone and read it. Whether the spaces differ is settled by
reading; only how OFTEN the 3D path fires needs a device, and if the spaces differ the fix is
needed either way.

They differ, and the code says so itself. `visionJointsToWorldLandmarks` returns absolute
image-space pixels with the vertical axis negated. `visionBody3DToWorldLandmarks` returns metres
relative to the skeleton's root joint, the centre of the hip, per Apple's own convention -- the
native plugin's comment on `.position` states it outright. Every trace-building dialog picked
between them per frame with `body3D ?? 2D`, and the plugin runs the 3D request on a stride of 3.

A squat is close to the worst case: the bar rides the shoulders, which ride the hips, so in a
hip-anchored frame the wrist barely moves while its absolute height changes by half a metre. The
trace picked up a sawtooth at a third of the frame rate with an amplitude near the athlete's own
hip height. The implausible-velocity filter would then have discarded those frames and counted
each one as a tracking glitch.

The original comment at those call sites addressed the units and was right about them. The origin
is what was missed, and no sign correction fixes it. Six trace-building dialogs now use the
absolute 2D path consistently. Two single-frame posture captures still prefer 3D, correctly: a
hip-relative frame is fine for an angle or a ratio measured within one frame, and invalid only
for anything compared across frames. That rule now lives in the bridge's own comment.

Recovering the depth properly means re-basing the 3D landmarks onto the hip's absolute position
from the 2D bridge on the same frame. Worth doing, not done here: Vision's 3D vertical sign has
to be confirmed against a real capture first, and guessing it would replace a visible sawtooth
with a quiet inversion.

### Pixels per metre, and a correction to the audit

The reported finding was that `shoulderPixelsPerMeter` mixes axes and corrupts every vertical
distance the implement tracker contributes. That is wrong, and worth writing down so nobody
"fixes" working code. Normalized landmarks are normalized per axis, so multiplying x by width and
y by height recovers true pixels; the internal call site passes the real working dimensions and
is correct.

One caller was not. The web-detector seeding passed 1x1, asking for normalized-units-per-metre,
and its comment argued the scale works out the same either way. It does not: one x-unit spans the
frame's width and one y-unit its height. Shoulders are near-horizontal in every lift, so the
measured scale was effectively x-units-per-metre, and using it on the detection box's VERTICAL
offset understated that offset by the aspect ratio -- about 44% short on portrait video, on the
axis the bar actually travels. It now asks for true pixels per metre and converts both offsets in
true pixels.

### The plate detector is switched on for the lifts that have no scale

`plateScaleFromFrames` was fully built and had never once run, because nothing ever set the
tracking mode to "plate". The reference plate's measured diameter, the larger-axis rule for a
foreshortened plate, the averaging against a height-derived scale -- all of it was already there
waiting for a caller.

Any lift whose posture rules out height calibration now asks for the plate class. Those are
exactly the lifts with no scale at all, a barbell lift done lying down has loaded plates square
in frame, and the equipment classes cost nothing to give up: the shipped model regressed barbell
to about 0.02 and dumbbell to about 0.14 confidence, both far under the gate, while the plate
class came through that same retrain intact.

A plate box is a scale reference, not a second opinion on where the grip is, so it is deliberately
excluded from the position corroboration. That path rewards a detection near the fused point and
penalises a confident one further than half a metre away, and on a bench press the inner plate
legitimately sits about that far from the hands -- it would have docked confidence on every frame
for the plate being exactly where a plate belongs.

Held loosely, and instrumented to stay that way. The scale's source -- height, plate, or both
averaged -- is now recorded in the capture diagnostics, so the first numbers a plate produces are
attributable rather than blended anonymously into everything else. The plate class's supporting
data is eleven instances from three photos and the training script rebuilds from scratch each
time, so this needs measuring through the replay harness before a plate-derived scale is treated
as settled. It is a candidate for real bench numbers, not a promise of them.

## The squat's agreement with a bar sensor was two errors cancelling (2026-09-21)

Twenty captures exported from the admin report, eight of them back squats at 135 lb x 5,
filmed alongside an OVR bar sensor reading **75.7 cm ROM**. Set-level ROM averaged 75.4 cm.
That looks like a calibrated tracker. It is not, and the way it is wrong matters more than
the number.

**A terminal phantom rep -- the re-rack -- is being counted, and it is large.**

Six of the eight sets counted 6 or 7 reps on a set of 5. In every case the extra rep is the
LAST one, and it is the bar going back into the hooks:

| set | last rep ROM | last rep concentric | the set's real reps |
|---|---|---|---|
| seq10 | 122.6 cm | 7.23 s | ~1.3 s |
| seq11 | 134.2 cm | 2.50 s | ~1.2 s |
| seq15 | 141.2 cm | 6.30 s | ~1.0 s |
| seq12 | 77.8 cm | 5.00 s | ~1.1 s |
| seq16 | 56.8 cm | 3.93 s | ~1.0 s |
| seq4 | 87.3 cm | 1.90 s | ~0.8 s |

**The discriminator is concentric DURATION, not velocity.** An earlier attempt at this gate
used mean-velocity ratios and was reverted, correctly -- instrumented against the miscounting
sets, the edge phases came back at 0.99, 2.02, 1.21, 0.74 with no usable separation. Duration
separates cleanly: every artifact is 2.4x to 6.3x the set's median, and every real rep sits
within +-30% of it. A rule of "the last rep, when its concentric is >=2.5x the median of the
preceding reps OR its ROM is >=1.5x that median" fires on all six artifacts, on no real rep,
and lands five of the six sets on exactly the logged five.

**Then the ROM story inverts.** Drop the phantom and the remaining reps average **69.2 cm,
which is 8.6% UNDER the sensor** (sd 5.3, so the spread is real but not wild). The phantom's
enormous excursion had been dragging the set average UP onto the sensor's number. The tracker
under-reads real ROM by roughly 9% and the miscount was hiding it. Anyone comparing set
averages to a sensor and stopping there will conclude the squat is calibrated; it is the
per-rep numbers that show it is not.

Two sets in the same export are a different failure and should not be pooled with these:
- **seq5** reads 35-41 cm on every rep, about half of everything else -- a scale failure, the
  same class as the bench-press weakness above, not a segmentation one.
- **seq4** (the newest) counts 7, with a LEADING artifact too: rep 1 at 32.3 cm against a
  54 cm median. One instance is not a pattern, and no rule should be written from it yet.

**Bench is worse and has had no attention.** The same export has bench sets of 10 reps
segmenting to 1, 2, 2 and 4. The squat's +1 is a rounding error next to that.


## Bench press, 2026-09-22: segmentation and the shoulder-width ruler

One bench set (135lb x 10) filmed alongside an OVR bar sensor, plus the 19 other stored
captures replayed through `scripts/replay-captures.mjs`. Two separate defects, found because
the sensor gave a number to disagree with.

**Sensor:** 10 reps, mean 0.75 m/s, peak 1.08 m/s, ROM 14.7 in (37.2 cm).
**Forge, before:** 11 reps (device reported 9), ROM 18.9 in, mean 1.09 m/s, peak 1.86 m/s.

1. **A phase several times longer than the set's own reps was counted as a rep.** The un-rack
   and settle ran 6.4 s against a set median concentric of 1.03 s; every genuine rep sat
   between 0.83 s and 1.97 s. The long-duration test already existed but only ran on the FIRST
   and LAST concentric of a set, on the reasoning that a rack artifact can only sit at an edge.
   True of a rack artifact, false of the phenomenon. `isOverlongPhantom` now applies the same
   2.5x ratio mid-set. Across every calibration set no genuine rep exceeded ~1.3x its set's own
   median and the artifacts started at 2.4x, with nothing in between -- which is what makes a
   ratio test safe rather than a judgement call. Replay: bench 11 -> 10, two back squat sets
   6 -> 5, and the known residual phantom on set 11945 (recorded in `walkout-phantom-rep.test.ts`
   as a separate defect) went with it. No set moved the wrong way.

2. **Bench calibrated off SHOULDER WIDTH, and a supine athlete's shoulders point at the lens.**
   The take's only scale candidate was `shoulder_width` at 0.004981 m/unit; the same phone's
   squats, which calibrate off standing height, sat at 0.0035-0.0042. Dividing a real breadth
   by a foreshortened pixel span inflates metres-per-pixel and with it every distance and
   velocity in the take -- the 41% ROM error, and a velocity error LARGER than the ROM error
   because peak is additionally picked off single-frame jumps (see below). The existing guard
   leans on Vision's z, the least trustworthy axis it produces, and did not separate a supine
   torso at all. The torso's ORIENTATION needs no z: standing, shoulders-to-hips is near
   vertical in the image; lying down it is near horizontal. A torso nearer horizontal than
   vertical now refuses the frame.

**Still open, deliberately not guessed at:**

- **Peak velocity is picked off unsmoothed frame-to-frame jumps.** Even after the scale fix the
  peak error exceeds the ROM error (1.73x vs 1.29x on this set), and rep 1's curve carries a
  lone 3.00 m/s sample between neighbours of 2.36 and 2.61. That is a separate fix and needs
  its own evidence.
- **There is no bench ruler yet.** With shoulder width refused, a side-on bench has no scale
  source at all and takes the scale-free path. The plate candidate is the obvious ruler for it
  and is currently only produced on squats. Until then bench reports shape, not distance.
- **The Sept 8 bench sets had NO scale candidate** (`scaleSource: null`, fallback 0.00068 to
  0.0012 m/unit, ~4x too small) which is what produced the 7-9 cm ROMs and 19-second
  "concentrics" recorded earlier in this file. Same root area, not the same bug.
- **Box jump rep counts were untouched** by either fix and remain 4-9 against a logged 5.
  Different tracker (`jump-tracking.ts`), different work.

## Bench calibration, build 515: what the second set settled

Two bench sets of 10 at 135lb, same session, same camera position, both against an OVR bar
sensor. Set 1 was filmed on build 512, set 2 on 515.

**The segmentation fix works.** Set 2 found 10 reps against 10 logged. Set 1, replayed, went
11 -> 10. Nothing else moved.

**The shoulder-width ruler is not a ruler, and now there is proof rather than geometry.** The
same athlete's shoulders measured 88.0px on set 1 and 115.3px on set 2, minutes apart, with the
camera untouched: a 31% spread. The scales that came out were 0.004981 and 0.003799 m/unit,
against 0.0035-0.0042 for the same phone's squats. Set 2's ROM landed 10% over the sensor and
set 1's 41% over -- the closeness of set 2 is the ruler being wrong by less, not being right.

**The geometric refusal shipped in 515 and refused nothing.** It read the torso's orientation
out of `worldLandmarks`, which are body-centred, so a supine athlete's torso is "vertical" in
them exactly like a standing one's. Replaced with a refusal by POSTURE: `postureForExercise`
already says a bench press is filmed lying, it is known before a frame is read, and it cannot
be defeated by which landmark space the caller passes.

**The plate window is NOT too tight -- the bench plate read is junk.** This was the open
question the instrumentation was added for, and the number settles it: the detector boxed
582.8 x 567.4px at aspect 1.03, centred at (0.43, 0.46), against a grip span of 129.5px --
a ratio of 4.51 where a real plate on the same bar lands between 0.56 and 1.6. Taken as a
45cm plate it implies 0.00077 m/unit, five times smaller than any other source, which would
have put this set's ROM at about 8cm. `plateReadIsPlausibleAgainstGrip` rejected it correctly.
Do not widen that window; the work is in the detector.

**The per-rep numbers are noise even when the set mean is not.** Set 2's per-rep excursions ran
22.0, 31.3, 22.6, 50.1, 59.4, 56.1, 94.5, 29.2, 25.7cm against the sensor's 14.6-17.3in
(37-44cm) -- one rep at 94.5cm is more than double the next. The mean of 42.9cm sitting 10%
off the sensor's 39.0cm is two large errors cancelling, not a measurement. Peak velocity runs
0.33 to 2.93 m/s within one set where the sensor reads 0.92 to 1.12. **Any future scale work is
worthless until the trace itself is stable**: a correct metres-per-pixel applied to this trace
produces correctly-scaled noise.

That is the next piece of work, and it is a trace problem rather than a calibration one.

## Back squat against OVR, 2026-09-28: three separate errors, each with its own piece of code

Scott filmed a 135lb x 5 back squat beside an OVR bar sensor and exported the last twenty
captures (`/api/admin/tracking-report/captures/recent`). Sensor: 0.79 m/s mean, 1.22 m/s peak,
29.2in (74cm) range, five reps. Forge: 0.34 mean, 1.07 peak, 60cm, four reps. Those are THREE
errors, not one, and the export separates them. Recorded here so the next person knows which
file to open for which symptom.

**Mean velocity (0.34 vs 0.79) -- `trimPhaseToTravel` in `client/src/lib/bar-tracking.ts`.**
The concentric window used to start on speed: the first sample above a tenth of the phase's
peak. Every rep's stored curve shows the same shape at the bottom -- the bar wobbles up 1.7cm at
0.13-0.16 m/s, sinks back to 1cm, sits for half a second, then drives. The speed trim started
the clock on the wobble and counted the sit as lifting (1.4s of "concentric" for a 0.9s lift).
The window is now anchored on the peak and walks back to the last sample within 1cm of the
bottom, forward to the first within 1cm of the top. On rep 1 that lands on the same 0.9s the
sensor used. The centimetre was fitted to two sensor sets at once -- the squat above and the
bench fixture in `overlong-phantom-rep.test.ts` (sensor 0.75) -- and a share of range (1.8cm)
misses both. `concentric-window-matches-sensor.test.ts` walks that real rep through it.
Mean is now RANGE OVER THAT WINDOW, a sensor's definition, instead of the sample mean of
smoothed speeds; the two agree only when nothing in the window is slow.

**Peak (1.07 vs 1.22) and range (60 vs 74cm) -- the SCALE, `client/src/lib/pose-tracking.ts`.**
Both are 19% low, which is one number: the metres-per-pixel for this take. The scale came from
the height ruler (shoulder-to-ankle span against a fraction of the athlete's height) and was
correct on 2026-09-14 (73.6 vs 74.2cm, same athlete, same load) and 19% short today. The plate
was rejected correctly (it measured 494px against a 263px grip -- the detector locked onto
something 1.9 grips wide, not a plate). The shoulder-width ruler read 1.36x the height ruler;
on 09-14 it read 1.25-1.42x and the height ruler was right, so a blend is not the answer either.
What is different today is the camera geometry ("camera was angled" on every rep's trust note).
NOT FIXED. The candidate fix is a ruler at the bar's own height that assumes nothing about the
athlete: a plate the detector actually locks, or a measured shoulder width stored on the athlete
once. Do not "calibrate" this with a constant from one set.

**Rep count (4 vs 5) -- the edge filters in `summarizeTrackedSet`, same file.** The last
concentric of a set is tested for being a re-rack: too short, too slow, or too LONG (over 2.5x
the median moving duration). With the speed trim, a final rep followed by walking the bar into
the hooks could stay "moving" through the walk (a walk is faster than a tenth of a squat's
peak), read as one long phase and be dropped. The travel window ends when the bar reaches the
top, so the walk is outside it. Unverified on the export (the trace is not stored), so if the
next five-rep set still reports four, the rep-level `jumpEvents`-style log is the next thing to
add for lifts.

**Box jump (2 of 5) -- `summarizeJumpSet` in `client/src/lib/jump-tracking.ts`.** The state
machine has four ways to decline a candidate jump (dismount, a settle point floating above the
box, the recovery valve, a flight over 1.2s) and every one of them was a silent `continue`.
Every decision is now logged into `trackingDiagnostics.jumpEvents` with its time and the number
that decided it, on the no-rep path too. The next set answers this itself.

**The bench fixture was right by accident.** `overlong-phantom-rep.test.ts` pinned ten reps to
match the sensor. Rep by rep the ten were the un-rack (a 0.13s "concentric" at 2.1-4.0s, seven
seconds before the set) plus nine real reps, with the tenth real rep inside a 1.1s hole in the
trace at 18.4-19.5s where the tracker lost the bar. The travel window drops the un-rack; the
count is nine; the test now says so and why.

**What the diagnostics export now carries, and which code writes each field.**
- `recording.liveAttempted / liveFallbackReason / liveCoverage / liveDropRate` --
  `AvBodyTrackingPlugin.swift`, `liveAnalysisResult` and the file path's result. Why a take was
  analysed after the fact instead of during it. All twenty captures in the 09-28 export were
  "file"; none said why.
- `recording.analysisPath` -- which feeder produced the trace ("live" or "file").
- `jumpEvents[]` -- `jump-tracking.ts`, the state machine's decisions in take order.
- `repBreakdown[].concentricSeconds / meanVelocityMps` -- now the travel window and range over
  it (`bar-tracking.ts`, `trimPhaseToTravel` and the `phaseStats` block).
- The upload copy's presence is in the native diagnostic log ("upload copy: ... MB"), not the
  export: it is about the save, not the measurement.

### Same day, two additions queued for the next calibration build

Scott, after the OVR set: "For the barbell back squat let's track the bar too and the plates,
will only help boost accuracy on faulty body detectors", and "can the floor be detected? Would
that matter? Would it boost confidence?" Both held from shipping on his instruction: "queue them
so we can upload them with next camera calibration."

**The equipment votes on bar position -- `client/src/lib/equipment-bar-point.ts`, wired into
the per-frame loop of `av-bar-tracker-dialog.tsx`.** A barbell lift already asked the detector
for the plate (bar as the second class), but the boxes only ever set scale; the bar's position
came from the wrists and the motion-diff tracker alone, so a frame where the body tracker lost
a wrist produced no point. Now the bar box (preferred) or the plate box (fallback -- a plate on
the bar sits at bar height) fills exactly those frames, and only those. It earns the vote by
agreeing with the hands: the box-to-hands offset is learned on every frame that has both, and
the box may substitute only after `MIN_EQUIPMENT_AGREEMENT_FRAMES` of them whose spread
(median absolute deviation) is under `MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS` of the athlete's grip
width. A lock on a rack plate never agrees with the hands for long and never votes. The
substituted point goes through the same `isPlausibleVelocity` gate as a hand-built one. On the
09-28 squat the plate lock was on the wrong object (494px against a 263px grip), so this would
not have fired there; the diagnostics say when it does:
- `trace.barPointFromEquipment` / `barPointFromEquipmentRejected` -- frames filled, and offered
  but refused by the speed gate.
- `trace.equipmentVoteLabel`, `equipmentAgreementFrames`, `equipmentOffsetSpreadGrips` -- which
  class earned the vote, on how many frames, and how far the agreement wandered. The spread is
  the number to revise the 0.25-grip threshold from.
Both thresholds are admitted guesses. Blending the equipment into frames the hands answered
was considered and not done: it would change the number on every calibrated take to fix the
frames on a few.

**Camera tilt, not floor detection -- `startGravitySampling` in `AvBodyTrackingPlugin.swift`.**
Vision has no floor detector and a floor line carries no scale, so it could not have fixed the
19%. What the floor would have said -- how the phone was pointed -- the accelerometer says
directly. CoreMotion's gravity vector is sampled five times a second for the length of the
recording and the median lands in `recording.cameraPitchDeg` (positive when the lens tilts
down toward the floor), `cameraRollDeg` (sideways lean) and `cameraTiltSamples`. Nothing is
corrected yet. Every rep of the 09-28 squat said "camera was angled" and no number said how
much; the next set will, and if the height ruler's error tracks the pitch, the correction is
`cos(pitch)` on the vertical span and belongs in `pose-tracking.ts` beside the height ruler.

## Build 553 on the phone, 2026-09-28 afternoon: what the second session found

Scott filmed set 2 of the same 135lb x 5 squat and a box jump on build 553 (the concentric
window fix), beside OVR. Sensor set 2: 0.91 m/s mean (0.87 / 0.93 / 0.94 / 0.91 / 0.94), 1.42
peak, 29.3in range. Forge on screen: 0.74 avg, five reps found (the edge-filter fix worked).
The capture never reached the server (see the save chain below), so the comparison is from the
screen only. Everything here shipped together on the next `beta`, with the two items queued
above (the equipment vote, the camera tilt).

**Every save after the first was refused, and the day was then deleted from the queue --
`workout.tsx` (the save's catch block) and `offline-queue.ts` (`runFlush`).** The debug
console: 57:09 save ok; 57:16 save fails "Load failed" (a transport error -- the request had
landed, the response had not); every save from then on gets 409 "updated somewhere else",
because the page still claimed the revision from before the lost one. Each 409 was queued;
Scott signed in as admin; the flush replayed the athlete's day under the admin session, got
403, and DROPPED it with "open that day and re-enter it". Two camera sets exist on the phone's
screen only. Fixes: (1) a 409 after a lost response re-reads the day, and when the stored
revision is exactly one ahead, adopts it and re-sends -- the day moved because of us; anything
else still reloads. (2) A 403 in the flush never deletes an entry; it waits for the account
that owns it. The owner stamp is null on an entry queued before the session resolved, which is
how it flushed under the wrong account at all.

**"Finishing" took twenty seconds -- `liveAnalysisResult` and the file re-read.** The live
trace was attempted on both takes and thrown out: coverage 0.37 and 0.46, drop rate 2.5 and
2.2 (the camera hands Vision two and a half frames for every one it finishes). So the whole
clip was re-read after Stop, which is the wait. On the 30s squat the file read was 33.6s, of
which the 3D body pose was 5.6s and hand pose 8.5s. The 3D pass is now OFF for the bar and
jump trackers (`body3D: false` at Record and at Stop, both feeders, same measurement), which
takes a sixth off the file read and helps live coverage by about the same. NOT ENOUGH ON ITS
OWN: the live path still hands Vision full 1920x1080 buffers where the file path decodes at
1280, and that is the next thing to change (`captureOutput` -> a scaled pixel buffer before
`processFrame`). The coverage numbers above are the target to beat: 0.9 keeps the trace.

**"Couldn't get a clean read" on the box jump -- `summarizeJumpSet`, `bestEffortJump`.** Rule
#1, and it fired anyway: the state machine declined every candidate (now logged in
`jumpEvents`) and the dialog reported nothing. There is now no null return for a trace with
samples in it: the best-effort read is the highest the ankle rose above standing, with the
flight around that peak if the trace shows one, flagged `bestEffort` on the rep and the set and
said so in the toast. `likelyTrackingGlitch` is set so it never becomes a PR.

**The torso-stillness check was deleting the bottom of the squat -- `torsoWasAtRest`.** The
export said the squat's torso was "still" (spread 0.093 grips) and 94 frames were rejected as
jumped pose. A squat set is mostly standing, so the median frame IS standing and the MAD is
small; the frames furthest from it are the bottom of every rep. Two rules now, either
disqualifies: a run of `TORSO_EXCURSION_MIN_FRAMES` (15) consecutive anchors more than half a
grip from the median is a lift, not a glitch; and a movement type that squats, hinges, lunges,
jumps or carries never gets the check. `torsoLongestExcursionFrames` is in the trace
diagnostics. This is a candidate for some of the "19% low" range, on top of the scale.

**The plate lock was on something 1.9 grips wide -- `candidateBoxIsUsable`
(`maxPlateSizeInYardsticks`) and `referenceObjectVerdict` (`MAX_PLATE_SIZE_IN_YARDSTICKS`).**
A plate is a 45cm disc and every barbell grip is wider, so a "plate" wider than a grip and a
quarter is filtered BEFORE the pick natively and refused as a scale ruler on the client. Both
1.25, pinned by `tracker-arbiter.test.ts`.

**The jump's own gravity ruler now corrects the jump -- `applyGravityCorrection`.** The box
jump reported 50.8cm from the height ruler while its own flight-time check said the scale was
45% out (uncertainty 0.125). When the verdict is under `GRAVITY_CORRECTION_MAX_UNCERTAINTY`
(0.2) and more than 5% from 1.0, every scaled number on the set is divided by the ratio and the
heights rebuilt from flight time; `uncorrectedJumpHeightCm` stays on the rep and
`gravity.applied` in the diagnostics says it happened.

**Box-jump contact is a reset -- `groundContactIsBoxReset`.** 2.7s of "ground contact" was
the step-down. The set-level average and the RSI are withheld as not applicable on a box jump;
per-rep times stay on `repBreakdown`.

### Build 554 beside OVR, same afternoon: the range gap closed, the jump gate found

Squat set 3, OVR: 0.95 mean (0.95 / 0.99 / 0.99 / 0.94 / 0.91), 1.47 peak (1.53 / 1.58 / 1.49 /
1.43 / 1.32), 29.2in. Forge 554: 0.75 mean, 1.66 peak, 28.2in (71.7cm), five reps, the first
flagged "tracking briefly lost" (a 2.07s hole; rep 1 runs 1.07s to 7.47s and includes the
walk-out). Reps 2-5: means 0.83 / 0.81 / 0.87 / 0.81, peaks 1.66 / 1.65 / 1.66 / 1.63.

- **Range is within 3.4% now** (was 19% low). `torsoJumpRejections` 0, `torsoStillThisTake`
  false, `torsoLongestExcursionFrames` 92 -- the torso fix did it. BUT the scale was "both":
  the height ruler alone (0.00325) would have read 64.6cm (13% low) and the shoulder ruler
  alone (0.00397) 78.9cm (6% high); the average landed near the sensor. Two rulers 22% apart
  agreeing by averaging is not a calibrated scale. Camera pitch was 14.6 degrees down on both
  takes (`recording.cameraPitchDeg`, first time recorded); it does NOT explain the height
  ruler's shortfall by simple foreshortening, because the bar travels in the same plane as the
  athlete and the ratio cancels. Still open.
- **Peak is now 13% HIGH** (1.66 vs 1.47) with range 3% low, so it is not scale: it is the
  derivative. With the bottom of the rep no longer deleted the smoothed speed overshoots at the
  drive. Sensor peaks fall across the set (1.58 -> 1.32); Forge's are flat. Next: compare
  `robustPeakSpeed` and the 165ms smoothing against the sensor's rep-by-rep peaks
  (`bar-tracking.ts`).
- **Mean is 13% low on the clean reps** (0.83 vs 0.96): Forge's concentric window is 0.87-0.93s
  for 70cm where the sensor's implied window is about 0.76s. The 1cm travel margin
  (`TRAVEL_ONSET_MARGIN_M`) is wider than the sensor's; a share of a centimetre less is the next
  thing to fit, on this take plus the 09-28 morning one.
- **The plate size gate worked**: the lock at (0.82, 0.16) -- top-right, the rack -- measured
  1.28 grips and was refused as `too_large_for_a_plate`; scale never touched it.
- **"Finishing" of 31s is the file re-read**: analysis 39.4s for a 27.5s clip, live coverage
  0.34 (worse than the morning's 0.37). Hand pose was 11.3s of the 39.4. body3D was 0 (off).
  The jump's hand pose was 7.2 of 16.5s and a jump never reads a hand: hand pose is now
  opt-out per take like body3D, and the jump turns it off on both feeders. The bar tracker
  keeps it. The live path still hands Vision full-size buffers; scaling them is the next
  change for live coverage.
- **The jump gate that declined every landing -- `boxTopWorldY` in `av-jump-tracker-dialog.tsx`.**
  Set 2's `jumpEvents`: takeoff, then `floating_above_box` on every settle, recovery valve,
  again, `flight_too_long`, dismount. The box top the gate used was the TYPED height (24in)
  at the take's scale, 187px above the floor; the detector's box implied a 23-inch athlete,
  i.e. a rectangle three times the size. Nobody checked they agreed, and every real landing on
  the box sat well above the typed line. The gate and the clearance now get a box top only
  when the two reads agree within `BOX_TOP_AGREEMENT_FRACTION` (25%) of the box height; both
  reads and the verdict are in `calibration.boxTopFromHeightM / boxTopFromDetectorM /
  boxTopCorroborated`. The 3.5cm best-effort read that came back is Rule #1 working: a wrong
  number that carried the events that found this.
- `baseline_reanchored -127cm` at 3.07s on the jump is unexplained: the standing ankle height
  moved 1.27m at the take's scale. Watch for it on the next set.
- The debug console now survives a force close (`client/src/lib/debug-console.ts`,
  localStorage, 400 lines, marked "app relaunched").

### Build 555 beside OVR: the head-on squat, and the box as a ruler

Squat (Scott's set 1 on 555, OVR set 4): sensor 0.84 mean, 1.24 peak, 29.6in. Forge 0.27 mean,
0.71 peak, 9.1in (23cm), five reps. Camera pitch 5.3 degrees -- a different placement from the
earlier 14.6, and the on-screen note said "filmed head-on or from behind".

**The bar point was not on the bar -- `bar-on-back.ts`, wired into `av-bar-tracker-dialog.tsx`.**
The stored trace moves about 20cm per rep (per-second y ranges -38 to -17cm) where set 3's
moves 73. Every frame had a body and both wrists at 0.8 confidence, no torso rejections, no
velocity rejections: the tracker was confident and wrong. On a back squat filmed from the
front the wrists are BEHIND THE HEAD, Vision places them near the shoulders, and they barely
move. The plate was edge-on (941 candidates, 404 refused by size, 537 by confidence, no lock),
so the equipment vote had nothing to vote with. The shoulders never lost the bar, because the
bar sits on them. On lifts named as bar-on-back (back squat, high/low bar, box, pause, tempo
squat, good morning, split squat, lunge, step-up; never front, overhead, zercher, press,
thruster, SSB, goblet, landmine) the combined bar point is now the shoulder midpoint, in the
same world space, before the speed gate. The hands still supply grip width (overwatch's
yardstick), tilt and the half-span. `trace.barWitness` says which ran and
`barPointFromShoulders` how often. This is the body tracker doing its own job; the change is
which joint is asked.

**The box is a ruler -- `applyBoxRiseCorrection` in `jump-tracking.ts`.** Scott: "Be mindful, I
am jumping to a 24 inch box." Jump set 3's box reps rose 73-77cm onto a 61cm box: the take's
scale was 1.26x. Gravity cannot rule a box set (no flat rep), but the typed box height is a
distance the ankle MUST rise by on every box rep, and the median rise over the box reps
divided by it is the scale error. Applied when at least two reps rose past half the box and
the ratio is more than 5% from 1.0; `boxRise` in the diagnostics carries ratio, reps and
whether it applied. The four box reps corrected to 61cm; the two 4-6cm "reps" between them
are the step-downs read as tiny hops (the yellow 14.6in and 18.6in chips), and are the next
thing to name in the events.

**Takeoff velocity is on the rep -- `JumpRep.takeoffVelocityMps`, chips in `workout.tsx`.**
Scott: "I'm looking for velocity and velocity stops when I land." It was computed and thrown
away after becoming a height. Re-derived after any scale correction.

**The gate fix worked.** Set 3's events: takeoff / rep on every box rep, no `floating_above_box`
(the detector's box top read 1.54m above the floor against the typed 0.61; `boxTopCorroborated`
false, gate off). `flight_too_long` twice at 1.6-1.8s are the step-down-and-reset stretches.

**Saves: every one landed first time** (3.5-4.2s for 4-5MB, no 409). The "ran out of offline
storage" toast came from the page's UNMOUNT re-queue, which queued the whole 5MB day on
navigating to /login although every save had synced; it then replayed under the admin session
(403, kept now, not dropped). `dirtySinceSyncRef` in `workout.tsx`: the unmount queues only
when something changed since a save reached the server. The 5MB localStorage ceiling for a
genuinely offline tracked day is still real and the queue should move to the Filesystem store
the video queue uses; not done here.

**Live coverage with hand pose off: 0.68 on the jump** (was 0.46), still 0.33 on the squat with
hand pose on. Scaling the live buffers remains the next native change.

### Build 556, same evening: the replay harness could not reproduce the device

Trying to fit the squat's peak overshoot and window margin offline, the harness ran set 3's
own stored trace and got means of 1.07-1.16 and peaks of 1.9 where the device had reported
0.83 and 1.66. Two causes, both closed: stored trace points carried no confidence (the device
filters samples under `MIN_TRACKING_CONFIDENCE` in `robustPeakSpeed`; the harness read every
point at 1), and the harness measured along the vertical where the device measured along the
grip axis and applied the movement profile's position scale correction. `PathTracePoint.c`,
`calibration.movementAxis` and `calibration.positionScaleCorrection` now travel with every
capture and `capture-replay.ts` reads them. Traces from before this build stay unreplayable
for calibration purposes; the fit waits for the first export after it. No constant was moved.

Hand pose is off for the bar tracker too (see the comment at the Stop call): the jump with it
off finished in 4 seconds on 556, the squat with it on took 30.

### The squat fit, 2026-09-28 evening: what moved, what did not, and why

Three OVR-paired back squats now exist with per-rep sensor numbers (morning set 1; 555 set 3;
556 set 2 = OVR set 5, shoulders as witness). Scott: "The goal is to get to 0% difference and
90+% confidence." What the fit found, so nobody re-derives it:

**Scale -- `reconcileScaleEstimates`, the body-pair blend. MOVED.** Height alone read 6%, 13%
and 19% low on the three sets; shoulder breadth alone 6-17% high; the mean of the two within 5%
on all three. The old rule averaged them only inside an agreement tolerance, so on two of three
it kept height alone. Now: when height and shoulder breadth are the ONLY rulers, they are
averaged whatever their disagreement, reported as `blended`, never as corroborated. A plate, a
measured grip or a learned bone still wins the cluster. Both rulers are population guesses;
the way to 0% on range and mean is a real ruler (a tape-measured grip typed once), not a
better blend.

**Peak -- NOT MOVED, and the reason is the finding.** Eight clean reps: Forge reads 11% high with
8% scatter. Extra smoothing lowers the mean ratio without touching the scatter (k=9 samples,
half a second, to reach 1.0) and a plateau rule (mean of k consecutive samples) does the same
-- so the overshoot is not the derivative and no constant fits it. The ratios CLIMB within each
set: 1.01 / 1.04 / 1.06 / 1.24 and 1.06 / 1.11 / 1.16 / 1.25. The sensor's peaks fall about 15%
from rep 2 to rep 5 (fatigue at RPE 8); Forge's stay flat. The means show the same. Raw secant
speeds over the stored SHOULDER trace (set 5) peak 1.34 / 1.41 / 1.32 / 1.31 against the
sensor's 1.51 / 1.47 / 1.42 / 1.27: flat in the trace itself, so it is Vision's joint
positions, not our maths. Range per rep is flat on both sides, so it is not scale drift. Next
test: sensor on the bar, Forge from the side, and a rep-by-rep look at the clip; candidates are
bar tilt ("~9 degrees toward the right arm", so the sensor's end of the bar moves differently
from the middle), or the shoulder joint sliding on the bar as the athlete tires.

**Window -- right on the shoulder set.** Set 5 concentrics 0.80-0.83s against the sensor's
implied 0.74-0.86s; the earlier 13% mean shortfall on the hands sets was the window, on the
shoulders set it is scale. Not moved.

**90% confidence** is a dataset problem: every trust threshold is an admitted guess and needs
about twenty sensor-paired sets across angles to calibrate. A week of sessions, not a change.

## Bench at an angle, 2026-09-29: three reps out of ten, and it was never the scale

Build 560, 135lb x 10, OVR beside it, phone on a rack post about 45 degrees off the foot of
the bench. The device reported THREE reps, a 116cm range of motion, a 0.87 mean and a 1.95
peak, and raised the scale-suspect banner telling Scott to film square to the side. The
sensor read ten reps, 0.70 mean, 1.01 peak, 14.4in (36.6cm). The stored trace is
`client/src/lib/__fixtures__/bench-oblique-2026-09-29.json` and the sensor rows are
`OVR_BENCH_OBLIQUE_2026_09_29` in `tracker-ground-truth.ts`.

**What went wrong, by piece of code:**

- **`segmentPhasesRelative` picked the setup as the typical rep.** The wrists were tracked
  from the walk-in, so the take's largest reversals were lying down onto the bench (153cm),
  the un-rack (120, 112, 192cm) and the re-rack (67, 80cm). Four of those cleared the 0.5 cut
  of `LARGE_REVERSAL_FRACTIONS_OF_MAX`, which is at least `MIN_REVERSALS_FOR_RELATIVE_GATE`,
  so "typical" came out at 136cm and the gate at 54cm. Twenty-three real presses at 26 to
  49cm fell under it. The three "reps" reported were lying down, a merge of the whole set,
  and standing up. The 116cm range of motion was the athlete's torso, not the bar.
- **`implausibleRangeOfMotion` then blamed the scale, and the banner blamed the angle.** The
  scale was within 10% (below). A rep-splitting fault produced a number the plausibility
  check could only read as a scale fault, and the copy on it told the athlete where to stand.
  That copy is gone (Rule #1 in CLAUDE.md now says so); the outcome still lands in the
  diagnostics as `scale_suspect` for this report.

**What changed, both in `bar-tracking.ts`:**

- **The athlete's rep count chooses among the gates the trace proposes.** `summarizeTrackedSet`
  takes `expectedReps` (the set's prescribed reps from the dialog, `loggedReps` in the replay
  harness). `relativeGateCandidates` lists every cut on the ladder plus a 0.2 and a 0.15 cut,
  the WHOLE extraction runs at each, and the gate whose final rep count lands nearest the
  athlete's number wins, ties to the strictest. The count is compared after the phantom
  filters, because a gate's raw phase count is not its rep count once the walk-in is split
  off. The athlete's number cannot invent a rep; it picks between answers the trace already
  gave. On this take the 0.2 cut (gate 20.8cm) found the ten presses at 9.7 to 21.0s.
- **A run of reps standing apart from the set is a rack move** (`isolatedRackMoves`). At that
  gate three phases survived every shape test: lying down (50cm, fast), the un-rack (21cm) and
  the re-rack (52cm, fast). Not short, not slow, not twice the median, and only two of them at
  an edge. What they share is isolation: a phase the shape tests threw out sits between each
  of them and the set. The surviving concentrics are grouped into runs; the largest run is
  the set; a run a quarter of its size or smaller goes. Two equal runs (a grip adjustment
  mid-set) are both kept.

**Replayed after the change** (`bench-oblique-rack-moves.test.ts` pins it):

| | sensor | device, build 560 | replayed |
|---|---|---|---|
| reps | 10 | 3 | 10 |
| range of motion | 36.6cm | 116.3 | 32.9 (per rep 22 to 52) |
| mean velocity | 0.70 | 0.87 | 0.58 |
| peak velocity | 1.01 | 1.95 | 1.63 (per rep 0.15 to 1.63) |

**What is still wrong, and whose it is:**

- **The per-rep spread is the tracker's, not the ruler's.** Range of motion per rep ran 22 to
  52cm against the sensor's 34 to 42, and per-rep peaks ran 0.15 to 1.63 against 0.94 to 1.12.
  The set median (32.9cm, 0.58 m/s) is within 10 to 17% of the sensor, so the shoulder-width
  scale (`shoulderWidthScaleFromFrames`, 98.9px, 0.00443 m/px) is roughly right at this angle.
  The noise is in the bar point: 252 of 548 usable frames carried a lone hand
  (`barPointFromLoneHandCarried`) and the point flipped sides 92 times
  (`barPointSideFlipped`). No constant was moved on the strength of this take; a scale fit
  from a trace this noisy would fit the noise.
- **The plate detector saw nothing.** `framesWithCoreMlImplement` 0, best candidate confidence
  0.34 against the gate, on a take where two bumper plates are in plain view. That is the
  ruler this lift wants (the shoulder one carries a tenth of uncertainty by construction) and
  it never voted. Open.
- **The 16:9 frame.** `activeFormat` read "16:9 fallback" because the format choice ranked
  120fps above the 4:3 shape; fixed in the same change (shape before rate,
  `applyHighestFrameRate`), so the next take has a third more picture down each side.
- **The two 09-28 bench sets** (seq 8 and 9 in the same export) replay to ten reps each now,
  but set 2's ten include fragments under 11cm; that trace has a 1.1s hole and the same lone-
  hand problem. Not fitted.
- **Peak velocity on the squats** is unchanged from the 09-28 evening fit: 11% high with the
  within-set drift, still Vision's positions, still open.

**Next filmed session:** three sets of five, one triple, one single, all with the sensor, any
angle. The single and the triple are the cases the rep count cannot help with (two runs of
one look identical), so they test the shape filters on their own.

## Rulers the camera finds by itself, 2026-09-29 afternoon

Scott: "I'm not measuring anything the camera should know. Everything should be remote." And:
"The camera has a 3d scanner and should be able to measure real world accurately based off of
the data I've uploaded, and the known height of the athlete." Then, on the plate: "the plate is
in there but it's distorted, again camera system should register that. Plate doesn't magically
change size at a different angle."

**The 3D skeleton is a ruler now** (`client/src/lib/body-3d-ruler.ts`, source `body_3d`).
Vision's 3D body pose reports every joint in metres relative to the hip, and a bone's length in
that space is the same whichever way the athlete is turned. The ruler is that length over the
same bone's longest 2D projection in the tracker's units (`measureLimbSpansInUnits`, the same
measurement the learned limb model divides by, read once and shared). Two kinds of metre:
`heightEstimation == .measured` (a depth sensor) is taken as is; `.reference` means Vision
scaled the skeleton to a reference stature, which it reports in `bodyHeight`, and the client
corrects every 3D length by (athlete's height on file / reference height). The native plugin
emits `body3DHeightM` and `body3DHeightSource` on each 3D frame for this. No height on file:
the reference skeleton is still offered, at 12% stated uncertainty (Rule #1). A correction
outside 1.35x either way is refused as a correction, not as a ruler. Trust order in
`reconcileScaleEstimates`: plate, measured grip, **body_3d**, learned bone, height, shoulders.
It is one candidate among the others and decides nothing alone (Rule #3). Recorded in
`scaleCandidates` as `body_3d:<bone>:<measured|reference_corrected|reference_uncorrected>`
with the bone length in metres and the 3D frame count.

**The plate at an angle.** Two facts, one fix, one open item:
- `plateScaleFromFrames` already reads the LARGER box axis as the diameter, and an oblique
  plate is an ellipse squashed sideways only, so the height it reads is the true 450mm at any
  yaw. The shape gate (`MAX_PLATE_ASPECT_RATIO` 2.5) accepts a plate up to about 66 degrees
  off square. The distance gate is in grip widths, and the grip and the plate's offset lie
  along the same bar, so they foreshorten together and the ratio holds at any angle. None of
  the gates was what refused the bench's plates.
- What refused them was that the model was never shown them: 902 frames, about 300 searches,
  FOUR plate candidates in the whole take (`candidatesSeenOfClass`). The search region was
  drawn around the wrists (or the last box), and from the foot of the bench the plates sit
  outside it. `AvCoreMlImplementDetector` now drops the region on every other unlocked search
  (`fullFrameSearchEveryNSearches`, telemetry `fullFrameSearches`), so a plate anywhere in
  shot is offered to the model; every candidate still clears the same gates afterwards.
- OPEN: the plate model itself. Its training set is a handful of instances from three photos,
  face-on. A squashed plate at 45 degrees may simply not score for it. If the next angled take
  still shows single-digit candidates with the full-frame searches counted, the fix is training
  data cut from Scott's own takes, not another gate.

**Parked: the bar's own length as a ruler.** Men's and women's Olympic bars share the same
1.31m between collars, which would make a ruler that needs no typing. Two reasons it is not
built yet: the shipped detector's barbell class is the one that regressed (see the dialog's
COREML notes), and unlike a plate the bar has no angle-invariant axis -- its projected length
shrinks with yaw and nothing in one frame says by how much. The 3D skeleton answers that
question (it gives the bar's direction from the two wrists, in metres), so the bar ruler is the
step after this one, built on it.

**Next: the box measures itself.** With the 3D skeleton the ankle height at rest on the floor
and at rest on the box is a height difference in metres, no typing. Not in this change.

## The camera audit, 2026-09-29 evening: every other tracker held to Rule #1

Scott: "Audit the rest of the cameras to make sure they work the same way, remember nothing
should reject video. Rule number 1." A sweep of all fifteen tracker dialogs found the bench
banner's sentence in eleven spellings, each attached to an empty save. What changed, on the
branch (held while 564 is tested):

- **Every post-take message is neutral.** "make sure your feet leave the ground clearly in
  frame", "try again with your whole body in frame", "make sure both hands and the kettlebell
  stay in frame", "Numbers are withheld rather than guessed" and the rest are gone. The athlete
  is told what happened and that the clip is saved, never where to stand.
  `no-framing-advice-after-a-take.test.ts` scans every dialog's string literals for the
  phrases and fails on the next one.
- **The jump, kettlebell and med ball trackers get the same rulers as the bar.** Each had one
  (standing height) and saved an empty set when it failed. `body-scale-fallback.ts` hands
  every dialog the 3D skeleton and the shoulder breadth as candidates, reconciled with height
  through `reconcileScaleEstimates`; the empty path is reached only when no body was seen at
  all. `scaleSource`, `scaleCandidates` and `scaleCorroborated` are now written by those
  dialogs too, so the report can say which ruler a jump or a swing used.
- **The web bar dialog keeps a take that measured nothing.** `bar-tracker-dialog.tsx` used to
  toast and send the athlete back to setup with no save; it saves an empty set to review now,
  same as the native dialogs.
- **A short mechanics capture is kept.** Both mechanics dialogs sent the athlete back to the
  camera under six frames; they analyse what there is and say it was short.

Still open from the audit: the med ball dialog empties the whole set when only the best rep's
peak is null (keep the other reps); the mechanics dialog nulls speed and distance without a
scale where the fallback rulers now apply (wire `bodyScaleFallbacks` there next); the
kettlebell and swing dialogs have no scale-free fallback of the bar tracker's shape when even
the fallbacks fail. None of those three prescribes an angle any more.

## Build 564 beside OVR, 2026-09-29 evening: the 3D ruler's first take, the re-rack, the plate

Set 2, 135lb x 10, phone at the foot of the bench. Sensor: 10 reps, 0.70 mean, 1.01 peak,
14.1in (35.8cm). Device: 11 reps, 0.35 mean, 0.59 peak, 19.3cm. Export seq 1; fixture
`bench-rerack-2026-09-29.json`. Three findings, each with its code:

- **The 3D ruler scaled the set 1.8x too small, off one bone** (`body3DScaleFromFrames`).
  `scaleCandidates`: `body_3d:torso:reference_corrected` 0.00207 m/unit (torso 0.563m over a
  272-unit 2D span) against `shoulder_width` 0.00368 (119 units). The shoulder ruler was
  within 5% of the sensor this time; the 3D ruler outranked it and lost the cluster. The 2D
  torso span was the fault: 272 units on a supine athlete whose shoulders span 119 is a hip
  landmark that was not on the hip, and the longest-bone rule took exactly that bone. The
  ruler now takes the MEDIAN scale across every bone measured both ways and records each
  (`calibration.body3DRuler`), so the next take says which bone disagreed. The correction
  itself (reference stature to the athlete's height) is not implicated; the torso came out at
  0.56m, which is a real torso.
- **The eleventh rep was the re-rack** (`isEdgeRackArtifact`): 20.1 to 21.6s, 12.4cm, 1.9x
  slower than the median rep -- under the 2.5x duration ratio and above the 0.5 amplitude
  ratio, so both shape tests passed it. Scott: "doesn't the camera know a bench press will
  move a certain amount of inches per rep?" It does, in `MIN_ROM_FRACTION_OF_HEIGHT` (bench
  0.08 of stature, 15.2cm for him). An EDGE phase under that floor is a rack move now. The
  segmenter itself still does not gate on the floor (an arched bench can be short and a wrong
  scale shrinks every rep together), and a scale-free trace never sees it. Replays to ten.
- **The plate was found 495 times and refused every time by the size cap**
  (`maxPlateSizeInYardsticks`, `MAX_PLATE_SIZE_IN_YARDSTICKS`). The full-frame search from
  build 563 did its job: `candidatesSeenOfClass` 4 became 495, best confidence 0.48. Eighteen
  cleared the confidence floor and all eighteen died at `candidatesRejectedBySize`. From the
  foot of the bench the near plate is much closer to the lens than the hands and reads far
  larger than the grip: perspective, not a rack. The cap moves from 1.25 grips to 2.0, the
  upper edge of the client's own plate-to-grip window, so the two gates agree; the distance
  gate still refuses the rack across the room. Both sides, pin test holds them equal.

**The frame.** 564 ran 1920x1440 at 60fps, 4:3, fov 72.0 of 74.6. Scott: "keeping the fps
higher is better ... Isn't the camera more accurate at 120fps? We should go back." Rate ranks
first again in `applyHighestFrameRate`: clean 4:3 at 120, then a BINNED 4:3 at 120 (a softer
readout is thinning, not cutting; `isAcceptableHighRate` used to refuse it outright), then the
16:9 crop at 120, then 4:3 at 60. Which of those this phone lands on is in the next console
line; "BINNED" is printed when it is that one.

**Not yet explained:** even with the scale corrected, per-rep peaks on this take ran 0.09 to
0.59 at a scale where the sensor's 1.01 would read about 0.55 -- so several reps' peaks are
still a third of the others'. Per-rep peak is the noisiest number the pipeline produces on a
lone-hand trace (`barPointFromLoneHandCarried` 121 of 556 here); the next take with the plate
locked is the one that separates ruler error from tracker error.

## Build 566 beside OVR, 2026-09-29 night: the 3D ruler wrong the same way twice, and the settle after the un-rack

Set 3, bench, 135lb x 10, phone at the foot of the bench, 1920x1080 @ 120fps (this lens has
no 4:3 format at 120, clean or binned; the log says so). Device: 12 reps, 0.48 mean, 19.3cm.
Sensor: 10 reps, 0.70 mean, 36.3cm (14.3in). Export `forge-captures-recent.json`, capture 1;
fixture `bench-settle-2026-09-29.json`.

**The scale, `body-3d-ruler.ts`.** Chosen source `body_3d` at 0.00246 m/unit (the shin,
reference-corrected); the shoulder ruler said 0.00413 and was called the outlier at 1.68x. The
sensor's ROM puts the truth near 0.0046. Replayed at the shoulder ruler's scale the set reads
32.4cm and 0.66 mean against 36.3 and 0.70 -- within a tenth, and the same story on sets 1 and
2 (shoulder within 10% on all three benches). So the 3D ruler was 1.9x small on set 3 after
being 1.8x small on set 2, and the fix on set 2 (median across bones) did not touch it, because
on set 3 EVERY bone read the same way: upper arm 176 units, forearm 159, femur 188, shin 209,
torso 273, shoulders 134, against a grip of 173 units. At the sensor's scale that is an 0.8m
upper arm and a 1m shin. The 95th-percentile "longest projection" is not the bone's square-on
view on this take -- with 82 body-suspect frames in 914 it is one of the jumped ones -- and the
legs are nearer the lens than the bar from the foot of a bench besides. The method is wrong,
not a bone.

- The plugin now emits every 3D joint in the CAMERA's frame as well (`cx`, `cy`, `cz`: the
  observation's `cameraOriginMatrix` inverted), beside the scene coordinates. A bone's visible
  length is then known per frame -- hypot of the camera-space x and y -- and divided by the same
  bone's 2D span on the same frame gives a scale sample with no maximum and no percentile to be
  captured by a bad frame. Median over (frame, bone, side), then across bones. A bone pointing
  at the lens (in-plane part under `MIN_IN_PLANE_FRACTION`) is skipped for that frame.
  `calibration.body3DRuler.method` says `in_plane` when this ran.
- Frames with no camera-space joints fall back to the longest-projection method, flagged
  `longest_projection`, at the widest uncertainty and DEMOTED below the shoulder ruler in
  `reconcileScaleEstimates` (`ScaleEstimate.demoted`). Still computed, still recorded, still
  joins an agreeing cluster; it no longer anchors one.
- `rejectImplausibleScales` gets the grip as a second yardstick (`gripWidthPx`, measured on 818
  frames here) because the body-height check had nothing to read: a lying athlete resolved a
  body length on 0 of 914 frames, so the check that saved the squats was silent on exactly the
  take that needed it. A candidate implying a grip under 0.2m or over 1.4m goes, with the grip
  it implied in `scalesRejectedAsImplausible`. Deliberately loose: set 3's bad candidate implies
  a 0.42m grip and survives it; the demotion is what handles that one.
- `body3DRuler.medianWristDepthM` is recorded (camera-space z of the wrists). With the lens's
  field of view (74.6 degrees, in `captureDeviceInfo.activeFormat`) that is a third ruler --
  metres per unit at the bar's own depth = depth x 2 tan(fov/2) / frame width -- and the next
  comparison can say whether it is any good before it becomes a candidate.
- The plate candidate (0.00141, "height" 319px) was rightly refused: a 45cm plate at 319px is a
  1.5m athlete. The box was the rack upright or the bench end, not the plate; the detector's
  training data (three photos) is still the open item.

**The count, `bar-tracking.ts`, the count-trim rule.** Twelve at every candidate gate: the ten
presses (12.1s to 23.0s, one a second) and before them 7.5-9.9s and 9.9-12.1s, the bar settling
over the chest after the un-rack. Concentrics of 14 and 17cm against a median of 19, 0.77s and
0.23s against 0.47, peaks at 0.6x the median: not short, not slow, not overlong, and contiguous
with the set so `isolatedRackMoves` cannot see them. Their descents are the tell (15cm in 1.5s,
12cm in 1.2s, a quarter of the set's descent speed), and a rule on that was written and
withdrawn in the same hour: set 11945 in `walkout-captures.json` is a real back squat whose
first descent is 59cm over 3.4s after a pause at the top, and it reads identically on the
clock. So the athlete's count decides how many, and the set's own medians decide which: when
every gate lands above `expectedReps`, the edge rep that sits furthest from the set's medians
(whole window, amplitude, descent speed, as summed log ratios) goes, one at a time, until the
count is the athlete's. Set 3's settles score 2.3 and 2.1, its real last rep 0.35, a real first
squat rep after a pause about 1.3. Bounded: never below the athlete's count, never more than two
from either end, never a rep scoring under 1.0. Replayed: 10 reps, 12.1s to 23.0s.

**Per rep at the shoulder ruler's scale**, reps 2-10 device vs sensor mean: 0.87/0.79,
0.79/0.74, 0.79/0.73, 0.47/0.68, 0.84/0.70, 0.55/0.71, 0.72/0.67, 0.86/0.71, 0.77/0.56 --
average 0.74 against 0.70, individual reps up to a third off either way. That spread is the
lone-hand bar point (92 carried, 16 side flips) and is the next thing after the scale.

**Still open from this take:** the lens has no 4:3 120fps format, so 16:9 at 120 is what a
rate-first chain gets on this phone; the per-rep spread above; the plate model.

### Queued after 569: the lone-hand carry and what the plate needs

**The lone-hand carry, `barPointFromSides` / `carryHalfSpan`.** Set 3's per-rep means ran up
to a third off the sensor either way with the set average within a twentieth, and 92 of its 914
bar points were a lone hand carried to the middle by the SET's median half-span, in short runs
mid-rep. The bar was tilted 26 degrees toward one arm, so half a grip's along-axis component is
17cm true; whenever the tilt at that moment differed from the set's typical tilt, the trace
stepped by the difference at the transition in and out, and a step is velocity as far as the
segmenter can tell. `carryHalfSpan` carries by the median of the measurements within the last
`RECENT_HALF_SPAN_FRAMES` (12) when at least `MIN_RECENT_HALF_SPANS` (3) exist -- a bar does
not change its tilt in a tenth of a second -- and by the set's median otherwise, which keeps
the stale-last-reading fix intact. Unverified against the sensor until the next take; what
makes it verifiable is the other half: every stored trace point now carries `s`, which witness
built it (`BarPointSource`: both hands, carried, carried-and-flipped, bare hand, equipment,
shoulders, interpolated), and `replayCapture` reports `repSources` per rep -- the inferred
fraction and the side flips -- so the per-rep spread can finally be read beside the number
that is suspected of causing it. The `s` tag is declared in `barPathPointSchema`.

**The plate detector.** Set 3's telemetry: 178 full-frame searches, 32 plate-class candidates
seen in the whole take, 28 under the 0.4 floor, best 0.48, one low-confidence accept (the rack
upright, 134x319px, rightly refused by the implied-height check). The low-confidence fallback
with the body as referee already exists in the plugin (`lowConfidenceAccepts`); lowering a
floor cannot help a model that fires on 32 of some 900 frames with the plate face-on in shot.
The model's plate class is eleven instances from three photos. What it needs is labelled
frames of Scott's own plates from his own gym, at the angles he films from, and a Create ML
retrain; nothing in this repo can do that without the photos. Not built.

### Build 569: the set that was counted right and never saved

Set 4, bench, the first take this pipeline ever counted correctly (10 of 10, device 0.71 mean
against the sensor's 0.77). The save answered `400 String must contain at most 40
character(s)`: `scaleCandidates[].source` was capped at 40 in `trackingDiagnosticsSchema` and
the 3D ruler's label had just grown to `body_3d:<bone>:<heightSource>:<method>` (up to 62). The
client classified the 400 as permanent and did not queue it. The set is not in the export.

- `shared/schema.ts`: the three `source` caps are 120. `shared/diagnostics-labels-fit-the-schema
  .test.ts` parses the longest label every ruler can produce through the real schema.
- `workout.tsx`: a 400 is queued like a 409. `offline-queue.ts`: a 400 on replay HOLDS the entry
  (`heldSince`, `lastHeldAttemptAt`) -- retried every ten minutes on the first day, hourly for
  a week, daily after that, and NEVER dropped (Scott: "It shouldn't be on the athlete to
  remember that for our server error"); after a week the athlete is told once that it is
  still trying, not asked to re-enter. `a-400-does-not-delete-a-set.test.ts`. The rule: our own validator refusing
  our own client's payload is a bug in the validator until proven otherwise, and the payload is
  the only copy of the set.

## Build 571 beside OVR, set 5: the rulers agreed, the count did not

Set 5, bench, 135lb x 10, phone at the foot of the bench, 1920x1080 @ 120fps. Device: 8 reps,
1.11 mean, 37.9cm. Sensor: 10, 0.77, 36.1cm (14.2in). Fixture `bench-dropout-2026-09-29.json`.

**The scale is right, and two rulers said so.** `body_3d:forearm:reference_corrected:in_plane`
at 0.00342 and `shoulder_width` at 0.00424 clustered (`scaleSource: both`, corroborated) --
the first take on which the in-plane method ran, and the first on which any two rulers agreed
on a bench. ROM 37.9 against 36.1 is 5%. `medianWristDepthM` 2.80m is recorded for the depth
ruler. The plate class fired 13 times in 122 full-frame searches; still the model.

**The count was the trace.** 270 of 629 bar points were a lone hand carried (43%), 79 side
flips, and a frozen carried stretch at 19.7-21.0s. Three things followed, each fixed in
`bar-tracking.ts`:

- The un-rack was a 70cm wrist jump in 0.23s -- 3 m/s -- and passed every ratio test. A phase
  whose travel over its moving time exceeds `MAX_PLAUSIBLE_LIFT_VELOCITY_MPS` is a phantom
  (`isImplausiblyFast`). A phase, never a take; never on a scale-free trace.
- Three pairs of real presses had a dip of 24-27cm between them, under the 28cm gate the count
  had chosen, so each pair was one 1.4-2.2s "concentric" and the overlong test deleted it.
  `splitMergedPhases`: a phase over 1.5x the median span with a reversal of at least half the
  median amplitude inside it is three phases (up, the dip, up). The finer gate had split them
  correctly and over-counted elsewhere, which is why a finer gate everywhere is not the fix.
- Three "reps" of lying down and settling (1.1-4.5s) stood apart from the set behind the
  un-rack phantom, and at 3 of 11 sat just over the quarter the isolation rule allows. With the
  total across runs above the athlete's count, a run standing apart from the largest goes
  first, smallest first (`isolatedRackMoves`, count-informed). At or under the count nothing
  changes: two runs of five on a ten are still a grip adjustment.

Replayed: 11 reps at 8.7-19.3s, 0.73 mean against 0.77, 31.3cm against 36.1. The eleventh is
one press split by jitter (21.9 and 23.1cm reps against a 30cm median), and two real presses
after 19.3s are gone with the frozen carried point. Both are the lone-hand carry; build 571's
witness tags (`repSources` in the harness) are what say so per rep from here on.

**From a tenth to a twentieth.** On this take the set mean is 5% off once the count is right;
the ROM is 13% off because the jitter-split reps are short. What is left is the trace, not the
maths: the carried lone hand is the whole residual, and the equipment (the bar or plate box)
is the witness that should carry those frames -- `barPointFromEquipment` was 1 of 629 here
because the plate lock held 135 frames. That is the plate model again.

## Build 572 beside OVR, set 6: within 5% for the wrong reason, and what 3% takes

Set 6 (logged as set 1 of a fresh day), bench, 135lb x 10, wrists 3.18m from the lens. Device:
10 reps, 0.81 mean, 26cm. Sensor: 10, 0.84, 35cm (13.8in). Ground truth
`OVR_BENCH_SET6_2026_09_29`. The count is right (the set 5 rules held: 564 of 646 bar points
from both hands this time, 6 flips). The mean is 4% off and it is a cancellation:

- **The scale is 26% low.** `body_3d:femur:in_plane` at 0.00303 won alone; the shoulder ruler
  at 0.00408 was called the outlier (1.34x) and would have given 35cm exactly. Set 5 was the
  other way round (in-plane 6% low, shoulders 16% high, their average 5% high). Neither body
  ruler is a 5% instrument: one is Vision's canonical skeleton scaled to a stated height, the
  other a population fraction of it, and each wanders by 10-25% per take.
- **The concentric window is 24% short.** Device 0.32s over the set (0.27-0.43 per rep); the
  sensor's ROM over its mean is 0.42s. ROM low and time short in the same ratio gave a mean
  within 4%. Set 5's window was right (0.49s against 0.47); set 3's 10% short. Fittable, now
  that three sensor-paired sets carry per-rep numbers, and not yet fitted.
- **The depth ruler read 8% low on BOTH sets 5 and 6**, at 2.80m and 3.18m: wrist depth from
  the camera-space 3D joints x 2 tan(fov/2) / the frame's long axis in units
  (`depthRulerScale`, `body3DRuler.depthRulerScale`, with `frameWidth`/`frameHeight` recorded so
  the harness can recompute it). A constant bias at two distances is the shape of a ruler that
  can be zeroed; the in-plane and shoulder rulers' errors are not constant. Recorded, not yet a
  candidate: the next sensor-paired take says whether 8% holds.

**From 5% to 3%, then 1%, in order:** a ruler that is not a body proportion (the depth ruler if
its bias holds, the plate when the model can find one); the concentric window fitted to the
sensor's per-rep windows; the equipment box carrying the frames the hands miss; and last, a
per-athlete zero from a sensor-paired session, the way any instrument is zeroed.

## Build 573 beside OVR, set 7: the count held, the rulers agreed, and the window is the residual

Set 7, bench, 135lb x 10, wrists 2.67m from the lens, bar tilted 29 degrees in frame. Device:
10 reps, 0.93 mean, 38.3cm, `scaleSource: both` at 0.003815. Sensor: 10, 0.77 mean, 36.6cm
(14.4in). Ground truth `OVR_BENCH_SET7_2026_09_29`; fixture `bench-set7-2026-09-29.json`,
pinned by `bench-set7-count.test.ts` (ten reps, the un-rack settle folded into rep 1's window).

- **The count is right for the third set running.** The set 5 rules (`isImplausiblyFast`,
  `splitMergedPhases`, count-informed isolation) have now held on sets 5, 6 and 7.
- **The scale is 4.5% high, and both body rulers said the same thing.** In-plane 0.0038,
  shoulders 0.00383, sensor-implied 0.00365. Their average (`both`) is what shipped. After
  set 5 (in-plane 6% low, shoulders 16% high) and set 6 (26% low, 0.5% low) this is the first
  take where the two agreed, and they agreed on a number 4.5% off, which is the shape of a
  shared bias rather than two wanderers cancelling.
- **The depth ruler read 13% low** (0.003176 against 0.00365), after 8% and 8% on sets 5 and
  6. Not the constant it looked like at two distances. Three readings, 0.92 / 0.92 / 0.87:
  `DEPTH_RULER_BIAS` is their mean, 0.9, and `depth-ruler.test.ts` pins the mean to the
  constant so the next sensor-paired set moves it in one place. With the three rulers blended
  (`BODY_RULERS`) set 7 replays to within 5% of the sensor; sets 5 and 6 within 3%.
- **The velocity residual is the concentric window, not the scale.** With the scale 4.5%
  high, mean velocity is 21% high (0.93 against 0.77): the device's windows ran 0.33-0.47s
  against the sensor's 0.475 (range over mean). The trace is the reason: 230 of 720 points
  carried by one hand (`PathTracePoint.s`) and 80 side flips, so the arrival at the top
  flickers and the window closes early. A cleaner trace (the plate model, once Scott's photos
  train it; the equipment box carrying the frames the hands miss) is the fix; a rule fitted
  to the jitter is not, and two such rules were tried and discarded this build (a rise-time
  window broke every fixture; an end-mirror in `trimPhaseToTravel` moved nothing).
- **The head-on toast is gone from the athlete's screen.** `cameraViewMismatch`'s note
  ("Filmed head-on or from behind ...") was still toasted after a take. It is
  `trackingDiagnostics.cameraView` now, with the facing and the expected view beside it;
  `no-framing-advice-after-a-take.test.ts` refuses the toast. Rule #1, 2026-09-29 clause.

## Build 578 beside OVR, the first squat since the window was fitted: the window is the drive

Back squat, 2026-10-01, 135lb x 5, filmed head-on from the front of the rack (Scott's photo:
phone upright at the rack, the plates both visible). The shoulders carried the bar on 602
points. Ground truth `OVR_SQUAT_SET1_2026_10_01`; fixture `squat-set1-2026-10-01.json`,
pinned by `squat-drive-window.test.ts`.

| | Device (578) | Sensor | Replayed (579) |
|---|---|---|---|
| Reps | 5 | 5 | 5 |
| Range of motion | 69.9cm | 72.9cm | 69.9cm |
| Mean velocity | 0.65 m/s | 1.00 | 0.95 |
| Concentric window | 1.11s | 0.73s | 0.75s |
| Peak velocity | 1.27 | 1.60 | 1.45 |

- **Count exact and range of motion within 4%; the time was wrong.** The centimetre travel
  margin (`trimPhaseToTravel`) was fitted on a single squat rep on 09-28 whose bottom wobbled;
  this squat's bottom is a dead-flat 0.6s sit within a centimetre of the floor of the rep,
  and the margin counted the sit as lifting. Mean velocity 35% low with the distance right.
- **The window is now the drive** (`trimPhaseToDrive`, `DRIVE_ONSET_FRACTION` 0.07): open
  at the last sample before the peak still under seven hundredths of that rep's peak speed,
  close at the first after it that drops under the line. The sensor's definition, in effect.
  Swept through the real pipeline on six sensor-paired sets: at a tenth every take read 7%
  short; at seven hundredths the three clean benches land within 4% of the sensor's window
  (0.46/0.475, 0.49/0.48, 0.50/0.47) and the squat at 0.75/0.73. No per-lift table needed.
- **Two windows, two jobs.** Every phantom and rack-move filter was fitted on the travel
  margin's duration, so that window still decides which phases are reps; the drive window is
  what is reported (concentric seconds, mean, peak, time to peak). Same split as `speedsMps`
  against `speedsReportedMps`: changing what a number is read over must not change which reps
  exist. Counts on every fixture are unchanged.
- **The set's mean is distance over time**, not the average of the reps' ratios. A rep whose
  hands dropped out mid-drive gets a short window and a mean of 1.2 on a set lifted at 0.8;
  summing distance and time weights it by what it was. On the 09-30 benches the average of
  ratios ran 12-18% over the sensor, distance-over-time 2-5%. Mean power follows.
- **Replayed, ratio to the sensor's mean:** squat 0.95, bench 7 1.05, bench 10 1.03, bench 5
  0.94, bench 6 0.79 (its scale is the 26% in-plane miss from 09-29, unchanged here).
- **Peak is still 10% low on the squat** (1.45 against 1.60). The 165ms velocity smoothing
  flattens a 0.7s drive's peak; a bench at 0.45s would be flatter still, and the bench peaks
  read within 2% because they are bounded by the mean and averaged. Open.
- **The box jump from the same session** read 65.8cm with the box as its ruler and two reps
  inside it at 81 and 74cm. Nothing has ever checked the jump tracker against anything; Scott
  will jump with the OVR on next time, and its range of motion is the comparison (hip rise
  from standing to the top), not a velocity, which the jump path does not report.

## Build 578 beside OVR, squat set 2 and a jump squat: the oblique squat's window is wide

Same session as the squat above, 2026-10-01, filmed on build 578 before 579 reached the phone.
Ground truth in `OVR_SQUAT_SET2_2026_10_01` and `OVR_JUMP_SQUAT_2026_10_01`; the squat's fixture
is `squat-set2-2026-10-01.json`, pinned in `squat-drive-window.test.ts`.

**Squat set 2, oblique (`cameraView.subjectFacing: oblique`), shoulders carrying the bar.**

| | sensor | phone (578) | replay (579, drive window) |
|---|---|---|---|
| reps | 5 | 5 | 5 |
| range of motion | 67.3cm | 66.0 | 66.0 |
| mean | 0.93 | 0.77 | 0.77 |
| peak | 1.56 | 1.07 | 1.07 |
| concentric (range over mean) | 0.72s | 0.88 | 0.88 |

Set 1 moved from 0.65 to 0.95 under the drive window; set 2 does not move at all. The per-rep
windows are 0.80-0.93s against the sensor's 0.70-0.78s, so each rep is ~0.15s wide, and the
velocity curve is a flat plateau at 1.04 m/s from 20cm to 44cm of travel where the sensor saw a
1.56 peak. The sit in the hole IS trimmed (the samples under 7% of the peak are dropped, as
designed); the width is in the drive itself.

**Smoothing is ruled out as the cause** (`VELOCITY_SMOOTHING_MS`, replayed at 165, 100 and 66ms
across both squats and benches 7, 9 and 10):

| smoothing | squat1 mean/peak | squat2 mean/peak | bench7 | bench9 | bench10 |
|---|---|---|---|---|---|
| 165 | 0.95 / 1.45 | 0.77 / 1.07 | 0.87 / 1.11 | 1.71 / 1.79 | 0.82 / 1.08 |
| 100 | 0.95 / 1.48 | 0.77 / 1.08 | 0.87 / 1.14 | 1.62 / 1.77 | 0.82 / 1.14 |
| 66 | 0.95 / 1.79 | 0.77 / 1.34 | 0.87 / 1.40 | 1.68 / 1.94 | 0.92 / 1.40 |

The mean never moves, because it is range over the window and the window is set by the
threshold crossing, not the smoothing. The peak climbs at 66ms on every set, including the ones
already on the sensor, which is noise being counted, not a lift being recovered. 165 stays.

**Open suspect: the shoulder witness on an oblique view.** Both squats were carried by the
shoulders (`barWitness: "shoulders"`); set 1 head-on landed, set 2 oblique did not. The 2D
shoulder landmark is a joint estimate, and on a rotated torso Vision can drift it along the
trapezius as the athlete rises, which would stretch the window in time while leaving the total
rise (range of motion, correct here) alone. The test is a take where the plate carries the bar
on the same lift (`barPointFromEquipment` was 0 on both; the plate vote agreed on 45 frames and
was outvoted), or the replay with the bar point taken from the hands where both were seen (642
frames). Not done tonight; the fixture is in place for it.

**Jump squat on the sensor.** Scott: "I noticed ovr was a little short, but it also starts
about 3 inches above the ground, so not a great measurement but, good start." The sensor's range
of motion on a jump is the tether's travel from the bottom of the countermovement to the apex;
the camera's jump height is takeoff to apex. Different quantities, so recorded and not held
against each other. What the sensor does give is a velocity: peak 3.16 m/s, which by v^2/2g is
~51cm of rise after peak velocity. The camera read 63-69cm per rep (72.3 for the set) on a 24in
box. The camera's takeoff velocity is computed per rep (build 556) but is not in the export; add
it to `jumpEvents` or the rep breakdown before the next paired jump, or this comparison cannot
be made either.

## Build 580 beside OVR at the hip: the box jump's takeoff velocity is 20% high

2026-10-01, the sensor on a finger with hands on hips, five box jumps to 24in (the sensor's own
rep 1 was Scott grabbing the cord; ignored). `OVR_BOX_JUMP_HIP_2026_10_01`.

| rep | sensor peak m/s | camera takeoff m/s | sensor ROM in | camera height in |
|---|---|---|---|---|
| 1 | 2.75 | 3.47 | 27.0 | 27.1 |
| 2 | 3.00 | 3.46 | 27.0 | 26.9 |
| 3 | 3.19 | 3.47 | 27.2 | 29.0 |
| 4 | 2.82 | 3.55 | 27.4 | 28.2 |
| 5 | 2.84 | 3.51 | 28.5 | 29.4 |

The camera's takeoff velocity is high by 10-26%, about 20% on the set, and flat across reps
where the sensor varies by 15%. On a box jump `takeoffVelocityMps` is rebuilt from flight time
and the net rise onto the box (`applyBoxRiseCorrection`), so it inherits the scale through the
net rise, and the ankle lands on the box with the knee bent. The sensor's range of motion
(dip bottom to apex) lands beside the camera's jump height, which is a coincidence of two
different quantities, not agreement: once the countermovement is on the phone the camera's
matching number is `concentricRiseCm + jumpHeightCm`, and it will read higher than the sensor
if the height is right. A flat jump with the sensor at the hip is the take that settles both.

Squat set 3 the same morning: sensor 0.85 / 1.28 / 27.9in (`OVR_SQUAT_SET3_2026_10_01`); the
camera side waits on the export.

A Render deploy from PR #199 landed while this session was being filmed and the app showed
"Can't reach Forge" on a comment POST. The sets queued. Do not merge while Scott is testing.

## Queued: the tracker that films a set follows the exercise (the med ball that met the bar tracker)

2026-10-01. The ten-throw med ball set above came back from the camera as FOUR bar-path reps
(0.66, 2.57, 1.46, 2.14 m/s), a 51cm "range of motion" and `scale_suspect`, with
`medBallRepBreakdown` empty: `trackingLevel: "full"`. The program exercise was saved under the
generic level before `VideoTrackingToggle` learned to pick `med_ball` from the name, and
`workout.tsx` routed the dialog on the saved level alone. Both trackers did what they do; the
wrong one ran.

`client/src/lib/resolve-tracking-mode.ts` is now the one resolver, read by the toggle when
tracking is switched on and by the workout page when the item is built. A SPECIFIC saved level
stands (the coach's decision); a GENERIC one ("full", "bar_path") resolves from the exercise's
name and its library equipment ("Medicine Ball" catches a throw whose name never says ball);
"none" stays off. Category is read only by the toggle at switch-on (plyometric -> jump): a "full"
already saved on a barbell jump squat is a bar lift the coach kept as one, and remapping it at
capture time would change what an existing program films. `resolve-tracking-mode.test.ts`.

The squat the same morning, set 3, is the first on the drive window on the phone: 5 reps, ROM
within 2%, mean 1.14 of the sensor (sets 1-3 of the session: 0.95, 0.83, 1.14). The per-rep
window wanders +-0.1s against the sensor's; see `OVR_SQUAT_SET3_2026_10_01`. The box jump with
the sensor at the hip replayed from the export matches the screen (`jumpBreakdown` is in the
export now; `countermovement` arrives with the queued build).

## Med ball throw beside OVR, 2026-10-01: the sensor side

Ten throws of a 12lb ball, the sensor on a box with the tether horizontal to a finger
(`OVR_MED_BALL_THROW_2026_10_01`; the sensor's reps 1 and 7 were cord setup, ignored). Peak 5.59
to 7.15 m/s, 6.6 across the set; mean 1.9 to 3.8; tether travel 49 to 57in. The camera's
matching number is `peakHorizontalSpeedMps` per rep (build 580), held against the sensor's
peak; the sensor's mean spans the tether's whole travel, which the camera's throw window does
not define yet. The camera side is written when the export arrives.

## Queued: the loading dip and the drive, read off the hip (jump)

Added 2026-10-01. Scott: "Will the camera differentiate between the loading drop portion, and
the rise concentric, back to the landing eccentric?" It did not. The jump tracker marks three
MOMENTS from the ankle trace (takeoff, landing, next takeoff) and the dip happens at the hip,
which no jump number read. "Build it. Queue it. Upload with next calibration batch."

**Body tracker, one more reading from the same sensor; nothing removed, nothing appointed.**
`deriveHipPoint` (pose-tracking.ts) is the hip midpoint; the jump dialog builds a hip trace
beside the ankle trace from the same scaled frames and hands it to `summarizeJumpSet` as
`options.hipTrace`. `measureCountermovement` (jump-tracking.ts) reads, per rep, off the
Kalman-smoothed hip y, walking back from the ankle's takeoff instant:

- the **drive**: back while the hip was lower earlier, with 1cm of hysteresis
  (`COUNTERMOVEMENT_HYSTERESIS_M`); the lowest hip is the bottom;
- the **eccentric**: back from the bottom while the hip was higher earlier, to the standing
  level, then forward to the last moment the hip was still within 1cm of it (a still hip
  jitters under the hysteresis for as long as the athlete stands, and the first cut counted the
  whole stand as the eccentric);
- bounded by the previous landing and `COUNTERMOVEMENT_MAX_SECONDS` (2.5).

`JumpRep.countermovement` carries `dipDepthCm`, `eccentricSeconds`, `eccentricMeanVelocityMps`,
`concentricSeconds`, `concentricRiseCm`, `concentricMeanVelocityMps`, `concentricPeakVelocityMps`
and the two timestamps. It is attached BEFORE the gravity and box-rise corrections so both scale
it by the same ratio as the heights (`scaleCountermovement`; durations are clocks and stay).
Null, never a number, when the hip did not dip. It reads nothing the state machine decided
from, so it cannot move a rep count. Declared in `jumpBreakdownEntrySchema`.

**What it makes comparable, for the OVR on a finger with hands on hips:** the sensor's mean
velocity is the drive's mean, which is `concentricMeanVelocityMps`; its peak is
`concentricPeakVelocityMps` (and `takeoffVelocityMps` from flight time is a second read of the
same instant); its range of motion is the tether's travel from the bottom to the apex, which is
`concentricRiseCm + jumpHeightCm`. The two previous jump pairings could compare none of these.

`jump-countermovement.test.ts`: a synthetic hip (30cm dip over 0.4s, 36cm drive over 0.3s) read
within 1cm and 0.05s; a still hip returns null; the window does not reach past the previous
landing; a correction scales the centimetres and not the clocks; the dialog wires the trace and
both corrections scale it.

## Build 580: the export carries every per-rep number, and the med ball gets the sensor's axis

Added 2026-10-01 for the next two sensor pairings Scott described:

- **Box jump with the OVR clipped to the shoe laces**, the sensor on the floor, the tether
  starting about 3.5 inches off the ground. Scott: "that needs to be added to our total." A
  tether reads a CHANGE in length, so the starting height does not add to its number: the laces
  rise the same distance whether the clip starts at 0 or at 3.5 inches. What the offset does do
  is sit the sensor's zero at the laces rather than the hip, so the sensor measures the FOOT's
  rise (standing to apex) and the camera measures the hip's (takeoff to apex). A tucked landing
  on a box lifts the feet further than the hips. Both are recorded (`OVR_JUMP_SQUAT_2026_10_01`
  and the next entry); neither is corrected toward the other until a flat jump, where the feet
  and hips rise together, says which way the gap runs.
- **Med ball throw with the OVR on a box, tether pulled out horizontally to a finger.** The
  sensor reads the component of the hand's motion ALONG the tether, which is the room's
  horizontal. The camera's `peakSpeedMps` is the in-plane speed (x and y together). So each
  med-ball rep now also carries `peakHorizontalSpeedMps` (the ball's image-x speed, same 95th
  percentile pool) and the two witnesses before the blend, `ballSpeedMps` and `wristSpeedMps`,
  so the comparison can say which witness was right rather than only how the blend did. Image-x
  is the room's horizontal only as far as the phone is level; `recording.cameraRollDeg` says how
  level it was. `medBallRepBreakdownEntrySchema` declares all three (a zod object strips what it
  does not declare).

**The export was missing both modes' per-rep numbers.** `jumpBreakdown` (per-rep
`takeoffVelocityMps`, `flightSeconds`, `jumpHeightCm`, `peakHeightCm`) and every `medBall*`
column were written on every capture and never read by `/api/admin/tracking-report/captures/recent`,
which is why the 2026-10-01 jump could not be compared on velocity. Both are in `reported` now.
That half is server-side and ships on Render; the med-ball fields are client-side and ship in
the build.

## Build 578 beside OVR, set 12 and the two rows

Bench set 12 (Sep 30, set 4), the first take through the weighted blend on the phone. Ground
truth `OVR_BENCH_SET12_2026_09_30`.

| | Device | Sensor |
|---|---|---|
| Reps | 10 | 10 |
| Mean velocity | 0.71 m/s | 0.68 |
| Peak velocity (average of reps) | 1.01 | 1.03 |
| Mean power | 426W | 409W |
| Range of motion (median rep) | 40.3cm | 35.3cm |

- **Count, mean, peak and power within 5%; range of motion 14% high.** The shoulder ruler
  read 1.23 of the sensor on this take (its worst of eight) and carried the weight, so the
  scale came out 0.0040 against an implied 0.0035. The mean still landed because the
  concentric window ran long (0.59s against the sensor's 0.52), which is the cancellation
  the set 6 notes describe. Two right-looking numbers built on two wrong ones; the
  diagnostics show it, the athlete's screen does not.
- **The shoulder ruler's ratios across the eight sensor-paired benches** are now 1.16, 1.00,
  1.05, 1.00, 1.07, 1.00, 1.00, 1.23. Its 0.1 uncertainty is honest as a spread but it is
  the only ruler with weight, and one bad read moves the take. The way past this is not a
  fourth body ruler; it is the plate.
- **The two Pendlay rows** (`OVR_ROW_SETS_2026_09_30`) were filmed from behind with one arm
  visible and are count comparisons only: 9 against 9, 11 against 11. Both scaled 17-21%
  low. The plate detector saw the plate on both and read a scale 0.47 of the sensor, refused
  correctly as the outlier. From behind, the plate is the one thing square to the lens and
  the body rulers are all foreshortened (the height ruler on a bent-over athlete read 0.70).
  The row is the plate detector's clearest case.

## Build 577 beside OVR, set 11: two rulers from one sensor were two votes

Set 11 (Sep 30, set 3), bench, 135lb x 10, same framing as sets 9 and 10, both hands seen on
628 of 764 frames. Device: 11 reps, 0.49 m/s, 21.5cm median rep. Sensor: 10, 0.73, 35.8cm.
Ground truth `OVR_BENCH_SET11_2026_09_30`. A Pendlay row in the same export was filmed from
behind with one arm visible (410 of 660 points carried) and is not a scale comparison; its
count of nine matched the sensor's nine.

- **The scale was 27% low, and the vote was the fault.** Three rulers: the in-plane 3D ruler
  0.00294, the depth ruler 0.00275, the shoulder ruler 0.00391. The first two agreed and
  outvoted the third; the third was right (set 10 minutes earlier, and the grip in pixels
  between the two takes, both say 0.0039). The in-plane and depth rulers are both read off
  Vision's 3D body pose. When it scales the skeleton wrong they go wrong together, and they
  were counted as two independent witnesses. Rule #3: two readings from one sensor are one
  vote. `reconcileScaleEstimates` now collapses the pair into one witness before clustering
  (both sources still reported).
- **The blend is weighted by evidence.** Across seven sensor-paired benches the shoulder
  ruler read 1.16, 1.00, 1.05, 1.00, 1.07, 1.00 of the sensor; the in-plane ruler 0.94, 0.74,
  1.04, 0.85, 1.23, 0.98, 0.75; the zeroed depth ruler 1.02, 1.03, 0.97, 0.95, 1.16, 0.64,
  0.78 (its wrist depth shortened from 2.8m to 1.7m over one afternoon at one framing). So
  `BODY_3D_CORRECTED_UNCERTAINTY` and `DEPTH_RULER_UNCERTAINTY` are 0.2 now, not 0.08, and a
  blend is an inverse-variance mean rather than a plain one. No ruler is appointed by name;
  the weights follow the constants, and the constants follow the sensor.
- **Replayed through the weighted blend**, ratio to the sensor: set 5 1.12, set 6 0.97, set 7
  1.04, set 8 0.98, set 10 1.02, set 11 0.95. Set 5 is the price: its shoulder ruler read
  1.16 and now carries the weight; it was 1.07 under the plain mean. `depth-ruler.test.ts`
  pins all of it, set 5's 1.12 included.
- **The grip ruler is the way out of body proportions altogether.** `users.gripWidthIn` has
  existed since the grip ruler was written and nothing has ever been entered in it. The
  sensor-paired benches put Scott's wrist-to-wrist span at 0.70-0.73m: 28 inches. With that
  on the profile every bench gets a ruler that owes nothing to the pose scale and is visible
  on every frame, ranked under only a plate. A per-exercise grip is open work.
- **The eleventh rep is the un-rack** (6.1-10.4s, 11.7cm). The count-trim rule did not take
  it; open.

## Build 577: a rep's peak is bounded by its mean, and the set's peak is the reps' average

From set 10's one number still out (peak 1.34 against the sensor's 1.09 with everything
else within 3%). Two changes in `summarizeTrackedSet`:

- **Per rep, the peak is floored at the rep's mean and capped at `MAX_PEAK_TO_MEAN_RATIO`
  (2.0) times it.** A peak below the mean of its own window is impossible; set 10's rep 2 read
  0.15 against 0.52 because a hand dropout froze the trace and the 95th percentile of
  near-zero instantaneous speeds was near zero. The sensor's own peak/mean ratio is 1.35-1.5
  on all sixty bench reps it has reported; past two is a spike. Bounded, never dropped (Rule
  #1), and counted (`trace.repPeaksFlooredToMean`, `trace.repPeaksCappedToMeanRatio`).
- **The set's peak is the average of the reps' peaks**, which is the sensor's own definition
  (its per-set "Peak" row is the average of the rep rows on every screenshot). It was the max,
  so one jumpy rep set the number. Peak power follows.

Replayed: set 10 1.00 against 1.09 (two reps floored, two capped: the trace, not the rule);
set 7 1.12 against 1.11; set 5 0.96 against 1.10. `bench-set10-on-the-sensor.test.ts` pins
the bound and the average.

## Build 576 beside OVR, set 10: on the sensor

Set 10 (Sep 30, set 2), bench, 135lb x 10, same oblique framing as set 9, phone roll -3.9.
The first take segmented along gravity (`axisSource: "gravity"`, the grip's own axis 9.5
degrees off it). Ground truth `OVR_BENCH_SET10_2026_09_30`; fixture
`bench-set10-2026-09-30.json`, pinned by `bench-set10-on-the-sensor.test.ts`.

| | Device | Sensor |
|---|---|---|
| Reps | 10 | 10 |
| Mean velocity | 0.80 m/s | 0.78 |
| Range of motion (median rep) | 38.6cm | 37.6cm (14.8in) |
| Mean power | 481W | 472W |
| Peak velocity | 1.34 m/s | 1.09 |

- **Count, mean velocity, range of motion and mean power all within 3%.** Eight sensor-paired
  benches to get here, and the last three errors were all the same thing: the axis. The scale
  (`both`: in-plane upper arm 0.00342 and shoulders 0.00376, blended to 0.00359 against a
  sensor-implied 0.0035) is 3% high, which is where the 3% on the range of motion comes from.
- **Peak velocity is 23% high**, the one number still out. The per-rep peaks (1.05, 0.15,
  1.26, 0.79 ...) scatter far more than the sensor's (1.03-1.17), and a peak of 0.15 on a rep
  whose mean is 0.52 is impossible: a peak is read off a smoothed trace in a window that can
  miss the rep's fastest sample when a hand drops out (178 frames with no wrist on this take,
  largest gap 2.0s). The set's peak is the max of those, so one jumpy rep sets it. Next.
- **The depth ruler was wrong by more than its zero for the first time**: a wrist depth of
  1.7m against 2.5-3.2m on every other bench at this framing, a ruler 42% low. Reconciliation
  called it the outlier and dropped it, which is the right answer and the reason the blend is
  there. Its five readings are now 0.92, 0.92, 0.87, 0.85, 0.58: not a constant, and
  `DEPTH_RULER_BIAS` stays a zero for the good takes rather than a trust in the ruler.
- **The harness reproduces the device's ten presses rep for rep** and adds the un-rack settle
  as an eleventh phase, because the device dropped that phase on the velocity-rejection
  events of the un-rack second and a stored trace does not carry them (`capture-replay.ts`).
  The test filters to the presses; carrying the rejection timestamps in the export is the
  fix, and it is a diagnostics field away.

## Build 575 beside OVR, set 9: the bar travels along gravity, and the grip line never said so

Set 9 (Sep 30, set 1), bench, 135lb x 10, wrists 2.48m from the lens, oblique from the foot of
the bench. Device: 7 reps, 1.04 m/s, 43cm. Sensor: 10, 0.80, 36cm (14.1in). Ground truth
`OVR_BENCH_SET9_2026_09_30`; fixture `bench-set9-2026-09-30.json`, pinned by
`bench-set9-gravity-axis.test.ts`. Four frames of the clip were in hand for this one.

- **The grip axis was 28 degrees from vertical and passed the 45-degree check**, so the take
  was rotated 28 degrees off the lift and lost three reps. The frames show why: the phone is
  upright and the bar goes straight up and down in the image, but the wrist-to-wrist line is
  tilted because the near plate sits lower and larger than the far one. Perspective. The
  perpendicular to the grip is the travel direction only for a level bar seen square-on,
  which is the one framing Rule #1 says never to require.
- **Gravity is the axis** (`reconcileMovementAxis`, `axisSource: "gravity"`). CoreMotion
  records the phone's roll on every take (`cameraRollDeg`: -3.1, -2.7, -3.0, -4.2 on the
  sensor-paired benches), and under `MAX_ROLL_FOR_IMAGE_VERTICAL_DEG` (15) the image vertical
  is gravity to within a percent. The grip's axis is still measured and recorded beside it
  (`gripAxisFromVerticalDeg`), and governs only when the roll cannot be read or exceeds the
  limit. Every bench fixture segmented both ways: the vertical finds the sensor's ten on sets
  5, 7, 8, 9, the oblique take, the settle take and the 564 re-rack take (which the grip axis
  gave eleven); set 6 reads eleven under the vertical against ten under the grip, one press
  split. Seven of eight, and the eighth is a segmentation edge, not an axis error.
- **What is left on this take is the trace.** 78 frames with no wrist, 139 carried by one
  hand, 48 side flips, 76 interpolated, and both-hands points wandering 100 units sideways
  mid-set. Along gravity the count is right and the mean is 1.03 against 0.80: the same
  concentric-window residual, larger here because the trace is worse. Only one 3D bone had
  enough samples to be a ruler (shoulderWidth) and the shoulder ruler itself was absent.
- **The depth ruler read 0.96 of the sensor-implied scale**, after 0.92, 0.92, 0.87, 0.85 --
  but the sensor-implied scale on this take is soft (the replay's ROM is inflated by jitter),
  so `DEPTH_RULER_BIAS` stays at 0.9 and set 9 is not in the bias test.

## Build 574 beside OVR, set 8: the grip axis was 78 degrees wrong and nothing checked it

Set 8 (logged over set 3), bench, 135lb x 10, wrists 2.61m from the lens. Device: 9 reps,
2.03 m/s, 60cm. Sensor: 10, 0.76, 36cm (14.3in). Ground truth `OVR_BENCH_SET8_2026_09_29`;
fixture `bench-set8-2026-09-29.json`, pinned by `bench-set8-axis-witness.test.ts`.

- **The scale was fine.** In-plane 0.0031, depth 0.00345 (zeroed), shoulders 0.00364, blended
  to 0.0034 against a sensor-implied 0.00364: 7% low. The depth ruler fired for the first time
  on the device (set 7's reading was computed in the harness; the frame dimensions the ruler
  needs were absent on that take and present on this one). Raw it read 0.85 of the sensor,
  after 0.92, 0.92, 0.87: `DEPTH_RULER_BIAS` stays at 0.9, the mean of four.
- **The axis was the whole error.** `movementAxisFromGrip` returned (0.978, 0.209), an axis 78
  degrees from the image vertical, and `summarizeTrackedSet` rotated the trace onto it, so the
  segmenter measured the hands' side jitter as the press: nine "reps" of 44 to 119cm. The same
  trace segmented along the image vertical gives ten reps of 34cm at 0.87 m/s. The trace's own
  covariance axis was no better (five reps at 2.15): a take whose grip pairs are wrong is a
  take whose jitter is large, and the covariance follows the jitter.
- **The fix is the Rule #3 shape**, `reconcileMovementAxis`: the grip axis is a witness held
  against the image vertical, and further than `MAX_GRIP_AXIS_FROM_VERTICAL_DEG` (45) from it
  the vertical governs (`axisSource: "vertical_over_grip"`, `gripAxisFromVerticalDeg` recorded
  whichever won). A barbell lift filmed by an upright phone moves within a few tens of degrees
  of the image vertical; a grip axis that says otherwise is the pair being wrong. The no-grip
  fallback stays the covariance. The 45 is a guess with one take behind it; the field is there
  to revise it.
- **The harness was rotating stored traces twice.** `buildPathTrace` writes the points AFTER
  `dominantAxisFrame` rotated them, so a stored trace is already in the movement frame, and
  `capture-replay.ts` was applying the stored axis to it again. On the near-vertical axes of
  sets 5 to 7 (8 to 17 degrees) the second rotation moved the numbers a little; on set 8 it
  happened to undo the device's wrong rotation, and the harness reported ten good reps for a
  take the phone scored at 2.03 m/s. Fixed (`STORED_TRACE_ALONG_AXIS`). Consequences, because
  every segmentation rule since 09-28 was fitted through the double rotation:
  `bench-dropout` now replays at ten (was eleven; the sensor said ten), set 7 at 37.4cm and
  0.90 (was 38.3 and 0.93; sensor 36.6 and 0.77), the oblique take's shortest rep at 21.6cm
  against a 44cm median (a real short press with a dip in it), and **the 564-era re-rack take
  keeps its eleventh rep** on its true trace: `bench-rerack-is-not-a-rep` is `it.fails` until
  the edge rule is right on it. That take's scale is 1.8x too small, so the centimetre floor
  the rule leans on reads through the wrong ruler.
- **Set 5 reappeared in the export as seq 1** because the whole log is re-POSTed on every
  save; it is the 571 take, not a new one.

## Build 574: the depth ruler zeroed and in the room, the margin keyed by lift, body rulers blended

Planned against the three sensor-paired benches of 2026-09-29 while 573 processed. Scott:
"how do we bring it down to 1% or even 0%". The honest ceiling is a few percent: the sensor
is quoted at a few percent itself, and two instruments differ by where each says a rep starts
and ends. Three changes, each fitted on the evidence in hand and none proven past it:

- **The depth ruler is a candidate** (`source: "depth"`, `DEPTH_RULER_BIAS` 0.9,
  `DEPTH_RULER_UNCERTAINTY` 0.08), ranked below a plate and a measured grip, above every
  proportion ruler. Zeroed by what sets 5 and 6 measured, so on those two takes it lands
  within a percent by construction; `depth-ruler.test.ts` replays both through reconciliation
  and gets within 3% and 5% of the sensor. The next sensor-paired set is its first real test.
- **Body rulers blend when nothing anchored is present** (`BODY_RULERS` in
  `reconcileScaleEstimates`): height, shoulders, the 3D skeleton and the depth ruler. Set 6
  chose the in-plane ruler alone at 26% low over an exact shoulder ruler; two body guesses
  pull opposite ways more often than not, as the squats and set 5 showed.
- **The travel margin is keyed by lift** (`TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M`,
  `travelOnsetMarginFor`): a press trims at 0.75cm, everything else keeps the squat's
  centimetre. Against the sensor's per-rep windows (range over mean) on the three benches, a
  centimetre ran 6%, 0% and 9% short and half a centimetre 4%, 12% and 2% long; on the squat
  fixture 0.75cm moved the onset two samples into the sit. Scott: "Squat and bench are
  technically different no? The camera knows that it's filming before so we could
  differentiate." The concentric window is a 5% effect; the scale was the 25% one.

**Not done, and why:** the concentric window could also be defined the sensor's way outright
(range over the window from leaving the bottom to reaching the top); with three sets the
per-movement margin reaches the same place with fewer moving parts. Zero is not on the table.

## Three lifts beside OVR, build 621, 2026-10-06

Bench press, Pendlay row and push press, set 1 of each, filmed beside the sensor. Export of
2026-10-06.

| Lift | Forge ROM | OVR ROM | err | Forge mean | OVR mean | err | reps |
|---|---|---|---|---|---|---|---|
| Bench 135x10 | 37.4 cm | 37.1 cm | **+0.9%** | 0.81 | 0.70 | +15.7% | **12 / 10** |
| Pendlay Row 135x10 | 46.1 cm | 56.6 cm | **-18.6%** | 1.11 | 0.97 | +14.4% | 10 / 10 |
| Push Press 95x10 | 74.0 cm | 64.0 cm | **+15.6%** | 0.97 | 0.97 | **+0.0%** | 10 / 10 |

The bench's range of motion is the best this pipeline has produced. Three ROM errors in three
directions is scatter, not bias.

### EVERY RULER MEASURED AGAINST THE SENSOR, AND THE BLEND BEATS ALL OF THEM

With the two sensor-paired takes from 10-05 (squat, RDL) that makes five. Each candidate's own
error against the scale the sensor requires, from `calibration.scaleCandidates`:

| ruler | Push | Row | Bench | RDL | Squat | median | median abs |
|---|---|---|---|---|---|---|---|
| `shoulder_width` | +22.4% | -13.0% | +5.5% | +1.3% | +25.1% | +5.5% | 13.0% |
| `body_3d` | -13.2% | -36.3% | -21.4% | -16.9% | +4.4% | -16.9% | 16.9% |
| `depth` | -9.9% | -45.2% | -13.9% | +7.9% | +47.0% | -9.9% | 13.9% |
| `height` | -- | -- | -- | -15.8% | -17.5% | -16.7% | 16.7% |
| **BLEND** | +15.6% | -18.6% | +0.9% | -7.0% | +6.0% | **+0.9%** | **7.0%** |

**The blend's median absolute error is 7.0% where every individual ruler is 13-17%.** That is
inverse-variance weighting doing exactly what it is for, and it is the first direct evidence of
it. Do not "simplify" the blend to a single best ruler; there isn't one.

**AND IT CORRECTS THE 10-05 NOTE BELOW.** That section recorded `shoulder_width` as the highest
candidate on 19 of 19 captures, median 1.29x, and said it was refittable once a lift was read
against the sensor with the hinge fix in. This is that reading, and the answer is the opposite
of what it looked like: that 1.29x was measured against the OTHER CANDIDATES, and against the
SENSOR the shoulder ruler is the LEAST biased of the four (+5.5% median). The other rulers were
low, not the shoulder high. **The 10-05 decision not to refit it was right**, and the reasoning
offered there was wrong; this is the corrected reasoning.

### NO CORRECTION CONSTANT, AND THIS TIME THE SWEEP SAYS SO

`body_3d` and `height` both read ~17% low on median, which is the shape of an instrument that can
be zeroed (`DEPTH_RULER_BIAS`). Driving `reconcileScaleEstimates` with the five real candidate
lists and the RDL modelled as the hinge it now is:

| | Push | Row | Bench | RDL | Squat | worst | rms |
|---|---|---|---|---|---|---|---|
| as shipped | +15.6% | -18.6% | +0.9% | +0.0% | +6.0% | 18.6% | **11.2%** |
| `body_3d` x1.2 | +17.3% | -17.5% | +2.4% | +1.8% | +7.3% | 17.5% | 11.6% |
| `body_3d`+`depth` x1.15 | +18.3% | -16.8% | +3.3% | +2.9% | +28.6% | 28.6% | 17.1% |
| `shoulder` x0.95 | +10.7% | -22.1% | -3.4% | -4.0% | +3.2% | 22.1% | 11.3% |

Every variant is worse on rms, and the larger ones blow the squat out to +28% -- a shifted
candidate changes which agreement CLUSTER wins, so the blend moves discontinuously. **No
constant was applied.** Third pairing in a row to reach that answer, and the first to prove it
rather than argue it.

The sweep also confirms the hinge fix: the RDL reads **0.0%** with its height ruler removed,
against -7.0% with it.

### THE UN-RACK WAS COUNTING AS REP 1 -- `bar-tracking.ts`, the count-trim's oddness score

**This is the bench's +15.7% mean, and none of it was scale.** Range of motion was +0.9%. The
segmenter returned TWELVE reps for a ten-rep set:

```
rep 1  44.4cm  2.48 m/s  conc 0.20s  ecc 0.13s   <- the un-rack
rep 2  20.1cm  0.49 m/s  conc 0.40s  ecc 1.67s   <- the settle
rep 3  39.2cm  1.42 m/s  conc 0.30s  ecc 5.40s   <- the hold before the first press
reps 4-12: nine presses, 0.60-1.01 m/s, mean 0.741
```

`repConsistency` flagged rep 2 (20.1cm against a 39.2 median) and **could not flag rep 1**, whose
44.4cm is 13% off the median -- perfectly ordinary. Rep 1 is impossible only in SPEED: 2.48 m/s
is 3.5x the set median. The count-trim's oddness score weighed amplitude, the whole window and
the ECCENTRIC's speed, and never the concentric's own, so the bar coming off the hooks looked
like a rep to every term that was scored.

Replaying the real trace through `capture-replay.ts` is what settled it, rather than reading the
code: 14 phases, trimmed to 12 by the count rule, and `MAX_COUNT_TRIM_PER_EDGE` was 2 while the
junk at the front was 3.

**Raising the cap alone is wrong and a sensor-paired take says so.** At 4 it takes set 10 --
which landed on the OVR -- from ten reps to nine, because without a speed term the scorer cannot
separate that set's real last press from this set's un-rack: their oddness scores are 1.34/1.61
against 1.39/1.61. Nearly identical. So the fix is the TERM, and the cap follows it:

- `concSpeed` (the concentric's amplitude over its own duration) joins the oddness score as a
  fourth log-ratio against the set median. A ratio is scale-free, which is why it works on a take
  whose ruler is wrong by 1.8x where a centimetre floor does not.
- `MAX_COUNT_TRIM_PER_EDGE` 2 -> 4, which only matters once the scorer can be trusted that far.

Bench 10-06 then reads **ten reps and 0.73 m/s against the sensor's 0.70 (+4.3%)**, from twelve
and 0.81 (+15.7%). Set 10 holds at ten and stays on its sensor. And it **closes a known gap**:
`bench-rerack-is-not-a-rep.test.ts` has stood as `it.fails` since build 575 with the note "the
day it drops the re-rack this test fails the other way and gets rewritten as a plain assertion" --
that re-rack is 12.4cm at 0.13 m/s against a 18.7cm / 0.36 median, a speed outlier nothing
scored. One term fixes both ends of the same set.

**Rule #1 holds and is proved, not asserted.** The trim loop is
`while (remaining.length > expectedReps && remaining.length > 2)`: it stops AT the athlete's own
count and can never go under it, whatever the cap. `count-trim-never-empties-a-set.test.ts`
replays every capture in the corpus and asserts each still produces numbers -- 20 of 20, the box
jump included. Five captures DO return fewer reps than logged (7, 8, 9, 9, 9 against 10); all
five fail identically with this change reverted, so they are the segmenter missing reps, not the
trim removing them, and they are pinned as a list that shrinks.

### Still open

- **The row is the outlier at -18.6%, and every ruler is low on it** (-13.0%, -36.3%, -45.2%).
  Not a blend problem: no voter is right. The row has been the noisiest lift since 10-02
  (31.9 / 56.0 / 51.3 cm across one session). Next thing to chase.
- **The push press reads ROM +15.6% and mean +0.0%**, which can only mean its concentric window
  is long by about as much as its distance. Worth reading `trimPhaseToDrive` against this take.
- **A 15MB video upload failed** (`NetworkError`, queued for retry) while the log POST beside it
  at 1277KB succeeded. The autosave fix is holding -- saves after the first are 41-80KB -- but
  the VIDEO path still sends 11-15MB in one request.

## Four lifts beside OVR, build 620, 2026-10-05

Scott re-recorded set 1 of every lift on build 620 and filmed set 4 on the OVR beside it:
"I re-recorded over set 1 for all. Disregard first rep on jump squat. On 'cleans' only used reps
above 2.0, set 4 for all OVR readings." So **Forge set 1 is the 620 take and OVR set 4 is the
sensor read.** Export: twenty captures, 2026-10-05.

### Two fixes from 619/620 confirmed working on the phone

- **THE 3D POSE IS BACK.** `recording.body3DFrameCount` on the three set-1 takes: 24 (Back
  Squat), 17 (RDL), 25 (Box Jump), against **0 on both 618 takes**. The derived phase offset in
  `AvBodyTrackingPlugin.swift`'s `body3DPhaseOffset` fixed the regression 618 shipped, and with
  it the `body_3d`, `depth` and ankle rulers are all voting again.
- **THE 13MB AUTOSAVE IS FIXED.** The 620 debug console: the session's first save at
  `13153KB (traces 13015KB)` -- expected, nothing persisted yet -- then every save after it at
  **134KB, 135KB, 137KB, traces 0KB**. `autosaveNow`'s `omitPersistedCapture` is doing its job.
- **THE BARBELL DETECTOR IS DETECTING.** `minDetectionConfidence` 0.4 -> 0.25 (619) moved
  `objectDetection.framesWithCoreMlImplement` from 18-of-840 on 10-04 to **124 on the Pendlay
  row, 51 on the press, 16 on the squat**, with `objectLock.framesLockHeld` of 139 / 123 / 83.
  The secondary witness holds locks now too. The model is still undertrained (barbell has 3
  labelled boxes; see `scripts/med-ball-detector/README.md`) and the plate scale it produces is
  not yet usable -- see the last section below.

### Range of motion against the sensor: the bias is gone, the scatter is not

| Lift | Forge set 1 | OVR set 4 | error | at the old constant (617) |
|---|---|---|---|---|
| Back Squat 135x5 | 78.1 cm | 73.7 cm (29.0 in) | **+6.0%** | -8.0% |
| RDL 135x5 | 60.0 cm | 64.5 cm (25.4 in) | **-7.0%** | -7.9% |

`HEIGHT_RULER_UNCERTAINTY` 0.05 -> 0.1 in 617 did what it was fitted to do: the two lifts no
longer err **together** (-8.0% / -7.9%, one scale error) but in opposite directions, so the mean
error is -0.5% where it was -8.0%. **There is no longer a bias to calibrate out** -- a single
correction constant applied now would make one of the two lifts worse by as much as it improved
the other. What is left is per-take scatter, and the rest of this section is where it comes from.

Velocity, for the record: squat mean 0.98 against 0.90, RDL 0.87 against 1.03. The squat's +8.9%
is substantially the known definition difference -- Forge reports the mean over the DRIVE
(`trimPhaseToDrive`, `DRIVE_ONSET_FRACTION` 0.07), the OVR over the whole concentric -- so a
Forge mean reading HIGH on a squat is expected. The RDL's -15.5% is the scale error below, in
the same direction and roughly twice the size, which is consistent with velocity carrying the
scale through both a distance and a trimmed window.

### THE ROMANIAN DEADLIFT IS A HINGE AND WAS CLASSIFIED AS STANDING

**`client/src/lib/exercise-camera-profile.ts`, the `bent_over` posture map.** This is the RDL's
-7.0%, and it is the same bug `bent_over` was built for on 2026-10-02 -- the list got the eleven
rows and Good Morning, and not the hip hinge.

The RDL's candidate list, scales x1000, off `calibration.scaleCandidates`:

| source | scale | uncertainty | weightPct |
|---|---|---|---|
| `body_3d:torso:reference_corrected:in_plane` | 3.385 | 0.2 | 11.1 |
| `depth` | 4.394 | 0.2 | 0 |
| **`height`** | **3.430** | 0.1 | **44.4** |
| `shoulder_width` | 4.127 | 0.1 | 44.4 |

The scale the sensor's 64.5cm requires is **4.071**. The height ruler is 16% below it and carries
44.4% of the weight. Driving `reconcileScaleEstimates` with that exact list:

| | with the height ruler | without it |
|---|---|---|
| RDL | **-7.0%** | **0.0%** |
| Back Squat (control) | +6.0% | +24.8% |

So the hinge fix is exercise-keyed and costs the squat nothing, and the control says plainly that
the height ruler BELONGS on a standing lift -- dropping it there is 25% high.

**Why a hinge beats the tenth-percentile correction when a squat does not**, which the row's own
2026-10-02 note missed: `calibrateFromFrames` corrects one-sided **compression** along the image
vertical, which is what a squat does to the nose-to-ankle span. A hinge **rotates the torso out
of plane**, carrying the nose forward and toward the lens, so the apparent span gets LONGER than
stature -- and a longer span is a SMALLER scale. The correction is fitted in the wrong direction
for it. The "it starts and finishes upright, so the median carries it" argument that kept the RDL
standing in 10-02 is therefore wrong for the hinge specifically, and still right for a
conventional deadlift, which is deliberately left standing.

Added with it: `Stiff-Leg Deadlift`, `Hip Hinge`, their aliases, and `/\bromanian\b/i` for the
library names the map does not spell out. `four-lifts-beside-ovr-2026-10-05.test.ts` pins the
outcome rather than the mechanism.

### A 61CM BOX JUMP REPORTED 238.4CM

**`client/src/lib/jump-tracking.ts`, `bestJumpHeightCm` / `repsForSetBest`.** The worst single
number in the export, and the information to avoid it was already computed.

`boxRise.netRisesCm` on Box Jump set 1, seven reps for a five-rep set:

```
[70.6, 71.5, 2.4, 71.7, 70.3, 67.5, 265.5]
```

Five of them agree to 1.6cm -- a **2.3% spread**, which is the box ruler working well. The 2.4
and the 265.5 each follow a `baseline_reanchored` event in `jumpEvents` (-42.4cm and -70.0cm
respectively), so each was measured from a baseline that had walked off. **Both were already
flagged** by `summarizeJumpSet`'s own `outlierAgainstSet` check -- 97% and 276% off the median
against a 35% threshold -- and `rep.likelyTrackingGlitch` was set on both.

`const bestJumpHeightCm = Math.max(...reps.map(r => r.jumpHeightCm))` did not read the flag, so
the set's headline number was the single worst rep it had. With the flagged reps out the set
reads 71.7 before `boxRise`'s 1.173 correction and **61.1cm after it, against the 61cm box.**
`bestHorizontalDistanceCm` (76.1cm of forward travel on a box jump), `bestBoxClearanceCm` and
the RSI were the same line and are fixed with it.

**This withholds nothing** (Rule #1): `repsForSetBest` falls back to every rep when every rep is
flagged, every rep keeps its row in `repBreakdown` with its flag, and the full rise list stays in
`trackingDiagnostics.boxRise`. It is choosing a representative statistic, which is exactly what
build 577 did for the bar's peak velocity (`MAX_PEAK_TO_MEAN_RATIO`) after one rep's spike became
a set's headline. The same shape has now been found twice; the next place to look for it is any
other set-level `Math.max` over reps.

The two older box jumps in the export read 45.5 and 46.0 against the same box (-25%) and are
618-era takes with `body3DFrameCount: 0` on one of them -- the regression above. The 620 take is
the only one worth reading, and the five clean reps in it are the best box-jump evidence so far.

### The ankle 3D ruler ran, and came back honest

**`client/src/lib/ankle-3d-ruler.ts`.** First take where it could run at all (619 fixed the 3D
pose). `ankle3D` on Box Jump set 1: `outcome: "no_second_level"`, `framesAtFloor: 1`,
`framesAtBox: 2`, `framesUsed: 22`. With 25 3D frames across a 23-second six-rep set there are
simply not enough frames standing still at either level to separate them, and it said so instead
of inventing a step. That is the right failure.

Worth noting beside it: the same blob's `twoDRiseCm` is **60.2 against a typed 61** -- the 2D
ankle rise is within 1.3%. The 3D ruler's problem is frame COUNT, not geometry, and the lever is
the 3D stride on a box set rather than anything in the ruler.

### KNOWN, MEASURED, AND DELIBERATELY NOT FIXED: the shoulder ruler reads high on every take

**`client/src/lib/pose-tracking.ts`, `BIACROMIAL_HEIGHT_FRACTION`.** Written down so the next
session does not rediscover it and act on it.

Against the median of the other candidates on the same take, `shoulder_width` was the HIGHEST
candidate on **19 of 19** captures in this export -- median **1.29x**, range 1.05 to 1.86. That
is a bias, not noise, and it carries 44.4% of the blend weight at an uncertainty of 0.1.

There is a mechanism and it is measurable. `BIACROMIAL_HEIGHT_FRACTION` is 0.23, the adult
anatomical biacromial breadth -- but the pixel span it divides is measured between **Vision's
shoulder landmarks, which sit inboard of the acromia.** The 3D skeleton measures that span
directly: across fifteen captures its median is **0.1934 of stature** (0.188-0.202 on the six
standing lifts; the press and bench read 0.14-0.17, where the shoulders genuinely are rotated).
0.23 / 0.1934 = **1.19x**, most of the 1.29 observed; the remainder is foreshortening, which
only ever adds.

**And nothing was changed, because acting on it alone makes the numbers worse.** Sweeping the
fraction through the real blend with the real candidate lists:

| fraction | squat vs sensor | RDL vs sensor | worst |
|---|---|---|---|
| **0.23** | +6.0% | -7.0% | **7.0%** |
| 0.22 | +3.6% | -8.9% | 8.9% |
| 0.21 | +1.1% | -10.9% | 10.9% |
| 0.205 | -0.1% | -11.9% | 11.9% |
| 0.195 (the measured value) | -2.5% | -13.8% | 13.8% |

The shoulder ruler's high bias has been **compensating** for the RDL's height ruler being 16%
low. Correct the fraction and the hinge at the same time and the RDL goes from -7.0% to -13.8%;
fix the hinge alone and it goes to 0.0%. So the hinge is the change that belongs, and the
fraction cannot be refitted until a pairing exists where it is the error rather than the
counterweight -- which means a standing lift, with the hinge fix already in, read against the
sensor. **That is the thing to look for in the next export.** Pinned as a deliberate
non-change in `four-lifts-beside-ovr-2026-10-05.test.ts`.

### Also read, not acted on

- **`depth` carries `weightPct: 0` on both set-1 barbell lifts.** It is collapsed into `body_3d`
  before the vote (two readings from one sensor are one vote, Rule #3, build 578), so a zero
  there is the collapse working, not the ruler being ignored. Worth saying because it reads like
  a silenced sensor in the export and is not one.
- **The plate scale is still unusable where it votes.** Pendlay Row set 1: `plate` 1.307 against
  `shoulder_width` 4.750, with `measured: 344px` in a 720-wide frame -- half the image is not a
  plate. Barbell Shoulder Press set 1: `plate` 2.105, `measured: 214px`, `scaleCorroborated:
  false`. The lone-uncorroborated-plate rule (594) kept both out of the blend, which is why the
  row's set 1 still landed near its height/depth cluster. The detector is finding the barbell far
  more often now and what it hands back is not yet a ruler; that is the labelling work, not a
  constant.
- **The RDL's own sets disagree with each other** (60.0 / 54.6 / 67.9 cm, means 0.87 / 0.58 /
  0.83). Only set 1 is on build 620 and only set 1 has a sensor read, so the spread is not
  attributable yet. Flagged for the next pairing.

## Four lifts beside OVR, 2026-10-04 (read 2026-10-05)

Scott filmed four sets with the OVR on the bar. His mapping, because the OVR has no entry for
two of them: "Back squat is back squat, jump squat is box jump, clean is med ball throw, and
deadlift is the rdl, ovr doesn't have those standard in their unit, so I just chose a
different path."

**Only three of the four reached the server.** The Medicine Ball Rotational Throw is absent
from `/api/admin/tracking-report/captures/recent` entirely (the twenty-capture window holds
seq 1-3 from that night and then jumps back to 2026-10-01). Scott's own guess was the length
of the take. It is not a cap: `av-medball-tracker-dialog.tsx` has no `MAX_RECORDING_MS` (only
sprint and horizontal load do), and all sixteen of its exits call `onCapture`, so the dialog
did not refuse it. What length DOES do is make the body bigger, which is the case
`client/src/lib/pending-log-files.ts` exists for. The answer is in the debug console's
`logDebug("SAVE", ...)` lines for that take, and nowhere else.

### What the three captures measured

| | Forge | OVR | ratio |
|---|---|---|---|
| Back Squat 135x5, mean velocity | 0.93 | 0.83 m/s | **+12%** |
| Back Squat, peak velocity | 1.26 | 1.23 m/s | +2% |
| Back Squat, range of motion | 68.0 | 73.9 cm | **0.920** |
| Back Squat, mean power | 556 | 503 W | +11% |
| RDL 135x5, mean velocity | 0.71 | 0.92 m/s | **-23%** |
| RDL, peak velocity | 1.21 | 1.60 m/s | -24% |
| RDL, range of motion | 54.7 | 59.4 cm | **0.921** |
| Box Jump, height | 44 cm | cleared a 24in (61cm) box | **-28%** |

**Scott's instruction was "we need to calibrate these numbers down", and the evidence does not
support it.** Range of motion reads LOW on both barbell lifts, the whole RDL reads low, and the
box jump reads 28% low. The only thing reading high is squat mean velocity and the mean power
derived from it, and that one is a definition difference rather than an error. A global
downward correction would make three of the four comparisons worse.

### Finding 1: range of motion is 8% low on both lifts, and it is one scale error

0.920 and 0.921 agree to one part in a thousand. `reconcileScaleEstimates`
(`client/src/lib/pose-tracking.ts`) returned a metres-per-unit about 8% small on both takes,
and both reported `scaleCorroborated: true` -- the blend was agreeing with itself while being
wrong together.

The candidate lists say where it went. On the Back Squat the blend chose 3.655e-3 and the
scale the sensor requires is 3.973e-3; the `body_3d:upperArm:reference_corrected:in_plane`
candidate read **3.970e-3**, within 0.1% of the sensor. On the RDL the blend chose 3.433e-3
against a required 3.728e-3, and the mean of its `body_3d:femur` (3.388e-3) and `depth`
(4.113e-3) candidates is 3.751e-3, within 0.6%. On both takes `height` was the LOWEST
candidate present (3.381e-3 and 3.275e-3) and the chosen number sits beside it.

So the shape of the fault is that the blend is weighted toward a ruler that reads low --
but **the weights were not in the export**, so which one cannot be stated from this session's
evidence. That is fixed in the same change (see below) rather than guessed at here. Do not
apply a x1.086 constant: it would paper over whichever ruler is biased and would be wrong
again the moment the weights move.

- `plateRejectedAgainstGrip` behaved correctly on both. The RDL's plate candidate was
  1.693e-3, less than half every other witness, and `scalesRejectedAsImplausible` caught it
  (`impliedHeightIn: 37.6`) before anything was ranked -- which is why `scaleOutliers` came
  back `[]`. The squat's plate was rejected on `size_vs_grip`, `aspect_ratio` and
  `too_large_for_a_plate`. Neither rejection is the 8%.

### Finding 2: the squat's +12% mean velocity is `trimPhaseToDrive`, not an error

A +12% mean against a +2% peak is the signature of `DRIVE_ONSET_FRACTION` (0.07, build 579):
Forge reports the mean over the DRIVE and the OVR reports it over the whole concentric, so
Forge's mean is higher by construction while the peaks agree. Leave it alone, and stop
reading squat mean velocity as a disagreement with the sensor.

### Finding 3: the RDL's -23% is the live path, undersampled, on a head-on take

Two things in `trackingDiagnostics.recording` that were not being read before:

- **The RDL ran on the live path and the squat fell back to the file path.** The squat's
  `liveFallbackReason` is `coverage=0.84 dropRate=3.002 maxGap=0.48s`; the RDL's
  `liveCoverage` was 0.864 and it passed. A hair's difference in coverage put the two lifts
  through two different pipelines, and the one that stayed live is the one whose numbers are
  wrong.
- **`liveDropRate` was 2.98 on the RDL and 2.05 on the box jump.** Three frames dropped for
  every frame processed: 585 frames over 22.6 seconds is about 26 retained from a ~104fps
  capture. The RDL's per-rep ranges came back 56 / 53.2 / 69 / 59.1 / 36 cm against the OVR's
  steady 58-61, which is what `splitMergedPhases` and `isImplausiblyFast`
  (`client/src/lib/pose-tracking.ts`) produce when they are fed a quarter of the frames -- one
  rep merged with its neighbour's tail, one cut short.
- **The RDL was filmed head-on** (`cameraView.subjectFacing: "facing_camera"`, grip axis 40.5
  degrees off the image vertical, against 4.4 on the squat). A hinge filmed head-on puts the
  bar's forward travel straight down the lens. That is a known ceiling, not a fault, and it is
  NOT a reason to say anything to the athlete about where he stood (Rule #1).

The work this points at is the live path's drop rate, not a velocity constant. `axisSource`
came back `gravity` on both barbell lifts, which is correct and is not the problem.

### Finding 4: the box jump told him he missed the box. Fixed.

`boxClearanceCm` came back -10.3 and -6.9 and `av-jump-tracker-dialog.tsx` said "Did not clear
the box, feet peaked 6.9 cm below the top". He cleared a 24 inch box; the jump height on that
same take read 44cm against the 61cm the box required, so the clearance was negative for the
same reason the height was low. The existing plausibility guard cannot catch it, because 6.9cm
IS physically possible -- it just is not what happened.

"Cleared it by N" is a measurement; "did not clear it" is a statement about the athlete's
performance, and this pipeline is not calibrated well enough to make one. The warning toast is
removed. The number still rides on `repBreakdown` to the admin tracking report, which is where
a finding of this kind belongs and nowhere else.

### Added to the export in the same change

`scaleCandidates` now carries `uncertainty` and `weightPct` per candidate
(`reconcileScaleEstimates` returns the per-voter weights, `av-bar-tracker-dialog.tsx` attaches
them, `shared/schema.ts` declares them so the zod parse cannot strip them, and
`server/tracking-report.ts` prints them on the "Scale sources" line). Without them Finding 1
cannot be attributed to a ruler, and the next pairing would hit the same wall.

## Four lifts beside OVR on build 618, 2026-10-05 (OVR side recorded; Forge side pending)

Scott refilmed the same four lifts on build 618 (`aba3cdf0`). The OVR screenshots are below as
ground truth. **The Forge side of this comparison is not in yet** -- it needs the diagnostics
export (`/api/admin/tracking-report/captures/recent`), and nothing here is a comparison until
it arrives.

**What build 618 actually carries**, because it decides what this pairing can and cannot test.
618 was cut from `aba3cdf0`, which is BEFORE the Rule #5 tracker audit (`40a49804`) and before
the accuracy batch (`cff85511`). So 618 has:

- the height ruler refit, `HEIGHT_RULER_UNCERTAINTY` 0.05 -> 0.1 (the one thing this pairing is
  really a test of: range of motion should move from -8% to about +1%);
- the box ruler always running and reporting an `outcome` instead of a bare null;
- the 3D ankle ruler (`ankle3D` in the jump's diagnostics);
- the 3D/hand-pose frame collision fix and `liveMissRate`;
- trace shedding and the 413 rules.

618 does NOT have: the lowered detection confidence floor, the static-decoy rule, the source-gap
verdict, scale drift, the per-tracker strides, the swing's rulers or `rotation3D`. **So this
pairing cannot say anything about the object detector.** It tests the scale refit and the two
new jump witnesses, and nothing else.

### OVR ground truth, Oct 05

Scott's exclusions, in his words: "Disregard set 2, I recorded the whole thing on 616 not 618,
also disregard the very small numbers, those are setup numbers on the OVR, also disregard the
.85 on the deadlifts, also a setup number."

**BACK SQUAT, 135lb x 5** (ROM in inches as the OVR reports it; cm converted)

| | Avg m/s | Peak m/s | ROM in | ROM cm | Avg W | Peak W | TPV s |
|---|---|---|---|---|---|---|---|
| Set 1 | 0.83 | 1.23 | 29.1 | 73.9 | 503 | 741 | 0.59 |
| Set 3 | 0.89 | 1.34 | 29.1 | 73.9 | 535 | 804 | 0.56 |

Set 3's per-rep ROM: 27.9, 28.7, 29.1, 28.9, 31.0 in. Set 3 EAI 2.40.
**29.1 in / 73.9 cm on both sets, and the same 73.9 the 2026-10-04 squat gave** -- the sensor is
repeatable across days, which is what makes it usable as ground truth at all.

**JUMP SQUAT (Scott's stand-in for the box jump), 1lb x 6**

Set 3's rows, with the 0.39 / 0.63 / 36.0 opening row excluded as an OVR setup number:
1.45/2.85/27.2, 1.38/2.82/27.0, 1.40/2.42/25.7, 1.37/2.56/25.8, 1.33/2.42/25.4.
Excluding that setup row the five real jumps average **1.39 m/s, peak 2.61 m/s, ROM 26.2 in
(66.6 cm)**. The on-screen set summary of 1.22 / 2.27 / 27.8 INCLUDES the setup row and is
therefore not the number to compare against.

**CLEAN (Scott's stand-in for the med ball throw), 12lb x 12**

Set 3 summary 2.29 / 5.82 / 53.0 in / 122 W / 310 W / 0.38, over twelve rows of which two are
setup (0.83/1.76/49.5 and 0.68/1.02/18.7). The ten real throws run 2.17-3.02 m/s average and
5.91-7.27 m/s peak, ROM 53.0-59.8 in.

**RDL:** Scott excluded a 0.85 as a setup number; the deadlift screenshot is not in this batch.

### What to check the moment the export lands

1. **Range of motion on the squat.** The sensor says 73.9 cm. On 10-04 Forge said 68.0 (0.920).
   `HEIGHT_RULER_UNCERTAINTY` 0.1 predicts about 74.8 (+1.2%). If it lands there the refit is
   confirmed; if it is still near 68 the refit did not reach the build or the blend is being
   driven by something the 10-04 candidate list did not contain.
2. **`trackingDiagnostics.calibration.scaleCandidates[].weightPct`.** New in 617 and the whole
   point of it: it says which ruler the blend actually followed, which 10-04 could not.
3. **`trackingDiagnostics.ankle3D` on the jump.** `outcome: "measured"` with a `stepM` near the
   box height is the first evidence the 3D ankle ruler works at all; any other `outcome` names
   which branch it took.
4. **`trackingDiagnostics.boxRise.outcome` on the jump.** The 10-04 take returned a bare null.
   `too_few_box_reps` with the per-rep `netRisesCm` would confirm the landing is being assigned
   to the floor rather than the box top -- Scott's "it thinks I'm doing a broad jump".
5. **Whether the med ball throw saved this time.** It was destroyed by its own size on 10-04;
   618 carries the trace shedding and the 413 rules that should make that impossible.

## The posture sweep, and what is actually shared between lifts, 2026-10-06

Scott, after the second bench of the day read -43.2% where the first had read +0.9%: "does our
camera system share everything with every lift? Or does each lift get its own 'camera system' so
bench and squat are different" / "Or whether a fix for squat screws up bench because they are
different" / "audit the posture table, keep it as is right now as far as numbers, but make sure
each lift that we are recording has its own numbers so when we calibrate one lift it isn't
screwing up others."

**The answer, stated plainly: one code path, per-lift VALUES.** There is no per-lift camera
system. Eight trackers exist (bar, jump, med ball, kettlebell swing, golf/bat swing, sprint,
mechanics, horizontal load) and bench, squat, row and press are all the SAME tracker -- the bar
tracker, `client/src/lib/bar-tracking.ts`. What differs between them is a handful of values
looked up from the exercise's name:

| Looked up by exercise | Where | What it decides |
|---|---|---|
| `postureForExercise` | `exercise-camera-profile.ts` | Whether the HEIGHT ruler may vote at all (standing and hanging yes; seated, lying, supported, bent_over no) |
| `romBucketForExercise` | same file | Which `MIN_ROM_FRACTION_OF_HEIGHT` entry gates a rep |
| `TRAVEL_ONSET_MARGIN_BY_ROM_KIND_M` | `bar-tracking.ts` | How far the bar must move before travel counts |
| `firstMoveForExercise` | `exercise-camera-profile.ts` | Whether the first phase of a rep is the concentric or the eccentric |
| `expectedCameraView`, `filmGuidanceForExercise` | same file | What is DESCRIBED before recording (never after -- Rule #1) |
| `movementProfiles` row | DB | Form-fault thresholds, jump outlier percent, position scale correction |

**Everything else is shared by every lift**, and this is the part to keep in mind before fitting
a constant: `reconcileScaleEstimates` and all eight ruler uncertainties, `HEIGHT_RULER_UNCERTAINTY`,
`BIACROMIAL_HEIGHT_FRACTION`, the count-trim oddness scorer and `MAX_COUNT_TRIM_PER_EDGE`,
`MAX_PEAK_TO_MEAN_RATIO`, `DRIVE_ONSET_FRACTION`, the plausibility gates, the arbiter's grip-width
threshold, and the segmenter itself. **So yes: a constant fitted on the squat moves the bench.**
That is exactly what the 2026-10-06 bench fix demonstrated in the other direction -- the
`concSpeed` term was added for a bench un-rack and had to be checked against set 10 (a bench) and
against the squat and RDL before the cap could go to 4.

The only safe way to make a lift its own is to make the thing that differs a LOOKUP, not a
constant. Posture is the model for that: it is per-lift by construction, and the hinge fix on
2026-10-05 took the RDL from -7.0% to 0.0% while leaving the Back Squat's number bit-identical.

### What the sweep found

All 413 library exercises run through `postureForExercise`. (A correction to this section's first
version, from Scott the same day: only **54** of the 413 can actually be filmed --
`CANONICAL_VIDEO_ELIGIBLE_NAMES` in `server/seed.ts`, enforced by `exercises.videoEligible` and
`resolveVideoCheckEnabled`, because video storage scales with how many distinct exercises are
eligible. `VideoTrackingToggle` excludes nothing, which is what made "all 413 are filmable" look
true; the gate is the column, not the control. **None of the twenty-two below is on that list**,
so the sweep is a correctness fix against the day one becomes eligible, not a change to a number
anyone can produce today -- and the per-lift/shared map above is unaffected, since it is about
which constants are shared, not about how many lifts reach them.) Before: standing 308, lying 62, seated 22, bent_over 14,
supported 5, hanging 2. **Twenty-two of the 308 were not standing.** They were reaching the
default because `postureForExercise` falls through to "standing" for anything it does not
recognise, and the patterns are a list of spellings:

- **Face-down on a bench or in a plank, resolving standing:** Seal Row, Spider Curl, Frog Pump,
  Renegade Row (and the two combinations that contain it), Stir the Pot, McGill Curl-Up. The
  `plank` pattern exists; none of these names says plank.
- **Hinged, resolving standing:** Bent-Over Dumbbell Rear Delt Raise (the bent-over pattern
  required the word "row" after it), Cable Pull-Through, Jefferson Curl, Dumbbell and Cable
  Kickback, Single-Leg RDL to Row, Suitcase Deadlift to Row.
- **Seated with the chest on a pad, resolving standing:** Machine Row, Pec Deck.
- **From the knees or a hang, resolving standing:** Toes-to-Bar, Nordic Hamstring Curl, Adductor
  Rock Back, Dead Hang (which is the one case where moving off standing changes NOTHING -- a hang
  is one straight line and "hanging" allows the height ruler too).

Each is a label, not a number. **No constant moved in this change** and
`the-posture-sweep-2026-10-06.test.ts` pins both halves: the twenty-two, and the ten
sensor-paired lifts resolving exactly as they did before (Back Squat standing, Bench lying,
Pendlay Row and Romanian Deadlift bent_over, Barbell Shoulder Press standing, Box Jump standing),
plus the five deadlift variants that stay standing on purpose.

### What the sweep does NOT explain

**The 40% bench spike is not a posture problem and not a code change.** Both 10-06 benches ran on
the SAME build in the SAME session minutes apart -- +0.9% then -43.2% -- so nothing in the repo
can account for the difference, and on the second set all three rulers read ~40% low TOGETHER,
which also rules out the blend picking a bad voter. That remains open and is the thing to look for
in the 624 export.

The tracker distribution, for the record: of 413 exercises, 377 resolve to the bar tracker, 20 to
jump, 9 to med ball, 5 to horizontal load, 2 to kettlebell swing. Sprint and mechanics are in the
SKILL library and are not among the 413.

### The filmable 54, audited the same day

Every one of them resolves a posture, and every bar-tracked one has a ROM bucket, a first move and
film guidance -- `every-filmable-lift-is-profiled.test.ts` asserts it, because a lift added to the
canonical list with no entry in those tables falls silently through to the defaults (posture
"standing", `DEFAULT_MIN_ROM_FRACTION`) and nothing on the take says which numbers came from a
table and which from a fallback.

Breakdown: 46 bar-tracked (22 strength, 24 Olympic) and 8 jump-tracked. The eight jumps read none
of the bar-path profile -- `jump-tracking.ts` does not ask for it -- and are listed explicitly in
that test rather than detected, so a new jump lift has to be added deliberately.

Postures across the 54: standing 46, bent_over 5 (the four rows and the Romanian deadlift), lying
3 (the four bench variants and the hip thrust). That is the whole blast radius of the hinge and
lying rules on anything that can currently be filmed.

**One gap, recorded rather than filled: Hip Thrust has no ROM bucket.** Its rep gate is
`DEFAULT_MIN_ROM_FRACTION`, which may well be right for a short-travel thrust, but no hip thrust
has been filmed beside the sensor and Scott's instruction on the sweep was to leave the numbers
alone. `NO_ROM_BUCKET_YET` in that test is the list, and it shrinks when one is measured.

## One set of numbers per filmable thing, 2026-10-06 (270 records)

Scott, after being told that bench and squat share one code path and that a constant fitted on
one moves the other: "give each 54 exercises, and while you're at it all of the speed/agility,
and skills that can be filmed too, I don't know that number, but every single thing that can be
filmed needs its own system, because again, if we're testing let's say a 40 yard dash, it
shouldn't change any bench press numbers." Then, on what the numbers start as: "Don't change the
numbers that are already there, just make sure they are their own separate individual numbers" /
"So copy and paste."

**The number he did not know is 216.** 54 filmable exercises plus 216 filmable skill drills =
**270 identities**, each with its own record in `shared/camera-tunables-by-lift.ts`.

### What is now per-lift

Twelve constants, every one of them a number a sensor comparison has moved or could move:
`minRomFractionOfHeight`, `maxRomFractionOfHeight`, `travelOnsetMarginM`, `maxPeakToMeanRatio`,
`driveOnsetFraction`, `maxDeviationFractionOfHeight`, `maxCountTrimPerEdge`,
`minCountTrimOddness`, `heightRulerUncertainty`, `depthRulerBias`, `depthRulerUncertainty`,
`ankle3DRulerUncertainty`.

`cameraTunablesFor(name, romBucket)` returns a FRESH record every call, plus a `sources` map
saying for each number whether it is the shared starting value, a rom-bucket value, or one
FITTED on this lift. `summarizeTrackedSet` takes the record as its last argument and reads every
one of those constants off it; `implausibleRangeOfMotion` and `implausibleBarPathDeviation` take
it too. `av-bar-tracker-dialog.tsx` resolves it once per take from the exercise's name.

### Why a factory and not 270 hand-typed blocks

"Copy and paste" is the semantics, and the semantics is what was built: one independent,
separately writable record per identity, with nothing shared between them at read time. Typing
the same twelve numbers out 270 times would be ~4,000 lines nobody can review, and the first typo
in it would be a per-lift calibration nobody intended -- the exact failure this is meant to
prevent. The values live in one place to read rather than 270 places to compare, and a fitted
number is a one-line override beside the lift's name, which is the line a reviewer actually needs
to see.

### What is deliberately NOT per-lift

The plausibility gates (a frame implying an impossible velocity), the occlusion windows and the
arbiter's grip-width threshold. Those are statements about physics and about the camera, not
about the lift, and splitting them 270 ways would mean 270 uncalibrated guesses where today there
is one considered number. Rule #3 applies to constants as much as to sensors: a number nobody can
fit is not improved by having more copies of it.

### Nothing moved, and it is proved three ways

- `camera-tunables-are-a-copy.test.ts` asserts every value in the registry against the constant
  it was copied from (the originals are now exported from `bar-tracking.ts` for exactly this, the
  same "change one, change both" rule as the Swift arbiter port). A value edited in one place and
  not the other fails rather than drifting.
- The whole suite, including the four OVR fixture comparisons and the 20-capture replay corpus
  (`count-trim-never-empties-a-set.test.ts`), is green and unchanged -- 326 files, 3,602 tests.
- `every-filmable-thing-has-its-own-numbers.test.ts` resolves all 270, asserts no two share a
  record and none is the frozen template, and scribbles on one to assert the other 269 are
  untouched. Scott's own example is an assertion by name: **A 40-YARD DASH CALIBRATION DOES NOT
  REACH THE BENCH PRESS.**

`FITTED_OVERRIDES` is **empty**, and the test fails if an entry appears. That is the correct state
today: not one constant in this pipeline has ever been fitted on a single lift in isolation --
the RDL, the box jump and the bench were all fixed by changing a LABEL or a RULE, and the 10-06
bias sweep is on the record as evidence against fitting blind. The registry is the machinery for
doing it safely when a sensor-paired take justifies it; it is not permission to start guessing.

### The gates are split too, 2026-10-06 (and one of them is only half-split)

Scott, on the first version leaving the plausibility gates shared: "Split those too, every single
thing should be the same but separate, if we change the gate on med ball throws it might change
the gate on a golf swing and yes they are similar but very different."

**He is right, and the argument for leaving them shared was wrong in a way worth writing down.**
The claim was that a gate describes physics and the camera rather than the lift. But a gate is
only "physics" once you have already fixed WHICH movement you are talking about: 3 m/s is
impossible for a bar and ordinary for a thrown med ball; 15 m/s is a sane ceiling for a grip on a
golf club and nonsense for a kettlebell. The constants were in fact ALREADY per-tracker for
exactly that reason -- they just shared one value across every lift inside a tracker, so 46 bar
lifts shared one number and the 8 jumps shared another.

Eleven more fields, each copied from the tracker's own constant: `maxPlausibleSpeedMps`
(bar 3 / kb 8 / golf and bat 15 / mechanics 20 / med ball 25), `maxPlausibleAccelG`,
`maxPlausibleVelocityChangePct`, `minTrackingConfidence`, the two occlusion windows, and
overwatch's `maxLockDistanceInYardsticks`, `maxPlateAspectRatio`, `maxPlateSizeInYardsticks`,
`maxYardstickDeviationRatio`. `GATES_BY_TRACKER` holds each tracker's values and
`cameraTunablesFor(identity, romBucket, tracker)` copies them into the identity's own record,
tagging each `"tracker"` in the sources map. `robustPeakSpeed`, `plausibleMean` and
`rejectImplausibleAccelerationSpikes` now take their gate as a parameter, defaulted to the
constant, so every existing caller is unchanged and `summarizeTrackedSet` passes the record's.

**ONE IS ONLY HALF-SPLIT, AND THAT IS RECORDED RATHER THAN HIDDEN: overwatch's four gates.**
Overwatch has to act mid-clip, so it runs natively (`AvTrackerArbiter`), and the native side is
handed a tracking MODE, not a tunables record. The four are per-lift on the TypeScript side today
-- which is what the replay harness and every test read -- and the Swift copy keeps the shared
default until the record is plumbed through the plugin. `tracker-arbiter.test.ts` compares Swift
against the DEFAULT, so the two cannot drift on the value they do share. **A fitted per-lift
arbiter number would be inert on the phone until that plumbing lands, so do not fit one before
then: it would read as applied and not be.** That plumbing is the next piece of this work and is
an `ios/` change, which under Rule #3 means naming the sensor it touches -- it touches none, it
only changes which number overwatch compares against, and it removes nothing.

Still green and still bit-identical: 326 files, 3,602 tests, the four OVR fixtures and the
20-capture replay corpus included. The new assertion carries his example by name: **A MED BALL
GATE AND A GOLF SWING GATE ARE THE SAME KIND OF THING AND NOT THE SAME NUMBER.**

## Three lifts beside OVR, build 625, 2026-10-06 (second session)

Scott filmed bench, Pendlay row and barbell shoulder press on 625 and sent the export plus the
OVR screens. Camera roll was between **-0.7 and -3.4 degrees on all twelve takes** -- the phone
was level on every one. That single fact decides two of the three findings below.

| Set 3 | Forge mean | OVR | | Forge ROM | OVR | |
|---|---|---|---|---|---|---|
| Barbell Shoulder Press | 0.98 | 0.88 | **+11.4%** | 69.7cm | 64.0 | **+8.9%** |
| Pendlay Row | 1.24 | 1.02 | **+21.6%** | 42.6cm | 54.6 | **-22.0%** |
| Bench Press | 1.13 | 0.65 | **+73.8%** | 44.0cm | 37.8 | **+16.3%** |

### THE MEAN DIVIDED ONE WINDOW'S DISTANCE BY ANOTHER WINDOW'S TIME

The bench is the finding, and it is not scale. **A scale error moves distance and velocity by
the same factor**; this take's velocity error is four and a half times its distance error. So the
clock was wrong, and the rep rows say exactly how: bench rep 3 reported **27.0cm in 0.13
seconds** (2.29 m/s, on a 135lb bench whose every sensor rep sat between 0.63 and 0.73), rep 8
77.0cm in 0.33s, and Pendlay row rep 3 51.8cm in 0.13s.

One line in `summarizeTrackedSet` did it:

```
const romM = Math.abs(ySmoothed[phase.endIdx] - ySmoothed[phase.startIdx]);   // WHOLE phase
const mean = romM / driveDuration;                                            // DRIVE window
```

`trimPhaseToDrive` deliberately cuts the slow start and finish off the phase, so the drive window
is a strict SUBSET of it -- and the whole rep's distance was being credited to only the fast
part's time. On a clean rep the two windows nearly coincide and the error is small, which is why
the 10-06 morning bench read +0.9% on range of motion and still +15.7% on the mean and nobody
separated the two. Where the trim bites hard -- one glitch frame lifts the rep's peak, the
threshold is a FRACTION of that peak, so the window collapses -- it is unbounded.

Fixed by measuring the distance over the window the time is measured over (`driveRomM`). The
REPORTED range of motion is untouched and stays the whole phase: that is the rep's real travel and
it is the number already measuring correctly. Two windows, two jobs -- the split this function
already makes for the travel window; the mean was the one number reading across both. No constant
was fitted. Replayed on the export it takes the bench from +73.8% to +61.5% and kills the 2.29 and
2.73 rep spikes; the remaining gap is the segmenter (the harness returns 7 reps to the device's 9
on that take, the known replay divergence), which is the next thing to look at.

### "BAR TILTED ~28 DEGREES" WAS THE CAMERA ANGLE, AND NOW IT KNOWS WHERE DOWN IS

Scott, on the fault: "this is the angle I filmed at, all camera systems need to be using gravity
adjust to reference what down is, so weird angles down spawn a wrong tilt or shift number."

Right, and the export says which half of it gravity fixes. Two rotations put a level bar on a
slant in frame:

- **ROLL** -- the phone turned. Every line in the image turns with it, so the bar against gravity
  is the image angle MINUS the roll. CoreMotion measures it per take. **Now subtracted**, which is
  the fix as asked. It is also, on this session, worth almost nothing: the roll never exceeded
  3.4 degrees.
- **PERSPECTIVE** -- the phone off to one side. The near plate sits lower and larger in frame than
  the far one and the wrist-to-wrist line rotates with the viewing geometry. **This is all of
  Scott's 28 degrees.** `gripAxisFromVerticalDeg` on the nine barbell takes read 9.9, 11, 15.8,
  17.7, 19.4, 23.8, 33.3, 39.7 and 52.6 -- on a level phone, so none of it is roll. Set 9 beside
  the OVR (build 575) is the controlled case: phone upright, bar going straight up and down, grip
  line 28 degrees off square.

Gravity cannot undo perspective, so the COACHING CLAIM stands down instead: when the phone was
level and the viewing geometry alone rotates the grip line by more than the amount this fault
calls a problem, the fault cannot tell the two apart and does not speak. The threshold is the
FAULT'S OWN (`barTiltMaxDeg`), floored at `MIN_PERSPECTIVE_GRIP_ROTATION_DEG` -- not a number of
its own, so it tracks whatever the fault is set to.

**Rule #1, as always: one sentence is withheld, nothing else.** The tilt readings, the trace, the
range of motion and every other fault are written exactly as before, and
`the-tilt-fault-knows-where-down-is.test.ts` asserts the drift fault still fires on the same take.

### The three loose ends, chased the same session

Scott: "Fix those 3 things why did you leave them? Every calibration needs to include every fix
necessary or else we are testing useless data." Right -- a build that ships with a known cause
unfixed produces a session nobody can attribute. All three were the same two bugs.

**THE SHOULDER RULER WAS TRUSTED TWICE AS MUCH AS IT EARNS, AND IT CARRIED 80% OF THE BLEND.**
`BIACROMIAL_TOLERANCE_FRACTION` was 0.1, set from how much biacromial-to-height varies BETWEEN
PEOPLE. That is a real uncertainty and the wrong quantity: for one athlete filmed six times in an
afternoon the between-person term is a constant BIAS, and what sets the weight is the ruler's own
MEASUREMENT NOISE. That is measurable with no sensor -- within a session the true scale barely
moves, so the spread of a ruler's implied scale across takes IS its noise:

| ruler | measured spread | uncertainty used | |
|---|---|---|---|
| height | 5.3% | 0.1 | about right |
| body_3d | 11.8% | 0.2 | about right |
| **shoulder_width** | **12.0%** | **0.1** | **4x the weight on identical noise** |
| depth | 24.8% | 0.2 | optimistic, and it gets 0% weight anyway |

Inverse variance squares the ratio, so shoulder_width carried **80% of the entire blend on every
lying or bent-over lift**, where the height ruler is absent -- and both of the session's scale
errors followed it off in opposite directions. 0.1 -> 0.2.

**This CORRECTS the 10-06 morning note**, which read shoulder_width's low BIAS (+5.5% median, the
least biased of the four) as a reason to leave its uncertainty alone. Bias and variance are
different numbers and the blend needs the second.

**THE SET'S RANGE OF MOTION WAS A MEAN OVER EVERY REP, FRAGMENTS INCLUDED.** The row's per-rep
range read 19, 33, 52, 37, 34, 49, 58, 52, 49 -- five reps between 49 and 58 against a sensor
saying 50 to 60, plus four fragments the segmenter split. The mean of all nine is 42.6; the mean
of the ones that agree is 49.5. **The set's number was dragged below every honest rep in it by
reps the pipeline could already tell were broken.** Third time this shape has been found (build
577's peak bound, build 621's `repsForSetBest`), and this file's own note said to go looking for
any other set-level statistic over reps already identifiable as wrong. A mean is one.

`setRangeOfMotionCm` uses `repConsistency`'s own rule -- the same median and the same
`REP_ROM_OUTLIER_FRACTION` the diagnostics already report the set by, so the number on the card
and the flag beside it cannot disagree -- and falls back to every rep when none agrees (Rule #1).

**It is the MEAN of the survivors, not the median, and a sensor-paired set decided that.** The
first version took the median and set 8 beside the OVR went from within 1% of the sensor's range
of motion to 10.5% under it: an honest set's reps are not symmetric about their middle, and the
mean of the real ones is what the sensor's number matches. Dropping the fragments is the whole
fix; swapping the estimator too was a second change and the wrong one.

### What the three fixes do, measured

Computed from the device's own rep rows and scale candidates (the replay harness cannot re-derive
device scale from a stored trace -- `STORED_TRACE_ALONG_AXIS`):

| Set 3, range of motion | before | after | sensor |
|---|---|---|---|
| Barbell Shoulder Press | +8.9% | **-2.0%** | 64.0cm |
| Bench Press | +16.4% | **+2.8%** | 37.8cm |
| Pendlay Row | -22.0% | **-12.6%** | 54.6cm |

Median absolute error 16.4% -> 2.8%. **Bench set 2's -43% is the same shoulder-ruler story read
the other way**: its shoulder span measured 120.2px against 95.7 and 96.1 on the sets either side,
the agreement cut dropped it as the outlier, and body_3d was left holding 100% of the weight
alone -- a lone uncorroborated ruler, which is Rule #5's complaint exactly. With shoulder_width's
weight halved the cut has less to overturn.

**The rep count is NOT separately fixed and is not separately broken**: the three sets that read 9
against 10 logged are the three carrying the window bug's fragments, and the fragments are what
the segmenter split. Worth reading on the next export, which is the right order now that the
fragments no longer set the set's number.

**Still genuinely open: the row's remaining -12.6%.** Every ruler on that take reads low together
(body_3d 0.00371, shoulder 0.00424, depth 0.00332 against the 0.00530 the sensor requires), which
is not a blend problem and not a projection problem (ruled out 10-06 morning: across-axis travel
adds 1.3%). No mechanism is proposed, because inventing one is how a bias constant gets fitted to
a single lift.

## Three lifts beside OVR, build 629, 2026-10-06 (third session)

Forge bench is set 4, the other two are set 1; every OVR set is 4.

| | Forge mean | OVR | | Forge ROM | OVR | | reps |
|---|---|---|---|---|---|---|---|
| Barbell Shoulder Press | 1.02 | 1.04 | **-1.9%** | 68.4 | 63.5 | +7.7% | 9/10 |
| Pendlay Row | 0.87 | 1.02 | -14.7% | 36.0 | 54.6 | **-34.1%** | 10/10 |
| Bench Press | 0.46 | 0.70 | -34.3% | 21.8 | 35.8 | **-39.1%** | 8/10 |

**The shoulder press is the morning's work landing: -1.9% on the mean, from +11.4%.** The window
fix did what it was supposed to. **And the tilt fault is gone from the bench** -- `formFaults` on
that take is empty where the morning's carried "Bar tilted ~28 degrees", with the roll at -2.6 and
the grip line 14 degrees off square. The perspective stand-down works.

### ONE WITNESS IS WHERE EVERY BAD NUMBER CAME FROM, AND THAT IS NOW MEASURED

Read off `scaleCandidates` across both sessions, and it is the cleanest signal this pipeline has
produced:

| take | rulers that voted | result |
|---|---|---|
| Shoulder Press s1 | height 66.7% + body_3d + shoulder | **-1.9% mean, +7.7% ROM** |
| Bench s1 (10-05) | shoulder 80% + body_3d 20% | +12% |
| Bench s3 (10-05) | shoulder 80% + body_3d 20% | +16% |
| Row s3 (10-05) | shoulder 80% + body_3d 20% | -22% |
| **Bench s2 (10-05)** | **body_3d ALONE, 100%** | **-43%** |
| **Row s1 (10-06)** | **body_3d ALONE, 100%** | **-34%** |
| **Bench s4 (10-06)** | **body_3d ALONE, 100%** | **-39%** |

**Three for three.** Every take decided by one ruler read 34-43% low; every take with two or more
landed inside 22%, and the one with three landed inside 8%. `scaleCorroborated` was already false
on all three, and nothing acted on it or made it findable.

This is RULE #5 measured on real sets rather than argued: *a number corroborated by one system is
not a trusted number, it is an assertion.* It has been in CLAUDE.md since 2026-10-05 as a
statement about the OBJECT tracker; these three takes say it holds just as hard among the body
rulers, and names the price: about 38%.

### AND THE EXPORT COULD NOT SAY WHY THE SECOND WITNESS WAS MISSING

On all three the shoulder ruler was simply ABSENT from `scaleCandidates`. `ShoulderScaleReading`
has carried `rejectedBecause`, `framesRejectedForAngle` and the span it measured since it was
written, and **none of it has ever reached the export**: a refused ruler contributed nothing at
all, not even a reason. So the single most important question about the three worst takes of two
sessions -- why was this ruler not there -- had no answer in the data.

Fixed, and it is the first of the export additions below. `calibration.shoulderRuler` now arrives
on every take, refused or not: the scale, the uncertainty, the span it measured, the frames it
used, the frames it threw out for angle, the refusal reason, and how much the ruler disagreed with
ITSELF across the take (`spanSpreadFraction` -- the per-take version of the cross-take spread the
morning's uncertainty refit was computed from by hand). `calibration.scaleWitnesses` says how many
rulers actually carried weight, so "one witness" is a number rather than something counted off a
list afterwards.

**No constant was fitted from this.** The three takes average -38.7%, which is tempting and would
be fitting a bias to one ruler from three takes of one athlete in one room. The work is finding
why the shoulder ruler refuses, and the export now carries the answer for the next session.

## What the export carries about faults, from 2026-10-06

Scott: "Can we add anything to the camera export to give us more information on faults?" Three of
that day's four fixes needed numbers the export did not have and were reconstructed by arithmetic
across nine takes, so: yes, and here is what was missing.

- **`faultEvidence`** -- every fault rule's decision, fired or not: what it measured, what it was
  judged against, and `inputs` carrying the other measurements it read. A fault shipped as
  `{code, label}`, a sentence with none of its inputs: "Bar tilted ~28 degrees" said nothing about
  what 28 was measured from, or that the phone's roll was -2.9 and the grip line already 15.8
  degrees off square.
- **The suppressed ones, with a reason.** This pipeline now withholds two coaching claims on
  purpose -- the grip-span floor and the perspective stand-down -- and without this a withheld
  claim and an absent problem are identical in every export. Same complaint CLAUDE.md makes about
  overwatch: a guard that cannot be shown to have fired is a guard nobody can tune. It applies at
  least as hard to a guard that silences something.
- **`repBreakdown[].windows`** -- the three windows per rep side by side: phase, travel and drive,
  each with its own seconds AND its own displacement, plus the sample count and whether the drive
  trim fell back. The bug found that morning (the mean dividing the whole phase's distance by the
  drive window's time) was invisible and had to be inferred from a 0.13s concentric. With these on
  the rep it reads off the page.
- **`setRangeOfMotion`** -- which reps the set's range of motion was computed from and which it
  dropped. A set statistic that silently drops reps is one nobody can reproduce from the rep rows
  beside it, and as of this morning it drops them.
- **`calibration.shoulderRuler` and `calibration.scaleWitnesses`** -- see above.

Every one is declared in `trackingDiagnosticsSchema` in the same change. A zod object strips what
it does not declare, silently, and this has bitten twice;
`the-export-says-why-a-ruler-refused.test.ts` parses a payload through the real schema rather than
trusting that.


## The 7.8MB save, and why build 620's fix never got to act (2026-10-06)

Off Scott's build-629 debug console: `log POST sending 7084KB`, then `7627KB`, then `7771KB`,
climbing all session, where build 620 had the same path at **134KB after the first save**. Beside
them in the same log: a 409, two `NetworkError: Can't reach Forge`, and a 16MB video upload that
failed and queued.

**The omission was wired correctly and simply never ran.** `capturePersistedRef` -- what decides
which captures a later save may OMIT -- is filled in `onSuccess` from a WeakMap keyed by the
payload OBJECT (build 624, and that keying is right: it is what stops a capture being marked by a
save that was built before it existed). But a payload REPLAYED off the offline queue has been
serialised to a file and read back, so it is a different object, and the WeakMap has never heard
of it.

Build 624's own note called that "one re-send, which costs bandwidth and can never lose anything."
On a clean connection that is true. **On a flaky one every save is a replay**, nothing is ever
marked, nothing is ever omitted, and the payload grows until it fails -- which is build 620's 13MB
failure arriving through another door. The 409 and the two network errors in that log are what it
cost, and a 7.8MB body from a phone is a payload problem, not a network one.

**The record now travels WITH the payload** (`sentCaptureKeys`, an array of the same keys, written
at the one place omission is decided) so it survives the round trip through the queue file. The
WeakMap stays as the fast path for a payload that never left memory, and the two cannot disagree
because both are written from the same Set in the same statement. The server's log schema is a
plain `z.object`, so the extra key is stripped on arrival and costs the wire a few dozen bytes of
strings against the megabytes it stops re-sending.

`a-replayed-save-still-marks-what-it-sent.test.ts` pins it and was mutation-tested. Two older
pins had to be widened rather than deleted -- they assert the PROPERTY (the keys come from the
payload, never from live state; the marking still sits inside `if (synced)`) rather than the exact
line, which is what they should have asserted in the first place.

**The lesson, and it is the third time this family has bitten:** a correct-looking guard that
answers a slightly different question than the one being asked. 620 asked "has the server got
this?" and read the wrong state. 624 asked "did this save succeed?" when the question was "did
this save CONTAIN this?". This one asked "is this the payload I built?" when the question was
"did the payload that just succeeded carry this capture?" -- and the answer is in the payload,
which is the only thing that made the trip.

## The segmenter, swept and NOT changed, 2026-10-06

The three things queued after 631, worked in order. Two produced a change; one produced a reason
not to make one, which is the more useful result of the two.

### The rep windows found the merge in one line

Wiring `windows` through to the rep rows paid for itself immediately. Barbell Shoulder Press s3,
nine reps counted against ten logged:

```
rep1..rep8   phase 0.75-0.90s   phaseRom 62-80cm   driveRom 59-77cm
rep9         phase 1.593s       phaseRom 93.4cm    driveRom 66.0cm
```

**Rep 9 is two reps.** Its phase carries 93.4cm on a set whose reps are 62-80, over twice the
typical duration, and the drive window correctly found 66.0cm of it. Nothing else in the rep row
says that: the mean, the peak and the reported range of motion all look ordinary, and
`repConsistency` cannot flag it because 93.4 is only 1.4x the median. A rep with a long LEAD-IN
(bar held still before the press) and two reps MERGED into one are identical in every field this
export carried before today -- `phaseRomCm` beside `driveRomCm` separates them at a glance.

This is also the second independent confirmation of the morning's mean fix: before it, rep 9 would
have reported 93.4cm over the drive window's 0.884s = 1.06 m/s on a set averaging 0.75.

### The merged-phase constants were swept, and the trade is real

`splitMergedPhases` exists for exactly this and did not fire. Both its constants were swept across
the whole 20-capture corpus, measuring rep counts against what the athlete logged:

- **`MERGED_PHASE_MIN_SPAN_RATIO` 1.5 -> 1.15: NO EFFECT AT ALL.** Identical undercounts at every
  value. It is not the binding condition and refitting it would have been motion without movement.
- **`MERGED_PHASE_MIN_DIP` is the binding one, and it trades one failure for another:**

| dip | corpus undercounts | suite |
|---|---|---|
| 0.5 (today) | 6 of 20 | green |
| 0.45 | 6 of 20 | green |
| 0.4 | 6 of 20 | **breaks the oblique bench** |
| 0.35 | 5 of 20 | breaks it too |
| 0.3 | **4 of 20** (bench set 9 and the un-rack capture both reach 10/10) | **invents a phantom rep** on the overlong test |

**So it is NOT changed.** 0.3 fixes two corpus captures by breaking a sensor-paired behaviour --
`overlong-phantom-rep` lands on ten where the tracker saw nine, which is a rep that did not happen
appearing on an athlete's card. Under-counting loses evidence; over-counting invents it, and the
second is worse. And 0.4 and 0.45 cost without gaining, so there is no value that takes the two
wins without the loss.

**What that tells us is worth more than the constant would have been:** the merged rep and the
phantom rep are not separable by dip SIZE. A merged rep is two real presses with a shallow
reversal between them; a phantom is dead time with a wobble in it. Telling those apart needs a
term the dip does not have -- the same lesson as build 622, where raising the count-trim cap alone
was wrong and only worked once `concSpeed` gave the scorer a term that could separate the cases.
The `windows` block is what makes that term findable in the next export.

### The CoreML detector: what I can and cannot do

43 labelled boxes across 41 images -- plate 12, kettlebell 12, med_ball 10, **barbell 3**,
dumbbell 1, and a handful of balls -- against 225 unlabelled images in `training-data/med-ball/raw`.
That is why the barbell class has never produced a single detection on any take.

**The fix is labelling, and it is not something to do carelessly.** This detector is a RULER: the
box's width sets the real-world scale, so a box 15% off produces a scale 15% off, confidently, on
every take that locks to it. Eyeballed boxes would be fabricated calibration data, which is the
exact failure class this session has spent the day removing. Labelling 225 images properly is the
work, and it is honest work rather than a code change.

**The principled alternative, written down rather than built:** every capture already carries
`objectDetection` and `objectLock` telemetry, and frames where the detector locked at high
confidence AND overwatch agreed are self-labelled training data of exactly the quality this needs
-- corroborated by a second system rather than by an eyeball. That is a real pipeline and a real
build; it needs the stored videos, which is a server-side piece, and it should not be started in
the same hour as a calibration session.

## Three lifts beside OVR, build 632, 2026-10-06

Forge set 2, OVR set 5; bench is set 5 for both. The new diagnostics from build 632 answered the
open question on their first take, which is the point of adding them.

| lift | Forge mean | OVR | err | Forge ROM | OVR | err | reps | witnesses |
|---|---|---|---|---|---|---|---|---|
| Barbell Shoulder Press | 1.10 | 1.12 | **-1.8%** | 60.3 | 61.5 | **-1.9%** | 9/10 | 3 |
| Pendlay Row | 1.13 | 1.01 | +11.9% | 46.9 | 55.4 | -15.3% | 10/10 | **1** |
| Bench Press | 0.56 | 0.72 | -22.2% | 21.6 | 35.6 | **-39.3%** | 10/10 | 2 |

**THE SHOULDER PRESS IS THE BEST STANDING-LIFT RESULT THIS PIPELINE HAS PRODUCED**, and it is
the control for everything below: three witnesses, the height ruler voting at 66.7% (the posture
fix of build 623 is what lets it), `shoulderRuler.spanSpreadFraction` 0.063, and both headline
numbers inside 2%. Nothing in this session's changes touches it, deliberately.

**THE BENCH'S -39.3% IS NOT A SCALE ERROR, AND THE EXPORT PROVES IT RATHER THAN SUGGESTING IT.**
Getting 21.6cm to the sensor's 35.6 needs 5.942e-3 m/unit. The highest candidate the take
produced was the shoulder ruler's 3.881e-3 and the best 3D bone was 3.497e-3, so no blend of what
that take measured can reach the sensor's number. Same shape as the box jump's 28% (build 619).
Two things are ruled out and the ruling-out is the useful part:

- **Camera pitch.** `cameraPitchDeg` 7.5, and cos 7.5 is 0.991 -- one per cent of a thirty-nine
  per cent error. The gravity work of build 632 was the roll half; pitch is not the other half.
- **The shoulder ruler being wrong.** `medianSpanUnits` 112.9 against the press's 81.2 reads like
  a broken ruler until you read `cameraView.subjectFacing: "facing_camera"` -- this bench was
  filmed from the HEAD END, which is the one geometry where the shoulders are genuinely broadside
  and the span is genuinely wide. The ruler was working.

It is also the geometry where part of the bar's travel points down the lens, and everything this
pipeline reports about distance is an in-image projection. `client/src/lib/axis-foreshortening.ts`
is the measurement: the 3D pose is already running on every take (Rule #3), `body3DJoints` carry
camera-space metres, so the wrist's displacement between the extremes of the take has both a full
3D magnitude and an in-image component, and the ratio is the foreshortening.
**IT CORRECTS NOTHING** -- same discipline as `measuredPosture` (build 623), because one paired
take cannot be allowed to move every reported distance in the app, and a correction that fired on
a take it had misread would move the scale blend, the rep gate and the headline velocity at once.
Recorded as `calibration.axisForeshortening` with `appliedCorrection: false`.
**On this bench the number to look for next take is 1.65.** If it lands there, it earns the
correction in the build after; if it reads 1.0, the bench's error is somewhere else and no
correction should ever have been applied.

**THE ROW'S SHOULDER RULER WAS REFUSED FOR THE WRONG REASON AND HAPPENED TO BE RIGHT.** Span 68.5
units, implying a stature of 297.6, against an `impliedBodyLengthUnits` under 149 on an athlete
FOLDED AT THE HIP -- so the ratio cleared 2 and `implausible_span` fired. That is the Romanian
deadlift bug of 2026-10-05 in its second home: a nose-to-ankle span shortens legitimately on a
hinge. The refusal was nonetheless the right answer, because that take's span disagreed with
ITSELF by 46.4% and reinstating the ruler takes the row from -15.3% to **+17.5%**. A guard that is
right by accident cannot be tuned, and the next hinge it refuses may be a good ruler. So:

- The body-length yardstick is consulted only where a body length is a stature (`standing`,
  `seated`, `supported`, or an unknown posture).
- `MAX_SHOULDER_SPAN_SPREAD` (0.4) refuses on the span's own self-disagreement, which carries no
  posture assumption at all. Fitted as the one value that refuses the row (0.464) and keeps both
  accepted takes (press 0.063, bench 0.21) -- the three cases are the fit, and
  `the-shoulder-ruler-states-its-own-noise.test.ts` breaks if it moves.
- **The ruler now states its own measured noise**, floored at `BIACROMIAL_TOLERANCE_FRACTION`:
  `uncertaintyFraction = max(0.2, spanSpreadFraction)`. The floor stays because a take can agree
  with itself and still be biased, so the spread can only ever LOOSEN the ruler. It moves nothing
  measurable today (the press is under the floor, the bench changes by 0.1cm, the row is refused)
  and that is the point -- every future take's weight becomes attributable to a number the export
  carries. The whole unit suite, the OVR fixtures and the 20-capture replay corpus are unchanged.

**The row's +11.9% mean against a -15.3% ROM is the remaining open number**, and the two cannot
both be scale: a scale error moves distance and velocity the same way. Its `setRangeOfMotion`
dropped reps 3 and 8 and used eight of ten, so the mean is over a shorter window than the ROM.
Next to look at, and it needs one more paired row before anything is fitted to it.

**Confirmed working on the phone from this export**, both build-632 fixes: the replayed-save
omission fix holds (saves of 188KB, 208KB, 186KB where the 2026-10-05 session climbed to 7.8MB)
and `setRangeOfMotion` reports which reps it used on every take.

### CORRECTION, same day: the bench was NOT filmed from the head end

Scott, reading the section above: "No I did not film the bench from head end, I have filmed every
single bench press from this angle, every single one." He is right and the screenshot settles it --
the phone sits beside the bench, square to the side, as it has for every bench press in this repo's
history.

**THE PIPELINE TOLD ME OTHERWISE, AND THAT IS THE BUG.** `cameraView.subjectFacing` read
`facing_camera` and the export carried the head-on note with it, and I reasoned from that field
instead of from the footage. One line in `assessSubjectFacing` did it:

```
const shoulderSpread = Math.abs(lShoulder.x - rShoulder.x);   // along the IMAGE
const ratio = shoulderSpread / torsoLength;                   // torso length in ANY direction
```

On an upright athlete those two agree, because the torso runs up the image and the shoulders run
across it. **On a SUPINE athlete the body's long axis is horizontal**, so every landmark error
ALONG the body lands in x and is counted as shoulder breadth. The bench's shoulder span came back
112.9 units against the same athlete's 81.2 on a standing press minutes earlier -- not a wider
athlete, a ruler measuring down the body. 2026-09-22 saw the same thing twice (88.0 and 115.3 on
two bench sets minutes apart) and the note written then blamed foreshortening; the measurement was
the problem.

The spread is now the component PERPENDICULAR to the torso's own axis, which is what shoulder
breadth means in every posture. **No threshold moved** -- `FACING_CAMERA_SHOULDER_RATIO` and
`SIDE_ON_SHOULDER_RATIO` are what they were -- and on an upright athlete the perpendicular
component IS the x-spread to floating point, so every standing lift is bit-identical (the whole
suite, the OVR fixtures and the 20-capture corpus are green and unchanged).
`a-supine-athlete-is-not-head-on.test.ts` pins it and was mutation-tested: reverting the one line
turns all four cases red.

**Third instance in three days of one error class.** The RDL's height ruler (10-05) measured a
stature across a hinged torso; the shoulder press's posture label (10-06) denied a ruler on an
upright lift; this measures an image axis against a body that has turned. The first two were fixed
by labelling the posture. This one is fixed by making the measurement rotation-invariant, which is
the better shape where it is available: it needs no label to be right.

**What this does NOT fix is the bench's -39.3%, and the chase is worth recording so it is not
repeated.** With the angle correctly read as side-on, the arithmetic above still stands: no
candidate that take produced can reach the 5.942e-3 the sensor requires. Two things were tried and
rejected, each for a measured reason:

- **Measuring the shoulder RULER across the body too**, which is the identical bug. It is correct
  and it is unshippable today: on a side-on supine athlete the across-body span is near zero, so
  the ruler returns nothing, the bench falls to body_3d alone and reads **-43.9%** -- worse. That
  is a refusal arriving before its replacement, which this repo has shipped once and will not
  again. `shoulder-scale.test.ts` had already said a geometric signal would be worth keeping if
  anyone found one; this is that signal, and it is recorded here rather than acted on.
- **Admitting the refused plate.** The bench's object system DID find its implement -- 18 frames at
  0.88-1.00 confidence, aspect ratio 0.80, which is a disc -- and both gates that threw it away
  (`size_vs_grip`, `too_large_for_a_plate`) measure it against the GRIP, the one yardstick a supine
  side-on athlete cannot provide. That is Rule #5's "a rejected object read is a bug report"
  exactly. But the box was 457px, and a 45cm plate at 457px implies 0.98e-3 m/unit, which reads the
  set at 5.9cm. The gate was right on this take even though its yardstick is suspect -- the row's
  shoulder ruler, one section up, is the same shape.

So two measurements are added instead of a guess, both `appliedCorrection: false`:
`calibration.objectGate.gripAcrossBodyFraction` (is the yardstick every object gate is judged by
intact, or collapsed down the lens?) and `plateScaleIfAdmitted` (what the refused plate would have
produced -- without which three sessions of `plateRejectedReasons` have been unscoreable against
the sensor). Plus `calibration.axisForeshortening`, whose premise is now open rather than answered:
on a side-on bench the bar's travel SHOULD be fully in the image plane, so a ratio near 1 says the
39% is a scale error after all and a ratio near 1.65 says the camera could not see the movement.
**Read those three on the next bench before anything acts on them.**

## The library had one drill under two names, and both were filmable

2026-10-07. Scott, after the Overhead Press / Barbell Shoulder Press duplicate came up: "Look
through the rest of exercise library. Are there any that are close?"

The scan groups every exercise by muscle group, equipment, movement type and laterality, then
compares instruction text inside each group. **The first pass found nothing and was wrong**: the
known pair scored 0.25 against a threshold of 0.30, because build 623 had appended "A seated
barbell shoulder press is a different exercise" to one of them and the extra sentence diluted the
overlap. A duplicate-finder that misses the duplicate you already have proves nothing, so the
threshold was lowered until it caught that one and every candidate above it was read by hand.

Four pairs are the same movement written twice. **One of them matters to the camera and it is not
the one that started the search:**

> **"Overload/Underload Bat Drill" and "Bat Speed Overload/Underload Rounds" are one drill, and
> BOTH were filmable.** Both carry `skillType: "Hitting"`, which is in
> `MECHANICS_ELIGIBLE_SKILL_TYPES`, so one movement held **two of the 270 camera-tunable
> records**. That is the failure `shared/camera-tunables-by-lift.ts` exists to prevent, arriving
> from the opposite direction: the registry stops a number fitted on one movement leaking into
> another, and here one movement had two sets of numbers that could never agree. Calibrate the bat
> swing on one and the other silently keeps the old values; an athlete who logs both has their
> history split across two identities for the same swing.

The count is now **269 (54 exercises + 215 drills)**, and
`every-filmable-thing-has-its-own-numbers.test.ts` carries a note saying that a count going DOWN
is only good news when somebody meant it -- a silent drop is a filmable thing that lost its record
and is falling back to shared numbers.

**Scott named the survivors** ("Call it overload/underload, call it ankle cars, call it pin squat")
and overruled the scan on the one pair it got wrong: "Cossack and lateral lunges are different,
keep them different." Diamond Push-Up / Close-Grip Push-Up is a real duplicate and is NOT merged --
neither is filmable, so collapsing them buys nothing and costs somebody's logged sets a migration.

**Why the merge is a repoint and not a delete.** Ten foreign keys point at `exercises.id` and five
at `skill_exercises.id` in the live schema, nearly all `onDelete: cascade` -- program rows, workout
log entries, session logs, class drill trees. `DELETE FROM exercises WHERE name = 'Anderson Squat'`
does not tidy the library; it deletes every set anybody logged against it.
`server/merge-duplicate-exercises.ts` discovers its referencing columns from `information_schema`
rather than holding a list, because the cost of forgetting one is not a failed merge but a silent
cascade found weeks later. One transaction, so a unique-constraint refusal rolls the whole thing
back and nothing is deleted; it never deletes without a survivor; it is a no-op once run.

Proved on a throwaway Postgres the way the production path actually runs -- duplicates inserted as
an earlier deploy would have left them, then the seed re-run: `"Anderson Squat" merged into "Pin
Squat" across 10 referencing column(s)`, `"Bat Speed Overload/Underload Rounds" merged into
"Overload/Underload Bat Drill" across 5`, zero merge lines on the third run.
`merging-a-duplicate-keeps-the-history.itest.ts` logs a real set against the duplicate and asserts
it survives pointing at the survivor; dropping the repoint turns that case red.

### Overhead Press retired into Barbell Shoulder Press, and the bug that found

Scott, 2026-10-07: "Keep barbell shoulder press remover overhead press." Two rows for one lift,
same muscle group, equipment, movement type and laterality, instructions saying the same thing
twice. The survivor is the one every posture fix and every sensor pairing points at, and the one
he actually logs -- it read **-1.8% on the mean and -1.9% on range of motion** against the OVR on
build 632, the best standing-lift result this pipeline has produced, *while formally restricted
from being filmed at all*.

Barbell Shoulder Press TAKES OVER the retired name's place in `CANONICAL_VIDEO_ELIGIBLE_NAMES`,
so the filmable count stays 54. It needed no new camera profile: it already resolved to the same
ROM bucket (`overhead_press`), the same first move (`concentric`), the same posture (`standing`,
from build 623) and its own film guidance.

**AND THE SWAP ALONE WOULD NOT HAVE WORKED.** Running the seed against a database an earlier
deploy had already touched -- rather than a fresh one -- showed Barbell Shoulder Press coming out
of the merge at `videoEligible: false`. The backfill only ever moves a row still at `null`, which
is exactly what stops a reseed re-restricting one an admin re-enabled; the cost is the mirror
case, where a lift restricted last week and added to the canonical list this week stays restricted
forever. The coach's toggle would simply never have come back, and no test would have said so:
the whole suite was green, because on a FRESH database the row is created already eligible and the
bug cannot occur.

So the seed now promotes membership of the canonical 54 explicitly, to `true` rather than back to
`null`. The list is a deliberate edit to code and a lift on it is eligible by definition; this
does override an admin who restricted one of the 54 by hand, and that is the right way round --
an admin who wants a canonical lift off camera takes it off the list. Nothing outside the list is
touched, so the original guarantee holds.

**The lesson is about where the test ran, not what it asserted.** Seed logic that branches on
"what is already in the database" cannot be proved on an empty one. Run it against a database a
previous version of the seed has already written to.

## Three lifts beside OVR, build 634, 2026-10-07: two errors, and they are separable

| lift | mean | OVR | err | peak | OVR | err | ROM | OVR | err | witnesses |
|---|---|---|---|---|---|---|---|---|---|---|
| Barbell Shoulder Press (logged for a push press) | 1.40 | 1.09 | +28.4% | 1.79 | 1.65 | +8.5% | 71.4 | 64.3 | +11.1% | 3 |
| Pendlay Row | 1.06 | 1.17 | -9.4% | 1.32 | 1.89 | -30.2% | 35.2 | 56.1 | **-37.3%** | 2 |
| Bench Press | 0.83 | 0.69 | +20.3% | 1.08 | 0.97 | +11.3% | 25.7 | 34.8 | -26.1% | **1** |

**THE BENCH IS A SCALE ERROR, AND `axisForeshortening` SETTLED IT ON ITS FIRST TAKE.** Build 633's
note said ~1.65 would mean the camera could not see the movement and ~1.0 would mean a scale error
after all. It read **1.009**. The geometry chase is closed; do not reopen it.
Two more the same way: `subjectFacing` now reads `side_on` on the bench, so the rotation-invariant
facing fix works on real footage and not only on fixtures; and `objectGate.gripAcrossBodyFraction`
is 0.956-0.999 on all three, so the yardstick every object gate is judged by is INTACT -- which
kills the collapsed-yardstick hypothesis rather than confirming it.

**SCALE AND TIMING ARE TWO DIFFERENT ERRORS AND EVERY EARLIER SESSION READ THEM AS ONE.** The
bench's range of motion is 26% LOW while its mean is 20% HIGH. Those cannot both be scale: a scale
error moves distance and velocity the same way. Mean is distance over time, and both inputs are
wrong independently --

    OVR's own avg-over-ROM implies a concentric of   press 0.590s   row 0.480s   bench 0.504s
    Forge's concentricSeconds                              0.51      0.37        0.39   (-13.5%, -22.9%, -22.7%)
    Forge's DRIVE window, which the mean is over           --        0.332       0.310  (bench -38%)

and the proof is one line: the bench's true ROM (0.348m) over the sensor's time (0.504s) is
**0.690**, the OVR's mean exactly. **The velocity computation is sound. Both of its inputs are
wrong.** `windows` (per rep, already exported) shows where: phase 0.600s -> travel 0.367s ->
drive 0.334s, so the TRAVEL trim does the cutting, not `DRIVE_ONSET_FRACTION`. That is the next
fit, and it is now well-posed: three paired lifts, same sign, and a measurement that separates it
from scale.

**AND ONE THING I COULD NOT SEE, WHICH IS WHY THE EXPORT GREW.** The bench recorded its weights as
`body_3d` 100% / `shoulder_width` 0%; replaying `reconcileScaleEstimates` against that take's own
exported candidates, on the commit build 634 was cut from, returns **50/50**. The row and the press
replay exactly. Everything between the candidate list and the weights was invisible -- whether the
3D pair collapsed into one witness, which anchor won the cluster, whether the body-ruler average
fired, whether a plate stepped out -- so the only options were to guess a mechanism or to stop.
Scott: *"So if you can't see, and can't guess, then put it in the export file I download, that way
we can exactly see what's happening."*

`calibration.scaleBlend` is that: the inputs EXACTLY as passed (so a take replays offline with no
phone), the tolerance multiple, the collapsed 3D witness and what it stood for, the voters, the
winning cluster AND ITS ANCHOR, every pair in both directions with the tolerance each was judged
against, and the `blended` / `plateSteppedOut` flags. It also carries `identity`, `romBucket` and
the ruler uncertainties this lift was handed, because the record is per capture and each capture
belongs to ONE of the 54 filmable things -- without the name on the row you cannot tell whose
numbers produced the weights. The MECHANISM stays shared (one blend, one arbiter); what is
per-lift is the numbers it was given, so those are what get written down.

**It is a recording and it gates nothing** (Rule #1). `the-blend-shows-its-work.test.ts` asserts
the number is identical whatever the trace says, that a take where every ruler disagrees with
every other still produces a number, and that replaying from the trace's own inputs reproduces
the verdict.

**A real defect found while looking, recorded not yet fixed: the agreement test is ASYMMETRIC.**
`|other/anchor - 1| <= tolerance` reads differently each way round -- the bench's pair is 1.44x
apart, which clears a 0.4 tolerance anchored on the larger and fails it anchored on the smaller.
The largest-cluster loop hides it most of the time; on a two-candidate take it decides everything.
`pairwise` now records both directions so the next take shows it rather than hiding it, and a
symmetric measure is a change to make with a paired take in hand, not on a Friday.

## The coach's copy was 6fps, and the concentric window refitted without filming, 2026-10-07

Two separate pieces of work, one build. Neither needed a lift: the first was settled from a screen
recording Scott sent of the app playing a saved clip, the second from the thirteen sensor-paired
traces already in the repo.

### The saved video ran at 6.0 frames a second. `AvUploadCopyWriter`.

Scott: *"I just noticed the video is very choppy, almost glitchy or laggy on playback."* It was,
and it was not the player.

Measured off his screen recording (60fps, 673 frames, 11.2s of the real playback UI). In the video
region, 75% of consecutive frames are pixel-identical -- the median frame-to-frame difference is
0.01 of a grey level, which is encoder noise. Counting only frames that genuinely changed, at five
different thresholds:

| threshold | distinct frames | median gap | effective rate |
|---|---|---|---|
| 0.5 | 73 | 0.150s | 6.7 fps |
| 0.8 | 65 | 0.1667s | **6.0 fps** |
| 1.2 | 56 | 0.1667s | **6.0 fps** |
| 2.0 | 48 | 0.1667s | **6.0 fps** |
| 3.0 | 33 | 0.1667s | **6.0 fps** |

Stable across every threshold at exactly 1/6s, and the detector can resolve 60fps -- there is a run
of sixteen consecutive single-refresh changes where the pause overlay animates.

**THE STRIDE WAS BEING APPLIED TWICE.** Scott pushed back on the first explanation and was right to:
the camera IS at 120fps and the export says so (`captureFrameRate: 120`, `sampleStride: 4` on all
six takes of the session). The 120fps `.mov` from `AVCaptureMovieFileOutput` was never affected.
What is thin is the OTHER output. `AVCaptureVideoDataOutput` discards a frame that arrives while
`liveAnalysisQueue` is busy with Vision, which is precisely what `liveDropRate` near 3.0 has been
recording all along -- 90 of every 120 dropped as late, so `captureOutput(didOutput:)` fires about
30 times a second. `AvUploadCopyWriter.append` then kept `index % stride == 0` on a counter of
DELIVERED frames, with `stride = round(activeCaptureFrameRate / 30)` = 4. 30 / 4 = 7.5, and the
remainder to the measured 6.0 is `skippedNotReady`, the encoder refusing a frame.

The fix is the one the live ANALYSIS cadence already took in build 594: sample on the
**presentation timestamp**, keeping a frame when 1/30s of real time has passed since the last kept
one, with the same 0.75 slack. That is right at any delivery rate, which a fixed divisor can only
ever be at one. `uploadCopyTargetFrameRate` is 30 and is the only rate in it now.

**IT DOES NOT TOUCH THE NUMBERS.** The copy and the analysis are independent consumers of the same
callback and the copy's cadence gates nothing in the analysis. The analysis has its own,
separately measured shortfall (`liveCoverage` 0.80-0.85 on this session's six takes, largest gap
1.91s), which is still open.

**AND NOTHING IN ANY EXPORT HAS EVER DESCRIBED THE SAVED FILE.** `skippedNotReady` was counted and
written to the debug console only, so "is the video choppy" could not be asked of a diagnostics
download at all -- the question had to be answered from a screen recording. `videoAsset` now
carries `framesDelivered`, `framesAppended`, `skippedForCadence`, `skippedNotReady`,
`targetFrameRate`, `measuredFrameRate`, `largestGapSeconds` and `spanSeconds`, emitted on BOTH
analysis paths (a take that fell back to the file read still wrote a copy, and that is exactly the
take whose video is worth asking about), declared in `trackingDiagnosticsSchema` because zod strips
what it does not declare, and printed by the tracking report as a "Saved video" row. It records and
gates nothing (Rule #1); a copy that cannot be made still falls back to `compressForUpload`.
`the-coachs-copy-is-not-six-fps.test.ts` pins the cadence, the absence of the old divisor, both
loss counters and the two emission points.

### `DRIVE_ONSET_FRACTION` 0.07 -> 0.04, fitted on thirteen sets with no new filming

Scott: *"calibrate the numbers so we can get more accurate without lifts, build what you need."*
What was needed was a sweep over every sensor-paired take in the repo, which is what the stored
traces are for.

**THE QUANTITY FITTED IS THE SENSOR'S OWN CONCENTRIC TIME** -- its range of motion over its mean
velocity -- which carries none of Forge's scale. That separation is the whole reason this fit is
possible now and was not before: the scale error and the timing error were read as one thing until
build 634's pairing split them.

Thirteen sets: five benches from 09-29/09-30, the oblique bench, the 10-02 bench, row and push
press, two back squats, and this session's shoulder press, row and bench. Per-set drive-window
error against the sensor:

| set | 0.07 | 0.04 | 0.03 |
|---|---|---|---|
| bench-set7 | -3.2% | -0.5% | +5.8% |
| bench-set8 | -20.4% | -7.4% | +1.6% |
| bench-set9 | -30.8% | -18.7% | -5.6% |
| bench-set10 | +1.2% | +4.7% | +6.8% |
| bench-oblique | -11.4% | -1.8% | +8.5% |
| bench-10-02 | +48.5% | +53.8% | +55.1% |
| row-10-02 | -10.3% | +1.0% | +2.9% |
| push-press-10-02 | +5.0% | +11.7% | +17.7% |
| squat-set1 | +3.2% | +5.0% | +12.3% |
| squat-set2 | +21.3% | +25.9% | +26.8% |
| 10-07 press | -11.4% | -1.2% | +3.5% |
| 10-07 row | -13.0% | -11.5% | -3.6% |
| 10-07 bench | -27.9% | -23.9% | -23.9% |

Leave-one-out, scored on median absolute error with each set withheld in turn, picks 0.03 eleven
times and 0.04 three times. **It never picks 0.07.**

Scored on the number the athlete actually reads -- the set's mean velocity -- and excluding the
four sets whose REP COUNT is wrong, because a miscounted set has a different fault and may not be
allowed to choose a timing constant (at 0.07 those four read +113%, +114%, +20% and +2%):

| fraction | median \|err\| | rms | bias |
|---|---|---|---|
| 0.07 | 17.2% | 21.4% | +0.9% |
| 0.05 | 15.6% | 19.6% | -3.1% |
| **0.04** | **10.4%** | **19.0%** | **-4.4%** |
| 0.03 | 8.7% | 19.2% | -8.7% |
| 0.02 | 7.2% | 20.1% | -12.0% |

**0.03 and below buy a little median by paying in bias, and bias is the worse error**: it moves
every athlete's number the same way where a spread does not. 0.04 is the rms minimum on the window
and on the mean, with the smallest bias of the candidates that improve on 0.07. Across all
thirteen it takes the mean's median error from 20.0% to 10.4% and the rms from 48.2% to 36.2%.

**TWO SETS MOVE THE WRONG WAY AND BOTH ARE RECORDED RATHER THAN SMOOTHED OVER**: squat set 2 goes
0.83 -> 0.80 of the sensor and this session's row stays low. A longer window divides the same
distance by more time, so a set already reading LOW reads lower. The trade was made with the whole
table on screen.

**IT CANNOT CHANGE WHICH REPS EXIST, and that is checked rather than argued**: the drive window is
REPORTED while the travel window is what every phantom and rack-move filter was fitted on, and
every fraction swept from 0.10 to 0.01 returned exactly the same rep count on all thirteen sets.
`the-drive-window-was-fitted-on-thirteen-sets.test.ts` is the ratchet and was mutation-tested in
both directions.

**SHARED, NOT PER-LIFT.** It was fitted across five movements and is a property of how a bar sensor
defines a concentric, so it moves for all 269 filmable things together. `FITTED_OVERRIDES` stays
empty.

**One test told a lie and was corrected while fixing it**: `set-two-beside-ovr-2026-10-02.test.ts`
was titled "lands on the sensor's mean" and pinned 1.02 against a sensor that read 0.85, which is
+20%. It now reads 0.91 (+7%) and the pin says which is which.

**Still open and NOT fitted**: the bench's -23.9% window, which does not move with the fraction
because its whole segmented PHASE (0.464s) is shorter than the sensor's concentric (0.504s) -- a
ceiling no trim can lift, and the next thing to look at. Also `bench-10-02` at +48-55% and
`squat-set2` at +21-27%, neither of which responds to this constant either.

### Every capture mode now says how well it was sampled, 2026-10-07

Scott, after the drive-window refit: *"if you're leaving things open and not guessing, add the
diagnostic to the export so we can hammer it down, make sure every skill and exercise video
capture export gives the same diagnostic as well."*

**WHAT WAS OPEN.** The bench's reported concentric would not move at any drive fraction, because
its segmented PHASE (0.464s) was already shorter than the sensor's concentric (0.504s). Windows
are strict subsets of the phase, so the fit had run out of room before it started -- and that was
only discoverable by replaying the corpus offline, because the export carried the three window
LENGTHS and nothing about where the phase's own edges landed.

**THE PHASE EDGES ARE NOW ON EVERY REP** (`windows.openSpeedFraction`, `closeSpeedFraction`,
`gapBeforeSeconds`, `gapAfterSeconds`, `phaseSamples`, `sampleIntervalSeconds`). Each separates a
specific cause: a phase that opened late has the bar already moving at its first sample; a phase
clipped by its neighbour shows dead time; a phase at the resolution limit is not a bug at all (at
30Hz a 0.5s concentric is fifteen samples, so one sample either way is 7%).

The fractions are divided by **the denominator `trimPhaseToDrive` itself thresholds on**
(`speedsMps` at the peak index), not `wholePhasePeak.peak`, which is read off `speedsReportedMps`
-- a different array. Mixing them made the first run unreadable: the row came back with a close
fraction of 2.259, which is only a statement about the two arrays disagreeing.

**READ ON THE THREE 10-07 LIFTS, THE EDGES SAY IT IS SAMPLING, NOT GEOMETRY.** Gaps are 0.000
throughout, so nothing is clipped by a neighbour. What there is instead, per rep: the row's rep 8
spans 0.550s on **five samples**, rep 7 0.759s on nine; the bench's reps 5 and 10 are 6 and 7
samples. On a take whose median cadence is 29.4Hz those are effective rates of 9-15Hz inside
single reps. Every number for those reps was computed over those points. This is the first
mechanism connecting `liveCoverage` 0.80-0.85 to the numbers themselves rather than to the video,
and it is a HYPOTHESIS for the short phase, not a finding -- it is recorded, not fitted.

**AND THE SAME MEASURE NOW RUNS ON EVERY CAPTURE MODE** (`client/src/lib/trace-sampling.ts`):
samples, span, median interval, effective Hz, largest gap, dropouts past three times the median,
seconds lost in them, and `cadenceHeld`. Derived from timestamps the trace already carries, so a
web tracker, an Android tracker and a native take all answer the same question the same way, and
a replay offline computes the identical thing. It is NOT `liveCoverage`: that counts frames the
CAPTURE discarded against a nominal rate and is native-only; this is what survived into the trace,
against the trace's own cadence.

**TWO REAL GAPS FOUND WHILE DOING IT, BOTH WORSE THAN THE THING ASKED FOR:**

- **`skill_session_logs` had no `trackingDiagnostics` column at all.** Nine of the fifteen tracker
  dialogs -- every sprint, mechanics and horizontal-load tracker, so all 215 skill drills -- had
  nowhere to write a diagnostic. `workout_set_entries` has carried one since 2026-09-16 and the
  skill half was simply never built, so a skill capture that went wrong left no account of itself:
  the exact failure the Capture diagnostics rules exist to prevent. Column added, migration run
  against a throwaway database, insert path and input schema wired, four dialogs now send it.
- **The export was workout sets only.** Even with a column, a skill capture would have appeared
  nowhere: every diagnostics surface reads `workout_set_entries`. `getRecentSkillCapturesForAdmin`
  and a `skillCaptures` key on the download. Its own list, not merged into `captures` -- a skill
  capture has no load, no reps, no bar path and no range of motion, and flattening them would mean
  a column of nulls down one side and a reader that cannot tell "not measured here" from "measured
  and empty". Additive, so every existing reader of the file keeps working.

**The scan found one more than the plan did.** `every-capture-says-how-it-was-sampled.test.ts`
scans `*tracker-dialog.tsx` rather than holding a list -- the same reason
`refused-capture-survives.test.ts` does -- and immediately caught `swing-tracker-dialog.tsx`,
which set `trackingDiagnostics: null` under a comment saying the blob is native-AV-only. Half
true: most of it is, the SAMPLING is not, because it comes from the trace that dialog already has.
`samplingOnlyDiagnostics` is the blob for a mode with a trace and none of the native machinery --
everything it cannot honestly fill is null rather than zeroed, since a frameCount of 0 on a take
that recorded frames would be a lie.

## Three lifts beside OVR, build 639, 2026-10-07: the timing fit lands, scale is all that is left

Set 3 of each lift, filmed on build 639 — the first takes with `DRIVE_ONSET_FRACTION` at 0.04.
Sets 1 and 2 of the same session were filmed on 637 and are the pre-refit control.

### THE REFIT VALIDATED ON A TAKE IT WAS NOT FITTED TO

The concentric window against the sensor's own (its range over its mean):

| lift | set 1, fraction 0.07 | set 3, fraction 0.04 |
|---|---|---|
| Barbell Shoulder Press | -13.5% | **+1.0%** |
| Pendlay Row | -22.9% | **-1.1%** |
| Bench Press | -22.7% | **+10.6%** |

Two of the three are inside 1.1%. That is the single largest accuracy move this pipeline has
made, it needed no new constant beyond the one fitted offline, and it was predicted in advance.

### AND THE MEAN'S ERROR IS NOW ARITHMETIC ON THE SCALE ERROR

| lift | mean | peak | ROM | concentric |
|---|---|---|---|---|
| Barbell Shoulder Press | +15.5% | +22.7% | +13.1% | +1.0% |
| Pendlay Row | -8.0% | -29.9% | **-21.4%** | -1.1% |
| Bench Press | -28.6% | -27.5% | **-21.3%** | +10.6% |

The bench proves it in one line: ROM is 21.3% low and the window is 10.6% long, so the mean
must read `(1 - 0.213) / (1 + 0.106) - 1 = -28.9%`, and it reads **-28.6%**. There is no third
error hiding in the velocity computation. **Scale is the whole of what is left.**

### AND THE SAMPLE-STARVATION HYPOTHESIS IS DEAD, KILLED BY ITS OWN DIAGNOSTIC ON ITS FIRST RUN

The 10-07 note proposed that the short phases were sample-starved. The bench set 3 reports
`sampling: { samples: 787, effectiveHz: 30, largestGapSeconds: 0.1, dropouts: 0, cadenceHeld: 1 }`
— a flawless take — and its ROM is still 21.3% low. **A perfectly sampled take has the same scale
error, so sampling was never the cause of it.** Recorded as a hypothesis last session and
disproved this one, which is what the field was built for.

It earned its keep elsewhere in the same export: the shoulder press lost 18 dropouts and 3.861s
(`cadenceHeld: 0.854`, largest gap 1.868s) and returned **nine reps for a ten-rep set**. That is
the first time a miscount has arrived with a measured cause attached.

### THE OBJECT WITNESS IS WRONG BY A FACTOR, AND THE GATES WERE RIGHT ON ALL THREE

`plateScaleIfAdmitted` — added in build 633 precisely so three sessions of `plateRejectedReasons`
could be scored — settles it. The scale each take needs to reach the sensor, against what the
refused plate would have produced:

| lift | scale needed | plateScaleIfAdmitted | factor |
|---|---|---|---|
| Bench Press | 0.004477 | 0.001149 | **3.9x too small** |
| Pendlay Row | ~0.004629 | 0.000986 | **4.7x too small** |
| Barbell Shoulder Press | ~0.003112 | 0.001598 | 1.9x too small |

Admitting the plate would have made every one of them dramatically worse. **The gate is not too
tight; the detector's box is wrong**, and `size_vs_grip`, `aspect_ratio` and `too_large_for_a_plate`
all fired correctly. Rule #5 says a rejected object read is a bug report — this says which
component the bug is in, and CLAUDE.md already names the cause: the CoreML model is undertrained
(barbell 3 labelled boxes, 225 of 266 raw images unlabelled).

**So NOTHING was refitted this round, and the evidence forbids it.** On the bench the two body
rulers AGREE with each other (`shoulder_width` 0.003502, `body_3d` 0.003525, 0.7% apart) and are
BOTH 27% low — exactly the failure Rule #5 describes, body rulers agreeing by construction and
corroborating nothing. No blend of what the bench measured reaches 0.004477; the highest candidate
it produced was `depth` at 0.003837. The row is the opposite shape: `shoulder_width` 0.005892
against `body_3d` 0.003367, 1.75x apart, with the truth at ~0.004629 — between them, much nearer
the shoulder. **Two takes, two contradictory corrections; fitting either moves the other the wrong
way.** The work is the detector.

**One caveat on the press, stated rather than fitted:** it is logged as a Barbell Shoulder Press
and performed as a push press, and its `axisForeshortening.ratio` is **1.452** against 1.029 and
1.036 on the other two — a real along-lens component (4.32m against 4.10m in-image). Its +13.1%
ROM is not cleanly a scale error and it should not be pooled with the other two until a press is
filmed without the dip.

### The saved video is fixed, measured on the phone

`videoAsset` on the three takes: `measuredFrameRate` 25.9, 25.2 and 39.9 against a 30 target, with
`skippedNotReady: 0` on all three. The 6.0fps of the morning is gone. The bench's 39.9 is the
0.75 cadence slack working as written — its delegate received the full 120fps (3817 frames in
31.9s) and the slack admits a frame at 0.025s, so 40fps is the ceiling. Harmless for watching and
about a third more bytes than intended; recorded, not changed.

### A fix that had never reached the phone

Scott's screenshot showed the Barbell Shoulder Press still reading *"Seated, bar at collarbone,
press straight overhead ... removing leg drive isolates the shoulders more than a standing
Overhead Press"* — the text build 623 corrected two weeks ago. `seed.ts` has carried the right
words since; the insert loop creates an exercise by NAME and nothing re-syncs `instructions`, so
the correction only ever landed on a fresh database. The posture LABEL was fixed at the time and
is the half that moves the numbers, so no measurement was affected — but the app has been telling
him to sit down for a lift he does standing.

`CORRECTED_EXERCISE_INSTRUCTIONS` is the fix, keyed on the exact wrong text the way
`LIVE_DOCUMENT_PATCHES` is: it rewrites that and only that, so an admin who has since edited the
row matches neither and is left alone — which a blanket re-sync from the seed could not promise,
and these rows are admin-editable. **Second instance of this class in two days** (the other was
`videoEligible: false` surviving the canonical-list swap): a seed correction is invisible on a
fresh database, which is the only kind every test in this repo runs against.

## The learning loop existed and had never been shown a capture, 2026-10-07

Scott, three times in one evening: *"How do we make it so the ai overwatch learns? It should, we
tried to build it before"* / *"if we could fix it into the camera export and have you teach it as
you go or have it learn from the videos it can see"* / *"Ai overwatch needs to learn."*

### First, what overwatch is, because the name misleads

`arbitrate()` in `shared/tracker-arbiter.ts` is a **pure function**. Its whole input is this
frame's object centre, the body yardstick, and a window of recent spans from THIS take; it
returns `agree | object_suspect | body_suspect | cannot_judge` and keeps nothing. Every take
starts from zero. It does not learn what a bar looks like, where an athlete should stand, or what
a camera should expect — and it must not: Rule #3 makes it the one arbiter that owns no sensor,
and a model inside it would make it a leader. **The only thing in the whole pipeline that learns
across takes is `users.bodyModel`**, a per-athlete grip span.

### And the loop he remembered building is real, complete, and was fed textbooks

`/admin/movement-knowledge` proposes a versioned `movementProfile`; an admin reviews it;
`applyMovementProfileProposal` archives the old row and publishes the new one with full history
and revert; `summarizeTrackedSet` has read `positionScaleCorrection` off it since it was built.
The comment is explicit: *"a chat proposal has zero effect on a live tracker until this explicit
step."* Nothing about that machinery is missing.

What was missing was the input. The library path's entire prompt was:

    Passages retrieved from the library for "${movementType}": ...
    Propose what these passages support for this movement's tracking profile

**It proposed camera thresholds from textbooks.** It had never seen a trace, a ruler, a window or
a scale blend, which is why it has never contributed a number in its life.

### What it is fed now, and why it is RESIDUALS and not a correction

`summarizeScaleEvidenceForMovement` reads recent captures of a movement and, for each scale
ruler, computes its distance from the consensus that take actually used — `median` (that ruler's
bias on this movement) and `spread` (its measured variance) — plus `cadenceHeld`, the drive
window's share of the phase, and how often the rep count disagreed with what the athlete logged.
Both proposal paths carry it; a movement nobody has filmed says so rather than implying evidence.

**The distinction is the whole design.** A blanket `positionScaleCorrection` has been declined six
sessions running because the errors CONTRADICT each other — 2026-10-07 read bench −21% beside
press +13%, same day, same athlete, same camera. Averaging that hides it, and handing the
contradiction to a model to average does not make it true, so the prompt says in words: *do not
propose positionScaleCorrection from this.* What IS consistent is the per-ruler residual, and
`reconcileScaleEstimates` is **already inverse-variance weighted** — it is simply being handed
variances somebody guessed. A measured variance per ruler per movement is the honest version of a
number that is currently invented, and it needs no new mechanism at all.

### What it deliberately does NOT do

- **It does not touch the arbiter.** Overwatch stays one shared referee across every movement —
  judgement is shared, fitted numbers are not (CLAUDE.md, "What 'its own numbers' means").
- **It writes nothing.** The summariser is read-only and the admin apply step is still the only
  thing that can move a live number. A loop that could publish its own proposal would be a model
  editing the tracker with nobody reading it.
- **It never sees the footage, and that is a feature.** The diagnostics ARE the measurement; the
  video is 13MB of it. Keeping the learning off the clips also keeps it off athletes' clips.
- **Aggregates only.** No user id, no name, no set id — counts and medians over a movement, the
  same standing every admin analytics surface has.

`the-camera-loop-learns-from-captures.test.ts` pins the shape rather than the model's output:
both prompts carry the evidence, the honest empty case, residuals not corrections, no athlete,
read-only, the no-consensus capture contributing nothing, and the left join that three silent
drops in the sibling query were caused by.

**Still manual, and next:** the residuals are shown to a model that proposes; nothing yet reads
them straight into the blend's uncertainties, which is the version with no model in the loop at
all and is the better end state. The evidence has to accumulate before that is worth wiring.

## Overwatch on all 269, and what it has to record before it can learn, 2026-10-07

Scott, after the learning work above: *"my thought wasn't for it to become the ruler of all
things, but if it could learn it could help the cameras that are purely objective, they will find
frames and stick for no rhyme or reason because they don't know any better, whether they are right
or wrong the camera doesn't know nor does it care but the ai overwatch, when it can learn, can
figure out what's happening and can guide the cameras to more accurate recordings, make sure every
single camera system, all [the] lifts and skills training have this overwatch."*

That framing is better than the one it corrected, and CLAUDE.md already licenses it: *"the
overwatch is fine, it can learn to understand the difference, what mattered was calibrating
numbers not leaking to other numbers."* **Recognising a stuck tracker is a RULE, not a fitted
number** — so it is shared, and every movement gets the benefit at once.

### What the audit found, and a correction to what was said first

`AvOverwatch.judge()` **does run on every frame of every capture mode**, before either object
tracker, exactly as the architecture requires. The first reading of the audit — that overwatch
never runs on the implement-less modes — was wrong and is corrected here.

What is true is worse, in Rule #5's own words. Its findings went to **one debug log line**
(`overwatch=\(overwatch.summary)`), and the only overwatch numbers that reached an export rode
inside `objectLock`, which is gated on `coreMlDetectionEnabled` — which is `coreMlTargetLabel
!= nil`, which comes from `trackingMode`, which **jump, sprint, mechanics and horizontal-load
still do not pass**. So on those four it ran and had its reading discarded on every take:
*"indistinguishable from being off and worse, because the diagnostics read as though it was
there."*

And the part that applies to every mode including the ones with an object: **`framesFrozen` has
never reached an export in this repo's history.** A tracker stuck on a frame is the single failure
overwatch exists to break, it has been counted since the day overwatch was written, and no
calibration session has ever been able to read it.

### What ships

`AvOverwatch.telemetry`, emitted on BOTH analysis paths and **gated on nothing**:

| field | what it separates |
|---|---|
| `framesJudged` | the denominator — a frozen count means nothing without it |
| `framesFrozen` | frames where the tracker had nothing new |
| `framesFrozenByImage` | the camera or decoder repeating a frame |
| `framesFrozenByLandmarks` | Vision returning a stale answer on a moving image — **the one that makes a tracker stick** |
| `longestFrozenRun` | a blink against a lock |
| `framesBodySuspect` | the body's span disagreeing with its own history |
| `framesWithYardstick` | the denominator for that |
| `frozenLandmarkFrames` | the threshold it was judged by, so a refit is attributable |

The two freeze causes are counted apart because they mean different things and only one of them
is a tracker problem. It **records and gates nothing** (Rule #1): `judge()` is untouched and still
makes every decision; this reports what it already decided. It appoints no sensor and removes none
(Rule #3).

`overwatch-reports-on-every-mode.test.ts` pins both emissions, that neither is wrapped in the
detector's flag (which is exactly how the four modes went silent), the two separated causes, the
per-capture reset, the zod declaration, and that the telemetry getter contains no branch — a
getter that started deciding something would be overwatch growing a sensor.

### Why this is the prerequisite and not the thing

Nothing can be learned from a number nobody writes down. With `framesFrozenByLandmarks` and
`longestFrozenRun` on every take across all 269 identities, "this tracker sticks on this kind of
movement" becomes a measurable claim for the first time — and a measurable claim is the only kind
`summarizeScaleEvidenceForMovement` can hand to the learning loop. The guidance half (overwatch
acting on a learned pattern) is the next step and wants the evidence first.

**Still not done:** the four implement-less trackers pass no `trackingMode` at all, so their
object detector is inert and Rule #5's "name what it DOES have — a box, a ground plane — or
record explicitly that it has none" is unmet. That is a separate change and is named here so it
is not mistaken for finished.

## Three lifts beside OVR, build 639, 2026-10-08 — and the sentence a hinge was told

Scott filmed a Romanian Deadlift, a Box Jump and a Back Squat on 2026-10-08 and sent four OVR
screenshots beside them, then asked one question about what the app had said to him:

> "For the deadlift, knees only reached -148? What's that number, and where did it come from?"

### The answer: 148 degrees, and it was squat coaching on a hinge

It was **148 degrees**, not −148. The dash was the app's own `~`. The number is the interior
hip–knee–ankle angle at the deepest point of the set — the 5th percentile across every tracked
frame, read off the 3D body pose by `frameKneeAngles` → `percentile(kneeAngles, 0.05)` in
`client/src/lib/pose-tracking.ts`. It cannot go negative: `worldAngleAtVertex` is an `acos` and
returns 0–180.

Where it came from is the finding. The sentence beside it read **"aim to break parallel"**, on a
Romanian deadlift — a lift whose own library instruction reads *"Soft knees, push hips back and
lower the bar along your legs."* **148 degrees IS a correct RDL.** An athlete who followed that
cue would turn a hinge into a bad squat.

The cause is one set doing two jobs. `LOWER_BODY_MOVEMENT_TYPES` = `{Squat, Hinge, Lunge}` answers
*"are the legs doing work here"*, which is the right question for loading the ROI landmarker and
for the faults that describe the legs. The depth fault was gated on it, and the depth fault's
WORDS assume a squat pattern. So did `forward_lean`'s ("excessive forward lean at the bottom") —
on a hinge, a folded torso is the rep.

`SQUAT_PATTERN_MOVEMENT_TYPES` = `{Squat, Lunge}` is the narrower gate, and only those two faults
move behind it. Knee valgus, pelvic drop and heel rise all describe something real on a deadlift —
Scott's own take was flagged for a hip drop and that read is fair — so they keep the wider gate. A
sweep that quietly took them too would be a refusal nobody asked for.

**Third instance of one error class in four days.** The RDL's height ruler (2026-10-05, a hinge
judged by a standing stature, −7.0%) and the Barbell Shoulder Press's seated label (2026-10-06, a
posture that cost it a ruler) were the same shape. Here it is a SENTENCE rather than a ruler.
It is a RULE, not a fitted number — so it is shared, `FITTED_OVERRIDES` stays empty, and every
hinge in the library gets it at once.

**`forward_lean` did not fire on this take, and that is not a reason to leave it.** It stayed quiet
only because the capture's torso read came back near-upright on a hinge
(`measuredPosture.torsoFromVerticalDeg` **7.13**, on 436 frames, where an RDL should approach 90).
A second measurement problem is not a gate. That 7.13 is **open** and is the next thing to read on
a hinge.

### And the number never reached the export, which is why it had to be asked about

`faultEvidence` carried `bar_path_drift` and `bar_tilt` and nothing else, so the depth figure the
athlete was shown could not be looked up — it had to be reconstructed from the code. All five
lower-body faults now note what they read and what they were judged against, firing or not, and a
suppressed one says `suppressedBecause: "movement_is_a_hinge"`. Records and gates nothing
(Rule #1). `a-hinge-is-not-a-shallow-squat.test.ts`, mutation-tested in both directions.

Known gap, recorded not filled: only `av-bar-tracker-dialog.tsx` passes an evidence array.
The web `bar-tracker-dialog.tsx` and `av-jump-tracker-dialog.tsx` pass none, so their notes go
nowhere. The gate itself is inside `detectFormFaults` and applies to all three.

### What the three takes measured

| | Forge | OVR | |
|---|---|---|---|
| **Back Squat** 135lb × 5 | ROM 69.1 cm | 74.2 cm (29.22 in) | **−6.9%** |
| | mean 0.75 | 0.852 | **−12.0%** |
| | peak 1.29 | 1.27 | **+1.6%** |
| **Romanian Deadlift** 135lb × 5 | ROM 61.8 cm | 64.2 cm (25.28 in) | **−3.7%** |
| | mean 0.72 | 1.002 | **−28.1%** |
| | peak 0.72 | 1.70 | **−57.6%** |
| **Box Jump**, 24 in (61.0 cm) box | jump height 67.2 cm | — | clears the box by 6.2 cm |

**The RDL's range of motion at −3.7% is the hinge fix holding.** Its scale candidates are
`shoulder_width` and `body_3d` with **no height ruler** — exactly what build 621 arranged — and
the result is the second-best hinge read this pipeline has produced.

**The Back Squat is the refit case 2026-10-05 asked for, and it is now well-posed.** That note
said `BIACROMIAL_HEIGHT_FRACTION` was "refittable only once a standing lift is read against the
sensor with the hinge fix in — the thing to look for in the next export." This is that take, and
it says something different from either earlier guess:

| candidate | scale (m/unit) | weight | vs. the 0.0039867 the sensor requires |
|---|---|---|---|
| `height` | 0.0033565 | **66.7%** | **−15.8%** |
| `body_3d:femur` | 0.0041736 | 16.7% | +4.7% |
| `shoulder_width` | 0.0046111 | 16.7% | +15.7% |
| `depth` | 0.0043049 | 0% (zeroed by design) | +8.0% |

Truth sits between `body_3d` and `depth`, and **the dominant voter is the one furthest from it**:
the height ruler carries two thirds of the blend on a correctly-labelled standing lift and reads
15.8% low. **NOT refitted.** One standing take is one take, 2026-10-06 measured `shoulder_width` as
the *least* biased voter across its own session (+5.5% median) and this take puts it at +15.7%,
and a constant fitted at the end of a session is how a bad one gets in. The thing to look for is a
second standing lift against the sensor with this build on the phone.

### Two faults in the numbers, named and not fitted

**THE RDL'S PEAK VELOCITY IS UNUSABLE AND THE EXPORT SAYS SO IN ONE FIELD.**
`trace.repPeaksFlooredToMean: 4` — on **all four** reps the instantaneous peak came out *below*
the rep's own mean (`peakFloored = rawPeak < mean` in `bar-tracking.ts`), which is impossible, so
each peak was set equal to its mean. That is why Forge reports peak = mean = 0.72 against the
OVR's 1.70. The Back Squat on the same session has `repPeaksFlooredToMean: 0`. Two more signs
point the same way and all three are about the hinge's phases, not its scale: Forge found **4 reps
on a 5-rep set**, and its eccentric reads *faster* than its concentric (1.01 against 0.72), which
is backwards for an RDL. The suspicion is that the drive window is landing on the wrong phase for
a movement that starts by going DOWN. **Not fitted** — this wants a hinge filmed with the window
diagnostics read, not a constant.

**The concentric window is long on both barbell lifts**, which the 2026-10-07 separation makes
readable: Back Squat ROM −6.9% against mean −12.0% is a window **+5.8%** long; the RDL's −3.7%
against −28.1% is **+33.9%**, on a set whose rep count is wrong, so it may be the segmentation
rather than the trim.

**The Box Jump is the first one in range.** 67.2 cm onto a 24 in (61.0 cm) box, clearing it by
6.2 cm — against 238.4 cm before build 621's flagged-rep fix and 0.636 of truth before 619's
gravity-ruler stand-down. It returned no rep breakdown (`trace: null`, `setRangeOfMotion: null`),
which is the jump path and not a fault, but means nothing per-rep is readable on it.

**The med-ball rotation has no Forge capture.** Scott filmed cleans in place of it and the OVR has
the set; this export's only 2026-10-08 rows are the three above. Same shape as the 2026-10-04 med
ball that never reached the server, and worth a look at the debug console's `SAVE` lines before
the next session.

### Also confirmed working on the phone from this export

The RDL's `axisForeshortening.ratio` is **1.000** and the squat's **1.092**; `cadenceHeld` is
0.934 / 1.000 with 0 dropouts on the squat; `objectGate.gripAcrossBodyFraction` 0.997 / 0.999;
`measuredPosture` present on both. `plateScaleIfAdmitted` is 0.001113 and 0.001147 against the
~0.0039 the takes need — **3.5× and 3.4× too small**, the same factor as 2026-10-07 and the same
cause: the CoreML model was trained on close-ups. All 266 training images are labelled now
(43 boxes → 1611, barbell 3 → 146) and **training the model has still not been run.** It is the
highest-value camera work in the repo.

## Three lifts beside OVR, build 651, 2026-10-09 — the scatter is the finding, not the bias

Bench Press 135×10, Pendlay Row 135×10, Push Press 65×10 (logged as Barbell Shoulder Press),
filmed back to back and read against the OVR. **Nothing in build 651 touches the camera** — its
six commits are emails, `/pricing`'s nav, upload-directory gating, a legal page and a class text
fix — so nothing here is a regression from it, and the `git diff` over the camera paths is empty.

| | ROM | mean | peak | reps | concentric window |
|---|---|---|---|---|---|
| Bench 135×10 | 32.0 vs 35.8 cm, **−10.6%** | +25.0% | +19.4% | 9 of 10 | −21.6% |
| Pendlay Row 135×10 | 71.6 vs 58.2, **+23.1%** | +58.7% | +22.2% | 10 ✓ | −17.8% |
| Push Press 65×10 | 75.4 vs 62.5, **+20.7%** | +25.9% | +33.3% | 9 of 10 | **+0.4%** |

### THE SAME LIFT DISAGREES WITH ITSELF BY AS MUCH AS IT DISAGREES WITH THE SENSOR

Scott: "I just feel like we're starting over everytime." He is right, and no session before this
one measured it. Across the 20 captures in the export, same athlete, same lift, same load:

| Lift | Load | ROM across takes | hi/lo |
|---|---|---|---|
| Pendlay Row | 135 | 42.6, 46.9, **71.6** | **1.68×** |
| Pendlay Row | 95 | 32.6, 35.2, 43.1 | 1.32× |
| Bench Press | 135 | 25.7, 28.4, 32.0, 32.5 | 1.26× |
| Shoulder Press | 65 | 63.0, 68.1, 71.4, 75.4 | 1.20× |

**And it is not drift between builds or between my sessions.** Ruled out on the takes that share
one: on 2026-10-07 sets 1 and 2 of each lift were both build **637** (set 3 was the first on 639,
so a three-set group spans two builds — an earlier draft of this section said otherwise and was
wrong). On that one build, minutes apart: bench 25.7 vs 32.5 (**1.26×**), press 71.4 vs 63.0
(1.13×), row 35.2 vs 32.6 (1.08×). A quarter of the bench's range of motion with no code change
between the two sets.

That reframes every session since 10-04. Each measured a BIAS on one take (the bench 39% low,
then 26%, then 21%, then 11%) and proposed or declined a constant. **A bias of 10–25% cannot be
fitted out of a measurement whose take-to-take spread is 6–24%** — each new session's single take
lands somewhere in that cloud and reads as a win or a regression depending where. Until the
spread comes down, a constant fitted on one session is fitted to noise. `shared/capture-
repeatability.ts` computes this over whatever captures the export holds, so it is answerable from
the file rather than from an afternoon of re-deriving it.

Per-ruler scatter (median CV across lift/load groups; lower is steadier):

| ruler | CV | present on |
|---|---|---|
| height | 7% | 9 of 20 |
| body_3d | 7% | 20 of 20 |
| shoulder_width | 12% | 19 of 20 |
| depth | 12% | 19 of 20 |

On the Pendlay Row, body_3d's spread is **1%** and shoulder_width's is **17–21%**.

### THE SHOULDER RULER IS ONE SPAN, AND THE SPAN FORESHORTENS

It is `BIACROMIAL_HEIGHT_FRACTION × height ÷ measuredSpan` and nothing else — confirmed on all
three takes, where scale × span came to **0.438 m** every time (0.23 × this athlete's 75in). So it
is wholly at the mercy of one measured span, and that span shrinks as the athlete turns while the
metres it divides do not.

| take | grip px ÷ shoulder span | shoulder ruler vs sensor |
|---|---|---|
| Bench | 159.2 / 108.2 = **1.47** | **+1.4%** |
| Push Press | 169.8 / 82.4 = **2.06** | **+49.1%** |
| Pendlay Row | 194.9 / 67.0 = **2.91** | **+62.0%** |

Exact ordering on 3/3, and a bench grip really is ~1.5× biacromial breadth, so 2.91 is not
anatomy — it is a shoulder span read at roughly half size. **`subjectFacing` read "oblique" on all
three and separated none of them.** `calibration.shoulderRuler.gripToShoulderSpanRatio` records
it; **nothing reads it**, because each take was a different lift and so had a genuinely different
grip — three confounded points cannot choose an uncertainty. What settles it is the same lift
filmed square and oblique.

**`spanSpreadFraction` (added 10-06 for exactly this job) does NOT predict the error**: the press
had the tightest spread, 0.042, and the second-worst error. First evidence either way on it.

**NOT refitted, and the evidence forbids it both ways.** `shoulder_width` is the only good ruler
on the bench (+1.4%, with body_3d at −29.7%), so refusing it takes the bench from −10.6% to
−29.7% — a refusal before its replacement, which Rule #1 forbids and this repo has shipped once.
On the row it is the opposite: body_3d −9.2%, shoulder +62.0%.

### THE OBJECT BOX IS 2–7× TOO BIG, AND NOW SAYS SO WITHOUT A SENSOR

Scott: "what happens when the camera can't find my shoulders, it should still be relying on the
barbell which can get an accurate frame almost everytime." Right, and that is Rule #5. The
implement IS found — 438, 135 and 431 frames on the three takes. What fails is sizing it:

| take | boxed | a 45cm plate at this take's scale | ratio |
|---|---|---|---|
| Push Press | 145 × 263 px | 126 px | **2.09×** |
| Pendlay Row | 164 × 314 px | 111 px | **2.81×** |
| Bench | 418 × 759 px | 113 px | **6.73×** |

All three aspect 0.52–0.55 (h/w ≈ 1.8), all three refused on `aspect_ratio`, all three correctly
— admitting them would have been far worse. **This is exactly what 10-07 predicted from the
training data**: a detector trained on close-ups predicts boxes too large, which a scale pipeline
reads as a scale too small.

`calibration.objectGate.plateBoxToExpectedRatio` ships it as a number on **every** take, with no
sensor: a bumper plate is 0.45m and the take blended its own metres per pixel, so a plate here
would box `0.45 / scaleFactor` px. `plateScaleIfAdmitted` (build 633) could only ever be scored
beside the OVR; this cannot. It is the number that says whether the retrain worked.

### Also recorded, not acted on

- **The row's `axisForeshortening.ratio` is 1.21** with `displacementAlongLensM` **5.899 m** —
  against 0.317 and 0.442 on the other two. 5.9 m of along-lens travel on a 10-rep row is not
  physical; it is 3D-pose depth noise, the least reliable axis. It also points the wrong way to
  explain a HIGH read. Not used.
- **Sampling predicts the miscount again.** `cadenceHeld` 0.725 (bench) and 0.843 (press) both
  returned 9 reps for a 10-rep set; the row at 0.939 returned 10. Third session of this pattern.
- **The press was performed as a push press** and is logged as a Barbell Shoulder Press. Its
  `axisForeshortening` is 1.006 here, against 1.452 on 10-07's push press, so this one was not
  dipped the same way. Its +20.7% is still not cleanly comparable to a strict press.

## Set 2 beside OVR, 2026-10-09 — a lone plate took the whole scale, and the fix lands all three inside 1.5%

Scott filmed a second set of each lift an hour after the first and exported again. **This is the
pairing that settles Rule #6**, because the sensor reports its own repeatability beside Forge's.

| lift | OVR set1 → set2 | FORGE set1 → set2 |
|---|---|---|
| Bench Press 135 | 1.01× | 1.14× |
| Push Press 65 | 1.05× | 1.14× |
| Pendlay Row 135 | **1.03×** | **3.21×** |

The athlete repeated to within 1–5%. Forge's two reads of those same sets differed by up to
3.21×. There was never a bias to fit.

### The error against the sensor, both sets

| lift | set 1 ROM | set 2 ROM | set 2 after the fix |
|---|---|---|---|
| Bench 135×10 | −10.6% | **+1.5%** | +1.5% |
| Push Press 65×10 | +20.7% | **+1.3%** | +1.3% |
| Pendlay Row 135×10 | +23.1% | **−60.5%** | **−1.1%** |

### THE BUG: `voters.length >= 3`, counted after the collapse

Row set 2's blend: `source: plate`, `cluster: ["plate"]`, `plateSteppedOut: false`, plate at
**100%** of the weight reading 0.00139 — while `body_3d` read 0.00342 (−2.7%) and `depth` read
0.00353 (+0.4%) against a truth of 0.00352, both at **0%**. `pairwise` shows `agrees: false` in
both directions, ratio 2.5 / 0.4.

The guard that exists for exactly this ("a plate nobody agrees with is not a plate", build 594)
tested `voters.length >= 3` — and `voters` is counted AFTER the 3D-pose collapse folds `body_3d`
and `depth` into one witness. A take whose rulers are {plate, body_3d, depth} — the commonest
shape there is — therefore arrives with TWO voters and the guard sleeps.

The collapse is right about *agreement* (Rule #3: a correlated pair must not out-vote a third).
Reusing its output as a *corroboration count* is a different question: two readings that agree
with each other to 3% and both disagree with the plate by 2.5× are not "one against one, a tie
rank may break". The count is now taken on independent non-plate READINGS, before the collapse.
One non-plate ruler still leaves the plate its rank, which is the tie the original comment meant
to protect.

**Replayed over every capture in the export: ONE moved — the broken one, +150% — and 13 are
bit-identical.** `a-lone-plate-never-takes-the-whole-scale.test.ts`, mutation-tested three ways
(reverting the count, firing at one ruler, firing on a corroborated plate). A RULE, not a fitted
number, so it is shared and `FITTED_OVERRIDES` stays empty.

### And the box diagnostic shipped that morning was circular, proved by this take

`plateBoxToExpectedRatio` divided by the take's final `scaleFactor`. On this row the plate WON at
100%, so `0.45 / scaleFactor` returns the plate's own box and the ratio read **1.000** — a perfect
score on the take whose plate was 60% wrong. It divides by the blend with the plate removed now.
A diagnostic that scores a ruler against itself is worth nothing exactly when the ruler is the
problem.

### Still open after this

- **The row's set-1 +23.1% is a different fault** — no plate at all that take (refused on
  `aspect_ratio`), and `shoulder_width` at +62.0% took half the vote. The grip/shoulder ratio was
  3.20 on set 2 and the ruler read +69.2% there, which is the same relationship as the morning's
  three takes and now has a fourth point. Still not fitted: all four are different lifts or
  different sets, and the confound stands.
- **The bench's mean is +16.4% on set 2 with ROM at +1.5%**, so the timing window is short again
  on a take whose scale is essentially exact. That is the cleanest look yet at the window error
  with scale held still.

### The grip says when the shoulder span cannot be right (2026-10-09, after the plate fix)

Six sensor-paired takes, and the confound that blocked this in the morning is broken by filming
the same lift twice:

| grip ÷ shoulder span | shoulder ruler vs OVR | take |
|---|---|---|
| 1.47 | +1.4% | Bench set 1 |
| 1.74 | +8.3% | Bench set 2 |
| 2.06 | +49.1% | Push Press set 1 |
| 2.16 | +25.8% | Push Press set 2 |
| 2.91 | +62.0% | Pendlay Row set 1 |
| 3.20 | +69.2% | Pendlay Row set 2 |

Five of six order exactly; the pair that inverts is the two presses. **The two row sets are the
ones that matter** — same lift, same grip, same session, 2.91 → +62.0% then 3.20 → +69.2%.

The ruler is `BIACROMIAL_HEIGHT_FRACTION × height ÷ one measured span` and nothing else (scale ×
span = 0.438 m on all six). Anatomy bounds the ratio: the widest barbell grip is ~0.81 m against
a biacromial breadth of 0.23 × stature, a ceiling of **1.85** for this athlete. A ratio above it
is not a grip anyone can take.

Carried as **uncertainty, never a correction**, and **floored** so it can only loosen — the blend
is already inverse-variance weighted and has only ever been handed a guessed 0.2. The ceiling is
**derived per athlete** from two constants that already exist, so `FITTED_OVERRIDES` stays empty.

**THE MECHANISM IS NOT SETTLED AND THE CODE COMMENT SAYS SO.** Rotation about the vertical axis
foreshortens grip and shoulders *together*, which would leave the ratio invariant — so plain
turning does not explain it. The likelier cause is the shoulder landmarks collapsing toward the
spine on a hinged or supine athlete, which is where both ratios past 2.9 sit. What is established
is that the ratio is measured from a signal this ruler does not produce, tracks its error across
six paired takes, and is past anatomy on every take where the ruler is badly wrong.

**Replayed across all 14 captures: two moved.**

| take | before | after | against the sensor |
|---|---|---|---|
| Pendlay Row set 1 | 0.004970 | 0.003740 | **+23.1% → −7.4%** |
| Back Squat 2026-10-08 | 0.003713 | 0.003628 | **−6.9% → −9.0%**, worse |

The squat moving the wrong way is recorded, not smoothed over: it is 2.3% against the row's 30,
median absolute error across the six paired takes falls 6.1% → 4.5%, and the worst case falls
from 23.1% to 20.7%. `the-grip-says-when-the-shoulder-span-is-wrong.test.ts`, mutation-tested
four ways — and the "only ever loosens" case survived two drafts because the fixture's own spread
moved the median below the ceiling, which is why the grip is now derived from the span the ruler
actually measured.

### Set 3, same day: build 654's own fix had a regression, and the three rows are what moved

Scott filmed a third set of each and exported again (one capture looked duplicated on save; the
export shows 20 distinct rows and no duplicate lift+set, so the second save was idempotent).

| lift | set | before | **after both fixes** |
|---|---|---|---|
| Bench | 1 / 2 / 3 | −10.6% / +1.5% / −2.4% | unchanged |
| Push Press | 1 / 2 / 3 | +20.7% / +1.3% / −5.4% | unchanged |
| Pendlay Row | 1 / 2 / 3 | +23.1% / −60.5% / −58.4% | **−7.4% / −1.1% / −14.0%** |

Median absolute error across the nine paired takes **10.6% → 5.4%**; worst case **60.5% → 20.7%**.
Only the three rows and the 10-08 squat move; the other ten captures are bit-identical.

**THE REGRESSION WAS MINE, FROM 654, AND SET 3 FOUND IT IN UNDER AN HOUR.** The grip floor
correctly put the shoulder ruler at 0.587 on that take. The agreement tolerance was the looser
ruler's uncertainty **doubled**, so it became **1.174** — and at that width the shoulder ruler
"agreed" with a plate 3.5× away and a body ruler 1.85× away. All three formed ONE cluster
anchored on the vaguest witness present, and the plate (stated 0.0133, so 5,625× a body ruler's
weight) then took **99.5%** of the blend.

So loosening a ruler was buying it the power to drag other witnesses into a cluster. A ruler that
cannot tell 1.85× from agreement is abstaining, and an abstention must not vouch for a third
witness. `MAX_SCALE_AGREEMENT_TOLERANCE` caps the window at 0.4 — what a normally-stated ruler
already asked for — so it can only ever make the test **stricter**, never admit a pair the old
code refused. The loosened ruler still loses weight in the blend, which is the point of the floor.

`a-vague-ruler-cannot-vouch-for-anyone.test.ts`. Two of three mutations caught; the third
("implement the cap by clamping each uncertainty instead") turned out to be algebraically
identical, which is a refactor rather than a mutation. The "stricter only" assertion needed
`corroborated` rather than `agreedSources`, because two body rulers that DISAGREE are averaged by
the body-ruler fallback anyway and the weaker assertion could not tell the two apart.

**Scott's own read confirms the diagnosis on the row**: "first 3 reps were .5 m/s in both
directions, low then high then low". The export's reps 1–3 are 0.61 / 0.67 / 0.58 — low, high,
low — against the OVR's 0.87 / 1.12 / 1.12. Concentric and eccentric both low by the same factor
is the signature of a uniform SCALE error, not a segmentation one, which is exactly what the
0.42× scale was.

**Still open:** the row is the only lift not inside 15%, and no ruler on set 3 is right — truth
sits between the body rulers (−21%) and the shoulder ruler (+46%). The press's set-1 +20.7% is
also untouched by any of this.

## The detector was retrained, and this is the only thing left that can fix the row, 2026-10-09

Scott, on the three rows still being the one lift outside 15%: *"Why didn't you fix everything?
It's no use testing the camera if everything isn't fixed and now we're wasting more time. Fix the
row. Then reupload."*

**He is right, and the row cannot be fixed by weighting body rulers, which is why the morning's
three fixes did not reach it.** On set 3 the four candidates bracket the truth and no combination
of them lands on it: `body_3d` and `depth` read −21%, `shoulder_width` reads +46%, and truth sits
between them. Set 1 is the same shape in the other direction. Fitting a bone preference or a
per-ruler weight to close that gap would be fitting one number on one lift, which is what
`FITTED_OVERRIDES` stays empty to prevent — and it would move the bench and the press, which are
already inside 5%, because every ruler uncertainty is SHARED (see CLAUDE.md, "one code path,
per-lift values").

What the row needs is the one ruler in the scene whose real size is KNOWN, and that is the object
(Rule #5: "a number corroborated by one system is not a trusted number, it is an assertion").
That ruler has never worked. It is recorded here three sessions running:
`plateScaleIfAdmitted` 3.9× / 4.7× / 1.9× too small on 2026-10-07, every gate refusing it
correctly, and the barbell class producing `candidatesSeenOfClass: 0` on every barbell take ever
filmed. The cause was recorded at the same time: the model was trained on **43 labelled boxes
across 41 images**, barbell 3 of them.

### What was done

All 266 images were labelled on 2026-10-07 (1,611 boxes; barbell 3 → 146). The model is now
trained on them. 100 epochs requested, stopped at **epoch 84** by its time limit; the best
checkpoint is **epoch 59** (mAP50 0.4755) and the 25 epochs after it never beat it, so the run
had plateaued and `best.pt` is the right artifact rather than a truncation.

**mAP is the wrong headline and `scripts/med-ball-detector/validate_box_size.py` exists because
of it.** The pipeline divides a plate's nominal diameter by the box's long edge in pixels, so a
box 2× too large reports a scale 2× too small — and a detector can post a respectable mAP with
systematically oversized boxes, because a 0.5 IoU threshold tolerates a lot of slack. That is
precisely what the old model did. So the measurement is the ratio of long edges against
IoU-matched ground truth, at the pipeline's own `minDetectionConfidence` of 0.25, on the 41
held-out val images:

| class | gt boxes | matched | recall | size ratio (median) |
|---|---:|---:|---:|---:|
| plate | 96 | 77 | 80% | **1.01** |
| dumbbell | 53 | 23 | 43% | 1.00 |
| barbell | 30 | 19 | 63% | **1.03** |
| baseball | 20 | 10 | 50% | 1.08 |
| golf_ball | 11 | 4 | 36% | 1.10 |
| kettlebell | 6 | 5 | 83% | 1.13 |
| tennis_ball | 6 | 5 | 83% | 1.12 |
| med_ball | 5 | 2 | 40% | 1.18 |
| **all** | 227 | 145 | 64% | **1.03** |

The two rows that carry the barbell lifts are `plate` 1.01 at 80% recall and `barbell` 1.03 at
63%, against a shipped model whose plate boxes were 2–7× too large on real takes and whose
barbell class had never produced a single detection.

**The 225 new images are also the half that matters**, which is why a box-size fix is plausible
from labelling alone: they are 1440×1920 portrait with objects at 2–15% of the frame — the
geometry the phone hands the detector — against 26–56% in the 41 close-ups the old model was
trained on. A detector trained on close-ups predicts boxes too large, which a scale pipeline
reads as a scale too small. The measured symptom and the dataset geometry agree.

### Three caveats, none of them optional

- **`med_ball` (n=2) and `golf_ball` (n=4) medians mean nothing.** Two matched boxes is not a
  measurement. The val split was fixed before anybody knew which classes were thin.
- **Recall is modest and that is the acceptable half of the trade.** A box the pipeline refuses is
  worth nothing, and the old model's boxes were refused on every take — so 80% of plates at the
  right size beats 100% at 2×. Rule #1 is unaffected: a take whose object is not found still
  writes its numbers off the body rulers, with the caveat.
- **This measures `best.pt`, not the shipped `.mlpackage`.** `coremltools` converts on Linux but
  cannot `predict()` — that needs macOS. The export is the same graph at fp16, a real if small
  difference. **The shipped proof is `plateBoxToExpectedRatio` near 1.0** in the next filmed set's
  `trackingDiagnostics.objectGate`, which has been in the export since build 652 and exists for
  exactly this question. Beside it, `plateScaleIfAdmitted` is the number to read against the
  sensor's required scale, and `candidatesSeenOfClass` for the barbell is the one to read for the
  secondary witness that has never held a lock.

### What is NOT claimed

**Nothing here says the row is fixed.** It says the row's remaining error has one candidate cause
left, that cause is now measurably better on held-out data, and the take that proves or disproves
it has not been filmed. No constant moved, no gate loosened, no ruler reweighted — if the new
boxes are still wrong the gates will refuse them exactly as before and the row will read what it
reads today. That is the correct behaviour and is the reason the gates were not touched in the
same change.

### The ratchet, and the failure it exists for

`shared/the-shipped-detector-knows-every-class-we-ask-for.test.ts`. `targetLabel` hands Vision a
class NAME; a name the model does not carry produces no error, no log and no detection, so the
diagnostics read **exactly** as they do for a mode that passes no `trackingMode` at all — Rule
#4's "indistinguishable from being off and worse". A retrain is where a class gets renamed,
dropped or reordered, because the dataset yaml decides the list and nothing downstream complains.

It scans in both directions and holds no list of its own: the modes come out of the Swift
allow-list, the classes out of the shipped model's own protobuf label vector, and every mode must
be a class. It matches the **tagged** protobuf form (`0x0A <len> <bytes>`) rather than a bare
substring, and that is load-bearing — each of the eight names also appears twice in the model's
metadata, so on a doctored model with `barbell` dropped from the label vector the bare search
passes and the tagged search fails. Four mutations caught: an unknown mode, an unknown secondary
label, a missing model file, and the bare-substring discriminator.

## The plate ruler claimed to be four times more precise than the detector it reads, 2026-10-09

Found while projecting what the retrained detector does to the Pendlay Row, which is the right
time to find it: the retrain is what makes the plate's weight matter.

`computeReferenceObjectScale` returns `knownRealSizeM / measuredPixelSize` and propagated the
**numerator's** uncertainty only — `toleranceM / knownRealSizeM`, the plate's casting tolerance,
6mm on 450mm, **1.3%** — with nothing said about the denominator. That denominator is a CoreML
box's long edge, and it is the least certain term in the calculation by a factor of four:
`validate_box_size.py` measures its relative MAD at **0.056** on 77 held-out plate boxes (barbell
0.049 over 19, dumbbell 0.051 over 23 — the three agree, and the widest is the one to state).

The blend weights by 1/σ², so understating the noise fourfold overstated the plate's weight by
**~18×**: 225× a body ruler's where the measurement supports 12×. That is the mechanism behind
build 653's bug rather than a separate one — it is why a plate 60% wrong could carry 100% of a
vote against two body rulers that agreed with each other to 3%.

`measurementUncertaintyFraction` is the missing term, combined in quadrature because the two are
independent (how big the disc is, and how well the detector boxed it). It **defaults to zero**, so
a coach's own tape measure still states 0 and no other caller changes. A measurement replacing a
term that was simply absent — the same move as the grip floor, and the one the learning-loop note
argues for in words: the blend is already inverse-variance weighted and has only ever been handed
guessed variances.

**It is a property of the DETECTOR, not of a movement**, measured on 77 boxes across 41
photographs of other people's gyms, so it is shared by all 269 identities and goes nowhere near
the per-lift registry. `FITTED_OVERRIDES` stays empty.

**NOTHING IN THE CORPUS MOVES.** Every 2026-10-09 take whose plate carried weight had it stepped
out by 653/655, so no currently-correct take has a weighted plate. This takes effect only once the
detector produces admissible plates, which is what the retrain is for. Whole unit suite green;
`the-plate-states-the-detectors-own-noise.test.ts`, mutation-tested six ways (reverting to the
tolerance alone, adding instead of quadrature, the constant at 0, the constant at 0.5, dropping
the negative guard, and the ruler no longer passing it).

### What a right-sized plate does to the row, projected

Replaying row set 3's own candidates (`body_3d` and `depth` at −21%, `shoulder_width` at +46%,
truth between them) against a plate at each box size, with the new uncertainty:

| box size | plate vs truth | blend vs truth | plate weight |
|---|---|---|---|
| 1.00× | 0% | **−1.6%** | 92% |
| **1.03×** (measured median) | −3% | **−4.3%** | 92% |
| 1.10× | −9% | −10.0% | 92% |
| 1.16× (measured p90) | −14% | −14.3% | 92% |
| 1.25× | −20% | **−20.1%** | 92% |
| 2.42× (what shipped) | −59% | −14.0% | **stepped out** |

Today the row reads **−14.0%** on its body rulers alone.

**THE TAIL IS OPEN AND NO GATE WAS INVENTED FOR IT.** Read that table honestly: the blend follows
the plate at every box size the guards admit, and the step-out only fires when the plate is ~2.4×
off. A plate 25% wrong still agrees with a body ruler inside the tolerance, carries 92%, and takes
the row to −20% — **worse than no plate at all**. 6% of val plates box past 1.25×.

Three reasons that is recorded rather than gated:

- **The band has never been observed on a real take.** Every plate the pipeline has seen was
  grossly wrong (2–7×) and correctly refused. Fitting a gate to a projection is how the refusals
  this repo has already had to unship got written.
- **`plateBoxToExpectedRatio` reports it directly and has never been read on a real take** — it
  shipped in 652, hours ago. The measurement that would justify a gate arrives with the next
  filmed set.
- **A tighter agreement tolerance is the obvious lever and would break the body rulers.** 25%
  disagreement is inside `max(σ)×2`, and the body rulers need that width to cluster at all.

So: the honest uncertainty ships, the retrain ships, and what to read next is
`plateBoxToExpectedRatio` beside `plateScaleIfAdmitted`. If the box lands near 1.0 the row is
solved; if it lands at 1.2–1.5 the next piece of work is a corroboration rule that can tell a
25% disagreement from agreement, and it will be written against a measured take rather than this
table.

## State of the per-lift registry, verified 2026-10-16 (before the upper-body session)

Scott, about to film: "I had opus separate the cameras ... it's close to almost 300 camera
systems, that way changing accuracy on the bench press didn't change accuracy on squats ... Go
over what opus did, make sure each camera is actually separate."

Checked against the code on `3aedf553`, with the registry's own tests re-run (38 cases, green):

**What IS separate.** `shared/camera-tunables-by-lift.ts` hands out one fresh record per
identity -- 54 filmable exercises plus 216 skill drills, 270 records -- and
`every-filmable-thing-has-its-own-numbers.test.ts` scribbles on one to prove the other 269 are
untouched. Each record carries twelve lift numbers (`minRomFractionOfHeight`,
`maxRomFractionOfHeight`, `travelOnsetMarginM`, `maxPeakToMeanRatio`, `driveOnsetFraction`,
`maxDeviationFractionOfHeight`, `maxCountTrimPerEdge`, `minCountTrimOddness`,
`heightRulerUncertainty`, `depthRulerBias`, `depthRulerUncertainty`, `maxShoulderSpanSpread`) and
eleven gates copied per TRACKER (nineteen trackers: bar, squat, deadlift, overhead_press,
olympic, kb_swing, med_ball, golf_swing, baseball_swing, jump, sprint, mechanics,
horizontal_load and the rest). `summarizeTrackedSet` reads them off the record; the arbiter
takes them per capture at both native entry points.

**What that separation MEANS, and what it does not.** Every one of the 270 records holds the
SAME values today, because `FITTED_OVERRIDES` is empty: no number has yet been fitted on one
lift in isolation. The registry is the machinery that lets a bench-only fit stay bench-only; it
is not evidence that the bench has been calibrated apart from the squat. Every refit so far was
applied to the shared mechanism on purpose and moved all 270 together, because each was fitted
across several movements or is a rule rather than a number: `DRIVE_ONSET_FRACTION` 0.07 -> 0.04
(thirteen sets, five movements), the plate stating the detector's own noise, the agreement cap,
the lone-plate step-out, the grip floor.

**What is STILL SHARED, read straight off a module constant, each with its reason.** A reader
should know these before concluding that a bench change cannot reach the squat:

| constant | value | where | why it is shared |
|---|---|---|---|
| `BIACROMIAL_HEIGHT_FRACTION` | 0.23 | pose-tracking.ts | anatomy, not a fit |
| `BIACROMIAL_TOLERANCE_FRACTION` | 0.2 | pose-tracking.ts | the shoulder ruler's stated noise floor; a property of the landmarks |
| `MAX_SCALE_AGREEMENT_TOLERANCE` | 0.4 | pose-tracking.ts | the blend's agreement window, a rule (the 654 regression) |
| `BODY_3D_CORRECTED_UNCERTAINTY` | 0.2 | body-3d-ruler.ts | set from seven paired benches on 2026-09-30, BEFORE the registry existed; the one shared number with a single-lift pedigree |
| `BODY_3D_MEASURED/UNCORRECTED_UNCERTAINTY` | 0.05 / 0.3 | body-3d-ruler.ts | 3D-pose properties |
| `COREML_BOX_LONG_EDGE_UNCERTAINTY` | 0.056 | pose-tracking.ts | measured on the detector's held-out boxes; a property of the detector |
| `EDGE_OVERSIZED_AMPLITUDE_RATIO` | 1.6 | bar-tracking.ts (local) | the row's pickup rule |

The `BODY_3D_CORRECTED_UNCERTAINTY` row is the one to watch: it was fitted on benches and sits
shared. By CLAUDE.md's own test ("could somebody fit this from one take") it belongs in the
registry the way `maxShoulderSpanSpread` was moved there on 2026-10-08. Not moved today -- a
move on the morning of a filming session is how a number drifts -- but it is the next
candidate, and until then a bench-fitted body_3d uncertainty would move the squat.

**Why "5% one day, 40% a few days later" is not the registry failing.** Rule #6 (2026-10-09):
the same lift on the same build disagrees with itself by 6-24% between two sets minutes apart
(bench ROM 25.7 vs 32.5cm on build 637). A single take lands anywhere in that cloud, so one
session reads as a win and the next as a regression with no code change between them. The
`repeatability` block in the admin capture download measures it per lift. Before any constant
moves today, the spread across today's sets is read first.

## Three 2026-10-08 changes that never got a section here, written down 2026-10-16

Each shipped with a full commit message and no note in this file or CLAUDE.md, which is the
drift the notes exist to prevent. Recorded from the commits, nothing re-derived.

- **`12eb33ac` -- `MAX_SHOULDER_SPAN_SPREAD` was a number fitted on one Pendlay Row and sat as a
  shared constant deciding whether the shoulder ruler votes on all 269.** 0.4 was chosen
  2026-10-06 to refuse build 632's row (self-disagreement 0.464) while keeping the press (0.063)
  and the bench (0.21). It is `maxShoulderSpanSpread` in the registry now, copied identically into
  every record, and `shoulderWidthScaleFromFrames` takes it as a defaulted parameter. No number
  moved. **And the copy test had no exhaustiveness check**, which is how the field arrived
  unpinned: `camera-tunables-are-a-copy.test.ts` now asserts every key in
  `SHARED_CAMERA_TUNABLES` has a pin, which found five more unpinned since the registry landed
  (`maxPlausibleAccelG`, `occlusionMinGapMs`, `occlusionMaxGapMs`, and `maxCountTrimPerEdge` /
  `minCountTrimOddness`, which have no constant left to pin against because bar-tracking.ts reads
  them straight off the record -- named in `REGISTRY_IS_THE_SOURCE` as the end state, not an
  exemption).
- **`894849c8` -- a hinge is visible at its extreme, not at its median.** The 2026-10-08 RDL
  recorded `measuredPosture.torsoFromVerticalDeg` 7.13 over 436 frames beside a comment promising
  "approaching 90 on a hinge". The statistic is a MEDIAN and a hinging athlete is upright between
  reps, through the setup and at the finish, so the median sits near zero however deep the hinge
  goes; the 2026-10-06 claim that this field would have caught the mislabelled RDL was wrong.
  `torsoFromVerticalP90Deg` (the 90th percentile, the bottom of the rep) and
  `torsoAtLongestSpanDeg` (the torso angle on the frame whose nose-to-ankle span was longest, the
  frame the height ruler is most wrong on) are recorded beside it. Records and gates nothing.
- **`45bd0815` -- a floored peak says how far it was floored, and what it was read from.** The
  same RDL reported peak = mean = 0.72 m/s on every rep against the OVR's 1.70, and the only
  trace in the export was `trace.repPeaksFlooredToMean: 4` -- a count, so a rep floored by a hair
  and one floored by a factor of two read identically. Each rep now carries `rawPeakMps` (what the
  instantaneous peak was before the floor or cap), `peakFloored`, `peakCapped`,
  `peakSamplesInWindow`, `peakSamplesBelowConfidence` and `peakUsedRawFallback`. Records and
  gates nothing; the next hinge take says whether the floor is hiding a drive window on the wrong
  phase.

## Three lifts beside OVR, 2026-10-19 — the export came back empty, and why

Scott, opening the session: "remember take notes on what we've tried so we don't keep doing
wrong things, I'm using jump squat for box jump on the OVR, my camera didn't record the first 5,
so count just the last 5 reps." This section is the running log for the day. Nothing below moves
a constant; `FITTED_OVERRIDES` stays empty.

### What was filmed, and what the server saw

Three lifts on the **admin account** (the first calibration session there -- every earlier
corpus was filmed on the demo athlete, see below), each saved through `POST /api/admin/my/log`:

| UTC | save | clip | lift (OVR) |
|---|---|---|---|
| 19:13:54 – 19:15:11 | 200 ×4 (one 401 at 19:13:56, a stale session, retried) | 201 at 19:14:40 | Back Squat 135 × 5 |
| 19:17:18 | 200 | 201 at 19:17:17 | Box jump; OVR running **Jump Squat 1 lb × 12** |
| 19:20:24 – 19:21:16 | 200 ×3 | 201 at 19:21:15 | Deadlift 135 × 8 |

Then at 19:21:42 `GET /api/admin/capture-export.json` answered in 13 ms with
`captures: [], skillCaptures: []`. Every save landed and every clip uploaded; the one file
calibration reads showed nothing.

### Why: four athlete-only gates in a row, each correct on its own

Read off the code, not guessed; each one names its function:

1. **`captureField` in `submitWorkoutLog` (server/storage.ts)** withholds `barPathTrace`,
   `armPathTrace` and the skeleton frames from an account with no `biometric_waiver` consent on
   file, and stores everything else. Correct, and role-blind.
2. **`toPublicUserWithSections` (server/auth.ts)** computed `biometricReleaseRequired` -- the
   flag that makes the workout screen ASK before opening the camera -- inside
   `if (user.role === "athlete")`. A coach or admin, whom `cameraAccessFor` lets film by role
   alone, got no flag, so `startTracking` in workout.tsx opened the tracker without asking.
3. **`recordBiometricRelease` (server/storage.ts)** answered "Not found." to any role but
   athlete, so even a coach who found the dialog could not have agreed. The route above it
   (`POST /api/account/biometric-release`) took any signed-in account from the day it was
   written -- the middleware was honest and the method was not.
4. **`getStoredCapturesForReplay` (server/storage.ts)** -- the export's query -- required a
   non-empty `barPathTrace`, which is precisely the column gate 1 withholds. The tracking
   report (`getRecentTrackedSetsForAdmin`) uses the evidence-column rule and would have shown
   the three sets; the export did not, and said nothing about why.

So: offered Record, filmed, numbers stored, trace withheld by consent, export blind to a set
without a trace. The same shape as the day's other find (Opus, the profile dialog: "a trigger
must never be gated more loosely than the thing it opens"), in the consent direction.

### What changed (server-side, ships on Render; no number moved)

- `shared/roles-that-film-their-own-training.ts` names the set {athlete, coach, admin} once.
  `toPublicUserWithSections` computes both release flags for that set, with the adult test
  role-first (an admin row may carry no date of birth and must not read as a minor waiting on a
  guardian); `recordBiometricRelease` accepts the same set and keeps the guardian rule for an
  athlete minor. `a-filming-role-is-asked-for-the-release.test.ts` holds the set equal to what
  `cameraAccessFor` grants by role.
- `cameraCaptureEvidence()` is the ONE membership rule, read by the tracking report and the
  export alike. A capture whose trace was withheld is a row in the export with
  `barPathTrace: null` and `traceAbsentBecause: "no_biometric_release_on_file_for_this_account"`
  (or `"no_trace_stored"` when consent is on file and the trace is still absent). Same principle
  as the report: a capture that lost part of itself is visible AS that, never absent.
- `biometric-capture-gate.itest.ts` drives both on real Postgres: an admin and a coach are
  asked and can agree; a trace-less capture appears in the export with the reason, and after
  the release the same save carries its trace.

### What is lost, and what is not

The three traces from today were never stored -- the gate was right to withhold them and there
is nothing to recover. The velocity, range of motion, jump height, rep breakdowns, trust scores
and `trackingDiagnostics` for all three sets ARE in the database and will be in the next export
download. The video is on the server too. **Next:** Scott accepts the biometric release once
(the workout screen now asks before Record on the admin account); every set after that carries
its trace and its skeleton frames.

### The old corpus is gone from production, and why

The capture export on 2026-10-09 carried 20 captures; today it would carry 0 even with the fix,
before today's three. Those sets were filmed on the demo athlete (Scott, 2026-10-11: "all my
numbers I've ever recorded were lower weights at testing numbers only" -- on Jordan), and that
account was purged with the other seven on 2026-10-11. `workout_set_entries` has **no foreign
keys** (the offload job's own line this morning: "1213 rows hold frames but none joined to a
day: 1213 have no entry ... the table has 0 foreign keys"), so the set rows survived the cascade
as orphans while their log entries did not -- and every reader joins through the entry. The
20-capture replay corpus in the repo (`count-trim-never-empties-a-set.test.ts` and the OVR
fixtures) is unaffected. Deleting the orphans and restoring the keys is a separate change
awaiting Scott's word, not part of this one.

### What was tried today, in order

1. Suspected the saves never left the phone (build 625's class). Ruled out by the Render log
   above: every POST answered 200, every clip 201.
2. Suspected the export query. Confirmed: `isNotNull(barPathTrace)` and the consent gate.
3. Tried to read today's numbers straight off the production database from the sandbox -- not
   possible (the environment's network policy refuses the Postgres host; HTTPS only). The
   numbers wait on the re-downloaded export.
4. Nothing fitted. Rule #6: with no Forge number in hand there is no scatter to measure and no
   bias to fit.

### OVR ground truth, 2026-10-19 (Scott, 36, all 135 lb except the jump squat at 1 lb)

Per rep: Avg m/s / Peak m/s / ROM in / Avg W / Peak W / TPV s / EAI.

**Back Squat 135 × 5** -- set 0.86 / 1.30 / 29.3 / 516 / 781 / 0.60 / 2.17

| rep | avg | peak | ROM | avg W | peak W | TPV | EAI |
|---|---|---|---|---|---|---|---|
| 1 | 0.93 | 1.47 | 28.5 | 561 | 884 | 0.54 | 2.68 |
| 2 | 0.95 | 1.49 | 28.9 | 570 | 892 | 0.53 | 2.76 |
| 3 | 0.86 | 1.29 | 29.1 | 514 | 776 | 0.56 | 2.21 |
| 4 | 0.75 | 1.03 | 29.4 | 450 | 619 | 0.63 | 1.61 |
| 5 | 0.82 | 1.22 | 30.9 | 489 | 735 | 0.76 | 1.60 |

**Jump Squat 1 lb × 12, the OVR stand-in for the box jump.** The camera missed the first reps,
so **Forge's box jump is compared against OVR reps 8–12 only** (set-level OVR numbers include
the seven the camera never saw and are NOT the comparison):

| rep | avg | peak | ROM | avg W | peak W | TPV | EAI |
|---|---|---|---|---|---|---|---|
| 8 | 1.59 | 2.99 | 28.0 | 7 | 13 | 0.13 | 22.12 |
| 9 | 1.48 | 2.73 | 26.8 | 6 | 12 | 0.10 | 25.23 |
| 10 | 1.46 | 3.00 | 26.9 | 6 | 13 | 0.17 | 17.55 |
| 11 | 1.59 | 2.67 | 27.7 | 7 | 11 | 0.17 | 15.61 |
| 12 | 1.49 | 3.07 | 26.9 | 6 | 13 | 0.16 | 18.94 |

(For the record, reps 1–7: 0.32/0.73/35.2; 1.59/2.82/28.5; 1.60/3.07/28.8; 1.51/2.82/28.9;
1.52/3.00/27.9; 1.50/3.03/28.5; 1.06/1.65/30.6. Set 1.39 / 2.63 / 28.7 / 5 / 11 / 0.21 / 16.75.)
Note the OVR's ROM here is the bar's travel on a loaded jump squat, not a jump height; the
comparable Forge number is the hip's takeoff velocity and the countermovement, not
`jumpHeightCm`. A 1 lb load makes the OVR's power columns meaningless.

**Deadlift 135 × 8** -- set 0.89 / 1.59 / 22.0 / 538 / 955 / 0.33 / 4.74

| rep | avg | peak | ROM | avg W | peak W | TPV | EAI |
|---|---|---|---|---|---|---|---|
| 1 | 0.89 | 1.58 | 22.1 | 537 | 950 | 0.35 | 4.50 |
| 2 | 0.98 | 1.78 | 22.5 | 589 | 1066 | 0.32 | 5.51 |
| 3 | 0.97 | 1.73 | 22.4 | 583 | 1041 | 0.31 | 5.50 |
| 4 | 0.92 | 1.65 | 21.5 | 551 | 991 | 0.31 | 5.24 |
| 5 | 0.84 | 1.49 | 21.4 | 505 | 892 | 0.33 | 4.48 |
| 6 | 0.88 | 1.53 | 22.3 | 526 | 917 | 0.34 | 4.49 |
| 7 | 0.93 | 1.68 | 23.2 | 556 | 1008 | 0.34 | 4.80 |
| 8 | 0.77 | 1.29 | 20.9 | 461 | 776 | 0.37 | 3.43 |

The Forge columns for all three go beside these the moment the re-downloaded export is in hand.

## Three lifts beside OVR, 2026-10-19: the input changed, not the code

Scott, handing over the export: "Calibrate, but take notes of everything ... we got 5% accuracy
one week then the next week we started at 40%, that cannot happen."

**NOTHING WAS REFITTED THIS SESSION, AND THE REASON IS THE SESSION'S OWN FINDING.** The pipeline
has not changed since `e40ea299` (2026-10-09). Fable's commit earlier the same day, `839f8756`,
touches `server/auth.ts`, `routes.ts`, `storage.ts`, `shared/schema.ts` and a gate test -- no
file that produces a number. So every difference below against the 2026-10-08 session was
produced by the SAME measurement code, and the one variable that moved is an INPUT.

| lift | OVR (set 1 / set 2) | Forge | error |
|---|---|---|---|
| Back Squat 135x5 | 74.6 / 73.7 cm | 70.6 / **72.6** | -5.3% / **-1.5%** |
| Back Squat mean velocity | 0.862 / 0.84 m/s | 0.81 / **0.84** | -6.0% / **0.0%** |
| Romanian Deadlift 135x8 | 56.0 / 57.4 cm | 65.2 / 64.3 | **+16.5% / +12.0%** |
| Box Jump (OVR "jump squat") | 71.5 / 66.7 cm | 69.1 / 58.1 | -3.3% / -12.9% |

The OVR reports ROM in INCHES; every figure above is converted. The jump squat's setup rep is
excluded from the OVR side on Scott's instruction ("rep 1 is my setup rep") -- counting it moves
that set's ROM by +4.8% and its mean velocity by -4.0%, which is the size of the error it would
introduce if Forge counts it and `outlierAgainstSet` does not flag it.

### THE BACK SQUAT IS THE BEST STANDING RESULT THIS PIPELINE HAS PRODUCED, AND THE HEIGHT IS WHY

Set 2 reads -1.5% on range of motion and **0.00 m/s on the mean** (0.84 against 0.84). Three
witnesses, and `height` is in the candidate list for the first time on this account:
`height` 0.00339639, `shoulder_width` 0.00433825, `body_3d` 0.00412932. The required scale is
within 1.5% of the height ruler's own figure, so the height ruler effectively decided the take
and was very nearly right.

It is in the list for the first time because **2026-10-19 is the first session where
`users.heightIn` was set on this account** (75 in every capture). Until that morning no route
would accept a height from an admin -- `PATCH /api/athlete/profile` was `requireRole("athlete")`,
and the menu entry that opens the dialog, and the dialog's own mount, were athlete-only (four
gates, fixed the same day; see CLAUDE.md). `calibrateFromFrames` takes `heightIn` and produced
nothing without it, so every standing lift this account filmed before today was scaled with the
height ruler absent.

### AND THE SAME INPUT IS THE RDL'S REGRESSION: -3.7% ON 10-08, +12.0% TODAY

The hinge was taken from -7.0% to 0.0% on 2026-10-05 by `postureForExercise` returning
`bent_over`, and read -3.7% on 2026-10-08. It is `bent_over` today too -- `calibration.posture`
says so -- so `postureAllowsHeightCalibration` is false and the height RULER correctly abstains.

**`body3DScaleFromFrames(rawFrames, heightIn, limbSpansUnits)` takes the height as well**, and is
documented as "corrected by the athlete's height when Vision scaled to a reference stature"
(build 564). So a height arriving on the account moves `body_3d` on EVERY lift, including the one
where the height ruler is excluded and nothing is left to contradict it.

What the blend shows on RDL set 2:

- `shoulder_width` 0.00402663, `body_3d` 0.00403251 -- **agreeing to 0.146%**
- the scale the sensor requires is 0.00359453 -- **both are 12% high**
- `plate` 0.00205555 is present and 42.8% BELOW what is required; `plateSteppedOut: false`
- `blended: false` -- one candidate won, not a blend

This is Rule #5's failure stated exactly: two body rulers built from the same landmarks agree
with each other, corroborate nothing, and are wrong together. The 2026-10-07 bench was the same
shape in the other direction (two body rulers 0.7% apart and both 27% low).

**NO CONSTANT WAS FITTED TO CLOSE IT, for three reasons.** The lever is
`BODY_3D_CORRECTED_UNCERTAINTY` or the height correction inside `body-3d-ruler.ts`, both SHARED
across all 269 records (`FITTED_OVERRIDES` is still empty), so moving either moves the back squat
that is currently at -1.5% and the box jump with it. The RDL's bias (+12%) now exceeds its
set-to-set spread (-1.4%) for the first time, which by RULE #6 makes a fit admissible in
principle -- but on ONE hinge, on the first session this input has ever existed, with the
standing lift moving the opposite way on the same change. And a constant fitted at the end of a
long session is how a bad one gets in. **What settles it is one more hinge filmed with the height
on file**, read against the sensor, beside a standing lift as the control.

### THE SCATTER IS NOW SMALLER THAN THE BIAS ON THE BARBELL LIFTS, WHICH IS NEW

RULE #6 exists because a 10-25% bias was being fitted out of a 6-24% spread. Today, same
athlete, same load, minutes apart:

| lift | Forge set1 -> set2 | the SENSOR's own |
|---|---|---|
| Romanian Deadlift | **-1.4%** | +2.5% |
| Back Squat | **+2.8%** | -1.2% |
| Box Jump | **-15.9%** | -6.7% |

Forge's barbell repeatability is now comparable to the sensor's own, against 1.26x-1.68x on the
2026-10-09 corpus. **The jump is the exception and is 2.4x the sensor's spread**, which is where
the remaining scatter work is -- not on the bar.

### THESE THREE TAKES BELONG IN THE ACCURACY LEDGER AND ARE NOT IN IT YET (2026-10-23)

`shared/accuracy-ledger.ts` is the committed record this session's own finding asked for -- "we
got 5% accuracy one week then the next week we started at 40%, that cannot happen" -- a row per
sensor-paired take carrying its INPUTS beside its error, replayed twice: at the uncertainties it
was measured with, which must reproduce the scale the phone shipped, and through the live
constants, whose answer is pinned so the next refit reds a test instead of silently rewriting
what an old comparison meant.

**It has four rows, from 2026-10-04 and 2026-10-05, and none of these three.** They were tried
and refused, which is worth recording because the refusal is the mechanism working. The candidate
scales written down above are real but the `body_3d` figure in them is the POST-COLLAPSE witness
-- the geometric mean of the raw body_3d and depth candidates, which vote once (Rule #3, build
578) -- so the raw `depth` is absent, and a row without it cannot reproduce its own shipped
scale. A row that cannot be replayed is exactly the fiction the ledger exists to refuse, so prose
is not a source for one; the faithful-record assertion would have caught it rather than a reader.

**What the next export has to yield per take, so the entry is mechanical:**
`calibration.scaleBlend.blendTrace.inputs` (the RAW candidate rows, before the collapse),
`calibration.scaleBlend.rulerUncertainties` (what each ruler stated ON THE DAY -- the half that
keeps going missing), the take's own `scaleFactor`, the reported range of motion, the sensor's
reading, `calibration.posture` and `heightIn`. Everything but the sensor's number is already in
the admin capture download, so this is transcription, not new instrumentation.

**And the ledger's first use found the drift it was built for, in the test suite rather than in a
session.** Two pinned OVR guards had been blending a frozen shoulder-ruler uncertainty with a
LIVE `HEIGHT_RULER_UNCERTAINTY`, so `e70cc096`'s refit of `BIACROMIAL_TOLERANCE_FRACTION`
(0.1 -> 0.2, 2026-10-06) moved all four sealed takes by 4.2 to 9.6 points -- the 10-05 Back Squat
changing SIGN, +5.97% to -3.58% -- with nothing going red for seventeen days. See CLAUDE.md,
"THE LEDGER, AND THE TWO GUARDS THAT CERTIFIED A BLEND NO BUILD EVER PRODUCED".

### THE JUMP SET MEASURED A BOX THAT WAS NOT THERE

Scott filmed JUMP SQUATS and logged them against Forge's `Box Jump`, which is the filmable
plyometric ("jump squats on OVR is the box jump on forge"). The row carries
`boxHeightIn: 24`, so `usesBox` is true, and two things follow from one flag:

- `detectBox: usesBox === true` -- the rectangle detector hunts a box top that is not in frame.
  `objectSystem` confirms it ran: `declared: "box"`, `boxDetector: true`.
- `jump-tracking.ts:840`, `const applied = boxSet ? false : applyGravityCorrection(...)` --
  **the gravity ruler stands down**, `standDownReason: "box_set_has_no_flat_jump"`. The export
  confirms it: `gravity: {applied: false}`.

A jump squat IS a flat jump: it lands where it took off, which is the exact movement the gravity
ruler models and the exact reason it stands down on a real box set. So the one ruler suited to
what was filmed was switched off by a flag describing a different exercise.

The box candidate is also the odd one out by a wide margin -- `box` 0.002313 against `height`
0.003082, `body_3d` 0.003590, `shoulder_width` 0.003690 on set 2 (and 0.002408 against
0.003380 / 0.003555 / 0.004254 on set 1). The ruler of known size disagrees with every body
ruler by ~35%, on a box the detector should not have been looking for.

**This is a LABEL fix, not a code fix**: clear `boxHeightIn` on the row, or film jump squats
against an exercise whose `usesBox` is false, and the gravity ruler returns. Recorded rather than
coded around, because `usesBox` is doing its job correctly for a real box jump.

### REP COUNTS MISSED ON HALF THE BARBELL SETS, WITH SAMPLING BESIDE THEM

- Romanian Deadlift set 2: **7 reps for a logged 8**. `sampling`: 565 samples, 27 dropouts,
  `cadenceHeld` 0.812, largest gap **0.834s**.
- Back Squat set 2: **4 reps for a logged 5**. `sampling`: 1 dropout, `cadenceHeld` 0.995.
- Romanian Deadlift set 1: 8 of 8, but rep 8 reads 36.4 cm against a 65 cm median and the set's
  `barPathDeviationCm` is 9.9 against set 2's 1.8. Per-rep ROM 57.8 / 69.2 / 75.6 / 58.7 / 65.1 /
  58.4 / 71.6 / 36.4 -- a poor take, where set 2's are 65.6 / 64.7 / 66.4 / 63.6 / 63.6 / 64.1 /
  61.9.

The RDL's miscount arrives with a measured cause (the 2026-10-07 press did the same at
`cadenceHeld` 0.854). **The back squat's does not** -- a near-perfect take losing a rep is the
segmenter, not the sampling, and is the one to chase.

### `measuredPosture` STILL CANNOT SEE A HINGE, AND IT IS THE DIAGNOSTIC THAT WOULD HAVE CAUGHT THIS

`calibration.measuredPosture.torsoFromVerticalDeg` reads **1.53** on RDL set 2 and **1.40** on set
1, over 523 and 602 frames. An RDL approaches 90. The 2026-10-08 note flagged **7.13** on a hinge
as open and "the next thing to read on a hinge"; it is worse now, not better.

It measures and overrides nothing by design (build 623), so it costs no number directly -- and
that is exactly why it was not noticed. It is the only independent check that the posture LABEL
matches the posture FILMED, and today a +12% regression on a hinge sat beside a reading that said
the athlete was upright. `heightToShoulderRatio` separates them correctly (3.29 / 3.35 on the
hinge against 4.15 / 3.95 on the squat), so the ratio works and the ANGLE does not.

**Open, named, not fitted:** `measurePostureFromFrames`' torso angle on a hinge.

### WHAT TO FILM NEXT, IN ORDER

1. **One hinge with the height on file, beside a standing lift as the control.** That is the
   single take that says whether the RDL's +12% is the height correction or something else, and
   it is the only thing that licenses touching a shared constant.
2. **The same jump, with `boxHeightIn` cleared**, so the gravity ruler applies to a flat jump.
3. A back squat, to confirm -1.5% was not one lucky take.

### THE RDL'S +12.0% IS THE 3D-POSE COLLAPSE, AND THE COLLAPSE IS THE WHOLE ERROR

**Exercise: Romanian Deadlift. Every number in this subsection was measured on the RDL sets 1 and
2 of 2026-10-19 and the Back Squat sets 1 and 2 of 2026-10-19, and on nothing else.** Said out
loud because the three fixes of 2026-10-09 were fitted on Pendlay Row takes, and this session has
no Pendlay in it.

Replaying `reconcileScaleEstimates` on each take's own exported candidates reproduces the shipped
`scaleFactor` to eight decimal places on all four takes, so the table below is what the phone
really did, not a model of it:

| take | required | plate | body_3d | depth | shoulder_width | collapsed pair | blend | OVR |
|---|---|---|---|---|---|---|---|---|
| **RDL set 2** | 0.003597 | 0.002056 (-42.9%) | 0.003557 (**-1.1%**) | 0.004572 (**+27.1%**) | 0.004027 (+11.9%) | 0.004033 (**+12.1%**) | 0.004030 | **+12.0%** |
| **RDL set 1** | 0.003363 | — | 0.003336 (**-0.8%**) | 0.004550 (**+35.3%**) | 0.003935 (+17.0%) | 0.003896 (**+15.8%**) | 0.003915 | **+16.4%** |
| Back Squat set 2 | 0.003637 | — | 0.003841 (+5.6%) | 0.004440 (+22.1%) | **0.003396 (-6.6%)** | 0.004129 (+13.5%) | 0.003582 | **-1.5%** |
| Back Squat set 1 | 0.003649 | — | 0.003958 (+8.5%) | 0.004158 (+13.9%) | **0.003242 (-11.2%)** | 0.004057 (+11.2%) | 0.003453 | **-5.4%** |

**On the RDL the in-plane 3D ruler is within 1.1% of the sensor on BOTH sets, and the blend throws
that away.** `body_3d` and `depth` are one sensor and vote once (Rule #3, build 578), collapsed as
their geometric mean -- and the mean of -1.1% and +27.1% is +12.1%, which is the set's entire
error to within a tenth of a percent. Set 1 says the same thing: -0.8% and +35.3% collapse to
+15.8% against a blend of +16.4%.

**The squat is the control and it is why this is not a squat problem.** A standing lift keeps its
height ruler (`postureAllowsHeightCalibration`), the hinge does not -- the 2026-10-05 fix, which
is correct and is NOT what went wrong here. On the squat the `shoulder_width` ruler reads 6.6% and
11.2% LOW and drags the blend back down off the collapsed pair's +13.5% / +11.2% to -1.5% / -5.4%.
The RDL has no third witness pulling the other way: its shoulder ruler reads +11.9% / +17.0%, the
same side as the collapse, and its plate is 42.9% low and correctly stepped out. So the hinge is
left with one bad witness and one good one averaged together, and the squat is accidentally
rescued. **Neither lift's number is evidence about the collapse; the pair's own split is.**

**`depth` reads HIGH on all four takes of the day** (+27.1%, +35.3%, +22.1%, +13.9%), worst on the
hinge, and `body_3d` reads near-truth on the hinge and +5.6%/+8.5% on the squat. Both rulers take
the SAME height correction -- `heightIn` 75 arrived on the admin account for the first time today,
giving `correction = 1.905 / 1.80 = 1.0583`, and `inPlaneSamples` multiplies the wrist depth by it
(`body-3d-ruler.ts`, `Math.abs(wrist.cz) * correction`) exactly as it multiplies a bone length. But
`DEPTH_RULER_BIAS` (0.9) was fitted on 2026-09-29 sets 5, 6 and 7, when no height was on file and
the correction was 1, so its zero absorbed the uncorrected state. **That is a hypothesis with a
mechanism and four same-day points, NOT a fit**: 1.0583 does not account for +27% on its own, the
four takes are one athlete on one day, and Rule #6 forbids fitting a bias out of a signal whose
scatter has not been measured on this configuration. Named here so the next session does not
rediscover it.

### WHAT WAS CHANGED FOR THE RDL TODAY: NOTHING. TWO VARIANTS MEASURED AND BOTH REJECTED.

Written down in full because this is exactly the "5% one week, 40% the next" problem -- without
the rejected variants on paper the next session retries them blind.

**Variant A -- the collapse carries the IN-PLANE value and states the pair's split as its own
uncertainty** (floored at the current 0.2, so it can only ever loosen). Rationale: the in-plane
bone method is a direct measurement and the wrist-depth method is an inference from one scalar, so
when they disagree the in-plane one is the better witness and the disagreement is the honest
uncertainty. Replayed over every capture:

| take | shipped | Variant A |
|---|---|---|
| RDL set 2 | +12.0% | **7.6%** |
| RDL set 1 | +16.4% | **12.9%** |
| Back Squat set 2 | -1.5% | -3.0% |
| Back Squat set 1 | -5.4% | -5.9% |

Better on the hinge, worse on both squats, and **it broke three pinned OVR guards** --
`a-lone-plate-never-takes-the-whole-scale.test.ts` (twice) and `height-ruler-uncertainty.test.ts`.
Those tests pin takes from earlier sensor pairings, so the variant does not just change today's
four numbers, it changes takes already measured against the sensor. **Rejected.** A change that
reds a pinned OVR fixture is a change whose cost has already been measured and is negative.

**Variant B -- widen the collapsed witness's uncertainty by the pair's disagreement and leave its
VALUE as the geometric mean.** The conservative half of A: the pair is one sensor, it votes once at
its average, and when it disagrees with itself it votes less confidently.

| take | shipped | Variant B |
|---|---|---|
| RDL set 2 | +12.0% | **12.0% (no change)** |
| RDL set 1 | +16.4% | **16.7% (worse)** |

**Rejected, and the reason is the lesson from 654/655:** widening an uncertainty also widens a
TOLERANCE. `MAX_SCALE_AGREEMENT_TOLERANCE` caps the agreement window at 0.4, so on a two-voter
take the loosened witness is already at the cap and loses no weight -- the RDL has exactly two
voters after the collapse (`shoulder_width` and the pair), they already agree, and nothing moves.
Set 1 gets slightly worse because the vaguer witness shifts which candidate anchors the cluster.

### THE DIAGNOSTIC THAT SHIPS INSTEAD

`calibration.scaleBlend.collapsedPose3d` now carries **`disagreement`** (high over low, so
order-independent and never negative) and **`higher`** (which of the pair read high). It
**records and gates nothing** (Rule #1): the collapse is byte-identical, still the geometric mean,
still `Math.max` of the two uncertainties, and `the-blend-shows-its-work.test.ts` asserts the RDL's
scale is unchanged with the field ignored.

Why this rather than a fix: the collapse is RIGHT that the pair is one sensor and says nothing
about whether the pair AGREES, so a near-perfect reading and a badly-wrong one average into a
confident wrong answer that leaves no trace. Every export since build 635 has carried the two
input scales and nobody divided them, for two weeks. One field is what turns "the RDL reads +12%"
into "the RDL's two 3D readings are 28.5% apart and the depth one is high" at a glance.

**What to read on the next hinge: `disagreement` and `higher`.** If `higher` is `depth` again on a
fifth and sixth take, the depth ruler's zero is the work -- and the fit is then well-posed, because
`DEPTH_RULER_BIAS` is a property of ONE ruler measured against a known correction, not a number
scraped off one lift's error.

### PROVENANCE OF EVERY NUMBER IN THIS SESSION, STATED SO IT CANNOT LEAK

Scott, 2026-10-19: *"We are only testing squat, box jumps, and rdls, you don't have data to ship
to pendlay."* Correct, and the record:

- **No constant moved today.** `FITTED_OVERRIDES` is still empty; no lift in this repo carries a
  number fitted on itself.
- **Nothing in this session touched the Pendlay Row**, its tunables record, or any constant whose
  provenance is a Pendlay take. The Pendlay strings in `pose-tracking.ts`, `bar-tracking.ts` and
  `tracker-ground-truth.ts` are dated COMMENTS explaining why a shared rule exists, plus one
  frozen fixture (`OVR_PENDLAY_ROW_2026_10_02`).
- **The leak that does exist runs the other way and is recorded, not fixed:** three constants
  fitted on Pendlay evidence on 2026-10-09 are SHARED and therefore reach the squat, the RDL and
  the box jump -- the grip floor (`d283ec85`), `MAX_SCALE_AGREEMENT_TOLERANCE` (`b88d8850`) and the
  lone-plate corroboration count (`cb67688a`). By this repo's own rule the last is a RULE and may
  be shared; the other two are numbers and are the open question.
- **Every figure in the tables above** is from the four barbell takes of 2026-10-19 plus their OVR
  readings, replayed offline on this commit.

## THE PROVENANCE AUDIT, 2026-10-20: SEVEN LEAKS, SIX OF THEM A BENCH, AND ONE TRACKER OF FIFTEEN

Scott, reading yesterday's RDL comparison: *"Why did you ship pendlay rows? We are only testing
squat, box jumps, and rdls, you don't have data to ship to pendlay."* Then, on the finding below:
*"I want everything separate, everything needs its own place."*

**He was right, and he was right about the wrong direction.** Nothing in this repo has ever shipped
a Pendlay-specific number -- `FITTED_OVERRIDES` is empty and no lift carries a value fitted on
itself. What was happening is the reverse: constants fitted on lifts he is NOT filming decide the
numbers for the three he is.

### How it was counted, and why two earlier counts were both wrong

Sixteen agents, one per file per lens: each read its file once and challenged every constant in it
twice -- once on PROVENANCE (what evidence really chose this value) and once on REACHABILITY (does
a Back Squat, an RDL, a Box Jump actually reach it at run time). 60 unique constants, 36 candidates,
105 claims checked.

- **"Two" was wrong because it searched for the wrong word.** A grep for Pendlay finds almost
  nothing; **six of the seven real leaks are a BENCH PRESS.**
- **"Thirty-six" was wrong because it counted rules and anthropometry as leaks.** A shared RULE is
  correct by design (CLAUDE.md, "judgement is allowed to be shared"), and a bench grip used as an
  arithmetic example is where a calculation was DONE, not evidence that was measured.

### The seven, with what each could move on HIS lifts

Sensitivities from replaying the real `reconcileScaleEstimates` on his own 2026-10-19 exported
candidates, which reproduce the shipped `scaleFactor` on all four barbell takes.

| constant | value | fitted on | his 3 | could move |
|---|---|---|---|---|
| `DEPTH_RULER_BIAS` | 0.9 | **4 bench takes**, 09-29 | RDL, squat | **RDL ±2.6% per 0.1.** Worst of the seven: it divides the depth value directly, and depth is half the collapsed pair that IS the RDL's whole +12% |
| `VELOCITY_SMOOTHING_MS` | 165ms | **ONE bench take**, 09-23; file says "untuned against more than one paired set" | RDL, squat | sets the reported peak, whose index anchors BOTH window trims. **No sweep exists -- unmeasured, not small** |
| `BIACROMIAL_TOLERANCE_FRACTION` | 0.2 | **9 takes**, bench + row + press, 10-06 | **all 3** | box jump **+4.3% at 0.1**, squat -1.7%; RDL inert (±0.04%) only because its two voters agree to 0.146% |
| `BODY_3D_CORRECTED_UNCERTAINTY` | 0.2 | **7 bench takes**, 09-30 | all 3 | **box jump the only live one: +3.3% at 0.1.** Squat one-sided and exactly 0.00% at or below 0.2 -- the collapse's `Math.max` lets depth's own 0.2 mask it |
| `MAX_PEAK_TO_MEAN_RATIO` | 2.0 | **60 bench reps** | RDL, squat | rewrites the reported peak to `mean x 2.0`; its own comment concedes "a squat's is higher", so it bites likelier on a squat than on the bench it came from |
| `maxPlateSizeInYardsticks` | 2.0 | a bench filmed from the foot, 09-29 | RDL, squat | decides whether a plate becomes a scale voter. Mitigated: the move was 1.25 -> 2.0, a loosening |
| `EDGE_OVERSIZED_AMPLITUDE_RATIO` | 1.6 | upper bound **one Pendlay row** (1.79x); lower bound 14 cross-movement sets | RDL, squat | deletes an edge rep, so it changes rep count and every set mean. **The one Pendlay number** |

### What looks like a leak and is not -- do not "fix" these

- **`HEIGHT_RULER_UNCERTAINTY` 0.1 was fitted jointly on HIS Back Squat and HIS RDL** (10-04). It
  is the HEAVIEST lever on two of his three lifts (66.7% of the squat's blend). His own data set it.
- **`minDetectionConfidence` 0.25** -- fitted on his own squat and RDL telemetry, 10-04.
- **`PHANTOM_OVERSHOOT_RATIO` 2.0** -- the VALUE was measured on **back squat and box jump**
  calibration sets. The bench corpus only showed the fault existed. The clearest misattribution in
  the set, and it runs the reassuring direction.
- **`RELATIVE_REP_AMPLITUDE_FRACTION` 0.4** -- predates every sensor pairing (`d152018d`, 09-04).
- **`MIN_SAMPLES_TO_PEAK`, `PLATE_TO_GRIP_RATIO_*`, `IMPLAUSIBLE_GRIP_*`, `repAmplitudeGateCm`** --
  first-principles geometry and anthropometry.
- **`MAX_COUNT_TRIM_PER_EDGE` / `MIN_COUNT_TRIM_ODDNESS` as module constants DO NOT EXIST** --
  function-local aliases of registry fields. The readers double-counted them.
- **`travelOnsetMarginM` is already genuinely separated**: squat/RDL/box jump 0.01, bench/row
  0.0075. It is the ONE field of the twelve that is not identical everywhere.
- **`driveOnsetFraction` 0.04** -- thirteen sets across FIVE movements including two back squats.
  Cross-movement, declared shared in the file itself, and that is the right call.
- **`MAX_SCALE_AGREEMENT_TOLERANCE` 0.4** -- true but harmless. Its value is the width every take
  used before any floor existed, restored as a CEILING that can only tighten; the 10-09 Pendlay row
  diagnosed the pathology, it did not choose the number. **Verified inert on all four 10-19 takes.**
  An earlier reply to Scott called this a Pendlay-fitted number and that was wrong.
- **`BODY_3D_UNCORRECTED_UNCERTAINTY` 0.3** -- not read on any of his three any more: with
  `heightIn` 75 on file every take goes down the `reference_corrected` branch. **It was live on all
  three until 2026-10-19.**

### AND THE STRUCTURAL FINDING: ONE TRACKER OF FIFTEEN READS THE REGISTRY

`cameraTunablesFor` appears in **`av-bar-tracker-dialog.tsx` and nowhere else.** Fourteen dialogs
never resolve a record, and `jump-tracking.ts` contains no reference to `tune` at all. So the
separation ratified 2026-10-06 was built as a data structure -- 270 records, 23 fields, tests
proving no two share -- and wired to ONE tracker. **The Box Jump under test, and all 216 skill
drills, run entirely off shared module constants.**

That is why `MAX_SHOULDER_SPAN_SPREAD` reaches his lifts by two routes: the squat and RDL read
their own record, the box jump reads the raw constant. Same 0.4 today, and nothing in any export
says which route a take took. CLAUDE.md's 2026-10-16 check verified the records were real and
`FITTED_OVERRIDES` empty -- both true -- and never asked how many trackers READ them.

### WHAT SHIPPED: FIVE FIELDS INTO THE REGISTRY, NO NUMBER MOVED

Of the seven, three already had their own place (`depthRulerBias`, `maxPeakToMeanRatio`,
`maxPlateSizeInYardsticks`). The four that did not are now fields, plus the one derived from them:

`biacromialToleranceFraction` 0.2, `maxScaleAgreementTolerance` 0.4, `body3DCorrectedUncertainty`
0.2, `velocitySmoothingMs` 165, `edgeOversizedAmplitudeRatio` 1.6.

- **Every one is a DEFAULTED PARAMETER**, the pattern `robustPeakSpeed` and `plausibleMean` already
  use, so every un-plumbed caller -- the replay harness, the fixtures, the fourteen dialogs -- keeps
  exactly today's value. `EDGE_OVERSIZED_AMPLITUDE_RATIO` was lifted from a function-local to a
  module export to make that possible.
- **`maxScaleAgreementTolerance` HAD to move with `biacromialToleranceFraction`**, because it is
  derived from it -- written `0.2 * SCALE_AGREEMENT_MULTIPLE`, a hardcoded literal whose comment
  claims it tracks the floor. A sentence is not a link, so the copy test now asserts
  `maxScaleAgreementTolerance === biacromialToleranceFraction * 2`: the day somebody fits the floor
  on one lift, that fails rather than silently drifting.
- **NOTHING MOVED, proved not asserted**: 401 files / 4717 tests, identical to the baseline before
  the change, OVR fixtures and the 20-capture replay corpus included. `FITTED_OVERRIDES` is still
  empty. The registry makes a per-lift fit SAFE TO DO; it is not evidence one happened.
- **Two source scans went red and neither was behaviour** (`velocity-comes-from-displacement`,
  `set-two-beside-ovr-2026-10-02`): both matched EXACT call text that an added argument broke. Both
  now match the shape, because an assertion that fails for an added argument also passes for the
  wrong line -- the same lesson `stripe-checkout.test.ts` learned from a 220-character window.

### CORRECTION TO THE 2026-10-19 NOTE ABOVE: THE HEIGHT MOVED THE REP GATES TOO

That section attributes the day's movement entirely to the scale rulers. The audit found the rest
of it. `heightIn` 75 arriving also moved every rep gate, because they are fractions of stature:

| gate | before | after |
|---|---|---|
| Back Squat `repAmplitudeGateCm` | 20.00 | **19.05** (looser) |
| RDL `repAmplitudeGateCm` | 20.00 | **22.86** (14.3% tighter) |
| Box jump flight floor | 15.00 | **16.30** |

Nothing on those takes was near a gate (the RDL's reps ran 61.9-66.4 cm), so no rep count changed
-- but the note implied the gates were untouched and they were not. **This is exactly the
5%-then-40% mechanism**: one input arrived and moved eight things at once, and the session note
caught five of them.

### STILL OPEN, AND NOT GUESSED AT

- **The box jump's scale cannot be reproduced offline.** The box enters the vote in the **`plate`
  slot at uncertainty 0.05** (`av-jump-tracker-dialog.tsx:346`) and is renamed "box" only in the
  diagnostics. With it voting it takes 72.7% and the set reads ~-29%, not the -12.9% recorded -- so
  something dropped it (`rejectImplausibleScales`) and **the export does not say which**. Every box
  jump figure in this section is from the no-box reconstruction. Rule #5: the box IS that take's
  object witness, and its rejection is unrecorded.
- `VELOCITY_SMOOTHING_MS` has never been swept on a squat or a hinge.
- `MAX_PEAK_TO_MEAN_RATIO`'s cap has never been scored against the sensor on either.
- `measuredPosture.torsoFromVerticalDeg` still reads **1.53** on the hinge. Open since 10-08.

### THE ONE NEXT STEP

**Film one more RDL with the height on file and read `collapsedPose3d.higher` and `.disagreement`.**
`depth` read high on all four takes of 10-19; a fifth and sixth make `DEPTH_RULER_BIAS` -- the worst
of the seven, and now separable per lift -- fittable on evidence instead of inherited from four
benches.

## Fourteen trackers were handed their own numbers and never asked for them, 2026-10-20

Scott, after the provenance audit: **"I want everything separate, everything needs its own
place."** The audit's structural finding was that `cameraTunablesFor` is called by ONE tracker of
fifteen. This is the pass that fixes the half of it that can be tested on an iPhone, and it found
one real defect doing it.

### What was actually wrong, stated plainly

The per-lift registry has existed since 2026-10-06 and is real: 270 identities, a fresh record per
call, every value copied from the constant it came from, three tests proving the copy. The
2026-10-16 verification confirmed all of that and **never asked who READS it**. The answer was
`av-bar-tracker-dialog.tsx` and nothing else.

So on 2026-10-19, when the Back Squat, the Romanian Deadlift and the Box Jump were filmed beside
the OVR:

- the **squat and the RDL** resolved their own records (the bar dialog), and
- the **Box Jump** read `MAX_SHOULDER_SPAN_SPREAD`, `BIACROMIAL_TOLERANCE_FRACTION`,
  `BODY_3D_CORRECTED_UNCERTAINTY` and `HEIGHT_RULER_UNCERTAINTY` **straight off the shared module
  constants** -- three of the four fitted on a bench press -- and no field in any export said
  which route a number arrived by.

`MAX_SHOULDER_SPAN_SPREAD` is the clearest instance: it reaches his three lifts by TWO different
routes, the squat and RDL from their own record and the box jump from the raw constant, same 0.4,
indistinguishable in the diagnostics.

### THE DEFECT: THE HEIGHT RULER'S REFIT NEVER REACHED TWO TRACKERS

Found while wiring, not predicted. `av-medball-tracker-dialog.tsx` and
`av-kb-swing-tracker-dialog.tsx` state their height ruler's uncertainty as a **bare literal
`0.05`**, written in `2436110b` (2026-09-29) -- when `HEIGHT_RULER_UNCERTAINTY` was also 0.05.

`812becb7` (2026-10-05) refit that constant to **0.1**, as the stopgap over the failing object
system. **A refit cannot reach a literal.** So for six weeks the med ball and kettlebell trackers
have stated the height ruler as **twice as confident as the pipeline believes**, which in an
inverse-variance blend is **four times the weight**. The height ruler is the heaviest voter on
most takes it is present on.

**Sixth instance of the class CLAUDE.md keeps naming**, after the Coaches Corner lesson re-sync,
the Barbell Shoulder Press instructions, `videoEligible: false` surviving the canonical-list swap,
the terms-change guardian notice, and the Stripe `updateSubscriptionByUserId` upsert: a correction
wired to one path, invisible because the path that IS taken looks like it worked.

**IT IS NOT CORRECTED HERE, and the reason is the registry's own rule.** Setting it to 0.1 moves a
number on two trackers inside a commit whose whole claim is that it moves none -- and 0.1 was
fitted on a bench and a squat, so applying it to a thrown ball is the same leak pointing the other
way. Nobody has filmed a med ball throw or a kettlebell swing beside the sensor with the height
ruler's own error written down, so neither value has evidence behind it on those two movements.
It is copied into `GATES_BY_TRACKER` at **today's value** (0.05 for those two, 0.1 everywhere
else), where the divergence is visible and a grep finds it, and
`camera-tunables-are-a-copy.test.ts` pins it **as it is, not as it should be** -- the assertion
somebody comes and changes the day a paired throw exists.

### What shipped

| | before | after |
|---|---|---|
| Registry fields | 28 | **29** (`boxRulerUncertainty`) |
| Dialogs resolving a record | 1 of 15 | **5 of 15** |
| Scale-blending dialogs wired | 1 of 5 | **5 of 5** |
| `FITTED_OVERRIDES` | empty | **empty** |

**The five scale-blending trackers are all wired** -- av-bar, av-jump, av-kb-swing, av-medball,
av-swing -- and those are the ones where an unplumbed record is not a tidiness problem, because
every one of them decides a take's SCALE, which is the error every sensor pairing since 2026-10-04
has been chasing. Golf and baseball resolve as **separate identities** off the `sport` prop, which
they always were in `FilmingTracker` and never were at the call site.

**`boxRulerUncertainty` is the new field and it was a bare `0.05`** in the jump dialog's box-scale
candidate -- no name, no comment, nothing recorded about where it came from. It is the tightest
uncertainty any ruler in this pipeline states, **tighter than the CoreML detector's own measured
0.056**, so it decides a box jump's scale almost by itself whenever the box is found at all. It is
NOT `COREML_BOX_LONG_EDGE_UNCERTAINTY`, which is a property of the detector and correctly shared:
this ruler's denominator is a Vision box-top read divided against a tenth-percentile ankle floor,
two different measurements with their own error. Unmeasured either way, and now findable.

### How it moves no number

Every separation is a **defaulted parameter** -- the `robustPeakSpeed` pattern this repo already
uses -- so every caller not yet plumbed keeps the value it read before, bit for bit.
`bodyScaleFallbacks` gained an optional `tunables` argument carrying the three ruler numbers and
is where they reach the four trackers that could not name a lift until today. `FITTED_OVERRIDES`
is empty, the jump tracker overrides no gate, and the two per-tracker height uncertainties are
copies. Whole unit suite identical to the baseline, OVR fixtures and the 20-capture replay corpus
included.

### The ratchet, and the flaw in its first draft

`shared/every-tracker-reads-its-own-numbers.test.ts` reads the dialog DIRECTORY and requires every
file to resolve a record or appear in `NOT_PLUMBED_YET` with a reason over eighty characters that
names a file, field, gate, module or blocker. Ten entries today, each one a sentence that shows up
in a grep -- the `FITTED_OVERRIDES` / `NOT_PUBLIC_ON_PURPOSE` / `PRICED_WITHOUT_A_CHECKOUT` shape.
It also **refuses a stale exemption**: a dialog that got wired must leave the list, which is the
direction that makes it a ratchet rather than a record, and the absence of which is how the
registry came to look finished on 2026-10-16.

`TRACKER_FOR_TRACKING_LEVEL` is an exhaustive `Record` over every `trackingLevel` the database can
store, and it exists because **`cameraTunablesFor`'s tracker parameter DEFAULTS to `"bar"`** -- a
dialog that resolves a record without naming its tracker silently gets a 3 m/s frame ceiling on a
thrown med ball, which is Scott's own example of what must never happen. The union is hand-written
(that module is in the client bundle and the schema is deliberately kept out of it) and the test
holds it **equal** to the real pgEnum, so a level added to the database fails there instead of
resolving to `undefined` and reading every gate as NaN.

**AND THE FIRST VERSION OF THE DEFAULT CASE WAS WORTHLESS, which is worth knowing by heart.** It
asserted the FILE contained `TRACKER_FOR_TRACKING_LEVEL`. The comment above the call contains
those words, so replacing the call's mapping with a bare `"jump"` literal left the test **green**.
That is CLAUDE.md's `stripe-checkout.test.ts` lesson inverted -- there a paragraph pushed a guard
out of a character window and turned a test red; here a paragraph turned one green, which is the
worse direction because nothing announces it. It paren-matches the call's own arguments now and
asserts against those. Five mutations, each caught by the right case: unwiring the jump dialog
reds two, listing a wired dialog reds the stale-exemption case, the bare literal reds the default
case, and restoring medball's stale `0.05` reds the copy test.

### What is NOT done, named so it is not mistaken for finished

Ten dialogs remain unwired and the list says why for each. They fall in three groups:

- **Four web/Android halves** (bar, kb-swing, medball, swing) are the same shape as their wired
  iOS twins and should be wired identically. They wait because the launch is iPhone only and there
  is no Android device to film a set on -- an untested change to a capture path is worth less than
  the separation it buys. `medball-tracker-dialog.tsx` carries the **same stale 0.05** and the
  same fix.
- **Mechanics (both halves)** are blocked on one thing: `MAX_PLAUSIBLE_WRIST_SPEED_MPS` IS in the
  registry as the mechanics tracker's `maxPlausibleSpeedMps` (20), but the gate is applied inside
  `mechanics-tracking.ts` rather than at the dialog, so that module needs the defaulted parameter
  first.
- **Sprint and horizontal load (both halves each)** have nothing in the record to read yet. A
  timed sprint runs no scale blend and its gate is in yards per second;  a sled push takes its
  scale from a known distance. Wiring either means putting that mode's own number in the registry
  first, in its own units -- and for horizontal load it is the same one job as the open half of
  Rule #5 for that mode, which names no object system either.

**And `FITTED_OVERRIDES` is still empty**, so all 270 records still hold identical values. Five of
fifteen trackers CAN now be calibrated apart. None has been. Those are two different claims and
this pass only advances the first.

### AND THE JUMP NOW SAYS WHOSE NUMBERS IT READ, which is what made 10-19 unattributable

`calibration.scaleBlend` has been on the bar tracker since build 635 and the jump has never had
it. That is why the 2026-10-19 Box Jump could not be attributed after the fact: every field in
that export was equally consistent with the box jump's own record and with the shared constants it
was actually reading, because **nothing wrote the identity down**. Scott, 2026-10-07: "if you can't
see, and can't guess, then put it in the export file I download."

The jump emits it now -- the blend's inputs, the collapsed 3D witness, the voters, the winning
cluster and its anchor, every pair in both directions, plus `identity` and the seven ruler
uncertainties THIS take was handed. `boxRuler` is on the jump's row and not the bar's, because the
box is the jump's only object of known size and is the field to read first on a box jump whose
scale is wrong. **No schema change was needed**: `rulerUncertainties` is `z.record(z.string(),
z.number())` on both sides of the wire, so a ruler only one tracker has is reportable without
touching `trackingDiagnosticsSchema` -- which matters, because zod strips what it does not declare,
silently, and that has cost two diagnostics already. Records and gates nothing (Rule #1): the scale
returned is identical with the block deleted.

### TWO EXISTING TESTS WENT RED ON THE IMPROVEMENT, AND BOTH WERE RIGHT TO

Worth recording because they are the same defect in two forms, and one of them had already been
patched once the wrong way.

**`the-blend-reads-this-lifts-uncertainties.test.ts` had a case called "RECORDED, NOT FIXED: three
rulers still cannot be handed their lift's number"**, and its own comment said what to do: "When
one of these is wired, its line here fails and gets deleted -- the list is meant to shrink." Two of
the three were wired, so the assertions **invert** rather than vanish: the height ruler must now
come from the record on av-jump and av-swing, and `HEIGHT_RULER_UNCERTAINTY` must be GONE from
both, which is what stops a later edit quietly putting the shared value back. The third is still
open for a reason that is not "nobody got to it": `ankle3DRulerUncertainty` is baked into
`ankle-3d-ruler.ts`'s returned reading and the ankle ruler is computed AFTER the scale vote has
closed, so its uncertainty is inert whichever number it carries. **The gap to close first is the
order, not the constant.**

**`height-ruler-uncertainty.test.ts` went red for the SECOND time on a change that satisfied its
own stated rule.** It asserted the height row read one of two accepted SPELLINGS; mine was a third.
Its comment already records the first instance -- on 2026-10-08 the bar dialog moved to the
registry and "the old assertion went red for that, which is a ratchet failing on an improvement to
the thing it guards" -- and the fix then was to **add a second spelling**, which is the patch that
guarantees a third failure. Twice is the pattern.

It asserts the RULE now and nothing else: on every height row in every tracker dialog the
uncertainty must be a NAME -- an identifier or a member expression -- and never a number typed on
the row. Any spelling passes; `0.05` and `0.1` alike do not, which is the regression that was
always the point. And it reads the DIRECTORY rather than two named files, so a tracker added later
cannot hardcode one unnoticed. Five rows today and it catches nothing retroactively -- the web
halves build no height uncertainty row at all -- so it is purely forward-looking. Two mutations,
both caught: the stale `0.05` back on kb-swing, and a plausible-looking `0.1` in its place.

**The general lesson, which this repo has now paid for three times in one file:** a scan that
enumerates accepted FORMS fails on every correct change that uses a new one, and each failure gets
"fixed" by lengthening the list. A scan that states the rule as what it FORBIDS accepts every
correct change and refuses every wrong one. The same sentence applies to the ratchet written today,
whose first draft asserted a file CONTAINED `TRACKER_FOR_TRACKING_LEVEL` and was satisfied by the
comment above the call.


## Three lifts beside OVR, 2026-10-29: the squat holds, the RDL is two faults, the jump measures the ankle

Build 695 (`039ae04`; camera code identical to 693 and to `e40ea299`), the admin account,
`heightIn` 75 on every row, every capture with its video (`hasVideo: true` x3). Scott: "Going to
calibrate numbers, for the 'squat jump' which is box jump, ignore rep one the 1.20 is a set up
rep, not an actual jump." The OVR named the hinge "Deadlift"; Forge logged it as Romanian
Deadlift, and that label is what decides the posture and so the height ruler.

**NOTHING WAS FITTED.** Six ledger rows were added instead (`shared/accuracy-ledger.ts`: both 10-19
sets of the squat and the RDL, and today's two), each reproducing its shipped scale to four
decimals, which is the first time the 10-19 session is a record rather than prose.

### The sensor, transcribed (OVR, inches converted)

| lift | reps | mean m/s | peak m/s | ROM | TPV s |
|---|---|---|---|---|---|
| Back Squat 135x5 | 0.87 0.83 0.82 0.77 0.74 (set 0.80) | 1.38 1.21 1.27 1.09 1.07 (1.20) | 28.2 29.3 28.7 29.4 28.6 in (28.8 = **73.2cm**) | 0.58 0.64 0.63 0.67 0.75 (0.65) |
| "Deadlift" 135x8 | 0.91 0.89 0.89 0.91 0.98 0.94 0.91 0.84 (0.90) | 1.57 1.50 1.57 1.58 1.61 1.64 1.57 1.32 (1.54) | 23.8 24.9 23.1 24.6 24.8 24.9 25.1 24.8 (24.5 = **62.2cm**) | 0.36 0.39 0.36 0.34 0.37 0.32 0.32 0.34 (0.35) |
| Jump squat x6, rep 1 = setup | 1.20* 1.40 1.42 1.43 1.37 1.44 | 1.83* 2.62 2.75 2.60 2.68 2.64 | 31.9* 26.1 27.1 26.8 26.7 26.3 in | 0.20* 0.19 0.20 0.18 0.18 0.19 |

Reps 2-6 of the jump: mean 1.41 m/s, peak 2.66 m/s, ROM 26.6in = 67.6cm (hip, dip bottom to apex).

### Back Squat: -1.9% on ROM, and the third take with the same signature

Forge 71.8cm / mean 0.72 / peak 1.15 against 73.2 / 0.80 / 1.20; 5 of 5 reps, `cadenceHeld` 1,
0 dropouts, `subjectFacing` facing_camera, `barWitness` shoulders. Shipped scale 0.003453.
Against the scale the sensor requires (0.003520):

| ruler | scale | error | weight |
|---|---|---|---|
| height | 0.003164 | **-10.1%** | 74.8% |
| body_3d (upperArm) | 0.003992 | +13.4% | 18.7% |
| shoulder_width | 0.004038 | +14.7% (grip/shoulder 2.475 -> uncertainty 0.339) | 6.5% |
| depth | 0.004862 | +38.1% | 0 (collapsed with body_3d at 0.004406, +25.2%) |

The 10-19 squats read height -7.5%/-3.5%, body_3d +12.9%/+9.7%, shoulder +19.6%/+23.9%. **Three
takes, one shape: the height ruler is low, the two body rulers are high, and the blend lands
because they cancel.** That is not two correct rulers. Refitting the height ruler alone (which the
10-20 audit calls the heaviest lever on this lift) unmasks the +13%; refitting
`BIACROMIAL_HEIGHT_FRACTION` toward the 3D skeleton's 0.1934 (the 10-05 proposal) would push the
shoulder ruler further from a sensor it already overshoots. Three takes is not a fit (Rule #6), and
the pattern is written on the board so the fourth and fifth squat are read against it.

The mean reads -10% with ROM -1.9%, so the concentric window is ~9% long on this take
(`concentricSeconds` 1.02 against ROM/mean = 0.92s from the sensor). The 10-19 squats had the mean
within 0-6%. Not pooled; noted.

### Romanian Deadlift: +30.5%, and it is a scale fault AND a trace fault on one take

Forge 81.2cm / mean 0.97 / peak 1.07 against 62.2 / 0.90 / 1.54; **7 reps found of 8**; shipped
scale 0.003450 -- the squat's 0.003453 to three decimals, filmed minutes apart from the same
spot, which is itself a finding (below). The sensor requires 0.002643. Every ruler is high and
there is no height ruler to oppose them (`bent_over`, correctly):

| ruler | scale | error vs sensor |
|---|---|---|
| body_3d (torso) | 0.003057 | +15.7% |
| shoulder_width | 0.003490 | **+32.0%** (grip/shoulder 1.767 under the 1.85 ceiling, so no floor; `spanSpreadFraction` 0.12) |
| depth | 0.003802 | +43.9% |
| collapsed body_3d+depth | 0.003409 | +29.0% |

The 10-19 RDLs read body_3d -0.8%/-1.1%, depth +35.3%/+27.1%, shoulder +17.0%/+12.0%. So `body_3d`
moved from -1% to +16% between sessions with no code change, and the shoulder from +12-17% to
+32%. **The shoulder's jump has a visible cause**: `gripAxisFromVerticalDeg` 32.6 and
`subjectFacing` oblique -- the hinge was filmed from an angle this time, and a shoulder span read
across a rotated, folded athlete reads short. `measuredPosture` finally SEES the hinge, which it
did not on 10-08 (7.13) or 10-19 (1.53): the median torso angle is 7.28 but **`torsoFromVerticalP90Deg`
is 43.7** -- the P90 is the number that says "this was a hinge", and the median never will,
because most frames of an RDL are near standing.

**And the trace is not clean either, which is why the scale cannot be read off this take alone:**
`wristsBelowVisibilityFloor` 168 of 611 frames (27%; 24-27 on 10-19), `barPointFromLoneHandCarried`
108 (43-44 on 10-19), 20 dropouts totalling 1.5s, `repPeaksFlooredToMean` **5 of 7** (0 on 10-19),
`framesVelocityRejected` 3 with 15 rejections. Per-rep ROM 84, 62, 82, 93, 79, 85, 82cm against the
sensor's 58.7-63.8 -- at the sensor's scale those would be 64, 48, 63, 72, 61, 65, 63, so the
median lands but the spread (48-72) is the trace, not the scale. Rep 2 alone reads 62.4cm, the
sensor's own number, which says the scale-corrected answer exists in the data on a clean rep.

**The peak is unusable on every RDL filmed** (1.07 vs 1.54 today; 10-08: floored on 4 of 4; 10-19:
1.28/1.40 vs ~1.7). The 10-08 diagnosis stands -- the drive window on a lift that starts by going
DOWN -- and today adds the floor count. Not fitted; the segmenter's phase choice on a hinge is the
open item, and it is a rule, not a number.

**THE SAME-SCALE COINCIDENCE IS THE MOST USEFUL THING ON THIS TAKE.** The squat and the RDL shipped
0.003453 and 0.003450, and the squat's is within 2% of right while the RDL's is 30% high. The depth
ruler says why: `medianWristDepthM` 3.676 on the squat and **2.875** on the RDL. The phone was 22%
closer for the RDL (or the athlete 22% closer to it), so the true scale had to be ~22% SMALLER
(0.00352 x 2.875/3.676 = 0.00275, 4% off the sensor's 0.00264) -- and the body rulers did not
shrink with it. `body_3d` 0.00399 -> 0.00306 is -23%, which IS the right ratio, so the 3D ruler
tracked the distance change and started from +13% high; the shoulder 0.00404 -> 0.00349 is -14%,
which did not. **So the depth ruler is right about RELATIVE distance between two takes minutes
apart while being 38-44% high in absolute terms on both.** That is a mechanism worth a diagnostic
(the ratio of a session's depth reads against the ratio of its shipped scales), not a constant.

### Box Jump: the box is right, and neither velocity is the sensor's

7 "reps" found: two flagged `likelyTrackingGlitch` (9.5cm, the setup rep Scott named; -0.5cm,
a dismount), five real -- which is the sensor's count once its setup rep is dropped.
`boxRise`: raw net rises 69.6-75.1cm onto a 61cm box, `scaleErrorRatio` 1.222 applied, corrected
rises 61.5 / 66.5 / 65.2 / 69.2 / 66.5cm. The box ruler is doing its job (it voted at 0.00142
against body rulers at 0.0031-0.0040, i.e. the body rulers were 2.2-2.8x too big on a jump filmed
closer than the lifts; `boxRise.applied` is what rescued the take). `gravity` null: it stands down
on a box set by design (build 619).

**Two velocities, both wrong, in opposite directions, and neither measures what the OVR measures:**

| quantity | Forge, reps 2-7 less glitches | OVR reps 2-6 | error |
|---|---|---|---|
| `takeoffVelocityMps` (ankle-ballistic: `(netRise + g t^2/2) / t`) | 3.34 3.46 3.49 3.50 3.46 | 2.62 2.75 2.60 2.68 2.64 | **+30%** |
| `countermovement.concentricPeakVelocityMps` (Kalman-smoothed hip) | 2.28 1.86 1.93 1.60 1.82 | same | **-30%** |

The first is a mislabelled quantity on a BOX set rather than a measurement error: the formula
treats the ankle as a projectile that lands 61cm higher, but the ankle lands on the box because
the knees tuck -- the centre of mass rises ~36cm (2.66^2 / 2g), not 61. On a flat jump the ankle
lands where it left and the formula is sound; on a box the "jump height" it produces (57-62cm) is
the box height wearing a velocity's clothes. **Recorded, not changed**: the number is shown to the
athlete, and whether a box set should report the rise (true) or a takeoff velocity (not measurable
from the ankle on a box) is a product sentence to decide, not a constant. The second is the hip,
the right body point, read 30% low off a smoothed trace at `effectiveHz` 40 with 21 dropouts
(`cadenceHeld` 0.914) over a 0.18-0.22s drive -- a window of 7-9 samples. A smoother that lags a
0.2s drive can only read low; a mechanism, stated, unfitted.

### What this session adds to the repo

- Six replayable rows in `shared/accuracy-ledger.ts` (10-19 x4, 10-29 x2), each reproducing its
  shipped scale; `liveErrorPct` -3.09 / +1.07 / +16.43 / +12.02 / -0.11 / +30.55. The live replay
  reads the two 10-19 squats at 0.2 for the shoulder where the frames loosened it to 0.35-0.39,
  which is the stated limit of a sealed row and why those two differ from "as filmed".
- The replay test states the PLATE's live uncertainty from the live constants (the casting
  tolerance over the nominal diameter, in quadrature with `COREML_BOX_LONG_EDGE_UNCERTAINTY`),
  because the 10-19 RDL set 2 is the first row with a plate in the vote; before this an unknown
  source silently took the body ruler's 0.2.
- The status board at the top of this file.

### Next, in the order the evidence ranks them

1. **The RDL's trace before its scale.** Film the next RDL square-on (`subjectFacing` side_on),
   so the shoulder span and the wrists are read as they were on 10-19; if the scale error falls
   back to +12-16% the extra +15% today was the angle, and the collapse is what is left.
2. **A diagnostic, not a constant, for the depth ruler's relative read**: on a day with two or
   more takes, the ratio of `medianWristDepthM` between takes against the ratio of their shipped
   scales. Two takes today say the depth ruler knows the distance CHANGE and not the distance.
3. **A box set's takeoff velocity is a product sentence** (what does the athlete see on a box
   jump: the rise, which is right, or a velocity, which cannot be read off the ankle). Scott's.
4. The squat's fourth and fifth paired take, read against the board's signature before any
   refit of the height or shoulder ruler.


## A FILMED BACK SQUAT SAVED NOTHING, AND THE LIVE GATE WAS MEASURING THE WRONG HOLE (2026-11-09)

*Written by the Opus session of 2026-11-09, same evening as round twelve. Two separate faults,
both found because Scott kept filming after the round shipped.*

### 1. "DIDN'T SAVE MY BACK SQUAT ... IT DIDN'T SHOW UP IN THE DEBUG OR IN THE DIAGNOSTICS"

**THE WORST SHAPE THIS REPO CAN SHIP: a set was filmed and NOTHING was written down.** Not a row,
not a clip, not a `trackingDiagnostics` blob, not one line in the debug console. A filmed set came
out identical to a set nobody pointed a camera at -- which is the exact failure Rule #1 exists to
refuse, and the one case the admin tracking report can never surface, because an absence has
nothing to show.

**THE CAUSE IS ONE CONDITIONAL, IN SIX DIALOGS.** On the `if (!result)` branch -- where the
analysis has already failed -- the entire salvage sat inside `if (inFlightUpload) { ... }` and the
function then plainly `return`ed. With no upload in flight, nothing ran.

**AND IT WAS REACHABLE TWO WAYS, the second of them the common one:**
- video recording switched off for that exercise, so there never was an upload; or
- **the analysis throwing BEFORE `onBlobReady` ever fired.** `use-av-body-tracking.ts` awaits the
  re-encode AFTER the analysis, not before it, so an analysis that falls over early -- the native
  stall watchdog giving up is the documented case, and "couldn't analyze" is its toast -- leaves
  `uploadPromise` null even though video was on and the recording really happened.

**THE EXISTING RATCHET WAS SATISFIED AND THE HOLE WAS ONE LEVEL OUT.**
`refused-capture-survives.test.ts` has enforced "if a try reports the take, its catch must too"
since 2026-09-16, and every one of those catches did. The bug was in the branch ABOVE them.

Fixed in all six (`av-bar`, `av-horizontal-load`, `av-jump`, `av-kb-swing`, `av-medball`,
`av-swing`): the upload is awaited for its URL if there is one and the take is reported
UNCONDITIONALLY, with a `logDebug("CAM", ...)` line saying whether a clip was attached, queued or
never recorded. **The toast now tells the truth in both cases** -- it said "your video was saved
for your coach" on a path that could only be reached when there was a video, and says "the set was
saved without numbers" when there is not.

**The new case states what is FORBIDDEN and scans EVERY such block, not the first.** Its own first
draft checked only the first `if (inFlightUpload)`, and a mutation that moved the report into a
SECOND one straight after it PASSED -- the bug wearing a new brace. Three mutations now, each
caught: the report back inside a conditional, the debug line removed, and `onCapture` deleted
outright (the original bug).

### 2. THE LIVE GATE MEASURED THE SAMPLER'S CADENCE, NOT THE TRACE'S HOLES

Found measuring the corpus for the queued design below. `AvBodyTrackingPlugin.swift` gated on
`maxInterFrameGapSeconds`, the gap between frames the sampler **PROCESSED** -- which says whether
the sampler kept up and nothing about whether the TRACE has a hole, because a frame can be
processed and still yield no pose. **The 2026-11-06 single-arm row ran LIVE with a 2.302s hole in
its final trace; the 11-06 bench with a 0.759s one.** Both under a gate asking about a quarter of
a second.

**WHAT A HOLE COSTS, measured by punching one into a clean file-path take and replaying:**

| hole | what it does |
|---|---|
| 0.76s (admitted today) | set mean off by up to **12.9%**, rep count intact |
| 2.30s (admitted today) | **rep count 5 -> 3**, and the count is the damage |
| 7.96s (correctly caught) | rep count 5 -> 2, mean -65.6% |
| 19 scattered 2-sample dropouts (the live path's whole measured profile) | mean 1-6%, **count never changes** |

So scattered jitter is not the problem and one contiguous hole is. `maxTracedGapSeconds` is the
gap between frames that each produced a BODY, updated only inside the pose-found branch, gated at
the same quarter second and reported in the export (declared in `shared/schema.ts` too -- zod
strips what it does not declare, which has cost two diagnostics). **On the corpus this sends
exactly two of the nine stored live takes to the file -- the two whose holes lose reps -- and
leaves the other seven live at no cost to the athlete** (their traced gaps are 0.075-0.200s).

**AND IT CHANGES THE PRIORITY OF THE QUEUED DESIGN BELOW.** "Show fast, correct quietly" was
chosen to recover what the live path loses; the measurement says what it loses on a typical take
is **1-6% and no reps**, and that the dangerous case is the one this gate now catches for free.
The design stays queued and worth building; it is no longer the urgent half.

## QUEUED AND DESIGNED, NOT BUILT: "SHOW FAST, CORRECT QUIETLY" -- THE LIVE PASS STOPS BEING THE MEASUREMENT

*Written by the Opus session of 2026-11-09, on Scott's instruction, and labelled so another
session can pick it up cold. Scott, twice in one evening: "We need to be ready for anything,
everything is possible, phones dying, phones losing service, people recording and exiting really
fast people doing what I'm doing which is as soon as it goes back to my lift screen I'm exiting
out. Everything. Everything needs to survive always." And, choosing between three designs: "I
think the show fast correct quietly will be best for the athlete correct? Last thing I want is
for someone to be waiting looking at a loading screen for 5 minutes as they wait for their next
set. Build it but queue it I'm going to film now."*

**HELD on 2026-11-09 while he films on build 724. Nothing in this section is implemented.**

### THE MEASUREMENT THAT FORCED IT: THE LIVE PASS LOSES 1-6 SECONDS OF TRACE AND THE FILE PASS LOSES NONE

Across every stored capture in `client/src/lib/__fixtures__` that carries both a `recording` and a
`sampling` block:

| path | takes | median `cadenceHeld` | median dropouts | median seconds of trace lost |
|---|---|---|---|---|
| **live** | 9 | 0.935 | **19** | **1.49 s** |
| **file** | 3 | **1.000** | **0** | **0.00 s** |

Every file-analysed take has 0-1 dropouts. Every live-analysed take is missing between 1.3 and 6.2
seconds: the 2026-11-06 bench lost **4.70s across 33 dropouts**, the single-arm row **6.24s across
32**. **Which path a take lands on is decided by a gate, and it changes the quality of the trace
every number is computed from.**

### AND THE GATE IS BLIND TO THE HOLES THAT MATTER

`AvBodyTrackingPlugin.swift` (`minLiveCoverage` 0.5, `maxLiveInterFrameGapSeconds` 0.25):

    guard coverage >= Self.minLiveCoverage, maxGapSeconds <= Self.maxLiveInterFrameGapSeconds

`maxGapSeconds` is `run.state.maxInterFrameGapSeconds` -- the gap between frames the live sampler
**PROCESSED**. It is not the gap in the TRACE that comes out, because a frame can be processed and
still yield no usable body. **The 2026-11-06 single-arm row ran LIVE with a 2.302s hole in its
final trace; the 11-06 bench ran LIVE with a 0.759s hole.** Both passed a gate asking about a
quarter of a second. The 2026-11-09 squat fell back only because its hole was **7.96s** -- Scott
swiping out of the app mid-take -- which is too big to miss.

**NO THRESHOLD FIXES THIS.** When iOS backgrounds the app the camera feed stops and the frames are
never captured. The live pass cannot survive being backgrounded, by construction, and Scott's own
filming rhythm backgrounds it on every set.

### THE DESIGN HE CHOSE, AND WHY IT IS NOT "ALWAYS ANALYSE THE FILE"

Always reading the file costs **18-22 seconds per take** (the plugin's own note at
`AvBodyTrackingPlugin.swift` ~line 3330, measured on a real phone). That wait lands on every
athlete, not on the one person calibrating, and Rule #3 already forbids paying for correctness
with the athlete's time ("Analysis time is cut by SPEEDING UP, never by CUTTING").

So: **the live pass keeps drawing the athlete's numbers immediately, and the file pass runs behind
it and REPLACES them when it lands.** The screen is fast; the stored row is right.

### THE SHAPE, IN THE ORDER IT HAS TO BE BUILT

1. **A native flag to force the file read.** `analyzeRecording` currently decides live-vs-file
   internally and only reads the file when the live gate FAILS. It needs an optional
   `forceFileAnalysis` that skips the gate's acceptance, so the second pass can be asked for
   explicitly. Small and low-risk; everything else hangs off it.
2. **The recording file must outlive the first pass.** `use-av-body-tracking.ts` deletes it
   (`deleteAvRecording(path)`) the moment the first result is in hand. The second pass needs it,
   so the delete moves to after the correction -- and must still happen on every exit, including
   failure, or a take leaks a video file per set.
3. **The hook runs the second pass in the background and reports it.** When the first result came
   back `analysisPath: "live"`, kick off `forceFileAnalysis` and hand the corrected
   `{ rawFrames, skeletonFrames, recordingStats }` to a new `onCorrectedAnalysis` callback. When
   the first result was ALREADY the file pass, there is nothing to correct and the callback never
   fires.
4. **THE CORRECTION IS A TRACE CORRECTION, which is what makes it tractable.** Everything an
   athlete reads -- reps, range of motion, velocities, the scale blend, the trust score -- is
   derived from the trace by `summarizeTrackedSet`, in TypeScript, which is exactly what
   `capture-replay.ts` proves by re-deriving all of it offline. So the correction does not need to
   re-run the dialogs' UI: it re-runs the same summariser over the better trace and replaces the
   stored numbers.
5. **The save path has to be able to correct a capture it has already confirmed.** This is the one
   place with a trap already recorded in CLAUDE.md: build 620/625's `capturePersistedRef` +
   `buildLogPayload` WeakMap decides which captures a later save may OMIT. **A correction must
   force its capture to be INCLUDED**, or the server keeps the live numbers forever and the
   correction is silently dropped -- the exact failure build 625 fixed in the other direction.
6. **The export must say a correction happened.** `analysisPath` already records which pass
   produced the numbers; it needs a sibling saying whether the row was corrected after the fact,
   and what the live pass had read, or a calibration session cannot tell a corrected take from one
   that never needed it.

### WHAT ALREADY SURVIVES, so nobody rebuilds it

Checked, and this half is in good shape: the queued save's BODY is written to a FILE on the phone
(`pending-log-files.ts`, build 560) so the 5MB localStorage quota cannot trim it; the flush listens
on `online`, `networkStatusChange` AND `resume` (build 625 -- `online` alone is the bug, a request
that dies with `TypeError: Load failed` never went offline); a 400 holds a queued set for a week
rather than deleting it (build 571); the video upload has its own retry queue; and the 409
catch-up recovers a lost response. **All three of 2026-11-09's sets reached the server with their
clips despite Scott backgrounding the app mid-take on at least one of them.**

### WHAT TO MEASURE WHEN IT IS BUILT

The claim to prove is that the corrected numbers differ from the live ones by something worth the
machinery. **It is already measurable without a phone**: take any stored FILE-path capture, degrade
its trace to the live path's measured profile (19 dropouts, `cadenceHeld` 0.935, 1.5s lost) and
replay both through `summarizeTrackedSet`. If the numbers barely move, the honest answer is to
tighten the gate instead and skip the second pass. **Do that measurement first.**

## Round thirteen, 2026-11-09 evening: set 3 on 724, measured, nothing shipped

Export `93688684-forge-captures-recent.json` (2026-11-09 20:55 UTC). **It is NOT committed** --
it lived in a session scratchpad that went with the container, and the committed
`__fixtures__/ovr-2026-11-09-export.json` holds set 1 only. The numbers below for set 3 are the
previous session's measurements, recorded in its handoff; the set-1 numbers were re-measured
here off the committed fixture. **Re-download that export and commit it as a fixture before
anything below is acted on.**

Set 2 is missing on all three lifts: the six tracker dialogs that skipped `onCapture` when no
video upload was in flight, fixed in 726. **Pairing, confirmed by Scott: Forge set 3 is OVR set 3
for the squat and OVR set 2 for the RDL and the box jump.**

### Back Squat set 3 vs OVR set 3: ROM +17.8%, mean +22.0%, peak +15.8%

The CLOCK is right (drive windows 0.934 / 0.900 / 0.934 / 0.934 / 1.034s against the sensor's
0.95 / 0.95 / 0.92 / 0.97 / 1.03), so round twelve holds and this is distance. Every ruler moved
under 3% between sets 1 and 3 while the scale the sensor needs dropped 16.6%, so it is not the
ruler either. Off `bodyWitnessTrace`, set 3's HIP travelled 22.1in against the sensor's 22.5
(-1.8%) and the SHOULDER -- the point the bar-on-back rule (2026-09-28) calls the bar -- 25.8in
(+15%), on shallow reps.

**The same measurement on set 1, the only stored squat with a witness trace** (`hp` and `sh` in
analysis pixels, median-of-7 smoothing, bottom against the top within 2.5s after it):

| rep | hip px | shoulder px | shoulder / hip |
|---|---|---|---|
| 1 | 166.1 | 174.2 | 1.049 |
| 2 | 170.3 | 178.7 | 1.049 |
| 3 | 165.4 | 173.1 | 1.047 |
| 4 | 165.3 | 177.7 | 1.075 |
| 5 | 175.7 | 167.8 | 0.955 |

(The first hip excursion in the trace, at 1.0s, moves the hip 332px and the shoulder 40px -- the set-up, not a squat -- and is left out.)
Set 1 reads range of motion **-8.3%** off the shoulder, so the hip would read it about **-12.7%**.
**A hip bar point is +17 points on set 3 and -4.4 on set 1.** Two takes, opposite answers: this is
Rule #6's case exactly, and the shoulder/hip ratio itself moves with depth (1.05 on 31.5in reps,
1.17 on 22.5in reps), which is a geometry to model, not a constant to fit. **Not changed.**
What would settle it: the witness trace on the 10-29 and 11-05 squats (the server derives it at
download from the stored skeleton file, so a fresh export of those days carries it) -- five more
takes of the ratio against depth before the bar-on-back rule is touched.

Also: loosening `heightRulerUncertainty` is NOT the lever -- the height ruler reads 12.7% LOW on
set 1 and 7.3% HIGH on set 3.

### Romanian Deadlift set 3 vs OVR set 2: ROM +25.0%, mean +65.2%, peak +80.3%

Mean error 2.6x the range error, so the CLOCK -- the opposite of set 1 (pure scale, -25%). Reps
1-6 run a third long and 7-8 are right; rep velocities 0.69-1.75 against a sensor flat at
0.63-0.79; a plate joined the blend for the first time on an RDL and voted 34% high. A segmenting
failure, not a calibration point. Not fitted.

### Box Jump set 3 vs OVR jump squat set 2: nine "jumps" on a five-rep set

Five ups and four step-downs off the box (the ankle at the floor, then ~92cm for 1-2s, five
times, with four returns). The ups: takeoff 2.85 m/s against 2.71 (+5.3%), height 14.2in against
25.8 (-45%). The step-downs: 7.2in, 1.81 m/s. Set 1 (2.9-4.0s on the ground) did not do it; set 3
(1.25-2.3s) did, so the step-down is counted only at a real set's pace. **`summarizeJumpSet`
already rejects a landing more than 3cm below its takeoff (`dismount_rejected`)**, so a step-down
that reaches the rep list got past that test -- its takeoff and landing were measured from the
wrong surface, most likely because the baseline had not re-anchored to the box top before he
stepped off at that tempo. That is a hypothesis about `summarizeJumpSet`'s grounded branch, and it
cannot be checked without the set-3 trace: **the rule waits on the export.**

## Round twelve, 2026-11-09: the squat's clock, not its scale -- a lockout pause was counted as lifting

*Written by the Opus session of 2026-11-09. Scott: "Make sure you take all the notes too I'm tired
of going backwards? Label them in case fable takes over." Everything needed to continue is here;
the one-line version is at the top of the status board.*

**WHAT WAS FILMED.** Back Squat 135x5, Romanian Deadlift 135x8 and Box Jump x5 onto a 24in box, on
**build 720**, beside the OVR. Scott: "I am only doing squats box jumps and rdls so don't touch
anything else." The OVR's screens are headed BACK SQUAT, **DEADLIFT** and **JUMP SQUAT** -- its own
vocabulary, not three different lifts; see the status board's "How to read an OVR screen".
Fixture: `client/src/lib/__fixtures__/ovr-2026-11-09-export.json`. Ground truth:
`OVR_BACK_SQUAT_2026_11_09`, `OVR_ROMANIAN_DEADLIFT_2026_11_09`, `OVR_BOX_JUMP_HIP_2026_11_09`.

| lift | Forge | OVR | error |
|---|---|---|---|
| Back Squat range | 73.4 cm | 80.0 cm | -8.3% |
| Back Squat mean | 0.43 | 0.72 | **-40.3%** |
| Back Squat peak | 0.90 | 1.05 | -14.3% |
| RDL range | 37.8 cm | 50.6 cm | **-25.2%** |
| RDL mean | 0.56 | 0.76 | -26.3% |
| Box Jump height | 73.3 cm | 69.8 cm | +5.0% |
| Box Jump mean | 0.74 | 1.48 | **-49.9%** |

### THE SQUAT: A MEAN ERROR FIVE TIMES THE DISTANCE ERROR IS THE CLOCK, AND THIS IS THE THIRD TIME

The 2026-10-06 bench made this argument first and round six made it again: **a scale error moves
the distance and the velocity by the same factor, so an error that moves one and not the other is
not scale.** Range -8.3%, mean -40.3%. It is the clock.

**WHAT THE CLOCK WAS COUNTING.** Measured off the stored trace, per rep, the seconds inside the
reported window in which the bar had already arrived at the top and was standing: **0.30, 0.20,
0.33, 0.37s**. Take them out and the drive durations are 0.97 / 1.10 / 1.17 / 1.37s against the
sensor's own implied concentric (its range over its mean) of 0.99 / 1.10 / 1.19 / 1.12s -- reps 1,
2 and 3 to within 0.02s. Rep 1's mean goes 0.59 -> 0.77 against the sensor's 0.78.

**IT ALSO MANUFACTURED A FATIGUE CURVE THAT IS NOT THERE.** Forge read 0.59 / 0.54 / 0.48 / 0.44 /
0.27 and called it a 54% velocity loss; the sensor read 0.78 / 0.71 / 0.70 / 0.71 / 0.74, flat.
Scott stood a little longer at lockout as the set went on and each rep absorbed it. **A monotone
decay in the per-rep means beside a flat sensor is the signature of this class** -- look for it.

**WHY IT WAS CLOSER ON 11-05 AND NOT A CONSTANT ANYBODY MOVED.** On 11-05 his concentrics ran
0.87 / 0.80 / 0.87 / 0.90 / 0.97s, continuous, no pause, and Forge read 0.84 against the sensor.
Today he paused. Round ten (build 714) shipped `restArrivalAfterPeak` -- "a rep ends when the bar
comes to rest" -- for exactly this, and **`REST_AT_TOP_SECONDS = 1.0` means it demands a WHOLE
SECOND of stillness before it will call the bar rested.** Between reps he stands 0.2-0.4s, so it
never fired. It fired exactly once in the set: rep 5, where he stood 3.1s before racking.

**SO THE RULE, AS SHIPPED, COULD ONLY EVER FIRE ON THE LAST REP OF A SET.** That is the finding to
carry forward. Its own docblock claimed it was "inert by construction on every rep that reverses
out of its top ... because its rest is where the phase already ends" -- true of the bar's POSITION
and false of the rep's CLOCK, which runs to the phase's end whether or not the bar is moving.
**"Every number reads as before" was the defect, written down and mistaken for a guarantee.**

### THE TWO CHANGES, AND THE SPLIT BETWEEN THEM IS THE POINT

**1. A RULE (shared): a rest the phase ENDS INSIDE is still a rest.** `REST_AT_TOP_MIN_SECONDS`
in `bar-tracking.ts`. The second's worth of stillness is a CONFIRMATION window, not the definition
of a rest; when the phase ends before it elapses there is still the standing time to cut.

- **The floor is 0.4s and it was measured, both ways.** Below ~0.36 the rule also cuts the
  2026-10-29 RDL's 0.15s tails, and that take moves from **+7.8% to +12.2%** against its sensor --
  so those tails are time the sensor COUNTS AS LIFTING, not a stand, and leaving them alone is
  correct rather than convenient. Above 0.40 the squat's benefit starts to come off (0.42 takes
  rep 1 back from 0.94s to 1.24s). 0.4 is the round number inside [0.36, 0.40] and is the FIRST
  value: both bounds come from two takes, so re-measure it on the next paused take.
- **THE CUT LANDS AT THE ARRIVAL, NOT AT THE FIRST STILL SAMPLE.** The extent allowance is four
  margins, so the first sample that is "still enough" can be 4cm short of where the bar got.
  Returning it throws that real travel away with the stand and reads the mean HIGH: **it moved
  three takes with no pause in them 1.0-2.6 points further from their sensors** (the 09-29 bench
  set 7, the 10-30 press set 1, the 11-06 bench). Walking forward to within ONE margin of the
  furthest the bar reached puts all three back exactly where they were.
- **AND THE RULE HAS TWO ENDS NOW, WHICH IS WHAT KEEPS IT SAFE.** `repEndIdx` is the
  rep-DECIDING end -- the reported range of motion, the travel window, and through that window's
  duration every phantom, rack-move and overlong test that decides which phases are reps -- and it
  still takes the full second. `reportEndIdx` is the rep-REPORTING end and only the drive window
  reads it. **The first version did not split them and turned a ten-rep bench
  (`bench-settle-2026-09-29`) into eleven**, besides moving eight takes with no pause in them.
  "Changing what a number is read over must not change which reps exist" is this file's own rule
  and it was broken inside an hour of being quoted.

**2. A NUMBER (this lift's own): `FITTED_OVERRIDES["Back Squat"].driveOnsetFraction` 0 -> 0.02.**
Round nine took it 0.02 -> 0 on four CONTINUOUS sets, with the argument that "a positive fraction
only ever trims the zero-speed turnaround samples, which the sensor counts". True of those four.
**At 0 the reported window has no speed-based close AT ALL** -- the threshold is zero, so
`trimPhaseToDrive` never closes early -- which is not a small value but a different KIND of value,
and it leaves the window entirely at the mercy of the phase boundary. Swept over all five paired
squats with the rest fix in:

| driveOnsetFraction | 10-01 s1 | 10-01 s2 | 11-05 s1 | 11-05 s2 | **11-09** | bias |
|---|---|---|---|---|---|---|
| 0 | -0.2% | -1.1% | +2.2% | +1.4% | **-34.1%** | -6.3% |
| **0.02** | +1.8% | +2.2% | +4.6% | +2.7% | **-16.2%** | **-1.0%** |
| 0.03 | +2.8% | +3.2% | +5.8% | +3.9% | -16.2% | -0.1% |

The four continuous takes pay 2-3 points and all stay inside 5%; the bias falls sixfold and the
worst case halves. **0.03 is NOT the next step and buys nothing** -- the 11-09 take reads -16.2%
there too, because the threshold has already passed the last slow sample of every rep.

**WHAT THE TWO TOGETHER COST, on every stored trace in the corpus (44 captures): ONLY BACK SQUAT
TAKES MOVE.** Bench, Pendlay row, barbell and dumbbell shoulder press, RDL and both jumps are
bit-identical. **No rep count changes anywhere and no range of motion changes anywhere.** The squat
takes: 11-09 0.44 -> 0.61, 11-05 s1 0.85 -> 0.87, 11-05 s2 0.84 -> 0.85, 10-29 s1 0.80 -> 0.81,
10-19 s2 0.83 -> 0.86, 10-01 s1 1.00 -> 1.02, 10-01 s2 0.92 -> 0.95, and the three walkout squats
(no sensor) by a point each.

**THE SQUAT'S SET MEAN: -40.3% -> -15.3%** (0.43 -> 0.61 against 0.72), and its reps read
0.94 / 1.37 / 1.23 / 1.33 / 1.13s against the sensor's 0.99 / 1.10 / 1.19 / 1.12 / 1.11.

### WHAT IS STILL OPEN ON THE SQUAT, NAMED SO IT IS NOT MISTAKEN FOR DONE

- **Reps 2 and 4 still run ~0.2s long.** The bar point DRIFTS while he stands -- it is carried by
  the SHOULDERS on a back squat (`barWitness: "shoulders"`, `torsoStillThisTake: false`) -- so the
  "furthest the bar reached" that the arrival walk aims at is further than the real arrival, and
  the cut lands late. A shoulder landmark keeps rising for a second after lockout because the
  athlete finishes straightening; the bar does not.
- **Rep 5 is the rack rep and its trace creeps 12cm over 4.6s after the lift.** Swept: the rest
  rule's extent allowance (`REST_AT_TOP_EXTENT_MARGINS`, 4 margins = 4cm) is what bounds it -- at
  8 margins the arrival lands on the true one. **NOT SHIPPED: that is one rep choosing a shared
  constant**, and 8cm of creep in a second would let a grinding sticking point read as a rest.
- The peak now reads **+1.9%** against the sensor, which was -14.3%. Not fitted; it followed.

### THE OTHER TWO: READ, MEASURED, AND DELIBERATELY NOT FIXED THIS ROUND

- **THE RDL IS A PURE SCALE ERROR AND THE ARITHMETIC SAYS SO.** Mean -26.3% against range -25.2%:
  the two move together, which is exactly the test the squat FAILED. So its window is right and
  the scale is 25% low.
  **AND NO RULER IT MEASURED CAN REACH THE SENSOR, WHICH IS WHAT STOPS THIS BEING A CONSTANT.**
  The take shipped `scaleFactor` **0.0041784** and the sensor's own range requires **0.0055870**.
  Its three candidates are `body_3d` 0.0036390 (-34.9% of what is needed), `depth` 0.0049213
  (-11.9%) and `shoulder_width` 0.0046062 (-17.6%) -- **every one of them low**, and the highest
  is still 12% short. So no reweighting of these three lands on the sensor, exactly as the
  2026-10-07 bench could not be reached by any blend of what it measured. **Do not fit a ruler
  uncertainty to this take.**
  **AND THE OBJECT SYSTEM PRODUCED NOTHING, WHICH IS WHERE THE WORK IS.**
  `objectDetection.framesWithCoreMlImplement` is **0** over 509 tracked frames,
  `objectLock.framesLockHeld` 0, `freshDetections` 0, `referenceObject` null, and
  `objectGate.plateScaleIfAdmitted` null -- so there was no plate reading to admit OR refuse. The
  pose-side implement witness ran (502 / 492 frames at 0.55 confidence) and the CoreML detector
  found no barbell at all. CLAUDE.md's own rule applies without qualification: "Never fit a
  body-ruler constant without first saying what the object system produced. If the answer is
  'nothing', the work is the detector, not the constant."
  **AND THE POSTURE MEASUREMENT READS 4.39 DEGREES ON A HINGE, FOR THE THIRD TAKE RUNNING**
  (7.13 on 10-08, 1.53 on 10-19, 4.39 today; `torsoFromVerticalP90Deg` 21.5). It is the one
  independent check that a posture LABEL matches the posture FILMED, and the mechanism is now
  named: `measurePostureFromFrames` takes `atan2(|dx|, |dy|)` on the shoulder-to-hip vector in
  IMAGE coordinates and reports the MEDIAN over every frame of the set. Two things defeat it --
  a hinge filmed anything but square-on rotates the torso OUT of the image plane, where |dx|
  barely moves; and a median over a set that is half standing is near the standing value by
  construction. **The headline should be the extreme, not the median**, and the field already
  carries a P90. It records and gates nothing today (2026-10-06: "It measures and overrides
  nothing"), so changing it moves no number and is safe whenever somebody takes it. It also finds **7 reps against 8 logged**, with rep 1's range 51.5cm
  against 35.6-41.1 for the other six -- the missing pull is merged into rep 1, not lost, and
  **none of its reps holds at the top** (`heldAtTopSeconds` is 0 on all seven), so round twelve's
  rule is not what it needs. Recorded in `KNOWN_UNDERCOUNTS`. **Next: read
  `calibration.scaleBlend` on this take for which ruler carried the vote, then a small step in
  `FITTED_OVERRIDES["Romanian Deadlift"]`, costed on every ledger row.**
- **THE BOX JUMP'S HEIGHT IS GOOD (+5.0%) AND ITS VELOCITIES ARE NOT** (-49.9% mean, -68.1% peak),
  with **6 reps found against 5 logged**. `boxRise` carried a 1.399 scale correction off net rises
  of 77-91cm onto a 61cm box. The countermovement read disagrees rep to rep: dip **1.4cm** on rep
  1, **no countermovement block at all** on rep 2, **35.5cm** on rep 4; `riseToApexMeanVelocity`
  0.82 / - / 0.33 / 0.35 / 1.45 / 1.53.
  **AND THE MECHANISM IS NAMED, WHICH IS MOST OF THE NEXT SESSION'S WORK.** Read those six rows
  beside the sensor's 1.476 and 69.8cm: **reps 5 and 6, the two with REAL dips (27.8 and 22.2cm),
  read `riseToApexCm` 73.9 and 67.2 and means 1.45 and 1.53 -- on the sensor.** The three that
  read a shallow dip (1.4, 8.6, 35.5cm with rises of 28.8, 35.1, 30.9cm) are the ones a mile off.
  **So the pipeline is right where it finds the countermovement and wrong where it misses it**,
  and the set mean is an average over both.
  `measureCountermovement`'s bottom search walks back from takeoff and **breaks at the FIRST
  sample more than `COUNTERMOVEMENT_HYSTERESIS_M` (1cm) above the deepest point so far** -- so a
  wobble partway down the descent ends the search and the shallow point becomes "the bottom". A
  1.4cm dip over 0.06s is not a countermovement; it is the jitter the hysteresis exists to
  tolerate, being accepted AS the dip because line 225's floor is the hysteresis itself.
  **NOT FIXED TODAY, deliberately:** taking the deepest reversal in the window instead of the
  first is an algorithm change on a lift whose SCALE is also in question (`boxRise` is carrying a
  1.399 correction), with five jump takes in the corpus, proposed at the end of a long session --
  which is the shape this file warns about. **The next session's job, and it is well posed:**
  sweep "deepest dip in the window" against "first reversal" over every jump take with a sensor,
  with the rep counts held, and read `bodyWitnessTrace` (this fixture carries 415 hip points) to
  confirm the real dip is where reps 5 and 6 say it is.

### THE HARNESS, so the next session does not rebuild it

Two scratch scripts drove every number above and are worth recreating in ten minutes:
a **snapshot** that replays every capture in every `__fixtures__` file through `replayCapture` and
prints one line each (run before and after a change, diff the two -- that is how the rep-count
regression was caught), and a **score** that maps each fixture to its `OVR_*` ground truth and
prints the mean/peak error. The second's mapping table is the only part worth keeping by hand.

## Round eleven, 2026-11-06: bench, dumbbell shoulder press and single-arm dumbbell row on 714 -- the first dumbbell lifts beside the sensor

Scott filmed set 1 of each on build 714 (`5003fef`, live path, 75in on file) and sent the OVR
screens and the export. "Same as before, at least one fix per lift, this is the first time we've
ever tested dumbbell exercises though. So we need to check the object detection, are the two
camera systems and the ai overwatch working together? Are errors happening there?" And: "Just those
three lifts, bench, dumbbell press, and the single arm dumbbell row." The OVR screens: bench 135x8
(8 reps); "Push Press" 35lb x10 with reps 1-2 the set-up ("skip first two reps on OVR they were
setup reps"); "Pendlay Row" 70lb x18 with reps 1-2 the set-up and the other sixteen eight on the
filmed arm and eight on the other ("skip reps 1 and 2 as they were also setup reps").

### Were the three systems working together? Read off the export, take by take

| take | body tracker | object system | overwatch |
|---|---|---|---|
| Bench Press | 633 usable frames, 569 both-hand points | class **plate** (right), 724 samples at 0.90, lock held 866 of 994, refused on `aspect_ratio` (1.96) | judged 994, frozen 0 |
| Dumbbell Shoulder Press | 582 usable, 491 both-hand | class **dumbbell** (right), 100 CoreML frames at 0.60, lock held **30 of 741**, 70 breaks on low confidence | judged 741, frozen 0, 69 body-suspect |
| Single-Arm Dumbbell Row | 632 usable, **537 lone-hand carries, 84 midpoints, 11 bare** | class **plate (WRONG)**: `bent_over` forced it before the equipment map; 14 frames at 0.37, lock held **0 of 963** | judged 963, frozen 0 |

So: all three ran on all three takes (Rule #5 met in the sense of RUN and RECORD), the object
system asked for the right class on two and the wrong one on the row, and the detector's dumbbell
class is weak on a press (a 0.60 mean confidence and a lock on 4% of frames) where its plate class
is strong on a bench. Overwatch's `framesFrozenByLandmarks` is 0 on all three.

### Bench Press 135x8: -12.6% on range of motion, and the STATURE YARDSTICK did it

8 of 8. Range of motion 29.3cm against the sensor's 33.5 (**-12.6%**); mean 0.64 against 0.70,
peak 1.08 against 1.01. The scale shipped from the collapsed 3D pair ALONE (torso 3.179e-3 and
depth 2.932e-3 -> 3.053e-3, -12.5% of the 3.491e-3 the sensor requires), because
`rejectImplausibleScales` convicted the shoulder ruler (4.111e-3, **+17.8%**) at an implied
stature of **163.6in**. The span it read is the nose-to-ankle span of a SUPINE athlete filmed from
the foot of the bench, 1011 units -- which at the scale the sensor requires is a **139-inch man**.
The yardstick was the thing that was wrong. Hand the blend the three rulers it measured and the
shoulder (+17.8%) and the pair (-12.5%) bracket the sensor: **+2.5%**.

**The fix is a RULE, shared.** The 10-06 shoulder fix wrote "the body-length yardstick is
consulted only where a body length IS a stature" and coded it as `posture === "bent_over"`. A
lying, seated or supported athlete's span is not a stature either, so the yardstick stands down
wherever the height RULER does (`postureAllowsHeightCalibration`), because both read the same span
as a stature; the grip yardstick still runs on every posture. Costed on every stored take and
fixture: the only non-standing take in the corpus whose stature yardstick ever convicted anything
is this bench (the 10-30 row's two refusals were the GRIP's; the box jumps' are standing), so
nothing else moves. Rule #1 in shape: a yardstick standing down only ever ADMITS.
`a-supine-span-is-not-a-stature.test.ts` reproduces the conviction from the take's own numbers,
then the admission without the span, and scans the dialog for the gate.

**THE PLATE WAS FOUND, MEASURED SMALL, AND ADMITTING IT WAS BUILT, COSTED AND NOT SHIPPED.** The
best plate read since the 10-30 bench: 724 samples at 0.90, 866 of 994 frames locked, boxed 60.85
x 119.96 px -- aspect 1.96, a 45cm disc seen about 59 degrees off its face, which is what filming
from the foot of the bench produces -- and refused on `aspect_ratio` alone at the shared 1.7.
`plateBoxToExpectedRatio` 0.814, `plateScaleIfAdmitted` 3.751e-3 against the sensor's 3.491e-3:
the box is **7% small**, the direction round six predicted for the retrained detector. The
per-lift plumbing exists now (`referenceObjectVerdict` takes `maxPlateAspectRatio`, defaulted to
the shared constant; the dialog hands it the record's value), and `FITTED_OVERRIDES["Bench
Press"].maxPlateAspectRatio = 2.0` was written, costed and DELETED: with the shoulder admitted the
plate takes 73.9% of the blend and the take reads **+6.2%** against +2.5% without it, and with the
stature yardstick still running the plate is convicted by it too (implied 149in), so the ceiling
alone moves nothing. Every record still reads 1.7. The tracker-arbiter test holds the parameter
and the default apart.

**Velocities at the shared record:** mean -8.6%, peak +6.9%, rep for rep 0.60 / 0.66 / 0.68 /
0.65 / 0.66 / 0.65 / 0.60 / 0.60 against 0.71 / 0.73 / 0.74 / 0.73 / 0.72 / 0.72 / 0.66 / 0.64.
The mean's error is the scale's -12.6% and a window reading long; the corrected scale alone would
take it to about +4%. NOT fitted (Rule #6, and the bench's window is the open rule from round
eight). Ledger row `2026-11-06-bench-press-set-1`, `liveErrorPct` +2.53%.

### Dumbbell Shoulder Press 35lb x8: +47% on range of motion, EVERY ruler high

7 of 8. Range of motion 85.6cm against the sensor's 58.2 over its reps 3-10 (**+47.0%**); mean
1.52 against 0.834, peak 2.78 against 1.36 -- the scale's +47% and nothing else to read until the
scale is right. Shipped 2.980e-3 against the 2.027e-3 the sensor requires, and every candidate
was high:

| ruler | scale | vs sensor | weight |
|---|---|---|---|
| shoulder_width | 3.721e-3 | **+84%** | 16.7% |
| height | 2.928e-3 | **+44%** | 66.7% |
| body_3d (upper arm) + depth, collapsed | 2.445e-3 | +21% | 16.7% |

- **The shoulder ruler**: a 117.7-unit span that is 0.239m at the sensor's scale against this
  athlete's 0.438m biacromial breadth -- the landmarks collapsed to **55%** with the arms
  overhead. The 10-09 grip rule catches exactly this on a BARBELL press (grip/shoulder 2.06 ->
  the ruler loosened) and misses it here at 1.735, because a dumbbell grip is narrower than a
  barbell's, not because the shoulders read better. `spanSpreadFraction` 0.088, so the
  self-disagreement floor did not fire either.
- **The height ruler**: `noseToAnkleFrames` 418 of 741, the ankle landmark wandering 420px
  (y -445 to -23) while the wrists sat at the TOP edge of the frame at lockout -- a short,
  jittery stature span. (On a standing lift the yardstick rule above leaves it alone, correctly:
  this IS a stature, badly measured.)
- **The 3D pick**: the six bones read upperArm 2.300 / forearm 1.522 / femur 2.571 / shin 2.004
  / torso 2.060 / shoulderWidth 2.542 (e-3). The **torso and shin read the sensor within 2%**;
  the median across an even count takes the upper middle, the upper arm, +13%. Recorded, not
  changed: on the bench the upper middle (the torso) was the better bone, so a different pick is
  a shared rule that moves every take both ways and wants costing on the corpus.
- **The travel is right.** The body witness's per-rep wrist travel is 287px, which at the torso's
  scale IS the sensor's 58cm. The 2D rulers are wrong, not the hands.

**The fix, the small per-lift step Scott's standing order asks for:** `FITTED_OVERRIDES["Dumbbell
Shoulder Press"].biacromialToleranceFraction` 0.2 -> **0.4**. Swept on the take's own candidates:

| shoulder floor | height | blend | vs sensor |
|---|---|---|---|
| 0.2 | 0.1 | 2.980e-3 | +46.98% (as filmed) |
| 0.3 | 0.1 | 2.904e-3 | +43.25% |
| **0.4** | **0.1** | **2.874e-3** | **+41.76%** |
| 0.6 | 0.1 | 2.851e-3 | +40.62% |
| 0.2 | 0.2 | 3.032e-3 | **+49.53% -- WORSE** |
| 0.4 | 0.2 | 2.802e-3 | +38.19% |

Loosening the HEIGHT ruler alone makes the take worse, because the weight it gives up lands on the
shoulder; that is why the step is on the shoulder. A floor, so it can only loosen (Rule #1). 0.6 is
diminishing and is the next step only if the next press reads the same way. What is left (+42%) is
the height ruler and the 3D pick, both mechanisms, both recorded above rather than fitted on one
take. Ledger row `2026-11-06-dumbbell-shoulder-press-set-1`, `liveErrorPct` +41.76%.

**And the count:** 7 of 8 at a scale +47% high. The rep gate reads a short press as no press at
that scale; `KNOWN_UNDERCOUNTS` carries it at 7 so the day the scale lands the entry comes due.

### Single-Arm Dumbbell Row 70lb x8: ten reps at HALF the travel -- two defects, both rules

Ten reps found for eight logged; range of motion **21.9cm** against the sensor's 41.3cm on its reps
3-10 and 47.1cm on reps 11-18 (the other arm). Mean 0.43 against ~0.85, peak 0.65 against ~1.33.
The scale (1.983e-3, body_3d upper arm and shoulder 50/50, the depth collapsed in) is NOT the
fault, and that is the whole finding:

1. **THE OBJECT SYSTEM ASKED FOR A PLATE ON A DUMBBELL LIFT.** The dialog resolved its class
   posture-first -- `heightCalibrationUnreliable` ? "plate" : the equipment map -- so a
   `bent_over` lift asked for a plate whatever it was performed with. For a barbell the map says
   plate anyway, so the order never showed until the first dumbbell lift was filmed. 14 frames at
   0.37, no lock on 963 frames: the detector has a dumbbell class (430 labelled boxes, box ratio
   1.00 held out) and spent the take looking for an object that was not there. Rule #5's "a
   tracker names the object it expects". **The equipment's own class comes first now; "plate" is
   the fallback for an implement with no class of its own**
   (`a-dumbbell-lift-asks-for-a-dumbbell.test.ts`). Every barbell lift resolves exactly as before.
2. **THE BAR POINT WAS THE MIDPOINT OF A BRACED HAND AND THE WORKING HAND.** `barPointFromSides`
   builds the middle of a bar: both hands -> their midpoint; one hand -> carried half a span back
   to the middle. On a single-arm row the braced hand sits still on the bench and the working hand
   travels, so the midpoint travels HALF as far, exactly -- 537 of the 632 usable frames were a
   lone hand carried by a half-span measured between a still hand and a moving one, 84 were the
   midpoint. Doubled under a still braced hand the reported range is 43.8cm, between the two arms
   the sensor read. **THE WORKING-HAND RULE** (`workingHandForUnilateral`, bar-tracking.ts): on a
   lift whose `laterality` is `unilateral` the tracked point is the working hand itself -- the
   wrist whose 5th-to-95th-percentile vertical travel over the take is the larger, decided once
   for the take -- never averaged with the braced hand and never carried; a frame without the
   working hand is a frame with no point (the occlusion interpolation already handles it). Tagged
   `w` in the stored trace, counted as `trace.barPointFromWorkingHand`, the hand recorded as
   `trace.unilateralWorkingHand`; a braced-plus-working pair is not pushed as a grip pair (it is
   not a bar). A bilateral lift never reaches the branch, so every barbell take is bit-identical.
   `a-unilateral-lift-is-traced-by-its-working-hand.test.ts` drives the helper on synthetic input
   (the moving hand wins, one jumped landmark does not pick, a hand never seen is never the
   worker) and scans the dialog for the gate, the point and the tag.

**It cannot be replayed on this take**: the stored trace IS the midpoint, and the export's
`bodyWitnessTrace` carries the wrist MIDPOINT too. So the row has **no ledger row this round** -- a
row would score the scale against a range that half-measured the hand, and `shippedUnderDefect` is
a statement about the SCALE, which was fine. The next row take, filmed on the rule, is its sensor
test and gets the row. Ground truth `OVR_SINGLE_ARM_DUMBBELL_ROW_2026_11_06` carries both arms.

**Which arm the camera saw is not recorded** -- the sensor rode the dumbbell across both (41.3cm
and 47.1cm, a real difference between arms) and the camera filmed one. That is what Scott's
per-side filming ask is for ("every set, every rep, every unilateral exercise needs to have a way
to film both sides separately"); it is the next piece of work.

### What is NOT fitted this round, and why

- The bench's window: the mean reads -8.6% on a take whose scale is -12.6%; fix the scale first.
- The press's height ruler: swept, worse (see the table). The 3D bone pick: a shared rule.
- Anything on the row: a trace defect, no number reaches it until the working hand is traced.

### Where things are

`client/src/lib/bar-tracking.ts` (`workingHandForUnilateral`, the `w` source),
`client/src/components/av-bar-tracker-dialog.tsx` (the class order, the working-hand point, the
yardstick gate, the per-lift aspect ceiling handed to the verdict), `shared/tracker-arbiter.ts`
(`referenceObjectVerdict.maxPlateAspectRatio`), `shared/camera-tunables-by-lift.ts` (the press's
record and evidence), `shared/accuracy-ledger.ts` (two rows plus `rejectedAsFilmed`),
`client/src/lib/tracker-ground-truth.ts` (three constants), the fixture
`__fixtures__/ovr-2026-11-06-export.json`, `ovr-2026-11-06-every-lift-reads-only-its-own-record.test.ts`,
and the three rule tests named above. Client-side: calibration work, `verify_build` then `beta`
when Scott lifts the hold.

## Round ten, 2026-11-05: set 2 of all three -- the RDL's eighth rep was a hold, and so was set 1's

Scott filmed set 2 of each lift on 712 (Back Squat 135x5, Romanian Deadlift 135x8, box jump x5)
between the morning's set 1 and a stale-cache autosave that deleted set 1 from the server (see
CLAUDE.md, "THE DAY SCREEN HYDRATED FROM THE CACHE"; the fixture is the only copy of set 1 now).
"Same as before ignore set one on box jumps on the OVR. Obviously rdl only recorded 7 reps when
OVR says 8 so we were wrong there." Three rules and one step; every number below is on the
fixture replay at the final rules, and the whole corpus was recounted.

### Romanian Deadlift: a rep ends when the bar comes to rest

The eighth pull is in set 2's trace -- 59cm up in 0.75s, the same shape as the seven before it --
and then the athlete stood at lockout for 2.2 seconds while the recording ran on, the bar
creeping 2cm up and then 8cm as they shrugged and stepped. `segmentPhases` ends a phase only on a
reversal of at least the gate, so drive, stand and shrug were one 2.8-second "concentric" whose
travel window ran to the shrug's end, and the overlong rack-move test (2.5x the median duration)
deleted it. A filmed rep with no row: Rule #1's own failure.

**`restArrivalAfterPeak`** (bar-tracking.ts, shared): walking forward from the phase's peak on the
RAW series, the first sample from which the bar moves less than four travel margins in a whole
second is where it came to rest; if the phase then goes on past the furthest point that rest
reached, the rep ended at the rest and the remainder is a hold with something after it. Every
measurement on the rep (travel and drive windows, distance, gaps, the count-trim's own window)
reads to the rest; the segmenter's phase keeps its endpoints, so alternation and the rep count
are not changed by the cut itself. Inert on every rep that reverses out of its top, by
construction: the phase ends inside the rest and nothing is cut. Four things were measured
getting there and each is in the code's comments: the extent is read over the WINDOW, not from
its first sample (a held bar creeps); on the raw series, not the smoothed (the Kalman smoother
overshoots the arrival at lockout and reads as movement inside the hold -- the 10-19 take's rest
was never found on the smoothed series); the drift is judged past the rest's own top, not past
the arrival (a paused lockout that reverses must stay whole); and a phase cut at a rest after
LESS than half a rep's movement is a settle, wherever it sits (`isPhantomByShape`), because the
cut turned bench-unrack-capture's 5-second settle over the chest into a 0.13s, 6.5cm "rep".

**And the set-up is not the eighth.** On set 1 the rule returned the real eighth pull (behind a
1.7s stand) and the count then had nine: round nine's "starved rep 1" -- 48.6cm with 61% of it
inside a 0.239s hole, 2.3s before the first pull where the pulls sit 1.0s apart -- was the
set-up. The count-trim scored it 0.6 and the real eighth 0.1 (its window read over the whole
phase, hold included; fixed, the trim reads to the rest too), so it took the rep and kept the
set-up. A sample-starved edge phase is now the least rep-like thing in the set when the count
says there is one too many: raised to the trim's floor, never above a phase that scores past it
on its own. Set 1 reads 8 of 8 as the eight pulls; the 10-19 RDL set 2 reads 8 of 8 and left
`KNOWN_UNDERCOUNTS`; with no count logged either 11-05 set reports the set-up as a ninth rep,
which is the lesser failure and is recorded as such in the replay test. The whole corpus
recounted: no other take moved (bench-unrack-capture went 9 -> 10 -> 9 along the way, which is
the settle rule's reason for existing).

**The window** steps to 0 on the RDL's record, the step round nine named: at 0.02 -> 0 the mean
reads +20.0 -> +15.8% (set 2), +25.8 -> +16.1% (set 1), +32.2 -> +7.8% (10-29 set 1), +25.8 ->
+22.5% (10-19 set 2); counts and ranges untouched by the window, peaks untouched (+19% / +30% on
the two 11-05 sets, not fitted). Set 2's scale: +3.6% over the eight pulls (shoulder +9%, bone
-12%, the plate boxed 2.156x too big and outside the cluster). The eighth pull reads 57.7cm
against the sensor's 62.7: the rest arrives where the bar creeps under 4cm a second, 2cm short
of full lockout on this take -- the rule's cost, recorded.

### Back Squat: the step that stands, and two rules that were measured and refused

Set 2: ROM -2.7%, mean +2.4%, peak +1.6%; rep for rep the means read 0.79 / 0.92 / 0.86 / 0.84 /
0.78 against 0.79 / 0.90 / 0.83 / 0.84 / 0.78. **`heightRulerUncertainty` 0.11 -> 0.12** on the
squat's record, the one-point step round two took: the six squat takes on the current pipeline
all read low as filmed (-4.3 / -0.5 / -0.9 / -0.3 / -1.9 / -2.7 at 0.11), and the step is worth
about +1% on each. On the ledger's sealed rows the live replay reads it as a wash (three better,
four worse: -4.81 -> -3.69, -1.74 -> +0.01, -2.04 -> -1.03, +2.07 -> +3.03, +1.20 -> +2.45, +1.60
-> +2.49, +1.07 -> +2.09), and the sealed-row limit is why -- a row carries the shoulder floor,
not the grip-loosened 0.38-0.40 the phone stated on the 10-29 and 11-05 takes, so their live
numbers sit a point or two high of the as-filmed truth. Rule #6 was applied: the step is a step
and not a fit.

**Measured and rejected, both in the romCm comment in bar-tracking.ts.** The drive-window
distances on the smoothed series read the sensor's reps within 2% on all ten squat reps (-0.3%
and -0.2% on the sets) while the reported range (the raw trace at the phase's endpoint samples)
reads 1.5-2cm under every one -- so "report the smoothed distance" was written and replayed on
every sensor-paired traced take: it lands the four squats (-3.8 / -1.9 / -1.9 / -2.7 -> -1.0 /
+0.7 / +0.1 / -0.3) and reads 2 to 12 points HIGH on all fifteen others (bench set 10 +0.8 ->
+12.5, set 7 +3.6 -> +11.0, the 10-02 row +3.7 -> +10.1, both 11-05 RDLs +4 -> +7). The Kalman
smoother overshoots a fast reversal. The raw extreme within one to three samples of each
endpoint was replayed too and moves no squat (the squat's shortfall is not the endpoint read).
Reverted; `windows.phaseRomCm` carries the smoothed distance for the next reader. The mean's
+2.4% on both sets is one 33ms sample of phase edge on four of five reps (0.868 / 0.800 / 0.867
/ 0.901 / 0.967s against the sensor's 0.868 / 0.813 / 0.912 / 0.913 / 0.980), a mechanism and
not a constant.

### Box Jump: the sensor's window is the apex

Hip drive peak +2.6% smoothed / +5.5% raw on the set (+12 / +6 / -12 / -2 / +10 per rep). The
mean read +24% against 1.47 for the reason round nine gave, and the `bodyWitnessTrace` (in the
export from 712) settles which window the sensor uses: the hip rose 79.8 / 81.4 / 80.1 / 81.0 /
81.9cm from the dip bottom to its highest point over 0.55 / 0.45 / 0.46 / 0.49 / 0.50s, against
the sensor's range over its mean, 0.50 / 0.49 / 0.48 / 0.48 / 0.50s -- inside one hip sample on
every rep. **The sensor's concentric on a jump runs from the dip bottom to the hip's APEX**,
through the takeoff and the flight, where the hip's velocity returns to zero. `measureCountermovement`
reads it now (`apexT`, `riseToApexCm`, `riseToApexSeconds`, `riseToApexMeanVelocityMps`, bounded
a second past takeoff and absent when the trace ends in flight); `applyBoxRiseCorrection`
divides the FLIGHT share of that rise by the box ratio and keeps the drive share at the floor's
scale (the rise crosses from the floor to the box: 81-85cm uncorrected against the sensor's
70-74, drive + flight/1.242 reads 72-75); and the set's `meanVelocityMps` is
`hipRiseToApexMeanVelocityMps`, the drive-to-takeoff mean kept beside it. On the replay through
the stored hip trace (sparser than the phone's own) the set reads +3.1% where the drive mean read
+24%. The phone's own series is what the next take tests.

### What ships and what does not

- `restArrivalAfterPeak` + `REST_AT_TOP_SECONDS` 1.0 + `REST_AT_TOP_EXTENT_MARGINS` 4; the settle
  rule in `isPhantomByShape`; the count-trim reading to the rest and ranking a starved edge first;
  `windows.heldAtTopSeconds` in the export. All shared rules.
- `FITTED_OVERRIDES`: Romanian Deadlift `driveOnsetFraction` 0; Back Squat `heightRulerUncertainty`
  0.12. Evidence re-stated on both.
- The jump's apex window and its box split; `hipRiseToApexMeanVelocityMps` on the set and
  written to the jump's `meanVelocityMps` (workout.tsx).
- Ledger rows `2026-11-05-back-squat-set-2` and `2026-11-05-romanian-deadlift-set-2`; the set-1
  RDL row re-stated over the eight pulls (63.4); the seven squat rows' live errors re-read for the
  step. Ground truth `OVR_*_SET2_2026_11_05`; the fixture carries set 2 and the jump's hip trace.
- `a-rep-ends-when-the-bar-rests.test.ts` (the three rules on synthetic input, five mutations
  named in its header) and the set-2 cases in the 11-05 replay test.
- NOT shipped: the smoothed-series range (above). NOT fitted: the RDL's peaks, the jump's peak.

### Next

1. RDL: the peaks (+19 to +30% on every pull at the right distance); whether the rest cut's 2cm
   of creep should count (the arrival at lockout against the sensor's rep end).
2. Squat: nothing to step. The sample-edge on the drive window is a mechanism change for every
   lift and wants its own costing.
3. Jump: `riseToApexMeanVelocityMps` off the phone's own hip series on the next take; the peak.

## Round nine, 2026-11-05: the first takes on the corrected rule -- the squat lands, the RDL is trace-limited, the jump's hip peak is on the sensor

Scott filmed Back Squat 135x5, Romanian Deadlift 135x8 and a box jump (OVR "Jump Squat", rep 1 a
setup rep he said to ignore) on 710, the round-eight build, and sent the OVR screens and the
export the same afternoon: "Only testing squat rdl and box jumps today so 3 lifts. Like the notes
state I want at least one fix per lift. At least, if there's more do it, fix every error you find
even if it's .001 accuracy. Remember goal is to get as close to 0% to OVR numbers." Then: "Look at
the export too, can you add anything to it to help?" and "When done push to Apple."

### Back Squat: the whole window and one notch of smoothing

The squat was the one of the three analysed on the FILE path (live coverage 0.84 fell under the
gate), and it is the one that reads the sensor rep for rep. Shipped (0.02 / 165): 5 of 5, ROM 73.0
against 74.4 (-1.9%), mean 0.87 against 0.83 (+4.8%), peak 1.20 against 1.27 (-5.5%); rep 1's
drive is 0.868s against the sensor's 0.867. The drive-window distances (72.7 / 74.6 / 73.6 / 75.0
/ 75.6) sit inside 1.6% of the sensor's reps while the set's range is the mean of the reps'
RAW-endpoint distances (71.5 / 72.9 / 72.4 / 73.7 / 74.6), 1.5cm under on every rep -- recorded,
not changed, because which of the two is a set's range is a rule for every lift.

The sweep (every squat take with a sensor, five) says the only window step that moves anything
is 0.02 -> 0: at 0.015, 0.01 and 0.005 every take reads exactly as at 0.02, because the trim at any
positive fraction removes only the zero-speed turnaround samples at the phase's two ends, and the
sensor counts them. Means at 0.02: +1.2 / 0.0 / +2.0 / +2.2 / +4.8 (average +2.0%); at 0: 0.0 /
-3.5 / 0.0 / -1.1 / +2.4 (average -0.4%). Shipped as the squat's own `driveOnsetFraction` 0. The
peak read 4-9% low on every paired squat; the smoother is a time window over 33ms samples, so 165
is five samples and the next narrower window is three (130; 140 and 150 read as 165, 100 and 120
as 130): -5.5 / -4.2 / -9.2 -> -3.9 / -3.3 / -8.5. Shipped as the squat's own `velocitySmoothingMs`
130. Today's take at the new record: **+2.4% / -3.9%**.

### Romanian Deadlift: a starved rep, a window step, and a limit named

Shipped: 8 of 8, ROM 61.5 against 61.2 (+0.5%), mean 1.26 against 0.93 (+35.5%), peak 2.07 against
1.61 (+28.6%). The ROM is an accident of two errors cancelling: rep 1 is a 45.6cm fragment -- its
drive holds a 0.239s hole (t 4436 -> 4675, three low-confidence lone-hand points before it) with
the bar 30cm further on when the trace resumed, 61% of the phase's distance inside one gap, and
both neighbouring gaps 0 so nothing in the export said so -- averaged in with seven reps reading
+3.6%. Reps 2-8 against the sensor's: +1 / +13 / +12 / 0 / +8 / -6 / +15%, where the sensor's own
rep-to-rep spread is 5%. The scale is noisier than it is biased (Rule #6).

**The sample-starvation rule** (shared, `SAMPLE_STARVED_GAP_MULTIPLE` 3 and
`SAMPLE_STARVED_MIN_DISTANCE_SHARE` 0.5 in bar-tracking.ts): a rep whose phase holds a gap past 3x
the take's median interval AND at least half of the rep's distance keeps its row, with
`windows.largestGapSeconds`, `distanceInLargestGapShare` and `sampleStarved` on it, and leaves the
set's range, mean, peak, times and power; the set falls back to every rep when none is whole. The
first draft was the gap alone, and measuring it across every stored take rejected that: gaps past
3x sit inside 20 reps of nine takes, and on the two of those with a sensor (10-30 bench set 1,
press set 2) leaving the rep out moved the set AWAY from it -- a hole the bar sat still through
loses nothing (press set 2 rep 4: 0.208s, 0.0cm). With the distance half the rule catches today's
rep 1 and one 09-29 bench rep (0.1s, 32.2 of 57.2cm) and no rep on a sensor-paired take. Today's
set reads 63.8 (+4.2%) over its seven whole reps, which is what it is.

**The window**: `driveOnsetFraction` 0.04 -> 0.02 on the RDL's record, the step the squat took in
round eight: +35.5 -> +29.0% today, +45.6 -> +32.2% (10-29 set 1) and +30.3 -> +25.8% (10-19 set
2); 0 is next (+17.2 / +7.8 / +23.6%).

**What was measured and NOT fitted.** Per rep the phase durations against the sensor's concentric
(its range over its mean) are 1.38 / 1.38 / 0.92 / 1.04 / 1.35 / 1.11 / 1.05 / 1.03 -- five inside
12%, three short by a third, and each of the three has a 0.19-0.25s dwell at the bottom in front of
its phase (rep 2: the bar creeps DOWN 1.9cm from t 6905 to 7105, then drives 64.5cm in 0.50s where
the sensor's rep 2 is 64.3cm in 0.69s with its peak at 0.35s against Forge's at 0.22). The peaks
read +26 to +54% on every rep (2.24 / 2.29 / 2.16 / 2.34 / 2.02 / 1.91 / 2.27 against 1.69 / 1.72 /
1.62 / 1.64 / 1.51 / 1.51 / 1.47) with the distance right, which no window reaches; only a 400ms
smoothing (twelve samples over a fifteen-sample drive) brings them to the sensor, and that is a
blur, not a peak. The live path's timestamps were checked and are the frames' own presentation
times (the 25ms steps that appear are 3-frame intervals the 0.75 cadence slack admits), so the
clock is sound: on this hinge the WRISTS cover the distance faster than the sensor says the bar
did, and nothing in the export can hold them against the body. A shoulder-floor step
(`biacromialToleranceFraction` 0.2 -> 0.21, worth two points of today's +4%) was replayed on the
six RDL ledger rows and moved three toward the sensor and three away by 0.3 points each; it does
not ship. The RDL is trace-limited: 99 wrist frames under the visibility floor, 26 carried from a
lone hand and 17 bare, cadence 0.939 with 18 dropouts.

### Box Jump: the hip peak is the sensor's; the mean is a different window

Five reps found, the sensor's reps 2-6 in order. Hip drive peak per rep 2.95 / 2.97 / 2.71 / 2.96 /
2.87 (raw 2.90 / 3.01 / 2.64 / 2.83 / 2.82) against 2.84 / 2.77 / 2.85 / 3.00 / 2.70: smoothed +2.1%,
raw +0.3% on the set, +-7% per rep. The box-corrected net rise 69.7 against the sensor's hip range
69.3cm. The drive mean 1.64 / 1.79 / 1.76 / 2.20 / 1.94 reads +28% against 1.46, and the sensor's
own numbers say why: 69.3cm over 1.46 m/s is 0.47s, Forge's drive to takeoff is 0.19-0.23s over
37-42cm -- the sensor's concentric runs past takeoff into the flight. Which point it stops at (the
hip's apex, the landing on the box, a velocity threshold) cannot be read without the hip trace,
which the export did not carry; `bodyWitnessTrace` now does. The fix this round is that the set
has the number at all: `hipDrivePeakVelocityMps` and `hipDriveMeanVelocityMps` on
`JumpSetMetrics`, written to the jump's `peakVelocityMps` / `meanVelocityMps`. Reps 1 and 5 carry
0.26-0.27s eccentrics where reps 2-4 carry 0.67-0.75s -- open, read it off the hip trace next time.

### The export

`calibration.liftRecord` (identity, tracker, bucket, every value and its source) on bar and jump
captures; the per-rep hole fields and the set's starved-rep list above; and `bodyWitnessTrace`
(server-side at download: shoulder, hip, wrist and ankle midpoint y per stored skeleton frame, in
the frames' own pixels y-down, on the bar trace's clock; `server/body-witness-trace.ts`). Ledger
rows `2026-11-05-back-squat` and `2026-11-05-romanian-deadlift`; ground truth
`OVR_BACK_SQUAT_2026_11_05`, `OVR_ROMANIAN_DEADLIFT_2026_11_05`, `OVR_BOX_JUMP_HIP_2026_11_05`;
fixture `ovr-2026-11-05-export.json` and `ovr-2026-11-05-every-lift-reads-only-its-own-record.test.ts`.

### Next

1. Squat: nothing to step until the next take (0 is the last window step); then the set-range
   endpoint rule if the raw-vs-smoothed 1.5cm holds.
2. RDL: window 0; read the hands against the shoulders on the `bodyWitnessTrace` of the next
   export before any peak number moves.
3. Jump: the mean's window, read off the hip trace; the truncated eccentrics on reps 1 and 5.

## Round eight, 2026-11-05: the segmenter had been calling the lowering the lift since 2026-09-30

Scott, 2026-11-05, told the finding and the cost: "Fix it now." Picked up from the 10-31 session
that ran out of tokens mid-analysis; Opus finished rounds six and seven on the inverted labels in
between (set-3 ledger rows, the plate's MAD-to-sigma, the confidence floor, the set-mean window fix,
bench cap 1.6, press onset 0.12). Everything scale-side from those rounds stands; everything
velocity-side was measured on the wrong half of the rep and is re-stated here.

### The finding, proven three ways before anything moved

**The trace is y-DOWN.** `vision-body-landmarks.ts` writes `y = -(joint.y * frameHeight)` from
Vision's bottom-up normalized y, so a larger y is LOWER; `worldVerticalSign` returns +1 when the
shoulders read a smaller y than the hips (every real frame) and the dialog multiplies the trace by
it; `dominantAxisFrame` keeps y's polarity when it projects onto the axis, and the phone's axis is
`IMAGE_VERTICAL_AXIS = { x: 0, y: 1 }`, the identity. `capture-replay.ts` had said all of this in
words since 2026-09-29 ("a larger y is LOWER and the concentric of a squat or a press makes y
decrease") -- and flipped an axis-less trace (`VERTICAL_AXIS = { x: 0, y: -1 }`) so that the
harness got the labels right where the phone got them wrong.

**The rule read a rise in y as the bar going up.** `summarizeTrackedSet`:
`rose = ySmoothed[end] > ySmoothed[start]; return rose === concentricGoesUp`. A rise in y is the
bar going DOWN. So the downward phase was the concentric on every native take with a known axis,
which since the gravity axis (build 576, 2026-09-30) is all of them. The comment above the rule
and `movementAxisFromGrip`'s ("larger means higher") stated the opposite convention, and the one
test written for the rule (`off-axis-segmentation.test.ts`'s grinding set) emitted its synthetic
trace y-UP, so the rule, its comment and its test agreed with each other and with no phone.

1. **Synthetic.** A bench in metres, y-down, six reps, pressing UP 0.40m in 0.5s (0.80 m/s) and
   lowering in 2.0s (0.20), through the real `summarizeTrackedSet` with the phone's axis and the
   bench's record: reported mean **0.17**, eccentric 0.77. Reverse the speeds: 0.76 / 0.20. With no
   axis (the speed heuristic) it reads 0.77 either way. Re-run on 11-05 against `main` after rounds
   six and seven: 0.17 / 0.76, unchanged.
2. **Where the pauses sit.** On every stored take, every pause over 0.4s under 12cm/s, classified
   by whether its y is larger or smaller than the moving bar around it. A row and a press rest at
   the BOTTOM; a squat, an RDL and a bench rest at the TOP. Row and press pauses read LARGER on 8 of
   9 (one row pause tied); squat, RDL and bench pauses read SMALLER on 15 of 17. Larger y is lower,
   on the real traces, on every lift.
3. **The 10-29 Back Squat, rep for rep.** Its UPWARD phases: 0.83-1.00s, 72-75cm, whole-phase means
   0.88 / 0.80 / 0.85 / 0.76 / 0.72 against the OVR's 0.87 / 0.83 / 0.82 / 0.77 / 0.74 -- the fatigue
   trend included. Its DOWNWARD phases: 1.27-1.40s at 0.52-0.60, which is what a squat's descent
   looks like, and those were what the phone reported (then trimmed up to 0.72 by the drive window).

It never failed loudly because a controlled lowering and a drive have similar speeds; on the bench
the descent happened to sit within 3% of the sensor's concentric on set 10 (2026-09-30), which this
file recorded as "the first take to land on the sensor".

### What moved, and what did not

**Did not move:** range of motion (a magnitude), every scale ruler and its uncertainty, every
ledger row's `liveErrorPct`, the plate sigma and confidence floor, the set-mean window fix (right
either way round), the hinge posture rule, the yardstick rule. The whole scale side of six rounds.

**Moved, as a RULE shared by every bar lift:** `wentUp = ySmoothed[end] < ySmoothed[start]` in
`bar-tracking.ts`; `VERTICAL_AXIS` in `capture-replay.ts` is the identity (an axis-less trace is
replayed as the phone sees it); the grinding-set synthetic emits y-down. `the-concentric-is-the-
way-up.test.ts` pins the premises (the axis is the identity, `worldVerticalSign` is +1 for shoulders
above hips, the bridge negates), the synthetic both ways, the 10-29 squat rep for rep, and forbids
the old spelling with comments stripped.

**Removed, because their evidence was the descent:** `FITTED_OVERRIDES["Bench Press"]`
(driveOnsetFraction 0.03, velocitySmoothingMs 200, maxPeakToMeanRatio 1.6),
`["Barbell Shoulder Press"]` (driveOnsetFraction 0.12), the RDL's maxPeakToMeanRatio 2.5. Kept as
data in `VELOCITY_OVERRIDES_REMOVED_2026_11_05` with the corrected costing of each, so nobody
re-proposes them from the notes that recommended them. The shared `DRIVE_ONSET_FRACTION` 0.04
(10-07, "fitted on thirteen sets", on the lowerings) is left in place THIS round: the same
methodology on the drives picks 0.0 (median duration error 0.059 at 0 against 0.168 at 0.04, 0.114
at 0.01, 0.134 at 0.02), recorded in the test and not refitted the same day the labels flipped.

**Added, the one per-lift step:** `FITTED_OVERRIDES["Back Squat"].driveOnsetFraction` 0.02.

### Every paired take on the drives (shared window unless the lift carries its own)

| take | sensor mean / peak | drives: reps, mean (err), peak (err) | lowerings the phone shipped |
|---|---|---|---|
| 10-29 Back Squat s1 | 0.80 / 1.20 | 5, 0.81 (**+1.2%**) @0.02, 1.15 (-4.2%) | 0.72 / 1.15 |
| 10-19 Back Squat s2 | 0.86 / 1.30 | 5, 0.86 (**0.0%**) @0.02, 1.18 (-9.2%) | 0.84 / 1.24, 4 reps |
| 10-01 squat s1 / s2 | 1.00 / 1.60; 0.93 / 1.56 | 5, +2.0% / +2.2% @0.02; peaks -11% | 0.94 / 0.74 |
| 10-29 RDL s1 (oblique, ROM +35%) | 0.90 / 1.54 | 8, 1.31 (+46%), 1.87 (+21%) | 0.97 / 1.07, 7 reps |
| 10-19 RDL s2 (collapse, ROM +15%) | 0.89 / 1.59 | 7, 1.16 (+30%), 2.18 (+37%) | 0.74 / 1.40 |
| 10-30 press s1 / s2 / s3 | 0.82 / 1.40; 0.74 / 1.18; 0.82 / 1.26 | 7, **+3.5 / -2.7 / +2.4%**; peaks +18 / +9 / +26% | 0.71 / 0.71 / 0.80 |
| 10-30 bench s1 / s3 | 0.68 / 0.98; 0.66 / 0.91 | 8 / 7, **+32% / +47%**; peaks +36 / +66% | 0.75 / 0.74 |
| 10-30 row s1 / s2 / s3 | 0.89 / 1.52; 0.85 / 1.49; 0.82 / 1.39 | 8 / 7 / 8, -16% / +39% / +10% | 1.10 / 1.61 / 1.19 |
| 09-29..10-06 benches (set7, set9, set10, oblique, 10-02, 10-06) | | +4 / +21 / +28 / +37 / +27 / +23% at 0.04; -5 / -36 / +14 / +26 / -1 / +13% at onset 0 | |
| 10-02 row / push press | 0.86 / 1.54; 1.05 / 1.76 | 10 (all ten found), +38%; 9, +15% | 9 reps, 0.83 |

**Squat:** lands, rep for rep, at its own 0.02; 0.0 is the next step. **Press:** lands at the
SHARED window with no number of its own; its peaks are high and 4-5 of 7 reps are capped at 2.0x
on two sets -- the cap and the smoothing were both fitted on descents and are the press's next
read, not today's fit. **Bench:** the drives read high everywhere because the drive window trims
a bench's slow start (whole upward phases 0.33-0.60s match the sensor's 0.50-0.55s; the trimmed
window does not), and the scatter at any one fraction spans 40 points. Not fitted (Rule #6).
**RDL and row:** scale and trace faults the drive now reads honestly.

### Rep counts moved both ways, and the ones that fell are one rule

The 10-29 RDL (7 -> 8), the 10-19 squat (4 -> 5), the 10-02 row (9 -> 10) and bench set 8
(7 -> 9) now count every rep logged. The 10-06 bench (10 -> 9), the 10-02 bench (10 -> 9), set 9
(8 -> 7) and bench set 3 (8 -> 7) each lose the LAST press: a grind at 1.3-1.6s against a 0.5s
median is 2.6x the median duration, and `isEdgeRackArtifact`'s 2.5x edge-duration rule -- fitted
on descents, which do not grind -- drops it. On the 10-06 take the sensor's rep 10 is real. **The
bench's open RULE**, and the right shape for it is a duration ratio that knows a last rep can be
slow; not touched today.

**The press's missing rep is the FIRST, not the eighth.** On all three sets the first upward phase
runs from the floor to overhead -- the clean, a pause at the shoulders, the press -- as ONE phase
of 2.6m with no reversal between, and the oversized-amplitude rule drops it. Rounds four and five
described "the eighth folded into the downward re-rack" off the lowerings. A pause inside a
monotonic phase is a `splitMergedPhases` question, shared, next.

### What the harness got right and the phone got wrong

An axis-less fixture (the walkouts, `bench-unrack-capture.json`) was replayed through
`VERTICAL_AXIS = { x: 0, y: -1 }`, a flip that compensated for the inverted rule -- so the harness
labelled those takes correctly and every stored take WITH an axis (everything since 09-30)
incorrectly, exactly as the phone did. "The harness reproduces the device" was true and was the
problem: the tests that pinned the reproduction (`ovr-2026-10-29-...`, `ovr-2026-10-30-...`) were
proving the harness inverted the same way. They pin the corrected replays now, beside the sensor,
and keep the per-lift separation Scott asked for as their spine.

### Next

1. Film the three lifts on 710. Read the squat at 0.02 (expect inside 2%; 0.0 if it reads high),
   the press at the shared window (expect inside 5%), and the bench's mean and whole-phase
   durations against the sensor -- the first bench evidence ever read on the drive.
2. The bench's edge-duration rule for a grinding last rep (10-06 rep 10, set 3 rep 8, 10-02).
3. The press's clean-plus-first-press merge (`splitMergedPhases` on a pause inside a phase).
4. The shared `DRIVE_ONSET_FRACTION`: on the drives the thirteen-set method says 0.0. A per-lift
   decision, after the next filming confirms the squat and press read as predicted.
5. The RDL and the row: scale and trace faults, as before.

## Round six, 2026-10-31: set 3 of all three lifts on 705, and the plate states a precision it did not earn

Scott sent the OVR screens for bench sets 2 and 3, Pendlay row sets 2 and 3 and "Push Press" sets
2 and 3, plus a fresh export (`exportedAt` 2026-10-30T23:26:50Z, 20 captures). He also settled a
question this document had been carrying open since 2026-10-07: **"The push press is the shoulder
press, they don't have another name."** There is one press identity, so round five's
`driveOnsetFraction` 0.08 was fitted on this lift rather than across two, and the 10-07 caveat
survives only as what it always really was -- a GEOMETRY caveat about a take whose
`axisForeshortening` was 1.452, which is a reason to weigh a take and never a reason to call it a
different lift.

**WHICH BUILD EACH CAPTURE RAN ON, SETTLED FROM THE DIAGNOSTICS RATHER THAN INFERRED.** The three
set-3 captures carry `calibration.scaleYardstickAbstained` (an empty array), the field round five
added, and sets 1 and 2 do not -- so **sets 3 are on 705** and nothing has to be taken on trust
about what pipeline produced them. The row's set 1 also still shows `depth: 0.2` against set 2's
`0.6`, which dates set 1 to 701 and set 2 to 703. Read that field first on any future export; it
is cheaper than the run list and it cannot drift.

### The three new pairings

| lift | set | build | ROM Forge / sensor | ROM | mean | peak |
|---|---|---|---|---|---|---|
| Bench Press | 3 | 705 | 39.4 / 37.34 (14.7in) | **+5.5%** | +12.1% (0.74/0.66) | +25.3% (1.14/0.91) |
| Pendlay Row | 3 | 705 | 70.1 / 56.90 (22.4in) | **+23.2%** | -- (Avg cut off on the screen) | +46.0% (2.03/1.39) |
| Barbell Shoulder Press | 3 | 705 | 61.8 / 59.94 (23.6in) | **+3.1%** | -2.4% (0.80/0.82) | +12.7% (1.42/1.26) |

All three are ledger rows (`2026-10-30-bench-press-set-3`, `-pendlay-row-set-3`,
`-barbell-shoulder-press-set-3`) and all three replay as filmed to within 0.01% of the scale the
phone shipped, which is what makes them records rather than reconstructions.

**ROUND FIVE'S YARDSTICK RULE IS NOT WHAT THE ROW'S SET 3 IS ABOUT.** `scaleYardstickAbstained`
and `scalesRejectedAsImplausible` are both EMPTY on it: nothing was rejected, nothing stood down,
all three witnesses voted. The row moved +52.8% -> +23.2% between builds and the cause changed
completely. Do not read the improvement as the fix working on this take; the fix was not engaged.

### THE FINDING: THE PLATE'S UNCERTAINTY IS A CONSTANT AND ITS EVIDENCE IS NOT

The plate ruler states `hypot(casting tolerance / nominal diameter, COREML_BOX_LONG_EDGE_UNCERTAINTY)`
= **0.0576**, against every body ruler's 0.2. Inverse-variance weighting makes that **12x** their
weight, so on both lifts where a plate was found the plate essentially WAS the scale. That is
arithmetic, not a reading -- recomputed from the export's own candidates:

| | bench set 3 | row set 3 |
|---|---|---|
| plate | 4.249e-3 | 4.865e-3 |
| shoulder_width | 3.637e-3 | 5.742e-3 |
| collapsed 3D pair | 3.574e-3 | 3.641e-3 |
| weighted mean of the three | 4.157e-3 | 4.840e-3 |
| **shipped** | **4.15751e-3** | **4.84026e-3** |
| plate's share | **86%** | **86%** |
| scale the sensor requires | 3.9399e-3 | 3.9285e-3 |
| plate vs that | **+7.8%** | **+23.8%** |

On the bench BOTH body rulers sit BELOW the sensor (-7.7% and -9.3%) and the plate above it, so
the +5.5% is the plate pulling a pair that would have landed. On the row the collapsed 3D pair is
**-7.3%** -- the closest witness on the take -- and holds 7% of the weight.

**AND THE TWO PLATES ARE NOT THE SAME INSTRUMENT.** Off `objectLock` and `objectDetection`:

| | bench set 3 | row set 3 |
|---|---|---|
| `framesLockHeld` | **256** of 865 tracked | **0** of 663 |
| `framesWithCoreMlImplement` | 206 | **20** |
| `avgCoreMlConfidence` | **0.93** | **0.44** |
| `freshDetections` / `breaksLowConfidence` | 3 / 1 | 59 / **59** |
| `bestCandidateConfidence` | 0.478 | 0.888 |
| box measured | 105.9px | 92.5px |
| box the sensor requires | 114.2px | 114.5px |
| box error | **7.3% too SMALL** | **19.2% too SMALL** |
| stated uncertainty | 0.0576 | **0.0576** |

Every one of the row's 59 fresh detections broke immediately on low confidence, the detector never
held a lock for a single frame, and the median box came off **20 frames at 0.44 confidence** --
which clears `MIN_CALIBRATION_SAMPLES` (5) and then asserts the detector's HELD-OUT MEDIAN noise
as though it were this take's. **That is the shoulder ruler's bug of 2026-10-09 one instrument
over**, and this repo already has the cure in the right shape: `max(floor, this take's own
measured scatter)`, floored so it can only ever LOOSEN. The per-frame box long edges are already
collected at the measurement site (`samples` in `plateScaleFromFrames`), so the scatter is a
diagnostic rather than a new sensor.

**NOTE THE DIRECTION HAS FLIPPED SINCE THE 657 RETRAIN.** The old model boxed **2-7x too LARGE**
and every take's plate was correctly refused; both of these are too SMALL, which reads as a scale
too HIGH. Any reasoning in this document from before 2026-10-09 about oversized plates describes
a model that is no longer shipping.

### `plateBoxToExpectedRatio` DID NOT CATCH IT, AND THE DENOMINATOR IS WHY

It read **0.964** on the row -- which looks like a perfect box and is not evidence. It divides by
the blend with the plate removed (the 10-09 fix for its original circularity), and on this take
that pair spans **58%** (shoulder 5.742e-3 against body_3d 3.641e-3), so a plate 24% high lands
near its midpoint and scores as corroborated. The bench's read 0.849 on a plate only 7.8% off, so
the measure is not even monotonic in the plate's real error across these two takes.

**This is the take the 10-09 note asked for and it arrived at the wrong number.** That note said:
"What to read on the next filmed set: `plateBoxToExpectedRatio`, then `plateScaleIfAdmitted`. Near
1.0 and the row is solved. At 1.2-1.5 the next work is a corroboration rule that can tell a 25%
disagreement from agreement." It arrived at 0.964 and the row is 23% out. **A corroboration
measure whose denominator is a wide disagreement cannot refuse a candidate that sits inside the
disagreement.** What is needed is the plate's own scatter, which is a property of the plate.

### THE BENCH'S MEAN WAS A BUG THIS FILE ALREADY DESCRIBED, 780 LINES ABOVE THE LINE THAT HAD IT

Scott: "We are only looking at bench set 3." So the three errors on that one take, in order.

**ROM +5.5%, mean +12.1%, peak +25.3%.** A mean error 2.5x the distance error is not scale, it is
the clock -- which is the 2026-10-06 argument word for word. And this time the clock was a pairing
the code had already been corrected for, in one of the two places it occurs.

**`romM`'s OWN COMMENT IN `bar-tracking.ts` IS HEADED "THE DISTANCE AND THE TIME MUST COME FROM THE
SAME WINDOW".** Written 10-06, it explains at length that summing the WHOLE PHASE's distance over
the DRIVE window's time credits the whole rep's travel to only the fast part's time, and it fixed
the REP's mean (`driveRomM / driveDuration`). **The SET's mean is a separate aggregation one
function down and went on summing `romM` over `driveDuration` for twenty-five days** -- the exact
pairing that comment names -- because `driveRomM` was never put on the concentric record for it to
sum, so the set-level code reached for the only distance that was there. `meanPowerWatts` beside
it had the same line. The whole fix is one field on the record and two `reduce` callbacks.

On bench set 3: sum of phase distances 332.9cm, sum of drive distances 310.3cm, sum of drive time
4.570s. **0.728 against 0.679 -- +10.4% becomes +2.9%.**

**COSTED ON EVERY TRACED SENSOR-PAIRED TAKE, AND IT IS NOT A CLEAN WIN, WHICH IS THE PART TO READ.**
Twelve takes with a sensor mean on file:

| take | sensor | as filmed | fixed |
|---|---|---|---|
| bench set 3 10-30 | 0.66 | +10.4% | **+2.9%** |
| bench set 1 10-30 | 0.68 | +8.9% | +5.5% |
| bench oblique 09-29 | 0.70 | +9.9% | +5.1% |
| bench set 7 09-29 | 0.77 | +3.2% | +2.2% |
| bench set 10 09-30 | 0.78 | +3.4% | -1.1% |
| bench set 8 09-29 | 0.76 | +74.2% | +68.2% |
| bench set 9 09-30 | 0.80 | +57.8% | +35.0% |
| Pendlay row 10-02 | 0.85 | +7.1% | -2.1% |
| push press 10-02 | 1.05 | +2.4% | -1.3% |
| bench clean 09-29 | 0.77 | -13.3% | -14.2% |
| bench dropout 09-29 | 0.84 | -29.0% | -32.2% |
| bench set 2 10-02 | 0.74 | -40.8% | -41.9% |
| squat set 1 10-01 | 1.00 | -6.5% | -9.8% |
| squat set 2 10-01 | 0.93 | -20.5% | -22.1% |

**Seven better, five worse, and the split is exactly on sign: every take that read HIGH improved
and every take that read LOW got one to three points worse.** That is what removing a one-sided
0-10% inflation does. Median |err| 13.3% -> 14.2%, worst 74.2% -> 68.2%. It ships anyway, because
it is a bug with the file's own comment naming it and because keeping a wrong formula for the sake
of a cancellation is the shape this repo refuses elsewhere ("a flag that makes a resolver stop
resolving is not a bypass for a resolver bug"). **The honest reading of the five is that the
inflation was MASKING a genuine low read on them** -- the dropout take, bench set 2 10-02 (-42% and
completely inert to the window), and both squats -- and those are now visible rather than hidden.

**AND IT VOIDED A FITTED CONSTANT'S EVIDENCE WITHOUT CHANGING ITS VALUE.** Round four fitted the
Bench Press's own `driveOnsetFraction` (0.03) against this mean. Narrowing the window used to move
only the DENOMINATOR, so a smaller fraction always dragged a too-high mean down -- which is why
0.03 "worked". With both sums from the drive window the numerator moves with it, and **0.03 is now
INERT on both 10-30 bench takes: set 1 reads +5.9% and set 3 +3.0% at 0.03 AND at the shared 0.04,
identical to the hundredth.** It is kept, because it is still the better value where the older
corpus responds to it (oblique +5.7% against +8.6%, set 7 +2.6% against +7.8%, set 10 -1.3% against
+1.3%), and `FITTED_OVERRIDE_EVIDENCE` carries the re-measured sweep instead of round four's.
**The general lesson: before fitting a window constant against a velocity, check which window that
velocity's numerator and its denominator each come from.**

**0.02 IS STILL NOT TAKEN, for round four's own reason re-measured.** Re-swept across the ten bench
takes with a sensor mean, rep counts unchanged at every fraction: 0.02 bias -6.1% / median 11.3%,
0.03 +3.1% / 14.3%, 0.04 +6.5% / 11.7%. On the five clean takes that respond at all, 0.02 is median
1.5% / bias -2.4% against 0.03's 3.0% / +3.2% -- tempting -- and the trace-poor bench goes -32.1%
-> -42.9% there. It closes the mean and widens the spread, which Rule #6 says is not the change.

**THE PEAK IS OPEN AND THE SMOOTHING IS ALREADY ITS BEST VALUE.** Swept on seven bench takes with a
sensor peak: 165ms bias +3.0% / median 10.9%, **200ms +0.2% / 9.3%**, 240ms -2.7% / 10.3%, 280ms
-9.1% / 10.8%. So 200 is the minimum on both and moving it would hurt five takes to help two.
**The remaining peak error is specific to the two 10-30 takes** -- +14.4% and +19.8% at 200, where
every 09-29/09-30 take sits at or below zero -- and those are the two takes where the retrained
detector's plate decides the scale at 86% of the blend. A +5.5% scale accounts for 5.5 of set 3's
19.8; the other 13 is unexplained and is the next thing to read on a bench.

**WHAT THE PIPELINE ALREADY GOT RIGHT ON THIS TAKE, worth saying because it is the half that
worked.** `repConsistency` flagged reps 7 and 8 (rep 7 is 66.3cm on a 37cm bench press, 1.7x the
median), and `setRangeOfMotion` DROPPED them -- `usedRepNumbers: [1,2,3,4,5,6]` -- which is why the
range of motion reads +5.5% and not +11%. The velocities do not read that flag, and excluding the
two outliers moves the set peak from 1.14 to 1.135, because rep 7 (high) and rep 8 (low) cancel.
So the outlier flag is NOT this take's lever; recorded so nobody spends a round on it.

`client/src/lib/the-set-mean-measures-one-window.test.ts` states the rule as what is FORBIDDEN and
discovers the subjects: every `setConcentric.reduce(` in `bar-tracking.ts`, bounded by matching its
own brackets, and none may sum `romM` beside a sum of `driveDuration`. One case DRIVES the real
summariser on the real bench trace and asserts the identity against both candidates, because a
scan over an aggregation can only see the names it is written with and never which way it goes.
Five mutations, each caught. The comment strip is INERT today and the file says so rather than
implying coverage -- none of the three explanations writes the reducer form the scan matches -- so
the strip is exercised on a synthetic input covering all three of its passes.

### AND BENCH SET 3'S SCALE WAS A STATISTIC, NOT A DETECTOR FAULT: A MAD IS NOT A SIGMA

With the mean fixed, bench set 3 is ROM +5.5% and peak +19.8%. The ROM turned out to be the
cheaper of the two and the fix is a conversion.

**THE PLATE THAT CAUSED IT HAD DONE NOTHING WRONG, which is what made it findable.** Read off
`calibration.referenceObject`, which has carried this since the shape blob was added and which
nothing had compared across two takes:

| | bench set 3 | row set 3 |
|---|---|---|
| `samples` | **205** | **6** |
| confidence | 0.60 - 1.00 | 0.50 - 0.89 |
| `aspectRatio` | **0.93** (a disc face-on) | **0.71** |
| median w x h, px | 98.2 x 105.9 | 65.7 x 92.0 |
| lock held | 256 of 865 frames | **0** |

The row's plate is a median over **SIX frames** -- `MIN_CALIBRATION_SAMPLES` is 5, so it cleared by
one -- at an aspect ratio that is not a disc seen face-on. The bench's is the best plate read in
the corpus. **Both state the same 0.0576.** So the signals that separate an earned read from an
unearned one are already in the export and nothing reads them; that is the row's lever and is
still open (see the first half of this round).

**AND ON THE BENCH IT MEANS THE SCALE ERROR IS NOT THE DETECTOR.** 105.9px where 114.2px would hit
the sensor is 7.3% small, which is **1.26 sigma** of what the constant states. An ordinary draw.
The take still shipped +5.5% high because at 12x a body ruler's weight the plate carried **86%** of
the blend while the two body rulers bracketing the truth from below (-7.7% and -9.3%) held 7% each.
**A well-behaved ruler's ordinary noise became the set's number.**

**THE 0.056 IS A RAW RELATIVE MAD AND IT IS READ AS A SIGMA.** `validate_box_size.py` line 128 is
`mad = statistics.median([abs(r - median) for r in ratios])`, and its own comment says MAD rather
than stdev is deliberate -- which is correct for MEASURING a detector whose tail must not set its
spread. But the consumer is `reconcileScaleEstimates`, an inverse-variance blend that weights by
1/sigma^2 and therefore needs a sigma. For a normal core **sigma = MAD / 0.6745 = 1.4826 x MAD**,
so handing over the raw MAD understated the plate's sigma by a third and **overstated its weight by
1.4826^2 = 2.2x**: 12.1 times a body ruler's where the measurement supports 5.7.

`COREML_BOX_LONG_EDGE_RELATIVE_MAD` (0.056) is the measurement now and
`COREML_BOX_LONG_EDGE_UNCERTAINTY` is `that / 0.6745` = 0.083, with the division spelled out so a
retrain only has to update the MAD. The script's footer says so too, since the next person to run
it would otherwise paste the MAD straight back over the sigma.

**COSTED ON ALL TWENTY LEDGER ROWS: THREE BETTER, NONE WORSE, SEVENTEEN UNCHANGED.** Only the rows
whose plate actually joined the cluster move.

| row | before | after |
|---|---|---|
| 2026-10-30 bench press set 1 | +3.21% | **+2.20%** |
| 2026-10-30 bench press set 3 | +5.52% | **+3.58%** |
| 2026-10-30 Pendlay row set 3 | +23.21% | +22.68% |

The other plate rows (the 10-19 and 10-29 RDL set 2s, press set 2) are untouched by construction:
their plates stepped out or were refused.

**IT WIDENS AN AGREEMENT TOLERANCE, which is the hazard this file names** ("a change that widens an
uncertainty widens a TOLERANCE somewhere", 10-09): the plate's own window goes 0.115 -> 0.168, both
far under the 0.4 ceiling, and the twenty-row replay is what says no cluster flipped.

**AND IT IS A FLOOR ON THE CORRECTION RATHER THAN AN OVERSHOOT.** MAD / 0.6745 recovers the sigma
of a GAUSSIAN core, and box-size ratios have a heavier tail than that -- `validate_box_size.py`
found 6% of val plates boxing past 1.25x -- so the true sigma is at least this. Nothing here is
fitted: no take chose the 0.6745, and `FITTED_OVERRIDES` is untouched.

**A character window broke a test while fixing this, and the break is the cheap half of why
CLAUDE.md forbids them.** `the-plate-states-the-detectors-own-noise.test.ts` found the docblock
naming the script with `src.slice(at - 2000, at)`; splitting one declaration into two put the long
docblock above the FIRST and left the window above the second finding only the short one. It is
bounded by the docblock's own `/**` now. The expensive half is a window that PASSES on prose
belonging to something else, which is the same bug facing the other way.

### THE RECORD WAS LYING ABOUT THE SMOOTHING, AND THE PIPELINE WAS NOT

Every export said `velocitySmoothingMs: 165` -- including the bench, which round four gave
`velocitySmoothingMs: 200` in `FITTED_OVERRIDES`. `bar-tracking.ts` reads it correctly off the
record (`computeSpeeds(points, ySmoothed, true, tune.velocitySmoothingMs)` for
`speedsReportedMps`), so the **pipeline was right the whole time and only the diagnostic was
wrong**: `av-bar-tracker-dialog.tsx` wrote the shared module constant into the blob.

It was the right value for exactly as long as every lift shared it, and it stopped being right on
the day the first per-lift override shipped -- **so the first export that NEEDED this field to be
true is the first one in which it was false.** A correction wired to one of two paths, invisible
because the path that IS taken looks like it worked; CLAUDE.md has recorded that shape eight times
and this is the ninth.

Why it matters more than a cosmetic field: `FITTED_OVERRIDES` exists to calibrate one lift without
moving the others, and a diagnostic that reports the SHARED value makes a per-lift fit and its
absence look identical on the row where it is read. Same argument `calibration.scaleBlend` was
built on in round four -- "without the name on the row you cannot tell whose numbers produced the
weights."

`client/src/lib/a-diagnostic-states-this-lifts-own-number.test.ts` is the ratchet and states what
is FORBIDDEN rather than listing the field that was fixed: the subjects are DISCOVERED (every
`calibrationDiagnostics.<field> =` write whose field is also a key of the per-lift record, 19
writes found), each must take its value from a `cameraTunablesFor(...)` resolution, and a
SCREAMING_CASE module constant or a bare literal is refused. Expressions are bounded by **matching
their own brackets**, never a character count and never "the next semicolon" -- the fixed value
spans four lines and contains a call. Five cases, mutation-tested five ways, each caught by the
right case; the comment strip is driven directly, because the mutation that removes it leaves
every other case green (every forbidden word sits in a docblock ABOVE the bounded span) and
CLAUDE.md's rule is to say that rather than imply coverage.

### WHAT ELSE THE THREE TAKES SAY

- **The bench's window is still long and its peak is worse.** Mean +12.1% and peak +25.3% at the
  bench's own 0.03 drive onset and 200 smoothing. Round four fitted those on four clean paired
  benches to a mean bias of +6.3% and a peak bias of +3.0%; this take is well outside both. Its
  `axisForeshortening` is **1.112** against the 1.009 the 10-07 bench read, so part of that is a
  more oblique take, and **the scale is +5.5% which does not account for it**. The 0.02 window
  round four held back is NOT the answer to a peak error -- peak is smoothing, window is mean.
- **The press reads its own window correctly on a take it was not fitted on.** Mean -2.4% at 0.08.
  Round five predicted "0.10 is the NEXT step if the next press still reads low"; -2.4% is not
  low enough to spend a step on, and this take's `axisForeshortening` of **1.188** (1.56m of its
  2.89m travel along the lens, against the row's 1.007 and the bench's 1.112) means it is not a
  take to fit to at all.
- **The press is 7 of 8 for the third take running.** `cadenceHeld` 0.822, 18 dropouts, 4.228s
  lost, largest gap 2.885s -- the worst trace of the three. Same downward re-rack fold as the RDL;
  still a shared segmenter rule, still open.
- **The row's trace is fine and its scale is not.** `cadenceHeld` 0.937, 16 dropouts, 8 of 8 reps,
  `axisForeshortening` 1.007 (the squarest of the three), `gripAcrossBodyFraction` 0.99. Nothing
  about this take excuses the +23.2%; it is the plate.
- **The bench has the cleanest trace in the corpus**: 737 samples, `cadenceHeld` 0.979, 4 dropouts,
  8 of 8 reps.
- **Bench set 2 has an OVR screen (0.69 / 0.97 / 14.9in) and NO Forge capture, for the second
  export running.** Sets 1 and 3 are both present, so it is that one take. Unexplained.

### NEXT, IN ORDER, AND NOT YET DONE

1. **The plate's own scatter, as a diagnostic first.** Rule #6: measure the scatter before fitting
   anything. Two takes is two points and the fix wants the spread the samples already carry, not a
   constant fitted to a lock fraction. Ship `plateScatterFraction` (and the lock fraction and mean
   confidence beside it) and read it on the next filmed set.
2. **Then the floor**, if the scatter tracks the error: the plate states
   `max(detector noise, its own measured scatter)`, which is the grip floor's shape exactly, and a
   RULE rather than a fitted number, so it is shared and `FITTED_OVERRIDES` stays out of it. Cost
   it on every ledger row and the replay corpus first -- the bench's plate is the one that EARNED
   its weight and must not lose it.
3. **`plateBoxToExpectedRatio` needs a companion that says how wide its own denominator was.** A
   ratio near 1.0 against a 58%-wide pair means nothing and currently looks like success.
4. The bench's peak (smoothing, not window) and the segmenter's downward re-rack fold, which the
   press and the RDL share.

## Round five, 2026-10-30: set 2 of the row and the press, and the press's first sensor numbers

Scott sent the OVR screens for bench set 2, Pendlay row set 2 and both "Push Press" sets (the
OVR's label for his standing Barbell Shoulder Press, 65x8 then 85x8), and a fresh export. The
export carried Pendlay row set 2 and both press sets; **bench set 2 is not in it** (OVR: 0.69 avg,
0.97 peak, 14.9in). The two set-2 captures ran on 703 -- the export's `rulerUncertainties` carry
the row's own depth 0.6, which only 703 has -- so round four's numbers were on the phone for them.

**THE OVR COUNTED NINE PRESSES ON SET 1 AND THE NINTH IS THE BAR GOING TO THE FLOOR.** 35.0in of
travel at 0.61 m/s with a 1.51 peak, after eight reps of 24.1-25.0in; Forge logged 65x8. The
sensor's set line (0.79 / 1.41 / 25.6in) includes it; every press number below is over the eight
real reps (mean 0.821, peak 1.401, ROM 24.51in = 62.3cm). `OVR_BARBELL_SHOULDER_PRESS_2026_10_30`
keeps the ninth as `loweringCountedBySensor` so it is not mistaken for a dropped rep.

### Pendlay row set 2: the grip yardstick convicted the two good rulers

| | Forge as filmed | OVR | error |
|---|---|---|---|
| range of motion | 78.4cm | 20.2in (51.3) | **+52.8%** |
| mean | 1.61 | 0.85 | +90% |
| peak | 2.50 | 1.48 | +69% |
| reps | 8 | 8 | |

`scaleSource: shoulder_width` at 100%, scale 0.006278. Three candidates: the 3D bone 0.003636,
the depth ruler 0.001911, the shoulder span 0.006278; the scale the sensor requires is 0.004109.
`scalesRejectedAsImplausible` names `body_3d` (implied grip 7.5in) and `depth` (4in): the grip
yardstick in `rejectImplausibleScales` threw both out and the shoulder span shipped alone, 53%
high. **The yardstick was the thing that was wrong.** `gripWidthPx` 52.7 against a
`medianSpanUnits` of 69.8 -- a grip NARROWER than the shoulders (ratio 0.755), the only such ratio
on any take in the corpus -- on a take where 280 of 579 bar points were a lone hand carried and
105 wrist frames sat under the visibility floor. The hands were at the plates for half the set and
the grip measured whatever the tracker carried. `axisForeshortening` 1.575 (oblique again). The
plate was seen and refused `too_far_from_athlete` (box 1.391 of expected; admitted it would have
read +10%).

**THE FIX IS A RULE: a yardstick that would convict a strict majority of the rulers stands down.**
One grip measurement against several independent rulers is evidence about the grip, and the
clause below it already said so for the unanimous case ("the body span is the thing that is
wrong, not all three scales at once"); a majority is the same argument with one dissenter. With
the two rulers kept and the row's record (body 0.2, depth 0.6, shoulder 0.317 -- its own spread
on the day), the blend reads **0.004226, +2.85%** of the sensor's requirement. At the SHARED depth
0.2 it would read -10.6%, which is round four's number doing its job on a take it never saw.
- A lone outlier is still rejected exactly as before (1 of 2 on the 09-29 bench, 1 of 5 on the
  10-01 squat); an exact half (2 of 4) is still rejected. Only the row's set 2 moves in the whole
  corpus. Rule #1: the rule only ever ADMITS a candidate. Rule #3: it appoints nobody.
- Recorded, not silent: `calibration.scaleYardstickAbstained` (declared in the schema, printed as
  "Yardstick stood down" on the report) lists what the yardstick would have thrown out, so an
  admitted candidate and one nobody questioned are not the same blank.
- A ratio threshold (abstain under ~0.9) was considered and rejected: a close-grip bench sits at
  0.7-0.95 legitimately, and the bench is the lift the grip yardstick was built for.
- The ledger row `2026-10-30-pendlay-row-set-2` carries `shippedUnderDefect`, so the replay
  asserts the fixed pipeline no longer reproduces the shipped scale, and
  `shoulderSpanSpreadFraction: 0.317` so the live replay states what the phone states.

**The row's velocities, corrected, are the same trace fault as set 1.** Dividing the shipped
numbers by the scale ratio (1.528): mean ~1.05 against 0.85 (+24%), peak ~1.64 against 1.48
(+10%). Set 1 read +24% / +6% at its own corrected scale. The harness's onset sweep on set 2 at
the corrected scale: 0.04 -> +17%, 0.02 -> +5%, 0.01 -> +1%, 0 -> -11%. Not fitted: one take, half
its points carried, and set 1 unswept.

### Barbell Shoulder Press, two sets, the first sensor numbers for the lift

| | set 1 (65x8, build 701) | set 2 (85x8, build 703) |
|---|---|---|
| Forge reps | 7 of 8 | 7 of 8 |
| ROM Forge / OVR | 63.0 / 62.3cm (**+1.3%**) | 56.7 / 61.7cm (-8.1%) |
| mean Forge / OVR | 0.71 / 0.821 (**-13.5%**) | 0.71 / 0.73 (-2.7%) |
| peak Forge / OVR | 1.30 / 1.401 (-7.2%) | 1.19 / 1.18 (+0.8%) |
| scale | 0.003519, height 66.7%, no plate seen | 0.003579, plate boxed 1.48x and kept out |
| trace | cadence 0.949, 15 dropouts | cadence 0.906, **28 dropouts, 206 wrist frames under the floor** |

Set 1 is the clean one and its scale lands; the error is the window. The onset sweep (mean error,
at the shared 165ms smoothing):

| onset | set 1 | set 2 | 10-02 push press (dipped, 9 of 10 reps) |
|---|---|---|---|
| 0.04 (shared) | -13.5 | -2.7 | -3.8 |
| 0.06 | -8.6 | -1.4 | +1.0 |
| **0.08** | **-3.8** | **0.0** | **+2.9** |
| 0.10 | -0.1 | +2.7 | +2.9 |
| 0.12 | +3.5 | +2.7 | +4.8 |

Rep counts identical at every value (7, 7, 9). **0.08 goes into `FITTED_OVERRIDES["Barbell
Shoulder Press"]`**: the first value where no take reads low, the three inside 4 points (bias +1.0%,
rms 2.8%); 0.10 buys set 1 by paying 2.7-2.9 on the other two and is the NEXT step if the next
press reads low. A strict press leaves the collarbone from a dead stop, and the shared 0.04 --
fitted 10-07 across five movements on the sensor's duration -- opens the window on its slowest
centimetres; the bench needed the opposite step (0.03) for the same reason the shared value fits
neither. **Smoothing stays shared**: 200ms takes the press peaks from -7.2/+0.8 to -8.6/-5.9. The
peak on set 1 (-7.2%, -5.1% at 0.08) is open and unaddressed.

**Set 2's -8.1% range is the trace**: scale within 2% of set 1's from the same spot, 28 dropouts
and a quarter of the frames with a wrist under the floor on the heavier bar. The plate (first time
seen on a press) boxed 1.482 of expected -- the third oversized plate on a non-bench since the
retrain, against 0.919 on the bench -- and `scalesAgree`'s two-ended test kept it out.

**7 of 8 on both sets, and nothing in either record reaches it.** The eighth press is in both
traces (set 1 19.0-19.8s, 68cm; set 2 26.4-27.4s, 58cm) and is folded into the 2.7m lowering to the
floor that follows. Swept: `edgeOversizedAmplitudeRatio` 1.6/2.5/4 x `loggedReps` 8/9/null -- 7
every time, and `null` on set 2 returns 2. The fold is the segmenter's treatment of a DOWNWARD
re-rack (a bench re-racks up), shared with the RDL's 7-of-8 on 10-19 and 10-29. Next round's rule.

### What moved and what did not

- `FITTED_OVERRIDES["Barbell Shoulder Press"] = { driveOnsetFraction: 0.08 }`, evidence beside it.
- `rejectImplausibleScales`: the majority rule, `abstained` in its return, recorded in the
  diagnostics and on the report.
- Ledger rows `2026-10-30-pendlay-row-set-2` (defect), `2026-10-30-barbell-shoulder-press-set-1`
  (+1.19% live) and `-set-2` (-8.13% live); ground truth constants for all three sets.
- No bench, squat, RDL or jump number moves: the press's window is read by the press trace alone
  (`ovr-2026-10-30-every-lift-reads-only-its-own-record.test.ts`), and the yardstick rule changes
  exactly one capture in the corpus.

## Round four, 2026-10-30: bench, Pendlay row and shoulder press on build 701 beside the OVR

Scott: "What's better for calibration? More reps or less reps?" -- more SETS, 5-8 reps each, same
load, same spot (scale is one number per take; a long set is a count gamble). He filmed set 1 of
each at 135x8 (press 65x8) and sent the OVR screens for the bench and the row, plus yesterday's
RDL screens again (the OVR labels an RDL "Deadlift"; 62.2 / 62.5cm, the ledger's 10-29 rows). No
press screen. His standing order for the round: "follow the notes, make sure you're taking notes
on everything, things that work, things that don't work, and I want a fix on all 3 lifts ... every
round needs a fix on all 3 lifts until we get a steady 0%."

**BENCH PRESS 135x8: ROM 36.7 against 14.0in = 35.6 (+3.2%), mean 0.75 against 0.68 (+10.3%), peak
1.15 against 0.97 (+18.6%), 8 of 8 reps, cadence 0.994.** The best bench scale on record, and the
reason is the one thing the status board said to read first: `plateBoxToExpectedRatio` **0.919**.
The retrained detector (657) locked the plate on 251 of 994 frames at 0.74-1.00 confidence, boxed
it 101.4px where the body consensus expects 110.3, `scalesAgree` admitted it from both ends, and it
took 85.8% of the blend at +4.4% of the sensor's scale. The two body rulers were the usual bench
pair -- shoulder +15.5%, the collapsed 3D witness -23.6% -- and would have blended to about -7%
on their own. Rep 8 (23.2cm) was dropped from the set range by `repConsistency`, and the sensor's
own rep 8 is odd too (ROM 16.0in, TPV 0.19s): the re-rack travel on both sides.

So the bench's error is the WINDOW, and it has been on every clean bench take stored in the repo:

| bench take | mean vs OVR at the shared 0.04 | at 0.03 | at 0.02 | at 0.01 |
|---|---|---|---|---|
| 10-30 (this one) | +10.3% | **+8.8%** | +4.4% | -4.4% |
| set 7, 09-29 | +10.4% | **+2.6%** | +2.6% | +2.6% |
| set 10, 09-30 | +6.4% | **+3.8%** | -3.8% | -3.8% |
| oblique, 09-29 | +15.7% | **+5.7%** | -2.9% | -7.1% |
| bias / mean abs, clean four | +10.7 / 10.7 | **+5.2 / 5.2** | +0.1 / 3.4 | -3.2 / 4.5 |
| set 5 "dropout", 09-29 (a carried point frozen mid-rep) | -15.6% | **-22.1%** | -31.2% | |
| set 8 (7 of 10 found), set 9 (8 of 10), 10-02 set 2 (scale -40%) | +84, +81, -40 | +67, +56, -40 | +67, +22, -40 | |

Every rep count unchanged at every fraction (the window is reported, never segmented). The shared
0.04 was fitted on 10-07 ACROSS five movements and on the sensor's concentric DURATION; on the
clean benches alone the mean's zero-bias point is 0.02. **Taken to 0.03, not 0.02**, for one
measured reason: the trace-poor set 5 -- the one bench in the corpus with a frozen carried point
mid-rep, which the ratchet `bench-dropout-keeps-its-reps.test.ts` caught the moment 0.02 went in --
pays 15 points at 0.02 and 6.5 at 0.03, because a window that opens earlier takes in more of the
plateau the frozen point leaves. 0.03 moves every clean take the right way with the tightest
spread of any column (2.6..8.8). 0.02 is the next step and is written down as such; the next bench
on the new build decides.

And the peak. `velocitySmoothingMs` was fitted on ONE bench take (165, provenance audit 10-20):

| bench take | peak vs OVR at 165 | at 200 | at 210+ |
|---|---|---|---|
| 10-30 | +18.6% | **+14.4%** | +10.3% |
| set 7 | 0.0% | **-4.5%** | -5.4% |
| set 10 | -1.8% | **0.0%** | -5.5% |
| oblique | +11.9% | **+3.0%** | 0.0% |
| bias / mean abs | +7.2 / 8.1 | **+3.2 / 5.5** | -0.1 / 5.3 |

200 is where it stops helping the takes that were already right. A bench peak-to-mean CAP was
swept too and rejected: 1.6 caps 4 of 8 reps today and 3 of 10 on the oblique take, which is the
cap measuring instead of the trace. The pair (0.03, 200) together on the four clean takes: mean
bias +6.3% (|err| 6.3%; the smoothing moves the peak index the window is anchored on, so the two
interact by about a point), peak bias +3.0% (|err| 5.2%, the lowest of the nine cells swept), same
reps, same range of motion on every take. Shipped as
`FITTED_OVERRIDES["Bench Press"]`; the row, press, squat and RDL traces replay to the shipped peaks
with it in (their records read the shared 0.04 and 165), asserted in
`ovr-2026-10-30-every-lift-reads-only-its-own-record.test.ts`.

**PENDLAY ROW 135x8: ROM 46.9 against 20.7in = 52.6 (-10.8%), mean 1.10 against 0.89 (+23.6%),
peak 1.60 against 1.51 (+6%), 8 of 8 reps, cadence 0.948.** No plate: 32 CoreML frames at 0.33
confidence, every one of 76 fresh detections broken on low confidence, lock never held -- the
plates on a row sit at the floor between the feet, and from an oblique camera they are edge-on.
The scale came from the body rulers alone and the depth ruler read **0.00126 against a required
0.00347, -64%**, the worst depth read in the ledger; the in-plane bone read -15% and the collapse
averaged them equally into one witness at -44%, which the shoulder span (+23%, grip/shoulder 1.80
inside the 1.85 ceiling, spread 0.121) was then averaged with. The RDL's round-two move was built
for exactly this -- a hinge filmed oblique puts the wrist's depth wherever the lens says -- and
the row is a hinge (`bent_over`). The row's own `depthRulerUncertainty` 0.6, replayed through the
real blend on every row take with a sensor beside it:

| row take | required | at 0.2 (shipped) | at 0.4 | at 0.5 | **at 0.6** |
|---|---|---|---|---|---|
| 10-30 | 0.003474 | -10.8% | -2.6% | -0.7% | **+0.6%** |
| 10-09 set 1 | 0.004037 | -7.3% | -3.9% | -3.1% | **-2.7%** |
| 10-09 set 2 | 0.003516 | -1.1% | -2.1% | -2.2% | **-2.4%** |
| 10-09 set 3 | 0.00439 | -17.5% | -15.8% | -15.4% | **-15.2%** |

Median |error| 9.0% -> 2.6%; set 2 pays 1.3 points and is written here rather than averaged
away; set 3 is the take whose body rulers bracket the truth 21% either side and no uncertainty
fixes. An uncertainty and not a bias: the row's depth reads LOW (-64, -22, -27, +0.4%) where the
RDL's reads HIGH (+8..+44%), which is why neither record states a correction and both state a
width. The RDL's own 0.6 is untouched by this (each lift reads its own record; the ledger's five
RDL rows and six squat rows are identical to the hundredth).

**With the scale right the row's velocities get worse, and that is recorded, not hidden.** Mean
would read ~1.24 against 0.89 and peak ~1.80 against 1.51, because the error was never scale:
Forge's segmented PHASE runs 0.45-0.63s per rep where the sensor's concentric (its ROM over its
mean) runs 0.55-0.66s, and no window can be longer than its phase. The phase starts late because
the bottom of a Pendlay rep is a hand at the plates -- 172 of 586 frames under the wrist
visibility floor, 196 bar points a lone hand carried, 77 dropped off-axis. A trace fault, the
same shape as the RDL's "7 of 8 reps". The row's smoothing at 200 would take the peak from +6% to
-2.6% at the shipped scale; one take plus the 10-02 fixture (which the harness segments as 9 reps
of an 8-rep set) is not enough to ship it.

**BARBELL SHOULDER PRESS 65x8: 7 of 8 reps, ROM 63cm, mean 0.71, peak 1.30, no sensor screen.**
Nothing fitted and nothing to fit it against. What the trace says on its own: the eighth press is
there, a 68cm rise at 19.0-19.8s after the last kept rep ends at 18.6s, and the summariser folded
it into the 2.7m lowering to the floor that follows (the bar sits at the shoulders 18.6-21.5s,
then goes down 205cm). A press re-racks DOWNWARD, so the last rep's eccentric runs on into the
re-rack and the pair reads as an oversized edge; a bench re-racks UP and its edge rules never
meet this. The RDL loses one rep per take the same way. That is a segmenter rule, shared, and the
next thing to build once the press has a sensor row to be checked against. Filmed `facing_camera`
this time (10-06's -1.8% press was side-on), height ruler 66.7% of the blend, `axisForeshortening`
1.159 against 1.001 on the bench -- so expect the press's scale to read differently from 10-06
even before the window is looked at.

**Round four's ledger rows:** `2026-10-30-bench-press` (+3.2% as filmed, live +3.21%) and
`2026-10-30-pendlay-row` (-10.8% as filmed, live +0.57% at the row's record). The press gets its
row when its sensor screen arrives. `tracker-ground-truth.ts` carries both sensors' per-rep tables
(`OVR_BENCH_2026_10_30`, `OVR_PENDLAY_ROW_2026_10_30`).

## Round three, 2026-10-30: the box ruler measures the landing, the drive happened at the floor

Scott, reading round two's "the next two box sets decide which the sensor tracks": **"Can we make
the sensor track what we want it to track? Why are we leaving it up to the sensor?"** He is right
that the sensor decides nothing. The OVR on the hip measures the hip's velocity; that is the
ground truth and the only thing it can be. What was undecided was on Forge's side -- one hip
trace, two scales to multiply it by -- and round two handed the choice to the next filming day
instead of making it. The 697 export already held the answer.

**The height ruler read the same scale on all four takes filmed from one spot.** Nose-to-ankle on
the standing frames, metres per trace unit:

| take | height ruler | what the take's truth requires |
|---|---|---|
| Back Squat set 1 | 0.003164 | 0.003520 (the OVR's ROM), ruler **-10%** |
| Back Squat set 2 | 0.003437 | 0.003674, ruler **-6.5%** |
| Box Jump set 1 | 0.003092 | 0.002687 if the box-rise ratio (1.222) were a floor scale error |
| Box Jump set 2 | 0.003268 | 0.002890 if the box-rise ratio (1.201) were |

Same athlete, same camera distance (the ruler says so: a 20% closer camera reads a 20% bigger
span), same hour. On the squats the ruler sits 6-10% UNDER the truth; the box-rise ratio asked it
to sit 13-15% OVER the truth on the jumps. One ruler cannot be biased 20 points apart on four
takes from one spot, so the 1.20-1.22 is not a scale error of the floor. It is the LANDING: the
ankle's rise is measured onto a box that is nearer the lens than the takeoff (the squats from the
same spot read `facing_camera` / `oblique`, and a box jump travels toward a camera that is in
front), so the box top reads 20% further up the frame than 61cm of floor-scale would. The
detector's own box top says the same thing in a cruder way (`boxTopFromDetectorM` 1.29 / 1.41
against 0.61 typed).

**So the correction belongs to the numbers measured at the landing** -- net rise, peak height, box
clearance and the flight-rebuilt height -- **and not to the hip's drive**, which was measured on
the standing frames before the feet left the floor, at the scale the body rulers read there.
`applyBoxRiseCorrection` no longer divides the countermovement. `applyGravityCorrection` still
does, because the gravity ruler compares flight time with displacement at ONE spot, so its ratio
is a floor scale error and the drive is at that scale.

What that does to the 697 takes, hip against the OVR on the hip, reps 2-6:

| | divided by the landing ratio (697 shipped) | at the floor scale (round three) | sensor |
|---|---|---|---|
| set 2 peak | 2.23 (-15%) | **2.68 (+2%)** | 2.62 |
| set 1 peak | 1.90 (-29%) | **2.32 (-13%)** | 2.66 |
| set 2 mean | 1.32 (-4%) | 1.58 (+15%) | 1.37 |
| set 1 mean | 1.23 (-13%) | 1.50 (+7%) | 1.41 |

The peak is the sensor's headline and it lands on set 2. Set 1's -13% is a trace question (reps
at 1.96-2.36 with rises of 21.8-35.1cm that vary twice as much as set 2's), not a scale one. The
MEAN goes the other way, +7% / +15%, and that is the window: Forge's concentric runs 0.18-0.28s
where the sensor's time-to-peak is 0.18-0.20s, and a mean over a window that starts early on a
rise it reads correctly can only come out high. That is the next jump lever, in the jump's own
record, once a third box set confirms the peak holds at the floor scale.

**A RULE, not a number** -- which spot a ruler measured -- so `FITTED_OVERRIDES` is untouched and
nothing on the squat or the RDL can move: the change is inside `jump-tracking.ts`, which no bar
lift reads, and the fixture replay and the ledger replay are bit-identical.
`jump-countermovement.test.ts` drives both rulers on the same reps (the box ruler scales the net
rise and leaves the drive; the gravity ruler scales both) and then reads the source with comments
stripped, because the docblock on the function now quotes the very line the scan forbids. Putting
the division back reds both cases.

`uncorrectedConcentricMeanVelocityMps` / `...PeakVelocityMps` stay in the schema and are written
by the gravity branch only; on a box set they are absent now and the countermovement's own
numbers ARE the floor-scale read.

## Round two, 2026-10-29: build 697 beside the OVR, one small step per lift

Scott filmed all three lifts on 697 an hour after the morning's takes, with the standing order
"small adjustments on everything ... until we get to 0% ... steady and confident". Set 1 on the
OVR is the morning's take; set 2 is 697's.

**BACK SQUAT 135x5, set 2: ROM 74.7 against 75.7 (-1.3%), mean 0.89 against 0.84 (+6.0%), peak
1.29 against 1.27 (+1.6%).** The best squat on record, and the fourth take running with one
signature against the scale the sensor requires: height ruler -6.5% at 76.1% of the weight,
body_3d +9.6%, shoulder_width +14.7% (grip floor 0.398), depth +21.1% (10-29 set 1: -10.1 /
+13.4 / +14.7 / +38.1; 10-19 x2 the same shape). The mean's +6% is a window, not a scale: rep 1's
drive opened at the walk-out again (phase 3.40s, drive 1.07s, 0.66 against the sensor's 0.86)
and reps 2-5 ran 0.80s at 0.91-0.95 against a sensor that slows from 0.88 to 0.78. Recorded;
the first-rep rule waits for a third take showing it.
The small step: `FITTED_OVERRIDES["Back Squat"].heightRulerUncertainty` 0.1 -> 0.11. On the
ledger's six squat rows the live replay moves +1.0 to +1.8 points each (10-04 -5.97 -> -4.81,
10-05 -3.58 -> -1.74, 10-19 s1 -3.09 -> -2.04, 10-19 s2 1.07 -> 2.07, 10-29 s1 -0.11 -> 1.20,
10-29 s2 pinned at 1.60) and no other lift's row moves. As filmed with the step, today's two
squats would read about -0.9% and -0.3%.

**ROMANIAN DEADLIFT 135x8, set 2, square-on as asked: ROM 41.1 against 62.5 (-34.2%), mean 0.45
against 0.85, peak 0.81 against 1.43.** One cause, read off `calibration.scaleBlend`: the barbell
plate was boxed at 175.8px where the body consensus expects 108 (`plateBoxToExpectedRatio`
1.627), no gate fired (`rejectedReasons: []`, grip/shoulder 1.706 inside the plausibility
window), it stated 0.058, and it carried **85.8%** of the blend at 0.00256 against body_3d
0.00392 (the collapsed pair, with depth at its new 0.6) and shoulder_width 0.00441. This is
exactly the tail the 10-09 note left open ("at 1.2-1.5 the next work is a corroboration rule
that can tell a 25% disagreement from agreement -- written against a measured take"); the
measured take arrived at 1.63x.
Why the lone-plate rule slept: the agreement test is asked from the anchor's end. Anchored on
body_3d the plate is 0.653 of it, |0.653 - 1| = 0.347 <= 0.4, admitted; anchored on the plate the
body rulers are 1.53-1.72x away, refused. The cluster anchored on body_3d held all three, so the
plate was never alone. `scalesAgree` now asks a PLATE from both ends: a ruler claiming a known
size to 6% that cannot vouch for its anchor is a box of the wrong size (Rule #5), not a witness.
With the plate refused the two body rulers blend to 0.00416, **-1.9%** of the sensor. So the
square-on hinge's body rulers are within 2% -- where the oblique morning take had every ruler
16-44% high -- and the record shipped at 697 did what it was built to do once the plate was out
of the way.
**Making the test symmetric for every ruler was replayed first and rejected**: it takes the
10-05 Back Squat from -3.58% to +24.43% (its height ruler at 0.7 of the body rulers was the good
one, admitted from their end). The ledger row for this take carries `shippedUnderDefect` and the
replay asserts the fixed pipeline no longer reproduces the shipped scale.
**What is still wrong with the scale right:** mean would read 0.68 against 0.85 (-20%), peak 1.23
against 1.43 (-14%). Concentric 0.83-0.93s per rep where the sensor's 0.625m at 0.85m/s is about
0.74s -- a window a quarter long on a hinge, no rep floored or capped, 0-7 frames under the
wrist floor per rep (the morning's trace fault did not recur square-on). 7 of 8 reps found on
both sets. The next RDL step is the drive window in the RDL's own record, after the next
square-on take confirms the scale lands.

**BOX JUMP x6 onto 24in, set 2 (rep 1 a set-up rep on the OVR, skipped).** `boxRise` applied
1.201 (net rises 74.8/74.6/73.2/72.1/72.6 onto 61cm, 5 reps used), set 1 1.222. Hip
countermovement against the OVR's hip, reps 2-6:

| | corrected (shipped) | uncorrected | sensor |
|---|---|---|---|
| set 2 peak | 2.03 2.24 2.30 2.20 2.40 (2.23, -15%) | x1.201 = 2.68 (+2%) | 2.49 2.89 2.61 2.64 2.45 (2.62) |
| set 1 peak | 2.28 1.86 1.93 1.60 1.82 (1.90, -29%) | x1.222 = 2.32 (-13%) | 2.62 2.75 2.60 2.68 2.64 (2.66) |
| set 2 mean | 1.22 1.53 1.11 1.38 1.38 (1.32, -4%) | 1.58 (+15%) | 1.37 |
| set 1 mean | 1.33 1.31 1.32 0.97 1.22 (1.23, -13%) | 1.50 (+7%) | 1.41 |

The raw hip peak shipped on 697 answered its question: raw and smoothed are within 0.08 m/s on
every rep (2.00/2.19/2.21/2.14/2.48 against 2.03/2.24/2.30/2.20/2.40), so smoothing lag is not
where the -15% comes from. What the two sets disagree about is whether the ankle's box ruler
should divide the hip's velocities at all -- set 2 says no (the uncorrected peak is +2%), set 1
says partly. Two takes that disagree by 17% on the same number are Rule #6's case exactly, so
**no jump number moved**; `uncorrectedConcentricMeanVelocityMps` and
`uncorrectedConcentricPeakVelocityMps` ride beside the corrected ones in every box-set export
now, and the next two box sets decide. The ankle's rise onto the box is consistent at 1.20-1.22x
on both sets, which is the one steady thing about the jump.

Also fixed on the way: the box jump's `jumpBreakdown` carries the raw hip peak for the first
time (697), and the admin export now has four traced captures from 697 to replay.
`a-plate-agrees-from-both-ends` is covered by the ledger's defect row rather than a new file: the
RDL set 2 row reds if the as-filmed replay ever reproduces the plate-admitted scale again.

## Second pass, 2026-10-29: the RDL gets its own numbers, and the harness learns to see them

Scott, after the first pass shipped nothing to the phone: "Change something and push to Apple ...
if I don't have changes why would I re-record? We will just get bad numbers again with no fix."
And twice more: "everything should be separate ... any changes you're making to squat should
not effect rdl should not effect the jump and vice versa."

Both are right, and the second is what made the first answerable. The ledger (six new rows this
morning) replays every sensor-paired take through the live pipeline, so a change can be costed on
every squat and every RDL BEFORE it ships rather than on the next filming day. Three candidates
were replayed; two were rejected by the replay and one shipped.

### Rejected by the replay, so nobody tries them again

- **A shared refit of `DEPTH_RULER_BIAS`.** Swept 0.9 -> 1.3 on all ten ledger rows: every value
  that helps the RDL hurts every squat (squat median 3.6% -> 5.5% at 1.10), the worst case never
  drops below 20%, and at 1.25 the 10-19 RDL set 2 flips from +4.5% to -36.3% because the plate
  takes the cluster. Removing depth from the vote entirely: squats 3.6% -> 5.9%. A shared
  constant cannot fix a hinge-only error, which is the registry's whole argument.
- **Reading a floored peak off the unfiltered window.** Today's RDL floored 5 of 7 peaks and the
  window diagnostics said why: the confidence filter removed 17 of 18, 19 of 24, 23 of 46
  samples, so the surviving pool was the slow frames. The obvious rule -- when the filter has
  emptied half the window and the filtered peak sits below the mean, read the 95th percentile of
  the whole window instead -- replayed to 2.56, 1.95, 2.0 and 1.9 m/s on reps the sensor read at
  1.57-1.64. The low-confidence frames are noise, not the peak the filter hid. Reverted. The
  floor stays, and the peak on that take is honestly unmeasurable from its trace.

### Shipped: the Romanian Deadlift's own record, and the collapse weighing its pair

**`FITTED_OVERRIDES["Romanian Deadlift"] = { depthRulerUncertainty: 0.6, maxPeakToMeanRatio: 2.5 }`**,
the registry's first entry, with `FITTED_OVERRIDE_EVIDENCE` beside it and the copy test rewritten
from "the list is empty" to "every entry names its date, its sensor and its takes".

- **The depth ruler is a 0.6 instrument on a hinge, stated as such.** Against the sensor it read
  +10, +8, +35, +27, +44% on the five RDL takes in the ledger while the in-plane bone read -9,
  -17, -1, -1, +16 -- and the two were averaged EQUALLY into one witness (build 578's collapse was
  an unweighted geometric mean), so half the depth ruler's error rode into every hinge. The
  collapse is inverse-variance weighted in log space now, which is the old geometric mean to the
  last digit whenever both halves state the same uncertainty (every lift but this one), and the
  collapsed witness states the TIGHTER half's uncertainty -- the first draft kept the wider, and
  that handed the vote to the shoulder ruler instead (RDL rows moved by a point). This is a
  judgement about an uncertainty, not a fit of a bias: nothing is corrected, the depth ruler is
  believed a ninth as much as the bone on this lift.
- **The peak-to-mean cap is 2.5 on this lift.** The 2.0 was fitted on 60 bench reps (sensor ratio
  1.35-1.5). The OVR's own ratio on this athlete's RDL is 1.57-1.78 on all 16 reps across 10-19
  and 10-29, and Forge's mean reads LOW on a hinge (0.74 against 0.89), so a correctly-read peak
  reaches 2.1-2.2x the mean and the cap was cutting it: 10-19 set 2 wrote 1.575 and 1.624 down as
  1.53 and 1.49. At 2.5 the un-rack the cap exists for (3.5x on the 10-06 bench) is still caught.

**What it does on every paired take, replayed:**

| ledger row | as filmed | before today | shipped 10-29 |
|---|---|---|---|
| 10-04 RDL | -7.9% | +3.6% | **-0.2%** |
| 10-05 RDL | -7.0% | -1.9% | -6.6% |
| 10-19 RDL set 1 | +16.4% | +16.4% | **+9.7%** |
| 10-19 RDL set 2 | +12.0% | +12.0% | **+6.7%** |
| 10-29 RDL | +30.5% | +30.5% | **+25.2%** |
| every Back Squat row | | | **identical to the hundredth of a point** |

RDL median error 12.0% -> 6.7%. The 10-05 take is the cost (4.7 points worse; it was filmed with
no height on file and is the one where depth read only +8%) and it is in the ledger's own comment
rather than averaged away. Today's +25% is still a trace problem as much as a scale problem
(see the first pass), which the next square-on RDL separates.

On the peak: 10-19 RDL set 2 replays at 1.43 against the sensor's 1.59 (was 1.40); today's RDL
is unchanged at 1.06 because a floored rep is floored whatever the cap says.

**And the harness had never seen a per-lift number.** `capture-replay.ts` passed no record to
`summarizeTrackedSet`, so every replay ran on the shared defaults; the first override replayed as
if it did not exist, which is how the fidelity gap was found. It resolves `cameraTunablesFor` for
the capture's exercise now, exactly as the dialog does, and the ledger's live replay reads each
row's uncertainties off the same record instead of the module constants (asserting the registry's
defaults still equal those constants, so a drift there is loud).

**Separation, proved rather than promised** (`ovr-2026-10-29-every-lift-reads-only-its-own-record.test.ts`,
over the four traced captures of the export): the harness reproduces the shipped reps, range of
motion and mean on all four; the two squat traces replay to their shipped peaks with no rep capped
or floored; the RDL traces read their own cap. And `the-collapse-weighs-the-pair.test.ts` pins the
equal-uncertainty case to the old geometric mean to eight decimals.

### The squat and the jump, asked for directly and not changed

Scott: "Make sure you fix the squat and the jump as well. How can we get those closer."

**The squat is at -1.9% on range of motion and nothing here touched it.** What is off today is the
mean, -10% (0.72 against 0.80), where 10-19 set 2 read 0.0% on the same code. Per rep the sensor's
means are 0.87 0.83 0.82 0.77 0.74 and Forge's 0.57 0.80 0.79 0.76 0.65: reps 2-4 are inside 4%,
rep 1 is 35% low and rep 5 12% low. Rep 1's drive window is 1.23s inside a 5.0s phase that opens
at the walk-out (`open` 0.032), so the window started before the descent did. That is a
segmentation rule about a FIRST rep that follows a walk-out, it has one take of evidence, and it
is recorded here for the next squat rather than written today.

**The jump's box height is right; its velocities are the open item, and the export could not say
why.** `jumpHeightCm` on a box set is the net rise onto the box corrected by the box ruler, so it
reads the box (61.5-69.2 on 61cm). The two velocities bracket the sensor's 2.66 m/s by +30% and
-30% (first pass). The hip's own peak is the right quantity and reads low; the one thing that
could tell smoothing lag from a bad hip trace is the same read off the UNSMOOTHED hip, so the
countermovement now carries `concentricPeakVelocityRawMps` beside the smoothed one (declared in
the schema, read by nothing). The hip trace itself is not in the export, so the jump cannot be
replayed here the way a bar take can; that is the gap the next jump fills.

### Next

1. Film the RDL square-on. The record shipped today is tested by that take: the scale should land
   near +7-10% if the extra +15% today was the angle, and the trace should stop losing a quarter
   of its wrist frames.
2. Read `concentricPeakVelocityRawMps` against the smoothed read on the next box jump.
3. The squat's first-rep window after a walk-out, once a second take shows it.
