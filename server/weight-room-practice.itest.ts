/**
 * THE WEIGHT ROOM STATION WITH MANY TABLETS, THROUGH THE REAL ROUTES (2026-12-10).
 *
 * Claimed, each against real Postgres:
 *   - a coach starts a practice and gets a code of three letters and four numbers;
 *   - a tablet with nobody signed in joins with that code and with no other, and its token opens
 *     that practice and nothing else in Forge;
 *   - a set typed at a rack lands on the athlete's OWN day, with the missed reps and the feel kept,
 *     and a second device's set is added to the first's instead of replacing it;
 *   - racks, Out today, the rack's block and a walk-up name are saved;
 *   - a coach from another program cannot run or read the practice;
 *   - after End practice the code stops working, and a set a tablet typed before still lands.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { coachAthletes, externalWaivers, teamMembers, teams, weightRoomSetMarks, workoutLogEntries, workoutLogs, workoutSetEntries } from "@shared/schema";
import { makeAssignedProgram, makeExercise, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, TestClient, type TestServer } from "./test-support/http-app";
import { clearStationCacheForTests } from "./weight-room-practice";
import { STATION_TOKEN_HEADER, type StationRackDetail, type StationState } from "@shared/weight-room-station";

const ISO_DATE_LENGTH = 10;
const OK = 200;
const CREATED = 201;
const UNAUTHORIZED = 401;
const NOT_FOUND = 404;
const GONE = 410;
const RACK = 2;
const WAIVER_BYTES = 1024;
const SECOND_SET = 2;
const THIRD_SET = 3;
const TWO = 2;
const THREE = 3;
const SQUAT_REPS = "5";
const SQUAT_WEIGHT = "225";

let server: TestServer;
let today: string;
let coachClient: TestClient;
let otherClient: TestClient;
let teamId: number;
let squatId: number;
let ids: { coach: number; caleb: number; cole: number };
let practiceId: number;
let code: string;

const anonymous = () => new TestClient(server.baseUrl);
const withToken = (token: string) => ({ [STATION_TOKEN_HEADER]: token });

async function join(joinCode: string) {
  return anonymous().post("/api/public/weight-room/join", { code: joinCode });
}

async function setsOf(athleteId: number) {
  return db
    .select({ setNumber: workoutSetEntries.setNumber, reps: workoutSetEntries.reps, weight: workoutSetEntries.weight })
    .from(workoutSetEntries)
    .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
    .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
    .where(and(eq(workoutLogs.athleteId, athleteId), eq(workoutLogs.date, today)))
    .orderBy(workoutSetEntries.setNumber);
}

const waiver = (athleteId: number) => ({
  athleteId,
  uploadedByUserId: athleteId,
  kind: "participation_waiver" as const,
  fileUrl: `/uploads/waivers/w-${athleteId}.pdf`,
  mimeType: "application/pdf",
  sizeBytes: WAIVER_BYTES,
  reviewStatus: "accepted" as const,
  signedOn: "2026-09-01",
});

beforeAll(async () => {
  await resetDatabase();
  server = await startTestServer();
  today = new Date().toISOString().slice(0, ISO_DATE_LENGTH);
  const coach = await makeLoginableUser({ role: "coach", name: "Head Coach" } as never);
  const other = await makeLoginableUser({ role: "coach", name: "Other Program" } as never);
  const caleb = await makeLoginableUser({ role: "athlete", name: "Caleb Diaz" } as never);
  const cole = await makeLoginableUser({ role: "athlete", name: "Cole Hart" } as never);
  [coachClient, otherClient] = await Promise.all([coach, other].map((u) => loginAs(server.baseUrl, u)));
  await db.insert(coachAthletes).values([
    { coachId: coach.id, athleteId: caleb.id },
    { coachId: coach.id, athleteId: cole.id },
  ]);
  [{ id: teamId }] = await db.insert(teams).values({ coachId: coach.id, name: "Cal Football" }).returning();
  await db.insert(teamMembers).values([
    { teamId, athleteId: caleb.id },
    { teamId, athleteId: cole.id },
  ]);
  await db.insert(externalWaivers).values([caleb, cole].map((a) => waiver(a.id)));
  squatId = (await makeExercise(coach.id, { name: "Station Back Squat" })).id;
  await Promise.all([caleb, cole].map((a) => makeAssignedProgram({ coachId: coach.id, athleteId: a.id, exerciseIds: [squatId], startDate: today })));
  ids = { coach: coach.id, caleb: caleb.id, cole: cole.id };
});

afterAll(async () => {
  await server.close();
});

beforeEach(() => clearStationCacheForTests());

describe("the weight room station with many tablets", () => {
  it("starts a practice with a code of the team's three letters and four numbers", async () => {
    const res = await coachClient.post(`/api/coach/weight-room/teams/${teamId}/practice`, { today });
    expect(res.status).toBe(CREATED);
    expect(res.body.code).toMatch(/^CAL-\d{4}$/); // eslint-disable-line ts-patterns/require-regex-example -- the code shape under test: "CAL-5786" matches, "CAL-578" does not
    practiceId = res.body.practiceId;
    code = res.body.code;
    // Starting again the same day hands back the same practice and code.
    const again = await coachClient.post(`/api/coach/weight-room/teams/${teamId}/practice`, { today });
    expect(again.body.code).toBe(code);
    // The coach's own letters replace the team's.
    const set = await coachClient.post(`/api/coach/weight-room/teams/${teamId}/station-settings`, { codePrefix: "fsu", stationName: "Falcons Football" });
    expect(set.status).toBe(OK);
    const read = await coachClient.get(`/api/coach/weight-room/teams/${teamId}/practice`);
    expect(read.body.practice.code).toBe(code.replace("CAL", "FSU"));
    expect(read.body.settings.stationName).toBe("Falcons Football");
    code = read.body.practice.code;
  });

  it("lets a tablet in with the code and no other, and the token opens nothing else", async () => {
    expect((await join("FSU-0000")).status).toBe(NOT_FOUND);
    expect((await join("nonsense")).status).toBe(NOT_FOUND);
    const joined = await join(code.toLowerCase().replace("-", ""));
    expect(joined.status).toBe(CREATED);
    const token = joined.body.token as string;
    const state = await anonymous().get("/api/public/weight-room/state", withToken(token));
    expect(state.status).toBe(OK);
    const body = state.body as StationState;
    expect(body.practice.teamName).toBe("Falcons Football");
    expect(body.people.map((p) => p.name).sort()).toEqual(["Caleb D.", "Cole H."]);
    expect(JSON.stringify(body)).not.toContain("Diaz");
    expect(body.blocks[0].lifts[0].name).toBe("Station Back Squat");
    // The token is not a session: the roster and the coach's own routes stay shut.
    expect((await anonymous().get("/api/coach/roster", withToken(token))).status).toBe(UNAUTHORIZED);
    expect((await anonymous().get(`/api/coach/weight-room/practices/${practiceId}/summary`, withToken(token))).status).toBe(UNAUTHORIZED);
    expect((await anonymous().get("/api/public/weight-room/state")).status).toBe(UNAUTHORIZED);
    expect((await anonymous().get("/api/public/weight-room/state", withToken("made-up"))).status).toBe(UNAUTHORIZED);
  });

  it("saves a set typed at a rack onto the athlete's own day, and a second tablet adds to it", async () => {
    const [first, second] = await Promise.all([join(code), join(code)]);
    const a = withToken(first.body.token);
    const b = withToken(second.body.token);
    const client = anonymous();
    expect((await client.post("/api/public/weight-room/place", { athleteId: ids.caleb, rack: RACK }, a)).status).toBe(OK);
    const saved = await client.post(
      "/api/public/weight-room/sets",
      { athleteId: ids.caleb, sets: [{ exerciseId: squatId, setNumber: 1, reps: "4", weight: SQUAT_WEIGHT, unit: "lbs", missedReps: 1, felt: "hard" }] },
      a,
    );
    expect(saved.status).toBe(OK);
    expect(saved.body.written).toBe(1);
    const added = await client.post(
      "/api/public/weight-room/sets",
      { athleteId: ids.caleb, sets: [{ exerciseId: squatId, setNumber: SECOND_SET, reps: SQUAT_REPS, weight: SQUAT_WEIGHT, unit: "lbs" }] },
      b,
    );
    expect(added.status).toBe(OK);
    expect(await setsOf(ids.caleb)).toEqual([
      { setNumber: 1, reps: "4", weight: SQUAT_WEIGHT },
      { setNumber: SECOND_SET, reps: SQUAT_REPS, weight: SQUAT_WEIGHT },
    ]);
    const marks = await db.select().from(weightRoomSetMarks).where(eq(weightRoomSetMarks.athleteId, ids.caleb));
    expect(marks.find((m) => m.setNumber === 1)).toMatchObject({ missedReps: 1, felt: "hard" });
    expect(marks.every((m) => m.deviceId != null)).toBe(true);

    const rack = (await client.get(`/api/public/weight-room/rack/${RACK}`, a)).body as StationRackDetail;
    const lift = rack.athletes.find((x) => x.id === ids.caleb)!.lifts[0];
    expect(lift.onTheirDay).toBe(true);
    expect(lift.logged.map((s) => [s.setNumber, s.reps, s.missedReps, s.felt])).toEqual([
      [1, "4", 1, "hard"],
      [SECOND_SET, SQUAT_REPS, 0, null],
    ]);
    const state = (await client.get("/api/public/weight-room/state", a)).body as StationState;
    expect(state.people.find((p) => p.id === ids.caleb)).toMatchObject({ rack: RACK, setsDone: TWO });
  });

  it("keeps Out today, the rack's block and a walk-up name", async () => {
    const token = withToken((await join(code)).body.token);
    const client = anonymous();
    expect((await client.post("/api/public/weight-room/athlete-day", { athleteId: ids.cole, status: "out" }, token)).status).toBe(OK);
    expect((await client.post("/api/public/weight-room/rack-block", { rack: RACK, block: 0 }, token)).status).toBe(OK);
    const guest = await client.post("/api/public/weight-room/guests", { name: "New Kid", rack: RACK }, token);
    expect(guest.status).toBe(CREATED);
    await client.post(`/api/public/weight-room/guests/${guest.body.id}/sets`, { sets: [{ exerciseId: squatId, setNumber: 1, reps: SQUAT_REPS, weight: "95", unit: "lbs" }] }, token);
    const state = (await client.get("/api/public/weight-room/state", token)).body as StationState;
    expect(state.people.find((p) => p.id === ids.cole)?.status).toBe("out");
    expect(state.guests).toEqual([{ id: guest.body.id, name: "New Kid", rack: RACK, setsDone: 1 }]);
    // The coach says who the new name is, and their sets move onto that athlete's day.
    const linked = await coachClient.post(`/api/coach/weight-room/practices/${practiceId}/guests/${guest.body.id}/link`, { athleteId: ids.cole });
    expect(linked.status).toBe(OK);
    expect(await setsOf(ids.cole)).toEqual([{ setNumber: 1, reps: SQUAT_REPS, weight: "95" }]);
  });

  it("is closed to a coach from another program", async () => {
    expect((await otherClient.post(`/api/coach/weight-room/teams/${teamId}/practice`, { today })).status).toBe(NOT_FOUND);
    expect((await otherClient.get(`/api/coach/weight-room/practices/${practiceId}/summary`)).status).toBe(NOT_FOUND);
    expect((await otherClient.post(`/api/coach/weight-room/practices/${practiceId}/end`)).status).toBe(NOT_FOUND);
  });

  it("ends: the code stops, the summary counts the day, and a set typed before still lands", async () => {
    const token = withToken((await join(code)).body.token);
    const ended = await coachClient.post(`/api/coach/weight-room/practices/${practiceId}/end`);
    expect(ended.status).toBe(OK);
    expect(ended.body).toMatchObject({ ended: true, lifted: TWO, setsLogged: THREE });
    expect((await join(code)).status).toBe(NOT_FOUND);
    const client = anonymous();
    expect(((await client.get("/api/public/weight-room/state", token)).body as StationState).practice.ended).toBe(true);
    expect((await client.post("/api/public/weight-room/place", { athleteId: ids.caleb, rack: 1 }, token)).status).toBe(GONE);
    const late = await client.post("/api/public/weight-room/sets", { athleteId: ids.caleb, sets: [{ exerciseId: squatId, setNumber: THIRD_SET, reps: SQUAT_REPS, weight: SQUAT_WEIGHT, unit: "lbs" }] }, token);
    expect(late.status).toBe(OK);
    expect((await setsOf(ids.caleb)).length).toBe(THREE);
  });
});
