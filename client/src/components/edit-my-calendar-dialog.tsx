import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ReadFailed } from "@/components/read-failed";
import { ApiError, apiRequest, getJson, queryClient } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { CheckCircle2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/i18n";

/** CHANGE OR REMOVE WHAT YOU PUT ON YOUR OWN CALENDAR (2026-12-10).
 *
 * Scott: "we have the option to add things to our calendar, but no option to once something is
 * on our calendar, to remove it or change days." One dialog for the athlete's, the coach's and
 * the admin's own calendar: every program they added themselves, each upcoming day with a date
 * box (changing it moves that one day and saves at once), and Remove from calendar.
 *
 * A program a coach assigned is not listed: it is the coach's to change. A logged day shows a
 * tick and no date box, because it stays on the day it was done. Rules are on the server
 * (server/own-calendar.ts); this file only draws them. */

type OwnDay = {
  programDayId: number;
  calendarWeekNumber: number;
  date: string;
  title: string;
  isRestDay: boolean;
  logged: boolean;
  hiddenBy: string | null;
};

type OwnProgram = {
  kind: "exercise" | "skill";
  assignmentId: number;
  programName: string;
  loggedDays: number;
  upcoming: OwnDay[];
};

type RemoveResult = { outcome: "deleted" } | { outcome: "ended"; endedOn: string; keptLoggedDays: number };

const PROGRAMS_KEY = "/api/my/calendar/programs";
/** How many upcoming days show before "Show all". */
const DAYS_SHOWN = 7;

const programKey = (p: OwnProgram) => `${p.kind}-${p.assignmentId}`;

/** Every calendar and day read is keyed by a URL that names a calendar, a day or an assignment. */
function refreshCalendars() {
  void queryClient.invalidateQueries({
    predicate: (q) => {
      const head = q.queryKey[0];
      return typeof head === "string" && (head.includes("calendar") || head.includes("/day") || head.includes("assignments"));
    },
  });
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.message ? err.message : fallback;
}

export function EditMyCalendarDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const today = todayIso();
  const { data, isLoading, isError, refetch } = useQuery<OwnProgram[]>({
    queryKey: [PROGRAMS_KEY, today],
    queryFn: () => getJson(`${PROGRAMS_KEY}?today=${today}`),
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Edit schedule")}</DialogTitle>
          <DialogDescription>
            {t("Move a day to another date, or take a program you added off your calendar.")}
          </DialogDescription>
        </DialogHeader>
        <ProgramList programs={data} isLoading={isLoading} isError={isError} onRetry={() => void refetch()} today={today} />
      </DialogContent>
    </Dialog>
  );
}

function ProgramList({
  programs,
  isLoading,
  isError,
  onRetry,
  today,
}: {
  programs: OwnProgram[] | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  today: string;
}) {
  const t = useT();
  if (isLoading) return <div className="h-24 animate-pulse rounded-md bg-surface" />;
  if (isError) return <ReadFailed what={t("your programs")} onRetry={onRetry} />;
  if (!programs?.length) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        {t("Nothing you added is coming up. Programs a coach assigned are changed by the coach.")}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {programs.map((p) => (
        <ProgramCard key={programKey(p)} program={p} today={today} />
      ))}
    </div>
  );
}

function ProgramCard({ program, today }: { program: OwnProgram; today: string }) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const days = showAll ? program.upcoming : program.upcoming.slice(0, DAYS_SHOWN);
  const hidden = program.upcoming.length - days.length;

  const remove = useMutation({
    mutationFn: async (): Promise<RemoveResult> => {
      const res = await apiRequest("POST", "/api/my/calendar/remove-program", {
        kind: program.kind,
        assignmentId: program.assignmentId,
        today,
      });
      return res.json();
    },
    onSuccess: (result) => {
      toast.success(
        result.outcome === "ended"
          ? t("Removed from your calendar. The days you logged are kept.")
          : t("Removed from your calendar."),
      );
      refreshCalendars();
    },
    onError: (err) => toast.error(messageOf(err, t("Couldn't remove that program. Try again."))),
  });

  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-sm font-semibold">{program.programName}</p>
      <div className="mt-2 space-y-1.5">
        {days.map((d) => (
          <DayRow key={`${d.programDayId}-${d.calendarWeekNumber}`} program={program} day={d} />
        ))}
      </div>
      {hidden > 0 && (
        <Button variant="ghost" size="sm" className="mt-1 px-0" onClick={() => setShowAll(true)}>
          {t.plural(hidden, "Show {count} more day", "Show {count} more days")}
        </Button>
      )}
      <div className="mt-3 border-t border-border pt-3">
        {confirming ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {program.loggedDays > 0
                ? t("This takes every day that is left off your calendar. The days you already logged stay, with their numbers.")
                : t("This takes the whole program off your calendar. You can add it again from your library.")}
            </p>
            <div className="flex gap-2">
              <Button variant="destructive" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
                {t("Remove")}
              </Button>
              <Button variant="outline" size="sm" disabled={remove.isPending} onClick={() => setConfirming(false)}>
                {t("Keep it")}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            <Trash2 className="h-4 w-4" />
            {t("Remove from calendar")}
          </Button>
        )}
      </div>
    </div>
  );
}

function DayRow({ program, day }: { program: OwnProgram; day: OwnDay }) {
  const t = useT();
  const move = useMutation({
    mutationFn: async (toDate: string) => {
      await apiRequest("POST", "/api/my/calendar/move-day", {
        kind: program.kind,
        assignmentId: program.assignmentId,
        programDayId: day.programDayId,
        calendarWeekNumber: day.calendarWeekNumber,
        toDate,
      });
      return toDate;
    },
    onSuccess: (toDate) => {
      toast.success(
        t("{title} moved to {date}.", {
          title: day.title,
          date: t.date(parseISO(toDate), { weekday: "short", month: "short", day: "numeric" }),
        }),
      );
      refreshCalendars();
    },
    onError: (err) => toast.error(messageOf(err, t("Couldn't move that day. Try again."))),
  });

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="truncate text-sm">{day.isRestDay ? t("Rest day") : day.title}</p>
        <p className="text-xs text-muted-foreground">
          {t.date(parseISO(day.date), { weekday: "short", month: "short", day: "numeric" })}
        </p>
        {day.hiddenBy && (
          <p className="text-xs text-amber-500">
            {t("Not showing: {name} is on this date. Move it to a free day.", { name: day.hiddenBy })}
          </p>
        )}
      </div>
      {day.logged ? (
        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-success" />
          {t("Logged")}
        </span>
      ) : (
        <Input
          type="date"
          aria-label={t("New date for {title}", { title: day.title })}
          className="w-40 shrink-0"
          value={day.date}
          disabled={move.isPending}
          onChange={(e) => {
            const next = e.target.value;
            if (next && next !== day.date) move.mutate(next);
          }}
        />
      )}
    </div>
  );
}
