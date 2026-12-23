// The email "Send to athlete" writes. It tells a reader that a coach reviewed one clip; it names
// no plan feature, so the feature-claim scan in welcome-email-promises-only-what-you-have.test.ts
// reads it like every other builder.
// The email "Send to athlete" writes (server/video-home.ts), kept in a file with no database
// import so its words can be tested by themselves.
import { escapeHtml } from "./email";
import { emailShell } from "./email-shell";

/** The directory name imported Video home clips are stored under. Gated in media-url-signing.ts. */
export const OWN_CLIPS_DIR_NAME = "own-clips";

export function buildReviewSentEmail(input: {
  recipientName: string;
  /** Set when the reader is a parent or guardian: the athlete the review is about. */
  athleteName: string | null;
  coachName: string | null;
  reviewTitle: string;
  link: string;
}): string {
  const coach = input.coachName ? escapeHtml(input.coachName) : "Your coach";
  const about = input.athleteName
    ? `${coach} reviewed a video of ${escapeHtml(input.athleteName)} and shared it with you.`
    : `${coach} reviewed one of your videos and shared it with you.`;
  const body = `
    <p style="font-size:15px;line-height:1.5;margin:0 0 12px;">Hi ${escapeHtml(input.recipientName)},</p>
    <p style="font-size:15px;line-height:1.5;margin:0 0 12px;">${about}</p>
    <p style="font-size:15px;line-height:1.5;margin:0 0 16px;"><strong>${escapeHtml(input.reviewTitle)}</strong></p>
    <p style="margin:0 0 16px;">
      <a href="${input.link}" style="display:inline-block;background:#f97316;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold;">Watch the review</a>
    </p>
    <p style="font-size:13px;line-height:1.5;color:#555;margin:0;">You will be asked to sign in. The video and the coach's notes open in Forge and are not attached to this email.</p>
  `;
  return emailShell("Your coach reviewed a video", body);
}
