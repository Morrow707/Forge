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

type AppliedCoachCode =
  | { code: string; kind: "free_time"; freeDays: number }
  | { code: string; kind: "percent_off"; percentOff: number; months: number };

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
  // A Forge code (COACH90). Checked by the server before it is shown as applied, and again at
  // checkout; a free-time code puts free days on the plan at any length.
  const [codeText, setCodeText] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [applied, setApplied] = useState<AppliedCoachCode | null>(null);

  const typed = Number(athletesShown);
  const athletesValid = Number.isInteger(typed) && typed >= 1 && typed <= 5000;
  // Never below the roster: the server sizes the plan to at least the athletes already on it.
  const athletes = athletesValid ? Math.max(typed, rosterCount) : Math.max(1, rosterCount);
  const quote = quoteCoachPlan({ athletes, months, addOns });
  const monthsText = t.plural(quote.months, "{count} month", "{count} months");
  const offered = PLAN_BUILDER_ADD_ON_IDS.filter((id) => !alreadyHas.has(id));

  // A percent-off code is for monthly bills; choosing a longer plan takes it off.
  const code = applied && (applied.kind === "free_time" || months === 1) ? applied : null;
  const freeUntil = code?.kind === "free_time" ? new Date(Date.now() + code.freeDays * 86_400_000) : null;
  const freeUntilText = freeUntil ? t.date(freeUntil, { month: "short", day: "numeric", year: "numeric" }) : "";

  async function checkCode() {
    const typedCode = codeText.trim();
    if (!typedCode) return;
    setCheckingCode(true);
    try {
      const res = await apiRequest("POST", "/api/billing/checkout/coach/code", { code: typedCode, months });
      setApplied((await res.json()) as AppliedCoachCode);
    } catch (err) {
      setApplied(null);
      toast.error(err instanceof Error ? err.message : t("That code isn't valid"));
    } finally {
      setCheckingCode(false);
    }
  }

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
        ...(code ? { code: code.code } : {}),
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
        {freeUntil ? (
          <div className="space-y-1 pt-1" data-testid="plan-after-free-days">
            <div className="flex justify-between font-semibold">
              <span>{t("Due today")}</span>
              <span>{formatCents(0)}</span>
            </div>
            <p className="text-sm">
              {t("Code {code}: free for {count} days, until {date}.", { code: code!.code, count: code?.kind === "free_time" ? code.freeDays : 0, date: freeUntilText })}
            </p>
            <p className="text-sm font-medium">
              {t("On {date} your card is charged {price} for {months}, then {price} every {months} until you turn renewal off. Tax is added.", {
                date: freeUntilText,
                price: formatCents(quote.totalCents),
                months: monthsText,
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("You can change the number of athletes or the length, or turn renewal off, any time before {date}. Your first bill comes then.", { date: freeUntilText })}
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {quote.months === 1
              ? t("Tax is added at checkout. Renews every month until you turn renewal off.")
              : t("Tax is added at checkout. Renews every {count} months until you turn renewal off.", { count: quote.months })}
          </p>
        )}
        {code?.kind === "percent_off" && (
          <p className="text-sm">
            {t("Code {code}: {percent}% off for {count} months, taken off at checkout.", {
              code: code.code,
              percent: code.percentOff,
              count: code.months,
            })}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="planCode" className="text-sm">{t("Code (optional)")}</Label>
        <div className="flex gap-2">
          <Input
            id="planCode"
            value={codeText}
            autoCapitalize="characters"
            onChange={(e) => {
              setCodeText(e.target.value);
              setApplied(null);
            }}
            placeholder={t("e.g. COACH90")}
          />
          <Button type="button" variant="outline" onClick={() => void checkCode()} disabled={!codeText.trim() || checkingCode}>
            {checkingCode ? t("Checking...") : t("Apply")}
          </Button>
        </div>
        {applied?.kind === "percent_off" && months !== 1 && (
          <p className="text-xs text-muted-foreground">{t("This code takes a percent off monthly bills. Choose 1 month to use it.")}</p>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" />
        <span>{t(CREDIT_NOT_REFUND_NOTICE)}</span>
      </label>

      <Button onClick={() => void checkout()} disabled={!agreed || !athletesValid || starting} className="w-fit">
        <CreditCard className="h-4 w-4" />
        {starting
          ? t("Opening checkout...")
          : code?.kind === "free_time"
            ? t("Start {count} free days", { count: code.freeDays })
            : t("Pay {price}", { price: formatCents(quote.totalCents) })}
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
  athletes,
  onChanged,
}: {
  term: { termMonths: number; renewsAt: string | null; autoRenew: boolean; pausedAt: string | null; freeUntil?: string | null };
  /** The athletes the plan is for now, to start the change-while-free editor from. */
  athletes: number;
  onChanged: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState<null | "pause" | "resume" | "renew" | "change">(null);
  const [changing, setChanging] = useState(false);
  const [changeAthletes, setChangeAthletes] = useState<string | null>(null);
  const [changeMonths, setChangeMonths] = useState<number | null>(null);
  const freeUntilText = term.freeUntil
    ? t.date(new Date(term.freeUntil), { month: "short", day: "numeric", year: "numeric" })
    : "";
  const nextAthletes = Number(changeAthletes ?? String(athletes));
  const nextAthletesValid = Number.isInteger(nextAthletes) && nextAthletes >= 1 && nextAthletes <= 5000;
  const nextMonths = changeMonths ?? term.termMonths;
  const nextQuote = quoteCoachPlan({ athletes: nextAthletesValid ? nextAthletes : 1, months: nextMonths, addOns: [] });
  const nextMonthsText = t.plural(nextMonths, "{count} month", "{count} months");

  async function post(path: string, body: unknown, which: "pause" | "resume" | "renew" | "change", done: string) {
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
        {term.freeUntil && !paused && (
          <div className="flex justify-between" data-testid="plan-free-until">
            <span className="text-muted-foreground">{t("Free until")}</span>
            <span>{freeUntilText}</span>
          </div>
        )}
        {term.renewsAt && !paused && !term.freeUntil && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">{term.autoRenew ? t("Renews on") : t("Ends on")}</span>
            <span>{t.date(new Date(term.renewsAt), { month: "short", day: "numeric", year: "numeric" })}</span>
          </div>
        )}
      </div>

      {term.freeUntil && !paused && (
        <div className="space-y-2 rounded-md bg-surface-elevated p-3 text-sm" data-testid="plan-change-while-free">
          <p>
            {t("Your first bill comes on {date}. You can change the number of athletes or the length, or turn renewal off, before then.", { date: freeUntilText })}
          </p>
          {changing ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="changeAthletes" className="text-sm">{t("Athletes")}</Label>
                  <Input
                    id="changeAthletes"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={5000}
                    value={changeAthletes ?? String(athletes)}
                    onChange={(e) => setChangeAthletes(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="changeMonths" className="text-sm">{t("Months")}</Label>
                  <Select value={String(nextMonths)} onValueChange={(v) => setChangeMonths(Number(v))}>
                    <SelectTrigger id="changeMonths">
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
              <p className="font-medium">
                {t("On {date} your card is charged {price} for {months}, plus any add-ons on your plan. Tax is added.", {
                  date: freeUntilText,
                  price: formatCents(nextQuote.totalCents),
                  months: nextMonthsText,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={busy !== null || !nextAthletesValid}
                  onClick={() =>
                    void post(
                      "/api/coach/plan/change-during-free-time",
                      { athletes: nextAthletes, months: nextMonths },
                      "change",
                      t("Plan changed. Still free until {date}.", { date: freeUntilText }),
                    ).then(() => setChanging(false))
                  }
                >
                  {busy === "change" ? t("Saving...") : t("Save changes")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setChanging(false)}>
                  {t("Cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setChanging(true)}>
              {t("Change plan")}
            </Button>
          )}
        </div>
      )}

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
