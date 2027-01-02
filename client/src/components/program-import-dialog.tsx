/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-nested-ternary -- JSX in this repo's own style */
/**
 * "Import a program": upload a coach's own spreadsheet, CSV, PDF or photo of a whiteboard, check
 * what Forge read, and put it in the builder.
 *
 * NOTHING HERE SAVES A PROGRAM. The server reads the file and returns a draft
 * (server/program-import.ts); this dialog shows every day and row, which ones matched an
 * exercise in the library and which did not; the coach decides every unmatched row (pick a
 * suggestion, search the library, create the exercise, or leave the row out on purpose); then
 * "Put this in the builder" adds the days to the builder's own state, and the builder's normal
 * Save Program is what writes. Creating a missing exercise is the one write, and only on the
 * coach's tap, through the library's own create route.
 */
import { useEquipmentRoom } from "@/hooks/use-equipment-room";
import { missingEquipmentSentence } from "@shared/exercise-needs";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, Check, FileUp, Loader2, Plus, Search, X } from "lucide-react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { ExercisePickerDialog } from "@/components/exercise-picker-dialog";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { downscalePhotoFile } from "@/lib/photo-capture";
import { programNameFromFile } from "@/lib/imported-program-payload";
import {
  draftToBuilderDays,
  initialDecisions,
  rowKey,
  undecidedRows,
  type BuilderDay,
  type RowDecision,
} from "@/lib/program-import-to-builder";
import type { ImportDraft, ImportedExerciseRow, LibraryExercise } from "@shared/program-import";
import type { Exercise } from "@shared/schema";
import { toast } from "sonner";
import { useT } from "@/i18n";

type ServerDraft = ImportDraft & { sourceNotice: string | null; library: LibraryExercise[]; fileNames?: string[] };
type UnreadFile = { fileName: string; message: string };
type ReadResult = { drafts: ServerDraft[]; unread: UnreadFile[] };
/** How several files are read: pages of one program, or a program each. */
type ReadAs = "one" | "each";
/** The most files one import takes; the server holds the same number (MAX_IMPORT_FILES). */
const MAX_FILES = 12;

const ACCEPT = ".xlsx,.csv,.txt,.pdf,image/*,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function summary(row: ImportedExerciseRow): string {
  const parts: string[] = [];
  const setsReps = [row.sets != null ? `${row.sets}` : null, row.reps].filter(Boolean).join(" × ");
  if (setsReps) parts.push(setsReps);
  if (row.weight) parts.push(`@ ${row.weight}`);
  if (row.restSeconds != null) parts.push(`rest ${row.restSeconds}s`);
  if (row.supersetGroup) parts.push(`superset ${row.supersetGroup}`);
  if (row.notes) parts.push(row.notes);
  if (row.sets == null) parts.push("sets not given (3 will be used)");
  return parts.join(" · ");
}

