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
  // The 18 sport families added 2026-12-31. Their programs use the wider exercise sheet, whose
  // exercises have no page of their own, so those drills are named on the page without a link.
  { slug: "skiing-and-snowboarding", name: "Skiing and Snowboarding", seasonProgramSports: ["Skiing and Snowboarding"], athletes: "skiers and snowboarders", versionsBy: "position", competition: "race" },
  { slug: "skating", name: "Skating", seasonProgramSports: ["Skating"], athletes: "skaters", versionsBy: "position", competition: "competition" },
  { slug: "board-sports", name: "Board Sports", seasonProgramSports: ["Board Sports"], athletes: "board-sport athletes", versionsBy: "position", competition: "competition" },
  { slug: "striking-combat-sports", name: "Striking Combat Sports", seasonProgramSports: ["Striking Combat Sports"], athletes: "striking athletes", versionsBy: "position", competition: "bout" },
  { slug: "grappling", name: "Grappling", seasonProgramSports: ["Grappling"], athletes: "grapplers", versionsBy: "position", competition: "match" },
  { slug: "fencing", name: "Fencing", seasonProgramSports: ["Fencing"], athletes: "fencers", versionsBy: "position", competition: "bout" },
  { slug: "racquet-and-paddle-sports", name: "Racquet and Paddle Sports", seasonProgramSports: ["Racquet and Paddle Sports"], athletes: "racquet and paddle players", versionsBy: "position", competition: "match" },
  { slug: "court-and-field-team-sports", name: "Court and Field Team Sports", seasonProgramSports: ["Court and Field Team Sports"], athletes: "court and field players", versionsBy: "position", competition: "game" },
  { slug: "cricket", name: "Cricket", seasonProgramSports: ["Cricket"], athletes: "cricketers", versionsBy: "position", competition: "match" },
  { slug: "endurance-sports", name: "Endurance Sports", seasonProgramSports: ["Endurance Sports"], athletes: "endurance athletes", versionsBy: "position", competition: "race" },
  { slug: "paddling-and-sailing", name: "Paddling and Sailing", seasonProgramSports: ["Paddling and Sailing"], athletes: "paddlers and sailors", versionsBy: "position", competition: "race" },
  { slug: "water-polo", name: "Water Polo", seasonProgramSports: ["Water Polo"], athletes: "water polo players", versionsBy: "position", competition: "game" },
  { slug: "gymnastics-and-acrobatics", name: "Gymnastics and Acrobatics", seasonProgramSports: ["Gymnastics and Acrobatics"], athletes: "gymnasts and acrobats", versionsBy: "position", competition: "meet" },
  { slug: "climbing", name: "Climbing", seasonProgramSports: ["Climbing"], athletes: "climbers", versionsBy: "position", competition: "competition" },
  { slug: "precision-sports", name: "Precision Sports", seasonProgramSports: ["Precision Sports"], athletes: "precision-sport athletes", versionsBy: "position", competition: "competition" },
  { slug: "equestrian-and-rodeo", name: "Equestrian and Rodeo", seasonProgramSports: ["Equestrian and Rodeo"], athletes: "riders", versionsBy: "position", competition: "event" },
  { slug: "tactical-and-military", name: "Tactical and Military", seasonProgramSports: ["Tactical and Military"], athletes: "tactical athletes", versionsBy: "position", competition: "test" },
  { slug: "wheelchair-basketball", name: "Wheelchair Basketball", seasonProgramSports: ["Wheelchair Basketball"], athletes: "wheelchair basketball players", versionsBy: "position", competition: "game" },
];

/** SPORT FAMILIES WITH SEASON PROGRAMS IN THE APP AND NO WEB PAGE YET (2026-12-31). Their programs
 * use exercises from the ExLib sheet, and a sport page links every drill to that drill's own
 * exercise page; the public exercise pages cover the original library only. A family leaves this
 * list when it gets a page (which needs the ExLib exercises to have pages first). */
export const SEASON_SPORTS_WITHOUT_A_PAGE: readonly string[] = [];
