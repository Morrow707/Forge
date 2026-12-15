import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { emailVerificationTokens, users } from "@shared/schema";
import { testOutbox } from "./email";
import { CONFIRMATION_CODE_MAX_ATTEMPTS } from "./storage";
import { resetDatabase } from "./test-support/fixtures";
import { waitForEmailTo } from "./test-support/wait-for-email";
import { loginAs, makeLoginableUser, startTestServer, TestClient, type TestServer } from "./test-support/http-app";

/** THE "CHECK YOUR EMAIL" STEP (2026-12-01). An athlete mistyped his address at signup and was let
 *  straight into a dashboard under it. A new account now carries emailConfirmationRequired, the app
 *  shows one screen until the address is proven, and the proof is the emailed link OR the 6-digit
 *  code in the same email, or an admin marking it confirmed. Accounts that existed before are never
 *  asked. */
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.close();
});
beforeEach(async () => {
  await resetDatabase();
  testOutbox.length = 0;
});

const SUBJECT = "Confirm your Forge email";
const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const HEIGHT_IN = 72;
const WEIGHT_LBS = 190;
/** The code block in the email: six digits alone between tags. Matches ">042917<", not ">42917<"
 *  or ">0429170<". https://regex101.com/?regex=%3E(%5Cd%7B6%7D)%3C&testString=%3E042917%3C */
const CODE_IN_EMAIL = />(\d{6})</;
/** Exactly six digits. Matches "042917", not "42917". https://regex101.com/?regex=%5E%5Cd%7B6%7D%24&testString=042917 */
const SIX_DIGITS = /^\d{6}$/;
/** A confirmation link. Matches "/verify-email?token=abc", not "/verify-email".
 *  https://regex101.com/?regex=verify-email%5C%3Ftoken%3D&testString=%2Fverify-email%3Ftoken%3Dabc */
const VERIFY_LINK = /verify-email\?token=/;
/** The refusal names why. Matches "has expired" and "too many times", not "doesn't match".
 *  https://regex101.com/?regex=expired%7Ctoo%20many&flags=i&testString=has%20expired */
const EXPIRED_OR_CAPPED = /expired|too many/i;

function signupBody(email: string) {
  return {
    email,
    password: "correct-horse-battery-staple-9",
    name: "New Athlete",
    role: "athlete",
    dateOfBirth: "1995-06-15",
    sport: "Football",
    position: "WR",
    heightIn: HEIGHT_IN,
    bodyWeightLbs: WEIGHT_LBS,
    agreedToTerms: true,
    termsInitials: "TA",
  };
}

async function signUp(email: string) {
  const client = new TestClient(server.baseUrl);
  const res = await client.post("/api/auth/signup", signupBody(email));
  expect(res.status).toBe(CREATED);
  return client;
}

function codeIn(html: string): string {
  const match = CODE_IN_EMAIL.exec(html);
  if (!match) throw new Error("no 6-digit code in the confirmation email");
  return match[1];
}

describe("a new account proves its email before it gets the app", () => {
  it("a signup is held for confirmation, and the email carries a link and a code", async () => {
    const client = await signUp("new.athlete@example.edu");
    const me = await client.get("/api/auth/me");
    expect(me.body.emailConfirmationRequired).toBe(true);
    expect(me.body.emailVerified).toBe(false);

    const mail = await waitForEmailTo("new.athlete@example.edu", SUBJECT);
    expect(mail.html).toMatch(VERIFY_LINK);
    expect(codeIn(mail.html)).toMatch(SIX_DIGITS);
  });

  it("the code from the email confirms the account, and a wrong one does not", async () => {
    const client = await signUp("coder@example.edu");
    const mail = await waitForEmailTo("coder@example.edu", SUBJECT);
    const code = codeIn(mail.html);
    const wrong = code === "000000" ? "111111" : "000000";

    const bad = await client.post("/api/auth/verify-email-code", { code: wrong });
    expect(bad.status).toBe(BAD_REQUEST);
    expect((await client.get("/api/auth/me")).body.emailVerified).toBe(false);

    const good = await client.post("/api/auth/verify-email-code", { code });
    expect(good.status).toBe(OK);
    expect((await client.get("/api/auth/me")).body.emailVerified).toBe(true);
  });

  it(`after ${CONFIRMATION_CODE_MAX_ATTEMPTS} wrong guesses even the right code is refused until a new email`, async () => {
    const client = await signUp("guesser@example.edu");
    const code = codeIn((await waitForEmailTo("guesser@example.edu", SUBJECT)).html);
    const wrong = code === "000000" ? "111111" : "000000";
    // One after another, never in parallel: each guess is counted against the same email.
    const statuses = await Array.from({ length: CONFIRMATION_CODE_MAX_ATTEMPTS }).reduce<Promise<number[]>>(
      async (prior, _) => [...(await prior), (await client.post("/api/auth/verify-email-code", { code: wrong })).status],
      Promise.resolve([]),
    );
    expect(statuses).toEqual(Array(CONFIRMATION_CODE_MAX_ATTEMPTS).fill(BAD_REQUEST));
    const refused = await client.post("/api/auth/verify-email-code", { code });
    expect(refused.status).toBe(BAD_REQUEST);
    expect(refused.body.message).toMatch(EXPIRED_OR_CAPPED);
    expect((await client.get("/api/auth/me")).body.emailVerified).toBe(false);
  });

  it("only the code's hash is stored", async () => {
    await signUp("hashed@example.edu");
    const code = codeIn((await waitForEmailTo("hashed@example.edu", SUBJECT)).html);
    const [row] = await db.select().from(emailVerificationTokens);
    expect(row.codeHash).toBeTruthy();
    expect(row.codeHash).not.toContain(code);
  });

  it("an admin can mark a stuck account's email confirmed, and nobody else can", async () => {
    const client = await signUp("stuck@example.edu");
    const [stuck] = await db.select({ id: users.id }).from(users).where(eq(users.email, "stuck@example.edu"));

    const coach = await makeLoginableUser({ role: "coach" });
    const coachClient = await loginAs(server.baseUrl, coach);
    expect((await coachClient.post(`/api/admin/users/${stuck.id}/confirm-email`)).status).toBe(FORBIDDEN);

    const admin = await makeLoginableUser({ role: "admin" });
    const adminClient = await loginAs(server.baseUrl, admin);
    expect((await adminClient.post(`/api/admin/users/${stuck.id}/confirm-email`)).status).toBe(OK);
    expect((await client.get("/api/auth/me")).body.emailVerified).toBe(true);
  });

  it("an account that existed before the step is never asked", async () => {
    const existing = await makeLoginableUser({ role: "athlete" });
    await db.update(users).set({ emailVerified: false }).where(eq(users.id, existing.id));
    const client = await loginAs(server.baseUrl, existing);
    const me = await client.get("/api/auth/me");
    expect(me.body.emailVerified).toBe(false);
    expect(me.body.emailConfirmationRequired).toBe(false);
  });

  it("a typo is fixed from the held screen: the new address gets the email and the link works", async () => {
    const client = await signUp("typo@exmaple.edu");
    const res = await client.patch("/api/account/email", {
      password: "correct-horse-battery-staple-9",
      newEmail: "fixed@example.edu",
    });
    expect(res.status).toBe(OK);
    expect(res.body.confirmationSent).toBe(true);
    const mail = await waitForEmailTo("fixed@example.edu", SUBJECT);
    const code = codeIn(mail.html);
    expect((await client.post("/api/auth/verify-email-code", { code })).status).toBe(OK);
    expect((await client.get("/api/auth/me")).body.emailVerified).toBe(true);
  });
});
