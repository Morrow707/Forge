import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { bodyMetrics, users } from "@shared/schema";
import { NORM_MIN_COHORT } from "@shared/cohort-norms";
import { rebuildCohortNorms, normsForAthlete } from "./cohort-norms";
import { makeAthlete, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";

/**
 * Scott, 2026-12-06: coaches and admins count in the age-and-sport comparison, a weigh-in
 * reaches it, and an account an admin ticks "Leave out of comparison numbers" does not.
 */
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.close();
});
beforeEach(async () => {
  await resetDatabase();
});

const GROUP = { sport: "Football", age: 30, gender: "male" };
const who = { sport: "Football", age: 30, gender: "male" };

describe("the age-and-sport comparison", () => {
  it("counts coaches and admins beside athletes", async () => {
    for (let i = 0; i < NORM_MIN_COHORT - 10; i++) await makeAthlete({ ...GROUP, verticalJumpIn: 24 + (i % 6) } as never);
    await rebuildCohortNorms();
    expect(await normsForAthlete(who)).toBeNull();

    for (let i = 0; i < 6; i++) await makeAthlete({ ...GROUP, role: "coach", verticalJumpIn: 26 } as never);
    for (let i = 0; i < 4; i++) await makeAthlete({ ...GROUP, role: "admin", verticalJumpIn: 27 } as never);
    await rebuildCohortNorms();
    const result = await normsForAthlete(who);
    expect(result).not.toBeNull();
    expect(result!.norms.find((n) => n.metric === "vertical jump")!.n).toBe(NORM_MIN_COHORT);
  });

  it("never counts a guardian", async () => {
    for (let i = 0; i < NORM_MIN_COHORT - 1; i++) await makeAthlete({ ...GROUP, verticalJumpIn: 25 } as never);
    await makeAthlete({ ...GROUP, role: "guardian", verticalJumpIn: 25 } as never);
    await rebuildCohortNorms();
    expect(await normsForAthlete(who)).toBeNull();
  });

  it("leaves out an account ticked out of the comparisons", async () => {
    for (let i = 0; i < NORM_MIN_COHORT; i++) await makeAthlete({ ...GROUP, verticalJumpIn: 25 } as never);
    await makeAthlete({ ...GROUP, role: "admin", verticalJumpIn: 5, excludeFromComparisons: true } as never);
    await rebuildCohortNorms();
    const jump = (await normsForAthlete(who))!.norms.find((n) => n.metric === "vertical jump")!;
    expect(jump.n).toBe(NORM_MIN_COHORT);
    expect(jump.p25).toBe(25);
  });

  it("reads the newest weigh-in as the body weight, the profile number when there is none", async () => {
    for (let i = 0; i < NORM_MIN_COHORT; i++) {
      const a = await makeAthlete({ ...GROUP, bodyWeightLbs: i === 0 ? 150 : null } as never);
      if (i === 0) continue;
      await db.insert(bodyMetrics).values([
        { athleteId: a.id, date: "2026-11-01", weight: 300, weightUnit: "lbs" },
        // 100 kg, the newer entry: 220.462 lb is what has to be read.
        { athleteId: a.id, date: "2026-12-01", weight: 100, weightUnit: "kg" },
      ] as never);
    }
    await rebuildCohortNorms();
    const weight = (await normsForAthlete(who))!.norms.find((n) => n.metric === "body weight")!;
    expect(weight.n).toBe(NORM_MIN_COHORT);
    expect(weight.p50).toBeCloseTo(220.462, 1);
  });
});

describe("the admin's tick", () => {
  it("is set and cleared by an admin only", async () => {
    const admin = await makeLoginableUser({ role: "admin" });
    const coach = await makeLoginableUser({ role: "coach" });
    const target = await makeAthlete({});
    const flag = async () =>
      (await db.select({ v: users.excludeFromComparisons }).from(users).where(eq(users.id, target.id)))[0].v;

    const asCoach = await loginAs(server.baseUrl, coach);
    expect((await asCoach.post(`/api/admin/users/${target.id}/comparison-exclusion`, { exclude: true })).status).toBe(403);
    expect(await flag()).toBe(false);

    const asAdmin = await loginAs(server.baseUrl, admin);
    expect((await asAdmin.post(`/api/admin/users/${target.id}/comparison-exclusion`, { exclude: true })).status).toBe(200);
    expect(await flag()).toBe(true);
    const detail = await asAdmin.get(`/api/admin/users/${target.id}`);
    expect(detail.body.excludeFromComparisons).toBe(true);
    expect((await asAdmin.post(`/api/admin/users/${target.id}/comparison-exclusion`, { exclude: false })).status).toBe(200);
    expect(await flag()).toBe(false);
    expect((await asAdmin.post(`/api/admin/users/999999/comparison-exclusion`, { exclude: true })).status).toBe(404);
  });
});
