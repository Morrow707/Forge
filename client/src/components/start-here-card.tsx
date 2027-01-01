import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Compass, Shuffle, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { apiRequest } from "@/lib/queryClient";
import { pickerApiFor, usePickerProfile } from "@/lib/workout-picker-api";
import { useT } from "@/i18n";
import { nextProgramAfter, startHerePrograms } from "@shared/program-level";
import { workoutOfTheDay } from "@shared/workout-picker-week";
import { todayIso } from "@/lib/local-date";
import { getJson } from "@/lib/queryClient";
import { PICKER_GOALS, PICKER_LEVELS, PICKER_LEVEL_NAME, choicesToQuery, type PickerGoalId, type PickerLevel } from "@shared/workout-picker";

/**
 * "START HERE" ON THE PROGRAMS PAGE (2027-01-01). Scott: "if someone's a beginner how do they know
 * to do beginner workouts?" It asks the person's level and goal once (the same two the Workout
 * Picker keeps), then names up to three programs from their own list. Drawn only for somebody who
 * plans their own training: a coached athlete's coach sets theirs.
 */

/** What each level means in a sentence, in the order of PICKER_LEVELS. */
const LEVEL_MEANS = ["New to lifting, or back after a long break", "Lifting steadily for six months or more", "Years of steady training"];

/** A program with this many workouts left, or fewer, is nearly done. */
const NEARLY_DONE = 3;
type CalendarProgram = { kind: string; programName: string; upcoming: { isRestDay: boolean; logged: boolean }[] };
type Listed = { id: number; name: string; isForgeOfficial?: boolean };

export function StartHereCard({ role, programs, onOpen, onPicker }: { role: string; programs: Listed[]; onOpen: (programId: number) => void; onPicker: ((query?: string) => void) | null }) {
  const t = useT();
  const qc = useQueryClient();
  const { data: profile } = usePickerProfile(role);
  const [asking, setAsking] = useState(false);
  const [level, setLevel] = useState<PickerLevel | null>(null);
  const [goal, setGoal] = useState<PickerGoalId | null>(null);
  const [saving, setSaving] = useState(false);
  const today = todayIso();
  // The person's own calendar, to notice a program that is nearly finished. A failed read only
  // means no "what's next" line.
  const calendarUrl = `/api/my/calendar/programs?today=${today}`;
  const { data: onCalendar } = useQuery<CalendarProgram[]>({ queryKey: [calendarUrl], queryFn: () => getJson(calendarUrl) });

  if (!profile?.allowed) return null;
  const api = pickerApiFor(role);
  const chosenLevel = level ?? profile.choices.level;
  const chosenGoal = goal ?? profile.choices.goal;

  const save = async () => {
    setSaving(true);
    try {
      await apiRequest("PUT", `${api}/choices`, { choices: { ...profile.choices, level: chosenLevel, goal: chosenGoal } });
      await qc.invalidateQueries({ queryKey: [`${api}/choices`] });
      await qc.invalidateQueries({ queryKey: [api] });
      setAsking(false);
    } catch {
      toast.error(t("Could not save that. Try again."));
    } finally {
      setSaving(false);
    }
  };

  if (profile.firstVisit || asking) {
    return (
      <Card className="mb-4" data-testid="start-here-question">
        <CardContent className="space-y-3 p-4">
          <p className="font-display text-lg font-bold uppercase tracking-wide">{t("Where are you starting?")}</p>
          <div className="space-y-2" role="group" aria-label={t("Training level")}>
            {PICKER_LEVELS.map((l, at) => (
              <Button
                key={l.id}
                type="button"
                variant={chosenLevel === l.id && (level !== null || !profile.firstVisit) ? "secondary" : "outline"}
                className="h-auto w-full flex-col items-start whitespace-normal py-2 text-left"
                aria-pressed={level === l.id}
                onClick={() => setLevel(l.id)}
                data-testid={`start-here-level-${l.id}`}
              >
                <span className="font-semibold">{t(l.label)}</span>
                <span className="text-xs font-normal text-muted-foreground">{t(LEVEL_MEANS[at] ?? "")}</span>
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("Goal")}>
            {PICKER_GOALS.map((g) => (
              <Button key={g.id} type="button" size="sm" variant={chosenGoal === g.id ? "secondary" : "outline"} aria-pressed={chosenGoal === g.id} onClick={() => setGoal(g.id)} data-testid={`start-here-goal-${g.id}`}>
                {t(g.label)}
              </Button>
            ))}
          </div>
          <Button type="button" className="w-full" disabled={saving || (profile.firstVisit && level === null)} onClick={save} data-testid="start-here-save">
            {t("Show me where to start")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const picks = startHerePrograms(programs, profile.choices);
  const workoutsLeft = (p: CalendarProgram) => p.upcoming.filter((d) => !d.isRestDay && !d.logged).length;
  // The first nearly finished program that has something to follow it (a one-day picked workout
  // is always "nearly finished" and leads nowhere).
  const ending = (onCalendar ?? []).find((p) => p.kind === "exercise" && workoutsLeft(p) <= NEARLY_DONE && nextProgramAfter(p.programName, programs) !== null);
  const next = ending ? nextProgramAfter(ending.programName, programs) : null;
  return (
    <Card className="mb-4" data-testid="start-here-card">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide">
              <Compass className="h-4 w-4" />
              {t("Start here")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(PICKER_LEVEL_NAME[profile.choices.level])} · {t(PICKER_GOALS.find((g) => g.id === profile.choices.goal)?.label ?? "Balanced")}
            </p>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(true)} data-testid="start-here-change">
            {t("Change")}
          </Button>
        </div>
        {ending && next ? (
          <div className="rounded-md border border-border bg-surface p-3" data-testid="start-here-next">
            <p className="text-sm">{t.plural(workoutsLeft(ending), "{name} has {count} workout left. Next:", "{name} has {count} workouts left. Next:", { name: ending.programName })}</p>
            <Button type="button" variant="outline" className="mt-2 h-auto w-full justify-start whitespace-normal py-2 text-left" onClick={() => onOpen(next.id)}>
              {next.name}
            </Button>
          </div>
        ) : null}
        {picks.length > 0 ? (
          <div className="space-y-2">
            {picks.map((p) => (
              <Button key={p.id} type="button" variant="outline" className="h-auto w-full justify-start whitespace-normal py-2 text-left" onClick={() => onOpen(p.id)} data-testid="start-here-program">
                {p.name}
              </Button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="start-here-none">
            {t("No Forge program for this level is in your list yet. The Workout Picker can build a session for today.")}
          </p>
        )}
        {onPicker ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" className="flex-1" onClick={() => onPicker(choicesToQuery(workoutOfTheDay(profile.choices, today)))} data-testid="start-here-wod">
              <Sun className="h-3.5 w-3.5" />
              {t("Workout of the day")}
            </Button>
            <Button type="button" size="sm" variant="outline" className="flex-1" onClick={() => onPicker()} data-testid="start-here-picker">
              <Shuffle className="h-3.5 w-3.5" />
              {t("Build my own")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
