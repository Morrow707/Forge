# Body pose estimation from a single phone camera for strength training (occluded and foreshortened joints), as of December 2026

Reading notes for the writer:
- "(snippet)" = taken from a search-result summary of the page, the page itself was not opened. Treat the number as needing a check against the full text before it is quoted as fact.
- "(opened)" = the page was fetched and read.
- "(prior knowledge, not re-checked)" = a well-known result I recall with its usual URL but did not re-open in this session.
- Search budget was about 18 tool calls; several key questions have thin evidence and are listed under Gaps rather than filled in.

## 1. Measured accuracy of on-device pose estimators on lifting movements (Apple Vision 2D/3D, MediaPipe/BlazePose, RTMPose/RTMW/RTMO, MoveNet, ViTPose, OpenPose, Sapiens, SAM 3D Body)

### Takeaway
Against marker-based capture, single-camera pose estimators land at roughly 9-19 degrees of joint-angle error on exercise movements, with elbows/wrists and non-side-on views the worst; multi-camera or model-fitted pipelines (OpenCap) reach about 3-6 degrees. No published validation of Apple's Vision body pose requests (2D or 3D) against markers was found, and no study at all was found for a bench filmed from the foot of the bench or a bent-over one-arm row.

### Cited Findings
- BlazePose on squat, deadlift and bench press video (2026 preprint): mean usable frames 99.7% (squat), 99.0% (deadlift), but only 73.6% on bench press, with 77.2% of bench videos processed at all. The authors attribute the bench failures to the supine body and the barbell hiding shoulder, elbow and wrist landmarks. (opened) — [Markerless Pose Estimation for Resistance Training Technique Assessment, arXiv 2608.24384](https://arxiv.org/html/2608.24384v1)
- Same paper: knee-angle RMSE between repetitions of one ten-rep squat set was 17.56 ± 6.56 degrees (range 13.18 to 37.50) measured against a reference repetition, not against motion capture. Knee angle "changed substantially" as the camera moved around a static squat (rear, opposite side, front vs side-on); no numbers given. Occlusion inside a power rack gave the largest deviations. No smoothing filter was used. (opened) — [arXiv 2608.24384](https://arxiv.org/html/2608.24384v1)
- BlazePose Heavy knee angle during squats, static accuracy RMSE 15.49 degrees against Kinovea (not markers), overestimating at shallow flexion and underestimating at deep flexion. (snippet) — [JMIR preprint 102399](https://preprints.jmir.org/preprint/102399/submitted)
- Pose-estimation joint angles vs Vicon across eight athletic/sports motions including squats: mean absolute error 9.7 ± 4.7 degrees (athletic movements) and 9.0 ± 3.3 degrees (sports movements); largest errors at the elbow; authors blame occlusion and systematic differences between pose keypoints and marker joint centres. The search snippet suggests OpenPose was the model but did not confirm it. (snippet) — [Sports Engineering 27:19, 2024](https://link.springer.com/article/10.1007/s12283-024-00460-w)
- Apple ARKit body tracking (3D, not the Vision request) vs 14-camera Vicon, ten subjects, eight body-weight exercises, two iPads at different angles: weighted mean absolute joint-angle error 18.80 ± 12.12 degrees, ranging from 3.75 ± 0.99 to 47.06 ± 5.11 degrees depending on joint and exercise; mean Spearman correlation 0.76. Accuracy depended mainly on whether the tracked joint was visible and on camera placement. Older work (2022). (snippet) — [Reimer et al., Applied Sciences 12(10):4806, 2022](https://mdpi.com/2076-3417/12/10/4806)
- Apple's own documentation for the 2D body pose request gives no error figures. It says each observation carries recognized points with a confidence score, that a large share of the body should be in frame, and that flowing/robe-like clothing lowers accuracy. (snippet) — [Apple: Detecting human body poses in images](https://developer.apple.com/tutorials/data/documentation/vision/detecting-human-body-poses-in-images.md); 3D request reference: [VNDetectHumanBodyPose3DRequest](https://developer.apple.com/documentation/vision/vndetecthumanbodypose3drequest.md); [WWDC23 session 111241](https://developer.apple.com/videos/play/wwdc2023/111241/)
- Lifting kinematics, MediaPipe vs OpenCap vs Vicon: MediaPipe had lower error for trunk and proximal joints; OpenCap was better for distal joints. (snippet; which of the returned links this came from was not pinned down, likely the Sensors 2024 paper) — [Sensors 24(23):7772](https://mdpi.com/1424-8220/24/23/7772)
- MediaPipe and HRNet vs marker-based capture, 22 volunteers, five activities: all comparison results under 10%. (snippet) — [J Bodywork and Movement Therapies 2024, Cardiff repository](https://orca.cardiff.ac.uk/id/eprint/168259/)
- OpenPose vs gold standard: reasonable joint-angle correlations except the shoulder; camera viewing angle affects validity. (snippet) — [Sensors 25(3):799, 2025](https://mdpi.com/1424-8220/25/3/799)
- Benchmark (not lifting) accuracy of the open models: RTMPose-s 72.2% AP on COCO at 70+ FPS on a Snapdragon 865 phone chip; RTMPose-x 65.3% AP on COCO-WholeBody. (snippet) — [RTMPose, arXiv 2303.07399](https://arxiv.org/pdf/2303.07399.pdf)
- RTMW-l reaches 70.2 mAP on COCO-WholeBody (first open-source model above 70); the paper reports body, foot, face and hand AP separately. (snippet) — [RTMW, arXiv 2407.08634](https://arxiv.org/abs/2407.08634)
- RTMO-l (one-stage, multi-person): 74.8% AP on COCO val2017 at 141 FPS on a V100 GPU; 73.2% AP on CrowdPose. (snippet) — [RTMO, arXiv 2312.07526](https://arxiv.org/html/2312.07526v2)
- ViTPose-s on OCHuman (heavily overlapping people): 60.3 mAP with ground-truth boxes, against 75.9 on COCO; i.e. a 15-point drop under occlusion. (opened) — [ProbPose, arXiv 2412.02254, Table 1](https://arxiv.org/html/2412.02254)
- Sapiens2 (2026) whole-body pose AP on its own 10K test set with 308 keypoints: 70.5 (0.3B model) to 75.3 (2B model). Self-reported, server-class models. (snippet) — [Sapiens2, arXiv 2604.21681](https://arxiv.org/pdf/2604.21681); original: [Sapiens, arXiv 2408.12569](https://arxiv.org/html/2408.12569v3)
- SAM 3D Body (CVPR 2026) is a single-image full-body mesh recovery model evaluated with PVE / MPJPE / PA-MPJPE, with a supplement that breaks results down by occlusion, truncation and viewpoint, and it accepts 2D keypoint prompts (2D and 3D results improve as prompts are added). Numbers were not retrieved. (snippet) — [SAM 3D Body](https://ai.meta.com/research/publications/sam-3d-body-robust-full-body-human-mesh-recovery/); [CVPR 2026 supplemental](https://openaccess.thecvf.com/content/CVPR2026/supplemental/Yang_SAM_3D_Body_CVPR_2026_supplemental.pdf)

### Inferences
- The one lifting-specific data point on supine filming (bench: 73.6% usable frames vs 99%+ for squat/deadlift with BlazePose) says the supine posture plus the bar across the arms is the hardest of the common lifts for a model trained mostly on upright people. No evidence found that any on-device model is better at it.
- For wrists specifically, the nearest evidence is "elbow worst" (Sports Engineering 2024) and "distal joints worse with MediaPipe than with a fitted multi-camera pipeline" (lifting study). Whole-body models (RTMW, Sapiens) carry separate hand keypoints, which is a plausible route to a better wrist, but no lifting test of that was found.
- RTMPose-class models are the only open models in this list with a published phone-chip speed figure; Sapiens and SAM 3D Body are not on-device candidates on the evidence found.

### Gaps
- No marker-based validation found for Apple VNDetectHumanBodyPoseRequest or VNDetectHumanBodyPose3DRequest on any movement. ARKit body tracking (2022) is the only Apple figure.
- No study found for bench press filmed from the foot of the bench, overhead press, or bent-over one-arm row with any model.
- No per-joint wrist error figure found for any model on a lifting movement. RTMW's per-part AP table was not opened.
- MoveNet, ViTPose and OpenPose: no lifting-specific error numbers retrieved (the Sports Engineering paper's model was not confirmed).
- Sapiens / SAM 3D Body vs ViTPose / RTMPose head-to-head numbers under occlusion were not retrieved.

## 2. Occlusion: behaviour on hidden joints, what confidence scores mean, occlusion-aware models/datasets, detecting a hallucinated joint

### Takeaway
Keypoint "confidence" in most models is the heatmap peak, set by habit rather than trained to mean probability of being right, and it is least reliable exactly under occlusion: a hidden joint can come back at a wrong place with high confidence. Models are not penalised in training or in the standard metrics for guessing a joint that is not visible, so they guess.

### Cited Findings
- Most 2D pose frameworks estimate keypoint confidence ad hoc (e.g. heatmap maximum) and "in practice, existing methods are poorly calibrated". A small post-hoc calibration branch trained against OKS and ground-truth visibility on a frozen model improved AP by up to 1.4%. (snippet) — [On the Calibration of Human Pose Estimation, ICML 2024, arXiv 2311.17105](https://arxiv.org/abs/2311.17105v1)
- "Confidence scores from 2D pose estimation methods are unreliable in indicating the accuracy of estimation results, particularly in occlusion situations, i.e., keypoints with high confidence scores may have low accuracy and vice versa." (snippet) — [SigPort paper, University of Washington](https://sigport.org/sites/all/modules/pubdlcnt/pubdlcnt.php?fid=9295)
- Heatmap models "simply ignore out-of-window keypoints during training", and OKS/PCK score only keypoints that are in the image, so a model is never penalised for inventing a location for an absent joint and often places it on another joint. (opened) — [ProbPose, arXiv 2412.02254](https://arxiv.org/html/2412.02254)
- The heatmap maximum is used for three different jobs at once (is it visible, is it accurate, is it in the image) though it was trained for none of them. The common threshold is 0.3; the best threshold for in/out-of-image decisions on CropCOCO was about 0.15 on unbalanced data and 0.4 on balanced data, i.e. it depends on the data mix. (opened) — [ProbPose](https://arxiv.org/html/2412.02254)
- A separately trained "presence probability" per keypoint cut in/out classification error by 30% (full CropCOCO) and 45% (balanced subset) relative to ViTPose's confidence. With crop augmentation, mAP on cropped people went from 72.7 (ViTPose-s) to 81.7 (ProbPose-s). (opened) — [ProbPose](https://arxiv.org/html/2412.02254)
- Occlusion benchmark: ViTPose-s 60.3 and ProbPose-s 60.4 mAP on OCHuman vs 75.9 / 76.6 on COCO. (opened) — [ProbPose Table 1](https://arxiv.org/html/2412.02254)
- A BBoxMaskPose v2 paper (2026) reports +1.5 AP on COCO and +6 AP on OCHuman over the prior state of the art, with ViTPose as its baseline. (snippet) — [arXiv 2601.15200](https://arxiv.org/html/2601.15200)
- Regressing a whole-pose OKS with a small MLP gives a pose confidence that "reflects the correctness of the predicted human pose" and is more robust to occlusion than averaging per-keypoint scores. (snippet) — [Dual Anatomical Centers, arXiv 2208.11975](https://arxiv.org/pdf/2208.11975)
- Error taxonomy for multi-person pose (2017, older): left/right inversion is its own error class; "the lower-body is prone to inversions, as people often self-occlude their legs, and there are less visual cues to distinguish left from right". (snippet) — [Benchmarking and Error Diagnosis in Multi-Instance Pose Estimation, arXiv 1707.05388](https://arxiv.org/pdf/1707.05388)
- Depth-flip ambiguity in 2D-to-3D lifting "intensifies when bone lengths are unknown or when 2D keypoints are inaccurate", which is the argument for bone-length checks as an error detector. (snippet) — [Bone length adjustment paper, arXiv 2410.20731](https://arxiv.org/pdf/2410.20731v2)
- Markerless-biomechanics authors note the keypoint confidence scores of most algorithms "are not calibrated to parameterize such a likelihood function". (snippet) — [Cotton et al., arXiv 2303.10654](https://www.arxiv.org/pdf/2303.10654)

### Inferences
- A mid or even high confidence on a wrist hidden behind a plate or the torso is expected behaviour, not a model fault that a threshold can fix. A fixed threshold (0.2, 0.3) separates "visible" from "hidden" only loosely and the right value shifts with the scene.
- Checks that do not use the model's own score are the ones the literature points to: a second signal trained for presence/visibility (ProbPose-style), whole-pose plausibility, bone-length constancy between frames, temporal jumps, and left/right inversion tests. None of these was found quantified on lifting footage.
- MediaPipe exposes separate "visibility" and "presence" outputs per landmark (prior knowledge, not re-checked; documented at [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker)), which is closer to ProbPose's split than a single heatmap peak, but no calibration study of those outputs was found.

### Gaps
- No calibration measurement (e.g. expected calibration error) found for Apple Vision, MediaPipe or RTMPose confidence outputs.
- No quantified study of bone-length or temporal-jump tests as hallucination detectors (hit rate / false alarm rate).
- CrowdPose / occluded-COCO results for the on-device models other than RTMO were not retrieved.
- What Apple's joint confidence value is trained to mean is not documented in anything found.

## 3. Foreshortening and 3D lifting: monocular 3D accuracy for limbs along the camera axis; bone lengths as a metric ruler; anthropometric priors and their spread

### Takeaway
Monocular 3D pose has an unresolved depth ambiguity: a bone can be flipped toward or away from the camera with the same 2D picture, and published models trade joint-position error against bone-length consistency rather than achieving both. Stature-fraction segment tables give an individual's segment length to within a few percent on average, with known bias for people who are not like the source sample.

### Cited Findings
- 2D-to-3D lifting has a "flipping ambiguity, where finite possible 3D poses arise by flipping each bone forwards or backwards", worse when bone lengths are unknown or 2D keypoints are noisy; the paper predicts bone lengths and fine-tunes lifting models with them. (snippet) — [arXiv 2410.20731](https://arxiv.org/pdf/2410.20731v2)
- "Pose consistency and traditional performance metrics, such as MPJPE, are somehow antagonistic and cannot be optimized simultaneously using a standard regression model"; a multi-hypothesis method (ManiPose) gets much better consistency at comparable MPJPE on Human3.6M and MPI-INF-3DHP. (snippet) — [ManiPose, arXiv 2312.06386](https://arxiv.org/html/2312.06386v1)
- Video models with explicit skeleton constraints (MotioNet, VTM) rank best on mean bone length error, showing that bone length inconsistency between frames is a measured, known defect of joint-regression models. (snippet) — [arXiv 2404.09499](https://arxiv.org/pdf/2404.09499); [MotioNet, arXiv 2006.12075](https://arxiv.org/pdf/2006.12075)
- A 2026 monocular video mesh-recovery paper uses depth-calibrated bone statistics for scale-consistent initialisation, i.e. it brings in a depth sensor to fix scale rather than trusting the 3D pose's own bone lengths. (snippet) — [arXiv 2602.04257](https://arxiv.org/html/2602.04257v1)
- ARKit 3D body tracking joint-angle error 18.8 ± 12.1 degrees vs Vicon, with visibility of the joint and camera position the main factors (2022). — [Applied Sciences 12(10):4806](https://mdpi.com/2076-3417/12/10/4806)
- OpenCap Monocular (single smartphone, model-fitted): mean absolute error 4.8 degrees for rotational degrees of freedom across walking, squatting and sit-to-stand. (snippet) — [arXiv 2603.24733](https://arxiv.org/pdf/2603.24733)
- Drillis and Contini (1966) stature ratios are the most used proportionality constants, but "the size and diversity of the population from which these ratios were derived is not in the literature, and the actual body dimensions that each ratio represents are not clear"; "boundary ratios" are proposed to model the population range. (snippet) — [Penn State OPEN Design Lab, Proportionality Constants](https://www.openlab.psu.edu/category/tools)
- Using the best prediction method per segment, an individual's segment lengths can be predicted on average within 2.5% of the measured value. (snippet) — [SAE 2020-01-0523](https://saemobilus.sae.org/content/2020-01-0523)
- In children, Drillis and Contini lengths correlated highly with measured lengths (0.95 < r < 0.98) but under-predicted arm length, forearm length and sitting height and over-predicted shoulder width. (snippet) — [ISBS 2006, Upper body segment lengths as a proportion of height in children](https://ojs.ub.uni-konstanz.de/cpa/article/view/292/249)
- A 2025 biomechanics abstract on the Drillis and Contini model admits a deviation of up to 2 cm in segment measurements. (snippet) — [CNB2025 abstract](https://cnb2025.tecnico.ulisboa.pt/prog_cnb2025_web/abstracts_cnb225/ID_387_794_Resumo%20CNB2025%20-%20Drillis%20%20Contini_Final.pdf)
- MotionBERT reports 39.2 mm MPJPE on Human3.6M from detected 2D keypoints (prior knowledge, not re-checked; averaged over all joints and common activities, not limbs along the lens). — [MotionBERT, arXiv 2210.06551](https://arxiv.org/abs/2210.06551)

### Inferences
- A 3D bone length from a monocular model is not an independent measurement of the person: it is largely the model's learned average skeleton, re-posed. Its use as a ruler therefore inherits the population-average error (a few percent for a typical adult, more for unusual proportions) plus per-frame inconsistency, and is weakest for a limb pointing along the lens where the depth-flip ambiguity applies.
- A stature-fraction prior has roughly a 2.5% average individual error at best (SAE 2020) and a systematic bias in groups unlike the source sample (children). Shoulder width from stature is specifically reported as biased in one group, which matters where shoulder landmarks (not acromion markers) are what the camera sees.
- Depth sensing is what the recent literature reaches for to fix metric scale, which supports treating a measured distance as the anchor and body-derived rulers as supporting evidence.

### Gaps
- No study found that measures monocular 3D error specifically for a limb aligned with the camera axis (foreshortened forearm/upper arm), for MotionBERT, VideoPose3D or Apple's 3D request.
- No published accuracy for Apple's 3D body pose request's metric output (body height estimate, joint positions in metres).
- Per-segment standard deviations of segment/stature ratios (De Leva, Winter, Drillis and Contini) were not retrieved; the original 1966 report and the SAE 2020 tables are where they would be.
- Landmark-to-anatomical-joint offset (pose model "shoulder" vs acromion) was not found quantified.

## 4. Multi-person: choosing and holding the lifter vs spotter/bystanders

### Takeaway
The general tracking literature says identity is held best by tracking the person box first and estimating pose inside it, using pose similarity as a second cue for re-association; duplicate poses on one person and occlusion are the usual causes of identity switches. Nothing gym-specific (lifter vs spotter, association with the bar) was found.

### Cited Findings
- Box-tracking-then-pose baselines produced fewer identity switches than pose-association methods, attributed to stronger multi-target trackers. (snippet) — [arXiv 1912.02323](https://arxiv.org/pdf/1912.02323)
- LightTrack keeps identity with two cues: spatial consistency (box overlap) and pose consistency (pose similarity), treating each person as a separately tracked candidate (2019, older). (snippet) — [LightTrack, arXiv 1905.02822](https://arxiv.org/pdf/1905.02822)
- Keypoint-correspondence tracking "significantly reduces the number of identity switches" and holds up better than optical flow under partial occlusion and motion blur (2020, older). (snippet) — [arXiv 2004.12652](https://arxiv.org/pdf/2004.12652)
- "In the case where more poses are predicted than there are people in a frame, two poses are assigned to one person which can result in identity switches." (snippet) — [arXiv 2004.12652](https://arxiv.org/pdf/2004.12652)
- RTMO, a one-stage multi-person model, reaches 73.2% AP on CrowdPose, the crowded-scene benchmark. (snippet) — [RTMO, arXiv 2312.07526](https://arxiv.org/html/2312.07526v2)
- Under person-on-person occlusion (OCHuman) a top-down model with ground-truth boxes still drops about 15 mAP relative to COCO. (opened) — [ProbPose Table 1](https://arxiv.org/html/2412.02254)

### Inferences
- A spotter standing over a bench lifter is the OCHuman case (two bodies overlapping in one box), where even a correct person box yields joints borrowed from the other person. Holding the right box is necessary but does not by itself prevent limb mix-ups.
- Associating the person with the tracked implement's motion (the lifter's hands move with the bar; a bystander's do not) is consistent with the "second cue" pattern in the literature but is not something any retrieved paper tests.

### Gaps
- No paper, blog or forum thread found on selecting the lifter vs a spotter, or on using object motion to pick the person.
- No re-identification results for same-clothing gym scenes.
- Apple's and MediaPipe's own multi-person behaviour (ordering of returned people, stability of that order between frames) was not researched.

## 5. Temporal filtering of keypoints and its effect on velocity; cutoff frequencies; frame rate

### Takeaway
The One Euro filter is the standard for live display (low lag in fast motion, smooth when slow) but it varies its cutoff with speed and can overshoot or over-smooth fast real movement; zero-phase Butterworth with an explicit cutoff is what researchers use offline for measurement. No source was found giving a recommended cutoff for barbell lifts or measured velocity error at 30 vs 60 vs 120 fps.

### Cited Findings
- Researchers re-filter MediaPipe landmarks with a Butterworth low-pass after MediaPipe's own One-Euro-style smoothing because of zero-phase behaviour (forward-backward filtering) and explicit control of cutoff and order. (snippet; a user question in a forum thread, not a study) — [MediaPipe Google Group thread](https://groups.google.com/g/mediapipe/c/3Xkewnq4_gU)
- "The Butterworth filter is a staple for offline processing", while real-time systems favour the One Euro filter. (snippet) — [Half Pound Filter, arXiv 2602.21702](https://arxiv.org/html/2602.21702)
- One Euro raises its cutoff with signal speed, so it "maintains small lag in rapid movements, while reducing noise and jitter in slow movements". (snippet) — [arXiv 2009.06549](https://arxiv.org/pdf/2009.06549)
- A learned-smoothing paper warns that such filters can introduce "over-smoothing artifacts when applied to valid, high-frequency movements and over-shooting when applied to fast changing motion". (snippet) — [SmoothNet, arXiv 2112.13715](https://ar5iv.labs.arxiv.org/html/2112.13715)
- One Euro takes a minimum cutoff, a speed coefficient and a derivative cutoff, and its smoothing per frame depends on the frame interval, so the true frame timing must be supplied. (snippet) — [arXiv 2311.07169](https://arxiv.org/pdf/2311.07169); original filter page (prior knowledge, not re-checked): [1 Euro filter](https://gery.casiez.net/1euro/)
- Smartphone high-speed video at 240 fps was judged "a trustworthy instrument" for velocity-based training in back squats (2021). (snippet) — [Jiménez-Olmedo et al., PMC7866505](https://pmc.ncbi.nlm.nih.gov/articles/PMC7866505)
- Capture precision of video instruments "is a function of spatial (number of pixels) and temporal (frames per second) resolutions". (snippet) — [AUT thesis repository](https://openrepository.aut.ac.nz/bitstreams/c29c52ac-01ca-46cf-a7b5-df6e6661f9f6/download)
- A systematic review found smartphone velocity apps vary by app, exercise and load and show "lower validity and reliability than gold-standard devices"; another study found apps "as valid as a linear transducer" for mean concentric velocity; another notes smartphone systems "still show troubles when tracking barbell at low velocities". The sources conflict. (snippet) — [PMC11575817](https://pmc.ncbi.nlm.nih.gov/articles/PMC11575817); [Sacred Heart repository](https://digitalcommons.sacredheart.edu/pthms_exscifac/84); [PeerJ 17789](https://peerj.com/articles/17789)
- A 60 Hz video vs Vicon barbell study filtered the reference data with a second-order recursive low-pass Butterworth; the cutoff value was cut off in the snippet. (snippet) — [Taber et al., IJSC 2023](https://doaj.org/article/887ae648a0a24632bb23dcb29a32fcee)

### Inferences
- Peak velocity is the number most exposed to the filter choice: an adaptive filter that changes cutoff with speed alters the peak differently from rep to rep, while a fixed zero-phase filter biases every peak the same way. Mean velocity over a window is far less sensitive. This follows from the filter descriptions above; no paper quantifying it on barbell video was found.
- The published statement that mean velocity agrees with transducers while low-velocity tracking is troublesome fits a picture in which timing/window errors, not smoothing, dominate at the slow end.

### Gaps
- No recommended cutoff frequency for barbell or wrist trajectories found (typical human-movement practice is single-digit Hz low-pass chosen by residual analysis, but I have no retrieved source to cite for a lifting-specific value).
- No measured mean/peak velocity error at 30 vs 60 vs 120 fps found.
- No comparison of Kalman / RTS smoother or Savitzky-Golay against One Euro on pose keypoints found.
- The filtering Apple applies inside its body pose requests (if any) is undocumented in what was found.

## 6. Running several pose models and combining them

### Takeaway
Direct evidence that confidence-weighted fusion of several pose models improves accuracy was not found; the closest work fuses joint angles from several trackers with outlier rejection, and the literature warns that raw confidence scores are not calibrated enough to serve as fusion weights.

### Cited Findings
- A 2025 sprint-biomechanics paper compares several visual trackers against manually marked ground truth and adds a post-processing module for outlier detection and fusion of the joint angles. (snippet; size of the gain not retrieved) — [Comparison of Visual Trackers for Biomechanical Analysis of Running, arXiv 2505.04713](https://arxiv.org/html/2505.04713v1)
- Keypoint confidence scores of most algorithms "are not calibrated to parameterize such a likelihood function", i.e. cannot be used directly as measurement weights. (snippet) — [Cotton et al., arXiv 2303.10654](https://www.arxiv.org/pdf/2303.10654)
- Choice of keypoint detector matters and had not been thoroughly evaluated before 2023 in markerless biomechanics. (snippet) — [arXiv 2303.02413](https://arxiv.org/pdf/2303.02413v2.pdf)
- Confidence intervals on joint angles from the reconstruction itself are reported as "much more useful than the quality metrics used previously, such as mean reprojection error". (snippet) — [Cotton, arXiv 2502.06486](https://arxiv.org/pdf/2502.06486)
- Different models have complementary strengths on lifting: MediaPipe better at trunk/proximal joints, OpenCap better at distal joints. (snippet) — [Sensors 24(23):7772](https://mdpi.com/1424-8220/24/23/7772)
- Feeding one model's 2D keypoints to another as prompts improves the second model's 2D and 3D output (SAM 3D Body), and prompting helps most in the low-visibility group in the related animal model. (snippet) — [SAM 3D Body supplemental](https://openaccess.thecvf.com/content/CVPR2026/supplemental/Yang_SAM_3D_Body_CVPR_2026_supplemental.pdf); [SAM 3D Animal, arXiv 2605.07604](https://arxiv.org/pdf/2605.07604)

### Inferences
- The supported pattern is agreement-gated fusion (use a second model where the two agree, or to flag a joint where they disagree) and outlier rejection at the angle/track level, rather than a weighted average by each model's own confidence.
- Complementary per-joint strengths (trunk vs distal) are a reason to expect a gain from combining models per joint, but that gain is unmeasured in what was found.

### Gaps
- No controlled result of the form "model A alone X, model B alone Y, fused Z" for 2D keypoints or joint angles.
- No evidence on the cost side (latency, battery) of running two or three models on a phone.

## 7. Markerless validity studies for resistance exercise (OpenCap, Theia3D, Kinect/Azure Kinect, single-phone apps)

### Takeaway
Multi-camera and model-fitted markerless systems report roughly 3-6 degrees of joint-angle error in squat-type tasks, and reviews put markerless sagittal-plane error at about 3-15 degrees; the studies are almost all lower-limb, upright movements. Upper-limb lifts and supine/hinged postures are close to unstudied.

### Cited Findings
- A thesis review gives markerless sagittal-plane RMSE of roughly 3 to 15 degrees across systems. (snippet) — [University of Vienna thesis](https://utheses-gateway.univie.ac.at/api/document/get/file/79741)
- OpenCap vs marker-based capture in loaded barbell squats: 21 participants, single reps at 60% and 70% of one-rep max, agreement by RMSE, peak error and Bland-Altman for lower-limb and pelvis kinematics. The RMSE values were cut off in the snippet. (snippet) — [same thesis](https://utheses-gateway.univie.ac.at/api/document/get/file/79741)
- OpenCap vs Vicon, 20 athletes, double-leg squat, countermovement jump and jump-landing: frontal-plane hip kinematics RMSE below 6 degrees. (snippet) — [NSF PAR 10587710](https://par.nsf.gov/biblio/10587710)
- OpenCap Monocular (one smartphone): mean absolute error 4.8 degrees for rotational degrees of freedom over walking, squatting and sit-to-stand (2026 preprint). (snippet) — [arXiv 2603.24733](https://arxiv.org/pdf/2603.24733)
- Original two-phone OpenCap paper reported about 4.5 degrees mean absolute joint-angle error vs marker-based capture (prior knowledge, not re-checked). — [Uhlrich et al., PLOS Comput Biol 2023, PMC10586693](https://pmc.ncbi.nlm.nih.gov/articles/PMC10586693)
- OpenCap vs traditional motion capture for sagittal kinematics in single-limb squats of ACL-reconstructed patients (2025); numbers not retrieved. (snippet) — [IJES conference abstract](https://digitalcommons.wku.edu/ijesab/vol14/iss5/13)
- ARKit (tablet, single device) 18.8 ± 12.1 degrees over eight body-weight exercises vs Vicon (2022). — [Applied Sciences 12(10):4806](https://mdpi.com/2076-3417/12/10/4806)
- Squat kinematics with Vicon vs affordable motion-capture solutions (2025); the affordable system was a VR-based tracker, not a phone. (snippet) — [PMC12157334](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12157334/)
- A 2026 scoping review of video-based markerless capture for clinical biomechanics exists (validated architectures, readiness); not opened. — [arXiv 2609.18667](https://arxiv.org/pdf/2609.18667)
- Single-phone 2D (BlazePose) technique assessment: bench press only 73.6% usable frames; squat rep-to-rep knee RMSE 17.56 degrees against a reference rep. (opened) — [arXiv 2608.24384](https://arxiv.org/html/2608.24384v1)

### Inferences
- The gap between about 4-6 degrees (model-fitted, OpenCap family) and about 9-19 degrees (raw single-camera keypoints, ARKit) suggests that fitting a constrained body model over time to the keypoints, rather than reading angles off raw keypoints, accounts for much of the difference. OpenCap Monocular reaching 4.8 degrees from one phone supports that, with the caveat that it is a preprint on upright tasks.
- Every validated task found is upright and mostly lower-limb. Reported errors should not be assumed to transfer to a supine bench or a hinged row.

### Gaps
- Theia3D and Kinect / Azure Kinect results for resistance exercise were not retrieved in this session.
- No validity study found for any single-phone app on bench press, overhead press or rows against markers.
- The loaded-squat OpenCap RMSE values need the full thesis text.
