import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioChipGroup } from "@/components/filter-chip-group";
import { lazyDialog } from "@/components/lazy-dialog";
// The analysis dialog carries MediaPipe's loader and the whole pose-tracking module (~165 kB);
// it is fetched the first time a clip is analysed, not with the page. See lazyDialog.
const VideoAnalysisDialog = lazyDialog(() => import("@/components/video-analysis-dialog").then((m) => ({ default: m.VideoAnalysisDialog })));
import { getJson } from "@/lib/queryClient";
import { Video as VideoIcon, TrendingUp } from "lucide-react";
import { ReadFailed } from "@/components/read-failed";
import { useT } from "@/i18n";

/** "none" is a real, common value: skillProgramExercises.trackingLevel defaults to it,
 * and it is exactly the case the athlete's free-text "Result" box serves. Typing it as
 * sprint|mechanics did not stop those rows arriving -- it stopped them being handled,
 * so they rendered as a Mechanics capture with every metric null and an empty chart,
 * which reads as broken tracking rather than as somebody's own note. */
type SkillSessionRow = {
  id: number;
  trackingLevel: "sprint" | "mechanics" | "none";
  createdAt: string;
  skillExerciseName: string;
  elapsedSeconds: number | null;
  distanceYards: number | null;
  cameraAngle: string | null;
  faults: { code: string; label: string }[] | null;
  hipShoulderSeparationDeg: number | null;
  weightTransferPct: number | null;
  hipRotationDeg: number | null;
  armSlotDeg: number | null;
  armSlotLabel: string | null;
  wellSequenced: boolean | null;
  peakWristSpeedMps: number | null;
  strideLengthM: number | null;
  elbowExtensionDeg: number | null;
  releaseHeightM: number | null;
  setPointPauseSeconds: number | null;
  kneeBendDepthDeg: number | null;
  videoUrl: string | null;
  manualResult: string | null;
};

type MechanicsMetric =
  | "hipShoulderSeparationDeg"
  | "weightTransferPct"
  | "hipRotationDeg"
  | "peakWristSpeedMps"
  | "strideLengthM"
  | "elbowExtensionDeg"
  | "releaseHeightM"
  | "setPointPauseSeconds"
  | "kneeBendDepthDeg";

const MECHANICS_METRIC_LABEL: Record<MechanicsMetric, string> = {
  hipShoulderSeparationDeg: "Hip-Shoulder Separation",
  weightTransferPct: "Weight Transfer",
  hipRotationDeg: "Hip Rotation",
  peakWristSpeedMps: "Peak Wrist Speed",
  strideLengthM: "Stride Length",
  elbowExtensionDeg: "Elbow Extension at Release",
  releaseHeightM: "Release Height",
  setPointPauseSeconds: "Set-Point Pause",
  kneeBendDepthDeg: "Knee-Bend Load Depth",
};

const MECHANICS_METRIC_UNIT: Record<MechanicsMetric, string> = {
  hipShoulderSeparationDeg: "°",
  weightTransferPct: "%",
  hipRotationDeg: "°",
  peakWristSpeedMps: "m/s",
  strideLengthM: "m",
  elbowExtensionDeg: "°",
  releaseHeightM: "m",
  setPointPauseSeconds: "s",
  kneeBendDepthDeg: "°",
};

function fmtSpeed(elapsedSeconds: number | null, distanceYards: number | null): string {
  if (!elapsedSeconds || !distanceYards) return "–";
  return `${(distanceYards / elapsedSeconds).toFixed(2)} yd/s`;
}

/** Coach-facing trend view for Skills camera-tracking sessions (sprint and
 * swing/throw mechanics) -- the numbers-and-history counterpart to
 * SkillSessionsPanel's raw clip list. Before this existed, everything
 * sprint-tracking.ts/mechanics-tracking.ts computed (splits, speed,
 * hip-shoulder separation, weight transfer, sequencing) was saved and then
 * never read back anywhere except the athlete's own one-time post-capture
 * screen -- a coach had no way to see how a number trended over time
 * without rewatching every clip. Shares the athlete-picker state the
 * Performance/Videos tabs already lift, same as VideosTab. */
