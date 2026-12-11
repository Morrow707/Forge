import { describe, it, expect, vi, beforeEach } from "vitest";
import type Stripe from "stripe";

// Mocked before billing.ts is ever imported below -- storage.ts's own
// import chain pulls in server/db.ts, which throws at import time with no
// DATABASE_URL (not set in a plain test run). Mocking the module here means
// the real storage.ts/db.ts never actually load.
const updateSubscriptionByUserId = vi.fn();
const upsertStripeCustomerId = vi.fn();
const updateSubscriptionByStripeId = vi.fn();
const logBillingEvent = vi.fn();
const wasStripeEventProcessed = vi.fn();
const applyCoachSubscriptionBand = vi.fn();
const updateFreeAgentBilling = vi.fn();
const clearCoachBand = vi.fn();
const revokeAddOnsForStripeSubscription = vi.fn();
// Read BEFORE the subscription id is overwritten, so a tier purchase can cancel the one it
// supersedes -- see one-account-never-pays-twice.test.ts. Defaults to no row, which is the
// first-purchase case every test in this file is about.
const getSubscriptionForUser = vi.fn();
const upsertSubscriptionByUserId = vi.fn();
// customer.subscription.deleted reaches the add-on half too since 2026-10-14 -- an add-on's
// subscription id lives in users.addOnTerms, not the subscriptions table, so the handler has to
// look in both. See one-account-never-pays-twice.test.ts for the behaviour itself.
const endAddOnsForDeletedStripeSubscription = vi.fn();

vi.mock("./storage", () => ({
  storage: {
    updateSubscriptionByUserId,
    upsertStripeCustomerId,
    updateSubscriptionByStripeId,
    logBillingEvent,
    wasStripeEventProcessed,
    applyCoachSubscriptionBand,
    updateFreeAgentBilling,
    clearCoachBand,
    revokeAddOnsForStripeSubscription,
    getSubscriptionForUser,
    upsertSubscriptionByUserId,
    endAddOnsForDeletedStripeSubscription,
    setCoachPlanPaused: vi.fn(),
  },
}));

const { handleStripeWebhookEvent } = await import("./billing");

// id is the Stripe *event* wrapper's own id ("evt_...") -- distinct from
// object.id, which is the id of whatever the event is ABOUT (a session,
// subscription, invoice). handleStripeWebhookEvent's idempotency check
// reads event.id specifically, so tests that care about it pass one
// explicitly; tests that don't get a default that's unique enough not to
// collide with anything else in the same run.
function fakeEvent<T>(id: string, type: string, object: T): Stripe.Event {
  return { id, type, data: { object } } as unknown as Stripe.Event;
}

beforeEach(() => {
  vi.clearAllMocks();
  wasStripeEventProcessed.mockResolvedValue(false);
  revokeAddOnsForStripeSubscription.mockResolvedValue({ userId: null, addOnIds: [] });
  getSubscriptionForUser.mockResolvedValue(null);
  endAddOnsForDeletedStripeSubscription.mockResolvedValue({ userId: null, addOnIds: [] });
});

describe("checkout.session.completed", () => {
  it("attaches the subscription by userId, not by the not-yet-set stripeSubscriptionId", async () => {
    const event = fakeEvent("evt_1", "checkout.session.completed", {
      id: "cs_123",
      client_reference_id: "42",
      subscription: "sub_abc",
      customer: "cus_xyz",
    });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByStripeId).not.toHaveBeenCalled();
    expect(updateSubscriptionByUserId).toHaveBeenCalledWith(42, {
      stripeCustomerId: "cus_xyz",
      stripeSubscriptionId: "sub_abc",
      status: "active",
    });
    expect(logBillingEvent).toHaveBeenCalledWith(42, "checkout.session.completed", { sessionId: "cs_123" }, "evt_1");
  });

  it("does nothing and never touches billingAuditLog when client_reference_id is missing", async () => {
    // Number(null) is 0, which passes a bare Number.isInteger check -- this
    // is the regression test for the userId-0 foreign-key-violation bug.
    const event = fakeEvent("evt_2", "checkout.session.completed", {
      id: "cs_456",
      client_reference_id: null,
      subscription: "sub_abc",
      customer: "cus_xyz",
    });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByUserId).not.toHaveBeenCalled();
    expect(logBillingEvent).not.toHaveBeenCalled();
  });

  it("does nothing when session.subscription isn't a string (not yet expanded/present)", async () => {
    const event = fakeEvent("evt_3", "checkout.session.completed", {
      id: "cs_789",
      client_reference_id: "42",
      subscription: null,
      customer: "cus_xyz",
    });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByUserId).not.toHaveBeenCalled();
    expect(logBillingEvent).not.toHaveBeenCalled();
  });
});

