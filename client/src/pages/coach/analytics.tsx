import { useState } from "react";
import { useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RadioChipGroup } from "@/components/filter-chip-group";
import { PinnedExercisePicker, MAJOR_LIFTS } from "@/components/pinned-exercise-picker";
import { apiRequest, getJson } from "@/lib/queryClient";
import { useDistanceUnit, cmToDisplayUnit, type DistanceUnit } from "@/lib/distance-unit";
import { DistanceUnitToggle } from "@/components/distance-unit-toggle";
import {
  Users,
  Gauge,
  Crown,
  CalendarDays,
  TrendingUp,
  Activity,
  SlidersHorizontal,
  Weight,
  Video,
  ThumbsUp,
  ThumbsDown,
  Target,
  Search,
  Wand2,
  GraduationCap,
  Trophy,
  ChevronDown,
  ChevronUp,
  Flag,
} from "lucide-react";
import { lazyDialog } from "@/components/lazy-dialog";
// The analysis dialog carries MediaPipe's loader and the whole pose-tracking module (~165 kB);
// it is fetched the first time a clip is analysed, not with the page. See lazyDialog.
const VideoAnalysisDialog = lazyDialog(() => import("@/components/video-analysis-dialog").then((m) => ({ default: m.VideoAnalysisDialog })));
import { HideableWidget } from "@/components/hideable-widget";
import { SortableHideableWidget } from "@/components/sortable-hideable-widget";
import { useWidgetVisibility } from "@/hooks/use-widget-visibility";
import { resolveWidgetOrder } from "@/lib/widget-layout";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { Pencil, Check, Sparkles, AlertTriangle } from "lucide-react";
import { SkillsTrendsPanel } from "@/components/skills-trends-panel";
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  ScatterChart,
  Scatter,
  ComposedChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { format, parseISO, startOfWeek } from "date-fns";
import { cn } from "@/lib/utils";
import { TESTING_METRICS, type TestingMetricKey } from "@shared/testing-metrics";
import { ACWR_RISK_LABEL, type AcwrRiskLevel } from "@shared/load";
import { ACWR_RISK_CLASSNAME } from "@/components/acwr-history-dialog";
import { MuscleHeatMap } from "@/components/muscle-heat-map";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { GoalsPanel } from "@/components/goals-panel";
import { Skeleton } from "@/components/skeleton";
import { ReadFailed } from "@/components/read-failed";
import { SideBalanceNote } from "@/components/side-balance-note";
import { CsvExportButton } from "@/components/csv-export-button";
import { CAMERA_ACCURACY_INLINE } from "@shared/camera-accuracy-copy";
import { convertWeight } from "@/lib/progression";
import { formatDate, msg, translate, useT } from "@/i18n";

type RosterEntry = { id: number; name: string; email: string };
type TrackedExercise = { id: number; name: string; purposes?: string[] | null };
type AnalyticsPoint = {
  date: string;
  setNumber: number;
  // Which side a one-side-at-a-time set was (workout_set_entries.side); null when not recorded.
  side?: "left" | "right" | null;
  reps: string | null;
  weight: string | null;
  weightUnit: "lbs" | "kg" | null;
  bandColor: string | null;
  boxHeight: string | null;
  boxHeightUnit: "in" | "m" | null;
  weightMode: "numeric" | "bodyweight" | "band" | "box";
  rpe: number | null;
  estimatedOneRm: number | null;
  isPR: boolean;
  peakVelocityMps: number | null;
  meanVelocityMps: number | null;
  concentricSeconds: number | null;
  eccentricSeconds: number | null;
  barPathDeviationCm: number | null;
  barPathTrace: { t: number; x: number; y: number }[] | null;
  formFaults: { code: string; label: string }[] | null;
  repBreakdown:
    | {
        repNumber: number;
        peakVelocityMps: number;
        meanVelocityMps?: number;
        romCm?: number | null;
        peakPowerWatts?: number | null;
        meanPowerWatts?: number | null;
        depthDeg?: number | null;
        timeToPeakVelocitySeconds?: number | null;
      }[]
    | null;
  armPathTrace: {
    left: { t: number; x: number; y: number }[];
    right: { t: number; x: number; y: number }[];
  } | null;
  peakPowerWatts: number | null;
  meanPowerWatts: number | null;
  eccentricMeanVelocityMps: number | null;
  romCm: number | null;
  velocityLossPercent: number | null;
  jumpHeightCm: number | null;
  jumpDistanceCm: number | null;
  groundContactSeconds: number | null;
  reactiveStrengthIndex: number | null;
  jumpBreakdown: {
    repNumber: number;
    jumpHeightCm: number;
    groundContactSeconds: number | null;
  }[] | null;
  legDriveAsymmetry: {
    repNumber: number;
    leftDriveDegPerSec: number;
    rightDriveDegPerSec: number;
    asymmetryPercent: number;
    dominantSide: "left" | "right";
  }[] | null;
  armDriveAsymmetry: {
    repNumber: number;
    leftVelocityMps: number;
    rightVelocityMps: number;
    asymmetryPercent: number;
    dominantSide: "left" | "right";
  }[] | null;
  formCheckVideoUrl: string | null;
  /** The set's row id, for fetching its saved skeleton. */
  setId?: number;
  formCheckFlag: "best" | "worst" | null;
  swingSeparationDeg: number | null;
  swingTempoRatio: number | null;
  swingBackswingMs: number | null;
  swingDownswingMs: number | null;
  swingHeadSwayCm: number | null;
  medBallPeakSpeedMps: number | null;
  medBallReleaseHeightCm: number | null;
  kbSwingPeakSpeedMps: number | null;
  kbSwingPeakHeightCm: number | null;
  horizontalLoadElapsedSeconds: number | null;
  horizontalLoadDistanceYards: number | null;
  horizontalLoadAvgSpeedYardsPerSec: number | null;
};

const FAULT_NAMES: Record<string, string> = {
  shallow_depth: msg("Shallow depth"),
  knee_valgus: msg("Knee valgus"),
  forward_lean: msg("Forward lean"),
  bar_path_drift: msg("Bar path drift"),
  bar_tilt: msg("Bar tilt"),
  grip_shift: msg("Grip shift"),
  pelvic_drop: msg("Pelvic drop"),
  ankle_mobility_limit: msg("Ankle mobility limit"),
  arm_fallout: msg("Arm fallout"),
  thoracic_extension_loss: msg("Thoracic extension loss"),
  lockout_symmetry: msg("Lockout symmetry"),
  lockout_lean: msg("Lockout lean"),
};
type RecentSession = {
  date: string;
  dayTitle: string;
  completed: boolean;
  exercises: string[];
  totalReps: number;
  totalVolume: number;
};

// Every chart a coach can turn off in the exercise-detail view below. Keyed
// so hidden choices persist in localStorage as a plain string[] -- a global
// display preference, not tied to any one athlete/exercise.
const CHART_OPTIONS = [
  { key: "weight", label: msg("Weight & Est. 1RM") },
  { key: "velocity", label: msg("Bar Speed") },
  { key: "forceVelocity", label: msg("Force-Velocity Profile") },
  { key: "power", label: msg("Power Output") },
  { key: "velocityLoss", label: msg("Velocity Loss") },
  { key: "path", label: msg("Bar Path Deviation") },
  { key: "jump", label: msg("Jump Height & Distance") },
  { key: "groundContact", label: msg("Ground Contact & RSI") },
  { key: "swingMechanics", label: msg("Swing Separation & Head Sway") },
  { key: "swingTempo", label: msg("Swing Tempo") },
  { key: "medBall", label: msg("Med Ball Throw") },
  { key: "kbSwing", label: msg("Kettlebell Swing") },
  { key: "horizontalLoad", label: msg("Sled / Loaded Carry") },
  { key: "pathShape", label: msg("Bar Path Shape") },
  { key: "armSymmetry", label: msg("Arm Symmetry") },
  { key: "legAsymmetry", label: msg("Leg Drive Asymmetry") },
  { key: "repDecay", label: msg("Rep-by-Rep Velocity Decay") },
  { key: "tempo", label: msg("Tempo") },
  { key: "rom", label: msg("Range of Motion") },
  { key: "faultTrend", label: msg("Form Fault Trend") },
  { key: "asymmetryTrend", label: msg("Asymmetry Trend") },
] as const;
type ChartKey = (typeof CHART_OPTIONS)[number]["key"];
const HIDDEN_CHARTS_STORAGE_KEY = "forge-analytics-hidden-charts";
const CHART_TYPE_STORAGE_KEY = "forge-analytics-chart-type";

function loadHiddenCharts(): Set<ChartKey> {
  try {
    const raw = localStorage.getItem(HIDDEN_CHARTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed as ChartKey[]) : new Set();
  } catch {
    return new Set();
  }
}

/** Popover of checkboxes letting a coach hide charts they don't care about
 * for a given exercise -- everything's visible by default, this is purely
 * an opt-out so nothing new here requires the coach to go find a setting. */
