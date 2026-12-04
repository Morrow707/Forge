import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { HARDY_APP_MAP, HARDY_PAGES_LEFT_OFF, ROSTER_ATHLETE_TABS, type HardyRole } from "./hardy-app-map";

/* HARDY'S MAP IS HELD TO THE APP (2026-12-03). Hardy tells people what a page does and takes them
 * there, so a page App.tsx routes that is missing here is a page Hardy cannot find, and a page here
 * that App.tsx does not route is a button to nowhere. The pages are read from App.tsx, never a list. */

const root = path.resolve(__dirname, "..");
const app = readFileSync(path.join(root, "client/src/App.tsx"), "utf8");
const ROLES: readonly HardyRole[] = ["athlete", "coach", "admin"];
/** Fewer than this means the route scan broke, not that the app shrank. */
const AT_LEAST_PAGES = 60;
const MIN_WORDS = 3;
const MIN_SENTENCE = 30;
const MIN_REASON = 40;

/** Every signed-in page App.tsx routes with no parameter in its address, with the role it is for. */
function routedPages(): { path: string; role: HardyRole | "any" }[] {
  // `<Route path="/coach/roster">` then, before its `</Route>`, `<ProtectedRoute role="coach"` or
  // `<AuthedRoute`: "/coach/roster" + "coach" matches; a Route whose body is a <Redirect> does not.
  // https://regex101.com/?regex=%3CRoute%5Cs%2Bpath%3D%22(%5B%5E%22%5D%2B)%22%3E&testString=%3CRoute%20path%3D%22%2Fcoach%2Froster%22%3E
  const opens = Array.from(app.matchAll(/<Route\s+path="([^"]+)">/g));
  return opens.flatMap((m): { path: string; role: HardyRole | "any" }[] => {
    const at = m.index ?? 0;
    const body = app.slice(at, app.indexOf("</Route>", at));
    if (m[1].includes(":") || body.includes("<Redirect")) return [];
    // The role a ProtectedRoute names: `role="coach"` gives "coach"; `role={x}` does not match.
    // https://regex101.com/?regex=ProtectedRoute%5Cs%2Brole%3D%22(%5Cw%2B)%22&testString=%3CProtectedRoute%20role%3D%22coach%22
    const role = body.match(/ProtectedRoute\s+role="(\w+)"/)?.[1];
    if (role && (ROLES as readonly string[]).includes(role)) return [{ path: m[1], role: role as HardyRole }];
    if (body.includes("AuthedRoute")) return [{ path: m[1], role: "any" as const }];
    return [];
  });
}

const inMap = (p: string, role: HardyRole) => HARDY_APP_MAP.some((e) => e.path === p && e.roles.includes(role));

describe("Hardy's map of Forge", () => {
  it("finds the signed-in pages (the discovery itself works)", () => {
    expect(routedPages().length).toBeGreaterThanOrEqual(AT_LEAST_PAGES);
  });

  it("knows every signed-in page App.tsx routes, for the role it is routed to", () => {
    const missing = routedPages().flatMap(({ path: p, role }) => {
      if (p in HARDY_PAGES_LEFT_OFF) return [];
      const roles = role === "any" ? ROLES : [role];
      return roles.filter((r) => !inMap(p, r)).map((r) => `${r} ${p}`);
    });
    expect(missing, "add these to HARDY_APP_MAP, or to HARDY_PAGES_LEFT_OFF with a reason").toEqual([]);
  });

  it("names no page App.tsx does not route for that role", () => {
    const routed = routedPages();
    const ghosts = HARDY_APP_MAP.flatMap((e) =>
      e.roles.filter((r) => !routed.some((x) => x.path === e.path && (x.role === r || x.role === "any")) && e.path !== "/legal").map((r) => `${r} ${e.path}`),
    );
    expect(ghosts).toEqual([]);
    expect(app, "/legal is a public route every role reaches").toContain('<Route path="/legal"');
  });

  it("lists each page once and gives every page words and a sentence", () => {
    expect(new Set(HARDY_APP_MAP.map((e) => e.path)).size).toBe(HARDY_APP_MAP.length);
    HARDY_APP_MAP.forEach((e) => {
      expect(e.words.length, e.path).toBeGreaterThanOrEqual(MIN_WORDS);
      expect(e.what.length, e.path).toBeGreaterThan(MIN_SENTENCE);
    });
  });

  it("gives every page left off a reason", () => {
    Object.entries(HARDY_PAGES_LEFT_OFF).forEach(([p, why]) => expect(why.length, p).toBeGreaterThan(MIN_REASON));
  });

  it("names no price and never points at a website (Hardy is drawn inside the iPhone app)", () => {
    const text = HARDY_APP_MAP.map((e) => `${e.title} ${e.what} ${e.gate ?? ""}`).join("\n").toLowerCase();
    // A price: "$4.99" or "$19" matches; "4.99" alone does not.
    // https://regex101.com/?regex=%5C%24%5Cs*%5Cd&testString=%244.99
    expect(text).not.toMatch(/\$\s*\d/);
    // The words that send somebody off the app: "website", "browser", "web checkout" match;
    // "web" alone does not.
    // https://regex101.com/?regex=%5Cbwebsite%5Cb%7C%5Cbbrowser%5Cb%7C%5Cbweb%20checkout%5Cb&testString=open%20the%20website
    expect(text).not.toMatch(/\bwebsite\b|\bbrowser\b|\bweb checkout\b/);
  });

  it("opens only tabs the athlete page really reads from its address", () => {
    const detail = readFileSync(path.join(root, "client/src/pages/coach/athlete-detail.tsx"), "utf8");
    ROSTER_ATHLETE_TABS.forEach((t) => {
      if (t.query) expect(detail, t.query).toContain(`"${t.query}"`);
    });
    expect(detail).toContain('get("tab")');
  });
});
