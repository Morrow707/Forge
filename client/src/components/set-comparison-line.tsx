import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { getJson } from "@/lib/queryClient";
import { useT } from "@/i18n";

/**
 * One quiet line under an exercise: where the best set typed so far sits among everybody the
 * same age on this lift (2026-12-07). An extra, never the point of the card, so it draws
 * nothing while the answer is unknown, missing, failed, or the group is too small to compare.
 * The rules are the server's (getSetComparisonForUser): hand-typed weight and reps, twelve reps
 * or fewer, estimated max over body weight, same age band, thirty other people or no number.
 */

type Answer = { percentile: number | null; peerCount: number; ageBand: string | null };

/** The best set by estimated max among the rows that can be scored. */
export function bestScorableSet(
  sets: { weight: string; reps: string }[],
): { weight: number; reps: number } | null {
  let best: { weight: number; reps: number; max: number } | null = null;
  for (const s of sets) {
    const weight = Number(s.weight);
    const reps = Number(s.reps);
    if (!s.weight.trim() || !s.reps.trim()) continue;
    if (!(weight > 0) || !Number.isInteger(reps) || reps < 1 || reps > 12) continue;
    const max = weight * (1 + reps / 30);
    if (!best || max > best.max) best = { weight, reps, max };
  }
  return best ? { weight: best.weight, reps: best.reps } : null;
}

export function SetComparisonLine({
  exerciseId,
  sets,
  unit,
  date,
}: {
  exerciseId: number;
  sets: { weight: string; reps: string }[];
  unit: "lbs" | "kg";
  date: string;
}) {
  const t = useT();
  const best = bestScorableSet(sets);
  const wanted = best ? `${exerciseId}|${best.weight}|${unit}|${best.reps}|${date}` : null;
  // Asked only once the typing has stopped, so a weight typed digit by digit is one question.
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) {
      setSettled(null);
      return;
    }
    const timer = setTimeout(() => setSettled(wanted), 900);
    return () => clearTimeout(timer);
  }, [wanted]);

  const { data } = useQuery<Answer>({
    queryKey: ["/api/athlete/set-comparison", settled],
    enabled: settled != null && settled === wanted,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const [id, weight, u, reps, d] = settled!.split("|");
      return (await getJson(
        `/api/athlete/set-comparison?exerciseId=${id}&weight=${weight}&unit=${u}&reps=${reps}&date=${d}`,
      )) as Answer;
    },
  });

  if (!best || settled !== wanted || !data || data.percentile == null || !data.ageBand) return null;
  return (
    <div
      className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground"
      data-testid="set-comparison"
    >
      <Users className="h-3 w-3 shrink-0" />
      <span>
        {t("{weight} {unit} × {reps}: ahead of {percent}% of lifters aged {band} on this lift, for body weight", {
          weight: best.weight,
          unit,
          reps: best.reps,
          percent: data.percentile,
          band: data.ageBand,
        })}
      </span>
    </div>
  );
}
