# Validity and reliability of phone-camera velocity, range of motion and bar path measurement, and of the reference devices used to judge it (as of December 2026)

Notes on reading this file: "independent" means a peer-reviewed study not run by the vendor. "Vendor" means a claim on a manufacturer's own site. MV = mean (concentric) velocity, MPV = mean propulsive velocity, PV = peak velocity, LPT = linear position transducer (tether), LoA = Bland-Altman 95% limits of agreement, SEE = standard error of the estimate, CCC = Lin's concordance correlation. Several search summaries were not confirmed against full text; these are marked "(snippet only)".

## 1. Peer-reviewed validity of smartphone / camera VBT apps against 3D motion capture or LPTs

### Takeaway
Under lab conditions (tripod, side-on, good light, 450 mm plates), the best app tested (Qwik VBT, manual plate tagging, 1080p60) matched a tether device against Vicon for mean velocity (RMSE 0.01-0.04 m/s), while fully automatic apps (Metric VBT early versions, MyLift) were clearly worse (RMSE 0.04-0.14 m/s; Metric v0.6.0 bias +0.06 to +0.13 m/s with LoA about ±0.13-0.16 m/s) and missed or invented reps. Evidence is almost all squat and bench press mean velocity; deadlift is the weakest lift, and there is very little independent data on peak velocity, overhead press or rows.

### Cited Findings
**Renner, Mitter & Baca 2024 (PLOS ONE), independent, criterion Vicon 12 cameras at 200 Hz**
- 20 competitive powerlifters, squat / bench / deadlift, one rep at each of 45-90% of competition best, 589 reps, mean velocity 0.44 ± 0.17 m/s (range 0.11-1.04). Three iPhone SE (2022) on a 1 m stand, 3 m lateral to the bar end, bar centre mid-screen. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- RMSE vs Vicon for mean concentric velocity: RepOne LPT and Qwik VBT 0.01-0.04 m/s (standardised mean bias 0 to 0.21); Metric VBT (v2.3.1) and MyLift 0.04-0.14 m/s (standardised mean bias -0.28 to 0.14). Metric in the bench press was the one automatic-app result comparable to the LPT (RMSE 0.04 m/s). — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Squat R² vs Vicon: RepOne 0.9983, Qwik VBT 0.9959. Qwik slope was equivalent to RepOne in all lifts except a marginal result in the deadlift. Metric slopes were lower than RepOne in all lifts (proportional bias); MyLift had fixed bias in squat and proportional bias in deadlift. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Missed reps out of 589: RepOne 0, Qwik VBT 0, Metric VBT 52 (7 squat, 12 bench, 33 deadlift) plus 16 ghost reps (2 squat, 14 bench), MyLift 175 (168 of them bench; it registered only about 16% of bench reps). — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Qwik VBT worked from a 1920x1080, 60 fps native-camera video with plates tagged manually and the clip trimmed to about 5 s before and 1 s after the rep; i.e. it is semi-manual, which is part of why it missed nothing. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Authors' stated limits: lab conditions only (stable stand, good light, no obstructions); results apply only to the versions tested; real-world filming may be worse. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)

**Trowell et al. 2024 (PeerJ), independent (with a declared student-placement link to the developer), Metric VBT v0.6.0 vs Vicon 8 cameras at 200 Hz**
- 24 adults, back squat (25-100% 1RM, 455 reps) and bench press (50-100% 1RM, 330 reps); devices at -20°, -10°, 0°, +10°, +20° from perpendicular, 1.50 m from the rack, lens height 1.30 m, 720p at 60 fps. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Mean velocity bias (app minus Vicon) and LoA: squat +0.09 to +0.13 m/s, LoA roughly -0.05 to +0.28 m/s; bench +0.06 to +0.09 m/s, LoA roughly -0.08 to +0.26 m/s. CCC 0.826-0.890 squat, 0.881-0.931 bench. The app overestimated at every position and bias grew with velocity (worst at light loads). — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Range of motion bias and LoA: squat -0.84 to +0.28 cm with LoA from about ±4.1 cm (at 0°) to about ±6.6 cm (at -20°); bench -0.74 to -1.44 cm with LoA about ±4.5-5 cm. CCC 0.941-0.975 squat, 0.901-0.926 bench. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Rep detection: squat precision 1.000, recall 0.996-1.000; bench precision 0.940-0.973 (9-19 false positives per position, mostly the un-rack), recall 0.979-0.989 (misses concentrated at 90-100% loads). — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Authors' conclusion: LoA exceed the 0.07-0.10 m/s that corresponds to about 5% of 1RM, so that version is not suitable for guiding VBT; fine for counting reps. Note the paper's abstract prints the bench velocity LoA as "-5.80 to 3.55 m/s", which repeats the ROM figures and is an error in the paper. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)

