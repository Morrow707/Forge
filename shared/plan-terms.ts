/**
 * PLANS PAID 1 TO 12 MONTHS AT A TIME (2026-12-11). Scott: coaches build their own plan --
 * athletes x months at $4 an athlete a month, the total shown before paying (100 athletes x 7
 * months = $2,800). Adding athletes mid-term charges only for the months left; removing athletes
 * or pausing gives a credit toward the next bill, never a refund. Auto-renews for the same length
 * unless the coach turns it off. Free Agents get the same 1 to 12 month lengths.
 *
 * Stripe holds one recurring Price per product per length, priced at the monthly price times the
 * months with no discount and tax on top. The monthly Prices already existed (read from the
 * environment, server/stripe-prices.ts); the 2- to 12-month ones are found by lookup key, which
 * this file names so the server and any test agree on the spelling.
 *
 * Pure: no Stripe, no database, imported by the client to draw the same total the server charges.
 */
import {
  BILLING_ADD_ONS,
  COACHES_CORNER_FREE_AT_ATHLETE_COUNT,
  FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES,
  ORG_PER_ATHLETE_CENTS,
  type AddOnId,
} from "./billing-tiers";
import { FREE_AGENT_TIERS, type FreeAgentTierId } from "./free-agent-tiers";

export const MIN_TERM_MONTHS = 1;
export const MAX_TERM_MONTHS = 12;
export const TERM_MONTH_OPTIONS: readonly number[] = Array.from(
  { length: MAX_TERM_MONTHS - MIN_TERM_MONTHS + 1 },
  (_, i) => MIN_TERM_MONTHS + i,
);

export function isTermMonths(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= MIN_TERM_MONTHS && n <= MAX_TERM_MONTHS;
}

/** The sentence the coach ticks before paying. Scott's words. */
export const CREDIT_NOT_REFUND_NOTICE =
  "Removing athletes or pausing gives a credit toward your next bill. No refunds.";

/** What each lookup key in Stripe starts with. A length is `${stem}_${n}mo`. */
export const COACH_PER_ATHLETE_LOOKUP_STEM = "coach_per_athlete";
export const COACH_ADD_ON_LOOKUP_STEMS: Partial<Record<AddOnId, string>> = {
  full_bundle: "personalization",
  coaches_corner: "coaches_corner",
  coach_video_storage: "video_storage",
};
export const FREE_AGENT_TIER_LOOKUP_STEMS: Record<FreeAgentTierId, string> = {
  basic: "free_agent_basic",
  ai_coach: "free_agent_ai_coach",
  ai_coach_video: "free_agent_ai_video",
};

/** The Stripe lookup key for a length of 2 to 12 months. Length 1 has no key: it is the monthly
 *  Price already configured in the environment. */
export function termLookupKey(stem: string, months: number): string | null {
  if (!isTermMonths(months) || months === 1) return null;
  return `${stem}_${months}mo`;
}

/** The coach add-ons the plan builder can include. Their own monthly prices, from the one table. */
export const PLAN_BUILDER_ADD_ON_IDS: AddOnId[] = ["full_bundle", "coaches_corner", "coach_video_storage"];

export type CoachPlanQuoteLine = {
  id: "athletes" | AddOnId;
  label: string;
  monthlyCents: number;
  months: number;
  /** monthlyCents x months, or 0 when included. */
  totalCents: number;
  /** Included with the roster size, so not charged (Full Personalization at 50+, Coaches Corner
   *  at 100+). */
  included: boolean;
};

export type CoachPlanQuote = {
  athletes: number;
  months: number;
  lines: CoachPlanQuoteLine[];
  totalCents: number;
  /** The add-ons that are actually charged, which is what the checkout puts on the bill. */
  chargedAddOns: AddOnId[];
};

/** Whether an add-on comes free with this many athletes. The same two thresholds the
 *  entitlements already use, so the builder never charges for what the roster includes. */
export function addOnIncludedForAthletes(addOn: AddOnId, athletes: number): boolean {
  if (addOn === "full_bundle") return athletes >= FULL_PERSONALIZATION_INCLUDED_AT_ATHLETES;
  if (addOn === "coaches_corner") return athletes >= COACHES_CORNER_FREE_AT_ATHLETE_COUNT;
  return false;
}

/** The plan a coach builds, totalled. Tax is added by Stripe on top and is not in this number. */
export function quoteCoachPlan(input: { athletes: number; months: number; addOns: readonly string[] }): CoachPlanQuote {
  const athletes = Math.max(1, Math.floor(input.athletes));
  const months = isTermMonths(input.months) ? input.months : 1;
  const lines: CoachPlanQuoteLine[] = [
    {
      id: "athletes",
      label: `${athletes} ${athletes === 1 ? "athlete" : "athletes"}`,
      monthlyCents: ORG_PER_ATHLETE_CENTS * athletes,
      months,
      totalCents: ORG_PER_ATHLETE_CENTS * athletes * months,
      included: false,
    },
  ];
  const addOnLines: CoachPlanQuoteLine[] = PLAN_BUILDER_ADD_ON_IDS.filter((id) => input.addOns.includes(id)).map(
    (id) => {
      const def = BILLING_ADD_ONS[id];
      const included = addOnIncludedForAthletes(id, athletes);
      return {
        id,
        label: def.label,
        monthlyCents: def.monthlyPriceCents,
        months,
        totalCents: included ? 0 : def.monthlyPriceCents * months,
        included,
      };
    },
  );
  lines.push(...addOnLines);
  const chargedAddOns = addOnLines.filter((l) => !l.included).map((l) => l.id as AddOnId);
  return {
    athletes,
    months,
    lines,
    totalCents: lines.reduce((sum, l) => sum + l.totalCents, 0),
    chargedAddOns,
  };
}

/** A Free Agent plan's price for a length. */
export function freeAgentTermCents(tier: FreeAgentTierId, months: number): number {
  const m = isTermMonths(months) ? months : 1;
  return FREE_AGENT_TIERS[tier].monthlyPriceCents * m;
}

/** "1 month", "7 months". */
export function termLabel(months: number): string {
  return months === 1 ? "1 month" : `${months} months`;
}
