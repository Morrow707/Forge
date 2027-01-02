import { useEffect, useMemo, useState } from "react";
import { EquipmentGapNotice } from "@/components/equipment-gap-notice";
import { SeasonSetupStep, useSeasonSetup } from "@/components/season-setup-step";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WholeTeamButtons } from "@/components/whole-team-buttons";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ExercisePickerDialog } from "@/components/exercise-picker-dialog";
import { RadioChipGroup } from "@/components/filter-chip-group";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Stethoscope, Plus, Trash2, Clock, Repeat } from "lucide-react";
import type { Exercise } from "@shared/schema";
import { todayIso } from "@/lib/local-date";
import { ReadFailed } from "@/components/read-failed";
import { useT } from "@/i18n";
import { RepeatSchedulePicker, type RepeatChoice } from "@/components/repeat-schedule-picker";

const DURATION_OPTIONS = Array.from({ length: 12 }, (_, i) => String(i + 1));

type RosterEntry = { id: number; name: string; email: string };
type ProgramSummary = { id: number; name: string };
type ScheduleDay = {
  programDayId: number;
  weekNumber: number;
  dayNumber: number;
  title: string;
  isRestDay: boolean;
  exercisePreview: string;
  defaultDate: string;
};
type CreatedAssignment = { id: number; athleteId: number; programId: number; correctivesEnabled: boolean };
type DayGroup = { title: string; programDayIds: number[] };
type CorrectivesQueueItem = {
  assignmentId: number;
  athleteId: number;
  athleteName: string;
  dayGroup: DayGroup;
  groupIndex: number;
  groupCount: number;
};

/** Assign a program to one or more athletes. Pass `programId` to lock the
 * program (used when assigning from a specific program's own page) or omit
 * it to show a program picker (used from the roster page). If any assigned
 * athlete has correctives enabled, a sequential per-athlete setup flow opens
 * right after -- one dialog at a time, alphabetical by athlete name. */
