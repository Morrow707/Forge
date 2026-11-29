import { repConsistencyFlag } from "@shared/rep-consistency";
import { metricIsScaleFree } from "@shared/scale-free-metrics";
import { validationNote } from "@shared/capture-mode-validation";
// Formats storage.getRecentTrackedSetsForAdmin's rows into a plain-language report -- built for
// the exact question that prompted it ("what is bar_path/full supposed to record for a bench
// press, and how?"), not just a data dump. Each tracking mode gets a short, fixed "how this
// works" paragraph (the methodology) followed by every non-null data point that set actually
// produced, so reading one entry answers both "what got recorded" and "why should I trust it."
// Deliberately plain text, not JSON -- the whole point is that this is readable directly,
// by a person or by Claude, without a client to render it.

type TrackedSetRow = Awaited<
  ReturnType<typeof import("./storage").storage.getRecentTrackedSetsForAdmin>
>[number];

type SetTrustScore = { score: number; label: "high" | "medium" | "low"; notes: string[] };
type RepTrustScore = SetTrustScore & { repNumber: number };
type CaptureDeviceInfo = {
  deviceModel?: string | null;
  systemVersion?: string | null;
  lens?: string | null;
  activeFormat?: string | null;
  focusMode?: string | null;
  exposureMode?: string | null;
  aiPipeline?: string | null;
  focusSettled?: boolean | null;
  exposureSettled?: boolean | null;
  telemetrySamples?: number | null;
  adjustingFocusSampleCount?: number | null;
  adjustingExposureSampleCount?: number | null;
  lensSwitches?: number | null;
  zoomFactor?: number | null;
};
// Mirrors client/src/lib/tracking-diagnostics.ts's TrackingDiagnostics -- kept in sync by hand,
// same pattern CaptureDeviceInfo above already uses.
type ObjectLockLine = {
  /** What overwatch measured per box (shared/overwatch-learning.ts); only its size is printed. */
  frames?: { f: number[]; dropped: number } | null;
  framesTracked: number;
  framesLockHeld: number;
  freshDetections: number;
  freshDetectionsSeededOnLastBox?: number;
  breaksLowConfidence: number;
  breaksImplausibleJump: number;
  breaksTrajectoryDisagreement: number;
  breaksWristGate: number;
  reclassifyConfirmations: number;
  reclassifyCorrections: number;
  candidatesRejectedByWristGate: number;
  framesBodySuspect: number;
  // Added 2026-09-20 with the overwatch fixes. Optional here because takes recorded on an
  // earlier build never wrote them; the schema requires them on every new insert.
  breaksMotionDisagreement?: number;
  candidatesRejectedBySize?: number;
  framesFrozen?: number;
  maxAcceptedDistanceInYardsticks?: number;
  yardstickSource?: string;
};

type TrackingDiagnostics = {
  // WHAT THE OBJECT SYSTEM WAS, declared by the tracker -- see shared/capture-object-system.ts.
  objectSystem?: {
    declared?: "coreml" | "box" | "none";
    coreMlClass?: string | null;
    secondaryCoreMlClass?: string | null;
    boxDetector?: boolean;
    reason?: string;
  } | null;
  outcome:
    | "tracked"
    | "empty_calibration_failed"
    | "empty_no_clean_read"
    | "empty_implausible_scale"
    | "scale_free_only"
    // Scaled numbers, saved with a warning. The camera never rejects a take.
    | "scale_suspect";
  message?: string | null;
  // Present only on "scale_free_only": the reps and ratios that survived without a real-world
  // scale. Everything in here is a count, a duration or a ratio.
  scaleFree?: {
    repCount: number;
    concentricSeconds: number;
    eccentricSeconds: number | null;
    velocityLossPercent: number | null;
    barPathDriftPercentOfRom: number | null;
    reps?: {
      repNumber: number;
      concentricSeconds: number;
      eccentricSeconds?: number | null;
      timeToPeakVelocitySeconds: number;
      relativePeakVelocity: number;
      depthDeg?: number | null;
    }[];
  } | null;
  recording?: {
    frameCount: number;
    trackedFrameCount: number;
    elapsedSeconds: number;
    assetDurationSeconds?: number;
    readerStatus?: string;
    readerErrorMessage?: string;
    readerResumes?: number;
    readerSecondsWaitingForForeground?: number;
    visionFailureCount?: number;
    thermalState?: string;
    lowPowerModeEnabled?: boolean;
    freeDiskSpaceBytes?: number;
    maxInterFrameGapSeconds?: number;
    boxTopNormalizedY?: number;
    analysisPath?: string;
    liveAttempted?: boolean;
    liveFallbackReason?: string;
    liveCoverage?: number;
    liveDropRate?: number;
    liveMissRate?: number;
    liveSkippedForCadence?: number;
    overwatch?: {
      framesJudged?: number;
      framesFrozen?: number;
      framesFrozenByImage?: number;
      framesFrozenByLandmarks?: number;
      longestFrozenRun?: number;
      framesBodySuspect?: number;
      framesWithYardstick?: number;
      frozenLandmarkFrames?: number;
    };
    // The upload copy's own telemetry -- see shared/schema.ts's videoAsset.
    videoAsset?: {
      framesDelivered?: number;
      framesAppended?: number;
      skippedForCadence?: number;
      skippedNotReady?: number;
      targetFrameRate?: number;
      measuredFrameRate?: number;
      largestGapSeconds?: number;
      spanSeconds?: number;
    };
  } | null;
  ankle3D?: {
    outcome: string;
    stepM?: number | null;
    framesAtFloor?: number;
    framesAtBox?: number;
    framesUsed?: number;
    scaleErrorRatio?: number | null;
    twoDRiseCm?: number | null;
    typedBoxHeightCm?: number | null;
    heightSource?: string | null;
  } | null;
  bodyPose?: { framesTotal: number; framesWithBody: number; avgWristConfidence?: number | null } | null;
  // See ObjectLockDiagnostics in client/src/lib/tracking-diagnostics.ts.
  objectLock?: ObjectLockLine | null;
  objectLockSecondary?: ObjectLockLine | null;
  objectDetection?: {
    framesWithLeftImplement: number;
    framesWithRightImplement: number;
    avgImplementConfidence?: number | null;
    framesWithCoreMlImplement?: number;
    avgCoreMlConfidence?: number | null;
    coreMlSizeCheck?: { framesChecked: number; implausibleCount: number } | null;
    sourceAgreement?: {
      framesWithBoth: number;
      framesPoseOnly: number;
      framesImplementOnly: number;
      medianGapPx?: number | null;
      maxGapPx?: number | null;
    } | null;
  } | null;
  gravity?: {
    scaleErrorRatio: number;
    uncertaintyFraction: number;
    repsUsed: number;
  } | null;
  repConsistency?: {
    repsMeasured: number;
    medianRomCm: number;
    spreadFraction: number;
    outlierReps: number[];
  } | null;
  trace?: {
    points: number;
    repsFound?: number | null;
    framesUsable?: number;
    framesNoWristOrImplement?: number;
    framesVelocityRejected?: number;
    velocityRejections: number;
    combinedVelocityRejections?: number;
    barPointFromBothHands?: number;
    barPointFromLoneHandCarried?: number;
    barPointFromBareLoneHand?: number;
    barPointSideFlipped?: number;
    torsoStillThisTake?: boolean;
    torsoJumpRejections?: number;
    torsoSpreadGrips?: number | null;
    largestGapSeconds?: number | null;
  } | null;
  calibration?: {
    /** Which overwatch the take ran on (shared/overwatch-learning.ts). */
    overwatch?: { version: string; settings: Record<string, number> } | null;
    scaleFactor: number | null;
    // Which source produced the number, what each source actually measured, and whether anything
    // agreed with the winner -- see the "Scale sources" line in buildCaptureLines for why a
    // measurement matters more here than a verdict.
    scaleSource?: string | null;
    scaleCandidates?: {
      source: string;
      scale: number;
      measured?: number | null;
      samples?: number | null;
      uncertainty?: number | null;
      weightPct?: number | null;
    }[];
    scaleOutliers?: { source: string; ratioToChosen: number }[];
    scaleCorroborated?: boolean;
    gripWidthPx?: number | null;
    plateRejectedAgainstGrip?: boolean;
    plateRejectedReasons?: string[];
    referenceObject?: {
      label: string;
      medianWidthPx: number;
      medianHeightPx: number;
      aspectRatio: number;
      medianCenterXNorm: number;
      medianCenterYNorm: number;
      minConfidence: number;
      maxConfidence: number;
      samples: number;
      meanCoreMlConfidence?: number | null;
      boxUncertaintyFraction?: number | null;
    } | null;
    axisSource?: string | null;
    gripPairsUsed?: number | null;
    traceTravelAlongPx?: number | null;
    traceTravelAcrossPx?: number | null;
    traceTravelAlongCm?: number | null;
    traceTravelAcrossCm?: number | null;
    tracePointsDroppedOffAxis?: number | null;
    scalesRejectedAsImplausible?: { source: string; impliedHeightIn: number }[];
    scaleYardstickAbstained?: { yardstick: string; wouldHaveRejected: { source: string; impliedHeightIn: number; impliedGripIn?: number }[] }[];
    noseToAnkleFrames: number;
    shoulderToAnkleFrames: number;
    supineFullLengthFrames?: number;
    unresolvedFrames: number;
  } | null;
};

// Modes that run a second, independent object tracker (the barbell, the ball, the bell)
// alongside body-pose tracking, rather than deriving everything from joints alone -- matches
// exactly the modes that also carry a trust score built from cross-checking those two signals
// against each other (see the mode-specific *TrustScore columns/comments in shared/schema.ts).
const OBJECT_TRACKER_MODES = new Set(["bar_path", "full", "med_ball", "kb_swing"]);

