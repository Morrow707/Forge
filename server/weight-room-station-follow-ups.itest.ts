/**
 * THE NINE STATION ITEMS OF 2026-12-11, THROUGH THE REAL ROUTES ON REAL POSTGRES.
 *
 * Claimed:
 *   - two athletes who would read the same show their jersey number once the coach types one;
 *   - a coach note chip is kept for the day and listed in the summary;
 *   - Out today tells the attendance page the athlete was there, and never overwrites a mark;
 *   - each person carries their best on the day's first barbell lift, from before today;
 *   - a new best typed on a phone is marked "from a phone", and the coach can take it back: the
 *     set stays, it stops being a best, and it stops raising the max at the rack;
 *   - a walk-up name's sets are listed at the rack and can be fixed;
 *   - a bar sensor's reading shows on its set with the athlete's speed zone;
 *   - a clip filmed at the rack is filed as the athlete's own and attached to the saved set, and
 *     is refused for an athlete whose camera collection is off.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import {
  attendanceRecords,
  coachAthletes,
  deviceReadings,
  externalWaivers,
  teamMembers,
  teams,
  uploadedFiles,
  users,
  velocityZones,
  workoutLogEntries,
  workoutLogs,
  workoutSetEntries,
} from "@shared/schema";
import { shiftIsoDate } from "@shared/athlete-day";
import { makeAssignedProgram, makeExercise, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, TestClient, type TestServer } from "./test-support/http-app";
import { clearStationCacheForTests } from "./weight-room-practice";
import { STATION_TOKEN_HEADER, type StationRackDetail, type StationState } from "@shared/weight-room-station";
import type { PracticeSummary } from "../client/src/components/weight-room/coach-views";

const ISO_DATE_LENGTH = 10;
const OK = 200;
const CREATED = 201;
const FORBIDDEN = 403;
const RACK = 1;
const WAIVER_BYTES = 1024;
const SPEED_LOW = 0.5;
const SPEED_HIGH = 0.75;

let server: TestServer;
let today: string;
let coachClient: TestClient;
let teamId: number;
let squatId: number;
let ids: { coach: number; dia: number; dun: number };
let practiceId: number;
let tablet: string;
let phone: string;

const anonymous = () => new TestClient(server.baseUrl);
const withToken = (token: string) => ({ [STATION_TOKEN_HEADER]: token });
const post = (token: string, path: string, body: unknown) => anonymous().post(`/api/public/weight-room${path}`, body, withToken(token));
const state = async (token: string) => (await anonymous().get("/api/public/weight-room/state", withToken(token))).body as StationState;
const rack = async (token: string) => (await anonymous().get(`/api/public/weight-room/rack/${RACK}`, withToken(token))).body as StationRackDetail;
const summary = async () => (await coachClient.get(`/api/coach/weight-room/practices/${practiceId}/summary`)).body as PracticeSummary;
const squatOf = (detail: StationRackDetail, athleteId: number) => detail.athletes.find((a) => a.id === athleteId)!.lifts[0];
const set = (setNumber: number, weight: string) => ({ exerciseId: squatId, setNumber, reps: "5", weight, unit: "lbs" as const });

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

/** Yesterday's squat for one athlete, written straight into their history. */
async function logYesterday(athleteId: number, weight: string) {
  await post(tablet, "/sets", { athleteId, sets: [set(1, weight)] });
  const [log] = await db.select().from(workoutLogs).where(and(eq(workoutLogs.athleteId, athleteId), eq(workoutLogs.date, today)));
  await db.update(workoutLogs).set({ date: shiftIsoDate(today, -1) }).where(eq(workoutLogs.id, log.id));
  clearStationCacheForTests();
}

beforeAll(async () => {
  await resetDatabase();
  server = await startTestServer();
  today = new Date().toISOString().slice(0, ISO_DATE_LENGTH);
  const coach = await makeLoginableUser({ role: "coach", name: "Head Coach" } as never);
  const dia = await makeLoginableUser({ role: "athlete", name: "Caleb Diaz" } as never);
  const dun = await makeLoginableUser({ role: "athlete", name: "Caleb Dunn" } as never);
  coachClient = await loginAs(server.baseUrl, coach);
  await db.insert(coachAthletes).values([dia, dun].map((a) => ({ coachId: coach.id, athleteId: a.id })));
  [{ id: teamId }] = await db.insert(teams).values({ coachId: coach.id, name: "Cal Football" }).returning();
  await db.insert(teamMembers).values([dia, dun].map((a) => ({ teamId, athleteId: a.id })));
  await db.insert(externalWaivers).values([dia, dun].map((a) => waiver(a.id)));
  squatId = (await makeExercise(coach.id, { name: "Follow-up Back Squat" })).id;
  await Promise.all([dia, dun].map((a) => makeAssignedProgram({ coachId: coach.id, athleteId: a.id, exerciseIds: [squatId], startDate: today })));
  ids = { coach: coach.id, dia: dia.id, dun: dun.id };
  const started = await coachClient.post(`/api/coach/weight-room/teams/${teamId}/practice`, { today });
  practiceId = started.body.practiceId;
  tablet = (await anonymous().post("/api/public/weight-room/join", { code: started.body.code })).body.token;
  phone = (await anonymous().post("/api/public/weight-room/join", { code: started.body.code, phone: true })).body.token;
  await Promise.all([dia, dun].map((a) => post(tablet, "/place", { athleteId: a.id, rack: RACK })));
});

