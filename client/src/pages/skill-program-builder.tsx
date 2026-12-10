import { useEffect, useState } from "react";
import { useParams, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SkillPickerDialog } from "@/components/skill-picker-dialog";
import { AssignSkillProgramDialog } from "@/components/assign-skill-program-dialog";
import { ExerciseOwnershipBadge } from "@/components/exercise-ownership-badge";
import { ProgramAiChatPanel } from "@/components/program-ai-chat-panel";
import { apiRequest, ApiError, getJson } from "@/lib/queryClient";
import { toast } from "sonner";
import { Plus, Trash2, Save, ArrowLeft, MoonStar, Send, Lock, ChevronUp, ChevronDown, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SkillExercise } from "@shared/schema";
import { ReadFailed } from "@/components/read-failed";
import { msg, useT } from "@/i18n";

type RosterEntry = { id: number; name: string; email: string };

type SkillTrackingLevel = "none" | "sprint" | "mechanics";

type LocalExercise = {
  key: string;
  skillExerciseId: number;
  skillExerciseName: string;
  sets: number;
  reps: string;
  // Optional per-set override -- null means every set shares `reps` above
  // (today's exact behavior). Index i is Set i+1's target; length can be
  // shorter than `sets` (the extra sets just fall back to `reps`).
  perSetReps: (number | null)[] | null;
  restSeconds: string;
  notes: string;
  trackingLevel: SkillTrackingLevel;
  // Admin-editable per-drill gate on SprintTrackingToggle -- see
  // skillExercises.videoEligible's own comment in shared/schema.ts. Only an
  // explicit false hides the toggle (unless it's already on, so a coach can
  // still turn off an existing capture -- see the render site).
  videoEligible: boolean | null;
};

type LocalDay = {
  key: string;
  // The skill_program_days row this came from, sent back on save so the
  // server matches it by identity rather than position -- athletes'
  // captured sessions, day completions and comments all hang off that row.
  serverId?: number;
  title: string;
  isRestDay: boolean;
  exercises: LocalExercise[];
};

function uid() {
  return crypto.randomUUID();
}

// Local-only safety net for the same gap as the strength ProgramBuilderPage
// (see its own ProgramDraft comment): this builder also only writes to the
// server on an explicit "Save Program" tap, so an interruption before that
// -- forced logout, crashed tab, navigating away mid-edit -- would
// otherwise lose everything with no way back.
type SkillProgramDraft = {
  name: string;
  description: string;
  days: LocalDay[];
  weekNames: string[];
  savedAt: number;
};

function skillDraftStorageKey(apiBase: string, programId: number) {
  return `forge:skill-program-draft:${apiBase}:${programId}`;
}

function loadSkillProgramDraft(apiBase: string, programId: number): SkillProgramDraft | null {
  try {
    const raw = localStorage.getItem(skillDraftStorageKey(apiBase, programId));
    return raw ? (JSON.parse(raw) as SkillProgramDraft) : null;
  } catch {
    return null;
  }
}

function saveSkillProgramDraft(
  apiBase: string,
  programId: number,
  draft: Omit<SkillProgramDraft, "savedAt">,
) {
  try {
    localStorage.setItem(
      skillDraftStorageKey(apiBase, programId),
      JSON.stringify({ ...draft, savedAt: Date.now() }),
    );
  } catch {
    // Storage full/unavailable (private browsing, etc) -- the draft is a
    // nice-to-have safety net, not something worth surfacing an error for.
  }
}

function clearSkillProgramDraft(apiBase: string, programId: number) {
  try {
    localStorage.removeItem(skillDraftStorageKey(apiBase, programId));
  } catch {
    // best-effort
  }
}

function makeDay(): LocalDay {
  return { key: uid(), title: "Skill Session", isRestDay: false, exercises: [] };
}

// Same "flat day list, bucketed into weeks of 7" model as the strength
// program builder -- there's no separate "Add Week" action, just days.
function chunkIntoWeeks(days: LocalDay[]) {
  const chunks: LocalDay[][] = [];
  for (let i = 0; i < days.length; i += 7) chunks.push(days.slice(i, i + 7));
  return chunks;
}

