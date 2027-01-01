/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-nested-ternary -- JSX in this repo's own style */
/**
 * "Bring in old history" for a coach (2026-12-31): old program sheets, scans, screenshots of a
 * spreadsheet or the spreadsheet itself, holding what athletes actually lifted. The rules are in
 * shared/coach-history-import.ts.
 *
 * Three things are checked before anything is saved, each one the coach's decision:
 *   1. WHO each name on the sheet is, from this coach's own roster (Forge proposes).
 *   2. WHEN each workout was done, for a workout the sheet did not date.
 *   3. WHICH library exercise each lift is.
 * NOTHING IS SAVED UNTIL "Save". Each set is then kept on its athlete, on its date, under its
 * workout's name, labelled as imported everywhere it shows.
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
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { downscalePhotoFile } from "@/lib/photo-capture";
import { HistoryLiftMatcher, initialLiftChoices, type LiftChoice, type LiftToMatch } from "@/components/history-lift-matcher";
import { KNOWN_HISTORY_APPS, MAX_SCREENSHOTS, OTHER_APP } from "@shared/lift-history-import";
import { HistorySetsReview } from "@/components/history-sets-review";
import { HistorySheetViewer, type SheetToShow } from "@/components/history-sheet-viewer";
import { COACH_DEFAULT_SOURCE, applyRowEdits, incompleteAsRow, personKey, undatedWorkoutKey, type AthleteMatch, type CoachHistoryRow, type CoachIncompleteRow, type RowEdit } from "@shared/coach-history-import";
import type { LibraryExercise } from "@shared/program-import";
import { toast } from "sonner";
import { useT } from "@/i18n";

type Draft = {
  sourceKind: "file" | "screenshot";
  programName: string | null;
  rows: CoachHistoryRow[];
  incomplete: CoachIncompleteRow[];
  exercises: LiftToMatch[];
  people: Array<{ nameAsWritten: string | null; setCount: number; match: AthleteMatch }>;
  roster: Array<{ id: number; name: string }>;
  notices: string[];
  library: LibraryExercise[];
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const lower = (s: string | null) => personKey(s).toLowerCase();

async function fileForUpload(file: File): Promise<Blob> {
  // A photo is shrunk to a JPEG first, as the program import does: faster, and a format the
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

/** Sends the sheets to be kept with a saved upload. False when they could not be kept. */
async function keepSheets(importId: string, sheets: SheetToShow[]): Promise<boolean> {
  try {
    const form = new FormData();
    sheets.forEach((s) => form.append("files", s.blob, s.name));
    await apiRequest("POST", `/api/coach/history-import/${encodeURIComponent(importId)}/sheets`, form);
    return true;
  } catch {
    return false;
  }
}

/** Forge's proposal for each name: a clear match is taken, and sets under no name go to the
 *  athlete whose page the import was opened from. Everything else waits for the coach. */
function initialPeople(draft: Draft, defaultAthleteId: number | null): Map<string, number | null> {
  return new Map(draft.people.map((p) => {
    const proposed = p.match.status === "matched" ? p.match.athleteId : p.nameAsWritten == null ? defaultAthleteId : null;
    return [lower(p.nameAsWritten), proposed];
  }));
}

