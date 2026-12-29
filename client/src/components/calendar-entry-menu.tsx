/* THE CALENDAR'S THREE-LINE MENU AND ITS "+" (2026-12-29). Scott: "a 3 line button that gives us
 * options, what should our options be? Change day, repeat ... then give me another button to
 * delete", and "I should be able to quick add from my calendar, click add program and then select
 * program". Agreed list: Open workout, Change day, Repeat, Skip a week, Swap program, Copy this
 * week, Delete (this day / this and after / the whole program). A logged workout never moves and
 * is never deleted; the server refuses it in a sentence.
 *
 * `base` is where the calendar actions live: "/api/my/calendar" on the reader's own calendar,
 * "/api/coach/roster/<athleteId>/calendar" on a roster athlete's. */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format, parseISO, startOfWeek } from "date-fns";
import {
  ArrowRightLeft,
  CalendarClock,
  CalendarPlus,
  Copy,
  Dumbbell,
  ExternalLink,
  Plane,
  Repeat,
  SkipForward,
  Trash2,
  Trophy,
  BedDouble,
  NotebookPen,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, getJson, type ApiError } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { useT } from "@/i18n";
import type { CalendarEntry } from "@/components/calendar-view";
import { MiniMonth, RepeatChips, type RepeatChoice } from "@/components/repeat-schedule-picker";
import type { CalendarEventLabel } from "@shared/calendar-events";
import { SelfSeasonAssignDialog } from "@/components/self-season-assign-dialog";

type OwnCalendarDay = { programDayId: number; calendarWeekNumber: number; date: string; isRestDay: boolean; logged: boolean };
type OwnCalendarProgram = { kind: "exercise" | "skill"; assignmentId: number; programName: string; upcoming: OwnCalendarDay[] };
type View = "menu" | "change" | "repeat" | "skip" | "copy" | "swap" | "delete";

/** Every calendar the app draws, so a change shows wherever the reader looks next. */
export function invalidateCalendars(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("calendar") });
}

/** The Sunday the calendar's week starts on, for "this week" (the calendar's own weeks start Sunday). */
function weekStartOf(date: string): string {
  return format(startOfWeek(parseISO(date), { weekStartsOn: 0 }), "yyyy-MM-dd");
}