afterAll(async () => {
  await server.close();
});

beforeEach(() => clearStationCacheForTests());

describe("the nine station items", () => {
  it("tells two same-looking athletes apart by jersey number once the coach types one", async () => {
    expect((await state(tablet)).people.map((p) => p.name).sort()).toEqual(["Caleb Dia.", "Caleb Dun."]);
    expect((await coachClient.post(`/api/coach/weight-room/teams/${teamId}/jersey`, { athleteId: ids.dia, number: "12" })).status).toBe(OK);
    clearStationCacheForTests();
    const people = (await state(tablet)).people;
    expect(people.find((p) => p.id === ids.dia)).toMatchObject({ name: "Caleb D. #12", jersey: "12" });
    expect(people.find((p) => p.id === ids.dun)?.name).toBe("Caleb Dun.");
  });

  it("keeps a coach note chip for the day and lists it in the summary", async () => {
    expect((await post(tablet, "/athlete-day", { athleteId: ids.dia, note: { text: "Depth", on: true } })).status).toBe(OK);
    await post(tablet, "/athlete-day", { athleteId: ids.dia, note: { text: "Knees in", on: true } });
    await post(tablet, "/athlete-day", { athleteId: ids.dia, note: { text: "Knees in", on: false } });
    expect((await post(tablet, "/athlete-day", { athleteId: ids.dia, note: { text: "Anything typed", on: true } })).status, "only the four chips").not.toBe(OK);
    clearStationCacheForTests();
    expect((await state(tablet)).people.find((p) => p.id === ids.dia)?.notes).toEqual(["Depth"]);
    expect((await summary()).coachNotes).toEqual([{ name: "Caleb D. #12", notes: ["Depth"] }]);
  });

  it("marks an athlete present when they are Out or Limited today, and never overwrites a mark", async () => {
    await post(tablet, "/athlete-day", { athleteId: ids.dia, status: "limited" });
    const [mark] = await db.select().from(attendanceRecords).where(eq(attendanceRecords.athleteId, ids.dia));
    expect(mark).toMatchObject({ status: "present", date: today, teamId });
    await db.insert(attendanceRecords).values({ programCoachId: ids.coach, athleteId: ids.dun, date: today, status: "excused", markedByCoachId: ids.coach });
    await post(tablet, "/athlete-day", { athleteId: ids.dun, status: "out" });
    const [kept] = await db.select().from(attendanceRecords).where(eq(attendanceRecords.athleteId, ids.dun));
    expect(kept.status).toBe("excused");
    await post(tablet, "/athlete-day", { athleteId: ids.dun, status: null });
    await post(tablet, "/athlete-day", { athleteId: ids.dia, status: null });
  });

  it("carries each person's best on the day's first barbell lift, from before today", async () => {
    await logYesterday(ids.dia, "200");
    const now = await state(tablet);
    expect(now.bestLift).toBe("Follow-up Back Squat");
    expect(now.people.find((p) => p.id === ids.dia)?.best).toBeGreaterThan(200);
    expect(now.people.find((p) => p.id === ids.dun)?.best).toBeNull();
  });

  it("marks a best typed on a phone, and the coach takes it back without losing the set", async () => {
    expect((await post(phone, "/sets", { athleteId: ids.dia, sets: [set(1, "250")] })).status).toBe(OK);
    clearStationCacheForTests();
    expect(squatOf(await rack(tablet), ids.dia).logged[0]).toMatchObject({ weight: "250", best: true, fromPhone: true });
    const before = await summary();
    expect(before.newBests).toEqual([expect.objectContaining({ athleteId: ids.dia, setNumber: 1, fromPhone: true })]);

    const undone = await coachClient.post(`/api/coach/weight-room/practices/${practiceId}/bests/undo`, { athleteId: ids.dia, exerciseId: squatId, setNumber: 1 });
    expect(undone.status).toBe(OK);
    clearStationCacheForTests();
    expect((await summary()).newBests).toEqual([]);
    expect(squatOf(await rack(tablet), ids.dia).logged[0]).toMatchObject({ weight: "250", best: false });
    const [row] = await db
      .select({ isPr: workoutSetEntries.isPr, weight: workoutSetEntries.weight })
      .from(workoutSetEntries)
      .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
      .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
      .where(and(eq(workoutLogs.athleteId, ids.dia), eq(workoutLogs.date, today)));
    expect(row).toMatchObject({ isPr: false, weight: "250" });
  });

  it("lists a walk-up name's sets at the rack and lets one be fixed", async () => {
    const guestId = (await post(tablet, "/guests", { name: "New Kid", rack: RACK })).body.id as number;
    await post(tablet, `/guests/${guestId}/sets`, { sets: [{ ...set(1, "95"), missedReps: 1, felt: "hard" }] });
    clearStationCacheForTests();
    const first = (await rack(tablet)).guests.find((g) => g.id === guestId)!.lifts[0].logged;
    expect(first).toEqual([expect.objectContaining({ setNumber: 1, weight: "95", missedReps: 1, felt: "hard" })]);
    await post(tablet, `/guests/${guestId}/sets`, { sets: [set(1, "105")] });
    clearStationCacheForTests();
    const fixed = (await rack(tablet)).guests.find((g) => g.id === guestId)!.lifts[0].logged;
    expect(fixed.map((s) => s.weight)).toEqual(["105"]);
  });

  it("shows a bar sensor's reading on its set, with the athlete's speed zone", async () => {
    await db.insert(velocityZones).values({ athleteId: ids.dia, exerciseId: squatId, lowMps: SPEED_LOW, highMps: SPEED_HIGH, setByUserId: ids.coach });
    await db.insert(deviceReadings).values({
      athleteId: ids.dia,
      coachId: ids.coach,
      vendor: "csv",
      vendorReadingId: "follow-up-1",
      recordedAt: new Date(),
      metricKind: "bar_velocity_set",
      exerciseName: "follow-up back squat",
      raw: { columns: { speed: "0.42" }, mapping: { meanVelocity: "speed" }, loadUnit: "lb", heightUnit: "cm", deviceName: "Test sensor" },
    });
    clearStationCacheForTests();
    const lift = squatOf(await rack(tablet), ids.dia);
    expect(lift.zone).toEqual({ lowMps: SPEED_LOW, highMps: SPEED_HIGH });
    expect(lift.logged[0].speedMps).toBeCloseTo(0.42); // eslint-disable-line ts-patterns/no-magic-numbers -- the reading inserted above
    expect(squatOf(await rack(tablet), ids.dun).logged.every((s) => s.speedMps == null)).toBe(true);
  });

  it("files a clip filmed at the rack as the athlete's own, and refuses one for an athlete with the camera off", async () => {
    await post(tablet, "/sets", { athleteId: ids.dun, sets: [set(1, "135")] });
    const film = async (athleteId: number) => {
      const body = new FormData();
      body.append("athleteId", String(athleteId));
      body.append("exerciseId", String(squatId));
      body.append("setNumber", "1");
      body.append("video", new Blob([new Uint8Array(WAIVER_BYTES)], { type: "video/mp4" }), "set.mp4");
      return fetch(`${server.baseUrl}/api/public/weight-room/film`, { method: "POST", headers: withToken(tablet), body });
    };
    const sent = await film(ids.dun);
    expect(sent.status).toBe(CREATED);
    expect(await sent.json()).toMatchObject({ attached: true });
    const [filmed] = await db
      .select({ url: workoutSetEntries.formCheckVideoUrl })
      .from(workoutSetEntries)
      .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
      .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
      .where(and(eq(workoutLogs.athleteId, ids.dun), eq(workoutLogs.date, today)));
    expect(filmed.url).toContain("/uploads/form-videos/");
    const [ledger] = await db.select().from(uploadedFiles).where(eq(uploadedFiles.path, String(filmed.url)));
    expect(ledger.uploadedBy, "the athlete's own footage").toBe(ids.dun);

    await db.update(users).set({ trackingOptOut: true }).where(eq(users.id, ids.dia));
    const filesBefore = (await db.select().from(uploadedFiles)).length;
    expect((await film(ids.dia)).status).toBe(FORBIDDEN);
    expect((await db.select().from(uploadedFiles)).length, "nothing kept for a refused clip").toBe(filesBefore);
    expect((await fetch(`${server.baseUrl}/api/public/weight-room/film`, { method: "POST" })).status, "no token, no upload").not.toBe(CREATED);
  });
});
