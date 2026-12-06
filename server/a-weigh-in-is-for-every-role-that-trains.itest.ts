import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { bodyMetrics } from "@shared/schema";
import { makeAthlete, resetDatabase } from "./test-support/fixtures";
import {
  addToRoster,
  loginAs,
  makeLoginableUser,
  startTestServer,
  type TestServer,
} from "./test-support/http-app";
import { storage } from "./storage";

/**
 * Scott, 2026-12-06: "coaches could log weights that's fine", and on body fat, "hide 3 for
 * minors". The weigh-in routes were athlete-only, an entry could not be corrected, and body fat
 * was stored for anybody. Driven through the real routes on real Postgres.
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

const ENTRY = { date: "2026-12-01", weight: 201.4, weightUnit: "lbs" as const, bodyFatPercent: 14.5 };

describe("a weigh-in is for every role that trains", () => {
  for (const role of ["athlete", "coach", "admin"] as const) {
    it(`a ${role} logs, reads, corrects and deletes their own weigh-in`, async () => {
      const me = await makeLoginableUser({ role });
      const client = await loginAs(server.baseUrl, me);

      const created = await client.post("/api/athlete/body-metrics", ENTRY);
      expect(created.status).toBe(201);
      expect(created.body.bodyFatPercent).toBe(14.5);

      const list = await client.get("/api/athlete/body-metrics");
      expect(list.status).toBe(200);
      expect(list.body).toHaveLength(1);

      const edited = await client.patch(`/api/athlete/body-metrics/${created.body.id}`, {
        date: "2026-12-02",
        weight: 91.2,
        weightUnit: "kg",
        bodyFatPercent: null,
      });
      expect(edited.status).toBe(200);
      const [row] = await db.select().from(bodyMetrics).where(eq(bodyMetrics.id, created.body.id));
      expect(row).toMatchObject({ athleteId: me.id, date: "2026-12-02", weight: 91.2, weightUnit: "kg", bodyFatPercent: null });

      const removed = await client.delete(`/api/athlete/body-metrics/${created.body.id}`);
      expect(removed.status).toBe(204);
      expect((await client.get("/api/athlete/body-metrics")).body).toEqual([]);
    });
  }

  it("a guardian is refused: they do not train", async () => {
    const guardian = await makeLoginableUser({ role: "guardian" });
    const client = await loginAs(server.baseUrl, guardian);
    expect((await client.get("/api/athlete/body-metrics")).status).toBe(403);
    expect((await client.post("/api/athlete/body-metrics", ENTRY)).status).toBe(403);
  });

  it("nobody corrects or deletes somebody else's entry", async () => {
    const owner = await makeLoginableUser({ role: "coach" });
    const other = await makeLoginableUser({ role: "coach" });
    const mine = await storage.createBodyMetric(owner.id, ENTRY);
    const client = await loginAs(server.baseUrl, other);

    const edit = await client.patch(`/api/athlete/body-metrics/${mine.id}`, { date: "2026-12-03", weight: 1, weightUnit: "lbs" });
    expect(edit.status).toBe(404);
    await client.delete(`/api/athlete/body-metrics/${mine.id}`);
    const [row] = await db.select().from(bodyMetrics).where(eq(bodyMetrics.id, mine.id));
    expect(row.weight).toBe(201.4);
  });

  it("an edit that sends no body fat key leaves the stored one alone", async () => {
    const me = await makeLoginableUser({ role: "athlete" });
    const mine = await storage.createBodyMetric(me.id, ENTRY);
    const client = await loginAs(server.baseUrl, me);
    const edit = await client.patch(`/api/athlete/body-metrics/${mine.id}`, { date: ENTRY.date, weight: 199, weightUnit: "lbs" });
    expect(edit.status).toBe(200);
    expect(edit.body.bodyFatPercent).toBe(14.5);
  });

  it("a coach corrects a roster athlete's entry, and not one off their roster", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const onRoster = await makeAthlete({ dateOfBirth: "1998-03-03" });
    const stranger = await makeAthlete({ dateOfBirth: "1998-03-03" });
    await addToRoster(coach.id, onRoster.id);
    const theirs = await storage.createBodyMetric(onRoster.id, ENTRY);
    const notMine = await storage.createBodyMetric(stranger.id, ENTRY);
    const client = await loginAs(server.baseUrl, coach);

    const fixed = await client.patch(`/api/coach/roster/${onRoster.id}/body-metrics/${theirs.id}`, { date: ENTRY.date, weight: 210, weightUnit: "lbs" });
    expect(fixed.status).toBe(200);
    expect(fixed.body.weight).toBe(210);
    // The coach's editor sends no body fat, so the athlete's own value stays.
    expect(fixed.body.bodyFatPercent).toBe(14.5);

    expect((await client.patch(`/api/coach/roster/${stranger.id}/body-metrics/${notMine.id}`, { date: ENTRY.date, weight: 1, weightUnit: "lbs" })).status).toBe(404);
    // An id that belongs to another athlete, addressed through one who IS on the roster.
    expect((await client.patch(`/api/coach/roster/${onRoster.id}/body-metrics/${notMine.id}`, { date: ENTRY.date, weight: 1, weightUnit: "lbs" })).status).toBe(404);
    const [row] = await db.select().from(bodyMetrics).where(eq(bodyMetrics.id, notMine.id));
    expect(row.weight).toBe(201.4);
  });

  describe("body fat is hidden for a minor", () => {
    const sixteen = () => {
      const d = new Date();
      d.setFullYear(d.getFullYear() - 16);
      return d.toISOString().slice(0, 10);
    };

    it("is not stored on a new entry or an edit", async () => {
      const minor = await makeAthlete({ dateOfBirth: sixteen() });
      const created = await storage.createBodyMetric(minor.id, ENTRY);
      expect(created.bodyFatPercent).toBeNull();
      const edited = await storage.updateBodyMetric(minor.id, created.id, { ...ENTRY, bodyFatPercent: 22 });
      expect(edited?.bodyFatPercent).toBeNull();
      expect(edited?.weight).toBe(201.4);
    });

    it("a value stored before the rule is not sent to the athlete's coach", async () => {
      const coach = await makeLoginableUser({ role: "coach" });
      const minor = await makeAthlete({ dateOfBirth: sixteen() });
      await addToRoster(coach.id, minor.id);
      await db.insert(bodyMetrics).values({ athleteId: minor.id, date: "2026-10-01", weight: 150, weightUnit: "lbs", bodyFatPercent: 18 });
      const client = await loginAs(server.baseUrl, coach);
      const list = await client.get(`/api/coach/roster/${minor.id}/body-metrics`);
      expect(list.status).toBe(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0].weight).toBe(150);
      expect(list.body[0].bodyFatPercent).toBeNull();
    });

    it("an athlete with no birthday on file is treated as a minor; a coach with none is not", async () => {
      const athlete = await makeAthlete({ dateOfBirth: null });
      expect((await storage.createBodyMetric(athlete.id, ENTRY)).bodyFatPercent).toBeNull();
      const coach = await makeLoginableUser({ role: "coach", dateOfBirth: null });
      expect((await storage.createBodyMetric(coach.id, ENTRY)).bodyFatPercent).toBe(14.5);
    });
  });
});
