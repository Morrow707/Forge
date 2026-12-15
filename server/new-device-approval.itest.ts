import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { db, resetDatabase } from "./test-support/fixtures";
import { startTestServer, makeLoginableUser, TestClient, TEST_PASSWORD, trustClientDevice, type TestServer } from "./test-support/http-app";
import { testOutbox } from "./email";
import { deviceApprovals, trustedDevices } from "@shared/schema";
import { generate, generateSecret } from "otplib";
import { eq } from "drizzle-orm";

/** A password alone signs in only on a device this account has used before. Everything else
 * waits on the email -- see server/trusted-devices.ts for the rule, and this file for the proof
 * that every branch of it does what the comment says. Runs the real login route, the real
 * approval rows, and reads the real email out of the test outbox, because the bug this guards
 * against (a link that approves on GET, a claim that works from the wrong device, a denial
 * that leaves a session alive) lives between those pieces, not inside any one of them. */

let server: TestServer;

beforeAll(async () => {
  await resetDatabase();
  server = await startTestServer();
});

afterAll(async () => {
  await server?.close();
});

beforeEach(() => {
  testOutbox.length = 0;
});

function lastApprovalLink(): { url: URL; token: string } {
  const mail = [...testOutbox].reverse().find((m) => m.subject.includes("New device"));
  if (!mail) throw new Error("no approval email was sent");
  const match = mail.html.match(/href="([^"]*\/device-approval\?token=[^"]+)"/);
  if (!match) throw new Error("approval email has no review link");
  const url = new URL(match[1].replace(/&amp;/g, "&"));
  return { url, token: url.searchParams.get("token")! };
}

