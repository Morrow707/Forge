import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The AI coach belongs to the coach and to the Free Agent. An athlete on
// somebody's roster does not get it: their coach is the coach, and the org
// pays a flat per-athlete rate that was never modeled against inference.
//
// This is a source-level test on purpose. The thing that goes wrong here is
// a new athlete route landing without the gate -- exactly what had happened
// to five of them -- and that is a fact about how the routes are declared,
// not about what any one handler returns.
const routes = readFileSync(join(__dirname, "routes.ts"), "utf8");

/** The route declaration plus enough of what follows to cover its
 * middleware chain and, for the two that answer with null instead of a
 * 403, the guard at the top of the handler. */
function declaration(path: string): string {
  const at = routes.indexOf(`"${path}"`);
  expect(at, `route ${path} not found`).toBeGreaterThan(-1);
  return routes.slice(at, at + 900);
}

describe("athlete AI is Free Agent only", () => {
  // Refuse outright: the athlete asked for this, so an error is an answer.
  const refuses = [
    "/api/athlete/chat",
    "/api/athlete/nutrition/ask",
    "/api/athlete/goals/suggest",
    "/api/athlete/programs/ai-draft",
    "/api/athlete/programs/:id/chat",
    "/api/athlete/programs/:id/form-check",
    "/api/athlete/programs/:id/swap-exercise",
    "/api/athlete/skill-programs/ai-draft",
    "/api/athlete/skill-programs/:id/chat",
    "/api/athlete/skill-programs/:id/form-check",
    "/api/athlete/assignments/:assignmentId/days/:programDayId/modified-workout",
    "/api/athlete/regress-exercise",
  ];
  for (const path of refuses) {
    it(`${path} is behind requireFreeAgent`, () => {
      expect(declaration(path)).toContain("requireFreeAgent");
    });
  }

  // The meal photo is the one exception (Scott, 2026-12-04): a coached athlete reads a plate on
  // their coach's live plan. It is gated by plan, never open.
  it("/api/athlete/food/analyze-photo is gated by the coach's plan or an AI plan", () => {
    const d = declaration("/api/athlete/food/analyze-photo");
    expect(d).toContain("requireMealPhotoAccess");
    expect(d).not.toContain("requireFreeAgent");
  });

  // Answer empty: the client fires these on its own, so a 403 would render
  // as an error the athlete never asked for.
  const answersEmpty = ["/api/athlete/readiness", "/api/athlete/digest"];
  for (const path of answersEmpty) {
    it(`${path} returns nothing to a coached athlete`, () => {
      const d = declaration(path);
      expect(d).toContain("athleteHasCoach(user.id)");
      expect(d).toContain("res.json(null)");
    });
  }

  it("leaves the coach's own AI alone", () => {
    // The same goal suggestion, asked for by the coach about their athlete,
    // is exactly who the feature is for -- gating it would be the bug.
    expect(declaration("/api/coach/roster/:athleteId/goals")).not.toContain("requireFreeAgent");
  });

  it("gates camera-tracking video uploads behind requireVideoTrackingAccess", () => {
    // The real cost driver -- recording/saving a clip -- not just the AI
    // critique of it. A coached athlete still passes (bounded by their
    // team's video-retention cap instead), but an unpaywalled Free Agent
    // could otherwise upload unlimited video regardless of AI tier.
    for (const path of ["/api/athlete/form-video", "/api/athlete/skill-video"]) {
      expect(declaration(path)).toContain("requireVideoTrackingAccess");
    }
  });

  it("requires the video (Pro) entitlement specifically for AI form-check, not just any paid tier", () => {
    // strengthAi is granted on Base too -- form-check needs Pro, same as
    // the raw video upload above, or a Base Free Agent could still get the
    // AI critique without ever paying for video.
    for (const path of ["/api/athlete/programs/:id/form-check", "/api/athlete/skill-programs/:id/form-check"]) {
      const d = declaration(path);
      expect(d).not.toContain('requirePaidAiAccess("strengthAi")');
    }
    expect(declaration("/api/athlete/programs/:id/form-check")).toContain('requirePaidAiAccess("video")');
  });

  it("leaves the non-AI half of food logging open to every athlete", () => {
    // Only reading the plate is gated. Barcode scan, database search and
    // manual entry are not AI and a coached athlete still logs every meal.
    for (const path of [
      "/api/athlete/food-log",
      "/api/athlete/food/lookup-barcode",
      "/api/athlete/food/search",
    ]) {
      expect(declaration(path)).not.toContain("requireFreeAgent");
    }
  });
});
