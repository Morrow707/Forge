/* THE VIDEO HOME (2026-12-22). Scott: "a way to just take a video of whatever's in front of you,
 * so add a way to take videos from that portion of forge" and, for a coach at a computer, "save
 * their edits, and then email ... the athlete in question the video".
 *
 * Three things live here:
 *   1. WHO MAY OPEN IT AND ADD TO IT (`videoHomeAccessFor`), asked by the routes below and by the
 *      page over HTTP. A coach and an admin open it; a Free Agent opens it; a coached athlete does
 *      not (their clips go to their coach from the workout, as before). Adding a clip, filmed or
 *      imported, needs the camera the account already has (`cameraAccessFor`). An athletic trainer
 *      reads and does not add.
 *   2. CLIPS THAT HANG OFF NO SET (`own_video_clips`). The owner says who the clip shows. A clip
 *      that shows an athlete is refused when a video of that athlete may not be kept, and follows
 *      that athlete's footage everywhere footage is removed (storage.ts).
 *   3. SEND TO ATHLETE: one act that shares a saved review in the app and emails a link that
 *      opens it for a signed-in reader. No public link is made. A minor's email goes to the
 *      parent or guardian as well (13 to 17) or only (under 13).
 *
 * A filename is not a permission (2026-10-24): every clip path that reaches a review is checked
 * against the upload ledger and against who the clip shows, in storage, not here.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Express, Request, RequestHandler, Response } from "express";
import multer from "multer";
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { requireAuth, requireRole } from "./auth";
import { sendEmail } from "./email";
import { OWN_CLIPS_DIR_NAME, buildReviewSentEmail } from "./video-review-email";
import { publicOrigin } from "./public-origin";
import { derivePrivacyTier } from "@shared/privacy-tiers";
import { clipPathOf } from "@shared/video-review";
import { storage } from "./storage";
import { UPLOADS_ROOT, deleteUploadedFile } from "./uploaded-files";
import {
  createOwnVideoClipSchema,
  skillSessionLogs,
  workoutSetEntries,
  type User,
} from "@shared/schema";

const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CREATED = 201;
const SERVER_ERROR = 500;

/** Imported clips. Its own directory: these hang off no set, and their retention is decided by
 *  who they show (see ownVideoClips). Gated in media-url-signing.ts. */
const OWN_CLIPS_DIR = path.join(UPLOADS_ROOT, "own-clips");
fs.mkdirSync(OWN_CLIPS_DIR, { recursive: true });

export type VideoHomeAccess = {
  /** May they open the page at all. */
  page: boolean;
  /** May they film or import a clip there. */
  canAdd: boolean;
  /** A coach has to say which athlete a clip shows. */
  namesAthlete: boolean;
  reason: "ok" | "coached_athlete" | "no_camera" | "athletic_trainer" | "not_for_this_role";
};

export type VideoHomeDeps = {
  cameraAllowed: (user: { id: number; email: string; role: string }) => Promise<boolean>;
  athleteHasCoach: (athleteId: number) => Promise<boolean>;
  requireDiskSpace: RequestHandler;
  videoExtensionForMimetype: (mimetype: string) => string | undefined;
  maxVideoBytes: number;
};

function currentUser(req: Request): User {
  return req.user as User;
}

export async function videoHomeAccessFor(user: User, deps: VideoHomeDeps): Promise<VideoHomeAccess> {
  if (user.role === "admin") return { page: true, canAdd: true, namesAthlete: false, reason: "ok" };
  if (user.role === "coach") {
    if (await storage.isAthleticTrainer(user.id)) {
      return { page: true, canAdd: false, namesAthlete: true, reason: "athletic_trainer" };
    }
    const camera = await deps.cameraAllowed(user);
    return { page: true, canAdd: camera, namesAthlete: true, reason: camera ? "ok" : "no_camera" };
  }
  if (user.role === "athlete") {
    if (await deps.athleteHasCoach(user.id)) {
      return { page: false, canAdd: false, namesAthlete: false, reason: "coached_athlete" };
    }
    const camera = await deps.cameraAllowed(user);
    return { page: true, canAdd: camera, namesAthlete: false, reason: camera ? "ok" : "no_camera" };
  }
  return { page: false, canAdd: false, namesAthlete: false, reason: "not_for_this_role" };
}

