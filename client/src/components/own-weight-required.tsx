import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, getJson } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { todayIso } from "@/lib/local-date";
import { useT } from "@/i18n";

const OWN_WEIGH_INS_URL = "/api/athlete/body-metrics";

/**
 * A coach or admin gives a body weight before using their own training pages.
 *
 * An athlete is asked at signup (it is required there); a coach or admin never was, and a lift
 * with no body weight behind it cannot be scored or compared (Scott, 2026-12-06: "if we need
 * weight then make it mandatory"). Asked here, the first time they open their own training,
 * and not at coach signup, because most coaches never log a lift of their own.
 *
 * The answer is saved as a weigh-in dated today. It is drawn only on a POSITIVE finding: the
 * read landed and holds no weigh-in, and the profile has no weight. While the read is loading
 * or has failed nothing is drawn, so a network problem never stands in front of a workout.
 */
export function OwnWeightRequired() {
  const t = useT();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [weight, setWeight] = useState("");
  const [unit, setUnit] = useState<"lbs" | "kg">("lbs");
  const asked = user?.role === "coach" || user?.role === "admin";
  const { data, isError } = useQuery<unknown[]>({
    queryKey: [OWN_WEIGH_INS_URL],
    queryFn: () => getJson(OWN_WEIGH_INS_URL),
    enabled: asked,
  });
  const save = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", OWN_WEIGH_INS_URL, { date: todayIso(), weight: Number(weight), weightUnit: unit });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [OWN_WEIGH_INS_URL] });
      toast.success(t("Body weight saved"));
    },
    onError: (err: Error) => toast.error(err.message || t("Couldn't save your body weight")),
  });

  const hasProfileWeight = typeof user?.bodyWeightLbs === "number" && user.bodyWeightLbs > 0;
  // A failed read is not an empty one: with no answer, nothing is asked and nothing is blocked.
  const needed = asked && !isError && !hasProfileWeight && Array.isArray(data) && data.length === 0;
  if (!needed) return null;
  const valid = Number(weight) > 0 && Number(weight) <= 1500;

  return (
    <Dialog open>
      <DialogContent
        hideClose
        className="sm:max-w-sm"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        data-testid="own-weight-required"
      >
        <DialogHeader>
          <DialogTitle>{t("Your body weight")}</DialogTitle>
          <DialogDescription>
            {t("Forge needs your body weight before you log your own training. Your lifts are scored against it. You can update it any time on My Progress.")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !save.isPending) save.mutate();
          }}
        >
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="own-weight">{t("Weight")}</Label>
              <Input
                id="own-weight"
                type="number"
                inputMode="decimal"
                required
                min={1}
                max={1500}
                step="0.1"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                autoFocus
              />
            </div>
            <div className="flex gap-1">
              {(["lbs", "kg"] as const).map((u) => (
                <Button key={u} type="button" size="sm" variant={unit === u ? "default" : "outline"} onClick={() => setUnit(u)}>
                  {u}
                </Button>
              ))}
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={!valid || save.isPending}>
            {save.isPending ? t("Saving…") : t("Save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
