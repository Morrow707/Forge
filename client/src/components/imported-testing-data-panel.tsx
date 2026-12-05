import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ReadFailed } from "@/components/read-failed";
import { parseISO } from "date-fns";
import { FileSpreadsheet, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, resolveApiUrl, type ApiError } from "@/lib/queryClient";
import { invalidateRosterData } from "@/components/photo-import-unread-rows";
import { useT } from "@/i18n";

type PhotoRead = {
  date?: string | null;
  exerciseName?: string | null;
  setNumber?: number | null;
  loadLbs?: number | null;
  velocityMps?: number | null;
  powerWatts?: number | null;
};

type ImportedRow = {
  id: number;
  date: string;
  exerciseName: string;
  setNumber: number | null;
  loadLbs: number | null;
  velocityMps: number | null;
  powerWatts: number | null;
  source: string;
  notes: string | null;
  photoId: number | null;
  photoRead: PhotoRead | null;
  editedAt: string | null;
  editedByName: string | null;
  photo: {
    id: number;
    deviceName: string | null;
    photoPaths: string[];
    uploadedAt: string | null;
    uploadedByName: string | null;
  } | null;
};

type NumberField = "setNumber" | "loadLbs" | "velocityMps" | "powerWatts";
type Draft = { date: string; exerciseName: string } & Record<NumberField, string>;

const TWO = 2;

/**
 * Photo-imported VBT / OVR / Perch rows, read back, with where each came from (2026-12-05).
 *
 * The import was fully reachable -- Roster & Teams > Photo Import > "OVR / Perch
 * Printout", review and correct every row, "Imported 14 rows" -- and no screen ever
 * read the table it wrote. A coach did the transcription work, Forge paid for the
 * vision call, and the data was invisible from that moment on.
 *
 * Its own panel rather than a line in the combine chart above: these are per-set
 * velocity and load readings from an external device, and the whole reason to show
 * them separately is so a coach can see which numbers came off a printout rather than
 * out of Forge's own tracking. The same rows also count in "Device data" (totals,
 * averages, history); THIS panel is where their provenance lives and where a coach
 * corrects or fills one in after saving.
 */
