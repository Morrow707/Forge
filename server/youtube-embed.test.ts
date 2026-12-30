import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { YOUTUBE_VIDEO_ID, youTubeEmbedPage, youTubePlayerUrl } from "./youtube-embed";

/** THE PAGE A YOUTUBE DEMO PLAYS IN (2026-12-30). YouTube refuses a player whose request names no
 *  referring website (error 153); the website sent no-referrer and the iPhone app's page cannot
 *  name one, so every demo answered "This video can't play in Forge." */
describe("the page a YouTube demo plays in", () => {
  it("builds the nocookie player's address from the settings it knows and nothing else", () => {
    const url = youTubePlayerUrl("PQfV-j_jbDw", {
      autoplay: "1",
      controls: "0",
      start: "15",
      end: "9x",
      list: "PL123",
      origin: "https://elsewhere.example",
      mute: ["1", "0"],
    });
    expect(url).toBe("https://www.youtube-nocookie.com/embed/PQfV-j_jbDw?autoplay=1&controls=0&start=15");
  });

  it("takes a video id and never anything else in its place", () => {
    expect(YOUTUBE_VIDEO_ID.test("PQfV-j_jbDw")).toBe(true);
    expect(YOUTUBE_VIDEO_ID.test('PQfV-j_jbDw"><script>')).toBe(false);
    expect(YOUTUBE_VIDEO_ID.test("short")).toBe(false);
  });

  it("names Forge to YouTube as the referring site, and passes messages both ways", () => {
    const page = youTubeEmbedPage("https://www.youtube-nocookie.com/embed/PQfV-j_jbDw?autoplay=1", "n0nce");
    expect(page).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(page).toContain("encodeURIComponent(location.origin)");
    expect(page).toContain("window.parent.postMessage(e.data");
    expect(page).toContain("player.contentWindow.postMessage(e.data");
    expect(page).toContain('nonce="n0nce"');
  });

  it("is mounted before the routes, may be framed by the app, and the site stops sending no-referrer", () => {
    const index = readFileSync("server/index.ts", "utf8");
    expect(index.indexOf("registerYouTubeEmbedRoute(app);")).toBeGreaterThan(0);
    expect(index.indexOf("registerYouTubeEmbedRoute(app);")).toBeLessThan(index.indexOf("await registerRoutes(app)"));
    expect(index).toContain('referrerPolicy: { policy: "strict-origin-when-cross-origin" }');
    const route = readFileSync("server/youtube-embed.ts", "utf8");
    expect(route).toContain('res.removeHeader("X-Frame-Options")');
    expect(route).toContain("capacitor://localhost");
    expect(route).toContain('res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin")');
  });
});
