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

/** The reader's own calendar, or (a coach) one roster athlete's. */
const OWN_BASE = "/api/my/calendar";
const baseFor = (athleteId: number | undefined) => (athleteId == null ? OWN_BASE : `/api/coach/roster/${athleteId}/calendar`);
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

export function EditMyCalendarDialog({
  open,
  onOpenChange,
  athlete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A coach changing a roster athlete's calendar. Left out, the reader changes their own. */
  athlete?: { id: number; name: string };
}) {
  const t = useT();
  const today = todayIso();
  const base = baseFor(athlete?.id);
  const { data, isLoading, isError, refetch } = useQuery<OwnProgram[]>({
    queryKey: [`${base}/programs`, today],
    queryFn: () => getJson(`${base}/programs?today=${today}`),
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{athlete ? t("{name}'s schedule", { name: athlete.name }) : t("Edit schedule")}</DialogTitle>
          <DialogDescription>
            {athlete
              ? t("Move a day to another date, or take a program your staff assigned off this athlete's calendar. They are told what changed.")
              : t("Move a day to another date, or take a program you added off your calendar.")}
          </DialogDescription>
        </DialogHeader>
        <ProgramList programs={data} isLoading={isLoading} isError={isError} onRetry={() => void refetch()} today={today} base={base} forAthlete={athlete != null} />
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
  base,
  forAthlete,
}: {
  programs: OwnProgram[] | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  today: string;
  base: string;
  forAthlete: boolean;
}) {
  const t = useT();
  if (isLoading) return <div className="h-24 animate-pulse rounded-md bg-surface" />;
  if (isError) return <ReadFailed what={forAthlete ? t("this athlete's programs") : t("your programs")} onRetry={onRetry} />;
  if (!programs?.length) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        {forAthlete
          ? t("Nothing your staff assigned is coming up for this athlete. A program they added themselves is theirs to change.")
          : t("Nothing you added is coming up. Programs a coach assigned are changed by the coach.")}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {programs.map((p) => (
        <ProgramCard key={programKey(p)} program={p} today={today} base={base} forAthlete={forAthlete} />
      ))}
    </div>
  );
}

function ProgramCard({
  program,
  today,
  base,
  forAthlete,
}: {
  program: OwnProgram;
  today: string;
  base: string;
  forAthlete: boolean;
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const days = showAll ? program.upcoming : program.upcoming.slice(0, DAYS_SHOWN);
  const hidden = program.upcoming.length - days.length;

  const remove = useMutation({
    mutationFn: async (): Promise<RemoveResult> => {
      const res = await apiRequest("POST", `${base}/remove-program`, {
        kind: program.kind,
        assignmentId: program.assignmentId,
        today,
      });
      return res.json();
    },
    onSuccess: (result) => {
      toast.success(
        result.outcome === "ended" ? t("Removed from the calendar. The logged days are kept.") : t("Removed from the calendar."),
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
          <DayRow key={`${d.programDayId}-${d.calendarWeekNumber}`} program={program} day={d} base={base} />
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
              {removeWarning(t, program.loggedDays > 0, forAthlete)}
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

/** What Remove does, said for whose calendar it is and whether anything was logged. */
function removeWarning(t: ReturnType<typeof useT>, hasLoggedDays: boolean, forAthlete: boolean): string {
  if (hasLoggedDays) {
    return forAthlete
      ? t("This takes every day that is left off this athlete's calendar. The days they already logged stay, with their numbers.")
      : t("This takes every day that is left off your calendar. The days you already logged stay, with their numbers.");
  }
  return forAthlete
    ? t("This takes the whole program off this athlete's calendar. You can assign it again.")
    : t("This takes the whole program off your calendar. You can add it again from your library.");
}

function DayRow({ program, day, base }: { program: OwnProgram; day: OwnDay; base: string }) {
  const t = useT();
  const move = useMutation({
    mutationFn: async (toDate: string) => {
      await apiRequest("POST", `${base}/move-day`, {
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
