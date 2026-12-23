import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { containedIn } from "./review-export";
import { createVideoReviewSchema } from "@shared/schema";

/**
 * THE COMPARE SCREEN AND THE SAVED-REVIEW PLAYER, 2026-11-30. Comment lines are dropped before a
 * check, because each fix's own comment quotes what it replaced.
 */
const SRC = join(__dirname, "..");
const WIDE = { width: 1920, height: 1080 };
const TALL_FRAME = { width: 720, height: 1280 };
const HALF_OPACITY_SLIDER = 50;
const PERCENT = 100;

/** A file's code with comment-only lines removed (//, block and JSX comment lines). */
function code(relative: string): string {
  return readFileSync(join(SRC, relative), "utf8")
    .split("\n")
    // A line holding only a comment.
    .filter((line) => !/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line))
    .join("\n");
}

describe("compare screen and review player, 2026-11-30", () => {
  it("the second clip keeps its own shape in an export", () => {
    const fit = containedIn(WIDE.width, WIDE.height, TALL_FRAME.width, TALL_FRAME.height);
    expect(fit.width).toBe(TALL_FRAME.width);
    expect(fit.width / fit.height).toBeCloseTo(WIDE.width / WIDE.height);
    expect(fit.y).toBeCloseTo((TALL_FRAME.height - fit.height) / 2);
    const exportSrc = code("lib/review-export.ts");
    // The stretch: the right clip drawn to the left clip's width and height.
    expect(exportSrc).not.toContain("drawImage(right, width, 0, width, height)");
  });

  it("an export ends when the clip stops moving, can run twice, and reads clips the canvas may record", () => {
    const exportSrc = code("lib/review-export.ts");
    expect(exportSrc).toContain("if (stillFor >= EXPORT_STALL_MS)");
    expect(exportSrc).toContain("return reject(new Error(");
    // One wiring per audio element, kept and reused.
    expect(exportSrc.match(/createMediaElementSource\(/g)).toHaveLength(1);
    expect(exportSrc).toContain("audioGraphs.get(audio)");
    const player = code("components/video-review-player.tsx");
    // Restated 2026-12-22 as the rule: the player's clips moved onto the shared stage
    // (review-stage.tsx), so the count of three no longer lives in one file. Every video and
    // audio tag the player or the stage draws is loaded with CORS.
    for (const file of ["components/video-review-player.tsx", "components/review-stage.tsx"]) {
      const src = code(file);
      const tags = src.match(/<(?:video|audio)\b/g) ?? [];
      expect(tags.length, file).toBeGreaterThan(0);
      expect(src.match(/crossOrigin="anonymous"/g) ?? [], file).toHaveLength(tags.length);
    }
  });

  it("Ask my coach offers set clips only, and a sent self-review is watched, not edited or exported", () => {
    expect(code("components/ask-coach-for-review.tsx")).toContain('.filter((c) => c.source === "set")');
    const list = code("components/video-review-list.tsx");
    expect(list).toContain("r.authorId != null && r.authorId === r.athleteId");
    expect(list).toContain("watchOnly(r) ? setOpenId(r.id) : setEditing(r)");
    expect(list).toContain('canExport={mode === "coach" && !reviews.some((r) => r.id === openId && fromAthlete(r))}');
  });

  it("saving a comparison of two athletes says why it cannot be saved, before any request", () => {
    const compare = code("components/video-compare.tsx");
    const save = compare.slice(compare.indexOf("async function saveAsReview"), compare.indexOf("const masterRef"));
    expect(save.indexOf("if (someoneElses) {")).toBeGreaterThan(-1);
    expect(save.indexOf("if (someoneElses) {")).toBeLessThan(save.indexOf("apiRequest("));
    expect(code("components/clip-picker.tsx")).toContain("otherAthleteId={chosen.id}");
  });

  it("a review saved in Overlay sends settings the server accepts, and replays overlaid", () => {
    const compare = code("components/video-compare.tsx");
    expect(compare).toContain("opacity: overlay.opacity / 100,");
    // The server's own rule: opacity is a share from 0 to 1.
    const base = { title: "t", leftClip: { videoUrl: "/uploads/x.mp4", source: "set", label: "l" } };
    const settings = { mirror: false, scale: 1, dx: 0, dy: 0 };
    expect(createVideoReviewSchema.safeParse({ ...base, overlaySettings: { ...settings, opacity: HALF_OPACITY_SLIDER / PERCENT } }).success).toBe(true);
    expect(createVideoReviewSchema.safeParse({ ...base, overlaySettings: { ...settings, opacity: HALF_OPACITY_SLIDER } }).success).toBe(false);
    const player = code("components/video-review-player.tsx");
    expect(player).toContain('const overlaid = review.mode === "overlay" && !!review.rightClip;');
    // Restated 2026-12-22: the second clip is now drawn inside the first clip's stage, only when
    // the review is overlaid, with the saved settings.
    expect(player).toMatch(/\{overlaid && review\.rightClip && \(\s*<div[^>]*style=\{overlayStyle\(review\.overlaySettings\)\}/);
  });

  it("switching Split and Overlay keeps each clip's place and stops through the one transport", () => {
    const compare = code("components/video-compare.tsx");
    const sw = compare.slice(compare.indexOf("function switchMode"), compare.indexOf("function videoEl"));
    expect(sw).toContain('driveSides("both", "pause");');
    expect(sw).toContain("setPlaying({ left: false, right: false });");
    expect(compare).toContain("const resumeAt = resumeAfterModeSwitch.current[side];");
    expect(compare).not.toContain('onClick={() => setMode("overlay")}');
  });

  it("the saved-review player reads the skeleton it fetched, moves the speech with a scrub, and resets at the end", () => {
    const player = code("components/video-review-player.tsx");
    // Restated 2026-12-22: the saved skeleton is read by the shared hook (use-clip-skeleton.ts),
    // under the key the route sends, and the player asks it with the clip's frames address.
    expect(code("lib/use-clip-skeleton.ts")).toContain("saved?.skeletonFrames?.length");
    // Restated 2026-12-23: the address is built by the shared helper (set id, then the clip's file).
    expect(player).toMatch(/useClipSkeleton\(\s*\{[^}]*framesUrl: savedSkeletonFor\(review\.leftClip\.setId/);
    expect(player).toContain("a.currentTime = speechAt ?? 0;");
    expect(player).toContain("onEnded={() => {");
  });

  it("the share link is a whole address with a way to withdraw it, and the editor asks before dropping marks", () => {
    const button = code("components/export-review-button.tsx");
    expect(button).toContain("new URL(resolveApiUrl(shareUrl), window.location.origin).toString()");
    expect(button).toContain("/api/coach/review-exports/${id}/revoke");
    expect(button).not.toContain("copyToClipboard(resolveApiUrl(shareUrl))");
    const editor = code("components/video-review-editor.tsx");
    expect(editor).toContain("<Dialog open={open} onOpenChange={requestClose}>");
    expect(editor).toContain("if (recording) stopRecording();");
  });

  // Restated 2026-12-23 for the Forge reference library: a coach's tab lists and adds to the
  // staff's library (which now carries the Forge clips too); anybody else comparing their own
  // lift gets the Forge library alone, read-only; a guardian gets no Reference tab.
  it("the Reference tab lists and adds to the staff's library for a coach, and offers the Forge library alone to anybody else", () => {
    const picker = code("components/clip-picker.tsx");
    expect(picker).toContain('const STAFF_REFERENCE_ROUTE = "/api/coach/reference-clips";');
    expect(picker).toContain('const FORGE_LIBRARY_ROUTE = "/api/athlete/reference-library";');
    expect(picker).toContain("const listRoute = libraryOnly ? FORGE_LIBRARY_ROUTE : STAFF_REFERENCE_ROUTE;");
    expect(picker).toContain("fetch(resolveApiUrl(STAFF_REFERENCE_ROUTE)");
    expect(picker).not.toContain("is coming; until then");
    expect(picker).toContain('...(isCoach || offersForgeLibrary ? [{ id: "reference" as const');
    expect(picker).toContain('!isCoach && subject.kind === "self" && (user?.role === "athlete" || user?.role === "admin")');
    expect(picker).toContain("libraryOnly={!isCoach}");
    // The add box is the staff's only, and nothing in the picker deletes a clip.
    expect(picker).toContain("{!libraryOnly && (");
    expect(picker).not.toContain('"DELETE"');
  });
});