export function ImportedTestingDataPanel({ athleteId }: { athleteId: number }) {
  const t = useT();
  const url = `/api/coach/roster/${athleteId}/testing-data-import`;
  const { data: rows = [], isLoading, isError, refetch } = useQuery<ImportedRow[]>({ queryKey: [url] });
  const [editing, setEditing] = useState<number | null>(null);

  if (isLoading) return <div className="h-16 animate-pulse rounded-md bg-surface" />;
  // Hiding the panel is how it says "nothing was imported for this athlete", so hiding it on a
  // failed read says the same thing about numbers that came off a coach's printout -- the ones
  // Forge cannot regenerate because they were never measured here.
  if (isError) {
    return (
      <ReadFailed
        what={t("this athlete's imported testing data")}
        onRetry={() => void refetch()}
        className="flex flex-col items-start gap-2 py-4 text-left"
      />
    );
  }
  if (rows.length === 0) return null;

  const byDate = rows.reduce((acc, r) => {
    acc.set(r.date, [...(acc.get(r.date) ?? []), r]);
    return acc;
  }, new Map<string, ImportedRow[]>());

  return (
    // Its own Card, so a roster that has never used the photo import renders nothing
    // at all rather than an empty card on every athlete's Testing tab.
    <Card className="mt-4">
      <CardContent className="space-y-3 p-5">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            {t("Imported from a printout")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("Transcribed from a photographed VBT / OVR / Perch sheet, not measured by Forge.")}
          </p>
        </div>

        {[...byDate.entries()].map(([date, dayRows]) => (
          <div key={date} className="rounded-md border border-border">
            <p className="border-b border-border px-2.5 py-1.5 text-xs font-semibold">
              {t.date(parseISO(date), { day: "numeric", month: "short", year: "numeric" })}
            </p>
            <Provenance rows={dayRows} />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border/60 text-muted-foreground">
                    <th className="px-2.5 py-1 font-medium">{t("Exercise")}</th>
                    <th className="px-2 py-1 font-medium">{t("Set")}</th>
                    <th className="px-2 py-1 font-medium">{t("Load")}</th>
                    <th className="px-2 py-1 font-medium">{t("Velocity")}</th>
                    <th className="px-2 py-1 font-medium">{t("Power")}</th>
                    <th className="px-2 py-1 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {dayRows.map((r) =>
                    editing === r.id ? (
                      <EditRow key={r.id} athleteId={athleteId} row={r} onDone={() => setEditing(null)} />
                    ) : (
                      <ShowRow key={r.id} row={r} onEdit={() => setEditing(r.id)} />
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Which device, who uploaded it and when, and the kept photo, for each import on this day. */
function Provenance({ rows }: { rows: ImportedRow[] }) {
  const t = useT();
  const photos = [...new Map(rows.filter((r) => r.photo).map((r) => [r.photo!.id, r.photo!])).values()];
  if (photos.length === 0) {
    return (
      <p className="border-b border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground">
        {t("Saved before photos were kept, so no photo is on file for these rows.")}
      </p>
    );
  }
  return (
    <div className="space-y-0.5 border-b border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground">
      {photos.map((p) => (
        <p key={p.id} data-testid="imported-testing-provenance">
          {t("From {device}, uploaded by {name}{when}.", {
            device: p.deviceName || t("an unnamed device"),
            name: p.uploadedByName || t("a former coach"),
            when: p.uploadedAt ? `, ${t.date(new Date(p.uploadedAt), { day: "numeric", month: "short", year: "numeric" })}` : "",
          })}{" "}
          {p.photoPaths.map((path, i) => (
            <a
              key={path}
              href={resolveApiUrl(path)}
              target="_blank"
              rel="noreferrer"
              className="mr-1.5 text-primary underline"
              data-testid="imported-testing-photo-link"
            >
              {p.photoPaths.length > 1 ? t("Photo {n}", { n: i + 1 }) : t("View photo")}
            </a>
          ))}
        </p>
      ))}
    </div>
  );
}

function ShowRow({ row: r, onEdit }: { row: ImportedRow; onEdit: () => void }) {
  const t = useT();
  const read = r.photoRead;
  const differs = (field: NumberField) => read != null && (read[field] ?? null) !== r[field];
  const was = (field: NumberField, text: (v: number) => string) =>
    differs(field) ? (
      <span className="block text-[10px] text-muted-foreground">
        {t("photo read {v}", { v: read?.[field] != null ? text(read[field] as number) : "--" })}
      </span>
    ) : null;
  return (
    <tr className="border-b border-border/40 last:border-b-0">
      <td className="px-2.5 py-1">
        {t.exercise(r.exerciseName)}
        {read == null && r.photoId != null && (
          <span className="block text-[10px] text-muted-foreground">{t("typed by hand")}</span>
        )}
        {r.editedAt && (
          <span className="block text-[10px] text-muted-foreground">
            {t("changed by {name} on {date}", {
              name: r.editedByName || t("a former coach"),
              date: t.date(new Date(r.editedAt), { day: "numeric", month: "short" }),
            })}
          </span>
        )}
      </td>
      <td className="px-2 py-1 tabular-nums">
        {r.setNumber ?? "--"}
        {was("setNumber", (v) => String(v))}
      </td>
      <td className="px-2 py-1 tabular-nums">
        {r.loadLbs != null ? t("{lbs} lbs", { lbs: r.loadLbs }) : "--"}
        {was("loadLbs", (v) => t("{lbs} lbs", { lbs: v }))}
      </td>
      <td className="px-2 py-1 tabular-nums">
        {r.velocityMps != null ? `${r.velocityMps.toFixed(TWO)} m/s` : "--"}
        {was("velocityMps", (v) => `${v.toFixed(TWO)} m/s`)}
      </td>
      <td className="px-2 py-1 tabular-nums">
        {r.powerWatts != null ? `${Math.round(r.powerWatts)} W` : "--"}
        {was("powerWatts", (v) => `${Math.round(v)} W`)}
      </td>
      <td className="px-2 py-1 text-right">
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onEdit} aria-label={t("Edit row")}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </td>
    </tr>
  );
}

const asText = (v: number | null) => (v == null ? "" : String(v));

/** Correct or fill in a saved row. A box left empty is saved as empty; nothing is guessed. */
function EditRow({ athleteId, row, onDone }: { athleteId: number; row: ImportedRow; onDone: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>({
    date: row.date,
    exerciseName: row.exerciseName,
    setNumber: asText(row.setNumber),
    loadLbs: asText(row.loadLbs),
    velocityMps: asText(row.velocityMps),
    powerWatts: asText(row.powerWatts),
  });
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const save = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", `/api/coach/roster/${athleteId}/testing-data-import/${row.id}`, {
        date: draft.date,
        exerciseName: draft.exerciseName.trim(),
        setNumber: num(draft.setNumber),
        loadLbs: num(draft.loadLbs),
        velocityMps: num(draft.velocityMps),
        powerWatts: num(draft.powerWatts),
      });
      return res.json();
    },
    onSuccess: () => {
      toast.success(t("Row saved"));
      void invalidateRosterData(qc);
      onDone();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not save that row")),
  });
  const box = (field: NumberField, label: string) => (
    <Input
      type="number"
      aria-label={label}
      className="h-7 w-20 min-w-0 text-xs"
      value={draft[field]}
      onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
      data-testid={`imported-testing-edit-${field}`}
    />
  );
  return (
    <tr className="border-b border-border/40 bg-muted/30 last:border-b-0">
      <td className="space-y-1 px-2.5 py-1">
        <Input
          aria-label={t("Exercise")}
          className="h-7 min-w-0 text-xs"
          value={draft.exerciseName}
          onChange={(e) => setDraft({ ...draft, exerciseName: e.target.value })}
        />
        <Input
          type="date"
          aria-label={t("Date")}
          className="h-7 min-w-0 text-xs"
          value={draft.date}
          onChange={(e) => setDraft({ ...draft, date: e.target.value })}
        />
      </td>
      <td className="px-2 py-1">{box("setNumber", t("Set #"))}</td>
      <td className="px-2 py-1">{box("loadLbs", t("Load (lbs)"))}</td>
      <td className="px-2 py-1">{box("velocityMps", t("Velocity (m/s)"))}</td>
      <td className="px-2 py-1">{box("powerWatts", t("Power (W)"))}</td>
      <td className="space-y-1 px-2 py-1 text-right">
        <Button
          type="button"
          size="sm"
          className="h-7 text-xs"
          disabled={!draft.exerciseName.trim() || !draft.date || save.isPending}
          onClick={() => save.mutate()}
          data-testid="imported-testing-edit-save"
        >
          {save.isPending ? t("Saving...") : t("Save")}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={onDone}>
          {t("Cancel")}
        </Button>
      </td>
    </tr>
  );
}
