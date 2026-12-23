import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { savedSkeletonUrl } from "./use-clip-skeleton";

// 2026-12-23: a coach opening a review of a roster athlete's set asked the ATHLETE route for the
// saved skeleton, was answered 404 (seen in a browser: "/api/athlete/clips/1/frames 404"), and
// the clip was read again from scratch. The route is chosen by who is reading.
describe("the saved skeleton is asked of the route the reader may use", () => {
  it("sends a coach to the coach route for a roster athlete's set", () => {
    expect(savedSkeletonUrl({ setId: 7, athleteId: 2, viewerId: 1, viewerIsCoach: true })).toBe("/api/coach/roster/2/clips/7/frames");
  });
  it("keeps the reader's own set on their own route, coach or athlete", () => {
    expect(savedSkeletonUrl({ setId: 7, athleteId: 1, viewerId: 1, viewerIsCoach: true })).toBe("/api/athlete/clips/7/frames");
    expect(savedSkeletonUrl({ setId: 7, athleteId: 2, viewerId: 2, viewerIsCoach: false })).toBe("/api/athlete/clips/7/frames");
    expect(savedSkeletonUrl({ setId: 7, athleteId: null, viewerId: 2, viewerIsCoach: false })).toBe("/api/athlete/clips/7/frames");
  });
  it("asks nothing when there is no set, or the set is someone else's and the reader is no coach", () => {
    expect(savedSkeletonUrl({ setId: null, athleteId: 2, viewerId: 1, viewerIsCoach: true })).toBeNull();
    expect(savedSkeletonUrl({ setId: 7, athleteId: 2, viewerId: 3, viewerIsCoach: false })).toBeNull();
  });
  it("the editor builds the address with the helper and never types the athlete route itself", () => {
    const src = fs.readFileSync(path.join(__dirname, "../components/video-review-editor.tsx"), "utf8")
      .split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    expect(src).toContain("savedSkeletonUrls({");
    expect(src).not.toContain("/api/athlete/clips/");
  });
});
