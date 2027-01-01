import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format, parseISO } from "date-fns";
import { CalendarPlus, Save, Shuffle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { programPageFor } from "@/lib/workout-picker-api";
import { useT } from "@/i18n";
import { estimateMinutes, sectionOf, type PickerChoices, type PreparedExercise } from "@shared/workout-picker";
import { DEFAULT_WEEK_DAYS, PICKER_WEEK_DAYS, buildWeek, weekDates, weekName } from "@shared/workout-picker-week";

/**
 * A WEEK FROM THE WORKOUT PICKER (2027-01-01): pick how many days, see each day's session, shuffle
 * any one of them, then put the week on the calendar or save it as a program. Each day is the
 * same session the picker builds for one workout; to change a lift, open the saved program.
 */

const ISO_DAY = "yyyy-MM-dd";
const DAY_DATE_FORMAT = "EEE, MMM d";
const AROUND_THE_LIFTS = new Set(["warm", "fin"]);

type SavedWeek = { programId: number; dayPaths: string[] };

export function WorkoutPickerWeek({ lib, recent, choices, api, role }: { lib: readonly PreparedExercise[]; recent: ReadonlySet<string>; choices: PickerChoices; api: string; role: string | undefined }) {
  const t = useT();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const today = format(new Date(), ISO_DAY);
  const [days, setDays] = useState(DEFAULT_WEEK_DAYS);
  const [start, setStart] = useState(today);
  const [shuffles, setShuffles] = useState<number[]>([]);

  const week = useMemo(() => buildWeek(lib, choices, days, { recentBases: recent }, shuffles), [lib, choices, days, recent, shuffles]);
  const dates = useMemo(() => weekDates(start || today, days), [start, today, days]);
  const shuffleDay = (at: number) => setShuffles(week.map((_, i) => (shuffles[i] ?? 0) + (i === at ? 1 : 0)));

  const save = useMutation({
    mutationFn: async (onCalendar: boolean) => {
      const body = {
        name: weekName(choices, days),
        choices,
        days: week.map((d, i) => ({
          name: d.name,
          items: d.workout.items.map((it) => ({ exerciseId: it.e.id, role: it.role, sets: it.sets, reps: it.reps.trim() || "10", rest: it.rest, note: it.notes.join(". ") })),
          ...(onCalendar ? { date: dates[i] } : {}),
        })),
      };
      const res = await apiRequest("POST", `${api}/weeks`, body);
      return { saved: (await res.json()) as SavedWeek, onCalendar };
    },
    onSuccess: ({ saved, onCalendar }) => {
      void qc.invalidateQueries();
      const open = { action: { label: t("Open"), onClick: () => navigate(programPageFor(role, saved.programId)) } };
      toast.success(onCalendar ? t("The week is on your calendar") : t("Saved to your programs"), open);
    },
    onError: (err) => toast.error(err instanceof Error && err.message ? err.message : t("Couldn't save that week, try again")),
  });

  const empty = week.some((d) => d.workout.items.length === 0);

  return (
    <div className="mt-4 space-y-4" data-testid="picker-week">
      <Card>
        <CardContent className="space-y-3 pt-5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Days a week")}>
            <span className="text-sm text-muted-foreground">{t("Days a week")}</span>
            {PICKER_WEEK_DAYS.map((n) => (
              <Button key={n} type="button" size="sm" variant={days === n ? "secondary" : "outline"} aria-pressed={days === n} onClick={() => setDays(n)} data-testid={`picker-week-days-${n}`}>
                {n}
              </Button>
            ))}
          </div>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            {t("Starts on")}
            <Input type="date" className="w-auto" value={start} min={today} onChange={(ev) => setStart(ev.target.value)} />
          </label>
        </CardContent>
      </Card>

      {week.map((day, at) => (
        <Card key={day.name} data-testid="picker-week-day">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">{day.name}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {dates[at] ? format(parseISO(dates[at]), DAY_DATE_FORMAT) : ""} · {t("About {minutes} minutes", { minutes: estimateMinutes(day.workout.items) })}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => shuffleDay(at)} data-testid="picker-week-shuffle">
              <Shuffle className="h-4 w-4" />
              {t("Shuffle")}
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="text-sm">
              {day.workout.items
                .filter((it) => !AROUND_THE_LIFTS.has(sectionOf(it.role)))
                .map((it) => (
                  <li key={it.key}>
                    {t.exercise(it.e.name)}
                    <span className="text-muted-foreground">{` · ${it.sets} × ${it.reps}`}</span>
                  </li>
                ))}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">{t("Plus a warm-up, and a finisher when the time allows.")}</p>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardContent className="space-y-3 pt-5">
          <Button type="button" className="w-full" disabled={empty || save.isPending} onClick={() => save.mutate(true)} data-testid="picker-week-calendar">
            <CalendarPlus className="h-4 w-4" />
            {t("Add this week to my calendar")}
          </Button>
          <Button type="button" variant="outline" className="w-full" disabled={empty || save.isPending} onClick={() => save.mutate(false)} data-testid="picker-week-save">
            <Save className="h-4 w-4" />
            {t("Save as a program")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("It is saved as one program of yours. Open it there to change a lift, or repeat it on your calendar.")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
