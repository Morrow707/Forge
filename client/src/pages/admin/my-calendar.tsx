import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CalendarView, type CalendarEntry } from "@/components/calendar-view";
import { useCalendarEventsLayer } from "@/components/calendar-event-dialog";
import { CalendarLinkDialog } from "@/components/calendar-link-dialog";
import { EditMyCalendarDialog } from "@/components/edit-my-calendar-dialog";
import { useCalendarActions } from "@/components/calendar-entry-menu";
import { apiRequest } from "@/lib/queryClient";
import { ReadFailed } from "@/components/read-failed";
import { Dumbbell, CalendarDays, TrendingUp, CalendarCog } from "lucide-react";
import { OwnWeightRequired } from "@/components/own-weight-required";
import { useT } from "@/i18n";

export default function AdminMyCalendar() {
  const t = useT();
  const [, navigate] = useLocation();
  const [range, setRange] = useState<{ start: string; end: string }>({ start: "", end: "" });
  const eventsLayer = useCalendarEventsLayer(range);
  const openWorkout = (e: CalendarEntry) => {
    // Admins have no roster to assign skill programs to yet, so this branch is unreachable today --
    // guarded anyway since this route wouldn't understand a skill day's IDs if it ever were.
    if (e.kind === "skill") return;
    navigate(`/admin/my/day/${e.assignmentId}/${e.programDayId}/${e.date}`);
  };
  const actions = useCalendarActions({
    apiBase: "/api/admin",
    baseFor: () => "/api/my/calendar",
    canCreate: true,
    openWorkout,
    addNote: eventsLayer.addOnDate,
  });
  const [syncOpen, setSyncOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const { data: entries = [], isError, refetch } = useQuery<CalendarEntry[]>({
    queryKey: ["/api/admin/my/calendar", range.start, range.end],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/admin/my/calendar?start=${range.start}&end=${range.end}`,
      );
      return res.json();
    },
    enabled: Boolean(range.start && range.end),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  return (
    <AppShell
      title={t("My Calendar")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {eventsLayer.addButton}
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/my/progress">
              <TrendingUp className="h-4 w-4" />
              {t("My Progress")}
            </Link>
          </Button>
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
      <CalendarView
        entries={entries}
        events={eventsLayer.events}
        onEventClick={eventsLayer.onEventClick}
        onRangeChange={(start, end) => setRange({ start, end })}
        onEntryClick={openWorkout}
        onEntryMenu={actions.onEntryMenu}
        onAddOnDate={actions.onAddOnDate}
      />

      {isError && (
        <Card className="mt-6">
          <CardContent className="py-14">
            <ReadFailed what={t("your calendar")} onRetry={() => void refetch()} />
          </CardContent>
        </Card>
      )}

      {!isError && entries.length === 0 && eventsLayer.events.length === 0 && (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <Dumbbell className="h-8 w-8 text-muted-foreground" />
            <p className="text-muted-foreground">
              {t("Nothing on your calendar yet. Build a program and add it to your own calendar.")}
            </p>
            <Button asChild size="sm">
              <Link href="/admin/programs">{t("Go to Programs")}</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <CalendarLinkDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        title={t("Sync Your Calendar")}
        fetchUrl="/api/admin/my/calendar-link"
      />
      <EditMyCalendarDialog open={editOpen} onOpenChange={setEditOpen} />
      {eventsLayer.dialog}
      {actions.dialogs}
      <OwnWeightRequired />
    </AppShell>
  );
}