async function fileForUpload(file: File): Promise<Blob> {
  // A photo is shrunk to a JPEG on the phone first: it uploads faster and is a format the server
  // can read whatever the camera saved (a HEIC the browser can decode becomes a JPEG here). If the
  // browser cannot decode it, the original goes and the server says what to do.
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

export function ProgramImportDialog({
  open,
  onOpenChange,
  apiBase,
  onApply,
  mode = "pages",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiBase: string;
  /** What happens to a draft the reader accepted. May save (and so take a moment, or fail). */
  onApply: (days: BuilderDay[], name: string | null) => void | Promise<void>;
  /**
   * "pages" (the builder): every file chosen is a page of ONE program, which goes into the builder.
   * "programs" (the Programs list): each file can be its own program; each is looked over and
   * saved in turn, and a name is always given.
   */
  mode?: "pages" | "programs";
}) {
  const t = useT();
  const qc = useQueryClient();
  // Every draft of this import, and which one is on screen. One file, or pages of one program, is
  // a queue of one.
  const [queue, setQueue] = useState<ServerDraft[]>([]);
  const [at, setAt] = useState(0);
  const draft: ServerDraft | null = queue[at] ?? null;
  const [unread, setUnread] = useState<UnreadFile[]>([]);
  const [readAs, setReadAs] = useState<ReadAs>(mode === "programs" ? "each" : "one");
  const [programName, setProgramName] = useState("");
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(0);
  const { room } = useEquipmentRoom();
  const [decisions, setDecisions] = useState<Map<string, RowDecision>>(new Map());
  const [error, setError] = useState<{ message: string; paywall: boolean } | null>(null);
  const [useName, setUseName] = useState(true);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  // A Free Agent cannot add to the library; a coach or an admin can create a missing exercise.
  const canCreate = apiBase !== "/api/athlete";

  const fallbackName = (d: ServerDraft) => d.name ?? programNameFromFile(d.fileNames?.[0] ?? "");

  function show(drafts: ServerDraft[], index: number) {
    const next = drafts[index];
    setQueue(drafts);
    setAt(index);
    setDecisions(next ? initialDecisions(next) : new Map());
    setProgramName(next ? fallbackName(next) : "");
    setUseName(true);
  }

  function reset() {
    show([], 0);
    setUnread([]);
    setError(null);
    setApplied(0);
  }

  const readMutation = useMutation({
    mutationFn: async (files: File[]) => {
      const form = new FormData();
      const ready = await Promise.all(files.map(fileForUpload));
      ready.forEach((blob, i) => form.append("files", blob, files[i].name));
      form.append("as", readAs);
      const res = await apiRequest("POST", `${apiBase}/programs/import-draft`, form);
      return (await res.json()) as ReadResult;
    },
    onMutate: () => setError(null),
    onSuccess: (result) => {
      setUnread(result.unread);
      setApplied(0);
      show(result.drafts, 0);
    },
    onError: (err: unknown) => {
      const status = err instanceof ApiError ? err.status : 0;
      const message = err instanceof Error && err.message
        ? err.message
        : "Forge couldn't read that file. Try again.";
      setError({ message, paywall: status === 402 });
    },
  });

  const createMutation = useMutation({
    mutationFn: async ({ key, name }: { key: string; name: string }) => {
      const res = await apiRequest("POST", `${apiBase}/exercises`, { name });
      return { key, exercise: (await res.json()) as Exercise };
    },
    onSuccess: ({ key, exercise }) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/exercises`] });
      decide(key, { kind: "exercise", exercise: { id: exercise.id, name: exercise.name, category: exercise.category ?? null, videoEligible: exercise.videoEligible ?? null } });
      toast.success(t("Added \"{name}\" to your exercise library", { name: exercise.name }));
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : t("Couldn't create that exercise")),
  });

  function decide(key: string, decision: RowDecision | null) {
    setDecisions((prev) => {
      const next = new Map(prev);
      if (decision) next.set(key, decision);
      else next.delete(key);
      return next;
    });
  }

  const waiting = draft ? undecidedRows(draft, decisions).length : 0;
  const rowCount = draft ? draft.days.reduce((n, d) => n + d.exercises.length, 0) : 0;

  const readyLabel = mode === "programs" ? t("Save this program") : t("Put this in the builder");
  const applyLabel = waiting > 0
    ? t.plural(waiting, "Choose an exercise for {count} row first", "Choose an exercise for {count} rows first")
    : readyLabel;

  function choose(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    if (files.length > MAX_FILES) {
      setError({ message: t("You chose {chosen} files. The most at one time is {count}. Choose {count} or fewer, then import the rest after.", { chosen: files.length, count: MAX_FILES }), paywall: false });
      return;
    }
    readMutation.mutate(files);
  }

  /** On to the next program of this import, or done when that was the last. */
  function moveOn(savedOne: boolean) {
    const savedSoFar = applied + (savedOne ? 1 : 0);
    if (at + 1 < queue.length) {
      setApplied(savedSoFar);
      show(queue, at + 1);
      return;
    }
    if (mode === "programs" && savedSoFar > 0) {
      toast.success(t.plural(savedSoFar, "{count} program saved from your files.", "{count} programs saved from your files."));
    }
    reset();
    onOpenChange(false);
  }

  async function apply() {
    if (!draft) return;
    const result = draftToBuilderDays(draft, decisions);
    if (!result.ok) return;
    const builderName = useName ? draft.name : null;
    const name = mode === "programs" ? programName.trim() : builderName;
    setApplying(true);
    try {
      await onApply(result.days, name);
    } catch (err: unknown) {
      // The draft stays on screen: nothing the reader decided is lost to a failed save.
      toast.error(err instanceof Error && err.message ? t(err.message) : t("Could not save program"));
      return;
    } finally {
      setApplying(false);
    }
    moveOn(true);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Import a program")}</DialogTitle>
          <DialogDescription>
            {mode === "programs"
              ? t("Upload Excel files, CSVs, PDFs or photos of your programs, several at once if you like. Forge drafts each one here for you to check, and saves a program only when you press Save.")
              : t("Upload an Excel file, a CSV, a PDF or a photo of the program (a whiteboard or a printed sheet). Forge drafts it here for you to check. Nothing is saved until you press Save Program.")}
          </DialogDescription>
          <p className="text-sm font-medium text-foreground" data-testid="text-import-file-limit">
            {t("You can choose up to {count} files at a time, 15 MB each.", { count: MAX_FILES })}
          </p>
        </DialogHeader>

        {!draft && (
          <div className="space-y-3">
            {mode === "programs" && (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("When you choose several files")}>
                {(["each", "one"] as const).map((choice) => (
                  <Button
                    key={choice}
                    type="button"
                    size="sm"
                    role="radio"
                    aria-checked={readAs === choice}
                    variant={readAs === choice ? "default" : "outline"}
                    disabled={readMutation.isPending}
                    onClick={() => setReadAs(choice)}
                    data-testid={`button-import-as-${choice}`}
                  >
                    {choice === "each" ? t("Each file is its own program") : t("All files are pages of one program")}
                  </Button>
                ))}
              </div>
            )}
            <label
              className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground hover:bg-surface"
              data-testid="label-import-file"
            >
              {readMutation.isPending ? (
                <>
                  <Loader2 className="h-6 w-6 animate-spin" />
                  {t("Reading your files. A long program, or several files, can take a few minutes.")}
                </>
              ) : (
                <>
                  <FileUp className="h-6 w-6" />
                  {t("Choose files or take a photo")}
                  <span className="text-xs">{t(".xlsx, .csv, .pdf or photos. Up to {count} at once, 15 MB each.", { count: MAX_FILES })}</span>
                  {mode === "pages" && (
                    <span className="text-xs">{t("Several files are read as pages of one program, in the order you choose them.")}</span>
                  )}
                </>
              )}
              <input
                type="file"
                multiple
                accept={ACCEPT}
                className="sr-only"
                disabled={readMutation.isPending}
                data-testid="input-import-file"
                onChange={(e) => {
                  const chosen = e.target.files;
                  choose(chosen);
                  // eslint-disable-next-line ts-patterns/no-param-reassign -- clearing the input so the same files can be chosen again after a refusal
                  e.target.value = "";
                }}
              />
            </label>
            {error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm" role="alert" data-testid="text-import-error">
                {error.message}
                {error.paywall && (
                  <>
                    {" "}
                    <Link href="/athlete/upgrade" className="font-medium underline">
                      {t("See plans")}
                    </Link>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {draft && (
          <div className="space-y-4">
            {queue.length > 1 && (
              <p className="text-sm font-medium" data-testid="text-import-position">
                {t("Program {at} of {count}", { at: at + 1, count: queue.length })}
                {draft.fileNames?.[0] ? ` · ${draft.fileNames[0]}` : ""}
              </p>
            )}
            {unread.length > 0 && (
              <div className="rounded-md border border-amber-400/50 bg-amber-400/5 p-3 text-sm" role="alert" data-testid="text-import-unread">
                <p className="font-medium">{t.plural(unread.length, "{count} file was not read:", "{count} files were not read:")}</p>
                <ul className="mt-1 list-disc pl-5">
                  {unread.map((u) => (
                    <li key={u.fileName}>
                      {u.fileName}: {t(u.message)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {mode === "programs" && (
              <div className="space-y-1">
                <Label htmlFor="import-program-name">{t("Program name")}</Label>
                <Input
                  id="import-program-name"
                  value={programName}
                  onChange={(e) => setProgramName(e.target.value)}
                  data-testid="input-import-program-name"
                />
              </div>
            )}
            {draft.sourceNotice && (
              <p className="rounded-md bg-amber-400/10 p-3 text-sm text-amber-500">{draft.sourceNotice}</p>
            )}
            {draft.note && <p className="rounded-md bg-surface p-3 text-sm">{t("Forge's note: {note}", { note: draft.note })}</p>}
            <p className="text-sm text-muted-foreground" data-testid="text-import-summary">
              {t.plural(draft.days.length, "{count} day", "{count} days")}, {t.plural(rowCount, "{count} row", "{count} rows")}.{" "}
              {waiting > 0
                ? t.plural(waiting, "{count} row needs you to choose the exercise.", "{count} rows need you to choose the exercise.")
                : t("Every row has an exercise.")}
            </p>

            {draft.days.map((day, di) => (
              <div key={di} className="rounded-lg border border-border p-3">
                <div className="mb-2 flex items-center gap-2 font-medium">
                  {day.title}
                  {day.isRestDay && <Badge variant="secondary">{t("Rest day")}</Badge>}
                </div>
                {day.exercises.length === 0 && !day.isRestDay && (
                  <p className="text-sm text-muted-foreground">{t("No exercises on this day.")}</p>
                )}
                <div className="space-y-2">
                  {day.exercises.map((row, ri) => {
                    const key = rowKey(di, ri);
                    const decision = decisions.get(key);
                    const flagged = row.match.status === "flagged";
                    return (
                      <div
                        key={key}
                        className={`rounded-md p-2 text-sm ${!decision ? "border border-amber-400/50 bg-amber-400/5" : "bg-surface"}`}
                        data-testid={`row-import-${di}-${ri}`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{row.nameAsWritten}</span>
                          {decision?.kind === "exercise" && (
                            <span className="flex items-center gap-1 text-emerald-500">
                              <Check className="h-3.5 w-3.5" />
                              {decision.exercise.name}
                            </span>
                          )}
                          {decision?.kind === "exercise" && room && missingEquipmentSentence(decision.exercise, room) && (
                            <span className="text-xs text-amber-500" data-testid={`room-marker-import-${di}-${ri}`}>
                              {missingEquipmentSentence(decision.exercise, room)}
                            </span>
                          )}
                          {decision?.kind === "skip" && <span className="text-muted-foreground">{t("Left out")}</span>}
                          {!decision && (
                            <span className="flex items-center gap-1 text-amber-500">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {t("Not matched to an exercise")}
                            </span>
                          )}
                          {decision && (flagged || decision.kind === "skip") && (
                            <button type="button" className="text-xs underline" onClick={() => decide(key, null)}>
                              {t("Change")}
                            </button>
                          )}
                          {decision && !flagged && decision.kind === "exercise" && (
                            <button type="button" className="text-xs underline" onClick={() => setPickerFor(key)}>
                              {t("Change")}
                            </button>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">{summary(row)}</div>
                        {!decision && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {row.match.status === "flagged" && row.match.suggestions.map((s) => (
                              <Button
                                key={s.id}
                                size="sm"
                                variant="outline"
                                onClick={() => decide(key, { kind: "exercise", exercise: s })}
                              >
                                {s.name}
                              </Button>
                            ))}
                            <Button size="sm" variant="outline" onClick={() => setPickerFor(key)}>
                              <Search className="h-3.5 w-3.5" />
                              {t("Search the library")}
                            </Button>
                            {canCreate && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={createMutation.isPending}
                                onClick={() => createMutation.mutate({ key, name: row.nameAsWritten })}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                {t("Create \"{name}\"", { name: row.nameAsWritten })}
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => decide(key, { kind: "skip" })}>
                              <X className="h-3.5 w-3.5" />
                              {t("Leave out")}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {draft.notPlaced.length > 0 && (
              <div className="rounded-md border border-border p-3 text-sm">
                <p className="font-medium">{t("Forge saw these and couldn't place them. Add them by hand if they belong:")}</p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {draft.notPlaced.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}

            {mode === "pages" && draft.name && (
              <div className="flex items-center gap-2">
                <Checkbox id="import-use-name" checked={useName} onCheckedChange={(v) => setUseName(v === true)} />
                <Label htmlFor="import-use-name">{t("Name the program \"{name}\"", { name: draft.name })}</Label>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {draft && queue.length === 1 && (
            <Button variant="outline" onClick={reset} disabled={applying}>
              {t("Choose other files")}
            </Button>
          )}
          {draft && queue.length > 1 && (
            <Button variant="outline" onClick={() => moveOn(false)} disabled={applying} data-testid="button-import-skip">
              {t("Skip this one")}
            </Button>
          )}
          {draft && (
            <Button
              onClick={apply}
              disabled={waiting > 0 || applying || (mode === "programs" && programName.trim() === "")}
              data-testid="button-import-apply"
            >
              {applying && <Loader2 className="h-4 w-4 animate-spin" />}
              {applyLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>

      <ExercisePickerDialog
        apiBase={apiBase}
        open={pickerFor !== null}
        onOpenChange={(next) => !next && setPickerFor(null)}
        onSelect={(exercise: Exercise) => {
          if (!pickerFor) return;
          decide(pickerFor, {
            kind: "exercise",
            exercise: { id: exercise.id, name: exercise.name, category: exercise.category ?? null, videoEligible: exercise.videoEligible ?? null },
          });
          setPickerFor(null);
        }}
      />
    </Dialog>
  );
}
