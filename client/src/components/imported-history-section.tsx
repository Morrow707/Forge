/* eslint-disable ts-patterns/no-magic-numbers -- JSX in this repo's own style */
/**
 * The athlete's history from other apps, on the Full Lift History page (2026-12-07). Every number
 * here says which app it came from: it is the record of what they lifted before Forge, kept apart
 * from what they log in Forge (shared/lift-history-import.ts).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import { History, Trash2, Upload } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ReadFailed } from "@/components/read-failed";
import { LiftHistoryImportDialog } from "@/components/lift-history-import-dialog";
import { apiRequest, getJson } from "@/lib/queryClient";
import { convertWeight } from "@/lib/progression";
import { toast } from "sonner";
import { useT } from "@/i18n";

export type ImportedBest = {
  exerciseId: number | null;
  exerciseName: string;
  weight: number;
  unit: "lbs" | "kg";
  reps: number;
  date: string;
  sourceApp: string;
  markedPr: boolean;
};

export type ImportedHistorySummary = {
  imports: Array<{ importId: string; sourceApp: string; sourceKind: string; savedAt: string; sets: number; firstDate: string; lastDate: string }>;
  bests: ImportedBest[];
  volumeByMonth: Array<{ month: string; volumeLbs: number; sets: number }>;
};

export const IMPORTED_HISTORY_KEY = ["/api/athlete/imported-history"];

export function useImportedHistory() {
  return useQuery<ImportedHistorySummary>({
    queryKey: IMPORTED_HISTORY_KEY,
    queryFn: () => getJson("/api/athlete/imported-history"),
  });
}

export function ImportedHistorySection({
  onOpenTrend,
  unit,
}: {
  onOpenTrend: (exercise: { id: number; name: string }) => void;
  /** The unit the athlete reads weights in. */
  unit: "lbs" | "kg";
}) {
  const t = useT();
  const qc = useQueryClient();
  const [importing, setImporting] = useState(false);
  const { data, isLoading, isError, refetch } = useImportedHistory();

  const remove = useMutation({
    mutationFn: async (importId: string) => {
      await apiRequest("DELETE", `/api/athlete/imported-history/${encodeURIComponent(importId)}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: IMPORTED_HISTORY_KEY });
      qc.invalidateQueries({ queryKey: ["/api/athlete/imported-history/exercise"] });
      toast.success(t("Removed that import"));
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : t("Couldn't remove it. Try again.")),
  });

  const volume = (data?.volumeByMonth ?? []).map((v) => ({
    label: t.date(parseISO(`${v.month}-01`), { month: "short", year: "2-digit" }),
    volume: Math.round(convertWeight(v.volumeLbs, "lbs", unit)),
  }));

  return (
    <Card className="mt-6">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4" />
          {t("Before Forge")}
        </CardTitle>
        <Button size="sm" variant="outline" onClick={() => setImporting(true)}>
          <Upload className="mr-1.5 h-4 w-4" />
          {t("Bring your history")}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && <div className="h-20 animate-pulse rounded-md bg-surface" />}
        {isError && <ReadFailed what={t("your imported history")} onRetry={() => void refetch()} />}
        {data && data.bests.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("Used another app before Forge? Bring your past weights, reps and PRs over from its export file or from screenshots.")}
          </p>
        )}

        {data && data.bests.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {t("Your best set on each lift from other apps. Imported numbers are shown for your history and don't count toward comparisons with other athletes.")}
            </p>
            {data.bests.map((b) => {
              const content = (
                <>
                  <div>
                    <p className="font-semibold">{t.exercise(b.exerciseName)}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("Imported from {app}", { app: b.sourceApp })} · {t.date(parseISO(b.date), { month: "short", day: "numeric", year: "numeric" })}
                      {b.markedPr && ` · ${t("PR in {app}", { app: b.sourceApp })}`}
                    </p>
                  </div>
                  <p className="font-display text-lg font-bold text-muted-foreground">
                    {b.weight} {b.unit} × {b.reps}
                  </p>
                </>
              );
              return b.exerciseId != null ? (
                <Button
                  key={`${b.exerciseId}`}
                  variant="ghost"
                  className="h-auto w-full items-center justify-between gap-1 rounded-md border border-dashed border-border p-3 text-left font-normal hover:border-primary/50 hover:bg-surface"
                  onClick={() => onOpenTrend({ id: b.exerciseId as number, name: b.exerciseName })}
                >
                  {content}
                </Button>
              ) : (
                <div key={`name:${b.exerciseName}`} className="flex items-center justify-between gap-1 rounded-md border border-dashed border-border p-3">
                  {content}
                </div>
              );
            })}
          </div>
        )}

        {volume.length > 1 && (
          <div>
            <p className="mb-1 text-sm font-medium">{t("Volume by month ({unit})", { unit })}</p>
            <div className="h-40" role="img" aria-label={t("Volume by month ({unit})", { unit })}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={volume} margin={{ left: 4, right: 8 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={48} />
                  <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} />
                  <Bar dataKey="volume" name={t("Volume")} fill="hsl(var(--primary))" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {data && data.imports.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm font-medium">{t("Your imports")}</p>
            {data.imports.map((i) => (
              <div key={i.importId} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {i.sourceApp} · {t.plural(i.sets, "{count} set", "{count} sets")} · {t.date(parseISO(i.firstDate), { month: "short", year: "numeric" })}
                  {i.lastDate !== i.firstDate && ` – ${t.date(parseISO(i.lastDate), { month: "short", year: "numeric" })}`}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("Remove this import")}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(t("Remove these {count} sets imported from {app}?", { count: i.sets, app: i.sourceApp }))) remove.mutate(i.importId);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
      <LiftHistoryImportDialog open={importing} onOpenChange={setImporting} />
    </Card>
  );
}
