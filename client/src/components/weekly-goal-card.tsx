import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Target } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { apiRequest, getJson } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { useT } from "@/i18n";
import { FEWEST_WORKOUTS_A_WEEK, MOST_WORKOUTS_A_WEEK, type WeeklyGoalProgress } from "@shared/weekly-goal";

/**
 * THE WEEKLY GOAL (2027-01-01), on the Progress page of everyone who trains: how many workouts a
 * week the person means to do, how many days this week have one logged, and how many weeks in a
 * row met it. The person sets the number; nothing is locked or nagged when a week falls short.
 * A failed read draws nothing, because a card saying "no goal yet" over a goal that exists would
 * invite setting it again.
 */
const FIRST_GOAL = 3;

export function WeeklyGoalCard() {
  const t = useT();
  const qc = useQueryClient();
  const today = todayIso();
  const url = `/api/my/weekly-goal?today=${today}`;
  const { data } = useQuery<WeeklyGoalProgress>({ queryKey: [url], queryFn: () => getJson(url) });
  const save = useMutation({
    mutationFn: (workoutsPerWeek: number | null) => apiRequest("PUT", "/api/my/weekly-goal", { workoutsPerWeek, today }).then((r) => r.json() as Promise<WeeklyGoalProgress>),
    onSuccess: (next) => qc.setQueryData([url], next),
    onError: () => toast.error(t("Could not save that. Try again.")),
  });
  if (!data) return null;
  const goal = data.goal;

  return (
    <Card data-testid="weekly-goal-card">
      <CardContent className="space-y-3 p-4">
        <p className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide">
          <Target className="h-4 w-4" />
          {t("Weekly goal")}
        </p>
        {goal === null ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground" data-testid="weekly-goal-none">
              {t.plural(data.thisWeek, "{count} day with a workout logged this week. Set how many workouts a week you mean to do.", "{count} days with a workout logged this week. Set how many workouts a week you mean to do.")}
            </p>
            <Button type="button" size="sm" disabled={save.isPending} onClick={() => save.mutate(FIRST_GOAL)} data-testid="weekly-goal-set">
              {t("Set a weekly goal")}
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm" data-testid="weekly-goal-progress">
                {t("{done} of {goal} workouts this week", { done: data.thisWeek, goal })}
                {data.met ? ` · ${t("Goal met")}` : ""}
              </p>
              <div className="flex items-center gap-1">
                <Button type="button" size="icon" variant="outline" aria-label={t("One fewer workout a week")} disabled={save.isPending || goal <= FEWEST_WORKOUTS_A_WEEK} onClick={() => save.mutate(goal - 1)} data-testid="weekly-goal-fewer">
                  <Minus className="h-4 w-4" />
                </Button>
                <span className="w-6 text-center text-sm font-semibold" data-testid="weekly-goal-number">
                  {goal}
                </span>
                <Button type="button" size="icon" variant="outline" aria-label={t("One more workout a week")} disabled={save.isPending || goal >= MOST_WORKOUTS_A_WEEK} onClick={() => save.mutate(goal + 1)} data-testid="weekly-goal-more">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-elevated" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(data.thisWeek, goal)}>
              <div className="h-full bg-primary" style={{ width: `${(Math.min(data.thisWeek, goal) / goal) * 100}%` }} />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span data-testid="weekly-goal-streak">
                {data.weeksInARow > 0 ? t.plural(data.weeksInARow, "{count} week in a row", "{count} weeks in a row") : t("Weeks run Monday to Sunday")}
              </span>
              <button type="button" className="font-semibold text-primary hover:underline" disabled={save.isPending} onClick={() => save.mutate(null)} data-testid="weekly-goal-clear">
                {t("Remove goal")}
              </button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