export function AssignProgramDialog({
  open,
  onOpenChange,
  roster,
  programs,
  programId,
  initialAthleteIds = [],
  initialStartDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roster: RosterEntry[];
  programs: ProgramSummary[];
  programId?: number;
  initialAthleteIds?: number[];
  /** The day a calendar "+" was tapped on; today otherwise. */
  initialStartDate?: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [assignAthletes, setAssignAthletes] = useState<Map<number, boolean>>(new Map());
  const [selectedProgramId, setSelectedProgramId] = useState<string>(
    programId ? String(programId) : "",
  );
  const [startDate, setStartDate] = useState(() => todayIso());
  const [durationWeeks, setDurationWeeks] = useState(1);
  const [correctivesQueue, setCorrectivesQueue] = useState<CorrectivesQueueItem[] | null>(null);
  const [repeat, setRepeat] = useState<RepeatChoice>({ weekdays: [], endDate: null });

  useEffect(() => {
    if (open) {
      setAssignAthletes(new Map(initialAthleteIds.map((id) => [id, true])));
      setSelectedProgramId(programId ? String(programId) : "");
      setStartDate(initialStartDate ?? todayIso());
      setDurationWeeks(1);
      setRepeat({ weekdays: [], endDate: null });
    }
    // Reset only when the dialog transitions open -- initialAthleteIds/programId
    // are read fresh at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const rosterIds = useMemo(() => roster.map((r) => r.id), [roster]);

  const { data: schedule = [], isError: scheduleFailed, refetch: refetchSchedule } = useQuery<
    ScheduleDay[]
  >({
    queryKey: ["/api/coach/programs", selectedProgramId, "schedule", startDate],
    queryFn: async () => {
      const params = new URLSearchParams({ startDate });
      const res = await apiRequest(
        "GET",
        `/api/coach/programs/${selectedProgramId}/schedule?${params.toString()}`,
      );
      return res.json();
    },
    enabled: open && !!selectedProgramId && !!startDate,
  });

  // Every day is chosen on screen, so every day is sent. There is no pattern left for the server
  // to re-derive the others from, and a partial map would silently fall back to a back-to-back
  // grid for whatever was not touched.
  const effectiveOverrides = useMemo(
    () => Object.fromEntries(schedule.map((d) => [String(d.programDayId), d.defaultDate])),
    [schedule],
  );

  // THE SEASON SETUP STEP (2026-11-22): position, team, the loading note, the season plan and the
  // return-to-training clearance. See components/season-setup-step.tsx.
  const setup = useSeasonSetup({
    open,
    mode: "coach",
    primaryProgramId: selectedProgramId ? Number(selectedProgramId) : null,
    programIds: programs.map((p) => p.id),
    athleteIds: Array.from(assignAthletes.keys()),
    startDate,
    durationWeeks,
    dateOverrides: Object.keys(effectiveOverrides).length > 0 ? effectiveOverrides : undefined,
    repeat: repeat.weekdays.length > 0 && repeat.endDate ? { weekdays: repeat.weekdays, endDate: repeat.endDate } : null,
  });
  const rosterNames = useMemo(() => new Map(roster.map((r) => [r.id, r.name])), [roster]);

  function toggleCorrectivesForAll(enabled: boolean) {
    setAssignAthletes((prev) => {
      const next = new Map(prev);
      for (const id of next.keys()) next.set(id, enabled);
      return next;
    });
  }

  const assignMutation = useMutation({
    mutationFn: async () => {
      // One route for a single program and for a season plan: each program is assigned through
      // the same storage call the plain assign route uses, with the setup recorded beside it.
      const r = setup.request;
      const res = await apiRequest("POST", "/api/coach/season-assignments", {
        programs: r.programs,
        teamGender: r.teamGender,
        firstGameDate: r.firstGameDate,
        lastGameDate: r.lastGameDate,
        athletes: Array.from(assignAthletes.entries()).map(([athleteId, correctivesEnabled]) => ({
          athleteId,
          correctivesEnabled,
          position: r.positions[athleteId] ?? null,
        })),
      });
      return res.json() as Promise<{ created: CreatedAssignment[] }>;
    },
    onSuccess: async (result) => {
      qc.invalidateQueries({ queryKey: ["/api/coach/calendar"] });
      qc.invalidateQueries({ queryKey: ["/api/athlete/calendar"] });
      qc.invalidateQueries({ queryKey: ["/api/coach/programs"] });
      const athleteCount = new Set(result.created.map((a) => a.athleteId)).size;
      const programCount = new Set(result.created.map((a) => a.programId)).size;
      if (result.created.length > 0) {
        toast.success(
          programCount > 1
            ? t("Assigned {programs} programs to {count} athletes — calendars updated", { programs: programCount, count: athleteCount })
            : t.plural(athleteCount, "Assigned to {count} athlete — calendars updated", "Assigned to {count} athletes — calendars updated"),
        );
      }

      // Correctives are set per day type of the program this dialog was opened on, so only its
      // assignments go through the setup flow; the other programs of a season plan keep the
      // corrective switch and are adjusted from the calendar.
      const needsCorrectives = result.created
        .filter((a) => a.correctivesEnabled && a.programId === Number(selectedProgramId))
        .map((a) => ({
          assignmentId: a.id,
          athleteId: a.athleteId,
          athleteName: roster.find((r) => r.id === a.athleteId)?.name ?? t("Athlete"),
        }))
        .sort((a, b) => a.athleteName.localeCompare(b.athleteName));

      onOpenChange(false);
      setAssignAthletes(new Map());

      if (needsCorrectives.length === 0) return;

      // A program can have several distinct day types (e.g. Lower Body vs.
      // Upper Body) that each need their own correctives, so the setup flow
      // is one step per athlete per day type, not one step per athlete.
      const groupsRes = await apiRequest(
        "GET",
        `/api/coach/programs/${Number(selectedProgramId)}/day-groups`,
      );
      const dayGroups: DayGroup[] = await groupsRes.json();
      if (dayGroups.length === 0) return;

      const queue: CorrectivesQueueItem[] = [];
      for (const athlete of needsCorrectives) {
        dayGroups.forEach((dayGroup, i) => {
          queue.push({ ...athlete, dayGroup, groupIndex: i, groupCount: dayGroups.length });
        });
      }
      setCorrectivesQueue(queue);
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not assign program")),
  });

  const lockedProgramName = programId
    ? (programs.find((p) => p.id === programId)?.name ?? t("This program"))
    : null;
  const programWeekCount = schedule.length
    ? Math.max(...schedule.map((d) => d.weekNumber))
    : 1;
  const totalWeeks = programWeekCount * durationWeeks;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Assign Program")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              assignMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>{t("Program")}</Label>
              {lockedProgramName ? (
                <div className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-sm font-semibold">
                  {lockedProgramName}
                </div>
              ) : (
                <Select value={selectedProgramId} onValueChange={setSelectedProgramId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select a program")} />
                  </SelectTrigger>
                  <SelectContent>
                    {programs.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {!setup.planOn && (<>
            {/* A CALENDAR AND WEEKDAY CHIPS (2026-12-29), in place of the per-day list: Scott, "let's
                make it a calendar view" with "Repeat every:" boxes and an end date. A single day is
                moved afterwards from the calendar's own menu. With no weekday ticked the program runs
                as written, its week pattern repeated the number of times chosen below. */}
            {scheduleFailed ? (
              <p className="text-sm text-destructive">
                {t("Couldn't load this program's days.")}{" "}
                <button type="button" className="font-semibold underline" onClick={() => void refetchSchedule()}>
                  {t("Try again")}
                </button>
              </p>
            ) : (
              <RepeatSchedulePicker
                days={schedule}
                startDate={startDate}
                onStartDate={setStartDate}
                choice={repeat}
                onChoice={setRepeat}
                cycles={durationWeeks}
              >
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Repeat className="h-3.5 w-3.5 text-muted-foreground" />
                {programWeekCount > 1 ? t("Repeat") : t("Duration")}
              </Label>
              <RadioChipGroup
                label=""
                className="[&>p]:hidden"
                options={DURATION_OPTIONS}
                value={String(durationWeeks)}
                onChange={(v) => setDurationWeeks(Number(v) || 1)}
              />
              <p className="text-xs text-muted-foreground">
                {programWeekCount > 1
                  ? durationWeeks === 1
                    ? t("Runs this program's own {weeks}-week pattern once — {total} weeks total.", { weeks: programWeekCount, total: totalWeeks })
                    : t("Runs this program's own {weeks}-week pattern {times} times — {total} weeks total.", {
                        weeks: programWeekCount,
                        times: durationWeeks,
                        total: totalWeeks,
                      })
                  : t.plural(totalWeeks, "{count} week total.", "{count} weeks total.")}
              </p>
            </div>

              </RepeatSchedulePicker>
            )}
            </>)}

            <WholeTeamButtons open={open} rosterIds={rosterIds} ticked={assignAthletes} onChange={setAssignAthletes} />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>{t("Athletes")}</Label>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Stethoscope className="h-3.5 w-3.5" />
                  {t("Correctives")}
                  <button
                    type="button"
                    className="font-semibold text-primary hover:underline"
                    onClick={() => toggleCorrectivesForAll(true)}
                  >
                    {t("all on")}
                  </button>
                  ·
                  <button
                    type="button"
                    className="font-semibold text-primary hover:underline"
                    onClick={() => toggleCorrectivesForAll(false)}
                  >
                    {t("all off")}
                  </button>
                </div>
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                {roster.map((a) => {
                  const selected = assignAthletes.has(a.id);
                  const correctivesEnabled = assignAthletes.get(a.id) ?? true;
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-elevated"
                    >
                      <label className="flex flex-1 items-center gap-2">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={(checked) => {
                            setAssignAthletes((prev) => {
                              const next = new Map(prev);
                              if (checked) next.set(a.id, true);
                              else next.delete(a.id);
                              return next;
                            });
                          }}
                        />
                        {a.name}
                      </label>
                      <label
                        className={cn(
                          "flex shrink-0 items-center gap-1.5 text-xs",
                          selected ? "text-muted-foreground" : "text-muted-foreground/40",
                        )}
                      >
                        <Checkbox
                          checked={correctivesEnabled}
                          disabled={!selected}
                          onCheckedChange={(checked) =>
                            setAssignAthletes((prev) => {
                              const next = new Map(prev);
                              next.set(a.id, checked === true);
                              return next;
                            })
                          }
                        />
                        {t("Correctives")}
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
            {selectedProgramId && <SeasonSetupStep setup={setup} athleteNames={rosterNames} />}
            {/* THE ROOM (2026-11-21): a warning and swaps, never a block. */}
            <EquipmentGapNotice
              programId={selectedProgramId ? Number(selectedProgramId) : null}
              athleteIds={Array.from(assignAthletes.keys())}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("Cancel")}
              </Button>
              {/* NOT COSMETIC. A failed schedule read leaves `schedule` empty, and the
                  submit above builds effectiveOverrides from it -- so with training
                  weekdays chosen, the assignment is created with NO weekday-walked
                  dates and every session lands on the plain day-in-a-row grid instead
                  of the days the coach picked. The same empty array also drops
                  programWeekCount to 1, so a twelve-week program is described as one
                  week on the way past. Assigning is blocked until the read lands. */}
              {scheduleFailed && (
                <ReadFailed
                  what={t("this program's schedule")}
                  onRetry={() => void refetchSchedule()}
                  className="flex flex-col items-start gap-2 text-left"
                />
              )}
              {setup.blockReason && (
                <p className="text-xs text-muted-foreground" data-testid="text-season-block-reason">
                  {setup.blockReason}
                </p>
              )}
              <Button
                type="submit"
                data-testid="button-assign-program"
                disabled={
                  assignMutation.isPending ||
                  !selectedProgramId ||
                  assignAthletes.size === 0 ||
                  (!setup.planOn && scheduleFailed) ||
                  !!setup.blockReason ||
                  setup.request.programs.length === 0
                }
              >
                {t.plural(assignAthletes.size, "Assign to {count} athlete", "Assign to {count} athletes")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {correctivesQueue && (
        <CorrectivesSetupFlow
          queue={correctivesQueue}
          onDone={() => setCorrectivesQueue(null)}
        />
      )}
    </>
  );
}

type LocalCorrective = {
  key: string;
  exerciseId: number;
  exerciseName: string;
  sets: string;
  reps: string;
  weight: string;
};

function CorrectivesSetupFlow({
  queue,
  onDone,
}: {
  queue: CorrectivesQueueItem[];
  onDone: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [index, setIndex] = useState(0);
  const [correctives, setCorrectives] = useState<LocalCorrective[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const current = queue[index];
  const isLast = index === queue.length - 1;
  const distinctAthleteIds = Array.from(new Set(queue.map((q) => q.athleteId)));
  const athleteOrdinal = distinctAthleteIds.indexOf(current.athleteId) + 1;
  const totalAthletes = distinctAthleteIds.length;

  const { data: recentCorrectives = [], isError: recentFailed } = useQuery<Exercise[]>({
    queryKey: ["/api/coach/athletes", current.athleteId, "recent-correctives"],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/coach/athletes/${current.athleteId}/recent-correctives`,
      );
      return res.json();
    },
  });

  const applyMutation = useMutation({
    mutationFn: async () => {
      if (correctives.length === 0) return;
      await apiRequest(
        "POST",
        `/api/coach/assignments/${current.assignmentId}/correctives/apply`,
        {
          programDayIds: current.dayGroup.programDayIds,
          correctives: correctives.map((c, i) => ({
            exerciseId: c.exerciseId,
            orderIndex: i,
            sets: Number(c.sets) || 1,
            reps: c.reps || "10",
            weight: c.weight || null,
          })),
        },
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/athlete/day"] });
      qc.invalidateQueries({ queryKey: ["/api/coach/athletes", current.athleteId, "recent-correctives"] });
      const label = current.groupCount > 1
        ? `${current.athleteName} — ${current.dayGroup.title}`
        : current.athleteName;
      toast.success(
        correctives.length > 0
          ? t("Correctives set for {name}", { name: label })
          : t("No correctives added for {name}", { name: label }),
      );
      setCorrectives([]);
      if (isLast) onDone();
      else setIndex((i) => i + 1);
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not save correctives")),
  });

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onDone()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("Correctives for {name}", { name: current.athleteName })}
              {current.groupCount > 1 && (
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  · {current.dayGroup.title}
                </span>
              )}
            </DialogTitle>
            <DialogDescription>
              {t("Athlete {n} of {total}", { n: athleteOrdinal, total: totalAthletes })}
              {current.groupCount > 1 &&
                ` · ${t("Day type {n} of {total}", { n: current.groupIndex + 1, total: current.groupCount })}`}{" "}
              ·{" "}
              {current.dayGroup.title
                ? t("Applied to every {title} day in this program — fine-tune specific days later from the calendar.", {
                    title: current.dayGroup.title,
                  })
                : t("Applied to every day in this program — fine-tune specific days later from the calendar.")}
            </DialogDescription>
          </DialogHeader>

          {/* Absent on failure rather than wrong -- this is a shortcut list, and the
              coach can still search. Said out loud so it does not look like they have
              never used a corrective before. */}
          {recentFailed && (
            <p className="py-1 text-xs text-muted-foreground">
              {t("Couldn't load recent correctives.")}
            </p>
          )}
          {recentCorrectives.length > 0 && (
            <div className="space-y-1">
              <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                <Clock className="h-3 w-3" />
                {t("Recently used")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recentCorrectives.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() =>
                      setCorrectives((prev) => [
                        ...prev,
                        {
                          key: crypto.randomUUID(),
                          exerciseId: ex.id,
                          exerciseName: ex.name,
                          sets: "3",
                          reps: "10",
                          weight: "",
                        },
                      ])
                    }
                    className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    + {ex.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            {correctives.map((c) => (
              <div
                key={c.key}
                className="rounded-md border border-cyan-900/40 bg-cyan-950/10 p-2.5"
              >
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex-1 truncate text-sm font-semibold">{t.exercise(c.exerciseName)}</span>
                  <button
                    type="button"
                    aria-label={t("Remove {name}", { name: t.exercise(c.exerciseName) })}
                    onClick={() =>
                      setCorrectives((prev) => prev.filter((e) => e.key !== c.key))
                    }
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <MiniField
                    label={t("Sets")}
                    value={c.sets}
                    type="number"
                    onChange={(v) =>
                      setCorrectives((prev) =>
                        prev.map((e) => (e.key === c.key ? { ...e, sets: v } : e)),
                      )
                    }
                  />
                  <MiniField
                    label={t("Reps")}
                    inputMode="numeric"
                    value={c.reps}
                    onChange={(v) =>
                      setCorrectives((prev) =>
                        prev.map((e) => (e.key === c.key ? { ...e, reps: v } : e)),
                      )
                    }
                  />
                  <MiniField
                    label={t("Weight")}
                    value={c.weight}
                    onChange={(v) =>
                      setCorrectives((prev) =>
                        prev.map((e) => (e.key === c.key ? { ...e, weight: v } : e)),
                      )
                    }
                  />
                </div>
              </div>
            ))}
            {correctives.length === 0 && (
              <p className="py-2 text-center text-xs text-muted-foreground">
                {t("No correctives added yet for {name}", { name: current.athleteName })}
              </p>
            )}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => setPickerOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("Add Corrective")}
          </Button>

          <DialogFooter className="sm:justify-between">
            <Button type="button" variant="ghost" onClick={onDone}>
              {t("Cancel remaining setup")}
            </Button>
            <Button
              type="button"
              onClick={() => applyMutation.mutate()}
              disabled={applyMutation.isPending}
            >
              {applyMutation.isPending ? t("Saving…") : isLast ? t("Finish") : t("Save & Continue")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExercisePickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        correctivesOnly
        title={t("Add Corrective")}
        onSelect={(exercise) =>
          setCorrectives((prev) => [
            ...prev,
            {
              key: crypto.randomUUID(),
              exerciseId: exercise.id,
              exerciseName: exercise.name,
              sets: "3",
              reps: "10",
              weight: "",
            },
          ])
        }
      />
    </>
  );
}

function MiniField({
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
