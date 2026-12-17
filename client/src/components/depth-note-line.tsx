import { useQuery } from "@tanstack/react-query";
import { Ruler } from "lucide-react";
import { getJson } from "@/lib/queryClient";
import { useT } from "@/i18n";
import { averageRomCm, depthNoteFor } from "@shared/depth-note";
import { CAMERA_ACCURACY_INLINE } from "@shared/camera-accuracy-copy";

/**
 * One quiet line under a filmed exercise: today's range of motion against the last session of
 * the same exercise (shared/depth-note.ts decides when the change is big enough to say). Draws
 * nothing until there is a filmed set today, a previous session to compare with, and a change
 * past the camera's own scatter. A failed read draws nothing: it is an extra, never the card.
 */
export function DepthNoteLine({
  exerciseId,
  sets,
  date,
  weightUnit,
}: {
  exerciseId: number;
  sets: { romCm?: number | null }[];
  date: string;
  weightUnit: "lbs" | "kg";
}) {
  const t = useT();
  const today = averageRomCm(sets);
  const { data } = useQuery<{ previous: { date: string; romCm: number } | null }>({
    queryKey: ["/api/athlete/previous-range-of-motion", exerciseId, date],
    enabled: today != null,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async () =>
      (await getJson(`/api/athlete/previous-range-of-motion?exerciseId=${exerciseId}&date=${date}`)) as {
        previous: { date: string; romCm: number } | null;
      },
  });
  const note = depthNoteFor(today, data?.previous ?? null, weightUnit === "kg" ? "cm" : "in");
  if (!note) return null;
  const when = t.date(new Date(`${note.previousDate}T12:00:00`), { month: "short", day: "numeric" });
  return (
    <div className="mt-0.5 flex items-start gap-1.5 text-[11px] text-muted-foreground" data-testid="depth-note">
      <Ruler className="mt-0.5 h-3 w-3 shrink-0" />
      <span>
        {note.direction === "less"
          ? t("Range of motion {amount} {unit} less than last time ({when})", { amount: note.amount, unit: note.unit, when })
          : t("Range of motion {amount} {unit} more than last time ({when})", { amount: note.amount, unit: note.unit, when })}
        {" "}
        <span className="opacity-80">{t(CAMERA_ACCURACY_INLINE)}</span>
      </span>
    </div>
  );
}