const CANNOT_ADD: Record<VideoHomeAccess["reason"], string> = {
  ok: "",
  coached_athlete: "Your clips go to your coach from your workout, so there is nothing to add here.",
  no_camera: "Filming and importing video is not part of this account's plan.",
  athletic_trainer: "An athletic trainer can watch reviews here and does not add clips.",
  not_for_this_role: "Video tools are not part of this account.",
};

/** Is this uploaded path already the video of a set or a drill? Such a clip belongs to that set,
 *  and filing it here too would let deleting one remove the other's file. */
async function clipIsAttachedToTraining(pathname: string): Promise<boolean> {
  const [set] = await db
    .select({ id: workoutSetEntries.id })
    .from(workoutSetEntries)
    .where(eq(workoutSetEntries.formCheckVideoUrl, pathname))
    .limit(1);
  if (set) return true;
  const [skill] = await db
    .select({ id: skillSessionLogs.id })
    .from(skillSessionLogs)
    .where(and(eq(skillSessionLogs.videoUrl, pathname)))
    .limit(1);
  return !!skill;
}

// ---------- Send to athlete ----------

export type SendRecipient = {
  who: "athlete" | "guardian";
  delivery: "emailed" | "in_app_only";
  /** Why no email went, when none did. */
  detail?: "no_email" | "not_configured" | "send_failed";
};

/**
 * Shares the review in the app (the existing share, which also notifies the athlete and closes
 * any ask) and emails the people who should read it:
 *   adult athlete        the athlete
 *   13 to 17             the athlete and every linked parent or guardian
 *   under 13             every linked parent or guardian, and not the child
 *   no birthday on file  linked guardians if there are any; otherwise the app only
 * Null when the review is not this coach's to send, or names no athlete.
 */
export async function sendReviewToAthlete(
  coachId: number,
  reviewId: number,
  origin: string,
): Promise<{ recipients: SendRecipient[]; athleteName: string } | "no_athlete" | null> {
  const review = await storage.getVideoReviewForCoach(coachId, reviewId);
  if (!review || review.authorId !== coachId) return null;
  if (review.athleteId == null || review.athleteId === coachId) return "no_athlete";
  const shared = await storage.updateVideoReview(coachId, reviewId, { shared: true });
  if (!shared) return null;

  const athlete = await storage.getUser(review.athleteId);
  if (!athlete) return null;
  const coach = await storage.getUser(coachId);
  const tier = athlete.dateOfBirth ? derivePrivacyTier(athlete.dateOfBirth) : null;
  const who = (await storage.getDocumentEmailRecipients([athlete.id])).get(athlete.id);
  const guardians = who?.guardians ?? [];

  const emailAthlete = tier === "tier3_adult_18plus" || tier === "tier2_teen_13_17";
  const emailGuardians = tier !== "tier3_adult_18plus";

  // The guardian's in-app notice: the athlete's was written by the share itself.
  const guardiansToTell = emailGuardians ? guardians : [];
  await Promise.all(
    guardiansToTell.map((g) =>
      storage.createNotification(
        g.id,
        "video_review",
        `A review of ${athlete.name}'s video`,
        review.title,
        `/guardian/video-reviews/${athlete.id}/${reviewId}`,
      ),
    ),
  );

  type Target = { who: "athlete" | "guardian"; email: string | null; name: string; link: string; about: string | null };
  const athleteTarget: Target[] = emailAthlete
    ? [{ who: "athlete", email: athlete.email ?? null, name: athlete.name, link: `${origin}/athlete/video-reviews/${reviewId}`, about: null }]
    : [];
  const guardianTargets: Target[] = guardiansToTell.map((g) => ({
    who: "guardian",
    email: g.email ?? null,
    name: g.name,
    link: `${origin}/guardian/video-reviews/${athlete.id}/${reviewId}`,
    about: athlete.name,
  }));

  const deliver = async (t: Target): Promise<SendRecipient> => {
    if (!t.email) return { who: t.who, delivery: "in_app_only", detail: "no_email" };
    const result = await sendEmail({
      to: t.email,
      subject: t.about ? `A review of ${t.about}'s video` : "Your coach reviewed your video",
      brandForUserId: athlete.id,
      html: buildReviewSentEmail({
        recipientName: t.name,
        athleteName: t.about,
        coachName: coach?.name ?? null,
        reviewTitle: review.title,
        link: t.link,
      }),
    });
    if (result.sent) return { who: t.who, delivery: "emailed" };
    return {
      who: t.who,
      delivery: "in_app_only",
      detail: result.error === "not_configured" ? "not_configured" : "send_failed",
    };
  };
  const delivered = await Promise.all([...athleteTarget, ...guardianTargets].map(deliver));
  // Nobody to write to at all (a child under 13 with no guardian linked yet): the review is
  // shared in the app and the answer says so, never a silent success.
  const nobody: SendRecipient = { who: emailAthlete ? "athlete" : "guardian", delivery: "in_app_only", detail: "no_email" };
  return { recipients: delivered.length > 0 ? delivered : [nobody], athleteName: athlete.name };
}

