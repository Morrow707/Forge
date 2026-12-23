import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clipPath, reviewRequestFor, summarizeSend } from "./video-home";
import { reviewLinkTarget } from "./video-review-link";

const root = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
/** Whole-line comments only: a JSX file's strings can hold "//" and "/*". */
function stripComments(src: string): string {
  return src
    .split("\n")
    .map((line) => (/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line) ? "" : line))
    .join("\n");
}

const COACH = 7;
const ATHLETE = 21;

describe("which route saves a one-clip review", () => {
  const clip = { videoUrl: "/uploads/own-clips/a.mp4?sig=1", label: "Squat", source: "upload" as const };

  it("a coach's review of a roster athlete goes to the coach route and names the athlete", () => {
    const request = reviewRequestFor({ ...clip, athleteId: ATHLETE, viewerId: COACH, viewerIsCoach: true });
    expect(request.url).toBe("/api/coach/video-reviews");
    expect(request.variant).toBe("coach");
    expect(request.body).toMatchObject({ athleteId: ATHLETE, rightClip: null, leftClip: { source: "upload", label: "Squat" } });
  });

  it("a coach's clip that shows nobody, or shows the coach, is the coach's own review", () => {
    for (const athleteId of [null, COACH]) {
      const request = reviewRequestFor({ ...clip, athleteId, viewerId: COACH, viewerIsCoach: true });
      expect(request.url).toBe("/api/athlete/self-reviews");
      expect(request.variant).toBe("self");
      expect(request.body).not.toHaveProperty("athleteId");
    }
  });

  it("an athlete's or admin's clip is always their own review", () => {
    const request = reviewRequestFor({ ...clip, athleteId: ATHLETE, viewerId: ATHLETE, viewerIsCoach: false });
    expect(request.url).toBe("/api/athlete/self-reviews");
    expect(request.body).toMatchObject({ rightClip: null });
  });

  it("compares clip addresses without their signature", () => {
    expect(clipPath("/uploads/own-clips/a.mp4?exp=1&sig=2")).toBe("/uploads/own-clips/a.mp4");
    expect(clipPath("/uploads/own-clips/a.mp4")).toBe("/uploads/own-clips/a.mp4");
  });
});

describe("where a review link lands", () => {
  it("an athlete reads their own shared review; a guardian reads the linked child's", () => {
    expect(reviewLinkTarget("athlete", { id: "9" })).toEqual({ fetchUrl: "/api/athlete/video-reviews/9", back: "/athlete/progress" });
    expect(reviewLinkTarget("guardian", { id: "9", athleteId: "4" })).toEqual({
      fetchUrl: "/api/guardian/athletes/4/video-reviews/9",
      back: "/guardian",
    });
  });

  it("a parent signed in on a coach or athlete account still reads the child's review through the guardian route", () => {
    for (const role of ["coach", "athlete", "admin"]) {
      expect(reviewLinkTarget(role, { id: "9", athleteId: "4" }).fetchUrl).toBe("/api/guardian/athletes/4/video-reviews/9");
    }
  });

  it("every address the server writes for a review has a route", () => {
    const app = read("client/src/App.tsx");
    expect(app).toContain('<Route path="/athlete/video-reviews/:id">');
    expect(app).toContain('<Route path="/guardian/video-reviews/:athleteId/:id">');
    // The notification written when a review is shared, and both emailed links.
    expect(read("server/storage.ts")).toContain("`/athlete/video-reviews/${reviewId}`");
    const sender = read("server/video-home.ts");
    expect(sender).toContain("/athlete/video-reviews/${reviewId}");
    expect(sender).toContain("/guardian/video-reviews/${athlete.id}/${reviewId}");
  });
});

describe("what a send says back", () => {
  it("counts what was emailed, what stayed in the app, and how many were guardians", () => {
    expect(
      summarizeSend([
        { who: "athlete", delivery: "emailed" },
        { who: "guardian", delivery: "in_app_only", detail: "no_email" },
      ]),
    ).toEqual({ emailed: 1, appOnly: 1, guardians: 1 });
  });
});

describe("the Video home is wired the way its rules say", () => {
  it("is routed for the three roles that may open it, lazily", () => {
    const app = read("client/src/App.tsx");
    expect(app).toContain('const VideoHomePage = lazy(withLoadTimeout(() => import("@/pages/video-home")));');
    for (const role of ["athlete", "coach", "admin"]) {
      expect(app).toContain(`<Route path="/${role}/video">\n          <ProtectedRoute role="${role}" component={VideoHomePage} />`);
    }
  });

  it("is in the nav for a coach, an admin and a Free Agent, and held back from a coached athlete", () => {
    const shell = stripComments(read("client/src/components/app-shell.tsx"));
    for (const href of ["/coach/video", "/athlete/video", "/admin/video"]) {
      expect(shell).toContain(`{ href: "${href}", label: msg("Video")`);
    }
    // Both athlete filters that are not the Free Agent one drop it: coach status unknown, and coached.
    expect(shell.match(/item\.href !== "\/athlete\/video"/g)?.length).toBe(2);
  });

  it("asks the server who may add, and draws no add button on its own say-so", () => {
    const page = stripComments(read("client/src/pages/video-home.tsx"));
    expect(page).toContain("/access");
    expect(page).toContain("access.canAdd ?");
    expect(page).not.toContain("useCameraAccess");
    expect(page).not.toContain("useIsFreeAgent");
  });

  it("opens the recorder with uploadNow, so a clip tied to no set is uploaded at once", () => {
    const page = stripComments(read("client/src/pages/video-home.tsx"));
    const at = page.indexOf("<FormVideoRecorderDialog");
    expect(at).toBeGreaterThan(-1);
    expect(page.slice(at, page.indexOf("/>", at))).toContain("uploadNow");
  });
});

describe("a saved comparison says where each clip came from (found 2026-12-22)", () => {
  it("never types a clip's source as a literal in the save", () => {
    const src = stripComments(read("client/src/components/video-compare.tsx"));
    const start = src.indexOf("async function saveAsReview()");
    const end = src.indexOf("const res = await apiRequest(", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    expect(body).not.toContain('source: "set"');
    expect(body).toContain("source: left.source ??");
    expect(body).toContain("source: clips.right.source ??");
  });

  it("the picker tags a library clip as a reference and a listed clip with its own source", () => {
    const picker = stripComments(read("client/src/components/clip-picker.tsx"));
    expect(picker).toContain('source: "reference",');
    expect(picker).toContain("source: c.source,");
  });
});

describe("the video analysis card promises only what it does", () => {
  it("does not say Forge keeps no copy, or offer a reference clip to somebody who cannot add one", () => {
    const card = stripComments(read("client/src/components/video-workbench.tsx"));
    expect(card).not.toContain("keeps no copy");
    expect(card).not.toContain("reference clip");
    expect(card).toContain("saved reviews are kept in Forge");
  });
});
