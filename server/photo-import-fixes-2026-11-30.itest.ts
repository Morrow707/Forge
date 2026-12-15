import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import {
  bodyMetrics,
  coachStaff,
  importedTestingData,
  injuryHistory,
  provisionalAthletes,
  teamCoaches,
  teamMembers,
  teams,
  testingResults,
  users,
} from "@shared/schema";
import { storage, readPhotoRows, testingDayRowSchema } from "./storage";
import { resetDatabase } from "./test-support/fixtures";
import { startTestServer, makeLoginableUser, addToRoster, loginAs, type TestServer, type TestClient } from "./test-support/http-app";

/**
 * THE PHOTO IMPORT AUDIT OF 2026-11-30, driven through the real routes on real Postgres.
 * Each case is a thing a coach lost without being told: a 3-cone time, an "already resolved"
 * tick, a number wiped by an empty box, an athlete whose claim link could never work.
 */
const OLD_SHEET_DAY = "2026-03-10";
const FORTY = 4.71;
const OLD_FORTY = 5.02;
const THREE_CONE = 7.12;
const BENCH = 225;
const MISREAD_FORTY = 480;
const WEIGHT = 182.5;
const HEIGHT_WITH_HALF_INCH = 70.5;
const ROUNDED_HEIGHT = 71;

