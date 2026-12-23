import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, makeUploadedFile, resetDatabase, uploadedFileExists } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";
import { storage } from "./storage";
import { referenceClips, uploadedFiles, videoReviews } from "@shared/schema";

/**
 * THE FORGE REFERENCE LIBRARY, THROUGH THE REAL ROUTES (server/forge-reference-library.ts).
 *
 * Model clips an admin uploads once for everybody. The questions each case answers: who may put
 * one up, who sees it, who may take it down, and whether a review that holds one can be saved by
 * a coach and by a Free Agent while another staff's PRIVATE reference clip is still refused.
 */

type Client = Awaited<ReturnType<typeof loginAs>>;
type LibraryClip = {
  id: number;
  title: string;
  movement: string | null;
  notes: string | null;
  videoUrl: string;
  isForgeLibrary: boolean;
  message?: string;
};
const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;

/** A multipart upload through the real route, as the admin page sends it. */
async function uploadTo(
  server: TestServer,
  client: Client,
  route: string,
  fields: Record<string, string>,
  withFile = true,
): Promise<{ status: number; body: LibraryClip }> {
  const form = new FormData();
  if (withFile) form.append("video", new Blob(["not really a video"], { type: "video/mp4" }), "model.mp4");
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const res = await fetch(`${server.baseUrl}${route}`, {
    method: "POST",
    body: form,
    headers: { cookie: client.cookieHeader(), "x-forge-device-id": client.deviceId },
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as LibraryClip };
}

describe("the Forge reference library", () => {
  let server: TestServer;
  let coach: Awaited<ReturnType<typeof makeLoginableUser>>;
  let rostered: Awaited<ReturnType<typeof makeLoginableUser>>;
  let freeAgent: Awaited<ReturnType<typeof makeLoginableUser>>;
  let adminClient: Client;
  let coachClient: Client;
  let otherCoachClient: Client;
  let freeClient: Client;
  let guardianClient: Client;

  const addModel = (fields: Record<string, string> = { title: "Model back squat", movement: "Back Squat", notes: "Side view" }) =>
    uploadTo(server, adminClient, "/api/admin/reference-library", fields);

  // Everybody signs in once (the login limiter allows fifteen sign-ins a file); each case clears
  // only what it wrote.
  beforeAll(async () => {
    server = await startTestServer();
    await resetDatabase();
    const admin = await makeLoginableUser({ role: "admin", name: "Forge Admin" });
    coach = await makeLoginableUser({ role: "coach", name: "Coach Rivera" });
    const otherCoach = await makeLoginableUser({ role: "coach" });
    rostered = await makeLoginableUser({ role: "athlete", name: "Rostered Athlete" });
    freeAgent = await makeLoginableUser({ role: "athlete", name: "Free Agent" });
    const guardian = await makeLoginableUser({ role: "guardian" });
    await addToRoster(coach.id, rostered.id);
    adminClient = await loginAs(server.baseUrl, admin);
    coachClient = await loginAs(server.baseUrl, coach);
    otherCoachClient = await loginAs(server.baseUrl, otherCoach);
    freeClient = await loginAs(server.baseUrl, freeAgent);
    guardianClient = await loginAs(server.baseUrl, guardian);
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await db.delete(videoReviews);
    await db.delete(referenceClips);
  });

  /** A staff's own reference clip, on record exactly as the coach's upload route leaves it. */
  async function privateReferenceOf(coachId: number, name: string): Promise<string> {
    const videoUrl = await makeUploadedFile(name);
    await db.insert(referenceClips).values({ coachId, title: "Private model", videoUrl, source: "uploaded" });
    return videoUrl;
  }

  describe("who may add to it", () => {
    it("an admin uploads a clip: stored gated, in the upload ledger, flagged as the library's", async () => {
      const made = await addModel();
      expect(made.status).toBe(CREATED);
      expect(made.body).toMatchObject({ title: "Model back squat", movement: "Back Squat", notes: "Side view", isForgeLibrary: true });
      expect(made.body.videoUrl.split("?")[0].startsWith("/uploads/reference-clips/")).toBe(true);

      const [row] = await db.select().from(referenceClips);
      expect(row.isForgeLibrary).toBe(true);
      expect(await uploadedFileExists(row.videoUrl)).toBe(true);
      const ledger = await db.select().from(uploadedFiles);
      expect(ledger.map((f) => f.path)).toContain(row.videoUrl);

      const listed = await adminClient.get("/api/admin/reference-library");
      expect(listed.status).toBe(OK);
      expect(listed.body).toHaveLength(1);
    });

    it("nobody else can: a coach, a Free Agent and a guardian are refused and nothing is stored", async () => {
      const answers = await Promise.all(
        [coachClient, freeClient, guardianClient].map(async (client) => [
          (await uploadTo(server, client, "/api/admin/reference-library", { title: "Mine" })).status,
          (await client.get("/api/admin/reference-library")).status,
        ]),
      );
      expect(answers.flat().every((status) => status === FORBIDDEN)).toBe(true);
      expect(await db.select().from(referenceClips)).toHaveLength(0);
    });

    it("a coach's own upload is never a library clip, whatever the form says", async () => {
      const res = await uploadTo(server, coachClient, "/api/coach/reference-clips", { title: "Staff model", isForgeLibrary: "true" });
      expect(res.status).toBe(CREATED);
      const [row] = await db.select().from(referenceClips);
      expect(row.isForgeLibrary).toBe(false);
      expect((await freeClient.get("/api/athlete/reference-library")).body).toEqual([]);
    });

    it("an upload with no file or no title is refused and leaves no row", async () => {
      expect((await uploadTo(server, adminClient, "/api/admin/reference-library", { title: "No file" }, false)).status).toBe(BAD_REQUEST);
      expect((await addModel({ title: "   " })).status).toBe(BAD_REQUEST);
      expect(await db.select().from(referenceClips)).toHaveLength(0);
    });
  });

  describe("who sees it", () => {
    it("every coach's list carries it, flagged, beside only their own staff's clips", async () => {
      await addModel();
      await privateReferenceOf(coach.id, "staff-model.mp4");

      const mine = (await coachClient.get("/api/coach/reference-clips")).body as LibraryClip[];
      expect(mine.filter((c) => c.isForgeLibrary).map((c) => c.title)).toEqual(["Model back squat"]);
      expect(mine.filter((c) => !c.isForgeLibrary).map((c) => c.title)).toEqual(["Private model"]);

      // The other program's coach sees the library clip and NOT the first staff's own.
      const theirs = (await otherCoachClient.get("/api/coach/reference-clips")).body as LibraryClip[];
      expect(theirs.map((c) => c.title)).toEqual(["Model back squat"]);
    });

    it("the athlete route lists library clips only, and a guardian is not given it", async () => {
      await addModel();
      await privateReferenceOf(coach.id, "staff-model.mp4");

      const lists = await Promise.all(
        [freeClient, coachClient, adminClient].map((client) => client.get("/api/athlete/reference-library")),
      );
      lists.forEach((res) => {
        expect(res.status).toBe(OK);
        expect((res.body as LibraryClip[]).map((c) => c.title)).toEqual(["Model back squat"]);
        expect((res.body as LibraryClip[]).every((c) => c.isForgeLibrary)).toBe(true);
      });
      expect((await guardianClient.get("/api/athlete/reference-library")).status).toBe(FORBIDDEN);
    });
  });

  describe("who may change or remove it", () => {
    it("a coach cannot delete a library clip; it stays listed and its file stays on disk", async () => {
      const made = await addModel();
      const refused = await coachClient.delete(`/api/coach/reference-clips/${made.body.id}`);
      expect(refused.status).toBe(NOT_FOUND);
      expect((await coachClient.delete(`/api/admin/reference-library/${made.body.id}`)).status).toBe(FORBIDDEN);
      const [row] = await db.select().from(referenceClips);
      expect(row.id).toBe(made.body.id);
      expect(await uploadedFileExists(row.videoUrl)).toBe(true);
    });

    it("an admin edits the title, movement and notes; an empty box clears that field", async () => {
      const made = await addModel();
      const edited = await adminClient.patch(`/api/admin/reference-library/${made.body.id}`, {
        title: "Model squat, side",
        movement: "",
        notes: "Watch the knees",
      });
      expect(edited.status).toBe(OK);
      expect(edited.body).toMatchObject({ title: "Model squat, side", movement: null, notes: "Watch the knees" });
      expect((await adminClient.patch(`/api/admin/reference-library/${made.body.id}`, { title: "" })).status).toBe(BAD_REQUEST);
      // A coach cannot, and an admin cannot edit a staff's own clip through this route.
      expect((await coachClient.patch(`/api/admin/reference-library/${made.body.id}`, { title: "x" })).status).toBe(FORBIDDEN);
      await privateReferenceOf(coach.id, "staff-model.mp4");
      const [staffRow] = (await db.select().from(referenceClips)).filter((r) => !r.isForgeLibrary);
      expect((await adminClient.patch(`/api/admin/reference-library/${staffRow.id}`, { title: "x" })).status).toBe(NOT_FOUND);
      expect((await adminClient.delete(`/api/admin/reference-library/${staffRow.id}`)).status).toBe(NOT_FOUND);
    });

    it("an admin deletes it: the row and the file go, and a review that held it says the clip is gone", async () => {
      const made = await addModel();
      const libraryUrl = made.body.videoUrl.split("?")[0];
      const lift = await makeUploadedFile("free-agent-squat.mp4");
      await storage.recordUploadedFile(lift, freeAgent.id);
      const review = await freeClient.post("/api/athlete/self-reviews", {
        title: "Me vs the model",
        leftClip: { videoUrl: lift, source: "set", label: "My squat" },
        rightClip: { videoUrl: libraryUrl, source: "reference", label: "Model back squat" },
      });
      expect(review.status).toBe(CREATED);

      expect((await adminClient.delete(`/api/admin/reference-library/${made.body.id}`)).status).toBe(OK);
      expect(await db.select().from(referenceClips)).toHaveLength(0);
      expect(await uploadedFileExists(libraryUrl)).toBe(false);
      const [kept] = await db.select().from(videoReviews);
      expect(kept.purgedAt).not.toBeNull();
      expect((await adminClient.delete(`/api/admin/reference-library/${made.body.id}`)).status).toBe(NOT_FOUND);
    });
  });

  describe("a review whose second clip is a library clip", () => {
    it("a coach saves one about a roster athlete", async () => {
      const libraryUrl = (await addModel()).body.videoUrl.split("?")[0];
      const lift = await makeUploadedFile("rostered-squat.mp4");
      await storage.recordUploadedFile(lift, rostered.id);
      const made = await coachClient.post("/api/coach/video-reviews", {
        title: "Squat vs the model",
        athleteId: rostered.id,
        leftClip: { videoUrl: lift, source: "set", label: "Squat" },
        rightClip: { videoUrl: libraryUrl, source: "reference", label: "Model back squat" },
      });
      expect(made.status).toBe(CREATED);
    });

    it("a Free Agent saves one as a self-review", async () => {
      const libraryUrl = (await addModel()).body.videoUrl.split("?")[0];
      const lift = await makeUploadedFile("free-agent-squat.mp4");
      await storage.recordUploadedFile(lift, freeAgent.id);
      const made = await freeClient.post("/api/athlete/self-reviews", {
        title: "Me vs the model",
        leftClip: { videoUrl: lift, source: "set", label: "My squat" },
        rightClip: { videoUrl: libraryUrl, source: "reference", label: "Model back squat" },
      });
      expect(made.status).toBe(CREATED);
    });

    it("another coach's PRIVATE reference clip is still refused, to a coach and to a Free Agent", async () => {
      // Premise: the same requests with a LIBRARY clip are saved (the two cases above), so a
      // refusal here is about whose clip it is and nothing else.
      const privateUrl = await privateReferenceOf(coach.id, "staff-model.mp4");
      const right = { videoUrl: privateUrl, source: "reference", label: "Private model" };

      const stolenByCoach = await otherCoachClient.post("/api/coach/video-reviews", { title: "x", leftClip: right, rightClip: null });
      expect(stolenByCoach.status).toBe(BAD_REQUEST);

      const lift = await makeUploadedFile("free-agent-squat.mp4");
      await storage.recordUploadedFile(lift, freeAgent.id);
      const stolenByFreeAgent = await freeClient.post("/api/athlete/self-reviews", {
        title: "x",
        leftClip: { videoUrl: lift, source: "set", label: "My squat" },
        rightClip: right,
      });
      expect(stolenByFreeAgent.status).toBe(BAD_REQUEST);
      expect(await db.select().from(videoReviews)).toHaveLength(0);

      // The staff that owns it may still use it.
      const own = await coachClient.post("/api/coach/video-reviews", { title: "x", leftClip: right, rightClip: null });
      expect(own.status).toBe(CREATED);
    });
  });

  describe("when the admin who uploaded it is deleted", () => {
    it("the library is handed to another admin and stays; a coach never sees who uploaded it", async () => {
      // Uploaded by an admin whose account then goes. A second admin exists (the one signed in).
      const leaving = await makeLoginableUser({ role: "admin", name: "Leaving Admin" });
      const videoUrl = await makeUploadedFile("kept-model.mp4");
      await db.insert(referenceClips).values({ coachId: leaving.id, title: "Kept model", videoUrl, source: "uploaded", isForgeLibrary: true });
      const privateUrl = await makeUploadedFile("leaving-private.mp4");
      await db.insert(referenceClips).values({ coachId: leaving.id, title: "Their own", videoUrl: privateUrl, source: "uploaded" });

      const seen = (await coachClient.get("/api/coach/reference-clips")).body as (LibraryClip & { coachId?: number })[];
      expect(seen.find((c) => c.title === "Kept model")?.coachId).toBe(0);

      await storage.deleteUserRecord(leaving.id);

      const after = (await coachClient.get("/api/coach/reference-clips")).body as LibraryClip[];
      expect(after.map((c) => c.title)).toEqual(["Kept model"]);
      expect(await uploadedFileExists(videoUrl)).toBe(true);
      // Their own private clip was theirs and went with them.
      expect(await uploadedFileExists(privateUrl)).toBe(false);
    });
  });
});