export function registerVideoHomeRoutes(app: Express, deps: VideoHomeDeps): void {
  const uploadOwnClip = multer({
    storage: multer.diskStorage({
      destination: OWN_CLIPS_DIR,
      filename: (_req, file, cb) => {
        cb(null, `${crypto.randomUUID()}${deps.videoExtensionForMimetype(file.mimetype) ?? ""}`);
      },
    }),
    limits: { fileSize: deps.maxVideoBytes },
    fileFilter: (_req, file, cb) => {
      if (!deps.videoExtensionForMimetype(file.mimetype)) return cb(new Error("Unsupported video format"));
      cb(null, true);
    },
  });

  app.get("/api/video-home/access", requireAuth, async (req, res) => {
    res.json(await videoHomeAccessFor(currentUser(req), deps));
  });

  // THE SAVED SKELETON FOR A CLIP, ASKED FOR BY ITS FILE PATH (2026-12-23). A review started
  // from this page has no set id to ask with. Each route is gated exactly as its by-id twin in
  // routes.ts is: the coach one by the roster read (another program's athlete, or one outside a
  // narrowed assistant's teams, is 404), the other by the caller's own id. The path is then
  // matched only against sets of THAT athlete, so a path that is another athlete's clip, an
  // imported clip, or anything else answers 404 and tells the caller nothing.
  app.get("/api/coach/roster/:athleteId/clip-frames-by-path", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const athleteId = Number(req.params.athleteId);
    const athlete = Number.isInteger(athleteId) ? await storage.getRosterAthleteForCoach(user.id, athleteId) : null;
    if (!athlete) return res.status(NOT_FOUND).json({ message: "Athlete not found" });
    const clip = clipPathOf(typeof req.query.path === "string" ? req.query.path : null);
    const frames = clip ? await storage.getSetClipFramesByPathForAthlete(athleteId, clip) : null;
    if (!frames) return res.status(NOT_FOUND).json({ message: "Clip not found" });
    res.json(frames);
  });

  app.get("/api/athlete/clip-frames-by-path", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const clip = clipPathOf(typeof req.query.path === "string" ? req.query.path : null);
    const frames = clip ? await storage.getSetClipFramesByPathForAthlete(currentUser(req).id, clip) : null;
    if (!frames) return res.status(NOT_FOUND).json({ message: "Clip not found" });
    res.json(frames);
  });

  app.get("/api/video-home/clips", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const access = await videoHomeAccessFor(user, deps);
    if (!access.page) return res.status(FORBIDDEN).json({ message: CANNOT_ADD[access.reason] });
    res.json(await storage.listOwnVideoClips(user.id));
  });

  // One route for both ways in. A file in the body is an import; a `videoUrl` is a clip the
  // recorder has just uploaded. Either way the row is written only after every check has passed,
  // and a refused import's file is removed.
  app.post(
    "/api/video-home/clips",
    requireRole(["athlete", "coach", "admin"]),
    deps.requireDiskSpace,
    (req: Request, res: Response) => {
      uploadOwnClip.single("video")(req, res, async (err: unknown) => {
        const importedUrl = req.file ? `/uploads/${OWN_CLIPS_DIR_NAME}/${req.file.filename}` : null;
        const refuse = async (status: number, message: string) => {
          if (importedUrl) await deleteUploadedFile(importedUrl).catch(() => {});
          return res.status(status).json({ message });
        };
        try {
          if (err) return refuse(BAD_REQUEST, err instanceof Error ? err.message : "Upload failed");
          const user = currentUser(req);
          const access = await videoHomeAccessFor(user, deps);
          if (!access.canAdd) return refuse(FORBIDDEN, CANNOT_ADD[access.reason]);
          const parsed = createOwnVideoClipSchema.safeParse(req.body);
          if (!parsed.success) return refuse(BAD_REQUEST, parsed.error.issues[0]?.message ?? "That clip could not be read.");

          // WHO THE CLIP SHOWS. An athlete's own clip is about themselves. A coach has to say;
          // an admin's is their own or nobody's.
          let aboutAthleteId: number | null = null;
          if (user.role === "athlete") {
            aboutAthleteId = user.id;
          } else if (access.namesAthlete) {
            const stated = parsed.data.aboutAthleteId;
            if (stated === undefined) {
              return refuse(BAD_REQUEST, "Say which athlete this clip shows, or that it shows nobody on your roster.");
            }
            if (stated !== "none") {
              const athlete = await storage.getRosterAthleteForCoach(user.id, stated);
              if (!athlete) return refuse(NOT_FOUND, "Athlete not found");
              aboutAthleteId = stated;
            }
          }
          if (aboutAthleteId != null) {
            const refusal = await storage.refusalForVideoOfAthlete(aboutAthleteId);
            if (refusal) return refuse(FORBIDDEN, refusal);
          }

          let videoUrl: string;
          let origin: "filmed" | "imported";
          if (importedUrl) {
            await storage.recordUploadedFile(importedUrl, user.id);
            videoUrl = importedUrl;
            origin = "imported";
          } else if (parsed.data.videoUrl) {
            // The recorder's own upload: it has to be THIS account's upload, and not already the
            // video of a set or a drill.
            videoUrl = await storage.assertUploadedFileOwnedBy(parsed.data.videoUrl, user.id);
            if (!videoUrl.startsWith("/uploads/form-videos/")) {
              return refuse(BAD_REQUEST, "That clip can't be added here.");
            }
            if (await clipIsAttachedToTraining(videoUrl)) {
              return refuse(BAD_REQUEST, "That clip already belongs to a set or a drill.");
            }
            if (await storage.getOwnVideoClipByUrl(videoUrl)) {
              return refuse(BAD_REQUEST, "That clip is already in your videos.");
            }
            origin = "filmed";
          } else {
            return refuse(BAD_REQUEST, "No video was sent.");
          }

          const row = await storage.createOwnVideoClip({
            ownerId: user.id,
            aboutAthleteId,
            title: parsed.data.title,
            videoUrl,
            origin,
          });
          res.status(CREATED).json(row);
        } catch (caught) {
          const status = (caught as { status?: number } | null)?.status;
          return refuse(
            typeof status === "number" ? status : SERVER_ERROR,
            caught instanceof Error && typeof status === "number" ? caught.message : "That clip could not be saved.",
          );
        }
      });
    },
  );

  app.delete("/api/video-home/clips/:id", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(BAD_REQUEST).json({ message: "That clip id isn't a number." });
    const removed = await storage.deleteOwnVideoClip(user.id, id);
    if (!removed) return res.status(NOT_FOUND).json({ message: "Clip not found" });
    res.json({ ok: true });
  });

  // SEND TO ATHLETE. Under /api/coach/ on purpose: an athletic trainer's writes there are refused
  // unless allowed by name, and sending a review is a coach's act.
  app.post("/api/coach/video-reviews/:id/send", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(BAD_REQUEST).json({ message: "That review id isn't a number." });
    // The review has to be this coach's own before anything is shared or written to anybody.
    const mine = await storage.getVideoReviewForCoach(user.id, id);
    if (!mine) return res.status(NOT_FOUND).json({ message: "Review not found" });
    const sent = await sendReviewToAthlete(user.id, id, publicOrigin(req));
    if (sent === null) return res.status(NOT_FOUND).json({ message: "Review not found" });
    if (sent === "no_athlete") {
      return res.status(BAD_REQUEST).json({ message: "This review is not about an athlete on your roster, so there is nobody to send it to." });
    }
    res.json(sent);
  });

  // DELETE A SAVED REVIEW: the person who made it, nobody else. Under /api/coach/ an athletic
  // trainer's write is refused unless allowed by name, and this one is not.
  app.delete("/api/coach/video-reviews/:id", requireRole("coach"), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(BAD_REQUEST).json({ message: "That review id isn't a number." });
    if (!(await storage.deleteVideoReviewByAuthor(user.id, id, "coach"))) return res.status(NOT_FOUND).json({ message: "Review not found" });
    res.json({ ok: true });
  });

  app.delete("/api/athlete/self-reviews/:id", requireRole(["athlete", "coach", "admin"]), async (req, res) => {
    const user = currentUser(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(BAD_REQUEST).json({ message: "That review id isn't a number." });
    if (!(await storage.deleteVideoReviewByAuthor(user.id, id, "self"))) return res.status(NOT_FOUND).json({ message: "Review not found" });
    res.json({ ok: true });
  });
}