describe("a completed coach subscription checkout", () => {
  // The school paid for a band and the account used to keep saying "no plan assigned": no
  // entitlements once enforcement is on, and no Institutional Service Agreement asked for,
  // since getInstitutionalAgreementStatus keys off billingTier.
  it("writes the band it was bought on, and leaves the typed headcount alone", async () => {
    const event = fakeEvent("evt_band", "checkout.session.completed", {
      id: "cs_band",
      client_reference_id: "7",
      subscription: "sub_band",
      customer: "cus_band",
      metadata: { kind: "coach_subscription", userId: "7", band: "21-40", athleteCount: "34" },
    });
    await handleStripeWebhookEvent(event);
    // No ceiling written into the typed number (2026-11-18): a 34-athlete program pays for 34.
    expect(applyCoachSubscriptionBand).toHaveBeenCalledWith(7, "21-40");
  });

  it("refuses a band id that is not a real band", async () => {
    // metadata is a string that came back from an external system. An unknown id written onto
    // the account is a tier nothing can resolve.
    const event = fakeEvent("evt_badband", "checkout.session.completed", {
      id: "cs_badband",
      client_reference_id: "7",
      subscription: "sub_badband",
      metadata: { kind: "coach_subscription", band: "enterprise_unlimited" },
    });
    await handleStripeWebhookEvent(event);
    expect(applyCoachSubscriptionBand).not.toHaveBeenCalled();
  });

  it("leaves a non-coach checkout alone", async () => {
    const event = fakeEvent("evt_fa", "checkout.session.completed", {
      id: "cs_fa",
      client_reference_id: "7",
      subscription: "sub_fa",
      metadata: { kind: "something_else" },
    });
    await handleStripeWebhookEvent(event);
    expect(applyCoachSubscriptionBand).not.toHaveBeenCalled();
  });
});

describe("customer.subscription.updated", () => {
  it("maps every real Stripe status onto this app's subscription_status enum", async () => {
    const cases: [Stripe.Subscription.Status, string | undefined][] = [
      ["trialing", "trialing"],
      ["active", "active"],
      ["past_due", "past_due"],
      ["unpaid", "past_due"],
      ["canceled", "canceled"],
      ["incomplete", undefined],
      ["incomplete_expired", undefined],
      ["paused", undefined],
    ];

    let i = 0;
    for (const [stripeStatus, expectedStatus] of cases) {
      updateSubscriptionByStripeId.mockClear();
      updateSubscriptionByStripeId.mockResolvedValue({ userId: 7 });
      const event = fakeEvent(`evt_status_${i++}`, "customer.subscription.updated", {
        id: "sub_abc",
        status: stripeStatus,
        cancel_at_period_end: false,
        items: { data: [{ current_period_end: 1_700_000_000 }] },
      });
      await handleStripeWebhookEvent(event);

      const patch = updateSubscriptionByStripeId.mock.calls[0][1];
      expect(patch.status).toBe(expectedStatus);
    }
  });

  it("a canceled status update actually persists, not just a separate deleted event", async () => {
    // Regression test: this used to be a two-way ternary that only wrote
    // "past_due" or "active" and dropped everything else, including
    // Stripe canceling a subscription via an *updated* event -- the local
    // row would stay stuck on whatever status it had before.
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 7 });
    const event = fakeEvent("evt_4", "customer.subscription.updated", {
      id: "sub_abc",
      status: "canceled" as Stripe.Subscription.Status,
      cancel_at_period_end: true,
      items: { data: [{ current_period_end: 1_700_000_000 }] },
    });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByStripeId).toHaveBeenCalledWith(
      "sub_abc",
      expect.objectContaining({ status: "canceled" }),
    );
  });

  it("leaves currentPeriodEnd untouched instead of writing an invalid date when items.data is empty", async () => {
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 7 });
    const event = fakeEvent("evt_5", "customer.subscription.updated", {
      id: "sub_abc",
      status: "active" as Stripe.Subscription.Status,
      cancel_at_period_end: false,
      items: { data: [] },
    });
    await handleStripeWebhookEvent(event);

    const patch = updateSubscriptionByStripeId.mock.calls[0][1];
    expect(patch.currentPeriodEnd).toBeUndefined();
  });

  it("skips the audit log when no subscription row matches", async () => {
    updateSubscriptionByStripeId.mockResolvedValue(null);
    const event = fakeEvent("evt_6", "customer.subscription.updated", {
      id: "sub_unknown",
      status: "active" as Stripe.Subscription.Status,
      cancel_at_period_end: false,
      items: { data: [{ current_period_end: 1_700_000_000 }] },
    });
    await handleStripeWebhookEvent(event);

    expect(logBillingEvent).not.toHaveBeenCalled();
  });
});

