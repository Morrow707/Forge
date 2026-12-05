/* eslint-disable ts-patterns/no-magic-numbers -- test fixtures are literal vendor payloads */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  coachAthletes,
  guardianLinks,
  coachStaff,
  consentRecords,
  deviceAthleteLinks,
  deviceConnections,
  deviceReadings,
  teamMembers,
  teams,
  users,
  workoutLogEntries,
  workoutLogs,
  workoutSetEntries,
} from "@shared/schema";
import { db } from "./db";
import { makeAssignedProgram, makeExercise, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestClient, type TestServer } from "./test-support/http-app";
import { setDeviceFetchForTests, syncConnection } from "./device-integrations";
import { isEncryptedField } from "./field-encryption";
import type { FetchLike } from "./device-adapters";

/* DEVICE INTEGRATIONS ON REAL POSTGRES (2026-11-21), through the real routes and the real
 * GymAware and Hawkin adapters, with a fake vendor behind the injected fetch:
 *   - the head coach connects GymAware; the key is stored encrypted; a sync stores readings for
 *     athletes matched by name, lists the one it cannot match, and a second sync stores nothing new;
 *   - linking the unmatched athlete pulls their readings on the next sync;
 *   - counsel's rule (2026-12-05): an athlete 13 or older who turned tracking off, has no biometric
 *     consent, or whose guardian withdrew, has readings STORED for the coach and hidden from every
 *     admin surface; an under-13 athlete gets nothing stored without a linked guardian's verified,
 *     unwithdrawn consent;
 *   - a CSV upload previews, imports, shows the rows it could not match, and a re-upload adds nothing;
 *   - an assistant cannot connect; a narrowed assistant cannot read an athlete outside their team,
 *     and a coach from another program cannot read at all;
 *   - the admin pairing export pairs a camera set with the GymAware set that measured it. */

const HTTP = { ok: 200, created: 201, badRequest: 400, forbidden: 403, notFound: 404 } as const;
const GA = "https://cloud.gymaware.com";
const NOW_S = Math.floor(Date.now() / 1000);

let server: TestServer;
let primary: Awaited<ReturnType<typeof makeLoginableUser>>;
let staff: Awaited<ReturnType<typeof makeLoginableUser>>;
let outsider: Awaited<ReturnType<typeof makeLoginableUser>>;
let admin: Awaited<ReturnType<typeof makeLoginableUser>>;
let jordan: Awaited<ReturnType<typeof makeLoginableUser>>;
let sam: Awaited<ReturnType<typeof makeLoginableUser>>;
let optedOut: Awaited<ReturnType<typeof makeLoginableUser>>;
let noConsent: Awaited<ReturnType<typeof makeLoginableUser>>;
let kid: Awaited<ReturnType<typeof makeLoginableUser>>;
let kidVerified: Awaited<ReturnType<typeof makeLoginableUser>>;
let teenWithdrawn: Awaited<ReturnType<typeof makeLoginableUser>>;
let guardian: Awaited<ReturnType<typeof makeLoginableUser>>;
let formerGuardian: Awaited<ReturnType<typeof makeLoginableUser>>;
let primaryClient: TestClient;
let staffClient: TestClient;
let outsiderClient: TestClient;
let adminClient: TestClient;

/** What the fake GymAware account holds. "g-sam" is listed under a name no Forge athlete has. */
let gaSets: Record<string, unknown>[] = [];
const gaAthletes = [
  { athleteReference: "g-jordan", firstName: "Jordan", lastName: "Reyes" },
  { athleteReference: "g-sam", displayName: "Sammy L" },
  { athleteReference: "g-opt", firstName: "Opted", lastName: "Out" },
  { athleteReference: "g-none", firstName: "No", lastName: "Consent" },
  { athleteReference: "g-kid", firstName: "Kid", lastName: "Unverified" },
  { athleteReference: "g-kidv", firstName: "Kid", lastName: "Verified" },
  { athleteReference: "g-teen", firstName: "Teen", lastName: "Withdrawn" },
];

/** A date of birth `years` old today, less a day so the birthday has passed. */
const bornYearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

