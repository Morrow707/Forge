import { resolveApiUrl } from "@/lib/queryClient";

/**
 * The address a YouTube video is framed at: Forge's own player page (server/youtube-embed.ts),
 * never YouTube directly. YouTube refuses a player whose request names no referring website
 * (error 153), and the iPhone app's page (capacitor://localhost) cannot name one, so every demo
 * in the app answered "This video can't play in Forge." Forge's page is on Forge's https host on
 * the website and in the app, so YouTube is told the same site in both. The video still plays in
 * the youtube-nocookie.com/embed/ player, inside that page.
 *
 * `settings` is a query string of YouTube player settings with no leading "?", for example
 * "autoplay=1&start=15". The page keeps only the settings it knows.
 */
export function youTubeEmbedSrc(videoId: string, settings = ""): string {
  return resolveApiUrl(`/embed/youtube/${encodeURIComponent(videoId)}${settings ? `?${settings}` : ""}`);
}