describe("customer.subscription.deleted", () => {
  // The first live cancellation (2026-10-11) closed every paid gate and left users.freeAgentTier
  // reading the cancelled SKU, so the upgrade screen kept calling it the current plan.
  it("takes the SKU off a Free Agent whose subscription was cancelled", async () => {
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 9, accountType: "free_agent" });
    await handleStripeWebhookEvent(fakeEvent("evt_7a", "customer.subscription.deleted", { id: "sub_abc" }));

    expect(updateFreeAgentBilling).toHaveBeenCalledWith(9, { freeAgentTier: null });
  });

  // The other side of the same event, found the same day: nothing in the server ever wrote
  // `billingTier: null`, so a program that cancelled kept its band -- and with it Full
  // Personalization and multi-team on any band above twenty athletes.
  it("takes the band off a coach whose subscription was cancelled, and never the Free Agent SKU", async () => {
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 4, accountType: "coach" });
    await handleStripeWebhookEvent(fakeEvent("evt_7b", "customer.subscription.deleted", { id: "sub_coach" }));

    expect(clearCoachBand).toHaveBeenCalledWith(4);
    expect(updateFreeAgentBilling).not.toHaveBeenCalled();
  });

  it("writes nothing when no subscription row matches", async () => {
    updateSubscriptionByStripeId.mockResolvedValue(null);
    await handleStripeWebhookEvent(fakeEvent("evt_7c", "customer.subscription.deleted", { id: "sub_none" }));

    expect(updateFreeAgentBilling).not.toHaveBeenCalled();
    expect(clearCoachBand).not.toHaveBeenCalled();
  });

  // A Free Agent's cancellation must not reach the coach-band write and vice versa: the two
  // branches read the same `accountType` and a single `if` would have served both wrongly.
  it("never clears a coach band on a Free Agent's cancellation", async () => {
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 9, accountType: "free_agent" });
    await handleStripeWebhookEvent(fakeEvent("evt_7d", "customer.subscription.deleted", { id: "sub_abc" }));

    expect(clearCoachBand).not.toHaveBeenCalled();
  });

  it("marks the matched subscription canceled and logs it", async () => {
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 9, accountType: "free_agent" });
    const event = fakeEvent("evt_7", "customer.subscription.deleted", { id: "sub_abc" });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByStripeId).toHaveBeenCalledWith("sub_abc", { status: "canceled" });
    expect(logBillingEvent).toHaveBeenCalledWith(
      9,
      "customer.subscription.deleted",
      { subscriptionId: "sub_abc" },
      "evt_7",
    );
  });
});

describe("invoice.payment_failed", () => {
  it("reads the subscription id off the modern parent.subscription_details shape", async () => {
    updateSubscriptionByStripeId.mockResolvedValue({ userId: 3 });
    const event = fakeEvent("evt_8", "invoice.payment_failed", {
      id: "in_123",
      parent: { subscription_details: { subscription: "sub_abc" } },
    });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByStripeId).toHaveBeenCalledWith("sub_abc", { status: "past_due" });
  });

  it("does nothing when the invoice has no subscription id at all", async () => {
    const event = fakeEvent("evt_9", "invoice.payment_failed", { id: "in_456", parent: null });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByStripeId).not.toHaveBeenCalled();
  });
});

describe("unrecognized event types", () => {
  it("is a silent no-op", async () => {
    const event = fakeEvent("evt_10", "customer.created", { id: "cus_xyz" });
    await expect(handleStripeWebhookEvent(event)).resolves.toBeUndefined();
    expect(updateSubscriptionByUserId).not.toHaveBeenCalled();
    expect(updateSubscriptionByStripeId).not.toHaveBeenCalled();
    expect(logBillingEvent).not.toHaveBeenCalled();
  });
});

describe("redelivered events (Stripe's at-least-once delivery guarantee)", () => {
  it("skips an event whose id was already processed, without touching any subscription", async () => {
    wasStripeEventProcessed.mockResolvedValue(true);
    const event = fakeEvent("evt_already_done", "checkout.session.completed", {
      id: "cs_999",
      client_reference_id: "42",
      subscription: "sub_abc",
      customer: "cus_xyz",
    });
    await handleStripeWebhookEvent(event);

    expect(wasStripeEventProcessed).toHaveBeenCalledWith("evt_already_done");
    expect(updateSubscriptionByUserId).not.toHaveBeenCalled();
    expect(logBillingEvent).not.toHaveBeenCalled();
  });

  it("processes a not-yet-seen event normally", async () => {
    wasStripeEventProcessed.mockResolvedValue(false);
    const event = fakeEvent("evt_new", "checkout.session.completed", {
      id: "cs_111",
      client_reference_id: "42",
      subscription: "sub_abc",
      customer: "cus_xyz",
    });
    await handleStripeWebhookEvent(event);

    expect(updateSubscriptionByUserId).toHaveBeenCalled();
    expect(logBillingEvent).toHaveBeenCalledWith(
      42,
      "checkout.session.completed",
      { sessionId: "cs_111" },
      "evt_new",
    );
  });
});