const gymawareSet = (reference: string, athleteReference: string, recordedS: number, meanVelocities: number[]) => ({
  reference,
  recorded: recordedS,
  modified: recordedS,
  athleteReference,
  exerciseName: "Back Squat",
  barWeight: 100,
  repCount: meanVelocities.length,
  reps: meanVelocities.map((v, i) => ({ REPNUM: i + 1, meanVelocity: v, peakVelocity: v + 0.4 })),
});

const fakeVendor: FetchLike = async (url, init) => {
  const lines = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n");
  const auth = init?.headers?.Authorization ?? "";
  const good = auth === `Basic ${Buffer.from("ACC:good-token").toString("base64")}`;
  if (!good) return { ok: false, status: 401, text: async () => "" };
  if (url.startsWith(`${GA}/api/athletes`)) return { ok: true, status: 200, text: async () => lines(gaAthletes) };
  if (url.startsWith(`${GA}/api/reps`)) return { ok: true, status: 200, text: async () => lines(gaSets) };
  return { ok: false, status: 404, text: async () => "" };
};

async function giveBiometricConsent(userId: number) {
  await db.insert(consentRecords).values({
    userId,
    consentType: "biometric_waiver",
    documentText: "Video and Biometric Consent (test)",
    documentVersion: "test",
  });
}

beforeAll(async () => {
  await resetDatabase();
  setDeviceFetchForTests(fakeVendor);
  server = await startTestServer();
  primary = await makeLoginableUser({ role: "coach", name: "Head Coach" } as never);
  staff = await makeLoginableUser({ role: "coach", name: "Assistant" } as never);
  outsider = await makeLoginableUser({ role: "coach", name: "Other Program" } as never);
  admin = await makeLoginableUser({ role: "admin", name: "Admin" } as never);
  jordan = await makeLoginableUser({ role: "athlete", name: "Jordan Reyes" } as never);
  sam = await makeLoginableUser({ role: "athlete", name: "Sam Lee" } as never);
  optedOut = await makeLoginableUser({ role: "athlete", name: "Opted Out" } as never);
  noConsent = await makeLoginableUser({ role: "athlete", name: "No Consent" } as never);
  kid = await makeLoginableUser({ role: "athlete", name: "Kid Unverified", dateOfBirth: bornYearsAgo(11) } as never);
  kidVerified = await makeLoginableUser({ role: "athlete", name: "Kid Verified", dateOfBirth: bornYearsAgo(11) } as never);
  teenWithdrawn = await makeLoginableUser({ role: "athlete", name: "Teen Withdrawn", dateOfBirth: bornYearsAgo(15) } as never);
  guardian = await makeLoginableUser({ role: "guardian", name: "Parent" } as never);
  formerGuardian = await makeLoginableUser({ role: "guardian", name: "Former Parent" } as never);
  // The verified kid's guardian is linked and their card check is on file; the unverified kid's
  // guardian is linked with no check. The teen's guardian withdrew, which removes the link.
  await db.insert(guardianLinks).values([
    { athleteId: kidVerified.id, guardianId: guardian.id },
    { athleteId: kid.id, guardianId: formerGuardian.id },
  ]);
  await db.insert(consentRecords).values([
    {
      userId: kidVerified.id,
      consentType: "guardian_payment_verification",
      documentText: "Guardian card check (test)",
      documentVersion: "test",
      givenByUserId: guardian.id,
    },
    {
      userId: teenWithdrawn.id,
      consentType: "biometric_waiver",
      documentText: "WITHDRAWN 2026-12-01T00:00:00Z\n\nConsent previously given under the following text was withdrawn by the linked guardian:\n\ntest",
      documentVersion: "test",
      givenByUserId: formerGuardian.id,
    },
  ]);
  await db.insert(coachStaff).values({ primaryCoachId: primary.id, staffCoachId: staff.id });
  await db
    .insert(coachAthletes)
    .values([jordan, sam, optedOut, noConsent, kid, kidVerified, teenWithdrawn].map((a) => ({ coachId: primary.id, athleteId: a.id })));
  await Promise.all([jordan, sam, optedOut, kid, kidVerified].map((a) => giveBiometricConsent(a.id)));
  await db.update(users).set({ trackingOptOut: true }).where(eq(users.id, optedOut.id));
  await db.update(users).set({ trackingOptOut: false }).where(eq(users.id, noConsent.id));
  // The assistant is assigned to a team holding Sam only, so Jordan is outside their scope.
  const [team] = await db.insert(teams).values({ coachId: primary.id, name: "Sprinters", code: "DEVT01" }).returning();
  await db.insert(teamMembers).values({ teamId: team.id, athleteId: sam.id });
  [primaryClient, staffClient, outsiderClient, adminClient] = await Promise.all(
    [primary, staff, outsider, admin].map((u) => loginAs(server.baseUrl, u)),
  );
  const assign = await primaryClient.request("PUT", `/api/coach/teams/${team.id}/coaches`, { body: { coachIds: [staff.id] } });
  expect(assign.status).toBe(HTTP.ok);
});

