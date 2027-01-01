import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { buildPublicLibrary } from "../scripts/public-library-data";
import exercisesData from "./public-library/exercises.json";
import sportsJson from "./public-library/sports.json";
import sportFaqsJson from "./public-library/sport-faqs.json";
import { LIBRARY_REVIEW_EXERCISES, RETURN_TO_TRAINING_CAUTION } from "../server/seed-data/library-review-2026-11-22";
import { EXLIB_EXERCISES, EXLIB_VIDEOS_FOR_EXISTING } from "../server/seed-data/exlib-2026-11-23";
import { HIDDEN_EXERCISE_NAMES } from "./library-review-2026-11-22";
import { HOME_FAQ, homeFaqJsonLd } from "./home-faq";
import { ORG_PER_ATHLETE_CENTS, formatCents } from "./billing-tiers";
import { FREE_AGENT_TIERS, FREE_AGENT_TIER_ORDER } from "./free-agent-tiers";
import { LIBRARY_ROUTES, isLibraryPath } from "./public-library-routes";
import { exerciseMeta, SHORT_BRAND, SHORT_BRAND_TITLE_MAX, TITLE_PAGE_PART_MAX } from "./public-library-meta";
import { SITE_PROOF } from "./site-proof";
import { PUBLIC_SPORTS, SPORT_INDEX_PATH, sportPath, sportPositionPath, type PublicExercise, type PublicExerciseDetail, type PublicSport, type PublicSportSummary } from "./public-library";
import { PUBLIC_SPORT_DEFS, SEASON_SPORTS_WITHOUT_A_PAGE } from "./public-sport-defs";
import { jsonLdForRoute } from "./structured-data";
import { MARKETING_IMAGES } from "./marketing-images";

/** THE PUBLIC EXERCISE, SPORT AND FAQ PAGES SAY ONLY WHAT THE APP ALREADY KNOWS (2026-12-16).
 *
 * Scott's brief for the SEO pass: "Do not invent facts, numbers, testimonials or features." These
 * cases hold the generated pages to that: the data is a fresh build of the library and the season
 * programs, every cue is text the seed already carries, and the FAQ's prices are the charged ones. */

const exercisesJson = exercisesData as PublicExercise[];
const ROOT = join(__dirname, "..");
/** The library's two sources: the seed's arrays and the 2026-11-22 review's additions and tags. */
const SEED = [
  readFileSync(join(ROOT, "server", "seed.ts"), "utf8"),
  readFileSync(join(ROOT, "server", "seed-data", "library-review-2026-11-22.ts"), "utf8"),
].join("\n");
/** The seed with the one punctuation change the generator makes, so a cue can be found in it. */
const SEED_TIDY = SEED.replaceAll(" -- ", ", ").replaceAll("--", ", ");
/** Scott's floor for the exercise pages ("toward the 150+ in the library"). */
const MIN_EXERCISE_PAGES = 150;
/** Google's snippet length, the same limit shared/seo-head.test.ts holds every description to. */
const SNIPPET_MAX = 160;
/** Where a PNG's width and height sit in its IHDR chunk. */
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const SPORT_DIR = join(ROOT, "shared", "public-library", "sports");
/** Every sport page's file, as committed. */
const SPORT_FILES: PublicSport[] = readdirSync(SPORT_DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(join(SPORT_DIR, f), "utf8")));
const DETAIL_DIR = join(ROOT, "shared", "public-library", "exercises");
/** Every exercise page's detail file, as committed. */
const DETAIL_FILES: PublicExerciseDetail[] = readdirSync(DETAIL_DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(join(DETAIL_DIR, f), "utf8")));
const SEASON_PROGRAMS: { name: string; sport: string | null; blocks: { days: unknown[] }[] }[] = readdirSync(
  join(ROOT, "server", "seed-data", "season-programs"),
)
  .filter((f) => f.endsWith(".json"))
  .flatMap((f) => JSON.parse(readFileSync(join(ROOT, "server", "seed-data", "season-programs", f), "utf8")).programs);

