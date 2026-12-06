import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest, getJson } from "@/lib/queryClient";
import { toast } from "sonner";
import { parseISO } from "date-fns";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { todayIso } from "@/lib/local-date";
import { ReadFailed } from "@/components/read-failed";
import { WeighInList, type WeighIn } from "@/components/weigh-in-list";
import { useT } from "@/i18n";


/** Coach view of an athlete's body metrics -- normally athlete-logged, but a
 * coach can add an entry directly too (e.g. a weigh-in during a testing
 * day) via fetchUrl's POST. */
export function BodyMetricsPanel({
  athleteName,
  fetchUrl,
}: {
  athleteName: string;
  fetchUrl: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery<WeighIn[]>({
    queryKey: [fetchUrl],
    queryFn: () => getJson(fetchUrl),
  });

  const [date, setDate] = useState(() => todayIso());
  const [weight, setWeight] = useState("");
  const [weightUnit, setWeightUnit] = useState<"lbs" | "kg">("lbs");

  const addMetric = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", fetchUrl, {
        date,
        weight: Number(weight),
        weightUnit,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [fetchUrl] });
      setWeight("");
      toast.success(t("Logged"));
    },
    onError: () => toast.error(t("Couldn't save that entry")),
  });

  const chartData = (data ?? []).map((m) => ({
    label: t.date(parseISO(m.date), { month: "short", day: "numeric" }),
    weight: m.weight,
  }));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t("Normally logged by {name}, add an entry yourself for a testing day.", { name: athleteName.split(" ")[0] })}
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!weight) {
            toast.error(t("Enter a weight"));
            return;
          }
          addMetric.mutate();
        }}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:items-end"
      >
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="coach-metric-date">{t("Date")}</Label>
          <Input
            id="coach-metric-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            max={todayIso()}
            className="w-full min-w-0"
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="coach-metric-weight">{t("Weight")}</Label>
          <Input
            id="coach-metric-weight"
            type="number"
            inputMode="decimal"
            step="0.1"
            min="0"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="185"
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="coach-metric-unit">{t("Unit")}</Label>
          <Select value={weightUnit} onValueChange={(v) => setWeightUnit(v as "lbs" | "kg")}>
            <SelectTrigger id="coach-metric-unit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lbs">{t("lbs")}</SelectItem>
              <SelectItem value="kg">{t("kg")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={addMetric.isPending} className="w-full">
          {t("Log")}
        </Button>
      </form>

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-md bg-surface" />
      ) : isError ? (
        // A read that failed is not an empty log: "no entries" here invites a second copy of a
        // weigh-in that is already on file.
        <ReadFailed what={t("these weigh-ins")} onRetry={() => void refetch()} />
      ) : !data?.length ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("No entries logged yet.")}</p>
      ) : (
        <div className="space-y-4">
          {chartData.length >= 2 && (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ left: 4, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={40} domain={["auto", "auto"]} />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="weight"
                    name="Weight"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="max-h-56 overflow-y-auto">
            {/* The coach corrects a mistyped date or weight; deleting an entry stays the
                athlete's own act, and so does body fat (shown when the server sent one, which it
                never does for a minor, and left untouched by a coach's edit). */}
            <WeighInList
              entries={data}
              baseUrl={fetchUrl}
              canDelete={false}
              showBodyFat
              editBodyFat={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}
