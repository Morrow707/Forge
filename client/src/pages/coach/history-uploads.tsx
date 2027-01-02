/* eslint-disable ts-patterns/no-magic-numbers -- JSX in this repo's own style */
/**
 * EVERY UPLOAD OF OLD LIFTING HISTORY THIS STAFF BROUGHT IN, ON ONE PAGE (2027-01-01).
 *
 * A coach who scans a season of old program sheets brings them in from the roster or from one
 * athlete's page, and until now could only find an upload again by opening each athlete. This page
 * lists every upload: when it was added, what it was read from, which athletes it is on and how
 * many sets each, the dates the workouts span, and the sheets kept for it. An upload can be taken
 * back off everyone at once. Only what this staff uploaded is listed; what an athlete brought in
 * themselves is theirs.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import { History, Trash2 } from "lucide-react";
import { Link } from "wouter";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ReadFailed } from "@/components/read-failed";
import { apiRequest, getJson, resolveApiUrl } from "@/lib/queryClient";
import { useT } from "@/i18n";

type Upload = {
  importId: string;
  addedOn: string;
  sourceApp: string;
  sourceKind: string;
  programNames: string[];
  firstDate: string;
  lastDate: string;
  sets: number;
  athletes: { athleteId: number; name: string; sets: number }[];
  sheets: { id: number; name: string; url: string; isImage: boolean }[];
};

const UPLOADS_URL = "/api/coach/history-import/uploads";
const DAY = { month: "short", day: "numeric", year: "numeric" } as const;

export default function CoachHistoryUploads() {
  const t = useT();
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery<Upload[]>({ queryKey: [UPLOADS_URL], queryFn: () => getJson(UPLOADS_URL) });
  const remove = useMutation({
    mutationFn: (importId: string) => apiRequest("DELETE", `${UPLOADS_URL}/${importId}`),
    onSuccess: () => {
      toast.success(t("Removed that upload"));
      void qc.invalidateQueries({ queryKey: [UPLOADS_URL] });
    },
    onError: () => toast.error(t("Could not remove that upload. Try again.")),
  });
  const confirmRemove = (u: Upload) => {
    const sure = window.confirm(t("Remove this upload from all {count} athletes? The {sets} sets it added are taken off their history.", { count: u.athletes.length, sets: u.sets }));
    if (sure) remove.mutate(u.importId);
  };

  return (
    <AppShell title={t("History Uploads")}>
      <div className="mx-auto max-w-3xl space-y-3">
        <p className="text-sm text-muted-foreground">{t("Every upload of old lifting history your staff brought in.")}</p>
        {isError ? <ReadFailed what={t("the history uploads")} onRetry={() => void refetch()} /> : null}
        {isLoading ? <p className="text-sm text-muted-foreground">{t("Loading…")}</p> : null}
        {data && data.length === 0 ? (
          <Card data-testid="history-uploads-none">
            <CardContent className="space-y-2 p-4 text-sm">
              <p className="flex items-center gap-2 font-semibold">
                <History className="h-4 w-4" />
                {t("No uploads yet")}
              </p>
              <p className="text-muted-foreground">{t("Bring in old program sheets, a spreadsheet or screenshots from the roster: Import Photo, then Old Lifting History.")}</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/coach/roster">{t("Open the roster")}</Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}
        {(data ?? []).map((u) => (
          <Card key={u.importId} data-testid="history-upload">
            <CardContent className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold" data-testid="history-upload-title">
                    {u.programNames.length > 0 ? u.programNames.join(", ") : u.sourceApp}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("Added {date}", { date: t.date(parseISO(u.addedOn), DAY) })} · {u.sourceApp} · {t.plural(u.sets, "{count} set", "{count} sets")} ·{" "}
                    {u.firstDate === u.lastDate
                      ? t("workout on {date}", { date: t.date(parseISO(u.firstDate), DAY) })
                      : t("workouts from {from} to {to}", { from: t.date(parseISO(u.firstDate), DAY), to: t.date(parseISO(u.lastDate), DAY) })}
                  </p>
                </div>
                <Button type="button" size="icon" variant="ghost" aria-label={t("Remove this upload")} disabled={remove.isPending} onClick={() => confirmRemove(u)} data-testid="history-upload-remove">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <ul className="flex flex-wrap gap-2 text-sm" data-testid="history-upload-athletes">
                {u.athletes.map((a) => (
                  <li key={a.athleteId}>
                    <Link href={`/coach/roster/${a.athleteId}`} className="rounded-md border border-border px-2 py-1 hover:bg-surface-elevated">
                      {a.name} · {t.plural(a.sets, "{count} set", "{count} sets")}
                    </Link>
                  </li>
                ))}
              </ul>
              {u.sheets.length > 0 ? (
                <p className="text-xs text-muted-foreground" data-testid="history-upload-sheets">
                  {t("Kept sheets:")}{" "}
                  {u.sheets.map((sheet, n) => (
                    <a key={sheet.id} href={resolveApiUrl(sheet.url)} target="_blank" rel="noreferrer" className="mr-2 font-semibold text-primary hover:underline">
                      {t("Sheet {n}", { n: n + 1 })}
                    </a>
                  ))}
                </p>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
