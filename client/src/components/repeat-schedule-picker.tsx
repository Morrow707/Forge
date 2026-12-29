/* THE REPEAT PICKER (2026-12-29). Scott, on "Add to my calendar": "I don't like that it's a running
 * log ... let's make it a calendar view", then "Repeat every: then gives me boxes for each day so if
 * I select Monday it repeats every Monday ... and then ask me when it wants to end and have that
 * button pull up a calendar as well".
 *
 * The start date and the end date are picked on a small month calendar, the weekdays are chips,
 * and the same calendar shows where every workout lands before anything is saved. No chips ticked
 * means the program runs as written (each day the day after the one before). The layout itself is
 * shared/weekday-schedule.ts, the same function the server writes with, so the preview and the
 * saved calendar cannot disagree. */
import { useMemo, useState, type ReactNode } from "react";
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ChevronLeft, ChevronRight, CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n";
import {
  ScheduleError,
  addDaysIso,
  layOutOnWeekdays,
  occurrenceKey,
  occurrencesInOrder,
  weekdayNamedIn,
  weekdaysNamedIn,
  type ScheduleWeek,
} from "@shared/weekday-schedule";

/** One program day as the schedule endpoint returns it (`/api/.../programs/:id/schedule`). */
export type PickerDay = {
  programDayId: number;
  weekNumber: number;
  dayNumber: number;
  title: string;
  isRestDay: boolean;
  defaultDate: string;
};

export type RepeatChoice = { weekdays: number[]; endDate: string | null };

/** Monday first, the way people say a training week. Values are Date.getDay(). */
const CHIP_ORDER = [1, 2, 3, 4, 5, 6, 0];
/** A Sunday, so `REFERENCE_SUNDAY + n` is weekday n, for naming days in the reader's language. */
const REFERENCE_SUNDAY = new Date(2024, 0, 7);
/** The end date a first ticked chip proposes: four weeks of training. */
const DEFAULT_REPEAT_DAYS = 27;
const DAYS_PER_WEEK = 7;

export function weeksOf(days: PickerDay[]): ScheduleWeek[] {
  const byWeek = new Map<number, ScheduleWeek>();
  days.forEach((d) => {
    const week = byWeek.get(d.weekNumber) ?? { weekNumber: d.weekNumber, days: [] };
    week.days.push({ id: d.programDayId, dayNumber: d.dayNumber, isRestDay: d.isRestDay, namedWeekday: weekdayNamedIn(d.title) });
    byWeek.set(d.weekNumber, week);
  });
  return Array.from(byWeek.values());
}

/** The weekdays the program's own day titles name ("Day 6, WK 1, Monday: Upper Body A"). */
export function namedWeekdays(days: PickerDay[]): number[] {
  return weekdaysNamedIn(days.map((d) => d.title));
}

export type PlannedWorkout = { date: string; title: string };

/** Where every workout lands: on the chosen weekdays up to the end date, or as written. */
export function plannedWorkouts(
  days: PickerDay[],
  startDate: string,
  choice: RepeatChoice,
  /** As written, how many times the program's week pattern runs. */
  cycles = 1,
): { workouts: PlannedWorkout[]; problem: string | null } {
  if (choice.weekdays.length === 0 || !choice.endDate) {
    const weeksPerCycle = Math.max(1, ...days.map((d) => d.weekNumber));
    const once = days.filter((d) => !d.isRestDay);
    return {
      workouts: Array.from({ length: Math.max(1, cycles) }, (_, c) =>
        once.map((d) => ({ date: addDaysIso(d.defaultDate, c * weeksPerCycle * DAYS_PER_WEEK), title: d.title })),
      )
        .flat()
        .sort((a, b) => a.date.localeCompare(b.date)),
      problem: choice.weekdays.length > 0 ? "Pick an end date." : null,
    };
  }
  try {
    const weeks = weeksOf(days);
    const layout = layOutOnWeekdays({ weeks, weekdays: choice.weekdays, from: startDate, endDate: choice.endDate });
    const titles = new Map(days.map((d) => [d.programDayId, d.title]));
    const workouts = occurrencesInOrder(weeks, layout.durationWeeks).flatMap(({ day, calendarWeekNumber }) => {
      const date = layout.dateOverrides[occurrenceKey(day.id, calendarWeekNumber)];
      return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? [{ date, title: titles.get(day.id) ?? "" }] : [];
    });
    return { workouts, problem: null };
  } catch (err) {
    if (err instanceof ScheduleError) return { workouts: [], problem: err.message };
    throw err;
  }
}