export function SkillsTrendsPanel({ athleteId, athleteName, ownUrl }: { athleteId: string; athleteName?: string; /** Set on the athlete's own page: their own sessions, read from this address. */ ownUrl?: string }) {
  const t = useT();
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [mechanicsMetric, setMechanicsMetric] = useState<MechanicsMetric>("hipShoulderSeparationDeg");
  const [analyzing, setAnalyzing] = useState<{ url: string; title: string } | null>(null);

  const { data: sessions = [], isLoading, isError, refetch } = useQuery<SkillSessionRow[]>({
    queryKey: ownUrl ? [ownUrl] : ["/api/coach/roster", athleteId, "skill-session-history"],
    queryFn: () => getJson(ownUrl ?? `/api/coach/roster/${athleteId}/skill-session-history`),
    enabled: !!ownUrl || !!athleteId,
  });

  // One picker entry per (exercise, tracking level) pair actually seen --
  // almost always one entry per exercise name, but a drill COULD be
  // assigned under both tracking levels across different programs, and
  // conflating those would mix sprint seconds with mechanics degrees on
  // one chart.
  const exerciseOptions = useMemo(() => {
    const seen = new Map<string, { label: string; trackingLevel: SkillSessionRow["trackingLevel"] }>();
    for (const s of sessions) {
      const key = `${s.skillExerciseName}::${s.trackingLevel}`;
      if (!seen.has(key)) seen.set(key, { label: s.skillExerciseName, trackingLevel: s.trackingLevel });
    }
    return Array.from(seen.entries()).map(([key, v]) => ({ key, ...v }));
  }, [sessions]);

  const activeKey = selectedKey || exerciseOptions[0]?.key || "";
  const active = exerciseOptions.find((o) => o.key === activeKey);
  const rows = useMemo(
    () => sessions.filter((s) => `${s.skillExerciseName}::${s.trackingLevel}` === activeKey),
    [sessions, activeKey],
  );
  // Oldest-first for the chart (reads left-to-right as progress over time);
  // the table below stays newest-first, same convention the Strength side's
  // raw-data table already uses.
  const chartRows = [...rows].reverse();

  if (isLoading) return <div className="h-24 animate-pulse rounded-md bg-surface" />;

  if (isError) {
    return (
      <Card>
        <CardContent className="py-16">
          <ReadFailed what={ownUrl ? t("your skill sessions") : t("this athlete's skill sessions")} onRetry={() => void refetch()} />
        </CardContent>
      </Card>
    );
  }

  if (exerciseOptions.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-16 text-center">
          <TrendingUp className="h-8 w-8 text-muted-foreground" />
          <p className="text-muted-foreground">
            {ownUrl ? t("No skill sessions recorded yet. Your sprint times and drill numbers show up here after you record one.") : t("No Skills sessions logged yet for {name}.", { name: athleteName?.split(" ")[0] ?? t("this athlete") })}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Select value={activeKey} onValueChange={setSelectedKey}>
        <SelectTrigger className="w-full sm:w-72">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {exerciseOptions.map((o) => (
            <SelectItem key={o.key} value={o.key}>
              {o.label} ·{" "}
              {o.trackingLevel === "sprint"
                ? t("Sprint")
                : o.trackingLevel === "mechanics"
                  ? t("Mechanics")
                  : t("Logged by hand")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {active?.trackingLevel === "mechanics" && (
        <RadioChipGroup
          label={t("Metric")}
          options={(Object.keys(MECHANICS_METRIC_LABEL) as MechanicsMetric[]).map((k) => t(MECHANICS_METRIC_LABEL[k]))}
          value={t(MECHANICS_METRIC_LABEL[mechanicsMetric])}
          onChange={(label) => {
            const picked = (Object.keys(MECHANICS_METRIC_LABEL) as MechanicsMetric[]).find(
              (k) => t(MECHANICS_METRIC_LABEL[k]) === label,
            );
            if (picked) setMechanicsMetric(picked);
          }}
        />
      )}

      {/* No chart for hand-typed entries: there is no number to plot, only what
          somebody wrote. An empty axis is a worse answer than no axis. */}
      {active?.trackingLevel !== "none" && (
      <Card>
        <CardContent className="pt-4">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartRows} margin={{ left: 4, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis
                  dataKey="createdAt"
                  tickFormatter={(v) => t.date(parseISO(v), { month: "short", day: "numeric" })}
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  tick={{ fontSize: 11 }}
                  width={40}
                  unit={active?.trackingLevel === "sprint" ? "s" : MECHANICS_METRIC_UNIT[mechanicsMetric]}
                  domain={active?.trackingLevel === "sprint" ? undefined : [0, "auto"]}
                />
                <Tooltip
                  labelFormatter={(v) => t.date(parseISO(v as string), { month: "short", day: "numeric", year: "numeric" })}
                  formatter={(v) => [
                    active?.trackingLevel === "sprint" ? `${v}s` : `${v}${MECHANICS_METRIC_UNIT[mechanicsMetric]}`,
                    t(active?.trackingLevel === "sprint" ? "Time" : MECHANICS_METRIC_LABEL[mechanicsMetric]),
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey={active?.trackingLevel === "sprint" ? "elapsedSeconds" : mechanicsMetric}
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
      )}

      {active?.trackingLevel === "none" && (
        <p className="text-sm text-muted-foreground">
          {t("These were typed in rather than measured by the camera, so there is nothing to chart, the entries themselves are below.")}
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {rows.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{t.date(parseISO(s.createdAt), { month: "short", day: "numeric", year: "numeric" })}</p>
                    {s.trackingLevel === "sprint" ? (
                      <span className="text-xs text-muted-foreground">
                        {s.elapsedSeconds != null ? `${s.elapsedSeconds}s` : "–"}
                        {s.distanceYards != null ? ` · ${t("{count} yd", { count: s.distanceYards })}` : ""}
                        {s.elapsedSeconds != null && s.distanceYards != null
                          ? ` · ${fmtSpeed(s.elapsedSeconds, s.distanceYards)}`
                          : ""}
                      </span>
                    ) : s.trackingLevel === "none" ? (
                      <span className="text-xs text-muted-foreground">
                        {s.manualResult?.trim() ? s.manualResult : t("logged, no result written")}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {s.hipShoulderSeparationDeg != null ? t("Sep {degrees}°", { degrees: s.hipShoulderSeparationDeg }) : ""}
                        {s.weightTransferPct != null ? ` · ${t("Transfer {percent}%", { percent: s.weightTransferPct })}` : ""}
                        {s.hipRotationDeg != null ? ` · ${t("Rotation {degrees}°", { degrees: s.hipRotationDeg })}` : ""}
                        {s.wellSequenced != null ? ` · ${s.wellSequenced ? t("Well sequenced") : t("Sequencing off")}` : ""}
                      </span>
                    )}
                  </div>
                  {s.faults && s.faults.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {s.faults.map((f) => (
                        <Badge
                          key={f.code}
                          variant="outline"
                          className="border-amber-500/40 text-[10px] text-amber-500"
                        >
                          {f.label}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                {s.videoUrl && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAnalyzing({ url: s.videoUrl!, title: `${s.skillExerciseName} — ${t.date(parseISO(s.createdAt), { month: "short", day: "numeric" })}` })}
                  >
                    <VideoIcon className="h-3.5 w-3.5" />
                    {t("Watch video")}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {analyzing && (
        <VideoAnalysisDialog
          open={!!analyzing}
          onOpenChange={(o) => !o && setAnalyzing(null)}
          videoUrl={analyzing.url}
          title={analyzing.title}
        />
      )}
    </div>
  );
}
