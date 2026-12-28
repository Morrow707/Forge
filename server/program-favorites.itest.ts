/**
 * PROGRAM FAVORITES (2026-12-27) THROUGH THE REAL ROUTES ON REAL POSTGRES.
 *
 * A heart is one person's own mark on a program their own library lists. It is never anybody
 * else's, a program outside the library cannot be marked, and it goes with the program.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { programFavorites, programs, skillProgramFavorites, skillPrograms } from "@shared/schema";
import { db, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";
import { storage } from "./storage";

const OK = 200;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;

const emptyProgram = (name: string) => ({ name, description: null, blocks: [], weeks: [] });

describe("program favorites", () => {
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

  it("a coach and a Free Agent each keep their own hearts, and take them off again", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const mine = await storage.createProgramWithStructure(coach.id, emptyProgram("Coach Block"));
    const hers = await storage.createProgramWithStructure(freeAgent.id, emptyProgram("Her Plan"));
    const coachClient = await loginAs(server.baseUrl, coach);
    const athleteClient = await loginAs(server.baseUrl, freeAgent);

    expect((await coachClient.get("/api/program-favorites")).body).toEqual({ programIds: [] });
    const on = await coachClient.put(`/api/program-favorites/${mine.id}`, { favorite: true });
    expect(on.status).toBe(OK);
    expect(on.body).toEqual({ programIds: [mine.id] });
    // Twice is still once.
    await coachClient.put(`/api/program-favorites/${mine.id}`, { favorite: true });
    expect(await db.select().from(programFavorites)).toHaveLength(1);

    expect((await athleteClient.put(`/api/program-favorites/${hers.id}`, { favorite: true })).body).toEqual({ programIds: [hers.id] });
    // Neither sees the other's.
    expect((await coachClient.get("/api/program-favorites")).body).toEqual({ programIds: [mine.id] });
    expect((await athleteClient.get("/api/program-favorites")).body).toEqual({ programIds: [hers.id] });

    const off = await coachClient.put(`/api/program-favorites/${mine.id}`, { favorite: false });
    expect(off.body).toEqual({ programIds: [] });
    expect((await athleteClient.get("/api/program-favorites")).body).toEqual({ programIds: [hers.id] });
  });

  it("refuses a program that is not in the person's own library, and says nothing about it", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const otherCoach = await makeLoginableUser({ role: "coach" });
    const admin = await makeLoginableUser({ role: "admin" });
    const private_ = await storage.createProgramWithStructure(otherCoach.id, emptyProgram("Somebody Else's"));
    const unposted = await storage.createProgramWithStructure(admin.id, emptyProgram("Admin Draft"), { isPublished: false });
    const posted = await storage.createProgramWithStructure(admin.id, emptyProgram("Forge Template"), { isPublished: true });
    const client = await loginAs(server.baseUrl, coach);

    for (const id of [private_.id, unposted.id, 999_999]) {
      const res = await client.put(`/api/program-favorites/${id}`, { favorite: true });
      expect(res.status).toBe(NOT_FOUND);
      expect(res.body).toEqual({ message: "Program not found" });
    }
    expect((await client.put(`/api/program-favorites/${posted.id}`, { favorite: true })).status).toBe(OK);
    // An admin marks their own unposted draft.
    const adminClient = await loginAs(server.baseUrl, admin);
    expect((await adminClient.put(`/api/program-favorites/${unposted.id}`, { favorite: true })).status).toBe(OK);

    expect((await client.put(`/api/program-favorites/${posted.id}`, {})).status).toBe(BAD_REQUEST);
    expect((await client.put(`/api/program-favorites/abc`, { favorite: true })).status).toBe(BAD_REQUEST);
  });

  it("is not for a guardian, and a heart goes when the program is deleted", async () => {
    const guardian = await makeLoginableUser({ role: "guardian" });
    const guardianClient = await loginAs(server.baseUrl, guardian);
    expect((await guardianClient.get("/api/program-favorites")).status).toBe(FORBIDDEN);

    const coach = await makeLoginableUser({ role: "coach" });
    const program = await storage.createProgramWithStructure(coach.id, emptyProgram("Short Lived"));
    const client = await loginAs(server.baseUrl, coach);
    await client.put(`/api/program-favorites/${program.id}`, { favorite: true });
    await db.delete(programs).where(eq(programs.id, program.id));
    expect((await client.get("/api/program-favorites")).body).toEqual({ programIds: [] });
  });

  it("skill programs: own hearts only, nothing outside the library, gone with the skill program", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const otherCoach = await makeLoginableUser({ role: "coach" });
    const admin = await makeLoginableUser({ role: "admin" });
    const guardian = await makeLoginableUser({ role: "guardian" });
    const skill = (name: string) => ({ name, description: null, weeks: [] });
    const mine = await storage.createSkillProgramWithStructure(coach.id, skill("My Speed Block"));
    const theirs = await storage.createSkillProgramWithStructure(otherCoach.id, skill("Somebody Else's"));
    const forge = await storage.createSkillProgramWithStructure(admin.id, skill("Forge Footwork"));
    const client = await loginAs(server.baseUrl, coach);
    const otherClient = await loginAs(server.baseUrl, otherCoach);

    expect((await client.get("/api/skill-program-favorites")).body).toEqual({ programIds: [] });
    expect((await client.put(`/api/skill-program-favorites/${mine.id}`, { favorite: true })).body).toEqual({
      programIds: [mine.id],
    });
    await client.put(`/api/skill-program-favorites/${mine.id}`, { favorite: true });
    expect(await db.select().from(skillProgramFavorites)).toHaveLength(1);
    expect((await client.put(`/api/skill-program-favorites/${forge.id}`, { favorite: true })).status).toBe(OK);
    // A skill program heart is not a program heart, and is nobody else's.
    expect((await client.get("/api/program-favorites")).body).toEqual({ programIds: [] });
    expect((await otherClient.get("/api/skill-program-favorites")).body).toEqual({ programIds: [] });

    for (const id of [theirs.id, 999_999]) {
      const res = await client.put(`/api/skill-program-favorites/${id}`, { favorite: true });
      expect(res.status).toBe(NOT_FOUND);
      expect(res.body).toEqual({ message: "Skill program not found" });
    }
    expect((await client.put(`/api/skill-program-favorites/${mine.id}`, {})).status).toBe(BAD_REQUEST);
    expect((await client.put(`/api/skill-program-favorites/abc`, { favorite: true })).status).toBe(BAD_REQUEST);
    const guardianClient = await loginAs(server.baseUrl, guardian);
    expect((await guardianClient.get("/api/skill-program-favorites")).status).toBe(FORBIDDEN);

    expect((await client.put(`/api/skill-program-favorites/${forge.id}`, { favorite: false })).body).toEqual({
      programIds: [mine.id],
    });
    await db.delete(skillPrograms).where(eq(skillPrograms.id, mine.id));
    expect((await client.get("/api/skill-program-favorites")).body).toEqual({ programIds: [] });
  });
});
