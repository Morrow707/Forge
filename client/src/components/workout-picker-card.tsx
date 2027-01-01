import { useMemo } from "react";
import { useLocation } from "wouter";
import { ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePickerLibrary } from "@/lib/workout-picker-api";
import { useT } from "@/i18n";
import { OWN_TRAINING_ROUTES } from "@shared/own-training-routes";
import { PICKER_SECTIONS, buildWorkout, choicesFrom, estimateMinutes, sectionOf } from "@shared/workout-picker";

/**
 * The workout the AI coach answered with, drawn under its message: the same session the Workout
 * Picker builds for those choices, with a button that opens the picker on it to change, start or
 * save. Nothing here is written by a model; the picks come from shared/workout-picker.ts.
 */
export function WorkoutPickerCard({ query }: { query: string }) {
  const t = useT();
  const [, navigate] = useLocation();
  const { lib, recent, isLoading, error } = usePickerLibrary("athlete");
  const choices = useMemo(() => choicesFrom(new URLSearchParams(query)), [query]);
  const workout = useMemo(() => (lib.length > 0 ? buildWorkout(lib, choices, { recentBases: recent }) : null), [lib, choices, recent]);
  const open = () => navigate(`${OWN_TRAINING_ROUTES.athlete.picker}?${query}`);

  return (
    <div className="mt-2 rounded-md border border-border bg-card p-3 text-foreground" data-testid="chat-workout-card">
      {isLoading ? <p className="text-xs text-muted-foreground">{t("Building the workout...")}</p> : null}
      {error ? <p className="text-xs text-muted-foreground">{t("The workout could not be drawn here. Open it in the Workout Picker.")}</p> : null}
      {workout ? (
        <>
          <p className="text-xs text-muted-foreground">{t("About {minutes} minutes", { minutes: estimateMinutes(workout.items) })}</p>
          {PICKER_SECTIONS.map((section) => {
            const items = workout.items.filter((it) => sectionOf(it.role) === section.id);
            return items.length === 0 ? null : (
              <div key={section.id} className="mt-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t(section.label)}</p>
                <ul className="text-sm">
                  {items.map((it) => (
                    <li key={it.key}>
                      {t.exercise(it.e.name)}
                      <span className="text-muted-foreground">{it.role === "warm" ? ` · ${it.reps}` : ` · ${it.sets} × ${it.reps}`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      ) : null}
      <Button type="button" size="sm" className="mt-3 h-auto min-h-8 w-full whitespace-normal py-1.5" onClick={open} data-testid="chat-open-picker">
        <ListChecks className="h-4 w-4" />
        {t("Open in the Workout Picker")}
      </Button>
    </div>
  );
}