function stateFromProgram(program: any) {
  const days: LocalDay[] = [];
  const weekNames: string[] = [];
  for (const w of program.weeks) {
    weekNames.push(w.name ?? `Week ${w.weekNumber}`);
    for (const d of w.days) {
      days.push({
        key: uid(),
        serverId: d.id,
        title: d.title,
        isRestDay: d.isRestDay,
        exercises: d.exercises.map((pe: any) => ({
          key: uid(),
          skillExerciseId: pe.skillExercise.id,
          skillExerciseName: pe.skillExercise.name,
          sets: pe.sets,
          reps: pe.reps,
          perSetReps: pe.perSetReps ?? null,
          restSeconds: pe.restSeconds != null ? String(pe.restSeconds) : "",
          notes: pe.notes ?? "",
          trackingLevel: (pe.trackingLevel ?? "none") as SkillTrackingLevel,
          videoEligible: pe.skillExercise.videoEligible ?? null,
        })),
      });
    }
  }
  return {
    name: program.name as string,
    description: (program.description as string) ?? "",
    days,
    weekNames,
  };
}

/** Skill Program Builder -- mirrors the strength ProgramBuilderPage's
 * flat-days-chunked-into-weeks editing model, but against skill_programs
 * and deliberately without the strength-specific machinery that doesn't
 * apply to a drill: no training blocks, no supersets, no drag reordering
 * (simple up/down buttons instead -- skill sessions are typically short
 * lists), no AI chat. The one camera-tracking control it does have is a
 * flat 3-way toggle (none/sprint/mechanics) -- skills only ever has two
 * trackable signals, unlike the strength builder's category-aware levels. */
