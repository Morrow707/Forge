# iPhone LiDAR and other single-phone routes to metric scale (as of December 2026)

Scope: one iPhone on a tripod or propped on the floor, subject 1.5-4 m away, nothing placed in the scene. All searches used generic terms only. "Unverified" marks claims from forums, community model cards or secondary blogs. Inferences are my arithmetic, not sourced facts.

## 1. LiDAR hardware and API facts by model (resolution, range, depth frame rate, formats, multi-cam, filtering, ARKit)

### Takeaway
What an app receives is never the raw laser returns: it is a dense map that Apple's neural network builds from roughly 100-600 sparse dToF dots plus the wide camera's colour image, at 256x192 / 60 Hz in ARKit or up to 320x240 streaming in AVFoundation, where the only format dump found shows depth capped at 30 fps under a 60 fps video format. No source found shows 120 fps video with depth on any model, and sources disagree on whether enabling depth caps video at 30 fps or just delivers depth on alternate frames.

### Cited Findings
**Hardware**
- LiDAR is Pro-only from iPhone 12 Pro onward; Apple's sample code lists "iPhone 12 Pro or later, iPad Pro 11-inch (3rd gen) or later, iPad Pro 12.9-inch (5th gen) or later" — [Apple: Capturing depth using the LiDAR camera](https://developer.apple.com/documentation/avfoundation/capturing-depth-using-the-lidar-camera)
- iPhone 12/13/14 Pro generation: community description is 64 VCSEL emitters multiplied 3x3 by a diffractive optic to 576 pulses, "interpolated with live RGB images to generate 256x192 depthMap 60 Hz" (forum poster, not Apple; unverified) — [Apple Developer Forums 812600](https://developer.apple.com/forums/thread/812600)
- iPhone 15 Pro: module rebuilt around an all-Sony dToF system; VCSEL has 112 independently addressed cavities giving an 8x14 dot pattern through a refractive lens (no diffractive optic); SPAD array 116 x 92 = 10,672 pixels at 10.1 µm pitch; emitter-receiver baseline 3.0 mm; estimated module cost $6.60 — [Yole Group, ISSW 2024 paper](https://www.imagesensors.org/Past%20Workshops/2024%20ISSW/Papers/R06.1.pdf)
- Same redesign: 940 nm-enhanced SPAD with on-board distance logic, active die area cut by more than a third, diffractive optics eliminated — [Yole Group, Dec 2023](https://www.yolegroup.com/yole-group-actuality/smartphone-3d-imaging-lives-on-in-the-iphone-15/)
- The 15 Pro sensor is the Sony IMX591 (0.01 MP), with "a smaller pixel array and resolution than its predecessor" — [TechInsights](https://www.techinsights.com/blog/iphone-15-pro-max-rear-lidar-camera-process-flow-analysis)
- A student with an IR camera counted about 111 dots on a 15 Pro against 576 on a 12 Pro; Apple's DTS engineer replied that these are proprietary details Apple does not disclose — [Apple Developer Forums 813071](https://developer.apple.com/forums/thread/813071)
- iPhone 16 Pro, 17 Pro and 18 Pro: still listed as "LiDAR Scanner"; no published teardown names a newer sensor after the 15 Pro; Apple's stated range is up to 5 m (2020 iPad Pro announcement) and Apple's Measure guidance is "best on objects 0.5 to 3 meters away" (secondary blog summarising Apple pages, Nov 2026; treat as secondary) — [nextstarsystems.com](https://nextstarsystems.com/blog/iphone-lidar-scanner-history/)
- Apple does not expose raw per-dot dToF data through any API (forum posters; Apple did not contradict) — [Apple Developer Forums 813071](https://developer.apple.com/forums/thread/813071)

**AVFoundation (`builtInLiDARDepthCamera`, iOS 15.4+)**
- The device pairs the rear wide camera with the LiDAR; video and depth are both in the wide camera's field of view; "all of its formats support depth data delivery"; video formats run from 640x480 to 4032x3024; streaming depth up to 320x240; photo depth 768x576; depth is produced by "fusing sparse output from the LiDAR Scanner with the color image ... using a machine learning model that outputs a dense depth map" — [WWDC22 session 110429](https://developer.apple.com/videos/play/wwdc2022/110429/)
- LiDAR depth is "absolute depth" with real-world scale; TrueDepth, Dual, Dual Wide and Triple cameras produce "relative, disparity-based depth" — [WWDC22 session 110429](https://developer.apple.com/videos/play/wwdc2022/110429/)
- Depth is filtered by default (noise reduction and hole filling); "computer vision apps should prefer non-filtered depth data"; with filtering off "the LiDAR Depth Camera excludes low confidence points" (`AVCaptureDepthDataOutput.isFilteringEnabled = false`) — [WWDC22 session 110429](https://developer.apple.com/videos/play/wwdc2022/110429/)
- Multi-cam: "Because the LiDAR Depth Camera uses the rear-facing wide-angle camera, the Telephoto and Ultra Wide cameras can be used in addition with an AVCaptureMultiCamSession" (no frame rates stated) — [WWDC22 session 110429](https://developer.apple.com/videos/play/wwdc2022/110429/)
- Allowed device combinations are read at run time from `AVCaptureDevice.DiscoverySession.supportedMultiCamDeviceSets` — [WWDC19 session 225](https://developer.apple.com/videos/play/wwdc2019/225/)
- Concrete format log, iPhone 15 Pro on iOS 17.5.1 (Apple's sample app): video `1920x1440, {1-60 fps}, fov 72.044, supports depth, supports multicam`; depth `'hdep' 320x240, {1-30 fps}, fov 74.597`; only DepthFloat16 offered. Same author reports depth actually refreshes at roughly 10 fps, that the map looks no sharper than a 32x24 grid upscaled 10x (his subjective judgement), and that the sensor sometimes freezes (keeps emitting the same frame with no error) after 30 s to several minutes while the phone runs hot — [zenn.dev, moutend, July 2024](https://zenn.dev/moutend/articles/552aa982f5cefb)
- Depth frame rate is not set independently: "depth needs to be delivered coincident with the video or at an even fraction of the video frame rate" (stated for the dual camera in 2017, same output class) — [WWDC17 session 507](https://developer.apple.com/videos/play/wwdc2017/507/)
- **Disagreement on fps.** (a) One developer reports that with the LiDAR depth camera "the LiDAR data is 30fps, even making the YUV data 30 fps" and asks, unanswered, whether 240 fps video with 30 fps LiDAR is possible — [Apple Developer Forums 747502](https://developer.apple.com/forums/thread/747502). (b) Another thread reports driving video at 60 fps and receiving depth on every alternate frame (from search summary; page fetch timed out, so unverified wording) — [Apple Developer Forums 742501](https://developer.apple.com/forums/thread/742501). (c) The format log above shows 60 fps video with a 30 fps depth ceiling — [zenn.dev](https://zenn.dev/moutend/articles/552aa982f5cefb)

**ARKit**
- `sceneDepth` is 256x192; WWDC20 "Explore ARKit 4" (quoted): colour image and LiDAR readings "are fused together using advanced machine learning algorithms to create a dense depth map"; "This operation runs at 60 times per second with the depth map available on every AR frame" — [zenn.dev, shu223 (quoting WWDC20)](https://zenn.dev/shu223/articles/arkit-lidar-depth)
- Measured on an iPhone 13 Pro: `sceneDepth` 256x192 at 60 FPS, 16.43 ± 0.60 ms inter-frame time — [Hamilton-Fletcher et al. 2024, IEEE OJEMB](https://pmc.ncbi.nlm.nih.gov/articles/PMC10939328/)
- `smoothedSceneDepth` is averaged across several frames to remove flicker (Apple's fog sample uses it by default) — [Apple: Creating a fog effect using scene depth](https://developer.apple.com/documentation/arkit/creating-a-fog-effect-using-scene-depth)
- Confidence map: same resolution as depth, values low/medium/high — [Apple: ARDepthData.confidenceMap](https://developer.apple.com/documentation/arkit/ardepthdata/confidencemap)
- ARKit world tracking on an iPhone 12 Pro offers a 1920x1080 @ 60 fps video format — [GitHub sample](https://github.com/gagson/LiDAR-plus-object-detection/blob/main/ViewController.swift)
- A developer write-up states ARKit "owns the wide camera and won't drive the ultra wide"; ultra-wide RGB plus LiDAR depth required dropping ARKit for `AVCaptureMultiCamSession` (single blog, unverified) — [stormej.me](https://www.stormej.me/work/fpv-labs)

### Inferences
- With 8x14 = 112 dots (15 Pro) across a roughly 60-70 degree field, dot spacing is about 5 degrees, i.e. roughly 25 cm between laser samples at 3 m. Everything between dots is the network's guess from the colour image.
- The 30 fps (or lower effective) depth cap means LiDAR cannot time a fast event; it is a per-take or slow-running ruler, with 60/120 fps video carrying the motion.
- `smoothedSceneDepth` and default AVFoundation filtering both add temporal averaging, so they lag a moving object; no source quantifies the lag in ms.

### Gaps
- No source found confirming or denying 120 fps video formats with `supportedDepthDataFormats` non-empty on any iPhone (12 Pro through 18 Pro). Must be read on-device from `device.formats`. The repo's own multi-camera probe (CLAUDE.md, 2026-12-17) records that 0.5x plus LiDAR ran together only at 60 fps on the test phone, and now logs `maxFpsWithDepth`; that is the authoritative answer once exported.
- No published frame-rate table for `AVCaptureMultiCamSession` with ultra-wide + LiDAR depth camera.
- No Apple statement of LiDAR accuracy, native sample rate, or dot count for any model; nothing published on 16/17/18 Pro modules.
- Lag of depth filtering / `smoothedSceneDepth` in milliseconds: not found.
- ARKit floor-plane height accuracy from a stationary phone: not found (see section 6 for moving-phone figures).

## 2. Published accuracy studies (1.5-4 m, surfaces, human body)

### Takeaway
On a flat, matte, large target near the image centre the fused depth is good to about 1-2 cm (or 1-2% reading short) out to 3-4 m; accuracy degrades with distance, at image edges, and badly on small or thin targets, and by 4 m foreground objects "melt" into the background. Body-measurement studies report errors of roughly 0.5-3 cm on lengths and girths, not millimetres.

### Cited Findings
- iPad Pro 2021 depth stream, chessboard target 1-5 m: bias is always negative (device reports the object closer than it is), grows roughly linearly, and stays within 1-2% of true distance; the model "stops being reliable at about 4 m" because the target melts into the wall; beyond 5 m values come from colour-only inference and "bear little relation to the real depths" — [Zea & Hanebeck 2022, KIT](https://doi.org/10.5445/ir/1000159135)
- Same study: depth values are quantized at 1/1024 m between 1 and 2 m (about 0.98 mm) and 1/512 m between 2 and 4 m — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- Same study, sphere fitting: accurate at about 1 m (15.5 cm radius estimated), inflating to 17.5 cm and then 20 cm by 2.3 m as the surface is flattened into the floor; Kinect 2 stayed about 5 mm (3%) high throughout — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- iPhone 13 Pro, white door, 30 readings each: mean absolute central-pixel error for AVFoundation LiDAR was 1.36 / 0.87 / 0.81 cm at 1 / 2 / 3 m; for ARKit `sceneDepth` 1.37 / 0.48 / 1.40 cm. At the left/right image edge errors rose to about 7-10 cm at 1 m, 9-19 cm at 2 m and 25-28 cm at 3 m for LiDAR, and 2-24 cm for ARKit — [Hamilton-Fletcher et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10939328/)
- iPad Pro 2020 metrology thesis: standard deviation under 0.5 cm across the effective 0.2-5 m range, but "the system seemed to smoothen features and produce false depth values to sharp edges"; quality "significantly affected by the enrichment of depth sensor observations with colour images"; raw data not accessible — [Järvenpää 2021, Aalto](https://aaltodoc.aalto.fi/handle/123456789/111784)
- Smartphone LiDAR noise (point-cloud app) vs distance: SD about 1.1 mm at 1 m, 2.5 mm at 1.5-2 m, 3.5 mm at 2.5 m, 5.7 mm at 3 m, with a marked increase beyond 2.5 m — [Catharia et al. 2023, Sensors](https://pmc.ncbi.nlm.nih.gov/articles/PMC9965470/)
- iPhone 12 Pro: maximum range up to 5 m; small objects measured with absolute accuracy of about ±1 cm; point density falls from 7,225 pts/m² at 25 cm to 150 pts/m² at 250 cm — [Luetzenburg et al. 2021, Scientific Reports](https://www.nature.com/articles/s41598-021-01763-9)
- iPhone 12 Pro vs 15 Pro, 15 objects (0.8-42.5 cm) at 0.01-3 m: overall RMSE 2.05 cm vs 2.06 cm; slight underestimation bias on both; distance had a significant effect (p < 0.001); the 15 Pro was better on small objects at close range "but worse at greater distances", attributed to sparser points; a survey-grade handheld scanner was ten times better; app and settings mattered more than model — [Erland & Gaulton 2026, Remote Sensing Letters](https://www.tandfonline.com/doi/full/10.1080/2150704X.2026.2720055)
- Cultural-heritage test: with the best app over 80% of points deviated less than 2 cm from reference — [Teppati Losè et al. 2022, Remote Sensing](https://www.mdpi.com/2072-4292/14/17/4157)
- Surface materials, 0.3-1 m panels vs terrestrial laser scanner: length differences of 0.5-3.2 cm depending on material (plywood best at 5 mm, canvas worst at 32 mm; the paper's text says "32cm" but its table shows 0.032 m) — [International Journal of Geoinformatics 2022](https://ijg.journals.publicknowledgeproject.org/index.php/journal/article/view/2259)
- Human body: LiDAR + scanning app vs criterion anthropometry in athletes gave RMSE 0.51-3.27 cm with systematic differences of about 2 cm (from search summary of the paper) — [Sports 2024, 12(4), 92](https://doi.org/10.3390/sports12040092)
- A systematic review of phone/tablet 3D scanners for anthropometry found "no clear consensus on their accuracy, reliability, or validity" (search summary) — [University of Antwerp repository](https://repository.uantwerpen.be/docman/irua/13b991motoMca)

### Inferences
- A 1-2% short-reading bias at 3 m is 3-6 cm of distance, which is a 1-2% scale error on anything measured at that distance: adequate as a scale ruler if it is that good on the day, but it is a bias, so averaging frames does not remove it.
- All studies used large flat or convex targets or walked scans. None measured a standing person at 1.5-4 m from a fixed phone, nor a thin bar.

### Gaps
- Vogt et al. 2021 was named in the brief but not retrieved; no figures from it are reported here.
- No peer-reviewed depth-error-versus-distance curve for iPhone 16/17/18 Pro.
- No study of LiDAR depth on dark clothing, skin, chrome bar or bumper plates at 2-4 m.

## 3. Failure modes (multipath, edges, reflectance, ML upsampling, autofocus intrinsics, per-session bias)

### Takeaway
The dominant failure for this use is not sensor noise but the neural upsampling: objects narrower than about 6% of the image width are not detected and are filled in from colour, edges get invented depths, and shiny surfaces trigger colour-only hallucination that is spatially smooth but changes drastically frame to frame. A barbell, a hand or a plate edge at 3 m sits below that size.

### Cited Findings
- "Very narrow objects will also fail to be detected, especially if their size is less than of about 6% of the image (i.e., 15 px for the depth image)", linked to dot spacing of about 24 dots/row or 11 px; where depth changes quickly "the ML interpolation system will fill in the gaps by 'guessing' which depths belong there based on data from the color image" — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- The system "acts by aggregating measurements into coherent surfaces and 'smoothing' out sudden changes in depth"; discrimination of depth discontinuities worsens with distance (a chessboard melts into the wall at 4 m); smoothed pixels usually carry confidence medium or low and can be filtered out — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- Invalid returns arise from "a reflective or bright material, a drastic change in depth, or the depth being outside of the operative range"; with the LiDAR covered the network produced a plausible but false scene (a rendered cube on a monitor placed at 2 m); "a shiny, reflective object somewhere in a scene (such as a laminated picture) can produce the same effect"; these reconstructed depths "lack temporal correlation, and thus, will change drastically between frames" — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- Values under 10 cm and over 5 m are marked low/medium confidence and are reconstructions — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- False depth at sharp edges and feature smoothing confirmed independently — [Järvenpää 2021](https://aaltodoc.aalto.fi/handle/123456789/111784)
- Off-centre pixels are far worse than centre pixels (centimetres at centre vs tens of centimetres at the edge at 3 m) — [Hamilton-Fletcher et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10939328/)
- Sensor can silently freeze, repeating one depth frame — [zenn.dev, moutend](https://zenn.dev/moutend/articles/552aa982f5cefb)
- Lens position matters to calibration: optical centre moves with OIS, gravity sag and the focus actuator ("springs to which an electrical current is applied"), and "very small errors in optical center position can result in large errors" — [WWDC17 session 507](https://developer.apple.com/videos/play/wwdc2017/507/)
- `AVDepthData.Accuracy` docs: an imprecise focal length at capture "introduces a scaling error in the z (depth) plane"; an imprecise optical centre gives an offset error — [Apple docs mirror: AVDepthData.Accuracy](https://apple-docs.everest.mt/docs/avfoundation/avdepthdata/accuracy/)
- Depth and disparity maps are delivered non-rectilinear (warped to match the lens); to correlate points in 3D they must be rectified with `cameraCalibrationData` — [Apple docs mirror: AVDepthData](https://apple-docs.everest.mt/docs/avfoundation/avdepthdata/)

### Inferences
- At 3 m, 6% of a roughly 3.5-4 m wide view is about 21-25 cm. A 28-50 mm bar, a wrist or a 45 cm plate seen edge-on is below it; a face-on 45 cm plate or a torso is above it. So depth sampled "at the hands" or "at the bar" is really the depth of whatever large surface the network associates with those pixels (torso, rack, wall), and can jump between them frame to frame. Sample the torso or the floor at the feet, use only high-confidence pixels, and take a median over a patch and over frames.
- Per-take bias is expected: the same phone set down slightly differently changes which surfaces the sparse dots hit and what the network infers, so take-to-take scatter of several percent at a small target is consistent with the literature rather than a defect in the app.
- Keep the measurement pixel near the image centre; edge readings are an order of magnitude worse.

### Gaps
- No quantitative study of multipath (floor bounce) on iPhone LiDAR was found; listed as a known dToF effect without an iPhone-specific figure.
- No measurement of how much intrinsics change with focus position on recent iPhones (focus breathing) was found.

## 4. Distance from one floor reading plus pitch/gravity (ground-plane geometry); intrinsics and distortion on the 0.5x ultra-wide

### Takeaway
Ground-plane ranging is viable from a tripod (about 4-6% distance error per degree of tilt error at 2-3 m with the lens near 1 m) and unusable from a floor-propped phone (tens of percent per degree, and percent-level lens-height errors become percent-level scale errors). On the ultra-wide, the pixel-to-ray mapping must use delivered intrinsics plus the distortion table, and the field of view changes when geometric distortion correction is on.

### Cited Findings
- `AVCameraCalibrationData` provides a 3x3 intrinsic matrix (pixel focal length and optical centre) expressed at reference dimensions (usually full sensor), an extrinsic matrix, `lensDistortionCenter`, and `lensDistortionLookupTable` with its inverse; Apple ships a reference rectification routine in `AVCameraCalibrationData.h`; the distortion centre "is frequently different from the optical center" — [WWDC17 session 507](https://developer.apple.com/videos/play/wwdc2017/507/)
- Geometric distortion correction (GDC) on very wide cameras "lessens the fisheye effect ... at the cost of losing a small amount of vertical and horizontal field of view"; the corrected image is upscaled; the smaller field is reported by `geometricDistortionCorrectedVideoFieldOfView`; RAW photos never have GDC — [AVCaptureDevice.h, iOS 13 SDK](https://github.com/xybp888/iOS-SDKs/blob/master/iPhoneOS13.0.sdk/System/Library/Frameworks/AVFoundation.framework/Headers/AVCaptureDevice.h)
- Developers have hit intrinsics from `AVDepthData` that do not match the video stream's resolution (a factor of about 2.2 between two matrices for a 1920x1080 stream), i.e. the reference dimensions must be rescaled — [Stack Overflow 76962620](https://stackoverflow.com/questions/76962620/how-to-relate-intrinsics-and-distortion-from-avdepthdata-to-the-current-video-st)
- ARKit height estimation (walked scan): tables and ceiling within ±1.2 cm of tape measurement; detected plane extents overestimated by more than 5 cm — [Larsson & Runesson, Linköping thesis](https://liu.diva-portal.org/smash/get/diva2:1575514/FULLTEXT01.pdf)

### Inferences
- Geometry: floor point at horizontal distance D seen from lens height h at depression angle θ gives D = h / tan θ. So δD/D = δh/h (lens-height error passes straight through) and δD = (h² + D²)/h · δθ.
  - h = 1.0 m, D = 3 m: 10 m/rad = 17.5 cm per degree = 5.8% per degree.
  - h = 1.2 m, D = 2 m: 4.5 m/rad = 7.9 cm per degree = 4.0% per degree.
  - h = 0.10 m (propped on the floor), D = 3 m: 90 m/rad = 157 cm per degree = 52% per degree. Not usable; and a 1 cm lens-height error is already 10%.
- For 1% scale at 3 m from a 1 m tripod, total angular error (gravity vector + pixel-to-ray + where the feet actually touch) must stay under about 0.17 degrees. On a 1920-wide ultra-wide frame one pixel is roughly 0.06-0.08 degrees near the centre, so a 2-3 px error in the foot-contact row alone uses the budget.
- Measuring lens height from a LiDAR floor patch rather than assuming it removes the "set down differently each take" problem, but a floor patch seen at a grazing angle is exactly where LiDAR is weakest (edge of frame, low return); use the nearest high-confidence floor, and fit a plane over many pixels and frames.
- The person's distance is the foot contact distance; hands and bar are nearer or farther by up to an arm or half a bar length, which is a separate correction (see section 5).

### Gaps
- No published accuracy figure for the iPhone's gravity vector (CoreMotion attitude) when static, in degrees.
- No published accuracy for ARKit floor-plane estimation from a stationary phone.
- No source giving ultra-wide residual distortion after GDC in pixels.

## 5. Alternatives for metric scale

### Takeaway
Ranked for this setup: a face-on known-size plate (about 1-2% when boxed tightly and in the plane of motion), LiDAR on a large surface (1-2%), ground-plane from a tripod (about 5% per degree), stature (limited by posture and landmark placement), gravity/flight time (fps-limited, and not valid for box jumps), monocular metric networks (about 10% scale error per image with 8-9% outright failures at best), and stereo/VIO (not metric or not available from a static phone).

### Cited Findings
**Known-size object (450 mm plate)**
- Plate diameter (0.45 m) as the scale reference, camera orthogonal to the sagittal plane at 20 m with a telephoto lens: bias −0.001 to 0.001 m in displacement and −0.034 to −0.005 m/s in velocity against 3D motion capture (ICC 0.971-0.999) — [Nagao & Yamashita 2022, PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0263224)
- A commercial camera app that tracks 450 mm plates, phones at 0, ±10, ±20 degrees: range-of-motion mean bias under 1 cm for squat but limits of agreement −5.45 to +4.94 cm (squat) and −5.80 to +3.55 cm (bench); mean velocity overestimated by 0.09-0.13 m/s (squat) and 0.06-0.09 m/s (bench), growing with speed; error grew as the camera moved off perpendicular — [Trowell et al. 2024, PeerJ](https://peerj.com/articles/17789/)
- Same app vs a linear position transducer: squat velocity agreement good (CCC 0.981-0.993), bench and deadlift poor to moderate (CCC 0.866-0.946), displacement poor in all lifts (CCC < 0.768), deadlift displacement CV 27% — [AUT repository](https://openrepository.aut.ac.nz/server/api/core/bitstreams/5344904a-b73d-4d16-aa1d-0f533319f3b4/content)
- Plate-shape tracking app vs motion capture on the snatch: r = 0.729-0.902 with small significant biases in peak vertical and forward displacement — [Balsalobre-Fernández et al. 2020](https://doi.org/10.1080/02640414.2020.1729453)
- 2026 systematic review of phone velocity apps: single-plane tracking cannot separate fore-aft from vertical motion; parallax from pitch and yaw distorts position; pixel-scaling errors add further error — [Tanira Puppyn & Brughelli 2026](https://doi.org/10.1177/17479541261447622)

**Gravity / flight time**
- Flight-time technical error by frame rate: 3.4 ms (1.4% of jump height) at 120 Hz, 1.8 ms (0.7%) at 240 Hz, 1.2 ms at 480 Hz, 0.8 ms at 1000 Hz; 120 Hz error judged "substantial", 240 Hz and above negligible — [Pueo et al. 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC10108745/)
- 240 fps phone app vs force plate: flight time under by 2.2 ms, height under by 0.3 cm, limits of agreement −1.1 to +0.5 cm; one frame at 240 fps is 4.17 ms and two boundaries can give up to 8.33 ms — [Yamashita et al. 2026](https://www.mdpi.com/2673-7078/6/4/109)
- 240 Hz phone app vs force plate, 183 jumps: mean bias 0.9 cm, typical error 1.4 cm, r = 0.96 — [Driller et al. 2017](https://doi.org/10.1177/1747954117727846)
- Another phone app read flight times 3-6% shorter than the force plate — [Vieira et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8439681/)

**Monocular metric depth networks**
- Depth Pro: zero-shot metric depth at 2.25 MP in 0.3 s on a V100 GPU — [Apple ML Research](https://machinelearning.apple.com/research/depth-pro)
- Depth Pro paper, δ1 (share of pixels within 25%): Sun-RGBD 89.0, ETH3D 41.5, Middlebury 60.5; Metric3D v2 75.6 / 87.7 / 29.9; UniDepth 95.8 / 25.3 / 31.9; Depth Anything v2 72.4 / 36.3 / 37.2. AbsRel on Sun-RGBD (indoor): UniDepth 0.087, Depth Pro 0.113, Metric3D v2 0.156, Depth Anything v2 0.182 — [Depth Pro, arXiv 2410.02073](https://arxiv.org/html/2410.02073)
- Nov 2026 benchmark over 7 real datasets (4,406 images), with true intrinsics: Depth Anything 3 Metric δ1 0.865, Rel 0.128, failure rate 9.0%, absolute scale error (|ln s|) 0.096; MoGe-2 0.877 / 0.136 / 8.1% / 0.094; Depth Pro 2 0.885 / 0.166 / 7.7% / 0.097; Metric3D v2 0.739 / 0.183 / 23.1% / 0.140; original Depth Pro 0.661 / 0.224 / 31.4% / 0.250. Structure (shape after scale alignment) is far better: Rel 0.045-0.079. Title conclusion: models "still fail in everyday scenes, mostly on scale" — [arXiv 2611.20518](https://arxiv.org/html/2611.20518)
- Oct 2026 edge benchmark (Middlebury, 1.3-7.6 m): "No monocular model is close to metric accuracy"; best raw AbsRel 12.0% (Depth Pro with true focal) and 12.3% (Depth Anything 3 Metric-L); only 29-31% of pixels within 5% of truth; Depth Anything V2 30-32%; UniDepth V2 20-26%; Metric3D v2 57-60%. With oracle per-image scale: MoGe-2-L 3.8%, Depth Pro 4.7%, DA3 6.0%. Larger input did not help any model. TensorRT FP16 time on Jetson AGX Orin: Depth Anything V2-S 11.5 ms, DA3 Metric 33 ms, UniDepth V2-S 42 ms, MoGe-2 73-212 ms, Depth Pro 803 ms — [arXiv 2610.27199](https://arxiv.org/html/2610.27199)
- Metric3D v2 own numbers: NYUv2 AbsRel 0.063-0.084 at 5-11.6 fps on a desktop GPU — [arXiv 2404.15506](https://arxiv.org/html/2404.15506v4)
- On-device: Apple publishes Core ML packages for Depth Pro 2 under a research-only licence (search summary; check licence text before any use) — [Hugging Face apple/DepthPro2-coreml](https://huggingface.co/apple/DepthPro2-coreml). A community conversion claims 384x512 input at about 38.75 ms (25.8 fps) on an iPhone 17 Pro Neural Engine (unverified model card) — [Hugging Face twn39/DepthPro2-B-CoreML](https://huggingface.co/twn39/DepthPro2-B-CoreML)
- On an iPhone 13 Pro a Core ML monocular depth app erred 1.66 / 6.22 / 5.18 cm at 1 / 2 / 3 m at image centre and 41 cm on average at the periphery, vs about 1 cm for LiDAR — [Hamilton-Fletcher et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10939328/)
- Sparse-LiDAR-prompted monocular depth is an active line: one method takes iPhone 192x256 LiDAR as a prompt to produce 4K metric depth — [Prompt Depth Anything, arXiv 2412.14015](https://arxiv.org/abs/2412.14015)

**ARKit world tracking / VIO**
- ARKit final drift over walked paths: 0.09 m over 50 m, 0.02 m over 69 m, 0.26 m over 59 m indoors; 0.14-0.79 m over 84-145 m corridors — [Kim et al. 2022, Sensors](https://pmc.ncbi.nlm.nih.gov/articles/PMC9785098/)
- In a large dynamic industrial hall AR systems accumulated about 17 m per 120 m "with a scaling error of up to 14.4 cm/m" — [Feigl et al. 2020](https://doi.org/10.5220/0008989903070318)
- ARKit point-to-point measurements of 10-100 cm at 1-2 m: average accuracy about 97.5% (LiDAR iPad best) — [Maneli & Isafiade 2023, IEEE Access](https://doi.org/10.1109/access.2023.3242238)

**Stereo from dual rear cameras**
- Dual, Dual Wide and Triple cameras give relative disparity-based depth, not absolute — [WWDC22 session 110429](https://developer.apple.com/videos/play/wwdc2022/110429/)
- Dual-camera depth: "An individual point isn't a good estimate of real-world distance" (`AVDepthData.Accuracy.relative`), units 1/m — [Apple docs mirror: Capturing photos with depth](https://apple-docs.everest.mt/docs/avfoundation/capturing-photos-with-depth/)
- Why: a mis-known optical centre shifts every disparity by a constant; the error is undetectable; streaming dual-camera depth was 320x240 at a maximum of 24 fps, dropping to 15 fps under 30 fps video (2017 hardware) — [WWDC17 session 507](https://developer.apple.com/videos/play/wwdc2017/507/)
- Dual Wide measures disparity between ultra-wide and wide; a developer found `isDepthDataDeliverySupported` false on an iPad Pro with it — [AVCaptureDevice.h](https://github.com/xybp888/iOS-SDKs/blob/master/iPhoneOS13.0.sdk/System/Library/Frameworks/AVFoundation.framework/Headers/AVCaptureDevice.h); [Apple Developer Forums 756719](https://developer.apple.com/forums/thread/756719)

### Inferences
- Plate error budget. Scale = 0.45 m / diameter in px, so relative error = pixel error / diameter. At 3 m the plate spans about 210 px on a 1x 1080p frame (fx about 1,390 px) and about 105 px on 0.5x (fx about 700 px): a 2 px boxing error is 1% and 1.9% respectively; a 5% oversized box is 5%. Use the long axis of the fitted ellipse, which stays close to the true diameter under yaw. The larger term is depth offset: scale holds only in the plate's own plane. A plate 0.5-1 m nearer the lens than the tracked point (bar end vs body midline, or an oblique view) at 3 m is a 17-33% scale difference, which must be corrected by the depth ratio. This matches the wide limits of agreement (about ±5 cm) reported once cameras leave perpendicular.
- Flight time: h = g·t²/8, so δh/h = 2·δt/t. For a 0.5 s flight, one frame of error is 3.3% of t at 60 fps (6.7% of height), 1.7% at 120 fps (3.3%), 0.8% at 240 fps (1.7%). Flight-time height is only a scale check for jumps that land at takeoff height; it cannot calibrate a box jump or any lift.
- Stature: usable only where the nose-to-ankle span is an upright stature, and inherits landmark error at both ends; no study quantifying pose-landmark stature as a scale ruler was retrieved.
- Monocular networks: a per-image scale error of about 10% (|ln s| near 0.095) with an 8-9% failure rate is worse than every physical ruler above, but their shape (Rel 0.04-0.08 after alignment) is good. The sensible use is relative depth between body parts and bar (the depth-offset correction), anchored to scale by LiDAR, plate or floor, not as a scale source.
- VIO scale needs camera motion; a tripod phone has no baseline, so ARKit's scale on a static phone comes from LiDAR (if present) rather than from odometry. Not a separate witness in this setup.
- Dual-wide stereo: baseline about 1-2 cm, relative accuracy only, low fps; not a metric source at 2-4 m.

### Gaps
- No free-fall / projectile-based scale recovery study for a phone camera was retrieved.
- No independent, peer-reviewed on-iPhone latency for Depth Anything V2/3, MoGe-2, UniDepth V2 or Metric3D v2; Jetson figures are the nearest proxy.
- Current dual-wide depth resolution, fps and range on 2024-2026 iPhones: not found.
- Depth Pro 2 licence terms not read directly.

## 6. Cross-checking one depth source against another and deciding which to trust

### Takeaway
No source gives a ready rule; the literature supports a specific pattern: trust a ruler in proportion to the size and confidence of the surface it measured, treat LiDAR and any 3D-pose depth as correlated when both come from the same fused map, and use independent physical constraints (known plate, floor geometry, gravity) as the tie-breakers.

### Cited Findings
- LiDAR depth carries a per-pixel confidence; smoothed or invented pixels are usually medium/low and "allow them to be filtered out" — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- Unfiltered AVFoundation depth excludes low-confidence points — [WWDC22 session 110429](https://developer.apple.com/videos/play/wwdc2022/110429/)
- LiDAR bias has a consistent sign (reads short, 1-2%) on good targets — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- Hallucinated (colour-only) depth is spatially coherent but temporally unstable — [Zea & Hanebeck 2022](https://doi.org/10.5445/ir/1000159135)
- Centre-pixel LiDAR and ARKit depth agree with tape to about 1 cm at 1-3 m; edge pixels do not — [Hamilton-Fletcher et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10939328/)
- Monocular networks' errors are "mostly on scale" while structure is good — [arXiv 2611.20518](https://arxiv.org/html/2611.20518)
- Known-plate scaling is accurate when perpendicular and degrades with angle — [Nagao & Yamashita 2022](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0263224); [Trowell et al. 2024](https://peerj.com/articles/17789/)

### Inferences
- Independence map: (LiDAR depth at any pixel, anything computed by multiplying LiDAR floor distance by a pose-depth ratio) are one witness. (Plate diameter in px + intrinsics), (floor geometry from gravity + intrinsics + lens height), (flight time + gravity) are each independent of LiDAR and of each other except through intrinsics. Agreement between two members of the same family is not corroboration.
- Checks that need no ground truth:
  1. Temporal stability of the LiDAR reading on the sampled patch over 0.5-1 s (hallucinated depth jitters; real returns do not).
  2. Confidence = high and patch size above the 6%-of-width floor.
  3. Plate consistency: LiDAR distance at the plate x plate pixel diameter / fx should equal 0.45 m; the ratio is a direct, unit-free test of both, and is only valid when the plate is face-on and large enough.
  4. Floor consistency: LiDAR range to the floor at the feet vs h / tan θ from gravity.
  5. Stature consistency: implied athlete height from the chosen scale vs the height on file, only in upright postures.
  6. Expect LiDAR to read 1-2% short; a ruler that disagrees with LiDAR by a few percent in the long direction is not thereby wrong.
- Decision order suggested by the evidence: large face-on plate in the plane of motion > LiDAR on torso/floor near image centre > tripod ground-plane > stature > monocular network. Demote any source whose sampled surface is small, thin, shiny, at the frame edge, or beyond about 4 m.
- Because every source has a take-specific bias, record all candidate scales per take and judge against a reference sensor across many takes rather than tuning on one.

### Gaps
- No published fusion rule or validation for combining phone LiDAR with a known-size object or ground-plane geometry in a sports setting.
- No data on how often the plate-consistency ratio would pass at 2-4 m on current iPhones.
