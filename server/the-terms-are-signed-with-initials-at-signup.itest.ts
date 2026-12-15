import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { consentRecords, users } from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { startTestServer, TestClient, type TestServer } from "./test-support/http-app";

/** THE TERMS ARE SIGNED BY TYPED INITIALS WHEN AN ACCOUNT IS CREATED.
 *
 * Scott, 2026-12-15, after signing up a coach: "it auto accepted terms of use? ... No initials?
 * No nothing?" Signup took a tick alone. Now the request must carry the initials, and the
 * terms_of_service consent record keeps them in signed_initials beside the exact text.
 */
const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const RANDOM_BASE = 36;
const RANDOM_SKIP = 2;
const PLANNED_ATHLETES = 6;

function coachSignupBody(over: Record<string, unknown> = {}) {
  return {
    email: `coach-${Math.random().toString(RANDOM_BASE).slice(RANDOM_SKIP)}@example.test`,
    password: "correct-horse-battery-staple-9",
    name: "Private Coach",
    role: "coach",
    dateOfBirth: "1985-04-02",
    agreedToTerms: true,
    termsInitials: "sm",
    expectedAthletes: PLANNED_ATHLETES,
    ...over,
  };
}

describe("signing the terms at signup", () => {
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

  it("refuses a signup with no initials, and creates no account", async () => {
    const body = coachSignupBody();
    delete (body as Record<string, unknown>).termsInitials;
    const res = await new TestClient(server.baseUrl).post("/api/auth/signup", body);
    expect(res.status).toBe(HTTP_BAD_REQUEST);
    // The refusal names what is missing: matches "Type your initials to sign the terms.",
    // rejects "Invalid input". https://regex101.com/?regex=initials&flags=i
    expect(String(res.body.message)).toMatch(/initials/i);
    const rows = await db.select().from(users).where(eq(users.email, body.email));
    expect(rows).toHaveLength(0);
  });

  it("refuses a full name typed where the initials go", async () => {
    const res = await new TestClient(server.baseUrl).post(
      "/api/auth/signup",
      coachSignupBody({ termsInitials: "Scott Morrow" }),
    );
    expect(res.status).toBe(HTTP_BAD_REQUEST);
  });

  it("records the initials on the terms consent record, upper-cased, beside the exact text", async () => {
    const body = coachSignupBody();
    const res = await new TestClient(server.baseUrl).post("/api/auth/signup", body);
    expect(res.status).toBe(HTTP_CREATED);
    const [user] = await db.select().from(users).where(eq(users.email, body.email));
    const records = await db
      .select()
      .from(consentRecords)
      .where(and(eq(consentRecords.userId, user.id), eq(consentRecords.consentType, "terms_of_service")));
    expect(records).toHaveLength(1);
    expect(records[0].signedInitials).toBe("SM");
    expect(records[0].documentText).toBe(user.agreedToTermsText);
    expect(records[0].documentText).not.toContain("SM");
  });

  it("lets the App Store build that has no initials box still sign up, and records no initials", async () => {
    // TEMPORARY (requireTermsInitials in auth.ts): the live iPhone app predates the field.
    const body = coachSignupBody();
    delete (body as Record<string, unknown>).termsInitials;
    const res = await new TestClient(server.baseUrl).post("/api/auth/signup", body, {
      origin: "capacitor://localhost",
    });
    expect(res.status).toBe(HTTP_CREATED);
    const [user] = await db.select().from(users).where(eq(users.email, body.email));
    const [record] = await db
      .select()
      .from(consentRecords)
      .where(and(eq(consentRecords.userId, user.id), eq(consentRecords.consentType, "terms_of_service")));
    expect(record.signedInitials).toBeNull();
  });
});
