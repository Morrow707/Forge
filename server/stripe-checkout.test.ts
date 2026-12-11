import { COACH_PURCHASABLE_ADD_ON_ORDER } from "@shared/billing-tiers";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { missingPriceEnvVars, freeAgentPriceEnvVar, freeAgentPriceId } from "./stripe-prices";
import {
  FREE_AGENT_ADD_ON_ORDER,
  FREE_AGENT_TIER_ORDER,
  WITHDRAWN_ADD_ONS,
  addOnIsOffered,
} from "@shared/free-agent-tiers";
import { ORG_BASE_CENTS } from "@shared/billing-tiers";

const routes = readFileSync(join(__dirname, "routes.ts"), "utf8");
const billing = readFileSync(join(__dirname, "billing.ts"), "utf8");

describe("Stripe price configuration", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("reports every price that still has to be created", () => {
    for (const tier of FREE_AGENT_TIER_ORDER) delete process.env[freeAgentPriceEnvVar(tier)];
    delete process.env.STRIPE_PRICE_COACH_PER_ATHLETE;
    const missing = missingPriceEnvVars();
    expect(missing).toContain("STRIPE_PRICE_FREE_AGENT_AI_COACH");
    // The coach price is the per-athlete rate, charged with the band's ceiling as
    // the quantity. This used to require STRIPE_PRICE_COACH_BASE instead -- the flat
    // account fee -- which is ORG_BASE_CENTS, now 0: checkout looked configured and
    // charged nothing while /coach/billing quoted the band.
    expect(missing).toContain("STRIPE_PRICE_COACH_PER_ATHLETE");
    // The add-ons on sale and Coaches Corner each need their own Price too -- they have
    // checkout routes, so "configured" has to mean configured for them as well or the
    // readiness check goes quiet while a purchase would fail.
    //
    // ON SALE, not merely existing: this looped over FREE_AGENT_ADD_ON_ORDER, which
    // includes the three WITHDRAWN sport coaches. Asking for a Price for something nobody
    // may buy kept the admin readiness panel permanently red, and the only way to clear it
    // was to create those Prices -- which was the one thing standing between a withdrawn
    // coach and a real Stripe session (see createFreeAgentAddOnCheckout, which now refuses
    // a withdrawn add-on outright). Corrected in scope, not weakened.
    const offeredAddOns = FREE_AGENT_ADD_ON_ORDER.filter(addOnIsOffered);
    expect(offeredAddOns.length).toBeGreaterThan(0);
    for (const addOn of offeredAddOns) {
      expect(missing).toContain(`STRIPE_PRICE_FREE_AGENT_ADDON_${addOn.toUpperCase()}`);
    }
    for (const addOn of WITHDRAWN_ADD_ONS) {
      expect(missing).not.toContain(`STRIPE_PRICE_FREE_AGENT_ADDON_${addOn.toUpperCase()}`);
    }
    // Every coach add-on checkout sells, read off the list rather than typed: three since
    // 2026-11-13 (Full Personalization and the coach's video storage joined Coaches Corner).
    for (const addOn of COACH_PURCHASABLE_ADD_ON_ORDER) {
      expect(missing).toContain(`STRIPE_PRICE_COACH_ADDON_${addOn.toUpperCase()}`);
    }
    expect(missing.length).toBe(
      FREE_AGENT_TIER_ORDER.length + offeredAddOns.length + COACH_PURCHASABLE_ADD_ON_ORDER.length + 1,
    );
  });

  /** Every Price a checkout route needs, so a test about one of them does not have
   * to restate the rest. */
  function setEveryPrice() {
    for (const tier of FREE_AGENT_TIER_ORDER) process.env[freeAgentPriceEnvVar(tier)] = `price_${tier}`;
    for (const addOn of FREE_AGENT_ADD_ON_ORDER) {
      process.env[`STRIPE_PRICE_FREE_AGENT_ADDON_${addOn.toUpperCase()}`] = `price_${addOn}`;
    }
    for (const addOn of COACH_PURCHASABLE_ADD_ON_ORDER) {
      process.env[`STRIPE_PRICE_COACH_ADDON_${addOn.toUpperCase()}`] = `price_${addOn}`;
    }
    process.env.STRIPE_PRICE_COACH_PER_ATHLETE = "price_per_athlete";
  }

  it("does not require an account-fee price while the fee is zero", () => {
    setEveryPrice();
    delete process.env.STRIPE_PRICE_COACH_BASE;
    // ORG_BASE_CENTS is 0, so there is nothing to charge and nothing to create.
    expect(ORG_BASE_CENTS).toBe(0);
    expect(missingPriceEnvVars()).toEqual([]);
  });

  it("goes quiet once every price is set", () => {
    setEveryPrice();
    expect(missingPriceEnvVars()).toEqual([]);
    expect(freeAgentPriceId("ai_coach")).toBe("price_ai_coach");
  });

  it("treats a blank env var as unset rather than as a price id", () => {
    setEveryPrice();
    process.env.STRIPE_PRICE_COACH_PER_ATHLETE = "   ";
    expect(missingPriceEnvVars()).toContain("STRIPE_PRICE_COACH_PER_ATHLETE");
  });
});

