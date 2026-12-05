import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { importedTestingData, testingDataPhotos, users } from "@shared/schema";
import { storage } from "./storage";
import { readUploadedFile } from "./uploaded-files";
import { signMediaUrlsDeep } from "./media-url-signing";
import { resetDatabase } from "./test-support/fixtures";
import { startTestServer, makeLoginableUser, addToRoster, loginAs, type TestServer, type TestClient } from "./test-support/http-app";

/**
 * A COACH'S PRINTOUT PHOTO, 2026-12-05 (Scott's three asks), on real Postgres and a real disk:
 *   1. the picture is kept with the device, who uploaded it and when;
 *   2. a saved row can be corrected or filled in, and what the photo read stays beside it;
 *   3. the rows count in "Device data": the same history, totals and averages.
 * Plus the cleanup a kept picture needs: the same printout saved twice keeps one picture, and the
 * picture goes when the last athlete on it has their account deleted.
 */

// A 1x1 PNG.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const DAY = "2026-12-04";
const HTTP = { ok: 200, created: 201, badRequest: 400, forbidden: 403, notFound: 404 } as const;
const LOAD = 225;
const SET_ONE_VELOCITY = 0.8;
const SET_TWO_VELOCITY = 0.7;
const SET_TWO_POWER = 900;
const AVERAGE_VELOCITY = (SET_ONE_VELOCITY + SET_TWO_VELOCITY) / 2;
const CORRECTED_VELOCITY = 0.82;
const FILLED_IN_POWER = 1010;
const SET_ONE = 1;
const SET_TWO = 2;
const ROWS_SAVED = 2;
const UNKNOWN_ROW = 999999;
const UNDER_13_AGE = 11;
// A kept photo's stored path: "/uploads/testing-data-photos/0b7e...-4c2a.png" matches,
// "/uploads/form-videos/x.png" and "/uploads/testing-data-photos/x.jpg" do not.
const KEPT_PHOTO_PATH = /^\/uploads\/testing-data-photos\/[0-9a-f-]+\.png$/;
// A signed path carries "?exp=1764900000&sig=ab12" on the end; a bare "/uploads/x.png" does not.
const SIGNED = /\?exp=\d+&sig=/;

