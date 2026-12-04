/* HARDY KNOWS WHERE EVERYTHING IS (2026-12-03). Scott: "hardy bring me to my nutrition", "hardy
 * what does forge have to offer", "which athlete are you talking about or, just bring me to the
 * page?" and "It should be a master on forge."
 *
 * The pages themselves are HARDY_APP_MAP (shared/hardy-app-map.ts), one entry per signed-in page,
 * written off the real page components and held to App.tsx by a test. This file is the part with
 * no AI in it: which pages a sentence means, for this person's role, and whether the sentence is
 * asking to GO somewhere. It runs for everyone who can open Hardy, on every plan, because taking
 * somebody to a page sends nothing to a model and costs nothing. */
import { HARDY_APP_MAP, ROSTER_ATHLETE_TABS, type HardyPage, type HardyRole, type RosterAthleteTab } from "./hardy-app-map";

export type HardyPageChoice = { path: string; title: string; what: string; gate: string | null };

/** Words that carry no meaning about WHICH page: "take me to my nutrition page" -> "nutrition". */
const FILLER = new Set([
  "a", "an", "the", "to", "my", "me", "i", "im", "i'm", "we", "our", "us", "you", "your", "please", "pls", "hardy",
  "take", "bring", "go", "goto", "open", "show", "get", "find", "where", "wheres", "where's", "is", "are", "can",
  "could", "would", "want", "need", "see", "look", "at", "on", "in", "of", "for", "page", "screen", "tab", "section",
  "area", "part", "app", "forge", "how", "do", "does", "what", "whats", "what's", "it", "this", "that", "there",
  "with", "and", "or", "up", "now", "let", "lets", "let's", "just", "some", "all", "any",
  // The same filler in Spanish, accents already stripped: "llevame a mi nutricion" -> "nutricion".
  "llevame", "lleva", "llevar", "ir", "ve", "vamos", "abre", "abrir", "muestrame", "mostrar", "donde", "esta", "estan",
  "mi", "mis", "el", "la", "los", "las", "un", "una", "de", "del", "al", "a", "en", "por", "favor", "pagina", "quiero",
  "ver", "que", "como", "y", "o",
]);

/** A sentence that asks to GO somewhere: "take me to", "bring me to", "open", "go to", "where is". */
const GO_PHRASES = [
  "take me", "bring me", "go to", "goto", "open ", "show me", "where is", "where's", "wheres", "where do i", "where can i", "navigate", "get me to", "jump to", "pull up",
  "llevame", "llévame", "ir a", "abre ", "abrir ", "muestrame", "muéstrame", "donde esta", "dónde está",
];

/** The pages that are a calendar. Hardy opens one of these on a date when the conversation has just
 * named one (Scott, 2026-12-04: asked for his last week's lifts, then "can you bring me to the
 * calendar?" -- the calendar should open on that week, not on today). */
