import Foundation
import AVFoundation
import CoreMedia
import CoreVideo
import CoreImage
import CoreML
import CoreMotion
import Vision
import UIKit
import Capacitor

// The AVFoundation + Vision tracking pipeline that replaced ARKit on iOS -- a long on-device
// investigation found ARKit's captured pixel data was genuinely, unfixably out of focus, with
// no public API to control focus/zoom/lens selection at all. ArCameraPreviewPlugin.swift, its
// ArImplementTracker.swift, and the ar-*-tracker-dialog.tsx/ar-*-capture-dialog.tsx files it
// powered have since been deleted outright, once this pipeline (and the AV/Vision-based
// goniometer and overhead-squat capture dialogs built on top of it afterward) covered
// everything they did -- not kept around as a fallback. Historical comments elsewhere in this
// file that still compare against "ArCameraPreviewPlugin.swift's own comment" are referring to
// that now-removed file's reasoning, not a file still present in this target.
//
// Phase 1 proved the camera side: a plain AVCaptureSession (the same foundation the stock
// Camera app uses) gives real zoom, real lens switching, and real autofocus/exposure that
// ARKit's ARSession never exposed a public API for. Phase 2 (analyzeRecording, below) adds
// Vision body-pose detection run OFFLINE against a recording already on disk -- not a live
// sample-buffer delegate -- see this file's own comment on record-first/analyze-later for why:
// running VNDetectHumanBodyPoseRequest live against a 60fps 4K feed would thermally throttle
// an older device the same way live ARKit inference risked.
//
// Positioned behind the WebView the same way ArCameraPreviewPlugin's ARSCNView used to be (see
// this file's own comment on webView.isOpaque / insertSubview(belowSubview:)) -- the JS side
// punches a transparent hole in its own DOM at whatever rect its video container occupies, and
// this plugin's AVCaptureVideoPreviewLayer renders behind that hole.
//
// Records to disk via AVCaptureMovieFileOutput -- AVFoundation's own native movie writer, not
// the hand-rolled AVAssetWriter-per-frame loop the old ARKit plugin had to build for
// ARFrame.capturedImage. Record-first, analyze-later: Vision processing against the recorded
// clip runs offline afterward (Phase 2+), not live against the capture session, to avoid
// thermally throttling an older device the way live 60fps ML inference against a 4K feed
// would (this app already has direct on-device proof thermal state is a real, measurable
// variable -- see the AR camera diagnostic work that motivated this whole rewrite).
@objc(AvBodyTrackingPlugin)
public class AvBodyTrackingPlugin: CAPPlugin, CAPBridgedPlugin, AVCaptureFileOutputRecordingDelegate,
    AVCaptureVideoDataOutputSampleBufferDelegate {
    public let identifier = "AvBodyTrackingPlugin"
    public let jsName = "AvBodyTracking"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestCameraPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateRect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listLenses", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selectLens", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setZoom", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFocusPoint", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "compressForUpload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "analyzeRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelAnalysis", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getDiagnosticLog", returnType: CAPPluginReturnPromise)
    ]

    // Same buffered-log pattern as ArCameraPreviewPlugin.swift's diagLogBuffer -- see its own
    // comment on why polling getDiagnosticLog() beats relying on a live event alone.
    private var diagLogBuffer: [String] = []
    private func logDiag(_ message: String) {
        diagLogBuffer.append(message)
        notifyListeners("diagnosticLog", data: ["message": message])
    }

    @objc func getDiagnosticLog(_ call: CAPPluginCall) {
        call.resolve(["log": diagLogBuffer])
    }

    // Fires every second while the session is running, logging what the physical camera is
    // actually doing right now -- lens focus position (0=closest, 1=infinity), whether AF/AE/AWB
    // are actively hunting or have settled, ISO, exposure duration, zoom. The one-shot
    // start-of-session log lines (activeFormat, focus mode) only ever say what was REQUESTED;
    // this is the only way to see whether the lens actually moved/settled somewhere reasonable
    // afterward, or is stuck -- exactly the "is it really stuck at macro" question no static log
    // line can answer. Started right after session.startRunning() resolves, invalidated in stop().
    private var telemetryTimer: Timer?
    private func startTelemetryTimer(for device: AVCaptureDevice) {
        telemetryTimer?.invalidate()
        telemetryTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            let lensPos = String(format: "%.2f", device.lensPosition)
            let iso = String(format: "%.0f", device.iso)
            let expMs = String(format: "%.1f", CMTimeGetSeconds(device.exposureDuration) * 1000)
            self.logDiag(
                "cam: lens=\(lensPos) iso=\(iso) exp=\(expMs)ms zoom=\(String(format: "%.2f", device.videoZoomFactor)) "
                    + "adjustingFocus=\(device.isAdjustingFocus) adjustingExposure=\(device.isAdjustingExposure) "
                    + "adjustingWB=\(device.isAdjustingWhiteBalance)"
            )
        }
    }

    private var session: AVCaptureSession?
    private var previewLayerView: UIView?
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var currentInput: AVCaptureDeviceInput?
    private var movieOutput: AVCaptureMovieFileOutput?
    // PHASE 5B: THE SAME ANALYSIS, WHILE THE ATHLETE IS STILL LIFTING.
    //
    // A second output on the same session, running alongside movieOutput rather than instead of
    // it -- the recording still comes from AVCaptureMovieFileOutput, which is the thing that
    // must not break. This one only feeds processFrame, so by the time stopRecording returns the
    // trace already exists and analyzeRecording can resolve without re-reading the file.
    private var videoDataOutput: AVCaptureVideoDataOutput?
    // Its own queue, never sessionQueue (camera setup) and never main (the web view). Serial, so
    // one take's AvFrameRunState is only ever touched from here -- which is what lets that class
    // be plain mutable state with no locking of its own.
    private static let liveAnalysisQueue = DispatchQueue(label: "com.forge.avbodytracking.live")
    // Read and written ONLY on liveAnalysisQueue. Everything outside goes through async/sync on
    // that queue rather than touching it directly.
    private var liveRun: AvLiveAnalysisRun?
    // THE COACH'S COPY IS WRITTEN WHILE THE ATHLETE LIFTS, NOT AFTER.
    //
    // compressForUpload re-encoded the finished 1080p120 movie to 720p after every take -- a
    // full second pass over the file, on a phone that had just spent the take recording it.
    // Scott, 2026-09-28: "why isn't it processing and then saving? ... you've already said it's
    // possible to start processing and saving as the video is still recording." It is: the same
    // data output that feeds live analysis hands every frame to this writer too, which encodes
    // one frame in four at 720p as they arrive. When stopRecording resolves, the upload file
    // already exists. Touched only on liveAnalysisQueue, like liveRun.
    private var uploadCopyWriter: AvUploadCopyWriter?
    // Set on main by the writer's finish, read by the recording delegate. Nil when the copy
    // could not be made, in which case the JS side falls back to compressForUpload exactly as
    // before -- the copy is an optimisation, never a step the save depends on.
    private var pendingUploadCopy: (url: URL, bytes: Int)?
    // What the last upload copy managed, read into trackingDiagnostics.videoAsset by whichever
    // analysis path runs next. Written on liveAnalysisQueue as the writer finishes; nil until a
    // take has produced one. Measured only -- nothing reads it to decide anything (Rule #1).
    private var lastUploadCopyTelemetry: [String: Any]?
    private var stopWaitGroup: DispatchGroup?
    // WHY THE LAST TAKE FELL BACK TO THE FILE READ. Every capture in the 2026-09-28 export ran
    // the file path and nothing on the report said why, so the gate could not be tuned. Set by
    // liveAnalysisResult, reported on the file path's result as liveFallbackReason.
    // Whether the take asked for a live trace at all, read back where the file path builds its
    // result -- that dictionary is assembled inside runPoseAnalysis, outside the scope
    // analyzeRecording decided this in.
    private var lastLiveAttempted = false
    // See AvLiveFrameScaler. Owned by the plugin, used only on liveAnalysisQueue.
    private let liveFrameScaler = AvLiveFrameScaler(maxDimension: AvBodyTrackingPlugin.analysisDecodeMaxDimension)
    // HOW THE PHONE WAS HELD, from the accelerometer, sampled for the length of the recording.
    // Not a floor detector: Vision has none, and a floor line in the image would carry no
    // scale anyway. The tilt is the thing a floor would have told us, and the phone knows it
    // directly. Recorded into the take's diagnostics; nothing corrects for it yet. See
    // docs/camera-tracking-notes.md, 2026-09-28.
    private let motionManager = CMMotionManager()
    private let motionQueue = OperationQueue()
    private var gravitySamples: [CMAcceleration] = []
    /// The raw accelerometer beside the fused gravity, and the level reading in full for the export.
    private var rawAccelSamples: [CMAcceleration] = []
    private var pendingCameraTiltDetail: [String: Double]?
    private let gravityLock = NSLock()
    private var lastLiveFallbackReason: String?
    private var lastLiveCoverage: Double?
    private var lastLiveDropRate: Double?
    // Both feeders decode to the same budget, or they are two different measurements and a
    // calibration run describes whichever one happened to produce the take.
    private static let analysisDecodeMaxDimension: CGFloat = 1280
    // The coach's copy is for watching a lift back, not for measuring one -- 30fps is smooth to
    // the eye and keeps the upload small. The capture stays at whatever rate the session chose
    // (120 on this phone) and the movie file keeps every frame of it; only this copy is thinned.
    private static let uploadCopyTargetFrameRate: Double = 30

    // LIVE ANALYSIS IS OFF, AND THE CAMERA COMES FIRST.
    //
    // Build 510 force-closed the app the moment somebody tapped Record. Phase 5b adds a second
    // output to the same capture session and sets videoSettings on it, and one of those is the
    // difference between a working camera and no camera -- the session now carries an
    // AVCaptureVideoDataOutput alongside the movie output, and its videoSettings ask
    // AVFoundation to scale buffers with kCVPixelBufferWidthKey/HeightKey, which raises an
    // Objective-C exception rather than returning an error if the shape is not one the output
    // supports. A raised exception in AVFoundation is not catchable from Swift; it terminates
    // the process, which is exactly what an athlete sees as the app force-closing.
    //
    // RESOLVED 2026-09-22, and the remaining uncertainty is instrumented rather than guessed.
    //
    // Of the two candidates, only ONE is documented to raise: AVCaptureVideoDataOutput accepts
    // kCVPixelBufferWidthKey/HeightKey only for sizes the source can deliver and raises
    // NSInvalidArgumentException otherwise. Adding the output itself cannot crash -- it is
    // guarded by canAddOutput, which returns false rather than throwing when a second output
    // will not fit alongside the movie output at 120fps. So the size keys are gone (see
    // applyLiveAnalysisBufferSize) and the output stays.
    //
    // That is reasoning, not proof, and the last four round trips on this file came from acting
    // on reasoning. So every step of the live-path setup now drops a breadcrumb into
    // UserDefaults BEFORE it runs and clears it after the camera is up. A crash leaves the last
    // breadcrumb behind, and the next launch reports it -- so one more force-close produces the
    // name of the line that did it instead of another hypothesis. See liveSetupBreadcrumb.
    //
    // The older note, kept because it is the reasoning this replaced: the whole path was
    // session goes back to exactly the shape it had in build 498, which filmed fine. Analysis
    // returns to running after the take, which is slower and works.
    //
    // Turning this back on needs evidence, not a hunch: the data output added with NO
    // videoSettings at all first, confirmed on a device, and only then the scaling.
    // BACK ON, with the one line that crashed it removed rather than the whole path disabled.
    // See applyLiveAnalysisBufferSize for what actually raised. Scott, 2026-09-22: "it should
    // start processing and saving right when the player hits record, not when it's done, it's
    // possible, make it work."
    private static let liveAnalysisEnabled = true

    /// WHERE THE CAMERA GOT TO BEFORE IT DIED.
    ///
    /// An AVFoundation exception terminates the process, so logDiag's in-memory buffer goes with
    /// it and the athlete reports "it force-closed" with nothing to read. A breadcrumb survives,
    /// because UserDefaults is written before the risky call and the crash cannot unwrite it.
    /// Cleared once the session is running; anything left over is reported on the next launch.
    private static let liveSetupBreadcrumbKey = "forge.liveSetup.lastStep"

    private func liveSetupBreadcrumb(_ step: String) {
        UserDefaults.standard.set(step, forKey: Self.liveSetupBreadcrumbKey)
        UserDefaults.standard.synchronize()
    }

    private func clearLiveSetupBreadcrumb() {
        UserDefaults.standard.removeObject(forKey: Self.liveSetupBreadcrumbKey)
    }

    /// Read once per start and logged, so a previous run's fatal step shows up in the diagnostics
    /// the athlete can screenshot rather than only in a crash report nobody collects.
    private func reportPreviousLiveSetupCrash() {
        guard let step = UserDefaults.standard.string(forKey: Self.liveSetupBreadcrumbKey) else { return }
        logDiag("PREVIOUS LAUNCH DIED DURING LIVE SETUP AT: \(step)")
        clearLiveSetupBreadcrumb()
    }
    // What applyHighestFrameRate actually settled on. Read by analyzeRecording to pick a
    // sampling stride, so raising the capture rate cannot silently double the analysis wait.
    private var activeCaptureFrameRate: Double = 60
    private var recordingCall: CAPPluginCall?
    // Set when stop() tears the session down with a recording still finalizing. The delegate
    // below deletes the resulting file instead of leaving it on disk with nobody to claim it.
    private var discardFinishedRecording = false
    private var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid

    // Session configuration/startRunning happens off the main thread -- startRunning() in
    // particular is a blocking call Apple's own docs warn can take noticeable time, and
    // nothing here needs it to be synchronous with the UI work in continueStart.
    private static let sessionQueue = DispatchQueue(label: "com.forge.avbodytracking.session")
    // Separate from sessionQueue -- Phase 2's frame-by-frame Vision analysis can run at the
    // same time a new preview session is starting for the next set, and shouldn't contend
    // with (or block) camera setup. `var`, not `let`: see analyzeRecording's own watchdog
    // comment on why a permanently stuck call here can force this to be swapped out for a
    // fresh queue rather than jamming every future recording's analysis forever. Every read
    // or write of this property goes through analysisQueueLock.
    private static var analysisQueue = DispatchQueue(label: "com.forge.avbodytracking.analysis")
    private static let analysisQueueLock = NSLock()
    private var analysisBackgroundTaskID: UIBackgroundTaskIdentifier = .invalid
    // Checked once per frame inside runPoseAnalysis's while loop -- real cancellation, not
    // just the JS side hiding its own spinner while the native loop keeps running to
    // completion regardless. Reset at the start of every new analyzeRecording call so a
    // stale cancellation from a previous (already-finished) analysis can't immediately
    // abort the next one. NOTE: this flag alone can't interrupt a hang that happens BEFORE
    // the loop starts (asset loading, AVAssetReader init/startReading) -- see
    // currentAnalysisCancelNow below for the mechanism that actually covers that case.
    private var analysisCancelled = false
    // Lets cancelAnalysis() force the CURRENTLY PENDING analyzeRecording call to fail
    // immediately, instead of only setting analysisCancelled above (which runPoseAnalysis
    // only checks once its read loop has already started) and otherwise leaving the JS side's
    // "Analyzing recording" spinner waiting on a promise that won't resolve until the
    // watchdog's own much longer timeout. Set at the start of every analyzeRecording call,
    // cleared (via settle's own guard, see there) the moment that call actually finishes one
    // way or another.
    private var currentAnalysisCancelNow: (() -> Void)?

    // Phase 5: object/implement tracking (bar path, thrown ball) -- see AvImplementTracker's
    // own comment for why this runs entirely in pixel space with no live meters conversion,
    // unlike ArImplementTracker.swift's ARKit port. One CIContext shared across the whole
    // analysis run (Apple's own guidance: expensive to create, cheap to reuse) rather than one
    // per frame. Left/right are independent instances, same one-tracker-per-hand pattern
    // ArCameraPreviewPlugin.swift's own leftImplementTracker/rightImplementTracker already
    // establish -- a caller tracking a single implement (a thrown medicine ball, not a
    // two-handed bar) just uses the left instance alone and ignores the right.
    private let implementCIContext = CIContext(options: [.useSoftwareRenderer: false])
    private var leftImplementTracker = AvImplementTracker()
    private var rightImplementTracker = AvImplementTracker()
    // Med-ball throws only (see analyzeRecording's trackingMode param) --
    // additive alongside the motion-diff trackers above, not a replacement.
    // See AvCoreMlImplementDetector's own header comment.
    private var coreMlImplementDetector = AvCoreMlImplementDetector()
    // A SECOND CLASS, SO ONE FAILING DETECTION DOES NOT END THE MATTER.
    //
    // The detector is asked for exactly one class per clip, and whichever one that is becomes the
    // only object the pipeline can see. On a barbell lift that meant a choice between the plate
    // (a 45cm disc, the one object here of known size, so the only source of real-world scale
    // that does not depend on where the camera is standing) and the bar (a thin dark line, but
    // present even on an unloaded or bumper-less setup). Picking either threw the other away for
    // the whole take, with no way to notice it had been the wrong pick.
    //
    // Its own instance rather than a second call on the first: the detector holds a tracking lock
    // on the object it found, and two labels sharing one lock would fight over it every frame.
    private var coreMlSecondaryDetector = AvCoreMlImplementDetector()
    private var cameraStabilizer = AvCameraStabilizer()
    // OVERWATCH (part 3 of the camera architecture), at frame level. One verdict per frame about
    // whether the body read can be trusted and whether the frame is new at all, handed to BOTH
    // object trackers below (the CoreML detector and the motion-diff implement trackers) so the
    // motion-diff tracker is no longer the one tracker running outside arbitration. See
    // AvOverwatch's own header comment.
    private var overwatch = AvOverwatch()

    // The public, documented Vision joint names this plugin reports -- unlike ARKit's own
    // joint-name strings (which needed on-device discovery to nail down, per
    // ArCameraPreviewPlugin.swift's own comment), these are Apple's own documented
    // VNHumanBodyPoseObservation.JointName constants, mapped to plain camelCase strings for
    // the JS bridge. ~19 joints, no hands/face detail -- matches the plan's own accounting.
    private static let bodyPoseJoints: [(VNHumanBodyPoseObservation.JointName, String)] = [
        (.nose, "nose"), (.leftEye, "leftEye"), (.rightEye, "rightEye"),
        (.leftEar, "leftEar"), (.rightEar, "rightEar"), (.neck, "neck"),
        (.leftShoulder, "leftShoulder"), (.rightShoulder, "rightShoulder"),
        (.leftElbow, "leftElbow"), (.rightElbow, "rightElbow"),
        (.leftWrist, "leftWrist"), (.rightWrist, "rightWrist"),
        (.root, "root"), (.leftHip, "leftHip"), (.rightHip, "rightHip"),
        (.leftKnee, "leftKnee"), (.rightKnee, "rightKnee"),
        (.leftAnkle, "leftAnkle"), (.rightAnkle, "rightAnkle"),
    ]

    // Apple's own documented VNHumanHandPoseObservation.JointName constants -- 21 per hand
    // (wrist + 4 joints on each of 5 fingers), the direct Vision equivalent of MediaPipe's own
    // Hand Landmarker (see hand-tracking.ts on the Android/web side). Grip-point refinement is
    // the only consumer today (see vision-body-landmarks.ts's visionRefineGripSeed) -- this
    // table intentionally mirrors bodyPoseJoints' own shape/style rather than inventing a
    // different convention for a second joint set.
    private static let handPoseJoints: [(VNHumanHandPoseObservation.JointName, String)] = [
        (.wrist, "wrist"),
        (.thumbCMC, "thumbCMC"), (.thumbMP, "thumbMP"), (.thumbIP, "thumbIP"), (.thumbTip, "thumbTip"),
        (.indexMCP, "indexMCP"), (.indexPIP, "indexPIP"), (.indexDIP, "indexDIP"), (.indexTip, "indexTip"),
        (.middleMCP, "middleMCP"), (.middlePIP, "middlePIP"), (.middleDIP, "middleDIP"), (.middleTip, "middleTip"),
        (.ringMCP, "ringMCP"), (.ringPIP, "ringPIP"), (.ringDIP, "ringDIP"), (.ringTip, "ringTip"),
        (.littleMCP, "littleMCP"), (.littlePIP, "littlePIP"), (.littleDIP, "littleDIP"), (.littleTip, "littleTip"),
    ]

    // Phase B: VNHumanBodyPose3DObservation.JointName constants (iOS 17+), same mapped-to-plain-
    // camelCase-string shape as bodyPoseJoints/handPoseJoints above. 17 joints total -- 12 have a
    // direct bodyPoseJoints equivalent (both APIs share the same left/right shoulder/elbow/wrist/
    // hip/knee/ankle vocabulary -- confirmed against Apple's own published JointName case pages,
    // not guessed from the 2D table), plus root (also shared with the 2D table) and four
    // 3D-only joints with no 2D equivalent: centerHead, topHead, centerShoulder, spine.
    // #available-gated at the property itself (a computed static, evaluated once on first
    // access) rather than gating every call site individually -- runPoseAnalysis's own
    // body3DRequest local reads the SAME guard pattern to decide whether to build the request at
    // all, so a pre-iOS-17 device simply never touches this table.
    @available(iOS 17.0, *)
    private static let body3DPoseJoints: [(VNHumanBodyPose3DObservation.JointName, String)] = [
        (.centerHead, "centerHead"), (.topHead, "topHead"), (.centerShoulder, "centerShoulder"),
        (.spine, "spine"), (.root, "root"),
        (.leftShoulder, "leftShoulder"), (.rightShoulder, "rightShoulder"),
        (.leftElbow, "leftElbow"), (.rightElbow, "rightElbow"),
        (.leftWrist, "leftWrist"), (.rightWrist, "rightWrist"),
        (.leftHip, "leftHip"), (.rightHip, "rightHip"),
        (.leftKnee, "leftKnee"), (.rightKnee, "rightKnee"),
        (.leftAnkle, "leftAnkle"), (.rightAnkle, "rightAnkle"),
    ]

    @objc func isSupported(_ call: CAPPluginCall) {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        call.resolve([
            // Any built-in camera at all -- unlike ARBodyTrackingConfiguration.isSupported
            // (TrueDepth-front-camera-gated on some devices), a plain AVCaptureSession works
            // with any lens, so "supported" here just means "does this device have a camera."
            "supported": AVCaptureDevice.default(for: .video) != nil,
            "cameraPermission": authorizationStatusString(status),
        ])
    }

    private func authorizationStatusString(_ status: AVAuthorizationStatus) -> String {
        switch status {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "notDetermined"
        @unknown default: return "unknown"
        }
    }

    // Standalone isolation test, same purpose as ArCameraPreviewPlugin's own
    // requestCameraPermission -- proves the permission prompt itself fires, independent of
    // start()'s own session/view setup.
    @objc func requestCameraPermission(_ call: CAPPluginCall) {
        logDiag("requestCameraPermission() called")
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async {
                self.logDiag("requestCameraPermission result: \(granted ? "granted" : "denied")")
                call.resolve(["granted": granted])
            }
        }
    }

    // Which way round the capture connections are oriented. Portrait everywhere except the
    // sprint tracker, which asks for landscape.
    //
    // This app is portrait-LOCKED on iPhone (Info.plist UISupportedInterfaceOrientations), so
    // the UI cannot rotate and the athlete sees a sideways interface while framing a landscape
    // shot. That is an acceptable trade for exactly the sprint case and no other: a sprint
    // phone is propped on the ground and walked away from, so nobody is looking at the screen
    // during the run anyway -- unlike a bench or squat set, where the athlete is right next to
    // the phone.
    //
    // Why it matters enough to accept that: a 16:9 sensor readout used in portrait puts the
    // NARROW 1080 axis across the scene. For a 40- or 60-yard dash that is the wrong axis by a
    // factor of nearly two, and the difference is entirely distance the coach has to walk
    // backwards. Rough numbers for a 60-yard run on a main wide lens: ~237ft of standoff in
    // portrait against ~89ft in landscape, and ~68ft in landscape on the ultra-wide. Aspect
    // ratio cannot substitute -- cropping a frame narrower never widens what the lens sees --
    // and zoom only ever narrows it further. Orientation and lens choice are the only two
    // things that actually change field of view.
    private var captureOrientation: AVCaptureVideoOrientation = .portrait

    @objc func start(_ call: CAPPluginCall) {
        diagLogBuffer.removeAll()
        logDiag("start() called")
        // landscapeRight puts the phone's home-button edge to the right when propped on its
        // long edge, which is the orientation a phone naturally rests in against a wall or a
        // bag. Anything unrecognised stays portrait.
        captureOrientation = call.getString("orientation") == "landscape" ? .landscapeRight : .portrait
        applyInterfaceOrientationLock(landscape: captureOrientation == .landscapeRight)
        purgeStaleRecordings()

        // Explicit authorizationStatus handling -- ARKit's ARSession absorbed this
        // complexity internally; a bare AVCaptureSession doesn't, so this plugin owns
        // telling the JS side clearly (a "sessionError" event, not a silently blank
        // preview) whenever access was already denied rather than merely undetermined.
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        logDiag("authorizationStatus=\(status.rawValue)")
        switch status {
        case .authorized:
            continueStart(call)
        case .notDetermined:
            logDiag("requesting camera permission...")
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async {
                    self.logDiag("permission result: \(granted ? "granted" : "denied")")
                    guard granted else {
                        // Rotation was already opened above, before the permission answer
                        // existed. Hand it back on the way out: stop() is what normally
                        // restores portrait, and a start() that never produced a session is
                        // a start() the JS side has no reason to call stop() after -- which
                        // left the whole app sideways behind a denied-permission message.
                        self.applyInterfaceOrientationLock(landscape: false)
                        self.notifyListeners("sessionError", data: ["message": "Camera access denied"])
                        call.reject("Camera access denied -- enable it in Settings > Forge > Camera")
                        return
                    }
                    self.continueStart(call)
                }
            }
        case .denied, .restricted:
            logDiag("FAILED: camera permission previously denied/restricted")
            let message = "Camera access denied -- enable it in Settings > Forge > Camera"
            // Same restore as the notDetermined branch above.
            applyInterfaceOrientationLock(landscape: false)
            notifyListeners("sessionError", data: ["message": message])
            call.reject(message)
        @unknown default:
            logDiag("FAILED: unknown authorization status")
            applyInterfaceOrientationLock(landscape: false)
            call.reject("Unknown camera authorization status")
        }
    }

    private func continueStart(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.logDiag("continueStart() running")
            let device = UIDevice.current
            self.logDiag("device model=\(device.model) systemVersion=\(device.systemVersion)")
            guard let webView = self.bridge?.webView, let container = webView.superview else {
                self.logDiag("FAILED: bridge webView/superview not available")
                // Same restore as start()'s permission branches -- every path that leaves
                // without a running session has to hand the rotation back, or the app stays
                // sideways with no camera behind it.
                self.applyInterfaceOrientationLock(landscape: false)
                call.reject("Bridge WebView is not available")
                return
            }

            let rect = self.rectFromCall(call)
            self.logDiag("rect: \(rect)")

            let lensPreference = call.getString("lens") ?? "wide"
            // DEPTH THROUGH THE TAKE (see AvDepthThroughTake): only when asked, only on 1x, only
            // where the phone has LiDAR. The LiDAR camera IS the 1x sensor with depth beside it.
            var depthDevice: AVCaptureDevice?
            if call.getBool("depthEveryFrame") == true, lensPreference == "wide", #available(iOS 15.4, *) {
                depthDevice = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back)
                if depthDevice == nil { self.logDiag("depth: asked for, but this phone has no LiDAR camera") }
            }
            self.depthThroughTake = nil
            guard let captureDevice = depthDevice ?? self.pickCaptureDevice(preferring: lensPreference) else {
                self.logDiag("FAILED: no capture device available")
                self.applyInterfaceOrientationLock(landscape: false)
                call.reject("No camera device available")
                return
            }
            self.logDiag("using lens: \(self.lensId(for: captureDevice.deviceType))")

            // A fresh session every start() call, not a reuse branch -- unlike
            // ArCameraPreviewPlugin's ARSCNView (heavier, more stateful), an AVCaptureSession
            // is cheap to recreate, and stop() below always fully tears the previous one down.
            let session = AVCaptureSession()
            // This session only ever gets a video input (see addInput below) -- no
            // microphone, movieOutput records picture only. Left at its default of true,
            // AVFoundation still claims the shared AVAudioSession the moment the session
            // starts running (category .playAndRecord), which interrupts/stops whatever
            // audio the athlete had playing (e.g. their own music) even though this
            // session never touches audio. false tells it to leave the audio session alone.
            session.automaticallyConfiguresApplicationAudioSession = false
            // That flag only stops THIS session from grabbing .playAndRecord. It says nothing
            // about the category the shared session is already sitting in -- which for a
            // process that has never configured one is .soloAmbient, the category that
            // silences other apps the instant this one becomes audible, whether that is the
            // capture session or a Web Audio context in the web view (see audio-cues.ts).
            // The category itself is owned by ForgeAudioSession (AppDelegate.swift), set at
            // launch and re-asserted whenever iOS reports it moved. This used to be a one-shot
            // write right here, which chose the right value with the wrong lifetime: by the
            // time an athlete's music was reported to cut out -- at the save step, well after
            // this plugin had been torn down -- the write had long since been overwritten by
            // WebKit, or wiped by a media-services reset that nothing was listening for. All
            // this call does now is confirm the invariant still holds as the camera opens.
            ForgeAudioSession.shared.reassertIfNeeded(reason: "camera start")
            session.beginConfiguration()
            if session.canSetSessionPreset(.hd1920x1080) {
                session.sessionPreset = .hd1920x1080
            }

            do {
                let input = try AVCaptureDeviceInput(device: captureDevice)
                guard session.canAddInput(input) else {
                    self.logDiag("FAILED: cannot add camera input")
                    session.commitConfiguration()
                    self.applyInterfaceOrientationLock(landscape: false)
                    call.reject("Cannot add camera input")
                    return
                }
                session.addInput(input)
                self.currentInput = input
            } catch {
                self.logDiag("FAILED: AVCaptureDeviceInput error: \(error.localizedDescription)")
                session.commitConfiguration()
                self.applyInterfaceOrientationLock(landscape: false)
                call.reject("Failed to open camera: \(error.localizedDescription)")
                return
            }

            let movieOutput = AVCaptureMovieFileOutput()
            if session.canAddOutput(movieOutput) {
                session.addOutput(movieOutput)
                self.movieOutput = movieOutput
                // Separate connection from the preview layer's -- setting only that one would
                // have rotated what the athlete sees while leaving every recorded file
                // portrait, which is the half that actually matters. Written after addOutput
                // because the connection does not exist until the output is attached.
                if let movieConnection = movieOutput.connection(with: .video),
                   movieConnection.isVideoOrientationSupported {
                    movieConnection.videoOrientation = self.captureOrientation
                }
            } else {
                self.logDiag("WARNING: cannot add movie output -- recording unavailable")
            }

            // PHASE 5B's feeder. Added here, but it does nothing until startRecording builds a
            // run for it -- an athlete framing a shot should not be paying for Vision.
            //
            // Skipped entirely while liveAnalysisEnabled is false: not added, not configured,
            // no delegate. Nothing downstream can then build a live run either, because
            // startRecording requires videoDataOutput to be non-nil.
            if Self.liveAnalysisEnabled {
            self.reportPreviousLiveSetupCrash()
            self.liveSetupBreadcrumb("creating AVCaptureVideoDataOutput")
            let videoDataOutput = AVCaptureVideoDataOutput()
            // TRUE, and this is a trade made on purpose. A data output that does not discard
            // late frames applies backpressure to the whole session, and the output sharing
            // that session is the recording. A dropped frame costs one sample out of a trace
            // that is already strided; a stalled session costs the take. Drops are counted
            // (see captureOutput(_:didDrop:from:)) and enough of them fail the take back to
            // the file path rather than shipping a thinned trace as if it were a full one.
            videoDataOutput.alwaysDiscardsLateVideoFrames = true
            self.liveSetupBreadcrumb("setSampleBufferDelegate")
            videoDataOutput.setSampleBufferDelegate(self, queue: Self.liveAnalysisQueue)
            self.liveSetupBreadcrumb("session.addOutput(videoDataOutput)")
            if session.canAddOutput(videoDataOutput) {
                session.addOutput(videoDataOutput)
                self.videoDataOutput = videoDataOutput
                // Rotating here, in the connection, is what lets the live path hand Vision an
                // already-upright buffer and pass .up as the orientation. The file path cannot
                // do that -- AVAssetReader returns buffers in their raw stored orientation and
                // does not apply the track's preferredTransform -- so it derives the
                // orientation instead. Different routes, same upright image, which is the only
                // thing Vision's normalized coordinates are measured against.
                self.liveSetupBreadcrumb("live connection videoOrientation")
                if let liveConnection = videoDataOutput.connection(with: .video),
                   liveConnection.isVideoOrientationSupported {
                    liveConnection.videoOrientation = self.captureOrientation
                }
                self.clearLiveSetupBreadcrumb()
            } else {
                self.logDiag("WARNING: cannot add video data output -- live analysis unavailable")
            }
            }

            session.commitConfiguration()
            self.session = session
            NotificationCenter.default.addObserver(
                self, selector: #selector(self.handleRuntimeError(_:)),
                name: .AVCaptureSessionRuntimeError, object: session
            )
            // WHY THE PREVIEW WENT BLACK (2026-12-18, build 982: black from Record to Stop, no
            // video). An interruption had no observer, so nothing could say whether another
            // session took the camera. Records only.
            NotificationCenter.default.addObserver(
                self, selector: #selector(self.handleInterruption(_:)),
                name: .AVCaptureSessionWasInterrupted, object: session
            )

            self.applyHighestFrameRate(to: captureDevice)
            if depthDevice != nil { self.enableDepthThroughTake(on: captureDevice, session: session) }
            self.applyContinuousFocusAndExposure(to: captureDevice)
            // AFTER applyHighestFrameRate, not before: that call is what chooses activeFormat,
            // and sizing against the pre-selection format would ask the hardware to scale to a
            // shape the session no longer produces. videoSettings is an output property, not
            // session configuration, so it is set outside the begin/commit block above.
            self.applyLiveAnalysisBufferSize(for: captureDevice)

            if self.previewLayerView != nil {
                self.logDiag("WARNING: previewLayerView already existed at start() -- removing stale view")
                self.previewLayerView?.removeFromSuperview()
                self.previewLayerView = nil
                self.previewLayer = nil
            }
            let layerView = UIView(frame: rect)
            let layer = AVCaptureVideoPreviewLayer(session: session)
            // SHOW THE WHOLE FRAME, NOT A CROP OF IT.
            //
            // Capture is 1920x1080 -- 16:9 -- and a modern iPhone screen is about 19.5:9.
            // resizeAspectFill scales the buffer until it covers that taller rectangle, which
            // throws away a band down each side. Widening the chosen format to the sensor's full
            // field of view (see applyHighestFrameRate) correctly reported 74.6deg and the
            // preview still looked tighter than the stock Camera app, because the extra width was
            // being cropped away again on the way to the screen.
            //
            // resizeAspect letterboxes instead, so what the athlete frames is exactly what the
            // recording contains. That equivalence is the point: this preview is a framing tool
            // for a tracker that reads the whole recorded frame, and a preview narrower than the
            // footage teaches people to stand closer than they need to -- which is how ankles and
            // the top of the head end up outside the shot the calibration depends on.
            layer.videoGravity = .resizeAspect
            layer.frame = layerView.bounds
            if let connection = layer.connection, connection.isVideoOrientationSupported {
                connection.videoOrientation = self.captureOrientation
            }
            layerView.layer.addSublayer(layer)
            container.insertSubview(layerView, belowSubview: webView)
            self.previewLayerView = layerView
            self.previewLayer = layer
            self.logDiag("created preview layer, inserted behind webView")

            webView.isOpaque = false
            webView.backgroundColor = .clear
            webView.scrollView.backgroundColor = .clear

            Self.sessionQueue.async {
                session.startRunning()
                DispatchQueue.main.async {
                    self.logDiag("session.startRunning() returned, resolving")
                    self.startTelemetryTimer(for: captureDevice)
                    call.resolve()
                }
            }
        }
    }

    @objc private func handleRuntimeError(_ notification: Notification) {
        let message = (notification.userInfo?[AVCaptureSessionErrorKey] as? NSError)?.localizedDescription
            ?? "Unknown capture session error"
        logDiag("AVCaptureSessionRuntimeError: \(message)")
        notifyListeners("sessionError", data: ["message": message])
    }

    /// The wait before asking a camera that did not restart after the LiDAR pause to start again.
    private static let cameraRestartRetrySeconds: TimeInterval = 0.3

    @objc private func handleInterruption(_ notification: Notification) {
        let raw = (notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? NSNumber)?.intValue ?? -1
        logDiag("capture session interrupted: reason=\(raw)")
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.telemetryTimer?.invalidate()
            self.telemetryTimer = nil
            if let movieOutput = self.movieOutput, movieOutput.isRecording {
                movieOutput.stopRecording()
            }
            // A stopRecording() call still waiting on the file-finalized delegate has to be
            // settled here, not dropped. Clearing it left the JS promise unresolved forever:
            // the delegate fires later, finds no call to answer, and returns -- and stop()
            // runs on EVERY dialog close, including cancel and error paths, so closing the
            // dialog in the second between tapping stop and the container being written left
            // the capture UI awaiting a promise nothing would ever settle.
            //
            // Rejected rather than resolved: the dialog is going away, so the clip is not
            // wanted, and handing back a path nobody asked for would be worse than saying so.
            if let pending = self.recordingCall {
                pending.reject("Recording cancelled")
                self.recordingCall = nil
                // Nothing is going to read this file now, and the JS side's usual
                // read-then-deleteRecording handshake is what normally removes it -- see
                // deleteRecording's own comment on how fast 1080p at 120fps fills a device.
                self.discardFinishedRecording = true
                _ = self.stopGravitySampling()
            }
            self.depthThroughTake?.detach()
            self.depthThroughTake = nil
            if let session = self.session {
                NotificationCenter.default.removeObserver(self, name: .AVCaptureSessionRuntimeError, object: session)
                NotificationCenter.default.removeObserver(self, name: .AVCaptureSessionWasInterrupted, object: session)
                Self.sessionQueue.async {
                    session.stopRunning()
                }
            }
            self.previewLayerView?.removeFromSuperview()
            self.previewLayerView = nil
            self.previewLayer = nil
            self.session = nil
            self.currentInput = nil
            self.movieOutput = nil
            // Hand rotation back before resolving. stop() runs on every dialog close, including
            // the cancel and error paths, so this is the one place guaranteed to be reached --
            // leaving it to the sprint dialog's own success path would strand the whole app
            // sideways whenever a capture was abandoned.
            self.applyInterfaceOrientationLock(landscape: false)
            call.resolve()
        }
    }

    // Opens or closes the one landscape window this app allows. AppDelegate's
    // supportedInterfaceOrientationsFor reads the flag; the two calls after it are what make
    // iOS act on the change immediately rather than at the next device rotation the user
    // happens to perform.
    //
    // setNeedsUpdateOfSupportedInterfaceOrientations tells UIKit to re-ask the delegate, and
    // requestGeometryUpdate then asks the window scene to actually move. Both are needed:
    // without the first, the new answer is never read; without the second, a phone already
    // lying flat never triggers a rotation on its own and the interface stays portrait over a
    // landscape camera feed -- exactly the broken-looking state this is meant to remove.
    private func applyInterfaceOrientationLock(landscape: Bool) {
        DispatchQueue.main.async {
            AppDelegate.landscapeCaptureActive = landscape
            guard
                let scene = UIApplication.shared.connectedScenes
                    .compactMap({ $0 as? UIWindowScene })
                    .first(where: { $0.activationState == .foregroundActive })
                    ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first
            else { return }
            // Both of these are iOS 16+. On 15 the app delegate's answer still changes, so the
            // interface rotates the next time UIKit asks on its own; it simply is not forced.
            // That is the same non-fatal degradation a refused geometry update produces below,
            // and it costs nothing that matters: the capture connections are oriented
            // independently (see captureOrientation), so the RECORDING is correct on every
            // version and only the on-screen layout is affected.
            guard #available(iOS 16.0, *) else {
                self.logDiag("orientation lock set, rotation not forced (needs iOS 16)")
                return
            }
            scene.windows.first?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            let mask: UIInterfaceOrientationMask = landscape ? .landscapeRight : .portrait
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { error in
                // Non-fatal by design. A refused geometry update leaves the interface where it
                // was, with the same consequences as the iOS 15 path above.
                self.logDiag("orientation update refused: \(error.localizedDescription)")
            }
            self.logDiag("interface orientation lock -> \(landscape ? "landscape" : "portrait")")
        }
    }

    @objc func updateRect(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let rect = self.rectFromCall(call)
            self.previewLayerView?.frame = rect
            self.previewLayer?.frame = self.previewLayerView?.bounds ?? rect
            call.resolve()
        }
    }

    private func rectFromCall(_ call: CAPPluginCall) -> CGRect {
        let x = call.getDouble("x") ?? 0
        let y = call.getDouble("y") ?? 0
        let width = call.getDouble("width") ?? UIScreen.main.bounds.width
        let height = call.getDouble("height") ?? UIScreen.main.bounds.height
        return CGRect(x: x, y: y, width: width, height: height)
    }

    // MARK: - Lens enumeration/selection

    private func availableCameraDevices() -> [AVCaptureDevice] {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera],
            mediaType: .video,
            position: .back
        ).devices
    }

    // Short, stable ids independent of AVCaptureDevice.DeviceType's raw string -- listLenses
    // and selectLens/start (lensPreference) both key on these, so the JS side never has to
    // know or care about Apple's actual device-type constant strings.
    private func lensId(for type: AVCaptureDevice.DeviceType) -> String {
        switch type {
        case .builtInUltraWideCamera: return "ultraWide"
        case .builtInTelephotoCamera: return "telephoto"
        default: return "wide"
        }
    }

    private func lensLabel(for type: AVCaptureDevice.DeviceType) -> String {
        switch type {
        case .builtInUltraWideCamera: return "Ultra Wide"
        case .builtInTelephotoCamera: return "Telephoto"
        default: return "Wide"
        }
    }

    @objc func listLenses(_ call: CAPPluginCall) {
        let lenses = availableCameraDevices().map { device -> [String: Any] in
            [
                "id": lensId(for: device.deviceType),
                "label": lensLabel(for: device.deviceType),
                "minZoom": Double(device.minAvailableVideoZoomFactor),
                "maxZoom": Double(device.maxAvailableVideoZoomFactor),
            ]
        }
        call.resolve(["lenses": lenses])
    }

    private func pickCaptureDevice(preferring lens: String) -> AVCaptureDevice? {
        let devices = availableCameraDevices()
        if let match = devices.first(where: { lensId(for: $0.deviceType) == lens }) {
            return match
        }
        // Fall back to whatever's actually available rather than failing outright -- e.g. an
        // iPhone with no telephoto lens should still be able to open the camera at all.
        return devices.first ?? AVCaptureDevice.default(for: .video)
    }

    @objc func selectLens(_ call: CAPPluginCall) {
        guard let session = self.session else {
            call.reject("Camera not started")
            return
        }
        guard let lens = call.getString("lens") else {
            call.reject("Missing lens")
            return
        }
        guard let newDevice = pickCaptureDevice(preferring: lens) else {
            call.reject("No matching camera device")
            return
        }
        DispatchQueue.main.async {
            session.beginConfiguration()
            // Depth through the take belongs to the LiDAR camera; another lens films without it.
            if let through = self.depthThroughTake {
                through.detach()
                session.removeOutput(through.output)
                self.depthThroughTake = nil
                self.logDiag("depth: off, the lens was changed")
            }
            if let oldInput = self.currentInput {
                session.removeInput(oldInput)
            }
            do {
                let newInput = try AVCaptureDeviceInput(device: newDevice)
                guard session.canAddInput(newInput) else {
                    session.commitConfiguration()
                    self.logDiag("FAILED: cannot switch to lens \(lens)")
                    call.reject("Cannot switch to that lens")
                    return
                }
                session.addInput(newInput)
                self.currentInput = newInput
                session.commitConfiguration()
                self.applyHighestFrameRate(to: newDevice)
                self.applyContinuousFocusAndExposure(to: newDevice)
                // The running timer closes over the old device -- restart it against newDevice
                // or the telemetry log would keep reporting the lens we just switched away from.
                self.startTelemetryTimer(for: newDevice)
                self.logDiag("switched lens to \(self.lensId(for: newDevice.deviceType))")
                call.resolve()
            } catch {
                session.commitConfiguration()
                self.logDiag("FAILED: lens switch error: \(error.localizedDescription)")
                call.reject("Failed to switch lens: \(error.localizedDescription)")
            }
        }
    }

    // MARK: - Zoom / focus ("their quality functions")

    @objc func setZoom(_ call: CAPPluginCall) {
        guard let device = currentInput?.device else {
            call.reject("Camera not started")
            return
        }
        guard let rawFactor = call.getDouble("factor") else {
            call.reject("Missing factor")
            return
        }
        let factor = CGFloat(rawFactor)
        let clamped = max(device.minAvailableVideoZoomFactor, min(factor, device.maxAvailableVideoZoomFactor))
        do {
            try device.lockForConfiguration()
            // Ramped, not snapped -- an instant jump reads as a jarring jump-cut on the
            // preview; a real camera app's zoom always eases toward the target.
            device.ramp(toVideoZoomFactor: clamped, withRate: 4.0)
            device.unlockForConfiguration()
            call.resolve(["appliedFactor": Double(clamped)])
        } catch {
            call.reject("Failed to set zoom: \(error.localizedDescription)")
        }
    }

    // Tap-to-focus/expose at a normalized (0-1, top-left origin) point -- the standard
    // AVFoundation pattern, one of the "quality functions" ARKit's own ARSession never
    // exposed control over at all.
    @objc func setFocusPoint(_ call: CAPPluginCall) {
        guard let device = currentInput?.device else {
            call.reject("Camera not started")
            return
        }
        guard let x = call.getDouble("x"), let y = call.getDouble("y") else {
            call.reject("Missing x/y")
            return
        }
        let point = CGPoint(x: x, y: y)
        do {
            try device.lockForConfiguration()
            if device.isFocusPointOfInterestSupported {
                device.focusPointOfInterest = point
                if device.isFocusModeSupported(.autoFocus) {
                    device.focusMode = .autoFocus
                }
            }
            if device.isExposurePointOfInterestSupported {
                device.exposurePointOfInterest = point
                if device.isExposureModeSupported(.autoExpose) {
                    device.exposureMode = .autoExpose
                }
            }
            device.unlockForConfiguration()
            logDiag("focus point set to (\(x), \(y))")
            call.resolve()
        } catch {
            call.reject("Failed to set focus point: \(error.localizedDescription)")
        }
    }

    // Two findings from earlier on-device testing, kept because the pinned format below is
    // chosen to respect both and would look arbitrary without them.
    //
    // Do not go above ~120fps. Those are the slow-motion-oriented formats, where continuous
    // autofocus struggles to converge or stops converging entirely, and where some devices use
    // a reduced-quality binned sensor readout that looks soft even when genuinely in focus.
    // Testing hit exactly that: applyContinuousFocusAndExposure reported focus and exposure
    // both in continuous mode while the picture stayed persistently blurred, because the mode
    // was on but not working at the 240fps format a greedier version of this code had picked.
    //
    // The persistent preview blur was never a focus problem. Telemetry (lens=0.78,
    // adjustingFocus=false on every sample) proved AF was settled, not hunting. The cause is
    // that AVCaptureVideoPreviewLayer's resizeAspectFill upscales a 1080p buffer by roughly
    // 25-30% to cover a modern iPhone's portrait pixel count. Capturing at 4K hid that, at the
    // cost the comment below details. It is a preview-layer problem and wants a preview-layer
    // fix, not a 4x larger recording.

    // Capture is pinned to 1920x1080 at exactly 60fps. Both halves of that are deliberate and
    // both reverse an earlier decision, so the reasoning matters.
    //
    // RESOLUTION. This used to pick the highest-resolution format that could clear 60fps, which
    // on a modern iPhone is 3840x2160. That was chosen to fix a PREVIEW problem: every format
    // above 120fps is capped at 1080p, and AVCaptureVideoPreviewLayer's resizeAspectFill has to
    // upscale a 1080p buffer to cover a modern iPhone's portrait pixel count, which reads as a
    // soft, uniform blur. Real fix for a real complaint -- but it bought sharpness on screen at
    // a price paid by everything downstream, and NOTHING downstream reads those extra pixels:
    //
    //   - runPoseAnalysis decodes through kCVPixelBufferWidth/HeightKey at decodeMaxDim 1280,
    //     so Vision receives 1280x720 whether the source was 4K or 1080p. Byte for byte the
    //     same input, so body-pose accuracy is not merely similar, it is identical.
    //   - the motion-diff implement tracker works at implementWorkingMaxDim 160.
    //   - the CoreML detector's own model takes 640x640.
    //
    // So 4K cost 4x the decode work, 4x the memory per frame, and 3-4x the file size, and every
    // pixel of it was discarded before a single measurement was taken. Field-reported
    // consequences, all on 3840x2160@60 clips: 48.2s to analyse a 34.3s set; AVAssetReader
    // dying partway with -11819 mediaServicesWereReset (which restarts the phone's media server,
    // taking the athlete's own music down with it); and "Out of offline storage" from the clip
    // sizes. The preview softness is the one thing given up here, and it is worth giving up --
    // if it needs solving again, it needs solving in the preview layer, not by making the
    // recording 4x larger.
    //
    // FRAME RATE. Exactly 60, not "the fastest this format offers." The old code set both min
    // and max frame duration to the range's minFrameDuration, i.e. its TOP speed -- so a 1080p
    // format advertising 1-240fps would have been locked to 240fps, the very slow-motion range
    // the note above warns against (soft binned readout, autofocus that will not converge).
    // 60fps is double the ~30fps hardware default, which is the motion-blur win that mattered,
    // and it halves the frame count analysis has to chew through compared to 120.
    private let targetFrameRate: Double = 60

    // 120 IS PREFERRED; 240 IS REFUSED ON PURPOSE.
    //
    // Requested by Scott 2026-09-21 after an OVR bar sensor was filmed alongside a back squat.
    // Against that reference, PEAK concentric velocity over-read by 18% while MEAN under-read by
    // 40%. Peak is a short event -- roughly 50-100ms in a squat -- so at 60fps it rests on 3 to 6
    // samples and one spiky frame wins it. Doubling the rate halves that quantisation and lets a
    // spike be outvoted. It also makes frame stepping in the review tool worth using.
    //
    // 240 is NOT the next step up, and the reasoning is the same one the comment above already
    // makes about locking to a format's top speed: the ranges that reach 240 on an iPhone are
    // the slow-motion ones, with binned readout and an autofocus system that will not converge.
    // That trades landmark PRECISION for temporal resolution, and precision is what the numbers
    // above are short of -- a noisier, softer, badly-focused frame is a worse input to Vision no
    // matter how many of them arrive. Sampling faster also cannot fix either error actually
    // measured against the OVR: a scale that is wrong by a constant factor stays wrong at any
    // rate, and a phantom sixth rep is a segmentation mistake, not a sampling one.
    //
    // So the rule is a specific rate, never "the fastest offered", and a format that reaches it
    // by binning or by giving up autofocus is not eligible -- see preferredHighRateFormats.
    private let preferredFrameRate: Double = 120
    private let maxAcceptableFrameRate: Double = 120
    private let targetWidth: Int32 = 1920
    private let targetHeight: Int32 = 1080

    /// MATCH THE STOCK CAMERA APP'S SHAPE, WHICH IS 4:3 AND NOT 16:9.
    ///
    /// Held side by side at the same nominal 1x, ours looked tighter than the Camera app and
    /// stayed that way after the field-of-view work. The reason is the aspect ratio, not the
    /// zoom. An iPhone's sensor is natively 4:3, which is what the Camera app shows in photo
    /// mode; a 1920x1080 video format is a 16:9 SLICE of that sensor, so it gives up the top and
    /// bottom of the frame before anything else happens. Same lens, same 1x, less picture.
    ///
    /// It is not only how it looks. Scale calibration wants the athlete's full height in frame --
    /// calibrateFromFrames measures nose to ankle, and a bar-path take framed to include the bar
    /// is exactly where a 16:9 crop cuts the head or the feet. Every implausible-scale refusal
    /// this pipeline has produced is that measurement failing, so the taller frame is the fix
    /// pointed at the actual problem rather than at the complaint.
    ///
    /// Aspect is preferred, never required: a device that cannot hold 60fps at 4:3 falls through
    /// to the 16:9 path below unchanged, which is what every build before this one used.
    private let targetAspect: Double = 4.0 / 3.0
    private let aspectTolerance: Double = 0.02

    /// Depth through the take, when this camera session was opened with it (see AvDepthThroughTake).
    private var depthThroughTake: AvDepthThroughTake?

    /// Puts the LiDAR camera on a 60fps format that carries depth and adds the depth output.
    /// Any step that cannot be done is logged and the camera films as it was (Rule #1).
    private func enableDepthThroughTake(on device: AVCaptureDevice, session: AVCaptureSession) {
        func isFloatDepth(_ f: AVCaptureDevice.Format) -> Bool {
            CMFormatDescriptionGetMediaSubType(f.formatDescription) == kCVPixelFormatType_DepthFloat32
        }
        func runsSixty(_ f: AVCaptureDevice.Format) -> Bool {
            f.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= 60 && $0.maxFrameRate >= 60 }
        }
        let current = CMVideoFormatDescriptionGetDimensions(device.activeFormat.formatDescription)
        let withDepth = device.formats.filter { runsSixty($0) && !$0.supportedDepthDataFormats.isEmpty }
        guard !withDepth.isEmpty else {
            logDiag("depth: no 60fps format with depth on the LiDAR camera -- filming without it")
            return
        }
        // Nearest to the shape and size the filming format already has, and no bigger than 1920.
        func score(_ f: AVCaptureDevice.Format) -> Double {
            let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            let aspectGap = abs(Double(d.width) / Double(max(1, d.height)) - Double(current.width) / Double(max(1, current.height)))
            let sizeGap = abs(Double(d.width) - Double(min(current.width, 1920))) / 1920
            return aspectGap * 10 + sizeGap + (d.width > 1920 ? 5 : 0) + (f.isVideoBinned ? 0.5 : 0)
        }
        guard let chosen = withDepth.min(by: { score($0) < score($1) }),
              let depthFormat = chosen.supportedDepthDataFormats.last(where: { isFloatDepth($0) })
                ?? chosen.supportedDepthDataFormats.last else {
            logDiag("depth: no usable depth format -- filming without it")
            return
        }
        let through = AvDepthThroughTake()
        through.portrait = captureOrientation == .portrait
        session.beginConfiguration()
        guard session.canAddOutput(through.output) else {
            session.commitConfiguration()
            logDiag("depth: the camera refused the depth output -- filming without it")
            return
        }
        session.addOutput(through.output)
        through.output.isFilteringEnabled = true
        through.output.alwaysDiscardsLateDepthData = true
        session.commitConfiguration()
        do {
            try device.lockForConfiguration()
            device.activeFormat = chosen
            let frameDuration = CMTime(value: 1, timescale: 60)
            device.activeVideoMinFrameDuration = frameDuration
            device.activeVideoMaxFrameDuration = frameDuration
            device.activeDepthDataFormat = depthFormat
            device.unlockForConfiguration()
        } catch {
            session.beginConfiguration()
            session.removeOutput(through.output)
            session.commitConfiguration()
            logDiag("depth: could not set the depth format (\(error.localizedDescription)) -- filming without it")
            return
        }
        activeCaptureFrameRate = 60
        through.videoFormat = chosen
        through.depthFormat = depthFormat
        through.attach()
        depthThroughTake = through
        let d = CMVideoFormatDescriptionGetDimensions(chosen.formatDescription)
        let dd = CMVideoFormatDescriptionGetDimensions(depthFormat.formatDescription)
        logDiag("depth: on for the whole take -- video \(d.width)x\(d.height) at 60fps, depth \(dd.width)x\(dd.height)")
    }

    /// After anything that set the sensor's format while depth through the take is on (the floor
    /// scan borrows the same sensor): the depth format goes back with it. Caller holds the lock.
    private func restoreDepthFormatIfNeeded(on device: AVCaptureDevice) {
        guard let through = depthThroughTake, let depthFormat = through.depthFormat,
              device.activeFormat.supportedDepthDataFormats.contains(where: { $0 === depthFormat }) else { return }
        device.activeDepthDataFormat = depthFormat
    }

    private func applyHighestFrameRate(to device: AVCaptureDevice) {
        func dims(_ format: AVCaptureDevice.Format) -> CMVideoDimensions {
            CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        }
        func canRun(_ format: AVCaptureDevice.Format, at rate: Double) -> Bool {
            format.videoSupportedFrameRateRanges.contains {
                $0.minFrameRate <= rate && $0.maxFrameRate >= rate
            }
        }
        func canRun60(_ format: AVCaptureDevice.Format) -> Bool { canRun(format, at: targetFrameRate) }
        // WHAT MAKES A HIGH-RATE FORMAT ACCEPTABLE, rather than merely fast.
        //
        // isVideoBinned is AVFoundation's own word for the readout that slow-motion formats use
        // to reach their rate: neighbouring photosites are combined, so the frame is softer and
        // noisier than its stated dimensions suggest. autoFocusSystem == .none is the other
        // signature the plugin comment above warns about. Either one makes the frame a worse
        // input to Vision than a clean 60, which is the whole reason 120 is being asked for.
        //
        // maxAcceptableFrameRate is a ceiling on the RANGE, not only on what we set: a format
        // whose range tops out at 240 is a slow-motion format even when 120 sits inside it.
        func isAcceptableHighRate(_ format: AVCaptureDevice.Format) -> Bool {
            if format.isVideoBinned { return false }
            if format.autoFocusSystem == .none { return false }
            let topsOutAbove = format.videoSupportedFrameRateRanges.contains {
                $0.maxFrameRate > maxAcceptableFrameRate
            }
            return !topsOutAbove && canRun(format, at: preferredFrameRate)
        }
        func aspect(_ format: AVCaptureDevice.Format) -> Double {
            let d = dims(format)
            return d.height == 0 ? 0 : Double(d.width) / Double(d.height)
        }
        func isFourThree(_ format: AVCaptureDevice.Format) -> Bool {
            abs(aspect(format) - targetAspect) <= aspectTolerance
        }
        // FIRST CHOICE: the sensor's own 4:3 shape, at 60fps, no smaller than 1080 tall.
        //
        // 1440x1080 is the format every recent iPhone publishes here. The height floor is what
        // stops a device with an odd format list quietly handing back a 640x480 that happens to
        // be 4:3 -- this trades the 16:9 crop away for frame, not for resolution.
        let fourThree = device.formats.filter { f in
            isFourThree(f) && dims(f).height >= targetHeight && canRun60(f)
        }
        // Exactly 1080p, which every iPhone rear camera offers at 60fps. Not "<= 1080p": a
        // range would let a device with an unusual format list quietly land somewhere smaller,
        // and 1080p is the resolution this pipeline is tuned around.
        let exact = device.formats.filter { f in
            let d = dims(f)
            return d.width == targetWidth && d.height == targetHeight && canRun60(f)
        }
        // Fallback for anything that genuinely cannot do 1080p60: the largest format that is
        // still no bigger than 1080p and can hold 60fps, then the largest that can hold 60fps
        // at all. Never silently leaves activeFormat unset the way the old eligibility filter
        // could -- that would fall back to the session preset's own conservative default rate.
        let underBudget = device.formats.filter { f in
            let d = dims(f)
            return d.width <= targetWidth && d.height <= targetHeight && canRun60(f)
        }
        let anySixty = device.formats.filter(canRun60)
        func largest(_ formats: [AVCaptureDevice.Format]) -> AVCaptureDevice.Format? {
            formats.max { a, b in
                Int64(dims(a).width) * Int64(dims(a).height) < Int64(dims(b).width) * Int64(dims(b).height)
            }
        }
        // WIDEST OF THE MATCHES, NOT THE FIRST ONE LISTED.
        //
        // An iPhone's wide camera publishes SEVERAL 1920x1080 formats that can hold 60fps, and
        // they do not see the same thing. Some read the full sensor width; others are cropped
        // from its centre, which AVFoundation reports as a narrower videoFieldOfView. Taking
        // `exact.first` picked whichever the device happened to list first, with nothing in the
        // code expressing a preference -- and on a real phone that landed on a cropped one. Held
        // against the stock Camera app at the same nominal 1x, our preview is visibly tighter:
        // same lens, same nominal zoom, smaller slice of the sensor.
        //
        // That is not only a cosmetic complaint. A narrower field of view is less room for the
        // bar and the athlete's ankles to stay inside, and the two things this pipeline needs
        // most -- a bar tracked all the way through the set, and a nose-to-ankle span for scale
        // -- are exactly what goes missing when the frame is tight. A take that reports
        // "shoulder-to-ankle fallback on 745 of 856 frames" is a take whose head left the shot.
        //
        // Field of view is the property that distinguishes these formats, so it is what is
        // chosen on. Dimensions and frame rate are already pinned by the filters above, so this
        // only ever picks between formats that are otherwise equivalent.
        //
        // HDR BREAKS THE TIE, BECAUSE TWO FORMATS AT THE SAME FIELD OF VIEW ARE NOT EQUAL.
        //
        // A device typically publishes the same 1080p60 geometry twice, once with video HDR
        // support and once without. Field of view cannot separate those, so without a second
        // criterion the choice between them is again whatever the array happened to list first.
        // The HDR one is strictly the better input here: see enableVideoHdr below for why that
        // matters to tracking and not only to how the preview looks.
        func bestFormat(_ formats: [AVCaptureDevice.Format]) -> AVCaptureDevice.Format? {
            formats.max { a, b in
                if a.videoFieldOfView != b.videoFieldOfView {
                    return a.videoFieldOfView < b.videoFieldOfView
                }
                return !a.isVideoHDRSupported && b.isVideoHDRSupported
            }
        }
        // 120 FIRST, AT THE SAME GEOMETRY, OR 60 UNCHANGED.
        //
        // Preferred, never required -- the same shape as the 4:3 preference above. Every filter
        // that decides SHAPE (4:3, exactly 1080p) is reapplied here with the high-rate
        // eligibility test on top, so asking for 120 can only ever pick between formats that
        // were already acceptable. A device that publishes no clean 120 format falls straight
        // through to the 60 selection below, byte for byte what every build before this did.
        let fourThreeFast = fourThree.filter(isAcceptableHighRate)
        let exactFast = exact.filter(isAcceptableHighRate)
        // SHAPE BEFORE RATE. Scott, 2026-09-29, holding the two previews side by side: "Fix the
        // ratio on the camera. Ours is obviously the more zoomed in one." It was: the phone
        // publishes no clean 120fps format at 4:3, so `fourThreeFast ?? exactFast` walked past
        // every 4:3 format to a 16:9 one at 120, and the log said "16:9 fallback" on every take
        // since 120 was asked for. In portrait a 16:9 readout is only 9/16 as wide as it is
        // tall where 4:3 is 3/4 -- a third less picture down each side, which is exactly the
        // plate rack and the window that were missing. The 4:3 preference above was written to
        // be preferred-never-required, and the high-rate preference has to rank UNDER it: a 4:3
        // frame at 60 beats a 16:9 one at 120. 120 is still taken whenever 4:3 offers it.
        // RATE BEFORE SHAPE, REVISED THE SAME DAY. Scott, after one set on the 4:3-at-60 build:
        // "keeping the fps higher is better ... Isn't the camera more accurate at 120fps? We
        // should go back. We need to speed up the processing and saving speed without limiting
        // what the camera can do." So 120 ranks first again, and the shape is kept wherever the
        // phone can give both: a 4:3 format at 120 that reads the sensor BINNED (softer, the
        // one thing isAcceptableHighRate refused) is taken ahead of the 16:9 crop at 120 --
        // thinning the readout, not cutting the picture -- and only a phone with no 4:3 at 120
        // at all falls to the 16:9 crop, then to 4:3 at 60.
        func isHighRateWithFocus(_ format: AVCaptureDevice.Format) -> Bool {
            if format.autoFocusSystem == .none { return false }
            let topsOutAbove = format.videoSupportedFrameRateRanges.contains { $0.maxFrameRate > maxAcceptableFrameRate }
            return !topsOutAbove && canRun(format, at: preferredFrameRate)
        }
        let fourThreeFastBinned = fourThree.filter { isHighRateWithFocus($0) && !isAcceptableHighRate($0) }
        let fastChoice = bestFormat(fourThreeFast) ?? bestFormat(fourThreeFastBinned) ?? bestFormat(exactFast)
        let fourThreeAtSixty = bestFormat(fourThree)
        guard let chosen = fastChoice ?? fourThreeAtSixty ?? bestFormat(exact)
            ?? largest(underBudget) ?? largest(anySixty)
        else {
            logDiag("WARNING: no format supports \(Int(targetFrameRate))fps -- leaving device default")
            return
        }
        // The rate we actually got, not the one we wanted -- every downstream number is sampled
        // at this interval, and the diagnostics have to say which it was.
        let highRate = fastChoice != nil
        let chosenRate = highRate ? preferredFrameRate : targetFrameRate
        activeCaptureFrameRate = chosenRate
        // One exact duration for both min and max pins the rate rather than leaving the device
        // free to drop frames under load, which would put a variable, unrecorded sample interval
        // underneath every velocity number.
        let frameDuration = CMTime(value: 1, timescale: CMTimeScale(chosenRate))
        do {
            try device.lockForConfiguration()
            device.activeFormat = chosen
            device.activeVideoMinFrameDuration = frameDuration
            device.activeVideoMaxFrameDuration = frameDuration
            enableVideoHdr(on: device, format: chosen)
            // THE ULTRA-WIDE'S LENS DISTORTION, CORRECTED ON PURPOSE (2026-11-24). iOS corrects it
            // by default where the lens supports it, and nothing here had ever said so. Every
            // ruler in the scale blend assumes a pinhole camera -- a plate's diameter, a bone's
            // length, the LiDAR floor distance -- and an uncorrected 0.5x frame bends straight
            // lines near its edges. Set explicitly and logged on its own line, so a phone where
            // it is unsupported is visible in the export rather than assumed.
            if device.isGeometricDistortionCorrectionSupported {
                device.isGeometricDistortionCorrectionEnabled = true
            }
            device.unlockForConfiguration()
            logDiag("distortion correction: \(device.isGeometricDistortionCorrectionSupported ? (device.isGeometricDistortionCorrectionEnabled ? "on" : "off") : "unsupported on this lens")")
            let d = dims(chosen)
            // The field of view goes in the log because it is the number that separates two
            // formats the previous line reports identically -- without it, a tight preview and
            // a full-width one are indistinguishable in the diagnostics.
            // WHAT 60fps COSTS IN FIELD OF VIEW, STATED RATHER THAN INFERRED.
            //
            // bestFormat picks the widest format that can hold 60fps, which is the widest we
            // can have -- but not necessarily the widest the LENS has. A device's full-sensor
            // formats often top out at 30fps, so pinning 60 can quietly hand back a narrower
            // frame than the stock Camera app shows at the same nominal 1x. That is a real
            // trade (60fps is what the velocity numbers are sampled from) and worth making,
            // but it is not worth making invisibly: "ours looks more zoomed in than Apple's"
            // is unanswerable without both numbers side by side, and this is the only place
            // that knows them.
            let widestAnyRate = device.formats.map(\.videoFieldOfView).max() ?? chosen.videoFieldOfView
            logDiag(
                "activeFormat set: \(d.width)x\(d.height) @ \(Int(chosenRate))fps"
                    + "\(highRate ? (chosen.isVideoBinned ? " (high-rate, BINNED, AF-capable)" : " (high-rate, unbinned, AF-capable)") : " (capped)"), "
                    + "aspect \(String(format: "%.2f", Double(d.width) / Double(max(d.height, 1))))"
                    + "\(isFourThree(chosen) ? " (4:3, matches Camera app)" : " (16:9 fallback)") "
                    + "fov \(String(format: "%.1f", chosen.videoFieldOfView))deg "
                    + "(widest this lens offers at any rate: \(String(format: "%.1f", widestAnyRate))deg) "
                    + "hdr \(chosen.isVideoHDRSupported ? (device.isVideoHDREnabled ? "on" : "supported-but-off") : "unsupported") "
                    + "of \(exact.count) matching format(s)"
            )
        } catch {
            logDiag("WARNING: failed to set capture format: \(error.localizedDescription)")
        }
    }

    /// HDR ON, ASKED FOR RATHER THAN LEFT TO THE DEVICE.
    ///
    /// The preview was held against the stock Camera app in a gym with two sunlit windows behind
    /// the rack, and ours was visibly worse: blown highlights across the glass, the bar and the
    /// plates sunk into shadow against them. Some of that gap is honest -- the Camera app's still
    /// is a multi-frame Smart HDR composite and a 60fps video stream cannot be -- but extended
    /// dynamic range within a single frame is available to video capture, and we were not asking
    /// for it.
    ///
    /// This is a tracking change, not a cosmetic one. Every number this pipeline produces starts
    /// with Vision finding joints and the detector finding a plate, and both are matching on
    /// local contrast. A backlit lifter crushed toward black in front of a blown window is the
    /// case where that contrast is thinnest, and it shows in the diagnostics that came back from
    /// exactly that rack: wrist confidence in the 60s-70s, the implement tracker averaging 51%,
    /// the plate detector boxing a 10x53px sliver at the frame edge. Recovering shadow detail on
    /// the athlete's side of the exposure is the input those all read from.
    ///
    /// Set explicitly rather than trusted to `automaticallyAdjustsVideoHDREnabled`. That property
    /// defaults to true and would usually turn HDR on by itself -- but it is the device deciding,
    /// it can be left off by a format change, and "usually" is not something the log could ever
    /// show. Turning the automatic behaviour off and stating the value makes it a setting this
    /// code owns and reports, which is the difference between knowing HDR was on for a take and
    /// assuming it.
    ///
    /// The caller already holds the configuration lock, and this must run AFTER activeFormat is
    /// assigned: isVideoHDREnabled is a property of the active format, and setting it before the
    /// format change would be discarded.
    private func enableVideoHdr(on device: AVCaptureDevice, format: AVCaptureDevice.Format) {
        guard format.isVideoHDRSupported else { return }
        device.automaticallyAdjustsVideoHDREnabled = false
        device.isVideoHDREnabled = true
    }

    // Never set anywhere else in this file -- setFocusPoint's .autoFocus/.autoExpose are a
    // one-shot tap-to-focus response, not the default running state, so without this call a
    // fresh AVCaptureDevice is left at whatever focus/exposure mode it happened to power on
    // with. That's usually continuous already, EXCEPT right after applyHighestFrameRate above
    // changes activeFormat: some formats (especially high-fps ones near the top of a device's
    // range) don't support continuous AF/AE at all, and switching activeFormat can silently drop
    // the device out of continuous mode even on formats that do -- exactly the persistent,
    // uniform out-of-focus blur reported in testing (present under the old ARKit pipeline too,
    // which independently hit the same "pick the fastest format, never re-affirm continuous
    // focus after" gap). Called AFTER applyHighestFrameRate, not before, since it's the format
    // change that can invalidate this -- setting it first would just get silently reset.
    private func applyContinuousFocusAndExposure(to device: AVCaptureDevice) {
        do {
            try device.lockForConfiguration()
            if device.isFocusModeSupported(.continuousAutoFocus) {
                device.focusMode = .continuousAutoFocus
            } else if device.isFocusModeSupported(.autoFocus) {
                // Some high-fps formats only support one-shot autofocus -- better to refocus
                // once at the current distance than stay locked wherever the device woke up.
                device.focusMode = .autoFocus
            }
            if device.isExposureModeSupported(.continuousAutoExposure) {
                device.exposureMode = .continuousAutoExposure
            }
            // WHITE BALANCE, FOR THE SAME REASON AND WITH THE SAME TIMING.
            //
            // This function re-affirmed focus and exposure after a format change and left white
            // balance to whatever the device happened to be in, which is the identical gap one
            // property over. Held against the stock Camera app in a gym lit by fluorescents and
            // a bank of daylight windows, our preview came back visibly warm -- the yellow cast
            // is a white balance stuck at a colour temperature the scene stopped having.
            //
            // Not only how it looks. The plate detector and Vision's joint matching both read
            // local contrast, and a global warm cast compresses the separation between a
            // chrome bar, a black rubber plate and a skin tone -- the three things this
            // pipeline most needs to tell apart. Same argument enableVideoHdr makes above.
            if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
                device.whiteBalanceMode = .continuousAutoWhiteBalance
            } else if device.isWhiteBalanceModeSupported(.autoWhiteBalance) {
                device.whiteBalanceMode = .autoWhiteBalance
            }
            device.unlockForConfiguration()
            logDiag(
                "focus/exposure mode set: focus=\(device.focusMode.rawValue) "
                    + "exposure=\(device.exposureMode.rawValue) "
                    + "whiteBalance=\(device.whiteBalanceMode.rawValue)"
            )
        } catch {
            logDiag("WARNING: failed to set continuous focus/exposure: \(error.localizedDescription)")
        }
    }

    // MARK: - Recording (record-first, analyze-later -- see file comment)


    /// Matches the live buffers to the size the file path decodes to (see
    /// analysisDecodeMaxDimension). Without this the two feeders hand Vision different pixels
    /// and the traces stop being comparable -- which is the whole failure mode Phase 5b has to
    /// avoid, because the one being calibrated against a bar sensor has to be the one that runs.
    private func applyLiveAnalysisBufferSize(for device: AVCaptureDevice) {
        guard Self.liveAnalysisEnabled else { return }
        guard let output = videoDataOutput else { return }
        // THE SIZE KEYS ARE WHAT CRASHED THE CAMERA IN BUILD 510, AND THEY ARE NOT COMING BACK.
        //
        // This used to add kCVPixelBufferWidthKey/HeightKey here to make the live buffers match
        // what the file path decodes to. AVCaptureVideoDataOutput accepts those keys only for
        // sizes the source can actually deliver, and rejects anything else by RAISING an
        // Objective-C exception from the property setter -- which Swift cannot catch, so the app
        // force-closed the instant the camera opened. Reported on-device: "it's crashing when I
        // click on record, I can't film a set." The whole live path was switched off to stop the
        // bleeding rather than diagnosed, which is why it stayed off.
        //
        // The pixel FORMAT is safe and is all this needs. Matching the two feeders' resolution is
        // still the right goal -- a trace calibrated against a bar sensor has to come from the
        // same pixels the file path produces -- so the scaling moves to the analysis step, where
        // it is a Vision request option rather than a demand on the capture hardware, and a
        // refusal there is a value we can read instead of a crash we cannot.
        liveSetupBreadcrumb("videoSettings (pixel format only)")
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        clearLiveSetupBreadcrumb()
        let dims = CMVideoFormatDescriptionGetDimensions(device.activeFormat.formatDescription)
        logDiag("live analysis buffers: \(dims.width)x\(dims.height) (format's own size, never requested)")
    }

    /// A STRIDE IS A TARGET RATE, NOT A FRAME COUNT.
    ///
    /// The caller's number is written against a 60fps baseline ("every 2nd frame still gives a
    /// 30fps-equivalent trace on a 60fps recording"). Raising capture to 120 silently turned
    /// that same 2 into 60Hz -- double the Vision work, measured on a real phone as a 25.6s clip
    /// going from ~19s of analysis to 66s. So it is scaled to whatever the camera actually ran
    /// at. Lives here rather than inline in analyzeRecording because the live path has to reach
    /// the SAME number: two feeders sampling different frames is two different measurements.
    /// See liveAnalysisResult. Half the target rate (15Hz at a 30Hz target) with no gap over a
    /// quarter second; the live run skips frames by cadence, so a healthy take sits well above.
    private static let minLiveCoverage = 0.5
    private static let maxLiveInterFrameGapSeconds = 0.25
    /// A UNILATERAL LIFT'S WORKING WRIST MAY NOT BE UNSEEN FOR LONGER THAN THIS ON THE LIVE PATH.
    /// Rep-sized, not jitter-sized: the 2026-11-09 replay put the damage at holes that hold a rep
    /// (a 2.3s hole deletes reps; scattered sub-quarter-second dropouts never change a count), and
    /// the live dumbbell takes of 2026-11-06 and 11-10 lose their working wrist for 0.3-1.0s on
    /// ordinary frames, so the body gate's quarter second here would send every one of them to the
    /// file for nothing. The three that lost a pull held 1.36s, 2.30s and 2.46s. A take that fails
    /// it is read again from the saved file, which decodes every frame at full resolution; whether
    /// that recovers the hand is what the next row take's `wristGaps` on both paths will show.
    private static let maxLiveWorkingWristGapSeconds = 1.0

    /// Set at Record from the caller: whether THIS take is a one-arm lift, so the gate reads the
    /// working wrist. Silence means bilateral, which is every take before this existed.
    private var liveUnilateralLift = false

    /// One body-producing frame's wrists into the per-wrist gap and travel counters. Static and
    /// fed by both feeders through the one per-frame function, so the live and file paths record
    /// the same numbers -- the comparison the next take is for.
    fileprivate static func recordWristSighting(
        state: AvFrameRunState,
        at t: Double,
        left: (x: Double, y: Double)?,
        right: (x: Double, y: Double)?
    ) {
        if let left = left {
            if let prev = state.previousLeftWristTimestamp, t - prev > (state.maxLeftWristGapSeconds ?? 0) {
                state.maxLeftWristGapSeconds = t - prev
            }
            state.previousLeftWristTimestamp = t
            state.leftWristMinY = min(state.leftWristMinY ?? left.y, left.y)
            state.leftWristMaxY = max(state.leftWristMaxY ?? left.y, left.y)
        }
        if let right = right {
            if let prev = state.previousRightWristTimestamp, t - prev > (state.maxRightWristGapSeconds ?? 0) {
                state.maxRightWristGapSeconds = t - prev
            }
            state.previousRightWristTimestamp = t
            state.rightWristMinY = min(state.rightWristMinY ?? right.y, right.y)
            state.rightWristMaxY = max(state.rightWristMaxY ?? right.y, right.y)
        }
        if left != nil || right != nil {
            if let prev = state.previousEitherWristTimestamp, t - prev > (state.maxEitherWristGapSeconds ?? 0) {
                state.maxEitherWristGapSeconds = t - prev
            }
            state.previousEitherWristTimestamp = t
        }
    }

    /// The wrist that TRAVELLED further vertically is the working one -- the same rule
    /// workingHandForUnilateral applies in JS, read here so the native gate needs no side from the
    /// caller (Vision's left/right is mirror-dependent, so a declared side cannot be trusted to
    /// name the right joint). Nil until a wrist has been seen.
    fileprivate static func workingWristGapSeconds(_ state: AvFrameRunState) -> (side: String, gap: Double)? {
        let leftTravel = (state.leftWristMaxY ?? 0) - (state.leftWristMinY ?? 0)
        let rightTravel = (state.rightWristMaxY ?? 0) - (state.rightWristMinY ?? 0)
        if state.leftWristMinY == nil && state.rightWristMinY == nil { return nil }
        if leftTravel >= rightTravel {
            return ("left", state.maxLeftWristGapSeconds ?? 0)
        }
        return ("right", state.maxRightWristGapSeconds ?? 0)
    }

    // THE ATHLETE IS THE PERSON HOLDING THE OBJECT. A SECOND PERSON IN THE PICTURE IS NOT THEM.
    //
    // Vision returns one observation per person it finds, in no promised order, and every reader
    // here took `results?.first`. With a friend standing beside the lift (round thirty set 3,
    // 2026-11-30, build 888) the trace hopped between two bodies: a five-rep squat read 2 reps, an
    // eight-rep RDL read 0 with the bar "drifting" 95cm, and a five-jump set read 7.
    //
    // Scott, the same day: "How does it know the athlete? What if a coach is moving? Has to be
    // attached to the item, barbell, kb, whatever the object is, not just movement. If I have two
    // 6'3 people next to each other with similar builds how does it know? That's where the AI
    // overwatch comes in."
    //
    // So this is overwatch's question, answered the way overwatch answers everything: by holding
    // the body tracker against the object tracker. Three rules, in this order.
    //   1. THE OBJECT. The object detector's sightings of this lift's implement (every candidate
    //      of the class, BEFORE it is checked against any body, plus a held lock) are compared
    //      with each person's wrists, in that person's own shoulder widths. When exactly one
    //      person has a hand at the object, that person is the athlete; if it is not the one being
    //      followed, the trace hands over after a short run of frames.
    //   2. CONTINUITY. With the object silent, or with two people both at an object (a spotter, a
    //      second lifter in the next rack), the athlete is the body nearest where the athlete was
    //      last frame. Movement alone never hands the trace to somebody else.
    //   3. THE MIDDLE OF THE PICTURE, only on a take with no object sightings at all (a jump): the
    //      body nearest the vertical centre line starts the take, and takes over if it stays
    //      clearly more central than the followed one.
    // Nothing is refused: one body is always followed, and the counts go in the export.
    private static let athleteHandoverMargin = 0.1
    private static let athleteCentreHandoverFrames = 8
    private static let athleteObjectHandoverFrames = 3
    private static let athleteConfirmedAfterFrames = 10
    private static let athleteObjectHandoverFramesOnceConfirmed = 30
    /// A hand within this many of the person's own shoulder widths of an object is holding it.
    private static let athleteHoldsWithinShoulderWidths = 1.0
    private static let fallbackShoulderWidth = 0.15

    private struct BodyInView {
        let observation: VNHumanBodyPoseObservation
        let centre: (x: Double, y: Double)
        let wrists: [(x: Double, y: Double)]
        let shoulderWidth: Double
    }

    private static func bodyInView(_ observation: VNHumanBodyPoseObservation) -> BodyInView? {
        guard let points = try? observation.recognizedPoints(.all) else { return nil }
        let seen = points.filter { $0.value.confidence > 0.1 }
        guard !seen.isEmpty else { return nil }
        let x = seen.values.reduce(0.0) { $0 + Double($1.location.x) } / Double(seen.count)
        let y = seen.values.reduce(0.0) { $0 + Double($1.location.y) } / Double(seen.count)
        var wrists: [(x: Double, y: Double)] = []
        for name in [VNHumanBodyPoseObservation.JointName.leftWrist, VNHumanBodyPoseObservation.JointName.rightWrist] {
            if let p = seen[name] { wrists.append((x: Double(p.location.x), y: Double(p.location.y))) }
        }
        var shoulderWidth = fallbackShoulderWidth
        if let l = seen[VNHumanBodyPoseObservation.JointName.leftShoulder], let r = seen[VNHumanBodyPoseObservation.JointName.rightShoulder] {
            let w = hypot(Double(l.location.x - r.location.x), Double(l.location.y - r.location.y))
            if w > 0.02 { shoulderWidth = w }
        }
        return BodyInView(observation: observation, centre: (x: x, y: y), wrists: wrists, shoulderWidth: shoulderWidth)
    }

    /// How far a point is from a box, zero inside it. Normalized image units.
    private static func distance(from point: (x: Double, y: Double), to box: CGRect) -> Double {
        let dx = max(Double(box.minX) - point.x, 0, point.x - Double(box.maxX))
        let dy = max(Double(box.minY) - point.y, 0, point.y - Double(box.maxY))
        return hypot(dx, dy)
    }

    /// The nearest a hand of this person comes to any sighting of the object, in their own
    /// shoulder widths. nil with no hands or no sightings.
    private static func holdDistance(_ body: BodyInView, objects: [CGRect]) -> Double? {
        var best: Double?
        for wrist in body.wrists {
            for object in objects {
                let d = distance(from: wrist, to: object) / body.shoulderWidth
                if best == nil || d < (best ?? d) { best = d }
            }
        }
        return best
    }

    /// OVERWATCH'S RECORD OF THE CHOICE, so its numbers can be learned between takes like its
    /// other three (shared/overwatch-learning.ts): one row per frame with several people in view,
    /// [seconds, people, followed person's hand-to-object distance, the nearest other person's,
    /// who decided]. Distances in shoulder widths, -1 when unknown. Decided by: 0 the same person
    /// as last frame, 1 the object handed over, 2 the middle of the picture handed over, 3 the
    /// object started the take, 4 the middle of the picture started it.
    private static let athleteChoiceLogLimit = 300
    private static func logChoice(
        _ state: AvFrameRunState, at seconds: Double, bodies: [BodyInView], distances: [Double?], chosen: Int, decidedBy: Double
    ) {
        guard state.athleteChoiceLog.count < athleteChoiceLogLimit else { return }
        var nearestOther = -1.0
        for i in bodies.indices where i != chosen {
            if let d = distances[i], nearestOther < 0 || d < nearestOther { nearestOther = d }
        }
        let rounded: (Double) -> Double = { ($0 * 1000).rounded() / 1000 }
        state.athleteChoiceLog.append([
            rounded(seconds), Double(bodies.count), rounded(distances[chosen] ?? -1), rounded(nearestOther), decidedBy,
        ])
    }

    fileprivate static func athlete(
        among observations: [VNHumanBodyPoseObservation], objects: [CGRect], at seconds: Double, state: AvFrameRunState
    ) -> VNHumanBodyPoseObservation? {
        var bodies: [BodyInView] = []
        for observation in observations {
            if let body = bodyInView(observation) { bodies.append(body) }
        }
        guard !bodies.isEmpty else { return observations.first }
        if bodies.count > state.mostBodiesInOneFrame { state.mostBodiesInOneFrame = bodies.count }
        if bodies.count == 1 {
            state.athleteCentre = bodies[0].centre
            state.framesAnotherBodyMoreCentral = 0
            state.framesObjectNamesAnotherBody = 0
            return bodies[0].observation
        }
        state.framesWithSeveralBodies += 1
        if !objects.isEmpty { state.objectSeenThisTake = true }

        var mostCentral = 0
        for i in bodies.indices where abs(bodies[i].centre.x - 0.5) < abs(bodies[mostCentral].centre.x - 0.5) { mostCentral = i }
        let distances = bodies.map { holdDistance($0, objects: objects) }
        var holders: [Int] = []
        for i in bodies.indices {
            if let d = distances[i], d <= athleteHoldsWithinShoulderWidths { holders.append(i) }
        }
        let namedByObject: Int? = holders.count == 1 ? holders[0] : nil
        if namedByObject != nil { state.framesObjectNamedTheAthlete += 1 }

        guard let last = state.athleteCentre else {
            let start = namedByObject ?? mostCentral
            state.athleteCentre = bodies[start].centre
            logChoice(state, at: seconds, bodies: bodies, distances: distances, chosen: start, decidedBy: namedByObject != nil ? 3 : 4)
            return bodies[start].observation
        }
        var followed = 0
        var followedDistance = hypot(bodies[0].centre.x - last.x, bodies[0].centre.y - last.y)
        for i in bodies.indices {
            let d = hypot(bodies[i].centre.x - last.x, bodies[i].centre.y - last.y)
            if d < followedDistance {
                followed = i
                followedDistance = d
            }
        }

        // 1. The object names somebody else: hand over after a short run. Once the object has
        // named the FOLLOWED body for a while (they have been seen holding it), a rival needs a
        // long run of holding it alone: plates on a rack beside a bystander are an object too.
        if let named = namedByObject, named == followed { state.framesObjectConfirmedFollowed += 1 }
        let handoverRun = state.framesObjectConfirmedFollowed >= athleteConfirmedAfterFrames
            ? athleteObjectHandoverFramesOnceConfirmed : athleteObjectHandoverFrames
        if let named = namedByObject, named != followed {
            state.framesObjectNamesAnotherBody += 1
            if state.framesObjectNamesAnotherBody >= handoverRun {
                state.framesObjectConfirmedFollowed = 0
                state.framesObjectNamesAnotherBody = 0
                state.framesAnotherBodyMoreCentral = 0
                state.athleteHandoversByObject += 1
                state.athleteCentre = bodies[named].centre
                logChoice(state, at: seconds, bodies: bodies, distances: distances, chosen: named, decidedBy: 1)
                return bodies[named].observation
            }
        } else {
            state.framesObjectNamesAnotherBody = 0
        }

        // 3. No object on this take at all: the middle of the picture may take over.
        if !state.objectSeenThisTake,
           abs(bodies[followed].centre.x - 0.5) - abs(bodies[mostCentral].centre.x - 0.5) > athleteHandoverMargin {
            state.framesAnotherBodyMoreCentral += 1
            if state.framesAnotherBodyMoreCentral >= athleteCentreHandoverFrames {
                state.framesAnotherBodyMoreCentral = 0
                state.athleteHandoversByCentre += 1
                state.athleteCentre = bodies[mostCentral].centre
                logChoice(state, at: seconds, bodies: bodies, distances: distances, chosen: mostCentral, decidedBy: 2)
                return bodies[mostCentral].observation
            }
        } else {
            state.framesAnotherBodyMoreCentral = 0
        }

        // 2. Continuity.
        state.athleteCentre = bodies[followed].centre
        logChoice(state, at: seconds, bodies: bodies, distances: distances, chosen: followed, decidedBy: 0)
        return bodies[followed].observation
    }

    /// THE 3D POSE FOLLOWS THE SAME PERSON. Its request picks a person of its own; with several
    /// people in view the skeleton whose root lands nearest the athlete is read, and a skeleton
    /// that lands on somebody else is not emitted (counted: body3DOfAnotherPerson).
    private static let body3DBelongsWithin = 0.2
    /// A hand farther than this from both of the athlete's wrists (normalized image units) is
    /// somebody else's.
    private static let handBelongsWithin = 0.12
    @available(iOS 17.0, *)
    fileprivate static func athleteBody3D(among results: [VNObservation]?, state: AvFrameRunState) -> VNHumanBodyPose3DObservation? {
        let all = (results ?? []).compactMap { $0 as? VNHumanBodyPose3DObservation }
        guard let first = all.first else { return nil }
        guard state.mostBodiesInOneFrame > 1, let athlete = state.athleteCentre else { return first }
        var best: VNHumanBodyPose3DObservation?
        var bestDistance = Double.greatestFiniteMagnitude
        for observation in all {
            guard let root = try? observation.pointInImage(.root) else { continue }
            let d = hypot(Double(root.x) - athlete.x, Double(root.y) - athlete.y)
            if d < bestDistance {
                best = observation
                bestDistance = d
            }
        }
        guard let chosen = best else { return first }
        if bestDistance > body3DBelongsWithin {
            state.body3DOfAnotherPerson += 1
            return nil
        }
        return chosen
    }

    /// How many people Vision saw and who decided the athlete, for the export. Records and gates
    /// nothing (Rule #1).
    fileprivate static func bodiesInViewTelemetry(_ state: AvFrameRunState) -> [String: Any] {
        return [
            "mostInOneFrame": state.mostBodiesInOneFrame,
            "framesWithSeveral": state.framesWithSeveralBodies,
            "framesObjectNamedAthlete": state.framesObjectNamedTheAthlete,
            "handoversByObject": state.athleteHandoversByObject,
            "handoversByCentre": state.athleteHandoversByCentre,
            "body3DOfAnotherPerson": state.body3DOfAnotherPerson,
            "handsOfAnotherPerson": state.handsOfAnotherPerson,
            "choices": state.athleteChoiceLog,
        ]
    }

    /// The export's account of the hand: every gap, and which wrist the gate would read.
    /// Records and gates nothing by itself (Rule #1).
    fileprivate static func wristGapTelemetry(_ state: AvFrameRunState) -> [String: Any] {
        var out: [String: Any] = [:]
        if let v = state.maxLeftWristGapSeconds { out["left"] = v }
        if let v = state.maxRightWristGapSeconds { out["right"] = v }
        if let v = state.maxEitherWristGapSeconds { out["either"] = v }
        if let working = workingWristGapSeconds(state) {
            out["workingSide"] = working.side
            out["working"] = working.gap
        }
        return out
    }

    private func effectiveSampleStride(baseline: Int) -> Int {
        let rateRatio = max(1.0, activeCaptureFrameRate / 60.0)
        return max(1, Int((Double(max(1, baseline)) * rateRatio).rounded()))
    }

    /// What the LiDAR floor scan found before this take, carried into the recording result.
    /// Nil until a scan ran; reset at every Record so one take's floor is never another's.
    private var lastLidarScan: (result: AvLidarFloorScan.Result?, note: String)?
    private var activeLidarScan: AvLidarFloorScan?
    /// What became of each depth frame in this take's floor scan (AvLidarFloorScan.counts).
    private var lastLidarScanCounts: [String: Any]?
    /// The longest Record may wait on the floor scan before recording starts anyway (Rule #1).
    private static let lidarScanTimeoutSeconds: TimeInterval = 1.5
    /// A floor reading that worked, kept for the life of this camera session: the tripod has not
    /// moved between sets of one open camera, so only the first take of a session pays for the scan.
    private var cachedLidarScan: (session: AVCaptureSession, result: AvLidarFloorScan.Result)?
    /// The depth picture of the scene from the same scan (see AvLidarFloorScan.Scene). Kept apart
    /// from the floor result because a scan that saw no floor still saw the scene.
    private var lastLidarScene: AvLidarFloorScan.Scene?
    private var cachedLidarScene: (session: AVCaptureSession, scene: AvLidarFloorScan.Scene)?
    /// THE SECOND LOOK (2026-12-22). A later take of one open camera used to reuse the first
    /// take's floor reading and never look again, so nothing could say whether that one reading
    /// was a good one. It now scans again at Record, with the athlete at the phone and the floor
    /// clear, exactly as the first take did. The FIRST reading still gives the take its distance
    /// (no number moves); the new one is sent beside it so the two can be held against each other.
    private var lastLidarRecheck: (result: AvLidarFloorScan.Result?, note: String, scene: AvLidarFloorScan.Scene?)?

    @objc func startRecording(_ call: CAPPluginCall) {
        guard let movieOutput = self.movieOutput else {
            call.reject("Recording not available")
            return
        }
        guard !movieOutput.isRecording else {
            call.reject("Already recording")
            return
        }
        lastLidarScan = nil
        lastLidarScene = nil
        lastLidarScanCounts = nil
        lastLidarRecheck = nil
        var recheckOnly = false
        if call.getBool("lidarFloorScan") == true, let cached = cachedLidarScan, cached.session === self.session {
            lastLidarScan = (cached.result, "reused from this camera session")
            if let scene = cachedLidarScene, scene.session === self.session { lastLidarScene = scene.scene }
            // Look again unless the caller says not to, or a scan is already under way.
            guard call.getBool("lidarFloorRecheck") != false, AvLidarFloorScan.isAvailable, activeLidarScan == nil else {
                beginRecording(call)
                return
            }
            recheckOnly = true
        }
        // THE FOURTH SYSTEM'S ONE READING -- see AvLidarFloorScan. Only when the caller asks and
        // the phone has LiDAR; the main session pauses for the scan (two sessions cannot hold the
        // camera at once) and starts again whatever the scan found. Nothing here can stop the
        // recording: every path below ends in beginRecording.
        guard call.getBool("lidarFloorScan") == true, AvLidarFloorScan.isAvailable,
              let session = self.session, activeLidarScan == nil else {
            if call.getBool("lidarFloorScan") == true && !AvLidarFloorScan.isAvailable {
                lastLidarScan = (nil, "no LiDAR on this phone")
            }
            beginRecording(call)
            return
        }
        let device = currentInput?.device
        let savedFormat = device?.activeFormat
        let savedZoom = device?.videoZoomFactor
        let savedMinDuration = device?.activeVideoMinFrameDuration
        let savedMaxDuration = device?.activeVideoMaxFrameDuration
        let scan = AvLidarFloorScan(motion: motionManager, portrait: captureOrientation == .portrait)
        activeLidarScan = scan
        let isRecheck = recheckOnly
        logDiag(isRecheck ? "lidar: looking at the floor again before recording" : "lidar: measuring the floor before recording")
        Self.sessionQueue.async {
            session.stopRunning()
            scan.run(timeout: Self.lidarScanTimeoutSeconds) { result, note in
                Self.sessionQueue.async {
                    // The dialog may have closed during the scan: never restart a session that
                    // stop() has already torn down.
                    let stillCurrent = DispatchQueue.main.sync { self.session === session }
                    // THE LIVE 0.5x-WITH-LiDAR TRY NO LONGER RUNS HERE (2026-12-18). Build 982, first
                    // take after a launch, camera on 1x: the preview went black and no video was
                    // recorded. The try opened the 0.5x camera and the LiDAR camera, which shares
                    // the 1x sensor, in a second session in the middle of the athlete's take. Its
                    // answer was already in (0.5x beside LiDAR runs at 60fps on this phone), and a
                    // test may never cost a take (Rule #1). The phone's camera list is still
                    // recorded at every take (AvMultiCamProbe.capabilities, reads only).
                    if stillCurrent {
                        // GIVE THE 1x SENSOR BACK BEFORE THE CAMERA STARTS AGAIN (2026-12-18). The
                        // LiDAR camera is built on the 1x sensor and the scan set its own format on
                        // it. Started on 0.5x, filming never touched that sensor; started on 1x
                        // (build 982), the preview went black from Record to Stop and no video
                        // was saved. The filming format is put back unconditionally, while the
                        // camera is still stopped, not only when the format object differs.
                        if let device = device, let savedFormat = savedFormat {
                            do {
                                try device.lockForConfiguration()
                                device.activeFormat = savedFormat
                                if let d = savedMinDuration { device.activeVideoMinFrameDuration = d }
                                if let d = savedMaxDuration { device.activeVideoMaxFrameDuration = d }
                                if let z = savedZoom { device.videoZoomFactor = z }
                                self.restoreDepthFormatIfNeeded(on: device)
                                device.unlockForConfiguration()
                            } catch {
                                DispatchQueue.main.async {
                                    self.logDiag("lidar: could not give the filming format back: \(error.localizedDescription)")
                                }
                            }
                        }
                        session.startRunning()
                        // A camera that did not come back gets one more try before the take
                        // starts: a take filmed into a stopped camera saves no video (Rule #1).
                        if !session.isRunning {
                            Thread.sleep(forTimeInterval: Self.cameraRestartRetrySeconds)
                            session.startRunning()
                        }
                        // Said out loud: whether the filming camera really came back after the
                        // LiDAR pause, so a black take names its cause in the debug console.
                        let running = session.isRunning
                        let interrupted = session.isInterrupted
                        DispatchQueue.main.async {
                            self.logDiag("lidar: filming camera restarted running=\(running) interrupted=\(interrupted) after \(note)")
                        }
                    }
                    DispatchQueue.main.async {
                        self.activeLidarScan = nil
                        guard stillCurrent else {
                            call.reject("Camera closed")
                            return
                        }
                        // The LiDAR camera shares the wide sensor; put the filming lens back
                        // exactly as the athlete framed it if the scan moved it.
                        if let device = device, let savedFormat = savedFormat, device.activeFormat !== savedFormat {
                            do {
                                try device.lockForConfiguration()
                                device.activeFormat = savedFormat
                                if let d = savedMinDuration { device.activeVideoMinFrameDuration = d }
                                if let d = savedMaxDuration { device.activeVideoMaxFrameDuration = d }
                                if let z = savedZoom { device.videoZoomFactor = z }
                                self.restoreDepthFormatIfNeeded(on: device)
                                device.unlockForConfiguration()
                            } catch {
                                self.logDiag("lidar: could not restore the filming format: \(error.localizedDescription)")
                            }
                        }
                        if !isRecheck { self.lastLidarScanCounts = scan.counts }
                        if isRecheck {
                            // The first reading stays the take's reading; this one rides beside it.
                            self.lastLidarRecheck = (result, note, scan.scene)
                            if let r = result {
                                self.logDiag(String(
                                    format: "lidar: second look, camera %.3fm above the floor (floor %.0f%% of view, spread %.3fm)",
                                    r.cameraHeightM, r.floorShare * 100, r.spreadM))
                            } else {
                                self.logDiag("lidar: second look found no floor -- \(note)")
                            }
                            self.beginRecording(call)
                            return
                        }
                        if let scene = scan.scene {
                            self.lastLidarScene = scene
                            self.cachedLidarScene = (session, scene)
                            self.logDiag("lidar: scene depth picture \(scene.cols)x\(scene.rows) from \(scene.frames) frame(s)")
                        }
                        if let r = result {
                            self.lastLidarScan = (r, note)
                            self.cachedLidarScan = (session, r)
                            self.logDiag(String(
                                format: "lidar: camera %.3fm above the floor (floor %.0f%% of view, spread %.3fm, %d readings)",
                                r.cameraHeightM, r.floorShare * 100, r.spreadM, r.frames))
                        } else {
                            self.lastLidarScan = (nil, note)
                            self.logDiag("lidar: no floor reading -- \(note)")
                        }
                        self.beginRecording(call)
                    }
                }
            }
        }
    }

    private func beginRecording(_ call: CAPPluginCall) {
        guard let movieOutput = self.movieOutput, !movieOutput.isRecording else {
            call.reject("Recording not available")
            return
        }
        let outputURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("av-\(UUID().uuidString)")
            .appendingPathExtension("mov")
        // Registered before the write starts, not after -- purgeStaleRecordings runs off a
        // start() call this plugin doesn't control the timing of.
        Self.markPathActive(outputURL.path)
        Self.rememberFieldOfView(activeFieldOfViewDeg, forPath: outputURL.path)
        startGravitySampling()
        depthThroughTake?.beginTake()

        // LIVE ANALYSIS IS OPT-IN PER TAKE, AND SILENCE MEANS NO.
        //
        // The context has to be built now, from what the caller says it is about to film, and a
        // caller that says nothing would get a context with no tracking mode -- which on a
        // barbell lift means no object detector and no real-world scale, a materially WORSE
        // trace than the file path would have produced. Degrading a measurement silently is the
        // one outcome worth more than the wait it saves, so an absent liveAnalysis flag leaves
        // this take behaving exactly as it did before Phase 5b existed.
        let liveRequested = call.getBool("liveAnalysis") ?? false
        liveUnilateralLift = call.getBool("unilateralLift") ?? false
        let thermalState = ProcessInfo.processInfo.thermalState
        let liveContext: AvFrameContext? = {
            guard liveRequested else { return nil }
            guard videoDataOutput != nil else {
                logDiag("live analysis skipped: no video data output on this session")
                return nil
            }
            // Vision now runs WHILE the encoder does, rather than after it. The total work is
            // unchanged (same stride, same frames) but the peak is higher, and a phone already
            // in trouble should not be asked. The file path still runs after the take, on a
            // device that has had the whole recording to cool down.
            guard thermalState != .serious && thermalState != .critical else {
                logDiag("live analysis skipped: thermalState=\(thermalStateDescription(thermalState))")
                return nil
            }
            let trackingMode = call.getString("trackingMode")
            // THIS LIFT'S ARBITER NUMBERS, reset for this capture -- see AvTrackerArbiter.reset.
            // Nothing sent means the defaults, which is what every take used before this existed.
            AvTrackerArbiter.reset(from: call.getObject("arbiterTunables"))
            return AvFrameContext(
                // .up, not a derived orientation: the data output's connection already rotated
                // the buffer (see continueStart). The file path cannot do that and derives its
                // own. Same upright image by two routes.
                orientation: .up,
                sampleEveryNthFrame: effectiveSampleStride(baseline: call.getInt("sampleEveryNthFrame") ?? 1),
                detectBox: call.getBool("detectBox") ?? false,
                coreMlTargetLabel: AvCoreMlImplementDetector.targetLabel(forTrackingMode: trackingMode),
                coreMlImplementAvailable: coreMlImplementDetector.isAvailable,
                coreMlSecondaryLabel: AvCoreMlImplementDetector.secondaryLabel(forTrackingMode: trackingMode),
                coreMlSecondaryAvailable: coreMlSecondaryDetector.isAvailable,
                body3DStride: call.getInt("body3DStride") ?? 9,
                handPoseStride: call.getInt("handPoseStride") ?? 1
            )
        }()
        liveContext?.fieldOfViewDeg = activeFieldOfViewDeg
        if liveContext != nil {
            // The same resets analyzeRecording does before a file read -- the detectors and
            // overwatch carry lock state across frames, and last take's lock is not this take's.
            leftImplementTracker.reset()
            rightImplementTracker.reset()
            coreMlImplementDetector.reset()
            coreMlSecondaryDetector.reset()
            cameraStabilizer.reset()
            overwatch.reset()
        }
        // The upload copy needs the data output too, and runs whether or not live analysis was
        // asked for: a coach's video is wanted on every take, a live trace only on some.
        let copyURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("forge-upload-\(UUID().uuidString).mp4")
        let copyAvailable = videoDataOutput != nil
        Self.liveAnalysisQueue.async {
            self.liveRun = liveContext.map { AvLiveAnalysisRun(ctx: $0) }
            self.uploadCopyWriter = copyAvailable
                ? AvUploadCopyWriter(
                    url: copyURL, targetFrameRate: Self.uploadCopyTargetFrameRate,
                    log: { [weak self] in self?.logDiag($0) })
                : nil
        }
        if copyAvailable {
            Self.markPathActive(copyURL.path)
            Self.rememberFieldOfView(activeFieldOfViewDeg, forPath: copyURL.path)
        }

        DispatchQueue.main.async {
            movieOutput.startRecording(to: outputURL, recordingDelegate: self)
            self.logDiag(
                "startRecording -> \(outputURL.lastPathComponent) live=\(liveContext != nil)"
            )
            call.resolve()
        }
    }

    @objc func stopRecording(_ call: CAPPluginCall) {
        // The reported moment: recording ends, the clip is read back through the web view and
        // the upload starts, and that is when the athlete's music stopped.
        ForgeAudioSession.shared.reassertIfNeeded(reason: "stop recording")
        guard let movieOutput = self.movieOutput, movieOutput.isRecording else {
            call.reject("Not recording")
            return
        }
        // Resolved from fileOutput(_:didFinishRecordingTo:...) once the file is actually
        // finalized on disk -- AVCaptureMovieFileOutput writes/closes the container
        // asynchronously, so resolving immediately here could hand JS a path that isn't
        // readable yet.
        self.recordingCall = call
        // Background-execution edge case: a coach can lock the phone the instant after
        // tapping stop, and iOS suspends backgrounded apps within seconds -- wrapping this in
        // an explicit background task requests the OS time to actually finish finalizing the
        // movie container instead of dying mid-write.
        self.backgroundTaskID = UIApplication.shared.beginBackgroundTask(withName: "AvBodyTrackingFinalize") { [weak self] in
            guard let self = self else { return }
            UIApplication.shared.endBackgroundTask(self.backgroundTaskID)
            self.backgroundTaskID = .invalid
        }
        // Closes the live run, if there was one. Async, so the frames already queued ahead of
        // this on liveAnalysisQueue finish first -- marking it inactive from here would throw
        // away the tail of the take, which is the part with the last rep in it.
        // The recording delegate waits on this group before resolving, so the JS side gets the
        // movie path and the upload copy's path in one answer.
        let group = DispatchGroup()
        stopWaitGroup = group
        pendingUploadCopy = nil
        group.enter()
        Self.liveAnalysisQueue.async {
            if let run = self.liveRun {
                run.active = false
                run.elapsedSeconds = Date().timeIntervalSince(run.startedAt)
            }
            let writer = self.uploadCopyWriter
            self.uploadCopyWriter = nil
            guard let writer = writer else {
                group.leave()
                return
            }
            let telemetry = writer.telemetry
            writer.finish { result in
                DispatchQueue.main.async {
                    // Written beside pendingUploadCopy, on main, so both analysis paths read it
                    // from the same place activeCaptureFrameRate is read from.
                    self.lastUploadCopyTelemetry = telemetry
                    self.pendingUploadCopy = result
                    group.leave()
                }
            }
        }
        pendingCameraTilt = stopGravitySampling()
        movieOutput.stopRecording()
    }

    /// Median gravity vector over the recording, as camera pitch and roll in degrees. Pitch is
    /// positive when the lens tilts DOWN toward the floor (a phone propped on a bench looking
    /// down at a lifter), negative when it looks up from the floor; roll is a sideways lean.
    /// Both are zero for a phone held upright in portrait. Nil when CoreMotion gave nothing
    /// (a simulator, or motion updates unavailable), which the diagnostics then simply omit.
    private var pendingCameraTilt: (pitch: Double, roll: Double, samples: Int)?

    private func startGravitySampling() {
        gravityLock.lock()
        gravitySamples.removeAll()
        rawAccelSamples.removeAll()
        gravityLock.unlock()
        guard motionManager.isDeviceMotionAvailable else { return }
        // THE RAW ACCELEROMETER BESIDE THE FUSED GRAVITY (2027-01-02). On 2026-12-28 and 12-29
        // the tilt read 28 to 30 degrees away from LiDAR's own floor on every take. A phone that
        // is standing still reads gravity on its raw accelerometer with no gyroscope involved, so
        // the two side by side say whether the fused reading or the sensor itself is off.
        if motionManager.isAccelerometerAvailable {
            motionManager.accelerometerUpdateInterval = 0.2
            motionManager.startAccelerometerUpdates()
        }
        motionManager.deviceMotionUpdateInterval = 0.2
        motionManager.startDeviceMotionUpdates(to: motionQueue) { [weak self] motion, _ in
            guard let self = self, let motion = motion else { return }
            let raw = self.motionManager.accelerometerData?.acceleration
            self.gravityLock.lock()
            if self.gravitySamples.count < 2_000 {
                self.gravitySamples.append(motion.gravity)
                if let raw = raw { self.rawAccelSamples.append(raw) }
            }
            self.gravityLock.unlock()
        }
    }

    private func stopGravitySampling() -> (pitch: Double, roll: Double, samples: Int)? {
        motionManager.stopDeviceMotionUpdates()
        motionManager.stopAccelerometerUpdates()
        gravityLock.lock()
        let samples = gravitySamples
        let raws = rawAccelSamples
        gravitySamples.removeAll()
        rawAccelSamples.removeAll()
        gravityLock.unlock()
        pendingCameraTiltDetail = nil
        guard !samples.isEmpty else { return nil }
        // Device axes: y up the screen, z out of the screen toward the user. Upright portrait
        // puts gravity at (0, -1, 0). Leaning the phone back so the lens looks down moves
        // gravity toward -z, so pitch = -asin(z) is positive for a lens tilted down.
        let pitches = samples.map { -asin(max(-1, min(1, $0.z))) * 180 / .pi }
        let rolls = samples.map { atan2($0.x, -$0.y) * 180 / .pi }
        // The level reading in full, for the export. Records only.
        func r3(_ v: Double) -> Double { return (v * 1000).rounded() / 1000 }
        func r1(_ v: Double) -> Double { return (v * 10).rounded() / 10 }
        var detail: [String: Double] = [
            "gravityX": r3(Self.median(samples.map { $0.x })),
            "gravityY": r3(Self.median(samples.map { $0.y })),
            "gravityZ": r3(Self.median(samples.map { $0.z })),
            "pitchMinDeg": r1(pitches.min() ?? 0),
            "pitchMaxDeg": r1(pitches.max() ?? 0),
            "pitchFirstDeg": r1(pitches.first ?? 0),
            "pitchLastDeg": r1(pitches.last ?? 0),
            "rawSamples": Double(raws.count),
        ]
        if !raws.isEmpty {
            let rx = Self.median(raws.map { $0.x })
            let ry = Self.median(raws.map { $0.y })
            let rz = Self.median(raws.map { $0.z })
            let norm = (rx * rx + ry * ry + rz * rz).squareRoot()
            detail["rawX"] = r3(rx)
            detail["rawY"] = r3(ry)
            detail["rawZ"] = r3(rz)
            if norm > 0.5 {
                detail["rawPitchDeg"] = r1(-asin(max(-1, min(1, rz / norm))) * 180 / .pi)
                detail["rawRollDeg"] = r1(atan2(rx, -ry) * 180 / .pi)
            }
        }
        pendingCameraTiltDetail = detail
        return (Self.median(pitches), Self.median(rolls), samples.count)
    }

    public func fileOutput(
        _ output: AVCaptureFileOutput,
        didFinishRecordingTo outputFileURL: URL,
        from connections: [AVCaptureConnection],
        error: Error?
    ) {
        if backgroundTaskID != .invalid {
            UIApplication.shared.endBackgroundTask(backgroundTaskID)
            backgroundTaskID = .invalid
        }
        guard let call = recordingCall else {
            if discardFinishedRecording {
                discardFinishedRecording = false
                // The upload copy goes with it: nothing will read either file now.
                Self.liveAnalysisQueue.async {
                    let writer = self.uploadCopyWriter
                    self.uploadCopyWriter = nil
                    writer?.finish { result in
                        guard let result = result else { return }
                        try? FileManager.default.removeItem(at: result.url)
                        Self.markPathInactive(result.url.path)
                    }
                }
                try? FileManager.default.removeItem(at: outputFileURL)
                // Released from the in-use set too, the same way deleteRecording does it --
                // a path left marked active would keep purgeStaleRecordings skipping it
                // forever if the delete above ever failed.
                Self.markPathInactive(outputFileURL.path)
                logDiag("discarded recording finalized after stop: \(outputFileURL.lastPathComponent)")
            }
            return
        }
        recordingCall = nil
        let group = stopWaitGroup ?? DispatchGroup()
        stopWaitGroup = nil
        // The movie is final; the upload copy is usually a few frames behind it. Resolve when
        // both are, on main, where pendingUploadCopy is written.
        group.notify(queue: .main) {
            let copy = self.pendingUploadCopy
            self.pendingUploadCopy = nil
            if let error = error {
                self.logDiag("recording finished with error: \(error.localizedDescription)")
                if let copy = copy {
                    try? FileManager.default.removeItem(at: copy.url)
                    Self.markPathInactive(copy.url.path)
                }
                call.reject("Recording failed: \(error.localizedDescription)")
                return
            }
            self.logDiag(
                "recording finished: \(outputFileURL.lastPathComponent)"
                    + (copy.map { " upload copy \($0.url.lastPathComponent) \($0.bytes / 1_000_000)MB" } ?? " (no upload copy)")
            )
            var result: [String: Any] = ["path": outputFileURL.path]
            if let copy = copy {
                result["uploadPath"] = copy.url.path
                result["uploadBytes"] = copy.bytes
            }
            if let tilt = self.pendingCameraTilt {
                self.pendingCameraTilt = nil
                result["cameraPitchDeg"] = (tilt.pitch * 10).rounded() / 10
                result["cameraRollDeg"] = (tilt.roll * 10).rounded() / 10
                result["cameraTiltSamples"] = tilt.samples
                if let detail = self.pendingCameraTiltDetail {
                    self.pendingCameraTiltDetail = nil
                    result["cameraTiltDetail"] = detail
                }
                self.logDiag(String(format: "camera tilt: pitch %.1f roll %.1f (%d samples)", tilt.pitch, tilt.roll, tilt.samples))
            }
            if let scan = self.lastLidarScan {
                if let r = scan.result {
                    result["lidarFloor"] = [
                        "cameraHeightM": (r.cameraHeightM * 1000).rounded() / 1000,
                        "floorShare": (r.floorShare * 1000).rounded() / 1000,
                        "spreadM": (r.spreadM * 1000).rounded() / 1000,
                        "frames": r.frames,
                    ]
                } else {
                    result["lidarFloorUnavailableBecause"] = scan.note
                }
            }
            if let counts = self.lastLidarScanCounts {
                result["lidarFloorScanCounts"] = counts
            }
            if let scene = self.lastLidarScene {
                result["lidarScene"] = [
                    "cols": scene.cols,
                    "rows": scene.rows,
                    "depthsM": scene.depthsM.map { ($0 * 100).rounded() / 100 },
                    "tanHalfAcross": (scene.tanHalfAcross * 10000).rounded() / 10000,
                    "tanHalfDown": (scene.tanHalfDown * 10000).rounded() / 10000,
                    "frames": scene.frames,
                ]
            }
            if let again = self.lastLidarRecheck {
                if let r = again.result {
                    result["lidarRecheck"] = [
                        "cameraHeightM": (r.cameraHeightM * 1000).rounded() / 1000,
                        "floorShare": (r.floorShare * 1000).rounded() / 1000,
                        "spreadM": (r.spreadM * 1000).rounded() / 1000,
                        "frames": r.frames,
                    ]
                } else {
                    result["lidarRecheckUnavailableBecause"] = again.note
                }
                if let scene = again.scene {
                    result["lidarRecheckScene"] = [
                        "cols": scene.cols,
                        "rows": scene.rows,
                        "depthsM": scene.depthsM.map { ($0 * 100).rounded() / 100 },
                        "tanHalfAcross": (scene.tanHalfAcross * 10000).rounded() / 10000,
                        "tanHalfDown": (scene.tanHalfDown * 10000).rounded() / 10000,
                        "frames": scene.frames,
                    ]
                }
            }
            // The 0.5x-with-LiDAR test: what this phone says it can do, and the live try once a
            // launch has run one (AvMultiCamProbe). Records only.
            if let depthTrack = self.depthThroughTake?.endTake() {
                result["depthTrack"] = depthTrack
                self.logDiag("depth: \(depthTrack["samples"] ?? 0) reading(s) from \(depthTrack["depthFrames"] ?? 0) depth frame(s) this take")
            }
            var multiCam = AvMultiCamProbe.capabilities()
            if let live = AvMultiCamProbe.liveResult { multiCam["live"] = live }
            result["multiCam"] = multiCam
            call.resolve(result)
        }
    }

    // THE COACH'S COPY IS NOT THE TRACKER'S COPY, AND IT DOES NOT NEED TO BE.
    //
    // The camera negotiates 1920x1080 at 120fps because the TRACKER needs the frame rate -- a
    // 0.3s concentric sampled at 30fps is nine points. That analysis happens on this device,
    // against this file, before anything is uploaded. What goes to the server afterwards is a
    // video a human watches, and a human watching a bench press does not need 120 frames a
    // second.
    //
    // Measured on-device 2026-09-22: a 30-second take is 50-70MB, and the athlete counted about
    // 22 seconds of "Finishing" after the progress bar filled -- that is the phone still pushing
    // bytes, not the server thinking. Re-encoding to 720p takes the file down roughly four-fold,
    // which is the difference between twenty seconds and five.
    //
    // A SEPARATE FILE, never in place. The original stays exactly as recorded until the JS side
    // deletes it, because the analysis reads it and a re-encode is lossy -- compressing before
    // the tracker has finished would trade the numbers for the upload speed, which is the wrong
    // way round. Falls back to the original path on any failure: a slower upload is always
    // better than no video, and this is an optimisation, not a step the save depends on.
    @objc func compressForUpload(_ call: CAPPluginCall) {
        guard let path = call.getString("path"), FileManager.default.fileExists(atPath: path) else {
            call.reject("No recording at that path")
            return
        }
        let sourceURL = URL(fileURLWithPath: path)
        let asset = AVURLAsset(url: sourceURL)
        let preset = AVAssetExportPreset1280x720
        guard AVAssetExportSession.exportPresets(compatibleWith: asset).contains(preset),
              let session = AVAssetExportSession(asset: asset, presetName: preset)
        else {
            logDiag("compressForUpload: preset unavailable, sending the original")
            call.resolve(["path": path, "compressed": false])
            return
        }
        let outputURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("forge-upload-\(UUID().uuidString).mp4")
        session.outputURL = outputURL
        session.outputFileType = .mp4
        session.shouldOptimizeForNetworkUse = true
        let startedAt = Date()
        session.exportAsynchronously {
            DispatchQueue.main.async {
                guard session.status == .completed,
                      let size = try? FileManager.default.attributesOfItem(atPath: outputURL.path)[.size] as? Int
                else {
                    let why = session.error?.localizedDescription ?? "status \(session.status.rawValue)"
                    self.logDiag("compressForUpload failed (\(why)), sending the original")
                    call.resolve(["path": path, "compressed": false])
                    return
                }
                let originalSize =
                    (try? FileManager.default.attributesOfItem(atPath: path)[.size] as? Int) ?? nil
                self.logDiag(
                    "compressForUpload: \(originalSize.map { $0 / 1_000_000 } ?? -1)MB -> "
                        + "\(size / 1_000_000)MB in \(Int(Date().timeIntervalSince(startedAt) * 1000))ms"
                )
                Self.markPathActive(outputURL.path)
                call.resolve(["path": outputURL.path, "compressed": true, "bytes": size])
            }
        }
    }

    // Local-storage-bloat edge case: 60/120fps at 1080p+ writes large files fast enough that
    // a single team's testing day could fill a 64GB device. Called explicitly by the JS side
    // the moment it's read a clip into memory (mirrors ArCameraPreviewPlugin's
    // stopArRecording -> Filesystem.readFile flow in native-ar-preview.ts) -- deletion isn't
    // left to a background cleanup job that might not run in time.
    @objc func deleteRecording(_ call: CAPPluginCall) {
        guard let pathString = call.getString("path") else {
            call.reject("Missing path")
            return
        }
        try? FileManager.default.removeItem(atPath: pathString)
        // The JS side calls this once it's done with the clip (read into a blob AND analyzed),
        // so this is the one point where both holds above are known to be finished.
        Self.markPathInactive(pathString)
        logDiag("deleted recording at \(pathString)")
        call.resolve()
    }

    // MARK: - Phase 2: Vision body-pose detection (offline, against the recorded clip)

    // Reads the clip via AVAssetReader (not a live sample-buffer delegate -- see file
    // comment), runs VNDetectHumanBodyPoseRequest per frame, and emits one "poseFrame" event
    // per processed frame as it's produced -- a "simulated-realtime" stream the JS side
    // consumes the exact same way it would a live one, even though this runs entirely after
    // recording already stopped. sampleEveryNthFrame defaults to 1 (every frame) -- Phase 2's
    // own job is finding out, on real hardware, whether that's fast enough during a rest
    // period or needs downsampling; not assumed either way here.

    // MARK: - Live capture frames (Phase 5b)

    public func captureOutput(
        _ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection
    ) {
        // Already on liveAnalysisQueue, which is where liveRun and uploadCopyWriter may be touched.
        // The copy first: appending a frame is microseconds, Vision is tens of milliseconds, and
        // a frame that Vision then drops as late is still a frame the coach's video needs.
        uploadCopyWriter?.append(sampleBuffer)
        guard let run = liveRun, run.active else { return }
        // Cadence first (see AvLiveAnalysisRun.lastProcessedPresentationSeconds). The target is
        // the same rate the file path samples at; a frame arriving before three quarters of that
        // interval has elapsed is skipped here, cheaply, before the scaler runs.
        let presentationSeconds = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sampleBuffer))
        let targetInterval = Double(run.ctx.sampleEveryNthFrame) / max(1.0, activeCaptureFrameRate)
        if let last = run.lastProcessedPresentationSeconds, presentationSeconds - last < targetInterval * 0.75 {
            run.skippedForCadence += 1
            return
        }
        run.lastProcessedPresentationSeconds = presentationSeconds
        // SPEED UP, NEVER CUT (CLAUDE.md Rule #3). The file path decodes at 1280 on its longest
        // side; the live path was handing Vision the full 1920x1080 and keeping 33-46% of its
        // frames. Same budget on both feeders now: the frame is scaled once, on the GPU, before
        // any sensor sees it. Only frames this run will actually process are scaled.
        let scaled: CVPixelBuffer? = CMSampleBufferGetImageBuffer(sampleBuffer).flatMap { liveFrameScaler.scale($0) }
        // The cadence above already chose this frame; processFrame's own every-Nth guard is for
        // the file path, whose reader hands over every decoded frame.
        processFrame(sampleBuffer: sampleBuffer, ctx: run.ctx, state: run.state, progress: nil, pixelBufferOverride: scaled, bypassStrideGuard: true) { [weak self] data in
            // Tagged so the JS side can keep live frames apart from a later file read's frames:
            // it now listens from the moment recording starts (it used to subscribe only at
            // stop, which threw every live frame away before it could be used).
            var tagged = data
            tagged["source"] = "live"
            // Already on liveAnalysisQueue; the depth reader takes its own lock.
            self?.depthThroughTake?.record(frame: data, presentationSeconds: presentationSeconds)
            self?.notifyListeners("poseFrame", data: tagged)
        }
    }

    public func captureOutput(
        _ output: AVCaptureOutput, didDrop sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection
    ) {
        // The cost of alwaysDiscardsLateVideoFrames, counted rather than assumed away. A take
        // that drops enough of these is failed back to the file path (see liveAnalysisResult),
        // because a thinned trace that still reports a rep count is worse than a slower one.
        guard let run = liveRun, run.active else { return }
        run.droppedFrames += 1
    }

    /// The live run's own result, IF it can stand in for a full file read.
    ///
    /// Returns nil -- meaning "fall back, re-read the clip" -- whenever the trace cannot be shown
    /// to be complete. Every gate here is a refusal to pass off a partial measurement as a whole
    /// one; the wait this feature exists to remove is worth less than a number nobody can trust.
    /// Must be called on liveAnalysisQueue.
    private func liveAnalysisResult(run: AvLiveAnalysisRun, expectedStride: Int) -> [String: Any]? {
        guard !run.active else {
            lastLiveFallbackReason = "run still active at analysis time"
            return nil
        }
        // A DIFFERENT TAKE'S TRACE IS NOT THIS TAKE'S. A caller that recorded with one stride or
        // one tracking mode and then analyzed with another gets the file path, not a trace
        // measured to different rules.
        guard run.ctx.sampleEveryNthFrame == expectedStride else {
            lastLiveFallbackReason = "stride \(run.ctx.sampleEveryNthFrame) != requested \(expectedStride)"
            logDiag("live analysis unusable: \(lastLiveFallbackReason!)")
            return nil
        }
        let expectedFrames = run.elapsedSeconds * activeCaptureFrameRate / Double(run.ctx.sampleEveryNthFrame)
        guard expectedFrames >= 1 else {
            lastLiveFallbackReason = "no frames expected (elapsed \(String(format: "%.2f", run.elapsedSeconds))s)"
            return nil
        }
        let coverage = Double(run.state.processedCount) / expectedFrames
        let dropRate = Double(run.droppedFrames) / max(1.0, expectedFrames)
        // WHAT WAS ACTUALLY LOST, as opposed to what liveDropRate measures.
        //
        // liveDropRate is droppedFrames over EXPECTED frames, and expected is already divided by
        // the stride -- so at 120fps with stride 4 the pipeline intends about 30 frames a second
        // and the capture necessarily discards the other 90. A drop rate near 3.0 is that
        // arithmetic (120/30 - 1), not a fault, and all three takes of 2026-10-04 sat on it:
        // 2.98, 2.05, 3.00. Read as a percentage it says "298% of frames lost", which is how it
        // came to be read as the thing to fix.
        //
        // The frames that matter are the ones the pipeline WANTED and did not get, which is
        // exactly the shortfall in coverage. Recorded as its own number so the two can never be
        // confused again, and clamped at 0 because the time-based sampler can legitimately run
        // slightly ahead of the nominal rate (the box jump came in at coverage 1.07).
        let missRate = max(0.0, 1.0 - coverage)
        lastLiveCoverage = coverage
        lastLiveDropRate = dropRate
        // COMPLETE ENOUGH IS A GAP, NOT A COUNT. The old gate wanted 90% of the target frames and
        // under 5% dropped, which no 120fps take on this phone has ever met (coverage 0.47-0.49,
        // dropRate ~2.1 on all three OVR-paired lifts of 2026-10-02), so every take paid for a
        // second full read of the clip. What makes a trace unusable is a HOLE in it -- a rep the
        // sampler slept through -- and that is what maxInterFrameGapSeconds measures. A trace at
        // half the target rate with no gap wider than a quarter second is the same measurement at
        // a coarser cadence (the stored corpus the thresholds were calibrated on ran at 7-15Hz).
        // Coverage and drop rate are still recorded for the report.
        let maxGapSeconds = run.state.maxInterFrameGapSeconds ?? 0
        // AND THE GAP IN THE TRACE, which is the test that actually protects the reps. Both are
        // held to the same quarter second: a hole is a hole whether the sampler slept through it
        // or Vision found nobody in it, and the number that reaches the athlete is built from the
        // frames that produced a body. Measured on the corpus, this sends exactly two of the nine
        // stored live takes to the file (the 11-06 bench at 0.759s and the single-arm row at
        // 2.302s -- the two whose holes are big enough to lose reps) and leaves the other seven
        // live at no cost to the athlete, their traced gaps sitting at 0.075-0.200s.
        let maxTracedGapSeconds = run.state.maxTracedGapSeconds ?? 0
        // AND ON A ONE-ARM LIFT, THE WORKING WRIST'S OWN HOLE -- see maxLiveWorkingWristGapSeconds.
        // A bilateral take is not held to it: the bar point carries across one hidden hand, and the
        // body gate above already covers a frame with nobody in it.
        let workingWristGap = liveUnilateralLift ? (Self.workingWristGapSeconds(run.state)?.gap ?? 0) : 0
        guard coverage >= Self.minLiveCoverage,
              maxGapSeconds <= Self.maxLiveInterFrameGapSeconds,
              maxTracedGapSeconds <= Self.maxLiveInterFrameGapSeconds,
              workingWristGap <= Self.maxLiveWorkingWristGapSeconds else {
            let why = "coverage=\(String(format: "%.2f", coverage)) dropRate=\(String(format: "%.3f", dropRate)) "
                + "maxGap=\(String(format: "%.2f", maxGapSeconds))s "
                + "maxTracedGap=\(String(format: "%.2f", maxTracedGapSeconds))s "
                + "workingWristGap=\(String(format: "%.2f", workingWristGap))s "
                + "processed=\(run.state.processedCount) expected=\(String(format: "%.0f", expectedFrames))"
            lastLiveFallbackReason = why
            logDiag("live analysis unusable: \(lastLiveFallbackReason!)")
            return nil
        }
        let state = run.state
        let ctx = run.ctx
        let body3DAvailable: Bool = {
            if #available(iOS 17.0, *) { return true }
            return false
        }()
        let minBoxTopSamples = 5
        var result: [String: Any] = [
            "frameCount": state.processedCount,
            "trackedFrameCount": state.trackedCount,
            "elapsedSeconds": run.elapsedSeconds,
            "assetDurationSeconds": run.elapsedSeconds,
            // Not a reader status -- there was no reader. Named so the report can tell the two
            // producers apart at a glance without reading analysisPath separately.
            "readerStatus": "live",
            // WHICH IMPLEMENTATION PRODUCED THIS TAKE. A calibration run against a trace nobody
            // can attribute to a code path is worthless, and there are now two paths.
            "analysisPath": "live",
            "liveDroppedFrames": run.droppedFrames,
            "visionFailureCount": state.visionFailureCount,
            "thermalState": thermalStateDescription(ProcessInfo.processInfo.thermalState),
            "lowPowerModeEnabled": ProcessInfo.processInfo.isLowPowerModeEnabled,
            "handPoseElapsedSeconds": state.handPoseElapsedSeconds,
            "body3DElapsedSeconds": state.body3DElapsedSeconds,
            "body3DFrameCount": state.body3DFrameCount,
            "body3DAvailable": body3DAvailable,
            // See the file path's own note on these two.
            "captureFrameRate": activeCaptureFrameRate,
            "sampleStride": ctx.sampleEveryNthFrame,
            "liveAttempted": true,
            "liveCoverage": coverage,
            "liveDropRate": dropRate,
            "liveMissRate": missRate,
            "liveSkippedForCadence": run.skippedForCadence,
            "liveMaxGapSeconds": maxGapSeconds,
        ]
        if ctx.coreMlDetectionEnabled {
            result["objectLock"] = coreMlImplementDetector.telemetry.dictionary
        }
        // Asked for an object and the model did not load: say so, or the take reads like a mode
        // that never asked (Rule #5).
        if ctx.coreMlTargetLabel != nil, !ctx.coreMlDetectionEnabled {
            result["objectDetectorUnavailable"] = true
        }
        if ctx.coreMlSecondaryEnabled {
            result["objectLockSecondary"] = coreMlSecondaryDetector.telemetry.dictionary
        }
        if state.boxTopCandidates.count >= minBoxTopSamples {
            result["boxTopNormalizedY"] = Self.median(state.boxTopCandidates)
        }
        // A box seen on too few frames to be used is still a reading (Rule #5): say how many
        // frames saw it and what they read, so a refused box can be checked.
        if ctx.detectBox {
            result["boxTopCandidateFrames"] = state.boxTopCandidates.count
            if !state.boxTopCandidates.isEmpty, state.boxTopCandidates.count < minBoxTopSamples {
                result["boxTopIfAdmitted"] = Self.median(state.boxTopCandidates)
            }
        }
        if let freeDiskSpaceBytes = availableDiskSpaceBytes() {
            result["freeDiskSpaceBytes"] = freeDiskSpaceBytes
        }
        if let maxInterFrameGapSeconds = state.maxInterFrameGapSeconds {
            result["maxInterFrameGapSeconds"] = maxInterFrameGapSeconds
        }
        if let maxTracedGapSeconds = state.maxTracedGapSeconds {
            result["maxTracedGapSeconds"] = maxTracedGapSeconds
        }
        result["wristGaps"] = Self.wristGapTelemetry(state)
        result["bodiesInView"] = Self.bodiesInViewTelemetry(state)
        if let videoAsset = lastUploadCopyTelemetry {
            result["videoAsset"] = videoAsset
        }
        // UNGATED, unlike objectLock: overwatch judges every frame of every capture mode, so its
        // verdict belongs on every take -- including the four with no implement, where it has
        // been running and being discarded. See AvOverwatch.telemetry.
        result["overwatch"] = overwatch.telemetry
        logDiag(
            "live analysis usable: \(state.processedCount) frames processed, \(state.trackedCount) tracked, "
                + "\(run.droppedFrames) dropped, \(String(format: "%.2f", run.elapsedSeconds))s of capture"
        )
        return result
    }

    @objc func analyzeRecording(_ call: CAPPluginCall) {
        guard let pathString = call.getString("path") else {
            call.reject("Missing path")
            return
        }
        // A STRIDE IS A TARGET RATE, NOT A FRAME COUNT.
        //
        // The caller asks for "every Nth frame" meaning a sampling RATE -- use-av-body-tracking's
        // own constant says so out loud: "every 2nd frame still gives a 30fps-equivalent trace on
        // a 60fps recording." That reasoning is relative to the capture rate and the number was
        // absolute, so raising capture to 120 silently turned that same 2 into 60Hz: DOUBLE the
        // Vision work it had always done. Measured on a real phone the same day 120fps shipped --
        // a 25.6s clip went from roughly 19s of analysis to 66s. The athlete felt it immediately.
        //
        // So the caller's number is interpreted against the 60fps baseline it was written for and
        // scaled to whatever the camera actually ran at. Stride 2 stays 30Hz at 60fps, and becomes
        // 4 at 120fps -- the same trace, the same wait, from a better recording. A caller that
        // wants every frame (1) still gets 60Hz at 120fps rather than 120, which is deliberate:
        // nothing downstream asked for more, and the whole point of the ratio is that the cost
        // tracks the intent rather than the hardware.
        let sampleEveryNthFrame = effectiveSampleStride(baseline: call.getInt("sampleEveryNthFrame") ?? 1)
        // Box jump only (see this file's own comment on detectBoxTop below) -- every other AV
        // dialog omits this and pays nothing extra per frame.
        let detectBox = call.getBool("detectBox") ?? false
        let body3DStride = call.getInt("body3DStride") ?? 9
        let handPoseStride = call.getInt("handPoseStride") ?? 1
        // Gates the additive CoreML implement detector below -- one of
        // AvCoreMlImplementDetector.supportedTrackingModes (the object class the caller is
        // actually trying to track, e.g. "med_ball" from AvMedBallTrackerDialog or "barbell"/
        // "dumbbell"/"kettlebell" from AvBarTrackerDialog, mapped straight from that dialog's own
        // `equipment` prop) or nil/anything else, which just means "not enabled." See
        // AvCoreMlImplementDetector's own header comment.
        let trackingMode = call.getString("trackingMode")
        // Same reset on the file path. Both entry points, or a take analysed from a file would
        // silently keep whatever the last live capture set.
        AvTrackerArbiter.reset(from: call.getObject("arbiterTunables"))
        let url = URL(fileURLWithPath: pathString)
        // Held for the whole read. startRecording already marked this path active when it was
        // written; re-marking is harmless (a Set) and covers the case where the recording was
        // made before this process launched.
        Self.markPathActive(url.path)
        logDiag(
            "analyzeRecording() called for \(url.lastPathComponent), sampleEveryNthFrame=\(sampleEveryNthFrame), "
                + "detectBox=\(detectBox), trackingMode=\(trackingMode ?? "none")"
        )
        // PHASE 5B: IF THE TAKE WAS ALREADY ANALYZED WHILE IT WAS BEING FILMED, STOP HERE.
        //
        // sync, not async: this call has to either resolve from the live trace or fall through
        // to the file read, and it cannot do both. The wait is one frame of Vision work at
        // worst, because liveAnalysisQueue is serial and every frame of the take has already
        // been fed to it by the time stopRecording resolved.
        var liveResult: [String: Any]?
        var liveAttempted = false
        lastLiveFallbackReason = nil
        lastLiveCoverage = nil
        lastLiveDropRate = nil
        Self.liveAnalysisQueue.sync {
            guard let run = self.liveRun else {
                self.lastLiveFallbackReason = "not requested"
                return
            }
            liveAttempted = true
            liveResult = self.liveAnalysisResult(run: run, expectedStride: sampleEveryNthFrame)
            // Cleared either way. A run kept past its own take would be offered to the NEXT
            // analyzeRecording call, which is a trace of the wrong set -- worse than any wait.
            self.liveRun = nil
        }
        lastLiveAttempted = liveAttempted
        if let liveResult = liveResult {
            logDiag("analyzeRecording resolved from the live trace -- no file read")
            call.resolve(liveResult)
            return
        }

        analysisCancelled = false
        leftImplementTracker.reset()
        rightImplementTracker.reset()
        coreMlImplementDetector.reset()
        coreMlSecondaryDetector.reset()
        cameraStabilizer.reset()
        overwatch.reset()

        // Confirmed against a real field report: AVAssetReader/Vision setup can hang
        // indefinitely before runPoseAnalysis's read loop even starts (stuck at "0 frames
        // processed" forever) -- a point analysisCancelled can't reach (it's only checked
        // INSIDE that loop). Because analysisQueue is a single serial queue, that same hang
        // then silently blocked a completely fresh second recording's analysis too, since its
        // call just sat queued behind the still-stuck first one. settle(...) below is the one
        // place either a real result (from runPoseAnalysis), a user-initiated cancel (see
        // cancelAnalysis), or this watchdog resolves the call -- whichever gets there first
        // wins, guarded by a lock so only one of them actually fires.
        let settleLock = NSLock()
        var settled = false
        func settle(_ finish: @escaping () -> Void) {
            settleLock.lock()
            let alreadySettled = settled
            settled = true
            settleLock.unlock()
            guard !alreadySettled else { return }
            self.currentAnalysisCancelNow = nil
            finish()
        }
        currentAnalysisCancelNow = {
            settle { DispatchQueue.main.async { call.reject("Analysis cancelled") } }
        }

        Self.analysisQueueLock.lock()
        let queueForThisCall = Self.analysisQueue
        Self.analysisQueueLock.unlock()

        // Runs on a separate queue from analysisQueue on purpose -- if analysisQueue itself is
        // what's stuck, a watchdog scheduled on that same queue would never get a turn to run
        // either. On timeout, replaces analysisQueue with a fresh instance (only if nothing
        // else already has) so every future call stops queueing up behind whatever's still
        // wedged -- if that original call ever does finish on its own, it just finishes
        // uselessly on the now-abandoned queue; nothing is still listening for its result.
        //
        // Continuous stall detection, not two fixed checkpoints -- the original single 120s
        // timer (then a two-checkpoint 15s/60s version, see git history) both shared the same
        // real gap: neither could tell "stuck since the start" apart from "made some progress,
        // then stalled partway through" without either firing too early on a genuinely slow
        // clip or too late on a real hang. re-checking on a short interval for however long the
        // analysis runs answers the only question that actually matters -- has ANY progress
        // happened recently -- the same way regardless of whether that's frame 0 or frame 400.
        // This can't "nudge" a truly stuck native call into finishing (there's no safe way to
        // force a blocked system call to make progress from another thread) -- it can only
        // detect the stall faster and give up sooner, which is the most a watchdog can ever do.
        let stallTimeoutSeconds = 15.0
        let checkIntervalSeconds = 3.0
        let progress = AvAnalysisProgress()

        let fireWatchdog: (String) -> Void = { [weak self] reason in
            settle {
                self?.logDiag(
                    "analyzeRecording WATCHDOG fired (\(reason)) with \(progress.snapshot()) frames processed -- "
                        + "forcing failure and replacing analysisQueue so future calls aren't stuck behind this one"
                )
                self?.analysisCancelled = true
                Self.analysisQueueLock.lock()
                if Self.analysisQueue === queueForThisCall {
                    Self.analysisQueue = DispatchQueue(label: "com.forge.avbodytracking.analysis")
                }
                Self.analysisQueueLock.unlock()
                DispatchQueue.main.async { call.reject("Analysis timed out") }
            }
        }

        // DispatchQueue has no built-in repeating asyncAfter, so this reschedules itself --
        // stops as soon as `settled` is true (the call already resolved, whether by success, a
        // user cancel, or this same watchdog already having fired) rather than polling forever
        // for the lifetime of the app.
        func scheduleStallCheck() {
            let scheduledAt = Date()
            DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + checkIntervalSeconds) {
                settleLock.lock()
                let alreadySettled = settled
                settleLock.unlock()
                if alreadySettled { return }
                // TIME OFF SCREEN IS NOT A STALL (2026-11-30). iOS does not analyse video while
                // Forge is off screen, and the athlete switches to another app between sets. The
                // idle clock is wall time, so coming back after 15 seconds fired this watchdog on
                // a read that was only waiting: round thirty's set-3 squat came back "stalled"
                // and was saved off its partial live trace. A check that ran late (the process was
                // suspended) or with the app not active restarts the clock and looks again.
                let ranLateBy = Date().timeIntervalSince(scheduledAt) - checkIntervalSeconds
                var appActive = true
                DispatchQueue.main.sync { appActive = UIApplication.shared.applicationState == .active }
                if ranLateBy > 2.0 || !appActive {
                    progress.touch()
                    scheduleStallCheck()
                    return
                }
                // Piggybacked on a timer that already ticks for the entire analysis pass, so
                // the whole window in which the music was reported to die is covered with no
                // new timer and no new failure mode. Costs a category read per tick when
                // nothing has moved; only writes when something else took the session.
                ForgeAudioSession.shared.reassertIfNeeded(reason: "analysis tick")
                let idleSeconds = progress.secondsSinceLastProgress()
                if idleSeconds >= stallTimeoutSeconds {
                    fireWatchdog("no progress for \(Int(idleSeconds))s")
                    return
                }
                scheduleStallCheck()
            }
        }
        scheduleStallCheck()

        queueForThisCall.async {
            self.runPoseAnalysis(
                url: url, sampleEveryNthFrame: sampleEveryNthFrame, detectBox: detectBox, body3DStride: body3DStride, handPoseStride: handPoseStride,
                trackingMode: trackingMode, call: call, progress: progress, settle: settle
            )
        }
    }

    // A slow take on an older device is exactly the case Phase 1's own record-first design
    // was meant to protect against thermally, but nothing protected the athlete/coach from
    // just having to wait on a stuck-feeling analysis with no way out -- this gives them one.
    // analysisCancelled covers the common case (the read loop is already running and checks it
    // every iteration); currentAnalysisCancelNow additionally covers a hang before that loop
    // even starts, forcing the pending call to fail right away instead of leaving the JS
    // side's spinner waiting up to analyzeRecording's own much longer watchdog timeout.
    @objc func cancelAnalysis(_ call: CAPPluginCall) {
        analysisCancelled = true
        logDiag("cancelAnalysis() called")
        currentAnalysisCancelNow?()
        currentAnalysisCancelNow = nil
        call.resolve()
    }

    // Runs on the queue analyzeRecording dispatched onto, NOT the main thread -- AVAssetReader's
    // copyNextSampleBuffer and Vision's synchronous perform() are both blocking calls,
    // potentially for seconds across a whole clip, and nothing here touches UI directly
    // (notifyListeners/call.resolve are dispatched to main explicitly where it matters). Every
    // exit point below goes through the passed-in settle(...) instead of calling
    // call.resolve/call.reject directly -- see analyzeRecording's own comment on why (a
    // watchdog or a user-initiated cancel might already have settled this call first).
    private func runPoseAnalysis(
        url: URL, sampleEveryNthFrame: Int, detectBox: Bool, body3DStride: Int, handPoseStride: Int, trackingMode: String?, call: CAPPluginCall,
        progress: AvAnalysisProgress,
        settle: @escaping (@escaping () -> Void) -> Void
    ) {
        // (AvAnalysisProgress itself is defined near the bottom of this file, alongside
        // AvCoreMlImplementDetector and the other small per-call helper types.)
        // Background-execution edge case, same as stopRecording's finalize step -- a coach
        // backgrounding the app to check something mid-analysis shouldn't kill this partway
        // through a clip.
        let taskID = UIApplication.shared.beginBackgroundTask(withName: "AvBodyTrackingAnalyze") { [weak self] in
            guard let self = self else { return }
            UIApplication.shared.endBackgroundTask(self.analysisBackgroundTaskID)
            self.analysisBackgroundTaskID = .invalid
        }
        analysisBackgroundTaskID = taskID
        defer {
            if analysisBackgroundTaskID != .invalid {
                UIApplication.shared.endBackgroundTask(analysisBackgroundTaskID)
                analysisBackgroundTaskID = .invalid
            }
        }

        let asset = AVAsset(url: url)
        guard let track = asset.tracks(withMediaType: .video).first else {
            logDiag("analyzeRecording FAILED: no video track in \(url.lastPathComponent)")
            settle { DispatchQueue.main.async { call.reject("No video track in recording") } }
            return
        }
        // AVAssetReader hands back pixel buffers in their raw stored orientation -- it does
        // NOT apply the track's own preferredTransform for you (unlike AVPlayer, which does).
        // Deriving the correct CGImagePropertyOrientation from that transform directly is
        // robust regardless of what orientation the camera connection was actually recording
        // in, rather than assuming Phase 1's setup got it right.
        let orientation = cgOrientation(for: track.preferredTransform)

        // Diagnostic only, not used to drive anything below -- what the asset's own metadata
        // claims this clip's total length is, independent of how many frames the read loop
        // below actually gets through. Reported alongside frameCount/trackedFrameCount so a
        // clip where these two numbers disagree sharply (e.g. a 20s asset but the loop only
        // processes 2s worth of frames) is visible in the persisted diagnostics instead of
        // silently indistinguishable from "the athlete's take was genuinely short" -- exactly
        // the ambiguity real box-squat testing hit (a recording confirmed long in person, but
        // only ~2s/68 frames ever got analyzed, with nothing in the numbers alone to tell
        // "short recording" apart from "analysis loop stopped early").
        let assetDurationSeconds = CMTimeGetSeconds(asset.duration)

        guard var reader = try? AVAssetReader(asset: asset) else {
            logDiag("analyzeRecording FAILED: could not create AVAssetReader")
            settle { DispatchQueue.main.async { call.reject("Could not read recording") } }
            return
        }
        // AVAssetReaderTrackOutput decodes and buffers EVERY frame in the track at whatever
        // size outputSettings requests -- sampleEveryNthFrame's stride check (in the read loop
        // below) only decides which of those already-decoded frames get analyzed, not which
        // ones get decoded in the first place. On a 3840x2160@60fps clip run 25+ seconds, that's
        // well over a thousand full-resolution (~33MB each, uncompressed BGRA) frames pushed
        // through decode + buffer-pool churn even though only a small fraction are ever sampled
        // -- a plausible trigger for the AVFoundationErrorDomain -11819 "Cannot Complete Action"
        // (mediaServicesWereReset) failures real long-clip testing hit partway through analysis.
        // kCVPixelBufferWidthKey/HeightKey ask VideoToolbox to decode-and-scale in one hardware-
        // accelerated pass instead, which is far cheaper than decoding at native resolution and
        // scaling after the fact -- and unlike a per-sampled-frame Vision-side downscale (tried
        // first; made the failures worse, not better, likely by adding its own Core Image render
        // pass on top of a decode still happening at full 4K), this actually reduces the cost of
        // the bulk of the work: every frame the reader touches, not just the ones Vision sees.
        // Values are computed from the track's own naturalSize (its RAW, pre-preferredTransform
        // dimensions -- AVAssetReader hands back buffers in that same raw orientation, per this
        // function's own comment above) so this holds regardless of capture resolution/aspect
        // ratio; skipped entirely when the source is already at or under the budget (an older
        // device, a non-4K capture format) since downscaling up would be pure loss for no gain.
        // Doesn't touch the recorded video file at all -- this only changes what a SEPARATE
        // re-read of it for analysis decodes into memory.
        var outputSettings: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        let naturalSize = track.naturalSize
        if naturalSize.width > 0, naturalSize.height > 0, max(naturalSize.width, naturalSize.height) > Self.analysisDecodeMaxDimension {
            let scale = Self.analysisDecodeMaxDimension / max(naturalSize.width, naturalSize.height)
            outputSettings[kCVPixelBufferWidthKey as String] = Int((naturalSize.width * scale).rounded())
            outputSettings[kCVPixelBufferHeightKey as String] = Int((naturalSize.height * scale).rounded())
        }
        var trackOutput = AVAssetReaderTrackOutput(track: track, outputSettings: outputSettings)
        guard reader.canAdd(trackOutput) else {
            logDiag("analyzeRecording FAILED: cannot add track output")
            settle { DispatchQueue.main.async { call.reject("Could not set up frame reader") } }
            return
        }
        reader.add(trackOutput)
        reader.startReading()

        // ONE PER-FRAME IMPLEMENTATION, TWO FEEDERS.
        //
        // What used to be ~390 lines of loop body lives in processFrame below, and the state
        // it carries across frames lives in these two objects rather than in twenty locals
        // only this function could see. The reason is Phase 5b: the same work now also runs on
        // the LIVE capture buffers while the athlete is still lifting (see
        // captureOutput(_:didOutput:from:)), and two copies of this analysis would drift --
        // leaving the calibration runs describing whichever one happened to produce the take.
        let ctx = AvFrameContext(
            orientation: orientation,
            sampleEveryNthFrame: sampleEveryNthFrame,
            detectBox: detectBox,
            coreMlTargetLabel: AvCoreMlImplementDetector.targetLabel(forTrackingMode: trackingMode),
            coreMlImplementAvailable: coreMlImplementDetector.isAvailable,
            coreMlSecondaryLabel: AvCoreMlImplementDetector.secondaryLabel(forTrackingMode: trackingMode),
            coreMlSecondaryAvailable: coreMlSecondaryDetector.isAvailable,
            body3DStride: body3DStride,
            handPoseStride: handPoseStride
        )
        ctx.fieldOfViewDeg = Self.recordedFieldOfView(forPath: url.path) ?? activeFieldOfViewDeg
        let state = AvFrameRunState()
        let startTime = Date()

        // A READ THE PHONE INTERRUPTED IS RESUMED, NEVER REPORTED AS THE TAKE.
        //
        // 2026-11-16, Back Squat beside the OVR: Scott stopped the video and left the app at once
        // to screenshot the sensor. iOS takes the hardware decoder away from an app that is not
        // on screen, the reader failed with "Operation Interrupted" 15.6s into a 33s clip, and the
        // 512 frames it had got through were handed up as the whole take: two reps of five. The
        // background task above keeps the process alive; it does not keep the decoder.
        // So a reader that FAILS with the clip unfinished is not the end of the read. This waits
        // until the app is on screen again, opens a new reader at the last frame it got, and
        // carries on into the same run state, so the result is the whole clip however long the
        // athlete was away. Bounded, and every resume is counted into the result.
        var lastReadTime = CMTime.invalid
        var readerResumes = 0
        var secondsWaitingForForeground: Double = 0
        let maxReaderResumes = 8
        readLoop: while true {
            while reader.status == .reading {
                if analysisCancelled {
                    reader.cancelReading()
                    logDiag("analyzeRecording cancelled after \(state.processedCount) frames")
                    settle { DispatchQueue.main.async { call.reject("Analysis cancelled") } }
                    return
                }
                guard let sampleBuffer = trackOutput.copyNextSampleBuffer() else { break }
                let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
                // A resumed reader may hand back the frame it was opened on (or the frames
                // before it that the decoder needed); those were already processed.
                if lastReadTime.isValid, pts.isValid, CMTimeCompare(pts, lastReadTime) <= 0 { continue }
                if pts.isValid { lastReadTime = pts }
                processFrame(sampleBuffer: sampleBuffer, ctx: ctx, state: state, progress: progress) { [weak self] data in
                    var tagged = data
                    tagged["source"] = "file"
                    self?.notifyListeners("poseFrame", data: tagged)
                }
            }
            let readSeconds = lastReadTime.isValid ? CMTimeGetSeconds(lastReadTime) : 0
            let unfinished = assetDurationSeconds.isFinite && readSeconds < assetDurationSeconds - 0.5
            guard reader.status == .failed, unfinished, !analysisCancelled, readerResumes < maxReaderResumes else { break readLoop }
            logDiag(
                "analyzeRecording reader interrupted at \(String(format: "%.2f", readSeconds))s of "
                    + "\(String(format: "%.2f", assetDurationSeconds))s (\(reader.error?.localizedDescription ?? "no error")); resuming"
            )
            // Wait for the app to be on screen. While it is suspended this thread is frozen with
            // it and simply continues here when the athlete comes back.
            let waitStart = Date()
            while !analysisCancelled {
                var active = false
                DispatchQueue.main.sync { active = UIApplication.shared.applicationState == .active }
                if active { break }
                progress.touch()
                Thread.sleep(forTimeInterval: 0.25)
            }
            progress.touch()
            secondsWaitingForForeground += Date().timeIntervalSince(waitStart)
            if analysisCancelled { break readLoop }
            guard let resumed = try? AVAssetReader(asset: asset) else { break readLoop }
            let resumedOutput = AVAssetReaderTrackOutput(track: track, outputSettings: outputSettings)
            guard resumed.canAdd(resumedOutput) else { break readLoop }
            resumed.add(resumedOutput)
            if lastReadTime.isValid {
                resumed.timeRange = CMTimeRange(start: lastReadTime, duration: .positiveInfinity)
            }
            guard resumed.startReading() else { break readLoop }
            reader = resumed
            trackOutput = resumedOutput
            readerResumes += 1
        }

        let elapsed = Date().timeIntervalSince(startTime)
        // What the read loop actually stopped on -- .completed is the only status meaning "we
        // genuinely reached the end of the track," so a mismatch against assetDurationSeconds
        // above (e.g. status completed, but processedCount's own timestamp coverage falls far
        // short of the asset's claimed duration) points at frame decoding/sampling, not the
        // reader itself; .failed/.cancelled with real elapsed processedCount>0 means the reader
        // itself gave up partway through -- exactly the "recording was long, only a fraction
        // got analyzed" case this is here to distinguish from a genuinely short take.
        let readerStatusString: String
        switch reader.status {
        case .completed: readerStatusString = "completed"
        case .failed: readerStatusString = "failed"
        case .cancelled: readerStatusString = "cancelled"
        case .reading: readerStatusString = "reading"
        case .unknown: readerStatusString = "unknown"
        @unknown default: readerStatusString = "unknown"
        }
        if let error = reader.error {
            logDiag("analyzeRecording finished with reader error: \(error.localizedDescription)")
        }
        logDiag(
            "analyzeRecording asset duration=\(String(format: "%.2f", assetDurationSeconds))s, "
                + "reader status=\(readerStatusString)"
        )
        // Read once, at the end of analysis rather than the start -- this loop is the CPU-heavy
        // part of the whole pipeline, so a phone that was fine when recording started but
        // throttled/emptied its own free space partway through analysis is exactly what these
        // are here to catch. See this file's own thermalStateDescription/
        // availableDiskSpaceBytes comments for why each is worth reading at all.
        let thermalState = thermalStateDescription(ProcessInfo.processInfo.thermalState)
        let lowPowerModeEnabled = ProcessInfo.processInfo.isLowPowerModeEnabled
        // Snapshotted here rather than read inside the settle closure: by the time that runs the
        // session may have been reconfigured, and the number worth reporting is the one the clip
        // was filmed at.
        let captureFrameRateAtAnalysis = self.activeCaptureFrameRate
        let freeDiskSpaceBytes = availableDiskSpaceBytes()
        let videoAssetTelemetry = self.lastUploadCopyTelemetry
        // Snapshotted with the others rather than read inside the settle closure -- by then the
        // next capture may have reset it.
        let overwatchTelemetry = self.overwatch.telemetry
        logDiag(
            "analyzeRecording conditions: thermalState=\(thermalState) lowPowerMode=\(lowPowerModeEnabled) "
                + "freeDiskSpaceBytes=\(freeDiskSpaceBytes.map { String($0) } ?? "unknown") "
                + "visionFailureCount=\(state.visionFailureCount) "
                + "maxInterFrameGapSeconds=\(state.maxInterFrameGapSeconds.map { String(format: "%.2f", $0) } ?? "n/a") "
                + "handPoseElapsedSeconds=\(String(format: "%.2f", state.handPoseElapsedSeconds)) "
                + "(avg \(state.processedCount > 0 ? String(format: "%.4f", state.handPoseElapsedSeconds / Double(state.processedCount)) : "n/a")s/frame)"
        )
        // body3DAvailable reflects the #available(iOS 17.0, *) gate itself, independent of
        // whether any frame actually got a gated perform() call this clip -- confirms the OS
        // check fired correctly, not just that body3DJoints happened to come back empty.
        let body3DAvailable: Bool = {
            if #available(iOS 17.0, *) { return true }
            return false
        }()
        logDiag(
            "analyzeRecording body3D: available=\(body3DAvailable) framesAttempted=\(state.body3DFrameCount) "
                + "elapsedSeconds=\(String(format: "%.2f", state.body3DElapsedSeconds)) "
                + "(avg \(state.body3DFrameCount > 0 ? String(format: "%.4f", state.body3DElapsedSeconds / Double(state.body3DFrameCount)) : "n/a")s/frame)"
        )
        // Below MIN_BOX_TOP_SAMPLES, this isn't a confident read -- reporting a "detection"
        // off one or two lucky/unlucky frames would be worse than reporting nothing at all
        // (the JS side's own no-number-is-better-than-a-wrong-one philosophy, see
        // av-jump-tracker-dialog.tsx's file comment). Median, not mean, so the handful of
        // frames where the athlete's own body occludes the box mid-flight (a wildly wrong
        // candidate, not just a noisy one) can't drag the result toward themselves the way an
        // average would.
        let minBoxTopSamples = 5
        let boxTopNormalizedY: Double? = state.boxTopCandidates.count >= minBoxTopSamples
            ? Self.median(state.boxTopCandidates) : nil
        // A box seen on too few frames to be used is still a reading (Rule #5).
        let boxTopCandidateFrames: Int? = ctx.detectBox ? state.boxTopCandidates.count : nil
        let boxTopIfAdmitted: Double? =
            !state.boxTopCandidates.isEmpty && state.boxTopCandidates.count < minBoxTopSamples
            ? Self.median(state.boxTopCandidates) : nil
        if ctx.detectBox {
            logDiag(
                "box detection: \(state.boxTopCandidates.count) candidate frames, "
                    + (boxTopNormalizedY.map { "boxTopNormalizedY=\(String(format: "%.4f", $0))" } ?? "no confident read")
            )
        }
        // WHAT THE LOCK DID, SHIPPED WITH THE TAKE. See AvObjectLockTelemetry.
        //
        // Nil when the detector never ran on this clip, which is a different statement from
        // "object tracking ran and broke nothing" -- the report has to be able to tell those
        // apart, so the key is omitted rather than zeroed. Same omit-when-nil convention as
        // boxTopNormalizedY.
        //
        // Read here rather than inside the resolve closure below: that closure escapes onto the
        // main queue, so touching a property of self from it would both need an explicit capture
        // and read detector state from a different queue after analysis has finished. A plain
        // local snapshot avoids the whole question.
        let objectLockTelemetry: [String: Any]? =
            ctx.coreMlDetectionEnabled ? coreMlImplementDetector.telemetry.dictionary : nil
        // Asked for an object and the model did not load (Rule #5): recorded, never silent.
        let objectDetectorUnavailable = ctx.coreMlTargetLabel != nil && !ctx.coreMlDetectionEnabled
        let objectLockSecondaryTelemetry: [String: Any]? =
            ctx.coreMlSecondaryEnabled ? coreMlSecondaryDetector.telemetry.dictionary : nil
        if let objectLockTelemetry {
            logDiag("object lock: \(objectLockTelemetry.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: " "))")
        }
        // The motion-diff trackers' own abstentions and unlocks, and overwatch's frame-level
        // counts. Diagnostic log only for now: the objectLock telemetry shape on the report is the
        // CoreML detector's, and widening it to a second sensor is a schema conversation.
        logDiag(
            "implement lock (motion-diff): left=\(leftImplementTracker.telemetry.summary) "
                + "right=\(rightImplementTracker.telemetry.summary) overwatch=\(overwatch.summary)"
        )
        logDiag(
            "analyzeRecording finished: \(state.processedCount) frames processed, "
                + "\(state.trackedCount) tracked, \(String(format: "%.2f", elapsed))s elapsed"
        )
        settle {
            DispatchQueue.main.async {
                var result: [String: Any] = [
                    "frameCount": state.processedCount,
                    "trackedFrameCount": state.trackedCount,
                    "elapsedSeconds": elapsed,
                    "assetDurationSeconds": assetDurationSeconds,
                    "readerStatus": readerStatusString,
                    // See liveAnalysisResult's own comment -- two paths now produce a take, and
                    // a calibration run has to be able to say which one it is describing.
                    "analysisPath": "file",
                    "visionFailureCount": state.visionFailureCount,
                    "thermalState": thermalState,
                    "lowPowerModeEnabled": lowPowerModeEnabled,
                    "handPoseElapsedSeconds": state.handPoseElapsedSeconds,
                    "body3DElapsedSeconds": state.body3DElapsedSeconds,
                    "body3DFrameCount": state.body3DFrameCount,
                    "body3DAvailable": body3DAvailable,
                    // FRAME-RATE TRUTH. What the camera negotiated, what the analysis actually
                    // stepped by, and (with elapsedSeconds and frameCount) how many frames a
                    // second the analysis managed. A 28.4s clip taking 37.9s to analyse was only
                    // recoverable by hand off frameCount; the stride was not recoverable at all,
                    // so nobody could tell a slow pass from a dense one.
                    "captureFrameRate": captureFrameRateAtAnalysis,
                    "sampleStride": sampleEveryNthFrame,
                    // WHY THIS TAKE IS ON THE FILE PATH. Twenty of twenty captures in the
                    // 2026-09-28 export were, and the report could not say why.
                    "liveAttempted": self.lastLiveAttempted,
                ]
                // How many times the read was interrupted and picked up again, and how long it
                // waited for the app to come back on screen. Zero on an ordinary take.
                result["readerResumes"] = readerResumes
                result["readerSecondsWaitingForForeground"] = secondsWaitingForForeground
                if let reason = self.lastLiveFallbackReason {
                    result["liveFallbackReason"] = reason
                }
                if let coverage = self.lastLiveCoverage {
                    result["liveCoverage"] = coverage
                }
                if let dropRate = self.lastLiveDropRate {
                    result["liveDropRate"] = dropRate
                }
                // The honest "how much of what we wanted did we lose" on a take that FELL BACK,
                // which is the take whose live attempt is worth reading. See missRate's own
                // comment in liveAnalysisResult.
                if let coverage = self.lastLiveCoverage {
                    result["liveMissRate"] = max(0.0, 1.0 - coverage)
                }
                if let error = reader.error {
                    result["readerErrorMessage"] = error.localizedDescription
                }
                if let objectLock = objectLockTelemetry {
                    result["objectLock"] = objectLock
                }
                if let objectLockSecondary = objectLockSecondaryTelemetry {
                    result["objectLockSecondary"] = objectLockSecondary
                }
                // Omit-when-nil, same convention as leftImplement/rightImplement above -- the JS
                // bridge treats a missing key as "no confident box read," not a zeroed default.
                if let boxTopNormalizedY = boxTopNormalizedY {
                    result["boxTopNormalizedY"] = boxTopNormalizedY
                }
                if objectDetectorUnavailable { result["objectDetectorUnavailable"] = true }
                if let boxTopCandidateFrames { result["boxTopCandidateFrames"] = boxTopCandidateFrames }
                if let boxTopIfAdmitted { result["boxTopIfAdmitted"] = boxTopIfAdmitted }
                if let videoAsset = videoAssetTelemetry {
                    result["videoAsset"] = videoAsset
                }
                result["overwatch"] = overwatchTelemetry
                if let freeDiskSpaceBytes = freeDiskSpaceBytes {
                    result["freeDiskSpaceBytes"] = freeDiskSpaceBytes
                }
                if let maxInterFrameGapSeconds = state.maxInterFrameGapSeconds {
                    result["maxInterFrameGapSeconds"] = maxInterFrameGapSeconds
                }
                if let maxTracedGapSeconds = state.maxTracedGapSeconds {
                    result["maxTracedGapSeconds"] = maxTracedGapSeconds
                }
                result["wristGaps"] = Self.wristGapTelemetry(state)
                result["bodiesInView"] = Self.bodiesInViewTelemetry(state)
                call.resolve(result)
            }
        }
    }

    /// ONE FRAME, WHICHEVER SIDE IT ARRIVED FROM.
    ///
    /// Fed by the AVAssetReader loop in runPoseAnalysis (a clip already on disk) and by the
    /// live AVCaptureVideoDataOutput delegate (the athlete is still lifting). Everything that
    /// used to be a local of that loop is now on `ctx` (fixed for the take) or `state`
    /// (accumulating across frames), so the two feeders cannot diverge by accident.
    ///
    /// Applies the sampling stride itself -- a caller must NOT pre-filter, or the two paths
    /// end up sampling different frames and the numbers stop comparing.
    ///
    /// `progress` is the watchdog counter the file path's own stall check reads; the live path
    /// has no watchdog (there is no reader to get stuck) and passes nil.
    /// THE 3D REQUEST, TOLD WHICH LENS FILMED THE FRAME (round twenty-seven). A pinhole camera's
    /// focal length in pixels is half the frame's long side over tan(fov / 2), the principal point
    /// is the frame's centre, and the field of view is stated for the sensor's long axis. Only the
    /// 3D request reads intrinsics, so it gets its own handler and the 2D pose keeps the one it
    /// always had. With no field of view known it shares the 2D handler exactly as before.
    private static func body3DHandler(
        pixelBuffer: CVPixelBuffer,
        orientation: CGImagePropertyOrientation,
        fieldOfViewDeg: Double?,
        fallback: VNImageRequestHandler
    ) -> VNImageRequestHandler {
        guard let fov = fieldOfViewDeg, fov > 1, fov < 179 else { return fallback }
        let width = Float(CVPixelBufferGetWidth(pixelBuffer))
        let height = Float(CVPixelBufferGetHeight(pixelBuffer))
        guard width > 0, height > 0 else { return fallback }
        let focal = (max(width, height) / 2) / Float(tan(fov * Double.pi / 360))
        var intrinsics = matrix_float3x3(columns: (
            SIMD3<Float>(focal, 0, 0),
            SIMD3<Float>(0, focal, 0),
            SIMD3<Float>(width / 2, height / 2, 1)
        ))
        let data = Data(bytes: &intrinsics, count: MemoryLayout<matrix_float3x3>.size) as CFData
        return VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: orientation, options: [.cameraIntrinsics: data])
    }

    private func processFrame(
        sampleBuffer: CMSampleBuffer,
        ctx: AvFrameContext,
        state: AvFrameRunState,
        progress: AvAnalysisProgress?,
        // The live path hands in a scaled copy of the frame (see AvLiveFrameScaler); the file
        // path's reader already decoded at analysisDecodeMaxDimension and passes nil.
        pixelBufferOverride: CVPixelBuffer? = nil,
        // The live path samples by presentation time (see AvLiveAnalysisRun) and has already
        // decided this frame is wanted; only the file path uses the every-Nth guard.
        bypassStrideGuard: Bool = false,
        emit: @escaping ([String: Any]) -> Void
    ) {
        let thisFrameIndex = state.frameIndex
        state.frameIndex += 1
        guard bypassStrideGuard || thisFrameIndex % ctx.sampleEveryNthFrame == 0 else { return }
        // THE SENSOR STRIDES ARE STATED IN DELIVERED FRAMES, ON BOTH FEEDERS. body3DStride 120 means
        // "once a second at 120fps" and the file path's frameIndex counts every decoded frame, so
        // it did. The live path's frameIndex only counts the frames the cadence chose (one in
        // sampleEveryNthFrame), so the same 120 ran the 3D pose once every four seconds: the
        // 2026-10-02 row that went live had 6 3D frames against 27 on the file read of the set
        // before it, under MIN_BODY_3D_FRAMES for every bone, and the take's scale came from the
        // shoulder ruler alone. Scaling the index back up puts the strides in the same units on
        // both paths (RULE #3: thinned the same, never thinner on one feeder).
        let strideIndex = bypassStrideGuard ? thisFrameIndex * ctx.sampleEveryNthFrame : thisFrameIndex
        guard let pixelBuffer = pixelBufferOverride ?? CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        // Every frame of this loop runs Vision pose estimation, optionally Vision hand
        // pose, a CoreML object detection and a camera-drift estimate, and each of those
        // leaves autoreleased temporaries behind. Without a pool inside the loop they all
        // accumulate until the whole analysis finishes -- thousands of frames' worth of
        // transient image buffers held at once on a 60-second 1080p60 clip.
        //
        // That is the same memory pressure that produced "Cannot Complete Action" and the
        // media-services reset on a real device, which cut the athlete's music mid-set. The
        // 4K-to-1080p decode change addressed one contributor; this is the other one, and
        // it was still here: there was not a single autoreleasepool anywhere in this file.
        //
        // Wrapped from AFTER the sampling guards, which `return` out of this method rather
        // than crossing the closure boundary (a break or continue cannot, in Swift). Every
        // `continue` inside the wrapped body belongs to an inner joint loop, so those are
        // unaffected. The body is deliberately not re-indented past the pool, to keep the
        // diff readable against the original.
        autoreleasepool {
        let rawTimestampSeconds = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sampleBuffer))
        // See AvFrameRunState.timestampOrigin -- a no-op on the file path, and the difference
        // between a usable trace and a nonsensical one on the live path.
        if state.timestampOrigin == nil { state.timestampOrigin = rawTimestampSeconds }
        let timestampSeconds = rawTimestampSeconds - (state.timestampOrigin ?? 0)
        if let previous = state.previousProcessedTimestamp {
            let gap = timestampSeconds - previous
            if gap > (state.maxInterFrameGapSeconds ?? 0) { state.maxInterFrameGapSeconds = gap }
        }
        state.previousProcessedTimestamp = timestampSeconds
        // Vision's normalized joint coordinates are relative to the UPRIGHT (oriented)
        // image, not the raw pixel buffer's own native layout -- CVPixelBufferGetWidth/
        // Height report the raw buffer (landscape sensor order for a 90-degree-rotated
        // recording), so width/height get swapped here to match what Vision actually
        // measured against. The JS bridge (vision-body-landmarks.ts) needs real pixel
        // dimensions, not just normalized 0-1 values, to undo the aspect-ratio distortion
        // pose-tracking.ts's own angle math is sensitive to on non-square (portrait) video
        // -- see that file's comment on why angle computations need proportionally-correct
        // coordinates, not independently-normalized-per-axis ones.
        let rawWidth = CVPixelBufferGetWidth(pixelBuffer)
        let rawHeight = CVPixelBufferGetHeight(pixelBuffer)
        let swapDimensions: Bool
        switch ctx.orientation {
        case .left, .right, .leftMirrored, .rightMirrored: swapDimensions = true
        default: swapDimensions = false
        }
        let frameWidth = swapDimensions ? rawHeight : rawWidth
        let frameHeight = swapDimensions ? rawWidth : rawHeight

        var joints: [[String: Any]] = []
        // Every body landmark this frame, flattened, for AvOverwatch's frozen-frame check --
        // a pose that is bit-for-bit identical to the last frame's is a pose request
        // returning cached results, not an athlete who did not move.
        var landmarkSignature: [Double] = []
        var tracked = false
        var leftWristJoint: (x: Double, y: Double)?
        var rightWristJoint: (x: Double, y: Double)?
        // The body's own measuring stick for the object tracker's plausibility gate -- the
        // shoulders are the fallback span when a wrist drops out. See
        // AvTrackerArbiter.bodyYardstickPx and shared/tracker-arbiter.ts.
        var leftShoulderJoint: (x: Double, y: Double)?
        var rightShoulderJoint: (x: Double, y: Double)?
        var leftAnkleJoint: (x: Double, y: Double)?
        var rightAnkleJoint: (x: Double, y: Double)?
        // pixelBuffer already comes back downscaled straight from the reader's own decode
        // (see outputSettings' own comment above, where the reader is set up) -- no
        // separate per-frame Vision-side downscale needed on top of that; a first attempt at
        // exactly that (rendering a scaled CIImage per sampled frame) made the "Cannot
        // Complete Action" failures below worse, not better, most likely by adding its own
        // Core Image render pass on top of a decode that was still happening at full 4K
        // regardless. Decoding smaller in the first place fixes the actual bulk of the cost
        // (every frame gets decoded, not just the sampled ones) instead of shaving cost off
        // only the fraction of frames Vision ever touches.
        let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: ctx.orientation, options: [:])
        // The one person this frame is read from -- see athlete(among:state:).
        var chosenBody: VNHumanBodyPoseObservation?
        do {
            try handler.perform([ctx.poseRequest])
            chosenBody = Self.athlete(
                among: (ctx.poseRequest.results as? [VNHumanBodyPoseObservation]) ?? [],
                objects: ctx.coreMlDetectionEnabled ? coreMlImplementDetector.objectsLastSeen + coreMlSecondaryDetector.objectsLastSeen : [],
                at: timestampSeconds, state: state
            )
            if let observation = chosenBody {
                tracked = true
                state.trackedCount += 1
                // The hole in the TRACE, not in the sampler -- see maxTracedGapSeconds.
                if let previousTraced = state.previousTracedTimestamp {
                    let tracedGap = timestampSeconds - previousTraced
                    if tracedGap > (state.maxTracedGapSeconds ?? 0) { state.maxTracedGapSeconds = tracedGap }
                }
                state.previousTracedTimestamp = timestampSeconds
                for (jointName, label) in Self.bodyPoseJoints {
                    guard let point = try? observation.recognizedPoint(jointName), point.confidence > 0.1 else {
                        continue
                    }
                    // Vision's own coordinate convention: normalized 0-1, origin at
                    // BOTTOM-left -- different from the top-left-origin image space most
                    // of the rest of this app assumes. Left as raw Vision coordinates
                    // here; Phase 3's vision-body-landmarks.ts bridge is where that
                    // Y-flip belongs (matching how ar-body-landmarks.ts's own comment
                    // handles ARKit's own coordinate quirks at the bridge layer, not
                    // here at the source).
                    joints.append([
                        "name": label,
                        "x": Double(point.location.x),
                        "y": Double(point.location.y),
                        "confidence": Double(point.confidence),
                    ])
                    landmarkSignature.append(Double(point.location.x))
                    landmarkSignature.append(Double(point.location.y))
                    if label == "leftWrist" {
                        leftWristJoint = (x: Double(point.location.x), y: Double(point.location.y))
                    } else if label == "rightWrist" {
                        rightWristJoint = (x: Double(point.location.x), y: Double(point.location.y))
                    } else if label == "leftShoulder" {
                        leftShoulderJoint = (x: Double(point.location.x), y: Double(point.location.y))
                    } else if label == "rightShoulder" {
                        rightShoulderJoint = (x: Double(point.location.x), y: Double(point.location.y))
                    } else if label == "leftAnkle" {
                        leftAnkleJoint = (x: Double(point.location.x), y: Double(point.location.y))
                    } else if label == "rightAnkle" {
                        rightAnkleJoint = (x: Double(point.location.x), y: Double(point.location.y))
                    }
                }
                Self.recordWristSighting(state: state, at: timestampSeconds, left: leftWristJoint, right: rightWristJoint)
            }
        } catch {
            state.visionFailureCount += 1
            logDiag("Vision request failed on frame \(thisFrameIndex): \(error.localizedDescription)")
        }

        // A separate perform() call reusing the same handler -- same precedent
        // detectBoxTopCandidate below already establishes for rectanglesRequest -- rather
        // than bundling into the poseRequest call above, specifically so
        // handPoseElapsedSeconds measures hand-pose's own cost in isolation, not a total
        // that conflates it with the already-accepted pose-only cost.
        var handJoints: [[String: Any]] = []
        let handPoseStart = Date()
        let runHandPose = strideIndex % ctx.handPoseStride == 0
        do {
            // With a second person in view, ask for their hands too so the athlete's are not
            // crowded out, then keep only the hands at the athlete's wrists.
            ctx.handPoseRequest.maximumHandCount = state.mostBodiesInOneFrame > 1 ? 4 : 2
            if runHandPose { try handler.perform([ctx.handPoseRequest]) }
            if runHandPose, let handObservations = ctx.handPoseRequest.results as? [VNHumanHandPoseObservation] {
                for (handIndex, observation) in handObservations.enumerated() {
                    // Chirality (.left/.right/.unknown) is available here but deliberately
                    // not read -- see vision-body-landmarks.ts's visionRefineGripSeed for
                    // why grip-seed matching goes by proximity to the Pose-derived wrist
                    // instead: its sense depends on camera mirroring this app doesn't
                    // consistently control. `hand` is just a stable per-frame index (0/1)
                    // so the JS bridge can group a frame's joints back into per-hand sets.
                    guard let points = try? observation.recognizedPoints(forGroupKey: .all) else { continue }
                    if state.mostBodiesInOneFrame > 1, let handWrist = points[VNHumanHandPoseObservation.JointName.wrist.rawValue] {
                        let athleteWrists = [leftWristJoint, rightWristJoint].compactMap { $0 }
                        if !athleteWrists.isEmpty {
                            var nearest = Double.greatestFiniteMagnitude
                            for wrist in athleteWrists {
                                nearest = min(nearest, hypot(Double(handWrist.location.x) - wrist.x, Double(handWrist.location.y) - wrist.y))
                            }
                            if nearest > Self.handBelongsWithin {
                                state.handsOfAnotherPerson += 1
                                continue
                            }
                        }
                    }
                    for (jointName, label) in Self.handPoseJoints {
                        // recognizedPoints(forGroupKey:) returns [VNRecognizedPointKey: VNRecognizedPoint] --
                        // JointName's own .rawValue is what actually indexes it, not the JointName enum
                        // case directly (real compiler error caught in CI: "cannot convert value of type
                        // 'VNHumanHandPoseObservation.JointName' to expected argument type
                        // 'VNRecognizedPointKey'").
                        guard let point = points[jointName.rawValue], point.confidence > 0.1 else { continue }
                        handJoints.append([
                            "hand": handIndex,
                            "name": label,
                            "x": Double(point.location.x),
                            "y": Double(point.location.y),
                            "confidence": Double(point.confidence),
                        ])
                    }
                }
            }
        } catch {
            // Deliberately not folded into visionFailureCount -- that counter's whole
            // purpose (see its own comment above) is distinguishing "Vision errored" from
            // "Vision ran cleanly and found nothing," and conflating a brand-new, still-
            // unproven request's failures with the already-trusted pose request's would
            // hide exactly the signal Section A5's on-device validation needs to see.
            logDiag("Hand pose request failed on frame \(thisFrameIndex): \(error.localizedDescription)")
        }
        state.handPoseElapsedSeconds += Date().timeIntervalSince(handPoseStart)

        // Phase B: real depth, iOS 17+ only -- see body3DRequest's own comment above for why
        // this is nil (and this whole block a no-op) below that OS version. A separate
        // perform() call on the same handler, same "isolate this request's own timing"
        // reasoning as handPoseElapsedSeconds above, gated by its own stride (unlike hand
        // pose, this hasn't earned "every sampled frame" trust yet -- see
        // body3DDetectionStride's own comment).
        var body3DJoints: [[String: Any]] = []
        // THE SKELETON'S OWN SCALE, SO THE CLIENT CAN TURN IT INTO A RULER. Vision's 3D pose
        // reports every joint in metres, but on a phone with no depth sensor those metres are
        // scaled to a REFERENCE stature, not the athlete's; `heightEstimation` says which. The
        // client corrects a reference skeleton by the athlete's known height and takes a
        // measured one (LiDAR) as is -- see body-3d-ruler.ts. Emitted only on frames that ran
        // the 3D request, omit-when-nil like everything else here.
        var body3DHeightM: Double? = nil
        var body3DHeightSource: String? = nil
        if let body3DRequest = ctx.body3DRequest, strideIndex % ctx.body3DDetectionStride == ctx.body3DPhaseOffset {
            let body3DStart = Date()
            do {
                try Self.body3DHandler(pixelBuffer: pixelBuffer, orientation: ctx.orientation, fieldOfViewDeg: ctx.fieldOfViewDeg, fallback: handler)
                    .perform([body3DRequest])
                if #available(iOS 17.0, *), let observation = Self.athleteBody3D(among: body3DRequest.results, state: state) {
                    body3DHeightM = Double(observation.bodyHeight)
                    body3DHeightSource = observation.heightEstimation == .measured ? "measured" : "reference"
                    // THE SAME SKELETON SEEN FROM THE LENS. Vision's joint positions are in a
                    // scene space anchored on the root joint, and `cameraOriginMatrix` says
                    // where the camera sits in that space -- so its inverse carries every joint
                    // into the CAMERA's frame, where x and y lie in the image plane and z is
                    // depth. That is what makes a bone's in-plane length comparable to its 2D
                    // span on the same frame (body-3d-ruler.ts, the in-plane method): the
                    // scene-space coordinates say how long a bone is, the camera-space ones say
                    // how much of that length the image can see. Emitted BESIDE the scene
                    // coordinates, never instead of them.
                    let sceneToCamera = observation.cameraOriginMatrix.inverse
                    for (jointName, label) in Self.body3DPoseJoints {
                        // Unlike the 2D VNRecognizedPoint this plugin's other requests use,
                        // VNHumanBodyRecognizedPoint3D has no confidence property at all (its
                        // real class hierarchy -- confirmed against Apple's own docs after
                        // verify_build caught the build assuming one -- is
                        // NSObject -> VNPoint3D(position) -> VNRecognizedPoint3D(identifier) ->
                        // VNHumanBodyRecognizedPoint3D(localPosition, parentJoint), nothing in
                        // that chain adds confidence). recognizedPoint(_:) itself is the
                        // availability gate: it throws for any joint Vision isn't reporting this
                        // frame, so a joint that reaches here at all is one Vision is already
                        // vouching for -- try? converts that throw into skip via continue, same
                        // effect the old confidence guard was reaching for.
                        guard let point = try? observation.recognizedPoint(jointName) else {
                            continue
                        }
                        // .position is a simd_float4x4 (Apple's own documented convention for
                        // every 3D point Vision reports, matching ARKit's own transform-matrix
                        // shape) -- real-world meters, relative to the skeleton's root joint
                        // (center of the hip), translation in the 4th column. NOT .localPosition
                        // (relative to the PARENT joint in the skeleton hierarchy) -- every other
                        // joint this plugin emits shares ONE coordinate space, and .position is
                        // the one that matches that convention.
                        let translation = point.position.columns.3
                        let inCamera = (sceneToCamera * point.position).columns.3
                        body3DJoints.append([
                            "name": label,
                            "x": Double(translation.x),
                            "y": Double(translation.y),
                            "z": Double(translation.z),
                            // Camera-space position, metres: image-plane x/y and depth z.
                            "cx": Double(inCamera.x),
                            "cy": Double(inCamera.y),
                            "cz": Double(inCamera.z),
                            // No real per-joint confidence to report (see above) -- 1.0 for
                            // every joint that resolved, so the JS bridge's shared Landmark
                            // shape (visibility/confidence-gated like every other source) still
                            // treats these as fully trusted rather than reading a fabricated
                            // partial score.
                            "confidence": 1.0,
                        ])
                    }
                }
            } catch {
                // Deliberately not folded into visionFailureCount -- same reasoning as hand
                // pose's own catch block above: this is a brand-new, still-unproven request,
                // and conflating its failures with the already-trusted pose request's would
                // hide exactly the signal on-device validation needs to see.
                logDiag("3D body pose request failed on frame \(thisFrameIndex): \(error.localizedDescription)")
            }
            state.body3DFrameCount += 1
            state.body3DElapsedSeconds += Date().timeIntervalSince(body3DStart)
        }

        if ctx.detectBox, strideIndex % ctx.boxDetectionStride == 0,
           let candidate = detectBoxTopCandidate(
               handler: handler, request: ctx.rectanglesRequest,
               leftAnkle: leftAnkleJoint, rightAnkle: rightAnkleJoint
           ) {
            state.boxTopCandidates.append(candidate)
        }

        // OVERWATCH SPEAKS FIRST, BEFORE EITHER OBJECT TRACKER RUNS.
        //
        // What the BODY tracker knows, plus overwatch's verdict on whether it can be believed
        // this frame and whether this frame is new at all, handed to BOTH object trackers so
        // they are checked against the same referee. The motion-diff implement trackers
        // below used to run outside arbitration entirely -- a jumped wrist that the CoreML
        // detector correctly abstained on still re-seeded the motion-diff lock on the wrong
        // part of the image. See AvOverwatch, AvTrackerArbiter and shared/tracker-arbiter.ts.
        let overwatchFrame = overwatch.judge(
            pixelBuffer: pixelBuffer,
            landmarkSignature: landmarkSignature,
            anchor: AvTrackerArbiter.handAnchor(leftWrist: leftWristJoint, rightWrist: rightWristJoint),
            yardstick: AvTrackerArbiter.bodyYardstick(
                leftWrist: leftWristJoint, rightWrist: rightWristJoint,
                leftShoulder: leftShoulderJoint, rightShoulder: rightShoulderJoint,
                frameWidth: Double(frameWidth), frameHeight: Double(frameHeight)
            ),
            frameWidth: Double(frameWidth), frameHeight: Double(frameHeight)
        )
        let bodyContext = overwatchFrame.body

        // Phase 5: object/implement tracking -- only worth the extra downscale+render
        // work on a frame that actually has a wrist to anchor the search on, same
        // "skip when there's nothing to track from" precedent bar-tracker-dialog.tsx
        // and ar-bar-tracker-dialog.tsx both already establish for their own callers.
        var leftImplement: [String: Any]?
        var rightImplement: [String: Any]?
        if leftWristJoint != nil || rightWristJoint != nil,
           let working = extractWorkingFrame(
               pixelBuffer: pixelBuffer, orientation: ctx.orientation, frameWidth: frameWidth, frameHeight: frameHeight
           ) {
            if let wrist = leftWristJoint {
                let wristWorkingX = wrist.x * Double(working.width)
                let wristWorkingY = (1.0 - wrist.y) * Double(working.height)
                if let result = leftImplementTracker.track(
                    rgba: working.rgba, luma: working.luma, width: working.width, height: working.height,
                    wristX: wristWorkingX, wristY: wristWorkingY,
                    overwatch: overwatchFrame
                ) {
                    leftImplement = implementResultDict(result)
                }
            }
            if let wrist = rightWristJoint {
                let wristWorkingX = wrist.x * Double(working.width)
                let wristWorkingY = (1.0 - wrist.y) * Double(working.height)
                if let result = rightImplementTracker.track(
                    rgba: working.rgba, luma: working.luma, width: working.width, height: working.height,
                    wristX: wristWorkingX, wristY: wristWorkingY,
                    overwatch: overwatchFrame
                ) {
                    rightImplement = implementResultDict(result)
                }
            }
        }

        // Additive signal -- see AvCoreMlImplementDetector's own header comment. Runs on the
        // full pixelBuffer (not the downscaled working frame the motion-diff trackers above
        // use), since Vision's own CoreML/tracking requests do their own internal scaling and
        // want real image data to track a visual appearance against, not a coarse 160px
        // proxy. coreMlTargetLabel picks which of the model's classes this call actually
        // cares about (see runPoseAnalysis's own comment) -- med-ball throws and now
        // barbell/dumbbell/kettlebell lifts share this exact detector and wiring, just
        // pointed at a different class. wristRegionOfInterest (nil when neither wrist was
        // found this frame) narrows the SEARCH area for a fresh detection to roughly where
        // the equipment already is -- see AvCoreMlImplementDetector.regionOfInterest's own
        // comment for why that's a meaningfully cheaper lever than downscaling the image
        // (already tried, made things worse -- see extractWorkingFrame's own comment above)
        // or running detection concurrently with capture (already tried, caused real
        // on-device thermal throttling -- see this file's header comment).
        // bodyContext (built by overwatch above, before the motion-diff trackers ran) is what
        // the BODY tracker knows, handed to the object tracker so it can be checked against
        // it. This is the whole unification in one variable: the two systems ran side by
        // side for a year and never once compared notes, and every drifted lock that cost a
        // take was a lock nobody asked the obvious question about. See AvTrackerArbiter and
        // shared/tracker-arbiter.ts.
        var coreMlImplement: [String: Any]?
        if ctx.coreMlDetectionEnabled, let targetLabel = ctx.coreMlTargetLabel,
           let result = coreMlImplementDetector.track(
               pixelBuffer: pixelBuffer, sampleBuffer: sampleBuffer, orientation: ctx.orientation, targetLabel: targetLabel,
               regionOfInterest: AvCoreMlImplementDetector.regionOfInterest(leftWrist: leftWristJoint, rightWrist: rightWristJoint),
               body: bodyContext
           ) {
            coreMlImplement = coreMlResultDict(result.box, confidence: result.confidence, held: result.held)
        }

        // The second class, sampled rather than tracked every frame.
        //
        // Every-frame detection is what the primary class is for: it follows the implement,
        // so a gap in it is a gap in the trace. The secondary exists to answer questions that
        // need a good sample rather than a continuous one -- above all real-world scale from
        // a plate's diameter, which is a median over the take and needs tens of readings, not
        // hundreds. Running it on every frame would double the per-frame Vision work on a
        // phone this file's own header records as already thermally constrained, for
        // measurements that do not improve past a few dozen samples.
        //
        // No region of interest either: the primary is narrowed to where the wrists are
        // because it is following the thing in the hands, while a plate sits out at the end
        // of the bar, well outside that box. Searching the whole frame is the point.
        var coreMlSecondary: [String: Any]?
        if ctx.coreMlSecondaryEnabled, let secondaryLabel = ctx.coreMlSecondaryLabel,
           state.processedCount % Self.coreMlSecondaryEveryNthFrame == 0,
           let secondary = coreMlSecondaryDetector.track(
               pixelBuffer: pixelBuffer, sampleBuffer: sampleBuffer, orientation: ctx.orientation,
               targetLabel: secondaryLabel, regionOfInterest: nil,
               // The same body context, and the secondary needs it MORE than the primary
               // does. It searches the whole frame by design -- a plate sits out at the end
               // of the bar, well outside a wrist-anchored region -- so until now it was the
               // one detector with no spatial constraint of any kind on what it could pick
               // up. On a barbell lift it is also the detector that sets the real-world
               // scale, which makes it the one whose mistakes are most expensive.
               body: bodyContext
           ) {
            var dict = coreMlResultDict(secondary.box, confidence: secondary.confidence, held: secondary.held)
            dict["label"] = secondaryLabel
            coreMlSecondary = dict
        }

        // Same gate as the CoreML detector above -- handheld camera shake is a real problem
        // for every tracking mode; this rides along on the same enable/disable decision
        // rather than a separate one, since a session worth enabling object detection for is
        // also worth stabilizing.
        var cameraDrift: [String: Any]?
        if ctx.coreMlDetectionEnabled,
           let drift = cameraStabilizer.drift(for: pixelBuffer, orientation: ctx.orientation, frameWidth: frameWidth, frameHeight: frameHeight) {
            cameraDrift = ["x": drift.x, "y": drift.y]
        }

        state.processedCount += 1
        // Mirrors processedCount into the thread-safe counter analyzeRecording's watchdog
        // reads from a different queue -- see AvAnalysisProgress's own comment. Kept as a
        // separate increment rather than replacing processedCount everywhere it's already
        // used below, so this stays a pure addition with no risk to the existing diagnostic
        // reporting this function already does.
        progress?.increment()
        var eventData: [String: Any] = [
            "frameIndex": thisFrameIndex,
            "timestamp": timestampSeconds,
            "tracked": tracked,
            "joints": joints,
            "frameWidth": frameWidth,
            "frameHeight": frameHeight,
        ]
        // Omit-when-nil, matching ArCameraPreviewPlugin's own
        // implementResultDict pattern -- the JS bridge treats a missing key the
        // same as "no lock this frame," not a zeroed/default point.
        if let leftImplement = leftImplement { eventData["leftImplement"] = leftImplement }
        if let rightImplement = rightImplement { eventData["rightImplement"] = rightImplement }
        if let coreMlImplement = coreMlImplement { eventData["coreMlImplement"] = coreMlImplement }
        if let coreMlSecondary = coreMlSecondary { eventData["coreMlSecondary"] = coreMlSecondary }
        if let cameraDrift = cameraDrift { eventData["cameraDrift"] = cameraDrift }
        // HOW SURE VISION WAS THAT A BODY WAS THERE (2026-11-25). An untracked frame is Vision
        // returning no body; a tracked frame with few joints is a body whose joints fell under the
        // 0.1 guard above. The bench at 0.5x loses its body at the chest and nobody could say which
        // of the two it was; with this on every tracked frame, bodyLoss in the export says so.
        if tracked, let observation = chosenBody {
            eventData["bodyConfidence"] = Double(observation.confidence)
        }
        // EVERYBODY ELSE IN THE PICTURE, so the choice can be made again after the take with the
        // whole of it in hand (the-lifter-among-several-people.ts). Choosing frame by frame held
        // onto a seated bystander for the last ten seconds of an RDL (round thirty set 4): the
        // athlete crossed in front of them and a plate beside the bystander looked held. Who did
        // the lift is plain once the take is over. Up to three other people, same joint format.
        if tracked, let chosen = chosenBody, let everybody = ctx.poseRequest.results as? [VNHumanBodyPoseObservation], everybody.count > 1 {
            var otherBodies: [[[String: Any]]] = []
            for other in everybody where other !== chosen {
                var otherJoints: [[String: Any]] = []
                for (jointName, label) in Self.bodyPoseJoints {
                    guard let point = try? other.recognizedPoint(jointName), point.confidence > 0.1 else { continue }
                    otherJoints.append([
                        "name": label,
                        "x": Double(point.location.x),
                        "y": Double(point.location.y),
                        "confidence": Double(point.confidence),
                    ])
                }
                if !otherJoints.isEmpty { otherBodies.append(otherJoints) }
                if otherBodies.count >= 3 { break }
            }
            if !otherBodies.isEmpty { eventData["otherBodies"] = otherBodies }
        }
        // Omit-when-empty, not always-present like joints above -- a hand out of frame is
        // genuinely "nothing to report this frame," the same semantics leftImplement/
        // cameraDrift already use, not core per-frame state every consumer depends on.
        if !handJoints.isEmpty { eventData["handJoints"] = handJoints }
        if !body3DJoints.isEmpty { eventData["body3DJoints"] = body3DJoints }
        if let body3DHeightM { eventData["body3DHeightM"] = body3DHeightM }
        if let body3DHeightSource { eventData["body3DHeightSource"] = body3DHeightSource }
        DispatchQueue.main.async {
            emit(eventData)
        }
        }
    }

    private static func median(_ values: [Double]) -> Double {
        let sorted = values.sorted()
        let mid = sorted.count / 2
        return sorted.count % 2 == 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
    }

    // Same mapping ArCameraPreviewPlugin's own thermalStateDescription already uses (see that
    // file) -- duplicated rather than shared since the two plugins don't otherwise share a base
    // class. Read once at the end of analysis: this whole pipeline is CPU-bound Vision work, so
    // if a phone throttled partway through a clip, that's a real, public, documented explanation
    // for analysis slowing down or bailing out early -- exactly the kind of root cause
    // assetDurationSeconds/readerStatus alone can't distinguish from anything else.
    private func thermalStateDescription(_ state: ProcessInfo.ThermalState) -> String {
        switch state {
        case .nominal: return "nominal"
        case .fair: return "fair"
        case .serious: return "serious"
        case .critical: return "critical"
        @unknown default: return "unknown"
        }
    }

    // Free space on the volume actually holding this app's documents, at the moment analysis
    // finishes -- the same volume startRecording/stopRecording write clips to. Distinct from
    // (and a cheaper, per-recording complement to) the admin Video Storage page's own
    // system-wide free-space figure: this ties a specific low-space reading to a specific
    // clip's own diagnostics instead of only being visible as a global snapshot an admin has to
    // separately think to go check.
    private func availableDiskSpaceBytes() -> Int64? {
        guard let docsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            return nil
        }
        return try? docsURL.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
            .volumeAvailableCapacityForImportantUsage
    }

    // Box jump has a real, physical target the athlete jumps ONTO -- unlike a barbell/med
    // ball/kettlebell (AvImplementTracker's own job, motion-diff based: nothing to follow by
    // recognition), a box is stationary, so motion-diff finds nothing to track. What it DOES
    // have is a real, detectable shape: VNDetectRectanglesRequest finds the box's own top
    // surface as a (perspective-distorted) quadrilateral, the same public Vision API this
    // pipeline already builds everything else on. topLeft/topRight are the two corners with
    // the largest y (Vision's bottom-left-origin convention -- larger y is higher up the
    // frame), i.e. the physical top edge of whatever rectangle this is.
    //
    // Picking WHICH rectangle in frame is the box (not a doorframe, a mat, a rack upright) uses
    // the same plausibility-bound philosophy as ArImplementTracker.swift's own
    // maxPlausibleImplementSpeedMps: reject anything that couldn't physically be the box rather
    // than trying to positively identify it by appearance. Requires an ankle joint that frame
    // to check against (nothing to validate proximity to otherwise) and keeps only the
    // candidate whose horizontal center sits closest to the ankle's own x -- the athlete stands
    // right in front of (or on top of) the box, so the box is never far from directly under
    // their own feet in frame.
    //
    // UNTUNED, flagged honestly rather than assumed -- there's no camera to calibrate any of
    // these fractions against in this environment, same caveat as every other constant in this
    // pipeline picked by reasoning instead of measurement (see e.g. AvImplementTracker's own
    // motionDiffThreshold comment).
    private let boxHorizontalToleranceFraction = 0.3
    private let boxMaxHeightAboveAnkleFraction = 0.6
    // A box's top surface, viewed from roughly straight on (how this is filmed -- the athlete
    // needs the whole jump in frame), reads as a quadrilateral somewhere between "almost square"
    // and "noticeably wider than tall," never a thin sliver. A gym floor seam, a mat edge, or a
    // shadow line is exactly the shape this was mistaking for a box top before this guard existed
    // -- long and thin, nowhere near square. boundingBox is VNRectangleObservation's own
    // normalized, axis-aligned bounding box of the (possibly perspective-skewed) quad; its
    // width/height ratio is a cheap, resolution-independent proxy for "roughly box-shaped" that
    // doesn't need the actual corner geometry the height/horizontal checks below already use for
    // a different purpose (position, not shape). UNTUNED, same honest caveat as every other
    // constant in this pipeline -- no camera in this environment to calibrate against a real box
    // photographed from a real filming angle.
    private let boxMinAspectRatio = 0.5
    private let boxMaxAspectRatio = 3.0

    private func detectBoxTopCandidate(
        handler: VNImageRequestHandler,
        request: VNDetectRectanglesRequest,
        leftAnkle: (x: Double, y: Double)?,
        rightAnkle: (x: Double, y: Double)?
    ) -> Double? {
        let ankles = [leftAnkle, rightAnkle].compactMap { $0 }
        guard !ankles.isEmpty else { return nil }
        let ankleX = ankles.map { $0.x }.reduce(0, +) / Double(ankles.count)
        let ankleY = ankles.map { $0.y }.reduce(0, +) / Double(ankles.count)

        do {
            try handler.perform([request])
        } catch {
            return nil
        }
        guard let observations = request.results as? [VNRectangleObservation] else { return nil }

        var best: (topY: Double, horizontalDistance: Double)?
        for obs in observations {
            // Cheapest check first -- rejects floor seams/mat edges/shadow lines before doing
            // any of the position math below on a candidate that was never going to be the box
            // regardless of where it sits.
            let boundingBox = obs.boundingBox
            guard boundingBox.height > 0 else { continue }
            let aspectRatio = Double(boundingBox.width / boundingBox.height)
            guard aspectRatio >= boxMinAspectRatio, aspectRatio <= boxMaxAspectRatio else { continue }
            let topY = Double(obs.topLeft.y + obs.topRight.y) / 2
            let centerX = Double(obs.topLeft.x + obs.topRight.x + obs.bottomLeft.x + obs.bottomRight.x) / 4
            // The box's top has to sit above the athlete's own standing ankle level (it's an
            // elevated platform) but not implausibly far above it (a doorway lintel, a ceiling
            // beam) -- see this function's own comment on why these are reasoned bounds, not
            // measured ones.
            let heightAboveAnkle = topY - ankleY
            guard heightAboveAnkle > 0, heightAboveAnkle <= boxMaxHeightAboveAnkleFraction else { continue }
            let horizontalDistance = abs(centerX - ankleX)
            guard horizontalDistance <= boxHorizontalToleranceFraction else { continue }
            if best == nil || horizontalDistance < best!.horizontalDistance {
                best = (topY: topY, horizontalDistance: horizontalDistance)
            }
        }
        return best?.topY
    }

    private func cgOrientation(for transform: CGAffineTransform) -> CGImagePropertyOrientation {
        switch (transform.a, transform.b, transform.c, transform.d) {
        case (0, 1, -1, 0): return .right
        case (0, -1, 1, 0): return .left
        case (-1, 0, 0, -1): return .down
        default: return .up
        }
    }

    // Defense-in-depth for the same storage-bloat edge case -- a temp file only survives to
    // here if the JS side's own deleteRecording call never ran (app killed before it could, a
    // crash, an upload that failed before cleanup). Swept at the start of every start() call
    // so a string of interrupted sessions can't slowly fill the device's storage.
    //
    // "Stale" has to mean stale. This swept EVERY av-*.mov in tmp unconditionally, which was
    // safe only while analysis finished before the athlete could reach the camera again --
    // no longer true since AvBarTrackerDialog started closing at stopRecording and leaving
    // the (much slower) analysis pass running in the background. Opening the tracker for the
    // very next set then called start() -> this, which deleted the clip AVAssetReader was
    // still reading, and the read died partway through as status .failed / "Cannot Complete
    // Action" -- surfacing to the athlete as "Analysis stopped early" with metrics covering
    // only the frames that had been read before the file went away. Confirmed against a real
    // field report: a 35.8s bench clip, 781 of 952 frames read, reader .failed.
    //
    // Two independent guards, because either alone leaves a real hole: activePaths covers
    // this process's own in-flight recording/analysis exactly, and the age floor covers what
    // it can't know about (a clip from a previous launch that the JS side is about to analyze,
    // and any future caller that forgets to register a path).
    private func purgeStaleRecordings() {
        let tmp = FileManager.default.temporaryDirectory
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: tmp, includingPropertiesForKeys: [.contentModificationDateKey]
        ) else {
            return
        }
        let inUse = Self.activePathsQueue.sync { Self.activePaths }
        let cutoff = Date().addingTimeInterval(-Self.staleRecordingAgeSeconds)
        for file in files where file.lastPathComponent.hasPrefix("av-") {
            if inUse.contains(file.path) {
                logDiag("purge: skipping in-use recording \(file.lastPathComponent)")
                continue
            }
            let modified = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?
                .contentModificationDate
            if let modified = modified, modified > cutoff {
                logDiag("purge: skipping recent recording \(file.lastPathComponent)")
                continue
            }
            try? FileManager.default.removeItem(at: file)
        }
    }

    // Long enough to outlast any analysis pass this plugin can produce (the read loop's own
    // watchdog gives up well before this) plus the upload that runs alongside it, short
    // enough that a genuinely abandoned clip still gets swept the same session.
    private static let staleRecordingAgeSeconds: TimeInterval = 30 * 60

    // Every clip this process is currently writing or reading. Static (not per-instance)
    // because purgeStaleRecordings sweeps a directory shared by every clip regardless of
    // which plugin instance made it, and guarded by its own queue because startRecording
    // (main), analyzeRecording (its analysis queue) and start() (main) all touch it.
    private static var activePaths: Set<String> = []
    private static let activePathsQueue = DispatchQueue(label: "forge.av.activePaths")

    private static func markPathActive(_ path: String) {
        activePathsQueue.sync { _ = activePaths.insert(path) }
    }

    // THE LENS A FILE WAS FILMED ON, SO VISION CAN BE TOLD (2026-11-24, round twenty-seven).
    // VNDetectHumanBodyPose3DRequest estimates depth from the image and, with no camera
    // intrinsics, from a lens it has to assume. At 0.5x (106 degrees) the wrist depths it returned
    // put the depth ruler 1.8-1.9x high on the bench and the press, where the 3D bone lengths --
    // which do not depend on depth -- stayed within 3% of the sensor. The field of view of the
    // format a file was recorded on is kept here by path, so the file path can hand the request
    // the same intrinsics the live path does. A file not recorded in this session gets none, as
    // before.
    private static var recordedFieldOfViewDeg: [String: Double] = [:]
    private static func rememberFieldOfView(_ fov: Double?, forPath path: String) {
        guard let fov, fov > 0 else { return }
        activePathsQueue.sync { recordedFieldOfViewDeg[path] = fov }
    }
    private static func recordedFieldOfView(forPath path: String) -> Double? {
        activePathsQueue.sync { recordedFieldOfViewDeg[path] }
    }
    private var activeFieldOfViewDeg: Double? {
        guard let fov = currentInput?.device.activeFormat.videoFieldOfView, fov > 0 else { return nil }
        return Double(fov)
    }

    private static func markPathInactive(_ path: String) {
        activePathsQueue.sync { _ = activePaths.remove(path) }
    }

    // Downscaled working-resolution buffers for AvImplementTracker's motion-diff scan --
    // same WORKING_MAX_DIM=160 budget as implement-tracking.ts's own (see that file's
    // comment: large enough to localize a held implement's centroid, small enough that a
    // full-frame diff is cheap every tick regardless of the camera's native resolution).
    // .oriented(orientation) reorients the raw BGRA buffer into the exact same upright
    // coordinate space Vision's own joint normalization already measured against (the
    // frameWidth x frameHeight already computed by the caller), so the returned buffer's
    // pixel grid lines up with Vision's joints with nothing further to correct for.
    private static let implementWorkingMaxDim = 160

    private struct WorkingFrame {
        // Row-major, top-left origin, width*height*4 (rgba) / width*height (luma) --
        // UNVERIFIED on real hardware, flagged honestly rather than assumed (this
        // environment has no device to render against): CIContext.render(_:toBitmap:...)
        // is documented top-left-origin/row-major output, matching this codebase's own
        // established pattern for anything that can't be confirmed without a physical
        // device (see e.g. ArImplementTracker.swift's own orientation caveat).
        var rgba: [UInt8]
        var luma: [UInt8]
        var width: Int
        var height: Int
    }

    private func extractWorkingFrame(
        pixelBuffer: CVPixelBuffer,
        orientation: CGImagePropertyOrientation,
        frameWidth: Int,
        frameHeight: Int
    ) -> WorkingFrame? {
        guard frameWidth > 0, frameHeight > 0 else { return nil }
        let maxDim = Double(Self.implementWorkingMaxDim)
        var workingWidth = Self.implementWorkingMaxDim
        var workingHeight = Int((maxDim * Double(frameHeight) / Double(frameWidth)).rounded())
        if workingHeight > Self.implementWorkingMaxDim {
            workingHeight = Self.implementWorkingMaxDim
            workingWidth = Int((maxDim * Double(frameWidth) / Double(frameHeight)).rounded())
        }
        workingWidth = max(1, workingWidth)
        workingHeight = max(1, workingHeight)

        let oriented = CIImage(cvPixelBuffer: pixelBuffer).oriented(orientation)
        guard oriented.extent.width > 0, oriented.extent.height > 0 else { return nil }
        let scaleX = CGFloat(workingWidth) / oriented.extent.width
        let scaleY = CGFloat(workingHeight) / oriented.extent.height
        let scaled = oriented.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY))

        let bytesPerRow = workingWidth * 4
        var rgba = [UInt8](repeating: 0, count: bytesPerRow * workingHeight)
        let bounds = CGRect(x: 0, y: 0, width: workingWidth, height: workingHeight)
        let rendered: Bool = rgba.withUnsafeMutableBytes { ptr -> Bool in
            guard let base = ptr.baseAddress else { return false }
            implementCIContext.render(
                scaled,
                toBitmap: base,
                rowBytes: bytesPerRow,
                bounds: bounds,
                format: .RGBA8,
                colorSpace: CGColorSpaceCreateDeviceRGB()
            )
            return true
        }
        guard rendered else { return nil }

        var luma = [UInt8](repeating: 0, count: workingWidth * workingHeight)
        for pixelIndex in 0..<(workingWidth * workingHeight) {
            let byteIndex = pixelIndex * 4
            let r = Double(rgba[byteIndex])
            let g = Double(rgba[byteIndex + 1])
            let b = Double(rgba[byteIndex + 2])
            luma[pixelIndex] = UInt8(min(255.0, max(0.0, 0.299 * r + 0.587 * g + 0.114 * b)))
        }
        return WorkingFrame(rgba: rgba, luma: luma, width: workingWidth, height: workingHeight)
    }

    // Same shape/omit-when-nil convention as ArCameraPreviewPlugin's own implementResultDict --
    // color is carried through even though no current AV dialog reads it yet (same as that
    // ARKit counterpart, which computes and emits it for implement-appearance-memory.ts's
    // corroboration feature despite ar-bar-tracker-dialog.tsx not calling into it either) so a
    // future caller doesn't need a native change just to start using it.
    private func implementResultDict(_ result: AvImplementTracker.TrackResult) -> [String: Any] {
        var dict: [String: Any] = [
            "x": result.x,
            "y": result.y,
            "confidence": result.confidence,
        ]
        if let color = result.color {
            dict["color"] = ["r": color.r, "g": color.g, "b": color.b]
        }
        // Only ever present as true: a held (dead-reckoned) position is repeated from the last
        // real lock while the implement is stationary or the frame is frozen, and the JS side
        // must be able to discount it rather than count it as a fresh detection. Omitted on a
        // real detection so every existing consumer sees exactly the shape it always did.
        if result.held { dict["held"] = true }
        return dict
    }

    // How often the secondary class is sampled. Every fourth frame at 60fps is fifteen readings a
    // second, which is far more than a median over a set needs and a quarter of the cost.
    private static let coreMlSecondaryEveryNthFrame = 4

    private func coreMlResultDict(_ boundingBox: CGRect, confidence: Float, held: Bool) -> [String: Any] {
        // Vision's box is (x, y, width, height) with the same normalized,
        // bottom-left-origin convention as every joint this file already
        // hands back -- reporting the box's center point keeps the shape
        // consistent with implementResultDict's x/y (a point, not a rect)
        // for whatever future JS-side code starts consuming this.
        var dict: [String: Any] = [
            "x": Double(boundingBox.midX),
            "y": Double(boundingBox.midY),
            "width": Double(boundingBox.width),
            "height": Double(boundingBox.height),
            "confidence": Double(confidence),
        ]
        // Same convention as implementResultDict: present only when true.
        if held { dict["held"] = true }
        return dict
    }
}

// A frame-processed counter analyzeRecording's stall-check timer reads from a DIFFERENT queue
// than the one actually running runPoseAnalysis's frame loop -- a plain Int/Date pair read/
// written from two queues at once is a data race; this is the minimal NSLock-guarded wrapper
// that isn't. One instance per analyzeRecording call (not shared across calls the way
// AvCoreMlImplementDetector's single instance is), created fresh in analyzeRecording and passed
// down into runPoseAnalysis. lastChangedAt starts at construction time (effectively "when this
// analysis call began") rather than nil, so a stall check running before the very first
// increment() still gets a real answer to "how long has it been since anything happened."
// ONE LIVE TAKE IN PROGRESS.
//
// Created by startRecording, fed by captureOutput(_:didOutput:from:), closed by stopRecording,
// consumed and discarded by analyzeRecording. Every one of those touches it on
// liveAnalysisQueue and nowhere else, which is what lets it -- and the AvFrameRunState it owns
// -- be plain mutable state with no locking.
/// Encodes the coach's 720p copy from the live capture buffers as they arrive, so the upload
/// file exists the moment recording stops. `targetFrameRate` frames a second, H.264, scaled by
/// the encoder from whatever size the data output delivers. Everything here runs on
/// liveAnalysisQueue; `finish` calls back on an AVFoundation queue.
///
/// THE CADENCE IS TIME, NOT A COUNT OF CALLBACKS, AND THE DIFFERENCE WAS 6FPS AGAINST 30.
///
/// This used to keep one delivered frame in `stride`, with `stride = round(captureRate / 30)`
/// -- 4 at 120fps. The arithmetic is only right if the delegate receives all 120, and it does
/// not: `AVCaptureVideoDataOutput` discards a frame that arrives while this queue is busy with
/// Vision, which is what `liveDropRate` near 3.0 has been recording all along (90 of every 120
/// dropped as late, so `didOutput` fires about 30 times a second). Dividing that by 4 again
/// applied the stride twice and wrote the coach a 7.5fps file; measured off a screen recording
/// of the real player on 2026-10-07, the saved clip ran at 6.0fps -- 75% of the frames in it
/// identical to the one before. The 120fps `.mov` from `movieFileOutput` was never affected:
/// this is the upload copy alone.
///
/// Sampling on the presentation timestamp is right at any delivery rate, which a fixed divisor
/// can never be, and is the same fix the live ANALYSIS cadence took in build 594 (see
/// `AvLiveAnalysisRun.lastProcessedPresentationSeconds`) -- including its 0.75 slack, so a frame
/// arriving a shade early is kept rather than deferred into the next interval.
///
/// Nothing here gates, corrects or withholds anything (Rule #1): a frame not kept is counted and
/// reported, and the copy failing entirely still falls back to `compressForUpload`.
///
/// Best effort throughout: a frame the input is not ready for is skipped (counted), and any
/// failure finishes with nil so the JS side falls back to compressForUpload. A slower upload
/// is always better than no video.
private final class AvUploadCopyWriter {
    private let url: URL
    private let targetInterval: Double
    private let log: (String) -> Void
    private var writer: AVAssetWriter?
    private var input: AVAssetWriterInput?
    private var delivered = 0
    private var appended = 0
    private var skippedForCadence = 0
    private var skippedNotReady = 0
    private var lastKeptSeconds: Double?
    private var firstKeptSeconds: Double?
    private var lastAppendedSeconds: Double?
    private var largestGapSeconds: Double = 0
    private var failed = false
    private let startedAt = Date()

    init(url: URL, targetFrameRate: Double, log: @escaping (String) -> Void) {
        self.url = url
        self.targetInterval = 1.0 / max(1.0, targetFrameRate)
        self.log = log
    }

    /// What the copy actually managed, for `trackingDiagnostics.videoAsset`. Measured, never
    /// acted on.
    var telemetry: [String: Any] {
        let span = (lastAppendedSeconds ?? 0) - (firstKeptSeconds ?? 0)
        return [
            "framesDelivered": delivered,
            "framesAppended": appended,
            "skippedForCadence": skippedForCadence,
            "skippedNotReady": skippedNotReady,
            "targetFrameRate": (1.0 / targetInterval * 10).rounded() / 10,
            "measuredFrameRate": span > 0 ? (Double(max(0, appended - 1)) / span * 10).rounded() / 10 : 0,
            "largestGapSeconds": (largestGapSeconds * 1000).rounded() / 1000,
            "spanSeconds": (span * 1000).rounded() / 1000,
        ]
    }

    func append(_ sampleBuffer: CMSampleBuffer) {
        delivered += 1
        guard !failed else { return }
        let seconds = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sampleBuffer))
        // The cadence the ANALYSIS path uses, for the reason given above the class. 0.75 of the
        // interval rather than the whole of it: a 30fps target fed by a 29.9fps delivery would
        // otherwise miss every other frame to rounding.
        if let last = lastKeptSeconds, seconds.isFinite, seconds - last < targetInterval * 0.75 {
            skippedForCadence += 1
            return
        }
        if seconds.isFinite { lastKeptSeconds = seconds }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        if writer == nil {
            // Sized from the first frame: the data output's connection has already rotated the
            // buffer, so a portrait take arrives 1080x1920 and the copy is 720x1280.
            let srcW = CVPixelBufferGetWidth(pixelBuffer), srcH = CVPixelBufferGetHeight(pixelBuffer)
            let longest = max(srcW, srcH)
            let scale = longest > 1280 ? 1280.0 / Double(longest) : 1.0
            let w = Int((Double(srcW) * scale / 2).rounded()) * 2
            let h = Int((Double(srcH) * scale / 2).rounded()) * 2
            do {
                let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
                writer.shouldOptimizeForNetworkUse = true
                let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
                    AVVideoCodecKey: AVVideoCodecType.h264,
                    AVVideoWidthKey: w,
                    AVVideoHeightKey: h,
                    AVVideoScalingModeKey: AVVideoScalingModeResizeAspect,
                    AVVideoCompressionPropertiesKey: [
                        AVVideoAverageBitRateKey: 4_000_000,
                        AVVideoExpectedSourceFrameRateKey: 30,
                        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                    ],
                ])
                input.expectsMediaDataInRealTime = true
                guard writer.canAdd(input) else {
                    failed = true
                    log("upload copy: cannot add video input, falling back to the export")
                    return
                }
                writer.add(input)
                guard writer.startWriting() else {
                    failed = true
                    log("upload copy: startWriting failed (\(writer.error?.localizedDescription ?? "?")), falling back")
                    return
                }
                writer.startSession(atSourceTime: pts)
                self.writer = writer
                self.input = input
                log("upload copy: writing \(w)x\(h) targeting \(Int((1.0 / targetInterval).rounded()))fps")
            } catch {
                failed = true
                log("upload copy: \(error.localizedDescription), falling back to the export")
                return
            }
        }
        guard let input = input, input.isReadyForMoreMediaData else {
            skippedNotReady += 1
            return
        }
        if input.append(sampleBuffer) {
            appended += 1
            let seconds = CMTimeGetSeconds(pts)
            if seconds.isFinite {
                if firstKeptSeconds == nil { firstKeptSeconds = seconds }
                if let previous = lastAppendedSeconds {
                    largestGapSeconds = max(largestGapSeconds, seconds - previous)
                }
                lastAppendedSeconds = seconds
            }
        } else {
            failed = true
            log("upload copy: append failed (\(writer?.error?.localizedDescription ?? "?")), falling back")
        }
    }

    /// Finalises the file. Calls back with nil when there is nothing usable, after removing
    /// whatever was written.
    func finish(_ completion: @escaping ((url: URL, bytes: Int)?) -> Void) {
        let url = self.url
        let appended = self.appended
        let skipped = self.skippedNotReady
        let cadence = self.skippedForCadence
        let delivered = self.delivered
        let measured = (telemetry["measuredFrameRate"] as? Double) ?? 0
        let seconds = Date().timeIntervalSince(startedAt)
        let discard: () -> Void = {
            try? FileManager.default.removeItem(at: url)
            completion(nil)
        }
        guard !failed, let writer = writer, let input = input, appended > 0 else {
            log("upload copy: nothing usable (appended=\(appended) failed=\(failed)), the export runs instead")
            if writer?.status == .writing { writer?.cancelWriting() }
            discard()
            return
        }
        input.markAsFinished()
        writer.finishWriting {
            guard writer.status == .completed,
                  let bytes = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size]) as? Int
            else {
                self.log("upload copy: finishWriting \(writer.status.rawValue) \(writer.error?.localizedDescription ?? ""), the export runs instead")
                discard()
                return
            }
            self.log(
                "upload copy: \(appended) frames, \(skipped) not ready, \(cadence) off-cadence "
                    + "of \(delivered) delivered, \(String(format: "%.1f", measured))fps measured, "
                    + "\(bytes / 1_000_000)MB, \(String(format: "%.1f", seconds))s of capture"
            )
            completion((url, bytes))
        }
    }
}

private final class AvLiveAnalysisRun {
    let ctx: AvFrameContext
    let state = AvFrameRunState()
    let startedAt = Date()
    var droppedFrames = 0
    // THE LIVE PATH SAMPLES BY TIME, NOT BY DELIVERED-FRAME COUNT. Vision takes ~45ms a frame on
    // this phone, so at 120fps the delegate is busy for five frames out of six and the capture
    // discards them as late. Counting "every Nth delivered frame" on top of that produced a
    // trace with a cadence nobody chose. Instead a frame is processed when at least one target
    // interval (stride / capture rate) has passed since the last one was, and anything sooner is
    // skipped before it costs a scaled copy. Three takes on 2026-10-02 fell back to the file
    // path at coverage 0.47-0.49, and the athlete waited 18-22 extra seconds on each.
    var lastProcessedPresentationSeconds: Double?
    var skippedForCadence = 0
    // False from the moment stopRecording is called. The delegate checks it so frames that
    // arrive after the take has ended (the session keeps running for the next set) cannot
    // append themselves to a finished trace.
    var active = true
    var elapsedSeconds: Double = 0

    init(ctx: AvFrameContext) { self.ctx = ctx }
}

// EVERYTHING ABOUT A TAKE THAT DOES NOT CHANGE FRAME TO FRAME.
//
// Built once per take and handed to processFrame. The Vision requests live here because they
// are safe to reuse across perform() calls (only .results gets overwritten each time) and
// rebuilding them per frame would be pure cost.
//
// The live path and the file path construct this the same way ON PURPOSE, with one deliberate
// difference: `orientation`. The file path derives it from the track's preferredTransform
// (AVAssetReader hands back buffers in their raw stored orientation and does not apply it for
// you); the live path derives it from the capture connection, because a live buffer has no
// track and no transform. Everything else -- above all the sampling stride and the decode
// size -- has to match, or the two paths are two different measurements and a calibration run
// describes whichever one happened to produce the take.
private final class AvFrameContext {
    let orientation: CGImagePropertyOrientation
    let sampleEveryNthFrame: Int
    let detectBox: Bool
    let coreMlTargetLabel: String?
    let coreMlDetectionEnabled: Bool
    // The other half of a loaded barbell. Whichever class the caller asked for, the pipeline
    // also wants the one it did not: the plate carries real-world scale and the bar survives
    // a setup with no plates the detector recognises.
    let coreMlSecondaryLabel: String?
    let coreMlSecondaryEnabled: Bool

    let poseRequest = VNDetectHumanBodyPoseRequest()
    // Grip-point corroboration signal -- see av-bar-tracker-dialog.tsx's own fuseSide comment on
    // why this only ever nudges an existing confidence value, never replaces the wrist seed.
    // maximumHandCount=2 matches hand-tracking.ts's own numHands:2 on the MediaPipe side.
    // RULE #3 (CLAUDE.md): A SENSOR IS THINNED, NEVER SWITCHED OFF. These used to be Bools
    // (2026-09-28, builds 554-558) and both were set false for the bar and jump trackers to save
    // seconds. They are strides now, in raw frames: 1 is every processed frame, 120 is once a
    // second at 120fps. A stride keeps the capability and its reading in the diagnostics; a
    // switch removed both.
    let handPoseStride: Int
    let handPoseRequest: VNDetectHumanHandPoseRequest = {
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 2
        return request
    }()
    // Phase B: real depth, iOS 17+ only (deployment target is 15.0). Typed as the pre-17
    // VNRequest base class, not VNDetectHumanBodyPose3DRequest itself -- verify_build caught
    // that a stored variable's static TYPE ANNOTATION is checked against the deployment target
    // independent of the runtime #available guard around the constructor. nil here reads
    // downstream as "not available", the same omit-rather-than-fail convention every other
    // optional signal in this file uses.
    let body3DRequest: VNRequest?
    // The horizontal field of view of the format the frames were filmed on, or nil when unknown.
    // When set, the 3D request is handed camera intrinsics built from it (see processFrame).
    var fieldOfViewDeg: Double?
    // NOW A MEASURED VALUE, AND IT WAS COSTING MORE THAN IT RETURNED.
    //
    // This said "placeholder, not a measured value ... once real on-device timing exists". That
    // timing now exists, because the stage timers finally reach the report: on Scott's bench,
    // 2026-09-23, the 3D pose pass was 12.0 of the 31.1 seconds of analysis -- 225 calls at
    // 54ms each -- on a 22.4-second clip. Forty percent of the wait, for a depth signal that a
    // bar lift filmed from the side does not use: depth is the axis that is NOT measurable from
    // there (see docs/camera-tracking-notes.md).
    //
    // THINNED, NOT DELETED. Every third frame becomes every ninth: about 4 seconds instead of
    // 12, and the signal survives for the modes that do read it. Deleting the request would
    // save another 4 and take a capability with it, which is the trade rule #1 exists to refuse.
    // One number to move back if a mode turns out to need the density.
    let body3DDetectionStride: Int
    // THE TWO EXPENSIVE SENSORS MUST NOT LAND ON THE SAME FRAME, AND THEY ALWAYS DID.
    //
    // Both gates were `strideIndex % stride == 0`, and every stride pair the app actually ships
    // has one stride dividing the other: the bar tracker runs body3DStride 120 with
    // handPoseStride 12, the jump tracker 120 with 24. So EVERY 3D-pose frame was also a
    // hand-pose frame, and frame 0 -- the one that sets the live path's cadence baseline -- ran
    // body pose, hand pose and the 3D pose together.
    //
    // The cost is in the 2026-10-04 diagnostics: the 3D pose was 3.6s over 28 frames, about
    // 129ms each, on top of a ~40ms body pose. A frame carrying both is a ~200ms stall on a
    // SERIAL queue whose target interval is 33ms, and AVCaptureVideoDataOutput discards
    // everything that arrives while it stalls. That is what the Back Squat's
    // maxInterFrameGap of 0.48s is, and a 0.48s hole is most of a rep -- it is why that take
    // failed the gap gate and paid for a second full read of the clip.
    //
    // Offsetting the phase removes the collision and NOTHING ELSE: both sensors run at exactly
    // the rate they ran at before, on exactly as many frames, which is what Rule #3 requires
    // (thin, never switch off; speed up, never cut). See body3DPhaseOffset below for WHICH
    // offset, and for the build-618 bug that came of choosing one the frame index never reaches.
    /// AN OFFSET THAT THE FRAME INDEX NEVER REACHES IS A SWITCHED-OFF SENSOR.
    ///
    /// This was `1 % body3DDetectionStride`, and build 618 shipped with it. On the LIVE path
    /// `strideIndex = thisFrameIndex * ctx.sampleEveryNthFrame` (line ~2359), so with the
    /// sample stride of 4 that every take uses it runs 0, 4, 8, 12 ... and `4k % 120 == 1` has
    /// NO SOLUTION. The 3D pose could not fire on a single live frame.
    ///
    /// It is not a theory. Every capture before 618 carried 20 to 36 3D frames; both 618 takes
    /// carried ZERO, and with them went the body_3d ruler, the depth ruler and the whole 3D
    /// ankle ruler the same build was shipped to test (`ankle3D: "no_3d_frames"`). The RDL's
    /// scale blend fell from five candidates to two.
    ///
    /// That is a sensor switched off by accident, which is the thing Rule #3 exists to prevent,
    /// and it was introduced by the change that was meant to stop the 3D pose COLLIDING with
    /// the hand pose. Both goals are real; the offset has to satisfy both.
    ///
    /// So the offset is chosen from the indices the frame counter actually produces: step
    /// through the multiples of the sample stride and take the first that is not also a hand-pose
    /// frame. With sample stride 4, hand pose 12 and 3D 120 that is 4 -- reachable on the live
    /// path (k = 1, 31, 61 ...) and on the file path (where strideIndex counts every frame), and
    /// 4 % 12 != 0 so the two sensors still never share a frame.
    ///
    /// Falls back to 0 when no such multiple exists (a sample stride that is itself a multiple of
    /// the hand-pose stride). 0 is always reachable, so the sensor RUNS and merely shares a frame
    /// -- the right way round: a collision costs milliseconds, an unreachable offset costs the
    /// sensor.
    var body3DPhaseOffset: Int {
        let step = max(1, sampleEveryNthFrame)
        guard handPoseStride > 1 else { return 0 }
        var candidate = step
        while candidate < body3DDetectionStride {
            if candidate % handPoseStride != 0 { return candidate }
            candidate += step
        }
        return 0
    }
    // Box jump's own object-detection signal. Every frame would be needless extra Vision work
    // for a signal that is checking a STATIONARY object, so a sparse sample across the whole
    // clip is exactly as informative as every frame, for a fraction of the cost.
    let rectanglesRequest: VNDetectRectanglesRequest = {
        let request = VNDetectRectanglesRequest()
        request.minimumConfidence = 0.5
        request.minimumSize = 0.15
        request.maximumObservations = 8
        return request
    }()
    let boxDetectionStride = 5

    init(
        orientation: CGImagePropertyOrientation,
        sampleEveryNthFrame: Int,
        detectBox: Bool,
        coreMlTargetLabel: String?,
        coreMlImplementAvailable: Bool,
        coreMlSecondaryLabel: String?,
        coreMlSecondaryAvailable: Bool,
        body3DStride: Int = 9,
        handPoseStride: Int = 1
    ) {
        // Same stride on the live path and the file path, so the two feeders stay one
        // measurement. The 3D request always exists on iOS 17; only how often it runs varies.
        self.handPoseStride = max(1, handPoseStride)
        self.body3DDetectionStride = max(1, body3DStride)
        self.body3DRequest = {
            guard #available(iOS 17.0, *) else { return nil }
            return VNDetectHumanBodyPose3DRequest()
        }()
        self.orientation = orientation
        self.sampleEveryNthFrame = max(1, sampleEveryNthFrame)
        self.detectBox = detectBox
        self.coreMlTargetLabel = coreMlTargetLabel
        self.coreMlDetectionEnabled = coreMlTargetLabel != nil && coreMlImplementAvailable
        self.coreMlSecondaryLabel = coreMlSecondaryLabel
        self.coreMlSecondaryEnabled = coreMlSecondaryLabel != nil && coreMlSecondaryAvailable
    }
}

// THE COUNTERS THAT LIVE ACROSS FRAMES.
//
// These were twenty locals of one 390-line loop, which is exactly why the same work could not
// be run from anywhere else. Not thread-safe and does not need to be: one take is fed by one
// serial queue -- the analysis queue for a clip on disk, the video-data-output queue for a
// live take -- and never by both.
private final class AvFrameRunState {
    var frameIndex = 0
    var processedCount = 0
    var trackedCount = 0
    // Vision genuinely erroring on a frame (perform() throwing) is a different, worse signal
    // than Vision running cleanly and just not finding a body -- the latter is normal (a rep's
    // bottom position, the athlete stepping out of frame), the former means something is wrong
    // with the frame/buffer itself.
    var visionFailureCount = 0
    // Largest gap between two consecutively-PROCESSED frames' presentation timestamps -- a
    // stall signal that reader status alone reads as "completed".
    var previousProcessedTimestamp: Double?
    var maxInterFrameGapSeconds: Double?
    // AND THE SAME GAP OVER FRAMES THAT ACTUALLY PRODUCED A BODY, which is the one that matters
    // and the one the live gate was missing. A frame can be processed and still yield no pose --
    // Vision ran cleanly and found nobody -- so the processed-frame gap above measures whether
    // the SAMPLER kept up and says nothing about whether the TRACE has a hole in it. Measured
    // 2026-11-09 across the stored corpus: the 11-06 single-arm row ran LIVE with a 2.302s hole
    // in its final trace and the 11-06 bench with a 0.759s one, both under a gate asking about a
    // quarter of a second, because the sampler never missed a beat through either. Replaying a
    // clean take with one hole punched into it, a 0.76s hole moves the set mean up to 12.9% and a
    // 2.3s hole DELETES REPS (a five-rep squat reads three), where nineteen scattered two-sample
    // dropouts -- the live path's whole measured profile otherwise -- move it 1-6% and never
    // change the count. A lost rep is the damage; scattered jitter is not.
    var previousTracedTimestamp: Double?
    var maxTracedGapSeconds: Double?
    // WHICH PERSON IS THE ATHLETE, WHEN VISION FINDS MORE THAN ONE (2026-11-30). See
    // AvBodyTrackingPlugin.athlete(among:state:). The followed body's centre last frame, how many
    // frames in a row another body has sat nearer the middle of the picture, and the counts the
    // export carries so a take filmed beside a second person says so.
    var athleteCentre: (x: Double, y: Double)?
    var framesAnotherBodyMoreCentral = 0
    var framesObjectNamesAnotherBody = 0
    var framesObjectConfirmedFollowed = 0
    var framesObjectNamedTheAthlete = 0
    var objectSeenThisTake = false
    var framesWithSeveralBodies = 0
    var mostBodiesInOneFrame = 0
    var athleteHandoversByObject = 0
    var athleteHandoversByCentre = 0
    var body3DOfAnotherPerson = 0
    var handsOfAnotherPerson = 0
    var athleteChoiceLog: [[Double]] = []
    // AND THE SAME GAP PER WRIST, because a body can be in every frame while the hand doing the
    // work is not. 2026-11-10, set 3 of the single-arm row: the body's traced gap was 0.19s, so
    // the take stayed live, while the working wrist was unseen for 1.36s and a whole pull was lost
    // inside that hole (4 of 8 found). A wrist counts as seen on a frame where Vision returned it
    // above the same 0.1 confidence every joint here is read at. `eitherWrist` is the gap with
    // NEITHER wrist seen, which is the hole a bilateral bar cannot carry across; the per-side gaps
    // and travel are what a unilateral lift's working hand is read from. See wristGapTelemetry.
    var previousLeftWristTimestamp: Double?
    var previousRightWristTimestamp: Double?
    var previousEitherWristTimestamp: Double?
    var maxLeftWristGapSeconds: Double?
    var maxRightWristGapSeconds: Double?
    var maxEitherWristGapSeconds: Double?
    var leftWristMinY: Double?
    var leftWristMaxY: Double?
    var rightWristMinY: Double?
    var rightWristMaxY: Double?
    // Isolating hand-pose's OWN incremental per-frame cost, since that is what decides whether
    // it is safe to keep running on every sampled frame.
    var handPoseElapsedSeconds: Double = 0
    var body3DElapsedSeconds: Double = 0
    var body3DFrameCount = 0
    var boxTopCandidates: [Double] = []
    // ZERO-BASING THE CLOCK, WHICH ONLY THE LIVE PATH NEEDS.
    //
    // An AVAssetReader hands back presentation timestamps already relative to the start of the
    // clip. A live capture buffer's timestamp is on the session clock, which started whenever
    // the camera opened -- often minutes before the athlete pressed record. The JS side reads
    // `timestamp` as "seconds since the start of the take" and computes velocity from the
    // differences, so an offset would leave every rep's TIMING fine and every ABSOLUTE position
    // in the trace wrong. Set from the first processed frame, so on the file path it is ~0 and
    // this subtraction is a no-op.
    var timestampOrigin: Double?
}


private final class AvAnalysisProgress {
    private let lock = NSLock()
    private var count = 0
    private var lastChangedAt = Date()

    func increment() {
        lock.lock()
        count += 1
        lastChangedAt = Date()
        lock.unlock()
    }

    func snapshot() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return count
    }

    /// Restarts the idle clock without counting a frame: time the app spent off screen is not
    /// time the analysis stood still.
    func touch() {
        lock.lock()
        lastChangedAt = Date()
        lock.unlock()
    }

    func secondsSinceLastProgress() -> TimeInterval {
        lock.lock()
        defer { lock.unlock() }
        return Date().timeIntervalSince(lastChangedAt)
    }
}

// Real, trained, on-device object detection for med-ball throws only (see the
// trackingMode gate in analyzeRecording/runPoseAnalysis below) -- built to
// directly address AvImplementTracker's own documented weak spot: motion-diff
// tracking loses lock the instant the implement stops moving (the exact
// bottom of a throw's countermovement) or gets briefly occluded. Runs Apple's
// own VNCoreMLRequest once per clip to find the implement, then hands off to
// VNTrackObjectRequest (Apple's Neural Engine object tracker) for every frame
// after that -- cheap, and immune to the zero-velocity/occlusion cases
// motion-diff can't handle, because it's tracking the implement's actual
// visual appearance, not just which pixels changed.
//
// See scripts/med-ball-detector/ for the training pipeline that produces
// MedBallDetector.mlmodelc, currently trained on 8 classes (med_ball, plate,
// baseball, golf_ball, tennis_ball, kettlebell, dumbbell, barbell -- see
// that pipeline's own CLASS_NAMES, the source of truth for valid
// targetLabel/supportedTrackingModes values). Deliberately, completely
// inert (isAvailable == false, track() always returns nil) until that file
// is actually bundled into the app -- nothing here ever blocks, delays, or
// fails a recording or its analysis; every call site treats a nil result
// exactly like AvImplementTracker returning nil (no signal this frame, not
// an error), and every tracking mode this feeds keeps working via
// AvImplementTracker/wrist fusion alone in the meantime. This is pure
// addition, never a replacement -- not for med-ball throws, and not (now
// that AvBarTrackerDialog also enables this for a lifted implement it
// recognizes) for a barbell/dumbbell/kettlebell's own motion-diff tracker
// either. One detector instance, one loaded model, reused across whatever
// class each call asks it to look for -- track()'s targetLabel argument
// picks the class per call rather than this class hardcoding one.
// THE REFEREE THAT DOES NOT WORK FOR EITHER TEAM.
//
// A PORT. shared/tracker-arbiter.ts is the source of truth and carries the full reasoning --
// why the threshold is expressed in the athlete's own grip widths rather than pixels or frame
// fractions, why an unanswerable frame has to pass rather than fail, and the specific mechanism
// (a re-classification handing the lock to a plate on the rack, whose smaller apparent size
// inflates the scale, which inflates every distance, which turns eleven bench reps into
// eighteen) this exists to stop. Read that file before changing anything here.
//
// It lives in both places because it has to run in two: the rule must be TESTED, and there is no
// Swift test target in this repo, but it must also ACT in real time mid-clip, and correcting a
// take after the fact is not correcting it. Same arrangement implement-tracking.ts already has
// with AvImplementTracker's constants. shared/tracker-arbiter.test.ts reads this file and
// fails if the constants drift apart, so the duplication is enforced rather than trusted.
private enum AvTrackerArbiter {
    // Keep in sync with MAX_LOCK_DISTANCE_IN_YARDSTICKS in shared/tracker-arbiter.ts.
    static let maxLockDistanceInYardsticks = 2.5
    // Keep in sync with FALLBACK_LOCK_DISTANCE_FRAME_FRACTION in shared/tracker-arbiter.ts.
    static let fallbackLockDistanceFrameFraction = 0.45
    // Keep in sync with MIN_YARDSTICK_PX in shared/tracker-arbiter.ts.
    static let minYardstickPx = 24.0
    // Keep in sync with MAX_YARDSTICK_DEVIATION_RATIO in shared/tracker-arbiter.ts.
    static let maxYardstickDeviationRatio = 2.0
    // Keep in sync with MIN_YARDSTICK_SAMPLES_FOR_STABILITY in shared/tracker-arbiter.ts.
    static let minYardstickSamplesForStability = 5

    // THIS LIFT'S OWN THREE NUMBERS, handed down from the capture that is starting.
    //
    // Scott, 2026-10-06, after being told these three were per-lift in TypeScript and still one
    // shared value on the phone: "Plumb the arbiter, and the overwatch is fine, it can learn to
    // understand the difference, what mattered was calibrating numbers not leaking to other
    // numbers."
    //
    // Which is the distinction this struct exists to hold. Overwatch's JOB is unchanged and is
    // allowed to generalise across lifts -- it is one referee that understands many movements,
    // and nothing here splits it into 270 referees. What is per-lift is the NUMBERS it compares
    // against, so a threshold fitted on a med ball throw cannot move what a bench press is
    // judged by. See shared/camera-tunables-by-lift.ts, which is where the values come from, and
    // CLAUDE.md's note on the difference.
    //
    // The static lets above remain the DEFAULTS and the thing shared/tracker-arbiter.test.ts pins
    // against the TypeScript constants, so the two cannot drift on the value they share. `active`
    // starts at those defaults and is RESET on every capture start (see reset(from:)) -- a
    // mutable static that kept a previous take's numbers would be a leak of exactly the kind this
    // change exists to stop, and it would be invisible.
    struct Tunables {
        var maxLockDistanceInYardsticks = AvTrackerArbiter.maxLockDistanceInYardsticks
        var maxPlateSizeInYardsticks = AvTrackerArbiter.maxPlateSizeInYardsticks
        var maxYardstickDeviationRatio = AvTrackerArbiter.maxYardstickDeviationRatio
    }

    static var active = Tunables()

    /// Called once at the start of every capture, live or from a file. An absent or unreadable
    /// value falls back to that constant's default rather than to whatever the last take used,
    /// so a web layer that sends nothing behaves exactly as it did before this existed.
    static func reset(from options: [String: Any]?) {
        var next = Tunables()
        if let options {
            if let v = options["maxLockDistanceInYardsticks"] as? Double, v > 0 { next.maxLockDistanceInYardsticks = v }
            if let v = options["maxPlateSizeInYardsticks"] as? Double, v > 0 { next.maxPlateSizeInYardsticks = v }
            if let v = options["maxYardstickDeviationRatio"] as? Double, v > 0 { next.maxYardstickDeviationRatio = v }
        }
        active = next
    }

    // MOTION CORRELATION (overwatch). Over a short window of tracked frames, the hands and the
    // locked region have to move together: an implement in the athlete's hands cannot travel a
    // grip width while the hands stay put, and the hands cannot travel a grip width while the
    // thing they are holding stays put. Either is a lock on something that is not in the hands
    // -- a rack plate, a wall clock -- that the distance gate lets through because it happens to
    // sit near the athlete. Thresholds in grip widths, never pixels or frame fractions, for the
    // same reason as maxLockDistanceInYardsticks: one number that is correct at every framing.
    // Untuned starting values; every threshold here is an admitted guess until real footage.
    static let motionWindowFrames = 6
    static let motionMovedInYardsticks = 1.0
    static let motionStillInYardsticks = 0.25

    // CANDIDATE SIZE (overwatch, applied before the most-confident pick). A detection smaller
    // than this fraction of the grip width is not an implement the athlete could be holding --
    // a plate is about a grip wide, a med ball half of one, a kettlebell a third -- it is a
    // speck the model labelled. A box that runs off the frame edge has a wrong size, which for
    // the class that sets real-world scale is a wrong number in every metric downstream.
    static let minCandidateSizeInYardsticks = 0.15
    /// A plate is a 45cm disc and a grip is wider than that on every barbell lift, so a "plate"
    /// wider than the grip and a quarter is not one. Scott's 2026-09-28 squat locked on
    /// something 1.9 grips wide, measured it as a plate, and the scale it implied was thrown out
    /// downstream -- after the lock had already been spent on it. Filtered before the pick, like
    /// the size floor above, so the real plate can win.
    // 2.0 since 2026-09-29: a plate close to the lens reads far larger than a foreshortened
    // grip, and 1.25 rejected every real plate on a bench filmed from the foot. See the TS
    // constant's comment; the pin test holds them equal.
    static let maxPlateSizeInYardsticks = 2.0
    static let candidateEdgeTolerance = 0.005

    /// A RACK DOES NOT MOVE AND A BARBELL DOES -- the port of shared/tracker-arbiter.ts's
    /// staticDecoyVerdict. See that function's comment for the full reasoning and for the
    /// 2026-10-04 Back Squat it was fitted from (32 of 840 frames locked, 135 full-frame
    /// re-searches, 39 of 130 candidates too large for a plate: a detector finding the rack).
    ///
    /// THE PORT IS A PORT. These live twice because overwatch has to act mid-clip and there is no
    /// Swift test target; shared/tracker-arbiter.test.ts reads this file and fails when the
    /// constants diverge. Change one, change both.
    static let minBodyTravelForDecoyYardsticks = 1.0
    static let maxDecoyTravelYardsticks = 0.25
    static let minDecoySamples = 5

    /// Whether a candidate position looks like a fixture rather than the implement.
    ///
    /// Travel is the SPAN of each history, not a sum of per-frame steps: a sum accumulates
    /// landmark jitter into a large number for a box that never went anywhere, which would make a
    /// rack look like it moved. Deprioritises, never rejects (Rule #1): on a take whose only
    /// detection is the rack, the rack is still the only object witness there is. And it never
    /// convicts on a window the body did not move through -- at a pause every candidate is
    /// legitimately static and this says nothing.
    static func isStaticDecoy(
        candidateCenters: [(x: Double, y: Double)],
        bodyAnchors: [(x: Double, y: Double)],
        yardstickPx: Double?
    ) -> Bool {
        let n = min(candidateCenters.count, bodyAnchors.count)
        guard n >= minDecoySamples, let yardstickPx, yardstickPx >= minYardstickPx else { return false }
        func span(_ pts: [(x: Double, y: Double)]) -> Double {
            let xs = pts.prefix(n).map { $0.x }
            let ys = pts.prefix(n).map { $0.y }
            guard let xMin = xs.min(), let xMax = xs.max(), let yMin = ys.min(), let yMax = ys.max() else { return 0 }
            return (((xMax - xMin) * (xMax - xMin)) + ((yMax - yMin) * (yMax - yMin))).squareRoot()
        }
        let bodyTravel = span(bodyAnchors) / yardstickPx
        guard bodyTravel >= minBodyTravelForDecoyYardsticks else { return false }
        return span(candidateCenters) / yardstickPx <= maxDecoyTravelYardsticks
    }

    struct Yardstick {
        var px: Double
        /// "grip" or "shoulders" -- which span supplied it, for telemetry.
        var source: String
    }

    enum Basis: String {
        case yardstick
        case frameFraction = "frame_fraction"
        case noAnchor = "no_anchor"
    }

    struct Verdict {
        var plausible: Bool
        var distanceInYardsticks: Double?
        var basis: Basis
    }

    // THE THIRD LEG: WHO REFEREES THE REFEREE'S RULER.
    //
    // Everything above judges the object tracker against the body tracker, which leaves the
    // hierarchy running one way -- and a one-way hierarchy is two parts and a referee that only
    // blows the whistle on one team. Worse, making the body the ruler means a bad BODY read can
    // now break a good OBJECT lock, a regression introduced by the fix itself.
    //
    // The body fails in its own way and it is not subtle: a wrist landmark jumps to a spectator,
    // to the athlete's own knee, to the far side of the frame. Vision reports it with ordinary
    // confidence, because the landmark is confidently somewhere -- just not on a wrist. One such
    // frame moves the hand anchor metres and every object in view is suddenly "nowhere near the
    // athlete".
    //
    // What catches it is the ruler's own length. The distance between an athlete's wrists is a
    // physical constant for a set -- they are holding a bar -- so its apparent length can only
    // change as fast as they rotate relative to the lens, which is slow. A span that doubles
    // between two sampled frames is a landmark that went somewhere a wrist cannot. The object
    // tracker plays no part in detecting that, which is exactly what makes it trustworthy here.
    //
    // THE RESPONSE IS NOT SYMMETRIC. A suspect OBJECT loses its lock, because a better answer
    // exists: re-detect. A suspect BODY gets an abstention -- no judgement on the object at all,
    // lock untouched -- because there is no better body available, and convicting the object on
    // a measurement just declared untrustworthy would be the worst of both.
    //
    // Full reasoning in shared/tracker-arbiter.ts (arbitrate / bodyReadIsStable).
    enum Outcome: String {
        case agree
        case objectSuspect = "object_suspect"
        case bodySuspect = "body_suspect"
        case cannotJudge = "cannot_judge"
    }

    struct Arbitration {
        var outcome: Outcome
        /// True exactly when the caller should drop the lock. Never true for a body fault.
        var breakLock: Bool
        var distanceInYardsticks: Double?
        var bodyDeviationRatio: Double?
    }

    /// Median rather than mean, for the reason medians are used throughout this pipeline: the
    /// failure being looked for is one wild value, and a mean walks toward it.
    static func bodyReadIsStable(currentPx: Double, recentPx: [Double]) -> (stable: Bool, ratio: Double?) {
        let usable = recentPx.filter { $0 > 0 }
        guard currentPx > 0, usable.count >= minYardstickSamplesForStability else { return (true, nil) }
        let sorted = usable.sorted()
        let typical = sorted[sorted.count / 2]
        guard typical > 0 else { return (true, nil) }
        let ratio = max(currentPx, typical) / min(currentPx, typical)
        return (ratio <= active.maxYardstickDeviationRatio, ratio)
    }

    /// The whole referee in one call. The body is checked FIRST, because every statement the
    /// arbiter can make about the object is measured with the body's ruler, and a ruler that just
    /// changed length cannot convict anybody. Checking the object first would mean a jumped
    /// landmark had already thrown away a good lock by the time the jump was noticed.
    static func arbitrate(
        objectCenter: (x: Double, y: Double),
        anchor: (x: Double, y: Double)?,
        yardstick: Yardstick?,
        recentYardstickPx: [Double],
        frameWidth: Double, frameHeight: Double
    ) -> Arbitration {
        if let yardstick {
            let body = bodyReadIsStable(currentPx: yardstick.px, recentPx: recentYardstickPx)
            if !body.stable {
                return Arbitration(
                    outcome: .bodySuspect, breakLock: false,
                    distanceInYardsticks: nil, bodyDeviationRatio: body.ratio
                )
            }
        }
        let verdict = lockDistanceVerdict(
            objectCenter: objectCenter, anchor: anchor, yardstick: yardstick,
            frameWidth: frameWidth, frameHeight: frameHeight
        )
        if verdict.basis == .noAnchor {
            return Arbitration(
                outcome: .cannotJudge, breakLock: false,
                distanceInYardsticks: nil, bodyDeviationRatio: nil
            )
        }
        return Arbitration(
            outcome: verdict.plausible ? .agree : .objectSuspect,
            breakLock: !verdict.plausible,
            distanceInYardsticks: verdict.distanceInYardsticks,
            bodyDeviationRatio: nil
        )
    }

    /// Do the hands and the lock agree about whether anything moved over the window? Returns
    /// agree on anything it cannot measure. `handMoved`/`lockMoved` are in yardsticks.
    static func motionAgreement(
        handFrom: (x: Double, y: Double), handTo: (x: Double, y: Double),
        lockFrom: (x: Double, y: Double), lockTo: (x: Double, y: Double),
        yardstickPx: Double, frameWidth: Double, frameHeight: Double
    ) -> (agree: Bool, handMoved: Double, lockMoved: Double) {
        guard yardstickPx > 0, frameWidth > 0, frameHeight > 0 else { return (true, 0, 0) }
        let hand = distancePx(handFrom, handTo, frameWidth: frameWidth, frameHeight: frameHeight) / yardstickPx
        let lock = distancePx(lockFrom, lockTo, frameWidth: frameWidth, frameHeight: frameHeight) / yardstickPx
        let handsMovedLockStill = hand > motionMovedInYardsticks && lock < motionStillInYardsticks
        let lockMovedHandsStill = lock > motionMovedInYardsticks && hand < motionStillInYardsticks
        return (!(handsMovedLockStill || lockMovedHandsStill), hand, lock)
    }

    /// Is this candidate box big enough to be an implement, and wholly inside the frame?
    ///
    /// The size half passes when there is no yardstick: with nothing to measure against there is
    /// no honest number to refuse on, and a frame fraction would be the per-setup tuning every
    /// earlier attempt needed and never got. The edge half is skipped for "barbell": a bar is
    /// longer than most framings are wide and legitimately runs off both sides, whereas a plate,
    /// ball, kettlebell or dumbbell that touches the edge has been cut and its size is wrong.
    static func candidateBoxIsUsable(
        _ box: CGRect, label: String, yardstick: Yardstick?, frameWidth: Double, frameHeight: Double
    ) -> Bool {
        guard box.width > 0, box.height > 0 else { return false }
        if label != "barbell" {
            let t = CGFloat(candidateEdgeTolerance)
            if box.minX <= t || box.minY <= t || box.maxX >= 1 - t || box.maxY >= 1 - t { return false }
        }
        guard let yardstick, yardstick.px > 0, frameWidth > 0, frameHeight > 0 else { return true }
        let largestSidePx = max(Double(box.width) * frameWidth, Double(box.height) * frameHeight)
        if largestSidePx < yardstick.px * minCandidateSizeInYardsticks { return false }
        if label == "plate", largestSidePx > yardstick.px * active.maxPlateSizeInYardsticks { return false }
        return true
    }

    /// Distance between two normalized Vision points, in this frame's own pixels.
    ///
    /// Pixels, not normalized units, for the reason the TS file spells out: normalized space is
    /// anisotropic on a non-square frame, so the same real distance scores differently depending
    /// on which way the movement pointed and what the clip's aspect ratio happens to be.
    private static func distancePx(
        _ a: (x: Double, y: Double), _ b: (x: Double, y: Double),
        frameWidth: Double, frameHeight: Double
    ) -> Double {
        hypot((a.x - b.x) * frameWidth, (a.y - b.y) * frameHeight)
    }

    static func bodyYardstick(
        leftWrist: (x: Double, y: Double)?, rightWrist: (x: Double, y: Double)?,
        leftShoulder: (x: Double, y: Double)?, rightShoulder: (x: Double, y: Double)?,
        frameWidth: Double, frameHeight: Double
    ) -> Yardstick? {
        guard frameWidth > 0, frameHeight > 0 else { return nil }
        if let l = leftWrist, let r = rightWrist {
            let px = distancePx(l, r, frameWidth: frameWidth, frameHeight: frameHeight)
            if px >= minYardstickPx { return Yardstick(px: px, source: "grip") }
        }
        if let l = leftShoulder, let r = rightShoulder {
            let px = distancePx(l, r, frameWidth: frameWidth, frameHeight: frameHeight)
            if px >= minYardstickPx { return Yardstick(px: px, source: "shoulders") }
        }
        return nil
    }

    /// Where on the athlete the object is measured FROM -- the hands, never the shoulders, even
    /// when the shoulders are supplying the yardstick. See handAnchor in the TS file.
    static func handAnchor(
        leftWrist: (x: Double, y: Double)?, rightWrist: (x: Double, y: Double)?
    ) -> (x: Double, y: Double)? {
        if let l = leftWrist, let r = rightWrist {
            return (x: (l.x + r.x) / 2, y: (l.y + r.y) / 2)
        }
        return leftWrist ?? rightWrist
    }

    /// THE RULE. Is this object plausibly the one in the athlete's hands?
    ///
    /// Returns plausible on anything it cannot judge. A frame with no athlete in it is ordinary,
    /// and absence of a body reading is not evidence the object is wrong -- dropping a good lock
    /// on every such frame would be the same over-eagerness this is meant to cure, relocated.
    static func lockDistanceVerdict(
        objectCenter: (x: Double, y: Double),
        anchor: (x: Double, y: Double)?,
        yardstick: Yardstick?,
        frameWidth: Double, frameHeight: Double
    ) -> Verdict {
        guard let anchor, frameWidth > 0, frameHeight > 0 else {
            return Verdict(plausible: true, distanceInYardsticks: nil, basis: .noAnchor)
        }
        let gap = distancePx(objectCenter, anchor, frameWidth: frameWidth, frameHeight: frameHeight)
        if let yardstick {
            let inYardsticks = gap / yardstick.px
            return Verdict(
                plausible: inYardsticks <= active.maxLockDistanceInYardsticks,
                distanceInYardsticks: inYardsticks,
                basis: .yardstick
            )
        }
        let diagonal = hypot(frameWidth, frameHeight)
        return Verdict(
            plausible: gap <= diagonal * fallbackLockDistanceFrameFraction,
            distanceInYardsticks: nil,
            basis: .frameFraction
        )
    }
}

// THE RULER'S HISTORY IS KEPT PER RULER (overwatch).
//
// The body yardstick comes from the grip when both wrists are seen and from the shoulders when
// one drops out. Those are two different lengths -- a wide bench grip is well over a shoulder
// span, a close one well under -- so one flat history mixing the two read every source switch
// as the span "changing length faster than an athlete can rotate", and a take whose wrist
// flickered in and out could freeze on body-suspect for good. Each source keeps its own window,
// and switching source switches which window is read: a grip reading is only ever judged against
// grip readings. Switching BACK resumes the old window rather than starting from nothing, so a
// three-frame dropout does not disarm the guard for the next five.
private struct AvYardstickHistory {
    static let window = 8
    private var bySource: [String: [Double]] = [:]
    private(set) var source: String?

    /// Select which ruler this frame's reading belongs to. Re-baselines the READ, not the data.
    mutating func select(_ newSource: String) { source = newSource }

    /// The window for the selected source; empty when no source has been selected.
    var recent: [Double] {
        get { source.flatMap { bySource[$0] } ?? [] }
        set {
            guard let s = source else { return }
            bySource[s] = Array(newValue.suffix(Self.window))
        }
    }

    mutating func reset() {
        bySource = [:]
        source = nil
    }
}

// OVERWATCH AT FRAME LEVEL (part 3 of the camera architecture).
//
// AvTrackerArbiter is the rule; this is the thing that applies it once per frame, before either
// object tracker runs, and hands both of them the same verdict. It owns no sensor: everything
// it says comes from holding the body against itself (is the ruler steady) and the frame against
// the last one (is there anything new here at all). Two questions, both answered before any
// object work, because every statement about the object is measured with the body's ruler and
// a frame that is not new cannot be evidence of anything.
//
// The frozen check is the newer of the two. A decoder that repeats a frame, or a pose request
// that returns cached landmarks, produces a frame identical to the last one. Nothing in either
// tracker could tell: the lock "held" (of course it did, nothing moved), the streak advanced,
// and a calibration median gained a duplicate sample. Identical bytes are no new evidence, so a
// frozen frame is reported as HELD and advances nothing.
private final class AvOverwatch {
    /// Consecutive frames with bit-identical body landmarks before the pose is called frozen.
    /// Two in a row happens on a real still athlete about never (sensor noise moves a landmark
    /// by a fraction of a pixel every frame); three is a request returning the same answer.
    static let frozenLandmarkFrames = 3

    private var yardstickHistory = AvYardstickHistory()
    private var lastFrameSignature: UInt64?
    private var lastLandmarkSignature: [Double]?
    private var identicalLandmarkRun = 0
    private(set) var framesFrozen = 0
    private(set) var framesBodySuspect = 0
    private(set) var framesJudged = 0
    private(set) var framesFrozenByImage = 0
    private(set) var framesFrozenByLandmarks = 0
    private(set) var framesWithYardstick = 0
    private(set) var longestFrozenRun = 0
    private var currentFrozenRun = 0

    /// One frame's verdict, shared by every object tracker that runs on it.
    struct FrameVerdict {
        var body: AvCoreMlImplementDetector.BodyContext
        /// The selected ruler's history, for a tracker that wants to run the full arbitrate().
        var recentYardstickPx: [Double]
    }

    var summary: String {
        "framesJudged=\(framesJudged) framesFrozen=\(framesFrozen) framesBodySuspect=\(framesBodySuspect)"
    }

    /// OVERWATCH'S OWN VERDICT, ON EVERY MODE, FOR THE FIRST TIME.
    ///
    /// judge() has always run on every frame of every capture mode -- it is called before either
    /// object tracker, exactly as the architecture requires. What did NOT happen is any record of
    /// what it found: `summary` went to one debug log line, and the only overwatch numbers in the
    /// export rode inside `objectLock`, which is gated on `coreMlDetectionEnabled`. So on the four
    /// modes with no implement (jump, sprint, mechanics, horizontal_load) overwatch ran and had
    /// its reading discarded on every take -- Rule #5's own words for the worst case, "runs and
    /// has its reading discarded, which is indistinguishable from being off and is worse, because
    /// the diagnostics read as though it was there". And `framesFrozen` -- a tracker sticking on a
    /// frame, the single failure overwatch exists to break -- had never reached an export on ANY
    /// mode, including the ones that do have an object.
    ///
    /// Scott, 2026-10-07: "they will find frames and stick for no rhyme or reason because they
    /// don't know any better ... the ai overwatch, when it can learn, can figure out what's
    /// happening and can guide the cameras to more accurate recordings, make sure every single
    /// camera system ... has this overwatch."
    ///
    /// Nothing can be learned from a number nobody writes down, so this is the prerequisite for
    /// that and not the thing itself. It RECORDS and GATES NOTHING (Rule #1), it appoints no
    /// sensor and removes none (Rule #3) -- judge() is unchanged; this only reports what it
    /// already decided.
    var telemetry: [String: Any] {
        [
            "framesJudged": framesJudged,
            // A tracker stuck on a frame: either the image is bit-identical to the last one, or
            // the body landmarks came back identical frozenLandmarkFrames times running.
            "framesFrozen": framesFrozen,
            "framesFrozenByImage": framesFrozenByImage,
            "framesFrozenByLandmarks": framesFrozenByLandmarks,
            "longestFrozenRun": longestFrozenRun,
            // The body's own span disagreeing with its recent history -- the abstention that
            // skips a frame rather than convicting the object on a ruler that just moved.
            "framesBodySuspect": framesBodySuspect,
            "framesWithYardstick": framesWithYardstick,
            "frozenLandmarkFrames": AvOverwatch.frozenLandmarkFrames,
        ]
    }

    func reset() {
        yardstickHistory.reset()
        lastFrameSignature = nil
        lastLandmarkSignature = nil
        identicalLandmarkRun = 0
        framesFrozen = 0
        framesBodySuspect = 0
        framesJudged = 0
        framesFrozenByImage = 0
        framesFrozenByLandmarks = 0
        framesWithYardstick = 0
        longestFrozenRun = 0
        currentFrozenRun = 0
    }

    func judge(
        pixelBuffer: CVPixelBuffer,
        landmarkSignature: [Double],
        anchor: (x: Double, y: Double)?,
        yardstick: AvTrackerArbiter.Yardstick?,
        frameWidth: Double, frameHeight: Double
    ) -> FrameVerdict {
        framesJudged += 1
        // THE BODY FIRST, as everywhere else in this pipeline.
        var bodySuspect = false
        if let yardstick {
            framesWithYardstick += 1
            yardstickHistory.select(yardstick.source)
            let stability = AvTrackerArbiter.bodyReadIsStable(
                currentPx: yardstick.px, recentPx: yardstickHistory.recent
            )
            if stability.stable {
                // Only a stable span joins the history it will be judged against -- same rule
                // as the detector's own copy, for the same reason.
                var recent = yardstickHistory.recent
                recent.append(yardstick.px)
                yardstickHistory.recent = recent
            } else {
                bodySuspect = true
                framesBodySuspect += 1
            }
        }

        // THEN THE FRAME: is there anything new here?
        var frozen = false
        if let signature = AvOverwatch.frameSignature(pixelBuffer) {
            if let last = lastFrameSignature, last == signature {
                frozen = true
                framesFrozenByImage += 1
            }
            lastFrameSignature = signature
        }
        if !landmarkSignature.isEmpty, let last = lastLandmarkSignature, last == landmarkSignature {
            identicalLandmarkRun += 1
            if identicalLandmarkRun + 1 >= AvOverwatch.frozenLandmarkFrames {
                frozen = true
                framesFrozenByLandmarks += 1
            }
        } else {
            identicalLandmarkRun = 0
        }
        lastLandmarkSignature = landmarkSignature.isEmpty ? nil : landmarkSignature
        // The two causes are counted separately because they mean different things: an identical
        // IMAGE is the camera or the decoder handing back the same frame, and identical LANDMARKS
        // on a moving image is Vision returning a stale answer. The second is the one that makes
        // a tracker stick, and the run LENGTH is what separates a blink from a lock.
        if frozen {
            framesFrozen += 1
            currentFrozenRun += 1
            if currentFrozenRun > longestFrozenRun { longestFrozenRun = currentFrozenRun }
        } else {
            currentFrozenRun = 0
        }

        return FrameVerdict(
            body: AvCoreMlImplementDetector.BodyContext(
                anchor: anchor, yardstick: yardstick,
                frameWidth: frameWidth, frameHeight: frameHeight,
                overwatchBodySuspect: bodySuspect, frozen: frozen
            ),
            recentYardstickPx: yardstickHistory.recent
        )
    }

    /// A cheap fingerprint of the frame's first plane: FNV-1a over ~4k evenly strided bytes.
    /// Byte-identical frames always match. Two frames that differ only between the sampled
    /// bytes would match too, but a decoded video frame that changed in fewer than one byte in
    /// every few hundred is a frame that carries no new evidence either, which is the question.
    static func frameSignature(_ pixelBuffer: CVPixelBuffer) -> UInt64? {
        CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
        let planar = CVPixelBufferIsPlanar(pixelBuffer)
        let base = planar
            ? CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0)
            : CVPixelBufferGetBaseAddress(pixelBuffer)
        guard let base else { return nil }
        let height = planar ? CVPixelBufferGetHeightOfPlane(pixelBuffer, 0) : CVPixelBufferGetHeight(pixelBuffer)
        let bytesPerRow = planar ? CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0) : CVPixelBufferGetBytesPerRow(pixelBuffer)
        let total = height * bytesPerRow
        guard total > 0 else { return nil }
        let bytes = base.assumingMemoryBound(to: UInt8.self)
        let stride = max(1, total / 4096)
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        var i = 0
        while i < total {
            hash = (hash ^ UInt64(bytes[i])) &* 0x0000_0100_0000_01b3
            i += stride
        }
        return hash
    }
}

// WHAT THE LOCK ACTUALLY DID, FOR A TAKE THAT CAN BE ARGUED WITH.
//
// Every unlock path in this detector used to be silent. A take where the lock broke forty times
// and a take where it never broke once produced byte-identical diagnostics, so the one subsystem
// in this pipeline whose every threshold is documented as an untuned guess was also the only one
// with no way to find out whether any of them were right. That is why this has been audited three
// times and is still wrong: there has never been anything to audit against.
//
// Same standing as the capture diagnostics in CLAUDE.md, and for the same reason -- a lock that
// broke and was never recorded is indistinguishable from a lock that held, which is the exact
// shape of failure that costs the most to discover late.
private struct AvObjectLockTelemetry {
    var framesTracked = 0
    var framesLockHeld = 0
    var freshDetections = 0
    /// Fresh detections aimed by the object's OWN last box rather than by this frame's wrist --
    /// the one signal in the object path the body tracker has no hand in. Counted because a
    /// guard that cannot be shown to have fired is a guard nobody can tune.
    var freshDetectionsSeededOnLastBox = 0
    var breaksLowConfidence = 0
    /// WHY THE LOCK BROKE THE FRAME AFTER IT WAS FOUND (2026-12-07). On thirteen of seventeen
    /// takes at 0.5x every fresh detection was counted as "lost to low confidence" and the lock
    /// held 0 frames, with detections as sure as 0.97. That one counter covered three things:
    /// Vision's tracker throwing, returning nothing, and returning a low confidence. These split
    /// it and keep the confidence it returned, so the next export says which.
    var breaksTrackerError = 0
    var breaksNoObservation = 0
    /// Locks started this take, and what Vision said the first time a tracker threw.
    var trackersStarted = 0
    var firstTrackerError: String? = nil
    var confidenceAtBreakSum = 0.0
    var confidenceAtBreakCount = 0
    var breaksImplausibleJump = 0
    var breaksTrajectoryDisagreement = 0
    /// The new one. A lock the body tracker says is nowhere near the athlete.
    var breaksWristGate = 0
    /// Frames where the BODY read was the thing that looked wrong -- the grip span changed length
    /// faster than an athlete holding a bar can rotate. The arbiter abstained on these and left
    /// the lock alone. A take with many of them is a body-tracking problem being correctly
    /// refused permission to masquerade as an object-tracking one.
    var framesBodySuspect = 0
    /// Of those, the frames where a held lock was still followed and its box reported, unjudged
    /// (2026-12-22). The rest reported nothing.
    var framesReportedUnjudged = 0
    /// Overwatch's motion-correlation check: the hands moved a grip width and the lock did not,
    /// or the other way round. A lock the distance gate let through because it sat near the
    /// athlete, on something the athlete was not holding.
    var breaksMotionDisagreement = 0
    /// Candidate detections refused for being smaller than a fraction of the grip width or cut
    /// off by the frame edge, BEFORE the most-confident pick. Separate from the wrist gate's
    /// count because they say different things about the room.
    var candidatesRejectedBySize = 0
    /// Unlocked frames on which the full detection was NOT run, by the re-search cadence.
    var searchesSkippedForCadence = 0
    var fullFrameSearches = 0
    // See freshDetection: what the class filter and the confidence floor threw away, and the
    // strongest thing the model offered even if nothing was taken.
    var candidatesSeenOfClass = 0
    var candidatesOtherClass = 0
    var candidatesRejectedByConfidence = 0
    var bestCandidateConfidence: Float = 0
    var lowConfidenceAccepts = 0
    /// Frames identical to the one before them -- a repeated decoder frame or a pose request
    /// returning cached landmarks. Reported as held, advanced nothing. Many of these on one take
    /// is a capture problem, not a tracking one, and it has to be visible as that.
    var framesFrozen = 0
    /// A re-classification that found the object where the tracker already thought it was.
    var reclassifyConfirmations = 0
    /// A re-classification that MOVED the lock. The interesting number: a take with several of
    /// these is a take whose scale was measured off more than one object.
    var reclassifyCorrections = 0
    /// Fresh detections the wrist gate refused, at seeding or at re-classification. A high count
    /// against a low correction count is the signature of a gym with equipment everywhere, and
    /// the gate doing its job.
    var candidatesRejectedByWristGate = 0
    /// Largest distance-from-hands, in yardsticks, that was ACCEPTED. Says how close this take
    /// ran to the threshold, which is what makes the threshold tunable from real footage rather
    /// than re-reasoned from scratch.
    var maxAcceptedDistanceInYardsticks: Double?
    /// Which body span supplied the yardstick on the last frame that had one -- "grip",
    /// "shoulders", or absent when no frame ever did.
    var yardstickSource: String?

    mutating func recordAccepted(_ distanceInYardsticks: Double?) {
        guard let d = distanceInYardsticks else { return }
        if maxAcceptedDistanceInYardsticks == nil || d > maxAcceptedDistanceInYardsticks! {
            maxAcceptedDistanceInYardsticks = d
        }
    }

    var dictionary: [String: Any] {
        var out: [String: Any] = [
            "framesTracked": framesTracked,
            "framesLockHeld": framesLockHeld,
            "freshDetections": freshDetections,
            "freshDetectionsSeededOnLastBox": freshDetectionsSeededOnLastBox,
            "breaksLowConfidence": breaksLowConfidence,
            "breaksTrackerError": breaksTrackerError,
            "breaksNoObservation": breaksNoObservation,
            "trackersStarted": trackersStarted,
            "firstTrackerError": firstTrackerError.map { $0 as Any } ?? (NSNull() as Any),
            "meanConfidenceAtBreak": confidenceAtBreakCount > 0 ? (confidenceAtBreakSum / Double(confidenceAtBreakCount) as Any) : (NSNull() as Any),
            "breaksImplausibleJump": breaksImplausibleJump,
            "breaksTrajectoryDisagreement": breaksTrajectoryDisagreement,
            "breaksWristGate": breaksWristGate,
            "reclassifyConfirmations": reclassifyConfirmations,
            "reclassifyCorrections": reclassifyCorrections,
            "candidatesRejectedByWristGate": candidatesRejectedByWristGate,
            "framesBodySuspect": framesBodySuspect,
            "framesReportedUnjudged": framesReportedUnjudged,
            "breaksMotionDisagreement": breaksMotionDisagreement,
            "candidatesRejectedBySize": candidatesRejectedBySize,
            "searchesSkippedForCadence": searchesSkippedForCadence,
            "fullFrameSearches": fullFrameSearches,
            "candidatesSeenOfClass": candidatesSeenOfClass,
            "candidatesOtherClass": candidatesOtherClass,
            "candidatesRejectedByConfidence": candidatesRejectedByConfidence,
            "bestCandidateConfidence": bestCandidateConfidence,
            "lowConfidenceAccepts": lowConfidenceAccepts,
            "framesFrozen": framesFrozen,
        ]
        if let d = maxAcceptedDistanceInYardsticks {
            out["maxAcceptedDistanceInYardsticks"] = (d * 100).rounded() / 100
        }
        if let s = yardstickSource { out["yardstickSource"] = s }
        if !frameLog.isEmpty { out["frames"] = frameLog.dictionary }
        return out
    }

    /// The per-frame record overwatch learns from. See AvOverwatchFrameLog.
    var frameLog = AvOverwatchFrameLog()
}

/// WHAT OVERWATCH SAW ON EACH FRAME, SO ITS SETTINGS CAN BE LEARNED BETWEEN TAKES.
///
/// Scott, 2026-11-23: "how does the overwatch learn and get better if its wiping its memory
/// between takes? a 1000 takes later and we can make the over watch a master videographer."
/// Overwatch's three thresholds (lock distance, plate size, body-span change, all in grip
/// widths) were admitted guesses that nothing could ever revise, because no take recorded what
/// each check MEASURED -- only how often it fired. This records the measurement, per box, so
/// shared/overwatch-learning.ts can replay the same checks at other settings on every past take
/// and score each setting against the OVR. It RECORDS and GATES NOTHING (Rule #1): no decision
/// below reads it, and judge() and track() decide exactly as they did.
///
/// Columns, one entry per box considered (or per abstained frame): f frame index, k kind
/// (0 held, 1 fresh pick, 2 re-classify pick, 3 broken by the distance gate, 4 broken by the
/// jump check, 5 broken by the motion check, 6 candidate considered by a fresh search, 7 a
/// low-confidence fallback pick, 8 abstained on a suspect body read), e the box's long edge in
/// pixels, s that edge in grip widths, d distance from the hands in grip widths, r the body
/// span's change against its recent history (1.0 = unchanged), c confidence, y the yardstick
/// source (0 grip, 1 shoulders). -1 is "not measurable on this frame". Capped so one long take
/// cannot bloat its row; `dropped` says how many were left out.
struct AvOverwatchFrameLog {
    static let cap = 2500
    var f: [Int] = []
    var k: [Int] = []
    var e: [Double] = []
    var s: [Double] = []
    var d: [Double] = []
    var r: [Double] = []
    var c: [Double] = []
    var y: [Int] = []
    var dropped = 0

    var isEmpty: Bool { f.isEmpty }

    private static func round3(_ v: Double?) -> Double {
        guard let v, v.isFinite else { return -1 }
        return (v * 1000).rounded() / 1000
    }

    mutating func add(
        frame: Int, kind: Int, edgePx: Double?, sizeInYardsticks: Double?,
        distanceInYardsticks: Double?, spanRatio: Double?, confidence: Float, source: String?
    ) {
        if f.count >= AvOverwatchFrameLog.cap { dropped += 1; return }
        f.append(frame)
        k.append(kind)
        e.append(AvOverwatchFrameLog.round3(edgePx))
        s.append(AvOverwatchFrameLog.round3(sizeInYardsticks))
        d.append(AvOverwatchFrameLog.round3(distanceInYardsticks))
        r.append(AvOverwatchFrameLog.round3(spanRatio))
        c.append((Double(confidence) * 100).rounded() / 100)
        y.append(source == "grip" ? 0 : source == "shoulders" ? 1 : -1)
    }

    var dictionary: [String: Any] {
        ["v": 1, "f": f, "k": k, "e": e, "s": s, "d": d, "r": r, "c": c, "y": y, "dropped": dropped]
    }
}

// THE LIVE FRAME, SCALED ONCE BEFORE ANY SENSOR SEES IT.
//
// The file path asks AVAssetReader for frames no longer than analysisDecodeMaxDimension on
// their longest side. The live path cannot ask the capture output for that (it raises an
// uncatchable Objective-C exception for sizes the source cannot deliver -- build 510 crashed on
// Record), so it scales the delivered buffer itself, on the GPU, into a pooled BGRA buffer.
// Every sensor downstream -- body pose, hand pose, 3D pose, the object detectors -- then does
// the same work on the same pixel budget as the file path. Returns nil when the frame is
// already within budget, meaning "use the original".
private final class AvLiveFrameScaler {
    private let maxDimension: CGFloat
    private let context = CIContext(options: [.useSoftwareRenderer: false, .cacheIntermediates: false])
    private var pool: CVPixelBufferPool?
    private var poolWidth = 0
    private var poolHeight = 0

    init(maxDimension: CGFloat) {
        self.maxDimension = maxDimension
    }

    func scale(_ source: CVPixelBuffer) -> CVPixelBuffer? {
        let width = CVPixelBufferGetWidth(source)
        let height = CVPixelBufferGetHeight(source)
        let longest = CGFloat(max(width, height))
        guard longest > maxDimension, longest > 0 else { return nil }
        let factor = maxDimension / longest
        let targetWidth = max(2, Int((CGFloat(width) * factor).rounded()) & ~1)
        let targetHeight = max(2, Int((CGFloat(height) * factor).rounded()) & ~1)
        if pool == nil || poolWidth != targetWidth || poolHeight != targetHeight {
            pool = Self.makePool(width: targetWidth, height: targetHeight)
            poolWidth = targetWidth
            poolHeight = targetHeight
        }
        guard let pool = pool else { return nil }
        var out: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &out) == kCVReturnSuccess, let target = out else { return nil }
        let image = CIImage(cvPixelBuffer: source).transformed(by: CGAffineTransform(scaleX: factor, y: factor))
        context.render(image, to: target)
        return target
    }

    private static func makePool(width: Int, height: Int) -> CVPixelBufferPool? {
        let attrs: [String: Any] = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
        ]
        var pool: CVPixelBufferPool?
        CVPixelBufferPoolCreate(nil, nil, attrs as CFDictionary, &pool)
        return pool
    }
}

private final class AvCoreMlImplementDetector {
    private let modelName = "MedBallDetector"

    // trackingMode strings AvBodyTrackingPlugin's runPoseAnalysis will actually enable this
    // detector for, and what Vision class label each maps to -- currently the identity mapping
    // (the client already sends the exact class name: AvMedBallTrackerDialog sends "med_ball",
    // AvBarTrackerDialog maps its own `equipment` prop, e.g. "Barbell" -> "barbell", before
    // calling stopRecordingAndAnalyze), but kept as an explicit allow-list rather than trusting
    // any client-supplied string straight through as a Vision label -- an unrecognized
    // trackingMode should mean "stay off," the same as omitting it entirely, not "ask Vision to
    // match a class it was never trained on."
    static let supportedTrackingModes: Set<String> = [
        "med_ball", "plate", "baseball", "golf_ball", "tennis_ball", "kettlebell", "dumbbell", "barbell",
    ]

    static func targetLabel(forTrackingMode trackingMode: String?) -> String? {
        guard let trackingMode, supportedTrackingModes.contains(trackingMode) else { return nil }
        return trackingMode
    }

    /// The other class worth looking for on the same clip, or nil where there isn't one.
    ///
    /// Only the barbell family has two: a loaded bar is both a bar and a pair of plates, and the
    /// two answer different questions. The plate is a disc of known diameter, so it is the one
    /// object in a gym that states real-world scale regardless of camera position; the bar is
    /// harder to see but is there when no plate is loaded, or when the plates are a type the
    /// model does not know. A dumbbell or a kettlebell is one object with one answer, so asking
    /// twice would only cost frame time.
    static func secondaryLabel(forTrackingMode trackingMode: String?) -> String? {
        switch trackingMode {
        case "plate": return "barbell"
        case "barbell": return "plate"
        default: return nil
        }
    }

    // Loaded once per plugin instance lookup, not per clip -- Bundle.main
    // is static for the life of the app, so there's nothing to gain from
    // re-resolving this on every reset(), and MLModel/VNCoreMLModel
    // construction isn't free.
    private lazy var visionModel: VNCoreMLModel? = {
        guard let url = Bundle.main.url(forResource: modelName, withExtension: "mlmodelc") else {
            return nil
        }
        guard let mlModel = try? MLModel(contentsOf: url),
            let vnModel = try? VNCoreMLModel(for: mlModel)
        else {
            return nil
        }
        return vnModel
    }()

    var isAvailable: Bool { visionModel != nil }

    private var trackingRequest: VNTrackObjectRequest?
    // A NEW HANDLER FOR EVERY LOCK (2026-12-08). Vision keeps a tracker alive for as long as the
    // sequence handler that ran it, and allows only a small number at once (16 per tracking
    // level). This was one handler for the life of the app and no tracker was ever released, so
    // after the first handful of locks every new VNTrackObjectRequest threw on its first frame.
    // The catch counted that as a low-confidence break, which is why takes read "164 fresh
    // detections, 164 low-confidence breaks, lock held 0 frames" on every lift at every lens
    // except the first take after the app was opened. Replacing the handler releases the old
    // lock's tracker.
    private var sequenceHandler = VNSequenceRequestHandler()

    /// What this detector's lock did over the take -- see AvObjectLockTelemetry. Read once at the
    /// end of analysis and shipped with the result; nothing in the tracking maths reads it.
    private(set) var telemetry = AvObjectLockTelemetry()

    /// Recent body yardstick lengths, for judging whether THIS frame's body read can be trusted
    /// at all -- see AvTrackerArbiter.bodyReadIsStable. Held here rather than passed in because
    /// it is history, and the caller builds a fresh BodyContext every frame by design.
    ///
    /// Only STABLE spans are recorded. A rejected reading must never join the history it was
    /// rejected against, or a run of bad landmark frames teaches the check to accept them and
    /// the guard quietly dissolves exactly when it is needed most.
    ///
    /// Kept PER SOURCE (grip vs shoulders) -- see AvYardstickHistory. `recentYardstickPx` reads
    /// and writes the window of whichever source track() selected for this frame.
    private var yardstickHistory = AvYardstickHistory()
    private var recentYardstickPx: [Double] {
        get { yardstickHistory.recent }
        set { yardstickHistory.recent = newValue }
    }
    private let yardstickHistoryWindow = AvYardstickHistory.window

    /// Overwatch's motion-correlation window (hand anchor and lock centre, in normalized Vision
    /// coordinates, plus the yardstick that frame). Grip-sourced frames only, so a wrist dropout
    /// moving the anchor to one hand cannot read as the hands moving. Cleared on every re-seed.
    private var motionWindow: [(hand: (x: Double, y: Double), lock: (x: Double, y: Double), yardstickPx: Double)] = []

    /// The confidence last reported alongside a lock, so a frozen frame can repeat it as HELD.
    private var lastReportedConfidence: Float = 0

    /// Everything the BODY tracker knows that this detector needs in order to be checked against
    /// it. Passed in per frame rather than stored, because it is genuinely per frame: a wrist
    /// drops out and comes back, and the honest answer on the frames in between is "no yardstick
    /// this frame", not a stale one from four frames ago.
    struct BodyContext {
        var anchor: (x: Double, y: Double)?
        var yardstick: AvTrackerArbiter.Yardstick?
        var frameWidth: Double
        var frameHeight: Double
        /// Frame-level overwatch already found the body read unstable this frame (its own
        /// per-source history). The detector's own check is still run when this is false.
        var overwatchBodySuspect: Bool = false
        /// This frame is byte-identical to the last, or the landmarks have not changed for
        /// AvOverwatch.frozenLandmarkFrames frames. Nothing may advance on it.
        var frozen: Bool = false
    }

    /// The arbiter's rule, applied to a box this detector is considering or already holding.
    ///
    /// Judges BOTH trackers, not just the object: a frame whose body read cannot be trusted comes
    /// back as .bodySuspect with breakLock false, so a jumped wrist landmark can never be the
    /// reason a good object lock is thrown away. See AvTrackerArbiter.arbitrate.
    private func arbitration(for box: CGRect, body: BodyContext) -> AvTrackerArbiter.Arbitration {
        AvTrackerArbiter.arbitrate(
            objectCenter: (x: Double(box.midX), y: Double(box.midY)),
            anchor: body.anchor,
            yardstick: body.yardstick,
            recentYardstickPx: recentYardstickPx,
            frameWidth: body.frameWidth,
            frameHeight: body.frameHeight
        )
    }

    /// Candidate filtering asks only the object half of the question.
    ///
    /// By the time freshDetection runs, track() has already established whether this frame's body
    /// read is trustworthy -- and when it is not, no fresh detection happens at all. Re-running
    /// the body check per candidate would ask the same question once per plate in the room and
    /// answer it identically every time.
    /// This frame's body-span change against its own recent history (1.0 = unchanged), measured
    /// whether or not the frame was judged suspect. Set at the top of track(); read only by
    /// logFrame, so it decides nothing.
    private var frameSpanRatio: Double?

    /// One entry in the per-frame record overwatch learns from (AvOverwatchFrameLog). Measures
    /// the box the same way the gates do -- long edge against the yardstick, centre against the
    /// hands -- and decides nothing.
    private func logFrame(_ kind: Int, box: CGRect?, confidence: Float, body: BodyContext, distance: Double? = nil) {
        var edgePx: Double?
        var size: Double?
        var dist = distance
        if let box, body.frameWidth > 0, body.frameHeight > 0 {
            let edge = max(Double(box.width) * body.frameWidth, Double(box.height) * body.frameHeight)
            edgePx = edge
            if let yardstick = body.yardstick, yardstick.px > 0 { size = edge / yardstick.px }
            if dist == nil {
                dist = AvTrackerArbiter.lockDistanceVerdict(
                    objectCenter: (x: Double(box.midX), y: Double(box.midY)),
                    anchor: body.anchor, yardstick: body.yardstick,
                    frameWidth: body.frameWidth, frameHeight: body.frameHeight
                ).distanceInYardsticks
            }
        }
        telemetry.frameLog.add(
            frame: telemetry.framesTracked, kind: kind, edgePx: edgePx, sizeInYardsticks: size,
            distanceInYardsticks: dist, spanRatio: frameSpanRatio, confidence: confidence,
            source: body.yardstick?.source
        )
    }

    private func objectIsPlausible(_ box: CGRect, body: BodyContext) -> Bool {
        AvTrackerArbiter.lockDistanceVerdict(
            objectCenter: (x: Double(box.midX), y: Double(box.midY)),
            anchor: body.anchor,
            yardstick: body.yardstick,
            frameWidth: body.frameWidth,
            frameHeight: body.frameHeight
        ).plausible
    }
    // FITTED 2026-10-05 FROM THE FIRST REAL FOOTAGE. Was 0.4, described in this very comment as
    // an "untuned starting value ... until real device testing gives actual numbers to react to".
    // The numbers arrived, off the four lifts filmed beside the OVR on 2026-10-04:
    //
    //   Back Squat: 130 candidates of the target class seen, 90 REJECTED BY THIS FLOOR, best
    //     confidence seen 0.754 -- and the lock held on 32 of 840 frames with 135 full-frame
    //     re-searches, because almost nothing survived to lock onto.
    //   RDL: 7 seen, 6 rejected by this floor, best 0.523. The single survivor carried the whole
    //     take (390 of 585 frames held), which is how close that take came to having no object
    //     witness at all.
    //
    // So the detector IS finding the implement and this floor is discarding two thirds to six
    // sevenths of it. Lowering it is unusually safe here, and the reason is ORDER: this filter
    // runs FIRST, and every candidate that passes it still has to clear
    // AvTrackerArbiter.candidateBoxIsUsable (size and frame bounds, in grip widths) and then
    // objectIsPlausible (the wrist gate) before it can be picked. A shadow or a teammate's shirt
    // that sneaks past a lower floor meets two geometric gates it cannot satisfy; a real plate at
    // 0.3 confidence currently meets nothing at all because it is already gone.
    //
    // 0.25 rather than lower: far enough down to admit the 0.3-0.4 band the squat was throwing
    // away, not so far that the gates behind it are doing all the work. The counters that measured
    // this -- candidatesSeenOfClass, candidatesRejectedByConfidence, candidatesRejectedBySize,
    // candidatesRejectedByWristGate, bestCandidateConfidence -- are how the next pairing says
    // whether 0.25 was right, and they are why this could be fitted at all.
    //
    // NOTE THE LIMIT OF THIS CHANGE. It cannot help a class with no training data: the bundled
    // model was trained on 43 labelled boxes across 41 images, of which BARBELL HAS THREE, and
    // the barbell class has never produced a single detection on any take
    // (candidatesSeenOfClass: 0 on both barbell lifts, across 60 full-frame searches). No
    // threshold fixes that -- see scripts/med-ball-detector/README.md and the 225 unlabelled
    // images already sitting in training-data/med-ball/raw.
    private let minDetectionConfidence: VNConfidence = 0.25

    // Camera overlord: recent boxes VNTrackObjectRequest has reported while actively locked
    // on, oldest first -- lets a fresh observation be checked against the recent trend before
    // being trusted, rather than accepted purely because Vision's own tracker still reports a
    // confidence above minDetectionConfidence. VNTrackObjectRequest tracks visual continuity of
    // a REGION, not "is this still the right class" (it never re-runs the classifier once
    // locked on -- see track()'s own comment) -- a sudden implausible jump in the tracked
    // region's position or size is the signature of the tracker having drifted onto a
    // DIFFERENT nearby object (the exact "a plate in the background looks like the med ball"
    // failure mode), not the same one legitimately moving fast.
    private var recentBoxes: [CGRect] = []
    // WHERE THIS CLASS WAS LAST SEEN, BEFORE ANY BODY WAS ASKED. Overwatch reads these to decide
    // which person in the picture is the athlete (AvBodyTrackingPlugin.athlete): a candidate
    // judged against the wrong person's hands would be thrown out by the gates below, so the list
    // is kept from before them. Forgotten after a few frames without a search.
    private var seenOfClass: [CGRect] = []
    private var framesSinceSeenOfClass = 0
    private let seenOfClassKeptForFrames = 12
    var objectsLastSeen: [CGRect] {
        if let locked = recentBoxes.last { return [locked] + seenOfClass }
        return seenOfClass
    }
    // SEARCHING EVERY FRAME WHEN NOTHING IS LOCKED WAS MOST OF A SQUAT'S ANALYSIS. On the
    // 2026-09-28 squats the plate lock held on 47 of 824 frames and 0 of 773, so the full
    // CoreML detection ran on nearly every frame and found the same rack. A search every third
    // processed frame loses at most two frames of lock latency and costs a third as much. The
    // counter starts high so the first frame after a break (or a reset) searches at once.
    private var framesSinceUnlockedSearch = 1_000
    private let unlockedSearchEveryNFrames = 3
    // EVERY OTHER SEARCH LOOKS AT THE WHOLE FRAME. Scott's bench, 2026-09-29, filmed at an
    // angle from the foot of the bench with two bumper plates in plain view: 902 frames, about
    // 300 searches, FOUR plate candidates seen in the whole take. The search was aimed by the
    // wrists (or the last box), and from that angle the plates sit well outside a region drawn
    // around the hands. A region only ever narrows what the model is shown, so alternating it
    // with a full-frame pass costs one extra classification every sixth frame and makes sure a
    // plate anywhere in shot is at least offered to the model. Every candidate still clears the
    // same size, edge and distance gates afterwards -- the region was never the referee.
    private var unlockedSearchesSinceFullFrame = 0
    private let fullFrameSearchEveryNSearches = 2
    private let boxHistoryWindow = 4

    // Camera overlord: Vision's own free-flight parabola fit (VNDetectTrajectoriesRequest, iOS
    // 14+), an entirely independent signal from VNTrackObjectRequest's own visual-continuity
    // tracking above -- physics-based (does this object's actual path over the last several
    // frames trace a real gravity-only arc), not appearance-based, so it can catch a drifted
    // lock in a way box-consistency alone can't: a lock that drifted onto something visually
    // similar (a plate, a shadow) but NOT actually in free flight. Stateful across calls, same
    // as trackingRequest above -- accumulates evidence over trajectoryLength frames before it
    // ever reports an observation, so it's recreated (not just cleared) on reset() the same way
    // a fresh trackingRequest is, rather than carrying stale accumulated frames across clips.
    //
    // Wrapped in a factory method (not a plain lazy var) specifically so reset() can call it
    // again -- a lazy var's deferred-evaluation behavior only governs its FIRST access; once
    // initialized it's a completely ordinary stored var that can be reassigned any time, which
    // is exactly what a fresh per-clip instance needs.
    private lazy var trajectoryRequest: VNDetectTrajectoriesRequest = makeTrajectoryRequest()
    private var latestTrajectoryObservations: [VNTrajectoryObservation] = []
    // How many consistent points VNDetectTrajectoriesRequest wants to see before it reports a
    // trajectory at all -- Apple's own sample code uses 5 (see this class's header comment for
    // the source); kept the same since there's no real-footage reason yet to diverge from it.
    private let trajectoryLength = 5

    private func makeTrajectoryRequest() -> VNDetectTrajectoriesRequest {
        let request = VNDetectTrajectoriesRequest(
            frameAnalysisSpacing: .zero, trajectoryLength: trajectoryLength
        ) { [weak self] request, _ in
            self?.latestTrajectoryObservations = (request.results as? [VNTrajectoryObservation]) ?? []
        }
        // Excludes anything much smaller than a med ball's own real screen-radius at a typical
        // filming distance (a hand, a stray reflection/highlight) and anything implausibly large
        // (a misfit spanning much of the frame) -- same "reasoned starting value, untuned against
        // real footage" caveat as minDetectionConfidence above.
        request.objectMinimumNormalizedRadius = 0.01
        request.objectMaximumNormalizedRadius = 0.3
        return request
    }

    // Only meaningful for a genuinely thrown, free-flying object -- see detectTrajectory's own
    // comment on why this is gated to "med_ball" specifically at the call site below, not every
    // class this detector supports.
    // Takes the CMSampleBuffer, NOT the bare CVPixelBuffer it was extracted from, and that
    // distinction is the whole point: VNDetectTrajectoriesRequest is stateful across frames and
    // orders what it sees by each frame's PRESENTATION TIMESTAMP. A handler built from a bare
    // pixel buffer carries no timestamp at all, so every frame handed to the request looked
    // like it arrived at the same instant, and it could never assemble the time-ordered run of
    // points a parabola fit needs -- meaning it never reported a trajectory, and this whole
    // physics cross-check silently did nothing on every clip. The cmSampleBuffer initializer
    // carries the timestamp through, which is what Apple's own trajectory sample relies on.
    private func detectTrajectory(sampleBuffer: CMSampleBuffer, orientation: CGImagePropertyOrientation) -> [(x: Double, y: Double)]? {
        let handler = VNImageRequestHandler(cmSampleBuffer: sampleBuffer, orientation: orientation, options: [:])
        guard (try? handler.perform([trajectoryRequest])) != nil else { return nil }
        // Vision doesn't guarantee these come back in any particular order -- the trajectory
        // covering the most points is the best proxy for "most complete, most current" when more
        // than one is reported this frame.
        guard let best = latestTrajectoryObservations.max(by: { $0.detectedPoints.count < $1.detectedPoints.count })
        else { return nil }
        return best.detectedPoints.map { (x: Double($0.x), y: Double($0.y)) }
    }

    func reset() {
        trackingRequest = nil
        sequenceHandler = VNSequenceRequestHandler()
        trackingLabel = nil
        framesSinceReclassify = 0
        recentBoxes = []
        seenOfClass = []
        framesSinceSeenOfClass = 0
        trajectoryRequest = makeTrajectoryRequest()
        latestTrajectoryObservations = []
        telemetry = AvObjectLockTelemetry()
        yardstickHistory.reset()
        motionWindow = []
        lastReportedConfidence = 0
        framesSinceUnlockedSearch = 1_000
    }

    // Center-to-center normalized distance and area ratio between two boxes -- both in Vision's
    // own normalized (0-1) box convention, so these are directly comparable across frames with
    // no extra scaling. areaRatio is always expressed as the larger area over the smaller (>=
    // 1), so both a sudden growth and a sudden shrink are caught by the same single threshold
    // check at the call site.
    private static func boxDelta(_ a: CGRect, _ b: CGRect) -> (centerDistance: Double, areaRatio: Double) {
        let centerA = CGPoint(x: a.midX, y: a.midY)
        let centerB = CGPoint(x: b.midX, y: b.midY)
        let centerDistance = Double(hypot(centerA.x - centerB.x, centerA.y - centerB.y))
        let areaA = Double(a.width * a.height)
        let areaB = Double(b.width * b.height)
        let areaRatio: Double
        if areaA > 0 && areaB > 0 {
            areaRatio = max(areaA, areaB) / min(areaA, areaB)
        } else {
            areaRatio = 1
        }
        return (centerDistance, areaRatio)
    }

    // Untuned starting thresholds, same "no real footage to calibrate against yet" caveat as
    // every other heuristic constant in this file. maxPlausibleCenterJump is deliberately
    // generous (over a third of the frame per single sampled frame) -- VNTrackObjectRequest
    // already does its own local search around the previous frame's box, so a jump this large
    // in ONE step is well beyond anything a real implement's actual motion, even airborne,
    // plausibly covers between two adjacent sampled frames.
    private let maxPlausibleCenterJump = 0.35
    private let maxPlausibleAreaRatio = 3.0

    private func isImplausibleJump(from lastBox: CGRect, to newBox: CGRect) -> Bool {
        let delta = AvCoreMlImplementDetector.boxDelta(lastBox, newBox)
        return delta.centerDistance > maxPlausibleCenterJump || delta.areaRatio > maxPlausibleAreaRatio
    }

    private func recordBox(_ box: CGRect) {
        recentBoxes.append(box)
        if recentBoxes.count > boxHistoryWindow { recentBoxes.removeFirst() }
    }

    // Which class VNTrackObjectRequest is currently locked onto, so a stale lock from a
    // previous call (or a previous frame's different targetLabel, if a caller ever changed
    // trackingMode mid-clip -- reset() is the normal way this happens between clips, but this
    // guards the same invariant defensively) never gets treated as this frame's answer for a
    // now-different class. Vision's object tracker follows a pixel region, not a label, so
    // without this a tracked-but-now-wrong-class region would just keep reporting confidently.
    private var trackingLabel: String?

    // Frames since the model was last asked, from scratch, whether the locked region is still the
    // class it was seeded on -- see the re-classification block in track().
    private var framesSinceReclassify = 0

    // Twice a second at 60fps. Often enough that a drifted lock is corrected within a rep rather
    // than at the end of a set, rare enough that the extra classification is a few percent on top
    // of a tracking pass that already runs every frame.
    private static let reclassifyEveryNthFrame = 30

    // How far (as a fraction of the frame, in Vision's own normalized 0-1 space) a FRESH
    // detection's search region extends past the wrist(s) actually driving it -- generous enough
    // to comfortably contain a barbell/dumbbell/kettlebell at a normal grip offset from the hand
    // (unlike extractWorkingFrame's implementWorkingMaxDim, sized for the motion-diff tracker's
    // own much tighter local search), while still meaningfully narrower than the full frame this
    // detector used to scan unconditionally.
    private static let regionMarginFraction: CGFloat = 0.35

    // Vision's own regionOfInterest convention: normalized 0-1, origin bottom-left, same as a
    // VNRecognizedPoint's own location -- so leftWrist/rightWrist (as read straight off
    // observation.recognizedPoint in runPoseAnalysis) plug in with no conversion. Returns nil
    // when neither wrist was found this frame, the same "nothing to anchor a search on" case
    // extractWorkingFrame's own caller already treats as "skip this frame's implement work
    // entirely" for the motion-diff tracker -- track() below applies that same skip specifically
    // to a FRESH detection (see its own comment on why an active track doesn't need this).
    /// The last known box, grown by the same margin a wrist region uses. Generous on purpose:
    /// a re-detection happens because the lock was LOST, so the implement has had time to move,
    /// and a region too tight is how a search comes back empty forever. Twice the wrist margin,
    /// which is still a small fraction of the frame and still rules out the rack across the gym.
    static func expandedRegion(around box: CGRect) -> CGRect {
        let margin = regionMarginFraction * 2
        let x0 = max(0, box.minX - margin)
        let x1 = min(1, box.maxX + margin)
        let y0 = max(0, box.minY - margin)
        let y1 = min(1, box.maxY + margin)
        guard x1 > x0, y1 > y0 else { return box }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    static func regionOfInterest(leftWrist: (x: Double, y: Double)?, rightWrist: (x: Double, y: Double)?) -> CGRect? {
        let xs = [leftWrist?.x, rightWrist?.x].compactMap { $0 }
        let ys = [leftWrist?.y, rightWrist?.y].compactMap { $0 }
        guard let minX = xs.min(), let maxX = xs.max(), let minY = ys.min(), let maxY = ys.max() else {
            return nil
        }
        let x0 = max(0, CGFloat(minX) - regionMarginFraction)
        let x1 = min(1, CGFloat(maxX) + regionMarginFraction)
        let y0 = max(0, CGFloat(minY) - regionMarginFraction)
        let y1 = min(1, CGFloat(maxY) + regionMarginFraction)
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    // Vision's normalized (0-1, bottom-left-origin) bounding box for wherever the detector
    // currently believes `targetLabel` is, or nil on any failure -- no model bundled, no
    // confident detection of THIS class yet, or tracking lost this frame. A lost track (or a
    // targetLabel that no longer matches the active lock) clears trackingRequest so a LATER
    // frame can re-detect from scratch (the implement re-entering frame after a full occlusion,
    // or a caller now asking for a different class) rather than staying permanently silent for
    // the rest of the clip.
    //
    // regionOfInterest only ever narrows a FRESH detection (below) -- an already-locked
    // VNTrackObjectRequest (right below) does its own local search around the previous frame's
    // box already, via Vision's own tracking algorithm, so applying a wrist-anchored region on
    // top of that would be redundant at best and could clip a fast-moving implement that's
    // legitimately drifted outside the margin at worst. A nil regionOfInterest (no wrist this
    // frame) now falls back to a FULL-FRAME scan rather than skipping the detection: it used to
    // skip, and on a bench press -- where the wrists are the least reliable joints in the frame
    // -- that switched the object tracker off for 96% of the set. See the guard at the fresh
    // detection itself for the measured cost and why searching wide beats not searching.
    //
    /// `held` is true only on a frozen frame, where the last box is repeated without any tracking
    /// having run -- the JS side discounts a held reading rather than treating it as a fresh one.
    func track(pixelBuffer: CVPixelBuffer, sampleBuffer: CMSampleBuffer, orientation: CGImagePropertyOrientation, targetLabel: String, regionOfInterest: CGRect?, body: BodyContext) -> (box: CGRect, confidence: Float, held: Bool)? {
        guard visionModel != nil else { return nil }

        telemetry.framesTracked += 1
        framesSinceSeenOfClass += 1
        if framesSinceSeenOfClass > seenOfClassKeptForFrames { seenOfClass = [] }
        frameSpanRatio = nil
        if let source = body.yardstick?.source { telemetry.yardstickSource = source }

        // THE BODY IS CHECKED BEFORE ANYTHING ELSE HAPPENS THIS FRAME, INCLUDING A FRESH
        // DETECTION.
        //
        // Every judgement below is measured with the body's ruler. If that ruler just changed
        // length there is nothing honest to say about the object, so the frame is skipped
        // entirely: the lock is left exactly as it was, no detection is attempted, and nothing
        // is reported. Returning nil here means "no reading this frame", which every caller
        // already treats as ordinary -- the same as a frame where the implement was occluded.
        //
        // Skipping the fresh-detection path matters as much as skipping the gate. A wrist that
        // has jumped also drags regionOfInterest with it, so a detection seeded on this frame
        // would search the wrong part of the image and lock onto whatever happens to be there.
        var bodySuspectThisFrame = false
        if body.overwatchBodySuspect {
            // Frame-level overwatch already ruled on this frame's body read. One verdict, both
            // trackers -- the motion-diff tracker abstained on the same word.
            bodySuspectThisFrame = true
            telemetry.framesBodySuspect += 1
        } else if let yardstick = body.yardstick {
            // Per-source history: a grip reading is judged against grip readings only. Selecting
            // the source first is what stops a wrist dropout (grip -> shoulders -> grip) reading
            // as the span changing length. See AvYardstickHistory.
            yardstickHistory.select(yardstick.source)
            let stability = AvTrackerArbiter.bodyReadIsStable(
                currentPx: yardstick.px, recentPx: recentYardstickPx
            )
            frameSpanRatio = stability.ratio
            if stability.stable {
                // Only stable spans join the history -- see recentYardstickPx's own comment on
                // why letting a rejected reading in would dissolve the guard.
                recentYardstickPx.append(yardstick.px)
                if recentYardstickPx.count > yardstickHistoryWindow { recentYardstickPx.removeFirst() }
            } else {
                bodySuspectThisFrame = true
                telemetry.framesBodySuspect += 1
            }
        }
        // ...BUT A BLIND OBJECT TRACKER IS NOT AN ABSTENTION, IT IS A SECOND FAILURE.
        //
        // Abstaining used to mean returning here, which skipped the fresh-detection path too.
        // The reasoning was sound for a LOCKED tracker and wrong for an unlocked one, and the
        // difference is the whole of the bench press problem. Measured 2026-09-22 across one
        // athlete's own captures, same gym, same week: the plate was found on 595/805, 645/832
        // and 827/989 frames of a back squat, and on 34/851 and 43/895 frames of a bench -- one
        // fresh detection each, a lock held for about 45 frames, then blind for the remaining
        // 800. The bench trace was therefore built from the WRISTS for 96% of the set, which is
        // the hardest thing Vision has to find on a bench (both arms toward the lens, hands
        // close together, the bar across them, the chest occluding them at the bottom of every
        // rep) -- 12-15% of frames rejected as physically impossible against 3-5% on a squat.
        //
        // The body's ruler is needed to JUDGE an object reading. It is not needed to MAKE one:
        // a fresh classification asks the model what is in the picture and owes the body
        // nothing. So a suspect body still abstains from judging, and the lock is still left
        // exactly as it was -- but when there is NO lock to protect, the detector is allowed to
        // look. Anything it finds is judged the moment a trustworthy body reading returns, by
        // the distance and motion gates below, which is where that judgement belongs.
        //
        // This is the asymmetry the architecture asks for, applied in the direction it was
        // missing: neither tracker may be made useless by the other being unreliable.
        if bodySuspectThisFrame, trackingRequest != nil {
            // Overwatch's per-frame record: an abstention, with the span change that caused it.
            logFrame(8, box: nil, confidence: 0, body: body)
        }
        if bodySuspectThisFrame {
            if let request = trackingRequest {
                // A SUSPECT BODY MAY NOT SILENCE A HELD LOCK (Scott, 2026-12-22).
                //
                // This used to return nil: with the body unsure and a lock held, the frame
                // reported no object at all. In a jacket the body was called unsure on 416 of
                // 1,028 frames of a bench, so the plate went silent on exactly the frames where
                // the wrists were worst (the live plate reached 43 of 457 trace points) and the
                // set fell to the hands at half its real range. The body's ruler is needed to
                // JUDGE an object reading, never to MAKE one, and that holds for a lock as it
                // does for a fresh look.
                //
                // So the lock is FOLLOWED and its box REPORTED, unjudged: no arbitration, no
                // motion check, no re-classification, and the lock is neither confirmed nor
                // broken here whatever the tracker says. The one check kept is the box against
                // its own recent boxes, which owes the body nothing. A frame the tracker cannot
                // answer reports nothing and leaves the lock for the next trustworthy frame to
                // judge, exactly as before.
                guard !body.frozen, trackingLabel == targetLabel else { return nil }
                do {
                    try sequenceHandler.perform([request], on: pixelBuffer, orientation: orientation)
                } catch {
                    return nil
                }
                guard let seen = request.results?.first as? VNDetectedObjectObservation,
                      seen.confidence >= minDetectionConfidence
                else { return nil }
                let unjudgedBox = seen.boundingBox
                if let lastBox = recentBoxes.last, isImplausibleJump(from: lastBox, to: unjudgedBox) {
                    return nil
                }
                recordBox(unjudgedBox)
                request.inputObservation = seen
                telemetry.framesReportedUnjudged += 1
                lastReportedConfidence = seen.confidence
                return (unjudgedBox, seen.confidence, false)
            }
            // No lock to protect. Fall through to a fresh detection, unseeded -- see the
            // regionOfInterest guard below for why a jumped wrist must not aim it.
        }

        // A FROZEN FRAME ADVANCES NOTHING (overwatch). Identical bytes are no new evidence: the
        // lock is neither confirmed nor broken, the held-frame count and the re-classify clock
        // stay where they were, and no detection is attempted. A held lock is repeated, flagged
        // HELD so the JS side can discount it from any median it feeds.
        if body.frozen {
            telemetry.framesFrozen += 1
            if trackingRequest != nil, trackingLabel == targetLabel, let last = recentBoxes.last {
                return (last, lastReportedConfidence, true)
            }
            return nil
        }

        if trackingLabel != targetLabel {
            trackingRequest = nil
            trackingLabel = targetLabel
        }

        if let request = trackingRequest {
            do {
                try sequenceHandler.perform([request], on: pixelBuffer, orientation: orientation)
                let tracked = request.results?.first as? VNDetectedObjectObservation
                guard let observation = tracked, observation.confidence >= minDetectionConfidence
                else {
                    if let seen = tracked {
                        telemetry.confidenceAtBreakSum += Double(seen.confidence)
                        telemetry.confidenceAtBreakCount += 1
                    } else {
                        telemetry.breaksNoObservation += 1
                    }
                    trackingRequest = nil
                    recentBoxes = []
                    telemetry.breaksLowConfidence += 1
                    return nil
                }
                let newBox = observation.boundingBox
                // THE CHECK THAT WAS MISSING, AND THE ONE THAT ACTUALLY FIXES DRIFT.
                //
                // Every other guard in this function is the object tracker asking a question
                // about the object tracker: did the box jump, does the path fit a parabola, is
                // the region still this class. All three miss the failure that strands a take,
                // because a lock that has slid onto a plate on the rack behind the lifter jumps
                // nowhere, flies nowhere, and IS a plate. It answers every question this
                // detector knows how to ask, correctly, about the wrong object.
                //
                // The body tracker has known where the athlete's hands are the whole time. This
                // is the first thing in the pipeline that asks it. A rack plate fails this on
                // every frame rather than only at a re-classification boundary, which is why
                // this and not the gated re-seed below is what closes the hole.
                //
                // Ordered before the jump check on purpose: a box that is both far from the
                // athlete and jumping should be recorded as the former. That is the diagnosis
                // worth having.
                //
                // arbitration(), not a bare distance check: it judges BOTH trackers and only
                // ever sets breakLock for an OBJECT fault. A body fault cannot reach here (the
                // frame already returned above), but routing through the same call keeps the one
                // rule in one place rather than letting a second, subtly different copy grow.
                let call = arbitration(for: newBox, body: body)
                if call.breakLock {
                    logFrame(3, box: newBox, confidence: observation.confidence, body: body, distance: call.distanceInYardsticks)
                    trackingRequest = nil
                    recentBoxes = []
                    telemetry.breaksWristGate += 1
                    return nil
                }
                telemetry.recordAccepted(call.distanceInYardsticks)
                // Camera overlord: VNTrackObjectRequest only ever verifies visual continuity
                // of the region it's already following -- it never re-checks "is this still
                // targetLabel" once locked on. A jump this implausible against the recent
                // trend reads as having drifted onto a different, nearby object, not the same
                // one legitimately moving -- force a fresh classification next frame instead
                // of trusting it.
                if let lastBox = recentBoxes.last, isImplausibleJump(from: lastBox, to: newBox) {
                    logFrame(4, box: newBox, confidence: observation.confidence, body: body, distance: call.distanceInYardsticks)
                    trackingRequest = nil
                    recentBoxes = []
                    telemetry.breaksImplausibleJump += 1
                    return nil
                }
                // Camera overlord: an entirely independent, physics-based signal -- see
                // detectTrajectory's own comment. Only acts when Vision actually found a
                // confident free-flight trajectory THIS frame (the normal case is no trajectory
                // yet, or none at all, which changes nothing here -- a med-ball throw where the
                // parabola fit simply never fires loses no coverage from this check) AND that
                // trajectory's most recent point disagrees with where VNTrackObjectRequest just
                // said the box is, by more than the same margin the box-consistency check above
                // already treats as implausible for one frame's real motion.
                if trackingLabel == "med_ball",
                   let trajectoryPoints = detectTrajectory(sampleBuffer: sampleBuffer, orientation: orientation),
                   let lastTrajectoryPoint = trajectoryPoints.last {
                    let boxCenter = CGPoint(x: newBox.midX, y: newBox.midY)
                    let trajectoryPoint = CGPoint(x: lastTrajectoryPoint.x, y: lastTrajectoryPoint.y)
                    let disagreement = Double(hypot(boxCenter.x - trajectoryPoint.x, boxCenter.y - trajectoryPoint.y))
                    if disagreement > maxPlausibleCenterJump {
                        trackingRequest = nil
                        recentBoxes = []
                        telemetry.breaksTrajectoryDisagreement += 1
                        return nil
                    }
                }
                // OVERWATCH: DOES THE LOCK MOVE WITH THE ATHLETE?
                //
                // The distance gate above asks where the lock IS. This asks where it WENT. A
                // plate on the rack a grip width behind the lifter passes the distance gate on
                // every frame, and then sits perfectly still while the hands travel a full rep.
                // Over motionWindowFrames tracked frames the hands and the lock must agree about
                // whether anything moved; grip-sourced frames only, so a single wrist dropping
                // out (which moves the anchor to the other hand) cannot count as motion.
                //
                // Not for the med ball: it leaves the hands on purpose, and after release the
                // hands and the ball are SUPPOSED to disagree. The trajectory check above is the
                // med ball's motion referee.
                if trackingLabel != "med_ball", let yardstick = body.yardstick, yardstick.source == "grip",
                   let anchor = body.anchor {
                    motionWindow.append((
                        hand: anchor,
                        lock: (x: Double(newBox.midX), y: Double(newBox.midY)),
                        yardstickPx: yardstick.px
                    ))
                    if motionWindow.count > AvTrackerArbiter.motionWindowFrames { motionWindow.removeFirst() }
                    if motionWindow.count == AvTrackerArbiter.motionWindowFrames,
                       let first = motionWindow.first, let last = motionWindow.last {
                        let motion = AvTrackerArbiter.motionAgreement(
                            handFrom: first.hand, handTo: last.hand,
                            lockFrom: first.lock, lockTo: last.lock,
                            yardstickPx: last.yardstickPx,
                            frameWidth: body.frameWidth, frameHeight: body.frameHeight
                        )
                        if !motion.agree {
                            logFrame(5, box: newBox, confidence: observation.confidence, body: body, distance: call.distanceInYardsticks)
                            trackingRequest = nil
                            recentBoxes = []
                            motionWindow = []
                            telemetry.breaksMotionDisagreement += 1
                            return nil
                        }
                    }
                }
                // Camera overlord: RE-ASK THE MODEL, PERIODICALLY, WHETHER THIS IS STILL THE THING.
                //
                // The two checks above break a lock that jumps or contradicts a trajectory. Both
                // are checks on MOTION, so both miss the failure that actually strands a take: a
                // lock that slides smoothly onto the wrong object and then behaves impeccably.
                // VNTrackObjectRequest follows a pixel region and never re-classifies it, so a
                // plate lock that drifts onto a plate on the rack behind the lifter, or onto a
                // wall clock, keeps reporting high confidence about the wrong object for the rest
                // of the clip -- confidently, consistently, and with nothing in the pipeline in a
                // position to disagree. Every number downstream is then measured off furniture.
                //
                // So the model is asked again, from scratch, a couple of times a second. Three
                // outcomes, and the asymmetry between them is the point:
                //
                //   - No confident detection: KEEP the lock. A missed detection on one frame is
                //     ordinary (motion blur, a hand across the plate), and absence of evidence is
                //     not evidence the object has gone. Dropping a good lock on a quiet frame
                //     would be the same over-eagerness this is meant to cure.
                //   - A detection overlapping where the tracker says it is: keep the lock, and
                //     take the fresh box, which is the better-grounded of the two.
                //   - A confident detection somewhere ELSE: the tracker has drifted. Take the
                //     detection and re-seed on it. That is the unlock -- mid-clip, without
                //     waiting for the take to end and be thrown away.
                //
                // One extra classification every thirty frames against a tracking pass on every
                // one of them, so the cost is a few percent of what this detector already spends.
                framesSinceReclassify += 1
                if framesSinceReclassify >= Self.reclassifyEveryNthFrame {
                    framesSinceReclassify = 0
                    // Deliberately no region of interest: the whole question is whether the right
                    // object is somewhere other than where the tracker is looking, and a search
                    // anchored on the current belief could not find out.
                    // Still no region of interest: the whole question is whether the right
                    // object is somewhere other than where the tracker is looking, and a search
                    // anchored on the current belief could not find out. The wrist gate does the
                    // narrowing instead, and it is a better narrowing -- it is anchored on the
                    // ATHLETE rather than on the belief being tested.
                    //
                    // WITHOUT THAT GATE THIS STEP WAS A LIABILITY RATHER THAN A CORRECTION. It
                    // took the most confident detection of the class anywhere in the image, and
                    // in a gym the most confident plate is routinely not the one on the bar: the
                    // one on the rack is square to the lens, unoccluded and evenly lit, while
                    // the loaded one is foreshortened and half behind the athlete. So a step
                    // written to recover from drift was itself capable of causing it, every
                    // thirty frames, and seedTracking's own history reset then disarmed the jump
                    // check that might have caught it. Now a candidate the athlete is nowhere
                    // near cannot be chosen at all, and the lock is left where it is.
                    if let fresh = freshDetection(
                        pixelBuffer: pixelBuffer, orientation: orientation,
                        targetLabel: targetLabel, regionOfInterest: nil, body: body
                    ) {
                        // Whether this re-classification CONFIRMED the lock or MOVED it. The
                        // distinction is the single most diagnostic number this detector
                        // produces -- a take with several corrections is a take whose scale was
                        // measured off more than one object -- and it was not being recorded at
                        // all. Same threshold the jump check uses, since it is the same
                        // question: is this the same object or a different one.
                        let moved = AvCoreMlImplementDetector
                            .boxDelta(newBox, fresh.box).centerDistance > maxPlausibleCenterJump
                        if moved { telemetry.reclassifyCorrections += 1 }
                        else { telemetry.reclassifyConfirmations += 1 }
                        // Re-seeded on the fresh box either way, since a live classification is
                        // better grounded than a tracked region. seedTracking also restarts the
                        // box history there, which matters most in the correcting case: the boxes
                        // it held describe a different object, so comparing the next frame
                        // against them would read the correction itself as an implausible jump
                        // and immediately throw the good lock away.
                        seedTracking(on: fresh.box)
                        // This frame DID report a lock, so it counts as one held. It was being
                        // left out: the only increment sat on the fall-through path below, which
                        // this early return skips, so every successful re-classification frame
                        // went missing from the "held X/Y frames" line on the tracking report and
                        // a lock that in fact held all take read as holding ~97% of it.
                        telemetry.framesLockHeld += 1
                        lastReportedConfidence = fresh.confidence
                        logFrame(2, box: fresh.box, confidence: fresh.confidence, body: body)
                        return (fresh.box, fresh.confidence, false)
                    }
                }
                recordBox(newBox)
                request.inputObservation = observation
                telemetry.framesLockHeld += 1
                lastReportedConfidence = observation.confidence
                logFrame(0, box: newBox, confidence: observation.confidence, body: body, distance: call.distanceInYardsticks)
                return (newBox, observation.confidence, false)
            } catch {
                trackingRequest = nil
                recentBoxes = []
                telemetry.breaksLowConfidence += 1
                telemetry.breaksTrackerError += 1
                if telemetry.firstTrackerError == nil {
                    telemetry.firstTrackerError = String(error.localizedDescription.prefix(160))
                }
                return nil
            }
        }

        // NO WRIST IS A REASON NOT TO AIM, NOT A REASON NOT TO LOOK.
        //
        // This used to `guard let regionOfInterest else { return nil }`: no confident wrist pair
        // on this frame meant no fresh detection at all. On a squat the wrists sit still on a
        // bar behind the neck and that costs nothing. On a bench they are the least reliable
        // joints in the frame, so the object tracker was switched off for most of the set by
        // the one part of the body it can least rely on -- see the abstention above for the
        // measured cost.
        //
        // A missing region means the search cannot be NARROWED, which is a reason to search the
        // whole frame, not to skip the frame. The region is an optimisation and a guard against
        // a jumped wrist aiming the detector at the wrong place; neither is served by not
        // looking. A full-frame result still has to clear the distance and motion gates before
        // it can survive, so a rack plate found this way dies as soon as the body can speak.
        // THE OBJECT'S OWN LAST POSITION AIMS THE SEARCH, NOT THIS FRAME'S WRIST.
        //
        // This is the independence the camera architecture asks for and did not have. On a
        // bench press EVERY input was the body tracker: the tracked point is the wrist
        // midpoint, scale is shoulder breadth, the object is judged by grip width -- and the
        // detector's own search region was aimed by the wrists too. So the object tracker was
        // not a second opinion, it was DOWNSTREAM of the same landmarks, and a jumped wrist
        // moved the search and the verdict together with nothing left to catch it. The
        // telemetry says so plainly: "object tracker alone on 0" frames.
        //
        // A bar that was here last frame is near here this frame. That is a statement the body
        // tracker has no part in making, and it is a better seed than a 52%-confidence wrist
        // even when the wrist is behaving -- the bar is what we are looking for.
        //
        // The wrist region stays as the FALLBACK, for the frames before any lock has existed.
        // Nothing is lost: a region only ever narrows the search, and freshDetection still
        // clears every distance, size and motion gate afterwards.
        framesSinceUnlockedSearch += 1
        if framesSinceUnlockedSearch < unlockedSearchEveryNFrames {
            telemetry.searchesSkippedForCadence += 1
            return nil
        }
        framesSinceUnlockedSearch = 0
        let lastKnownRegion = recentBoxes.last.map { Self.expandedRegion(around: $0) }
        unlockedSearchesSinceFullFrame += 1
        let searchWholeFrame = unlockedSearchesSinceFullFrame >= fullFrameSearchEveryNSearches
        if searchWholeFrame {
            unlockedSearchesSinceFullFrame = 0
            telemetry.fullFrameSearches += 1
        }
        let seededRegion = (bodySuspectThisFrame || searchWholeFrame) ? nil : (lastKnownRegion ?? regionOfInterest)
        if lastKnownRegion != nil && !searchWholeFrame { telemetry.freshDetectionsSeededOnLastBox += 1 }

        guard let best = freshDetection(
            pixelBuffer: pixelBuffer, orientation: orientation,
            targetLabel: targetLabel, regionOfInterest: seededRegion, body: body
        ) else { return nil }

        telemetry.freshDetections += 1
        seedTracking(on: best.box)
        lastReportedConfidence = best.confidence
        logFrame(best.confidence >= minDetectionConfidence ? 1 : 7, box: best.box, confidence: best.confidence, body: body)
        return (best.box, best.confidence, false)
    }

    /// A classification from scratch: what the model says is in the frame RIGHT NOW, ignoring
    /// whatever the tracker currently believes. Returns nil when this class is not confidently
    /// present, which is not the same as it being absent -- a missed detection on one frame is
    /// ordinary, so a caller must never read nil as evidence the object has gone.
    private func freshDetection(
        pixelBuffer: CVPixelBuffer, orientation: CGImagePropertyOrientation,
        targetLabel: String, regionOfInterest: CGRect?, body: BodyContext
    ) -> (box: CGRect, confidence: Float)? {
        guard let visionModel = visionModel else { return nil }
        let detectRequest = VNCoreMLRequest(model: visionModel)
        detectRequest.imageCropAndScaleOption = .scaleFit
        // Per Apple's documented Vision behavior, a request's regionOfInterest only narrows what
        // gets ANALYZED -- the resulting observation.boundingBox below is still expressed in the
        // full image's own normalized coordinate space, not the region's, so no extra coordinate
        // conversion is needed here or on the JS side reading this detector's output. UNVERIFIED
        // against this specific model/request combination on real hardware (this sandbox has no
        // device to confirm on) -- if a real build ever shows the reported box visibly offset
        // from the actual implement, this assumption is the first place to check.
        if let regionOfInterest { detectRequest.regionOfInterest = regionOfInterest }
        let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: orientation, options: [:])
        // Vision doesn't guarantee these come back sorted by confidence -- taking the max
        // explicitly rather than assuming .first is the best candidate. The bundled model knows
        // 8 classes total (see this class's own header comment); filtering to exactly
        // targetLabel here (not just "any confident detection") is what keeps, say, a barbell
        // call from seeding its tracker off a plate sitting on the same rack, or a med-ball call
        // from seeding off a kettlebell in the background -- every other class's detection is
        // real signal, just not for THIS call.
        guard (try? handler.perform([detectRequest])) != nil,
            let results = detectRequest.results as? [VNRecognizedObjectObservation]
        else { return nil }
        // EVERY DROP GETS COUNTED, INCLUDING THE ONES BEFORE THE FIRST COUNTER.
        //
        // Scott's bench, 2026-09-23: 673 frames, ONE candidate, and the whole set measured off
        // an unsupported wrist. The telemetry could not say whether the plate was out of shot or
        // whether the confidence floor ate it, because everything below minDetectionConfidence
        // was filtered out here, before any counter existed -- a guard that cannot be shown to
        // have fired is a guard nobody can tune, which this file already says about the object
        // lock and was still doing here.
        let ofTargetLabel = results.filter { $0.labels.first?.identifier == targetLabel }
        telemetry.candidatesSeenOfClass += ofTargetLabel.count
        telemetry.candidatesOtherClass += results.count - ofTargetLabel.count
        let allOfThisClass = ofTargetLabel.filter { $0.confidence >= minDetectionConfidence }
        telemetry.candidatesRejectedByConfidence += ofTargetLabel.count - allOfThisClass.count
        seenOfClass = allOfThisClass.map { $0.boundingBox }
        framesSinceSeenOfClass = 0
        // Every candidate this search weighed, passed or refused, into overwatch's per-frame
        // record -- the size and distance gates are replayed against these between takes.
        for candidate in allOfThisClass {
            logFrame(6, box: candidate.boundingBox, confidence: candidate.confidence, body: body)
        }
        if let bestSeen = ofTargetLabel.max(by: { $0.confidence < $1.confidence }) {
            telemetry.bestCandidateConfidence = max(telemetry.bestCandidateConfidence, bestSeen.confidence)
        }
        // OVERWATCH: SIZE AND BOUNDS, ALSO BEFORE THE PICK. A speck the model labelled, or a box
        // the frame edge has cut, is not a candidate -- and if it were allowed to be the most
        // confident one it would win over the real implement. Threshold in grip widths; with no
        // yardstick only the edge rule applies. See AvTrackerArbiter.candidateBoxIsUsable.
        let ofThisClass = allOfThisClass.filter {
            AvTrackerArbiter.candidateBoxIsUsable(
                $0.boundingBox, label: targetLabel, yardstick: body.yardstick,
                frameWidth: body.frameWidth, frameHeight: body.frameHeight
            )
        }
        telemetry.candidatesRejectedBySize += allOfThisClass.count - ofThisClass.count
        // THE FILTER GOES BEFORE THE MAX, AND THE ORDER IS THE ENTIRE POINT.
        //
        // Taking the most confident detection and THEN asking whether it is plausible would
        // throw away a perfectly good second-place detection of the real implement whenever a
        // better-lit duplicate exists somewhere in the room -- which, for the "plate" class in a
        // gym, is most takes. Filtering first means the choice is made among the candidates the
        // athlete could actually be holding, and the most confident of THOSE wins.
        let plausible = ofThisClass.filter { objectIsPlausible($0.boundingBox, body: body) }
        telemetry.candidatesRejectedByWristGate += ofThisClass.count - plausible.count
        if let best = plausible.max(by: { $0.confidence < $1.confidence }) {
            return (best.boundingBox, best.confidence)
        }
        // NOTHING CLEARED THE BAR, SO TAKE THE BEST THING THAT DID NOT. Rule #1 at the top of
        // CLAUDE.md: a wrong number can be calibrated, a refusal cannot. Coming back empty here
        // is how a whole set ends up measured off a 51%-confidence wrist with no second opinion,
        // which is exactly what happened on 2026-09-23 -- and nothing anywhere said the detector
        // had a candidate it chose not to use.
        //
        // The two gates that still bite are kept, because they are the ones with a geometric
        // answer rather than a threshold: a box the frame edge has cut is not a whole object,
        // and a speck is not an implement. Only the CONFIDENCE floor is relaxed, and only when
        // relaxing it is the difference between a reading and none at all.
        //
        // The caller is told the confidence it really has. It is weak evidence, marked as weak,
        // rather than no evidence at all.
        if let fallback = ofTargetLabel
            .filter({
                AvTrackerArbiter.candidateBoxIsUsable(
                    $0.boundingBox, label: targetLabel, yardstick: body.yardstick,
                    frameWidth: body.frameWidth, frameHeight: body.frameHeight
                )
            })
            .filter({ objectIsPlausible($0.boundingBox, body: body) })
            .max(by: { $0.confidence < $1.confidence })
        {
            telemetry.lowConfidenceAccepts += 1
            return (fallback.boundingBox, fallback.confidence)
        }
        return nil
    }

    private func seedTracking(on box: CGRect) {
        sequenceHandler = VNSequenceRequestHandler()
        telemetry.trackersStarted += 1
        let seedObservation = VNDetectedObjectObservation(boundingBox: box)
        let newRequest = VNTrackObjectRequest(detectedObjectObservation: seedObservation)
        newRequest.trackingLevel = .accurate
        trackingRequest = newRequest
        // Fresh acquisition -- recentBoxes restarts clean rather than comparing against
        // whatever a previous, unrelated lock last reported.
        recentBoxes = [box]
        framesSinceReclassify = 0
        // A fresh acquisition is a new object as far as overwatch's motion window is concerned;
        // comparing its first steps against the old lock's would read the re-seed as a jump.
        motionWindow = []
    }
}

// Handheld camera shake corrupts velocity data -- if the coach's hands move
// while filming, that camera movement is mathematically indistinguishable
// from the implement itself moving, showing up as spurious spikes in the
// tracked velocity readout. This measures how much the CAMERA moved (via
// Apple's own VNTranslationalImageRegistrationRequest, comparing each frame's
// background against the clip's first frame -- one steady reference point,
// not frame-to-frame, so small per-step errors can't compound into drift of
// their own), so a caller can later subtract it back out of the implement's
// tracked X/Y. Same "med-ball only for now" scope and same complete-no-op-
// on-failure guarantee as AvCoreMlImplementDetector above -- this is a
// signal to subtract out, never something recording or analysis depends on.
private final class AvCameraStabilizer {
    private var referenceBuffer: CVPixelBuffer?

    func reset() {
        referenceBuffer = nil
    }

    // Cumulative (x, y) drift of this frame's background relative to the
    // clip's first analyzed frame, normalized the same 0-1 way every other
    // coordinate in this file is (divided by the same orientation-corrected
    // frameWidth/frameHeight every caller already has on hand). nil on the
    // very first frame (nothing to compare against yet -- that frame
    // becomes the reference) or if Vision's registration itself fails.
    func drift(
        for pixelBuffer: CVPixelBuffer, orientation: CGImagePropertyOrientation,
        frameWidth: Int, frameHeight: Int
    ) -> (x: Double, y: Double)? {
        guard let reference = referenceBuffer else {
            referenceBuffer = pixelBuffer
            return nil
        }
        guard frameWidth > 0, frameHeight > 0 else { return nil }

        let request = VNTranslationalImageRegistrationRequest(
            targetedCVPixelBuffer: pixelBuffer, orientation: orientation
        )
        let handler = VNImageRequestHandler(cvPixelBuffer: reference, orientation: orientation, options: [:])
        guard (try? handler.perform([request])) != nil,
            let observation = request.results?.first as? VNImageTranslationAlignmentObservation
        else { return nil }

        let transform = observation.alignmentTransform
        return (x: Double(transform.tx) / Double(frameWidth), y: Double(transform.ty) / Double(frameHeight))
    }
}

// Swift port of client/src/lib/implement-tracking.ts's ImplementTracker for the
// AVFoundation + Vision pipeline -- see that file's own header comment for the
// algorithm itself (motion-diff, not object recognition: whatever moves in sync with
// the athlete's own wrist, frame to frame, is what they're holding). One instance
// tracks one hand, same as both existing ports (implement-tracking.ts's own
// ImplementTracker and ArImplementTracker.swift) -- a caller tracking a single
// implement (a thrown medicine ball, not a two-handed bar) uses the left instance
// alone and ignores the right.
//
// Unlike both of those, this reports its result directly in Vision's own normalized,
// bottom-left-origin joint convention (0-1, relative to the oriented frame's own
// width/height) rather than meters or an ARKit world position. There's no real depth
// in this pipeline (see AvBodyTrackingPlugin's own file comment on why), and unlike
// implement-tracking.ts this plugin's caller (the JS bridge) already defers ALL
// pixel-to-meters conversion, for every joint, to pose-tracking.ts's own calibration
// functions, after the fact -- reporting the implement in that identical raw
// convention means it flows through that same existing path with zero new conversion
// code on the JS side, rather than reproducing either existing tracker's own meters
// math. That also makes the state machine itself simpler than both ports it's
// descended from: with no unit conversion to perform, the tracker's own held "lock"
// position IS the reported position, with no separate delta-accumulation
// (implement-tracking.ts) or per-frame unprojection (ArImplementTracker.swift) needed
// to get there.
private final class AvImplementTracker {
    // Untuned starting values, same as both ports this descends from -- there's no
    // camera to tune any of them against in this environment (see
    // implement-tracking.ts's own comment on MOTION_DIFF_THRESHOLD).
    private let motionDiffThreshold = 18
    private let searchRadiusFraction = 0.22
    private let minHotPixels = 6
    private let minWristSpeedPx = 1.0
    private let lockRampFrames = 3.0
    // Was 0.45 (nearly half the frame's shorter side) -- generous enough
    // that a rack post or a spotter's arm well away from the wrist could
    // still register as "plausible" and let a lock wander onto it
    // undetected. Tightened to a value that still covers a
    // kettlebell/med-ball's real offset from the hand without leaving that
    // much room for a lock to drift onto an unrelated object. See
    // implement-tracking.ts's own comment on this same constant -- still a
    // starting point, not tuned against real footage.
    private let maxLockDriftFraction = 0.3
    // How many recent frames' drift-from-wrist ratio to average when
    // scoring a held lock's confidence -- see driftRatioHistory below and
    // implement-tracking.ts's matching DRIFT_HISTORY_WINDOW.
    //
    // FUTURE CALIBRATION NOTE (both this and maxLockDriftFraction above):
    // picked by reasoning, not measured against a real recorded set -- see
    // implement-tracking.ts's matching note for the full reasoning. Once
    // real device testing gives actual numbers to react to, adjust these
    // in SMALL increments first rather than swinging back toward the old
    // looser values -- only jump further if a small nudge clearly isn't
    // enough.
    private let driftHistoryWindow = 5

    struct ColorSignature {
        var r: Double
        var g: Double
        var b: Double
    }

    struct TrackResult {
        // Vision's own normalized [0,1], bottom-left-origin convention -- see this
        // class's own comment for why, and vision-body-landmarks.ts for the bridge
        // that turns this (like every joint) into real pixels and, eventually, meters.
        var x: Double
        var y: Double
        // 0-1, ramping up over lockRampFrames of continuous, unbroken lock -- same
        // meaning as both ports this is descended from.
        var confidence: Double
        var color: ColorSignature?
        // True when this position was NOT found this frame but repeated from the last lock --
        // the implement was stationary, or the frame was frozen. The JS side discounts a held
        // reading rather than counting it as a fresh detection.
        var held: Bool = false
    }

    /// This tracker's own overwatch record: abstentions and unlocks the referee ordered. Read at
    /// the end of analysis into the diagnostic log (the report's objectLock shape belongs to the
    /// CoreML detector; widening it to a second sensor is a schema conversation, not a commit).
    struct Telemetry {
        var framesBodySuspect = 0
        var breaksWristGate = 0
        var framesFrozen = 0
        var summary: String {
            "framesBodySuspect=\(framesBodySuspect) breaksWristGate=\(breaksWristGate) framesFrozen=\(framesFrozen)"
        }
    }
    private(set) var telemetry = Telemetry()

    private var prevLuma: [UInt8]?
    private var prevWidth = 0
    private var prevHeight = 0
    private var prevWristX: Double = 0
    private var prevWristY: Double = 0

    private var lockPixelX: Double?
    private var lockPixelY: Double?
    private var lockStreak: Double = 0
    private var lastColor: ColorSignature?
    // Rolling window of how far each recent frame's tracked point landed
    // from the wrist, as a fraction of maxLockDriftFraction's own limit (0
    // = right on the wrist, 1 = at the edge of what's still allowed as
    // "plausible"). lockStreak alone used to be the only input to
    // confidence, which meant a lock that had wandered to the very edge of
    // plausibility reported the exact same full confidence as one still
    // sitting right on the wrist, as long as both had held for
    // lockRampFrames -- see implement-tracking.ts's matching
    // driftRatioHistory for the full reasoning.
    private var driftRatioHistory: [Double] = []
    // Camera overlord: rolling window of recent REPORTED confidence values (after any
    // suppression already applied), separate from driftRatioHistory -- catches an isolated,
    // extreme dip in an otherwise well-tracked rep (see checkForSuspiciousDip below), not the
    // same signal as drift-from-wrist at all. Same driftHistoryWindow size, no reason for a
    // second window-size constant.
    private var confidenceHistory: [Double] = []

    func reset() {
        prevLuma = nil
        prevWidth = 0
        prevHeight = 0
        telemetry = Telemetry()
        dropLock()
    }

    private func dropLock() {
        lockPixelX = nil
        lockPixelY = nil
        lockStreak = 0
        lastColor = nil
        driftRatioHistory = []
        confidenceHistory = []
    }

    // Average of driftRatioHistory, 0 (perfectly on the wrist) when
    // nothing's been recorded yet -- confidence() below multiplies this in
    // as a proximity factor alongside the existing streak-based ramp.
    private func avgDriftRatio() -> Double {
        guard !driftRatioHistory.isEmpty else { return 0 }
        return driftRatioHistory.reduce(0, +) / Double(driftRatioHistory.count)
    }

    private func confidence() -> Double {
        min(1.0, lockStreak / lockRampFrames) * (1 - avgDriftRatio())
    }

    // Camera overlord, check 1 of 2 -- a lock that's technically "plausible" (within
    // maxLockDriftFraction) but has spent its whole recent history hugging the very edge of
    // that boundary, rather than sitting reasonably close to the wrist, is a suspicious
    // pattern: a real held implement stays reasonably close to the hand frame to frame; a
    // lock that's wandered onto something else nearby (a rack post, a training partner's arm)
    // but just barely stays inside the drift ceiling looks exactly like this, and would
    // otherwise keep climbing toward full confidence via lockStreak alone. Only fires once the
    // rolling window is genuinely full (driftHistoryWindow samples), so a single noisy frame
    // can't trigger it -- this is about a sustained pattern, not one reading. Untuned starting
    // threshold, same "no real footage to calibrate against yet" caveat as every other
    // heuristic constant in this file.
    private let suspiciousDriftThreshold = 0.7

    private func isSuspiciousLock() -> Bool {
        driftRatioHistory.count == driftHistoryWindow && avgDriftRatio() > suspiciousDriftThreshold
    }

    // Camera overlord, check 2 of 2 -- an isolated, extreme confidence dip in the middle of an
    // otherwise well-tracked rep is much more likely a single bad frame (motion blur, a
    // momentary occlusion) than a genuine change in tracking quality; reporting it as-is would
    // read as a real, wrong number rather than the noise it almost certainly is. Compares
    // against the PRE-this-frame rolling average specifically so a real anomaly can't drag
    // down its own baseline before being judged against it -- caller is responsible for
    // pushing `current` into confidenceHistory only AFTER calling this. Requires the recent
    // trend to have been reasonably good before this fires at all -- a rep that's already
    // tracking poorly throughout doesn't get a "dip" flagged on top of already-low numbers,
    // since there's no established good baseline to compare against. Untuned starting
    // thresholds, same caveat as every other heuristic constant in this file.
    private let minHistoryForDipCheck = 3
    private let dipRecentAvgFloor = 0.5
    private let dipRatioThreshold = 0.3

    private func isSuspiciousDip(current: Double) -> Bool {
        guard confidenceHistory.count >= minHistoryForDipCheck else { return false }
        let recentAvg = confidenceHistory.reduce(0, +) / Double(confidenceHistory.count)
        return recentAvg > dipRecentAvgFloor && current < recentAvg * dipRatioThreshold
    }

    // Pushes into confidenceHistory and applies the fixed window size -- the one place both
    // callers of confidenceHistory.append should go through, so the window-size bookkeeping
    // can't drift out of sync between them.
    private func recordConfidence(_ value: Double) {
        confidenceHistory.append(value)
        if confidenceHistory.count > driftHistoryWindow { confidenceHistory.removeFirst() }
    }

    // Same escape hatch as both ports this descends from -- a caller-side fusion
    // (av-bar-tracker-dialog.tsx) that decides this frame's reported point disagreed
    // with the wrist by more than any real implement plausibly could calls this to
    // force a clean reacquisition next frame instead of continuing to dead-reckon from
    // a position just flagged as wrong.
    func rejectLock() {
        dropLock()
    }

    // rgba/luma: the current frame's downscaled working-resolution buffers (see
    // AvBodyTrackingPlugin.extractWorkingFrame), row-major, top-left origin,
    // width*height (luma) / width*height*4 (rgba). wristX/wristY: the tracked wrist
    // joint (or wrist midpoint for a two-handed grip), already converted into this
    // SAME working-resolution top-left-origin pixel space -- centers the search
    // window, and, on a fresh acquisition, seeds the lock directly (this class has no
    // separate "world" position to seed, unlike both ports it's descended from, so
    // seeding just means starting the search there). Only ever called on a frame where
    // the wrist joint was itself confidently detected, matching bar-tracker-dialog.tsx
    // and ar-bar-tracker-dialog.tsx's own existing precedent of never calling track()
    // on a frame with no wrist reading.
    //
    // `overwatch` is the frame-level referee's verdict (see AvOverwatch): this tracker used to run
    // outside arbitration entirely, and now answers to it exactly as the CoreML detector does --
    // same asymmetry, a suspect BODY is an abstention and a suspect OBJECT drops the lock.
    func track(
        rgba: [UInt8],
        luma: [UInt8],
        width: Int,
        height: Int,
        wristX: Double,
        wristY: Double,
        overwatch: AvOverwatch.FrameVerdict
    ) -> TrackResult? {
        // THE BODY IS CHECKED FIRST, before any state moves. A jumped wrist is exactly what this
        // tracker's search window is centred on, so a frame seeded on it would lock onto whatever
        // happens to be where the wrist is not. Frame skipped, lock left alone, nothing reported.
        if overwatch.body.overwatchBodySuspect {
            telemetry.framesBodySuspect += 1
            return nil
        }
        // A FROZEN FRAME advances nothing (overwatch): no streak, no new motion, no re-seed. A
        // held lock is repeated, flagged HELD.
        if overwatch.body.frozen {
            telemetry.framesFrozen += 1
            if let lx = lockPixelX, let ly = lockPixelY {
                return TrackResult(
                    x: lx / Double(width),
                    y: 1.0 - (ly / Double(height)),
                    confidence: confidence(),
                    color: lastColor,
                    held: true
                )
            }
            return nil
        }

        let previousWristX = prevWristX
        let previousWristY = prevWristY
        prevWristX = wristX
        prevWristY = wristY

        guard let prev = prevLuma, prevWidth == width, prevHeight == height else {
            prevLuma = luma
            prevWidth = width
            prevHeight = height
            dropLock()
            return nil
        }
        prevLuma = luma
        prevWidth = width
        prevHeight = height

        let wristSpeed = hypot(wristX - previousWristX, wristY - previousWristY)
        if wristSpeed < minWristSpeedPx {
            // A stationary implement (top of a squat, a paused bench press) hasn't
            // moved -- nothing new to search for, but no reason to believe an
            // already-held lock is suddenly wrong. Same "hold, don't drop" reasoning
            // as both ports this descends from.
            if let lx = lockPixelX, let ly = lockPixelY {
                // Dead-reckoned from the last lock, not found this frame: reported HELD.
                return TrackResult(
                    x: lx / Double(width),
                    y: 1.0 - (ly / Double(height)),
                    confidence: confidence(),
                    color: lastColor,
                    held: true
                )
            }
            return nil
        }

        let maxDrift = maxLockDriftFraction * Double(min(width, height))
        let hasPlausibleLock: Bool
        if let lx = lockPixelX, let ly = lockPixelY {
            hasPlausibleLock = hypot(lx - wristX, ly - wristY) < maxDrift
        } else {
            hasPlausibleLock = false
        }
        let searchX = hasPlausibleLock ? lockPixelX! : wristX
        let searchY = hasPlausibleLock ? lockPixelY! : wristY

        guard let centroid = AvImplementTracker.findMotionCentroid(
            curr: luma,
            prev: prev,
            width: width,
            height: height,
            centerX: searchX,
            centerY: searchY,
            searchRadiusFraction: searchRadiusFraction,
            motionDiffThreshold: motionDiffThreshold,
            minHotPixels: minHotPixels
        ) else {
            dropLock()
            return nil
        }

        // OVERWATCH: the same arbitration the CoreML detector runs on its lock, on this frame's
        // centroid, in the same grip-width units. The body half was ruled on above and cannot
        // reach breakLock here; an OBJECT fault (a centroid nowhere near the hands, measured in
        // the athlete's own grip widths rather than maxLockDriftFraction's working-frame
        // fraction) drops the lock so the next frame reacquires instead of dead-reckoning on.
        let call = AvTrackerArbiter.arbitrate(
            objectCenter: (x: centroid.x / Double(width), y: 1.0 - (centroid.y / Double(height))),
            anchor: overwatch.body.anchor,
            yardstick: overwatch.body.yardstick,
            recentYardstickPx: overwatch.recentYardstickPx,
            frameWidth: overwatch.body.frameWidth,
            frameHeight: overwatch.body.frameHeight
        )
        if call.breakLock {
            telemetry.breaksWristGate += 1
            dropLock()
            return nil
        }

        lockPixelX = centroid.x
        lockPixelY = centroid.y
        lockStreak = hasPlausibleLock ? lockStreak + 1 : 1
        lastColor = AvImplementTracker.sampleColor(rgba: rgba, width: width, height: height, x: centroid.x, y: centroid.y)

        // How far THIS frame's freshly-found point landed from the wrist,
        // against the same maxDrift the plausibility check above uses --
        // pushed into the rolling window before reading it back out in
        // confidence() below, so this frame's own reading is already
        // counted in its own score.
        let driftRatio = min(1.0, hypot(centroid.x - wristX, centroid.y - wristY) / maxDrift)
        driftRatioHistory.append(driftRatio)
        if driftRatioHistory.count > driftHistoryWindow { driftRatioHistory.removeFirst() }

        // Camera overlord check 1: a lock that's spent its whole recent history hugging the
        // edge of plausibility, rather than sitting near the wrist, is more likely wandered
        // onto the wrong object than a real held implement -- force a fresh reacquisition
        // instead of reporting a confidently-climbing number on it.
        if isSuspiciousLock() {
            dropLock()
            return nil
        }

        let rawConfidence = confidence()

        // Camera overlord check 2: an isolated, extreme dip against an otherwise-good recent
        // trend reads as a single bad frame, not a real change in tracking quality -- checked
        // against history BEFORE this frame's own reading is recorded into it, so the dip
        // can't skew its own baseline.
        if isSuspiciousDip(current: rawConfidence) {
            recordConfidence(rawConfidence)
            return nil
        }
        recordConfidence(rawConfidence)

        return TrackResult(
            x: centroid.x / Double(width),
            y: 1.0 - (centroid.y / Double(height)),
            confidence: rawConfidence,
            color: lastColor
        )
    }

    // Direct port of implement-tracking.ts's own findMotionCentroid -- see that file's
    // comment for the reasoning behind each constant. Scans every pixel in the search
    // window, not strided (unlike ArImplementTracker.swift's full-sensor-resolution
    // version) -- this already runs against the same ~160px-max working resolution the
    // JS version does, so a full scan is just as cheap here.
    private static func findMotionCentroid(
        curr: [UInt8],
        prev: [UInt8],
        width: Int,
        height: Int,
        centerX: Double,
        centerY: Double,
        searchRadiusFraction: Double,
        motionDiffThreshold: Int,
        minHotPixels: Int
    ) -> (x: Double, y: Double)? {
        let radius = max(6.0, (searchRadiusFraction * Double(min(width, height))).rounded())
        let left = max(0, Int((centerX - radius).rounded()))
        let right = min(width, Int((centerX + radius).rounded()))
        let top = max(0, Int((centerY - radius).rounded()))
        let bottom = min(height, Int((centerY + radius).rounded()))
        guard left < right, top < bottom else { return nil }

        var sumX = 0.0
        var sumY = 0.0
        var hotCount = 0
        var y = top
        while y < bottom {
            let rowOffset = y * width
            var x = left
            while x < right {
                let idx = rowOffset + x
                let diff = abs(Int(curr[idx]) - Int(prev[idx]))
                if diff >= motionDiffThreshold {
                    sumX += Double(x)
                    sumY += Double(y)
                    hotCount += 1
                }
                x += 1
            }
            y += 1
        }
        guard hotCount >= minHotPixels else { return nil }
        return (x: sumX / Double(hotCount), y: sumY / Double(hotCount))
    }

    // Average RGB in a small neighborhood around the found centroid, for
    // implement-appearance-memory.ts's existing corroboration feature -- same
    // reasoning as implement-tracking.ts's own sampleAverageColor (a few-pixel average
    // is stable without smearing across the implement's actual edge; a single pixel is
    // too noisy).
    private static func sampleColor(rgba: [UInt8], width: Int, height: Int, x: Double, y: Double) -> ColorSignature? {
        let radius = 2
        let cx = Int(x.rounded())
        let cy = Int(y.rounded())
        let left = max(0, cx - radius)
        let right = min(width, cx + radius + 1)
        let top = max(0, cy - radius)
        let bottom = min(height, cy + radius + 1)
        guard left < right, top < bottom else { return nil }

        var r = 0.0
        var g = 0.0
        var b = 0.0
        var count = 0
        var sy = top
        while sy < bottom {
            var sx = left
            while sx < right {
                let idx = (sy * width + sx) * 4
                r += Double(rgba[idx])
                g += Double(rgba[idx + 1])
                b += Double(rgba[idx + 2])
                count += 1
                sx += 1
            }
            sy += 1
        }
        guard count > 0 else { return nil }
        return ColorSignature(r: r / Double(count), g: g / Double(count), b: b / Double(count))
    }
}

// THE FOURTH CAMERA SYSTEM: LIDAR, READ AS THE FLOOR (2026-11-24).
//
// Scott: "lets add the 4th camera system, let ai overwatch make sure its not 'taking control' and
// not blocking anything, rule one." The camera opens on 0.5x and Apple's LiDAR depth camera pairs
// with the 1x camera only, so LiDAR does not watch the set. It answers ONE question the moment
// Record is pressed, with the phone already on its tripod: how high is the lens above the floor?
// About a second of depth frames, each turned into 3D points with the depth camera's own
// intrinsics, each point projected onto gravity; the floor is the far end of that distribution.
// The client (lidar-floor-ruler.ts) then turns that height plus the tilt and the athlete's ankles
// into a distance and a ruler on whatever lens filmed the take.
//
// NEVER A BLOCK (Rule #1): no LiDAR, no depth frames, no floor in view, or the scan running past
// its timeout all end the same way -- the completion fires with nil and a reason, the main
// session starts again, and the take records exactly as it would have without this class.
// NEVER A LEADER (Rule #3): the height it reports is one input to one ruler that votes as a peer.
//
// Native-sensor frame for the BACK camera, which delivers buffers in its native landscape-right
// orientation: image x right = device -y, image y down = device -x, lens forward = device -z.
// So gravity in the camera frame is (-g.y, -g.x, -g.z).
private final class AvLidarFloorScan: NSObject, AVCaptureDepthDataOutputDelegate {
    struct Result {
        let cameraHeightM: Double
        let floorShare: Double
        let spreadM: Double
        let frames: Int
    }

    /// THE DEPTH PICTURE OF THE SCENE (2026-11-30). Scott: "build the lidar depth on the body for
    /// the bench". The floor reading needs a point of known height on the athlete (feet, or the
    /// head on an upright lift); a bench press filmed with the feet hidden has neither. The scan
    /// already looks at the whole scene for a second at Record, with the athlete behind the phone
    /// pressing the button: the bench, the rack and the bar are all in it. So the same depth
    /// frames are also kept as a coarse grid of distances, turned upright to match the video, and
    /// the client reads the distance at the place the athlete's body later occupies
    /// (lidar-scene-ruler.ts). Row-major, top row first; 0 where no frame had a valid depth.
    /// `tanHalfAcross` / `tanHalfDown` are the tangents of half the depth camera's field of view
    /// along the upright picture's width and height, so a pixel of ANY lens can be matched to a
    /// cell by its angle. It measures and decides nothing (Rule #1, Rule #3).
    struct Scene {
        let cols: Int
        let rows: Int
        let depthsM: [Double]
        let tanHalfAcross: Double
        let tanHalfDown: Double
        let frames: Int
    }

    /// Set before `completion` is called; nil when no depth frame arrived.
    private(set) var scene: Scene?

    static var isAvailable: Bool {
        if #available(iOS 15.4, *) {
            return AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) != nil
        }
        return false
    }

    private let session = AVCaptureSession()
    private let depthOutput = AVCaptureDepthDataOutput()
    private let videoOutput = AVCaptureVideoDataOutput()
    private let queue = DispatchQueue(label: "forge.lidarFloorScan")
    private let motion: CMMotionManager
    private var heights: [Double] = []
    private var shares: [Double] = []
    private var spreads: [Double] = []
    private var finished = false
    private var completion: ((Result?, String) -> Void)?
    private var fallbackFovDeg: Double?
    /// WHY A SCAN FOUND NO FLOOR (2026-12-29). On 2026-12-28 six of twelve takes ended with no
    /// floor reading and the export could not say why. Every depth frame the scan was handed is
    /// counted by what became of it, with the best floor share any frame showed. Records only.
    private var countFrames = 0
    private var countNoGravity = 0
    private var countNoIntrinsics = 0
    private var countFewDepthPoints = 0
    private var countThinFloor = 0
    private var countHeightOutOfRange = 0
    private var bestFloorShare = 0.0
    private var lastValidDepthShare = 0.0
    private var lastFloorCandidateM = 0.0
    var counts: [String: Any] {
        return [
            "depthFrames": countFrames,
            "noGravity": countNoGravity,
            "noIntrinsics": countNoIntrinsics,
            "fewDepthPoints": countFewDepthPoints,
            "thinFloor": countThinFloor,
            "heightOutOfRange": countHeightOutOfRange,
            "accepted": heights.count,
            "bestFloorShare": (bestFloorShare * 1000).rounded() / 1000,
            "validDepthShare": (lastValidDepthShare * 1000).rounded() / 1000,
            "lowestSurfaceBelowLensM": (lastFloorCandidateM * 1000).rounded() / 1000,
            "minFloorShare": AvLidarFloorScan.minFloorShare,
        ]
    }
    /// Whether the video is filmed upright in portrait (the depth map arrives in the sensor's
    /// own landscape and is turned to match).
    private let portrait: Bool
    /// Per cell of the sensor-orientation grid, one median depth per frame.
    private var sceneSamples: [[Float]] = Array(repeating: [], count: AvLidarFloorScan.sceneNativeCols * AvLidarFloorScan.sceneNativeRows)
    private var sceneFrames = 0
    private var sceneTanHalfWidth = 0.0
    private var sceneTanHalfHeight = 0.0
    private static let sceneNativeCols = 32
    private static let sceneNativeRows = 24

    /// Readings needed before the scan stops early; the timeout ends it otherwise.
    private static let wantedFrames = 8
    /// Every Nth depth pixel along each axis -- a 256x192 map at 4 is ~3,000 points a frame.
    private static let pixelStride = 4
    private static let minDepthM: Float = 0.2
    private static let maxDepthM: Float = 5.5
    private static let minFloorShare = 0.05
    private static let minCameraHeightM = 0.02
    private static let maxCameraHeightM = 3.0

    init(motion: CMMotionManager, portrait: Bool) {
        self.motion = motion
        self.portrait = portrait
        super.init()
    }

    /// Runs the scan and calls `completion` exactly once, on the scan's own queue, after its
    /// session has stopped -- so the caller may start the main session from the callback.
    func run(timeout: TimeInterval, completion: @escaping (Result?, String) -> Void) {
        queue.async {
            self.completion = completion
            guard #available(iOS 15.4, *),
                  let device = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) else {
                self.finish(nil, "no LiDAR on this phone")
                return
            }
            let format = device.formats.last(where: { fmt in
                fmt.supportedDepthDataFormats.contains(where: {
                    CMFormatDescriptionGetMediaSubType($0.formatDescription) == kCVPixelFormatType_DepthFloat32
                })
            })
            guard let format = format,
                  let depthFormat = format.supportedDepthDataFormats.first(where: {
                      CMFormatDescriptionGetMediaSubType($0.formatDescription) == kCVPixelFormatType_DepthFloat32
                  }) else {
                self.finish(nil, "no float depth format")
                return
            }
            self.fallbackFovDeg = Double(format.videoFieldOfView)
            do {
                self.session.beginConfiguration()
                let input = try AVCaptureDeviceInput(device: device)
                guard self.session.canAddInput(input) else {
                    self.session.commitConfiguration()
                    self.finish(nil, "cannot add LiDAR input")
                    return
                }
                self.session.addInput(input)
                if self.session.canAddOutput(self.videoOutput) { self.session.addOutput(self.videoOutput) }
                guard self.session.canAddOutput(self.depthOutput) else {
                    self.session.commitConfiguration()
                    self.finish(nil, "cannot add depth output")
                    return
                }
                self.session.addOutput(self.depthOutput)
                self.depthOutput.isFilteringEnabled = true
                self.depthOutput.setDelegate(self, callbackQueue: self.queue)
                try device.lockForConfiguration()
                device.activeFormat = format
                device.activeDepthDataFormat = depthFormat
                device.unlockForConfiguration()
                self.session.commitConfiguration()
            } catch {
                self.session.commitConfiguration()
                self.finish(nil, "LiDAR setup failed: \(error.localizedDescription)")
                return
            }
            if self.motion.isDeviceMotionAvailable && !self.motion.isDeviceMotionActive {
                self.motion.deviceMotionUpdateInterval = 0.05
                self.motion.startDeviceMotionUpdates()
            }
            self.session.startRunning()
            self.queue.asyncAfter(deadline: .now() + timeout) {
                self.finish(nil, "timed out after \(self.heights.count) floor reading(s)")
            }
        }
    }

    func depthDataOutput(
        _ output: AVCaptureDepthDataOutput,
        didOutput depthData: AVDepthData,
        timestamp: CMTime,
        connection: AVCaptureConnection
    ) {
        guard !finished else { return }
        countFrames += 1
        guard let g = motion.deviceMotion?.gravity else { countNoGravity += 1; return }
        // Image x right = device -y, image y down = device -x, lens forward = device -z. The y term
        // was +g.x until 2026-11-30, which is not a rotation of the device's axes (its determinant
        // is -1); with the phone upright g.x is near zero, so only a rolled phone read differently.
        // Not yet confirmed on a rolled phone.
        let gx = -g.y, gy = -g.x, gz = -g.z
        let gNorm = (gx * gx + gy * gy + gz * gz).squareRoot()
        guard gNorm > 0.5 else { countNoGravity += 1; return }
        let depth = depthData.depthDataType == kCVPixelFormatType_DepthFloat32
            ? depthData : depthData.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
        let map = depth.depthDataMap
        CVPixelBufferLockBaseAddress(map, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
        let width = CVPixelBufferGetWidth(map)
        let height = CVPixelBufferGetHeight(map)
        let rowBytes = CVPixelBufferGetBytesPerRow(map)
        guard let base = CVPixelBufferGetBaseAddress(map), width > 0, height > 0 else { return }
        // Intrinsics in the depth map's own pixels: the calibration's matrix rescaled from its
        // reference size, or a pinhole from the format's field of view when there is none.
        var fx: Double, fy: Double, cx: Double, cy: Double
        if let cal = depth.cameraCalibrationData {
            let k = cal.intrinsicMatrix
            let ref = cal.intrinsicMatrixReferenceDimensions
            let sx = Double(width) / Double(ref.width), sy = Double(height) / Double(ref.height)
            fx = Double(k.columns.0.x) * sx; fy = Double(k.columns.1.y) * sy
            cx = Double(k.columns.2.x) * sx; cy = Double(k.columns.2.y) * sy
        } else if let fov = fallbackFovDeg, fov > 1 {
            fx = (Double(width) / 2) / tan(fov * .pi / 360); fy = fx
            cx = Double(width) / 2; cy = Double(height) / 2
        } else {
            countNoIntrinsics += 1
            return
        }
        accumulateScene(base: base, width: width, height: height, rowBytes: rowBytes, fx: fx, fy: fy)
        var below: [Double] = []
        below.reserveCapacity((width / Self.pixelStride) * (height / Self.pixelStride))
        for v in stride(from: 0, to: height, by: Self.pixelStride) {
            let row = base.advanced(by: v * rowBytes).assumingMemoryBound(to: Float32.self)
            for u in stride(from: 0, to: width, by: Self.pixelStride) {
                let z = row[u]
                guard z.isFinite, z >= Self.minDepthM, z <= Self.maxDepthM else { continue }
                let zd = Double(z)
                let x = (Double(u) - cx) * zd / fx
                let y = (Double(v) - cy) * zd / fy
                below.append((x * gx + y * gy + zd * gz) / gNorm)
            }
        }
        let sampled = max(1, (width / Self.pixelStride) * (height / Self.pixelStride))
        lastValidDepthShare = Double(below.count) / Double(sampled)
        guard below.count > 100 else { countFewDepthPoints += 1; return }
        below.sort()
        // The floor is the lowest flat surface in view: the far end of "how far below the lens".
        let candidate = below[Int(Double(below.count - 1) * 0.98)]
        let floorPts = below.filter { $0 >= candidate - 0.06 && $0 <= candidate + 0.03 }
        let share = Double(floorPts.count) / Double(below.count)
        lastFloorCandidateM = candidate
        if share > bestFloorShare { bestFloorShare = share }
        guard share >= Self.minFloorShare, !floorPts.isEmpty else { countThinFloor += 1; return }
        let mid = floorPts[floorPts.count / 2]
        guard mid >= Self.minCameraHeightM, mid <= Self.maxCameraHeightM else { countHeightOutOfRange += 1; return }
        let q1 = floorPts[floorPts.count / 4], q3 = floorPts[(floorPts.count * 3) / 4]
        heights.append(mid)
        shares.append(share)
        spreads.append(q3 - q1)
        if heights.count >= Self.wantedFrames { finishWithReadings() }
    }

    /// One frame's median depth per grid cell. Runs before the floor maths so a frame that shows
    /// no floor still adds to the scene.
    private func accumulateScene(base: UnsafeMutableRawPointer, width: Int, height: Int, rowBytes: Int, fx: Double, fy: Double) {
        let cols = Self.sceneNativeCols, rows = Self.sceneNativeRows
        guard width >= cols, height >= rows, fx > 0, fy > 0 else { return }
        sceneTanHalfWidth = (Double(width) / 2) / fx
        sceneTanHalfHeight = (Double(height) / 2) / fy
        var cells: [[Float]] = Array(repeating: [], count: cols * rows)
        for v in stride(from: 0, to: height, by: 2) {
            let row = base.advanced(by: v * rowBytes).assumingMemoryBound(to: Float32.self)
            let r = min(rows - 1, v * rows / height)
            for u in stride(from: 0, to: width, by: 2) {
                let z = row[u]
                guard z.isFinite, z >= Self.minDepthM, z <= Self.maxDepthM else { continue }
                cells[r * cols + min(cols - 1, u * cols / width)].append(z)
            }
        }
        for i in 0..<cells.count where !cells[i].isEmpty {
            let sorted = cells[i].sorted()
            sceneSamples[i].append(sorted[sorted.count / 2])
        }
        sceneFrames += 1
    }

    /// The grid as the upright video sees it. In portrait the upright picture is the sensor's
    /// landscape turned a quarter turn clockwise: upright (x, y) is sensor (y, 1 - x).
    private func buildScene() -> Scene? {
        guard sceneFrames > 0 else { return nil }
        let nCols = Self.sceneNativeCols, nRows = Self.sceneNativeRows
        let native: [Double] = sceneSamples.map { samples in
            guard !samples.isEmpty else { return 0 }
            let sorted = samples.sorted()
            return Double(sorted[sorted.count / 2])
        }
        guard portrait else {
            return Scene(cols: nCols, rows: nRows, depthsM: native,
                         tanHalfAcross: sceneTanHalfWidth, tanHalfDown: sceneTanHalfHeight, frames: sceneFrames)
        }
        var upright: [Double] = []
        upright.reserveCapacity(nCols * nRows)
        for r in 0..<nCols {
            for c in 0..<nRows {
                upright.append(native[(nRows - 1 - c) * nCols + r])
            }
        }
        return Scene(cols: nRows, rows: nCols, depthsM: upright,
                     tanHalfAcross: sceneTanHalfHeight, tanHalfDown: sceneTanHalfWidth, frames: sceneFrames)
    }

    private func finishWithReadings() {
        guard !heights.isEmpty else {
            finish(nil, "no floor seen")
            return
        }
        func median(_ a: [Double]) -> Double { let s = a.sorted(); return s[s.count / 2] }
        finish(Result(
            cameraHeightM: median(heights),
            floorShare: median(shares),
            spreadM: median(spreads),
            frames: heights.count
        ), "ok")
    }

    /// Always on `queue`. Stops the scan's session BEFORE handing back, so the camera is free.
    private func finish(_ result: Result?, _ note: String) {
        guard !finished else { return }
        // A timeout with some readings still has an answer: use what was seen.
        if result == nil && !heights.isEmpty && note.hasPrefix("timed out") {
            finishWithReadings()
            return
        }
        finished = true
        scene = buildScene()
        depthOutput.setDelegate(nil, callbackQueue: nil)
        if session.isRunning { session.stopRunning() }
        let done = completion
        completion = nil
        done?(result, note)
    }
}

// DEPTH THROUGH THE WHOLE TAKE (2026-12-22). Scott: "Why don't we get depth? We can't track the
// bars depth on object and the wrist depth on body detectors? And I want both" / "Build depth and
// put it in". Until now LiDAR was read for one second before filming (AvLidarFloorScan). When the
// caller asks (`depthEveryFrame`, 1x only), the take is filmed on the LiDAR camera itself, which is
// the 1x sensor with depth beside it, at 60 frames a second (this phone gives no depth at 120),
// and every frame the live analysis reads also reads the distance at each wrist, each ankle and
// the object's box. It records and decides nothing (Rule #1, Rule #3): the client writes the
// scale these distances give beside the scale that shipped. Every step is behind its own check,
// and a failure leaves the camera filming as it would have without depth.
// Uncompiled when written and not run on a phone.
private final class AvDepthThroughTake: NSObject, AVCaptureDepthDataOutputDelegate {
    let output = AVCaptureDepthDataOutput()
    private let queue = DispatchQueue(label: "forge.depthThroughTake")
    private let lock = NSLock()
    /// The newest depth picture, metres, row-major in the sensor's own layout.
    private var latest: [Float32] = []
    private var latestWidth = 0
    private var latestHeight = 0
    private var latestSeconds = 0.0
    private var tanHalfWidth = 0.0
    private var tanHalfHeight = 0.0
    private var depthFrames = 0
    /// Whether the video is upright in portrait (the depth map stays in the sensor's landscape).
    var portrait = true
    /// The depth format chosen at set-up, so a floor scan that borrows the sensor can put it back.
    var depthFormat: AVCaptureDevice.Format?
    var videoFormat: AVCaptureDevice.Format?
    var setUpNote = "ok"

    private var recording = false
    private var times: [Double] = []
    private var ages: [Double] = []
    private var series: [String: [Double]] = [:]
    private static let names = ["leftWrist", "rightWrist", "leftAnkle", "rightAnkle", "leftShoulder", "rightShoulder", "leftHip", "rightHip", "object"]
    private static let maxSamples = 4000
    private static let minDepthM: Float32 = 0.2
    private static let maxDepthM: Float32 = 8.0

    func attach() { output.setDelegate(self, callbackQueue: queue) }
    func detach() { output.setDelegate(nil, callbackQueue: nil) }

    func depthDataOutput(
        _ output: AVCaptureDepthDataOutput,
        didOutput depthData: AVDepthData,
        timestamp: CMTime,
        connection: AVCaptureConnection
    ) {
        let depth = depthData.depthDataType == kCVPixelFormatType_DepthFloat32
            ? depthData : depthData.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
        let map = depth.depthDataMap
        CVPixelBufferLockBaseAddress(map, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
        let width = CVPixelBufferGetWidth(map)
        let height = CVPixelBufferGetHeight(map)
        let rowBytes = CVPixelBufferGetBytesPerRow(map)
        guard let base = CVPixelBufferGetBaseAddress(map), width > 0, height > 0 else { return }
        var copy = [Float32](repeating: 0, count: width * height)
        for v in 0..<height {
            let row = base.advanced(by: v * rowBytes).assumingMemoryBound(to: Float32.self)
            for u in 0..<width { copy[v * width + u] = row[u] }
        }
        var thw = 0.0, thh = 0.0
        if let cal = depth.cameraCalibrationData {
            let k = cal.intrinsicMatrix
            let ref = cal.intrinsicMatrixReferenceDimensions
            if k.columns.0.x > 0, k.columns.1.y > 0 {
                thw = (Double(ref.width) / 2) / Double(k.columns.0.x)
                thh = (Double(ref.height) / 2) / Double(k.columns.1.y)
            }
        }
        lock.lock()
        latest = copy
        latestWidth = width
        latestHeight = height
        latestSeconds = CMTimeGetSeconds(timestamp)
        if thw > 0 { tanHalfWidth = thw; tanHalfHeight = thh }
        depthFrames += 1
        lock.unlock()
    }

    func beginTake() {
        lock.lock()
        recording = true
        times = []
        ages = []
        series = [:]
        depthFrames = 0
        lock.unlock()
    }

    /// The median valid depth in a small patch around a point of the UPRIGHT picture
    /// (x right, y down, both 0-1), or -1. Caller holds the lock.
    private func depthAt(x: Double, yDown: Double, halfPatch: Int) -> Double {
        guard latestWidth > 0, latestHeight > 0, x >= 0, x <= 1, yDown >= 0, yDown <= 1 else { return -1 }
        // In portrait the upright picture is the sensor's landscape turned a quarter turn:
        // upright (x, y) is sensor (y, 1 - x). Same rule as AvLidarFloorScan.buildScene.
        let u = portrait ? yDown : x
        let v = portrait ? 1 - x : yDown
        let cu = min(latestWidth - 1, max(0, Int(u * Double(latestWidth))))
        let cv = min(latestHeight - 1, max(0, Int(v * Double(latestHeight))))
        var values: [Float32] = []
        for dv in -halfPatch...halfPatch {
            let pv = cv + dv
            if pv < 0 || pv >= latestHeight { continue }
            for du in -halfPatch...halfPatch {
                let pu = cu + du
                if pu < 0 || pu >= latestWidth { continue }
                let z = latest[pv * latestWidth + pu]
                if z.isFinite && z >= Self.minDepthM && z <= Self.maxDepthM { values.append(z) }
            }
        }
        guard values.count >= 3 else { return -1 }
        values.sort()
        return Double(values[values.count / 2])
    }

    /// One analysed frame: read the distance at each named joint and at the object's box.
    /// `frame` is the dictionary processFrame hands the client (Vision's bottom-left origin).
    func record(frame: [String: Any], presentationSeconds: Double) {
        lock.lock()
        defer { lock.unlock() }
        guard recording, latestWidth > 0, times.count < Self.maxSamples else { return }
        var row: [String: Double] = [:]
        if let joints = frame["joints"] as? [[String: Any]] {
            for joint in joints {
                guard let name = joint["name"] as? String, Self.names.contains(name),
                      let x = joint["x"] as? Double, let y = joint["y"] as? Double else { continue }
                row[name] = depthAt(x: x, yDown: 1 - y, halfPatch: 2)
            }
        }
        if let box = frame["coreMlImplement"] as? [String: Any],
           let x = box["x"] as? Double, let y = box["y"] as? Double {
            row["object"] = depthAt(x: x, yDown: 1 - y, halfPatch: 3)
        }
        times.append((frame["timestamp"] as? Double) ?? presentationSeconds)
        ages.append(presentationSeconds - latestSeconds)
        for name in Self.names {
            let value = row[name] ?? -1
            series[name, default: []].append((value * 1000).rounded() / 1000)
        }
    }

    /// What the take recorded, and stops recording. Nil when no sample was taken.
    func endTake() -> [String: Any]? {
        lock.lock()
        defer { lock.unlock() }
        recording = false
        var out: [String: Any] = [
            "depthFrames": depthFrames,
            "samples": times.count,
            "mapWidth": latestWidth,
            "mapHeight": latestHeight,
            "portrait": portrait,
            "note": setUpNote,
        ]
        if tanHalfWidth > 0 {
            // Along the upright picture's width and height, as AvLidarFloorScan.Scene gives them.
            out["tanHalfAcross"] = portrait ? tanHalfHeight : tanHalfWidth
            out["tanHalfDown"] = portrait ? tanHalfWidth : tanHalfHeight
        }
        if !times.isEmpty {
            out["t"] = times.map { ($0 * 1000).rounded() / 1000 }
            out["ageS"] = ages.map { ($0 * 1000).rounded() / 1000 }
            for name in Self.names {
                if let values = series[name], values.contains(where: { $0 > 0 }) { out[name] = values }
            }
        }
        return out
    }
}

// THE 0.5x-WITH-LiDAR TEST (2026-12-15). Scott: "Apple has two cameras already and the 1x is
// already off, so why couldn't when I hit record we film in 1x and .5x simultaneously" /
// "technically 3" / "Yes build the test but queue it". LiDAR pairs with the 1x sensor only, so a
// 0.5x take gets no LiDAR during the lift. AVCaptureMultiCamSession can run two cameras at once on
// some iPhones, and whether THIS phone can run the ultra-wide beside the LiDAR camera is a fact of
// the hardware nobody here can read without the phone. This answers it on the phone:
//   1. what the phone says it supports (no session needed), every take;
//   2. once per app launch, a one-second live try of ultra-wide video plus LiDAR depth together,
//      run inside the pause the floor scan already makes at Record, counting the frames each one
//      delivered.
// It measures and decides nothing (Rule #1, Rule #3): every path ends with the recording started
// exactly as before, and every AVFoundation call is behind its canAdd check, so a refusal is a
// recorded sentence and never a crash.
private final class AvMultiCamProbe: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureDepthDataOutputDelegate {
    /// The live try runs once per app launch; every later take carries the same answer.
    static var liveResult: [String: Any]?
    private static var cachedCapabilities: [String: Any]?

    private static let liveSeconds: TimeInterval = 1.0
    private static let startupWaitSeconds: TimeInterval = 1.5

    private let queue = DispatchQueue(label: "forge.multiCamProbe")
    private let lock = NSLock()
    private var videoFrames = 0
    private var depthFrames = 0
    private var firstVideoT: Double?
    private var lastVideoT: Double?
    private var firstDepthT: Double?
    private var lastDepthT: Double?
    private var depthWidth = 0
    private var depthHeight = 0

    private static func shortName(_ type: AVCaptureDevice.DeviceType) -> String {
        if type == .builtInUltraWideCamera { return "ultraWide" }
        if type == .builtInWideAngleCamera { return "wide" }
        if type == .builtInTelephotoCamera { return "telephoto" }
        if #available(iOS 15.4, *), type == .builtInLiDARDepthCamera { return "lidar" }
        return type.rawValue
    }

    private static var deviceTypes: [AVCaptureDevice.DeviceType] {
        var types: [AVCaptureDevice.DeviceType] = [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera]
        if #available(iOS 15.4, *) { types.append(.builtInLiDARDepthCamera) }
        return types
    }

    /// What the phone says it can do. Cheap, no session; computed once per launch.
    static func capabilities() -> [String: Any] {
        if let c = cachedCapabilities { return c }
        var out: [String: Any] = ["multiCamSupported": AVCaptureMultiCamSession.isMultiCamSupported]
        let discovery = AVCaptureDevice.DiscoverySession(deviceTypes: deviceTypes, mediaType: .video, position: .back)
        let sets = discovery.supportedMultiCamDeviceSets.map { set in set.map { shortName($0.deviceType) }.sorted() }
        out["deviceSets"] = sets
        out["ultraWideWithLidar"] = sets.contains { $0.contains("ultraWide") && $0.contains("lidar") }
        out["ultraWideWithWide"] = sets.contains { $0.contains("ultraWide") && $0.contains("wide") }
        var perDevice: [String: Any] = [:]
        for device in discovery.devices {
            let multi = device.formats.filter { $0.isMultiCamSupported }
            let maxFps = multi.flatMap { $0.videoSupportedFrameRateRanges.map { $0.maxFrameRate } }.max() ?? 0
            var entry: [String: Any] = ["multiCamFormats": multi.count, "maxMultiCamFps": maxFps]
            if shortName(device.deviceType) == "lidar" {
                entry["multiCamFormatsWithDepth"] = multi.filter { !$0.supportedDepthDataFormats.isEmpty }.count
                // ON ITS OWN, NOT BESIDE ANOTHER CAMERA (2026-12-17, Scott: "make 1x the default again.
                // That way we can run 120 for accuracy and lidar"). Whether the LiDAR camera alone can
                // give video at 120fps WITH depth, read off its own formats rather than assumed.
                let withDepth = device.formats.filter { !$0.supportedDepthDataFormats.isEmpty }
                let fpsOf: (AVCaptureDevice.Format) -> Double = { $0.videoSupportedFrameRateRanges.map { $0.maxFrameRate }.max() ?? 0 }
                let topFps = withDepth.map(fpsOf).max() ?? 0
                entry["formatsWithDepth"] = withDepth.count
                entry["maxFpsWithDepth"] = topFps
                entry["formatsWithDepthAt120"] = withDepth.filter { fpsOf($0) >= 120 }.count
                if let biggest = withDepth.filter({ fpsOf($0) >= topFps }).max(by: {
                    let a = CMVideoFormatDescriptionGetDimensions($0.formatDescription)
                    let b = CMVideoFormatDescriptionGetDimensions($1.formatDescription)
                    return Int(a.width) * Int(a.height) < Int(b.width) * Int(b.height)
                }) {
                    let d = CMVideoFormatDescriptionGetDimensions(biggest.formatDescription)
                    entry["sizeAtMaxFpsWithDepth"] = "\(d.width)x\(d.height)"
                }
                entry["maxFpsAnyFormat"] = device.formats.map(fpsOf).max() ?? 0
            }
            perDevice[shortName(device.deviceType)] = entry
        }
        out["devices"] = perDevice
        cachedCapabilities = out
        return out
    }

    /// The one-second live try. Blocks the calling queue for at most about 3 seconds and never
    /// throws; the main session must already be stopped. Call only from the session queue.
    func runLiveTry() -> [String: Any] {
        var out: [String: Any] = ["ran": false]
        guard #available(iOS 15.4, *) else { out["note"] = "needs iOS 15.4"; return out }
        guard AVCaptureMultiCamSession.isMultiCamSupported else { out["note"] = "this phone cannot run two cameras at once"; return out }
        guard let ultraWide = AVCaptureDevice.default(.builtInUltraWideCamera, for: .video, position: .back) else {
            out["note"] = "no 0.5x camera"; return out
        }
        guard let lidar = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) else {
            out["note"] = "no LiDAR"; return out
        }
        guard (Self.capabilities()["ultraWideWithLidar"] as? Bool) == true else {
            out["note"] = "the phone does not list 0.5x with LiDAR as a pair it can run together"; return out
        }
        guard let uwFormat = ultraWide.formats.filter({ $0.isMultiCamSupported })
                .max(by: { a, b in
                    (a.videoSupportedFrameRateRanges.map { $0.maxFrameRate }.max() ?? 0)
                        < (b.videoSupportedFrameRateRanges.map { $0.maxFrameRate }.max() ?? 0)
                }) else {
            out["note"] = "no 0.5x format that runs beside another camera"; return out
        }
        let lidarFormats = lidar.formats.filter { $0.isMultiCamSupported && !$0.supportedDepthDataFormats.isEmpty }
        guard let lidarFormat = lidarFormats.last else {
            out["note"] = "no LiDAR format with depth that runs beside another camera"; return out
        }
        let depthFormat = lidarFormat.supportedDepthDataFormats.first(where: {
            CMFormatDescriptionGetMediaSubType($0.formatDescription) == kCVPixelFormatType_DepthFloat32
        }) ?? lidarFormat.supportedDepthDataFormats.first!

        let session = AVCaptureMultiCamSession()
        let videoOutput = AVCaptureVideoDataOutput()
        let depthOutput = AVCaptureDepthDataOutput()
        session.beginConfiguration()
        do {
            let uwInput = try AVCaptureDeviceInput(device: ultraWide)
            let lidarInput = try AVCaptureDeviceInput(device: lidar)
            guard session.canAddInput(uwInput) else { session.commitConfiguration(); out["note"] = "cannot add the 0.5x camera"; return out }
            session.addInputWithNoConnections(uwInput)
            guard session.canAddInput(lidarInput) else { session.commitConfiguration(); out["note"] = "cannot add the LiDAR camera beside the 0.5x"; return out }
            session.addInputWithNoConnections(lidarInput)
            guard session.canAddOutput(videoOutput) else { session.commitConfiguration(); out["note"] = "cannot add a video output"; return out }
            session.addOutputWithNoConnections(videoOutput)
            guard session.canAddOutput(depthOutput) else { session.commitConfiguration(); out["note"] = "cannot add a depth output"; return out }
            session.addOutputWithNoConnections(depthOutput)
            guard let videoPort = uwInput.ports(for: .video, sourceDeviceType: ultraWide.deviceType, sourceDevicePosition: .back).first else {
                session.commitConfiguration(); out["note"] = "no 0.5x video port"; return out
            }
            let videoConnection = AVCaptureConnection(inputPorts: [videoPort], output: videoOutput)
            guard session.canAddConnection(videoConnection) else { session.commitConfiguration(); out["note"] = "cannot connect the 0.5x camera"; return out }
            session.addConnection(videoConnection)
            guard let depthPort = lidarInput.ports(for: .depthData, sourceDeviceType: lidar.deviceType, sourceDevicePosition: .back).first else {
                session.commitConfiguration(); out["note"] = "no LiDAR depth port"; return out
            }
            let depthConnection = AVCaptureConnection(inputPorts: [depthPort], output: depthOutput)
            guard session.canAddConnection(depthConnection) else { session.commitConfiguration(); out["note"] = "cannot connect LiDAR depth beside the 0.5x"; return out }
            session.addConnection(depthConnection)
            try ultraWide.lockForConfiguration()
            ultraWide.activeFormat = uwFormat
            ultraWide.unlockForConfiguration()
            try lidar.lockForConfiguration()
            lidar.activeFormat = lidarFormat
            lidar.activeDepthDataFormat = depthFormat
            lidar.unlockForConfiguration()
        } catch {
            session.commitConfiguration()
            out["note"] = "setup failed: \(error.localizedDescription)"
            return out
        }
        session.commitConfiguration()
        out["hardwareCost"] = (Double(session.hardwareCost) * 1000).rounded() / 1000
        out["systemPressureCost"] = (Double(session.systemPressureCost) * 1000).rounded() / 1000
        out["ultraWideFormat"] = "\(CMVideoFormatDescriptionGetDimensions(uwFormat.formatDescription).width)x\(CMVideoFormatDescriptionGetDimensions(uwFormat.formatDescription).height)"
        out["ultraWideMaxFps"] = uwFormat.videoSupportedFrameRateRanges.map { $0.maxFrameRate }.max() ?? 0
        if session.hardwareCost > 1.0 {
            out["note"] = "the phone says this pair costs more than its camera hardware allows"
            return out
        }
        videoOutput.setSampleBufferDelegate(self, queue: queue)
        depthOutput.isFilteringEnabled = false
        depthOutput.setDelegate(self, callbackQueue: queue)

        let started = Date()
        session.startRunning()
        out["ran"] = true
        // Wait for the first frames, then count for liveSeconds.
        let deadline = Date().addingTimeInterval(Self.startupWaitSeconds)
        while Date() < deadline {
            lock.lock(); let any = videoFrames > 0 || depthFrames > 0; lock.unlock()
            if any { break }
            Thread.sleep(forTimeInterval: 0.02)
        }
        Thread.sleep(forTimeInterval: Self.liveSeconds)
        session.stopRunning()
        lock.lock()
        out["videoFrames"] = videoFrames
        out["depthFrames"] = depthFrames
        if let a = firstVideoT, let b = lastVideoT, b > a, videoFrames > 1 {
            out["videoFps"] = (Double(videoFrames - 1) / (b - a) * 10).rounded() / 10
        }
        if let a = firstDepthT, let b = lastDepthT, b > a, depthFrames > 1 {
            out["depthFps"] = (Double(depthFrames - 1) / (b - a) * 10).rounded() / 10
        }
        if depthWidth > 0 { out["depthMap"] = "\(depthWidth)x\(depthHeight)" }
        lock.unlock()
        out["seconds"] = (Date().timeIntervalSince(started) * 100).rounded() / 100
        if (out["videoFrames"] as? Int ?? 0) == 0 {
            out["note"] = "the session started but no 0.5x frame arrived"
        } else if (out["depthFrames"] as? Int ?? 0) == 0 {
            out["note"] = "0.5x frames arrived and no LiDAR depth did"
        } else {
            out["note"] = "0.5x video and LiDAR depth ran together"
        }
        return out
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        let t = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        lock.lock()
        videoFrames += 1
        if firstVideoT == nil { firstVideoT = t }
        lastVideoT = t
        lock.unlock()
    }

    func depthDataOutput(_ output: AVCaptureDepthDataOutput, didOutput depthData: AVDepthData, timestamp: CMTime, connection: AVCaptureConnection) {
        let map = depthData.depthDataMap
        lock.lock()
        depthFrames += 1
        if firstDepthT == nil { firstDepthT = timestamp.seconds }
        lastDepthT = timestamp.seconds
        depthWidth = CVPixelBufferGetWidth(map)
        depthHeight = CVPixelBufferGetHeight(map)
        lock.unlock()
    }
}
