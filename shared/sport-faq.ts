/** THE QUESTIONS ON A SPORT PAGE, ANSWERED FROM THAT SPORT'S OWN SEASON PROGRAMS (2026-12-16).
 *
 * The questions are the ones coaches ask a search engine about a sport's strength program ("how
 * many days a week in the off-season", "should athletes lift in season", "what after the season").
 * Every ANSWER is built from the program data alone: its length, its days a week, its own note,
 * its position versions and its girls'-team drills. Nothing here is written for the web, so an
 * answer can never say something the program does not.
 *
 * scripts/public-library-data.ts calls it once per sport and writes the result into the sport's
 * file AND into shared/public-library/sport-faqs.json, which the FAQPage markup reads
 * (shared/structured-data.ts). The page renders the first; the markup is the second; the test
 * holds them equal, because a FAQPage that says something the page does not is the markup Google
 * penalises.
 */
import type { PublicFaqItem, PublicSportDef, PublicSportProgram } from "./public-library";

/** How many position swaps an answer names before it stops listing. */
const SWAPS_IN_ANSWER = 2;

const byPhase = (programs: PublicSportProgram[], phase: string | null) => programs.find((p) => p.seasonPhase === phase);

function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const lengthLine = (p: PublicSportProgram) =>
  `${p.weeks} weeks at ${p.daysPerWeek} ${p.daysPerWeek === 1 ? "day" : "days"} a week`;

/** The game-day warm-up's note opens with the words "Game day." as a heading; the answer is about
 * game day already. */
const GAME_DAY_HEADING = "Game day. ";

export function sportFaq(def: PublicSportDef, programs: PublicSportProgram[]): PublicFaqItem[] {
  const sport = def.name.toLowerCase();
  const athletes = def.athletes;
  const faq: PublicFaqItem[] = [];

  const off = byPhase(programs, "off_season");
  if (off?.daysPerWeek) {
    faq.push({
      question: `How many days a week should ${athletes} lift in the off-season?`,
      answer: `Forge's ${off.name} program runs ${lengthLine(off)}. ${off.note}`,
    });
  }
  const pre = byPhase(programs, "pre_season");
  if (pre?.daysPerWeek) {
    faq.push({
      question: `What does ${sport} pre-season strength training look like?`,
      answer: `Forge's ${pre.name} program runs ${lengthLine(pre)}. ${pre.note}`,
    });
  }
  const during = byPhase(programs, "in_season");
  if (during?.daysPerWeek) {
    faq.push({
      question: `Should ${athletes} lift during the season?`,
      answer: `Yes. Forge's ${during.name} program keeps ${during.daysPerWeek} ${during.daysPerWeek === 1 ? "session" : "sessions"} a week. ${during.note}`,
    });
  }
  const post = byPhase(programs, "post_season");
  if (post) {
    const first = post.postSeason?.guidance[0];
    faq.push({
      question: `What should ${athletes} do after the season?`,
      answer: first ? `${post.note} ${first}` : post.note,
    });
  }

  const layered = programs.find((p) => p.positionLayers.length > 0);
  if (layered) {
    const swaps = layered.positionLayers.flatMap((l) => l.swaps.map((s) => ({ ...s, position: l.position })));
    const examples = swaps
      .slice(0, SWAPS_IN_ANSWER)
      .map((s) => `In the ${s.position} version, ${s.with} replaces ${s.replace}. ${s.reason}`);
    const careOnly = layered.positionLayers.filter((l) => l.swaps.length === 0 && l.addCare.length > 0);
    const careLines = examples.length > 0
      ? []
      : careOnly.slice(0, SWAPS_IN_ANSWER).map((l) => `The ${l.position} version adds ${listWords(l.addCare.map((c) => c.name))} after the main work.`);
    faq.push({
      question: `Does the ${sport} program change by ${def.versionsBy}?`,
      answer: [
        `Yes. The program has a version for each ${def.versionsBy}: ${listWords(layered.positionLayers.map((l) => l.position))}. Forge gives each athlete their own version.`,
        ...examples,
        ...careLines,
      ].join(" "),
    });
  }

  const girls = programs.find((p) => p.girlsTeam)?.girlsTeam;
  if (girls) {
    faq.push({
      question: `Is a girls' ${sport} program different?`,
      answer: `It adds ${listWords(girls.addWarmup.map((w) => w.name))} to every warm-up. ${girls.note}`,
    });
  }

  const gameDay = byPhase(programs, null);
  if (gameDay) {
    const note = gameDay.note.startsWith(GAME_DAY_HEADING) ? gameDay.note.slice(GAME_DAY_HEADING.length) : gameDay.note;
    faq.push({ question: `How should ${athletes} warm up before a ${def.competition}?`, answer: note });
  }
  return faq;
}
