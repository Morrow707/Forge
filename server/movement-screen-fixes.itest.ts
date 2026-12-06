import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { db } from "./db";
import { movementScreenBatteries, movementScreenBatteryTests } from "@shared/schema";
import { resetDatabase } from "./test-support/fixtures";
import { startTestServer, makeLoginableUser, addToRoster, loginAs, type TestServer, type TestClient } from "./test-support/http-app";

/**
 * THE MOVEMENT SCREEN FIXES, 2026-12-06, through the real routes on real Postgres:
 *   - a pain box scores a graded test 0 and flags every test it is ticked on;
 *   - each test carries its own side-to-side rule (Y-Balance anterior: 1.6 in apart);
 *   - leg length turns Y-Balance reach into a percent of it, plus a composite;
 *   - a screen says what each result was last time and which way it moved;
 *   - the team flag board shows each athlete's latest screen and its flags, roster-scoped.
 */

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const FIRST_DAY = "2026-11-01";
const SECOND_DAY = "2026-12-01";
const LEG_IN = 36;
// Sort orders of the five battery tests.
const ORDER_SQUAT = 0;
const ORDER_ANTERIOR = 1;
const ORDER_POSTEROMEDIAL = 2;
const ORDER_POSTEROLATERAL = 3;
const ORDER_HOP = 4;
// The hop's own rule: more than 5% apart.
const HOP_RULE_PCT = 5;
const GRADE_CLEAN = 3;
const GRADE_FLAGGED = 1;
const GRADE_ZERO = 0;
const HOP_EVEN = 60;
// 30 vs 28 in: 2 in apart (over 1.6) but only 6.7% of the bigger reach.
const ANTERIOR_LONG = 30;
const ANTERIOR_SHORT = 28;
const ANTERIOR_CLOSE = 29;
// 100 vs 94: 6% apart, past the hop's own 5%, under the old 10%.
const HOP_LONG = 100;
const HOP_SIX_PCT_SHORT = 94;
// Reaches against a 36 in leg: 27 is 75%, 36 is 100%; composite (75+100+100)/3.
const REACH_75_PCT = 27;
const REACH_100_PCT = 36;
const PCT_75 = 75;
const PCT_100 = 100;
const COMPOSITE = 91.7;
const HOP_FIRST = 50;
const HOP_SECOND = 45;
const GRADE_GAIN = GRADE_CLEAN - GRADE_FLAGGED;
const HOP_LOSS = HOP_SECOND - HOP_FIRST;
const RULE_IN = 3;
const RULE_PCT = 3;
const FIRST = 0;

type Result = {
  testKey: string;
  side: "left" | "right" | null;
  scoreValue: number;
  flagged: boolean;
  pain: boolean;
  change: { previousValue: number; change: number; direction: string; wasFlagged: boolean } | null;
};