function ChartVisibilityMenu({
  hidden,
  onChange,
}: {
  hidden: Set<ChartKey>;
  onChange: (next: Set<ChartKey>) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);

  function toggle(key: ChartKey) {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
    localStorage.setItem(HIDDEN_CHARTS_STORAGE_KEY, JSON.stringify(Array.from(next)));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {t("Customize charts")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="end">
        <p className="label-xs mb-2">
          {t("Show / hide charts")}
        </p>
        <div className="max-h-80 space-y-2 overflow-y-auto">
          {CHART_OPTIONS.map((opt) => (
            <label
              key={opt.key}
              className="flex items-center gap-2 text-sm hover:cursor-pointer"
            >
              <Checkbox checked={!hidden.has(opt.key)} onCheckedChange={() => toggle(opt.key)} />
              {t(opt.label)}
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Week-bucketed average for a continuous per-rep asymmetry reading (leg or
// arm drive). A set only contributes when one side dominated at least 70% of
// its reps (the same consistency gate storage.ts's
// evaluateLegDriveAsymmetryFlags uses to decide whether to notify the coach)
// -- a set with no clear dominant side isn't a "leans right" data point,
// it's noise.
function bucketAsymmetryByWeek(
  rows: {
    date: string;
    reps: { asymmetryPercent: number; dominantSide: "left" | "right" }[] | null;
  }[],
) {
  const buckets = new Map<string, { sum: number; count: number; leftCount: number; rightCount: number }>();
  for (const row of rows) {
    const reps = row.reps;
    if (!reps || reps.length < 2) continue;
    const leftCount = reps.filter((r) => r.dominantSide === "left").length;
    const rightCount = reps.length - leftCount;
    const consistency = Math.max(leftCount, rightCount) / reps.length;
    if (consistency < 0.7) continue;
    const avgAsymmetryPercent = reps.reduce((sum, r) => sum + r.asymmetryPercent, 0) / reps.length;
    const weekKey = format(startOfWeek(parseISO(row.date), { weekStartsOn: 0 }), "yyyy-MM-dd");
    const bucket = buckets.get(weekKey) ?? { sum: 0, count: 0, leftCount: 0, rightCount: 0 };
    bucket.sum += avgAsymmetryPercent;
    bucket.count += 1;
    if (leftCount >= rightCount) bucket.leftCount += 1;
    else bucket.rightCount += 1;
    buckets.set(weekKey, bucket);
  }
  return buckets;
}

// Same "one continuous percentage per exercise, worth trending across
// weeks" longitudinal view the skills side already has for sprint/mechanics
// (skills-trends-panel.tsx), but for the strength side's leg/arm-drive
// asymmetry -- a single lopsided set is a data point, six straight weeks of
// favoring the same side is an injury-risk flag. Leg and arm buckets are
// computed and merged separately since a given exercise is rarely tracked
// for both at once (legDriveAsymmetry needs a lower-body bilateral lift,
// armDriveAsymmetry needs a shared-bar press/pull).
function weeklyAsymmetryTrend(
  legRows: { date: string; reps: { asymmetryPercent: number; dominantSide: "left" | "right" }[] | null }[],
  armRows: { date: string; reps: { asymmetryPercent: number; dominantSide: "left" | "right" }[] | null }[],
) {
  const legBuckets = bucketAsymmetryByWeek(legRows);
  const armBuckets = bucketAsymmetryByWeek(armRows);
  const weekKeys = Array.from(new Set([...legBuckets.keys(), ...armBuckets.keys()])).sort();
  return weekKeys.map((weekKey) => {
    const leg = legBuckets.get(weekKey);
    const arm = armBuckets.get(weekKey);
    return {
      label: formatDate(parseISO(weekKey), { month: "short", day: "numeric" }),
      legAsymmetryPercent: leg ? Math.round((leg.sum / leg.count) * 10) / 10 : null,
      legDominantSide: leg ? (leg.leftCount >= leg.rightCount ? "left" : "right") : null,
      armAsymmetryPercent: arm ? Math.round((arm.sum / arm.count) * 10) / 10 : null,
      armDominantSide: arm ? (arm.leftCount >= arm.rightCount ? "left" : "right") : null,
    };
  });
}

function formatSetWeight(p: {
  weightMode: "numeric" | "bodyweight" | "band" | "box";
  weight: string | null;
  weightUnit: "lbs" | "kg" | null;
  bandColor: string | null;
  boxHeight: string | null;
  boxHeightUnit: "in" | "m" | null;
}): string {
  if (p.weightMode === "numeric") return `${p.weight ?? "-"} ${p.weightUnit ?? ""}`;
  if (p.weightMode === "band") return p.bandColor ?? p.weight ?? "Band";
  if (p.weightMode === "box") return `${p.boxHeight ?? "-"} ${p.boxHeightUnit ?? ""}`;
  return "Bodyweight";
}

function fmtNum(value: number | null | undefined, decimals: number): string {
  return value == null ? "-" : value.toFixed(decimals);
}

/** One data series in a trend chart, rendered as either a line or a bar
 * depending on the coach's Line/Bar toggle -- lets every chart below stay a
 * single ComposedChart (which supports both) instead of branching between
 * two whole chart components. */
function TrendSeries({
  chartType,
  dataKey,
  name,
  color,
  strokeWidth = 2,
  strokeDasharray,
  dot = { r: 3 },
  yAxisId,
}: {
  chartType: "line" | "bar";
  dataKey: string;
  name: string;
  color: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  dot?: object | boolean;
  yAxisId?: string;
}) {
  if (chartType === "bar") {
    return <Bar yAxisId={yAxisId} dataKey={dataKey} name={name} fill={color} radius={[3, 3, 0, 0]} />;
  }
  return (
    <Line
      yAxisId={yAxisId}
      type="monotone"
      dataKey={dataKey}
      name={name}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeDasharray={strokeDasharray}
      connectNulls
      dot={dot}
    />
  );
}

function average(values: (number | null | undefined)[]): number | null {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

type RepRow = NonNullable<AnalyticsPoint["repBreakdown"]>[number];

/** A tracked set with no rep-by-rep velocity breakdown isn't necessarily
 * untracked -- jump, swing, med-ball, kettlebell-swing, and sled/carry sets
 * all report one best-of-set read per set rather than a per-rep trace (see
 * each field's own comment in shared/schema.ts for why). Without this, the
 * default By Date view would tell a coach a med-ball throw that tracked
 * fine "wasn't camera-tracked" just because it has no repBreakdown rows. */
function bestOfSetSummary(p: AnalyticsPoint, distanceUnit: DistanceUnit): { label: string; value: string }[] {
  const items: { label: string; value: string }[] = [];
  if (p.jumpHeightCm != null) {
    items.push({ label: msg("Jump height"), value: `${fmtNum(cmToDisplayUnit(p.jumpHeightCm, distanceUnit), 1)} ${distanceUnit}` });
  }
  if (p.jumpDistanceCm != null) {
    items.push({ label: msg("Jump distance"), value: `${fmtNum(cmToDisplayUnit(p.jumpDistanceCm, distanceUnit), 1)} ${distanceUnit}` });
  }
  if (p.groundContactSeconds != null) {
    items.push({ label: msg("Ground contact"), value: `${fmtNum(p.groundContactSeconds, 2)} s` });
  }
  if (p.reactiveStrengthIndex != null) {
    items.push({ label: msg("RSI"), value: fmtNum(p.reactiveStrengthIndex, 2) });
  }
  if (p.swingSeparationDeg != null) {
    items.push({ label: msg("X-Factor (separation)"), value: `${fmtNum(p.swingSeparationDeg, 0)}°` });
  }
  if (p.swingTempoRatio != null) {
    items.push({ label: msg("Tempo ratio"), value: `${fmtNum(p.swingTempoRatio, 1)}:1` });
  }
  if (p.swingBackswingMs != null || p.swingDownswingMs != null) {
    items.push({
      label: msg("Backswing / downswing"),
      value: `${p.swingBackswingMs ?? "-"} / ${p.swingDownswingMs ?? "-"} ms`,
    });
  }
  if (p.swingHeadSwayCm != null) {
    items.push({ label: msg("Head sway"), value: `${fmtNum(cmToDisplayUnit(p.swingHeadSwayCm, distanceUnit), 1)} ${distanceUnit}` });
  }
  if (p.medBallPeakSpeedMps != null) {
    items.push({ label: msg("Peak throw speed"), value: `${fmtNum(p.medBallPeakSpeedMps, 2)} m/s` });
  }
  if (p.medBallReleaseHeightCm != null) {
    items.push({ label: msg("Release height"), value: `${fmtNum(cmToDisplayUnit(p.medBallReleaseHeightCm, distanceUnit), 1)} ${distanceUnit}` });
  }
  if (p.kbSwingPeakSpeedMps != null) {
    items.push({ label: msg("Peak swing speed"), value: `${fmtNum(p.kbSwingPeakSpeedMps, 2)} m/s` });
  }
  if (p.kbSwingPeakHeightCm != null) {
    items.push({ label: msg("Peak swing height"), value: `${fmtNum(cmToDisplayUnit(p.kbSwingPeakHeightCm, distanceUnit), 1)} ${distanceUnit}` });
  }
  if (p.horizontalLoadElapsedSeconds != null) {
    items.push({ label: msg("Elapsed time"), value: `${fmtNum(p.horizontalLoadElapsedSeconds, 2)} s` });
  }
  if (p.horizontalLoadDistanceYards != null) {
    items.push({ label: msg("Distance"), value: `${fmtNum(p.horizontalLoadDistanceYards, 1)} yd` });
  }
  if (p.horizontalLoadAvgSpeedYardsPerSec != null) {
    items.push({ label: msg("Avg speed"), value: `${fmtNum(p.horizontalLoadAvgSpeedYardsPerSec, 2)} yd/s` });
  }
  return items;
}

/** One set's per-rep breakdown, laid out like a VBT app's at-a-glance
 * summary (avg/peak velocity, ROM, avg/peak power, time-to-peak-velocity
 * per rep, plus an averaged row) rather than a line graph -- see
 * RepBreakdownByDate below for why this is the default view. */
function SetRepTable({
  point: p,
  distanceUnit,
  onWatchVideo,
}: {
  point: AnalyticsPoint;
  distanceUnit: DistanceUnit;
  onWatchVideo: (preview: { url: string; setId?: number | null; flag: "best" | "worst" | null; label: string }) => void;
}) {
  const t = useT();
  const reps = p.repBreakdown;
  const romInUnit = (r: RepRow) => (r.romCm != null ? cmToDisplayUnit(r.romCm, distanceUnit) : null);
  const summaryItems = bestOfSetSummary(p, distanceUnit);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">
            {t("Set {n}", { n: p.setNumber })}
            {p.isPR && (
              <Badge className="ml-2 gap-1 bg-amber-400 text-black hover:bg-amber-400">
                <Crown className="h-3 w-3" />
                {t("PR")}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {formatSetWeight(p)}
            {p.reps ? ` × ${p.reps}` : ""}
            {p.rpe != null ? ` · ${t("RPE {rpe}", { rpe: p.rpe })}` : ""}
          </CardDescription>
        </div>
        {p.formCheckVideoUrl && (
          <button
            type="button"
            onClick={() =>
              onWatchVideo({
                url: p.formCheckVideoUrl!,
                setId: p.setId ?? null,
                flag: p.formCheckFlag,
                label: `${formatDate(parseISO(p.date), { month: "short", day: "numeric" })} · ${translate("Set {n}", { n: p.setNumber })}`,
              })
            }
            className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <Video className="h-3.5 w-3.5" />
            {t("Watch")}
            {p.formCheckFlag === "best" && <ThumbsUp className="h-3 w-3 text-success" />}
            {p.formCheckFlag === "worst" && <ThumbsDown className="h-3 w-3 text-destructive" />}
          </button>
        )}
      </CardHeader>
      <CardContent className="overflow-x-auto">
        {!reps || reps.length === 0 ? (
          summaryItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {summaryItems.map((item) => (
                <div key={item.label} className="rounded-md border border-border p-2">
                  <p className="text-[10px] uppercase text-muted-foreground">{t(item.label)}</p>
                  <p className="font-semibold">{item.value}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("Not camera-tracked, no per-rep data.")}</p>
          )
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase text-muted-foreground">
                <th className="py-1.5 pr-3">{t("Rep")}</th>
                <th className="py-1.5 pr-3">{t("Avg [m/s]")}</th>
                <th className="py-1.5 pr-3">{t("Peak [m/s]")}</th>
                <th className="py-1.5 pr-3">{t("ROM [{unit}]", { unit: distanceUnit })}</th>
                <th className="py-1.5 pr-3">{t("Avg [W]")}</th>
                <th className="py-1.5 pr-3">{t("Peak [W]")}</th>
                <th className="py-1.5">{t("TPV [s]")}</th>
              </tr>
            </thead>
            <tbody>
              {reps.map((r) => (
                <tr key={r.repNumber} className="border-b border-border/50">
                  <td className="py-1.5 pr-3 font-semibold">{r.repNumber}</td>
                  <td className="py-1.5 pr-3">{fmtNum(r.meanVelocityMps, 2)}</td>
                  <td className="py-1.5 pr-3">{fmtNum(r.peakVelocityMps, 2)}</td>
                  <td className="py-1.5 pr-3">{fmtNum(romInUnit(r), 1)}</td>
                  <td className="py-1.5 pr-3">{fmtNum(r.meanPowerWatts, 0)}</td>
                  <td className="py-1.5 pr-3">{fmtNum(r.peakPowerWatts, 0)}</td>
                  <td className="py-1.5">{fmtNum(r.timeToPeakVelocitySeconds, 2)}</td>
                </tr>
              ))}
              <tr className="bg-secondary/40 font-semibold">
                <td className="py-1.5 pr-3">{t("Avg")}</td>
                <td className="py-1.5 pr-3">{fmtNum(average(reps.map((r) => r.meanVelocityMps)), 2)}</td>
                <td className="py-1.5 pr-3">{fmtNum(average(reps.map((r) => r.peakVelocityMps)), 2)}</td>
                <td className="py-1.5 pr-3">{fmtNum(average(reps.map(romInUnit)), 1)}</td>
                <td className="py-1.5 pr-3">{fmtNum(average(reps.map((r) => r.meanPowerWatts)), 0)}</td>
                <td className="py-1.5 pr-3">{fmtNum(average(reps.map((r) => r.peakPowerWatts)), 0)}</td>
                <td className="py-1.5">
                  {fmtNum(average(reps.map((r) => r.timeToPeakVelocitySeconds)), 2)}
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

/** Default exercise-history view: pick one workout date, see every set
 * logged that day as its own per-rep table -- the "how did today go"
 * question a coach actually opens this page to answer, without reading a
 * line graph to get there. Line Graph and All Trends (see CoachAnalytics)
 * cover the longer-arc questions instead. */
function RepBreakdownByDate({
  chartData,
  selectedDate,
  onSelectDate,
  distanceUnit,
  onWatchVideo,
}: {
  chartData: AnalyticsPoint[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  distanceUnit: DistanceUnit;
  onWatchVideo: (preview: { url: string; setId?: number | null; flag: "best" | "worst" | null; label: string }) => void;
}) {
  const dates = Array.from(new Set(chartData.map((p) => p.date))).sort().reverse();
  const effectiveDate = dates.includes(selectedDate) ? selectedDate : dates[0];
  const setsForDate = chartData
    .filter((p) => p.date === effectiveDate)
    .sort((a, b) => a.setNumber - b.setNumber);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
        <Select value={effectiveDate} onValueChange={onSelectDate}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {dates.map((d) => (
              <SelectItem key={d} value={d}>
                {formatDate(parseISO(d), { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {setsForDate.map((p) => (
        <SetRepTable
          key={p.setNumber}
          point={p}
          distanceUnit={distanceUnit}
          onWatchVideo={onWatchVideo}
        />
      ))}
    </div>
  );
}

/** Coach-only performance history -- weight, PRs, and (when tracked)
 * velocity/bar-path/tempo for one athlete's exercise. Deliberately has no
 * athlete-facing equivalent -- athletes only see the live number during
 * their own set, this page is where the history/coaching value lives. */
export default function CoachAnalytics() {
  const t = useT();
  const [distanceUnit] = useDistanceUnit();
  // A "View Analytics" link elsewhere (e.g. the day-edit dialog, or a
  // video/comment notification) can deep-link straight to a specific
  // athlete + exercise via these params instead of requiring the coach to
  // reselect both from the dropdowns below every time -- read once on
  // mount; the dropdowns own the state from here.
  const initialParams = new URLSearchParams(useSearch());
  const [athleteId, setAthleteId] = useState<string>(initialParams.get("athleteId") ?? "");
  const [athleteSearch, setAthleteSearch] = useState("");
  const [exerciseId, setExerciseId] = useState<string>(initialParams.get("exerciseId") ?? "");
  const [hiddenCharts, setHiddenCharts] = useState<Set<ChartKey>>(() => loadHiddenCharts());
  const widgetVisibility = useWidgetVisibility("coach");
  // setOrder rewrites the ENTIRE stored layout from whatever ids it's
  // given, so this has to carry all three widget ids -- not just the two
  // that are actually adjacent/draggable below -- or reordering the top
  // two would silently drop acwr-trend's stored hidden flag. Only
  // weekly-load-trend/muscle-heat-map ever sit next to each other with no
  // fixed anchor (Goals, Recent Sessions) pinned between them; acwr-trend
  // renders below both of those regardless of its position in this array
  // (see its own plain, non-draggable HideableWidget below), so reordering
  // never needs to move IT, only preserve its hidden flag.
  const fullWidgetOrder = resolveWidgetOrder(widgetVisibility.layout, [
    "weekly-load-trend",
    "muscle-heat-map",
    "acwr-trend",
  ]);
  const topWidgetOrder = fullWidgetOrder.filter((id) => id !== "acwr-trend");
  const dndSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  function handleTopWidgetDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = fullWidgetOrder.indexOf(String(active.id));
    const newIndex = fullWidgetOrder.indexOf(String(over.id));
    widgetVisibility.setOrder(arrayMove(fullWidgetOrder, oldIndex, newIndex));
  }
  // Three ways to look at the same exercise history: a quick per-set,
  // per-rep breakdown for one workout ("byDate", the default -- a coach
  // opening this page wants to see today's numbers at a glance, not parse a
  // line graph), a raw table across every date ("trends"), or the original
  // suite of line graphs for spotting a longer trend visually ("chart").
  const [viewMode, setViewMode] = useState<"byDate" | "trends" | "chart">("byDate");
  const [selectedDate, setSelectedDate] = useState("");
  // Line vs. bar rendering for the Line Graph mode's trend charts -- purely
  // a display preference, so it lives alongside the other localStorage'd
  // chart prefs rather than resetting every time the coach switches athlete
  // or exercise.
  const [chartType, setChartType] = useState<"line" | "bar">(
    () => (localStorage.getItem(CHART_TYPE_STORAGE_KEY) === "bar" ? "bar" : "line"),
  );
  function handleChartTypeChange(next: "line" | "bar") {
    setChartType(next);
    localStorage.setItem(CHART_TYPE_STORAGE_KEY, next);
  }
  // Read-only preview of an athlete's per-set form-check clip from the raw
  // table below -- unlike the comment-thread video annotation flow, a coach
  // can't retake/remove/re-flag from here, this is just "watch what they
  // tagged," same data the athlete already saw when they recorded it.
  const [videoPreview, setVideoPreview] = useState<{
    url: string;
    setId?: number | null;
    flag: "best" | "worst" | null;
    label: string;
  } | null>(null);
  const [videoPreviewError, setVideoPreviewError] = useState(false);
  const [analyzingVideo, setAnalyzingVideo] = useState(false);
  // Full fault descriptions ("Bar drifted 27.7cm off a straight vertical
  // line") used to render inline as wrapping badges right in the table --
  // fine for one short fault, but a set with several blew the row height
  // out to several times its neighbors'. Now the cell is just a flag icon;
  // this holds which row's faults are open in the detail dialog.
  const [viewingFaults, setViewingFaults] = useState<{
    date: string;
    setNumber: number;
    faults: { code: string; label: string }[];
  } | null>(null);

  const { data: roster = [], isError: rosterFailed } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
  });

  const { data: exercises = [] } = useQuery<TrackedExercise[]>({
    queryKey: ["/api/coach/analytics/exercises", athleteId],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/coach/analytics/exercises?athleteId=${athleteId}`,
      );
      return res.json();
    },
    enabled: !!athleteId,
  });

  // The full exercise bank (not scoped to this athlete's history) -- lets a
  // pinned major-lift tab resolve to a real exercise id even for an athlete
  // who's never logged it, so tapping it still drives the same "no sets
  // logged yet" empty state below instead of doing nothing.
  const { data: allExercises = [] } = useQuery<TrackedExercise[]>({
    queryKey: ["/api/coach/exercises"],
    queryFn: () => getJson("/api/coach/exercises"),
  });

  const { data: overview = [], isLoading: overviewLoading, isError: overviewFailed, refetch: refetchOverview } = useQuery<RecentSession[]>({
    queryKey: ["/api/coach/analytics/overview", athleteId],
    queryFn: () => getJson(`/api/coach/analytics/overview?athleteId=${athleteId}&limit=100`),
    enabled: !!athleteId && !exerciseId,
  });
  const [showAllSessions, setShowAllSessions] = useState(false);

  const { data: points = [], isLoading, isError: pointsFailed, refetch: refetchPoints } = useQuery<AnalyticsPoint[]>({
    queryKey: ["/api/coach/analytics", athleteId, exerciseId],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/coach/analytics?athleteId=${athleteId}&exerciseId=${exerciseId}`,
      );
      return res.json();
    },
    enabled: !!athleteId && !!exerciseId,
  });

  const { data: fvData } = useQuery<{
    points: { date: string; loadKg: number; meanVelocityMps: number }[];
    profile: { slope: number; intercept: number; v0: number; rSquared: number } | null;
  }>({
    queryKey: ["/api/coach/force-velocity", athleteId, exerciseId],
    queryFn: () => getJson(`/api/coach/force-velocity?athleteId=${athleteId}&exerciseId=${exerciseId}`),
    enabled: !!athleteId && !!exerciseId,
  });

  // AI Overwatch (Section 5) -- unlike the queries above, this is not
  // fetched on page load (enabled: false); it calls Claude, so it only
  // runs when the coach explicitly asks via the button below.
  const {
    data: overwatchData,
    refetch: fetchOverwatch,
    isFetching: overwatchLoading,
  } = useQuery<{
    summary: string;
    chronicFlaws: { title: string; faultCode: string; coachingCue: string; physiologicalNote: string }[];
  }>({
    queryKey: ["/api/coach/roster", athleteId, "exercises", exerciseId, "form-overwatch"],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/coach/roster/${athleteId}/exercises/${exerciseId}/form-overwatch`,
      );
      return res.json();
    },
    enabled: false,
    retry: false,
  });

  // The unit the whole chart is drawn in: whatever the most recent point was
  // logged in, which is what the athlete is using now. Declared before
  // chartData because every point is converted onto it.
  const unitForChart = points[points.length - 1]?.weightUnit ?? points[0]?.weightUnit ?? "lbs";
  const chartData = points.map((p) => ({
    ...p,
    label: `${formatDate(parseISO(p.date), { month: "short", day: "numeric" })} · ${translate("Set {n}", { n: p.setNumber })}`,
    jumpHeightCm:
      p.jumpHeightCm != null ? Math.round(cmToDisplayUnit(p.jumpHeightCm, distanceUnit) * 10) / 10 : p.jumpHeightCm,
    jumpDistanceCm:
      p.jumpDistanceCm != null
        ? Math.round(cmToDisplayUnit(p.jumpDistanceCm, distanceUnit) * 10) / 10
        : p.jumpDistanceCm,
    swingHeadSwayCm:
      p.swingHeadSwayCm != null
        ? Math.round(cmToDisplayUnit(p.swingHeadSwayCm, distanceUnit) * 10) / 10
        : p.swingHeadSwayCm,
    medBallReleaseHeightCm:
      p.medBallReleaseHeightCm != null
        ? Math.round(cmToDisplayUnit(p.medBallReleaseHeightCm, distanceUnit) * 10) / 10
        : p.medBallReleaseHeightCm,
    kbSwingPeakHeightCm:
      p.kbSwingPeakHeightCm != null
        ? Math.round(cmToDisplayUnit(p.kbSwingPeakHeightCm, distanceUnit) * 10) / 10
        : p.kbSwingPeakHeightCm,
    // Weight and estimated 1RM converted onto ONE unit, the same correction
    // the athlete's own trend dialog needed. The axis below is labelled with
    // a single unit taken from the history, while every point was plotted as
    // the raw number it was typed as -- so an athlete who switched units drew
    // a cliff in the coach's chart that no training produced, and half the
    // points sat under a unit label that was wrong for them.
    weight:
      p.weight != null && !Number.isNaN(parseFloat(p.weight))
        ? String(
            Math.round(convertWeight(parseFloat(p.weight), p.weightUnit ?? unitForChart, unitForChart) * 10) / 10,
          )
        : p.weight,
    estimatedOneRm:
      p.estimatedOneRm != null
        ? Math.round(convertWeight(p.estimatedOneRm, p.weightUnit ?? unitForChart, unitForChart) * 10) / 10
        : p.estimatedOneRm,
  }));

  const hasNumericWeight = chartData.some((p) => p.weightMode === "numeric" && p.weight != null);
  const hasVelocity = chartData.some((p) => p.peakVelocityMps != null);
  const hasPath = chartData.some((p) => p.barPathDeviationCm != null);
  const hasPower = chartData.some((p) => p.peakPowerWatts != null || p.meanPowerWatts != null);
  const hasRom = chartData.some((p) => p.romCm != null);
  const hasVelocityLoss = chartData.some((p) => p.velocityLossPercent != null);
  const hasJumpHeight = chartData.some((p) => p.jumpHeightCm != null || p.jumpDistanceCm != null);
  const hasGroundContact = chartData.some(
    (p) => p.groundContactSeconds != null || p.reactiveStrengthIndex != null,
  );
  const hasSwingMechanics = chartData.some(
    (p) => p.swingSeparationDeg != null || p.swingHeadSwayCm != null,
  );
  const hasSwingTempo = chartData.some(
    (p) => p.swingBackswingMs != null || p.swingDownswingMs != null || p.swingTempoRatio != null,
  );
  const hasMedBall = chartData.some(
    (p) => p.medBallPeakSpeedMps != null || p.medBallReleaseHeightCm != null,
  );
  const hasKbSwing = chartData.some(
    (p) => p.kbSwingPeakSpeedMps != null || p.kbSwingPeakHeightCm != null,
  );
  const hasHorizontalLoad = chartData.some(
    (p) => p.horizontalLoadAvgSpeedYardsPerSec != null || p.horizontalLoadElapsedSeconds != null,
  );
  // The actual x/y shape of the bar's path, not just the scalar deviation
  // number above -- capped to the 5 most recent tracked sets so overlaying
  // them stays readable instead of an unreadable tangle.
  const pathTraceSets = chartData
    .filter((p) => p.barPathTrace && p.barPathTrace.length > 1)
    .slice(-5);
  // Independent left/right wrist paths for the most recent tracked set --
  // just one set (not overlaid like the bar-path-shape chart above) since
  // it's already two lines per set and more would be unreadable.
  const armPathSets = chartData.filter(
    (p) => p.armPathTrace && p.armPathTrace.left.length > 1 && p.armPathTrace.right.length > 1,
  );
  const latestArmPathSet = armPathSets[armPathSets.length - 1];
  // Rep-by-rep left/right knee-drive rate for the most recent set with a
  // detected bilateral lower-body lift -- same "latest set only" treatment
  // as arm symmetry above, since averaging across sets would wash out which
  // specific reps skewed one-sided.
  const legDriveSets = chartData.filter(
    (p) => p.legDriveAsymmetry && p.legDriveAsymmetry.length > 0,
  );
  const latestLegDriveSet = legDriveSets[legDriveSets.length - 1];
  // Velocity decay across reps within the most recent multi-rep tracked set.
  const repDecaySets = chartData.filter(
    (p) => p.repBreakdown && p.repBreakdown.length > 1 && p.repBreakdown.some((r) => r.peakVelocityMps > 0),
  );
  const latestRepDecaySet = repDecaySets[repDecaySets.length - 1];
  // Form-fault frequency by week, from the same tracked-set history already
  // fetched above -- no separate query needed. Turns one-off in-session
  // flags into a trend a coach can actually program around.
  const trackedPoints = chartData.filter(
    (p) => p.peakVelocityMps != null || p.barPathDeviationCm != null || p.jumpHeightCm != null,
  );
  const faultCodesSeen = Array.from(
    new Set(trackedPoints.flatMap((p) => (p.formFaults ?? []).map((f) => f.code))),
  );
  const faultWeekBuckets = new Map<string, { total: number; counts: Record<string, number> }>();
  for (const p of trackedPoints) {
    const weekKey = format(startOfWeek(parseISO(p.date), { weekStartsOn: 0 }), "yyyy-MM-dd");
    const bucket = faultWeekBuckets.get(weekKey) ?? { total: 0, counts: {} };
    bucket.total += 1;
    for (const f of p.formFaults ?? []) {
      bucket.counts[f.code] = (bucket.counts[f.code] ?? 0) + 1;
    }
    faultWeekBuckets.set(weekKey, bucket);
  }
  const faultTrendData = Array.from(faultWeekBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekKey, bucket]) => {
      const row: Record<string, string | number> = { label: formatDate(parseISO(weekKey), { month: "short", day: "numeric" }) };
      for (const code of faultCodesSeen) {
        row[code] = Math.round(((bucket.counts[code] ?? 0) / bucket.total) * 100);
      }
      return row;
    });
  const asymmetryTrendData = weeklyAsymmetryTrend(
    chartData.map((p) => ({ date: p.date, reps: p.legDriveAsymmetry })),
    chartData.map((p) => ({ date: p.date, reps: p.armDriveAsymmetry })),
  );
  const hasAsymmetryTrend = asymmetryTrendData.some(
    (r) => r.legAsymmetryPercent != null || r.armAsymmetryPercent != null,
  );
  const prCount = chartData.filter((p) => p.isPR).length;
  const unit = unitForChart;
  const selectedExerciseName =
    exercises.find((e) => String(e.id) === exerciseId)?.name ??
    allExercises.find((e) => String(e.id) === exerciseId)?.name;
  function handleAthleteChange(value: string) {
    setAthleteId(value);
    setExerciseId("");
    setShowAllSessions(false);
  }

  return (
    <AppShell
      title={t("Analytics")}
      actions={
        <Button
          size="sm"
          variant={widgetVisibility.editMode ? "default" : "outline"}
          onClick={() => widgetVisibility.setEditMode((v) => !v)}
        >
          {widgetVisibility.editMode ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
          {widgetVisibility.editMode ? t("Done") : t("Edit")}
        </Button>
      }
    >
      <Tabs defaultValue="performance">
        <TabsList className="mb-6">
          <TabsTrigger value="performance">{t("Performance")}</TabsTrigger>
          <TabsTrigger value="videos">{t("Videos")}</TabsTrigger>
          <TabsTrigger value="skills">{t("Skills")}</TabsTrigger>
          <TabsTrigger value="trends">{t("Team Trends")}</TabsTrigger>
          <TabsTrigger value="classes">{t("Classes")}</TabsTrigger>
        </TabsList>

        <TabsContent value="performance">
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <AthletePickerField
          roster={roster}
          rosterFailed={rosterFailed}
          athleteId={athleteId}
          onChange={handleAthleteChange}
          search={athleteSearch}
          onSearchChange={setAthleteSearch}
        />
        <div className="space-y-1.5">
          <label className="label-xs">{t("Exercise")}</label>
          {athleteId ? (
            <PinnedExercisePicker
              options={exercises.map((e) => e.name)}
              value={selectedExerciseName ?? ""}
              onChange={(name) => {
                if (!name) {
                  setExerciseId("");
                  return;
                }
                const trackedMatch = exercises.find((e) => e.name === name);
                const bankMatch = allExercises.find((e) => e.name === name);
                setExerciseId(trackedMatch ? String(trackedMatch.id) : bankMatch ? String(bankMatch.id) : "");
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t("Pick an athlete first")}</p>
          )}
        </div>
      </div>

      {/* Above the charts, not inside one: of the twenty-odd charts in
          CHART_OPTIONS only "Weight & Est. 1RM" is built from hand-logged
          numbers -- bar speed, power, path deviation, jump height, ROM and the
          rest all come off the camera pipeline. A coach changing an athlete's
          programming off one of these is the higher-stakes reader of these
          numbers, and the one-time dialog in AppShell is per device, so a coach
          on a laptop they have not used before has never seen it. */}
      {athleteId && <CameraMetricCaveat dismissible className="mb-4" />}

      {!athleteId && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Users className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">
              {t("Pick an athlete to see their training history and PRs.")}
            </p>
          </CardContent>
        </Card>
      )}

      {athleteId && !exerciseId && (
        <div className="space-y-4">
          <HideableWidget
            id="acwr-trend"
            label={t("Training Load (ACWR)")}
            editMode={widgetVisibility.editMode}
            isHidden={widgetVisibility.hidden.has("acwr-trend")}
            onToggle={widgetVisibility.setHidden}
          >
            <AcwrTrendCard athleteId={athleteId} />
          </HideableWidget>

          <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleTopWidgetDragEnd}>
            <SortableContext items={topWidgetOrder} strategy={verticalListSortingStrategy}>
              {topWidgetOrder.map((id) => (
                <div key={id} style={{ display: "contents" }}>
                  {id === "weekly-load-trend" ? (
                    <SortableHideableWidget
                      id="weekly-load-trend"
                      label={t("Weekly Load Trend")}
                      editMode={widgetVisibility.editMode}
                      isHidden={widgetVisibility.hidden.has("weekly-load-trend")}
                      onToggle={widgetVisibility.setHidden}
                    >
                      <WeeklyLoadTrendCard athleteId={athleteId} />
                    </SortableHideableWidget>
                  ) : (
                    <SortableHideableWidget
                      id="muscle-heat-map"
                      label={t("Muscle Heat Map")}
                      editMode={widgetVisibility.editMode}
                      isHidden={widgetVisibility.hidden.has("muscle-heat-map")}
                      onToggle={widgetVisibility.setHidden}
                    >
                      <MuscleHeatMap athleteId={athleteId} />
                    </SortableHideableWidget>
                  )}
                </div>
              ))}
            </SortableContext>
          </DndContext>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="h-4 w-4" />
                {t("Goals")}
              </CardTitle>
              <CardDescription>
                {t("Set a target lift or testing metric for this athlete and track their progress toward it.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <GoalsPanel
                goalsUrl={`/api/coach/roster/${athleteId}/goals`}
                exercisesUrl={`/api/coach/analytics/exercises?athleteId=${athleteId}`}
                skillExercisesUrl={`/api/coach/analytics/skill-exercises?athleteId=${athleteId}`}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
              <CardTitle>{t("Recent Sessions")}</CardTitle>
              <CsvExportButton
                filename="recent-sessions.csv"
                testId="button-export-recent-sessions"
                header={["Date", "Day", "Completed", "Exercises", "Total reps", "Total volume"]}
                rows={overview.map((s) => [s.date, s.dayTitle, s.completed ? "yes" : "no", s.exercises.join("; "), s.totalReps, s.totalVolume])}
              />
              </div>
              <CardDescription>
                {t("Every exercise this athlete has logged. Pick one above for full history, PRs, and (if tracked) bar speed and path.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {overviewFailed && (
                <ReadFailed what={t("recent sessions")} onRetry={() => void refetchOverview()} />
              )}
              {!overviewFailed && !overviewLoading && overview.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <CalendarDays className="h-10 w-10 text-muted-foreground" />
                  <p className="text-muted-foreground">{t("No workouts logged yet.")}</p>
                </div>
              )}
              <div className="space-y-2">
                {(showAllSessions ? overview : overview.slice(0, 5)).map((s) => (
                  <div
                    key={s.date}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        {formatDate(parseISO(s.date), { weekday: "short", month: "short", day: "numeric" })} — {s.dayTitle}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.exercises.join(", ") || t("No exercises logged")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                      <span>{t("{count} reps", { count: s.totalReps })}</span>
                      {s.totalVolume > 0 && <span>{t("{volume} vol.", { volume: t.number(s.totalVolume) })}</span>}
                      <Badge variant={s.completed ? "success" : "outline"}>
                        {s.completed ? t("Completed") : t("In progress")}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
              {overview.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllSessions((v) => !v)}
                  className="mt-3 w-full text-center text-xs font-semibold text-primary hover:underline"
                >
                  {showAllSessions ? t("Show fewer") : t("Show {count} more", { count: overview.length - 5 })}
                </button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {athleteId && exerciseId && isLoading && chartData.length === 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-8 w-64 rounded-md" />
          </div>
          <Skeleton className="h-72 w-full rounded-md" />
        </div>
      )}

      {athleteId && exerciseId && pointsFailed && (
        <Card>
          <CardContent className="py-16">
            <ReadFailed what={t("these sets")} onRetry={() => void refetchPoints()} />
          </CardContent>
        </Card>
      )}

      {athleteId && exerciseId && !pointsFailed && !isLoading && chartData.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Gauge className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">
              {t("No sets logged for {name} yet.", { name: selectedExerciseName ? t.exercise(selectedExerciseName) : t("this exercise") })}
            </p>
          </CardContent>
        </Card>
      )}

      {athleteId && exerciseId && chartData.length > 0 && (
        <div className="space-y-4">
          <SideBalanceNote points={points} exercise={allExercises.find((e) => String(e.id) === exerciseId)} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-xl font-bold uppercase">{selectedExerciseName ? t.exercise(selectedExerciseName) : null}</h2>
              {prCount > 0 && (
                <Badge className="gap-1 bg-amber-400 text-black hover:bg-amber-400">
                  <Crown className="h-3.5 w-3.5" />
                  {t.plural(prCount, "{count} PR", "{count} PRs")}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex rounded-md border border-border p-0.5">
                {(
                  [
                    ["byDate", "By Date"],
                    ["trends", "All Trends"],
                    ["chart", "Line Graph"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setViewMode(mode)}
                    aria-pressed={viewMode === mode}
                    className={cn(
                      "rounded px-2.5 py-1.5 text-xs font-semibold transition-colors",
                      viewMode === mode
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {viewMode === "chart" && (
                <>
                  <div className="flex rounded-md border border-border p-0.5">
                    {(
                      [
                        ["line", "Line"],
                        ["bar", "Bar"],
                      ] as const
                    ).map(([type, label]) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => handleChartTypeChange(type)}
                        aria-pressed={chartType === type}
                        className={cn(
                          "rounded px-2.5 py-1.5 text-xs font-semibold transition-colors",
                          chartType === type
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <ChartVisibilityMenu hidden={hiddenCharts} onChange={setHiddenCharts} />
                </>
              )}
            </div>
          </div>

          {viewMode === "byDate" && (
            <RepBreakdownByDate
              chartData={chartData}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              distanceUnit={distanceUnit}
              onWatchVideo={(preview) => {
                setVideoPreviewError(false);
                setVideoPreview(preview);
              }}
            />
          )}

          {viewMode === "chart" && (
          <>
          {hasNumericWeight && !hiddenCharts.has("weight") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Weight & Estimated 1RM")}</CardTitle>
                <CardDescription>
                  {t("Weight lifted per set ({unit}), with an Epley-estimated 1RM. Crowned points are PRs for that exact rep count.", { unit })}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartData.filter((p) => p.weightMode === "numeric")}
                    margin={{ left: 4, right: 12 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={44} tickFormatter={(v) => `${v}`} />
                    <Tooltip
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                      }}
                      formatter={(value: unknown, name: unknown, item: any) => [
                        `${value} ${unit}${item?.payload?.isPR ? ` — ${t("PR!")}` : ""}`,
                        String(name),
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {chartType === "line" ? (
                      <>
                        <Line
                          type="monotone"
                          dataKey="weight"
                          name={t("Weight")}
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                          connectNulls
                          dot={(props: any) =>
                            props.payload.isPR ? (
                              <svg
                                key={props.key}
                                x={props.cx - 7}
                                y={props.cy - 7}
                                width={14}
                                height={14}
                                viewBox="0 0 24 24"
                                fill="#fbbf24"
                                stroke="#000"
                              >
                                <path d="M2 20h20v2H2zM3 8l4 4 5-8 5 8 4-4v10H3z" />
                              </svg>
                            ) : (
                              <circle key={props.key} cx={props.cx} cy={props.cy} r={3} fill="hsl(var(--primary))" />
                            )
                          }
                        />
                        <Line
                          type="monotone"
                          dataKey="estimatedOneRm"
                          name={t("Est. 1RM")}
                          stroke="hsl(var(--chart-2))"
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                          connectNulls
                          dot={{ r: 2 }}
                        />
                      </>
                    ) : (
                      <>
                        <Bar dataKey="weight" name={t("Weight")} fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="estimatedOneRm" name={t("Est. 1RM")} fill="hsl(var(--chart-2))" radius={[3, 3, 0, 0]} />
                      </>
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasVelocity && !hiddenCharts.has("velocity") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Bar Speed")}</CardTitle>
                <CardDescription>
                  {t("Peak and mean concentric velocity, plus mean eccentric (lowering) velocity, per tracked set.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={48} tickFormatter={(v) => `${v}`} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="peakVelocityMps"
                      name={t("Peak velocity")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="meanVelocityMps"
                      name={t("Mean velocity")}
                      color="hsl(var(--chart-2))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="eccentricMeanVelocityMps"
                      name={t("Eccentric velocity")}
                      color="#a855f7"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {!!fvData && fvData.points.length > 0 && !hiddenCharts.has("forceVelocity") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Force-Velocity Profile")}</CardTitle>
                <CardDescription>
                  {t("Load vs. mean concentric velocity across every tracked set, the standard barbell proxy for a force-velocity relationship, fit from at least 3 tracked sets at different loads.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {fvData.profile ? (
                  <div className="grid grid-cols-3 gap-3 text-sm">
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">{t("Est. 1RM (velocity-based)")}</p>
                      <p className="font-semibold">
                        {Math.round(
                          unit === "kg"
                            ? fvData.profile.intercept
                            : fvData.profile.intercept * 2.20462,
                        )}{" "}
                        {unit}
                      </p>
                    </div>
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">{t("V0 (max velocity)")}</p>
                      <p className="font-semibold">{fvData.profile.v0.toFixed(2)} m/s</p>
                    </div>
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">{t("Fit quality (R²)")}</p>
                      <p className="font-semibold">{Math.round(fvData.profile.rSquared * 100)}%</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("Not enough tracked sets at different loads yet to fit a profile, keep logging velocity-tracked sets across a range of weights.")}
                  </p>
                )}
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart margin={{ left: 4, right: 12, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                      <XAxis
                        type="number"
                        dataKey="meanVelocityMps"
                        name={t("Velocity")}
                        unit=" m/s"
                        tick={{ fontSize: 11 }}
                        domain={[0, "dataMax"]}
                      />
                      <YAxis
                        type="number"
                        dataKey="loadKg"
                        name={t("Load")}
                        unit=" kg"
                        tick={{ fontSize: 11 }}
                        width={48}
                        domain={[0, "dataMax"]}
                      />
                      <Tooltip
                        cursor={{ strokeDasharray: "3 3" }}
                        contentStyle={{
                          background: "hsl(var(--card))",
                          border: "1px solid hsl(var(--border))",
                        }}
                      />
                      <Scatter
                        name={t("Tracked sets")}
                        data={fvData.points}
                        dataKey="loadKg"
                        fill="hsl(var(--primary))"
                      />
                      {fvData.profile && (
                        <Line
                          name={t("Fitted profile")}
                          type="linear"
                          data={[
                            { meanVelocityMps: 0, loadKg: fvData.profile.intercept },
                            { meanVelocityMps: fvData.profile.v0, loadKg: 0 },
                          ]}
                          dataKey="loadKg"
                          stroke="hsl(var(--muted-foreground))"
                          strokeWidth={2}
                          strokeDasharray="4 3"
                          dot={false}
                          isAnimationActive={false}
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          )}

          {!!athleteId && !!exerciseId && (
            <Card>
              <CardHeader>
                <CardTitle>{t("AI Overwatch")}</CardTitle>
                <CardDescription>
                  {t("Reviews this athlete's recent camera-tracked sets of this exercise for a form fault that keeps recurring across sessions, not a single set, a real pattern. Anonymized: Claude only sees fault-code frequency counts, never video or joint coordinates.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button
                  size="sm"
                  onClick={async () => {
                    const result = await fetchOverwatch();
                    if (result.error) {
                      const message =
                        result.error instanceof Error
                          ? result.error.message
                          : t("Not enough tracked sets of this exercise yet to look for a pattern.");
                      toast.info(message);
                    }
                  }}
                  disabled={overwatchLoading}
                >
                  <Sparkles className="h-4 w-4" />
                  {overwatchLoading ? t("Analyzing…") : overwatchData ? t("Re-check") : t("Check for Chronic Flaws")}
                </Button>
                {overwatchData && (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold">{overwatchData.summary}</p>
                    {overwatchData.chronicFlaws.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {t("No concerning pattern found in this exercise's recent tracked sets.")}
                      </p>
                    ) : (
                      overwatchData.chronicFlaws.map((f, i) => (
                        <div key={i} className="space-y-2 rounded-md border border-border p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="flex items-center gap-1.5 font-semibold">
                              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                              {f.title}
                            </p>
                            <Badge variant="secondary">{f.faultCode}</Badge>
                          </div>
                          <div className="space-y-1.5 text-sm">
                            <p>
                              <span className="font-semibold text-muted-foreground">{t("Coaching cue:")} </span>
                              {f.coachingCue}
                            </p>
                            <p>
                              <span className="font-semibold text-muted-foreground">{t("Why it matters:")} </span>
                              {f.physiologicalNote}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {hasPower && !hiddenCharts.has("power") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Power Output")}</CardTitle>
                <CardDescription>
                  {t("Estimated power (load × gravity × concentric velocity) per tracked set, requires a numeric weight to have been entered for the tracker to estimate from.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={48} unit="W" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="peakPowerWatts"
                      name={t("Peak power")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="meanPowerWatts"
                      name={t("Mean power")}
                      color="hsl(var(--chart-2))"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasVelocityLoss && !hiddenCharts.has("velocityLoss") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Velocity Loss (Fatigue)")}</CardTitle>
                <CardDescription>
                  {t("How much peak concentric velocity dropped from the first rep to the last, per tracked set, the standard within-set fatigue signal in velocity-based training. Negative means the last rep was actually faster.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} unit="%" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="velocityLossPercent"
                      name={t("Velocity loss")}
                      color="#ef4444"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasPath && !hiddenCharts.has("path") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Bar Path Deviation")}</CardTitle>
                <CardDescription>
                  {t("How far the bar drifted from a straight vertical line, per tracked set.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} tickFormatter={(v) => `${v}`} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="barPathDeviationCm"
                      name={t("Deviation")}
                      color="#f59e0b"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasJumpHeight && !hiddenCharts.has("jump") && (
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>{t("Jump Height & Distance")}</CardTitle>
                  <CardDescription>
                    {t("Flight-time-derived jump height, and horizontal distance for broad jumps, per tracked set.")}
                  </CardDescription>
                </div>
                <DistanceUnitToggle />
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} unit={distanceUnit} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="jumpHeightCm"
                      name={t("Jump height")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="jumpDistanceCm"
                      name={t("Broad jump distance")}
                      color="hsl(var(--chart-2))"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasGroundContact && !hiddenCharts.has("groundContact") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Ground Contact & Reactive Strength")}</CardTitle>
                <CardDescription>
                  {t("Time on the ground between jumps, and Reactive Strength Index (jump height ÷ ground contact time), the standard power/reactivity metric for repeated jumps.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={40} unit="s" />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} width={40} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="left"
                      dataKey="groundContactSeconds"
                      name={t("Ground contact")}
                      color="#f59e0b"
                    />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="right"
                      dataKey="reactiveStrengthIndex"
                      name={t("RSI")}
                      color="#a855f7"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasSwingMechanics && !hiddenCharts.has("swingMechanics") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Swing Separation & Head Sway")}</CardTitle>
                <CardDescription>
                  {t("Peak hip-shoulder separation (\"X-Factor\") and lateral head movement during the swing, per tracked set.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={40} unit="°" />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 11 }}
                      width={40}
                      unit={distanceUnit}
                    />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="left"
                      dataKey="swingSeparationDeg"
                      name={t("Separation")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="right"
                      dataKey="swingHeadSwayCm"
                      name={t("Head sway")}
                      color="#f59e0b"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasSwingTempo && !hiddenCharts.has("swingTempo") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Swing Tempo")}</CardTitle>
                <CardDescription>
                  {t("Backswing and downswing duration per tracked set, the classic 3:1 tempo ratio is the usual coaching reference point.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} unit="ms" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                      formatter={(value: unknown, name: unknown, item: any) => [
                        `${value} ms${
                          item?.payload?.swingTempoRatio != null
                            ? ` (${item.payload.swingTempoRatio.toFixed(1)}:1)`
                            : ""
                        }`,
                        String(name),
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="swingBackswingMs"
                      name={t("Backswing")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="swingDownswingMs"
                      name={t("Downswing")}
                      color="#a855f7"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasMedBall && !hiddenCharts.has("medBall") && (
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>{t("Med Ball Throw")}</CardTitle>
                  <CardDescription>
                    {t("Peak ball speed and release height, per tracked throw.")}
                  </CardDescription>
                </div>
                <DistanceUnitToggle />
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={40} unit=" m/s" />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 11 }}
                      width={40}
                      unit={distanceUnit}
                    />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="left"
                      dataKey="medBallPeakSpeedMps"
                      name={t("Peak speed")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="right"
                      dataKey="medBallReleaseHeightCm"
                      name={t("Release height")}
                      color="hsl(var(--chart-2))"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasKbSwing && !hiddenCharts.has("kbSwing") && (
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>{t("Kettlebell Swing")}</CardTitle>
                  <CardDescription>
                    {t("Peak full-3D bell speed and peak swing height, per tracked set, the arc pattern needs true speed magnitude, not just vertical velocity.")}
                  </CardDescription>
                </div>
                <DistanceUnitToggle />
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={40} unit=" m/s" />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 11 }}
                      width={40}
                      unit={distanceUnit}
                    />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="left"
                      dataKey="kbSwingPeakSpeedMps"
                      name={t("Peak speed")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="right"
                      dataKey="kbSwingPeakHeightCm"
                      name={t("Peak height")}
                      color="hsl(var(--chart-2))"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasHorizontalLoad && !hiddenCharts.has("horizontalLoad") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Sled / Loaded Carry")}</CardTitle>
                <CardDescription>
                  {t("Average speed and elapsed time crossing a known checkpoint distance, per tracked set.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={48} unit=" yd/s" />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} width={40} unit="s" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                      formatter={(value: unknown, name: unknown, item: any) => [
                        `${value}${
                          item?.payload?.horizontalLoadDistanceYards != null
                            ? ` (${item.payload.horizontalLoadDistanceYards} yd)`
                            : ""
                        }`,
                        String(name),
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="left"
                      dataKey="horizontalLoadAvgSpeedYardsPerSec"
                      name={t("Avg speed")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="right"
                      dataKey="horizontalLoadElapsedSeconds"
                      name={t("Elapsed time")}
                      color="#f59e0b"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {pathTraceSets.length > 0 && !hiddenCharts.has("pathShape") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Bar Path Shape")}</CardTitle>
                <CardDescription>
                  {t("The actual path traced during each set (not just the deviation number), horizontal drift vs. vertical position, both in cm from where tracking started. Overlaying recent sets shows whether the path is repeatable rep to rep.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ left: 4, right: 12, top: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis
                      type="number"
                      dataKey="x"
                      name={t("Horizontal drift")}
                      unit="cm"
                      tick={{ fontSize: 11 }}
                    />
                    <YAxis
                      type="number"
                      dataKey="y"
                      name={t("Vertical position")}
                      unit="cm"
                      tick={{ fontSize: 11 }}
                      width={48}
                    />
                    <Tooltip
                      cursor={{ strokeDasharray: "3 3" }}
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {pathTraceSets.map((p, i) => (
                      <Scatter
                        key={`${p.date}-${p.setNumber}`}
                        name={`${formatDate(parseISO(p.date), { month: "short", day: "numeric" })} · ${translate("Set {n}", { n: p.setNumber })}`}
                        data={p.barPathTrace!}
                        fill={TREND_COLORS[i % TREND_COLORS.length]}
                        line={{ stroke: TREND_COLORS[i % TREND_COLORS.length] }}
                        lineType="joint"
                      />
                    ))}
                  </ScatterChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {latestArmPathSet && !hiddenCharts.has("armSymmetry") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Arm Symmetry")}</CardTitle>
                <CardDescription>
                  {t("Left vs. right wrist path for the most recent tracked set ({set}), the averaged bar path above can hide one side lagging or drifting differently; this can't.", {
                    set: `${t.date(parseISO(latestArmPathSet.date), { month: "short", day: "numeric" })} · ${t("Set {n}", { n: latestArmPathSet.setNumber })}`,
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ left: 4, right: 12, top: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis type="number" dataKey="x" name={t("Horizontal drift")} unit="cm" tick={{ fontSize: 11 }} />
                    <YAxis
                      type="number"
                      dataKey="y"
                      name={t("Vertical position")}
                      unit="cm"
                      tick={{ fontSize: 11 }}
                      width={48}
                    />
                    <Tooltip
                      cursor={{ strokeDasharray: "3 3" }}
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Scatter
                      name={t("Left wrist")}
                      data={latestArmPathSet.armPathTrace!.left}
                      fill={TREND_COLORS[0]}
                      line={{ stroke: TREND_COLORS[0] }}
                      lineType="joint"
                    />
                    <Scatter
                      name={t("Right wrist")}
                      data={latestArmPathSet.armPathTrace!.right}
                      fill={TREND_COLORS[1]}
                      line={{ stroke: TREND_COLORS[1] }}
                      lineType="joint"
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {latestLegDriveSet && !hiddenCharts.has("legAsymmetry") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Leg Drive Asymmetry")}</CardTitle>
                <CardDescription>
                  {t("Left vs. right knee extension rate during the drive phase, rep by rep, for the most recent bilateral lift with a detected asymmetry ({set}), a consistent lean to one side across reps is the load-management signal, not any single rep.", {
                    set: `${t.date(parseISO(latestLegDriveSet.date), { month: "short", day: "numeric" })} · ${t("Set {n}", { n: latestLegDriveSet.setNumber })}`,
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={latestLegDriveSet.legDriveAsymmetry!} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="repNumber" tick={{ fontSize: 11 }} tickFormatter={(v) => t("Rep {n}", { n: v })} />
                    <YAxis tick={{ fontSize: 11 }} width={48} unit="°/s" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="leftDriveDegPerSec"
                      name={t("Left leg")}
                      color={TREND_COLORS[0]}
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="rightDriveDegPerSec"
                      name={t("Right leg")}
                      color={TREND_COLORS[1]}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {latestRepDecaySet && !hiddenCharts.has("repDecay") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Rep-by-Rep Velocity Decay")}</CardTitle>
                <CardDescription>
                  {t("Peak concentric velocity, rep by rep, for the most recent multi-rep tracked set ({set}), the drop-off across a set is the actual autoregulation signal, not just the set's best rep. Time to peak velocity is how long into each rep that peak was reached, a rep still accelerating right up to lockout reads very differently from one that peaked early and decelerated the rest of the way, even at the same total duration.", {
                    set: `${t.date(parseISO(latestRepDecaySet.date), { month: "short", day: "numeric" })} · ${t("Set {n}", { n: latestRepDecaySet.setNumber })}`,
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={latestRepDecaySet.repBreakdown!} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="repNumber" tick={{ fontSize: 11 }} tickFormatter={(v) => t("Rep {n}", { n: v })} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={48} unit=" m/s" />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} width={40} unit="s" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="left"
                      dataKey="peakVelocityMps"
                      name={t("Peak velocity")}
                      color="hsl(var(--primary))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      yAxisId="right"
                      dataKey="timeToPeakVelocitySeconds"
                      name={t("Time to peak velocity")}
                      color="#f59e0b"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasVelocity && !hiddenCharts.has("tempo") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Tempo")}</CardTitle>
                <CardDescription>{t("Average concentric vs. eccentric duration per set.")}</CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={32} tickFormatter={(v) => `${v}`} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="concentricSeconds"
                      name={t("Concentric")}
                      color="hsl(var(--success))"
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="eccentricSeconds"
                      name={t("Eccentric")}
                      color="#a855f7"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasRom && !hiddenCharts.has("rom") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Range of Motion")}</CardTitle>
                <CardDescription>
                  {t("Average per-rep vertical travel during the concentric (lifting) phase, per tracked set, a shrinking number over time can mean the depth is creeping up even while the weight goes up too.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} unit="cm" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="romCm"
                      name={t("Avg. ROM")}
                      color="hsl(var(--success))"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {faultCodesSeen.length > 0 && !hiddenCharts.has("faultTrend") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Form Fault Trend")}</CardTitle>
                <CardDescription>
                  {t("Share of tracked sets flagging each fault, by week, turns a one-off in-session flag into something to actually program around: is it improving, or is it stuck?")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={faultTrendData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} unit="%" domain={[0, 100]} />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {faultCodesSeen.map((code, i) => (
                      <TrendSeries
                        key={code}
                        chartType={chartType}
                        dataKey={code}
                        name={FAULT_NAMES[code] ? t(FAULT_NAMES[code]) : code}
                        color={TREND_COLORS[i % TREND_COLORS.length]}
                      />
                    ))}
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {hasAsymmetryTrend && !hiddenCharts.has("asymmetryTrend") && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Asymmetry Trend")}</CardTitle>
                <CardDescription>
                  {t("Average left/right drive imbalance by week, for sets where one side clearly dominated the reps, a single lopsided set is a data point, favoring the same side for weeks in a row is a load-management flag worth programming around.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={asymmetryTrendData} margin={{ left: 4, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={40} unit="%" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
                      formatter={(value, name, item) => {
                        const side =
                          item.dataKey === "legAsymmetryPercent"
                            ? item.payload.legDominantSide
                            : item.payload.armDominantSide;
                        return [t("{value}% favoring {side}", { value: String(value), side: side ?? "?" }), name];
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="legAsymmetryPercent"
                      name={t("Leg drive")}
                      color={TREND_COLORS[0]}
                    />
                    <TrendSeries
                      chartType={chartType}
                      dataKey="armAsymmetryPercent"
                      name={t("Arm drive")}
                      color={TREND_COLORS[1]}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
          </>
          )}

          {viewMode === "trends" && (
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
              <CardTitle>{t("Every Data Point")}</CardTitle>
              <CsvExportButton
                filename="every-data-point.csv"
                testId="button-export-data-points"
                note={`Bar speed, power and range of motion are camera numbers. ${CAMERA_ACCURACY_INLINE}`}
                header={["Date", "Set", "Reps", "Weight", "Unit", "Est. 1RM", "RPE", "PR", "Peak m/s", "Mean m/s", "Peak W", "Mean W", "ROM cm", "Bar path dev cm"]}
                rows={points.map((p) => [p.date, p.setNumber, p.reps, p.weight, p.weightUnit, p.estimatedOneRm, p.rpe, p.isPR ? "yes" : "", p.peakVelocityMps, p.meanVelocityMps, p.peakPowerWatts, p.meanPowerWatts, p.romCm, p.barPathDeviationCm])}
              />
              </div>
              <CardDescription>{t("The complete raw history across every logged date.")}</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] uppercase text-muted-foreground">
                    <th className="py-1.5 pr-3">{t("Date")}</th>
                    <th className="py-1.5 pr-3">{t("Set")}</th>
                    <th className="py-1.5 pr-3">{t("Reps")}</th>
                    <th className="py-1.5 pr-3">{t("Weight")}</th>
                    <th className="py-1.5 pr-3">{t("Est. 1RM")}</th>
                    <th className="py-1.5 pr-3">{t("RPE")}</th>
                    <th className="py-1.5 pr-3">{t("Peak m/s")}</th>
                    <th className="py-1.5 pr-3">{t("Power (W)")}</th>
                    <th className="py-1.5 pr-3">{t("Path (cm)")}</th>
                    <th className="py-1.5 pr-3">{t("Jump ({unit})", { unit: distanceUnit })}</th>
                    <th className="py-1.5 pr-3">{t("Swing Sep (°)")}</th>
                    <th className="py-1.5 pr-3">{t("Med Ball (m/s)")}</th>
                    <th className="py-1.5 pr-3">{t("KB Swing (m/s)")}</th>
                    <th className="py-1.5 pr-3">{t("Sled (yd/s)")}</th>
                    <th className="py-1.5 pr-3">{t("Flags")}</th>
                    <th className="py-1.5 pr-3">{t("Video")}</th>
                    <th className="py-1.5">{t("PR")}</th>
                  </tr>
                </thead>
                <tbody>
                  {chartData.map((p, i) => (
                    <tr
                      key={i}
                      className={cn(
                        "border-b border-border/50",
                        p.isPR && "bg-amber-400/10",
                      )}
                    >
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        {formatDate(parseISO(p.date), { month: "short", day: "numeric" })}
                      </td>
                      <td className="py-1.5 pr-3">{p.setNumber}</td>
                      <td className="py-1.5 pr-3">{p.reps ?? "-"}</td>
                      <td className="py-1.5 pr-3">{formatSetWeight(p)}</td>
                      <td className="py-1.5 pr-3">{p.estimatedOneRm ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.rpe ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.peakVelocityMps ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.peakPowerWatts ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.barPathDeviationCm ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.jumpHeightCm ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.swingSeparationDeg ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.medBallPeakSpeedMps ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.kbSwingPeakSpeedMps ?? "-"}</td>
                      <td className="py-1.5 pr-3">{p.horizontalLoadAvgSpeedYardsPerSec ?? "-"}</td>
                      <td className="py-1.5 pr-3">
                        {p.formFaults && p.formFaults.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setViewingFaults({ date: p.date, setNumber: p.setNumber, faults: p.formFaults! })
                            }
                            aria-label={t.plural(p.formFaults.length, "{count} form flag on this set", "{count} form flags on this set")}
                            className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-amber-500 hover:bg-amber-500/20"
                          >
                            <Flag className="h-3 w-3" />
                            <span className="text-[10px] font-semibold">{p.formFaults.length}</span>
                          </button>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="py-1.5 pr-3">
                        {p.formCheckVideoUrl ? (
                          <button
                            type="button"
                            onClick={() => {
                              setVideoPreviewError(false);
                              setVideoPreview({
                                url: p.formCheckVideoUrl!,
                setId: p.setId ?? null,
                                flag: p.formCheckFlag,
                                label: `${formatDate(parseISO(p.date), { month: "short", day: "numeric" })} · ${translate("Set {n}", { n: p.setNumber })}`,
                              });
                            }}
                            className="flex items-center gap-1 text-primary hover:underline"
                          >
                            <Video className="h-3.5 w-3.5" />
                            {t("Watch")}
                            {p.formCheckFlag === "best" && <ThumbsUp className="h-3 w-3 text-success" />}
                            {p.formCheckFlag === "worst" && <ThumbsDown className="h-3 w-3 text-destructive" />}
                          </button>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="py-1.5">
                        {p.isPR && <Crown className="h-3.5 w-3.5 text-amber-400" />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          )}

          <Dialog open={!!videoPreview} onOpenChange={(o) => !o && setVideoPreview(null)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {videoPreview?.label}
                  {videoPreview?.flag === "best" && (
                    <Badge className="gap-1 bg-success/15 text-success hover:bg-success/15">
                      <ThumbsUp className="h-3 w-3" />
                      {t("Best")}
                    </Badge>
                  )}
                  {videoPreview?.flag === "worst" && (
                    <Badge className="gap-1 bg-destructive/15 text-destructive hover:bg-destructive/15">
                      <ThumbsDown className="h-3 w-3" />
                      {t("Worst")}
                    </Badge>
                  )}
                </DialogTitle>
              </DialogHeader>
              {videoPreview && videoPreviewError && (
                <div className="rounded-md border border-border bg-secondary/30 p-4 text-center text-sm text-muted-foreground">
                  {t("This video couldn't be loaded, it may not have finished uploading, or the file is missing.")}
                </div>
              )}
              {videoPreview && !videoPreviewError && (
                <>
                  <video
                    src={videoPreview.url}
                    controls
                    playsInline
                    className="w-full rounded-md bg-black"
                    onError={() => setVideoPreviewError(true)}
                  />
                  <Button variant="outline" onClick={() => setAnalyzingVideo(true)}>
                    <Wand2 className="h-4 w-4" />
                    {t("Analysis Tools")}
                  </Button>
                </>
              )}
            </DialogContent>
          </Dialog>
          {videoPreview && (
            <VideoAnalysisDialog
              open={analyzingVideo}
              onOpenChange={setAnalyzingVideo}
              videoUrl={videoPreview.url}
              title={videoPreview.label}
              framesUrl={videoPreview.setId != null ? `/api/coach/roster/${athleteId}/clips/${videoPreview.setId}/frames` : null}
            />
          )}
          <Dialog open={!!viewingFaults} onOpenChange={(o) => !o && setViewingFaults(null)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Flag className="h-4 w-4 text-amber-500" />
                  {viewingFaults && `${t.date(parseISO(viewingFaults.date), { month: "short", day: "numeric" })} · ${t("Set {n}", { n: viewingFaults.setNumber })}`}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-2">
                {viewingFaults?.faults.map((f) => (
                  <div key={f.code} className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 text-sm">
                    {f.label}
                  </div>
                ))}
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
        </TabsContent>

        <TabsContent value="videos">
          <VideosTab
            roster={roster}
            rosterFailed={rosterFailed}
            athleteId={athleteId}
            onAthleteChange={handleAthleteChange}
            athleteSearch={athleteSearch}
            onAthleteSearchChange={setAthleteSearch}
          />
        </TabsContent>

        <TabsContent value="skills">
          {/* THE CAVEAT IS PER TAB, BECAUSE THE PAGE'S OTHER ONE IS INSIDE TabsContent
              value="performance" and so is invisible from here. Every number on this tab comes off
              the camera -- sprint splits and speed, hip-shoulder separation, arm slot, weight
              transfer -- and SkillsTrendsPanel carried no caveat at all, which
              camera-caveat-coverage.test.ts could not see because it walked client/src/pages and
              this is a component. Dismissible, matching the Performance tab: this is one athlete's
              trend read by a coach who knows them, which is the distinction that file draws
              against a leaderboard's permanent one. */}
          <CameraMetricCaveat dismissible className="mb-4" />
          <SkillsTab
            roster={roster}
            rosterFailed={rosterFailed}
            athleteId={athleteId}
            onAthleteChange={handleAthleteChange}
            athleteSearch={athleteSearch}
            onAthleteSearchChange={setAthleteSearch}
          />
        </TabsContent>

        <TabsContent value="trends">
          {/* THREE OF THESE METRICS CAN BE CAMERA-WRITTEN AND NOTHING ON THE ROW SAYS WHICH.
              recordCameraTimedCombineResult (server/storage.ts) writes a video-timed 40, pro
              agility and 3-cone straight into users.fortyYardDash / proAgilitySeconds /
              threeConeSeconds, and there is no provenance column -- so a number here may be
              camera-timed or may be a stopwatch, and only "may" is an honest claim about it. Same
              argument, same columns, as the progress-report email's caveat of 2026-10-09. */}
          <CameraMetricCaveat dismissible className="mb-4" />
          <TeamTrends />
        </TabsContent>

        <TabsContent value="classes">
          <CoachClassAnalyticsTab />
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

/** Wrapper around SkillsTrendsPanel that handles athlete selection and the
 * empty states -- same split VideosTab uses (this file owns picking who,
 * the imported panel owns what to show once someone's picked), so
 * SkillsTrendsPanel itself stays reusable without knowing about the
 * roster/search plumbing this page already lifts. */
function SkillsTab({
  roster,
  rosterFailed,
  athleteId,
  onAthleteChange,
  athleteSearch,
  onAthleteSearchChange,
}: {
  roster: RosterEntry[];
  rosterFailed?: boolean;
  athleteId: string;
  onAthleteChange: (id: string) => void;
  athleteSearch: string;
  onAthleteSearchChange: (value: string) => void;
}) {
  const t = useT();
  const athleteName = roster.find((a) => String(a.id) === athleteId)?.name;
  return (
    <div className="space-y-4">
      <AthletePickerField
        roster={roster}
        rosterFailed={rosterFailed}
        athleteId={athleteId}
        onChange={onAthleteChange}
        search={athleteSearch}
        onSearchChange={onAthleteSearchChange}
      />

      {!athleteId ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Users className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{t("Pick an athlete to see their Skills tracking history.")}</p>
          </CardContent>
        </Card>
      ) : (
        <SkillsTrendsPanel athleteId={athleteId} athleteName={athleteName} />
      )}
    </div>
  );
}

/** Athlete search + select, shared by the Performance and Videos tabs so
 * picking an athlete on one carries over to the other (both tabs read the
 * same lifted athleteId state in CoachAnalytics). */
function AthletePickerField({
  roster,
  rosterFailed,
  athleteId,
  onChange,
  search,
  onSearchChange,
}: {
  roster: RosterEntry[];
  /** The roster read failed, so `roster` being empty says nothing about the roster. */
  rosterFailed?: boolean;
  athleteId: string;
  onChange: (id: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
}) {
  const t = useT();
  const filtered = search.trim()
    ? roster.filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()))
    : roster;
  return (
    <div className="space-y-1.5">
      <label className="label-xs">{t("Athlete")}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t("Search athletes…")}
          className="mb-1.5 h-8 pl-8 text-sm"
        />
      </div>
      <Select value={athleteId} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue placeholder={t("Select an athlete")} />
        </SelectTrigger>
        <SelectContent>
          {filtered.length === 0 && (
            // Two different situations, and one message for both read as a bug on a brand-new
            // account. A coach with an empty roster opened Analytics, was told to pick an
            // athlete, opened the picker, and read "No athletes match" -- copy written for a
            // failed search, with no hint that the answer is to invite someone first.
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              {rosterFailed
                ? t("We couldn't load your roster.")
                : roster.length === 0
                  ? t("No athletes yet, invite one from Roster and their history shows up here.")
                  : t("No athletes match")}
            </p>
          )}
          {filtered.map((a) => (
            <SelectItem key={a.id} value={String(a.id)}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type FormCheckVideoRow = {
  id: number;
  date: string;
  setNumber: number;
  videoUrl: string;
  flag: "best" | "worst" | null;
  exerciseName: string;
};

type SkillSessionVideoRow = {
  id: number;
  trackingLevel: string;
  videoUrl: string;
  coachAnnotationUrl: string | null;
  createdAt: string;
  skillExerciseName: string;
};

type VideoItem = {
  key: string;
  kind: "lift" | "skill";
  exerciseName: string;
  date: string;
  label: string;
  videoUrl: string;
  flag: "best" | "worst" | null;
  /** A lift clip's set row id, for fetching its saved skeleton. Null for a skill clip. */
  setId: number | null;
};

/** Every recorded video for one athlete in one place -- form-check clips
 * from strength sets and Skills clips both, which otherwise only ever
 * surfaced buried inside a specific exercise's raw data table (strength) or
 * a wholly separate roster dialog (Skills). Filtering follows the same
 * "player, then lift" flow as the Performance tab, sharing its athlete
 * selection and its pinned-lift picker. */
function VideosTab({
  roster,
  rosterFailed,
  athleteId,
  onAthleteChange,
  athleteSearch,
  onAthleteSearchChange,
}: {
  roster: RosterEntry[];
  rosterFailed?: boolean;
  athleteId: string;
  onAthleteChange: (id: string) => void;
  athleteSearch: string;
  onAthleteSearchChange: (value: string) => void;
}) {
  const t = useT();
  const [liftFilter, setLiftFilter] = useState("");
  const [watching, setWatching] = useState<{ url: string; title: string; framesUrl: string | null } | null>(null);

  const { data: liftVideos = [], isLoading: liftLoading, isError: liftFailed, refetch: refetchLift } = useQuery<FormCheckVideoRow[]>({
    queryKey: ["/api/coach/roster", athleteId, "form-check-videos"],
    queryFn: () => getJson(`/api/coach/roster/${athleteId}/form-check-videos`),
    enabled: !!athleteId,
  });

  const { data: skillVideos = [], isLoading: skillLoading, isError: skillFailed } = useQuery<SkillSessionVideoRow[]>({
    queryKey: ["/api/coach/roster", athleteId, "skill-sessions"],
    queryFn: () => getJson(`/api/coach/roster/${athleteId}/skill-sessions`),
    enabled: !!athleteId,
  });

  const allVideos: VideoItem[] = [
    ...liftVideos.map((v) => ({
      key: `lift-${v.id}`,
      kind: "lift" as const,
      exerciseName: v.exerciseName,
      date: v.date,
      label: `${formatDate(parseISO(v.date), { month: "short", day: "numeric", year: "numeric" })} · ${translate("Set {n}", { n: v.setNumber })}`,
      videoUrl: v.videoUrl,
      flag: v.flag,
      setId: v.id,
    })),
    ...skillVideos.map((v) => ({
      key: `skill-${v.id}`,
      kind: "skill" as const,
      exerciseName: v.skillExerciseName,
      date: v.createdAt,
      label: formatDate(parseISO(v.createdAt), { month: "short", day: "numeric", year: "numeric" }),
      videoUrl: v.videoUrl,
      flag: null,
      setId: null,
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const availableLiftNames = Array.from(new Set(allVideos.map((v) => v.exerciseName))).sort();
  const filteredVideos = liftFilter ? allVideos.filter((v) => v.exerciseName === liftFilter) : allVideos;
  const athleteName = roster.find((a) => String(a.id) === athleteId)?.name;
  const loading = liftLoading || skillLoading;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AthletePickerField
          roster={roster}
          rosterFailed={rosterFailed}
          athleteId={athleteId}
          onChange={(id) => {
            onAthleteChange(id);
            setLiftFilter("");
          }}
          search={athleteSearch}
          onSearchChange={onAthleteSearchChange}
        />
        <div className="space-y-1.5">
          <label className="label-xs">
            {t("Lift (optional)")}
          </label>
          {athleteId ? (
            <PinnedExercisePicker options={availableLiftNames} value={liftFilter} onChange={setLiftFilter} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("Pick an athlete first")}</p>
          )}
        </div>
      </div>

      {!athleteId && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Users className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{t("Pick an athlete to see every video they've recorded.")}</p>
          </CardContent>
        </Card>
      )}

      {athleteId && (liftFailed || skillFailed) && (
        <Card>
          <CardContent className="py-16">
            <ReadFailed what={t("this athlete's videos")} onRetry={() => void refetchLift()} />
          </CardContent>
        </Card>
      )}

      {athleteId && !liftFailed && !skillFailed && !loading && allVideos.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Video className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{t("No videos recorded yet for {name}.", { name: athleteName ?? t("this athlete") })}</p>
          </CardContent>
        </Card>
      )}

      {athleteId && !loading && allVideos.length > 0 && filteredVideos.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Video className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{t("No {lift} videos yet for {name}.", { lift: t.exercise(liftFilter), name: athleteName ?? t("this athlete") })}</p>
          </CardContent>
        </Card>
      )}

      {athleteId && filteredVideos.length > 0 && (
        <div className="divide-y divide-border rounded-md border border-border">
          {filteredVideos.map((v) => (
            <div key={v.key} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                    v.kind === "skill" ? "bg-teal-500/15 text-teal-400" : "bg-primary/15 text-primary",
                  )}
                >
                  {v.kind === "skill" ? <Activity className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                </div>
                <div>
                  <p className="text-sm font-semibold">{t.exercise(v.exerciseName)}</p>
                  <p className="text-xs text-muted-foreground">{v.label}</p>
                </div>
                {v.flag === "best" && (
                  <Badge className="gap-1 bg-success/15 text-success hover:bg-success/15">
                    <ThumbsUp className="h-3 w-3" />
                    {t("Best")}
                  </Badge>
                )}
                {v.flag === "worst" && (
                  <Badge className="gap-1 bg-destructive/15 text-destructive hover:bg-destructive/15">
                    <ThumbsDown className="h-3 w-3" />
                    {t("Worst")}
                  </Badge>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setWatching({
                    url: v.videoUrl,
                    title: `${t.exercise(v.exerciseName)} — ${v.label}`,
                    framesUrl: v.setId != null ? `/api/coach/roster/${athleteId}/clips/${v.setId}/frames` : null,
                  })
                }
              >
                <Wand2 className="h-3.5 w-3.5" />
                {t("Watch")}
              </Button>
            </div>
          ))}
        </div>
      )}

      {watching && (
        <VideoAnalysisDialog
          open={!!watching}
          onOpenChange={(o) => !o && setWatching(null)}
          videoUrl={watching.url}
          title={watching.title}
          framesUrl={watching.framesUrl}
        />
      )}
    </div>
  );
}

/** Shared dark-theme tooltip content for the ACWR and weekly-load trend
 * charts below -- Recharts' default <Tooltip> ships light-mode inline
 * styles, so a chart-native custom content is needed to read cleanly
 * against this app's dark surfaces. Mirrors the frosted-glass language
 * already used by Card/Popover (see components/ui/popover.tsx). */
function ChartTooltipContent({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string | number; name?: string | number; value?: string | number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-white/10 bg-card/95 px-3 py-2 text-xs shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_16px_40px_-16px_rgba(0,0,0,0.7)] backdrop-blur-xl backdrop-saturate-150">
      {label && <p className="mb-1 font-medium text-foreground">{label}</p>}
      <div className="space-y-0.5">
        {payload.map((entry, i) => (
          <div key={`${entry.dataKey ?? i}`} className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="ml-auto font-semibold text-foreground">{entry.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Builds a Recharts custom `dot` renderer that keeps the line/area
 * otherwise dot-free (or at `baseRadius` for every point, if given) and
 * draws a larger, outlined dot only on the most recent point, so the eye
 * lands on "where things are right now." */
function makeEndpointDot(opts: { dataLength: number; color: string; radius?: number; baseRadius?: number }) {
  const { dataLength, color, radius = 5, baseRadius } = opts;
  return (props: { cx?: number; cy?: number; index?: number }) => {
    const { cx, cy, index = -1 } = props;
    if (cx == null || cy == null) {
      return <circle cx={0} cy={0} r={0} fill="none" key={`endpoint-dot-${index}`} />;
    }
    const isLast = index === dataLength - 1;
    if (!isLast) {
      return baseRadius ? (
        <circle
          key={`endpoint-dot-${index}`}
          cx={cx}
          cy={cy}
          r={baseRadius}
          fill={color}
          stroke="hsl(var(--card))"
          strokeWidth={1}
        />
      ) : (
        <circle cx={cx} cy={cy} r={0} fill="none" key={`endpoint-dot-${index}`} />
      );
    }
    return (
      <circle
        key={`endpoint-dot-${index}`}
        cx={cx}
        cy={cy}
        r={radius}
        fill={color}
        stroke="hsl(var(--card))"
        strokeWidth={2}
      />
    );
  };
}

/** Custom <Legend> content so hovering a series highlights it in the app's
 * accent color -- the same hover language buttons/tabs/badges already use --
 * which Recharts' built-in legend content has no hook for. Mirrors
 * ChartTooltipContent's swatch-dot + label shape, just made hoverable. */
function ChartLegendContent({
  payload,
  fontSize = 12,
}: {
  payload?: Array<{ value?: string; color?: string; dataKey?: string | number }>;
  fontSize?: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  if (!payload?.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-4" style={{ fontSize }}>
      {payload.map((entry, i) => {
        const key = String(entry.dataKey ?? entry.value ?? i);
        const isHovered = hovered === key;
        return (
          <div
            key={key}
            className="flex cursor-default items-center gap-1.5"
            onMouseEnter={() => setHovered(key)}
            onMouseLeave={() => setHovered(null)}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full transition-colors"
              style={{ backgroundColor: isHovered ? "hsl(var(--primary))" : entry.color }}
            />
            <span
              className={cn("transition-colors", isHovered ? "font-semibold" : "text-muted-foreground")}
              style={isHovered ? { color: "hsl(var(--primary))" } : undefined}
            >
              {entry.value}
            </span>
          </div>
        );
      })}
    </div>
  );
}

type AcwrPoint = {
  date: string;
  acuteLoad: number;
  chronicLoad: number;
  ratio: number | null;
  level: AcwrRiskLevel;
};

/** Acute:chronic training-load ratio for the selected athlete -- a general
 * injury-risk-management signal (see shared/load.ts), not exercise-specific,
 * so it lives at the whole-athlete overview level rather than inside a
 * single exercise's chart. Absent/flat when there isn't enough logged
 * training yet for a real ratio, same convention as the rest of this page. */
const ACWR_WINDOW_OPTIONS = [
  { label: "30d", days: 30 },
  { label: "60d", days: 60 },
  { label: "90d", days: 90 },
  { label: "180d", days: 180 },
];

function AcwrTrendCard({ athleteId }: { athleteId: string }) {
  const t = useT();
  const [windowDays, setWindowDays] = useState(60);
  const { data: history = [], isLoading, isError, refetch } = useQuery<AcwrPoint[]>({
    queryKey: ["/api/coach/roster", athleteId, "acwr-history", windowDays],
    queryFn: () => getJson(`/api/coach/roster/${athleteId}/acwr-history?days=${windowDays}`),
    enabled: !!athleteId,
  });

  const chartData = history.map((p) => ({
    label: formatDate(parseISO(p.date), { month: "short", day: "numeric" }),
    acute: Math.round(p.acuteLoad),
    chronic: Math.round(p.chronicLoad),
  }));
  const latest = history[history.length - 1];
  const hasEnoughData = history.some((p) => p.acuteLoad > 0 || p.chronicLoad > 0);

  if (isLoading && history.length === 0) {
    return (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <Skeleton className="h-7 w-48 rounded-md" />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-12 w-full rounded-md" />
          <Skeleton className="h-56 w-full rounded-md" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              {t("Training Load (ACWR)")}
            </CardTitle>
            <CsvExportButton
              filename="training-load-acwr.csv"
              testId="button-export-acwr"
              header={["Date", "Acute load", "Chronic load", "Ratio", "Level"]}
              rows={history.map((h) => [h.date, h.acuteLoad, h.chronicLoad, h.ratio, h.level])}
            />
            <CardDescription>
              {t("Acute (7-day) vs. chronic (28-day average) load, from logged volume. A general load-management guideline, not a medical diagnosis.")}
            </CardDescription>
          </div>
          <RadioChipGroup
            label=""
            className="[&>p]:hidden"
            options={ACWR_WINDOW_OPTIONS.map((o) => o.label)}
            value={ACWR_WINDOW_OPTIONS.find((o) => o.days === windowDays)?.label ?? "60d"}
            onChange={(label) => {
              const match = ACWR_WINDOW_OPTIONS.find((o) => o.label === label);
              if (match) setWindowDays(match.days);
            }}
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* This card carries the acute:chronic workload ratio, which is an injury-risk
            signal. "No training load logged" off a failed read is the same false all-clear
            the wellness badge used to give, and it comes with advice -- try a wider
            window -- that cannot help. */}
        {isError ? (
          <ReadFailed what={t("this athlete's training load")} onRetry={() => void refetch()} />
        ) : !hasEnoughData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("No training load logged in the last {count} days, try a wider window.", { count: windowDays })}
          </p>
        ) : (
          <>
            {latest?.ratio != null && (
              <div className="flex items-center justify-between rounded-md border border-border p-3 text-sm">
                <span className="text-muted-foreground">{t("Current ratio")}</span>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{latest.ratio.toFixed(2)}</span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                      ACWR_RISK_CLASSNAME[latest.level],
                    )}
                  >
                    {t(ACWR_RISK_LABEL[latest.level])}
                  </span>
                </div>
              </div>
            )}
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ left: 4, right: 12 }}>
                  <defs>
                    <linearGradient id="acwrTrendAcuteFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="acwrTrendChronicFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="hsl(var(--muted-foreground))" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="hsl(var(--muted-foreground))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={40} />
                  <Tooltip
                    content={<ChartTooltipContent />}
                    cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1 }}
                  />
                  <Legend content={<ChartLegendContent />} />
                  <Area
                    type="monotone"
                    dataKey="acute"
                    name={t("Acute (7d)")}
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    fill="url(#acwrTrendAcuteFill)"
                    dot={makeEndpointDot({ dataLength: chartData.length, color: "hsl(var(--primary))", radius: 5 })}
                    activeDot={{ r: 5, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="chronic"
                    name={t("Chronic (28d avg)")}
                    stroke="hsl(var(--muted-foreground))"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    fill="url(#acwrTrendChronicFill)"
                    dot={makeEndpointDot({ dataLength: chartData.length, color: "hsl(var(--muted-foreground))", radius: 4 })}
                    activeDot={{ r: 4, fill: "hsl(var(--muted-foreground))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

type WeeklyLoadPoint = { weekStart: string; totalVolume: number; totalSets: number; avgIntensity: number };

/** Week-by-week volume (total load lifted) and intensity (average load per
 * rep) for the selected athlete -- whole-athlete like the ACWR chart above,
 * not exercise-specific, since it's meant to answer "is this athlete's
 * overall training getting heavier/lighter over time," not one lift's
 * progression (that's what the per-exercise chart further down is for). */
const WEEKLY_LOAD_WINDOW_OPTIONS = [
  { label: "8wk", weeks: 8 },
  { label: "12wk", weeks: 12 },
  { label: "26wk", weeks: 26 },
  { label: "52wk", weeks: 52 },
];

function WeeklyLoadTrendCard({ athleteId }: { athleteId: string }) {
  const t = useT();
  const [windowWeeks, setWindowWeeks] = useState(12);
  const { data: series = [], isLoading, isError, refetch } = useQuery<WeeklyLoadPoint[]>({
    queryKey: ["/api/coach/roster", athleteId, "weekly-load", windowWeeks],
    queryFn: () => getJson(`/api/coach/roster/${athleteId}/weekly-load?weeks=${windowWeeks}`),
    enabled: !!athleteId,
  });

  const chartData = series.map((p) => ({
    label: formatDate(parseISO(p.weekStart), { month: "short", day: "numeric" }),
    volume: Math.round(p.totalVolume),
    intensity: Math.round(p.avgIntensity),
    sets: p.totalSets,
  }));
  const hasEnoughData = series.some((p) => p.totalVolume > 0);

  if (isLoading && series.length === 0) {
    return (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-4 w-80 max-w-full" />
            </div>
            <Skeleton className="h-7 w-48 rounded-md" />
          </div>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full rounded-md" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Weight className="h-5 w-5" />
              {t("Volume & Intensity")}
            </CardTitle>
            <CsvExportButton
              filename="volume-intensity.csv"
              testId="button-export-weekly-load"
              header={["Week starting", "Total volume", "Total sets", "Average load per rep"]}
              rows={series.map((w) => [w.weekStart, w.totalVolume, w.totalSets, w.avgIntensity])}
            />
            <CardDescription>
              {t("Weekly training load, total volume lifted (bars) vs. average weight per rep (line). Only counts sets logged with a numeric weight.")}
            </CardDescription>
          </div>
          <RadioChipGroup
            label=""
            className="[&>p]:hidden"
            options={WEEKLY_LOAD_WINDOW_OPTIONS.map((o) => o.label)}
            value={WEEKLY_LOAD_WINDOW_OPTIONS.find((o) => o.weeks === windowWeeks)?.label ?? "12wk"}
            onChange={(label) => {
              const match = WEEKLY_LOAD_WINDOW_OPTIONS.find((o) => o.label === label);
              if (match) setWindowWeeks(match.weeks);
            }}
          />
        </div>
      </CardHeader>
      <CardContent>
        {isError ? (
          <ReadFailed what={t("this athlete's weekly load")} onRetry={() => void refetch()} />
        ) : !hasEnoughData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("No training load logged in the last {count} weeks, try a wider window.", { count: windowWeeks })}
          </p>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ left: 4, right: 12 }}>
                <defs>
                  <linearGradient id="weeklyLoadIntensityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--muted-foreground))" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="hsl(var(--muted-foreground))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="volume" tick={{ fontSize: 11 }} width={50} />
                <YAxis yAxisId="intensity" orientation="right" tick={{ fontSize: 11 }} width={50} />
                <Tooltip
                  content={<ChartTooltipContent />}
                  cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1, fill: "hsl(var(--muted))", fillOpacity: 0.12 }}
                />
                <Legend content={<ChartLegendContent />} />
                <Bar
                  yAxisId="volume"
                  dataKey="volume"
                  name={t("Total Volume")}
                  fill="hsl(var(--primary))"
                  radius={[3, 3, 0, 0]}
                />
                <Area
                  yAxisId="intensity"
                  type="monotone"
                  dataKey="intensity"
                  name={t("Avg Load/Rep")}
                  stroke="hsl(var(--muted-foreground))"
                  strokeWidth={2}
                  fill="url(#weeklyLoadIntensityFill)"
                  dot={makeEndpointDot({
                    dataLength: chartData.length,
                    color: "hsl(var(--muted-foreground))",
                    radius: 6,
                    baseRadius: 3,
                  })}
                  activeDot={{ r: 5, fill: "hsl(var(--muted-foreground))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type TrendPoint = { athleteId: number; athleteName: string; date: string; value: number };

const TREND_COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--chart-2))",
  "#f59e0b",
  "#a855f7",
  "#22c55e",
  "#ef4444",
  "#06b6d4",
  "#ec4899",
];

/** One line per athlete for a chosen testing metric, so a coach can see team-wide
 * trends rather than just one athlete at a time. Reuses the automatic snapshot
 * history built from profile-edit testing fields -- no separate data entry. */
function TeamTrends() {
  const t = useT();
  const [metric, setMetric] = useState<TestingMetricKey>("fortyYardDash");

  const { data: points = [], isLoading, isError: trendsFailed, refetch: refetchTrends } = useQuery<TrendPoint[]>({
    queryKey: ["/api/coach/testing-trends", metric],
    queryFn: () => getJson(`/api/coach/testing-trends?metric=${metric}`),
  });

  const activeMetric = TESTING_METRICS.find((m) => m.key === metric)!;
  const athletes = Array.from(new Set(points.map((p) => p.athleteName))).sort();
  const dates = Array.from(new Set(points.map((p) => p.date))).sort();

  const chartData = dates.map((date) => {
    const row: Record<string, string | number> = { label: formatDate(parseISO(date), { month: "short", day: "numeric" }) };
    for (const p of points.filter((pt) => pt.date === date)) {
      row[p.athleteName] = p.value;
    }
    return row;
  });

  return (
    <div className="space-y-4">
      <RadioChipGroup
        label={t("Metric")}
        options={TESTING_METRICS.map((m) => m.label)}
        value={activeMetric.label}
        onChange={(label) => {
          const match = TESTING_METRICS.find((m) => m.label === label);
          if (match) setMetric(match.key);
        }}
      />

      {isLoading ? (
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-80 w-full rounded-md" />
          </CardContent>
        </Card>
      ) : trendsFailed ? (
        <Card>
          <CardContent className="py-16">
            <ReadFailed
              what={t("{metric} history", { metric: t(activeMetric.label).toLowerCase() })}
              onRetry={() => void refetchTrends()}
            />
          </CardContent>
        </Card>
      ) : athletes.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <TrendingUp className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">
              {t("No {metric} entries recorded for your team yet.", { metric: t(activeMetric.label).toLowerCase() })}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
            <CardTitle>{t("{metric} — Team Trend", { metric: t(activeMetric.label) })}</CardTitle>
            <CsvExportButton
              filename="team-trend.csv"
              testId="button-export-team-trend"
              header={["Athlete", "Date", `${activeMetric.label} (${activeMetric.unit})`]}
              rows={points.map((p) => [p.athleteName, p.date, p.value])}
            />
            </div>
            <CardDescription>
              {t("Every athlete with a recorded {metric} ({unit}), over time.", { metric: t(activeMetric.label).toLowerCase(), unit: activeMetric.unit })}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ left: 4, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={44} domain={["auto", "auto"]} />
                <Tooltip
                  contentStyle={{
                    background: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {athletes.map((name, i) => (
                  <Line
                    key={name}
                    type="monotone"
                    dataKey={name}
                    stroke={TREND_COLORS[i % TREND_COLORS.length]}
                    strokeWidth={2}
                    connectNulls
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

type CoachClassLessonFunnelRow = { lessonNumber: number; title: string; started: number; passed: number };
type CoachClassAnalyticsRow = {
  id: number;
  name: string;
  isForgeOfficial: boolean;
  lessonCount: number;
  enrolledCount: number;
  completedCount: number;
  completionRate: number;
  lessons: CoachClassLessonFunnelRow[];
};
type CoachClassAnalytics = {
  totalClasses: number;
  totalEnrollments: number;
  totalCompletions: number;
  classes: CoachClassAnalyticsRow[];
};

function coachClassPct(n: number) {
  return `${Math.round(n * 100)}%`;
}

function CoachClassFunnelRow({ row }: { row: CoachClassAnalyticsRow }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 p-3 text-left"
      >
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
            {row.name}
            {row.isForgeOfficial && (
              <Badge variant="outline" className="text-[10px]">
                {t("FORGE")}
              </Badge>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {t.plural(row.lessonCount, "{count} lesson", "{count} lessons")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-4 text-xs">
          <span className="flex items-center gap-1 text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            {row.enrolledCount}
          </span>
          <span className="flex items-center gap-1 text-muted-foreground">
            <Trophy className="h-3.5 w-3.5" />
            {row.enrolledCount > 0 ? coachClassPct(row.completionRate) : "–"}
          </span>
          {open ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
      </button>
      {open && (
        <div className="border-t border-border p-3">
          {row.enrolledCount === 0 ? (
            <p className="py-2 text-center text-xs text-muted-foreground">{t("No enrollments yet.")}</p>
          ) : (
            <div className="space-y-1.5">
              {row.lessons.map((l) => {
                const startedPct = row.enrolledCount > 0 ? l.started / row.enrolledCount : 0;
                const passedPct = row.enrolledCount > 0 ? l.passed / row.enrolledCount : 0;
                return (
                  <div key={l.lessonNumber} className="flex items-center gap-2 text-xs">
                    <span className="w-28 shrink-0 truncate text-muted-foreground">
                      L{l.lessonNumber}: {l.title}
                    </span>
                    <div className="relative h-4 flex-1 overflow-hidden rounded-sm bg-secondary">
                      <div
                        className="absolute inset-y-0 left-0 bg-primary/25"
                        style={{ width: `${startedPct * 100}%` }}
                      />
                      <div
                        className="absolute inset-y-0 left-0 bg-primary"
                        style={{ width: `${passedPct * 100}%` }}
                      />
                    </div>
                    <span className="w-24 shrink-0 text-right text-muted-foreground">
                      {t("{read} read / {passed} passed", { read: l.started, passed: l.passed })}
                    </span>
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] text-muted-foreground">
                {t("Lighter bar = read the content, solid bar = passed the quiz, out of {count} of your enrolled athletes.", { count: row.enrolledCount })}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A coach's own version of the admin platform-wide Class Analytics page --
 * same per-lesson drop-off funnel, but scoped to classes this coach has
 * actually enrolled athletes into (their own, or a Forge class they've
 * assigned), and only counting their own enrollments within a shared Forge
 * class rather than every coach's on the platform. */
function CoachClassAnalyticsTab() {
  const t = useT();
  const { data, isLoading, isError, refetch } = useQuery<CoachClassAnalytics>({
    queryKey: ["/api/coach/classes/analytics"],
  });

  if (isError) {
    return <ReadFailed what={t("your class analytics")} onRetry={() => void refetch()} />;
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i}>
              <CardContent className="flex items-center gap-4 p-5">
                <Skeleton className="h-11 w-11 shrink-0 rounded-md" />
                <div className="space-y-2">
                  <Skeleton className="h-7 w-12" />
                  <Skeleton className="h-4 w-28" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-md" />
          ))}
        </div>
      </div>
    );
  }
  if (!data || data.totalClasses === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
          <GraduationCap className="h-8 w-8" />
          <p className="text-sm">
            {t("Enroll an athlete in a Class to see enrollment, completion, and per-lesson drop-off here.")}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/15 text-primary">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-3xl font-bold">{data.totalClasses}</p>
              <p className="text-sm text-muted-foreground">{t("Classes you run")}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/15 text-primary">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-3xl font-bold">{data.totalEnrollments}</p>
              <p className="text-sm text-muted-foreground">{t("Your enrollments")}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/15 text-primary">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-3xl font-bold">
                {data.totalEnrollments > 0
                  ? coachClassPct(data.totalCompletions / data.totalEnrollments)
                  : "–"}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("Completion rate ({count} finished)", { count: data.totalCompletions })}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("Enrollment & Drop-off")}</CardTitle>
          <CardDescription>{t("Expand a class to see where your athletes stall lesson by lesson.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {data.classes.map((row) => (
              <CoachClassFunnelRow key={row.id} row={row} />
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
