import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getJson } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { useT } from "@/i18n";
import { nextProgramAfter } from "@shared/program-level";
import type { ProgramSummary } from "@shared/program-summary";

/**
 * WHAT YOU DID IN A PROGRAM YOU FINISHED (2027-01-01), on the Programs page for two weeks after
 * its last day: workouts logged of those planned, sets logged, the lifts whose best set grew, and
 * the program to follow it with. Every number is one the person typed. A failed read draws
 * nothing: the page's own list is still there.
 */
type Finished = ProgramSummary & { assignmentId: number; programId: number; programName: string; lastDate: string };
type Listed = { id: number; name: string; isForgeOfficial?: boolean };

export function FinishedProgramCard({ programs, onOpen }: { programs: Listed[]; onOpen: (programId: number) => void }) {
  const t = useT();
  const url = `/api/my/calendar/finished-programs?today=${todayIso()}`;
  const { data } = useQuery<Finished[]>({ queryKey: [url], queryFn: () => getJson(url) });
  const done = data?.[0];
  if (!done) return null;
  const next = nextProgramAfter(done.programName, programs);
  return (
    <Card className="mb-4" data-testid="finished-program-card">
      <CardContent className="space-y-3 p-4">
        <p className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide">
          <Trophy className="h-4 w-4" />
          {t("You finished {name}", { name: done.programName })}
        </p>
        <p className="text-sm" data-testid="finished-program-counts">
          {t("{logged} of {planned} workouts logged · {sets} sets", { logged: done.workoutsLogged, planned: done.workoutsPlanned, sets: done.setsLogged })}
        </p>
        {done.lifts.length > 0 ? (
          <ul className="space-y-1 text-sm" data-testid="finished-program-lifts">
            {done.lifts.map((lift) => (
              <li key={lift.exerciseName}>
                <span className="font-semibold">{t.exercise(lift.exerciseName)}</span>{" "}
                <span className="text-muted-foreground">
                  {t("{firstWeight} {unit} × {firstReps} to {lastWeight} {unit} × {lastReps}", {
                    firstWeight: lift.first.weight,
                    firstReps: lift.first.reps,
                    lastWeight: lift.last.weight,
                    lastReps: lift.last.reps,
                    unit: lift.unit,
                  })}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {next ? (
          <div className="rounded-md border border-border bg-surface p-3" data-testid="finished-program-next">
            <p className="text-sm">{t("Next:")}</p>
            <Button type="button" variant="outline" className="mt-2 h-auto w-full justify-start whitespace-normal py-2 text-left" onClick={() => onOpen(next.id)}>
              {next.name}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