const METHODOLOGY: Record<string, string> = {
  bar_path:
    "Bar-path mode. Vision detects ~19 body joints per frame after the recording finishes " +
    "(record first, analyze after -- nothing runs live). A separate motion-diff tracker follows " +
    "the barbell itself as an independent signal from the wrists. Pixel positions convert to " +
    "real-world meters using the athlete's on-file height as the calibration reference.",
  full:
    "Full mode (bar-path plus rep-level biomechanics). Same body-pose and bar tracking as " +
    "bar_path, plus per-rep kinetic-chain consistency checking: for a Push/Pull movement, the " +
    "elbow/shoulder/wrist joints all have to show real, coordinated motion during the lift, not " +
    "just the bar -- for a Squat/Hinge/Lunge, the same check runs on hip/knee/ankle instead.",
  jump:
    "Jump mode. Tracks ankle height over time (reusing the same path-trace machinery as " +
    "bar-path, vertically instead of horizontally) to find flight time, landing, and " +
    "ground-contact duration.",
  golf_swing:
    "Golf-swing mode. Derived entirely from body joints -- shoulder line vs. hip line " +
    "separation (\"X-Factor\"), backswing/downswing timing, head-sway -- not from tracking the " +
    "club itself, which isn't built yet.",
  baseball_swing:
    "Baseball-swing mode. Same shoulder/hip-separation and tempo math as golf_swing, tuned for " +
    "a bat swing's timing instead of a golf swing's.",
  med_ball:
    "Medicine-ball mode. Peak throw speed is a confidence-weighted blend of two independent " +
    "signals: the ball itself (motion-diff object tracking, same tracker class bar-path uses) " +
    "and the wrist's own peak speed as a proxy -- when both track confidently they're averaged " +
    "weighted by confidence; when only one does, that one is used alone.",
  kb_swing:
    "Kettlebell-swing mode. Peak speed blends the wrist-midpoint trace's own peak against the " +
    "bell's own motion-diff-tracked speed, the same blending approach as med_ball. Reports full " +
    "3D speed magnitude, not the vertical-only formula every other mode uses, since a swing's " +
    "arc needs it.",
  horizontal_load:
    "Horizontal-load mode (sled push/pull, loaded carry). Reuses the sprint tracker's " +
    "checkpoint-crossing model -- elapsed time and distance between two crossed points, not a " +
    "continuous position trace.",
  sprint: "Sprint mode. Checkpoint-crossing timing off the same body-pose stream every other mode uses.",
  mechanics:
    "Mechanics mode. Peak wrist speed off the body-pose stream -- the general-purpose version " +
    "med_ball/kb_swing's own implement-cross-checked speeds are built on top of.",
};

// Structured label/value pair shared by both the plain-text report (joined into "  Label: value"
// lines) and the JSON entries route the admin UI renders as cards -- one formatting pass feeds
// both, so they can never drift out of sync with each other.
export type ReportField = {
  label: string;
  value: string;
  /** THIS NUMBER SURVIVES A WRONG SCALE -- see shared/scale-free-metrics.ts.
   *
   *  A metric built from TIME is measured in frames, and one that is a ratio of two distances
   *  has the scale in both halves where it cancels. Those are as right today as they will ever
   *  be, and the blanket accuracy caveat over every camera number was telling a reader not to
   *  trust the only output that is currently true. Velocity loss is the one that matters: it is
   *  the headline number of velocity-based training, and it is exact while absolute velocity is
   *  45% out. */
  scaleFree?: true;
};

function fmtTrust(t: SetTrustScore | null | undefined, label: string): ReportField | null {
  if (!t) return null;
  const notes = t.notes?.length ? ` -- ${t.notes.join("; ")}` : "";
  return { label, value: `${t.label} (${t.score}/100)${notes}` };
}

function num(n: number | null | undefined, unit: string): string | null {
  return n == null ? null : `${Math.round(n * 100) / 100}${unit}`;
}

// Every non-null field for one set, one entry per data point -- rather than a fixed template per
// mode, so a set that has data from more than one column set (shouldn't normally happen, but
// costs nothing to handle) still shows everything it actually has.
function formatDataPoints(r: TrackedSetRow): ReportField[] {
  const lines: ReportField[] = [];
  const push = (label: string, value: string | null) => {
    if (value != null) lines.push({ label, value });
  };
  // THE CLASSIFICATION DRIVES THE TAG, rather than the tag being hand-applied beside it.
  //
  // pushScaleFree started as "write true on the three I know about", which is two sources of
  // truth for one fact: shared/scale-free-metrics.ts says which metrics survive a wrong scale,
  // and this said it again. Two statements of one fact drift, and the drift here would either
  // strip the caveat off a number that needed it or leave it on one that did not. The metric KEY
  // is passed and the module answers.
  const pushMetric = (label: string, metric: string, value: string | null) => {
    if (value == null) return;
    lines.push(metricIsScaleFree(metric) ? { label, value, scaleFree: true } : { label, value });
  };

  // Time and ratio metrics are tagged as they are pushed rather than matched by label
  // afterwards -- a label is display text that somebody will reword, and the tag would silently
  // stop applying to a number that still deserved it.
  pushMetric("Concentric duration", "concentricSeconds", num(r.concentricSeconds, " s"));
  pushMetric("Eccentric duration", "eccentricSeconds", num(r.eccentricSeconds, " s"));
  pushMetric("Velocity loss across set", "velocityLossPercent", num(r.velocityLossPercent, "%"));

  pushMetric("Peak concentric velocity", "peakVelocityMps", num(r.peakVelocityMps, " m/s"));
  pushMetric("Mean concentric velocity", "meanVelocityMps", num(r.meanVelocityMps, " m/s"));
  pushMetric("Mean eccentric velocity", "eccentricMeanVelocityMps", num(r.eccentricMeanVelocityMps, " m/s"));
  pushMetric("Bar path deviation", "barPathDeviationCm", num(r.barPathDeviationCm, " cm"));
  pushMetric("Range of motion", "romCm", num(r.romCm, " cm"));
  // See bar-tracking.ts's RepBreakdown.eai comment for what this is and how it was
  // reverse-engineered (OVR's own name, no public formula) -- peak velocity / time-to-peak,
  // averaged across the set the same way every other per-rep number here is.
  pushMetric("EAI (avg)", "meanEai", num(r.meanEai, ""));
  pushMetric("Peak power", "peakPowerWatts", num(r.peakPowerWatts, " W"));
  pushMetric("Mean power", "meanPowerWatts", num(r.meanPowerWatts, " W"));
  if (Array.isArray(r.formFaults) && r.formFaults.length) {
    push("Form faults", (r.formFaults as { label?: string; code?: string }[]).map((f) => f.label ?? f.code).join(", "));
  }
  if (r.armDriveAsymmetry) push("Arm drive asymmetry", "recorded (per-rep left/right comparison)");
  if (r.legDriveAsymmetry) push("Leg drive asymmetry", "recorded (per-rep left/right comparison)");

  push("Jump height", num(r.jumpHeightCm, " cm"));
  push("Jump distance", num(r.jumpDistanceCm, " cm"));
  // Not "ground contact time". This is the gap from one rep's landing to the next rep's takeoff,
  // which on repeat hops IS an elastic ground contact and on a set of box jumps is the athlete
  // stepping down and squaring up -- two or three seconds of resetting. One label that claims
  // the first for both was how a 2.91-second reset came to sit under a heading a coach reads as
  // a rebound. See MAX_REBOUND_CONTACT_SECONDS in jump-tracking.ts, which is what now decides
  // whether a reactive strength index is reported off it at all.
  push("Time on the ground between reps", num(r.groundContactSeconds, " s"));
  push("Reactive strength index", num(r.reactiveStrengthIndex, ""));

  push("Peak shoulder-hip separation", num(r.swingSeparationDeg, " deg"));
  push("Swing tempo ratio (back:down)", num(r.swingTempoRatio, ""));
  push("Backswing duration", r.swingBackswingMs == null ? null : `${r.swingBackswingMs} ms`);
  push("Downswing duration", r.swingDownswingMs == null ? null : `${r.swingDownswingMs} ms`);
  push("Head sway", num(r.swingHeadSwayCm, " cm"));

  push("Peak throw speed", num(r.medBallPeakSpeedMps, " m/s"));
  push("Release height", num(r.medBallReleaseHeightCm, " cm"));
  if (Array.isArray(r.medBallRepBreakdown) && r.medBallRepBreakdown.length) {
    push(
      "Per-rep throw speeds",
      (r.medBallRepBreakdown as { repNumber: number; peakSpeedMps: number }[])
        .map((rep) => `#${rep.repNumber}: ${rep.peakSpeedMps} m/s`)
        .join(", "),
    );
  }

  push("Peak swing speed", num(r.kbSwingPeakSpeedMps, " m/s"));
  push("Peak height", num(r.kbSwingPeakHeightCm, " cm"));

  push("Elapsed time", num(r.horizontalLoadElapsedSeconds, " s"));
  push("Distance", num(r.horizontalLoadDistanceYards, " yd"));
  push("Average speed", num(r.horizontalLoadAvgSpeedYardsPerSec, " yd/s"));

  return lines;
}

function formatCaptureDeviceInfo(r: TrackedSetRow): ReportField[] {
  const info = r.captureDeviceInfo as CaptureDeviceInfo | null | undefined;
  const lines: ReportField[] = [];
  // Guaranteed non-null by getRecentTrackedSetsForAdmin's own WHERE clause
  // (isNotNull(programExercises.trackingLevel)) -- the left join it's read
  // through can't express that at the type level.
  const usesObjectTracker = OBJECT_TRACKER_MODES.has(r.trackingLevel!);
  lines.push({
    label: "Object tracker",
    value: usesObjectTracker
      ? "yes -- an independent motion-diff tracker followed the implement itself, alongside body-pose tracking"
      : "no -- this mode's own metrics are body joints only. The native implement tracker still " +
        "runs on every frame regardless of mode (see Object detection under Pipeline diagnostics " +
        "below for what it actually saw), but this mode doesn't factor that signal into its numbers.",
  });
  if (!info) {
    lines.push({
      label: "Device/session info",
      value: "not captured for this set (recorded before this was tracked, or capture failed)",
    });
    return lines;
  }
  lines.push({
    label: "Device",
    value: `${info.deviceModel ?? "unknown"}${info.systemVersion ? `, iOS ${info.systemVersion}` : ""}${
      info.lens ? `, ${info.lens} lens` : ""
    }${info.lensSwitches ? ` (switched ${info.lensSwitches}x after opening)` : ""}${
      info.zoomFactor != null && info.zoomFactor !== 1 ? `, zoom ${info.zoomFactor}` : ""
    }`,
  });
  if (info.activeFormat) lines.push({ label: "Camera format negotiated", value: info.activeFormat });
  if (info.aiPipeline) lines.push({ label: "AI/ML pipeline", value: info.aiPipeline });
  if (info.focusMode || info.exposureMode) {
    lines.push({
      label: "Focus/exposure mode",
      value: `${info.focusMode ?? "unknown"} / ${info.exposureMode ?? "unknown"} (requested at session start)`,
    });
  }
  if (info.telemetrySamples != null && info.telemetrySamples > 0) {
    const focusNote =
      info.adjustingFocusSampleCount === 0
        ? "never seen still hunting"
        : `still adjusting on ${info.adjustingFocusSampleCount}/${info.telemetrySamples} samples`;
    const exposureNote =
      info.adjustingExposureSampleCount === 0
        ? "never seen still hunting"
        : `still adjusting on ${info.adjustingExposureSampleCount}/${info.telemetrySamples} samples`;
    lines.push({
      label: "Focus stability",
      value: `${focusNote}, settled by the last sample: ${info.focusSettled ?? "unknown"}`,
    });
    lines.push({
      label: "Exposure stability",
      value: `${exposureNote}, settled by the last sample: ${info.exposureSettled ?? "unknown"}`,
    });
  }
  return lines;
}