**Thompson et al. 2020 (Sports), independent, criterion 3D motion capture, back squat and power clean**
- MyLift (iPhone 7, 240 Hz, 720p, tripod directly behind the lifter; manual frame selection app) for back squat mean velocity: R² 0.99, slope 1.017 (0.992-1.042), intercept -0.003 m/s, no fixed or proportional bias; reliability typical error 0.05 m/s, CV 9.7%. It gives no peak velocity. — [Thompson et al. 2020, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7404723/)
- Same study, for scale: GymAware back squat MV R² 0.99, LoA -0.03 to 0.03 m/s; Beast Sensor and Bar Sensei LoA spanned -0.36 to 0.46 m/s. — [Thompson et al. 2020, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7404723/)

**Other published camera systems**
- Pueo et al. 2021 (Sensors): automatic video system on a Smith machine back squat, 1080p at 240 fps, coloured tape marker on the bar, scale from four taped reference points via two homographies. Against a Chronojump LPT (160 reps, 75-95% 1RM): mean velocity r 0.997, ICC 0.988 (CI 0.542-0.997), bias -0.016 m/s, LoA ±0.018 m/s, SEE 0.01 m/s; range bias -0.35 cm, LoA ±0.47 cm. Marker-based, fixed machine, LPT criterion (not motion capture); peak and propulsive velocity were not validated. — [Pueo et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7866505/)
- Nagao & Yamashita 2022 (PLOS ONE): marker-less auto-tracking (KLT) of the bar's right end from one side camera, scale from the 0.45 m plate diameter, vs Vicon at 600 Hz in the snatch (8 lifters, 60-90% 1RM): ICC 0.971-0.999, bias -0.001 to 0.001 m for displacement and -0.034 to -0.005 m/s for peak velocity components (snippet only). — [Nagao & Yamashita 2022, PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8797250/)
- A computer-vision smartphone app for snatch bar trajectory (J Sports Sci 2020) was judged valid and reliable for trajectory but systematically overestimated velocity with a predictable bias (snippet only). — [PubMed 32079484](https://pubmed.ncbi.nlm.nih.gov/32079484/?dopt=Abstract)
- A Sacred Heart University / IUSCA study of a computer-vision app (bench, squat, deadlift vs 3D motion capture) reported average velocity ICC 0.79-0.94 (snippet only; Metric's site attributes ICC 0.79-0.98 over 800+ reps to Taber et al. 2023 on Metric v0.5.4). — [IUSCA journal](https://journal.iusca.org/index.php/Journal/article/view/263); [Metric validation page](https://metric.coach/validation)
- Balsalobre-Fernández et al. 2023 (JSCR): My Jump Lab's real-time AI barbell tracking in the bench press at 50% and 75% 1RM, 27 students, vs an LPT; authors concluded it was valid and reliable. Exact bias / r not retrieved. — [PubMed 38015739](https://www.pubmed.gov/38015739/)
- iLOAD does not use the camera at all: velocity is set distance x reps divided by a manually timed set. Against a 1000 Hz linear encoder in the half squat: r 0.903-0.950, iLOAD slightly lower (e.g. 0.32 vs 0.35 m/s); the authors (two employed by the vendor) say its data should not be used interchangeably with an encoder. — [iLOAD validity study, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC6689219/)
- Kinovea: a 2016 bench press study found high concurrent validity against an LPT, while a later bench press study found peak velocity from Kinovea had poor concurrent validity vs Speedograph (CCC 0.83) and Vmaxpro (CCC 0.81) with proportional and constant bias; another study recommended against Kinovea for barbell velocity, duration and ROM and noted 2D video slightly overestimates displacement from perspective error and frame interpolation (snippets only). — [Kinovea validation, JSCR 2016](https://journals.lww.com/nsca-jscr/fulltext/2016/10000/validation_of_a_video_analysis_software_package.32.aspx); [VmaxPro / Kinovea / Speedograph study](https://www.researchgate.net/publication/370100819_Concurrent_validity_of_VmaxPro_Kinovea_and_Speedograph_for_the_assessment_of_peak_barbell_velocity_during_the_bench_press_A_comparison_of_technological_approaches_and_historical_evolutions); [Kinovea vs Open Barbell](https://www.researchgate.net/publication/358516277_Agreement_Between_Kinovea_Video_Analysis_and_the_Open_Barbell_System_for_Resistance_Training_Movement_Outcomes)

**Systematic review, 2025 (PLOS ONE, studies to February 2024)**
- Of 75 studies, only 5 of 66 validity studies and 16 of 56 reliability studies passed its multi-layer criteria; only 24 of 66 validity studies used a gold-standard criterion. No smartphone app passed validity (Kinovea, the Pueo video system, PowerLift / My Lift, iLOAD, My Jump Lab all listed, none passed); two video systems passed reliability only. Devices that passed: GymAware (displacement, free-weight squat 70-90%), Perch camera system (MV and PV, squat and bench 20-100%), FLEX (MV, squat and bench 20-90%), Vmaxpro (MV and displacement, squat 75-95%). — [2025 systematic review, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12416690/)

**Vendor-hosted results for newer Metric versions (treat as marketing)**
- Metric v4.5 vs Vitruve LPT, bench press 45/60/75% 1RM, 150 reps (Univ. of Zagreb thesis): MV r 0.93, PV r 0.91, ICC 0.89-0.97, all reps detected. Li, Tang & Feng 2024 vs GymAware, bench at 50% 1RM, 75 reps: r 0.937, ICC 0.935, SEE 0.017 m/s. Grossi et al. 2026 vs Vitruve, Smith bench: PV r 0.91, ICC 0.888. — [Metric validation page](https://metric.coach/validation)
- Metric in-house, June 2026 (iOS v6.9 / Android v1.2) vs GymAware, 95 reps across bench, deadlift, squat, cleans: CCC 0.982 MV, 0.975 PV; signed error +0.044 m/s MV (app faster) and -0.088 m/s PV (app lower). User-contributed vs RepOne, 69 reps: MV r 0.926, PV r 0.968, with one squat set a false detection and deadlift MV reading higher than RepOne at heavy loads "because Metric measures from the plates, not the bar centre". — [Metric validation page](https://metric.coach/validation); [Metric vs RepOne write-up](https://metric.coach/articles/metric-vs-repone-joe-real-world-validation-2026)

### Inferences
- A realistic lab-condition target for a fully automatic single-phone system is MV error of roughly 0.04-0.10 m/s RMSE (about 5-20% at typical 0.3-0.8 m/s), not the 0.01-0.04 m/s of tethers; getting to tether-level has only been shown with manual plate tagging or fixed reference markers.
- Automatic apps tend to overestimate mean velocity and the error grows with speed, which points at window / rep-boundary and smoothing choices more than at scale (ROM bias in the same study was under 1.5 cm).
- ROM random error of about ±4-6 cm at 1.5 m distance, even perpendicular, is the published benchmark for plate-tracking ROM.
- Deadlift is consistently the hardest lift for plate-tracking apps (most missed reps; bar bend makes plate travel differ from bar-centre travel).

### Gaps
- No independent peer-reviewed validation found of current (2025-2026) versions of Metric, Qwik, WL Analysis, Iron Path or Spleeft against motion capture.
- No independent data found for overhead press or rows with any camera app; nothing for WL Analysis, Iron Path or Spleeft specifically.
- Per-exercise LoA / SEE for Renner et al. are only in figures and were not retrieved.
- Balsalobre-Fernández 2023 numeric results not retrieved (publisher copy blocked).

## 2. Accuracy of the reference devices (LPTs, IMUs, laser), and the OVR Velocity specifically

### Takeaway
GymAware-class tethers are the practical reference (LoA about ±0.03 m/s for squat MV vs motion capture; pooled SEE 0.06 m/s MV and 0.08 m/s PV across fast and slow lifts), but even they show proportional bias, 3-10% between-unit variation and worse behaviour at maximal loads and ballistic lifts. No independent validation of the OVR Velocity was found; its own page claims an unnamed "independent study", so any comparison against it should assume error of at least the size seen for other tethers (a few hundredths of a m/s) plus unknown differences in how it defines the concentric phase.

### Cited Findings
- Weakley et al. 2021 (Sports Medicine) systematic review: most validity studies did not use a gold-standard criterion (3D high-speed motion capture), which has probably led to under- or over-reported error; GymAware was among the best supported. — [Weakley et al. 2021](https://link.springer.com/10.1007/s40279-020-01382-w)
- Thompson et al. 2020 vs 3D motion capture, back squat: GymAware MV R² 0.99, slope 0.991, intercept -0.005 m/s, LoA -0.03 to 0.03 m/s; PUSH (body) MV R² 0.97 but PV R² 0.80 with fixed bias 0.133 m/s; PUSH (bar) MV fixed bias -0.082 m/s; Bar Sensei MV R² 0.87, PV R² 0.80; Beast MV R² 0.80, PV R² 0.57. In the power clean GymAware MV R² 0.94, PV 0.96; the IMUs dropped to R² 0.48-0.74. — [Thompson et al. 2020, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7404723/)
- Same study, reliability (typical error / CV): GymAware squat MV 0.04 m/s / 9.8%, PV 0.10 m/s / 11.3%, and CV above 10% at 90-100% 1RM (PV 22% at 100%); Beast squat MV 0.14 m/s / 42.4%. — [Thompson et al. 2020, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7404723/)
- Fritschi, Seiler & Gross 2021 vs Vicon (100 Hz), 724 reps across hang power snatch, jumps, moderate and heavy squat, each device compared with the Vicon point at its own attachment location: MV r / SEE: GymAware 0.99 / 0.06 m/s (5.4%), Vmaxpro 0.99 / 0.08 (7.0%), Quantum 0.97 / 0.13, FLEX laser 0.96 / 0.12, Push 0.97 / 0.12. PV r / SEE: Quantum 1.00 / 0.07, GymAware 0.99 / 0.08, Vmaxpro 0.99 / 0.11, Push 0.98 / 0.15, FLEX 0.96 / 0.18. Proportional bias for MV in all devices; hang power snatch MV underestimated by about 0.1 m/s by GymAware and Vmaxpro and by more than 0.3 m/s by Push and Quantum. Missed reps: GymAware 1%, Push 3%, Vmaxpro 5%, FLEX 10%. — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)
- Where on the bar matters a little: bar end vs midpoint SEE 0.06 m/s MV and 0.05 m/s PV (about 4.6% and 2.7%); midpoint vs just outside the grip SEE 0.04 / 0.03 m/s. — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)
- Jukic et al. 2023 (Scientific Reports), two units of the same brand on one bar, 51 lifters, free-weight squat: between-unit CV for MV / PV: GymAware 3.4% / 3.4%, Vmaxpro 2.7% / 3.8%, PUSH2 5.1% / 5.6%. Smallest detectable change: GymAware 0.054 m/s MV and 0.100 m/s PV; Vmaxpro 0.044 and 0.11; PUSH2 0.082 and 0.146. — [Jukic et al. 2023, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10154341/)
- A five-device weightlifting study with a 12-camera reference found GymAware RS the most accurate with no fixed or proportional bias, while the other devices consistently underestimated peak velocity (snippet only). — [EBSCO record](https://www.ebsco.com/articles/sports-and-leisure/d79b4b34-ef9a-56b8-aa92-46494e12cb61/the-accuracy-of-measuring-velocity-during-weightlifting-movements-with-five-velocity-based-training-devices/)
- IMU systematic review (2021): seven of eight IMU models reviewed were judged valid and reliable for barbell velocity (a more generous standard than the 2025 review). — [IMU review, PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8038306/)
- 2025 review: T-Force, Speed4Lift (Vitruve's predecessor name in the literature), Velowin, Chronojump, Tendo did not pass its validity criteria (several passed reliability); no eligible studies for Vitruve or RepOne under those names; PUSH, Beast, Bar Sensei, Output not rated valid or reliable; OVR Velocity not mentioned. — [2025 systematic review, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12416690/)
- RepOne: in Renner 2024 it tracked Vicon closely (RMSE 0.01-0.04 m/s) but overestimated slightly in the bench press (mean difference 0.02 m/s, CI 0 to 0.04); the current model itself had not been separately validated (declared validity rests on the earlier Open Barbell System). — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- A Tendo study notes horizontal oscillation in free-weight lifts can distort tether readings, and its bar displacement was not validated against 3D analysis. — [Tendo bench press / bench pull study, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12036251)
- OVR Velocity (vendor page): the unit magnetises to a plate on the floor and a strap / "10ft rope" connects it to the bar; reports average velocity ("across the full range of motion"), peak velocity, ROM, average and peak power, time to peak velocity and an "elastic acceleration index"; measures position "hundreds of times per second"; says it was "validated for accuracy against the 'gold standard' in VBT" in an "independent study" without naming the study, the standard or any number. — [OVR Velocity product page](https://ovrperformance.com/products/ovr-velocity)

**How the concentric phase and the velocity metrics are defined**
- Mean velocity = average over the whole concentric phase; MPV = average only over the propulsive part, where bar acceleration is greater than gravitational acceleration (the lifter is still pushing); the braking part at the end of light lifts is excluded. — [study citing Sánchez-Medina 2010, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC6873133)
- In the bench press the braking phase disappears at about 76.1 ± 7.4% 1RM, so MV and MPV are the same number above roughly that load and MPV is higher than MV below it. — [Sánchez-Medina et al. 2010, Int J Sports Med](https://thieme-connect.de/products/all/doi/10.1055/s-0029-1242815)
- Criterion-side phase rules differ between studies: Renner used instantaneous velocity above 0.02 m/s and more than 10 cm displacement; Fritschi used 0 m/s onset for squats and jumps, 0.05 m/s for the hang power snatch, 0 m/s end. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/); [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)
- Metric VBT (v0.6.0) reported mean RESULTANT velocity (vertical plus fore-aft displacement over time) and vertical-only ROM, not MPV; Trowell's authors flag that as a difference from most VBT guidance. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Fritschi's paper states it could not describe how each commercial device's own algorithm defines the concentric phase (not published by the makers). — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)

### Inferences
- The OVR Velocity appears to be a tether (LPT-type) device from its own description; it is not an IMU. Nothing found supports "laser". This is an inference from the product page, not a stated spec.
- A camera compared against any single tether carries the tether's own error: about ±0.03 m/s LoA at best for squat MV, 0.05-0.10 m/s smallest detectable change, more for PV and at maximal loads. Agreement closer than about 0.03-0.05 m/s MV (or about 5% between units) cannot be distinguished from reference noise.
- Three definitional differences can each move MV by several percent with no measurement error at all: (a) where the concentric start/end threshold sits (0 vs 0.02 vs 0.05 m/s, displacement gates); (b) MV vs MPV below about 75% 1RM; (c) vertical-only vs resultant path, and measurement point (bar end / plate vs bar centre, SEE 0.04-0.06 m/s between points).
- Peak velocity from a tether sampled at 50 Hz and from a camera at 30-60 fps are both smoothing-dependent; published PV errors are about 1.5-2x MV errors for every device class.

### Gaps
- No independent validation of the OVR Velocity found (peer-reviewed or otherwise); the study its site cites could not be identified. Its sampling rate, smoothing and concentric-phase rules are unpublished.
- Manufacturer-specific definitions of rep start/end for GymAware, Vitruve, RepOne, Enode, Output and OVR were not found in public documentation during this search.
- Exact acceptance thresholds in the 2025 review are in figures and were not retrieved.

## 3. Effect of camera placement: perspective, out-of-plane motion, lens distortion, published corrections

### Takeaway
The one study that varied angle (±20° from perpendicular) found ROM scatter grew off-axis but velocity bias showed no clear angle trend, so within ±20° the algorithm's own errors dominate. Published corrections are (a) scale from the plate's known 0.45 m diameter at the plate's own depth and (b) homography from known coplanar reference points; no peer-reviewed study was found that quantifies error for a truly oblique or head-on phone, or for an ultra-wide lens.

### Cited Findings
- Metric v0.6.0 at -20° to +20°: squat ROM LoA widened from about ±4.1 cm at 0° to about ±6.6 cm at -20° (CCC 0.975 down to 0.941); bench ROM showed no monotonic trend; mean velocity bias 0.09-0.13 m/s (squat) and 0.06-0.09 m/s (bench) with no angle-driven pattern. Angle was confounded with device model. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Pueo et al. 2021: two homographies (reference-tape plane to image, then to the barbell's plane at a measured offset) made exact camera position and orientation "not critical"; they tested several phone cameras with Zhang's calibration and judged radial and tangential distortion negligible for main (not ultra-wide) lenses, so applied no distortion correction. Requires fixed reference marks, so it does not transfer to free weights away from a rack. — [Pueo et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7866505/)
- Nagao & Yamashita 2022 scaled a single side camera from the plate diameter (0.45 m) and reached ICC 0.971-0.999 vs Vicon in the snatch (snippet only). — [Nagao & Yamashita 2022, PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8797250/)
- A Southwest Research Institute internal project reported single-camera 3D barbell tracking with average RMSE under 1 cm in two axes for on-axis and off-axis captures (project summary, not peer reviewed; snippet only). — [SwRI project summary](https://www.swri.org/what-we-do/internal-research-development/2021/biomedical-health/high-accuracy-3d-tracking-of-olympic-barbell-using-single-camera-10-r6180)
- A 2026 single-camera snatch trajectory framework that corrects perspective distortion exists (abstract only; no numbers retrieved). — [Sacred Heart digital commons](https://digitalcommons.sacredheart.edu/pthms_exscifac/97)
- 2D video slightly overestimates displacement because of perspective error and frame interpolation (Kinovea vs Open Barbell; snippet only). — [Kinovea vs Open Barbell](https://www.researchgate.net/publication/358516277_Agreement_Between_Kinovea_Video_Analysis_and_the_Open_Barbell_System_for_Resistance_Training_Movement_Outcomes)
- Vendor: Metric calls perpendicular at 1080p60 its "gold-standard" setup and says it has tested 45° angles, floor-level phones, 30 fps, 720p and 4K, dim light, glare and 1.2-5 m distances (no numbers per condition published on the page). Its user guide requires circular plates visible in frame. — [Metric validation page](https://metric.coach/validation); [Metric user guide](https://www.metric.coach/user-guide/record-velocity-in-the-metric-vbt-app)
- An open-source barbell tracker advises 60 fps, side-on, phone still, and warns bar-path plots look skewed when the bar travels at an angle to the camera. — [BarbellTrackingCode on GitHub](https://github.com/NeythonLecStreitz/BarbellTrackingCode)

### Inferences
- Geometry (not a cited result): with a pinhole camera, metres-per-pixel is proportional to the object's distance from the lens. A ruler measured at a different depth than the bar is wrong by the ratio of the two depths: at 3 m, a ruler 30 cm nearer or farther than the bar is about 10% off; at 1.5 m it is about 20%. This is why plate-diameter scaling works (the plate is at the bar's depth) and why body-landmark rulers at a different depth than the hands do not.
- When the bar moves toward or away from the lens during the rep (bench filmed from the foot or head end, oblique rows), image-plane travel under-reads true travel by the cosine of the angle between the path and the image plane, and the apparent plate size changes during the rep; a per-frame plate-size scale partly corrects the second effect but not the first.
- Plate seen obliquely becomes an ellipse; its long axis still equals the diameter, so the long axis (not the box width or height) is the correct ruler, and the ellipse's axis ratio gives the viewing angle.
- Ultra-wide (0.5x) lenses have materially more radial distortion than the main lenses Pueo tested, so the "negligible distortion" finding should not be assumed for them.

### Gaps
- No peer-reviewed quantification found of single-phone error at 45° or head-on, at different camera heights, or with an ultra-wide lens.
- No published validation found of LiDAR-assisted or monocular-depth scaling for barbell tracking.
- Metric's per-condition robustness numbers (45°, floor level, 30 fps) are not published.

## 4. Frame rate, motion blur and rolling shutter

### Takeaway
Validated systems span 60 fps automatic tracking (Metric, Qwik) to 240 fps (MyLift manual, Pueo automatic); mean velocity is tolerant of low frame rates, peak velocity is not. No study was found that tests 30 vs 60 vs 120 vs 240 fps head to head for barbell velocity.

### Cited Findings
- Pueo et al. argue from the literature that about 25 Hz is adequate for mean velocity and power, and compute marker travel per frame of 0.83-1.17 cm at 120 fps vs 0.42-0.58 cm at 240 fps; they tested only 240 fps and flagged the bench press as harder because of higher speeds. — [Pueo et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7866505/)
- MyLift at 240 Hz (manual frame picking) matched motion capture for squat MV with no bias. — [Thompson et al. 2020, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7404723/)
- Qwik VBT at 1080p60 matched a tether (RMSE 0.01-0.04 m/s) for MV at 0.11-1.04 m/s. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Metric records 720p at 60 fps and offers an advanced mode that raises shutter speed to cut motion blur on fast lifts, recommended only in good light; the vendor states peak velocity is sensitive to frame-rate and smoothing artefacts. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/); [Metric validation page](https://metric.coach/validation)
- Reference devices themselves sample at 50 Hz (GymAware, FLEX), 200 Hz (Vmaxpro, Push) or 333 Hz (Quantum), and the 50 Hz GymAware had the best MV validity, so sampling rate alone does not decide accuracy. — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)
- Motion-capture criteria low-pass position at 10 Hz (4th-order Butterworth) before differentiating. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/); [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)

### Inferences
- Since the gold standard is filtered at 10 Hz, any camera delivering a steady 30+ real samples per second carries all the information the criterion uses for strength lifts; the practical problems are irregular sampling (dropped frames), motion blur shrinking or smearing the tracked object, and timing error at the two ends of a short phase. One frame of boundary error at 30 fps is 33 ms, which is 6-7% of a 0.5 s concentric and so about 6-7% of mean velocity; at 60 fps it is about 3%, at 120 fps under 2%.
- Peak velocity depends on the smoothing window: wider windows lower the peak, narrower windows pass noise. Comparing a camera's peak with a tether's peak is only meaningful if both use similar effective bandwidth (about 10 Hz is the lab convention).

### Gaps
- No published head-to-head frame-rate experiment for barbell velocity found.
- No published treatment of rolling-shutter skew for barbell tracking found (for a bar moving under 2 m/s the skew is small, but that is reasoning, not a cited result).

## 5. Dumbbell and unilateral exercises

### Takeaway
No validated camera measurement of dumbbell velocity was found, and no reference-device validation specific to dumbbells; validation literature is essentially all barbell, mostly bilateral.

### Cited Findings
- The 2025 systematic review's passing results are all barbell squat / bench press (free weight and Smith machine). — [2025 systematic review, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12416690/)
- A study on three commercial devices in a unilateral resistance exercise (18 strength-trained men) states that conclusions from bilateral exercises may not extend to unilateral ones because movement pattern and force-generating muscles differ, and calls for more unilateral validity data (snippet only; numbers not retrieved). — [Validity of three devices, unilateral exercise (Middlesex repository)](https://mdx-repository.prod-uk.cayuse.com/download/0096b1a69fcf04081bf7f8714585613d85981bd4a12b204b7cc5c8a6471951ef/771547/Validity%20of%20Three.pdf)
- Plate-tracking apps need a visible circular plate on the outside of the stack, which a dumbbell does not present. — [Metric user guide](https://www.metric.coach/user-guide/record-velocity-in-the-metric-vbt-app); [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Measurement point matters even on a rigid bar (bar end vs centre SEE 0.06 m/s MV). — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)

### Inferences
- For dumbbells the specific problems are: no known-size disc facing the camera; the implement rotates in the hand, so a tracked point on the bell moves relative to the hand; the hand and forearm occlude it; in rows the torso or bench hides the working hand at the bottom; and each arm sits at a different depth from the lens, so one scale does not fit both sides. A tether on a dumbbell also measures string length change, which over-reads when the path is not straight along the string.
- With no published benchmark, any dumbbell accuracy claim has to rest on the builder's own paired-sensor data.

### Gaps
- No dumbbell-specific validity study (camera or sensor) found. The unilateral-device study's numbers were not retrieved.

## 6. Rep detection from position traces: published rules and thresholds

### Takeaway
Published rules are simple gates: a velocity onset threshold (0-0.05 m/s in lab criteria), a minimum displacement (10 cm) to drop un-rack / re-rack and small movements, and height-fraction conditions. The documented failure modes for automatic camera apps are the bench un-rack counted as a rep, misses at 90-100% loads, and deadlift misses.

### Cited Findings
- Vicon criterion in Renner 2024: rep when instantaneous velocity exceeds 0.02 m/s AND displacement exceeds 10 cm; the 10 cm gate removed un-racking, re-racking and minor movements; multi-detections were checked against the 3D trajectory. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Fritschi 2021 criterion: onset 0 m/s for squats and jumps, 0.05 m/s for hang power snatch; end at 0 m/s. — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)
- Metric v0.6.0 as described in Trowell 2024: a rep starts when vertical velocity exceeds a threshold with the bar below 40% of the set's maximum height, and ends when velocity drops below 0.1 m/s with the bar above 60% of that maximum (the paper prints the start threshold as 1.0 m/s, which looks like a typo for a smaller value). — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Outcomes of that rule: squat near-perfect; bench 9-19 false positives per camera position (about +4.5%), mostly the un-rack, and 3-7 misses concentrated at 90-100% 1RM. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Metric v2.3.1 missed 33 of about 196 deadlift reps and produced 14 ghost bench reps; MyLift missed 168 bench reps. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Vendor: Metric says v1.0 rewrote the rep start/end detection, and v4.5 detected all 150 bench reps in the Zagreb study. — [Metric write-up of Trowell et al.](https://metric.coach/articles/validation-of-a-commercially-available-mobile-application); [Metric validation page](https://metric.coach/validation)
- Tethers also miss reps: GymAware 1%, Vmaxpro 5%, FLEX 10% in Fritschi 2021. — [Fritschi et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8472848/)

### Inferences
- A minimum-displacement gate (10 cm, or a fraction of the set's typical rep) plus a low velocity onset (0.02-0.05 m/s) is the published norm; height-fraction rules (below 40% / above 60% of set max) are what a commercial app used and are what break on the bench un-rack (the bar starts high, not low) and on paused or grinding heavy reps (velocity dips under the end threshold mid-rep).
- Because MV is distance over time, moving the onset threshold from 0 to 0.05 m/s shortens the window and raises MV, most on slow heavy reps; device-to-device MV differences of a few percent can come from this alone.

### Gaps
- No peer-reviewed paper found that compares rep-segmentation algorithms on barbell traces, and no published commercial algorithm beyond the Metric description above. Pause handling is not described in any source found.

## 7. What practitioners and makers report

### Takeaway
Searches did not surface usable Reddit or forum threads comparing camera apps with sensors, and makers publish little about methods beyond "tracks a round plate of known diameter"; the most concrete practitioner-level data is a user-contributed Metric vs RepOne comparison hosted by the vendor.

### Cited Findings
- All three apps in Renner 2024 track a plate of known diameter; non-standard plates need their diameter entered; MyLift shows a "Plate detected" status before each rep; Qwik needs the plate tagged manually on an imported video. — [Renner et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817/)
- Metric: computer vision on the plates, works only with circular plates, lifter / bar / plates must stay in frame, glare and dark gyms interfere. — [Metric user guide](https://www.metric.coach/user-guide/record-velocity-in-the-metric-vbt-app)
- User-contributed real-world comparison (vendor-hosted, 69 matched reps vs RepOne): MV r 0.926, PV r 0.968, one squat set where the app captured only part of a rep, and deadlift MV higher than the tether at heavy loads because the plates move differently from the bar centre. — [Metric vs RepOne write-up](https://metric.coach/articles/metric-vs-repone-joe-real-world-validation-2026)
- OVR's page relies on coach testimonials comparing it with GymAware, Vitruve and Tendo rather than published data. — [OVR Velocity product page](https://ovrperformance.com/products/ovr-velocity)
- Perch (fixed rack-mounted camera system, not a phone) is the only camera-based product that passed the 2025 review's validity criteria (MV and PV, squat and bench, 20-100% 1RM). — [2025 systematic review, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12416690/)
- NSCA Coach has a practitioner article on using mobile apps to measure barbell velocity (not read in full). — [NSCA Coach](https://www.nsca.com/education/articles/nsca-coach/the-use-of-mobile-apps-to-measure-barbell-velocity/)

### Inferences
- The only camera product with gold-standard support uses a fixed, known camera position (rack-mounted) and depth sensing, i.e. it removes the "arbitrary angle" problem by design rather than solving it.

### Gaps
- No Reddit (r/weightroom, r/powerlifting, r/weightlifting, r/GarageGym, r/strength_training) or forum threads were retrieved; web search returned only journal and vendor pages for these queries. This is a search limitation, not evidence that such threads do not exist.
- No engineering blog or interview describing LiDAR or pose use in a camera VBT app was found.

## 8. Smallest worthwhile change in velocity: what accuracy is good enough

### Takeaway
The working thresholds in the literature are about ±0.06 m/s for mean velocity and ±0.11 m/s for peak velocity (equivalent to roughly 5% of 1RM), and the best tether's own smallest detectable change is about 0.05 m/s MV and 0.10 m/s PV; a camera whose random error is under about 0.05 m/s MV is as useful as a tether for training decisions.

### Cited Findings
- Jukic et al. 2023 used a priori equivalence margins of ±0.06 m/s for MV and ±0.11 m/s for PV (from Banyard et al.) tied to a ±5% 1RM load change. — [Jukic et al. 2023, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10154341/)
- Smallest detectable change (m/s, and as %1RM): GymAware 0.054 MV (4.4%), 0.100 PV (6.5%); Vmaxpro 0.044 MV (3.6%), 0.11 PV (6.9%); PUSH2 0.082 MV, 0.146 PV (at least 6.7%). — [Jukic et al. 2023, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10154341/)
- Trowell et al. cite 0.07-0.10 m/s as the velocity change linked to about 5% of 1RM and judged LoA of about ±0.13-0.16 m/s too wide. — [Trowell et al. 2024, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11283170/)
- Pueo et al. report an SWC of 0.02 m/s and SEM 0.010 m/s for squat mean velocity at 75-95% 1RM in their sample. — [Pueo et al. 2021, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7866505/)
- Commonly used validity cut-offs in earlier studies: r > 0.70, CV < 10%, effect size < 0.60; reliability ICC ≥ 0.90, CV < 10%. — [2025 systematic review, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12416690/)

### Inferences
- In percent terms at a typical 0.5 m/s working velocity, 0.06 m/s is 12% and 0.03 m/s is 6%. Chasing 0% against a single tether is below what the tether itself can resolve (between-unit CV about 3%, SDC about 0.05 m/s); a steady, repeatable error inside about ±5% MV and ±3-4 cm ROM would match or beat every independently tested automatic phone app.
- Consistency matters more than bias for training use: velocity-loss and load-velocity tracking compare a lifter with their own earlier numbers, so a stable systematic offset is tolerable while take-to-take scatter is not.

### Gaps
- No consensus SWC for ROM or bar-path deviation was found.
- Banyard et al.'s original derivation of the 0.06 m/s figure was not read directly; it is cited here through Jukic et al.
