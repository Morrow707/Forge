import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { toast } from "sonner";
import { parseISO } from "date-fns";
import { Pencil, Trash2 } from "lucide-react";
import { useT } from "@/i18n";

export type WeighIn = {
  id: number;
  date: string;
  weight: number;
  weightUnit: "lbs" | "kg";
  bodyFatPercent: number | null;
};

/**
 * The list of weigh-ins on file, newest first, each one correctable in place.
 *
 * ONE list for both surfaces that show weigh-ins (the account's own card and the coach's view of
 * an athlete), so an edit cannot work on one and be missing on the other. `baseUrl` is the same
 * address the list was read from: an edit is a PATCH to `<baseUrl>/<id>` and a delete a DELETE
 * to it, and both re-read `[baseUrl]`.
 */
export function WeighInList({
  entries,
  baseUrl,
  canDelete,
  showBodyFat,
  editBodyFat = showBodyFat,
  limit,
}: {
  entries: WeighIn[];
  baseUrl: string;
  canDelete: boolean;
  /** False for a minor: the value is not drawn. */
  showBodyFat: boolean;
  /** Whether the editor offers the body fat box. Off, an edit never sends the key, so what is
   *  stored is left as it is. Defaults to `showBodyFat`. */
  editBodyFat?: boolean;
  limit?: number;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [weight, setWeight] = useState("");
  const [weightUnit, setWeightUnit] = useState<"lbs" | "kg">("lbs");
  const [bodyFatPercent, setBodyFatPercent] = useState("");

  const saveEdit = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("PATCH", `${baseUrl}/${id}`, {
        date,
        weight: Number(weight),
        weightUnit,
        ...(editBodyFat ? { bodyFatPercent: bodyFatPercent ? Number(bodyFatPercent) : null } : {}),
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [baseUrl] });
      setEditingId(null);
      toast.success(t("Saved"));
    },
    onError: () => toast.error(t("Couldn't save that entry")),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `${baseUrl}/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [baseUrl] }),
    // Without this a failed delete is silent: the row stays with no word why.
    onError: () => toast.error(t("Couldn't delete that entry")),
  });

  function startEditing(m: WeighIn) {
    setEditingId(m.id);
    setDate(m.date);
    setWeight(String(m.weight));
    setWeightUnit(m.weightUnit);
    setBodyFatPercent(m.bodyFatPercent != null ? String(m.bodyFatPercent) : "");
  }

  const newestFirst = [...entries].reverse();
  const shown = limit ? newestFirst.slice(0, limit) : newestFirst;

  return (
    <div className="space-y-2">
      {shown.map((m) =>
        editingId === m.id ? (
          <form
            key={m.id}
            className="space-y-2 rounded-md border border-primary/40 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!weight || Number(weight) <= 0 || !date) {
                toast.error(t("Enter a weight"));
                return;
              }
              saveEdit.mutate(m.id);
            }}
          >
            <Input
              type="date"
              aria-label={t("Date")}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              max={todayIso()}
              className="w-full max-w-[200px] min-w-0"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0"
                aria-label={t("Weight")}
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
              <Select value={weightUnit} onValueChange={(v) => setWeightUnit(v as "lbs" | "kg")}>
                <SelectTrigger aria-label={t("Unit")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="lbs">{t("lbs")}</SelectItem>
                  <SelectItem value="kg">{t("kg")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {editBodyFat && (
              <Input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0"
                max="100"
                aria-label={t("Body fat % (optional)")}
                placeholder={t("Body fat % (optional)")}
                value={bodyFatPercent}
                onChange={(e) => setBodyFatPercent(e.target.value)}
              />
            )}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={saveEdit.isPending}>
                {t("Save")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(null)}>
                {t("Cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <div
            key={m.id}
            className="flex items-center justify-between rounded-md border border-border p-3"
          >
            <div>
              <p className="font-semibold">
                {m.weight} {m.weightUnit}
                {showBodyFat && m.bodyFatPercent != null && (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {t("{bodyFatPercent}% BF", { bodyFatPercent: m.bodyFatPercent })}
                  </span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {t.date(parseISO(m.date), { month: "short", day: "numeric", year: "numeric" })}
              </p>
            </div>
            <div className="flex items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("Edit entry")}
                onClick={() => startEditing(m)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              {canDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("Delete entry")}
                  onClick={() => remove.mutate(m.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        ),
      )}
    </div>
  );
}
