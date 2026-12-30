import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { users } from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { startTestServer, TestClient, type TestServer } from "./test-support/http-app";

/** POSITION IS OPTIONAL AT SIGNUP (2026-12-30). Scott: "someone who is a skier doesn't have a
 *  position so they have to double put in skiing". Sport is still required. */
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

const CREATED = 201;
const BAD_REQUEST = 400;
const HEIGHT_IN = 70;
const WEIGHT_LBS = 160;

const body = (extra: Record<string, unknown>) => ({
  email: "skier@example.edu",
  password: "correct-horse-battery-staple-9",
  name: "Alpine Skier",
  role: "athlete",
  dateOfBirth: "1995-06-15",
  heightIn: HEIGHT_IN,
  bodyWeightLbs: WEIGHT_LBS,
  agreedToTerms: true,
  termsInitials: "AS",
  ...extra,
});

describe("an athlete signing up", () => {
  it("gets an account with a sport and no position", async () => {
    const res = await new TestClient(server.baseUrl).post("/api/auth/signup", body({ sport: "Skiing" }));
    expect(res.status).toBe(CREATED);
    const [row] = await db.select().from(users).where(eq(users.email, "skier@example.edu"));
    expect(row.sport).toBe("Skiing");
    expect(row.position).toBeNull();
  });

  it("keeps a position that was typed", async () => {
    const res = await new TestClient(server.baseUrl).post("/api/auth/signup", body({ sport: "Football", position: "WR" }));
    expect(res.status).toBe(CREATED);
    const [row] = await db.select().from(users).where(eq(users.email, "skier@example.edu"));
    expect(row.position).toBe("WR");
  });

  it("is still asked for a sport", async () => {
    const res = await new TestClient(server.baseUrl).post("/api/auth/signup", body({ position: "WR" }));
    expect(res.status).toBe(BAD_REQUEST);
    expect(res.body?.message).toBe("Sport is required.");
  });
});
