/**
 * REDEEMING A PROMO CODE: who may carry it, what it gives, which rail bills the account.
 *
 * shared/promo-codes.ts is the vocabulary (two audiences, two kinds) and the reason it exists;
 * shared/promo-trial.ts is the arithmetic of free time; storage.ts holds the queries; billing.ts
 * the Stripe half. This module is the one place the rules meet, called by the signup handler,
 * the coach's redeem route and the Free Agent's.
 *
 * The outcomes, each one a sentence the person sees:
 *
 *   - an account nobody bills            free time -> the trial column moves out
 *                                        percent off -> "type it at checkout" (nothing to discount yet)
 *   - an account billed by CARD          free time -> a 100% coupon for the months, on every live
 *                                                     Stripe subscription (the card is not charged)
 *                                        percent off -> the coupon on every live Stripe subscription
 *   - an account billed by the APP STORE both -> "use the App Store code sheet": only Apple can
 *                                                discount an Apple subscription, and saying so beats
 *                                                recording a redemption that changed nothing
 *
 * A redemption row is written only when something was given or applied, so a refusal never
 * spends a limited code.
 */
import { storage } from "./storage";
import { applyStripeCouponToSubscriptions, liveStripeSubscriptionIdsFor } from "./billing";
import { promoTrialEndFromSignup, promoTrialFor } from "@shared/promo-trial";
import {
  NEW_ACCOUNT_WINDOW_DAYS,
  promoAudienceOf,
  promoDiscountMonths,
  promoKindOf,
  promoPercentOff,
  promoTargetName,
  promoTargetOf,
  PROMO_COACH_TARGET,
} from "@shared/promo-codes";
import type { FreeAgentTierId } from "@shared/free-agent-tiers";

export type RedeemOutcome =
  | {
      ok: true;
      /** When full access now runs to, when the code moved a trial. Null when it discounted a card. */
      trialExpiresAt: Date | null;
      applied: "trial" | "card_discount";
      message: string;
    }
  | { ok: false; message: string };

const DAY_MS = 24 * 60 * 60 * 1000;

