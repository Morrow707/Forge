import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, makeUploadedFile, resetDatabase, uploadedFileExists } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";
import { storage } from "./storage";
import { testOutbox } from "./email";
import { coachStaff, guardianLinks, notifications, ownVideoClips, referenceClips, users, videoReviews } from "@shared/schema";

/**
 * THE VIDEO HOME, THROUGH THE REAL ROUTES (server/video-home.ts).
 *
 * A clip filmed or imported here hangs off no set, so everything that normally comes from the
 * set has to come from the clip's own row: whose it is, who it shows, and when it has to go.
 * Each case below is one of those, plus "send to athlete", where the question is who is written
 * to when the athlete is a minor.
 */

type Client = Awaited<ReturnType<typeof loginAs>>;
type ClipBody = { id: number; videoUrl: string; origin: string; aboutAthleteId: number | null; message?: string };
const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TEEN_AGE = 15;
const CHILD_AGE = 11;
const ISO_DATE_LENGTH = 10;
const MS_PER_DAY = 86_400_000;
// Under 13 a video is kept 30 days; 13 to 17, 90 days.
const PAST_CHILD_WINDOW_DAYS = 40;
const PAST_TEEN_WINDOW_DAYS = 100;
// Read by SUBJECT, never by count of the whole outbox: a sign-in's "new login" email is sent
// without being awaited and can land after any response.
const sentMail = () => testOutbox.filter((m) => m.subject === "Your coach reviewed your video" || m.subject.startsWith("A review of "));
const yearsAgo = (n: number) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - n);
  return d.toISOString().slice(0, ISO_DATE_LENGTH);
};