afterAll(async () => {
  setDeviceFetchForTests(null);
  await server.close();
});

beforeEach(async () => {
  await db.delete(deviceReadings);
  await db.delete(deviceConnections);
  gaSets = [
    gymawareSet("set-j1", "g-jordan", NOW_S - 3600, [0.81, 0.79, 0.76]),
    gymawareSet("set-s1", "g-sam", NOW_S - 3500, [0.7, 0.68]),
    gymawareSet("set-o1", "g-opt", NOW_S - 3400, [0.6]),
    gymawareSet("set-n1", "g-none", NOW_S - 3300, [0.65]),
    gymawareSet("set-k1", "g-kid", NOW_S - 3200, [0.55]),
    gymawareSet("set-kv1", "g-kidv", NOW_S - 3100, [0.58]),
    gymawareSet("set-t1", "g-teen", NOW_S - 3000, [0.62]),
  ];
});

async function connectGymAware(client: TestClient = primaryClient) {
  return client.request("POST", "/api/coach/devices/connections", {
    body: { vendor: "gymaware", credentials: { accountId: "ACC", token: "good-token" } },
  });
}

/** What a sync stores: everyone but the unmatched Sam and the unverified under-13. */
const STORED = ["set-j1", "set-kv1", "set-n1", "set-o1", "set-t1"];
/** What an admin may see of it: only athletes with consent on file, tracking on, no withdrawal. */
const ADMIN_VISIBLE = ["set-j1", "set-kv1"];

const readingIds = async () => (await db.select({ id: deviceReadings.vendorReadingId }).from(deviceReadings)).map((r) => r.id).sort();

