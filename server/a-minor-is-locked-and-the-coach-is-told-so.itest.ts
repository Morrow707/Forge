import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { coachAthletes, guardianLinks } from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";

// A 17-YEAR-OLD IS LOCKED UNTIL A PARENT LINKS, AND HER COACH'S PROFILE BADGE SAYS SO (2026-12-16).
// Scott, about a 17-year-old on his roster: "Can she use her account not? She shouldn't be able to
// ... it should be mandatory." The lock already existed (minor-gate-http.itest.ts); what the coach
// saw said "may need a guardian waiver" and offered a button to mark it done. This drives the real
// routes: the athlete is refused, the coach's badge reads the same lock, and only a guardian link
// clears both.

/** "YYYY-MM-DD" is ten characters of an ISO timestamp. */
const ISO_DATE_LENGTH = 10;

/** Birthdate for someone who turned this many years old today. */
const isoYearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, ISO_DATE_LENGTH);
};

const SEVENTEEN = 17;
const STATUS_REFUSED = 403;
const STATUS_OK = 200;

describe("a 17-year-old on a roster, before and after a parent links", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(resetDatabase);

  it("is locked, the coach's badge says waiting on parent, and a guardian link clears both", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const athlete = await makeLoginableUser({
      role: "athlete",
      dateOfBirth: isoYearsAgo(SEVENTEEN),
      requiresGuardianNotice: true,
    });
    await db.insert(coachAthletes).values({ coachId: coach.id, athleteId: athlete.id });

    const athleteClient = await loginAs(server.baseUrl, athlete);
    const coachClient = await loginAs(server.baseUrl, coach);
    const badgeUrl = `/api/coach/roster/${athlete.id}/guardian-notice`;

    const refused = await athleteClient.get("/api/workouts/today");
    expect(refused.status).toBe(STATUS_REFUSED);
    expect(refused.body?.code).toBe("guardian_link_required");

    const before = await coachClient.get(badgeUrl);
    expect(before.status).toBe(STATUS_OK);
    expect(before.body.hold).toBe("waiting_on_guardian");

    // The coach has no way to mark it done any more.
    const ack = await coachClient.post(`${badgeUrl}/acknowledge`, {});
    expect(ack.status).not.toBe(STATUS_OK);
    expect((await coachClient.get(badgeUrl)).body.hold).toBe("waiting_on_guardian");

    const parent = await makeLoginableUser({ role: "guardian" });
    await db.insert(guardianLinks).values({ athleteId: athlete.id, guardianId: parent.id });

    expect((await coachClient.get(badgeUrl)).body.hold).toBe("clear");
    expect((await athleteClient.get("/api/workouts/today")).status).not.toBe(STATUS_REFUSED);
  });
});