/** A small month calendar: dates with workouts carry a dot, one date can be picked. */
export function MiniMonth({
  initialMonth,
  marks,
  selected,
  onPick,
  min,
  testId,
}: {
  initialMonth: string;
  marks: Map<string, string[]>;
  selected?: string | null;
  onPick?: (iso: string) => void;
  /** Dates before this cannot be picked. */
  min?: string;
  testId?: string;
}) {
  const t = useT();
  const [month, setMonth] = useState(() => startOfMonth(parseISO(initialMonth)));
  const grid = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
  });
  const [shown, setShown] = useState<string | null>(null);
  const shownTitles = shown ? marks.get(shown) ?? [] : [];
  return (
    <div className="rounded-md border border-border p-2" data-testid={testId}>
      <div className="mb-1 flex items-center justify-between">
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Previous")} onClick={() => setMonth((m) => subMonths(m, 1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-semibold">{t.date(month, { month: "long", year: "numeric" })}</span>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Next")} onClick={() => setMonth((m) => addMonths(m, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="text-[10px] font-semibold uppercase text-muted-foreground">
            {t.date(addDays(REFERENCE_SUNDAY, i), { weekday: "narrow" })}
          </span>
        ))}
        {grid.map((day) => {
          const iso = format(day, "yyyy-MM-dd");
          const titles = marks.get(iso);
          const disabled = !!min && iso < min;
          const isSelected = selected === iso;
          return (
            <button
              key={iso}
              type="button"
              disabled={disabled || (!onPick && !titles)}
              aria-pressed={isSelected}
              aria-label={titles ? `${t.date(day, { month: "short", day: "numeric" })}: ${titles.join(", ")}` : t.date(day, { month: "short", day: "numeric" })}
              onClick={() => (onPick ? onPick(iso) : setShown(iso))}
              onMouseEnter={() => titles && setShown(iso)}
              className={cn(
                "relative flex h-8 flex-col items-center justify-center rounded text-xs",
                !isSameMonth(day, month) && "text-muted-foreground/50",
                disabled && "opacity-40",
                isSelected ? "bg-primary text-primary-foreground" : titles ? "bg-primary/15 font-semibold text-primary" : "hover:bg-secondary",
              )}
            >
              {format(day, "d")}
              {titles && <span className={cn("absolute bottom-0.5 h-1 w-1 rounded-full", isSelected ? "bg-primary-foreground" : "bg-primary")} />}
            </button>
          );
        })}
      </div>
      {shownTitles.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground" data-testid={testId ? `${testId}-shown` : undefined}>
          {t.date(parseISO(shown!), { weekday: "short", month: "short", day: "numeric" })}: {shownTitles.join(", ")}
        </p>
      )}
    </div>
  );
}

