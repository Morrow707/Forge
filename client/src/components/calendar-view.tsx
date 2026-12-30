import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { linkedCalendarDate } from "@/lib/calendar-linked-date";
import { getJson } from "@/lib/queryClient";
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  formatISO,
  isSameDay,
  isSameMonth,
  isToday,
  isTomorrow,
  isYesterday,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from "date-fns";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ReadFailed } from "@/components/read-failed";
import { eventColorStyle, eventTimeText } from "@/lib/calendar-event-display";
import { labelText, type CalendarEventItem } from "@shared/calendar-events";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  Dumbbell,
  Menu,
  MoonStar,
  Plus,
  Target,
} from "lucide-react";
import { msg, useT } from "@/i18n";

export type CalendarEntry = {
  // Which system this entry came from -- an exercise-program day and a
  // skill-program day are equals that can share a date (see the
  // reconciliation comment in storage.ts), so the client needs to tell them
  // apart to style and route them differently: skill entries render teal
  // and open the read-only SkillDayViewDialog instead of the strength
  // day-edit/workout pages, which don't understand skill IDs.
  kind: "exercise" | "skill";
  date: string;
  assignmentId: number;
  programDayId: number;
  /** Which time through a repeated program this day is: the calendar menu's address for it. */
  calendarWeekNumber?: number;
  programId: number;
  programName: string;
  title: string;
  isRestDay: boolean;
  exerciseCount: number;
  completed: boolean;
  athleteId?: number;
  athleteName?: string;
  // True only on a coach's own calendar, for a program they assigned to
  // themselves rather than an athlete (see getCalendarForCoach's own
  // comment) -- renders violet everywhere a skill entry renders teal, so a
  // coach can tell their own training apart from their roster's at a
  // glance. Always false/undefined for an athlete's or admin's calendar,
  // since neither has a "someone else's" entry to distinguish from.
  isSelfAssigned?: boolean;
};

export type CalendarViewMode = "single-day" | "month" | "week" | "day";

/** THE CALENDAR'S MENU AND ITS "+" (2026-12-29). Scott: "a 3 line button that gives us options" on
 * a workout, and "I should be able to quick add from my calendar, click add program and then select
 * program". A page that can change the calendar passes the two callbacks; a page that cannot passes
 * neither and draws exactly what it drew before. */
type CalendarActions = {
  onEntryMenu?: (entry: CalendarEntry) => void;
  onAddOnDate?: (dateISO: string) => void;
};
const CalendarActionsContext = createContext<CalendarActions>({});

function EntryMenuButton({ entry, className }: { entry: CalendarEntry; className?: string }) {
  const { onEntryMenu } = useContext(CalendarActionsContext);
  const t = useT();
  if (!onEntryMenu) return null;
  return (
    <button
      type="button"
      aria-label={t("Options for {title}", { title: entry.title })}
      data-testid={`button-entry-menu-${entry.assignmentId}-${entry.programDayId}-${entry.date}`}
      onClick={(ev) => {
        ev.stopPropagation();
        onEntryMenu(entry);
      }}
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
        className,
      )}
    >
      <Menu className="h-4 w-4" />
    </button>
  );
}

function AddOnDateButton({ date, className }: { date: string; className?: string }) {
  const { onAddOnDate } = useContext(CalendarActionsContext);
  const t = useT();
  if (!onAddOnDate) return null;
  return (
    <button
      type="button"
      aria-label={t("Add to {date}", { date: t.date(new Date(`${date}T12:00:00`), { month: "short", day: "numeric" }) })}
      data-testid={`button-add-on-${date}`}
      onClick={(ev) => {
        ev.stopPropagation();
        onAddOnDate(date);
      }}
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary",
        className,
      )}
    >
      <Plus className="h-4 w-4" />
    </button>
  );
}

const VIEW_LABEL: Record<CalendarViewMode, string> = {
  "single-day": msg("Today"),
  day: msg("3-Day"),
  week: msg("Week"),
  month: msg("Month"),
};

function rangeFor(mode: CalendarViewMode, cursor: Date) {
  if (mode === "month") {
    return {
      start: startOfWeek(startOfMonth(cursor), { weekStartsOn: 0 }),
      end: endOfWeek(endOfMonth(cursor), { weekStartsOn: 0 }),
    };
  }
  if (mode === "week") {
    return {
      start: startOfWeek(cursor, { weekStartsOn: 0 }),
      end: endOfWeek(cursor, { weekStartsOn: 0 }),
    };
  }
  if (mode === "single-day") {
    return { start: cursor, end: cursor };
  }
  // "day" mode is a 3-day window starting at the cursor (cursor, +1, +2) --
  // matches the dashboard's "Next 3 Days" widget, which is always
  // forward-looking rather than centered on the cursor.
  return { start: cursor, end: addDays(cursor, 2) };
}

export function entryIcon(entry: CalendarEntry, className: string) {
  if (entry.isRestDay) return <MoonStar className={className} />;
  if (entry.kind === "skill") return <Target className={className} />;
  if (entry.completed) return <CheckCircle2 className={className} />;
  return <Dumbbell className={className} />;
}