function CalendarEntryMenu({
  entry,
  onClose,
  base,
  apiBase,
  onOpenWorkout,
  canCreate,
}: {
  entry: CalendarEntry | null;
  onClose: () => void;
  base: string;
  /** "/api/coach", "/api/admin" or "/api/athlete": where the programs to swap to are listed. */
  apiBase: string;
  onOpenWorkout: (entry: CalendarEntry) => void;
  /** Swap and Copy make a new assignment: never for a coached athlete on their own calendar. */
  canCreate: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const open = entry !== null;
  const [view, setView] = useState<View>("menu");
  const [choice, setChoice] = useState<RepeatChoice>({ weekdays: [], endDate: null });
  const [swapTo, setSwapTo] = useState("");
  const close = () => {
    setView("menu");
    setSwapTo("");
    onClose();
  };

  const programs = useQuery<OwnCalendarProgram[]>({
    queryKey: [`${base}/programs`, todayIso()],
    queryFn: () => getJson(`${base}/programs?today=${todayIso()}`),
    enabled: open,
  });
  const thisProgram = programs.data?.find((p) => p.assignmentId === entry?.assignmentId && p.kind === entry?.kind);
  /** Where the program sits now: its weekdays and its last day, to start Repeat and Swap from. */
  const current = useMemo<RepeatChoice>(() => {
    const days = (thisProgram?.upcoming ?? []).filter((d) => !d.isRestDay);
    if (days.length === 0) return { weekdays: [], endDate: null };
    const weekdays = Array.from(new Set(days.map((d) => parseISO(d.date).getDay()))).sort((a, b) => a - b);
    return { weekdays, endDate: days[days.length - 1]!.date };
  }, [thisProgram]);

  const swapList = useQuery<{ id: number; name: string }[]>({
    queryKey: [`${apiBase}/programs`],
    enabled: open && view === "swap",
  });

  const act = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: Record<string, unknown> }) => {
      const res = await apiRequest("POST", `${base}/${path}`, body);
      return res.json();
    },
    onSuccess: () => {
      invalidateCalendars(qc);
      toast.success(t("Calendar updated"));
      close();
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not change the calendar")),
  });

  if (!entry) return null;
  const occurrence = {
    kind: entry.kind,
    assignmentId: entry.assignmentId,
    programDayId: entry.programDayId,
    calendarWeekNumber: entry.calendarWeekNumber ?? 1,
  };
  const startEditing = (next: View) => {
    setChoice(current);
    setView(next);
  };
  const dateText = t.date(parseISO(entry.date), { weekday: "long", month: "short", day: "numeric" });
  const busy = act.isPending;
  const weekText = t.date(parseISO(weekStartOf(entry.date)), { month: "short", day: "numeric" });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{entry.title}</DialogTitle>
          <DialogDescription>
            {entry.programName} · {dateText}
            {entry.athleteName ? ` · ${entry.athleteName}` : ""}
          </DialogDescription>
        </DialogHeader>

        {view === "menu" && (
          <div className="grid gap-1.5" data-testid="calendar-entry-menu">
            <MenuItem icon={<ExternalLink />} label={t("Open workout")} onClick={() => onOpenWorkout(entry)} />
            <MenuItem icon={<CalendarClock />} label={t("Change day")} onClick={() => setView("change")} disabled={entry.completed} />
            <MenuItem icon={<Repeat />} label={t("Repeat")} onClick={() => startEditing("repeat")} />
            <MenuItem icon={<SkipForward />} label={t("Skip a week")} onClick={() => setView("skip")} />
            {canCreate && entry.kind === "exercise" && (
              <MenuItem icon={<ArrowRightLeft />} label={t("Swap program from this day on")} onClick={() => startEditing("swap")} />
            )}
            {canCreate && <MenuItem icon={<Copy />} label={t("Copy this week to next week")} onClick={() => setView("copy")} />}
            <MenuItem icon={<Trash2 />} label={t("Delete")} onClick={() => setView("delete")} destructive />
          </div>
        )}

        {view === "change" && (
          <div className="space-y-2">
            <Label>{t("Move this day to:")}</Label>
            <MiniMonth
              initialMonth={entry.date}
              marks={new Map([[entry.date, [entry.title]]])}
              selected={entry.date}
              testId="calendar-change-day"
              onPick={(toDate) => act.mutate({ path: "move-day", body: { ...occurrence, toDate } })}
            />
            <p className="text-xs text-muted-foreground">{t("Only this day moves. A day with a workout logged stays where it was done.")}</p>
          </div>
        )}

        {(view === "repeat" || view === "swap") && (
          <div className="space-y-3">
            {view === "swap" && (
              <div className="space-y-1.5">
                <Label>{t("Program from this day on")}</Label>
                <Select value={swapTo} onValueChange={setSwapTo}>
                  <SelectTrigger data-testid="select-swap-program">
                    <SelectValue placeholder={t("Select a program")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(swapList.data ?? []).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {swapList.isError && <p className="text-xs text-destructive">{t("Couldn't load your programs. Try again.")}</p>}
              </div>
            )}
            <RepeatChips choice={choice} onChoice={setChoice} firstDay={entry.date} />
            <p className="text-xs text-muted-foreground">
              {view === "repeat"
                ? t("From this day on, the program lands on these days until the end date. Days already logged stay put.")
                : t("Days already logged stay with the old program.")}
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setView("menu")}>
                {t("Back")}
              </Button>
              <Button
                type="button"
                data-testid="button-save-repeat"
                disabled={busy || choice.weekdays.length === 0 || !choice.endDate || (view === "swap" && !swapTo)}
                onClick={() =>
                  view === "repeat"
                    ? act.mutate({
                        path: "repeat",
                        body: { kind: entry.kind, assignmentId: entry.assignmentId, weekdays: choice.weekdays, endDate: choice.endDate, from: entry.date, today: todayIso() },
                      })
                    : act.mutate({
                        path: "swap-program",
                        body: {
                          assignmentId: entry.assignmentId,
                          programDayId: entry.programDayId,
                          calendarWeekNumber: occurrence.calendarWeekNumber,
                          newProgramId: Number(swapTo),
                          weekdays: choice.weekdays,
                          endDate: choice.endDate,
                          today: todayIso(),
                        },
                      })
                }
              >
                {t("Save")}
              </Button>
            </DialogFooter>
          </div>
        )}

        {(view === "skip" || view === "copy") && (
          <div className="space-y-3">
            <p className="text-sm">
              {view === "skip"
                ? t("Move every day of {program} from the week of {week} on, one week later? The program ends a week later.", { program: entry.programName, week: weekText })
                : t("Copy the week of {week} of {program} to the week after?", { program: entry.programName, week: weekText })}
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setView("menu")}>
                {t("Back")}
              </Button>
              <Button
                type="button"
                data-testid="button-confirm-week"
                disabled={busy}
                onClick={() =>
                  act.mutate({
                    path: view === "skip" ? "skip-week" : "copy-week",
                    body: { kind: entry.kind, assignmentId: entry.assignmentId, weekStart: weekStartOf(entry.date) },
                  })
                }
              >
                {view === "skip" ? t("Skip a week") : t("Copy week")}
              </Button>
            </DialogFooter>
          </div>
        )}

        {view === "delete" && (
          <div className="grid gap-1.5">
            <p className="text-sm text-muted-foreground">{t("Workouts already logged are always kept.")}</p>
            <MenuItem
              icon={<Trash2 />}
              label={t("This day only")}
              disabled={busy || entry.completed}
              onClick={() => act.mutate({ path: "delete-days", body: { ...occurrence, reach: "day", today: todayIso() } })}
            />
            <MenuItem
              icon={<Trash2 />}
              label={t("This day and every day after")}
              disabled={busy}
              onClick={() => act.mutate({ path: "delete-days", body: { ...occurrence, reach: "after", today: todayIso() } })}
            />
            <MenuItem
              icon={<Trash2 />}
              label={t("The whole program")}
              disabled={busy}
              destructive
              onClick={() => act.mutate({ path: "delete-days", body: { ...occurrence, reach: "all", today: todayIso() } })}
            />
            <Button type="button" variant="ghost" onClick={() => setView("menu")}>
              {t("Back")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  disabled,
  destructive,
}: {
  icon: React.ReactElement;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        "flex w-full items-center gap-3 rounded-md border border-border px-3 py-2.5 text-left text-sm font-semibold transition-colors hover:bg-surface-elevated disabled:opacity-50 [&>svg]:h-4 [&>svg]:w-4 " +
        (destructive ? "text-destructive" : "")
      }
    >
      {icon}
      {label}
    </button>
  );
}