function formatTrust(r: TrackedSetRow): ReportField[] {
  const lines: ReportField[] = [];
  if (Array.isArray(r.trustScores) && r.trustScores.length) {
    for (const t of r.trustScores as RepTrustScore[]) {
      const line = fmtTrust(t, `Rep ${t.repNumber} trust`);
      if (line) lines.push(line);
    }
  }
  const swing = fmtTrust(r.swingTrustScore as SetTrustScore | null, "Trust");
  if (swing) lines.push(swing);
  const medBall = fmtTrust(r.medBallTrustScore as SetTrustScore | null, "Trust");
  if (medBall) lines.push(medBall);
  const kbSwing = fmtTrust(r.kbSwingTrustScore as SetTrustScore | null, "Trust");
  if (kbSwing) lines.push(kbSwing);
  return lines;
}

function pct(n: number | null | undefined): string | null {
  return n == null ? null : `${Math.round(n * 100)}%`;
}

// Pipeline-stage diagnostics -- what calibration, body-pose detection ("the AI"), and
// object/implement detection actually saw for this recording, and (most valuable on a set with
// no data points at all -- see formatDataPoints returning nothing) exactly why tracking came
// back empty instead of just leaving the coach to guess. See trackingDiagnosticsSchema's own
// comment in shared/schema.ts.
function formatTrackingDiagnostics(r: TrackedSetRow): ReportField[] {
  const d = r.trackingDiagnostics as TrackingDiagnostics | null | undefined;
  if (!d) {
    return [
      {
        label: "Pipeline diagnostics",
        value: "not captured for this set (recorded before this existed, or the set isn't camera-tracked)",
      },
    ];
  }
  const lines: ReportField[] = [];
  if (d.outcome !== "tracked") {
    lines.push({
      label: "Why this set has no data",
      value:
        d.message ??
        (d.outcome === "empty_calibration_failed" ? "Calibration failed." : "Couldn't get a clean read."),
    });
  }
  // THE 3D ANKLE RULER. The one witness on a box jump that measures in metres rather than in
  // pixels times a ruler, so it is the one that can say a scale is wrong without needing a
  // second opinion about the scale. scaleErrorRatio is what to read: 1.0 is agreement, and the
  // 2026-10-04 box jump -- which read 44cm onto a 61cm box and had nothing to catch it -- would
  // have read about 0.72. `outcome` says why on a take with no step; it is never a bare null.
  if (d.ankle3D) {
    const a = d.ankle3D;
    lines.push({
      label: "3D ankle ruler",
      value:
        a.outcome === "measured" && a.stepM != null
          ? `floor to box top ${Math.round(a.stepM * 1000) / 10}cm by the body's own metres`
            + (a.typedBoxHeightCm != null ? ` against ${a.typedBoxHeightCm}cm typed` : "")
            + (a.twoDRiseCm != null ? `, 2D trace said ${Math.round(a.twoDRiseCm * 10) / 10}cm` : "")
            + (a.scaleErrorRatio != null ? ` -- scale error ${a.scaleErrorRatio}x` : "")
            + ` (${a.framesAtFloor ?? 0} frames on the floor, ${a.framesAtBox ?? 0} on the box`
            + `, ${a.framesUsed ?? 0} 3D frames, ${a.heightSource ?? "unknown"} skeleton)`
          : `no step measured: ${a.outcome} (${a.framesUsed ?? 0} 3D frames with an ankle)`,
    });
  }

  if (d.recording) {
    lines.push({
      label: "Frames analyzed",
      value: `${d.recording.trackedFrameCount}/${d.recording.frameCount} had a body detected -- ${
        Math.round(d.recording.elapsedSeconds * 10) / 10
      }s on-device to analyze`,
    });
    // assetDurationSeconds/readerStatus are what the recorded FILE's own metadata says vs what
    // the native read loop actually stopped on -- the one signal that can tell "the athlete's
    // take was genuinely short" apart from "the analysis loop stopped early on a long
    // WHICH PATH MEASURED THIS TAKE, AND WHAT IT MISSED.
    //
    // There are two analysers and they are not interchangeable: a take on the live path was
    // measured at whatever cadence the phone could sustain while filming, a take on the file
    // path was re-read from the clip afterwards. On 2026-10-04 the Back Squat fell back and the
    // RDL did not, over a coverage difference of 0.02, and the RDL is the one whose per-rep
    // ranges came out scattered. That is not readable from the page without this line.
    //
    // missRate, not dropRate, is the number to read. See the Swift side: dropRate counts every
    // frame the capture discarded, and at 120fps with stride 4 the pipeline only ever wanted one
    // in four, so a dropRate near 3.0 is arithmetic rather than loss.
    if (d.recording.analysisPath != null || d.recording.liveAttempted) {
      const pct = (n: number | undefined) => (n == null ? "?" : `${Math.round(n * 1000) / 10}%`);
      lines.push({
        label: "Analysis path",
        value:
          `${d.recording.analysisPath ?? "file"}`
          + (d.recording.liveCoverage != null
            ? ` -- live coverage ${pct(d.recording.liveCoverage)}, missed ${pct(d.recording.liveMissRate)}`
            : "")
          + (d.recording.liveFallbackReason != null
            ? `; fell back because ${d.recording.liveFallbackReason}`
            : ""),
      });
    }
    // WHAT THE OBJECT SYSTEM WAS, in the tracker's own words. A take with no object now says so
    // and says why; before 2026-10-07 the four implement-less modes said nothing, and a declared
    // "none" and a detector that silently never ran printed identically here (not at all).
    const os = d.objectSystem;
    if (os != null) {
      lines.push({
        label: "Object system",
        value:
          `${os.declared ?? "?"}`
          + (os.coreMlClass ? `, CoreML ${os.coreMlClass}` : "")
          + (os.secondaryCoreMlClass ? ` + ${os.secondaryCoreMlClass}` : "")
          + (os.boxDetector ? ", box detector on" : "")
          + (os.reason ? ` -- ${os.reason}` : ""),
      });
    }
    // OVERWATCH, on every mode. framesFrozen against framesJudged is how often a tracker stuck
    // on a frame; longestFrozenRun separates a blink from a lock.
    const ow = d.recording.overwatch;
    if (ow != null) {
      const n = (v: number | undefined) => (v == null ? "?" : `${v}`);
      lines.push({
        label: "Overwatch",
        value:
          `${n(ow.framesJudged)} frames judged, ${n(ow.framesFrozen)} frozen `
          + `(${n(ow.framesFrozenByImage)} same image, ${n(ow.framesFrozenByLandmarks)} same landmarks, `
          + `longest run ${n(ow.longestFrozenRun)}), ${n(ow.framesBodySuspect)} body suspect `
          + `of ${n(ow.framesWithYardstick)} with a yardstick`,
      });
    }
    // THE SAVED CLIP, not the analysis. These are different code paths and read differently: a
    // take can analyse well and still write the coach a 6fps video, which is what every take
    // before 2026-10-07 did. measuredFrameRate against targetFrameRate is the whole answer.
    const videoAsset = d.recording.videoAsset;
    if (videoAsset != null) {
      const n = (v: number | undefined) => (v == null ? "?" : `${v}`);
      lines.push({
        label: "Saved video",
        value:
          `${n(videoAsset.measuredFrameRate)}fps measured against ${n(videoAsset.targetFrameRate)} target`
          + ` -- ${n(videoAsset.framesAppended)} written of ${n(videoAsset.framesDelivered)} delivered`
          + ` (${n(videoAsset.skippedForCadence)} off-cadence, ${n(videoAsset.skippedNotReady)} encoder not ready)`
          + (videoAsset.largestGapSeconds != null
            ? `, largest gap ${videoAsset.largestGapSeconds}s`
            : ""),
      });
    }
    // recording." frameCount/elapsedSeconds alone read identically either way (both a small
    // frame count and a fast elapsed time); this line is what actually distinguishes them.
    // Missing entirely on diagnostics persisted before this field existed.
    if (d.recording.assetDurationSeconds != null) {
      const flagMismatch =
        d.recording.readerStatus != null && d.recording.readerStatus !== "completed";
      lines.push({
        label: "Recorded clip length",
        value:
          `${Math.round(d.recording.assetDurationSeconds * 10) / 10}s per the file itself, ` +
          `reader stopped on "${d.recording.readerStatus ?? "unknown"}"` +
          (d.recording.readerErrorMessage ? ` (${d.recording.readerErrorMessage})` : "") +
          (flagMismatch
            ? " -- analysis did NOT reach the end of the recording, see the reader status above"
            : ""),
      });
    }
    // Device/pipeline conditions read once at the end of analysis -- see
    // AvBodyTrackingPlugin.swift's own comments on why each is worth capturing. Only shown
    // when at least the thermal state was captured (older diagnostics never set any of these).
    if (d.recording.thermalState != null) {
      const gbFree =
        d.recording.freeDiskSpaceBytes != null
          ? `${Math.round((d.recording.freeDiskSpaceBytes / 1024 / 1024 / 1024) * 10) / 10}GB free`
          : null;
      lines.push({
        label: "Analysis conditions",
        value:
          `thermal state "${d.recording.thermalState}"` +
          (d.recording.lowPowerModeEnabled ? ", Low Power Mode ON" : "") +
          (gbFree ? `, ${gbFree}` : "") +
          (d.recording.visionFailureCount ? `, Vision errored on ${d.recording.visionFailureCount} frames` : "") +
          (d.recording.maxInterFrameGapSeconds != null
            ? `, largest inter-frame gap ${Math.round(d.recording.maxInterFrameGapSeconds * 100) / 100}s`
            : ""),
      });
    }
  }
  // A MODE WITH NO NATIVE BODY OR OBJECT SUMMARY SAYS SO (2026-11-29). The sprint, mechanics, sled
  // and web trackers send neither block; the report used to read straight through them.
  const body = d.bodyPose ?? null;
  const objects = d.objectDetection ?? null;
  lines.push({
    label: "Body-pose detection (\"the AI\")",
    value: body
      ? `${body.framesWithBody}/${body.framesTotal} frames had a body${
          pct(body.avgWristConfidence) ? `, avg wrist confidence ${pct(body.avgWristConfidence)}` : ""
        }`
      : "not summarised by this capture mode",
  });
  const framesTotal = body?.framesTotal ?? 0;
  const noImplementAtAll =
    objects != null && objects.framesWithLeftImplement === 0 && objects.framesWithRightImplement === 0;
  lines.push({
    label: "Object detection (implement tracker)",
    value: objects == null
      ? "not summarised by this capture mode"
      : noImplementAtAll
      ? "never locked onto an implement in this clip"
      : `left hand ${objects.framesWithLeftImplement}/${framesTotal}, right hand ${
          objects?.framesWithRightImplement
        }/${framesTotal} frames${
          pct(objects?.avgImplementConfidence)
            ? `, avg confidence ${pct(objects?.avgImplementConfidence)}`
            : ""
        }`,
  });

  // DID THE TWO SYSTEMS AGREE WHILE THEY BOTH RAN.
  //
  // The two lines above each say one system was working. Neither says they were watching the
  // same thing, and the fused trace every number comes from is a weighted average of the two --
  // so a tracker that had quietly wandered onto the rack behind the lifter reads exactly like
  // one locked on the hand all set. Hold the gap against the shoulder span in "Scale sources"
  // below: a gap a fraction of shoulder width is two systems on one hand, several times that is
  // two systems on different objects being averaged together.
  const agreement = objects?.sourceAgreement;
  if (agreement && agreement.framesWithBoth + agreement.framesPoseOnly + agreement.framesImplementOnly > 0) {
    lines.push({
      label: "Do the two systems agree",
      value:
        `both saw a hand on ${agreement.framesWithBoth} side-frames` +
        `${agreement.medianGapPx != null ? `, typically ${Math.round(agreement.medianGapPx)}px apart` : ""}` +
        `${agreement.maxGapPx != null ? ` (worst ${Math.round(agreement.maxGapPx)}px)` : ""}` +
        `. Pose alone on ${agreement.framesPoseOnly}, object tracker alone on ${agreement.framesImplementOnly}`,
    });
  }

  // WHAT THE OBJECT TRACKER'S LOCK ACTUALLY DID, WHICH USED TO BE UNKNOWABLE.
  //
  // The detector breaks its own lock four ways and reported none of them, so this page showed a
  // take where the lock broke forty times and a take where it held all set as the same take. Its
  // thresholds are all admitted guesses, and there has never been any evidence on which to
  // revise them -- which is why the same audit has now been run three times.
  //
  // Two numbers matter most when reading this. RE-CLASSIFY CORRECTIONS above zero means the
  // detector changed its mind about which object it was following mid-clip, so any scale derived
  // from it was measured off more than one thing. WRIST-GATE BREAKS means the body tracker
  // caught the object tracker somewhere the athlete was not -- the check that did not exist
  // before, and the only one of the four that can catch a lock that drifted smoothly onto a
  // plate on the rack and then behaved impeccably.
  for (const [label, lock] of [
    ["Object lock", d.objectLock],
    ["Object lock (scale class)", d.objectLockSecondary],
  ] as const) {
    if (!lock) continue;
    const breaks =
      lock.breaksLowConfidence +
      lock.breaksImplausibleJump +
      lock.breaksTrajectoryDisagreement +
      lock.breaksWristGate;
    lines.push({
      label,
      value:
        `held ${lock.framesLockHeld}/${lock.framesTracked} frames, ${lock.freshDetections} fresh lock-on${lock.freshDetections === 1 ? "" : "s"}` +
        `${lock.freshDetectionsSeededOnLastBox ? ` (${lock.freshDetectionsSeededOnLastBox} of them aimed by the bar's own last position rather than by the wrists)` : ""}` +
        `, ${breaks} break${breaks === 1 ? "" : "s"}` +
        (breaks > 0
          ? ` (${[
              lock.breaksLowConfidence > 0 ? `${lock.breaksLowConfidence} lost it` : null,
              lock.breaksImplausibleJump > 0 ? `${lock.breaksImplausibleJump} jumped` : null,
              lock.breaksTrajectoryDisagreement > 0
                ? `${lock.breaksTrajectoryDisagreement} off-trajectory`
                : null,
              lock.breaksWristGate > 0 ? `${lock.breaksWristGate} nowhere near the athlete` : null,
            ]
              .filter(Boolean)
              .join(", ")})`
          : "") +
        `. Re-checks: ${lock.reclassifyConfirmations} confirmed` +
        (lock.reclassifyCorrections > 0
          ? `, ${lock.reclassifyCorrections} MOVED THE LOCK -- scale may be measured off more than one object`
          : ", none moved the lock") +
        (lock.candidatesRejectedByWristGate > 0
          ? `. ${lock.candidatesRejectedByWristGate} candidate detection${lock.candidatesRejectedByWristGate === 1 ? "" : "s"} refused for being too far from the hands`
          : "") +
        (lock.maxAcceptedDistanceInYardsticks != null
          ? `. Furthest accepted: ${lock.maxAcceptedDistanceInYardsticks} grip widths from the hands` +
            (lock.yardstickSource === "shoulders" ? " (measured off the shoulders)" : "")
          : ". No frame ever gave a body measurement to judge against") +
        // THE OTHER DIRECTION. Everything above is the body catching the object out. This is the
        // object tracker's ruler being taken away because the BODY stopped behaving like one --
        // a wrist landmark that jumped somewhere a wrist cannot go. Worth reading before blaming
        // the object tracker for a take: a high count here means the body was the unstable half,
        // and the arbiter correctly declined to let that break a good lock.
        (lock.framesBodySuspect > 0
          ? `. ${lock.framesBodySuspect} frame${lock.framesBodySuspect === 1 ? "" : "s"} skipped because the BODY read jumped -- that is a body-tracking problem, not an object one`
          : "") +
        // The three checks added 2026-09-20. A lock that sat still while the hands moved (or the
        // reverse) was never caught before; a tiny or edge-clipped box used to be allowed to win
        // the most-confident pick; a frozen frame used to advance the lock streak.
        ((lock.breaksMotionDisagreement ?? 0) > 0
          ? `. ${lock.breaksMotionDisagreement} unlock${lock.breaksMotionDisagreement === 1 ? "" : "s"} because the lock and the hands stopped moving together`
          : "") +
        ((lock.candidatesRejectedBySize ?? 0) > 0
          ? `. ${lock.candidatesRejectedBySize} candidate${lock.candidatesRejectedBySize === 1 ? "" : "s"} refused for being too small or clipped by the frame edge`
          : "") +
        ((lock.framesFrozen ?? 0) > 0
          ? `. ${lock.framesFrozen} frozen frame${lock.framesFrozen === 1 ? "" : "s"} (camera repeated the image) held without advancing the lock`
          : "") +
        // OVERWATCH'S PER-FRAME RECORD, the evidence its settings are learned from between takes.
        (lock.frames
          ? `. Overwatch recorded ${lock.frames.f.length} box${lock.frames.f.length === 1 ? "" : "es"} for learning` +
            (lock.frames.dropped > 0 ? ` (${lock.frames.dropped} past the cap not kept)` : "")
          : ""),
    });
  }
  if (d.calibration?.overwatch) {
    const o = d.calibration.overwatch;
    lines.push({
      label: "Overwatch settings",
      value:
        `${o.version === "registry" ? "registry defaults (no learned version for this lift yet)" : `learned version ${o.version}`}: ` +
        `lock within ${o.settings.maxLockDistanceInYardsticks} grip widths, plate up to ${o.settings.maxPlateSizeInYardsticks} grip widths, ` +
        `body span change up to ${o.settings.maxYardstickDeviationRatio}x`,
    });
  }

  // WHAT THE TRACE CAME OUT AS, AND WHETHER THE REPS SEPARATED.
  //
  // A refused take used to say "couldn't get a clean read" and nothing else, and the two things
  // that produce it -- too few tracked points, or points that would not split into reps -- look
  // identical from the outside. They were guessed at, and on a real ten-rep bench press the
  // guess was wrong: the athlete was told to keep the bar in frame on a clip where the detector
  // had it on 676 of 763 frames.
  if (d.trace) {
    lines.push({
      label: "Trace and reps",
      value:
        `${d.trace.points} tracked points` +
        `${d.trace.repsFound != null ? `, ${d.trace.repsFound} rep${d.trace.repsFound === 1 ? "" : "s"} found` : ", reps not segmented"}` +
        `${d.trace.velocityRejections > 0 ? `, ${d.trace.velocityRejections} side-reads dropped as impossibly fast` : ""}` +
        `${d.trace.combinedVelocityRejections ? `, ${d.trace.combinedVelocityRejections} bar points dropped for teleporting (the two hands swapping, not the bar moving)` : ""}` +
        `${
          d.trace.barPointFromBothHands != null
            ? `. Bar point built from both hands on ${d.trace.barPointFromBothHands} frames, from one hand carried back to the middle on ${d.trace.barPointFromLoneHandCarried ?? 0}, from a bare single hand (so it marks the END of the bar, not the middle) on ${d.trace.barPointFromBareLoneHand ?? 0}${d.trace.barPointSideFlipped ? `. Vision's left/right label was overruled by continuity on ${d.trace.barPointSideFlipped} of those, a swapped label puts the point a whole grip width out` : ""}` +
        `${
          d.trace.torsoStillThisTake == null
            ? ""
            : d.trace.torsoStillThisTake
              ? `. The torso held still for this lift, so its stillness was usable as a reference${d.trace.torsoJumpRejections ? ` -- ${d.trace.torsoJumpRejections} bar points dropped on frames where the whole pose read jumped` : ", and no frame disagreed with it"}`
              : ". The torso travelled on this lift, so torso stillness was not used as a reference"
        }${d.trace.torsoSpreadGrips != null ? ` (torso moved ${d.trace.torsoSpreadGrips} grip widths on the typical frame)` : ""}`
            : ""
        }` +
        `${d.trace.largestGapSeconds != null ? `, largest gap ${d.trace.largestGapSeconds}s` : ""}`,
    });
    // An empty trace has two completely different causes and they look the same from outside:
    // no hand was seen at all (framing), or a hand WAS seen and the speed filter threw it out
    // (the filter). Counted rather than inferred, because inferring it went wrong twice.
    if (d.trace.framesUsable != null) {
      lines.push({
        label: "Why frames produced no point",
        value:
          `${d.trace.framesUsable} frames gave a bar point, ` +
          `${d.trace.framesNoWristOrImplement ?? 0} had neither hand, ` +
          `${d.trace.framesVelocityRejected ?? 0} were thrown out by the speed filter`,
      });
    }
  }
  // Box-jump-only, and a DIFFERENT detector from the implement tracker directly above (a
  // wrist-implement motion-diff tracker, not a box-top finder) -- see
  // AvBodyTrackingPlugin.swift's detectBoxTopCandidate. Only shown for jump-mode sets so this
  // doesn't clutter a report for a movement that was never asked to look for a box; a jump-mode
  // set with no reading here means either this exercise isn't a box jump, or Vision genuinely
  // never got a confident read -- this field can't tell those two apart, same as the "cleared
  // the box by X cm" toast the athlete sees (which also only fires when this succeeds).
  if (r.trackingLevel === "jump") {
    lines.push({
      label: "Box detection",
      value:
        d.recording?.boxTopNormalizedY != null
          ? `found -- top surface at normalized Y ${d.recording.boxTopNormalizedY.toFixed(4)}`
          : "not detected this clip (either this exercise wasn't a box jump, or Vision never got a confident read on the box's top surface)",
    });
  }
  // Med-ball-only -- see AvCoreMlImplementDetector.swift. Only shown when this clip's
  // trackingMode actually enabled it; every other mode's framesWithCoreMlImplement stays 0.
  if (objects?.framesWithCoreMlImplement) {
    const sizeCheck = objects?.coreMlSizeCheck;
    lines.push({
      label: "Object detection (CoreML)",
      value:
        `${objects?.framesWithCoreMlImplement}/${framesTotal} frames detected${
          pct(objects?.avgCoreMlConfidence)
            ? `, avg confidence ${pct(objects?.avgCoreMlConfidence)}`
            : ""
        }` +
        (sizeCheck && sizeCheck.framesChecked > 0
          ? `, ${sizeCheck.implausibleCount}/${sizeCheck.framesChecked} implausibly sized for a real medicine ball`
          : ""),
    });
  }
  // WHAT A SCALE-FREE CAPTURE ACTUALLY MEASURED.
  //
  // When calibration fails, the capture still yields everything that needs no real-world scale:
  // rep count, tempo, velocity loss, bar-path drift as a fraction of the rep's own range, and
  // the same per rep. schema.ts says the field exists so the report can say so, and the report
  // read nothing but repCount -- so the one screen for diagnosing a failed capture showed none
  // of the evidence the failed capture had produced.
  if (d.scaleFree) {
    const sf = d.scaleFree;
    const parts = [`${sf.repCount} reps`, `${sf.concentricSeconds.toFixed(2)}s concentric`];
    if (sf.eccentricSeconds != null) parts.push(`${sf.eccentricSeconds.toFixed(2)}s eccentric`);
    if (sf.velocityLossPercent != null) {
      parts.push(`${Math.round(sf.velocityLossPercent)}% velocity loss`);
    }
    if (sf.barPathDriftPercentOfRom != null) {
      parts.push(`${Math.round(sf.barPathDriftPercentOfRom)}% bar-path drift (of ROM)`);
    }
    lines.push({ label: "Scale-free measurements", value: parts.join(", ") });
    if (sf.reps && sf.reps.length > 0) {
      lines.push({
        label: "Scale-free reps",
        value: sf.reps
          .map(
            (r) =>
              `#${r.repNumber}: ${r.concentricSeconds.toFixed(2)}s up` +
              (r.eccentricSeconds != null ? `/${r.eccentricSeconds.toFixed(2)}s down` : "") +
              `, peak at ${r.timeToPeakVelocitySeconds.toFixed(2)}s` +
              `, ${Math.round(r.relativePeakVelocity * 100)}% of best` +
              (r.depthDeg != null ? `, ${Math.round(r.depthDeg)}deg depth` : ""),
          )
          .join("; "),
      });
    }
  }

  if (d.calibration) {
    const c = d.calibration;
    const supineFrames = c.supineFullLengthFrames ?? 0;
    const totalFrames =
      c.noseToAnkleFrames + c.shoulderToAnkleFrames + supineFrames + c.unresolvedFrames;
    lines.push({
      label: "Calibration",
      value:
        c.scaleFactor != null
          ? // A SPLIT BETWEEN METHODS, NOT A SUCCESS COUNT AND THREE FAILURES.
            //
            // This read "nose-to-ankle on 86/1251 frames, shoulder-to-ankle FALLBACK on
            // 977/1251" and was taken to mean 86 frames worked and the rest were lost -- by
            // the person who knows this system best, on 2026-09-21. The numbers sum to the
            // total; each names how many frames took that route. Say the total that resolved
            // first, then the split, and never call the common route a fallback: filmed from
            // behind, which is how athletes actually film, the nose is not visible and the
            // shoulder route is the NORMAL one. It carries the set.
            `succeeded on ${c.noseToAnkleFrames + c.shoulderToAnkleFrames + supineFrames}/${totalFrames} frames ` +
            `(${c.unresolvedFrames} resolved nothing) -- measured the athlete directly ` +
            `nose-to-ankle on ${c.noseToAnkleFrames}, from the shoulders on ` +
            `${c.shoulderToAnkleFrames}, lying-flat full-length on ${supineFrames}`
          : `failed -- unresolved on ${c.unresolvedFrames}/${totalFrames} frames. Either no frame ` +
            `showed ankles plus nose/shoulders, or the body was too foreshortened to measure ` +
            `(pointing away from the lens -- e.g. a bench filmed from the head or foot of the ` +
            `bench rather than square to its side)`,
    });

    // WHAT EACH SOURCE MEASURED, NOT JUST WHICH ONE WON.
    //
    // The line above says whether a scale was found. It does not say what any source measured,
    // which is the only thing that explains a scale being wrong. Three takes in a row came back
    // with a range of motion several times too short, and each diagnosis worked backwards from
    // that one number to guess which source had misread and by how much -- inference, wrong more
    // often than right. The measurements themselves are here now: a plate's diameter in pixels
    // and how many frames agreed on it, a shoulder span and its frame count, the scale each
    // derived, and whether anything corroborated the winner. A plate detector that has locked
    // onto a plate on the rack behind the lifter says so as a diameter nothing like a plate at
    // that distance, instead of only as a wrong number four steps downstream.
    if (c.scaleCandidates && c.scaleCandidates.length > 0) {
      lines.push({
        label: "Scale sources",
        value: c.scaleCandidates
          .map((candidate) => {
            // Pixels for every source. The shoulder read used to be labelled "units", which
            // read as a different coordinate space and invited exactly the wrong conclusion
            // when two sources disagreed -- the body landmarks are scaled by frame width and
            // height on the way in (see visionJointsToWorldLandmarks), so a shoulder span and
            // a plate diameter are directly comparable pixel measurements of the same frame.
            const measured =
              candidate.measured != null
                ? ` from ${Math.round(candidate.measured * 100) / 100}px`
                : "";
            const samples = candidate.samples != null ? ` over ${candidate.samples} frames` : "";
            // WHAT IT SAID, AND WHAT IT WAS WORTH. A blend is a weighted mean and reading one
            // without the weights is reading half of it -- see docs/camera-tracking-notes.md,
            // "Four lifts beside OVR, 2026-10-04", where the ruler that matched the sensor
            // exactly was outweighed and the export could not show by what.
            const worth =
              candidate.weightPct != null
                ? ` [${candidate.weightPct}% of the blend${
                    candidate.uncertainty != null ? `, uncertainty ${candidate.uncertainty}` : ""
                  }]`
                : "";
            return `${candidate.source}: ${candidate.scale.toPrecision(3)} m/unit${measured}${samples}${worth}`;
          })
          .join("; "),
      });
      lines.push({
        label: "Scale agreement",
        value: c.scaleCorroborated
          ? `two or more sources agreed -- ${c.scaleSource ?? "unknown"} used`
          : c.scaleCandidates.length > 1
            ? `sources DISAGREED, so nothing corroborated the number. ${c.scaleSource ?? "none"} ` +
              `was used because it is the most trustworthy of them` +
              (c.scaleOutliers && c.scaleOutliers.length > 0
                ? ` -- ${c.scaleOutliers
                    .map((o) => `${o.source} was ${o.ratioToChosen}x it`)
                    .join(", ")}`
                : "")
            : `only one source could measure anything, so nothing corroborated it`,
      });
    }

    // WHAT WAS THROWN OUT BEFORE ANYTHING WAS RANKED.
    //
    // Every candidate is checked against the athlete's own height first: the body span the pose
    // measured, times that scale, is how tall it says the athlete is. A scale that puts a 5'10"
    // lifter at sixteen inches is measuring something other than what it thinks it is, whatever
    // source it came from, and it is dropped rather than ranked. This says which and how far off,
    // because a silently dropped source is the same kind of invisible as the wrong number it
    // replaced.
    if (c.scalesRejectedAsImplausible && c.scalesRejectedAsImplausible.length > 0) {
      lines.push({
        label: "Scales rejected",
        value: c.scalesRejectedAsImplausible
          .map((r) => `${r.source} (it would make the athlete ${r.impliedHeightIn}in tall)`)
          .join("; "),
      });
    }
    // THE YARDSTICK STOOD DOWN. It would have convicted most of the rulers, so the rulers were kept
    // and the yardstick is the thing to look at (the 10-30 Pendlay row: a grip of 52.7 units on a
    // 70-unit shoulder span, 2 of 3 rulers "implausible", the one survivor 53% high). A reader
    // needs to see that a candidate was ADMITTED by this rule rather than never questioned.
    if (c.scaleYardstickAbstained && c.scaleYardstickAbstained.length > 0) {
      lines.push({
        label: "Yardstick stood down",
        value: c.scaleYardstickAbstained
          .map(
            (a) =>
              `${a.yardstick} would have rejected ${a.wouldHaveRejected.length} of the rulers (${a.wouldHaveRejected
                .map((r) => `${r.source}${r.impliedGripIn != null ? ` grip ${r.impliedGripIn}in` : ` height ${r.impliedHeightIn}in`}`)
                .join(", ")}); kept them and distrusted the yardstick`,
          )
          .join("; "),
      });
    }

    // WHAT THE DETECTOR ACTUALLY BOXED, NOT JUST HOW WIDE IT CAME OUT.
    //
    // The plate read has been wrong on every take so far and was rejected correctly each time,
    // and the only way to ask why was to reason backwards from the implied athlete height. A
    // bumper plate is a disc: boxed properly it comes out near square, on the bar, near the
    // hands. An aspect ratio far off 1, or a box sitting at the edge of frame, says the detector
    // found something that is not a plate -- a rack upright, a bench end, the whole loaded bar.
    if (c.referenceObject) {
      const o = c.referenceObject;
      lines.push({
        label: "Reference object boxed",
        value:
          `${o.label}: ${Math.round(o.medianWidthPx)} x ${Math.round(o.medianHeightPx)}px ` +
          `(aspect ${o.aspectRatio}, a plate should be near 1), centred at ` +
          `${Math.round(o.medianCenterXNorm * 100)}% across / ${Math.round(o.medianCenterYNorm * 100)}% up the frame, ` +
          `confidence ${pct(o.minConfidence)}-${pct(o.maxConfidence)} over ${o.samples} frames` +
          // What the plate's weight in the blend was actually decided by: the take-level mean
          // confidence and the box uncertainty it floored to. A plate stating 0.084 and one
          // stating 0.212 differ by six times the weight and looked identical in this report.
          (o.meanCoreMlConfidence == null
            ? ", take confidence not recorded"
            : `, take confidence ${pct(o.meanCoreMlConfidence)}`) +
          (o.boxUncertaintyFraction == null
            ? ", box uncertainty not recorded"
            : `, box uncertainty ${o.boxUncertaintyFraction}`),
      });
      // The hand span is measured off the wrists in the same raw pixels, with no calibration
      // involved, which is what makes it usable as a check when calibration itself has failed --
      // the one case where the athlete-height check switches itself off and the plate is the only
      // source left. A plate is 45cm and a bench grip runs 35-95cm, so a real plate lands between
      // roughly a quarter and two and a half times the span.
      if (c.gripWidthPx != null) {
        const ratio = c.gripWidthPx > 0 ? Math.round((o.medianWidthPx / c.gripWidthPx) * 100) / 100 : null;
        lines.push({
          label: "Plate against the hands",
          value:
            `hands measured ${Math.round(c.gripWidthPx)}px apart` +
            `${ratio != null ? `, so that box is ${ratio}x the hand span` : ""}` +
            `${c.plateRejectedAgainstGrip ? " -- rejected, no plate is that size next to a grip" : ""}`,
        });
      }
    }

    // WHY THE REFERENCE-OBJECT SCALE WAS REFUSED, NOT JUST THAT IT WAS.
    //
    // Three different failures used to arrive as one word. A box that is not a disc means the
    // model boxed a rack upright or a bench end and wants retraining; a real plate too far from
    // the athlete means the lock drifted onto somebody else's bar and the camera framing or the
    // gate is the story; a size that cannot sit next to that grip is a threshold question. They
    // call for three different responses and were indistinguishable on this page.
    if (c.plateRejectedReasons != null && c.plateRejectedReasons.length > 0) {
      const explain: Record<string, string> = {
        size_vs_grip: "wrong size next to that grip",
        aspect_ratio: "not disc-shaped -- boxed something that is not a plate",
        too_far_from_athlete: "a real plate, but not the athlete's -- too far from the hands",
      };
      lines.push({
        label: "Plate read refused because",
        value: c.plateRejectedReasons.map((r) => explain[r] ?? r).join("; "),
      });
    }

    // THE OTHER HALF OF EVERY RANGE-OF-MOTION NUMBER.
    //
    // Range of motion is the scale multiplied by how far the tracked point travelled along the
    // movement axis. Every line above describes the scale. None described the travel, so a
    // short reading has been indistinguishable from a scale error for four takes running, and
    // each diagnosis assumed the scale because that was the only half on the page.
    //
    // Read it against the plate diameter on the line above, which is a known 45cm in the same
    // pixels: a bench press travels roughly three quarters of a plate. A trace that moved a
    // sixth of one did not follow the bar through a rep, whatever the scale says.
    if (c.traceTravelAlongCm != null || c.traceTravelAlongPx != null) {
      const cm = c.traceTravelAlongCm;
      const px = c.traceTravelAlongPx;
      const acrossCm = c.traceTravelAcrossCm;
      lines.push({
        label: "Trace travel",
        value:
          `${cm != null ? `${Math.round(cm * 10) / 10}cm` : "?"} along the movement axis` +
          `${px != null ? ` (${Math.round(px)}px at the chosen scale)` : ""}` +
          `${acrossCm != null ? `, ${Math.round(acrossCm * 10) / 10}cm across` : ""}`,
      });
      if (c.tracePointsDroppedOffAxis != null && c.tracePointsDroppedOffAxis > 0) {
        lines.push({
          label: "Off-bar frames dropped",
          value:
            `${c.tracePointsDroppedOffAxis} frames sat more than 25cm off the bar's own line ` +
            `and were thrown out before anything was measured`,
        });
      }
      lines.push({
        label: "Movement axis",
        value:
          c.axisSource === "grip"
            ? `measured from the bar itself, across ${c.gripPairsUsed ?? 0} grip pairs`
            : `fell back to the trace's own principal component -- the grip pair never held ` +
              `(${c.gripPairsUsed ?? 0} pairs), so the direction of the lift is inferred from ` +
              `the motion rather than measured from the bar`,
      });
    }
  }
  return lines;
}

// Deterministic pattern-matching against known "this probably isn't right" signatures -- not
// an LLM call (nothing here needs judgment, just threshold checks against numbers this file
// already has in hand from formatTrackingDiagnostics/formatDataPoints' own data), but the
// direct answer to "can something flag the bad ones for us" instead of a human reading every
// entry by hand looking for it. Ranked roughly by how directly each one points at "why
// tracking probably failed" -- e.g. the reader not completing explains everything else about
// to be true of the same set, so it's checked (and returned alone, via the early `else`) ahead
// of a duration mismatch that's really the same underlying symptom read a different way.
// A LOAD OUTSIDE THESE IS A TYPING ERROR, NOT A LIFT. The floor sits under an empty women's
// bar (33 lb) with room for a dumbbell or a bare technique bar; the ceiling is well past the
// heaviest lift anyone has recorded. Neither is a judgement about the athlete -- they are the
// range outside which the number cannot be what somebody meant to type.
export const IMPLAUSIBLE_LOAD_MIN_LBS = 5;
export const IMPLAUSIBLE_LOAD_MAX_LBS = 1000;

// The fastest a loaded barbell actually moves, from published velocity-based-training data --
// roughly 1.5-2.2 m/s at the top end, for deliberately explosive empty-bar or speed work. Sits
// well BELOW bar-tracking.ts's MAX_PLAUSIBLE_LIFT_VELOCITY_MPS (3), and that gap is the point:
// that constant is a per-frame glitch filter tuned not to throw away real data, this one is a
// statement about the sport. Nothing is filtered or rescaled against this -- it only decides
// whether an entry gets a line saying its numbers are not physically reachable.
const PUBLISHED_BARBELL_PEAK_CEILING_MPS = 2.2;

function computeFlags(r: TrackedSetRow): string[] {
  const flags: string[] = [];
  const d = r.trackingDiagnostics as TrackingDiagnostics | null | undefined;
  const mode = r.trackingLevel;

  // THE GRAVITY RULER, WHICH NEEDED NO SENSOR TO SAY THIS.
  //
  // A flat jump's flight time gives a height that depends on nothing but frames and 9.81, so
  // its ratio to the height the trace reported IS this take's scale error, measured. See
  // gravity-ruler.ts. It is stated whether it is good news or bad: a take that comes back at
  // 1.02 is a take we now know was right, and that is worth as much as catching a wrong one.
  if (d?.gravity) {
    const { scaleErrorRatio, uncertaintyFraction, repsUsed } = d.gravity;
    const offBy = Math.abs(scaleErrorRatio - 1);
    // Only call it wrong when it is outside its own measurement error -- claiming a 4% error
    // from a reading good to 6% is reporting noise as a finding.
    if (offBy > uncertaintyFraction) {
      flags.push(
        `Gravity says this take's scale is ${scaleErrorRatio}x, measured over ${repsUsed} flat ` +
        `rep${repsUsed === 1 ? "" : "s"} from flight time alone (+-${Math.round(uncertaintyFraction * 100)}%). ` +
        `Flight time needs no ruler, so every distance, velocity and watt in this take is off by ` +
        `about that factor.`,
      );
    }
  }

  // A SET REPEATS ITSELF. An athlete's range of motion does not change between rep 3 and rep 4,
  // so a rep that covered a different distance is the tracker disagreeing with itself.
  const consistencyFlag = repConsistencyFlag(d?.repConsistency ?? null, r.reps == null ? null : Number(r.reps));
  if (consistencyFlag) flags.push(consistencyFlag);

  // WHETHER THIS MODE HAS EVER BEEN CHECKED AGAINST ANYTHING.
  //
  // Every camera number carries the same accuracy caveat, which says the same thing about a back
  // squat filmed against real lifts and a golf swing whose every threshold is a guess nobody has
  // held against a real swing. A reader cannot tell those apart, and the difference is the whole
  // question of how much weight to put on the row in front of them.
  const validation = validationNote(r.trackingLevel);
  if (validation && !validation.startsWith("This mode has been checked")) flags.push(validation);

  // FIRST, BECAUSE IT EXPLAINS EVERY OTHER SILENCE BELOW.
  //
  // Almost every check in this function reads `d`. A set that arrived without diagnostics
  // therefore fails none of them, and used to be excluded from the report entirely -- so a
  // capture that ran, produced numbers, and lost its own explanation looked exactly like a
  // capture that never happened. Now it is here, and it says which one it is, so nobody reads
  // an entry with no flags on it as an entry with nothing wrong.
  if (!d) {
    flags.push(
      "No pipeline diagnostics were saved for this set -- the numbers below are all that " +
        "survived, and nothing here can say how they were arrived at",
    );
  }

  if (d?.recording?.readerStatus && d.recording.readerStatus !== "completed") {
    flags.push(
      `Analysis stopped early (reader status "${d.recording.readerStatus}")` +
        (d.recording.readerErrorMessage ? `: ${d.recording.readerErrorMessage}` : ""),
    );
  } else if (
    d?.recording?.assetDurationSeconds != null &&
    d.recording.assetDurationSeconds > 5 &&
    // A generous floor -- even heavy frame-sampling shouldn't land below ~5 analyzed frames
    // per real second of footage. A genuine miss here is the exact "recording confirmed long
    // in person, only a couple seconds of it ever got analyzed" pattern that motivated adding
    // assetDurationSeconds/readerStatus at all, without needing to know this specific clip's
    // sample rate to catch it.
    d.recording.frameCount < d.recording.assetDurationSeconds * 5
  ) {
    flags.push(
      `Recording is ~${Math.round(d.recording.assetDurationSeconds)}s but only ${
        d.recording.frameCount
      } frames were analyzed -- analysis likely stopped early`,
    );
  }

  // Candidate root causes for a stalled/short analysis pass -- checked independently of the
  // reader-status/duration-mismatch flags above (a set can be flagged for both: "analysis
  // stopped early" plus "here's a real reason why").
  if (d?.recording?.thermalState === "serious" || d?.recording?.thermalState === "critical") {
    flags.push(`Device was thermally throttled during analysis (thermal state "${d.recording.thermalState}")`);
  }
  if (
    d?.recording?.visionFailureCount != null &&
    d.recording.visionFailureCount > 0 &&
    d.recording.frameCount > 0 &&
    d.recording.visionFailureCount / d.recording.frameCount > 0.1
  ) {
    flags.push(
      `Vision failed outright (not just "no body") on ${d.recording.visionFailureCount}/${d.recording.frameCount} analyzed frames`,
    );
  }
  if (d?.recording?.freeDiskSpaceBytes != null && d.recording.freeDiskSpaceBytes < 500 * 1024 * 1024) {
    flags.push(
      `Device was low on free storage during analysis (${
        Math.round((d.recording.freeDiskSpaceBytes / 1024 / 1024 / 1024) * 10) / 10
      }GB free)`,
    );
  }

  // Logged rep count vs. how many reps tracking actually produced -- the single most direct
  // "did this set undercount" signal there is. Only checked on modes that report discrete reps
  // (bar_path/full via repBreakdown, jump via jumpBreakdown) and only when the athlete actually
  // logged a rep count to compare against.
  //
  // BOTH DIRECTIONS NOW. This used to say "under-counting only, deliberately," on the reasoning
  // that summarizeTrackedSet's phantom-phase filtering already leans conservative against
  // over-counting and that flagging it risks a false positive on a set the athlete logged
  // wrong. A bench set logged at 10 came back with 15 and carried no flag, which settles the
  // first half; and the second half has the cost backwards. A false positive here is one line
  // in an admin diagnostics report that a human reads and dismisses. A missed over-count is
  // five phantom reps averaged into the set's velocity, range of motion and velocity loss, with
  // nothing anywhere saying so.
  // Skipped entirely when the pipeline DELIBERATELY withheld its numbers. Those outcomes
  // store an all-zero metrics row, so this check would read zero tracked reps and report
  // "Logged 10 reps but tracking only found 0" -- which points at the wrong thing. Tracking
  // found reps in that take; they were thrown away on purpose because the scale behind them
  // was wrong, and the outcome's own message already says so. Seen on a real bench set that
  // showed this flag, "Calibration unresolved on 78% of frames", and a 299cm range-of-motion
  // warning all at once, three symptoms of one cause presented as three problems.
  const withheldDeliberately =
    d?.outcome === "empty_implausible_scale" ||
    d?.outcome === "empty_calibration_failed" ||
    d?.outcome === "empty_no_clean_read";
  const loggedReps = r.reps && !withheldDeliberately ? parseInt(r.reps, 10) : null;
  if (loggedReps && loggedReps > 0) {
    // "scale_free_only" is NOT in withheldDeliberately above, deliberately. That outcome did
    // find and count reps -- it only withheld the measurements that needed a real-world scale --
    // so the count is worth checking against what the athlete logged, the same as any tracked
    // set. It just does not live in repBreakdown, which stays empty because the per-rep velocity
    // fields there are non-null and there is no honest velocity to put in them.
    const trackedReps = Array.isArray(r.repBreakdown) && r.repBreakdown.length > 0
      ? r.repBreakdown.length
      : d?.scaleFree?.repCount != null
        ? d.scaleFree.repCount
        : Array.isArray(r.jumpBreakdown)
          ? r.jumpBreakdown.length
          : Array.isArray(r.repBreakdown)
            ? r.repBreakdown.length
            : null;
    if (trackedReps != null && trackedReps < loggedReps) {
      flags.push(`Logged ${loggedReps} reps but tracking only found ${trackedReps}`);
    }
    // A TAKE THAT CONTRADICTS ITSELF, CAUGHT WITHOUT A BAR SENSOR.
    //
    // Mean velocity times the concentric duration is a distance, and it has to be the range of
    // motion. The same trace produced both, so when they disagree the trace is not describing
    // one object moving: it is describing a point that wandered. Scott's bench, 2026-09-23 --
    // 0.70 m/s over 0.79s is 55cm of travel on a rep measured at 36cm, and that same 1.54x is
    // why the peak came back at twice the sensor's.
    //
    // Worth flagging even now that the velocities are differenced over a smoothed position
    // (computeSpeeds in bar-tracking.ts), because that is a mitigation rather than a cure. This
    // is the check that says whether it worked, on every take, for free. The 25% tolerance is
    // loose on purpose: a real velocity profile is not a rectangle, so mean times duration is
    // only ever approximately the distance, and a flag that fires on honest takes gets ignored.
    const meanV = r.meanVelocityMps == null ? null : Number(r.meanVelocityMps);
    const concS = r.concentricSeconds == null ? null : Number(r.concentricSeconds);
    const romCm = r.romCm == null ? null : Number(r.romCm);
    if (meanV && concS && romCm && romCm > 0) {
      const impliedCm = meanV * concS * 100;
      const ratio = impliedCm / romCm;
      if (ratio > 1.25 || ratio < 0.75) {
        flags.push(
          `This take disagrees with itself: mean velocity ${meanV} m/s over a ${concS}s concentric `
          + `is ${Math.round(impliedCm)}cm of travel, but its range of motion is ${Math.round(romCm)}cm `
          + `(${ratio.toFixed(2)}x). Velocity is summed step to step and range of motion measured end `
          + `to end, so a gap like this means the tracked point wandered -- check tracePathCm against `
          + `traceDisplacementCm below.`,
        );
      }
    }
    // THE LOAD ITSELF, BECAUSE EVERY WATT ON THE ROW IS MULTIPLIED BY IT.
    //
    // Scott filmed a 135 lb bench and the set was logged at 1 lb -- a typo, and a completely
    // ordinary one. The pipeline did exactly as told: mass times gravity times velocity gave
    // 12 W peak and 5 W mean, numbers that are off by more than a hundredfold, sitting on the
    // report beside velocities that were fine. Nothing anywhere said the load was the problem,
    // so the only reading available was "the power maths is broken".
    //
    // Power is the one metric with a hand-typed input, so it is the one that can be wrong for a
    // reason that has nothing to do with the camera. The flag says which.
    const loggedWeight = r.weight == null ? null : Number.parseFloat(r.weight);
    if (loggedWeight != null && Number.isFinite(loggedWeight) && loggedWeight > 0) {
      const unit = (r.weightUnit ?? "lbs").toLowerCase();
      const lbs = unit.startsWith("kg") ? loggedWeight * 2.20462 : loggedWeight;
      if (lbs < IMPLAUSIBLE_LOAD_MIN_LBS) {
        flags.push(
          `Logged load is ${r.weight} ${r.weightUnit ?? "lbs"}, which is below anything a barbell `
          + `set is done at -- the watts on this row are computed from it and are wrong by however `
          + `far the real load was. Velocity and range of motion do not use load and are unaffected.`,
        );
      } else if (lbs > IMPLAUSIBLE_LOAD_MAX_LBS) {
        flags.push(
          `Logged load is ${r.weight} ${r.weightUnit ?? "lbs"}, past any lift on record -- likely a `
          + `unit or typing error, and the watts on this row inherit it.`,
        );
      }
    }
    // THE OTHER DIRECTION, WHICH WAS NEVER CHECKED AND IS THE WORSE ONE.
    //
    // Only the short case was flagged. Finding MORE reps than were logged is the case that
    // corrupts the set: every phantom rep is averaged into the set's mean velocity, its range
    // of motion and its velocity loss, so a take that split noise into extra reps reports a
    // quietly wrong number for the whole set rather than an obviously missing one. A bench set
    // logged at 10 came back with 15 and carried no flag at all.
    //
    // Not an error. Going two past the prescription is a normal thing to do, and the athlete is
    // the only one who knows. The size of the gap is what makes it worth reading.
    if (trackedReps != null && trackedReps > loggedReps) {
      flags.push(
        `Logged ${loggedReps} reps but tracking found ${trackedReps} -- the set's averages are ` +
          `built from all ${trackedReps}`,
      );
    }
  }

  // A REPORTED SPEED NO BARBELL LIFT REACHES.
  //
  // MAX_PLAUSIBLE_LIFT_VELOCITY_MPS (3 m/s, in bar-tracking.ts) is a per-FRAME spike filter,
  // set deliberately generous so it only ever throws out obvious glitch samples. It is not a
  // claim about what a rep can do, and its own comment says so: published VBT data tops out
  // around 1.5-2.2 m/s even for deliberate empty-bar speed work. So a set can report a peak of
  // 2.8 m/s -- every frame under the spike ceiling, every filter satisfied, and the number
  // still impossible for the movement.
  //
  // That is what a scale factor read too large looks like from here: every distance, and so
  // every speed, inflated by the same factor, with nothing downstream able to tell. Flagged
  // rather than corrected, because which of the three scale sources went wrong is a question
  // for the calibration section of this same entry, and because no number here is trustworthy
  // enough yet to correct another one with.
  //
  // Bar modes only. A medicine-ball throw, a kettlebell swing and a golf swing all legitimately
  // move faster than this and have their own ceilings.
  if (
    (mode === "bar_path" || mode === "full") &&
    r.peakVelocityMps != null &&
    r.peakVelocityMps > PUBLISHED_BARBELL_PEAK_CEILING_MPS
  ) {
    flags.push(
      `Reported peak bar speed ${r.peakVelocityMps} m/s is above anything a loaded barbell lift ` +
        `reaches (published VBT tops out near ${PUBLISHED_BARBELL_PEAK_CEILING_MPS} m/s) -- ` +
        `check the calibration section below, an over-large scale inflates every distance and ` +
        `speed by the same factor`,
    );
  }

  // The phone's diagnostics did not validate. The set was saved anyway (Rule #1); this says which
  // fields were wrong so the fault can be found.
  const issues = (d as { validationIssues?: string[] | null } | null | undefined)?.validationIssues;
  if (issues && issues.length > 0) {
    flags.push(`The phone's diagnostics did not validate and were replaced by this note: ${issues.join("; ")}`);
  }

  if (d?.bodyPose?.avgWristConfidence != null && d.bodyPose.avgWristConfidence < 0.3) {
    flags.push(`Very low body-tracking confidence (${pct(d.bodyPose.avgWristConfidence)})`);
  }

  if (
    mode &&
    OBJECT_TRACKER_MODES.has(mode) &&
    d?.objectDetection &&
    d.objectDetection.framesWithLeftImplement === 0 &&
    d.objectDetection.framesWithRightImplement === 0
  ) {
    flags.push("Object tracker never locked onto the implement for this whole clip");
  }

  if (d?.calibration) {
    const c = d.calibration;
    // supineFullLengthFrames is the third real calibration path (bench/lying sets,
    // where the upright-only paths are deliberately zero). Leaving it out of the
    // denominator flagged every successful bench calibration as "unresolved".
    const totalFrames =
      c.noseToAnkleFrames +
      c.shoulderToAnkleFrames +
      (c.supineFullLengthFrames ?? 0) +
      c.unresolvedFrames;
    if (totalFrames > 0 && c.unresolvedFrames / totalFrames > 0.5) {
      flags.push(`Calibration unresolved on ${Math.round((c.unresolvedFrames / totalFrames) * 100)}% of frames`);
    }
  }

  return flags;
}

export type TrackingReportEntry = {
  date: string;
  // Stable within one report, meaningless outside it -- see buildEntries.
  athleteLabel: string;
  exerciseName: string;
  setNumber: number;
  /** Which side of a unilateral lift this take filmed; null on a bilateral lift or a row saved
   *  before sides existed (shared/unilateral-sides.ts). */
  side: "left" | "right" | null;
  reps: string | null;
  weight: string | null;
  weightUnit: string | null;
  trackingMode: string;
  movementType: string | null;
  methodology: string | null;
  dataPoints: ReportField[];
  trust: ReportField[];
  device: ReportField[];
  diagnostics: ReportField[];
  // Deterministic anomaly flags -- see computeFlags' own comment. Empty array (not omitted)
  // when nothing looked wrong, so a consumer can render "no flags" distinctly from "not
  // checked yet."
  flags: string[];
  // Simple average of every confidence signal this set actually has (wrist, motion-diff
  // implement, CoreML detection, and any per-rep/per-set trust scores), normalized to 0-1 --
  // a single sortable number for the admin UI's "show me the low-confidence ones" filter, not
  // a replacement for reading the individual signals above it. Null when nothing here produced
  // a confidence number at all (an empty/untracked set).
  overallConfidence: number | null;
};

function computeOverallConfidence(r: TrackedSetRow): number | null {
  const d = r.trackingDiagnostics as TrackingDiagnostics | null | undefined;
  // bodyPose/objectDetection confidences are already 0-1 (Vision/CoreML's own convention);
  // trust scores (SetTrustScore/RepTrustScore.score, e.g. blendSpeedEstimates' 30/60/90) are
  // 0-100. Averaging them together unnormalized used to silently produce nonsense -- a set
  // leaning on trust scores could return an "overallConfidence" of 30-90, which the client
  // then reads as a 0-1 fraction (>=0.7 is "high"), so anything with a trust score at all
  // trivially read as "high" regardless of what it actually said. Every value pushed here
  // must be 0-1 before it goes in.
  const values: number[] = [];
  if (d?.bodyPose?.avgWristConfidence != null) values.push(d.bodyPose.avgWristConfidence);
  if (d?.objectDetection?.avgImplementConfidence != null) values.push(d.objectDetection.avgImplementConfidence);
  if (d?.objectDetection?.avgCoreMlConfidence != null) values.push(d.objectDetection.avgCoreMlConfidence);
  // medBallTrustScore is just the hardest rep's own trust (see medBallPeakSpeedMps's own
  // comment) -- once real per-rep data exists, using both would double-count that one rep
  // instead of averaging across the whole set the way trustScores (bar_path's per-rep array)
  // already does below.
  const medBallRepEntries = Array.isArray(r.medBallRepBreakdown)
    ? (r.medBallRepBreakdown as { trust: SetTrustScore }[])
    : [];
  const trustArrays: (SetTrustScore | RepTrustScore | null | undefined)[] = [
    r.swingTrustScore as SetTrustScore | null,
    medBallRepEntries.length > 0 ? null : (r.medBallTrustScore as SetTrustScore | null),
    r.kbSwingTrustScore as SetTrustScore | null,
    ...medBallRepEntries.map((rep) => rep.trust),
    ...((Array.isArray(r.trustScores) ? (r.trustScores as RepTrustScore[]) : [])),
  ];
  for (const t of trustArrays) {
    if (t?.score != null) values.push(t.score / 100);
  }
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, v) => a + v, 0) / values.length) * 100) / 100;
}