export const HARDY_CALENDAR_PATHS: readonly string[] = ["/athlete/calendar", "/coach/calendar", "/coach/my", "/admin/my"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar page opened on `date` (`?date=YYYY-MM-DD`, read by CalendarView); any other page, or
 * no date, unchanged. */
export function pageOnDate(path: string, date: string | null | undefined): string {
  if (!date || !ISO_DATE.test(date) || !HARDY_CALENDAR_PATHS.includes(path)) return path;
  return `${path}?date=${date}`;
}

export function asksToGo(question: string): boolean {
  const q = ` ${question.toLowerCase().trim()} `;
  return GO_PHRASES.some((p) => q.includes(` ${p}`));
}

/** Lower case, punctuation to spaces, a trailing plural "s" dropped from every word longer than three
 * letters: "Messages!" -> "message", "bus" stays "bus". */
const SHORTEST_PLURAL = 4;
const PHRASE_WEIGHT = 2;
function words(text: string): string[] {
  // Accent marks left after splitting "é" into "e" + mark: "nutrición" loses its mark and becomes
  // "nutricion" (the mark matches); a plain "n" does not match.
  // https://regex101.com/?regex=%5Cp%7BM%7D&flags=gu&testString=nutrici%C3%B3n
  const unaccented = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  // Anything that is not a letter, digit or apostrophe splits words: "roster/teams" -> roster teams
  // (the "/" matches); "don't" stays one word (the "'" does not match).
  // https://regex101.com/?regex=%5B%5Ea-z0-9'%5D%2B&testString=roster%2Fteams%2C%20please!
  const pieces = unaccented.split(/[^a-z0-9']+/);
  return pieces
    .filter(Boolean)
    .map((w) => (w.length >= SHORTEST_PLURAL && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

const meaningful = (text: string) => words(text).filter((w) => !FILLER.has(w));

/** How strongly a sentence names a page: every word of a phrase found scores its length, so "team
 * board" beats "team". The title counts the same as the page's own words. */
function score(queryWords: string[], phrases: readonly string[]): number {
  const have = new Set(queryWords);
  return phrases.reduce((best, phrase) => {
    const pw = meaningful(phrase);
    if (pw.length === 0 || !pw.every((w) => have.has(w))) return best;
    return Math.max(best, pw.length * PHRASE_WEIGHT + (pw.length === queryWords.length ? 1 : 0));
  }, 0);
}

const MAX_PAGES = 3;

export function pagesForRole(role: HardyRole): HardyPage[] {
  return HARDY_APP_MAP.filter((p) => p.roles.includes(role));
}

export const choiceOf = (p: HardyPage): HardyPageChoice => ({ path: p.path, title: p.title, what: p.what, gate: p.gate ?? null });

/** Another language's name for a page title, so "llévame a nutrición" finds Nutrition. The server
 * passes the Spanish catalog; with none, only the English words count. */
export type TitleTranslator = (title: string) => string | undefined;
const alsoIn = (title: string, translate?: TitleTranslator) => {
  const other = translate?.(title);
  return other && other !== title ? [other] : [];
};

/** The pages a sentence names, best first, among the pages this role can open. Empty when the
 * sentence names none. */
export function hardyPagesFor(question: string, role: HardyRole, limit = MAX_PAGES, translate?: TitleTranslator): HardyPageChoice[] {
  const q = meaningful(question);
  if (q.length === 0) return [];
  const scored = pagesForRole(role)
    .map((p) => ({ p, s: score(q, [p.title, ...alsoIn(p.title, translate), ...p.words]) }))
    .filter((x) => x.s > 0)
    // On a tie, the page under this role's own address beats a page every role shares: a coach's
    // "waivers" means Athlete Documents before their own Documents checklist.
    .sort((a, b) => b.s - a.s || Number(b.p.path.startsWith(`/${role}`)) - Number(a.p.path.startsWith(`/${role}`)));
  if (scored.length === 0) return [];
  // Keep only pages as good as the best one's word count: "nutrition" should not also offer every
  // page that happens to say "food" once.
  const top = scored[0].s;
  return scored.filter((x) => x.s >= top - 1).slice(0, limit).map((x) => choiceOf(x.p));
}

/** The tab of ONE athlete's page a coach's sentence names ("Jordan's nutrition" -> Nutrition), or
 * null. */
export function rosterTabFor(question: string, translate?: TitleTranslator): RosterAthleteTab | null {
  const q = meaningful(question);
  const scored = ROSTER_ATHLETE_TABS.map((t) => ({ t, s: score(q, [t.title, ...alsoIn(t.title, translate), ...t.words]) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  return scored[0]?.t ?? null;
}

export function rosterAthleteHref(athleteId: number, tab: RosterAthleteTab | null): string {
  return tab?.query ? `/coach/roster/${athleteId}?tab=${tab.query}` : `/coach/roster/${athleteId}`;
}

/** The map as plain lines for the model: only the pages this person can open, each with what it is
 * and who it is for, so an answer about Forge names real pages and nothing invented. */
export function appMapForPrompt(role: HardyRole): string {
  const lines = pagesForRole(role).map((p) => `${p.path} | ${p.title} | ${p.what}${p.gate ? ` | Who/plan: ${p.gate}` : ""}`);
  const tabs = role === "coach" ? [`ONE ATHLETE'S PAGE (/coach/roster/<athlete>) has these tabs: ${ROSTER_ATHLETE_TABS.map((t) => `${t.title} (${t.what})`).join("; ")}`] : [];
  return [...lines, ...tabs].join("\n");
}

/** The pages this role can open, by path, so a path the model names can be checked before it
 * becomes a button. */
export function pageByPath(role: HardyRole, path: string): HardyPage | undefined {
  return pagesForRole(role).find((p) => p.path === path);
}
