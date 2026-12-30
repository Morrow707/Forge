import { boxHeightInchesFromSets } from "@/lib/box-height-for-set";
import { useEffect, useRef, useState, type TouchEvent } from "react";
import { msg, useT } from "@/i18n";
import { TranslatableText } from "@/components/translatable-text";
import { eachSideSuffix } from "@shared/prescription-laterality";
import { bodyOfSave, captureToken, isRepeatOfConfirmedSave, noteNewTake } from "@/lib/save-what-changed";
import { filmSideLabel, isUnilateral, pairIndexFor, rowsPerSet, setPills, setRowCountFor, setStartIndex, sideForNewSet, sideLabel, type BodySide } from "@shared/unilateral-sides";
import type { Autoregulation } from "@shared/autoregulation";
import { shedTracesToFit, describeShed } from "@shared/shed-traces-to-fit";
import { useParams, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { VelocityZonePanel } from "@/components/velocity-zone-panel";
import { SetComparisonLine } from "@/components/set-comparison-line";
import { DepthNoteLine } from "@/components/depth-note-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { apiRequest, ApiError, NetworkError, resolveApiUrl, getNativeToken, getJson } from "@/lib/queryClient";
import { rebaseDecision, type QueuedSavePayload } from "@/lib/queued-save-rebase";
import { resolveTrackingMode } from "@/lib/resolve-tracking-mode";
import type { EffectiveBranding } from "@/lib/branding-style";
import { cn } from "@/lib/utils";
import { contrastForegroundHsl } from "@/lib/color";
import { groupConsecutiveBySupersetGroup, colorForLabel, borderTintForLabel } from "@/lib/supersets";
import { ExerciseVideoThumb } from "@/components/exercise-video";
import { RestTimerControl, type RestTimerHandle } from "@/components/rest-timer";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { WorkoutCommentThread } from "@/components/workout-comment-thread";
import type { AvSwingSetMetrics } from "@/components/av-swing-tracker-dialog";
import type { MedballSetMetrics, MedballRepBreakdownEntry } from "@/components/av-medball-tracker-dialog";
import type { KbSwingSetMetrics } from "@/lib/kb-swing-tracking";
import type { HorizontalLoadSetMetrics } from "@/components/av-horizontal-load-tracker-dialog";
import { isAvPreviewPlatform } from "@/lib/native-av-preview";
import { lazyDialog, preloadWhenIdle } from "@/components/lazy-dialog";
// THE CAMERA PIPELINE LOADS WHEN THE CAMERA OPENS, NOT WHEN THE PAGE DOES.
//
// Eleven tracker dialogs, and behind them MediaPipe's loader, onnxruntime-web and every
// *-tracking.ts module, were static imports here -- 250 kB of JavaScript on the page every
// athlete opens to log a set, most of whom never press record on it. Each is now fetched the
// first time it is opened (see lazyDialog: mounted from then on, exactly as before), and the set
// for this platform is prefetched in the background once camera access is confirmed, so the
// first tap does not wait on a download. Types are still imported statically; they cost nothing.
const BarTrackerDialog = lazyDialog(() => import("@/components/bar-tracker-dialog").then((m) => ({ default: m.BarTrackerDialog })));
const AvJumpTrackerDialog = lazyDialog(() => import("@/components/av-jump-tracker-dialog").then((m) => ({ default: m.AvJumpTrackerDialog })));
const AvBarTrackerDialog = lazyDialog(() => import("@/components/av-bar-tracker-dialog").then((m) => ({ default: m.AvBarTrackerDialog })));
const AvSwingTrackerDialog = lazyDialog(() => import("@/components/av-swing-tracker-dialog").then((m) => ({ default: m.AvSwingTrackerDialog })));
const SwingTrackerDialog = lazyDialog(() => import("@/components/swing-tracker-dialog").then((m) => ({ default: m.SwingTrackerDialog })));
const AvMedballTrackerDialog = lazyDialog(() => import("@/components/av-medball-tracker-dialog").then((m) => ({ default: m.AvMedballTrackerDialog })));
const AvKbSwingTrackerDialog = lazyDialog(() => import("@/components/av-kb-swing-tracker-dialog").then((m) => ({ default: m.AvKbSwingTrackerDialog })));
const KbSwingTrackerDialog = lazyDialog(() => import("@/components/kb-swing-tracker-dialog").then((m) => ({ default: m.KbSwingTrackerDialog })));
const AvHorizontalLoadTrackerDialog = lazyDialog(() => import("@/components/av-horizontal-load-tracker-dialog").then((m) => ({ default: m.AvHorizontalLoadTrackerDialog })));
const HorizontalLoadTrackerDialog = lazyDialog(() => import("@/components/horizontal-load-tracker-dialog").then((m) => ({ default: m.HorizontalLoadTrackerDialog })));
const MedballTrackerDialog = lazyDialog(() => import("@/components/medball-tracker-dialog").then((m) => ({ default: m.MedballTrackerDialog })));
/** The dialogs this platform can actually open, for the idle prefetch below. */
const TRACKER_DIALOGS_FOR_THIS_PLATFORM = () =>
  isAvPreviewPlatform()
    ? [AvBarTrackerDialog, AvJumpTrackerDialog, AvSwingTrackerDialog, AvMedballTrackerDialog, AvKbSwingTrackerDialog, AvHorizontalLoadTrackerDialog]
    : [BarTrackerDialog, SwingTrackerDialog, MedballTrackerDialog, KbSwingTrackerDialog, HorizontalLoadTrackerDialog];
import { FormVideoRecorderDialog } from "@/components/form-video-recorder-dialog";
import { SetVideoPreviewDialog, SetVideoCompareDialog } from "@/components/set-video-review";
import { extractVideoFrames } from "@/lib/video-frames";
import type { RepMetrics } from "@/lib/bar-tracking";
import { movementProfileKeyFor } from "@shared/movement-profile-key";
import { repsForSetBest } from "@/lib/jump-tracking";
import type { JumpSetMetrics } from "@/lib/jump-tracking";
import type { PoseFrame } from "@/lib/pose-tracking";
import { toKg, fromKg } from "@/lib/bar-tracking";
import { useDistanceUnit, formatDistanceCm } from "@/lib/distance-unit";
import { useSpeedView, speedToShow } from "@/lib/speed-view";
import { DistanceUnitToggle } from "@/components/distance-unit-toggle";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { formCheckDestination } from "@/lib/form-check-destination";
import { hapticLight, hapticSuccess } from "@/lib/haptics";
import { playSuccessChime, playStreakMilestoneChime } from "@/lib/audio-cues";
import {
  VIDEO_REATTACHED_EVENT,
  refreshQueuedVideoRowIds,
  type VideoReattachedDetail,
  type VideoRecordContext,
} from "@/lib/video-offline-store";
import { renderWorkoutShareCard } from "@/lib/share-card";
import { useBrandExtras } from "@/hooks/use-brand-extras";
import { shareCardBrandFromCache } from "@/lib/share-card";
import { shareOrDownloadBlob } from "@/lib/share-file";
import {
  dayCacheKey,
  saveDayCache,
  loadDayCache,
  queueLog,
  hasPendingLog,
  claimDayKeyForFlush,
  releaseDayKeyForFlush,
  takePendingLog,
  clearPendingLog,
} from "@/lib/offline-queue";
import { Network } from "@capacitor/network";
import { App as CapacitorApp } from "@capacitor/app";
import { dropHeavyFields } from "@/lib/log-payload-trim";

/** Fired by the day's reattach listener once a queued clip has landed on its set, so the
 * exercise card that owns the form-check mutations can run the check it never got to run. */
const FORM_CHECK_AFTER_REATTACH_EVENT = "forge:form-check-after-reattach";
type FormCheckAfterReattachDetail = { itemKey: string; setNumber: number; videoUrl: string };
import {
  ArrowLeft,
  CheckCircle2,
  MoonStar,
  Stethoscope,
  Link2,
  Plus,
  Minus,
  Check,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Activity,
  WifiOff,
  CloudUpload,
  Camera,
  Video,
  Crown,
  Calculator,
  CalendarRange,
  Dumbbell,
  History,
  Sparkles,
  RefreshCw,
  GitCompare,
  Share2,
  Copy,
  ShieldAlert,
  Loader2,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import type { MovementProfile, ExercisePageTheme } from "@shared/schema";
import { parseProgression, parsePrescribedWeight, convertWeight } from "@/lib/progression";
import { PlateCalculatorDialog } from "@/components/plate-calculator-dialog";
import { BiometricReleaseDialog } from "@/components/biometric-release-dialog";
import { GUARDIAN_GIVES_BIOMETRIC_CONSENT } from "@shared/consent-catalog";
import { logDebug } from "@/lib/debug-console";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { useCameraAccess } from "@/hooks/use-camera-access";
import { ReadinessBanner } from "@/components/readiness-banner";
import { ExerciseSheetTutorial } from "@/components/exercise-sheet-tutorial";
import { ModifiedWorkoutBanner } from "@/components/modified-workout-banner";
import { WellnessGate } from "@/components/wellness-gate";
import { CaraTimer } from "@/components/cara-timer";
import { useIsFreeAgent } from "@/hooks/use-is-free-agent";
import { ReadFailed } from "@/components/read-failed";
import { CautionNote } from "@/components/exercise-tags";
import { WorkoutWarmupBlock } from "@/components/workout-warmup-block";
import { warmupHasItems, type ResolvedWarmupBlock } from "@shared/program-day-warmup";
import { useAssignmentRestrictionNote } from "@/lib/use-assignment-restrictions";
import { WorkoutLayerCare, WorkoutLayerLabels, type DayLayers, type LayerCareDrill } from "@/components/workout-layer-panels";

type ExerciseInfo = {
  id: number;
  name: string;
  muscleGroup: string;
  equipment: string;
  instructions: string | null;
  // One or two sentences an exercise may carry (shared/exercise-tags.ts); shown small, never blocks.
  cautionNote?: string | null;
  videoUrl: string | null;
  movementType: string | null;
  laterality: string | null;
  usesWeight: boolean;
  usesBodyweight: boolean;
  usesBand: boolean;
  usesBox: boolean;
};

export type WeightUnit = "lbs" | "kg";
type BoxHeightUnit = "in" | "m";
type WeightMode = "numeric" | "bodyweight" | "band" | "box";

type Materials = {
  usesWeight: boolean;
  usesBodyweight: boolean;
  usesBand: boolean;
  usesBox: boolean;
};

// What the exercise's materials say the athlete should log, in the fixed
// order fields are shown -- box always renders alongside weight/band rather
// than replacing them, since a combo movement (dumbbell box step-up) needs
// both a weight and a box height on the same set.
function materialsFrom(ex: ExerciseInfo): Materials {
  return {
    usesWeight: ex.usesWeight,
    usesBodyweight: ex.usesBodyweight,
    usesBand: ex.usesBand,
    usesBox: ex.usesBox,
  };
}

function deriveWeightMode(m: Materials): WeightMode {
  if (m.usesWeight) return "numeric";
  if (m.usesBodyweight) return "bodyweight";
  if (m.usesBand) return "band";
  if (m.usesBox) return "box";
  return "numeric";
}

// Shared by the top "LAST" summary line and the per-set "Last @ X reps"
// history line -- combo movements (weight + box) show both parts together.
// HISTORY IS SHOWN IN THE UNIT THE ATHLETE IS LOGGING IN, NOT THE ONE IT HAPPENS TO BE STORED IN.
//
// Every set carries the unit it was entered under, and the app defaulted to kilograms until
// recently. So a bench logged today in pounds sat directly beneath "LAST TIME 3 x 10 @ 135 kg"
// -- same exercise, same number, two different units, one screen. Read quickly that says the
// weight is unchanged when it is not, and 135kg is 297lb.
//
// Converted rather than relabelled. Relabelling would be a guess about what the athlete meant
// back then; converting states what is actually stored, in the unit they are reading in. If an
// old row really is mislabelled it now shows as 297.6 lbs, which is a visible wrong number rather
// than an invisible one -- the right way round.
function formatLoad(
  entry: {
    weightMode: WeightMode;
    weight: string | null;
    weightUnit: WeightUnit | null;
    bandColor: string | null;
    boxHeight: string | null;
    boxHeightUnit: BoxHeightUnit | null;
  },
  displayUnit: WeightUnit,
) {
  const parts: string[] = [];
  if (entry.weightMode === "numeric" && entry.weight) {
    parts.push(`${formatWeightIn(entry.weight, entry.weightUnit, displayUnit)} ${displayUnit}`);
  }
  if (entry.weightMode === "band") {
    parts.push(entry.bandColor ?? entry.weight ?? "Band");
  }
  if (entry.boxHeight) {
    parts.push(`${entry.boxHeight}${entry.boxHeightUnit ? ` ${entry.boxHeightUnit}` : ""} box`);
  }
  return parts.length > 0 ? parts.join(", ") : "Bodyweight";
}

/** One stored weight, restated in the unit being read. Falls back to the raw text when it will
 *  not parse -- a weight typed as something other than a number is still worth showing. Trailing
 *  ".0" trimmed, since 135.0 lbs reads as a measurement and 135 reads as a weight. */
function formatWeightIn(weight: string, storedUnit: WeightUnit | null, displayUnit: WeightUnit): string {
  const value = Number.parseFloat(weight);
  if (!Number.isFinite(value)) return weight;
  const converted = convertWeight(value, storedUnit ?? displayUnit, displayUnit);
  return String(Math.round(converted * 10) / 10);
}

/** The box height for one set, in inches, however the athlete entered it. Null when there is no
 * box on the set or the value will not parse -- a guessed box is worse than no box, because the
 * whole point of it is being a length we actually know. */
function boxHeightInchesFor(
  item: { sets: { setNumber: number; boxHeight: string | null; boxHeightUnit: BoxHeightUnit | null }[] },
  setNumber: number | null,
): number | null {
  // THE SET BEING FILMED, AND WHEN ITS OWN BOX IS BLANK, THE BOX OF ANOTHER SET (2026-12-21). The
  // fallback used to apply only when the set's row was missing. On the 12-21 box jumps set 2's row
  // existed with no box typed on it, so the take was read with no box at all: no box ruler, and a
  // 61cm jump reported at 82.7cm. The athlete jumps onto the same box all set; the nearest set
  // before this one that has a box typed is used, then any set that has one.
  return boxHeightInchesFromSets(item.sets, setNumber);
}


type LastPerformance = {
  date: string;
  sets: number;
  reps: string | null;
  weight: string | null;
  weightMode: WeightMode;
  weightUnit: WeightUnit | null;
  bandColor: string | null;
  boxHeight: string | null;
  boxHeightUnit: BoxHeightUnit | null;
  rpe: number | null;
  suggestion: { text: string; suggestedWeight: number | null } | null;
} | null;

type SetHistoryPoint = {
  date: string;
  reps: string;
  weight: string | null;
  weightMode: WeightMode;
  weightUnit: WeightUnit | null;
  bandColor: string | null;
  boxHeight: string | null;
  boxHeightUnit: BoxHeightUnit | null;
  rpe: number | null;
};

type TrackingLevel =
  | "none"
  | "bar_path"
  | "full"
  | "jump"
  | "golf_swing"
  | "baseball_swing"
  | "med_ball"
  | "kb_swing"
  | "horizontal_load";

type PrescribedExercise = {
  id: number;
  sets: number;
  reps: string;
  weight: string | null;
  restSeconds: number | null;
  notes: string | null;
  supersetGroup: string | null;
  // Only meaningful when supersetGroup is set (2+ chained exercises) --
  // false (or a solo exercise) rests after every set same as always; true
  // only auto-starts the rest timer after the LAST exercise in the group
  // logs a set (see shouldRestAfterSet below).
  restAfterGroupOnly: boolean;
  trackingLevel: TrackingLevel;
  videoCheckEnabled: boolean;
  exercise: ExerciseInfo;
  lastPerformance: LastPerformance;
  setHistory: SetHistoryPoint[];
  // Today's readiness overlaid on this lift's last RPE. Sent for a Free Agent with a check-in
  // today and null otherwise -- a coached athlete's numbers are the coach's
  // (shared/autoregulation.ts). A suggestion with a Use button, never applied by itself.
  autoregulation?: Autoregulation | null;
  // Original exercise's name when this slot has been auto-swapped for
  // today's flagged pain (see the restricted-workout banner below) -- null
  // for anything still as prescribed.
  substitutedFrom: string | null;
  // Set when the program's position layer swapped this exercise for this athlete (2026-11-22).
  layerSwappedFrom?: { name: string; reason: string | null; label: string | null } | null;
  // Set when the athlete has asked for an easier version of this slot today (see
  // assignment_exercise_regressions). sets/reps above are already the lowered
  // numbers; this carries what the coach prescribed, so the card can show both.
  regression: {
    prescribedSets: number;
    prescribedReps: string;
    sets: number;
    reps: string;
    loadHint: string;
    summary: string;
    athleteNote: string | null;
    askedAt: string;
  } | null;
};

type PrescribedCorrective = {
  id: number;
  sets: number;
  reps: string;
  weight: string | null;
  restSeconds: number | null;
  notes: string | null;
  exercise: ExerciseInfo;
  lastPerformance: LastPerformance;
  setHistory: SetHistoryPoint[];
};

type FormFault = { code: string; label: string };

type RepBreakdownEntry = {
  repNumber: number;
  peakVelocityMps: number;
  meanVelocityMps: number;
  concentricSeconds: number;
  // Video-relative timestamps for this rep's window (start of the preceding
  // eccentric phase through end of the concentric phase) -- required on the
  // shared schema (repBreakdownEntrySchema), used by the ghost-overlay
  // comparison mode below to align two different sets' videos by rep.
  startT: number;
  endT: number;
  depthDeg?: number | null;
  romCm?: number | null;
  eai?: number | null;
  peakPowerWatts?: number | null;
  eccentricSeconds?: number | null;
  eccentricVelocityMps?: number | null;
};

type PathPoint = { t: number; x: number; y: number };
type ArmPathTrace = { left: PathPoint[]; right: PathPoint[] };
type FormCheckFlag = "best" | "worst" | null;

type JumpBreakdownEntry = {
  repNumber: number;
  flightSeconds: number;
  jumpHeightCm: number;
  takeoffVelocityMps?: number;
  peakHeightCm: number;
  horizontalDistanceCm: number | null;
  groundContactSeconds: number | null;
  likelyTrackingGlitch?: boolean;
};

type LegDriveAsymmetryEntry = {
  repNumber: number;
  leftDriveDegPerSec: number;
  rightDriveDegPerSec: number;
  asymmetryPercent: number;
  dominantSide: "left" | "right";
};

type ArmDriveAsymmetryEntry = {
  repNumber: number;
  leftVelocityMps: number;
  rightVelocityMps: number;
  asymmetryPercent: number;
  dominantSide: "left" | "right";
};

type RepTrustScore = {
  repNumber: number;
  score: number;
  label: "high" | "medium" | "low";
  notes: string[];
};

// Same shape as RepTrustScore above minus repNumber -- see pose-tracking.ts's SetTrustScore, for
// the best-of-set modes (swing, med-ball, kb-swing) that have exactly one confidence reading per
// set rather than one per rep.
type SetTrustScore = {
  score: number;
  label: "high" | "medium" | "low";
  notes: string[];
};

// Same shape as native-av-preview.ts's CaptureDeviceInfo -- see use-av-body-tracking.ts's
// extractCaptureDeviceInfo for how it's built.
type CaptureDeviceInfo = {
  deviceModel: string | null;
  systemVersion: string | null;
  lens: string | null;
  activeFormat: string | null;
  focusMode: string | null;
  exposureMode: string | null;
  aiPipeline: string;
  focusSettled: boolean | null;
  exposureSettled: boolean | null;
  telemetrySamples: number;
  adjustingFocusSampleCount: number;
  adjustingExposureSampleCount: number;
  lensSwitches?: number;
  zoomFactor?: number | null;
};

// Same shape as tracking-diagnostics.ts's TrackingDiagnostics -- see buildTrackingDiagnostics
// for how it's built.
type TrackingDiagnostics = {
  outcome:
    | "tracked"
    | "empty_calibration_failed"
    | "empty_no_clean_read"
    | "empty_implausible_scale"
    | "scale_free_only"
    // Scaled numbers, saved with a warning. The camera never rejects a take.
    | "scale_suspect";
  message: string | null;
  recording: { frameCount: number; trackedFrameCount: number; elapsedSeconds: number } | null;
  bodyPose: { framesTotal: number; framesWithBody: number; avgWristConfidence: number | null };
  objectDetection: {
    framesWithLeftImplement: number;
    framesWithRightImplement: number;
    avgImplementConfidence: number | null;
  };
  calibration: {
    scaleFactor: number | null;
    noseToAnkleFrames: number;
    shoulderToAnkleFrames: number;
    supineFullLengthFrames?: number;
    unresolvedFrames: number;
  } | null;
};

// Everything a tracked capture writes, set back to null. Used by the "Clear old numbers"
// action on the retake warning, so an athlete can discard numbers they know are wrong.
//
// Explicit nulls, and every field listed rather than a spread of undefineds: the save reads an
// ABSENT key as "keep the stored value" and an explicit null as "clear it" (see
// priorCaptureByKey in server/storage.ts). An omitted field would preserve exactly the data
// this is meant to erase.
//
// formCheckVideoUrl is deliberately NOT here. Clearing it deletes the clip from disk, and the
// video is the one artifact still worth keeping when the numbers were not trustworthy -- the
// coach can watch the lift regardless.
const CLEARED_TRACKING_PATCH = {
  peakVelocityMps: null,
  meanVelocityMps: null,
  concentricSeconds: null,
  eccentricSeconds: null,
  barPathDeviationCm: null,
  barPathTrace: null,
  formFaults: null,
  repBreakdown: null,
  armPathTrace: null,
  peakPowerWatts: null,
  meanPowerWatts: null,
  eccentricMeanVelocityMps: null,
  romCm: null,
  meanEai: null,
  velocityLossPercent: null,
  legDriveAsymmetry: null,
  armDriveAsymmetry: null,
  trustScores: null,
  skeletonFrames: null,
  jumpHeightCm: null,
  jumpDistanceCm: null,
  groundContactSeconds: null,
  reactiveStrengthIndex: null,
  jumpBreakdown: null,
} as const;

type SetMetrics = {
  peakVelocityMps: number | null;
  meanVelocityMps: number | null;
  concentricSeconds: number | null;
  eccentricSeconds: number | null;
  barPathDeviationCm: number | null;
  barPathTrace: PathPoint[] | null;
  formFaults: FormFault[] | null;
  repBreakdown: RepBreakdownEntry[] | null;
  armPathTrace: ArmPathTrace | null;
  peakPowerWatts: number | null;
  meanPowerWatts: number | null;
  eccentricMeanVelocityMps: number | null;
  romCm: number | null;
  meanEai: number | null;
  velocityLossPercent: number | null;
  // A per-set form-check clip (not the single per-exercise video the app
  // used to support) -- one exercise with N sets can have up to N of these.
  // formCheckFlag is the athlete's own best/worst tag for the comparison
  // view; every recorded clip is kept regardless of whether it's flagged.
  formCheckVideoUrl: string | null;
  // Set only by the Remove button, and cleared again the moment a new clip attaches. Absent on
  // every ordinary save, which is the point: an ordinary save must never read as a removal.
  removeFormCheckVideo?: boolean;
  formCheckFlag: FormCheckFlag;
  // Exempts this clip from the rolling-deletion cap once retention limits
  // are actually enforced -- see shared/video-retention.ts. Independent of
  // formCheckFlag above (that's a best/worst comparison tag, this is
  // "don't auto-delete this one").
  videoFavorited: boolean;
  // Server-computed and read-only from here (never sent back on save, see
  // buildLogPayload) -- see workoutSetEntries.isPr's own comment.
  isPr: boolean;
  // Jump-mode-only metrics -- barPathTrace is reused for the ankle-height
  // trace in jump mode rather than adding a redundant trace column.
  jumpHeightCm: number | null;
  jumpDistanceCm: number | null;
  groundContactSeconds: number | null;
  reactiveStrengthIndex: number | null;
  jumpBreakdown: JumpBreakdownEntry[] | null;
  // "golf_swing"/"baseball_swing" tracking mode's numbers -- see
  // ar-swing-tracker-dialog.tsx and rotation-tracking.ts/swing-tracking.ts.
  swingSeparationDeg: number | null;
  swingTempoRatio: number | null;
  swingBackswingMs: number | null;
  swingDownswingMs: number | null;
  swingHeadSwayCm: number | null;
  // Cross-diagonal trust score for swingSeparationDeg -- see rotation-tracking.ts's
  // summarizeRotation.
  swingTrustScore: SetTrustScore | null;
  // "med_ball" tracking mode's numbers -- see av-medball-tracker-dialog.tsx.
  medBallPeakSpeedMps: number | null;
  medBallReleaseHeightCm: number | null;
  // Ball-vs-wrist blend trust score -- see pose-tracking.ts's blendSpeedEstimates.
  medBallTrustScore: SetTrustScore | null;
  // One entry per detected throw in this recording -- see pose-tracking.ts's detectThrowReps.
  medBallRepBreakdown: MedballRepBreakdownEntry[];
  // "kb_swing" tracking mode's numbers -- see kb-swing-tracking.ts.
  kbSwingPeakSpeedMps: number | null;
  kbSwingPeakHeightCm: number | null;
  // Bell-vs-wrist blend trust score -- see pose-tracking.ts's blendSpeedEstimates.
  kbSwingTrustScore: SetTrustScore | null;
  // "horizontal_load" tracking mode's numbers -- see av-horizontal-load-tracker-dialog.tsx.
  horizontalLoadElapsedSeconds: number | null;
  horizontalLoadDistanceYards: number | null;
  horizontalLoadAvgSpeedYardsPerSec: number | null;
  // Per-rep left/right knee-drive comparison for bilateral lower-body lifts
  // -- see pose-tracking.ts's computeLegDriveAsymmetry. Null unless the
  // exercise's movementType/laterality made a same-rep comparison valid.
  legDriveAsymmetry: LegDriveAsymmetryEntry[] | null;
  // Same idea, arms instead of legs -- see bar-tracking.ts's
  // computeArmDriveAsymmetry. Null unless the equipment/movementType made a
  // same-rep left/right arm comparison valid.
  armDriveAsymmetry: ArmDriveAsymmetryEntry[] | null;
  // Per-rep tracking-confidence score -- see bar-tracking.ts's
  // computeRepTrustScores.
  trustScores: RepTrustScore[] | null;
  // Session-level camera/AI context for this recording (device, lens, format, AF/AE
  // stability) -- see use-av-body-tracking.ts's extractCaptureDeviceInfo.
  captureDeviceInfo: CaptureDeviceInfo | null;
  // Pipeline-stage diagnostics (calibration, body-pose/object-detection frame stats, and why an
  // empty set came back empty) -- see tracking-diagnostics.ts's buildTrackingDiagnostics.
  trackingDiagnostics: TrackingDiagnostics | null;
  // Real per-frame skeleton positions saved live during an iOS set's original capture -- see
  // workoutSetEntries.skeletonFrames' own comment in shared/schema.ts. Null on Android/web (that
  // path's own skeleton replay re-runs MediaPipe fresh against the saved video instead, on
  // demand -- see video-analysis-dialog.tsx's toggleSkeleton) and for sets logged before this
  // existed.
  skeletonFrames: PoseFrame[] | null;
  // THE SKELETON IS ON THE SERVER, NOT HERE (2026-11-24). A trace saved since 2026-10-16 is a
  // file on the server and the day read hands back `skeletonFrames: null` beside its path, so a
  // reopened day held null for every earlier set -- and the next save sent that null, which the
  // server reads as "clear it" and deleted the file. That is why the press and the bench of
  // 2026-11-24 reached the export with no body trace. True only for a set hydrated with a
  // server-held trace and not retaken since; buildLogPayload then omits the key ("keep what you
  // have") instead of sending null.
  skeletonHeldOnServer?: boolean;
};

type LogEntry = {
  programExerciseId: number | null;
  correctiveId: number | null;
  weightMode: WeightMode;
  rpe: number | null;
  notes: string | null;
  sets: ({
    // The row id as of this read. Valid until the next save reinserts the day; see
    // setRowIdsRef for how it is kept current and what it is for.
    id?: number;
    setNumber: number;
    side?: BodySide | null;
    rpe?: number | null;
    reps: string | null;
    weight: string | null;
    weightUnit: WeightUnit | null;
    bandColor: string | null;
    boxHeight: string | null;
    boxHeightUnit: BoxHeightUnit | null;
  } & Partial<SetMetrics>)[];
};

type DayDetail = {
  programId: number;
  programName: string;
  // Only ever true for an admin's own AI-built program, or now a Free
  // Agent athlete's own self-built one (see the schema comment on
  // programs.aiAuthored) -- gates the "full function" AI form check on the
  // workout page, since that's the one AI feature in the app that critiques
  // technique with no human review step.
  programAiAuthored: boolean;
  // True whenever this specific assignment's coachId is the athlete's own
  // id -- admin's own training, or a Free Agent's self-assigned program
  // (AI-built or not). The real signal for "is there a human coach behind
  // this day", independent of whether the program happens to be aiAuthored.
  isSelfAssigned: boolean;
  correctivesEnabled: boolean;
  day: {
    id: number;
    title: string;
    isRestDay: boolean;
    weekNumber: number;
    // The day's warm-up block (2026-11-22), shown first; null when the day has none.
    warmup?: ResolvedWarmupBlock | null;
    exercises: PrescribedExercise[];
    // A position layer's extra care drills, after the main work (2026-11-22). Display only.
    layerCare?: LayerCareDrill[];
  };
  // The program's layers applied to this assignment ("Position: pitcher", "Girls' team").
  layers?: DayLayers;
  correctives: PrescribedCorrective[];
  // revision is the optimistic-concurrency token -- see workoutLogs.revision in
  // shared/schema.ts. Every payload carries the revision it was built from, and a
  // save that no longer matches is refused instead of replacing the day.
  log: { completed: boolean; entries: LogEntry[]; revision?: number; warmupDone?: boolean } | null;
  // Body parts flagged in today's wellness check-in, and whether any
  // exercise currently shown (post-override) looks risky given them -- see
  // shared/injury-matching.ts. hasModifiableRisk stays true even after a
  // partial modification if something risky is still left unaddressed.
  todayPainParts: string[];
  hasModifiableRisk: boolean;
  isModified: boolean;
};

export type SetRow = {
  setNumber: number;
  // Which side of a unilateral exercise this row is -- see shared/unilateral-sides.ts. Every set
  // of a unilateral lift is two rows, one per side, each logged, filmed and measured on its own.
  // Null on a bilateral lift and on a row saved before sides existed (shown as "side not
  // recorded", never back-filled).
  side: BodySide | null;
  // How hard THIS set felt, "1".."10" or "" when not answered. Stored per set
  // (workout_set_entries.rpe); a day saved before that existed has only the exercise's one value
  // (ItemState.rpe), which is shown for every set until one set is answered on its own.
  rpe: string;
  reps: string;
  weight: string;
  bandColor: string;
  boxHeight: string;
  boxHeightUnit: BoxHeightUnit;
} & SetMetrics;

export type ItemState = {
  key: string;
  kind: "exercise" | "corrective";
  refId: number;
  /** The underlying exercise, as opposed to refId's program-day SLOT. Sent with every save so a
   * set keeps its identity when a coach's edit has deleted the slot out from under it -- see
   * logEntryInputSchema's exerciseId. */
  exerciseId: number;
  exerciseName: string;
  substitutedFrom: string | null;
  layerSwappedFrom: PrescribedExercise["layerSwappedFrom"];
  regression: PrescribedExercise["regression"];
  muscleGroup: string;
  equipment: string;
  instructions: string | null;
  cautionNote: string | null;
  videoUrl: string | null;
  movementType: string | null;
  laterality: string | null;
  prescribedSets: number;
  prescribedReps: string;
  prescribedWeight: string | null;
  restSeconds: number | null;
  coachNotes: string | null;
  supersetGroup: string | null;
  restAfterGroupOnly: boolean;
  trackingLevel: TrackingLevel;
  videoCheckEnabled: boolean;
  lastPerformance: LastPerformance;
  setHistory: SetHistoryPoint[];
  autoregulation: Autoregulation | null;
  materials: Materials;
  weightMode: WeightMode;
  // Per-exercise, not a single page-wide setting -- a superset can pair a
  // dumbbell lift (lbs) with a kettlebell lift (kg) in the same session.
  // Defaults from the athlete's account preference when this item is first
  // built (see buildItem), then toggled independently per card from there.
  weightUnit: WeightUnit;
  athleteNotes: string;
  rpe: string;
  sets: SetRow[];
  weekNumber: number;
};

function buildItem(
  kind: "exercise" | "corrective",
  prescribed: PrescribedExercise | PrescribedCorrective,
  existing: LogEntry | undefined,
  weekNumber: number,
  defaultUnit: WeightUnit,
): ItemState {
  // One row per side per prescribed set on a unilateral lift (shared/unilateral-sides.ts): a
  // "3 x 5 each side" builds six rows, left/right alternating, so each side is logged, filmed and
  // measured on its own. A row the server already holds keeps the side it recorded -- null on a
  // row saved before sides existed, which is shown as such rather than guessed.
  const laterality = prescribed.exercise.laterality;
  const sets: SetRow[] = Array.from({ length: setRowCountFor(prescribed.sets, laterality) }, (_, i) => {
    const setNumber = i + 1;
    const existingSet = existing?.sets.find((s) => s.setNumber === setNumber);
    return {
      setNumber,
      side: existingSet ? (existingSet.side ?? null) : sideForNewSet(setNumber, laterality),
      rpe: existingSet?.rpe != null ? String(existingSet.rpe) : "",
      reps: existingSet?.reps ?? prescribed.reps,
      weight: existingSet?.weight ?? "",
      bandColor: existingSet?.bandColor ?? "",
      boxHeight: existingSet?.boxHeight ?? "",
      boxHeightUnit: existingSet?.boxHeightUnit ?? "in",
      peakVelocityMps: existingSet?.peakVelocityMps ?? null,
      meanVelocityMps: existingSet?.meanVelocityMps ?? null,
      concentricSeconds: existingSet?.concentricSeconds ?? null,
      eccentricSeconds: existingSet?.eccentricSeconds ?? null,
      barPathDeviationCm: existingSet?.barPathDeviationCm ?? null,
      barPathTrace: existingSet?.barPathTrace ?? null,
      formFaults: existingSet?.formFaults ?? null,
      repBreakdown: existingSet?.repBreakdown ?? null,
      armPathTrace: existingSet?.armPathTrace ?? null,
      peakPowerWatts: existingSet?.peakPowerWatts ?? null,
      meanPowerWatts: existingSet?.meanPowerWatts ?? null,
      eccentricMeanVelocityMps: existingSet?.eccentricMeanVelocityMps ?? null,
      romCm: existingSet?.romCm ?? null,
      meanEai: existingSet?.meanEai ?? null,
      velocityLossPercent: existingSet?.velocityLossPercent ?? null,
      formCheckVideoUrl: existingSet?.formCheckVideoUrl ?? null,
      formCheckFlag: existingSet?.formCheckFlag ?? null,
      videoFavorited: existingSet?.videoFavorited ?? false,
      isPr: existingSet?.isPr ?? false,
      jumpHeightCm: existingSet?.jumpHeightCm ?? null,
      jumpDistanceCm: existingSet?.jumpDistanceCm ?? null,
      groundContactSeconds: existingSet?.groundContactSeconds ?? null,
      reactiveStrengthIndex: existingSet?.reactiveStrengthIndex ?? null,
      jumpBreakdown: existingSet?.jumpBreakdown ?? null,
      swingSeparationDeg: existingSet?.swingSeparationDeg ?? null,
      swingTempoRatio: existingSet?.swingTempoRatio ?? null,
      swingBackswingMs: existingSet?.swingBackswingMs ?? null,
      swingDownswingMs: existingSet?.swingDownswingMs ?? null,
      swingHeadSwayCm: existingSet?.swingHeadSwayCm ?? null,
      swingTrustScore: existingSet?.swingTrustScore ?? null,
      medBallPeakSpeedMps: existingSet?.medBallPeakSpeedMps ?? null,
      medBallReleaseHeightCm: existingSet?.medBallReleaseHeightCm ?? null,
      medBallTrustScore: existingSet?.medBallTrustScore ?? null,
      medBallRepBreakdown: existingSet?.medBallRepBreakdown ?? [],
      kbSwingPeakSpeedMps: existingSet?.kbSwingPeakSpeedMps ?? null,
      kbSwingPeakHeightCm: existingSet?.kbSwingPeakHeightCm ?? null,
      kbSwingTrustScore: existingSet?.kbSwingTrustScore ?? null,
      horizontalLoadElapsedSeconds: existingSet?.horizontalLoadElapsedSeconds ?? null,
      horizontalLoadDistanceYards: existingSet?.horizontalLoadDistanceYards ?? null,
      horizontalLoadAvgSpeedYardsPerSec: existingSet?.horizontalLoadAvgSpeedYardsPerSec ?? null,
      legDriveAsymmetry: existingSet?.legDriveAsymmetry ?? null,
      armDriveAsymmetry: existingSet?.armDriveAsymmetry ?? null,
      trustScores: existingSet?.trustScores ?? null,
      captureDeviceInfo: existingSet?.captureDeviceInfo ?? null,
      trackingDiagnostics: existingSet?.trackingDiagnostics ?? null,
      skeletonFrames: existingSet?.skeletonFrames ?? null,
      skeletonHeldOnServer:
        !Array.isArray(existingSet?.skeletonFrames) &&
        typeof (existingSet as { skeletonFramesPath?: unknown } | undefined)?.skeletonFramesPath === "string",
    };
  });
  const materials = materialsFrom(prescribed.exercise);
  return {
    key: `${kind}-${prescribed.id}`,
    kind,
    refId: prescribed.id,
    exerciseId: prescribed.exercise.id,
    exerciseName: prescribed.exercise.name,
    substitutedFrom: kind === "exercise" ? (prescribed as PrescribedExercise).substitutedFrom : null,
    layerSwappedFrom: kind === "exercise" ? ((prescribed as PrescribedExercise).layerSwappedFrom ?? null) : null,
    regression: kind === "exercise" ? ((prescribed as PrescribedExercise).regression ?? null) : null,
    muscleGroup: prescribed.exercise.muscleGroup,
    equipment: prescribed.exercise.equipment,
    instructions: prescribed.exercise.instructions,
    cautionNote: prescribed.exercise.cautionNote ?? null,
    videoUrl: prescribed.exercise.videoUrl,
    movementType: prescribed.exercise.movementType,
    laterality: prescribed.exercise.laterality,
    prescribedSets: prescribed.sets,
    prescribedReps: prescribed.reps,
    prescribedWeight: prescribed.weight,
    restSeconds: prescribed.restSeconds,
    coachNotes: prescribed.notes,
    supersetGroup: kind === "exercise" ? (prescribed as PrescribedExercise).supersetGroup : null,
    restAfterGroupOnly:
      kind === "exercise" ? (prescribed as PrescribedExercise).restAfterGroupOnly : false,
    // The tracker that films this exercise. A generic saved level ("full") resolves from the
    // exercise's name and equipment here, once, so every read of item.trackingLevel below (the
    // dialog switch, the per-rep display, the save columns) sees the same answer the coach's
    // toggle would give. See resolve-tracking-mode.ts for the med-ball throw this fixed.
    trackingLevel:
      kind === "exercise"
        ? resolveTrackingMode((prescribed as PrescribedExercise).trackingLevel, {
            exerciseName: prescribed.exercise.name,
            equipment: prescribed.exercise.equipment,
          })
        : "none",
    videoCheckEnabled:
      kind === "exercise" ? (prescribed as PrescribedExercise).videoCheckEnabled : false,
    lastPerformance: prescribed.lastPerformance,
    setHistory: prescribed.setHistory,
    autoregulation:
      kind === "exercise" ? ((prescribed as PrescribedExercise).autoregulation ?? null) : null,
    materials,
    weightMode: deriveWeightMode(materials),
    // Every set within one exercise shares a single unit (see
    // submitWorkoutLog's entryWeightUnit), so any set's stored value is the
    // whole entry's -- falls back to the athlete's account default when this
    // exercise has no logged history yet.
    weightUnit: existing?.sets[0]?.weightUnit ?? defaultUnit,
    athleteNotes: existing?.notes ?? "",
    rpe: existing?.rpe != null ? String(existing.rpe) : "",
    sets,
    weekNumber,
  };
}

export function isSetComplete(item: ItemState, set: SetRow) {
  if (!set.reps.trim()) return false;
  if (item.materials.usesWeight && !set.weight.trim()) return false;
  if (item.materials.usesBand && !set.bandColor.trim()) return false;
  if (item.materials.usesBox && !set.boxHeight.trim()) return false;
  return true;
}

// Standard 1-10 RPE scale with an approximate reps-in-reserve translation --
// RIR only really means something once a set gets challenging, so it's left
// off the very easy end rather than claiming false precision there.
const RPE_SCALE: { value: number; label: string; rir: string }[] = [
  { value: 1, label: msg("Very Easy"), rir: msg("9+ in reserve") },
  { value: 2, label: msg("Easy"), rir: msg("8+ in reserve") },
  { value: 3, label: msg("Easy+"), rir: msg("7+ in reserve") },
  { value: 4, label: msg("Moderate"), rir: msg("6 in reserve") },
  { value: 5, label: msg("Moderate+"), rir: msg("5 in reserve") },
  { value: 6, label: msg("Somewhat Hard"), rir: msg("4 in reserve") },
  { value: 7, label: msg("Hard"), rir: msg("3 in reserve") },
  { value: 8, label: msg("Very Hard"), rir: msg("2 in reserve") },
  { value: 9, label: msg("Near Max"), rir: msg("1 in reserve") },
  { value: 10, label: msg("Max Effort"), rir: msg("0 in reserve") },
];

function formatLastPerformance(lp: NonNullable<LastPerformance>, displayUnit: WeightUnit) {
  let s = `${lp.sets} × ${lp.reps ?? "-"}`;
  const load = formatLoad(lp, displayUnit);
  if (load !== "Bodyweight") s += ` @ ${load}`;
  if (lp.rpe != null) s += ` · RPE ${lp.rpe}`;
  return s;
}

// Most recent prior set logged at this exact rep count -- a pyramid scheme
// (8/5/3/1) should compare each set against its own rep count, not just the
// first set of the last session.
function findHistoryForReps(history: SetHistoryPoint[], reps: string) {
  const trimmed = reps.trim();
  if (!trimmed) return null;
  return history.find((h) => h.reps.trim() === trimmed) ?? null;
}

// A set is a PR when its weight beats every prior numeric-weight set logged
// at that same rep count -- so one workout can produce several PRs (one per
// rep count), not just one for the whole exercise. "Prior" includes both
// past sessions (history) and earlier sets already filled in THIS session
// (earlierSetsThisSession) -- without the latter, doing the same weight for
// sets 1-3 on purpose (holding speed, not chasing a max) would crown every
// one of them, since each only beat old history, never each other.
function isRepCountPR(
  history: SetHistoryPoint[],
  reps: string,
  weightMode: WeightMode,
  weight: string,
  earlierSetsThisSession: { reps: string; weight: string }[] = [],
) {
  if (weightMode !== "numeric") return false;
  const trimmed = reps.trim();
  const currentWeight = parseFloat(weight);
  if (!trimmed || Number.isNaN(currentWeight)) return false;
  const priorWeights = [
    ...history
      .filter((h) => h.reps.trim() === trimmed && h.weightMode === "numeric" && h.weight)
      .map((h) => parseFloat(h.weight!)),
    ...earlierSetsThisSession
      .filter((s) => s.reps.trim() === trimmed && s.weight.trim())
      .map((s) => parseFloat(s.weight)),
  ].filter((w) => !Number.isNaN(w));
  if (priorWeights.length === 0) return false;
  return currentWeight > Math.max(...priorWeights);
}

// Matches a prescribed weight of "70% 1RM", "70%1rm", etc. -- the coach's
// shorthand for "load relative to this athlete's max," not a literal number.
function parsePercentOfOneRm(weightText: string | null) {
  if (!weightText) return null;
  const match = weightText.match(/(\d+(?:\.\d+)?)\s*%\s*1\s*rm/i);
  return match ? parseFloat(match[1]) : null;
}

// parsePrescribedWeight (lib/progression.ts) keeps the unit the coach wrote.
// This used to take the leading number alone, which meant a prescription
// written in kilograms was rendered below against the athlete's own unit --
// the same number, a different lift.

// Leading integer out of a prescribed rep scheme ("5" -> 5, "8-10" -> 8,
// "AMRAP" -> undefined) -- used only to auto-stop the camera tracker once
// that many reps are detected. A soft target: the athlete can always stop
// manually too, and non-numeric schemes just never trigger it.
function parseTargetReps(repsText: string): number | undefined {
  const match = repsText.match(/^(\d+)/);
  return match ? parseInt(match[1], 10) : undefined;
}

// Epley-estimated 1RM from this athlete's own logged history for the
// exercise, same formula the coach's analytics page uses.
//
// Sets logged in the other unit are CONVERTED, not skipped. Skipping them
// was right about the danger -- adding a kilogram max to a pound one is a
// nonsense number -- and wrong about the remedy: an athlete who switched
// units lost their whole history from this estimate, so the number quietly
// dropped or vanished, and a percentage-of-1RM prescription then had
// nothing to resolve against and stopped suggesting a weight at all. A set
// A set with no unit recorded is read as POUNDS, not as this athlete's
// current unit. That is what the rest of the system already decided: the
// migration backfills weight_lbs treating an unlabelled row as pounds, and
// toComparableLbs on the server does the same. Reading it as "kg" here for a
// kg athlete would inflate their own history by 2.2x against every server
// number computed from the same rows.
function estimateOneRmFromHistory(history: SetHistoryPoint[], unit: WeightUnit) {
  let best = 0;
  for (const h of history) {
    if (h.weightMode !== "numeric" || !h.weight) continue;
    const rawWeight = parseFloat(h.weight);
    const reps = parseInt(h.reps, 10);
    if (Number.isNaN(rawWeight) || Number.isNaN(reps) || reps <= 0) continue;
    const weight = convertWeight(rawWeight, h.weightUnit ?? "lbs", unit);
    const oneRm = weight * (1 + reps / 30);
    if (oneRm > best) best = oneRm;
  }
  return best > 0 ? Math.round(best * 10) / 10 : null;
}

export type Page = {
  kind: "corrective" | "exercise";
  items: ItemState[];
  labels: Record<string, string>;
};

/** Correctives always form one leading group (like TrainHeroic's A1-A5 block);
 * main exercises follow as their own groups, one per superset chain, continuing
 * the same letter sequence -- e.g. correctives are "A", the first working
 * superset is "B", the next solo lift is "C". */
function buildPages(items: ItemState[]): Page[] {
  const correctiveItems = items.filter((it) => it.kind === "corrective");
  const exerciseItems = items.filter((it) => it.kind === "exercise");
  const exerciseBlocks = groupConsecutiveBySupersetGroup(exerciseItems);

  const pages: Page[] = [];
  let letterIndex = 0;

  function pushBlock(kind: Page["kind"], block: ItemState[]) {
    const letter = String.fromCharCode(65 + letterIndex++);
    const labels: Record<string, string> = {};
    block.forEach((it, i) => {
      labels[it.key] = block.length > 1 ? `${letter}${i + 1}` : letter;
    });
    pages.push({ kind, items: block, labels });
  }

  if (correctiveItems.length > 0) pushBlock("corrective", correctiveItems);
  for (const block of exerciseBlocks) pushBlock("exercise", block);

  return pages;
}

// A solo exercise (no supersetGroup) or one with restAfterGroupOnly off
// rests after every set, same as always. A grouped exercise with it on
// only rests once the LAST exercise in its (consecutive) superset chain
// logs a set -- e.g. bicep curls straight into a single-arm row with no
// rest between them, then a real rest once both are done for that round.
export function shouldRestAfterSet(items: ItemState[], completedItem: ItemState): boolean {
  if (!completedItem.supersetGroup || !completedItem.restAfterGroupOnly) return true;
  const blocks = groupConsecutiveBySupersetGroup(items.filter((it) => it.kind === "exercise"));
  const block = blocks.find((b) => b.some((it) => it.key === completedItem.key));
  if (!block || block.length === 0) return true;
  return block[block.length - 1].key === completedItem.key;
}

function isPageComplete(page: Page) {
  return page.items.every(
    (it) => it.sets.length > 0 && it.sets.every((s) => isSetComplete(it, s)),
  );
}

// Names of exercises with at least one unfinished set (missing reps, or a
// missing weight/band/box reading for materials that need one -- see
// isSetComplete) across the given pages -- used to tell an athlete exactly
// what they skipped instead of silently dropping them back at the overview
// with nothing but an unfilled circle to go on.
function incompleteExerciseNames(pages: Page[]): string[] {
  const names: string[] = [];
  for (const page of pages) {
    for (const it of page.items) {
      if (it.sets.length === 0 || it.sets.some((s) => !isSetComplete(it, s))) {
        names.push(it.exerciseName);
      }
    }
  }
  return names;
}

// displayUnit is only for the aggregate total shown here -- individual
// exercises can each be logged in their own unit (see ItemState.weightUnit),
// so every set's volume is normalized to kg before summing, then the total
// is converted back to whichever unit the page wants to display it in.
// Summing raw numbers across mixed units would silently produce a
// meaningless total.
function computeStats(items: ItemState[], displayUnit: WeightUnit) {
  let totalReps = 0;
  let totalVolumeKg = 0;
  let totalSets = 0;
  let completeSets = 0;
  for (const item of items) {
    for (const set of item.sets) {
      totalSets++;
      if (isSetComplete(item, set)) completeSets++;
      const repsNum = parseInt(set.reps, 10);
      if (!Number.isNaN(repsNum)) {
        totalReps += repsNum;
        if (item.weightMode === "numeric") {
          const weightNum = parseFloat(set.weight);
          if (!Number.isNaN(weightNum)) totalVolumeKg += repsNum * toKg(weightNum, item.weightUnit);
        }
      }
    }
  }
  return { totalReps, totalVolume: fromKg(totalVolumeKg, displayUnit), totalSets, completeSets };
}

export function WorkoutPage({
  apiBase,
  routeBase,
  showComments = true,
  // Off by default -- ReadinessBanner ("Coach's Brief") already shows on
  // every dashboard this page is reached from (athlete/coach/admin alike),
  // and it's deliberately non-dismissible (see its own comment: "the one
  // headline for the day, not a dismissible tip"), so repeating it here was
  // just permanent, un-clearable clutter on top of the same message. No
  // caller currently opts back in via true; kept as a prop rather than
  // deleted outright in case a future single-page-entry flow (no separate
  // dashboard hop) ever wants it after all.
  showReadinessBanner = false,
  // Where the AI form-check/chat endpoints live -- historically always
  // "/api/admin" since only admin's own programs could ever be aiAuthored.
  // Now an athlete's own self-built programs can be too (see
  // /api/athlete/programs/:id/form-check), so this is its own prop rather
  // than reusing apiBase, which for admin's personal training is
  // "/api/admin/my" (a different namespace than where programs live).
  programsApiBase = "/api/admin",
}: {
  apiBase: string;
  routeBase: string;
  showComments?: boolean;
  showReadinessBanner?: boolean;
  programsApiBase?: string;
}) {
  const t = useT();
  const isFreeAgent = useIsFreeAgent();
  const { assignmentId, programDayId, date } = useParams<{
    assignmentId: string;
    programDayId: string;
    date: string;
  }>();
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const { user } = useAuth();
  // Personal Page (paid add-on, see shared/billing-tiers.ts) -- a coach's
  // exercise-page color overrides, resolved for whoever's logged in
  // (athlete sees their coach's, coach/admin sees their own) via the same
  // /api/branding/me AppShell already queries -- react-query dedupes by
  // queryKey, so this doesn't refetch on top of AppShell's own call.
  // exercisePageTheme is null/undefined whenever nothing's been set or the
  // org isn't entitled, in which case every override below is a no-op and
  // this screen looks exactly as it did before this feature existed.
  const { data: branding } = useQuery<EffectiveBranding>({
    queryKey: ["/api/branding/me"],
    queryFn: () => getJson("/api/branding/me"),
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
  const exerciseTheme = branding?.exercisePageTheme ?? null;
  const dayKey = dayCacheKey(assignmentId, programDayId, date);
  const [offline, setOffline] = useState(false);
  const [pendingSync, setPendingSync] = useState(() => hasPendingLog(dayKey));
  const [sharingWorkout, setSharingWorkout] = useState(false);

  const { data, dataUpdatedAt, isLoading, isError, error, refetch } = useQuery<DayDetail>({
    queryKey: [`${apiBase}/day`, assignmentId, programDayId, date],
    queryFn: async () => {
      const url = `${apiBase}/day?assignmentId=${assignmentId}&programDayId=${programDayId}&date=${date}`;
      // A phone waking up (screen unlock, backgrounded PWA resumed) very
      // often fires this first request a beat before its network stack is
      // actually back up -- one failed `fetch` there is a timing blip, not
      // a real "no signal" state, so it's worth a couple of quick retries
      // before believing it. An ApiError means the server itself answered
      // (401, 500, ...), which no amount of retrying fixes, so that's
      // rethrown immediately rather than treated the same as a dropped
      // connection.
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const res = await apiRequest("GET", url);
          const json = await res.json();
          saveDayCache(dayKey, json);
          setOffline(false);
          return json;
        } catch (err) {
          // A 5xx means the server answered and failed, so retrying is pointless --
          // but a cached day is not. An athlete standing in a gym mid-session should
          // still see their own prescription off a server fault; the alternative is
          // a blank screen and a session they cannot log.
          //
          // NOT for a 401 or 403. Those say this person may not have this data right
          // now (signed out, or the guardian gate holding an account shut), and
          // serving a cached copy would be handing athlete data to somebody the
          // server just refused. Status decides, not the shape of the error.
          if (err instanceof ApiError) {
            if (err.status >= 500) {
              const cached = loadDayCache<DayDetail>(dayKey);
              if (cached) {
                setOffline(true);
                return cached;
              }
            }
            throw err;
          }
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 400 * attempt));
            continue;
          }
          const cached = loadDayCache<DayDetail>(dayKey);
          if (cached) {
            setOffline(true);
            return cached;
          }
          throw err;
        }
      }
      // Unreachable -- the loop above always either returns or throws --
      // but TypeScript can't see that, so this satisfies the return type.
      throw new Error("Unreachable");
    },
    // Workout data (history, PRs, prescriptions) must always reflect the
    // most recent log -- never serve a cached snapshot from before the last
    // completion just because it's still within the default staleTime window.
    staleTime: 0,
    refetchOnMount: "always",
  });

  // If a genuinely dropped connection did trigger the offline fallback
  // above, don't make the athlete navigate away and back just to clear it
  // -- the moment the browser itself reports connectivity restored, refetch
  // so the banner disappears on its own.
  useEffect(() => {
    if (!offline) return;
    const onOnline = () => qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [offline, apiBase, qc]);

  const [items, setItems] = useState<ItemState[]>([]);
  const [hydrated, setHydrated] = useState(false);
  // The day's one "Warm-up done" tick (2026-11-22). State for the screen, a ref for the payload
  // builder (which runs from timers and beacons, not renders). Hydrated with everything else.
  const [warmupDone, setWarmupDone] = useState(false);
  const warmupDoneRef = useRef(false);
  const dayHasWarmupRef = useRef(false);
  // THE SCREEN HYDRATES FROM A FETCH, NEVER FROM A CACHED PICTURE OF THE DAY.
  //
  // React Query hands `data` back synchronously from its cache on mount -- the in-memory copy
  // from the last time this day was read, or the persisted one from localStorage -- and only
  // THEN runs the refetch that refetchOnMount: "always" asks for. The hydration effect below
  // used to fire on that cached answer, latch `hydrated`, and ignore the fresh one when it
  // landed ("items only ever hydrates from data once per mount"). Silent autosaves never
  // invalidate this query, so the cache is the day as it was when the screen was FIRST
  // opened, however many sets were saved since.
  //
  // 2026-11-05, 19:11 UTC: this day was first opened empty at 18:59, three camera sets were
  // filmed and saved live, the screen was reopened, React Query handed it the 18:59 copy (no
  // log, no sets), the 30KB refetch with the three sets arrived a beat later and was ignored,
  // and the next autosave sent three exercises with no sets and no revision claim. The server
  // took it and the three sets, their clips and their traces were gone. The 409s this screen
  // kept meeting on every return to a day ("updated somewhere else") were the same stale
  // hydration being refused on the days where the cache at least held a revision.
  //
  // So hydration waits for data that was FETCHED after the moment it was asked for: this ref
  // holds that moment (mount, and again when a 409 asks for a rehydration) and only data whose
  // dataUpdatedAt is at or past it is built into state. A cached answer carries the time it
  // was originally fetched and never qualifies; the refetch does; the offline fallback inside
  // queryFn resolves as a fresh result and qualifies too, which is the one case a cached day
  // is deliberately shown.
  const hydrateFromFetchesAfterRef = useRef(Date.now());
  // Which revision of the stored log this screen's state was built from, sent with
  // every save so the server can refuse one built on a stale picture of the day
  // rather than replace the day with it -- see workoutLogs.revision. Null before a
  // log exists (nothing to conflict with) and re-read from the server's answer on
  // every successful save, since each save advances it.
  const baseRevisionRef = useRef<number | null>(null);
  // Whether a save's response was lost in transit since the last confirmed one -- see the 409
  // catch-up in the save's catch block.
  const lostResponsePossibleRef = useRef(false);
  // Whether anything changed since the last save that reached the server. The unmount handler
  // used to re-queue the whole day unconditionally -- on 2026-09-28 that queued a 5MB day whose
  // every save had already landed, tripped "ran out of offline storage", and then replayed the
  // stale snapshot under the next account that signed in.
  const dirtySinceSyncRef = useRef(false);
  // The server row id of every saved set on this day, keyed `${programExerciseId}:${setNumber}`.
  // Seeded from the day read and replaced from every synced save (a save reinserts the day, so
  // every id changes). A clip queued for later upload carries the id current at record time so
  // the attach can name its row exactly; the tuple stays in the address as the fallback for
  // when a later save has replaced that row. See attachVideoToSetSchema in shared/schema.ts.
  const setRowIdsRef = useRef<Map<string, number>>(new Map());
  function setRowIdFor(programExerciseId: number, setNumber: number): number | undefined {
    return setRowIdsRef.current.get(`${programExerciseId}:${setNumber}`);
  }
  /** A set clip's address, asked for again. Nothing on the screen's state is changed: the fresh
   * address is only for the player that could not load the old one. */
  async function refreshSetVideoUrl(kind: "exercise" | "corrective", refId: number, setNumber: number): Promise<string | null> {
    const dayUrl = `${apiBase}/day?assignmentId=${assignmentId}&programDayId=${programDayId}&date=${date}`;
    const fresh = (await (await apiRequest("GET", dayUrl)).json()) as DayDetail;
    const entry = fresh.log?.entries.find((e) => (kind === "corrective" ? e.correctiveId : e.programExerciseId) === refId);
    return entry?.sets.find((set) => set.setNumber === setNumber)?.formCheckVideoUrl ?? null;
  }
  // Peek + Rail accordion: at most one exercise expanded at a time (its own
  // ItemState.key), the whole workout always visible/scrollable above and
  // below it -- replaces the old separate "overview list" vs. "full-screen
  // single-exercise" viewMode split. null means nothing's expanded yet.
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  // One entry per rendered exercise card (keyed by ItemState.key), so the
  // effect below can scroll whichever one just became the expanded one
  // into view -- see that effect's own comment for why this exists at
  // all. A plain Map ref rather than one ref per item: the item list
  // itself is dynamic (superset membership, exercise substitutions), so
  // there's no fixed number of hooks to declare refs for up front.
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  // Newly-expanded exercise scrolls itself to the top of the screen,
  // rather than leaving the scroll position wherever the collapse (of
  // whatever was previously open) and expand (of this one) reflow
  // happened to land it -- reported directly: opening Box Jump while Back
  // Squat was still open collapsed Back Squat and expanded Box Jump in
  // the same reflow, and the net height change routinely left the
  // viewport showing some arbitrary middle point of the page instead of
  // the exercise the athlete just tapped, forcing a manual scroll up just
  // to see what they opened. requestAnimationFrame (not a bare synchronous
  // call) waits for that reflow to actually finish before measuring/
  // scrolling, so this doesn't scroll to a stale pre-collapse position.
  // scrollMarginTop on the card itself (set alongside the ref below) is
  // what keeps this landing BELOW AppShell's sticky title bar instead of
  // tucking the exercise name underneath it, using the same
  // --app-shell-sticky-height CSS var that bar already publishes for
  // exactly this kind of offset.
  useEffect(() => {
    if (!expandedKey) return;
    const el = itemRefs.current.get(expandedKey);
    if (!el) return;
    const id = requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(id);
  }, [expandedKey]);
  // The mini-rail under each exercise's name is the set pager, not just a
  // progress readout -- tapping segment N shows set N and nothing else
  // (see ExerciseLogContent's own visibleSetIndex). Keyed per exercise so
  // switching which exercise is open doesn't lose where a collapsed one
  // was left. Missing key means set 1.
  const [visibleSetByKey, setVisibleSetByKey] = useState<Record<string, number>>({});
  const restTimerRef = useRef<RestTimerHandle>(null);
  // Swipe left/right on the open exercise's card pages between sets (see
  // handleSwipeStart/handleSwipeEnd below) -- declared up here with the
  // rest of the hooks, not next to those handlers, since this component
  // has an early return for the loading state further down and a hook
  // can't sit after that without breaking React's hook-order rule.
  // axis starts undecided each gesture and locks to whichever direction
  // the first real movement reads as (see handleSwipeMove); target is the
  // real DOM node the gesture started on, kept so the hand-attached
  // touchmove listener (see handleSwipeStart's own comment on why it can't
  // just be a JSX onTouchMove prop) can be removed again in handleSwipeEnd.
  const swipeStartRef = useRef<{
    x: number;
    y: number;
    axis: "horizontal" | "vertical" | null;
    lastDx: number;
    target: HTMLDivElement;
  } | null>(null);

  // Keep the screen awake for the length of an active logging session --
  // athletes are usually mid-set with the phone propped up, not holding it.
  useWakeLock(expandedKey !== null);

  useEffect(() => {
    if (data && !hydrated && dataUpdatedAt >= hydrateFromFetchesAfterRef.current) {
      const defaultUnit: WeightUnit = user?.preferredWeightUnit ?? "lbs";
      const correctiveItems = data.correctives.map((c) =>
        buildItem(
          "corrective",
          c,
          data.log?.entries.find((e) => e.correctiveId === c.id),
          data.day.weekNumber,
          defaultUnit,
        ),
      );
      const exerciseItems = data.day.exercises.map((pe) =>
        buildItem(
          "exercise",
          pe,
          data.log?.entries.find((e) => e.programExerciseId === pe.id),
          data.day.weekNumber,
          defaultUnit,
        ),
      );
      setItems([...correctiveItems, ...exerciseItems]);
      warmupDoneRef.current = data.log?.warmupDone === true;
      setWarmupDone(warmupDoneRef.current);
      dayHasWarmupRef.current = warmupHasItems(data.day.warmup);
      baseRevisionRef.current = data.log?.revision ?? null;
      const seeded = new Map<string, number>();
      for (const e of data.log?.entries ?? []) {
        if (e.programExerciseId == null) continue;
        for (const st of e.sets) if (st.id != null) seeded.set(`${e.programExerciseId}:${st.setNumber}`, st.id);
      }
      setRowIdsRef.current = seeded;
      // WHAT THE SERVER JUST SENT, THE SERVER HAS. Every capture on this freshly fetched day is
      // marked held, so the first save after opening a filmed day does not send it all back
      // (it did: megabytes, to change a rep count). A take filmed from here on is a new version
      // of its set's capture and is sent in full. A fresh hydration starts the count again.
      captureVersionRef.current = new Map();
      capturePersistedRef.current = new Set();
      for (const it of [...correctiveItems, ...exerciseItems]) {
        for (const st of it.sets) if (setHasCapture(st)) capturePersistedRef.current.add(captureKey(it.key, st.setNumber));
      }
      setHydrated(true);
      setExpandedKey(null);
    }
  }, [data, dataUpdatedAt, hydrated, user]);

  // Per-exercise, not an account-wide PATCH like this used to be -- a
  // superset can pair a lbs lift with a kg lift, so switching one card's
  // unit only touches that card's own item state (autosaved like any other
  // edit), never the athlete's account-level default.
  function setItemWeightUnit(key: string, weightUnit: WeightUnit) {
    const nextItems = commitItems((prev) => {
      return prev.map((it) => (it.key === key ? { ...it, weightUnit } : it));
    });
    scheduleAutosave(nextItems);
  }

  // Shared by every save path (explicit button taps, debounced autosave, and
  // the flush-on-close beacon) so they can never drift out of sync with each
  // other -- takes the items array as a snapshot rather than reading `items`
  // state directly, since the autosave/capture paths need to save data from
  // the instant right after a setItems update, before this component has
  // re-rendered with it.
  // Set keys whose capture data the SERVER is confirmed to hold. Only these may be omitted
  // from a payload, and only because submitWorkoutLog now carries an omitted column forward
  // (see priorCaptureByKey there). Confirmed means the save came back synced === true.
  //
  // synced is the load-bearing word. onSuccess is NOT proof of storage in this component: the
  // save's mutationFn catches every non-permanent failure -- network error, 401, 5xx -- queues
  // the payload offline and RESOLVES with { synced: false }, so onSuccess runs for exactly the
  // case where nothing reached the server. Recording persistence on onSuccess alone would mark
  // data as safely stored at the moment it demonstrably was not, and the next autosave would
  // then omit it against a server that never had it.
  const capturePersistedRef = useRef<Set<string>>(new Set());
  /* WHICH CAPTURES A GIVEN PAYLOAD ACTUALLY CARRIED, keyed by the payload object itself.
   *
   * capturePersistedRef decides what future saves may OMIT, so a set entering it without
   * having reached the server is silent, permanent loss of that set's frames. It used to be
   * filled from itemsRef.current -- the CURRENT state -- inside `if (synced)`, which is
   * necessary but not sufficient: a capture that finished while a save was in flight was
   * marked server-held by a save whose payload was built before it existed and therefore never
   * contained it. Every later save then omitted it, and nothing ever sent it. With a ten-second
   * save and an analysis finishing in the background, that race is the normal case, not a
   * corner.
   *
   * The payload is the only honest record of what was sent, and it is already handed to
   * onSuccess as the mutation's variables, so it needs no new plumbing. A WeakMap because the
   * payload is short-lived and must not be kept alive by this bookkeeping. A payload NOT in the
   * map -- a replay off the offline queue -- marks nothing, which costs one re-send and can
   * never lose anything. */
  const capturesSentRef = useRef<WeakMap<object, Set<string>>>(new WeakMap());
  /* WHICH TAKE of a set a mark is about. A set can be filmed again, and "the server holds set 3's
   * capture" is only true of the take it was sent. The key therefore names the take: the set plus
   * a count that goes up each time a new capture lands on it (updateSet). A mark made for take 1
   * says nothing about take 2, whenever the save that carried take 1 happens to finish -- which
   * is what lets a save that waited behind another be built when it is SENT (see queueSave)
   * without ever omitting a retake the server has not seen. */
  const captureVersionRef = useRef<Map<string, number>>(new Map());
  const captureKey = (itemKey: string, setNumber: number) => captureToken(captureVersionRef.current, itemKey, setNumber);

  // The camera's record of the take counts as capture too (2026-12-22): 80 to 200KB a take, and
  // like the traces it only changes when the set is filmed. See buildLogPayload.
  function setHasCapture(s: SetRow) {
    return s.skeletonFrames != null || s.barPathTrace != null || s.armPathTrace != null || s.trackingDiagnostics != null;
  }

  // omitPersistedCapture drops the frame-by-frame columns for sets the server already holds.
  // One tracked set is roughly 1.9MB of skeleton frames and bar path, and this payload carries
  // every set of the day, so a debounced autosave on every keystroke was re-uploading megabytes
  // that had not changed. Capture data only changes when a set is newly tracked, and that save
  // goes through autosaveNow, which never omits.
  function buildLogPayload(
    itemsSnapshot: ItemState[],
    completed: boolean,
    omitPersistedCapture = false,
  ) {
    const sentCaptureKeys = new Set<string>();
    const payload = {
      assignmentId: Number(assignmentId),
      programDayId: Number(programDayId),
      date,
      completed,
      // Undefined rather than null when there is no stored log yet: the server
      // treats an absent baseRevision as "no claim about what was there", which is
      // what a first save actually is.
      baseRevision: baseRevisionRef.current ?? undefined,
      // Only a day with a warm-up sends the tick; otherwise it is omitted and left as stored.
      ...(dayHasWarmupRef.current ? { warmupDone: warmupDoneRef.current } : {}),
      entries: itemsSnapshot.map((it) => ({
        programExerciseId: it.kind === "exercise" ? it.refId : undefined,
        exerciseId: it.exerciseId,
        correctiveId: it.kind === "corrective" ? it.refId : undefined,
        weightMode: it.weightMode,
        weightUnit: it.weightUnit,
        rpe: it.rpe ? Number(it.rpe) : null,
        notes: it.athleteNotes || null,
        sets: it.sets.map((s) => {
          // Omitted, not nulled. The server treats an absent key as "keep what you have" and
          // an explicit null as "clear it", so nulling here would erase the very data this is
          // trying to avoid re-uploading.
          const omitCapture =
            omitPersistedCapture && capturePersistedRef.current.has(captureKey(it.key, s.setNumber));
          // Recorded only when this payload really carries the frames -- see capturesSentRef.
          if (!omitCapture && setHasCapture(s)) sentCaptureKeys.add(captureKey(it.key, s.setNumber));
          const capture = omitCapture
            ? {}
            : {
                barPathTrace: s.barPathTrace,
                armPathTrace: s.armPathTrace,
                // THE TAKE'S CAMERA RECORD RIDES WITH ITS TRACES (2026-12-22). It was sent with
                // every set on every save: Scott's console showed 2,818KB going up for a save
                // that carried no trace at all, twenty takes' records re-sent to change nothing.
                // Omitted like the traces once the server has confirmed this take; the server
                // keeps what it has when the key is absent (submitWorkoutLog).
                trackingDiagnostics: s.trackingDiagnostics,
                // Omitted while the server holds this set's trace file and nothing replaced it --
                // see SetRow.skeletonHeldOnServer. A null here would delete that file.
                ...(s.skeletonFrames == null && s.skeletonHeldOnServer ? {} : { skeletonFrames: s.skeletonFrames }),
              };
          return {
          setNumber: s.setNumber,
          side: s.side,
          rpe: s.rpe ? Number(s.rpe) : null,
          reps: s.reps || null,
          weight: s.weight || null,
          bandColor: s.bandColor || null,
          boxHeight: s.boxHeight || null,
          boxHeightUnit: s.boxHeight ? s.boxHeightUnit : null,
          peakVelocityMps: s.peakVelocityMps,
          meanVelocityMps: s.meanVelocityMps,
          concentricSeconds: s.concentricSeconds,
          eccentricSeconds: s.eccentricSeconds,
          barPathDeviationCm: s.barPathDeviationCm,
          formFaults: s.formFaults,
          repBreakdown: s.repBreakdown,
          peakPowerWatts: s.peakPowerWatts,
          meanPowerWatts: s.meanPowerWatts,
          eccentricMeanVelocityMps: s.eccentricMeanVelocityMps,
          romCm: s.romCm,
          meanEai: s.meanEai,
          velocityLossPercent: s.velocityLossPercent,
          formCheckVideoUrl: s.formCheckVideoUrl,
          removeFormCheckVideo: s.removeFormCheckVideo,
          formCheckFlag: s.formCheckFlag,
          videoFavorited: s.videoFavorited,
          jumpHeightCm: s.jumpHeightCm,
          jumpDistanceCm: s.jumpDistanceCm,
          groundContactSeconds: s.groundContactSeconds,
          reactiveStrengthIndex: s.reactiveStrengthIndex,
          jumpBreakdown: s.jumpBreakdown,
          swingSeparationDeg: s.swingSeparationDeg,
          swingTempoRatio: s.swingTempoRatio,
          swingBackswingMs: s.swingBackswingMs,
          swingDownswingMs: s.swingDownswingMs,
          swingHeadSwayCm: s.swingHeadSwayCm,
          swingTrustScore: s.swingTrustScore,
          medBallPeakSpeedMps: s.medBallPeakSpeedMps,
          medBallReleaseHeightCm: s.medBallReleaseHeightCm,
          medBallTrustScore: s.medBallTrustScore,
          // null, never [], when there were no throws: an empty list is not camera data (2026-12-29).
          medBallRepBreakdown: s.medBallRepBreakdown.length > 0 ? s.medBallRepBreakdown : null,
          kbSwingPeakSpeedMps: s.kbSwingPeakSpeedMps,
          kbSwingPeakHeightCm: s.kbSwingPeakHeightCm,
          kbSwingTrustScore: s.kbSwingTrustScore,
          horizontalLoadElapsedSeconds: s.horizontalLoadElapsedSeconds,
          horizontalLoadDistanceYards: s.horizontalLoadDistanceYards,
          horizontalLoadAvgSpeedYardsPerSec: s.horizontalLoadAvgSpeedYardsPerSec,
          legDriveAsymmetry: s.legDriveAsymmetry,
          armDriveAsymmetry: s.armDriveAsymmetry,
          trustScores: s.trustScores,
          captureDeviceInfo: s.captureDeviceInfo,
          ...capture,
          };
        }),
      })),
    };
    // THE RECORD TRAVELS WITH THE PAYLOAD, not beside it in a WeakMap.
    //
    // 2026-10-06, off Scott's 629 console: saves back to 7.0, 7.6 and 7.8MB and climbing, where
    // build 620 had them at 134KB after the first. The omission was wired correctly and simply
    // never got to act, because that session was full of 409s and NetworkErrors -- and a payload
    // REPLAYED off the offline queue has been serialised to a file and read back, so it is a
    // different object and the WeakMap no longer knows it. 624's note called that "one re-send
    // that can never lose anything"; on a flaky connection it is EVERY re-send, forever, and the
    // payload grows until it fails. Which is the 13MB failure of build 620 returning by another
    // door: a 16MB video upload and a 409 in that same log are what it cost.
    //
    // So the list is carried on the payload itself and survives the round trip through the queue
    // file. `sentCaptureKeys` is stripped by the server's zod like any undeclared field, so it
    // costs the wire a few dozen bytes of key strings and nothing else. The WeakMap stays as the
    // fast path for a payload that never left memory, and the two cannot disagree because both
    // are written here, from the same Set, at the one place omission is decided.
    capturesSentRef.current.set(payload, sentCaptureKeys);
    (payload as { sentCaptureKeys?: string[] }).sentCaptureKeys = [...sentCaptureKeys];
    return payload;
  }

  // How many autosaves in a row have failed -- reset to 0 on any success.
  // A single silent failure is expected background noise (a blip); this is
  // what lets a *persistent* one (expired session, a real server rejection)
  // get surfaced instead of the athlete training an entire session under
  // the impression it's all being logged.
  const consecutiveAutosaveFailuresRef = useRef(0);
  // HTTP status of the last save the server permanently refused, or null. Read by the
  // unmount handler so it does not re-queue a payload already known to be unsyncable.
  const lastPermanentRejectionRef = useRef<number | null>(null);

  const submitMutation = useMutation({
    mutationFn: async ({
      payload,
      silent,
      replay,
    }: {
      // Already built by the caller (queueSave, or a recovered offline
      // entry replayed as-is) rather than an itemsSnapshot -- see
      // queueRawSave's own comment for why the queue operates at this
      // level instead of taking itemsSnapshot/completed directly.
      payload: ReturnType<typeof buildLogPayload>;
      // Autosaves shouldn't toast on every keystroke-adjacent save or steal
      // focus with a loading state -- only the explicit "Mark Workout
      // Complete" tap does, since that's a real state transition worth
      // confirming, not just a background save.
      silent?: boolean;
      // Replayed from the offline queue rather than built by this screen -- see runQueuedSave.
      replay?: boolean;
    }) => {
      try {
        // HOW BIG IS THIS SAVE, AND HOW LONG DID IT TAKE.
        //
        // The athlete counted about 22 seconds of "Finishing" after a filmed set, and the video
        // upload was assumed to be the whole of it. It may not be: this payload carries the day,
        // and a tracked set's skeletonFrames are roughly 900 frames x 33 landmarks -- the
        // express.json limit was raised to 25MB for exactly this shape. On cellular that is tens
        // of seconds on its own.
        //
        // Nobody has measured which of the two it is, and every camera wait before this one was
        // guessed at before somebody measured. So the size and the round trip are both recorded,
        // per save, on the one instrument that works on a phone.
        const bytes = JSON.stringify(payload).length;
        const skeletonBytes = (payload.entries ?? []).reduce(
          (sum: number, e: any) =>
            sum
            + (e.sets ?? []).reduce(
              (setSum: number, set: any) =>
                setSum
                + (set.skeletonFrames ? JSON.stringify(set.skeletonFrames).length : 0)
                + (set.barPathTrace ? JSON.stringify(set.barPathTrace).length : 0)
                + (set.armPathTrace ? JSON.stringify(set.armPathTrace).length : 0),
              0,
            ),
          0,
        );
        logDebug(
          "SAVE",
          `log POST sending ${Math.round(bytes / 1024)}KB (traces ${Math.round(skeletonBytes / 1024)}KB)`,
        );
        // AND IF IT IS TOO BIG TO BE ACCEPTED, THE REPLAY GOES AND THE NUMBERS STAY.
        //
        // express.json's 25MB limit answers an oversized body with a bare 413 before any route
        // or validator runs, and 413 is a 4xx -- so the classifier below called it permanent and
        // a filmed set was destroyed with no row and no diagnostics. That is what happened to
        // the Medicine Ball Rotational Throw of 2026-10-04 (Scott: "nothing should reject ... the
        // rejected med ball throw is unacceptable"), and a both-sides set is long enough to do it
        // on its own once the day's other takes are in the same payload.
        //
        // Shedding here rather than only reacting to a 413: the 413 costs a round trip of a
        // 25MB upload on cellular before anything is learned. See shared/shed-traces-to-fit.ts
        // for what is given up and in what order -- never the metrics, never the diagnostics.
        const shedResult = shedTracesToFit(payload);
        if (shedResult.shed.length > 0) logDebug("SAVE", describeShed(shedResult));
        const startedAt = Date.now();
        const res = await apiRequest("POST", `${apiBase}/log`, payload);
        lostResponsePossibleRef.current = false;
        logDebug(
          "SAVE",
          `log POST ok (${payload.entries?.length ?? 0} exercises) in ${Date.now() - startedAt}ms`,
        );
        return { synced: true as const, data: await res.json(), silent };
      } catch (err) {
        // WHETHER A SET REACHED THE SERVER IS THE FIRST QUESTION AND THERE WAS NO WAY TO ASK IT.
        //
        // The debug console logs AUTH and NAV. A save that silently failed showed up in neither,
        // so "my set disappeared" and "the capture never reached the tracking report" both had
        // to be diagnosed by reasoning rather than by looking -- and the actual cause (a
        // transport failure being misfiled as a permanent rejection, see NetworkError) sat
        // undetected for four builds. One line per save outcome is the cheapest instrument that
        // would have shown it immediately.
        logDebug(
          "SAVE",
          `log POST FAILED: ${err instanceof ApiError ? `${err.status} ${err.message}` : String(err)}`,
        );
        // A TRANSPORT FAILURE MAY HAVE LANDED. `fetch` rejecting means the RESPONSE never
        // arrived, not that the request did not: the server may have applied this save and
        // advanced the revision. Remembered so the 409 that follows can be told apart from a
        // genuine edit on another device.
        if (err instanceof NetworkError) lostResponsePossibleRef.current = true;

        // A 409 AFTER A LOST RESPONSE IS OUR OWN SAVE, AND THE PAGE CATCHES UP INSTEAD OF
        // STALLING. Scott, 2026-09-28, build 553: the 57:09 save succeeded, the next one
        // failed with "Load failed" but had landed, and EVERY save for the rest of the session
        // was refused as stale -- queued, then replayed under the wrong account and dropped.
        // Two camera sets never reached the server. Rule: on a 409, re-read the day; if the
        // stored revision is exactly one ahead of ours and a response was lost, the day moved
        // because of us, so adopt the revision and send this payload again. Anything else is
        // somebody else's edit and falls through to the reload below.
        // A null claim counts too: a first save that landed but lost its response leaves the
        // ref null while the server holds revision 0, and the server refuses the next
        // claim-less save (it has to -- a claim-less save over an existing log is otherwise
        // the stale screen that deleted three sets on 2026-11-05). The arithmetic below
        // treats "no revision" as one before the first.
        // ANY 409, REPLAY OR NOT, CATCHES UP (2026-11-17, round twenty's bench set 2). The catch-up
        // used to run only on a first send after a lost response, so the queued replay of a save
        // whose response was lost met 409 every time and the queue dropped it. Now: re-read the
        // day and re-send at the server's revision whenever this save still carries every set the
        // server holds (queued-save-rebase.ts); otherwise it is queued and held, never dropped.
        if (err instanceof ApiError && err.status === 409) {
          const dayUrl = `${apiBase}/day?assignmentId=${assignmentId}&programDayId=${programDayId}&date=${date}`;
          try {
            const fresh = (await (await apiRequest("GET", dayUrl)).json()) as {
              log?: { revision?: number; entries?: [] } | null;
            };
            const decision = rebaseDecision(payload as QueuedSavePayload, fresh.log);
            if (decision.kind === "resend") {
              logDebug("SAVE", `409 caught up: re-sending at revision ${decision.serverRevision}`);
              baseRevisionRef.current = decision.serverRevision;
              lostResponsePossibleRef.current = false;
              const resent = await apiRequest("POST", `${apiBase}/log`, decision.payload);
              logDebug("SAVE", `log POST ok after catch-up (${payload.entries?.length ?? 0} exercises)`);
              return { synced: true as const, data: await resent.json(), silent };
            }
            logDebug("SAVE", `409 held: ${decision.why}`);
          } catch (recoverErr) {
            logDebug("SAVE", `409 catch-up failed, kept: ${String(recoverErr)}`);
          }
        }
        // A genuine rejection of the payload itself (bad data, forbidden,
        // not found) should surface as an error same as always -- retrying
        // it later won't change the outcome. Everything else -- a raw
        // network failure, a 401 (a stalled/expired session looks
        // identical to a real logout from here, but the 30-day session
        // cookie means it's almost always still valid server-side once the
        // connection recovers), or a 5xx blip -- gets queued for automatic
        // retry instead of silently dropping the athlete's data. This is
        // what makes autosave safe to run silently: a queued entry gets
        // replayed by startOfflineLogSync on the next reconnect/reload, so
        // nothing typed is ever lost to a transient hiccup.
        // A 409 IS "YOU ARE OUT OF DATE", NOT "YOUR DATA IS BAD".
        //
        // The workout log answers 409 when the day changed since this screen loaded. That is a
        // stale-version problem -- the payload is fine and the same payload against a refreshed
        // day would land. Classifying it with the other 4xx threw it away: the save was thrown
        // rather than queued, the offline rescue that exists for exactly this could not run, and
        // Scott's set 3 never reached the server while the queue flushed every twenty seconds
        // forever. Confirmed from his own debug console, 2026-09-22:
        //   log POST FAILED: 409 This workout was updated somewhere else since this screen loaded
        //   classified PERMANENT (409) -- not queued
        //   flush: 1 queued day(s)   [repeating]
        //
        // Same shape as the NetworkError-as-ApiError bug this classifier already carries a note
        // about: a retryable failure wearing a permanent failure's clothes, and the cost is a
        // logged set. 401 was already excluded for the same reason -- a stalled session looks
        // identical to a real logout from here.
        // A 400 IS OUR OWN VALIDATOR SAYING NO, AND OUR OWN VALIDATOR CAN BE FIXED.
        //
        // Build 569, 2026-09-29, the first bench set the camera ever counted right: the 3D
        // ruler's diagnostics label ran to 62 characters, the schema capped it at 40, the
        // server said 400, this classifier said permanent, and ten reps plus 4MB of traces
        // were gone before Scott had read the debug console. A 400 from a schema is a bug in
        // the SCHEMA more often than in the set; the payload is the device's own record and
        // nothing else has it. It is queued and HELD (see flushPendingLogs), retried on a slow
        // clock for a week so a server fix rescues it, and only then given up on.
        // A 413 IS "THIS BODY IS TOO BIG", WHICH IS A FACT ABOUT THE REPLAY, NOT ABOUT THE SET.
        //
        // shedTracesToFit above is meant to stop this ever being asked, and it still has to be
        // in the list: the budget is measured in JSON.stringify units against a limit measured
        // in encoded bytes, so a payload full of non-ASCII can clear the budget and fail the
        // limit. Thrown, it destroys a filmed set outright -- which is exactly what it did to
        // the 2026-10-04 med ball throw. Queued and held, the replay runs through
        // shedTracesToFit again (runQueuedSave) and lands the numbers.
        // NOTHING IS PERMANENT ANY MORE (Scott, 2026-11-17: "The server should have kept trying
        // until it was successful, periodic end of story"). Every refusal is queued and held on
        // this phone; the flush retries it on a slowing clock until it lands.
        const isPermanentRejection = false as boolean;
        // Remembered for the unmount handler below, which used to re-queue this exact
        // payload unconditionally. That turned a visible error into silent data loss: the
        // queue replays it, gets the same 4xx, and DELETES the entry as unsyncable. The
        // athlete then sees "A workout you logged offline was rejected by the server and
        // can't be synced" for a save that had already failed in front of them.
        if (isPermanentRejection) {
          logDebug("SAVE", `classified PERMANENT (${(err as ApiError).status}), not queued`);
          lastPermanentRejectionRef.current = (err as ApiError).status;
          throw err;
        }
        lastPermanentRejectionRef.current = null;
        logDebug("SAVE", "queued for retry");
        queueLog(dayKey, `${apiBase}/log`, payload);
        return { synced: false as const, data: null, silent };
      }
    },
    onSuccess: ({ synced, silent, data }, { payload, replay }) => {
      // Read before the line below clears it: did anybody type on THIS screen since it loaded?
      const screenHadEditsSinceLoad = dirtySinceSyncRef.current;
      consecutiveAutosaveFailuresRef.current = 0;
      lastPermanentRejectionRef.current = null;
      // synced, not merely reaching onSuccess. An offline save resolves here with
      // synced === false after queueing, so trusting the hook alone would mark capture data
      // as server-held at the exact moment it was not. See capturePersistedRef.
      // Each save advances the stored revision, so the next payload has to claim the
      // new one or it would look stale to the server and be refused.
      if (synced && typeof data?.revision === "number") baseRevisionRef.current = data.revision;
      if (synced) dirtySinceSyncRef.current = false;
      if (synced) lastSyncedBodyRef.current = bodyOfSave(payload);
      // A save that carried a CAPTURE refreshes the cached day in the background, silent or
      // not. Hydration no longer reads the cache (see hydrateFromFetchesAfterRef), so this is
      // not for this screen -- it is for the offline fallback and the day cache, which are
      // written only by a fetch and would otherwise go on describing the day as it was before
      // the set was filmed. A keystroke save is left alone: the refetch is ~30KB on a filmed
      // day and a rep count is cheap to retype; a camera set is not.
      if (synced && ((payload as { sentCaptureKeys?: string[] }).sentCaptureKeys?.length ?? 0) > 0) {
        qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
      }
      // Every synced save replaces every set row, so the ids a queued clip carries are stale
      // from this moment. Take the new ones and push them into the queue before the next flush
      // can run with the old ones; the tuple fallback would still land it, but the row id is
      // the exact answer and this is the only moment it is known.
      if (synced && Array.isArray(data?.savedSetRowIds)) {
        const rows = data.savedSetRowIds as {
          programExerciseId: number | null;
          setNumber: number;
          id: number;
        }[];
        const next = new Map<string, number>();
        for (const r of rows) if (r.programExerciseId != null) next.set(`${r.programExerciseId}:${r.setNumber}`, r.id);
        setRowIdsRef.current = next;
        refreshQueuedVideoRowIds(
          { assignmentId: Number(assignmentId), programDayId: Number(programDayId), date },
          rows,
        );
        logDebug("SAVE", `set row ids refreshed (${rows.length} sets)`);
      }
      // Anything still queued for this day is now behind what the server holds, so it is not
      // a rescue any more -- replaying it would just be refused as stale. Drop it.
      if (synced) clearPendingLog(dayKey);
      // A HELD SAVE THAT LANDS IS SHOWN. When the day opens, this screen draws what the server
      // has, and a save still held on the phone (refused or offline last time) is sent a moment
      // later. Before 2026-12-29 the screen kept drawing the server's older copy after that save
      // landed, so a weight typed earlier looked lost (Sophia's first set of lunges) and the next
      // edit was refused as stale. Now the screen reloads the day it just saved, unless somebody
      // has typed here since it opened, in which case their edits are kept and the next save
      // catches up through the 409 path.
      if (synced && replay && !screenHadEditsSinceLoad) {
        logDebug("SAVE", "a held save landed: reloading the day so it shows");
        hydrateFromFetchesAfterRef.current = Date.now();
        setHydrated(false);
        qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
      }
      // ONLY WHAT THIS PAYLOAD ACTUALLY CARRIED. Reading itemsRef.current here instead marked a
      // capture that finished WHILE this save was in flight -- one the payload was built before
      // and never contained -- as server-held, after which every later save omitted it and
      // nothing ever sent it. See capturesSentRef. A payload with no record (a replay off the
      // offline queue) marks nothing, which costs a re-send and cannot lose anything.
      if (synced) {
        // The WeakMap for a payload still in memory; the payload's own list for one replayed off
        // the queue, which is a different object entirely. Either way this marks ONLY what this
        // save carried -- never the current state, which is what 624 fixed.
        const carried =
          capturesSentRef.current.get(payload) ??
          (payload as { sentCaptureKeys?: string[] }).sentCaptureKeys ??
          [];
        for (const key of carried) capturePersistedRef.current.add(key);
      }
      // The offline banner needs to reflect reality regardless of which
      // save path triggered it -- only the toast and the query refetch
      // (items only ever hydrates from `data` once per mount, so refetching
      // it mid-edit accomplishes nothing but network traffic) are skipped
      // for a silent autosave.
      setPendingSync(!synced);
      if (silent) return;
      qc.invalidateQueries({ queryKey: [`${apiBase}/calendar`] });
      qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
      if (synced) {
        hapticLight();
        toast.success(payload.completed ? t("Workout marked complete") : t("Progress saved"));
        qc.invalidateQueries({ queryKey: ["/api/athlete/trophies"] });
        for (const trophy of data?.newlyUnlockedTrophies ?? []) {
          // A "streak" trophy is checkAndAwardTrophies newly crossing one of
          // STREAK_TROPHIES' thresholds (shared/achievements.ts -- 3/5/10/20
          // days match STREAK_TIERS in streak-badge.tsx, plus 50/100 beyond
          // it), inserted once ever per athlete, so this fires exactly once
          // at the moment that tier is newly reached. Gets its own cue
          // instead of the generic success chime so a coach glancing away
          // can tell "streak milestone" apart from an ordinary trophy by
          // ear.
          if (trophy.category === "streak") {
            playStreakMilestoneChime();
          } else {
            playSuccessChime();
          }
          toast.success(t("🏆 New trophy: {name}", { name: t(trophy.label) }), {
            description: t(`${trophy.tier[0].toUpperCase()}${trophy.tier.slice(1)}`),
          });
        }
        // A distinct (stronger) haptic than the generic save confirmation
        // above, but still just a toast -- no animated overlay. The moment
        // is worth marking, not worth interrupting the athlete with.
        for (const pr of data?.newPRs ?? []) {
          hapticSuccess();
          playSuccessChime();
          // The program's own celebration (shared/brand-extras.ts, 2026-11-19): its line leads
          // the toast and its color edges it. Forge's when none is set.
          const celebration = brandExtras?.celebration;
          const cheer = celebration?.message?.trim();
          toast.success(cheer ? t("{cheer} New PR — {name}", { cheer, name: t.exercise(pr.exerciseName) }) : t("New PR — {name}", { name: t.exercise(pr.exerciseName) }), {
            description: `${pr.weight} ${pr.unit} × ${pr.reps}`,
            ...(celebration?.color ? { style: { borderLeft: `6px solid ${celebration.color}` } } : {}),
          });
        }
      } else {
        toast.info(t("You're offline — saved on this device, will sync automatically"));
      }
    },
    onError: (err: ApiError, { silent, replay }) => {
      // 409 means the stored day moved on since this screen loaded, so this payload
      // would have replaced newer data rather than merging with it (a save is a
      // delete-and-reinsert of the whole day). The server refused it; the only correct
      // recovery is to take the server's version, not to retry ours. Reloading here
      // can cost whatever was typed since the conflict, which is a far smaller loss
      // than the sets, tracked metrics and videos the overwrite used to destroy.
      if (err.status === 409) {
        // A refused REPLAY is the expected, quiet case: work this device queued while offline,
        // superseded by something newer that already reached the server. The screen is already
        // showing the server's version, so there is nothing to reload and nothing to say.
        if (replay) {
          clearPendingLog(dayKey);
          return;
        }
        if (autosaveTimerRef.current) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        setJustCompleted(false);
        // Rehydrate from the REFETCH, not from the data already in hand: without this the
        // effect fires on the very next render with the same stale `data`, hydrates from it
        // again, and the next autosave meets the same 409 -- which is the pair of 409s this
        // screen logged on every return to a day before 2026-11-05.
        hydrateFromFetchesAfterRef.current = Date.now();
        setHydrated(false);
        baseRevisionRef.current = null;
        qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
        toast.info(t("Catching up with the saved version of this workout, one moment."), {
          duration: 6000,
        });
        return;
      }
      if (!silent) {
        // The only non-silent save is a "Mark Workout Complete" tap, so a
        // genuine rejection here means that optimistic flip was wrong --
        // put the button back to actionable rather than leaving it stuck
        // showing "Completed" for a save that never landed.
        setJustCompleted(false);
        toast.error(err.message ? t(err.message) : t("Could not save workout"));
        return;
      }
      // A silent autosave failure (expired session, a server-side rejection)
      // is invisible by design for a one-off blip -- but if it keeps
      // failing, the athlete is training an entire session believing it's
      // being logged when nothing is actually reaching the server. Surface
      // that loudly once it's clearly not transient, rather than never.
      consecutiveAutosaveFailuresRef.current += 1;
      if (consecutiveAutosaveFailuresRef.current === 3) {
        toast.error(t("Your sets aren't saving, reload this page and log back in if needed."), {
          duration: 15000,
        });
      }
    },
  });

  // Kept in sync with `items` on every render so the flush-on-close handler
  // (registered once, not re-attached on every keystroke) can always read
  // the latest state without a stale closure.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // EVERY EDIT GOES THROUGH HERE, AND THE NEXT STATE IS COMPUTED NOW, NOT INSIDE THE UPDATER.
  //
  // The five edit paths used to do `let next = []; setItems(prev => { next = ...; return next });
  // autosave(next)`. That only works when React runs the updater synchronously, which it does
  // ONLY if the component has no update already pending. The moment after a capture dialog
  // closes it always has one -- the dialog's own state flips, setExpandedKey, the toast -- so
  // the updater was deferred to the next render and `next` was still [] when autosaveNow ran.
  // buildLogPayload then sent entries: [] with a CURRENT baseRevision, the stale guard passed,
  // and submitWorkoutLog's delete-and-reinsert wiped every entry of the day. From the athlete's
  // side: film a set, and the whole workout is gone. Computing from itemsRef.current here is
  // what makes the snapshot the autosave sends the state the athlete actually has, and keeping
  // the ref current inside the same call is what lets two edits in one tick compose instead of
  // the second overwriting the first.
  function commitItems(compute: (prev: ItemState[]) => ItemState[]): ItemState[] {
    const next = compute(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
    return next;
  }

  // A SAVE BUILT BEFORE HYDRATION SAYS "THIS DAY HAS NO EXERCISES", AND THE SERVER BELIEVES IT.
  //
  // submitWorkoutLog is a delete-and-reinsert of every entry on the day (see its own comment):
  // whatever `entries` the payload carries becomes the whole log. `items` starts [] and is only
  // filled by the hydrate effect above, which never runs when the day read FAILS -- the screen
  // then renders <ReadFailed>, correctly, but the teardown handlers below still fired, built a
  // payload from that empty state and either beaconed it (visibilitychange/pagehide) or wrote it
  // to the offline queue (unmount) with no baseRevision to be refused on -- an absent
  // baseRevision is "no claim about what was there", so the stale guard passes and the day's
  // entire logged workout is deleted. Backgrounding the app or navigating away from a workout
  // that failed to load was enough. Nothing about it is visible until the athlete reopens the
  // day and finds it empty.
  //
  // The guard is hydration, not `items.length`: a genuinely empty day is indistinguishable from
  // an unloaded one by length alone, and there is nothing to save in either case.
  const hydratedRef = useRef(false);
  useEffect(() => {
    hydratedRef.current = hydrated;
  }, [hydrated]);

  // Fires a haptic exactly once per set the moment it newly qualifies as a
  // PR, rather than on every render isPR happens to be true (which would
  // just replay the buzz continuously while the crown icon stays visible).
  // Keyed by item+set number, not by a version/edit counter, so re-entering
  // the same PR value twice in a row (e.g. undo then redo) doesn't refire.
  const notifiedPrKeysRef = useRef(new Set<string>());
  useEffect(() => {
    for (const item of items) {
      const earlierSetsThisSession: { reps: string; weight: string }[] = [];
      for (const set of item.sets) {
        const complete = isSetComplete(item, set);
        const isPR =
          complete &&
          isRepCountPR(item.setHistory, set.reps, item.weightMode, set.weight, earlierSetsThisSession);
        const key = `${item.key}-${set.setNumber}`;
        if (isPR && !notifiedPrKeysRef.current.has(key)) {
          notifiedPrKeysRef.current.add(key);
          hapticSuccess();
        } else if (!isPR) {
          notifiedPrKeysRef.current.delete(key);
        }
        earlierSetsThisSession.push(set);
      }
    }
  }, [items]);

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dayCompletedRef = useRef(false);
  useEffect(() => {
    dayCompletedRef.current = data?.log?.completed ?? false;
  }, [data?.log?.completed]);

  // Drives the "Mark Workout Complete" button's own visual state, separate
  // from dayCompletedRef -- flips true the instant the button is tapped
  // (before the round trip even starts) so there's no visible gap where the
  // button just sits disabled waiting on the network. Synced from the real
  // server value once known (mount, or any later refetch) so reopening an
  // already-completed day shows it correctly without needing a tap first.
  const [justCompleted, setJustCompleted] = useState(false);
  // The program's own words and sign-off (shared/brand-extras.ts, 2026-11-19).
  const { extras: brandExtras, words: programWords } = useBrandExtras();
  useEffect(() => {
    if (data?.log?.completed) setJustCompleted(true);
  }, [data?.log?.completed]);

  // Every save -- debounced autosave, immediate autosave, and an explicit
  // "Mark Workout Complete" tap alike -- funnels through this single
  // in-flight queue so at most one /log POST is ever outstanding at once.
  // Without it, two overlapping requests race purely on network timing:
  // submitWorkoutLog does a full delete-and-reinsert of the day's entries
  // per request, so whichever response the server *finishes processing*
  // last wins entirely, even if its request started earlier and carries an
  // older, now-stale snapshot. That silently erases anything saved by the
  // request that "lost" the race -- a just-captured camera set, a
  // just-uploaded form-check video -- with no error surfaced anywhere.
  // Queuing guarantees requests hit the server strictly one at a time, in
  // the order they were queued, so there's never a second in-flight
  // response that could land out of turn.
  const saveInFlightRef = useRef(false);
  type QueuedSave = {
    // Built when the save is SENT. A save that waits behind another used to be built when it was
    // asked for, before the one ahead of it had landed, so it carried everything that one was
    // already carrying: a filmed set went up twice, megabytes each time (Scott's console,
    // 2026-12-22: "sending 4467KB (traces 1648KB)" twice in a row -- the take's numbers, then the
    // same body again for the clip's address). Built at send time it omits what the first save
    // just confirmed.
    payload: ReturnType<typeof buildLogPayload> | (() => ReturnType<typeof buildLogPayload>);
    silent: boolean;
    replay?: boolean;
    // What asked for this save, for the debug console. Two identical saves three seconds apart
    // (2026-12-22) could not be told apart without it.
    why?: string;
  };
  const pendingSaveRef = useRef<QueuedSave | null>(null);
  // What the last save the server confirmed said, as text. A silent save that would say exactly
  // the same thing again is not sent: nothing changed since the server took it.
  const lastSyncedBodyRef = useRef<string | null>(null);

  function runQueuedSave(queued: QueuedSave) {
    // A payload recovered from the offline queue (replay) rather than built by this screen just
    // now keeps the revision it was built against: it is the athlete's own older work, and if
    // the stored day has moved on since, it genuinely must not be applied. Everything else
    // here is re-stamped -- see below.
    const args = { ...queued, payload: typeof queued.payload === "function" ? queued.payload() : queued.payload };
    // NOTHING CHANGED SINCE THE SERVER LAST TOOK THIS DAY. Leaving an exercise, going back to the
    // calendar and the clip's follow-up all ask for a save whether or not anything is different.
    // Only a silent save is skipped, and only when its whole body is the body already confirmed.
    if (isRepeatOfConfirmedSave({ silent: args.silent, replay: args.replay === true, lastConfirmedBody: lastSyncedBodyRef.current, body: bodyOfSave(args.payload) })) {
      logDebug("SAVE", "skipped: nothing changed since the last save the server confirmed");
      const waiting = pendingSaveRef.current;
      if (waiting) {
        pendingSaveRef.current = null;
        runQueuedSave(waiting);
      }
      return;
    }
    saveInFlightRef.current = true;
    logDebug("SAVE", `save asked by: ${args.why ?? "unnamed"}`);
    // A save queued behind an in-flight one was built before that one landed, so it still
    // claims the revision from before -- which the in-flight save has since advanced. Sending
    // it unchanged made the server refuse this screen's own next keystroke as stale, over and
    // over, which is what "updated somewhere else" was actually reporting. These two saves are
    // strictly ordered on one device with nothing in between, so the revision this one should
    // claim is whatever our last save produced.
    const stamped =
      args.replay || baseRevisionRef.current == null
        ? args
        : { ...args, payload: { ...args.payload, baseRevision: baseRevisionRef.current } };
    // THE QUEUE ADVANCES ON THE PROMISE, NEVER ON A mutate() CALLBACK (2026-11-23).
    //
    // TanStack only calls the callbacks handed to mutate() while the component still has a
    // listener, so once this screen unmounted the chain stopped: saveInFlightRef stayed true and
    // the next save sat in pendingSaveRef for good. The camera dialog outlives this screen on
    // purpose (its analysis finishes after the athlete has moved on) and hands a take up TWICE,
    // numbers first and the clip's url a moment later, so the second call is exactly the save
    // that waited. Round 25, RDL set 3: the clip uploaded (201), the set saved without it, and
    // the set read hasVideo false. mutateAsync's promise settles whether or not anything is
    // mounted; the hook-level onSuccess/onError still run as before. The catch is only so a
    // failure the hook already handled is not an unhandled rejection.
    void (async () => {
      try {
        await submitMutation.mutateAsync(stamped);
      } catch {
        // Handled by the hook's own onError; swallowed here only to settle the chain.
      } finally {
        saveInFlightRef.current = false;
        const next = pendingSaveRef.current;
        if (next) {
          pendingSaveRef.current = null;
          runQueuedSave(next);
        }
      }
    })();
  }

  // Operates on an already-built payload rather than itemsSnapshot/completed
  // directly, so a recovered offline-queued entry (see the pending-log
  // recovery effect below) can be replayed through this SAME serialized
  // queue -- not just this page's own edits. Only the most recently queued
  // payload ever needs to actually reach the server -- a save requested
  // while one's in flight replaces whatever was queued rather than piling
  // up a backlog of stale in-between snapshots to send later.
  function queueRawSave(args: QueuedSave) {
    if (saveInFlightRef.current) {
      pendingSaveRef.current = args;
      return;
    }
    runQueuedSave(args);
  }

  function queueSave(args: {
    completed: boolean;
    itemsSnapshot: ItemState[];
    silent: boolean;
    omitPersistedCapture?: boolean;
    why?: string;
  }) {
    // Belt to commitItems' braces. A hydrated day has one item per exercise, so a snapshot with
    // none while the page holds some is never a real edit; sending it deletes the day. Refuse and
    // say so on the debug console, which is the only instrument on a phone.
    if (hydratedRef.current && args.itemsSnapshot.length === 0 && itemsRef.current.length > 0) {
      logDebug("SAVE", "refused: empty snapshot after hydration would delete the day");
      return;
    }
    queueRawSave({
      // A thunk, so a save that has to wait is built when its turn comes. See QueuedSave.
      payload: () => buildLogPayload(args.itemsSnapshot, args.completed, args.omitPersistedCapture),
      silent: args.silent,
      why: args.why,
    });
  }

  // Both "Mark Workout Complete" taps (overview and the last logging page)
  // route through here so the optimistic flip and the actual save can never
  // drift apart. onError below rolls justCompleted back for a genuine
  // rejection; a network failure instead queues offline and still counts as
  // "complete" from the athlete's perspective, so it deliberately stays.
  function markWorkoutComplete(itemsSnapshot: ItemState[]) {
    setJustCompleted(true);
    queueSave({ completed: true, itemsSnapshot, silent: false, why: "mark workout complete" });
  }

  // Claims this day for as long as it's the one open here, and resolves any
  // offline-queued save for it through the SAME serialized queue above
  // (rather than the generic background flush in offline-queue.ts, which
  // has no idea this page's queue exists and would otherwise be able to
  // POST a stale queued snapshot concurrently with -- and possibly after --
  // a fresher save already in flight here). Runs once now, in case a prior
  // session left something queued for this exact day, and again on every
  // reconnect, in case a save failed and got queued earlier in THIS
  // session. See claimDayKeyForFlush/takePendingLog's own comments.
  useEffect(() => {
    claimDayKeyForFlush(dayKey);
    function resolveOwnPendingLog() {
      // Async since the queued body moved to a file (pending-log-files.ts).
      void takePendingLog(dayKey).then((entry) => {
        if (entry)
          queueRawSave({
            payload: entry.payload as ReturnType<typeof buildLogPayload>,
            silent: true,
            replay: true,
            why: "a save waiting in the offline queue",
          });
      });
    }
    resolveOwnPendingLog();
    /* THE SAME TRIGGERS THE GLOBAL FLUSH USES, because this screen locks that flush out.
     *
     * Claiming the day stops flushPendingLogs touching it (it logs "the open workout screen has
     * claimed this day" and moves on), so while this screen is open these listeners are the
     * ONLY thing that can rescue a queued save. They were just "online", and startOfflineLogSync
     * writes down at length why that one is not enough: a phone whose request died with a
     * TypeError never went offline, so no online event is coming, and a phone that reconnected
     * while backgrounded never crosses the boundary with a listener running. The global flush
     * was given networkStatusChange and resume for exactly that reason and this was not, so a
     * save that failed with the screen still open sat queued until the screen was closed.
     *
     * That is what happened on 2026-10-06: a 1510KB save failed with "TypeError: Load failed",
     * queued, and every flush after it logged SKIPPED while the set it carried never reached
     * the server. */
    window.addEventListener("online", resolveOwnPendingLog);
    const netHandle = Network.addListener("networkStatusChange", (status) => {
      if (status.connectionType !== "none") resolveOwnPendingLog();
    });
    const resumeHandle = CapacitorApp.addListener("resume", () => resolveOwnPendingLog());
    return () => {
      releaseDayKeyForFlush(dayKey);
      window.removeEventListener("online", resolveOwnPendingLog);
      void netHandle.then((h) => h.remove());
      void resumeHandle.then((h) => h.remove());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey]);

  // Debounced background save on any field edit -- weight, reps, RPE, notes,
  // camera-tracked metrics, all of it. Takes the just-computed items array
  // directly (not the `items` state) so it never races the setItems update
  // that triggered it. Preserves whatever the day's completed flag already
  // was rather than forcing it false, so a background save can't silently
  // un-complete an already-finished workout.
  function scheduleAutosave(nextItems: ItemState[]) {
    dirtySinceSyncRef.current = true;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      queueSave({
        completed: dayCompletedRef.current,
        itemsSnapshot: nextItems,
        silent: true,
        why: "an edit (after the pause)",
        // The keystroke path: typing a rep count cannot change capture data. autosaveNow below
        // omits too, since 2026-10-05 -- it carries the capture that is NEW (never persisted,
        // so never omitted) without re-uploading every earlier set's frames with it.
        omitPersistedCapture: true,
      });
    }, 1200);
  }

  // Bypasses the debounce entirely for data that's expensive to redo (a
  // completed camera-tracked set, a saved form-check video) -- a force-close
  // landing inside the debounce window would otherwise still lose it.
  function autosaveNow(nextItems: ItemState[], why = "save now") {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    queueSave({
      completed: dayCompletedRef.current,
      itemsSnapshot: nextItems,
      silent: true,
      why,
      // OMITS THE CAPTURES THE SERVER HAS ALREADY CONFIRMED, AND SENDS THIS ONE IN FULL.
      //
      // This used to send every set's traces on every call, and Scott's console, 2026-10-05,
      // is what that costs on a real session: 10472KB, then 11961KB, then 13340KB, then
      // 13383KB, each taking 7 to 11 seconds, because every finished camera set re-uploaded
      // the skeleton frames of every set before it. Two of those saves died with
      // "NetworkError: Can't reach Forge" and one with a 409, and the Back Squat and med ball
      // throw he filmed that night never reached the server. A 13MB upload from a phone is not
      // a network problem, it is a payload problem.
      //
      // The safety is in capturePersistedRef: a set only joins it inside `if (synced)` in
      // onSuccess, so "omitted" means the server told us it has the data. The set just
      // finished is NOT in it -- it has never been saved -- so its capture goes in full, which
      // is the entire reason this path bypasses the debounce. A failed save leaves the set
      // unmarked and the next attempt carries it again.
      //
      // The keystroke path has omitted for this reason since it was written (the 118KB saves
      // in the same log, beside the 13MB ones). This is the same argument: a finished set adds
      // ONE capture, and re-sending the other four is not what makes it durable.
      omitPersistedCapture: true,
    });
  }

  // Last-resort save for an actual force-close: sendBeacon fires-and-forgets
  // a request that survives the page tearing down, unlike a normal
  // fetch/XHR which can get cancelled mid-flight the instant the tab/app
  // closes. Registered once (not re-attached per keystroke) and always
  // reads itemsRef.current for the freshest snapshot at the moment it fires.
  useEffect(() => {
    // THE DURABLE COPY. A request sent while the app is leaving the screen is a hope, not a save:
    // iOS suspends a backgrounded app within seconds and kills it whenever it wants the memory,
    // and an in-flight request dies with it. The queue (offline-queue.ts, a file on the phone)
    // survives that and is replayed on resume or the next launch.
    function rescueToQueue() {
      // Never save a day this screen never loaded -- see hydratedRef.
      if (!hydratedRef.current) return;
      // Nothing changed since a save landed: there is nothing to rescue, and queueing a day the
      // server already has only costs storage and a stale replay. A save still in flight or
      // pending counts as dirty, because scheduleAutosave marked it and nothing has cleared it.
      if (!dirtySinceSyncRef.current) return;
      const payload = buildLogPayload(itemsRef.current, dayCompletedRef.current);
      const rejectedStatus = lastPermanentRejectionRef.current;
      if (rejectedStatus == null) {
        queueLog(dayKey, `${apiBase}/log`, payload);
        return;
      }
      // The server already refused this day for a reason that will not change on retry.
      // Queueing it again only routes it to the queue's own drop-on-4xx path, losing the
      // athlete's numbers instead of keeping them. A 413 is the one case worth another go:
      // the frame-by-frame replay data is the overwhelming majority of a tracked day's
      // bytes, so the same numbers without it are very likely to fit. Anything else is
      // left alone -- the athlete already saw the error and can re-enter the day.
      const trimmed = rejectedStatus === 413 ? dropHeavyFields(payload) : null;
      if (trimmed) queueLog(dayKey, `${apiBase}/log`, trimmed);
    }

    // Leaving the screen.
    function flush() {
      // Never save a day this screen never loaded -- see hydratedRef.
      if (!hydratedRef.current) return;
      // IN THE APP, LEAVING WRITES THE DAY TO THE PHONE AND SENDS NOTHING (2026-11-16).
      // The native app signs in with a bearer token and a beacon cannot carry a header, so every
      // beacon from the phone was refused 401 (the Render log shows one on every background) --
      // while sendBeacon returned TRUE, because "queued for sending" is all it reports, so nothing
      // else ran and leaving the app saved nothing at all. If iOS then killed the suspended app,
      // the unsaved edits were gone. The queue is a file on the phone; this screen replays it on
      // resume and the global flush on the next launch. It does not ALSO send now: a direct save
      // landing would make the queued copy stale, and a stale copy replayed later is refused
      // with a 409 and a toast telling the athlete the day changed somewhere else -- true and
      // alarming about their own save.
      if (getNativeToken()) {
        rescueToQueue();
        return;
      }
      const payload = buildLogPayload(itemsRef.current, dayCompletedRef.current);
      const body = JSON.stringify(payload);
      // In a browser the cookie authenticates the beacon. sendBeacon fires-and-forgets a request
      // that survives the page tearing down, unlike a normal fetch which can get cancelled the
      // instant the tab closes.
      if (typeof navigator.sendBeacon === "function") {
        const blob = new Blob([body], { type: "application/json" });
        if (navigator.sendBeacon(resolveApiUrl(`${apiBase}/log`), blob)) return;
        // Declined -- most likely the browser's own per-beacon size quota (commonly ~64KB). Fall
        // through to the fetch below rather than losing the save silently.
      }
      fetch(resolveApiUrl(`${apiBase}/log`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        credentials: "include",
        keepalive: true,
      }).catch(() => {});
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") flush();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", flush);
    // Capacitor's own background event as well: on iOS it fires reliably when the athlete leaves
    // the app, which is the moment the queued copy matters.
    const pauseHandle = CapacitorApp.addListener("pause", () => flush());
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", flush);
      void pauseHandle.then((h) => h.remove()).catch(() => {});
      // The tab/app-close cases above don't cover an *in-app* navigation away from this page --
      // most importantly ProtectedRoute swapping this component out for a login redirect when an
      // auth check fails. That's a normal React unmount, not a page teardown, so a write to the
      // same durable queue startOfflineLogSync drains is enough.
      rescueToQueue();
    };
    // apiBase/dayKey are static for the life of this page; only needs to run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateItem(key: string, patch: Partial<ItemState>) {
    // Same "keep the updater pure" reasoning as updateSet below.
    const nextItems = commitItems((prev) => {
      return prev.map((it) => (it.key === key ? { ...it, ...patch } : it));
    });
    scheduleAutosave(nextItems);
  }

  // `immediate` bypasses the debounce for data that's expensive to redo (a
  // completed camera-tracked capture, a saved form-check video) -- see
  // autosaveNow's comment for why those can't wait out the debounce window.
  // The moment a set's own completeness flips to true (the green
  // checkmark) forces the same immediate save -- a debounced save still
  // pending when the athlete navigates away can be lost (a client-side
  // route change doesn't fire the pagehide/visibilitychange flush), so a
  // finished set can never be left sitting in the debounce window.
  function updateSet(key: string, setNumber: number, patch: Partial<SetRow>, options?: { immediate?: boolean }) {
    // The updater passed to setItems below has to stay pure -- no calls out
    // to another component's state (restTimerRef.current.autoStart ends up
    // calling RestTimerControl's own setRemaining) or side effects like the
    // autosave calls belong inside it. React warns about exactly this
    // ("Cannot update a component while rendering a different component")
    // since an updater can run more than once for a single logical update,
    // which would double-fire a network save or restart the rest timer.
    // restOnComplete/becameComplete/nextItems are just plain closure
    // variables, not observable to React -- computed inside the updater,
    // acted on only after setItems returns.
    // A NEW TAKE IS NOT THE TAKE THE SERVER ALREADY HAS (round forty-two, 2026-12-17). RDL set 5:
    // a first take read 0 frames, was saved as an empty capture and marked held by the server;
    // the real take landed 39s later, and every save after it omitted set 5's capture as already
    // held, so its numbers and diagnostics reached the server and its bar path and skeleton never
    // did. Whatever arrives in a capture field replaces what the server held, so the mark goes and
    // the next save carries it. A side effect, so outside the updater below.
    if ("barPathTrace" in patch || "skeletonFrames" in patch || "armPathTrace" in patch || "trackingDiagnostics" in patch) {
      // A new take is a new version of this set's capture: every mark made for an earlier take
      // stops applying, including one a save still in flight is about to make.
      noteNewTake(captureVersionRef.current, key, setNumber);
    }
    let restOnComplete: number | null = null;
    let becameComplete = false;
    const nextItems = commitItems((prev) => {
      restOnComplete = null;
      becameComplete = false;
      const next = prev.map((it) => {
        if (it.key !== key) return it;
        return {
          ...it,
          sets: it.sets.map((s) => {
            if (s.setNumber !== setNumber) return s;
            const wasComplete = isSetComplete(it, s);
            const updated = { ...s, ...patch };
            // A new take (or a deliberate clear) replaces whatever the server held.
            if ("skeletonFrames" in patch) updated.skeletonHeldOnServer = false;
            if (!wasComplete && isSetComplete(it, updated)) {
              becameComplete = true;
              if (shouldRestAfterSet(prev, it)) restOnComplete = it.restSeconds;
            }
            return updated;
          }),
        };
      });
      return next;
    });
    if (restOnComplete !== null) restTimerRef.current?.autoStart(restOnComplete);
    if (options?.immediate || becameComplete) autosaveNow(nextItems, options?.immediate ? "a take or its clip landed" : "a set was completed");
    else scheduleAutosave(nextItems);
  }

  // Picks up a video that finished a deferred (queued-for-Wi-Fi) upload and
  // got reattached server-side -- see video-offline-store.ts's own comment
  // on VIDEO_REATTACHED_EVENT for why this matters even though the DB row
  // is already correct by the time this fires: if this exact day is still
  // open (the athlete queued one set's video, then kept training while
  // Wi-Fi came back), this page's own in-memory `items` has no idea the
  // attach happened, and its next autosave would silently overwrite the
  // set back to no video. Only patches local state for the matching
  // exercise/set on this exact day; every other day/session ignores it.
  useEffect(() => {
    function handleReattached(e: Event) {
      const detail = (e as CustomEvent<VideoReattachedDetail>).detail;
      if (
        String(detail.assignmentId) !== assignmentId ||
        String(detail.programDayId) !== programDayId ||
        detail.date !== date
      ) {
        return;
      }
      const match = itemsRef.current.find(
        (it) => it.kind === "exercise" && it.refId === detail.programExerciseId,
      );
      if (match) {
        updateSet(match.key, detail.setNumber, {
          formCheckVideoUrl: detail.videoUrl,
          removeFormCheckVideo: false,
        });
        // The form check (AI write-up or the coach's copy) only ever fired from the capture
        // handler, which had no url for a queued clip -- cellular, or a server hiccup -- so a
        // set filmed off Wi-Fi got its video later and its diagnosis never. The mutations live
        // in the exercise card, so hand it the url the same way this handler was handed it.
        window.dispatchEvent(
          new CustomEvent<FormCheckAfterReattachDetail>(FORM_CHECK_AFTER_REATTACH_EVENT, {
            detail: { itemKey: match.key, setNumber: detail.setNumber, videoUrl: detail.videoUrl },
          }),
        );
      }
    }
    window.addEventListener(VIDEO_REATTACHED_EVENT, handleReattached);
    return () => window.removeEventListener(VIDEO_REATTACHED_EVENT, handleReattached);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId, programDayId, date]);

  function addSet(key: string) {
    // Same "keep the updater pure" reasoning as updateSet above.
    const nextItems = commitItems((prev) => {
      const next = prev.map((it) => {
        if (it.key !== key) return it;
        const firstNumber = it.sets.length > 0 ? it.sets[it.sets.length - 1].setNumber + 1 : 1;
        // A unilateral set is a pair of rows (left, right), so adding a set adds both.
        return {
          ...it,
          sets: [
            ...it.sets,
            ...Array.from({ length: rowsPerSet(it.laterality) }, (_, k) => firstNumber + k).map((nextNumber) => ({
              setNumber: nextNumber,
              side: sideForNewSet(nextNumber, it.laterality),
              rpe: "",
              reps: it.prescribedReps,
              weight: "",
              bandColor: "",
              boxHeight: "",
              boxHeightUnit: it.sets[it.sets.length - 1]?.boxHeightUnit ?? "in",
              peakVelocityMps: null,
              meanVelocityMps: null,
              concentricSeconds: null,
              eccentricSeconds: null,
              barPathDeviationCm: null,
              barPathTrace: null,
              formFaults: null,
              repBreakdown: null,
              armPathTrace: null,
              peakPowerWatts: null,
              meanPowerWatts: null,
              eccentricMeanVelocityMps: null,
              romCm: null,
              meanEai: null,
              velocityLossPercent: null,
              formCheckVideoUrl: null,
              formCheckFlag: null,
              videoFavorited: false,
              isPr: false,
              jumpHeightCm: null,
              jumpDistanceCm: null,
              groundContactSeconds: null,
              reactiveStrengthIndex: null,
              jumpBreakdown: null,
              swingSeparationDeg: null,
              swingTempoRatio: null,
              swingBackswingMs: null,
              swingDownswingMs: null,
              swingHeadSwayCm: null,
              swingTrustScore: null,
              medBallPeakSpeedMps: null,
              medBallReleaseHeightCm: null,
              medBallTrustScore: null,
              medBallRepBreakdown: [],
              kbSwingPeakSpeedMps: null,
              kbSwingPeakHeightCm: null,
              kbSwingTrustScore: null,
              horizontalLoadElapsedSeconds: null,
              horizontalLoadDistanceYards: null,
              horizontalLoadAvgSpeedYardsPerSec: null,
              legDriveAsymmetry: null,
              armDriveAsymmetry: null,
              trustScores: null,
              captureDeviceInfo: null,
              trackingDiagnostics: null,
              skeletonFrames: null,
            })),
          ],
        };
      });
      return next;
    });
    scheduleAutosave(nextItems);
  }

  function removeSet(key: string) {
    const nextItems = commitItems((prev) => {
      return prev.map((it) =>
        it.key === key && it.sets.length > rowsPerSet(it.laterality)
          ? { ...it, sets: it.sets.slice(0, -rowsPerSet(it.laterality)) }
          : it,
      );
    });
    scheduleAutosave(nextItems);
  }

  // ABOVE THE EARLY RETURN, AND IT HAS TO STAY THERE.
  //
  // This sat below it. React counts hooks per render, so the loading render ran N and the render
  // right after the day arrived ran N+1, and React refuses that -- the whole page fell into the
  // error boundary with "Something went wrong". It only happened when the loading branch actually
  // rendered first, which is why it looked random: a day already in the query cache renders
  // straight to content and never trips it, while a cold day, or one fetched against a server
  // still waking up from a deploy, does every time. Scott hit it eight times in a row and then it
  // "fixed itself" -- that was the day landing in cache, not the bug going away.
  //
  // Nothing below the early return may call a hook. There is a test that checks this
  // (hooks-after-early-return.test.ts) because the rule is invisible at the call site: the code
  // reads perfectly fine right up until the page is opened cold.
  //
  // Writes the account preference rather than a local display flag, because the same preference
  // is what every other surface reads (see athlete/progress.tsx). A per-page toggle would leave
  // those disagreeing with this one.
  const preferencesPath =
    user?.role === "coach"
      ? "/api/coach/my/preferences"
      : user?.role === "admin"
        ? "/api/admin/my/preferences"
        : "/api/athlete/preferences";
  const setPreferredUnit = useMutation({
    mutationFn: async (next: WeightUnit) => {
      const res = await apiRequest("PATCH", preferencesPath, {
        preferredWeightUnit: next,
      });
      return (await res.json()) as { preferredWeightUnit: WeightUnit };
    },
    onSuccess: (updated) => {
      qc.setQueryData(["/api/auth/me"], (prev: any) =>
        prev ? { ...prev, preferredWeightUnit: updated.preferredWeightUnit } : prev,
      );
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't change the unit")),
  });

  // THE WORST PLACE IN THE APP TO SPIN FOREVER. `!data` covered the failed read as
  // well as the pending one, so an athlete whose request finally gave up -- three
  // retries, no cached copy -- stood in a gym watching a skeleton pulse, with no error,
  // no retry and no way to log the session they were in the middle of.
  //
  // This page tries harder than any other before it gets here (three attempts, then the
  // offline cache, plus a listener that refetches the moment the browser reports
  // connectivity back), which is exactly why the remaining failure needed saying out
  // loud: by this point something is genuinely wrong, and waiting will not fix it.
  if (isError) {
    return (
      <AppShell title={t("Workout")}>
        <ReadFailed what={t("this workout")} error={error} onRetry={() => void refetch()} />
      </AppShell>
    );
  }

  // `!hydrated` as well: between a cached answer and the refetch that hydration waits for,
  // `data` is present and `items` is empty, and drawing a day with no sets for that beat is
  // exactly the picture a stale save is built from.
  if (isLoading || !data || !hydrated) {
    return (
      <AppShell title={t("Loading Workout…")}>
        <div className="h-40 animate-pulse rounded-lg bg-surface" />
      </AppShell>
    );
  }

  const pages = buildPages(items);
  // Display-only default for the page-wide total below (and the share
  // card) -- individual exercises each carry their own unit now (see
  // ItemState.weightUnit), this is just what the combined total is shown
  // in, not a setting that changes what any exercise actually saves.
  //
  // Pounds unless the account has actually asked for kilograms, and the
  // toggle beside the total is how it asks. The total was rendering in
  // whatever unit the account happened to hold with nothing anywhere in
  // the app to change it, so an account that ended up on kilograms was
  // stuck reading its own training volume in a unit it never picked.
  const unit = user?.preferredWeightUnit ?? "lbs";
  const stats = computeStats(items, unit);
  const exerciseCount = pages.reduce((sum, p) => sum + p.items.length, 0);

  async function handleShareWorkout() {
    if (!data) return;
    setSharingWorkout(true);
    try {
      const blob = await renderWorkoutShareCard({
        brand: shareCardBrandFromCache(),
        athleteName: user?.name ?? "Athlete",
        workoutTitle: data.day.title,
        totalReps: stats.totalReps,
        totalVolume: stats.totalVolume,
        volumeUnit: unit,
        exerciseCount,
        dateLabel: t.date(parseISO(date), { month: "short", day: "numeric", year: "numeric" }),
      });
      await shareOrDownloadBlob(blob, `${data.day.title}-workout.png`, "Workout Complete");
    } catch {
      toast.error(t("Couldn't generate that share card"));
    } finally {
      setSharingWorkout(false);
    }
  }
  // "comment" (coach-assigned programs) posts the video for the coach to
  // review, unchanged from before. "ai" applies to any AI-authored program
  // (admin's own, or now a Free Agent athlete's own self-built one -- see
  // the schema comment on programs.aiAuthored) and sends it straight to the
  // AI for direct feedback instead, since there's no coach in that loop for
  // this specific day. hasCoachForThisProgram keys off isSelfAssigned
  // (this assignment's coachId is the athlete's own id), not aiAuthored --
  // a Free Agent's manually-built (non-chat) self-assigned program should
  // also get "off", not a comment thread with no coach on the other end.
  // isSelfAssigned is false whenever this specific day was assigned by a
  // real coach, even if the athlete separately has other self-built
  // programs -- the two aren't mutually exclusive on the same account.
  const hasCoachForThisProgram = showComments && !data.isSelfAssigned;
  // Whether the person looking at this page may use an AI control here. On
  // the athlete's own page that means Free Agent, account-level, matching
  // what requireFreeAgent actually checks on the server. Every other caller
  // of this page (an admin's own training) is not an athlete account at all
  // and its AI routes were never gated, so it keeps what it had.
  const athleteAiAllowed = apiBase === "/api/athlete" ? isFreeAgent === true : true;
  // ANY PROGRAM, NOT ONLY AN AI-BUILT ONE (2026-11-17). With no coach on this day, a Free Agent's
  // form-check video goes to the AI whatever built the program; the server checks the Video plan
  // and keeps the answer in the program's chat only when the athlete owns the program.
  // A coach's own training has no AI form-check route (programsApiBase "/api/coach"), so their
  // clip stays on the set rather than going to a route that would refuse it.
  const aiFormCheckRouteExists = programsApiBase !== "/api/coach";
  const videoCheckMode: "comment" | "ai" | "off" = hasCoachForThisProgram
    ? "comment"
    : athleteAiAllowed && aiFormCheckRouteExists
      ? "ai"
      : "off";
  // Exercise substitution is its own always-free feature (see
  // /swap-exercise in routes.ts, deliberately never behind the AI paywall)
  // -- it doesn't need the program to be AI-authored the way videoCheckMode
  // does, just that there's no coach in the loop for this specific day, so
  // it's the athlete's own call to make.
  // Account-level, not per-program. hasCoachForThisProgram above answers
  // "is a coach in the loop for THIS day", which is the right question for
  // whether a form video becomes a comment thread. It is the wrong question
  // for an AI control: the server asks whether this athlete has any coach
  // at all, so a coached athlete opening their own self-assigned program
  // used to be offered the swap button and the AI video check, and get a
  // 403 from both. isFreeAgent is undefined until the answer arrives, and
  // undefined must read as "no" here so nothing flickers into view.
  const canSubstituteExercise = athleteAiAllowed && !hasCoachForThisProgram;

  // Closing the exercise that's currently open -- tapping its own name/
  // chevron again, or opening a different one -- mirrors the old "Done --
  // Back to Workout" step: autosave, and warn about anything left
  // unfinished in just that one exercise (never blocks -- an athlete who
  // genuinely couldn't finish a set should still be able to move on, but
  // this names exactly what got skipped instead of a silent unfilled
  // circle).
  function collapseExercise(item: ItemState, page: Page) {
    autosaveNow(items, "left an exercise");
    const missing = incompleteExerciseNames([{ kind: page.kind, items: [item], labels: page.labels }]);
    if (missing.length > 0) {
      toast.warning(t("Saved, but not fully logged: {names}.", { names: missing.map((n) => t.exercise(n)).join(", ") }));
    }
  }

  function toggleExercise(item: ItemState, page: Page) {
    if (expandedKey === item.key) {
      collapseExercise(item, page);
      setExpandedKey(null);
    } else {
      setExpandedKey(item.key);
    }
  }

  // The rail's own tap target -- independent from toggleExercise (name/
  // chevron), so tapping a set segment jumps to that set instead of
  // opening/closing the exercise. Opens it too if it wasn't already, since
  // otherwise there's nothing to see the change on -- matches how the mini
  // rail behaves whether the exercise is collapsed or already open.
  function jumpToSet(item: ItemState, setIndex: number) {
    setVisibleSetByKey((prev) => ({ ...prev, [item.key]: setIndex }));
    if (expandedKey !== item.key) setExpandedKey(item.key);
  }

  // Swipe left/right on the open exercise's body pages between sets, same
  // destination as tapping a rail segment. swipeStartRef (declared up with
  // the component's other hooks) is a single ref, which is enough since
  // only one exercise is ever expanded (and therefore swipeable) at a
  // time.
  //
  // React's own onTouchMove JSX prop is attached as a PASSIVE listener (a
  // perf default since React 17) -- calling preventDefault() from inside
  // one is silently a no-op, so the browser's native vertical scroll was
  // always free to kick in the instant a finger moved at all, regardless
  // of how horizontal the drag actually was. That's the "it also either
  // scrolls down or scrolls up" bug: the OLD version only judged
  // horizontal-vs-vertical once, retroactively, on touchend -- by which
  // point the page had usually already scrolled from the browser's own
  // gesture handling. Fixed by hand-attaching a real, { passive: false }
  // touchmove listener (the only way preventDefault() actually takes
  // effect) in handleSwipeStart, removed again in handleSwipeEnd/
  // handleSwipeCancel. handleSwipeMove locks the gesture's axis the first
  // time real movement clears a small dead zone -- horizontal calls
  // preventDefault() for the rest of the drag (blocking the page's own
  // scroll so the swipe reads as a clean slide, not a fight), vertical
  // does nothing and abandons swipe candidacy so an ordinary scroll is
  // never interfered with either.
  const SWIPE_AXIS_DEAD_ZONE_PX = 10;
  const SWIPE_TRIGGER_PX = 40;

  function handleSwipeMove(e: globalThis.TouchEvent) {
    const state = swipeStartRef.current;
    if (!state || state.axis === "vertical") return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - state.x;
    const dy = t.clientY - state.y;
    if (state.axis === null) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_AXIS_DEAD_ZONE_PX) return;
      state.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? "horizontal" : "vertical";
      if (state.axis === "vertical") return;
    }
    e.preventDefault();
    state.lastDx = dx;
  }

  function handleSwipeStart(e: TouchEvent<HTMLDivElement>) {
    const t = e.touches[0];
    const target = e.currentTarget;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, axis: null, lastDx: 0, target };
    target.addEventListener("touchmove", handleSwipeMove, { passive: false });
  }

  // Shared cleanup for both a completed gesture (handleSwipeEnd) and an
  // interrupted one (handleSwipeCancel, e.g. a system dialog popping up
  // mid-drag) -- removes the hand-attached listener above and hands back
  // whatever state the gesture ended with.
  function endSwipeGesture() {
    const state = swipeStartRef.current;
    swipeStartRef.current = null;
    state?.target.removeEventListener("touchmove", handleSwipeMove);
    return state;
  }

  function handleSwipeEnd(item: ItemState, e: TouchEvent<HTMLDivElement>) {
    const state = endSwipeGesture();
    if (!state || state.axis !== "horizontal" || item.sets.length <= rowsPerSet(item.laterality)) return;
    // changedTouches can come back empty in rare cases (e.g. the OS
    // cancels the touch sequence) -- lastDx (kept current by every
    // preventDefault()-ed touchmove above) is the same measurement one
    // frame stale, a fine fallback for a gesture that's already over.
    const t = e.changedTouches[0];
    const dx = t ? t.clientX - state.x : state.lastDx;
    if (Math.abs(dx) < SWIPE_TRIGGER_PX) return;
    const per = rowsPerSet(item.laterality);
    const current = setStartIndex(visibleSetByKey[item.key] ?? 0, item.laterality);
    const next = current + (dx < 0 ? per : -per);
    if (next < 0 || next >= item.sets.length) return;
    // The tactile "slider" snap the swipe was missing -- same cue
    // jumpToSet's own rail-tap destination already earns a haptic
    // elsewhere in this app for a successful, deliberate navigation.
    hapticLight();
    jumpToSet(item, next);
  }

  function handleSwipeCancel() {
    endSwipeGesture();
  }

  return (
    <>
      <AppShell
        title={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                autosaveNow(items, "back to the calendar");
                navigate(routeBase);
              }}
              aria-label={t("Back to calendar")}
              className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-6 w-6 md:h-7 md:w-7" />
            </button>
            <span>
              {t.language === "en"
                ? t.date(parseISO(date), { weekday: "long", month: "short", day: "numeric" })
                : t.date(parseISO(date), { weekday: "long", month: "short", day: "numeric" })}
            </span>
          </div>
        }
      actions={
        // The lbs/kg toggle used to live here as one page-wide switch --
        // moved into each exercise card instead (see ExerciseLogContent's
        // own unit toggle), since a superset can pair a lbs lift with a kg
        // lift in the same session.
        items.some((i) => i.trackingLevel === "jump") ? <DistanceUnitToggle /> : undefined
      }
    >
      {(offline || pendingSync) && (
        <div
          className={cn(
            "mb-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium",
            offline
              ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
              : "border-primary/40 bg-primary/10 text-primary",
          )}
        >
          {offline ? (
            <>
              <WifiOff className="h-4 w-4 shrink-0" />
              {t("You're offline — showing your last saved workout.")}
            </>
          ) : (
            <>
              <CloudUpload className="h-4 w-4 shrink-0" />
              {t("Saved on this device — will sync once you're back online.")}
            </>
          )}
        </div>
      )}

      {/* Only for an actual training day -- a rest day has nothing to check
          in about. Inline and always editable (not a blocking gate), so an
          athlete who under- or over-estimated their soreness or stress can
          come back and fix it before or during the session. */}
      {user?.role === "athlete" && !data.day.isRestDay && (
        <div className="mb-4 space-y-2">
          {/* The page's own date, not "now" -- see WellnessGate's docblock.
              `editable` compares against the BROWSER's local date rather
              than asking the server, because the server computes its today
              in UTC: an athlete training on a US evening is already on the
              server's tomorrow, and gating on that would hide the check-in
              from the very session it belongs to. The server still bounds
              what it accepts to within a day either side of its own date,
              which is exactly the spread real time zones produce. */}
          <WellnessGate date={date} editable={date === format(new Date(), "yyyy-MM-dd")} />
          <CaraTimer />
        </div>
      )}

      <div className="mb-5 flex items-center gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{data.programName}</p>
          <h2 className="font-display text-2xl font-bold uppercase">{data.day.title}</h2>
        </div>
        {data.log?.completed && (
          <Badge variant="success" className="ml-auto">
            <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
            {t("Completed")}
          </Badge>
        )}
      </div>

      {data.day.isRestDay ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <MoonStar className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">
              {t("Recovery day. Take it easy, hydrate, and stretch.")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {stats.totalSets > 0 && (
            <div className="rounded-lg border border-border bg-surface p-4">
              <div className="mb-3 flex items-baseline gap-8">
                <div>
                  <p className="font-display text-3xl font-extrabold leading-none tabular-nums">
                    {stats.totalReps}
                  </p>
                  <p className="label-xs mt-1">
                    {t("Reps")}
                  </p>
                </div>
                <div>
                  <p className="font-display text-3xl font-extrabold leading-none tabular-nums">
                    {stats.totalVolume.toLocaleString()}
                  </p>
                  <div className="mt-1 flex items-center gap-0.5 rounded-md bg-secondary p-0.5">
                    {(["lbs", "kg"] as const).map((u) => (
                      <button
                        key={u}
                        type="button"
                        disabled={setPreferredUnit.isPending}
                        onClick={() => setPreferredUnit.mutate(u)}
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase transition-colors",
                          unit === u
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
                {data.log?.completed && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={sharingWorkout}
                    onClick={handleShareWorkout}
                  >
                    <Share2 className="h-4 w-4" />
                    {t("Share")}
                  </Button>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full bg-success transition-all"
                  style={{
                    width: `${stats.totalSets ? (stats.completeSets / stats.totalSets) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="space-y-3">
            {pages.length > 0 && <ExerciseSheetTutorial />}
            {showReadinessBanner && <ReadinessBanner date={date} />}
            {/* Same rule as canSubstituteExercise below: the AI rewriting a
                day is a Free Agent feature, so an athlete on a roster never
                sees the offer (the route refuses it too). */}
            {apiBase === "/api/athlete" && canSubstituteExercise && (
              <ModifiedWorkoutBanner
                apiBase={apiBase}
                assignmentId={assignmentId}
                programDayId={programDayId}
                date={date}
                todayPainParts={data.todayPainParts}
                hasModifiableRisk={data.hasModifiableRisk}
                isModified={data.isModified}
              />
            )}
            {/* THE WARM-UP COMES FIRST (2026-11-22), with one tick for the block. It saves with the
                day like any other edit and never holds back the main work below it. */}
            <WorkoutLayerLabels layers={data.layers} />
            {data.day.warmup && warmupHasItems(data.day.warmup) && (
              <WorkoutWarmupBlock
                warmup={data.day.warmup}
                done={warmupDone}
                onToggleDone={(next) => {
                  warmupDoneRef.current = next;
                  setWarmupDone(next);
                  scheduleAutosave(itemsRef.current);
                }}
              />
            )}
            {pages.length === 0 ? (
              // A warm-up-only day (the fifty Forge warm-up programs) is not an empty day: the
              // block above is the whole session, so the sentence only shows when there is
              // truly nothing (2026-12-10).
              warmupHasItems(data.day.warmup) ? null : (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {t("Nothing prescribed for this day yet.")}
                </p>
              )
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    {t("Everything for today, A to Z — tap an exercise to expand it and log your sets.")}
                  </p>
                  <RestTimerControl ref={restTimerRef} defaultSeconds={pages[0]?.items[0]?.restSeconds} />
                </div>

                {/* Peek + Rail: every exercise is always visible and always
                    shows its own set-completion rail (even collapsed), so
                    the whole workout's status reads at a glance without
                    opening anything. At most one exercise expanded at a
                    time -- tapping its name/chevron again (or opening a
                    different one) collapses it; the mini rail is read-only
                    progress, not a separate control. Each superset (and
                    each standalone exercise) gets its own color via
                    borderTintForLabel/colorForLabel, the same letter -> hue
                    mapping the badge already used, so the list reads as
                    distinct chained groups instead of one long
                    undifferentiated wall. exerciseTheme.backdropColor (a
                    Personal Page override, see ExerciseLogContent's own
                    comment) tints the expanded body specifically -- the
                    surface an athlete actually stares at while logging,
                    the closest real equivalent to the old sticky bar's
                    backdrop this replaces. navArrowColor recolors the
                    expand/collapse chevron itself now, a more literal
                    match than the old Back/Next paging arrows it used to
                    drive. */}
                <div className="space-y-2.5">
                  {pages.map((page, pageIdx) => {
                    const isSuperset = page.kind === "exercise" && page.items.length > 1;
                    const tint =
                      page.kind === "corrective"
                        ? "border-cyan-900/40 bg-cyan-950/10"
                        : borderTintForLabel(page.labels[page.items[0].key]);
                    return (
                      <div key={pageIdx} className={cn("space-y-3 rounded-md border-l-4 border p-3", tint)}>
                        {page.kind === "corrective" && (
                          <p className="label-xs flex items-center gap-1.5 text-cyan-400">
                            <Stethoscope className="h-3.5 w-3.5 shrink-0" />
                            {t("Correctives")}
                          </p>
                        )}
                        {isSuperset && <p className="label-xs text-muted-foreground">{t("Superset")}</p>}
                        {page.items.map((item) => {
                          const expanded = expandedKey === item.key;
                          const label = page.labels[item.key];
                          const visibleSetIndex = visibleSetByKey[item.key] ?? 0;
                          return (
                            <div
                              key={item.key}
                              ref={(el) => {
                                if (el) itemRefs.current.set(item.key, el);
                                else itemRefs.current.delete(item.key);
                              }}
                              style={{ scrollMarginTop: "var(--app-shell-sticky-height)" }}
                            >
                              <div className="flex w-full items-start gap-3 text-left">
                                <span
                                  className={cn(
                                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold",
                                    page.kind === "corrective" ? "bg-cyan-500 text-white" : colorForLabel(label),
                                  )}
                                >
                                  {label}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <button
                                    type="button"
                                    onClick={() => toggleExercise(item, page)}
                                    className="flex w-full items-center gap-1.5 text-left text-sm font-semibold"
                                  >
                                    <span className="truncate">{t.exercise(item.exerciseName)}</span>
                                    {item.trackingLevel === "none" && (
                                      <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                                        {t("No video needed")}
                                      </span>
                                    )}
                                  </button>
                                  <p className="text-xs font-semibold text-muted-foreground">
                                    {item.prescribedSets} × {item.prescribedReps}{t(eachSideSuffix(item.laterality, item.prescribedReps))}
                                    {item.prescribedWeight ? ` @ ${item.prescribedWeight}` : ""}
                                  </p>
                                  {/* The set pager -- its own tap target (jumpToSet),
                                      independent from the name/chevron toggle above.
                                      White = not done yet, gold = done; the segment
                                      for the set currently showing gets a ring so
                                      it's still clear which one that is even when
                                      it's white. Labeled ("Set 1", not a bare bar)
                                      and sized like a real tap target now, not a
                                      thin progress sliver. */}
                                  {item.sets.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {/* One pill per prescribed SET, even on a unilateral lift whose
                                          set is two rows (left, right): the two sides are filmed from
                                          inside the set, not paged between (setPills). */}
                                      {setPills(item.sets.length, item.laterality).map((pill, pillIndex) => {
                                        const showing = pill.rowIndexes.includes(visibleSetIndex);
                                        const done = pill.rowIndexes.every((i) => isSetComplete(item, item.sets[i]));
                                        return (
                                          <button
                                            key={pill.label}
                                            type="button"
                                            aria-label={t("Show {label}", { label: t("Set {number}", { number: pillIndex + 1 }) })}
                                            aria-pressed={showing}
                                            onClick={() => jumpToSet(item, pill.rowIndexes[0])}
                                            className={cn(
                                              "rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors",
                                              done ? "bg-amber-400 text-black" : "bg-white text-black",
                                              showing && "ring-2 ring-orange-400 ring-offset-1 ring-offset-background",
                                            )}
                                          >
                                            {t("Set {number}", { number: pillIndex + 1 })}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  aria-label={expanded ? t("Collapse exercise") : t("Expand exercise")}
                                  onClick={() => toggleExercise(item, page)}
                                  className="shrink-0"
                                >
                                  <ChevronDown
                                    className={cn(
                                      "mt-1 h-4 w-4 text-foreground transition-transform",
                                      expanded && "rotate-180 text-primary",
                                    )}
                                    style={expanded && exerciseTheme?.navArrowColor ? { color: exerciseTheme.navArrowColor } : undefined}
                                  />
                                </button>
                              </div>
                              {expanded && (
                                <div
                                  className="mt-3 border-t border-border pt-3"
                                  style={exerciseTheme?.backdropColor ? { backgroundColor: exerciseTheme.backdropColor } : undefined}
                                  onTouchStart={handleSwipeStart}
                                  onTouchEnd={(e) => handleSwipeEnd(item, e)}
                                  onTouchCancel={handleSwipeCancel}
                                >
                                  <ExerciseLogContent
                                    item={item}
                                    linked={isSuperset}
                                    unit={item.weightUnit}
                                    onUnitChange={(u) => setItemWeightUnit(item.key, u)}
                                    assignmentId={Number(assignmentId)}
                                    programDayId={Number(programDayId)}
                                    date={date}
                                    apiBase={apiBase}
                                    programsApiBase={programsApiBase}
                                    videoCheckMode={videoCheckMode}
                                    canSubstituteExercise={canSubstituteExercise}
                                    programId={data.programId}
                                    exerciseTheme={exerciseTheme}
                                    visibleSetIndex={visibleSetIndex}
                                    onUpdateItem={(patch) => updateItem(item.key, patch)}
                                    onUpdateSet={(setNumber, patch, options) =>
                                      updateSet(item.key, setNumber, patch, options)
                                    }
                                    onAddSet={() => addSet(item.key)}
                                    onRemoveSet={() => removeSet(item.key)}
                                    setRowIdFor={setRowIdFor}
                                    refreshSetVideoUrl={refreshSetVideoUrl}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => setExpandedKey(pages[0].items[0].key)}
                  >
                    {t("Start with {first}", { first: pages[0].kind === "corrective" ? t("Correctives") : pages[0].labels[pages[0].items[0].key] })}
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={() => {
                      markWorkoutComplete(items);
                      const missing = incompleteExerciseNames(pages);
                      if (missing.length > 0) {
                        toast.warning(t("Marked complete, but not fully logged: {names}.", { names: missing.map((n) => t.exercise(n)).join(", ") }));
                      } else if (brandExtras?.wording?.workoutDone?.trim()) {
                        // The program's own sign-off (shared/brand-extras.ts, 2026-11-19).
                        toast.success(brandExtras.wording.workoutDone.trim());
                      }
                    }}
                    disabled={justCompleted}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {((label: string) => (programWords(label) === label ? t(label) : programWords(label)))(
                      justCompleted ? msg("Workout Complete") : msg("Mark Workout Complete"),
                    )}
                  </Button>
                </div>
              </>
            )}
            <WorkoutLayerCare drills={data.day.layerCare} />
          </div>
        </div>
      )}

      <div className="mt-4">
        {hasCoachForThisProgram && (
          <WorkoutCommentThread
            role="athlete"
            assignmentId={Number(assignmentId)}
            programDayId={Number(programDayId)}
            date={date}
          />
        )}
      </div>
      </AppShell>
    </>
  );
}

/** One phase of the post-record wait, with its own number.
 *
 * Two of these stack: Processing (Vision analysis) and Saving (the upload). They are separate
 * because they are separate waits -- they overlap in time, they fail independently, and the
 * athlete's question is which one they are in. A phase with no percentage yet shows an
 * indeterminate bar rather than 0%, because "not started" and "started, nothing done" are
 * different states and 0% claims the second one. */
function ProcessingPhaseBar({
  label,
  percent,
  done,
}: {
  label: string;
  percent: number | undefined;
  done: boolean;
}) {
  const t = useT();
  const shown = done ? 100 : percent;
  // THE LAST STRETCH IS A WAIT, AND IT SAYS SO.
  //
  // uploadWithProgress deliberately stops counting at 99% because its bytes-sent number goes
  // full before the server has written the clip and answered (see queryClient.ts). That last
  // stretch is a real wait -- twenty seconds on a large take -- and a bar parked on a number
  // is indistinguishable from a save that died. So once the bytes are gone the bar fills,
  // pulses, and renames itself to what is actually happening.
  const finishing = !done && shown != null && shown >= 99;
  return (
    <span className="flex items-center gap-1.5">
      <span className="w-[58px] shrink-0 text-left">{finishing ? t("Finishing") : label}</span>
      <span className="relative h-1 w-16 overflow-hidden rounded-full bg-primary/20">
        <span
          className={`absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-200${finishing ? " animate-pulse" : ""}`}
          style={{ width: `${finishing ? 100 : (shown ?? 0)}%` }}
        />
      </span>
      <span className="w-8 shrink-0 tabular-nums text-right">
        {finishing ? "\u2026" : shown != null ? `${shown}%` : "--"}
      </span>
    </span>
  );
}

function ExerciseLogContent({
  item,
  linked,
  unit,
  onUnitChange,
  assignmentId,
  programDayId,
  date,
  apiBase,
  programsApiBase,
  videoCheckMode,
  canSubstituteExercise,
  programId,
  exerciseTheme,
  visibleSetIndex,
  onUpdateItem,
  onUpdateSet,
  onAddSet,
  onRemoveSet,
  setRowIdFor,
  refreshSetVideoUrl,
}: {
  item: ItemState;
  linked: boolean;
  unit: "lbs" | "kg";
  onUnitChange: (unit: "lbs" | "kg") => void;
  assignmentId: number;
  programDayId: number;
  date: string;
  apiBase: string;
  programsApiBase: string;
  videoCheckMode: "comment" | "ai" | "off";
  canSubstituteExercise: boolean;
  programId: number;
  /** A coach's Personal Page overrides (paid add-on), or null -- see
   * WorkoutPage's own comment on where this is fetched from. */
  exerciseTheme: ExercisePageTheme | null;
  /** Which set is currently shown -- WorkoutPage owns this per exercise
   * (its own header mini-rail is the pager), not a local toggle here. */
  visibleSetIndex: number;
  onUpdateItem: (patch: Partial<ItemState>) => void;
  onUpdateSet: (setNumber: number, patch: Partial<SetRow>, options?: { immediate?: boolean }) => void;
  onAddSet: () => void;
  onRemoveSet: () => void;
  // The saved row id of one of this exercise's sets, or undefined before its first save.
  setRowIdFor: (programExerciseId: number, setNumber: number) => number | undefined;
  refreshSetVideoUrl: (kind: "exercise" | "corrective", refId: number, setNumber: number) => Promise<string | null>;
}) {
  const t = useT();
  const { user } = useAuth();
  // A return-to-training assignment's clinician restrictions, under every exercise (2026-11-22).
  const restrictionNote = useAssignmentRestrictionNote(assignmentId);
  const isCorrective = item.kind === "corrective";
  const [distanceUnit] = useDistanceUnit();
  // Average or peak bar speed: one choice for every exercise on the screen (lib/speed-view.ts).
  const [speedView, setSpeedView] = useSpeedView();
  const [trackingSet, setTrackingSet] = useState<number | null>(null);
  // The set the athlete was trying to track when we stopped to ask for the biometric release.
  // Held so that agreeing carries them straight into it -- being asked a question should not cost
  // them the tap that prompted it.
  const [releaseAskedForSet, setReleaseAskedForSet] = useState<number | null>(null);

  // Adults only, and only where nothing is on file: a minor's release comes from their guardian at
  // claim time. The server refuses to store skeleton frames or path traces without it regardless
  // of this (see the capture gate in submitWorkoutLog); asking here is what makes that refusal a
  // question somebody answered rather than a set that silently came back empty.
  const startTracking = (setNumber: number) => {
    if (user?.biometricReleaseRequired) {
      setReleaseAskedForSet(setNumber);
      return;
    }
    // A minor with nothing on file cannot answer for themselves. Say who can and where, in the
    // same words the server refuses them with, instead of filming a set whose numbers the gate
    // then drops on the floor.
    if (user?.biometricReleaseAwaitingGuardian) {
      toast.info(GUARDIAN_GIVES_BIOMETRIC_CONSENT, { duration: 8000 });
      return;
    }
    setTrackingSet(setNumber);
  };
  // Set numbers whose AvBarTrackerDialog recording has stopped and is analyzing/uploading in
  // the background -- see AvBarTrackerDialog's own onAnalysisStarted/onProcessingSettled prop
  // comments. Lets the set's own row show an inline spinner instead of the athlete being stuck
  // staring at a blocking full-screen "Analyzing..." dialog for however long that takes.
  // KNOWN LIMITATION: this state (and the underlying AvBarTrackerDialog instance still running
  // in the background) lives in ExerciseLogContent, which unmounts if the athlete pages to a
  // DIFFERENT exercise while a set here is still processing -- same risk useAvBodyTracking's own
  // unmount cleanup already has for an in-flight recording file. Moving between sets of THIS
  // exercise is safe (ExerciseLogContent itself stays mounted); navigating away mid-analysis is
  // not yet solved and could lose that set's numbers -- worth a follow-up if that turns out to
  // happen in practice.
  const [processingSets, setProcessingSets] = useState<Set<number>>(new Set());
  // The metrics object of the latest take handed up for each set. The bar tracker hands a take up
  // twice since 2026-11-16 -- the numbers the moment analysis ends, the clip when its upload lands
  // -- and a retake can land between the two. The clip's call attaches only to the take it came
  // from (same object), so it can never put take one's video and numbers back over take two.
  const latestTakeBySetRef = useRef(new Map<number, object>());
  const appliedTakesRef = useRef(new WeakSet<object>());
  // Upload percentage for whichever set(s) are in processingSets above -- AvBarTrackerDialog's
  // own uploadProgress state becomes invisible to the athlete the moment it closes early (see
  // that dialog's onUploadProgress prop comment), so this is the only way the inline
  // "Processing…" indicator below can show real progress instead of a bare spinner for however
  // long analysis+upload takes.
  const [processingProgress, setProcessingProgress] = useState<Record<number, number>>({});
  // THE OTHER HALF OF THE WAIT. processingProgress above is the UPLOAD; this is the analysis,
  // which is the slower of the two and showed no number at all until now. Two maps rather than
  // one shared percentage, because the athlete's question is which half they are waiting on and
  // a single bar cannot answer it -- asked twice: "I asked you to put a save bar as well, still
  // only shows the processing bar", then "I want a processing percentage, and a saving
  // percentage, so it should be two bars not just the one".
  const [analysisProgress, setAnalysisProgress] = useState<Record<number, number>>({});
  // Which key this exercise's profile lives under. bar_path/full look it up by the
  // exercise's own movementType, because their thresholds really are lift-pattern
  // judgments (knee depth, torso lean, bar drift) shared by every squat or every
  // press. Every other mode looks it up by the MODE NAME instead -- "jump" always
  // did, and med_ball/kb_swing/horizontal_load/golf_swing/baseball_swing now do
  // too, because their thresholds are properties of that capture pipeline rather
  // than of a movement pattern: a med ball throw and a kettlebell swing can share
  // a movementType and still need completely different speed ceilings, and
  // resolving both to one profile would have them overwrite each other.
  //
  // Null/undefined here (no profile applied yet) just means every tracker falls
  // back to its own hardcoded defaults, same as before this existed.
  // MAY THIS PERSON USE THE CAMERA AT ALL -- asked before the record button is drawn, not after
  // the clip fails to upload. See useCameraAccess: nothing here used to ask, so a Free Agent on
  // a tier without video form-check got the button, filmed the set, watched it analyse, and then
  // lost the clip to a 402. Numbers on screen, video gone, which is the worst order to find out
  // in and reads as a bug rather than a price.
  //
  // `undefined` means not answered yet, and every use below requires an explicit true. Treating
  // unknown as yes flashes the button at somebody who cannot use it; treating it as no flashes
  // its absence at a coach who can. Neither is worth the frame it saves.
  const cameraAccess = useCameraAccess();
  const cameraAllowed = cameraAccess?.allowed === true;
  // Prefetch the camera pipeline once it is known this athlete may use it -- in the background,
  // after the page has painted, so the first tap on Record does not wait on a download.
  useEffect(() => {
    if (!cameraAllowed || user?.trackingOptOut) return;
    return preloadWhenIdle(TRACKER_DIALOGS_FOR_THIS_PLATFORM());
  }, [cameraAllowed, user?.trackingOptOut]);

  // THE ONE DERIVATION, shared with the route that validates a published profile and the query
  // that gathers evidence for one. This logic lived only here, and the admin apply route
  // validated against a DIFFERENT key space -- so the profile this line asks for could never be
  // published for a bar lift. See shared/movement-profile-key.ts.
  const movementTypeForTracking = movementProfileKeyFor(item.trackingLevel, item.movementType);
  const { data: activeMovementProfile } = useQuery<MovementProfile | null>({
    queryKey: ["/api/movement-profiles/active", movementTypeForTracking],
    enabled: item.trackingLevel !== "none" && !!movementTypeForTracking,
  });
  // Which set the "Record" pill is currently recording for -- one form-check
  // clip per set now, not one per exercise, so this replaces what used to be
  // a single boolean. previewSetNumber/compareOpen below are the other two
  // video-review surfaces: reviewing one already-recorded clip, and
  // comparing two of them side by side.
  const [recordingSetNumber, setRecordingSetNumber] = useState<number | null>(null);

  // Identifies which set a tracker/form-check dialog's clip belongs to, so
  // a deferred (queued-for-no-Wi-Fi) upload can find its way back to the
  // exact set later -- see video-offline-store.ts's VideoReattachTarget.
  // Correctives have no programExerciseId (attachVideoToSetSchema only
  // covers real exercises), so a corrective's clip simply queues without a
  // reattach target and lands as a standalone Video Bank entry instead --
  // same outcome as any recording context this doesn't apply to.
  function videoContextFor(setNumber: number | null): VideoRecordContext | undefined {
    if (setNumber == null) return undefined;
    return {
      label: `${item.exerciseName} · Set ${setNumber}`,
      reattach:
        item.kind === "exercise"
          ? {
              assignmentId,
              programDayId,
              date,
              programExerciseId: item.refId,
              setNumber,
              workoutSetEntryId: setRowIdFor(item.refId, setNumber),
            }
          : undefined,
    };
  }

  const [previewSetNumber, setPreviewSetNumber] = useState<number | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [plateCalcOpen, setPlateCalcOpen] = useState(false);
  // Peek + Rail: only one set's row is visible at a time, driven by the
  // header's own mini-rail (WorkoutPage owns visibleSetIndex per exercise
  // and passes it down here) -- not a local toggle, since that rail has to
  // keep working while this exercise is collapsed too. Clamped defensively
  // in case a set gets removed out from under a mid-range index.
  const activeSetIndex = Math.max(0, Math.min(visibleSetIndex, item.sets.length - 1));
  // The RPE panel answers for the set on screen. On a day saved before per-set RPE, no set has
  // its own answer, so each set shows the exercise's one stored value until a set is answered.
  const rpeStart = setStartIndex(activeSetIndex, item.laterality);
  const rpeRows = item.sets.slice(rpeStart, rpeStart + rowsPerSet(item.laterality));
  const rpeSetNumber = rpeRows[0] ? pairIndexFor(rpeRows[0].setNumber, item.laterality) : 1;
  const rpeIsThisSets = Boolean(rpeRows[0]?.rpe);
  const shownRpe = rpeRows[0]?.rpe || (item.sets.some((row) => row.rpe) ? "" : item.rpe);
  const topSetWeight = Math.max(0, ...item.sets.map((s) => parseFloat(s.weight) || 0));
  // Only a real barbell (or hex/trap bar, loaded the same way) has plates
  // to calculate -- a cable stack, dumbbells, or a machine's weight isn't
  // stacked in matched pairs on either side of anything.
  const usesPlateCalc =
    item.weightMode === "numeric" && (item.equipment === "Barbell" || item.equipment === "Trap Bar");
  // Whenever a coach wants a video AND the exercise also has camera
  // analytics turned on, recording the video always runs the analytics too
  // -- one capture, not two separate ones for the same set (see the merged
  // "Record & Analyze" button below, which drives BarTrackerDialog's
  // recordVideo prop instead of a second, standalone FormVideoRecorderDialog
  // flow). videoCheckEnabled with trackingLevel "none" still falls back to
  // that standalone flow, unchanged.
  const videoRequired = item.videoCheckEnabled && videoCheckMode !== "off";
  // A SET THE CAMERA FILMED KEEPS ITS CLIP. This used to be `&& videoRequired`, so a tracked
  // exercise whose program row had the form-check switch off (the builder's default) ran the
  // whole camera pipeline and threw the video away: the numbers saved, the athlete opened the
  // set and there was nothing to watch. Scott, 2026-10-02, on the shoulder press: "doesn't
  // record a video I can watch? Doesn't show up for the athlete." The form-check switch still
  // decides whether a coach is ASKED to review it (videoRequired, the mutations below); it no
  // longer decides whether the clip the camera already has is saved. Access to the camera at
  // all is the server's call (useCameraAccess), unchanged.
  const mergedTracking = item.trackingLevel !== "none";

  // Shared by the three "Use" shortcut buttons below (1RM/progression/last-
  // performance suggestions) -- they bulk-fill every set at once.
  function fillSuggestedWeight(value: string) {
    for (const set of item.sets) {
      onUpdateSet(set.setNumber, { weight: value });
    }
  }

  // Every set requires its own deliberate entry -- no carrying a typed
  // weight forward into later sets. The "Same as Set N" button below is the
  // explicit, one-tap way to repeat a weight instead.
  function handleWeightChange(setNumber: number, value: string) {
    updateWholeSet(setNumber, { weight: value });
  }

  // A unilateral set is two rows (left, right) shown as ONE set: the reps and the load are typed
  // once and written to both rows, and only the filming is per side (see setPills).
  function updateWholeSet(setNumber: number, patch: Partial<SetRow>) {
    const start = setStartIndex(setNumber - 1, item.laterality);
    for (let i = start; i < start + rowsPerSet(item.laterality) && i < item.sets.length; i++) {
      onUpdateSet(item.sets[i].setNumber, patch);
    }
  }
  // One column per material the exercise actually needs -- not mutually
  // exclusive, so a combo movement (dumbbell box step-up) shows both a
  // weight column and a box-height column on the same row.
  const valueColumns: { type: "weight" | "band" | "box"; label: string }[] = [
    ...(item.materials.usesWeight ? [{ type: "weight" as const, label: unit }] : []),
    ...(item.materials.usesBand ? [{ type: "band" as const, label: "Band" }] : []),
    ...(item.materials.usesBox ? [{ type: "box" as const, label: "Box" }] : []),
  ];
  const isBodyweightOnly = valueColumns.length === 0;
  const gridTemplate = `2.25rem 1fr repeat(${Math.max(valueColumns.length, 1)}, 1fr) 2rem`;
  const currentBoxUnit = item.sets[0]?.boxHeightUnit ?? "in";
  const qc = useQueryClient();
  const progression = parseProgression(item.prescribedWeight);
  const weeksElapsed = Math.max(0, item.weekNumber - 1);
  const baseWeightText = progression ? progression.baseText : item.prescribedWeight;
  const basePercentOfOneRm = parsePercentOfOneRm(baseWeightText);
  // Percent-of-1RM progressions shift the percentage itself (e.g. 70% ->
  // 72% in week 2); a flat lbs/kg increment doesn't make sense against a
  // percent base, so it's ignored rather than producing a nonsense number.
  const percentOfOneRm =
    basePercentOfOneRm != null && progression?.isPercent
      ? basePercentOfOneRm + progression.amount * weeksElapsed
      : basePercentOfOneRm;
  const estimatedOneRm =
    percentOfOneRm != null ? estimateOneRmFromHistory(item.setHistory, unit) : null;
  const suggestedFromOneRm =
    estimatedOneRm != null ? Math.round((percentOfOneRm! / 100) * estimatedOneRm) : null;
  // Literal-number progression (e.g. "225 lbs +5 lbs/week") -- only applies
  // when the base isn't a %1RM expression, which is handled above instead.
  // Converted into the unit this card is actually displaying in. An
  // unlabelled prescription is left as written, which is what it has always
  // meant: the reader's own unit.
  const literalPrescribed =
    basePercentOfOneRm == null && baseWeightText ? parsePrescribedWeight(baseWeightText) : null;
  const literalBase =
    literalPrescribed != null
      ? convertWeight(literalPrescribed.value, literalPrescribed.unit, unit)
      : null;
  const progressionAmount = progression
    ? progression.isPercent
      ? progression.amount
      : convertWeight(progression.amount, progression.unit, unit)
    : null;
  const progressionIncrementLabel = progression
    ? progression.isPercent
      ? `${progression.amount}%`
      : `${Math.round(progressionAmount! * 10) / 10} ${unit}`
    : null;
  const suggestedFromProgression =
    literalBase != null && progression
      ? Math.round(
          (literalBase +
            (progression.isPercent
              ? literalBase * (progression.amount / 100) * weeksElapsed
              : progressionAmount! * weeksElapsed)) *
            10,
        ) / 10
      : null;
  const commentsPath = `${apiBase}/assignments/${assignmentId}/days/${programDayId}/comments`;
  const postFormVideoMutation = useMutation({
    mutationFn: async ({ setNumber, videoUrl }: { setNumber: number; videoUrl: string }) => {
      const res = await apiRequest("POST", commentsPath, {
        body: `Form check: ${item.exerciseName} — Set ${setNumber}`,
        videoUrl,
        date,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [commentsPath] });
      toast.success(t("Form check video sent to your coach"));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not attach video")),
  });

  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const aiFormCheckPath = `${programsApiBase}/programs/${programId}/form-check`;
  const aiFormCheckMutation = useMutation({
    mutationFn: async ({ setNumber, videoUrl }: { setNumber: number; videoUrl: string }) => {
      // resolveApiUrl, not the bare path: the upload route returns a SERVER-RELATIVE url
      // (/uploads/form-videos/...), and inside the native web view the origin is
      // capacitor://localhost, so an unresolved path asks the local Capacitor handler for a
      // file it does not have and gets the SPA shell or a 404 instead of the clip. Every other
      // consumer of this same field already resolves it -- skill-workout.tsx's identical
      // extractVideoFrames call, set-video-review's players, video-pose-analysis -- and this
      // one did not, so AI form check never worked on iOS at all. The failure was invisible:
      // the rejection is swallowed by this mutation's own onError toast.
      const images = await extractVideoFrames(resolveApiUrl(videoUrl));
      // Now that a video is captured per set, this is the exact set it came
      // from -- no more guessing at "the most recently tracked set" for
      // this exercise.
      const trackedSet = item.sets.find((s) => s.setNumber === setNumber);
      const res = await apiRequest("POST", aiFormCheckPath, {
        exerciseName: item.exerciseName,
        images,
        trackedMetrics: trackedSet
          ? {
              peakVelocityMps: trackedSet.peakVelocityMps,
              meanVelocityMps: trackedSet.meanVelocityMps,
              concentricSeconds: trackedSet.concentricSeconds,
              eccentricSeconds: trackedSet.eccentricSeconds,
              barPathDeviationCm: trackedSet.barPathDeviationCm,
              formFaults: trackedSet.formFaults,
              peakPowerWatts: trackedSet.peakPowerWatts,
              meanPowerWatts: trackedSet.meanPowerWatts,
              eccentricMeanVelocityMps: trackedSet.eccentricMeanVelocityMps,
              romCm: trackedSet.romCm,
              meanEai: trackedSet.meanEai,
              velocityLossPercent: trackedSet.velocityLossPercent,
              // Per-rep tracking confidence (see RepTrustScore's own comment:
              // position-fusion confidence, tracker-disagreement rejections,
              // and camera-alignment status folded into one label + notes)
              // -- lets the AI weigh its own "ground truth" framing against
              // how much to actually trust this specific set's numbers,
              // rather than treating every tracked reading as equally solid.
              trustScores: trackedSet.trustScores,
            }
          : undefined,
      });
      return res.json() as Promise<{ assistantMessage: { content: string } }>;
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: [`${programsApiBase}/programs/${programId}/chat`] });
      setAiFeedback(result.assistantMessage.content);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not get AI feedback on that video")),
  });

  /** WHERE A FORM-CHECK VIDEO GOES, FOR ALL THREE ANSWERS (2026-10-24).
   *
   * `videoCheckMode` is "comment" | "ai" | "off", and every one of the seven call sites below
   * used to be `if (mode === "ai") aiFormCheck(...); else postFormVideo(...)` -- a two-way branch
   * over a three-valued mode, so "off" took the COACH path. "off" is exactly the case with no
   * coach in the loop for this day and no AI-authored program, so a Free Agent on a hand-built
   * self-assigned program (or a coached athlete on their own self-assigned day) got:
   *
   *   - a workout_comments row written to a thread the page never mounts, because the thread is
   *     drawn behind `hasCoachForThisProgram` and that is the same flag that made the mode "off";
   *   - a self-assignment's coachId is the athlete's OWN id, so the notification went to them;
   *   - and the toast "Form check video sent to your coach", to somebody who has no coach.
   *
   * None of it reads as a failure. The POST succeeds, so there is no error; the comment is real,
   * so nothing is lost; and the only wrong thing on screen is a sentence that sounds like success.
   *
   * ONE function rather than a third branch at seven call sites: seven copies of a two-way test
   * is how this went wrong once already, and the eighth caller would get it wrong the same way.
   * The CLIP is not affected and never was -- it is attached to the set by `onUpdateSet` before
   * any of this, and "a tracked set always keeps its clip whatever the form-check switch says".
   * So "off" has nothing left to do but say so honestly. */
  function submitFormCheck(setNumber: number, videoUrl: string) {
    switch (formCheckDestination(videoCheckMode)) {
      case "ai_feedback":
        aiFormCheckMutation.mutate({ setNumber, videoUrl });
        return;
      case "coach_comment":
        postFormVideoMutation.mutate({ setNumber, videoUrl });
        return;
      case "saved_to_set_only":
        // Saved against the set, with nobody to send it to. The athlete asked for a form check
        // and deserves to know the video is kept -- silence here would read as a failed upload.
        toast.success(t("Form check video saved to this set"));
        return;
    }
  }


  // A queued clip's form check, run when the clip finally reattaches. Same branch the capture
  // handlers take, one event later. Above every early return so the hook count is stable.
  useEffect(() => {
    function onReattached(e: Event) {
      const d = (e as CustomEvent<FormCheckAfterReattachDetail>).detail;
      if (d.itemKey !== item.key) return;
      submitFormCheck(d.setNumber, d.videoUrl);
    }
    window.addEventListener(FORM_CHECK_AFTER_REATTACH_EVENT, onReattached);
    return () => window.removeEventListener(FORM_CHECK_AFTER_REATTACH_EVENT, onReattached);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.key, videoCheckMode]);

  // At most one "best" and one "worst" per exercise/day -- re-flagging a
  // different set clears the old holder of that flag rather than allowing
  // two sets to claim the same tag.
  function handleFlagVideo(setNumber: number, flag: FormCheckFlag) {
    for (const s of item.sets) {
      if (s.setNumber === setNumber) onUpdateSet(setNumber, { formCheckFlag: flag });
      else if (s.formCheckFlag === flag && flag != null) onUpdateSet(s.setNumber, { formCheckFlag: null });
    }
  }

  // A set's skeleton is stored on the server. A day reopened later holds none in memory, so the
  // analysis tools are told where to fetch it, by the row id current as of the last save.
  const savedFramesUrl = (setNumber: number): string | null => {
    const rowId = setRowIdFor(item.refId, setNumber);
    return rowId != null ? `/api/athlete/clips/${rowId}/frames` : null;
  };
  const flaggedSetVideos = item.sets
    .filter((s) => s.formCheckVideoUrl)
    .map((s) => ({
      setNumber: s.setNumber,
      videoUrl: s.formCheckVideoUrl!,
      flag: s.formCheckFlag,
      repBreakdown: s.repBreakdown,
      skeletonFrames: s.skeletonFrames,
      framesUrl: savedFramesUrl(s.setNumber),
    }));
  const previewSet = previewSetNumber != null ? item.sets.find((s) => s.setNumber === previewSetNumber) : undefined;

  // "This is too hard" -- the same movement, less of it. Distinct from the swap
  // above on purpose: swapping answers a different question (this exercise is
  // wrong for me today), and storage.regressExerciseForAthlete refuses to change
  // the pattern at all. The route and the AI behind it have existed for a while
  // with nothing in the client calling them.
  const mayAskForEasier = useIsFreeAgent();
  const [regressOpen, setRegressOpen] = useState(false);
  const [regressNote, setRegressNote] = useState("");
  const regressMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/athlete/regress-exercise", {
        assignmentId,
        programDayId,
        programExerciseId: item.refId,
        date,
        note: regressNote.trim() || undefined,
      });
      return res.json() as Promise<{ summary: string; sets: number; reps: string; loadHint: string }>;
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
      toast.success(result.summary);
      setRegressOpen(false);
      setRegressNote("");
    },
    onError: (err: ApiError) =>
      toast.error(err.message ? t(err.message) : t("Could not work out an easier version just now")),
  });

  const [swapOpen, setSwapOpen] = useState(false);
  const [swapReason, setSwapReason] = useState<string | null>(null);
  const [swapNotes, setSwapNotes] = useState("");
  const swapMutation = useMutation({
    mutationFn: async () => {
      const reasonText = swapReason ?? "the user just doesn't want to do it today";
      const res = await apiRequest("POST", `${programsApiBase}/programs/${programId}/swap-exercise`, {
        programExerciseId: item.refId,
        reason: reasonText,
        notes: swapNotes,
      });
      return res.json() as Promise<{ summary: string }>;
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/day`] });
      toast.success(result.summary);
      setSwapOpen(false);
      setSwapReason(null);
      setSwapNotes("");
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not ask the AI to swap that")),
  });

  return (
    <div className="space-y-3">
      <ExerciseVideoThumb url={item.videoUrl} name={item.exerciseName} accentColor={exerciseTheme?.watchDemoColor} />
      <div>
        {/* No name/badge here -- the collapsible header above (in
            WorkoutPage's own render) already shows both, and repeating
            them just doubled the header when expanded. This row only
            carries what that header doesn't: the swap indicator, the
            superset link mark, and the per-exercise controls. */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {item.layerSwappedFrom && (
              <Badge
                variant="secondary"
                className="shrink-0 text-[10px]"
                title={t("{label}: in place of {name}{reason}", {
                  label: item.layerSwappedFrom.label ?? t("Position"),
                  name: t.exercise(item.layerSwappedFrom.name),
                  reason: item.layerSwappedFrom.reason ? `. ${item.layerSwappedFrom.reason}` : "",
                })}
              >
                {item.layerSwappedFrom.label ?? t("Position swap")}
              </Badge>
            )}
            {item.substitutedFrom && (
              <Badge
                variant="secondary"
                className="shrink-0 text-[10px]"
                title={t("Swapped in for {name} due to today's flagged pain", { name: t.exercise(item.substitutedFrom) })}
              >
                {t("Swapped")}
              </Badge>
            )}
            {item.regression && (
              <Badge
                variant="secondary"
                className="shrink-0 text-[10px] text-amber-600 dark:text-amber-400"
                title={t("You asked for an easier version today. Prescribed {sets} x {reps}; scaled to {newSets} x {newReps}. {hint}", {
                  sets: item.regression.prescribedSets,
                  reps: item.regression.prescribedReps,
                  newSets: item.regression.sets,
                  newReps: item.regression.reps,
                  hint: item.regression.loadHint,
                })}
              >
                {t("Scaled down")}
              </Badge>
            )}
            {linked && <Link2 className="h-4 w-4 shrink-0 text-primary" />}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {item.materials.usesWeight && (
              // Per-exercise, not the old page-wide toggle -- a paired
              // exercise in the same superset might genuinely need a
              // different unit (e.g. dumbbells in lbs, a kettlebell in kg).
              <div className="flex items-center gap-0.5 rounded-md bg-secondary p-0.5">
                {(["lbs", "kg"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => onUnitChange(u)}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase transition-colors",
                      unit === u
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
            <Badge variant="outline">{t.term("muscle group", item.muscleGroup)}</Badge>
            {canSubstituteExercise && !isCorrective && (
              <button
                type="button"
                aria-label={t("Ask AI to swap {name}", { name: t.exercise(item.exerciseName) })}
                title={t("Ask AI to swap this exercise")}
                onClick={() => setSwapOpen(true)}
                className="text-muted-foreground transition-colors hover:text-primary"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}
            {/* A Free Agent only. It is an AI call, and a coached athlete gets no AI:
                their coach is who changes work that is too hard, and the route refuses
                them, so the button is not drawn for somebody it would turn away. An
                explicit true, so it never flashes while the answer is still arriving. */}
            {user?.role === "athlete" && mayAskForEasier === true && !isCorrective && (
              <button
                type="button"
                aria-label={t("Ask for an easier version of {name}", { name: t.exercise(item.exerciseName) })}
                title={t("This is too hard, ask for an easier version")}
                onClick={() => setRegressOpen(true)}
                className="text-muted-foreground transition-colors hover:text-amber-500"
              >
                <TrendingDown className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Prescribed: {sets} × {reps}{side}", {
            sets: item.prescribedSets,
            reps: item.prescribedReps,
            side: t(eachSideSuffix(item.laterality, item.prescribedReps)),
          })}
          {item.prescribedWeight ? ` @ ${item.prescribedWeight}` : ""}
          {suggestedFromOneRm != null ? ` (≈ ${suggestedFromOneRm} ${unit})` : ""}
          {suggestedFromOneRm == null && suggestedFromProgression != null
            ? ` (≈ ${suggestedFromProgression} ${unit})`
            : ""}
          {item.restSeconds ? t(" · Rest {seconds}s", { seconds: item.restSeconds }) : ""}
        </p>
        {item.kind === "exercise" && item.trackingLevel === "full" && (
          <VelocityZonePanel exerciseId={item.exerciseId} exerciseName={item.exerciseName} speeds={item.sets.map((s) => s.meanVelocityMps ?? null)} />
        )}
        <div>
          {suggestedFromOneRm != null && item.weightMode === "numeric" && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs">
              <Calculator className="h-3 w-3 shrink-0 text-blue-500" />
              <span className="font-medium text-blue-600 dark:text-blue-400">
                {t("{percent}% of your {oneRm} {unit} 1RM ≈ {suggested} {unit}", {
                  percent: percentOfOneRm,
                  oneRm: estimatedOneRm,
                  unit,
                  suggested: suggestedFromOneRm,
                })}
                {progression && t(" (Week {week}, +{increment}/week)", { week: item.weekNumber, increment: progressionIncrementLabel })}
              </span>
              <button
                type="button"
                onClick={() => fillSuggestedWeight(String(suggestedFromOneRm))}
                className="font-semibold text-primary hover:underline"
              >
                {t("Use")}
              </button>
            </div>
          )}
          {suggestedFromProgression != null && item.weightMode === "numeric" && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs">
              <CalendarRange className="h-3 w-3 shrink-0 text-blue-500" />
              <span className="font-medium text-blue-600 dark:text-blue-400">
                {t("Week {week} progression (+{increment}/week) ≈ {suggested} {unit}", {
                  week: item.weekNumber,
                  increment: progressionIncrementLabel,
                  suggested: suggestedFromProgression,
                  unit,
                })}
              </span>
              <button
                type="button"
                onClick={() => fillSuggestedWeight(String(suggestedFromProgression))}
                className="font-semibold text-primary hover:underline"
              >
                {t("Use")}
              </button>
            </div>
          )}
          {item.lastPerformance?.suggestion && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs">
              <TrendingUp className="h-3 w-3 shrink-0 text-amber-500" />
              <span className="font-medium text-amber-600 dark:text-amber-400">
                {item.lastPerformance.suggestion.text}
              </span>
              {item.lastPerformance.suggestion.suggestedWeight != null &&
                item.weightMode === "numeric" && (
                  <button
                    type="button"
                    onClick={() =>
                      fillSuggestedWeight(String(item.lastPerformance!.suggestion!.suggestedWeight))
                    }
                    className="font-semibold text-primary hover:underline"
                  >
                    {t("Use")}
                  </button>
                )}
            </div>
          )}
          {item.kind === "exercise" && (
            <DepthNoteLine
              exerciseId={item.exerciseId}
              sets={item.sets}
              date={date}
              weightUnit={item.weightUnit}
            />
          )}
          {item.kind === "exercise" && item.weightMode === "numeric" && (
            <SetComparisonLine
              exerciseId={item.exerciseId}
              sets={item.sets.filter((s) => isSetComplete(item, s))}
              unit={item.weightUnit}
              date={date}
            />
          )}
          {item.autoregulation && (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs" data-testid="autoregulation">
              <Activity className="h-3 w-3 shrink-0 text-sky-500" />
              <span className="font-medium text-sky-700 dark:text-sky-300">
                {item.autoregulation.text}
              </span>
              {item.autoregulation.suggestedWeight != null && item.weightMode === "numeric" && (
                <button
                  type="button"
                  onClick={() => fillSuggestedWeight(String(item.autoregulation!.suggestedWeight))}
                  className="font-semibold text-primary hover:underline"
                >
                  {t("Use")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {item.regression && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          <p className="font-semibold text-amber-600 dark:text-amber-400">
            {item.regression.summary}
          </p>
          <p className="mt-0.5 text-muted-foreground">
            {t("{hint} · prescribed {sets} x {reps}", {
              hint: item.regression.loadHint,
              sets: item.regression.prescribedSets,
              reps: item.regression.prescribedReps,
            })}
          </p>
        </div>
      )}
      {item.coachNotes && (
        // What the coach typed, translated by AI for a reader in another language and marked so
        // (client/src/components/translatable-text.tsx).
        <div className="rounded-md bg-surface-elevated p-2 text-xs text-muted-foreground">
          <p className="font-semibold">{t("Coach note")}</p>
          <TranslatableText text={item.coachNotes} className="whitespace-pre-wrap" />
        </div>
      )}
      {item.instructions && (
        <p className="text-xs text-muted-foreground">{item.instructions}</p>
      )}
      <CautionNote note={item.cautionNote} extraNote={restrictionNote} />

      {/* Every camera-tracked exercise, whether or not a form-check video is also
          required -- the set rows below report velocity / bar path / jump height
          straight off the pipeline, and those are the numbers that are wrong. Sits
          on the exercise card rather than on each set row: one honest line per
          exercise reads as information, the same line repeated under four sets
          reads as noise and stops being read at all. */}
      {item.trackingLevel !== "none" && cameraAllowed && <CameraMetricCaveat dismissible />}
      {/* The access read failed, so no tracker control is drawn -- and that has to be SAID, or a
          coach with every right to film sees the button missing and has nothing to act on. */}
      {/* The program's plan is not live, so the record button is not drawn. Say why: a button
          that quietly disappears reads as a bug to somebody who filmed here last week. */}
      {item.trackingLevel !== "none" && cameraAccess.reason === "coach_plan_inactive" && (
        <p className="py-2 text-sm text-muted-foreground" data-testid="camera-paused-plan-inactive">
          {user?.role === "athlete"
            ? t("The camera is paused because your coach's Forge plan isn't active. You can still log this set by hand.")
            : t("The camera is paused because your program's Forge plan isn't active. You can still log this set by hand.")}
        </p>
      )}
      {item.trackingLevel !== "none" && cameraAccess.failed && (
        <ReadFailed what={t("whether the camera is available to you")} onRetry={cameraAccess.retry} className="flex flex-col items-start gap-2 py-2" />
      )}
      {/* Rendered beside the sets rather than at the dialog stack below, because it has to open
          BEFORE any tracker does -- it is the question asked instead of starting the camera. */}
      <BiometricReleaseDialog
        open={releaseAskedForSet !== null}
        onOpenChange={(open) => !open && setReleaseAskedForSet(null)}
        onAgreed={() => {
          // Straight into the set they were reaching for. Declining leaves releaseAskedForSet
          // cleared and trackingSet untouched, so nothing opens and the set logs as normal.
          const pending = releaseAskedForSet;
          setReleaseAskedForSet(null);
          if (pending !== null) setTrackingSet(pending);
        }}
      />

      {videoRequired && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-500">
            {videoCheckMode === "ai" && <Sparkles className="h-3.5 w-3.5 shrink-0" />}
            {/* Both lines used to end "Weight unlocks once the video's in," which
                described a lock that does not exist -- the weight Input below has
                never been disabled or read-only -- and described it BACKWARDS. The
                real dependency runs the other way: loadKg is read off the set row's
                entered weight at the moment a tracker dialog opens (see the
                trackedWeight/loadKg block further down), and power is mass * g *
                velocity, so a set recorded before its weight is typed reports
                peakPowerWatts/meanPowerWatts of null and nothing recomputes them
                afterwards. Weight is not part of calibration in either tracker --
                the web path needs no scale factor at all (MediaPipe worldLandmarks
                are already metric) and the native path scales off a known-size
                reference, a 45cm plate or the athlete's own height. So: weight
                first, then record, and only where there are metrics to be had. */}
            {videoCheckMode === "ai"
              ? t("Record each set for full AI analytics, velocity, bar path, and form.")
              : t("Your coach wants a video, record each set below.")}
            {/* Only where there are tracked numbers to lose. A video check with
                trackingLevel "none" computes no metrics at all, so weight order
                genuinely does not matter there and saying otherwise is noise. */}
            {mergedTracking && item.materials.usesWeight
              ? t(" Enter the weight before you record, or power can't be calculated.")
              : ""}
          </span>
          {flaggedSetVideos.length > 1 && (
            <Button size="sm" variant="secondary" onClick={() => setCompareOpen(true)}>
              <GitCompare className="h-3.5 w-3.5" />
              {t("Compare Sets")}
            </Button>
          )}
        </div>
      )}

      {item.lastPerformance && (
        <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
          <History className="h-4 w-4 shrink-0 text-primary" />
          <p className="text-sm font-bold sm:text-base">
            <span className="mr-1.5 text-[10px] font-extrabold uppercase tracking-wide text-primary">
              {t("Last time")}
            </span>
            {formatLastPerformance(item.lastPerformance, item.weightUnit)}
          </p>
        </div>
      )}

      <div>
        <div
          className="grid items-center gap-2 px-0.5 pb-1"
          style={{ gridTemplateColumns: gridTemplate }}
        >
          <span className="label-xs">{t("Set")}</span>
          <span className="label-xs">{t("Reps")}</span>
          {isBodyweightOnly ? (
            <span className="label-xs">
              {t("Bodyweight")}
            </span>
          ) : (
            valueColumns.map((col) => (
              <div key={col.type} className="flex items-center gap-1">
                <span className="label-xs">
                  {col.label}
                </span>
                {col.type === "box" && (
                  <div className="flex overflow-hidden rounded border border-border text-[9px] font-semibold">
                    {(["in", "m"] as const).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => {
                          for (const s of item.sets) onUpdateSet(s.setNumber, { boxHeightUnit: u });
                        }}
                        className={cn(
                          "px-1 py-0.5 transition-colors",
                          currentBoxUnit === u
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
          <span />
        </div>
        <div className="space-y-1.5">
          {item.sets.map((set) => {
            const rowIndex = set.setNumber - 1;
            const setStart = setStartIndex(activeSetIndex, item.laterality);
            if (rowIndex < setStart || rowIndex >= setStart + rowsPerSet(item.laterality)) return null;
            // The second row of a unilateral set (the right side) shares the first row's reps and
            // load, so it draws no inputs of its own: only its Film button and its results.
            const sharesInputs = rowIndex !== setStart;
            const filmSide = filmSideLabel(set.side, item.laterality);
            const sidePrefix = filmSide && set.side ? `${t(sideLabel(set.side))}: ` : "";
            const complete = isSetComplete(item, set);
            const tracked =
              set.peakVelocityMps != null || set.barPathDeviationCm != null || set.jumpHeightCm != null;
            // POWER NEEDS THE LOAD, AND IT IS READ AT THE MOMENT THE TRACKER OPENS.
            //
            // loadKg comes off this row's weight when the tracker dialog mounts (see the
            // trackedWeight block below), and power is mass * g * velocity. Record before the
            // weight is typed and peakPowerWatts/meanPowerWatts come back null for that set --
            // permanently, since nothing recomputes them when the weight lands afterwards. The
            // athlete gets a set that tracked "fine" and is quietly missing two of its numbers.
            //
            // So the button is unavailable rather than merely discouraged. A banner asking
            // people to do things in the right order is a banner; this is the order.
            //
            // Only where there is a load to miss: a bodyweight or band exercise has no external
            // load, loadKg is undefined by design there, and gating on a weight box that does
            // not exist would lock the camera for good.
            const weightMissingForTracking =
              item.materials.usesWeight && !(parseFloat(set.weight) > 0);
            const historyMatch = findHistoryForReps(item.setHistory, set.reps);
            const earlierSetsThisSession = item.sets.filter((s) => s.setNumber < set.setNumber);
            const isPR =
              complete &&
              isRepCountPR(item.setHistory, set.reps, item.weightMode, set.weight, earlierSetsThisSession);
            const prevSet = item.sets.find((s) => s.setNumber === set.setNumber - rowsPerSet(item.laterality));
            const canQuickFillSame =
              !sharesInputs &&
              item.weightMode === "numeric" &&
              !!prevSet?.weight.trim() &&
              set.weight.trim() !== prevSet.weight.trim();
            return (
              <div key={set.setNumber}>
                {!sharesInputs && (
                <div
                  className="grid items-center gap-2"
                  style={{ gridTemplateColumns: gridTemplate }}
                >
                  <span className="text-sm font-semibold text-muted-foreground">
                    {pairIndexFor(set.setNumber, item.laterality)}
                  </span>
                  <Input
                    placeholder={item.lastPerformance?.reps || t("Reps")}
                    value={set.reps}
                    onChange={(e) => updateWholeSet(set.setNumber, { reps: e.target.value })}
                    className="h-9 text-sm"
                  />
                  {isBodyweightOnly ? (
                    <div className="flex h-9 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
                      {t("Bodyweight")}
                    </div>
                  ) : (
                    valueColumns.map((col) =>
                      col.type === "weight" ? (
                        <Input
                          key="weight"
                          type="number"
                          inputMode="decimal"
                          placeholder={historyMatch?.weight || item.lastPerformance?.weight || "0"}
                          value={set.weight}
                          onChange={(e) => handleWeightChange(set.setNumber, e.target.value)}
                          className="h-9 text-sm"
                        />
                      ) : col.type === "band" ? (
                        <Input
                          key="band"
                          placeholder={t("e.g. Green")}
                          value={set.bandColor}
                          onChange={(e) => updateWholeSet(set.setNumber, { bandColor: e.target.value })}
                          className="h-9 text-sm"
                        />
                      ) : (
                        <Input
                          key="box"
                          type="number"
                          inputMode="decimal"
                          placeholder={t("Height")}
                          value={set.boxHeight}
                          onChange={(e) => updateWholeSet(set.setNumber, { boxHeight: e.target.value })}
                          className="h-9 text-sm"
                        />
                      ),
                    )
                  )}
                  <div
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full border",
                      isPR
                        ? "border-amber-400 bg-amber-400 text-black"
                        : complete
                          ? "border-success bg-success text-success-foreground"
                          : "border-dashed border-muted-foreground/30 bg-secondary",
                    )}
                    style={
                      // Personal Page override -- only for the plain-complete
                      // state, never PR (that's its own amber/crown signal,
                      // not something a coach's theme should be able to hide).
                      complete && !isPR && exerciseTheme?.completedSetColor
                        ? {
                            borderColor: exerciseTheme.completedSetColor,
                            backgroundColor: exerciseTheme.completedSetColor,
                            color: `hsl(${contrastForegroundHsl(exerciseTheme.completedSetColor)})`,
                          }
                        : undefined
                    }
                    title={isPR ? t("New PR!") : undefined}
                  >
                    {isPR ? (
                      <Crown className="h-4 w-4" />
                    ) : (
                      complete && <Check className="h-4 w-4" />
                    )}
                  </div>
                </div>
                )}
                {!sharesInputs && historyMatch && !isPR && (
                  <p className="mt-0.5 pl-9 text-[10px] text-muted-foreground">
                    {t("Last @ {reps} reps: {load}", { reps: set.reps, load: formatLoad(historyMatch, item.weightUnit) })}
                  </p>
                )}
                {(item.trackingLevel !== "none" || videoRequired || (usesPlateCalc && !sharesInputs) || canQuickFillSame) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {canQuickFillSame && (
                      <button
                        type="button"
                        onClick={() => handleWeightChange(set.setNumber, prevSet!.weight)}
                        className="flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                      >
                        <Copy className="h-3 w-3" />
                        {t("Same as Set {number} ({weight} {unit})", { number: pairIndexFor(prevSet!.setNumber, item.laterality), weight: prevSet!.weight, unit })}
                      </button>
                    )}
                    {item.trackingLevel !== "none" && cameraAllowed && !user?.trackingOptOut && processingSets.has(set.setNumber) && (
                      // AvBarTrackerDialog already closed and handed control back here --
                      // this set's recording is analyzing/uploading in the background (see
                      // onAnalysisStarted/onProcessingSettled above). Disabled rather than the
                      // normal button so a second tap can't start a new take for the same set
                      // number while this one's still in flight.
                      <span className="flex flex-col gap-1 rounded-lg border border-primary/40 px-2 py-1 text-[10px] font-semibold text-primary/70">
                        {/* TWO PHASES, TWO BARS, EACH WITH ITS OWN NUMBER. One bar was doing
                            the work of two and wearing the wrong label: its percentage was
                            only ever fed by onUploadProgress, so "Processing… 79%" was really
                            the SAVE at 79% and analysis -- the slower half -- showed no number
                            at all. Analysis now reports its own progress from each frame's
                            timestamp against the length of the take (see
                            use-av-body-tracking's onAnalysisProgress), so both waits are
                            visible and the athlete can see which one they are in. */}
                        <ProcessingPhaseBar
                          label={t("Processing")}
                          percent={analysisProgress[set.setNumber]}
                          // Analysis is finished the moment the upload starts reporting: the
                          // two run concurrently, but a save cannot begin before the blob
                          // exists. Without this the analysis bar would sit at its last frame's
                          // 99% for the whole upload.
                          done={processingProgress[set.setNumber] != null}
                        />
                        <ProcessingPhaseBar label={t("Saving")} percent={processingProgress[set.setNumber]} done={false} />
                      </span>
                    )}
                    {item.trackingLevel !== "none" && cameraAllowed && !user?.trackingOptOut && !processingSets.has(set.setNumber) && (
                      <button
                        type="button"
                        disabled={weightMissingForTracking}
                        onClick={() => startTracking(set.setNumber)}
                        // Recording a new set while a DIFFERENT set's analysis is still running
                        // in the background is intentionally allowed, not guarded -- recording
                        // is hardware video encoding, a different chip from the Neural Engine/
                        // GPU work Vision analysis does, and AvBodyTrackingPlugin's own
                        // analysisQueue already serializes analysis calls onto one queue
                        // natively (a second analyzeRecording request while one is in flight
                        // just waits its turn, never runs concurrently) -- so there's nothing
                        // for a client-side lock to protect here that isn't already handled.
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          weightMissingForTracking
                            ? "cursor-not-allowed border-border text-muted-foreground opacity-60"
                            : tracked
                              ? "border-success/40 bg-success/10 text-success"
                              : "border-primary/40 text-primary hover:bg-primary/10",
                        )}
                      >
                        <Camera className="h-3 w-3" />
                        {weightMissingForTracking
                          ? // Says what to do, not just that it is off. A greyed control with
                            // its usual label reads as broken.
                            t("Enter {unit} to record", { unit })
                          : tracked
                          ? sidePrefix + (item.trackingLevel === "jump" && set.jumpHeightCm != null
                            ? t("{height} jump — retake", { height: formatDistanceCm(set.jumpHeightCm, distanceUnit) })
                            : item.trackingLevel === "full" && set.meanVelocityMps != null
                              ? // Average (mean concentric) velocity, not peak -- this is the
                                // number VBT athletes actually train against (e.g. "stay above
                                // 0.5 m/s"), and it's the first thing shown back to them after
                                // a tracked set, right here on the set row.
                                // Scott, 2026-12-28: the athlete picks average or peak, and
                                // the choice follows them to every other exercise.
                                speedToShow(speedView, set)?.view === "peak"
                                  ? t("{speed} m/s peak — retake", { speed: speedToShow(speedView, set)!.speed })
                                  : t("{speed} m/s avg — retake", { speed: set.meanVelocityMps })
                              : t("Path {cm} cm — retake", { cm: set.barPathDeviationCm }))
                          : filmSide
                            ? t(filmSide)
                          : item.trackingLevel === "jump"
                            ? t("Track this jump")
                            : mergedTracking
                              ? t("Record & Analyze")
                              : t("Track this set")}
                      </button>
                    )}
                    {/* When trackingLevel also applies, the button above already
                        records the video (see BarTrackerDialog's recordVideo
                        prop below) -- a second, separate video button here
                        would just be the same set recorded twice. */}
                    {/* One button, two jobs, and only one of them needs the camera. An
                        already-recorded clip is PREVIEWED here, and that must stay available to
                        everybody: the video exists, it is theirs, and hiding it would take away
                        something they already have rather than gate something they have not
                        bought. Starting a NEW recording is the gated half -- it ends at
                        /api/athlete/form-video, which answers 402 without the entitlement. */}
                    {videoRequired &&
                      !mergedTracking &&
                      (set.formCheckVideoUrl || (cameraAllowed && !user?.trackingOptOut)) && (
                      <button
                        type="button"
                        onClick={() =>
                          set.formCheckVideoUrl
                            ? setPreviewSetNumber(set.setNumber)
                            : setRecordingSetNumber(set.setNumber)
                        }
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          set.formCheckVideoUrl
                            ? "border-success/40 bg-success/10 text-success"
                            : "border-primary/40 text-primary hover:bg-primary/10",
                        )}
                      >
                        <Video className="h-3 w-3" />
                        {set.formCheckVideoUrl
                          ? sidePrefix + (set.formCheckFlag === "best"
                            ? t("Best set video")
                            : set.formCheckFlag === "worst"
                              ? t("Worst set video")
                              : t("View video"))
                          : filmSide ? t(filmSide) : t("Record & Analyze")}
                      </button>
                    )}
                    {mergedTracking && set.formCheckVideoUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewSetNumber(set.setNumber)}
                        className="flex items-center gap-1.5 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success"
                      >
                        <Video className="h-3 w-3" />
                        {sidePrefix}
                        {set.formCheckFlag === "best"
                          ? t("Best set video")
                          : set.formCheckFlag === "worst"
                            ? t("Worst set video")
                            : t("View video")}
                      </button>
                    )}
                    {usesPlateCalc && (
                      <button
                        type="button"
                        onClick={() => setPlateCalcOpen(true)}
                        className="flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                      >
                        <Dumbbell className="h-3 w-3" />
                        {t("Plate Calculator")}
                      </button>
                    )}
                  </div>
                )}
                {set.formFaults && set.formFaults.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1 pl-9">
                    {set.formFaults.map((f) => (
                      <Badge key={f.code} variant="secondary" className="text-[9px] font-normal">
                        {f.label}
                      </Badge>
                    ))}
                  </div>
                )}
                {/* Trust score is computed for every tracked set (see
                    computeRepTrustScores) but was never surfaced anywhere --
                    only worth showing when it's actually flagging something,
                    same "don't nag about a clean set" restraint formFaults
                    above already follows. Low beats medium for the summary
                    line's wording (a single "shaky" rep still deserves the
                    stronger phrasing even among otherwise-solid ones); the
                    per-rep chips below carry the detail either way. */}
                {set.trustScores && set.trustScores.some((t) => t.label !== "high") && (
                  <div
                    className="mt-1 flex items-center gap-1 pl-9 text-[9px] text-amber-500"
                    title={set.trustScores
                      .filter((t) => t.label !== "high")
                      .map((t) => `Rep ${t.repNumber}: ${t.notes.join("; ")}`)
                      .join(" · ")}
                  >
                    <ShieldAlert className="h-3 w-3 shrink-0" />
                    <span>
                      {set.trustScores.some((t) => t.label === "low")
                        ? t("Tracking was shaky on at least one rep, take those numbers with a grain of salt")
                        : t("Tracking mostly solid, a couple reps less certain")}
                    </span>
                  </div>
                )}
                {(item.trackingLevel === "full" || item.trackingLevel === "jump") && speedToShow(speedView, set) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-9 text-[10px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Speed shown")}</span>
                    <span className="inline-flex overflow-hidden rounded-full border" role="group" aria-label={t("Show average or peak speed")}>
                      {(["avg", "peak"] as const).map((view) => (
                        <button
                          key={view}
                          type="button"
                          aria-pressed={speedView === view}
                          onClick={() => setSpeedView(view)}
                          data-testid={`button-speed-view-${view}-${item.key}-${set.setNumber}`}
                          className={cn(
                            "min-h-7 px-2.5 py-1 font-semibold uppercase tracking-wide",
                            speedView === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
                          )}
                        >
                          {view === "avg" ? t("Average") : t("Peak")}
                        </button>
                      ))}
                    </span>
                    {item.trackingLevel === "jump" && (
                      <span className="rounded bg-secondary px-1.5 py-0.5" data-testid={`text-jump-speed-${item.key}-${set.setNumber}`}>
                        {speedToShow(speedView, set)!.view === "peak"
                          ? t("{speed} m/s peak", { speed: speedToShow(speedView, set)!.speed })
                          : t("{speed} m/s avg", { speed: speedToShow(speedView, set)!.speed })}
                      </span>
                    )}
                  </div>
                )}
                {set.repBreakdown && set.repBreakdown.length > 1 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[9px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Rep by rep")}</span>
                    {set.repBreakdown.map((r) => {
                      const trust = set.trustScores?.find((t) => t.repNumber === r.repNumber);
                      return (
                        <span
                          key={r.repNumber}
                          className={cn(
                            "rounded px-1.5 py-0.5",
                            trust?.label === "low"
                              ? "bg-destructive/15 text-destructive"
                              : trust?.label === "medium"
                                ? "bg-amber-500/15 text-amber-600"
                                : "bg-secondary",
                          )}
                          title={trust?.notes.join("; ")}
                        >
                          {item.trackingLevel === "full" ? `${speedToShow(speedView, r)?.speed ?? r.peakVelocityMps} m/s` : `#${r.repNumber}`}
                          {r.depthDeg != null ? ` · ${r.depthDeg}°` : ""}
                        </span>
                      );
                    })}
                  </div>
                )}
                {/* One jump is still a jump: a set that found a single rep used to show the headline
                    and no chip, which read as "measured nothing" (Scott, 2026-09-28, a hands-on-hips
                    CMJ set). The chip carries the takeoff velocity and the doubt flag the headline
                    cannot. */}
                {set.jumpBreakdown && set.jumpBreakdown.length >= 1 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[9px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Jump by jump")}</span>
                    {set.jumpBreakdown.map((j) => (
                      <span
                        key={j.repNumber}
                        className={cn(
                          "rounded px-1.5 py-0.5",
                          j.likelyTrackingGlitch ? "bg-amber-500/15 text-amber-500" : "bg-secondary",
                        )}
                        title={
                          j.likelyTrackingGlitch
                            ? t("Way off from this set's other jumps, likely a tracking glitch")
                            : undefined
                        }
                      >
                        {formatDistanceCm(j.jumpHeightCm, distanceUnit)}
                        {j.takeoffVelocityMps != null ? t(" · {speed} m/s takeoff", { speed: j.takeoffVelocityMps }) : ""}
                        {j.groundContactSeconds != null ? t(" · {seconds}s on the ground", { seconds: j.groundContactSeconds }) : ""}
                      </span>
                    ))}
                  </div>
                )}
                {(set.swingSeparationDeg != null || set.swingTempoRatio != null) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[9px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Swing")}</span>
                    {set.swingSeparationDeg != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("X-Factor {degrees}°", { degrees: Math.abs(set.swingSeparationDeg) })}
                      </span>
                    )}
                    {set.swingTempoRatio != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("Tempo {ratio}:1", { ratio: set.swingTempoRatio })}
                      </span>
                    )}
                    {set.swingHeadSwayCm != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("Head sway {cm}cm", { cm: set.swingHeadSwayCm })}
                      </span>
                    )}
                    {set.swingTrustScore && set.swingTrustScore.label !== "high" && (
                      <span
                        className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-500"
                        title={set.swingTrustScore.notes.join("; ")}
                      >
                        <ShieldAlert className="h-3 w-3 shrink-0" />
                        {t("Cross-check uncertain")}
                      </span>
                    )}
                  </div>
                )}
                {(set.medBallPeakSpeedMps != null || set.medBallReleaseHeightCm != null) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[9px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Throw")}</span>
                    {set.medBallRepBreakdown.length > 1 ? (
                      // One number per detected throw, not one blended number for the whole
                      // take -- "if i do 10 reps, it only shows one average m/s not 10
                      // averages, which is wrong."
                      set.medBallRepBreakdown.map((rep) => (
                        <span key={rep.repNumber} className="rounded bg-secondary px-1.5 py-0.5">
                          #{rep.repNumber} {rep.peakSpeedMps} m/s
                        </span>
                      ))
                    ) : set.medBallPeakSpeedMps != null ? (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("Peak speed {speed} m/s", { speed: set.medBallPeakSpeedMps })}
                      </span>
                    ) : null}
                    {set.medBallReleaseHeightCm != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("Release {cm}cm", { cm: set.medBallReleaseHeightCm })}
                      </span>
                    )}
                    {set.medBallTrustScore && set.medBallTrustScore.label !== "high" && (
                      <span
                        className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-500"
                        title={set.medBallTrustScore.notes.join("; ")}
                      >
                        <ShieldAlert className="h-3 w-3 shrink-0" />
                        {t("Cross-check uncertain")}
                      </span>
                    )}
                  </div>
                )}
                {(set.kbSwingPeakSpeedMps != null || set.kbSwingPeakHeightCm != null) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[9px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Swing")}</span>
                    {set.kbSwingPeakSpeedMps != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("Peak speed {speed} m/s", { speed: set.kbSwingPeakSpeedMps })}
                      </span>
                    )}
                    {set.kbSwingPeakHeightCm != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {t("Height {cm}cm", { cm: set.kbSwingPeakHeightCm })}
                      </span>
                    )}
                    {set.kbSwingTrustScore && set.kbSwingTrustScore.label !== "high" && (
                      <span
                        className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-500"
                        title={set.kbSwingTrustScore.notes.join("; ")}
                      >
                        <ShieldAlert className="h-3 w-3 shrink-0" />
                        {t("Cross-check uncertain")}
                      </span>
                    )}
                  </div>
                )}
                {set.horizontalLoadElapsedSeconds != null && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 pl-9 text-[9px] text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wide">{t("Load")}</span>
                    <span className="rounded bg-secondary px-1.5 py-0.5">
                      {set.horizontalLoadElapsedSeconds}s
                    </span>
                    {set.horizontalLoadDistanceYards != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {set.horizontalLoadDistanceYards}yd
                      </span>
                    )}
                    {set.horizontalLoadAvgSpeedYardsPerSec != null && (
                      <span className="rounded bg-secondary px-1.5 py-0.5">
                        {set.horizontalLoadAvgSpeedYardsPerSec} yd/s
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {item.trackingLevel !== "none" &&
        (() => {
          const trackedRow = item.sets.find((s) => s.setNumber === trackingSet);
          const trackedWeight = trackedRow ? parseFloat(trackedRow.weight) : NaN;
          const loadKg =
            item.materials.usesWeight && !Number.isNaN(trackedWeight)
              ? toKg(trackedWeight, unit)
              : undefined;

          function handleTrackerCapture(
            metrics: RepMetrics | JumpSetMetrics,
            videoUrl?: string,
            explicitSetNumber?: number,
            skeletonFrames?: PoseFrame[] | null,
          ) {
            // AvBarTrackerDialog now closes (and returns `trackingSet` to null) before its
            // background analysis finishes, so it always passes its own captured setNumber
            // explicitly rather than relying on this closure's live `trackingSet` -- see that
            // dialog's own prop comment. Every other tracker dialog still only reads the live
            // value here, unchanged from before.
            const targetSetNumber = explicitSetNumber ?? trackingSet;
            if (targetSetNumber == null) return;
            // THE CLIP'S FOLLOW-UP CALL. Same metrics object as a take already applied: attach the
            // video to it, and only while it is still this set's latest take. Nothing else is
            // re-applied, so the follow-up never re-sends the take's frames or re-runs a form check
            // on numbers that already landed.
            const latestTake = latestTakeBySetRef.current.get(targetSetNumber);
            if (videoUrl && latestTake === metrics) {
              onUpdateSet(targetSetNumber, { formCheckVideoUrl: videoUrl }, { immediate: true });
              if (videoRequired) submitFormCheck(targetSetNumber, videoUrl);
              return;
            }
            if (videoUrl && latestTake !== undefined && latestTake !== metrics && appliedTakesRef.current.has(metrics)) {
              // A retake replaced this take while its clip was uploading. The retake stays.
              return;
            }
            latestTakeBySetRef.current.set(targetSetNumber, metrics);
            appliedTakesRef.current.add(metrics);
            const videoPatch = videoUrl ? { formCheckVideoUrl: videoUrl } : {};

            // A re-take whose numbers were WITHHELD must not erase a previous take's good ones.
            //
            // When calibration is refused, or no clean read was possible, the tracker dialogs
            // still call back -- with an all-zero metrics object, because the clip is worth
            // uploading for the coach even when the numbers are not trustworthy. updateSet
            // merges the patch with { ...s, ...patch }, so those zeros land on top of whatever
            // the set already held. Re-recording a set that already tracked cleanly, and
            // catching a bad camera angle on the retry, silently replaced real numbers with
            // nothing. There is no undo.
            //
            // Deliberately narrow: this ONLY declines to overwrite when the incoming take has
            // no reps at all AND the set already has some. Replacing a good take with another
            // good take is a thing athletes legitimately want, and still works. The new video
            // and the new diagnostics are attached either way -- the coach should see the
            // retry, and the diagnostics are how anyone finds out why it failed.
            // Both RepMetrics and JumpSetMetrics carry repBreakdown, so this needs no branch.
            const incomingRepCount = metrics.repBreakdown.length;
            const existingSet = item.sets.find((s) => s.setNumber === targetSetNumber);
            const existingRepCount = existingSet?.repBreakdown?.length ?? existingSet?.jumpBreakdown?.length ?? 0;
            // A RETAKE REPLACES THE SET. NUMBERS AND VIDEO, TOGETHER, ALWAYS.
            //
            // This used to KEEP the old numbers when a retake produced no reps, while the new
            // video uploaded regardless -- so the set ended up showing one take's numbers beside
            // a different take's video, with a toast as the only hint. Scott, 2026-09-22: "it
            // automatically recorded over, so I just tested with nothing to show for it." He is
            // right that it is worse than losing the retake: two halves that describe different
            // lifts cannot be told apart later by anyone.
            //
            // The keep was already recorded here as a compromise that "preserves a BAD one" --
            // a set whose numbers came from a calibration since proven wrong became
            // un-clearable, because every retake refused and every refusal kept. Pressing record
            // again is the athlete saying "use this one", and under the camera invariant a take
            // that measured badly still writes its numbers and its diagnostics rather than
            // nothing. So there is no case left where keeping the old numbers is the right
            // answer, and the "Clear old numbers" escape hatch it needed goes with it.
            void incomingRepCount;
            void existingRepCount;
            if ("bestJumpHeightCm" in metrics) {
              // A box jump's flight time is cut short by landing on the
              // elevated box, not the ground -- jumpHeightCm's flight-time
              // formula assumes a symmetric ground-to-ground arc, so it
              // systematically understates a box jump's real height, worse
              // the taller the box. peakHeightCm has no such assumption --
              // it's a direct read of how far the ankle rose above its own
              // pre-jump position, not inferred from timing -- so this
              // substitutes it in under the same "jumpHeightCm" field name
              // for any box-jump exercise, automatically. Every downstream
              // consumer (PR badges, coach analytics, history) reads that
              // one field name unchanged; nowhere else needs to know this
              // was a box jump.
              const repBreakdown = item.materials.usesBox
                ? metrics.repBreakdown.map((r) => ({ ...r, jumpHeightCm: r.peakHeightCm }))
                : metrics.repBreakdown;
              /* BUILD 621'S FIX NEVER REACHED THE ATHLETE'S SCREEN, BECAUSE THIS LINE
               * RECOMPUTED THE HEADLINE AND IGNORED THE FLAG.
               *
               * A 61cm box jump reported 238.4cm on 2026-10-05. Its seven reps were
               * [70.6, 71.5, 2.4, 71.7, 70.3, 67.5, 265.5] -- five within 1.6cm of each other
               * and two measured from a baseline that had walked off. BOTH were already
               * flagged by outlierAgainstSet, and build 621 added repsForSetBest so the set
               * read 61.1cm instead of the worst rep it had.
               *
               * That fix protects `metrics.bestJumpHeightCm` -- which this expression consults
               * ONLY when repBreakdown is empty. On the path every real box jump takes, the
               * page threw it away and took a bare Math.max over every rep, flagged ones
               * included. So the number the athlete saw, the PR badge and the history row were
               * all still the 2026-10-05 number.
               *
               * CLAUDE.md names this exact search: "the next place to look for it is any other
               * set-level Math.max over reps." This was it, one page away from the fix.
               *
               * Rule #1 is kept by repsForSetBest itself: when every rep is flagged there is
               * nothing to prefer and it falls back to all of them, so a number always comes
               * out, and every rep keeps its row and its flag either way. */
              const jumpHeightCm =
                repBreakdown.length > 0
                  ? Math.max(
                      ...repsForSetBest(
                        repBreakdown,
                        repBreakdown.map((r) => r.likelyTrackingGlitch),
                      ).map((r) => r.jumpHeightCm),
                    )
                  : metrics.bestJumpHeightCm;
              onUpdateSet(
                targetSetNumber,
                {
                  jumpHeightCm,
                  // The hip's drive peak and the sensor's-window mean (JumpSetMetrics.hipDrive*
                  // and hipRiseToApexMeanVelocityMps), in the same columns a bar set's velocities
                  // use, so a jump's export carries the number the OVR on the hip reports. The
                  // mean is the rise from the dip bottom to the hip's apex over that time (round
                  // ten, 2026-11-05); the drive-to-takeoff mean stands in only when no rep's hip
                  // trace reached an apex. Null when no rep had a countermovement, as before.
                  peakVelocityMps: metrics.hipDrivePeakVelocityMps ?? null,
                  meanVelocityMps: metrics.hipRiseToApexMeanVelocityMps ?? metrics.hipDriveMeanVelocityMps ?? null,
                  jumpDistanceCm: metrics.bestHorizontalDistanceCm,
                  groundContactSeconds: metrics.avgGroundContactSeconds,
                  reactiveStrengthIndex: metrics.reactiveStrengthIndex,
                  jumpBreakdown: repBreakdown,
                  barPathTrace: metrics.pathTrace,
                  formFaults: metrics.formFaults,
                  captureDeviceInfo: metrics.captureDeviceInfo ?? null,
                  trackingDiagnostics: metrics.trackingDiagnostics ?? null,
                  skeletonFrames: skeletonFrames ?? null,
                  ...videoPatch,
                },
                // A tracked capture is expensive to redo -- save it the
                // instant it lands rather than risk losing it to a
                // force-close inside the normal autosave debounce window.
                { immediate: true },
              );
            } else {
              onUpdateSet(
                targetSetNumber,
                {
                  peakVelocityMps: metrics.peakVelocityMps,
                  meanVelocityMps: metrics.meanVelocityMps,
                  concentricSeconds: metrics.concentricSeconds,
                  eccentricSeconds: metrics.eccentricSeconds,
                  barPathDeviationCm: metrics.barPathDeviationCm,
                  barPathTrace: metrics.barPathTrace,
                  formFaults: metrics.formFaults,
                  repBreakdown: metrics.repBreakdown,
                  armPathTrace: metrics.armPathTrace ?? null,
                  peakPowerWatts: metrics.peakPowerWatts,
                  meanPowerWatts: metrics.meanPowerWatts,
                  eccentricMeanVelocityMps: metrics.eccentricMeanVelocityMps,
                  romCm: metrics.romCm,
                  meanEai: metrics.meanEai,
                  velocityLossPercent: metrics.velocityLossPercent,
                  legDriveAsymmetry: metrics.legDriveAsymmetry ?? null,
                  armDriveAsymmetry: metrics.armDriveAsymmetry ?? null,
                  trustScores: metrics.trustScores ?? null,
                  captureDeviceInfo: metrics.captureDeviceInfo ?? null,
                  trackingDiagnostics: metrics.trackingDiagnostics ?? null,
                  skeletonFrames: skeletonFrames ?? null,
                  ...videoPatch,
                },
                { immediate: true },
              );
            }
            // Same downstream handling FormVideoRecorderDialog's onSaved
            // does below -- a merged capture's video is just as much a
            // real form-check clip as a standalone one. Only when the row asked for a form
            // check: a clip kept for the athlete's own replay is not a review request.
            if (videoUrl && videoRequired) {
              submitFormCheck(targetSetNumber, videoUrl);
            }
          }

          // Separate from handleTrackerCapture above -- golf/baseball swing
          // metrics (SwingSetMetrics) don't fit the RepMetrics/
          // JumpSetMetrics union that function already narrows between,
          // and reusing that narrowing here would mean widening it across
          // every other call site that pattern-matches on it instead.
          function handleSwingCapture(metrics: AvSwingSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null, forSetNumber?: number) {
            // THE SET THE TAKE WAS FILMED FOR, not whatever is selected now. These dialogs close
            // the camera the moment the recorder stops, which clears trackingSet, so the old
            // `if (trackingSet == null) return` would have thrown the capture away in silence.
            // The dialog pins the number at stop and hands it back here.
            const targetSet = forSetNumber ?? trackingSet;
            if (targetSet == null) return;
                        const videoPatch = videoUrl ? { formCheckVideoUrl: videoUrl } : {};
            onUpdateSet(
              targetSet,
              {
                swingSeparationDeg: metrics.peakSeparationDeg,
                swingTempoRatio: metrics.tempoRatio,
                swingBackswingMs: metrics.backswingMs,
                swingDownswingMs: metrics.downswingMs,
                swingHeadSwayCm: metrics.headSwayCm,
                swingTrustScore: metrics.trust,
                captureDeviceInfo: metrics.captureDeviceInfo,
                trackingDiagnostics: metrics.trackingDiagnostics ?? null,
                skeletonFrames: skeletonFrames ?? null,
                ...videoPatch,
              },
              { immediate: true },
            );
            if (videoUrl && videoRequired) {
              submitFormCheck(targetSet, videoUrl);
            }
          }

          // Separate from handleTrackerCapture above, same reasoning as handleSwingCapture --
          // MedballSetMetrics doesn't fit the RepMetrics/JumpSetMetrics union either.
          function handleMedballCapture(metrics: MedballSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null, forSetNumber?: number) {
            // THE SET THE TAKE WAS FILMED FOR, not whatever is selected now. These dialogs close
            // the camera the moment the recorder stops, which clears trackingSet, so the old
            // `if (trackingSet == null) return` would have thrown the capture away in silence.
            // The dialog pins the number at stop and hands it back here.
            const targetSet = forSetNumber ?? trackingSet;
            if (targetSet == null) return;
                        const videoPatch = videoUrl ? { formCheckVideoUrl: videoUrl } : {};
            onUpdateSet(
              targetSet,
              {
                medBallPeakSpeedMps: metrics.peakSpeedMps,
                medBallReleaseHeightCm: metrics.releaseHeightCm,
                medBallTrustScore: metrics.trust,
                medBallRepBreakdown: metrics.repBreakdown,
                captureDeviceInfo: metrics.captureDeviceInfo,
                trackingDiagnostics: metrics.trackingDiagnostics ?? null,
                skeletonFrames: skeletonFrames ?? null,
                ...videoPatch,
              },
              { immediate: true },
            );
            if (videoUrl && videoRequired) {
              submitFormCheck(targetSet, videoUrl);
            }
          }

          // Separate from handleTrackerCapture above, same reasoning as handleSwingCapture --
          // KbSwingSetMetrics doesn't fit the RepMetrics/JumpSetMetrics union either.
          function handleKbSwingCapture(metrics: KbSwingSetMetrics, videoUrl?: string, skeletonFrames?: PoseFrame[] | null, forSetNumber?: number) {
            // THE SET THE TAKE WAS FILMED FOR, not whatever is selected now. These dialogs close
            // the camera the moment the recorder stops, which clears trackingSet, so the old
            // `if (trackingSet == null) return` would have thrown the capture away in silence.
            // The dialog pins the number at stop and hands it back here.
            const targetSet = forSetNumber ?? trackingSet;
            if (targetSet == null) return;
                        const videoPatch = videoUrl ? { formCheckVideoUrl: videoUrl } : {};
            onUpdateSet(
              targetSet,
              {
                kbSwingPeakSpeedMps: metrics.peakSpeedMps,
                kbSwingPeakHeightCm: metrics.peakHeightCm,
                kbSwingTrustScore: metrics.trust,
                captureDeviceInfo: metrics.captureDeviceInfo,
                trackingDiagnostics: metrics.trackingDiagnostics ?? null,
                skeletonFrames: skeletonFrames ?? null,
                ...videoPatch,
              },
              { immediate: true },
            );
            if (videoUrl && videoRequired) {
              submitFormCheck(targetSet, videoUrl);
            }
          }

          function handleHorizontalLoadCapture(
            metrics: HorizontalLoadSetMetrics | null,
            videoUrl?: string,
            skeletonFrames?: PoseFrame[] | null,
            failureDiagnostics?: TrackingDiagnostics | null,
          ) {
            if (trackingSet == null) return;
            const videoPatch = videoUrl ? { formCheckVideoUrl: videoUrl } : {};
            onUpdateSet(
              trackingSet,
              {
                horizontalLoadElapsedSeconds: metrics?.elapsedSeconds ?? null,
                horizontalLoadDistanceYards: metrics?.distanceYards ?? null,
                horizontalLoadAvgSpeedYardsPerSec: metrics?.avgSpeedYardsPerSec ?? null,
                captureDeviceInfo: metrics?.captureDeviceInfo ?? null,
                // BUILT BY BOTH SLED DIALOGS AND DROPPED HERE. av-horizontal-load and its web
                // sibling each assemble a blob -- the sampling measure, and declareObjectSystem
                // saying in words that this mode HAS no object witness, which is the whole point
                // of Rule #5's "record explicitly that it has none, so overwatch's silence is a
                // recorded fact and not an absence". This handler was the only one of the five
                // capture handlers on this page that never mapped the key, so all of it was
                // thrown away between the dialog and the server and both sled modes have
                // appeared in every export with no diagnostics at all.
                // A take with no metrics still carries WHY (the sled's failed-analysis row).
                trackingDiagnostics: metrics?.trackingDiagnostics ?? failureDiagnostics ?? null,
                skeletonFrames: skeletonFrames ?? null,
                ...videoPatch,
              },
              { immediate: true },
            );
            if (videoUrl && videoRequired) {
              submitFormCheck(trackingSet, videoUrl);
            }
          }

          if (item.trackingLevel === "kb_swing" || item.trackingLevel === "horizontal_load") {
            // Both platforms now have a real tracking pipeline for these -- AVFoundation +
            // Vision on iOS, MediaPipe on Android/web (kb-swing-tracker-dialog.tsx/
            // horizontal-load-tracker-dialog.tsx, deliberately separate implementations from
            // their iOS twins, same "same style, independently tunable" pattern this pass's
            // other Android ports already established). No more FormVideoRecorderDialog
            // fallback for either -- that only ever covered the gap before these existed.
            if (isAvPreviewPlatform()) {
              if (item.trackingLevel === "kb_swing") {
                return (
                  <AvKbSwingTrackerDialog
                    exerciseName={item.exerciseName}
                    targetReps={parseTargetReps(item.prescribedReps)}
                    open={trackingSet !== null}
                    onOpenChange={(open) => !open && setTrackingSet(null)}
                    heightIn={user?.heightIn}
                    recordVideo={mergedTracking}
                    setNumber={trackingSet ?? -1}
                    onAnalysisStarted={(setNumber) => {
                    setTrackingSet(null);
                    setProcessingSets((prev) => new Set(prev).add(setNumber));
                    }}
                    onProcessingSettled={(setNumber) => {
                    setProcessingSets((prev) => {
                    if (!prev.has(setNumber)) return prev;
                    const next = new Set(prev);
                    next.delete(setNumber);
                    return next;
                    });
                    }}
                    onCapture={handleKbSwingCapture}
                    movementProfile={activeMovementProfile}
                    videoContext={videoContextFor(trackingSet)}
                  />
                );
              }
              return (
                <AvHorizontalLoadTrackerDialog
                  exerciseName={item.exerciseName}
                  open={trackingSet !== null}
                  onOpenChange={(open) => !open && setTrackingSet(null)}
                  recordVideo={mergedTracking}
                  onCapture={handleHorizontalLoadCapture}
                  movementProfile={activeMovementProfile}
                  videoContext={videoContextFor(trackingSet)}
                  heightIn={user?.heightIn}
                />
              );
            }
            if (item.trackingLevel === "kb_swing") {
              return (
                <KbSwingTrackerDialog
                  exerciseName={item.exerciseName}
                  open={trackingSet !== null}
                  onOpenChange={(open) => !open && setTrackingSet(null)}
                  recordVideo={mergedTracking}
                  onCapture={handleKbSwingCapture}
                  movementProfile={activeMovementProfile}
                  videoContext={videoContextFor(trackingSet)}
                />
              );
            }
            return (
              <HorizontalLoadTrackerDialog
                exerciseName={item.exerciseName}
                open={trackingSet !== null}
                onOpenChange={(open) => !open && setTrackingSet(null)}
                recordVideo={mergedTracking}
                onCapture={handleHorizontalLoadCapture}
                movementProfile={activeMovementProfile}
                videoContext={videoContextFor(trackingSet)}
              />
            );
          }

          if (item.trackingLevel === "med_ball") {
            // AVFoundation + Vision on iOS, MediaPipe on Android/web
            // (medball-tracker-dialog.tsx, a deliberately separate implementation) -- no more
            // FormVideoRecorderDialog fallback, same reasoning as kb_swing/horizontal_load above.
            if (isAvPreviewPlatform()) {
              return (
                <AvMedballTrackerDialog
                  exerciseName={item.exerciseName}
                  open={trackingSet !== null}
                  onOpenChange={(open) => !open && setTrackingSet(null)}
                  heightIn={user?.heightIn}
                  recordVideo={mergedTracking}
                  setNumber={trackingSet ?? -1}
                  onAnalysisStarted={(setNumber) => {
                  setTrackingSet(null);
                  setProcessingSets((prev) => new Set(prev).add(setNumber));
                  }}
                  onProcessingSettled={(setNumber) => {
                  setProcessingSets((prev) => {
                  if (!prev.has(setNumber)) return prev;
                  const next = new Set(prev);
                  next.delete(setNumber);
                  return next;
                  });
                  }}
                  onCapture={handleMedballCapture}
                  movementProfile={activeMovementProfile}
                  videoContext={videoContextFor(trackingSet)}
                />
              );
            }
            return (
              <MedballTrackerDialog
                exerciseName={item.exerciseName}
                open={trackingSet !== null}
                onOpenChange={(open) => !open && setTrackingSet(null)}
                recordVideo={mergedTracking}
                onCapture={handleMedballCapture}
                movementProfile={activeMovementProfile}
                videoContext={videoContextFor(trackingSet)}
              />
            );
          }

          if (item.trackingLevel === "golf_swing" || item.trackingLevel === "baseball_swing") {
            // AVFoundation + Vision pipeline (see AvBodyTrackingPlugin.swift's file comment)
            // is the only iOS path now. ArSwingTrackerDialog and the ARKit plugin
            // underneath were kept as a dead-code fallback for one release and then
            // DELETED outright in d6447bd -- there is no ARKit path left to fall back to.
            if (isAvPreviewPlatform()) {
              return (
                <AvSwingTrackerDialog
                  exerciseName={item.exerciseName}
                  open={trackingSet !== null}
                  onOpenChange={(open) => !open && setTrackingSet(null)}
                  sport={item.trackingLevel === "golf_swing" ? "golf" : "baseball"}
                  heightIn={user?.heightIn}
                  recordVideo={mergedTracking}
                  setNumber={trackingSet ?? -1}
                  onAnalysisStarted={(setNumber) => {
                  setTrackingSet(null);
                  setProcessingSets((prev) => new Set(prev).add(setNumber));
                  }}
                  onProcessingSettled={(setNumber) => {
                  setProcessingSets((prev) => {
                  if (!prev.has(setNumber)) return prev;
                  const next = new Set(prev);
                  next.delete(setNumber);
                  return next;
                  });
                  }}
                  onCapture={handleSwingCapture}
                  movementProfile={activeMovementProfile}
                  videoContext={videoContextFor(trackingSet)}
                />
              );
            }
            // MediaPipe's own rotation/tempo tracking -- see swing-tracker-dialog.tsx's own
            // file comment for how this differs from the AV pipeline above (own scoring-math
            // fork in android-swing-tracking.ts, no athlete-height calibration needed, frames
            // already collected live by the time recording stops).
            return (
              <SwingTrackerDialog
                exerciseName={item.exerciseName}
                open={trackingSet !== null}
                onOpenChange={(open) => !open && setTrackingSet(null)}
                sport={item.trackingLevel === "golf_swing" ? "golf" : "baseball"}
                recordVideo={mergedTracking}
                onCapture={handleSwingCapture}
                movementProfile={activeMovementProfile}
                videoContext={videoContextFor(trackingSet)}
              />
            );
          }

          // AVFoundation + Vision pipeline (see AvBodyTrackingPlugin.swift's file comment) is
          // the only iOS path for jump mode now. ArJumpTrackerDialog and the ARKit plugin
          // underneath were kept as a dead-code fallback for one release and then DELETED
          // outright in d6447bd -- there is no ARKit path left to fall back to. Every other mode, and jump
          // mode on anything that isn't native iOS, keeps using the existing MediaPipe-based
          // dialog unchanged.
          if (isAvPreviewPlatform() && item.trackingLevel === "jump") {
            return (
              <AvJumpTrackerDialog
                exerciseName={item.exerciseName}
                targetReps={parseTargetReps(item.prescribedReps)}
                bodyModel={(user as { bodyModel?: any })?.bodyModel ?? null}
                open={trackingSet !== null}
                onOpenChange={(open) => !open && setTrackingSet(null)}
                heightIn={user?.heightIn}
                movementType={item.movementType}
                equipment={item.equipment}
                usesBox={item.materials.usesBox}
                // The box the athlete typed in, in inches. This is a real object of known size
                // in frame, and the only one a jump take has -- see the box-derived scale in
                // AvJumpTrackerDialog. Read off the set being filmed, falling back to the first,
                // since a box height is set per-set but rarely varies within one.
                boxHeightIn={boxHeightInchesFor(item, trackingSet)}
                recordVideo={mergedTracking}
                // trackingSet is guaranteed non-null while this dialog can meaningfully be
                // asked to stop -- same reasoning as AvBarTrackerDialog's own identical
                // setNumber prop comment; the -1 fallback only satisfies the required-number
                // type for the brief render where open is still false.
                setNumber={trackingSet ?? -1}
                onAnalysisStarted={(setNumber) => {
                  setTrackingSet(null);
                  setProcessingSets((prev) => new Set(prev).add(setNumber));
                }}
                onProcessingSettled={(setNumber) => {
                  setProcessingSets((prev) => {
                    if (!prev.has(setNumber)) return prev;
                    const next = new Set(prev);
                    next.delete(setNumber);
                    return next;
                  });
                  setProcessingProgress((prev) => {
                    if (!(setNumber in prev)) return prev;
                    const { [setNumber]: _removed, ...rest } = prev;
                    return rest;
                  });
                  // Both phases clear together -- a leftover analysis percentage would show up
                  // on the NEXT take of this set number as a bar already part-full.
                  setAnalysisProgress((prev) => {
                    if (!(setNumber in prev)) return prev;
                    const { [setNumber]: _removedAnalysis, ...rest } = prev;
                    return rest;
                  });
                }}
                onUploadProgress={(setNumber, percent) =>
                  setProcessingProgress((prev) => ({ ...prev, [setNumber]: percent }))
                }
                onAnalysisProgress={(setNumber, percent) =>
                  setAnalysisProgress((prev) => ({ ...prev, [setNumber]: percent }))
                }
                onCapture={handleTrackerCapture}
                videoContext={videoContextFor(trackingSet)}
                formFaultThresholds={activeMovementProfile}
                jumpHeightOutlierPercent={activeMovementProfile?.jumpHeightOutlierPercent}
              />
            );
          }

          // AVFoundation + Vision pipeline (see AvBodyTrackingPlugin.swift's file comment) is
          // the only iOS path for bar_path/full now. ArBarTrackerDialog and the ARKit plugin
          // underneath were kept as a dead-code fallback for one release and then DELETED
          // outright in d6447bd -- there is no ARKit path left to fall back to. See AvBarTrackerDialog's own
          // file comment for what's ported vs deliberately still MediaPipe-only.
          if (isAvPreviewPlatform() && (item.trackingLevel === "bar_path" || item.trackingLevel === "full")) {
            return (
              <AvBarTrackerDialog
                open={trackingSet !== null}
                onOpenChange={(open) => !open && setTrackingSet(null)}
                mode={item.trackingLevel}
                exerciseName={item.exerciseName}
                movementType={item.movementType}
                equipment={item.equipment}
                laterality={item.laterality}
                side={trackedRow?.side ?? null}
                heightIn={user?.heightIn}
                bodyModel={(user as { bodyModel?: any })?.bodyModel ?? null}
                targetReps={parseTargetReps(item.prescribedReps)}
                loadKg={loadKg}
                recordVideo={mergedTracking}
                // trackingSet is guaranteed non-null while this dialog can meaningfully be
                // asked to stop (open only becomes true once it's set) -- the -1 fallback is
                // just to satisfy the required-number prop type for the brief render where
                // open is still false.
                setNumber={trackingSet ?? -1}
                onAnalysisStarted={(setNumber) => {
                  setTrackingSet(null);
                  setProcessingSets((prev) => new Set(prev).add(setNumber));
                }}
                onProcessingSettled={(setNumber) => {
                  setProcessingSets((prev) => {
                    if (!prev.has(setNumber)) return prev;
                    const next = new Set(prev);
                    next.delete(setNumber);
                    return next;
                  });
                  setProcessingProgress((prev) => {
                    if (!(setNumber in prev)) return prev;
                    const { [setNumber]: _removed, ...rest } = prev;
                    return rest;
                  });
                  // Both phases clear together -- a leftover analysis percentage would show up
                  // on the NEXT take of this set number as a bar already part-full.
                  setAnalysisProgress((prev) => {
                    if (!(setNumber in prev)) return prev;
                    const { [setNumber]: _removedAnalysis, ...rest } = prev;
                    return rest;
                  });
                }}
                onUploadProgress={(setNumber, percent) =>
                  setProcessingProgress((prev) => ({ ...prev, [setNumber]: percent }))
                }
                onAnalysisProgress={(setNumber, percent) =>
                  setAnalysisProgress((prev) => ({ ...prev, [setNumber]: percent }))
                }
                onCapture={handleTrackerCapture}
                videoContext={videoContextFor(trackingSet)}
                formFaultThresholds={activeMovementProfile}
                positionScaleCorrection={activeMovementProfile?.positionScaleCorrection}
              />
            );
          }

          return (
            <BarTrackerDialog
              open={trackingSet !== null}
              onOpenChange={(open) => !open && setTrackingSet(null)}
              mode={item.trackingLevel}
              exerciseName={item.exerciseName}
              movementType={item.movementType}
              laterality={item.laterality}
              equipment={item.equipment}
              heightIn={user?.heightIn}
              targetReps={parseTargetReps(item.prescribedReps)}
              loadKg={loadKg}
              formFaultThresholds={activeMovementProfile}
              jumpHeightOutlierPercent={activeMovementProfile?.jumpHeightOutlierPercent}
              positionScaleCorrection={activeMovementProfile?.positionScaleCorrection}
              recordVideo={mergedTracking}
              onCapture={handleTrackerCapture}
              videoContext={videoContextFor(trackingSet)}
            />
          );
        })()}

      {videoRequired && !mergedTracking && (
        <FormVideoRecorderDialog
          open={recordingSetNumber !== null}
          onOpenChange={(open) => !open && setRecordingSetNumber(null)}
          videoContext={videoContextFor(recordingSetNumber)}
          onSaved={(url) => {
            if (recordingSetNumber == null) return;
            onUpdateSet(recordingSetNumber, { formCheckVideoUrl: url }, { immediate: true });
            submitFormCheck(recordingSetNumber, url);
            setRecordingSetNumber(null);
          }}
          onQueued={() => setRecordingSetNumber(null)}
        />
      )}

      {previewSet && previewSet.formCheckVideoUrl && (
        <SetVideoPreviewDialog
          open={previewSetNumber !== null}
          onOpenChange={(open) => !open && setPreviewSetNumber(null)}
          setNumber={previewSet.setNumber}
          videoUrl={previewSet.formCheckVideoUrl}
          flag={previewSet.formCheckFlag}
          onFlag={(flag) => handleFlagVideo(previewSet.setNumber, flag)}
          favorited={previewSet.videoFavorited}
          isPr={previewSet.isPr}
          onToggleFavorite={() =>
            onUpdateSet(previewSet.setNumber, { videoFavorited: !previewSet.videoFavorited }, { immediate: true })
          }
          // RETAKE GOES TO THE CAMERA THIS EXERCISE USES, AND ONLY FOR AN ACCOUNT THAT MAY FILM.
          // On a tracked exercise it set a state only the plain recorder reads, and that
          // recorder is not mounted there, so the button closed the preview and did nothing.
          onRetake={
            cameraAllowed && !user?.trackingOptOut
              ? () => {
                  const setNumber = previewSet.setNumber;
                  setPreviewSetNumber(null);
                  if (mergedTracking) startTracking(setNumber);
                  else setRecordingSetNumber(setNumber);
                }
              : undefined
          }
          onRemove={() => {
            // removeFormCheckVideo, not just a null url. A null url is what this screen also
            // sends for a set whose clip finished uploading after this state was built, and the
            // server can no longer tell those apart by the url alone -- so removing has to say
            // that it is removing. See the field's own comment in shared/schema.ts.
            onUpdateSet(previewSet.setNumber, {
              formCheckVideoUrl: null,
              removeFormCheckVideo: true,
              formCheckFlag: null,
              videoFavorited: false,
            });
            setPreviewSetNumber(null);
          }}
          skeletonFrames={previewSet.skeletonFrames}
          framesUrl={savedFramesUrl(previewSet.setNumber)}
          refreshVideoUrl={() => refreshSetVideoUrl(item.kind, item.refId, previewSet.setNumber)}
        />
      )}

      {flaggedSetVideos.length > 1 && (
        <SetVideoCompareDialog
          open={compareOpen}
          onOpenChange={setCompareOpen}
          sets={flaggedSetVideos}
          onFlag={handleFlagVideo}
        />
      )}

      <Dialog open={aiFeedback !== null} onOpenChange={(open) => !open && setAiFeedback(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              {t("AI Form Check: {name}", { name: t.exercise(item.exerciseName) })}
            </DialogTitle>
          </DialogHeader>
          <p className="whitespace-pre-wrap text-sm">{aiFeedback}</p>
          <p className="text-xs text-muted-foreground">
            {t("Saved to your AI Program Builder chat for this program too.")}
          </p>
          <DialogFooter>
            <Button onClick={() => setAiFeedback(null)}>{t("Got it")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={regressOpen} onOpenChange={setRegressOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingDown className="h-5 w-5 text-amber-500" />
              {t("Make {name} easier", { name: t.exercise(item.exerciseName) })}
            </DialogTitle>
            <DialogDescription>
              {t("Same movement, less of it, fewer sets or reps, or less load. Your coach sees that you asked, which is the point: training lighter for weeks without them knowing is the thing this avoids.")}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={regressNote}
            onChange={(e) => setRegressNote(e.target.value)}
            placeholder={t("Anything they should know? (optional)")}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRegressOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button onClick={() => regressMutation.mutate()} disabled={regressMutation.isPending}>
              {regressMutation.isPending ? t("Working it out…") : t("Scale it down")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={swapOpen} onOpenChange={setSwapOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RefreshCw className="h-5 w-5 text-primary" />
              {t("Swap {name}", { name: t.exercise(item.exerciseName) })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {[msg("No equipment today"), msg("Aggravates an injury"), msg("Too easy"), msg("Too hard")].map(
                (reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSwapReason(reason)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
                      swapReason === reason
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:border-primary/50 hover:text-primary",
                    )}
                  >
                    {t(reason)}
                  </button>
                ),
              )}
            </div>
            <Input
              value={swapNotes}
              onChange={(e) => setSwapNotes(e.target.value)}
              placeholder={t("Add any details (optional)")}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSwapOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button onClick={() => swapMutation.mutate()} disabled={swapMutation.isPending}>
              {swapMutation.isPending ? t("Asking AI…") : t("Ask AI to Swap")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {usesPlateCalc && (
        <PlateCalculatorDialog
          open={plateCalcOpen}
          onOpenChange={setPlateCalcOpen}
          exerciseName={item.exerciseName}
          initialWeight={topSetWeight}
          unit={unit}
        />
      )}

      {/* The coach set this program's prescribed sets -- changing that
          count, in either direction, isn't an athlete's to do. Admin/coach
          self-training (the other callers of this page) keep both buttons. */}
      {user?.role !== "athlete" && (
        <div className="flex items-center justify-center gap-4 pt-1">
          <button
            type="button"
            onClick={onRemoveSet}
            disabled={item.sets.length <= rowsPerSet(item.laterality)}
            aria-label={t("Remove set")}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-destructive/50 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="text-xs font-semibold text-muted-foreground">{t("Set")}</span>
          <button
            type="button"
            onClick={onAddSet}
            aria-label={t("Add set")}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-primary text-primary transition-colors hover:bg-primary/10"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-border bg-surface-elevated p-3">
        <p className="label-xs">
          {t("How did set {number} feel? (RPE / RIR)", { number: rpeSetNumber })}
        </p>
        <div className="grid grid-cols-5 gap-1.5">
          {RPE_SCALE.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                // One answer per set. Both rows of a unilateral set take it; tapping the chosen
                // value again clears it.
                const next = Number(shownRpe) === opt.value && rpeIsThisSets ? "" : String(opt.value);
                for (const row of rpeRows) onUpdateSet(row.setNumber, { rpe: next });
              }}
              aria-pressed={Number(shownRpe) === opt.value}
              aria-label={t("RPE {value}, {label}", { value: opt.value, label: t(opt.label) })}
              title={t(opt.label)}
              className={cn(
                "rounded-md border py-2 text-sm font-bold transition-colors",
                Number(shownRpe) === opt.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:border-primary/50",
              )}
            >
              {opt.value}
            </button>
          ))}
        </div>
        <p className="h-4 text-xs text-muted-foreground">
          {shownRpe && Number(shownRpe) >= 1 && Number(shownRpe) <= 10
            ? `${t(RPE_SCALE[Number(shownRpe) - 1].label)} · ${t(RPE_SCALE[Number(shownRpe) - 1].rir)}`
            : t("1 = very easy, 10 = max effort")}
        </p>
        <Input
          value={item.athleteNotes}
          onChange={(e) => onUpdateItem({ athleteNotes: e.target.value })}
          placeholder={t("Add exercise note")}
        />
      </div>
    </div>
  );
}