// Shared assembly step both formatTrackingReport (plain text) and the JSON entries route build
// on -- one pass over the rows, so the two views of this same data can't drift apart.
function buildEntries(rows: TrackedSetRow[]): TrackingReportEntry[] {
  // "Athlete 1", "Athlete 2", ... numbered in the order they first appear in
  // this report. Two sets by the same person share a label, which is all the
  // diagnostic needs; the labels mean nothing outside this one response and
  // nothing maps them back to a user. Numbering by appearance rather than by
  // id also keeps the id itself from leaking through the ordering.
  const labelByAthlete = new Map<number, string>();
  const labelFor = (athleteId: number) => {
    const existing = labelByAthlete.get(athleteId);
    if (existing) return existing;
    const label = `Athlete ${labelByAthlete.size + 1}`;
    labelByAthlete.set(athleteId, label);
    return label;
  };

  // ONE UNREADABLE ROW MUST NOT BLIND THE PAGE THAT EXISTS TO READ THEM.
  //
  // trackingDiagnostics is a `json` column with no database-level constraint, and its shape has
  // grown steadily -- bodyPose, objectDetection, trace and calibration were each added after
  // rows already existed. The insert schema requires them, so anything written through the API
  // today is complete; anything written before a field existed, or by any path that skips
  // validation, is not. A row missing bodyPose threw
  // "Cannot read properties of undefined (reading 'framesWithBody')" and took the WHOLE report
  // down with a 500 -- found by seeding a set whose diagnostics carried only an outcome.
  //
  // That is the wrong failure mode whatever put the row there. This page exists to investigate
  // captures that went wrong, so a capture that went wrong enough to write a partial row is
  // precisely when an admin needs the other nineteen entries. The bad row is now reported AS a
  // bad row -- which is itself a finding worth seeing -- and the rest of the report renders.
  const readable: TrackingReportEntry[] = [];
  for (const r of rows) {
    try {
      readable.push(buildEntry(r, labelFor));
    } catch (err) {
      readable.push({
        ...minimalEntry(r, labelFor),
        flags: [
          `This set's diagnostics could not be read (${
            err instanceof Error ? err.message : "unknown error"
          }). The capture data is stored but incomplete -- everything else on this set is still shown.`,
        ],
      });
    }
  }
  return readable;
}

