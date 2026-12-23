// The Video home's small rules, kept apart from the page so they can be tested without rendering
// it (client/src/pages/video-home.tsx, server/video-home.ts).

/** A clip the caller filmed or imported from the Video home (own_video_clips). */
export type HomeClip = {
  id: number;
  title: string;
  videoUrl: string;
  origin: "filmed" | "imported";
  aboutAthleteId: number | null;
  aboutAthleteName: string | null;
  createdAt: string;
};

export type ReviewClipSource = "set" | "skill" | "reference" | "upload";

/** A stored clip address can carry a signature after "?"; two addresses are the same clip when
 *  the part before it matches. */
export function clipPath(url: string): string {
  return url.split("?")[0];
}

/**
 * WHICH ROUTE SAVES A ONE-CLIP REVIEW, AND WHAT IT IS SENT.
 *
 * A coach's review of a roster athlete goes to the coach route and names the athlete. Everything
 * else is the viewer's own review: an athlete's or admin's own clip, and a coach's clip that
 * shows nobody on the roster (athleteId null) or shows the coach themselves.
 */
export function reviewRequestFor(input: {
  videoUrl: string;
  label: string;
  source: ReviewClipSource;
  athleteId: number | null;
  viewerId: number;
  viewerIsCoach: boolean;
  repBreakdown?: { repNumber: number; startT: number; endT: number }[] | null;
}): { url: string; variant: "coach" | "self"; body: Record<string, unknown> } {
  const leftClip = {
    videoUrl: input.videoUrl,
    source: input.source,
    label: input.label,
    repBreakdown: input.repBreakdown ?? null,
  };
  const aboutSomeoneElse = input.athleteId != null && input.athleteId !== input.viewerId;
  if (input.viewerIsCoach && aboutSomeoneElse) {
    return {
      url: "/api/coach/video-reviews",
      variant: "coach",
      body: { title: input.label, leftClip, rightClip: null, athleteId: input.athleteId },
    };
  }
  return { url: "/api/athlete/self-reviews", variant: "self", body: { title: input.label, leftClip, rightClip: null } };
}

/** What a "send to athlete" answer says to the coach, in one sentence per kind of outcome. */
export type SendRecipient = {
  who: "athlete" | "guardian";
  delivery: "emailed" | "in_app_only";
  detail?: "no_email" | "not_configured" | "send_failed";
};

export function summarizeSend(recipients: SendRecipient[]): { emailed: number; appOnly: number; guardians: number } {
  return {
    emailed: recipients.filter((r) => r.delivery === "emailed").length,
    appOnly: recipients.filter((r) => r.delivery === "in_app_only").length,
    guardians: recipients.filter((r) => r.who === "guardian").length,
  };
}
