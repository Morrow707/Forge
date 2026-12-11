/* eslint-disable ts-patterns/no-magic-numbers -- cents and months from Scott's own examples */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { quoteCoachPlan, termLookupKey, CREDIT_NOT_REFUND_NOTICE, freeAgentTermCents } from "@shared/plan-terms";

/**
 * COACH PLANS OF 1 TO 12 MONTHS (2026-12-11). Scott's rules, each pinned here against the real
 * billing.ts with Stripe stubbed: athletes x months at $4 an athlete a month with the total shown
 * before paying; adding athletes mid-term charges only the months left; removing athletes or
 * pausing gives a credit toward the next bill and never a refund; auto-renew on by default and
 * switchable; pause locks the team; the access check matches the product, not one price id.
 */

const sessionsCreate = vi.fn();
const pricesList = vi.fn();
const pricesRetrieve = vi.fn();
const subsRetrieve = vi.fn();
const subsUpdate = vi.fn();
const itemsUpdate = vi.fn();
const balanceTx = vi.fn();
const storageMock = {
  getSubscriptionForUser: vi.fn(),
  getUser: vi.fn(),
  applyCoachSubscriptionBand: vi.fn(),
  logBillingEvent: vi.fn(),
  setCoachPlanPaused: vi.fn(),
  updateSubscriptionByUserId: vi.fn(),
  getPrimaryCoachId: vi.fn(async (id: number) => id),
  getBilledAthleteCountForCoach: vi.fn(async () => 10),
};

vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: { create: sessionsCreate } };
    billingPortal = { sessions: { create: vi.fn() } };
    prices = { list: pricesList, retrieve: pricesRetrieve };
    subscriptions = { retrieve: subsRetrieve, update: subsUpdate };
    subscriptionItems = { update: itemsUpdate };
    customers = { createBalanceTransaction: balanceTx };
  },
}));
vi.mock("./storage", () => ({ storage: storageMock }));
vi.mock("./personalization-included-notice", () => ({ syncPersonalizationNotice: vi.fn() }));

async function loadBilling() {
  vi.resetModules();
  vi.stubEnv("BILLING_LIVE", "true");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_stub");
  vi.stubEnv("STRIPE_PRICE_COACH_PER_ATHLETE", "price_monthly_athlete");
  vi.stubEnv("STRIPE_PRICE_COACH_ADDON_COACH_VIDEO_STORAGE", "price_monthly_video");
  vi.stubEnv("STRIPE_PRICE_FREE_AGENT_BASIC", "price_monthly_basic");
  return import("./billing");
}

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getSubscriptionForUser.mockResolvedValue(null);
  storageMock.getUser.mockResolvedValue({ id: 9, planPausedAt: null });
  sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
  pricesList.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({
    data: [{ id: `price_${lookup_keys[0]}` }],
  }));
});
afterEach(() => vi.unstubAllEnvs());

describe("the quote the coach sees", () => {
  it("is athletes x months x $4, Scott's own example", () => {
    expect(quoteCoachPlan({ athletes: 100, months: 7, addOns: [] }).totalCents).toBe(280_000);
  });
  it("does not charge for add-ons the roster includes", () => {
    const q = quoteCoachPlan({ athletes: 100, months: 3, addOns: ["full_bundle", "coaches_corner", "coach_video_storage"] });
    expect(q.chargedAddOns).toEqual(["coach_video_storage"]);
    expect(q.totalCents).toBe(100 * 400 * 3 + 999 * 3);
    const small = quoteCoachPlan({ athletes: 20, months: 2, addOns: ["full_bundle"] });
    expect(small.chargedAddOns).toEqual(["full_bundle"]);
  });
  it("names the lookup keys Stripe holds and has none for a month", () => {
    expect(termLookupKey("coach_per_athlete", 7)).toBe("coach_per_athlete_7mo");
    expect(termLookupKey("coach_per_athlete", 1)).toBeNull();
    expect(termLookupKey("coach_per_athlete", 13)).toBeNull();
    expect(freeAgentTermCents("basic", 7)).toBe(3493);
    expect(CREDIT_NOT_REFUND_NOTICE).toBe("Removing athletes or pausing gives a credit toward your next bill. No refunds.");
  });
});