/** The little that can be said about a row whose diagnostics blob is unreadable: the identifying
 *  columns, which live in real columns rather than the JSON, and nothing derived from it. */
function minimalEntry(
  r: TrackedSetRow,
  labelFor: (athleteId: number) => string,
): TrackingReportEntry {
  const mode = (r.trackingLevel ?? "unknown") as string;
  return {
    date: typeof r.date === "string" ? r.date : new Date(r.date as never).toISOString().slice(0, 10),
    athleteLabel: labelFor(r.athleteId),
    exerciseName: r.exerciseName,
    setNumber: r.setNumber,
    side: r.side ?? null,
    reps: r.reps ?? null,
    weight: r.weight ?? null,
    weightUnit: r.weightUnit ?? null,
    trackingMode: mode,
    methodology: null,
    dataPoints: [],
    trust: [],
    device: [],
    diagnostics: [],
    flags: [],
    overallConfidence: null,
  } as unknown as TrackingReportEntry;
}

function buildEntry(
  r: TrackedSetRow,
  labelFor: (athleteId: number) => string,
): TrackingReportEntry {
  {
    // Guaranteed non-null -- see formatCaptureDeviceInfo's own comment.
    const mode = r.trackingLevel!;
    return {
      date: r.date,
      athleteLabel: labelFor(r.athleteId),
      // NAMED, NOT DROPPED. exerciseId on the log entry is nullable, so a set whose exercise
      // could not be resolved at save time arrives here with no name. The query used to inner-join
      // it away, which made a real capture invisible; showing it as unidentified says what is
      // actually true, the same way an entry that arrived without diagnostics says so.
      exerciseName: r.exerciseName ?? "(exercise no longer resolves)",
      setNumber: r.setNumber,
      side: r.side ?? null,
      reps: r.reps,
      weight: r.weight,
      weightUnit: r.weightUnit,
      trackingMode: mode,
      movementType: r.movementType,
      methodology: METHODOLOGY[mode] ?? null,
      dataPoints: formatDataPoints(r),
      trust: formatTrust(r),
      device: formatCaptureDeviceInfo(r),
      diagnostics: formatTrackingDiagnostics(r),
      flags: computeFlags(r),
      overallConfidence: computeOverallConfidence(r),
    };
  }
}

