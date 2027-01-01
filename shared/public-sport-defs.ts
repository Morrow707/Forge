/** WHAT THE GENERATOR KNOWS ABOUT EACH SPORT WITH A PAGE (2026-12-16).
 *
 * Which season programs belong to the page, and the plain words its questions use (what the
 * athletes are called, what the program's versions are by, what a competition is called), so a
 * question reads "Should throwers lift during the season?" and not "track throws athletes".
 * Read by scripts/public-library-data.ts alone and written into the generated JSON, so none of it
 * is on the home page's first paint; the order and the names are shared/public-library.ts's
 * PUBLIC_SPORTS, which public-library.test.ts holds this list to.
 */
import type { PublicSportDef } from "./public-library";

export const PUBLIC_SPORT_DEFS: PublicSportDef[] = [
  { slug: "baseball", name: "Baseball", seasonProgramSports: ["Baseball"], athletes: "baseball players", versionsBy: "position", competition: "game" },
  { slug: "softball", name: "Softball", seasonProgramSports: ["Softball"], athletes: "softball players", versionsBy: "position", competition: "game" },
  { slug: "football", name: "Football", seasonProgramSports: ["American Football", "Football"], athletes: "football players", versionsBy: "position", competition: "game" },
  { slug: "basketball", name: "Basketball", seasonProgramSports: ["Basketball"], athletes: "basketball players", versionsBy: "position", competition: "game" },
  { slug: "volleyball", name: "Volleyball", seasonProgramSports: ["Volleyball"], athletes: "volleyball players", versionsBy: "position", competition: "match" },
  { slug: "wrestling", name: "Wrestling", seasonProgramSports: ["Wrestling"], athletes: "wrestlers", versionsBy: "weight class", competition: "match" },
  { slug: "soccer", name: "Soccer", seasonProgramSports: ["Soccer"], athletes: "soccer players", versionsBy: "position", competition: "game" },
  { slug: "ice-hockey", name: "Ice Hockey", seasonProgramSports: ["Ice Hockey"], athletes: "hockey players", versionsBy: "position", competition: "game" },
  { slug: "lacrosse", name: "Lacrosse", seasonProgramSports: ["Lacrosse"], athletes: "lacrosse players", versionsBy: "position", competition: "game" },
  { slug: "field-hockey", name: "Field Hockey", seasonProgramSports: ["Field Hockey"], athletes: "field hockey players", versionsBy: "position", competition: "game" },
  { slug: "rugby", name: "Rugby", seasonProgramSports: ["Rugby"], athletes: "rugby players", versionsBy: "position", competition: "match" },
  { slug: "track-sprints", name: "Track Sprints and Hurdles", seasonProgramSports: ["Track Sprints and Hurdles"], athletes: "sprinters and hurdlers", versionsBy: "event", competition: "meet" },
  { slug: "track-jumps", name: "Track Jumps", seasonProgramSports: ["Track Jumps"], athletes: "jumpers", versionsBy: "event", competition: "meet" },
  { slug: "track-throws", name: "Track Throws", seasonProgramSports: ["Track Throws"], athletes: "throwers", versionsBy: "event", competition: "meet" },
  { slug: "cross-country", name: "Cross Country and Distance", seasonProgramSports: ["Cross Country and Distance"], athletes: "distance runners", versionsBy: "event", competition: "race" },
  { slug: "swimming", name: "Swimming", seasonProgramSports: ["Swimming"], athletes: "swimmers", versionsBy: "event", competition: "meet" },
  { slug: "rowing", name: "Rowing", seasonProgramSports: ["Rowing"], athletes: "rowers", versionsBy: "type of rower", competition: "race" },
  { slug: "tennis", name: "Tennis", seasonProgramSports: ["Tennis"], athletes: "tennis players", versionsBy: "position", competition: "match" },
  { slug: "golf", name: "Golf", seasonProgramSports: ["Golf"], athletes: "golfers", versionsBy: "position", competition: "round" },
  { slug: "cheer-and-dance", name: "Cheer and Dance", seasonProgramSports: ["Cheer and Dance"], athletes: "cheer and dance athletes", versionsBy: "position", competition: "competition" },
];

/** SPORT FAMILIES WITH SEASON PROGRAMS IN THE APP AND NO WEB PAGE YET (2026-12-31). Their programs
 * use exercises from the ExLib sheet, and a sport page links every drill to that drill's own
 * exercise page; the public exercise pages cover the original library only. A family leaves this
 * list when it gets a page (which needs the ExLib exercises to have pages first). */
export const SEASON_SPORTS_WITHOUT_A_PAGE: readonly string[] = [
  "Skiing and Snowboarding",
  "Skating",
  "Board Sports",
  "Striking Combat Sports",
  "Grappling",
  "Fencing",
  "Racquet and Paddle Sports",
  "Court and Field Team Sports",
  "Cricket",
  "Endurance Sports",
  "Paddling and Sailing",
  "Water Polo",
  "Gymnastics and Acrobatics",
  "Climbing",
  "Precision Sports",
  "Equestrian and Rodeo",
  "Tactical and Military",
  "Wheelchair Basketball",
];