export function SkillProgramBuilderPage({
  apiBase,
  routeBase,
  showAssign = true,
  showAiChat = false,
}: {
  apiBase: string;
  routeBase: string;
  showAssign?: boolean;
  showAiChat?: boolean;
}) {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const programId = Number(id);

  const { data: program, isLoading, isError, refetch } = useQuery<any>({
    queryKey: [`${apiBase}/skill-programs`, programId],
    queryFn: () => getJson(`${apiBase}/skill-programs/${programId}`),
  });
  const { data: roster = [] } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
    enabled: showAssign,
  });
  const editable = program?.editable !== false;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [days, setDays] = useState<LocalDay[]>([]);
  const [weekNames, setWeekNames] = useState<string[]>([]);
  const [pickerForDay, setPickerForDay] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);

  useEffect(() => {
    if (program && !hydrated) {
      const draft = loadSkillProgramDraft(apiBase, programId);
      const state = draft ?? stateFromProgram(program);
      setName(state.name);
      setDescription(state.description);
      setDays(state.days);
      setWeekNames(state.weekNames);
      setHydrated(true);
      if (draft) {
        toast.info(t("Restored unsaved changes from your last session here"), {
          description: t("Save Program to keep them, or Discard to go back to the last saved version."),
          duration: 10000,
          action: {
            label: t("Discard"),
            onClick: () => {
              clearSkillProgramDraft(apiBase, programId);
              const fresh = stateFromProgram(program);
              setName(fresh.name);
              setDescription(fresh.description);
              setDays(fresh.days);
              setWeekNames(fresh.weekNames);
            },
          },
        });
      }
    }
  }, [program, hydrated, apiBase, programId]);

  // Mirrors every edit to localStorage -- see the SkillProgramDraft comment
  // up top. Keyed only to the actual content fields, not to saveMutation's
  // state, for the same reason as the strength builder: a successful save
  // clears the draft directly (onSuccess below), so gating this on mutation
  // state would leave post-save edits unprotected until the next save.
  useEffect(() => {
    if (!hydrated) return;
    saveSkillProgramDraft(apiBase, programId, { name, description, days, weekNames });
  }, [hydrated, apiBase, programId, name, description, days, weekNames]);

  // Called by the AI chat panel after each turn with the fresh skill program
  // it just wrote -- same immediate-update pattern as the strength builder's
  // handleChatApplied, no refetch round-trip needed.
  function handleChatApplied(updatedProgram: any) {
    const state = stateFromProgram(updatedProgram);
    setName(state.name);
    setDescription(state.description);
    setDays(state.days);
    setWeekNames(state.weekNames);
  }

  function updateDay(dayKey: string, updater: (day: LocalDay) => LocalDay) {
    setDays((prev) => prev.map((d) => (d.key === dayKey ? updater(d) : d)));
  }

  function addDay() {
    setDays((prev) => [...prev, makeDay()]);
  }

  function removeDay(dayKey: string) {
    setDays((prev) => prev.filter((d) => d.key !== dayKey));
  }

  function renameWeek(weekIndex: number, value: string) {
    setWeekNames((prev) => {
      const next = [...prev];
      next[weekIndex] = value;
      return next;
    });
  }

  const weekChunks = chunkIntoWeeks(days);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name,
        description,
        weeks: weekChunks.map((chunk, wi) => ({
          weekNumber: wi + 1,
          name: weekNames[wi] || `Week ${wi + 1}`,
          days: chunk.map((d, di) => ({
            ...(d.serverId != null ? { id: d.serverId } : {}),
            dayNumber: di + 1,
            title: d.title,
            isRestDay: d.isRestDay,
            exercises: d.exercises.map((ex, i) => ({
              skillExerciseId: ex.skillExerciseId,
              orderIndex: i,
              sets: Number(ex.sets) || 1,
              reps: ex.reps || "10",
              perSetReps: ex.perSetReps ?? null,
              restSeconds: ex.restSeconds ? Number(ex.restSeconds) : null,
              notes: ex.notes || null,
              trackingLevel: ex.trackingLevel,
            })),
          })),
        })),
      };
      const res = await apiRequest("PUT", `${apiBase}/skill-programs/${programId}`, payload);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/skill-programs`] });
      clearSkillProgramDraft(apiBase, programId);
      toast.success(t("Skill program saved"));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not save skill program")),
  });

  // `!hydrated` never clears on a failed read, so this used to be a spinner that spins
  // forever -- which reads as a slow page, not a broken one, and nobody retries it.
  if (isError) {
    return (
      <AppShell title={t("Skill Program")}>
        <ReadFailed what={t("this skill program")} onRetry={() => void refetch()} />
      </AppShell>
    );
  }

  if (isLoading || !hydrated) {
    return (
      <AppShell title={t("Loading Skill Program…")}>
        <div className="h-40 animate-pulse rounded-lg bg-surface" />
      </AppShell>
    );
  }

  return (
    <AppShell
      title={t("Skill Program Builder")}
      actions={
        <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => navigate(routeBase)}>
              <ArrowLeft className="h-4 w-4" />
              {t("Back")}
            </Button>
            {showAssign && (
              <Button
                variant="secondary"
                disabled={saveMutation.isPending}
                onClick={async () => {
                  // AssignSkillProgramDialog's submit only sends programId to
                  // the server, which assigns whatever the program currently
                  // looks like IN THE DATABASE -- not whatever's on screen.
                  // Without saving first, assigning right after editing
                  // (a totally natural order, since the two buttons sit side
                  // by side) would silently hand the athlete a stale or even
                  // empty program while the coach's screen shows the days
                  // they just built.
                  if (editable) {
                    try {
                      await saveMutation.mutateAsync();
                    } catch {
                      return;
                    }
                  }
                  setAssignOpen(true);
                }}
              >
                <Send className="h-4 w-4" />
                {t("Assign Program")}
              </Button>
            )}
          </div>
          {editable && (
            <Button
              className="w-full sm:w-auto"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              <Save className="h-4 w-4" />
              {saveMutation.isPending ? t("Saving…") : t("Save Program")}
            </Button>
          )}
        </div>
      }
    >
      {program?.ownerLabel && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <ExerciseOwnershipBadge
            isForgeOfficial={!!program.isForgeOfficial}
            ownerLabel={program.ownerLabel}
          />
          {!editable && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="h-3 w-3" />
              {t("Forge official — read-only")}
            </span>
          )}
        </div>
      )}

      <div className={cn(showAiChat && "grid items-start gap-6 lg:grid-cols-[1fr_380px]")}>
        <fieldset disabled={!editable} className="contents">
          <div className="min-w-0">
            <Card className="mb-6">
              <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("Skill program name")}</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("Description")}</Label>
                  <Textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={1}
                  />
                </div>
              </CardContent>
            </Card>

            {days.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-16 text-center text-muted-foreground">
                <p>{t("No days yet. Add skill sessions one at a time.")}</p>
                <Button onClick={addDay}>
                  <Plus className="h-4 w-4" />
                  {t("Add Day")}
                </Button>
              </div>
            ) : (
              <div className="space-y-8">
                {weekChunks.map((chunk, wi) => (
                  <div key={wi}>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Input
                        value={weekNames[wi] || `Week ${wi + 1}`}
                        onChange={(e) => renameWeek(wi, e.target.value)}
                        className="h-8 max-w-xs border-none bg-transparent px-0 text-xs font-bold uppercase tracking-wide text-muted-foreground focus-visible:ring-0"
                      />
                    </div>
                    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
                      {chunk.map((day, di) => (
                        <DayCard
                          key={day.key}
                          dayNumber={wi * 7 + di + 1}
                          day={day}
                          onChange={(updater) => updateDay(day.key, updater)}
                          onAddExercise={() => setPickerForDay(day.key)}
                          onRemove={() => removeDay(day.key)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {days.length > 0 && (
              <Button variant="outline" className="mt-4" onClick={addDay}>
                <Plus className="h-4 w-4" />
                {t("Add Day")}
              </Button>
            )}
          </div>
        </fieldset>

        {showAiChat && (
          <div className="lg:sticky lg:top-24">
            <ProgramAiChatPanel
              apiBase={apiBase}
              programId={programId}
              onApplied={handleChatApplied}
              resourcePath="skill-programs"
              title={t("AI Skill Builder")}
              ownedByReader={editable}
            />
          </div>
        )}
      </div>

      <SkillPickerDialog
        apiBase={apiBase}
        open={pickerForDay !== null}
        onOpenChange={(open) => !open && setPickerForDay(null)}
        onSelect={(skill: SkillExercise) => {
          if (!pickerForDay) return;
          updateDay(pickerForDay, (d) => ({
            ...d,
            exercises: [
              ...d.exercises,
              {
                key: uid(),
                skillExerciseId: skill.id,
                skillExerciseName: skill.name,
                sets: 3,
                reps: "10",
                perSetReps: null,
                restSeconds: "",
                notes: "",
                trackingLevel: "none",
                videoEligible: skill.videoEligible ?? null,
              },
            ],
          }));
        }}
      />

      {showAssign && (
        <AssignSkillProgramDialog
          open={assignOpen}
          onOpenChange={setAssignOpen}
          roster={roster}
          programs={[{ id: programId, name }]}
          programId={programId}
        />
      )}
    </AppShell>
  );
}

function DayCard({
  day,
  dayNumber,
  onChange,
  onAddExercise,
  onRemove,
}: {
  day: LocalDay;
  dayNumber: number;
  onChange: (updater: (day: LocalDay) => LocalDay) => void;
  onAddExercise: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  function moveExercise(index: number, direction: -1 | 1) {
    onChange((d) => {
      const next = [...d.exercises];
      const target = index + direction;
      if (target < 0 || target >= next.length) return d;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...d, exercises: next };
    });
  }

  return (
    <Card className={day.isRestDay ? "opacity-70" : ""}>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline">{t("Day {number}", { number: dayNumber })}</Badge>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={day.isRestDay}
                onCheckedChange={(checked) =>
                  onChange((d) => ({ ...d, isRestDay: checked === true }))
                }
              />
              {t("Rest day")}
            </label>
            <button
              type="button"
              aria-label={t("Remove Day {number}", { number: dayNumber })}
              onClick={onRemove}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
        <Input
          value={day.title}
          onChange={(e) => {
            const val = e.target.value;
            onChange((d) => ({ ...d, title: val }));
          }}
          className="font-semibold"
        />

        {day.isRestDay ? (
          <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border py-3 text-sm text-muted-foreground">
            <MoonStar className="h-4 w-4" />
            {t("Recovery day")}
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              {day.exercises.map((ex, i) => (
                <div
                  key={ex.key}
                  className="rounded-md border border-teal-900/40 bg-teal-950/10 p-2.5"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <div className="flex flex-col">
                      <button
                        type="button"
                        aria-label={t("Move {name} up", { name: t.exercise(ex.skillExerciseName) })}
                        disabled={i === 0}
                        onClick={() => moveExercise(i, -1)}
                        className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("Move {name} down", { name: t.exercise(ex.skillExerciseName) })}
                        disabled={i === day.exercises.length - 1}
                        onClick={() => moveExercise(i, 1)}
                        className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="flex-1 truncate text-sm font-semibold">
                      {ex.skillExerciseName}
                    </span>
                    <button
                      type="button"
                      aria-label={t("Remove {name}", { name: t.exercise(ex.skillExerciseName) })}
                      onClick={() =>
                        onChange((d) => ({
                          ...d,
                          exercises: d.exercises.filter((e) => e.key !== ex.key),
                        }))
                      }
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <FieldInput
                      label={t("Sets")}
                      value={String(ex.sets)}
                      type="number"
                      onChange={(v) =>
                        onChange((d) => ({
                          ...d,
                          exercises: d.exercises.map((e) => {
                            if (e.key !== ex.key) return e;
                            const nextSets = Number(v) || 0;
                            // Keep the per-set array in step with the set
                            // count so a coach who customizes per set and
                            // then adds a 4th set doesn't lose Sets 1-3's
                            // targets or end up short an input.
                            const nextPerSetReps = e.perSetReps
                              ? Array.from({ length: nextSets }, (_, j) => e.perSetReps?.[j] ?? null)
                              : null;
                            return { ...e, sets: nextSets, perSetReps: nextPerSetReps };
                          }),
                        }))
                      }
                    />
                    <FieldInput
                      label={t("Reps")}
                      inputMode="numeric"
                      value={ex.reps}
                      onChange={(v) =>
                        onChange((d) => ({
                          ...d,
                          exercises: d.exercises.map((e) =>
                            e.key === ex.key ? { ...e, reps: v } : e,
                          ),
                        }))
                      }
                    />
                    <FieldInput
                      label={t("Rest (sec)")}
                      value={ex.restSeconds}
                      type="number"
                      onChange={(v) =>
                        onChange((d) => ({
                          ...d,
                          exercises: d.exercises.map((e) =>
                            e.key === ex.key ? { ...e, restSeconds: v } : e,
                          ),
                        }))
                      }
                    />
                  </div>
                  {/* Sprint-timed sets have no Reps field to override -- each
                      attempt is just timed by the camera, so there's nothing
                      here for a customize toggle to apply to. */}
                  {ex.trackingLevel !== "sprint" && (
                    <div className="mt-1.5 space-y-1.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("What the athlete will see:")}{" "}
                        <span className="font-medium text-foreground">
                          {Array.from(
                            { length: ex.sets },
                            (_, i) => ex.perSetReps?.[i] ?? (ex.reps || "10"),
                          ).join(", ")}
                        </span>
                      </p>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Checkbox
                          checked={ex.perSetReps != null}
                          onCheckedChange={(c) =>
                            onChange((d) => ({
                              ...d,
                              exercises: d.exercises.map((e) =>
                                e.key === ex.key
                                  ? {
                                      ...e,
                                      perSetReps:
                                        c === true ? Array.from({ length: e.sets }, () => null) : null,
                                    }
                                  : e,
                              ),
                            }))
                          }
                        />
                        {t("Customize per set")}
                      </label>
                      {ex.perSetReps != null && (
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from({ length: ex.sets }, (_, i) => i).map((i) => (
                            <div key={i} className="flex flex-col items-center gap-0.5">
                              <span className="text-[9px] font-semibold uppercase text-muted-foreground">
                                {t("Set {number}", { number: i + 1 })}
                              </span>
                              <Input
                                type="number"
                                className="h-8 w-14 text-center text-sm"
                                placeholder={ex.reps}
                                value={ex.perSetReps?.[i] ?? ""}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const val = raw === "" ? null : Number(raw) || 0;
                                  onChange((d) => ({
                                    ...d,
                                    exercises: d.exercises.map((ex2) => {
                                      if (ex2.key !== ex.key) return ex2;
                                      const next = Array.from(
                                        { length: ex2.sets },
                                        (_, j) => ex2.perSetReps?.[j] ?? null,
                                      );
                                      next[i] = val;
                                      return { ...ex2, perSetReps: next };
                                    }),
                                  }));
                                }}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {/* Hidden entirely for an admin-restricted drill -- unless it's
                      already on, so a coach can still turn OFF a capture that
                      predates the restriction. See videoEligible's own comment. */}
                  {(ex.videoEligible !== false || ex.trackingLevel !== "none") && (
                    <SprintTrackingToggle
                      trackingLevel={ex.trackingLevel}
                      onChange={(trackingLevel) =>
                        onChange((d) => ({
                          ...d,
                          exercises: d.exercises.map((e) =>
                            e.key === ex.key
                              ? {
                                  ...e,
                                  trackingLevel,
                                  // Sprint sets have no Reps field, so a
                                  // per-set override left on from before
                                  // switching would just be dead state.
                                  perSetReps: trackingLevel === "sprint" ? null : e.perSetReps,
                                }
                              : e,
                          ),
                        }))
                      }
                    />
                  )}
                </div>
              ))}
            </div>
            {day.exercises.length === 0 && (
              <p className="py-2 text-center text-xs text-muted-foreground">{t("No drills yet")}</p>
            )}
            <Button variant="secondary" size="sm" className="w-full" onClick={onAddExercise}>
              <Plus className="h-3.5 w-3.5" />
              {t("Add Skill Drill")}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// Simplified sibling of VideoTrackingToggle -- skills only ever has two
// camera signals to turn on ("sprint" or "mechanics"), so there's no
// category-based branching to a different "on" level like the strength
// builder's jump/full split, just a 3-way choice.
const TRACKING_OPTIONS: { value: SkillTrackingLevel; label: string }[] = [
  { value: "none", label: "No Tracking" },
  { value: "sprint", label: "Sprint Timing" },
  { value: "mechanics", label: "Mechanics" },
];

function SprintTrackingToggle({
  trackingLevel,
  onChange,
}: {
  trackingLevel: SkillTrackingLevel;
  onChange: (trackingLevel: SkillTrackingLevel) => void;
}) {
  const t = useT();
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      <Timer className="h-3.5 w-3.5 text-muted-foreground" />
      {TRACKING_OPTIONS.map((opt) => {
        const isActive = trackingLevel === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
            className={cn(
              "rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide",
              isActive
                ? opt.value === "none"
                  ? "bg-muted text-foreground"
                  : "bg-teal-900/60 text-teal-100"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(opt.label)}
          </button>
        );
      })}
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  type = "text",
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  /** Reps are typed as text (a stored value can read "8-10"), so the PHONE decides the keyboard off
      this hint and not off the type: "numeric" summons the digit pad on iOS where a plain text field
      summons the full keyboard. Scott, 2026-11-06: "reps will never be letters always a number". */
  inputMode?: "numeric" | "decimal" | "text";
}) {
  return (
    <div>
      <label className="mb-0.5 block text-[10px] uppercase text-muted-foreground">{label}</label>
      <Input
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 px-2 text-xs"
      />
    </div>
  );
}
