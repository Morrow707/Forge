/** "Device data" on the coach's athlete page (2026-11-21): what a connected force plate or
 * velocity device, or an uploaded export, recorded for this athlete. Each number is the device's
 * own, labelled with its name -- not a camera number, so no camera caveat. When Forge stores
 * nothing for this athlete (tracking off, or no biometric consent), it says why. */
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReadFailed } from "@/components/read-failed";
import { getJson } from "@/lib/queryClient";
import type { ExerciseSummary, ReadingNumbers } from "@shared/device-integrations";
import { translate, useT } from "@/i18n";

type Reading = {
  id: number;
  /** "device" for a sync or CSV upload, "photo" for a coach's photographed printout row. */
  source: "device" | "photo";
  vendor: string;
  deviceName: string;
  recordedAt: string;
  metricKind: string;
  exerciseName: string | null;
  numbers: ReadingNumbers;
};

const TWO = 2;
const ONE = 1;
const ZERO = 0;

/** The key numbers a reading has, each with its unit; a number the device did not report is left out. */
export function keyNumbers(n: ReadingNumbers): string[] {
  const parts: [number | null, (v: number) => string][] = [
    [n.loadKg, (v) => `${v.toFixed(ONE)} kg`],
    [n.reps, (v) => translate("{n} reps", { n: v.toFixed(ZERO) })],
    [n.meanVelocityMps, (v) => translate("mean {v} m/s", { v: v.toFixed(TWO) })],
    [n.peakVelocityMps, (v) => translate("peak {v} m/s", { v: v.toFixed(TWO) })],
    [n.velocityMps, (v) => `${v.toFixed(TWO)} m/s`],
    [n.powerW, (v) => `${v.toFixed(ZERO)} W`],
    [n.jumpHeightCm, (v) => translate("jump {v} cm", { v: v.toFixed(ONE) })],
  ];
  return parts.flatMap(([v, f]) => (v == null ? [] : [f(v)]));
}

/** `url` defaults to the coach's read; a minor's guardian passes their own (2026-12-05). */
export function AthleteDeviceData({ athleteId, url: urlOverride }: { athleteId: number; url?: string }) {
  const t = useT();
  const url = urlOverride ?? `/api/coach/roster/${athleteId}/device-readings`;
  const q = useQuery<{ readings: Reading[]; summary?: ExerciseSummary[]; consentSentence: string | null }>({
    queryKey: [url],
    queryFn: () => getJson(url),
  });
  if (q.isError) return <ReadFailed what={t("this athlete's device data")} onRetry={() => void q.refetch()} error={q.error} />;
  if (!q.data) return null;
  if (q.data.readings.length === 0 && !q.data.consentSentence) return null;
  return (
    <Card data-testid="athlete-device-data">
      <CardHeader>
        <CardTitle className="text-base">{t("Device data")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {q.data.consentSentence && <p className="text-sm text-muted-foreground">{t(q.data.consentSentence)}</p>}
        <ExerciseSummaryTable rows={q.data.summary ?? []} />
        {q.data.readings.map((r) => (
          <div key={`${r.source}-${r.id}`} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b py-1 text-sm last:border-0">
            <span className="min-w-0">
              <span className="font-medium">{r.exerciseName ?? r.metricKind.split("_").join(" ")}</span>{" "}
              <span className="text-xs text-muted-foreground">
                {new Date(r.recordedAt).toLocaleDateString()} · {r.deviceName}
              </span>
            </span>
            <span className="text-xs">{keyNumbers(r.numbers).join(" · ") || t("no numbers read")}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Totals, averages and bests per exercise over every reading above -- syncs, CSV rows and a
 *  coach's photographed printout rows alike (2026-12-05). A column nothing measured is left out. */
function ExerciseSummaryTable({ rows }: { rows: ExerciseSummary[] }) {
  const t = useT();
  if (rows.length === 0) return null;
  const columns: { key: string; label: string; cell: (r: ExerciseSummary) => string | null }[] = [
    { key: "count", label: t("Readings"), cell: (r) => String(r.count) },
    { key: "mean", label: t("Mean velocity, average / best"), cell: (r) => pair(r.avgMeanVelocityMps, r.bestMeanVelocityMps, TWO, " m/s") },
    { key: "peak", label: t("Best peak velocity"), cell: (r) => one(r.bestPeakVelocityMps, TWO, " m/s") },
    { key: "printed", label: t("Velocity as printed, average / best"), cell: (r) => pair(r.avgVelocityMps, r.bestVelocityMps, TWO, " m/s") },
    { key: "power", label: t("Power, average / best"), cell: (r) => pair(r.avgPowerW, r.bestPowerW, ZERO, " W") },
    { key: "load", label: t("Heaviest load"), cell: (r) => one(r.heaviestLoadKg, ONE, " kg") },
    { key: "jump", label: t("Best jump"), cell: (r) => one(r.bestJumpHeightCm, ONE, " cm") },
  ];
  const shown = columns.filter((c) => rows.some((r) => c.cell(r) !== null));
  return (
    <div className="overflow-x-auto rounded-md border" data-testid="device-data-summary">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b text-muted-foreground">
            <th className="px-2 py-1 font-medium">{t("Exercise")}</th>
            {shown.map((c) => (
              <th key={c.key} className="px-2 py-1 font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.exercise} className="border-b last:border-0">
              <td className="px-2 py-1">{t.exercise(r.exercise)}</td>
              {shown.map((c) => (
                <td key={c.key} className="px-2 py-1 tabular-nums">
                  {c.cell(r) ?? "--"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function one(v: number | null, digits: number, unit: string): string | null {
  return v == null ? null : `${v.toFixed(digits)}${unit}`;
}

function pair(avg: number | null, best: number | null, digits: number, unit: string): string | null {
  if (avg == null && best == null) return null;
  return `${avg == null ? "--" : avg.toFixed(digits)} / ${best == null ? "--" : best.toFixed(digits)}${unit}`;
}