describe("a new device waits on the email", () => {
  it("does not get a session from the password alone, and an email goes out", async () => {
    const user = await makeLoginableUser({ role: "athlete", name: "Riley Athlete" });
    const phone = new TestClient(server.baseUrl);
    const res = await phone.login(user.email, TEST_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.deviceApprovalRequired).toBe(true);
    expect(typeof res.body.pollToken).toBe("string");
    expect(res.body.emailHint).toMatch(/^.•••@/);
    expect(phone.hasSessionCookie()).toBe(false);
    const me = await phone.get("/api/auth/me");
    expect(me.status).toBe(401);
    const { url } = lastApprovalLink();
    expect(url.pathname).toBe("/device-approval");
  });

  it("opening the link does nothing by itself; the poll still says pending", async () => {
    const user = await makeLoginableUser({ role: "coach" });
    const laptop = new TestClient(server.baseUrl);
    const res = await laptop.login(user.email, TEST_PASSWORD);
    const { token } = lastApprovalLink();
    const anyBrowser = new TestClient(server.baseUrl);
    const review = await anyBrowser.get(`/api/auth/device-approval/review?token=${token}`);
    expect(review.status).toBe(200);
    expect(review.body.status).toBe("pending");
    expect(review.body.deviceLabel).toBeTruthy();
    const poll = await laptop.get(`/api/auth/device-approval/status?pollToken=${res.body.pollToken}`);
    expect(poll.body.status).toBe("pending");
  });

  it("approve from the email, and the waiting device signs in and is trusted from then on", async () => {
    const user = await makeLoginableUser({ role: "athlete" });
    const phone = new TestClient(server.baseUrl);
    const first = await phone.login(user.email, TEST_PASSWORD);
    const { token } = lastApprovalLink();

    // Claiming before approval is refused.
    const early = await phone.post("/api/auth/device-approval/complete", { pollToken: first.body.pollToken });
    expect(early.status).toBe(409);

    const owner = new TestClient(server.baseUrl);
    const decided = await owner.post("/api/auth/device-approval/decide", { token, decision: "approve" });
    expect(decided.status).toBe(200);
    expect(decided.body.decision).toBe("approved");

    const poll = await phone.get(`/api/auth/device-approval/status?pollToken=${first.body.pollToken}`);
    expect(poll.body.status).toBe("approved");

    const claimed = await phone.post("/api/auth/device-approval/complete", { pollToken: first.body.pollToken });
    expect(claimed.status).toBe(200);
    expect(claimed.body.email).toBe(user.email);
    expect(phone.hasSessionCookie()).toBe(true);

    // An approval is spent once.
    const again = await phone.post("/api/auth/device-approval/complete", { pollToken: first.body.pollToken });
    expect(again.status).toBe(409);

    // Same device, next time: straight in, no email.
    testOutbox.length = 0;
    const fresh = new TestClient(server.baseUrl);
    (fresh as any).deviceId = phone.deviceId;
    const second = await fresh.login(user.email, TEST_PASSWORD);
    expect(second.status).toBe(200);
    expect(second.body.email).toBe(user.email);
    expect(second.body.deviceApprovalRequired).toBeUndefined();
    expect(testOutbox.some((m) => m.subject.includes("New device"))).toBe(false);

    const list = await fresh.get("/api/auth/trusted-devices");
    expect(list.status).toBe(200);
    expect(list.body.some((d: any) => d.isCurrent)).toBe(true);
  });

  it("a claim from a device other than the one that asked does not trust that device", async () => {
    const user = await makeLoginableUser({ role: "athlete" });
    const phone = new TestClient(server.baseUrl);
    const first = await phone.login(user.email, TEST_PASSWORD);
    const { token } = lastApprovalLink();
    await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "approve" });
    // Somebody who stole the poll token but is on a different device.
    const stranger = new TestClient(server.baseUrl);
    const claimed = await stranger.post("/api/auth/device-approval/complete", { pollToken: first.body.pollToken });
    // They get the session the owner approved (that is what approval means) but their device
    // is not remembered: the next password-only sign-in from it waits again.
    expect(claimed.status).toBe(200);
    const list = await stranger.get("/api/auth/trusted-devices");
    expect(list.body.some((d: any) => d.isCurrent)).toBe(false);
  });

  /**
   * THIS ASSERTION USED TO RUN THE OTHER WAY, and the reasoning behind it was aimed at the
   * wrong case. Signing out revoked the device, on the grounds that it means "this device is
   * not mine to keep -- a shared computer, a phone being handed on." That is true of a library
   * computer and false of the case that is nearly all of them: somebody signing out of their
   * own phone. Reported 2026-09-21 by the platform owner, who approved a device, signed out,
   * signed back in, and met the email again.
   *
   * It fell hardest on the people least able to pay it. A minor's address here is often a
   * guardian's or was typed in by a coach, and this suite already accepts that such an athlete
   * cannot reach a NEW device until that is fixed -- revoking on sign-out made that the price
   * of every sign-out rather than a one-off.
   */
  it("signing out ends the session but keeps the device trusted", async () => {
    const user = await makeLoginableUser({ role: "athlete" });
    const phone = new TestClient(server.baseUrl);
    await trustClientDevice(phone, user);
    const inRes = await phone.login(user.email, TEST_PASSWORD);
    expect(inRes.body.deviceApprovalRequired).toBeUndefined();

    const out = await phone.post("/api/auth/logout");
    expect(out.status).toBe(204);
    // The SESSION is genuinely gone -- signing out still signs you out.
    expect((await phone.get("/api/auth/me")).status).toBe(401);

    // ...but the device is still known, so the password alone gets back in.
    const again = await phone.login(user.email, TEST_PASSWORD);
    expect(again.body.deviceApprovalRequired).toBeUndefined();
    expect((await phone.get("/api/auth/me")).status).toBe(200);
  });

  it("deny signs every device out, forgets them all, and hands over a password reset", async () => {
    const user = await makeLoginableUser({ role: "coach" });
    const ownPhone = new TestClient(server.baseUrl);
    await trustClientDevice(ownPhone, user);
    await ownPhone.login(user.email, TEST_PASSWORD);
    expect((await ownPhone.get("/api/auth/me")).status).toBe(200);

    const thief = new TestClient(server.baseUrl);
    const attempt = await thief.login(user.email, TEST_PASSWORD);
    expect(attempt.body.deviceApprovalRequired).toBe(true);
    const { token } = lastApprovalLink();

    const decided = await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "deny" });
    expect(decided.status).toBe(200);
    expect(decided.body.decision).toBe("denied");
    expect(typeof decided.body.resetToken).toBe("string");

    // The thief's claim is refused, and the owner's own session is gone too.
    const claim = await thief.post("/api/auth/device-approval/complete", { pollToken: attempt.body.pollToken });
    expect(claim.status).toBe(403);
    expect((await ownPhone.get("/api/auth/me")).status).toBe(401);

    // The owner's once-trusted phone waits on the email now.
    const relogin = await ownPhone.login(user.email, TEST_PASSWORD);
    expect(relogin.body.deviceApprovalRequired).toBe(true);

    // The reset token the denier was handed works, and a second decision on
    // the same link is refused.
    const reset = await new TestClient(server.baseUrl).post("/api/auth/reset-password", {
      token: decided.body.resetToken,
      password: "a-brand-new-password-42!",
    });
    expect(reset.status).toBe(204);
    const twice = await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "approve" });
    expect(twice.status).toBe(409);
  });

  it("an expired link cannot be approved and the waiting device is told so", async () => {
    const user = await makeLoginableUser({ role: "athlete" });
    const phone = new TestClient(server.baseUrl);
    const first = await phone.login(user.email, TEST_PASSWORD);
    const { token } = lastApprovalLink();
    await db.update(deviceApprovals).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(deviceApprovals.userId, user.id));
    const poll = await phone.get(`/api/auth/device-approval/status?pollToken=${first.body.pollToken}`);
    expect(poll.body.status).toBe("expired");
    const decided = await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "approve" });
    expect(decided.status).toBe(409);
    // Resend opens a fresh attempt only while the old one is pending.
    const resend = await phone.post("/api/auth/device-approval/resend", { pollToken: first.body.pollToken });
    expect(resend.status).toBe(400);
  });

  /**
   * THE EMAIL IS THE SECOND FACTOR, SO THE CODE WOULD BE A THIRD.
   *
   * This asserted the opposite -- approve from the email, then still type the authenticator
   * code -- and its old title said so: "meets the email first and the code second". Scott,
   * 2026-09-21, after living it: "if I've already gone through the two verifications and am on
   * a trusted device that's overkill."
   *
   * A device approved from the owner's own inbox is something they HAVE, proven at that moment.
   * Password plus that device is already two factors. Asking for the code at the instant the
   * second factor is established is the worst possible moment to ask, and it was pushing the
   * owner through finite backup codes, which is a lockout waiting to happen.
   */
  it("an account with an authenticator is signed in by the approval itself", async () => {
    const user = await makeLoginableUser({ role: "coach", mfaEnabled: true, mfaSecret: "JBSWY3DPEHPK3PXP" });
    const laptop = new TestClient(server.baseUrl);
    const first = await laptop.login(user.email, TEST_PASSWORD);
    expect(first.body.deviceApprovalRequired).toBe(true);
    expect(first.body.mfaRequired).toBeUndefined();
    const { token } = lastApprovalLink();
    await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "approve" });
    const claimed = await laptop.post("/api/auth/device-approval/complete", { pollToken: first.body.pollToken });
    expect(claimed.status).toBe(200);
    // No third factor: the device that claimed the approval became trusted, so it is in.
    expect(claimed.body.mfaRequired).toBeUndefined();
    expect(laptop.hasSessionCookie()).toBe(true);

    // ...and it stays in on the next sign-in, without the email or the code.
    await laptop.post("/api/auth/logout");
    const again = await laptop.login(user.email, TEST_PASSWORD);
    expect(again.body.deviceApprovalRequired).toBeUndefined();
    expect(again.body.mfaRequired).toBeUndefined();
  });

  it("a wrong password never reaches the device step or sends anything", async () => {
    const user = await makeLoginableUser({ role: "athlete" });
    const res = await new TestClient(server.baseUrl).login(user.email, "not-the-password");
    expect(res.status).toBe(401);
    expect(testOutbox.length).toBe(0);
  });

  it("an exempt account (the App Review demo logins) signs in with the password alone", async () => {
    const user = await makeLoginableUser({ role: "athlete" });
    process.env.DEVICE_VERIFICATION_EXEMPT_EMAILS = `someone@else.test, ${user.email.toUpperCase()}`;
    try {
      const res = await new TestClient(server.baseUrl).login(user.email, TEST_PASSWORD);
      expect(res.status).toBe(200);
      expect(res.body.email).toBe(user.email);
    } finally {
      delete process.env.DEVICE_VERIFICATION_EXEMPT_EMAILS;
    }
  });

  /** THE SECOND FACTOR WAS OPTIONAL ON EVERY ACCOUNT THE EMAIL GATE STOOD DOWN FOR.
   *
   * standDownButRememberDevice trusted a first-seen device BEFORE the authenticator code was
   * entered, so a stolen password needed two attempts: the first was asked for the code and
   * failed it, and the second found the device already on file, was `recognized`, and
   * mayShortCircuitMfa skipped the code. Exempt accounts (the App Review logins, an operator
   * exemption for a day), every box with no email provider, and the whole platform under the
   * kill switch. The device is remembered by verify-login now, after the code. */
  it("an exempt account with an authenticator owes the code until the code is entered, then its device is remembered", async () => {
    const secret = generateSecret();
    const user = await makeLoginableUser({ role: "coach", mfaEnabled: true, mfaSecret: secret });
    process.env.DEVICE_VERIFICATION_EXEMPT_EMAILS = user.email;
    try {
      const phone = new TestClient(server.baseUrl);
      // The login limiter is per IP and this file is already at its budget; trust proxy is 1,
      // so a forwarded address is what the limiter keys on. Nothing about the device gate
      // reads the IP.
      const ip = { "x-forwarded-for": "203.0.113.77" };
      const login = () => phone.post("/api/auth/login", { email: user.email, password: TEST_PASSWORD }, ip);
      const first = await login();
      expect(first.status).toBe(200);
      expect(first.body.mfaRequired).toBe(true);
      expect(phone.hasSessionCookie()).toBe(false);

      // The attack: the same device, the password again, no code ever entered. Before the fix
      // this answered with a session.
      const again = await login();
      expect(again.body.mfaRequired).toBe(true);
      expect(again.body.email).toBeUndefined();
      expect(phone.hasSessionCookie()).toBe(false);
      const list = await db.select().from(trustedDevices).where(eq(trustedDevices.userId, user.id));
      expect(list.length).toBe(0);

      const wrong = await phone.post("/api/auth/mfa/verify-login", { mfaToken: again.body.mfaToken, code: "000000" }, ip);
      expect(wrong.status).toBe(401);
      expect(phone.hasSessionCookie()).toBe(false);

      const code = await generate({ secret });
      const right = await phone.post("/api/auth/mfa/verify-login", { mfaToken: again.body.mfaToken, code }, ip);
      expect(right.status).toBe(200);
      expect(right.body.email).toBe(user.email);
      expect(phone.hasSessionCookie()).toBe(true);

      // The code proved the holder; from here the device is known and skips the code, which
      // is the behaviour the 2026-09-21 fix was for.
      await phone.post("/api/auth/logout");
      const third = await login();
      expect(third.status).toBe(200);
      expect(third.body.mfaRequired).toBeUndefined();
      expect(third.body.email).toBe(user.email);
    } finally {
      delete process.env.DEVICE_VERIFICATION_EXEMPT_EMAILS;
    }
  });

  it("signing up trusts the device the account was created on", async () => {
    const browser = new TestClient(server.baseUrl);
    const email = `signup-${Date.now()}@example.test`;
    const signup = await browser.post("/api/auth/signup", {
      email,
      password: TEST_PASSWORD,
      name: "New Coach",
      role: "coach",
      dateOfBirth: "1990-01-01",
      agreedToTerms: true,
      termsInitials: "TA",
      // A coach signup picks its plan here -- see server/plan-at-signup.itest.ts. Nothing to do
      // with the device gate; without it the route 400s before this test's subject is reached.
      expectedAthletes: 25,
    });
    if (signup.status !== 201) {
      throw new Error(`signup did not succeed: ${signup.status} ${JSON.stringify(signup.body)}`);
    }
    // No approval email went out for the account's own first device, and it
    // is on the trusted list as this device.
    expect(testOutbox.some((m) => m.subject.includes("New device"))).toBe(false);
    const list = await browser.get("/api/auth/trusted-devices");
    expect(list.status).toBe(200);
    expect(list.body.some((d: any) => d.isCurrent)).toBe(true);
  });
});