export function CoachHistoryImportDialog({
  open,
  onOpenChange,
  defaultAthlete = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The athlete whose page this was opened from: sets the sheet puts under no name are theirs. */
  defaultAthlete?: { id: number; name: string } | null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [source, setSource] = useState<string>(COACH_DEFAULT_SOURCE);
  const [otherSource, setOtherSource] = useState("");
  const [programName, setProgramName] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [people, setPeople] = useState<Map<string, number | null>>(new Map());
  const [workoutDates, setWorkoutDates] = useState<Map<string, string>>(new Map());
  const [choices, setChoices] = useState<Map<string, LiftChoice>>(new Map());
  // What the coach typed over a set, and the sets taken off, by the row's place in the draft.
  const [edits, setEdits] = useState<Map<number, RowEdit>>(new Map());
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  // Lines the coach added that the reader missed, and the lines whose lift name is typed here.
  const [added, setAdded] = useState<CoachHistoryRow[]>([]);
  const [nameEditable, setNameEditable] = useState<Set<number>>(new Set());
  // The files as they were sent to be read: shown beside the numbers, then kept with the upload.
  const [sheets, setSheets] = useState<SheetToShow[]>([]);
  const [error, setError] = useState<string | null>(null);
  // A new key empties the file input after each pick, so the same file can be chosen again.
  const [inputKey, setInputKey] = useState(0);

  const sourceApp = source === OTHER_APP ? otherSource.trim() : source;

  function reset() {
    setDraft(null);
    setPeople(new Map());
    setWorkoutDates(new Map());
    setChoices(new Map());
    setEdits(new Map());
    setRemoved(new Set());
    setAdded([]);
    setNameEditable(new Set());
    setSheets([]);
    setError(null);
  }

  // Every line: what was read whole, then what the sheet showed but could not be read in full
  // (listed with those boxes empty, never dropped), then what the coach added.
  const allRows = useMemo<CoachHistoryRow[]>(() => {
    if (!draft) return [];
    const unread = draft.incomplete.map((line, i) => ({ ...incompleteAsRow(line).row, position: draft.rows.length + i }));
    return [...draft.rows, ...unread, ...added];
  }, [draft, added]);

  function addLine(like: CoachHistoryRow, withName: boolean) {
    const index = allRows.length;
    setAdded((prev) => [...prev, { ...like, exerciseNameAsWritten: withName ? like.exerciseNameAsWritten : "", weight: 0, reps: 0, sets: 1, markedPr: false, position: index }]);
    setEdits((prev) => new Map(prev).set(index, { weight: null, reps: null, sets: 1 }));
    if (!withName) setNameEditable((prev) => new Set(prev).add(index));
  }

  const readMutation = useMutation({
    mutationFn: async (files: File[]) => {
      const prepared = await files.reduce<Promise<SheetToShow[]>>(
        async (prior, f) => [...(await prior), { name: f.name, blob: await fileForUpload(f) }],
        Promise.resolve([]),
      );
      const form = new FormData();
      prepared.forEach((s) => form.append("files", s.blob, s.name));
      const res = await apiRequest("POST", "/api/coach/history-import/read", form);
      const read = (await res.json()) as Draft;
      setSheets(prepared);
      return read;
    },
    onMutate: () => setError(null),
    onSuccess: (result) => {
      setDraft(result);
      // An unread line's boxes start as the reader left them: empty where it could not read.
      setEdits(new Map(result.incomplete.map((line, i) => [result.rows.length + i, incompleteAsRow(line).edit])));
      setNameEditable(new Set(result.incomplete.flatMap((line, i) => (line.exerciseNameAsWritten.trim() ? [] : [result.rows.length + i]))));
      setPeople(initialPeople(result, defaultAthlete?.id ?? null));
      setChoices(initialLiftChoices(result.exercises));
      if (result.programName && !programName.trim()) setProgramName(result.programName);
    },
    onError: (err: unknown) => setError(err instanceof Error && err.message ? err.message : t("Forge couldn't read that. Try again.")),
  });

  // Each workout that has sets with no date, in the order the sheet wrote them.
  const undatedWorkouts = useMemo(() => {
    const found = allRows.filter((r) => r.date == null).reduce((m, r) => {
      const key = undatedWorkoutKey(r.workoutLabel);
      const prior = m.get(key);
      return m.set(key, { key, label: r.workoutLabel, sets: (prior?.sets ?? 0) + r.sets });
    }, new Map<string, { key: string; label: string | null; sets: number }>());
    return [...found.values()];
  }, [allRows]);

  // Every set that has an athlete and a lift to be saved under, as it reads after the coach's
  // changes. A set still waiting for its workout's date is listed too, so it can be checked.
  const reviewed = useMemo(() => {
    if (!draft) return [];
    return applyRowEdits(allRows, edits, removed).filter((r) => {
      const choice = choices.get(r.row.exerciseNameAsWritten) ?? { kind: "own_name" };
      return people.get(lower(r.row.athleteNameAsWritten)) != null && choice.kind !== "leave_out";
    });
  }, [draft, allRows, edits, removed, people, choices]);

  const dateOf = useCallback(
    (r: CoachHistoryRow) => r.date ?? (workoutDates.get(undatedWorkoutKey(r.workoutLabel)) || null),
    [workoutDates],
  );

  const rowsToSave = useMemo(() => reviewed.flatMap(({ row: r, valid }) => {
    const athleteId = people.get(lower(r.athleteNameAsWritten)) ?? null;
    const choice = choices.get(r.exerciseNameAsWritten) ?? { kind: "own_name" };
    const date = dateOf(r);
    if (!valid || athleteId == null || choice.kind === "leave_out" || !date) return [];
    return [{
      athleteId,
      exerciseNameAsWritten: r.exerciseNameAsWritten,
      exerciseId: choice.kind === "exercise" ? choice.id : null,
      date,
      weight: r.weight,
      unit: r.unit,
      reps: r.reps,
      sets: r.sets,
      markedPr: r.markedPr,
      workoutLabel: r.workoutLabel,
      position: r.position,
    }];
  }), [reviewed, people, choices, dateOf]);

  const rosterName = useCallback(
    (r: CoachHistoryRow) => draft?.roster.find((a) => a.id === people.get(lower(r.athleteNameAsWritten)))?.name ?? null,
    [draft, people],
  );
  const headingOf = useCallback((r: CoachHistoryRow) => {
    const date = dateOf(r);
    const when = date ? t.date(new Date(`${date}T00:00:00`), { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : t("no date yet");
    return { who: rosterName(r), workout: r.workoutLabel ? `${r.workoutLabel} · ${when}` : when };
  }, [dateOf, rosterName, t]);
  const whoOf = useCallback((r: CoachHistoryRow) => lower(r.athleteNameAsWritten), []);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/coach/history-import/save", {
        sourceApp,
        sourceKind: draft?.sourceKind ?? "file",
        programName: programName.trim() || null,
        rows: rowsToSave,
      });
      const result = (await res.json()) as { importId: string; saved: number; alreadyThere: number; athletes: number; notOnRoster: number };
      // The sheets are kept with the upload so a number can be checked later. The history is
      // already saved: if the sheets cannot be kept, say so and keep the history.
      const sheetsKept = result.saved === 0 || sheets.length === 0 ? true : await keepSheets(result.importId, sheets);
      return { ...result, sheetsKept };
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].includes("/imported-history") });
      const extra = result.alreadyThere > 0
        ? ` ${t.plural(result.alreadyThere, "{count} was already saved.", "{count} were already saved.")}`
        : "";
      toast.success(`${t.plural(result.saved, "Saved {count} set", "Saved {count} sets")} · ${t.plural(result.athletes, "{count} athlete", "{count} athletes")}.${extra}`);
      if (!result.sheetsKept) toast.error(t("The history is saved, but the sheets themselves could not be kept with it."));
      reset();
      onOpenChange(false);
    },
    onError: (err: unknown) => toast.error(err instanceof Error && err.message ? err.message : t("Couldn't save the history. Try again.")),
  });

  const setsFound = allRows.reduce((n, r) => n + r.sets, 0);
  const setsToSave = rowsToSave.reduce((n, r) => n + r.sets, 0);
  const athletesToSave = new Set(rowsToSave.map((r) => r.athleteId)).size;
  const setsLeftOut = setsFound - setsToSave;
  const hasPictures = sheets.some((s) => s.blob.type.startsWith("image/"));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className={`max-h-[90dvh] overflow-y-auto ${draft && hasPictures ? "max-w-lg md:max-w-5xl" : "max-w-lg"}`}>
        <DialogHeader>
          <DialogTitle>{t("Bring in old lifting history")}</DialogTitle>
          <DialogDescription>
            {defaultAthlete
              ? t("Upload old program sheets or a spreadsheet showing what {name} lifted. Each set is kept on its date, under its workout, and labelled as imported. It doesn't count toward comparisons with other athletes.", { name: defaultAthlete.name })
              : t("Upload old program sheets or a spreadsheet showing what your athletes lifted. Each set is kept on its athlete and its date, under its workout, and labelled as imported. It doesn't count toward comparisons with other athletes.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="coach-history-source">{t("Where is it from?")}</Label>
          <select
            id="coach-history-source"
            className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            {[...KNOWN_HISTORY_APPS, OTHER_APP].map((a) => (
              <option key={a} value={a}>{a === OTHER_APP || a === COACH_DEFAULT_SOURCE ? t(a) : a}</option>
            ))}
          </select>
          {source === OTHER_APP && (
            <Input
              aria-label={t("The app's name")}
              placeholder={t("The app's name")}
              value={otherSource}
              maxLength={60}
              onChange={(e) => setOtherSource(e.target.value)}
            />
          )}
          <Label htmlFor="coach-history-program" className="block pt-2">{t("The old program's name (optional)")}</Label>
          <Input
            id="coach-history-program"
            placeholder={t("Fall off-season, for example")}
            value={programName}
            maxLength={120}
            onChange={(e) => setProgramName(e.target.value)}
          />
        </div>

        {!draft && (
          <div className="space-y-3">
            <div className="rounded-md border border-border p-3 text-sm text-muted-foreground">
              <p>{t("A spreadsheet or CSV with a date, exercise, weight and reps column is read as it is; add an athlete column and one file can hold the whole team.")}</p>
              <p className="mt-2">{t("For paper, take a photo of each sheet. For a spreadsheet on a computer screen, take screenshots. Upload up to {max} at a time, with the weights, reps and dates readable.", { max: MAX_SCREENSHOTS })}</p>
              <p className="mt-2">{t("Only sets with a weight written in are brought over. A program with no weights filled in has no history in it.")}</p>
            </div>
            <Label
              htmlFor="coach-history-files"
              className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-4 text-sm hover:border-primary/50"
            >
              {readMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
              {readMutation.isPending ? t("Reading…") : t("Choose files, photos or screenshots")}
            </Label>
            <input
              key={inputKey}
              id="coach-history-files"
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
          <div className={hasPictures ? "md:grid md:grid-cols-2 md:items-start md:gap-4" : ""}>
          {hasPictures && <HistorySheetViewer sheets={sheets} className="sticky top-0 z-10 mb-3 md:top-2 md:mb-0" />}
          <div className="space-y-4">
            <p className="text-sm">
              {t("Found {sets} sets across {lifts} lifts", { sets: setsFound, lifts: draft.exercises.length })}
            </p>
            {draft.notices.map((n, i) => (
              <p key={i} className="text-xs text-muted-foreground">{n}</p>
            ))}

            <div className="space-y-2">
              <p className="text-sm font-medium">{t("Whose sets are these?")}</p>
              {draft.roster.length === 0 && (
                <p className="text-sm text-destructive">{t("There is nobody on your roster yet, so there is nobody to put this history on.")}</p>
              )}
              {draft.people.map((p) => {
                const key = lower(p.nameAsWritten);
                const chosen = people.get(key) ?? null;
                return (
                  <div key={key} className="rounded-md border border-border p-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{p.nameAsWritten ?? t("No name on the sheet")}</p>
                      <Badge variant="outline">{t.plural(p.setCount, "{count} set", "{count} sets")}</Badge>
                    </div>
                    <select
                      aria-label={t("Athlete for {name}", { name: p.nameAsWritten ?? t("No name on the sheet") })}
                      className="mt-2 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      value={chosen == null ? "" : String(chosen)}
                      onChange={(ev) => {
                        const v = ev.target.value;
                        setPeople((prev) => new Map(prev).set(key, v ? Number(v) : null));
                      }}
                    >
                      <option value="">{t("Leave these sets out")}</option>
                      {draft.roster.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                    {chosen == null && p.match.status !== "matched" && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {p.nameAsWritten == null
                          ? t("Choose the athlete these belong to.")
                          : p.match.status === "ambiguous"
                            ? t("More than one athlete on your roster fits this name. Choose which.")
                            : t("Nobody on your roster matched this name. Choose the athlete, or leave these out.")}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {undatedWorkouts.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("When was each workout?")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("These had no full date Forge could read. Give each workout its date so it lands on the right day; leave one blank to leave it out.")}
                </p>
                {undatedWorkouts.map((w) => (
                  <div key={w.key} className="flex items-center justify-between gap-2 rounded-md border border-border p-2">
                    <Label htmlFor={`workout-date-${w.key}`} className="text-sm">
                      {w.label ?? t("Sets with no workout name")} · {t.plural(w.sets, "{count} set", "{count} sets")}
                    </Label>
                    <Input
                      id={`workout-date-${w.key}`}
                      type="date"
                      className="w-40 shrink-0"
                      max={todayIso()}
                      value={workoutDates.get(w.key) ?? ""}
                      onChange={(e) => setWorkoutDates((prev) => new Map(prev).set(w.key, e.target.value))}
                    />
                  </div>
                ))}
              </div>
            )}

            <HistoryLiftMatcher
              exercises={draft.exercises}
              library={draft.library}
              choices={choices}
              onChoose={(name, choice) => setChoices((prev) => new Map(prev).set(name, choice))}
            />

            <HistorySetsReview
              rows={reviewed}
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
          </div>
        )}

        {draft && (
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:items-stretch">
            {setsLeftOut > 0 && (
              <p className="text-xs text-muted-foreground">
                {t.plural(setsLeftOut, "{count} set will not be saved yet: it still needs an athlete, a date or a number, or its lift was left out.", "{count} sets will not be saved yet: they still need an athlete, a date or a number, or their lift was left out.")}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={reset}>{t("Start over")}</Button>
              <Button
                disabled={rowsToSave.length === 0 || !sourceApp || saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t.plural(setsToSave, "Save {count} set", "Save {count} sets")}
                {athletesToSave > 1 && ` · ${t.plural(athletesToSave, "{count} athlete", "{count} athletes")}`}
              </Button>
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