describe("the checkout", () => {
  it("bills a 7-month plan on the 7-month price, add-ons on the same length, no code box", async () => {
    const billing = await loadBilling();
    await billing.createCoachSubscriptionCheckout(9, "c@b.test", { athletes: 30, months: 7, addOns: ["coach_video_storage"] }, "s", "c");
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.line_items).toEqual([
      { price: "price_coach_per_athlete_7mo", quantity: 30 },
      { price: "price_video_storage_7mo", quantity: 1 },
    ]);
    expect(args.metadata).toMatchObject({ kind: "coach_subscription", termMonths: "7", addOns: "coach_video_storage", athleteCount: "30" });
    expect(args.allow_promotion_codes).toBeUndefined();
  });
  it("keeps the monthly price from the environment for 1 month", async () => {
    const billing = await loadBilling();
    await billing.createCoachSubscriptionCheckout(9, "c@b.test", { athletes: 5, months: 1, addOns: [] }, "s", "c");
    expect(sessionsCreate.mock.calls[0][0].line_items).toEqual([{ price: "price_monthly_athlete", quantity: 5 }]);
    expect(pricesList).not.toHaveBeenCalled();
  });
  it("refuses a length Stripe has no price for, rather than charging the monthly one", async () => {
    const billing = await loadBilling();
    pricesList.mockResolvedValue({ data: [] });
    const r = await billing.createCoachSubscriptionCheckout(9, "c@b.test", { athletes: 5, months: 5, addOns: [] }, "s", "c");
    expect((r as { error: string }).error).toContain("5 months");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
  it("sells a Free Agent the same lengths", async () => {
    const billing = await loadBilling();
    await billing.createFreeAgentTierCheckout(4, "a@b.test", "basic", "s", "c", null, 7);
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.line_items).toEqual([{ price: "price_free_agent_basic_7mo", quantity: 1 }]);
    expect(args.allow_promotion_codes).toBeUndefined();
  });
});

describe("athlete changes mid-term", () => {
  function liveSub(priceId: string, lookup: string | null, qty: number) {
    return {
      id: "sub_1",
      status: "active",
      items: { data: [{ id: "si_1", quantity: qty, price: { id: priceId, lookup_key: lookup, product: "prod_athlete" } }] },
    };
  }
  beforeEach(() => {
    storageMock.getSubscriptionForUser.mockResolvedValue({ stripeSubscriptionId: "sub_1", accountType: "coach", status: "active" });
  });
  it("finds the athlete line on any length by product, and charges the months left on an increase", async () => {
    const billing = await loadBilling();
    subsRetrieve.mockResolvedValue(liveSub("price_coach_per_athlete_7mo", "coach_per_athlete_7mo", 10));
    const r = await billing.syncCoachSubscriptionBand(9, 12);
    expect(r).toMatchObject({ synced: true, quantity: 12 });
    expect(itemsUpdate).toHaveBeenCalledWith("si_1", { quantity: 12, proration_behavior: "always_invoice" });
  });
  it("matches by product even without a lookup key", async () => {
    const billing = await loadBilling();
    pricesRetrieve.mockResolvedValue({ id: "price_monthly_athlete", product: "prod_athlete" });
    subsRetrieve.mockResolvedValue(liveSub("price_other", null, 10));
    expect(await billing.syncCoachSubscriptionBand(9, 12)).toMatchObject({ synced: true });
  });
  it("credits a decrease toward the next bill, never a refund", async () => {
    const billing = await loadBilling();
    subsRetrieve.mockResolvedValue(liveSub("price_coach_per_athlete_7mo", "coach_per_athlete_7mo", 10));
    await billing.syncCoachSubscriptionBand(9, 6);
    expect(itemsUpdate).toHaveBeenCalledWith("si_1", { quantity: 6, proration_behavior: "create_prorations" });
  });
  it("moves nothing while the plan is paused", async () => {
    const billing = await loadBilling();
    storageMock.getUser.mockResolvedValue({ id: 9, planPausedAt: new Date() });
    expect(await billing.syncCoachSubscriptionBand(9, 12)).toEqual({ synced: false, reason: "paused" });
    expect(itemsUpdate).not.toHaveBeenCalled();
  });
});

