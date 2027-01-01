import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarPlus, Play, Plus, Save, Shuffle, Printer, Repeat, SlidersHorizontal, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ReadFailed } from "@/components/read-failed";
import { ItemRow, OptionsDialog, SessionChoices, SetupChoices, WatchDialog, setupSummary, type ItemActions, type PickOption } from "@/components/workout-picker-parts";
import { useAuth } from "@/hooks/use-auth";
import { ApiError, apiRequest } from "@/lib/queryClient";
import { programPageFor, usePickerLibrary } from "@/lib/workout-picker-api";
import { WorkoutPickerWeek } from "@/components/workout-picker-week";
import { Capacitor } from "@capacitor/core";
import { stalestArea } from "@shared/workout-picker-balance";
import { useT } from "@/i18n";
import {
  PICKER_AREAS,
  PICKER_SECTIONS,
  addOptions,
  buildWorkout,
  choicesFrom,
  estimateMinutes,
  insertBySection,
  makePickerItem,
  moveToSection,
  sectionOf,
  swapInto,
  swapOptions,
  workoutName,
  type PickerChoices,
  type PickerItem,
  type PickerSection,
  type PickerWorkout,
  type PreparedExercise,
} from "@shared/workout-picker";

/**
 * THE WORKOUT PICKER (2026-12-31). Scott: "you click a few tabs like how long, what equipment do
 * you have, experience level ... have it generate a basic outline workout that they can drag and
 * drop or pick others".
 *
 * One page for a Free Agent, a coach and an admin, routed per role in App.tsx. The rules that
 * pick the exercises are shared/workout-picker.ts (no AI); this page holds the choices, lets the
 * person change the outline, and sends the finished one to be started, put on the calendar or
 * saved as a program.
 */

const SAVE_CHOICES_AFTER_MS = 800;
const DRAG_DISTANCE_PX = 4;
const TOUCH_DELAY_MS = 150;
const TOUCH_TOLERANCE_PX = 6;
const ISO_DAY = "yyyy-MM-dd";
const FORBIDDEN = 403;
const SECTION_IDS = PICKER_SECTIONS.map((s) => s.id);

type Sheet = { kind: "swap"; item: PickerItem } | { kind: "add"; section: PickerSection } | null;
type SavedWorkout = { programId: number; dayPath: string | null };

/** The choices the page opens on: what the address names (a link from Hardy or the AI coach), over what the person saved. */
function openingChoices(saved: PickerChoices, lowCheckIn: boolean): PickerChoices {
  const fromLink = new URLSearchParams(window.location.search);
  const c = choicesFrom(fromLink, saved);
  return { ...c, lighter: c.lighter || lowCheckIn };
}

/** Keeps each section's exercises together after a drag, in the order the person left them. */
/** Where a coach assigns a program to athletes. */
const COACH_PROGRAMS = "/coach/programs";

const NO_LIFT_AREAS = new Set<string>(["conditioning", "mobility"]);

const bySection = (items: PickerItem[]): PickerItem[] => SECTION_IDS.flatMap((s) => items.filter((it) => sectionOf(it.role) === s));

