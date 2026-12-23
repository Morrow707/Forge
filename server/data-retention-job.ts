import { storage } from "./storage";
import { scheduleDailyJob } from "./job-lock";
import { reportJobFailure } from "./job-errors";

// Daily sweep that purges raw video for Tier 1/2 minor athletes once it's
// past that tier's configured retention window (shared/privacy-tiers.ts) --
// see that file's own comment for why those windows are placeholders
// pending legal review, not settled law. Deletes only the video file and
// nulls the URL column via the exact same deleteAdminVideo path the admin
// video-management page already uses; every numeric metric derived from
// that video (velocity, ROM, form faults, etc.) is a separate column and is
// never touched here.
export async function runDataRetentionJob(): Promise<Record<string, number>> {
  try {
    const eligible = await storage.getVideosEligibleForRetentionPurge();
    // Logged even at zero -- this job deletes minor athletes' video data on
    // a compliance-driven schedule, so a run that silently no-ops looks
    // identical to one that never started (a crashed boot, a bad deploy)
    // without some periodic evidence it actually executed.
    if (eligible.length === 0) {
      console.log("Data retention job: no eligible videos.");
      return { eligible: 0, purged: 0 };
    }
    let purged = 0;
    for (const row of eligible) {
      // Each row is independent -- one failed delete (a bad file path, a
      // transient DB error) shouldn't abort the rest of this run and leave
      // every other eligible minor's video unpurged until tomorrow. Same
      // per-item isolation as the video-cap and reflection jobs' notify loops.
      try {
        // deleteAdminVideo always resolves to a (truthy) object, never
        // rejects on its own -- checking the object itself instead of its
        // .deleted field meant this counted every eligible row as purged
        // regardless of whether the delete actually found and removed
        // anything.
        const result = await storage.deleteAdminVideo(row.source, row.id);
        if (result.deleted) purged += 1;
      } catch (err) {
        // Reported individually, not just counted: this is the job that
        // carries a retention commitment, so a video that keeps failing to
        // purge needs to reach somebody rather than only lowering a number
        // in a log line nobody reads.
        reportJobFailure("data-retention", err, { source: row.source, videoId: row.id });
      }
    }
    // Copies made FROM a minor's clips -- a coach's reference clip, a burned-in review export --
    // age on the same clock as the clip they came from, and until 2026-10-24 nothing purged them.
    let derivedPurged = 0;
    try {
      derivedPurged = await storage.purgeDerivedFootagePastRetention();
    } catch (err) {
      reportJobFailure("data-retention", err, { stage: "derived-footage" });
    }
    // A clip from the Video home that shows a minor is the same footage by another door.
    try {
      derivedPurged += await storage.purgeOwnVideoClipsPastMinorRetention();
    } catch (err) {
      reportJobFailure("data-retention", err, { stage: "own-video-clips" });
    }
    // A review of a purged clip keeps its notes and is marked, so no screen offers a dead video.
    await storage.stampReviewsWhoseClipIsGone().catch((err) =>
      reportJobFailure("data-retention", err, { stage: "stamp-purged-reviews" }),
    );
    console.log(
      `Data retention job: purged ${purged}/${eligible.length} eligible video(s), ${derivedPurged} derived cop${derivedPurged === 1 ? "y" : "ies"}.`,
    );
    return { eligible: eligible.length, purged, derivedPurged };
  } catch (err) {
    reportJobFailure("data-retention", err);
    return { eligible: 0, purged: 0 };
  }
}

// Scheduled on a fixed wall-clock hour under an advisory lock (see
// job-lock.ts). This job permanently deletes minor athletes' raw video, so
// it must not run once per deploy (which the old boot-delay timer made it
// do) and must not run on two instances at once.
export function startDataRetentionJob() {
  scheduleDailyJob("data-retention", 8, runDataRetentionJob);
}
