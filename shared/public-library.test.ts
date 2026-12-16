import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildPublicLibrary } from "../scripts/public-library-data";
import exercisesData from "./public-library/exercises.json";
import sportsJson from "./public-library/sports.json";
import { HIDDEN_EXERCISE_NAMES } from "./library-review-2026-11-22";
import { HOME_FAQ, homeFaqJsonLd } from "./home-faq";
import { ORG_PER_ATHLETE_CENTS, formatCents } from "./billing-tiers";
import { FREE_AGENT_TIERS, FREE_AGENT_TIER_ORDER } from "./free-agent-tiers";
import { LIBRARY_ROUTES, isLibraryPath } from "./public-library-routes";
import { exerciseMeta, TITLE_PAGE_PART_MAX } from "./public-library-meta";
import { SITE_PROOF } from "./site-proof";
import type { PublicExercise } from "./public-library";
import { MARKETING_IMAGES } from "./marketing-images";

/** THE PUBLIC EXERCISE, SPORT AND FAQ PAGES SAY ONLY WHAT THE APP ALREADY KNOWS (2026-12-16).
 *
 * Scott's brief for the SEO pass: "Do not invent facts, numbers, testimonials or features." These
 * cases hold the generated pages to that: the data is a fresh build of the library and the season
 * programs, every cue is text the seed already carries, and the FAQ's prices are the charged ones. */

const exercisesJson = exercisesData as PublicExercise[];
const ROOT = join(__dirname, "..");
const SEED = readFileSync(join(ROOT, "server", "seed.ts"), "utf8");
/** The seed with the one punctuation change the generator makes, so a cue can be found in it. */
const SEED_TIDY = SEED.replaceAll(" -- ", ", ").replaceAll("--", ", ");
/** Scott's floor for the exercise pages ("toward the 150+ in the library"). */
const MIN_EXERCISE_PAGES = 150;
/** Google's snippet length, the same limit shared/seo-head.test.ts holds every description to. */
const SNIPPET_MAX = 160;
/** Where a PNG's width and height sit in its IHDR chunk. */
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;

describe("the generated library data", () => {
  it("is exactly what a fresh build of the library and the season programs produces", () => {
    const fresh = buildPublicLibrary();
    expect(exercisesJson).toEqual(fresh.exercises);
    expect(sportsJson).toEqual(fresh.sports);
  });

  it("holds only visible library exercises, each cue a sentence the seed already says", () => {
    const hidden = new Set<string>(HIDDEN_EXERCISE_NAMES);
    expect(exercisesJson.length).toBeGreaterThanOrEqual(MIN_EXERCISE_PAGES);
    exercisesJson.forEach((e) => {
      expect(SEED, e.name).toContain(`name: "${e.name}"`);
      expect(hidden.has(e.name), `${e.name} is hidden`).toBe(false);
      e.cues.forEach((cue) => expect(SEED_TIDY, `${e.name}: "${cue}"`).toContain(cue));
    });
  });

  it("films exactly the lifts the seed marks filmable", () => {
    const at = SEED.indexOf("const CANONICAL_VIDEO_ELIGIBLE_NAMES = new Set([");
    const list = SEED.slice(at, SEED.indexOf("]);", at));
    exercisesJson.forEach((e) => expect(e.camera !== "none", e.name).toBe(list.includes(`"${e.name}"`)));
  });

  it("gives every sport page Forge's own season programs and nothing else", () => {
    const seasonNames = new Set(
      ["group-a", "group-b", "group-c", "group-d"].flatMap((g) =>
        JSON.parse(readFileSync(join(ROOT, "server", "seed-data", "season-programs", `${g}.json`), "utf8")).programs.map(
          (p: { name: string }) => p.name,
        ),
      ),
    );
    sportsJson.forEach((s) => {
      expect(s.programs.length, s.name).toBeGreaterThan(0);
      s.programs.forEach((p) => expect(seasonNames.has(p.name), p.name).toBe(true));
    });
  });
});

describe("the generated routes", () => {
  it("keeps every title inside the snippet and every description unique and whole", () => {
    const descriptions = LIBRARY_ROUTES.map((r) => r.description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    LIBRARY_ROUTES.forEach((r) => {
      expect(r.title.length, r.path).toBeLessThanOrEqual(TITLE_PAGE_PART_MAX);
      expect(r.description.length, r.path).toBeLessThanOrEqual(SNIPPET_MAX);
      expect(r.description.endsWith("."), r.path).toBe(true);
    });
    expect(exerciseMeta(exercisesJson[0]).description).toContain(exercisesJson[0].name);
  });

  it("knows a real slug from a typo", () => {
    expect(isLibraryPath("/exercises/back-squat")).toBe(true);
    expect(isLibraryPath("/exercises/back-squatt")).toBe(false);
    expect(isLibraryPath("/sports/baseball-strength-and-conditioning")).toBe(true);
  });
});

describe("the home page FAQ", () => {
  it("quotes the prices that are charged, read from the constants", () => {
    const answer = HOME_FAQ[0].answer;
    expect(answer).toContain(formatCents(ORG_PER_ATHLETE_CENTS));
    FREE_AGENT_TIER_ORDER.forEach((id) => expect(answer).toContain(formatCents(FREE_AGENT_TIERS[id].monthlyPriceCents)));
  });

  it("marks up exactly the questions the page shows, in the same words", () => {
    const ld = homeFaqJsonLd();
    expect(ld.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(HOME_FAQ.map((f) => [f.question, f.answer]));
  });

  it("makes no accuracy, compliance or certification claim", () => {
    const text = HOME_FAQ.map((f) => `${f.question} ${f.answer}`).join(" ").toLowerCase();
    // Any form of "accurate", "compliant" or "certified": matches "accuracy", "compliance",
    // "certification"; does not match "account" or "certain".
    // https://regex101.com/?regex=accura%7Ccomplian%7Ccertif&testString=accuracy%20account
    expect(text).not.toMatch(/accura|complian|certif/);
  });
});

describe("proof Forge does not have yet", () => {
  it("starts empty: no testimonial, result or credential is written for Scott", () => {
    expect(SITE_PROOF.testimonials).toEqual([]);
    expect(SITE_PROOF.result).toBeNull();
    expect(SITE_PROOF.founderCredentials).toBeNull();
  });
});

describe("the marketing screenshot sizes", () => {
  it("are the PNGs' own, so the reserved box is the right shape", () => {
    Object.entries(MARKETING_IMAGES).forEach(([path, size]) => {
      const png = readFileSync(join(ROOT, "client", "public", path));
      expect({ width: png.readUInt32BE(PNG_WIDTH_OFFSET), height: png.readUInt32BE(PNG_HEIGHT_OFFSET) }, path).toEqual(size);
    });
  });
});
