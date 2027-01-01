/**
 * THE PAGE A YOUTUBE DEMO PLAYS IN (2026-12-30).
 *
 * Scott's phone: the demo's picture shows, play is pressed, and the frame says "This video can't
 * play in Forge." The video allows embedding. YouTube's player refuses to play when the request
 * for it names no referring page (its error 153), and neither side of Forge named one: the
 * website sent `Referrer-Policy: no-referrer` on every page, and the iPhone app's page is
 * capacitor://localhost, which is not a web address a referrer can carry.
 *
 * So the player is loaded through this page, served from Forge's own https host. YouTube sees
 * Forge as the referring page on the website and in the app alike. The page holds one frame, the
 * youtube-nocookie player, and passes messages both ways, so the layer over the frame
 * (exercise-video-player.tsx) still plays, pauses and replays it and still hears its state.
 *
 * Only a video id and a fixed list of player settings are read from the address; nothing else
 * reaches the page. It may be framed by Forge's own pages and the app, and nobody else.
 */
import type { Express, Request, Response } from "express";
import { randomBytes } from "crypto";

/** A YouTube video id: 11 letters, digits, "-" or "_". Matches "PQfV-j_jbDw", not "abc" and not
 *  "PQfV-j_jbDw<script>". https://regex101.com/?regex=%5E%5BA-Za-z0-9_-%5D%7B11%7D%24&testString=PQfV-j_jbDw */
export const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** Whole seconds, at most five digits. Matches "15" and "0", not "1.5" and not "15s".
 *  https://regex101.com/?regex=%5E%5Cd%7B1%2C5%7D%24&testString=15 */
const SECONDS = /^\d{1,5}$/;
const ON_OFF = /^[01]$/;
/** The player settings a caller may pass, each with the values it may hold. */
const ALLOWED_SETTINGS: Readonly<Record<string, RegExp>> = {
  autoplay: ON_OFF,
  playsinline: ON_OFF,
  rel: ON_OFF,
  controls: ON_OFF,
  disablekb: ON_OFF,
  fs: ON_OFF,
  modestbranding: ON_OFF,
  enablejsapi: ON_OFF,
  mute: ON_OFF,
  iv_load_policy: /^[13]$/,
  start: SECONDS,
  end: SECONDS,
};
const NONCE_BYTES = 16;
/** How often, and how many times, the page tells the player that somebody is listening. */
const LISTEN_EVERY_MS = 250;
const LISTEN_TRIES = 240;
const NOT_FOUND = 404;
/** Who may put this page in a frame: Forge's own pages, the iPhone app and the Android app. */
const FRAME_ANCESTORS = "'self' capacitor: capacitor://localhost http://localhost http://localhost:* https://localhost";

/** The player's address for one video, from the settings on the list above and nothing else. */
export function youTubePlayerUrl(videoId: string, query: Record<string, unknown>): string {
  const settings = Object.entries(ALLOWED_SETTINGS)
    .map(([name, allowed]) => [name, query[name]] as const)
    .filter((pair): pair is readonly [string, string] => typeof pair[1] === "string" && ALLOWED_SETTINGS[pair[0]].test(pair[1]))
    .map(([name, value]) => `${name}=${value}`);
  return `https://www.youtube-nocookie.com/embed/${videoId}?${settings.join("&")}`;
}

export function youTubeEmbedPage(playerUrl: string, nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demo video</title>
<style nonce="${nonce}">html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style>
</head>
<body>
<iframe id="player" data-player="${playerUrl}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
<script nonce="${nonce}">
(function () {
  var player = document.getElementById("player");
  // The player answers to the page it is told it sits on; the page's own address is read here,
  // in the browser, because behind a proxy the server cannot be sure of it.
  player.src = player.getAttribute("data-player") + "&origin=" + encodeURIComponent(location.origin);
  // The player reports what it is doing only after it has been told somebody is listening, and
  // a message sent before its own script is ready is lost. So it is told again until it answers
  // (a slow phone never heard the one message and the Play button stayed over a playing video).
  var heard = false;
  var tries = 0;
  var asking = setInterval(function () {
    tries += 1;
    if (heard || tries > ${LISTEN_TRIES}) return clearInterval(asking);
    if (player.contentWindow) {
      player.contentWindow.postMessage('{"event":"listening","id":"forge","channel":"widget"}', "https://www.youtube-nocookie.com");
    }
  }, ${LISTEN_EVERY_MS});
  window.addEventListener("message", function (e) {
    if (e.source === player.contentWindow) {
      heard = true;
      if (window.parent !== window) window.parent.postMessage(e.data, "*");
    } else if (e.source === window.parent && player.contentWindow) {
      player.contentWindow.postMessage(e.data, "https://www.youtube-nocookie.com");
    }
  });
})();
</script>
</body>
</html>`;
}

export function registerYouTubeEmbedRoute(app: Express): void {
  app.get("/embed/youtube/:videoId", (req: Request, res: Response) => {
    const videoId = String(req.params.videoId);
    if (!YOUTUBE_VIDEO_ID.test(videoId)) return res.status(NOT_FOUND).type("text/plain").send("Not found");
    const nonce = randomBytes(NONCE_BYTES).toString("base64");
    // This page is made to be framed by the app, whose origin is not this host.
    res.removeHeader("X-Frame-Options");
    res.removeHeader("Content-Security-Policy-Report-Only");
    res.removeHeader("Cross-Origin-Opener-Policy");
    res.removeHeader("Cross-Origin-Resource-Policy");
    res.setHeader(
      "Content-Security-Policy",
      `default-src 'none'; frame-src https://www.youtube-nocookie.com; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors ${FRAME_ANCESTORS}; base-uri 'none'; form-action 'none'`,
    );
    // The whole point: YouTube is told which site its player sits on, and nothing more than the site.
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Robots-Tag", "noindex");
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(youTubeEmbedPage(youTubePlayerUrl(videoId, req.query as Record<string, unknown>), nonce));
  });
}