export default function WorkoutPickerPage() {
  const t = useT();
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const { data, error, isLoading, refetch, api, lib, recent } = usePickerLibrary(user?.role);
  const [choices, setChoices] = useState<PickerChoices | null>(null);
  const [workout, setWorkout] = useState<PickerWorkout | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  // One session, or a week of them laid out as a split (shared/workout-picker-week.ts).
  const [weekMode, setWeekMode] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [watching, setWatching] = useState<PreparedExercise | null>(null);
  const [date, setDate] = useState(() => format(new Date(), ISO_DAY));
  const lockedRef = useRef<PickerItem[]>([]);
  const today = format(new Date(), ISO_DAY);

  // The choices start once, when the library and the saved choices arrive.
  useEffect(() => {
    if (!data || choices !== null) return;
    setChoices(openingChoices(data.choices, data.readiness === "red"));
    setSetupOpen(data.firstVisit === true);
  }, [data, choices]);

  // A changed choice rebuilds the outline around whatever the person locked.
  useEffect(() => {
    if (!choices || lib.length === 0) return;
    setWorkout(buildWorkout(lib, choices, { recentBases: recent }, lockedRef.current));
  }, [choices, lib, recent]);

  useEffect(() => {
    lockedRef.current = workout?.items.filter((it) => it.locked) ?? [];
  }, [workout]);

  // What carries over to the next visit is saved a moment after it stops changing.
  useEffect(() => {
    if (!choices) return undefined;
    // A failed save of the choices costs only the next visit's starting point, so it is not raised.
    const remember = async () => {
      try {
        await apiRequest("PUT", `${api}/choices`, { choices });
      } catch {
        return;
      }
    };
    const timer = setTimeout(() => void remember(), SAVE_CHOICES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [choices, api]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    useSensor(TouchSensor, { activationConstraint: { delay: TOUCH_DELAY_MS, tolerance: TOUCH_TOLERANCE_PX } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const save = useMutation({
    mutationFn: async (when: { date: string | null; go: boolean; assign?: boolean }) => {
      const items = (workout?.items ?? []).map((it) => ({ exerciseId: it.e.id, role: it.role, sets: it.sets, reps: it.reps.trim() || "10", rest: it.rest, note: it.notes.join(". ") }));
      const res = await apiRequest("POST", `${api}/workouts`, { name: workoutName(choices!), choices, items, ...(when.date ? { date: when.date } : {}) });
      return { saved: (await res.json()) as SavedWorkout, when };
    },
    onSuccess: ({ saved, when }) => {
      void qc.invalidateQueries();
      // A coach assigning it: the Programs page opens its Assign dialog on the saved program.
      if (when.assign) return navigate(`${COACH_PROGRAMS}?assign=${saved.programId}`);
      if (when.go && saved.dayPath) return navigate(saved.dayPath);
      if (when.date) return toast.success(t("Added to your calendar"), saved.dayPath ? { action: { label: t("Open"), onClick: () => navigate(saved.dayPath!) } } : undefined);
      return toast.success(t("Saved to your programs"), { action: { label: t("Open"), onClick: () => navigate(programPageFor(user?.role, saved.programId)) } });
    },
    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : t("Couldn't save that workout, try again")),
  });

  // The last workout saved from here, put on today again and opened.
  const repeat = useMutation({
    mutationFn: async (programId: number) => {
      const res = await apiRequest("POST", `${api}/repeat`, { programId, date: today });
      return (await res.json()) as { dayPath: string | null };
    },
    onSuccess: (again) => {
      void qc.invalidateQueries();
      if (again.dayPath) navigate(again.dayPath);
    },
    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : t("Couldn't start that workout, try again")),
  });
  // The body area trained longest ago, from the person's own log.
  const stale = useMemo(() => (data && choices && !NO_LIFT_AREAS.has(choices.area) ? stalestArea(lib, data.last, today) : null), [data, choices, lib, today]);
  const staleLabel = PICKER_AREAS.find((a) => a.id === stale?.area)?.label ?? "";

  const sheetOptions: PickOption[] = useMemo(() => {
    if (!sheet || !choices || !workout) return [];
    return sheet.kind === "swap" ? swapOptions(lib, choices, workout, sheet.item) : addOptions(lib, choices, workout, sheet.section);
  }, [sheet, choices, workout, lib]);

  if (error instanceof ApiError && error.status === FORBIDDEN) {
    return (
      <AppShell title={t("Workout Picker")}>
        <Card className="mt-6">
          <CardContent className="py-10 text-center text-muted-foreground">{t(error.message)}</CardContent>
        </Card>
      </AppShell>
    );
  }
  if (error) {
    return (
      <AppShell title={t("Workout Picker")}>
        <ReadFailed what={t("the exercise library")} onRetry={() => void refetch()} error={error} />
      </AppShell>
    );
  }
  if (isLoading || !choices || !workout || !data) {
    return (
      <AppShell title={t("Workout Picker")}>
        <div className="flex items-center justify-center py-24">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-muted border-t-primary" />
        </div>
      </AppShell>
    );
  }

  const change = (patch: Partial<PickerChoices>) => setChoices({ ...choices, ...patch });
  const setItems = (items: PickerItem[]) => setWorkout({ ...workout, items });
  const actions: ItemActions = {
    change: (key, patch) => setItems(workout.items.map((it) => (it.key === key ? { ...it, ...patch } : it))),
    remove: (key) => setItems(workout.items.filter((it) => it.key !== key)),
    swap: (item) => setSheet({ kind: "swap", item }),
    watch: setWatching,
    never: (item) => {
      lockedRef.current = lockedRef.current.filter((it) => it.key !== item.key);
      change({ never: Array.from(new Set([...(choices.never ?? []), item.e.base])) });
    },
  };
  const pickOption = (x: PickOption) => {
    if (sheet?.kind === "swap") setItems(workout.items.map((it) => (it.key === sheet.item.key ? swapInto(it, x, choices) : it)));
    if (sheet?.kind === "add") setItems(insertBySection(workout.items, makePickerItem(x, sheet.section === "main" && x.e.cat === "olympic" ? "oly" : sheet.section, "Added", choices)));
    setSheet(null);
  };
  const onDragEnd = (ev: DragEndEvent) => {
    const from = workout.items.findIndex((it) => it.key === ev.active.id);
    const to = workout.items.findIndex((it) => it.key === ev.over?.id);
    if (from < 0 || to < 0 || from === to) return;
    const target = sectionOf(workout.items[to].role);
    const moved = arrayMove(workout.items, from, to).map((it) => (it.key === ev.active.id && sectionOf(it.role) !== target ? moveToSection(it, target, choices) : it));
    setItems(bySection(moved));
  };

  const about = estimateMinutes(workout.items);
  const areaLabel = PICKER_AREAS.find((a) => a.id === choices.area)?.label ?? "";
  const nothing = workout.items.length === 0;
  const sheetTitle = sheet?.kind === "swap" ? t("Swap {name}", { name: t.exercise(sheet.item.e.name) }) : t("Add an exercise");
  const sheetText = sheet?.kind === "swap" ? t("The same muscle group and movement, on the equipment you have, at your level.") : t("{count} exercises fit your equipment and level, best match first in each group.", { count: sheetOptions.length });

  return (
    <AppShell title={t("Workout Picker")}>
      <Card>
        <CardContent className="space-y-4 pt-5">
          <SessionChoices c={choices} onChange={change} />
          {setupOpen ? (
            <SetupChoices c={choices} onChange={change} />
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="picker-setup-summary">
              {setupSummary(choices, t)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setSetupOpen(!setupOpen)} data-testid="picker-setup-toggle">
              <SlidersHorizontal className="h-4 w-4" />
              {setupOpen ? t("Done") : t("Level, goal and equipment")}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={choices.lighter} onChange={(ev) => change({ lighter: ev.target.checked })} data-testid="picker-lighter" />
              {t("Lighter today")}
            </label>
          </div>
          {stale ? (
            <p className="text-sm text-muted-foreground" data-testid="picker-balance">
              {stale.days === null
                ? t("You have not logged {area} lately.", { area: t(staleLabel).toLowerCase() })
                : t("You last trained {area} {days} days ago.", { area: t(staleLabel).toLowerCase(), days: stale.days })}{" "}
              <button type="button" className="font-medium text-primary underline" onClick={() => change({ area: stale.area })}>
                {t("Build that")}
              </button>
            </p>
          ) : null}
          {data.lastPicked ? (
            <Button type="button" variant="outline" size="sm" disabled={repeat.isPending} onClick={() => repeat.mutate(data.lastPicked!.id)} data-testid="picker-repeat">
              <Repeat className="h-4 w-4" />
              {t("Do {name} again today", { name: data.lastPicked.name })}
            </Button>
          ) : null}
          {data.readiness === "red" ? <p className="text-sm text-muted-foreground">{t("Your check-in today was low, so this starts as a lighter session. Untick it to change that.")}</p> : null}
          {choices.level === 1 && data.starter ? (
            <p className="text-sm text-muted-foreground">
              {t("New to lifting? Forge has a program that takes you through your first weeks:")}{" "}
              <Link className="font-medium text-primary underline" href={programPageFor(user?.role, data.starter.id)}>
                {data.starter.name}
              </Link>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="mt-4 flex gap-2" role="group" aria-label={t("What to build")}>
        <Button type="button" size="sm" variant={weekMode ? "outline" : "secondary"} aria-pressed={!weekMode} onClick={() => setWeekMode(false)} data-testid="picker-mode-one">
          {t("One workout")}
        </Button>
        <Button type="button" size="sm" variant={weekMode ? "secondary" : "outline"} aria-pressed={weekMode} onClick={() => setWeekMode(true)} data-testid="picker-mode-week">
          {t("A whole week")}
        </Button>
      </div>
      {weekMode ? <WorkoutPickerWeek lib={lib} recent={recent} choices={choices} api={api} role={user?.role} /> : null}

      <Card className={weekMode ? "hidden" : "mt-4"}>
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle data-testid="picker-title">{`${t(areaLabel)}, ${t("{minutes} min", { minutes: choices.minutes })}`}</CardTitle>
            <p className="text-sm text-muted-foreground" data-testid="picker-estimate">
              {t("About {minutes} minutes", { minutes: about })}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => change({ seed: choices.seed + 1 })} data-testid="picker-shuffle">
            <Shuffle className="h-4 w-4" />
            {t("Shuffle")}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {workout.notices.map((n) => (
            <p key={n.text} className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted-foreground">
              {t(n.text, n.vars)}
            </p>
          ))}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={workout.items.map((it) => it.key)} strategy={verticalListSortingStrategy}>
              {PICKER_SECTIONS.map((section) => (
                <section key={section.id} className="space-y-2" data-testid={`picker-section-${section.id}`}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t(section.label)}</h3>
                  <ul className="space-y-2">
                    {workout.items
                      .filter((it) => sectionOf(it.role) === section.id)
                      .map((it) => (
                        <ItemRow key={it.key} item={it} last={data.last[String(it.e.id)]} lighter={choices.lighter} actions={actions} />
                      ))}
                  </ul>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSheet({ kind: "add", section: section.id })} data-testid={`picker-add-${section.id}`}>
                    <Plus className="h-4 w-4" />
                    {t("Add exercise")}
                  </Button>
                </section>
              ))}
            </SortableContext>
          </DndContext>
        </CardContent>
      </Card>

      <Card className={weekMode ? "hidden" : "mt-4"}>
        <CardContent className="space-y-3 pt-5">
          <Button type="button" className="w-full" disabled={nothing || save.isPending} onClick={() => save.mutate({ date: today, go: true })} data-testid="picker-start">
            <Play className="h-4 w-4" />
            {t("Start now")}
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" className="w-auto" value={date} min={today} onChange={(ev) => setDate(ev.target.value)} aria-label={t("Day on your calendar")} />
            <Button type="button" variant="outline" disabled={nothing || save.isPending || date.length === 0} onClick={() => save.mutate({ date, go: false })} data-testid="picker-calendar">
              <CalendarPlus className="h-4 w-4" />
              {t("Add to my calendar")}
            </Button>
            <Button type="button" variant="outline" disabled={nothing || save.isPending} onClick={() => save.mutate({ date: null, go: false })} data-testid="picker-save">
              <Save className="h-4 w-4" />
              {t("Save as a program")}
            </Button>
          </div>
          {user?.role === "coach" ? (
            <Button type="button" variant="outline" className="w-full" disabled={nothing || save.isPending} onClick={() => save.mutate({ date: null, go: false, assign: true })} data-testid="picker-assign">
              <Users className="h-4 w-4" />
              {t("Save and assign to athletes")}
            </Button>
          ) : null}
          {Capacitor.isNativePlatform() ? null : (
            <Button type="button" variant="ghost" size="sm" className="print:hidden" onClick={() => window.print()} data-testid="picker-print">
              <Printer className="h-4 w-4" />
              {t("Print this workout")}
            </Button>
          )}
          <p className="text-xs text-muted-foreground">{t("Starting or adding it saves it to your programs, where you can change it later.")}</p>
        </CardContent>
      </Card>

      <OptionsDialog open={sheet !== null} title={sheetTitle} description={sheetText} options={sheetOptions} onPick={pickOption} onClose={() => setSheet(null)} />
      <WatchDialog exercise={watching} onClose={() => setWatching(null)} />
    </AppShell>
  );
}