describe("pause, resume and auto-renew", () => {
  const now = Math.floor(Date.now() / 1000);
  beforeEach(() => {
    storageMock.getSubscriptionForUser.mockResolvedValue({
      stripeSubscriptionId: "sub_1",
      stripeCustomerId: "cus_1",
      accountType: "coach",
      status: "active",
    });
  });
  it("pauses billing and credits the unused half of the term to the balance", async () => {
    const billing = await loadBilling();
    subsRetrieve.mockResolvedValue({
      id: "sub_1",
      status: "active",
      pause_collection: null,
      discounts: [],
      items: {
        data: [{ quantity: 10, price: { unit_amount: 2800 }, current_period_start: now - 1000, current_period_end: now + 1000 }],
      },
    });
    const r = await billing.pauseCoachPlan(9);
    expect(r).toMatchObject({ ok: true });
    expect(subsUpdate).toHaveBeenCalledWith("sub_1", { pause_collection: { behavior: "void" } });
    const [, tx] = balanceTx.mock.calls[0];
    expect(tx.amount).toBeLessThan(0);
    expect(Math.abs(tx.amount)).toBeGreaterThan(13_000);
    expect(Math.abs(tx.amount)).toBeLessThanOrEqual(14_000);
    expect(storageMock.setCoachPlanPaused).toHaveBeenCalledWith(9, expect.any(Date));
  });
  it("credits nothing on a plan whose code made it free", async () => {
    const billing = await loadBilling();
    subsRetrieve.mockResolvedValue({
      id: "sub_1",
      status: "active",
      pause_collection: null,
      discounts: [{ coupon: { percent_off: 100 } }],
      items: { data: [{ quantity: 10, price: { unit_amount: 2800 }, current_period_start: now - 1000, current_period_end: now + 1000 }] },
    });
    await billing.pauseCoachPlan(9);
    expect(balanceTx).not.toHaveBeenCalled();
  });
  it("turns renewal off and on with cancel at period end", async () => {
    const billing = await loadBilling();
    await billing.setCoachPlanAutoRenew(9, false);
    expect(subsUpdate).toHaveBeenCalledWith("sub_1", { cancel_at_period_end: true });
    await billing.setCoachPlanAutoRenew(9, true);
    expect(subsUpdate).toHaveBeenLastCalledWith("sub_1", { cancel_at_period_end: false });
  });
});

describe("a paused plan locks the team", () => {
  it("is not a paid plan while paused, and is again once resumed", async () => {
    vi.stubEnv("BILLING_ENFORCEMENT_ENABLED", "true");
    const billing = await loadBilling();
    const account = { billingTier: "21-40", billingAddOns: [], isBetaAccount: false, trialExpiresAt: null };
    expect(billing.coachPlanIsPaidFor({ ...account, planPausedAt: new Date() })).toBe(false);
    expect(billing.getEntitlements({ ...account, planPausedAt: new Date(), billingAddOns: ["full_bundle"] }).hasCustomColors).toBe(false);
    expect(billing.coachPlanIsPaidFor({ ...account, planPausedAt: null })).toBe(true);
    expect(billing.getEntitlements({ ...account, planPausedAt: null, billingAddOns: ["full_bundle"] }).hasCustomColors).toBe(true);
  });
});

