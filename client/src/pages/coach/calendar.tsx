import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { CalendarView, type CalendarEntry } from "@/components/calendar-view";
import { CalendarLinkDialog } from "@/components/calendar-link-dialog";
import { Button } from "@/components/ui/button";
import { useCalendarEventsLayer } from "@/components/calendar-event-dialog";
import { CoachDayEditDialog } from "@/components/coach-day-edit-dialog";
import { SkillDayViewDialog } from "@/components/skill-day-view-dialog";
import { CoachDayDetailDialog } from "@/components/coach-day-detail-dialog";
import { CoachDayBriefing } from "@/components/coach-day-briefing";
import { useCalendarActions } from "@/components/calendar-entry-menu";
import { AssignProgramDialog } from "@/components/assign-program-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { getJson } from "@/lib/queryClient";
import { ReadFailed } from "@/components/read-failed";
import { CalendarDays } from "lucide-react";
import { useT } from "@/i18n";

type RosterEntry = { id: number; name: string };

export default function CoachCalendar() {
  const t = useT();
  const [, setLocation] = useLocation();
  const { data: roster = [], isError: rosterFailed } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
  });

  const [athleteId, setAthleteId] = useState<string>("all");
  const [range, setRange] = useState<{ start: string; end: string }>({ start: "", end: "" });
  const eventsLayer = useCalendarEventsLayer(range);
  const [syncOpen, setSyncOpen] = useState(false);
  const [editing, setEditing] = useState<{
    programDayId: number;
    assignmentId: number;
    athleteId: number;
    athleteName: string;
  } | null>(null);
  const [viewingSkill, setViewingSkill] = useState<{
    skillProgramId: number;
    skillProgramDayId: number;
    skillAssignmentId: number;
    athleteName: string;
  } | null>(null);
  const [viewingDay, setViewingDay] = useState<{ date: string; entries: CalendarEntry[] } | null>(
    null,
  );

  // A video/comment notification links here with these params (see the
  // athlete comment route in server/routes.ts) instead of relying on
  // whatever day the calendar happens to default to -- without this, the
  // notification landed on "today," which usually has nothing to do with
  // the day the athlete actually commented on (e.g. backfilling a past
  // date) and looked like a broken link. NotificationBell navigates here
  // with wouter's client-side navigate(), which doesn't remount this
  // component when the coach is already on /coach/calendar -- an effect
  // that only ran on mount would silently do nothing for every notification
  // click after the first. Depending on `search` instead, and clearing the
  // params from the URL once consumed, re-arms it for the next click (even
  // one linking to the exact same day) instead of relying on a fresh mount.
  const search = useSearch();
  useEffect(() => {
    const params = new URLSearchParams(search);
    const notifAssignmentId = params.get("assignmentId");
    const notifProgramDayId = params.get("programDayId");
    const notifAthleteId = params.get("athleteId");
    if (notifAssignmentId && notifProgramDayId && notifAthleteId) {
      setEditing({
        assignmentId: Number(notifAssignmentId),
        programDayId: Number(notifProgramDayId),
        athleteId: Number(notifAthleteId),
        athleteName: params.get("athleteName") ?? "",
      });
      setLocation("/coach/calendar", { replace: true });
    }
  }, [search, setLocation]);

  const { data: entries = [], isLoading, isError, refetch } = useQuery<CalendarEntry[]>({
    queryKey: ["/api/coach/calendar", range.start, range.end, athleteId],
    queryFn: () => {
      const params = new URLSearchParams({ start: range.start, end: range.end });
      if (athleteId !== "all") params.set("athleteId", athleteId);
      return getJson(`/api/coach/calendar?${params.toString()}`);
    },
    enabled: Boolean(range.start && range.end),
    // 60s matches every other poll in the app -- refetchOnWindowFocus
    // already covers the common "came back to this tab" case.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  function openEntry(e: CalendarEntry) {
    setViewingDay(null);
    if (e.kind === "skill") {
      setViewingSkill({
        skillProgramId: e.programId,
        skillProgramDayId: e.programDayId,
        skillAssignmentId: e.assignmentId,
        athleteName: e.athleteName!,
      });
    } else if (e.isSelfAssigned) {
      // The coach's own lift, not a roster athlete's -- CoachDayEditDialog
      // is a prescribe/edit-the-athlete's-day editor (fetches roster-scoped
      // data like correctives history) that would 404 against the coach's
      // own id, since they're never a row on their own roster. Route to the
      // same workout-logging page /coach/my/assignments' entries are meant
      // to be logged from instead.
      setLocation(`/coach/my/day/${e.assignmentId}/${e.programDayId}/${e.date}`);
    } else {
      setEditing({
        programDayId: e.programDayId,
        assignmentId: e.assignmentId,
        athleteId: e.athleteId!,
        athleteName: e.athleteName!,
      });
    }
  }

  // The menu beside a workout and the "+" on a day (2026-12-29). An athlete's program goes through
  // the roster calendar routes; the coach's own lift through their own.
  const [assignOn, setAssignOn] = useState<string | null>(null);
  const { data: programs = [] } = useQuery<{ id: number; name: string }[]>({
    queryKey: ["/api/coach/programs"],
    enabled: assignOn !== null,
  });
  const actions = useCalendarActions({
    apiBase: "/api/coach",
    baseFor: (e) => (e.isSelfAssigned || !e.athleteId ? "/api/my/calendar" : `/api/coach/roster/${e.athleteId}/calendar`),
    canCreate: true,
    openWorkout: openEntry,
    addNote: eventsLayer.addOnDate,
    addProgram: (date) => setAssignOn(date),
  });

  return (
    <AppShell
      title={t("Calendar")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
        {eventsLayer.addButton}
        <Button variant="outline" size="sm" onClick={() => setSyncOpen(true)}>
          <CalendarDays className="h-4 w-4" />
          {t("Calendar Sync")}
        </Button>
        <Select value={athleteId} onValueChange={setAthleteId}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder={t("All athletes")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("All athletes")}</SelectItem>
            {roster.map((a) => (
              <SelectItem key={a.id} value={String(a.id)}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        </div>
      }
    >
      <CalendarView
        entries={entries}
        events={eventsLayer.events}
        onEventClick={eventsLayer.onEventClick}
        onRangeChange={(start, end) => setRange({ start, end })}
        onEntryClick={openEntry}
        onEntryMenu={actions.onEntryMenu}
        onAddOnDate={actions.onAddOnDate}
        onDayClick={(date, dayEntries) => setViewingDay({ date, entries: dayEntries })}
        singleDayContent={(date) => <CoachDayBriefing date={date} />}
      />

      {/* Scoped to what is on screen, because that is all this knows. It used to read "Nothing
          scheduled yet. Assign a program to an athlete" for ANY empty view -- so paging to next
          month, or filtering to one athlete who happens to have a quiet week, told a coach with
          a full roster that they had never scheduled anything. The call to action is still here,
          since an empty view is a fine moment to offer it; it is the claim that was wrong. */}
      {/* The athlete filter is built from the roster, so a failed roster read narrows this
          page to "All athletes" with no way to pick one -- worth saying rather than
          leaving a coach wondering where their athletes went. */}
      {rosterFailed && (
        <p className="mt-2 text-sm text-muted-foreground">
          {t("We couldn't load your roster, so the athlete filter is unavailable.")}
        </p>
      )}

      {isError && (
        <Card className="mt-6">
          <CardContent className="py-14">
            <ReadFailed what={t("this calendar")} onRetry={() => void refetch()} />
          </CardContent>
        </Card>
      )}

      {!isError && !isLoading && entries.length === 0 && eventsLayer.events.length === 0 && (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <CalendarDays className="h-8 w-8 text-muted-foreground" />
            <p className="text-muted-foreground">
              {athleteId === "all"
                ? t("Nothing scheduled in this view.")
                : t("Nothing scheduled for {name} in this view.", {
                    name: roster.find((a) => String(a.id) === athleteId)?.name ?? t("this athlete"),
                  })}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("Try another date range, or assign a program from Roster & Teams.")}
            </p>
          </CardContent>
        </Card>
      )}

      <CoachDayEditDialog
        programDayId={editing?.programDayId ?? null}
        assignmentId={editing?.assignmentId ?? null}
        athleteId={editing?.athleteId ?? null}
        athleteName={editing?.athleteName}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      />

      {viewingSkill && (
        <SkillDayViewDialog
          open
          onOpenChange={(open) => !open && setViewingSkill(null)}
          athleteName={viewingSkill.athleteName}
          source={{
            skillProgramId: viewingSkill.skillProgramId,
            skillProgramDayId: viewingSkill.skillProgramDayId,
          }}
          skillAssignmentId={viewingSkill.skillAssignmentId}
        />
      )}

      <CoachDayDetailDialog
        date={viewingDay?.date ?? null}
        entries={viewingDay?.entries ?? []}
        open={viewingDay !== null}
        onOpenChange={(open) => !open && setViewingDay(null)}
        onEntryClick={openEntry}
      />
      {eventsLayer.dialog}
      {actions.dialogs}
      <AssignProgramDialog
        open={assignOn !== null}
        onOpenChange={(open) => !open && setAssignOn(null)}
        roster={roster.map((a) => ({ ...a, email: "" }))}
        programs={programs}
        initialStartDate={assignOn ?? undefined}
        initialAthleteIds={athleteId !== "all" ? [Number(athleteId)] : []}
      />
      <CalendarLinkDialog open={syncOpen} onOpenChange={setSyncOpen} title={t("Calendar Sync")} fetchUrl="/api/coach/my/calendar-link" />
    </AppShell>
  );
}