function dateWord(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export async function redeemPromoCode(userId: number, code: string, now: Date = new Date()): Promise<RedeemOutcome> {
  const found = await storage.findRedeemableCode(code);
  if (!found.ok) return found;
  const record = found.record;
  if (await storage.hasRedeemedCode(userId, record.id)) {
    return { ok: false, message: "You've already redeemed this code" };
  }
  const user = await storage.getUser(userId);
  if (!user) return { ok: false, message: "That code isn't valid" };

  const audience = promoAudienceOf(record);
  const kind = promoKindOf(record);

  // WHO CAN CARRY IT. A program's plan is the head coach's row, and a coached athlete's plan is
  // their program's -- on neither does a code have anything to unlock.
  if (user.role === "coach") {
    if ((await storage.getPrimaryCoachId(userId)) !== userId) {
      return { ok: false, message: "Your program's head coach holds the plan. Ask them to redeem it." };
    }
  } else if (user.role === "athlete") {
    if ((await storage.getCoachesForAthlete(userId)).length > 0) {
      return { ok: false, message: "Your coach's program covers your plan, so there's nothing for this code to unlock." };
    }
  } else {
    return { ok: false, message: "That code isn't valid for this account" };
  }

  // WHICH PLAN THE CODE IS FOR (shared/promo-codes.ts). A code locked to a plan is refused
  // everywhere that plan is not the one in hand, with the plan named.
  const target = promoTargetOf(record);
  if (target === PROMO_COACH_TARGET && user.role !== "coach") {
    return { ok: false, message: "This code is for coach accounts." };
  }
  if (target && target !== PROMO_COACH_TARGET) {
    if (user.role !== "athlete") {
      return { ok: false, message: `This code is for ${promoTargetName(target)}, which is an athlete's plan.` };
    }
    if (user.freeAgentTier !== target) {
      // No plan yet, or a different one. A locked code is used where the plan is chosen (the
      // order receipt applies it), never as free time with no plan behind it. No rail is
      // named: see the percent-off refusal below for why.
      return {
        ok: false,
        message: user.freeAgentTier
          ? `This code is for ${promoTargetName(target)}, and your plan is a different one.`
          : `This code is for ${promoTargetName(target)}. It applies when that plan is chosen.`,
      };
    }
  }

  // WHICH RAIL BILLS THIS ACCOUNT. A card subscription Forge can discount; an App Store one
  // only Apple can.
  const sub = await storage.getSubscriptionForUser(userId);
  const paying = sub != null && (sub.status === "active" || sub.status === "past_due");
  const onApple = paying && Boolean(sub!.appleOriginalTransactionId) && !sub!.stripeSubscriptionId;
  const cardSubscriptions = await liveStripeSubscriptionIdsFor(userId);

  if (kind === "percent_off") {
    if (audience === "new_accounts" && now.getTime() - user.createdAt.getTime() > NEW_ACCOUNT_WINDOW_DAYS * DAY_MS) {
      return {
        ok: false,
        message: `This code is for accounts in their first ${NEW_ACCOUNT_WINDOW_DAYS} days, and yours is older than that.`,
      };
    }
    if (onApple) {
      return {
        ok: false,
        message: "Your plan is billed through the App Store, so Forge can't discount it here. Use the App Store code button in the app instead.",
      };
    }
    if (cardSubscriptions.length === 0) {
      return {
        ok: false,
        // NO RAIL IS NAMED. This sentence reaches the iOS app too (the Forge-code box on the Upgrade
        // screen), and "enter it on the checkout page" there is a steer to a purchase outside the
        // App Store, which Guideline 3.1.1 forbids (Scott, 2026-10-29, on the App Review reply).
        message: `This code takes ${promoPercentOff(record)}% off a plan, and applies when a plan is bought. There is no plan on this account to discount yet.`,
      };
    }
    if (!record.stripeCouponId) {
      return { ok: false, message: "This code isn't set up for card billing yet. Ask Forge support." };
    }
    const result = await applyStripeCouponToSubscriptions(userId, cardSubscriptions, record.stripeCouponId, record.code);
    if (result.applied.length === 0) {
      return { ok: false, message: "Couldn't apply the discount to your plan right now, try again." };
    }
    await storage.recordCodeRedemption(userId, record.id);
    const months = promoDiscountMonths(record);
    return {
      ok: true,
      trialExpiresAt: null,
      applied: "card_discount",
      message: `Code applied: ${promoPercentOff(record)}% off your plan for the next ${months} month${months === 1 ? "" : "s"}.`,
    };
  }

  // FREE TIME.
  if (onApple) {
    return {
      ok: false,
      message: "Your plan is billed through the App Store, so Forge can't give free time on it here. Use the App Store code button in the app instead.",
    };
  }
  if (paying && cardSubscriptions.length > 0) {
    // A card is being charged: the free time is a 100% coupon for the months, so the charge
    // stops rather than access being extended on top of a bill that keeps coming.
    if (!record.stripeCouponId) {
      return { ok: false, message: "This code isn't set up for card billing yet. Ask Forge support." };
    }
    const result = await applyStripeCouponToSubscriptions(userId, cardSubscriptions, record.stripeCouponId, record.code);
    if (result.applied.length === 0) {
      return { ok: false, message: "Couldn't apply the free time to your plan right now, try again." };
    }
    await storage.recordCodeRedemption(userId, record.id);
    const months = promoDiscountMonths(record);
    return {
      ok: true,
      trialExpiresAt: null,
      applied: "card_discount",
      message: `Code applied: your plan is free for the next ${months} month${months === 1 ? "" : "s"}.`,
    };
  }

  // Nobody bills this account: the free time is the trial column.
  let end: Date;
  if (audience === "new_accounts") {
    // Anchored to the SIGNUP, never the redemption (shared/promo-trial.ts).
    const verdict = promoTrialFor(user.createdAt, record.trialDays, now);
    if (!verdict.ok) return verdict;
    end = verdict.trialEndsAt;
  } else {
    // Anchored to the redemption, on top of any trial still running.
    const current =
      user.role === "coach" ? user.trialExpiresAt : sub?.status === "trialing" ? sub.trialEndsAt : null;
    const anchor = current && current.getTime() > now.getTime() ? current : now;
    end = promoTrialEndFromSignup(anchor, record.trialDays);
  }
  await storage.recordCodeRedemption(userId, record.id);
  const inForce =
    user.role === "coach" ? await storage.extendCoachTrial(userId, end) : await storage.extendFreeAgentTrial(userId, end);
  return {
    ok: true,
    trialExpiresAt: inForce,
    applied: "trial",
    message: `Code applied: full access is free through ${dateWord(inForce)}.`,
  };
}

/**
 * A CODE TYPED ON THE CHECKOUT RECEIPT (2026-11-13). Scott: "After profile signup have it show
 * the plans we offer, and a space to put a coupon code ... We need the credit card info still,
 * but you get 30 days free."
 *
 * This decides nothing by itself and spends nothing: it answers whether THIS account may use
 * THIS code on a plan it is about to buy by card, and with which Stripe coupon. The checkout
 * route attaches that coupon to the Stripe session, so Stripe charges what the receipt showed,
 * and the redemption is recorded when Stripe says the checkout completed (billing.ts), never
 * before -- a checkout somebody abandons must not spend a limited code.
 */
export type CheckoutCodeVerdict =
  | { ok: true; codeId: number; code: string; couponId: string; percentOff: number; months: number }
  | { ok: false; message: string };

export async function checkoutCodeFor(
  userId: number,
  code: string,
  /** The plan being bought. A code locked to another plan is refused, with its plan named. */
  tier: FreeAgentTierId,
  now: Date = new Date(),
): Promise<CheckoutCodeVerdict> {
  const found = await storage.findRedeemableCode(code);
  if (!found.ok) return found;
  const record = found.record;
  const target = promoTargetOf(record);
  if (target && target !== tier) {
    return {
      ok: false,
      message:
        target === PROMO_COACH_TARGET
          ? "This code is for coach accounts."
          : `This code is for ${promoTargetName(target)}. Choose that plan to use it.`,
    };
  }
  if (await storage.hasRedeemedCode(userId, record.id)) {
    return { ok: false, message: "You've already used this code" };
  }
  const user = await storage.getUser(userId);
  if (!user) return { ok: false, message: "That code isn't valid" };
  if (promoAudienceOf(record) === "new_accounts") {
    // A new-account code is good for its own free days after signup, and never less than the
    // default window, so a 30-day code typed on day 12 still works at checkout.
    const windowDays = Math.max(NEW_ACCOUNT_WINDOW_DAYS, promoKindOf(record) === "free_time" ? record.trialDays : 0);
    if (now.getTime() - user.createdAt.getTime() > windowDays * DAY_MS) {
      return { ok: false, message: `This code is for accounts in their first ${windowDays} days, and yours is older than that.` };
    }
  }
  if (!record.stripeCouponId) {
    return { ok: false, message: "This code isn't set up for card checkout yet. Ask Forge support." };
  }
  return {
    ok: true,
    codeId: record.id,
    code: record.code,
    couponId: record.stripeCouponId,
    percentOff: promoPercentOff(record),
    months: promoDiscountMonths(record),
  };
}

/**
 * A CODE TYPED IN THE COACH PLAN BUILDER (2026-12-11). Scott: COACH90 works on every plan -- "a
 * coach using COACH90 gets 90 days free for whatever roster size and plan length they choose".
 *
 * A FREE-TIME code is not a coupon here, and that is the whole point: a 100%-off coupon for three
 * monthly bills would clear a whole 7-month bill, so the free days go on the Stripe subscription as
 * a trial instead (`subscription_data.trial_period_days`). The card is taken today, nothing is
 * charged until the free days end, and then the plan the coach built is billed in full. That is the
 * same at every length, which is what a coupon cannot be.
 *
 * A PERCENT-OFF code is a coupon on monthly bills, so it keeps working on a 1-month plan and asks
 * for one on a longer plan, in words. Like checkoutCodeFor, this spends nothing: the redemption is
 * recorded when Stripe says the checkout completed.
 */
export type CoachCheckoutCodeVerdict =
  | { ok: true; codeId: number; code: string; kind: "free_time"; freeDays: number }
  | { ok: true; codeId: number; code: string; kind: "percent_off"; couponId: string; percentOff: number; months: number }
  | { ok: false; message: string };

export async function coachCheckoutCodeFor(
  userId: number,
  code: string,
  planMonths: number,
  now: Date = new Date(),
): Promise<CoachCheckoutCodeVerdict> {
  const found = await storage.findRedeemableCode(code);
  if (!found.ok) return found;
  const record = found.record;
  const target = promoTargetOf(record);
  if (target && target !== PROMO_COACH_TARGET) {
    return { ok: false, message: `This code is for ${promoTargetName(target)}, not the coach plan.` };
  }
  if (await storage.hasRedeemedCode(userId, record.id)) {
    return { ok: false, message: "You've already used this code" };
  }
  const user = await storage.getUser(userId);
  if (!user) return { ok: false, message: "That code isn't valid" };
  if (promoAudienceOf(record) === "new_accounts") {
    const windowDays = Math.max(NEW_ACCOUNT_WINDOW_DAYS, promoKindOf(record) === "free_time" ? record.trialDays : 0);
    if (now.getTime() - user.createdAt.getTime() > windowDays * DAY_MS) {
      return { ok: false, message: `This code is for accounts in their first ${windowDays} days, and yours is older than that.` };
    }
  }
  if (promoKindOf(record) === "free_time") {
    if (!Number.isInteger(record.trialDays) || record.trialDays < 1) {
      return { ok: false, message: "That code isn't valid" };
    }
    return { ok: true, codeId: record.id, code: record.code, kind: "free_time", freeDays: record.trialDays };
  }
  if (planMonths !== 1) {
    return { ok: false, message: "This code takes a percent off monthly bills. Choose 1 month to use it." };
  }
  if (!record.stripeCouponId) {
    return { ok: false, message: "This code isn't set up for card checkout yet. Ask Forge support." };
  }
  return {
    ok: true,
    codeId: record.id,
    code: record.code,
    kind: "percent_off",
    couponId: record.stripeCouponId,
    percentOff: promoPercentOff(record),
    months: promoDiscountMonths(record),
  };
}