describe("photo import fixes, 2026-11-30", () => {
  let server: TestServer;
  let coach: TestClient;
  let coachId: number;
  let athleteId: number;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
    const coachUser = await makeLoginableUser({ role: "coach", name: "Head Coach" });
    const athleteUser = await makeLoginableUser({ role: "athlete", name: "Dana Reyes" });
    coachId = coachUser.id;
    athleteId = athleteUser.id;
    await addToRoster(coachId, athleteId);
    coach = await loginAs(server.baseUrl, coachUser);
  });

  it("keeps a 3-cone time, and keeps the rest of a row when one cell is misread", () => {
    const read = readPhotoRows(testingDayRowSchema, [
      { nameOnSheet: "Dana Reyes", threeConeSeconds: THREE_CONE, fortyYardDash: MISREAD_FORTY, benchMaxLbs: BENCH },
      { fortyYardDash: FORTY },
    ]);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0].threeConeSeconds).toBe(THREE_CONE);
    expect(read.rows[0].benchMaxLbs).toBe(BENCH);
    expect(read.rows[0].fortyYardDash).toBeUndefined();
    expect(read.unreadable).toEqual(["a row with no name"]);
  });

  it("an emptied box never wipes a number, and a blank row is not counted as updated", async () => {
    await db.update(users).set({ fortyYardDash: FORTY, benchMaxLbs: BENCH }).where(eq(users.id, athleteId));
    const res = await coach.post("/api/coach/roster/testing-day/apply", {
      updates: [{ athleteId, fortyYardDash: null, benchMaxLbs: null, threeConeSeconds: THREE_CONE }],
    });
    expect(res.body).toEqual({ applied: 1, blank: 0 });
    const after = await db.query.users.findFirst({ where: eq(users.id, athleteId) });
    expect(after?.fortyYardDash).toBe(FORTY);
    expect(after?.benchMaxLbs).toBe(BENCH);
    expect(after?.threeConeSeconds).toBe(THREE_CONE);

    const blank = await coach.post("/api/coach/roster/testing-day/apply", {
      updates: [{ athleteId, fortyYardDash: null }],
    });
    expect(blank.body).toEqual({ applied: 0, blank: 1 });
  });

  it("an old sheet goes into the history on its own day and does not replace newer numbers", async () => {
    // Today's numbers are on record (a dated row exists for today).
    await coach.post("/api/coach/roster/testing-day/apply", { updates: [{ athleteId, fortyYardDash: FORTY }] });
    const res = await coach.post("/api/coach/roster/testing-day/apply", {
      updates: [{ athleteId, fortyYardDash: OLD_FORTY }],
      testedOn: OLD_SHEET_DAY,
    });
    expect(res.body.applied).toBe(1);
    const current = await db.query.users.findFirst({ where: eq(users.id, athleteId) });
    expect(current?.fortyYardDash).toBe(FORTY);
    const history = await db.select().from(testingResults).where(eq(testingResults.athleteId, athleteId));
    expect(history.find((r) => r.date === OLD_SHEET_DAY)?.fortyYardDash).toBe(OLD_FORTY);
    expect(history).toHaveLength(2);
  });

  it("an old sheet becomes the current numbers when nothing newer is on record", async () => {
    await coach.post("/api/coach/roster/testing-day/apply", {
      updates: [{ athleteId, fortyYardDash: OLD_FORTY }],
      testedOn: OLD_SHEET_DAY,
    });
    const current = await db.query.users.findFirst({ where: eq(users.id, athleteId) });
    expect(current?.fortyYardDash).toBe(OLD_FORTY);
  });

  it("an injury intake keeps the resolved tick and is not doubled by a second photo", async () => {
    const entries = [
      { athleteId, bodyPart: "Left ankle", occurredOn: "2025-09-02", resolved: true },
      { athleteId, bodyPart: "Right shoulder", occurredOn: "2026-01-15", resolved: false },
    ];
    const first = await coach.post("/api/coach/roster/injury-intake/apply", { entries });
    expect(first.body).toMatchObject({ applied: 2, alreadyOnFile: 0 });
    const second = await coach.post("/api/coach/roster/injury-intake/apply", { entries });
    expect(second.body).toMatchObject({ applied: 0, alreadyOnFile: 2 });
    const rows = await db.select().from(injuryHistory).where(eq(injuryHistory.athleteId, athleteId));
    expect(rows).toHaveLength(2);
    const ankle = rows.find((r) => r.bodyPart === "Left ankle");
    expect(ankle?.resolved).toBe(true);
    expect(ankle?.resolvedOn).toBeNull();
    expect(rows.find((r) => r.bodyPart === "Right shoulder")?.resolved).toBe(false);
  });

  it("a weigh-in sheet and a device printout photographed twice are stored once", async () => {
    const entries = [{ athleteId, date: "2026-11-30", weight: WEIGHT, weightUnit: "lbs" }];
    expect((await coach.post("/api/coach/roster/weigh-in/apply", { entries })).body).toEqual({ applied: 1, alreadyOnFile: 0 });
    expect((await coach.post("/api/coach/roster/weigh-in/apply", { entries })).body).toEqual({ applied: 0, alreadyOnFile: 1 });
    expect(await db.select().from(bodyMetrics).where(eq(bodyMetrics.athleteId, athleteId))).toHaveLength(1);

    const rows = [{ athleteId, date: "2026-11-30", exerciseName: "Back Squat", setNumber: 1, loadLbs: BENCH, velocityMps: 0.8 }];
    expect((await coach.post("/api/coach/roster/testing-data-import/apply", { rows })).body).toEqual({ applied: 1, alreadyOnFile: 0, photoKept: false, notSaved: [] });
    expect((await coach.post("/api/coach/roster/testing-data-import/apply", { rows })).body).toEqual({ applied: 0, alreadyOnFile: 1, photoKept: false, notSaved: [] });
    expect(await db.select().from(importedTestingData).where(eq(importedTestingData.athleteId, athleteId))).toHaveLength(1);
  });

  it("a player sheet with blank boxes and a half inch makes slots the athlete can claim", async () => {
    const rows = [
      { name: "Tatum Okafor", sport: "", position: "", heightIn: 0, bodyWeightLbs: 0 },
      { name: "Sam Lee", heightIn: HEIGHT_WITH_HALF_INCH, bodyWeightLbs: WEIGHT },
    ];
    const created = await coach.post("/api/coach/roster/player-intake/apply", { rows });
    expect(created.status).toBe(201);
    const slots = await db.select().from(provisionalAthletes);
    expect(slots).toHaveLength(2);
    const tatum = slots.find((s) => s.name === "Tatum Okafor")!;
    expect([tatum.sport, tatum.position, tatum.heightIn, tatum.bodyWeightLbs]).toEqual([null, null, null, null]);
    expect(slots.find((s) => s.name === "Sam Lee")?.heightIn).toBe(ROUNDED_HEIGHT);

    // The same sheet again: the same two codes, no second slots.
    const again = await coach.post("/api/coach/roster/player-intake/apply", { rows });
    expect(again.body.map((s: { claimCode: string }) => s.claimCode).sort()).toEqual(
      created.body.map((s: { claimCode: string }) => s.claimCode).sort(),
    );
    expect(await db.select().from(provisionalAthletes)).toHaveLength(2);
  });

  it("a slot stored with empty boxes before the fix can still be claimed", async () => {
    const [slot] = await db
      .insert(provisionalAthletes)
      .values({ coachId, claimCode: "OLDSLOT1", name: "Old Slot", sport: "", position: "", heightIn: 0, bodyWeightLbs: 0 })
      .returning();
    const res = await fetch(`${server.baseUrl}/api/claim/${slot.claimCode}/signup`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-device-id": "claim-device" },
      body: JSON.stringify({
        email: "old-slot@example.test",
        password: "Forge#2026",
        dateOfBirth: "1999-04-12",
        sport: "Football",
        position: "Wide Receiver",
        heightIn: 73,
        bodyWeightLbs: 185,
        agreedToTerms: true,
        termsInitials: "TA",
      }),
    });
    expect(res.status, await res.text().catch(() => "")).toBe(201);
  });

  it("the head coach sees an assistant's waiting slots, and a narrowed assistant keeps the athlete they signed up", async () => {
    const assistantUser = await makeLoginableUser({ role: "coach", name: "Assistant" });
    await db.insert(coachStaff).values({ primaryCoachId: coachId, staffCoachId: assistantUser.id });
    const [jv] = await db.insert(teams).values({ coachId, name: "JV", code: "JVJV01" }).returning();
    await db.insert(teamCoaches).values({ teamId: jv.id, coachId: assistantUser.id });
    const assistant = await loginAs(server.baseUrl, assistantUser);

    const made = await assistant.post("/api/coach/roster/player-intake/apply", { rows: [{ name: "New Kid" }] });
    expect(made.status).toBe(201);
    const seenByHead = await coach.get("/api/coach/roster/provisional");
    expect(seenByHead.body.map((s: { name: string }) => s.name)).toContain("New Kid");

    const claim = await storage.claimProvisionalAthlete(
      made.body[0].claimCode,
      {
        email: "new-kid@example.test",
        password: "Forge#2026",
        dateOfBirth: "1999-04-12",
        sport: "Football",
        position: "Guard",
        heightIn: 73,
        bodyWeightLbs: 185,
        agreedToTerms: true,
        termsInitials: "TA",
      },
      "terms",
    );
    if ("error" in claim) throw new Error(claim.error);
    const onTeam = await db.select().from(teamMembers).where(eq(teamMembers.athleteId, claim.user.id));
    expect(onTeam.map((m) => m.teamId)).toEqual([jv.id]);
    const roster = await assistant.get("/api/coach/roster");
    expect(roster.body.map((a: { id: number }) => a.id)).toContain(claim.user.id);
    expect(await db.select().from(provisionalAthletes)).toHaveLength(0);
  });
});