const WIDER_SHEET = new Set(EXLIB_EXERCISES.map((e) => e.name));

describe("the generated library data", () => {
  it("is exactly what a fresh build of the library and the season programs produces", () => {
    const fresh = buildPublicLibrary();
    expect(exercisesJson).toEqual(fresh.exercises);
    expect(sportsJson).toEqual(fresh.sportSummaries);
    expect(sportFaqsJson).toEqual(fresh.faqs);
    // One file per sport with a page, and none left behind for a sport taken off the list.
    expect(SPORT_FILES.map((f) => f.slug).sort()).toEqual(fresh.sports.map((f) => f.slug).sort());
    fresh.sports.forEach((f) => expect(SPORT_FILES.find((c) => c.slug === f.slug), f.slug).toEqual(f));
    // One detail file per exercise page, and none left behind for an exercise taken off the list.
    expect(DETAIL_FILES.map((f) => f.slug).sort()).toEqual(fresh.exerciseDetails.map((d) => d.slug).sort());
    fresh.exerciseDetails.forEach((d) => expect(DETAIL_FILES.find((c) => c.slug === d.slug), d.slug).toEqual(d));
  });

  it("gives a position version a page only when it changes the program, and lists it in the sitemap", () => {
    const paths = new Set(LIBRARY_ROUTES.map((r) => r.path));
    (sportsJson as PublicSportSummary[]).forEach((summary) => {
      const file = SPORT_FILES.find((f) => f.slug === summary.slug);
      const layers = file?.programs.flatMap((p) => p.positionLayers) ?? [];
      const changing = new Set(layers.filter((l) => l.swaps.length > 0 || l.addCare.length > 0).map((l) => l.position));
      expect(summary.positions.map((p) => p.name).sort(), summary.slug).toEqual([...changing].sort());
      summary.positions.forEach((p) => expect(paths.has(sportPositionPath(summary.slug, p.slug)), p.name).toBe(true));
    });
    // A version that changes nothing (field hockey's field players) would repeat the sport page.
    const fieldHockey = (sportsJson as PublicSportSummary[]).find((x) => x.slug === "field-hockey");
    expect(fieldHockey?.positions.map((p) => p.name)).toEqual(["goalkeeper"]);
  });

  it("shows on an exercise page only how the programs really use it, and the library's own video", () => {
    const videos = new Map(EXLIB_VIDEOS_FOR_EXISTING.filter((v) => v.kind === "exercise").map((v) => [v.name, v.url]));
    const byName = new Map(exercisesJson.map((e) => [e.slug, e.name]));
    DETAIL_FILES.forEach((d) => {
      const name = byName.get(d.slug) ?? "";
      if (d.videoId) expect(videos.get(name), d.slug).toContain(d.videoId);
      else expect(videos.has(name), d.slug).toBe(false);
      d.uses.forEach((u) => {
        const sport = SPORT_FILES.find((f) => f.slug === u.sportSlug);
        const program = sport?.programs.find((p) => p.name === u.program);
        const items = (program ? [...program.blocks.flatMap((b) => b.days), ...(program.postSeason?.optionalSessions ?? [])] : [])
          .flatMap((day) => [...day.warmup, ...day.exercises, ...day.care]);
        const match = items.find((x) => x.slug === d.slug && x.sets === u.sets && x.reps === u.reps && x.load === u.load && x.rest === u.rest);
        expect(match, `${d.slug} in ${u.program}`).toBeDefined();
      });
    });
  });

  it("holds only visible library exercises, each cue a sentence the seed already says", () => {
    const hidden = new Set<string>(HIDDEN_EXERCISE_NAMES);
    expect(exercisesJson.length).toBeGreaterThanOrEqual(MIN_EXERCISE_PAGES);
    exercisesJson.forEach((e) => {
      expect(SEED, e.name).toContain(`name: "${e.name}"`);
      expect(hidden.has(e.name), `${e.name} is hidden`).toBe(false);
      e.cues.forEach((cue) => expect(SEED_TIDY, `${e.name}: "${cue}"`).toContain(cue));
      if (e.caution) expect(SEED, `${e.name}: caution`).toContain(`cautionNote: "${e.caution}"`);
    });
  });

  it("links every drill a sport page names to its own exercise page where it has one, with the app's caution where it has one", () => {
    const slugs = new Set(exercisesJson.map((e) => e.slug));
    SPORT_FILES.forEach((f) => {
      const items = f.programs.flatMap((p) => [...p.blocks.flatMap((b) => b.days), ...(p.postSeason?.optionalSessions ?? [])])
        .flatMap((d) => [...d.warmup, ...d.exercises, ...d.care]);
      // A drill links to its own exercise page, or it is from the wider exercise sheet (2026-11-23),
      // whose exercises have no written instructions and so no page: those are named without a link.
      items.forEach((x) => expect(x.slug !== null || WIDER_SHEET.has(x.name), `${f.slug}: ${x.name}`).toBe(true));
      items.filter((x) => x.slug !== null).forEach((x) => expect(slugs.has(x.slug ?? ""), `${f.slug}: ${x.name}`).toBe(true));
    });
    // Every return-to-training addition carries the clinician sentence on its page.
    const caution = new Map(exercisesJson.map((e) => [e.name, e.caution]));
    LIBRARY_REVIEW_EXERCISES.filter((e) => "cautionNote" in e).forEach((e) =>
      expect(caution.get(e.name), e.name).toBe(RETURN_TO_TRAINING_CAUTION),
    );
  });

  it("films exactly the lifts the seed marks filmable", () => {
    const at = SEED.indexOf("const CANONICAL_VIDEO_ELIGIBLE_NAMES = new Set([");
    const list = SEED.slice(at, SEED.indexOf("]);", at));
    exercisesJson.forEach((e) => expect(e.camera !== "none", e.name).toBe(list.includes(`"${e.name}"`)));
  });

  it("gives every sport page Forge's own season programs, every day of them, and nothing else", () => {
    const byName = new Map(SEASON_PROGRAMS.map((p) => [p.name, p]));
    // Every sport Forge has season programs for has a page (2026-12-16: all twenty).
    // The generator's list is the linked list, sport for sport, in the same order.
    expect(PUBLIC_SPORT_DEFS.map((s) => [s.slug, s.name])).toEqual(PUBLIC_SPORTS.map((s) => [s.slug, s.name]));
    const covered = new Set(PUBLIC_SPORT_DEFS.flatMap((s) => s.seasonProgramSports));
    // A sport with season programs has a page, or is named as not having one yet; never both.
    const noPageYet = new Set(SEASON_SPORTS_WITHOUT_A_PAGE);
    SEASON_PROGRAMS.filter((p) => p.sport != null).forEach((p) =>
      expect(covered.has(p.sport as string) !== noPageYet.has(p.sport as string), p.sport as string).toBe(true),
    );
    const sportsWithPrograms = new Set(SEASON_PROGRAMS.map((p) => p.sport));
    SEASON_SPORTS_WITHOUT_A_PAGE.forEach((sport) => expect(sportsWithPrograms.has(sport), sport).toBe(true));
    SPORT_FILES.forEach((s) => {
      expect(s.programs.length, s.name).toBeGreaterThan(0);
      s.programs.forEach((p) => {
        const source = byName.get(p.name);
        expect(source, p.name).toBeDefined();
        expect(p.blocks.map((b) => b.days.length), p.name).toEqual(source?.blocks.map((b) => b.days.length));
      });
    });
  });

  it("answers each sport's questions from that sport's own programs, in the words the markup uses", () => {
    SPORT_FILES.forEach((s) => {
      expect(s.faq, s.slug).toEqual((sportFaqsJson as Record<string, unknown>)[s.slug]);
      // Every answer carries text the programs themselves hold: a note, a guidance line or a reason.
      const own = s.programs.flatMap((p) => [
        p.note,
        // The game-day answer drops the note's "Game day." heading (shared/sport-faq.ts).
        p.note.startsWith("Game day. ") ? p.note.slice("Game day. ".length) : p.note,
        ...(p.postSeason?.guidance ?? []),
        ...(p.girlsTeam ? [p.girlsTeam.note] : []),
        ...p.positionLayers.flatMap((l) => l.swaps.map((w) => w.reason)),
        ...p.positionLayers.map((l) => l.position),
      ]);
      s.faq.forEach((f) => {
        expect(own.some((text) => f.answer.includes(text)), `${s.slug}: ${f.question}`).toBe(true);
        expect(f.answer, f.question).not.toMatch(/accura|certif|complian|guarantee/i);
      });
      // A question names the sport's athletes, never "track throws athletes".
      expect(s.faq.some((f) => f.question.includes(s.athletes)), s.slug).toBe(true);
    });
  });

  it("puts each sport's questions in that page's FAQPage markup and nowhere else", () => {
    const underSports = LIBRARY_ROUTES.filter((r) => r.path.startsWith(`${SPORT_INDEX_PATH}/`));
    const graphOf = (r: (typeof LIBRARY_ROUTES)[number]) =>
      jsonLdForRoute("https://example.com", r, "https://example.com/i.png")["@graph"] as { "@type": string; mainEntity?: { name: string }[] }[];
    const sportRoutes = underSports.filter((r) => SPORT_FILES.some((s) => r.path === sportPath(s.slug)));
    expect(sportRoutes).toHaveLength(SPORT_FILES.length);
    sportRoutes.forEach((r) => {
      const sport = SPORT_FILES.find((s) => r.path === sportPath(s.slug));
      const faq = graphOf(r).find((n) => n["@type"] === "FAQPage");
      expect(faq?.mainEntity?.map((q) => q.name), r.path).toEqual(sport?.faq.map((q) => q.question));
    });
    // A position page shows no questions, so its markup carries none.
    underSports
      .filter((r) => !sportRoutes.includes(r))
      .forEach((r) => expect(graphOf(r).some((n) => n["@type"] === "FAQPage"), r.path).toBe(false));
  });

  it("cites only papers the research review fetched, each linked to its PubMed page", () => {
    const reviewed = new Set(
      readdirSync(join(ROOT, "server", "seed-data", "research-review"))
        .filter((f) => f.endsWith(".json"))
        .flatMap((f) => JSON.parse(readFileSync(join(ROOT, "server", "seed-data", "research-review", f), "utf8")).sources ?? [])
        .map((x: { id: string }) => x.id),
    );
    SPORT_FILES.forEach((s) =>
      s.research.forEach((r) => {
        expect(reviewed.has(r.id), r.id).toBe(true);
        expect(r.url).toBe(`https://pubmed.ncbi.nlm.nih.gov/${r.id.replace("PMID:", "")}/`);
      }),
    );
  });

  it("links each exercise page to the sport programs that use it, and only those", () => {
    exercisesJson.forEach((e) =>
      e.inSportPrograms.forEach((slug) => {
        const sport = SPORT_FILES.find((s) => s.slug === slug);
        const names = (sport?.programs ?? []).flatMap((p) =>
          [...p.blocks.flatMap((b) => b.days), ...(p.postSeason?.optionalSessions ?? [])].flatMap((d) =>
            [...d.warmup, ...d.exercises, ...d.care].map((x) => x.name),
          ),
        );
        expect(names, `${e.name} in ${slug}`).toContain(e.name);
      }),
    );
  });
});

describe("the generated routes", () => {
  it("keeps every title inside the snippet and every description unique and whole", () => {
    const descriptions = LIBRARY_ROUTES.map((r) => r.description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    LIBRARY_ROUTES.forEach((r) => {
      // A sport page's title is the search phrase plus the short brand (shared/public-library-meta.ts).
      if (r.title.endsWith(SHORT_BRAND)) expect(r.title.length, r.path).toBeLessThanOrEqual(SHORT_BRAND_TITLE_MAX);
      else expect(r.title.length, r.path).toBeLessThanOrEqual(TITLE_PAGE_PART_MAX);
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