describe("movement screen: pain, side rules, leg length, last-vs-this, flag board", () => {
  let server: TestServer;
  let coach: TestClient;
  let outsiderUser: Awaited<ReturnType<typeof makeLoginableUser>>;
  let athleteId: number;
  let otherAthleteId: number;
  let batteryId: number;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
    const coachUser = await makeLoginableUser({ role: "coach", name: "Head Coach" });
    // Signed in only by the one case that needs it: the login limiter's budget is per file.
    outsiderUser = await makeLoginableUser({ role: "coach", name: "Other Coach" });
    const athlete = await makeLoginableUser({ role: "athlete", name: "Dana Reyes" });
    const other = await makeLoginableUser({ role: "athlete", name: "Sam Ortiz" });
    athleteId = athlete.id;
    otherAthleteId = other.id;
    await addToRoster(coachUser.id, athleteId);
    await addToRoster(coachUser.id, otherAthleteId);
    coach = await loginAs(server.baseUrl, coachUser);
    const [battery] = await db
      .insert(movementScreenBatteries)
      .values({ coachId: coachUser.id, name: "Team screen" })
      .returning();
    batteryId = battery.id;
    await db.insert(movementScreenBatteryTests).values([
      { batteryId, testKey: "overhead_squat", label: "Overhead Squat", category: "postural", scoreType: "grade_0_3", side: "bilateral", sortOrder: ORDER_SQUAT },
      { batteryId, testKey: "y_balance_anterior", label: "Y-Balance, Anterior Reach", category: "balance", scoreType: "distance_in", side: "unilateral", sortOrder: ORDER_ANTERIOR },
      { batteryId, testKey: "y_balance_posteromedial", label: "Y-Balance, Posteromedial Reach", category: "balance", scoreType: "distance_in", side: "unilateral", sortOrder: ORDER_POSTEROMEDIAL },
      { batteryId, testKey: "y_balance_posterolateral", label: "Y-Balance, Posterolateral Reach", category: "balance", scoreType: "distance_in", side: "unilateral", sortOrder: ORDER_POSTEROLATERAL },
      { batteryId, testKey: "hop", label: "Single Hop", category: "power", scoreType: "distance_in", side: "unilateral", asymmetryUnit: "pct", asymmetryThreshold: HOP_RULE_PCT, sortOrder: ORDER_HOP },
    ]);
  });

  const row = (testKey: string, side: "left" | "right" | null, scoreValue: number, extra: Record<string, unknown> = {}) => ({
    testKey,
    label: testKey,
    category: "c",
    scoreType: testKey === "overhead_squat" ? "grade_0_3" : "distance_in",
    side,
    scoreValue,
    ...extra,
  });

  async function save(date: string, results: unknown[], extra: Record<string, unknown> = {}) {
    const res = await coach.post(`/api/coach/roster/${athleteId}/movement-screens`, { batteryId, date, results, ...extra });
    expect(res.status).toBe(HTTP_CREATED);
    return (res.body as { id: number }).id;
  }
  async function detail(id: number) {
    const res = await coach.get(`/api/coach/movement-screens/${id}`);
    expect(res.status).toBe(HTTP_OK);
    return res.body as {
      previousDate: string | null;
      yBalance: { side: string; compositePct: number | null; reachPct: { testKey: string; pct: number }[] }[];
      results: Result[];
    };
  }
  const find = (rs: Result[], key: string, side: string | null) => rs.find((r) => r.testKey === key && r.side === side)!;

  it("a pained graded test is scored 0 and flagged; a pained distance test keeps its number and is flagged", async () => {
    const id = await save(FIRST_DAY, [
      row("overhead_squat", null, GRADE_CLEAN, { pain: true }),
      row("hop", "left", HOP_EVEN, { pain: true }),
      row("hop", "right", HOP_EVEN),
    ]);
    const { results } = await detail(id);
    expect(find(results, "overhead_squat", null)).toMatchObject({ scoreValue: GRADE_ZERO, pain: true, flagged: true });
    expect(find(results, "hop", "left")).toMatchObject({ scoreValue: HOP_EVEN, pain: true, flagged: true });
    expect(find(results, "hop", "right")).toMatchObject({ pain: false, flagged: false });
  });

  it("Y-Balance anterior flags on a 1.6 in gap that 10% lets through; a test's own rule is used", async () => {
    // 30 vs 28 in: 2 in apart (over 1.6), but only 6.7% of the bigger reach.
    // Hop 100 vs 94: 6% apart, past this test's own 5% rule, under the old 10%.
    const id = await save(FIRST_DAY, [
      row("y_balance_anterior", "left", ANTERIOR_LONG),
      row("y_balance_anterior", "right", ANTERIOR_SHORT),
      row("hop", "left", HOP_LONG),
      row("hop", "right", HOP_SIX_PCT_SHORT),
    ]);
    const { results } = await detail(id);
    expect(find(results, "y_balance_anterior", "left").flagged).toBe(true);
    expect(find(results, "y_balance_anterior", "right").flagged).toBe(true);
    expect(find(results, "hop", "left").flagged).toBe(true);
  });

  it("a gap under the rule is not flagged", async () => {
    const id = await save(FIRST_DAY, [row("y_balance_anterior", "left", ANTERIOR_LONG), row("y_balance_anterior", "right", ANTERIOR_CLOSE)]);
    const { results } = await detail(id);
    expect(find(results, "y_balance_anterior", "left").flagged).toBe(false);
  });

  it("leg length gives each reach as a percent of it and a composite when all three are there", async () => {
    const id = await save(
      FIRST_DAY,
      [
        row("y_balance_anterior", "left", REACH_75_PCT),
        row("y_balance_posteromedial", "left", REACH_100_PCT),
        row("y_balance_posterolateral", "left", REACH_100_PCT),
        row("y_balance_anterior", "right", REACH_75_PCT),
      ],
      { legLengthIn: LEG_IN },
    );
    const { yBalance } = await detail(id);
    const left = yBalance.find((s) => s.side === "left")!;
    expect(left.reachPct.map((r) => r.pct)).toEqual([PCT_75, PCT_100, PCT_100]);
    expect(left.compositePct).toBe(COMPOSITE);
    expect(yBalance.find((s) => s.side === "right")!.compositePct).toBeNull();
  });

  it("no leg length, no percentages", async () => {
    const id = await save(FIRST_DAY, [row("y_balance_anterior", "left", REACH_75_PCT)]);
    expect((await detail(id)).yBalance).toEqual([]);
  });

  it("a screen says what each result was last time, which way it moved, and whether its flag cleared", async () => {
    await save(FIRST_DAY, [row("overhead_squat", null, GRADE_FLAGGED), row("hop", "left", HOP_FIRST)]);
    const first = await detail((await coach.get(`/api/coach/roster/${athleteId}/movement-screens`)).body[0].id);
    expect(first.previousDate).toBeNull();
    expect(find(first.results, "overhead_squat", null).change).toBeNull();

    const secondId = await save(SECOND_DAY, [row("overhead_squat", null, GRADE_CLEAN), row("hop", "left", HOP_SECOND)]);
    const second = await detail(secondId);
    expect(second.previousDate).toBe(FIRST_DAY);
    expect(find(second.results, "overhead_squat", null).change).toMatchObject({
      previousValue: GRADE_FLAGGED,
      change: GRADE_GAIN,
      direction: "better",
      wasFlagged: true,
    });
    expect(find(second.results, "hop", "left").change).toMatchObject({ change: HOP_LOSS, direction: "worse" });
  });

  it("the flag board shows each roster athlete's latest screen and flags, and nobody else's", async () => {
    await save(FIRST_DAY, [row("overhead_squat", null, GRADE_FLAGGED)]);
    await save(SECOND_DAY, [row("overhead_squat", null, GRADE_CLEAN), row("hop", "left", HOP_FIRST, { pain: true })]);
    const res = await coach.get("/api/coach/movement-screens/flag-board");
    expect(res.status).toBe(HTTP_OK);
    const board = res.body as { athleteId: number; lastScreenDate: string | null; flags: { testKey: string; pain: boolean }[] }[];
    const mine = board.find((b) => b.athleteId === athleteId)!;
    expect(mine.lastScreenDate).toBe(SECOND_DAY);
    expect(mine.flags).toEqual([expect.objectContaining({ testKey: "hop", pain: true })]);
    expect(board.find((b) => b.athleteId === otherAthleteId)).toMatchObject({ lastScreenDate: null, flags: [] });
    // Most flags first.
    expect(board[FIRST].athleteId).toBe(athleteId);

    const outsider = await loginAs(server.baseUrl, outsiderUser);
    const theirs = await outsider.get("/api/coach/movement-screens/flag-board");
    expect(theirs.status).toBe(HTTP_OK);
    expect(theirs.body).toEqual([]);
  });

  it("an edited battery keeps a test's own side rule, and drops it on a one-score test", async () => {
    const res = await coach.put(`/api/coach/movement-screens/batteries/${batteryId}`, {
      name: "Team screen",
      tests: [
        { testKey: "hop", label: "Single Hop", category: "power", scoreType: "distance_in", side: "unilateral", asymmetryUnit: "in", asymmetryThreshold: RULE_IN },
        { testKey: "plank", label: "Plank", category: "power", scoreType: "time_sec", side: "bilateral", asymmetryUnit: "pct", asymmetryThreshold: RULE_PCT },
      ],
    });
    expect(res.status).toBe(HTTP_OK);
    const got = await coach.get(`/api/coach/movement-screens/batteries/${batteryId}`);
    const tests = (got.body as { tests: { testKey: string; asymmetryUnit: string | null; asymmetryThreshold: number | null }[] }).tests;
    expect(tests.find((t) => t.testKey === "hop")).toMatchObject({ asymmetryUnit: "in", asymmetryThreshold: RULE_IN });
    expect(tests.find((t) => t.testKey === "plank")).toMatchObject({ asymmetryUnit: null, asymmetryThreshold: null });
  });
});