/** A multipart import through the real route, as the page sends it. */
async function importClip(
  server: TestServer,
  client: Client,
  fields: Record<string, string>,
  withFile = true,
): Promise<{ status: number; body: ClipBody }> {
  const form = new FormData();
  if (withFile) form.append("video", new Blob(["not really a video"], { type: "video/mp4" }), "clip.mp4");
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const res = await fetch(`${server.baseUrl}/api/video-home/clips`, {
    method: "POST",
    body: form,
    headers: { cookie: client.cookieHeader(), "x-forge-device-id": client.deviceId },
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as ClipBody };
}

describe("the Video home", () => {
  let server: TestServer;
  let coach: Awaited<ReturnType<typeof makeLoginableUser>>;
  let otherCoach: Awaited<ReturnType<typeof makeLoginableUser>>;
  let coachClient: Client;
  let otherCoachClient: Client;
  let adult: Awaited<ReturnType<typeof makeLoginableUser>>;
  let second: Awaited<ReturnType<typeof makeLoginableUser>>;

  let freeAgent: Awaited<ReturnType<typeof makeLoginableUser>>;
  let parent: Awaited<ReturnType<typeof makeLoginableUser>>;
  let coachedClient: Client;
  let freeClient: Client;
  let basicClient: Client;
  let trainerClient: Client;
  let parentClient: Client;

  // EVERYBODY SIGNS IN ONCE. The login limiter allows fifteen sign-ins a file, so the people are
  // made here and each case clears only what it wrote.
  beforeAll(async () => {
    server = await startTestServer();
    await resetDatabase();
    coach = await makeLoginableUser({ role: "coach", name: "Coach Rivera" });
    otherCoach = await makeLoginableUser({ role: "coach" });
    adult = await makeLoginableUser({ role: "athlete", name: "Adult Athlete" });
    second = await makeLoginableUser({ role: "athlete", name: "Second Athlete" });
    freeAgent = await makeLoginableUser({ role: "athlete" });
    parent = await makeLoginableUser({ role: "guardian", name: "Parent" });
    const basic = await makeLoginableUser({ role: "athlete", isBetaAccount: false, freeAgentTier: "basic" });
    const trainer = await makeLoginableUser({ role: "coach" });
    await db.insert(coachStaff).values({ primaryCoachId: coach.id, staffCoachId: trainer.id, staffKind: "athletic_trainer" });
    await addToRoster(coach.id, adult.id);
    await addToRoster(coach.id, second.id);
    coachClient = await loginAs(server.baseUrl, coach);
    otherCoachClient = await loginAs(server.baseUrl, otherCoach);
    coachedClient = await loginAs(server.baseUrl, adult);
    freeClient = await loginAs(server.baseUrl, freeAgent);
    basicClient = await loginAs(server.baseUrl, basic);
    trainerClient = await loginAs(server.baseUrl, trainer);
    parentClient = await loginAs(server.baseUrl, parent);
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await db.delete(videoReviews);
    await db.delete(ownVideoClips);
    await db.delete(referenceClips);
    await db.delete(notifications);
    await db.delete(guardianLinks);
    await db.update(users).set({ trackingOptOut: false }).where(eq(users.id, adult.id));
    testOutbox.length = 0;
  });

  describe("who may open it and add to it", () => {
    it("a coach and a Free Agent may; a coached athlete may not; a trainer reads only", async () => {
      expect((await coachClient.get("/api/video-home/access")).body).toMatchObject({ page: true, canAdd: true, namesAthlete: true });

      expect((await freeClient.get("/api/video-home/access")).body).toMatchObject({ page: true, canAdd: true, namesAthlete: false });

      expect((await coachedClient.get("/api/video-home/access")).body).toMatchObject({ page: false, canAdd: false, reason: "coached_athlete" });
      const refused = await importClip(server, coachedClient, { title: "Mine" });
      expect(refused.status).toBe(FORBIDDEN);
      expect(await db.select().from(ownVideoClips)).toHaveLength(0);

      expect((await trainerClient.get("/api/video-home/access")).body).toMatchObject({ page: true, canAdd: false, reason: "athletic_trainer" });
      expect((await importClip(server, trainerClient, { title: "T", aboutAthleteId: "none" })).status).toBe(FORBIDDEN);
    });

    it("a Free Agent whose plan has no camera opens the page and cannot add", async () => {
      const access = (await basicClient.get("/api/video-home/access")).body;
      expect(access).toMatchObject({ page: true, canAdd: false, reason: "no_camera" });
      expect((await importClip(server, basicClient, { title: "Mine" })).status).toBe(FORBIDDEN);
    });
  });

  describe("an imported clip", () => {
    it("is kept in the gated directory, in the upload ledger, under its owner, about the athlete named", async () => {
      const res = await importClip(server, coachClient, { title: "Adult squat", aboutAthleteId: String(adult.id) });
      expect(res.status).toBe(CREATED);
      expect(res.body.videoUrl.startsWith("/uploads/own-clips/")).toBe(true);
      const [row] = await db.select().from(ownVideoClips);
      expect(row).toMatchObject({ ownerId: coach.id, aboutAthleteId: adult.id, origin: "imported", title: "Adult squat" });
      expect(await storage.getUploadedFileOwnerId(row.videoUrl)).toBe(coach.id);
      expect(await uploadedFileExists(row.videoUrl)).toBe(true);

      const mine = (await coachClient.get("/api/video-home/clips")).body as { id: number; aboutAthleteName: string }[];
      expect(mine).toHaveLength(1);
      expect(mine[0].aboutAthleteName).toBe("Adult Athlete");
      // Another coach lists nothing and cannot delete it.
      expect((await otherCoachClient.get("/api/video-home/clips")).body).toEqual([]);
      expect((await otherCoachClient.delete(`/api/video-home/clips/${row.id}`)).status).toBe(NOT_FOUND);
      expect(await uploadedFileExists(row.videoUrl)).toBe(true);
    });

    it("a coach has to say who it shows, and the athlete has to be on their roster", async () => {
      const unsaid = await importClip(server, coachClient, { title: "Who?" });
      expect(unsaid.status).toBe(BAD_REQUEST);
      const stranger = await makeLoginableUser({ role: "athlete" });
      const notMine = await importClip(server, coachClient, { title: "Stranger", aboutAthleteId: String(stranger.id) });
      expect(notMine.status).toBe(NOT_FOUND);
      // A refused import leaves no row and no file.
      expect(await db.select().from(ownVideoClips)).toHaveLength(0);
      const nobody = await importClip(server, coachClient, { title: "My own lift", aboutAthleteId: "none" });
      expect(nobody.status).toBe(CREATED);
      expect(nobody.body.aboutAthleteId).toBeNull();
    });

    it("is refused, with a sentence, for an athlete whose camera collection is off", async () => {
      await db.update(users).set({ trackingOptOut: true }).where(eq(users.id, adult.id));
      const res = await importClip(server, coachClient, { title: "Opted out", aboutAthleteId: String(adult.id) });
      expect(res.status).toBe(FORBIDDEN);
      expect(res.body.message).toContain("Camera collection is turned off");
      expect(await db.select().from(ownVideoClips)).toHaveLength(0);
    });

    it("is refused for a minor with no video consent from a parent or guardian, and kept once it is given", async () => {
      const minor = await makeLoginableUser({ role: "athlete", name: "Minor Athlete", dateOfBirth: yearsAgo(TEEN_AGE) });
      await addToRoster(coach.id, minor.id);
      const before = await importClip(server, coachClient, { title: "Minor", aboutAthleteId: String(minor.id) });
      expect(before.status).toBe(FORBIDDEN);
      expect(before.body.message).toContain("parent or guardian");
      await storage.logConsentRecord({
        userId: minor.id,
        consentType: "biometric_waiver",
        documentText: "Video and Biometric Consent",
        givenByUserId: parent.id,
      });
      const after = await importClip(server, coachClient, { title: "Minor", aboutAthleteId: String(minor.id) });
      expect(after.status).toBe(CREATED);
    });
  });

  describe("a clip filmed with the recorder", () => {
    it("has to be this account's own upload, and is added only once", async () => {
      const mine = await makeUploadedFile("filmed-by-coach.mp4");
      await storage.recordUploadedFile(mine, coach.id);
      const ok = await importClip(server, coachClient, { title: "Filmed", aboutAthleteId: "none", videoUrl: mine }, false);
      expect(ok.status).toBe(CREATED);
      expect(ok.body.origin).toBe("filmed");
      // The same clip twice is refused.
      expect((await importClip(server, coachClient, { title: "Again", aboutAthleteId: "none", videoUrl: mine }, false)).status).toBe(BAD_REQUEST);

      // Somebody else's upload: a filename is not a permission.
      const theirs = await makeUploadedFile("filmed-by-athlete.mp4");
      await storage.recordUploadedFile(theirs, adult.id);
      const stolen = await importClip(server, coachClient, { title: "Theirs", aboutAthleteId: "none", videoUrl: theirs }, false);
      expect(stolen.status).toBe(BAD_REQUEST);
      expect(await uploadedFileExists(theirs)).toBe(true);
      expect(await db.select().from(ownVideoClips)).toHaveLength(1);
    });
  });

  describe("a review on one clip", () => {
    it("is created with no right side, and only about the athlete the clip shows", async () => {
      const clip = (await importClip(server, coachClient, { title: "Adult squat", aboutAthleteId: String(adult.id) })).body;
      const leftClip = { videoUrl: clip.videoUrl, source: "upload", label: "Adult squat" };

      const made = await coachClient.post("/api/coach/video-reviews", { title: "Adult squat", athleteId: adult.id, leftClip, rightClip: null });
      expect(made.status).toBe(CREATED);
      expect(made.body.rightClip).toBeNull();

      // The same clip in a review about a DIFFERENT athlete would share one athlete's video with another.
      const wrong = await coachClient.post("/api/coach/video-reviews", { title: "x", athleteId: second.id, leftClip, rightClip: null });
      expect(wrong.status).toBe(BAD_REQUEST);
      expect(wrong.body.message).toContain("different athlete");

      // Another coach who learned the path cannot build a review on it.
      const stolen = await otherCoachClient.post("/api/coach/video-reviews", { title: "x", leftClip, rightClip: null });
      expect(stolen.status).toBe(BAD_REQUEST);
      expect(await db.select().from(videoReviews)).toHaveLength(1);
    });

    it("a Free Agent reviews their own imported clip as a self-review", async () => {
      const clip = (await importClip(server, freeClient, { title: "My jump" })).body;
      expect(clip.aboutAthleteId).toBe(freeAgent.id);
      const made = await freeClient.post("/api/athlete/self-reviews", {
        title: "My jump",
        leftClip: { videoUrl: clip.videoUrl, source: "upload", label: "My jump" },
        rightClip: null,
      });
      expect(made.status).toBe(CREATED);
    });
  });

  describe("a comparison that uses a reference clip (found 2026-12-22)", () => {
    it("is refused when the library clip is named as a set, and saved when it is named as a reference", async () => {
      const athleteClip = await makeUploadedFile("athlete-squat.mp4");
      await storage.recordUploadedFile(athleteClip, adult.id);
      // A library upload is on disk with NO ledger row, exactly as the reference upload route leaves it.
      const libraryFile = (await makeUploadedFile("model-squat.mp4")).replace("/form-videos/", "/reference-clips/");
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const { UPLOADS_ROOT } = await import("./uploaded-files");
      await fs.mkdir(path.join(UPLOADS_ROOT, "reference-clips"), { recursive: true });
      await fs.writeFile(path.join(UPLOADS_ROOT, libraryFile.replace("/uploads/", "")), "model");
      await db.insert(referenceClips).values({ coachId: coach.id, title: "Model squat", videoUrl: libraryFile, source: "uploaded" });

      const left = { videoUrl: athleteClip, source: "set", label: "Squat" };
      // What the compare screen sent before the fix: both sides "set".
      const asSet = await coachClient.post("/api/coach/video-reviews", {
        title: "Squat vs model",
        athleteId: adult.id,
        leftClip: left,
        rightClip: { videoUrl: libraryFile, source: "set", label: "Model squat" },
      });
      expect(asSet.status).toBe(BAD_REQUEST);
      // What it sends now.
      const asReference = await coachClient.post("/api/coach/video-reviews", {
        title: "Squat vs model",
        athleteId: adult.id,
        leftClip: left,
        rightClip: { videoUrl: libraryFile, source: "reference", label: "Model squat" },
      });
      expect(asReference.status).toBe(CREATED);
    });
  });

  describe("when footage has to go", () => {
    it("deleting a clip removes its file; deleting the owner or the athlete it shows removes it too", async () => {
      const leaving = await makeLoginableUser({ role: "athlete", name: "Leaving Athlete" });
      await addToRoster(coach.id, leaving.id);
      const a = (await importClip(server, coachClient, { title: "A", aboutAthleteId: String(adult.id) })).body;
      const b = (await importClip(server, coachClient, { title: "B", aboutAthleteId: String(leaving.id) })).body;

      expect((await coachClient.delete(`/api/video-home/clips/${a.id}`)).status).toBe(OK);
      expect(await uploadedFileExists(a.videoUrl)).toBe(false);

      // The athlete shown deletes their account: the coach's clip of them goes, file and row.
      expect(await uploadedFileExists(b.videoUrl)).toBe(true);
      await storage.deleteUserRecord(leaving.id);
      expect(await uploadedFileExists(b.videoUrl)).toBe(false);
      expect(await db.select().from(ownVideoClips).where(eq(ownVideoClips.id, b.id))).toHaveLength(0);

      // The owner deletes their account: what they added goes with them, whoever it shows.
      const goingCoach = await makeLoginableUser({ role: "coach" });
      const theirFile = await makeUploadedFile("going-coach-own.mp4");
      await storage.recordUploadedFile(theirFile, goingCoach.id);
      await storage.createOwnVideoClip({ ownerId: goingCoach.id, aboutAthleteId: null, title: "C", videoUrl: theirFile, origin: "filmed" });
      await storage.deleteUserRecord(goingCoach.id);
      expect(await uploadedFileExists(theirFile)).toBe(false);
    });

    it("a clip that shows a minor leaves on the minor's window; an adult's stays", async () => {
      const minor = await makeLoginableUser({ role: "athlete", dateOfBirth: yearsAgo(TEEN_AGE) });
      const child = await makeLoginableUser({ role: "athlete", dateOfBirth: yearsAgo(CHILD_AGE) });
      await addToRoster(coach.id, minor.id);
      await addToRoster(coach.id, child.id);
      await Promise.all(
        [minor, child].map((kid) =>
          storage.logConsentRecord({ userId: kid.id, consentType: "biometric_waiver", documentText: "Consent", givenByUserId: coach.id }),
        ),
      );
      const teen = (await importClip(server, coachClient, { title: "Teen", aboutAthleteId: String(minor.id) })).body;
      const kid = (await importClip(server, coachClient, { title: "Child", aboutAthleteId: String(child.id) })).body;
      const grown = (await importClip(server, coachClient, { title: "Adult", aboutAthleteId: String(adult.id) })).body;

      // Nothing is due on the day it was added.
      expect(await storage.purgeOwnVideoClipsPastMinorRetention()).toBe(0);

      // 40 days old: past the under-13 window (30), inside the 13-17 window (90).
      const fortyDays = new Date(Date.now() - PAST_CHILD_WINDOW_DAYS * MS_PER_DAY);
      await db.update(ownVideoClips).set({ createdAt: fortyDays });
      expect(await storage.purgeOwnVideoClipsPastMinorRetention()).toBe(1);
      expect(await uploadedFileExists(kid.videoUrl)).toBe(false);
      expect(await uploadedFileExists(teen.videoUrl)).toBe(true);

      // 100 days old: the teen's goes; the adult's never does.
      await db.update(ownVideoClips).set({ createdAt: new Date(Date.now() - PAST_TEEN_WINDOW_DAYS * MS_PER_DAY) });
      expect(await storage.purgeOwnVideoClipsPastMinorRetention()).toBe(1);
      expect(await uploadedFileExists(teen.videoUrl)).toBe(false);
      expect(await uploadedFileExists(grown.videoUrl)).toBe(true);
    });
  });

  describe("send to athlete", () => {
    async function reviewAbout(athleteId: number) {
      const clip = await makeUploadedFile(`set-${athleteId}.mp4`);
      await storage.recordUploadedFile(clip, athleteId);
      const made = await coachClient.post("/api/coach/video-reviews", {
        title: "Squat review",
        athleteId,
        leftClip: { videoUrl: clip, source: "set", label: "Squat" },
        rightClip: null,
      });
      expect(made.status).toBe(CREATED);
      testOutbox.length = 0;
      return made.body.id as number;
    }

    it("an adult: shared in the app, told in the app, and emailed a sign-in link, not a public one", async () => {
      const id = await reviewAbout(adult.id);
      const res = await coachClient.post(`/api/coach/video-reviews/${id}/send`);
      expect(res.status).toBe(OK);
      expect(res.body.recipients).toEqual([{ who: "athlete", delivery: "emailed" }]);

      const [row] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
      expect(row.sharedWithAthleteAt).not.toBeNull();
      const told = await db.select().from(notifications).where(eq(notifications.userId, adult.id));
      expect(told.some((n) => n.type === "video_review")).toBe(true);

      const mail = sentMail();
      expect(mail).toHaveLength(1);
      expect(mail[0].to).toBe(adult.email);
      expect(mail[0].html).toContain(`/athlete/video-reviews/${id}`);
      expect(mail[0].html).not.toContain("/api/review-exports/");
      expect(mail[0].html).not.toContain("/uploads/");
      expect(mail[0].html).toContain("Coach Rivera");
    });

    it("13 to 17: the athlete and the linked parent or guardian", async () => {
      const teen = await makeLoginableUser({ role: "athlete", name: "Teen Athlete", dateOfBirth: yearsAgo(TEEN_AGE) });
      await addToRoster(coach.id, teen.id);
      await db.insert(guardianLinks).values({ athleteId: teen.id, guardianId: parent.id });
      const id = await reviewAbout(teen.id);

      const res = await coachClient.post(`/api/coach/video-reviews/${id}/send`);
      expect(res.body.recipients).toEqual([
        { who: "athlete", delivery: "emailed" },
        { who: "guardian", delivery: "emailed" },
      ]);
      const mail = sentMail();
      expect(mail.map((m) => m.to).sort()).toEqual([parent.email, teen.email].sort());
      const toParent = mail.find((m) => m.to === parent.email)!;
      expect(toParent.subject).toBe("A review of Teen Athlete's video");
      expect(toParent.html).toContain(`/guardian/video-reviews/${teen.id}/${id}`);
      const toldParent = await db.select().from(notifications).where(eq(notifications.userId, parent.id));
      expect(toldParent).toHaveLength(1);

      // And the guardian's link opens the review through the guardian's own read.
      const read = await parentClient.get(`/api/guardian/athletes/${teen.id}/video-reviews/${id}`);
      expect(read.status).toBe(OK);
    });

    it("a parent whose own account is a coach opens the link on that account, and an unlinked coach does not", async () => {
      // The parent of a teen may already have a Forge account of their own (a coach who signs
      // their child up). The guardian link then sits on THAT account, and the emailed link was
      // refused to exactly them while the guardian routes asked for the guardian role.
      const teen = await makeLoginableUser({ role: "athlete", name: "Teen Athlete", dateOfBirth: yearsAgo(TEEN_AGE) });
      await addToRoster(coach.id, teen.id);
      await db.insert(guardianLinks).values({ athleteId: teen.id, guardianId: otherCoach.id });
      const id = await reviewAbout(teen.id);
      await coachClient.post(`/api/coach/video-reviews/${id}/send`);

      const read = await otherCoachClient.get(`/api/guardian/athletes/${teen.id}/video-reviews/${id}`);
      expect(read.status).toBe(OK);
      const list = await otherCoachClient.get(`/api/guardian/athletes/${teen.id}/video-reviews`);
      expect(list.status).toBe(OK);

      // The link is the permission, never the account's kind: a coach with no link to this
      // child gets nothing, and neither does the linked parent for a different child.
      const stranger = await trainerClient.get(`/api/guardian/athletes/${teen.id}/video-reviews/${id}`);
      expect([NOT_FOUND, 403]).toContain(stranger.status);
      const wrongChild = await otherCoachClient.get(`/api/guardian/athletes/${adult.id}/video-reviews/${id}`);
      expect([NOT_FOUND, 403]).toContain(wrongChild.status);
    });

    it("under 13: the parent or guardian only, never the child", async () => {
      const child = await makeLoginableUser({ role: "athlete", name: "Young Athlete", dateOfBirth: yearsAgo(CHILD_AGE) });
      await addToRoster(coach.id, child.id);
      await db.insert(guardianLinks).values({ athleteId: child.id, guardianId: parent.id });
      const id = await reviewAbout(child.id);

      const res = await coachClient.post(`/api/coach/video-reviews/${id}/send`);
      expect(res.body.recipients).toEqual([{ who: "guardian", delivery: "emailed" }]);
      const mail = sentMail();
      expect(mail).toHaveLength(1);
      expect(mail[0].to).toBe(parent.email);
      expect(mail.some((m) => m.to === child.email)).toBe(false);
    });

    it("under 13 with no guardian linked: shared in the app and said to be app only", async () => {
      const child = await makeLoginableUser({ role: "athlete", dateOfBirth: yearsAgo(CHILD_AGE) });
      await addToRoster(coach.id, child.id);
      const id = await reviewAbout(child.id);
      const res = await coachClient.post(`/api/coach/video-reviews/${id}/send`);
      expect(res.body.recipients).toEqual([{ who: "guardian", delivery: "in_app_only", detail: "no_email" }]);
      expect(sentMail()).toHaveLength(0);
    });

    it("is refused to another coach, and for a review about nobody", async () => {
      const id = await reviewAbout(adult.id);
      expect((await otherCoachClient.post(`/api/coach/video-reviews/${id}/send`)).status).toBe(NOT_FOUND);
      const [row] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
      expect(row.sharedWithAthleteAt).toBeNull();

      const own = await makeUploadedFile("coach-own.mp4");
      await storage.recordUploadedFile(own, coach.id);
      const mine = await coachClient.post("/api/coach/video-reviews", {
        title: "My own lift",
        leftClip: { videoUrl: own, source: "set", label: "Mine" },
        rightClip: null,
      });
      expect((await coachClient.post(`/api/coach/video-reviews/${mine.body.id}/send`)).status).toBe(BAD_REQUEST);
      expect(sentMail()).toHaveLength(0);
    });

    it("an athletic trainer cannot send one", async () => {
      const id = await reviewAbout(adult.id);
      expect((await trainerClient.post(`/api/coach/video-reviews/${id}/send`)).status).toBe(FORBIDDEN);
      expect(sentMail()).toHaveLength(0);
    });

    it("the coach who made a review deletes it; the set clip stays, and nobody else can", async () => {
      const id = await reviewAbout(adult.id);
      const [before] = await db.select().from(videoReviews).where(eq(videoReviews.id, id));
      const setClip = (before.leftClip as { videoUrl: string }).videoUrl;

      // Another coach, the staff's athletic trainer and the athlete it is about: all refused.
      expect((await otherCoachClient.delete(`/api/coach/video-reviews/${id}`)).status).toBe(NOT_FOUND);
      expect((await trainerClient.delete(`/api/coach/video-reviews/${id}`)).status).toBe(FORBIDDEN);
      expect((await coachedClient.delete(`/api/athlete/self-reviews/${id}`)).status).toBe(NOT_FOUND);
      expect(await db.select().from(videoReviews).where(eq(videoReviews.id, id))).toHaveLength(1);

      expect((await coachClient.delete(`/api/coach/video-reviews/${id}`)).status).toBe(OK);
      expect(await db.select().from(videoReviews).where(eq(videoReviews.id, id))).toHaveLength(0);
      // The athlete's set clip is their training record, not the review's.
      expect(await uploadedFileExists(setClip)).toBe(true);
      expect((await coachClient.delete(`/api/coach/video-reviews/${id}`)).status).toBe(NOT_FOUND);
    });

    it("a review keeps the moments the two clips were matched on, and refuses a list that is not one", async () => {
      const left = await makeUploadedFile("matched-left.mp4");
      const right = await makeUploadedFile("matched-right.mp4");
      await storage.recordUploadedFile(left, adult.id);
      await storage.recordUploadedFile(right, adult.id);
      const body = {
        title: "Matched",
        athleteId: adult.id,
        leftClip: { videoUrl: left, source: "set", label: "Now" },
        rightClip: { videoUrl: right, source: "set", label: "Before" },
        syncL: 1,
        syncR: 4,
      };
      const points = [{ l: 1, r: 4 }, { l: 3, r: 5 }, { l: 4.5, r: 7 }];
      const made = await coachClient.post("/api/coach/video-reviews", { ...body, syncPoints: points });
      expect(made.status).toBe(CREATED);
      const read = await coachClient.get(`/api/coach/video-reviews/${made.body.id}`);
      expect(read.body.syncPoints).toEqual(points);
      expect(read.body.syncL).toBe(1);

      // One moment is the plain sync mark, not a list; seven is more than anybody lines up.
      expect((await coachClient.post("/api/coach/video-reviews", { ...body, syncPoints: [points[0]] })).status).toBe(BAD_REQUEST);
      const seven = Array.from({ length: 7 }, (_, i) => ({ l: i, r: i }));
      expect((await coachClient.post("/api/coach/video-reviews", { ...body, syncPoints: seven })).status).toBe(BAD_REQUEST);
      // A review saved with none reads null, as every older review does.
      const plain = await coachClient.post("/api/coach/video-reviews", body);
      expect((await coachClient.get(`/api/coach/video-reviews/${plain.body.id}`)).body.syncPoints).toBeNull();
    });

    it("a clip uploaded only for the review goes with it, unless the Video page or another review still holds it", async () => {
      const make = async (name: string) => {
        const url = await makeUploadedFile(name);
        await storage.recordUploadedFile(url, coach.id);
        const made = await coachClient.post("/api/coach/video-reviews", {
          title: name,
          athleteId: adult.id,
          leftClip: { videoUrl: url, source: "upload", label: name },
          rightClip: null,
        });
        expect(made.status).toBe(CREATED);
        return { id: made.body.id as number, url };
      };
      // 1. Only this review holds the clip: the file goes.
      const alone = await make("only-for-review.mp4");
      expect((await coachClient.delete(`/api/coach/video-reviews/${alone.id}`)).status).toBe(OK);
      expect(await uploadedFileExists(alone.url)).toBe(false);

      // 2. Still listed on the Video page: the file stays.
      const listed = await importClip(server, coachClient, { title: "Listed", aboutAthleteId: String(adult.id) });
      expect(listed.status).toBe(CREATED);
      const listedPath = listed.body.videoUrl.split("?")[0];
      const onPage = await coachClient.post("/api/coach/video-reviews", {
        title: "Listed",
        athleteId: adult.id,
        leftClip: { videoUrl: listedPath, source: "upload", label: "Listed" },
        rightClip: null,
      });
      expect(onPage.status).toBe(CREATED);
      expect((await coachClient.delete(`/api/coach/video-reviews/${onPage.body.id}`)).status).toBe(OK);
      expect(await uploadedFileExists(listedPath)).toBe(true);
      expect(await db.select().from(ownVideoClips)).toHaveLength(1);

      // 3. Another review uses the same clip: the file stays until the last one goes.
      const shared = await make("in-two-reviews.mp4");
      const twin = await coachClient.post("/api/coach/video-reviews", {
        title: "Twin",
        athleteId: adult.id,
        leftClip: { videoUrl: shared.url, source: "upload", label: "Twin" },
        rightClip: null,
      });
      expect(twin.status).toBe(CREATED);
      expect((await coachClient.delete(`/api/coach/video-reviews/${shared.id}`)).status).toBe(OK);
      expect(await uploadedFileExists(shared.url)).toBe(true);
      expect((await coachClient.delete(`/api/coach/video-reviews/${twin.body.id}`)).status).toBe(OK);
      expect(await uploadedFileExists(shared.url)).toBe(false);
    });
  });
});