/** The repeat chips and the end date, with no start date (the calendar menu's Repeat). */
export function RepeatChips({
  choice,
  onChoice,
  firstDay,
}: {
  choice: RepeatChoice;
  onChoice: (next: RepeatChoice) => void;
  /** The first day the repeat may start, for the end date's calendar. */
  firstDay: string;
}) {
  const t = useT();
  const [pickingEnd, setPickingEnd] = useState(false);
  const toggle = (day: number) => {
    const has = choice.weekdays.includes(day);
    const weekdays = has ? choice.weekdays.filter((d) => d !== day) : [...choice.weekdays, day];
    onChoice({ weekdays, endDate: choice.endDate ?? (weekdays.length > 0 ? addDaysIso(firstDay, DEFAULT_REPEAT_DAYS) : null) });
  };
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>{t("Repeat every:")}</Label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Repeat every:")}>
          {CHIP_ORDER.map((day) => {
            const on = choice.weekdays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                data-testid={`chip-weekday-${day}`}
                onClick={() => toggle(day)}
                className={cn(
                  "min-w-11 rounded-full border px-2.5 py-1 text-xs font-semibold",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground",
                )}
              >
                {t.date(addDays(REFERENCE_SUNDAY, day), { weekday: "short" })}
              </button>
            );
          })}
        </div>
        {choice.weekdays.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("No days ticked: the program runs as written, one day after another.")}</p>
        )}
      </div>
      {choice.weekdays.length > 0 && (
        <div className="space-y-1.5">
          <Label>{t("Ends on:")}</Label>
          <Button type="button" variant="outline" className="w-full justify-start" data-testid="button-end-date" onClick={() => setPickingEnd((o) => !o)}>
            <CalendarCheck className="h-4 w-4" />
            {choice.endDate ? t.date(parseISO(choice.endDate), { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : t("Pick an end date")}
          </Button>
          {pickingEnd && (
            <MiniMonth
              initialMonth={choice.endDate ?? firstDay}
              marks={new Map()}
              selected={choice.endDate}
              min={firstDay}
              testId="calendar-end-date"
              onPick={(iso) => {
                onChoice({ ...choice, endDate: iso });
                setPickingEnd(false);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** The plain summary line: "Every Tuesday, Jan 5 to Feb 23, 8 workouts". */
export function useScheduleSummary() {
  const t = useT();
  return (choice: RepeatChoice, workouts: PlannedWorkout[]): string | null => {
    if (workouts.length === 0) return null;
    const first = parseISO(workouts[0]!.date);
    const last = parseISO(workouts[workouts.length - 1]!.date);
    const range = t("{from} to {to}", {
      from: t.date(first, { month: "short", day: "numeric" }),
      to: t.date(last, { month: "short", day: "numeric" }),
    });
    const count = t.plural(workouts.length, "{count} workout", "{count} workouts");
    if (choice.weekdays.length === 0 || !choice.endDate) return `${t("As written")}, ${range}, ${count}`;
    const sorted = CHIP_ORDER.filter((d) => choice.weekdays.includes(d));
    const names = sorted.map((d) => t.date(addDays(REFERENCE_SUNDAY, d), { weekday: "long" }));
    const days = sorted.length === 7 ? t("Every day") : t("Every {days}", { days: names.join(", ") });
    return `${days}, ${range}, ${count}`;
  };
}

/** Start date, repeat chips, end date, the summary and the calendar of where it all lands. */
export function RepeatSchedulePicker({
  days,
  startDate,
  onStartDate,
  choice,
  onChoice,
  cycles = 1,
  children,
}: {
  days: PickerDay[];
  startDate: string;
  onStartDate: (iso: string) => void;
  choice: RepeatChoice;
  onChoice: (next: RepeatChoice) => void;
  /** As written (no weekday ticked), how many times the program runs. */
  cycles?: number;
  /** Shown under the chips while no weekday is ticked (the coach's "Repeat 1-12" choice). */
  children?: ReactNode;
}) {
  const t = useT();
  const summarize = useScheduleSummary();
  const [pickingStart, setPickingStart] = useState(false);
  const { workouts, problem } = useMemo(() => plannedWorkouts(days, startDate, choice, cycles), [days, startDate, choice, cycles]);
  const marks = useMemo(
    () => workouts.reduce((m, w) => m.set(w.date, [...(m.get(w.date) ?? []), w.title]), new Map<string, string[]>()),
    [workouts],
  );
  const summary = summarize(choice, workouts);
  return (
    <div className="min-w-0 space-y-3">
      <div className="space-y-1.5">
        <Label>{t("Start date")}</Label>
        <Button type="button" variant="outline" className="w-full justify-start" data-testid="button-start-date" onClick={() => setPickingStart((o) => !o)}>
          <CalendarCheck className="h-4 w-4" />
          {t.date(parseISO(startDate), { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
        </Button>
        {pickingStart && (
          <MiniMonth
            initialMonth={startDate}
            marks={new Map()}
            selected={startDate}
            testId="calendar-start-date"
            onPick={(iso) => {
              onStartDate(iso);
              if (choice.endDate && choice.endDate < iso) onChoice({ ...choice, endDate: addDaysIso(iso, DEFAULT_REPEAT_DAYS) });
              setPickingStart(false);
            }}
          />
        )}
      </div>
      <RepeatChips choice={choice} onChoice={onChoice} firstDay={startDate} />
      {choice.weekdays.length === 0 && children}
      {problem ? (
        <p className="text-xs text-destructive" data-testid="text-schedule-problem">{t(problem)}</p>
      ) : (
        summary && (
          <p className="text-sm font-semibold" data-testid="text-schedule-summary">
            {summary}
          </p>
        )
      )}
      {workouts.length > 0 && <MiniMonth key={workouts[0]!.date} initialMonth={workouts[0]!.date} marks={marks} testId="calendar-preview" />}
    </div>
  );
}