describe("COACH90 works on every plan: free days, then the plan the coach built", () => {
  it("puts the free days on a 7-month plan as a trial, never as a coupon, and takes the card", async () => {
    const billing = await loadBilling();
    await billing.createCoachSubscriptionCheckout(
      9,
      "c@b.test",
      { athletes: 100, months: 7, addOns: [] },
      "s",
      "c",
      { codeId: 41, freeDays: 90 },
    );
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.subscription_data.trial_period_days).toBe(90);
    expect(args.discounts).toBeUndefined();
    expect(args.allow_promotion_codes).toBeUndefined();
    expect(args.payment_method_collection).toBe("always");
    // The plan billed after the free days is the plan built: 100 athletes on the 7-month price.
    expect(args.line_items).toEqual([{ price: "price_coach_per_athlete_7mo", quantity: 100 }]);
    expect(args.metadata).toMatchObject({ promoCodeId: "41", freeDays: "90", quotedTermCents: "280000" });
  });
  it("on a monthly plan with no code still offers Stripe's own box, and never alongside a code", async () => {
    const billing = await loadBilling();
    await billing.createCoachSubscriptionCheckout(9, "c@b.test", { athletes: 5, months: 1, addOns: [] }, "s", "c");
    expect(sessionsCreate.mock.calls[0][0].allow_promotion_codes).toBe(true);
    await billing.createCoachSubscriptionCheckout(9, "c@b.test", { athletes: 5, months: 1, addOns: [] }, "s", "c", {
      codeId: 41,
      freeDays: 90,
    });
    expect(sessionsCreate.mock.calls[1][0].allow_promotion_codes).toBeUndefined();
    expect(sessionsCreate.mock.calls[1][0].subscription_data.trial_period_days).toBe(90);
  });
  it("a percent-off code is a coupon on the session", async () => {
    const billing = await loadBilling();
    await billing.createCoachSubscriptionCheckout(9, "c@b.test", { athletes: 5, months: 1, addOns: [] }, "s", "c", {
      codeId: 7,
      couponId: "co_half",
    });
    const args = sessionsCreate.mock.calls[0][0];
    expect(args.discounts).toEqual([{ coupon: "co_half" }]);
    expect(args.subscription_data.trial_period_days).toBeUndefined();
  });
});

describe("changing the plan while it is still free", () => {
  function trialSub(status: string) {
    return {
      id: "sub_free",
      status,
      items: {
        data: [
          {
            id: "si_ath",
            quantity: 100,
            price: { id: "price_coach_per_athlete_7mo", lookup_key: "coach_per_athlete_7mo", product: "prod_ath", recurring: { interval: "month", interval_count: 7 } },
          },
          {
            id: "si_vid",
            quantity: 1,
            price: { id: "price_video_storage_7mo", lookup_key: "video_storage_7mo", product: "prod_vid", recurring: { interval: "month", interval_count: 7 } },
          },
        ],
      },
    };
  }
  beforeEach(() => {
    storageMock.getSubscriptionForUser.mockResolvedValue({ stripeSubscriptionId: "sub_free", accountType: "coach" });
    (storageMock as Record<string, unknown>).setPlannedAthleteCount = vi.fn();
    pricesRetrieve.mockImplementation(async (id: string) => ({ id, product: id === "price_monthly_video" ? "prod_vid" : "prod_ath" }));
  });
  it("moves every line to the new length in place, no proration, free days kept", async () => {
    const billing = await loadBilling();
    subsRetrieve.mockResolvedValue(trialSub("trialing"));
    const r = await billing.changeCoachPlanDuringFreeTime(9, { athletes: 60, months: 3 });
    expect(r).toEqual({ ok: true, athletes: 60, months: 3 });
    expect(subsUpdate).toHaveBeenCalledWith("sub_free", {
      items: [
        { id: "si_ath", price: "price_coach_per_athlete_3mo", quantity: 60 },
        { id: "si_vid", price: "price_video_storage_3mo", quantity: 1 },
      ],
      proration_behavior: "none",
    });
    expect(storageMock.updateSubscriptionByUserId).toHaveBeenCalledWith(9, { termMonths: 3 });
  });
  it("once the free days are over it changes nothing and says what to do instead", async () => {
    const billing = await loadBilling();
    subsRetrieve.mockResolvedValue(trialSub("active"));
    const r = await billing.changeCoachPlanDuringFreeTime(9, { athletes: 60, months: 3 });
    expect((r as { error: string }).error).toContain("free days are over");
    expect(subsUpdate).not.toHaveBeenCalled();
  });
});
