import { createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import type { Express, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { storage } from "./storage";
import { UPLOADS_ROOT } from "./uploaded-files";

/**
 * THE OWN-CLIP READER: ONE ACCOUNT'S OWN SET VIDEOS, READ BY A KEY, FOR CAMERA CALIBRATION.
 *
 * Scott, 2026-12-18, after a pose-model test could not reach his real takes: "can you build that
 * in that just my one admin video storage you can see?" The camera work needs the raw clips of
 * the calibration account's own lifts (to run a pose model on them), and nothing a session can
 * reach serves a video: the export carries numbers, the detector-training page needs research
 * consent and an admin session.
 *
 * What it can see, and nothing else:
 * - ONE account, named by OWN_CLIP_READER_USER_ID on the server, and only while that account is
 *   an admin (the calibration account). Nobody else's video is reachable through it, whatever
 *   id or path is asked for.
 * - That account's OWN logged sets that carry a video, listed by date, exercise and set.
 * - Read only. It changes nothing and lists no other person.
 *
 * It is OFF unless both OWN_CLIP_READER_KEY (at least MIN_KEY_LENGTH characters) and the user id
 * are set on the server: off answers 404, as if the route were not there. The key is compared in
 * constant time and travels in the x-clip-reader-key header, which the session's network proxy
 * adds, so the key is never in this repository, a log or a chat. Every read is written to the
 * record-access log. Unset either variable and redeploy to turn it off.
 */
export const OWN_CLIP_READER_HEADER = "x-clip-reader-key";
const MIN_KEY_LENGTH = 12;
const READS_PER_MINUTE = 30;
const MINUTE_MS = 60_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UPLOADS_PREFIX = "/uploads/";
const NOT_FOUND = 404;
const UNAUTHORIZED = 401;
const BAD_REQUEST = 400;

type ReaderConfig = { key: string; userId: number };

export function ownClipReaderConfig(env: NodeJS.ProcessEnv = process.env): ReaderConfig | null {
  const key = env.OWN_CLIP_READER_KEY ?? "";
  const userId = Number(env.OWN_CLIP_READER_USER_ID);
  if (key.length < MIN_KEY_LENGTH || !Number.isInteger(userId) || userId <= 0) return null;
  return { key, userId };
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Constant-time comparison of what was sent with the configured key. */
export function keyMatches(given: unknown, key: string): boolean {
  if (typeof given !== "string" || given.length === 0) return false;
  return timingSafeEqual(digest(given), digest(key));
}

/** The file on disk for a stored /uploads/ URL, or null when it would leave the uploads folder. */
export function diskPathForUpload(url: string): string | null {
  const bare = url.split("?")[0];
  if (!bare.startsWith(UPLOADS_PREFIX)) return null;
  const root = path.resolve(UPLOADS_ROOT);
  const full = path.resolve(root, decodeURIComponent(bare.slice(UPLOADS_PREFIX.length)));
  return full.startsWith(root + path.sep) ? full : null;
}

type ClipRow = {
  entry_id: number;
  date: string;
  exercise_name: string | null;
  set_number: number;
  side: string | null;
  video_url: string;
};

/** The configured account's own sets that carry a video, newest day first. */
export async function listOwnClips(userId: number, from: string, to: string): Promise<ClipRow[]> {
  const result = await db.execute(sql`
    SELECT wse.id AS entry_id, wl.date::text AS date, e.name AS exercise_name, wse.set_number,
           wse.side::text AS side, wse.form_check_video_url AS video_url
    FROM workout_set_entries wse
    JOIN workout_log_entries wle ON wle.id = wse.log_entry_id
    JOIN workout_logs wl ON wl.id = wle.workout_log_id
    LEFT JOIN program_exercises pe ON pe.id = wle.program_exercise_id
    LEFT JOIN exercises e ON e.id = COALESCE(wle.exercise_id, pe.exercise_id)
    WHERE wl.athlete_id = ${userId}
      AND wse.form_check_video_url IS NOT NULL
      AND wl.date BETWEEN ${from} AND ${to}
    ORDER BY wl.date DESC, wle.id, wse.set_number, wse.id`);
  return result.rows as ClipRow[];
}

/** One of the configured account's own set videos, by set id; null when it is anybody else's. */
async function ownClipUrl(userId: number, entryId: number): Promise<string | null> {
  const result = await db.execute(sql`
    SELECT wse.form_check_video_url AS video_url
    FROM workout_set_entries wse
    JOIN workout_log_entries wle ON wle.id = wse.log_entry_id
    JOIN workout_logs wl ON wl.id = wle.workout_log_id
    WHERE wse.id = ${entryId} AND wl.athlete_id = ${userId} AND wse.form_check_video_url IS NOT NULL`);
  const row = result.rows[0] as { video_url?: string } | undefined;
  return row?.video_url ?? null;
}

/** The key, the configuration and the account all check out, or the request has been answered. */
async function admit(req: Request, res: Response): Promise<ReaderConfig | null> {
  const config = ownClipReaderConfig();
  if (!config) {
    res.status(NOT_FOUND).end();
    return null;
  }
  if (!keyMatches(req.get(OWN_CLIP_READER_HEADER), config.key)) {
    res.status(UNAUTHORIZED).end();
    return null;
  }
  const user = await storage.getUser(config.userId);
  if (!user || user.role !== "admin") {
    res.status(NOT_FOUND).end();
    return null;
  }
  return config;
}

export function registerOwnClipReaderRoutes(app: Express): void {
  const limiter = rateLimit({ windowMs: MINUTE_MS, limit: READS_PER_MINUTE, standardHeaders: true, legacyHeaders: false });

  app.get("/api/own-clip-reader/clips", limiter, async (req, res) => {
    const config = await admit(req, res);
    if (!config) return;
    const from = String(req.query.from ?? "");
    const to = String(req.query.to ?? "");
    if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return res.status(BAD_REQUEST).json({ message: "from and to are YYYY-MM-DD" });
    const rows = await listOwnClips(config.userId, from, to);
    await storage.logRecordAccess({
      userId: config.userId,
      targetAthleteId: config.userId,
      actionType: "viewed",
      resourceType: "own_clip_reader_list",
      detail: `${rows.length} clip(s) ${from}..${to}`,
      ipAddress: req.ip,
    });
    res.json({
      clips: rows.map((r) => ({
        entryId: r.entry_id,
        date: r.date,
        exerciseName: r.exercise_name ?? "(exercise no longer resolves)",
        setNumber: r.set_number,
        side: r.side,
      })),
    });
  });

  app.get("/api/own-clip-reader/clips/:entryId/video", limiter, async (req, res) => {
    const config = await admit(req, res);
    if (!config) return;
    const entryId = Number(req.params.entryId);
    if (!Number.isInteger(entryId) || entryId <= 0) return res.status(BAD_REQUEST).end();
    const url = await ownClipUrl(config.userId, entryId);
    const file = url ? diskPathForUpload(url) : null;
    if (!file || !fs.existsSync(file)) return res.status(NOT_FOUND).end();
    await storage.logRecordAccess({
      userId: config.userId,
      targetAthleteId: config.userId,
      actionType: "downloaded",
      resourceType: "own_clip_reader_video",
      resourceId: String(entryId),
      ipAddress: req.ip,
    });
    res.sendFile(file);
  });
}