/** THE AUTHENTICATOR APP IS THE SECOND DOOR WHEN THE EMAIL DOES NOT ARRIVE (2026-11-13).
 *
 * Scott, with Outlook down and the approval email stuck: email stays the default, and a button
 * switches the waiting device to a code from the authenticator app. These drive the real login
 * route and the real approval row, because what has to hold is between them: a wrong code does
 * not open the door, a right one signs the waiting device in and spends the attempt so the
 * emailed link can no longer decide it, and an account with no authenticator is never offered
 * the button and is refused if it asks anyway. */
describe("the authenticator approves a new device in place of the email", () => {
  // The login limiter is per IP and this file spends its budget early; trust proxy is 1.
  const ip = { "x-forwarded-for": "203.0.113.91" };

  it("offers the authenticator only to an account that has one", async () => {
    const plain = await makeLoginableUser({ role: "athlete" });
    const res = await new TestClient(server.baseUrl).post("/api/auth/login", { email: plain.email, password: TEST_PASSWORD }, ip);
    expect(res.body.deviceApprovalRequired).toBe(true);
    expect(res.body.authenticatorAvailable).toBe(false);
    expect(res.body.emailSent).toBe(true);
    const refused = await new TestClient(server.baseUrl).post(
      "/api/auth/device-approval/authenticator",
      { pollToken: res.body.pollToken, code: "123456" },
      ip,
    );
    expect(refused.status).toBe(400);
  });

  it("refuses a wrong code, signs in on the right one, trusts the device, and spends the attempt", async () => {
    const secret = generateSecret();
    const user = await makeLoginableUser({ role: "admin", mfaEnabled: true, mfaSecret: secret });
    const phone = new TestClient(server.baseUrl);
    const first = await phone.post("/api/auth/login", { email: user.email, password: TEST_PASSWORD }, ip);
    expect(first.body.deviceApprovalRequired).toBe(true);
    expect(first.body.authenticatorAvailable).toBe(true);
    const { token } = lastApprovalLink();

    const wrong = await phone.post("/api/auth/device-approval/authenticator", { pollToken: first.body.pollToken, code: "000000" }, ip);
    expect(wrong.status).toBe(401);
    expect(phone.hasSessionCookie()).toBe(false);

    const code = await generate({ secret });
    const right = await phone.post("/api/auth/device-approval/authenticator", { pollToken: first.body.pollToken, code }, ip);
    expect(right.status).toBe(200);
    expect(right.body.email).toBe(user.email);
    expect(right.body.mfaRequired).toBeUndefined();
    expect(phone.hasSessionCookie()).toBe(true);
    const me = await phone.get("/api/auth/me");
    expect(me.status).toBe(200);

    // The device is remembered, exactly as an emailed approval would have left it.
    const list = await db.select().from(trustedDevices).where(eq(trustedDevices.userId, user.id));
    expect(list.length).toBe(1);

    // The attempt is spent: the emailed link can no longer decide it, and it cannot be used twice.
    const decide = await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "approve" });
    expect(decide.status).toBe(409);
    const again = await new TestClient(server.baseUrl).post(
      "/api/auth/device-approval/authenticator",
      { pollToken: first.body.pollToken, code },
      ip,
    );
    expect(again.status).toBe(409);
  });

  it("a denied attempt cannot be rescued with a code", async () => {
    const secret = generateSecret();
    const user = await makeLoginableUser({ role: "coach", mfaEnabled: true, mfaSecret: secret });
    const phone = new TestClient(server.baseUrl);
    const first = await phone.post("/api/auth/login", { email: user.email, password: TEST_PASSWORD }, ip);
    const { token } = lastApprovalLink();
    const deny = await new TestClient(server.baseUrl).post("/api/auth/device-approval/decide", { token, decision: "deny" });
    expect(deny.status).toBe(200);
    const code = await generate({ secret });
    const late = await phone.post("/api/auth/device-approval/authenticator", { pollToken: first.body.pollToken, code }, ip);
    expect(late.status).toBe(403);
    expect(phone.hasSessionCookie()).toBe(false);
  });
});
