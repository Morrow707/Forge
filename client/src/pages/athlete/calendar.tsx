import { useState } from "react";
import { useLocation } from "wouter";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { CalendarView, type CalendarEntry } from "@/components/calendar-view";
import { useCalendarEventsLayer } from "@/components/calendar-event-dialog";
import { useImportedWorkoutsLayer } from "@/components/imported-workouts-on-calendar";
import { CalendarLinkDialog } from "@/components/calendar-link-dialog";
import { EditMyCalendarDialog } from "@/components/edit-my-calendar-dialog";
import { useCalendarActions } from "@/components/calendar-entry-menu";
import { useIsFreeAgent } from "@/hooks/use-is-free-agent";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { cn } from "@/lib/utils";
import { CalendarDays, ChevronDown, Loader2, CalendarCog } from "lucide-react";

import { useT } from "@/i18n";
// Kept in sync with the hook call below -- shared so the indicator's own
// "have we crossed the threshold yet" styling matches what actually
// triggers the refresh.
const PULL_REFRESH_THRESHOLD = 60;

/** Just the calendar -- schedule/training-plan browsing only. Everything
 * that isn't literally "what's on the calendar" (pending coach requests,
 * nutrition/team-chat summaries, the Free Agent empty state) lives on the
 * Dashboard tab now instead; this page used to carry all of that too. */
export default function AthleteCalendar() {
  const t = useT();
  const [, navigate] = useLocation();
  const [range, setRange] = useState<{ start: string; end: string }>({ start: "", end: "" });
  const eventsLayer = useCalendarEventsLayer(range);
  // Workouts from before Forge, on the days they were done. Shown, never counted as training.
  const beforeForge = useImportedWorkoutsLayer(range);
  // A coached athlete's programs are their coach's to change: the menu and "Add a program" are a
  // Free Agent's. Notes (game, rest, travel) are anybody's.
  const isFreeAgent = useIsFreeAgent() === true;
  const openWorkout = (e: CalendarEntry) =>
    navigate(
      e.kind === "skill"
        ? `/athlete/skill-day/${e.assignmentId}/${e.programDayId}/${e.date}`
        : `/athlete/day/${e.assignmentId}/${e.programDayId}/${e.date}`,
    );
  const actions = useCalendarActions({
    apiBase: "/api/athlete",
    baseFor: () => "/api/my/calendar",
    canCreate: isFreeAgent,
    openWorkout,
    addNote: eventsLayer.addOnDate,
  });
  const [syncOpen, setSyncOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const { data: entries = [], refetch } = useQuery<CalendarEntry[]>({
    queryKey: ["/api/athlete/calendar", range.start, range.end],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/athlete/calendar?start=${range.start}&end=${range.end}`,
      );
      return res.json();
    },
    enabled: Boolean(range.start && range.end),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  // Pull-to-refresh re-fetches whatever range is currently on screen --
  // there's no separate "refresh" endpoint, just re-running the same query.
  const { containerRef, pullDistance, isRefreshing } = usePullToRefresh(
    async () => {
      await refetch();
    },
    { threshold: PULL_REFRESH_THRESHOLD },
  );

  return (
    <AppShell
      title={t("My Calendar")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {eventsLayer.addButton}
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <CalendarCog className="h-4 w-4" />
            {t("Edit schedule")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setSyncOpen(true)}>
            <CalendarDays className="h-4 w-4" />
            {t("Calendar Sync")}
          </Button>
        </div>
      }
    >
      <div ref={containerRef} className="relative">
        {/* Grows from 0 as the user pulls down from the top of the list --
            purely visual, so it's hidden from screen readers; the refetch
            itself is announced however the query's own consumers already
            surface loading/error state. */}
        <div
          aria-hidden="true"
          className="flex items-center justify-center overflow-hidden transition-[height] duration-150 ease-out"
          style={{ height: pullDistance }}
        >
          {isRefreshing ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : (
            <ChevronDown
              className={cn(
                "h-5 w-5 transition-transform duration-150",
                pullDistance >= PULL_REFRESH_THRESHOLD ? "text-primary" : "text-muted-foreground",
              )}
              style={{
                transform: `rotate(${Math.min(1, pullDistance / PULL_REFRESH_THRESHOLD) * 180}deg)`,
              }}
            />
          )}
        </div>

        <CalendarView
          entries={entries}
          events={[...eventsLayer.events, ...beforeForge.events]}
          onEventClick={(ev) => (beforeForge.owns(ev) ? beforeForge.onEventClick(ev) : eventsLayer.onEventClick(ev))}
          initialView="day"
          onRangeChange={(start, end) => setRange({ start, end })}
          onEntryClick={openWorkout}
          onEntryMenu={isFreeAgent ? actions.onEntryMenu : undefined}
          onAddOnDate={actions.onAddOnDate}
          // SKILL DAYS GET THE PREVIEW TOO. The ids mean different things on the two
          // programmes, so the kind has to travel with them; without it the server would look a
          // skill assignment up in the strength tables and 404 on a day that exists.
          dayPreviewFetchUrl={(e) =>
            `/api/athlete/day-preview?assignmentId=${e.assignmentId}&programDayId=${e.programDayId}&kind=${e.kind}`
          }
        />
      </div>

      <CalendarLinkDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        title={t("Sync Your Calendar")}
        fetchUrl="/api/athlete/calendar-link"
      />
      <EditMyCalendarDialog open={editOpen} onOpenChange={setEditOpen} />
      {eventsLayer.dialog}
      {beforeForge.dialog}
      {actions.dialogs}
    </AppShell>
  );
}
