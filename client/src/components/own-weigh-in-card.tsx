import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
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
import { useAuth } from "@/hooks/use-auth";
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
import { Scale } from "lucide-react";
import { todayIso } from "@/lib/local-date";
import { StandingHeightPanel } from "@/components/standing-height-panel";
import { ReadFailed } from "@/components/read-failed";
import { WeighInList, type WeighIn } from "@/components/weigh-in-list";
import { bodyFatIsHiddenFor } from "@shared/body-metrics-rules";
import { useT } from "@/i18n";

const OWN_WEIGH_INS_URL = "/api/athlete/body-metrics";

/**
 * The account's own weigh-ins: log one, see the line, correct or delete an entry.
 *
 * ONE card for every role that trains. It was written inline on the athlete's Progress page, so
 * a coach or admin logging their own training had no weigh-in at all; the athlete's page and the
 * coach's and admin's My Progress page both mount this.
 *
 * `showHeight` is the athlete's dated standing height (the Anvil's growth input). It stays an
 * athlete surface: its routes are athlete-only and a grown coach has no growth to measure.
 */
export function OwnWeighInCard({ showHeight }: { showHeight: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const { user } = useAuth();
  // Hidden until the account is known, so the box never flashes at a minor.
  const showBodyFat = user ? !bodyFatIsHiddenFor(user) : false;

  const {
    data: metrics,
    isError: metricsFailed,
    refetch: refetchMetrics,
  } = useQuery<WeighIn[]>({
    queryKey: [OWN_WEIGH_INS_URL],
    queryFn: () => getJson(OWN_WEIGH_INS_URL),
  });

  const [date, setDate] = useState(() => todayIso());
  const [weight, setWeight] = useState("");
  const [weightUnit, setWeightUnit] = useState<"lbs" | "kg">(user?.preferredWeightUnit ?? "lbs");
  const [bodyFatPercent, setBodyFatPercent] = useState("");

  const addMetric = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", OWN_WEIGH_INS_URL, {
        date,
        weight: Number(weight),
        weightUnit,
        bodyFatPercent: showBodyFat && bodyFatPercent ? Number(bodyFatPercent) : undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [OWN_WEIGH_INS_URL] });
      setWeight("");
      setBodyFatPercent("");
      toast.success(t("Logged"));
    },
    onError: () => toast.error(t("Couldn't save that entry")),
  });

  const chartData = (metrics ?? []).map((m) => ({
    label: t.date(parseISO(m.date), { month: "short", day: "numeric" }),
    weight: m.weight,
  }));

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Scale className="h-5 w-5 text-primary" />
          {t("Body Metrics")}
        </CardTitle>
        <CardDescription>
          {t("Track your weight over time. No photos, just the numbers.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!weight) {
              toast.error(t("Enter a weight"));
              return;
            }
            addMetric.mutate();
          }}
          className="grid grid-cols-2 gap-3"
        >
          {/* Date gets its own row so iOS's native date picker (which ignores the grid column's
              width and renders at its own size) can't overlap the Weight field beside it. */}
          <div className="col-span-2 min-w-0 space-y-1.5">
            <Label htmlFor="metric-date">{t("Date")}</Label>
            <Input
              id="metric-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              max={todayIso()}
              className="w-full max-w-[200px] min-w-0"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="metric-weight">{t("Weight")}</Label>
            <Input
              id="metric-weight"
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
            <Label htmlFor="metric-unit">{t("Unit")}</Label>
            <Select value={weightUnit} onValueChange={(v) => setWeightUnit(v as "lbs" | "kg")}>
              <SelectTrigger id="metric-unit">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lbs">{t("lbs")}</SelectItem>
                <SelectItem value="kg">{t("kg")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {showBodyFat && (
            <div className="col-span-2 min-w-0 space-y-1.5">
              <Label htmlFor="metric-bf">{t("Body fat % (optional)")}</Label>
              <Input
                id="metric-bf"
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0"
                max="100"
                value={bodyFatPercent}
                onChange={(e) => setBodyFatPercent(e.target.value)}
                placeholder="15"
              />
            </div>
          )}
          <Button type="submit" disabled={addMetric.isPending} className="col-span-2 w-full">
            {t("Log Entry")}
          </Button>
        </form>

        {/* The same component the coach's metrics tab uses, so the prompt and the cadence cannot
            diverge between the two surfaces that type a body measurement. */}
        {showHeight && (
          <div className="border-t pt-4">
            <StandingHeightPanel fetchUrl="/api/athlete/heights" />
          </div>
        )}

        {chartData.length >= 2 && (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ left: 4, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  width={40}
                  domain={["auto", "auto"]}
                  tickFormatter={(v) => `${v}`}
                />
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

        {/* A read that failed is not an empty log: saying "no entries yet" over a history nobody
            could see invites a second copy of a weigh-in that is already there. */}
        {metricsFailed && (
          <ReadFailed what={t("your body metrics")} onRetry={() => void refetchMetrics()} />
        )}
        {!metricsFailed && metrics && !metrics.length && (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {t("No entries yet, log your first weigh-in above.")}
          </p>
        )}
        {!metricsFailed && !!metrics?.length && (
          <WeighInList
            entries={metrics}
            baseUrl={OWN_WEIGH_INS_URL}
            canDelete
            showBodyFat={showBodyFat}
            limit={10}
          />
        )}
      </CardContent>
    </Card>
  );
}