export function EntryPill({
  entry,
  onClick,
  compact = true,
}: {
  entry: CalendarEntry;
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-1 truncate rounded px-1.5 py-1 text-left font-semibold transition-colors",
        compact ? "text-[11px] sm:text-xs" : "text-sm",
        entry.isRestDay
          ? "bg-secondary text-muted-foreground"
          : entry.kind === "skill"
            ? "bg-teal-500/20 text-teal-400 hover:bg-teal-500/30"
            : entry.isSelfAssigned
              ? "bg-violet-500/20 text-violet-400 hover:bg-violet-500/30"
              : entry.completed
                ? "bg-success/20 text-success hover:bg-success/30"
                : "bg-primary/20 text-primary hover:bg-primary/30",
      )}
    >
      {entryIcon(entry, "h-3 w-3 shrink-0")}
      <span className="truncate">
        {entry.athleteName ? `${entry.athleteName} · ` : ""}
        {entry.title}
      </span>
    </button>
  );
}

/** A calendar event (a game, a practice, a pasted-in calendar's entry) as a pill in its own
 * colour. Never styled as training and never counted as one (2026-11-22). */
function EventPill({ event, onClick, compact = true }: { event: CalendarEventItem; onClick?: () => void; compact?: boolean }) {
  const t = useT();
  const time = event.startTime ? eventTimeText(event).split(" – ")[0] : null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${event.title} · ${t(eventTimeText(event))}`}
      className={cn("cal-ev flex w-full items-center gap-1 truncate rounded px-1.5 py-1 text-left font-semibold", compact ? "text-[11px] sm:text-xs" : "text-sm")}
      style={eventColorStyle(event.color)}
    >
      <span className="truncate">
        {time ? `${time} ` : ""}
        {event.title}
      </span>
    </button>
  );
}

/** A day's events as full-width rows, for the agenda, the 3-day and the single-day views. */
function EventRows({ events, onEventClick }: { events: CalendarEventItem[]; onEventClick?: (ev: CalendarEventItem) => void }) {
  const t = useT();
  if (events.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {events.map((ev) => (
        <button
          key={ev.key}
          type="button"
          onClick={() => onEventClick?.(ev)}
          className="cal-ev flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-left"
          style={eventColorStyle(ev.color)}
        >
          <div className="min-w-0">
            <p className="truncate font-semibold">{ev.title}</p>
            <p className="truncate text-xs opacity-80">
              {eventTimeText(ev)}
              {ev.location ? ` · ${ev.location}` : ""}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-background/40 px-2 py-0.5 text-[10px] font-semibold uppercase">
            {ev.source === "imported" ? ev.calendarName ?? t("Calendar") : labelText(ev.label, ev.customLabel)}
          </span>
        </button>
      ))}
    </div>
  );
}

const NO_EVENTS: CalendarEventItem[] = [];

export function CalendarView({
  entries,
  onRangeChange,
  onEntryClick,
  onDayClick,
  initialView = "month",
  singleDayContent,
  dayPreviewFetchUrl,
  events = NO_EVENTS,
  onEventClick,
  onEntryMenu,
  onAddOnDate,
}: {
  entries: CalendarEntry[];
  /** The three-line menu beside a workout (Change day, Repeat, Skip a week, ...). */
  onEntryMenu?: (entry: CalendarEntry) => void;
  /** The "+" on a day: add a program or a note on that date. */
  onAddOnDate?: (dateISO: string) => void;
  /** Calendar events beside the training days (2026-11-22): drawn in their own colour, never
   * counted as a workout. useCalendarEventsLayer reads them. */
  events?: CalendarEventItem[];
  onEventClick?: (event: CalendarEventItem) => void;
  onRangeChange: (startISO: string, endISO: string, view: CalendarViewMode) => void;
  onEntryClick: (entry: CalendarEntry) => void;
  /** Opt-in: when provided, the month view combines same-program-same-day
   * entries shared by multiple athletes into a single pill (instead of one
   * colored pill per athlete), and both that combined pill and the date
   * number become clickable to open a full day-detail view via this
   * callback. Only the coach's roster-wide calendar passes this -- an
   * athlete's or admin's own calendar never has more than one entry per
   * program-day, so there's nothing to combine there. */
  onDayClick?: (dateISO: string, dayEntries: CalendarEntry[]) => void;
  initialView?: CalendarViewMode;
  /** Opt-in override for the "Today" tab's content, given the active
   * dateISO -- lets the coach's calendar swap in its own richer per-athlete
   * daily briefing (program + correctives + health/readiness/recovery)
   * instead of the default DayDetailList. Admin/athlete calendars omit this
   * and get the plain grouped-by-program list, since there's no roster of
   * other athletes to brief there. */
  singleDayContent?: (dateISO: string) => ReactNode;
  /** Opt-in: when provided, an exercise-day row in the default Today view
   * (i.e. singleDayContent isn't overriding it) gets an expand chevron that
   * fetches and shows a quick exercises/sets/reps preview inline, no
   * navigation required. Only the athlete's own calendar wires this up --
   * it needs an athlete-scoped preview endpoint that the coach/admin
   * calendars don't have one of yet. */
  dayPreviewFetchUrl?: (entry: CalendarEntry) => string;
}) {
  const t = useT();
  // `?date=YYYY-MM-DD` opens the calendar on that day's week (Hardy's "bring me to the calendar"
  // after it named a day). Read on every change of the URL, not only on mount: wouter's navigate()
  // to the page already on screen does not remount it.
  const search = useSearch();
  const linkedDate = linkedCalendarDate(search);
  const [view, setView] = useState<CalendarViewMode>(linkedDate ? "week" : initialView);
  const [cursor, setCursor] = useState(() => linkedDate ?? new Date());
  useEffect(() => {
    if (!linkedDate) return;
    setView("week");
    setCursor(linkedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  const lastRangeKey = useRef<string>("");

  const { start, end } = rangeFor(view, cursor);
  const startISO = formatISO(start, { representation: "date" });
  const endISO = formatISO(end, { representation: "date" });

  useEffect(() => {
    const key = `${view}:${startISO}:${endISO}`;
    if (lastRangeKey.current === key) return;
    lastRangeKey.current = key;
    onRangeChange(startISO, endISO, view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, startISO, endISO]);

  function goPrev() {
    if (view === "month") setCursor((c) => subMonths(c, 1));
    else if (view === "week") setCursor((c) => subWeeks(c, 1));
    else setCursor((c) => addDays(c, -1));
  }

  function goNext() {
    if (view === "month") setCursor((c) => addMonths(c, 1));
    else if (view === "week") setCursor((c) => addWeeks(c, 1));
    else setCursor((c) => addDays(c, 1));
  }

  const entriesByDate = new Map<string, CalendarEntry[]>();
  for (const e of entries) {
    const list = entriesByDate.get(e.date) ?? [];
    list.push(e);
    entriesByDate.set(e.date, list);
  }

  const eventsByDate = new Map<string, CalendarEventItem[]>();
  events.forEach((ev) => eventsByDate.set(ev.date, [...(eventsByDate.get(ev.date) ?? []), ev]));

  const label =
    view === "month"
      ? t.date(cursor, { month: "long", year: "numeric" })
      : view === "week"
        ? `${t.date(start, { month: "short", day: "numeric" })} – ${t.date(end, { month: "short", day: "numeric", year: "numeric" })}`
        : view === "single-day"
          ? t.date(cursor, { weekday: "long", month: "short", day: "numeric" })
          : `${t.date(start, { month: "short", day: "numeric" })} – ${t.date(end, { month: "short", day: "numeric" })}`;

  return (
    <CalendarActionsContext.Provider value={{ onEntryMenu, onAddOnDate }}>
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button size="icon" variant="outline" aria-label={t("Previous")} onClick={goPrev}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-40 text-center font-display text-lg font-bold uppercase">
            {label}
          </span>
          <Button size="icon" variant="outline" aria-label={t("Next")} onClick={goNext}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setCursor(new Date())}>
            {t("Today")}
          </Button>
        </div>
        <div className="flex items-center gap-1 rounded-md bg-secondary p-1">
          {(["single-day", "day", "week", "month"] as CalendarViewMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setView(m)}
              className={cn(
                "rounded px-3 py-1.5 text-xs font-semibold transition-colors",
                view === m
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(VIEW_LABEL[m])}
            </button>
          ))}
        </div>
      </div>

      {view === "month" && (
        <MonthGrid
          start={start}
          end={end}
          cursor={cursor}
          entriesByDate={entriesByDate}
          onEntryClick={onEntryClick}
          onDayClick={onDayClick}
          eventsByDate={eventsByDate}
          onEventClick={onEventClick}
        />
      )}
      {view === "week" && (
        <WeekRow start={start} end={end} entriesByDate={entriesByDate} onEntryClick={onEntryClick} eventsByDate={eventsByDate} onEventClick={onEventClick} />
      )}
      {view === "day" && (
        <ThreeDayAgenda
          centerDate={cursor}
          entriesByDate={entriesByDate}
          onEntryClick={onEntryClick}
          dayPreviewFetchUrl={dayPreviewFetchUrl}
          eventsByDate={eventsByDate}
          onEventClick={onEventClick}
        />
      )}
      {view === "single-day" && (eventsByDate.get(startISO)?.length ?? 0) > 0 && (
        <div className="mb-4">
          <EventRows events={eventsByDate.get(startISO) ?? []} onEventClick={onEventClick} />
        </div>
      )}
      {view === "single-day" && onAddOnDate && (
        <div className="mb-2 flex justify-end">
          <Button type="button" size="sm" variant="outline" onClick={() => onAddOnDate(startISO)} data-testid={`button-add-on-${startISO}`}>
            <Plus className="h-4 w-4" />
            {t("Add")}
          </Button>
        </div>
      )}
      {view === "single-day" &&
        (singleDayContent ? (
          singleDayContent(startISO)
        ) : (
          <DayDetailList
            entries={entriesByDate.get(startISO) ?? []}
            onEntryClick={onEntryClick}
            emptyLabel={t("Nothing scheduled.")}
            dayPreviewFetchUrl={dayPreviewFetchUrl}
          />
        ))}
    </div>
    </CalendarActionsContext.Provider>
  );
}

/** Same program, same day-in-program, same kind -- multiple athletes on an
 * identical assignment collapse to one visual group. Different athletes on
 * the same program but at different points in it (started on different
 * dates) keep their own groups, since they're not actually on the same day. */
function groupKey(e: CalendarEntry) {
  return `${e.kind}:${e.programId}:${e.programDayId}`;
}

function groupDayEntries(dayEntries: CalendarEntry[]) {
  const order: string[] = [];
  const groups = new Map<string, CalendarEntry[]>();
  for (const e of dayEntries) {
    const key = groupKey(e);
    const list = groups.get(key);
    if (list) list.push(e);
    else {
      groups.set(key, [e]);
      order.push(key);
    }
  }
  return order.map((key) => groups.get(key)!);
}

/** The full "everything going on this day" breakdown -- every athlete
 * scheduled that day, grouped by program so duplicates read as one block
 * instead of a wall of identical rows. Shared by the "Day" tab above and
 * CoachDayDetailDialog (opened from a month-view date), so both surfaces
 * stay in sync automatically. */
export function DayDetailList({
  entries,
  onEntryClick,
  emptyLabel = msg("Nothing scheduled."),
  dayPreviewFetchUrl,
}: {
  entries: CalendarEntry[];
  onEntryClick: (entry: CalendarEntry) => void;
  emptyLabel?: string;
  dayPreviewFetchUrl?: (entry: CalendarEntry) => string;
}) {
  const t = useT();
  const groups = groupDayEntries(entries);

  if (groups.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t(emptyLabel)}</p>;
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const rep = group[0];
        const iconBox = (
          <div
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
              rep.isRestDay
                ? "bg-secondary text-muted-foreground"
                : rep.kind === "skill"
                  ? "bg-teal-500/15 text-teal-400"
                  : rep.isSelfAssigned
                    ? "bg-violet-500/15 text-violet-400"
                    : "bg-primary/15 text-primary",
            )}
          >
            {entryIcon(rep, "h-4 w-4")}
          </div>
        );
        const titleBlock = (
          <div className="min-w-0 flex-1 text-left">
            <p className="truncate text-sm font-semibold">{rep.title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {rep.programName}
              {!rep.isRestDay &&
                ` · ${t.plural(rep.exerciseCount, "{count} exercise", "{count} exercises")}`}
            </p>
          </div>
        );

        // A lone entry with no athleteName is someone looking at their own
        // day (athlete's calendar, or a coach/admin's self-assigned entry)
        // -- there's no "which athlete" list to disambiguate, so the header
        // itself is the tappable row instead of a redundant "View details"
        // button underneath restating what's already on screen.
        if (group.length === 1 && !rep.athleteName) {
          // A SKILL DAY IS A DAY WITH THINGS TO DO ON IT. This used to also require
          // kind === "exercise", so an athlete on a hitting or pitching programme opened the
          // calendar and got a title and nothing else -- the one athlete for whom the day's
          // content is least guessable. Rest days are still excluded: there is nothing to list.
          const canPreview = dayPreviewFetchUrl && !rep.isRestDay;
          return (
            <PreviewableEntryRow
              key={groupKey(rep)}
              entry={rep}
              iconBox={iconBox}
              titleBlock={titleBlock}
              onEntryClick={onEntryClick}
              previewFetchUrl={canPreview ? dayPreviewFetchUrl!(rep) : undefined}
            />
          );
        }

        return (
          <div key={groupKey(rep)}>
            <div className="mb-1.5 flex items-center gap-2">
              {iconBox}
              {titleBlock}
              {group.length > 1 && (
                <span className="ml-auto shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  {t("{count} athletes", { count: group.length })}
                </span>
              )}
            </div>
            <div className="space-y-1.5 pl-9">
              {group.map((e) => (
                <div key={e.assignmentId} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEntryClick(e)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-surface-elevated"
                  >
                    <span className="truncate font-medium">{e.athleteName}</span>
                    {e.completed && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
                  </button>
                  <EntryMenuButton entry={e} />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

type DayPreviewExercise = { exerciseName: string; sets: number; reps: string; supersetGroup: string | null };

/** Expand chevron button for DayPreviewRow below -- split out only so its
 * onClick can stop the click from bubbling to the row's own onEntryClick
 * (navigating away) without the whole row needing to know about that. */
function DayPreviewChevron({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={open ? t("Hide {name} preview", { name: label }) : t("Preview {name}", { name: label })}
      aria-expanded={open}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-elevated hover:text-foreground"
    >
      <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
    </button>
  );
}

/** The expanded content itself -- just exercise names + sets/reps (see
 * /api/athlete/day-preview), nothing a full workout page already shows in
 * more detail. Query only fires once actually expanded, and stays cached
 * after that (a day's prescription doesn't change underneath you
 * mid-glance). */
function DayPreviewList({
  fetchUrl,
  // HOW MANY LIFTS BEFORE "+N more", and it is the whole reason the 3-Day view can carry this
  // at all. Scott, 2026-09-23: "I still want the 3 day to fit all 3 days on the same page on my
  // phone without scrolling." Three days of an uncapped list is however long the longest session
  // happens to be, which is exactly the thing that cannot be promised to fit. A cap makes the
  // card's height bounded and therefore predictable: header, two lines of meta, at most `limit`
  // lifts, one summary line.
  limit,
  className,
}: {
  fetchUrl: string;
  limit?: number;
  className?: string;
}) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useQuery<DayPreviewExercise[]>({
    queryKey: [fetchUrl],
    queryFn: () => getJson(fetchUrl),
    staleTime: Infinity,
  });

  const shown = limit != null && data ? data.slice(0, limit) : data;
  const hidden = limit != null && data ? data.length - shown!.length : 0;

  return (
    <div className={cn("space-y-1 border-t border-border p-2.5", className)}>
      {isLoading ? (
        <div className="h-12 animate-pulse rounded bg-surface" />
      ) : isError ? (
        // staleTime: Infinity means a failure sticks for the whole session, so this one
        // does not quietly come right on the next glance -- the retry is the way back.
        <ReadFailed
          what={t("this day's exercises")}
          onRetry={() => void refetch()}
          className="flex flex-col items-center gap-1.5 py-1 text-center text-xs"
        />
      ) : !data?.length ? (
        <p className="py-1 text-center text-xs text-muted-foreground">{t("Nothing prescribed here yet.")}</p>
      ) : (
        <>
          {shown!.map((ex, i) => (
            <div key={i} className="flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate">{t.exercise(ex.exerciseName)}</span>
              <span className="shrink-0 font-semibold text-muted-foreground">
                {ex.sets}x{ex.reps}
              </span>
            </div>
          ))}
          {hidden > 0 && (
            <p className="pt-0.5 text-[11px] text-muted-foreground">
              {t.plural(hidden, "+{count} more lift", "+{count} more lifts")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** The Today view's "looking at your own single day" row -- tapping the
 * row itself still navigates to the full workout page like before; the
 * chevron (only rendered when a preview URL is given) instead expands a
 * quick exercises/sets/reps list in place, without leaving the calendar. */
function PreviewableEntryRow({
  entry,
  iconBox,
  titleBlock,
  onEntryClick,
  previewFetchUrl,
}: {
  entry: CalendarEntry;
  iconBox: ReactNode;
  titleBlock: ReactNode;
  onEntryClick: (entry: CalendarEntry) => void;
  previewFetchUrl?: string;
}) {
  // OPEN ON ARRIVAL, not behind a tap. Scott, 2026-09-23: "let's make the single day a lot more
  // detailed, what are we actually lifting? How many sets?"
  //
  // "Training Day -- 5 exercises" is a count, not an answer: it tells an athlete standing in the
  // gym nothing about what to put on the bar. The list was already built and already fetched on
  // demand; it was just hidden behind a chevron most people never pressed. The chevron stays so
  // the list can be folded away, which is the right way round -- detail by default, tidy on
  // request.
  const [open, setOpen] = useState(!!previewFetchUrl);
  return (
    <div className="rounded-md border border-border">
      <div className="flex w-full items-center gap-2 p-2.5">
        <button
          type="button"
          onClick={() => onEntryClick(entry)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {iconBox}
          {titleBlock}
        </button>
        {entry.completed && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
        {previewFetchUrl && (
          <DayPreviewChevron open={open} onToggle={() => setOpen((v) => !v)} label={entry.title} />
        )}
        <EntryMenuButton entry={entry} />
      </div>
      {open && previewFetchUrl && <DayPreviewList fetchUrl={previewFetchUrl} />}
    </div>
  );
}

function GroupedEntryPill({ group, onClick }: { group: CalendarEntry[]; onClick: () => void }) {
  const rep = group[0];
  const completedCount = group.filter((e) => e.completed).length;
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-1 truncate rounded px-1.5 py-1 text-left text-[11px] font-semibold transition-colors sm:text-xs",
        rep.isRestDay
          ? "bg-secondary text-muted-foreground"
          : rep.kind === "skill"
            ? "bg-teal-500/20 text-teal-400 hover:bg-teal-500/30"
            : rep.isSelfAssigned
              ? "bg-violet-500/20 text-violet-400 hover:bg-violet-500/30"
              : completedCount === group.length
                ? "bg-success/20 text-success hover:bg-success/30"
                : "bg-primary/20 text-primary hover:bg-primary/30",
      )}
    >
      {entryIcon(rep, "h-3 w-3 shrink-0")}
      <span className="truncate">{rep.title}</span>
      <span className="ml-auto shrink-0 rounded-full bg-background/40 px-1.5 text-[10px] leading-normal">
        {rep.isRestDay ? group.length : `${completedCount}/${group.length}`}
      </span>
    </button>
  );
}

function MonthGrid({
  start,
  end,
  cursor,
  entriesByDate,
  onEntryClick,
  onDayClick,
  eventsByDate,
  onEventClick,
}: {
  start: Date;
  end: Date;
  cursor: Date;
  entriesByDate: Map<string, CalendarEntry[]>;
  onEntryClick: (entry: CalendarEntry) => void;
  onDayClick?: (dateISO: string, dayEntries: CalendarEntry[]) => void;
  eventsByDate: Map<string, CalendarEventItem[]>;
  onEventClick?: (event: CalendarEventItem) => void;
}) {
  const t = useT();
  const days = eachDayOfInterval({ start, end });
  return (
    <div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-muted-foreground sm:gap-2 sm:text-xs">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => (
          <div key={d} className="py-1">
            {t.date(new Date(2023, 0, 1 + i), { weekday: "short" })}
          </div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-2">
        {days.map((day) => {
          const dateStr = formatISO(day, { representation: "date" });
          const dayEntries = entriesByDate.get(dateStr) ?? [];
          const dayEvents = eventsByDate.get(dateStr) ?? [];
          const dayGroups = onDayClick ? groupDayEntries(dayEntries) : dayEntries.map((e) => [e]);
          const inMonth = isSameMonth(day, cursor);
          return (
            <div
              key={dateStr}
              aria-current={isToday(day) ? "date" : undefined}
              className={cn(
                "flex min-h-16 flex-col gap-1 rounded-md border border-border p-1 sm:min-h-28 sm:gap-1 sm:p-2",
                !inMonth && "opacity-30",
                isToday(day) &&
                  "border-primary/40 bg-primary/5 shadow-[0_0_0_1px_hsl(var(--primary)/0.15),0_8px_22px_-10px_hsl(var(--primary)/0.5)]",
              )}
            >
              <div className="flex items-center justify-between">
              {onDayClick && dayEntries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onDayClick(dateStr, dayEntries)}
                  aria-label={t("View full details for {date}", {
                    date: t.date(day, { month: "long", day: "numeric", year: "numeric" }),
                  })}
                  className={cn(
                    "flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold transition-shadow hover:ring-2 hover:ring-primary/50 sm:h-5 sm:w-5 sm:text-xs",
                    isToday(day) && "bg-primary text-primary-foreground",
                  )}
                >
                  {format(day, "d")}
                  {isToday(day) && <span className="sr-only">{` (${t("Today")})`}</span>}
                </button>
              ) : (
                <span
                  className={cn(
                    "flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold sm:h-5 sm:w-5 sm:text-xs",
                    isToday(day) && "bg-primary text-primary-foreground",
                  )}
                >
                  {format(day, "d")}
                  {isToday(day) && <span className="sr-only">{` (${t("Today")})`}</span>}
                </span>
              )}
                <AddOnDateButton date={dateStr} className="hidden h-5 w-5 sm:flex" />
              </div>

              {/* Mobile: icon-only dots so a full month fits on one screen
                  without scrolling -- tapping still opens that entry (or,
                  once grouped, the full day detail). h-8 w-8 (32px) rather
                  than a smaller "legible dot" size -- these are the only way
                  to open an entry on a phone in this view, so they need to
                  actually be tappable, not just visible. Cells wrap to a new
                  row (flex-wrap) rather than shrinking to fit three across,
                  so a day with multiple entries grows the cell taller
                  instead of shrinking the target back down. */}
              <div className="flex flex-1 flex-wrap items-end gap-1 sm:hidden">
                {/* An event on a phone is a coloured dot with its label's first letter; tapping
                    it opens the event. */}
                {dayEvents.slice(0, 2).map((ev) => (
                  <button
                    key={ev.key}
                    type="button"
                    onClick={() => onEventClick?.(ev)}
                    aria-label={ev.title}
                    title={ev.title}
                    className="cal-ev-dot flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                    style={eventColorStyle(ev.color)}
                  >
                    {labelText(ev.label, ev.customLabel).slice(0, 1)}
                  </button>
                ))}
                {dayGroups.slice(0, 3).map((group) => {
                  const e = group[0];
                  return (
                    <button
                      key={groupKey(e)}
                      onClick={() =>
                        group.length > 1 && onDayClick
                          ? onDayClick(dateStr, dayEntries)
                          : onEntryClick(e)
                      }
                      aria-label={e.title}
                      title={e.title}
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                        e.isRestDay
                          ? "bg-secondary text-muted-foreground"
                          : e.kind === "skill"
                            ? "bg-teal-500/25 text-teal-400"
                            : e.isSelfAssigned
                              ? "bg-violet-500/25 text-violet-400"
                              : e.completed
                                ? "bg-success/25 text-success"
                                : "bg-primary/25 text-primary",
                      )}
                    >
                      {entryIcon(e, "h-4 w-4")}
                    </button>
                  );
                })}
              </div>

              {/* Desktop/tablet: full text pills -- combined into one pill
                  per shared program-day when onDayClick is wired up. */}
              <div className="hidden flex-1 flex-col gap-1 sm:flex">
                {dayEvents.map((ev) => (
                  <EventPill key={ev.key} event={ev} onClick={() => onEventClick?.(ev)} />
                ))}
                {dayGroups.map((group) =>
                  group.length > 1 ? (
                    <GroupedEntryPill
                      key={groupKey(group[0])}
                      group={group}
                      onClick={() => onDayClick!(dateStr, dayEntries)}
                    />
                  ) : (
                    <EntryPill
                      key={groupKey(group[0])}
                      entry={group[0]}
                      onClick={() => onEntryClick(group[0])}
                    />
                  ),
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** One day's worth of entries as a label + a stack of full-width, generously
 * padded rows -- shared by the 3-day agenda and (on phones) the week view,
 * so both read the same way instead of the week view falling back to a
 * cramped grid of tiny fixed-height boxes on a narrow screen. */
function DayAgendaRow({
  day,
  dayEntries,
  onEntryClick,
  label,
  dayPreviewFetchUrl,
  dayEvents = NO_EVENTS,
  onEventClick,
}: {
  day: Date;
  dayEntries: CalendarEntry[];
  onEntryClick: (entry: CalendarEntry) => void;
  label: string;
  dayPreviewFetchUrl?: (entry: CalendarEntry) => string;
  dayEvents?: CalendarEventItem[];
  onEventClick?: (event: CalendarEventItem) => void;
}) {
  const t = useT();
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span
          className={cn("text-sm font-bold uppercase tracking-wide", isToday(day) && "text-primary")}
        >
          {label}
        </span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {t.date(day, { month: "short", day: "numeric" })}
          <AddOnDateButton date={formatISO(day, { representation: "date" })} />
        </span>
      </div>
      {dayEvents.length > 0 && (
        <div className={cn(dayEntries.length > 0 && "mb-2")}>
          <EventRows events={dayEvents} onEventClick={onEventClick} />
        </div>
      )}
      {dayEntries.length === 0 && dayEvents.length > 0 ? null : dayEntries.length === 0 ? (
        <div className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-6 text-xs text-muted-foreground">
          <MoonStar className="h-3.5 w-3.5" />
          {t("Nothing scheduled")}
        </div>
      ) : (
        <div className="space-y-2">
          {dayEntries.map((e) => {
            const previewUrl =
              dayPreviewFetchUrl && !e.isRestDay ? dayPreviewFetchUrl(e) : undefined;
            return (
            // A DIV WRAPPING A BUTTON, not a button wrapping everything. The card carries a list
            // now, and a <button> may not contain interactive content -- nesting one would be
            // invalid HTML and, more to the point, would make every line of the lift list part
            // of one giant tap target. The header row stays the tappable thing.
            <div
              key={`${e.assignmentId}-${e.programDayId}`}
              className="overflow-hidden rounded-md border border-border"
            >
            <div className="flex items-center">
            <button
              onClick={() => onEntryClick(e)}
              className="flex min-w-0 flex-1 items-center justify-between gap-3 p-3.5 text-left transition-colors hover:bg-surface-elevated"
            >
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                    e.isRestDay
                      ? "bg-secondary text-muted-foreground"
                      : e.kind === "skill"
                        ? "bg-teal-500/15 text-teal-400"
                        : e.isSelfAssigned
                          ? "bg-violet-500/15 text-violet-400"
                          : e.completed
                            ? "bg-success/15 text-success"
                            : "bg-primary/15 text-primary",
                  )}
                >
                  {entryIcon(e, "h-[18px] w-[18px]")}
                </div>
                <div>
                  {e.athleteName && <p className="text-xs text-muted-foreground">{e.athleteName}</p>}
                  <p className="font-semibold">{e.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {e.programName}
                    {!e.isRestDay && ` · ${t.plural(e.exerciseCount, "{count} exercise", "{count} exercises")}`}
                  </p>
                </div>
              </div>
              {e.completed && <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />}
            </button>
            <EntryMenuButton entry={e} className="mr-2" />
            </div>
            {/* WHAT IS ACTUALLY BEING LIFTED, on all three days at once. "2 exercises" above is
                a count; this is the answer. Capped at THREE_DAY_PREVIEW_LIMIT so the card's
                height stays bounded and the three days keep fitting on one screen. */}
            {previewUrl && (
              <DayPreviewList
                fetchUrl={previewUrl}
                limit={THREE_DAY_PREVIEW_LIMIT}
                className="bg-surface/40 py-2"
              />
            )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function WeekRow({
  start,
  end,
  entriesByDate,
  onEntryClick,
  eventsByDate,
  onEventClick,
}: {
  start: Date;
  end: Date;
  entriesByDate: Map<string, CalendarEntry[]>;
  onEntryClick: (entry: CalendarEntry) => void;
  eventsByDate: Map<string, CalendarEventItem[]>;
  onEventClick?: (event: CalendarEventItem) => void;
}) {
  const t = useT();
  const days = eachDayOfInterval({ start, end });
  const weekEntries = days.flatMap((d) => entriesByDate.get(formatISO(d, { representation: "date" })) ?? []);
  const workoutCount = weekEntries.filter((e) => !e.isRestDay).length;
  const completedCount = weekEntries.filter((e) => !e.isRestDay && e.completed).length;

  return (
    <div className="space-y-3">
      {workoutCount > 0 && (
        <div className="flex items-center gap-6 rounded-lg border border-border bg-surface p-4">
          <div>
            <p className="font-display text-2xl font-extrabold leading-none">{workoutCount}</p>
            <p className="mt-1 text-[10px] font-semibold uppercase text-muted-foreground">
              {t("Workouts this week")}
            </p>
          </div>
          <div className="h-8 w-px bg-border" />
          <div>
            <p className="font-display text-2xl font-extrabold leading-none text-success">
              {completedCount}
            </p>
            <p className="mt-1 text-[10px] font-semibold uppercase text-muted-foreground">{t("Completed")}</p>
          </div>
          <div className="ml-auto h-2 w-24 overflow-hidden rounded-full bg-secondary sm:w-32">
            <div
              className="h-full bg-success transition-all"
              style={{ width: `${workoutCount ? (completedCount / workoutCount) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Phones: the same agenda-row layout as the 3-day view, just for all
          7 days -- a grid of fixed-height boxes at this width left most of
          them empty and cramped at once. */}
      <div className="space-y-5 sm:hidden">
        {days.map((day) => {
          const dateStr = formatISO(day, { representation: "date" });
          return (
            <DayAgendaRow
              key={dateStr}
              day={day}
              dayEntries={entriesByDate.get(dateStr) ?? []}
              onEntryClick={onEntryClick}
              label={isToday(day) ? t("Today") : t.date(day, { weekday: "long" })}
              dayEvents={eventsByDate.get(dateStr) ?? []}
              onEventClick={onEventClick}
            />
          );
        })}
      </div>

      {/* Tablet/desktop: a real 7-column week grid, with room to spare. */}
      <div className="hidden gap-2 sm:grid sm:grid-cols-7">
        {days.map((day) => {
          const dateStr = formatISO(day, { representation: "date" });
          const dayEntries = entriesByDate.get(dateStr) ?? [];
          const today = isToday(day);
          return (
            <div
              key={dateStr}
              aria-current={today ? "date" : undefined}
              className={cn(
                "flex min-h-36 flex-col gap-1.5 rounded-lg border p-2.5 transition-colors",
                today
                  ? "border-primary/40 bg-primary/5 shadow-[0_0_0_1px_hsl(var(--primary)/0.15),0_8px_22px_-10px_hsl(var(--primary)/0.5)]"
                  : "border-border",
              )}
            >
              <div className="flex items-baseline justify-between">
                <span
                  className={cn(
                    "text-xs font-bold uppercase",
                    today ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {today ? t("Today") : t.date(day, { weekday: "short" })}
                </span>
                <span className="flex items-center gap-1">
                  <AddOnDateButton date={dateStr} className="h-5 w-5" />
                  <span
                    className={cn(
                      "flex h-5 w-5 items-center justify-center rounded-full text-sm font-bold",
                      today && "bg-primary text-primary-foreground",
                    )}
                  >
                    {format(day, "d")}
                  </span>
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                {(eventsByDate.get(dateStr) ?? []).map((ev) => (
                  <EventPill key={ev.key} event={ev} onClick={() => onEventClick?.(ev)} compact={false} />
                ))}
                {dayEntries.length === 0 && (eventsByDate.get(dateStr) ?? []).length === 0 && (
                  <span className="text-xs text-muted-foreground">—</span>
                )}
                {dayEntries.map((e) => (
                  <div key={`${e.assignmentId}-${e.programDayId}`} className="flex min-w-0 items-center gap-0.5">
                    <div className="min-w-0 flex-1">
                      <EntryPill entry={e} onClick={() => onEntryClick(e)} compact={false} />
                    </div>
                    <EntryMenuButton entry={e} className="h-6 w-6" />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** HOW MANY LIFTS EACH OF THE THREE DAYS SHOWS.
 *
 * Three, because three days have to fit on a phone at once and that is the arithmetic: a card is
 * its header plus at most three 16px lines plus a summary line, so the tallest the whole view
 * can get is fixed and known rather than "however long the longest session is". Scott,
 * 2026-09-23: "I still want the 3 day to fit all 3 days on the same page on my phone without
 * scrolling ... But a little more detailed than what is there now."
 *
 * The rest are not hidden, they are COUNTED -- "+4 more lifts" is the difference between a
 * shortened list and a list that looks complete and is not. */
const THREE_DAY_PREVIEW_LIMIT = 3;

function ThreeDayAgenda({
  centerDate,
  entriesByDate,
  onEntryClick,
  dayPreviewFetchUrl,
  eventsByDate,
  onEventClick,
}: {
  centerDate: Date;
  entriesByDate: Map<string, CalendarEntry[]>;
  onEntryClick: (entry: CalendarEntry) => void;
  dayPreviewFetchUrl?: (entry: CalendarEntry) => string;
  eventsByDate: Map<string, CalendarEventItem[]>;
  onEventClick?: (event: CalendarEventItem) => void;
}) {
  const t = useT();
  const days = [centerDate, addDays(centerDate, 1), addDays(centerDate, 2)];
  return (
    <div className="space-y-5">
      {days.map((day) => {
        const dateStr = formatISO(day, { representation: "date" });
        const label = isToday(day)
          ? t("Today")
          : isYesterday(day)
            ? t("Yesterday")
            : isTomorrow(day)
              ? t("Tomorrow")
              : t.date(day, { weekday: "long" });
        return (
          <DayAgendaRow
            key={dateStr}
            day={day}
            dayEntries={entriesByDate.get(dateStr) ?? []}
            onEntryClick={onEntryClick}
            label={label}
            dayPreviewFetchUrl={dayPreviewFetchUrl}
            dayEvents={eventsByDate.get(dateStr) ?? []}
            onEventClick={onEventClick}
          />
        );
      })}
    </div>
  );
}