/** The "+" on a calendar day: add a program starting that day, or a note (game, rest, travel). */
function CalendarAddSheet({
  date,
  onClose,
  onAddProgram,
  onAddNote,
}: {
  date: string | null;
  onClose: () => void;
  /** Absent when this calendar cannot take a program (a coached athlete's own calendar). */
  onAddProgram?: (date: string) => void;
  onAddNote: (date: string, label: CalendarEventLabel) => void;
}) {
  const t = useT();
  if (!date) return null;
  const pick = (fn: () => void) => {
    onClose();
    fn();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.date(parseISO(date), { weekday: "long", month: "long", day: "numeric" })}</DialogTitle>
          <DialogDescription>{t("What do you want to add to this day?")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5" data-testid="calendar-add-sheet">
          {onAddProgram && <MenuItem icon={<Dumbbell />} label={t("Add a program")} onClick={() => pick(() => onAddProgram(date))} />}
          <MenuItem icon={<Trophy />} label={t("Game")} onClick={() => pick(() => onAddNote(date, "game"))} />
          <MenuItem icon={<BedDouble />} label={t("Rest day")} onClick={() => pick(() => onAddNote(date, "rest"))} />
          <MenuItem icon={<Plane />} label={t("Travel")} onClick={() => pick(() => onAddNote(date, "travel"))} />
          <MenuItem icon={<NotebookPen />} label={t("Other note or event")} onClick={() => pick(() => onAddNote(date, "other"))} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A small picker for which program a "+" adds, before the Add to my calendar dialog opens. */
function PickProgramDialog({
  open,
  apiBase,
  onPick,
  onClose,
}: {
  open: boolean;
  apiBase: string;
  onPick: (programId: number, programIds: number[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState("");
  const list = useQuery<{ id: number; name: string }[]>({ queryKey: [`${apiBase}/programs`], enabled: open });
  if (!open) return null;
  const ids = (list.data ?? []).map((p) => p.id);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5" />
            {t("Add a program")}
          </DialogTitle>
        </DialogHeader>
        {list.isError ? (
          <p className="text-sm text-destructive">{t("Couldn't load your programs. Try again.")}</p>
        ) : (
          <Select value={picked} onValueChange={setPicked}>
            <SelectTrigger data-testid="select-add-program">
              <SelectValue placeholder={t("Select a program")} />
            </SelectTrigger>
            <SelectContent>
              {(list.data ?? []).map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="button" disabled={!picked} data-testid="button-pick-program" onClick={() => onPick(Number(picked), ids)}>
            {t("Next")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Everything a calendar page needs for the menu and the "+": the two callbacks for CalendarView
 * and the dialogs to render. */
export function useCalendarActions({
  apiBase,
  baseFor,
  canCreate,
  openWorkout,
  addNote,
  addProgram,
}: {
  apiBase: string;
  /** Where a given entry's calendar actions go. */
  baseFor: (entry: CalendarEntry) => string;
  canCreate: boolean;
  openWorkout: (entry: CalendarEntry) => void;
  addNote: (date: string, label: CalendarEventLabel) => void;
  /** In place of "pick a program, then Add to my calendar" (the coach's roster calendar assigns). */
  addProgram?: (date: string) => void;
}) {
  const [menuEntry, setMenuEntry] = useState<CalendarEntry | null>(null);
  const [addDate, setAddDate] = useState<string | null>(null);
  const [pickDate, setPickDate] = useState<string | null>(null);
  const [selfAssign, setSelfAssign] = useState<{ programId: number; programIds: number[]; date: string } | null>(null);
  const addProgramFn = addProgram ?? (canCreate ? (date: string) => setPickDate(date) : undefined);
  return {
    onEntryMenu: setMenuEntry,
    onAddOnDate: setAddDate,
    dialogs: (
      <>
        <CalendarEntryMenu
          entry={menuEntry}
          onClose={() => setMenuEntry(null)}
          base={menuEntry ? baseFor(menuEntry) : ""}
          apiBase={apiBase}
          canCreate={canCreate}
          onOpenWorkout={(e) => {
            setMenuEntry(null);
            openWorkout(e);
          }}
        />
        <CalendarAddSheet date={addDate} onClose={() => setAddDate(null)} onAddProgram={addProgramFn} onAddNote={addNote} />
        <PickProgramDialog
          open={pickDate !== null}
          apiBase={apiBase}
          onClose={() => setPickDate(null)}
          onPick={(programId, programIds) => {
            if (pickDate) setSelfAssign({ programId, programIds, date: pickDate });
            setPickDate(null);
          }}
        />
        {selfAssign && (
          <SelfSeasonAssignDialog
            programId={selfAssign.programId}
            programIds={selfAssign.programIds}
            apiBase={apiBase}
            initialDate={selfAssign.date}
            onClose={() => setSelfAssign(null)}
          />
        )}
      </>
    ),
  };
}
