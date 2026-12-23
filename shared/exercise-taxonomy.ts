export const MOVEMENT_TYPES = [
  "Squat",
  "Hinge",
  "Lunge",
  "Push",
  "Press",
  "Pull",
  "Carry",
  "Rotation",
  "Isometric",
  "Mobility",
  "Activation",
  "Combination",
];

// A third classification axis alongside MOVEMENT_TYPES/BODY_REGIONS/PLANES
// below -- how many joints/patterns a rep actually involves, not which
// pattern it is. "Compound" (multi-joint: a squat, a bench press, a row),
// "Isolation" (single-joint, one target muscle: a curl, a leg extension),
// or "Combination" (two or more different patterns chained into one
// continuous rep: a step-up into a shoulder press) -- see
// COMBINATION_EXERCISE_TRAINING_PRINCIPLES in storage.ts for why
// combination exercises are their own bucket rather than just "compound."
export const MOVEMENT_COMPLEXITIES = ["Compound", "Isolation", "Combination"];

// Two more classification axes layered on top of MOVEMENT_TYPES -- neither
// replaces it, both narrow it further, so a training split like "upper
// push, horizontal only" or "lower body day" can be queried directly by a
// coach or the AI program builder instead of eyeballing muscleGroup.
// BODY_REGIONS applies to any exercise; PLANES is only meaningful
// alongside a Push/Press/Pull movementType (a squat or hinge has no
// horizontal/vertical distinction worth tagging).
export const BODY_REGIONS = ["Upper Body", "Lower Body", "Full Body", "Core"];

export const PLANES = ["Horizontal", "Vertical"];

// Sorted A to Z so an athlete can find their sport in the signup menu; "Other" stays last
// so nobody whose sport is not listed is stuck at signup (2026-12-23).
export const SPORTS = [
  "Acrobatics & Tumbling",
  "Archery",
  "Badminton",
  "Baseball",
  "Basketball",
  "Beach Volleyball",
  "Bodybuilding",
  "Bowling",
  "Boxing",
  "Calisthenics",
  "Canoe & Kayak",
  "Cheerleading",
  "Climbing",
  "Cricket",
  "Cross Country",
  "CrossFit",
  "Curling",
  "Cycling",
  "Dance",
  "Disc Golf",
  "Diving",
  "Equestrian",
  "Esports",
  "Fencing",
  "Field Hockey",
  "Figure Skating",
  "Flag Football",
  "Football",
  "General Fitness",
  "Golf",
  "Gymnastics",
  "Handball",
  "Hyrox",
  "Ice Hockey",
  "Jiu-Jitsu",
  "Judo",
  "Karate",
  "Kickboxing",
  "Lacrosse",
  "Martial Arts",
  "MMA",
  "Netball",
  "Obstacle Course Racing",
  "Olympic Weightlifting",
  "Pickleball",
  "Powerlifting",
  "Racquetball",
  "Riflery",
  "Rodeo",
  "Rowing",
  "Rugby",
  "Running",
  "Sailing",
  "Skateboarding",
  "Skiing",
  "Snowboarding",
  "Soccer",
  "Softball",
  "Speed Skating",
  "Squash",
  "Strongman",
  "Surfing",
  "Swimming",
  "Table Tennis",
  "Tactical / Military",
  "Taekwondo",
  "Tennis",
  "Track & Field",
  "Triathlon",
  "Ultimate Frisbee",
  "Volleyball",
  "Water Polo",
  "Wheelchair Basketball",
  "Wrestling",
  "Yoga & Pilates",
  "Other",
];

// THE ONE SPELLING OF A SPORT (2026-12-23). A sport is stored as text, and the admin's exports,
// the query screen and every comparison group by that text, so "soccer", "Soccer " and "XC"
// must not become three groups. canonicalSport returns the list's own spelling when what was
// typed is a listed sport (any casing) or one of these other names for one; anything else is
// kept as typed, trimmed, so a sport Forge does not list is never refused or renamed.
const SPORT_OTHER_NAMES: Record<string, string> = {
  "xc": "Cross Country",
  "cross-country": "Cross Country",
  "track": "Track & Field",
  "track and field": "Track & Field",
  "t&f": "Track & Field",
  "hockey": "Ice Hockey",
  "weightlifting": "Olympic Weightlifting",
  "olympic lifting": "Olympic Weightlifting",
  "cheer": "Cheerleading",
  "mixed martial arts": "MMA",
  "bjj": "Jiu-Jitsu",
  "brazilian jiu-jitsu": "Jiu-Jitsu",
  "jiu jitsu": "Jiu-Jitsu",
  "tae kwon do": "Taekwondo",
  "ping pong": "Table Tennis",
  "ultimate": "Ultimate Frisbee",
  "crossfit": "CrossFit",
  "crew": "Rowing",
  "ocr": "Obstacle Course Racing",
  "military": "Tactical / Military",
  "tactical": "Tactical / Military",
  "fitness": "General Fitness",
  "gym": "General Fitness",
  "sand volleyball": "Beach Volleyball",
  "american football": "Football",
  "rock climbing": "Climbing",
  "kayaking": "Canoe & Kayak",
  "canoeing": "Canoe & Kayak",
  "yoga": "Yoga & Pilates",
  "pilates": "Yoga & Pilates",
  "tumbling": "Acrobatics & Tumbling",
};

const SPORT_BY_LOWER = new Map(SPORTS.map((s) => [s.toLowerCase(), s]));

export function canonicalSport(typed: string | null | undefined): string | null {
  if (typed == null) return null;
  const trimmed = typed.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  return SPORT_BY_LOWER.get(lower) ?? SPORT_OTHER_NAMES[lower] ?? trimmed;
}

export const MUSCLE_GROUPS = [
  "Quads",
  "Hamstrings",
  "Glutes",
  "Calves",
  "Hip Flexors",
  "Adductors",
  "Chest",
  "Back",
  "Lats",
  "Traps",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Forearms",
  "Core",
  "Abs",
  "Obliques",
  "Lower Back",
  "Neck",
  "Ankle",
  "Full Body",
];