describe("a printout photo is kept, editable and counted", () => {
  let server: TestServer;
  let coach: TestClient;
  let outsider: TestClient;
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
    const outsiderUser = await makeLoginableUser({ role: "coach", name: "Other Coach" });
    const athleteUser = await makeLoginableUser({ role: "athlete", name: "Dana Reyes" });
    athleteId = athleteUser.id;
    await addToRoster(coachUser.id, athleteId);
    coach = await loginAs(server.baseUrl, coachUser);
    outsider = await loginAs(server.baseUrl, outsiderUser);
  });

  const rows = () => [
    {
      athleteId,
      date: DAY,
      exerciseName: "Back Squat",
      setNumber: SET_ONE,
      loadLbs: LOAD,
      velocityMps: SET_ONE_VELOCITY,
      photoRead: { date: DAY, exerciseName: "Back Squat", setNumber: SET_ONE, loadLbs: LOAD, velocityMps: SET_ONE_VELOCITY, powerWatts: null },
    },
    { athleteId, date: DAY, exerciseName: "Back Squat", setNumber: SET_TWO, loadLbs: LOAD, velocityMps: SET_TWO_VELOCITY, powerWatts: SET_TWO_POWER, photoRead: null },
  ];

  async function apply() {
    return coach.post("/api/coach/roster/testing-data-import/apply", {
      rows: rows(),
      images: [{ mediaType: "image/png", data: PNG }],
      deviceName: "Perch",
    });
  }

  it("keeps the picture with the device, the uploader and the time, behind a signed link", async () => {
    const res = await apply();
    expect(res.status).toBe(HTTP.created);
    expect(res.body).toMatchObject({ applied: ROWS_SAVED, photoKept: true });

    const [photo] = await db.select().from(testingDataPhotos);
    expect(photo.deviceName).toBe("Perch");
    expect(photo.photoPaths).toHaveLength(1);
    expect(photo.photoPaths[0]).toMatch(KEPT_PHOTO_PATH);
    expect((await readUploadedFile(photo.photoPaths[0]))?.toString("base64")).toBe(PNG);

    const read = await coach.get(`/api/coach/roster/${athleteId}/testing-data-import`);
    expect(read.status).toBe(HTTP.ok);
    expect(read.body).toHaveLength(ROWS_SAVED);
    const first = read.body.find((r: { setNumber: number }) => r.setNumber === SET_ONE);
    expect(first.photo).toMatchObject({ deviceName: "Perch", uploadedByName: "Head Coach" });
    // The gated path leaves only with a signature on it: the production response sweep
    // (server/index.ts) runs signMediaUrlsDeep over every body, which the test harness does not mount.
    expect(signMediaUrlsDeep(first).photo.photoPaths[0]).toMatch(SIGNED);
    expect(first.photoRead).toMatchObject({ velocityMps: SET_ONE_VELOCITY });
    // The row the coach typed by hand carries no photo reading.
    expect(read.body.find((r: { setNumber: number }) => r.setNumber === SET_TWO).photoRead).toBeNull();

    // The bare path is refused.
    const bare = await fetch(`${server.baseUrl}${photo.photoPaths[0]}`);
    expect(bare.status).toBe(HTTP.forbidden);
  });

  it("a saved row can be corrected and filled in, and the photo's reading stays beside it", async () => {
    await apply();
    const [row] = await db.select().from(importedTestingData).where(eq(importedTestingData.setNumber, SET_ONE));
    const patched = await coach.patch(`/api/coach/roster/${athleteId}/testing-data-import/${row.id}`, {
      velocityMps: CORRECTED_VELOCITY,
      powerWatts: FILLED_IN_POWER,
    });
    expect(patched.status).toBe(HTTP.ok);
    expect(patched.body).toMatchObject({ velocityMps: CORRECTED_VELOCITY, powerWatts: FILLED_IN_POWER, loadLbs: LOAD });
    expect(patched.body.editedAt).toBeTruthy();
    expect(patched.body.photoRead).toMatchObject({ velocityMps: SET_ONE_VELOCITY, powerWatts: null });

    // A null clears one box.
    const cleared = await coach.patch(`/api/coach/roster/${athleteId}/testing-data-import/${row.id}`, { loadLbs: null });
    expect(cleared.body.loadLbs).toBeNull();

    const read = await coach.get(`/api/coach/roster/${athleteId}/testing-data-import`);
    expect(read.body.find((r: { id: number }) => r.id === row.id).editedByName).toBe("Head Coach");

    // Another program's coach cannot touch it, and an unknown field is refused.
    expect((await outsider.patch(`/api/coach/roster/${athleteId}/testing-data-import/${row.id}`, { velocityMps: CORRECTED_VELOCITY })).status).toBe(HTTP.notFound);
    expect((await coach.patch(`/api/coach/roster/${athleteId}/testing-data-import/${row.id}`, { athleteId })).status).toBe(HTTP.badRequest);
    expect((await coach.patch(`/api/coach/roster/${athleteId}/testing-data-import/${UNKNOWN_ROW}`, { velocityMps: CORRECTED_VELOCITY })).status).toBe(HTTP.notFound);
  });

  it("the rows count in Device data: history, totals and averages", async () => {
    await apply();
    const res = await coach.get(`/api/coach/roster/${athleteId}/device-readings`);
    expect(res.status).toBe(HTTP.ok);
    const photoReadings = res.body.readings.filter((r: { source: string }) => r.source === "photo");
    expect(photoReadings).toHaveLength(ROWS_SAVED);
    expect(photoReadings[0].deviceName).toBe("Perch (photo)");
    const squat = res.body.summary.find((s: { exercise: string }) => s.exercise === "Back Squat");
    expect(squat.count).toBe(ROWS_SAVED);
    expect(squat.avgVelocityMps).toBeCloseTo(AVERAGE_VELOCITY);
    expect(squat.bestVelocityMps).toBeCloseTo(SET_ONE_VELOCITY);
    expect(squat.bestPowerW).toBe(SET_TWO_POWER);
    // The printout's single velocity column is never filed as a mean or a peak.
    expect(squat.bestMeanVelocityMps).toBeNull();
    expect(squat.bestPeakVelocityMps).toBeNull();
  });

  it("the same printout saved twice keeps one picture", async () => {
    await apply();
    const again = await apply();
    expect(again.body).toMatchObject({ applied: 0, alreadyOnFile: ROWS_SAVED, photoKept: false });
    expect(await db.select().from(testingDataPhotos)).toHaveLength(1);
  });

  it("an under-13 athlete with no verified guardian consent gets nothing saved, and the coach is told why (counsel, 2026-12-05)", async () => {
    const elevenYearsAgo = new Date();
    elevenYearsAgo.setUTCFullYear(elevenYearsAgo.getUTCFullYear() - UNDER_13_AGE);
    await db.update(users).set({ dateOfBirth: elevenYearsAgo.toISOString().slice(0, 10) }).where(eq(users.id, athleteId));
    const res = await apply();
    expect(res.status).toBe(HTTP.created);
    expect(res.body).toMatchObject({ applied: 0, photoKept: false });
    expect(res.body.notSaved[0]).toMatchObject({ athleteId, rows: ROWS_SAVED });
    expect(res.body.notSaved[0].why).toContain("under 13");
    expect(await db.select().from(importedTestingData)).toHaveLength(0);
    expect(await db.select().from(testingDataPhotos)).toHaveLength(0);
  });

  it("the picture and its file go when the last athlete on it is deleted", async () => {
    await apply();
    const [photo] = await db.select().from(testingDataPhotos);
    await storage.deleteUserRecord(athleteId);
    expect(await db.select().from(testingDataPhotos)).toHaveLength(0);
    expect(await readUploadedFile(photo.photoPaths[0])).toBeNull();
  });
});