// JSON counterpart to formatTrackingReport, for the admin UI to render as real cards instead of
// a single plain-text blob -- see this file's top comment on why the plain-text route stays as
// it is (a person or an agent reads that one directly; nothing else consumes it as a UI).
export function buildTrackingReportEntries(rows: TrackedSetRow[]): TrackingReportEntry[] {
  return buildEntries(rows);
}

export function formatTrackingReport(rows: TrackedSetRow[]): string {
  if (rows.length === 0) {
    return "No tracked sets yet. Nothing has been recorded with a camera tracking mode enabled.";
  }
  const seenModes = new Set<string>();
  const blocks: string[] = [];
  const entries = buildEntries(rows);
  const flaggedCount = entries.filter((e) => e.flags.length > 0).length;

  for (const e of entries) {
    const header = `${e.flags.length > 0 ? "⚠ " : ""}${e.date}  ${e.athleteLabel} -- ${e.exerciseName} (set ${
      e.setNumber
    }${e.side ? `, ${e.side} side` : ""}${e.reps ? `, ${e.reps} reps` : ""}${
      e.weight ? `, ${e.weight}${e.weightUnit ? ` ${e.weightUnit}` : ""}` : ""
    })`;
    const showMethodology = e.methodology && !seenModes.has(e.trackingMode);
    if (showMethodology) seenModes.add(e.trackingMode);

    blocks.push(
      [
        header,
        // Right under the header, ahead of everything else -- the whole point of a flag is
        // that it's the first thing worth reading, not something to notice only after already
        // reading every data point and diagnostics line looking for what's wrong.
        ...e.flags.map((f) => `  ⚠ FLAGGED: ${f}`),
        `  Tracking mode: ${e.trackingMode}${e.movementType ? ` (movement type: ${e.movementType})` : ""}`,
        showMethodology ? `  How this mode works: ${e.methodology}` : null,
        ...e.device.map((f) => `  ${f.label}: ${f.value}`),
        ...e.dataPoints.map((f) => `  ${f.label}: ${f.value}`),
        ...e.trust.map((f) => `  ${f.label}: ${f.value}`),
        e.dataPoints.length === 0 ? "  (no data points recorded for this set)" : null,
        ...e.diagnostics.map((f) => `  ${f.label}: ${f.value}`),
      ]
        .filter((l): l is string => l != null)
        .join("\n"),
    );
  }

  return (
    `Forge tracking report -- ${rows.length} most recent tracked set${rows.length === 1 ? "" : "s"}, newest first.\n` +
    `Each entry lists every data point that mode records and, the first time a mode appears, a short methodology note.\n` +
    `${flaggedCount > 0 ? `${flaggedCount} of ${rows.length} sets below are flagged (⚠) for a likely tracking problem.` : "No sets below are flagged."}\n\n` +
    blocks.join("\n\n")
  );
}
