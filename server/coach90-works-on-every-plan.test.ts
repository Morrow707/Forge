/* eslint-disable ts-patterns/no-magic-numbers -- days and months from Scott's own rule */
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * COACH90 WORKS ON EVERY PLAN (Scott, 2026-12-11): "A coach using COACH90 gets 90 days free for
 * whatever roster size and plan length they choose." The code check answers with free DAYS for a
 * free-time code at any length; a percent-off code stays a monthly coupon and says so; a code for
 * a Free Agent plan is refused with that plan named. Nothing is spent by the check.
 */
const storageMock = {
  findRedeemableCode: vi.fn(),
  hasRedeemedCode: vi.fn(async () => false),
  getUser: vi.fn(async () => ({ id: 9, role: "coach", createdAt: new Date() })),
  recordCodeRedemption: vi.fn(),
};
vi.mock("./storage", () => ({ storage: storageMock }));
vi.mock("./billing", () => ({ applyStripeCouponToSubscriptions: vi.fn(), liveStripeSubscriptionIdsFor: vi.fn() }));

const { coachCheckoutCodeFor } = await import("./promo-codes");

function record(over: Record<string, unknown>) {
  return { id: 41, code: "COACH90", kind: "free_time", trialDays: 90, audience: "everyone", appliesTo: "coach", stripeCouponId: "co_x", percentOff: null, discountMonths: null, ...over };
}

beforeEach(() => vi.clearAllMocks());

describe("COACH90 at the coach plan builder", () => {
  it.each([1, 3, 7, 12])("gives 90 free days on a %i-month plan", async (months) => {
    storageMock.findRedeemableCode.mockResolvedValue({ ok: true, record: record({}) });
    const v = await coachCheckoutCodeFor(9, "COACH90", months);
    expect(v).toEqual({ ok: true, codeId: 41, code: "COACH90", kind: "free_time", freeDays: 90 });
  });
  it("a free-time code needs no Stripe coupon, because the days are a trial", async () => {
    storageMock.findRedeemableCode.mockResolvedValue({ ok: true, record: record({ stripeCouponId: null }) });
    expect((await coachCheckoutCodeFor(9, "COACH90", 7)).ok).toBe(true);
  });
  it("a percent-off code works on a monthly plan and asks for one on a longer plan", async () => {
    storageMock.findRedeemableCode.mockResolvedValue({
      ok: true,
      record: record({ code: "HALF", kind: "percent_off", percentOff: 50, discountMonths: 2 }),
    });
    expect((await coachCheckoutCodeFor(9, "HALF", 1)).ok).toBe(true);
    const longer = await coachCheckoutCodeFor(9, "HALF", 7);
    expect(longer).toEqual({ ok: false, message: "This code takes a percent off monthly bills. Choose 1 month to use it." });
  });
  it("a code for a Free Agent plan is refused with the plan named", async () => {
    storageMock.findRedeemableCode.mockResolvedValue({ ok: true, record: record({ appliesTo: "basic" }) });
    const v = await coachCheckoutCodeFor(9, "COACH90", 7);
    expect(v.ok).toBe(false);
    expect((v as { message: string }).message).toContain("not the coach plan");
  });
  it("spends nothing and refuses a code already used", async () => {
    storageMock.findRedeemableCode.mockResolvedValue({ ok: true, record: record({}) });
    storageMock.hasRedeemedCode.mockResolvedValueOnce(true);
    expect((await coachCheckoutCodeFor(9, "COACH90", 7)).ok).toBe(false);
    expect(storageMock.recordCodeRedemption).not.toHaveBeenCalled();
  });
});