describe("web checkout never runs inside the native app", () => {
  // Apple requires an in-app digital purchase to go through StoreKit. A
  // Stripe checkout reachable from the app is what puts a submission at
  // risk, so the guard is on the server as well as the client.
  it("guards every checkout route", () => {
    const guarded = routes.match(/requireWebCheckout/g) ?? [];
    // One definition plus one use on each of the four routes.
    expect(guarded.length).toBeGreaterThanOrEqual(5);
    for (const path of [
      '"/api/billing/checkout/free-agent-tier"',
      '"/api/billing/checkout/coach"',
      '"/api/billing/checkout/class-lesson"',
      '"/api/billing/portal"',
    ]) {
      const idx = routes.indexOf(path);
      expect(idx).toBeGreaterThan(-1);
      // THE MIDDLEWARE LIST, NOT A FIXED NUMBER OF CHARACTERS. This read
      // `routes.slice(idx, idx + 220)` and went red on 2026-10-11 for a comment -- a guard added
      // above requireWebCheckout, with the paragraph explaining it, pushed the word past 220. A
      // window measured in characters fails for prose and, worse, PASSES for a route whose guard
      // sits 219 characters away in an unrelated handler. The list runs from the path to the
      // handler's own `async (`, which is exactly the middleware and nothing else.
      const middleware = routes.slice(idx).split("async (")[0];
      expect(middleware).toContain("requireWebCheckout");
    }
  });

  it("keys the guard off the platform header the native client sends", () => {
    expect(routes).toContain('req.headers["x-forge-platform"]');
    const client = readFileSync(
      join(__dirname, "..", "client", "src", "lib", "queryClient.ts"),
      "utf8",
    );
    expect(client).toContain("X-Forge-Platform");
    expect(client).toContain("Capacitor.isNativePlatform()");
  });
});

describe("prices and quantities come from the server, never the request", () => {
  it("charges the coach for exactly the athletes it bills, counted on the server", () => {
    const idx = routes.indexOf('"/api/billing/checkout/coach"');
    // Bounded by the next route, never a character count: the handler grew past any fixed window.
    const route = routes.slice(idx, routes.indexOf("\n  app.", idx));
    // Since 2026-12-11 the coach builds the plan and types how many athletes it is for, so the
    // number does come from the request -- but it is FLOORED by the BILLED count (the larger of
    // the roster and the plan's stated size), read from storage. A typed number can raise what is
    // charged and never lower it below the athletes already on the roster. See
    // storage.getBilledAthleteCountForCoach.
    expect(route).toContain("getBilledAthleteCountForCoach(user.id)");
    expect(route).toContain("Math.max(parsed.data.athletes, billed)");
    // $4 an athlete, exactly (2026-11-18): the quantity is the count, never a band's ceiling.
    expect(billing).toContain("quantity: quote.athletes");
    expect(billing).not.toContain("quantity: band.athleteCapIncluded");
  });

  it("reads the lesson price from the lesson row", () => {
    const idx = routes.indexOf('"/api/billing/checkout/class-lesson"');
    const route = routes.slice(idx, idx + 1600);
    expect(route).toContain("getClassLessonForPurchase");
    expect(route).toContain("lesson.priceCents");
    expect(route).not.toMatch(/priceCents:\s*z\./);
  });

  it("scopes a lesson purchase to the buying athlete's own enrolment", () => {
    const idx = routes.indexOf('"/api/billing/checkout/class-lesson"');
    const route = routes.slice(idx, idx + 1600);
    expect(route).toContain("getClassEnrollmentForAthlete");
    expect(billing).toContain("enrollmentId: String(input.enrollmentId)");
  });
});

describe("the webhook grants exactly what was bought", () => {
  it("credits a lesson purchase to the enrolment in the session metadata", () => {
    expect(billing).toContain('kind === "class_lesson"');
    expect(billing).toContain("markLessonPurchased(enrollmentId, lessonId)");
    // An unpaid session must not unlock anything.
    expect(billing).toContain('session.payment_status !== "paid"');
  });

  it("sets the tier the athlete actually paid for", () => {
    expect(billing).toContain('kind === "free_agent_tier"');
    expect(billing).toContain("updateFreeAgentBilling(userId, { freeAgentTier:");
  });

  it("still refuses to process the same Stripe event twice", () => {
    expect(billing).toContain("wasStripeEventProcessed(event.id)");
  });
});
