/**
 * "Add to my calendar" for a coach, an admin or a Free Agent training themselves (2026-11-22): the
 * start date, plus the same Season setup step Assign Program has (shared/season-plan.ts). Posts to
 * /api/my/season-assignments, which makes each assignment through the same storage call the old
 * self-assign routes used.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SeasonSetupStep, useSeasonSetup } from "@/components/season-setup-step";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { useT } from "@/i18n";
import {
  RepeatSchedulePicker,
  namedWeekdays,
  type PickerDay,
  type RepeatChoice,
} from "@/components/repeat-schedule-picker";
import { addDaysIso } from "@shared/weekday-schedule";

const DAYS_PER_WEEK = 7;
const MIN_REPEAT_WEEKS = 4;

export function SelfSeasonAssignDialog({
  programId,
  programIds,
  onClose,
  apiBase,
  initialDate,
}: {
  programId: number | null;
  /** Every program on the list, so the season plan can offer the tagged ones. */
  programIds: number[];
  onClose: () => void;
  /** "/api/coach", "/api/admin" or "/api/athlete": where the program's day list is read. */
  apiBase: string;
  /** The day the program starts on: today, or the day a calendar "+" was tapped on. */
  initialDate?: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const open = programId !== null;
  const [startDate, setStartDate] = useState(() => initialDate ?? todayIso());
  const [repeat, setRepeat] = useState<RepeatChoice>({ weekdays: [], endDate: null });
  const [repeatTouched, setRepeatTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setStartDate(initialDate ?? todayIso());
      setRepeatTouched(false);
    }
  }, [open, initialDate]);

  const schedule = useQuery<PickerDay[]>({
    queryKey: [`${apiBase}/programs`, programId, "schedule", startDate],
    queryFn: async () => {
      const params = new URLSearchParams({ startDate });
      const res = await apiRequest("GET", `${apiBase}/programs/${programId}/schedule?${params.toString()}`);
      return res.json();
    },
    enabled: open && programId !== null && !!startDate,
  });
  const days = schedule.data ?? [];
  // The Repeat chips start on the weekdays the program's own day titles name, until changed.
  useEffect(() => {
    if (repeatTouched || days.length === 0) return;
    const named = namedWeekdays(days);
    const weeks = Math.max(MIN_REPEAT_WEEKS, ...days.map((d) => d.weekNumber));
    setRepeat(named.length > 0 ? { weekdays: named, endDate: addDaysIso(startDate, weeks * DAYS_PER_WEEK - 1) } : { weekdays: [], endDate: null });
  }, [days, repeatTouched, startDate]);
  const repeatToSend = repeat.weekdays.length > 0 && repeat.endDate ? { weekdays: repeat.weekdays, endDate: repeat.endDate } : null;

  const setup = useSeasonSetup({
    open,
    mode: "self",
    primaryProgramId: programId,
    programIds,
    athleteIds: [],
    startDate,
    durationWeeks: 1,
    repeat: repeatToSend,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const r = setup.request;
      const res = await apiRequest("POST", "/api/my/season-assignments", {
        programs: r.programs,
        position: r.ownPosition,
        firstGameDate: r.firstGameDate,
        lastGameDate: r.lastGameDate,
      });
      return res.json() as Promise<{ created: { id: number }[] }>;
    },
    onSuccess: (result) => {
      // The calendar this lands on lives under a different path for each caller; invalidating all
      // three is harmless for whichever has no observers.
      qc.invalidateQueries({ queryKey: ["/api/admin/my/calendar"] });
      qc.invalidateQueries({ queryKey: ["/api/coach/my/calendar"] });
      qc.invalidateQueries({ queryKey: ["/api/athlete/calendar"] });
      toast.success(result.created.length > 1 ? t("Added {count} programs to your calendar", { count: result.created.length }) : t("Added to your calendar"));
      onClose();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not add to your calendar")),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Add to My Calendar")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
          className="min-w-0 space-y-4"
        >
          {!setup.planOn &&
            (schedule.isError ? (
              <p className="text-sm text-destructive">{t("Couldn't load this program's days. Try again.")}</p>
            ) : (
              <RepeatSchedulePicker
                days={days}
                startDate={startDate}
                onStartDate={setStartDate}
                choice={repeat}
                onChoice={(next) => {
                  setRepeatTouched(true);
                  setRepeat(next);
                }}
              />
            ))}
          <SeasonSetupStep setup={setup} />
          {setup.blockReason && (
            <p className="text-xs text-muted-foreground" data-testid="text-season-block-reason">
              {t(setup.blockReason)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={
                mutation.isPending ||
                !!setup.blockReason ||
                setup.request.programs.length === 0 ||
                (!setup.planOn && repeat.weekdays.length > 0 && !repeat.endDate)
              }
            >
              {mutation.isPending ? t("Adding…") : t("Add to Calendar")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