describe("device integrations", () => {
  it("connects GymAware with the key encrypted, stores matched athletes' sets, and lists the unmatched one", async () => {
    const res = await connectGymAware();
    expect(res.status).toBe(HTTP.created);
    expect(res.body.sync).toMatchObject({ status: "active", stored: STORED.length, unmatchedReadings: 1 });
    const [conn] = await db.select().from(deviceConnections);
    expect(isEncryptedField(conn.credentials), "the token is stored encrypted").toBe(true);
    expect(conn.credentials).not.toContain("good-token");
    expect(await readingIds()).toEqual(STORED);

    const page = await primaryClient.request("GET", "/api/coach/devices");
    expect(page.status).toBe(HTTP.ok);
    expect(JSON.stringify(page.body)).not.toContain("good-token");
    expect(page.body.connections[0]).toMatchObject({ vendor: "gymaware", name: "GymAware", status: "active" });
    expect(page.body.unmatched.map((u: { vendorAthleteName: string }) => u.vendorAthleteName)).toEqual(["Sammy L"]);
  });

  it("a second sync of the same sets stores nothing new", async () => {
    await connectGymAware();
    const [conn] = await db.select().from(deviceConnections);
    await db.update(deviceConnections).set({ syncCursor: null }).where(eq(deviceConnections.id, conn.id));
    const again = await primaryClient.request("POST", `/api/coach/devices/connections/${conn.id}/sync`);
    expect(again.status).toBe(HTTP.ok);
    expect(again.body).toMatchObject({ stored: 0, alreadyHad: STORED.length });
    expect(await readingIds()).toEqual(STORED);
  });

  it("an athlete 13 or older with tracking off, no consent or a withdrawn guardian is stored for the coach and hidden from admins", async () => {
    await connectGymAware();
    expect(await readingIds()).toEqual(expect.arrayContaining(["set-o1", "set-n1", "set-t1"]));
    const optedDetail = await primaryClient.request("GET", `/api/coach/roster/${optedOut.id}/device-readings`);
    expect(optedDetail.body.readings).toHaveLength(1);
    expect(optedDetail.body.consentSentence).toContain("Forge administrators cannot see them");
    const teenDetail = await primaryClient.request("GET", `/api/coach/roster/${teenWithdrawn.id}/device-readings`);
    expect(teenDetail.body.readings).toHaveLength(1);
    expect(teenDetail.body.consentSentence).toContain("Forge administrators cannot see them");
    // An athlete with consent on file and tracking on carries no sentence at all.
    const jordanDetail = await primaryClient.request("GET", `/api/coach/roster/${jordan.id}/device-readings`);
    expect(jordanDetail.body.consentSentence).toBeNull();

    // Every admin surface leaves them out: the calibration export and the connection counts.
    const pairs = await adminClient.request("GET", "/api/admin/device-calibration/pairs");
    expect(pairs.body.deviceReadingsConsidered).toBe(ADMIN_VISIBLE.length);
    const health = await adminClient.request("GET", "/api/admin/device-connections");
    expect(health.body.connections[0].readings).toBe(ADMIN_VISIBLE.length);
  });

  it("an under-13 athlete gets nothing stored without a linked guardian's verified consent, and the coach is told", async () => {
    const res = await connectGymAware();
    const reasons = Object.fromEntries(
      res.body.sync.skippedForConsent.map((s: { athleteId: number; reason: string }) => [s.athleteId, s.reason]),
    );
    expect(reasons).toEqual({ [kid.id]: "under_13_without_verified_guardian_consent" });
    expect(await readingIds()).not.toContain("set-k1");
    expect(await readingIds()).toContain("set-kv1");
    const detail = await primaryClient.request("GET", `/api/coach/roster/${kid.id}/device-readings`);
    expect(detail.body.readings).toEqual([]);
    expect(detail.body.consentSentence).toContain("under 13");
  });

  it("a minor's guardian reads the same equipment readings; another guardian cannot", async () => {
    await connectGymAware();
    const parent = await loginAs(server.baseUrl, guardian);
    const res = await parent.request("GET", `/api/guardian/athletes/${kidVerified.id}/device-readings`);
    expect(res.status).toBe(HTTP.ok);
    expect(res.body.readings).toHaveLength(1);
    expect(res.body.summary[0]).toMatchObject({ exercise: "Back Squat" });
    // A child this guardian is not linked to is a 404 with nothing in it.
    expect((await parent.request("GET", `/api/guardian/athletes/${kid.id}/device-readings`)).status).toBe(HTTP.notFound);
  });

  it("linking the unmatched athlete pulls their sets on the next sync", async () => {
    await connectGymAware();
    const page = await primaryClient.request("GET", "/api/coach/devices");
    const linkId = page.body.unmatched[0].linkId;
    const put = await primaryClient.request("PUT", `/api/coach/devices/links/${linkId}`, { body: { athleteId: sam.id } });
    expect(put.status).toBe(HTTP.ok);
    const [conn] = await db.select().from(deviceConnections);
    expect(conn.syncCursor, "a new link re-reads the lookback window").toBeNull();
    const sync = await syncConnection(conn.id);
    expect(sync.stored).toBe(1);
    expect(await readingIds()).toEqual([...STORED, "set-s1"].sort());
    const [link] = await db.select().from(deviceAthleteLinks).where(eq(deviceAthleteLinks.id, linkId));
    expect(link.matchedBy).toBe("coach");
    await db.update(deviceAthleteLinks).set({ athleteId: null, matchedBy: null }).where(eq(deviceAthleteLinks.id, linkId));
  });

  it("shows the coach an athlete's readings with the device's numbers, derived on read", async () => {
    await connectGymAware();
    const res = await primaryClient.request("GET", `/api/coach/roster/${jordan.id}/device-readings`);
    expect(res.status).toBe(HTTP.ok);
    expect(res.body.consentSentence).toBeNull();
    expect(res.body.readings[0]).toMatchObject({ deviceName: "GymAware", exerciseName: "Back Squat", metricKind: "bar_velocity_set" });
    expect(res.body.readings[0].numbers.meanVelocityMps).toBeCloseTo((0.81 + 0.79 + 0.76) / 3, 6);
    expect(res.body.readings[0].numbers.loadKg).toBe(100);
  });

  it("a bad key is refused with the vendor's sentence and nothing is stored", async () => {
    const res = await primaryClient.request("POST", "/api/coach/devices/connections", {
      body: { vendor: "gymaware", credentials: { accountId: "ACC", token: "wrong" } },
    });
    expect(res.status).toBe(HTTP.badRequest);
    expect(res.body.message).toContain("refused the key");
    expect(await db.select().from(deviceConnections)).toHaveLength(0);
  });

  it("a vendor awaiting partner access is stored as such and never syncs", async () => {
    const res = await primaryClient.request("POST", "/api/coach/devices/connections", {
      body: { vendor: "vald", credentials: { clientId: "c", clientSecret: "s", organizationId: "o" } },
    });
    expect(res.status).toBe(HTTP.created);
    expect(res.body.sync).toMatchObject({ status: "awaiting_partner_access", stored: 0 });
    expect(res.body.sync.message).toContain("applied");
    expect(await db.select().from(deviceReadings)).toHaveLength(0);
  });

  it("only the head coach connects; an assistant is refused", async () => {
    expect((await connectGymAware(staffClient)).status).toBe(HTTP.forbidden);
    expect(await db.select().from(deviceConnections)).toHaveLength(0);
  });

  it("an assistant narrowed to a team cannot read an athlete outside it, and another program cannot read at all", async () => {
    await connectGymAware();
    expect((await staffClient.request("GET", `/api/coach/roster/${jordan.id}/device-readings`)).status).toBe(HTTP.notFound);
    expect((await staffClient.request("GET", `/api/coach/roster/${sam.id}/device-readings`)).status).toBe(HTTP.ok);
    expect((await outsiderClient.request("GET", `/api/coach/roster/${jordan.id}/device-readings`)).status).toBe(HTTP.notFound);
    const staffPage = await staffClient.request("GET", "/api/coach/devices");
    expect(staffPage.body.canManage).toBe(false);
    expect(staffPage.body.linked.map((l: { athleteId: number }) => l.athleteId)).not.toContain(jordan.id);
    const outsiderPage = await outsiderClient.request("GET", "/api/coach/devices");
    expect(outsiderPage.body.connections).toEqual([]);
  });

  it("imports a CSV, shows the rows it could not match, and a second upload adds nothing", async () => {
    const csv = [
      "Athlete,Date,Exercise,Load (lb),Mean Velocity,Peak Velocity",
      `Jordan Reyes,${new Date().toISOString()},Bench Press,185,0.55,0.9`,
      `Somebody Else,${new Date().toISOString()},Bench Press,135,0.6,1.0`,
      `Opted Out,${new Date().toISOString()},Bench Press,135,0.6,1.0`,
      `Kid Unverified,${new Date().toISOString()},Bench Press,95,0.6,1.0`,
    ].join("\n");
    const preview = await primaryClient.request("POST", "/api/coach/devices/csv/preview", { body: { csv, deviceName: "OVR Velocity" } });
    expect(preview.status).toBe(HTTP.ok);
    expect(preview.body.totals).toMatchObject({ rows: 4, ready: 2, unmatched: 1, consent: 1 });
    expect(preview.body.unmatchedRows.map((r: { athleteName: string }) => r.athleteName)).toEqual(["Somebody Else"]);
    const body = { csv, deviceName: "OVR Velocity", mapping: preview.body.mapping };
    const imported = await primaryClient.request("POST", "/api/coach/devices/csv/import", { body });
    // The opted-out adult's row is stored (hidden from admins); the unverified under-13's is not.
    expect(imported.body.imported).toBe(2);
    expect(imported.body.notImported.map((r: { athleteName: string }) => r.athleteName).sort()).toEqual(["Kid Unverified", "Somebody Else"]);
    const again = await primaryClient.request("POST", "/api/coach/devices/csv/import", { body });
    expect(again.body).toMatchObject({ imported: 0, alreadyHad: 2 });
    const readings = await primaryClient.request("GET", `/api/coach/roster/${jordan.id}/device-readings`);
    expect(readings.body.readings[0]).toMatchObject({ deviceName: "OVR Velocity", vendor: "csv" });
    expect(readings.body.readings[0].numbers.meanVelocityMps).toBe(0.55);
  });

  it("a CSV row the coach assigns by hand imports for that athlete", async () => {
    const csv = ["Athlete,Date,Mean Velocity", `S. Lee,${new Date().toISOString()},0.7`].join("\n");
    const preview = await primaryClient.request("POST", "/api/coach/devices/csv/preview", { body: { csv } });
    const imported = await primaryClient.request("POST", "/api/coach/devices/csv/import", {
      body: { csv, mapping: preview.body.mapping, athleteForRow: { "2": sam.id } },
    });
    expect(imported.body.imported).toBe(1);
    const [row] = await db.select().from(deviceReadings);
    expect(row.athleteId).toBe(sam.id);
  });

  it("the admin export pairs a camera set with the GymAware set that measured it, and lists connection health", async () => {
    await connectGymAware();
    const exercise = await makeExercise(primary.id, { name: "Back Squat" });
    const { assignment, day, programExercises } = await makeAssignedProgram({ coachId: primary.id, athleteId: jordan.id, exerciseIds: [exercise.id] });
    const [log] = await db
      .insert(workoutLogs)
      .values({ assignmentId: assignment.id, programDayId: day.id, athleteId: jordan.id, date: new Date().toISOString().slice(0, 10) })
      .returning();
    const [entry] = await db.insert(workoutLogEntries).values({ workoutLogId: log.id, programExerciseId: programExercises[0].id, exerciseId: exercise.id }).returning();
    await db.insert(workoutSetEntries).values({
      logEntryId: entry.id,
      setNumber: 1,
      reps: "3",
      weight: "225",
      meanVelocityMps: 0.8,
      peakVelocityMps: 1.2,
      romCm: 70,
      videoUploadedAt: new Date((NOW_S - 3590) * 1000),
      repBreakdown: [
        { repNumber: 1, meanVelocityMps: 0.84, peakVelocityMps: 1.25, romCm: 70 },
        { repNumber: 2, meanVelocityMps: 0.79, peakVelocityMps: 1.19, romCm: 70 },
        { repNumber: 3, meanVelocityMps: 0.76, peakVelocityMps: 1.14, romCm: 70 },
      ],
    });
    expect((await primaryClient.request("GET", "/api/admin/device-calibration/pairs")).status).toBe(HTTP.forbidden);
    const res = await adminClient.request("GET", "/api/admin/device-calibration/pairs");
    expect(res.status).toBe(HTTP.ok);
    expect(res.body.pairs).toHaveLength(1);
    const pair = res.body.pairs[0];
    expect(pair).toMatchObject({ athlete: "Athlete 1", deviceName: "GymAware", exerciseNamesAgree: true, cameraRepCount: 3, sensorRepCount: 3 });
    expect(pair.athleteId, "no id that resolves to a person").toBeUndefined();
    expect(pair.reps[0].meanVelocity.errorPct).toBeCloseTo((0.84 / 0.81 - 1) * 100, 6);
    const health = await adminClient.request("GET", "/api/admin/device-connections");
    expect(health.body.connections[0]).toMatchObject({ vendor: "gymaware", status: "active", readings: ADMIN_VISIBLE.length, unmatched: 1 });
    expect(JSON.stringify(health.body)).not.toContain("credentials");
  });

  it("a vendor failure is recorded on the connection and never thrown out of the sync", async () => {
    await connectGymAware();
    const [conn] = await db.select().from(deviceConnections);
    setDeviceFetchForTests(async () => ({ ok: false, status: 503, text: async () => "" }));
    try {
      const out = await syncConnection(conn.id);
      expect(out.status).toBe("error");
      const [after] = await db.select().from(deviceConnections).where(eq(deviceConnections.id, conn.id));
      expect(after.status).toBe("error");
      expect(after.lastError).toContain("503");
    } finally {
      setDeviceFetchForTests(fakeVendor);
    }
  });
});
