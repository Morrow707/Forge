import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FORGE_EMAIL_HEADER } from "./email-branding";
import { isGatedUploadPath } from "./media-url-signing";
import { OWN_CLIPS_DIR_NAME, buildReviewSentEmail } from "./video-review-email";

const read = (file: string) => readFileSync(join(__dirname, file), "utf8");
function stripComments(src: string): string {
  return src
    .split("\n")
    .map((line) => (/^\s*(\/\/|\/\*|\*)/.test(line) ? "" : line))
    .join("\n");
}

describe("the email a sent review writes", () => {
  const html = buildReviewSentEmail({
    recipientName: "Pat <b>Parent</b>",
    athleteName: "Sam Athlete",
    coachName: "Coach Rivera",
    reviewTitle: "Squat & pull",
    link: "https://example.test/guardian/video-reviews/4/9",
  });

  it("wears the shared band, so a program's branding reaches it", () => {
    expect(html).toContain(FORGE_EMAIL_HEADER);
  });

  it("names the athlete to a guardian, escapes what people typed, and links to the sign-in page for the review", () => {
    expect(html).toContain("reviewed a video of Sam Athlete");
    expect(html).toContain("Pat &lt;b&gt;Parent&lt;/b&gt;");
    expect(html).toContain("Squat &amp; pull");
    expect(html).toContain('href="https://example.test/guardian/video-reviews/4/9"');
    expect(html).toContain("You will be asked to sign in");
  });

  it("carries no video file, no public link and no claim about the camera's numbers", () => {
    expect(html).not.toContain("/uploads/");
    expect(html).not.toContain("/api/review-exports/");
    const words = html.toLowerCase();
    for (const claim of ["accurate", "accuracy", "velocity", "m/s", "precise"]) expect(words).not.toContain(claim);
  });

  it("speaks to the athlete directly when there is no guardian in the sentence", () => {
    const own = buildReviewSentEmail({ recipientName: "Sam", athleteName: null, coachName: null, reviewTitle: "t", link: "https://x.test/a" });
    expect(own).toContain("Your coach reviewed one of your videos");
  });
});

describe("where the Video home keeps and guards its clips", () => {
  it("imports go to a gated directory", () => {
    expect(isGatedUploadPath(`/uploads/${OWN_CLIPS_DIR_NAME}/x.mp4`)).toBe(true);
  });

  it("sending is a coach route, so an athletic trainer's write is refused unless allowed by name", () => {
    const src = stripComments(read("video-home.ts"));
    expect(src).toContain('app.post("/api/coach/video-reviews/:id/send", requireRole("coach")');
    expect(stripComments(read("athletic-trainer-policy.ts"))).not.toContain("/video-reviews/:id/send");
  });

  it("no public share link is made by a send", () => {
    const src = stripComments(read("video-home.ts"));
    expect(src).not.toContain("createVideoReviewExport");
    expect(src).not.toContain("review-exports");
  });

  it("every way footage is removed reaches these clips", () => {
    const storage = stripComments(read("storage.ts"));
    // Withdrawal and deletion of the athlete shown, deletion of the owner, and the nightly window.
    expect(storage).toContain("purged += await this.removeOwnVideoClipsWhere(eq(ownVideoClips.aboutAthleteId, athleteId));");
    expect(storage).toContain("await this.removeOwnVideoClipsWhere(eq(ownVideoClips.ownerId, userId));");
    expect(stripComments(read("data-retention-job.ts"))).toContain("storage.purgeOwnVideoClipsPastMinorRetention()");
  });
});
