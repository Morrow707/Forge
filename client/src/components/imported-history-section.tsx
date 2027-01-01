/* eslint-disable ts-patterns/no-magic-numbers -- JSX in this repo's own style */
/**
 * An athlete's history from before Forge: on their own Full Lift History page (2026-12-07), and on
 * the coach's page for that athlete (2026-12-31), where the coach can also bring old program
 * sheets in. Every number here says where it came from: it is the record of what they lifted
 * before Forge, kept apart from what they log in Forge (shared/lift-history-import.ts).
 *
 * "By workout" is the history where it belongs: each day's sets together, in the order the sheet
 * wrote them, under the workout's own name.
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
import { CoachHistoryImportDialog } from "@/components/coach-history-import-dialog";
import { apiRequest, getJson, resolveApiUrl } from "@/lib/queryClient";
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

export type ImportedSession = {
  date: string;
  workoutLabel: string | null;
  programName: string | null;
  sourceApp: string;
  addedByCoach: boolean;
  lifts: Array<{
    exerciseId: number | null;
    exerciseName: string;
    sets: Array<{ weight: number; unit: "lbs" | "kg"; reps: number; sets: number; markedPr: boolean }>;
  }>;
};

export type ImportedHistorySummary = {
  imports: Array<{
    importId: string;
    sourceApp: string;
    sourceKind: string;
    savedAt: string;
    sets: number;
    firstDate: string;
    lastDate: string;
    programName: string | null;
    addedByCoach: boolean;
    /** The kept sheets of an upload, sent to the staff that uploaded it and to nobody else. */
    sheets?: Array<{ id: number; name: string; url: string; isImage: boolean }>;
  }>;
  sessions: ImportedSession[];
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

/** How many workouts show before "Show all". */
const SESSIONS_SHOWN = 5;

export function ImportedHistorySection({
  onOpenTrend,
  unit,
  forAthlete = null,
}: {
  /** Opens a lift's trend. Absent on the coach's page, where a best is shown and not opened. */
  onOpenTrend?: (exercise: { id: number; name: string }) => void;
  /** The unit the reader reads weights in. */
  unit: "lbs" | "kg";
  /** Set on the coach's page for an athlete; absent on the athlete's own page. */
  forAthlete?: { id: number; name: string } | null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [importing, setImporting] = useState(false);
  const [allSessions, setAllSessions] = useState(false);
  const base = forAthlete ? `/api/coach/roster/${forAthlete.id}/imported-history` : "/api/athlete/imported-history";
  const { data, isLoading, isError, refetch } = useQuery<ImportedHistorySummary>({
    queryKey: [base],
    queryFn: () => getJson(base),
  });
  // An import is taken back out by whoever brought it in.
  const mayRemove = (i: { addedByCoach: boolean }) => (forAthlete ? i.addedByCoach : !i.addedByCoach);

  const remove = useMutation({
    mutationFn: async (importId: string) => {
      await apiRequest("DELETE", `${base}/${encodeURIComponent(importId)}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [base] });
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
          {forAthlete ? t("Bring in old history") : t("Bring your history")}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && <div className="h-20 animate-pulse rounded-md bg-surface" />}
        {isError && <ReadFailed what={forAthlete ? t("this athlete's imported history") : t("your imported history")} onRetry={() => void refetch()} />}
        {data && data.bests.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {forAthlete
              ? t("Nothing from before Forge is on file for {name}. Bring in old program sheets, a spreadsheet, or screenshots showing what they lifted.", { name: forAthlete.name })
              : t("Used another app before Forge? Bring your past weights, reps and PRs over from its export file or from screenshots.")}
          </p>
        )}

        {data && data.sessions.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("By workout")}</p>
            {(allSessions ? data.sessions : data.sessions.slice(0, SESSIONS_SHOWN)).map((s, i) => (
              <div key={`${s.date}-${s.workoutLabel ?? ""}-${i}`} className="rounded-md border border-border p-3">
                <p className="text-sm font-semibold">
                  {t.date(parseISO(s.date), { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                  {s.workoutLabel && ` · ${s.workoutLabel}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {s.programName ? `${s.programName} · ` : ""}
                  {t("Imported from {app}", { app: s.sourceApp })}
                  {s.addedByCoach && !forAthlete && ` · ${t("Added by your coach")}`}
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {s.lifts.map((l) => (
                    <li key={l.exerciseName} className="flex items-baseline justify-between gap-3">
                      <span>{t.exercise(l.exerciseName)}</span>
                      <span className="text-right text-muted-foreground">
                        {l.sets.map((x) => `${x.sets > 1 ? `${x.sets} × ` : ""}${x.reps} @ ${x.weight} ${x.unit}`).join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {data.sessions.length > SESSIONS_SHOWN && (
              <Button variant="ghost" size="sm" onClick={() => setAllSessions((v) => !v)}>
                {allSessions ? t("Show fewer") : t("Show all {count} workouts", { count: data.sessions.length })}
              </Button>
            )}
          </div>
        )}

        {data && data.bests.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {forAthlete
                ? t("Their best set on each lift from before Forge. Imported numbers are shown for history and don't count toward comparisons with other athletes.")
                : t("Your best set on each lift from other apps. Imported numbers are shown for your history and don't count toward comparisons with other athletes.")}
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
              return b.exerciseId != null && onOpenTrend ? (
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
            <p className="text-sm font-medium">{forAthlete ? t("Imports") : t("Your imports")}</p>
            {data.imports.map((i) => (
              <div key={i.importId} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {(i.sheets ?? []).map((sheet, n) => (
                    <a
                      key={sheet.id}
                      href={resolveApiUrl(sheet.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="mr-2 text-primary underline-offset-2 hover:underline"
                    >
                      {t("Sheet {n}", { n: n + 1 })}
                    </a>
                  ))}
                  {i.programName ? `${i.programName} · ` : ""}{i.sourceApp} · {t.plural(i.sets, "{count} set", "{count} sets")} · {t.date(parseISO(i.firstDate), { month: "short", year: "numeric" })}
                  {i.lastDate.slice(0, 7) !== i.firstDate.slice(0, 7) && ` – ${t.date(parseISO(i.lastDate), { month: "short", year: "numeric" })}`}
                  {!mayRemove(i) && ` · ${forAthlete ? t("Brought in by the athlete") : t("Added by your coach")}`}
                </span>
                {mayRemove(i) && <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("Remove this import")}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(t("Remove these {count} sets imported from {app}?", { count: i.sets, app: i.sourceApp }))) remove.mutate(i.importId);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>}
              </div>
            ))}
          </div>
        )}
      </CardContent>
      {forAthlete
        ? <CoachHistoryImportDialog open={importing} onOpenChange={setImporting} defaultAthlete={forAthlete} />
        : <LiftHistoryImportDialog open={importing} onOpenChange={setImporting} />}
    </Card>
  );
}
