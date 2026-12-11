/* eslint-disable ts-patterns/no-magic-numbers -- layout numbers in JSX */
/**
 * THE COACH BUILDS THEIR OWN PLAN (2026-12-11). Scott: athletes x months (1 to 12) at $4 an
 * athlete a month, with the total shown before paying (100 athletes x 7 months = $2,800); the
 * add-ons; and a box they must tick: "Removing athletes or pausing gives a credit toward your next
 * bill. No refunds." The total is quoteCoachPlan, the same function the server bills with.
 *
 * Web only and primary coach only; the billing page decides when to draw it.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { toast } from "sonner";
import { CreditCard } from "lucide-react";
import { formatCents } from "@shared/billing-tiers";
import {
  CREDIT_NOT_REFUND_NOTICE,
  PLAN_BUILDER_ADD_ON_IDS,
  TERM_MONTH_OPTIONS,
  quoteCoachPlan,
} from "@shared/plan-terms";
import { useT } from "@/i18n";
import { SubscriptionLegalLinks } from "@/components/subscription-legal-links";

export function CoachPlanBuilder({
  startingAthletes,
  rosterCount,
  /** Add-ons the program already has, which are not offered again. */
  alreadyHas,
}: {
  startingAthletes: number;
  rosterCount: number;
  alreadyHas: ReadonlySet<string>;
}) {
  const t = useT();
  // Null until the coach types: the plan's size arrives over the network after this mounts, and
  // a value copied into state on the first render would stay at its loading default.
  const [athletesText, setAthletesText] = useState<string | null>(null);
  const athletesShown = athletesText ?? String(Math.max(1, startingAthletes));
  const [months, setMonths] = useState(1);
  const [addOns, setAddOns] = useState<string[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);

  const typed = Number(athletesShown);
  const athletesValid = Number.isInteger(typed) && typed >= 1 && typed <= 5000;
  // Never below the roster: the server sizes the plan to at least the athletes already on it.
  const athletes = athletesValid ? Math.max(typed, rosterCount) : Math.max(1, rosterCount);
  const quote = quoteCoachPlan({ athletes, months, addOns });
  const monthsText = t.plural(quote.months, "{count} month", "{count} months");
  const offered = PLAN_BUILDER_ADD_ON_IDS.filter((id) => !alreadyHas.has(id));

  function toggle(id: string, on: boolean) {
    setAddOns((current) => (on ? [...current, id] : current.filter((a) => a !== id)));
  }

  async function checkout() {
    setStarting(true);
    try {
      const res = await apiRequest("POST", "/api/billing/checkout/coach", {
        athletes,
        months,
        addOns,
        agreedToCreditTerms: agreed,
      });
      const { url } = await res.json();
      window.location.href = url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't start checkout, try again"));
      setStarting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="coach-plan-builder">
      <p className="label-xs">{t("Build your plan")}</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="planAthletes" className="text-sm">{t("Athletes")}</Label>
          <Input
            id="planAthletes"
            type="number"
            inputMode="numeric"
            min={1}
            max={5000}
            step={1}
            value={athletesShown}
            onChange={(e) => setAthletesText(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="planMonths" className="text-sm">{t("Months")}</Label>
          <Select value={String(months)} onValueChange={(v) => setMonths(Number(v))}>
            <SelectTrigger id="planMonths">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TERM_MONTH_OPTIONS.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {t.plural(m, "{count} month", "{count} months")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {athletesValid && typed < rosterCount && (
        <p className="text-xs text-muted-foreground">
          {t("Your roster already has {count} athletes, so the plan covers at least that many.", { count: rosterCount })}
        </p>
      )}

      {offered.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t("Add-ons")}</p>
          {offered.map((id) => {
            const line = quoteCoachPlan({ athletes, months, addOns: [id] }).lines[1];
            return (
              <label key={id} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                  <Checkbox checked={addOns.includes(id)} onCheckedChange={(v) => toggle(id, v === true)} />
                  {line.label}
                </span>
                <span className="text-muted-foreground">
                  {line.included ? t("Included at your roster size") : t("{price}/mo", { price: formatCents(line.monthlyCents) })}
                </span>
              </label>
            );
          })}
        </div>
      )}

      <div className="space-y-1 border-t border-border pt-3 text-sm" data-testid="plan-quote">
        {quote.lines.map((line) => (
          <div key={line.id} className="flex justify-between gap-2">
            <span className="text-muted-foreground">
              {line.id === "athletes"
                ? t("{athletes} x {months} x {price}", {
                    athletes: t.plural(quote.athletes, "{count} athlete", "{count} athletes"),
                    months: monthsText,
                    price: formatCents(line.monthlyCents / quote.athletes),
                  })
                : t("{name} x {months}", { name: line.label, months: monthsText })}
            </span>
            <span>{line.included ? t("Included") : formatCents(line.totalCents)}</span>
          </div>
        ))}
        <div className="flex justify-between border-t border-border pt-2 font-semibold">
          <span>{t("Total for {months}", { months: monthsText })}</span>
          <span data-testid="plan-total">{formatCents(quote.totalCents)}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          {quote.months === 1
            ? t("Tax is added at checkout. Renews every month until you turn renewal off.")
            : t("Tax is added at checkout. Renews every {count} months until you turn renewal off.", { count: quote.months })}
        </p>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" />
        <span>{t(CREDIT_NOT_REFUND_NOTICE)}</span>
      </label>

      <Button onClick={() => void checkout()} disabled={!agreed || !athletesValid || starting} className="w-fit">
        <CreditCard className="h-4 w-4" />
        {starting ? t("Opening checkout...") : t("Pay {price}", { price: formatCents(quote.totalCents) })}
      </Button>
      <SubscriptionLegalLinks
        compact
        renewal={
          quote.months === 1
            ? undefined
            : t("Billed every {count} months, renews until you turn renewal off.", { count: quote.months })
        }
      />
    </div>
  );
}

/** The plan once it is on a card: its length, the renewal date and switch, and pause. */
export function CoachPlanTermControls({
  term,
  onChanged,
}: {
  term: { termMonths: number; renewsAt: string | null; autoRenew: boolean; pausedAt: string | null };
  onChanged: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState<null | "pause" | "resume" | "renew">(null);

  async function post(path: string, body: unknown, which: "pause" | "resume" | "renew", done: string) {
    setBusy(which);
    try {
      const res = await apiRequest("POST", path, body);
      const json = (await res.json()) as { creditCents?: number };
      toast.success(
        which === "pause" && json.creditCents
          ? t("Plan paused. {price} credit goes toward your next bill.", { price: formatCents(json.creditCents) })
          : done,
      );
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("That didn't go through, try again"));
    } finally {
      setBusy(null);
    }
  }

  const paused = term.pausedAt != null;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4" data-testid="coach-plan-term">
      <div className="space-y-1 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("Billed every")}</span>
          <span>{t.plural(term.termMonths, "{count} month", "{count} months")}</span>
        </div>
        {term.renewsAt && !paused && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">{term.autoRenew ? t("Renews on") : t("Ends on")}</span>
            <span>{t.date(new Date(term.renewsAt), { month: "short", day: "numeric", year: "numeric" })}</span>
          </div>
        )}
      </div>

      {paused ? (
        <p className="rounded-md bg-surface-elevated p-3 text-sm">
          {t("Your plan is paused. Your team has no access until you resume, and no bill is sent while it is paused.")}
        </p>
      ) : (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={term.autoRenew}
            disabled={busy !== null}
            onCheckedChange={(v) =>
              void post(
                "/api/coach/plan/auto-renew",
                { on: v === true },
                "renew",
                v === true ? t("Your plan will renew.") : t("Your plan will end at the end of this term."),
              )
            }
          />
          {t("Renew automatically for the same length")}
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        {paused ? (
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => void post("/api/coach/plan/resume", {}, "resume", t("Plan resumed. Your team has access again."))}
          >
            {busy === "resume" ? t("Resuming...") : t("Resume plan")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => {
              if (window.confirm(t("Pause the plan? Your team loses access until you resume. The unused part of this term becomes a credit toward your next bill. No refunds."))) {
                void post("/api/coach/plan/pause", {}, "pause", t("Plan paused."));
              }
            }}
          >
            {busy === "pause" ? t("Pausing...") : t("Pause plan")}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t(CREDIT_NOT_REFUND_NOTICE)}</p>
      <SubscriptionLegalLinks
        compact
        renewal={
          term.termMonths === 1
            ? undefined
            : t("Billed every {count} months, renews until you turn renewal off.", { count: term.termMonths })
        }
      />
    </div>
  );
}
