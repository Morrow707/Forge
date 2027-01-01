/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-nested-ternary -- JSX in this repo's own style */
/**
 * "Bring your history from another app" (2026-12-07). An athlete uploads their old app's export
 * file, or screenshots of its history or PR screens when it has no export, checks what Forge read,
 * and saves it. Every saved set is labelled with the app it came from wherever it shows.
 *
 * NOTHING IS SAVED UNTIL "Save". The server reads the files and returns a draft
 * (server/lift-history-import.ts); here the athlete matches each lift to Forge's library (or keeps
 * its own name, or leaves it out) and gives a date to any set the source had none for.
 */
import { useCallback, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { downscalePhotoFile } from "@/lib/photo-capture";
import { KNOWN_HISTORY_APPS, MAX_SCREENSHOTS, OTHER_APP, type HistoryRow, type IncompleteHistoryRow } from "@shared/lift-history-import";
import type { ImportMatch, LibraryExercise } from "@shared/program-import";
import { HistorySetsReview } from "@/components/history-sets-review";
import { applyRowEdits, incompleteAsRow, type RowEdit } from "@shared/coach-history-import";
import { HistoryLiftMatcher, initialLiftChoices, type LiftChoice } from "@/components/history-lift-matcher";
import { toast } from "sonner";
import { useT } from "@/i18n";

type Draft = {
  sourceKind: "file" | "screenshot";
  suggestedApp: string | null;
  rows: HistoryRow[];
  incomplete: IncompleteHistoryRow[];
  exercises: Array<{ nameAsWritten: string; setCount: number; match: ImportMatch }>;
  missingDates: number;
  notices: string[];
  library: LibraryExercise[];
};


const todayIso = () => new Date().toISOString().slice(0, 10);

async function fileForUpload(file: File): Promise<Blob> {
  // A screenshot is shrunk to a JPEG first, as the program import does: faster, and a format the
  // server reads whatever the phone saved.
  if (file.type.startsWith("image/")) {
    try {
      const photo = await downscalePhotoFile(file, { document: true });
      const bytes = Uint8Array.from(atob(photo.data), (c) => c.charCodeAt(0));
      return new Blob([bytes], { type: "image/jpeg" });
    } catch {
      return file;
    }
  }
  return file;
}

export function LiftHistoryImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [app, setApp] = useState<string>(KNOWN_HISTORY_APPS[0]);
  const [otherApp, setOtherApp] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [choices, setChoices] = useState<Map<string, LiftChoice>>(new Map());
  const [undatedDate, setUndatedDate] = useState("");
  // What the athlete typed over a set, and the sets taken off, by the row's place in the draft.
  const [edits, setEdits] = useState<Map<number, RowEdit>>(new Map());
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  // Lines the athlete added that the reader missed, and the lines whose lift name is typed here.
  const [added, setAdded] = useState<HistoryRow[]>([]);
  const [nameEditable, setNameEditable] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // A new key empties the file input after each pick, so the same file can be chosen again.
  const [inputKey, setInputKey] = useState(0);

  const sourceApp = app === OTHER_APP ? otherApp.trim() : app;

  function reset() {
    setDraft(null);
    setChoices(new Map());
    setUndatedDate("");
    setEdits(new Map());
    setRemoved(new Set());
    setAdded([]);
    setNameEditable(new Set());
    setError(null);
  }

  const readMutation = useMutation({
    mutationFn: async (files: File[]) => {
      const form = new FormData();
      await files.reduce(async (prior, f) => {
        await prior;
        form.append("files", await fileForUpload(f), f.name);
      }, Promise.resolve());
      const res = await apiRequest("POST", "/api/athlete/history-import/read", form);
      return (await res.json()) as Draft;
    },
    onMutate: () => setError(null),
    onSuccess: (result) => {
      setDraft(result);
      // An unread line's boxes start as the reader left them: empty where it could not read.
      setEdits(new Map(result.incomplete.map((line, i) => [result.rows.length + i, incompleteAsRow(line).edit])));
      setNameEditable(new Set(result.incomplete.flatMap((line, i) => (line.exerciseNameAsWritten.trim() ? [] : [result.rows.length + i]))));
      setChoices(initialLiftChoices(result.exercises));
      const known = KNOWN_HISTORY_APPS.find((a) => result.suggestedApp && a.toLowerCase() === result.suggestedApp.toLowerCase());
      if (known) setApp(known);
    },
    onError: (err: unknown) => setError(err instanceof Error && err.message ? err.message : t("Forge couldn't read that. Try again.")),
  });

  // Every line: what was read whole, then what the source showed but could not be read in full
  // (listed with those boxes empty, never dropped), then what the athlete added.
  const allRows = useMemo<HistoryRow[]>(() => {
    if (!draft) return [];
    return [...draft.rows, ...draft.incomplete.map((line) => incompleteAsRow(line).row), ...added];
  }, [draft, added]);

  function addLine(like: HistoryRow, withName: boolean) {
    const index = allRows.length;
    setAdded((prev) => [...prev, { ...like, exerciseNameAsWritten: withName ? like.exerciseNameAsWritten : "", weight: 0, reps: 0, sets: 1, markedPr: false }]);
    setEdits((prev) => new Map(prev).set(index, { weight: null, reps: null, sets: 1 }));
    if (!withName) setNameEditable((prev) => new Set(prev).add(index));
  }

  // Every set whose lift is being kept, as it reads after the athlete's changes.
  const reviewed = useMemo(() => {
    if (!draft) return [];
    return applyRowEdits(allRows, edits, removed)
      .filter((r) => (choices.get(r.row.exerciseNameAsWritten) ?? { kind: "own_name" }).kind !== "leave_out");
  }, [draft, allRows, edits, removed, choices]);

  const rowsToSave = useMemo(() => reviewed.flatMap(({ row: r, valid }) => {
    const choice = choices.get(r.exerciseNameAsWritten) ?? { kind: "own_name" };
    const date = r.date ?? (undatedDate || null);
    if (!valid || choice.kind === "leave_out" || !date) return [];
    return [{
      exerciseNameAsWritten: r.exerciseNameAsWritten,
      exerciseId: choice.kind === "exercise" ? choice.id : null,
      date,
      weight: r.weight,
      unit: r.unit,
      reps: r.reps,
      sets: r.sets,
      markedPr: r.markedPr,
    }];
  }), [reviewed, choices, undatedDate]);

  const headingOf = useCallback((r: HistoryRow) => {
    const date = r.date ?? (undatedDate || null);
    return {
      who: null,
      workout: date ? t.date(new Date(`${date}T00:00:00`), { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : t("no date yet"),
    };
  }, [undatedDate, t]);
  const whoOf = useCallback(() => "", []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/athlete/history-import/save", {
        sourceApp,
        sourceKind: draft?.sourceKind ?? "file",
        rows: rowsToSave,
      });
      return (await res.json()) as { saved: number; alreadyThere: number; refused: number };
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["/api/athlete/imported-history"] });
      qc.invalidateQueries({ queryKey: ["/api/athlete/imported-history/exercise"] });
      const extra = result.alreadyThere > 0
        ? ` ${t.plural(result.alreadyThere, "{count} was already saved.", "{count} were already saved.")}`
        : "";
      toast.success(`${t.plural(result.saved, "Saved {count} set from {app}.", "Saved {count} sets from {app}.", { app: sourceApp })}${extra}`);
      reset();
      onOpenChange(false);
    },
    onError: (err: unknown) => toast.error(err instanceof Error && err.message ? err.message : t("Couldn't save your history. Try again.")),
  });

  const dates = (draft?.rows ?? []).flatMap((r) => (r.date ? [r.date] : [])).sort();
  const setsFound = allRows.reduce((n, r) => n + r.sets, 0);
  const setsToSave = rowsToSave.reduce((n, r) => n + r.sets, 0);
  const lifts = draft?.exercises.length ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Bring your history from another app")}</DialogTitle>
          <DialogDescription>
            {t("Your past weights, reps and PRs come with you, labelled with the app they came from. They show in your lift history and trends; they don't count toward comparisons with other athletes.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="history-app">{t("Which app?")}</Label>
          <select
            id="history-app"
            className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
            value={app}
            onChange={(e) => setApp(e.target.value)}
          >
            {[...KNOWN_HISTORY_APPS, OTHER_APP].map((a) => (
              <option key={a} value={a}>{a === OTHER_APP || a === "A notebook or spreadsheet" ? t(a) : a}</option>
            ))}
          </select>
          {app === OTHER_APP && (
            <Input
              aria-label={t("The app's name")}
              placeholder={t("The app's name")}
              value={otherApp}
              maxLength={60}
              onChange={(e) => setOtherApp(e.target.value)}
            />
          )}
        </div>

        {!draft && (
          <div className="space-y-3">
            <div className="rounded-md border border-border p-3 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">{t("If your app can export")}</p>
              <p>{t("Look in its settings for Export or Download data, save the CSV or Excel file, and upload it here.")}</p>
              <p className="mt-2 font-medium text-foreground">{t("If it can't")}</p>
              <p>{t("Take screenshots of its workout history or personal records screens, with the weights, reps and dates showing, and upload up to {max} at a time.", { max: MAX_SCREENSHOTS })}</p>
            </div>
            <Label
              htmlFor="history-files"
              className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-4 text-sm hover:border-primary/50"
            >
              {readMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
              {readMutation.isPending ? t("Reading…") : t("Choose a file or screenshots")}
            </Label>
            <input
              key={inputKey}
              id="history-files"
              type="file"
              multiple
              accept=".csv,.xlsx,.pdf,image/*"
              className="sr-only"
              disabled={readMutation.isPending}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []).slice(0, MAX_SCREENSHOTS);
                setInputKey((k) => k + 1);
                if (files.length) readMutation.mutate(files);
              }}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        )}

        {draft && (
          <div className="space-y-4">
            <p className="text-sm">
              {t("Found {sets} sets across {lifts} lifts", { sets: setsFound, lifts })}
              {dates.length > 0 && ` · ${t.date(new Date(`${dates[0]}T00:00:00`), { month: "short", year: "numeric" })} – ${t.date(new Date(`${dates[dates.length - 1]}T00:00:00`), { month: "short", year: "numeric" })}`}
            </p>
            {draft.notices.map((n, i) => (
              <p key={i} className="text-xs text-muted-foreground">{n}</p>
            ))}

            {draft.missingDates > 0 && (
              <div className="space-y-1 rounded-md border border-border p-3">
                <Label htmlFor="undated">
                  {t.plural(draft.missingDates, "{count} set had no date Forge could read. Give it one, or leave the date blank to leave it out.", "{count} sets had no date Forge could read. Give them one, or leave the date blank to leave them out.")}
                </Label>
                <Input id="undated" type="date" max={todayIso()} value={undatedDate} onChange={(e) => setUndatedDate(e.target.value)} />
              </div>
            )}

            <HistoryLiftMatcher
              exercises={draft.exercises}
              library={draft.library}
              choices={choices}
              onChoose={(name, choice) => setChoices((prev) => new Map(prev).set(name, choice))}
            />

            <HistorySetsReview
              rows={[...reviewed].sort((a, b) => (a.row.date ?? "").localeCompare(b.row.date ?? ""))}
              edits={edits}
              headingOf={headingOf}
              whoOf={whoOf}
              nameEditable={nameEditable}
              onEdit={(index, edit) => setEdits((prev) => new Map(prev).set(index, edit))}
              onRemove={(index) => setRemoved((prev) => new Set(prev).add(index))}
              onAddSet={(like) => addLine(like, true)}
              onAddLift={(like) => addLine(like, false)}
            />
          </div>
        )}

        {draft && (
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={reset}>{t("Start over")}</Button>
            <Button
              disabled={rowsToSave.length === 0 || !sourceApp || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t.plural(setsToSave, "Save {count} set", "Save {count} sets")}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
